/** Pure helpers for finance lists that may hold several companies' rows. */
import { sumByCurrency, type CurrencyTotal } from '@/lib/money-by-currency';

/** Newest first, whichever company. */
export const newestFirst = <T>(rows: readonly T[], dateOf: (row: T) => Date): T[] =>
  [...rows].sort((a, b) => dateOf(b).getTime() - dateOf(a).getTime());

/** A document's amount in its company's currency, summed per currency. */
export const inCompanyCurrencies = <T extends { companyId: string }>(
  rows: readonly T[],
  currencyOf: (companyId: string) => string,
  valueOf: (row: T) => number,
  emptyCurrency: string,
): CurrencyTotal[] => sumByCurrency(rows, (r) => currencyOf(r.companyId), valueOf, emptyCurrency);

/** The template a document shows with: its own, else its company's default, else its company's first. */
export function templateFor<T extends { id: string; companyId?: string; isDefault?: boolean }>(templates: readonly T[], companyId: string, templateId?: string): T | undefined {
  const own = templates.filter((t) => t.companyId === companyId);
  return own.find((t) => t.id === templateId) ?? own.find((t) => t.isDefault) ?? own[0];
}
