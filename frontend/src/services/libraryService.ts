import { apiFetch } from '@/lib/api-client';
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
}

export interface LibrarySection {
  id: string;
  name: string;
  nameAr?: string;
  icon: string;
  isPrivate: boolean;
  builtIn: boolean;
  count: number;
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
  total: number;
  uploaders: Array<{ id: string; name: string }>;
  sections: LibrarySection[];
  library: LibraryRights;
}

export interface LibraryFilters { q?: string; section?: string; source?: string; folder?: string; uploader?: string; from?: string; to?: string }

export async function getLibrary(
  companyId: string,
  filters: LibraryFilters = {},
): Promise<LibraryPage> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value?.trim()) params.set(key, value.trim());
  const query = params.toString();
  const page = await apiFetch<LibraryPage>(`/companies/${companyId}/library${query ? `?${query}` : ''}`);
  return { ...page, items: page.items.map((item) => ({ ...item, createdAt: new Date(item.createdAt) })) };
}

export async function uploadToLibrary(
  companyId: string,
  data: { fileName: string; mimeType?: string; sizeBytes?: number; contentBase64: string; folder?: string; sectionId?: string; people?: FilePerson[] } & PaperFields,
): Promise<void> {
  await apiFetch(`/companies/${companyId}/library/files`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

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
export const setFileAccess = (item: Pick<LibraryItem, 'kind' | 'id'>, access: { isPrivate: boolean; people: FilePerson[] }) =>
  apiFetch(`/library-files/${item.kind}/${item.id}/access`, put({ ...access, people: access.people.map(({ userId, level }) => ({ userId, level })) }));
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
