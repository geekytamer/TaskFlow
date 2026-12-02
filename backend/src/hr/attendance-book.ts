import type Database from 'better-sqlite3';
import { v4 as uuid } from 'uuid';
import type { DataStore } from '../data/store';
import { HttpError } from '../http';
import type { Employee } from '../types';
import {
  DEFAULT_RULES, payDeduction, toMinutes, workOutDays, workedMinutes,
  type AttendanceRules, type PayDeduction, type DayResult, type PersonSchedule, type Totals,
} from './attendance-calc';
import type { DeviceReport } from './device-report';

/**
 * Attendance worked out per company: its working rules, fingerprint imports
 * (which periods a device report covered) and the month summary. The day
 * records themselves stay in `attendance`; permissions and leave are the
 * store's, since they go through approvals.
 */
export const ATTENDANCE_BOOK_SCHEMA = `
  CREATE TABLE IF NOT EXISTS attendance_settings (
    companyId TEXT PRIMARY KEY,
    rules TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS attendance_imports (
    id TEXT PRIMARY KEY,
    companyId TEXT NOT NULL,
    fromDate TEXT NOT NULL,
    toDate TEXT NOT NULL,
    fileName TEXT,
    people INTEGER NOT NULL DEFAULT 0,
    days INTEGER NOT NULL DEFAULT 0,
    createdByName TEXT,
    createdAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_attendance_imports_company ON attendance_imports (companyId, fromDate);
  CREATE TABLE IF NOT EXISTS attendance_permissions (
    id TEXT PRIMARY KEY,
    companyId TEXT NOT NULL,
    employeeId TEXT NOT NULL,
    date TEXT NOT NULL,
    kind TEXT NOT NULL,
    time TEXT NOT NULL,
    reason TEXT,
    status TEXT NOT NULL DEFAULT 'Pending',
    reviewedByUserId TEXT,
    reviewedByName TEXT,
    reviewedAt TEXT,
    reviewNote TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_attendance_permissions_company ON attendance_permissions (companyId, status, date);
  CREATE INDEX IF NOT EXISTS idx_attendance_permissions_employee ON attendance_permissions (employeeId, date);
`;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const bad = (message: string) => new HttpError(400, message);
const minutesIn = (v: unknown, field: string, max = 240) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > max) throw bad(`${field} is a whole number of minutes from 0 to ${max}.`);
  return n;
};
export function parseWorkDays(v: unknown, field = 'workDays'): number[] {
  if (!Array.isArray(v) || !v.length || v.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
    throw bad(`${field} lists the working days, 0 (Sunday) to 6 (Saturday).`);
  }
  return [...new Set(v as number[])].sort();
}
export function parseTime(v: unknown, field: string): string {
  if (typeof v !== 'string' || !TIME.test(v)) throw bad(`${field} is a time, HH:MM.`);
  return v;
}

