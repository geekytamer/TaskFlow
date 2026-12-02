import assert from 'node:assert/strict';
import test from 'node:test';
import {
  activeFilterCount,
  inPeriod,
  isOpenDoc,
  isPartlyPaid,
  matchesDue,
  periodRange,
  readFilters,
  writeFilters,
} from './doc-filters';

const today = new Date(2026, 11, 2); // 2 Dec 2026
const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

test('open: issued, not paid, something left', () => {
  assert.equal(isOpenDoc('Sent', 10), true);
  assert.equal(isOpenDoc('Approved', 10), true);
  assert.equal(isOpenDoc('Overdue', 10), true);
  assert.equal(isOpenDoc('Draft', 10), false);
  assert.equal(isOpenDoc('Paid', 0), false);
  assert.equal(isOpenDoc('Sent', 0), false);
});

test('due buckets only look at open documents', () => {
  assert.equal(matchesDue('overdue', d(2026, 12, 1), true, today), true);
  assert.equal(matchesDue('overdue', d(2026, 12, 2), true, today), false, 'due today is not overdue');
  assert.equal(matchesDue('overdue', d(2026, 11, 1), false, today), false, 'a paid one is never overdue');
  assert.equal(matchesDue('week', d(2026, 12, 2), true, today), true);
  assert.equal(matchesDue('week', d(2026, 12, 9), true, today), true);
  assert.equal(matchesDue('week', d(2026, 12, 10), true, today), false);
  assert.equal(matchesDue('week', d(2026, 11, 30), true, today), false, 'overdue is not "this week"');
  assert.equal(matchesDue('month', d(2026, 12, 31), true, today), true);
  assert.equal(matchesDue('month', d(2027, 1, 1), true, today), false);
  assert.equal(matchesDue('later', d(2027, 1, 1), true, today), true);
  assert.equal(matchesDue('later', d(2026, 12, 31), true, today), false);
  assert.equal(matchesDue('all', d(2020, 1, 1), false, today), true);
});

test('periods: month, last month across the year, quarter, year, custom', () => {
  const r = (f: Parameters<typeof periodRange>[0], from = '', to = '') => periodRange(f, from, to, today);
  assert.equal(inPeriod(r('this-month'), d(2026, 12, 31)), true);
  assert.equal(inPeriod(r('this-month'), d(2026, 11, 30)), false);
  assert.equal(inPeriod(r('last-month'), d(2026, 11, 1)), true);
  assert.equal(inPeriod(r('last-month'), d(2026, 12, 1)), false);
  assert.equal(inPeriod(periodRange('last-month', '', '', d(2026, 1, 15)), d(2025, 12, 31)), true);
  assert.equal(inPeriod(r('this-quarter'), d(2026, 10, 1)), true);
  assert.equal(inPeriod(r('this-quarter'), d(2026, 9, 30)), false);
  assert.equal(inPeriod(r('this-year'), d(2026, 1, 1)), true);
  assert.equal(inPeriod(r('this-year'), d(2025, 12, 31)), false);
  assert.equal(inPeriod(r('custom', '2026-11-10', '2026-11-20'), d(2026, 11, 20)), true);
  assert.equal(inPeriod(r('custom', '2026-11-10', '2026-11-20'), d(2026, 11, 21)), false);
  assert.equal(inPeriod(r('custom', '2026-11-10', ''), d(2030, 1, 1)), true, 'open-ended');
  assert.equal(inPeriod(r('all'), d(1999, 1, 1)), true);
});

test('partly paid', () => {
  assert.equal(isPartlyPaid(50, 50), true);
  assert.equal(isPartlyPaid(0, 100), false);
  assert.equal(isPartlyPaid(100, 0), false);
});

test('filters round-trip through the address, defaults left out', () => {
  const defaults = { due: 'all', party: '' };
  const href = writeFilters('https://x.test/finance?tab=payables', 'ap_', { due: 'overdue', party: '' }, defaults);
  assert.equal(href, 'https://x.test/finance?tab=payables&ap_due=overdue');
  assert.deepEqual(readFilters(new URL(href).search, 'ap_', defaults), { due: 'overdue', party: '' });
  assert.deepEqual(readFilters('?ar_due=week', 'ap_', defaults), defaults, 'the other list\'s filters are ignored');
  const back = writeFilters(href, 'ap_', defaults, defaults);
  assert.equal(back, 'https://x.test/finance?tab=payables');
  assert.equal(activeFilterCount({ due: 'overdue', party: 'x' }, defaults), 2);
  assert.equal(activeFilterCount({ due: 'overdue', party: 'x' }, defaults, ['party']), 1);
});
