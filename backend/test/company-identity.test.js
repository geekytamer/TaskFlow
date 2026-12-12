const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { withIdentity, parseIdentity } = require('../dist/finance/company-identity');
const { makeTmpDir } = require('./helpers/tmp');

/** A company's papers (logo, letterhead, stamp, signature, colour) kept once and drawn on every template that follows them. */
let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-identity-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [group, a, b] = ['Group', 'GIG', 'Hammer'].map((name) => store.createCompany({ name }));
  for (const c of [a, b]) store.setCompanyParent(c.id, group.id, null);
  store.setCompanyUmbrella(group.id, true);
  const mk = (cos, role = 'Admin') => {
    const roles = cos.map((c) => ({ companyId: c.id, role }));
    return store.createUser({ name: `u${++seq}`, email: `u${seq}@identity.test`, password: 'x', role, companyIds: roles.map((r) => r.companyId), companyRoles: roles });
  };
  const call = (u, method, url, body) => {
    const r = request(server)[method](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
    return body ? r.send(body) : r;
  };
  return { store, group, a, b, mk, call, admin: mk([group, a, b]) };
};
const png = (name) => `data:image/png;base64,${Buffer.from(name).toString('base64')}`;
const IDENTITY = { logoUrl: png('logo'), letterheadImageUrl: png('paper'), stampUrl: png('stamp'), signatureUrl: png('sign'), primaryColor: '#0f4c5c', space: { top: 42, right: 18, bottom: 30, left: 18 } };
const doc = (extra = {}) => ({
  version: 1, look: 'simple',
  page: { size: 'A4', orientation: 'portrait', margin: { top: 15, right: 15, bottom: 15, left: 15 } },
  theme: { fontFamily: 'inherit', primaryColor: '#111827', accentColor: '#111827', textColor: '#0f172a' },
  body: [{ id: 'box', type: 'container', layout: 'stack', children: [{ id: 'name', type: 'text', content: 'x', style: { color: '#111827' } }] }, { id: 'red', type: 'text', content: 'y', style: { color: '#b42318' } }],
  ...extra,
});
const template = (companyId, extra = {}) => ({ companyId, name: 'T', docType: 'invoice', layout: 'classic', primaryColor: '#111827', accentColor: '#111827', stampUrl: png('old'), headerImageUrl: png('head'), doc: doc(), ...extra });

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`only the templates that follow are drawn with the company's identity (${engine})`, async () => {
    const { store, a, call, admin } = setup(engine);
    const follows = store.createInvoiceTemplate(template(a.id));
    const own = store.createInvoiceTemplate(template(a.id, { name: 'Own' }));
    const before = JSON.stringify(store.getInvoiceTemplateById(own.id));

    const empty = await call(admin, 'get', `/companies/${a.id}/document-identity`);
    assert.equal(empty.status, 200, JSON.stringify(empty.body));
    assert.equal(empty.body.identity, null);
    assert.equal(empty.body.suggested.stampUrl, png('old'), 'starts from the papers already uploaded');

    const saved = await call(admin, 'put', `/companies/${a.id}/document-identity`, { identity: IDENTITY, follows: [follows.id] });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.deepEqual(saved.body.identity, IDENTITY);
    assert.deepEqual(saved.body.templates.filter((t) => t.followsIdentity).map((t) => t.id), [follows.id]);

    const drawn = store.getInvoiceTemplateById(follows.id);
    for (const key of ['logoUrl', 'letterheadImageUrl', 'stampUrl', 'signatureUrl', 'primaryColor']) assert.equal(drawn[key], IDENTITY[key], key);
    assert.equal(drawn.headerImageUrl, undefined, 'the letterhead has its own top');
    assert.deepEqual(drawn.doc.page.margin, IDENTITY.space);
    assert.equal(drawn.doc.theme.primaryColor, '#0f4c5c');
    assert.equal(drawn.doc.body[0].children[0].style.color, '#0f4c5c');
    assert.equal(drawn.doc.body[1].style.color, '#b42318', 'a colour chosen for one piece stays');
    assert.equal(JSON.stringify(store.getInvoiceTemplateById(own.id)), before, 'a template with its own papers is not touched');
    // Every list reads the same.
    const library = await call(admin, 'get', `/companies/${a.id}/template-library?docType=invoice`);
    assert.equal(library.body.templates.find((t) => t.id === follows.id).stampUrl, IDENTITY.stampUrl);
  });

  test(`who reads and changes the templates reads and changes the identity (${engine})`, async () => {
    const { a, b, group, mk, call, admin } = setup(engine);
    const url = `/companies/${a.id}/document-identity`;
    const employee = mk([a], 'Employee');
    assert.equal((await call(employee, 'get', url)).status, 403);
    assert.equal((await call(employee, 'put', url, { identity: IDENTITY })).status, 403);
    const stranger = mk([b]);
    assert.ok([403, 404].includes((await call(stranger, 'get', url)).status));
    assert.ok([403, 404].includes((await call(stranger, 'put', url, { identity: IDENTITY })).status));
    const groups = await call(admin, 'put', `/companies/${group.id}/document-identity`, { identity: IDENTITY });
    assert.equal(groups.status, 200, 'a group with no register has papers for its letters');
    assert.equal((await call(admin, 'get', '/companies/none/document-identity')).status, 404);
  });
}

