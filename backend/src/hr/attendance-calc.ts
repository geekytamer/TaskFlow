/**
 * A month (or any range) of attendance for one person, worked out from the
 * day records, the company's working rules, the person's own hours, approved
 * leave and approved permissions (late arrival / early leave). Nothing here is
 * stored: change a rule and the figures follow.
 *
 * Fingerprint days: the first punch is the arrival, the last the departure,
 * any punch between is ignored. One punch only cannot tell both, so that day
 * is present but needs review.
 */

export type AttendanceMode = 'biometric' | 'field';

export interface AttendanceRules {
  /** Working weekdays, 0 = Sunday … 6 = Saturday. */
  workDays: number[];
  /** "HH:MM". */
  start: string;
  end: string;
  breakMinutes: number;
  /** Arriving this late or less is not late. */
  lateGraceMinutes: number;
  /** Late minutes counted from the start of the day, or only past the grace. */
  lateFrom: 'start' | 'grace';
  /** Leaving this early or less is not early. */
  earlyGraceMinutes: number;
  holidays: Array<{ date: string; name: string }>;
  /** Weekdays with other hours (a short Thursday): weekday "0"…"6" → start and end. */
  dayHours?: Record<string, { start: string; end: string }>;
  /** Payroll: suggest taking unexcused absent days off pay. */
  deductAbsence?: boolean;
  /** Payroll: suggest taking unexcused late and early minutes off pay. */
  deductLateEarly?: boolean;
  /** A day's pay from the basic salary, or basic plus allowances. */
  payBasis?: 'basic' | 'gross';
  /** A day's pay is the month over 30 days, or over the month's working days. */
  dayDivisor?: 'thirty' | 'workdays';
}

export const DEFAULT_RULES: AttendanceRules = {
  workDays: [0, 1, 2, 3, 4],
  start: '08:00',
  end: '17:00',
  breakMinutes: 60,
  lateGraceMinutes: 45,
  lateFrom: 'start',
  earlyGraceMinutes: 0,
  holidays: [],
  deductAbsence: false,
  deductLateEarly: false,
  payBasis: 'basic',
  dayDivisor: 'thirty',
};

export interface PayDeduction {
  amount: number;
  absentDays: number;
  lateMinutes: number;
  earlyMinutes: number;
  dayPay: number;
  minutePay: number;
}

/**
 * What attendance would take off a month's pay: unexcused absent days at a
 * day's pay, and late plus early minutes at a minute's pay (a day's pay over
 * the person's working minutes in a day). Leave, permissions, holidays, days
 * with no data and days that need review cost nothing. A suggestion only:
 * payroll applies it when someone says so.
 */
export function payDeduction(rules: AttendanceRules, totals: Totals, monthPay: number, dayMinutes: number): PayDeduction {
  const divisor = rules.dayDivisor === 'workdays' ? Math.max(1, totals.workDays) : 30;
  const dayPay = monthPay > 0 ? monthPay / divisor : 0;
  const minutePay = dayMinutes > 0 ? dayPay / dayMinutes : 0;
  const absentDays = rules.deductAbsence ? totals.absent : 0;
  const lateMinutes = rules.deductLateEarly ? totals.lateMinutes : 0;
  const earlyMinutes = rules.deductLateEarly ? totals.earlyMinutes : 0;
  const amount = Math.min(monthPay, absentDays * dayPay + (lateMinutes + earlyMinutes) * minutePay);
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  return { amount: r3(Math.max(0, amount)), absentDays, lateMinutes, earlyMinutes, dayPay: r3(dayPay), minutePay: Math.round(minutePay * 1e6) / 1e6 };
}

/** A person's own hours, any of them in place of the company's. */
export interface PersonSchedule {
  mode: AttendanceMode;
  workDays?: number[] | null;
  start?: string | null;
  end?: string | null;
  breakMinutes?: number | null;
  /** The person has their own start and end: the company's short days are not theirs. */
  ownHours?: boolean;
  /** Employed from / until (YYYY-MM-DD): days outside are not counted. */
  from?: string | null;
  until?: string | null;
}

export interface DayRecord {
  date: string;
  status: 'present' | 'absent' | 'leave' | 'holiday';
  hours: number;
  firstIn?: string | null;
  lastOut?: string | null;
  punchCount?: number | null;
  /** 'device' for imported punches; anything else was recorded by hand. */
  source?: string | null;
  note?: string | null;
}

