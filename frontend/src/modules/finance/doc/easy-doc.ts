import type { InvoiceTemplate, TemplateDocumentType } from '../types';
import type { Block, DetailsField, InvoiceDoc } from './types';

/**
 * The easy way to make a template: a handful of choices instead of a tree of
 * blocks. The choices are kept on the design itself (doc.easy), so it can be
 * opened again the same way; a design changed by hand in the visual designer
 * drops them.
 */
export type EasyLook = 'clean' | 'formal' | 'band';

export interface EasyChoices {
  look: EasyLook;
  /** Empty space kept around the text, in mm (the letterhead prints behind it). */
  space: { top: number; bottom: number; sides: number };
  show: {
    contact: boolean;
    number: boolean;
    sku: boolean;
    unit: boolean;
    /** Origin, delivery terms, packaging… typed per quotation; empty rows do not print. */
    supply: boolean;
    sign: boolean;
  };
  intro: string;
}

export const EASY_TYPES: TemplateDocumentType[] = ['quote', 'invoice', 'delivery'];
export const isEasyType = (type?: string): boolean => EASY_TYPES.includes((type ?? 'invoice') as TemplateDocumentType);

/** The widest margin the document model takes, in mm. */
export const MAX_SPACE_MM = 100;

export const defaultEasyChoices = (docType: TemplateDocumentType = 'quote'): EasyChoices => ({
  look: 'clean',
  space: { top: 15, bottom: 15, sides: 15 },
  show: { contact: docType === 'quote', number: false, sku: false, unit: docType !== 'invoice', supply: false, sign: true },
  intro: '',
});

/** The choices a design was made with; undefined when it was drawn by hand. */
export function easyChoicesOf(doc: unknown): EasyChoices | undefined {
  const easy = (doc as { easy?: Partial<EasyChoices> } | undefined)?.easy;
  if (!easy || typeof easy !== 'object') return undefined;
  const base = defaultEasyChoices();
  return {
    look: (['clean', 'formal', 'band'] as const).includes(easy.look as EasyLook) ? (easy.look as EasyLook) : base.look,
    space: { ...base.space, ...easy.space },
    show: { ...base.show, ...easy.show },
    intro: typeof easy.intro === 'string' ? easy.intro : '',
  };
}

type EasyTemplate = Pick<Partial<InvoiceTemplate>, 'docType' | 'primaryColor' | 'accentColor' | 'terms' | 'footerNote' | 'showCompanyAddress' | 'qrEnabled'>;

const TITLES: Partial<Record<TemplateDocumentType, string>> = { quote: 'QUOTATION', invoice: 'INVOICE', delivery: 'Delivery Note' };

const SUPPLY: DetailsField[] = [
  { label: 'Origin', value: '{{field.origin}}' },
  { label: 'Delivery terms', value: '{{field.delivery_terms}}' },
  { label: 'Packaging', value: '{{field.packaging}}' },
  { label: 'Inspection', value: '{{field.inspection}}' },
  { label: 'Certificate of origin', value: '{{field.certificate_of_origin}}' },
];

const muted = '#64748b';

