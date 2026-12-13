const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');

const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/** Sorting library files into sections, and sending a whole folder (spec 2026-12-13). */

let seq = 0;
const txt = (s) => Buffer.from(s).toString('base64');

const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-sorting-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const co = store.createCompany({ name: 'Co' });
  const mk = (role) => store.createUser({ name: `${role}${++seq}`, email: `${role}${seq}@sorting.test`, password: 'x', role, companyIds: [co.id], companyRoles: [{ companyId: co.id, role }] });
  const as = (u) => {
    const token = store.issueToken(u.id);
    const call = (m) => (url, body) => { const r = request(server)[m](url).set('Authorization', `Bearer ${token}`); return body === undefined ? r : r.send(body); };
    return { get: call('get'), post: call('post'), put: call('put') };
  };
  const owner = mk('Admin');
  store.library.setOwners(co.id, [owner.id], owner.id);
  return { server, store, co, mk, as, owner };
};

for (const engine of ['legacy', 'v2']) {
  test(`"auto" puts a file in the section its name points to, among those the person may add to (${engine})`, async () => {
    const { co, mk, as, store } = setup(engine);
    const admin = as(mk('Admin'));
    const up = (body) => admin.post(`/companies/${co.id}/library/files`, { mimeType: 'text/plain', contentBase64: txt('x'), sectionId: 'auto', ...body });
    const sectionOf = (id) => store.library.sectionOf({ kind: 'attachment', id, companyId: co.id, entityType: 'company', ...store.getRecordAttachmentById(id) });
    const inv = await up({ fileName: 'فاتورة 12.txt' });
    assert.equal(inv.status, 201, JSON.stringify(inv.body));
    assert.equal(sectionOf(inv.body.id), 'invoices');
    assert.equal(sectionOf((await up({ fileName: 'scan.txt', folder: 'عقود' })).body.id), 'contracts');
    assert.equal(sectionOf((await up({ fileName: 'notes.txt' })).body.id), 'work', 'nothing to go by: the default');

    // A section with a list the person is not on is never chosen for them.
    const listed = await admin.put(`/companies/${co.id}/library/sections/contracts/access`, { grants: [{ kind: 'role', value: 'Accountant', level: 'edit' }] });
    assert.equal(listed.status, 200, JSON.stringify(listed.body));
    const emp = as(mk('Manager'));
    const asManager = await emp.post(`/companies/${co.id}/library/files`, { fileName: 'contract.txt', mimeType: 'text/plain', contentBase64: txt('y'), sectionId: 'auto' });
    assert.equal(asManager.status, 201, JSON.stringify(asManager.body));
    assert.notEqual(sectionOf(asManager.body.id), 'contracts');
  });

  test(`a file already in the library is not added again, whatever its name or folder (${engine})`, async () => {
    const { co, mk, as, store } = setup(engine);
    const admin = as(mk('Admin'));
    const send = (body) => admin.post(`/companies/${co.id}/library/files`, { mimeType: 'text/plain', skipSame: true, ...body });
    const first = await send({ fileName: 'a.txt', contentBase64: txt('hello'), folder: 'Old/2024' });
    assert.equal(first.status, 201);
    const again = await send({ fileName: 'a.txt', contentBase64: txt('hello'), folder: 'Old/2024' });
    assert.equal(again.status, 200);
    assert.equal(again.body.skipped, true);
    assert.equal(again.body.id, first.body.id);
    const renamed = await send({ fileName: 'copy of a.txt', contentBase64: txt('hello'), folder: 'Elsewhere' });
    assert.equal(renamed.body.skipped, true, 'same bytes under another name and folder');
    assert.equal(renamed.body.fileName, 'a.txt', 'it says which file it already is');
    assert.equal(renamed.body.folder, 'Old/2024');
    const sameSizeOther = await send({ fileName: 'a.txt', contentBase64: txt('HELLO'), folder: 'Old/2024' });
    assert.equal(sameSizeOther.status, 201, 'same name, size and folder but other bytes is another file');
    const noFlag = await send({ fileName: 'a.txt', contentBase64: txt('hello'), skipSame: undefined });
    assert.equal(noFlag.status, 201, 'without the flag, as before');
    assert.equal(store.listRecordAttachments(co.id, 'company', co.id).length, 3);
  });

  test(`a private copy the person cannot see is not given away by the duplicate check (${engine})`, async () => {
    const { co, mk, as, owner } = setup(engine);
    const ownerApi = as(owner);
    const secret = await ownerApi.post(`/companies/${co.id}/library/files`, { fileName: 'merger.txt', mimeType: 'text/plain', contentBase64: txt('the secret terms'), sectionId: 'private', people: [] });
    assert.equal(secret.status, 201, JSON.stringify(secret.body));
    const admin = as(mk('Admin'));
    const mine = await admin.post(`/companies/${co.id}/library/files`, { fileName: 'terms.txt', mimeType: 'text/plain', contentBase64: txt('the secret terms'), skipSame: true });
    assert.equal(mine.status, 201, 'added as a new file, not "already there"');
    assert.notEqual(mine.body.id, secret.body.id);
  });

  test(`suggestions list unplaced files by name and by the words read inside, and accepting one moves it (${engine})`, async () => {
    const { co, mk, as, store, server } = setup(engine);
    const adminUser = mk('Admin');
    const admin = as(adminUser);
    const up = async (body) => (await admin.post(`/companies/${co.id}/library/files`, { mimeType: 'text/plain', ...body })).body;
    const byName = await up({ fileName: 'Service Agreement.txt', contentBase64: txt('nothing') });
    const byText = await up({ fileName: 'scan-001.txt', contentBase64: txt('فاتورة ضريبية\nTax Invoice No. 7') });
    const placed = await up({ fileName: 'contract-2.txt', contentBase64: txt('x'), sectionId: 'papers' });
    const plain = await up({ fileName: 'notes.txt', contentBase64: txt('hello') });
    const inWork = await up({ fileName: 'Tax invoice 9.txt', contentBase64: txt('x'), sectionId: 'work' });
    const secret = await up({ fileName: 'contract-secret.txt', contentBase64: txt('x'), sectionId: 'private', people: [] });
    await server.documentText?.idle?.();
    await new Promise((r) => setTimeout(r, 150));

    const res = await admin.get(`/companies/${co.id}/library/suggestions`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const by = Object.fromEntries(res.body.items.map((i) => [i.id, i]));
    assert.equal(by[byName.id]?.to, 'contracts');
    assert.equal(by[byText.id]?.to, 'invoices', 'from the words inside');
    assert.equal(by[placed.id], undefined, 'someone already placed it');
    assert.equal(by[plain.id], undefined, 'nothing to suggest');
    assert.equal(by[inWork.id]?.to, 'invoices', 'work files is where uploads land by default');
    assert.equal(by[secret.id], undefined, 'private files are never suggested');

    const moved = await admin.put(`/library-files/attachment/${byName.id}/section`, { sectionId: 'contracts' });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    const after = await admin.get(`/companies/${co.id}/library/suggestions`);
    assert.equal(after.body.items.some((i) => i.id === byName.id), false, 'once placed it is not suggested again');

    // An employee without documents rights sees nothing to move.
    const emp = await as(mk('Employee')).get(`/companies/${co.id}/library/suggestions`);
    assert.equal(emp.status, 200);
    assert.deepEqual(emp.body.items, []);
    // Someone outside the company is turned away.
    const outsider = store.createUser({ name: 'Out', email: `out${++seq}@sorting.test`, password: 'x', role: 'Admin', companyIds: [], companyRoles: [] });
    assert.equal((await as(outsider).get(`/companies/${co.id}/library/suggestions`)).status, 403);
    void store;
  });

  test(`suggestions and "auto" learn from how a folder's other files were placed (${engine})`, async () => {
    const { co, mk, as, store } = setup(engine);
    const admin = as(mk('Admin'));
    const up = async (body) => (await admin.post(`/companies/${co.id}/library/files`, { mimeType: 'text/plain', contentBase64: txt(`c${++seq}`), ...body })).body;
    await up({ fileName: 'a.txt', folder: 'Hotel', sectionId: 'contracts' });
    await up({ fileName: 'b.txt', folder: 'Hotel / 2025', sectionId: 'contracts' });
    const left = await up({ fileName: 'scan.txt', folder: 'Hotel' });
    const res = await admin.get(`/companies/${co.id}/library/suggestions`);
    const hit = res.body.items.find((i) => i.id === left.id);
    assert.equal(hit?.to, 'contracts', JSON.stringify(res.body));
    assert.equal(hit.because, 'learned: Hotel');
    const auto = await up({ fileName: 'page2.txt', folder: 'Hotel', sectionId: 'auto' });
    assert.equal(store.getRecordAttachmentById(auto.id).sectionId, 'contracts');
    // Private files teach nothing.
    await up({ fileName: 'p1.txt', folder: 'Board', sectionId: 'private', people: [] });
    await up({ fileName: 'p2.txt', folder: 'Board', sectionId: 'private', people: [] });
    const board = await up({ fileName: 'p3.txt', folder: 'Board', sectionId: 'auto' });
    assert.notEqual(store.getRecordAttachmentById(board.id).sectionId, 'private');
  });

  test(`a folder holds the files of the folders inside it, and renaming it renames them too (${engine})`, async () => {
    const { co, mk, as, store } = setup(engine);
    const admin = as(mk('Admin'));
    const up = async (body) => (await admin.post(`/companies/${co.id}/library/files`, { mimeType: 'text/plain', contentBase64: txt(`f${++seq}`), ...body })).body;
    const top = await up({ fileName: 'top.txt', folder: 'Old' });
    const deep = await up({ fileName: 'deep.txt', folder: 'Old / 2024' });
    const other = await up({ fileName: 'other.txt', folder: 'Older' });
    const page = (await admin.get(`/companies/${co.id}/library`)).body;
    assert.deepEqual(page.folderCounts, { Old: 2, 'Old / 2024': 1, Older: 1 });
    const inOld = (await admin.get(`/companies/${co.id}/library?folder=Old`)).body.items.map((i) => i.id).sort();
    assert.deepEqual(inOld, [top.id, deep.id].sort(), 'not "Older"');

    const renamed = await admin.put(`/companies/${co.id}/library/folders`, { from: 'Old', to: 'Archive' });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
    assert.deepEqual(renamed.body, { moved: 2, left: 0 });
    assert.equal(store.getRecordAttachmentById(top.id).folder, 'Archive');
    assert.equal(store.getRecordAttachmentById(deep.id).folder, 'Archive / 2024');
    assert.equal(store.getRecordAttachmentById(other.id).folder, 'Older');

    const out = await admin.put(`/companies/${co.id}/library/folders`, { from: 'Archive', to: '' });
    assert.deepEqual(out.body, { moved: 1, left: 0 });
    assert.equal(store.getRecordAttachmentById(top.id).folder ?? null, null);
    assert.equal(store.getRecordAttachmentById(deep.id).folder, 'Archive / 2024', 'files in the folders inside stay');

    // Someone who may not change files moves nothing; an outsider is turned away.
    const emp = await as(mk('Employee')).put(`/companies/${co.id}/library/folders`, { from: 'Archive', to: 'X' });
    assert.equal(emp.status, 200);
    assert.equal(emp.body.moved, 0);
    assert.equal(store.getRecordAttachmentById(deep.id).folder, 'Archive / 2024');
    const outsider = store.createUser({ name: 'Out', email: `out${++seq}@sorting.test`, password: 'x', role: 'Admin', companyIds: [], companyRoles: [] });
    assert.equal((await as(outsider).put(`/companies/${co.id}/library/folders`, { from: 'Archive', to: 'X' })).status, 403);
  });
}
