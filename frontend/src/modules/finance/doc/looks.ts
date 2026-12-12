import type { Block, BlockStyle, DocLook, DocTheme, HeadingBlock, InvoiceDoc } from './types';

export const DOC_LOOKS: Array<{ look: DocLook; label: string; labelAr: string }> = [
  { look: 'simple', label: 'Simple', labelAr: 'بسيط' },
  { look: 'formal', label: 'Formal', labelAr: 'رسمي' },
  { look: 'band', label: 'Colour band', labelAr: 'شريط ملوّن' },
  { look: 'frame', label: 'Frame', labelAr: 'إطار' },
  { look: 'side', label: 'Side stripe', labelAr: 'شريط جانبي' },
  { look: 'calm', label: 'Calm', labelAr: 'هادئ' },
];

export const isDocLook = (value: unknown): value is DocLook => DOC_LOOKS.some((l) => l.look === value);

/** Looks that draw on the edge of every page. */
export const hasEdge = (look?: DocLook): look is 'frame' | 'side' => look === 'frame' || look === 'side';

function titleOf(look: DocLook, theme: DocTheme): { level: 1 | 2 | 3; style: BlockStyle } {
  switch (look) {
    case 'formal': return { level: 2, style: { align: 'center', padding: { bottom: 10 }, margin: { bottom: 14 }, border: { width: 2, color: theme.accentColor, sides: ['bottom'] } } };
    case 'band': return { level: 2, style: { background: theme.primaryColor, color: '#ffffff', borderRadius: 4, padding: { top: 12, right: 16, bottom: 12, left: 16 }, margin: { bottom: 16 } } };
    case 'frame': return { level: 1, style: { align: 'center', margin: { bottom: 16 } } };
    case 'calm': return { level: 1, style: { fontWeight: 500, color: '#16202b', margin: { bottom: 12 } } };
    default: return { level: 1, style: { margin: { bottom: 12 } } };
  }
}

/** The size a look gives the title, for the toolbar's bigger and smaller. */
export const lookTitleLevel = (look: DocLook): 1 | 2 | 3 => (look === 'formal' || look === 'band' ? 2 : 1);

/** The pieces dressed in the design's look. What a person set on the title themselves (size, colour…) wins. */
export function applyLook(doc: InvoiceDoc): Block[] {
  const look = doc.look;
  if (!look) return doc.body;
  const centred = look === 'formal' || look === 'frame';
  const dress = (block: Block, brand = false): Block => {
    if (block.type === 'heading' && block.role === 'title') {
      const title = titleOf(look, doc.theme);
      return { ...block, level: title.level, style: { ...title.style, ...block.style } };
    }
    if (block.type === 'lineItems') return { ...block, plainHead: look !== 'formal' && look !== 'band', calmHead: look === 'calm' };
    if (block.type === 'container') {
      const own = brand || block.role === 'brand';
      const children = block.children.map((child) => dress(child, own));
      return { ...block, children, ...(own && centred ? { style: { align: 'center' as const, ...block.style } } : {}) };
    }
    if (brand && centred && block.type === 'image') return { ...block, style: { align: 'center', ...block.style } };
    return block;
  };
  return doc.body.map((block) => dress(block));
}

/** The piece a look dresses as the title: the marked one, else the first heading not inside a coloured box. */
function findTitle(blocks: Block[], coloured = false): HeadingBlock | undefined {
  for (const block of blocks) {
    if (block.type === 'heading' && !coloured) return block;
    const inside = block.type === 'container' ? findTitle(block.children, coloured || Boolean(block.style?.background)) : undefined;
    if (inside) return inside;
  }
  return undefined;
}

const marked = (blocks: Block[]): boolean => blocks.some((b) => (b.type === 'heading' && b.role === 'title') || (b.type === 'container' && marked(b.children)));

/** Choose a look, or none to print the design as it was drawn. Nothing written is lost either way. */
export function chooseLook(doc: InvoiceDoc, look: DocLook | undefined): InvoiceDoc {
  const swap = (blocks: Block[], change: (b: HeadingBlock) => Block): Block[] => blocks.map((b) => (
    b.type === 'container' ? { ...b, children: swap(b.children, change) } : b.type === 'heading' ? change(b) : b
  ));
  if (!look) {
    const { look: _look, ...plain } = doc;
    return { ...plain, body: swap(doc.body, (b) => {
      if (!b.drawn) return b;
      const { drawn, role: _role, style, ...title } = b;
      return { ...title, level: drawn.level, style: { ...drawn.style, ...style } };
    }) };
  }
  const title = marked(doc.body) ? undefined : findTitle(doc.body);
  return {
    ...doc,
    look,
    body: title ? swap(doc.body, (b) => {
      if (b.id !== title.id) return b;
      const { style, ...plain } = b;
      return { ...plain, role: 'title', drawn: { level: b.level, ...(style ? { style } : {}) } };
    }) : doc.body,
  };
}
