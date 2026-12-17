'use client';

import * as React from 'react';
import { CheckCircle2, Copy, ExternalLink, FileSignature, Loader2, MoreHorizontal, Pencil, Send, Settings2, Undo2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import {
  type AgreementTermsText, getAgreementTerms, getCampaignAgreements, saveAgreementTerms, setAgreementStatus, updateAgreementTerms,
  type AgreementStatus, type CampaignAgreement,
} from '@/services/crmService';
import { SendDocumentDialog } from '@/modules/whatsapp/components/send-document-dialog';

const STATUS_STYLE: Record<AgreementStatus, string> = {
  draft: 'bg-muted text-muted-foreground border-border',
  sent: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:border-sky-500/30',
  accepted: 'bg-green-50 text-green-700 border-green-200 dark:bg-green-500/10 dark:text-green-300 dark:border-green-500/30',
  declined: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30',
};

/**
 * One agreement per influencer on the campaign, ready to send: their work,
 * their fee and the terms. Sent by WhatsApp as a PDF with a link to accept.
 */
export function CampaignAgreementsTab({ companyId, campaignId, canEdit }: { companyId: string; campaignId: string; canEdit: boolean }) {
  const { language } = useI18n();
  const ar = language === 'ar';
  const tr = (en: string, arText: string) => (ar ? arText : en);
  const { toast } = useToast();
  const [rows, setRows] = React.useState<CampaignAgreement[] | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState<CampaignAgreement | null>(null);
  const [editing, setEditing] = React.useState<CampaignAgreement | null>(null);
  const EMPTY = { terms: '', termsEn: '' };
  const [termsText, setTermsText] = React.useState<AgreementTermsText>(EMPTY);
  const [companyTermsOpen, setCompanyTermsOpen] = React.useState(false);
  const [companyTerms, setCompanyTerms] = React.useState<AgreementTermsText>(EMPTY);

  const load = React.useCallback(async () => {
    try {
      setRows(await getCampaignAgreements(campaignId));
    } catch (error: any) {
      setRows([]);
      toast({ variant: 'destructive', title: tr('Could not load the agreements', 'تعذر تحميل الاتفاقيات'), description: error?.message });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId]);
  React.useEffect(() => { void load(); }, [load]);

  const linkOf = (a: CampaignAgreement) => `${window.location.origin}/agreement/${a.id}?lang=${ar ? 'ar' : 'en'}`;
  const money = (a: CampaignAgreement) => `${a.currency} ${a.fee.toLocaleString('en-US', { maximumFractionDigits: 3 })}`;
  const day = (v?: string) => (v ? new Date(v).toLocaleDateString(ar ? 'ar-OM' : 'en-GB') : '');
  const statusLabel = (s: AgreementStatus) => ({
    draft: tr('Draft', 'مسودة'), sent: tr('Sent', 'مُرسلة'), accepted: tr('Accepted', 'موافَق عليها'), declined: tr('Declined', 'مرفوضة'),
  })[s];

  const change = async (a: CampaignAgreement, status: AgreementStatus) => {
    setBusy(a.id);
    try {
      await setAgreementStatus(a.id, status);
      await load();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذر الحفظ'), description: error?.message });
    } finally { setBusy(null); }
  };

  const saveTerms = async () => {
    if (!editing) return;
    setBusy(editing.id);
    try {
      await updateAgreementTerms(editing.id, termsText);
      setEditing(null);
      await load();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذر الحفظ'), description: error?.message });
    } finally { setBusy(null); }
  };

  const openCompanyTerms = async () => {
    setCompanyTermsOpen(true);
    try { setCompanyTerms(await getAgreementTerms(companyId)); } catch { /* keeps what is typed */ }
  };
  const saveCompanyTerms = async (text: AgreementTermsText) => {
    setBusy('company');
    try {
      setCompanyTerms(await saveAgreementTerms(companyId, text));
      setCompanyTermsOpen(false);
      toast({ title: tr('Terms saved', 'تم حفظ الشروط'), description: tr('Draft agreements use them now.', 'المسودات تستخدمها الآن.') });
      await load();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذر الحفظ'), description: error?.message });
    } finally { setBusy(null); }
  };

  if (rows === null) {
    return <div className="flex h-24 items-center justify-center text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /></div>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {tr('Each influencer on this campaign has an agreement ready to send: their content, dates, fee and your terms.',
            'لكل مؤثر في الحملة اتفاقية جاهزة للإرسال: المحتوى المطلوب، المواعيد، المبلغ، وشروطكم.')}
        </p>
        {canEdit && (
          <Button size="sm" variant="outline" className="h-7 shrink-0 gap-1 text-xs" onClick={() => void openCompanyTerms()}>
            <Settings2 className="h-3 w-3" /> {tr('General terms', 'الشروط العامة')}
          </Button>
        )}
      </div>

      {rows.length === 0 && (
        <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {tr('No influencers yet. Add a deliverable with the influencer who will post it, and their agreement appears here.',
            'ما فيه مؤثرين بعد. أضف مخرجاً مع المؤثر اللي بينشره، وتطلع اتفاقيته هنا.')}
        </div>
      )}

      {rows.map((a) => (
        <div key={a.id} className="rounded-lg border bg-card p-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <FileSignature className="h-4 w-4 text-muted-foreground" />
                <span className="font-medium"><bdi>{a.influencerName || tr('(no name)', '(بدون اسم)')}</bdi></span>
                {a.handles.length > 0 && <span className="text-xs text-muted-foreground" dir="ltr">{a.handles.join(' · ')}</span>}
                <Badge variant="outline" className={STATUS_STYLE[a.status]}>{statusLabel(a.status)}</Badge>
                {a.ownTerms && <Badge variant="outline" className="text-[10px]">{tr('Own terms', 'شروط خاصة')}</Badge>}
                {a.status === 'accepted' && a.signature && (
                  <Badge variant="outline" className="border-green-300 text-[10px] text-green-700">
                    {a.signature.verified ? tr('Signed · WhatsApp code ✓', 'موقّعة · رمز واتساب ✓') : tr('Signed electronically', 'موقّعة إلكترونياً')}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {tr(`${a.items.length} piece${a.items.length === 1 ? '' : 's'} of content`, `${a.items.length} محتوى`)}
                {' · '}
                <span dir="ltr">{money(a)}</span>
                {a.status === 'sent' && a.sentAt ? ` · ${tr('sent', 'أُرسلت')} ${day(a.sentAt)}` : ''}
                {a.status === 'accepted' ? ` · ${tr('accepted by', 'وافق')} ${a.acceptedName ?? ''} ${day(a.acceptedAt)}` : ''}
                {a.status === 'declined' ? ` · ${day(a.declinedAt)}${a.declineReason ? ` · ${a.declineReason}` : ''}` : ''}
              </p>
              {a.fee === 0 && a.status === 'draft' && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  {tr('No fee yet: put the influencer’s cost on their deliverables.', 'ما فيه مبلغ: حط تكلفة المؤثر على المخرجات حقته.')}
                </p>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <Button asChild size="sm" variant="outline" className="h-7 gap-1 text-xs">
                <a href={linkOf(a)} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-3 w-3" /> {tr('Open', 'عرض')}</a>
              </Button>
              {canEdit && (a.status === 'draft' || a.status === 'sent') && (
                <Button size="sm" className="h-7 gap-1 text-xs" disabled={busy === a.id} onClick={() => setSending(a)}>
                  <Send className="h-3 w-3" /> {a.status === 'sent' ? tr('Send again', 'إعادة الإرسال') : tr('Send on WhatsApp', 'إرسال واتساب')}
                </Button>
              )}
              {canEdit && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="ghost" className="h-7 w-7 p-0" aria-label={tr('More', 'المزيد')} disabled={busy === a.id}>
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => { void navigator.clipboard.writeText(linkOf(a)); toast({ title: tr('Link copied', 'تم نسخ الرابط') }); }}>
                      <Copy className="me-2 h-3.5 w-3.5" /> {tr('Copy link', 'نسخ الرابط')}
                    </DropdownMenuItem>
                    {a.status === 'draft' && (
                      <DropdownMenuItem onClick={() => { setTermsText(a.ownTerms ? { terms: a.terms, termsEn: a.termsEn } : EMPTY); setEditing(a); }}>
                        <Pencil className="me-2 h-3.5 w-3.5" /> {tr('Terms for this agreement', 'شروط خاصة بهذه الاتفاقية')}
                      </DropdownMenuItem>
                    )}
                    {a.status === 'draft' && (
                      <DropdownMenuItem onClick={() => void change(a, 'sent')}>
                        <Send className="me-2 h-3.5 w-3.5" /> {tr('Mark as sent (another way)', 'تعليمها مُرسلة (بطريقة ثانية)')}
                      </DropdownMenuItem>
                    )}
                    {a.status !== 'accepted' && (
                      <DropdownMenuItem onClick={() => void change(a, 'accepted')}>
                        <CheckCircle2 className="me-2 h-3.5 w-3.5" /> {tr('Mark as signed', 'تعليمها موقّعة')}
                      </DropdownMenuItem>
                    )}
                    {a.status === 'sent' && (
                      <DropdownMenuItem onClick={() => void change(a, 'declined')}>
                        <XCircle className="me-2 h-3.5 w-3.5" /> {tr('Mark as declined', 'تعليمها مرفوضة')}
                      </DropdownMenuItem>
                    )}
                    {a.status !== 'draft' && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => void change(a, 'draft')}>
                          <Undo2 className="me-2 h-3.5 w-3.5" /> {tr('Back to draft (follows the campaign again)', 'إرجاعها مسودة (تتبع الحملة من جديد)')}
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
        </div>
      ))}

      {sending && (
        <SendDocumentDialog
          open
          onOpenChange={(open) => { if (!open) setSending(null); }}
          kind="agreement"
          id={sending.id}
          number={sending.campaignName}
          defaultPhone={sending.phone}
          documentLanguage={ar ? 'ar' : 'en'}
          defaultCaption={ar
            ? `مرحباً ${sending.influencerName}، مرفق اتفاقية حملة «${sending.campaignName}». للاطلاع والموافقة افتح الرابط:\n${linkOf(sending)}`
            : `Hello ${sending.influencerName}, attached is the agreement for the campaign "${sending.campaignName}". To read and accept it, open:\n${linkOf(sending)}`}
          onSent={() => void load()}
        />
      )}

      <Dialog open={!!editing} onOpenChange={(v) => { if (!v) setEditing(null); }}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>{tr('Terms for this agreement', 'شروط خاصة بهذه الاتفاقية')}</DialogTitle>
            <DialogDescription>
              {tr('Only for this influencer. Leave it empty to use the general terms.', 'لهذا المؤثر فقط. اتركها فاضية لتُستخدم الشروط العامة.')}
            </DialogDescription>
          </DialogHeader>
          <TermsFields value={termsText} onChange={setTermsText} rows={11} placeholder={editing ? { terms: editing.terms, termsEn: editing.termsEn } : undefined} tr={tr} />
          <DialogFooter className="gap-2">
            {!termsText.terms && !termsText.termsEn && editing && (
              <Button variant="outline" onClick={() => setTermsText({ terms: editing.terms, termsEn: editing.termsEn })}>{tr('Start from the general terms', 'ابدأ من الشروط العامة')}</Button>
            )}
            <Button disabled={busy === editing?.id} onClick={() => void saveTerms()}>{tr('Save', 'حفظ')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={companyTermsOpen} onOpenChange={setCompanyTermsOpen}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>{tr('General agreement terms', 'الشروط العامة للاتفاقيات')}</DialogTitle>
            <DialogDescription>
              {tr('Used by every influencer agreement that has no terms of its own. Agreements already sent keep the terms they were sent with.',
                'تُستخدم في كل اتفاقية ما لها شروط خاصة. الاتفاقيات المُرسلة تبقى بالشروط اللي انرسلت فيها.')}
            </DialogDescription>
          </DialogHeader>
          <TermsFields value={companyTerms} onChange={setCompanyTerms} rows={13} tr={tr} />
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={busy === 'company'} onClick={() => void saveCompanyTerms(EMPTY)}>{tr('Restore the standard terms', 'استرجاع الشروط الافتراضية')}</Button>
            <Button disabled={busy === 'company'} onClick={() => void saveCompanyTerms(companyTerms)}>{tr('Save', 'حفظ')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The terms in both languages: the agreement prints them side by side. */
function TermsFields({ value, onChange, rows, placeholder, tr }: {
  value: AgreementTermsText;
  onChange: (v: AgreementTermsText) => void;
  rows: number;
  placeholder?: AgreementTermsText;
  tr: (en: string, ar: string) => string;
}) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="space-y-1">
        <Label htmlFor="terms-ar">{tr('Arabic', 'العربية')}</Label>
        <Textarea id="terms-ar" rows={rows} dir="rtl" value={value.terms} placeholder={placeholder?.terms} onChange={(e) => onChange({ ...value, terms: e.target.value })} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="terms-en">English</Label>
        <Textarea id="terms-en" rows={rows} dir="ltr" value={value.termsEn} placeholder={placeholder?.termsEn} onChange={(e) => onChange({ ...value, termsEn: e.target.value })} />
      </div>
    </div>
  );
}
