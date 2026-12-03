import type { CompanyRoleAssignment, UserRole } from '../types';

/**
 * Where a person works, as the platform's super admin set it (spec
 * 2026-11-30, "one team, many registers"). `null` = as before: the
 * companies they are a member of, with the switcher.
 *
 * - company: one company only (e.g. the Peak team).
 * - group: every company of a group, with one role. `given` lists the
 *   memberships the scope added, so only those change or go when the group
 *   changes; a role the person already had in a company is never touched.
 */
export type WorkScope =
  | { kind: 'company'; companyId: string }
  | { kind: 'group'; groupId: string; role: UserRole; given: string[]; left?: string[] };

export const SCOPE_ROLES: readonly UserRole[] = ['Admin', 'Manager', 'Employee', 'Accountant'];

/**
 * The memberships a group scope leads to.
 *
 * - The person's own memberships are kept as they are.
 * - A membership the scope gave stays the scope's only while it still holds
 *   the scope's role: one someone changed since is the person's own from then on.
 * - One the scope gave and someone removed is not added back (`left`).
 * - The role is added in each other group company the person lacks; what the
 *   scope gave in a company no longer in the group goes.
 * - `restore` (the super admin sets the scope again): nothing counts as
 *   removed, so every group company the person lacks comes back.
 */
export function planGroupScope(
  current: readonly CompanyRoleAssignment[],
  scope: { role: UserRole; prevRole?: UserRole; given: readonly string[]; left?: readonly string[]; restore?: boolean },
  treeIds: readonly string[],
): { next: CompanyRoleAssignment[]; given: string[]; left: string[] } {
  const inTree = new Set(treeIds);
  const given = new Set(scope.given);
  const ours = scope.prevRole ?? scope.role;
  const next: CompanyRoleAssignment[] = [];
  const nextGiven: string[] = [];
  for (const entry of current) {
    if (!given.has(entry.companyId) || entry.role !== ours) next.push(entry);
    else if (inTree.has(entry.companyId)) {
      next.push({ ...entry, role: scope.role });
      nextGiven.push(entry.companyId);
    }
  }
  const held = new Set(current.map((e) => e.companyId));
  const left = scope.restore
    ? new Set<string>()
    : new Set([...(scope.left ?? []), ...scope.given.filter((id) => !held.has(id))].filter((id) => inTree.has(id)));
  const now = new Set(next.map((e) => e.companyId));
  for (const id of treeIds) {
    if (now.has(id) || left.has(id)) continue;
    next.push({ companyId: id, role: scope.role });
    nextGiven.push(id);
  }
  return { next, given: nextGiven, left: [...left] };
}

/** What a group scope gave and still holds as it gave it: what goes when the scope ends. */
export function scopeGiven(current: readonly CompanyRoleAssignment[], scope: WorkScope | null): Set<string> {
  if (scope?.kind !== 'group') return new Set();
  return new Set(current.filter((e) => scope.given.includes(e.companyId) && e.role === scope.role).map((e) => e.companyId));
}

export function parseWorkScope(raw: unknown): WorkScope | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const value = JSON.parse(raw);
    if (value?.kind === 'company' && typeof value.companyId === 'string') return { kind: 'company', companyId: value.companyId };
    if (value?.kind === 'group' && typeof value.groupId === 'string' && SCOPE_ROLES.includes(value.role)) {
      const ids = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : []);
      return { kind: 'group', groupId: value.groupId, role: value.role, given: ids(value.given), left: ids(value.left) };
    }
  } catch { /* unreadable = none */ }
  return null;
}
