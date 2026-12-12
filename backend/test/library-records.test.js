const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');

const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { payState, termState, today } = require('../dist/documents/library-details');
const { makeTmpDir } = require('./helpers/tmp');

/** Library stages 2 and 3 (spec 2026-12-12): invoices, contracts, design approval, stars and recently opened. */

let seq = 0;
const PDF = Buffer.from('%PDF-1.4 test').toString('base64');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
const inDays = (n) => new Date(Date.now() + n * 864e5);
const dayIn = (n) => today(inDays(n));

const setup = (engine = 'legacy') => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-records-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const co = store.createCompany({ name: 'Co' });
  const mk = (role, extra = {}) => store.createUser({ name: `${role}${++seq}`, email: `${role}${seq}@records.test`, password: 'x', role, companyIds: [co.id], companyRoles: [{ companyId: co.id, role }], ...extra });
  const withToken = (token) => {
    const call = (m) => (url, body) => { const r = request(server)[m](url).set('Authorization', `Bearer ${token}`); return body === undefined ? r : r.send(body); };
    return { get: call('get'), post: call('post'), put: call('put'), del: call('delete') };
  };
  const as = (u) => withToken(store.issueToken(u.id));
  const ok = async (p, status = 200) => { const res = await p; assert.equal(res.status, status, JSON.stringify(res.body)); return res.body; };
  const lib = (api, query = '') => ok(api.get(`/companies/${co.id}/library${query}`));
  const upload = (api, body) => ok(api.post(`/companies/${co.id}/library/files`, { fileName: 'f.pdf', mimeType: 'application/pdf', contentBase64: PDF, ...body }), 201);
  const grant = (section, grants) => store.library.setGrants(co.id, section, grants);
  return { server, store, co, mk, as, withToken, ok, lib, upload, grant, admin: mk('Admin'), manager: mk('Manager'), employee: mk('Employee') };
};
const section = (page, id) => page.sections.find((s) => s.id === id);
const numbers = (body) => body.rows.map((r) => r.number).sort();

const money = ({ store, co }) => {
  const contact = store.createContact({ companyId: co.id, name: 'Noor Trading', type: 'Client', status: 'Active' });
  const invoice = (number, total, due, status) => store.createInvoice({
    invoiceNumber: number, companyId: co.id, clientId: contact.clientId ?? contact.id, contactId: contact.id, issueDate: inDays(-40), dueDate: inDays(due), total: 0, status,
    lineItems: [{ itemType: 'Manual', description: 'Work', quantity: 1, unitPrice: total, amount: total }],
  });
  const bill = (number, amount, due, status) => store.createVendorBill({ companyId: co.id, vendorName: 'Print House', referenceInvoiceNumber: number, issueDate: inDays(-5), dueDate: inDays(due), amount, status });
  return { late: invoice('INV-LATE', 100, -3, 'Sent'), open: invoice('INV-OPEN', 50, 10, 'Sent'), draft: invoice('INV-DRAFT', 999, 10, 'Draft'), bill: bill('PH-77', 30, 10, 'Approved') };
};

