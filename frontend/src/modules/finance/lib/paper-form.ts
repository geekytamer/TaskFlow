import type { VatTreatment } from '@/lib/vat';

/** A supplier bill or receipt as the server read it (backend/src/finance/paper-checks.ts). */
export type PaperField = 'supplier' | 'reference' | 'issueDate' | 'dueDate' | 'amount' | 'vat';
export interface PaperWarning { code: string; field: PaperField; name?: string; id?: string; recordType?: 'vendor_bill' | 'expense' }
export interface Paper {
  kind: 'bill' | 'receipt' | 'other';
  supplierName?: string; supplierVat?: string; invoiceNumber?: string; issueDate?: string; dueDate?: string; currency?: string;
  amount?: number; foreignAmount?: number; vatRate?: number; vatAmount?: number;
  paymentMethod?: 'cash' | 'card' | 'transfer' | 'cheque';
  lines: string[]; supplierId?: string; supplierChoices: Array<{ id: string; name: string }>; warnings: PaperWarning[];
}

type Tr = (en: string, ar: string) => string;

/**
 * Puts what was read into a form. Only fields the person has not touched: still
 * at their default, or still what an earlier paper put there. `filled` is what
 * this paper wrote, so a field can show where its value came from until edited.
 */
export function fillUntouched<F extends object>(form: F, defaults: NoInfer<F>, before: NoInfer<Partial<F>>, values: NoInfer<Partial<F>>): { form: F; filled: Partial<F> } {
  const next = { ...form };
  const filled: Partial<F> = {};
  for (const key of Object.keys(form) as Array<keyof F>) {
    const fromPaper = key in before && form[key] === before[key];
    if (form[key] !== defaults[key] && !fromPaper) continue;
    // Not on this paper: what the last paper said does not stay behind.
    if (fromPaper) next[key] = defaults[key];
    const value = values[key];
    if (value === undefined) continue;
    next[key] = value;
    filled[key] = value;
  }
  return { form: next, filled };
}

export interface BillValues {
  vendorName: string; supplierId: string; referenceInvoiceNumber: string; issueDate: string; dueDate: string;
  amount: string; taxRate: string; vatTreatment: VatTreatment; notes: string;
}

/** `reclaimsVat`: the company has a VAT number; without one, input VAT is never claimed. */
export function billValues(p: Paper, suppliers: ReadonlyMap<string, { name: string }>, reclaimsVat: boolean): Partial<BillValues> {
  if (p.kind === 'other') return {};
  const supplier = p.supplierId ? suppliers.get(p.supplierId) : undefined;
  return {
    vendorName: supplier?.name ?? p.supplierName,
    supplierId: supplier ? p.supplierId : undefined,
    referenceInvoiceNumber: p.invoiceNumber,
    issueDate: p.issueDate,
    // Dated but with no due date: the server counts the supplier's terms from the date, not 30 days from today.
    dueDate: p.dueDate ?? (p.issueDate ? '' : undefined),
    amount: p.amount === undefined ? undefined : String(p.amount),
    ...(reclaimsVat && p.vatRate !== undefined
      ? p.vatRate > 0 ? { taxRate: String(p.vatRate), vatTreatment: 'standard' as const } : { taxRate: '0', vatTreatment: 'out_of_scope' as const }
      : {}),
    notes: p.lines.length ? p.lines.join('\n') : undefined,
  };
}

export interface ExpenseValues { vendor: string; reference: string; amount: string; expenseDate: string; paymentMethod: string; description: string }

const METHODS: Record<NonNullable<Paper['paymentMethod']>, [string, string]> = { cash: ['Cash', 'نقدًا'], card: ['Card', 'بطاقة'], transfer: ['Transfer', 'تحويل'], cheque: ['Cheque', 'شيك'] };

export function expenseValues(p: Paper, tr: Tr): Partial<ExpenseValues> {
  if (p.kind === 'other') return {};
  return {
    vendor: p.supplierName,
    reference: p.invoiceNumber,
    amount: p.amount === undefined ? undefined : String(p.amount),
    expenseDate: p.issueDate,
    paymentMethod: p.paymentMethod && tr(...METHODS[p.paymentMethod]),
    description: p.lines.length ? p.lines.join('\n') : undefined,
  };
}

/** A warning in words. */
export function warningText(w: PaperWarning, p: Paper, tr: Tr): string {
  switch (w.code) {
    case 'unclear': return tr('Hard to read on the paper. Check it.', 'غير واضح في الورقة. تأكد منه.');
    case 'sum_mismatch': return tr('The amount and VAT on the paper do not add up to its total.', 'المبلغ والضريبة في الورقة لا يساويان الإجمالي.');
    case 'lines_mismatch': return tr('The lines on the paper do not add up to its total.', 'مجموع البنود في الورقة لا يساوي الإجمالي.');
    case 'not_double_checked': return tr('Nothing else on the paper confirms this amount. Compare it.', 'لا يوجد في الورقة ما يؤكد هذا المبلغ. قارنه بها.');
    case 'foreign_currency': return tr(`The paper is in another currency: ${p.foreignAmount ?? ''} ${w.name ?? ''}. Enter the amount in the company's currency.`, `الورقة بعملة أخرى: ${p.foreignAmount ?? ''} ${w.name ?? ''}. أدخل المبلغ بعملة الشركة.`);
    case 'mixed_vat': return tr('The VAT is not the usual share of this total. The rate was worked out from the VAT on the paper.', 'الضريبة ليست بالنسبة المعتادة من الإجمالي. حُسبت النسبة من مبلغ الضريبة في الورقة.');
    case 'duplicate_reference': return tr(`Already recorded: ${w.name}.`, `مسجّلة من قبل: ${w.name}.`);
    case 'possible_duplicate': return tr(`May be recorded already: ${w.name}, same supplier and amount.`, `قد تكون مسجّلة من قبل: ${w.name}، نفس المورد والمبلغ.`);
    case 'other_company': return tr(`This paper is addressed to ${w.name}, not this company.`, `الورقة باسم ${w.name} وليست باسم هذه الشركة.`);
    case 'date_future': return tr('This date is in the future.', 'هذا التاريخ في المستقبل.');
    case 'date_old': return tr('This date is more than a year ago.', 'مضى على هذا التاريخ أكثر من سنة.');
    case 'date_locked': return tr('This date is in a closed accounting period.', 'هذا التاريخ في فترة محاسبية مغلقة.');
    default: return '';
  }
}
