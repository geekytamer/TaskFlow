/**
 * Profit of several companies, side by side and as one group. Trade between
 * the companies shown is taken out of both sides; when the two sides do not
 * agree the difference is told, never adjusted. Currencies stay apart.
 */
import type { ProfitAndLossReport } from '../types';

export interface CompanyProfit { companyId: string; currency: string; report: ProfitAndLossReport }

export interface GroupTotal {
  currency: string;
  revenue: number; expenses: number; profit: number;
  /** Trade between the companies shown. */
  insideRevenue: number; insideExpenses: number;
  groupRevenue: number; groupExpenses: number; groupProfit: number;
  /** Goods billed between the companies shown: their cost reaches an expense only when sold on, so the group's profit can't be worked out from these books. */
  insideStock: number;
}

/** A sale of `sellerId` to `buyerId` that the buyer's books do not match. */
export interface Difference { sellerId: string; buyerId: string; currency: string; sold: number; bought: number; stock: number; difference: number }

const round = (n: number) => Math.round(n * 1000) / 1000;

export function groupTotals(rows: readonly CompanyProfit[]): GroupTotal[] {
  const inside = new Set(rows.map((r) => r.companyId));
  const byCurrency = new Map<string, GroupTotal>();
  for (const { currency, report } of rows) {
    const t = byCurrency.get(currency) ?? { currency, revenue: 0, expenses: 0, profit: 0, insideRevenue: 0, insideExpenses: 0, groupRevenue: 0, groupExpenses: 0, groupProfit: 0, insideStock: 0 };
    t.revenue += report.totalRevenue;
    t.expenses += report.totalExpenses;
    for (const p of report.intercompany ?? []) {
      if (!inside.has(p.companyId)) continue;
      t.insideRevenue += p.revenue;
      t.insideExpenses += p.expenses;
      t.insideStock += p.stock;
    }
    byCurrency.set(currency, t);
  }
  return [...byCurrency.values()].map((t) => {
    const revenue = round(t.revenue), expenses = round(t.expenses), insideRevenue = round(t.insideRevenue), insideExpenses = round(t.insideExpenses);
    const groupRevenue = round(revenue - insideRevenue), groupExpenses = round(expenses - insideExpenses);
    return { ...t, insideStock: round(t.insideStock), revenue, expenses, insideRevenue, insideExpenses, profit: round(revenue - expenses), groupRevenue, groupExpenses, groupProfit: round(groupRevenue - groupExpenses) };
  }).sort((a, b) => b.revenue - a.revenue);
}

/** Sales inside the group the buyer's books don't show the same; goods billed inside it; and trade in two currencies, which can't be compared. */
export function differences(rows: readonly CompanyProfit[]): { unmatched: Difference[]; goods: Difference[]; otherCurrency: Array<{ sellerId: string; buyerId: string }> } {
  const by = new Map(rows.map((r) => [r.companyId, r]));
  const unmatched: Difference[] = [];
  const goods: Difference[] = [];
  const otherCurrency: Array<{ sellerId: string; buyerId: string }> = [];
  for (const seller of rows) {
    for (const buyer of rows) {
      if (seller.companyId === buyer.companyId) continue;
      const sold = seller.report.intercompany?.find((p) => p.companyId === buyer.companyId)?.revenue ?? 0;
      const own = by.get(buyer.companyId)!.report.intercompany?.find((p) => p.companyId === seller.companyId);
      const bought = own?.expenses ?? 0;
      const stock = own?.stock ?? 0;
      if (!sold && !bought && !stock) continue;
      if (seller.currency !== buyer.currency) { otherCurrency.push({ sellerId: seller.companyId, buyerId: buyer.companyId }); continue; }
      const difference = round(sold - bought - stock);
      const row = { sellerId: seller.companyId, buyerId: buyer.companyId, currency: seller.currency, sold: round(sold), bought: round(bought), stock: round(stock), difference };
      if (Math.abs(difference) >= 0.01) unmatched.push(row);
      if (stock) goods.push(row);
    }
  }
  return { unmatched, goods, otherCurrency };
}

/** A chosen day as the person means it: from its first moment, to its last. */
export const dayStart = (day: string): Date => new Date(`${day}T00:00:00`);
export const dayEnd = (day: string): Date => new Date(`${day}T23:59:59.999`);
