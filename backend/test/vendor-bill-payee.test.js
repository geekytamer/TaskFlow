/**
 * Paying a vendor bill: the payment window shows where to send the money —
 * the payee contact's payment details (payout_details), found from the bill.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');

const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

const quiet = { info() {}, warn() {}, error() {} };
const IBAN = 'OM810180000001299123456';

const build = () => {
  const dbPath = path.join(makeTmpDir('taskflow-payee-'), 'taskflow.db');
  const store = new DataStore({ dbPath, seedOnEmpty: false });
  const c = store.createCompany({ name: 'Peak', website: '', address: '' }).id;
  const mk = (name, role) => store.createUser({
    name, email: `${name.toLowerCase()}@payee.test`, role,
    companyIds: [c], companyRoles: [{ companyId: c, role }], password: 'x',
  });
  const u = { admin: mk('Admin', 'Admin'), accountant: mk('Accountant', 'Accountant'), emp: mk('Emp', 'Employee') };
  const app = createServer({ store, dbPath, seedOnEmpty: false, allowSeedReset: false, logger: quiet, portalCompanyId: c });
  const server = app.listen(0);
  server.unref();
  const agent = request.agent(server);
  const get = (user, url) => agent.get(url).set('Authorization', `Bearer ${store.issueToken(user.id)}`);
  const client = store.createContact({ companyId: c, name: 'SBG', roles: ['Client'] });
  const campaign = store.createCrmCampaign({ companyId: c, contactId: client.id, name: 'Kia Q2', status: 'Active' });
  const withBank = (name) => {
    const contact = store.createContact({ companyId: c, name, roles: ['Influencer'] });
    return store.setContactPayoutAccounts(contact.id, [{ id: 'a1', method: 'Bank transfer', accountHolder: name, bankName: 'Bank Muscat', iban: IBAN, isDefault: true }]);
  };
  return { store, c, u, get, campaign, withBank };
};

test('payee: a bill made from a campaign deliverable shows the influencer\'s bank details', async () => {
  const w = build();
  const maram = w.withBank('maram altoobi');
  w.store.createCampaignDeliverable({ companyId: w.c, campaignId: w.campaign.id, title: 'reel', fulfillment: 'External', vendorContactId: maram.id, cost: 80 });
  const [bill] = w.store.generateCampaignVendorBills(w.c, w.campaign.id);

  const res = await w.get(w.u.accountant, `/vendor-bills/${bill.id}/payee`);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.contact.id, maram.id);
  assert.equal(res.body.contact.name, 'maram altoobi');
  assert.equal(res.body.contact.payoutAccounts[0].iban, IBAN);
});

test('payee: an older bill with no supplier link is found through its deliverable', async () => {
  const w = build();
  const zeinab = w.withBank('Zeinab Edris');
  const d = w.store.createCampaignDeliverable({ companyId: w.c, campaignId: w.campaign.id, title: 'reel', fulfillment: 'External', vendorContactId: zeinab.id, cost: 130 });
  const bill = w.store.createVendorBill({ companyId: w.c, vendorName: 'Zeinab', campaignId: w.campaign.id, issueDate: new Date(), dueDate: new Date(), amount: 130, status: 'Draft' });
  w.store.updateCampaignDeliverable(d.id, { vendorBillId: bill.id });

  const res = await w.get(w.u.admin, `/vendor-bills/${bill.id}/payee`);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.contact.id, zeinab.id);
});

test('payee: a manual bill is matched by the vendor name when exactly one contact has it', async () => {
  const w = build();
  const news = w.withBank('NEWS OMAN');
  const bill = w.store.createVendorBill({ companyId: w.c, vendorName: 'news oman', issueDate: new Date(), dueDate: new Date(), amount: 180, status: 'Draft' });
  const res = await w.get(w.u.admin, `/vendor-bills/${bill.id}/payee`);
  assert.equal(res.body.contact.id, news.id);

  // Two contacts with that name: no guess.
  w.store.createContact({ companyId: w.c, name: 'NEWS OMAN', roles: ['Supplier'] });
  const again = await w.get(w.u.admin, `/vendor-bills/${bill.id}/payee`);
  assert.equal(again.status, 200);
  assert.equal(again.body.contact, null);
});

test('payee: a payee with nothing saved gets an empty list, not a hidden field', async () => {
  const w = build();
  const abed = w.store.createContact({ companyId: w.c, name: 'abed abid', roles: ['Influencer'] });
  w.store.createCampaignDeliverable({ companyId: w.c, campaignId: w.campaign.id, title: 'reel', fulfillment: 'External', vendorContactId: abed.id, cost: 120 });
  const [bill] = w.store.generateCampaignVendorBills(w.c, w.campaign.id);
  const res = await w.get(w.u.admin, `/vendor-bills/${bill.id}/payee`);
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(res.body.contact.payoutAccounts, []);
});

test('payee: people who cannot pay bills cannot read it', async () => {
  const w = build();
  const maram = w.withBank('maram altoobi');
  w.store.createCampaignDeliverable({ companyId: w.c, campaignId: w.campaign.id, title: 'reel', fulfillment: 'External', vendorContactId: maram.id, cost: 80 });
  const [bill] = w.store.generateCampaignVendorBills(w.c, w.campaign.id);
  const res = await w.get(w.u.emp, `/vendor-bills/${bill.id}/payee`);
  assert.equal(res.status, 403, res.text);
});