export function buildEasyDoc(choices: EasyChoices, template: EasyTemplate): InvoiceDoc {
  const docType = (template.docType ?? 'invoice') as TemplateDocumentType;
  const quote = docType === 'quote';
  const money = docType !== 'delivery';
  const primary = template.primaryColor || '#111827';
  const accent = template.accentColor || primary;
  const { look, show, space } = choices;
  const title = TITLES[docType] ?? 'INVOICE';

  const facts: DetailsField[] = [
    { label: quote ? 'Quotation no.' : 'Number', value: '{{invoice.number}}' },
    { label: 'Issue date', value: '{{invoice.issueDate}}' },
    ...(money ? [{ label: quote ? 'Valid until' : 'Due date', value: '{{invoice.dueDate}}' }] : []),
  ];
  const client: DetailsField[] = [
    { label: '', value: '{{client.name}}' },
    ...(quote && show.contact ? [{ label: 'Attention', value: '{{contact.name}}' }] : []),
    { label: '', value: '{{client.address}}' },
    { label: '', value: '{{client.email}}' },
  ];
  const clientTitle = quote ? 'Prepared for' : 'Bill To';

  const company: Block = {
    id: 'e-company', type: 'container', layout: 'stack', visibleWhen: 'noLetterhead',
    style: { margin: { bottom: 20 }, ...(look === 'formal' ? { align: 'center' as const } : {}) },
    children: [
      { id: 'e-logo', type: 'image', binding: 'logo', height: 60, visibleWhen: 'hasLogo', style: { margin: { bottom: 8 }, ...(look === 'formal' ? { align: 'center' as const } : {}) } },
      { id: 'e-company-name', type: 'text', content: '{{company.name}}', style: { fontWeight: 600, fontSize: 16, color: primary } },
      ...(template.showCompanyAddress !== false
        ? [{ id: 'e-company-address', type: 'text', content: '{{company.address}}', style: { fontSize: 12, color: muted } } as Block]
        : []),
    ],
  };

  // The client on one side, the dates on the other. Empty lines never print.
  const people: Block = {
    id: 'e-people', type: 'container', layout: 'row', gap: 32, style: { margin: { bottom: 8 } },
    children: [
      { id: 'e-client', type: 'details', title: clientTitle, hideEmpty: true, fields: client },
      { id: 'e-facts', type: 'details', layout: 'rows', hideEmpty: true, fields: facts, style: { fontSize: 13 } },
    ],
  };

  const head: Block[] = look === 'band'
    ? [
        { id: 'e-band', type: 'container', layout: 'stack', style: { background: primary, borderRadius: 4, padding: { top: 12, right: 16, bottom: 12, left: 16 }, margin: { bottom: 16 } }, children: [
          { id: 'e-title', type: 'heading', level: 2, content: title, style: { color: '#ffffff' } },
        ] },
        people,
      ]
    : look === 'formal'
      ? [
          { id: 'e-title', type: 'heading', level: 2, content: title, style: { align: 'center', padding: { bottom: 10 }, margin: { bottom: 14 }, border: { width: 2, color: accent, sides: ['bottom'] } } },
          people,
        ]
      : [
          { id: 'e-title', type: 'heading', level: 1, content: title, style: { margin: { bottom: 12 } } },
          people,
        ];

  const body: Block[] = [
    { id: 'e-header-image', type: 'image', binding: 'header', fit: 'cover', style: { width: '100%', fullBleed: true, margin: { bottom: 16 } } },
    company,
    ...head,
  ];
  if (quote) body.push({ id: 'e-intro', type: 'slot', slot: 'intro', fallback: choices.intro, style: { margin: { top: 12 } } });

  body.push({
    id: 'e-lines', type: 'lineItems', trade: true, plainHead: look === 'clean', style: { margin: { top: 16 } },
    columns: [
      ...(show.number ? [{ id: 'index', key: 'index' as const, label: '#', visible: true, width: 7 }] : []),
      ...(show.sku ? [{ id: 'sku', key: 'sku' as const, label: 'SKU', visible: true, width: 14 }] : []),
      { id: 'description', key: 'description', label: 'Description', visible: true },
      { id: 'quantity', key: 'quantity', label: 'Quantity', visible: true, width: 13 },
      ...(show.unit ? [{ id: 'unit', key: 'unit' as const, label: 'Unit of measure', visible: true, width: 13 }] : []),
      ...(money ? [
        { id: 'unitPrice', key: 'unitPrice' as const, label: 'Price per unit', visible: true, width: 19 },
        { id: 'amount', key: 'amount' as const, label: 'Amount', visible: true, width: 20 },
      ] : []),
    ],
  });
  if (money) body.push({ id: 'e-totals', type: 'totals', style: { margin: { top: 12 } } });
  if (quote && show.supply) {
    body.push({ id: 'e-supply', type: 'details', layout: 'rows', hideEmpty: true, fields: SUPPLY, style: { fontSize: 13, margin: { top: 16 } } });
  }
  if (docType === 'invoice') body.push({ id: 'e-payment', type: 'payment', style: { margin: { top: 20 } } });

  const terms = template.terms?.trim() ?? '';
  if (quote) {
    body.push({ id: 'e-terms', type: 'slot', slot: 'terms', title: 'Terms', fallback: terms, style: { fontSize: 13, margin: { top: 20 } } });
  } else if (terms) {
    body.push({ id: 'e-terms', type: 'container', layout: 'stack', style: { margin: { top: 20 } }, children: [
      { id: 'e-terms-title', type: 'text', content: 'Terms', style: { fontWeight: 600, color: primary } },
      { id: 'e-terms-text', type: 'text', content: terms, style: { fontSize: 13, margin: { top: 6 } } },
    ] });
  }
  body.push({ id: 'e-notes', type: 'text', content: '{{invoice.notes}}', visibleWhen: 'hasNotes', style: { fontSize: 13, margin: { top: 14 } } });

  // Side by side, so a long quotation does not need one more sheet for them.
  const sign: Block = { id: 'e-sign', type: 'signature' };
  const scan: Block = { id: 'e-qr', type: 'qr' };
  const last = [...(template.qrEnabled !== false ? [scan] : []), ...(show.sign ? [sign] : [])];
  if (last.length) body.push({ id: 'e-last', type: 'container', layout: 'row', gap: 24, style: { margin: { top: 24 } }, children: last });
  if (template.footerNote?.trim()) {
    body.push({ id: 'e-footer', type: 'text', content: template.footerNote.trim(), style: { align: 'center', fontSize: 12, color: muted, margin: { top: 20 } } });
  }
  body.push({ id: 'e-footer-image', type: 'image', binding: 'footer', fit: 'cover', style: { width: '100%', fullBleed: true, margin: { top: 16 } } });

  return {
    version: 1,
    page: { size: 'A4', orientation: 'portrait', margin: { top: space.top, bottom: space.bottom, left: space.sides, right: space.sides } },
    theme: { fontFamily: 'inherit', primaryColor: primary, accentColor: accent, textColor: '#0f172a' },
    body,
    easy: choices,
  };
}

