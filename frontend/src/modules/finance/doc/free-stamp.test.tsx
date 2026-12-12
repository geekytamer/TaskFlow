import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { findBlock, makePiece, removeBlock, starterDoc } from './edit-doc';
import { freeStamp, onPaper, placeStamp, resizeStamp, settleStamp, stampSpot } from './free-stamp';
import { validateInvoiceDoc } from './validation';
import type { InvoiceDoc } from './types';

const server = createRequire(import.meta.url)('../../../../../backend/src/invoice-doc.ts') as { validateInvoiceDoc: (doc: unknown) => string[] };
const STAMP = 'data:image/png;base64,STAMP';

async function print(doc: InvoiceDoc, template: object = { stampUrl: STAMP }) {
  (globalThis as { React?: typeof React }).React = React;
  const { DocRenderer } = await import('./doc-renderer');
  const html = renderToStaticMarkup(React.createElement(DocRenderer, {
    doc, direction: 'ltr', publicUrl: '',
    invoice: { id: 'q', invoiceNumber: 'N-9', issueDate: '2026-12-01', dueDate: '2026-12-16', status: 'Draft', currency: 'OMR', taxRate: 5, lineItems: [{ description: 'Diesel', quantity: 2, unitPrice: 700, amount: 1400 }] } as never,
    template: { docType: 'quote', ...template } as never,
  }));
  return html.split('doc-print-flow relative')[1];
}
const count = (html: string) => html.split(STAMP).length - 1;

test('the stamp is drawn once: with the signature, or where it was put', async () => {
  const doc = starterDoc('quote', {});
  const usual = await print(doc);
  assert.equal(count(usual), 1);
  assert.doesNotMatch(usual, /data-doc-stamp="free"/);
  const put = freeStamp(doc, { piece: 'e-terms', x: 60, y: 12, w: 120 });
  const html = await print(put);
  assert.equal(count(html), 1);
  assert.match(html, /data-doc-stamp="free" style="[^"]*inset-inline-start:60%;top:12px;width:120px;height:120px/);
  assert.equal(count(await print(put, {})), 0, 'no stamp uploaded, none drawn');
  assert.doesNotMatch(await print(put, {}), /data-doc-stamp/);
});

test('a stamp piece dragged off its place becomes the free stamp, and can go back', () => {
  const doc = starterDoc('quote', {});
  const piece = makePiece('stamp', 'quote');
  const withPiece = { ...doc, body: [...doc.body, piece] };
  const put = freeStamp(withPiece, { piece: 'e-terms', x: 1, y: 1, w: 100 }, piece.id);
  assert.equal(findBlock(put.body, piece.id), undefined);
  assert.equal(settleStamp(put, 'quote').stamp, undefined);
  assert.deepEqual(settleStamp(put, 'quote').body, doc.body, 'the signature draws it again');
  const bare: InvoiceDoc = { ...put, body: [{ id: 'a', type: 'text', content: 'x' }], stamp: { piece: 'a', x: 1, y: 1, w: 100 } };
  const back = settleStamp(bare, 'letter').body;
  assert.equal(back.length, 2);
  assert.deepEqual([back[1].type, (back[1] as { binding?: string }).binding], ['image', 'stamp'], 'without a signature it keeps a place of its own');
});

test('a stamp whose piece is gone falls to the signature, never to the table', async () => {
  const doc = freeStamp(starterDoc('quote', {}), { piece: 'e-terms', x: 10, y: 300, w: 100 });
  const gone = removeBlock(doc, 'e-terms');
  assert.deepEqual(stampSpot(gone), { piece: 'e-sign', x: 10, y: 0, w: 100 });
  assert.equal(count(await print(gone)), 1);
  assert.equal(stampSpot({ ...doc, stamp: { ...doc.stamp!, piece: 'e-lines' } })!.piece, 'e-sign');
  assert.equal(stampSpot({ ...doc, body: doc.body.filter((b) => b.type === 'lineItems') }), undefined);
});

