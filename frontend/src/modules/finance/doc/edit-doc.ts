import type { InvoiceTemplate, InvoiceColumn, TemplateDocumentType } from '../types';
import { buildEasyDoc, defaultEasyChoices, easyChoicesOf, type EasyChoices } from './easy-doc';
import { QUOTE_DESIGNS } from './presets';
import { buildSheetStarter, sheetStarters } from './sheet-starters';
import { templateToDoc } from './template-to-doc';
import { cloneInvoiceDoc, isInvoiceDoc } from './validation';
import type { Block, BlockStyle, ContainerBlock, DocLanguage, DocLook, InvoiceDoc, SpacerBlock } from './types';
import { isWrittenKind } from './written-kinds';

/** Changes to a design, one at a time. Each returns a new design; the given one is never touched. */

type TemplateLike = Partial<InvoiceTemplate>;

const LOOK_OF_EASY: Record<EasyChoices['look'], DocLook> = { clean: 'simple', formal: 'formal', band: 'band' };

/** The easy setup's design as pieces to write on; it prints the same. */
function fromEasy(choices: EasyChoices, template: TemplateLike): InvoiceDoc {
  const { easy: _easy, ...doc } = buildEasyDoc({ ...choices, look: 'clean' }, template);
  return {
    ...doc,
    look: LOOK_OF_EASY[choices.look],
    body: doc.body.map((block): Block => {
      if (block.id === 'e-title' && block.type === 'heading') {
        const { style: _style, ...title } = block;
        return { ...title, role: 'title' };
      }
      if (block.id === 'e-company') return { ...block, role: 'brand' };
      if (block.type === 'lineItems') {
        const { plainHead: _plain, ...table } = block;
        return table;
      }
      return block;
    }),
  };
}

/** The columns a table with none of its own prints: the template's, else the usual four. */
const PLAIN_COLUMNS: InvoiceColumn[] = [
  { id: 'description', key: 'description', label: 'Description', visible: true, width: 55, align: 'left' },
  { id: 'quantity', key: 'quantity', label: 'Qty', visible: true, width: 15, align: 'right' },
  { id: 'unitPrice', key: 'unitPrice', label: 'Unit', visible: true, width: 15, align: 'right' },
  { id: 'amount', key: 'amount', label: 'Amount', visible: true, width: 15, align: 'right' },
];

/** A template's design, ready to be written on. */
export function openDoc(template: TemplateLike): InvoiceDoc {
  const choices = easyChoicesOf(template.doc);
  if (choices) return fromEasy(choices, template);
  const doc = cloneInvoiceDoc(isInvoiceDoc(template.doc) ? template.doc : templateToDoc(template as InvoiceTemplate));
  // The table's headings are written on the sheet, so it needs columns of its own.
  const own = (blocks: Block[]): Block[] => blocks.map((block) => {
    if (block.type === 'container') return { ...block, children: own(block.children) };
    if (block.type !== 'lineItems' || block.columns?.length) return block;
    return { ...block, columns: JSON.parse(JSON.stringify(template.columns?.length ? template.columns : PLAIN_COLUMNS)) as InvoiceColumn[] };
  });
  return { ...doc, body: own(doc.body) };
}

/** Was this template's design saved from the sheet editor? */
export { madeOnSheet as isSheetDoc } from './words';

