import { buildStarter, STARTER_TEMPLATES, type StarterKey } from '@/modules/documents/starter-templates';
import type { InvoiceTemplate, TemplateDocumentType } from '../types';
import { chooseLook } from './looks';
import type { Block, DetailsField, DocLanguage, DocLook, InvoiceDoc } from './types';
import { getText, textPaths, wordKey } from './words';

/** Ready sheets for the documents that are written one by one, in both languages. */

type Bi = { en: string; ar: string };
type Template = Partial<InvoiceTemplate>;
export interface SheetStarter { key: string; docType: TemplateDocumentType; name: Bi; description: Bi }

const own: SheetStarter[] = [
  { key: 'letter', docType: 'letter', name: { en: 'Business letter', ar: 'خطاب رسمي' }, description: { en: 'To a client or an authority: subject, greeting, your text and a signature.', ar: 'لعميل أو جهة: موضوع وتحية ونص وتوقيع.' } },
  { key: 'memo', docType: 'memo', name: { en: 'Internal memo', ar: 'مذكرة داخلية' }, description: { en: 'To, from, date and subject, then the text.', ar: 'إلى، من، التاريخ والموضوع، ثم النص.' } },
  { key: 'appreciation', docType: 'certificate', name: { en: 'Certificate of appreciation', ar: 'شهادة شكر وتقدير' }, description: { en: 'For a person or an organisation, with the reason.', ar: 'لشخص أو جهة مع سبب التكريم.' } },
  { key: 'completion', docType: 'certificate', name: { en: 'Certificate of completion', ar: 'شهادة إتمام دورة' }, description: { en: 'For those who finished a course or training.', ar: 'لمن أتمّ دورة أو تدريبًا.' } },
  { key: 'statement', docType: 'statement', name: { en: 'Account statement', ar: 'كشف حساب' }, description: { en: 'The period, what was invoiced and paid, and the balance due.', ar: 'الفترة، المفوتر والمدفوع، والرصيد المستحق.' } },
  { key: 'quote', docType: 'quote', name: { en: 'Quotation', ar: 'عرض سعر' }, description: { en: 'The usual one: the client, the items, the total and the terms.', ar: 'المعتاد: العميل والأصناف والإجمالي والشروط.' } },
  { key: 'proposal', docType: 'quote', name: { en: 'Proposal', ar: 'عرض مشروع' }, description: { en: 'Opening words, scope of work, prices, terms and acceptance.', ar: 'مقدمة ونطاق العمل والأسعار والشروط والموافقة.' } },
  { key: 'trade', docType: 'quote', name: { en: 'Trade quotation', ar: 'عرض توريد' }, description: { en: 'One commodity: buyer, product and supply terms as rows.', ar: 'لصنف واحد: المشتري والمنتج وشروط التوريد على شكل أسطر.' } },
];

/** What a new template of this kind can start from; the first is the usual one. */
export const sheetStarters = (docType: TemplateDocumentType): SheetStarter[] => {
  const ready = STARTER_TEMPLATES.filter((s) => s.docType === docType).map(({ key, name, description }) => ({ key, docType, name, description }));
  // An empty sheet comes first, then the agreements.
  return [...own.filter((s) => s.docType === docType), ...ready.filter((s) => s.key === 'blank'), ...ready.filter((s) => s.key !== 'blank')];
};

