import assert from 'node:assert/strict';
import test from 'node:test';
import { mergePeople, mergeSummaries, rankByCount, rankByMoney, revenueByCurrency, type PerformanceLike } from './pipeline-merge';

const currencyOf = (id: string) => (id === 'usd-co' ? 'USD' : id === 'unknown' ? undefined : 'OMR');

test('summaries: counts add up, money stays per currency, follow-ups soonest first with their company', () => {
  const merged = mergeSummaries([
    { companyId: 'a', openLeads: 2, wonDeals: 1, wonRevenue: 100, openOpportunityValue: 50, upcomingFollowups: [{ id: 'f1', nextFollowupDate: new Date('2026-12-20') }] },
    { companyId: 'b', openLeads: 3, wonDeals: 2, wonRevenue: 40, openOpportunityValue: 10, upcomingFollowups: [{ id: 'f2', nextFollowupDate: new Date('2026-12-10') }] },
    { companyId: 'usd-co', openLeads: 1, wonDeals: 0, wonRevenue: 70, upcomingFollowups: [] },
  ], currencyOf);
  assert.equal(merged.counts.openLeads, 6);
  assert.equal(merged.counts.wonDeals, 3);
  assert.equal(merged.counts.overdueFollowups, 0);
  assert.deepEqual(merged.money.wonRevenue, [{ currencyCode: 'OMR', value: 140 }, { currencyCode: 'USD', value: 70 }]);
  assert.deepEqual(merged.money.openOpportunityValue, [{ currencyCode: 'OMR', value: 60 }, { currencyCode: 'USD', value: 0 }]);
  assert.deepEqual(merged.upcomingFollowups.map((f) => [f.id, f.companyId]), [['f2', 'b'], ['f1', 'a']]);
});

test('summaries: a company with no known currency is counted, its money is not added', () => {
  const merged = mergeSummaries([
    { companyId: 'a', openLeads: 1, wonRevenue: 5 },
    { companyId: 'unknown', openLeads: 4, wonRevenue: 999 },
  ], currencyOf, 'OMR');
  assert.equal(merged.counts.openLeads, 5);
  assert.deepEqual(merged.money.wonRevenue, [{ currencyCode: 'OMR', value: 5 }]);
  assert.deepEqual(mergeSummaries([], currencyOf, 'OMR').money.forecastValue, [{ currencyCode: 'OMR', value: 0 }]);
});

test('kanban column value is per currency', () => {
  assert.deepEqual(
    revenueByCurrency([
      { companyId: 'a', expectedRevenue: 10 },
      { companyId: 'usd-co', expectedRevenue: 30 },
      { companyId: 'b', expectedRevenue: 5 },
    ], currencyOf),
    [{ currencyCode: 'USD', value: 30 }, { currencyCode: 'OMR', value: 15 }],
  );
});

const person = (companyId: string, userId: string, patch: Partial<PerformanceLike> = {}): PerformanceLike => ({
  companyId, userId, userName: userId.toUpperCase(), role: 'Employee',
  openLeads: 0, wonDeals: 0, lostDeals: 0, wonRevenue: 0, collectedRevenue: 0, openOpportunities: 0,
  openOpportunityValue: 0, openFollowups: 0, overdueFollowups: 0, openTasks: 0, commissionDraft: 0,
  commissionApproved: 0, conversionRate: 0, ...patch,
});

test('people: one row per person, counts added, money per currency, conversion from all closed deals', () => {
  const people = mergePeople([
    person('a', 'u1', { wonDeals: 1, lostDeals: 1, wonRevenue: 100, role: 'Manager', conversionRate: 50 }),
    person('usd-co', 'u1', { wonDeals: 2, lostDeals: 0, wonRevenue: 30, conversionRate: 100 }),
    person('b', 'u2', { openLeads: 4 }),
  ], currencyOf);
  assert.equal(people.length, 2);
  const u1 = people.find((p) => p.userId === 'u1')!;
  assert.equal(u1.counts.wonDeals, 3);
  assert.equal(u1.conversionRate, 75);
  assert.deepEqual(u1.roles, ['Manager', 'Employee']);
  assert.deepEqual(u1.companyIds, ['a', 'usd-co']);
  assert.deepEqual(u1.money.wonRevenue, [{ currencyCode: 'OMR', value: 100 }, { currencyCode: 'USD', value: 30 }]);
  assert.deepEqual(people.find((p) => p.userId === 'u2')!.money.wonRevenue, []);
});

test('ranking by money goes currency by currency, biggest group currency first, never adding them', () => {
  const people = mergePeople([
    person('a', 'u1', { wonRevenue: 100 }),
    person('usd-co', 'u2', { wonRevenue: 500 }),
    person('a', 'u3', { wonRevenue: 100 }),
    person('usd-co', 'u3', { wonRevenue: 1 }),
    person('a', 'u4', { wonRevenue: 300 }),
  ], currencyOf);
  // OMR total 500, USD total 501: USD first.
  assert.deepEqual(rankByMoney(people, 'wonRevenue').map((p) => p.userId), ['u2', 'u3', 'u4', 'u1']);
  assert.deepEqual(rankByCount(mergePeople([person('a', 'x', { openLeads: 1 }), person('a', 'y', { openLeads: 5 })], currencyOf), 'openLeads').map((p) => p.userId), ['y', 'x']);
});
