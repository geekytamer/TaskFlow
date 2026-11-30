const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

const PDF = Buffer.from('%PDF-1.4 test').toString('base64');
let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-papers-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const co = store.createCompany({ name: 'Gate' });
  const mk = (role) => store.createUser({ name: `${role}${++seq}`, email: `${role}${seq}@papers.test`, password: 'x', role, companyIds: [co.id], companyRoles: [{ companyId: co.id, role }] });
  const call = (u, method, url, body) => {
    const r = request(server)[method](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
    return body ? r.send(body) : r;
  };
  const add = (u, extra) => call(u, 'post', `/companies/${co.id}/records/company/${co.id}/attachments`, { fileName: 'CR.pdf', mimeType: 'application/pdf', contentBase64: PDF, ...extra });
  return { store, co, mk, call, add };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`papers keep their details and history, newest issue first (${engine})`, async () => {
    const { co, mk, call, add } = setup(engine);
    const admin = mk('Admin');
    assert.equal((await add(admin, { paperType: 'commercial_register', paperNumber: ' 1234 ', issuedOn: '2025-01-01', expiresOn: '2026-01-01' })).status, 201);
    assert.equal((await add(admin, { paperType: 'commercial_register', issuedOn: '2026-01-01', expiresOn: '2027-01-01' })).status, 201);
    assert.equal((await add(admin, {})).status, 201, 'an ordinary file is not a paper');
    const res = await call(admin, 'get', `/companies/${co.id}/papers`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.map((p) => [p.paperType, p.paperNumber ?? null, p.expiresOn]), [
      ['commercial_register', null, '2027-01-01'], ['commercial_register', '1234', '2026-01-01'],
    ]);
  });

  test(`bad details are refused, and only a company's own file is a paper (${engine})`, async () => {
    const { store, co, mk, call, add } = setup(engine);
    const admin = mk('Admin');
    assert.equal((await add(admin, { paperType: 'passport_of_x' })).status, 400);
    assert.equal((await add(admin, { paperType: 'tax_certificate', expiresOn: '2026-02-31' })).status, 400);
    assert.equal((await add(admin, { paperType: 'tax_certificate', issuedOn: '2026-02-01', expiresOn: '2026-01-01' })).status, 400);
    const contact = store.createContact({ companyId: co.id, kind: 'Organization', name: 'X', roles: ['Client'] });
    assert.equal((await call(admin, 'post', `/companies/${co.id}/records/contact/${contact.id}/attachments`, { fileName: 'a.pdf', contentBase64: PDF, paperType: 'tax_certificate' })).status, 400);
  });

  test(`editing a paper, and clearing its type (${engine})`, async () => {
    const { co, mk, call, add } = setup(engine);
    const admin = mk('Admin');
    const id = (await add(admin, { paperType: 'lease' })).body.id;
    assert.equal((await call(admin, 'patch', `/record-attachments/${id}`, { expiresOn: '2027-05-01' })).body.expiresOn, '2027-05-01');
    assert.equal((await call(admin, 'patch', `/record-attachments/${id}`, { paperType: null })).status, 200);
    assert.deepEqual((await call(admin, 'get', `/companies/${co.id}/papers`)).body, []);
  });

  test(`renaming keeps the paper; a file without a type keeps no details; an employee can't edit (${engine})`, async () => {
    const { mk, call, add } = setup(engine);
    const admin = mk('Admin');
    const id = (await add(admin, { paperType: 'lease', paperNumber: '9', expiresOn: '2027-05-01' })).body.id;
    const renamed = (await call(admin, 'patch', `/record-attachments/${id}`, { fileName: 'Lease.pdf' })).body;
    assert.deepEqual([renamed.fileName, renamed.paperType, renamed.paperNumber, renamed.expiresOn], ['Lease.pdf', 'lease', '9', '2027-05-01']);
    assert.equal((await call(mk('Employee'), 'patch', `/record-attachments/${id}`, { paperType: null })).status, 403);
    const cleared = (await call(admin, 'patch', `/record-attachments/${id}`, { paperType: null })).body;
    assert.deepEqual([cleared.paperNumber ?? null, cleared.expiresOn ?? null], [null, null]);
    const plain = (await add(admin, { expiresOn: '2027-05-01' })).body;
    assert.equal(plain.expiresOn, undefined);
  });

  test(`papers close with the module, and are only the company's own files (${engine})`, async () => {
    const { store, co, mk, call } = setup(engine);
    const admin = mk('Admin');
    store.createRecordAttachment({ companyId: co.id, entityType: 'company', entityId: 'elsewhere', fileName: 'x.pdf', paperType: 'lease' });
    assert.deepEqual((await call(admin, 'get', `/companies/${co.id}/papers`)).body, []);
    store.updateCompany(co.id, { disabledModules: ['documents'] });
    assert.equal((await call(admin, 'get', `/companies/${co.id}/papers`)).status, 403);
  });

  test(`reminders reach those who keep documents, not employees (${engine})`, async () => {
    const { store, co, mk } = setup(engine);
    const admin = mk('Admin');
    const employee = mk('Employee');
    store.createRecordAttachment({ companyId: co.id, entityType: 'company', entityId: co.id, fileName: 'CR.pdf', paperType: 'commercial_register', expiresOn: '2027-01-10' });
    store.sweepPaperExpiry(new Date('2027-01-05T08:00:00Z'));
    const got = (u) => store.listNotifications(u.id).filter((n) => n.type === 'paper_expiry').length;
    assert.deepEqual([got(admin), got(employee)], [1, 0]);
  });

  test(`an employee and an outsider get no papers (${engine})`, async () => {
    const { store, co, mk, call } = setup(engine);
    assert.equal((await call(mk('Employee'), 'get', `/companies/${co.id}/papers`)).status, 403);
    const other = store.createCompany({ name: 'Other' });
    const outsider = store.createUser({ name: 'o', email: `o${++seq}@papers.test`, password: 'x', role: 'Admin', companyIds: [other.id], companyRoles: [{ companyId: other.id, role: 'Admin' }] });
    assert.equal((await call(outsider, 'get', `/companies/${co.id}/papers`)).status, 403);
  });
}

