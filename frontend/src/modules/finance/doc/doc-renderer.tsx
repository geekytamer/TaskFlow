'use client';

import { getCurrentLocale } from '@/lib/locale';
import { invoiceVat } from '@/lib/vat';
import * as React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { Company } from '@/modules/companies/types';
import type { Client, Invoice, InvoiceTemplate, InvoiceColumn } from '../types';
import { CurrencyAmount, formatCurrency } from '@/lib/currency';
import { publicInvoiceUrl } from '@/services/publicService';
import type {
  Block,
  BlockStyle,
  DetailsBlock,
  ImageBlock,
  InvoiceDoc,
  LineItemsBlock,
  PaymentBlock,
  QrBlock,
  SignatureBlock,
  RichNode,
  SlotBlock,
  TextBlock,
  TotalsBlock,
} from './types';
import { resolveToken, resolveTokens, type DocDataContext, type DocExtras } from './tokens';
import { RichNodeView } from './rich-text';
import { BODY_KEY, withWrittenBody } from '@/modules/documents/written-body';
import { applyLook, hasEdge } from './looks';
import { applyWords, hasWord } from './words';
import { docStrings, isRtlLocale, localizeLabel, type DocStrings } from './strings';
import { discountTotals } from '@/lib/discount';
import { countedLines, isOneLine, isPriceList, itemNumbers, optionalTotal } from './quote-lines';

const DEFAULT_COLUMNS: InvoiceColumn[] = [
  { id: 'description', key: 'description', label: 'Description', visible: true, width: 55, align: 'left' },
  { id: 'quantity', key: 'quantity', label: 'Qty', visible: true, width: 15, align: 'right' },
  { id: 'unitPrice', key: 'unitPrice', label: 'Unit', visible: true, width: 15, align: 'right' },
  { id: 'amount', key: 'amount', label: 'Amount', visible: true, width: 15, align: 'right' },
];

/**
 * Draws the sheet to be written on (template-editor.tsx) instead of printed:
 * the same pieces at the same places, with every wording handed to the editor.
 * `live` is false for the hidden copy that only measures heights.
 */
export interface SheetEditor {
  text: (block: Block, path: string, value: string, live: boolean) => React.ReactNode;
  /** Around every part, so it can be picked. */
  part: (block: Block, node: React.ReactNode, live: boolean) => React.ReactNode;
  /** This wording is being written now: it keeps its place on the sheet even while empty. */
  writing: (block: Block, path: string) => boolean;
  /** Around every piece of the page, so it can be dragged. */
  piece: (block: Block, node: React.ReactNode) => React.ReactNode;
  /** In place of a part that has nothing to print yet. */
  empty: (block: Block) => React.ReactNode;
}

interface DocRendererProps {
  doc: InvoiceDoc;
  invoice: Invoice;
  client?: Client | null;
  company?: Company | null;
  template?: InvoiceTemplate;
  /** Fill-in values for `{{field.*}}` variables (documents). */
  fields?: Record<string, string>;
  /** Where the QR code points. Defaults to the public invoice page; an empty string hides the code. */
  publicUrl?: string;
  /** Designer-only: make top-level blocks selectable and drag-reorderable on the canvas. */
  editable?: boolean;
  selectedId?: string | null;
  onSelectBlock?: (id: string) => void;
  onReorderBlock?: (draggedId: string, targetId: string, place: 'before' | 'after') => void;
  /** The language this one document prints in (a quotation's own); overrides the design's. */
  direction?: 'rtl' | 'ltr';
  /** Template editor only: write on the sheet. */
  editor?: SheetEditor;
  /** Designer-only: show the labels exactly as typed, so editing them is not confusing. */
  rawLabels?: boolean;
  /** Record data beyond the invoice shape (quote data), by token name. */
  extras?: DocExtras;
  /** Text written for this document, by slot. */
  content?: Record<string, RichNode | string>;
}

/**
 * Standard labels typed into a design ("Bill To", "Due date", "QUOTATION") read
 * in the document's language, with quote wording on a quotation. Text a person
 * wrote themselves, and every {{token}}, is left alone.
 */
export function localizeDocLabels(blocks: Block[], s: DocStrings, quote: boolean): Block[] {
  const L = (text: string) => localizeLabel(text, s, { quote });
  return blocks.map((block): Block => {
    switch (block.type) {
      case 'container':
        return { ...block, children: localizeDocLabels(block.children, s, quote) };
      case 'heading':
      case 'text':
        return { ...block, content: L(block.content) };
      case 'details':
        return { ...block, title: block.title ? L(block.title) : block.title, fields: block.fields.map((f) => ({ ...f, label: f.label ? L(f.label) : f.label })) };
      case 'lineItems':
        return block.columns ? { ...block, columns: block.columns.map((c) => ({ ...c, label: L(c.label) })) } : block;
      case 'payment':
        return block.title ? { ...block, title: L(block.title) } : block;
      default:
        return block;
    }
  });
}

function px(n?: number) { return n === undefined ? undefined : `${n}px`; }

const useIsomorphicLayoutEffect = typeof window === 'undefined'
  ? React.useEffect
  : React.useLayoutEffect;

/** Mirror physical left/right alignment for RTL documents; center/undefined unchanged. */
function swapAlign(align?: 'left' | 'center' | 'right', isRtl?: boolean): 'left' | 'center' | 'right' | undefined {
  if (!isRtl || !align || align === 'center') return align;
  return align === 'left' ? 'right' : 'left';
}

