/** Pure helpers for finance lists that may hold several companies' rows. */
import { sumByCurrency, type CurrencyTotal } from '@/lib/money-by-currency';

/** Newest first, whichever company. */
export const newestFirst = <T>(rows: readonly T[], dateOf: (row: T) => Date): T[] =>
  [...rows].sort((a, b) => dateOf(b).getTime() - dateOf(a).getTime());

/** A document's amount in its company's currency, summed per currency. A row whose company's currency is not known is left out, never guessed. */
export const inCompanyCurrencies = <T extends { companyId: string }>(
  rows: readonly T[],
  currencyOf: (companyId: string) => string | undefined,
  valueOf: (row: T) => number,
  emptyCurrency: string,
): CurrencyTotal[] => sumByCurrency(rows.filter((r) => currencyOf(r.companyId)), (r) => currencyOf(r.companyId)!, valueOf, emptyCurrency);

/** The template a document shows with: its own, else its company's default, else its company's first. */
export function templateFor<T extends { id: string; companyId?: string; isDefault?: boolean }>(templates: readonly T[], companyId: string, templateId?: string): T | undefined {
  const own = templates.filter((t) => t.companyId === companyId);
  return own.find((t) => t.id === templateId) ?? own.find((t) => t.isDefault) ?? own[0];
}

/** One company's rows: what a form working in that company may offer. */
export const ofCompany = <T extends { companyId: string }>(rows: readonly T[], companyId: string): T[] => rows.filter((r) => r.companyId === companyId);

/** A company with a VAT number reclaims input VAT; one without cannot. */
export const inputVatRate = (company: { taxNumber?: string | null } | null | undefined): string => (company?.taxNumber ? '5' : '0');
