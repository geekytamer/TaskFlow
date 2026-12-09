const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');

const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { toCampaignDetail } = require('../dist/portal/campaigns');
const { makeTmpDir } = require('./helpers/tmp');

// A client invoice agreed and paid for 3 people; one was replaced, one never came.
const setup = () => {
  const dbPath = path.join(makeTmpDir('taskflow-fixed-invoice-'), 'taskflow.db');
  const store = new DataStore({ dbPath, seedOnEmpty: false });
  const co = store.createCompany({ name: 'Agency', website: '', address: '' });
  const client = store.createContact({ companyId: co.id, name: 'Client' });
  const vendor = store.createContact({ companyId: co.id, name: 'Influencer' });
  const campaign = store.createCrmCampaign({ companyId: co.id, name: 'Micros', contactId: client.id, budget: 600 });
  store.createCampaignDeliverable({ companyId: co.id, campaignId: campaign.id, title: 'A', price: 100, cost: 40, fulfillment: 'External', vendorContactId: vendor.id });
  const invoice = store.generateCampaignInvoice(co.id, campaign.id);
  const agreed = [100, 200, 300].map((amount, i) => ({ itemType: 'Manual', description: `Person ${i}`, quantity: 1, unitPrice: amount, amount }));
  store.updateInvoice(invoice.id, { lineItems: agreed });
  return { dbPath, store, co, client, vendor, campaign, invoice };
};
const health = (store, id) => store.campaignHealth([store.getCrmCampaignById(id)])[0];
const replacement = (s) => s.store.createCampaignDeliverable({
  companyId: s.co.id, campaignId: s.campaign.id, title: 'Replacement', price: 0, cost: 60,
  fulfillment: 'External', vendorContactId: s.vendor.id, replacesName: 'Maram',
});

test('a fixed draft invoice is never rewritten by sync', () => {
  const s = setup();
  s.store.setCampaignInvoiceLock(s.co.id, s.campaign.id, true);
  assert.throws(() => s.store.syncCampaignInvoice(s.co.id, s.campaign.id), /fixed/i);
  assert.throws(() => s.store.syncCampaignInvoice(s.co.id, s.campaign.id, true), /fixed/i);
  assert.equal(s.store.getInvoiceById(s.invoice.id).total, 600);
  assert.equal(s.store.getInvoiceById(s.invoice.id).lineItems.length, 3);
});

test('a fixed paid invoice gets no credit note, and a replacement is billed on the campaign', () => {
  const s = setup();
  s.store.setCampaignInvoiceLock(s.co.id, s.campaign.id, true);
  s.store.updateInvoiceStatus(s.invoice.id, 'Sent');
  s.store.createPayment({ invoiceId: s.invoice.id, amount: 600, method: 'Bank', paidAt: new Date() });
  const d = replacement(s);
  const [bill] = s.store.generateCampaignVendorBills(s.co.id, s.campaign.id, d.id);
  assert.equal(bill.amount, 60);
  assert.equal(bill.campaignId, s.campaign.id);
  assert.throws(() => s.store.syncCampaignInvoice(s.co.id, s.campaign.id, true), /fixed/i);
  assert.equal(s.store.listCreditNotes(s.co.id).length, 0);
  const after = s.store.getInvoiceById(s.invoice.id);
  assert.equal(after.total, 600);
  assert.equal(after.status, 'Paid');
});

test('profit follows the fixed invoice, before VAT and after credit notes', () => {
  const s = setup();
  assert.equal(health(s.store, s.campaign.id).revenue, 100);
  s.store.setCampaignInvoiceLock(s.co.id, s.campaign.id, true);
  replacement(s);
  let h = health(s.store, s.campaign.id);
  assert.equal(h.revenue, 600);
  assert.equal(h.profit, 500);
  assert.ok(!h.issues.includes('budgetGap'));
  s.store.updateInvoice(s.invoice.id, { taxRate: 5 });
  assert.equal(health(s.store, s.campaign.id).revenue, 600);
  s.store.updateInvoiceStatus(s.invoice.id, 'Sent');
  s.store.createCreditNote({ companyId: s.co.id, invoiceId: s.invoice.id, lineItems: [{ description: 'x', amount: 105 }] });
  h = health(s.store, s.campaign.id);
  assert.equal(h.revenue, 500);
  assert.ok(h.issues.includes('budgetGap'));
});

test('unfixing brings sync and deliverable-based profit back', () => {
  const s = setup();
  s.store.setCampaignInvoiceLock(s.co.id, s.campaign.id, true);
  s.store.setCampaignInvoiceLock(s.co.id, s.campaign.id, false);
  assert.equal(health(s.store, s.campaign.id).revenue, 100);
  assert.equal(s.store.syncCampaignInvoice(s.co.id, s.campaign.id).status, 'resynced');
  assert.equal(s.store.getInvoiceById(s.invoice.id).total, 100);
});

