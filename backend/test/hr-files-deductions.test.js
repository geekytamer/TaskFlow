const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { payDeduction, DEFAULT_RULES } = require('../dist/hr/attendance-calc');
const { markCurrent } = require('../dist/hr/employee-files');
const { makeTmpDir } = require('./helpers/tmp');

const PDF = Buffer.from('%PDF-1.4 a passport scan').toString('base64');
const TODAY = new Date().toISOString().slice(0, 10);
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

// ─── Pure parts ──────────────────────────────────────────────────────────────

test('the newest approved file of a kind is current; certificates are all current; pending never', () => {
  const f = (id, fileType, issuedOn, status = 'approved') => ({ id, fileType, issuedOn, status, createdAt: '2026-01-01T00:00:00Z' });
  const marked = markCurrent([
    f('old', 'passport', '2020-01-01'), f('new', 'passport', '2025-01-01'), f('sent', 'passport', '2026-06-01', 'pending'),
    f('c1', 'certificate', '2019-01-01'), f('c2', 'certificate', '2021-01-01'),
  ]);
  assert.deepEqual(marked.filter((x) => x.current).map((x) => x.id).sort(), ['c1', 'c2', 'new']);
});

test('a deduction: absent days at a day\'s pay, late and early minutes at a minute\'s pay; nothing when off', () => {
  const totals = { workDays: 22, absent: 2, lateMinutes: 60, earlyMinutes: 30 };
  const on = { ...DEFAULT_RULES, deductAbsence: true, deductLateEarly: true };
  const d = payDeduction(on, totals, 330, 480);
  assert.equal(d.dayPay, 11);
  assert.equal(d.amount, Math.round((22 + 90 * 11 / 480) * 1000) / 1000);
  assert.equal(payDeduction({ ...on, dayDivisor: 'workdays' }, totals, 330, 480).dayPay, 15);
  assert.equal(payDeduction(DEFAULT_RULES, totals, 330, 480).amount, 0, 'the company deducts nothing by default');
  assert.equal(payDeduction(on, { ...totals, absent: 40 }, 330, 480).amount, 330, 'never more than the pay');
});

// ─── Over HTTP ───────────────────────────────────────────────────────────────

