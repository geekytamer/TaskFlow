import type { Express } from 'express';
import { attachmentRef, documentRef } from '../documents/library-guard';
import { atLeast, FILE_KINDS, GRANT_KINDS, isBuiltIn, LEVELS, SECTION_ICONS, type FileKind, type FilePerson, type FileRef, type Grant, type Level, type Section } from '../documents/library-store';
import {
  billRow, invoiceRow, PAY_STATES, REVIEW_STATUSES, TERM_STATES, termState, thumbIn, thumbType, type Contract, type InvoiceRow, type PayState, type Review, type ReviewStatus, type TermState,
} from '../documents/library-details';
import { parsePaper, PAPER_TYPES } from '../documents/papers';
import { HttpError } from '../http';
import { snippetOf } from '../documents/text-extract';
import { folderChain, guessSection, learnFolders } from '../documents/section-guess';
import type { UserRole } from '../types';
import type { RouteContext } from './context';
import { asRecord } from '../validation';
import { type AuthedRequest, handler } from './shared';

/**
 * Documents → Library (spec 2026-11-06-documents-hub-design): every attachment and
 * generated document of a company that the person could open from its own record,
 * in one list. Never more: each row passes its record's own visibility rule.
 *
 * Every member of the company opens it (2026-11-07). Without documents.view (an
 * Employee today) it lists only the files on tasks and projects the person can
 * see — the only files /record-attachments/:id/content opens for them — and no
 * company papers or generated documents.
 *
 * Sections, access lists and private files (spec 2026-12-12-library-sections):
 * documents/library-store.ts holds the rules, library-guard.ts applies them.
 */

const MANAGEMENT: UserRole[] = ['Admin', 'Manager', 'Accountant'];
const ROLE_VALUES = ['Admin', 'Manager', 'Accountant', 'Employee'] as const;
const LIMIT = 500;

/** Where a record opens in the app, by entity type. */
const ROUTES: Readonly<Record<string, (id: string, record: any) => string | null>> = {
  company: () => null,
  task: (_id, r) => (r?.projectId ? `/projects/${r.projectId}` : '/tasks'),
  project: (id) => `/projects/${id}`,
  contact: (id) => `/contacts/${id}`,
  client: (id) => `/contacts/${id}`,
  supplier: (id) => `/contacts/${id}`,
  opportunity: () => '/crm/opportunities',
  campaign: () => '/crm/campaigns',
  commission: () => '/crm/commissions',
  invoice: () => '/finance?tab=invoices',
  credit_note: () => '/finance?tab=invoices',
  payment: () => '/finance?tab=invoices',
  vendor_bill: () => '/finance?tab=payables',
  vendor_payment: () => '/finance?tab=payables',
  sales_order: () => '/sales',
  delivery: () => '/sales',
  quotation: () => '/sales?tab=quotations',
  purchase_order: () => '/purchases',
  purchase_receipt: () => '/purchases',
  inventory_item: () => '/inventory',
  stock_movement: () => '/inventory',
  employee: () => '/hr/employees',
  payroll_run: () => '/hr/payroll',
  document: () => '/documents?tab=documents',
  ledger_account: () => '/finance',
  journal_entry: () => '/finance',
};

const LABEL_FIELDS = ['name', 'title', 'invoiceNumber', 'billNumber', 'orderNumber', 'quoteNumber', 'deliveryNumber', 'creditNoteNumber', 'receiptNumber', 'number', 'reference'];

export interface LibraryItem {
  id: string;
  kind: 'attachment' | 'document';
  name: string;
  mimeType?: string;
  sizeBytes?: number;
  folder?: string;
  /** Company papers (documents/papers.ts). */
  paperType?: string;
  paperNumber?: string;
  issuedOn?: string;
  expiresOn?: string;
  hasContent: boolean;
  url?: string;
  entityType: string;
  entityId: string;
  recordLabel?: string;
  route: string | null;
  uploadedByName?: string;
  createdAt: Date;
  uploadedByUserId?: string;
  sectionId: string;
  isPrivate: boolean;
  /** What this person may do with it here. */
  can: { edit: boolean; manage: boolean };
  starred: boolean;
  /** When the person last opened it; only in their recently opened list. */
  openedAt?: string;
  /** A small picture of it is kept (GET /library-files/attachment/:id/thumb). */
  hasThumb: boolean;
  /** In Contracts: the other side and the dates. */
  contract?: Contract;
  /** In Contracts and Company papers: where its dates stand. */
  term?: TermState;
  /** In Design: where its approval stands. */
  review?: Review;
  /** On a campaign: which, and for which client. */
  campaign?: { id: string; name: string };
  client?: { id: string; name: string };
  /** Where the search words appear in the file's text, when they matched inside it. */
  snippet?: string;
}