test('only a live invoice can be fixed, and a regenerated one starts unfixed', () => {
  const s = setup();
  const bare = s.store.createCrmCampaign({ companyId: s.co.id, name: 'No invoice', contactId: s.client.id });
  assert.throws(() => s.store.setCampaignInvoiceLock(s.co.id, bare.id, true), /invoice/i);
  s.store.setCampaignInvoiceLock(s.co.id, s.campaign.id, true);
  s.store.deleteInvoice(s.invoice.id);
  assert.equal(health(s.store, s.campaign.id).revenue, 100);
  const fresh = s.store.generateCampaignInvoice(s.co.id, s.campaign.id);
  assert.equal(s.store.getCrmCampaignById(s.campaign.id).invoiceLocked, false);
  assert.equal(s.store.syncCampaignInvoice(s.co.id, s.campaign.id).invoice.id, fresh.id);
});

test('the lock survives ordinary campaign edits', () => {
  const s = setup();
  s.store.setCampaignInvoiceLock(s.co.id, s.campaign.id, true);
  s.store.updateCrmCampaign(s.campaign.id, { name: 'Renamed' });
  assert.equal(s.store.getCrmCampaignById(s.campaign.id).invoiceLocked, true);
});

test('who was replaced is saved, editable and clearable, and never reaches the client', () => {
  const s = setup();
  const d = replacement(s);
  assert.equal(s.store.getCampaignDeliverableById(d.id).replacesName, 'Maram');
  s.store.updateCampaignDeliverable(d.id, { title: 'Reel' });
  assert.equal(s.store.getCampaignDeliverableById(d.id).replacesName, 'Maram');
  const dto = toCampaignDetail({
    campaign: s.store.getCrmCampaignById(s.campaign.id), assignments: [],
    deliverables: [{ deliverable: s.store.getCampaignDeliverableById(d.id), url: null, influencer: undefined, review: undefined, reviewerName: undefined, results: null }],
  });
  assert.ok(!JSON.stringify(dto).includes('Maram'));
  assert.ok(!JSON.stringify(dto).includes('invoiceLocked'));
  s.store.updateCampaignDeliverable(d.id, { replacesName: '' });
  assert.equal(s.store.getCampaignDeliverableById(d.id).replacesName, undefined);
});

test('a replacement with no client price is not a line on a generated or synced invoice', () => {
  const s = setup();
  replacement(s);
  const synced = s.store.syncCampaignInvoice(s.co.id, s.campaign.id);
  assert.deepEqual(synced.invoice.lineItems.map((l) => l.description), ['Influencer – A']);
  const c2 = s.store.createCrmCampaign({ companyId: s.co.id, name: 'Two', contactId: s.client.id });
  s.store.createCampaignDeliverable({ companyId: s.co.id, campaignId: c2.id, title: 'Priced stand-in', price: 200, replacesName: 'Huda' });
  s.store.createCampaignDeliverable({ companyId: s.co.id, campaignId: c2.id, title: 'Free stand-in', price: 0, replacesName: 'X' });
  assert.deepEqual(s.store.generateCampaignInvoice(s.co.id, c2.id).lineItems.map((l) => l.description), ['Priced stand-in']);
});

test('API: management fixes the invoice, an employee cannot, sync answers 409', async () => {
  const s = setup();
  const user = (email, role) => s.store.createUser({ name: role, email, password: 'password', role, companyIds: [s.co.id], companyRoles: [{ companyId: s.co.id, role }] });
  user('m@test.com', 'Manager'); const emp = user('e@test.com', 'Employee');
  s.store.updateCrmCampaign(s.campaign.id, { ownerUserId: emp.id, ownerName: emp.name });
  const app = createServer({ store: s.store, dbPath: s.dbPath, seedOnEmpty: false, allowSeedReset: false, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  app.unref();
  const as = async (email) => `Bearer ${(await request(app).post('/auth/login').send({ email, password: 'password' })).body.token}`;
  const url = `/companies/${s.co.id}/campaigns/${s.campaign.id}`;
  const employee = await as('e@test.com'); const manager = await as('m@test.com');
  assert.equal((await request(app).put(`${url}/invoice-lock`).set('Authorization', employee).send({ locked: true })).status, 403);
  // The general edit route must not be a way round it.
  await request(app).put(`/campaigns/${s.campaign.id}`).set('Authorization', employee).send({ invoiceLocked: true });
  assert.equal(s.store.getCrmCampaignById(s.campaign.id).invoiceLocked, false);
  assert.equal((await request(app).put(`${url}/invoice-lock`).set('Authorization', manager).send({})).status, 400);
  const ok = await request(app).put(`${url}/invoice-lock`).set('Authorization', manager).send({ locked: true });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.invoiceLocked, true);
  assert.equal((await request(app).post(`${url}/sync-invoice`).set('Authorization', manager).send({ confirm: true })).status, 409);
  const made = await request(app).post(`/campaigns/${s.campaign.id}/deliverables`).set('Authorization', employee).send({ title: 'Stand-in', replacesName: 'Maram' });
  assert.equal(made.body.replacesName, 'Maram');
  const cleared = await request(app).put(`/campaign-deliverables/${made.body.id}`).set('Authorization', employee).send({ replacesName: '' });
  assert.equal(cleared.body.replacesName, undefined);
  app.close();
});