/** A new template to start writing on; a written kind starts in one language, from the ready sheet chosen. */
export function starterDoc(docType: TemplateDocumentType, template: TemplateLike, language: DocLanguage = 'en', key?: string): InvoiceDoc {
  if (isWrittenKind(docType)) {
    const around = fromEasy(defaultEasyChoices(docType), { ...template, docType, terms: '', footerNote: '' }).body;
    const of = (...names: string[]) => around.filter((b) => names.includes(b.id));
    return buildSheetStarter(key ?? sheetStarters(docType)[0].key, language, template, { before: of('e-header-image', 'e-company'), after: of('e-footer-image') });
  }
  const ready = docType === 'quote' && key ? QUOTE_DESIGNS[key] : undefined;
  if (ready) return openDoc({ ...template, docType, doc: ready({ ...template, docType, doc: undefined } as InvoiceTemplate) });
  const choices = defaultEasyChoices(docType);
  const doc = fromEasy(choices, { ...template, docType, qrEnabled: docType === 'invoice' && template.qrEnabled !== false });
  const signers: Record<string, [en: string[], ar: string[]]> = {
    quote: [['Sales representative', 'Client approval'], ['مندوب المبيعات', 'موافقة العميل']],
    delivery: [['Delivered by', 'Received by'], ['المُسلِّم', 'المُستلِم']],
    bill: [['Received by', 'Approved by'], ['استلمها', 'اعتمدها']],
  };
  const names = signers[docType];
  if (!names) return doc;
  const words = Object.fromEntries(names[1].map((name, i) => [`e-sign:who.${i}`, name]));
  const body = doc.body.flatMap((block): Block[] => {
    // Goods are delivered to someone, not billed to them.
    if (docType === 'delivery' && block.id === 'e-people' && block.type === 'container') {
      return [{ ...block, children: block.children.map((b) => (b.id === 'e-client' ? { ...b, title: 'Deliver to' } as Block : b)) }];
    }
    if (block.id !== 'e-last') return [block];
    return [
      ...(docType === 'delivery' ? [{ id: 'e-receipt', type: 'text', content: 'The goods above were received in good condition.', style: { fontSize: 14, margin: { top: 20 } } } as Block] : []),
      { id: 'e-sign', type: 'signature', who: names[0], style: { margin: { top: 28 } } },
    ];
  });
  return {
    ...doc,
    body,
    words: { ar: { ...words, ...(docType === 'delivery' ? { 'e-receipt:content': 'استلمت البضاعة أعلاه بحالة جيدة.' } : {}) } },
  };
}

// ── Finding ────────────────────────────────────────────────────────────────

export function findBlock(blocks: Block[], id: string | null | undefined): Block | undefined {
  if (!id) return undefined;
  for (const block of blocks) {
    if (block.id === id) return block;
    const inside = block.type === 'container' ? findBlock(block.children, id) : undefined;
    if (inside) return inside;
  }
  return undefined;
}

const holds = (block: Block, id: string): boolean => block.id === id || (block.type === 'container' && block.children.some((c) => holds(c, id)));

/** The piece of the sheet (what is dragged) that a smaller part belongs to. */
export const pieceIndex = (doc: InvoiceDoc, id: string): number => doc.body.findIndex((block) => holds(block, id));

const ids = (block: Block): string[] => [block.id, ...(block.type === 'container' ? block.children.flatMap(ids) : [])];

// ── Changing ───────────────────────────────────────────────────────────────

const mapWords = (doc: InvoiceDoc, change: (key: string, text: string) => Array<[string, string]>): InvoiceDoc['words'] => {
  if (!doc.words) return undefined;
  return Object.fromEntries(Object.entries(doc.words).map(([language, words]) => [
    language,
    Object.fromEntries(Object.entries(words ?? {}).flatMap(([key, text]) => change(key, text))),
  ]));
};

const withWords = (doc: InvoiceDoc, words: InvoiceDoc['words']): InvoiceDoc => (words ? { ...doc, words } : doc);

const mapBlocks = (blocks: Block[], id: string, change: (block: Block) => Block): Block[] => blocks.map((block) => (
  block.id === id ? change(block) : block.type === 'container' ? { ...block, children: mapBlocks(block.children, id, change) } : block
));

export const patchBlock = (doc: InvoiceDoc, id: string, patch: Partial<Block>): InvoiceDoc => ({
  ...doc, body: mapBlocks(doc.body, id, (block) => ({ ...block, ...patch }) as Block),
});

export const patchStyle = (doc: InvoiceDoc, id: string, patch: BlockStyle): InvoiceDoc => ({
  ...doc, body: mapBlocks(doc.body, id, (block) => ({ ...block, style: { ...block.style, ...patch } }) as Block),
});

