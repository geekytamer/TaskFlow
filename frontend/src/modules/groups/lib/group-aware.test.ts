import assert from 'node:assert/strict';
import test from 'node:test';
import { closedSections, framePerCompany, sectionCompanies } from './group-aware';

test('pages that merge a whole group, settings and single records are not framed', () => {
  for (const path of ['/', '/tasks', '/projects', '/contacts', '/clients', '/suppliers', '/sales', '/purchases', '/purchases/requisitions', '/finance', '/approvals', '/crm/commissions', '/hr/leave',
    '/hr/me', '/hr/employees', '/hr/attendance', '/hr/payroll', '/inventory/counts', '/warehouse', '/diagram', '/purchases/rfq', '/purchases/matching', '/shipments', '/manufacturing', '/crm/pipeline', '/crm/opportunities', '/crm/performance', '/crm/followups', '/crm/campaigns', '/crm/vendor-requests']) {
    assert.equal(framePerCompany(path), false, path);
  }
  for (const path of ['/settings/people', '/admin', '/academy', '/projects/abc', '/contacts/abc', '/inventory/warehouses/w1',
    '/flexi/accounts/c1', '/inbox', '/whatsapp']) {
    assert.equal(framePerCompany(path), false, path);
  }
});

test('every other page is shown once per company of the group', () => {
  for (const path of ['/flexi/applications', '/influencers']) {
    assert.equal(framePerCompany(path), true, path);
  }
  // Inventory renders its own sections under one group catalogue.
  assert.equal(framePerCompany('/inventory'), false);
});

test('the group with no register of its own gets no section on pages of legal records', () => {
  const companies = [{ id: 'g', isUmbrella: true }, { id: 'a' }, { id: 'b' }];
  for (const path of ['/inventory', '/hr/employees', '/crm/pipeline', '/hr/payroll']) {
    assert.deepEqual(sectionCompanies(['g', 'a', 'b'], companies, path), ['a', 'b'], path);
  }
  // Work that is not a legal record (the calendar, documents...) stays for the group too.
  assert.deepEqual(sectionCompanies(['g', 'a'], companies, '/calendar'), ['g', 'a']);
  // A group that keeps its own register keeps its section.
  assert.deepEqual(sectionCompanies(['g', 'a'], [{ id: 'g' }, { id: 'a' }], '/inventory'), ['g', 'a']);
});

test('a section the person cannot open is named, not shown empty', () => {
  const open = { ready: true, member: true, moduleOn: () => true };
  const access: Record<string, { ready: boolean; member: boolean; moduleOn: (m: string) => boolean }> = {
    a: open,
    refused: { ready: false, member: false, moduleOn: () => true },
    // A super admin is answered there without being a member; its pages refuse them.
    outsider: { ready: true, member: false, moduleOn: () => true },
    off: { ready: true, member: true, moduleOn: (m) => m !== 'hr' },
  };
  const answered = (id: string) => id in access;
  const of = (id: string) => access[id];
  assert.deepEqual(closedSections(['a', 'refused', 'outsider', 'off', 'waiting'], '/hr/employees', answered, of), [
    { companyId: 'refused', reason: 'forbidden' },
    { companyId: 'outsider', reason: 'forbidden' },
    { companyId: 'off', reason: 'off' },
  ]);
  // Not answered yet: kept until it is. A page of no module: only a refusal closes it.
  assert.deepEqual(closedSections(['waiting'], '/hr/employees', answered, of), []);
  assert.deepEqual(closedSections(['refused', 'off'], '/calendar', answered, of), [{ companyId: 'refused', reason: 'forbidden' }]);
});
