import type Database from 'better-sqlite3';
import { v4 as uuid } from 'uuid';
import type { DataStore } from '../data/store';
import { reminderStep } from '../documents/papers';
import { HttpError } from '../http';
import type { Employee } from '../types';

/**
 * A person's files on their employee record: contract, CV, passport, ID or
 * residence card, visa, certificates. Kept apart from the documents library:
 * these are personal papers, seen by HR with the personal IDs field and by the
 * person themself, nobody else.
 *
 * HR adds a file and it counts at once. A file the person sends from My HR
 * waits (Pending) and changes nothing until HR approves it. Older files of a
 * type stay as history; the newest approved one is current. Expiring IDs
 * remind HR and the person 60, 30 and 7 days before, and on expiry.
 */
export const EMPLOYEE_FILES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS employee_files (
    id TEXT PRIMARY KEY,
    companyId TEXT NOT NULL,
    employeeId TEXT NOT NULL,
    fileType TEXT NOT NULL,
    number TEXT,
    issuedOn TEXT,
    expiresOn TEXT,
    note TEXT,
    fileName TEXT NOT NULL,
    mimeType TEXT,
    sizeBytes INTEGER NOT NULL DEFAULT 0,
    content BLOB NOT NULL,
    status TEXT NOT NULL DEFAULT 'approved',
    sentBySelf INTEGER NOT NULL DEFAULT 0,
    createdByUserId TEXT,
    createdByName TEXT,
    reviewedByUserId TEXT,
    reviewedByName TEXT,
    reviewedAt TEXT,
    reviewNote TEXT,
    createdAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_employee_files_employee ON employee_files (employeeId, fileType, status);
  CREATE INDEX IF NOT EXISTS idx_employee_files_company ON employee_files (companyId, status);
`;

export const EMPLOYEE_FILE_TYPES = ['contract', 'cv', 'passport', 'id_card', 'visa', 'certificate', 'other'] as const;
export type EmployeeFileType = (typeof EMPLOYEE_FILE_TYPES)[number];
/** Every employee should have these. */
export const REQUIRED_FILE_TYPES: EmployeeFileType[] = ['contract', 'passport', 'id_card'];
/** The kinds' names, for notifications (English, Arabic). */
const KIND_NAMES: Record<EmployeeFileType, [string, string]> = {
  contract: ['Employment contract', 'عقد العمل'],
  cv: ['CV', 'السيرة الذاتية'],
  passport: ['Passport', 'جواز السفر'],
  id_card: ['Civil ID / residence card', 'البطاقة المدنية / الإقامة'],
  visa: ['Visa', 'التأشيرة'],
  certificate: ['Certificate', 'الشهادة'],
  other: ['File', 'الملف'],
};
/** Several of these are different papers, all current. */
const MANY: EmployeeFileType[] = ['certificate', 'other'];
export type EmployeeFileStatus = 'pending' | 'approved' | 'rejected';
export const MAX_EMPLOYEE_FILE_BYTES = 10 * 1024 * 1024;

export interface EmployeeFile {
  id: string;
  companyId: string;
  employeeId: string;
  fileType: EmployeeFileType;
  number?: string;
  issuedOn?: string;
  expiresOn?: string;
  note?: string;
  fileName: string;
  mimeType?: string;
  sizeBytes: number;
  status: EmployeeFileStatus;
  /** Sent by the person from My HR (HR reviews it). */
  sentBySelf: boolean;
  createdByName?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewNote?: string;
  createdAt: string;
  /** The approved file that counts for its type now. */
  current: boolean;
}

export interface EmployeeFileInput {
  fileType: EmployeeFileType;
  number?: string;
  issuedOn?: string;
  expiresOn?: string;
  note?: string;
  fileName: string;
  mimeType?: string;
  content: Buffer;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const bad = (message: string) => new HttpError(400, message);
const dayOrUndefined = (v: unknown, field: string): string | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || !DAY.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) {
    throw bad(`${field} must be a date like 2026-12-31.`);
  }
  return v;
};
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/** A file from a request body: its type, details and bytes (base64 or a data: URL). */
export function parseEmployeeFile(body: Record<string, unknown>): EmployeeFileInput {
  if (!(EMPLOYEE_FILE_TYPES as readonly unknown[]).includes(body.fileType)) throw bad('Choose the kind of file.');
  const fileName = text(body.fileName, 200);
  if (!fileName) throw bad('fileName is required.');
  const raw = typeof body.contentBase64 === 'string' ? body.contentBase64 : '';
  const base64 = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw;
  const content = Buffer.from(base64, 'base64');
  if (!content.length) throw bad('Attach the file.');
  if (content.length > MAX_EMPLOYEE_FILE_BYTES) throw new HttpError(413, 'A file is 10 MB at most.');
  const issuedOn = dayOrUndefined(body.issuedOn, 'issuedOn');
  const expiresOn = dayOrUndefined(body.expiresOn, 'expiresOn');
  if (issuedOn && expiresOn && expiresOn < issuedOn) throw bad('The expiry date is before the issue date.');
  return {
    fileType: body.fileType as EmployeeFileType,
    number: text(body.number, 80),
    issuedOn,
    expiresOn,
    note: text(body.note, 500),
    fileName,
    mimeType: text(body.mimeType, 120),
    content,
  };
}

const COLUMNS = 'id, companyId, employeeId, fileType, number, issuedOn, expiresOn, note, fileName, mimeType, sizeBytes, status, sentBySelf, createdByName, reviewedByName, reviewedAt, reviewNote, createdAt';

const decode = (r: any): Omit<EmployeeFile, 'current'> => ({
  id: r.id,
  companyId: r.companyId,
  employeeId: r.employeeId,
  fileType: r.fileType,
  number: r.number ?? undefined,
  issuedOn: r.issuedOn ?? undefined,
  expiresOn: r.expiresOn ?? undefined,
  note: r.note ?? undefined,
  fileName: r.fileName,
  mimeType: r.mimeType ?? undefined,
  sizeBytes: Number(r.sizeBytes) || 0,
  status: r.status,
  sentBySelf: !!r.sentBySelf,
  createdByName: r.createdByName ?? undefined,
  reviewedByName: r.reviewedByName ?? undefined,
  reviewedAt: r.reviewedAt ?? undefined,
  reviewNote: r.reviewNote ?? undefined,
  createdAt: r.createdAt,
});

/** Newest paper first: by issue date (or the day it was added), then the one added last. */
const newestFirst = (a: Omit<EmployeeFile, 'current'>, b: Omit<EmployeeFile, 'current'>) =>
  (b.issuedOn ?? b.createdAt.slice(0, 10)).localeCompare(a.issuedOn ?? a.createdAt.slice(0, 10))
  || b.createdAt.localeCompare(a.createdAt);

/** Mark which approved file counts for each type. */
export function markCurrent(files: Array<Omit<EmployeeFile, 'current'>>): EmployeeFile[] {
  const seen = new Set<string>();
  const current = new Set<string>();
  for (const f of [...files].filter((x) => x.status === 'approved').sort(newestFirst)) {
    if (MANY.includes(f.fileType)) { current.add(f.id); continue; }
    if (seen.has(f.fileType)) continue;
    seen.add(f.fileType);
    current.add(f.id);
  }
  return files.map((f) => ({ ...f, current: current.has(f.id) }));
}

export interface PersonFiles {
  employeeId: string;
  name: string;
  /** Required kinds with no approved file. */
  missing: EmployeeFileType[];
  /** Current files expired or expiring within 60 days. */
  expiring: Array<{ id: string; fileType: EmployeeFileType; expiresOn: string; days: number }>;
  pending: number;
  files: number;
}

export interface Actor { userId?: string; name?: string }

export class EmployeeFiles {
  constructor(private readonly db: Database.Database, private readonly store: DataStore) {}

  list(employeeId: string): EmployeeFile[] {
    return markCurrent((this.db.prepare(`SELECT ${COLUMNS} FROM employee_files WHERE employeeId = ? ORDER BY createdAt DESC`).all(employeeId) as any[]).map(decode))
      .sort((a, b) => Number(b.current) - Number(a.current) || newestFirst(a, b));
  }

  get(id: string): EmployeeFile | undefined {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM employee_files WHERE id = ?`).get(id) as any;
    if (!row) return undefined;
    return this.list(row.employeeId).find((f) => f.id === id);
  }

  content(id: string): { fileName: string; mimeType?: string; content: Buffer } | undefined {
    const row = this.db.prepare('SELECT fileName, mimeType, content FROM employee_files WHERE id = ?').get(id) as any;
    return row ? { fileName: row.fileName, mimeType: row.mimeType ?? undefined, content: row.content as Buffer } : undefined;
  }

  /** Each person of the company: what is missing, expiring, waiting for review. */
  overview(companyId: string, now = new Date()): PersonFiles[] {
    const rows = (this.db.prepare(`SELECT ${COLUMNS} FROM employee_files WHERE companyId = ?`).all(companyId) as any[]).map(decode);
    const byPerson = new Map<string, Array<Omit<EmployeeFile, 'current'>>>();
    for (const r of rows) byPerson.set(r.employeeId, [...(byPerson.get(r.employeeId) ?? []), r]);
    return this.store.listEmployees(companyId).filter((e) => e.status !== 'Terminated').map((e) => {
      const files = markCurrent(byPerson.get(e.id) ?? []);
      const current = files.filter((f) => f.current);
      return {
        employeeId: e.id,
        name: e.name,
        missing: REQUIRED_FILE_TYPES.filter((t) => !current.some((f) => f.fileType === t)),
        expiring: current.flatMap((f) => {
          const due = f.expiresOn ? reminderStep(f.expiresOn, now) : null;
          return due ? [{ id: f.id, fileType: f.fileType, expiresOn: f.expiresOn!, days: due.days }] : [];
        }),
        pending: files.filter((f) => f.status === 'pending').length,
        files: files.length,
      };
    });
  }

  /** HR adds a file (approved at once), or the person sends one (pending until HR approves). */
  add(employee: Employee, input: EmployeeFileInput, actor: Actor, bySelf: boolean): EmployeeFile {
    const id = uuid();
    this.db.prepare(`INSERT INTO employee_files (id, companyId, employeeId, fileType, number, issuedOn, expiresOn, note, fileName, mimeType, sizeBytes, content, status, sentBySelf, createdByUserId, createdByName, createdAt)
      VALUES (@id, @companyId, @employeeId, @fileType, @number, @issuedOn, @expiresOn, @note, @fileName, @mimeType, @sizeBytes, @content, @status, @sentBySelf, @createdByUserId, @createdByName, @createdAt)`)
      .run({
        id, companyId: employee.companyId, employeeId: employee.id, fileType: input.fileType,
        number: input.number ?? null, issuedOn: input.issuedOn ?? null, expiresOn: input.expiresOn ?? null, note: input.note ?? null,
        fileName: input.fileName, mimeType: input.mimeType ?? null, sizeBytes: input.content.length, content: input.content,
        status: bySelf ? 'pending' : 'approved', sentBySelf: bySelf ? 1 : 0,
        createdByUserId: actor.userId ?? null, createdByName: actor.name ?? null, createdAt: new Date().toISOString(),
      });
    if (bySelf) {
      this.store.notify({
        companyId: employee.companyId, userIds: this.hrPeople(employee.companyId), type: 'employee_file',
        title: `${employee.name} sent a file to review: ${input.fileName}`,
        data: { tKey: 'notif.employeeFileSent.t', name: employee.name, file: input.fileName },
        link: `/hr/employees?files=${employee.id}`, entityType: 'employee_file', entityId: id,
      });
    }
    return this.get(id)!;
  }

  /** HR approves or turns down a file the person sent. */
  review(id: string, decision: 'approved' | 'rejected', actor: Actor, note?: string): EmployeeFile {
    const file = this.get(id);
    if (!file) throw new HttpError(404, 'File not found.');
    if (file.status !== 'pending') throw new HttpError(409, 'This file was already reviewed.');
    this.db.prepare('UPDATE employee_files SET status = ?, reviewedByUserId = ?, reviewedByName = ?, reviewedAt = ?, reviewNote = ? WHERE id = ?')
      .run(decision, actor.userId ?? null, actor.name ?? null, new Date().toISOString(), note?.trim().slice(0, 500) || null, id);
    const employee = this.store.getEmployeeById(file.employeeId);
    if (employee?.userId) {
      const approved = decision === 'approved';
      this.store.notify({
        companyId: file.companyId, userIds: [employee.userId], type: 'employee_file',
        title: `${approved ? 'Approved' : 'Not approved'}: ${file.fileName}`,
        body: note?.trim() || undefined,
        data: { tKey: approved ? 'notif.employeeFileApproved.t' : 'notif.employeeFileRejected.t', file: file.fileName },
        link: '/hr/me', entityType: 'employee_file', entityId: `${id}:${decision}`,
      });
    }
    return this.get(id)!;
  }

  remove(id: string): void {
    this.db.prepare('DELETE FROM employee_files WHERE id = ?').run(id);
  }

  removeOfEmployee(employeeId: string): void {
    this.db.prepare('DELETE FROM employee_files WHERE employeeId = ?').run(employeeId);
  }

  /** Who looks after the company's people: holders of HR edit rights. */
  private hrPeople(companyId: string): string[] {
    return this.store.listUserIdsWithPermission(companyId, 'hr:write', ['Admin', 'Manager']);
  }

  /** Expiring IDs and contracts: HR and the person, once per step (60, 30, 7 days, expired) for that expiry date. */
  sweepExpiry(now = new Date()): number {
    const companies = this.db.prepare("SELECT DISTINCT companyId FROM employee_files WHERE status = 'approved' AND expiresOn IS NOT NULL").all() as Array<{ companyId: string }>;
    let count = 0;
    for (const { companyId } of companies) {
      const hr = this.hrPeople(companyId);
      for (const person of this.overview(companyId, now)) {
        if (!person.expiring.length) continue;
        const employee = this.store.getEmployeeById(person.employeeId);
        for (const f of person.expiring) {
          const step = reminderStep(f.expiresOn, now)!.step;
          const expired = step === 'expired';
          const [kindEn, kindAr] = KIND_NAMES[f.fileType];
          const data = { tKey: expired ? 'notif.employeeFileExpired.t' : 'notif.employeeFileExpiring.t', bKey: 'notif.paperExpiry.b', name: person.name, kindEn, kindAr, date: f.expiresOn };
          const base = {
            companyId, type: 'employee_file' as const, data, entityType: 'employee_file', entityId: `${f.id}:${f.expiresOn}:${step}`,
            title: `${expired ? 'Expired' : 'Expiring'}: ${kindEn} of ${person.name}`, body: `Expiry date ${f.expiresOn}.`,
            dedupeWithinMs: 10 * 365 * 864e5,
          };
          count += this.store.notify({ ...base, userIds: hr, link: `/hr/employees?files=${person.employeeId}` }).length;
          if (employee?.userId) count += this.store.notify({ ...base, userIds: [employee.userId], link: '/hr/me' }).length;
        }
      }
    }
    return count;
  }
}