test('pay and term states', () => {
  const now = new Date('2026-12-12T10:00:00Z');
  assert.equal(payState('Sent', 10, new Date('2026-12-12T00:00:00Z'), now), 'unpaid', 'due today is not late');
  assert.equal(payState('Sent', 10, new Date('2026-12-11T00:00:00Z'), now), 'overdue');
  assert.equal(payState('Overdue', 0, new Date('2026-12-01T00:00:00Z'), now), 'paid', 'nothing left');
  assert.equal(payState('Draft', 10, new Date('2026-12-01T00:00:00Z'), now), 'draft');
  assert.equal(termState(undefined, now), 'open');
  assert.equal(termState('2026-12-12', now), 'soon', 'valid through its last day');
  assert.equal(termState('2026-12-11', now), 'expired');
  assert.equal(termState('2027-02-10', now), 'soon');
  assert.equal(termState('2027-02-11', now), 'active');
});

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`invoices in the library: Finance's own people only, and the section's list (${engine})`, async () => {
    const t = setup(engine);
    const { store, co, as, ok, lib, grant, admin, manager, employee } = t;
    const { late, bill } = money(t);
    store.createRecordAttachment({ companyId: co.id, entityType: 'vendor_bill', entityId: bill.id, fileName: 'scan.jpg', mimeType: 'image/jpeg', content: Buffer.from([1]) });
    const url = `/companies/${co.id}/library/invoices`;
    const api = as(manager);

    const all = await ok(api.get(url));
    assert.deepEqual(numbers(all), ['INV-DRAFT', 'INV-LATE', 'INV-OPEN', 'VI-0001']);
    assert.deepEqual(all.rows.find((r) => r.number === 'VI-0001').files.map((f) => f.name), ['scan.jpg']);
    assert.equal(all.rows.find((r) => r.number === 'INV-LATE').party, 'Noor Trading');
    assert.equal(all.totals.find((x) => x.kind === 'invoice').left, 150, 'a draft is not owed');
    assert.deepEqual(numbers(await ok(api.get(`${url}?state=overdue`))), ['INV-LATE']);
    assert.deepEqual(numbers(await ok(api.get(`${url}?kind=bill`))), ['VI-0001']);
    assert.deepEqual(numbers(await ok(api.get(`${url}?party=Noor%20Trading&state=unpaid`))), ['INV-OPEN']);
    assert.deepEqual(numbers(await ok(api.get(`${url}?from=${dayIn(-10)}`))), ['VI-0001']);
    assert.deepEqual(numbers(await ok(api.get(`${url}?q=ph-77`))), ['VI-0001']);
    await ok(api.get(`${url}?state=nonsense`), 400);
    assert.equal(section(await lib(api), 'invoices').records, 4);

    // An employee sees none, not even how many; on the section's list they still need Finance.
    const worker = as(employee);
    assert.deepEqual((await ok(worker.get(url))), { rows: [], total: 0, truncated: false, parties: [], totals: [] });
    assert.equal(section(await lib(worker), 'invoices'), undefined);
    grant('invoices', [{ kind: 'user', value: employee.id, level: 'view' }]);
    assert.equal((await ok(worker.get(url))).total, 0);
    // The list keeps the manager out; an admin stays in.
    assert.equal((await ok(api.get(url))).total, 0);
    assert.equal(section(await lib(api), 'invoices'), undefined);
    assert.equal((await ok(as(admin).get(url))).total, 4);
    // A private scan leaves the invoice, for everyone but its people.
    grant('invoices', []);
    const boss = t.mk('Admin');
    store.library.setOwners(co.id, [boss.id], boss.id);
    const scan = store.listRecordAttachments(co.id, 'vendor_bill', bill.id)[0];
    await ok(as(boss).put(`/library-files/attachment/${scan.id}/access`, { isPrivate: true, people: [] }));
    const after = await ok(api.get(url));
    assert.deepEqual(after.rows.flatMap((r) => r.files), []);
    // Module off in Finance: its rows go.
    store.updateCompany(co.id, { disabledModules: ['invoices'] });
    assert.deepEqual(numbers(await ok(api.get(url))), ['VI-0001']);
    assert.ok(late);
    // Another company's member gets nothing.
    const other = store.createCompany({ name: 'Other' });
    const stranger = store.createUser({ name: 'S', email: `s${++seq}@records.test`, password: 'x', role: 'Admin', companyIds: [other.id], companyRoles: [{ companyId: other.id, role: 'Admin' }] });
    for (const p of ['invoices', 'agreements']) assert.equal((await as(stranger).get(`/companies/${co.id}/library/${p}`)).status, 403);
  });

  test(`contracts: dates, who may change them, filters (${engine})`, async () => {
    const { co, as, ok, lib, upload, manager, employee, grant } = setup(engine);
    const api = as(manager);
    const soon = await upload(api, { fileName: 'Rent.pdf', sectionId: 'contracts', party: 'Landlord', startsOn: dayIn(-300), endsOn: dayIn(20) });
    const old = await upload(api, { fileName: 'Old.pdf', sectionId: 'contracts', party: 'Supplier', endsOn: dayIn(-2) });
    await upload(api, { fileName: 'Open.pdf', sectionId: 'contracts' });
    const paper = await upload(api, { fileName: 'Note.pdf' });
    const names = async (query) => (await lib(api, `?section=contracts${query}`)).items.map((i) => i.name).sort();
    assert.deepEqual(await names('&term=soon'), ['Rent.pdf']);
    assert.deepEqual(await names('&term=expired'), ['Old.pdf']);
    assert.deepEqual(await names('&term=open'), ['Open.pdf']);
    assert.deepEqual(await names('&party=Landlord'), ['Rent.pdf']);
    assert.deepEqual(await names('&q=landlord'), ['Rent.pdf']);
    assert.deepEqual((await lib(api, '?section=contracts')).parties, ['Landlord', 'Supplier']);
    // Renewed.
    await ok(api.put(`/library-files/attachment/${old.id}/contract`, { party: 'Supplier', endsOn: dayIn(200) }));
    assert.deepEqual(await names('&term=active'), ['Old.pdf']);
    await ok(api.put(`/library-files/attachment/${old.id}/contract`, { startsOn: dayIn(2), endsOn: dayIn(1) }), 400);
    await ok(api.put(`/library-files/attachment/${old.id}/contract`, { endsOn: '2026-02-30' }), 400);
    await ok(api.put(`/library-files/attachment/${paper.id}/contract`, { endsOn: dayIn(1) }), 409);
    await ok(as(employee).put(`/library-files/attachment/${soon.id}/contract`, { endsOn: dayIn(1) }), 403);
    grant('contracts', [{ kind: 'user', value: employee.id, level: 'view' }]);
    await ok(as(employee).put(`/library-files/attachment/${soon.id}/contract`, { endsOn: dayIn(1) }), 403);
    await ok(api.put(`/library-files/attachment/${soon.id}/contract`, { endsOn: dayIn(1) }), 404);
    assert.equal((await lib(as(employee), '?section=contracts')).items.length, 3);
    assert.ok(co);
  });

  test(`a design is sent, decided and answered (${engine})`, async () => {
    const { store, co, as, ok, lib, upload, manager, admin, employee, grant, mk } = setup(engine);
    const viewer = mk('Employee');
    grant('design', [{ kind: 'user', value: employee.id, level: 'edit' }, { kind: 'user', value: manager.id, level: 'manage' }, { kind: 'user', value: viewer.id, level: 'view' }]);
    const designer = as(employee);
    const art = await upload(designer, { fileName: 'Poster.jpg', mimeType: 'image/jpeg', sectionId: 'design', thumbBase64: JPEG });
    const url = `/library-files/attachment/${art.id}/review`;
    const bell = (u) => store.listNotifications(u.id).filter((n) => n.type === 'library_review');
    assert.equal((await lib(designer, '?section=design&review=draft')).items[0].hasThumb, true);
    await ok(designer.put(url, { status: 'approved' }), 403);
    await ok(as(viewer).put(url, { status: 'waiting' }), 403);
    await ok(designer.put(url, { status: 'waiting' }));
    await ok(designer.put(url, { status: 'waiting' }));
    assert.equal(bell(manager).length, 1, 'told once');
    assert.equal(bell(admin).length, 1);
    assert.equal(bell(viewer).length, 0);
    assert.equal(bell(employee).length, 0);
    await ok(as(manager).put(url, { status: 'changes' }), 400);
    const answer = await ok(as(manager).put(url, { status: 'changes', note: 'Bigger logo' }));
    assert.equal(answer.status, 'changes');
    assert.equal(answer.note, 'Bigger logo');
    assert.equal(answer.askedById, undefined);
    assert.equal(bell(employee).length, 1);
    await ok(designer.put(url, { status: 'waiting' }));
    await ok(as(manager).put(url, { status: 'approved' }));
    assert.equal(bell(employee).length, 2);
    assert.deepEqual((await lib(as(viewer), '?section=design&review=approved')).items.map((i) => i.name), ['Poster.jpg']);
    // Outside Design there is nothing to approve.
    const other = await upload(as(admin), { fileName: 'x.pdf', sectionId: 'work' });
    await ok(as(admin).put(`/library-files/attachment/${other.id}/review`, { status: 'waiting' }), 409);

    // The picture follows the file's access.
    const thumb = (u) => as(u).get(`/library-files/attachment/${art.id}/thumb`);
    assert.equal((await thumb(viewer)).headers['content-type'], 'image/jpeg');
    assert.equal((await thumb(mk('Employee'))).status, 404);
    await ok(designer.post(`/companies/${co.id}/library/files`, { fileName: 'a.jpg', contentBase64: PDF, sectionId: 'design', thumbBase64: PDF }), 400);
    store.deleteRecordAttachment(art.id);
    for (const table of ['library_thumbs', 'library_reviews']) assert.equal(store.db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE sourceId = ?`).get(art.id).n, 0, table);
    // Without a list on the section: whoever keeps the company's files is told, and can decide.
    grant('design', []);
    const told = bell(manager).length;
    const flyer = await upload(as(admin), { fileName: 'Flyer.jpg', mimeType: 'image/jpeg', sectionId: 'design' });
    await ok(as(admin).put(`/library-files/attachment/${flyer.id}/review`, { status: 'waiting' }));
    assert.equal(bell(manager).length, told + 1, 'the manager is told');
    assert.equal(bell(viewer).length, 0);
    await ok(as(manager).put(`/library-files/attachment/${flyer.id}/review`, { status: 'approved' }));
  });

  test(`stars and recently opened are each person's own (${engine})`, async () => {
    const { server, store, co, as, withToken, ok, lib, upload, manager, employee, mk } = setup(engine);
    const root = mk('Admin', { isSuperAdmin: true });
    const a = await upload(as(manager), { fileName: 'A.pdf' });
    const b = await upload(as(manager), { fileName: 'B.pdf' });
    const api = as(manager);
    const names = async (who, query) => (await lib(who, query)).items.map((i) => i.name);
    await ok(api.put(`/library-files/attachment/${a.id}/star`, { starred: true }));
    assert.deepEqual(await names(api, '?mine=starred'), ['A.pdf']);
    assert.deepEqual(await names(as(root), '?mine=starred'), []);
    await ok(api.post(`/library-files/attachment/${b.id}/opened`), 204);
    await new Promise((r) => setTimeout(r, 5));
    await ok(api.post(`/library-files/attachment/${a.id}/opened`), 204);
    assert.deepEqual(await names(api, '?mine=recent'), ['A.pdf', 'B.pdf'], 'last opened first');
    await ok(api.put(`/library-files/attachment/${a.id}/star`, { starred: false }));
    assert.deepEqual(await names(api, '?mine=starred'), []);
    // An employee: a file of their own task, not a company file.
    const project = store.createProject({ name: 'P', description: '', color: '#000', companyId: co.id, visibility: 'Private', memberIds: [] });
    const mkTask = (who) => store.createTask({ title: 'T', description: '', status: 'To Do', priority: 'Medium', tags: [], companyId: co.id, projectId: project.id, assignedUserIds: [who.id] });
    const file = (task) => store.createRecordAttachment({ companyId: co.id, entityType: 'task', entityId: task.id, fileName: 'mine.pdf', content: Buffer.from('x') });
    const mine = file(mkTask(employee));
    const theirs = file(mkTask(manager));
    const worker = as(employee);
    await ok(worker.put(`/library-files/attachment/${mine.id}/star`, { starred: true }));
    assert.deepEqual(await names(worker, '?mine=starred'), ['mine.pdf']);
    for (const id of [a.id, theirs.id]) {
      await ok(worker.put(`/library-files/attachment/${id}/star`, { starred: true }), 404);
      await ok(worker.post(`/library-files/attachment/${id}/opened`), 404);
    }
    // Someone else's session leaves nothing behind.
    const started = await request(server).post(`/admin/impersonate/${manager.id}`).set('Authorization', `Bearer ${store.issueToken(root.id)}`);
    assert.equal(started.status < 300, true, JSON.stringify(started.body));
    await ok(withToken(started.body.token).put(`/library-files/attachment/${a.id}/star`, { starred: true }));
    assert.deepEqual(await names(api, '?mine=starred'), []);
  });
}

