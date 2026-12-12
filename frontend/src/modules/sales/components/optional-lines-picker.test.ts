import assert from 'node:assert/strict';
import test from 'node:test';
import { takenPayload } from './optional-lines-picker';

const line = (optional?: boolean) => ({ description: 'x', quantity: 1, unitPrice: 5, lineTotal: 5, ...(optional ? { optional } : {}) });
const quote = (...items: unknown[]) => ({ items }) as never;

test('a price list needs a chosen product with a quantity above zero', () => {
  const q = quote(line(true), line(true));
  assert.equal(takenPayload(q, {}), undefined);
  assert.equal(takenPayload(q, { 1: '' }), undefined);
  assert.deepEqual(takenPayload(q, { 1: '500' }), { includeOptional: [1], quantities: { 1: 500 } });
});

test('optional extras of a normal quote go without quantities, and none may be taken', () => {
  const q = quote(line(), line(true));
  assert.deepEqual(takenPayload(q, {}), { includeOptional: [] });
  assert.deepEqual(takenPayload(q, { 1: '1' }), { includeOptional: [1] });
});
