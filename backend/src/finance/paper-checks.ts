import { norm } from '../assistant/recipes/util';

/**
 * A supplier bill or receipt as read by the model, turned into checked values
 * and warnings (spec 2026-12-13-read-bills-design). Pure functions: the model
 * says what is printed, this decides what is believed.
 */

/** What the model returns: every field a string, '' when it is not printed or cannot be read. */
export interface RawPaper {
  kind: string; supplierName: string; supplierVat: string; buyerName: string; buyerVat: string;
  invoiceNumber: string; issueDate: string; dueDate: string; currency: string;
  beforeVat: string; vatRate: string; vatAmount: string; discount: string; total: string;
  paymentMethod: string;
  lines: Array<{ description: string; quantity: string; total: string }>;
  unclear: string[];
}

export type PaperField = 'supplier' | 'reference' | 'issueDate' | 'dueDate' | 'amount' | 'vat';
export interface PaperWarning {
  code: 'not_a_paper' | 'unclear' | 'sum_mismatch' | 'lines_mismatch' | 'not_double_checked' | 'foreign_currency' | 'mixed_vat'
    | 'duplicate_reference' | 'possible_duplicate' | 'other_company' | 'date_future' | 'date_old' | 'date_locked';
  field: PaperField;
  /** The record or company the warning is about. */
  name?: string;
  id?: string;
  recordType?: 'vendor_bill' | 'expense';
}

export interface Paper {
  kind: 'bill' | 'receipt' | 'other';
  supplierName?: string; supplierVat?: string; invoiceNumber?: string;
  issueDate?: string; dueDate?: string; currency?: string;
  /** VAT-inclusive total, in the company's currency only. */
  amount?: number;
  /** The total as printed when it is in another currency. */
  foreignAmount?: number;
  vatRate?: number; vatAmount?: number;
  paymentMethod?: 'cash' | 'card' | 'transfer' | 'cheque';
  lines: string[];
  supplierId?: string;
  /** Suppliers it may be, when there is no single exact match. */
  supplierChoices: Array<{ id: string; name: string }>;
  warnings: PaperWarning[];
}

export interface PaperContext {
  today: string;
  currency: string;
  lockedThrough?: string;
  companyId: string;
  /** Companies the person may open, with the one being worked in. */
  companies: Array<{ id: string; name: string; legalName?: string; taxNumber?: string }>;
  suppliers: Array<{ id: string; name: string; taxNumber?: string }>;
  /** Bills and expenses of this company the person may see. */
  records: Array<{ type: 'vendor_bill' | 'expense'; id: string; label: string; supplierId?: string; vendor?: string; reference?: string; date: string; amount: number }>;
}

/** Arabic and Persian digits to Latin. */
const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) || undefined : undefined);

export function money(v: unknown): number | undefined {
  if (typeof v !== 'string') return undefined;
  const s = digits(v).replace(/٫/g, '.').replace(/[,٬\s]/g, '');
  if (!/^\d{1,9}(\.\d{1,4})?$/.test(s)) return undefined;
  return Number(Number(s).toFixed(3));
}

export function isoDate(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = digits(v).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && s >= '2000-01-01' ? s : undefined;
}

const COMPANY_WORDS = /(^|\s)(llc|l l c|spc|s p c|saoc|saog|co|company|ltd|limited|est|establishment|trading|trad|شركه|مؤسسه|موسسه|للتجاره|التجاريه|ذ م م|ذمم|ش م م|شمم|ش ش و)(?=\s|$)/g;
/** A name without case, Arabic letter variants, punctuation and company suffixes. */
export function nameKey(name: string | undefined): string {
  let key = norm(name).replace(/ؤ/g, 'و').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  for (let before = ''; before !== key;) { before = key; key = key.replace(COMPANY_WORDS, ' ').replace(/\s+/g, ' ').trim(); }
  // "Trading LLC" alone: better the whole name than nothing.
  return key || norm(name);
}
const codeKey = (v: string | undefined) => digits(v ?? '').toUpperCase().replace(/[^A-Z0-9ء-ي]/g, '');
const close = (a: number, b: number, by = 0.0051) => Math.abs(a - b) <= by;
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

