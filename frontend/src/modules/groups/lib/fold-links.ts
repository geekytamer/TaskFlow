/**
 * The same client, supplier, service or product kept by several companies of
 * a group (wave 3): rows that share a `groupLinkId` are shown once. A link
 * counts only inside the open tree; a company that left is shown on its own.
 */

export interface LinkedRow { id: string; companyId: string; groupLinkId?: string | null }

/** Rows of the same thing in several companies, shown once. The first row the viewer can see leads. */
export interface Folded<T> { lead: T; copies: T[]; companyIds: string[] }

export function foldLinks<T extends LinkedRow>(rows: T[], treeIds: readonly string[]): Folded<T>[] {
  const out: Folded<T>[] = [];
  const byLink = new Map<string, Folded<T>>();
  for (const row of rows) {
    const key = row.groupLinkId && treeIds.includes(row.companyId) ? row.groupLinkId : null;
    const found = key ? byLink.get(key) : undefined;
    if (found) { found.copies.push(row); found.companyIds.push(row.companyId); continue; }
    const f: Folded<T> = { lead: row, copies: [], companyIds: [row.companyId] };
    out.push(f);
    if (key) byLink.set(key, f);
  }
  return out;
}

/** Every row of a folded entry, the lead first. */
export const rowsOf = <T,>(f: Folded<T>): T[] => [f.lead, ...f.copies];

/** Companies of the tree without a copy yet where the person may create one. */
export function companiesToAdd<T extends LinkedRow>(folded: Folded<T>, treeIds: readonly string[], canCreate: (companyId: string) => boolean): string[] {
  return treeIds.filter((id) => !folded.companyIds.includes(id) && canCreate(id));
}

/**
 * A document's picker: its own company's records first; other companies'
 * records after, one per link, leaving out those the company already has a copy of.
 */
export function pickerOptions<T extends LinkedRow>(rows: T[], companyId: string, treeIds: readonly string[]): { own: T[]; others: T[] } {
  const own = rows.filter((r) => r.companyId === companyId);
  const ownLinks = new Set(own.map((r) => r.groupLinkId).filter(Boolean));
  const others = foldLinks(rows.filter((r) => r.companyId !== companyId), treeIds)
    .map((f) => f.lead)
    .filter((r) => !(r.groupLinkId && treeIds.includes(r.companyId) && ownLinks.has(r.groupLinkId)));
  return { own, others };
}

/** A suggestion is the same whatever key found it: the records it pairs. */
export const dismissKey = <T extends { records: Array<{ id: string }> }>(s: T): string => s.records.map((r) => r.id).sort().join('+');

export function visibleSuggestions<T extends { records: Array<{ id: string }> }>(suggestions: T[], dismissed: ReadonlySet<string>): T[] {
  return suggestions.filter((s) => !dismissed.has(dismissKey(s)));
}

/** A catalogue row's lines: each company's copy with its own price and, for a stocked product, its own stock. */
export function catalogueLines<T extends LinkedRow & { salePrice?: number | null; onHand?: number; tracksInventory?: boolean }>(folded: Folded<T>): Array<{ id: string; companyId: string; price: number | null; onHand: number | null }> {
  return rowsOf(folded).map((r) => ({ id: r.id, companyId: r.companyId, price: r.salePrice ?? null, onHand: r.tracksInventory ? r.onHand ?? 0 : null }));
}
