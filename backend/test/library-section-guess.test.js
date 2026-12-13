const test = require('node:test');
const assert = require('node:assert/strict');
const { guessSection } = require('../dist/documents/section-guess');

/** Suggesting a library section for a file (spec 2026-12-13). */

const SECTIONS = [
  { id: 'design', name: 'Design', nameAr: 'التصميم' },
  { id: 'invoices', name: 'Invoices', nameAr: 'الفواتير' },
  { id: 'contracts', name: 'Contracts', nameAr: 'العقود' },
  { id: 'papers', name: 'Company papers', nameAr: 'أوراق الشركة' },
  { id: 'work', name: 'Work files', nameAr: 'ملفات العمل' },
  { id: 'private', name: 'Private', nameAr: 'خاص', isPrivate: true },
  { id: 'hr-files', name: 'Staff files', nameAr: 'ملفات الموظفين' },
  { id: 'board', name: 'Board minutes', nameAr: 'محاضر الإدارة', isPrivate: true },
];
const g = (file) => guessSection(file, SECTIONS)?.sectionId ?? null;

test('the name says it: Arabic and English, with the article or a joined letter', () => {
  assert.equal(g({ fileName: 'فاتورة-1024.pdf' }), 'invoices');
  assert.equal(g({ fileName: 'Tax_Invoice_March.pdf' }), 'invoices');
  assert.equal(g({ fileName: 'العقد مع الفندق.docx' }), 'contracts');
  assert.equal(g({ fileName: 'والاتفاقية الموقعة.pdf' }), 'contracts');
  assert.equal(g({ fileName: 'Service Agreement 2026.pdf' }), 'contracts');
  assert.equal(g({ fileName: 'السجل التجاري.pdf' }), 'papers');
  assert.equal(g({ fileName: 'CR certificate.pdf' }), 'papers');
});

test('a folder name counts like the file name', () => {
  assert.equal(g({ fileName: 'scan001.pdf', folder: 'عقود 2025' }), 'contracts');
  assert.equal(g({ fileName: 'IMG_2231.pdf', folder: 'Invoices/March' }), 'invoices');
});

test('the words inside need to say it twice; once is not enough', () => {
  assert.equal(g({ fileName: 'scan.pdf', text: 'فاتورة ضريبية\nTax Invoice No. 1024' }), 'invoices');
  assert.equal(g({ fileName: 'letter.pdf', text: 'نرجو إرسال الفاتورة' }), null);
  assert.equal(g({ fileName: 'scan.pdf', text: 'عقد عمل بين الطرفين ... وتعتبر هذه الاتفاقية' }), 'contracts');
});

test('words are matched whole, not inside other words', () => {
  assert.equal(g({ fileName: 'billboard-photo.pdf' }), null, '"bill" inside billboard');
  assert.equal(g({ fileName: 'Nanda report.pdf' }), null, '"nda" inside Nanda');
});

test('design files and plain pictures go to design; a picture with text that says nothing stays', () => {
  assert.equal(g({ fileName: 'brand.ai' }), 'design');
  assert.equal(g({ fileName: 'Poster final.psd' }), 'design');
  assert.equal(g({ fileName: 'IMG_0001.jpg' }), 'design');
  assert.equal(g({ fileName: 'IMG_0002.jpg', text: 'بطاقة شخصية' }), null, 'a photo of some card is not a design');
  assert.equal(g({ fileName: 'receipt.jpg', text: 'Receipt' }), 'invoices', 'a photo of a receipt');
});

test('a section the company made is found by its name; private sections never', () => {
  assert.equal(g({ fileName: 'ملفات الموظفين - أحمد.pdf' }), 'hr-files');
  assert.equal(g({ fileName: 'Staff files 2026.zip' }), 'hr-files');
  assert.equal(g({ fileName: 'محاضر الإدارة يناير.pdf' }), null, 'private section');
  assert.equal(g({ fileName: 'notes.txt' }), null);
});

test('the strongest section wins, and it says why', () => {
  const both = guessSection({ fileName: 'contract.pdf', text: 'invoice' }, SECTIONS);
  assert.equal(both.sectionId, 'contracts');
  assert.match(both.because, /contract/);
  assert.equal(guessSection({ fileName: 'contract.pdf' }, SECTIONS.filter((s) => s.id !== 'contracts')), null, 'a section the person cannot use is not suggested');
});
