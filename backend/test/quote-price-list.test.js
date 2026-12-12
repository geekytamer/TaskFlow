const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/**
 * Owner 2026-12-12: some quotes have no total. Each product (diesel, bitumen…)
 * carries its price and the client chooses. Every priced line is optional; the
 * order or invoice takes the chosen lines with the quantity agreed.
 */
function setup() {
  const dbPath = path.join(makeTmpDir('taskflow-price-list-'), 'taskflow.db');
  const store = new DataStore({ dbPath, seedOnEmpty: true });
  const app = createServer({ store, dbPath, seedOnEmpty: false, allowSeedReset: false, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  app.unref();
  const token = `Bearer ${store.issueToken(store.listUsers().find((u) => u.email === 'admin@taskflow.com').id)}`;
  const send = (method, url, body) => request(app)[method](url).set('Authorization', token).send(body);
  return { store, send };
}
const PRICES = [
  { lineType: 'section', description: 'Fuels' },
  { description: 'Diesel', quantity: 1, unitPrice: 700, unit: 'MT', optional: true },
  { description: 'Bitumen 60/70', quantity: 1, unitPrice: 350, unit: 'MT', optional: true, discount: 10, discountType: 'amount' },
];
async function accepted(send, extra = {}) {
  const made = await send('post', '/companies/1/quotations', {
    clientId: 'client-1', issueDate: new Date().toISOString(), validUntil: new Date(Date.now() + 86400000).toISOString(), taxRate: 5, items: PRICES, ...extra,
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal((await send('patch', `/quotations/${made.body.id}/status`, { status: 'Accepted' })).status, 200);
  return made.body;
}

test('a price list quote is saved with no total', async () => {
  const { send } = setup();
  const quote = await accepted(send);
  assert.equal(quote.subtotal, 0);
  assert.equal(quote.totalAmount, 0);
  assert.equal(quote.items.length, 3);
});

test('the order takes the chosen product with the quantity agreed, at the quoted unit price', async () => {
  const { send } = setup();
  const quote = await accepted(send);
  const url = `/quotations/${quote.id}/sales-order`;
  assert.equal((await send('post', url, {})).status, 400, 'nothing chosen');
  assert.equal((await send('post', url, { includeOptional: [2], quantities: { 2: 0 } })).status, 400);
  assert.equal((await send('post', url, { includeOptional: [2], quantities: { 2: '500' } })).status, 400);
  const order = await send('post', url, { includeOptional: [2], quantities: { 2: 500 } });
  assert.equal(order.status, 201, JSON.stringify(order.body));
  assert.equal(order.body.items.length, 1);
  assert.equal(order.body.items[0].quantity, 500);
  assert.equal(order.body.items[0].lineTotal, 170000, '(350 - 10) x 500');
  assert.equal(order.body.totalAmount, 170000);
});

test('the invoice takes the chosen product with its VAT', async () => {
  const { send, store } = setup();
  const quote = await accepted(send);
  const invoice = await send('post', `/quotations/${quote.id}/invoice`, { includeOptional: [1], quantities: { 1: 10 } });
  assert.equal(invoice.status, 201, JSON.stringify(invoice.body));
  const saved = store.getInvoiceById(invoice.body.id);
  assert.equal(saved.lineItems.length, 1);
  assert.equal(saved.lineItems[0].quantity, 10);
  assert.equal(saved.total, 7350);
});

test('a normal quote keeps its quantities: only optional lines are chosen', async () => {
  const { send } = setup();
  const quote = await accepted(send, { items: [{ description: 'Base', quantity: 1, unitPrice: 100 }, { description: 'Extra', quantity: 1, unitPrice: 5, optional: true }] });
  const res = await send('post', `/quotations/${quote.id}/sales-order`, { includeOptional: [1], quantities: { 1: 900 } });
  assert.equal(res.status, 400);
  assert.equal((await send('post', `/quotations/${quote.id}/sales-order`, { includeOptional: [1] })).status, 201);
});

test('a quote in another currency is invoiced in it, never turned into a company-currency order', async () => {
  const { send, store } = setup();
  const quote = await accepted(send, { currency: 'EUR', exchangeRate: 1.1 });
  const order = await send('post', `/quotations/${quote.id}/sales-order`, { includeOptional: [1] });
  assert.equal(order.status, 400);
  assert.match(order.body.error || order.body.message || '', /EUR/);
  const invoice = await send('post', `/quotations/${quote.id}/invoice`, { includeOptional: [1], quantities: { 1: 2 } });
  assert.equal(invoice.status, 201, JSON.stringify(invoice.body));
  assert.equal(store.getInvoiceById(invoice.body.id).currency, 'EUR');
});
