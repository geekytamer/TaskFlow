const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');

const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { campaignLineDescription } = require('../dist/crm/campaign-lines');
const { makeTmpDir } = require('./helpers/tmp');

// The Maro shape: many influencers on the same deliverable title, a discount off the total.
const setup = () => {
  const dbPath = path.join(makeTmpDir('taskflow-campaign-names-'), 'taskflow.db');
  const store = new DataStore({ dbPath, seedOnEmpty: false });
  const co = store.createCompany({ name: 'Agency', website: '', address: '' });
  const client = store.createContact({ companyId: co.id, name: 'Client' });
  const khalifa = store.createContact({ companyId: co.id, name: 'Khalifa Al Balushi' });
  const salim = store.createContact({ companyId: co.id, name: 'Salim Badi' });
  const campaign = store.createCrmCampaign({ companyId: co.id, name: 'Maro', contactId: client.id, budget: 2900 });
  const add = (vendor, price, title = 'PK/502 - Changan RE Design') => store.createCampaignDeliverable({
    companyId: co.id, campaignId: campaign.id, title, platform: 'Instagram', price, cost: 500,
    fulfillment: 'External', vendorContactId: vendor.id,
  });
  const a = add(khalifa, 2000);
  const b = add(salim, 1000, 'PK/502 - Changan RE Design salim badi');
  return { dbPath, store, co, client, khalifa, salim, campaign, a, b };
};
// Lines made in the same millisecond can come back in either order.
const byPrice = (lines) => [...lines].sort((a, b) => b.unitPrice - a.unitPrice);
const health = (store, id) => store.campaignHealth([store.getCrmCampaignById(id)])[0];

test('a line names the person and platform, and never repeats a name the title has', () => {
  assert.equal(campaignLineDescription('Reel', 'Khalifa', 'Instagram'), 'Khalifa – Instagram – Reel');
  assert.equal(campaignLineDescription('Reel by khalifa', 'Khalifa', ''), 'Reel by khalifa');
  assert.equal(campaignLineDescription('Reel', undefined, undefined), 'Reel');
  assert.equal(campaignLineDescription('Reel', '  ', 'TikTok'), 'TikTok – Reel');
});

test('the campaign invoice shows each influencer, not the same title again and again', () => {
  const s = setup();
  const inv = s.store.generateCampaignInvoice(s.co.id, s.campaign.id);
  assert.deepEqual(inv.lineItems.map((l) => l.description).sort(), [
    'Instagram – PK/502 - Changan RE Design salim badi',
    'Khalifa Al Balushi – Instagram – PK/502 - Changan RE Design',
  ]);
  assert.equal(inv.total, 3000);
});

test('a draft follows a changed or removed discount on sync; no deliverables means no discount', () => {
  const s = setup();
  const inv = s.store.generateCampaignInvoice(s.co.id, s.campaign.id);
  s.store.updateCrmCampaign(s.campaign.id, { clientDiscount: 160 });
  assert.equal(s.store.syncCampaignInvoice(s.co.id, s.campaign.id).status, 'resynced');
  assert.equal(s.store.getInvoiceById(inv.id).total, 2840);
  s.store.updateCrmCampaign(s.campaign.id, { clientDiscount: 0 });
  assert.equal(s.store.getCrmCampaignById(s.campaign.id).clientDiscount, undefined);
  s.store.syncCampaignInvoice(s.co.id, s.campaign.id);
  assert.equal(s.store.getInvoiceById(inv.id).total, 3000);
  assert.ok(!s.store.getInvoiceById(inv.id).lineItems.some((l) => l.lineType === 'discount'));
  const empty = s.store.createCrmCampaign({ companyId: s.co.id, name: 'Empty', contactId: s.client.id, clientDiscount: 50 });
  const blank = s.store.generateCampaignInvoice(s.co.id, empty.id);
  assert.ok(!blank.lineItems.some((l) => l.lineType === 'discount'));
});

