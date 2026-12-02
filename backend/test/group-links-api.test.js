const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/** Wave 3 routes: copy a record into a sister, link, unlink, suggestions; shared fields follow an edit. */

const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-links-api-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const group = store.createCompany({ name: 'Group' });
  const a = store.createCompany({ name: 'Alpha' });
  const b = store.createCompany({ name: 'Beta' });
  const outside = store.createCompany({ name: 'Outside' });
  for (const c of [a, b]) store.setCompanyParent(c.id, group.id, null);
  let n = 0;
  const user = (roles) => store.createUser({
    name: `User ${++n}`, email: `u${n}@links.test`, password: 'x', role: roles[0][1],
    companyIds: roles.map(([c]) => c.id), companyRoles: roles.map(([c, role]) => ({ companyId: c.id, role })),
  });
  const both = user([[a, 'Admin'], [b, 'Admin']]);
  const onlyA = user([[a, 'Admin']]);
  const as = (u) => {
    const auth = (r) => r.set('Authorization', `Bearer ${store.issueToken(u.id)}`);
    return {
      get: (url) => auth(request(server).get(url)),
      post: (url, body) => auth(request(server).post(url)).send(body ?? {}),
      put: (url, body) => auth(request(server).put(url)).send(body ?? {}),
      del: (url) => auth(request(server).delete(url)),
    };
  };
  const client = store.createClient({ companyId: a.id, name: 'Harbour Traders', email: 'buy@harbour.test', address: 'Street 1', vatNumber: 'OM1100223344', creditLimit: 500 });
  const contact = store.listContacts(a.id, 'Client').find((c) => c.clientId === client.id);
  const service = store.createInventoryItem({ companyId: a.id, name: 'Design hour', category: 'Services', unit: 'hour', tracksInventory: false, salePrice: 25 });
  return { store, server, group, a, b, outside, user, both, onlyA, as, client, contact, service };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`copying needs create in the target company (${engine})`, async () => {
    const { store, a, b, both, onlyA, as, contact, service } = setup(engine);
    const refused = await as(onlyA).post(`/contacts/${contact.id}/copy-to`, { companyId: b.id });
    assert.equal(refused.status, 403, JSON.stringify(refused.body));
    assert.equal(store.listContacts(b.id).length, 0);
    const made = await as(both).post(`/contacts/${contact.id}/copy-to`, { companyId: b.id });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal(made.body.companyId, b.id);
    assert.equal(made.body.groupLinkId, store.getContactById(contact.id).groupLinkId);
    const again = await as(both).post(`/contacts/${contact.id}/copy-to`, { companyId: b.id });
    assert.equal(again.body.id, made.body.id);

    assert.equal((await as(onlyA).post(`/inventory-items/${service.id}/copy-to`, { companyId: b.id })).status, 403);
    const item = await as(both).post(`/inventory-items/${service.id}/copy-to`, { companyId: b.id });
    assert.equal(item.status, 201, JSON.stringify(item.body));
    assert.equal(item.body.companyId, b.id);
    assert.equal(item.body.salePrice, 25);
    assert.equal(store.listContacts(a.id).length, 1);
  });

  test(`a private contact the caller can't see is not found; one they can see is refused (${engine})`, async () => {
    const { store, a, b, user, both, as } = setup(engine);
    const owner = user([[a, 'Employee']]);
    const secret = store.createContact({ companyId: a.id, name: 'Quiet Lead', visibility: 'Private', ownerUserId: owner.id, roles: ['Lead'] });
    const manager = user([[a, 'Accountant'], [b, 'Accountant']]);
    const res = await as(manager).post(`/contacts/${secret.id}/copy-to`, { companyId: b.id });
    assert.equal(res.status, 404, `${res.status} ${JSON.stringify(res.body)}`);
    assert.equal((await as(both).post(`/contacts/${secret.id}/copy-to`, { companyId: b.id })).status, 400);
    assert.equal(store.listContacts(b.id).length, 0);
  });

  test(`suggestions pair the same tax number across companies and name what can't be read (${engine})`, async () => {
    const { store, a, b, both, onlyA, as, contact } = setup(engine);
    store.createContact({ companyId: b.id, name: 'Harbour Trading Co', taxNumber: 'OM 1100223344', roles: ['Client'] });
    store.createContact({ companyId: b.id, name: 'Harbour Traders', visibility: 'Private', roles: ['Lead'] });
    const res = await as(both).get(`/companies/${a.id}/group-links/suggestions?kind=contact`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.suggestions.length, 1, JSON.stringify(res.body));
    const ids = res.body.suggestions[0].records.map((r) => r.id);
    assert.ok(ids.includes(contact.id));
    assert.equal(ids.length, 2, 'the private one is left out');
    assert.ok(res.body.suggestions[0].records.every((r) => r.companyName));

    const narrow = await as(onlyA).get(`/companies/${a.id}/group-links/suggestions?kind=contact`);
    assert.equal(narrow.status, 200);
    assert.deepEqual(narrow.body.suggestions, []);
    assert.ok(narrow.body.missing.includes('Beta'), JSON.stringify(narrow.body));
  });

  test(`linking across trees is refused; unlinking deletes nothing (${engine})`, async () => {
    const { store, a, b, outside, user, both, as, contact } = setup(engine);
    const far = store.createContact({ companyId: outside.id, name: 'Harbour Traders', roles: ['Client'] });
    const wide = user([[a, 'Admin'], [b, 'Admin'], [outside, 'Admin']]);
    const refused = await as(wide).post('/group-links', { kind: 'contact', ids: [contact.id, far.id] });
    assert.equal(refused.status, 400, JSON.stringify(refused.body));
    const inB = store.createContact({ companyId: b.id, name: 'Harbour', roles: ['Client'] });
    const linked = await as(both).post('/group-links', { kind: 'contact', ids: [contact.id, inB.id] });
    assert.equal(linked.status, 200, JSON.stringify(linked.body));
    assert.ok(linked.body.groupLinkId);
    const onlyB = user([[b, 'Admin']]);
    assert.equal((await as(onlyB).post('/group-links', { kind: 'contact', ids: [contact.id, inB.id] })).status, 403);
    const before = store.listContacts(a.id).length + store.listContacts(b.id).length;
    assert.equal((await as(onlyB).del(`/group-links/contact/${contact.id}`)).status, 403);
    const res = await as(both).del(`/group-links/contact/${contact.id}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(store.getContactById(contact.id).groupLinkId, null);
    assert.equal(store.listContacts(a.id).length + store.listContacts(b.id).length, before);
  });
}

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`shared fields follow an edit to the copies the editor may edit; money and notes stay (${engine})`, async () => {
    const { store, b, both, onlyA, as, client, contact, service } = setup(engine);
    const copy = store.copyContactTo(contact.id, b.id);
    const renamed = await as(both).put(`/clients/${client.id}`, { name: 'Harbour Traders Group', creditLimit: 900, notes: 'Pays late' });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
    assert.deepEqual(renamed.body.linkedSkipped, []);
    const bCopy = store.getContactById(copy.id);
    assert.equal(bCopy.name, 'Harbour Traders Group');
    assert.equal(bCopy.notes, undefined, 'notes stay home');
    assert.equal(store.getClientById(bCopy.clientId).creditLimit, undefined, 'credit stays home');
    assert.equal(store.getClientById(bCopy.clientId).name, 'Harbour Traders Group');

    const narrow = await as(onlyA).put(`/contacts/${contact.id}`, { name: 'Harbour Two', phone: '+968 2400 0000' });
    assert.equal(narrow.status, 200, JSON.stringify(narrow.body));
    assert.deepEqual(narrow.body.linkedSkipped, [{ companyId: b.id, companyName: 'Beta' }]);
    assert.equal(store.getContactById(copy.id).name, 'Harbour Traders Group');

    const bService = store.copyItemTo(service.id, b.id);
    const priced = await as(both).put(`/services/${service.id}`, { name: 'Design hour (senior)', salePrice: 40 });
    assert.equal(priced.status, 200, JSON.stringify(priced.body));
    assert.equal(store.getInventoryItemById(bService.id).name, 'Design hour (senior)');
    assert.equal(store.getInventoryItemById(bService.id).salePrice, 25, 'each company keeps its price');

    // A copy whose company left the group is not touched.
    store.setCompanyParent(b.id, null, null);
    await as(both).put(`/contacts/${contact.id}`, { name: 'Harbour Three' });
    assert.equal(store.getContactById(copy.id).name, 'Harbour Traders Group');
  });

  test(`a linked contact made private leaves its link (${engine})`, async () => {
    const { store, b, contact } = setup(engine);
    const copy = store.copyContactTo(contact.id, b.id);
    store.updateContact(contact.id, { visibility: 'Private' });
    assert.equal(store.getContactById(contact.id).groupLinkId, null);
    assert.ok(store.getContactById(copy.id).groupLinkId);
  });
}
