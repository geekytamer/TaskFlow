// papers.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { cellsOf, matchesPaper, paperState } from './papers';

const p = (id: string, extra: object = {}) => ({ id, companyId: 'a', fileName: `${id}.pdf`, paperType: 'commercial_register', createdAt: new Date('2026-01-01'), ...extra }) as any;

test('a cell holds one company\'s papers of one type, newest issue first', () => {
  const cells = cellsOf([p('old', { issuedOn: '2025-01-01' }), p('new', { issuedOn: '2026-05-01' }), p('b', { companyId: 'b' })]);
  assert.deepEqual(cells.get('a:commercial_register')!.map((x: any) => x.id), ['new', 'old']);
  assert.equal(cells.get('b:commercial_register')!.length, 1);
});
test('an old copy without an issue date never hides the valid paper', () => {
  const cells = cellsOf([p('archive', { expiresOn: '2024-12-31', createdAt: new Date('2026-11-30') }), p('valid', { issuedOn: '2026-01-01', expiresOn: '2026-12-31' })]);
  assert.deepEqual(cells.get('a:commercial_register')!.map((x: any) => x.id), ['valid', 'archive']);
  const undated = cellsOf([p('short', { expiresOn: '2027-01-31' }), p('long', { expiresOn: '2028-01-31' })]);
  assert.equal(undated.get('a:commercial_register')![0].id, 'long', 'same day: the one valid longer');
});
test('expiry state', () => {
  const now = new Date('2026-12-01T09:00:00');
  assert.equal(paperState(undefined, now), 'none');
  assert.equal(paperState('2026-11-30', now), 'expired');
  assert.equal(paperState('2026-12-01', now), 'soon', 'valid through its last day');
  assert.equal(paperState('2027-01-30', now), 'soon', '60 days');
  assert.equal(paperState('2027-01-31', now), 'ok');
});
test('search takes the type in either language with the company name, in any order', () => {
  assert.equal(matchesPaper(p('x'), 'البوابة الصناعية', 'سجل البوابة'), true);
  assert.equal(matchesPaper(p('x'), 'Smart Hammer', 'smart register'), true);
  assert.equal(matchesPaper(p('x'), 'Smart Hammer', 'smart tax'), false);
  assert.equal(matchesPaper(p('x', { paperNumber: '1234' }), 'Peak', '1234'), true);
});
