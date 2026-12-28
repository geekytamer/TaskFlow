import type { Company } from '@/modules/companies/types';
import type { Client, Invoice, TemplateDocumentType } from '../types';
import { getCurrentLocale } from '@/lib/locale';
import { docStrings, localizeLabel, localizeStatus } from './strings';
import { displayName } from '@/lib/display-name';
import type { Block, DocLanguage, InvoiceDoc, RichNode } from './types';
import { applyWords } from './words';
import { commonFieldName, isWrittenKind } from './written-kinds';
import { countedLines, isPriceList, optionalTotal } from './quote-lines';
import { discountTotals } from '@/lib/discount';

/** Record data beyond the invoice shape, keyed by final token name (spec 2026-11-19 §4.3). */
export type DocExtras = Record<string, { type: 'text' | 'date'; value: string }>;

const isArabic = (locale: string) => locale.toLowerCase().startsWith('ar');

export interface DocDataContext {
  invoice: Invoice;
  client?: Client | null;
  company?: Company | null;
  subtotal: number;
  taxAmount: number;
  total: number;
  /** Formats a numeric amount in the invoice currency. */
  formatMoney: (value: number) => string;
  /**
   * Money as readable text with the document currency. Only the newer tokens
   * (line1.*) use it; the older ones keep printing through formatMoney so
   * existing documents come out exactly as before.
   */
  formatMoneyText?: (value: number) => string;
  publicUrl: string;
  /** Values typed when a document was created, keyed `field.<name>` (and `document.notes`). */
  fields?: Record<string, string>;
  /** The document's own language for dates; unset follows the interface. */
  locale?: string;
  /** Quote data and other kind fields, by token name ("contact.name", "fields.validUntil"). */
  extras?: DocExtras;
  /** Text written for this document, by slot. */
  content?: Record<string, RichNode | string>;
}

const fmtDate = (d?: Date, locale?: string) =>
  d
    ? new Date(d).toLocaleDateString(locale || getCurrentLocale(), { year: 'numeric', month: 'short', day: 'numeric' })
    : '';

/** Available binding tokens shown in the editor's data picker. */
export const TOKEN_GROUPS: { group: string; tokens: { token: string; label: string }[] }[] = [
  {
    group: 'Invoice',
    tokens: [
      { token: 'invoice.number', label: 'Invoice number' },
      { token: 'invoice.status', label: 'Status' },
      { token: 'invoice.issueDate', label: 'Issue date' },
      { token: 'invoice.dueDate', label: 'Due date' },
      { token: 'invoice.poNumber', label: 'Client LPO number' },
      { token: 'invoice.currency', label: 'Currency' },
      { token: 'invoice.subtotal', label: 'Subtotal' },
      { token: 'invoice.tax', label: 'Tax amount' },
      { token: 'invoice.total', label: 'Total' },
      { token: 'invoice.notes', label: 'Notes' },
    ],
  },
  {
    group: 'Client',
    tokens: [
      { token: 'client.name', label: 'Client name' },
      { token: 'client.address', label: 'Client address' },
      { token: 'client.email', label: 'Client email' },
    ],
  },
  {
    group: 'Company',
    tokens: [
      { token: 'company.name', label: 'Company name' },
      { token: 'company.address', label: 'Company address' },
    ],
  },
];

export const GENERIC_TOKEN_GROUPS: typeof TOKEN_GROUPS = [
  {
    group: 'Document',
    tokens: [
      { token: 'document.number', label: 'Document number' },
      { token: 'document.date', label: 'Document date' },
      { token: 'document.status', label: 'Status' },
      { token: 'document.notes', label: 'Notes' },
    ],
  },
  ...TOKEN_GROUPS.filter((group) => group.group !== 'Invoice'),
  {
    // Any {{field.<name>}} in a template becomes a box to fill in when a
    // document is created from it. These are common ones; the designer can
    // type any other name the same way.
    group: 'Filled in per document',
    tokens: [
      { token: 'field.recipient', label: 'Recipient' },
      { token: 'field.subject', label: 'Subject' },
      { token: 'field.reference', label: 'Reference' },
      { token: 'field.date', label: 'Date' },
      { token: 'field.amount', label: 'Amount' },
      { token: 'field.body', label: 'Body text' },
    ],
  },
];

