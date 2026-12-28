const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');

const { DataStore } = require('../dist/data/store');
const { createServer } = require('../dist/server');
const { makeTmpDir } = require('./helpers/tmp');

const day = (d) => new Date(d).toISOString().slice(0, 10);
const line = (amount) => [{ itemType: 'Manual', description: 'Item', quantity: 1, unitPrice: amount, amount }];

const setup = () => {
  const dbPath = path.join(makeTmpDir('taskflow-lpo-'), 'taskflow.db');
  const store = new DataStore({ dbPath, seedOnEmpty: false });
  const co = store.createCompany({ name: 'Co', website: '', address: '' });
  const client = store.createContact({ companyId: co.id, name: 'Client' });
  const person = (role) => store.createUser({
    name: role, email: `${role.toLowerCase()}@lpo.test`, role, password: 'x', companyIds: [co.id], companyRoles: [{ companyId: co.id, role }],
  });
  const admin = person('Admin');
  const employee = person('Employee');
  const app = createServer({ store, dbPath, seedOnEmpty: false, allowSeedReset: false, logger: { info() {}, warn() {}, error() {} } });
  const as = (user) => (method, url, body) => request(app)[method](url).set('Authorization', `Bearer ${store.issueToken(user.id)}`).send(body);
  const invoiceOf = (amount) => {
    const invoice = store.createInvoice({
      companyId: co.id, clientId: client.id, contactId: client.id, issueDate: new Date('2026-05-01'), dueDate: new Date('2026-06-01'),
      lineItems: line(amount), total: 0, status: 'Draft',
    });
    return store.updateInvoiceStatus(invoice.id, 'Sent');
  };
  return { store, co, client, admin: as(admin), employee: as(employee), invoiceOf };
};
const entryOf = (s, type, id) => s.store.listJournalEntries(s.co.id).filter((e) => e.sourceType === type && e.sourceId === id);

test('the LPO number is saved with a new invoice, trimmed', async () => {
  const s = setup();
  const res = await s.admin('post', '/invoices', {
    companyId: s.co.id, clientId: s.client.id, issueDate: '2026-05-01', dueDate: '2026-06-01', lineItems: line(100), clientPoNumber: ' 7100025058 ',
  });
  assert.equal(res.status, 201, res.text);
  assert.equal(s.store.getInvoiceById(res.body.id).clientPoNumber, '7100025058');
});

test('a paid invoice can still be given its LPO number, and have it cleared; its money cannot change', async () => {
  const s = setup();
  const invoice = s.invoiceOf(100);
  s.store.createPayment({ invoiceId: invoice.id, amount: 100, paidAt: new Date('2026-05-20') });
  const set = await s.admin('put', `/invoices/${invoice.id}`, { clientPoNumber: 'LPO-9' });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.body.clientPoNumber, 'LPO-9');
  assert.equal(set.body.status, 'Paid');
  s.store.updateInvoice(invoice.id, { notes: 'other edit' });
  assert.equal(s.store.getInvoiceById(invoice.id).clientPoNumber, 'LPO-9');
  assert.equal((await s.admin('put', `/invoices/${invoice.id}`, { clientPoNumber: 'x', taxRate: 5 })).status, 409);
  await s.admin('put', `/invoices/${invoice.id}`, { clientPoNumber: '' });
  assert.equal(s.store.getInvoiceById(invoice.id).clientPoNumber, undefined);
});

test('an invoice settled by payment and credit note stays paid when its LPO number is written', async () => {
  const s = setup();
  const invoice = s.invoiceOf(15720);
  s.store.createCreditNote({ companyId: s.co.id, invoiceId: invoice.id, lineItems: [{ description: 'less', amount: 2570 }] });
  s.store.createPayment({ invoiceId: invoice.id, amount: 13150, paidAt: new Date('2026-05-20') });
  assert.equal(s.store.getInvoiceById(invoice.id).status, 'Paid');
  const res = await s.admin('put', `/invoices/${invoice.id}`, { clientPoNumber: 'LPO-9' });
  assert.equal(res.body.status, 'Paid');
  assert.equal(day(res.body.paidAt), '2026-05-20');
});

