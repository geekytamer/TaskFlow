/**
 * One list of a whole group's manufacturing records, in the order each
 * company's list already uses: recipes by name, work orders newest first.
 */
export function recipesByName<T extends { name: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name));
}

const time = (v: Date | string | null | undefined): number => (v ? new Date(v).getTime() || 0 : 0);

export function newestFirst<T extends { createdAt?: Date | string | null }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => time(b.createdAt) - time(a.createdAt));
}
