import assert from 'node:assert/strict';
import test from 'node:test';
import { billValues, expenseValues, fillUntouched, warningText, type Paper } from './paper-form';

const tr = (en: string) => en;
const paper: Paper = { kind: 'bill', supplierName: 'Al Noor', invoiceNumber: '77', issueDate: '2026-12-01', amount: 1.235, vatRate: 5, lines: ['Ink: 1'], supplierChoices: [], warnings: [] };

test('a paper fills untouched fields only, and a second paper replaces what the first wrote', () => {
  const defaults = { name: '', amount: '', date: 'today' };
  const one = fillUntouched({ ...defaults, name: 'Typed' }, defaults, {}, { name: 'Read', amount: '5', date: undefined });
  assert.deepEqual(one, { form: { name: 'Typed', amount: '5', date: 'today' }, filled: { amount: '5' } });
  assert.deepEqual(fillUntouched(one.form, defaults, one.filled, { date: 'old' }), { form: { name: 'Typed', amount: '', date: 'old' }, filled: { date: 'old' } });
  assert.equal(fillUntouched({ ...one.form, amount: '6' }, defaults, one.filled, { amount: '7' }).form.amount, '6', 'corrected by the person');
});

test('bill values: the known supplier, the due date and the VAT', () => {
  const none = new Map<string, { name: string }>();
  const v = billValues(paper, none, true);
  assert.deepEqual([v.vendorName, v.supplierId, v.dueDate, v.amount, v.taxRate, v.vatTreatment], ['Al Noor', undefined, '', '1.235', '5', 'standard']);
  assert.equal(billValues({ ...paper, supplierId: 's' }, new Map([['s', { name: 'AL NOOR LLC' }]]), true).vendorName, 'AL NOOR LLC');
  assert.equal(billValues({ ...paper, supplierId: 's' }, none, true).supplierId, undefined, 'one the window does not list');
  assert.equal(billValues(paper, none, false).taxRate, undefined, 'no VAT number, nothing to claim');
  assert.deepEqual([billValues({ ...paper, vatRate: 0 }, none, true).taxRate, billValues({ ...paper, vatRate: 0 }, none, true).vatTreatment], ['0', 'out_of_scope']);
  assert.deepEqual(billValues({ ...paper, kind: 'other' }, none, true), {});
});

test('expense values and warnings in words', () => {
  assert.equal(expenseValues({ ...paper, paymentMethod: 'cash' }, tr).paymentMethod, 'Cash');
  assert.match(warningText({ code: 'foreign_currency', field: 'amount', name: 'AED' }, { ...paper, foreignAmount: 10 }, tr), /10 AED/);
  for (const code of ['unclear', 'sum_mismatch', 'lines_mismatch', 'not_double_checked', 'mixed_vat', 'duplicate_reference', 'possible_duplicate', 'other_company', 'date_future', 'date_old', 'date_locked']) assert.ok(warningText({ code, field: 'amount', name: 'X' }, paper, tr), code);
});
