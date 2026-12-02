import assert from 'node:assert/strict';
import test from 'node:test';
import { attendanceTotals, companiesToRun, monthRange } from './my-hr';

test('a month runs from its first to its last day', () => {
  assert.deepEqual(monthRange('2026-02'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(monthRange('2028-02'), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(monthRange('2026-12'), { from: '2026-12-01', to: '2026-12-31' });
});

test('attendance totals count hours only on days present', () => {
  const t = attendanceTotals([
    { status: 'present', hours: 8 }, { status: 'present', hours: 6 },
    { status: 'absent', hours: 8 }, { status: 'leave', hours: 0 }, { status: 'holiday', hours: 0 },
  ]);
  assert.deepEqual(t, { present: 2, absent: 1, leave: 1, holiday: 1, hours: 14 });
});

test('run payroll for all: only companies allowed and without a run for the period', () => {
  const runs = [{ companyId: 'a', period: '2026-11' }, { companyId: 'b', period: '2026-10' }];
  assert.deepEqual(companiesToRun('2026-11', ['a', 'b', 'c'], runs), ['b', 'c']);
  assert.deepEqual(companiesToRun('2026-11', ['a'], runs), []);
});
