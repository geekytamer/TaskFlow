const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-guest-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [group, a, b, out] = ['Group', 'A', 'B', 'Outside'].map((name) => store.createCompany({ name }));
  for (const c of [a, b]) store.setCompanyParent(c.id, group.id, null);
  const mk = (co, role = 'Employee') => store.createUser({ name: `u${++seq}`, email: `u${seq}@guest.test`, password: 'x', role, companyIds: [co.id], companyRoles: [{ companyId: co.id, role }] });
  const call = (u, method, url, body) => {
    const r = request(server)[method](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
    return body ? r.send(body) : r;
  };
  const boss = mk(a, 'Admin');
  const guest = mk(b);
  const project = store.createProject({ name: 'Launch', description: '', color: '#000', companyId: a.id, visibility: 'Private', memberIds: [boss.id] });
  const create = (ids, extra = {}) => call(boss, 'post', '/tasks', { title: 'Design', description: '', status: 'To Do', priority: 'Medium', tags: [], companyId: a.id, projectId: project.id, assignedUserIds: ids, ...extra });
  return { store, group, a, b, out, mk, call, boss, guest, project, create };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`a group colleague can be assigned; an outsider can't (${engine})`, async () => {
    const { out, mk, guest, create } = setup(engine);
    assert.equal((await create([guest.id])).status, 201);
    assert.equal((await create([mk(out).id])).status, 400);
  });

  test(`a guest reads that task only (${engine})`, async () => {
    const { a, call, guest, project, create } = setup(engine);
    const task = (await create([guest.id], { invoiceAmount: 50, invoiceVendor: 'V' })).body;
    const other = (await create([])).body;
    const list = await call(guest, 'get', '/tasks');
    assert.deepEqual(list.body.map((t) => [t.id, t.guest, t.companyName, t.projectName, t.invoiceAmount ?? null]), [[task.id, true, 'A', 'Launch', null]]);
    const one = await call(guest, 'get', `/tasks/${task.id}`);
    assert.equal(one.status, 200, JSON.stringify(one.body));
    assert.equal(one.body.invoiceVendor, undefined);
    for (const url of [`/tasks/${other.id}`, `/projects/${project.id}`, `/companies/${a.id}/members`, `/companies/${a.id}/library`, `/companies/${a.id}/contacts`]) {
      assert.ok([403, 404].includes((await call(guest, 'get', url)).status), url);
    }
  });

  test(`a guest works on it but can't run it (${engine})`, async () => {
    const { call, guest, create } = setup(engine);
    const task = (await create([guest.id])).body;
    assert.equal((await call(guest, 'put', `/tasks/${task.id}`, { status: 'In Progress' })).status, 200);
    for (const body of [{ title: 'Mine' }, { status: 'Done', title: 'Mine' }, { assignedUserIds: [] }, {}]) {
      assert.equal((await call(guest, 'put', `/tasks/${task.id}`, body)).status, 403, JSON.stringify(body));
    }
    assert.equal((await call(guest, 'delete', `/tasks/${task.id}`)).status, 403);
    assert.equal((await call(guest, 'post', `/tasks/${task.id}/comments`, { content: 'hi' })).status, 201);
    assert.equal((await call(guest, 'post', `/tasks/${task.id}/time-entries`, { minutes: 30 })).status, 201);
    const step = await call(guest, 'post', `/tasks/${task.id}/checklist`, { text: 'step' });
    assert.equal(step.status, 201, JSON.stringify(step.body));
    assert.equal((await call(guest, 'patch', `/tasks/${task.id}/checklist/${step.body.id}`, { done: true })).status, 200);
  });

  test(`on a shared task a guest moves their own part only (${engine})`, async () => {
    const { call, boss, guest, create } = setup(engine);
    const task = (await create([boss.id, guest.id])).body;
    const part = await call(guest, 'patch', `/tasks/${task.id}/parts/${guest.id}`, { status: 'Done' });
    assert.equal(part.status, 200);
    assert.equal(part.body.guest, true, 'the answer is the guest view');
    assert.deepEqual(part.body.people.map((p) => p.id).sort(), [boss.id, guest.id].sort());
    assert.equal((await call(guest, 'patch', `/tasks/${task.id}/parts/${boss.id}`, { status: 'Done' })).status, 403);
    assert.equal((await call(guest, 'put', `/tasks/${task.id}`, { status: 'Done' })).status, 403);
  });

  test(`a guest sees no one's cost, and keeps their time only while assigned (${engine})`, async () => {
    const { store, call, boss, guest, create } = setup(engine);
    const task = (await create([guest.id, boss.id])).body;
    store.db.prepare('UPDATE users SET costRatePerHour = 20').run();
    store.createTimeEntry({ companyId: task.companyId, taskId: task.id, userId: boss.id, minutes: 60 });
    const entry = (await call(guest, 'post', `/tasks/${task.id}/time-entries`, { minutes: 30 })).body;
    const list = await call(guest, 'get', `/tasks/${task.id}/time-entries`);
    assert.equal(list.status, 200);
    assert.ok(list.body.length === 2 && list.body.every((e) => e.cost === undefined));
    assert.ok((await call(boss, 'get', `/tasks/${task.id}/time-entries`)).body.some((e) => 'cost' in e), 'members keep cost');
    await call(boss, 'put', `/tasks/${task.id}`, { assignedUserIds: [boss.id] });
    assert.equal((await call(guest, 'delete', `/time-entries/${entry.id}`)).status, 403);
  });

  test(`files on the task open, nothing else does (${engine})`, async () => {
    const { store, a, call, boss, guest, create } = setup(engine);
    const task = (await create([guest.id])).body;
    const add = (entityType, entityId) => store.createRecordAttachment({ companyId: a.id, entityType, entityId, fileName: 'f.pdf', content: Buffer.from('x'), uploadedByUserId: boss.id });
    const mine = add('task', task.id);
    const company = add('company', a.id);
    assert.equal((await call(guest, 'get', `/companies/${a.id}/records/task/${task.id}/attachments`)).status, 200);
    assert.equal((await call(guest, 'get', `/record-attachments/${mine.id}/content`)).status, 200);
    assert.equal((await call(guest, 'get', `/record-attachments/${company.id}/content`)).status, 403);
    assert.equal((await call(guest, 'post', `/companies/${a.id}/records/task/${task.id}/attachments`, { fileName: 'x.pdf' })).status, 403);
    assert.equal((await call(guest, 'delete', `/record-attachments/${mine.id}`)).status, 403);
  });

  test(`it ends with the assignment, the group, or the module (${engine})`, async () => {
    const { store, a, b, call, boss, guest, create } = setup(engine);
    const task = (await create([guest.id])).body;
    const status = async () => (await call(guest, 'get', `/tasks/${task.id}`)).status;
    assert.equal(await status(), 200);
    store.setCompanyParent(b.id, null, null);
    assert.equal(await status(), 403);
    assert.deepEqual((await call(guest, 'get', '/tasks')).body, []);
    store.setCompanyParent(b.id, store.getCompanyById(a.id).parentCompanyId, null);
    assert.equal(await status(), 200);
    // A task that already has a guest can still be edited by its company.
    assert.equal((await call(boss, 'put', `/tasks/${task.id}`, { title: 'Renamed' })).status, 200);
    assert.equal((await call(boss, 'put', `/tasks/${task.id}`, { assignedUserIds: [] })).status, 200);
    assert.equal(await status(), 403);
  });

  test(`after the group splits, the company can still edit the task (${engine})`, async () => {
    const { store, b, call, boss, guest, create } = setup(engine);
    const task = (await create([guest.id])).body;
    store.setCompanyParent(b.id, null, null);
    assert.equal((await call(boss, 'put', `/tasks/${task.id}`, { title: 'Still ours' })).status, 200);
    const assign = await call(boss, 'post', '/tasks', { title: 'New', priority: 'Medium', status: 'To Do', tags: [], companyId: task.companyId, projectId: task.projectId, assignedUserIds: [guest.id] });
    assert.equal(assign.status, 400);
  });

  test(`the guest is told, with a link they can open (${engine})`, async () => {
    const { call, guest, create } = setup(engine);
    const task = (await create([guest.id])).body;
    const res = await call(guest, 'get', '/notifications');
    const list = res.body.items ?? res.body.notifications ?? res.body;
    const note = list.find((n) => n.type === 'task_assigned');
    assert.equal(note?.link, `/tasks?task=${task.id}`);
  });
  test(`the picker offers the company first, then the group, names only (${engine})`, async () => {
    const { a, out, mk, call, boss, guest } = setup(engine);
    mk(out);
    const res = await call(boss, 'get', `/companies/${a.id}/assignable`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.map((p) => [p.id, p.companyName ?? null]), [[boss.id, null], [guest.id, 'B']]);
    assert.equal(res.body[1].email, undefined);
    assert.equal((await call(guest, 'get', `/companies/${a.id}/assignable`)).status, 403);
  });

  test(`a private task is the guest's too; another private task is not (${engine})`, async () => {
    const { call, guest, create } = setup(engine);
    const mine = (await create([guest.id], { isPrivate: true })).body;
    const notMine = (await create([], { isPrivate: true })).body;
    assert.equal((await call(guest, 'get', `/tasks/${mine.id}`)).status, 200);
    assert.ok([403, 404].includes((await call(guest, 'get', `/tasks/${notMine.id}`)).status));
  });

  test(`a guest reaches only that task's steps and files (${engine})`, async () => {
    const { store, a, call, boss, guest, create } = setup(engine);
    const mine = (await create([guest.id])).body;
    const other = (await create([boss.id])).body;
    const step = await call(boss, 'post', `/tasks/${other.id}/checklist`, { text: 'theirs' });
    assert.equal(step.status, 201);
    assert.ok([403, 404].includes((await call(guest, 'patch', `/tasks/${other.id}/checklist/${step.body.id}`, { done: true })).status));
    assert.ok([403, 404].includes((await call(guest, 'patch', `/tasks/${mine.id}/checklist/${step.body.id}`, { done: true })).status), 'a step of another task through mine');
    const file = store.createRecordAttachment({ companyId: a.id, entityType: 'task', entityId: other.id, fileName: 'x.pdf', content: Buffer.from('x') });
    assert.ok([403, 404].includes((await call(guest, 'get', `/record-attachments/${file.id}/content`)).status));
    assert.ok([403, 404].includes((await call(guest, 'get', `/companies/${a.id}/records/task/${other.id}/attachments`)).status));
    assert.ok([403, 404].includes((await call(guest, 'get', `/tasks/${other.id}/comments`)).status));
  });

  test(`someone of the company keeps the usual rules, never the guest ones (${engine})`, async () => {
    const { a, mk, call, create } = setup(engine);
    const colleague = mk(a);
    const task = (await create([colleague.id])).body;
    assert.equal((await call(colleague, 'put', `/tasks/${task.id}`, { title: 'Mine now' })).status, 200, 'a member edits as before');
    assert.equal((await call(colleague, 'get', `/tasks/${task.id}`)).body.guest, undefined);
  });

  test(`switching tasks off in the company ends the guest's access (${engine})`, async () => {
    const { store, a, call, guest, create } = setup(engine);
    const task = (await create([guest.id])).body;
    store.updateCompany(a.id, { disabledModules: ['tasks'] });
    assert.ok([403, 404].includes((await call(guest, 'get', `/tasks/${task.id}`)).status));
    assert.deepEqual((await call(guest, 'get', '/tasks')).body, []);
  });
}
