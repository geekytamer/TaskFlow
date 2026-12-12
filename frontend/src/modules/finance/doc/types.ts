// ── Invoice document model ────────────────────────────────────────────────
// The visual builder edits this JSON; the renderer draws it; the PDF service
// prints it. The look lives entirely in data so the engine stays generic.

import type { InvoiceColumn } from '../types';
import type { EasyChoices } from './easy-doc';

export type DocAlign = 'left' | 'center' | 'right';

export interface BoxSpacing {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export interface BlockBorder {
  width?: number;
  color?: string;
  style?: 'solid' | 'dashed' | 'dotted';
  /** Which sides to draw; defaults to all when a width is set. */
  sides?: Array<'top' | 'right' | 'bottom' | 'left'>;
}

export interface BlockStyle {
  margin?: BoxSpacing;
  padding?: BoxSpacing;
  background?: string;
  /** Data URL or URL of an image painted behind the block's content. */
  backgroundImage?: string;
  backgroundSize?: 'cover' | 'contain' | 'auto';
  border?: BlockBorder;
  borderRadius?: number;
  align?: DocAlign;
  /** Width as a CSS value, e.g. '100%' or '240px'. */
  width?: string;
  color?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  lineHeight?: number;
  italic?: boolean;
  uppercase?: boolean;
  /** Break out of the page margins to span the full page width, edge to edge. */
  fullBleed?: boolean;
}

/** Condition that controls whether a block renders for a given invoice. */
export type VisibleWhen = 'always' | 'hasNotes' | 'hasBankAccounts' | 'hasLogo' | 'hasStamp' | 'hasSignature'
  | 'hasDiscount' | 'hasOptionalLines' | 'oneLine' | 'manyLines' | 'noStamp' | 'noLetterhead' | 'lang:ar' | 'lang:en';

export interface BaseBlock {
  id: string;
  type: string;
  style?: BlockStyle;
  visibleWhen?: VisibleWhen;
  /** What the piece is for, so a look knows what to dress: the document's title, the company's name and logo. */
  role?: 'title' | 'brand';
}

export interface ContainerBlock extends BaseBlock {
  type: 'container';
  layout: 'stack' | 'row' | 'grid';
  columns?: number; // for grid
  gap?: number;
  children: Block[];
}

export interface TextBlock extends BaseBlock {
  type: 'text';
  /** May contain {{tokens}} resolved against invoice data. */
  content: string;
}

export interface HeadingBlock extends BaseBlock {
  type: 'heading';
  content: string;
  level: 1 | 2 | 3;
  /** How a hand-made title was drawn before a look was chosen, to go back to. */
  drawn?: { level: 1 | 2 | 3; style?: BlockStyle };
}

export interface ImageBlock extends BaseBlock {
  type: 'image';
  /** Static data URL, or a binding to a template/company asset. */
  src?: string;
  binding?: 'logo' | 'stamp' | 'signature' | 'header' | 'footer';
  fit?: 'contain' | 'cover';
  height?: number;
}

export interface DividerBlock extends BaseBlock {
  type: 'divider';
}

export interface SpacerBlock extends BaseBlock {
  type: 'spacer';
  height: number;
}

export interface ShapeBlock extends BaseBlock {
  type: 'shape';
  height?: number;
}

export interface LineItemsBlock extends BaseBlock {
  type: 'lineItems';
  columns?: InvoiceColumn[];
  /** A trade sheet's table: columns mirror in Arabic and quantities are grouped (12,000). */
  trade?: boolean;
  /** A light header row (a line under the words) instead of a filled one. */
  plainHead?: boolean;
  /** A grey header row with a thin line (the calm look). */
  calmHead?: boolean;
}

export interface TotalsBlock extends BaseBlock {
  type: 'totals';
  /** Wording of the rows; unset prints the standard words of the document's language. */
  subtotalLabel?: string;
  taxLabel?: string;
  totalLabel?: string;
  showSubtotal?: boolean;
  showTax?: boolean;
  showTotal?: boolean;
}

export interface DetailsField {
  label: string;
  /** A token like 'client.name' or a literal string. */
  value: string;
}

export interface DetailsBlock extends BaseBlock {
  type: 'details';
  title?: string;
  /** 'rows': label on the start side, value on the end side, a thin line between rows. Unset is 'inline'. */
  layout?: 'inline' | 'rows';
  /** Leave out the lines that have nothing to show. */
  hideEmpty?: boolean;
  fields: DetailsField[];
}

export interface PaymentBlock extends BaseBlock {
  type: 'payment';
  title?: string;
}

export interface SignatureBlock extends BaseBlock {
  type: 'signature';
  /** Who signs: a name over a line for each. Unset prints the uploaded stamp and signature only. */
  who?: string[];
}

export interface QrBlock extends BaseBlock {
  type: 'qr';
  caption?: string;
}

export interface PageBreakBlock extends BaseBlock {
  type: 'pageBreak';
}

/** A node of written text (the editor's JSON: paragraph, heading, list, table, text, token…). */
export interface RichNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichNode[];
  text?: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
}

