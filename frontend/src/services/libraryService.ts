import { API_BASE_URL, apiFetch, getStoredToken } from '@/lib/api-client';
import type { Paper } from '@/modules/documents/lib/papers';

/** Which company paper a file is, its number and its dates (YYYY-MM-DD); null clears one. */
export interface PaperFields { paperType?: string | null; paperNumber?: string | null; issuedOn?: string | null; expiresOn?: string | null }

/** Documents → Library (spec 2026-11-06-documents-hub-design). */
export interface LibraryItem {
  id: string;
  kind: 'attachment' | 'document';
  name: string;
  mimeType?: string;
  sizeBytes?: number;
  folder?: string;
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
  /** Whose it is, when several companies are listed together. */
  companyId?: string;
  /** Where the search words appear inside the file, when they matched its text. */
  snippet?: string;
  sectionId: string;
  /** Only its named people and the library owners see it. */
  isPrivate: boolean;
  /** What this person may do with it. */
  can: { edit: boolean; manage: boolean };
  starred: boolean;
  /** When this person last opened it; only in their recently opened list. */
  openedAt?: string;
  hasThumb: boolean;
  contract?: LibraryContract;
  /** Where its dates stand, in Contracts and Company papers. */
  term?: TermState;
  review?: DesignReview;
  campaign?: NamedRef;
  client?: NamedRef;
}

export interface NamedRef { id: string; name: string }
export interface LibraryContract { party?: string; startsOn?: string; endsOn?: string }
export type TermState = 'active' | 'soon' | 'expired' | 'open';
export type ReviewStatus = 'draft' | 'waiting' | 'changes' | 'approved';
export interface DesignReview { status: ReviewStatus; note?: string; byName?: string; at?: string }

export interface LibrarySection {
  id: string;
  name: string;
  nameAr?: string;
  icon: string;
  isPrivate: boolean;
  builtIn: boolean;
  count: number;
  /** Invoices or agreements it lists besides its files. */
  records: number;
  /** It has an access list of its own. */
  restricted: boolean;
  canAdd: boolean;
  canConfigure: boolean;
  /** On a whole group: the companies it is in where this person may change who uses it. */
  configureIn?: string[];
}

export interface LibraryRights { hasOwner: boolean; isOwner: boolean; canNameOwners: boolean; canAddSection: boolean }
export type AccessLevel = 'view' | 'edit' | 'manage';
export type GrantKind = 'user' | 'team' | 'department' | 'role';
export interface Grant { kind: GrantKind; value: string; level: AccessLevel; name?: string }
export interface FilePerson { userId: string; level: AccessLevel; name?: string }
export interface FileAccess {
  isPrivate: boolean;
  sectionId: string;
  inPrivateSection: boolean;
  people: FilePerson[];
  /** Roles, teams and departments it is given to. */
  grants?: Grant[];
  owners: Array<{ userId: string; name: string }>;
  log: Array<{ userId: string; userName?: string; action: string; at: string }>;
}
export interface LibrarySubjects {
  people: Array<{ id: string; name: string; nameAr?: string; nameEn?: string }>;
  teams: Array<{ id: string; name: string }>;
  departments: Array<{ id: string; name: string }>;
  roles: string[];
}

export interface LibraryPage {
  items: LibraryItem[];
  /** More than the newest 500 matched: search or filter to narrow. */
  truncated: boolean;
  folders: string[];
  /** Files in each folder, the folders inside it included ("A" counts "A / B"). */
  folderCounts?: Record<string, number>;
  total: number;
  uploaders: Array<{ id: string; name: string }>;
  sections: LibrarySection[];
  library: LibraryRights;
  parties: string[];
  clients: NamedRef[];
  campaigns: NamedRef[];
}

export interface LibraryFilters { q?: string; section?: string; source?: string; folder?: string; uploader?: string; from?: string; to?: string;
  mine?: string; term?: string; review?: string; paperType?: string; party?: string; client?: string; campaign?: string;
  /** Which of a section's two lists is open, and the invoices' own filters: not the files'. */
  view?: string; kind?: string; pay?: string;
}

const LIST_ONLY = new Set(['view', 'kind', 'pay']);

