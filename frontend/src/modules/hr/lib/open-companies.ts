import type { MissingCompany } from '@/lib/fan-out';
import { closedSections } from '@/modules/groups/lib/group-aware';

type SectionAccess = Parameters<typeof closedSections>[3];

/**
 * The companies an HR page of a whole group reads and acts in, and the ones it
 * names instead: refused, answered without membership (a super admin outside
 * the company: its routes refuse them), or with the page's module off. They
 * are never read, offered, or counted ("Run payroll (n companies)").
 */
export function openCompanies(
  ids: readonly string[],
  pathname: string,
  answered: (companyId: string) => boolean,
  accessOf: SectionAccess,
): { open: string[]; closed: MissingCompany[] } {
  const closed = closedSections(ids, pathname, answered, accessOf);
  const shut = new Set(closed.map((c) => c.companyId));
  return { open: ids.filter((id) => !shut.has(id)), closed };
}

/** Closed companies first, then the ones a read failed on; each named once. */
export function mergeMissing(...lists: MissingCompany[][]): MissingCompany[] {
  const seen = new Set<string>();
  return lists.flat().filter((m) => !seen.has(m.companyId) && Boolean(seen.add(m.companyId)));
}
