/** Which part of the app a page belongs to: the company filter is remembered per part. */
import { isGroupCompany, type TreeCompany } from './company-tree';

const SHARED: Record<string, string> = {
  tasks: 'work', projects: 'work',
  contacts: 'contacts', clients: 'contacts', suppliers: 'contacts',
};

export function sectionOf(pathname: string): string {
  const first = pathname.split('/').filter(Boolean)[0];
  return first ? SHARED[first] ?? first : 'home';
}

/**
 * The company opened on sign-in: the last one chosen, else a group the person
 * is a member of, else the first. (A platform super admin lists every company
 * but opens only their own.)
 */
export function firstCompany<T extends TreeCompany>(companies: readonly T[], storedId: string | null, memberOf: readonly string[]): T | null {
  return companies.find((c) => c.id === storedId)
    ?? companies.find((c) => memberOf.includes(c.id) && isGroupCompany(companies, c.id))
    ?? companies[0] ?? null;
}