export function registerLibraryRoutes(app: Express, ctx: RouteContext): void {
  const { store, documentText, library: guard, authMiddleware, requireCompanyAccess, requireCompanyRoles, requirePermission, allowsKey, withActor } = ctx;
  const { library, libraryDetails: details } = store;

  const labelOf = (record: any): string | undefined => {
    if (!record) return undefined;
    for (const field of LABEL_FIELDS) if (typeof record[field] === 'string' && record[field].trim()) return record[field];
    return undefined;
  };

  const refOf = (kind: FileKind, id: string): FileRef | undefined => {
    if (kind === 'document') {
      const d = store.getDocumentById(id);
      return d && documentRef(d);
    }
    const a = store.getRecordAttachmentById(id);
    return a && attachmentRef(a);
  };

  /** May add files to this section: by its list, else by documents.create. */
  const mayAddTo = (req: AuthedRequest, companyId: string, section: Section): boolean => {
    const level = guard.sectionLevel(req, section);
    return level === undefined ? allowsKey(req, companyId, 'documents.create', MANAGEMENT) : atLeast(level, 'edit');
  };

  const sectionIn = (companyId: string, id: string): Section => {
    const section = library.sections(companyId).find((s) => s.id === id);
    if (!section) throw new HttpError(404, 'Section not found.');
    return section;
  };

  /**
   * How the company's files are already arranged, folder by folder: what the
   * sorting learns from. Private files are left out (their folders say nothing to others).
   */
  const folderHabits = (companyId: string) => learnFolders(store.listCompanyAttachments(companyId)
    .filter((a) => a.sectionId && !library.isPrivate(attachmentRef(a)))
    .map((a) => ({ folder: a.folder, sectionId: a.sectionId })));
  /** A file in this folder, or in a folder inside it ("A / B" is in "A"). */
  const inFolder = (fileFolder: string | undefined, folder: string): boolean =>
    Boolean(fileFolder) && folderChain(fileFolder!).includes(folderChain(folder)[0] ?? folder);

  /** Whether the person may change a section: its name, and who uses it. The built-in Private one has nothing to change. */
  const mayConfigure = (req: AuthedRequest, section: Section): boolean => {
    if (section.id === 'private') return false;
    if (section.isPrivate) return atLeast(guard.sectionLevel(req, section), 'manage');
    return guard.isAdmin(req, section.companyId) || guard.isOwner(req, section.companyId) || atLeast(guard.sectionLevel(req, section), 'manage');
  };
  const requireConfigure = (req: AuthedRequest, section: Section): void => {
    if (mayConfigure(req, section)) return;
    if (section.isPrivate && guard.sectionLevel(req, section) === null) throw new HttpError(404, 'Section not found.');
    throw new HttpError(403, 'Only the people who manage this section can change it.', { code: 'LIBRARY_LEVEL' });
  };

  const requireOwnerNamed = (companyId: string): void => {
    if (!library.allOwners(companyId).length) {
      throw new HttpError(409, 'Name a library owner first: private files always have one.', { code: 'NO_LIBRARY_OWNER' });
    }
  };

  const text = (value: unknown, field: string, max: number, required = false): string | undefined => {
    if (value !== undefined && value !== null && typeof value !== 'string') throw new HttpError(400, `${field} must be text.`);
    const out = ((value as string | undefined) ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
    if (!out && required) throw new HttpError(400, `${field} is required.`);
    return out || undefined;
  };
  const levelIn = (value: unknown): Level => {
    if (!(LEVELS as readonly unknown[]).includes(value)) throw new HttpError(400, 'level must be view, edit or manage.');
    return value as Level;
  };
  const sectionInput = (body: Record<string, unknown>) => {
    const icon = body.icon ?? 'folder';
    if (!(SECTION_ICONS as readonly unknown[]).includes(icon)) throw new HttpError(400, 'Unknown icon.');
    return { name: text(body.name, 'name', 60, true)!, nameAr: text(body.nameAr, 'nameAr', 60), icon: icon as string };
  };

  /** The people who can be given access: whoever works in the company. `kept`: ones already there stay valid. */
  const peopleIn = (companyId: string) => store.getUsersByCompany(companyId);
  const parsePeople = (companyId: string, value: unknown, kept: string[] = []): FilePerson[] => {
    if (!Array.isArray(value)) throw new HttpError(400, 'people must be a list.');
    const known = new Set([...peopleIn(companyId).map((u) => u.id), ...kept]);
    const out = new Map<string, FilePerson>();
    for (const row of value) {
      const { userId, level } = asRecord(row, 'person');
      if (typeof userId !== 'string' || !known.has(userId)) throw new HttpError(400, 'Choose people who work in this company.');
      out.set(userId, { userId, level: levelIn(level) });
    }
    return [...out.values()];
  };
  const parseGrants = (section: Section, value: unknown): Grant[] => {
    if (!Array.isArray(value)) throw new HttpError(400, 'grants must be a list.');
    const { companyId } = section;
    const before = library.grants(companyId, section.id);
    const users = new Set(peopleIn(companyId).map((u) => u.id));
    const teams = new Set(store.approvals.teams(companyId).map((t) => t.id));
    const departments = new Set(store.listDepartments(companyId).map((d) => d.id));
    const out = new Map<string, Grant>();
    for (const row of value) {
      const { kind, value: id, level } = asRecord(row, 'grant');
      if (!(GRANT_KINDS as readonly unknown[]).includes(kind) || typeof id !== 'string') throw new HttpError(400, 'Unknown kind of access.');
      if (section.isPrivate && kind !== 'user') throw new HttpError(400, 'A private section is given to people by name only.');
      const exists = kind === 'user' ? users.has(id) : kind === 'team' ? teams.has(id) : kind === 'department' ? departments.has(id) : (ROLE_VALUES as readonly string[]).includes(id);
      if (!exists && !before.some((g) => g.kind === kind && g.value === id)) throw new HttpError(400, 'This person, team, department or role is not in this company.');
      out.set(`${kind}:${id}`, { kind: kind as Grant['kind'], value: id, level: levelIn(level) });
    }
    return [...out.values()];
  };

  /** A private file's roles, teams and departments (people by name go in `people`). `kept`: ones already on it stay valid. */
  const parseFileGrants = (companyId: string, value: unknown, kept: Grant[] = []): Grant[] => {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) throw new HttpError(400, 'grants must be a list.');
    const teams = new Set(store.approvals.teams(companyId).map((t) => t.id));
    const departments = new Set(store.listDepartments(companyId).map((d) => d.id));
    const out = new Map<string, Grant>();
    for (const row of value) {
      const { kind, value: id, level } = asRecord(row, 'grant');
      if (!['role', 'team', 'department'].includes(kind as string) || typeof id !== 'string') throw new HttpError(400, 'A file is given to a role, team or department here; people go in people.');
      const exists = kind === 'team' ? teams.has(id) : kind === 'department' ? departments.has(id) : (ROLE_VALUES as readonly string[]).includes(id);
      if (!exists && !kept.some((g) => g.kind === kind && g.value === id)) throw new HttpError(400, 'This team, department or role is not in this company.');
      out.set(`${kind}:${id}`, { kind: kind as Grant['kind'], value: id, level: levelIn(level) });
    }
    return [...out.values()];
  };
  /** What a grant is called, for the access window. */
  const grantName = (companyId: string, g: Grant): string => (g.kind === 'team' ? store.approvals.teams(companyId).find((t) => t.id === g.value)?.name
    : g.kind === 'department' ? store.listDepartments(companyId).find((d) => d.id === g.value)?.name : undefined) ?? g.value;

  /** A contract's other side and dates, from a body; dates are real days, the end not before the start. */
  const contractIn = (body: Record<string, unknown>): Contract => {
    const dates = parsePaper({ issuedOn: body.startsOn ?? null, expiresOn: body.endsOn ?? null });
    if (dates.issuedOn && dates.expiresOn && dates.expiresOn < dates.issuedOn) throw new HttpError(400, 'The end date is before the start date.');
    return { party: text(body.party, 'party', 120), startsOn: dates.issuedOn ?? undefined, endsOn: dates.expiresOn ?? undefined };
  };

  /** Everything the person may see in the library, before any filter. */
  const visibleItems = (req: AuthedRequest, companyId: string, full: boolean): LibraryItem[] => {
    const mayEdit = full && allowsKey(req, companyId, 'documents.edit', MANAGEMENT);
    const mayDelete = full && allowsKey(req, companyId, 'documents.delete', MANAGEMENT);
    const levels = new Map(library.sections(companyId).map((s) => [s.id, guard.sectionLevel(req, s)]));
    const items: LibraryItem[] = [];
    const contracts = details.contracts();
    const reviews = details.reviews();
    const thumbs = details.withThumb();
    const stars = details.marks(req.user!.id, 'star');
    /** What the section a file is in shows about it. */
    const extras = (kind: FileKind, id: string, sectionId: string, expiresOn?: string): Pick<LibraryItem, 'starred' | 'hasThumb' | 'contract' | 'term' | 'review'> => {
      const key = `${kind}:${id}`;
      const contract = sectionId === 'contracts' || sectionId === 'private' ? contracts.get(key) : undefined;
      return {
        starred: stars.has(key),
        hasThumb: kind === 'attachment' && thumbs.has(id),
        ...(contract ? { contract } : {}),
        ...(sectionId === 'contracts' || sectionId === 'papers' ? { term: termState(contract?.endsOn ?? expiresOn) } : {}),
        ...(sectionId === 'design' ? { review: reviews.get(key) ?? { status: 'draft' as const } } : {}),
      };
    };
    const clients = new Map<string, { id: string; name: string } | undefined>();
    const clientOf = (contactId: string | undefined) => {
      if (!contactId) return undefined;
      if (!clients.has(contactId)) {
        const c = store.getContactById(contactId);
        clients.set(contactId, c ? { id: c.id, name: c.name } : undefined);
      }
      return clients.get(contactId);
    };
    /** A file's place here, or null when the person doesn't see it. `rule`: its record's own answer, given documents.view or a section's list in its place. */
    const placed = (file: FileRef, rule: (full: boolean) => boolean): Pick<LibraryItem, 'sectionId' | 'isPrivate' | 'can'> | null => {
      const sectionId = library.sectionOf(file);
      const isPrivate = library.isPrivate(file);
      const level = isPrivate ? guard.levelOf(req, file) : levels.get(sectionId);
      if (level === null) return null;
      const own = file.kind === 'document' || file.entityType === 'company';
      if (!isPrivate && !(own && level) && !rule(full || Boolean(level))) return null;
      const byLevel = level && (isPrivate || own);
      return { sectionId, isPrivate, can: byLevel ? { edit: atLeast(level, 'edit'), manage: atLeast(level, 'manage') } : { edit: mayEdit, manage: mayDelete } };
    };
    for (const a of store.listCompanyAttachments(companyId)) {
      const record = a.entityType === 'company' ? undefined : guard.recordOf(a.entityType, a.entityId);
      const rule = (f: boolean) => guard.recordAllows(req, a, record, f);
      const place = placed(attachmentRef(a), rule);
      if (!place) continue;
      // A private file's person may not see the record it is on: then neither its name nor the way to it.
      const showsRecord = !place.isPrivate || rule(full);
      items.push({
        id: a.id,
        kind: 'attachment',
        name: a.fileName,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        folder: a.folder,
        paperType: a.paperType,
        paperNumber: a.paperNumber,
        issuedOn: a.issuedOn,
        expiresOn: a.expiresOn,
        hasContent: Boolean(a.hasContent),
        url: a.url,
        entityType: a.entityType,
        entityId: a.entityId,
        recordLabel: showsRecord ? labelOf(record) : undefined,
        route: showsRecord ? (ROUTES[a.entityType] ?? (() => null))(a.entityId, record) : null,
        uploadedByName: a.uploadedByName,
        uploadedByUserId: a.uploadedByUserId,
        createdAt: a.createdAt,
        ...place,
        ...extras('attachment', a.id, place.sectionId, a.expiresOn),
        ...(a.entityType === 'campaign' && record && showsRecord
          ? { campaign: { id: record.id, name: record.name }, client: clientOf(record.contactId) } : {}),
      });
    }
    for (const d of store.listDocuments(companyId)) {
      const place = placed(documentRef(d), (f) => f);
      if (!place) continue;
      items.push({
        id: d.id,
        kind: 'document',
        name: d.title,
        mimeType: 'application/pdf',
        hasContent: true,
        entityType: 'document',
        entityId: d.id,
        recordLabel: d.templateName,
        route: full ? '/documents?tab=documents' : null,
        createdAt: d.createdAt,
        ...place,
        ...extras('document', d.id, place.sectionId),
      });
    }
    return items;
  };

  /** One of a filter's known values; anything else in the address is a 400, not an empty list. */
  const oneOf = <T extends string>(value: unknown, field: string, allowed: readonly T[]): T | undefined => {
    const s = String(value ?? '').trim();
    if (!s) return undefined;
    if (!(allowed as readonly string[]).includes(s)) throw new HttpError(400, `${field} must be one of: ${allowed.join(', ')}.`);
    return s as T;
  };
  const names = (rows: Array<{ id: string; name: string } | undefined>) =>
    [...new Map(rows.filter((r): r is { id: string; name: string } => Boolean(r)).map((r) => [r.id, r])).values()].sort((a, b) => a.name.localeCompare(b.name));

  /** The company's invoices and supplier bills this person sees: the section's list and Finance must both let them. */
  const visibleInvoices = (req: AuthedRequest, companyId: string): InvoiceRow[] => {
    const section = sectionIn(companyId, 'invoices');
    if (!store.isModuleEnabled(companyId, 'documents') || guard.sectionLevel(req, section) === null) return [];
    const currency = store.getCompanyFinanceSettings(companyId).currencyCode;
    const rows: InvoiceRow[] = [];
    if (store.isModuleEnabled(companyId, 'invoices') && allowsKey(req, companyId, 'invoices.view', MANAGEMENT)) {
      const clients = new Map<string, string>();
      for (const i of store.listInvoices(companyId)) {
        if (!clients.has(i.clientId)) clients.set(i.clientId, store.getClientById(i.clientId)?.name ?? (i.contactId ? store.getContactById(i.contactId)?.name : undefined) ?? '');
        rows.push(invoiceRow(i, clients.get(i.clientId)!, currency));
      }
    }
    if (store.isModuleEnabled(companyId, 'vendor-bills') && allowsKey(req, companyId, 'vendor-bills.view', MANAGEMENT)) {
      for (const b of store.listVendorBills(companyId)) rows.push(billRow(b, currency));
    }
    return rows;
  };

  /** Influencer agreements that were sent, on campaigns this person sees. */
  const visibleAgreements = (req: AuthedRequest, companyId: string) => {
    if (!store.isModuleEnabled(companyId, 'documents') || guard.sectionLevel(req, sectionIn(companyId, 'contracts')) === null) return [];
    if (!store.isModuleEnabled(companyId, 'campaigns') || !allowsKey(req, companyId, 'campaigns.view', ['Admin', 'Manager', 'Employee', 'Accountant'])) return [];
    const campaigns = new Map(store.listCrmCampaigns(companyId, true, ctx.viewerOf(req)).map((c) => [c.id, c]));
    return store.agreements.listSent(companyId).flatMap((a) => {
      const campaign = campaigns.get(a.campaignId);
      if (!campaign) return [];
      return [{
        id: a.id, status: a.status, party: store.getContactById(a.contactId)?.name ?? '', campaignId: campaign.id, campaignName: campaign.name,
        sentAt: a.sentAt, acceptedAt: a.acceptedAt, endsOn: campaign.endDate ? new Date(campaign.endDate).toISOString().slice(0, 10) : undefined,
      }];
    });
  };

  const day = (value: unknown, field: string): string | undefined => {
    const s = String(value ?? '').trim();
    if (!s) return undefined;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new HttpError(400, `${field} must be a date like 2026-12-31.`);
    return s;
  };

  app.get(
    '/companies/:companyId/library',
    authMiddleware,
    handler((req, res) => {
      const companyId = req.params.companyId;
      // Any member; what each one sees is decided per row (visibleItems).
      requireCompanyAccess(req, companyId);
      const full = allowsKey(req, companyId, 'documents.view', MANAGEMENT);
      const q = String(req.query.q ?? '').trim().toLowerCase();
      const source = String(req.query.source ?? '').trim();
      const folder = String(req.query.folder ?? '').trim();
      const sectionId = String(req.query.section ?? '').trim();
      const uploader = String(req.query.uploader ?? '').trim();
      const from = day(req.query.from, 'from');
      const to = day(req.query.to, 'to');
      const term = oneOf<TermState>(req.query.term, 'term', TERM_STATES);
      const review = oneOf<ReviewStatus>(req.query.review, 'review', REVIEW_STATUSES);
      const paperType = oneOf(req.query.paperType, 'paperType', PAPER_TYPES);
      const mine = oneOf(req.query.mine, 'mine', ['starred', 'recent'] as const);
      const party = String(req.query.party ?? '').trim();
      const client = String(req.query.client ?? '').trim();
      const campaign = String(req.query.campaign ?? '').trim();

      const all = visibleItems(req, companyId, full);
      const opened = mine === 'recent' ? details.marks(req.user!.id, 'open') : new Map<string, string>();
      // What the filters offer comes from the open section, so no choice leads nowhere.
      const items = all.filter((i) => (!sectionId || i.sectionId === sectionId)
        && (mine !== 'starred' || i.starred) && (mine !== 'recent' || opened.has(`${i.kind}:${i.id}`)));
      // Every folder, with the folders above it, and how many files each holds (those in the folders inside it too).
      const folderCounts: Record<string, number> = {};
      for (const i of items) for (const f of i.folder ? folderChain(i.folder) : []) folderCounts[f] = (folderCounts[f] ?? 0) + 1;
      const folders = Object.keys(folderCounts).sort((a, b) => a.localeCompare(b));
      const uploaders = [...new Map(items.filter((i) => i.uploadedByUserId).map((i) => [i.uploadedByUserId!, i.uploadedByName ?? ''])).entries()]
        .map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
      // Words inside a file's text count too (stage 4); only rows already allowed above can match.
      const rawQ = String(req.query.q ?? '').trim();
      const textRank = new Map<string, number>();
      if (rawQ) documentText.search(companyId, rawQ).forEach((hit, i) => textRank.set(`${hit.sourceKind}:${hit.sourceId}`, i));
      const nameMatch = (i: LibraryItem) => [i.name, i.recordLabel, i.folder, i.uploadedByName, i.contract?.party, i.client?.name].some((f) => f && f.toLowerCase().includes(q));
      const added = (i: LibraryItem) => new Date(i.createdAt).toISOString().slice(0, 10);
      const matches = items.filter((i) =>
        (!source || i.entityType === source)
        && (!folder || inFolder(i.folder, folder))
        && (!uploader || i.uploadedByUserId === uploader)
        && (!from || added(i) >= from)
        && (!to || added(i) <= to)
        && (!term || i.term === term)
        && (!review || i.review?.status === review)
        && (!paperType || i.paperType === paperType)
        && (!party || i.contract?.party === party)
        && (!client || i.client?.id === client)
        && (!campaign || i.campaign?.id === campaign)
        && (!q || nameMatch(i) || textRank.has(`${i.kind}:${i.id}`)));
      if (q) {
        // Best first: a name match, then the strongest text match, then the newest.
        const score = (i: LibraryItem) => (nameMatch(i) ? -1 : textRank.get(`${i.kind}:${i.id}`) ?? 1e9);
        matches.sort((a, b) => score(a) - score(b) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        for (const item of matches.slice(0, 50)) {
          if (!textRank.has(`${item.kind}:${item.id}`)) continue;
          const found = documentText.get(item.kind, item.id)?.text;
          if (found) item.snippet = snippetOf(found, rawQ);
        }
      } else if (mine === 'recent') {
        for (const i of matches) i.openedAt = opened.get(`${i.kind}:${i.id}`);
        matches.sort((a, b) => b.openedAt!.localeCompare(a.openedAt!));
      } else {
        matches.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      }

      const counts = new Map<string, number>();
      for (const i of all) counts.set(i.sectionId, (counts.get(i.sectionId) ?? 0) + 1);
      /** Records a section lists besides its files. */
      const records = new Map([['invoices', visibleInvoices(req, companyId).length], ['contracts', visibleAgreements(req, companyId).length]]);
      const mayCreate = full && allowsKey(req, companyId, 'documents.create', MANAGEMENT);
      const hasOwner = library.allOwners(companyId).length > 0;
      const sections = library.sections(companyId).flatMap((s) => {
        const level = guard.sectionLevel(req, s);
        const count = counts.get(s.id) ?? 0;
        const listed = records.get(s.id) ?? 0;
        const canConfigure = mayConfigure(req, s);
        // A section with a list is there only for its people; the others, when they hold something or can be filled.
        const shown = s.id === 'private' ? count > 0 || mayCreate : level !== undefined ? level !== null : count + listed > 0 || full || canConfigure;
        if (!shown) return [];
        return [{
          id: s.id, name: s.name, nameAr: s.nameAr, icon: s.icon, isPrivate: s.isPrivate, builtIn: isBuiltIn(s.id), count, records: listed, canConfigure,
          restricted: !s.isPrivate && level !== undefined,
          canAdd: s.id === 'private' ? mayCreate && hasOwner && !guard.impersonated(req) : level === undefined ? mayCreate : atLeast(level, 'edit'),
        }];
      });
      res.json({
        items: matches.slice(0, LIMIT), truncated: matches.length > LIMIT, total: matches.length, folders, folderCounts, uploaders, sections,
        parties: [...new Set(items.flatMap((i) => (i.contract?.party ? [i.contract.party] : [])))].sort((a, b) => a.localeCompare(b)),
        clients: names(items.map((i) => i.client)),
        campaigns: names(items.map((i) => i.campaign)),
        library: {
          hasOwner,
          isOwner: guard.isOwner(req, companyId),
          canNameOwners: mayNameOwners(req, companyId),
          canAddSection: guard.isAdmin(req, companyId) || guard.isOwner(req, companyId),
        },
      });
    }),
  );

  // The invoices themselves, read from Finance: nothing is copied into the library.
  app.get('/companies/:companyId/library/invoices', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    requireCompanyAccess(req, companyId);
    const kind = oneOf(req.query.kind, 'kind', ['invoice', 'bill'] as const);
    const state = oneOf<PayState>(req.query.state, 'state', PAY_STATES);
    const party = String(req.query.party ?? '').trim();
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const from = day(req.query.from, 'from');
    const to = day(req.query.to, 'to');
    const rows = visibleInvoices(req, companyId).filter((r) => !kind || r.kind === kind);
    const matches = rows.filter((r) => (!state || r.state === state) && (!party || r.party === party)
      && (!from || r.issuedOn >= from) && (!to || r.issuedOn <= to)
      && (!q || r.number.toLowerCase().includes(q) || r.ref?.toLowerCase().includes(q) || r.party.toLowerCase().includes(q)))
      .sort((a, b) => b.issuedOn.localeCompare(a.issuedOn) || b.number.localeCompare(a.number));
    // The files on each one shown, only those the person sees in the library anyway.
    const files = new Map<string, Array<Pick<LibraryItem, 'id' | 'kind' | 'name' | 'mimeType' | 'hasContent' | 'url'>>>();
    const shown = matches.slice(0, LIMIT);
    if (shown.length) {
      for (const i of visibleItems(req, companyId, allowsKey(req, companyId, 'documents.view', MANAGEMENT))) {
        const key = i.entityType === 'invoice' ? `invoice:${i.entityId}` : i.entityType === 'vendor_bill' ? `bill:${i.entityId}` : '';
        if (!key || i.sectionId !== 'invoices') continue;
        files.set(key, [...(files.get(key) ?? []), { id: i.id, kind: i.kind, name: i.name, mimeType: i.mimeType, hasContent: i.hasContent, url: i.url }]);
      }
    }
    // Drafts are not money owed or billed yet; currencies are never added together.
    const totals = new Map<string, { kind: InvoiceRow['kind']; currency: string; amount: number; left: number }>();
    for (const r of matches) {
      if (r.state === 'draft') continue;
      const key = `${r.kind}:${r.currency}`;
      const t = totals.get(key) ?? { kind: r.kind, currency: r.currency, amount: 0, left: 0 };
      t.amount += r.amount;
      t.left += r.left;
      totals.set(key, t);
    }
    res.json({
      rows: shown.map((r) => ({ ...r, files: files.get(`${r.kind}:${r.id}`) ?? [] })),
      total: matches.length, truncated: matches.length > LIMIT,
      parties: [...new Set(rows.map((r) => r.party).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
      totals: [...totals.values()],
    });
  }));

  app.get('/companies/:companyId/library/agreements', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    requireCompanyAccess(req, companyId);
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const status = oneOf(req.query.status, 'status', ['sent', 'accepted', 'declined'] as const);
    res.json(visibleAgreements(req, companyId).filter((a) => (!status || a.status === status)
      && (!q || a.party.toLowerCase().includes(q) || a.campaignName.toLowerCase().includes(q))));
  }));

  // The company's legal papers, every version (the grid shows the current one).
  app.get(
    '/companies/:companyId/papers',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, MANAGEMENT);
      res.json(store.listAttachmentPapers(req.params.companyId).filter((a) => !guard.hidden(req, attachmentRef(a))));
    }),
  );

  // ── Adding a file to a section ─────────────────────────────────────

  app.post(
    '/companies/:companyId/library/files',
    authMiddleware,
    handler((req, res) => {
      const { companyId } = req.params;
      requireCompanyAccess(req, companyId);
      const body = asRecord(req.body, 'body');
      const requested = text(body.sectionId, 'sectionId', 80);
      // "auto": the section the file looks like it belongs to, among those this person may add to; none found leaves the default.
      const asked = requested === 'auto'
        ? guessSection(
          { fileName: String(body.fileName ?? ''), folder: typeof body.folder === 'string' ? body.folder : undefined, mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined },
          library.sections(companyId).filter((sec) => !sec.isPrivate && mayAddTo(req, companyId, sec)),
          folderHabits(companyId),
        )?.sectionId
        : requested;
      // A design can be a campaign's: one the person sees.
      const campaignId = text(body.campaignId, 'campaignId', 80);
      if (campaignId) {
        if (asked !== 'design') throw new HttpError(400, 'Only a design is added to a campaign.');
        const campaign = guard.recordOf('campaign', campaignId);
        if (campaign?.companyId !== companyId || !guard.recordAllows(req, { companyId, entityType: 'campaign', entityId: campaignId }, campaign, true)) throw new HttpError(404, 'Campaign not found.');
      }
      const input = campaignId ? ctx.uploadedFile!(body, companyId, 'campaign', campaignId) : ctx.uploadedFile!(body, companyId, 'company', companyId);
      const target = asked ?? library.sectionOf({ kind: 'attachment', id: '', companyId, entityType: 'company', paperType: input.paperType });
      const section = sectionIn(companyId, target);
      const isPrivate = body.isPrivate === true || target === 'private';
      // A section's list lets its people add to it; everywhere else it takes documents.create.
      const level = target === 'private' ? undefined : guard.sectionLevel(req, section);
      if (level === undefined) requirePermission(req, companyId, 'documents.create', MANAGEMENT);
      else guard.requireSection(req, companyId, target);
      if (isPrivate || section.isPrivate) {
        requireOwnerNamed(companyId);
        if (guard.impersonated(req)) throw new HttpError(403, 'Private files are closed while signed in as someone else.', { code: 'IMPERSONATION' });
      }
      const contract = target === 'contracts' ? contractIn(body) : undefined;
      const thumb = thumbIn(body.thumbBase64);
      const people = isPrivate && body.people !== undefined ? parsePeople(companyId, body.people) : [];
      const groups = isPrivate ? parseFileGrants(companyId, body.grants) : [];
      // No copies: a file whose bytes are already in this library, under any name or folder, is not added again.
      // One the person may not see does not count (saying it exists would give it away).
      if (body.skipSame === true && input.content) {
        const same = store.findSameContentAttachments(companyId, input.entityType, input.entityId, input.content).find((a) => !guard.hidden(req, attachmentRef(a)));
        if (same) { res.status(200).json({ ...same, skipped: true }); return; }
      }
      const attachment = withActor(req, () => store.createRecordAttachment({ ...input, sectionId: asked && asked !== 'private' ? asked : undefined, isPrivate }));
      const file = attachmentRef(attachment);
      if (isPrivate) library.setFileAccess(file, { isPrivate: true, people: [...people.filter((p) => p.userId !== req.user!.id), { userId: req.user!.id, level: 'manage' }], grants: groups });
      if (contract) details.setContract('attachment', attachment.id, contract);
      if (thumb) details.setThumb(attachment.id, thumb);
      if (library.isPrivate(file)) library.log(file, req.user!, 'add');
      void documentText.enqueue('attachment', attachment.id);
      res.status(201).json(attachment);
    }),
  );

  // ── Sorting: where uploaded files look like they belong ────────────

  /**
   * Library files nobody has placed yet (no section or work files, not private,
   * not a company paper) whose name, folder or words point to another section
   * this person may move them to. Accepting one is PUT /library-files/:kind/:id/section.
   */
  app.get('/companies/:companyId/library/suggestions', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    requireCompanyAccess(req, companyId);
    const sections = library.sections(companyId);
    const open = sections.filter((sec) => !sec.isPrivate && mayAddTo(req, companyId, sec));
    // As the move route decides: the library's rule first, else documents.edit.
    const may = (file: FileRef): boolean => {
      try {
        if (guard.open(req, file, 'edit')) return true;
      } catch { return false; }
      return allowsKey(req, companyId, 'documents.edit', MANAGEMENT) && !guard.hidden(req, file);
    };
    const habits = folderHabits(companyId);
    const out = [];
    for (const a of store.listRecordAttachments(companyId, 'company', companyId)) {
      const file = attachmentRef(a);
      // Unplaced: no section, or "work files", where an upload lands when nobody picks one.
      if ((file.sectionId && file.sectionId !== 'work') || library.isPrivate(file) || a.paperType) continue;
      if (!may(file)) continue;
      const current = library.sectionOf(file);
      const guess = guessSection({ fileName: a.fileName, folder: a.folder, mimeType: a.mimeType, text: documentText.get('attachment', a.id)?.text }, open, habits);
      if (!guess || guess.sectionId === current) continue;
      out.push({ kind: 'attachment', id: a.id, fileName: a.fileName, folder: a.folder ?? null, from: current, to: guess.sectionId, because: guess.because });
      if (out.length >= LIMIT) break;
    }
    res.json({ items: out, truncated: out.length >= LIMIT });
  }));

  // ── Folders: renaming one renames it on every file inside ──────────

  /**
   * Renames a folder, and the folders inside it with it ("A / B" → "New / B"),
   * on the files this person may change; the others keep the old name. An empty
   * name takes the files out of the folder (those in folders inside it keep theirs).
   */
  app.put('/companies/:companyId/library/folders', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    requireCompanyAccess(req, companyId);
    const body = asRecord(req.body, 'body');
    const from = folderChain(text(body.from, 'from', 80, true)!)[0];
    if (!from) throw new HttpError(400, 'from is required.');
    const toRaw = text(body.to, 'to', 80);
    const to = toRaw ? folderChain(toRaw)[0] : undefined;
    const full = allowsKey(req, companyId, 'documents.view', MANAGEMENT);
    const inside = visibleItems(req, companyId, full).filter((i) => i.kind === 'attachment' && inFolder(i.folder, from));
    // Taking files out of a folder leaves those in the folders inside it where they are.
    const touched = to ? inside : inside.filter((i) => folderChain(i.folder!)[0] === from);
    let moved = 0;
    for (const item of touched.filter((i) => i.can.edit)) {
      const next = to ? `${to}${folderChain(item.folder!)[0].slice(from.length)}` : null;
      if (next && next.length > 80) continue;
      withActor(req, () => store.updateRecordAttachment(item.id, { folder: next }));
      moved += 1;
    }
    res.json({ moved, left: touched.length - moved });
  }));

  // ── One file: its section, whether it is private, and its people ───

  /** The file, once the person may `need` it: by the library's rules, else by today's documents permission. */
  const loadFile = (req: AuthedRequest, need: Level, action?: string): FileRef => {
    const kind = req.params.kind as FileKind;
    const file = FILE_KINDS.includes(kind) ? refOf(kind, req.params.id) : undefined;
    if (!file) throw new HttpError(404, 'File not found.');
    if (guard.open(req, file, need, action)) return file;
    requireCompanyAccess(req, file.companyId);
    requirePermission(req, file.companyId, need === 'manage' ? 'documents.delete' : need === 'edit' ? 'documents.edit' : 'documents.view', MANAGEMENT);
    if (file.kind === 'attachment') {
      const a = store.getRecordAttachmentById(file.id)!;
      if (!guard.recordAllows(req, a, guard.recordOf(a.entityType, a.entityId), true)) throw new HttpError(404, 'File not found.');
    }
    return file;
  };
  /** Not while its approvers are waiting for a document they could no longer open. */
  const requireDecided = (file: FileRef): void => {
    if (file.kind === 'document' && store.approvals.outcome('document', file.id) === 'pending') {
      throw new HttpError(409, 'This document is waiting for approval. Make it private once it is decided.', { code: 'APPROVAL_PENDING' });
    }
  };
  const userName = (id: string) => store.getUserById(id)?.name ?? '';

  app.get('/library-files/:kind/:id/access', authMiddleware, handler((req, res) => {
    const file = loadFile(req, 'manage');
    const isPrivate = library.isPrivate(file);
    res.json({
      isPrivate: Boolean(file.isPrivate),
      sectionId: library.sectionOf(file),
      inPrivateSection: isPrivate && !file.isPrivate,
      people: library.filePeople(file.kind, file.id).map((p) => ({ ...p, name: userName(p.userId) })),
      grants: library.fileGrants(file.kind, file.id).map((g) => ({ ...g, name: grantName(file.companyId, g) })),
      owners: library.allOwners(file.companyId).map((id) => ({ userId: id, name: userName(id) })),
      log: isPrivate ? library.accessLog(file.kind, file.id) : [],
    });
  }));

  app.put('/library-files/:kind/:id/access', authMiddleware, handler((req, res) => {
    const file = loadFile(req, 'manage', 'change_access');
    const body = asRecord(req.body, 'body');
    if (typeof body.isPrivate !== 'boolean') throw new HttpError(400, 'isPrivate must be true or false.');
    if (body.isPrivate) {
      requireOwnerNamed(file.companyId);
      if (guard.impersonated(req)) throw new HttpError(403, 'Private files are closed while signed in as someone else.', { code: 'IMPERSONATION' });
      if (!file.isPrivate) requireDecided(file);
    }
    const people = body.isPrivate ? parsePeople(file.companyId, body.people ?? [], library.filePeople(file.kind, file.id).map((p) => p.userId)) : [];
    // Making a file private never locks out whoever does it.
    if (body.isPrivate && !file.isPrivate && !people.some((p) => p.userId === req.user!.id)) people.push({ userId: req.user!.id, level: 'manage' });
    const groups = body.isPrivate ? parseFileGrants(file.companyId, body.grants, library.fileGrants(file.kind, file.id)) : [];
    library.setFileAccess(file, { isPrivate: body.isPrivate, people, grants: groups });
    if (body.isPrivate && !library.isPrivate(file)) library.log({ ...file, isPrivate: true }, req.user!, 'make_private');
    if (!body.isPrivate && file.isPrivate) library.log(file, req.user!, 'make_shared');
    res.json({ isPrivate: body.isPrivate, people, grants: groups });
  }));

  app.put('/library-files/:kind/:id/section', authMiddleware, handler((req, res) => {
    const file = loadFile(req, 'edit', 'move');
    const sectionId = text(asRecord(req.body, 'body').sectionId, 'sectionId', 80) ?? null;
    if (sectionId === 'private') throw new HttpError(400, 'Make the file private instead: choose who may open it.');
    const target = sectionId ?? library.sectionOf({ ...file, sectionId: undefined, isPrivate: false });
    const section = sectionIn(file.companyId, target);
    guard.requireSection(req, file.companyId, target);
    const next: FileRef = { ...file, sectionId: sectionId ?? undefined };
    if (library.isPrivate(file) !== library.isPrivate(next)) {
      // Moving in or out of a private section changes who sees the file, as making it private does.
      loadFile(req, 'manage');
      if (section.isPrivate) {
        requireOwnerNamed(file.companyId);
        requireDecided(file);
      }
    }
    library.moveFile(file, sectionId);
    res.json({ sectionId: library.sectionOf(next) });
  }));

  app.put('/library-files/:kind/:id/contract', authMiddleware, handler((req, res) => {
    const file = loadFile(req, 'edit', 'edit');
    if (library.sectionOf(file) !== 'contracts' && !library.isPrivate(file)) throw new HttpError(409, 'Move the file to Contracts first.', { code: 'NOT_A_CONTRACT' });
    const contract = contractIn(asRecord(req.body, 'body'));
    details.setContract(file.kind, file.id, contract);
    res.json(contract);
  }));

  // A design's approval: whoever may change the file sends it or takes it back; whoever manages it decides.
  app.put('/library-files/:kind/:id/review', authMiddleware, handler((req, res) => {
    const body = asRecord(req.body, 'body');
    const status = oneOf<ReviewStatus>(body.status, 'status', REVIEW_STATUSES);
    if (!status) throw new HttpError(400, 'status is required.');
    const decides = status === 'approved' || status === 'changes';
    const file = loadFile(req, decides ? 'manage' : 'edit', 'review');
    if (library.sectionOf(file) !== 'design') throw new HttpError(409, 'Only files in Design are approved here.', { code: 'NOT_A_DESIGN' });
    const note = text(body.note, 'note', 500);
    if (status === 'changes' && !note) throw new HttpError(400, 'Say what to change.');
    const before = details.review(file.kind, file.id);
    const by = { id: req.user!.id, name: req.user!.name };
    details.setReview(file.kind, file.id, status, by, note);
    const fileName = (file.kind === 'document' ? store.getDocumentById(file.id)?.title : store.getRecordAttachmentById(file.id)?.fileName) ?? '';
    withActor(req, () => {
      if (status === 'waiting' && before.status !== 'waiting') store.notifyReviewAsked(file, fileName, by.name);
      if (decides && before.askedById) store.notifyReviewed(file, fileName, before.askedById, status === 'approved', by.name, note);
    });
    const { askedById: _, ...review } = details.review(file.kind, file.id);
    res.json(review);
  }));

  app.get('/library-files/attachment/:id/thumb', authMiddleware, handler((req, res) => {
    const file = refOf('attachment', req.params.id);
    if (!file) throw new HttpError(404, 'File not found.');
    requireListed(req, file);
    const bytes = details.thumb(file.id);
    if (!bytes) throw new HttpError(404, 'No picture.');
    res.setHeader('Content-Type', thumbType(bytes) ?? 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Access may be taken away: nothing between here and the person keeps a copy.
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(bytes);
  }));

  /** The file, when the person sees it in the library's list: the list's own rule, so an employee stars a file of their task. */
  const requireListed = (req: AuthedRequest, file: FileRef): void => {
    requireCompanyAccess(req, file.companyId);
    requireModuleOn(file.companyId);
    if (guard.levelOf(req, file)) return;
    const a = file.kind === 'attachment' ? store.getRecordAttachmentById(file.id) : undefined;
    const full = allowsKey(req, file.companyId, 'documents.view', MANAGEMENT);
    const level = library.isPrivate(file) ? null : guard.sectionLevel(req, { id: library.sectionOf(file), companyId: file.companyId, isPrivate: false });
    if (level !== null && (a ? guard.recordAllows(req, a, guard.recordOf(a.entityType, a.entityId), full) : full)) return;
    throw new HttpError(404, 'File not found.');
  };
  const requireModuleOn = (companyId: string): void => {
    if (!store.isModuleEnabled(companyId, 'documents')) throw new HttpError(404, 'File not found.');
  };
  const listedFile = (req: AuthedRequest): FileRef => {
    const kind = req.params.kind as FileKind;
    const file = FILE_KINDS.includes(kind) ? refOf(kind, req.params.id) : undefined;
    if (!file) throw new HttpError(404, 'File not found.');
    requireListed(req, file);
    return file;
  };

  // Each person's own: nobody else sees them. A session in someone else's name leaves no trace in theirs.
  app.put('/library-files/:kind/:id/star', authMiddleware, handler((req, res) => {
    const file = listedFile(req);
    const starred = asRecord(req.body, 'body').starred === true;
    if (!guard.impersonated(req)) {
      if (starred) details.mark(req.user!.id, 'star', file.kind, file.id);
      else details.unstar(req.user!.id, file.kind, file.id);
    }
    res.json({ starred });
  }));
  app.post('/library-files/:kind/:id/opened', authMiddleware, handler((req, res) => {
    const file = listedFile(req);
    if (!guard.impersonated(req)) details.mark(req.user!.id, 'open', file.kind, file.id);
    res.status(204).end();
  }));

  // ── Sections ───────────────────────────────────────────────────────

  app.post('/companies/:companyId/library/sections', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    requireCompanyAccess(req, companyId);
    if (!guard.isAdmin(req, companyId) && !guard.isOwner(req, companyId)) throw ctx.forbidden(companyId, 'people.manage_roles');
    const body = asRecord(req.body, 'body');
    const isPrivate = body.isPrivate === true;
    if (isPrivate) {
      requireOwnerNamed(companyId);
      if (guard.impersonated(req)) throw new HttpError(403, 'Private files are closed while signed in as someone else.', { code: 'IMPERSONATION' });
    }
    res.status(201).json(library.createSection(companyId, { ...sectionInput(body), isPrivate }, req.user!.id));
  }));

  const customSection = (req: AuthedRequest): Section => {
    const section = library.customSection(req.params.id);
    if (!section) throw new HttpError(404, 'Section not found.');
    requireConfigure(req, section);
    requireCompanyAccess(req, section.companyId);
    return section;
  };
  app.put('/library-sections/:id', authMiddleware, handler((req, res) => {
    const section = customSection(req);
    res.json(library.updateSection(section.id, sectionInput(asRecord(req.body, 'body'))));
  }));
  app.delete('/library-sections/:id', authMiddleware, handler((req, res) => {
    library.deleteSection(customSection(req));
    res.status(204).end();
  }));

  app.get('/companies/:companyId/library/sections/:sectionId/access', authMiddleware, handler((req, res) => {
    requireCompanyAccess(req, req.params.companyId);
    const section = sectionIn(req.params.companyId, req.params.sectionId);
    requireConfigure(req, section);
    res.json({ grants: library.grants(section.companyId, section.id).map((g) => (g.kind === 'user' ? { ...g, name: userName(g.value) } : g)) });
  }));
  app.put('/companies/:companyId/library/sections/:sectionId/access', authMiddleware, handler((req, res) => {
    requireCompanyAccess(req, req.params.companyId);
    const section = sectionIn(req.params.companyId, req.params.sectionId);
    requireConfigure(req, section);
    library.setGrants(section.companyId, section.id, parseGrants(section, asRecord(req.body, 'body').grants));
    res.json({ grants: library.grants(section.companyId, section.id) });
  }));

  // Names to choose from when giving access.
  app.get('/companies/:companyId/library/subjects', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    requireCompanyAccess(req, companyId);
    res.json({
      people: peopleIn(companyId).map((u) => ({ id: u.id, name: u.name, nameAr: u.nameAr, nameEn: u.nameEn })),
      teams: store.approvals.teams(companyId).map((t) => ({ id: t.id, name: t.name })),
      departments: store.listDepartments(companyId).map((d) => ({ id: d.id, name: d.name })),
      roles: ROLE_VALUES,
    });
  }));

  // ── Owners ─────────────────────────────────────────────────────────

  /** The platform administrator names the first owner; from then on only an owner changes them. */
  const mayNameOwners = (req: AuthedRequest, companyId: string): boolean =>
    guard.isOwner(req, companyId) || (!library.allOwners(companyId).length && Boolean(req.user!.isSuperAdmin) && !guard.impersonated(req));

  app.get('/companies/:companyId/library/owners', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    requireCompanyAccess(req, companyId);
    const own = library.ownersOf(companyId);
    if (!guard.isAdmin(req, companyId) && !mayNameOwners(req, companyId)) throw ctx.forbidden(companyId, 'people.manage_roles');
    res.json({
      owners: own.map((id) => ({ userId: id, name: userName(id) })),
      fromGroup: library.allOwners(companyId).filter((id) => !own.includes(id)).map((id) => ({ userId: id, name: userName(id) })),
      canChange: mayNameOwners(req, companyId),
    });
  }));
  app.put('/companies/:companyId/library/owners', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    requireCompanyAccess(req, companyId);
    if (!mayNameOwners(req, companyId)) throw new HttpError(403, 'Only a library owner can change the owners.', { code: 'LIBRARY_OWNER_ONLY' });
    const { userIds } = asRecord(req.body, 'body');
    if (!Array.isArray(userIds) || userIds.some((id) => typeof id !== 'string')) throw new HttpError(400, 'userIds must be a list.');
    const known = new Set([...peopleIn(companyId).map((u) => u.id), ...library.ownersOf(companyId)]);
    if (userIds.some((id) => !known.has(id))) throw new HttpError(400, 'Choose people who work in this company.');
    if (!userIds.length) throw new HttpError(409, 'Keep at least one library owner.', { code: 'LAST_LIBRARY_OWNER' });
    library.setOwners(companyId, userIds as string[], req.user!.id);
    res.json({ owners: library.ownersOf(companyId) });
  }));
}
