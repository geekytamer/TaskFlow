const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Database = require('better-sqlite3');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { BOOK_SHARED } = require('../dist/companies/book');
const { makeTmpDir } = require('./helpers/tmp');

let seq = 0;
const setup = (engine) => {
  const dbPath = path.join(makeTmpDir('taskflow-book-api-'), 'taskflow.db');
  const store = new DataStore({ dbPath, seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [group, gig, sh, peak] = ['Group', 'GIG', 'SH', 'Peak'].map((name) => store.createCompany({ name }));
  for (const c of [gig, sh, peak]) store.setCompanyParent(c.id, group.id, null);
  store.setCompanyKeepsSeparate(peak.id, true, null);
  store.setCompanyUmbrella(group.id, true);
  const mk = (cos, role = 'Admin') => store.createUser({ name: `u${++seq}`, email: `u${seq}@book.test`, password: 'x', role, companyIds: cos.map((c) => c.id), companyRoles: cos.map((c) => ({ companyId: c.id, role })) });
  const call = (u, method, url, body) => {
    const r = request(server)[method](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
    return body ? r.send(body) : r;
  };
  return { store, dbPath, group, gig, sh, peak, mk, call };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`one book: made from GIG, kept by the group, listed in every shared company, not in Peak (${engine})`, async () => {
    const { store, group, gig, sh, peak, mk, call } = setup(engine);
    const admin = mk([group, gig, sh, peak]);
    const made = await call(admin, 'post', `/companies/${gig.id}/contacts`, { name: 'Omantel', roles: ['Client'], phone: '+968 9123 4567' });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal(made.body.companyId, group.id);
    // Made in the group itself too: the group owns contacts now.
    const inGroup = await call(admin, 'post', `/companies/${group.id}/contacts`, { name: 'Ooredoo', roles: ['Vendor'] });
    assert.equal(inGroup.status, 201, JSON.stringify(inGroup.body));
    for (const co of [group, gig, sh]) {
      const list = await call(admin, 'get', `/companies/${co.id}/contacts`);
      assert.equal(list.status, 200);
      assert.deepEqual(list.body.map((c) => c.name).sort(), ['Omantel', 'Ooredoo'], co.name);
    }
    assert.deepEqual((await call(admin, 'get', `/companies/${peak.id}/contacts`)).body, []);
    // Each company's clients list is the book's clients.
    assert.deepEqual((await call(admin, 'get', `/companies/${sh.id}/clients`)).body.map((c) => c.name), ['Omantel']);
    // The group keeps no company account: clients and suppliers are made in a company with a register.
    assert.equal((await call(admin, 'post', '/clients', { companyId: group.id, name: 'Client', email: 'c@client.test', address: 'Muscat' })).status, 400);
    // Copying or linking inside the book is pointless.
    const copy = await call(admin, 'post', `/contacts/${made.body.id}/copy-to`, { companyId: sh.id });
    assert.equal(copy.status, 400);
    assert.equal(copy.body.message, BOOK_SHARED);
  });

  test(`documents of each company use the book; Peak can't (${engine})`, async () => {
    const { store, group, gig, sh, peak, mk, call } = setup(engine);
    const admin = mk([group, gig, sh, peak]);
    const client = store.createContact({ companyId: gig.id, name: 'Client One', roles: ['Client'] });
    const quote = await call(admin, 'post', `/companies/${sh.id}/quotations`, { contactId: client.id, items: [{ description: 'Steel', quantity: 1, unitPrice: 100 }] });
    assert.equal(quote.status, 201, JSON.stringify(quote.body));
    assert.equal(quote.body.companyId, sh.id, 'the document stays with its issuing company');
    const invoice = await call(admin, 'post', '/invoices', { companyId: gig.id, clientId: client.id, contactId: client.id, invoiceNumber: 'G-1', status: 'Draft', issueDate: '2026-12-01', dueDate: '2026-12-31', total: 10, lineItems: [{ description: 'Work', quantity: 1, unitPrice: 10, amount: 10 }] });
    assert.equal(invoice.status, 201, JSON.stringify(invoice.body));
    assert.equal(invoice.body.companyId, gig.id);
    const refused = await call(admin, 'post', `/companies/${peak.id}/quotations`, { contactId: client.id, items: [{ description: 'Ads', quantity: 1, unitPrice: 100 }] });
    assert.equal(refused.status, 400);
    const summary = await call(admin, 'get', `/contacts/${client.id}/summary`);
    assert.equal(summary.status, 200, JSON.stringify(summary.body));
    assert.equal(summary.body.totals.quotationCount, 1);
    assert.equal(summary.body.totals.invoiceCount, 1);
  });

  test(`rights on a book contact are a union of the companies sharing it; private stays private (${engine})`, async () => {
    const { store, group, gig, sh, peak, mk, call } = setup(engine);
    const shManager = mk([sh], 'Manager');
    const peakAdmin = mk([peak]);
    const gigEmployee = mk([gig], 'Employee');
    const shEmployee = mk([sh], 'Employee');
    const pub = store.createContact({ companyId: gig.id, name: 'Public one', roles: ['Client'] });
    assert.equal((await call(shManager, 'get', `/contacts/${pub.id}`)).status, 200, 'a manager of a company sharing the book opens it');
    assert.equal((await call(shManager, 'put', `/contacts/${pub.id}`, { name: 'Public one LLC' })).status, 200);
    assert.ok([403, 404].includes((await call(peakAdmin, 'get', `/contacts/${pub.id}`)).status), 'Peak does not reach the group book');
    // An employee keeps an employee's rights: no detail page (management only), the summary yes.
    assert.equal((await call(shEmployee, 'get', `/contacts/${pub.id}`)).status, 403);
    assert.equal((await call(shEmployee, 'get', `/contacts/${pub.id}/summary`)).status, 200);
    // A private contact of a GIG employee.
    const mine = await call(gigEmployee, 'post', `/companies/${gig.id}/contacts`, { name: 'My lead', roles: ['Lead'], visibility: 'Private' });
    assert.equal(mine.status, 201, JSON.stringify(mine.body));
    assert.equal((await call(gigEmployee, 'get', `/contacts/${mine.body.id}/summary`)).status, 200);
    assert.equal((await call(shEmployee, 'get', `/contacts/${mine.body.id}/summary`)).status, 404);
    const shList = await call(shEmployee, 'get', `/companies/${sh.id}/contacts`);
    assert.ok(!shList.body.some((c) => c.id === mine.body.id), 'not in a colleague\'s list');
    assert.ok((await call(gigEmployee, 'get', `/companies/${gig.id}/contacts`)).body.some((c) => c.id === mine.body.id));
  });

  test(`credit: each company's balance and limit are its own (${engine})`, async () => {
    const { store, group, gig, sh, mk, call } = setup(engine);
    const admin = mk([group, gig, sh]);
    const made = await call(admin, 'post', '/clients', { companyId: gig.id, name: 'Limited client', email: 'l@client.test', address: 'Muscat, Oman', creditLimit: 100 });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const clientId = made.body.id;
    const inv = (companyId, number, total) => call(admin, 'post', '/invoices', { companyId, clientId, invoiceNumber: number, status: 'Sent', issueDate: '2026-12-01', dueDate: '2026-12-31', total, lineItems: [{ description: 'Work', quantity: 1, unitPrice: total, amount: total }] });
    assert.equal((await inv(gig.id, 'G-1', 80)).status, 201);
    const over = await inv(gig.id, 'G-2', 50);
    assert.equal(over.status, 409, 'GIG is held to its own limit');
    const sister = await inv(sh.id, 'S-1', 500);
    assert.equal(sister.status, 201, `SH is not bound by GIG's limit: ${JSON.stringify(sister.body)}`);
    assert.equal(store.clientCreditExposure(clientId, gig.id), 80);
    assert.equal(store.clientCreditExposure(clientId, sh.id), 500);
  });

  test(`duplicates are suggested, never merged (${engine})`, async () => {
    const { store, gig, sh, mk, call } = setup(engine);
    const admin = mk([gig, sh]);
    const a = store.createContact({ companyId: gig.id, name: 'Al Noor Trading', phone: '+968 9900 1122', roles: ['Client'] });
    const b = store.createContact({ companyId: sh.id, name: 'AlNoor Trdg', phone: '99001122', roles: ['Vendor'] });
    store.createContact({ companyId: sh.id, name: 'Other', taxNumber: 'OM1100', roles: ['Client'] });
    const res = await call(admin, 'get', `/companies/${sh.id}/contact-book/duplicates`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.length, 1);
    assert.deepEqual(res.body[0].contacts.map((c) => c.id).sort(), [a.id, b.id].sort());
    assert.ok(store.getContactById(a.id) && store.getContactById(b.id), 'both still there');
  });
}

test('migration 189: shared companies\' contacts move into the group, Peak\'s stay, nothing lost', () => {
  const { store, dbPath, group, gig, sh, peak } = setup('legacy');
  // As before the move: contacts kept by each company.
  const raw = (id, companyId, name, extra = {}) => {
    store.db.prepare(`INSERT INTO contacts (id, companyId, kind, name, createdAt, updatedAt, clientId) VALUES (?, ?, 'Organization', ?, '2026-01-01', '2026-01-01', ?)`).run(id, companyId, name, extra.clientId ?? null);
    store.db.prepare(`INSERT INTO contact_roles (id, contactId, companyId, role, source, createdAt) VALUES (?, ?, ?, 'Client', 'Manual', '2026-01-01')`).run(`r-${id}`, id, companyId);
  };
  raw('g1', gig.id, 'GIG client');
  raw('g2', gig.id, 'GIG client 2');
  raw('s1', sh.id, 'SH client');
  raw('p1', peak.id, 'Peak client');
  store.db.prepare(`INSERT INTO invoices (id, invoiceNumber, companyId, clientId, contactId, issueDate, dueDate, lineItems, total, status) VALUES ('i1', 'G-1', ?, 'g1', 'g1', '2026-01-01', '2026-02-01', '[]', 5, 'Draft')`).run(gig.id);
  const before = store.db.prepare('SELECT COUNT(*) AS n FROM contacts').get().n;
  const rolesBefore = store.db.prepare('SELECT COUNT(*) AS n FROM contact_roles').get().n;
  store.db.prepare("DELETE FROM schema_migrations WHERE id = '189_group_contact_book'").run();
  store.db.close();
  const reopened = new DataStore({ dbPath, seedOnEmpty: false });
  const db = new Database(dbPath, { readonly: true });
  try {
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM contacts').get().n, before);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM contact_roles').get().n, rolesBefore);
    const row = (id) => db.prepare('SELECT companyId, originCompanyId FROM contacts WHERE id = ?').get(id);
    assert.deepEqual(row('g1'), { companyId: group.id, originCompanyId: gig.id });
    assert.deepEqual(row('s1'), { companyId: group.id, originCompanyId: sh.id });
    assert.deepEqual(row('p1'), { companyId: peak.id, originCompanyId: null });
    assert.equal(db.prepare("SELECT companyId FROM contact_roles WHERE contactId = 'g1'").get().companyId, group.id);
    assert.equal(db.prepare("SELECT companyId FROM contact_roles WHERE contactId = 'p1'").get().companyId, peak.id);
    // Every document still points at a record, and stays with its company.
    assert.deepEqual(db.prepare("SELECT companyId, contactId FROM invoices WHERE id = 'i1'").get(), { companyId: gig.id, contactId: 'g1' });
    assert.ok(reopened.getContactById('g1'));
  } finally { db.close(); }
  assert.equal(reopened.moveContactsIntoGroupBooks(), 0, 'running it again moves nothing');
  assert.deepEqual(reopened.listContacts(sh.id).map((c) => c.id).sort(), ['g1', 'g2', 's1']);
});

