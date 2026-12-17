import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { HttpError } from '../http';

/**
 * Documents → Library sections, who may use them, and private files
 * (spec 2026-12-12). Three rules, strongest first:
 *   1. a private file (or a private section): the people named on it and the
 *      library's owners, nobody else;
 *   2. a section with an access list: whoever is on the list;
 *   3. otherwise the file's own record rule, as before sections existed.
 */

export const LEVELS = ['view', 'edit', 'manage'] as const;
export type Level = (typeof LEVELS)[number];
export const atLeast = (have: Level | null | undefined, need: Level): boolean =>
  Boolean(have) && LEVELS.indexOf(have!) >= LEVELS.indexOf(need);
const best = (levels: Level[]): Level | null =>
  levels.reduce<Level | null>((top, l) => (atLeast(top, l) ? top : l), null);

export type FileKind = 'attachment' | 'document';
export const FILE_KINDS: readonly FileKind[] = ['attachment', 'document'];

export const GRANT_KINDS = ['user', 'team', 'department', 'role'] as const;
export type GrantKind = (typeof GRANT_KINDS)[number];
export interface Grant { kind: GrantKind; value: string; level: Level }
export interface FilePerson { userId: string; level: Level }

/** Sections every company has. Not stored: only their access lists are. */
export const BUILT_IN = [
  { id: 'design', name: 'Design', nameAr: 'التصميم', icon: 'palette' },
  { id: 'invoices', name: 'Invoices', nameAr: 'الفواتير', icon: 'receipt' },
  { id: 'contracts', name: 'Contracts', nameAr: 'العقود', icon: 'signature' },
  { id: 'papers', name: 'Company papers', nameAr: 'أوراق الشركة', icon: 'landmark' },
  { id: 'work', name: 'Work files', nameAr: 'ملفات العمل', icon: 'folder' },
  { id: 'private', name: 'Private', nameAr: 'خاص', icon: 'lock' },
] as const;
const BUILT_IN_IDS: readonly string[] = BUILT_IN.map((s) => s.id);
export const isBuiltIn = (id: string): boolean => BUILT_IN_IDS.includes(id);
export const SECTION_ICONS = ['palette', 'receipt', 'signature', 'landmark', 'folder', 'lock', 'image', 'users', 'briefcase', 'star'] as const;

export interface Section { id: string; companyId: string; name: string; nameAr?: string; icon: string; isPrivate: boolean }

/** What the rules need to know of a file. */
export interface FileRef {
  kind: FileKind;
  id: string;
  companyId: string;
  entityType: string;
  paperType?: string;
  sectionId?: string;
  isPrivate?: boolean;
}

const AUTO_SECTION: Readonly<Record<string, string>> = {
  campaign: 'design',
  invoice: 'invoices', credit_note: 'invoices', payment: 'invoices', vendor_bill: 'invoices', vendor_payment: 'invoices', expense: 'invoices',
};
/** Where a file belongs until somebody moves it. */
export const autoSection = (entityType: string, paperType?: string): string =>
  (paperType ? 'papers' : AUTO_SECTION[entityType] ?? 'work');

export interface LibraryPeople {
  /** The groups above a company that share its work, nearest first (none for a separate company). */
  groupsAbove: (companyId: string) => string[];
  /** The person's company role, as approvals name it. */
  roleIn: (userId: string, companyId: string) => string | undefined;
  teamMembers: (teamId: string) => Array<{ kind: 'role' | 'user'; value: string }>;
}

const TABLE: Readonly<Record<FileKind, string>> = { attachment: 'record_attachments', document: 'documents' };

export class LibraryStore {
  constructor(private readonly db: Database.Database, private readonly people: LibraryPeople) {}

