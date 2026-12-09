import assert from 'node:assert/strict';
import test from 'node:test';
import { issuingCompanies, writesLegalRecord } from './umbrella';

test('the group with no register is never where a legal record goes', () => {
  const companies = [{ id: 'g', isUmbrella: true }, { id: 'a', parentCompanyId: 'g' }, { id: 'b', parentCompanyId: 'g' }];
  assert.deepEqual(issuingCompanies(['g', 'a', 'b'], companies, 'sales.create'), ['a', 'b']);
  assert.deepEqual(issuingCompanies(['g', 'a'], companies, 'finance.view'), ['a']);
  assert.deepEqual(issuingCompanies(['g', 'a'], companies, 'tasks.create'), ['g', 'a'], 'head office work stays');
  assert.deepEqual(issuingCompanies(['g', 'a'], [{ id: 'g' }, { id: 'a' }], 'sales.create'), ['g', 'a'], 'a group with a register of its own');
  assert.equal(writesLegalRecord('vendor-bills.create'), true);
  assert.equal(writesLegalRecord('documents.create'), false);
  assert.equal(writesLegalRecord(''), false);
});

test('tasks and projects of a group with no register are one workplace', async () => {
  const { isOneWorkplace, isWorkRecord } = await import('./umbrella');
  const { sectionOf } = await import('./company-section');
  assert.equal(isWorkRecord('tasks.create'), true);
  assert.equal(isWorkRecord('projects.create'), true);
  assert.equal(isWorkRecord('sales.create'), false);
  assert.equal(isWorkRecord(''), false);
  assert.equal(isOneWorkplace(sectionOf('/tasks'), { isUmbrella: true }), true);
  assert.equal(isOneWorkplace(sectionOf('/projects'), { isUmbrella: true }), true);
  assert.equal(isOneWorkplace(sectionOf('/tasks'), { isUmbrella: false }), false, 'a group with a register keeps its choice');
  assert.equal(isOneWorkplace(sectionOf('/sales'), { isUmbrella: true }), false);
  assert.equal(isOneWorkplace(sectionOf('/tasks'), null), false);
});
