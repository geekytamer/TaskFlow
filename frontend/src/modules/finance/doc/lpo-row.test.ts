import assert from 'node:assert/strict';
import test from 'node:test';
import { withLpoRow } from './lpo-row';
import type { Block } from './types';

const body = [
  { id: 'row', type: 'container', layout: 'row', children: [
    { id: 'bill', type: 'details', fields: [{ label: '', value: '{{client.name}}' }] },
    { id: 'dates', type: 'details', fields: [
      { label: 'Issue date', value: '{{invoice.issueDate}}' }, { label: 'Due date', value: '{{invoice.dueDate}}' }, { label: 'Currency', value: '{{invoice.currency}}' },
    ] },
  ] },
  { id: 'items', type: 'lineItems' },
] as unknown as Block[];

test('the LPO number prints once, under the due date', () => {
  const out = withLpoRow(body, '710', 'LPO No.') as any;
  assert.deepEqual(out[0].children[1].fields.map((f: any) => f.label), ['Issue date', 'Due date', 'LPO No.', 'Currency']);
  assert.equal(JSON.stringify(out).split('invoice.poNumber').length, 2);
  assert.equal((body as any)[0].children[1].fields.length, 3);
});

test('without a number, or where the design places it, nothing is added', () => {
  assert.equal(withLpoRow(body, undefined, 'LPO No.'), body);
  const own = [{ id: 'a', type: 'text', content: 'PO {{ invoice.poNumber }}' }] as unknown as Block[];
  assert.equal(withLpoRow(own, '710', 'LPO No.'), own);
});

test('a design without dates still prints it, above the items', () => {
  const out = withLpoRow([{ id: 'h', type: 'heading', level: 1, content: 'INVOICE' }, { id: 'items', type: 'lineItems' }] as unknown as Block[], '710', 'LPO No.');
  assert.deepEqual(out.map((b) => b.id), ['h', 'lpo-row', 'items']);
});