test('an old copy added today never hides the valid paper from its reminders', async () => {
  const { store, co, mk } = setup('legacy');
  mk('Admin');
  const add = (extra) => store.createRecordAttachment({ companyId: co.id, entityType: 'company', entityId: co.id, fileName: 'CR.pdf', paperType: 'commercial_register', ...extra });
  add({ issuedOn: '2026-01-01', expiresOn: '2027-01-10' });
  add({ expiresOn: '2024-12-31' });
  assert.equal(store.sweepPaperExpiry(new Date('2027-01-05T08:00:00Z')), 1);
  const note = store.db.prepare("SELECT body FROM notifications WHERE type = 'paper_expiry'").all();
  assert.deepEqual(note.map((n) => n.body), ['Expires on 2027-01-10.']);
});

test('reminders: once per step (60, 30, 7, expired), never for a replaced paper', async () => {
  const { store, co, mk, add } = setup('legacy');
  const admin = mk('Admin');
  await add(admin, { paperType: 'municipal_license', expiresOn: '2027-03-01' });
  const at = (d) => store.sweepPaperExpiry(new Date(`${d}T08:00:00Z`));
  assert.equal(at('2026-12-01'), 0, '90 days away');
  assert.equal(at('2027-01-05'), 1, '55 days');
  assert.equal(at('2027-01-06'), 0, 'same step');
  assert.equal(at('2027-02-05'), 1, '24 days');
  assert.equal(at('2027-02-25'), 1, '4 days');
  assert.equal(at('2027-03-02'), 1, 'expired');
  assert.equal(at('2027-03-20'), 0, 'expired once');
  await add(admin, { paperType: 'municipal_license', issuedOn: '2027-03-21', expiresOn: '2028-03-21' });
  await add(admin, { paperType: 'tax_certificate', issuedOn: '2026-01-01', expiresOn: '2027-04-01' });
  assert.equal(at('2027-03-22'), 1, 'the tax certificate only');
  assert.equal(store.listAttachmentPapers(co.id).length, 3);
});
