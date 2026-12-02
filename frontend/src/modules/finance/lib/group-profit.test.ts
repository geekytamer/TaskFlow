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
  assert.deepEqual(differences(rows), { unmatched: [], goods: [], otherCurrency: [] });
});

test('a sale the buyer has not booked is told, and is no profit of the group', () => {
  const rows = [co('a', 'OMR', 100, 0, [{ companyId: 'b', revenue: 100, expenses: 0, stock: 0 }]), co('b', 'OMR', 0, 0)];
  assert.equal(groupTotals(rows)[0].groupProfit, 0);
  assert.deepEqual(differences(rows).unmatched, [{ sellerId: 'a', buyerId: 'b', currency: 'OMR', sold: 100, bought: 0, stock: 0, difference: 100 }]);
});

test('goods billed inside the group: no difference, but the group profit is marked as not known', () => {
  // a sells goods to b for 100 (cost 60); b has sold them on for 150. The true group profit is 90, which these books can't show.
  const rows = [co('a', 'OMR', 100, 60, [{ companyId: 'b', revenue: 100, expenses: 0, stock: 100 - 100 }]), co('b', 'OMR', 150, 100, [{ companyId: 'a', revenue: 0, expenses: 0, stock: 100 }])];
  assert.equal(groupTotals(rows)[0].insideStock, 100);
  const d = differences(rows);
  assert.deepEqual([d.unmatched, d.goods.map((g) => g.stock)], [[], [100]]);
});

test('several partners, and a credit note (negative trade), each on its own', () => {
  const rows = [
    co('a', 'OMR', 130, 0, [{ companyId: 'b', revenue: 100, expenses: 0, stock: 0 }, { companyId: 'c', revenue: -10, expenses: 0, stock: 0 }]),
    co('b', 'OMR', 0, 100, [{ companyId: 'a', revenue: 0, expenses: 100, stock: 0 }]),
    co('c', 'OMR', 40, 0),
  ];
  const [t] = groupTotals(rows);
  assert.deepEqual([t.insideRevenue, t.insideExpenses, t.groupRevenue, t.groupExpenses], [90, 100, 80, 0]);
  assert.deepEqual(differences(rows).unmatched.map((d) => [d.sellerId, d.buyerId, d.difference]), [['a', 'c', -10]]);
});

test('trade with a company not shown stays in, so one company gives its own figures', () => {
  const [t] = groupTotals([co('a', 'OMR', 150, 20, [{ companyId: 'b', revenue: 100, expenses: 0, stock: 0 }])]);
  assert.deepEqual([t.groupRevenue, t.groupProfit], [150, 130]);
});

test('currencies stay apart, and trade across them is named, not compared', () => {
  const rows = [co('a', 'OMR', 100, 0, [{ companyId: 'b', revenue: 100, expenses: 0, stock: 0 }]), co('b', 'USD', 500, 260, [{ companyId: 'a', revenue: 0, expenses: 260, stock: 0 }])];
  assert.deepEqual(groupTotals(rows).map((t) => [t.currency, t.groupRevenue, t.groupExpenses]), [['USD', 500, 0], ['OMR', 0, 0]]);
  assert.deepEqual(differences(rows), { unmatched: [], goods: [], otherCurrency: [{ sellerId: 'a', buyerId: 'b' }] });
});

test('a period runs through its last day', () => {
  assert.equal(dayEnd('2026-11-30').getTime() - dayStart('2026-11-30').getTime(), 24 * 3600e3 - 1);
});
