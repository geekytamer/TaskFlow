import type Database from 'better-sqlite3';
import { createHash, randomUUID as uuid } from 'node:crypto';
import type { DataStore } from '../data/store';
import type { CampaignDeliverable, Contact } from '../types';

/**
 * Influencer agreements (owner 2026-12-09): every influencer on a campaign has
 * an agreement ready to send — what they post, by when, what they are paid,
 * and the company's terms. A draft follows the campaign as it changes; once
 * sent, the agreement is frozen so the influencer accepts exactly what they
 * were sent. The share link is the agreement's random id, like an invoice.
 */

export type AgreementStatus = 'draft' | 'sent' | 'accepted' | 'declined';
export const agreementStatuses: AgreementStatus[] = ['draft', 'sent', 'accepted', 'declined'];

export interface AgreementItem { title: string; platform?: string; dueDate?: string; shootDate?: string }

/**
 * How the influencer signed: their drawn signature and the proof kept with it
 * (Oman's Electronic Transactions Law weighs an e-signature by such evidence).
 */
export interface AgreementSignature {
  /** The drawn signature, a PNG data URL. */
  image?: string;
  /** The number the WhatsApp code went to; verified means they typed it back. */
  phone?: string;
  verified: boolean;
  ip?: string;
  userAgent?: string;
  /** SHA-256 of the agreement exactly as signed. */
  hash: string;
  at: string;
}

