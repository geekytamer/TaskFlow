import assert from 'node:assert/strict';
import test from 'node:test';
import { firstCompany, sectionOf } from './company-section';

test('pages of one area share a section', () => {
  assert.equal(sectionOf('/finance'), 'finance');
  assert.equal(sectionOf('/hr/payroll'), 'hr');
  assert.equal(sectionOf('/hr/employees'), 'hr');
  assert.equal(sectionOf('/projects/p1'), 'work');
  assert.equal(sectionOf('/tasks'), 'work');
  assert.equal(sectionOf('/suppliers'), 'contacts');
  assert.equal(sectionOf('/contacts/c1'), 'contacts');
  assert.equal(sectionOf('/'), 'home');
});

test('the stored company, else a group, else the first', () => {
  const list = [{ id: 'solo' }, { id: 'a', parentCompanyId: 'g' }, { id: 'g' }];
  assert.equal(firstCompany(list, 'a', ['g'])?.id, 'a', 'the last choice wins');
  assert.equal(firstCompany(list, null, ['g'])?.id, 'g');
  assert.equal(firstCompany(list, 'gone', ['g'])?.id, 'g');
  assert.equal(firstCompany(list, null, ['a'])?.id, 'solo', 'a group they are not in is not opened for them');
  assert.equal(firstCompany([{ id: 'solo' }], null, [])?.id, 'solo');
  assert.equal(firstCompany([], null, []), null);
});
