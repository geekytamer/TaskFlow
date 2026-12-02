/** Small rules of the HR pages that work over a whole group, kept apart to be tested. */

/** The first and last day of a YYYY-MM month, as YYYY-MM-DD. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** Days by status and the hours worked (hours count only on days present). */
export function attendanceTotals(days: ReadonlyArray<{ status: string; hours: number }>) {
  const totals = { present: 0, absent: 0, leave: 0, holiday: 0, hours: 0 };
  for (const d of days) {
    if (d.status in totals && d.status !== 'hours') totals[d.status as 'present' | 'absent' | 'leave' | 'holiday'] += 1;
    if (d.status === 'present') totals.hours += Number(d.hours) || 0;
  }
  return totals;
}

/**
 * The companies "Run payroll for all" makes a run in: the ones the person may
 * run payroll in that have no run for the period yet. A run is per legal company.
 */
export function companiesToRun(period: string, allowed: readonly string[], runs: ReadonlyArray<{ companyId: string; period: string }>): string[] {
  const done = new Set(runs.filter((r) => r.period === period).map((r) => r.companyId));
  return allowed.filter((id) => !done.has(id));
}
