import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountHandle, deliverableNet, proposalDeliverables, proposalTotal } from './campaign-money';

test('a deliverable discount comes off its price, never below zero', () => {
  assert.equal(deliverableNet(2000, 10, 'percent'), 1800);
  assert.equal(deliverableNet(1000, 50, 'amount'), 950);
  assert.equal(deliverableNet(100, 500, 'amount'), 0);
  assert.equal(deliverableNet(100, undefined), 100);
  assert.equal(deliverableNet(undefined, 10), 0);
});

test('the proposal total leaves out cancelled and unpriced stand-ins, then takes the campaign discount', () => {
  const ds = [
    { status: 'Planned', price: 2000, discount: 10, discountType: 'percent' as const },
    { status: 'Planned', price: 1000 },
    { status: 'Cancelled', price: 900 },
    { status: 'Planned', price: 0, replacesName: 'Maram' },
  ];
  assert.equal(proposalDeliverables(ds).length, 2);
  assert.equal(proposalTotal(ds, 100), 2700);
  assert.equal(proposalTotal(ds, 99999), 0);
});

test('the account shown is the handle on the platform, then any handle, then an @name', () => {
  assert.equal(accountHandle({ name: 'Ali', influencerAccounts: [{ platform: 'TikTok', handle: 'ali.tt' }, { platform: 'Instagram', handle: '@ali.ig' }] }, 'Instagram'), '@ali.ig');
  assert.equal(accountHandle({ name: 'Ali', influencerHandle: 'ali', influencerPlatform: 'Instagram' }, 'Instagram'), '@ali');
  assert.equal(accountHandle({ name: 'Ali', influencerHandle: 'https://instagram.com/ali_x/' }, 'Instagram'), '@ali_x');
  assert.equal(accountHandle({ name: '@m31ath' }, 'Instagram'), '@m31ath');
  assert.equal(accountHandle({ name: 'Paco' }, 'Instagram'), '');
});
