import { addPiece, makePiece, removeBlock } from './edit-doc';
import type { Block, FreeStamp, InvoiceDoc } from './types';
import type { TemplateDocumentType } from '../types';

export const STAMP_SIZE = { min: 40, max: 320 };
const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** A table grows with its lines and a page break is no place: the stamp is never tied to them. */
export const holdsStamp = (block: Block): boolean => block.type !== 'lineItems' && block.type !== 'pageBreak';

/** Where the stamp is drawn; the piece it was on may be gone (deleted, or replaced by a document's own text). */
export function stampSpot(doc: InvoiceDoc, body: Block[] = doc.body): FreeStamp | undefined {
  const { stamp } = doc;
  if (!stamp) return undefined;
  if (body.some((b) => b.id === stamp.piece && holdsStamp(b))) return stamp;
  const others = body.filter(holdsStamp);
  const signs = (b: Block): boolean => b.type === 'signature' || (b.type === 'container' && b.children.some(signs));
  const piece = others.find(signs) ?? others[others.length - 1];
  return piece && { ...stamp, piece: piece.id, y: 0 };
}

interface Box { top: number; bottom: number; left: number; right: number }

/**
 * The stamp's place from where it is on the screen: the piece under its middle,
 * else the nearest one. Boxes are as drawn; `zoom` is how much the sheet is shrunk.
 */
export function placeStamp(middle: { x: number; y: number }, w: number, pieces: Array<{ id: string; box: Box }>, zoom: number, rtl: boolean): FreeStamp | undefined {
  const far = (box: Box) => Math.max(box.top - middle.y, middle.y - box.bottom, 0);
  const on = pieces.reduce<(typeof pieces)[number] | undefined>((best, p) => (!best || far(p.box) < far(best.box) ? p : best), undefined);
  if (!on) return undefined;
  const size = within(Math.round(w), STAMP_SIZE.min, STAMP_SIZE.max);
  const across = (on.box.right - on.box.left) / zoom;
  const start = (rtl ? on.box.right - middle.x : middle.x - on.box.left) / zoom - size / 2;
  // It may reach into the paper's margins, not off the paper.
  const x = within(start, -40, Math.max(-40, across + 40 - size));
  return { piece: on.id, x: Number(((x / across) * 100).toFixed(2)), y: Math.round((middle.y - on.box.top) / zoom - size / 2), w: size };
}

/** Put the stamp by hand. `from` is the stamp piece it was dragged out of, if any. */
export function freeStamp(doc: InvoiceDoc, stamp: FreeStamp, from?: string): InvoiceDoc {
  const without = from ? removeBlock(doc, from) : doc;
  return { ...without, stamp };
}

/** Moved by the arrow keys it stops near the edges of the paper. */
export const onPaper = (stamp: FreeStamp): FreeStamp => ({ ...stamp, x: within(stamp.x, -10, 105), y: within(stamp.y, -2000, 5000) });

/** Another size, around the same middle. */
export function resizeStamp(stamp: FreeStamp, by: number, across: number): FreeStamp {
  const w = within(stamp.w + by, STAMP_SIZE.min, STAMP_SIZE.max);
  const half = (w - stamp.w) / 2;
  return { ...stamp, w, x: Number((stamp.x - (half / across) * 100).toFixed(2)), y: Math.round(stamp.y - half) };
}

const draws = (blocks: Block[]): boolean => blocks.some((b) => b.type === 'signature' || (b.type === 'image' && b.binding === 'stamp') || (b.type === 'container' && draws(b.children)));

/** Back to the signature; a design without one gets a stamp piece where the stamp was. */
export function settleStamp(doc: InvoiceDoc, docType: TemplateDocumentType): InvoiceDoc {
  const { stamp, ...rest } = doc;
  return draws(rest.body) ? rest : addPiece(rest, makePiece('stamp', docType), stamp?.piece);
}