test('the date money was received moves the payment, the invoice and the ledger together', async () => {
  const s = setup();
  const invoice = s.invoiceOf(100);
  const payment = s.store.createPayment({ invoiceId: invoice.id, amount: 100, paidAt: new Date('2026-08-16') });
  const [before] = entryOf(s, 'invoice_payment', payment.id);
  const res = await s.admin('patch', `/invoices/${invoice.id}/payments/${payment.id}`, { paidAt: '2026-05-13' });
  assert.equal(res.status, 200, res.text);
  assert.equal(day(s.store.listPayments(invoice.id)[0].paidAt), '2026-05-13');
  assert.equal(day(res.body.paidAt), '2026-05-13');
  const [after, ...rest] = entryOf(s, 'invoice_payment', payment.id);
  assert.equal(rest.length, 0);
  assert.equal(day(after.entryDate), '2026-05-13');
  // The same lines, so one already matched to the bank statement stays matched.
  assert.deepEqual(after.lines.map((l) => l.id).sort(), before.lines.map((l) => l.id).sort());
});

test('with two payments the invoice is paid on the later date', async () => {
  const s = setup();
  const invoice = s.invoiceOf(100);
  const first = s.store.createPayment({ invoiceId: invoice.id, amount: 50, paidAt: new Date('2026-05-10') });
  s.store.createPayment({ invoiceId: invoice.id, amount: 50, paidAt: new Date('2026-06-04') });
  const res = await s.admin('patch', `/invoices/${invoice.id}/payments/${first.id}`, { paidAt: '2026-05-13' });
  assert.equal(day(res.body.paidAt), '2026-06-04');
});

test('the date an influencer was paid moves the payment, the bill and the ledger together', async () => {
  const s = setup();
  const bill = s.store.createVendorBill({ companyId: s.co.id, vendorName: 'V', amount: 80, issueDate: new Date('2026-03-01'), dueDate: new Date('2026-04-01'), status: 'Approved' });
  const { payment } = s.store.createVendorBillPayment({ billId: bill.id, amount: 80, paidAt: new Date('2026-06-24') });
  const res = await s.admin('patch', `/vendor-bills/${bill.id}/payments/${payment.id}`, { paidAt: '2026-03-15' });
  assert.equal(res.status, 200, res.text);
  assert.equal(day(res.body.paidAt), '2026-03-15');
  assert.equal(res.body.status, 'Paid');
  assert.equal(day(s.store.listVendorBillPayments(bill.id)[0].paidAt), '2026-03-15');
  assert.equal(day(entryOf(s, 'vendor_bill_payment', payment.id)[0].entryDate), '2026-03-15');
});

test('a wrong date, a closed period, another invoice or a role without the right changes nothing', async () => {
  const s = setup();
  const invoice = s.invoiceOf(100);
  const other = s.invoiceOf(100);
  const payment = s.store.createPayment({ invoiceId: invoice.id, amount: 100, paidAt: new Date('2026-08-16') });
  const url = `/invoices/${invoice.id}/payments/${payment.id}`;
  assert.equal((await s.admin('patch', url, {})).status, 400);
  assert.equal((await s.admin('patch', url, { paidAt: '2999-01-01' })).status, 400);
  assert.equal((await s.admin('patch', `/invoices/${other.id}/payments/${payment.id}`, { paidAt: '2026-05-13' })).status, 404);
  assert.equal((await s.employee('patch', url, { paidAt: '2026-05-13' })).status, 403);
  s.store.updateCompanyFinanceSettings(s.co.id, { lockedThroughDate: new Date('2026-06-30') });
  const closed = await s.admin('patch', url, { paidAt: '2026-05-13' });
  assert.equal(closed.status, 400);
  assert.match(closed.text, /locked accounting period/);
  assert.equal(day(s.store.listPayments(invoice.id)[0].paidAt), '2026-08-16');
});
