const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/**
 * Moving a person to another company of the group: the old employment ends
 * on the date, a new one opens with the same person, pay and login, and this
 * year's leave and their files go with them so the balance carries over.
 */
let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-transfer-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [group, a, b, outside] = ['Group', 'Alpha', 'Beta', 'Outside'].map((name) => store.createCompany({ name }));
  for (const x of [a, b]) store.setCompanyParent(x.id, group.id, null);
  const mk = (cos, role) => store.createUser({ name: `u${++seq}`, email: `u${seq}@transfer.test`, password: 'x', role, companyIds: cos.map((x) => x.id), companyRoles: cos.map((x) => ({ companyId: x.id, role })) });
  const as = (u) => ({
    post: (url, body) => request(server).post(url).set('Authorization', `Bearer ${store.issueToken(u.id)}`).send(body),
    get: (url) => request(server).get(url).set('Authorization', `Bearer ${store.issueToken(u.id)}`),
  });
  const admin = mk([group, a, b, outside], 'Admin');
  const staff = mk([group, a, b], 'Employee');
  const person = store.createEmployee({ companyId: a.id, userId: staff.id, name: 'Sara', jobTitle: 'Designer', basicSalary: 500, iban: 'OM00', annualLeaveAllowance: 30, hireDate: new Date('2024-02-01') });
  const annual = store.createLeaveType({ companyId: a.id, name: 'Annual', paid: true });
  const year = new Date().getFullYear();
  store.createLeaveRequest({ companyId: a.id, employeeId: person.id, leaveTypeId: annual.id, startDate: `${year}-01-05`, endDate: `${year}-01-09`, days: 5, status: 'Approved', reason: 'Family' });
  store.createLeaveRequest({ companyId: a.id, employeeId: person.id, leaveTypeId: annual.id, startDate: `${year - 1}-06-01`, endDate: `${year - 1}-06-02`, days: 2, status: 'Approved' });
  return { store, group, a, b, outside, admin, staff, person, as, annual, year };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`a person moves to a sister company with their pay, login, leave and files (${engine})`, async () => {
    const { store, a, b, admin, staff, person, as, year } = setup(engine);
    const file = await as(staff).post('/me/employee-files', { employeeId: person.id, fileType: 'cv', fileName: 'cv.pdf', contentBase64: Buffer.from('%PDF-1.4 x').toString('base64') });
    assert.equal(file.status, 201, JSON.stringify(file.body));

    const res = await as(admin).post(`/employees/${person.id}/transfer`, { companyId: b.id, date: `${year}-03-01` });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const old = store.getEmployeeById(person.id);
    assert.equal(old.status, 'Terminated');
    assert.equal(old.endDate.toISOString().slice(0, 10), `${year}-03-01`);
    const now = store.getEmployeeById(res.body.id);
    assert.equal(now.companyId, b.id);
    assert.equal(now.userId, staff.id, 'the login stays linked');
    assert.equal(now.status, 'Active');
    assert.equal(now.basicSalary, 500);
    assert.equal(now.iban, 'OM00');
    assert.equal(now.hireDate.toISOString().slice(0, 10), '2024-02-01', 'service keeps counting from the first hire');
    // This year's leave moves, so the balance carries over; last year's stays with the old employment.
    const balance = store.getLeaveBalance(now.id);
    assert.deepEqual({ allowance: balance.allowance, used: balance.used, remaining: balance.remaining }, { allowance: 30, used: 5, remaining: 25 });
    const moved = store.listLeaveRequests(b.id).filter((r) => r.employeeId === now.id);
    assert.equal(moved.length, 1);
    assert.equal(moved[0].reason, 'Family');
    const type = store.listLeaveTypes(b.id).find((t) => t.id === moved[0].leaveTypeId);
    assert.equal(type?.name, 'Annual', 'the leave type is matched (or made) by name in the new company');
    assert.equal(store.listLeaveRequests(a.id).filter((r) => r.employeeId === person.id).length, 1);
    // My HR follows the person to the new company, with their files.
    const mine = await as(staff).get('/me/employee-files');
    assert.equal(mine.status, 200);
    const record = mine.body.records.find((r) => r.employeeId === now.id || r.id === now.id) ?? mine.body.records[0];
    assert.ok(JSON.stringify(record).includes('cv.pdf'), JSON.stringify(mine.body));
  });

  test(`a transfer is refused when it should be (${engine})`, async () => {
    const { store, a, b, outside, admin, staff, person, as, annual, year } = setup(engine);
    const url = `/employees/${person.id}/transfer`;
    assert.equal((await as(staff).post(url, { companyId: b.id, date: `${year}-03-01` })).status, 403, 'staff cannot move people');
    assert.equal((await as(admin).post(url, { companyId: a.id, date: `${year}-03-01` })).status, 400, 'same company');
    assert.equal((await as(admin).post(url, { companyId: outside.id, date: `${year}-03-01` })).status, 400, 'another group');
    assert.equal((await as(admin).post(url, { companyId: b.id, date: 'soon' })).status, 400);
    store.createLeaveRequest({ companyId: a.id, employeeId: person.id, leaveTypeId: annual.id, startDate: `${year}-05-01`, endDate: `${year}-05-02`, days: 2, status: 'Pending' });
    const waiting = await as(admin).post(url, { companyId: b.id, date: `${year}-03-01` });
    assert.equal(waiting.status, 409);
    assert.equal(waiting.body.code, 'LEAVE_PENDING');
    assert.equal(store.getEmployeeById(person.id).status, 'Active', 'nothing changed');
    assert.equal(store.listEmployees(b.id).length, 0);
  });
}