/** Take a part away; a group left with nothing in it goes too. */
export function removeBlock(doc: InvoiceDoc, id: string): InvoiceDoc {
  const gone = new Set<string>();
  const prune = (blocks: Block[]): Block[] => blocks.flatMap((block): Block[] => {
    if (block.id === id) { ids(block).forEach((x) => gone.add(x)); return []; }
    if (block.type !== 'container' || !holds(block, id)) return [block];
    const children = prune(block.children);
    if (!children.length) { gone.add(block.id); return []; }
    return [{ ...block, children }];
  });
  const body = prune(doc.body);
  return withWords({ ...doc, body }, mapWords(doc, (key, text) => (gone.has(key.slice(0, key.indexOf(':'))) ? [] : [[key, text]])));
}

/** Move the piece so it comes before the one now at `to` (the length puts it last). */
export function placePiece(doc: InvoiceDoc, id: string, to: number): InvoiceDoc {
  const from = pieceIndex(doc, id);
  if (from < 0 || to === from || to === from + 1) return doc;
  const body = [...doc.body];
  const [piece] = body.splice(from, 1);
  body.splice(to > from ? to - 1 : to, 0, piece);
  return { ...doc, body };
}

/** One step up or down: inside its own stack first, then the whole piece among the pieces. */
export function nudge(doc: InvoiceDoc, id: string, by: -1 | 1): InvoiceDoc {
  const parent = (blocks: Block[]): ContainerBlock | undefined => {
    for (const block of blocks) {
      if (block.type !== 'container') continue;
      if (block.children.some((c) => c.id === id)) return block;
      const inside = parent(block.children);
      if (inside) return inside;
    }
    return undefined;
  };
  const group = parent(doc.body);
  if (group?.layout === 'stack') {
    const at = group.children.findIndex((c) => c.id === id);
    if (group.children[at + by]) {
      const children = [...group.children];
      [children[at], children[at + by]] = [children[at + by], children[at]];
      return patchBlock(doc, group.id, { children } as Partial<Block>);
    }
  }
  const at = pieceIndex(doc, id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= doc.body.length) return doc;
  return placePiece(doc, id, by > 0 ? to + 1 : to);
}

let serial = 0;
export const newId = (): string => `p${Date.now().toString(36)}${(serial += 1).toString(36)}`;

/** A copy of the whole piece, right after it, with its wording in both languages. */
export function copyPiece(doc: InvoiceDoc, id: string): { doc: InvoiceDoc; id: string } {
  const at = pieceIndex(doc, id);
  if (at < 0) return { doc, id };
  const names = new Map(ids(doc.body[at]).map((old) => [old, newId()]));
  const rename = (block: Block): Block => ({
    ...block,
    id: names.get(block.id)!,
    ...(block.type === 'heading' ? { role: undefined } : {}),
    ...(block.type === 'container' ? { children: block.children.map(rename) } : {}),
  }) as Block;
  const copy = JSON.parse(JSON.stringify(rename(doc.body[at]))) as Block;
  const body = [...doc.body];
  body.splice(at + 1, 0, copy);
  const words = mapWords(doc, (key, text) => {
    const cut = key.indexOf(':');
    const name = names.get(key.slice(0, cut));
    return name ? [[key, text], [name + key.slice(cut), text]] : [[key, text]];
  });
  return { doc: withWords({ ...doc, body }, words), id: copy.id };
}

/** Put a new piece under the selected one, or at the end. */
export function addPiece(doc: InvoiceDoc, piece: Block, after?: string | null): InvoiceDoc {
  const at = after ? pieceIndex(doc, after) : -1;
  const body = [...doc.body];
  body.splice(at < 0 ? body.length : at + 1, 0, piece);
  return { ...doc, body };
}

