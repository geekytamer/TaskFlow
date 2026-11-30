/**
 * Several companies' finance in one summary: per currency, never added across.
 * Owed to us and we owe are with the outside; what is between companies of the
 * group is its own figure.
 */
import { sumByCurrency, type CurrencyTotal } from '@/lib/money-by-currency';
import type { AgingBucket, FinanceOverview } from '../types';

export interface CompanyFinance {
  companyId: string;
  currency: string;
  overview: FinanceOverview;
  receivables: AgingBucket[];
  payables: AgingBucket[];
}

const METRICS = {
  owedToUs: (c: CompanyFinance) => c.overview.openReceivables - c.overview.groupReceivables,
  weOwe: (c: CompanyFinance) => c.overview.openPayables - c.overview.groupPayables,
  betweenCompanies: (c: CompanyFinance) => c.overview.groupReceivables,
  cash: (c: CompanyFinance) => c.overview.cash,
  revenue: (c: CompanyFinance) => c.overview.revenueThisMonth,
  profit: (c: CompanyFinance) => c.overview.netProfitThisMonth,
  billed: (c: CompanyFinance) => c.overview.billedThisMonth,
  collected: (c: CompanyFinance) => c.overview.paidThisMonth,
  paidOut: (c: CompanyFinance) => c.overview.paidPayablesThisMonth,
  expenses: (c: CompanyFinance) => c.overview.expenseReceiptsThisMonth,
  overdue: (c: CompanyFinance) => c.receivables.filter((b) => b.bucket !== 'current').reduce((n, b) => n + b.amount, 0),
} as const;
export type Metric = keyof typeof METRICS;

const cents = (n: number) => Math.round(n * 1000) / 1000;
export const metricOf = (c: CompanyFinance, metric: Metric): number => cents(METRICS[metric](c));

export function totalsOf(rows: readonly CompanyFinance[], metric: Metric, emptyCurrency: string): CurrencyTotal[] {
  return sumByCurrency(rows, (c) => c.currency, (c) => METRICS[metric](c), emptyCurrency).map((t) => ({ ...t, value: cents(t.value) }));
}

export interface AgingRow { bucket: AgingBucket['bucket']; receivables: CurrencyTotal[]; payables: CurrencyTotal[] }
const BUCKETS: AgingBucket['bucket'][] = ['current', '1_30', '31_60', '61_90', 'over_90'];

export function agingOf(rows: readonly CompanyFinance[], emptyCurrency: string): AgingRow[] {
  const at = (list: AgingBucket[], bucket: AgingBucket['bucket']) => list.find((b) => b.bucket === bucket)?.amount ?? 0;
  return BUCKETS.map((bucket) => ({
    bucket,
    receivables: sumByCurrency(rows, (c) => c.currency, (c) => at(c.receivables, bucket), emptyCurrency),
    payables: sumByCurrency(rows, (c) => c.currency, (c) => at(c.payables, bucket), emptyCurrency),
  }));
}
