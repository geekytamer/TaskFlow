const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { mergePersonalInsights } = require('../dist/authz/group-dashboard');
const { makeTmpDir } = require('./helpers/tmp');

/**
 * A group's dashboard also carries the person's own work across the group's
 * companies ("mine"): what a group employee sees instead of an empty overview,
 * and what everyone else sees as a strip above it.
 */

test('personal insights add up; the on-time share is weighted by the tasks behind it', () => {
  const part = (done, onTime, dated, weeks) => ({
    companyId: 'x', days: 30, currency: 'OMR', variant: 'Employee',
    kpis: [
      { id: 'tasks-done', value: done, previous: 1, format: 'number', spark: [done, 0] },
      { id: 'on-time', value: onTime, previous: onTime, format: 'percent', sub: { kind: 'count', value: dated } },
    ],
    throughput: weeks.map((n, i) => ({ week: `w${i}`, created: n, completed: n })),
  });
  const merged = mergePersonalInsights('g', 30, [part(3, 100, 1, [1, 2]), part(9, 50, 3, [0, 4]), part(0, null, 0, [0, 0])]);
  const kpi = (id) => merged.kpis.find((k) => k.id === id);
  assert.equal(kpi('tasks-done').value, 12);
  assert.equal(kpi('tasks-done').previous, 3);
  assert.deepEqual(kpi('tasks-done').spark, [12, 0]);
  // (100×1 + 50×3) / 4 — not (100 + 50) / 2, and the company with nothing measured does not count as 0%.
  assert.equal(kpi('on-time').value, 63);
  assert.equal(kpi('on-time').sub.value, 4);
  assert.deepEqual(merged.throughput.map((w) => w.completed), [1, 6]);
  assert.equal(merged.variant, 'Employee');
  assert.deepEqual(mergePersonalInsights('g', 30, []).kpis, [], 'nothing to merge, nothing made up');
});

let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-mywork-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [group, a, b, c] = ['Group', 'Alpha', 'Beta', 'Gamma'].map((name) => store.createCompany({ name }));
  for (const x of [a, b, c]) store.setCompanyParent(x.id, group.id, null);
  const mk = (cos, role = 'Employee', extra = {}) => store.createUser({ name: `u${++seq}`, email: `u${seq}@mywork.test`, password: 'x', role, companyIds: cos.map((x) => x.id), companyRoles: cos.map((x) => ({ companyId: x.id, role })), ...extra });
  const call = (u, method, url, body) => {
    const r = request(server)[method](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
    return body ? r.send(body) : r;
  };
  const root = mk([], 'Admin', { isSuperAdmin: true });
  const admin = mk([group, a, b, c], 'Admin');
  const day = 24 * 60 * 60 * 1000;
  const task = (company, assignee, extra = {}) => {
    const project = store.createProject({ name: `P${++seq}`, description: '', color: '#000', companyId: company.id, visibility: 'Public', memberIds: [] });
    return store.createTask({ title: `T${seq}`, description: '', status: 'To Do', priority: 'Medium', tags: [], companyId: company.id, projectId: project.id, assignedUserIds: [assignee.id], ...extra });
  };
  return { store, group, a, b, c, mk, call, root, admin, day, task };
};

const metric = (block, id) => block.metrics.find((m) => m.id === id)?.value ?? 0;

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`a group employee gets their own work from every company of the group (${engine})`, async () => {
    const { store, group, a, b, c, call, root, admin, day, task } = setup(engine);
    const jana = store.createUser({ name: 'Jana', email: `jana-${engine}@mywork.test`, password: 'x', role: 'Employee', companyIds: [], companyRoles: [] });
    const scoped = await call(root, 'put', `/users/${jana.id}/work-scope`, { scope: { kind: 'group', groupId: group.id, role: 'Employee' } });
    assert.equal(scoped.status, 200, JSON.stringify(scoped.body));
    // Gamma takes her back out: what the scope gave there is removed.
    const now = store.getUserById(jana.id);
    store.updateUser(jana.id, { companyIds: now.companyIds.filter((id) => id !== c.id), companyRoles: now.companyRoles.filter((r) => r.companyId !== c.id) });
    assert.ok(!store.getUserById(jana.id).companyRoles.some((r) => r.companyId === c.id));

    task(a, jana, { dueDate: new Date(Date.now() - 2 * day) }); // overdue
    task(a, jana, { dueDate: new Date(Date.now() + 2 * day) }); // due this week
    const finish = task(b, jana);
    task(b, admin); // a colleague's task: never hers
    task(group, jana); // head-office work in the group company itself
    task(c, jana); // in a company she may not open, if she is out of it
    const done = await call(jana, 'put', `/tasks/${finish.id}`, { status: 'Done' });
    assert.equal(done.status, 200, JSON.stringify(done.body));

    const res = await call(jana, 'get', `/companies/${group.id}/dashboard?scope=tree`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    // No company-wide view anywhere: the overview has nothing, which is the bug.
    assert.deepEqual(res.body.perCompany, []);
    const mine = res.body.mine;
    assert.ok(mine, 'the dashboard carries her own work');
    const inGamma = false;
    assert.deepEqual(mine.companies.map((x) => x.id).sort(), [group.id, a.id, b.id, ...(inGamma ? [c.id] : [])].sort());
    assert.deepEqual(mine.missing.map((x) => x.id), inGamma ? [] : [c.id], 'a company she cannot open is named, not counted');
    assert.equal(metric(mine, 'open-tasks'), inGamma ? 4 : 3);
    assert.equal(metric(mine, 'overdue-tasks'), 1);
    assert.equal(metric(mine, 'due-soon'), 1);
    // One of four (or five) assigned tasks done, from the summed split — not an average of per-company rates.
    assert.equal(metric(mine, 'completion-rate'), inGamma ? 20 : 25);
    assert.equal(mine.insights.kpis.find((k) => k.id === 'tasks-done').value, 1);
    assert.equal(mine.insights.variant, 'Employee');
    // The filter narrows her work as it narrows the overview.
    const narrowed = await call(jana, 'get', `/companies/${group.id}/dashboard?scope=tree&companyIds=${a.id}`);
    assert.deepEqual(narrowed.body.mine.companies.map((x) => x.id), [a.id]);
    assert.equal(metric(narrowed.body.mine, 'open-tasks'), 2);
    assert.equal((await call(jana, 'get', `/companies/${group.id}/dashboard?scope=tree&days=7`)).status, 400);
  });

  test(`her work stays hers: a colleague's view never includes it, and someone outside a company gets nothing there (${engine})`, async () => {
    const { group, a, b, mk, call, admin, task } = setup(engine);
    const onlyA = mk([group, a]);
    task(a, onlyA);
    task(b, onlyA); // assigned in a company the person does not belong to
    const res = await call(onlyA, 'get', `/companies/${group.id}/dashboard?scope=tree`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(res.body.mine.missing.some((x) => x.id === b.id));
    assert.equal(metric(res.body.mine, 'open-tasks'), 1, 'Beta is not read for someone outside it');
    // The admin has the company-wide overview, and their own (empty) work beside it.
    const boss = await call(admin, 'get', `/companies/${group.id}/dashboard?scope=tree`);
    assert.ok(boss.body.perCompany.length > 0);
    assert.equal(metric(boss.body.mine, 'open-tasks'), 0, "colleagues' tasks are not the admin's own work");
  });
}
