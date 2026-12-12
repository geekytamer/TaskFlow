import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { blocksToBody, withWrittenBody, wordingStyle, writableRange } from '@/modules/documents/written-body';
import { copyTemplateInput } from '../template-copy';
import type { InvoiceTemplate, TemplateDocumentType } from '../types';
import { columnKeys, findBlock, isSheetDoc, openDoc, patchStyle, pieceKinds, starterDoc } from './edit-doc';
import { chooseLook, DOC_LOOKS } from './looks';
import { sampleDocument } from './sample-document';
import { sheetStarters } from './sheet-starters';
import { templateToDoc } from './template-to-doc';
import { sheetTokenGroups, templateFields, tokenName } from './tokens';
import type { DocLanguage, InvoiceDoc } from './types';
import { validateInvoiceDoc } from './validation';
import { inLanguage } from './words';

const server = createRequire(import.meta.url)('../../../../../backend/src/invoice-doc.ts') as { validateInvoiceDoc: (doc: unknown) => string[] };
const WRITTEN: TemplateDocumentType[] = ['letter', 'memo', 'certificate', 'statement', 'custom'];
const LANGUAGES: DocLanguage[] = ['ar', 'en'];

async function print(doc: InvoiceDoc, docType: TemplateDocumentType, language: DocLanguage, template: object = {}, fields?: Record<string, string>) {
  (globalThis as { React?: typeof React }).React = React;
  const { DocRenderer } = await import('./doc-renderer');
  const sample = sampleDocument(docType, language, 'OMR');
  return renderToStaticMarkup(React.createElement(DocRenderer, {
    doc, publicUrl: 'https://x/y', invoice: sample.invoice, client: sample.client,
    company: { id: 'co', name: language === 'ar' ? 'شركتنا' : 'Seller LLC' } as never,
    fields: { ...Object.fromEntries(templateFields(doc).map((f) => [f, tokenName(f, docType, language, doc.fieldLabels)])), ...sample.fields, ...fields },
    template: { docType, ...template } as never,
  })).split('doc-print-flow relative')[1].replace(/<\/?style[\s\S]*$/, '');
}
const words = (html: string) => html.replace(/^[^>]*>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('every ready sheet is complete and reads in one language', async () => {
  for (const docType of WRITTEN) {
    assert.ok(sheetStarters(docType).length, docType);
    for (const { key } of sheetStarters(docType)) for (const language of LANGUAGES) {
      const doc = starterDoc(docType, { primaryColor: '#114455' }, language, key);
      assert.deepEqual([...validateInvoiceDoc(doc), ...server.validateInvoiceDoc(doc)], [], key);
      assert.ok(isSheetDoc(doc));
      assert.equal(doc.direction, language === 'ar' ? 'rtl' : 'ltr');
      const read = words(await print(doc, docType, language)).replace('client@example.com', '');
      assert.ok(!read.includes('{{'), key);
      // Nothing of the other language is left on the sheet.
      assert.ok(!(language === 'ar' ? /[A-Za-z]{2,}/ : /[؀-ۿ]/).test(read), `${key} ${language}: ${read}`);
    }
  }
});

test('the language of a ready sheet can be changed and every look keeps its words', async () => {
  for (const docType of WRITTEN) for (const { key } of sheetStarters(docType)) {
    const ar = starterDoc(docType, {}, 'ar', key);
    const en = starterDoc(docType, {}, 'en', key);
    const { fieldLabels: _a, ...turned } = { ...ar, direction: 'ltr' as const };
    const { fieldLabels: _b, ...made } = en;
    assert.deepEqual(turned, made, key);
    const before = words(await print(ar, docType, 'ar'));
    for (const { look } of DOC_LOOKS) assert.equal(words(await print(chooseLook(ar, look), docType, 'ar')), before, `${key} ${look}`);
  }
});

test('opening an older design of these kinds changes nothing on paper', async () => {
  for (const docType of [...WRITTEN, 'bill'] as TemplateDocumentType[]) {
    const template = { docType, primaryColor: '#114455', accentColor: '#cc8800', logoUrl: 'data:image/png;base64,AA' };
    for (const language of LANGUAGES) {
      const direction = language === 'ar' ? 'rtl' as const : 'ltr' as const;
      assert.equal(await print({ ...openDoc(template as never), direction }, docType, language, template), await print({ ...templateToDoc(template as never), direction }, docType, language, template), docType);
    }
  }
});

test('a document is written under the title, in the size of the template', async () => {
  const doc = inLanguage(patchStyle(starterDoc('letter', {}, 'ar'), 'w-body', { fontSize: 18 }), 'ar');
  const range = writableRange(doc.body)!;
  const body = blocksToBody(doc.body.slice(range.start, range.end), 'نص الخطاب', 'rtl');
  const text = JSON.stringify(body);
  assert.ok(text.includes('السلام عليكم') && text.includes('نص الخطاب') && !text.includes('Dear'));
  assert.ok(!text.includes('الموضوع'), 'the subject keeps its place and look');
  assert.deepEqual(wordingStyle(doc), { fontSize: 18 });
  const printed = withWrittenBody(starterDoc('letter', {}, 'ar'), JSON.stringify(body));
  assert.ok(findBlock(printed.body, 'w-title'));
  const html = await print(starterDoc('letter', {}, 'ar'), 'letter', 'ar', {}, { 'document.body': JSON.stringify(body) });
  assert.equal(words(html).split('السلام عليكم').length, 2, 'printed once');
  // A certificate is filled in by its boxes.
  assert.equal(writableRange(starterDoc('certificate', {}, 'ar').body), null);
  assert.deepEqual(templateFields(starterDoc('certificate', {}, 'ar')), ['field.recipient', 'field.reason']);
});

test('alignment chosen in a design is the same on the written page', () => {
  const at = (direction: 'rtl' | 'ltr', align?: 'left' | 'right' | 'center') => blocksToBody([{ id: 'a', type: 'text', content: 'x', ...(align ? { style: { align } } : {}) }], '', direction).content![0].attrs!.textAlign;
  assert.deepEqual([at('rtl', 'left'), at('rtl', 'right'), at('rtl', 'center'), at('rtl'), at('ltr', 'right')], ['right', 'left', 'center', null, 'right']);
});

test('a certificate lies sideways unless it prints on a letterhead', () => {
  assert.equal(starterDoc('certificate', {}, 'ar').page.orientation, 'landscape');
  assert.equal(starterDoc('certificate', { letterheadImageUrl: 'data:image/png;base64,AA' }, 'ar').page.orientation, 'portrait');
});

test('a supplier bill reads as one, and only offers what it can fill', async () => {
  const doc = starterDoc('bill', {});
  assert.deepEqual([...validateInvoiceDoc(doc), ...server.validateInvoiceDoc(doc)], []);
  assert.ok(isSheetDoc(doc));
  for (const [direction, language, has] of [['rtl', 'ar', ['فاتورة مورّد', 'الفاتورة من', 'اعتمدها']], ['ltr', 'en', ['VENDOR BILL', 'Billed By', 'Approved by']]] as const) {
    const html = words(await print({ ...doc, direction }, 'bill', language, { bankAccounts: [{ id: 'b', bankName: 'Our bank' }] }));
    for (const text of has) assert.ok(html.includes(text), text);
    assert.ok(!html.includes('Our bank'), 'we are the one who pays');
  }
  assert.deepEqual(columnKeys('bill'), ['index', 'description', 'quantity', 'unitPrice', 'amount']);
  assert.ok(!pieceKinds(doc, 'bill').some((k) => k === 'payment' || k === 'qr'));
  const letter = pieceKinds(starterDoc('letter', {}), 'letter');
  assert.ok(!letter.some((k) => ['lineItems', 'totals', 'payment', 'intro'].includes(k)));
  assert.equal(tokenName('client.name', 'bill', 'ar'), 'اسم المورّد');
  assert.ok(sheetTokenGroups('letter', 'ar').flatMap((g) => g.tokens).every((t) => !t.token.startsWith('invoice.')));
});

test('a sheet copied as another kind suits it', async () => {
  const copy = (from: TemplateDocumentType, to: TemplateDocumentType) => copyTemplateInput({ id: 't', companyId: 'c', name: 'T', docType: from, doc: starterDoc(from, {}, 'ar') } as unknown as InvoiceTemplate, { name: 'C', docType: to }).doc as InvoiceDoc;
  const types = (doc: InvoiceDoc) => JSON.stringify(doc.body);
  const bill = copy('invoice', 'bill');
  assert.ok(types(bill).includes('Billed By') && !types(bill).includes('"payment"') && !types(bill).includes('"qr"'));
  const statement = copy('invoice', 'statement');
  assert.ok(!types(statement).includes('lineItems') && !types(statement).includes('"totals"') && !types(statement).includes('dueDate'));
  const invoice = copy('statement', 'invoice');
  assert.equal(invoice.direction, undefined, 'it follows its reader again');
  assert.ok(types(invoice).includes('lineItems') && types(invoice).includes('"totals"'));
  const custom = copy('memo', 'custom');
  assert.equal(custom.direction, 'rtl');
  assert.ok(words(await print(custom, 'custom', 'ar')).includes('مستند مخصص'));
  for (const doc of [bill, statement, invoice, custom]) assert.deepEqual([...validateInvoiceDoc(doc), ...server.validateInvoiceDoc(doc)], []);
});

test('a design put in one language first prints the same', async () => {
  for (const docType of ['quote', 'letter', 'statement', 'custom'] as TemplateDocumentType[]) for (const language of LANGUAGES) {
    const doc = { ...starterDoc(docType, {}, language), direction: language === 'ar' ? 'rtl' as const : 'ltr' as const };
    assert.equal(await print(inLanguage(doc, language, docType === 'quote'), docType, language), await print(doc, docType, language), `${docType} ${language}`);
  }
});
