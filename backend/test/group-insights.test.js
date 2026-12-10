const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/**
 * A group's dashboard carries the group's period figures (sales, cash, deals,
 * work) merged across its companies, like one company's dashboard shows them.
 * Money is added only in the group's currency; other currencies are named.
 */

let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-ginsights-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [group, a, usd] = ['Group', 'Alpha', 'Dollar Co'].map((name) => store.createCompany({ name }));
  for (const x of [a, usd]) store.setCompanyParent(x.id, group.id, null);
  const mk = (cos, role) => store.createUser({ name: `u${++seq}`, email: `u${seq}@ginsights.test`, password: 'x', role, companyIds: cos.map((x) => x.id), companyRoles: cos.map((x) => ({ companyId: x.id, role })) });
  const call = (u, url) => request(server).get(url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
  const invoice = (company, total) => {
    const client = store.createClient({ companyId: company.id, name: `C${++seq}`, email: `c${seq}@ginsights.test`, address: 'Muscat' });
    return store.createInvoice({ companyId: company.id, clientId: client.id, issueDate: new Date(), dueDate: new Date(Date.now() + 86400000), status: 'Sent', lineItems: [{ itemType: 'Manual', description: 'x', quantity: 1, unitPrice: total, amount: total }] });
  };
  return { store, group, a, usd, mk, call, invoice };
};

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`the group dashboard has the group's figures, money in one currency only (${engine})`, async () => {
    const { store, group, a, usd, mk, call, invoice } = setup(engine);
    const omr = store.getCompanyFinanceSettings(group.id).currencyCode;
    store.updateCompanyFinanceSettings(a.id, { ...store.getCompanyFinanceSettings(a.id), currencyCode: omr });
    store.updateCompanyFinanceSettings(usd.id, { ...store.getCompanyFinanceSettings(usd.id), currencyCode: omr === 'USD' ? 'EUR' : 'USD' });
    const admin = mk([group, a, usd], 'Admin');
    const tax = (n) => n; // totals below are compared as billed, whatever tax the invoice adds
    const one = invoice(group, 100);
    const two = invoice(a, 50);
    invoice(usd, 7000);
    const worker = mk([group, a], 'Employee');
    store.createTask({ title: 'Late', description: '', status: 'To Do', priority: 'Medium', tags: [], companyId: a.id, projectId: '', assignedUserIds: [worker.id], dueDate: new Date(Date.now() - 3 * 86400000) });
    store.createTask({ title: 'Open', description: '', status: 'To Do', priority: 'Medium', tags: [], companyId: group.id, projectId: '', assignedUserIds: [worker.id] });

    const res = await call(admin, `/companies/${group.id}/dashboard?scope=tree`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const ins = res.body.insights;
    assert.ok(ins, 'the group dashboard carries insights');
    assert.equal(ins.currency, omr);
    assert.equal(ins.variant, 'Admin');
    const kpi = (id) => ins.kpis.find((k) => k.id === id);
    const billed = store.getInvoiceById(one.id).total + store.getInvoiceById(two.id).total;
    assert.equal(kpi('revenue').value, tax(billed), 'both companies in the group currency add up; the other currency stays out');
    assert.equal(kpi('receivables').sub.value, null, 'days-to-pay is not made up for several companies');
    assert.deepEqual(ins.otherCurrency.map((c) => c.id), [usd.id]);
    assert.equal(ins.cashflow.at(-1).billed, billed);
    assert.equal(ins.topClients.length, 2);
    // Work from every company, one line per person.
    const row = ins.team.find((t) => t.userId === worker.id);
    assert.deepEqual({ open: row.open, overdue: row.overdue }, { open: 2, overdue: 1 });

    // Someone with no company-wide view gets no group figures.
    const mine = await call(worker, `/companies/${group.id}/dashboard?scope=tree`);
    assert.equal(mine.status, 200);
    assert.deepEqual(mine.body.insights.kpis, []);
    assert.equal(mine.body.insights.team, undefined);
  });
}
