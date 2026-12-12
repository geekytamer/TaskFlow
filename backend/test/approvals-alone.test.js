const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/**
 * Owner 2026-12-12: leave goes to the person's manager, then HR; HR may
 * approve (or reject) the whole request alone, and a rejection carries its
 * reason back to the leave.
 */
let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-alone-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const co = store.createCompany({ name: 'Co' });
  const mk = (role) => store.createUser({ name: `${role}${++seq}`, email: `${role}${seq}@alone.test`, password: 'x', role, companyIds: [co.id], companyRoles: [{ companyId: co.id, role }] });
  const as = (u) => ({
    post: (url, body) => request(server).post(url).set('Authorization', `Bearer ${store.issueToken(u.id)}`).send(body ?? {}),
    put: (url, body) => request(server).put(url).set('Authorization', `Bearer ${store.issueToken(u.id)}`).send(body ?? {}),
    get: (url) => request(server).get(url).set('Authorization', `Bearer ${store.issueToken(u.id)}`),
  });
  const admin = mk('Admin');
  const boss = mk('Employee');
  const hr = mk('Employee');
  const other = mk('Manager');
  const staff = mk('Employee');
  const bossRec = store.createEmployee({ companyId: co.id, name: 'Boss', userId: boss.id });
  const me = store.createEmployee({ companyId: co.id, name: 'Sara', userId: staff.id, managerId: bossRec.id, annualLeaveAllowance: 30 });
  return { server, store, co, admin, boss, hr, other, staff, me, as };
};
const ask = async (w, start) => {
  const res = await w.as(w.staff).post('/me/leave-requests', { employeeId: w.me.id, startDate: start, endDate: start, reason: 'Family' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.id;
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`manager then HR; HR may decide alone; a rejection carries its reason (${engine})`, async () => {
    const w = setup(engine);
    const policy = await w.as(w.admin).put(`/companies/${w.co.id}/approvals/policies/leave_request`, {
      steps: [{ approvers: [{ kind: 'manager' }], need: 'any' }, { approvers: [{ kind: 'user', id: w.hr.id }], need: 'any', alone: true }],
    });
    assert.equal(policy.status, 200, JSON.stringify(policy.body));
    const read = await w.as(w.admin).get(`/companies/${w.co.id}/approvals/policies`);
    assert.ok(JSON.stringify(read.body).includes('"alone":true'), 'the setting is kept');

    // The full chain: manager, then HR.
    const a = await ask(w, '2026-03-01');
    assert.ok((await w.as(w.other).post(`/approvals/leave_request/${a}/decision`, { decision: 'approve' })).status >= 400, 'not on the chain');
    assert.equal((await w.as(w.boss).post(`/approvals/leave_request/${a}/decision`, { decision: 'approve' })).status, 200);
    assert.equal(w.store.getLeaveRequestById(a).status, 'Pending', 'waits for HR');
    assert.equal((await w.as(w.hr).post(`/approvals/leave_request/${a}/decision`, { decision: 'approve' })).status, 200);
    assert.equal(w.store.getLeaveRequestById(a).status, 'Approved');

    // HR alone, before the manager.
    const b = await ask(w, '2026-04-01');
    const alone = await w.as(w.hr).post(`/approvals/leave_request/${b}/decision`, { decision: 'approve' });
    assert.equal(alone.status, 200, JSON.stringify(alone.body));
    assert.equal(w.store.getLeaveRequestById(b).status, 'Approved');
    assert.ok(w.store.approvals.steps('leave_request', b).every((s) => s.status === 'approved'));
    assert.ok((await w.as(w.boss).post(`/approvals/leave_request/${b}/decision`, { decision: 'approve' })).status >= 400, 'nothing left for the manager');

    // HR rejects alone, with a reason the employee sees.
    const c = await ask(w, '2026-05-01');
    const no = await w.as(w.hr).post(`/approvals/leave_request/${c}/decision`, { decision: 'reject', note: 'Busy season' });
    assert.equal(no.status, 200, JSON.stringify(no.body));
    const leave = w.store.getLeaveRequestById(c);
    assert.equal(leave.status, 'Rejected');
    assert.equal(leave.reviewNote, 'Busy season');
    const mine = await w.as(w.staff).get('/me/leave');
    assert.ok(JSON.stringify(mine.body).includes('Busy season'), 'My HR shows why');
    w.server.close();
  });
}
