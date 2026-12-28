import type { Block } from './types';

const TOKEN = '{{invoice.poNumber}}';

/**
 * Clients ask for their order number on the invoice, and designs made before the
 * field existed have no place for it. When an invoice carries one, it prints
 * under the dates; a design that places the number itself is left as designed.
 */
export function withLpoRow(body: Block[], poNumber: string | undefined, label: string): Block[] {
  if (!poNumber || /\{\{\s*invoice\.poNumber\s*\}\}/.test(JSON.stringify(body))) return body;
  let placed = false;
  const place = (blocks: Block[], token: RegExp): Block[] => blocks.map((block) => {
    if (placed) return block;
    if (block.type === 'details') {
      const at = block.fields.findIndex((f) => token.test(f.value));
      if (at < 0) return block;
      placed = true;
      return { ...block, fields: [...block.fields.slice(0, at + 1), { label, value: TOKEN }, ...block.fields.slice(at + 1)] };
    }
    if (block.type === 'container') return { ...block, children: place(block.children, token) };
    return block;
  });
  for (const token of [/invoice\.dueDate/, /invoice\.issueDate|doc\.date/]) {
    const next = place(body, token);
    if (placed) return next;
  }
  const items = body.findIndex((b) => b.type === 'lineItems');
  const at = items < 0 ? body.length : items;
  return [...body.slice(0, at), { id: 'lpo-row', type: 'text', content: `${label}: ${TOKEN}`, style: { fontSize: 14 } }, ...body.slice(at)];
}
