const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');

const { checkPaper, isoDate, money, nameKey } = require('../dist/finance/paper-checks');
const { paperType, readPaper } = require('../dist/finance/read-paper');
const { claudeAsk, claudeChat } = require('../dist/assistant/claude');
const { ModelUnavailableError } = require('../dist/assistant/model');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

const RAW = {
  kind: 'bill', supplierName: 'Al Noor Trading LLC', supplierVat: 'OM1100012345', buyerName: 'Peak', buyerVat: '', invoiceNumber: 'INV-77',
  issueDate: '2026-12-01', dueDate: '2026-12-31', currency: 'OMR', beforeVat: '100.000', vatRate: '5', vatAmount: '5.000', discount: '', total: '105.000',
  paymentMethod: '', lines: [{ description: 'Paper', quantity: '2', total: '60.000' }, { description: 'Ink', quantity: '1', total: '40.000' }], unclear: [],
};
const CTX = { today: '2026-12-13', currency: 'OMR', companyId: 'c1', companies: [{ id: 'c1', name: 'Peak' }, { id: 'c2', name: 'Smart Hammer', legalName: 'المطرقة الذكية ش.م.م', taxNumber: 'OM1100099999' }], suppliers: [], records: [] };
const check = (raw = {}, ctx = {}) => checkPaper({ ...RAW, ...raw }, { ...CTX, ...ctx });
const codes = (p) => p.warnings.map((w) => w.code);

test('paper: a clean bill gives its values and no warning', () => {
  const p = check();
  assert.deepEqual(codes(p), []);
  assert.deepEqual([p.amount, p.vatRate, p.vatAmount, p.issueDate, p.dueDate, p.invoiceNumber, p.lines], [105, 5, 5, '2026-12-01', '2026-12-31', 'INV-77', ['Paper × 2: 60', 'Ink: 40']]);
});

test('paper: numbers and dates are taken only when they are sound', () => {
  assert.equal(money('1,235.500'), 1235.5);
  assert.equal(money('١٢٫٣٤٥'), 12.345);
  for (const bad of ['', '-5', '1e9', 'OMR 5', '12.5.1', '99999999999', 5, null]) assert.equal(money(bad), undefined, String(bad));
  assert.equal(isoDate('2026-02-28'), '2026-02-28');
  for (const bad of ['2026-02-30', '28/02/2026', '0026-01-01', '', null]) assert.equal(isoDate(bad), undefined, String(bad));
});

test('paper: sums that do not add up are said, and a total nothing confirms', () => {
  assert.ok(codes(check({ total: '150.000' })).includes('sum_mismatch'));
  assert.ok(codes(check({ lines: [{ description: 'Paper', quantity: '', total: '60.000' }] })).includes('lines_mismatch'));
  assert.deepEqual(codes(check({ beforeVat: '', vatAmount: '', vatRate: '', lines: [] })), ['not_double_checked']);
  assert.deepEqual(codes(check({ beforeVat: '', vatAmount: '', vatRate: '', supplierVat: '', total: '100.000' })), [], 'the lines confirm it');
  assert.deepEqual(codes(check({ beforeVat: '90.000', discount: '10.000', vatAmount: '4.500', total: '94.500' })), [], 'lines before a discount');
  assert.equal(check({ total: '0' }).amount, undefined);
});

test('paper: VAT follows what the paper charged', () => {
  assert.equal(check({ vatRate: '' }).vatRate, 5);
  const mixed = check({ beforeVat: '100.000', vatAmount: '3.000', total: '103.000' });
  assert.equal(mixed.vatRate, 3);
  assert.ok(codes(mixed).includes('mixed_vat'));
  assert.equal(check({ vatRate: '', vatAmount: '', beforeVat: '', supplierVat: '', total: '100.000' }).vatRate, 0, 'no VAT on the paper: none is claimed');
});

