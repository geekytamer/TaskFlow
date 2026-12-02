import assert from 'node:assert/strict';
import test from 'node:test';
import { canOpen, lockOf, lockedCompany, scopeFromValue, scopeLabel, scopeValue } from './work-scope';

test('the company a person works in, when the super admin fixed it', () => {
  const reach = ['g', 'a', 'peak'];
  assert.equal(lockedCompany({ kind: 'group', groupId: 'g', role: 'Accountant' }, true, reach), undefined, 'the super admin chooses freely');
  assert.equal(lockedCompany(null, false, reach), undefined, 'no scope yet: as before');
  assert.equal(lockedCompany(undefined, false, reach), undefined);
  assert.equal(lockedCompany({ kind: 'group', groupId: 'g', role: 'Accountant' }, false, reach), 'g');
  assert.equal(lockedCompany({ kind: 'company', companyId: 'peak' }, false, reach), 'peak');
  assert.equal(lockedCompany({ kind: 'company', companyId: 'gone' }, false, reach), undefined, 'out of reach: not locked out of everything');
});

test('a whole-group person keeps their companies outside the group; one company closes the rest', () => {
  const companies = [{ id: 'g' }, { id: 'a', parentCompanyId: 'g' }, { id: 'b', parentCompanyId: 'g' }, { id: 'peak' }, { id: 'practice', isTraining: true }];
  assert.equal(canOpen(undefined, { id: 'x' }), true);
  const group = lockOf({ kind: 'group', groupId: 'g', role: 'Accountant' }, false, companies);
  assert.equal(group?.companyId, 'g');
  assert.deepEqual(companies.filter((c) => canOpen(group, c)).map((c) => c.id), ['g', 'peak', 'practice']);
  const one = lockOf({ kind: 'company', companyId: 'peak' }, false, companies);
  assert.deepEqual(companies.filter((c) => canOpen(one, c)).map((c) => c.id), ['peak', 'practice']);
  assert.equal(lockOf({ kind: 'company', companyId: 'peak' }, true, companies), undefined, 'the super admin');
});

test('a scope reads as a short label', () => {
  const name = (id: string) => ({ g: 'Al-Yarubi Group', peak: 'Peak' }[id] ?? id);
  const tr = (en: string) => en;
  assert.equal(scopeLabel({ kind: 'group', groupId: 'g', role: 'Accountant' }, name, tr), 'Whole group · Accountant');
  assert.equal(scopeLabel({ kind: 'company', companyId: 'peak' }, name, tr), 'Peak only');
  assert.equal(scopeLabel(null, name, tr), 'Not set yet');
});

test('a scope goes through a select and back', () => {
  for (const scope of [null, { kind: 'group', groupId: 'g', role: 'Accountant' }, { kind: 'company', companyId: 'peak' }] as const) {
    assert.deepEqual(scopeFromValue(scopeValue(scope), 'g'), scope);
  }
});
