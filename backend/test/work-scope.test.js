const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { planGroupScope } = require('../dist/companies/work-scope');
const { makeTmpDir } = require('./helpers/tmp');

test('a group scope adds the role where the person has none, and never touches their own', () => {
  const current = [{ companyId: 'a', role: 'Admin' }, { companyId: 'out', role: 'Employee' }];
  const plan = planGroupScope(current, { role: 'Accountant', given: [] }, ['g', 'a', 'b']);
  assert.deepEqual(plan.next, [{ companyId: 'a', role: 'Admin' }, { companyId: 'out', role: 'Employee' }, { companyId: 'g', role: 'Accountant' }, { companyId: 'b', role: 'Accountant' }]);
  assert.deepEqual(plan.given, ['g', 'b']);
  // A company that left: what the scope gave goes, nothing else.
  const after = planGroupScope(plan.next, { role: 'Accountant', given: plan.given }, ['g', 'a']);
  assert.deepEqual(after.next.map((x) => x.companyId), ['a', 'out', 'g']);
  assert.deepEqual(after.given, ['g']);
  // A new role changes only what the scope gave.
  const role = planGroupScope(after.next, { role: 'Manager', given: after.given }, ['g', 'a']);
  assert.deepEqual(role.next, [{ companyId: 'a', role: 'Admin' }, { companyId: 'out', role: 'Employee' }, { companyId: 'g', role: 'Manager' }]);
});

let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-scope-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [group, a, b, c, out] = ['Group', 'A', 'B', 'C', 'Outside'].map((name) => store.createCompany({ name }));
  for (const x of [a, b]) store.setCompanyParent(x.id, group.id, null);
  const mk = (cos, role = 'Employee', extra = {}) => store.createUser({ name: `u${++seq}`, email: `u${seq}@scope.test`, password: 'x', role, companyIds: cos.map((x) => x.id), companyRoles: cos.map((x) => ({ companyId: x.id, role })), ...extra });
  const call = (u, method, url, body) => {
    const r = request(server)[method](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
    return body ? r.send(body) : r;
  };
  const root = mk([], 'Admin', { isSuperAdmin: true });
  return { store, group, a, b, c, out, mk, call, root };
};
const rolesOf = (store, u) => Object.fromEntries(store.getUserById(u.id).companyRoles.map((r) => [r.companyId, r.role]));

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`the super admin puts a person on the whole group (${engine})`, async () => {
    const { store, group, a, b, out, mk, call, root } = setup(engine);
    const hanan = mk([a, out]);
    const res = await call(root, 'put', `/users/${hanan.id}/work-scope`, { scope: { kind: 'group', groupId: group.id, role: 'Accountant' } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(rolesOf(store, hanan), { [a.id]: 'Employee', [out.id]: 'Employee', [group.id]: 'Accountant', [b.id]: 'Accountant' });
    assert.equal(res.body.workScope.kind, 'group');
    const me = await call(hanan, 'get', '/auth/me');
    assert.equal((me.body.user ?? me.body).workScope.groupId, group.id);
    const companies = (await call(hanan, 'get', '/companies')).body.map((x) => x.id);
    for (const id of [group.id, a.id, b.id]) assert.ok(companies.includes(id));
  });

  test(`no one else sets a scope, the person included (${engine})`, async () => {
    const { group, a, mk, call } = setup(engine);
    const admin = mk([group, a], 'Admin');
    const person = mk([a]);
    const body = { scope: { kind: 'group', groupId: group.id, role: 'Admin' } };
    assert.equal((await call(admin, 'put', `/users/${person.id}/work-scope`, body)).status, 403);
    assert.equal((await call(person, 'put', `/users/${person.id}/work-scope`, body)).status, 403);
  });

  test(`a company joining or leaving the group follows the scope (${engine})`, async () => {
    const { store, group, a, b, c, mk, call, root } = setup(engine);
    const own = mk([b], 'Manager');
    await call(root, 'put', `/users/${own.id}/work-scope`, { scope: { kind: 'group', groupId: group.id, role: 'Employee' } });
    assert.equal((await call(root, 'put', `/companies/${c.id}/parent`, { parentCompanyId: group.id })).status, 200);
    assert.equal(rolesOf(store, own)[c.id], 'Employee', 'a new company of the group');
    assert.equal((await call(root, 'put', `/companies/${a.id}/parent`, { parentCompanyId: null })).status, 200);
    assert.equal(rolesOf(store, own)[a.id], undefined, 'what the group gave goes with the company');
    assert.equal((await call(root, 'put', `/companies/${b.id}/parent`, { parentCompanyId: null })).status, 200);
    assert.equal(rolesOf(store, own)[b.id], 'Manager', 'their own role stays');
  });

  test(`one company: memberships unchanged, and it must be one of theirs (${engine})`, async () => {
    const { store, a, b, mk, call, root } = setup(engine);
    const peak = mk([a]);
    assert.equal((await call(root, 'put', `/users/${peak.id}/work-scope`, { scope: { kind: 'company', companyId: b.id } })).status, 400);
    const res = await call(root, 'put', `/users/${peak.id}/work-scope`, { scope: { kind: 'company', companyId: a.id } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(rolesOf(store, peak), { [a.id]: 'Employee' });
    assert.equal((await call(root, 'put', `/users/${peak.id}/work-scope`, { scope: null })).body.workScope, null);
  });

  test(`a group scope needs a group, and a role that exists (${engine})`, async () => {
    const { a, out, mk, call, root } = setup(engine);
    const p = mk([a]);
    assert.equal((await call(root, 'put', `/users/${p.id}/work-scope`, { scope: { kind: 'group', groupId: a.id, role: 'Employee' } })).status, 400, 'a company inside a group');
    assert.equal((await call(root, 'put', `/users/${p.id}/work-scope`, { scope: { kind: 'group', groupId: out.id, role: 'Employee' } })).status, 400, 'a company with no group under it');
    assert.equal((await call(root, 'put', `/users/${p.id}/work-scope`, { scope: { kind: 'group', groupId: a.id, role: 'Owner' } })).status, 400);
  });
}
