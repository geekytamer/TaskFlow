const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

const setup = (status = 'Proposal') => {
  const dbPath = path.join(makeTmpDir('taskflow-campaign-outcome-'), 'taskflow.db');
  const store = new DataStore({ dbPath, seedOnEmpty: false });
  const co = store.createCompany({ name: 'Agency', website: '', address: '' });
  const client = store.createContact({ companyId: co.id, name: 'Client' });
  const khalifa = store.createContact({ companyId: co.id, name: 'Khalifa' });
  const campaign = store.createCrmCampaign({ companyId: co.id, name: 'Ford Nizwa', contactId: client.id, status });
  const d = store.createCampaignDeliverable({
    companyId: co.id, campaignId: campaign.id, title: 'Reel', platform: 'Instagram', price: 1000, cost: 600,
    fulfillment: 'External', vendorContactId: khalifa.id,
  });
  return { store, co, client, campaign, d };
};
const health = (store, id) => store.campaignHealth([store.getCrmCampaignById(id)])[0];

test('an open offer is not nagged to bill: no invoice or vendor bill alerts yet', () => {
  const s = setup();
  const h = health(s.store, s.campaign.id);
  assert.equal(h.revenue, 1000);
  assert.deepEqual(h.issues, []);
  s.store.updateCrmCampaign(s.campaign.id, { status: 'Planned' });
  assert.ok(health(s.store, s.campaign.id).issues.includes('noInvoice'));
});

test('won moves the offer to planned and records when', () => {
  const s = setup();
  const won = s.store.setCampaignOutcome(s.campaign.id, 'won');
  assert.equal(won.status, 'Planned');
  assert.ok(won.wonAt instanceof Date);
  // A campaign already running is left alone.
  s.store.updateCrmCampaign(s.campaign.id, { status: 'Active' });
  assert.equal(s.store.setCampaignOutcome(s.campaign.id, 'won').status, 'Active');
});

test('not won keeps the reason, earns nothing, and blocks billing until reopened', () => {
  const s = setup();
  const lost = s.store.setCampaignOutcome(s.campaign.id, 'lost', '  went with another agency ');
  assert.equal(lost.status, 'Lost');
  assert.equal(lost.lostReason, 'went with another agency');
  assert.ok(lost.lostAt instanceof Date);
  const h = health(s.store, s.campaign.id);
  assert.deepEqual([h.revenue, h.cost, h.profit, h.issues], [0, 0, 0, []]);
  assert.throws(() => s.store.generateCampaignInvoice(s.co.id, s.campaign.id), /not won/);
  assert.throws(() => s.store.generateCampaignVendorBills(s.co.id, s.campaign.id), /not won/);
  const back = s.store.setCampaignOutcome(s.campaign.id, 'reopen');
  assert.equal(back.status, 'Proposal');
  assert.equal(back.lostReason, undefined);
  assert.equal(back.lostAt, undefined);
});

test('a campaign with a live invoice or vendor bill cannot be marked not won', () => {
  const s = setup('Planned');
  const inv = s.store.generateCampaignInvoice(s.co.id, s.campaign.id);
  assert.throws(() => s.store.setCampaignOutcome(s.campaign.id, 'lost'), /invoice/);
  assert.throws(() => s.store.updateCrmCampaign(s.campaign.id, { status: 'Lost' }), /invoice/);
  assert.equal(s.store.getCrmCampaignById(s.campaign.id).status, 'Planned');
  s.store.deleteInvoice(inv.id);
  s.store.generateCampaignVendorBills(s.co.id, s.campaign.id);
  assert.throws(() => s.store.setCampaignOutcome(s.campaign.id, 'lost'), /vendor bills/);
});

test('invoicing an open offer marks it won', () => {
  const s = setup();
  s.store.generateCampaignInvoice(s.co.id, s.campaign.id);
  const c = s.store.getCrmCampaignById(s.campaign.id);
  assert.equal(c.status, 'Planned');
  assert.ok(c.wonAt instanceof Date);
});
