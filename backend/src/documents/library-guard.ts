import crypto from 'node:crypto';
import type { DataStore } from '../data/store';
import { HttpError } from '../http';
import { RECORD_ENTITY_MODULES } from '../permissions/company-modules';
import type { AuthedRequest } from '../routes/shared';
import type { RouteContext } from '../routes/context';
import type { DocumentRecord, RecordAttachment, UserRole } from '../types';
import { atLeast, type FileRef, type Level, type Section } from './library-store';

const MANAGEMENT: UserRole[] = ['Admin', 'Manager', 'Accountant'];

export const attachmentRef = (a: RecordAttachment): FileRef => ({
  kind: 'attachment', id: a.id, companyId: a.companyId, entityType: a.entityType, paperType: a.paperType, sectionId: a.sectionId, isPrivate: a.isPrivate,
});
export const documentRef = (d: DocumentRecord): FileRef => ({
  kind: 'document', id: d.id, companyId: d.companyId, entityType: 'document', sectionId: d.sectionId, isPrivate: d.isPrivate,
});

type Deps = Pick<RouteContext, 'requireCompanyAccess' | 'allowsKey' | 'canSee' | 'canViewProject' | 'canViewTask'> & {
  store: DataStore;
  requireModuleOn: (companyId: string, module: string) => void;
};

export type LibraryGuard = ReturnType<typeof createLibraryGuard>;

/**
 * Who may open a file, asked by every route that hands one out (its bytes,
 * text, name or a list it is in). The rules are in library-store.ts; this
 * adds the request: the record's own rule, admins, and sessions opened in
 * someone else's name, which never reach private files.
 */
