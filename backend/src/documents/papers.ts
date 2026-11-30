import { HttpError } from '../http';
import type { RecordAttachment } from '../types';

/** A company's legal papers (spec 2026-11-30-group-one-profile, §6.1): files with a type and dates. */
export const PAPER_TYPES = ['commercial_register', 'tax_certificate', 'chamber', 'municipal_license', 'bank_iban', 'lease', 'other'] as const;
export type PaperType = (typeof PAPER_TYPES)[number];

export interface PaperDetails { paperType?: PaperType | null; paperNumber?: string | null; issuedOn?: string | null; expiresOn?: string | null }

const day = (value: unknown, field: string): string | null => {
  if (value === null || value === '') return null;
  const s = typeof value === 'string' ? value : '';
  const d = new Date(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
    throw new HttpError(400, `${field} must be a date like 2026-12-31.`);
  }
  return s;
};

/** The paper details in a request body; only what was sent. */
export function parsePaper(body: Record<string, unknown>): PaperDetails {
  const out: PaperDetails = {};
  if (body.paperType !== undefined) {
    if (body.paperType === null || body.paperType === '') out.paperType = null;
    else if ((PAPER_TYPES as readonly unknown[]).includes(body.paperType)) out.paperType = body.paperType as PaperType;
    else throw new HttpError(400, 'Unknown paper type.');
  }
  if (body.paperNumber !== undefined) {
    const s = typeof body.paperNumber === 'string' ? body.paperNumber.trim().slice(0, 80) : '';
    out.paperNumber = s || null;
  }
  if (body.issuedOn !== undefined) out.issuedOn = day(body.issuedOn, 'issuedOn');
  if (body.expiresOn !== undefined) out.expiresOn = day(body.expiresOn, 'expiresOn');
  return out;
}

/** Details belong to a paper: a file without a type keeps none. */
export const withoutType = (d: PaperDetails): PaperDetails => (d.paperType ? d : { paperType: null, paperNumber: null, issuedOn: null, expiresOn: null });

export function assertPaper(entityType: string, d: PaperDetails): void {
  const any = d.paperType || d.paperNumber || d.issuedOn || d.expiresOn;
  if (any && entityType !== 'company') throw new HttpError(400, 'Only a company file can be a company paper.');
  if (d.issuedOn && d.expiresOn && d.expiresOn < d.issuedOn) throw new HttpError(400, 'The expiry date is before the issue date.');
}

/** When a paper took effect: its issue date; without one, when it was added, but never after it expired (an old copy uploaded today is still old). */
const since = (p: RecordAttachment): string => {
  if (p.issuedOn) return p.issuedOn;
  const added = new Date(p.createdAt).toISOString().slice(0, 10);
  return p.expiresOn && p.expiresOn < added ? p.expiresOn : added;
};

export const newestFirst = (a: RecordAttachment, b: RecordAttachment): number =>
  since(b).localeCompare(since(a)) || (b.expiresOn ?? '').localeCompare(a.expiresOn ?? '')
  || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();

/** The current paper of each type. "Other" papers are all current: they are different papers. */
export function currentPapers(papers: RecordAttachment[]): RecordAttachment[] {
  const seen = new Set<string>();
  return [...papers].sort(newestFirst).filter((p) => {
    if (p.paperType === 'other') return true;
    if (seen.has(p.paperType!)) return false;
    seen.add(p.paperType!);
    return true;
  });
}

/** The reminder a paper is due: 'expired', 7, 30 or 60 days before; null when none. */
export function reminderStep(expiresOn: string, now: Date): { step: string; days: number } | null {
  const today = new Date(now.toISOString().slice(0, 10)).getTime();
  const days = Math.round((new Date(expiresOn).getTime() - today) / 864e5);
  if (days < 0) return { step: 'expired', days };
  for (const n of [7, 30, 60]) if (days <= n) return { step: String(n), days };
  return null;
}
