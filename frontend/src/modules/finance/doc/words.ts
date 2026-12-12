import type { Block, DocLanguage, InvoiceDoc } from './types';
import { docStrings, localizeLabel, type DocStrings } from './strings';

/**
 * The wording of a design, one language at a time.
 *
 * A piece's own text is shared by both languages (standard labels such as
 * "QUOTATION" print in the document's language by themselves). Wording written
 * for one language only is kept beside it in `doc.words`, by "pieceId:path".
 */

/** Every text of a piece that can be written on the sheet, by path. */
export function textPaths(block: Block): string[] {
  switch (block.type) {
    case 'text':
    case 'heading': return ['content'];
    case 'details': return ['title', ...block.fields.flatMap((_f, i) => [`fields.${i}.label`, `fields.${i}.value`])];
    case 'lineItems': return (block.columns ?? []).map((c) => `columns.${c.id}`);
    case 'totals': return ['subtotalLabel', 'taxLabel', 'totalLabel'];
    case 'payment': return ['title'];
    case 'qr': return ['caption'];
    case 'slot': return typeof block.fallback === 'object' ? ['title'] : ['title', 'fallback'];
    case 'signature': return (block.who ?? []).map((_w, i) => `who.${i}`);
    default: return [];
  }
}

const rest = (path: string) => path.slice(path.indexOf('.') + 1);

export function getText(block: Block, path: string): string {
  const b = block as unknown as Record<string, unknown>;
  if (path.startsWith('fields.')) {
    const [, i, part] = path.split('.');
    const field = (b.fields as Array<Record<string, string>> | undefined)?.[Number(i)];
    return field?.[part] ?? '';
  }
  if (path.startsWith('columns.')) return (b.columns as Array<{ id: string; label: string }> | undefined)?.find((c) => c.id === rest(path))?.label ?? '';
  if (path.startsWith('who.')) return (b.who as string[] | undefined)?.[Number(rest(path))] ?? '';
  if (typeof b[path] === 'string') return b[path] as string;
  // These print a standard wording until someone writes their own.
  const std = docStrings('en');
  if (block.type === 'totals') return { subtotalLabel: std.subtotal, taxLabel: std.tax, totalLabel: std.total }[path] ?? '';
  if (block.type === 'payment' && path === 'title') return std.payment;
  return block.type === 'qr' && path === 'caption' ? std.scan : '';
}

export function setText(block: Block, path: string, value: string): Block {
  if (path.startsWith('fields.') && block.type === 'details') {
    const [, i, part] = path.split('.');
    return { ...block, fields: block.fields.map((f, n) => (n === Number(i) ? { ...f, [part]: value } : f)) };
  }
  if (path.startsWith('columns.') && block.type === 'lineItems') return { ...block, columns: block.columns?.map((c) => (c.id === rest(path) ? { ...c, label: value } : c)) };
  if (path.startsWith('who.') && block.type === 'signature') return { ...block, who: block.who?.map((w, n) => (n === Number(rest(path)) ? value : w)) };
  return { ...block, [path]: value } as Block;
}

export const wordKey = (id: string, path: string) => `${id}:${path}`;

/** Standard labels read in either language by themselves. */
const isStandard = (text: string) => localizeLabel(text, docStrings('ar')) !== localizeLabel(text, docStrings('en'));

/** The script a text is written in; null for numbers, data and empty text. */
export function scriptOf(text: string): DocLanguage | null {
  const bare = text.replace(/\{\{[^}]*\}\}/g, '');
  if (/[؀-ۿ]/.test(bare)) return 'ar';
  return /[A-Za-z]/.test(bare) ? 'en' : null;
}

/** The piece with the wording of one language; the very same piece when nothing is written for it. */
function wordBlock(block: Block, own: Record<string, string>, other: Record<string, string>): Block {
  let out = block;
  for (const path of textPaths(block)) {
    const key = wordKey(block.id, path);
    const base = getText(block, path);
    const text = own[key] ?? (base ? undefined : other[key]);
    if (text !== undefined && text !== base) out = setText(out, path, text);
  }
  if (out.type === 'container') {
    const children = wordBlocks(out.children, own, other);
    if (children !== out.children) out = { ...out, children };
  }
  return out;
}

function wordBlocks(blocks: Block[], own: Record<string, string>, other: Record<string, string>): Block[] {
  const next = blocks.map((b) => wordBlock(b, own, other));
  return next.some((b, i) => b !== blocks[i]) ? next : blocks;
}

export function applyWords(blocks: Block[], words: InvoiceDoc['words'], language: DocLanguage): Block[] {
  if (!words) return blocks;
  return wordBlocks(blocks, words[language] ?? {}, words[language === 'ar' ? 'en' : 'ar'] ?? {});
}

