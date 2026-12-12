import type { Client, Invoice, TemplateDocumentType } from '../types';
import type { DocExtras } from './tokens';
import type { DocLanguage } from './types';

/** An example document of each kind, to see a template filled in. */
export function sampleDocument(docType: TemplateDocumentType, language: DocLanguage, currency: string, opts: { pricesOnly?: boolean; notes?: string } = {}) {
  const ar = language === 'ar';
  const quote = docType === 'quote';
  const only = quote && Boolean(opts.pricesOnly);
  const goods = ar
    ? [['ديزل', 'طن', 700, 500], ['بيتومين 60/70', 'طن', 350, 1200], ['زيت أساس', 'طن', 910, 80]] as const
    : [['Diesel', 'MT', 700, 500], ['Bitumen 60/70', 'MT', 350, 1200], ['Base oil', 'MT', 910, 80]] as const;
  const now = new Date();
  return {
    invoice: {
      id: 'preview', companyId: 'preview', clientId: 'preview', invoiceNumber: quote ? 'QT-0007' : docType === 'delivery' ? 'DN-0007' : 'INV-0007',
      issueDate: now, dueDate: new Date(now.getTime() + 15 * 86_400_000), status: 'Sent', currency, taxRate: 5, total: 0, notes: opts.notes,
      lineItems: goods.map(([description, unit, unitPrice, quantity], i) => ({ itemType: 'Manual', sku: `A-${i + 1}`, description, unit, unitPrice, quantity: only ? 1 : quantity, amount: unitPrice * (only ? 1 : quantity), optional: only })),
    } as unknown as Invoice,
    client: { id: 'preview', name: ar ? 'شركة المثال للتجارة' : 'Example Trading LLC', address: ar ? 'مسقط، سلطنة عُمان' : 'Muscat, Sultanate of Oman', email: 'client@example.com' } as unknown as Client,
    fields: (ar
      ? { 'field.origin': 'سلطنة عُمان', 'field.delivery_terms': 'تسليم ميناء صحار', 'field.packaging': 'براميل حديد' }
      : { 'field.origin': 'Sultanate of Oman', 'field.delivery_terms': 'FOB Sohar Port', 'field.packaging': 'Steel drums' }) as Record<string, string>,
    extras: {
      'contact.name': { type: 'text', value: ar ? 'اسم المسؤول' : 'Contact name' },
      'owner.name': { type: 'text', value: ar ? 'اسم المندوب' : 'Salesperson name' },
    } as DocExtras,
  };
}
