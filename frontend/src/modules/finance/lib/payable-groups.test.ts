import assert from 'node:assert/strict';
import test from 'node:test';
import type { PendingPayable } from '@/services/financeService';
import { groupPayables } from './payable-groups';

const row = (over: Partial<PendingPayable> & { companyId?: string }) => ({
  companyId: 'peak', sourceType: 'campaign_deliverable' as const, sourceId: 'd', sourceLabel: 'Reel', sourceRoute: '/crm/campaigns?campaign=a',
  sourceContext: 'Ford Nizwa', vendorName: 'V', amount: 100, currency: 'OMR', description: '', stage: 'due' as const, ...over,
});

test('campaign work is one line per campaign, biggest first, with nothing lost', () => {
  const groups = groupPayables([
    row({ sourceId: '1', amount: 50 }), row({ sourceId: '2', amount: 70 }),
    row({ sourceId: '3', amount: 350, sourceRoute: '/crm/campaigns?campaign=b', sourceContext: 'Ford Ramadan' }),
  ]);
  assert.deepEqual(groups.map((g) => [g.title, g.rows.length, g.amount]), [['Ford Ramadan', 1, 350], ['Ford Nizwa', 2, 120]]);
});

test('two campaigns with one name stay apart, and so do two companies', () => {
  assert.equal(groupPayables([row({ sourceId: '1' }), row({ sourceId: '2', sourceRoute: '/crm/campaigns?campaign=b' })]).length, 2);
  assert.equal(groupPayables([row({ sourceId: '1' }), row({ sourceId: '2', companyId: 'gig' })]).length, 2);
});

test('a purchase order is its own line under its own number', () => {
  const [g] = groupPayables([row({ sourceType: 'purchase_order', sourceLabel: 'PO-0007', sourceContext: '2026-04-01', sourceRoute: '/purchases?q=PO-0007' })]);
  assert.equal(g.title, 'PO-0007');
});
