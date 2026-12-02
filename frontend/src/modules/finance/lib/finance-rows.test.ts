import assert from 'node:assert/strict';
import test from 'node:test';
import { inCompanyCurrency } from '@/lib/currency';
import { inCompanyCurrencies, inputVatRate, newestFirst, ofCompany, templateFor } from './finance-rows';

test('newest first across companies, without changing the list given', () => {
  const rows = [{ id: 1, d: new Date('2026-01-01') }, { id: 2, d: new Date('2026-03-01') }, { id: 3, d: new Date('2026-02-01') }];
  assert.deepEqual(newestFirst(rows, (r) => r.d).map((r) => r.id), [2, 3, 1]);
  assert.equal(rows[0].id, 1);
});

test('a foreign document counts at its own rate, in its company\'s currency; currencies stay apart', () => {
  const currencyOf = (id: string) => (id === 'a' ? 'OMR' : 'USD');
  const rows = [{ companyId: 'a', v: 400, rate: 0.1 }, { companyId: 'a', v: 10, rate: 1 }, { companyId: 'b', v: 7, rate: 1 }];
  assert.deepEqual(inCompanyCurrencies(rows, currencyOf, (r) => inCompanyCurrency(r.v, r.rate), 'OMR'), [{ currencyCode: 'OMR', value: 50 }, { currencyCode: 'USD', value: 7 }]);
});

test('a row whose currency is not known yet is in no total', () => {
  const currencyOf = (id: string) => (id === 'a' ? 'OMR' : undefined);
  assert.deepEqual(inCompanyCurrencies([{ companyId: 'a', v: 5 }, { companyId: 'b', v: 9 }], currencyOf, (r) => r.v, 'OMR'), [{ currencyCode: 'OMR', value: 5 }]);
});

test('a document never shows with another company\'s template', () => {
  const t = [{ id: '1', companyId: 'a', isDefault: true }, { id: '2', companyId: 'b' }, { id: '3', companyId: 'b', isDefault: true }];
  assert.equal(templateFor(t, 'b')?.id, '3');
  assert.equal(templateFor(t, 'b', '2')?.id, '2');
  assert.equal(templateFor(t, 'b', '1')?.id, '3', 'a template of another company is not used');
  assert.equal(templateFor(t, 'c'), undefined);
});

test('a form offers its own company\'s suppliers and accounts only, and that company\'s VAT', () => {
  assert.deepEqual(ofCompany([{ companyId: 'a', id: 1 }, { companyId: 'b', id: 2 }], 'b').map((r) => r.id), [2]);
  assert.deepEqual([inputVatRate({ taxNumber: 'OM1' }), inputVatRate({ taxNumber: '' }), inputVatRate(null)], ['5', '0', '0']);
});
