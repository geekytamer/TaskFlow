'use client';

/** The invoices and supplier bills themselves, read from Finance, with the files on each one. */
import * as React from 'react';
import { FileText, Paperclip, Receipt } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { CurrencyAmount } from '@/lib/currency';
import { fanOut, type MissingCompany } from '@/lib/fan-out';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { downloadInvoicePdf, downloadRecordAttachment, downloadVendorBillPdf } from '@/services/financeService';
import {
  fetchFile, getFileText, getLibraryAgreements, getLibraryInvoices, type AgreementRow, type InvoiceFile, type InvoiceRow, type InvoiceTotal, type LibraryFilters,
} from '@/services/libraryService';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { PAYS, StateBadge, type Choice } from './library-badges';
import { FilterDates, FilterName, FilterSelect } from './library-filter';
import type { PreviewTarget } from './library-preview';

/** One company's rows, or every company of the open group, each row marked with its own. */
function useRows<T extends object>(scopeKey: string, load: (companyId: string) => Promise<T>) {
  const { inTree } = useCompanyScope();
  const skipOff = useModuleSkip();
  const skip = React.useMemo(() => skipOff('documents'), [skipOff]);
  const [state, setState] = React.useState<{ rows: Array<{ companyId: string; page: T }>; missing: MissingCompany[]; error?: string } | null>(null);
  const request = React.useRef(0);
  React.useEffect(() => {
    if (!scopeKey) return;
    const mine = ++request.current;
    (async () => {
      try {
        const answer = await fanOut(scopeKey.split(','), async (id) => [{ companyId: id, page: await load(id) }], { skip });
        if (mine === request.current) setState({ rows: answer.rows as Array<{ companyId: string; page: T }>, missing: answer.missing });
      } catch (error: any) {
        if (mine === request.current) setState({ rows: [], missing: [], error: error?.message ?? ' ' });
      }
    })();
  }, [scopeKey, load, skip]);
  return { state, mark: inTree };
}

const KINDS = [{ value: 'invoice', en: 'Client invoices', ar: 'فواتير العملاء' }, { value: 'bill', en: 'Supplier bills', ar: 'فواتير الموردين' }];

