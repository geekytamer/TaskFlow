const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { workHomeOf } = require('../dist/companies/work-home');
const { makeTmpDir } = require('./helpers/tmp');

test('work lives in the umbrella group, except in a separate company or a plain group', () => {
  const companies = [
    { id: 'g', parentCompanyId: null, isUmbrella: true },
    { id: 'a', parentCompanyId: 'g' },
    { id: 'a1', parentCompanyId: 'a' },
    { id: 'p', parentCompanyId: 'g', keepsSeparate: true },
    { id: 'p1', parentCompanyId: 'p' },
    { id: 'h', parentCompanyId: null },
    { id: 'h1', parentCompanyId: 'h' },
    { id: 'solo', parentCompanyId: null },
  ];
  assert.equal(workHomeOf(companies, 'a'), 'g');
  assert.equal(workHomeOf(companies, 'a1'), 'g');
  assert.equal(workHomeOf(companies, 'g'), 'g');
  assert.equal(workHomeOf(companies, 'p'), 'p');
  assert.equal(workHomeOf(companies, 'p1'), 'p1');
  assert.equal(workHomeOf(companies, 'h1'), 'h1', 'a group with a register of its own keeps work in each company');
  assert.equal(workHomeOf(companies, 'solo'), 'solo');
  assert.equal(workHomeOf(companies, 'missing'), 'missing');
});

let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-workplace-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [group, a, b, peak] = ['Group', 'A', 'B', 'Peak'].map((name) => store.createCompany({ name }));
  for (const c of [a, b]) store.setCompanyParent(c.id, group.id, null);
  store.setCompanyParent(peak.id, group.id, null, { keepsSeparate: true });
  store.setCompanyUmbrella(group.id, true);
  const mk = (cos, role = 'Admin') => store.createUser({ name: `u${++seq}`, email: `u${seq}@workplace.test`, password: 'x', role, companyIds: cos.map((c) => c.id), companyRoles: cos.map((c) => ({ companyId: c.id, role })) });
  const call = (u, method, url, body) => {
    const r = request(server)[method](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
    return body ? r.send(body) : r;
  };
  return { store, group, a, b, peak, mk, call };
};
const task = (companyId, extra = {}) => ({ title: 'Call the bank', description: '', status: 'To Do', priority: 'Medium', tags: [], companyId, assignedUserIds: [], ...extra });
const project = (companyId) => ({ name: 'Office move', description: '', color: '#000', companyId, visibility: 'Public' });

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`a task or project made for a group company lands in the group, marked for that company (${engine})`, async () => {
    const { group, a, mk, call } = setup(engine);
    const staff = mk([group, a]);
    const p = await call(staff, 'post', '/projects', project(a.id));
    assert.equal(p.status, 201, JSON.stringify(p.body));
    assert.equal(p.body.companyId, group.id);
    assert.equal(p.body.forCompanyId, a.id);
    const t = await call(staff, 'post', '/tasks', task(a.id, { projectId: p.body.id }));
    assert.equal(t.status, 201, JSON.stringify(t.body));
    assert.equal(t.body.companyId, group.id);
    assert.equal(t.body.forCompanyId, a.id);
    const plain = await call(staff, 'post', '/tasks', task(group.id));
    assert.equal(plain.body.companyId, group.id);
    assert.equal(plain.body.forCompanyId ?? null, null);
  });

  test(`a separate company, or someone outside the group, keeps work where it was asked (${engine})`, async () => {
    const { group, a, peak, mk, call } = setup(engine);
    const peakStaff = mk([group, peak]);
    const inPeak = await call(peakStaff, 'post', '/tasks', task(peak.id));
    assert.equal(inPeak.status, 201, JSON.stringify(inPeak.body));
    assert.equal(inPeak.body.companyId, peak.id);
    const onlyA = mk([a]);
    const inA = await call(onlyA, 'post', '/tasks', task(a.id));
    assert.equal(inA.status, 201, JSON.stringify(inA.body));
    assert.equal(inA.body.companyId, a.id, 'no seat in the group: the task stays where the person works');
  });
}

