/**
 * Leave across a whole group (wave 4 of the one-profile spec): each company
 * keeps its own leave types (leave is counted where a person is registered),
 * but the group sees and edits them once, by name.
 */
export interface TypeLike { id: string; companyId: string; name: string; paid: boolean }

export interface GroupLeaveType<T extends TypeLike = TypeLike> {
  /** The name as first written, the key folded. */
  name: string;
  key: string;
  /** Paid where every company has it paid; mixed shows as unpaid with `mixed`. */
  paid: boolean;
  mixed: boolean;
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
    } else {
      byKey.set(key, { name: t.name.trim(), key, paid: t.paid, mixed: false, types: [t] });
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
