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
  const ic = (id, partner) => { const t = month(id).intercompany.find((x) => x.companyId === partner); return t ? [t.revenue, t.expenses] : [0, 0]; };
  const due = (id, partner) => { const g = store.getGroupAging(id).find((x) => x.companyId === partner); return g ? [total(g.receivables), total(g.payables)] : [0, 0]; };
  const total = (buckets) => buckets.reduce((s, x) => s + x.amount, 0);
  return { store, group, a, b, outside, invoice, sister, billOf, month, total, ic, due };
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

test('a draft is not billed yet', () => {
  const { store, a, invoice } = setup();
  const draft = invoice(100, { status: 'Draft' });
  assert.equal(store.getFinanceOverview(a.id).billedThisMonth, 0);
  store.updateInvoiceStatus(draft.id, 'Sent');
  assert.equal(store.getFinanceOverview(a.id).billedThisMonth, 100);
});

test('currency revaluation leaves drafts alone; a rerun replaces its entry and never only removes it', () => {
  const { store, a, invoice } = setup();
  const base = store.getCompanyFinanceSettings(a.id).currencyCode;
  const foreign = base === 'AED' ? 'EUR' : 'AED';
  const other = base === 'GBP' ? 'EUR' : 'GBP';
  const day = new Date(Date.now() + 60000);
  const run = (rates) => store.revalueForeignBalances(a.id, day, rates);
  invoice(400, { currency: foreign, exchangeRate: 0.25, status: 'Draft' });
  assert.deepEqual([run({ [foreign]: 0.3 }).netAdjustment, run({ [foreign]: 0.3 }).lines.length], [0, 0]);
  invoice(100, { currency: foreign, exchangeRate: 0.25 });
  assert.equal(run({ [foreign]: 0.3 }).netAdjustment, 5);
  assert.equal(run({ [foreign]: 0.4 }).netAdjustment, 15);
  const entries = () => store.listJournalEntries(a.id).filter((e) => e.sourceType === 'fx_revaluation').map((e) => Math.max(...e.lines.map((l) => l.debit)));
  assert.deepEqual(entries(), [15], 'replaced, not stacked');
  run({}); run({ [other]: 2 });
  assert.deepEqual(entries(), [15], 'no rate for what is owed: nothing is touched');
  store.db.prepare('UPDATE company_finance_settings SET lockedThroughDate = ? WHERE companyId = ?').run(new Date(Date.now() + 864e5).toISOString(), a.id);
  assert.throws(() => run({ [foreign]: 0.5 }), /locked/i);
  assert.deepEqual(entries(), [15], 'a locked period keeps its entry');
});

test('goods billed against a purchase order are stock, not an expense', () => {
  const { store, a, b, invoice, sister, billOf, month } = setup();
  const bill = billOf(invoice(100, { client: sister() }));
  const supplier = store.ensureIntercompanyPartner(b.id, a.id, 'supplier');
  const order = store.createPurchaseOrder({ companyId: b.id, supplierId: supplier.id, supplierName: supplier.name, orderDate: new Date(), status: 'Draft', items: [{ description: 'Goods', quantity: 1, unitCost: 100, lineTotal: 100 }], totalAmount: 100 });
  store.db.prepare('UPDATE vendor_bills SET purchaseOrderId = ? WHERE id = ?').run(order.id, bill.id);
  store.updateVendorBillStatus(bill.id, 'Approved');
  assert.deepEqual(month(b.id).intercompany, [{ companyId: a.id, revenue: 0, expenses: 0, stock: 100 }]);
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
  const { store, a, b, invoice, sister, billOf, due } = setup();
  invoice(30);
  const inv = invoice(100, { client: sister() });
  const bill = billOf(inv);
  assert.deepEqual(due(b.id, a.id), [0, 0], 'a draft bill is not owed yet');
  store.updateVendorBillStatus(bill.id, 'Approved');
  assert.deepEqual([store.getFinanceOverview(a.id).openReceivables, due(a.id, b.id)], [130, [100, 0]]);
  assert.deepEqual([store.getFinanceOverview(b.id).openPayables, due(b.id, a.id)], [100, [0, 100]]);
  store.createPayment({ invoiceId: inv.id, amount: 100, paidAt: new Date() });
  store.createVendorBillPayment({ billId: bill.id, amount: 100, paidAt: new Date(), method: 'Bank Transfer' });
  assert.deepEqual([store.getFinanceOverview(a.id).openReceivables, due(a.id, b.id), due(b.id, a.id)], [30, [0, 0], [0, 0]]);
});

