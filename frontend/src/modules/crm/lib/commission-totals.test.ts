import assert from 'node:assert/strict';
import test from 'node:test';
import { commissionTotals } from './commission-totals';

const row = (companyId: string, status: string, amount: number) => ({ companyId, status, amount });
const currencyOf = (id: string) => (id === 'usd-co' ? 'USD' : 'OMR');

test('each status is totalled per currency, never adding two currencies', () => {
  const totals = commissionTotals([
    row('a', 'Draft', 10),
    row('b', 'Draft', 5),
    row('usd-co', 'Draft', 7),
    row('a', 'Paid', 3),
    row('a', 'Voided', 99),
  ], currencyOf);
  assert.deepEqual(totals.Draft.totals, [{ currencyCode: 'OMR', value: 15 }, { currencyCode: 'USD', value: 7 }]);
  assert.equal(totals.Draft.count, 3);
  assert.deepEqual(totals.Paid.totals, [{ currencyCode: 'OMR', value: 3 }]);
  assert.equal(totals.Approved.count, 0);
});

test('an empty status shows zero in the fallback currency', () => {
  const totals = commissionTotals([], currencyOf, 'OMR');
  assert.deepEqual(totals.Approved.totals, [{ currencyCode: 'OMR', value: 0 }]);
});

test('a company whose currency is not known yet is left out of the totals, not guessed', () => {
  const totals = commissionTotals([row('a', 'Draft', 4), row('unknown', 'Draft', 6)], (id) => (id === 'a' ? 'OMR' : undefined));
  assert.deepEqual(totals.Draft.totals, [{ currencyCode: 'OMR', value: 4 }]);
  assert.equal(totals.Draft.count, 2);
});
