const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { teamOf } = require('../dist/authz/team');
const { makeTmpDir } = require('./helpers/tmp');

/**
 * Owner 2026-12-13: the company a person is registered in only says who pays
 * them. A manager may be in any company of the group (a separate one too), and
 * moving someone to another company keeps the people who report to them.
 */
let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-groupmgr-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [group, a, b, outside] = ['Group', 'Hammer', 'Peak', 'Outside'].map((name) => store.createCompany({ name }));
  for (const x of [a, b]) store.setCompanyParent(x.id, group.id, null);
  const mk = (cos, role) => store.createUser({ name: `u${++seq}`, email: `u${seq}@groupmgr.test`, password: 'x', role, companyIds: cos.map((x) => x.id), companyRoles: cos.map((x) => ({ companyId: x.id, role })) });
  const as = (u) => {
    const call = (m) => (url, body) => { const r = request(server)[m](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`); return body === undefined ? r : r.send(body); };
    return { get: call('get'), post: call('post'), put: call('put') };
  };
  const admin = mk([group, a, b, outside], 'Admin');
  const bossUser = mk([group, a, b], 'Employee');
  const staffUser = mk([group, a], 'Employee');
  const boss = store.createEmployee({ companyId: a.id, userId: bossUser.id, name: 'Haiba', hireDate: new Date('2023-07-26') });
  const staff = store.createEmployee({ companyId: a.id, userId: staffUser.id, name: 'Maryam', managerId: boss.id });
  const stranger = store.createEmployee({ companyId: outside.id, name: 'Stranger' });
  return { store, group, a, b, outside, admin, bossUser, staffUser, boss, staff, stranger, as };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`moving a manager to a sister company keeps who reports to them (${engine})`, async () => {
    const { store, a, b, admin, bossUser, staffUser, boss, staff, as } = setup(engine);
    const year = new Date().getFullYear();
    const res = await as(admin).post(`/employees/${boss.id}/transfer`, { companyId: b.id, date: `${year}-12-13` });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(store.getEmployeeById(staff.id).managerId, res.body.id, 'Maryam now reports to the new record');
    assert.equal(store.approvals.people.managerOf(staffUser.id, a.id), bossUser.id, 'her leave still goes to Haiba');
    assert.ok(teamOf(store, a.id, bossUser.id).has(staffUser.id), 'Haiba still leads her team in the other company');
    const list = await as(admin).get(`/companies/${a.id}/employees`);
    assert.equal(list.body.find((e) => e.id === staff.id)?.managerName, 'Haiba', 'the list names a manager from another company');
  });

  test(`a manager can be picked from any company of the group, not outside it (${engine})`, async () => {
    const { store, a, b, admin, staffUser, staff, stranger, as } = setup(engine);
    const peakUser = store.createUser({ name: `p${++seq}`, email: `p${seq}@groupmgr.test`, password: 'x', role: 'Manager', companyIds: [b.id], companyRoles: [{ companyId: b.id, role: 'Manager' }] });
    const peakBoss = store.createEmployee({ companyId: b.id, userId: peakUser.id, name: 'Peak boss' });
    const choices = await as(admin).get(`/companies/${a.id}/manager-choices`);
    assert.equal(choices.status, 200, JSON.stringify(choices.body));
    assert.deepEqual(choices.body.find((c) => c.id === peakBoss.id)?.companyName, 'Peak');
    assert.equal(choices.body.some((c) => c.id === stranger.id), false, 'another group is not offered');

    assert.equal((await as(admin).put(`/employees/${staff.id}`, { managerId: peakBoss.id })).status, 200);
    assert.equal(store.approvals.people.managerOf(staffUser.id, a.id), peakUser.id);
    assert.ok(teamOf(store, a.id, peakUser.id).has(staffUser.id));
    const bad = await as(admin).put(`/employees/${staff.id}`, { managerId: stranger.id });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.code, 'MANAGER_NOT_IN_GROUP');
    assert.equal((await as(admin).put(`/employees/${staff.id}`, { managerId: staff.id })).status, 400, 'nobody manages themselves');
    assert.equal((await as(admin).put(`/employees/${staff.id}`, { managerId: null })).status, 200, 'the manager can be cleared');
    assert.equal((await as(store.getUserById(staffUser.id)).get(`/companies/${a.id}/manager-choices`)).status, 403, 'staff do not list everyone');
  });

  test(`an ended manager no longer receives requests (${engine})`, async () => {
    const { store, a, staffUser, boss } = setup(engine);
    store.updateEmployee(boss.id, { status: 'Terminated' });
    assert.equal(store.approvals.people.managerOf(staffUser.id, a.id), null);
  });
}
