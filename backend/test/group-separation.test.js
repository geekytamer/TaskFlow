const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/** Leaving the group changes no record and no answer of the company that leaves. */
for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`a company taken out of the group keeps everything (${engine})`, async () => {
    const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-sep-'), 'taskflow.db'), seedOnEmpty: false });
    const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
    server.unref();
    const group = store.createCompany({ name: 'Group' });
    const a = store.createCompany({ name: 'A' });
    const b = store.createCompany({ name: 'B' });
    for (const c of [a, b]) store.setCompanyParent(c.id, group.id, null);
    const admin = store.createUser({ name: 'Admin', email: 'a@sep.test', password: 'x', role: 'Admin', companyIds: [a.id], companyRoles: [{ companyId: a.id, role: 'Admin' }] });
    const project = store.createProject({ name: 'P', description: '', color: '#000', companyId: a.id, visibility: 'Public', memberIds: [admin.id] });
    store.createTask({ title: 'T', description: '', status: 'To Do', priority: 'Medium', tags: [], companyId: a.id, projectId: project.id, assignedUserIds: [admin.id] });
    store.createRecordAttachment({ companyId: a.id, entityType: 'company', entityId: a.id, fileName: 'CR.pdf', paperType: 'commercial_register', expiresOn: '2030-01-01' });
    const read = async () => {
      const out = {};
      for (const url of ['/tasks', '/projects', `/companies/${a.id}/library`, `/companies/${a.id}/papers`, `/companies/${a.id}/members`, `/companies/${a.id}/invoices`]) {
        const res = await request(server).get(url).set('Authorization', `Bearer ${store.issueToken(admin.id)}`);
        assert.equal(res.status, 200, `${url} ${JSON.stringify(res.body)}`);
        out[url] = res.body;
      }
      return out;
    };
    const before = await read();
    assert.equal(before[`/companies/${a.id}/papers`].length, 1);
    store.setCompanyParent(a.id, null, null);
    assert.deepEqual(await read(), before);
  });
}
