import assert from 'node:assert/strict';
import test from 'node:test';
import { canOpen, lockedCompany, scopeFromValue, scopeLabel, scopeValue } from './work-scope';

test('the company a person works in, when the super admin fixed it', () => {
  const reach = ['g', 'a', 'peak'];
  assert.equal(lockedCompany({ kind: 'group', groupId: 'g', role: 'Accountant' }, true, reach), undefined, 'the super admin chooses freely');
  assert.equal(lockedCompany(null, false, reach), undefined, 'no scope yet: as before');
  assert.equal(lockedCompany(undefined, false, reach), undefined);
  assert.equal(lockedCompany({ kind: 'group', groupId: 'g', role: 'Accountant' }, false, reach), 'g');
  assert.equal(lockedCompany({ kind: 'company', companyId: 'peak' }, false, reach), 'peak');
  assert.equal(lockedCompany({ kind: 'company', companyId: 'gone' }, false, reach), undefined, 'out of reach: not locked out of everything');
});

test('a locked person opens their company and the practice company only', () => {
  assert.equal(canOpen(undefined, { id: 'x' }), true);
  assert.equal(canOpen('g', { id: 'g' }), true);
  assert.equal(canOpen('g', { id: 'a' }), false);
  assert.equal(canOpen('g', { id: 'practice', isTraining: true }), true);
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
