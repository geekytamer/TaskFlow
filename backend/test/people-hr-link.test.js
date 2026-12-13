const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/** The "not linked to an HR record" flag counts a staff record anywhere in the group. */

let seq = 0;
for (const engine of ['legacy', 'v2']) {
  test(`a staff record in another company of the group links the person (${engine})`, async () => {
    const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-hrlink-'), 'taskflow.db'), seedOnEmpty: false });
    const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
    server.unref();
    const [group, a, outside] = ['Group', 'A', 'Outside'].map((name) => store.createCompany({ name }));
    store.setCompanyParent(a.id, group.id, null);
    const mk = (cos, role) => store.createUser({ name: `u${++seq}`, email: `u${seq}@hrlink.test`, password: 'x', role, companyIds: cos.map((c) => c.id), companyRoles: cos.map((c) => ({ companyId: c.id, role })) });
    const admin = mk([group, a], 'Admin');
    const inA = mk([group], 'Employee');
    const elsewhere = mk([group], 'Employee');
    const none = mk([group], 'Employee');
    const link = (companyId, user) => { const e = store.createEmployee({ companyId, name: user.name }); store.db.prepare('UPDATE employees SET userId = ? WHERE id = ?').run(user.id, e.id); };
    link(a.id, inA);
    link(outside.id, elsewhere);
    const res = await request(server).get(`/companies/${group.id}/people`).set('Authorization', `Bearer ${store.issueToken(admin.id)}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const flag = (u) => res.body.find((p) => p.userId === u.id)?.linkedToHr;
    assert.equal(flag(inA), true, 'record in a member company');
    assert.equal(flag(none), false);
    assert.equal(flag(elsewhere), false, 'a company outside the group does not count');
  });
}
