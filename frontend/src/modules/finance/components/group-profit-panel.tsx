'use client';

/** Profit by company, and of the group after trade between its companies is taken out. */
import * as React from 'react';
import { format } from 'date-fns';
import { AlertTriangle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { issuingCompanies } from '@/lib/umbrella';
import { useI18n } from '@/context/i18n-context';
import { CurrencyAmount, formatCurrency, normalizeCurrencyCode } from '@/lib/currency';
import { fanOut, latest, type MissingCompany } from '@/lib/fan-out';
import { cn } from '@/lib/utils';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useLiveRefresh } from '@/lib/live';
import { getCompanyFinanceSettings, getProfitAndLossReport } from '@/services/financeService';
import { dayEnd, dayStart, differences, groupTotals, type CompanyProfit } from '../lib/group-profit';

/** What posts to the ledger. */
export const LEDGER_TOPICS = ['journal', 'journal-entries', 'invoices', 'payments', 'credit-notes', 'vendor-bills', 'payables', 'expenses', 'payroll-runs', 'deliveries', 'receipts', 'commissions', 'fixed-assets', 'finance'];

export function GroupProfitPanel() {
  const { companyIds, companyName, setFilter } = useCompanyScope();
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [from, setFrom] = React.useState(() => format(new Date(new Date().getFullYear(), 0, 1), 'yyyy-MM-dd'));
  const [to, setTo] = React.useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [loaded, setLoaded] = React.useState<CompanyProfit[] | null>(null);
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const newest = React.useRef(latest());
  // A group with no register of its own holds no figures: it gets no row.
  const { companies } = useCompany();
  const legalIds = issuingCompanies(companyIds, companies, 'finance.view');
  const key = legalIds.join(',');
  const badDates = !from || !to || to < from;

  const load = React.useCallback(() => {
    if (badDates) return;
    const ticket = newest.current.next();
    void fanOut(key.split(',').filter(Boolean), async (companyId): Promise<CompanyProfit[]> => {
      // The currency is part of the answer: without it the company is left out, never counted in another currency.
      const [report, settings] = await Promise.all([getProfitAndLossReport(companyId, { from: dayStart(from), to: dayEnd(to) }), getCompanyFinanceSettings(companyId)]);
      return report ? [{ companyId, currency: normalizeCurrencyCode(settings?.currencyCode), report }] : [];
    }).then((answer) => {
      if (!newest.current.isCurrent(ticket)) return;
      setLoaded(answer.rows);
      setMissing(answer.missing);
    });
  }, [key, from, to, badDates]);
  React.useEffect(() => { setLoaded(null); load(); }, [load]);
  useLiveRefresh(LEDGER_TOPICS, load);

  const rows = (loaded ?? []).filter((r) => legalIds.includes(r.companyId));
  const totals = groupTotals(rows);
  const { unmatched, goods, otherCurrency } = differences(rows);
  const cell = (value: number, currency: string, strong = false) => (
    <TableCell className={cn('whitespace-nowrap text-end tabular-nums', strong && 'font-semibold', value < 0 && 'text-red-600 dark:text-red-400')}>
      <CurrencyAmount value={value} currencyCode={currency} />
    </TableCell>
  );

  return (
    <Card>
      <CardHeader className="gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <CardTitle>{tr('Profit by company', 'الربح لكل شركة')}</CardTitle>
          <p className="text-sm text-muted-foreground">{tr('The group is what is left after trade between these companies is taken out.', 'المجموعة هي ما يبقى بعد استبعاد التعامل بين هذه الشركات.')}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <div className="space-y-1"><Label htmlFor="gp-from">{tr('From', 'من')}</Label><Input id="gp-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="gp-to">{tr('To', 'إلى')}</Label><Input id="gp-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <MissingCompanies missing={missing} />
        {badDates ? <p className="text-sm text-destructive">{tr('Choose a period that ends after it starts.', 'اختر فترة تنتهي بعد بدايتها.')}</p>
          : !loaded ? <Skeleton className="h-40 w-full rounded-lg" /> : (
            <>
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>{tr('Company', 'الشركة')}</TableHead>
                    <TableHead className="text-end">{tr('Revenue', 'الإيرادات')}</TableHead>
                    <TableHead className="text-end">{tr('Expenses', 'المصروفات')}</TableHead>
                    <TableHead className="text-end">{tr('Profit', 'الربح')}</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={r.companyId}>
                        <TableCell><button type="button" className="text-start font-medium hover:underline" onClick={() => setFilter([r.companyId])}><bdi>{companyName(r.companyId)}</bdi></button></TableCell>
                        {cell(r.report.totalRevenue, r.currency)}{cell(r.report.totalExpenses, r.currency)}{cell(r.report.netIncome, r.currency)}
                      </TableRow>
                    ))}
                    {rows.length === 0 && <TableRow><TableCell colSpan={4} className="h-20 text-center text-muted-foreground">{tr('No figures to show.', 'لا توجد أرقام للعرض.')}</TableCell></TableRow>}
                  </TableBody>
                  {rows.length > 1 && (
                    <TableFooter>
                      {totals.map((t) => (
                        <React.Fragment key={t.currency}>
                          {(t.insideRevenue !== 0 || t.insideExpenses !== 0) && (
                            <>
                              <TableRow><TableCell>{tr('Companies together', 'مجموع الشركات')}</TableCell>{cell(t.revenue, t.currency)}{cell(t.expenses, t.currency)}{cell(t.profit, t.currency)}</TableRow>
                              <TableRow><TableCell>{tr('Trade between them', 'التعامل بينها')}</TableCell>{cell(-t.insideRevenue, t.currency)}{cell(-t.insideExpenses, t.currency)}<TableCell /></TableRow>
                            </>
                          )}
                          <TableRow><TableCell className="font-semibold">{tr('Group', 'المجموعة')}</TableCell>{cell(t.groupRevenue, t.currency, true)}{cell(t.groupExpenses, t.currency, true)}
                            {t.insideStock ? <TableCell className="text-end font-semibold">{tr('Not known', 'غير معروف')}</TableCell> : cell(t.groupProfit, t.currency, true)}</TableRow>
                        </React.Fragment>
                      ))}
                    </TableFooter>
                  )}
                </Table>
              </div>
              {(unmatched.length > 0 || goods.length > 0 || otherCurrency.length > 0) && (
                <div role="note" className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
                  <p className="flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />{unmatched.length > 0
                    ? tr('The two sides do not agree yet, so the group profit may change.', 'الطرفان لم يتطابقا بعد، فقد يتغير ربح المجموعة.')
                    : tr('About the group figures', 'عن أرقام المجموعة')}</p>
                  <ul className="list-disc space-y-0.5 ps-6">
                    {unmatched.map((d) => (
                      <li key={`d:${d.sellerId}:${d.buyerId}`}>{tr(
                        `${companyName(d.sellerId)} sold ${formatCurrency(d.sold, d.currency)} to ${companyName(d.buyerId)}, whose books show ${formatCurrency(d.bought + d.stock, d.currency)}: ${formatCurrency(d.difference, d.currency)} apart.`,
                        `باعت ${companyName(d.sellerId)} إلى ${companyName(d.buyerId)} بمبلغ ${formatCurrency(d.sold, d.currency)}، ودفاترها تظهر ${formatCurrency(d.bought + d.stock, d.currency)}: الفرق ${formatCurrency(d.difference, d.currency)}.`,
                      )}</li>
                    ))}
                    {goods.map((d) => (
                      <li key={`g:${d.sellerId}:${d.buyerId}`}>{tr(
                        `${companyName(d.sellerId)} billed ${companyName(d.buyerId)} ${formatCurrency(d.stock, d.currency)} of goods in this period. Their cost is an expense only when sold on, so the group profit can't be worked out here.`,
                        `فوترت ${companyName(d.sellerId)} بضاعة لـ ${companyName(d.buyerId)} بمبلغ ${formatCurrency(d.stock, d.currency)} في هذه الفترة. تكلفتها تصير مصروفاً عند بيعها فقط، فلا يمكن حساب ربح المجموعة من هنا.`,
                      )}</li>
                    ))}
                    {otherCurrency.map((p) => <li key={`c:${p.sellerId}:${p.buyerId}`}>{tr(`${companyName(p.sellerId)} and ${companyName(p.buyerId)} keep books in different currencies: their trade is taken out of each currency on its own and can't be compared.`, `دفاتر ${companyName(p.sellerId)} و${companyName(p.buyerId)} بعملتين مختلفتين: يُستبعد تعاملهما من كل عملة وحدها ولا يمكن مقارنته.`)}</li>)}
                  </ul>
                </div>
              )}
            </>
          )}
      </CardContent>
    </Card>
  );
}
