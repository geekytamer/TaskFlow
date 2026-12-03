const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { sharedSubtreeIds } = require('../dist/companies/tree');
const { makeTmpDir } = require('./helpers/tmp');

test('the shared tree leaves out separate companies and what is under them, never the root', () => {
  const nodes = [{ id: 'g' }, { id: 'a', parentCompanyId: 'g' }, { id: 'p', parentCompanyId: 'g' }, { id: 'p1', parentCompanyId: 'p' }];
  assert.deepEqual(sharedSubtreeIds(nodes, 'g', new Set()), ['g', 'a', 'p', 'p1']);
  assert.deepEqual(sharedSubtreeIds(nodes, 'g', new Set(['p'])), ['g', 'a']);
  assert.deepEqual(sharedSubtreeIds(nodes, 'p', new Set(['p'])), ['p', 'p1']);
});

let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-separate-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [group, a, peak] = ['Group', 'A', 'Peak'].map((name) => store.createCompany({ name }));
  for (const x of [a, peak]) store.setCompanyParent(x.id, group.id, null);
  const mk = (cos, role = 'Employee', extra = {}) => store.createUser({ name: `s${++seq}`, email: `s${seq}@sep.test`, password: 'x', role, companyIds: cos.map((x) => x.id), companyRoles: cos.map((x) => ({ companyId: x.id, role })), ...extra });
  const call = (u, method, url, body) => {
    const r = request(server)[method](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
    return body ? r.send(body) : r;
  };
  const root = mk([], 'Admin', { isSuperAdmin: true });
  return { store, group, a, peak, mk, call, root };
};
const rolesOf = (store, u) => Object.fromEntries(store.getUserById(u.id).companyRoles.map((r) => [r.companyId, r.role]));

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`only the super admin marks a company separate, and only inside a group (${engine})`, async () => {
    const { store, group, peak, mk, call, root } = setup(engine);
    const admin = mk([group, peak], 'Admin');
    assert.equal((await call(admin, 'put', `/companies/${peak.id}/keeps-separate`, { keepsSeparate: true })).status, 403);
    assert.equal((await call(root, 'put', `/companies/${group.id}/keeps-separate`, { keepsSeparate: true })).status, 400);
    assert.equal((await call(root, 'put', `/companies/${peak.id}/keeps-separate`, { keepsSeparate: 'yes' })).status, 400);
    const res = await call(root, 'put', `/companies/${peak.id}/keeps-separate`, { keepsSeparate: true });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.keepsSeparate, true);
    // Moving it to the top: on its own, nothing left to keep apart.
    assert.equal((await call(root, 'put', `/companies/${peak.id}/parent`, { parentCompanyId: null })).status, 200);
    assert.equal(store.getCompanyById(peak.id).keepsSeparate, false);
  });

  test(`a company moved into the group as separate never hands group staff a seat there (${engine})`, async () => {
    const { store, group, a, mk, call, root } = setup(engine);
    const solo = store.createCompany({ name: 'Solo' });
    const staff = mk([]);
    await call(root, 'put', `/users/${staff.id}/work-scope`, { scope: { kind: 'group', groupId: group.id, role: 'Employee' } });
    const before = rolesOf(store, staff);
    assert.equal(before[solo.id], undefined);
    assert.equal((await call(root, 'put', `/companies/${solo.id}/parent`, { parentCompanyId: group.id, keepsSeparate: 'yes' })).status, 400);
    const res = await call(root, 'put', `/companies/${solo.id}/parent`, { parentCompanyId: group.id, keepsSeparate: true });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.parentCompanyId, group.id);
    assert.equal(res.body.keepsSeparate, true);
    assert.deepEqual(rolesOf(store, staff), before, 'no seat given, not even for a moment');
    assert.equal(store.groupOfCompany(solo.id), null);
    // Out again: back at the top, on its own.
    const out = await call(root, 'put', `/companies/${solo.id}/parent`, { parentCompanyId: null });
    assert.equal(out.status, 200);
    assert.equal(out.body.keepsSeparate, false);
    // In as a shared company: staff get it.
    assert.equal((await call(root, 'put', `/companies/${solo.id}/parent`, { parentCompanyId: group.id, keepsSeparate: false })).status, 200);
    assert.equal(rolesOf(store, staff)[solo.id], 'Employee');
    assert.ok(rolesOf(store, staff)[a.id]);
  });

  test(`group staff leave a separate company and come back when it rejoins the work (${engine})`, async () => {
    const { store, group, a, peak, mk, call, root } = setup(engine);
    const staff = mk([]);
    const own = mk([peak]);
    await call(root, 'put', `/users/${staff.id}/work-scope`, { scope: { kind: 'group', groupId: group.id, role: 'Employee' } });
    await call(root, 'put', `/users/${own.id}/work-scope`, { scope: { kind: 'group', groupId: group.id, role: 'Employee' } });
    assert.ok(rolesOf(store, staff)[peak.id]);
    assert.equal((await call(root, 'put', `/companies/${peak.id}/keeps-separate`, { keepsSeparate: true })).status, 200);
    assert.deepEqual(rolesOf(store, staff), { [group.id]: 'Employee', [a.id]: 'Employee' });
    assert.equal(rolesOf(store, own)[peak.id], 'Employee', 'their own membership there stays');
    // Setting the group again does not bring it back either.
    await call(root, 'put', `/users/${staff.id}/work-scope`, { scope: { kind: 'group', groupId: group.id, role: 'Employee' } });
    assert.equal(rolesOf(store, staff)[peak.id], undefined);
    assert.equal((await call(root, 'put', `/companies/${peak.id}/keeps-separate`, { keepsSeparate: false })).status, 200);
    assert.equal(rolesOf(store, staff)[peak.id], 'Employee');
  });

  test(`the group's admins, people and work leave it out; dealings between companies keep it (${engine})`, async () => {
    const { store, group, a, peak, mk, call, root } = setup(engine);
    const inA = mk([a]);
    mk([peak]);
    assert.equal((await call(root, 'put', `/companies/${peak.id}/keeps-separate`, { keepsSeparate: true })).status, 200);
    const holding = store.authz.holdingGroupForCompany(group.id);
    assert.ok(holding);
    assert.equal(store.groupOfCompany(peak.id), null, 'not run by the group admins');
    assert.equal(store.groupOfCompany(a.id), holding);
    assert.ok(store.sisterCompanyIds(a.id).includes(peak.id), 'still a sister for dealings');
    assert.ok(!store.groupPeople(peak.id).some((u) => u.id === inA.id), 'group people are not offered in it');
    assert.ok(!store.groupPeople(a.id).some((u) => store.getUserById(u.id).companyIds.includes(peak.id) && !store.getUserById(u.id).companyIds.includes(a.id)));
    const people = await call(root, 'get', `/companies/${group.id}/group-people`);
    assert.equal(people.status, 200);
    assert.ok(!people.body.companies.some((c) => c.id === peak.id));
  });

  test(`the group dashboard keeps it out of the totals, as a line of its own for the super admin (${engine})`, async () => {
    const { group, a, peak, mk, call } = setup(engine);
    const manager = mk([group, a, peak], 'Admin');
    // The owner: super admin and a member of the group's companies.
    const root = mk([group, a, peak], 'Admin', { isSuperAdmin: true });
    assert.equal((await call(root, 'put', `/companies/${peak.id}/keeps-separate`, { keepsSeparate: true })).status, 200);
    const mine = await call(root, 'get', `/companies/${group.id}/dashboard?scope=tree`);
    assert.equal(mine.status, 200, JSON.stringify(mine.body));
    assert.equal(mine.body.separate.length, 1);
    assert.deepEqual(mine.body.separate[0].companies.map((c) => c.id), [peak.id]);
    assert.ok(!mine.body.companies.some((c) => c.id === peak.id), 'not among the group companies');
    assert.ok(!mine.body.missing.some((c) => c.id === peak.id));
    const theirs = await call(manager, 'get', `/companies/${group.id}/dashboard?scope=tree`);
    assert.equal(theirs.status, 200);
    assert.deepEqual(theirs.body.separate, []);
  });
}