test('ending contracts are announced once per step, to those who may open them, unnamed when private', async () => {
  const { store, co, as, ok, upload, manager, admin, grant, mk } = setup();
  const owner = mk('Admin');
  store.library.setOwners(co.id, [owner.id], owner.id);
  const file = await upload(as(owner), { fileName: 'Secret deal.pdf', sectionId: 'contracts', endsOn: dayIn(20) });
  const bell = (u) => store.listNotifications(u.id).filter((n) => n.entityType === 'library_contract');
  store.sweepContracts();
  store.sweepContracts();
  assert.equal(bell(manager).length, 1);
  assert.match(bell(manager)[0].title, /Secret deal/);
  await ok(as(owner).put(`/library-files/attachment/${file.id}/access`, { isPrivate: true, people: [] }));
  assert.equal(bell(manager).length, 0, 'its name leaves the reminders already sent');
  store.sweepContracts();
  assert.equal(bell(manager).length + bell(admin).length, 0);
  assert.equal(bell(owner).length, 1);
  assert.doesNotMatch(JSON.stringify(bell(owner)), /Secret deal/);
  // Renewed: quiet. Moved elsewhere: quiet too.
  const b = await upload(as(owner), { fileName: 'B.pdf', sectionId: 'contracts', endsOn: dayIn(5) });
  await ok(as(owner).put(`/library-files/attachment/${b.id}/section`, { sectionId: 'work' }));
  store.sweepContracts();
  assert.equal(bell(manager).length, 0);
  grant('contracts', [{ kind: 'user', value: owner.id, level: 'manage' }]);
  await ok(as(owner).put(`/library-files/attachment/${b.id}/section`, { sectionId: 'contracts' }));
  store.sweepContracts();
  assert.equal(bell(manager).length, 0, 'not on the list');
  assert.equal(bell(admin).length, 1);
});

