const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { workOutDays, DEFAULT_RULES } = require('../dist/hr/attendance-calc');
const { readDeviceReport, parsePeriod, punchesIn } = require('../dist/hr/device-report');
const { readXls } = require('../dist/hr/xls');
const { makeTmpDir } = require('./helpers/tmp');

// A device export (made with xlwt, names invented): a summary sheet that also
// carries employee numbers, the punch sheet for November 2026, and a sheet of
// 900 strings so the shared-string table runs over several CONTINUE records.
const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixtures', 'device-report.xls'));
const FILE = FIXTURE.toString('base64');

// ─── Reading the file ────────────────────────────────────────────────────────

test('the .xls reader reads every shared string, Arabic and Latin, across record breaks', () => {
  const extra = readXls(FIXTURE).find((s) => s.name === 'extra');
  for (let i = 0; i < 900; i++) {
    const want = i % 2 ? `سطر رقم ${i} للتجربة الطويلة جداً `.repeat(2) : `latin line number ${i} of the long test`;
    assert.equal(extra.rows[i][0], want, `row ${i}`);
  }
  assert.deepEqual([extra.rows[900][0], extra.rows[901][0], extra.rows[902][0]], ['النهاية', 42.5, 7]);
});

test('the device report: the punch sheet, not the summary; first and last punch per day', () => {
  const report = readDeviceReport(FIXTURE);
  assert.deepEqual([report.from, report.to], ['2026-11-01', '2026-11-30']);
  assert.deepEqual(report.people.map((p) => [p.deviceId, p.name]), [['101', 'Test One'], ['102', 'تجربة اثنان'], ['999', 'Stranger']]);
  assert.deepEqual(report.people[0].days['2026-11-01'], ['08:10', '12:00', '17:05', '17:06']);
  assert.deepEqual(report.people[0].days['2026-11-04'], ['08:05']);
  assert.throws(() => readDeviceReport(Buffer.from('not an excel file at all')), /Excel/);
});

test('periods and punches as the device writes them', () => {
  assert.deepEqual(parsePeriod('2024/01/01 ~ 01/31\t( smart hammar )'), { from: '2024-01-01', to: '2024-01-31' });
  assert.deepEqual(parsePeriod('2024/12/16 ~ 01/15'), { from: '2024-12-16', to: '2025-01-15' }, 'the end runs into the next year');
  assert.equal(parsePeriod('no dates here'), null);
  assert.deepEqual(punchesIn('17:02\n08:35\n08:35\n25:00\n'), ['08:35', '17:02'], 'sorted, once each, impossible times dropped');
});

// ─── Working out a month ────────────────────────────────────────────────────

// 2026-11-01 is a Sunday: Sun–Thu are working days.
const rec = (date, firstIn, lastOut, punchCount = 2) => ({ date, status: 'present', hours: 0, firstIn, lastOut, punchCount, source: 'device' });
const work = (over = {}) => workOutDays({
  from: '2026-11-01', to: '2026-11-07', rules: { ...DEFAULT_RULES, holidays: [] }, person: { mode: 'biometric' },
  records: [], leave: [], permissions: [], covered: [{ from: '2026-11-01', to: '2026-11-30' }], ...over,
});
const day = (r, date) => r.days.find((d) => d.date === date);

test('late past the grace counts from the start of the day; within the grace it is not late', () => {
  const r = work({ records: [rec('2026-11-01', '08:44', '17:00'), rec('2026-11-02', '08:50', '17:00')] });
  assert.equal(day(r, '2026-11-01').lateMinutes, 0);
  assert.equal(day(r, '2026-11-02').lateMinutes, 50);
  const fromGrace = work({ rules: { ...DEFAULT_RULES, holidays: [], lateFrom: 'grace' }, records: [rec('2026-11-02', '08:50', '17:00')] });
  assert.equal(day(fromGrace, '2026-11-02').lateMinutes, 5);
});

test('early leave, worked hours less the break, and the middle punches ignored', () => {
  const r = work({ records: [rec('2026-11-01', '08:00', '16:30', 4)] });
  const d = day(r, '2026-11-01');
  assert.equal(d.earlyMinutes, 30);
  assert.equal(d.workedMinutes, 8.5 * 60 - 60);
});

