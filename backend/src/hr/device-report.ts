/**
 * The punch report of a fingerprint device (the "records" sheet of its .xls
 * export): a period line, a row of day numbers, then for each person a header
 * row (number, name, department) followed by one row of cells, a cell per day
 * holding that day's punches, one "HH:MM" per line.
 *
 * Only the raw punches are taken: the device's own summary sheets assume its
 * own shifts and week, which are not ours.
 */
import { cellText, readXls, XlsError, type XlsSheet } from './xls';

export interface DevicePerson {
  /** The number on the device ("Employee no."). */
  deviceId: string;
  name: string;
  department: string;
  /** date (YYYY-MM-DD) → punches "HH:MM", sorted, duplicates dropped. */
  days: Record<string, string[]>;
}

export interface DeviceReport {
  from: string;
  to: string;
  people: DevicePerson[];
}

const ID_LABELS = ['رقم الموظف', 'no.', 'employee no', 'user id', 'ac-no'];
const NAME_LABELS = ['اسم', 'name'];
const DEPT_LABELS = ['القسم', 'dept', 'department'];
const PERIOD_LABELS = ['الفترة', 'period', 'date'];

const norm = (s: string) => s.replace(/[:：]/g, '').trim().toLowerCase();
const isLabel = (s: string, labels: string[]) => labels.some((l) => norm(s).startsWith(l));
const iso = (d: Date) => d.toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, '0');

/** "2024/01/01 ~ 01/31" (the end may carry its own year). */
export function parsePeriod(text: string): { from: string; to: string } | null {
  const m = text.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})\s*[~\-–to]+\s*(?:(\d{4})[/-])?(\d{1,2})[/-](\d{1,2})/);
  if (!m) return null;
  const [, y1, m1, d1, y2, m2, d2] = m;
  const from = `${y1}-${pad(+m1)}-${pad(+d1)}`;
  let year = y2 ? +y2 : +y1;
  if (!y2 && +m2 < +m1) year += 1;
  const to = `${year}-${pad(+m2)}-${pad(+d2)}`;
  if (Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to)) || to < from) return null;
  return { from, to };
}

/** Punches written in a cell: "08:35\n17:02\n". */
export function punchesIn(cell: string): string[] {
  const out = new Set<string>();
  for (const m of cell.matchAll(/(\d{1,2}):(\d{2})/g)) {
    const h = +m[1];
    const min = +m[2];
    if (h < 24 && min < 60) out.add(`${pad(h)}:${pad(min)}`);
  }
  return [...out].sort();
}

const valueAfter = (row: Array<string | number | undefined>, labels: string[]) => {
  const at = row.findIndex((v) => isLabel(cellText(v), labels));
  if (at < 0) return '';
  for (let c = at + 1; c < row.length; c++) {
    const t = cellText(row[c]);
    if (t) return t;
  }
  return '';
};

/** Reads one sheet laid out as a punch report, or null when it is not one. */
export function readPunchSheet(sheet: XlsSheet): DeviceReport | null {
  const rows = sheet.rows;
  const isHeader = (r: number) => isLabel(cellText(rows[r]?.[0]), ID_LABELS);
  if (!rows.some((_, r) => isHeader(r))) return null;

  let period: { from: string; to: string } | null = null;
  for (const row of rows) {
    if (!row || !row.some((v) => isLabel(cellText(v), PERIOD_LABELS))) continue;
    period = parsePeriod(row.map(cellText).join(' '));
    if (period) break;
  }
  if (!period) throw new XlsError('The period (from ~ to) was not found in the device report.');

  // Day columns: column c is the period's start + c days (the header row of day numbers says so).
  const start = new Date(`${period.from}T00:00:00Z`);
  const span = Math.round((Date.parse(period.to) - Date.parse(period.from)) / 86_400_000) + 1;
  const dateOfColumn = (c: number) => (c < span ? iso(new Date(start.getTime() + c * 86_400_000)) : null);

  const people: DevicePerson[] = [];
  for (let r = 0; r < rows.length; r++) {
    if (!isHeader(r)) continue;
    const header = rows[r] ?? [];
    const deviceId = valueAfter(header, ID_LABELS).replace(/\.0$/, '');
    if (!deviceId) continue;
    const cells = isHeader(r + 1) ? [] : rows[r + 1] ?? [];
    const days: Record<string, string[]> = {};
    cells.forEach((v, c) => {
      const date = dateOfColumn(c);
      const punches = date ? punchesIn(cellText(v)) : [];
      if (date && punches.length) days[date] = punches;
    });
    people.push({ deviceId, name: valueAfter(header, NAME_LABELS), department: valueAfter(header, DEPT_LABELS), days });
  }
  return { ...period, people };
}

/** The punch report inside a device .xls export. */
export function readDeviceReport(file: Buffer): DeviceReport {
  const sheets = readXls(file);
  // The device's summary sheets carry the same employee numbers: the punch sheet is the one with punches.
  let problem: Error | null = null;
  for (const sheet of sheets) {
    try {
      const report = readPunchSheet(sheet);
      if (report && report.people.some((p) => Object.keys(p.days).length)) return report;
    } catch (error) {
      problem ??= error instanceof Error ? error : null;
    }
  }
  if (problem) throw problem;
  throw new XlsError('No punch records were found. Export the "attendance records" report from the device.');
}