export interface ApprovedPermission {
  date: string;
  kind: 'late' | 'early';
  /** Late: arriving by this time is excused. Early: leaving from this time is excused. */
  time: string;
}

export type DayKind = 'present' | 'absent' | 'leave' | 'holiday' | 'off' | 'nodata' | 'not_employed';

export interface DayResult {
  date: string;
  kind: DayKind;
  firstIn?: string;
  lastOut?: string;
  workedMinutes: number;
  lateMinutes: number;
  earlyMinutes: number;
  /** A late arrival or early leave that an approved permission covers. */
  excused: boolean;
  /** One punch only, or a day off worked: someone should look. */
  needsReview: boolean;
  /** Worked on a day off or a holiday. */
  extraDay: boolean;
  holiday?: string;
  note?: string;
}

export interface Totals {
  workDays: number;
  present: number;
  absent: number;
  leave: number;
  holidays: number;
  lateDays: number;
  lateMinutes: number;
  earlyDays: number;
  earlyMinutes: number;
  excusedDays: number;
  workedMinutes: number;
  needsReview: number;
  extraDays: number;
  noData: number;
}

export const toMinutes = (t: string | null | undefined): number | null => {
  const m = typeof t === 'string' ? t.match(/^(\d{1,2}):(\d{2})/) : null;
  return m ? +m[1] * 60 + +m[2] : null;
};

/** Every date from..to, inclusive (YYYY-MM-DD). */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end && out.length < 400; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Worked time: departure less arrival, less the break on a day long enough to have one. */
export const workedMinutes = (inMin: number, outMin: number, breakMinutes: number) => {
  const span = outMin - inMin;
  if (span <= 0) return 0;
  return span > 5 * 60 ? Math.max(0, span - breakMinutes) : span;
};

