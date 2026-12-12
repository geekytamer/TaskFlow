/**
 * Permissions given to one person in one company, outside any role (owner
 * 2026-12-13): on top of their role, or on their own with the "No role" main
 * role. They only ever add. One set per person and company, with an optional
 * last day; they go when the person leaves the company.
 */
import type Database from 'better-sqlite3';
import { SENSITIVE_FIELDS, isPermissionKey } from './catalogue';
import type { TemplateField, TemplateGrant } from './templates';

export interface PersonalPermissions {
  companyId: string;
  grants: TemplateGrant[];
  fields: TemplateField[];
  endsAt: string | null;
}

/** The main role of someone who holds only their own permissions. */
export const NO_ROLE_KEY = '__no_role';

export class PersonalStore {
  private exists = false;

  constructor(private readonly db: Database.Database) {}

  static migrate(db: Database.Database): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS personal_permissions (
        userId    TEXT NOT NULL,
        companyId TEXT NOT NULL,
        grants    TEXT NOT NULL,
        fields    TEXT NOT NULL,
        endsAt    TEXT,
        updatedBy TEXT,
        updatedAt TEXT NOT NULL,
        PRIMARY KEY (userId, companyId)
      );
    `);
  }

  private ready(): boolean {
    this.exists ||= Boolean(this.db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'personal_permissions'`).get());
    return this.exists;
  }

  forUser(userId: string): PersonalPermissions[] {
    if (!this.ready()) return [];
    const fieldKeys = new Set(SENSITIVE_FIELDS.map((f) => f.key));
    return (this.db.prepare('SELECT * FROM personal_permissions WHERE userId = ? ORDER BY companyId').all(userId) as Array<{ companyId: string; grants: string; fields: string; endsAt: string | null }>)
      .map((r) => ({
        companyId: r.companyId,
        grants: (JSON.parse(r.grants) as TemplateGrant[]).filter((g) => isPermissionKey(g.key)),
        fields: (JSON.parse(r.fields) as TemplateField[]).filter((f) => fieldKeys.has(f.key)),
        endsAt: r.endsAt,
      }));
  }

  get(userId: string, companyId: string): PersonalPermissions | undefined {
    return this.forUser(userId).find((p) => p.companyId === companyId);
  }

  write(userId: string, input: PersonalPermissions, actorId: string | null): void {
    const fields = input.fields.filter((f) => f.view || f.edit);
    if (!input.grants.length && !fields.length) {
      this.db.prepare('DELETE FROM personal_permissions WHERE userId = ? AND companyId = ?').run(userId, input.companyId);
      return;
    }
    this.db.prepare(
      `INSERT OR REPLACE INTO personal_permissions (userId, companyId, grants, fields, endsAt, updatedBy, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(userId, input.companyId, JSON.stringify(input.grants), JSON.stringify(fields), input.endsAt, actorId, new Date().toISOString());
  }

  /** Forgets what a person held in companies they are no longer in. */
  keepOnly(userId: string, companyIds: readonly string[]): void {
    for (const p of this.forUser(userId)) {
      if (!companyIds.includes(p.companyId)) this.db.prepare('DELETE FROM personal_permissions WHERE userId = ? AND companyId = ?').run(userId, p.companyId);
    }
  }

  forgetCompany(companyId: string): void {
    if (this.ready()) this.db.prepare('DELETE FROM personal_permissions WHERE companyId = ?').run(companyId);
  }
}
