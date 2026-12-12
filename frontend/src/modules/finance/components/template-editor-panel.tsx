'use client';

import * as React from 'react';
import {
  AlignJustify, Banknote, FilePlus2, FileUp, Heading, Image as ImageIcon, ListTree, Minus, MoveVertical, PenLine, PlusCircle, QrCode, ScrollText, Sigma, Ship, Stamp,
  StickyNote, Table2, Trash2, Type, Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import type { InvoiceTemplateInput } from '@/services/financeService';
import { MAX_SPACE_MM } from '../doc/easy-doc';
import { pieceKinds, type PieceKind } from '../doc/edit-doc';
import { DOC_LOOKS } from '../doc/looks';
import type { DocLook, InvoiceDoc } from '../doc/types';
import type { InvoiceBankAccount, TemplateDocumentType } from '../types';
import { isWrittenKind } from '../doc/written-kinds';
import type { TemplateAsset } from './template-assets';

const useTr = () => {
  const { language } = useI18n();
  return (en: string, ar: string) => (language === 'ar' ? ar : en);
};

const Title = ({ children }: { children: React.ReactNode }) => <h3 className="text-sm font-semibold">{children}</h3>;
const Hint = ({ children }: { children: React.ReactNode }) => <p className="text-[13px] text-muted-foreground">{children}</p>;

/** Drawn samples, so the look is chosen by eye. They read from the right on an Arabic screen. */
function LookSketch({ look, color, mirrored }: { look?: DocLook; color: string; mirrored: boolean }) {
  const bar = (x: number, y: number, width: number, fill = '#cbd5de', height = 3) => <rect x={x} y={y} width={width} height={height} rx={1.5} fill={fill} />;
  const filled = look === 'formal' || look === 'band';
  return (
    <svg viewBox="0 0 100 120" className="block h-auto w-full rounded border bg-white" style={mirrored ? { transform: 'scaleX(-1)' } : undefined} aria-hidden="true">
      {look === 'frame' && <rect x={5} y={5} width={90} height={110} fill="none" stroke={color} strokeWidth={1.5} />}
      {look === 'side' && <rect x={0} y={0} width={7} height={120} fill={color} />}
      {look === 'band' && <><rect x={14} y={11} width={72} height={12} rx={2} fill={color} />{bar(20, 15.5, 22, '#fff')}</>}
      {look === 'formal' && <>{bar(34, 13, 32, color, 6)}{bar(14, 22, 72, color, 1.5)}</>}
      {look === 'frame' && bar(34, 14, 32, color, 6)}
      {(look === 'simple' || look === 'side') && bar(14, 14, 32, color, 6)}
      {look === 'calm' && bar(14, 14, 26, '#33414f', 5)}
      {!look && <>{bar(14, 14, 20, '#94a3b8', 6)}<path d="m58 12 8 8-12 12-9 1 1-9Z" fill="none" stroke="#94a3b8" strokeWidth={2} strokeLinejoin="round" /></>}
      {bar(14, 30, 24)}{bar(14, 36, 18)}{bar(64, 30, 22)}{bar(64, 36, 22)}
      {filled ? <rect x={14} y={46} width={72} height={7} fill={color} /> : bar(14, 50, 72, look === 'calm' ? '#c9d2da' : color, look === 'calm' ? 1 : 2)}
      {bar(14, 58, 72, '#e3e9ee', 2)}{bar(14, 66, 72, '#e3e9ee', 2)}{bar(14, 74, 72, '#e3e9ee', 2)}
      {bar(60, 90, 26, color, 4)}
    </svg>
  );
}

const SWATCHES = ['#0f4c5c', '#1d3a6e', '#7a2433', '#8f6718', '#1f5c3a', '#22282f'];

export function ColourPick({ colour, onColour }: { colour: string; onColour: (colour: string) => void }) {
  const tr = useTr();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {SWATCHES.map((c) => (
        <button key={c} type="button" aria-label={`${tr('Colour', 'اللون')} ${c}`} aria-pressed={colour.toLowerCase() === c} onClick={() => onColour(c)} className={cn('h-9 w-9 rounded-lg border-2 border-background ring-1 ring-border', colour.toLowerCase() === c && 'ring-2 ring-primary')} style={{ background: c }} />
      ))}
      <Input type="color" aria-label={tr('Another colour', 'لون آخر')} className="h-9 w-12 p-1" value={/^#[0-9a-f]{6}$/i.test(colour) ? colour : '#111827'} onChange={(event) => onColour(event.target.value)} />
    </div>
  );
}

/** How far the text keeps from the edges of the paper, in mm. */
export function SpaceSliders({ margin, onSpace }: { margin: InvoiceDoc['page']['margin']; onSpace: (patch: Partial<InvoiceDoc['page']['margin']>) => void }) {
  const tr = useTr();
  const { language } = useI18n();
  const spaces = [
    ['top', tr('Space at the top', 'المسافة من فوق'), margin.top ?? 15, MAX_SPACE_MM],
    ['bottom', tr('Space at the bottom', 'المسافة من تحت'), margin.bottom ?? 15, MAX_SPACE_MM],
    ['sides', tr('Space at the sides', 'المسافة من الجوانب'), margin.left ?? 15, 40],
  ] as const;
  return (
    <>
      {spaces.map(([key, label, value, max]) => (
        <div key={key} className="space-y-2">
          <div className="flex justify-between text-xs"><span>{label}</span><span dir="ltr">{value} mm</span></div>
          <Slider dir={language === 'ar' ? 'rtl' : 'ltr'} aria-label={label} min={5} max={max} step={1} value={[value]} onValueChange={([v]) => onSpace(key === 'sides' ? { left: v, right: v } : { [key]: v })} />
        </div>
      ))}
    </>
  );
}

/** Said in place of a choice that the company identity makes. */
function FromIdentity({ children, onEdit }: { children: React.ReactNode; onEdit: () => void }) {
  const tr = useTr();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-[13px]">
      <span>{children}</span>
      <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={onEdit}>{tr('Change the identity', 'تعديل الهوية')}</Button>
    </div>
  );
}

