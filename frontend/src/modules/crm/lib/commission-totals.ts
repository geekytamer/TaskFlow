import { sumByCurrency, type CurrencyTotal } from '@/lib/money-by-currency';

/** The statuses whose totals the commissions page shows. */
export const TOTAL_STATUSES = ['Draft', 'Approved', 'Paid'] as const;
export type TotalStatus = (typeof TOTAL_STATUSES)[number];

/**
 * Commissions of one or several companies, totalled by status. Each total is
 * one figure per currency (a commission is in its company's currency); a row
 * whose company currency is not known yet is counted but not added.
 */
export function commissionTotals<T extends { companyId: string; status: string; amount: number }>(
  rows: readonly T[],
  currencyOf: (companyId: string) => string | undefined,
  emptyCurrency?: string,
): Record<TotalStatus, { count: number; totals: CurrencyTotal[] }> {
  const out = {} as Record<TotalStatus, { count: number; totals: CurrencyTotal[] }>;
  for (const status of TOTAL_STATUSES) {
    const ofStatus = rows.filter((r) => r.status === status);
    const priced = ofStatus.filter((r) => currencyOf(r.companyId));
    out[status] = {
      count: ofStatus.length,
      totals: sumByCurrency(priced, (r) => currencyOf(r.companyId) as string, (r) => r.amount, emptyCurrency),
    };
  }
  return out;
}
