import type { CompanyIdentity, InvoiceTemplate } from '../types';
import type { Block, InvoiceDoc } from './types';

export const PLAIN_SPACE: CompanyIdentity['space'] = { top: 15, right: 15, bottom: 15, left: 15 };

/** The design in another main colour, also where the old one was written into its pieces. */
function recolourAll(doc: InvoiceDoc, colour: string): InvoiceDoc {
  const primary = doc.theme.primaryColor.toLowerCase();
  const accent = doc.theme.accentColor.toLowerCase();
  // A look has one colour; a design drawn by hand keeps its second one.
  const old = new Set([primary, ...(doc.look ? [accent] : [])]);
  const same = (value: string) => (old.has(value.toLowerCase()) ? colour : value);
  const paint = (block: Block): Block => {
    const { style } = block;
    const next = style ? {
      ...block,
      style: {
        ...style,
        ...(style.color ? { color: same(style.color) } : {}),
        ...(style.background ? { background: same(style.background) } : {}),
        ...(style.border?.color ? { border: { ...style.border, color: same(style.border.color) } } : {}),
      },
    } : { ...block };
    return (next.type === 'container' ? { ...next, children: next.children.map(paint) } : next) as Block;
  };
  return { ...doc, theme: { ...doc.theme, primaryColor: colour, accentColor: old.has(accent) ? colour : doc.theme.accentColor }, body: doc.body.map(paint) };
}

/**
 * The template as it prints with its company's identity. The server does the
 * same when a template is read (backend finance/company-identity.ts, and
 * identity.test.ts keeps the two alike); here it is for the sheet being edited.
 */
export function withIdentity<T extends Partial<InvoiceTemplate>>(template: T, identity: CompanyIdentity): T {
  const { doc } = template;
  const { space } = identity;
  // A sheet lying sideways has no room for an upright letterhead.
  const letterhead = doc?.page.orientation === 'landscape' ? undefined : identity.letterheadImageUrl;
  const painted = doc && recolourAll(doc, identity.primaryColor);
  const oneColour = Boolean(doc?.look) || (template.primaryColor ?? '').toLowerCase() === (template.accentColor ?? '').toLowerCase();
  const easy = doc?.easy ? { easy: { ...doc.easy, space: { top: space.top, bottom: space.bottom, sides: space.left } } } : {};
  return {
    ...template,
    primaryColor: identity.primaryColor,
    ...(oneColour ? { accentColor: identity.primaryColor } : {}),
    logoUrl: identity.logoUrl,
    stampUrl: identity.stampUrl,
    signatureUrl: identity.signatureUrl,
    letterheadImageUrl: letterhead,
    letterheadPdfUrl: undefined,
    // The letterhead carries the company's own top and bottom.
    ...(letterhead ? { headerImageUrl: undefined, footerImageUrl: undefined } : {}),
    ...(!doc && letterhead ? { pageSpace: { ...space } } : template.pageSpace ? { pageSpace: undefined } : {}),
    ...(painted ? { doc: letterhead ? { ...painted, page: { ...painted.page, margin: { ...space } }, ...easy } : painted } : {}),
  };
}
