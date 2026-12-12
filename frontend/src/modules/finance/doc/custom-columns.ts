import type { InvoiceColumn, InvoiceTemplate } from '../types';
import type { Block, InvoiceDoc } from './types';

/** The columns a template adds of its own, filled in on each line: from its settings and from the table on its sheet. */
export function customColumnsOf(template?: Pick<InvoiceTemplate, 'columns' | 'doc'>): InvoiceColumn[] {
  const out = new Map<string, InvoiceColumn>();
  const add = (columns?: InvoiceColumn[]) => (columns ?? []).forEach((c) => { if (c.key === 'custom' && c.visible) out.set(c.id, c); });
  const walk = (blocks: Block[]) => blocks.forEach((b) => {
    if (b.type === 'lineItems') add(b.columns);
    if (b.type === 'container') walk(b.children);
  });
  add(template?.columns);
  const body = (template?.doc as InvoiceDoc | undefined)?.body;
  if (Array.isArray(body)) walk(body);
  return [...out.values()];
}
