'use client';

import * as React from 'react';
import { useParams } from 'next/navigation';
import { CheckCircle2, MessageCircle, Printer, ShieldCheck, XCircle } from 'lucide-react';
import { SignaturePad } from '@/components/signature-pad';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { acceptPublicAgreement, declinePublicAgreement, getPublicAgreement, requestAgreementCode, type PublicAgreement } from '@/services/publicService';

/**
 * The influencer agreement as the influencer opens it from the link: who,
 * what to post and by when, the fee, the terms, and accept (with their name)
 * or decline. The same page prints the PDF that goes on WhatsApp.
 */
export default function PublicAgreementPage() {
  const params = useParams();
  const id = params?.id as string;
  const { setLanguage, language } = useI18n();
  const ar = language === 'ar';
  const tr = (en: string, arText: string) => (ar ? arText : en);
  const [data, setData] = React.useState<PublicAgreement | null>(null);
  const [error, setError] = React.useState('');
  const [printMode, setPrintMode] = React.useState(false);
  const [name, setName] = React.useState('');
  const [agree, setAgree] = React.useState(false);
  const [declining, setDeclining] = React.useState(false);
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState('');
  const [signature, setSignature] = React.useState('');
  const [code, setCode] = React.useState('');
  const [codeSent, setCodeSent] = React.useState<{ sentTo: string; minutes: number } | null>(null);
  const [codeBusy, setCodeBusy] = React.useState(false);

  const sendCode = async () => {
    setCodeBusy(true);
    setActionError('');
    try {
      setCodeSent(await requestAgreementCode(id));
    } catch (e: any) {
      setActionError(e?.message || tr('Could not send the code.', 'تعذر إرسال الرمز.'));
    } finally { setCodeBusy(false); }
  };

  React.useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const lang = q.get('lang');
    // Arabic unless the link asks for English.
    setLanguage(lang === 'en' ? 'en' : 'ar');
    setPrintMode(q.get('print') === '1');
  }, [setLanguage]);

  React.useEffect(() => {
    if (!id) return;
    getPublicAgreement(id).then(setData).catch((e) => setError(e?.message || 'Agreement not found.'));
  }, [id]);

  const reply = async (kind: 'accept' | 'decline') => {
    setBusy(true);
    setActionError('');
    try {
      setData(kind === 'accept'
        ? await acceptPublicAgreement(id, { name: name.trim(), signature, code: code.trim() || undefined, language })
        : await declinePublicAgreement(id, reason.trim() || undefined));
      setDeclining(false);
    } catch (e: any) {
      setActionError(e?.message || tr('Something went wrong. Try again.', 'حدث خطأ. حاول مرة ثانية.'));
    } finally { setBusy(false); }
  };

  if (error) return <div className="p-8 text-center text-red-500">{tr('This agreement was not found.', 'لم يتم العثور على هذه الاتفاقية.')}</div>;
  if (!data) return <div className="p-8 text-center text-slate-500">{tr('Loading…', 'جارٍ التحميل…')}</div>;

  const accent = data.brand.accentColor && data.brand.accentColor !== '#16a34a' ? data.brand.accentColor : '#e8731c';
  const day = (v?: string) => (v ? new Date(v).toLocaleDateString(ar ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
  const fee = `${data.currency} ${data.fee.toLocaleString('en-US', { maximumFractionDigits: 3 })}`;
  const letterhead = data.brand.letterheadImageUrl;
  // The paper itself is bilingual: every heading in Arabic and English, whatever the reader's language.
  const Bi = ({ en, ar: arText, className = '' }: { en: string; ar: string; className?: string }) => (
    <span className={`inline-flex flex-wrap items-baseline gap-x-1.5 ${className}`}>
      <span dir="rtl">{arText}</span><span className="text-slate-400">/</span><span dir="ltr">{en}</span>
    </span>
  );
  const dayIn = (v: string | undefined, locale: 'ar' | 'en') => (v ? new Date(v).toLocaleDateString(locale === 'ar' ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
  const bothDays = (v?: string) => (v ? `${dayIn(v, 'ar')} · ${dayIn(v, 'en')}` : '');
  const dateOf = data.acceptedAt || data.sentAt || new Date().toISOString();

  return (
    <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0" dir={ar ? 'rtl' : 'ltr'} data-invoice-rendered="true">
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 0; }
          .no-print { display: none !important; }
          html, body { background: #fff !important; }
          .agreement-sheet { box-shadow: none !important; margin: 0 !important; }
          .agreement-bg { display: block !important; position: fixed; inset: 0; width: 100%; height: 100%; object-fit: fill; z-index: 0; }
          .agreement-body { position: relative; z-index: 1; }
          .agreement-keep { break-inside: avoid; }
        }
        .agreement-bg { display: none; }
      `}</style>

      {!printMode && (
        <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between gap-3 px-4">
          <p className="text-sm text-slate-600">{tr('Influencer agreement', 'اتفاقية مؤثر')} · {data.companyName}</p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setLanguage(ar ? 'en' : 'ar')}>{ar ? 'English' : 'العربية'}</Button>
            <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="me-1 h-4 w-4" /> {tr('Print / PDF', 'طباعة / PDF')}</Button>
          </div>
        </div>
      )}

      <div
        className="agreement-sheet relative mx-auto bg-white text-slate-900 shadow-sm"
        style={{
          width: '210mm', maxWidth: '100%', minHeight: '297mm', boxSizing: 'border-box',
          padding: letterhead ? '45mm 18mm 35mm' : '16mm 18mm',
          ...(letterhead ? { backgroundImage: `url("${letterhead}")`, backgroundSize: '100% 100%', backgroundRepeat: 'no-repeat' } : {}),
        }}
      >
        {letterhead && <img className="agreement-bg" src={letterhead} alt="" />}
        <div className="agreement-body space-y-5 text-[13px] leading-relaxed">
          {!letterhead && data.brand.logoUrl && <img src={data.brand.logoUrl} alt="" className="h-12 object-contain" />}
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-xl font-bold" style={{ color: accent }}><Bi en="Influencer Agreement" ar="اتفاقية تعاون مع مؤثر" /></h1>
              <p className="mt-1 font-semibold">{data.campaignName}{data.clientName ? ` · ${data.clientName}` : ''}</p>
            </div>
            <span className="whitespace-nowrap text-end text-xs text-slate-500">{dayIn(dateOf, 'ar')}<br />{dayIn(dateOf, 'en')}</span>
          </div>

          <section className="agreement-keep grid gap-2 rounded-md border p-3 sm:grid-cols-2">
            <div>
              <p className="text-[11px] text-slate-500"><Bi en="First party (agency)" ar="الطرف الأول (الوكالة)" /></p>
              <p className="font-semibold">{data.companyName}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500"><Bi en="Second party (influencer)" ar="الطرف الثاني (المؤثر)" /></p>
              <p className="font-semibold"><bdi>{data.influencerName}</bdi></p>
              {data.handles.length > 0 && <p className="text-xs text-slate-600" dir="ltr">{data.handles.join(' · ')}</p>}
            </div>
          </section>

          <section className="agreement-keep">
            <h2 className="mb-2 font-bold"><Bi en="Content to publish" ar="المحتوى المطلوب" /></h2>
            <table className="w-full border-collapse text-[12px]">
              <thead>
                <tr className="text-white" style={{ background: '#1f1f1f' }}>
                  <th className="px-3 py-2 text-start">#</th>
                  <th className="px-3 py-2 text-start"><Bi en="Content" ar="المحتوى" /></th>
                  <th className="px-3 py-2 text-start"><Bi en="Platform" ar="المنصة" /></th>
                  <th className="px-3 py-2 text-start"><Bi en="Publish by" ar="موعد النشر" /></th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item, i) => (
                  <tr key={i} className="border-b">
                    <td className="px-3 py-2 text-slate-500">{i + 1}</td>
                    <td className="px-3 py-2">
                      <bdi>{item.title}</bdi>
                      {item.shootDate && <p className="text-[10.5px] text-slate-500"><Bi en="Filming" ar="التصوير" />: {bothDays(item.shootDate)}</p>}
                    </td>
                    <td className="px-3 py-2">{item.platform || '—'}</td>
                    <td className="px-3 py-2">{item.dueDate ? bothDays(item.dueDate) : <Bi en="As agreed" ar="حسب الاتفاق" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {(data.startDate || data.endDate) && (
              <p className="mt-2 text-xs text-slate-600">
                <Bi en="Campaign period" ar="فترة الحملة" />: {bothDays(data.startDate)}{data.endDate ? ` – ${bothDays(data.endDate)}` : ''}
              </p>
            )}
          </section>

          <section className="agreement-keep flex items-center justify-between rounded-md px-4 py-3" style={{ background: '#f3efe9' }}>
            <span className="font-bold"><Bi en="Total fee for the influencer" ar="إجمالي المبلغ المستحق للمؤثر" /></span>
            <span className="text-xl font-extrabold" style={{ color: accent }} dir="ltr">{fee}</span>
          </section>

          <section>
            <h2 className="mb-2 font-bold"><Bi en="Terms and conditions" ar="الشروط والأحكام" /></h2>
            {/* Arabic on the right, English on the left, whatever the page direction. */}
            <div className="grid grid-cols-2 gap-5 text-[11.5px] leading-relaxed" dir="ltr">
              <div className="whitespace-pre-line border-e pe-4 text-left" dir="ltr" lang="en">{data.termsEn}</div>
              <div className="whitespace-pre-line text-right" dir="rtl" lang="ar">{data.terms}</div>
            </div>
            <p className="mt-2 text-[10.5px] text-slate-500"><Bi en="If the two texts differ, the Arabic text prevails." ar="في حال الاختلاف بين النصين يُعتمد النص العربي." /></p>
          </section>

          <section className="agreement-keep grid grid-cols-2 gap-6 pt-4">
            <div>
              <p className="text-[11px] text-slate-500"><Bi en="For the agency" ar="عن الوكالة" /></p>
              <div className="flex h-16 items-end gap-2">
                {data.brand.signatureUrl && <img src={data.brand.signatureUrl} alt="" className="max-h-16 object-contain" />}
                {data.brand.stampUrl && <img src={data.brand.stampUrl} alt="" className="max-h-16 object-contain" />}
              </div>
              <p className="border-t pt-1 font-semibold">{data.companyName}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500"><Bi en="The influencer" ar="المؤثر" /></p>
              <div className="flex min-h-16 flex-col justify-end">
                {data.status === 'accepted' && data.signature?.image && (
                  <img src={data.signature.image} alt="" className="max-h-16 max-w-[200px] object-contain" />
                )}
                {data.status === 'accepted' && (
                  <span className="text-xs leading-snug text-green-700">
                    ✓ <Bi en={data.signature ? 'Signed electronically' : 'Accepted electronically'} ar={data.signature ? 'تم التوقيع إلكترونياً' : 'تمت الموافقة إلكترونياً'} /><br />{bothDays(data.acceptedAt)}
                  </span>
                )}
              </div>
              <p className="border-t pt-1 font-semibold"><bdi>{data.acceptedName || data.influencerName}</bdi></p>
            </div>
          </section>

          {data.status === 'accepted' && data.signature && (
            <section className="agreement-keep rounded-md border p-3 text-[11px] leading-relaxed text-slate-600">
              <p className="mb-1 flex items-center gap-1 font-bold text-slate-800">
                <ShieldCheck className="h-3.5 w-3.5 text-green-700" /> <Bi en="E-signature certificate" ar="شهادة التوقيع الإلكتروني" />
              </p>
              <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
                <span><Bi en="Signed by" ar="الموقّع" /></span><span><bdi>{data.acceptedName}</bdi></span>
                <span><Bi en="Date and time" ar="التاريخ والوقت" /></span>
                <span dir="ltr">{new Date(data.signature.at).toLocaleString('en-GB', { timeZone: 'Asia/Muscat', dateStyle: 'medium', timeStyle: 'medium' })} (Muscat)</span>
                <span><Bi en="Identity check" ar="التحقق من الهوية" /></span>
                <span>{data.signature.verified
                  ? <Bi en={`Code sent by WhatsApp to ${data.signature.phone} and entered`} ar={`رمز أُرسل على واتساب إلى ${data.signature.phone} وتم إدخاله`} />
                  : <Bi en="Name and drawn signature (no code)" ar="الاسم والتوقيع المرسوم (بدون رمز)" />}</span>
                {data.signature.ip && (<><span>IP</span><span dir="ltr">{data.signature.ip}</span></>)}
                {data.signature.userAgent && (<><span><Bi en="Device" ar="الجهاز" /></span><span dir="ltr" className="break-all">{data.signature.userAgent}</span></>)}
                <span><Bi en="Document fingerprint" ar="بصمة المستند" /></span><span dir="ltr" className="break-all font-mono">SHA-256 {data.signature.hash}</span>
              </div>
              <p className="mt-1 text-[10px]"><Bi en="Any change to the agreement after signing gives a different fingerprint." ar="أي تعديل على الاتفاقية بعد التوقيع يعطي بصمة مختلفة." /></p>
            </section>
          )}
        </div>
      </div>

      {!printMode && (
        <div className="no-print mx-auto mt-4 max-w-[210mm] px-4">
          {data.status === 'sent' && !declining && (
            <div className="space-y-3 rounded-lg bg-white p-4 shadow-sm">
              <p className="font-semibold">{tr('Your answer', 'ردّك على الاتفاقية')}</p>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                {tr('I have read the agreement and accept its content, fee and terms.', 'قرأت الاتفاقية وأوافق على المحتوى والمبلغ والشروط.')}
              </label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('Your full name', 'اسمك الكامل')} aria-label={tr('Your full name', 'اسمك الكامل')} />
              <div>
                <p className="mb-1 text-sm font-medium">{tr('Your signature', 'توقيعك')}</p>
                <SignaturePad onChange={setSignature} hint={tr('Sign here with your finger', 'وقّع هنا بإصبعك')} clearLabel={tr('Clear and sign again', 'امسح ووقّع من جديد')} />
              </div>
              {data.needsCode && (
                <div className="space-y-2 rounded-md bg-slate-50 p-3">
                  <p className="text-sm">{tr('To confirm it is you, we send a code to your WhatsApp', 'للتأكد إنك أنت، نرسل رمز على واتسابك')} <span dir="ltr">{data.codeTo}</span></p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={codeBusy} onClick={() => void sendCode()} className="gap-1">
                      <MessageCircle className="h-4 w-4 text-emerald-600" /> {codeSent ? tr('Send again', 'أرسل مرة ثانية') : tr('Send me the code', 'أرسل لي الرمز')}
                    </Button>
                    {codeSent && (
                      <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} dir="ltr" className="w-32 text-center tracking-widest"
                        value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="••••••" aria-label={tr('Code', 'الرمز')} />
                    )}
                  </div>
                  {codeSent && <p className="text-xs text-slate-500">{tr(`Valid for ${codeSent.minutes} minutes.`, `صالح لمدة ${codeSent.minutes} دقائق.`)}</p>}
                </div>
              )}
              {actionError && <p className="text-sm text-red-600">{actionError}</p>}
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy || !agree || name.trim().length < 2 || !signature || (Boolean(data.needsCode) && code.length !== 6)} onClick={() => void reply('accept')} className="gap-1 bg-green-600 hover:bg-green-700">
                  <CheckCircle2 className="h-4 w-4" /> {tr('Sign the agreement', 'أوقّع على الاتفاقية')}
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => setDeclining(true)} className="gap-1">
                  <XCircle className="h-4 w-4" /> {tr('Decline', 'اعتذار')}
                </Button>
              </div>
            </div>
          )}
          {data.status === 'sent' && declining && (
            <div className="space-y-3 rounded-lg bg-white p-4 shadow-sm">
              <p className="font-semibold">{tr('Decline the agreement', 'الاعتذار عن الاتفاقية')}</p>
              <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr('Reason (optional)', 'السبب (اختياري)')} />
              {actionError && <p className="text-sm text-red-600">{actionError}</p>}
              <div className="flex gap-2">
                <Button variant="destructive" disabled={busy} onClick={() => void reply('decline')}>{tr('Send', 'إرسال')}</Button>
                <Button variant="outline" disabled={busy} onClick={() => setDeclining(false)}>{tr('Back', 'رجوع')}</Button>
              </div>
            </div>
          )}
          {data.status === 'accepted' && (
            <p className="rounded-lg bg-green-50 p-4 text-center text-green-800">
              {tr(`Thank you — accepted by ${data.acceptedName} on ${day(data.acceptedAt)}.`, `شكراً لك — تمت الموافقة باسم ${data.acceptedName} بتاريخ ${day(data.acceptedAt)}.`)}
            </p>
          )}
          {data.status === 'declined' && (
            <p className="rounded-lg bg-slate-50 p-4 text-center text-slate-700">{tr('You declined this agreement. Thank you for letting us know.', 'تم تسجيل اعتذارك عن هذه الاتفاقية. شكراً لإبلاغنا.')}</p>
          )}
          {data.status === 'draft' && (
            <p className="rounded-lg bg-amber-50 p-4 text-center text-sm text-amber-800">{tr('Draft: this agreement has not been sent yet.', 'مسودة: هذه الاتفاقية لم تُرسل بعد.')}</p>
          )}
        </div>
      )}
    </div>
  );
}