export function InvoiceList({ scopeKey, filters, change, search, clear, onPreview }: {
  scopeKey: string;
  filters: LibraryFilters;
  change: (next: LibraryFilters) => void;
  /** The library's search box, first in the row of filters. */
  search: React.ReactNode;
  /** The button that drops the filters, when there are any. */
  clear: React.ReactNode;
  onPreview: (target: PreviewTarget) => void;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { q, kind, pay, party, from, to } = filters;
  const load = React.useCallback((id: string) => getLibraryInvoices(id, { q, kind, pay, party, from, to }), [q, kind, pay, party, from, to]);
  const { state, mark } = useRows(scopeKey, load);
  const pages = state?.rows ?? [];
  const rows: InvoiceRow[] = pages.flatMap(({ companyId, page }) => page.rows.map((r) => ({ ...r, companyId: mark ? companyId : undefined })))
    .sort((a, b) => b.issuedOn.localeCompare(a.issuedOn));
  const parties = [...new Set(pages.flatMap((p) => p.page.parties))].sort((a, b) => a.localeCompare(b));
  const totals = new Map<string, InvoiceTotal>();
  for (const t of pages.flatMap((p) => p.page.totals)) {
    const known = totals.get(`${t.kind}:${t.currency}`);
    totals.set(`${t.kind}:${t.currency}`, known ? { ...known, amount: known.amount + t.amount, left: known.left + t.left } : t);
  }

  const openPdf = (r: InvoiceRow) => onPreview({
    key: `${r.kind}:${r.id}`, name: `${r.number} · ${r.party}`, mimeType: 'application/pdf', note: <StateBadge of={PAYS} value={r.state} />,
    load: () => fetchFile(`/${r.kind === 'invoice' ? 'invoices' : 'vendor-bills'}/${r.id}/pdf?lang=${language}`),
    download: () => { void (r.kind === 'invoice' ? downloadInvoicePdf : downloadVendorBillPdf)(r.id, r.number, language).catch(() => undefined); },
  });
  const openFile = (f: InvoiceFile) => {
    if (!f.hasContent) { if (f.url) window.open(f.url, '_blank', 'noopener,noreferrer'); return; }
    onPreview({
      key: f.id, name: f.name, mimeType: f.mimeType, load: () => fetchFile(`/record-attachments/${f.id}/content`),
      text: async () => (await getFileText(f)).text, download: () => { void downloadRecordAttachment(f.id, f.name).catch(() => undefined); },
    });
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
        {search}
        <FilterSelect value={kind} onChange={(v) => change({ kind: v, party: undefined })} options={KINDS} all={tr('Clients and suppliers', 'العملاء والموردون')} label={tr('Kind', 'النوع')} />
        <FilterSelect value={pay} onChange={(v) => change({ pay: v })} options={PAYS} all={tr('Any status', 'كل الحالات')} label={tr('Status', 'الحالة')} />
        <FilterName value={party} onChange={(v) => change({ party: v })} options={parties.map((p) => ({ value: p, label: p }))} all={tr('Any client or supplier', 'كل الأطراف')} />
        <FilterDates filters={filters} change={change} from={tr('Issued from', 'صدرت من تاريخ')} until={tr('Issued until', 'صدرت حتى تاريخ')} />
        {clear}
      </div>
      <MissingCompanies missing={state?.missing ?? []} />
      {totals.size > 0 && (
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          {[...totals.values()].map((t) => (
            <div key={`${t.kind}:${t.currency}`}>
              <dt className="text-xs text-muted-foreground">{t.kind === 'invoice' ? tr('Client invoices', 'فواتير العملاء') : tr('Supplier bills', 'فواتير الموردين')}</dt>
              <dd className="font-medium tabular-nums">
                <CurrencyAmount value={t.amount} currencyCode={t.currency} />
                {t.left > 0.0001 && <span className="ms-2 font-normal text-muted-foreground">{tr('left to pay', 'المتبقي')} <CurrencyAmount value={t.left} currencyCode={t.currency} /></span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {pages.some((p) => p.page.truncated) && <p className="text-xs text-muted-foreground">{tr('Showing the newest 500. The totals count all of them.', 'تظهر أحدث ٥٠٠ فاتورة. المجاميع تشمل الكل.')}</p>}
      {!state ? <Skeleton className="h-48 w-full rounded-lg" /> : !rows.length ? (
        <Empty title={state.error ? tr('Invoices could not be loaded', 'تعذّر تحميل الفواتير') : tr('No invoices match', 'لا توجد فواتير مطابقة')}
          hint={state.error?.trim() || tr('Invoices made in Finance show up here on their own.', 'الفواتير التي تُنشأ في المالية تظهر هنا تلقائياً.')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tr('Invoice', 'الفاتورة')}</TableHead>
                <TableHead className="max-md:hidden">{tr('Issued', 'الإصدار')}</TableHead>
                <TableHead className="max-md:hidden">{tr('Due', 'الاستحقاق')}</TableHead>
                <TableHead className="text-end">{tr('Amount', 'المبلغ')}</TableHead>
                <TableHead className="max-sm:hidden">{tr('Status', 'الحالة')}</TableHead>
                <TableHead className="max-md:hidden">{tr('Files', 'الملفات')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={`${r.kind}-${r.id}`}>
                  <TableCell className="sm:min-w-[12rem]">
                    <button type="button" onClick={() => openPdf(r)} className="flex items-center gap-2 text-start font-medium hover:underline">
                      <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /><bdi dir="ltr" className="whitespace-nowrap">{r.number}</bdi>
                    </button>
                    <div className="ms-6 text-xs text-muted-foreground">
                      <bdi>{r.party}</bdi>{r.ref && <> · <bdi dir="ltr">{r.ref}</bdi></>}
                      <span className="block">{r.kind === 'invoice' ? tr('Client invoice', 'فاتورة عميل') : tr('Supplier bill', 'فاتورة مورد')}</span>
                      {r.companyId && <CompanyLabel companyId={r.companyId} />}
                      <span className="tabular-nums md:hidden" dir="ltr">{r.issuedOn}</span>
                      <span className="mt-1 flex flex-wrap gap-1 md:hidden"><InvoiceFiles files={r.files} onOpen={openFile} /></span>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm tabular-nums max-md:hidden"><bdi dir="ltr">{r.issuedOn}</bdi></TableCell>
                  <TableCell className="whitespace-nowrap text-sm tabular-nums max-md:hidden"><bdi dir="ltr">{r.dueOn}</bdi></TableCell>
                  <TableCell className="whitespace-nowrap text-end align-top tabular-nums">
                    <CurrencyAmount value={r.amount} currencyCode={r.currency} />
                    {r.left > 0.0001 && r.left < r.amount - 0.0001 && <div className="text-xs text-muted-foreground">{tr('left', 'المتبقي')} <CurrencyAmount value={r.left} currencyCode={r.currency} /></div>}
                    <div className="mt-1 sm:hidden"><StateBadge of={PAYS} value={r.state} /></div>
                  </TableCell>
                  <TableCell className="max-sm:hidden"><StateBadge of={PAYS} value={r.state} /></TableCell>
                  <TableCell className="max-md:hidden"><div className="flex flex-wrap gap-1"><InvoiceFiles files={r.files} onOpen={openFile} /></div></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}

const InvoiceFiles = ({ files, onOpen }: { files: InvoiceFile[]; onOpen: (f: InvoiceFile) => void }) => (
  <>
    {files.map((f) => (
      <Button key={f.id} variant="ghost" size="sm" className="h-7 max-w-[11rem] px-2 text-xs" onClick={() => onOpen(f)} title={f.name}>
        <Paperclip className="me-1 h-3.5 w-3.5 shrink-0" aria-hidden /><bdi className="truncate">{f.name}</bdi>
      </Button>
    ))}
  </>
);

export function Empty({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="rounded-lg border border-dashed p-8 text-center">
      <p className="font-medium">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{hint}</p>
    </div>
  );
}

/** While searching every file: invoices with the same words, one press away. */
export function InvoiceMatches({ scopeKey, q, onOpen }: { scopeKey: string; q: string; onOpen: () => void }) {
  const { language } = useI18n();
  const load = React.useCallback((id: string) => getLibraryInvoices(id, { q }), [q]);
  const { state } = useRows(scopeKey, load);
  const total = state?.rows.reduce((n, r) => n + r.page.total, 0) ?? 0;
  if (!total) return null;
  return (
    <Button variant="outline" size="sm" onClick={onOpen}>
      <Receipt className="me-2 h-4 w-4" aria-hidden />
      {language === 'ar' ? `فواتير مطابقة: ${total}` : `Matching invoices: ${total}`}
    </Button>
  );
}

const AGREEMENTS: Array<Choice<AgreementRow['status']>> = [
  { value: 'accepted', en: 'Accepted', ar: 'مقبولة', tone: 'good' },
  { value: 'sent', en: 'Waiting for their answer', ar: 'بانتظار ردّهم', tone: 'wait' },
  { value: 'declined', en: 'Declined', ar: 'مرفوضة', tone: 'bad' },
];

/** Agreements sent to influencers from campaigns: opened on the page the influencer sees. */
export function AgreementList({ scopeKey, q, search }: { scopeKey: string; q?: string; search: React.ReactNode }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const load = React.useCallback((id: string) => getLibraryAgreements(id, q), [q]);
  const { state, mark } = useRows(scopeKey, load);
  const rows = (state?.rows ?? []).flatMap(({ companyId, page }) => page.map((r) => ({ ...r, companyId: mark ? companyId : undefined })));
  return (
    <>
      <div className="flex">{search}</div>
      <MissingCompanies missing={state?.missing ?? []} />
      {!state ? <Skeleton className="h-48 w-full rounded-lg" /> : !rows.length ? (
        <Empty title={tr('No agreements', 'لا توجد اتفاقيات')} hint={tr('Agreements sent from a campaign show up here.', 'الاتفاقيات التي تُرسل من الحملات تظهر هنا.')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tr('Influencer', 'المؤثر')}</TableHead>
                <TableHead>{tr('Campaign', 'الحملة')}</TableHead>
                <TableHead className="max-md:hidden">{tr('Sent', 'أُرسلت')}</TableHead>
                <TableHead className="max-md:hidden">{tr('Campaign ends', 'نهاية الحملة')}</TableHead>
                <TableHead>{tr('Status', 'الحالة')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <a href={`/agreement/${r.id}`} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline"><bdi>{r.party}</bdi></a>
                    {r.companyId && <CompanyLabel companyId={r.companyId} />}
                  </TableCell>
                  <TableCell className="text-sm"><bdi>{r.campaignName}</bdi></TableCell>
                  <TableCell className="whitespace-nowrap text-sm tabular-nums max-md:hidden"><bdi dir="ltr">{r.sentAt?.slice(0, 10)}</bdi></TableCell>
                  <TableCell className="whitespace-nowrap text-sm tabular-nums max-md:hidden"><bdi dir="ltr">{r.endsOn}</bdi></TableCell>
                  <TableCell><StateBadge of={AGREEMENTS} value={r.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
