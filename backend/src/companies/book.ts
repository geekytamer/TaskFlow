import { sharedSubtreeIds, topOf } from './tree';

/**
 * One contact book for a group (phase 3, review 2026-12-09 §5). The group with
 * no register of its own (the umbrella) owns the book of every company under
 * it that shares the group's work; a separate company, a company of a group
 * whose top is a real company, and a lone company each keep their own.
 * Documents stay in their issuing company and may use any contact of its book.
 */
export interface BookNode {
  id: string;
  parentCompanyId?: string | null;
  isUmbrella?: boolean;
  keepsSeparate?: boolean;
}

/** Refusal for copying or linking a contact inside the book that already holds it for every company. */
export const BOOK_SHARED = 'This contact is in the group\'s contact book: every company of the group already uses it.';

const separateOf = (nodes: readonly BookNode[]) => new Set(nodes.filter((n) => n.keepsSeparate).map((n) => n.id));

/** Whose book a company's contacts live in. */
export function bookOwnerOf(nodes: readonly BookNode[], companyId: string): string {
  const top = topOf(nodes, companyId);
  if (top === companyId) return companyId;
  if (!nodes.find((n) => n.id === top)?.isUmbrella) return companyId;
  return sharedSubtreeIds(nodes, top, separateOf(nodes)).includes(companyId) ? top : companyId;
}

/** The companies that share a book, its owner first. A company that owns no shared book: only itself. */
export function bookMemberIds(nodes: readonly BookNode[], ownerId: string): string[] {
  const owner = nodes.find((n) => n.id === ownerId);
  if (!owner?.isUmbrella || owner.parentCompanyId) return [ownerId];
  return sharedSubtreeIds(nodes, ownerId, separateOf(nodes));
}