test('moving existing work into the group keeps every row and leaves a separate company alone', () => {
  const { store, group, a, b, peak, mk } = setup('legacy');
  const staff = mk([group, a, b, peak]);
  const pa = store.createProject({ ...project(a.id), memberIds: [] });
  const ta = store.createTask({ ...task(a.id, { projectId: pa.id, assignedUserIds: [staff.id] }), ownerId: staff.id, createdAt: new Date() });
  const tb = store.createTask({ ...task(b.id, { projectId: '' }), ownerId: staff.id, createdAt: new Date() });
  const tp = store.createTask({ ...task(peak.id, { projectId: '' }), ownerId: staff.id, createdAt: new Date() });
  store.db.prepare("INSERT INTO time_entries (id, companyId, taskId, userId, minutes, spentOn, createdAt) VALUES ('te1', ?, ?, ?, 30, '2026-12-01', '2026-12-01')").run(a.id, ta.id, staff.id);
  const count = (sql, ...args) => store.db.prepare(sql).get(...args).n;
  const before = { tasks: count('SELECT count(*) n FROM tasks'), projects: count('SELECT count(*) n FROM projects') };

  const moved = store.moveWorkIntoGroups();
  assert.deepEqual(moved, { tasks: 2, projects: 1 });

  assert.equal(store.getTaskById(ta.id).companyId, group.id);
  assert.equal(store.getTaskById(ta.id).forCompanyId, a.id);
  assert.equal(store.getTaskById(tb.id).forCompanyId, b.id);
  assert.equal(store.getProjectById(pa.id).companyId, group.id);
  assert.equal(store.getProjectById(pa.id).forCompanyId, a.id);
  assert.equal(store.getTaskById(tp.id).companyId, peak.id, 'a separate company keeps its work');
  assert.equal(count("SELECT count(*) n FROM time_entries WHERE id = 'te1' AND companyId = ?", group.id), 1);
  assert.deepEqual({ tasks: count('SELECT count(*) n FROM tasks'), projects: count('SELECT count(*) n FROM projects') }, before);
  assert.deepEqual(store.moveWorkIntoGroups(), { tasks: 0, projects: 0 }, 'running it again changes nothing');
  // A company's costs may still go on its moved project; another tree's company may not.
  assert.equal(store.projectServes(store.getProjectById(pa.id), a.id), true);
  assert.equal(store.projectServes(store.getProjectById(pa.id), b.id), true, 'sister companies share the group projects');
  assert.equal(store.projectServes(store.getProjectById(pa.id), peak.id), false, 'a separate company does not');
});

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`a moved project keeps its client and people from the company it is for (${engine})`, async () => {
    const { store, group, a, mk, call } = setup(engine);
    const lead = mk([group, a]);
    const onlyA = mk([a], 'Employee');
    const client = store.createContact({ companyId: a.id, name: 'Samail factory', roles: ['Client'] });
    const made = await call(lead, 'post', '/projects', { ...project(a.id), clientId: client.id, memberIds: [onlyA.id] });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal(made.body.companyId, group.id);
    const edited = await call(lead, 'put', `/projects/${made.body.id}`, { status: 'On Hold' });
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    const t = await call(lead, 'post', '/tasks', task(a.id, { projectId: made.body.id }));
    assert.equal(t.status, 201, JSON.stringify(t.body));
    const clientTasks = await call(lead, 'get', `/companies/${a.id}/clients/${client.id}/tasks`);
    assert.equal(clientTasks.status, 200, JSON.stringify(clientTasks.body));
    assert.deepEqual(clientTasks.body.map((x) => x.id), [t.body.id], 'the client page still shows its work');
  });

  test(`work is never placed for a company the person is not in (${engine})`, async () => {
    const { group, a, mk, call } = setup(engine);
    const groupOnly = mk([group]);
    assert.equal((await call(groupOnly, 'post', '/tasks', task(a.id))).status, 403);
  });
}

test('work follows a company into the group, out when it becomes separate, and back', () => {
  const { store, group, a, mk } = setup('legacy');
  const staff = mk([group, a]);
  const later = store.createCompany({ name: 'Later' });
  const old = store.createTask({ ...task(later.id, { projectId: '' }), ownerId: staff.id, createdAt: new Date() });
  store.setCompanyParent(later.id, group.id, null);
  assert.equal(store.getTaskById(old.id).companyId, group.id, 'a company joining the group brings its work');
  assert.equal(store.getTaskById(old.id).forCompanyId, later.id);

  const ta = store.createTask({ ...task(a.id, { projectId: '' }), ownerId: staff.id, createdAt: new Date() });
  store.moveWorkIntoGroups();
  assert.equal(store.getTaskById(ta.id).companyId, group.id);
  store.setCompanyKeepsSeparate(a.id, true, null);
  assert.equal(store.getTaskById(ta.id).companyId, a.id, 'a company that keeps its own work takes it back');
  assert.equal(store.getTaskById(ta.id).forCompanyId, undefined);
  store.setCompanyKeepsSeparate(a.id, false, null);
  assert.equal(store.getTaskById(ta.id).companyId, group.id);
  store.setCompanyUmbrella(group.id, false);
  assert.equal(store.getTaskById(ta.id).companyId, a.id, 'a group with its own register leaves work in each company');
  assert.equal(store.getTaskById(old.id).companyId, later.id);
});