test('the client discount is one discount on the total, not on a person', () => {
  const s = setup();
  assert.ok(health(s.store, s.campaign.id).issues.includes('budgetGap'));
  s.store.updateCrmCampaign(s.campaign.id, { clientDiscount: 100 });
  const inv = s.store.generateCampaignInvoice(s.co.id, s.campaign.id);
  const people = inv.lineItems.filter((l) => l.lineType !== 'discount');
  assert.deepEqual(byPrice(people).map((l) => [l.unitPrice, l.discount, l.amount]), [[2000, undefined, 2000], [1000, undefined, 1000]]);
  const off = inv.lineItems.filter((l) => l.lineType === 'discount');
  assert.equal(off.length, 1);
  assert.equal(inv.lineItems[inv.lineItems.length - 1], off[0], 'the discount comes last');
  assert.deepEqual([off[0].description, off[0].descriptionAr, off[0].amount], ['Discount', 'خصم', -100]);
  assert.equal(inv.total, 2900);
  const h = health(s.store, s.campaign.id);
  assert.equal(h.revenue, 2900);
  assert.equal(h.profit, 1900);
  assert.ok(!h.issues.includes('budgetGap'));
});

test('a deliverable discount sits on its own line, and both discounts add up', () => {
  const s = setup();
  s.store.updateCampaignDeliverable(s.a.id, { discount: 10, discountType: 'percent' });
  s.store.updateCampaignDeliverable(s.b.id, { discount: 50 });
  s.store.updateCrmCampaign(s.campaign.id, { clientDiscount: 100 });
  const d = s.store.getCampaignDeliverableById(s.b.id);
  assert.deepEqual([d.discount, d.discountType], [50, 'amount']);
  const inv = s.store.generateCampaignInvoice(s.co.id, s.campaign.id);
  const people = byPrice(inv.lineItems.filter((l) => l.lineType !== 'discount'));
  assert.deepEqual(people.map((l) => [l.unitPrice, l.discount, l.discountType, l.amount]), [[2000, 10, 'percent', 1800], [1000, 50, 'amount', 950]]);
  assert.equal(inv.total, 2650);
  assert.equal(health(s.store, s.campaign.id).revenue, 2650);
  s.store.updateCampaignDeliverable(s.b.id, { discount: 0 });
  assert.equal(s.store.getCampaignDeliverableById(s.b.id).discount, undefined);
  assert.equal(s.store.getCampaignDeliverableById(s.b.id).discountType, undefined);
});

test('an invoice keeps one total discount, capped at the rest, and never a stray negative line', () => {
  const s = setup();
  const inv = s.store.createInvoice({
    companyId: s.co.id, clientId: s.client.id, issueDate: new Date(), dueDate: new Date(), status: 'Draft', total: 0,
    lineItems: [
      { itemType: 'Manual', description: 'Reel', quantity: 1, unitPrice: 300, amount: 300 },
      { itemType: 'Manual', description: 'Refund?', quantity: 1, unitPrice: -50, amount: -50 },
      { itemType: 'Manual', lineType: 'discount', description: 'Discount', quantity: 1, unitPrice: -500, amount: -500 },
      { itemType: 'Manual', lineType: 'discount', description: 'Second', quantity: 1, unitPrice: -5, amount: -5 },
    ],
  });
  assert.deepEqual(inv.lineItems.map((l) => [l.description, l.amount]), [['Reel', 300], ['Discount', -300]]);
  assert.equal(inv.total, 0);
  const ok = s.store.updateInvoice(inv.id, { lineItems: [
    { itemType: 'Manual', description: 'Reel', quantity: 1, unitPrice: 300, amount: 300 },
    { itemType: 'Manual', lineType: 'discount', description: 'Discount', quantity: 1, unitPrice: 40, amount: 40 },
  ], taxRate: 5 });
  assert.equal(ok.lineItems[1].amount, -40, 'a positive figure is read as the amount off');
  assert.equal(ok.total, 273, 'VAT on 260');
});