/** One paragraph (or heading, list, table) of a document written like in Word. */
export interface RichTextBlock extends BaseBlock {
  type: 'richText';
  node: RichNode;
}

/** Text written per document (spec 2026-11-19 §4.4): the document's own, else the template's fallback. */
export interface SlotBlock extends BaseBlock {
  type: 'slot';
  /** Slot name, e.g. "intro", "scope", "terms". */
  slot: string;
  /** Heading printed above the text; empty prints none. */
  title?: string;
  fallback?: RichNode | string;
}

export type Block =
  | ContainerBlock
  | TextBlock
  | HeadingBlock
  | ImageBlock
  | DividerBlock
  | SpacerBlock
  | ShapeBlock
  | LineItemsBlock
  | TotalsBlock
  | DetailsBlock
  | PaymentBlock
  | SignatureBlock
  | QrBlock
  | PageBreakBlock
  | RichTextBlock
  | SlotBlock;

export interface DocPageSetup {
  size: 'A4' | 'Letter';
  orientation: 'portrait' | 'landscape';
  margin: BoxSpacing; // mm
  /** Currency for amounts on this document. Defaults to the company currency. */
  currency?: string;
}

export interface DocTheme {
  fontFamily: string;
  primaryColor: string;
  accentColor: string;
  textColor: string;
}

/** A ready look: how the title, the table's header and the page's edge are drawn. */
export type DocLook = 'simple' | 'formal' | 'band' | 'frame' | 'side' | 'calm';

export type DocLanguage = 'ar' | 'en';

/**
 * Kept from the piece the stamp lies on, not from the page: when a table grows
 * the stamp goes down with the signature instead of landing on the prices.
 */
export interface FreeStamp {
  /** A piece of the body. */
  piece: string;
  /** From the side reading starts at, in % of the text's width. */
  x: number;
  /** From the top of the piece, in px. */
  y: number;
  /** The square it is drawn in, in px. */
  w: number;
}

export interface InvoiceDoc {
  version: 1;
  page: DocPageSetup;
  theme: DocTheme;
  /** Flowing blocks that paginate. */
  body: Block[];
  /** Text direction of the document itself; unset follows the interface language. */
  direction?: 'rtl' | 'ltr';
  /** Labels for the fill-in boxes ({{field.*}}), in the document's language. */
  fieldLabels?: Record<string, string>;
  /** Applied while drawing, never written into the pieces; unset prints them as drawn. */
  look?: DocLook;
  /** Wording that differs by language, by "pieceId:path" (see words.ts). Anything absent prints the piece's own text. */
  words?: Partial<Record<DocLanguage, Record<string, string>>>;
  /** The choices of the easy setup this design was made from (easy-doc.ts). */
  easy?: EasyChoices;
  /** The stamp put by hand anywhere on the sheet; unset prints it where the signature piece is. */
  stamp?: FreeStamp;
}