/** The working rules, checked; anything left out keeps its current value. */
export function parseRules(input: Record<string, unknown>, current: AttendanceRules): AttendanceRules {
  const next: AttendanceRules = { ...current };
  if (input.workDays !== undefined) next.workDays = parseWorkDays(input.workDays);
  if (input.start !== undefined) next.start = parseTime(input.start, 'start');
  if (input.end !== undefined) next.end = parseTime(input.end, 'end');
  if (input.breakMinutes !== undefined) next.breakMinutes = minutesIn(input.breakMinutes, 'breakMinutes');
  if (input.lateGraceMinutes !== undefined) next.lateGraceMinutes = minutesIn(input.lateGraceMinutes, 'lateGraceMinutes');
  if (input.earlyGraceMinutes !== undefined) next.earlyGraceMinutes = minutesIn(input.earlyGraceMinutes, 'earlyGraceMinutes');
  if (input.lateFrom !== undefined) {
    if (input.lateFrom !== 'start' && input.lateFrom !== 'grace') throw bad('lateFrom is "start" or "grace".');
    next.lateFrom = input.lateFrom;
  }
  if (input.holidays !== undefined) {
    if (!Array.isArray(input.holidays) || input.holidays.length > 200) throw bad('holidays is a list of up to 200 days.');
    const seen = new Set<string>();
    next.holidays = input.holidays.map((h: any) => {
      if (!h || typeof h.date !== 'string' || !DAY.test(h.date) || Number.isNaN(Date.parse(h.date))) throw bad('Each holiday has a date, YYYY-MM-DD.');
      const name = typeof h.name === 'string' ? h.name.trim().slice(0, 80) : '';
      return { date: h.date, name };
    }).filter((h) => (seen.has(h.date) ? false : (seen.add(h.date), true))).sort((a, b) => a.date.localeCompare(b.date));
  }
  if (input.dayHours !== undefined) {
    const raw = input.dayHours === null ? {} : input.dayHours;
    if (typeof raw !== 'object' || Array.isArray(raw)) throw bad('dayHours maps a weekday (0-6) to its start and end.');
    const out: Record<string, { start: string; end: string }> = {};
    for (const [key, value] of Object.entries(raw as Record<string, any>)) {
      if (!/^[0-6]$/.test(key)) throw bad('dayHours maps a weekday (0-6) to its start and end.');
      if (value === null || value === undefined) continue;
      const start = parseTime(value.start, `dayHours.${key}.start`);
      const end = parseTime(value.end, `dayHours.${key}.end`);
      if ((toMinutes(end) ?? 0) <= (toMinutes(start) ?? 0)) throw bad('A short day ends after it starts.');
      out[key] = { start, end };
    }
    next.dayHours = out;
  }
  for (const key of ['deductAbsence', 'deductLateEarly'] as const) {
    if (input[key] !== undefined) {
      if (typeof input[key] !== 'boolean') throw bad(`${key} is true or false.`);
      next[key] = input[key] as boolean;
    }
  }
  if (input.payBasis !== undefined) {
    if (input.payBasis !== 'basic' && input.payBasis !== 'gross') throw bad('payBasis is "basic" or "gross".');
    next.payBasis = input.payBasis;
  }
  if (input.dayDivisor !== undefined) {
    if (input.dayDivisor !== 'thirty' && input.dayDivisor !== 'workdays') throw bad('dayDivisor is "thirty" or "workdays".');
    next.dayDivisor = input.dayDivisor;
  }
  if ((toMinutes(next.end) ?? 0) <= (toMinutes(next.start) ?? 0)) throw bad('The working day ends after it starts.');
  return next;
}

export interface ImportPreview {
  from: string;
  to: string;
  matched: Array<{ deviceId: string; deviceName: string; employeeId: string; employeeName: string; days: number }>;
  unmatched: Array<{ deviceId: string; name: string; department: string; days: number }>;
  /** Fingerprint staff of this company with no device number yet, to link to. */
  unlinkedEmployees: Array<{ id: string; name: string }>;
  daysWritten: number;
  /** Days HR recorded by hand, kept as they are. */
  keptManual: number;
  dryRun: boolean;
}

export interface PersonSummary {
  employeeId: string;
  name: string;
  jobTitle?: string;
  mode: 'biometric' | 'field';
  deviceId?: string;
  schedule: { workDays: number[]; start: string; end: string; breakMinutes: number };
  totals: Totals;
  days: DayResult[];
}

const dayOf = (d: Date | string | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : null);

export class AttendanceBook {
  constructor(private readonly db: Database.Database, private readonly store: DataStore) {}

  rules(companyId: string): AttendanceRules {
    const row = this.db.prepare('SELECT rules FROM attendance_settings WHERE companyId = ?').get(companyId) as { rules: string } | undefined;
    if (!row) return { ...DEFAULT_RULES, holidays: [] };
    try { return { ...DEFAULT_RULES, ...JSON.parse(row.rules) }; } catch { return { ...DEFAULT_RULES, holidays: [] }; }
  }

  setRules(companyId: string, input: Record<string, unknown>): AttendanceRules {
    const next = parseRules(input, this.rules(companyId));
    this.db.prepare(`INSERT INTO attendance_settings (companyId, rules, updatedAt) VALUES (?, ?, ?)
      ON CONFLICT(companyId) DO UPDATE SET rules = excluded.rules, updatedAt = excluded.updatedAt`)
      .run(companyId, JSON.stringify(next), new Date().toISOString());
    return next;
  }

  /** The person's hours: their own where set, the company's otherwise. */
  scheduleOf(e: Employee, rules = this.rules(e.companyId)) {
    return {
      workDays: e.workDays?.length ? e.workDays : rules.workDays,
      start: e.workStart ?? rules.start,
      end: e.workEnd ?? rules.end,
      breakMinutes: e.breakMinutes ?? rules.breakMinutes,
    };
  }

