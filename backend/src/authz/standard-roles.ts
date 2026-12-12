/**
 * The platform owner's own versions of the standard roles (owner 2026-12-13).
 *
 * A standard role (Admin, Manager, Accountant, Employee) is, in order:
 *   1. the version saved for that company;
 *   2. the version saved for every company;
 *   3. the original in templates.ts.
 * Owner is never changed: it is what "everything" means.
 *
 * A saved version remembers which permissions existed when it was saved
 * (`knownKeys`, `knownFields`). A permission added to the catalogue later was
 * never decided in it, so it follows the original until the version is saved
 * again; one removed from the catalogue is dropped.
 */
import type Database from 'better-sqlite3';
import { SENSITIVE_FIELDS, allPermissionKeys, isPermissionKey } from './catalogue';
import { TEMPLATES, type TemplateField, type TemplateGrant, type TemplateKey } from './templates';

export const EDITABLE_STANDARD_ROLES = ['admin', 'manager', 'accountant', 'employee'] as const;
export type EditableStandardRole = (typeof EDITABLE_STANDARD_ROLES)[number];
export const isEditableStandardRole = (key: string): key is EditableStandardRole =>
  (EDITABLE_STANDARD_ROLES as readonly string[]).includes(key);

/** What an Admin always keeps, so a company can still be run. */
export const ADMIN_KEEPS = ['people.view_roles', 'people.manage', 'people.manage_roles'] as const;

/** The stored companyId of a version for every company. */
const EVERY_COMPANY = '*';

export interface RoleContent { grants: TemplateGrant[]; fields: TemplateField[] }
export type StandardSource = 'original' | 'all' | 'company';

export class StandardRoles {
  private exists = false;

  constructor(private readonly db: Database.Database) {}

  static migrate(db: Database.Database): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS standard_role_versions (
        companyId   TEXT NOT NULL,
        key         TEXT NOT NULL,
        grants      TEXT NOT NULL,
        fields      TEXT NOT NULL,
        knownKeys   TEXT NOT NULL,
        knownFields TEXT NOT NULL,
        updatedBy   TEXT,
        updatedAt   TEXT NOT NULL,
        PRIMARY KEY (companyId, key)
      );
    `);
  }

  /** False while migrations older than the table run. */
  private ready(): boolean {
    this.exists ||= Boolean(this.db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'standard_role_versions'`).get());
    return this.exists;
  }

  private saved(companyId: string, key: TemplateKey): RoleContent | undefined {
    if (!isEditableStandardRole(key) || !this.ready()) return undefined;
    const row = this.db.prepare('SELECT * FROM standard_role_versions WHERE companyId = ? AND key = ?').get(companyId, key) as
      | { grants: string; fields: string; knownKeys: string; knownFields: string } | undefined;
    if (!row) return undefined;
    const original = TEMPLATES[key];
    const knownKeys = new Set(JSON.parse(row.knownKeys) as string[]);
    const knownFields = new Set(JSON.parse(row.knownFields) as string[]);
    const fieldKeys = new Set(SENSITIVE_FIELDS.map((f) => f.key));
    return {
      grants: [
        ...(JSON.parse(row.grants) as TemplateGrant[]).filter((g) => isPermissionKey(g.key)),
        ...original.grants.filter((g) => !knownKeys.has(g.key)),
      ],
      fields: [
        ...(JSON.parse(row.fields) as TemplateField[]).filter((f) => fieldKeys.has(f.key)),
        ...original.fields.filter((f) => !knownFields.has(f.key)),
      ],
    };
  }

  /** What a standard role holds in a company (null: in companies without their own version). */
  content(companyId: string | null, key: TemplateKey): RoleContent & { source: StandardSource } {
    const own = companyId ? this.saved(companyId, key) : undefined;
    if (own) return { ...own, source: 'company' };
    const all = this.saved(EVERY_COMPANY, key);
    if (all) return { ...all, source: 'all' };
    return { grants: TEMPLATES[key].grants, fields: TEMPLATES[key].fields, source: 'original' };
  }

  /** Companies with their own version of a role: a change for every company leaves them as they are. */
  companiesWithOwn(key: string): string[] {
    if (!this.ready()) return [];
    return (this.db.prepare('SELECT companyId FROM standard_role_versions WHERE key = ? AND companyId != ?').all(key, EVERY_COMPANY) as Array<{ companyId: string }>)
      .map((r) => r.companyId);
  }

  save(companyId: string | null, key: EditableStandardRole, content: RoleContent, actorId: string | null): void {
    this.db.prepare(
      `INSERT OR REPLACE INTO standard_role_versions (companyId, key, grants, fields, knownKeys, knownFields, updatedBy, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      companyId ?? EVERY_COMPANY, key, JSON.stringify(content.grants), JSON.stringify(content.fields),
      JSON.stringify(allPermissionKeys()), JSON.stringify(SENSITIVE_FIELDS.map((f) => f.key)), actorId, new Date().toISOString(),
    );
  }

  remove(companyId: string | null, key: EditableStandardRole): void {
    this.db.prepare('DELETE FROM standard_role_versions WHERE companyId = ? AND key = ?').run(companyId ?? EVERY_COMPANY, key);
  }

  forgetCompany(companyId: string): void {
    if (this.ready()) this.db.prepare('DELETE FROM standard_role_versions WHERE companyId = ?').run(companyId);
  }
}
