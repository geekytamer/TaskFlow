import assert from 'node:assert/strict';
import test from 'node:test';

test('the proposal starter is a valid quote layout with intro, scope and terms slots', async () => {
  const { proposalDoc } = await import('./presets');
  const { validateInvoiceDoc } = await import('./validation');
  const doc = proposalDoc();
  assert.deepEqual(validateInvoiceDoc(doc), []);
  const slots: string[] = [];
  const walk = (blocks: any[]) => blocks.forEach((b) => { if (b.type === 'slot') slots.push(b.slot); if (b.children) walk(b.children); });
  walk(doc.body);
  assert.deepEqual(slots, ['intro', 'scope', 'terms']);
  const columns = JSON.stringify(doc.body);
  assert.ok(columns.includes('"key":"index"') && columns.includes('"key":"unit"'));
});

test('the words of the proposal localise to Arabic', async () => {
  const { proposalDoc } = await import('./presets');
  const { localizeLabel, docStrings } = await import('./strings');
  const ar = docStrings('ar');
  const doc: any = proposalDoc();
  const slot = (name: string) => doc.body.find((b: any) => b.type === 'slot' && b.slot === name);
  assert.equal(localizeLabel(slot('scope').title, ar), 'نطاق العمل');
  assert.equal(localizeLabel(slot('intro').fallback, ar), 'شكرًا لإتاحة الفرصة. تجدون عرضنا أدناه.');
  assert.equal(localizeLabel('Attention', ar), 'عناية');
  assert.equal(localizeLabel('Prepared by', ar), 'أعدّه');
  assert.equal(localizeLabel('Unit', ar), 'سعر الوحدة');
  assert.equal(localizeLabel('Unit of measure', ar), 'الوحدة');
});

test('the proposal details labels read Issue date and Quotation no. and localise to Arabic', async () => {
  const { proposalDoc } = await import('./presets');
  const { localizeLabel, docStrings } = await import('./strings');
  const ar = docStrings('ar');
  const meta: any = (proposalDoc() as any).body.find((b: any) => b.id === 'p-meta');
  const labels = meta.fields.map((f: any) => f.label);
  assert.ok(labels.includes('Issue date') && labels.includes('Quotation no.'));
  assert.ok(!labels.includes('Date') && !labels.includes('Quotation'));
  assert.equal(localizeLabel('Issue date', ar), docStrings('ar').issueDate);
  assert.notEqual(localizeLabel('Issue date', ar), 'Issue date');
  assert.equal(localizeLabel('Quotation no.', ar), 'رقم عرض السعر');
  assert.equal(localizeLabel('Quotation no.', docStrings('en')), 'Quotation no.');
  assert.equal(localizeLabel('Quotation', ar, { quote: true }), localizeLabel('Quotation', ar, { quote: true }));
});

test('the trade quotation starter is a valid quote layout with both-language labels and fill-in fields', async () => {
  const { starterDoc } = await import('./edit-doc');
  const { validateInvoiceDoc } = await import('./validation');
  const { templateFields } = await import('./tokens');
  const doc = starterDoc('quote', {}, 'ar', 'trade');
  assert.deepEqual(validateInvoiceDoc(doc), []);
  assert.deepEqual(templateFields(doc).sort(), ['field.certificate_of_origin', 'field.delivery_terms', 'field.destination', 'field.inspection', 'field.origin', 'field.packaging']);
  const text = JSON.stringify(doc);
  for (const token of ['{{doc.number}}', '{{fields.validity}}', '{{to.name}}', '{{contact.name}}', '{{line1.quantity}}', '{{line1.unitPrice}}', '{{owner.title}}']) assert.ok(text.includes(token), token);
  assert.ok(text.includes('"visibleWhen":"lang:ar"') && text.includes('بيانات المشتري'), 'Arabic labels shown only in Arabic');
  assert.notEqual(starterDoc('quote', {}, 'ar', 'trade').body, doc.body, 'a fresh copy each time');
});

test('a quotation can start from each ready design, and each is a design the sheet opens and the server takes', async () => {
  const { sheetStarters } = await import('./sheet-starters');
  const { starterDoc, openDoc } = await import('./edit-doc');
  const { validateInvoiceDoc } = await import('./validation');
  const starters = sheetStarters('quote');
  assert.deepEqual(starters.map((s) => s.key), ['quote', 'proposal', 'trade']);
  const docs = starters.map((s) => starterDoc('quote', { primaryColor: '#114455' }, 'ar', s.key));
  for (const doc of docs) {
    assert.deepEqual(validateInvoiceDoc(doc), []);
    assert.deepEqual(openDoc({ docType: 'quote', doc }), doc);
  }
  assert.equal(new Set(docs.map((d) => JSON.stringify(d.body))).size, 3);
});

test('every piece of data in the ready designs is shown by a plain name', async () => {
  const { sheetStarters } = await import('./sheet-starters');
  const { starterDoc } = await import('./edit-doc');
  const { tokenName } = await import('./tokens');
  for (const { key } of sheetStarters('quote')) {
    const used = new Set([...JSON.stringify(starterDoc('quote', {}, 'ar', key)).matchAll(/\{\{([\w.]+)\}\}/g)].map((m) => m[1]));
    assert.deepEqual([...used].filter((t) => !t.startsWith('field.') && !/[\u0600-\u06FF]/.test(tokenName(t, 'quote', 'ar'))), [], key);
  }
});
