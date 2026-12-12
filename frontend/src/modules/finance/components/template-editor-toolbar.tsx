'use client';

import * as React from 'react';
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, Bold, Columns3, Copy, Landmark, Minus, Plus, Stamp, Trash2, Undo2, Upload,
} from 'lucide-react';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { addOwnColumn, addRow, columnKeys, copyPiece, nudge, patchBlock, patchStyle, removeBlock, removeRow, toggleColumn } from '../doc/edit-doc';
import { lookTitleLevel } from '../doc/looks';
import { docStrings, localizeLabel } from '../doc/strings';
import { sheetTokenGroups, templateFields, tokenName } from '../doc/tokens';
import type { Block, BlockStyle, DetailsBlock, DocLanguage, ImageBlock, InvoiceDoc, LineItemsBlock, SignatureBlock, SpacerBlock, TotalsBlock } from '../doc/types';
import { applyWords } from '../doc/words';
import { isWrittenKind } from '../doc/written-kinds';
import type { InvoiceColumn, TemplateDocumentType } from '../types';

type Change = (next: (doc: InvoiceDoc) => InvoiceDoc, tag?: string) => void;

/** Wording that prints the data put into it; a heading of a column or a label does not. */
export const takesData = (path: string): boolean => path === 'content' || path === 'fallback' || path.startsWith('who.') || path.endsWith('.value');

const HEADING_SIZE = { 1: 28, 2: 20, 3: 16 } as const;

function textSize(block: Block, doc: InvoiceDoc): number {
  if (block.style?.fontSize) return block.style.fontSize;
  if (block.type === 'heading') return HEADING_SIZE[block.role === 'title' && doc.look ? lookTitleLevel(doc.look) : block.level];
  return block.type === 'details' ? 14 : 16;
}

const COLUMN_NAMES: Record<InvoiceColumn['key'], [en: string, ar: string]> = {
  index: ['Line number', 'رقم البند'], sku: ['Item code', 'رمز الصنف'], description: ['Description', 'الوصف'], quantity: ['Quantity', 'الكمية'],
  unit: ['Unit (ton, litre…)', 'الوحدة (طن، لتر…)'], unitPrice: ['Unit price', 'سعر الوحدة'], discount: ['Discount', 'الخصم'], amount: ['Amount', 'المبلغ'], custom: ['New column', 'عمود جديد'],
};

const COLOURS: Array<[value: string, en: string, ar: string]> = [['#16202b', 'Black', 'أسود'], ['#64748b', 'Grey', 'رمادي'], ['#b42318', 'Red', 'أحمر']];

type ToolProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean; gold?: boolean };

