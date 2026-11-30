import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeLibrary } from './merge-library';

const item = (id: string, name: string, day: string, extra: object = {}) => ({ id, name, kind: 'attachment', entityType: 'company', entityId: 'x', hasContent: true, route: null, createdAt: new Date(day), ...extra }) as any;

test('newest first across companies, each row keeping its company', () => {
  const merged = mergeLibrary([
    { companyId: 'a', page: { items: [item('1', 'old', '2026-01-01')], truncated: false, folders: ['Contracts'] } },
    { companyId: 'b', page: { items: [item('2', 'new', '2026-02-01')], truncated: true, folders: ['Contracts', 'Bank'] } },
  ], '');
  assert.deepEqual(merged.items.map((i) => [i.id, i.companyId]), [['2', 'b'], ['1', 'a']]);
  assert.deepEqual(merged.folders, ['Bank', 'Contracts']);
  assert.equal(merged.truncated, true, 'any company cut short');
});

test('with a search, a name match beats a newer text match', () => {
  const merged = mergeLibrary([
    { companyId: 'a', page: { items: [item('text', 'notes', '2026-03-01', { snippet: 'register' })], truncated: false, folders: [] } },
    { companyId: 'b', page: { items: [item('name', 'Register.pdf', '2026-01-01')], truncated: false, folders: [] } },
  ], 'register');
  assert.deepEqual(merged.items.map((i) => i.id), ['name', 'text']);
});
