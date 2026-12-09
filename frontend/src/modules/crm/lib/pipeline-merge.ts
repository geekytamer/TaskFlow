import { sumByCurrency, type CurrencyTotal } from '@/lib/money-by-currency';

/**
 * Whole-group CRM figures (pipeline + performance pages). Counts are added
 * across companies; money is kept per currency (each company's own), never
 * added across currencies. A company whose currency is not known yet is
 * counted but its money is left out until it is.
 */

type CurrencyOf = (companyId: string) => string | undefined;

const COUNT_KEYS = [
  'activeContacts', 'activeClients', 'openLeads', 'wonDeals', 'lostDeals', 'openOpportunities',
  'openTasks', 'openFollowups', 'overdueFollowups',
] as const;
const MONEY_KEYS = ['openOpportunityValue', 'forecastValue', 'wonRevenue', 'commissionApproved'] as const;

export type SummaryCountKey = (typeof COUNT_KEYS)[number];
export type SummaryMoneyKey = (typeof MONEY_KEYS)[number];

export interface SummaryLike {
  companyId: string;
  upcomingFollowups?: Array<{ id: string; nextFollowupDate: Date | string }>;
}

export interface MergedSummary<F> {
  counts: Record<SummaryCountKey, number>;
  money: Record<SummaryMoneyKey, CurrencyTotal[]>;
  /** Every company's next follow-ups, soonest first, each with its company. */
  upcomingFollowups: Array<F & { companyId: string }>;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const time = (d: Date | string) => new Date(d).getTime();

export function mergeSummaries<S extends SummaryLike & Partial<Record<SummaryCountKey | SummaryMoneyKey, number>>>(
  summaries: readonly S[],
  currencyOf: CurrencyOf,
  emptyCurrency?: string,
): MergedSummary<NonNullable<S['upcomingFollowups']>[number]> {
  const counts = {} as Record<SummaryCountKey, number>;
  for (const key of COUNT_KEYS) counts[key] = summaries.reduce((s, d) => s + num(d[key]), 0);
  const priced = summaries.filter((d) => currencyOf(d.companyId));
  const money = {} as Record<SummaryMoneyKey, CurrencyTotal[]>;
  for (const key of MONEY_KEYS) {
    money[key] = sumByCurrency(priced, (d) => currencyOf(d.companyId) as string, (d) => num(d[key]), emptyCurrency);
  }
  const upcomingFollowups = summaries
    .flatMap((d) => (d.upcomingFollowups ?? []).map((f) => ({ ...f, companyId: d.companyId })))
    .sort((a, b) => time(a.nextFollowupDate) - time(b.nextFollowupDate));
  return { counts, money, upcomingFollowups };
}

/** Deals' expected revenue, one figure per currency (a kanban column's value). */
export function revenueByCurrency<T extends { companyId: string; expectedRevenue: number }>(
  rows: readonly T[],
  currencyOf: CurrencyOf,
  emptyCurrency?: string,
): CurrencyTotal[] {
  const priced = rows.filter((r) => currencyOf(r.companyId));
  return sumByCurrency(priced, (r) => currencyOf(r.companyId) as string, (r) => r.expectedRevenue, emptyCurrency);
}

// ─── performance leaderboard ──────────────────────────────────────────────────

export interface PerformanceLike {
  companyId: string;
  userId: string;
  userName: string;
  role: string;
  openLeads: number;
  wonDeals: number;
  lostDeals: number;
  wonRevenue: number;
  collectedRevenue: number;
  openOpportunities: number;
  openOpportunityValue: number;
  openFollowups: number;
  overdueFollowups: number;
  openTasks: number;
  commissionDraft: number;
  commissionApproved: number;
  conversionRate: number;
}

const PERSON_COUNTS = ['openLeads', 'wonDeals', 'lostDeals', 'openOpportunities', 'openFollowups', 'overdueFollowups', 'openTasks'] as const;
const PERSON_MONEY = ['wonRevenue', 'collectedRevenue', 'openOpportunityValue', 'commissionDraft', 'commissionApproved'] as const;
export type PersonMoneyKey = (typeof PERSON_MONEY)[number];
export type PersonCountKey = (typeof PERSON_COUNTS)[number];

export interface MergedPerson {
  userId: string;
  userName: string;
  /** Their roles in the companies, each once. */
  roles: string[];
  companyIds: string[];
  counts: Record<PersonCountKey, number>;
  money: Record<PersonMoneyKey, CurrencyTotal[]>;
  /** Won out of closed (won + lost), across every company, as the server counts it for one. */
  conversionRate: number;
}

/** One row per person across the group's companies. */
export function mergePeople(rows: readonly PerformanceLike[], currencyOf: CurrencyOf): MergedPerson[] {
  const byUser = new Map<string, PerformanceLike[]>();
  for (const r of rows) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
  return [...byUser.values()].map((own) => {
    const counts = {} as Record<PersonCountKey, number>;
    for (const key of PERSON_COUNTS) counts[key] = own.reduce((s, r) => s + num(r[key]), 0);
    const priced = own.filter((r) => currencyOf(r.companyId));
    const money = {} as Record<PersonMoneyKey, CurrencyTotal[]>;
    for (const key of PERSON_MONEY) {
      money[key] = sumByCurrency(priced, (r) => currencyOf(r.companyId) as string, (r) => num(r[key])).filter((t) => t.value !== 0);
    }
    const closed = counts.wonDeals + counts.lostDeals;
    return {
      userId: own[0].userId,
      userName: own[0].userName,
      roles: [...new Set(own.map((r) => r.role).filter(Boolean))],
      companyIds: [...new Set(own.map((r) => r.companyId))],
      counts,
      money,
      conversionRate: closed > 0 ? Math.round((counts.wonDeals / closed) * 100) : 0,
    };
  });
}

/**
 * Ranks people by a money figure that may span currencies: currencies are
 * taken in order of the whole group's total (biggest first); a person is
 * compared on the first currency, then the next on a tie. Two currencies are
 * never added together.
 */
export function rankByMoney(people: readonly MergedPerson[], key: PersonMoneyKey): MergedPerson[] {
  const valueIn = (p: MergedPerson, code: string) => p.money[key].find((t) => t.currencyCode === code)?.value ?? 0;
  const groupTotals = new Map<string, number>();
  for (const p of people) for (const t of p.money[key]) groupTotals.set(t.currencyCode, (groupTotals.get(t.currencyCode) ?? 0) + t.value);
  const order = [...groupTotals].sort((a, b) => b[1] - a[1]).map(([code]) => code);
  return [...people].sort((a, b) => {
    for (const code of order) {
      const diff = valueIn(b, code) - valueIn(a, code);
      if (diff !== 0) return diff;
    }
    return 0;
  });
}

export function rankByCount(people: readonly MergedPerson[], key: PersonCountKey | 'conversionRate'): MergedPerson[] {
  const of = (p: MergedPerson) => (key === 'conversionRate' ? p.conversionRate : p.counts[key]);
  return [...people].sort((a, b) => of(b) - of(a));
}
