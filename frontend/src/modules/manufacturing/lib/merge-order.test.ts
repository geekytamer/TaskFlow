import assert from 'node:assert/strict';
import test from 'node:test';
import { newestFirst, recipesByName } from './merge-order';

test('merged recipes are listed by name', () => {
  assert.deepEqual(recipesByName([{ name: 'Fries' }, { name: 'Burger' }, { name: 'Cake' }]).map((r) => r.name), ['Burger', 'Cake', 'Fries']);
});

test('merged work orders and returns: newest first, dates or strings, missing dates last', () => {
  const rows = [
    { id: 'a', createdAt: '2026-11-01T10:00:00Z' },
    { id: 'b', createdAt: new Date('2026-12-01T10:00:00Z') },
    { id: 'c', createdAt: null },
    { id: 'd', createdAt: '2026-11-15T10:00:00Z' },
  ];
  assert.deepEqual(newestFirst(rows).map((r) => r.id), ['b', 'd', 'a', 'c']);
});
