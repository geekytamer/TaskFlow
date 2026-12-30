import test from 'node:test';
import assert from 'node:assert/strict';
import { paidBillMessage, receiptFileName, sendableReceipts } from './paid-bill';

test('only stored pictures and PDFs can go', () => {
  const a = (id: string, mimeType: string | undefined, hasContent: boolean) => ({ id, mimeType, hasContent }) as never;
  const rows = [a('jpg', 'image/jpeg', true), a('pdf', 'application/pdf', true), a('link', undefined, false), a('sheet', 'text/csv', true), a('gone', 'image/png', false)];
  assert.deepEqual(sendableReceipts(rows).map((r) => r.id), ['jpg', 'pdf']);
});

test('a receipt without an ending gets one, others keep their name', () => {
  assert.equal(receiptFileName('إيصال حور', 'image/jpeg'), 'إيصال حور.jpg');
  assert.equal(receiptFileName('نور.JPG', 'image/jpeg'), 'نور.JPG');
  assert.equal(receiptFileName('a/b', 'application/pdf'), 'a-b.pdf');
});

test('the message mentions a receipt only when one goes', () => {
  const base = { name: 'مرام', number: 'VI-1', amount: '80 OMR' };
  assert.match(paidBillMessage({ ...base, language: 'ar', receipts: 1 }), /مع إيصال الدفع/);
  assert.doesNotMatch(paidBillMessage({ ...base, language: 'ar', receipts: 0 }), /إيصال/);
  assert.doesNotMatch(paidBillMessage({ ...base, language: 'en', receipts: 0 }), /receipt/);
});
