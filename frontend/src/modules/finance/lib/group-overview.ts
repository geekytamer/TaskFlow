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
  /** What is between it and each company of the group it belongs to. */
  group: Array<{ companyId: string; receivables: AgingBucket[]; payables: AgingBucket[] }>;
}

const sumOf = (buckets: readonly AgingBucket[]) => buckets.reduce((n, b) => n + b.amount, 0);
/** With companies inside the opened group only: a company outside it is the outside. */
const between = (c: CompanyFinance, inside: ReadonlySet<string>, side: 'receivables' | 'payables') =>
  c.group.filter((g) => inside.has(g.companyId)).reduce((n, g) => n + sumOf(g[side]), 0);
const lateOf = (buckets: readonly AgingBucket[]) => sumOf(buckets.filter((b) => b.bucket !== 'current'));

const METRICS = {
  owedToUs: (c, inside) => c.overview.openReceivables - between(c, inside, 'receivables'),
  weOwe: (c, inside) => c.overview.openPayables - between(c, inside, 'payables'),
  sistersOweUs: (c, inside) => between(c, inside, 'receivables'),
  weOweSisters: (c, inside) => between(c, inside, 'payables'),
  cash: (c) => c.overview.cash,
  profit: (c) => c.overview.netProfitThisMonth,
  billed: (c) => c.overview.billedThisMonth,
  collected: (c) => c.overview.paidThisMonth,
  paidOut: (c) => c.overview.paidPayablesThisMonth,
  /** Late, from the outside: the part of owedToUs past its due date. */
  overdue: (c, inside) => lateOf(c.receivables) - c.group.filter((g) => inside.has(g.companyId)).reduce((n, g) => n + lateOf(g.receivables), 0),
} satisfies Record<string, (c: CompanyFinance, inside: ReadonlySet<string>) => number>;
export type Metric = keyof typeof METRICS;

const cents = (n: number) => Math.round(n * 1000) / 1000;
export const metricOf = (c: CompanyFinance, metric: Metric, inside: ReadonlySet<string>): number => cents(METRICS[metric](c, inside));

export function totalsOf(rows: readonly CompanyFinance[], metric: Metric, inside: ReadonlySet<string>, emptyCurrency: string): CurrencyTotal[] {
  return sumByCurrency(rows, (c) => c.currency, (c) => METRICS[metric](c, inside), emptyCurrency).map((t) => ({ ...t, value: cents(t.value) }));
}

export interface AgingRow { bucket: AgingBucket['bucket']; receivables: CurrencyTotal[]; payables: CurrencyTotal[] }
const BUCKETS: AgingBucket['bucket'][] = ['current', '1_30', '31_60', '61_90', 'over_90'];

/** With the outside only. */
export function agingOf(rows: readonly CompanyFinance[], inside: ReadonlySet<string>, emptyCurrency: string): AgingRow[] {
  const at = (list: readonly AgingBucket[], bucket: AgingBucket['bucket']) => list.find((b) => b.bucket === bucket)?.amount ?? 0;
  const outside = (c: CompanyFinance, side: 'receivables' | 'payables', bucket: AgingBucket['bucket']) =>
    cents(at(c[side], bucket) - c.group.filter((g) => inside.has(g.companyId)).reduce((n, g) => n + at(g[side], bucket), 0));
  return BUCKETS.map((bucket) => ({
    bucket,
    receivables: sumByCurrency(rows, (c) => c.currency, (c) => outside(c, 'receivables', bucket), emptyCurrency),
    payables: sumByCurrency(rows, (c) => c.currency, (c) => outside(c, 'payables', bucket), emptyCurrency),
  }));
}
