const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { ROUTES } = require('../dist/authz/route-registry');
const { UMBRELLA_REFUSAL, UMBRELLA_MODULES } = require('../dist/companies/umbrella');
const { makeTmpDir } = require('./helpers/tmp');

let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-umbrella-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [group, a, b] = ['Group', 'A', 'B'].map((name) => store.createCompany({ name }));
  for (const c of [a, b]) store.setCompanyParent(c.id, group.id, null);
  const mk = (cos, role = 'Admin', extra = {}) => store.createUser({ name: `u${++seq}`, email: `u${seq}@umbrella.test`, password: 'x', role, companyIds: cos.map((c) => c.id), companyRoles: cos.map((c) => ({ companyId: c.id, role })), ...extra });
  const call = (u, method, url, body) => {
    const r = request(server)[method](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
    return body ? r.send(body) : r;
  };
  const root = mk([], 'Admin', { isSuperAdmin: true });
  const admin = mk([group, a, b]);
  return { store, group, a, b, mk, call, root, admin };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`only the platform administrator marks a group as having no register (${engine})`, async () => {
    const { store, group, a, call, root, admin } = setup(engine);
    assert.equal((await call(admin, 'put', `/companies/${group.id}`, { isUmbrella: true })).status, 403);
    const res = await call(root, 'put', `/companies/${group.id}`, { isUmbrella: true });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.isUmbrella, true);
    assert.equal(store.getCompanyById(group.id).isUmbrella, true);
    assert.equal((await call(root, 'put', `/companies/${a.id}`, { isUmbrella: true })).status, 400, 'a company inside a group is a real one');
  });

  test(`nothing legal is created in the umbrella; its companies are untouched (${engine})`, async () => {
    const { store, group, a, call, admin } = setup(engine);
    store.setCompanyUmbrella(group.id, true);
    const refused = [];
    const candidates = ROUTES.filter((d) => d.method === 'POST' && d.permission && UMBRELLA_MODULES.includes(d.permission.split('.')[0])
      && /^\/companies\/:companyId(\/[a-z-]+)+$/.test(d.path));
    assert.ok(candidates.length > 30, `${candidates.length} routes`);
    for (const d of candidates) {
      const res = await call(admin, 'post', d.path.replace(':companyId', group.id), {});
      if (res.status !== 400 || res.body.message !== UMBRELLA_REFUSAL) refused.push(`${d.path} → ${res.status} ${res.body.message}`);
    }
    assert.deepEqual(refused, []);
    // The company-in-body routes too.
    assert.equal((await call(admin, 'post', '/clients', { companyId: group.id, name: 'Client' })).body.message, UMBRELLA_REFUSAL);
    // Invoices check the form first; a complete one is refused all the same.
    const client = store.createContact({ companyId: a.id, name: 'C', roles: ['Client'] });
    const invoice = await call(admin, 'post', '/invoices', { companyId: group.id, clientId: client.id, invoiceNumber: 'X-1', status: 'Draft', issueDate: '2026-12-01', dueDate: '2026-12-31', total: 1, lineItems: [{ description: 'Work', quantity: 1, unitPrice: 1, amount: 1 }] });
    assert.equal(invoice.status, 400, JSON.stringify(invoice.body));
    assert.equal(store.listInvoices(group.id).length, 0);
    // The same routes still work in a real company.
    const service = await call(admin, 'post', `/companies/${a.id}/services`, { name: 'Design', salePrice: 10 });
    assert.equal(service.status, 201, JSON.stringify(service.body));
    const made = await call(admin, 'post', '/clients', { companyId: a.id, name: 'Client', email: 'c@client.test', address: 'Muscat' });
    assert.equal(made.status, 201, JSON.stringify(made.body));
  });

  test(`head office work and reading stay open in the umbrella (${engine})`, async () => {
    const { store, group, call, admin } = setup(engine);
    const before = store.createContact({ companyId: group.id, name: 'Made before', roles: ['Client'] });
    store.setCompanyUmbrella(group.id, true);
    assert.equal((await call(admin, 'get', `/companies/${group.id}/contacts`)).status, 200);
    const project = await call(admin, 'post', '/projects', { name: 'Office move', description: '', color: '#000', companyId: group.id, visibility: 'Public' });
    assert.equal(project.status, 201, JSON.stringify(project.body));
    assert.equal((await call(admin, 'post', '/tasks', { title: 'Plan', description: '', status: 'To Do', priority: 'Medium', tags: [], companyId: group.id, projectId: project.body.id, assignedUserIds: [] })).status, 201);
    // The group owns its companies' one contact book (phase 3): its contacts are edited there.
    assert.equal((await call(admin, 'put', `/contacts/${before.id}`, { name: 'Renamed' })).status, 200);
    // A company's own account with a client (credit limit, terms) is never the group's.
    assert.equal((await call(admin, 'put', `/clients/${before.id}`, { name: 'Renamed' })).status, 400);
    assert.ok([200, 204].includes((await call(admin, 'delete', `/contacts/${before.id}`)).status), 'what was made by mistake can be removed');
  });

  test(`no company papers and no partner records for the umbrella (${engine})`, async () => {
    const { store, group, a, call, admin } = setup(engine);
    store.setCompanyUmbrella(group.id, true);
    const paper = await call(admin, 'post', `/companies/${group.id}/records/company/${group.id}/attachments`, { fileName: 'cr.pdf', paperType: 'commercial_register', contentBase64: Buffer.from('x').toString('base64') });
    assert.equal(paper.status, 400);
    assert.equal(paper.body.message, UMBRELLA_REFUSAL);
    assert.throws(() => store.ensureIntercompanyPartner(a.id, group.id, 'client'), /no register/);
    assert.throws(() => store.ensureIntercompanyPartner(group.id, a.id, 'client'), /no register/);
    const view = await call(admin, 'get', `/companies/${a.id}/intercompany`);
    assert.equal(view.status, 200, JSON.stringify(view.body));
    assert.ok(!view.body.sisters.some((x) => x.id === group.id), 'the umbrella is not a sister to trade with');
  });
}
