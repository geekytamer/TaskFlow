import assert from 'node:assert/strict';
import test from 'node:test';
import { shipmentsInOrder } from './shipment-order';

test('merged shipments: latest ETA first, then ETD, then when added', () => {
  const rows = [
    { id: 'a', eta: '2026-12-01', etd: null, createdAt: '2026-11-01' },
    { id: 'b', eta: null, etd: '2026-12-20', createdAt: '2026-11-02' },
    { id: 'c', eta: null, etd: null, createdAt: '2026-12-10' },
    { id: 'd', eta: '2027-01-05', etd: '2026-12-01', createdAt: '2026-10-01' },
  ];
  assert.deepEqual(shipmentsInOrder(rows).map((r) => r.id), ['d', 'b', 'c', 'a']);
  assert.deepEqual(rows.map((r) => r.id), ['a', 'b', 'c', 'd'], 'input left as it was');
});
