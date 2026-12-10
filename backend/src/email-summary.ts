/**
 * The email summary (owner 2026-12-10: "emails are too many and repeat every
 * day; only what matters, weekly"). Each person gets one email per period —
 * weekly on Sunday 08:00 Muscat unless they picked daily or off — listing each
 * item once (its newest reminder), and leaving out what is dealt with since.
 * Instant emails are only for what needs a decision (notifications.ts).
 */
import { escapeHtml, send, type EmailResult } from './email';
import type { DataStore } from './data/store';
import type { Notification, NotificationType, SummaryFrequency } from './types';

/** 04:00 UTC is 08:00 in Muscat, the start of the working morning. */
const SUMMARY_HOUR_UTC = 4;
const DAY_MS = 24 * 60 * 60 * 1000;
const appUrl = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:9002').replace(/\/$/, '');

/** The start of the period `now` is in: this morning (daily) or the latest Sunday morning (weekly). */
export function summaryPeriodStart(frequency: SummaryFrequency, now: Date): Date {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), SUMMARY_HOUR_UTC));
  if (start.getTime() > now.getTime()) start.setUTCDate(start.getUTCDate() - 1);
  if (frequency === 'weekly') start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  return start;
}

/** Due when this period has begun and the person has not had this period's summary. */
export function summaryDue(frequency: SummaryFrequency, lastSentAt: Date | undefined, now: Date): boolean {
  if (frequency === 'off') return false;
  const start = summaryPeriodStart(frequency, now);
  return !lastSentAt || lastSentAt.getTime() < start.getTime();
}

type SummaryNotification = Pick<Notification, 'id' | 'type' | 'entityType' | 'entityId' | 'createdAt'>;

/**
 * What goes in: items since `since`, one per thing (its newest reminder), not
 * resolved. `settled` is everything handed in, so none of it is sent again.
 */
