import test from 'node:test';
import assert from 'node:assert/strict';
import { bookCount, bookOwnerOf, oncePerContact, sharesGroupBook } from './contact-book';

const companies = [
  { id: 'g', parentCompanyId: null, isUmbrella: true },
  { id: 'gig', parentCompanyId: 'g' },
  { id: 'sh', parentCompanyId: 'g' },
  { id: 'peak', parentCompanyId: 'g', keepsSeparate: true },
  { id: 'h', parentCompanyId: null },
  { id: 'h1', parentCompanyId: 'h' },
];

test('shared companies use the group book; separate and real-company groups keep their own', () => {
  assert.equal(bookOwnerOf(companies, 'gig'), 'g');
  assert.equal(bookOwnerOf(companies, 'sh'), 'g');
  assert.equal(bookOwnerOf(companies, 'g'), 'g');
  assert.equal(bookOwnerOf(companies, 'peak'), 'peak');
  assert.equal(bookOwnerOf(companies, 'h1'), 'h1');
});

test('the server names the book where the group itself is out of sight', () => {
  // A GIG-only person: the group is not in their list, its id comes with GIG.
  const seen = [{ id: 'gig', contactBookId: 'g' }, { id: 'peak', contactBookId: 'peak' }];
  assert.equal(bookOwnerOf(seen, 'gig'), 'g');
  assert.equal(bookOwnerOf(seen, 'g'), 'g', 'a contact kept by the group');
  assert.ok(sharesGroupBook(seen, 'g'));
  assert.ok(sharesGroupBook(seen, 'gig'));
  assert.ok(!sharesGroupBook(seen, 'peak'));
});

test('one book means no choice of company', () => {
  assert.equal(bookCount(companies, ['g', 'gig', 'sh']), 1);
  assert.equal(bookCount(companies, ['gig', 'peak']), 2);
});

test('each contact once, though every company of the book returns it', () => {
  assert.deepEqual(oncePerContact([{ id: 'a' }, { id: 'b' }, { id: 'a' }]).map((r) => r.id), ['a', 'b']);
});
