import assert from 'node:assert/strict';
import test from 'node:test';
import { groupChoices, joinableCompanies, isGroupCompany, requestCompanyIds, scopeCompanyIds, subtree, sharedSubtree, treeOrder } from './company-tree';

const companies = [
  { id: 'g' },
  { id: 'a', parentCompanyId: 'g' },
  { id: 'b', parentCompanyId: 'g' },
  { id: 'a1', parentCompanyId: 'a' },
  { id: 'solo' },
];

test('subtree is the company first, then everything below it', () => {
  assert.deepEqual(subtree(companies, 'g'), ['g', 'a', 'b', 'a1']);
  assert.deepEqual(subtree(companies, 'solo'), ['solo']);
});

test('a company with children among mine is a group', () => {
  assert.equal(isGroupCompany(companies, 'g'), true);
  assert.equal(isGroupCompany(companies, 'a1'), false);
  assert.equal(isGroupCompany(companies, 'missing'), false);
});

test('scope: self is the company alone; tree is the filter, or the whole tree', () => {
  assert.deepEqual(scopeCompanyIds(companies, 'g', 'self', []), ['g']);
  assert.deepEqual(scopeCompanyIds(companies, 'g', 'tree', []), ['g', 'a', 'b', 'a1']);
  assert.deepEqual(scopeCompanyIds(companies, 'g', 'tree', ['b', 'a']), ['a', 'b'], 'tree order, not click order');
});

test('a remembered filter naming a company I can no longer see is dropped quietly', () => {
  assert.deepEqual(scopeCompanyIds(companies, 'g', 'tree', ['gone', 'b']), ['b']);
  assert.deepEqual(scopeCompanyIds(companies, 'g', 'tree', ['gone']), ['g', 'a', 'b', 'a1'], 'nothing left: the whole tree');
});

test('a company without children ignores a tree scope', () => {
  assert.deepEqual(scopeCompanyIds(companies, 'solo', 'tree', ['a']), ['solo']);
});

test('treeOrder puts each group above its companies, indented; a parent I cannot see makes a top', () => {
  const list = [
    { id: 'b', name: 'Beta', parentCompanyId: 'g' },
    { id: 'z', name: 'Zed' },
    { id: 'g', name: 'Group' },
    { id: 'a', name: 'Alpha', parentCompanyId: 'g' },
    { id: 'o', name: 'Orphan', parentCompanyId: 'hidden' },
  ];
  assert.deepEqual(
    treeOrder(list).map(({ company, depth }) => `${depth}:${company.id}`),
    ['0:g', '1:a', '1:b', '0:o', '0:z'],
  );
});

test('the whole group is asked for without a list, so the server can name what I cannot see', () => {
  assert.deepEqual(requestCompanyIds(companies, 'g', 'tree', []), []);
  assert.deepEqual(requestCompanyIds(companies, 'g', 'tree', ['gone']), [], 'a stale filter is the whole group');
  assert.deepEqual(requestCompanyIds(companies, 'g', 'tree', ['b']), ['b']);
  assert.deepEqual(requestCompanyIds(companies, 'g', 'self', ['b']), ['g']);
});

test('a company that keeps its own work stays out of the group pages, except where asked', () => {
  const companies = [
    { id: 'g' },
    { id: 'a', parentCompanyId: 'g' },
    { id: 'peak', parentCompanyId: 'g', keepsSeparate: true },
    { id: 'peak1', parentCompanyId: 'peak' },
  ];
  assert.deepEqual(sharedSubtree(companies, 'g'), ['g', 'a']);
  assert.deepEqual(sharedSubtree(companies, 'peak'), ['peak', 'peak1'], 'opened on its own it is whole');
  assert.deepEqual(scopeCompanyIds(companies, 'g', 'tree', []), ['g', 'a']);
  assert.deepEqual(scopeCompanyIds(companies, 'g', 'tree', [], true), ['g', 'a', 'peak', 'peak1']);
  assert.deepEqual(requestCompanyIds(companies, 'g', 'tree', ['peak']), []);
});

test('a company can join a group at the top, never one under itself; a group stays at the top', () => {
  const list = [
    { id: 'g', isUmbrella: true },
    { id: 'a', parentCompanyId: 'g' },
    { id: 'h' },
    { id: 'h1', parentCompanyId: 'h' },
    { id: 'solo' },
    { id: 'practice', isTraining: true },
    { id: 'u', isUmbrella: true },
  ];
  assert.deepEqual(groupChoices(list, 'solo'), ['g', 'h', 'u']);
  assert.deepEqual(groupChoices(list, 'a'), ['g', 'h', 'u']);
  // A group can't sit under itself, and a practice company never joins one.
  assert.deepEqual(groupChoices(list, 'h'), []);
  assert.deepEqual(groupChoices(list, 'u'), []);
  assert.deepEqual(groupChoices(list, 'practice'), []);
  // Under a company inside a group: that parent stays offered.
  assert.deepEqual(groupChoices([...list, { id: 'deep', parentCompanyId: 'a' }], 'deep'), ['a', 'g', 'h', 'u']);
});

test('companies that can join a group: on their own at the top, not a group, not practice', () => {
  const list = [
    { id: 'g', isUmbrella: true },
    { id: 'a', parentCompanyId: 'g' },
    { id: 'h' },
    { id: 'h1', parentCompanyId: 'h' },
    { id: 'solo' },
    { id: 'practice', isTraining: true },
    { id: 'u', isUmbrella: true },
    { id: 'solo2' },
  ];
  assert.deepEqual(joinableCompanies(list, 'g'), ['solo', 'solo2']);
  assert.deepEqual(joinableCompanies(list, 'h'), ['solo', 'solo2']);
});