export function LookPanel({ doc, drawn, onIdentity, onLook, onColour }: {
  doc: InvoiceDoc;
  /** The design came drawn by hand and can be printed that way. */
  drawn: boolean;
  /** Opens the company identity, while the colour comes from it. */
  onIdentity?: () => void;
  onLook: (look: DocLook | undefined) => void;
  onColour: (colour: string) => void;
}) {
  const tr = useTr();
  const { language } = useI18n();
  const colour = doc.theme.primaryColor;
  const looks: Array<{ look?: DocLook; label: string; labelAr: string }> = [...(drawn ? [{ look: undefined, label: 'As it was drawn', labelAr: 'كما رُسم' }] : []), ...DOC_LOOKS];
  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <div><Title>{tr('Look', 'الشكل')}</Title><Hint>{tr('Your words stay; only the look changes.', 'كلامك يبقى كما هو، ويتغيّر الشكل فقط.')}</Hint></div>
        <div className="grid grid-cols-3 gap-2 md:grid-cols-2">
          {looks.map(({ look, label, labelAr }) => (
            <button
              key={look ?? 'drawn'}
              type="button"
              aria-pressed={doc.look === look}
              onClick={() => onLook(look)}
              className={cn('space-y-1 rounded-lg border p-1.5 text-center text-[13px] transition-transform duration-150 ease-out active:scale-[.97]', doc.look === look ? 'border-primary bg-primary/10 font-semibold ring-1 ring-primary' : 'hover:bg-muted')}
            >
              <LookSketch look={look} color={colour} mirrored={language === 'ar'} />
              {tr(label, labelAr)}
            </button>
          ))}
        </div>
      </section>
      <section className="space-y-3">
        <Title>{tr('Colour', 'اللون')}</Title>
        {onIdentity
          ? <FromIdentity onEdit={onIdentity}>{tr('The colour comes from the company identity.', 'اللون من هوية الشركة.')}</FromIdentity>
          : <ColourPick colour={colour} onColour={onColour} />}
      </section>
    </div>
  );
}

