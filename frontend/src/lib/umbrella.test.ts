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
