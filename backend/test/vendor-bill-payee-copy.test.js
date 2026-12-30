/**
 * The bill a person is sent after being paid: its PDF is the payee's copy,
 * which says what the work was and leaves our own notes at home.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');

const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { setDocumentPdfRenderer } = require('../dist/pdf/document-pdf');
const { makeTmpDir } = require('./helpers/tmp');

const quiet = { info() {}, warn() {}, error() {} };

const build = () => {
  const dbPath = path.join(makeTmpDir('taskflow-payee-copy-'), 'taskflow.db');
  const store = new DataStore({ dbPath, seedOnEmpty: false });
  const c = store.createCompany({ name: 'Peak', website: '', address: '' }).id;
  const mk = (name, role) => store.createUser({ name, email: `${name}@copy.test`, role, companyIds: [c], companyRoles: [{ companyId: c, role }], password: 'x' });
  const admin = mk('admin', 'Admin');
  const emp = mk('emp', 'Employee');
  const server = createServer({ store, dbPath, seedOnEmpty: false, allowSeedReset: false, logger: quiet }).listen(0);
  server.unref();
  const get = (user, url) => request(server).get(url).set('Authorization', `Bearer ${store.issueToken(user.id)}`);
  const client = store.createContact({ companyId: c, name: 'SBG', roles: ['Client'] });
  const campaign = store.createCrmCampaign({ companyId: c, contactId: client.id, name: 'Kia Q2', status: 'Active' });
  const payee = store.createContact({ companyId: c, name: 'Maram', phone: '+968 9123 4567', roles: ['Influencer'] });
  store.createCampaignDeliverable({ companyId: c, campaignId: campaign.id, title: 'One reel', fulfillment: 'External', vendorContactId: payee.id, cost: 80 });
  const [bill] = store.generateCampaignVendorBills(c, campaign.id);
  store.db.prepare('UPDATE vendor_bills SET notes = ? WHERE id = ?').run('SECRET margin note', bill.id);
  // The fake browser opens the page's data the way the real one does.
  const seen = [];
  setDocumentPdfRenderer(async ({ url }) => {
    const u = new URL(url);
    const ticket = u.searchParams.get('t');
    const data = await request(server).get(`/public/vendor-bills/${bill.id}?t=${ticket}`);
    const again = await request(server).get(`/public/vendor-bills/${bill.id}?t=${ticket}`);
    seen.push({ url, data, again });
    return Buffer.from('%PDF-1.4 fake');
  });
  return { store, admin, emp, get, bill, seen };
};
test.afterEach(() => setDocumentPdfRenderer(null));

test('the payee copy says the work and carries none of our notes', async () => {
  const w = build();
  const res = await w.get(w.admin, `/vendor-bills/${w.bill.id}/pdf?lang=ar&copy=payee`);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.headers['content-type'], 'application/pdf');
  const [{ url, data, again }] = w.seen;
  assert.match(url, /&lang=ar$/);
  assert.equal(data.status, 200);
  assert.doesNotMatch(JSON.stringify(data.body), /SECRET/);
  assert.match(data.body.bill.notes, /One reel/);
  assert.deepEqual(data.body.payments, []);
  assert.equal(again.status, 403, 'the print link works once');
});

test('our own download keeps the notes', async () => {
  const w = build();
  assert.equal((await w.get(w.admin, `/vendor-bills/${w.bill.id}/pdf`)).status, 200);
  assert.equal(w.seen[0].data.body.bill.notes, 'SECRET margin note');
});

test('a person without the right to bills gets no copy', async () => {
  const w = build();
  assert.equal((await w.get(w.emp, `/vendor-bills/${w.bill.id}/pdf?copy=payee`)).status, 403);
  assert.equal(w.seen.length, 0);
});

test('the payee comes with their phone, for opening the chat', async () => {
  const w = build();
  const res = await w.get(w.admin, `/vendor-bills/${w.bill.id}/payee`);
  assert.equal(res.body.contact.phone, '+968 9123 4567');
});