const FIELD_TOKEN = /\{\{\s*(field\.[\w.]+)\s*\}\}/g;

/** The fill-in fields a template asks for, in the order they first appear. */
export function templateFields(doc: unknown): string[] {
  const seen = new Set<string>();
  const text = JSON.stringify(doc ?? '');
  for (const match of text.matchAll(FIELD_TOKEN)) seen.add(match[1]);
  return [...seen];
}

/** Slot blocks a template uses, in order of first appearance, worded for one language when it is given. */
export function templateSlots(doc: unknown, language?: DocLanguage): Array<{ slot: string; title?: string; fallback?: unknown }> {
  const out: Array<{ slot: string; title?: string; fallback?: unknown }> = [];
  const walk = (blocks: unknown) => {
    if (!Array.isArray(blocks)) return;
    for (const block of blocks as any[]) {
      if (block?.type === 'slot' && typeof block.slot === 'string' && !out.some((o) => o.slot === block.slot)) {
        out.push({ slot: block.slot, title: block.title, fallback: block.fallback });
      }
      walk(block?.children);
    }
  };
  const { body, words } = (doc ?? {}) as Partial<InvoiceDoc>;
  walk(language && words && Array.isArray(body) ? applyWords(body as Block[], words, language) : body);
  return out;
}

const AR_TOKEN_LABELS: Record<string, string> = {
  Invoice: 'الفاتورة', 'Invoice number': 'رقم الفاتورة', 'Issue date': 'تاريخ الإصدار', 'Due date': 'تاريخ الاستحقاق', 'Client LPO number': 'رقم أمر الشراء (LPO)', Currency: 'العملة',
  Subtotal: 'المجموع قبل الضريبة', 'Tax amount': 'مبلغ الضريبة', Total: 'الإجمالي',
  Document: 'المستند', Client: 'العميل', Company: 'الشركة', 'Filled in per document': 'يُملأ لكل مستند',
  'Document number': 'رقم المستند', 'Document date': 'تاريخ المستند', Status: 'الحالة', Notes: 'الملاحظات',
  'Client name': 'اسم العميل', 'Client address': 'عنوان العميل', 'Client email': 'بريد العميل',
  'Company name': 'اسم الشركة', 'Company address': 'عنوان الشركة',
  Recipient: 'المستلم', Subject: 'الموضوع', Reference: 'المرجع', Date: 'التاريخ', Amount: 'المبلغ', 'Body text': 'نص المستند',
  Quotation: 'عرض السعر', 'Valid until': 'صالح حتى', Salesperson: 'مسؤول المبيعات', 'Salesperson email': 'بريد مسؤول المبيعات',
  'Contact person': 'الشخص المسؤول', 'Contact phone': 'هاتف المسؤول', 'Client phone': 'هاتف العميل',
  'Client tax number': 'الرقم الضريبي للعميل', 'Total discount': 'إجمالي الخصم', 'Optional extras total': 'إجمالي الإضافات الاختيارية',
  Validity: 'مدة الصلاحية', 'Salesperson title': 'المسمى الوظيفي لمسؤول المبيعات',
  'First line: description': 'البند الأول: الوصف', 'First line: quantity': 'البند الأول: الكمية', 'First line: unit': 'البند الأول: الوحدة',
  'First line: unit price': 'البند الأول: سعر الوحدة', 'First line: amount': 'البند الأول: المبلغ',
};

/** Quote data in the designer's picker (quote templates only). */
export const QUOTE_TOKEN_GROUP: (typeof TOKEN_GROUPS)[number] = {
  group: 'Quotation',
  tokens: [
    { token: 'fields.validUntil', label: 'Valid until' },
    { token: 'fields.validity', label: 'Validity' },
    { token: 'owner.name', label: 'Salesperson' },
    { token: 'owner.email', label: 'Salesperson email' },
    { token: 'owner.title', label: 'Salesperson title' },
    { token: 'contact.name', label: 'Contact person' },
    { token: 'contact.phone', label: 'Contact phone' },
    { token: 'to.phone', label: 'Client phone' },
    { token: 'to.taxId', label: 'Client tax number' },
    { token: 'doc.discount', label: 'Total discount' },
    { token: 'doc.optionalTotal', label: 'Optional extras total' },
    { token: 'line1.description', label: 'First line: description' },
    { token: 'line1.quantity', label: 'First line: quantity' },
    { token: 'line1.unit', label: 'First line: unit' },
    { token: 'line1.unitPrice', label: 'First line: unit price' },
    { token: 'line1.amount', label: 'First line: amount' },
  ],
};
export const quoteTokenGroups = (base: typeof TOKEN_GROUPS): typeof TOKEN_GROUPS => [...base, QUOTE_TOKEN_GROUP];

