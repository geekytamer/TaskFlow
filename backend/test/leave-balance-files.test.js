const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/** Leave that does not use up the annual balance, and the excuse attached to a request (owner 2026-12-13). */

let seq = 0;
const b64 = (s) => Buffer.from(s).toString('base64');
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-leavefiles-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const co = store.createCompany({ name: 'Co' });
  const mk = (role = 'Employee') => store.createUser({ name: `u${++seq}`, email: `u${seq}@leavefiles.test`, password: 'x', role, companyIds: [co.id], companyRoles: [{ companyId: co.id, role }] });
  const call = (u, method, url, body) => {
    const r = request(server)[method](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
    return body ? r.send(body) : r;
  };
  return { store, co, mk, call };
};

test('sick and special leave start out of the balance; unpaid never uses it; the choice can be changed', () => {
  const { store, co } = setup('legacy');
  const t = (name, paid) => store.createLeaveType({ companyId: co.id, name, paid });
  assert.equal(t('العتيادية', true).deductsBalance, true);
  assert.equal(t('المرضية', true).deductsBalance, false);
  assert.equal(t('خاصة', true).deductsBalance, false);
  assert.equal(t('Sick leave', true).deductsBalance, false);
  assert.equal(t('Unpaid', false).deductsBalance, false);
  const chosen = store.createLeaveType({ companyId: co.id, name: 'Hajj', paid: true, deductsBalance: false });
  assert.equal(chosen.deductsBalance, false);
  assert.equal(store.updateLeaveType(chosen.id, { deductsBalance: true }).deductsBalance, true);
  assert.equal(store.updateLeaveType(chosen.id, { name: 'Hajj 2' }).deductsBalance, true, 'kept when not sent');
});

for (const engine of ['legacy', 'v2']) {
  test(`only leave of a type that uses the balance is taken from it (${engine})`, async () => {
    const { store, co, mk, call } = setup(engine);
    const admin = mk('Admin');
    const made = await call(admin, 'post', `/companies/${co.id}/leave-types`, { name: 'Exam', paid: true, deductsBalance: false });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal(made.body.deductsBalance, false);
    const annual = store.createLeaveType({ companyId: co.id, name: 'Annual', paid: true });
    const sick = store.createLeaveType({ companyId: co.id, name: 'المرضية', paid: true });
    const emp = store.createEmployee({ companyId: co.id, name: 'E' });
    store.updateEmployee(emp.id, { annualLeaveAllowance: 30 });
    const year = new Date().getFullYear();
    const ask = (leaveTypeId, from, to) => store.createLeaveRequest({ companyId: co.id, employeeId: emp.id, leaveTypeId, startDate: `${year}-${from}`, endDate: `${year}-${to}`, status: 'Approved' });
    ask(annual.id, '03-01', '03-03');
    ask(sick.id, '04-01', '04-05');
    ask(made.body.id, '05-01', '05-02');
    const balance = store.getLeaveBalance(emp.id, year);
    assert.equal(balance.used, 3, 'only the annual days');
    assert.equal(balance.remaining, 27);
    const turned = await call(admin, 'put', `/leave-types/${sick.id}`, { deductsBalance: true });
    assert.equal(turned.status, 200);
    assert.equal(store.getLeaveBalance(emp.id, year).used, 8);
  });

  test(`a sick note goes with the request and is seen only by the person, its approvers and HR (${engine})`, async () => {
    const { store, co, mk, call } = setup(engine);
    const admin = mk('Admin');
    const me = mk('Employee');
    const colleague = mk('Employee');
    const record = store.createEmployee({ companyId: co.id, name: 'Me', userId: me.id });
    store.createEmployee({ companyId: co.id, name: 'Colleague', userId: colleague.id });
    const sick = store.createLeaveType({ companyId: co.id, name: 'المرضية', paid: true });
    const note = { fileName: 'sick-note.pdf', mimeType: 'application/pdf', contentBase64: b64('%PDF sick') };

    const made = await call(me, 'post', '/me/leave-requests', { employeeId: record.id, leaveTypeId: sick.id, startDate: '2026-12-20', endDate: '2026-12-21', file: note });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal(made.body.file.fileName, 'sick-note.pdf');
    const id = made.body.id;
    const mine = await call(me, 'get', '/me/leave');
    assert.equal(mine.body.records[0].requests[0].fileName, 'sick-note.pdf');
    const listed = await call(admin, 'get', `/companies/${co.id}/leave-requests`);
    assert.equal(listed.body.find((r) => r.id === id).fileName, 'sick-note.pdf');

    const open = async (u) => call(u, 'get', `/leave-requests/${id}/file`).buffer(true).parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });
    const byMe = await open(me);
    assert.equal(byMe.status, 200);
    assert.equal(byMe.body.toString(), '%PDF sick');
    assert.equal((await open(admin)).status, 200, 'HR');
    assert.equal((await open(colleague)).status, 404, 'a colleague never');

    // The person replaces it while it waits; not once decided. HR still can.
    const again = await call(me, 'put', `/leave-requests/${id}/file`, { fileName: 'note-2.jpg', mimeType: 'image/jpeg', contentBase64: b64('jpg') });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(store.leaveFiles.info(id).fileName, 'note-2.jpg');
    assert.equal((await call(colleague, 'put', `/leave-requests/${id}/file`, note)).status, 404);
    store.setLeaveRequestStatus(id, 'Approved', { name: 'HR' });
    assert.equal((await call(me, 'put', `/leave-requests/${id}/file`, note)).status, 403);
    assert.equal((await call(admin, 'put', `/leave-requests/${id}/file`, note)).status, 200);
    assert.equal((await call(admin, 'delete', `/leave-requests/${id}/file`)).status, 204);
    assert.equal((await open(me)).status, 404, 'nothing attached');

    // The file goes with its request.
    store.leaveFiles.put({ id, companyId: co.id }, { fileName: 'x.pdf', content: Buffer.from('x') }, {});
    store.deleteLeaveRequest(id);
    assert.equal(store.leaveFiles.info(id), undefined);
  });
}