test('it is kept from the piece under its middle, the same on a shrunk sheet and from the side reading starts', () => {
  const pieces = [{ id: 'a', box: { top: 0, bottom: 100, left: 100, right: 700 } }, { id: 'b', box: { top: 120, bottom: 220, left: 100, right: 700 } }];
  assert.deepEqual(placeStamp({ x: 250, y: 170 }, 100, pieces, 1, false), { piece: 'b', x: 16.67, y: 0, w: 100 });
  assert.deepEqual(placeStamp({ x: 250, y: 170 }, 100, pieces, 1, true), { piece: 'b', x: 66.67, y: 0, w: 100 });
  const half = pieces.map((p) => ({ ...p, box: { top: p.box.top / 2, bottom: p.box.bottom / 2, left: p.box.left / 2, right: p.box.right / 2 } }));
  assert.deepEqual(placeStamp({ x: 125, y: 85 }, 100, half, 0.5, false), placeStamp({ x: 250, y: 170 }, 100, pieces, 1, false));
  assert.equal(placeStamp({ x: -900, y: 0 }, 100, pieces, 1, false)!.x, -6.67, 'not off the paper');
  assert.equal(placeStamp({ x: 0, y: 0 }, 100, [], 1, false), undefined);
  assert.deepEqual(resizeStamp({ piece: 'a', x: 10, y: 10, w: 100 }, 20, 500), { piece: 'a', x: 8, y: 0, w: 120 });
  assert.equal(resizeStamp({ piece: 'a', x: 10, y: 10, w: 45 }, -20, 500).w, 40);
  assert.deepEqual(onPaper({ piece: 'a', x: 400, y: -9000, w: 100 }), { piece: 'a', x: 105, y: -2000, w: 100 });
});

test('both checks take a stamp put by hand and refuse a broken one', () => {
  const doc = starterDoc('quote', {});
  for (const validate of [validateInvoiceDoc, server.validateInvoiceDoc]) {
    assert.deepEqual(validate({ ...doc, stamp: { piece: 'e-terms', x: -5.5, y: -20, w: 120 } }), []);
    for (const stamp of [null, 'x', {}, { piece: 'a', x: 1, y: 1 }, { piece: 'a', x: '1', y: 1, w: 100 }, { piece: 'a', x: 1, y: Infinity, w: 100 }, { piece: 'a', x: 1, y: 1, w: 9000 }]) {
      assert.deepEqual(validate({ ...doc, stamp }), ['stamp is invalid.'], JSON.stringify(stamp));
    }
  }
});

test('when the words beside it are left out of a document, the stamp does not climb onto the total', async () => {
  const doc = starterDoc('quote', {});
  const top = async (d: InvoiceDoc) => /data-doc-stamp="free" style="[^"]*?top:(-?\d+)(?:px)?;/.exec(await print(d))![1];
  // The quotation has no notes, so that piece prints nothing.
  assert.equal(await top(freeStamp(doc, { piece: 'e-notes', x: 60, y: -23, w: 88 })), '0');
  assert.equal(await top(freeStamp(doc, { piece: 'e-sign', x: 60, y: -23, w: 88 })), '0', 'nor when the piece above is the one left out');
  assert.equal(await top(freeStamp(doc, { piece: 'e-notes', x: 60, y: 14, w: 88 })), '14');
  assert.equal(await top(freeStamp(doc, { piece: 'e-totals', x: 60, y: -23, w: 88 })), '-23', 'over something that is printed it stays where it was put');
});

test('on the screen a stamp that would hang off the page goes to the next one with its piece', async () => {
  const { paginatePreviewContent } = await import('./doc-renderer');
  const blocks = ['a', 'b', 'c'].map((id) => ({ id, type: 'text' as const, content: id }));
  const pages = (hang: number) => paginatePreviewContent(blocks, [{ height: 80 }, { height: 10, hang }, { height: 5 }], 100).map((p) => p.map((e) => e.block.id).join(''));
  assert.deepEqual(pages(0), ['abc']);
  assert.deepEqual(pages(40), ['a', 'bc']);
});
