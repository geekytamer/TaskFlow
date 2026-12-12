const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');

const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/**
 * Library sections, access lists and private files (spec 2026-12-12): a private
 * file is seen by the people named on it and the library owners only — not by
 * an Admin, not by the platform administrator, not through someone else's session.
 */

let seq = 0;
const SECRET = 'Zarqa merger terms';
const PDF = Buffer.from('%PDF-1.4 test').toString('base64');
const TXT = Buffer.from('the hidden clause about falcons').toString('base64');

const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-sections-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const co = store.createCompany({ name: 'Co' });
  const mk = (role, extra = {}, company = co) => store.createUser({ name: `${role}${++seq}`, email: `${role}${seq}@sections.test`, password: 'x', role, companyIds: [company.id], companyRoles: [{ companyId: company.id, role }], ...extra });
  const withToken = (token) => {
    const call = (m) => (url, body) => { const r = request(server)[m](url).set('Authorization', `Bearer ${token}`); return body === undefined ? r : r.send(body); };
    return { get: call('get'), post: call('post'), put: call('put'), patch: call('patch'), del: call('delete') };
  };
  const as = (u) => withToken(store.issueToken(u.id));
  const library = async (api, query = '', company = co) => {
    const res = await api.get(`/companies/${company.id}/library${query}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };
  const upload = async (api, body) => {
    const res = await api.post(`/companies/${co.id}/library/files`, { fileName: 'f.pdf', mimeType: 'application/pdf', contentBase64: PDF, ...body });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body;
  };
  const root = mk('Admin', { isSuperAdmin: true });
  const owner = mk('Admin');
  const admin = mk('Admin');
  const chosen = mk('Employee');
  const other = mk('Employee');
  store.library.setOwners(co.id, [owner.id], root.id);
  return { server, store, co, mk, as, withToken, library, upload, root, owner, admin, chosen, other };
};
const names = (page) => page.items.map((i) => i.name).sort();
const section = (page, id) => page.sections.find((s) => s.id === id);

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`no route gives a private file, or its name, to anyone but its people and the owner (${engine})`, async () => {
    const { server, store, co, as, withToken, library, upload, root, owner, admin, chosen, other } = setup(engine);
    const uploader = as(admin);
    const file = await upload(uploader, { fileName: `${SECRET}.txt`, mimeType: 'text/plain', contentBase64: TXT, sectionId: 'private', people: [{ userId: chosen.id, level: 'view' }], paperType: 'lease', expiresOn: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10) });
    // The same on a task both people see, made private afterwards: the trail already had its name.
    const project = store.createProject({ name: 'Work', description: '', color: '#000', companyId: co.id, visibility: 'Public', memberIds: [] });
    const task = store.createTask({ title: 'Deal', description: '', status: 'To Do', priority: 'Medium', tags: [], companyId: co.id, projectId: project.id, assignedUserIds: [chosen.id, other.id] });
    const onTask = (await uploader.post(`/companies/${co.id}/records/task/${task.id}/attachments`, { fileName: `${SECRET} 2.txt`, mimeType: 'text/plain', contentBase64: TXT })).body;
    const made = await uploader.put(`/library-files/attachment/${onTask.id}/access`, { isPrivate: true, people: [{ userId: chosen.id, level: 'view' }] });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    // And a generated document, in a private section.
    const template = store.createInvoiceTemplate({ companyId: co.id, name: 'Letter', docType: 'letter', layout: 'classic' });
    const doc = (await uploader.post(`/companies/${co.id}/documents`, { templateId: template.id, title: `${SECRET} 3` })).body;
    const madeDoc = await uploader.put(`/library-files/document/${doc.id}/access`, { isPrivate: true, people: [{ userId: chosen.id, level: 'view' }] });
    assert.equal(madeDoc.status, 200, JSON.stringify(madeDoc.body));
    // The one who made them private hands them over: an Admin, now outside.
    for (const [kind, id] of [['attachment', file.id], ['attachment', onTask.id], ['document', doc.id]]) {
      const left = await uploader.put(`/library-files/${kind}/${id}/access`, { isPrivate: true, people: [{ userId: chosen.id, level: 'view' }] });
      assert.equal(left.status, 200, JSON.stringify(left.body));
    }
    await new Promise((r) => setTimeout(r, 50));
    store.sweepPaperExpiry();

    const impersonated = (await as(root).post(`/admin/impersonate/${owner.id}`)).body.token;
    const asChosenByRoot = (await as(root).post(`/admin/impersonate/${chosen.id}`)).body.token;
    const outsiders = { admin: as(admin), root: as(root), employee: as(other), 'root as the owner': withToken(impersonated), 'root as a chosen person': withToken(asChosenByRoot), nobody: { get: (u) => request(server).get(u) } };
    const reads = [
      `/companies/${co.id}/library`, `/companies/${co.id}/library?q=falcons`, `/companies/${co.id}/library?q=Zarqa`, `/companies/${co.id}/library?section=private`, `/companies/${co.id}/library/invoices`, `/companies/${co.id}/library?mine=recent`,
      `/companies/${co.id}/papers`, `/companies/${co.id}/documents`,
      `/companies/${co.id}/records/task/${task.id}/attachments`, `/companies/${co.id}/records/company/${co.id}/attachments`,
      `/companies/${co.id}/records/task/${task.id}/timeline`, `/companies/${co.id}/records/company/${co.id}/timeline`,
      `/companies/${co.id}/activity-events?limit=200`, `/companies/${co.id}/dashboard`, `/companies/${co.id}/search?q=Zarqa`, '/notifications', '/admin/activity',
      `/approvals/document/${doc.id}`, `/public/documents/${doc.id}`, `/public/resolve/${doc.id}`,
    ];
    const byId = [
      ...[file.id, onTask.id].flatMap((id) => [`/record-attachments/${id}/content`, `/record-attachments/${id}/text`, `/library-files/attachment/${id}/access`, `/library-files/attachment/${id}/thumb`]),
      `/documents/${doc.id}`, `/documents/${doc.id}/text`, `/documents/${doc.id}/pdf`, `/documents/${doc.id}/view-key`, `/library-files/document/${doc.id}/access`,
    ];
    for (const [who, api] of Object.entries(outsiders)) {
      for (const url of [...reads, ...byId]) {
        const res = await api.get(url);
        const said = `${JSON.stringify(res.body)} ${res.text ?? ''} ${JSON.stringify(res.headers)}`;
        assert.ok(!said.includes('Zarqa') && !said.includes('falcons'), `${who} GET ${url}: ${said.slice(0, 300)}`);
        if (byId.includes(url)) assert.equal(res.status, who === 'nobody' ? 401 : 404, `${who} ${url}`);
      }
    }
    for (const [who, api] of Object.entries(outsiders)) {
      if (who === 'nobody') continue;
      for (const id of [file.id, onTask.id]) {
        assert.equal((await api.patch(`/record-attachments/${id}`, { fileName: 'x' })).status, 404, who);
        assert.equal((await api.del(`/record-attachments/${id}`)).status, 404, who);
        assert.equal((await api.put(`/library-files/attachment/${id}/access`, { isPrivate: false })).status, 404, who);
        assert.equal((await api.put(`/library-files/attachment/${id}/section`, { sectionId: 'work' })).status, 404, who);
      }
      assert.equal((await api.put(`/documents/${doc.id}`, { title: 'x' })).status, 404, who);
      assert.equal((await api.del(`/documents/${doc.id}`)).status, 404, who);
    }

    // Its people and the owner: all three, by every way.
    for (const u of [chosen, owner]) {
      const api = as(u);
      assert.deepEqual(names(await library(api, '?section=private')), [`${SECRET} 2.txt`, `${SECRET} 3`, `${SECRET}.txt`]);
      assert.equal(names(await library(api, '?q=falcons')).length, 2, 'its text is searched for them');
      for (const id of [file.id, onTask.id]) {
        assert.equal((await api.get(`/record-attachments/${id}/content`)).status, 200);
        assert.match((await api.get(`/record-attachments/${id}/text`)).body.text, /falcons/);
      }
      assert.equal((await api.get(`/documents/${doc.id}`)).body.title, `${SECRET} 3`);
      const { key } = (await api.get(`/documents/${doc.id}/view-key`)).body;
      assert.equal((await request(server).get(`/public/documents/${doc.id}?token=${key}`)).status, 200);
      assert.equal((await request(server).get(`/public/documents/${doc.id}?token=${key}x`)).status, 404);
    }
    // View is not edit; nor does it show who else is on the file.
    assert.equal((await as(chosen).patch(`/record-attachments/${file.id}`, { fileName: 'x' })).status, 403);
    assert.equal((await as(chosen).del(`/record-attachments/${file.id}`)).status, 403);
    assert.equal((await as(chosen).get(`/library-files/attachment/${file.id}/access`)).status, 403);
    const access = (await as(owner).get(`/library-files/attachment/${file.id}/access`)).body;
    assert.ok(access.log.some((l) => l.userId === chosen.id && l.action === 'open'), 'openings are recorded');
    assert.deepEqual(access.people.map((p) => p.userId), [chosen.id]);
  });

  test(`a section with a list: its people by their level, the rest don't see it, admins keep it (${engine})`, async () => {
    const { store, co, mk, as, library, upload, owner, admin, chosen, other } = setup(engine);
    const manager = mk('Manager');
    const file = await upload(as(admin), { fileName: 'Logo.png', sectionId: 'design' });
    assert.deepEqual(names(await library(as(manager))), ['Logo.png'], 'before a list: as always');
    assert.equal((await library(as(other))).sections.length, 0, 'an Employee sees no empty section');
    const url = `/companies/${co.id}/library/sections/design/access`;
    assert.equal((await as(manager).put(url, { grants: [] })).status, 403);
    const set = await as(admin).put(url, { grants: [{ kind: 'user', value: chosen.id, level: 'edit' }] });
    assert.equal(set.status, 200, JSON.stringify(set.body));

    const page = await library(as(manager));
    assert.deepEqual(names(page), []);
    assert.equal(section(page, 'design'), undefined, 'not even its name');
    assert.equal((await as(manager).get(`/record-attachments/${file.id}/content`)).status, 404);
    assert.equal((await as(manager).post(`/companies/${co.id}/library/files`, { fileName: 'x', contentBase64: PDF, sectionId: 'design' })).status, 403);
    assert.ok(!JSON.stringify((await as(manager).get(`/companies/${co.id}/records/company/${co.id}/attachments`)).body).includes('Logo'));

    const mine = await library(as(chosen));
    assert.deepEqual(names(mine), ['Logo.png']);
    assert.deepEqual(mine.items[0].can, { edit: true, manage: false });
    assert.equal(section(mine, 'design').canAdd, true);
    assert.equal((await as(chosen).get(`/record-attachments/${file.id}/content`)).status, 200);
    assert.equal((await as(chosen).patch(`/record-attachments/${file.id}`, { fileName: 'Logo v2.png' })).status, 200);
    assert.equal((await as(chosen).del(`/record-attachments/${file.id}`)).status, 403);
    await upload(as(chosen), { fileName: 'Banner.png', sectionId: 'design' });
    assert.equal((await as(chosen).post(`/companies/${co.id}/library/files`, { fileName: 'x', contentBase64: PDF, sectionId: 'work' })).status, 403);
    for (const u of [admin, owner]) assert.deepEqual(names(await library(as(u))), ['Banner.png', 'Logo v2.png']);
    // Deleting the one person on the list doesn't open the section to everyone.
    store.deleteUser(chosen.id);
    assert.deepEqual(names(await library(as(manager))), []);
  });

  test(`a section's list never opens a record the person can't see (${engine})`, async () => {
    const { store, co, as, admin, chosen, library } = setup(engine);
    const bill = store.createInvoice({ companyId: co.id, clientId: store.createClient({ companyId: co.id, name: 'Client', email: 'c@x.test', address: 'x' }).id, issueDate: new Date(), dueDate: new Date(), lineItems: [{ description: 'x', quantity: 1, unitPrice: 5 }], status: 'Draft' });
    const up = await as(admin).post(`/companies/${co.id}/records/invoice/${bill.id}/attachments`, { fileName: 'Receipt.pdf', contentBase64: PDF });
    assert.equal(up.status, 201, JSON.stringify(up.body));
    assert.equal((await library(as(admin), '?section=invoices')).items.length, 1, 'filed by its record');
    await as(admin).put(`/companies/${co.id}/library/sections/invoices/access`, { grants: [{ kind: 'role', value: 'Employee', level: 'manage' }] });
    assert.deepEqual(names(await library(as(chosen))), []);
    assert.equal((await as(chosen).get(`/record-attachments/${up.body.id}/content`)).status, 403);
  });

  test(`owners: named once by the platform administrator, then only by an owner; never none (${engine})`, async () => {
    const { store, co, as, withToken, upload, root, owner, admin, chosen } = setup(engine);
    const url = `/companies/${co.id}/library/owners`;
    for (const u of [root, admin]) assert.equal((await as(u).put(url, { userIds: [u.id] })).status, 403);
    const token = (await as(root).post(`/admin/impersonate/${owner.id}`)).body.token;
    assert.equal((await withToken(token).put(url, { userIds: [root.id] })).status, 403, 'not from inside the owner\'s session');
    assert.equal((await as(owner).put(url, { userIds: [] })).status, 409);
    assert.throws(() => store.deleteUser(owner.id), /only owner of a document library/);
    assert.equal((await as(owner).put(url, { userIds: [owner.id, chosen.id] })).status, 200);
    store.deleteUser(owner.id);
    assert.deepEqual(store.library.ownersOf(co.id), [chosen.id]);
    // A company with no owner yet: nothing can be private until one is named.
    const bare = store.createCompany({ name: 'Bare' });
    store.updateUser(admin.id, { companyIds: [co.id, bare.id], companyRoles: [{ companyId: co.id, role: 'Admin' }, { companyId: bare.id, role: 'Admin' }] });
    const refused = await as(admin).post(`/companies/${bare.id}/library/files`, { fileName: 'x', contentBase64: PDF, sectionId: 'private' });
    assert.equal(refused.status, 409, JSON.stringify(refused.body));
    assert.equal(refused.body.code, 'NO_LIBRARY_OWNER');
    await upload(as(admin), { fileName: 'still fine' });
  });

  test(`a private section: its named people and the owner; moving a file in or out takes managing it (${engine})`, async () => {
    const { co, mk, as, withToken, library, upload, owner, admin, chosen, root } = setup(engine);
    const maker = mk('Admin');
    const made = await as(maker).post(`/companies/${co.id}/library/sections`, { name: 'Board', nameAr: 'المجلس', icon: 'star', isPrivate: true });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const url = `/companies/${co.id}/library/sections/${made.body.id}/access`;
    assert.equal((await as(maker).put(url, { grants: [{ kind: 'role', value: 'Admin', level: 'view' }] })).status, 400, 'by name only');
    assert.equal((await as(maker).put(url, { grants: [{ kind: 'user', value: maker.id, level: 'manage' }, { kind: 'user', value: chosen.id, level: 'edit' }] })).status, 200);
    const file = await upload(as(maker), { fileName: 'Minutes.pdf', sectionId: made.body.id });
    for (const u of [maker, chosen, owner]) assert.deepEqual(names(await library(as(u))), ['Minutes.pdf']);
    const borrowed = [];
    for (const u of [owner, chosen]) borrowed.push(withToken((await as(root).post(`/admin/impersonate/${u.id}`)).body.token));
    for (const api of [as(admin), as(root), ...borrowed]) {
      const page = await library(api);
      assert.deepEqual(names(page), []);
      assert.ok(!JSON.stringify(page).includes('Board'));
      assert.equal((await api.get(url)).status, 404);
      assert.equal((await api.put(`/library-sections/${made.body.id}`, { name: 'x' })).status, 404);
      assert.equal((await api.post(`/companies/${co.id}/library/files`, { fileName: 'x', contentBase64: PDF, sectionId: made.body.id })).status, 404);
    }
    assert.equal((await as(chosen).put(`/library-files/attachment/${file.id}/section`, { sectionId: null })).status, 403, 'edit is not enough to publish it');
    assert.equal((await as(maker).del(`/library-sections/${made.body.id}`)).status, 409, 'not while it holds files');
    assert.equal((await as(maker).put(`/library-files/attachment/${file.id}/section`, { sectionId: null })).status, 200);
    assert.deepEqual(names(await library(as(admin))), ['Minutes.pdf']);
    assert.equal((await as(maker).del(`/library-sections/${made.body.id}`)).status, 204);
  });

  test(`lists by team, department and role; filters by section, uploader and dates (${engine})`, async () => {
    const { store, co, as, library, upload, admin, owner, chosen, other } = setup(engine);
    await upload(as(admin), { fileName: 'A.pdf', sectionId: 'contracts' });
    await upload(as(owner), { fileName: 'B.pdf' });
    const put = (grants) => as(admin).put(`/companies/${co.id}/library/sections/contracts/access`, { grants });
    const team = store.approvals.saveTeam(co.id, { name: 'Legal', members: [{ kind: 'user', value: chosen.id }] });
    const dept = store.createDepartment({ companyId: co.id, name: 'Ops' });
    store.createEmployee({ companyId: co.id, name: 'Other', userId: other.id, departmentId: dept.id });
    for (const [grant, sees] of [[{ kind: 'team', value: team.id }, [chosen]], [{ kind: 'department', value: dept.id }, [other]], [{ kind: 'role', value: 'Employee' }, [chosen, other]]]) {
      const res = await put([{ ...grant, level: 'view' }]);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      for (const u of [chosen, other]) assert.deepEqual(names(await library(as(u))), sees.includes(u) ? ['A.pdf'] : [], grant.kind);
    }
    assert.equal((await put([{ kind: 'user', value: 'nobody', level: 'view' }])).status, 400);
    const api = as(admin);
    const today = new Date().toISOString().slice(0, 10);
    assert.deepEqual(names(await library(api, '?section=contracts')), ['A.pdf']);
    assert.deepEqual(names(await library(api, `?uploader=${owner.id}`)), ['B.pdf']);
    assert.deepEqual(names(await library(api, `?from=${today}&to=${today}`)), ['A.pdf', 'B.pdf']);
    assert.deepEqual(names(await library(api, '?to=2020-01-01')), []);
    assert.equal((await api.get(`/companies/${co.id}/library?from=soon`)).status, 400);
    assert.equal(section(await library(api, '?section=contracts'), 'work').count, 1, 'every section keeps its count');
  });

  test(`a group's owner is the owner in its shared companies, not in a separate one (${engine})`, async () => {
    const { store, co, as, upload, root, owner, admin } = setup(engine);
    const group = store.createCompany({ name: 'Group' });
    store.updateCompany(group.id, { isUmbrella: true });
    store.setCompanyParent(co.id, group.id, root.id);
    const boss = store.createUser({ name: 'Boss', email: `boss${++seq}@sections.test`, password: 'x', role: 'Employee', companyIds: [co.id, group.id], companyRoles: [{ companyId: co.id, role: 'Employee' }, { companyId: group.id, role: 'Employee' }] });
    store.library.setOwners(group.id, [boss.id], root.id);
    const file = await upload(as(admin), { fileName: 'P.pdf', sectionId: 'private' });
    assert.equal((await as(boss).get(`/record-attachments/${file.id}/content`)).status, 200);
    store.setCompanyKeepsSeparate(co.id, true, root.id);
    assert.equal((await as(boss).get(`/record-attachments/${file.id}/content`)).status, 404);
    assert.equal((await as(owner).get(`/record-attachments/${file.id}/content`)).status, 200);
  });
}