test('sent influencer agreements are listed for whoever sees the campaign, and campaign files carry the client', async () => {
  const { store, co, as, ok, lib, manager, employee, grant } = setup();
  const client = store.createContact({ companyId: co.id, name: 'Noor Trading', type: 'Client', status: 'Active' });
  const star = store.createContact({ companyId: co.id, name: 'Salma', type: 'Influencer', status: 'Active' });
  const campaign = store.createCrmCampaign({ companyId: co.id, name: 'Ramadan', contactId: client.id, status: 'Active', visibility: 'Private', ownerUserId: manager.id, endDate: new Date('2026-12-31') });
  store.agreements.create(co.id, campaign.id, star.id);
  const url = `/companies/${co.id}/library/agreements`;
  assert.deepEqual(await ok(as(manager).get(url)), [], 'a draft is not an agreement yet');
  store.agreements.update(store.agreements.listForCampaign(campaign.id)[0].id, { status: 'sent', sentAt: new Date().toISOString() });
  const [row] = await ok(as(manager).get(url));
  assert.equal(row.party, 'Salma');
  assert.equal(row.campaignName, 'Ramadan');
  assert.equal(row.endsOn, '2026-12-31');
  assert.equal('terms' in row, false);
  assert.deepEqual(await ok(as(employee).get(url)), [], 'not their campaign');
  store.createRecordAttachment({ companyId: co.id, entityType: 'campaign', entityId: campaign.id, fileName: 'art.png', mimeType: 'image/png', content: Buffer.from('x') });
  const page = await lib(as(manager), `?section=design&client=${client.id}`);
  assert.deepEqual(page.items.map((i) => [i.name, i.client.name, i.campaign.name]), [['art.png', 'Noor Trading', 'Ramadan']]);
  assert.deepEqual(page.campaigns, [{ id: campaign.id, name: 'Ramadan' }]);
  // Added from the library: only to a campaign the person sees, and only a design.
  const up = `/companies/${co.id}/library/files`;
  const file = { fileName: 'new.png', mimeType: 'image/png', contentBase64: Buffer.from('y').toString('base64'), sectionId: 'design', campaignId: campaign.id };
  const added = await as(manager).post(up, file);
  assert.equal(added.status, 201, JSON.stringify(added.body));
  assert.deepEqual([added.body.entityType, added.body.entityId], ['campaign', campaign.id]);
  assert.equal((await as(manager).post(up, { ...file, sectionId: 'work' })).status, 400);
  assert.equal((await as(manager).post(up, { ...file, campaignId: 'nope' })).status, 404);
  grant('design', [{ kind: 'user', value: employee.id, level: 'edit' }]);
  assert.equal((await as(employee).post(up, { ...file, campaignId: undefined })).status, 201, 'they add designs');
  assert.equal((await as(employee).post(up, file)).status, 404, 'but not to a campaign that is not theirs');
  assert.notEqual((await as(employee).get(`/record-attachments/${added.body.id}/content`)).status, 200, 'nor open its files');
  assert.equal((await lib(as(manager), '?section=design&client=none')).items.length, 0);
  grant('contracts', [{ kind: 'user', value: employee.id, level: 'view' }]);
  assert.deepEqual(await ok(as(manager).get(url)), []);
});