test('paper: another currency never lands in the amount', () => {
  const p = check({ currency: 'AED' });
  assert.equal(p.amount, undefined);
  assert.equal(p.vatAmount, undefined);
  assert.equal(p.foreignAmount, 105);
  assert.equal(p.warnings.find((w) => w.code === 'foreign_currency').name, 'AED');
});

test('paper: dates in the future, long ago or in a closed period', () => {
  assert.deepEqual(codes(check({ issueDate: '2026-12-14', dueDate: '' })), ['date_future']);
  assert.deepEqual(codes(check({ issueDate: '2025-12-01' })), ['date_old']);
  assert.deepEqual(codes(check({}, { lockedThrough: '2026-12-01' })), ['date_locked']);
  assert.equal(check({ dueDate: '2026-11-01' }).dueDate, undefined);
});

test('paper: the supplier is chosen only when it is certain', () => {
  const a = { id: 'a', name: 'AL-NOOR TRADING' };
  assert.equal(nameKey('شركة النور للتجارة ش.م.م'), nameKey('النور'));
  assert.equal(check({}, { suppliers: [a] }).supplierId, 'a');
  assert.equal(check({ supplierName: 'Something else' }, { suppliers: [a, { id: 'b', name: 'Noor', taxNumber: 'om 1100012345' }] }).supplierId, 'b', 'the VAT number wins');
  const two = check({}, { suppliers: [a, { id: 'b', name: 'Al Noor LLC' }] });
  assert.equal(two.supplierId, undefined);
  assert.equal(two.supplierChoices.length, 2);
  const near = check({ supplierName: 'Noor Modern Printing' }, { suppliers: [{ id: 'c', name: 'Modern Printing House' }, { id: 'd', name: 'Gulf Cars' }] });
  assert.equal(near.supplierId, undefined);
  assert.deepEqual(near.supplierChoices, [{ id: 'c', name: 'Modern Printing House' }]);
});

test('paper: a bill for another company of the group, by name or VAT number', () => {
  for (const raw of [{ buyerName: 'Smart Hammer LLC' }, { buyerName: 'المطرقه الذكيه' }, { buyerName: '', buyerVat: 'OM1100099999' }]) {
    assert.equal(check(raw).warnings.find((w) => w.code === 'other_company')?.name, 'Smart Hammer', JSON.stringify(raw));
  }
  assert.deepEqual(codes(check({ buyerName: 'Someone unknown' })), []);
});

test('paper: already recorded, by number or by amount and date', () => {
  const rec = { type: 'vendor_bill', id: 'b1', label: 'VI-1', vendor: 'al noor', reference: 'inv 77', date: '2026-11-01', amount: 9 };
  assert.deepEqual(check({}, { records: [rec] }).warnings, [{ code: 'duplicate_reference', field: 'reference', id: 'b1', name: 'VI-1', recordType: 'vendor_bill' }]);
  assert.deepEqual(codes(check({}, { records: [{ ...rec, reference: undefined, amount: 105, date: '2026-12-03' }] })), ['possible_duplicate']);
  assert.deepEqual(codes(check({}, { records: [{ ...rec, reference: 'INV-78', amount: 105, date: '2026-12-01' }] })), [], 'a different number is a different bill');
  assert.deepEqual(codes(check({}, { records: [{ ...rec, vendor: 'Gulf Cars' }] })), []);
});