test('a company that joins the group later: its own contacts are in the book before any move', () => {
  const { store, group, gig } = setup('legacy');
  const late = store.createCompany({ name: 'Late' });
  const own = store.createContact({ companyId: late.id, name: 'Late client' });
  assert.equal(own.companyId, late.id);
  store.setCompanyParent(late.id, group.id, null);
  assert.ok(store.listContacts(gig.id).some((c) => c.id === own.id));
  assert.ok(store.sameContactBook(own.companyId, gig.id));
});

test('split: a leaving company gets copies of only the contacts its documents use', () => {
  const { store, group, gig, sh } = setup('legacy');
  const used = store.createContact({ companyId: gig.id, name: 'Used by SH', roles: ['Client'] });
  const unused = store.createContact({ companyId: sh.id, name: 'Not used by SH', roles: ['Client'] });
  const both = store.createContact({ companyId: gig.id, name: 'Used by both', roles: ['Client'] });
  // An account SH keeps with a contact (its credit limit).
  const account = store.createClient({ companyId: sh.id, name: 'SH account', email: 'a@sh.test', address: 'Sohar, Oman', creditLimit: 50, status: 'Active' });
  const accountContact = store.getContactById(store.db.prepare('SELECT id FROM contacts WHERE clientId = ?').get(account.id).id);
  const inv = (id, companyId, clientId, contactId) => store.db.prepare(`INSERT INTO invoices (id, invoiceNumber, companyId, clientId, contactId, issueDate, dueDate, lineItems, total, status) VALUES (?, ?, ?, ?, ?, '2026-01-01', '2026-02-01', '[]', 5, 'Draft')`).run(id, id, companyId, clientId, contactId);
  inv('s1', sh.id, used.id, used.id);
  inv('s2', sh.id, both.id, both.id);
  inv('g1', gig.id, both.id, both.id);
  inv('s3', sh.id, account.id, accountContact.id);
  inv('g2', gig.id, account.id, accountContact.id);
  const contactsBefore = store.db.prepare('SELECT COUNT(*) AS n FROM contacts').get().n;

  const copies = store.splitContactBook(sh.id);
  assert.deepEqual([...copies.keys()].sort(), [used.id, both.id, accountContact.id].sort());
  assert.ok(!copies.has(unused.id));
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM contacts').get().n, contactsBefore + 3, 'the group keeps every contact');
  const doc = (id) => store.db.prepare('SELECT companyId, clientId, contactId FROM invoices WHERE id = ?').get(id);
  assert.deepEqual(doc('s1'), { companyId: sh.id, clientId: copies.get(used.id), contactId: copies.get(used.id) });
  assert.deepEqual(doc('s2'), { companyId: sh.id, clientId: copies.get(both.id), contactId: copies.get(both.id) });
  assert.deepEqual(doc('g1'), { companyId: gig.id, clientId: both.id, contactId: both.id }, 'GIG keeps the group\'s contact');
  // SH's own account follows its copy; GIG's document now names the group's contact.
  assert.equal(store.getContactById(copies.get(accountContact.id)).clientId, account.id);
  assert.equal(doc('s3').clientId, account.id);
  assert.equal(doc('s3').contactId, copies.get(accountContact.id));
  assert.deepEqual(doc('g2'), { companyId: gig.id, clientId: accountContact.id, contactId: accountContact.id });
  for (const id of copies.values()) assert.equal(store.getContactById(id).companyId, sh.id);
  assert.equal(store.getContactById(used.id).companyId, group.id);
  // Then SH leaves: its book is its own, the group's unchanged.
  store.setCompanyKeepsSeparate(sh.id, true, null);
  assert.deepEqual(store.listContacts(sh.id).map((c) => c.id).sort(), [...copies.values()].sort());
  assert.ok(store.listContacts(gig.id).some((c) => c.id === unused.id));
});
