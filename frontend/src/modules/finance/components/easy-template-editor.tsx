'use client';

import * as React from 'react';
import { ArrowRight, ArrowLeft, Check, FileUp, PlusCircle, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/context/i18n-context';
import type { Company } from '@/modules/companies/types';
import type { InvoiceTemplateInput } from '@/services/financeService';
import type { Client, Invoice, InvoiceBankAccount, InvoiceTemplate } from '../types';
import { DocRenderer } from '../doc/doc-renderer';
import { templateToDoc } from '../doc/template-to-doc';
import { isInvoiceDoc } from '../doc/validation';
import { buildEasyDoc, MAX_SPACE_MM, type EasyChoices, type EasyLook } from '../doc/easy-doc';

export type EasyAsset = 'logoUrl' | 'letterheadPdfUrl' | 'stampUrl' | 'signatureUrl';

/** Drawn samples of the three looks, so the choice is made by eye. */
function LookSketch({ look, color }: { look: EasyLook; color: string }) {
  const line = (x: number, y: number, w: number, o = 0.25) => <rect x={x} y={y} width={w} height={3} rx={1.5} fill="#475569" opacity={o} />;
  return (
    <svg viewBox="0 0 90 110" className="h-24 w-full rounded border bg-white" aria-hidden="true">
      {look === 'band' && <><rect x={8} y={12} width={74} height={13} rx={2} fill={color} /><rect x={13} y={17} width={24} height={3} rx={1.5} fill="#fff" /></>}
      {look === 'formal' && <><rect x={30} y={13} width={30} height={5} rx={2} fill={color} /><rect x={8} y={24} width={74} height={1.5} fill={color} /></>}
      {look === 'clean' && <rect x={8} y={14} width={34} height={7} rx={2} fill={color} />}
      {line(8, 33, 24)}{line(8, 39, 30)}{line(54, 33, 28)}{line(54, 39, 28)}
      {look === 'clean' ? <rect x={8} y={58} width={74} height={1.5} fill={color} /> : <rect x={8} y={51} width={74} height={9} fill={color} />}
      {look === 'clean' && line(8, 52, 40, 0.5)}
      {line(8, 66, 40)}{line(66, 66, 16)}{line(8, 74, 34)}{line(66, 74, 16)}{line(58, 86, 24, 0.6)}
    </svg>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 border-b pb-5 last:border-b-0">
      <h3 className="flex items-center gap-2 font-semibold">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">{n}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function FilePick({ label, value, accept, busy, onPick, onClear, big }: {
  label: string; value?: string | null; accept: string; busy?: boolean; big?: boolean;
  onPick: (file: File) => void; onClear: () => void;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const id = React.useId();
  return (
    <div className="relative">
      <label
        htmlFor={id}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) onPick(f); }}
        className={`flex cursor-pointer items-center justify-center gap-3 rounded-md border border-dashed p-3 text-sm hover:bg-muted/50 focus-within:ring-2 focus-within:ring-ring ${big ? 'min-h-24' : 'min-h-20 flex-col gap-1 text-xs'}`}
      >
        {value ? <img src={value} alt="" className={`rounded border bg-white object-contain ${big ? 'h-24' : 'h-12'}`} /> : big ? <FileUp className="h-6 w-6 text-muted-foreground" /> : <Upload className="h-4 w-4 text-muted-foreground" />}
        <span className={value ? 'text-muted-foreground' : ''}>{busy ? tr('Reading…', 'نقرأ الملف…') : value ? tr('Change', 'تغيير') : label}</span>
        <input id={id} type="file" accept={accept} className="sr-only" aria-label={label} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f); }} />
      </label>
      {value && (
        <Button type="button" variant="ghost" size="icon" className="absolute end-1 top-1 h-7 w-7" onClick={onClear} aria-label={`${tr('Remove', 'إزالة')} — ${label}`}>
          <Trash2 className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

/** The template as it prints, on a sample, at the width there is. */
export function TemplateSheetPreview({ template, company, currency, fit }: {
  template: InvoiceTemplate; company?: Company | null; currency: string; fit?: boolean;
}) {
  const { language } = useI18n();
  const ar = language === 'ar';
  const tr = (en: string, arabic: string) => (ar ? arabic : en);
  const docType = template.docType ?? 'invoice';
  const quote = docType === 'quote';
  const [previewLanguage, setPreviewLanguage] = React.useState<'ar' | 'en'>(ar ? 'ar' : 'en');
  const [pricesOnly, setPricesOnly] = React.useState(false);
  const chip = (on: boolean) => `rounded-md border px-3 py-1 text-xs ${on ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted'}`;
  const sample = React.useMemo(() => {
    const inArabic = previewLanguage === 'ar';
    const goods = inArabic
      ? [['ديزل', 'طن', 700, 500], ['بيتومين 60/70', 'طن', 350, 1200], ['زيت أساس', 'طن', 910, 80]] as const
      : [['Diesel', 'MT', 700, 500], ['Bitumen 60/70', 'MT', 350, 1200], ['Base oil', 'MT', 910, 80]] as const;
    const now = new Date();
    const only = quote && pricesOnly;
    return {
      invoice: {
        id: 'preview', companyId: 'preview', clientId: 'preview', invoiceNumber: quote ? 'QT-0007' : docType === 'delivery' ? 'DN-0007' : 'INV-0007',
        issueDate: now, dueDate: new Date(now.getTime() + 15 * 86_400_000), status: 'Sent', currency, taxRate: 5, total: 0,
        lineItems: goods.map(([description, unit, unitPrice, quantity], i) => ({ itemType: 'Manual', sku: `A-${i + 1}`, description, unit, unitPrice, quantity: only ? 1 : quantity, amount: unitPrice * (only ? 1 : quantity), optional: only })),
      } as unknown as Invoice,
      client: { id: 'preview', name: inArabic ? 'شركة المثال للتجارة' : 'Example Trading LLC', address: inArabic ? 'مسقط، سلطنة عُمان' : 'Muscat, Sultanate of Oman', email: 'client@example.com' } as unknown as Client,
      fields: inArabic
        ? { 'field.origin': 'سلطنة عُمان', 'field.delivery_terms': 'تسليم ميناء صحار', 'field.packaging': 'براميل حديد' }
        : { 'field.origin': 'Sultanate of Oman', 'field.delivery_terms': 'FOB Sohar Port', 'field.packaging': 'Steel drums' },
      extras: { 'contact.name': { type: 'text', value: inArabic ? 'اسم المسؤول' : 'Contact name' } },
    };
  }, [previewLanguage, pricesOnly, quote, docType, currency]);

  // The sheet is drawn at its real size and shrunk to the space there is.
  const frame = React.useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = React.useState(1);
  React.useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const fit = () => setZoom(Math.min(1, (el.clientWidth - 24) / 794));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  return (
    <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{tr('Preview', 'المعاينة')}</span>
            <button type="button" aria-pressed={previewLanguage === 'ar'} className={chip(previewLanguage === 'ar')} onClick={() => setPreviewLanguage('ar')}>عربي</button>
            <button type="button" aria-pressed={previewLanguage === 'en'} className={chip(previewLanguage === 'en')} onClick={() => setPreviewLanguage('en')}>English</button>
            {quote && <button type="button" aria-pressed={pricesOnly} className={chip(pricesOnly)} onClick={() => setPricesOnly((v) => !v)}>{tr('Prices only, no total', 'أسعار فقط بدون إجمالي')}</button>}
          </div>
          <div ref={frame} className={`${fit ? 'max-h-[calc(100vh-9rem)]' : ''} overflow-auto rounded-lg border bg-muted/30 p-3`}>
            <div dir={previewLanguage === 'ar' ? 'rtl' : 'ltr'} style={{ zoom, width: 794, marginInline: 'auto' }} data-easy-preview>
              <DocRenderer
                doc={isInvoiceDoc(template.doc) ? template.doc : templateToDoc(template)}
                direction={previewLanguage === 'ar' ? 'rtl' : 'ltr'}
                invoice={sample.invoice}
                client={sample.client}
                company={company}
                fields={sample.fields}
                extras={sample.extras as never}
                template={template}
              />
            </div>
          </div>
    </div>
  );
}

export interface EasyTemplateEditorProps {
  form: InvoiceTemplateInput;
  choices: EasyChoices;
  company?: Company | null;
  currency: string;
  saving: boolean;
  /** Saving will replace a design drawn by hand. */
  replacesDesign: boolean;
  /** Company picker (a group's template), shown above the steps. */
  header?: React.ReactNode;
  onForm: (patch: Partial<InvoiceTemplateInput>) => void;
  onChoices: (next: EasyChoices) => void;
  onUpload: (field: EasyAsset, file: File) => Promise<void>;
  onSave: () => void;
  onClose: () => void;
}

export function EasyTemplateEditor({ form, choices, company, currency, saving, replacesDesign, header, onForm, onChoices, onUpload, onSave, onClose }: EasyTemplateEditorProps) {
  const { language } = useI18n();
  const ar = language === 'ar';
  const tr = (en: string, arabic: string) => (ar ? arabic : en);
  const docType = form.docType ?? 'invoice';
  const quote = docType === 'quote';
  const [reading, setReading] = React.useState<EasyAsset | null>(null);

  const pick = async (field: EasyAsset, file: File) => {
    setReading(field);
    try { await onUpload(field, file); } finally { setReading(null); }
  };
  const show = (key: keyof EasyChoices['show'], value: boolean) => onChoices({ ...choices, show: { ...choices.show, [key]: value } });
  const space = (key: keyof EasyChoices['space'], value: number) => onChoices({ ...choices, space: { ...choices.space, [key]: value } });

  const banks = form.bankAccounts ?? [];
  const setBank = (id: string, patch: Partial<InvoiceBankAccount>) => onForm({ bankAccounts: banks.map((b) => (b.id === id ? { ...b, ...patch } : b)) });

  const doc = React.useMemo(() => buildEasyDoc(choices, { ...form, docType } as unknown as InvoiceTemplate), [choices, form, docType]);
  const looks: Array<[EasyLook, string]> = [['clean', tr('Simple', 'بسيط')], ['formal', tr('Formal', 'رسمي')], ['band', tr('Colour band', 'شريط ملوّن')]];
  const toggles: Array<[keyof EasyChoices['show'], string]> = [
    ...(quote ? [['contact', tr('Contact person', 'اسم المسؤول عند العميل')]] as Array<[keyof EasyChoices['show'], string]> : []),
    ['number', tr('Line numbers', 'ترقيم الأصناف')],
    ['sku', tr('Item code', 'رمز الصنف')],
    ['unit', tr('Unit (ton, litre…)', 'وحدة القياس (طن، لتر…)')],
    ...(quote ? [['supply', tr('Supply details: origin, delivery, packaging, inspection', 'تفاصيل التوريد: المنشأ والتسليم والتعبئة والفحص')]] as Array<[keyof EasyChoices['show'], string]> : []),
    ['sign', tr('Stamp and signature', 'الختم والتوقيع')],
  ];
  const Back = ar ? ArrowRight : ArrowLeft;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}><Back className="me-1 h-4 w-4" />{tr('Back to templates', 'رجوع للقوالب')}</Button>
        <Button type="button" onClick={onSave} disabled={saving || !form.name.trim()}><Check className="me-2 h-4 w-4" />{saving ? tr('Saving…', 'جارٍ الحفظ…') : tr('Save template', 'حفظ القالب')}</Button>
      </div>
      {replacesDesign && (
        <p className="rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
          {tr('This template has a design drawn by hand. Saving here replaces it. To keep both, go back and copy the template first.', 'هذا القالب له تصميم مرسوم يدويًا، والحفظ هنا يستبدله. إذا تبغى الاثنين، ارجع وانسخ القالب أولًا.')}
        </p>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(320px,400px)_minmax(0,1fr)]">
        <div className="space-y-5 rounded-lg border p-4">
          {header}
          <div className="space-y-1">
            <Label htmlFor="easy-name">{tr('Template name', 'اسم القالب')}</Label>
            <Input id="easy-name" dir="auto" value={form.name} onChange={(e) => onForm({ name: e.target.value })} />
          </div>

          <Step n={1} title={tr('Your letterhead', 'ورقتكم الرسمية')}>
            <FilePick big label={tr('Upload the letterhead (PDF or picture)', 'ارفع الورقة الرسمية (ملف أو صورة)')} value={form.letterheadImageUrl} accept="image/*,application/pdf" busy={reading === 'letterheadPdfUrl'} onPick={(f) => void pick('letterheadPdfUrl', f)} onClear={() => { onForm({ letterheadImageUrl: '', letterheadPdfUrl: '' }); onChoices({ ...choices, space: { top: 15, bottom: 15, sides: 15 } }); }} />
            {form.letterheadImageUrl ? (
              <>
                <p className="text-xs text-muted-foreground">{tr('We placed the text in the empty part of the sheet. Move it if needed:', 'حطّينا الكلام في المساحة الفاضية من الورقة. حرّكه إذا احتجت:')}</p>
                {([['top', tr('Space at the top', 'المسافة من فوق')], ['bottom', tr('Space at the bottom', 'المسافة من تحت')], ['sides', tr('Space at the sides', 'المسافة من الجوانب')]] as const).map(([key, label]) => (
                  <div key={key} className="space-y-2">
                    <div className="flex justify-between text-xs"><span>{label}</span><span dir="ltr">{choices.space[key]} mm</span></div>
                    <Slider dir={ar ? 'rtl' : 'ltr'} aria-label={label} min={5} max={key === 'sides' ? 40 : MAX_SPACE_MM} step={1} value={[choices.space[key]]} onValueChange={([v]) => space(key, v)} />
                  </div>
                ))}
              </>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">{tr('No letterhead? Upload the logo and we print it with the company name and address.', 'ما عندك ورقة رسمية؟ ارفع الشعار ونطبعه مع اسم الشركة وعنوانها.')}</p>
                <FilePick label={tr('Upload the logo', 'ارفع الشعار')} value={form.logoUrl} accept="image/*" busy={reading === 'logoUrl'} onPick={(f) => void pick('logoUrl', f)} onClear={() => onForm({ logoUrl: '' })} />
                <label className="flex items-center justify-between gap-3 text-sm">{tr('Company address', 'عنوان الشركة')}<Switch checked={form.showCompanyAddress !== false} onCheckedChange={(v) => onForm({ showCompanyAddress: v })} /></label>
              </>
            )}
          </Step>

          <Step n={2} title={tr('Look and colour', 'الشكل واللون')}>
            <div className="grid grid-cols-3 gap-2">
              {looks.map(([look, label]) => (
                <button key={look} type="button" aria-pressed={choices.look === look} onClick={() => onChoices({ ...choices, look })} className={`space-y-1 rounded-md border p-1.5 text-center text-xs ${choices.look === look ? 'border-primary ring-2 ring-primary' : 'hover:bg-muted'}`}>
                  <LookSketch look={look} color={form.primaryColor || '#111827'} />
                  {label}
                </button>
              ))}
            </div>
            <label className="flex items-center justify-between gap-3 text-sm">
              {tr('Colour', 'اللون')}
              <Input type="color" className="h-9 w-16 p-1" value={form.primaryColor} onChange={(e) => onForm({ primaryColor: e.target.value, accentColor: e.target.value })} />
            </label>
          </Step>

          <Step n={3} title={tr('What it shows', 'وش يظهر فيه')}>
            {toggles.map(([key, label]) => (
              <label key={key} className="flex items-center justify-between gap-3 text-sm"><span>{label}</span><Switch checked={choices.show[key]} onCheckedChange={(v) => show(key, v)} /></label>
            ))}
            <label className="flex items-center justify-between gap-3 text-sm"><span>{tr('Scan code for the online copy', 'رمز المسح للنسخة الإلكترونية')}</span><Switch checked={form.qrEnabled !== false} onCheckedChange={(v) => onForm({ qrEnabled: v })} /></label>
            {choices.show.sign && (
              <div className="grid grid-cols-2 gap-2">
                <FilePick label={tr('Upload the stamp', 'ارفع الختم')} value={form.stampUrl} accept="image/*" busy={reading === 'stampUrl'} onPick={(f) => void pick('stampUrl', f)} onClear={() => onForm({ stampUrl: '' })} />
                <FilePick label={tr('Upload the signature', 'ارفع التوقيع')} value={form.signatureUrl} accept="image/*" busy={reading === 'signatureUrl'} onPick={(f) => void pick('signatureUrl', f)} onClear={() => onForm({ signatureUrl: '' })} />
              </div>
            )}
          </Step>

          <Step n={4} title={tr('Fixed wording', 'الكلام الثابت')}>
            {quote && (
              <div className="space-y-1">
                <Label htmlFor="easy-intro">{tr('Opening words', 'المقدمة')}</Label>
                <Textarea id="easy-intro" dir="auto" rows={2} value={choices.intro} onChange={(e) => onChoices({ ...choices, intro: e.target.value })} />
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="easy-terms">{tr('Terms', 'الشروط')}</Label>
              <Textarea id="easy-terms" dir="auto" rows={4} value={form.terms || ''} onChange={(e) => onForm({ terms: e.target.value })} placeholder={quote ? tr('Payment, delivery, validity…', 'الدفع، التسليم، مدة العرض…') : undefined} />
              {quote && <p className="text-xs text-muted-foreground">{tr('Can be changed on each quotation.', 'تقدر تغيّرها في كل عرض.')}</p>}
            </div>
            <div className="space-y-1">
              <Label htmlFor="easy-footer">{tr('Line at the end', 'سطر في النهاية')}</Label>
              <Input id="easy-footer" dir="auto" value={form.footerNote || ''} onChange={(e) => onForm({ footerNote: e.target.value })} />
            </div>
          </Step>

          {docType === 'invoice' && (
            <Step n={5} title={tr('How the client pays', 'كيف يدفع العميل')}>
              <Textarea dir="auto" rows={2} aria-label={tr('Payment instructions', 'تعليمات الدفع')} placeholder={tr('Payment instructions', 'تعليمات الدفع')} value={form.paymentInstructions || ''} onChange={(e) => onForm({ paymentInstructions: e.target.value })} />
              {banks.map((b) => (
                <div key={b.id} className="space-y-2 rounded-md border p-2">
                  {([['bankName', tr('Bank name', 'اسم البنك')], ['accountHolder', tr('Account holder', 'صاحب الحساب')], ['accountNumber', tr('Account number', 'رقم الحساب')], ['iban', tr('IBAN', 'الآيبان')], ['swift', tr('SWIFT', 'رمز السويفت')]] as const).map(([key, label]) => (
                    <Input key={key} className="h-8" aria-label={label} placeholder={label} value={b[key] ?? ''} onChange={(e) => setBank(b.id, { [key]: e.target.value })} />
                  ))}
                  <Button type="button" variant="ghost" size="sm" onClick={() => onForm({ bankAccounts: banks.filter((x) => x.id !== b.id) })}><Trash2 className="me-1 h-3.5 w-3.5" />{tr('Remove account', 'إزالة الحساب')}</Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => onForm({ bankAccounts: [...banks, { id: `bank-${Date.now()}` }] })}><PlusCircle className="me-1 h-4 w-4" />{tr('Add bank account', 'إضافة حساب بنكي')}</Button>
            </Step>
          )}

          <label className="flex items-center justify-between gap-3 text-sm font-medium">{tr('Use it by default', 'استخدمه كقالب أساسي')}<Switch checked={form.isDefault} onCheckedChange={(v) => onForm({ isDefault: v })} /></label>
        </div>

        <div className="space-y-2 lg:sticky lg:top-20 lg:self-start">
          <TemplateSheetPreview template={{ ...form, docType, doc } as unknown as InvoiceTemplate} company={company} currency={currency} fit />
        </div>
      </div>
    </div>
  );
}
