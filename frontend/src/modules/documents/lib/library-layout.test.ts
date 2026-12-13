import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultLayout, layoutsFor, readLayout, saveLayout } from './library-layout';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
};

test('every section can be shown as a list or as pictures; papers also as cards', () => {
  for (const s of [undefined, 'invoices', 'contracts', 'work', 'design', 'private', 'custom-1']) {
    assert.deepEqual(layoutsFor(s), ['list', 'pictures']);
  }
  assert.deepEqual(layoutsFor('papers'), ['cards', 'list', 'pictures']);
});

test('before a choice: designs as pictures, papers as cards, others as a list', () => {
  assert.equal(defaultLayout('design'), 'pictures');
  assert.equal(defaultLayout('papers'), 'cards');
  assert.equal(defaultLayout('invoices'), 'list');
  assert.equal(defaultLayout(undefined), 'list');
});

test('each section remembers its own choice', () => {
  const store = memory();
  saveLayout('invoices', 'pictures', store);
  assert.equal(readLayout('invoices', store), 'pictures');
  assert.equal(readLayout('contracts', store), 'list');
  assert.equal(readLayout(undefined, store), 'list');
});

test('a choice the section does not offer falls back to its usual view', () => {
  const store = memory();
  saveLayout('invoices', 'cards', store);
  assert.equal(readLayout('invoices', store), 'list');
  assert.equal(readLayout('design', undefined), 'pictures');
  const broken = { getItem: () => { throw new Error('blocked'); } };
  assert.equal(readLayout('papers', broken), 'cards');
});
