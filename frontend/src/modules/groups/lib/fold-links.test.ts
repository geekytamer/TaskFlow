import assert from 'node:assert/strict';
import test from 'node:test';
import { companiesToAdd, dismissKey, foldLinks, pickerOptions, visibleSuggestions } from './fold-links';

const row = (id: string, companyId: string, groupLinkId: string | null = null) => ({ id, companyId, groupLinkId });

test('linked rows of the tree fold into one entry, in order of first appearance', () => {
  const folded = foldLinks([row('1', 'a', 'L'), row('2', 'b'), row('3', 'b', 'L'), row('4', 'x', 'L')], ['a', 'b']);
  assert.equal(folded.length, 3);
  assert.equal(folded[0].lead.id, '1');
  assert.deepEqual(folded[0].companyIds, ['a', 'b']);
  assert.deepEqual(folded[0].copies.map((c) => c.id), ['3']);
  assert.equal(folded[1].lead.id, '2', 'an unlinked row stays alone');
  assert.equal(folded[2].lead.id, '4', 'a linked row outside the tree stays alone');
});

test('add to company: tree companies with no copy where the person may create', () => {
  const [folded] = foldLinks([row('1', 'a', 'L'), row('2', 'b', 'L')], ['a', 'b', 'c', 'd']);
  assert.deepEqual(companiesToAdd(folded, ['a', 'b', 'c', 'd'], (id) => id !== 'd'), ['c']);
});

test('picker: the quote company’s own records first, others folded with their company', () => {
  const rows = [row('1', 'a', 'L'), row('2', 'b', 'L'), row('3', 'b'), row('4', 'a')];
  const options = pickerOptions(rows, 'a', ['a', 'b']);
  assert.deepEqual(options.own.map((r) => r.id), ['1', '4']);
  assert.deepEqual(options.others.map((r) => r.id), ['3'], 'a record with a copy in the quote company is not offered twice');
});

test('dismissed suggestions stay hidden', () => {
  const s = [{ key: 'tax:1', records: [row('1', 'a'), row('2', 'b')] }, { key: 'name:x', records: [row('3', 'a'), row('4', 'b')] }];
  assert.equal(dismissKey(s[0]), dismissKey({ key: 'other', records: [row('2', 'b'), row('1', 'a')] }), 'the same records, any order');
  assert.deepEqual(visibleSuggestions(s, new Set([dismissKey(s[0])])).map((x) => x.key), ['name:x']);
});
