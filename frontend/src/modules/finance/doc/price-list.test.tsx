import assert from 'node:assert/strict';
import test from 'node:test';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { isOneLine, isPriceList } from './quote-lines';

/** Owner 2026-12-12: a quote of prices without a total, and the trade sheet for one or several products. */
const diesel = { description: 'Diesel', quantity: 1, unitPrice: 700, amount: 700, unit: 'MT', optional: true };
const bitumen = { description: 'Bitumen', quantity: 1, unitPrice: 350, amount: 340, discount: 10, discountType: 'amount', unit: 'MT', optional: true };
const sold = ({ optional: _o, ...line }: typeof diesel) => line;

async function print(lineItems: unknown[], { direction = 'ltr', stamp }: { direction?: 'ltr' | 'rtl'; stamp?: string } = {}) {
  const { DocRenderer } = await import('./doc-renderer');
  const { tradeQuotationDoc } = await import('./trade-quotation');
  return renderToStaticMarkup(
    <DocRenderer
      doc={tradeQuotationDoc()} direction={direction}
      invoice={{ id: 'q', invoiceNumber: 'QT-1', issueDate: new Date(), dueDate: new Date(), currency: 'USD', taxRate: 5, lineItems } as never}
      template={{ id: 't', companyId: 'c', name: 'Trade', docType: 'quote', stampUrl: stamp } as never}
    />,
  );
}

test('a price list is a quote whose every priced line is optional', () => {
  assert.equal(isPriceList([{ lineType: 'section' }, diesel as never]), true);
  assert.equal(isPriceList([diesel as never, sold(diesel) as never]), false);
  assert.equal(isPriceList([{ lineType: 'section' }]), false);
  assert.equal(isOneLine([sold(diesel) as never]), true);
  assert.equal(isOneLine([diesel as never]), false);
});

test('prices only: every product with its net price, no total, no amount, no optional mark', async () => {
  const html = await print([diesel, bitumen]);
  assert.ok(html.includes('Diesel') && html.includes('700') && html.includes('Bitumen') && html.includes('340'));
  for (const gone of ['Total', 'Subtotal', 'Amount', 'Optional', 'Commodity', 'Quantity', '1,040']) assert.ok(!html.includes(gone), gone);
  assert.ok(html.includes('Prices do not include VAT'));
  const arabic = await print([diesel, bitumen], { direction: 'rtl' });
  for (const text of ['الأسعار لا تشمل ضريبة القيمة المضافة', 'اعتماد مستندي غير قابل للإلغاء', 'بوليصة شحن', 'عقد البيع والشراء']) assert.ok(arabic.includes(text), text);
  assert.ok(!arabic.includes('Letter of Credit'));
});

test('one product prints as rows; several print as a table with the total', async () => {
  const one = await print([sold(diesel)]);
  assert.ok(one.includes('Commodity') && one.includes('Total value') && !one.includes('<table'));
  const two = await print([sold(diesel), { ...sold(diesel), description: 'Sugar' }]);
  assert.ok(two.includes('<table') && two.includes('Sugar') && two.includes('Total') && !two.includes('Commodity'));
  assert.ok(two.includes('Delivery terms'));
});

test('an uploaded stamp replaces the empty circle', async () => {
  assert.ok((await print([sold(diesel)])).includes('Company stamp'));
  const stamped = await print([sold(diesel)], { stamp: 'data:image/png;base64,STAMP' });
  assert.ok(stamped.includes('base64,STAMP') && !stamped.includes('Company stamp'));
});
