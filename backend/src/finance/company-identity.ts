import type Database from 'better-sqlite3';
import { HttpError } from '../http';
import type { CompanyIdentity, InvoiceTemplate } from '../types';

/**
 * What a company puts on its papers: logo, letterhead, stamp, signature and
 * colour, kept once per issuing company. A template that follows it is drawn
 * with it wherever it is read (store.decodeInvoiceTemplate); any other prints
 * as it was made. The screen does the same overlay while a template is being
 * edited (frontend finance/doc/identity.ts), and a test keeps the two alike.
 */

const MAX_PICTURE_CHARS = 4_000_000;
const HEX = /^#[0-9a-f]{6}$/i;
const PICTURES = ['logoUrl', 'letterheadImageUrl', 'stampUrl', 'signatureUrl'] as const;
const SIDES = ['top', 'right', 'bottom', 'left'] as const;
export const PLAIN_SPACE = { top: 15, right: 15, bottom: 15, left: 15 };

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Validates an identity from a request; what is left out or empty is not part of it. */
export function parseIdentity(input: unknown): CompanyIdentity {
  if (!isRecord(input)) throw new HttpError(400, 'identity must be an object.');
  const identity: CompanyIdentity = { primaryColor: '#111827', space: { ...PLAIN_SPACE } };
  for (const key of PICTURES) {
    const value = input[key];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' || !/^data:image\/[a-z0-9.+-]+;base64,/i.test(value)) throw new HttpError(400, `identity.${key} must be an uploaded image.`);
    if (value.length > MAX_PICTURE_CHARS) throw new HttpError(400, `identity.${key} is too large.`);
    identity[key] = value;
  }
  // The colour ends up in CSS, so only plain #rrggbb ever gets through.
  if (typeof input.primaryColor !== 'string' || !HEX.test(input.primaryColor)) throw new HttpError(400, 'identity.primaryColor must be a colour like #0f4c5c.');
  identity.primaryColor = input.primaryColor.toLowerCase();
  if (input.space !== undefined) {
    if (!isRecord(input.space)) throw new HttpError(400, 'identity.space must be an object.');
    for (const side of SIDES) {
      const mm = input.space[side];
      if (typeof mm !== 'number' || !Number.isFinite(mm) || mm < 0 || mm > 100) throw new HttpError(400, `identity.space.${side} must be between 0 and 100.`);
      identity.space[side] = mm;
    }
  }
  return identity;
}

const STYLE_COLOURS = ['color', 'background'] as const;

/** The design in another main colour, also where the old one was written into its pieces. */
function recolour(doc: Record<string, unknown>, colour: string): Record<string, unknown> {
  const theme = doc.theme as Record<string, unknown>;
  const primary = String(theme.primaryColor ?? '').toLowerCase();
  const accent = String(theme.accentColor ?? '').toLowerCase();
  // A look has one colour; a design drawn by hand keeps its second one.
  const old = new Set([primary, ...(doc.look ? [accent] : [])].filter(Boolean));
  const same = (value: unknown) => (typeof value === 'string' && old.has(value.toLowerCase()) ? colour : value);
  const paint = (block: unknown): unknown => {
    if (!isRecord(block)) return block;
    const next = { ...block };
    if (isRecord(block.style)) {
      const style: Record<string, unknown> = { ...block.style };
      for (const key of STYLE_COLOURS) if (style[key]) style[key] = same(style[key]);
      if (isRecord(style.border) && style.border.color) style.border = { ...style.border, color: same(style.border.color) };
      next.style = style;
    }
    if (Array.isArray(block.children)) next.children = block.children.map(paint);
    return next;
  };
  return {
    ...doc,
    theme: { ...theme, primaryColor: colour, accentColor: old.has(accent) ? colour : theme.accentColor },
    body: Array.isArray(doc.body) ? doc.body.map(paint) : doc.body,
  };
}

