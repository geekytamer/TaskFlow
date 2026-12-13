/**
 * Which HR records a person sees in a company, by the scope of hr.view
 * (owner 2026-12-12: an ordinary employee sees only their own record and
 * leave, under My HR; the staff list and everyone's leave are for management).
 *
 *   - company / group: everyone (null).
 *   - team: their own records and everyone below them in the manager line.
 *   - own, or no grant: their own records only.
 */
import { scopeOf } from '../authz/can';
import type { Effective } from '../authz/evaluate';
import type { Employee } from '../types';

export function hrReach(
  staff: readonly Employee[], eff: Effective, userId: string, companyId: string, superAdmin = false,
  /** The person's own employee records in other companies of the group: a manager may be registered elsewhere. */
  ownElsewhere: readonly string[] = [],
): Set<string> | null {
  if (superAdmin) return null;
  const scope = scopeOf(eff, 'hr.view', companyId);
  if (scope === 'company' || scope === 'group') return null;
  const reach = new Set(staff.filter((e) => e.userId === userId).map((e) => e.id));
  if (scope === 'team') {
    for (const id of ownElsewhere) reach.add(id);
    let grew = true;
    while (grew) {
      grew = false;
      for (const e of staff) {
        if (e.managerId && reach.has(e.managerId) && !reach.has(e.id)) { reach.add(e.id); grew = true; }
      }
    }
    for (const id of ownElsewhere) if (!staff.some((e) => e.id === id)) reach.delete(id);
  }
  return reach;
}