const PIECES: Record<PieceKind, [icon: React.ElementType, en: string, ar: string]> = {
  text: [Type, 'Text', 'نص'], heading: [Heading, 'Heading', 'عنوان'], details: [ListTree, 'Information', 'معلومات'], lineItems: [Table2, 'Table', 'جدول الأصناف'],
  totals: [Sigma, 'Total', 'الإجمالي'], payment: [Banknote, 'Bank account', 'حساب بنكي'], signature: [PenLine, 'Signatures', 'توقيع'], stamp: [Stamp, 'Stamp', 'الختم'],
  image: [ImageIcon, 'Picture', 'صورة'], qr: [QrCode, 'Scan code', 'رمز المسح'], divider: [Minus, 'Line', 'خط فاصل'], spacer: [MoveVertical, 'Space', 'مسافة'],
  pageBreak: [FilePlus2, 'New page', 'صفحة جديدة'], notes: [StickyNote, 'Notes', 'الملاحظات'],
  intro: [AlignJustify, 'Opening words', 'المقدمة'], terms: [ScrollText, 'Terms', 'الشروط'], supply: [Ship, 'Supply details', 'تفاصيل التوريد'],
};
const PER_QUOTE: PieceKind[] = ['intro', 'terms', 'supply'];

export function AddPanel({ doc, docType, onAdd }: { doc: InvoiceDoc; docType: TemplateDocumentType; onAdd: (kind: PieceKind) => void }) {
  const tr = useTr();
  const kinds = pieceKinds(doc, docType);
  const grid = (list: PieceKind[]) => (
    <div className="grid grid-cols-2 gap-2">
      {list.map((kind) => {
        const [Icon, en, ar] = PIECES[kind];
        return (
          <button key={kind} type="button" onClick={() => onAdd(kind)} className="flex min-h-11 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-start text-[13px] transition-transform duration-150 ease-out hover:bg-muted active:scale-[.97]">
            <Icon className="h-4 w-4 shrink-0 text-primary" />{kind === 'notes' && isWrittenKind(docType) ? tr('The text', 'نص المستند') : tr(en, ar)}
          </button>
        );
      })}
    </div>
  );
  const own = kinds.filter((k) => PER_QUOTE.includes(k));
  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <div><Title>{tr('Add a piece', 'أضف جزءًا')}</Title><Hint>{tr('It goes under the selected piece, and you can drag it.', 'ينزل تحت الجزء المحدد، وتقدر تسحبه.')}</Hint></div>
        {grid(kinds.filter((k) => !PER_QUOTE.includes(k)))}
      </section>
      {own.length > 0 && (
        <section className="space-y-3">
          <div><Title>{tr('Changes on each quotation', 'يتغيّر في كل عرض')}</Title><Hint>{tr('What you write here is used when the quotation leaves it empty.', 'ما تكتبه هنا يُستخدم إذا تُرك فارغًا في العرض.')}</Hint></div>
          {grid(own)}
        </section>
      )}
    </div>
  );
}

export function FilePick({ label, value, accept, busy, onPick, onClear, big }: {
  label: string; value?: string | null; accept: string; busy?: boolean; big?: boolean;
  onPick: (file: File) => void; onClear: () => void;
}) {
  const tr = useTr();
  const id = React.useId();
  return (
    <div className="relative">
      <label
        htmlFor={id}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) onPick(f); }}
        className={`flex cursor-pointer items-center justify-center gap-3 rounded-md border border-dashed p-3 text-sm hover:bg-muted/50 focus-within:ring-2 focus-within:ring-ring ${big ? 'min-h-24' : 'min-h-20 flex-col gap-1 text-center text-xs'}`}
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