type Pair = [token: string, en: string, ar: string];

/** What can be put into the wording of one kind of document, by plain names (template editor). */
export function sheetTokenGroups(docType: TemplateDocumentType, language: string): typeof TOKEN_GROUPS {
  const ar = language === 'ar';
  const quote = docType === 'quote';
  const bill = docType === 'bill';
  const money = docType !== 'delivery';
  const group = (en: string, arabic: string, pairs: Pair[]) => ({ group: ar ? arabic : en, tokens: pairs.map(([token, e, a]) => ({ token, label: ar ? a : e })) });
  const company = group('Our company', 'شركتنا', [
    ['company.name', 'Company name', 'اسم الشركة'],
    ['company.address', 'Company address', 'عنوان الشركة'],
    ['company.phone', 'Company phone', 'هاتف الشركة'],
    ['company.email', 'Company email', 'بريد الشركة'],
  ]);
  if (isWrittenKind(docType)) {
    return [
      group('Document', 'المستند', [
        ['document.date', 'Document date', 'تاريخ المستند'],
        ['document.number', 'Document title', 'عنوان المستند'],
        ['document.notes', 'The text of the document', 'نص المستند'],
      ]),
      group('Client', 'العميل', [
        ['client.name', 'Client name', 'اسم العميل'],
        ['client.address', 'Client address', 'عنوان العميل'],
        ['client.email', 'Client email', 'بريد العميل'],
      ]),
      company,
    ];
  }
  const number: Pair = quote ? ['invoice.number', 'Quotation number', 'رقم العرض']
    : docType === 'delivery' ? ['invoice.number', 'Delivery number', 'رقم السند']
      : bill ? ['invoice.number', 'Bill number', 'رقم فاتورة المورّد'] : ['invoice.number', 'Invoice number', 'رقم الفاتورة'];
  return [
    bill ? group('Supplier', 'المورّد', [
      ['client.name', 'Supplier name', 'اسم المورّد'],
      ['client.address', 'Supplier address', 'عنوان المورّد'],
      ['client.email', 'Supplier email', 'بريد المورّد'],
    ]) : group('Client', 'العميل', [
      ['client.name', 'Client name', 'اسم العميل'],
      ...(quote ? [['contact.name', 'Contact person', 'اسم المسؤول'], ['contact.phone', 'Contact phone', 'هاتف المسؤول'], ['to.phone', 'Client phone', 'هاتف العميل'], ['to.taxId', 'Client tax number', 'الرقم الضريبي للعميل']] as Pair[] : []),
      ['client.address', 'Client address', 'عنوان العميل'],
      ['client.email', 'Client email', 'بريد العميل'],
    ]),
    group(quote ? 'Quotation' : docType === 'delivery' ? 'Delivery note' : bill ? 'Bill' : 'Invoice', quote ? 'عرض السعر' : docType === 'delivery' ? 'سند التسليم' : 'الفاتورة', [
      number,
      ['invoice.issueDate', 'Issue date', 'تاريخ الإصدار'],
      ...(money ? [quote ? ['invoice.dueDate', 'Valid until', 'صالح حتى'] : ['invoice.dueDate', 'Due date', 'تاريخ الاستحقاق']] as Pair[] : []),
      ...(docType === 'invoice' ? [['invoice.poNumber', 'Client LPO number', 'رقم أمر الشراء (LPO)']] as Pair[] : []),
      ...(quote ? [['fields.validity', 'Validity in days', 'مدة العرض بالأيام'], ['owner.name', 'Salesperson', 'مندوب المبيعات'], ['owner.title', 'Salesperson title', 'وظيفة المندوب'], ['owner.email', 'Salesperson email', 'بريد المندوب']] as Pair[] : []),
      ...(money ? [['invoice.currency', 'Currency', 'العملة'], ['invoice.subtotal', 'Subtotal', 'المجموع قبل الضريبة'], ['invoice.tax', 'Tax', 'الضريبة'], ['invoice.total', 'Total', 'الإجمالي']] as Pair[] : []),
      ['invoice.notes', 'Notes', 'الملاحظات'],
    ]),
    company,
  ];
}