export function summaryItems<T extends SummaryNotification>(
  items: T[],
  opts: { since: Date; resolved: (n: T) => boolean },
): { send: T[]; settled: T[] } {
  const newest = new Map<string, T>();
  for (const n of items) {
    if (n.createdAt.getTime() < opts.since.getTime()) continue;
    const key = n.entityId ? `${n.type}|${n.entityType ?? ''}|${n.entityId}` : `id|${n.id}`;
    const seen = newest.get(key);
    if (!seen || seen.createdAt.getTime() <= n.createdAt.getTime()) newest.set(key, n);
  }
  const send = [...newest.values()].filter((n) => !opts.resolved(n)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  return { send, settled: items };
}

export interface SummarySection {
  heading: string;
  items: Array<{ title: string; body?: string; link?: string }>;
}
export type SummarySender = (input: { to: string; name: string; frequency: SummaryFrequency; sections: SummarySection[] }) => Promise<EmailResult>;

/** Sections in the order a person acts on them; everything else is "other updates". */
const SECTIONS: Array<{ types: NotificationType[]; heading: string }> = [
  { types: ['task_due'], heading: 'مهام متأخرة أو قريبة الموعد · Tasks due' },
  { types: ['followup_due'], heading: 'متابعات العملاء · Follow-ups due' },
  { types: ['invoice_overdue'], heading: 'فواتير متأخرة السداد · Overdue invoices' },
  { types: ['low_stock'], heading: 'أصناف ناقصة في المخزون · Low stock' },
];
const OTHER = 'تحديثات أخرى · Other updates';

/** The item's own name (task title, client, invoice number) rather than the English alert line. */
const itemTitle = (n: Notification): string => {
  const d = n.data ?? {};
  const own = d.title ?? d.name ?? d.number;
  return own !== undefined && String(own).trim() ? String(own) : n.title;
};

export function summarySections(items: Notification[]): SummarySection[] {
  const sections = SECTIONS.map((s) => ({ ...s, items: [] as SummarySection['items'] }));
  const other: SummarySection['items'] = [];
  for (const n of items) {
    const row = { title: itemTitle(n), body: n.body, link: n.link };
    const home = sections.find((s) => s.types.includes(n.type));
    (home ? home.items : other).push(row);
  }
  return [...sections, { heading: OTHER, types: [], items: other }]
    .filter((s) => s.items.length > 0)
    .map(({ heading, items: rows }) => ({ heading, items: rows }));
}

/** The summary email: Arabic first, English beside it. */
export const sendSummaryEmail: SummarySender = async ({ to, name, frequency, sections }) => {
  const count = sections.reduce((n, s) => n + s.items.length, 0);
  const href = (link?: string) => escapeHtml(link ? `${appUrl}${link.startsWith('/') ? '' : '/'}${link}` : appUrl);
  const body = sections.map((s) => `
    <h3 style="margin:18px 0 6px;font-size:15px">${escapeHtml(s.heading)} (${s.items.length})</h3>
    <table style="width:100%;border-collapse:collapse">${s.items.map((i) => `
      <tr><td style="padding:8px 0;border-bottom:1px solid #e5e7eb">
        <a href="${href(i.link)}" style="color:#0f172a;font-weight:600;text-decoration:none">${escapeHtml(i.title)}</a>
        ${i.body ? `<div style="color:#64748b;font-size:13px;margin-top:2px" dir="auto">${escapeHtml(i.body)}</div>` : ''}
      </td></tr>`).join('')}
    </table>`).join('');
  const weekly = frequency === 'weekly';
  const html = `
    <div dir="rtl" style="font-family:Tahoma,Arial,sans-serif">
      <h2 style="margin:0 0 4px">مرحباً ${escapeHtml(name)}، هذا ملخص ${weekly ? 'الأسبوع' : 'اليوم'}</h2>
      <p style="color:#64748b;margin:0 0 4px">${count} أمر يحتاج انتباهك. كل أمر مذكور مرة واحدة.</p>
      <p style="color:#64748b;margin:0 0 8px" dir="ltr">Your ${weekly ? 'weekly' : 'daily'} summary: ${count} item${count === 1 ? '' : 's'}.</p>
      ${body}
      <p style="margin-top:16px"><a href="${escapeHtml(appUrl)}" style="display:inline-block;padding:8px 14px;background:#94701a;color:#fff;border-radius:6px;text-decoration:none">افتح النظام · Open</a></p>
      <p style="color:#94a3b8;font-size:12px">تقدر تغيّر موعد الملخص أو توقفه من إعدادات التنبيهات.</p>
    </div>`;
  return send(to, `ملخص ${weekly ? 'الأسبوع' : 'اليوم'}: ${count} أمر · Your ${weekly ? 'weekly' : 'daily'} summary`, html);
};

/** A failed send waits this long before it is tried again (quota or a bad address must not cost a request every hour). */
const RETRY_AFTER_MS = 6 * 60 * 60 * 1000;
const lastFailure = new Map<string, number>();

/**
 * Hourly: everyone whose summary is due gets it. The period is claimed before
 * the send, so a crash after a good send never sends it twice; a failed send
 * gives the period back and is tried again after RETRY_AFTER_MS. A person with
 * nothing to report still has the period marked, so a quiet week costs no
 * email. While the summary is off, the clock keeps moving and the items are
 * settled, so turning it back on never sends weeks of old news.
 */
export async function sendEmailSummaries(
  store: DataStore,
  now: Date,
  sender: SummarySender = sendSummaryEmail,
  onError: (error: unknown) => void = () => {},
  failures: Map<string, number> = lastFailure,
): Promise<number> {
  let sent = 0;
  for (const user of store.listUsers()) {
    try {
      if (!user.email) continue;
      const prefs = store.getNotificationPrefs(user.id);
      const last = store.getSummarySentAt(user.id);
      if (prefs.summary === 'off') {
        store.markNotificationEmailed(store.listPendingDigestNotifications(user.id).map((n) => n.id));
        store.setSummarySentAt(user.id, now);
        continue;
      }
      if (!summaryDue(prefs.summary, last, now)) continue;
      const failedAt = failures.get(user.id);
      if (failedAt !== undefined && now.getTime() - failedAt < RETRY_AFTER_MS) continue;
      const pending = store.listPendingDigestNotifications(user.id);
      const since = last ?? new Date(now.getTime() - (prefs.summary === 'daily' ? DAY_MS : 7 * DAY_MS));
      const emailable = pending.filter((n) => prefs[n.category].email);
      const { send: items } = summaryItems(emailable, { since, resolved: (n) => store.isReminderSettled(n) });
      store.setSummarySentAt(user.id, now);
      if (items.length > 0) {
        let result: EmailResult;
        try {
          result = await sender({ to: user.email, name: user.name, frequency: prefs.summary, sections: summarySections(items) });
        } catch (error) {
          result = { sent: false, error: String(error) };
        }
        if (!result.sent) {
          if (last) store.setSummarySentAt(user.id, last);
          failures.set(user.id, now.getTime());
          continue;
        }
        failures.delete(user.id);
        sent++;
      }
      store.markNotificationEmailed(pending.map((n) => n.id));
    } catch (error) {
      onError(error);
    }
  }
  return sent;
}