/** A fingerprint of the content: any later change to the text gives another one. */
export function agreementHash(content: unknown): string {
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

/** What the agreement says: built live for a draft, frozen once sent. */
export interface AgreementContent {
  companyName: string;
  influencerName: string;
  handles: string[];
  campaignName: string;
  clientName?: string;
  startDate?: string;
  endDate?: string;
  items: AgreementItem[];
  fee: number;
  currency: string;
  /** Arabic terms. */
  terms: string;
  /** English terms, printed beside the Arabic. */
  termsEn: string;
}

export interface CampaignAgreement {
  id: string;
  companyId: string;
  campaignId: string;
  contactId: string;
  status: AgreementStatus;
  /** Terms written for this agreement only (Arabic, English); empty means the company's default. */
  terms?: string;
  termsEn?: string;
  sentAt?: string;
  acceptedAt?: string;
  acceptedName?: string;
  declinedAt?: string;
  declineReason?: string;
  signature?: AgreementSignature;
  createdAt: string;
  updatedAt: string;
}

export type AgreementView = CampaignAgreement & AgreementContent & { ownTerms: boolean };

export const DEFAULT_AGREEMENT_TERMS = `1. نطاق العمل: يلتزم المؤثر بنشر المحتوى المذكور أعلاه على حسابه، في المواعيد المتفق عليها.
2. اعتماد المحتوى: يُرسَل المحتوى للوكالة قبل النشر، ولا يُنشر إلا بعد اعتماده كتابياً. للوكالة طلب تعديلين بدون مقابل.
3. الإفصاح: يوضّح المؤثر أن المحتوى إعلان مدفوع وفق الأنظمة المعمول بها.
4. مدة بقاء المحتوى: يبقى المحتوى منشوراً لمدة لا تقل عن 30 يوماً من تاريخ النشر، ولا يُحذف أو يُؤرشف قبل ذلك.
5. حقوق الاستخدام: يحق للوكالة والعلامة التجارية إعادة نشر المحتوى على حساباتهما الرسمية لمدة 3 أشهر من تاريخ النشر.
6. الدفع: يُدفع المبلغ المتفق عليه خلال 30 يوماً من نشر جميع المحتويات وتسليم روابطها وإحصائياتها.
7. الإلغاء: إذا لم يُنشر المحتوى في موعده دون عذر مقبول، يحق للوكالة إلغاء الاتفاقية دون أي التزام مالي.
8. السرية: يلتزم المؤثر بعدم الإفصاح عن تفاصيل الحملة أو المبلغ قبل النشر أو بعده.`;

export const DEFAULT_AGREEMENT_TERMS_EN = `1. Scope: The influencer will publish the content listed above on their account, on the agreed dates.
2. Content approval: Content is sent to the agency before publishing and goes live only after written approval. The agency may ask for two rounds of changes at no extra cost.
3. Disclosure: The influencer will make clear that the content is a paid advertisement, as the regulations require.
4. How long it stays up: The content stays published for at least 30 days from the publishing date and is not deleted or archived before then.
5. Usage rights: The agency and the brand may repost the content on their official accounts for 3 months from the publishing date.
6. Payment: The agreed fee is paid within 30 days after all content is published and its links and statistics are delivered.
7. Cancellation: If the content is not published on time without an acceptable reason, the agency may cancel this agreement with no financial obligation.
8. Confidentiality: The influencer will not disclose the campaign details or the fee, before or after publishing.`;

export interface AgreementTerms { terms: string; termsEn: string }

type Row = Record<string, any>;
const iso = (d?: Date | string) => (d ? new Date(d).toISOString() : undefined);
const round = (n: number) => Math.round(n * 1000) / 1000;

const decode = (row: Row): CampaignAgreement => ({
  id: row.id,
  companyId: row.companyId,
  campaignId: row.campaignId,
  contactId: row.contactId,
  status: row.status,
  terms: row.terms ?? undefined,
  termsEn: row.termsEn ?? undefined,
  sentAt: row.sentAt ?? undefined,
  acceptedAt: row.acceptedAt ?? undefined,
  acceptedName: row.acceptedName ?? undefined,
  declinedAt: row.declinedAt ?? undefined,
  declineReason: row.declineReason ?? undefined,
  signature: row.signature ? JSON.parse(row.signature) : undefined,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

export class AgreementStore {
  constructor(private readonly db: Database.Database) {}

  /** The company's terms in both languages; each falls back to the built-in text on its own. */
  defaultTerms(companyId: string): AgreementTerms {
    const row = this.db.prepare('SELECT terms, termsEn FROM agreement_settings WHERE companyId = ?').get(companyId) as { terms?: string; termsEn?: string } | undefined;
    return {
      terms: row?.terms?.trim() ? row.terms : DEFAULT_AGREEMENT_TERMS,
      termsEn: row?.termsEn?.trim() ? row.termsEn : DEFAULT_AGREEMENT_TERMS_EN,
    };
  }

  /** Empty text in a language goes back to the built-in terms for that language. */
  setDefaultTerms(companyId: string, text: { terms?: string; termsEn?: string }): void {
    const ar = text.terms?.trim() ? text.terms : null;
    const en = text.termsEn?.trim() ? text.termsEn : null;
    if (!ar && !en) {
      this.db.prepare('DELETE FROM agreement_settings WHERE companyId = ?').run(companyId);
      return;
    }
    this.db.prepare(
      `INSERT INTO agreement_settings (companyId, terms, termsEn, updatedAt) VALUES (?, ?, ?, ?)
       ON CONFLICT (companyId) DO UPDATE SET terms = excluded.terms, termsEn = excluded.termsEn, updatedAt = excluded.updatedAt`,
    ).run(companyId, ar, en, new Date().toISOString());
  }

  get(id: string): (CampaignAgreement & { snapshot?: AgreementContent }) | undefined {
    const row = this.db.prepare('SELECT * FROM campaign_agreements WHERE id = ?').get(id) as Row | undefined;
    return row ? { ...decode(row), snapshot: row.snapshot ? JSON.parse(row.snapshot) : undefined } : undefined;
  }

  listForCampaign(campaignId: string): Array<CampaignAgreement & { snapshot?: AgreementContent }> {
    return (this.db.prepare('SELECT * FROM campaign_agreements WHERE campaignId = ? ORDER BY createdAt, id').all(campaignId) as Row[])
      .map((row) => ({ ...decode(row), snapshot: row.snapshot ? JSON.parse(row.snapshot) : undefined }));
  }

  /** The company's agreements that left the draft, newest first, without their text (the library's Contracts section). */
  listSent(companyId: string): CampaignAgreement[] {
    return (this.db.prepare("SELECT * FROM campaign_agreements WHERE companyId = ? AND status != 'draft' ORDER BY updatedAt DESC, id").all(companyId) as Row[]).map(decode);
  }

  create(companyId: string, campaignId: string, contactId: string): void {
    const now = new Date().toISOString();
    this.db.prepare(
      `INSERT OR IGNORE INTO campaign_agreements (id, companyId, campaignId, contactId, status, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, 'draft', ?, ?)`,
    ).run(uuid(), companyId, campaignId, contactId, now, now);
  }

  /** Empties the given fields (they are only ever these timestamps and names). */
  clear(id: string, fields: ReadonlyArray<'sentAt' | 'acceptedAt' | 'acceptedName' | 'declinedAt' | 'declineReason' | 'signature'>): void {
    if (!fields.length) return;
    this.db.prepare(`UPDATE campaign_agreements SET ${fields.map((f) => `${f} = NULL`).join(', ')} WHERE id = ?`).run(id);
  }

  /** The signing code waiting for this agreement: its hash, expiry and wrong tries. */
  otp(id: string): { hash?: string; expiresAt?: string; tries: number; sentAt?: string } {
    const row = this.db.prepare('SELECT otpHash, otpExpiresAt, otpTries, otpSentAt FROM campaign_agreements WHERE id = ?').get(id) as Row | undefined;
    return { hash: row?.otpHash ?? undefined, expiresAt: row?.otpExpiresAt ?? undefined, tries: Number(row?.otpTries) || 0, sentAt: row?.otpSentAt ?? undefined };
  }

  setOtp(id: string, hash: string, expiresAt: string): void {
    this.db.prepare('UPDATE campaign_agreements SET otpHash = ?, otpExpiresAt = ?, otpTries = 0, otpSentAt = ? WHERE id = ?').run(hash, expiresAt, new Date().toISOString(), id);
  }

  wrongOtp(id: string): void {
    this.db.prepare('UPDATE campaign_agreements SET otpTries = otpTries + 1 WHERE id = ?').run(id);
  }

  setSignature(id: string, signature: AgreementSignature): void {
    this.db.prepare('UPDATE campaign_agreements SET signature = ? WHERE id = ?').run(JSON.stringify(signature), id);
  }

  clearOtp(id: string): void {
    this.db.prepare('UPDATE campaign_agreements SET otpHash = NULL, otpExpiresAt = NULL, otpTries = 0 WHERE id = ?').run(id);
  }

  /** Back to the company's default terms. */
  clearTerms(id: string): void {
    this.db.prepare('UPDATE campaign_agreements SET terms = NULL, termsEn = NULL, updatedAt = ? WHERE id = ?').run(new Date().toISOString(), id);
  }

  deleteDraft(id: string): void {
    this.db.prepare("DELETE FROM campaign_agreements WHERE id = ? AND status = 'draft'").run(id);
  }

  update(id: string, fields: Partial<Omit<CampaignAgreement, 'id' | 'companyId' | 'campaignId' | 'contactId' | 'createdAt'>> & { snapshot?: AgreementContent | null }): void {
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined) continue;
      sets.push(`${key} = ?`);
      values.push(key === 'snapshot' ? (value === null ? null : JSON.stringify(value)) : value);
    }
    sets.push('updatedAt = ?');
    values.push(new Date().toISOString());
    this.db.prepare(`UPDATE campaign_agreements SET ${sets.join(', ')} WHERE id = ?`).run(...values, id);
  }
}

/** Who a deliverable pays: the same rule vendor bills use. */
const paidContactOf = (d: CampaignDeliverable) => d.vendorContactId ?? d.contactId;

function handlesOf(contact: Contact | undefined): string[] {
  if (!contact) return [];
  const clean = (h?: string) => {
    const v = (h ?? '').trim().replace(/^https?:\/\/(www\.)?[^/]+\//i, '').replace(/\/.*$/, '').replace(/^@/, '');
    return v ? `@${v}` : '';
  };
  const out = [clean(contact.influencerHandle), ...(contact.influencerAccounts ?? []).map((a) => clean(a.handle || a.url))].filter(Boolean);
  return Array.from(new Set(out));
}

/** The people an agreement is for: whoever a live deliverable pays, plus influencers assigned to the campaign. */
function campaignPeople(store: DataStore, campaignId: string): Set<string> {
  const people = new Set<string>();
  for (const d of store.listCampaignDeliverables(campaignId)) {
    const who = paidContactOf(d);
    if (who && d.status !== 'Cancelled') people.add(who);
  }
  for (const a of store.listCampaignAssignments(campaignId)) {
    if (a.role === 'Influencer' && a.status !== 'Cancelled' && a.contactId) people.add(a.contactId);
  }
  return people;
}

/** The live content of a draft: deliverables, fee and the terms in force now. */
export function liveContent(store: DataStore, agreement: CampaignAgreement): AgreementContent {
  const campaign = store.getCrmCampaignById(agreement.campaignId);
  const contact = store.getContactById(agreement.contactId);
  const company = store.getCompanyById(agreement.companyId);
  const client = campaign?.contactId ? store.getContactById(campaign.contactId) : undefined;
  const mine = store.listCampaignDeliverables(agreement.campaignId)
    .filter((d) => paidContactOf(d) === agreement.contactId && d.status !== 'Cancelled');
  const assigned = store.listCampaignAssignments(agreement.campaignId)
    .find((a) => a.contactId === agreement.contactId && a.role === 'Influencer' && a.status !== 'Cancelled');
  const cost = mine.reduce((sum, d) => sum + (Number(d.cost) || 0), 0);
  const currency = store.getCompanyFinanceSettings(agreement.companyId)?.currencyCode || 'OMR';
  return {
    companyName: company?.name ?? '',
    influencerName: contact?.name?.trim() || '',
    handles: handlesOf(contact),
    campaignName: campaign?.name ?? '',
    clientName: client?.name,
    startDate: iso(campaign?.startDate),
    endDate: iso(campaign?.endDate),
    items: mine.map((d) => ({ title: d.title, platform: d.platform || undefined, dueDate: iso(d.dueDate), shootDate: iso(d.shootDate) })),
    // The deliverables' cost is what the influencer is paid; an agreed rate stands in when none is priced yet.
    fee: round(cost > 0 ? cost : Number(assigned?.agreedRate) || 0),
    currency,
    // Own terms replace the company's per language: a draft may change just one.
    ...(() => {
      const fallback = store.agreements.defaultTerms(agreement.companyId);
      return {
        terms: agreement.terms?.trim() ? agreement.terms : fallback.terms,
        termsEn: agreement.termsEn?.trim() ? agreement.termsEn : fallback.termsEn,
      };
    })(),
  };
}

export function agreementView(store: DataStore, agreement: CampaignAgreement & { snapshot?: AgreementContent }): AgreementView {
  const { snapshot, ...rest } = agreement;
  const content = agreement.status !== 'draft' && snapshot ? snapshot : liveContent(store, agreement);
  // An agreement sent before English terms existed shows the built-in English beside its Arabic.
  return { ...rest, ...content, termsEn: content.termsEn ?? DEFAULT_AGREEMENT_TERMS_EN, ownTerms: Boolean(agreement.terms?.trim() || agreement.termsEn?.trim()) };
}

/**
 * Brings a campaign's agreements in line with who is on it: a new person gets
 * a draft, and a draft for someone no longer on the campaign goes. A sent or
 * signed agreement is never removed.
 */
export function syncCampaignAgreements(store: DataStore, campaignId: string): AgreementView[] {
  const campaign = store.getCrmCampaignById(campaignId);
  if (!campaign) return [];
  const people = campaignPeople(store, campaignId);
  const existing = store.agreements.listForCampaign(campaignId);
  const have = new Set(existing.map((a) => a.contactId));
  for (const contactId of people) if (!have.has(contactId)) store.agreements.create(campaign.companyId, campaignId, contactId);
  for (const a of existing) if (a.status === 'draft' && !people.has(a.contactId)) store.agreements.deleteDraft(a.id);
  return store.agreements.listForCampaign(campaignId).map((a) => agreementView(store, a));
}

/** Sending freezes what the influencer is asked to accept; back to draft lets it follow the campaign again. */
export function setAgreementStatus(
  store: DataStore,
  id: string,
  status: AgreementStatus,
  extra: { name?: string; reason?: string; signature?: Omit<AgreementSignature, 'hash' | 'at'> } = {},
): AgreementView {
  const agreement = store.agreements.get(id);
  if (!agreement) throw new Error('Agreement not found.');
  const now = new Date().toISOString();
  const frozen = agreement.snapshot && agreement.status !== 'draft' ? agreement.snapshot : liveContent(store, agreement);
  const outcome = ['acceptedAt', 'acceptedName', 'declinedAt', 'declineReason'] as const;
  // A pending code never outlives a change of status.
  store.agreements.clearOtp(id);
  if (status === 'draft') {
    store.agreements.update(id, { status, snapshot: null });
    store.agreements.clear(id, ['sentAt', ...outcome, 'signature']);
  } else if (status === 'sent') {
    store.agreements.update(id, { status, snapshot: frozen, sentAt: agreement.sentAt ?? now });
    store.agreements.clear(id, [...outcome, 'signature']);
  } else if (status === 'accepted') {
    store.agreements.update(id, {
      status, snapshot: frozen, sentAt: agreement.sentAt ?? now, acceptedAt: now,
      acceptedName: extra.name?.trim() || frozen.influencerName,
    });
    store.agreements.clear(id, ['declinedAt', 'declineReason', 'signature']);
    // Signed by the influencer (not marked by staff): the proof, fixed to this exact content.
    if (extra.signature) store.agreements.setSignature(id, { ...extra.signature, hash: agreementHash(frozen), at: now });
  } else {
    store.agreements.update(id, {
      status, snapshot: frozen, sentAt: agreement.sentAt ?? now, declinedAt: now,
      declineReason: extra.reason?.trim() || undefined,
    });
    store.agreements.clear(id, ['acceptedAt', 'acceptedName', 'signature']);
  }
  return agreementView(store, store.agreements.get(id)!);
}