test('issued: the ledger and a credit note follow the discounted total', () => {
  const s = setup();
  s.store.updateCrmCampaign(s.campaign.id, { clientDiscount: 100 });
  const inv = s.store.generateCampaignInvoice(s.co.id, s.campaign.id);
  s.store.updateInvoiceStatus(inv.id, 'Sent');
  const posted = s.store.listJournalEntries(s.co.id).filter((e) => e.sourceId === inv.id);
  assert.equal(posted.length, 1);
  assert.equal(posted[0].lines.reduce((a, l) => a + (l.debit || 0), 0), 2900);
  s.store.createPayment({ invoiceId: inv.id, amount: 2900, method: 'Bank', paidAt: new Date() });
  assert.equal(s.store.getInvoiceById(inv.id).status, 'Paid');
});

test('a discount on an issued invoice becomes a credit note, not a silent change', () => {
  const s = setup();
  const inv = s.store.generateCampaignInvoice(s.co.id, s.campaign.id);
  s.store.updateInvoiceStatus(inv.id, 'Sent');
  s.store.updateCrmCampaign(s.campaign.id, { clientDiscount: 100 });
  const first = s.store.syncCampaignInvoice(s.co.id, s.campaign.id);
  assert.equal(first.status, 'needs_confirmation');
  assert.equal(first.kind, 'credit');
  assert.equal(s.store.getInvoiceById(inv.id).total, 3000);
});

test('undoing publish puts the deliverable back and forgets when it was published', () => {
  const s = setup();
  s.store.updateCampaignDeliverable(s.a.id, { status: 'Published', publishedAt: new Date() });
  assert.ok(s.store.getCampaignDeliverableById(s.a.id).publishedAt);
  s.store.updateCampaignDeliverable(s.a.id, { status: 'Planned' });
  const back = s.store.getCampaignDeliverableById(s.a.id);
  assert.equal(back.status, 'Planned');
  assert.equal(back.publishedAt, undefined);
  // Other edits leave a published date alone.
  s.store.updateCampaignDeliverable(s.b.id, { status: 'Published', publishedAt: new Date('2026-12-01') });
  s.store.updateCampaignDeliverable(s.b.id, { title: 'Renamed' });
  assert.equal(new Date(s.store.getCampaignDeliverableById(s.b.id).publishedAt).toISOString().slice(0, 10), '2026-12-01');
});

test('API: discount is saved and cleared on the campaign; publish can be undone', async () => {
  const s = setup();
  s.store.createUser({ name: 'Manager', email: 'm@test.com', password: 'password', role: 'Manager', companyIds: [s.co.id], companyRoles: [{ companyId: s.co.id, role: 'Manager' }] });
  const app = createServer({ store: s.store, dbPath: s.dbPath, seedOnEmpty: false, allowSeedReset: false, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  app.unref();
  const auth = `Bearer ${(await request(app).post('/auth/login').send({ email: 'm@test.com', password: 'password' })).body.token}`;
  const set = await request(app).put(`/campaigns/${s.campaign.id}`).set('Authorization', auth).send({ clientDiscount: 160 });
  assert.equal(set.status, 200);
  assert.equal(set.body.clientDiscount, 160);
  const kept = await request(app).put(`/campaigns/${s.campaign.id}`).set('Authorization', auth).send({ name: 'Maro 2' });
  assert.equal(kept.body.clientDiscount, 160);
  const cleared = await request(app).put(`/campaigns/${s.campaign.id}`).set('Authorization', auth).send({ clientDiscount: null });
  assert.equal(cleared.body.clientDiscount, undefined);
  await request(app).put(`/campaign-deliverables/${s.a.id}`).set('Authorization', auth).send({ status: 'Published', publishedAt: new Date().toISOString() });
  const undone = await request(app).put(`/campaign-deliverables/${s.a.id}`).set('Authorization', auth).send({ status: 'Planned' });
  assert.equal(undone.status, 200);
  assert.equal(undone.body.status, 'Planned');
  assert.equal(undone.body.publishedAt, undefined);
  app.close();
});
