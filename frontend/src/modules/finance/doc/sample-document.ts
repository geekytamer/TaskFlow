import type { Client, Invoice, TemplateDocumentType } from '../types';
import type { DocExtras } from './tokens';
import type { DocLanguage } from './types';
import { isWrittenKind } from './written-kinds';

const sampleClient = (ar: boolean) => ({ id: 'preview', name: ar ? 'شركة المثال للتجارة' : 'Example Trading LLC', address: ar ? 'مسقط، سلطنة عُمان' : 'Muscat, Sultanate of Oman', email: 'client@example.com' }) as unknown as Client;

const WRITTEN_AR: Record<string, string> = {
  'field.subject': 'إنجاز المرحلة الأولى', 'field.recipient': 'سالم بن أحمد', 'field.achievement': 'جهوده المتميزة خلال العام', 'field.reason': 'جهوده المتميزة خلال العام', 'field.course': 'دورة السلامة المهنية',
  'field.to': 'جميع الموظفين', 'field.from': 'الإدارة', 'field.title': 'عنوان المستند', 'field.period_from': '١ يناير', 'field.period_to': '٣١ مارس',
  'field.opening_balance': '1,200.000', 'field.invoiced': '3,500.000', 'field.paid': '4,000.000', 'field.balance': '700.000',
};
const WRITTEN_EN: Record<string, string> = {
  'field.subject': 'First stage completed', 'field.recipient': 'Salim Ahmed', 'field.achievement': 'outstanding work during the year', 'field.reason': 'outstanding work during the year', 'field.course': 'Occupational safety course',
  'field.to': 'All staff', 'field.from': 'Management', 'field.title': 'Title of the document', 'field.period_from': '1 January', 'field.period_to': '31 March',
  'field.opening_balance': '1,200.000', 'field.invoiced': '3,500.000', 'field.paid': '4,000.000', 'field.balance': '700.000',
};

/** An example document of each kind, to see a template filled in. */
export function sampleDocument(docType: TemplateDocumentType, language: DocLanguage, currency: string, opts: { pricesOnly?: boolean; notes?: string } = {}) {
  const ar = language === 'ar';
  const quote = docType === 'quote';
  const only = quote && Boolean(opts.pricesOnly);
  const goods = ar
    ? [['ديزل', 'طن', 700, 500], ['بيتومين 60/70', 'طن', 350, 1200], ['زيت أساس', 'طن', 910, 80]] as const
    : [['Diesel', 'MT', 700, 500], ['Bitumen 60/70', 'MT', 350, 1200], ['Base oil', 'MT', 910, 80]] as const;
  const now = new Date();
  if (isWrittenKind(docType)) {
    const text = ar
      ? 'نشكركم على ثقتكم بنا، ونود إفادتكم بأننا أنجزنا المرحلة الأولى من العمل حسب الخطة المتفق عليها.\n\nنأمل التكرم بالاطلاع وإبلاغنا بأي ملاحظات خلال أسبوع.'
      : 'Thank you for your trust. We are pleased to inform you that the first stage of the work was completed as planned.\n\nPlease review it and send us any remarks within a week.';
    const titles: Partial<Record<TemplateDocumentType, [string, string]>> = { letter: ['Business letter', 'خطاب رسمي'], memo: ['Internal memo', 'مذكرة داخلية'], certificate: ['Certificate', 'شهادة'], statement: ['Account statement', 'كشف حساب'], custom: ['Document', 'مستند'] };
    const [en, arabic] = titles[docType] ?? ['Document', 'مستند'];
    return {
      // These have no lines and no amounts of their own.
      invoice: { id: 'preview', companyId: 'preview', clientId: 'preview', invoiceNumber: ar ? arabic : en, issueDate: now, dueDate: now, status: 'Sent', currency, taxRate: 0, total: 0, notes: opts.notes ?? text, lineItems: [] } as unknown as Invoice,
      client: sampleClient(ar),
      fields: (ar ? WRITTEN_AR : WRITTEN_EN) as Record<string, string>,
      extras: {} as DocExtras,
    };
  }
  return {
    invoice: {
      id: 'preview', companyId: 'preview', clientId: 'preview', invoiceNumber: quote ? 'QT-0007' : docType === 'delivery' ? 'DN-0007' : docType === 'bill' ? 'BILL-0007' : 'INV-0007',
      issueDate: now, dueDate: new Date(now.getTime() + 15 * 86_400_000), status: 'Sent', currency, taxRate: 5, total: 0, notes: opts.notes,
      lineItems: goods.map(([description, unit, unitPrice, quantity], i) => ({ itemType: 'Manual', sku: `A-${i + 1}`, description, unit, unitPrice, quantity: only ? 1 : quantity, amount: unitPrice * (only ? 1 : quantity), optional: only })),
    } as unknown as Invoice,
    client: sampleClient(ar),
    fields: (ar
      ? { 'field.origin': 'سلطنة عُمان', 'field.delivery_terms': 'تسليم ميناء صحار', 'field.packaging': 'براميل حديد' }
      : { 'field.origin': 'Sultanate of Oman', 'field.delivery_terms': 'FOB Sohar Port', 'field.packaging': 'Steel drums' }) as Record<string, string>,
    extras: {
      'contact.name': { type: 'text', value: ar ? 'اسم المسؤول' : 'Contact name' },
      'owner.name': { type: 'text', value: ar ? 'اسم المندوب' : 'Salesperson name' },
    } as DocExtras,
  };
}