export async function getLibrary(
  companyId: string,
  filters: LibraryFilters = {},
): Promise<LibraryPage> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value?.trim() && !LIST_ONLY.has(key)) params.set(key, value.trim());
  const query = params.toString();
  const page = await apiFetch<LibraryPage>(`/companies/${companyId}/library${query ? `?${query}` : ''}`);
  return { ...page, items: page.items.map((item) => ({ ...item, createdAt: new Date(item.createdAt) })) };
}

export async function uploadToLibrary(
  companyId: string,
  data: {
    fileName: string; mimeType?: string; sizeBytes?: number; contentBase64: string; folder?: string;
    /** A section id, or "auto": the one its name points to. */
    sectionId?: string; people?: FilePerson[]; grants?: Grant[]; thumbBase64?: string; campaignId?: string;
    /** Already in the library (the same bytes, under any name or folder): not added again; the answer names that file. */
    skipSame?: boolean;
  } & LibraryContract & PaperFields,
): Promise<{ id: string; skipped?: boolean; fileName?: string; folder?: string }> {
  return apiFetch<{ id: string; skipped?: boolean; fileName?: string; folder?: string }>(`/companies/${companyId}/library/files`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

/** A file nobody placed yet, and the section its name or words point to. */
export interface SortSuggestion { kind: 'attachment'; id: string; fileName: string; folder: string | null; from: string; to: string; because: string }
export const getLibrarySuggestions = (companyId: string) =>
  apiFetch<{ items: SortSuggestion[]; truncated: boolean }>(`/companies/${companyId}/library/suggestions`);

/** Renames a folder (and the folders inside it) on the files this person may change; an empty name takes them out of it. */
export const renameFolder = (companyId: string, from: string, to: string) =>
  apiFetch<{ moved: number; left: number }>(`/companies/${companyId}/library/folders`, { method: 'PUT', body: JSON.stringify({ from, to }) });

export async function updateLibraryFile(
  attachmentId: string,
  updates: { fileName?: string; folder?: string } & PaperFields,
): Promise<void> {
  await apiFetch(`/record-attachments/${attachmentId}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

/** A company's legal papers, every version. */
export async function getPapers(companyId: string): Promise<Paper[]> {
  const rows = await apiFetch<Paper[]>(`/companies/${companyId}/papers`);
  return rows.map((p) => ({ ...p, createdAt: new Date(p.createdAt) }));
}

const put = (body: unknown) => ({ method: 'PUT', body: JSON.stringify(body) });

/** Names to choose from when giving access. */
export const getLibrarySubjects = (companyId: string) => apiFetch<LibrarySubjects>(`/companies/${companyId}/library/subjects`);

export const getFileAccess = (item: Pick<LibraryItem, 'kind' | 'id'>) => apiFetch<FileAccess>(`/library-files/${item.kind}/${item.id}/access`);
export const setFileAccess = (item: Pick<LibraryItem, 'kind' | 'id'>, access: { isPrivate: boolean; people: FilePerson[]; grants?: Grant[] }) =>
  apiFetch(`/library-files/${item.kind}/${item.id}/access`, put({
    ...access,
    people: access.people.map(({ userId, level }) => ({ userId, level })),
    grants: (access.grants ?? []).map(({ kind, value, level }) => ({ kind, value, level })),
  }));

/** One list from the access window, split as the server keeps it: people by name, and roles, teams, departments. */
export const splitAccess = (list: Grant[]): { people: FilePerson[]; grants: Grant[] } => ({
  people: list.filter((g) => g.kind === 'user').map((g) => ({ userId: g.value, level: g.level })),
  grants: list.filter((g) => g.kind !== 'user').map(({ kind, value, level }) => ({ kind, value, level })),
});
/** null puts it back where its record files it. */
export const moveToSection = (item: Pick<LibraryItem, 'kind' | 'id'>, sectionId: string | null) =>
  apiFetch(`/library-files/${item.kind}/${item.id}/section`, put({ sectionId }));

export interface SectionInput { name: string; nameAr?: string; icon: string }
export const createSection = (companyId: string, input: SectionInput & { isPrivate: boolean }) =>
  apiFetch<{ id: string }>(`/companies/${companyId}/library/sections`, { method: 'POST', body: JSON.stringify(input) });
export const updateSection = (id: string, input: SectionInput) => apiFetch(`/library-sections/${id}`, put(input));
export const deleteSection = (id: string) => apiFetch(`/library-sections/${id}`, { method: 'DELETE' });

const accessPath = (companyId: string, sectionId: string) => `/companies/${companyId}/library/sections/${sectionId}/access`;
export const getSectionAccess = (companyId: string, sectionId: string) => apiFetch<{ grants: Grant[] }>(accessPath(companyId, sectionId));
export const setSectionAccess = (companyId: string, sectionId: string, grants: Grant[]) =>
  apiFetch(accessPath(companyId, sectionId), put({ grants: grants.map(({ kind, value, level }) => ({ kind, value, level })) }));

export interface LibraryOwners { owners: Array<{ userId: string; name: string }>; fromGroup: Array<{ userId: string; name: string }>; canChange: boolean }
export const getLibraryOwners = (companyId: string) => apiFetch<LibraryOwners>(`/companies/${companyId}/library/owners`);
export const setLibraryOwners = (companyId: string, userIds: string[]) => apiFetch(`/companies/${companyId}/library/owners`, put({ userIds }));

// ── Contracts, designs, and each person's own marks ──────────────────

type FileKey = Pick<LibraryItem, 'kind' | 'id'>;
export const setContract = (item: FileKey, contract: LibraryContract) => apiFetch(`/library-files/${item.kind}/${item.id}/contract`, put(contract));
export const setReview = (item: FileKey, status: ReviewStatus, note?: string) => apiFetch<DesignReview>(`/library-files/${item.kind}/${item.id}/review`, put({ status, note }));
export const setStarred = (item: FileKey, starred: boolean) => apiFetch(`/library-files/${item.kind}/${item.id}/star`, put({ starred }));
export const markOpened = (item: FileKey) => apiFetch(`/library-files/${item.kind}/${item.id}/opened`, { method: 'POST' });

// ── Invoices and agreements, read from where they are kept ───────────

export type PayState = 'draft' | 'unpaid' | 'overdue' | 'paid';
export type InvoiceFile = Pick<LibraryItem, 'id' | 'kind' | 'name' | 'mimeType' | 'hasContent' | 'url'>;
export interface InvoiceRow {
  id: string; kind: 'invoice' | 'bill'; number: string; ref?: string; party: string; issuedOn: string; dueOn: string;
  amount: number; left: number; currency: string; state: PayState; files: InvoiceFile[]; companyId?: string;
}
export interface InvoiceTotal { kind: 'invoice' | 'bill'; currency: string; amount: number; left: number }
export interface InvoicePage { rows: InvoiceRow[]; total: number; truncated: boolean; parties: string[]; totals: InvoiceTotal[] }

export function getLibraryInvoices(companyId: string, f: LibraryFilters): Promise<InvoicePage> {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries({ q: f.q, kind: f.kind, state: f.pay, party: f.party, from: f.from, to: f.to })) if (value?.trim()) params.set(name, value.trim());
  return apiFetch<InvoicePage>(`/companies/${companyId}/library/invoices?${params}`);
}

export interface AgreementRow {
  id: string; status: 'sent' | 'accepted' | 'declined'; party: string; campaignId: string; campaignName: string;
  sentAt?: string; acceptedAt?: string; endsOn?: string; companyId?: string;
}
export const getLibraryAgreements = (companyId: string, q?: string) =>
  apiFetch<AgreementRow[]>(`/companies/${companyId}/library/agreements${q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);

/** A file's bytes: these routes need the sign-in, so a plain link or <img> can't open them. */
export async function fetchFile(path: string): Promise<Blob> {
  const res = await fetch(`${API_BASE_URL}${path}`, { headers: { Authorization: `Bearer ${getStoredToken() ?? ''}` } });
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { message?: string } | null;
    throw new Error(body?.message || `HTTP ${res.status}`);
  }
  return res.blob();
}
/** The words inside a file, for the kinds a browser can't show. */
export const getFileText = (item: FileKey) =>
  apiFetch<{ text: string }>(`/${item.kind === 'document' ? 'documents' : 'record-attachments'}/${item.id}/text`);
