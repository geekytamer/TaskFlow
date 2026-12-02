const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-myhr-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [group, a, b] = ['Group', 'A', 'B'].map((name) => store.createCompany({ name }));
  for (const x of [a, b]) store.setCompanyParent(x.id, group.id, null);
  const mk = (cos, role = 'Employee') => store.createUser({ name: `u${++seq}`, email: `u${seq}@myhr.test`, password: 'x', role, companyIds: cos.map((x) => x.id), companyRoles: cos.map((x) => ({ companyId: x.id, role })) });
  const call = (u, method, url) => request(server)[method](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
  return { store, group, a, b, mk, call };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`an employee reads their own attendance, without HR rights (${engine})`, async () => {
    const { store, group, a, b, mk, call } = setup(engine);
    const heba = mk([group, a, b]);
    const other = mk([b]);
    const mine = store.createEmployee({ companyId: b.id, name: 'Heba', userId: heba.id });
    const theirs = store.createEmployee({ companyId: b.id, name: 'Other', userId: other.id });
    store.upsertAttendance({ companyId: b.id, employeeId: mine.id, date: '2026-11-03', status: 'present', hours: 8 });
    store.upsertAttendance({ companyId: b.id, employeeId: mine.id, date: '2026-10-03', status: 'absent' });
    store.upsertAttendance({ companyId: b.id, employeeId: theirs.id, date: '2026-11-03', status: 'present', hours: 8 });

    // Plain employees may not read the company's attendance.
    assert.equal((await call(heba, 'get', `/companies/${b.id}/attendance`)).status, 403);

    const res = await call(heba, 'get', '/me/attendance?from=2026-11-01&to=2026-11-30');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.records.length, 1);
    const r = res.body.records[0];
    assert.equal(r.companyId, b.id);
    assert.equal(r.companyName, 'B');
    assert.deepEqual(r.days.map((d) => [d.date, d.status, d.hours]), [['2026-11-03', 'present', 8]], 'only mine, only in range');

    assert.equal((await call(heba, 'get', '/me/attendance?from=2026-12-01&to=2026-11-01')).status, 400);
    assert.equal((await call(heba, 'get', '/me/attendance?from=2024-01-01&to=2026-11-01')).status, 400);
    assert.equal((await call(heba, 'get', '/me/attendance?from=yesterday')).status, 400);
  });

  test(`an employee reads their own payslips on approved runs only (${engine})`, async () => {
    const { store, a, b, mk, call } = setup(engine);
    const me = mk([a, b]);
    const other = mk([a]);
    const mine = store.createEmployee({ companyId: a.id, name: 'Me', userId: me.id, basicSalary: 900, allowances: 100, deductions: 50 });
    store.createEmployee({ companyId: a.id, name: 'Other', userId: other.id, basicSalary: 2000 });
    const nov = store.createPayrollRun(a.id, '2026-11');
    store.createPayrollRun(a.id, '2026-12'); // a draft: not shown yet
    store.db.prepare("UPDATE payroll_runs SET status = 'approved' WHERE id = ?").run(nov.id);

    // Plain employees may not read the company's payroll runs.
    assert.equal((await call(me, 'get', `/companies/${a.id}/payroll-runs`)).status, 403);

    const res = await call(me, 'get', '/me/payslips');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.records.length, 1);
    const r = res.body.records[0];
    assert.equal(r.companyId, a.id);
    assert.equal(typeof r.currency, 'string');
    assert.equal(r.payslips.length, 1, 'only the approved run, only mine');
    assert.deepEqual([r.payslips[0].period, r.payslips[0].status, r.payslips[0].net], ['2026-11', 'approved', 950]);

    // Payroll switched off there: nothing shown.
    store.updateCompany(a.id, { disabledModules: ['payroll'] });
    assert.deepEqual((await call(me, 'get', '/me/payslips')).body.records, []);
    store.updateCompany(a.id, { disabledModules: [] });
    // An ended employment: nothing shown.
    store.updateEmployee(mine.id, { status: 'Terminated' });
    assert.deepEqual((await call(me, 'get', '/me/payslips')).body.records, []);
    assert.deepEqual((await call(me, 'get', '/me/attendance')).body.records, []);
    void b;
  });
}