const ORIGIN = 'w-';
/** Collects the Arabic wording while the pieces are made with the English one. */
function maker() {
  const ar: Record<string, string> = {};
  const say = (id: string, path: string, words: Bi) => { if (words.ar !== words.en) ar[wordKey(ORIGIN + id, path)] = words.ar; return words.en; };
  const one = (value: string): Bi => ({ en: value, ar: value });
  return {
    ar,
    title: (words: Bi): Block => ({ id: `${ORIGIN}title`, type: 'heading', level: 1, role: 'title', content: say('title', 'content', words) }),
    text: (id: string, words: Bi | string, style: Block['style'] = {}): Block => ({ id: ORIGIN + id, type: 'text', content: say(id, 'content', typeof words === 'string' ? one(words) : words), style: { lineHeight: 1.7, ...style } }),
    heading: (id: string, words: string, style: Block['style'] = {}): Block => ({ id: ORIGIN + id, type: 'heading', level: 1, content: words, style }),
    rows: (id: string, lines: Array<[Bi, string]>, style: Block['style'] = {}): Block => ({
      id: ORIGIN + id, type: 'details', layout: 'rows', hideEmpty: true, style: { fontSize: 14, ...style },
      fields: lines.map(([label, value], i): DetailsField => ({ label: say(id, `fields.${i}.label`, label), value })),
    }),
    client: (words: Bi): Block => ({
      id: `${ORIGIN}client`, type: 'details', title: say('client', 'title', words), hideEmpty: true,
      fields: ['name', 'address', 'email'].map((part) => ({ label: '', value: `{{client.${part}}}` })),
    }),
    beside: (id: string, children: Block[]): Block => ({ id: ORIGIN + id, type: 'container', layout: 'row', gap: 32, style: { margin: { bottom: 20 } }, children }),
    sign: (who: Bi[], style: Block['style'] = { align: 'right' }): Block => ({ id: `${ORIGIN}sign`, type: 'signature', who: who.map((w, i) => say('sign', `who.${i}`, w)), style: { width: '45%', margin: { top: 40 }, ...style } }),
  };
}

const DATE: [Bi, string] = [{ en: 'Date', ar: 'التاريخ' }, '{{document.date}}'];

function pieces(key: string): { body: Block[]; ar: Record<string, string>; look: DocLook; landscape?: boolean } | undefined {
  const m = maker();
  const done = (look: DocLook, body: Block[], landscape?: boolean) => ({ body, ar: m.ar, look, landscape });
  switch (key) {
    case 'letter': return done('simple', [
      m.beside('people', [m.client({ en: 'To', ar: 'إلى' }), m.rows('facts', [DATE])]),
      m.title({ en: 'Subject: {{field.subject}}', ar: 'الموضوع: {{field.subject}}' }),
      m.text('greeting', { en: 'Dear {{client.name}},', ar: 'السادة/ {{client.name}} المحترمين،\nالسلام عليكم ورحمة الله وبركاته، وبعد:' }, { margin: { top: 12 } }),
      m.text('body', '{{document.notes}}', { margin: { top: 12 } }),
      m.text('closing', { en: 'Yours sincerely,', ar: 'وتفضلوا بقبول فائق الاحترام والتقدير،' }, { margin: { top: 12 } }),
      m.sign([{ en: 'Authorized signature', ar: 'المفوّض بالتوقيع' }]),
    ]);
    case 'memo': return done('simple', [
      m.title({ en: 'MEMORANDUM', ar: 'مذكرة داخلية' }),
      m.rows('facts', [
        [{ en: 'To', ar: 'إلى' }, '{{field.to}}'], [{ en: 'From', ar: 'من' }, '{{field.from}}'], DATE,
        [{ en: 'Subject', ar: 'الموضوع' }, '{{field.subject}}'],
      ], { margin: { bottom: 20 } }),
      m.text('body', '{{document.notes}}', { margin: { top: 12 } }),
      m.sign([{ en: 'Signature', ar: 'التوقيع' }]),
    ]);
    case 'appreciation':
    case 'completion': {
      const thanks = key === 'appreciation';
      const centre = { align: 'center' as const };
      return done('frame', [
        m.title(thanks ? { en: 'Certificate of Appreciation', ar: 'شهادة شكر وتقدير' } : { en: 'Certificate of Completion', ar: 'شهادة إتمام دورة' }),
        // Kept together, so the words stay as designed and only the boxes are filled in.
        { id: `${ORIGIN}words`, type: 'container', layout: 'stack', style: { margin: { top: 36 } }, children: [
          m.text('given', thanks
            ? { en: '{{company.name}} is pleased to present this certificate to', ar: 'تتقدم {{company.name}} بخالص الشكر والتقدير إلى' }
            : { en: '{{company.name}} certifies that', ar: 'تشهد {{company.name}} بأن' }, { ...centre, fontSize: 20 }),
          m.heading('name', '{{field.recipient}}', { ...centre, fontSize: 40, margin: { top: 28, bottom: 28 } }),
          m.text('reason', thanks
            ? { en: 'in appreciation of {{field.reason}}', ar: 'وذلك نظير {{field.reason}}' }
            : { en: 'has successfully completed: {{field.course}}', ar: 'قد أتمّ بنجاح: {{field.course}}' }, { ...centre, fontSize: 20 }),
          m.text('date', '{{document.date}}', { ...centre, fontSize: 14, color: '#64748b', margin: { top: 28 } }),
        ] },
        m.sign(thanks ? [{ en: 'General manager', ar: 'المدير العام' }] : [{ en: 'General manager', ar: 'المدير العام' }, { en: 'Trainer', ar: 'المدرّب' }], { align: 'center', margin: { top: 64 } }),
      ], true);
    }
    case 'statement': return done('simple', [
      // Printed in either language by itself.
      m.title({ en: 'ACCOUNT STATEMENT', ar: 'ACCOUNT STATEMENT' }),
      m.beside('people', [m.client({ en: 'Client', ar: 'العميل' }), m.rows('facts', [
        DATE, [{ en: 'From', ar: 'من تاريخ' }, '{{field.period_from}}'], [{ en: 'To', ar: 'إلى تاريخ' }, '{{field.period_to}}'],
      ])]),
      // Statements are filled in by hand: they have no lines to make a table of.
      m.rows('sums', [
        [{ en: 'Opening balance', ar: 'الرصيد السابق' }, '{{field.opening_balance}}'],
        [{ en: 'Invoices in the period', ar: 'فواتير الفترة' }, '{{field.invoiced}}'],
        [{ en: 'Payments received', ar: 'المدفوع' }, '{{field.paid}}'],
        [{ en: 'Balance due', ar: 'الرصيد المستحق' }, '{{field.balance}}'],
      ], { fontSize: 16, margin: { top: 8, bottom: 20 } }),
      m.text('body', '{{document.notes}}'),
      { id: `${ORIGIN}payment`, type: 'payment', style: { margin: { top: 20 } } },
      m.sign([{ en: 'Accounts', ar: 'الحسابات' }]),
    ]);
    default: return undefined;
  }
}

