import assert from 'node:assert/strict';
import test from 'node:test';
import { dayEnd, dayStart, differences, groupTotals, type CompanyProfit } from './group-profit';

const co = (companyId: string, currency: string, totalRevenue: number, totalExpenses: number, intercompany: CompanyProfit['report']['intercompany'] = []): CompanyProfit =>
  ({ companyId, currency, report: { companyId, totalRevenue, totalExpenses, netIncome: totalRevenue - totalExpenses, intercompany } as any });

test('matching trade goes out of both sides and leaves the profit as it was', () => {
  const rows = [co('a', 'OMR', 150, 20, [{ companyId: 'b', revenue: 100, expenses: 0, stock: 0 }]), co('b', 'OMR', 300, 160, [{ companyId: 'a', revenue: 0, expenses: 100, stock: 0 }])];
  const [t] = groupTotals(rows);
  assert.deepEqual([t.revenue, t.expenses, t.profit], [450, 180, 270]);
  assert.deepEqual([t.groupRevenue, t.groupExpenses, t.groupProfit], [350, 80, 270]);
  assert.deepEqual(differences(rows), { unmatched: [], otherCurrency: [] });
});

test('a sale the buyer has not booked is told, and is no profit of the group', () => {
  const rows = [co('a', 'OMR', 100, 0, [{ companyId: 'b', revenue: 100, expenses: 0, stock: 0 }]), co('b', 'OMR', 0, 0)];
  assert.equal(groupTotals(rows)[0].groupProfit, 0);
  assert.deepEqual(differences(rows).unmatched, [{ sellerId: 'a', buyerId: 'b', currency: 'OMR', sold: 100, bought: 0, stock: 0, difference: 100 }]);
});

test('goods still in stock are told as stock, not as a difference', () => {
  const rows = [co('a', 'OMR', 100, 0, [{ companyId: 'b', revenue: 100, expenses: 0, stock: 0 }]), co('b', 'OMR', 0, 0, [{ companyId: 'a', revenue: 0, expenses: 0, stock: 100 }])];
  assert.deepEqual(differences(rows).unmatched.map((d) => [d.stock, d.difference]), [[100, 0]]);
});

test('trade with a company not shown stays in, so one company gives its own figures', () => {
  const [t] = groupTotals([co('a', 'OMR', 150, 20, [{ companyId: 'b', revenue: 100, expenses: 0, stock: 0 }])]);
  assert.deepEqual([t.groupRevenue, t.groupProfit], [150, 130]);
});

test('currencies stay apart, and trade across them is named, not compared', () => {
  const rows = [co('a', 'OMR', 100, 0, [{ companyId: 'b', revenue: 100, expenses: 0, stock: 0 }]), co('b', 'USD', 500, 260, [{ companyId: 'a', revenue: 0, expenses: 260, stock: 0 }])];
  assert.deepEqual(groupTotals(rows).map((t) => [t.currency, t.groupRevenue, t.groupExpenses]), [['USD', 500, 0], ['OMR', 0, 0]]);
  assert.deepEqual(differences(rows), { unmatched: [], otherCurrency: [{ sellerId: 'a', buyerId: 'b' }] });
});

test('a period runs through its last day', () => {
  assert.equal(dayEnd('2026-11-30').getTime() - dayStart('2026-11-30').getTime(), 24 * 3600e3 - 1);
});