let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-hrfiles-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const co = store.createCompany({ name: 'Co' });
  const mk = (role) => store.createUser({ name: `${role}${++seq}`, email: `${role}${seq}@hrfiles.test`, password: 'x', role, companyIds: [co.id], companyRoles: [{ companyId: co.id, role }] });
  const auth = (u) => ({ Authorization: `Bearer ${store.issueToken(u.id)}` });
  const as = (u) => ({
    get: (url) => request(server).get(url).set(auth(u)),
    post: (url, body) => request(server).post(url).set(auth(u)).send(body ?? {}),
    put: (url, body) => request(server).put(url).set(auth(u)).send(body ?? {}),
    del: (url) => request(server).delete(url).set(auth(u)),
  });
  const notes = (u) => store.listNotifications(u.id).filter((n) => n.type === 'employee_file');
  return { store, co, mk, as, notes };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`a person sends a file; it waits for HR, then counts; nobody else sees it (${engine})`, async () => {
    const { store, co, mk, as, notes } = setup(engine);
    const hr = mk('Manager');
    const staff = mk('Employee');
    const colleague = mk('Employee');
    const me = store.createEmployee({ companyId: co.id, name: 'Sara', status: 'Active', userId: staff.id });
    store.createEmployee({ companyId: co.id, name: 'Other', status: 'Active', userId: colleague.id });

    const bad = await as(staff).post('/me/employee-files', { employeeId: me.id, fileType: 'passport', fileName: 'p.pdf' });
    assert.equal(bad.status, 400, 'a file needs its bytes');
    const sent = await as(staff).post('/me/employee-files', {
      employeeId: me.id, fileType: 'passport', fileName: 'passport.pdf', mimeType: 'application/pdf', contentBase64: PDF, number: 'P123', expiresOn: inDays(400),
    });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.deepEqual([sent.body.status, sent.body.current, sent.body.sentBySelf], ['pending', false, true]);
    assert.equal(notes(hr).length, 1, 'HR is told there is a file to review');

    // Pending changes nothing: the passport is still missing.
    const overview = await as(hr).get(`/companies/${co.id}/employee-files`);
    assert.equal(overview.status, 200, JSON.stringify(overview.body));
    const sara = overview.body.find((p) => p.employeeId === me.id);
    assert.deepEqual([sara.pending, sara.missing], [1, ['contract', 'passport', 'id_card']]);

    // Only HR with ID fields, and the person, see the files.
    assert.equal((await as(staff).get(`/employees/${me.id}/files`)).status, 200);
    assert.equal((await as(colleague).get(`/employees/${me.id}/files`)).status, 403);
    assert.equal((await as(colleague).get(`/employee-files/${sent.body.id}/content`)).status, 403);
    assert.equal((await as(colleague).get(`/companies/${co.id}/employee-files`)).status, 403);
    assert.equal((await as(colleague).get(`/me/employee-files/${sent.body.id}/content`)).status, 404);
    assert.equal((await as(staff).put(`/employee-files/${sent.body.id}/review`, { status: 'approved' })).status, 403, 'nobody approves their own file');
    const own = await as(staff).get(`/me/employee-files/${sent.body.id}/content`);
    assert.equal(own.status, 200);
    assert.equal(own.headers['content-type'], 'application/pdf');

    const approved = await as(hr).put(`/employee-files/${sent.body.id}/review`, { status: 'approved' });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.deepEqual([approved.body.status, approved.body.current], ['approved', true]);
    assert.equal(notes(staff).length, 1, 'the person is told');
    assert.equal((await as(hr).put(`/employee-files/${sent.body.id}/review`, { status: 'rejected' })).status, 409);
    assert.equal((await as(staff).del(`/me/employee-files/${sent.body.id}`)).status, 409, 'an approved file is HR\'s to remove');

    // HR adds a newer passport: it counts at once; the older one stays as history.
    const renewed = await as(hr).post(`/employees/${me.id}/files`, { fileType: 'passport', fileName: 'new.pdf', contentBase64: PDF, issuedOn: TODAY, expiresOn: inDays(20) });
    assert.equal(renewed.status, 201, JSON.stringify(renewed.body));
    assert.equal(renewed.body.status, 'approved');
    const list = (await as(hr).get(`/employees/${me.id}/files`)).body;
    assert.deepEqual(list.map((f) => [f.fileName, f.current]), [['new.pdf', true], ['passport.pdf', false]]);
    assert.equal((await as(staff).post(`/employees/${me.id}/files`, { fileType: 'cv', fileName: 'cv.pdf', contentBase64: PDF })).status, 403);

    // Expiring in 20 days: HR and the person are reminded, once.
    const before = [notes(hr).length, notes(staff).length];
    store.employeeFiles.sweepExpiry();
    store.employeeFiles.sweepExpiry();
    assert.deepEqual([notes(hr).length, notes(staff).length], [before[0] + 1, before[1] + 1]);

    // A file sent and taken back.
    const cv = await as(staff).post('/me/employee-files', { employeeId: me.id, fileType: 'cv', fileName: 'cv.pdf', contentBase64: PDF });
    assert.equal((await as(staff).del(`/me/employee-files/${cv.body.id}`)).status, 204);
    const mine = (await as(staff).get('/me/employee-files')).body.records[0].files;
    assert.deepEqual(mine.map((f) => f.fileName).sort(), ['new.pdf', 'passport.pdf']);
    assert.equal(mine[0].content, undefined, 'lists never carry the bytes');
  });

  test(`payroll: attendance suggests a deduction, payroll applies it, net follows (${engine})`, async () => {
    const { store, co, mk, as } = setup(engine);
    const hr = mk('Manager');
    const staff = mk('Employee');
    const e = store.createEmployee({ companyId: co.id, name: 'Ali', status: 'Active', basicSalary: 330, allowances: 70, deductions: 10, hireDate: '2020-01-01' });
    // November 2026: two days absent by hand, a day 60 minutes late from the device.
    store.upsertAttendance({ companyId: co.id, employeeId: e.id, date: '2026-11-01', status: 'absent' });
    store.upsertAttendance({ companyId: co.id, employeeId: e.id, date: '2026-11-02', status: 'absent' });
    store.db.prepare(`INSERT INTO attendance (id, companyId, employeeId, date, status, hours, createdAt, firstIn, lastOut, punchCount, source)
      VALUES ('dev1', ?, ?, '2026-11-03', 'present', 7, ?, '09:00', '17:00', 2, 'device')`).run(co.id, e.id, new Date().toISOString());

    // Off by default: no suggestion.
    const plain = await as(hr).post(`/companies/${co.id}/payroll-runs`, { period: '2026-10' });
    assert.equal(plain.status, 201, JSON.stringify(plain.body));
    assert.equal(plain.body.payslips[0].attendanceSuggested, undefined);

    const rules = await as(hr).put(`/companies/${co.id}/attendance-settings`, { deductAbsence: true, deductLateEarly: true });
    assert.equal(rules.status, 200, JSON.stringify(rules.body));
    assert.equal((await as(hr).put(`/companies/${co.id}/attendance-settings`, { payBasis: 'net' })).status, 400);

    const run = await as(hr).post(`/companies/${co.id}/payroll-runs`, { period: '2026-11' });
    assert.equal(run.status, 201, JSON.stringify(run.body));
    const slip = run.body.payslips[0];
    const want = Math.round((2 * 11 + 60 * 11 / 480) * 1000) / 1000;
    assert.equal(slip.attendanceSuggested, want);
    assert.deepEqual([slip.attendanceDetail.absentDays, slip.attendanceDetail.lateMinutes], [2, 60]);
    assert.equal(slip.net, 390, 'a suggestion is not taken until applied');

    assert.equal((await as(staff).put(`/payroll-runs/${run.body.id}/attendance-deductions`, { all: 'suggested' })).status, 403);
    const applied = await as(hr).put(`/payroll-runs/${run.body.id}/attendance-deductions`, { all: 'suggested' });
    assert.equal(applied.status, 200, JSON.stringify(applied.body));
    assert.equal(applied.body.payslips[0].attendanceApplied, want);
    assert.equal(applied.body.payslips[0].deductions, Math.round((10 + want) * 1000) / 1000);
    assert.equal(applied.body.payslips[0].net, Number((400 - 10 - want).toFixed(2)));

    // Payroll may change it by hand, or take it off again.
    const edited = await as(hr).put(`/payroll-runs/${run.body.id}/attendance-deductions`, { payslips: [{ payslipId: slip.id, amount: 5 }] });
    assert.deepEqual([edited.body.payslips[0].deductions, edited.body.payslips[0].net], [15, 385]);
    assert.equal((await as(hr).put(`/payroll-runs/${run.body.id}/attendance-deductions`, { payslips: [{ payslipId: slip.id, amount: 1000 }] })).status, 400);
    const cleared = await as(hr).put(`/payroll-runs/${run.body.id}/attendance-deductions`, { all: null });
    assert.deepEqual([cleared.body.payslips[0].attendanceApplied, cleared.body.payslips[0].net], [undefined, 390]);

    // An approved permission later: refreshed, the late hour is excused.
    store.db.prepare(`INSERT INTO attendance_permissions (id, companyId, employeeId, date, kind, time, status, createdAt, updatedAt)
      VALUES ('perm1', ?, ?, '2026-11-03', 'late', '09:00', 'Approved', ?, ?)`).run(co.id, e.id, new Date().toISOString(), new Date().toISOString());
    const refreshed = await as(hr).post(`/payroll-runs/${run.body.id}/attendance-refresh`);
    assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
    assert.equal(refreshed.body.payslips[0].attendanceSuggested, 22);

    // Once approved, nothing changes.
    await as(hr).put(`/payroll-runs/${run.body.id}/status`, { status: 'approved' });
    assert.equal((await as(hr).put(`/payroll-runs/${run.body.id}/attendance-deductions`, { all: 'suggested' })).status, 409);
  });
}