export function createLibraryGuard({ store, requireCompanyAccess, requireModuleOn, allowsKey, canSee, canViewProject, canViewTask }: Deps) {
  const { library } = store;

  const impersonated = (req: AuthedRequest): boolean =>
    store.isImpersonation(String(req.headers.authorization ?? '').replace('Bearer ', '').trim());

  const isOwner = (req: AuthedRequest, companyId: string): boolean =>
    library.isOwner(req.user!.id, companyId) && !impersonated(req);

  const isAdmin = (req: AuthedRequest, companyId: string): boolean => allowsKey(req, companyId, 'people.manage_roles', ['Admin']);

  /** The person's level in a section: undefined when it has no access list (each file's record decides). */
  const sectionLevel = (req: AuthedRequest, section: Pick<Section, 'id' | 'companyId' | 'isPrivate'>): Level | null | undefined => {
    if (section.isPrivate) {
      if (impersonated(req)) return null;
      if (isOwner(req, section.companyId)) return 'manage';
      return library.grantLevel(req.user!.id, section.companyId, section.id) ?? null;
    }
    const granted = library.grantLevel(req.user!.id, section.companyId, section.id);
    if (granted === undefined) return undefined;
    return isAdmin(req, section.companyId) || isOwner(req, section.companyId) ? 'manage' : granted;
  };

  /** The record behind an attachment, by entity type (undefined when gone or unknown). */
  const recordOf = (entityType: string, id: string): any => {
    switch (entityType) {
      case 'task': return store.getTaskById(id);
      case 'project': return store.getProjectById(id);
      case 'contact': case 'client': case 'supplier':
        return store.getContactById(id) ?? (entityType === 'supplier' ? store.getSupplierById(id) : store.getClientById(id));
      case 'opportunity': return store.getOpportunityById(id);
      case 'campaign': return store.getCrmCampaignById(id);
      case 'invoice': return store.getInvoiceById(id);
      case 'credit_note': return store.getCreditNoteById(id);
      case 'vendor_bill': return store.getVendorBillById(id);
      case 'expense': return store.getExpenseById(id);
      case 'sales_order': return store.getSalesOrderById(id);
      case 'quotation': return store.getQuotationById(id);
      case 'delivery': return store.getDeliveryById(id);
      case 'purchase_order': return store.getPurchaseOrderById(id);
      case 'inventory_item': return store.getInventoryItemById(id);
      case 'employee': return store.getEmployeeById(id);
      case 'document': return store.getDocumentById(id);
      default: return undefined;
    }
  };

  /** Whether the person could open this record's attachments from the record itself. `full`: documents.view, or a section's access list in its place. */
  const recordAllows = (req: AuthedRequest, a: Pick<RecordAttachment, 'companyId' | 'entityType' | 'entityId'>, record: any, full: boolean): boolean => {
    const { companyId } = a;
    const module = RECORD_ENTITY_MODULES[a.entityType];
    if (module && !store.isModuleEnabled(companyId, module)) return false;
    if (a.entityType === 'task') return Boolean(record) && record.companyId === companyId && canViewTask(req, record);
    if (a.entityType === 'project') return Boolean(record) && record.companyId === companyId && canViewProject(req, record);
    // Everything else opens only with the management gate (requireRecordSupportAccess).
    if (!full) return false;
    switch (a.entityType) {
      case 'company': return a.entityId === companyId;
      case 'contact': case 'client': case 'supplier':
        if (store.getContactById(a.entityId)) return canSee(req, 'contacts', companyId, a.entityId);
        return allowsKey(req, companyId, 'contacts.view', MANAGEMENT);
      case 'opportunity': return canSee(req, 'opportunities', companyId, a.entityId);
      case 'campaign': return canSee(req, 'campaigns', companyId, a.entityId);
      case 'commission': return canSee(req, 'commissions', companyId, a.entityId);
      default:
        return module ? allowsKey(req, companyId, `${module}.view`, MANAGEMENT) : false;
    }
  };

  /** Files that belong to the library itself, not to a record with a rule of its own. */
  const ownFile = (file: FileRef) => file.kind === 'document' || file.entityType === 'company';

  /** What the library says about one file: a level, null = refused, undefined = the record's own rule decides. */
  const levelOf = (req: AuthedRequest, file: FileRef): Level | null | undefined => {
    if (library.isPrivate(file)) return impersonated(req) ? null : library.privateLevel(req.user!.id, file);
    const level = sectionLevel(req, { id: library.sectionOf(file), companyId: file.companyId, isPrivate: false });
    if (level === undefined || ownFile(file)) return level;
    // On a record: the list lets the person in only where the record does too; without it the record page keeps its rule.
    if (!level) return undefined;
    const a = store.getRecordAttachmentById(file.id);
    return a && recordAllows(req, a, recordOf(a.entityType, a.entityId), true) ? 'view' : undefined;
  };

  /** Not shown to this person at all: filters lists that otherwise follow the record's rule. */
  const hidden = (req: AuthedRequest, file: FileRef): boolean => levelOf(req, file) === null;

  /**
   * Asked first by each file route. True: the library lets the person do this
   * (a private file's opening is recorded). False: the route's own rule
   * decides. Refused: 404, as if the file did not exist, or 403 for someone
   * who may see it but not do this.
   */
  const open = (req: AuthedRequest, file: FileRef, need: Level, action?: string): boolean => {
    const level = levelOf(req, file);
    if (level === undefined) return false;
    if (level === null) throw new HttpError(404, file.kind === 'document' ? 'Document not found.' : 'Attachment not found.');
    if (!atLeast(level, need)) {
      // Seen through a section's list, but the record may still let them change it.
      if (!ownFile(file) && !library.isPrivate(file)) return false;
      throw new HttpError(403, 'You can open this file but not change it.', { code: 'LIBRARY_LEVEL' });
    }
    requireCompanyAccess(req, file.companyId);
    requireModuleOn(file.companyId, 'documents');
    if (action && library.isPrivate(file)) library.log(file, req.user!, action);
    return true;
  };

  /** Putting a file in a section: one with its own list (or a private one) asks for 'edit' there; 404 when it isn't theirs to see. */
  const requireSection = (req: AuthedRequest, companyId: string, sectionId: string): void => {
    const section = store.library.sections(companyId).find((s) => s.id === sectionId);
    const level = section ? sectionLevel(req, section) : null;
    if (level === undefined || atLeast(level, 'edit')) return;
    if (level === null && (!section || section.isPrivate)) throw new HttpError(404, 'Section not found.');
    throw new HttpError(403, 'You cannot add files to this section.', { code: 'LIBRARY_LEVEL' });
  };

  // A private generated document has no public page: whoever opens or prints it gets a key that lasts two minutes.
  const keys = new Map<string, { id: string; until: number }>();
  const viewKey = (documentId: string): string => {
    const now = Date.now();
    for (const [k, v] of keys) if (v.until < now) keys.delete(k);
    const key = crypto.randomBytes(24).toString('base64url');
    keys.set(key, { id: documentId, until: now + 2 * 60 * 1000 });
    return key;
  };
  const publicMayOpen = (doc: DocumentRecord, key: unknown): boolean => {
    if (!library.isPrivate(documentRef(doc))) return true;
    const held = typeof key === 'string' ? keys.get(key) : undefined;
    return Boolean(held && held.id === doc.id && held.until >= Date.now());
  };

  return { impersonated, isOwner, isAdmin, sectionLevel, recordOf, recordAllows, levelOf, hidden, open, requireSection, viewKey, publicMayOpen };
}
