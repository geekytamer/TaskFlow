import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeAnswers, unanswered } from './tree-feeds';

const feed = (companyId: string) => ({ companyId }) as any;

test('a refusal is an answer; a failure keeps what was known, or stays unanswered', () => {
  const first = mergeAnswers({}, { a: { feed: feed('a') }, b: { refused: true }, c: { failed: true } });
  assert.deepEqual(first, { a: feed('a'), b: null });
  assert.deepEqual(unanswered(first, ['a', 'b', 'c']), ['c']);
  assert.deepEqual(mergeAnswers(first, { a: { failed: true }, b: { failed: true }, c: { feed: feed('c') } }), { a: feed('a'), b: null, c: feed('c') });
});

test('a fresh answer replaces an older one, also when access was taken away', () => {
  assert.deepEqual(mergeAnswers({ a: feed('a') }, { a: { refused: true } }), { a: null });
});

test('a company no longer in the tree is forgotten', () => {
  assert.deepEqual(mergeAnswers({ gone: feed('gone') }, { a: { feed: feed('a') } }), { a: feed('a') });
});
