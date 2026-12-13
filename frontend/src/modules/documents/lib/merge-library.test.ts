import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeLibrary, ownSectionId } from './merge-library';

const item = (id: string, name: string, day: string, extra: object = {}) => ({ id, name, kind: 'attachment', entityType: 'company', entityId: 'x', hasContent: true, route: null, createdAt: new Date(day), ...extra }) as any;

const rights = { hasOwner: false, isOwner: false, canNameOwners: false, canAddSection: false };
const page = (p: object) => ({ truncated: false, folders: [], total: 0, uploaders: [], parties: [], clients: [], campaigns: [], sections: [], library: rights, ...p }) as any;
const section = (id: string, extra: object = {}) => ({ id, name: id, icon: 'folder', builtIn: true, isPrivate: false, restricted: false, canAdd: false, canConfigure: false, count: 1, records: 0, ...extra });

test('newest first across companies, each row keeping its company', () => {
  const merged = mergeLibrary([
    { companyId: 'a', page: page({ items: [item('1', 'old', '2026-01-01')], truncated: false, folders: ['Contracts'] }) },
    { companyId: 'b', page: page({ items: [item('2', 'new', '2026-02-01')], truncated: true, folders: ['Contracts', 'Bank'] }) },
  ], '');
  assert.deepEqual(merged.items.map((i) => [i.id, i.companyId]), [['2', 'b'], ['1', 'a']]);
  assert.deepEqual(merged.folders, ['Bank', 'Contracts']);
  assert.equal(merged.truncated, true, 'any company cut short');
});

test('with a search, a name match beats a newer text match', () => {
  const merged = mergeLibrary([
    { companyId: 'a', page: page({ items: [item('text', 'notes', '2026-03-01', { snippet: 'register' })], truncated: false, folders: [] }) },
    { companyId: 'b', page: page({ items: [item('name', 'Register.pdf', '2026-01-01')], truncated: false, folders: [] }) },
  ], 'register');
  assert.deepEqual(merged.items.map((i) => i.id), ['name', 'text']);
});

test('recently opened: the last one opened first, whichever company it is in', () => {
  const merged = mergeLibrary([
    { companyId: 'a', page: page({ items: [item('1', 'old', '2026-01-01', { openedAt: '2026-12-02' })] }) },
    { companyId: 'b', page: page({ items: [item('2', 'new', '2026-02-01', { openedAt: '2026-12-01' })] }) },
  ], '');
  assert.deepEqual(merged.items.map((i) => i.id), ['1', '2']);
});

test('built-in sections are one across companies, custom ones sit before Private', () => {
  const merged = mergeLibrary([
    { companyId: 'a', page: page({ items: [], sections: [section('design', { canConfigure: true }), section('own-a', { builtIn: false }), section('private')] }) },
    { companyId: 'b', page: page({ items: [], sections: [section('design', { count: 4, canAdd: true }), section('work'), section('private')], library: { ...rights, isOwner: true } }) },
  ], '');
  assert.deepEqual(merged.sections.map((s) => [s.id, s.count]), [['design', 5], ['work', 1], ['own-a', 1], ['private', 2]]);
  assert.deepEqual(merged.sections[0].configureIn, ['a'], 'changed only where the person may');
  assert.equal(merged.sections[0].canAdd, true);
  assert.equal(merged.library.isOwner, true);
});

test('two companies\' own sections of the same name are one, under the first one\'s id', () => {
  const own = (id: string, nameAr: string, extra: object = {}) => section(id, { builtIn: false, name: 'Quotations', nameAr, ...extra });
  const a = [section('contracts'), own('qa', 'عروض الأسعار', { count: 4, canConfigure: true }), section('private')];
  const b = [section('contracts'), own('qb', 'عروض  الاسعار', { count: 2, canConfigure: true, canAdd: true }), own('ob', 'معاملات رسمية'), section('private')];
  const merged = mergeLibrary([{ companyId: 'a', page: page({ items: [], sections: a }) }, { companyId: 'b', page: page({ items: [], sections: b }) }], '');
  const quotes = merged.sections.filter((s) => s.nameAr?.includes('عروض'));
  assert.equal(quotes.length, 1, 'shown once');
  assert.deepEqual([quotes[0].id, quotes[0].count, quotes[0].canAdd], ['qa', 6, true]);
  assert.deepEqual(quotes[0].configureIn, ['a'], 'its name and people are changed only where it is this very section');
  assert.equal(ownSectionId(b as any, quotes[0], 'qa'), 'qb', 'each company finds its own');
  assert.equal(ownSectionId(a as any, quotes[0], 'qa'), 'qa');
  assert.equal(ownSectionId(a as any, merged.sections.find((s) => s.id === 'ob'), 'ob'), undefined, 'a company without it');
});
