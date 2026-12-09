const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

/**
 * Phase 2 of "the group is one workplace" (2026-12-09): one template library
 * for the group, each template with its issuing company. A template's company
 * is its issuing company; the library is the group's shared companies.
 */
let seq = 0;
const setup = (engine) => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-gtpl-'), 'taskflow.db'), seedOnEmpty: false });
  const server = createServer({ store, dbPath: ':memory:', seedOnEmpty: false, allowSeedReset: false, permissionsEngine: engine, logger: { info() {}, warn() {}, error() {} } }).listen(0);
  server.unref();
  const [group, a, b, sep] = ['Group', 'GIG', 'Hammer', 'Peak'].map((name) => store.createCompany({ name }));
  for (const c of [a, b, sep]) store.setCompanyParent(c.id, group.id, null);
  store.setCompanyUmbrella(group.id, true);
  store.setCompanyKeepsSeparate(sep.id, true, null);
  const mk = (cos, role = 'Admin', extra = {}) => {
    const roles = cos.map((c) => (Array.isArray(c) ? { companyId: c[0].id, role: c[1] } : { companyId: c.id, role }));
    return store.createUser({ name: `u${++seq}`, email: `u${seq}@gtpl.test`, password: 'x', role, companyIds: roles.map((r) => r.companyId), companyRoles: roles, ...extra });
  };
  const call = (u, method, url, body) => {
    const r = request(server)[method](url).set('Authorization', `Bearer ${store.issueToken(u.id)}`);
    return body ? r.send(body) : r;
  };
  const tpl = (companyId, name, docType = 'quote') => store.createInvoiceTemplate({ companyId, name, docType, layout: 'classic' });
  const admin = mk([group, a, b, sep]);
  return { store, group, a, b, sep, mk, call, tpl, admin };
};

const look = { layout: 'classic', primaryColor: '#111827', accentColor: '#2563eb' };
const names = (res) => res.body.templates.map((t) => t.name).sort();