function styleToCss(style?: BlockStyle, isRtl?: boolean): React.CSSProperties {
  if (!style) return {};
  const css: React.CSSProperties = {};
  if (style.margin) {
    // Longhand (not the `margin` shorthand) so a full-bleed override can replace
    // just the horizontal margins without clobbering top/bottom.
    css.marginTop = `${style.margin.top ?? 0}px`;
    css.marginRight = `${style.margin.right ?? 0}px`;
    css.marginBottom = `${style.margin.bottom ?? 0}px`;
    css.marginLeft = `${style.margin.left ?? 0}px`;
  }
  if (style.padding) css.padding = `${style.padding.top ?? 0}px ${style.padding.right ?? 0}px ${style.padding.bottom ?? 0}px ${style.padding.left ?? 0}px`;
  if (style.background) css.background = style.background;
  if (style.backgroundImage) {
    css.backgroundImage = `url("${style.backgroundImage}")`;
    css.backgroundSize = style.backgroundSize ?? 'cover';
    css.backgroundPosition = 'center';
    css.backgroundRepeat = 'no-repeat';
  }
  if (style.borderRadius !== undefined) css.borderRadius = px(style.borderRadius);
  if (style.border?.width) {
    const b = `${style.border.width}px ${style.border.style ?? 'solid'} ${style.border.color ?? '#e5e7eb'}`;
    const sides = style.border.sides;
    if (!sides) css.border = b;
    else {
      if (sides.includes('top')) css.borderTop = b;
      if (sides.includes('right')) css.borderRight = b;
      if (sides.includes('bottom')) css.borderBottom = b;
      if (sides.includes('left')) css.borderLeft = b;
    }
  }
  if (style.align) css.textAlign = swapAlign(style.align, isRtl);
  if (style.width) css.width = style.width;
  if (style.color) css.color = style.color;
  if (style.fontFamily) css.fontFamily = style.fontFamily;
  if (style.fontSize) css.fontSize = px(style.fontSize);
  if (style.fontWeight) css.fontWeight = style.fontWeight;
  if (style.lineHeight) css.lineHeight = String(style.lineHeight);
  if (style.italic) css.fontStyle = 'italic';
  if (style.uppercase) css.textTransform = 'uppercase';
  return css;
}

function isVisible(block: Block, ctx: DocDataContext, template?: InvoiceTemplate): boolean {
  switch (block.visibleWhen) {
    case 'hasNotes': return Boolean(ctx.invoice.notes);
    case 'hasBankAccounts': return (template?.bankAccounts ?? []).length > 0;
    case 'hasLogo': return Boolean(template?.logoUrl);
    case 'hasStamp': return Boolean(template?.stampUrl);
    case 'hasSignature': return Boolean(template?.signatureUrl);
    case 'hasDiscount': return countedLines(ctx.invoice.lineItems).some((l) => Number(l.discount) > 0 || l.lineType === 'discount');
    case 'hasOptionalLines': return !isPriceList(ctx.invoice.lineItems) && ctx.invoice.lineItems.some((l) => l.optional && l.lineType !== 'section');
    case 'oneLine': return isOneLine(ctx.invoice.lineItems);
    case 'manyLines': return !isOneLine(ctx.invoice.lineItems);
    case 'noStamp': return !template?.stampUrl;
    // A letterhead already carries the company's name and logo.
    case 'noLetterhead': return !template?.letterheadImageUrl && !template?.headerImageUrl;
    case 'lang:ar': return (ctx.locale ?? getCurrentLocale()).toLowerCase().startsWith('ar');
    case 'lang:en': return !(ctx.locale ?? getCurrentLocale()).toLowerCase().startsWith('ar');
    default: return true;
  }
}

export interface PreviewBlockMeasurement {
  height: number;
  rowHeights?: number[];
}

export interface PreviewContentEntry {
  block: Block;
  lineItemStart?: number;
  lineItemEnd?: number;
}

export function paginatePreviewContent(
  blocks: Block[],
  measurements: PreviewBlockMeasurement[],
  pageContentHeight: number,
): PreviewContentEntry[][] {
  const pages: PreviewContentEntry[][] = [[]];
  let currentHeight = 0;

  blocks.forEach((block, index) => {
    if (block.type === 'pageBreak') {
      pages.push([]);
      currentHeight = 0;
      return;
    }

    const measurement = measurements[index] ?? { height: 0 };
    const rowHeights = block.type === 'lineItems' ? measurement.rowHeights : undefined;

    if (rowHeights?.length) {
      const rowTotal = rowHeights.reduce((sum, height) => sum + height, 0);
      const tableOverhead = Math.max(0, measurement.height - rowTotal);
      let rowStart = 0;

      while (rowStart < rowHeights.length) {
        let availableHeight = pageContentHeight - currentHeight;
        const currentPage = pages[pages.length - 1];
        if (currentPage.length > 0 && tableOverhead + rowHeights[rowStart] > availableHeight) {
          pages.push([]);
          currentHeight = 0;
          availableHeight = pageContentHeight;
        }

        let rowEnd = rowStart;
        let segmentHeight = tableOverhead;
        while (
          rowEnd < rowHeights.length
          && (segmentHeight + rowHeights[rowEnd] <= availableHeight || rowEnd === rowStart)
        ) {
          segmentHeight += rowHeights[rowEnd];
          rowEnd += 1;
        }

        pages[pages.length - 1].push({
          block,
          lineItemStart: rowStart,
          lineItemEnd: rowEnd,
        });
        currentHeight += segmentHeight;
        rowStart = rowEnd;

        if (rowStart < rowHeights.length) {
          pages.push([]);
          currentHeight = 0;
        }
      }
      return;
    }

    const currentPage = pages[pages.length - 1];
    if (currentPage.length > 0 && currentHeight + measurement.height > pageContentHeight) {
      pages.push([]);
      currentHeight = 0;
    }

    pages[pages.length - 1].push({ block });
    currentHeight += measurement.height;
  });

  return pages;
}

/**
 * The pages to draw after measuring again. The old ones are kept only when they
 * hold the very same blocks: an edited block keeps its id and its place, so
 * comparing ids alone would leave its old words on the sheet.
 */
export function keepOrReplacePages(
  current: PreviewContentEntry[][],
  next: PreviewContentEntry[][],
): PreviewContentEntry[][] {
  const same = current.length === next.length && current.every((page, p) => (
    page.length === next[p].length && page.every((entry, i) => {
      const other = next[p][i];
      return entry.block === other.block
        && entry.lineItemStart === other.lineItemStart
        && entry.lineItemEnd === other.lineItemEnd;
    })
  ));
  return same ? current : next;
}