function matchSupplier(raw: { name?: string; vat?: string }, suppliers: PaperContext['suppliers']): Pick<Paper, 'supplierId' | 'supplierChoices'> {
  const vat = codeKey(raw.vat);
  const pick = (found: PaperContext['suppliers']) => (found.length === 1
    ? { supplierId: found[0].id, supplierChoices: [] }
    : { supplierChoices: found.slice(0, 5).map(({ id, name }) => ({ id, name })) });
  if (vat.length >= 6) {
    const byVat = suppliers.filter((s) => codeKey(s.taxNumber) === vat);
    if (byVat.length) return pick(byVat);
  }
  const key = nameKey(raw.name);
  if (key.length < 2) return { supplierChoices: [] };
  const exact = suppliers.filter((s) => nameKey(s.name) === key);
  if (exact.length) return pick(exact);
  const words = new Set(key.split(' ').filter((w) => w.length > 2));
  const near = suppliers
    .map((s) => { const own = nameKey(s.name).split(' ').filter((w) => w.length > 2); return { s, n: own.filter((w) => words.has(w)).length / Math.max(1, Math.min(own.length, words.size)) }; })
    .filter((x) => x.n >= 0.6)
    .sort((a, b) => b.n - a.n);
  // Only close: offered, never chosen.
  return { supplierChoices: near.slice(0, 5).map(({ s }) => ({ id: s.id, name: s.name })) };
}

const UNCLEAR = new Map<string, PaperField>(Object.entries({
  supplierName: 'supplier', supplierVat: 'supplier', invoiceNumber: 'reference', issueDate: 'issueDate', dueDate: 'dueDate',
  currency: 'amount', beforeVat: 'amount', discount: 'amount', total: 'amount', vatRate: 'vat', vatAmount: 'vat',
}));

