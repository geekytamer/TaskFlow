/**
 * Leave across a whole group (wave 4 of the one-profile spec): each company
 * keeps its own leave types (leave is counted where a person is registered),
 * but the group sees and edits them once, by name.
 */
export interface TypeLike { id: string; companyId: string; name: string; paid: boolean; deductsBalance?: boolean }

export interface GroupLeaveType<T extends TypeLike = TypeLike> {
  /** The name as first written, the key folded. */
  name: string;
  key: string;
  /** Paid where every company has it paid; mixed shows as unpaid with `mixed`. */
  paid: boolean;
  mixed: boolean;
  /** Taken from the annual balance where every company has it so; mixed shows as not with `deductsMixed`. */
  deducts: boolean;
  deductsMixed: boolean;
  types: T[];
}

export const typeKey = (name: string) => name.trim().toLocaleLowerCase();

/** One row per leave-type name, in first-seen order. */
export function groupLeaveTypes<T extends TypeLike>(types: readonly T[]): GroupLeaveType<T>[] {
  const byKey = new Map<string, GroupLeaveType<T>>();
  for (const t of types) {
    const key = typeKey(t.name);
    const row = byKey.get(key);
    if (row) {
      row.types.push(t);
      row.mixed = row.mixed || row.paid !== t.paid;
      row.paid = row.paid && t.paid;
      const deducts = t.deductsBalance ?? t.paid;
      row.deductsMixed = row.deductsMixed || row.deducts !== deducts;
      row.deducts = row.deducts && deducts;
    } else {
      byKey.set(key, { name: t.name.trim(), key, paid: t.paid, mixed: false, deducts: t.deductsBalance ?? t.paid, deductsMixed: false, types: [t] });
    }
  }
  return [...byKey.values()];
}

/** The companies (of `companyIds`) that do not have a type of this name yet. */
export function companiesWithout(name: string, companyIds: readonly string[], types: readonly TypeLike[]): string[] {
  const key = typeKey(name);
  const have = new Set(types.filter((t) => typeKey(t.name) === key).map((t) => t.companyId));
  return companyIds.filter((id) => !have.has(id));
}
