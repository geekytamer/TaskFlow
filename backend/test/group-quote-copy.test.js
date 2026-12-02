const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/** Wave 3: a quote of one group company copied to another uses only that company's records. */

const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-quote-copy-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const group = store.createCompany({ name: 'Group' });
  const a = store.createCompany({ name: 'Alpha' });
  const b = store.createCompany({ name: 'Beta' });
  const outside = store.createCompany({ name: 'Outside' });
  for (const c of [a, b]) store.setCompanyParent(c.id, group.id, null);
  let n = 0;
  const user = (roles) => store.createUser({
    name: `User ${++n}`, email: `q${n}@copy.test`, password: 'x', role: roles[0][1],
    companyIds: roles.map(([c]) => c.id), companyRoles: roles.map(([c, role]) => ({ companyId: c.id, role })),
  });
  const as = (u) => ({ post: (url, body) => request(server).post(url).set('Authorization', `Bearer ${store.issueToken(u.id)}`).send(body ?? {}) });
  const client = store.createClient({ companyId: a.id, name: 'Harbour Traders', email: 'buy@harbour.test', address: 'Street 1', vatNumber: 'OM1100223344', creditLimit: 500 });
  const service = store.createInventoryItem({ companyId: a.id, name: 'Design hour', category: 'Services', unit: 'hour', tracksInventory: false, salePrice: 25 });
  const product = store.createInventoryItem({ companyId: a.id, name: 'Printed banner', category: 'Print', unit: 'pcs', tracksInventory: true, salePrice: 12, unitCost: 4, onHand: 30 });
  const quote = store.createQuotation({
    companyId: a.id, clientId: client.id, issueDate: new Date(), validUntil: new Date(Date.now() + 10 * 864e5), taxRate: 5,
    items: [
      { lineType: 'section', description: 'Design', quantity: 0, unitPrice: 0, lineTotal: 0 },
      { inventoryItemId: service.id, sku: service.sku, description: 'Design hour', quantity: 4, unitPrice: 25, lineTotal: 100, unit: 'hour', details: 'Two rounds' },
      { inventoryItemId: product.id, sku: product.sku, description: 'Printed banner', quantity: 10, unitPrice: 12, lineTotal: 120, optional: true },
      { description: 'Delivery', quantity: 1, unitPrice: 10, lineTotal: 10 },
    ],
  });
  const count = (companyId) => ({
    quotes: store.listQuotations(companyId).length, contacts: store.listContacts(companyId).length, items: store.listInventoryItems(companyId).length,
  });
  return { store, a, b, outside, user, as, client, service, product, quote, count };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`a quote copied to a sister is a draft there with the sister's client and items (${engine})`, async () => {
    const { store, a, b, user, as, quote, count } = setup(engine);
    const admin = user([[a, 'Admin'], [b, 'Admin']]);
    const res = await as(admin).post(`/quotations/${quote.id}/copy`, { companyId: b.id });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const copy = store.getQuotationById(res.body.id);
    assert.equal(copy.companyId, b.id);
    assert.equal(copy.status, 'Draft');
    assert.notEqual(copy.quoteNumber, '');
    assert.equal(copy.ownerUserId, admin.id);
    assert.equal(copy.templateId, undefined);
    const client = store.getClientById(copy.clientId);
    assert.equal(client.companyId, b.id, 'the client is the sister’s copy');
    assert.equal(client.name, 'Harbour Traders');
    for (const line of copy.items.filter((l) => l.inventoryItemId)) {
      assert.equal(store.getInventoryItemById(line.inventoryItemId).companyId, b.id);
    }
    assert.equal(copy.items.length, 4);
    assert.equal(copy.items[0].lineType, 'section');
    assert.equal(copy.items[1].details, 'Two rounds');
    assert.equal(copy.items[2].optional, true);
    assert.equal(copy.totalAmount, store.getQuotationById(quote.id).totalAmount);
    assert.equal(count(a.id).quotes, 1);
    // Proof: no document names a record of another company.
    for (const q of [...store.listQuotations(a.id), ...store.listQuotations(b.id)]) {
      assert.equal(store.getClientById(q.clientId).companyId, q.companyId);
      for (const l of q.items) if (l.inventoryItemId) assert.equal(store.getInventoryItemById(l.inventoryItemId).companyId, q.companyId);
    }
  });

  test(`a line whose item can't be added keeps its text and price (${engine})`, async () => {
    const { store, a, b, user, as, quote, product } = setup(engine);
    // An archived item is never copied: its line stays as text.
    const seller = user([[a, 'Admin'], [b, 'Admin']]);
    store.db.prepare('UPDATE inventory_items SET archivedAt = ? WHERE id = ?').run(new Date().toISOString(), product.id);
    const res = await as(seller).post(`/quotations/${quote.id}/copy`, { companyId: b.id });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const line = store.getQuotationById(res.body.id).items[2];
    assert.equal(line.inventoryItemId, undefined);
    assert.equal(line.sku, undefined);
    assert.equal(line.description, 'Printed banner');
    assert.equal(line.unitPrice, 12);
    assert.equal(res.body.linesKeptAsText, 1);
  });

  test(`copying outside the group is refused; the same company still copies (${engine})`, async () => {
    const { a, outside, user, as, quote, count } = setup(engine);
    const admin = user([[a, 'Admin'], [outside, 'Admin']]);
    const res = await as(admin).post(`/quotations/${quote.id}/copy`, { companyId: outside.id });
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.equal(count(outside.id).quotes, 0);
    const same = await as(admin).post(`/quotations/${quote.id}/copy`, {});
    assert.equal(same.status, 201);
    assert.equal(same.body.companyId, a.id);
  });
}

test('without permission to add the client in the sister, nothing is made there', () => {
  const { store, b, quote, count } = setup('legacy');
  const before = count(b.id);
  assert.throws(() => store.copyQuotationTo(quote.id, b.id, { mayCopyContact: false, mayCopyItem: () => true }), (e) => e.status === 403 && /Beta/.test(e.message));
  assert.deepEqual(count(b.id), before);
});

test('items the caller may not add stay as text; an existing linked client is used without create permission', () => {
  const { store, a, b, client, quote } = setup('legacy');
  const contact = store.listContacts(a.id, 'Client').find((c) => c.clientId === client.id);
  const bClient = store.copyContactTo(contact.id, b.id);
  const { quote: copy, linesKeptAsText } = store.copyQuotationTo(quote.id, b.id, { mayCopyContact: false, mayCopyItem: () => false });
  assert.equal(copy.clientId, bClient.clientId);
  assert.equal(linesKeptAsText, 2);
  assert.ok(copy.items.every((l) => !l.inventoryItemId));
  assert.equal(store.listInventoryItems(b.id).length, 0);
});
