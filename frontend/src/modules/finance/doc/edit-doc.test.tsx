import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildEasyDoc, defaultEasyChoices } from './easy-doc';
import { templateToDoc } from './template-to-doc';
import { addPiece, addRow, columnKeys, copyPiece, findBlock, isSheetDoc, makePiece, nudge, openDoc, patchStyle, pieceIndex, pieceKinds, placePiece, recolour, removeBlock, removeRow, starterDoc, toggleColumn } from './edit-doc';
import { chooseLook, DOC_LOOKS } from './looks';
import { fromWriting, toWriting } from './inline-text';
import { sheetTokenGroups, templateSlots, tokenName } from './tokens';
import { customColumnsOf } from './custom-columns';
import { copyTemplateInput } from '../template-copy';
import { validateInvoiceDoc } from './validation';
import { applyWords, getText, textPaths, writeText } from './words';
import type { Block, DetailsBlock, DocLanguage, InvoiceDoc, LineItemsBlock } from './types';

const server = createRequire(import.meta.url)('../../../../../backend/src/invoice-doc.ts') as { validateInvoiceDoc: (doc: unknown) => string[] };
const KINDS = ['quote', 'invoice', 'delivery', 'bill'] as const;

async function print(doc: unknown, docType: string, language: DocLanguage = 'en', template: object = {}) {
  (globalThis as { React?: typeof React }).React = React;
  const { DocRenderer } = await import('./doc-renderer');
  const html = renderToStaticMarkup(React.createElement(DocRenderer, {
    doc: doc as never, direction: language === 'ar' ? 'rtl' : 'ltr', publicUrl: 'https://x/y',
    invoice: { id: 'q', invoiceNumber: 'N-9', issueDate: '2026-12-01', dueDate: '2026-12-16', status: 'Draft', currency: 'OMR', taxRate: 5, notes: 'Some note', lineItems: [{ itemType: 'Manual', description: 'Diesel', unit: 'MT', sku: 'A', quantity: 2, unitPrice: 700, amount: 1400 }] } as never,
    client: { id: 'c', name: 'Buyer LLC', address: 'Sohar' } as never, company: { id: 'co', name: 'Seller LLC', address: 'Muscat' } as never,
    template: { docType, primaryColor: '#114455', accentColor: '#cc8800', ...template } as never,
  }));
  return html.split('doc-print-flow relative')[1].replace(/<\/?style[\s\S]*$/, '');
}
/** What is read on the paper, whatever draws it. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const accepted = (doc: unknown, about: string) => {
  assert.deepEqual(validateInvoiceDoc(doc), [], about);
  assert.deepEqual(server.validateInvoiceDoc(doc), [], about);
};
const base = (body: Block[], extra: Partial<InvoiceDoc> = {}): InvoiceDoc => ({ ...templateToDoc(), body, ...extra });

test('opening a template to write on it changes nothing on paper', async () => {
  const image = 'data:image/png;base64,AA';
  for (const docType of KINDS) for (const language of ['ar', 'en'] as const) {
    const template = { docType, primaryColor: '#114455', accentColor: '#cc8800', logoUrl: image, stampUrl: image, terms: 'Pay first.', footerNote: 'Thanks', columns: undefined };
    const legacy = templateToDoc(template as never);
    assert.equal(await print(openDoc(template as never), docType, language, template), await print(legacy, docType, language, template), `${docType} legacy`);
    for (const look of ['clean', 'formal', 'band'] as const) {
      const choices = { ...defaultEasyChoices(docType), look, intro: 'Hello' };
      const easy = buildEasyDoc(choices, template);
      const opened = openDoc({ ...template, doc: easy } as never);
      assert.equal(opened.easy, undefined);
      assert.equal(words(await print(opened, docType, language, template)), words(await print(easy, docType, language, template)), `${docType} ${look}`);
      if (look !== 'band') assert.equal(await print(opened, docType, language, template), await print(easy, docType, language, template), `${docType} ${look}`);
      accepted(opened, look);
    }
  }
});

test('a look can be tried and taken back without losing a word', async () => {
  for (const docType of KINDS) {
    const drawn = openDoc({ docType, primaryColor: '#114455' } as never);
    const before = await print(drawn, docType);
    let doc = drawn;
    for (const { look } of DOC_LOOKS) {
      doc = chooseLook(doc, look);
      accepted(doc, look);
      assert.equal(words(await print(doc, docType)), words(before), look);
    }
    assert.equal(await print(chooseLook(doc, undefined), docType), before);
  }
  const framed = chooseLook(starterDoc('quote', {}), 'frame');
  assert.ok((await print(framed, 'quote')).includes('data-doc-edge="frame"'));
  assert.ok((await print(chooseLook(framed, 'side'), 'quote')).includes('data-doc-edge="side"'));
});

test('a new template of each kind is complete in both languages', async () => {
  for (const docType of KINDS) {
    const doc = starterDoc(docType, { primaryColor: '#114455' });
    accepted(doc, docType);
    assert.ok(isSheetDoc(doc));
    const ar = await print(doc, docType, 'ar');
    const en = await print(doc, docType, 'en');
    if (docType === 'quote') assert.ok(ar.includes('موافقة العميل') && en.includes('Client approval'));
    if (docType === 'delivery') {
      assert.ok(ar.includes('استلمت البضاعة') && en.includes('received in good condition'));
      assert.ok(!en.includes('1,400') && !ar.includes('1,400'));
    }
  }
});

test('writing: one wording for both languages until they differ', () => {
  const doc = base([
    { id: 't', type: 'heading', level: 1, content: 'QUOTATION' },
    { id: 'x', type: 'text', content: 'Thank you {{client.name}}' },
    { id: 'n', type: 'text', content: '' },
  ]);
  const show = (d: InvoiceDoc, id: string, language: DocLanguage) => getText(findBlock(applyWords(d.body, d.words, language), id)!, 'content');

  // A standard label gets its own wording for the language being written only.
  const title = writeText(doc, 't', 'content', 'ar', 'عرض أسعار التوريد');
  assert.equal(show(title, 't', 'ar'), 'عرض أسعار التوريد');
  assert.equal(show(title, 't', 'en'), 'QUOTATION');
  // Typing the label's usual word back leaves nothing behind.
  assert.deepEqual(writeText(title, 't', 'content', 'ar', 'عرض سعر'), doc);

  // A correction in the same language is for both.
  const same = writeText(doc, 'x', 'content', 'en', 'Many thanks {{client.name}}');
  assert.equal(show(same, 'x', 'ar'), 'Many thanks {{client.name}}');
  assert.equal(same.words, undefined);
  // Arabic over an English text is the Arabic version.
  const both = writeText(doc, 'x', 'content', 'ar', 'شكرًا {{client.name}}');
  assert.equal(show(both, 'x', 'en'), 'Thank you {{client.name}}');
  assert.equal(show(both, 'x', 'ar'), 'شكرًا {{client.name}}');
  // A new text written in one language shows in the other until that is written too.
  const fresh = writeText(doc, 'n', 'content', 'ar', 'شروطنا');
  assert.equal(show(fresh, 'n', 'en'), 'شروطنا');
  const second = writeText(fresh, 'n', 'content', 'en', 'Our terms');
  assert.equal(show(second, 'n', 'en'), 'Our terms');
  assert.equal(show(second, 'n', 'ar'), 'شروطنا');
});

test('writing letter by letter ends the same as writing at once', () => {
  const doc = base([{ id: 'x', type: 'text', content: 'Terms of sale' }, { id: 't', type: 'heading', level: 1, content: 'INVOICE' }], { words: { ar: { 'x:content': 'شروط البيع' } } });
  for (const [id, language, steps] of [
    ['x', 'en', ['Terms', '', 'S', 'Sales terms']], ['x', 'ar', ['شروط', '', 'ش', 'شروطنا']],
    ['x', 'en', ['Terms ش', 'شرط']], ['t', 'ar', ['فاتور', '', 'فاتورة ضريبية']], ['t', 'en', ['', 'INVOICE']],
  ] as Array<[string, DocLanguage, string[]]>) {
    let now = doc;
    for (const text of steps) {
      now = writeText(now, id, 'content', language, text, doc);
      // What was typed is what the sheet shows, at every letter.
      const block = findBlock(applyWords(now.body, now.words, language), id)!;
      if (now.words?.[language]?.[`${id}:content`] !== undefined || id === 'x') assert.equal(getText(block, 'content'), text);
    }
    const last = steps[steps.length - 1];
    assert.deepEqual(now, writeText(doc, id, 'content', language, last, doc));
  }
  // Other changes made meanwhile stay.
  const styled = patchStyle(writeText(doc, 'x', 'content', 'en', 'Sales', doc), 'x', { fontSize: 20 });
  assert.equal(findBlock(writeText(styled, 'x', 'content', 'en', 'Sales terms', doc).body, 'x')!.style?.fontSize, 20);
});

test('an emptied text does not bring the other language in', () => {
  const doc = base([{ id: 'x', type: 'text', content: 'Hello' }], { words: { ar: { 'x:content': 'مرحبا' } } });
  const next = writeText(doc, 'x', 'content', 'en', '');
  assert.equal(getText(applyWords(next.body, next.words, 'en')[0], 'content'), '');
  assert.equal(getText(applyWords(next.body, next.words, 'ar')[0], 'content'), 'مرحبا');
});

test('written words print, a standard one is never translated back', async () => {
  let doc = starterDoc('invoice', {});
  doc = writeText(doc, 'e-lines', 'columns.unitPrice', 'ar', 'السعر للطن');
  doc = writeText(doc, 'e-qr', 'caption', 'ar', 'امسح الرمز');
  doc = writeText(doc, 'e-payment', 'title', 'en', 'How to pay');
  accepted(doc, 'written');
  const ar = await print(doc, 'invoice', 'ar');
  assert.ok(ar.includes('السعر للطن') && ar.includes('امسح الرمز') && !ar.includes('How to pay'));
  const en = await print(doc, 'invoice', 'en');
  assert.ok(en.includes('Price per unit') && en.includes('Scan to view') && en.includes('How to pay'));
  // "Price" in an Arabic document, typed on purpose.
  const mixed = writeText(doc, 'e-lines', 'columns.amount', 'ar', 'Total');
  assert.ok((await print(mixed, 'invoice', 'ar')).includes('>Total<'));
  const quote = writeText(starterDoc('quote', {}), 'e-terms', 'fallback', 'ar', 'الدفع مقدمًا');
  assert.equal(templateSlots(quote, 'ar').find((x) => x.slot === 'terms')?.fallback, 'الدفع مقدمًا');
});

test('pieces move, copy and go with their wording', () => {
  const doc = starterDoc('quote', {});
  const id = 'e-sign';
  const copied = copyPiece(doc, id);
  accepted(copied.doc, 'copy');
  assert.equal(pieceIndex(copied.doc, copied.id), pieceIndex(doc, id) + 1);
  assert.equal(copied.doc.words!.ar![`${copied.id}:who.0`], 'مندوب المبيعات');
  const removed = removeBlock(doc, id);
  assert.ok(!JSON.stringify(removed).includes('مندوب المبيعات'));
  // The last thing in a group takes the group away.
  const one = base([{ id: 'g', type: 'container', layout: 'stack', children: [{ id: 'a', type: 'text', content: 'A' }] }]);
  assert.deepEqual(removeBlock(one, 'a').body, []);

  const at = (d: InvoiceDoc) => d.body.map((b) => b.id);
  const list = base(['a', 'b', 'c'].map((x) => ({ id: x, type: 'text', content: x }) as Block));
  assert.deepEqual(at(placePiece(list, 'a', 3)), ['b', 'c', 'a']);
  assert.deepEqual(at(placePiece(list, 'c', 0)), ['c', 'a', 'b']);
  assert.equal(placePiece(list, 'b', 1), list);
  assert.equal(placePiece(list, 'b', 2), list);
  assert.deepEqual(at(nudge(list, 'a', 1)), ['b', 'a', 'c']);
  assert.equal(nudge(list, 'a', -1), list);
});

test('lines and signers come and go, the others keep their wording', () => {
  let doc = base([{ id: 'd', type: 'details', fields: [{ label: 'One', value: '1' }, { label: 'Two', value: '2' }, { label: 'Three', value: '3' }] }]);
  doc = writeText(doc, 'd', 'fields.2.label', 'ar', 'ثلاثة');
  doc = writeText(doc, 'd', 'fields.1.label', 'ar', 'اثنان');
  doc = removeRow(doc, 'd', 1);
  assert.deepEqual((doc.body[0] as DetailsBlock).fields.map((f) => f.label), ['One', 'Three']);
  assert.deepEqual(doc.words!.ar, { 'd:fields.1.label': 'ثلاثة' });
  assert.equal((addRow(doc, 'd').body[0] as DetailsBlock).fields.length, 3);
});

test('columns: shown, hidden and brought in at their place', () => {
  const columns = (starterDoc('quote', {}).body.find((b) => b.type === 'lineItems') as LineItemsBlock).columns!;
  const on = (cols: typeof columns) => cols.filter((c) => c.visible).map((c) => c.key);
  assert.deepEqual(on(toggleColumn(columns, 'sku')), ['sku', ...on(columns)]);
  assert.deepEqual(on(toggleColumn(toggleColumn(columns, 'amount'), 'amount')), on(columns));
  // The last one stays.
  const only = columns.map((c) => ({ ...c, visible: c.key === 'description' }));
  assert.equal(toggleColumn(only, 'description'), only);
  assert.ok(!columnKeys('delivery').includes('unitPrice'));
});

test('every piece that can be added is accepted and comes after the chosen one', async () => {
  for (const docType of KINDS) {
    const empty = { ...starterDoc(docType, {}), body: [] as Block[], words: undefined };
    for (const kind of pieceKinds(empty, docType)) {
      const piece = makePiece(kind, docType);
      accepted(addPiece(empty, piece), `${docType} ${kind}`);
    }
    const doc = starterDoc(docType, {});
    assert.ok(!pieceKinds(doc, docType).includes('lineItems'));
    const text = makePiece('text', docType);
    assert.equal(pieceIndex(addPiece(doc, text, 'e-client'), text.id), pieceIndex(doc, 'e-client') + 1);
    // An empty piece leaves nothing on the paper.
    assert.ok(!(await print(addPiece(doc, text), docType)).includes('undefined'));
  }
});

test('a new colour reaches the pieces that carry the old one', () => {
  const doc = openDoc({ docType: 'quote', primaryColor: '#114455' } as never);
  assert.ok(!JSON.stringify(recolour(doc, 'primaryColor', '#aa0000')).includes('#114455'));
});

test('the writing box keeps text, lines and data exactly', () => {
  for (const text of ['', 'Hello', 'No. {{invoice.number}}', '{{client.name}}\n{{client.address}}', 'أول سطر\n\nثالث سطر {{company.name}}.', ' spaced  text ']) assert.equal(fromWriting(toWriting(text)), text);
});

test('every wording on the sheet can be written and read back', () => {
  for (const docType of KINDS) {
    const walk = (blocks: Block[]) => blocks.forEach((block) => {
      for (const path of textPaths(block)) {
        const next = writeText(base([block]), block.id, path, 'ar', 'كلام جديد');
        assert.equal(getText(applyWords(next.body, next.words, 'ar')[0], path), 'كلام جديد', `${block.id} ${path}`);
      }
      if (block.type === 'container') walk(block.children);
    });
    walk(starterDoc(docType, {}).body);
  }
});

test('data names: a delivery note offers no money, a quote offers the salesperson', () => {
  const names = (kind: never) => JSON.stringify(sheetTokenGroups(kind, 'ar'));
  assert.ok(!names('delivery' as never).includes('invoice.total'));
  assert.ok(names('quote' as never).includes('owner.name') && !names('invoice' as never).includes('owner.name'));
});

test('copying a sheet design suits the new kind', async () => {
  const doc = chooseLook(writeText(starterDoc('quote', {}), 'e-title', 'content', 'ar', 'عرض توريد'), 'frame');
  const template = { id: 'a', companyId: 'c', name: 'Q', docType: 'quote', doc } as never;
  const note = copyTemplateInput(template, { name: 'N', docType: 'delivery' });
  accepted(note.doc, 'delivery');
  const html = await print(note.doc, 'delivery', 'en');
  assert.ok(html.includes('Delivery Note') || html.includes('DELIVERY NOTE'));
  assert.ok(!html.includes('1,400') && !html.includes('Valid until'));
  const back = copyTemplateInput({ ...(note as object), id: 'b', companyId: 'c' } as never, { name: 'I', docType: 'invoice' });
  assert.ok((await print(back.doc, 'invoice')).includes('1,400'));
});

test('a column added on the sheet is asked for on the invoice', () => {
  const doc = base([{ id: 'l', type: 'lineItems', columns: [{ id: 'k', key: 'custom', label: 'Batch', visible: true }] }]);
  assert.deepEqual(customColumnsOf({ columns: undefined, doc }).map((c) => c.id), ['k']);
});

test('what the server must refuse, both refuse', () => {
  const doc = starterDoc('quote', {});
  for (const bad of [{ look: 'wild' }, { words: [] }, { words: { fr: {} } }, { words: { ar: { 'a:b': 5 } } }, { words: { en: { 'a:b': 'x'.repeat(20_001) } } }]) {
    assert.ok(validateInvoiceDoc({ ...doc, ...bad }).length, JSON.stringify(bad).slice(0, 40));
    assert.ok(server.validateInvoiceDoc({ ...doc, ...bad }).length, JSON.stringify(bad).slice(0, 40));
  }
});

test('a delivery note is delivered to someone, in both languages', async () => {
  const doc = starterDoc('delivery', {});
  const [en, ar] = [await print(doc, 'delivery', 'en'), await print(doc, 'delivery', 'ar')];
  assert.ok(en.includes('Deliver to') && !en.includes('Bill To'));
  assert.ok(ar.includes('التسليم إلى') && !ar.includes('Deliver to'));
});

test('the words beside the totals can be written, one language at a time', async () => {
  const doc = writeText(starterDoc('invoice', {}), 'e-totals', 'totalLabel', 'ar', 'المبلغ المستحق');
  accepted(doc, 'invoice');
  assert.ok((await print(doc, 'invoice', 'ar')).includes('المبلغ المستحق'));
  assert.ok(!(await print(doc, 'invoice', 'en')).includes('المبلغ المستحق'));
});

test('data is called by its plain name, a box of one’s own by the name given to it', () => {
  assert.equal(tokenName('client.name', 'quote', 'ar'), 'اسم العميل');
  assert.equal(tokenName('field.f_1', 'quote', 'ar', { 'field.f_1': 'اسم المشروع' }), 'اسم المشروع');
  assert.ok(!tokenName('invoice.dueDate', 'quote', 'en').includes('.'));
});

test('a copied design titles the client for its new kind', async () => {
  const copy = (from: 'invoice' | 'quote' | 'delivery', docType: 'invoice' | 'quote' | 'delivery') =>
    copyTemplateInput({ id: 'a', companyId: 'c', name: 'T', docType: from, doc: starterDoc(from, {}) } as never, { name: 'N', docType }).doc;
  assert.ok((await print(copy('delivery', 'invoice'), 'invoice', 'ar')).includes('فاتورة إلى'));
  assert.ok((await print(copy('invoice', 'delivery'), 'delivery', 'en')).includes('Deliver to'));
  assert.ok((await print(copy('delivery', 'quote'), 'quote', 'en')).includes('Prepared for'));
});
