/**
 * Where a person works, as the platform's super admin set it (server:
 * companies/work-scope.ts). Staff with a scope don't switch companies: a
 * whole-group person always opens the group, a one-company person that company.
 */
import { sharedSubtree, type TreeCompany } from './company-tree';

export type WorkScope =
  | { kind: 'company'; companyId: string }
  | { kind: 'group'; groupId: string; role: string }
  | null
  | undefined;

/** The company a person works in, when fixed; undefined = free choice (super admin, or no scope set). */
export function lockedCompany(scope: WorkScope, isSuperAdmin: boolean, reachable: readonly string[]): string | undefined {
  if (isSuperAdmin || !scope) return undefined;
  const id = scope.kind === 'group' ? scope.groupId : scope.companyId;
  return reachable.includes(id) ? id : undefined;
}

/**
 * What a fixed scope closes: for a group, the group's own companies (the
 * person works in them through the group); for one company, every other one.
 * Companies outside the group stay open to a whole-group person: they are
 * separate places (Peak, a company not yet under the group).
 */
export interface Lock { companyId: string; closed: ReadonlySet<string> }

export function lockOf<T extends TreeCompany>(scope: WorkScope, isSuperAdmin: boolean, companies: readonly T[]): Lock | undefined {
  const companyId = lockedCompany(scope, isSuperAdmin, companies.map((c) => c.id));
  if (!companyId || !scope) return undefined;
  const closed = scope.kind === 'group'
    ? sharedSubtree(companies, companyId).filter((id) => id !== companyId)
    : companies.map((c) => c.id).filter((id) => id !== companyId);
  return { companyId, closed: new Set(closed) };
}

/** A locked person still opens the practice company (the Academy). */
export function canOpen(lock: Lock | undefined, company: { id: string; isTraining?: boolean }): boolean {
  return !lock || !lock.closed.has(company.id) || Boolean(company.isTraining);
}

export function scopeLabel(scope: WorkScope, name: (companyId: string) => string, tr: (en: string, ar: string) => string, roleName: (role: string) => string = (r) => r): string {
  if (!scope) return tr('Not set yet', 'لم يُحدد بعد');
  if (scope.kind === 'company') return tr(`${name(scope.companyId)} only`, `${name(scope.companyId)} فقط`);
  return tr(`Whole group · ${roleName(scope.role)}`, `المجموعة كاملة · ${roleName(scope.role)}`);
}

/** The scope as one value for a select: "none", "group:<role>" or "company:<id>". */
export function scopeValue(scope: WorkScope): string {
  if (!scope) return 'none';
  return scope.kind === 'group' ? `group:${scope.role}` : `company:${scope.companyId}`;
}

export function scopeFromValue(value: string, groupId: string): Exclude<WorkScope, undefined> {
  if (value.startsWith('group:')) return { kind: 'group', groupId, role: value.slice(6) };
  if (value.startsWith('company:')) return { kind: 'company', companyId: value.slice(8) };
  return null;
}
