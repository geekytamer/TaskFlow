import type Database from 'better-sqlite3';
import { HttpError } from '../http';
import type { Invoice, VendorBill } from '../types';
import type { FileKind } from './library-store';

/**
 * What the library keeps about a file beyond where it is and who sees it
 * (spec 2026-12-12, stages 2 and 3): a contract's other side and dates, a
 * design's review, a small picture, and each person's own stars and recently
 * opened files. Who may read or change any of it is library-guard.ts's answer
 * about the file itself.
 */

export interface Contract { party?: string; startsOn?: string; endsOn?: string }

export const REVIEW_STATUSES = ['draft', 'waiting', 'changes', 'approved'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export interface Review { status: ReviewStatus; note?: string; byName?: string; at?: string }

export const TERM_STATES = ['active', 'soon', 'expired', 'open'] as const;
export type TermState = (typeof TERM_STATES)[number];

const dayOf = (d: Date): string => d.toISOString().slice(0, 10);
/** Today where the companies are (Muscat, UTC+4): an invoice due today is not late at midnight UTC. */
export const today = (now = new Date()): string => dayOf(new Date(now.getTime() + 4 * 36e5));

/** Where a dated paper or contract stands: 'soon' within 60 days of its end, through its last day; 'open' without an end date. */
export function termState(endsOn: string | undefined, now = new Date()): TermState {
  if (!endsOn) return 'open';
  const days = Math.round((Date.parse(endsOn) - Date.parse(today(now))) / 864e5);
  return days < 0 ? 'expired' : days <= 60 ? 'soon' : 'active';
}

// ── Invoices and supplier bills, as the library lists them ───────────

export const PAY_STATES = ['draft', 'unpaid', 'overdue', 'paid'] as const;
export type PayState = (typeof PAY_STATES)[number];

export interface InvoiceRow {
  id: string;
  kind: 'invoice' | 'bill';
  number: string;
  /** The supplier's own number on a bill. */
  ref?: string;
  party: string;
  issuedOn: string;
  dueOn: string;
  amount: number;
  /** Still to be paid; 0 for a draft. */
  left: number;
  currency: string;
  state: PayState;
}

/** Worked out from what is left and the due date, so a status nobody refreshed still reads right. */
export function payState(status: string, left: number, dueDate: Date, now = new Date()): PayState {
  if (status === 'Draft') return 'draft';
  if (status === 'Paid' || left <= 0.0001) return 'paid';
  return today(dueDate) < today(now) ? 'overdue' : 'unpaid';
}

const row = (base: Omit<InvoiceRow, 'state' | 'left' | 'issuedOn' | 'dueOn'>, d: Pick<Invoice, 'issueDate' | 'dueDate' | 'outstandingAmount'> & { status: string }): InvoiceRow => {
  const left = d.outstandingAmount ?? base.amount;
  const state = payState(d.status, left, d.dueDate);
  return { ...base, issuedOn: today(d.issueDate), dueOn: today(d.dueDate), state, left: state === 'draft' || state === 'paid' ? 0 : left };
};
export const invoiceRow = (i: Invoice, party: string, companyCurrency: string): InvoiceRow =>
  row({ id: i.id, kind: 'invoice', number: i.invoiceNumber, party, amount: i.total, currency: i.currency || companyCurrency }, i);
export const billRow = (b: VendorBill, companyCurrency: string): InvoiceRow =>
  row({ id: b.id, kind: 'bill', number: b.billNumber, ref: b.referenceInvoiceNumber || undefined, party: b.vendorName, amount: b.amount, currency: companyCurrency }, b);

// ── Pictures ─────────────────────────────────────────────────────────

const THUMB_MAX = 80 * 1024;
/** The small picture sent with an upload (the browser makes it), as bytes and type; undefined when there is none. */
export function thumbIn(value: unknown): Buffer | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const bytes = typeof value === 'string' ? Buffer.from(value.slice(value.indexOf(',') + 1), 'base64') : undefined;
  if (!bytes || !thumbType(bytes) || bytes.length > THUMB_MAX) throw new HttpError(400, 'thumbBase64 must be a small JPEG or WebP picture.');
  return bytes;
}
export const thumbType = (bytes: Buffer): string | undefined => {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return undefined;
};

const key = (kind: string, id: string) => `${kind}:${id}`;
const RECENT_KEPT = 50;

export class LibraryDetails {
  constructor(private readonly db: Database.Database) {}

