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
  const role = planGroupScope(after.next, { role: 'Manager', prevRole: 'Accountant', given: after.given }, ['g', 'a']);
  assert.deepEqual(role.next, [{ companyId: 'a', role: 'Admin' }, { companyId: 'out', role: 'Employee' }, { companyId: 'g', role: 'Manager' }]);
});

test('what someone changed or removed since is not the scope\'s any more', () => {
  const current = [{ companyId: 'g', role: 'Employee' }, { companyId: 'a', role: 'Admin' }];
  // 'a' was given as Employee, then made Admin by its admin; 'b' was given, then removed.
  const plan = planGroupScope(current, { role: 'Employee', given: ['g', 'a', 'b'] }, ['g', 'a', 'b']);
  assert.deepEqual(plan.next, current, 'nothing forced back, nothing re-added');
  assert.deepEqual(plan.given, ['g']);
  assert.deepEqual(plan.left, ['b']);
  // A company leaving takes only what is still the scope's.
  const out = planGroupScope(current, { role: 'Employee', given: plan.given, left: plan.left }, ['g', 'b']);
  assert.deepEqual(out.next, [{ companyId: 'g', role: 'Employee' }, { companyId: 'a', role: 'Admin' }]);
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
    const { store, group, a, b, mk, call } = setup(engine);
    // An Admin of every company of the group, who could add these memberships by hand.
    const admin = mk([group, a, b], 'Admin');
    const person = mk([a]);
    for (const body of [
      { scope: { kind: 'group', groupId: group.id, role: 'Employee' } },
      { scope: { kind: 'company', companyId: a.id } },
    ]) {
      assert.equal((await call(admin, 'put', `/users/${person.id}/work-scope`, body)).status, 403);
      assert.equal((await call(person, 'put', `/users/${person.id}/work-scope`, body)).status, 403);
    }
    assert.equal(store.getUserById(person.id).workScope, null);
    assert.deepEqual(rolesOf(store, person), { [a.id]: 'Employee' });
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

  test(`a later edit by a company admin survives the next move (${engine})`, async () => {
    const { store, group, a, b, c, mk, call, root } = setup(engine);
    const admin = mk([a], 'Admin');
    const p = mk([]);
    await call(root, 'put', `/users/${p.id}/work-scope`, { scope: { kind: 'group', groupId: group.id, role: 'Employee' } });
    const roles = store.getUserById(p.id).companyRoles.map((r) => (r.companyId === a.id ? { ...r, role: 'Manager' } : r));
    assert.equal((await call(admin, 'put', `/users/${p.id}`, { companyRoles: roles })).status, 200);
    assert.equal((await call(root, 'put', `/companies/${c.id}/parent`, { parentCompanyId: group.id })).status, 200);
    assert.equal(rolesOf(store, p)[a.id], 'Manager', 'not forced back');
    assert.equal((await call(root, 'put', `/companies/${a.id}/parent`, { parentCompanyId: null })).status, 200);
    assert.equal(rolesOf(store, p)[a.id], 'Manager', 'their own now: it stays when the company leaves');
    // Ending the scope takes back only what it gave.
    await call(root, 'put', `/users/${p.id}/work-scope`, { scope: null });
    assert.deepEqual(rolesOf(store, p), { [a.id]: 'Manager' });
    void b;
  });

  test(`one person who can't follow doesn't stop the move or the others (${engine})`, async () => {
    const { store, group, a, mk, call, root } = setup(engine);
    const lone = mk([]);
    const other = mk([]);
    for (const u of [lone, other]) await call(root, 'put', `/users/${u.id}/work-scope`, { scope: { kind: 'group', groupId: group.id, role: u === lone ? 'Admin' : 'Employee' } });
    const res = await call(root, 'put', `/companies/${a.id}/parent`, { parentCompanyId: null });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(store.getCompanyById(a.id).parentCompanyId ?? null, null);
    assert.equal(rolesOf(store, other)[a.id], undefined, 'the others followed');
    if (rolesOf(store, lone)[a.id]) assert.ok(res.body.notFollowed.some((x) => x.userId === lone.id), 'named in the answer');
  });

  test(`a person known only by their company list keeps it (${engine})`, async () => {
    const { store, group, out, call, root } = setup(engine);
    const old = store.createUser({ name: `u${++seq}`, email: `u${seq}@scope.test`, password: 'x', role: 'Manager', companyIds: [out.id] });
    store.db.prepare("UPDATE users SET companyRoles = '[]' WHERE id = ?").run(old.id);
    assert.equal((await call(root, 'put', `/users/${old.id}/work-scope`, { scope: { kind: 'group', groupId: group.id, role: 'Employee' } })).status, 200);
    assert.equal(rolesOf(store, old)[out.id], 'Manager');
  });

  test(`a group with no register stays at the top, and a refused edit saves nothing (${engine})`, async () => {
    const { store, group, c, call, root } = setup(engine);
    assert.equal((await call(root, 'put', `/companies/${group.id}`, { isUmbrella: true, name: 'x' })).status, 400);
    assert.equal(store.getCompanyById(group.id).isUmbrella, false);
    store.setCompanyUmbrella(group.id, true);
    assert.equal((await call(root, 'put', `/companies/${group.id}/parent`, { parentCompanyId: c.id })).status, 400);
  });

  test(`adding or removing a company on the Groups screen follows the scope too (${engine})`, async () => {
    const { store, group, a, c, mk, call, root } = setup(engine);
    const p = mk([]);
    await call(root, 'put', `/users/${p.id}/work-scope`, { scope: { kind: 'group', groupId: group.id, role: 'Accountant' } });
    const holding = store.authz.holdingGroupForCompany(group.id);
    assert.ok(holding, 'the group has a holding group');
    const added = await call(root, 'post', `/holding-groups/${holding}/companies`, { companyId: c.id });
    assert.equal(added.status, 200, JSON.stringify(added.body));
    assert.equal(rolesOf(store, p)[c.id], 'Accountant');
    const removed = await call(root, 'delete', `/holding-groups/${holding}/companies/${a.id}`);
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.equal(rolesOf(store, p)[a.id], undefined);
  });
}

test('setting the scope again brings back what had gone; a move still does not', () => {
  const current = [{ companyId: 'g', role: 'Employee' }];
  const again = planGroupScope(current, { role: 'Employee', given: ['g', 'a', 'b'], left: ['b'], restore: true }, ['g', 'a', 'b']);
  assert.deepEqual(again.next.map((x) => x.companyId), ['g', 'a', 'b']);
  assert.deepEqual(again.given, ['g', 'a', 'b']);
  assert.deepEqual(again.left, []);
  const move = planGroupScope(current, { role: 'Employee', given: ['g', 'a', 'b'], left: ['b'] }, ['g', 'a', 'b']);
  assert.deepEqual(move.next.map((x) => x.companyId), ['g']);
});

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`the super admin setting the group again restores every company (${engine})`, async () => {
    const { store, group, a, b, mk, call, root } = setup(engine);
    const p = mk([]);
    await call(root, 'put', `/users/${p.id}/work-scope`, { scope: { kind: 'group', groupId: group.id, role: 'Employee' } });
    // Memberships lost some other way (e.g. an old save).
    store.updateUser(p.id, { companyRoles: [{ companyId: group.id, role: 'Employee' }], companyIds: [group.id] });
    const res = await call(root, 'put', `/users/${p.id}/work-scope`, { scope: { kind: 'group', groupId: group.id, role: 'Employee' } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(rolesOf(store, p), { [group.id]: 'Employee', [a.id]: 'Employee', [b.id]: 'Employee' });
    assert.deepEqual(store.getUserById(p.id).workScope.left, []);
  });

  test(`editing a group person never drops the group's companies (${engine})`, async () => {
    const { store, group, a, b, out, mk, call, root } = setup(engine);
    const p = mk([out]);
    await call(root, 'put', `/users/${p.id}/work-scope`, { scope: { kind: 'group', groupId: group.id, role: 'Employee' } });
    // The edit window sends only some companies, and a new role in one of them.
    const res = await call(root, 'put', `/users/${p.id}`, { companyRoles: [{ companyId: out.id, role: 'Employee' }, { companyId: a.id, role: 'Manager' }] });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(rolesOf(store, p), { [out.id]: 'Employee', [a.id]: 'Manager', [group.id]: 'Employee', [b.id]: 'Employee' });
    // Outside the group the edit still removes as before.
    await call(root, 'put', `/users/${p.id}`, { companyRoles: [{ companyId: a.id, role: 'Manager' }] });
    assert.equal(rolesOf(store, p)[out.id], undefined);
    assert.equal(rolesOf(store, p)[b.id], 'Employee');
    // Ending the scope (null) is still how someone leaves the group.
    await call(root, 'put', `/users/${p.id}/work-scope`, { scope: null });
    assert.deepEqual(rolesOf(store, p), { [a.id]: 'Manager' });
  });
}