  imports(companyId: string) {
    return (this.db.prepare('SELECT * FROM attendance_imports WHERE companyId = ? ORDER BY createdAt DESC LIMIT 50').all(companyId) as any[])
      .map((r) => ({ id: r.id, from: r.fromDate, to: r.toDate, fileName: r.fileName ?? undefined, people: r.people, days: r.days, createdByName: r.createdByName ?? undefined, createdAt: r.createdAt }));
  }

  /**
   * A device report into this company's attendance: each person matched by
   * the device number on their employee record (or linked now, `link`:
   * device number → employee). Days HR recorded by hand are kept.
   */
  importReport(companyId: string, report: DeviceReport, options: { dryRun: boolean; link?: Record<string, string>; fileName?: string; actorName?: string }): ImportPreview {
    const employees = this.store.listEmployees(companyId);
    const link = options.link ?? {};
    for (const [deviceId, employeeId] of Object.entries(link)) {
      const e = employees.find((x) => x.id === employeeId);
      if (!e) throw bad('Link device numbers to employees of this company.');
      const holder = employees.find((x) => x.deviceId === deviceId && x.id !== employeeId);
      if (holder) throw new HttpError(409, `Device number ${deviceId} is already ${holder.name}'s.`);
      if (!report.people.some((p) => p.deviceId === deviceId)) throw bad(`Device number ${deviceId} is not in this file.`);
    }
    const byDevice = new Map<string, Employee>();
    for (const e of employees) if (e.deviceId) byDevice.set(e.deviceId, e);
    for (const [deviceId, employeeId] of Object.entries(link)) {
      for (const [k, v] of byDevice) if (v.id === employeeId) byDevice.delete(k);
      byDevice.set(deviceId, employees.find((x) => x.id === employeeId)!);
    }

    const rules = this.rules(companyId);
    const preview: ImportPreview = { from: report.from, to: report.to, matched: [], unmatched: [], unlinkedEmployees: [], daysWritten: 0, keptManual: 0, dryRun: options.dryRun };
    const existing = this.db.prepare('SELECT id, source FROM attendance WHERE employeeId = ? AND date = ?');
    const writes: Array<() => void> = [];
    for (const person of report.people) {
      const dates = Object.keys(person.days);
      const e = byDevice.get(person.deviceId);
      if (!e) {
        preview.unmatched.push({ deviceId: person.deviceId, name: person.name, department: person.department, days: dates.length });
        continue;
      }
      preview.matched.push({ deviceId: person.deviceId, deviceName: person.name, employeeId: e.id, employeeName: e.name, days: dates.length });
      const schedule = this.scheduleOf(e, rules);
      for (const date of dates) {
        const punches = person.days[date];
        const row = existing.get(e.id, date) as { id: string; source: string | null } | undefined;
        if (row && row.source !== 'device') { preview.keptManual++; continue; }
        preview.daysWritten++;
        const firstIn = punches[0];
        const lastOut = punches[punches.length - 1];
        const hours = punches.length > 1 ? workedMinutes(toMinutes(firstIn)!, toMinutes(lastOut)!, schedule.breakMinutes) / 60 : 0;
        writes.push(() => {
          if (row) {
            this.db.prepare("UPDATE attendance SET status = 'present', hours = ?, note = NULL, firstIn = ?, lastOut = ?, punchCount = ?, source = 'device' WHERE id = ?")
              .run(Math.round(hours * 100) / 100, firstIn, lastOut, punches.length, row.id);
          } else {
            this.db.prepare(`INSERT INTO attendance (id, companyId, employeeId, date, status, hours, note, createdAt, firstIn, lastOut, punchCount, source)
              VALUES (?, ?, ?, ?, 'present', ?, NULL, ?, ?, ?, ?, 'device')`)
              .run(uuid(), companyId, e.id, date, Math.round(hours * 100) / 100, new Date().toISOString(), firstIn, lastOut, punches.length);
          }
        });
      }
    }
    const linkedIds = new Set([...byDevice.values()].map((e) => e.id));
    preview.unlinkedEmployees = employees
      .filter((e) => e.status !== 'Terminated' && (e.attendanceMode ?? 'biometric') === 'biometric' && !linkedIds.has(e.id))
      .map((e) => ({ id: e.id, name: e.name }));

    if (!options.dryRun) {
      this.db.transaction(() => {
        for (const [deviceId, employeeId] of Object.entries(link)) {
          this.db.prepare('UPDATE employees SET deviceId = NULL WHERE companyId = ? AND deviceId = ? AND id <> ?').run(companyId, deviceId, employeeId);
          this.db.prepare('UPDATE employees SET deviceId = ?, updatedAt = ? WHERE id = ?').run(deviceId, new Date().toISOString(), employeeId);
        }
        writes.forEach((w) => w());
        // A report that matched nobody here says nothing about this company's staff.
        if (preview.matched.length) {
          this.db.prepare('INSERT INTO attendance_imports (id, companyId, fromDate, toDate, fileName, people, days, createdByName, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run(uuid(), companyId, report.from, report.to, options.fileName?.slice(0, 200) ?? null, preview.matched.length, preview.daysWritten, options.actorName ?? null, new Date().toISOString());
        }
      })();
    }
    return preview;
  }

  /** Each person's days and totals over a range (a month at most a year). */
  summary(companyId: string, from: string, to: string, onlyEmployeeId?: string): { from: string; to: string; rules: AttendanceRules; people: PersonSummary[] } {
    const rules = this.rules(companyId);
    const covered = (this.db.prepare('SELECT fromDate, toDate FROM attendance_imports WHERE companyId = ? AND toDate >= ? AND fromDate <= ?').all(companyId, from, to) as any[])
      .map((r) => ({ from: r.fromDate as string, to: r.toDate as string }));
    const people = this.store.listEmployees(companyId)
      .filter((e) => (!onlyEmployeeId || e.id === onlyEmployeeId))
      .filter((e) => e.status !== 'Terminated' || (dayOf(e.endDate) ?? '') >= from)
      .map((e): PersonSummary => {
        const schedule = this.scheduleOf(e, rules);
        const person: PersonSchedule = {
          mode: e.attendanceMode ?? 'biometric', ...schedule,
          ownHours: Boolean(e.workStart || e.workEnd),
          from: dayOf(e.hireDate), until: e.status === 'Terminated' ? dayOf(e.endDate) : null,
        };
        const leave = this.store.listLeaveRequests(companyId, { status: 'Approved', employeeId: e.id })
          .map((l) => ({ from: dayOf(l.startDate)!, to: dayOf(l.endDate)! }))
          .filter((l) => l.to >= from && l.from <= to);
        const permissions = this.store.listAttendancePermissions(companyId, { employeeId: e.id, status: 'Approved', from, to })
          .map((p) => ({ date: p.date, kind: p.kind, time: p.time }));
        const records = this.store.listAttendance(companyId, { employeeId: e.id, from, to });
        // No device number: the reports cannot say whether this person came, so no day is an absence.
        const theirs = person.mode === 'biometric' && !e.deviceId ? [] : covered;
        const { days, totals } = workOutDays({ from, to, rules, person, records, leave, permissions, covered: theirs });
        return { employeeId: e.id, name: e.name, jobTitle: e.jobTitle, mode: person.mode, deviceId: e.deviceId, schedule, totals, days };
      });
    return { from, to, rules, people };
  }

  /**
   * Per employee, what attendance suggests taking off a payroll month's pay;
   * none when the company deducts nothing. Pay comes from the employee record.
   */
  payDeductions(companyId: string, period: string): Map<string, PayDeduction> {
    const rules = this.rules(companyId);
    const out = new Map<string, PayDeduction>();
    if (!rules.deductAbsence && !rules.deductLateEarly) return out;
    const [y, m] = period.split('-').map(Number);
    const to = `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
    const employees = new Map(this.store.listEmployees(companyId).map((e) => [e.id, e]));
    for (const person of this.summary(companyId, `${period}-01`, to).people) {
      const e = employees.get(person.employeeId);
      if (!e) continue;
      const monthPay = Number(e.basicSalary ?? 0) + (rules.payBasis === 'gross' ? Number(e.allowances ?? 0) : 0);
      const s = person.schedule;
      const dayMinutes = workedMinutes(toMinutes(s.start) ?? 480, toMinutes(s.end) ?? 1020, s.breakMinutes);
      out.set(e.id, payDeduction(rules, person.totals, monthPay, dayMinutes));
    }
    return out;
  }
}
