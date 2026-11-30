const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/** Finance figures: what is owed, what is between companies of one group, and trade to take out of a group's profit. */
let seq = 0;
const setup = () => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-gf-'), 'taskflow.db'), seedOnEmpty: false });
  const [group, a, b] = ['Group', 'Alpha', 'Beta'].map((name) => store.createCompany({ name }));
  for (const c of [a, b]) store.setCompanyParent(c.id, group.id, null);
  const outside = () => store.createClient({ companyId: a.id, name: `Client ${++seq}`, email: `c${seq}@x.test`, address: '' });
  const invoice = (amount, extra = {}) => store.createInvoice({
    companyId: a.id, clientId: (extra.client ?? outside()).id, issueDate: new Date(), dueDate: new Date(Date.now() + 864e6), status: 'Sent',
    lineItems: [{ description: 'Work', quantity: 1, unitPrice: amount, amount, itemType: 'Manual' }], ...extra, client: undefined,
  });
  const sister = () => store.ensureIntercompanyPartner(a.id, b.id, 'client');
  const billOf = (inv) => store.listVendorBills(b.id).find((x) => x.referenceInvoiceNumber === inv.invoiceNumber);
  const month = (id) => store.getProfitAndLoss(id, new Date(Date.now() - 864e5), new Date(Date.now() + 864e5));
  const total = (buckets) => buckets.reduce((s, x) => s + x.amount, 0);
  return { store, group, a, b, outside, invoice, sister, billOf, month, total };
};

test('a draft invoice is not owed yet; issuing it makes it owed', () => {
  const { store, a, invoice, total } = setup();
  const draft = invoice(100, { status: 'Draft' });
  assert.equal(store.getFinanceOverview(a.id).openReceivables, 0);
  assert.equal(total(store.getReceivablesAging(a.id)), 0);
  store.updateInvoiceStatus(draft.id, 'Sent');
  assert.equal(store.getFinanceOverview(a.id).openReceivables, 100);
  assert.equal(total(store.getReceivablesAging(a.id)), 100);
});

test('a foreign invoice counts at its own rate in aging, billed and collected', () => {
  const { store, a, invoice, total } = setup();
  const base = store.getCompanyFinanceSettings(a.id).currencyCode;
  const foreign = base === 'AED' ? 'EUR' : 'AED';
  const inv = invoice(400, { currency: foreign, exchangeRate: 0.25 });
  let f = store.getFinanceOverview(a.id);
  assert.deepEqual([f.openReceivables, f.billedThisMonth, total(store.getReceivablesAging(a.id))], [100, 100, 100]);
  store.createPayment({ invoiceId: inv.id, amount: 200, paidAt: new Date() });
  f = store.getFinanceOverview(a.id);
  assert.deepEqual([f.paidThisMonth, f.openReceivables], [50, 50]);
});

test('what sisters owe each other is told apart, on both sides, until it is paid', () => {
  const { store, a, b, invoice, sister, billOf } = setup();
  invoice(30);
  const inv = invoice(100, { client: sister() });
  const bill = billOf(inv);
  store.updateVendorBillStatus(bill.id, 'Approved');
  let fa = store.getFinanceOverview(a.id);
  let fb = store.getFinanceOverview(b.id);
  assert.deepEqual([fa.openReceivables, fa.groupReceivables, fa.groupPayables], [130, 100, 0]);
  assert.deepEqual([fb.openPayables, fb.groupPayables, fb.groupReceivables], [100, 100, 0]);
  store.createPayment({ invoiceId: inv.id, amount: 100, paidAt: new Date() });
  store.createVendorBillPayment({ billId: bill.id, amount: 100, paidAt: new Date(), method: 'Bank Transfer' });
  fa = store.getFinanceOverview(a.id);
  fb = store.getFinanceOverview(b.id);
  assert.deepEqual([fa.openReceivables, fa.groupReceivables, fb.groupPayables], [30, 0, 0]);
});

test('trade between sisters is the part a group leaves out of its profit; an outside client is not', () => {
  const { store, a, b, invoice, sister, billOf, month } = setup();
  invoice(30);
  const inv = invoice(100, { client: sister() });
  assert.deepEqual(month(a.id).intercompany, { revenue: 100, expenses: 0 });
  assert.deepEqual(month(b.id).intercompany, { revenue: 0, expenses: 0 }, 'the bill is still a draft');
  store.updateVendorBillStatus(billOf(inv).id, 'Approved');
  assert.deepEqual(month(b.id).intercompany, { revenue: 0, expenses: 100 });
  assert.equal(month(a.id).totalRevenue, 130, 'the company\'s own figure is untouched');
  store.createPayment({ invoiceId: inv.id, amount: 40, paidAt: new Date() });
  assert.deepEqual(month(a.id).intercompany, { revenue: 100, expenses: 0 }, 'a payment is no new trade');
  store.createCreditNote({ companyId: a.id, invoiceId: inv.id, clientId: inv.clientId, lineItems: [{ description: 'x', amount: 10 }] });
  assert.deepEqual(month(a.id).intercompany, { revenue: 90, expenses: 0 });
});

test('VAT is no part of the trade taken out', () => {
  const { store, a, b, invoice, sister, billOf, month } = setup();
  for (const c of [a, b]) store.updateCompany(c.id, { taxNumber: 'VAT1' });
  const inv = invoice(100, { client: sister(), taxRate: 5 });
  store.updateVendorBillStatus(billOf(inv).id, 'Approved');
  assert.equal(month(a.id).intercompany.revenue, month(b.id).intercompany.expenses);
  assert.equal(month(a.id).intercompany.revenue, month(a.id).totalRevenue);
});

test('cash is what the cash and bank accounts hold', () => {
  const { store, a, invoice } = setup();
  const inv = invoice(80);
  assert.equal(store.getFinanceOverview(a.id).cash, 0);
  store.createPayment({ invoiceId: inv.id, amount: 80, paidAt: new Date() });
  assert.equal(store.getFinanceOverview(a.id).cash, 80);
});

test('a company that leaves keeps its figures; nothing is between companies any more', () => {
  const { store, a, b, invoice, sister, billOf, month } = setup();
  const inv = invoice(100, { client: sister() });
  store.updateVendorBillStatus(billOf(inv).id, 'Approved');
  const own = (id) => { const { groupReceivables, groupPayables, ...f } = store.getFinanceOverview(id); const { intercompany, from, to, ...p } = month(id); return { f, p }; };
  const before = [own(a.id), own(b.id)];
  store.setCompanyParent(b.id, null, null);
  assert.deepEqual([own(a.id), own(b.id)], before);
  assert.deepEqual([store.getFinanceOverview(a.id).groupReceivables, store.getFinanceOverview(b.id).groupPayables], [0, 0]);
  assert.deepEqual([month(a.id).intercompany, month(b.id).intercompany], [{ revenue: 0, expenses: 0 }, { revenue: 0, expenses: 0 }]);
});