for (const engine of ['legacy', 'shadow', 'v2']) {
  test(`the group shows one library of its shared companies, each with its issuing company (${engine})`, async () => {
    const { group, a, b, sep, call, tpl, admin } = setup(engine);
    tpl(a.id, 'GIG quote');
    tpl(b.id, 'Hammer quote');
    tpl(sep.id, 'Peak quote');
    for (const from of [group, a, b]) {
      const res = await call(admin, 'get', `/companies/${from.id}/template-library?docType=quote`);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(names(res), ['GIG quote', 'Hammer quote'], `from ${from.name}: separate company left out`);
      const gig = res.body.templates.find((t) => t.name === 'GIG quote');
      assert.equal(gig.issuingCompanyId, a.id);
      assert.equal(gig.issuingCompanyName, 'GIG');
      assert.equal(gig.canUse, true);
      assert.equal(gig.canEdit, true);
    }
    // The separate company keeps its own, alone.
    const own = await call(admin, 'get', `/companies/${sep.id}/template-library?docType=quote`);
    assert.equal(own.status, 200);
    assert.deepEqual(names(own), ['Peak quote']);
    // The companies a new template may be issued by: legal ones only (no umbrella for a quote).
    const res = await call(admin, 'get', `/companies/${group.id}/template-library?docType=quote`);
    assert.deepEqual(res.body.companies.filter((c) => c.canEdit).map((c) => c.id).sort(), [a.id, b.id].sort());
  });

  test(`existing templates appear unchanged: no record loses its template, counts equal (${engine})`, async () => {
    const { store, group, a, b, call, tpl, admin } = setup(engine);
    const before = store.db.prepare('SELECT id, companyId FROM invoice_templates ORDER BY id').all();
    tpl(a.id, 'jana edition');
    const mid = store.db.prepare('SELECT id, companyId FROM invoice_templates ORDER BY id').all();
    await call(admin, 'get', `/companies/${group.id}/template-library?docType=quote`);
    await call(admin, 'get', `/companies/${group.id}/template-library?docType=invoice`);
    const after = store.db.prepare('SELECT id, companyId FROM invoice_templates ORDER BY id').all();
    assert.equal(mid.length, before.length + 1);
    // Reading the library never adds or moves templates.
    assert.deepEqual(after, mid);
    const invoices = await call(admin, 'get', `/companies/${group.id}/template-library?docType=invoice`);
    const issuers = [...new Set(invoices.body.templates.map((t) => t.issuingCompanyId))];
    assert.deepEqual(issuers.filter(Boolean).sort(), [a.id, b.id].sort(), 'each company its own');
    // Seeded before it became a group with no register: shown without an issuer, not usable until moved.
    for (const t of invoices.body.templates.filter((x) => x.companyId === group.id)) {
      assert.equal(t.issuingCompanyId, null);
      assert.equal(t.canUse, false);
    }
  });

  test(`a group with no register is not re-seeded an invoice template once its own are gone (${engine})`, async () => {
    const { store, group, call, admin, a } = setup(engine);
    store.db.prepare('DELETE FROM invoice_templates WHERE companyId = ?').run(group.id);
    await call(admin, 'get', `/companies/${a.id}/template-library?docType=invoice`);
    assert.equal(store.listInvoiceTemplates(group.id, 'invoice').length, 0);
    // A real company still gets its default back.
    store.db.prepare('DELETE FROM invoice_templates WHERE companyId = ?').run(a.id);
    assert.ok(store.listInvoiceTemplates(a.id, 'invoice').length > 0);
  });

  test(`a person sees only templates of companies they may read, and may use only where they create (${engine})`, async () => {
    const { group, a, b, mk, call, tpl } = setup(engine);
    tpl(a.id, 'GIG quote');
    tpl(b.id, 'Hammer quote');
    // Manager in GIG, Employee (no invoices.view) in Hammer.
    const staff = mk([[group, 'Employee'], [a, 'Manager'], [b, 'Employee']]);
    const res = await call(staff, 'get', `/companies/${group.id}/template-library?docType=quote`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(names(res), ['GIG quote']);
    assert.ok(res.body.missing.includes('Hammer'), JSON.stringify(res.body.missing));
    assert.equal(res.body.templates[0].canUse, true);
    // Not a member of the open company at all: refused.
    const outsider = mk([a]);
    assert.equal((await call(outsider, 'get', `/companies/${b.id}/template-library?docType=quote`)).status, 403);
  });

  test(`a quote made from a template lands in its issuing company; another company's template is refused (${engine})`, async () => {
    const { store, a, b, call, tpl, admin } = setup(engine);
    const gig = tpl(a.id, 'GIG quote');
    const client = store.createContact({ companyId: a.id, kind: 'Organization', name: 'Client', roles: ['Client'] });
    const made = await call(admin, 'post', `/companies/${gig.companyId}/quotations`, { contactId: client.id, templateId: gig.id, items: [{ description: 'Work', quantity: 1, unitPrice: 10 }] });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal(made.body.companyId, a.id);
    const wrong = await call(admin, 'post', `/companies/${b.id}/quotations`, { contactId: client.id, templateId: gig.id, items: [{ description: 'Work', quantity: 1, unitPrice: 10 }] });
    assert.equal(wrong.status, 400);
  });

  test(`group work templates (no issuing company) live in the umbrella; legal kinds need a company (${engine})`, async () => {
    const { store, group, a, mk, call, admin } = setup(engine);
    const made = await call(admin, 'post', `/companies/${group.id}/work-templates`, { name: 'Group memo', docType: 'memo', ...look });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal(made.body.companyId, group.id);
    const legal = await call(admin, 'post', `/companies/${group.id}/work-templates`, { name: 'Group quote', docType: 'quote', ...look });
    assert.equal(legal.status, 400);
    // The old route still refuses the umbrella.
    assert.equal((await call(admin, 'post', `/companies/${group.id}/invoice-templates`, { name: 'X', docType: 'memo', ...look })).status, 400);

    const lib = await call(admin, 'get', `/companies/${a.id}/template-library?docType=memo`);
    const row = lib.body.templates.find((t) => t.name === 'Group memo');
    assert.ok(row, JSON.stringify(lib.body));
    assert.equal(row.issuingCompanyId, null);
    assert.ok(lib.body.companies.some((c) => c.id === group.id && c.isGroup && c.canEdit), 'the group is offered for a memo');

    const renamed = await call(admin, 'put', `/work-templates/${made.body.id}`, { name: 'Head office memo' });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
    assert.equal(store.getInvoiceTemplateById(made.body.id).name, 'Head office memo');

    // A document made from it is a group work document.
    const doc = await call(admin, 'post', `/companies/${group.id}/documents`, { templateId: made.body.id, title: 'Note' });
    assert.equal(doc.status, 201, JSON.stringify(doc.body));
    assert.equal(doc.body.companyId, group.id);

    // An employee of the group may not manage it.
    const staff = mk([[group, 'Employee'], [a, 'Employee']]);
    assert.equal((await call(staff, 'put', `/work-templates/${made.body.id}`, { name: 'Nope' })).status, 403);
    // A legal company's template is not managed through these routes.
    const gigMemo = store.createInvoiceTemplate({ companyId: a.id, name: 'GIG memo', docType: 'memo', layout: 'classic' });
    assert.equal((await call(admin, 'put', `/work-templates/${gigMemo.id}`, { name: 'Nope' })).status, 400);

    // A used template is not deleted; an unused one is.
    assert.equal((await call(admin, 'delete', `/work-templates/${made.body.id}`)).status, 400);
    const spare = await call(admin, 'post', `/companies/${group.id}/work-templates`, { name: 'Spare', docType: 'letter', ...look });
    assert.equal((await call(admin, 'delete', `/work-templates/${spare.body.id}`)).status, 200);
    assert.equal(store.getInvoiceTemplateById(spare.body.id), undefined);
  });

  test(`an unused template moves to another company of the group; a used one stays (${engine})`, async () => {
    const { store, group, a, b, sep, call, tpl, admin, mk } = setup(engine);
    // A legal-kind template stranded on the umbrella (made before it was one).
    store.setCompanyUmbrella(group.id, false);
    const stranded = tpl(group.id, 'Group basic quote');
    store.setCompanyUmbrella(group.id, true);
    const lib = await call(admin, 'get', `/companies/${group.id}/template-library?docType=quote`);
    const row = lib.body.templates.find((t) => t.id === stranded.id);
    assert.ok(row && row.issuingCompanyId === null && row.canUse === false, JSON.stringify(row));

    const moved = await call(admin, 'put', `/invoice-templates/${stranded.id}/issuer`, { companyId: a.id });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    assert.equal(store.getInvoiceTemplateById(stranded.id).companyId, a.id);
    // Not to the umbrella for a legal kind, not out of the group's shared companies.
    assert.equal((await call(admin, 'put', `/invoice-templates/${stranded.id}/issuer`, { companyId: group.id })).status, 400);
    assert.equal((await call(admin, 'put', `/invoice-templates/${stranded.id}/issuer`, { companyId: sep.id })).status, 400);
    // Edit rights on both sides.
    const half = mk([[group, 'Admin'], [a, 'Admin'], [b, 'Employee']]);
    assert.equal((await call(half, 'put', `/invoice-templates/${stranded.id}/issuer`, { companyId: b.id })).status, 403);

    // Once a record uses it, it stays.
    const client = store.createContact({ companyId: a.id, kind: 'Organization', name: 'Client', roles: ['Client'] });
    const q = await call(admin, 'post', `/companies/${a.id}/quotations`, { contactId: client.id, templateId: stranded.id, items: [{ description: 'Work', quantity: 1, unitPrice: 10 }] });
    assert.equal(q.status, 201, JSON.stringify(q.body));
    const refused = await call(admin, 'put', `/invoice-templates/${stranded.id}/issuer`, { companyId: b.id });
    assert.equal(refused.status, 400);
    assert.equal(store.getInvoiceTemplateById(stranded.id).companyId, a.id);
  });
}
