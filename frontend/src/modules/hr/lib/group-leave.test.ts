import assert from 'node:assert/strict';
import test from 'node:test';
import { companiesWithout, groupLeaveTypes } from './group-leave';

const t = (id: string, companyId: string, name: string, paid = true) => ({ id, companyId, name, paid });

test('leave types of several companies show once per name', () => {
  const rows = groupLeaveTypes([t('1', 'a', 'Annual'), t('2', 'b', ' annual '), t('3', 'b', 'Sick', false), t('4', 'c', 'Sick', true)]);
  assert.deepEqual(rows.map((r) => [r.name, r.types.map((x) => x.id)]), [['Annual', ['1', '2']], ['Sick', ['3', '4']]]);
  assert.equal(rows[0].paid, true);
  assert.equal(rows[0].mixed, false);
  assert.equal(rows[1].paid, false, 'unpaid somewhere: not shown as paid');
  assert.equal(rows[1].mixed, true);
});

test('a new group type goes only where that name is missing', () => {
  const types = [t('1', 'a', 'Annual'), t('2', 'c', 'Sick')];
  assert.deepEqual(companiesWithout('ANNUAL', ['a', 'b', 'c'], types), ['b', 'c']);
  assert.deepEqual(companiesWithout('Hajj', ['a', 'b'], types), ['a', 'b']);
});

test('a group type is taken from the balance only where every company has it so', () => {
  const [sick, annual] = groupLeaveTypes([
    { id: '1', companyId: 'a', name: 'المرضية', paid: true, deductsBalance: false },
    { id: '2', companyId: 'b', name: 'المرضية', paid: true, deductsBalance: true },
    { id: '3', companyId: 'a', name: 'Annual', paid: true },
  ]);
  assert.deepEqual([sick.deducts, sick.deductsMixed], [false, true]);
  assert.deepEqual([annual.deducts, annual.deductsMixed], [true, false], 'an older answer without the flag: paid means taken');
});