export const hasWord = (doc: Pick<InvoiceDoc, 'words'>, language: DocLanguage, id: string, path: string): boolean =>
  doc.words?.[language]?.[wordKey(id, path)] !== undefined;

const mapBlock = (blocks: Block[], id: string, change: (block: Block) => Block): Block[] => blocks.map((b) => {
  if (b.id === id) return change(b);
  return b.type === 'container' ? { ...b, children: mapBlock(b.children, id, change) } : b;
});

const find = (blocks: Block[], id: string): Block | undefined => {
  for (const b of blocks) {
    if (b.id === id) return b;
    const inside = b.type === 'container' ? find(b.children, id) : undefined;
    if (inside) return inside;
  }
  return undefined;
};

/**
 * The design after writing `text` on the sheet while it shows one language.
 * Correcting a text in its own language changes it for both; a standard label,
 * or wording in the other script, gets a version for this language alone.
 * `start` is the design as it was when the writing began: where the text goes
 * is decided from it, so a word emptied on the way to a new one changes nothing.
 */
export function writeText(doc: InvoiceDoc, id: string, path: string, language: DocLanguage, text: string, start: InvoiceDoc = doc): InvoiceDoc {
  const now = find(doc.body, id);
  const before = find(start.body, id) ?? now;
  if (!now || !before) return doc;
  const key = wordKey(id, path);
  const other = language === 'ar' ? 'en' : 'ar';
  const base = getText(before, path);
  const strings = docStrings(language);
  const standard = isStandard(base);
  const otherHas = start.words?.[other]?.[key] !== undefined;
  const was = scriptOf(base);
  const is = scriptOf(text);
  const shared = start.words?.[language]?.[key] === undefined
    && !standard
    // A word the document would translate by itself ("Price") must print as it was typed.
    && localizeLabel(text, strings) === text && !isStandard(text)
    // An empty shared text would print the other language's wording here.
    && (text !== '' || !otherHas)
    && (base ? (is ? !was || was === is : (was ?? language) === language) : !otherHas);
  // The label's own word typed back: nothing of its own to keep.
  const plain = standard && localizeLabel(base, strings) === text;

  const value = shared ? text : base;
  const body = getText(now, path) === value ? doc.body : mapBlock(doc.body, id, (b) => setText(b, path, value));
  const { [key]: own, ...left } = doc.words?.[language] ?? {};
  const keep = !shared && !plain;
  if (keep ? own === text : own === undefined) return body === doc.body ? doc : { ...doc, body };
  const { [language]: _old, ...others } = doc.words ?? {};
  const mine = keep ? { ...left, [key]: text } : left;
  const words = Object.keys(mine).length ? { ...others, [language]: mine } : others;
  const { words: _words, ...rest } = doc;
  return Object.keys(words).length ? { ...rest, body, words } : { ...rest, body };
}

/**
 * Standard labels typed into a design ("Bill To", "Due date", "QUOTATION") read
 * in the document's language, with quote wording on a quotation. Text a person
 * wrote themselves, and every {{token}}, is left alone.
 */
export function localizeDocLabels(blocks: Block[], s: DocStrings, quote: boolean): Block[] {
  const L = (text: string) => localizeLabel(text, s, { quote });
  return blocks.map((block): Block => {
    switch (block.type) {
      case 'container':
        return { ...block, children: localizeDocLabels(block.children, s, quote) };
      case 'heading':
      case 'text':
        return { ...block, content: L(block.content) };
      case 'details':
        return { ...block, title: block.title ? L(block.title) : block.title, fields: block.fields.map((f) => ({ ...f, label: f.label ? L(f.label) : f.label })) };
      case 'lineItems':
        return block.columns ? { ...block, columns: block.columns.map((c) => ({ ...c, label: L(c.label) })) } : block;
      case 'payment':
        return block.title ? { ...block, title: L(block.title) } : block;
      default:
        return block;
    }
  });
}

/** Was this design made on the sheet (it has a look, or wording of its own for a language)? */
export const madeOnSheet = (doc: unknown): boolean => {
  const d = doc as Partial<InvoiceDoc> | undefined;
  return Boolean(d && typeof d === 'object' && !d.easy && (d.look || d.words));
};

/** A design made on the sheet with the wording of one language in its pieces; any other design as it is. */
export function inLanguage(doc: InvoiceDoc, language: DocLanguage, quote = false): InvoiceDoc {
  if (!madeOnSheet(doc)) return doc;
  const { words, ...rest } = doc;
  return { ...rest, body: applyWords(localizeDocLabels(doc.body, docStrings(language), quote), words, language) };
}
