const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-myleave-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [group, a, b] = ['Group', 'A', 'B'].map((name) => store.createCompany({ name }));
  for (const x of [a, b]) store.setCompanyParent(x.id, group.id, null);
  const mk = (cos, role = 'Employee') => store.createUser({ name: `u${++seq}`, email: `u${seq}@leave.test`, password: 'x', role, companyIds: cos.map((x) => x.id), companyRoles: cos.map((x) => ({ companyId: x.id, role })) });
  const call = (u, method, url, body) => {
    const r = request(server)[method](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
    return body ? r.send(body) : r;
  };
  return { store, group, a, b, mk, call };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`an employee asks for their own leave, without HR rights (${engine})`, async () => {
    const { store, group, a, b, mk, call } = setup(engine);
    // Works for the whole group, registered (and paid) in B.
    const heba = mk([group, a, b]);
    const record = store.createEmployee({ companyId: b.id, name: 'Heba', userId: heba.id });
    store.updateEmployee(record.id, { annualLeaveAllowance: 30 });
    const annual = store.createLeaveType({ companyId: b.id, name: 'Annual', paid: true });

    const mine = await call(heba, 'get', '/me/leave');
    assert.equal(mine.status, 200, JSON.stringify(mine.body));
    assert.equal(mine.body.records.length, 1);
    const r = mine.body.records[0];
    assert.equal(r.employeeId, record.id);
    assert.equal(r.companyId, b.id);
    assert.equal(r.companyName, 'B');
    assert.equal(r.balance.remaining, 30);
    assert.deepEqual(r.leaveTypes.map((t) => t.name), ['Annual']);
    assert.equal(r.salary, undefined, 'nothing of the HR file beyond leave');

    const made = await call(heba, 'post', '/me/leave-requests', { employeeId: record.id, leaveTypeId: annual.id, startDate: '2026-12-20', endDate: '2026-12-22', status: 'Approved', reason: 'Family' });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal(made.body.status, 'Pending', 'an employee never approves their own leave');
    assert.equal(made.body.companyId, b.id);
    const after = await call(heba, 'get', '/me/leave');
    assert.equal(after.body.records[0].requests.length, 1);
    assert.equal(after.body.records[0].balance.pending, 3);
  });

  test(`only their own record, a live one, and a leave type of its company (${engine})`, async () => {
    const { store, a, b, mk, call } = setup(engine);
    const me = mk([a]);
    const other = mk([a]);
    const otherRecord = store.createEmployee({ companyId: a.id, name: 'Other', userId: other.id });
    assert.equal((await call(me, 'post', '/me/leave-requests', { employeeId: otherRecord.id, startDate: '2026-12-20', endDate: '2026-12-21' })).status, 404);
    assert.equal(store.listLeaveRequests(a.id).length, 0);

    // No record linked yet: nothing to ask on.
    assert.deepEqual((await call(me, 'get', '/me/leave')).body.records, []);

    const mine = store.createEmployee({ companyId: a.id, name: 'Me', userId: me.id });
    const foreignType = store.createLeaveType({ companyId: b.id, name: 'Elsewhere', paid: true });
    assert.equal((await call(me, 'post', '/me/leave-requests', { employeeId: mine.id, leaveTypeId: foreignType.id, startDate: '2026-12-20', endDate: '2026-12-21' })).status, 400);
    assert.equal((await call(me, 'post', '/me/leave-requests', { employeeId: mine.id, startDate: '2026-12-22', endDate: '2026-12-20' })).status, 400);

    store.updateEmployee(mine.id, { status: 'Terminated' });
    assert.equal((await call(me, 'post', '/me/leave-requests', { employeeId: mine.id, startDate: '2026-12-20', endDate: '2026-12-21' })).status, 404);
    assert.deepEqual((await call(me, 'get', '/me/leave')).body.records, []);
  });

  test(`not where HR is switched off, the person left, or the group has no register (${engine})`, async () => {
    const { store, group, a, b, mk, call } = setup(engine);
    const me = mk([group, a, b]);
    const inA = store.createEmployee({ companyId: a.id, name: 'Me', userId: me.id });
    const ask = () => call(me, 'post', '/me/leave-requests', { employeeId: inA.id, startDate: '2026-12-20', endDate: '2026-12-21' });
    store.updateCompany(a.id, { disabledModules: ['hr'] });
    assert.equal((await ask()).status, 404);
    assert.deepEqual((await call(me, 'get', '/me/leave')).body.records, []);
    store.updateCompany(a.id, { disabledModules: [] });
    store.updateUser(me.id, { companyIds: [group.id, b.id], companyRoles: [group, b].map((x) => ({ companyId: x.id, role: 'Employee' })) });
    assert.equal((await ask()).status, 404, 'no longer a member there');
    const inGroup = store.createEmployee({ companyId: group.id, name: 'Me', userId: me.id });
    store.setCompanyUmbrella(group.id, true);
    assert.equal((await call(me, 'post', '/me/leave-requests', { employeeId: inGroup.id, startDate: '2026-12-20', endDate: '2026-12-21' })).status, 404);
    assert.equal(store.listLeaveRequests(a.id).length + store.listLeaveRequests(group.id).length, 0);
  });

  test(`deciding stays with HR and approvers (${engine})`, async () => {
    const { store, a, mk, call } = setup(engine);
    const me = mk([a]);
    const mine = store.createEmployee({ companyId: a.id, name: 'Me', userId: me.id });
    const made = await call(me, 'post', '/me/leave-requests', { employeeId: mine.id, startDate: '2026-12-20', endDate: '2026-12-21' });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal((await call(me, 'put', `/leave-requests/${made.body.id}/status`, { status: 'Approved' })).status, 403);
  });
}
