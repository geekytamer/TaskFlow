import assert from 'node:assert/strict';
import test from 'node:test';
import { pickCompany } from './one-company';

test('the last chosen company stays while it is in view and allowed; else the first allowed', () => {
  assert.equal(pickCompany(['a', 'b'], 'b'), 'b');
  assert.equal(pickCompany(['a', 'b'], 'filtered-out'), 'a');
  assert.equal(pickCompany(['a', 'b'], ''), 'a');
  assert.equal(pickCompany([], 'a'), '', 'none allowed');
});
