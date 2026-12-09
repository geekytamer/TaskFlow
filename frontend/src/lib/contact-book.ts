/**
 * One contact book for a group (phase 3, review 2026-12-09 §5). The same rule
 * as the server's companies/book.ts: a company that shares a group's work
 * uses the book of the group with no register of its own (the umbrella) at
 * the top; a separate company, or any company of a group whose top is a real
 * company, keeps its own.
 */
import { sharedSubtree, type TreeCompany } from './company-tree';

export interface BookCompany extends TreeCompany {
  isUmbrella?: boolean;
  /** From the server: the company whose book this one uses (known even when that group isn't in this person's list). */
  contactBookId?: string;
}

const topOf = (companies: readonly BookCompany[], id: string): string => {
  const byId = new Map(companies.map((c) => [c.id, c]));
  let current = id;
  const seen = new Set<string>();
  while (!seen.has(current)) {
    seen.add(current);
    const parent = byId.get(current)?.parentCompanyId;
    if (!parent || !byId.has(parent)) return current;
    current = parent;
  }
  return current;
};

/** Whose contact book a company uses. */
export function bookOwnerOf(companies: readonly BookCompany[], companyId: string): string {
  const told = companies.find((c) => c.id === companyId)?.contactBookId;
  if (told) return told;
  const top = topOf(companies, companyId);
  if (top === companyId || !companies.find((c) => c.id === top)?.isUmbrella) return companyId;
  return sharedSubtree(companies, top).includes(companyId) ? top : companyId;
}

/** Whether a company's contacts are kept in a book several companies share (a group's): nothing to copy or link there. */
export function sharesGroupBook(companies: readonly BookCompany[], companyId: string): boolean {
  const book = bookOwnerOf(companies, companyId);
  return Boolean(companies.find((c) => c.id === book)?.isUmbrella)
    || companies.some((c) => c.id !== book && bookOwnerOf(companies, c.id) === book);
}

/** How many different books these companies use (one: nobody needs to choose where a contact goes). */
export function bookCount(companies: readonly BookCompany[], ids: readonly string[]): number {
  return new Set(ids.map((id) => bookOwnerOf(companies, id))).size;
}

/** A group's book is answered by each of its companies: keep each contact once. */
export function oncePerContact<T extends { id: string }>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)));
}
