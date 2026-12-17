'use client';

import * as React from 'react';
import { useParams } from 'next/navigation';
import { Printer } from 'lucide-react';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useCompanyCurrency } from '@/lib/currency';
import { getCampaigns, getCampaignDeliverables, updateCampaign, type CampaignDeliverable, type CrmCampaign } from '@/services/crmService';
import { Textarea } from '@/components/ui/textarea';
import { getContacts, type Contact } from '@/services/contactService';
import { getInvoiceTemplates } from '@/services/financeService';
import type { InvoiceTemplate } from '@/modules/finance/types';
import { isInvoiceDoc } from '@/modules/finance/doc/validation';
import { templateToDoc } from '@/modules/finance/doc/template-to-doc';
import { accountHandle, deliverableNet, proposalDeliverables, proposalTotal } from '@/modules/crm/lib/campaign-money';

/**
 * The campaign proposal sent to the client before a campaign starts: who will
 * post and on which account, and one total. Prices per person stay off unless
 * asked for. Printed on the company letterhead.
 */
export default function CampaignProposalPage() {
  const params = useParams();
  const id = params?.id as string;
  const { selectedCompany } = useCompany();
  const { language } = useI18n();
  const ar = language === 'ar';
  const tr = (en: string, arText: string) => (ar ? arText : en);
  const { currencyCode } = useCompanyCurrency();
  const [campaign, setCampaign] = React.useState<CrmCampaign | null>(null);
  const [deliverables, setDeliverables] = React.useState<CampaignDeliverable[]>([]);
  const [contacts, setContacts] = React.useState<Contact[]>([]);
  const [template, setTemplate] = React.useState<InvoiceTemplate | null>(null);
  const [showPrices, setShowPrices] = React.useState(false);
  // Notes printed under the list; kept on the campaign for the next print.
  const [notes, setNotes] = React.useState('');
  const [notesSaved, setNotesSaved] = React.useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    if (!id || !selectedCompany) return;
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const [campaigns, items, people, templates] = await Promise.all([
          getCampaigns(selectedCompany.id, true),
          getCampaignDeliverables(id),
          getContacts(selectedCompany.id),
          getInvoiceTemplates(selectedCompany.id).catch(() => [] as InvoiceTemplate[]),
        ]);
        if (cancelled) return;
        const found = campaigns.find((c) => c.id === id);
        if (!found) { setError(tr('Campaign not found in this company.', 'الحملة غير موجودة في هذه الشركة.')); return; }
        setCampaign(found);
        setNotes(found?.proposalNotes ?? '');
        setDeliverables(items);
        setContacts(people);
        setTemplate(templates.find((t) => t.isDefault && (t.docType ?? 'invoice') === 'invoice') || templates.find((t) => (t.docType ?? 'invoice') === 'invoice') || templates[0] || null);
      } catch (err: any) {
        if (!cancelled) setError(err?.message || tr('Could not load the campaign.', 'تعذر تحميل الحملة.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id, selectedCompany]);

  if (!selectedCompany) return <div className="p-8 text-center text-slate-500">{tr('Select a company first.', 'اختر شركة أولاً.')}</div>;
  if (loading) return <div className="p-8 text-center text-slate-500">{tr('Loading proposal...', 'جارٍ تحميل المقترح...')}</div>;
  if (error || !campaign) return <div className="p-8 text-center text-red-500">{error || tr('Campaign not found.', 'الحملة غير موجودة.')}</div>;

  const byId = new Map(contacts.map((c) => [c.id, c]));
  const rows = proposalDeliverables(deliverables).map((d) => {
    const who = byId.get(((d.fulfillment ?? 'Internal') === 'External' ? d.vendorContactId : d.contactId) ?? '');
    const handle = accountHandle(who, d.platform);
    const name = who?.name?.trim() && !who.name.trim().startsWith('@') ? who.name.trim() : (who ? handle || who.name : d.title);
    return { id: d.id, name, handle, platform: d.platform ?? '', price: deliverableNet(d.price, d.discount, d.discountType) };
  });
  const platforms = Array.from(new Set(rows.map((r) => r.platform).filter(Boolean)));
  const onePlatform = platforms.length === 1 ? platforms[0] : '';
  const total = proposalTotal(deliverables, campaign.clientDiscount);
  const figure = (n: number) => `${currencyCode} ${n.toLocaleString('en-US', { maximumFractionDigits: 3 })}`;
  const client = campaign.contactId ? byId.get(campaign.contactId) : undefined;
  const today = new Date().toLocaleDateString(ar ? 'ar-OM' : 'en-GB', { day: '2-digit', month: 'long', year: 'numeric' });

  const doc = template ? (isInvoiceDoc(template.doc) ? template.doc : templateToDoc(template)) : null;
  const m = doc?.page.margin;
  const letterhead = template?.letterheadImageUrl || undefined;
  const padding = letterhead
    ? `${m?.top ?? 45}mm ${m?.right ?? 18}mm ${m?.bottom ?? 35}mm ${m?.left ?? 18}mm`
    : '18mm';
  const orange = template?.accentColor && template.accentColor !== '#16a34a' ? template.accentColor : '#e8731c';
  const ink = '#1f1f1f';
  const editable = { contentEditable: true, suppressContentEditableWarning: true, spellCheck: false } as const;

  return (
    <div className="min-h-screen bg-slate-50 p-8 print:bg-white print:p-0" dir={ar ? 'rtl' : 'ltr'}>
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 0; }
          .no-print { display: none !important; }
          html, body { background: #fff !important; }
          .proposal-sheet { box-shadow: none !important; margin: 0 !important; }
          .proposal-bg { display: block !important; position: fixed; inset: 0; width: 100%; height: 100%; object-fit: fill; z-index: 0; }
          .proposal-body { position: relative; z-index: 1; }
          [contenteditable] { outline: none !important; }
          .proposal-table tr { break-inside: avoid; }
        }
        .proposal-bg { display: none; }
        [contenteditable]:hover { outline: 1px dashed #cbd5e1; }
        [contenteditable]:focus { outline: 1px solid ${orange}; }
      `}</style>

      <div className="no-print mx-auto mb-6 flex max-w-[210mm] flex-col gap-3 rounded-lg bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="text-sm font-medium text-slate-700">{tr('Campaign proposal', 'مقترح الحملة')}</p>
          <p className="text-xs text-slate-500">{tr('Click any heading to change its text before printing.', 'اضغط على أي عنوان لتغيير نصه قبل الطباعة.')}</p>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <Checkbox checked={showPrices} onCheckedChange={(v) => setShowPrices(v === true)} />
            {tr('Show the price of each one', 'إظهار سعر كل واحد')}
          </label>
        </div>
        <Button onClick={() => window.print()}>
          <Printer className="me-2 h-4 w-4" /> {tr('Print / Save PDF', 'طباعة / حفظ PDF')}
        </Button>
      </div>
      <div className="no-print mx-auto mb-6 max-w-[210mm] space-y-1 rounded-lg bg-white p-4 shadow-sm">
        <label htmlFor="proposal-notes" className="text-sm font-medium text-slate-700">{tr('Notes on the proposal', 'ملاحظات على المقترح')}</label>
        <Textarea id="proposal-notes" rows={3} dir="auto" value={notes}
          placeholder={tr('e.g. Prices valid for 14 days; content shot at the client site…', 'مثلاً: الأسعار سارية 14 يوم؛ التصوير في موقع العميل…')}
          onChange={(e) => { setNotes(e.target.value); setNotesSaved('idle'); }}
          onBlur={async () => {
            if (!campaign || notes.trim() === (campaign.proposalNotes ?? '')) return;
            setNotesSaved('saving');
            try {
              setCampaign(await updateCampaign(campaign.id, { proposalNotes: notes.trim() }));
              setNotesSaved('saved');
            } catch { setNotesSaved('error'); }
          }} />
        <p className="text-xs text-slate-500">
          {notesSaved === 'saving' ? tr('Saving…', 'جارٍ الحفظ…')
            : notesSaved === 'saved' ? tr('Saved: they print under the list.', 'تم الحفظ: تطبع تحت القائمة.')
            : notesSaved === 'error' ? tr('Could not save the notes.', 'تعذر حفظ الملاحظات.')
            : tr('Printed under the list and kept for next time.', 'تطبع تحت القائمة وتنحفظ للمرة الجاية.')}
        </p>
      </div>

      <div
        className="proposal-sheet relative mx-auto bg-white shadow-sm"
        style={{
          width: '210mm', minHeight: '297mm', maxWidth: '100%', padding, boxSizing: 'border-box', color: ink,
          fontFamily: 'Arial, Helvetica, sans-serif',
          ...(letterhead ? { backgroundImage: `url("${letterhead}")`, backgroundSize: '100% 100%', backgroundRepeat: 'no-repeat' } : {}),
        }}
      >
        {letterhead && <img className="proposal-bg" src={letterhead} alt="" />}
        <div className="proposal-body">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
            <h1 {...editable} style={{ fontSize: 40, fontWeight: 800, margin: 0, lineHeight: 1.1, textTransform: 'uppercase' }}>
              {client?.name || campaign.name}
            </h1>
            <span {...editable} style={{ fontSize: 13, color: '#555', whiteSpace: 'nowrap', textTransform: 'uppercase', marginTop: 8 }}>{today}</span>
          </div>
          <p {...editable} style={{ color: orange, fontWeight: 700, fontSize: 18, margin: '10px 0 0', textTransform: 'uppercase' }}>{campaign.name}</p>
          <p {...editable} style={{ color: '#555', fontSize: 15, margin: '8px 0 0' }}>
            {tr('Proposed Influencer List', 'قائمة المشاهير المقترحة')}{onePlatform ? ` | ${onePlatform}` : ''}
          </p>
          <div style={{ borderTop: `1px solid ${orange}`, margin: '22px 0 26px' }} />

          <table className="proposal-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 15 }}>
            <thead>
              <tr style={{ background: ink, color: '#fff', textAlign: ar ? 'right' : 'left' }}>
                <th style={{ padding: '14px 16px', width: 64, fontSize: 13 }}>{tr('NO.', 'م')}</th>
                <th style={{ padding: '14px 16px', fontSize: 13 }}>{tr('INFLUENCER', 'المشهور')}</th>
                {!onePlatform && <th style={{ padding: '14px 16px', fontSize: 13 }}>{tr('PLATFORM', 'المنصة')}</th>}
                <th style={{ padding: '14px 16px', fontSize: 13 }}>{onePlatform ? tr(`${onePlatform.toUpperCase()} ACCOUNT`, `حساب ${onePlatform}`) : tr('ACCOUNT', 'الحساب')}</th>
                {showPrices && <th style={{ padding: '14px 16px', fontSize: 13, textAlign: ar ? 'left' : 'right' }}>{tr('PRICE', 'السعر')}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} style={{ borderBottom: '1px solid #e5e5e5' }}>
                  <td style={{ padding: '14px 16px', color: '#666' }}>{String(i + 1).padStart(2, '0')}</td>
                  <td style={{ padding: '14px 16px', fontWeight: 700 }}><bdi>{r.name}</bdi></td>
                  {!onePlatform && <td style={{ padding: '14px 16px', color: '#555' }}>{r.platform}</td>}
                  <td style={{ padding: '14px 16px', color: orange }} dir="ltr"><bdi>{r.handle}</bdi></td>
                  {showPrices && <td style={{ padding: '14px 16px', textAlign: ar ? 'left' : 'right' }} dir="ltr">{figure(r.price)}</td>}
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f3efe9', padding: '16px 18px', marginTop: 16 }}>
            <span {...editable} style={{ fontWeight: 700, fontSize: 16, textTransform: 'uppercase' }}>{tr('Total campaign cost', 'إجمالي تكلفة الحملة')}</span>
            <span style={{ fontWeight: 800, fontSize: 26, color: orange }} dir="ltr">{figure(total)}</span>
          </div>
          <p style={{ color: '#555', fontSize: 13, marginTop: 12 }}>
            {tr(`${rows.length} influencer${rows.length === 1 ? '' : 's'}`, `${rows.length} مشهور`)}
          </p>
          {notes.trim() && (
            <div style={{ marginTop: 22 }}>
              <p {...editable} style={{ fontWeight: 700, fontSize: 14, margin: '0 0 6px', color: orange, textTransform: 'uppercase' }}>{tr('Notes', 'ملاحظات')}</p>
              <p dir="auto" style={{ fontSize: 13, color: '#333', whiteSpace: 'pre-line', margin: 0, lineHeight: 1.7 }}>{notes.trim()}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
