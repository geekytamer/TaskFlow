import assert from 'node:assert/strict';
import test from 'node:test';
import { agingOf, metricOf, totalsOf, type CompanyFinance } from './group-overview';

const overview = (o: object) => ({ openReceivables: 0, openPayables: 0, paidThisMonth: 0, paidPayablesThisMonth: 0, billedThisMonth: 0, expenseReceiptsThisMonth: 0, revenueThisMonth: 0, expensesThisMonth: 0, netProfitThisMonth: 0, groupReceivables: 0, groupPayables: 0, cash: 0, ...o }) as CompanyFinance['overview'];
const co = (companyId: string, currency: string, o: object, receivables: CompanyFinance['receivables'] = []): CompanyFinance => ({ companyId, currency, overview: overview(o), receivables, payables: [] });

test('what is between companies is in neither "owed to us" nor "we owe"', () => {
  const rows = [co('a', 'OMR', { openReceivables: 130, groupReceivables: 100 }), co('b', 'OMR', { openPayables: 120, groupPayables: 100 })];
  assert.deepEqual(totalsOf(rows, 'owedToUs', 'OMR'), [{ currencyCode: 'OMR', value: 30 }]);
  assert.deepEqual(totalsOf(rows, 'weOwe', 'OMR'), [{ currencyCode: 'OMR', value: 20 }]);
  assert.deepEqual(totalsOf(rows, 'betweenCompanies', 'OMR'), [{ currencyCode: 'OMR', value: 100 }]);
});

test('currencies stay apart', () => {
  const rows = [co('a', 'OMR', { cash: 10.1 }), co('b', 'USD', { cash: 500 }), co('c', 'OMR', { cash: 0.205 })];
  assert.deepEqual(totalsOf(rows, 'cash', 'OMR'), [{ currencyCode: 'USD', value: 500 }, { currencyCode: 'OMR', value: 10.305 }]);
});

test('one company gives its own figures; none gives zero in the empty currency', () => {
  const one = co('a', 'OMR', { openReceivables: 50, netProfitThisMonth: -7 });
  assert.equal(metricOf(one, 'owedToUs'), 50);
  assert.deepEqual(totalsOf([one], 'profit', 'OMR'), [{ currencyCode: 'OMR', value: -7 }]);
  assert.deepEqual(totalsOf([], 'profit', 'OMR'), [{ currencyCode: 'OMR', value: 0 }]);
});

test('overdue is everything past its due date, and aging keeps every bucket', () => {
  const rows = [co('a', 'OMR', {}, [{ bucket: 'current', amount: 5 }, { bucket: '1_30', amount: 3 }, { bucket: 'over_90', amount: 2 }] as any)];
  assert.equal(metricOf(rows[0], 'overdue'), 5);
  const aging = agingOf(rows, 'OMR');
  assert.deepEqual(aging.map((r) => [r.bucket, r.receivables[0].value]), [['current', 5], ['1_30', 3], ['31_60', 0], ['61_90', 0], ['over_90', 2]]);
});