/** Take one line out of an information list, or one name out of the signatures. */
export function removeRow(doc: InvoiceDoc, id: string, index: number): InvoiceDoc {
  const block = findBlock(doc.body, id);
  const list = block?.type === 'details' ? 'fields' : block?.type === 'signature' ? 'who' : undefined;
  if (!block || !list) return doc;
  const rows = ((block as unknown as Record<string, unknown[]>)[list] ?? []).filter((_r, i) => i !== index);
  // The lines after it move up, and their wording with them.
  const words = mapWords(doc, (key, text) => {
    const match = new RegExp(`^(.*):${list}\\.(\\d+)(.*)$`).exec(key);
    if (!match || match[1] !== id) return [[key, text]];
    const at = Number(match[2]);
    if (at === index) return [];
    return [[at > index ? `${id}:${list}.${at - 1}${match[3]}` : key, text]];
  });
  return withWords(patchBlock(doc, id, { [list]: rows } as Partial<Block>), words);
}

export function addRow(doc: InvoiceDoc, id: string): InvoiceDoc {
  const block = findBlock(doc.body, id);
  if (block?.type === 'details') return patchBlock(doc, id, { fields: [...block.fields, { label: '', value: '' }] } as Partial<Block>);
  if (block?.type === 'signature') return patchBlock(doc, id, { who: [...(block.who ?? []), ''] } as Partial<Block>);
  return doc;
}

/** A new main colour, also where the old one was written into the pieces. */
export function recolour(doc: InvoiceDoc, key: 'primaryColor' | 'accentColor', colour: string): InvoiceDoc {
  const old = doc.theme[key].toLowerCase();
  const both = key === 'primaryColor' && doc.theme.accentColor.toLowerCase() === old;
  const same = (value?: string) => (value && value.toLowerCase() === old ? colour : value);
  const paint = (block: Block): Block => {
    const { style } = block;
    const next = style && (same(style.color) !== style.color || same(style.background) !== style.background || same(style.border?.color) !== style.border?.color)
      ? { ...block, style: { ...style, ...(style.color ? { color: same(style.color) } : {}), ...(style.background ? { background: same(style.background) } : {}), ...(style.border ? { border: { ...style.border, color: same(style.border.color) } } : {}) } }
      : block;
    return (next.type === 'container' ? { ...next, children: next.children.map(paint) } : next) as Block;
  };
  return { ...doc, theme: { ...doc.theme, [key]: colour, ...(both ? { accentColor: colour } : {}) }, body: doc.body.map(paint) };
}

// ── Columns and new pieces ─────────────────────────────────────────────────

type ColumnKey = InvoiceColumn['key'];
const COLUMN_ORDER: ColumnKey[] = ['index', 'sku', 'description', 'quantity', 'unit', 'unitPrice', 'discount', 'amount'];
const COLUMN: Record<string, Omit<InvoiceColumn, 'id' | 'key' | 'visible'>> = {
  index: { label: '#', width: 7 }, sku: { label: 'SKU', width: 14 }, description: { label: 'Description' }, quantity: { label: 'Quantity', width: 13 },
  unit: { label: 'Unit of measure', width: 13 }, unitPrice: { label: 'Price per unit', width: 19 }, discount: { label: 'Discount', width: 12 }, amount: { label: 'Amount', width: 20 },
};

/** The columns a kind of document can show, in the order they print. */
export const columnKeys = (docType: TemplateDocumentType): ColumnKey[] => {
  // A supplier's bill keeps no code, unit or discount for its lines.
  const without: ColumnKey[] = docType === 'delivery' ? ['unitPrice', 'discount', 'amount'] : docType === 'bill' ? ['sku', 'unit', 'discount'] : [];
  return COLUMN_ORDER.filter((key) => !without.includes(key));
};

/** Show or hide a column; a column never shown before comes in at its usual place. */
export function toggleColumn(columns: InvoiceColumn[], key: ColumnKey): InvoiceColumn[] {
  const have = columns.find((c) => c.key === key);
  if (have) {
    if (have.visible && columns.filter((c) => c.visible).length === 1) return columns;
    return columns.map((c) => (c === have ? { ...c, visible: !c.visible } : c));
  }
  const rank = COLUMN_ORDER.indexOf(key);
  const at = columns.findIndex((c) => COLUMN_ORDER.indexOf(c.key) > rank);
  const column: InvoiceColumn = { id: columns.some((c) => c.id === key) ? newId() : key, key, visible: true, ...COLUMN[key] };
  const next = [...columns];
  next.splice(at < 0 ? next.length : at, 0, column);
  return next;
}

