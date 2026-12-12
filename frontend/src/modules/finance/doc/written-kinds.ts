import type { TemplateDocumentType } from '../types';

/** Documents written one by one from a template, rather than printed from a record. Each is in one language. */
const WRITTEN: TemplateDocumentType[] = ['letter', 'memo', 'certificate', 'statement', 'custom'];
export const isWrittenKind = (docType?: string): boolean => WRITTEN.includes(docType as TemplateDocumentType);

/** Boxes the ready templates ask to be filled in, by plain names. */
export const COMMON_FIELDS: Array<[token: string, en: string, ar: string]> = [
  ['field.subject', 'Subject', 'الموضوع'],
  ['field.recipient', 'Recipient', 'المستلم'],
  ['field.reference', 'Reference', 'المرجع'],
  ['field.date', 'Date', 'التاريخ'],
  ['field.amount', 'Amount', 'المبلغ'],
  ['field.title', 'Title', 'العنوان'],
  ['field.to', 'To', 'إلى'],
  ['field.from', 'From', 'من'],
  ['field.achievement', 'Reason', 'سبب التكريم'],
  ['field.reason', 'Reason', 'سبب التكريم'],
  ['field.course', 'Course', 'اسم الدورة'],
  ['field.period_from', 'From date', 'من تاريخ'],
  ['field.period_to', 'To date', 'إلى تاريخ'],
  ['field.opening_balance', 'Opening balance', 'الرصيد السابق'],
  ['field.invoiced', 'Invoices in the period', 'فواتير الفترة'],
  ['field.paid', 'Payments received', 'المدفوع'],
  ['field.balance', 'Balance due', 'الرصيد المستحق'],
];

export function commonFieldName(token: string, language: string): string | undefined {
  const found = COMMON_FIELDS.find(([t]) => t === token);
  return found && (language === 'ar' ? found[2] : found[1]);
}