/** The agreements and letters of the documents chooser, with both languages on one sheet. */
function fromReady(key: StarterKey, language: DocLanguage): { body: Block[]; ar: Record<string, string>; fieldLabels?: Record<string, string> } {
  const [en, arabic] = (['en', 'ar'] as const).map((l) => buildStarter(key, l).doc);
  const ar: Record<string, string> = {};
  const compare = (a: Block[], b: Block[]): void => a.forEach((block, i) => {
    for (const path of textPaths(block)) if (getText(block, path) !== getText(b[i], path)) ar[wordKey(block.id, path)] = getText(b[i], path);
    if (block.type === 'container') compare(block.children, (b[i] as typeof block).children);
  });
  compare(en.body, arabic.body);
  // The company's own block takes the logo's place, so a letterhead is not printed over.
  return { body: en.body.filter((b) => b.type !== 'image'), ar, fieldLabels: (language === 'ar' ? arabic : en).fieldLabels };
}

/** A ready sheet to write on. `around` is the company's block and the header and footer pictures. */
export function buildSheetStarter(key: string, language: DocLanguage, template: Template, around: { before: Block[]; after: Block[] }): InvoiceDoc {
  const made = pieces(key);
  const ready = made ? undefined : fromReady(key as StarterKey, language);
  const { body, ar } = made ?? ready!;
  const primaryColor = template.primaryColor || '#111827';
  const doc: InvoiceDoc = {
    version: 1,
    // A letterhead is printed upright.
    page: { size: 'A4', orientation: made?.landscape && !template.letterheadImageUrl ? 'landscape' : 'portrait', margin: { top: 15, right: 15, bottom: 15, left: 15 } },
    theme: { fontFamily: 'inherit', primaryColor, accentColor: template.accentColor || primaryColor, textColor: '#0f172a' },
    direction: language === 'ar' ? 'rtl' : 'ltr',
    body: [...around.before, ...body, ...around.after],
    words: { ar },
    ...(ready?.fieldLabels && Object.keys(ready.fieldLabels).length ? { fieldLabels: ready.fieldLabels } : {}),
  };
  if (made) return { ...doc, look: made.look };
  const dressed = chooseLook(doc, 'formal');
  // The headings of the clauses follow the template's colour by themselves.
  const plain = (block: Block): Block => {
    if (block.type !== 'heading') return block;
    const { drawn: _drawn, style: { color: _colour, ...style } = {}, ...rest } = block;
    return { ...rest, ...(Object.keys(style).length ? { style } : {}) } as Block;
  };
  return { ...dressed, body: dressed.body.map(plain) };
}