test('an issued invoice keeps the papers it was issued with', async () => {
  const { store, a, call, admin } = setup('v2');
  const t = store.createInvoiceTemplate(template(a.id, { isDefault: true, followsIdentity: true }));
  const put = (identity) => call(admin, 'put', `/companies/${a.id}/document-identity`, { identity });
  await put(IDENTITY);
  const snapshot = store.resolveInvoiceTemplateSnapshot(a.id, t.id);
  assert.equal(snapshot.stampUrl, IDENTITY.stampUrl);
  const frozen = JSON.parse(JSON.stringify(snapshot));
  await put({ ...IDENTITY, stampUrl: png('new stamp') });
  assert.equal(frozen.stampUrl, IDENTITY.stampUrl);
  assert.equal(store.getInvoiceTemplateById(t.id).stampUrl, png('new stamp'));
});

test('a stamp taken off the identity does not come back; leaving the identity keeps its papers', async () => {
  const { store, a, call, admin } = setup('v2');
  const t = store.createInvoiceTemplate(template(a.id));
  const url = `/companies/${a.id}/document-identity`;
  const { stampUrl: _stamp, ...bare } = IDENTITY;
  await call(admin, 'put', url, { identity: bare, follows: [t.id] });
  assert.equal(store.getInvoiceTemplateById(t.id).stampUrl, undefined);
  // It stops following in the same save that changes the colour: it keeps what it printed until now.
  await call(admin, 'put', url, { identity: { ...bare, primaryColor: '#7a2433' }, follows: [] });
  const own = store.getInvoiceTemplateById(t.id);
  assert.equal(own.followsIdentity, false);
  assert.equal(own.letterheadImageUrl, IDENTITY.letterheadImageUrl);
  assert.equal(own.primaryColor, '#0f4c5c');
  assert.equal(own.stampUrl, undefined);
});

test('the flag is set from the template too, and goes with it to another company', async () => {
  const { store, a, b, call, admin } = setup('v2');
  await call(admin, 'put', `/companies/${b.id}/document-identity`, { identity: { ...IDENTITY, primaryColor: '#1f5c3a' } });
  const t = store.createInvoiceTemplate(template(a.id, { docType: 'quote' }));
  const res = await call(admin, 'put', `/invoice-templates/${t.id}`, { followsIdentity: true });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.followsIdentity, true);
  assert.equal(res.body.stampUrl, png('old'), 'its company has no identity yet');
  const moved = await call(admin, 'put', `/invoice-templates/${t.id}/issuer`, { companyId: b.id });
  assert.equal(moved.body.primaryColor, '#1f5c3a');
});

test('a sideways sheet takes no letterhead, and a hand-drawn design keeps its second colour', () => {
  const side = withIdentity({ ...template('c'), doc: doc({ page: { size: 'A4', orientation: 'landscape', margin: { top: 9, right: 9, bottom: 9, left: 9 } } }) }, IDENTITY);
  assert.equal(side.letterheadImageUrl, undefined);
  assert.equal(side.doc.page.margin.top, 9);
  assert.equal(side.headerImageUrl, png('head'));
  const drawn = doc({ theme: { fontFamily: 'inherit', primaryColor: '#111827', accentColor: '#c8963e', textColor: '#000000' } });
  delete drawn.look;
  const two = withIdentity({ ...template('c', { accentColor: '#c8963e' }), doc: drawn }, IDENTITY);
  assert.equal(two.doc.theme.accentColor, '#c8963e');
  assert.equal(two.accentColor, '#c8963e');
  assert.equal(two.doc.theme.primaryColor, '#0f4c5c');
});

test('an identity is refused unless it is pictures, a plain colour and a sane room', async () => {
  const { a, b, store, call, admin } = setup('v2');
  const url = `/companies/${a.id}/document-identity`;
  for (const bad of [null, { ...IDENTITY, stampUrl: 'https://x.test/a.png' }, { ...IDENTITY, stampUrl: 'data:image/png;base64,x"); }'.replace('base64,', 'foo,') }, { ...IDENTITY, primaryColor: 'red;}' }, { ...IDENTITY, space: { ...IDENTITY.space, top: 400 } }]) {
    assert.equal((await call(admin, 'put', url, { identity: bad })).status, 400, JSON.stringify(bad)?.slice(0, 80));
  }
  const other = store.createInvoiceTemplate(template(b.id));
  assert.equal((await call(admin, 'put', url, { identity: IDENTITY, follows: [other.id] })).status, 400, 'a template of another company');
  assert.equal(store.identity.get(a.id), undefined, 'nothing was saved');
  assert.deepEqual(parseIdentity({ primaryColor: '#0F4C5C' }), { primaryColor: '#0f4c5c', space: { top: 15, right: 15, bottom: 15, left: 15 } });
});

test('a template with no design of its own keeps the room the letterhead left after it stops following', async () => {
  const { store, a, call, admin } = setup('v2');
  const t = store.createInvoiceTemplate(template(a.id, { doc: undefined }));
  const url = `/companies/${a.id}/document-identity`;
  const space = () => store.getInvoiceTemplateById(t.id).pageSpace;
  assert.equal(space(), undefined);
  await call(admin, 'put', url, { identity: IDENTITY, follows: [t.id] });
  assert.deepEqual(space(), IDENTITY.space);
  await call(admin, 'put', url, { identity: { ...IDENTITY, space: { top: 10, right: 10, bottom: 10, left: 10 } }, follows: [] });
  assert.deepEqual(space(), IDENTITY.space);
  assert.equal(store.getInvoiceTemplateById(t.id).letterheadImageUrl, IDENTITY.letterheadImageUrl);
});
