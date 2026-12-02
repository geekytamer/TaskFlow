/**
 * Linked copies (group wave 3): the same client, supplier, service or product
 * kept by several companies of one group. Each record keeps its own company;
 * copies share a `groupLinkId`. Only the shared fields below travel between
 * them; money, stock and private notes never do.
 */

export type LinkKind = 'contact' | 'item';

export const SHARED_CONTACT_FIELDS = ['name', 'nameAr', 'nameEn', 'legalName', 'contactPerson', 'email', 'phone', 'address', 'taxNumber', 'kind'] as const;
export const SHARED_ITEM_FIELDS = ['name', 'nameAr', 'nameEn', 'category', 'unit', 'vatApplicable'] as const;

export const isLinkKind = (value: unknown): value is LinkKind => value === 'contact' || value === 'item';

/** The shared part of an update: what may travel to linked copies. */
export function sharedPart<T extends readonly string[]>(fields: T, updates: Record<string, unknown>): Partial<Record<T[number], unknown>> {
  const out: Record<string, unknown> = {};
  for (const f of fields) if (updates[f] !== undefined) out[f] = updates[f];
  return out as Partial<Record<T[number], unknown>>;
}

/** Keys for match suggestions: tax number, phone (last 8 digits), name (lower case, no spaces). */
export function matchKeys(r: { taxNumber?: string | null; phone?: string | null; name?: string | null; nameAr?: string | null; nameEn?: string | null }): string[] {
  const keys: string[] = [];
  const tax = (r.taxNumber ?? '').replace(/\s/g, '').toUpperCase();
  if (tax.length >= 5) keys.push(`tax:${tax}`);
  const phone = (r.phone ?? '').replace(/\D/g, '');
  if (phone.length >= 8) keys.push(`phone:${phone.slice(-8)}`);
  for (const n of [r.name, r.nameAr, r.nameEn]) {
    const name = (n ?? '').toLowerCase().replace(/\s+/g, '');
    if (name.length >= 3) keys.push(`name:${name}`);
  }
  return [...new Set(keys)];
}

/**
 * Groups records that look like the same thing in two or more companies.
 * Each record joins the first group one of its keys opens; a group is kept
 * only when it spans two companies.
 */
export function suggestMatches<T extends { id: string; companyId: string }>(records: T[], keysOf: (r: T) => string[]): Array<{ key: string; records: T[] }> {
  const groups: Array<{ key: string; records: T[] }> = [];
  const byKey = new Map<string, { key: string; records: T[] }>();
  for (const record of records) {
    const keys = keysOf(record);
    const found = keys.map((k) => byKey.get(k)).find(Boolean);
    const group = found ?? { key: keys[0], records: [] };
    if (!found) groups.push(group);
    group.records.push(record);
    for (const k of keys) if (!byKey.has(k)) byKey.set(k, group);
  }
  return groups.filter((g) => g.key && new Set(g.records.map((r) => r.companyId)).size >= 2);
}