const Tool = React.forwardRef<HTMLButtonElement, ToolProps>(function Tool({ label, active, gold, children, className, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      // The cursor stays where it is in the text.
      onMouseDown={(event) => event.preventDefault()}
      className={cn(
        'inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-[13px] transition-transform duration-150 ease-out active:scale-[.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300 disabled:opacity-40 md:h-9 md:min-w-9',
        gold ? 'bg-amber-400 px-2.5 font-semibold text-slate-950 hover:bg-amber-300' : 'hover:bg-white/10',
        active && 'bg-white/20',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});

/** The stamp put by hand on the sheet. */
export function StampToolbar({ ar, onSize, onSettle, onPicture }: { ar: boolean; onSize: (by: number) => void; onSettle: () => void; onPicture: () => void }) {
  const tr = (en: string, arabic: string) => (ar ? arabic : en);
  return (
    <div role="toolbar" aria-label={tr('Options of the stamp', 'خيارات الختم')} className="flex items-center gap-0.5 whitespace-nowrap text-white">
      <Tool label={tr('Smaller', 'أصغر')} onClick={() => onSize(-10)}><Minus className="h-4 w-4" /></Tool>
      <Tool label={tr('Bigger', 'أكبر')} onClick={() => onSize(10)}><Plus className="h-4 w-4" /></Tool>
      <Tool label={tr('Change the picture', 'تغيير الصورة')} onClick={onPicture}><Upload className="h-4 w-4" /></Tool>
      <Gap />
      <Tool label={tr('Back to the signature', 'رجّعه عند التوقيع')} onClick={onSettle}><Undo2 className="h-4 w-4 rtl:-scale-x-100" />{tr('Back to the signature', 'رجّعه عند التوقيع')}</Tool>
    </div>
  );
}

const Gap = () => <span className="mx-1 h-5 w-px shrink-0 bg-white/20" aria-hidden="true" />;

export interface ToolbarProps {
  doc: InvoiceDoc;
  block: Block;
  /** The wording being written, if any. */
  path?: string;
  docType: TemplateDocumentType;
  /** The language on the sheet. */
  sheet: DocLanguage;
  ar: boolean;
  change: Change;
  onSelect: (id: string | null) => void;
  onToken: (token: string) => void;
  /** A box to fill in on each quotation; returns nothing, the data is put where the cursor is. */
  onNewField?: (name: string) => void;
  onUpload: (block: Block) => void;
  onPaper: () => void;
  onWrite: (id: string, path: string) => void;
}

/** Only what suits the piece that is picked. */
export function SheetToolbar({ doc, block, path, docType, sheet, ar, change, onSelect, onToken, onNewField, onUpload, onPaper, onWrite }: ToolbarProps) {
  const tr = (en: string, arabic: string) => (ar ? arabic : en);
  const [fieldName, setFieldName] = React.useState('');
  const [menu, setMenu] = React.useState(false);
  const { id, type } = block;
  const style = (patch: BlockStyle, tag: string) => change((d) => patchStyle(d, id, patch), `${tag}:${id}`);
  const patch = (next: object, tag?: string) => change((d) => patchBlock(d, id, next as Partial<Block>), tag && `${tag}:${id}`);

  const wording = type === 'text' || type === 'heading' || type === 'slot';
  const sized = wording || (type === 'details' && block.layout === 'rows');
  const aligned = wording || type === 'image' || type === 'qr';
  const size = textSize(block, doc);
  const bold = (block.style?.fontWeight ?? (type === 'heading' ? 700 : 400)) >= 600;
  const align = block.style?.align ?? (type === 'qr' ? 'center' : 'left');
  // Kept as left = where reading starts; an Arabic sheet mirrors it.
  const AlignIcon = align === 'center' ? AlignCenter : (align === 'left') === (sheet === 'ar') ? AlignRight : AlignLeft;
  const brand = doc.theme.primaryColor;
  const colour = block.style?.color ?? (type === 'heading' ? brand : doc.theme.textColor);

  const resize = (by: 1 | -1) => {
    if (type === 'spacer') patch({ height: Math.min(300, Math.max(10, (block as SpacerBlock).height + by * 10)) }, 'height');
    else if (type === 'image') patch({ height: Math.min(600, Math.max(20, ((block as ImageBlock).height ?? 56) + by * 10)) }, 'height');
    else style({ fontSize: Math.min(60, Math.max(8, size + by * (size >= 20 ? 2 : 1))) }, 'size');
  };

  const row = path ? /^(?:fields|who)\.(\d+)/.exec(path)?.[1] : undefined;
  const rows = type === 'details' ? (block as DetailsBlock).fields.length : type === 'signature' ? (block as SignatureBlock).who?.length ?? 0 : 0;
  const addLine = () => {
    change((d) => addRow(d, id));
    onWrite(id, type === 'signature' ? `who.${rows}` : (block as DetailsBlock).layout === 'rows' ? `fields.${rows}.label` : `fields.${rows}.value`);
  };
  const dropLine = () => {
    onSelect(id);
    change((d) => removeRow(d, id, row === undefined ? rows - 1 : Number(row)));
  };

  const columns = type === 'lineItems' ? (block as LineItemsBlock).columns ?? [] : [];
  const setColumns = (next: (columns: InvoiceColumn[]) => InvoiceColumn[]) => change((d) => {
    const now = d.body.flatMap(function all(b): Block[] { return b.type === 'container' ? b.children.flatMap(all) : [b]; }).find((b) => b.id === id) as LineItemsBlock | undefined;
    return now ? patchBlock(d, id, { columns: next(now.columns ?? []) } as Partial<Block>) : d;
  });
  // The column whose heading is being written.
  const column = path?.startsWith('columns.') ? columns.find((c) => c.id === path.slice('columns.'.length)) : undefined;
  const setColumn = (next: Partial<InvoiceColumn>) => setColumns((now) => now.map((c) => (c.id === column?.id ? { ...c, ...next } : c)));
  const columnWidth = column?.width ?? Math.max(10, 100 - columns.filter((c) => c.visible && c.id !== column?.id).reduce((sum, c) => sum + (c.width ?? 10), 0));
  const columnAlign = column?.align ?? (['description', 'sku', 'unit'].includes(column?.key ?? '') ? 'left' : 'right');
  const ColumnAlignIcon = columnAlign === 'center' ? AlignCenter : (columnAlign === 'left') === (sheet === 'ar') ? AlignRight : AlignLeft;
  const worded = (type === 'lineItems' ? (applyWords([block], doc.words, sheet)[0] as LineItemsBlock).columns : undefined) ?? [];
  const stay = (event: Event) => event.preventDefault();
  const groups = React.useMemo(() => {
    const known = sheetTokenGroups(docType, ar ? 'ar' : 'en');
    if (!isWrittenKind(docType)) return known;
    const boxes = [...new Set([...templateFields(doc), 'field.subject', 'field.recipient', 'field.reference', 'field.date', 'field.amount'])];
    return [...known, { group: ar ? 'خانات تُعبأ في كل مستند' : 'Boxes filled in on each document', tokens: boxes.map((token) => ({ token, label: tokenName(token, docType, ar ? 'ar' : 'en', doc.fieldLabels) })) }];
  }, [doc, docType, ar]);

  return (
    <div role="toolbar" aria-label={tr('Options of the selected piece', 'خيارات الجزء المحدد')} className="flex items-center gap-0.5 whitespace-nowrap text-white">
      {path && takesData(path) && (
        <DropdownMenu dir={ar ? 'rtl' : 'ltr'} open={menu} onOpenChange={setMenu}>
          <DropdownMenuTrigger asChild>
            <Tool gold label={tr('Insert data that fills itself in', 'أضف معلومة تتعبأ تلقائيًا')}><Plus className="h-4 w-4" />{tr('Insert data', 'أضف معلومة')}</Tool>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-[min(420px,60vh)] min-w-60 overflow-y-auto" onCloseAutoFocus={stay}>
            {groups.map((group, i) => (
              <React.Fragment key={group.group}>
                {i > 0 && <DropdownMenuSeparator />}
                <DropdownMenuLabel className="text-xs text-muted-foreground">{group.group}</DropdownMenuLabel>
                {group.tokens.map((t) => <DropdownMenuItem key={t.token} className="min-h-9" onSelect={() => onToken(t.token)}>{t.label}</DropdownMenuItem>)}
              </React.Fragment>
            ))}
            {onNewField && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs text-muted-foreground">{docType === 'quote' ? tr('A box filled in on each quotation', 'خانة تُكتب في كل عرض') : tr('A new box, filled in on each document', 'خانة جديدة تُعبأ في كل مستند')}</DropdownMenuLabel>
                <form
                  className="flex gap-1 p-1"
                  onKeyDown={(event) => event.stopPropagation()}
                  onSubmit={(event) => { event.preventDefault(); if (!fieldName.trim()) return; setMenu(false); onNewField(fieldName.trim()); setFieldName(''); }}
                >
                  <Input dir="auto" className="h-9" value={fieldName} maxLength={60} aria-label={tr('Name of the box', 'اسم الخانة')} placeholder={tr('e.g. Project name', 'مثال: اسم المشروع')} onChange={(event) => setFieldName(event.target.value)} />
                  <Button type="submit" size="sm" className="h-9" disabled={!fieldName.trim()}>{tr('Add', 'أضف')}</Button>
                </form>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {type === 'lineItems' && (
        <DropdownMenu dir={ar ? 'rtl' : 'ltr'}>
          <DropdownMenuTrigger asChild>
            <Tool gold label={tr('Columns', 'الأعمدة')}><Columns3 className="h-4 w-4" />{tr('Columns', 'الأعمدة')}</Tool>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-56" onCloseAutoFocus={stay}>
            <DropdownMenuLabel className="text-xs text-muted-foreground">{tr('What the table shows', 'وش يظهر في الجدول')}</DropdownMenuLabel>
            {columnKeys(docType).map((key) => {
              const on = columns.some((c) => c.key === key && c.visible);
              return (
                <DropdownMenuCheckboxItem key={key} className="min-h-9" checked={on} disabled={on && columns.filter((c) => c.visible).length === 1} onSelect={stay} onCheckedChange={() => setColumns((now) => toggleColumn(now, key))}>
                  {tr(...COLUMN_NAMES[key])}
                </DropdownMenuCheckboxItem>
              );
            })}
            {columns.filter((c) => c.key === 'custom').map((c) => (
              <DropdownMenuCheckboxItem key={c.id} className="min-h-9" checked={c.visible} disabled={c.visible && columns.filter((x) => x.visible).length === 1} onSelect={stay} onCheckedChange={() => setColumns((now) => now.filter((x) => x.id !== c.id))}>
                {localizeLabel(worded.find((x) => x.id === c.id)?.label ?? '', docStrings(sheet)) || tr('New column', 'عمود جديد')}
              </DropdownMenuCheckboxItem>
            ))}
            {docType === 'invoice' && columns.length < 12 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="min-h-9" onSelect={() => setColumns(addOwnColumn)}><Plus className="me-2 h-4 w-4" />{tr('New column', 'عمود جديد')}</DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {column && (
        <>
          <Tool label={tr('Narrower column', 'عمود أضيق')} disabled={columnWidth <= 5} onClick={() => setColumn({ width: Math.max(5, columnWidth - 3) })}><Minus className="h-4 w-4" /></Tool>
          <Tool label={tr('Wider column', 'عمود أعرض')} disabled={columnWidth >= 80} onClick={() => setColumn({ width: Math.min(80, columnWidth + 3) })}><Plus className="h-4 w-4" /></Tool>
          <Tool label={tr('Column alignment', 'محاذاة العمود')} onClick={() => setColumn({ align: columnAlign === 'left' ? 'center' : columnAlign === 'center' ? 'right' : 'left' })}><ColumnAlignIcon className="h-4 w-4" /></Tool>
        </>
      )}

      {type === 'totals' && ([['showSubtotal', tr('Subtotal', 'المجموع')], ['showTax', tr('Tax', 'الضريبة')]] as const).map(([key, label]) => {
        const on = (block as TotalsBlock)[key] !== false;
        return <Tool key={key} label={label} active={on} onClick={() => patch({ [key]: !on })}>{label}</Tool>;
      })}

      {(type === 'details' || (type === 'signature' && rows < 3)) && (
        <Tool label={type === 'signature' ? tr('Add a signature', 'أضف موقّعًا') : tr('Add a line', 'أضف سطرًا')} onClick={addLine}><Plus className="h-4 w-4" />{type === 'signature' ? tr('Signature', 'موقّع') : tr('Line', 'سطر')}</Tool>
      )}
      {((type === 'details' && rows > 1) || (type === 'signature' && rows > 1)) && (
        <Tool label={row === undefined ? tr('Remove the last one', 'احذف الأخير') : tr('Remove this one', 'احذف هذا السطر')} onClick={dropLine}><Minus className="h-4 w-4" />{type === 'signature' ? tr('Signature', 'موقّع') : tr('Line', 'سطر')}</Tool>
      )}
      {type === 'signature' && <Tool label={tr('Stamp and signature pictures', 'صورة الختم والتوقيع')} onClick={onPaper}><Stamp className="h-4 w-4" /></Tool>}
      {type === 'payment' && <Tool label={tr('Bank account', 'الحساب البنكي')} onClick={onPaper}><Landmark className="h-4 w-4" />{tr('Bank account', 'الحساب البنكي')}</Tool>}
      {type === 'image' && <Tool label={tr('Choose a picture', 'اختر صورة')} onClick={() => onUpload(block)}><Upload className="h-4 w-4" />{tr('Picture', 'صورة')}</Tool>}

      {(sized || type === 'spacer' || type === 'image') && (
        <>
          <Tool label={tr('Smaller', 'أصغر')} onClick={() => resize(-1)}>{sized ? <span className="text-xs">{tr('A−', 'أ−')}</span> : <Minus className="h-4 w-4" />}</Tool>
          <Tool label={tr('Bigger', 'أكبر')} onClick={() => resize(1)}>{sized ? <span className="text-base">{tr('A+', 'أ+')}</span> : <Plus className="h-4 w-4" />}</Tool>
        </>
      )}
      {wording && <Tool label={tr('Bold', 'عريض')} active={bold} onClick={() => style({ fontWeight: bold ? 400 : 700 }, 'bold')}><Bold className="h-4 w-4" /></Tool>}
      {aligned && <Tool label={tr('Alignment', 'المحاذاة')} onClick={() => style({ align: align === 'left' ? 'center' : align === 'center' ? 'right' : 'left' }, 'align')}><AlignIcon className="h-4 w-4" /></Tool>}
      {wording && (
        <DropdownMenu dir={ar ? 'rtl' : 'ltr'}>
          <DropdownMenuTrigger asChild>
            <Tool label={tr('Colour', 'اللون')}><span className="h-[18px] w-[18px] rounded-full border-2 border-white/80" style={{ background: colour }} /></Tool>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" onCloseAutoFocus={stay}>
            {([[brand, 'Our colour', 'لوننا'], ...COLOURS] as typeof COLOURS).map(([value, en, arabic]) => (
              <DropdownMenuItem key={en} className="min-h-9 justify-between gap-6" onSelect={() => style({ color: value }, 'colour')}>{tr(en, arabic)}<span className="h-5 w-5 rounded-md border" style={{ background: value }} /></DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <Gap />
      <Tool label={tr('Move up', 'لأعلى')} onClick={() => change((d) => nudge(d, id, -1))}><ArrowUp className="h-4 w-4" /></Tool>
      <Tool label={tr('Move down', 'لأسفل')} onClick={() => change((d) => nudge(d, id, 1))}><ArrowDown className="h-4 w-4" /></Tool>
      {type !== 'lineItems' && type !== 'totals' && type !== 'slot' && type !== 'qr' && type !== 'payment' && (
        <Tool label={tr('Copy', 'نسخ')} onClick={() => { const next = copyPiece(doc, id); change(() => next.doc); onSelect(next.id); }}><Copy className="h-4 w-4" /></Tool>
      )}
      <Tool label={tr('Delete', 'حذف')} onClick={() => { onSelect(null); change((d) => removeBlock(d, id)); }}><Trash2 className="h-4 w-4" /></Tool>
    </div>
  );
}