test('an approved permission excuses the late arrival or early leave it covers', () => {
  const records = [rec('2026-11-01', '10:00', '17:00'), rec('2026-11-02', '08:00', '14:00'), rec('2026-11-03', '11:00', '17:00')];
  const permissions = [
    { date: '2026-11-01', kind: 'late', time: '10:15' },
    { date: '2026-11-02', kind: 'early', time: '14:00' },
    { date: '2026-11-03', kind: 'late', time: '10:00' },
  ];
  const r = work({ records, permissions });
  assert.deepEqual([day(r, '2026-11-01').lateMinutes, day(r, '2026-11-01').excused], [0, true]);
  assert.deepEqual([day(r, '2026-11-02').earlyMinutes, day(r, '2026-11-02').excused], [0, true]);
  assert.equal(day(r, '2026-11-03').lateMinutes, 60, 'later than the permission: counted from its time');
  assert.equal(r.totals.excusedDays, 2);
});

test('absent only where a device report covered the day; leave, holidays and days off are not absences', () => {
  const r = work({
    rules: { ...DEFAULT_RULES, holidays: [{ date: '2026-11-03', name: 'National day' }] },
    leave: [{ from: '2026-11-04', to: '2026-11-04' }],
    covered: [{ from: '2026-11-01', to: '2026-11-01' }],
  });
  assert.equal(day(r, '2026-11-01').kind, 'absent');
  assert.equal(day(r, '2026-11-02').kind, 'nodata');
  assert.equal(day(r, '2026-11-03').kind, 'holiday');
  assert.equal(day(r, '2026-11-04').kind, 'leave');
  assert.equal(day(r, '2026-11-06').kind, 'off');
  assert.deepEqual([r.totals.absent, r.totals.leave, r.totals.holidays, r.totals.noData], [1, 1, 1, 2]);
});

test('field staff are present on every working day unless on leave; one punch needs review', () => {
  const field = work({ person: { mode: 'field' }, leave: [{ from: '2026-11-02', to: '2026-11-02' }] });
  assert.deepEqual([field.totals.present, field.totals.leave, field.totals.absent], [4, 1, 0]);
  const single = work({ records: [rec('2026-11-01', '08:05', '08:05', 1), rec('2026-11-02', '17:10', '17:10', 1)] });
  assert.deepEqual([day(single, '2026-11-01').kind, day(single, '2026-11-01').needsReview, day(single, '2026-11-01').lastOut], ['present', true, undefined]);
  assert.deepEqual([day(single, '2026-11-02').firstIn, day(single, '2026-11-02').lastOut, day(single, '2026-11-02').lateMinutes], [undefined, '17:10', 0], 'an afternoon punch is the departure');
});

test('own hours replace the company\'s; days before hiring are not counted', () => {
  const r = work({ person: { mode: 'biometric', start: '10:00', end: '19:00', workDays: [1, 2, 3, 4, 5], from: '2026-11-03' }, records: [rec('2026-11-03', '10:30', '19:00')] });
  assert.equal(day(r, '2026-11-02').kind, 'not_employed');
  assert.equal(day(r, '2026-11-03').lateMinutes, 0);
  assert.equal(day(r, '2026-11-01').kind, 'not_employed');
  assert.equal(day(r, '2026-11-06').kind, 'absent', 'Friday is a working day for this person');
});

test('a short weekday: Thursday ends at 14:00, so leaving then is not early; own hours keep theirs', () => {
  const rules = { ...DEFAULT_RULES, holidays: [], dayHours: { 4: { start: '08:00', end: '14:00' } } };
  const r = work({ rules, records: [rec('2026-11-05', '08:00', '14:00'), rec('2026-11-04', '08:00', '14:00')] });
  assert.equal(day(r, '2026-11-05').earlyMinutes, 0, 'Thursday 2026-11-05 ends at 14:00');
  assert.equal(day(r, '2026-11-04').earlyMinutes, 180, 'Wednesday still ends at 17:00');
  const field = work({ rules, person: { mode: 'field' } });
  assert.equal(day(field, '2026-11-05').workedMinutes, 6 * 60 - 60);
  const own = work({ rules, person: { mode: 'biometric', start: '08:00', end: '17:00', ownHours: true }, records: [rec('2026-11-05', '08:00', '14:00')] });
  assert.equal(day(own, '2026-11-05').earlyMinutes, 180, 'their own hours have no short day');
});

