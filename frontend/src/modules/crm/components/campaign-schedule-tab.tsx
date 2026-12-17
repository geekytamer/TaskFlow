'use client';

import * as React from 'react';
import { CalendarDays, Copy, ExternalLink, MessageCircle, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { InfluencerAvatar } from '@/modules/influencers/components/influencer-avatar';
import type { Contact } from '@/services/contactService';
import { updateCampaignDeliverable, type CampaignDeliverable, type CampaignDeliverableStatus } from '@/services/crmService';

const STATUSES: CampaignDeliverableStatus[] = ['Planned', 'In Progress', 'Submitted', 'Approved', 'Published', 'Cancelled'];

/** For <input type="datetime-local">: local time, no seconds. */
const localDateTime = (d?: Date) => {
  if (!d) return '';
  const x = new Date(d);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
};
const localDate = (d?: Date) => localDateTime(d).slice(0, 10);

/**
 * The campaign's running order: who films when and where, when it goes up,
 * where it stands, and the link once published. Every cell saves as you leave it.
 */
export function CampaignScheduleTab({ campaignName, deliverables, contacts, photos, canEdit, onChanged }: {
  campaignName: string;
  deliverables: CampaignDeliverable[];
  contacts: Contact[];
  photos: Record<string, string> | null;
  canEdit: boolean;
  onChanged: () => Promise<void> | void;
}) {
  const { language } = useI18n();
  const ar = language === 'ar';
  const tr = (en: string, arText: string) => (ar ? arText : en);
  const { toast } = useToast();
  const [saving, setSaving] = React.useState<string | null>(null);

  const statusLabel = (s: CampaignDeliverableStatus) => ({
    Planned: tr('Planned', 'مخطط'), 'In Progress': tr('Filming', 'قيد التصوير'), Submitted: tr('Sent for review', 'مرسل للمراجعة'),
    Approved: tr('Approved', 'معتمد'), Published: tr('Published', 'منشور'), Cancelled: tr('Cancelled', 'ملغي'),
  })[s];
  const personOf = (d: CampaignDeliverable) => contacts.find((c) => c.id === (d.vendorContactId ?? d.contactId));
  const when = (d?: Date, withTime = false) => (d
    ? new Date(d).toLocaleString(ar ? 'ar-OM' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}) })
    : '');

  // Shoot first, then publish; undated ones last.
  const rows = deliverables
    .filter((d) => d.status !== 'Cancelled')
    .sort((a, b) => {
      const t = (d: CampaignDeliverable) => new Date(d.shootDate ?? d.dueDate ?? 8.64e15).getTime();
      return t(a) - t(b);
    });

  const save = async (d: CampaignDeliverable, patch: Parameters<typeof updateCampaignDeliverable>[1]) => {
    setSaving(d.id);
    try {
      await updateCampaignDeliverable(d.id, patch);
      await onChanged();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذر الحفظ'), description: error?.message });
    } finally { setSaving(null); }
  };

  /** The schedule as text, to paste in the team's WhatsApp group. */
  const asText = () => [
    `📅 ${tr('Schedule', 'جدول')} — ${campaignName}`,
    ...rows.map((d, i) => {
      const p = personOf(d);
      return [
        `${i + 1}. ${p?.name ?? '—'} · ${d.title}${d.platform ? ` (${d.platform})` : ''}`,
        d.shootDate ? `   🎬 ${tr('Filming', 'التصوير')}: ${when(d.shootDate, true)}${d.shootPlace ? ` — ${d.shootPlace}` : ''}` : '',
        d.dueDate ? `   📤 ${tr('Publish', 'النشر')}: ${when(d.dueDate)}` : '',
        d.contentUrl ? `   🔗 ${d.contentUrl}` : '',
      ].filter(Boolean).join('\n');
    }),
  ].join('\n');

  const copy = () => {
    void navigator.clipboard?.writeText(asText()).then(
      () => toast({ title: tr('Schedule copied', 'تم نسخ الجدول'), description: tr('Paste it in the team chat.', 'الصقه في قروب الفريق.') }),
      () => undefined,
    );
  };

  const published = rows.filter((d) => d.status === 'Published').length;
  const linked = rows.filter((d) => d.contentUrl).length;

  if (!rows.length) {
    return <p className="py-8 text-center text-sm text-muted-foreground">{tr('Add deliverables first: each one becomes a line in the schedule.', 'أضف المخرجات أولاً: كل واحد يصير سطر في الجدول.')}</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {tr(`${published} of ${rows.length} published · ${linked} with a link`, `${published} من ${rows.length} منشور · ${linked} برابط`)}
        </p>
        <div className="flex gap-2 print:hidden">
          <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={copy}><Copy className="h-3 w-3" /> {tr('Copy for WhatsApp', 'نسخ للواتساب')}</Button>
          <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={() => window.print()}><Printer className="h-3 w-3" /> {tr('Print', 'طباعة')}</Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <table className="w-full min-w-[980px] text-xs">
          <thead className="bg-muted/50 text-muted-foreground">
            <tr className="text-start">
              <th className="px-2 py-2 text-start font-medium">{tr('Who', 'مين')}</th>
              <th className="px-2 py-2 text-start font-medium">{tr('Content', 'المحتوى')}</th>
              <th className="px-2 py-2 text-start font-medium"><CalendarDays className="me-1 inline h-3 w-3" />{tr('Filming', 'التصوير')}</th>
              <th className="px-2 py-2 text-start font-medium">{tr('Place', 'المكان')}</th>
              <th className="px-2 py-2 text-start font-medium">{tr('Publish on', 'موعد النشر')}</th>
              <th className="px-2 py-2 text-start font-medium">{tr('Status', 'الحالة')}</th>
              <th className="px-2 py-2 text-start font-medium">{tr('Video link', 'رابط الفيديو')}</th>
              <th className="px-2 py-2 text-start font-medium">{tr('Notes', 'ملاحظات')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const p = personOf(d);
              const phone = p?.phone?.replace(/\D/g, '');
              const busy = saving === d.id;
              return (
                <tr key={d.id} className={`border-t align-top ${busy ? 'opacity-60' : ''}`}>
                  <td className="px-2 py-2">
                    <div className="flex items-center gap-2">
                      {p && <InfluencerAvatar contactId={p.id} name={p.name} photoAt={photos?.[p.id] ?? null} size="xs" />}
                      <div className="min-w-0">
                        <p className="truncate font-medium" dir="auto">{p?.name ?? '—'}</p>
                        {phone && (
                          <a href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 whitespace-nowrap text-emerald-700 hover:underline" dir="ltr">
                            <MessageCircle className="h-3 w-3" />{p?.phone}
                          </a>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <p className="font-medium" dir="auto">{d.title}</p>
                    {d.platform && <p className="text-muted-foreground">{d.platform}</p>}
                  </td>
                  <td className="px-2 py-2">
                    <Input type="datetime-local" className="h-7 w-[180px] text-xs" disabled={!canEdit} defaultValue={localDateTime(d.shootDate)}
                      onBlur={(e) => { if (e.target.value !== localDateTime(d.shootDate)) void save(d, { shootDate: e.target.value ? new Date(e.target.value) : null }); }} />
                  </td>
                  <td className="px-2 py-2">
                    <Input className="h-7 w-[140px] text-xs" disabled={!canEdit} defaultValue={d.shootPlace ?? ''} placeholder={tr('Studio, client site…', 'الاستوديو، موقع العميل…')}
                      onBlur={(e) => { if (e.target.value.trim() !== (d.shootPlace ?? '')) void save(d, { shootPlace: e.target.value.trim() }); }} />
                  </td>
                  <td className="px-2 py-2">
                    <Input type="date" className="h-7 w-[140px] text-xs" disabled={!canEdit} defaultValue={localDate(d.dueDate)}
                      onBlur={(e) => { if (e.target.value && e.target.value !== localDate(d.dueDate)) void save(d, { dueDate: new Date(e.target.value) }); }} />
                  </td>
                  <td className="px-2 py-2">
                    <Select value={d.status} disabled={!canEdit} onValueChange={(v: CampaignDeliverableStatus) => void save(d, v === 'Published' ? { status: v, publishedAt: d.publishedAt ?? new Date() } : { status: v })}>
                      <SelectTrigger className="h-7 w-[130px] text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>{STATUSES.map((s) => <SelectItem key={s} value={s}>{statusLabel(s)}</SelectItem>)}</SelectContent>
                    </Select>
                    {d.publishedAt && <p className="mt-1 text-[10px] text-muted-foreground">{when(d.publishedAt)}</p>}
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex items-center gap-1">
                      <Input className="h-7 w-[170px] text-xs" dir="ltr" disabled={!canEdit} defaultValue={d.contentUrl ?? ''} placeholder="https://…"
                        onBlur={(e) => {
                          const url = e.target.value.trim();
                          if (url === (d.contentUrl ?? '')) return;
                          // A link means it is out: published, unless someone says otherwise.
                          void save(d, url && d.status !== 'Published' ? { contentUrl: url, status: 'Published', publishedAt: d.publishedAt ?? new Date() } : { contentUrl: url });
                        }} />
                      {d.contentUrl && (
                        <a href={d.contentUrl} target="_blank" rel="noreferrer" className="text-primary" title={tr('Open', 'فتح')}><ExternalLink className="h-3.5 w-3.5" /></a>
                      )}
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <Input className="h-7 w-[180px] text-xs" dir="auto" disabled={!canEdit} defaultValue={d.notes ?? ''}
                      onBlur={(e) => { if (e.target.value.trim() !== (d.notes ?? '')) void save(d, { notes: e.target.value.trim() }); }} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