/**
 * The scale (0.8–1) that keeps a document on one page. Only a document that
 * overflows by at most a quarter is shrunk; anything longer keeps its size and
 * flows onto more pages as before.
 */
export function fitToOnePage(blockHeights: number[], pageContentHeight: number, minScale = 0.8): number {
  const total = blockHeights.reduce((sum, h) => sum + h, 0);
  if (!(pageContentHeight > 0) || total <= pageContentHeight) return 1;
  // A hair under exact, so rounding in the browser never pushes the last line over.
  const scale = (pageContentHeight / total) * 0.99;
  return scale >= minScale ? Number(scale.toFixed(3)) : 1;
}

export function paginatePreviewBlocks(
  blocks: Block[],
  blockHeights: number[],
  pageContentHeight: number,
): Block[][] {
  return paginatePreviewContent(
    blocks,
    blockHeights.map((height) => ({ height })),
    pageContentHeight,
  ).map((page) => page.map((entry) => entry.block));
}

export function DocRenderer({
  doc: designDoc,
  invoice,
  client,
  company,
  template,
  publicUrl,
  fields,
  editable,
  selectedId,
  onSelectBlock,
  onReorderBlock,
  direction,
  rawLabels,
  extras,
  content,
  editor,
}: DocRendererProps) {
  // A document written like in Word prints its own wording in place of the template's.
  const writtenBody = fields?.[BODY_KEY];
  const doc = React.useMemo(() => {
    const plain = withWrittenBody(designDoc, writtenBody);
    const written = plain.look ? { ...plain, body: applyLook(plain) } : plain;
    const directed = direction ? { ...written, direction } : written;
    if (rawLabels) return directed;
    const locale = directed.direction === 'rtl' ? 'ar' : directed.direction === 'ltr' ? 'en' : undefined;
    const body = localizeDocLabels(directed.body, docStrings(locale), template?.docType === 'quote');
    return { ...directed, body: applyWords(body, directed.words, isRtlLocale(locale) ? 'ar' : 'en') };
  }, [designDoc, writtenBody, direction, rawLabels, template?.docType]);
  // Only standard-rated lines carry VAT (the same rule the server totals and posts with).
  const vat = invoiceVat(countedLines(invoice.lineItems), invoice.taxRate || 0);
  const subtotal = vat.net;
  const taxAmount = vat.tax;
  // Always derive the total from subtotal + tax so the document adds up. The
  // stored invoice.total is tax-inclusive and agrees with this; falling back to
  // it here would let a stale/net total contradict the lines above it.
  const total = Number((subtotal + taxAmount).toFixed(2));
  const docCurrency = invoice.currency || (doc.page as { currency?: string }).currency || 'USD';
  const money = (value: number) => <CurrencyAmount value={value} currencyCode={docCurrency} />;

  const ctx: DocDataContext = {
    invoice,
    client,
    company,
    subtotal,
    taxAmount,
    total,
    formatMoney: (v) => String(v),
    formatMoneyText: (v) => formatCurrency(v, docCurrency),
    publicUrl: publicUrl ?? publicInvoiceUrl(invoice.id),
    fields,
    extras,
    content,
    locale: doc.direction === 'rtl' ? 'ar' : doc.direction === 'ltr' ? 'en' : undefined,
  };
  const theme = doc.theme;
  // A document written in one language reads in it whatever the interface language is.
  const docLocale = doc.direction === 'rtl' ? 'ar' : doc.direction === 'ltr' ? 'en' : undefined;
  const isRtl = isRtlLocale(docLocale);
  const s = docStrings(docLocale);
  const portrait = doc.page.orientation === 'portrait';
  const pageWidth = doc.page.size === 'A4' ? (portrait ? 210 : 297) : (portrait ? 216 : 279);
  const pageHeight = doc.page.size === 'A4' ? (portrait ? 297 : 210) : (portrait ? 279 : 216);
  const pagePadding = `${doc.page.margin.top ?? 10}mm ${doc.page.margin.right ?? 10}mm ${doc.page.margin.bottom ?? 10}mm ${doc.page.margin.left ?? 10}mm`;

  const marginR = doc.page.margin.right ?? 10;
  const marginL = doc.page.margin.left ?? 10;

  // The root background is only for the single-sheet screen preview. Printing
  // uses a fixed image layer below so Chromium repeats it on every PDF page.
  const letterhead = template?.letterheadImageUrl;
  // What is drawn behind the text reaches the paper's edge, so the page has no margin of its own in print.
  const behind = Boolean(letterhead) || hasEdge(doc.look);
  const written = (block: Block, path: string) => hasWord(doc, isRtl ? 'ar' : 'en', block.id, path);
  const letterheadStyle: React.CSSProperties = letterhead
    ? {
        backgroundImage: `url("${letterhead}")`,
        backgroundRepeat: 'no-repeat',
        backgroundSize: '100% 100%',
        backgroundPosition: 'top center',
      }
    : {};

  const renderBlock = (
    block: Block,
    lineItemStart?: number,
    lineItemEnd?: number,
    live = false,
  ): React.ReactNode => {
    if (!isVisible(block, ctx, template)) return null;
    const node = drawBlock(block, lineItemStart, lineItemEnd, live);
    if (!editor) return node;
    return <React.Fragment key={block.id}>{editor.part(block, node ?? editor.empty(block), live)}</React.Fragment>;
  };

  const drawBlock = (
    block: Block,
    lineItemStart: number | undefined,
    lineItemEnd: number | undefined,
    live: boolean,
  ): React.ReactNode => {
    const words = (path: string, value: string): React.ReactNode => (editor ? editor.text(block, path, value, live) : resolveTokens(value, ctx));
    let base = styleToCss(block.style, isRtl);
    if (block.style?.fullBleed) {
      // Pull the block out past the page margins so it spans the full sheet width.
      base = {
        ...base,
        marginLeft: `-${marginL}mm`,
        marginRight: `-${marginR}mm`,
        width: `calc(100% + ${marginL + marginR}mm)`,
        maxWidth: 'none',
      };
    }

    switch (block.type) {
      case 'container': {
        const layoutCss: React.CSSProperties =
          block.layout === 'row'
            ? { display: 'flex', gap: px(block.gap ?? 16), alignItems: 'flex-start' }
            : block.layout === 'grid'
              ? { display: 'grid', gridTemplateColumns: `repeat(${block.columns ?? 2}, minmax(0,1fr))`, gap: px(block.gap ?? 16) }
              : { display: 'block' };
        return (
          <div key={block.id} style={{ ...layoutCss, ...base }}>
            {block.children.map((child) => (
              block.layout === 'row'
                ? <div key={child.id} style={{ flex: 1, minWidth: 0 }}>{renderBlock(child, undefined, undefined, live)}</div>
                : <React.Fragment key={child.id}>{renderBlock(child, undefined, undefined, live)}</React.Fragment>
            ))}
          </div>
        );
      }
      case 'text': {
        const t = block as TextBlock;
        return <div key={block.id} style={{ whiteSpace: 'pre-line', ...base }}>{words('content', t.content)}</div>;
      }
      case 'richText':
        return (
          <div key={block.id} style={base}>
            <RichNodeView node={block.node} resolve={(token) => resolveToken(token, ctx)} primaryColor={theme.primaryColor} />
          </div>
        );
      case 'heading': {
        const sizes = { 1: 28, 2: 20, 3: 16 } as const;
        return (
          <div key={block.id} style={{ fontSize: px(sizes[block.level] ?? 20), fontWeight: 700, color: theme.primaryColor, ...base }}>
            {words('content', block.content)}
          </div>
        );
      }
      case 'image': {
        const img = block as ImageBlock;
        const src = img.binding === 'logo' ? template?.logoUrl
          : img.binding === 'stamp' ? template?.stampUrl
          : img.binding === 'signature' ? template?.signatureUrl
          : img.binding === 'header' ? template?.headerImageUrl
          : img.binding === 'footer' ? template?.footerImageUrl
          : img.src;
        if (!src) return null;
        return (
          <div key={block.id} style={{ textAlign: swapAlign(block.style?.align, isRtl) ?? (isRtl ? 'right' : 'left'), ...base }}>
            <img src={src} alt="" style={{ height: px(img.height ?? 56), width: img.fit === 'cover' ? '100%' : undefined, objectFit: img.fit ?? 'contain', display: 'inline-block', maxWidth: '100%' }} />
          </div>
        );
      }
      case 'divider':
        return <hr key={block.id} style={{ border: 0, borderTop: '1px solid #e5e7eb', ...base }} />;
      case 'spacer':
        return <div key={block.id} style={{ height: px(block.height), ...base }} />;
      case 'shape':
        return <div key={block.id} style={{ height: px(block.height ?? 8), background: block.style?.background ?? theme.primaryColor, ...base }} />;
      case 'pageBreak':
        return <div key={block.id} className="doc-page-break" />;
      case 'lineItems':
        return (
          <LineItemsView
            key={block.id}
            block={block as LineItemsBlock}
            ctx={ctx}
            theme={theme}
            money={money}
            template={template}
            style={base}
            s={s}
            lineItems={
              lineItemStart === undefined
                ? undefined
                : invoice.lineItems.slice(lineItemStart, lineItemEnd)
            }
            rowOffset={lineItemStart ?? 0}
            labelOf={(c) => {
              const label = written(block, `columns.${c.id}`) ? c.label : localizeLabel(c.label, s);
              return editor && block.columns?.length ? editor.text(block, `columns.${c.id}`, label, live) : label;
            }}
          />
        );
      case 'slot': {
        const slot = block as SlotBlock;
        const own = ctx.content?.[slot.slot];
        const slotWords = (path: 'title' | 'fallback', value: string) => {
          const text = written(block, path) ? value : localizeLabel(value, s);
          return editor ? editor.text(block, path, text, live) : text;
        };
        const body = own ?? slot.fallback ?? (editor ? '' : undefined);
        if (!editor && (!body || (typeof body === 'string' && !body.trim()))) return null;
        if (body === undefined) return null;
        return (
          <div key={block.id} style={base}>
            {(slot.title || editor?.writing(block, 'title')) && <div style={{ fontWeight: 600, color: theme.primaryColor, marginBottom: 6 }}>{slotWords('title', slot.title ?? '')}</div>}
            {typeof body === 'string'
              ? <div style={{ whiteSpace: 'pre-wrap' }}>{editor ? slotWords('fallback', body) : resolveTokens(own === undefined && !written(block, 'fallback') ? localizeLabel(body, s) : body, ctx)}</div>
              : <RichNodeView node={body} resolve={(token) => resolveToken(token, ctx)} primaryColor={theme.primaryColor} />}
          </div>
        );
      }
      case 'totals':
        return <TotalsView key={block.id} block={block as TotalsBlock} ctx={ctx} theme={theme} money={money} style={base} s={s} words={editor ? words : undefined} />;
      case 'details':
        return <DetailsView key={block.id} block={block as DetailsBlock} ctx={ctx} theme={theme} style={base} words={editor ? words : undefined} writing={editor ? (path) => editor.writing(block, path) : undefined} />;
      case 'payment':
        // A quotation is an offer, not a demand for money: no payment details
        // until it is accepted (the generated quote layouts leave it out too).
        if (template?.docType === 'quote' && !editable) return null;
        return <PaymentView key={block.id} block={block as PaymentBlock} theme={theme} template={template} style={base} s={s} words={editor ? words : undefined} />;
      case 'signature':
        if ((block as SignatureBlock).who?.length) return <SignersView key={block.id} block={block as SignatureBlock} template={template} style={base} words={words} />;
        return template?.stampUrl || template?.signatureUrl ? (
          <div key={block.id} style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'flex-end', gap: 48, ...base }}>
            {template?.stampUrl && <img src={template.stampUrl} alt="" style={{ height: 96, width: 96, objectFit: 'contain' }} />}
            {template?.signatureUrl && (
              <div style={{ textAlign: 'center' }}>
                <img src={template.signatureUrl} alt="" style={{ height: 64, objectFit: 'contain', margin: '0 auto' }} />
                <div style={{ marginTop: 4, borderTop: '1px solid #cbd5e1', paddingTop: 4, fontSize: 12, color: '#64748b' }}>
                  {template?.signatureLabel || s.signature}
                </div>
              </div>
            )}
          </div>
        ) : null;
      case 'qr': {
        const q = block as QrBlock;
        // A record with no public page (a supplier's bill) prints no code.
        if (!ctx.publicUrl) return null;
        const qrAlign = swapAlign(block.style?.align, isRtl);
        return (
          <div key={block.id} style={{ display: 'flex', justifyContent: qrAlign === 'right' ? 'flex-end' : qrAlign === 'left' ? 'flex-start' : 'center', ...base }}>
            <div style={{ textAlign: 'center' }}>
              <QRCodeSVG value={ctx.publicUrl} size={92} level="M" />
              <div style={{ marginTop: 4, fontSize: 10, color: '#94a3b8' }}>{editor ? words('caption', q.caption ?? s.scan) : q.caption ?? s.scan}</div>
            </div>
          </div>
        );
      }
      default:
        return null;
    }
  };

  const renderTopLevelBlock = (
    block: Block,
    isEditable: boolean,
    lineItemStart?: number,
    lineItemEnd?: number,
  ) => {
    const node = renderBlock(block, lineItemStart, lineItemEnd, true);
    if (editor) return editor.piece(block, node);
    if (!isEditable) return node;

    // Designer canvas: wrap each top-level block so it can be selected and
    // dragged to reorder. The drop point (before/after) follows the cursor.
    return (
      <div
        key={block.id}
        data-doc-block={block.id}
        draggable
        onClick={(e) => {
          e.stopPropagation();
          onSelectBlock?.(block.id);
        }}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', block.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const draggedId = e.dataTransfer.getData('text/plain');
          if (!draggedId || draggedId === block.id) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const place = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
          onReorderBlock?.(draggedId, block.id, place);
        }}
        style={{
          outline: selectedId === block.id ? '2px solid #6366f1' : '1px dashed transparent',
          outlineOffset: 2,
          cursor: 'grab',
          borderRadius: 4,
        }}
      >
        {node}
      </div>
    );
  };

  const renderWatermark = () => template?.watermarkEnabled && template?.watermarkText ? (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
      <span
        className="select-none text-8xl font-extrabold uppercase"
        style={{
          color: theme.primaryColor,
          opacity: template.watermarkOpacity ?? 0.12,
          transform: 'rotate(-30deg)',
        }}
      >
        {template.watermarkText}
      </span>
    </div>
  ) : null;

  /** The look's drawing at the page's edge, kept clear of a letterhead's own printing. */
  const renderEdge = (fixed: boolean) => {
    if (!hasEdge(doc.look)) return null;
    const position = fixed ? 'fixed' as const : 'absolute' as const;
    if (doc.look === 'side') return <div aria-hidden="true" data-doc-edge="side" style={{ position, top: 0, bottom: 0, [isRtl ? 'right' : 'left']: 0, width: '6mm', background: theme.primaryColor, zIndex: 0 }} />;
    const at = (side: 'top' | 'right' | 'bottom' | 'left') => `${Math.max(5, (doc.page.margin[side] ?? 10) - 6)}mm`;
    return (
      <div aria-hidden="true" data-doc-edge="frame" style={{ position, top: at('top'), right: at('right'), bottom: at('bottom'), left: at('left'), border: `1.5px solid ${theme.primaryColor}`, padding: 4, zIndex: 0, pointerEvents: 'none' }}>
        <div style={{ height: '100%', border: `1px solid ${theme.primaryColor}`, opacity: 0.45 }} />
      </div>
    );
  };

  const sheetEditing = Boolean(editor);
  const measurementRef = React.useRef<HTMLDivElement>(null);
  const [previewPages, setPreviewPages] = React.useState<PreviewContentEntry[][]>(
    () => paginatePreviewContent(doc.body, [], Number.POSITIVE_INFINITY),
  );
  // A document that runs a little past one page (a few lines of notes, the QR
  // code) is drawn slightly smaller so it stays on one sheet, on screen and in
  // print, instead of leaving a near-empty second page.
  const [fitScale, setFitScale] = React.useState(1);

  useIsomorphicLayoutEffect(() => {
    const measurement = measurementRef.current;
    if (!measurement) return;

    let animationFrame = 0;
    const updatePagination = () => {
      const probe = measurement.querySelector<HTMLElement>('[data-doc-page-height-probe]');
      const measuredBlocks = measurement.querySelectorAll<HTMLElement>('[data-doc-measure-block]');
      if (!probe || measuredBlocks.length !== doc.body.length) return;

      const computed = window.getComputedStyle(measurement);
      // Boxes are measured as zoomed (a sheet shrunk to a phone), margins are not.
      const zoom = (measurement as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
      const contentHeight = probe.getBoundingClientRect().height
        - (Number.parseFloat(computed.paddingTop) + Number.parseFloat(computed.paddingBottom)) * zoom;
      const blockMeasurements = Array.from(measuredBlocks, (element) => ({
        height: element.getBoundingClientRect().height,
        rowHeights: Array.from(
          element.querySelectorAll<HTMLElement>('.doc-line-items tbody tr'),
          (row) => row.getBoundingClientRect().height,
        ),
      }));
      const scale = editable || editor ? 1 : fitToOnePage(blockMeasurements.map((m) => m.height), contentHeight);
      const scaled = scale === 1 ? blockMeasurements : blockMeasurements.map((m) => ({
        height: m.height * scale,
        rowHeights: m.rowHeights.map((h) => h * scale),
      }));
      setFitScale((current) => (Math.abs(current - scale) < 0.001 ? current : scale));
      const nextPages = paginatePreviewContent(doc.body, scaled, contentHeight);
      setPreviewPages((currentPages) => keepOrReplacePages(currentPages, nextPages));
    };
    const schedulePagination = () => {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(updatePagination);
    };

    updatePagination();
    const observer = new ResizeObserver(schedulePagination);
    observer.observe(measurement);
    measurement.querySelectorAll('img').forEach((image) => image.addEventListener('load', schedulePagination));

    return () => {
      window.cancelAnimationFrame(animationFrame);
      observer.disconnect();
      measurement.querySelectorAll('img').forEach((image) => image.removeEventListener('load', schedulePagination));
    };
  }, [client, company, doc.body, editable, sheetEditing, invoice, pageHeight, pagePadding, pageWidth, template]);
  const fitStyle: React.CSSProperties | undefined = fitScale < 1 ? { zoom: fitScale } : undefined;

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="doc-render mx-auto w-full text-slate-950"
      style={{
        fontFamily: theme.fontFamily,
        color: theme.textColor,
      }}
    >
      <style>{`
        .doc-letterhead-background { display: none; }
        .doc-render-content { position: relative; z-index: 1; }
        .doc-screen-pages { display: grid; gap: 16px; }
        .doc-print-flow { display: none; }
        @media print {
          @page { size: ${doc.page.size} ${doc.page.orientation}; margin: ${behind ? '0' : pagePadding}; }
          html, body { background: #fff !important; }
          [data-invoice-rendered=true],
          [data-delivery-rendered=true] { background: #fff !important; }
          .doc-screen-pages { display: none !important; }
          .doc-print-flow { display: block !important; width: 100% !important; max-width: none !important; min-height: auto !important; padding: 0 !important; background: #fff !important; }
          .doc-letterhead-background {
            display: block;
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            object-fit: fill;
            z-index: 0;
          }
          .doc-render-content {
            padding: ${behind ? pagePadding : '0'};
            box-sizing: border-box;
            box-decoration-break: clone;
            -webkit-box-decoration-break: clone;
          }
          .doc-page-break { break-before: page; page-break-before: always; }
          .doc-line-items tr { break-inside: avoid; page-break-inside: avoid; }
          .doc-line-items thead { display: table-header-group; }
        }
      `}</style>
      <div className="doc-screen-pages">
        {previewPages.map((entries, pageIndex) => (
          <div
            key={`preview-page-${pageIndex}`}
            data-doc-preview-page={pageIndex + 1}
            className="invoice-print-area relative mx-auto w-full bg-white"
            style={{
              padding: pagePadding,
              width: `${pageWidth}mm`,
              minHeight: `${pageHeight}mm`,
              maxWidth: '100%',
              ...letterheadStyle,
            }}
          >
            {renderEdge(false)}
            {renderWatermark()}
            <div className="doc-render-content">
              <div data-doc-fit={fitScale < 1 ? fitScale.toFixed(3) : undefined} style={fitStyle}>
              {entries.map((entry, entryIndex) => (
                <React.Fragment
                  key={`${entry.block.id}-${entry.lineItemStart ?? 'full'}-${entryIndex}`}
                >
                  {renderTopLevelBlock(
                    entry.block,
                    Boolean(editable),
                    entry.lineItemStart,
                    entry.lineItemEnd,
                  )}
                </React.Fragment>
              ))}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div
        ref={measurementRef}
        aria-hidden="true"
        style={{
          boxSizing: 'border-box',
          position: 'fixed',
          left: 0,
          top: 0,
          zIndex: -1,
          visibility: 'hidden',
          pointerEvents: 'none',
          padding: pagePadding,
          width: `${pageWidth}mm`,
          maxWidth: 'none',
        }}
      >
        <div
          data-doc-page-height-probe
          style={{ position: 'absolute', width: 0, height: `${pageHeight}mm` }}
        />
        {doc.body.map((block, index) => (
          <div
            key={`measure-${block.id}-${index}`}
            data-doc-measure-block={index}
            style={{ display: 'flow-root' }}
          >
            {renderBlock(block)}
          </div>
        ))}
      </div>
      {!editor && <div className="invoice-print-area doc-print-flow relative">
        {letterhead ? (
          <img
            data-letterhead-background="true"
            className="doc-letterhead-background"
            src={letterhead}
            alt=""
            aria-hidden="true"
          />
        ) : null}
        {renderEdge(true)}
        {renderWatermark()}
        <div className="doc-render-content">
          <div style={fitStyle}>
            {doc.body.map((block) => renderTopLevelBlock(block, false))}
          </div>
        </div>
      </div>}
    </div>
  );
}

// ── Sub-views ──────────────────────────────────────────────────────────────

const alignClass: Record<string, React.CSSProperties['textAlign']> = { left: 'left', center: 'center', right: 'right' };

function LineItemsView({ block, ctx, theme, money, template, style, lineItems, rowOffset = 0, s, labelOf }: {
  block: LineItemsBlock; ctx: DocDataContext; theme: InvoiceDoc['theme'];
  money: (v: number) => React.ReactNode; template?: InvoiceTemplate; style: React.CSSProperties; s?: DocStrings;
  lineItems?: Invoice['lineItems']; rowOffset?: number; labelOf: (column: InvoiceColumn) => React.ReactNode;
}) {
  const rows = lineItems ?? ctx.invoice.lineItems;
  const priceList = isPriceList(ctx.invoice.lineItems);
  const allOnes = ctx.invoice.lineItems.every((l) => l.lineType === 'section' || Number(l.quantity) === 1);
  const columns = (block.columns?.length ? block.columns : (template?.columns?.length ? template!.columns : DEFAULT_COLUMNS)).filter((c) => c.visible)
    // A price list adds nothing up: no amounts, and no quantity column when every price is for one.
    .filter((c) => !priceList || (c.key !== 'amount' && c.key !== 'discount' && (c.key !== 'quantity' || !allOnes)));
  const unitShown = columns.some((c) => c.key === 'unit');
  const numbers = itemNumbers(ctx.invoice.lineItems);
  const cell = (col: InvoiceColumn, line: typeof ctx.invoice.lineItems[number], rowIndex: number) => {
    switch (col.key) {
      case 'index': return numbers[rowOffset + rowIndex] ?? '';
      case 'unit': return line.unit ?? '';
      case 'discount': return Number(line.discount) > 0 ? (line.discountType === 'amount' ? money(line.discount!) : `${Number(line.discount!.toFixed(2))}%`) : '';
      case 'sku': return line.sku ?? '';
      case 'description': {
        // A line that does not carry the standard VAT says so on the document.
        const note = line.vatTreatment === 'zero' ? s?.vatZero : line.vatTreatment === 'exempt' ? s?.vatExempt : line.vatTreatment === 'out_of_scope' ? s?.vatOutOfScope : undefined;
        // A line picked from an item prints its name in the document's language.
        const arabic = (ctx.locale ?? getCurrentLocale()).toLowerCase().startsWith('ar');
        const text = (arabic ? line.descriptionAr : line.descriptionEn) || line.description;
        const body = note ? <>{text} <span style={{ color: '#64748b', fontSize: 12 }}>({note})</span></> : text;
        const optionalTag = line.optional && !priceList ? <span style={{ marginInlineStart: 6, fontSize: 11, color: '#64748b' }}>({s?.optional ?? 'Optional'})</span> : null;
        return <>{body}{optionalTag}{line.details && <div style={{ color: '#64748b', fontSize: 12, whiteSpace: 'pre-wrap', marginTop: 2 }}>{line.details}</div>}</>;
      }
      case 'quantity': return block.trade ? Number(line.quantity || 0).toLocaleString('en-US', { maximumFractionDigits: 4 }) : line.quantity;
      case 'unitPrice': {
        if (!priceList) return money(line.unitPrice);
        // The price the client pays for one, with its unit beside it: "350.00 / MT".
        const off = Number(line.discount) > 0 && Number(line.quantity) > 0;
        return <>{money(off ? line.amount / line.quantity : line.unitPrice)}{line.unit && !unitShown ? <> / <bdi>{line.unit}</bdi></> : null}</>;
      }
      case 'amount': {
        // A discounted line says what came off, so the amount squares with qty × unit.
        const off = Number(line.discount) > 0 ? line.discount! : 0;
        if (!off) return money(line.amount);
        return (
          <>
            {money(line.amount)}
            <div style={{ color: '#64748b', fontSize: 11 }}>
              {s?.discount ?? 'Discount'} {line.discountType === 'amount' ? money(off) : `${Number(off.toFixed(2))}%`}
            </div>
          </>
        );
      }
      case 'custom': return line.custom?.[col.id] ?? '';
      default: return '';
    }
  };
  const mirrored = (priceList || block.trade) && (ctx.locale ?? getCurrentLocale()).toLowerCase().startsWith('ar');
  const defaultAlign = (col: InvoiceColumn) => swapAlign(col.align || (col.key === 'description' || col.key === 'sku' || col.key === 'unit' ? 'left' : 'right'), mirrored)!;
  return (
    <table className="doc-line-items" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, ...style }}>
      <colgroup>{columns.map((c) => <col key={c.id} style={c.width ? { width: `${c.width}%` } : undefined} />)}</colgroup>
      <thead>
        <tr style={block.calmHead ? { color: '#64748b', borderBottom: '1px solid #c9d2da' } : block.plainHead ? { color: theme.primaryColor, borderBottom: `2px solid ${theme.accentColor}` } : { background: theme.primaryColor, color: '#fff' }}>
          {columns.map((c) => <th key={c.id} style={{ padding: '12px 16px', textAlign: alignClass[defaultAlign(c)], fontWeight: block.calmHead ? 500 : 600 }}>{labelOf(c)}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((line, i) => line.lineType === 'discount' ? null : line.lineType === 'section' ? (
          <tr key={rowOffset + i}>
            <td colSpan={columns.length} style={{ padding: '14px 16px 6px', fontWeight: 700, color: theme.primaryColor, borderBottom: `2px solid ${theme.accentColor}` }}>
              {((ctx.locale ?? getCurrentLocale()).toLowerCase().startsWith('ar') ? line.descriptionAr : line.descriptionEn) || line.description}
            </td>
          </tr>
        ) : (
          <tr key={rowOffset + i} style={{ background: (rowOffset + i) % 2 ? '#f8fafc' : template?.letterheadImageUrl ? 'transparent' : '#fff', fontStyle: line.optional && !priceList ? 'italic' : undefined }}>
            {columns.map((c) => <td key={c.id} style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', textAlign: alignClass[defaultAlign(c)] }}>{cell(c, line, i)}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TotalsView({ block, ctx, theme, money, style, s, words }: { block: TotalsBlock; ctx: DocDataContext; theme: InvoiceDoc['theme']; money: (v: number) => React.ReactNode; style: React.CSSProperties; s: DocStrings; words?: (path: string, value: string) => React.ReactNode }) {
  const label = (path: 'subtotalLabel' | 'taxLabel' | 'totalLabel', standard: string) => (words ? words(path, block[path] ?? standard) : block[path] ?? standard);
  const taxRate = ctx.invoice.taxRate || 0;
  const showSubtotal = block.showSubtotal !== false;
  const showTax = block.showTax !== false;
  const showTotal = block.showTotal !== false;
  const disc = discountTotals(countedLines(ctx.invoice.lineItems));
  const row = { display: 'flex', justifyContent: 'space-between', padding: '4px 0' } as const;
  // Prices to choose from: no total, only whether VAT comes on top.
  if (isPriceList(ctx.invoice.lineItems)) {
    return taxRate > 0 ? <div style={{ fontSize: 13, color: '#64748b', ...style }}>{s.pricesBeforeVat} ({Number(taxRate.toFixed(2))}%)</div> : null;
  }
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', ...style }}>
      <div style={{ width: '100%', maxWidth: 280, fontSize: 14 }}>
        {showSubtotal && disc.discount > 0 && <>
          <div style={row}><span style={{ color: '#64748b' }}>{s.beforeDiscount}</span><span>{money(disc.gross)}</span></div>
          <div style={row}><span style={{ color: '#64748b' }}>{s.discount}</span><span>{money(-disc.discount)}</span></div>
        </>}
        {showSubtotal && <div style={row}><span style={{ color: '#64748b' }}>{disc.discount > 0 ? s.afterDiscount : label('subtotalLabel', s.subtotal)}</span><span>{money(ctx.subtotal)}</span></div>}
        {showTax && <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}><span style={{ color: '#64748b' }}>{label('taxLabel', s.tax)} {taxRate.toFixed(2)}%</span><span>{money(ctx.taxAmount)}</span></div>}
        {showTotal && <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${theme.accentColor}`, paddingTop: 12, marginTop: 4, fontSize: 18, fontWeight: 700, color: theme.primaryColor }}><span>{label('totalLabel', s.total)}</span><span>{money(ctx.total)}</span></div>}
        {showTotal && optionalTotal(ctx.invoice.lineItems) > 0 && (
          <div style={{ ...row, marginTop: 8, color: '#64748b', fontSize: 13 }}><span>{s.optionalExtras}</span><span>{money(optionalTotal(ctx.invoice.lineItems))}</span></div>
        )}
      </div>
    </div>
  );
}

function DetailsView({ block: given, ctx, style, words, writing }: {
  block: DetailsBlock; ctx: DocDataContext; theme: InvoiceDoc['theme']; style: React.CSSProperties;
  /** Template editor only: every line is shown, to be written on. */
  words?: (path: string, value: string) => React.ReactNode;
  writing?: (path: string) => boolean;
}) {
  const titled = Boolean(given.title || writing?.('title'));
  const block = given.hideEmpty && !words ? { ...given, fields: given.fields.filter((f) => resolveTokens(f.value, ctx).trim()) } : given;
  if (given.hideEmpty && !words && !block.fields.length) return null;
  const W = (path: string, value: string) => (words ? words(path, value) : value);
  const V = (i: number, value: string) => (words ? words(`fields.${i}.value`, value) : resolveTokens(value, ctx));
  if (block.layout === 'rows') {
    const last = block.fields.length - 1;
    return (
      <div style={style}>
        {titled && <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', color: '#94a3b8' }}>{W('title', block.title ?? '')}</div>}
        {/* Rows follow the block's own text size, so a dense sheet fits one page. */}
        <div style={{ marginTop: titled ? 8 : 0, fontSize: style.fontSize ?? 14 }}>
          {block.fields.map((f, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '0.45em 0', borderBottom: i < last ? '1px solid #e5e7eb' : undefined }}>
              <span style={{ color: '#64748b' }}>{W(`fields.${i}.label`, f.label)}</span>
              <span>{V(i, f.value)}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div style={style}>
      {titled && <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', color: '#94a3b8' }}>{W('title', block.title ?? '')}</div>}
      <div style={{ marginTop: 8, fontSize: 14 }}>
        {block.fields.map((f, i) => (
          <div key={i} style={{ marginTop: i ? 2 : 0 }}>
            {(f.label || writing?.(`fields.${i}.label`)) && <span style={{ color: '#64748b' }}>{W(`fields.${i}.label`, f.label)}: </span>}
            <span style={{ fontWeight: f.label ? 500 : 600 }}>{V(i, f.value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PaymentView({ block, theme, template, style, s, words }: { block: PaymentBlock; theme: InvoiceDoc['theme']; template?: InvoiceTemplate; style: React.CSSProperties; s: DocStrings; words?: (path: string, value: string) => React.ReactNode }) {
  const banks = (template?.bankAccounts ?? []).filter((b) => b.bankName || b.accountHolder || b.accountNumber || b.iban || b.swift);
  return (
    <div style={{ fontSize: 14, ...style }}>
      <div style={{ fontWeight: 600, color: theme.primaryColor }}>{words ? words('title', block.title ?? s.payment) : block.title ?? s.payment}</div>
      {template?.paymentInstructions && <p style={{ marginTop: 8, color: '#475569' }}>{localizeLabel(template.paymentInstructions, s)}</p>}
      {banks.map((b) => (
        <div key={b.id} style={{ marginTop: 12, border: '1px solid #e2e8f0', borderRadius: 4, padding: 12 }}>
          {b.bankName && <div style={{ fontWeight: 500, color: '#334155' }}>{b.bankName}{b.currency ? ` · ${b.currency}` : ''}</div>}
          <div style={{ marginTop: 4, fontSize: 12, color: '#475569' }}>
            {b.accountHolder && <div><span style={{ color: '#94a3b8' }}>{s.accountHolder}: </span>{b.accountHolder}</div>}
            {b.accountNumber && <div><span style={{ color: '#94a3b8' }}>{s.accountNo}: </span>{b.accountNumber}</div>}
            {b.iban && <div><span style={{ color: '#94a3b8' }}>{s.iban}: </span>{b.iban}</div>}
            {b.swift && <div><span style={{ color: '#94a3b8' }}>{s.swift}: </span>{b.swift}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A name over a line for each person who signs; the company's own signature and stamp go on the first. */
function SignersView({ block, template, style, words }: { block: SignatureBlock; template?: InvoiceTemplate; style: React.CSSProperties; words: (path: string, value: string) => React.ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 48, breakInside: 'avoid', ...style }}>
      {block.who!.map((who, i) => (
        <div key={i} style={{ flex: 1, minWidth: 0, fontSize: 13 }}>
          <div style={{ color: '#475569' }}>{words(`who.${i}`, who)}</div>
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, height: i === 0 && template?.stampUrl ? 96 : 64, borderBottom: '1px solid #94a3b8' }}>
            {i === 0 && template?.signatureUrl ? <img src={template.signatureUrl} alt="" style={{ height: 56, maxWidth: '55%', objectFit: 'contain' }} /> : <span />}
            {i === 0 && template?.stampUrl && <img src={template.stampUrl} alt="" style={{ height: 88, maxWidth: '45%', objectFit: 'contain' }} />}
          </div>
        </div>
      ))}
    </div>
  );
}
