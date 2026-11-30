import assert from 'node:assert/strict';
import test from 'node:test';
import { agingOf, metricOf, totalsOf, type CompanyFinance } from './group-overview';

const overview = (o: object) => ({ openReceivables: 0, openPayables: 0, paidThisMonth: 0, paidPayablesThisMonth: 0, billedThisMonth: 0, expenseReceiptsThisMonth: 0, revenueThisMonth: 0, expensesThisMonth: 0, netProfitThisMonth: 0, cash: 0, ...o }) as CompanyFinance['overview'];
const b = (bucket: string, amount: number) => ({ bucket, amount }) as any;
const co = (companyId: string, currency: string, o: object, rest: Partial<CompanyFinance> = {}): CompanyFinance => ({ companyId, currency, overview: overview(o), receivables: [], payables: [], group: [], ...rest });
const tree = new Set(['a', 'b']);
const seller = co('a', 'OMR', { openReceivables: 130 }, { receivables: [b('current', 30), b('1_30', 100)], group: [{ companyId: 'b', receivables: [b('1_30', 100)], payables: [] }] });
const payer = co('b', 'OMR', { openPayables: 120 }, { payables: [b('current', 20), b('1_30', 100)], group: [{ companyId: 'a', receivables: [], payables: [b('1_30', 100)] }] });

test('what is between companies is in neither "owed to us" nor "we owe", nor late', () => {
  const rows = [seller, payer];
  assert.deepEqual(totalsOf(rows, 'owedToUs', tree, 'OMR'), [{ currencyCode: 'OMR', value: 30 }]);
  assert.deepEqual(totalsOf(rows, 'weOwe', tree, 'OMR'), [{ currencyCode: 'OMR', value: 20 }]);
  assert.equal(metricOf(seller, 'overdue', tree), 0);
  assert.deepEqual(agingOf(rows, tree, 'OMR').map((r) => [r.bucket, r.receivables[0].value, r.payables[0].value]).slice(0, 2), [['current', 30, 20], ['1_30', 0, 0]]);
});

test('either side alone still shows its part, so a filter hides no debt', () => {
  assert.equal(metricOf(payer, 'weOweSisters', tree), 100);
  assert.equal(metricOf(payer, 'weOwe', tree) + metricOf(payer, 'weOweSisters', tree), 120);
  assert.equal(metricOf(seller, 'sistersOweUs', tree), 100);
});

test('a sister outside the opened group is the outside', () => {
  const alone = new Set(['a']);
  assert.equal(metricOf(seller, 'owedToUs', alone), 130);
  assert.equal(metricOf(seller, 'sistersOweUs', alone), 0);
  assert.equal(metricOf(seller, 'overdue', alone), 100);
});

test('currencies stay apart; none gives zero in the empty currency', () => {
  const rows = [co('a', 'OMR', { cash: 10.1 }), co('b', 'USD', { cash: 500 }), co('c', 'OMR', { cash: 0.205 })];
  assert.deepEqual(totalsOf(rows, 'cash', tree, 'OMR'), [{ currencyCode: 'USD', value: 500 }, { currencyCode: 'OMR', value: 10.305 }]);
  assert.deepEqual(totalsOf([], 'profit', tree, 'OMR'), [{ currencyCode: 'OMR', value: 0 }]);
});