/** Other names the ready designs use for the same data. */
const SAME_TOKEN: Record<string, string> = { 'doc.number': 'invoice.number', 'doc.date': 'invoice.issueDate', 'to.name': 'client.name', 'fields.validUntil': 'invoice.dueDate' };

/** The plain name a piece of data is shown by on the sheet. */
export function tokenName(given: string, docType: TemplateDocumentType, language: string, fieldLabels?: Record<string, string>): string {
  const token = SAME_TOKEN[given] ?? given;
  if (fieldLabels?.[given]) return fieldLabels[given];
  if (token.startsWith('field.')) return commonFieldName(token, language) ?? localizeLabel(fieldLabel(token), docStrings(language));
  const groups = [...sheetTokenGroups(docType, language), ...localizedTokenGroups([...GENERIC_TOKEN_GROUPS, ...TOKEN_GROUPS, QUOTE_TOKEN_GROUP], language)];
  return groups.flatMap((g) => g.tokens).find((t) => t.token === token)?.label ?? token;
}

/** Token groups with their labels in the reader's language. */
export function localizedTokenGroups(groups: typeof TOKEN_GROUPS, language: string): typeof TOKEN_GROUPS {
  const tr = (label: string) => (language === 'ar' ? AR_TOKEN_LABELS[label] ?? label : label);
  return groups.map((group) => ({ group: tr(group.group), tokens: group.tokens.map((t) => ({ ...t, label: tr(t.label) })) }));
}

/**
 * What a fill-in field shows when it was never filled in. Certificates made
 * before fill-in fields existed printed the client's name and a fixed line;
 * they keep doing so.
 */
const FIELD_FALLBACKS: Record<string, (ctx: DocDataContext) => string> = {
  'field.recipient': (ctx) => ctx.client?.name || '',
  'field.achievement': () => 'For outstanding achievement and completion.',
};

/** "field.contract_start" → "Contract start". */
export function fieldLabel(token: string): string {
  const name = token.replace(/^field\./, '').replace(/[._]+/g, ' ').trim();
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : token;
}

/** Whole days from issue to valid-until, as "15 days" / "15 يومًا"; empty when a date is missing. */
function validityText(ctx: DocDataContext): string {
  const from = ctx.invoice.issueDate ? new Date(ctx.invoice.issueDate).getTime() : NaN;
  const to = ctx.invoice.dueDate ? new Date(ctx.invoice.dueDate).getTime() : NaN;
  if (!Number.isFinite(from) || !Number.isFinite(to)) return '';
  const days = Math.round((to - from) / 86_400_000);
  if (days < 0) return '';
  if (!isArabic(ctx.locale ?? getCurrentLocale())) return `${days} ${days === 1 ? 'day' : 'days'}`;
  if (days === 1) return 'يوم واحد';
  if (days === 2) return 'يومان';
  return `${days} ${days >= 3 && days <= 10 ? 'أيام' : 'يومًا'}`;
}

/** The first priced line of a quote (sections and optional lines do not count). */
function firstLineToken(key: string, ctx: DocDataContext): string {
  const line = countedLines(ctx.invoice.lineItems || [])[0];
  if (!line) return '';
  const money = ctx.formatMoneyText ?? ctx.formatMoney;
  switch (key) {
    case 'description': return (isArabic(ctx.locale ?? getCurrentLocale()) ? line.descriptionAr : line.descriptionEn) || line.description || '';
    // Grouped like the sample sheet (12,000), Latin digits in both languages.
    case 'quantity': return Number(line.quantity || 0).toLocaleString('en-US', { maximumFractionDigits: 4 });
    case 'unit': return line.unit || '';
    case 'unitPrice': return money(Number(line.unitPrice) || 0);
    case 'amount': return money(Number(line.amount) || 0);
    default: return '';
  }
}