export function workOutDays(input: {
  from: string;
  to: string;
  rules: AttendanceRules;
  person: PersonSchedule;
  records: DayRecord[];
  /** Approved leave, inclusive date ranges. */
  leave: Array<{ from: string; to: string }>;
  permissions: ApprovedPermission[];
  /** Periods a device report covered: a working day outside them is "no data", not absent. */
  covered: Array<{ from: string; to: string }>;
}): { days: DayResult[]; totals: Totals } {
  const { rules, person } = input;
  const workDays = person.workDays?.length ? person.workDays : rules.workDays;
  const dayStart = toMinutes(person.start) ?? toMinutes(rules.start) ?? 8 * 60;
  const dayEnd = toMinutes(person.end) ?? toMinutes(rules.end) ?? 17 * 60;
  const breakMinutes = person.breakMinutes ?? rules.breakMinutes;
  /** That weekday's hours: the company's short day, unless the person keeps their own. */
  const hoursOn = (date: string) => {
    const other = person.ownHours ? undefined : rules.dayHours?.[String(weekday(date))];
    const start = toMinutes(other?.start) ?? dayStart;
    const end = toMinutes(other?.end) ?? dayEnd;
    return { start, end, scheduled: workedMinutes(start, end, breakMinutes) };
  };
  const byDate = new Map(input.records.map((r) => [r.date, r]));
  const holidayOf = new Map(rules.holidays.map((h) => [h.date, h.name]));
  const onLeave = (d: string) => input.leave.some((l) => l.from <= d && d <= l.to);
  const permitsOf = (d: string) => input.permissions.filter((p) => p.date === d);

  const days = datesBetween(input.from, input.to).map((date): DayResult => {
    const base: DayResult = { date, kind: 'off', workedMinutes: 0, lateMinutes: 0, earlyMinutes: 0, excused: false, needsReview: false, extraDay: false };
    if ((person.from && date < person.from) || (person.until && date > person.until)) return { ...base, kind: 'not_employed' };
    const rec = byDate.get(date);
    const fromDevice = rec?.source === 'device';
    const inMin = fromDevice ? toMinutes(rec?.firstIn) : null;
    const outMin = fromDevice ? toMinutes(rec?.lastOut) : null;
    const punches = fromDevice ? rec?.punchCount ?? 0 : 0;
    const holiday = holidayOf.get(date);
    const { start, end, scheduled } = hoursOn(date);
    const working = workDays.includes(weekday(date)) && !holiday;

    // A day off or a holiday: only noted when someone worked it.
    if (!working) {
      const kind: DayKind = holiday ? 'holiday' : 'off';
      if (punches >= 2 && inMin !== null && outMin !== null) {
        return { ...base, kind, holiday, firstIn: rec!.firstIn!, lastOut: rec!.lastOut!, workedMinutes: workedMinutes(inMin, outMin, breakMinutes), extraDay: true, needsReview: true };
      }
      if (rec && !fromDevice && rec.status === 'present') return { ...base, kind, holiday, workedMinutes: Math.round(rec.hours * 60), extraDay: true, note: rec.note ?? undefined };
      return { ...base, kind, holiday };
    }
    if (onLeave(date)) return { ...base, kind: 'leave' };
    // Recorded by hand: what HR wrote stands.
    if (rec && !fromDevice) {
      const minutes = rec.status === 'present' ? Math.round((rec.hours || scheduled / 60) * 60) : 0;
      return { ...base, kind: rec.status, workedMinutes: minutes, note: rec.note ?? undefined };
    }
    if (person.mode === 'field') return { ...base, kind: 'present', workedMinutes: scheduled };
    if (!rec || punches === 0) {
      return { ...base, kind: input.covered.some((c) => c.from <= date && date <= c.to) ? 'absent' : 'nodata' };
    }

    // Fingerprint: first punch in, last punch out; one punch is in or out by the time of day.
    const day: DayResult = { ...base, kind: 'present' };
    let arrival: number | null = inMin;
    let departure: number | null = outMin;
    if (punches === 1 || arrival === departure) {
      day.needsReview = true;
      if ((arrival ?? 0) < (start + end) / 2) departure = null;
      else { departure = arrival; arrival = null; }
    }
    if (arrival !== null) day.firstIn = rec.firstIn!;
    if (departure !== null) day.lastOut = punches === 1 ? rec.firstIn! : rec.lastOut!;
    day.workedMinutes = arrival !== null && departure !== null ? workedMinutes(arrival, departure, breakMinutes) : 0;

    const permits = permitsOf(date);
    if (arrival !== null && arrival - start > rules.lateGraceMinutes) {
      const allowed = permits.filter((p) => p.kind === 'late').map((p) => toMinutes(p.time) ?? 0);
      const until = allowed.length ? Math.max(...allowed) : null;
      if (until !== null && arrival <= until) day.excused = true;
      else if (until !== null) day.lateMinutes = arrival - until;
      else day.lateMinutes = rules.lateFrom === 'grace' ? arrival - start - rules.lateGraceMinutes : arrival - start;
    }
    if (departure !== null && end - departure > rules.earlyGraceMinutes) {
      const allowed = permits.filter((p) => p.kind === 'early').map((p) => toMinutes(p.time) ?? 24 * 60);
      const from = allowed.length ? Math.min(...allowed) : null;
      if (from !== null && departure >= from) day.excused = true;
      else if (from !== null) day.earlyMinutes = from - departure;
      else day.earlyMinutes = end - departure;
    }
    return day;
  });

  const totals: Totals = {
    workDays: 0, present: 0, absent: 0, leave: 0, holidays: 0, lateDays: 0, lateMinutes: 0,
    earlyDays: 0, earlyMinutes: 0, excusedDays: 0, workedMinutes: 0, needsReview: 0, extraDays: 0, noData: 0,
  };
  for (const d of days) {
    if (d.kind === 'holiday') totals.holidays++;
    if (['present', 'absent', 'leave', 'nodata'].includes(d.kind)) totals.workDays++;
    if (d.kind === 'present') totals.present++;
    if (d.kind === 'absent') totals.absent++;
    if (d.kind === 'leave') totals.leave++;
    if (d.kind === 'nodata') totals.noData++;
    if (d.lateMinutes > 0) { totals.lateDays++; totals.lateMinutes += d.lateMinutes; }
    if (d.earlyMinutes > 0) { totals.earlyDays++; totals.earlyMinutes += d.earlyMinutes; }
    if (d.excused) totals.excusedDays++;
    if (d.needsReview) totals.needsReview++;
    if (d.extraDay) totals.extraDays++;
    totals.workedMinutes += d.workedMinutes;
  }
  return { days, totals };
}