test('each partner is told apart, so a smaller group takes out only its own', () => {
  const { store, group, a, b, invoice, sister, ic, due } = setup();
  const c = store.createCompany({ name: 'Gamma' });
  store.setCompanyParent(c.id, group.id, null);
  invoice(100, { client: sister() });
  invoice(40, { client: store.ensureIntercompanyPartner(a.id, c.id, 'client') });
  assert.deepEqual([due(a.id, b.id), due(a.id, c.id)], [[100, 0], [40, 0]]);
  assert.deepEqual([ic(a.id, b.id), ic(a.id, c.id)], [[100, 0], [40, 0]]);
});

test('trade between sisters is the part a group leaves out of its profit; an outside client is not', () => {
  const { store, a, b, invoice, sister, billOf, month, ic } = setup();
  invoice(30);
  const inv = invoice(100, { client: sister() });
  assert.deepEqual([ic(a.id, b.id), ic(b.id, a.id)], [[100, 0], [0, 0]], 'the bill is still a draft');
  store.updateVendorBillStatus(billOf(inv).id, 'Approved');
  assert.deepEqual(ic(b.id, a.id), [0, 100]);
  assert.equal(month(a.id).totalRevenue, 130, 'the company\'s own figure is untouched');
  store.createPayment({ invoiceId: inv.id, amount: 40, paidAt: new Date() });
  assert.deepEqual(ic(a.id, b.id), [100, 0], 'a payment is no new trade');
  store.createCreditNote({ companyId: a.id, invoiceId: inv.id, clientId: inv.clientId, lineItems: [{ description: 'x', amount: 10 }] });
  assert.deepEqual(ic(a.id, b.id), [90, 0]);
});

test('VAT is owed between sisters but is no part of the trade taken out', () => {
  const { store, a, b, invoice, sister, billOf, ic, due } = setup();
  for (const c of [a, b]) store.updateCompany(c.id, { taxNumber: 'VAT1' });
  const inv = invoice(100, { client: sister(), taxRate: 5 });
  store.updateVendorBillStatus(billOf(inv).id, 'Approved');
  const gross = store.getInvoiceById(inv.id).total;
  const net = store.getProfitAndLoss(a.id, new Date(Date.now() - 864e5), new Date(Date.now() + 864e5)).totalRevenue;
  assert.ok(gross > net, 'the invoice carries VAT');
  assert.deepEqual([due(a.id, b.id), due(b.id, a.id)], [[gross, 0], [0, gross]]);
  assert.deepEqual([ic(a.id, b.id), ic(b.id, a.id)], [[net, 0], [0, net]]);
});

test('a draft past its date is no overdue alert and no client debt', () => {
  const { store, a, invoice } = setup();
  const client = store.createClient({ companyId: a.id, name: 'Late', email: 'late@x.test', address: '' });
  invoice(70, { client, status: 'Draft', dueDate: new Date(Date.now() - 5 * 864e5) });
  const summary = store.getManagementReportSummary(a.id);
  assert.equal(summary.finance.openReceivables, 0);
  assert.equal(summary.topClients.reduce((n, c) => n + c.outstandingAmount, 0), 0);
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
  const own = (id) => { const f = store.getFinanceOverview(id); const { intercompany, from, to, ...p } = month(id); return { f, p }; };
  const before = [own(a.id), own(b.id)];
  store.setCompanyParent(b.id, null, null);
  assert.deepEqual([own(a.id), own(b.id)], before);
  assert.deepEqual([store.getGroupAging(a.id), store.getGroupAging(b.id), month(a.id).intercompany, month(b.id).intercompany], [[], [], [], []]);
});
