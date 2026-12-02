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
  | { kind: 'group'; groupId: string; role: UserRole; given: string[] };

export const SCOPE_ROLES: readonly UserRole[] = ['Admin', 'Manager', 'Employee', 'Accountant'];

/**
 * The memberships a group scope leads to: the person's own ones kept as they
 * are, the role added in each group company they lack, and what the scope gave
 * before in companies no longer in the group removed.
 */
export function planGroupScope(
  current: readonly CompanyRoleAssignment[],
  scope: { role: UserRole; given: readonly string[] },
  treeIds: readonly string[],
): { next: CompanyRoleAssignment[]; given: string[] } {
  const inTree = new Set(treeIds);
  const given = new Set(scope.given);
  const next: CompanyRoleAssignment[] = [];
  for (const entry of current) {
    if (!given.has(entry.companyId)) next.push(entry);
    else if (inTree.has(entry.companyId)) next.push({ ...entry, role: scope.role });
  }
  const held = new Set(next.map((e) => e.companyId));
  const nextGiven = scope.given.filter((id) => inTree.has(id) && held.has(id));
  for (const id of treeIds) {
    if (held.has(id)) continue;
    next.push({ companyId: id, role: scope.role });
    nextGiven.push(id);
  }
  return { next, given: nextGiven };
}

export function parseWorkScope(raw: unknown): WorkScope | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const value = JSON.parse(raw);
    if (value?.kind === 'company' && typeof value.companyId === 'string') return { kind: 'company', companyId: value.companyId };
    if (value?.kind === 'group' && typeof value.groupId === 'string' && SCOPE_ROLES.includes(value.role)) {
      return { kind: 'group', groupId: value.groupId, role: value.role, given: Array.isArray(value.given) ? value.given.filter((x: unknown) => typeof x === 'string') : [] };
    }
  } catch { /* unreadable = none */ }
  return null;
}