/** Sums a price list does not have; a printed 0 would read as a free offer. */
const SUM_TOKENS = new Set(['invoice.subtotal', 'invoice.tax', 'invoice.total', 'doc.total', 'doc.discount', 'doc.optionalTotal']);

export function resolveToken(token: string, ctx: DocDataContext): string {
  const { invoice, client, company } = ctx;
  if (SUM_TOKENS.has(token.trim()) && isPriceList(invoice.lineItems || [])) return '';
  switch (token.trim()) {
    case 'document.number':
    case 'invoice.number': return invoice.invoiceNumber || '';
    case 'document.status':
    case 'invoice.status': return localizeStatus(invoice.status || '', ctx.locale);
    case 'document.date':
    case 'invoice.issueDate': return fmtDate(invoice.issueDate, ctx.locale);
    case 'invoice.dueDate': return fmtDate(invoice.dueDate, ctx.locale);
    case 'invoice.poNumber': return invoice.clientPoNumber || '';
    case 'invoice.currency': return invoice.currency || 'USD';
    case 'invoice.subtotal': return ctx.formatMoney(ctx.subtotal);
    case 'invoice.tax': return ctx.formatMoney(ctx.taxAmount);
    case 'invoice.total': return ctx.formatMoney(ctx.total);
    case 'document.notes':
    case 'invoice.notes':
      // Notes may themselves use variables ("Dear {{field.recipient}}"); one
      // pass only, so a note can never expand itself.
      return (invoice.notes || '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, inner) =>
        /^(document|invoice)\.notes$/.test(String(inner)) ? '' : resolveToken(String(inner), ctx));
    // A two-language client prints in the document's language (spec 2026-11-10).
    case 'client.name': return client ? displayName(client, isArabic(ctx.locale ?? getCurrentLocale()) ? 'ar' : 'en') : '';
    case 'client.address': return client?.address || '';
    case 'client.email': return client?.email || '';
    case 'company.name': return company?.name || '';
    case 'company.address': return company?.address || '';
    case 'company.phone': return company?.phone || '';
    case 'company.email': return company?.email || '';
    case 'today': return fmtDate(new Date(), ctx.locale);
    case 'doc.number': return invoice.invoiceNumber || '';
    case 'doc.date': return fmtDate(invoice.issueDate, ctx.locale);
    case 'doc.status': return localizeStatus(invoice.status || '', ctx.locale);
    case 'doc.currency': return invoice.currency || 'USD';
    case 'doc.total': return ctx.formatMoney(ctx.total);
    case 'doc.discount': return ctx.formatMoney(discountTotals(countedLines(invoice.lineItems || [])).discount);
    case 'doc.optionalTotal': return ctx.formatMoney(optionalTotal(invoice.lineItems || []));
    case 'fields.validity': return validityText(ctx);
    case 'line1.description':
    case 'line1.quantity':
    case 'line1.unit':
    case 'line1.unitPrice':
    case 'line1.amount': return firstLineToken(token.trim().slice(6), ctx);
    case 'to.name': return resolveToken('client.name', ctx);
    case 'to.address': return client?.address || '';
    case 'to.email': return client?.email || '';
    case 'from.name': return company?.name || '';
    case 'from.address': return company?.address || '';
    default: {
      const key = token.trim();
      if (key.startsWith('field.')) {
        const own = Object.prototype.hasOwnProperty.call(ctx.fields ?? {}, key) ? ctx.fields![key] : '';
        const fallback = Object.prototype.hasOwnProperty.call(FIELD_FALLBACKS, key) ? FIELD_FALLBACKS[key](ctx) : '';
        if (own || fallback) return own || fallback;
      }
      const extra = Object.prototype.hasOwnProperty.call(ctx.extras ?? {}, key) ? ctx.extras![key] : undefined;
      if (typeof extra?.value !== 'string') return '';
      return extra.type === 'date' ? fmtDate(new Date(extra.value), ctx.locale) : extra.value;
    }
  }
}

/** Replaces every {{token}} in a string with its resolved value. */
export function resolveTokens(text: string, ctx: DocDataContext): string {
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, token) => resolveToken(String(token), ctx));
}