export function PaperPanel({ form, doc, docType, reading, header, identity, onForm, onNoLetterhead, onSpace, onTurn, onUpload }: {
  form: InvoiceTemplateInput;
  doc: InvoiceDoc;
  docType: TemplateDocumentType;
  /** The file being read now. */
  reading: TemplateAsset | null;
  /** The issuing company, for a group. */
  header?: React.ReactNode;
  /** The company's papers kept once: whether there are any, and whether this template follows them. */
  identity?: { exists: boolean; follows: boolean; onFollow: (on: boolean) => void; onEdit: () => void };
  onForm: (patch: Partial<InvoiceTemplateInput>, tag?: string) => void;
  /** Take the letterhead away, with the room left for it. */
  onNoLetterhead: () => void;
  onSpace: (patch: Partial<InvoiceDoc['page']['margin']>) => void;
  /** Turn the paper, where the document allows it. */
  onTurn?: (orientation: InvoiceDoc['page']['orientation']) => void;
  onUpload: (field: TemplateAsset, file: File) => void;
}) {
  const tr = useTr();
  const banks = form.bankAccounts ?? [];
  const setBank = (id: string, patch: Partial<InvoiceBankAccount>) => onForm({ bankAccounts: banks.map((b) => (b.id === id ? { ...b, ...patch } : b)) }, `bank:${id}`);
  const follows = Boolean(identity?.follows);
  const unwritten = (blocks: InvoiceDoc['body']): boolean => blocks.some((b) => (b.type === 'signature' && !b.who?.length) || (b.type === 'container' && unwritten(b.children)));
  return (
    <div className="space-y-5">
      {header}
      {identity && (
        <section className="space-y-2">
          <Title>{tr('Company identity', 'هوية الشركة')}</Title>
          {identity.exists ? (
            <>
              <label className="flex min-h-11 items-center justify-between gap-3 text-sm">{tr('Use the company identity', 'استخدم هوية الشركة')}<Switch checked={follows} onCheckedChange={identity.onFollow} /></label>
              {follows
                ? <FromIdentity onEdit={identity.onEdit}>{tr('Letterhead, logo, colour, stamp and signature come from it.', 'منها الورقة والشعار واللون والختم والتوقيع.')}</FromIdentity>
                : <Hint>{tr('This template has papers of its own, below.', 'هذا القالب له ورقته الخاصة بالأسفل.')}</Hint>}
            </>
          ) : (
            <>
              <Hint>{tr('Keep the letterhead, stamp and colour in one place, for all the templates.', 'احفظ الورقة والختم واللون في مكان واحد لكل القوالب.')}</Hint>
              <Button type="button" variant="outline" size="sm" onClick={identity.onEdit}>{tr('Set it up', 'جهّزها')}</Button>
            </>
          )}
        </section>
      )}
      <section className="space-y-3">
        <Title>{follows ? tr('The paper', 'الورقة') : tr('Our letterhead', 'ورقتنا الرسمية')}</Title>
        {!follows && <>
        <FilePick big label={tr('Upload the letterhead (PDF or picture)', 'ارفع الورقة الرسمية (ملف أو صورة)')} value={form.letterheadImageUrl} accept="image/*,application/pdf" busy={reading === 'letterheadPdfUrl'} onPick={(f) => onUpload('letterheadPdfUrl', f)} onClear={onNoLetterhead} />
        {!form.letterheadImageUrl && (
          <>
            <Hint>{tr('No letterhead? Upload the logo and it prints with the company name.', 'ما عندك ورقة رسمية؟ ارفع الشعار ويُطبع مع اسم الشركة.')}</Hint>
            <FilePick label={tr('Upload the logo', 'ارفع الشعار')} value={form.logoUrl} accept="image/*" busy={reading === 'logoUrl'} onPick={(f) => onUpload('logoUrl', f)} onClear={() => onForm({ logoUrl: '' })} />
          </>
        )}
        </>}
        {onTurn && (
          <div role="group" aria-label={tr('Paper', 'اتجاه الورقة')} className="grid grid-cols-2 gap-2">
            {([['portrait', tr('Upright', 'طولية')], ['landscape', tr('Sideways', 'عرضية')]] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={doc.page.orientation === value} onClick={() => onTurn(value)} className={cn('flex min-h-11 items-center justify-center gap-2 rounded-lg border text-[13px] transition-transform duration-150 ease-out active:scale-[.97]', doc.page.orientation === value ? 'border-primary bg-primary/10 font-semibold ring-1 ring-primary' : 'hover:bg-muted')}>
                <span aria-hidden="true" className={cn('rounded-sm border-2 border-current', value === 'portrait' ? 'h-5 w-3.5' : 'h-3.5 w-5')} />{label}
              </button>
            ))}
          </div>
        )}
        {follows && form.letterheadImageUrl
          ? <Hint>{tr('The text keeps inside the letterhead, as set in the identity.', 'الكلام داخل الورقة الرسمية كما هو محدد في الهوية.')}</Hint>
          : <SpaceSliders margin={doc.page.margin} onSpace={onSpace} />}
      </section>
      <section className="space-y-3">
        <div><Title>{tr('Stamp and signature', 'الختم والتوقيع')}</Title><Hint>{tr('They print where the signature piece is. Drag the stamp on the sheet to put it anywhere.', 'يُطبعان في مكان جزء التوقيع. واسحب الختم على الورقة لتحطه في أي مكان.')}</Hint></div>
        {form.signatureUrl && unwritten(doc.body) && (
          <div className="space-y-1"><Label htmlFor="sheet-signature-label">{tr('Words under the signature', 'الكلام تحت التوقيع')}</Label><Input id="sheet-signature-label" dir="auto" placeholder={tr('Authorized signature', 'التوقيع المعتمد')} value={form.signatureLabel || ''} onChange={(e) => onForm({ signatureLabel: e.target.value }, 'signature-label')} /></div>
        )}
        {!follows && <div className="grid grid-cols-2 gap-2">
          <FilePick label={tr('Upload the stamp', 'ارفع الختم')} value={form.stampUrl} accept="image/*" busy={reading === 'stampUrl'} onPick={(f) => onUpload('stampUrl', f)} onClear={() => onForm({ stampUrl: '' })} />
          <FilePick label={tr('Upload the signature', 'ارفع التوقيع')} value={form.signatureUrl} accept="image/*" busy={reading === 'signatureUrl'} onPick={(f) => onUpload('signatureUrl', f)} onClear={() => onForm({ signatureUrl: '' })} />
        </div>}
      </section>
      {(docType === 'invoice' || docType === 'statement') && (
        <section className="space-y-3">
          <Title>{tr('How the client pays', 'كيف يدفع العميل')}</Title>
          <Textarea dir="auto" rows={2} aria-label={tr('Payment instructions', 'تعليمات الدفع')} placeholder={tr('Payment instructions', 'تعليمات الدفع')} value={form.paymentInstructions || ''} onChange={(e) => onForm({ paymentInstructions: e.target.value }, 'pay')} />
          {banks.map((b) => (
            <div key={b.id} className="space-y-2 rounded-md border p-2">
              {([['bankName', tr('Bank name', 'اسم البنك')], ['accountHolder', tr('Account holder', 'صاحب الحساب')], ['accountNumber', tr('Account number', 'رقم الحساب')], ['iban', tr('IBAN', 'الآيبان')], ['swift', tr('SWIFT', 'رمز السويفت')]] as const).map(([key, label]) => (
                <Input key={key} className="h-9" aria-label={label} placeholder={label} value={b[key] ?? ''} onChange={(e) => setBank(b.id, { [key]: e.target.value })} />
              ))}
              <Button type="button" variant="ghost" size="sm" onClick={() => onForm({ bankAccounts: banks.filter((x) => x.id !== b.id) })}><Trash2 className="me-1 h-3.5 w-3.5" />{tr('Remove account', 'إزالة الحساب')}</Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => onForm({ bankAccounts: [...banks, { id: `bank-${Date.now()}` }] })}><PlusCircle className="me-1 h-4 w-4" />{tr('Add bank account', 'إضافة حساب بنكي')}</Button>
        </section>
      )}
      <section className="space-y-3 border-t pt-4">
        <label className="flex items-center justify-between gap-3 text-sm">{tr('Watermark behind the text', 'كلمة خفيفة خلف الكلام')}<Switch checked={form.watermarkEnabled === true} onCheckedChange={(v) => onForm({ watermarkEnabled: v })} /></label>
        {form.watermarkEnabled && (
          <div className="space-y-1"><Label htmlFor="sheet-watermark">{tr('The word', 'الكلمة')}</Label><Input id="sheet-watermark" dir="auto" value={form.watermarkText || ''} onChange={(e) => onForm({ watermarkText: e.target.value }, 'watermark')} /></div>
        )}
        <label className="flex items-center justify-between gap-3 text-sm font-medium">{tr('Use it by default', 'استخدمه كقالب أساسي')}<Switch checked={form.isDefault} onCheckedChange={(v) => onForm({ isDefault: v })} /></label>
      </section>
    </div>
  );
}
