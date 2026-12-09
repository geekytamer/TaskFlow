import assert from 'node:assert/strict';
import test from 'node:test';
import { issuerChoices, templateLabel, usableTemplates, pickTemplate } from './template-library';

const row = (id: string, issuer: string | null, extra: Partial<{ canUse: boolean; isDefault: boolean; name: string; companyId: string }> = {}) => ({
  id, name: extra.name ?? id, companyId: extra.companyId ?? issuer ?? 'group', issuingCompanyId: issuer,
  issuingCompanyName: issuer ? issuer.toUpperCase() : null, canUse: extra.canUse ?? true, canEdit: true, isDefault: extra.isDefault ?? false,
});

test('only templates the person may use, with an issuing company, are offered to create from', () => {
  const rows = [row('a', 'gig'), row('b', 'hammer', { canUse: false }), row('c', null, { canUse: false }), row('d', null)];
  // A legal kind without an issuer is never offered; a work kind of the group is.
  assert.deepEqual(usableTemplates(rows, 'quote').map((t) => t.id), ['a']);
  assert.deepEqual(usableTemplates(rows, 'memo').map((t) => t.id), ['a', 'd']);
});

test('a template is named with its issuing company, or the group', () => {
  assert.equal(templateLabel(row('x', 'gig', { name: 'Quote' }), 'en'), 'Quote — GIG');
  assert.equal(templateLabel(row('x', null, { name: 'Memo' }), 'ar'), 'Memo — المجموعة');
  assert.equal(templateLabel(row('x', null, { name: 'Memo' }), 'en'), 'Memo — Group');
});

test('the chosen template stays while offered; else the open company default, else the first', () => {
  const rows = [row('a', 'gig'), row('b', 'hammer', { isDefault: true }), row('c', 'gig', { isDefault: true })];
  assert.equal(pickTemplate(rows, 'a', 'gig')?.id, 'a');
  assert.equal(pickTemplate(rows, 'gone', 'gig')?.id, 'c');
  assert.equal(pickTemplate(rows, '', 'group')?.id, 'b');
  assert.equal(pickTemplate([], '', 'gig'), undefined);
});

test('a new template may be issued by companies the person edits; the group only for work kinds', () => {
  const companies = [
    { id: 'group', name: 'Group', isGroup: true, canEdit: true },
    { id: 'gig', name: 'GIG', isGroup: false, canEdit: true },
    { id: 'hammer', name: 'Hammer', isGroup: false, canEdit: false },
  ];
  assert.deepEqual(issuerChoices(companies, 'quote').map((c) => c.id), ['gig']);
  assert.deepEqual(issuerChoices(companies, 'letter').map((c) => c.id), ['gig', 'group']);
});