/** The template as it prints with its company's identity. */
export function withIdentity<T extends Partial<InvoiceTemplate>>(template: T, identity: CompanyIdentity): T {
  const doc = isRecord(template.doc) && isRecord(template.doc.theme) && isRecord(template.doc.page) ? template.doc : undefined;
  const page = doc?.page as Record<string, unknown> | undefined;
  // A sheet lying sideways has no room for an upright letterhead.
  const letterhead = page?.orientation === 'landscape' ? undefined : identity.letterheadImageUrl;
  const painted = doc && recolour(doc, identity.primaryColor);
  const oneColour = Boolean(doc?.look) || (template.primaryColor ?? '').toLowerCase() === (template.accentColor ?? '').toLowerCase();
  const { space } = identity;
  // A design of the easy setup is rebuilt from its choices, so the room is kept there too.
  const easy = doc && isRecord(doc.easy) ? { easy: { ...doc.easy, space: { top: space.top, bottom: space.bottom, sides: space.left } } } : {};
  return {
    ...template,
    primaryColor: identity.primaryColor,
    ...(oneColour ? { accentColor: identity.primaryColor } : {}),
    logoUrl: identity.logoUrl,
    stampUrl: identity.stampUrl,
    signatureUrl: identity.signatureUrl,
    letterheadImageUrl: letterhead,
    letterheadPdfUrl: undefined,
    // The letterhead carries the company's own top and bottom.
    ...(letterhead ? { headerImageUrl: undefined, footerImageUrl: undefined } : {}),
    ...(!doc && letterhead ? { pageSpace: { ...space } } : template.pageSpace ? { pageSpace: undefined } : {}),
    ...(painted ? { doc: letterhead ? { ...painted, page: { ...page, margin: { ...space } }, ...easy } : painted } : {}),
  };
}

/** A first identity out of the papers the company already uploaded on its templates. */
export function suggestIdentity(templates: InvoiceTemplate[], companyLogo?: string): CompanyIdentity {
  const picture = (value?: string | null) => (value?.startsWith('data:image/') ? value : undefined);
  const inOrder = [...templates].sort((a, b) => Number(b.docType === 'invoice') - Number(a.docType === 'invoice') || Number(b.isDefault) - Number(a.isDefault));
  const paper = inOrder.find((t) => picture(t.letterheadImageUrl));
  const first = paper ?? inOrder[0];
  const margin = ((paper?.doc as { page?: { margin?: Record<string, unknown> } } | undefined)?.page?.margin) ?? {};
  const space = Object.fromEntries(SIDES.map((side) => [side, typeof margin[side] === 'number' ? margin[side] : PLAIN_SPACE[side]])) as CompanyIdentity['space'];
  const of = (key: (typeof PICTURES)[number]) => picture(first?.[key]) ?? inOrder.map((t) => picture(t[key])).find(Boolean);
  const found = { logoUrl: of('logoUrl') ?? picture(companyLogo), letterheadImageUrl: picture(paper?.letterheadImageUrl), stampUrl: of('stampUrl'), signatureUrl: of('signatureUrl') };
  return {
    ...Object.fromEntries(Object.entries(found).filter(([, value]) => value)),
    primaryColor: HEX.test(first?.primaryColor ?? '') ? first!.primaryColor.toLowerCase() : '#111827',
    space,
  };
}

export class CompanyIdentityStore {
  constructor(private readonly db: Database.Database) {}

  static migrate(db: Database.Database): void {
    db.exec(`CREATE TABLE IF NOT EXISTS company_identity (
      companyId TEXT PRIMARY KEY, data TEXT NOT NULL, updatedAt TEXT NOT NULL, updatedBy TEXT
    )`);
    const cols = (db.prepare(`PRAGMA table_info('invoice_templates')`).all() as Array<{ name: string }>).map((c) => c.name);
    if (!cols.includes('followsIdentity')) db.exec('ALTER TABLE invoice_templates ADD COLUMN followsIdentity INTEGER NOT NULL DEFAULT 0;');
    if (!cols.includes('pageSpace')) db.exec('ALTER TABLE invoice_templates ADD COLUMN pageSpace TEXT;');
  }

  get(companyId: string): CompanyIdentity | undefined {
    const row = this.db.prepare('SELECT data FROM company_identity WHERE companyId = ?').get(companyId) as { data: string } | undefined;
    if (!row) return undefined;
    try { return JSON.parse(row.data) as CompanyIdentity; } catch { return undefined; }
  }

  save(companyId: string, identity: CompanyIdentity, userId: string | null): CompanyIdentity {
    this.db.prepare(`INSERT INTO company_identity (companyId, data, updatedAt, updatedBy) VALUES (?, ?, ?, ?)
      ON CONFLICT(companyId) DO UPDATE SET data = excluded.data, updatedAt = excluded.updatedAt, updatedBy = excluded.updatedBy`)
      .run(companyId, JSON.stringify(identity), new Date().toISOString(), userId);
    return identity;
  }
}
