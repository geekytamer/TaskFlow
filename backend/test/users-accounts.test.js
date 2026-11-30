const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/** Adding a person never changes an account that exists; editing one needs the right to manage every role they hold. */
let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-users-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const co = store.createCompany({ name: 'Co' });
  const other = store.createCompany({ name: 'Other' });
  const mk = (role, cos = [co], extra = {}) => store.createUser({
    name: `${role}${++seq}`, email: `${role}${seq}@users.test`, password: 'their-own-pass', role,
    companyIds: cos.map((c) => c.id), companyRoles: cos.map((c) => ({ companyId: c.id, role })), ...extra,
  });
  const add = (u, body) => request(server).post('/users').set('Authorization', `Bearer ${store.issueToken(u.id)}`).send({
    name: 'Changed', role: 'Employee', companyIds: [co.id], companyRoles: [{ companyId: co.id, role: 'Employee' }], ...body,
  });
  const edit = (u, id, body) => request(server).put(`/users/${id}`).set('Authorization', `Bearer ${store.issueToken(u.id)}`).send(body);
  const row = (id) => store.db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return { store, co, other, mk, add, edit, row };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  for (const actor of ['Manager', 'Admin']) {
    test(`a ${actor} can't overwrite an existing account (${engine})`, async () => {
      const { co, other, mk, add, row } = setup(engine);
      const me = mk(actor);
      const owner = mk('Admin', [co, other], { isSuperAdmin: true });
      const peer = mk('Employee');
      for (const target of [owner, peer]) {
        const before = row(target.id);
        for (const email of [target.email, target.email.toUpperCase(), ` ${target.email} `]) {
          const res = await add(me, { id: target.id, email, password: 'another-pass-1' });
          assert.ok([400, 409].includes(res.status), `${res.status} ${JSON.stringify(res.body)}`);
          assert.deepEqual(row(target.id), before, email);
        }
      }
    });
  }

  test(`a taken email, or a taken id with another email, is refused (${engine})`, async () => {
    const { store, mk, add, row } = setup(engine);
    const me = mk('Admin');
    const target = mk('Employee');
    const before = row(target.id);
    const count = () => store.db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
    const n = count();
    const email = await add(me, { email: target.email });
    assert.equal(email.status, 409, JSON.stringify(email.body));
    const id = await add(me, { id: target.id, email: 'fresh@users.test' });
    assert.equal(id.status, 409, JSON.stringify(id.body));
    assert.deepEqual(row(target.id), before);
    assert.equal(count(), n);
  });

  test(`a new person is still added (${engine})`, async () => {
    const { mk, add } = setup(engine);
    const res = await add(mk('Admin'), { email: 'new@users.test' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.user.email, 'new@users.test');
  });

  // Editing: a change of role elsewhere must not carry a change of sign-in details
  // of someone the editor may not touch.
  test(`a Manager of two companies can't change an Admin's sign-in details alongside another role (${engine})`, async () => {
    const { store, co, other, mk, edit, row } = setup(engine);
    const me = mk('Manager', [co, other]);
    const admin = mk('Admin');
    const before = row(admin.id);
    for (const details of [{ password: 'another-pass-1' }, { email: 'another@users.test' }, { name: 'Renamed' }]) {
      const res = await edit(me, admin.id, { ...details, companyRoles: [{ companyId: co.id, role: 'Admin' }, { companyId: other.id, role: 'Employee' }] });
      assert.equal(res.status, 403, JSON.stringify(details));
      assert.deepEqual(row(admin.id), before);
    }
    // ...nor while ending one.
    const both = mk('Admin');
    const asEmployee = [{ companyId: co.id, role: 'Admin' }, { companyId: other.id, role: 'Employee' }];
    store.updateUser(both.id, { companyIds: [co.id, other.id], companyRoles: asEmployee });
    const held = row(both.id);
    const res = await edit(me, both.id, { password: 'another-pass-1', companyRoles: [asEmployee[0]] });
    assert.equal(res.status, 403, JSON.stringify(res.body));
    assert.deepEqual(row(both.id), held);
  });

  test(`what was allowed still is: an Admin edits people, a Manager an employee, anyone themselves (${engine})`, async () => {
    const { mk, edit } = setup(engine);
    const admin = mk('Admin');
    const manager = mk('Manager');
    const employee = mk('Employee');
    assert.equal((await edit(admin, manager.id, { name: 'New name' })).status, 200);
    assert.equal((await edit(manager, employee.id, { name: 'New name', password: 'fresh-pass-1' })).status, 200);
    assert.equal((await edit(admin, admin.id, { name: 'Me' })).status, 200);
  });

  test(`an email can't be changed to one that is taken, whatever the letter case (${engine})`, async () => {
    const { mk, edit, row } = setup(engine);
    const admin = mk('Admin');
    const employee = mk('Employee');
    const before = row(employee.id);
    for (const email of [admin.email, admin.email.toUpperCase()]) {
      const res = await edit(admin, employee.id, { email });
      assert.equal(res.status, 409, JSON.stringify(res.body));
    }
    assert.deepEqual(row(employee.id), before);
    assert.equal((await edit(admin, employee.id, { email: employee.email.toUpperCase() })).status, 200, 'their own, in other letters');
  });
}
