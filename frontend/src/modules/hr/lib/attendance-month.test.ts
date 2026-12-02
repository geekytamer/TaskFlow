import assert from 'node:assert/strict';
import test from 'node:test';
import { doubleLinks, hm, linksByCompany, mergePreviews } from './attendance-month';

const preview = (over: Record<string, unknown>) => ({
  from: '2026-11-01', to: '2026-11-30', matched: [], unmatched: [], unlinkedEmployees: [], daysWritten: 0, keptManual: 0, ...over,
});

test('one report across a group: a device number matched anywhere is not unmatched', () => {
  const merged = mergePreviews([
    { companyId: 'a', preview: preview({
      matched: [{ deviceId: '1', deviceName: 'Ali', employeeId: 'e1', employeeName: 'Ali', days: 20 }],
      unmatched: [{ deviceId: '2', name: 'Sara', department: '', days: 18 }, { deviceId: '10', name: 'X', department: '', days: 1 }],
      unlinkedEmployees: [{ id: 'e9', name: 'Nora' }], daysWritten: 20, keptManual: 1,
    }) },
    { companyId: 'b', preview: preview({
      matched: [{ deviceId: '2', deviceName: 'Sara', employeeId: 'e2', employeeName: 'Sara', days: 18 }],
      unmatched: [{ deviceId: '1', name: 'Ali', department: '', days: 20 }, { deviceId: '10', name: 'X', department: '', days: 1 }, { deviceId: '3', name: 'Y', department: '', days: 2 }],
      daysWritten: 18,
    }) },
  ]);
  assert.deepEqual(merged.matched.map((m) => [m.deviceId, m.companyId]), [['1', 'a'], ['2', 'b']]);
  assert.deepEqual(merged.unmatched.map((u) => u.deviceId), ['3', '10'], 'numbers in order, each once');
  assert.deepEqual(merged.unlinked.map((u) => u.key), ['a:e9']);
  assert.deepEqual([merged.daysWritten, merged.keptManual, merged.from], [38, 1, '2026-11-01']);
});

test('links go to the company of the employee picked; nothing picked, nothing sent', () => {
  assert.deepEqual(linksByCompany({ 3: 'a:e9', 10: 'b:e7', 11: '', 12: 'bad' }), { a: { 3: 'e9' }, b: { 10: 'e7' } });
  assert.deepEqual(doubleLinks({ 3: 'a:e9', 10: 'a:e9', 11: '' }), ['10']);
});

test('minutes read as hours:minutes', () => {
  assert.equal(hm(0), '—');
  assert.equal(hm(50), '0:50');
  assert.equal(hm(125), '2:05');
});