  /** Migration 200: a private file given to a role, team or department, besides people by name (owner 2026-12-13). */
  static migrateFileGrants(db: Database.Database): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS library_file_grants (
        sourceKind TEXT NOT NULL, sourceId TEXT NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL, level TEXT NOT NULL,
        PRIMARY KEY (sourceKind, sourceId, kind, value)
      );
    `);
    for (const [kind, table] of Object.entries(TABLE)) {
      db.exec(`CREATE TRIGGER IF NOT EXISTS library_${kind}_grants_gone AFTER DELETE ON ${table} BEGIN
        DELETE FROM library_file_grants WHERE sourceKind = '${kind}' AND sourceId = OLD.id;
      END;`);
    }
  }

  /** Migration 195. */
  static migrate(db: Database.Database): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS library_sections (
        id TEXT PRIMARY KEY, companyId TEXT NOT NULL, name TEXT NOT NULL, nameAr TEXT, icon TEXT NOT NULL,
        isPrivate INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_library_sections_company ON library_sections (companyId);
      CREATE TABLE IF NOT EXISTS library_section_grants (
        companyId TEXT NOT NULL, sectionId TEXT NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL, level TEXT NOT NULL,
        PRIMARY KEY (companyId, sectionId, kind, value)
      );
      CREATE TABLE IF NOT EXISTS library_file_people (
        sourceKind TEXT NOT NULL, sourceId TEXT NOT NULL, userId TEXT NOT NULL, level TEXT NOT NULL,
        PRIMARY KEY (sourceKind, sourceId, userId)
      );
      CREATE TABLE IF NOT EXISTS library_owners (
        companyId TEXT NOT NULL, userId TEXT NOT NULL, addedBy TEXT, addedAt TEXT NOT NULL,
        PRIMARY KEY (companyId, userId)
      );
      CREATE TABLE IF NOT EXISTS library_access_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT, companyId TEXT NOT NULL, sourceKind TEXT NOT NULL, sourceId TEXT NOT NULL,
        userId TEXT NOT NULL, userName TEXT, action TEXT NOT NULL, at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_library_access_log_file ON library_access_log (sourceKind, sourceId, id);
    `);
    const columns = (table: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name);
    for (const table of Object.values(TABLE)) {
      if (!columns(table).includes('sectionId')) db.exec(`ALTER TABLE ${table} ADD COLUMN sectionId TEXT;`);
      if (!columns(table).includes('isPrivate')) db.exec(`ALTER TABLE ${table} ADD COLUMN isPrivate INTEGER NOT NULL DEFAULT 0;`);
    }
    // Lists go with what they are about, whichever path deletes it. A section's
    // list keeps a deleted person's line: emptied, the section would open again.
    for (const [kind, table] of Object.entries(TABLE)) {
      db.exec(`CREATE TRIGGER IF NOT EXISTS library_${kind}_gone AFTER DELETE ON ${table} BEGIN
        DELETE FROM library_file_people WHERE sourceKind = '${kind}' AND sourceId = OLD.id;
        DELETE FROM library_access_log WHERE sourceKind = '${kind}' AND sourceId = OLD.id;
      END;`);
    }
    db.exec(`CREATE TRIGGER IF NOT EXISTS library_user_gone AFTER DELETE ON users BEGIN
      DELETE FROM library_file_people WHERE userId = OLD.id;
      DELETE FROM library_owners WHERE userId = OLD.id;
    END;`);
    // A session opened by the platform administrator in someone's name is marked:
    // it never opens private files. Ones opened before the mark existed are ended.
    if (!columns('tokens').includes('impersonatorId')) {
      db.exec('ALTER TABLE tokens ADD COLUMN impersonatorId TEXT;');
      const started = db.prepare("SELECT entityId, createdAt FROM activity_events WHERE action = 'admin_impersonate_start'")
        .all() as Array<{ entityId: string; createdAt: string }>;
      const end = db.prepare('DELETE FROM tokens WHERE userId = ? AND createdAt BETWEEN ? AND ?');
      for (const s of started) {
        const at = new Date(s.createdAt).getTime();
        if (Number.isNaN(at)) continue;
        end.run(s.entityId, new Date(at - 5000).toISOString(), new Date(at + 5000).toISOString());
      }
    }
  }

  // ── Owners ─────────────────────────────────────────────────────────

  /** People named owner on this company itself. */
  ownersOf(companyId: string): string[] {
    return (this.db.prepare('SELECT userId FROM library_owners WHERE companyId = ? ORDER BY addedAt, userId').all(companyId) as Array<{ userId: string }>)
      .map((r) => r.userId);
  }

  /** Every owner who counts for a company: its own and those of the groups it shares work with. */
  allOwners(companyId: string): string[] {
    return [...new Set([companyId, ...this.people.groupsAbove(companyId)].flatMap((id) => this.ownersOf(id)))];
  }

  isOwner(userId: string, companyId: string): boolean {
    return this.allOwners(companyId).includes(userId);
  }

  setOwners(companyId: string, userIds: string[], by: string): void {
    const next = [...new Set(userIds)];
    // Private files always have an owner behind them, or nobody could reach them once their people leave.
    if (!next.length && this.ownersOf(companyId).length) throw new HttpError(409, 'Keep at least one library owner.', { code: 'LAST_LIBRARY_OWNER' });
    this.db.transaction(() => {
      const before = new Set(this.ownersOf(companyId));
      for (const id of before) if (!next.includes(id)) this.db.prepare('DELETE FROM library_owners WHERE companyId = ? AND userId = ?').run(companyId, id);
      const add = this.db.prepare('INSERT INTO library_owners (companyId, userId, addedBy, addedAt) VALUES (?, ?, ?, ?)');
      for (const id of next) if (!before.has(id)) add.run(companyId, id, by, new Date().toISOString());
    })();
  }

  /** Companies where this person is the only library owner. */
  soleOwnerIn(userId: string): string[] {
    return (this.db.prepare(`SELECT companyId FROM library_owners GROUP BY companyId
      HAVING COUNT(*) = 1 AND MAX(userId) = ?`).all(userId) as Array<{ companyId: string }>).map((r) => r.companyId);
  }

  // ── Sections ───────────────────────────────────────────────────────

  sections(companyId: string): Section[] {
    const own = (this.db.prepare('SELECT * FROM library_sections WHERE companyId = ? ORDER BY createdAt, id').all(companyId) as any[]).map(toSection);
    const fixed: Section[] = BUILT_IN.map((s) => ({ ...s, companyId, isPrivate: s.id === 'private' }));
    return [...fixed.slice(0, -1), ...own, fixed[fixed.length - 1]];
  }

  customSection(id: string): Section | undefined {
    const row = this.db.prepare('SELECT * FROM library_sections WHERE id = ?').get(id) as any;
    return row ? toSection(row) : undefined;
  }

  createSection(companyId: string, input: { name: string; nameAr?: string; icon: string; isPrivate: boolean }, creatorId: string): Section {
    const id = crypto.randomUUID();
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO library_sections (id, companyId, name, nameAr, icon, isPrivate, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, companyId, input.name, input.nameAr ?? null, input.icon, input.isPrivate ? 1 : 0, new Date().toISOString());
      if (input.isPrivate) this.setGrants(companyId, id, [{ kind: 'user', value: creatorId, level: 'manage' }]);
    })();
    return this.customSection(id)!;
  }

  updateSection(id: string, input: { name: string; nameAr?: string; icon: string }): Section {
    this.db.prepare('UPDATE library_sections SET name = ?, nameAr = ?, icon = ? WHERE id = ?').run(input.name, input.nameAr ?? null, input.icon, id);
    return this.customSection(id)!;
  }

  deleteSection(section: Section): void {
    const held = Object.values(TABLE).some((table) => this.db.prepare(`SELECT 1 FROM ${table} WHERE sectionId = ? LIMIT 1`).get(section.id));
    if (held) throw new HttpError(409, 'Move the files out of this section first.', { code: 'SECTION_NOT_EMPTY' });
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM library_section_grants WHERE sectionId = ?').run(section.id);
      this.db.prepare('DELETE FROM library_sections WHERE id = ?').run(section.id);
    })();
  }

  grants(companyId: string, sectionId: string): Grant[] {
    return this.db.prepare('SELECT kind, value, level FROM library_section_grants WHERE companyId = ? AND sectionId = ? ORDER BY kind, value')
      .all(companyId, sectionId) as Grant[];
  }

  setGrants(companyId: string, sectionId: string, grants: Grant[]): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM library_section_grants WHERE companyId = ? AND sectionId = ?').run(companyId, sectionId);
      const add = this.db.prepare('INSERT OR REPLACE INTO library_section_grants (companyId, sectionId, kind, value, level) VALUES (?, ?, ?, ?, ?)');
      for (const g of grants) add.run(companyId, sectionId, g.kind, g.value, g.level);
    })();
  }

  /** The person's level from a section's access list: undefined when the section has none, null when they are not on it. */
  grantLevel(userId: string, companyId: string, sectionId: string): Level | null | undefined {
    const grants = this.grants(companyId, sectionId);
    if (!grants.length) return undefined;
    return best(grants.filter((g) => this.holds(userId, companyId, g)).map((g) => g.level));
  }

  /** Whether a person is who a grant names: them, their role, a team or a department of theirs, in this company. */
  private holds(userId: string, companyId: string, g: Grant): boolean {
    const role = () => this.people.roleIn(userId, companyId);
    switch (g.kind) {
      case 'user': return g.value === userId;
      case 'role': return g.value === role();
      case 'department':
        return Boolean(this.db.prepare("SELECT 1 FROM employees WHERE userId = ? AND companyId = ? AND departmentId = ? AND status != 'Terminated' LIMIT 1").get(userId, companyId, g.value));
      case 'team': {
        const r = role();
        return this.people.teamMembers(g.value).some((m) => (m.kind === 'user' ? m.value === userId : Boolean(r) && m.value === r));
      }
      default: return false;
    }
  }

  // ── Files ──────────────────────────────────────────────────────────

  sectionOf(file: FileRef): string {
    return file.sectionId ?? (file.isPrivate ? 'private' : autoSection(file.entityType, file.paperType));
  }

  isPrivate(file: FileRef): boolean {
    if (file.isPrivate) return true;
    if (!file.sectionId || isBuiltIn(file.sectionId)) return file.sectionId === 'private';
    // A section that is gone never opens what it held.
    return this.customSection(file.sectionId)?.isPrivate ?? true;
  }

  /** A person's level on a private file: its owners, its people, and its private section's people. */
  privateLevel(userId: string, file: FileRef): Level | null {
    if (this.isOwner(userId, file.companyId)) return 'manage';
    const named = this.filePeople(file.kind, file.id).find((p) => p.userId === userId)?.level ?? null;
    // Given to a role, team or department of theirs, in the file's company.
    const byGroup = best(this.fileGrants(file.kind, file.id).filter((g) => this.holds(userId, file.companyId, g)).map((g) => g.level));
    const own = best([named, byGroup].filter((l): l is Level => Boolean(l)));
    // A file made private by itself stays with its own people, wherever it is kept.
    if (file.isPrivate || !file.sectionId || isBuiltIn(file.sectionId)) return own;
    const section = this.customSection(file.sectionId);
    const shared = section ? this.grantLevel(userId, section.companyId, section.id) ?? null : null;
    return best([own, shared].filter((l): l is Level => Boolean(l)));
  }

  /** Whether someone manages this file by the library's own lists: a private file's managers, or the section's, its admins and the owners. */
  manages(userId: string, file: FileRef): boolean {
    if (this.isPrivate(file)) return this.privateLevel(userId, file) === 'manage';
    return this.isOwner(userId, file.companyId) || this.people.roleIn(userId, file.companyId) === 'Admin'
      || this.grantLevel(userId, file.companyId, this.sectionOf(file)) === 'manage';
  }

  filePeople(kind: FileKind, id: string): FilePerson[] {
    return this.db.prepare('SELECT userId, level FROM library_file_people WHERE sourceKind = ? AND sourceId = ? ORDER BY userId').all(kind, id) as FilePerson[];
  }

  /** A private file's roles, teams and departments (people by name are filePeople). */
  fileGrants(kind: FileKind, id: string): Grant[] {
    return this.db.prepare('SELECT kind, value, level FROM library_file_grants WHERE sourceKind = ? AND sourceId = ? ORDER BY kind, value').all(kind, id) as Grant[];
  }

  setFileAccess(file: FileRef, access: { isPrivate: boolean; people: FilePerson[]; grants?: Grant[] }): void {
    this.db.transaction(() => {
      this.db.prepare(`UPDATE ${TABLE[file.kind]} SET isPrivate = ? WHERE id = ?`).run(access.isPrivate ? 1 : 0, file.id);
      this.db.prepare('DELETE FROM library_file_people WHERE sourceKind = ? AND sourceId = ?').run(file.kind, file.id);
      this.db.prepare('DELETE FROM library_file_grants WHERE sourceKind = ? AND sourceId = ?').run(file.kind, file.id);
      const add = this.db.prepare('INSERT OR REPLACE INTO library_file_people (sourceKind, sourceId, userId, level) VALUES (?, ?, ?, ?)');
      const addGrant = this.db.prepare('INSERT OR REPLACE INTO library_file_grants (sourceKind, sourceId, kind, value, level) VALUES (?, ?, ?, ?, ?)');
      if (access.isPrivate) for (const p of access.people) add.run(file.kind, file.id, p.userId, p.level);
      if (access.isPrivate) for (const g of access.grants ?? []) if (g.kind !== 'user') addGrant.run(file.kind, file.id, g.kind, g.value, g.level);
      if (this.isPrivate({ ...file, isPrivate: access.isPrivate })) this.forgetNames(file);
    })();
  }

  moveFile(file: FileRef, sectionId: string | null): void {
    this.db.transaction(() => {
      this.db.prepare(`UPDATE ${TABLE[file.kind]} SET sectionId = ? WHERE id = ?`).run(sectionId, file.id);
      if (this.isPrivate({ ...file, sectionId: sectionId ?? undefined })) this.forgetNames(file);
    })();
  }

  /** A private file's name leaves what others read: the activity trail and paper reminders already sent. */
  private forgetNames(file: FileRef): void {
    this.db.prepare("DELETE FROM notifications WHERE entityType IN ('library_contract', 'library_review') AND substr(entityId, 1, ?) = ?").run(file.id.length + 1, `${file.id}:`);
    if (file.kind === 'document') {
      this.db.prepare("UPDATE activity_events SET summary = 'Private document.', metadata = NULL WHERE entityType = 'document' AND entityId = ?").run(file.id);
      return;
    }
    this.db.prepare(`UPDATE activity_events SET summary = 'Private file.', metadata = json_object('attachmentId', ?)
      WHERE action IN ('attachment_added', 'attachment_deleted') AND json_valid(metadata) AND json_extract(metadata, '$.attachmentId') = ?`).run(file.id, file.id);
    this.db.prepare("DELETE FROM notifications WHERE entityType = 'company_paper' AND substr(entityId, 1, ?) = ?").run(file.id.length + 1, `${file.id}:`);
  }

  log(file: FileRef, user: { id: string; name?: string }, action: string): void {
    this.db.prepare('INSERT INTO library_access_log (companyId, sourceKind, sourceId, userId, userName, action, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(file.companyId, file.kind, file.id, user.id, user.name ?? null, action, new Date().toISOString());
  }

  accessLog(kind: FileKind, id: string, limit = 50): Array<{ userId: string; userName?: string; action: string; at: string }> {
    return this.db.prepare('SELECT userId, userName, action, at FROM library_access_log WHERE sourceKind = ? AND sourceId = ? ORDER BY id DESC LIMIT ?')
      .all(kind, id, limit) as any[];
  }
}

const toSection = (row: any): Section => ({
  id: row.id, companyId: row.companyId, name: row.name, nameAr: row.nameAr ?? undefined, icon: row.icon, isPrivate: Boolean(row.isPrivate),
});
