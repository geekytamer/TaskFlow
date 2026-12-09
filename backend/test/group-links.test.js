const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { DataStore } = require('../dist/data/store');
const { matchKeys, sharedPart, SHARED_CONTACT_FIELDS } = require('../dist/groups/links');
const { makeTmpDir } = require('./helpers/tmp');

/** Wave 3: the same client, supplier, service or product in several group companies. */

const setup = () => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-links-'), 'taskflow.db'), seedOnEmpty: false });
  const group = store.createCompany({ name: 'Group' });
  const a = store.createCompany({ name: 'Alpha' });
  const b = store.createCompany({ name: 'Beta' });
  const outside = store.createCompany({ name: 'Outside' });
  store.setCompanyParent(a.id, group.id, null);
  store.setCompanyParent(b.id, group.id, null);
  const client = store.createClient({ companyId: a.id, name: 'Harbour Traders', email: 'buy@harbour.test', address: 'Street 1', vatNumber: 'OM1100223344', phone: '+968 9123 4567', creditLimit: 500 });
  const contactOf = (clientId) => store.listContacts(a.id, 'Client').find((c) => c.clientId === clientId);
  const service = store.createInventoryItem({ companyId: a.id, name: 'Design hour', category: 'Services', unit: 'hour', tracksInventory: false, salePrice: 25, unitCost: 10 });
  return { store, group, a, b, outside, client, contactOf, service };
};

test('copying a client into a sister makes a public client there with the shared fields only, once', () => {
  const { store, a, b, client, contactOf } = setup();
  const source = contactOf(client.id);
  const copy = store.copyContactTo(source.id, b.id);
  assert.equal(copy.companyId, b.id);
  assert.equal(copy.name, 'Harbour Traders');
  assert.equal(copy.taxNumber, 'OM1100223344');
  assert.ok(copy.roles.includes('Client'));
  assert.equal(copy.visibility, 'Public');
  assert.equal(copy.ownerUserId, undefined);
  assert.ok(copy.clientId, 'has a clients row');
  const bClient = store.getClientById(copy.clientId);
  assert.equal(bClient.companyId, b.id);
  assert.equal(bClient.creditLimit, undefined, 'credit limit never travels');
  assert.ok(copy.groupLinkId);
  assert.equal(store.getContactById(source.id).groupLinkId, copy.groupLinkId);
  assert.equal(store.copyContactTo(source.id, b.id).id, copy.id, 'second call returns the same copy');
  assert.equal(store.listContacts(b.id).length, 1);
  assert.deepEqual(store.linkedCopies('contact', source.id), [{ id: copy.id, companyId: b.id }]);
  assert.equal(store.listContacts(a.id).length, 1, 'source company unchanged');
});

test('copying a service copies its selling terms but no stock or cost', () => {
  const { store, b, service } = setup();
  const copy = store.copyItemTo(service.id, b.id);
  assert.equal(copy.companyId, b.id);
  assert.equal(copy.name, 'Design hour');
  assert.equal(copy.category, 'Services');
  assert.equal(copy.unit, 'hour');
  assert.equal(copy.salePrice, 25);
  assert.equal(copy.onHand, 0);
  assert.equal(copy.unitCost, 0);
  assert.equal(copy.tracksInventory, false);
  assert.equal(store.getInventoryItemById(service.id).groupLinkId, copy.groupLinkId);
  assert.equal(store.copyItemTo(service.id, b.id).id, copy.id);
});

test('private contacts, partner records and archived items are never copied or linked', () => {
  const { store, a, b, service } = setup();
  const secret = store.createContact({ companyId: a.id, name: 'Quiet Lead', visibility: 'Private', roles: ['Lead'] });
  assert.throws(() => store.copyContactTo(secret.id, b.id), (e) => e.status === 400);
  const partner = store.ensureIntercompanyPartner(a.id, b.id, 'client');
  const partnerContact = store.listContacts(a.id, 'Client').find((c) => c.clientId === partner.id);
  assert.throws(() => store.copyContactTo(partnerContact.id, b.id), (e) => e.status === 400);
  const other = store.createContact({ companyId: b.id, name: 'Quiet Lead', roles: ['Client'] });
  assert.throws(() => store.linkRecords('contact', [secret.id, other.id]), (e) => e.status === 400);
  store.db.prepare('UPDATE inventory_items SET archivedAt = ? WHERE id = ?').run(new Date().toISOString(), service.id);
  assert.throws(() => store.copyItemTo(service.id, b.id), (e) => e.status === 400);
  assert.equal(store.listInventoryItems(b.id, 'include').length, 0);
});