test('paper: not a bill fills nothing; unclear fields are marked; odd answers do no harm', () => {
  const other = check({ kind: 'other' });
  assert.equal(other.amount, undefined);
  assert.deepEqual(codes(other), ['not_a_paper']);
  assert.deepEqual(check({ unclear: ['total', 'beforeVat', 'constructor'] }).warnings, [{ code: 'unclear', field: 'amount' }]);
  assert.doesNotThrow(() => checkPaper({ kind: 'bill' }, CTX));
  assert.doesNotThrow(() => checkPaper({ ...RAW, lines: [null, 5], unclear: 'x', supplierName: 7 }, CTX));
  assert.equal(check({ supplierName: 'x'.repeat(5000) }).supplierName.length, 160);
});

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(50)]);
const pdf = (pages) => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count ${pages}/Kids[${Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ')}]>>endobj\n${Array.from({ length: pages }, (_, i) => `${i + 3} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 99 99]>>endobj\n`).join('')}trailer<</Root 1 0 R>>\n%%EOF`);

test('reading: the file type is checked by its bytes and long or broken PDFs are refused before any cost', async () => {
  assert.equal(paperType(Buffer.from('<html>')), undefined);
  let asked = 0;
  const ask = async (r) => { asked += 1; assert.equal(r.schema.additionalProperties, false); return JSON.stringify(RAW); };
  await assert.rejects(readPaper(ask, Buffer.from('MZ not a photo')), (e) => e.status === 415);
  await assert.rejects(readPaper(ask, pdf(6)), (e) => e.details.code === 'PAPER_TOO_LONG');
  await assert.rejects(readPaper(ask, Buffer.from('%PDF-1.4 broken')), (e) => e.status === 422);
  await assert.rejects(readPaper(ask, Buffer.concat([JPG, Buffer.alloc(10 * 1024 * 1024)])), (e) => e.status === 413);
  assert.equal(asked, 0);
  assert.equal((await readPaper(ask, pdf(2))).total, '105.000');
  assert.equal((await readPaper(ask, JPG)).total, '105.000');
  await assert.rejects(readPaper(async () => 'sorry', JPG), (e) => e.status === 502);
});

test('reading and the chat share one monthly limit, also while both run', async () => {
  const ledger = { nano: 0, assistantSpendNano: () => ledger.nano, addAssistantSpend: (_m, _u, n) => { ledger.nano += n; } };
  // Nothing listens here: calls hang or fail, but the limit is checked first.
  const config = { apiKey: 'k', limitUsd: 0.012, effort: 'medium', timeoutMs: 2000, baseUrl: 'http://127.0.0.1:9' };
  const running = claudeChat(config, ledger)([{ role: 'user', content: 'hi' }], []).catch((e) => e.message);
  await assert.rejects(claudeAsk(config, ledger)({ system: [], messages: [], maxTokens: 10 }, 8_000_000), /spending limit/);
  assert.match(await running, /not reachable/);
  await assert.rejects(claudeAsk(config, ledger)({ system: [], messages: [], maxTokens: 10 }, 8_000_000), /not reachable/, 'what was held is given back');
});

function setup(t, ask) {
  const dbPath = path.join(makeTmpDir('taskflow-paper-'), 'taskflow.db');
  const store = new DataStore({ dbPath, seedOnEmpty: true });
  const app = createServer({ store, dbPath, seedOnEmpty: false, allowSeedReset: false, logger: { info() {}, warn() {}, error() {} }, readPaper: ask ? { ask } : undefined });
  const admin = store.listUsers().find((u) => u.email === 'admin@taskflow.com');
  const employee = store.listUsers().find((u) => u.role === 'Employee');
  const companyId = store.listCompanies()[0].id;
  const post = (user, where, body = { contentBase64: `data:image/jpeg;base64,${JPG.toString('base64')}` }) => request(app).post(`/companies/${companyId}/${where}/read-paper`).set('authorization', `Bearer ${store.issueToken(user.id)}`).send(body);
  return { store, app, admin, employee, companyId, post };
}

test('route: the people who may record it may read it; nothing is saved', async (t) => {
  let asked = 0;
  const { store, admin, employee, companyId, post } = setup(t, async () => { asked += 1; return JSON.stringify({ ...RAW, currency: '' }); });
  const tables = store.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('tokens')").all().map((r) => r.name);
  const counts = () => tables.map((n) => store.db.prepare(`SELECT COUNT(*) n FROM "${n}"`).get().n).join();
  const before = counts();
  for (const where of ['finance/vendor-bills', 'expenses']) {
    const r = await post(admin, where);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.amount, 105);
    assert.equal((await post(employee, where)).status, 403);
  }
  assert.equal(asked, 2, 'a refused person costs nothing');
  assert.equal(counts(), before);

  store.saveAssistantSettings(companyId, { enabled: false }, admin.id);
  const off = await post(admin, 'expenses');
  assert.equal(off.status, 403);
  assert.equal(off.body.code, 'ASSISTANT_OFF');
  store.db.prepare("UPDATE assistant_settings SET settings = '{broken'").run();
  assert.equal((await post(admin, 'expenses')).status, 403, 'unreadable settings mean off');
  assert.equal(asked, 2);
});

test('route: a bill recorded before is found with its number', async (t) => {
  const { store, admin, companyId, post } = setup(t, async () => JSON.stringify(RAW));
  const bill = store.createVendorBill({ companyId, vendorName: 'AL NOOR TRADING', referenceInvoiceNumber: 'INV-77', issueDate: new Date('2026-12-01'), dueDate: new Date('2026-12-31'), amount: 105 });
  const { body } = await post(admin, 'finance/vendor-bills');
  assert.equal(body.warnings.find((w) => w.code === 'duplicate_reference')?.id, bill.id);
});

test('route: says so when Claude is out or not set up, and stops at 30 an hour', async (t) => {
  const down = setup(t, async () => { throw new ModelUnavailableError('limit'); });
  const r = await down.post(down.admin, 'expenses');
  assert.equal(r.status, 503);
  assert.equal(r.body.code, 'PAPER_UNAVAILABLE');
  const off = setup(t);
  assert.equal((await off.post(off.admin, 'expenses')).body.code, 'PAPER_OFF');
  for (let i = 0; i < 29; i += 1) await off.post(off.admin, i % 2 ? 'expenses' : 'finance/vendor-bills');
  assert.equal((await off.post(off.admin, 'expenses')).status, 429);
});

test('an expense keeps the three decimals of the rial, two of the dollar', (t) => {
  const { store, companyId } = setup(t);
  for (const [currency, kept, edited] of [['OMR', 1.235, 2.345], ['USD', 1.24, 2.35]]) {
    store.db.prepare('UPDATE company_finance_settings SET currencyCode = ? WHERE companyId = ?').run(currency, companyId);
    const e = store.createExpense({ companyId, category: 'Fuel', amount: 1.2351 });
    assert.equal(e.amount, kept, currency);
    const debit = () => store.db.prepare("SELECT SUM(l.debit) n FROM journal_lines l JOIN journal_entries j ON j.id = l.entryId WHERE j.sourceType = 'expense' AND j.sourceId = ?").get(e.id).n;
    assert.equal(debit(), kept);
    assert.equal(store.updateExpense(e.id, { amount: 2.3451 }).amount, edited);
    assert.equal(debit(), edited);
  }
});

test('an expense keeps its receipt, and the library lists it with the bills', async (t) => {
  const { store, app, admin, employee, companyId } = setup(t);
  const e = store.createExpense({ companyId, category: 'Fuel', vendor: 'Sohar Station', amount: 10.5 });
  const as = (user, req) => req.set('authorization', `Bearer ${store.issueToken(user.id)}`);
  const url = `/companies/${companyId}/records/expense/${e.id}/attachments`;
  const body = { fileName: 'receipt.jpg', mimeType: 'image/jpeg', contentBase64: JPG.toString('base64') };
  assert.equal((await as(employee, request(app).post(url)).send(body)).status, 403);
  const saved = await as(admin, request(app).post(url)).send(body);
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  assert.equal((await as(admin, request(app).get(url))).body.length, 1);
  const item = (await as(admin, request(app).get(`/companies/${companyId}/library`))).body.items.find((i) => i.id === saved.body.id);
  assert.equal(item?.sectionId, 'invoices');
});