  /** Migration 196. */
  static migrate(db: Database.Database): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS library_contracts (
        sourceKind TEXT NOT NULL, sourceId TEXT NOT NULL, party TEXT, startsOn TEXT, endsOn TEXT,
        PRIMARY KEY (sourceKind, sourceId)
      );
      CREATE TABLE IF NOT EXISTS library_reviews (
        sourceKind TEXT NOT NULL, sourceId TEXT NOT NULL, status TEXT NOT NULL, note TEXT,
        byUserId TEXT, byName TEXT, askedBy TEXT, at TEXT NOT NULL,
        PRIMARY KEY (sourceKind, sourceId)
      );
      CREATE TABLE IF NOT EXISTS library_thumbs (sourceId TEXT PRIMARY KEY, content BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS library_marks (
        userId TEXT NOT NULL, mark TEXT NOT NULL, sourceKind TEXT NOT NULL, sourceId TEXT NOT NULL, at TEXT NOT NULL,
        PRIMARY KEY (userId, mark, sourceKind, sourceId)
      );
      CREATE INDEX IF NOT EXISTS idx_library_marks_file ON library_marks (sourceKind, sourceId);
    `);
    for (const [kind, table] of [['attachment', 'record_attachments'], ['document', 'documents']]) {
      db.exec(`CREATE TRIGGER IF NOT EXISTS library_${kind}_details_gone AFTER DELETE ON ${table} BEGIN
        DELETE FROM library_contracts WHERE sourceKind = '${kind}' AND sourceId = OLD.id;
        DELETE FROM library_reviews WHERE sourceKind = '${kind}' AND sourceId = OLD.id;
        DELETE FROM library_marks WHERE sourceKind = '${kind}' AND sourceId = OLD.id;
        ${kind === 'attachment' ? 'DELETE FROM library_thumbs WHERE sourceId = OLD.id;' : ''}
      END;`);
    }
    db.exec('CREATE TRIGGER IF NOT EXISTS library_marks_user_gone AFTER DELETE ON users BEGIN DELETE FROM library_marks WHERE userId = OLD.id; END;');
  }

  // ── Contracts ──────────────────────────────────────────────────────

  contract(kind: FileKind, id: string): Contract | undefined {
    const r = this.db.prepare('SELECT party, startsOn, endsOn FROM library_contracts WHERE sourceKind = ? AND sourceId = ?').get(kind, id) as any;
    return r ? toContract(r) : undefined;
  }
  contracts(): Map<string, Contract> {
    return new Map((this.db.prepare('SELECT * FROM library_contracts').all() as any[]).map((r) => [key(r.sourceKind, r.sourceId), toContract(r)]));
  }
  setContract(kind: FileKind, id: string, c: Contract): void {
    if (!c.party && !c.startsOn && !c.endsOn) {
      this.db.prepare('DELETE FROM library_contracts WHERE sourceKind = ? AND sourceId = ?').run(kind, id);
      return;
    }
    this.db.prepare('INSERT OR REPLACE INTO library_contracts (sourceKind, sourceId, party, startsOn, endsOn) VALUES (?, ?, ?, ?, ?)')
      .run(kind, id, c.party ?? null, c.startsOn ?? null, c.endsOn ?? null);
  }
  /** Contracts with an end date, for the reminders. */
  ending(): Array<{ kind: FileKind; id: string; endsOn: string }> {
    return this.db.prepare('SELECT sourceKind AS kind, sourceId AS id, endsOn FROM library_contracts WHERE endsOn IS NOT NULL').all() as any[];
  }

  // ── Reviews ────────────────────────────────────────────────────────

  review(kind: FileKind, id: string): Review & { askedById?: string } {
    const r = this.db.prepare('SELECT * FROM library_reviews WHERE sourceKind = ? AND sourceId = ?').get(kind, id) as any;
    return r ? { ...toReview(r), askedById: r.askedBy ?? undefined } : { status: 'draft' };
  }
  reviews(): Map<string, Review> {
    return new Map((this.db.prepare('SELECT * FROM library_reviews').all() as any[]).map((r) => [key(r.sourceKind, r.sourceId), toReview(r)]));
  }
  setReview(kind: FileKind, id: string, status: ReviewStatus, by: { id: string; name?: string }, note?: string): void {
    // Who asked stays with the decision, so the answer finds them.
    const askedBy = status === 'waiting' ? by.id : this.review(kind, id).askedById ?? null;
    this.db.prepare('INSERT OR REPLACE INTO library_reviews (sourceKind, sourceId, status, note, byUserId, byName, askedBy, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(kind, id, status, note ?? null, by.id, by.name ?? null, askedBy, new Date().toISOString());
  }

  // ── Small pictures (attachments only) ──────────────────────────────

  setThumb(id: string, bytes: Buffer): void {
    this.db.prepare('INSERT OR REPLACE INTO library_thumbs (sourceId, content) VALUES (?, ?)').run(id, bytes);
  }
  thumb(id: string): Buffer | undefined {
    return (this.db.prepare('SELECT content FROM library_thumbs WHERE sourceId = ?').get(id) as { content: Buffer } | undefined)?.content;
  }
  withThumb(): Set<string> {
    return new Set((this.db.prepare('SELECT sourceId FROM library_thumbs').all() as Array<{ sourceId: string }>).map((r) => r.sourceId));
  }

  // ── A person's own marks: stars, and what they opened ──────────────

  marks(userId: string, mark: 'star' | 'open'): Map<string, string> {
    return new Map((this.db.prepare('SELECT sourceKind, sourceId, at FROM library_marks WHERE userId = ? AND mark = ?').all(userId, mark) as any[])
      .map((r) => [key(r.sourceKind, r.sourceId), r.at]));
  }
  mark(userId: string, mark: 'star' | 'open', kind: FileKind, id: string): void {
    this.db.prepare('INSERT OR REPLACE INTO library_marks (userId, mark, sourceKind, sourceId, at) VALUES (?, ?, ?, ?, ?)')
      .run(userId, mark, kind, id, new Date().toISOString());
    if (mark === 'open') {
      this.db.prepare(`DELETE FROM library_marks WHERE userId = ? AND mark = 'open' AND rowid NOT IN
        (SELECT rowid FROM library_marks WHERE userId = ? AND mark = 'open' ORDER BY at DESC, rowid DESC LIMIT ${RECENT_KEPT})`).run(userId, userId);
    }
  }
  unstar(userId: string, kind: FileKind, id: string): void {
    this.db.prepare("DELETE FROM library_marks WHERE userId = ? AND mark = 'star' AND sourceKind = ? AND sourceId = ?").run(userId, kind, id);
  }
}

const toContract = (r: any): Contract => ({ party: r.party ?? undefined, startsOn: r.startsOn ?? undefined, endsOn: r.endsOn ?? undefined });
const toReview = (r: any): Review => ({ status: r.status, note: r.note ?? undefined, byName: r.byName ?? undefined, at: r.at });