const usualColumns = (docType: TemplateDocumentType): InvoiceColumn[] => {
  const keys: ColumnKey[] = docType === 'delivery' ? ['description', 'quantity', 'unit'] : ['description', 'quantity', 'unitPrice', 'amount'];
  return keys.map((key) => ({ id: key, key, visible: true, ...COLUMN[key] }));
};

export type PieceKind = 'text' | 'heading' | 'details' | 'lineItems' | 'totals' | 'payment' | 'signature' | 'stamp' | 'image' | 'qr' | 'divider' | 'spacer' | 'pageBreak' | 'intro' | 'terms' | 'supply' | 'notes';

const has = (blocks: Block[], test: (b: Block) => boolean): boolean => blocks.some((b) => test(b) || (b.type === 'container' && has(b.children, test)));

/** What can be added to this design: a table, a total or a per-quote text comes once. */
export function pieceKinds(doc: InvoiceDoc, docType: TemplateDocumentType): PieceKind[] {
  const once = (kind: PieceKind, test: (b: Block) => boolean): PieceKind[] => (has(doc.body, test) ? [] : [kind]);
  const written = isWrittenKind(docType);
  return [
    'text', 'heading', 'details',
    // A document written by hand has no lines to make a table or a total of.
    ...(written ? [] : once('lineItems', (b) => b.type === 'lineItems')),
    ...(written || docType === 'delivery' ? [] : once('totals', (b) => b.type === 'totals')),
    ...(docType === 'quote' ? [
      ...once('intro', (b) => b.type === 'slot' && b.slot === 'intro'),
      ...once('terms', (b) => b.type === 'slot' && b.slot === 'terms'),
      ...once('supply', (b) => b.type === 'details' && b.fields.some((f) => f.value.includes('{{field.origin}}'))),
    ] : []),
    ...(docType === 'invoice' || docType === 'statement' ? once('payment', (b) => b.type === 'payment') : []),
    ...once('notes', (b) => (b.type === 'text' && /\{\{\s*(invoice|document)\.notes\s*\}\}/.test(b.content))),
    'signature', 'stamp', 'image',
    // A supplier's bill has no public page for a code to open.
    ...(docType === 'bill' ? [] : once('qr', (b) => b.type === 'qr')),
    'divider', 'spacer', 'pageBreak',
  ];
}

export function makePiece(kind: PieceKind, docType: TemplateDocumentType): Block {
  const id = newId();
  const margin = { top: 16 };
  switch (kind) {
    case 'heading': return { id, type: 'heading', level: 3, content: '', style: { margin } };
    case 'details': return { id, type: 'details', layout: 'rows', hideEmpty: true, fields: [{ label: '', value: '' }, { label: '', value: '' }], style: { fontSize: 13, margin } };
    case 'lineItems': return { id, type: 'lineItems', trade: true, columns: usualColumns(docType), style: { margin } };
    case 'totals': return { id, type: 'totals', style: { margin } };
    case 'payment': return { id, type: 'payment', style: { margin } };
    case 'signature': return { id, type: 'signature', who: ['', ''], style: { margin: { top: 28 } } };
    case 'stamp': return { id, type: 'image', binding: 'stamp', height: 110, style: { margin } };
    case 'image': return { id, type: 'image', height: 120, style: { margin } };
    case 'qr': return { id, type: 'qr', style: { align: 'center', margin } };
    case 'divider': return { id, type: 'divider', style: { margin: { top: 12, bottom: 12 } } };
    case 'spacer': return { id, type: 'spacer', height: 30 } as SpacerBlock;
    case 'pageBreak': return { id, type: 'pageBreak' };
    case 'intro': return { id, type: 'slot', slot: 'intro', fallback: '', style: { margin } };
    case 'terms': return { id, type: 'slot', slot: 'terms', title: 'Terms', fallback: '', style: { fontSize: 13, margin } };
    case 'supply': {
      const full = buildEasyDoc({ ...defaultEasyChoices('quote'), show: { ...defaultEasyChoices('quote').show, supply: true } }, { docType: 'quote' });
      return { ...findBlock(full.body, 'e-supply')!, id };
    }
    case 'notes': return isWrittenKind(docType) ? { id, type: 'text', content: '{{document.notes}}', style: { lineHeight: 1.7, margin } } : { id, type: 'text', content: '{{invoice.notes}}', visibleWhen: 'hasNotes', style: { fontSize: 13, margin } };
    default: return { id, type: 'text', content: '', style: { margin } };
  }
}

