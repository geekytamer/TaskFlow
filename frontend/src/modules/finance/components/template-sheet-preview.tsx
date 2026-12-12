'use client';

import * as React from 'react';
import { useI18n } from '@/context/i18n-context';
import type { Company } from '@/modules/companies/types';
import type { InvoiceTemplate } from '../types';
import { DocRenderer } from '../doc/doc-renderer';
import { sampleDocument } from '../doc/sample-document';
import { templateToDoc } from '../doc/template-to-doc';
import type { DocLanguage } from '../doc/types';
import { sheetWidthPx, useSheetZoom } from '../doc/use-sheet-zoom';
import { templateFields, tokenName } from '../doc/tokens';
import { isInvoiceDoc } from '../doc/validation';
import { isWrittenKind } from '../doc/written-kinds';

/** The template as it prints, on a sample, at the width there is. */
export function TemplateSheetPreview({ template, company, currency, startIn, fill }: {
  template: InvoiceTemplate; company?: Company | null; currency: string;
  /** The language shown first; the interface's when omitted. */
  startIn?: DocLanguage;
  /** Take the height there is and scroll inside it. */
  fill?: boolean;
}) {
  const { language } = useI18n();
  const ar = language === 'ar';
  const tr = (en: string, arabic: string) => (ar ? arabic : en);
  const docType = template.docType ?? 'invoice';
  const quote = docType === 'quote';
  const doc = React.useMemo(() => (isInvoiceDoc(template.doc) ? template.doc : templateToDoc(template)), [template]);
  const [chosen, setPreviewLanguage] = React.useState<DocLanguage>(startIn ?? (ar ? 'ar' : 'en'));
  // A document written by hand is in the one language its template is in.
  const only: DocLanguage | undefined = isWrittenKind(docType) && doc.direction ? (doc.direction === 'rtl' ? 'ar' : 'en') : undefined;
  const previewLanguage = only ?? chosen;
  const [pricesOnly, setPricesOnly] = React.useState(false);
  const chip = (on: boolean) => `rounded-md border px-3 py-1 text-xs ${on ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted'}`;
  const sample = React.useMemo(() => {
    const made = sampleDocument(docType, previewLanguage, currency, { pricesOnly });
    if (!isWrittenKind(docType)) return made;
    // Every box of the template shows something: an example, or its name.
    const names = templateFields(doc).map((token) => [token, tokenName(token, docType, previewLanguage, doc.fieldLabels)]);
    return { ...made, fields: { ...Object.fromEntries(names), ...made.fields } };
  }, [doc, docType, previewLanguage, currency, pricesOnly]);
  // The sheet is drawn at its real size and shrunk to the space there is.
  const width = sheetWidthPx(doc.page);
  const { frame, zoom } = useSheetZoom(width);

  return (
    <div className={`min-w-0 ${fill ? 'flex h-full flex-col gap-2 p-3' : 'space-y-2'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{fill ? (isWrittenKind(docType) ? tr('This is how it prints (example data)', 'هكذا يُطبع (بيانات للمثال)') : tr('This is how the client gets it (example data)', 'هكذا يستلمها العميل (بيانات للمثال)')) : tr('Preview', 'المعاينة')}</span>
        {!only && <><button type="button" aria-pressed={previewLanguage === 'ar'} className={chip(previewLanguage === 'ar')} onClick={() => setPreviewLanguage('ar')}>عربي</button>
        <button type="button" aria-pressed={previewLanguage === 'en'} className={chip(previewLanguage === 'en')} onClick={() => setPreviewLanguage('en')}>English</button></>}
        {quote && <button type="button" aria-pressed={pricesOnly} className={chip(pricesOnly)} onClick={() => setPricesOnly((v) => !v)}>{tr('Prices only, no total', 'أسعار فقط بدون إجمالي')}</button>}
      </div>
      <div ref={frame} className={`overflow-auto rounded-lg border bg-muted/30 p-3 ${fill ? 'min-h-0 flex-1' : ''}`}>
        <div dir={previewLanguage === 'ar' ? 'rtl' : 'ltr'} style={{ zoom, width, marginInline: 'auto' }} data-easy-preview>
          <DocRenderer
            doc={doc}
            direction={previewLanguage === 'ar' ? 'rtl' : 'ltr'}
            invoice={sample.invoice}
            client={sample.client}
            company={company}
            fields={sample.fields}
            extras={sample.extras}
            template={template}
          />
        </div>
      </div>
    </div>
  );
}
