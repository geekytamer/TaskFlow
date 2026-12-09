import assert from 'node:assert/strict';
import test from 'node:test';
import { createStart, stillAllowed } from './create-choice';

test('one allowed company opens straight there; several ask; none offers nothing', () => {
  assert.equal(createStart(['gig']), 'gig');
  assert.equal(createStart(['gig', 'hammer']), '', 'no silent default among several');
  assert.equal(createStart([]), '');
});

test('a choice lasts only while it is still allowed', () => {
  assert.equal(stillAllowed(['gig', 'hammer'], 'hammer'), 'hammer');
  assert.equal(stillAllowed(['gig'], 'hammer'), '');
  assert.equal(stillAllowed(['gig'], ''), '');
});
