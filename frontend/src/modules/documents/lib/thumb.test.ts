import assert from 'node:assert/strict';
import test from 'node:test';
import { isPicture, thumbSize } from './thumb';

test('a small picture keeps its shape and is never enlarged', () => {
  assert.deepEqual(thumbSize(4000, 2000), [480, 240]);
  assert.deepEqual(thumbSize(100, 300), [100, 300]);
  assert.deepEqual(thumbSize(9000, 3), [480, 1]);
});
test('only pictures a browser can draw safely', () => {
  assert.equal(isPicture('image/png'), true);
  assert.equal(isPicture('image/svg+xml'), false);
  assert.equal(isPicture('image/vnd.adobe.photoshop'), false);
  assert.equal(isPicture(undefined), false);
});
