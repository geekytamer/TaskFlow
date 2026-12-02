import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeMissing, openCompanies } from './open-companies';

const member = { ready: true, member: true, moduleOn: () => true };
const access: Record<string, { ready: boolean; member: boolean; moduleOn: (m: string) => boolean }> = {
  a: member,
  b: member,
  // A super admin answered without membership: every route of that company refuses them.
  outsider: { ready: true, member: false, moduleOn: () => true },
  refused: { ready: false, member: false, moduleOn: () => true },
  noPayroll: { ready: true, member: true, moduleOn: (m) => m !== 'payroll' },
};
const answered = (id: string) => id !== 'pending';
const accessOf = (id: string) => access[id] ?? { ready: false, member: false, moduleOn: () => true };

test('payroll of a whole group leaves out companies the person is not a member of, and names them', () => {
  const { open, closed } = openCompanies(['a', 'outsider', 'b', 'refused', 'noPayroll'], '/hr/payroll', answered, accessOf);
  assert.deepEqual(open, ['a', 'b']);
  assert.deepEqual(closed, [
    { companyId: 'outsider', reason: 'forbidden' },
    { companyId: 'refused', reason: 'forbidden' },
    { companyId: 'noPayroll', reason: 'off' },
  ]);
});

test('employees and attendance follow the HR module, not payroll', () => {
  for (const path of ['/hr/employees', '/hr/attendance', '/hr/leave']) {
    const { open } = openCompanies(['a', 'outsider', 'noPayroll'], path, answered, accessOf);
    assert.deepEqual(open, ['a', 'noPayroll'], path);
  }
});

test('a company not answered yet is kept until it answers', () => {
  assert.deepEqual(openCompanies(['a', 'pending'], '/hr/payroll', answered, accessOf).open, ['a', 'pending']);
});

test('a company is named once', () => {
  assert.deepEqual(mergeMissing([{ companyId: 'x', reason: 'forbidden' }], [{ companyId: 'x', reason: 'error' }, { companyId: 'y', reason: 'error' }]),
    [{ companyId: 'x', reason: 'forbidden' }, { companyId: 'y', reason: 'error' }]);
});