test('a campaign that is not theirs keeps its files from someone who may see documents (v2)', async () => {
  const { store, co, as, ok, employee, manager } = setup('v2');
  const role = store.authz.saveRole(co.id, { name: 'Files reader', grants: [{ key: 'documents.view' }], fields: [] }, null);
  const main = store.authz.assignments(employee.id, co.id).find((a) => a.isMain).roleId;
  store.authz.setAssignments(employee.id, co.id, { mainRoleId: main, addOnRoleIds: [role.id] }, null);
  const client = store.createContact({ companyId: co.id, name: 'Noor Trading', type: 'Client', status: 'Active' });
  const campaignOf = (ownerUserId) => store.createCrmCampaign({ companyId: co.id, name: 'C', contactId: client.id, status: 'Active', visibility: 'Private', ownerUserId });
  const fileOn = (campaign) => store.createRecordAttachment({ companyId: co.id, entityType: 'campaign', entityId: campaign.id, fileName: 'art.png', mimeType: 'image/png', content: Buffer.from('x') });
  const theirs = fileOn(campaignOf(employee.id));
  const another = fileOn(campaignOf(manager.id));
  assert.equal((await as(employee).get(`/record-attachments/${theirs.id}/content`)).status, 200);
  assert.equal((await as(employee).get(`/record-attachments/${another.id}/content`)).status, 404);
  assert.deepEqual((await ok(as(employee).get(`/companies/${co.id}/library`))).items.map((i) => i.id), [theirs.id]);
});