test('linking refuses one company twice, a company outside the tree, and the umbrella; it reuses an existing link', () => {
  const { store, group, a, b, outside, client, contactOf } = setup();
  const source = contactOf(client.id);
  const sameCompany = store.createContact({ companyId: a.id, name: 'Harbour Traders LLC', roles: ['Client'] });
  assert.throws(() => store.linkRecords('contact', [source.id, sameCompany.id]), (e) => e.status === 400 && /one company/.test(e.message));
  const far = store.createContact({ companyId: outside.id, name: 'Harbour Traders', roles: ['Client'] });
  assert.throws(() => store.linkRecords('contact', [source.id, far.id]), (e) => e.status === 400);
  const copy = store.copyContactTo(source.id, b.id);
  const c = store.createCompany({ name: 'Gamma' });
  store.setCompanyParent(c.id, group.id, null);
  const third = store.createContact({ companyId: c.id, name: 'Harbour', roles: ['Client'] });
  const linkId = store.linkRecords('contact', [third.id, source.id]);
  assert.equal(linkId, copy.groupLinkId, 'reuses the existing link');
  assert.equal(store.getContactById(third.id).groupLinkId, linkId);

  // A group with no register owns one contact book (phase 3): inside it there is nothing to copy or link.
  store.setCompanyUmbrella(group.id, true);
  const onUmbrella = store.createContact({ companyId: group.id, name: 'Harbour Traders', roles: ['Client'] });
  assert.throws(() => store.linkRecords('contact', [source.id, onUmbrella.id]), (e) => e.status === 400);
  assert.throws(() => store.copyContactTo(source.id, group.id), (e) => e.status === 400);
  assert.throws(() => store.copyContactTo(source.id, b.id), (e) => e.status === 400 && /contact book/.test(e.message));
});

test('a copy whose company left the group is no longer a linked copy', () => {
  const { store, b, client, contactOf } = setup();
  const source = contactOf(client.id);
  const copy = store.copyContactTo(source.id, b.id);
  store.setCompanyParent(b.id, null, null);
  assert.deepEqual(store.linkedCopies('contact', source.id), []);
  assert.equal(store.getContactById(copy.id).groupLinkId, copy.groupLinkId, 'the link id itself stays');
});

test('unlinking clears one record; the others stay linked to each other', () => {
  const { store, group, b, service } = setup();
  const c = store.createCompany({ name: 'Gamma' });
  store.setCompanyParent(c.id, group.id, null);
  const inB = store.copyItemTo(service.id, b.id);
  const inC = store.copyItemTo(service.id, c.id);
  store.unlinkRecord('item', service.id);
  assert.equal(store.getInventoryItemById(service.id).groupLinkId, null);
  assert.deepEqual(store.linkedCopies('item', inB.id), [{ id: inC.id, companyId: c.id }]);
  assert.ok(store.getInventoryItemById(service.id), 'nothing deleted');
});

test('match keys: short tax numbers ignored, phones compared on the last 8 digits, both names kept', () => {
  assert.deepEqual(matchKeys({ taxNumber: 'OM1', phone: null, name: 'ab' }), []);
  assert.deepEqual(matchKeys({ phone: '+968 9123 4567' }), matchKeys({ phone: '91234567' }));
  const keys = matchKeys({ name: 'Harbour Traders', nameAr: 'تجار الميناء', taxNumber: 'om 11002233' });
  assert.ok(keys.includes('name:harbourtraders'));
  assert.ok(keys.includes('name:تجارالميناء'));
  assert.ok(keys.includes('tax:OM11002233'));
});

test('the shared part of an update leaves money and private fields behind', () => {
  assert.deepEqual(sharedPart(SHARED_CONTACT_FIELDS, { name: 'New', notes: 'x', creditLimit: 5, phone: undefined }), { name: 'New' });
});