/** A column of the template's own, filled in on each line of an invoice. */
export const addOwnColumn = (columns: InvoiceColumn[]): InvoiceColumn[] => [...columns, { id: newId(), key: 'custom', label: '', visible: true, width: 14, align: 'left' }];

const MONEY_KINDS: TemplateDocumentType[] = ['invoice', 'quote', 'delivery', 'bill', 'statement'];
const CLIENT_TITLES: Partial<Record<TemplateDocumentType, string>> = { delivery: 'Deliver to', quote: 'Prepared for', bill: 'Billed By' };

/** A copied design made to suit its new kind: a delivery note has no prices, an invoice is due rather than valid. */
export function suitKind(doc: InvoiceDoc, from: TemplateDocumentType, to: TemplateDocumentType): InvoiceDoc {
  if (from === to || !MONEY_KINDS.includes(from) || !MONEY_KINDS.includes(to)) return doc;
  const swap: Record<string, string> = from === 'quote' ? { 'Valid until': 'Due date', 'Quotation no.': 'Number' } : {};
  // The client's block is titled for what the document is.
  for (const title of ['Prepared for', 'Bill To', 'Deliver to', 'Billed By']) swap[title] = CLIENT_TITLES[to] ?? 'Bill To';
  const label = (text: string) => swap[text] ?? text;
  const priced = !['delivery', 'statement'].includes(to);
  const columns = (block: Extract<Block, { type: 'lineItems' }>): InvoiceColumn[] => {
    const allowed = columnKeys(to);
    const now = block.columns ?? usualColumns(from);
    const kept = to === 'delivery' || to === 'bill' ? now.filter((c) => c.key === 'custom' ? to === 'delivery' : allowed.includes(c.key)) : now;
    const full = priced && from === 'delivery' ? (['unitPrice', 'amount'] as const).reduce((cols, key) => (cols.some((c) => c.key === key) ? cols : toggleColumn(cols, key)), kept) : kept;
    return full.length ? full : usualColumns(to);
  };
  const suit = (blocks: Block[]): Block[] => blocks.flatMap((block): Block[] => {
    if (block.type === 'container') {
      const children = suit(block.children);
      return children.length || !block.children.length ? [{ ...block, children }] : [];
    }
    if (block.type === 'totals' && !priced) return [];
    if (block.type === 'payment' && (to === 'delivery' || to === 'bill')) return [];
    if (block.type === 'qr' && to === 'bill') return [];
    if (block.type === 'lineItems') {
      if (to === 'statement') return [];
      const table: Block = { ...block, columns: columns(block) };
      return from !== 'delivery' || !priced || has(doc.body, (b) => b.type === 'totals') ? [table] : [table, makePiece('totals', to)];
    }
    if (block.type === 'details') return [{ ...block, ...(block.title ? { title: label(block.title) } : {}), fields: block.fields.filter((f) => (to !== 'delivery' && to !== 'statement') || !f.value.includes('{{invoice.dueDate}}')).map((f) => ({ ...f, label: label(f.label) })) }];
    return [block];
  });
  const { direction, ...rest } = doc;
  const body = suit(doc.body);
  if (from !== 'statement') return { ...doc, body };
  // A statement has no table, and is in one language; what it becomes has lines and follows its reader.
  if (!has(body, (b) => b.type === 'lineItems')) {
    const last = body.reduce((at, b, i) => (has([b], (x) => x.type === 'details') ? i : at), 0);
    body.splice(last + 1, 0, makePiece('lineItems', to), ...(priced ? [makePiece('totals', to)] : []));
  }
  return { ...rest, body };
}
