const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');

const { DataStore } = require('../dist/data/store');
const { createServer } = require('../dist/server');
const { makeTmpDir } = require('./helpers/tmp');

const setup = () => {
  const dbPath = path.join(makeTmpDir('taskflow-flags-'), 'taskflow.db');
  const store = new DataStore({ dbPath, seedOnEmpty: false });
  const co = store.createCompany({ name: 'Co', website: '', address: '' });
  const client = store.createContact({ companyId: co.id, name: 'Client' });
  const person = (role) => store.createUser({
    name: role, email: `${role.toLowerCase()}@flags.test`, role, password: 'x', companyIds: [co.id], companyRoles: [{ companyId: co.id, role }],
  });
  const [admin, employee] = [person('Admin'), person('Employee')];
  const app = createServer({ store, dbPath, seedOnEmpty: false, allowSeedReset: false, logger: { info() {}, warn() {}, error() {} } });
  const as = (user) => (method, url, body) => request(app)[method](url).set('Authorization', `Bearer ${store.issueToken(user.id)}`).send(body);
  const draft = store.createInvoice({
    companyId: co.id, clientId: client.id, contactId: client.id, issueDate: new Date('2026-05-01'), dueDate: new Date('2026-06-01'),
    lineItems: [{ itemType: 'Manual', description: 'Item', quantity: 1, unitPrice: 100, amount: 100 }], total: 0, status: 'Draft',
  });
  store.updateInvoiceStatus(draft.id, 'Sent');
  store.createPayment({ invoiceId: draft.id, amount: 100, paidAt: new Date('2026-05-20') });
  const bill = store.createVendorBill({ companyId: co.id, vendorName: 'V', amount: 80, issueDate: new Date('2026-03-01'), dueDate: new Date('2026-04-01'), status: 'Approved' });
  store.createVendorBillPayment({ billId: bill.id, amount: 80, paidAt: new Date('2026-06-24') });
  return { store, co, app, admin: as(admin), employee: as(employee), invoice: store.getInvoiceById(draft.id), bill: store.getVendorBillById(bill.id) };
};

test('a paid invoice and a paid bill take a mark with its reason, and nothing else changes', async () => {
  const s = setup();
  const entries = JSON.stringify(s.store.listJournalEntries(s.co.id));
  for (const [url, before, list] of [
    [`/invoices/${s.invoice.id}`, s.invoice, () => s.store.listInvoices(s.co.id)],
    [`/vendor-bills/${s.bill.id}`, s.bill, () => s.store.listVendorBills(s.co.id)],
  ]) {
    const set = await s.admin('patch', `${url}/review-flag`, { flag: 'red', note: '  amount differs from the bank ' });
    assert.equal(set.status, 200, set.text);
    const [saved] = list();
    assert.deepEqual([saved.reviewFlag, saved.reviewNote], ['red', 'amount differs from the bank']);
    const { reviewFlag, reviewNote, ...rest } = saved;
    const { reviewFlag: _f, reviewNote: _n, ...was } = before;
    assert.deepEqual(JSON.parse(JSON.stringify(rest)), JSON.parse(JSON.stringify(was)));

    await s.admin('patch', `${url}/review-flag`, { flag: 'yellow', note: 'which cheque?' });
    assert.equal(list()[0].reviewFlag, 'yellow');
    assert.equal((await s.admin('patch', `${url}/review-flag`, { flag: null })).status, 200);
    assert.deepEqual([list()[0].reviewFlag, list()[0].reviewNote], [undefined, undefined]);
  }
  assert.equal(JSON.stringify(s.store.listJournalEntries(s.co.id)), entries);
});

test('a mark stays through later edits of the invoice', async () => {
  const s = setup();
  s.store.setReviewFlag('invoice', s.invoice.id, 'yellow', 'check');
  s.store.updateInvoice(s.invoice.id, { notes: 'other edit' });
  assert.equal(s.store.getInvoiceById(s.invoice.id).reviewFlag, 'yellow');
});

test('a client opening the shared invoice never receives the mark or its reason', async () => {
  const s = setup();
  s.store.setReviewFlag('invoice', s.invoice.id, 'red', 'private words');
  const res = await request(s.app).get(`/public/invoices/${s.invoice.id}`);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.invoice.id, s.invoice.id);
  assert.doesNotMatch(res.text, /private words|reviewFlag|reviewNote/);
});

test('an unknown colour, a missing reason or a role without the right changes nothing', async () => {
  const s = setup();
  const url = `/vendor-bills/${s.bill.id}/review-flag`;
  assert.equal((await s.admin('patch', url, { flag: 'green', note: 'x' })).status, 400);
  assert.equal((await s.admin('patch', url, { note: 'x' })).status, 400);
  assert.equal((await s.admin('patch', url, { flag: 'red', note: ' ' })).status, 400);
  assert.equal((await s.employee('patch', url, { flag: 'red', note: 'x' })).status, 403);
  assert.equal((await s.admin('patch', '/invoices/none/review-flag', { flag: 'red', note: 'x' })).status, 404);
  assert.equal(s.store.getVendorBillById(s.bill.id).reviewFlag, undefined);
});