/** A design made the easy way follows its template's colours, texts and type; any other is left as drawn. */
export function refreshEasyDoc<T extends EasyTemplate & { doc?: unknown }>(template: T): T {
  const choices = easyChoicesOf(template.doc);
  return choices ? { ...template, doc: buildEasyDoc(choices, template) } : template;
}

const PAGE_MM = 297;

/**
 * Where the printing on a letterhead ends at the top and starts again at the
 * bottom, in mm, with a little air. Reads the picture's rows from each edge and
 * stops at the first clear gap, so a faint watermark in the middle is ignored.
 */
export function letterheadSpace(image: { data: Uint8ClampedArray | number[]; width: number; height: number }): { top: number; bottom: number } {
  const { data, width, height } = image;
  const inked = (y: number) => {
    let dark = 0;
    // The outer tenth on each side is left out: many papers carry a side stripe.
    const from = Math.floor(width * 0.1);
    const to = Math.ceil(width * 0.9);
    for (let x = from; x < to; x += 1) {
      const i = (y * width + x) * 4;
      if ((data[i] + data[i + 1] + data[i + 2]) / 3 < 200) dark += 1;
    }
    return dark > Math.max(1, (to - from) * 0.004);
  };
  const edge = (row: (n: number) => number) => {
    const gap = Math.round(height * 0.06);
    const firstGap = Math.round(height * 0.1);
    let last = -1;
    for (let n = 0; n < height * 0.34; n += 1) {
      if (inked(row(n))) last = n;
      else if (n - Math.max(last, 0) > (last < 0 ? firstGap : gap)) break;
    }
    const mm = last < 0 ? 0 : ((last + 1) / height) * PAGE_MM;
    return Math.min(MAX_SPACE_MM, Math.max(15, Math.round(mm + 6)));
  };
  return { top: edge((n) => n), bottom: edge((n) => height - 1 - n) };
}