// ─── Over HTTP, on every permissions engine ─────────────────────────────────

let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-attdev-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const co = store.createCompany({ name: 'Co' });
  const mk = (role) => store.createUser({ name: `${role}${++seq}`, email: `${role}${seq}@attdev.test`, password: 'x', role, companyIds: [co.id], companyRoles: [{ companyId: co.id, role }] });
  const auth = (u) => ({ Authorization: `Bearer ${store.issueToken(u.id)}` });
  const as = (u) => ({
    get: (url) => request(server).get(url).set(auth(u)),
    post: (url, body) => request(server).post(url).set(auth(u)).send(body ?? {}),
    put: (url, body) => request(server).put(url).set(auth(u)).send(body ?? {}),
    del: (url) => request(server).delete(url).set(auth(u)),
  });
  return { server, store, co, mk, as };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`HR imports a device report: preview, link, write, keep hand-recorded days (${engine})`, async () => {
    const { server, store, co, mk, as } = setup(engine);
    const hr = mk('Manager');
    const staff = mk('Employee');
    const one = store.createEmployee({ companyId: co.id, name: 'One', status: 'Active' });
    const two = store.createEmployee({ companyId: co.id, name: 'Two', status: 'Active' });
    store.createEmployee({ companyId: co.id, name: 'Driver', status: 'Active', attendanceMode: 'field' });

    assert.equal((await as(staff).post(`/companies/${co.id}/attendance/import`, { file: FILE })).status, 403);
    assert.equal((await as(hr).post(`/companies/${co.id}/attendance/import`, { file: Buffer.from('nope').toString('base64') })).status, 400);

    const setId = await as(hr).put(`/employees/${one.id}`, { deviceId: '101' });
    assert.equal(setId.status, 200, JSON.stringify(setId.body));
    assert.equal(setId.body.deviceId, '101');
    const taken = await as(hr).put(`/employees/${two.id}`, { deviceId: '101' });
    assert.equal(taken.status, 409, 'one person per device number');

    // By hand before the import: kept.
    store.upsertAttendance({ companyId: co.id, employeeId: one.id, date: '2026-11-03', status: 'leave' });

    const preview = await as(hr).post(`/companies/${co.id}/attendance/import`, { file: FILE });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.equal(preview.body.dryRun, true);
    assert.deepEqual(preview.body.matched.map((m) => [m.deviceId, m.employeeId]), [['101', one.id]]);
    assert.deepEqual(preview.body.unmatched.map((m) => m.deviceId), ['102', '999']);
    assert.deepEqual(preview.body.unlinkedEmployees.map((e) => e.name), ['Two'], 'field staff are not offered');
    assert.equal(preview.body.keptManual, 1);
    assert.equal(store.listAttendance(co.id).filter((r) => r.source === 'device').length, 0, 'a preview writes nothing');

    const done = await as(hr).post(`/companies/${co.id}/attendance/import`, { file: FILE, dryRun: false, link: { 102: two.id }, fileName: 'nov.xls' });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.daysWritten, 5, 'One: 4 days (one kept), Two: 1');
    assert.equal(store.getEmployeeById(two.id).deviceId, '102');
    assert.equal(store.listAttendance(co.id, { employeeId: one.id, from: '2026-11-03', to: '2026-11-03' })[0].status, 'leave');
    const imports = await as(hr).get(`/companies/${co.id}/attendance/imports`);
    assert.deepEqual(imports.body.map((i) => [i.from, i.to, i.fileName, i.people]), [['2026-11-01', '2026-11-30', 'nov.xls', 2]]);

    // Importing again changes nothing.
    const again = await as(hr).post(`/companies/${co.id}/attendance/import`, { file: FILE, dryRun: false });
    assert.equal(again.body.daysWritten, 5);
    assert.equal(store.listAttendance(co.id).length, 6);

    const summary = await as(hr).get(`/companies/${co.id}/attendance/summary?month=2026-11`);
    assert.equal(summary.status, 200, JSON.stringify(summary.body));
    const s1 = summary.body.people.find((p) => p.employeeId === one.id);
    assert.equal(s1.totals.workDays, 22, 'Sunday to Thursday in November 2026');
    assert.equal(s1.totals.present, 3);
    assert.equal(s1.totals.leave, 1);
    assert.equal(s1.totals.absent, 18);
    assert.deepEqual([s1.totals.lateDays, s1.totals.lateMinutes], [1, 50]);
    assert.equal(s1.totals.needsReview, 2, 'the one-punch day and the Friday worked');
    assert.equal(s1.totals.extraDays, 1);
    const noNumber = store.createEmployee({ companyId: co.id, name: 'No number', status: 'Active' });
    const unknown = (await as(hr).get(`/companies/${co.id}/attendance/summary?month=2026-11&employeeId=${noNumber.id}`)).body.people[0];
    assert.deepEqual([unknown.totals.absent, unknown.totals.noData], [0, 22], 'no device number: no data, never absent');
    const driver = summary.body.people.find((p) => p.name === 'Driver');
    assert.deepEqual([driver.mode, driver.totals.present, driver.totals.absent], ['field', 22, 0]);
    assert.equal((await as(staff).get(`/companies/${co.id}/attendance/summary?month=2026-11`)).status, 403);
    assert.equal((await as(hr).get(`/companies/${co.id}/attendance/summary?month=2026-13`)).status, 400);
    server.close();
  });

  test(`the company's rules: 45 minutes of grace by default, changed by HR, checked (${engine})`, async () => {
    const { server, store, co, mk, as } = setup(engine);
    const hr = mk('Manager');
    const staff = mk('Employee');
    const rules = await as(hr).get(`/companies/${co.id}/attendance-settings`);
    assert.deepEqual([rules.body.start, rules.body.end, rules.body.breakMinutes, rules.body.lateGraceMinutes, rules.body.workDays], ['08:00', '17:00', 60, 45, [0, 1, 2, 3, 4]]);
    assert.equal((await as(staff).put(`/companies/${co.id}/attendance-settings`, { lateGraceMinutes: 10 })).status, 403);
    assert.equal((await as(hr).put(`/companies/${co.id}/attendance-settings`, { start: '17:00', end: '08:00' })).status, 400);
    assert.equal((await as(hr).put(`/companies/${co.id}/attendance-settings`, { workDays: [7] })).status, 400);
    const saved = await as(hr).put(`/companies/${co.id}/attendance-settings`, { lateGraceMinutes: 10, holidays: [{ date: '2026-11-18', name: 'National Day' }] });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.lateGraceMinutes, 10);
    assert.equal(saved.body.start, '08:00', 'what was left out stays');

    const one = store.createEmployee({ companyId: co.id, name: 'One', status: 'Active', deviceId: '101' });
    await as(hr).post(`/companies/${co.id}/attendance/import`, { file: FILE, dryRun: false });
    const s = (await as(hr).get(`/companies/${co.id}/attendance/summary?month=2026-11&employeeId=${one.id}`)).body.people[0];
    assert.equal(s.totals.lateDays, 2, '08:40 and 08:50 are late with 10 minutes of grace; 08:10 is not');
    server.close();
  });

  test(`an employee asks permission to be late; approved, it is not counted (${engine})`, async () => {
    const { server, store, co, mk, as } = setup(engine);
    const hr = mk('Manager');
    const me = mk('Employee');
    const other = mk('Employee');
    const mine = store.createEmployee({ companyId: co.id, name: 'Me', userId: me.id, status: 'Active', deviceId: '101' });
    store.createEmployee({ companyId: co.id, name: 'Other', userId: other.id, status: 'Active' });
    await as(hr).post(`/companies/${co.id}/attendance/import`, { file: FILE, dryRun: false });

    const asked = await as(me).post('/me/attendance-permissions', { employeeId: mine.id, date: '2026-11-02', kind: 'late', time: '09:00', reason: 'Clinic' });
    assert.equal(asked.status, 201, JSON.stringify(asked.body));
    assert.equal(asked.body.status, 'Pending');
    assert.equal((await as(me).post('/me/attendance-permissions', { employeeId: mine.id, date: '2026-11-02', kind: 'late', time: '09:30' })).status, 409, 'one per day and kind');
    assert.equal((await as(me).post('/me/attendance-permissions', { employeeId: mine.id, date: '2026-11-02', kind: 'late', time: '9am' })).status, 400);
    assert.equal((await as(other).post('/me/attendance-permissions', { employeeId: mine.id, date: '2026-11-03', kind: 'early', time: '15:00' })).status, 404, 'not their record');
    assert.equal((await as(other).post(`/me/attendance-permissions/${asked.body.id}/cancel`)).status, 404);
    assert.equal((await as(me).put(`/attendance-permissions/${asked.body.id}/status`, { status: 'Approved' })).status, 403, 'nobody approves their own');

    let s = (await as(me).get('/me/attendance-summary?month=2026-11')).body.records[0];
    assert.equal(s.days.find((d) => d.date === '2026-11-02').lateMinutes, 50, 'pending: still late');

    // No approval policy: HR decides by hand.
    const ok = await as(hr).put(`/attendance-permissions/${asked.body.id}/status`, { status: 'Approved' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    s = (await as(me).get('/me/attendance-summary?month=2026-11')).body.records[0];
    const d2 = s.days.find((d) => d.date === '2026-11-02');
    assert.deepEqual([d2.lateMinutes, d2.excused], [0, true]);
    assert.equal(s.totals.lateDays, 0);
    assert.equal((await as(me).post(`/me/attendance-permissions/${asked.body.id}/cancel`)).status, 409, 'decided: no longer cancellable');

    const mineList = await as(me).get('/me/attendance-permissions');
    assert.deepEqual(mineList.body.records[0].permissions.map((p) => [p.date, p.status]), [['2026-11-02', 'Approved']]);
    const asked2 = await as(me).post('/me/attendance-permissions', { employeeId: mine.id, date: '2026-11-03', kind: 'early', time: '16:00' });
    const cancelled = await as(me).post(`/me/attendance-permissions/${asked2.body.id}/cancel`);
    assert.equal(cancelled.body.status, 'Cancelled');
    server.close();
  });

  test(`permissions go to the line manager, then HR, when the company asks for approval (${engine})`, async () => {
    const { server, store, co, mk, as } = setup(engine);
    const hr = mk('Manager');
    const boss = mk('Employee');
    const me = mk('Employee');
    const bossRec = store.createEmployee({ companyId: co.id, name: 'Boss', userId: boss.id, status: 'Active' });
    const mine = store.createEmployee({ companyId: co.id, name: 'Me', userId: me.id, managerId: bossRec.id, status: 'Active' });
    store.approvals.setPolicy(co.id, 'attendance_permission', { steps: [
      { approvers: [{ kind: 'manager' }], need: 'any' },
      { approvers: [{ kind: 'user', id: hr.id }], need: 'any' },
    ] });
    const asked = await as(me).post('/me/attendance-permissions', { employeeId: mine.id, date: '2026-12-06', kind: 'early', time: '15:00' });
    assert.equal(asked.status, 201, JSON.stringify(asked.body));
    const byHand = await as(hr).put(`/attendance-permissions/${asked.body.id}/status`, { status: 'Approved' });
    assert.equal(byHand.status, 409);
    assert.equal((await as(hr).post(`/approvals/attendance_permission/${asked.body.id}/decision`, { decision: 'approve' })).status, 409, 'the manager first');
    const first = await as(boss).post(`/approvals/attendance_permission/${asked.body.id}/decision`, { decision: 'approve' });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(store.getAttendancePermissionById(asked.body.id).status, 'Pending');
    const second = await as(hr).post(`/approvals/attendance_permission/${asked.body.id}/decision`, { decision: 'approve' });
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.equal(store.getAttendancePermissionById(asked.body.id).status, 'Approved');
    server.close();
  });
}
