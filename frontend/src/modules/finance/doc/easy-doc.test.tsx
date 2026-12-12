import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildEasyDoc, defaultEasyChoices, easyChoicesOf, letterheadSpace, refreshEasyDoc, type EasyLook } from './easy-doc';
import { validateInvoiceDoc } from './validation';
import { templateFields } from './tokens';

const server = createRequire(import.meta.url)('../../../../../backend/src/invoice-doc.ts') as { validateInvoiceDoc: (doc: unknown) => string[] };

const line = (over: object = {}) => ({ itemType: 'Manual', description: 'Diesel', unit: 'MT', quantity: 2, unitPrice: 700, amount: 1400, ...over });
async function print(doc: unknown, docType: string, over: { lines?: object[]; template?: object; fields?: Record<string, string>; direction?: 'rtl' | 'ltr' } = {}) {
  (globalThis as { React?: typeof React }).React = React;
  const { DocRenderer } = await import('./doc-renderer');
  const html = renderToStaticMarkup(React.createElement(DocRenderer, {
    doc: doc as never, direction: over.direction ?? 'ltr', publicUrl: '', fields: over.fields,
    invoice: { id: 'q', invoiceNumber: 'QT-9', issueDate: '2026-12-01', dueDate: '2026-12-16', status: 'Draft', currency: 'USD', taxRate: 5, lineItems: over.lines ?? [line()] } as never,
    client: { id: 'c', name: 'Buyer LLC' } as never, company: { id: 'co', name: 'Seller LLC', address: 'Muscat' } as never,
    template: { docType, primaryColor: '#111827', accentColor: '#111827', ...over.template } as never,
  }));
  return html.split('doc-print-flow relative')[1];
}

test('every look of every kind is a design both the app and the server accept', () => {
  for (const docType of ['quote', 'invoice', 'delivery'] as const) for (const look of ['clean', 'formal', 'band'] as EasyLook[]) {
    const choices = { ...defaultEasyChoices(docType), look, space: { top: 62, bottom: 40, sides: 20 } };
    choices.show = { contact: true, number: true, sku: true, unit: true, supply: true, sign: true };
    const doc = buildEasyDoc(choices, { docType, terms: 'Pay first.', footerNote: 'Thanks' });
    assert.deepEqual(validateInvoiceDoc(doc), []);
    assert.deepEqual(server.validateInvoiceDoc(doc), []);
    assert.deepEqual(easyChoicesOf(JSON.parse(JSON.stringify(doc))), choices);
  }
  assert.equal(easyChoicesOf({ version: 1, body: [] }), undefined);
});

test('a quote prints its prices, terms and title; a delivery note prints no money', async () => {
  const quote = buildEasyDoc(defaultEasyChoices('quote'), { docType: 'quote', terms: 'Half in advance' });
  const out = await print(quote, 'quote');
  assert.ok(out.includes('1,400'));
  for (const text of ['QUOTATION', 'QT-9', 'Buyer LLC', 'Seller LLC', 'Half in advance', 'Price per unit']) assert.ok(out.includes(text), text);
  const arabic = await print(quote, 'quote', { direction: 'rtl' });
  for (const text of ['عرض سعر', 'سعر الوحدة', 'الشروط']) assert.ok(arabic.includes(text), text);
  const prices = await print(quote, 'quote', { lines: [line({ optional: true, quantity: 1 }), line({ optional: true, quantity: 1, description: 'Bitumen' })] });
  assert.ok(prices.includes('Prices do not include VAT') && !prices.includes('>Total<'));
  const note = await print(buildEasyDoc(defaultEasyChoices('delivery'), { docType: 'delivery' }), 'delivery');
  assert.ok(note.includes('Diesel') && !note.includes('1,400') && !note.includes('Price per unit'));
});

test('a letterhead takes the place of the printed company name', async () => {
  const doc = buildEasyDoc(defaultEasyChoices('quote'), { docType: 'quote' });
  assert.ok(!(await print(doc, 'quote', { template: { letterheadImageUrl: 'data:image/png;base64,AA' } })).includes('Seller LLC'));
});

test('supply rows ask on the quote form and print only when filled', async () => {
  const choices = defaultEasyChoices('quote');
  const off = buildEasyDoc(choices, { docType: 'quote' });
  assert.deepEqual(templateFields(off), []);
  const on = buildEasyDoc({ ...choices, show: { ...choices.show, supply: true } }, { docType: 'quote' });
  assert.equal(templateFields(on).length, 5);
  const out = await print(on, 'quote', { fields: { 'field.origin': 'Oman' } });
  assert.ok(out.includes('Origin') && out.includes('Oman') && !out.includes('Packaging'));
});

test('a template made the easy way follows its colour and texts; a drawn one is left alone', () => {
  const doc = buildEasyDoc(defaultEasyChoices('quote'), { docType: 'quote', primaryColor: '#111827' });
  const next = refreshEasyDoc({ docType: 'quote' as const, primaryColor: '#cc0000', terms: 'New terms', doc });
  assert.equal(next.doc.theme.primaryColor, '#cc0000');
  assert.ok(JSON.stringify(next.doc).includes('New terms'));
  const { easy: _easy, ...drawn } = doc;
  const kept = { docType: 'quote' as const, primaryColor: '#cc0000', doc: drawn };
  assert.equal(refreshEasyDoc(kept), kept);
});

/** A 210 × 297 sheet, one pixel per mm, with grey bands at the given rows. */
function sheet(bands: Array<[from: number, to: number, shade: number]>) {
  const data = new Uint8ClampedArray(210 * 297 * 4).fill(255);
  for (const [from, to, shade] of bands) for (let y = from; y < to; y += 1) for (let x = 30; x < 180; x += 1) data.fill(shade, (y * 210 + x) * 4, (y * 210 + x) * 4 + 3);
  return { data, width: 210, height: 297 };
}

test('the empty part of a letterhead is found from its printing', () => {
  // Logo, a small gap, the address line; a footer; a faint watermark in the middle.
  const space = letterheadSpace(sheet([[8, 30, 40], [36, 40, 90], [120, 180, 235], [275, 290, 40]]));
  assert.ok(space.top >= 44 && space.top <= 48, `top ${space.top}`);
  assert.ok(space.bottom >= 26 && space.bottom <= 30, `bottom ${space.bottom}`);
  assert.deepEqual(letterheadSpace(sheet([])), { top: 15, bottom: 15 });
  // Printing that fills the page is not taken for a header.
  assert.ok(letterheadSpace(sheet([[0, 297, 40]])).top <= 100);
});
