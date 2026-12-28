import assert from 'node:assert/strict';
import { test } from 'node:test';
import { noteFor } from './note-language';

const both = 'شيك رقم 430413\nCheque no. 430413';

test('a note in both languages shows the line of the reader', () => {
  assert.equal(noteFor(both, 'ar'), 'شيك رقم 430413');
  assert.equal(noteFor(both, 'en'), 'Cheque no. 430413');
  assert.equal(noteFor('Paid by hand\nدُفعت باليد', 'ar'), 'دُفعت باليد');
});

test('any other note is left as written', () => {
  for (const own of ['شيك رقم 5', 'Cheque 5', 'First line\nSecond line', 'سطر\nسطر ثاني', 'سطر\nline\nline', '']) {
    assert.equal(noteFor(own, 'en'), own);
    assert.equal(noteFor(own, 'ar'), own);
  }
  assert.equal(noteFor(undefined, 'ar'), '');
  assert.equal(noteFor(null, 'en'), '');
});
