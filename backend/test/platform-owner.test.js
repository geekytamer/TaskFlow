const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { TEMPLATES } = require('../dist/authz/templates');
const { makeTmpDir } = require('./helpers/tmp');

const ENGINES = ['legacy', 'shadow', 'v2'];
let seq = 0;
const setup = (engine) => {
  const dbPath = path.join(makeTmpDir('taskflow-owner-'), 'taskflow.db');
  const store = new DataStore({ dbPath, seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [a, b] = ['A', 'B'].map((name) => store.createCompany({ name }));
  const mk = (cos, role = 'Employee', extra = {}) => store.createUser({ name: `u${++seq}`, email: `u${seq}@owner.test`, password: 'secret-1', role, companyIds: cos.map((x) => x.id), companyRoles: cos.map((x) => ({ companyId: x.id, role })), ...extra });
  const call = (u, method, url, body) => {
    const r = request(server)[method](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
    return body ? r.send(body) : r;
  };
  return { dbPath, store, server, a, b, mk, call };
};
const ok = (res, status = 200) => { assert.equal(res.status, status, JSON.stringify(res.body)); return res.body; };
const refused = (res, code, status = 403) => { assert.equal(res.status, status, JSON.stringify(res.body)); if (code) assert.equal(res.body.code ?? res.body.details?.code, code, JSON.stringify(res.body)); };
const flag = (store, u) => Boolean(store.getUserById(u.id).isSuperAdmin);
const holds = async (call, u, companyId) => new Set(ok(await call(u, 'get', `/me/permissions?companyId=${companyId}`)).grants.map((g) => g.key));

for (const engine of ENGINES) {
  test(`only the platform owner decides who is a super admin (${engine})`, async () => {
    const { store, a, mk, call } = setup(engine);
    const owner = mk([a], 'Admin', { isSuperAdmin: true });
    const other = mk([a], 'Admin', { isSuperAdmin: true });
    const person = mk([a]);

    // Nobody named yet: as it always was.
    ok(await call(other, 'put', `/users/${person.id}`, { isSuperAdmin: true }));
    ok(await call(other, 'put', `/users/${person.id}`, { isSuperAdmin: false }));

    store.setPlatformOwner(owner.id);
    refused(await call(other, 'put', `/users/${person.id}`, { isSuperAdmin: true }), 'PLATFORM_OWNER_ONLY');
    refused(await call(other, 'post', '/users', { name: 'New one', email: `n${++seq}@owner.test`, password: 'secret-12', companyRoles: [{ companyId: a.id, role: 'Employee' }], isSuperAdmin: true }), 'PLATFORM_OWNER_ONLY');
    assert.equal(flag(store, person), false);

    // Nobody else touches the owner's account.
    for (const patch of [{ isSuperAdmin: false }, { email: 'taken@owner.test' }, { password: 'another-secret' }, { name: 'Someone else' }, { companyRoles: [{ companyId: a.id, role: 'Employee' }] }, { companyIds: [] }]) {
      refused(await call(other, 'put', `/users/${owner.id}`, patch), 'PLATFORM_OWNER');
    }
    refused(await call(other, 'delete', `/users/${owner.id}`), 'PLATFORM_OWNER');
    refused(await call(other, 'post', `/users/${owner.id}/password-reset`), 'PLATFORM_OWNER');
    refused(await call(other, 'post', `/admin/impersonate/${owner.id}`), 'PLATFORM_OWNER');
    refused(await call(other, 'get', '/admin/tools/backup'), 'PLATFORM_OWNER_ONLY');
    // Deleting a super admin takes the option away too.
    const third = mk([a], 'Admin', { isSuperAdmin: true });
    refused(await call(other, 'delete', `/users/${third.id}`), 'PLATFORM_OWNER_ONLY');

    // The owner gives and takes; never from themselves.
    ok(await call(owner, 'put', `/users/${person.id}`, { isSuperAdmin: true }));
    assert.equal(flag(store, person), true);
    ok(await call(owner, 'put', `/users/${other.id}`, { isSuperAdmin: false }));
    assert.equal(flag(store, other), false);
    assert.equal(store.getUserById(other.id).companyRoles[0].role, 'Admin', 'keeps their company role');
    refused(await call(owner, 'put', `/users/${owner.id}`, { isSuperAdmin: false }), 'OWN_SUPER_ADMIN', 400);
    ok(await call(owner, 'put', `/users/${owner.id}`, { name: 'New name' }));
    // A company admin can send the form back with the flag unchanged.
    ok(await call(other, 'put', `/users/${mk([a]).id}`, { isSuperAdmin: false, name: 'Plain' }));
    assert.ok(store.authz.audit({ entity: 'platform_admin', entityId: person.id }).some((x) => x.actorUserId === owner.id));
  });

  test(`a super admin works in every company without being in it (${engine})`, async () => {
    const { store, a, b, mk, call, server } = setup(engine);
    const root = mk([a], 'Employee', { isSuperAdmin: true });
    const admin = mk([b], 'Admin');
    const plain = mk([a]);
    const before = JSON.stringify(store.getUserById(root.id).companyRoles);

    ok(await call(root, 'get', `/companies/${b.id}/invoices`));
    const client = ok(await call(root, 'post', `/companies/${b.id}/contacts`, { name: 'Client', type: 'person' }), 201);
    assert.equal(client.companyId, b.id);
    const task = ok(await call(root, 'post', '/tasks', { companyId: b.id, title: 'Mine', priority: 'High', assignedUserIds: [root.id] }), 201);
    ok(await call(root, 'put', `/tasks/${task.id}`, { title: 'Still mine' }));
    ok(await call(root, 'get', `/companies/${b.id}/dashboard`));
    ok(await call(root, 'put', `/companies/${b.id}`, { name: 'B two' }));
    // Their own weak role there does not hold them back either.
    ok(await call(root, 'get', `/companies/${a.id}/invoices`));
    // A company made later is open at once.
    const late = ok(await call(root, 'post', '/companies', { name: 'Late' }), 201);
    ok(await call(root, 'get', `/companies/${late.id}/invoices`));

    // Told to their own screens, on every way in.
    const me = ok(await call(root, 'get', '/auth/me')).user;
    assert.ok(me.companyIds.includes(b.id) && me.companyRoles.every((r) => r.role === 'Admin'));
    assert.equal(me.companyIds[0], a.id, 'their own company first');
    const login = ok(await request(server).post('/auth/login').send({ email: root.email, password: 'secret-1' }));
    assert.ok(login.user.companyIds.includes(b.id));

    // Not one of the company's people: unchanged record, not listed, not alerted.
    assert.equal(JSON.stringify(store.getUserById(root.id).companyRoles), before);
    assert.deepEqual(ok(await call(admin, 'get', `/companies/${b.id}/people`)).map((p) => p.userId), [admin.id]);
    assert.ok(!store.listUserIdsWithPermission(b.id, 'invoices:read', ['Admin']).includes(root.id));
    assert.ok(!store.listUserIdsByCompanyRoles(b.id, ['Admin']).includes(root.id));

    // Losing the option closes the door at once.
    store.updateUser(root.id, { isSuperAdmin: false });
    refused(await call(root, 'get', `/companies/${b.id}/invoices`));
    refused(await call(plain, 'get', `/companies/${b.id}/invoices`));
  });

  test(`a super admin stays out of someone's practice company (${engine})`, async () => {
    const { store, a, mk, call } = setup(engine);
    const trainee = mk([a]);
    const root = mk([], 'Admin', { isSuperAdmin: true });
    const { startPractice } = require('../dist/academy/academy');
    const practice = startPractice(store, store.getUserById(trainee.id));
    refused(await call(root, 'get', `/companies/${practice}/invoices`));
  });
}

test('a super admin may decide any approval, which closes every step still waiting; it is not in their inbox', () => {
  const { store, a, mk } = setup('v2');
  const root = mk([], 'Admin', { isSuperAdmin: true });
  const maker = mk([a]);
  const boss = mk([a], 'Manager');
  const start = (id) => store.approvals.start(a.id, 'quotation', id, [
    { minAmount: 0, approverRole: 'Manager', approvers: [{ kind: 'user', id: boss.id }] },
    { minAmount: 0, approverRole: 'Admin', approvers: [{ kind: 'role', id: 'Admin' }] },
  ], maker.id);
  start('q1');
  assert.ok(store.approvals.canDecide('quotation', 'q1', root.id));
  assert.equal(store.approvals.canDecide('quotation', 'q1', maker.id), false);
  assert.deepEqual(store.approvals.waitingFor(a.id, root.id), []);
  assert.equal(store.approvals.decide('quotation', 'q1', root, 'approve'), 'approved');
  assert.ok(store.approvals.steps('quotation', 'q1').every((s) => s.decidedByUserId === root.id));
  start('q2');
  assert.equal(store.approvals.decide('quotation', 'q2', root, 'reject', 'No'), 'rejected');
});

test('standard roles: one company by default, every company on request, and back to the original', async () => {
  const { store, a, b, mk, call } = setup('v2');
  const owner = mk([], 'Admin', { isSuperAdmin: true });
  const other = mk([], 'Admin', { isSuperAdmin: true });
  store.setPlatformOwner(owner.id);
  const [ma, mb] = [mk([a], 'Manager'), mk([b], 'Manager')];
  const admin = mk([a], 'Admin');
  const url = (c, key = 'manager') => `/companies/${c.id}/standard-roles/${key}`;
  refused(await call(other, 'get', url(a)), 'PLATFORM_OWNER_ONLY');
  refused(await call(admin, 'put', url(a), { everywhere: false, grants: [], fields: [] }));
  refused(await call(owner, 'get', url(a, 'owner')), undefined, 404);

  const now = ok(await call(owner, 'get', url(a)));
  assert.deepEqual([now.company.source, now.company.people, now.all.people, now.all.companies], ['original', 1, 2, 2]);
  const key = 'sales.delete';
  assert.ok(TEMPLATES.manager.grants.some((g) => g.key === key), 'fixture');
  const without = (k) => ({ grants: TEMPLATES.manager.grants.filter((g) => g.key !== k), fields: TEMPLATES.manager.fields });

  // This company only.
  const saved = ok(await call(owner, 'put', url(a), { everywhere: false, ...without(key) }));
  assert.deepEqual([saved.company.source, saved.all.source, saved.all.keepOwn, saved.all.people], ['company', 'original', 0, 2]);
  assert.equal((await holds(call, ma, a.id)).has(key), false);
  assert.equal((await holds(call, mb, b.id)).has(key), true);

  // Every company: the one with its own version keeps it.
  const everywhere = TEMPLATES.manager.grants.find((g) => g.key !== key && !g.scope).key;
  ok(await call(owner, 'put', url(b), { everywhere: true, ...without(everywhere) }));
  assert.equal((await holds(call, mb, b.id)).has(everywhere), false);
  assert.equal((await holds(call, ma, a.id)).has(everywhere), true);
  // A new company starts with it, and a restart keeps it.
  const late = store.createCompany({ name: 'Late' });
  const mc = mk([late], 'Manager');
  assert.equal((await holds(call, mc, late.id)).has(everywhere), false);
  assert.equal(store.authz.migrateAll(), 0);
  assert.equal((await holds(call, ma, a.id)).has(key), false);

  assert.equal(ok(await call(owner, 'get', url(b))).all.keepOwn, 1);
  const { original } = ok(await call(owner, 'get', url(a)));

  // Back to the original: for one company only, then for every company (the one it is sent from included).
  ok(await call(owner, 'put', url(b), { everywhere: false, ...original }));
  assert.equal((await holds(call, mb, b.id)).has(everywhere), true);
  assert.equal((await holds(call, mc, late.id)).has(everywhere), false);
  const back = ok(await call(owner, 'put', url(a), { everywhere: true, ...original }));
  assert.deepEqual([back.company.source, back.all.source], ['original', 'original']);
  assert.equal((await holds(call, ma, a.id)).has(key), true);
  assert.equal((await holds(call, mc, late.id)).has(everywhere), true);
  assert.ok((await holds(call, ma, a.id)).has(everywhere) && (await holds(call, mb, b.id)).has(everywhere));

  // An Admin can always run the company.
  refused(await call(owner, 'put', url(a, 'admin'), { everywhere: false, grants: [], fields: [] }), 'ADMIN_KEEPS_ROLES', 400);
  refused(await call(owner, 'put', url(a), { everywhere: false, grants: [{ key: 'no.such' }], fields: [] }), undefined, 400);
  assert.ok(store.authz.audit({ entity: 'standard_role' }).every((x) => x.actorUserId === owner.id));
});

test('a permission added later follows the original in a saved standard role', () => {
  const { store, a } = setup('v2');
  const grants = TEMPLATES.employee.grants.slice(1);
  const dropped = TEMPLATES.employee.grants[0].key;
  store.authz.setStandardRole(a.id, 'employee', { grants, fields: TEMPLATES.employee.fields }, null);
  const db = store.authz.db;
  const row = db.prepare('SELECT knownKeys FROM standard_role_versions').get();
  const keys = () => new Set(store.authz.standard.content(a.id, 'employee').grants.map((g) => g.key));
  assert.equal(keys().has(dropped), false);
  db.prepare('UPDATE standard_role_versions SET knownKeys = ?').run(JSON.stringify(JSON.parse(row.knownKeys).filter((k) => k !== dropped)));
  assert.equal(keys().has(dropped), true);
});

test('a person can hold permissions of their own, on top of a role or with no role, until a date', async () => {
  const { store, a, b, mk, call } = setup('v2');
  const admin = mk([a], 'Admin');
  const manager = mk([a, b], 'Manager');
  const person = mk([a, b]);
  const url = `/companies/${a.id}/people/${person.id}`;
  const give = { grants: [{ key: 'finance.view' }], fields: [] };
  assert.equal((await holds(call, person, a.id)).has('finance.view'), false);
  refused(await call(person, 'put', `${url}/personal`, give));
  refused(await call(manager, 'put', `${url}/personal`, give));
  refused(await call(admin, 'put', `/companies/${a.id}/people/${mk([b]).id}/personal`, give), undefined, 404);

  const out = ok(await call(admin, 'put', `${url}/personal`, give));
  assert.deepEqual([out.personal.grants, out.personal.ended], [[{ key: 'finance.view' }], false]);
  assert.equal((await holds(call, person, a.id)).has('finance.view'), true);
  assert.equal((await holds(call, person, b.id)).has('finance.view'), false, 'in that company only');
  const detail = ok(await call(admin, 'get', url));
  assert.equal(detail.grants.find((g) => g.key === 'finance.view').sources[0].kind, 'personal');

  // No role: only their own permissions, and the choice is not a role in the list.
  const bare = ok(await call(admin, 'put', `${url}/roles`, { mainRoleId: 'none', addOnRoleIds: [] }));
  assert.equal(bare.mainRole.key, '__no_role');
  assert.deepEqual([...(await holds(call, person, a.id))], ['finance.view']);
  assert.ok(!ok(await call(admin, 'get', `/companies/${a.id}/roles`)).some((r) => r.key === '__no_role'));
  store.authz.migrateAll();
  assert.deepEqual([...(await holds(call, person, a.id))], ['finance.view'], 'survives a restart');
  refused(await call(admin, 'put', `/companies/${a.id}/roles/${bare.mainRole.id}`, { name: 'x', grants: give.grants, fields: [] }), 'SYSTEM_ROLE');
  // Back to a role.
  const employee = store.authz.systemRole(a.id, 'employee').id;
  ok(await call(admin, 'put', `${url}/roles`, { mainRoleId: employee, addOnRoleIds: [] }));

  // A last day: past ones are refused, and one that has passed gives nothing.
  refused(await call(admin, 'put', `${url}/personal`, { ...give, endsAt: '2020-01-01' }), 'ENDED', 400);
  refused(await call(admin, 'put', `${url}/personal`, { ...give, endsAt: 'soon' }), undefined, 400);
  ok(await call(admin, 'put', `${url}/personal`, { ...give, endsAt: '2099-01-01' }));
  assert.equal((await holds(call, person, a.id)).has('finance.view'), true);
  store.authz.setPersonal(person.id, { companyId: a.id, ...give, endsAt: '2020-01-01' }, null);
  assert.equal((await holds(call, person, a.id)).has('finance.view'), false);
  assert.equal(ok(await call(admin, 'get', url)).personal.ended, true);

  // Leaving the company takes them away for good.
  ok(await call(admin, 'put', `${url}/personal`, give));
  store.removeCompanyMembership(person.id, a.id);
  assert.equal(store.authz.personal.get(person.id, a.id), undefined);
  ok(await call(admin, 'put', `/companies/${a.id}/people/${manager.id}/personal`, give));
  store.updateUser(manager.id, { companyRoles: [{ companyId: b.id, role: 'Manager' }] });
  assert.equal(store.authz.personal.get(manager.id, a.id), undefined);
});

test('nobody gives more than they hold, nor changes someone above them', async () => {
  const { store, a, mk, call } = setup('v2');
  mk([a], 'Admin');
  const helper = mk([a]);
  const role = store.authz.saveRole(a.id, { name: 'Helper', grants: [{ key: 'people.view_roles' }, { key: 'people.manage_roles' }], fields: [] }, null);
  store.authz.setAssignments(helper.id, a.id, { mainRoleId: role.id, addOnRoleIds: [] }, null);
  const person = mk([a]);
  refused(await call(helper, 'put', `/companies/${a.id}/people/${person.id}/personal`, { grants: [{ key: 'finance.view' }], fields: [] }), 'HIGHER_THAN_YOU');
});

test('the server command names the owner, and takes the option from the rest only when told', () => {
  const { dbPath, store, a, mk } = setup('v2');
  const owner = mk([a]);
  const other = mk([a], 'Admin', { isSuperAdmin: true });
  const run = (...args) => execFileSync(process.execPath, [path.join(__dirname, '../dist/ops.js'), 'platform:owner', ...args], { env: { ...process.env, TASKFLOW_DB_PATH: dbPath }, encoding: 'utf8' });
  assert.match(run(), /none: every super admin decides/);
  assert.match(run(owner.email, '--revoke-others'), /Dry run/);
  assert.equal(store.platformOwnerId(), null);
  run(owner.email, '--force');
  assert.equal(store.platformOwnerId(), owner.id);
  assert.deepEqual([flag(store, owner), flag(store, other)], [true, true]);
  run(owner.email, '--revoke-others', '--force');
  assert.deepEqual([flag(store, owner), flag(store, other)], [true, false]);
});

test('a session opened in someone\'s name ends with its opener\'s super admin option, and never reaches the owner', () => {
  const { store, a, mk } = setup('v2');
  const opener = mk([a], 'Admin', { isSuperAdmin: true });
  const owner = mk([a], 'Admin', { isSuperAdmin: true });
  const person = mk([a]);
  const intoOwner = store.issueToken(owner.id, opener.id);
  const intoPerson = store.issueToken(person.id, opener.id);
  const own = store.issueToken(owner.id);
  const link = store.passwordTokens.issue(owner.id, 'invite');
  assert.ok(store.getUserByToken(intoOwner));
  store.setPlatformOwner(owner.id);
  assert.equal(store.getUserByToken(intoOwner), undefined);
  assert.equal(store.getUserByToken(store.issueToken(owner.id, opener.id)), undefined);
  assert.equal(store.passwordTokens.valid(link), undefined, 'a link sent before stops working');
  assert.ok(store.getUserByToken(own), 'their own sign-in stays');
  assert.ok(store.getUserByToken(intoPerson));
  store.updateUser(opener.id, { isSuperAdmin: false });
  assert.equal(store.getUserByToken(intoPerson), undefined);
});

test('the owner\'s and a super admin\'s roles are not a company\'s to change', async () => {
  const { store, a, mk, call } = setup('v2');
  const owner = mk([a], 'Admin', { isSuperAdmin: true });
  const other = mk([a], 'Admin', { isSuperAdmin: true });
  const boss = mk([a], 'Admin');
  store.authz.setAssignments(boss.id, a.id, { mainRoleId: store.authz.systemRole(a.id, 'owner').id, addOnRoleIds: [] }, null);
  store.setPlatformOwner(owner.id);
  const employee = { mainRoleId: store.authz.systemRole(a.id, 'employee').id, addOnRoleIds: [] };
  const nothing = { grants: [], fields: [] };
  for (const who of [other, boss]) {
    refused(await call(who, 'put', `/companies/${a.id}/people/${owner.id}/roles`, employee), 'PLATFORM_OWNER');
    refused(await call(who, 'put', `/companies/${a.id}/people/${owner.id}/personal`, nothing), 'PLATFORM_OWNER');
  }
  refused(await call(other, 'put', `/users/${owner.id}/work-scope`, { scope: null }), 'PLATFORM_OWNER');
  refused(await call(boss, 'put', `/companies/${a.id}/people/${other.id}/roles`, employee), 'SUPER_ADMIN_ONLY');
});

test('access held for a while is not given for longer, nor kept by its holder', async () => {
  const { store, a, mk, call } = setup('v2');
  const admin = mk([a], 'Admin');
  const helper = mk([a]);
  const person = mk([a]);
  const url = (u) => `/companies/${a.id}/people/${u.id}/personal`;
  const grants = [{ key: 'people.view_roles' }, { key: 'people.manage_roles' }, { key: 'finance.view' }];
  ok(await call(admin, 'put', url(helper), { grants, fields: [], endsAt: '2098-06-30' }));
  refused(await call(helper, 'put', url(helper), { grants, fields: [], endsAt: null }), 'SELF_PERSONAL');
  const give = { grants: [{ key: 'finance.view' }], fields: [] };
  refused(await call(helper, 'put', url(person), give), 'ACCESS_ENDS');
  refused(await call(helper, 'put', url(person), { ...give, endsAt: '2098-07-01' }), 'ACCESS_ENDS');
  ok(await call(helper, 'put', url(person), { ...give, endsAt: '2098-06-30' }));
  assert.equal((await holds(call, helper, a.id)).has('finance.view'), true, 'their own access is as it was');

  // Nor through a role of their own making.
  const role = store.authz.saveRole(a.id, { name: 'Lasting', grants, fields: [] }, null);
  refused(await call(helper, 'put', `/companies/${a.id}/people/${helper.id}/roles`, { mainRoleId: role.id, addOnRoleIds: [] }), 'ACCESS_ENDS');

  // Someone whose access ends does not count as keeping the company manageable.
  refused(await call(admin, 'put', `/companies/${a.id}/people/${admin.id}/roles`, { mainRoleId: store.authz.systemRole(a.id, 'employee').id, addOnRoleIds: [] }), 'LOCKOUT', 409);
});

test('a super admin outside the company can be on its projects', async () => {
  const { a, mk, call } = setup('v2');
  const root = mk([], 'Employee', { isSuperAdmin: true });
  const admin = mk([a], 'Admin');
  const project = { name: 'Project', description: 'Project for the test', companyId: a.id, color: '#112233', visibility: 'Public', memberIds: [root.id] };
  const res = await call(admin, 'post', '/projects', project);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  refused(await call(admin, 'post', '/projects', { ...project, memberIds: [mk([]).id] }), undefined, 400);
});