export function checkPaper(raw: RawPaper, ctx: PaperContext): Paper {
  const kind = raw.kind === 'bill' || raw.kind === 'receipt' ? raw.kind : 'other';
  if (kind === 'other') return { kind, lines: [], supplierChoices: [], warnings: [{ code: 'not_a_paper', field: 'supplier' }] };

  const warnings: PaperWarning[] = [];
  const warn = (code: PaperWarning['code'], field: PaperField, more: Partial<PaperWarning> = {}) => {
    if (!warnings.some((w) => w.code === code && w.field === field && w.id === more.id)) warnings.push({ code, field, ...more });
  };
  const paper: Paper = {
    kind, warnings, supplierChoices: [],
    supplierName: text(raw.supplierName, 160), supplierVat: text(raw.supplierVat, 40), invoiceNumber: text(digits(raw.invoiceNumber ?? ''), 60),
    issueDate: isoDate(raw.issueDate), dueDate: isoDate(raw.dueDate),
    paymentMethod: (['cash', 'card', 'transfer', 'cheque'] as const).find((m) => m === raw.paymentMethod),
    lines: (Array.isArray(raw.lines) ? raw.lines : []).slice(0, 40).flatMap((l) => {
      const what = text(l?.description, 120);
      if (!what) return [];
      const qty = text(digits(String(l.quantity ?? '')), 12);
      const total = money(l.total);
      return [`${what}${qty && qty !== '1' ? ` × ${qty}` : ''}${total !== undefined ? `: ${total}` : ''}`];
    }),
  };
  for (const f of Array.isArray(raw.unclear) ? raw.unclear : []) if (UNCLEAR.has(f)) warn('unclear', UNCLEAR.get(f)!);

  // Money.
  const total = money(raw.total) || undefined;
  const before = money(raw.beforeVat);
  const vat = money(raw.vatAmount);
  const discount = money(raw.discount) ?? 0;
  const printed = text(raw.currency, 3)?.toUpperCase();
  paper.currency = printed && /^[A-Z]{3}$/.test(printed) ? printed : undefined;
  const foreign = paper.currency !== undefined && paper.currency !== ctx.currency.toUpperCase();
  if (total !== undefined) {
    if (foreign) { paper.foreignAmount = total; warn('foreign_currency', 'amount', { name: paper.currency }); } else paper.amount = total;
    let confirmed = false;
    if (before !== undefined && vat !== undefined) {
      if (close(before + vat, total) || close(before - discount + vat, total)) confirmed = vat > 0;
      else warn('sum_mismatch', 'amount');
    }
    const sums = (Array.isArray(raw.lines) ? raw.lines : []).map((l) => money(l?.total));
    if (sums.length && sums.every((n) => n !== undefined)) {
      const sum = Number(sums.reduce<number>((a, n) => a + n!, 0).toFixed(3));
      // Each line may be rounded on its own.
      const by = 0.0051 + sums.length * 0.0005;
      const goals = [total, before, before === undefined ? undefined : before - discount, total + discount, before === undefined ? undefined : before + discount, vat === undefined ? undefined : total - vat, vat === undefined ? undefined : total - vat + discount];
      if (goals.some((g) => g !== undefined && close(sum, g, by))) confirmed = confirmed || !warnings.some((w) => w.code === 'sum_mismatch');
      else warn('lines_mismatch', 'amount');
    }
    // One lonely number: nothing on the paper confirms it.
    if (!confirmed && !warnings.some((w) => w.field === 'amount')) warn('not_double_checked', 'amount');
  }
  if (!foreign) paper.vatAmount = vat;
  const rate = money(raw.vatRate);
  if (vat !== undefined && vat > 0 && total !== undefined && total > vat) {
    // What the VAT really is of the amount: lines at 0% beside lines at 5% make it less than the printed rate.
    const real = (vat / (total - vat)) * 100;
    const printedVat = rate === undefined ? undefined : ((total - vat) * rate) / 100;
    const nearest = Math.round(real * 2) / 2;
    if (rate !== undefined && printedVat !== undefined && close(printedVat, vat, 0.011)) paper.vatRate = rate;
    else if (rate === undefined && nearest > 0 && close(((total - vat) * nearest) / 100, vat, 0.011)) paper.vatRate = nearest;
    else { paper.vatRate = Number(real.toFixed(4)); warn('mixed_vat', 'vat'); }
  } else if (vat === 0 || (vat === undefined && rate === undefined && !paper.supplierVat)) paper.vatRate = 0;
  else if (rate !== undefined && rate <= 100) paper.vatRate = rate;

  // Dates.
  const date = paper.issueDate;
  if (date) {
    if (date > ctx.today) warn('date_future', 'issueDate');
    else if (days(date, ctx.today) > 365) warn('date_old', 'issueDate');
    if (ctx.lockedThrough && date <= ctx.lockedThrough) warn('date_locked', 'issueDate');
    if (paper.dueDate && paper.dueDate < date) { paper.dueDate = undefined; warn('unclear', 'dueDate'); }
  }

  // Who it is from, and for.
  Object.assign(paper, matchSupplier({ name: paper.supplierName, vat: paper.supplierVat }, ctx.suppliers));
  const isBuyer = (c: PaperContext['companies'][number]) => {
    const vatNo = codeKey(raw.buyerVat);
    if (vatNo.length >= 6 && codeKey(c.taxNumber)) return codeKey(c.taxNumber) === vatNo;
    const key = nameKey(text(raw.buyerName, 160));
    return key.length >= 2 && [c.name, c.legalName].some((n) => n && nameKey(n) === key);
  };
  const buyers = ctx.companies.filter(isBuyer);
  if (buyers.length && !buyers.some((c) => c.id === ctx.companyId)) warn('other_company', 'supplier', { name: buyers[0].name, id: buyers[0].id });

  // Already here?
  const same = (r: PaperContext['records'][number]) => (paper.supplierId && r.supplierId ? r.supplierId === paper.supplierId : Boolean(paper.supplierName) && nameKey(r.vendor) === nameKey(paper.supplierName));
  const ours = ctx.records.filter(same);
  const ref = codeKey(paper.invoiceNumber);
  const byRef = ref ? ours.find((r) => codeKey(r.reference) === ref) : undefined;
  if (byRef) warn('duplicate_reference', 'reference', { id: byRef.id, name: byRef.label, recordType: byRef.type });
  else if (paper.amount !== undefined && date) {
    const like = ours.find((r) => close(r.amount, paper.amount!) && days(r.date, date) <= 3 && !(ref && r.reference));
    if (like) warn('possible_duplicate', 'amount', { id: like.id, name: like.label, recordType: like.type });
  }
  return paper;
}
