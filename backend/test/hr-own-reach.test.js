const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/**
 * Owner 2026-12-12: an ordinary employee sees only their own HR record and
 * leave (My HR); the staff list, other people's records and balances, and
 * everyone's leave are for management. Approvers see the reason written on
 * a leave or permission request.
 */
let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-hrreach-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const co = store.createCompany({ name: 'Alpha' });
  const mk = (role) => store.createUser({ name: `u${++seq}`, email: `u${seq}@reach.test`, password: 'x', role, companyIds: [co.id], companyRoles: [{ companyId: co.id, role }] });
  const as = (u) => ({ get: (url) => request(server).get(url).set('Authorization', `Bearer ${store.issueToken(u.id)}`) });
  const manager = mk('Manager');
  const staff = mk('Employee');
  const me = store.createEmployee({ companyId: co.id, userId: staff.id, name: 'Sara' });
  const other = store.createEmployee({ companyId: co.id, name: 'Omar' });
  const type = store.createLeaveType({ companyId: co.id, name: 'Annual', paid: true });
  store.createLeaveRequest({ companyId: co.id, employeeId: me.id, leaveTypeId: type.id, startDate: '2026-03-01', endDate: '2026-03-02', days: 2, status: 'Pending', reason: 'Wedding' });
  store.createLeaveRequest({ companyId: co.id, employeeId: other.id, leaveTypeId: type.id, startDate: '2026-04-01', endDate: '2026-04-02', days: 2, status: 'Approved' });
  return { store, co, manager, staff, me, other, as };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`an employee sees only their own HR record and leave (${engine})`, async () => {
    const { co, manager, staff, me, other, as } = setup(engine);
    const list = await as(staff).get(`/companies/${co.id}/employees`);
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.map((e) => e.id), [me.id]);
    assert.equal((await as(staff).get(`/employees/${me.id}`)).status, 200);
    assert.equal((await as(staff).get(`/employees/${other.id}`)).status, 403);
    assert.equal((await as(staff).get(`/employees/${other.id}/leave-balance`)).status, 403);
    assert.equal((await as(staff).get(`/employees/${me.id}/leave-balance`)).status, 200);
    const leave = await as(staff).get(`/companies/${co.id}/leave-requests`);
    assert.deepEqual(leave.body.map((r) => r.employeeId), [me.id]);
    const search = await as(staff).get(`/companies/${co.id}/search?q=Omar`);
    assert.ok(!JSON.stringify(search.body).includes(other.id), JSON.stringify(search.body));
    const perms = await as(staff).get(`/me/permissions?companyId=${co.id}`);
    const grant = (perms.body.grants ?? []).find((g) => g.key === 'hr.view');
    assert.equal(grant?.scope, 'own', JSON.stringify(grant));

    // Management still sees everyone.
    assert.equal((await as(manager).get(`/companies/${co.id}/employees`)).body.length, 2);
    assert.equal((await as(manager).get(`/companies/${co.id}/leave-requests`)).body.length, 2);
    assert.equal((await as(manager).get(`/employees/${other.id}`)).status, 200);
  });
}
