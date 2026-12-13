const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');

const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/** A private file given to a role, team or department, not only people by name (owner 2026-12-13). */

let seq = 0;
const txt = (s) => Buffer.from(s).toString('base64');

const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-privgroups-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const co = store.createCompany({ name: 'Co' });
  const mk = (role) => store.createUser({ name: `${role}${++seq}`, email: `${role}${seq}@privgroups.test`, password: 'x', role, companyIds: [co.id], companyRoles: [{ companyId: co.id, role }] });
  const as = (u) => {
    const token = store.issueToken(u.id);
    const call = (m) => (url, body) => { const r = request(server)[m](url).set('Authorization', `Bearer ${token}`); return body === undefined ? r : r.send(body); };
    return { get: call('get'), post: call('post'), put: call('put') };
  };
  const owner = mk('Admin');
  store.library.setOwners(co.id, [owner.id], owner.id);
  return { store, co, mk, as, owner };
};
const opens = async (api, id) => (await api.get(`/record-attachments/${id}/content`)).status;
const listed = async (api, co, id) => (await api.get(`/companies/${co.id}/library`)).body.items.some((i) => i.id === id);

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`a private file given to Managers opens for every manager and nobody else (${engine})`, async () => {
    const { co, mk, as, owner } = setup(engine);
    const managerA = as(mk('Manager'));
    const managerB = mk('Manager');
    const admin = as(mk('Admin'));
    const employee = as(mk('Employee'));
    const up = await as(owner).post(`/companies/${co.id}/library/files`, {
      fileName: 'salaries.txt', mimeType: 'text/plain', contentBase64: txt('pay'), sectionId: 'private', people: [],
      grants: [{ kind: 'role', value: 'Manager', level: 'view' }],
    });
    assert.equal(up.status, 201, JSON.stringify(up.body));
    assert.equal(await opens(managerA, up.body.id), 200);
    assert.equal(await listed(managerA, co, up.body.id), true);
    assert.equal(await opens(admin, up.body.id), 404, 'an Admin is not a Manager');
    assert.equal(await opens(employee, up.body.id), 404);
    assert.equal(await listed(employee, co, up.body.id), false);
    // A manager who joins later sees it too: the role is kept, not the people of today.
    const later = as(mk('Manager'));
    assert.equal(await opens(later, up.body.id), 200);
    // View only: a manager cannot change who sees it.
    assert.equal((await managerA.put(`/library-files/attachment/${up.body.id}/access`, { isPrivate: false })).status >= 400, true);
    void managerB;

    const access = await as(owner).get(`/library-files/attachment/${up.body.id}/access`);
    assert.equal(access.status, 200);
    assert.deepEqual(access.body.grants.map((g) => [g.kind, g.value, g.level]), [['role', 'Manager', 'view']]);
  });

  test(`a file made private later can be given to a department; taking it away closes it (${engine})`, async () => {
    const { store, co, mk, as, owner } = setup(engine);
    const dept = store.createDepartment ? store.createDepartment({ companyId: co.id, name: 'Finance' }) : null;
    if (!dept) return;
    const inDept = mk('Employee');
    store.createEmployee({ companyId: co.id, userId: inDept.id, name: inDept.name, departmentId: dept.id, status: 'Active' });
    const outside = as(mk('Employee'));
    const ownerApi = as(owner);
    const up = await ownerApi.post(`/companies/${co.id}/library/files`, { fileName: 'budget.txt', mimeType: 'text/plain', contentBase64: txt('b') });
    const made = await ownerApi.put(`/library-files/attachment/${up.body.id}/access`, { isPrivate: true, people: [], grants: [{ kind: 'department', value: dept.id, level: 'view' }] });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    assert.equal(await opens(as(inDept), up.body.id), 200);
    assert.equal(await opens(outside, up.body.id), 404);
    await ownerApi.put(`/library-files/attachment/${up.body.id}/access`, { isPrivate: true, people: [], grants: [] });
    assert.equal(await opens(as(inDept), up.body.id), 404);
  });

  test(`only roles, teams and departments of the company go in grants (${engine})`, async () => {
    const { co, as, owner } = setup(engine);
    const send = (grants) => as(owner).post(`/companies/${co.id}/library/files`, { fileName: 'x.txt', mimeType: 'text/plain', contentBase64: txt('x'), sectionId: 'private', people: [], grants });
    assert.equal((await send([{ kind: 'role', value: 'Overlord', level: 'view' }])).status, 400);
    assert.equal((await send([{ kind: 'team', value: 'no-such-team', level: 'view' }])).status, 400);
    assert.equal((await send([{ kind: 'user', value: owner.id, level: 'view' }])).status, 400, 'people go in people');
    assert.equal((await send([{ kind: 'role', value: 'Manager', level: 'owner' }])).status, 400, 'unknown level');
  });
}
