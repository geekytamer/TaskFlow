import assert from 'node:assert/strict';
import test from 'node:test';
import { firstReason, mergeWorkloads, uniqueById } from './followups-merge';

const totals = (n: number) => ({ active: n, overdue: n, dueToday: n, snoozed: n, unassigned: n });

test('workloads: totals added, one row per person across companies, unassigned once, busiest first', () => {
  const d1 = new Date('2026-12-01');
  const d2 = new Date('2026-11-20');
  const merged = mergeWorkloads([
    { companyId: 'a', workload: { totals: totals(1), byUser: [
      { userId: 'u1', name: 'Sara', open: 2, overdue: 1, dueToday: 0, snoozed: 0, oldestOverdueAt: d1 },
      { userId: null, name: '', open: 1, overdue: 0, dueToday: 1, snoozed: 0 },
    ] } },
    { companyId: 'b', workload: { totals: totals(2), byUser: [
      { userId: 'u1', name: 'Sara', open: 3, overdue: 2, dueToday: 1, snoozed: 1, oldestOverdueAt: d2 },
      { userId: 'u2', name: 'Ali', open: 4, overdue: 0, dueToday: 0, snoozed: 0 },
      { userId: null, name: '', open: 2, overdue: 0, dueToday: 0, snoozed: 0 },
    ] } },
  ]);
  assert.deepEqual(merged.totals, totals(3));
  assert.deepEqual(merged.byUser.map((r) => [r.userId, r.open]), [['u1', 5], ['u2', 4], [null, 3]]);
  const sara = merged.byUser[0];
  assert.equal(sara.overdue, 3);
  assert.equal(sara.oldestOverdueAt, d2, 'the oldest overdue of either company');
  assert.deepEqual(sara.parts.map((p) => [p.companyId, p.row.open]), [['a', 2], ['b', 3]], 'each company keeps its share');
});

test('workloads: the input rows are not changed', () => {
  const row = { userId: 'u1', name: 'S', open: 1, overdue: 0, dueToday: 0, snoozed: 0 };
  mergeWorkloads([
    { companyId: 'a', workload: { totals: totals(0), byUser: [row] } },
    { companyId: 'b', workload: { totals: totals(0), byUser: [{ ...row, open: 5 }] } },
  ]);
  assert.equal(row.open, 1);
});

test('no companies: zero totals and no rows', () => {
  assert.deepEqual(mergeWorkloads([]), { totals: totals(0), byUser: [] });
});

test('uniqueById keeps the first copy', () => {
  assert.deepEqual(uniqueById([[{ id: '1', n: 'a' }, { id: '2', n: 'b' }], [{ id: '1', n: 'c' }]]), [{ id: '1', n: 'a' }, { id: '2', n: 'b' }]);
});

test('firstReason: the first check that refuses wins; none refuses means ask', () => {
  const skip = firstReason<'off' | 'forbidden'>((id) => (id === 'x' ? 'off' : null), (id) => (id !== 'ok' ? 'forbidden' : null));
  assert.equal(skip('x'), 'off');
  assert.equal(skip('y'), 'forbidden');
  assert.equal(skip('ok'), null);
});
