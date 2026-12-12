import type { InvoiceTemplate } from '../types';
import type { Block, InvoiceDoc } from './types';
import { templateToDoc } from './template-to-doc';
import { tradeQuotationDoc } from './trade-quotation';

/** A sales proposal (quotes only): heading, intro, scope, priced table with sections and extras, terms, acceptance. */
export function proposalDoc(template?: InvoiceTemplate): InvoiceDoc {
  const base = templateToDoc({ ...(template ?? ({} as InvoiceTemplate)), docType: 'quote' });
  const header = base.body.filter((b) => b.type === 'image' || b.type === 'container').slice(0, 1);
  const body: Block[] = [
    ...header,
    { id: 'p-title', type: 'heading', level: 1, content: 'QUOTATION', style: { margin: { top: 12, bottom: 4 } } },
    { id: 'p-meta', type: 'details', fields: [
      { label: 'Quotation no.', value: '{{doc.number}}' },
      { label: 'Issue date', value: '{{doc.date}}' },
      { label: 'Valid until', value: '{{fields.validUntil}}' },
      { label: 'Prepared for', value: '{{to.name}}' },
      { label: 'Attention', value: '{{contact.name}}' },
      { label: 'Prepared by', value: '{{owner.name}}' },
    ], style: { margin: { bottom: 16 } } },
    { id: 'p-intro', type: 'slot', slot: 'intro', fallback: 'Thank you for the opportunity. Please find our offer below.', style: { margin: { bottom: 12 } } },
    { id: 'p-scope', type: 'slot', slot: 'scope', title: 'Scope of work', fallback: '', style: { margin: { bottom: 12 } } },
    { id: 'p-lines', type: 'lineItems', columns: [
      { id: 'c-index', key: 'index', label: '#', visible: true, width: 6, align: 'left' },
      { id: 'c-desc', key: 'description', label: 'Description', visible: true, width: 46, align: 'left' },
      { id: 'c-unit', key: 'unit', label: 'Unit of measure', visible: true, width: 10, align: 'left' },
      { id: 'c-qty', key: 'quantity', label: 'Qty', visible: true, width: 10, align: 'right' },
      { id: 'c-price', key: 'unitPrice', label: 'Unit price', visible: true, width: 14, align: 'right' },
      { id: 'c-amount', key: 'amount', label: 'Amount', visible: true, width: 14, align: 'right' },
    ] },
    { id: 'p-totals', type: 'totals', style: { margin: { top: 12 } } },
    { id: 'p-terms', type: 'slot', slot: 'terms', title: 'Terms', fallback: template?.terms || 'Prices are valid until the date above.', style: { margin: { top: 20 } } },
    { id: 'p-notes', type: 'text', content: '{{invoice.notes}}', visibleWhen: 'hasNotes', style: { margin: { top: 12 } } },
    { id: 'p-accept', type: 'container', layout: 'row', gap: 32, style: { margin: { top: 32 } }, children: [
      { id: 'p-accept-text', type: 'text', content: 'Accepted by: ____________________   Date: ____________' },
      { id: 'p-sign', type: 'signature' },
    ] },
    { id: 'p-qr', type: 'qr', style: { align: 'center', margin: { top: 24 } } },
  ];
  return { ...base, body };
}

/** Full designs a quotation template can start from, beside the usual one. */
export const QUOTE_DESIGNS: Record<string, (template?: InvoiceTemplate) => InvoiceDoc> = { proposal: proposalDoc, trade: tradeQuotationDoc };
