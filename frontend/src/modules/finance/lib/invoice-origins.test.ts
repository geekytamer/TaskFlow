import assert from 'node:assert/strict';
import test from 'node:test';
import { invoiceOrigins } from './invoice-origins';

test('a campaign invoice names its campaign once, however many lines it has', () => {
  const labels = Array.from({ length: 22 }, () => 'Campaign: Changan Ramadan 26');
  assert.deepEqual(invoiceOrigins(labels), { shown: ['Campaign: Changan Ramadan 26'], hidden: [] });
});

test('different sources show the first two, the rest is counted', () => {
  const r = invoiceOrigins(['Task A', 'Task B', 'Task A', 'Task C', 'Task D']);
  assert.deepEqual(r.shown, ['Task A', 'Task B']);
  assert.deepEqual(r.hidden, ['Task C', 'Task D']);
});

test('empty labels and case differences do not make a source twice', () => {
  assert.deepEqual(invoiceOrigins(['  ', 'Web design', 'web design ', '']).shown, ['Web design']);
});
