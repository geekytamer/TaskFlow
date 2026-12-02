/**
 * Data behind the invoice filters: "payment details saved" on payables and
 * "sent to client" on receivables.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');

const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

const quiet = { info() {}, warn() {}, error() {} };

const build = () => {
  const dbPath = path.join(makeTmpDir('taskflow-invfilter-'), 'taskflow.db');
  const store = new DataStore({ dbPath, seedOnEmpty: false });
  const c = store.createCompany({ name: 'Peak', website: '', address: '' }).id;
  const mk = (name, role) => store.createUser({
    name, email: `${name.toLowerCase()}@filters.test`, role,
    companyIds: [c], companyRoles: [{ companyId: c, role }], password: 'x',
  });
  const u = { admin: mk('Admin', 'Admin'), emp: mk('Emp', 'Employee') };
  const app = createServer({ store, dbPath, seedOnEmpty: false, allowSeedReset: false, logger: quiet, portalCompanyId: c });
  const server = app.listen(0);
  server.unref();
  const agent = request.agent(server);
  const get = (user, url) => agent.get(url).set('Authorization', `Bearer ${store.issueToken(user.id)}`);
  return { store, c, u, get };
};

test('payee details: saved / none per bill; bills with no payee left out', async () => {
  const w = build();
  const client = w.store.createContact({ companyId: w.c, name: 'SBG', roles: ['Client'] });
  const campaign = w.store.createCrmCampaign({ companyId: w.c, contactId: client.id, name: 'Kia Q2', status: 'Active' });
  const maram = w.store.createContact({ companyId: w.c, name: 'maram', roles: ['Influencer'] });
  w.store.setContactPayoutAccounts(maram.id, [{ id: 'a1', method: 'Bank transfer', accountHolder: 'maram', bankName: 'Bank Muscat', iban: 'OM810180000001299123456', isDefault: true }]);
  const abed = w.store.createContact({ companyId: w.c, name: 'abed', roles: ['Influencer'] });
  w.store.createCampaignDeliverable({ companyId: w.c, campaignId: campaign.id, title: 'a', fulfillment: 'External', vendorContactId: maram.id, cost: 80 });
  w.store.createCampaignDeliverable({ companyId: w.c, campaignId: campaign.id, title: 'b', fulfillment: 'External', vendorContactId: abed.id, cost: 120 });
  const bills = w.store.generateCampaignVendorBills(w.c, campaign.id);
  const stray = w.store.createVendorBill({ companyId: w.c, vendorName: 'Nobody Known', issueDate: new Date(), dueDate: new Date(), amount: 5, status: 'Draft' });

  const res = await w.get(w.u.admin, `/companies/${w.c}/finance/vendor-bills/payee-details`);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.hidden, false);
  const byVendor = Object.fromEntries(bills.map((b) => [b.vendorName, res.body.bills[b.id]]));
  assert.equal(byVendor.maram, 'saved');
  assert.equal(byVendor.abed, 'none');
  assert.equal(res.body.bills[stray.id], undefined);

  const emp = await w.get(w.u.emp, `/companies/${w.c}/finance/vendor-bills/payee-details`);
  assert.equal(emp.status, 403);
});

test('sent to client: the latest email or WhatsApp send per invoice', async () => {
  const w = build();
  const client = w.store.createClient({ companyId: w.c, name: 'SBG', email: 'a@b.test', address: 'Muscat' });
  const mkInv = (n) => w.store.createInvoice({ companyId: w.c, clientId: client.id, issueDate: new Date(), dueDate: new Date(), lineItems: [{ itemType: 'Manual', description: n, quantity: 1, unitPrice: 10, amount: 10 }], status: 'Sent' });
  const emailed = mkInv('one');
  const whatsapped = mkInv('two');
  const never = mkInv('three');
  w.store.createActivityEvent({ companyId: w.c, entityType: 'invoice', entityId: emailed.id, action: 'emailed', summary: 'x' });
  w.store.createActivityEvent({ companyId: w.c, entityType: 'invoice', entityId: whatsapped.id, action: 'sent_whatsapp', summary: 'x' });
  w.store.createActivityEvent({ companyId: w.c, entityType: 'invoice', entityId: never.id, action: 'status_changed', summary: 'x' });

  const res = await w.get(w.u.admin, `/companies/${w.c}/invoices/sent`);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body[emailed.id].via, 'email');
  assert.equal(res.body[whatsapped.id].via, 'whatsapp');
  assert.equal(res.body[never.id], undefined);

  const emp = await w.get(w.u.emp, `/companies/${w.c}/invoices/sent`);
  assert.equal(emp.status, 403);
});
