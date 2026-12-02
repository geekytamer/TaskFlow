/**
 * Filters shared by the receivables (invoices) and payables (vendor bills)
 * lists: when it falls due, the period it was issued in, partly paid. Pure, so
 * the rules are tested without a screen.
 */

export type DueFilter = 'all' | 'overdue' | 'week' | 'month' | 'later';
export type PeriodFilter = 'all' | 'this-month' | 'last-month' | 'this-quarter' | 'this-year' | 'custom';

/** Still to be paid: issued (not a draft), not settled, something left. */
export function isOpenDoc(status: string, outstanding: number | undefined): boolean {
  return status !== 'Draft' && status !== 'Paid' && (outstanding ?? 0) > 0.0001;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/**
 * Due buckets look only at open documents. Overdue: due before today. This
 * week: today to 7 days ahead. This month: today to the end of the month.
 * Later: after the end of this month.
 */
export function matchesDue(filter: DueFilter, dueDate: Date, open: boolean, today = new Date()): boolean {
  if (filter === 'all') return true;
  if (!open) return false;
  const day = startOfDay(today);
  const due = startOfDay(dueDate);
  if (filter === 'overdue') return due < day;
  if (due < day) return false;
  if (filter === 'week') return due <= addDays(day, 7);
  const monthEnd = new Date(day.getFullYear(), day.getMonth() + 1, 0);
  if (filter === 'month') return due <= monthEnd;
  return due > monthEnd;
}

/** [first day, last day] (inclusive) for a period, or null for "any time". */
export function periodRange(filter: PeriodFilter, from: string, to: string, today = new Date()): [Date, Date] | null {
  const y = today.getFullYear();
  const m = today.getMonth();
  switch (filter) {
    case 'this-month': return [new Date(y, m, 1), new Date(y, m + 1, 0)];
    case 'last-month': return [new Date(y, m - 1, 1), new Date(y, m, 0)];
    case 'this-quarter': {
      const q = Math.floor(m / 3) * 3;
      return [new Date(y, q, 1), new Date(y, q + 3, 0)];
    }
    case 'this-year': return [new Date(y, 0, 1), new Date(y, 11, 31)];
    case 'custom': {
      const a = from ? new Date(`${from}T00:00:00`) : new Date(1970, 0, 1);
      const b = to ? new Date(`${to}T00:00:00`) : new Date(9999, 11, 31);
      if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
      return [a, b];
    }
    default: return null;
  }
}

export function inPeriod(range: [Date, Date] | null, date: Date): boolean {
  if (!range) return true;
  const d = startOfDay(date);
  return d >= startOfDay(range[0]) && d <= startOfDay(range[1]);
}

/** Paid in part: something paid, something left. */
export function isPartlyPaid(paid: number | undefined, outstanding: number | undefined): boolean {
  return (paid ?? 0) > 0.0001 && (outstanding ?? 0) > 0.0001;
}

/** Filter values that live in the page address, under a per-list prefix. */
export type FilterValues = Record<string, string>;

export function readFilters(search: string, prefix: string, defaults: FilterValues): FilterValues {
  const params = new URLSearchParams(search);
  const out: FilterValues = { ...defaults };
  for (const key of Object.keys(defaults)) {
    const v = params.get(`${prefix}${key}`);
    if (v !== null) out[key] = v;
  }
  return out;
}

/** The address with the filter values set; defaults are left out to keep it short. */
export function writeFilters(href: string, prefix: string, values: FilterValues, defaults: FilterValues): string {
  const url = new URL(href);
  for (const key of Object.keys(defaults)) {
    const name = `${prefix}${key}`;
    if (values[key] && values[key] !== defaults[key]) url.searchParams.set(name, values[key]);
    else url.searchParams.delete(name);
  }
  return url.toString();
}

/** How many filters differ from their defaults (search is not counted). */
export function activeFilterCount(values: FilterValues, defaults: FilterValues, skip: string[] = []): number {
  return Object.keys(defaults).filter((k) => !skip.includes(k) && (values[k] ?? '') !== defaults[k]).length;
}
