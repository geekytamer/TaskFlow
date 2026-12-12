import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transferCandidates } from './transfer-targets';

const companies = [
  { id: 'group', isUmbrella: true },
  { id: 'hammer', parentCompanyId: 'group' },
  { id: 'gate', parentCompanyId: 'group' },
  { id: 'nano', parentCompanyId: 'gate' },
  { id: 'peak', parentCompanyId: 'group' },
  { id: 'alone' },
  { id: 'practice', parentCompanyId: 'group', isTraining: true },
];

test('every other company of the group, never the group itself, an outside or a practice company', () => {
  assert.deepEqual(transferCandidates(companies, 'hammer'), ['gate', 'nano', 'peak']);
  assert.deepEqual(transferCandidates(companies, 'nano'), ['hammer', 'gate', 'peak']);
});

test('a company outside any group has nowhere to move people', () => {
  assert.deepEqual(transferCandidates(companies, 'alone'), []);
});

test('a loop in the tree ends', () => {
  assert.deepEqual(transferCandidates([{ id: 'a', parentCompanyId: 'b' }, { id: 'b', parentCompanyId: 'a' }], 'a').length <= 1, true);
});
