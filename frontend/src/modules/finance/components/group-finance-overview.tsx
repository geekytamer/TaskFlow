'use client';

/** Finance of a whole group on one screen: totals per currency, then a line per company. */
import * as React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { issuingCompanies } from '@/lib/umbrella';
import { useI18n } from '@/context/i18n-context';
import { CurrencyAmount, normalizeCurrencyCode } from '@/lib/currency';
import { fanOut, latest, type MissingCompany } from '@/lib/fan-out';
import { cn } from '@/lib/utils';
import { CurrencyTotals } from '@/modules/groups/components/currency-totals';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { getCompanyFinanceSettings, getFinanceAging, getFinanceOverview } from '@/services/financeService';
import { useLiveRefresh } from '@/lib/live';
import { agingOf, metricOf, totalsOf, type CompanyFinance, type Metric } from '../lib/group-overview';

const load = async (companyId: string): Promise<CompanyFinance[]> => {
  // The currency is part of the answer: without it the company is left out, never counted in another currency.
  const [overview, aging, settings] = await Promise.all([getFinanceOverview(companyId), getFinanceAging(companyId), getCompanyFinanceSettings(companyId)]);
  return [{ companyId, currency: normalizeCurrencyCode(settings?.currencyCode), overview, receivables: aging.receivables ?? [], payables: aging.payables ?? [], group: aging.group ?? [] }];
};

export function GroupFinanceOverview() {
  const { companyIds, treeCompanyIds, companyName, setFilter } = useCompanyScope();
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [loaded, setRows] = React.useState<CompanyFinance[] | null>(null);
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const newest = React.useRef(latest());
  // A group with no register of its own holds no figures: it gets no row.
  const { companies } = useCompany();
  const legalIds = issuingCompanies(companyIds, companies, 'finance.view');
  const key = legalIds.join(',');

  const refresh = React.useCallback(async () => {
    const ticket = newest.current.next();
    const answer = await fanOut(key.split(',').filter(Boolean), load);
    if (!newest.current.isCurrent(ticket)) return;
    setRows(answer.rows);
    setMissing(answer.missing);
  }, [key]);
  React.useEffect(() => { void refresh(); }, [refresh]);
  useLiveRefresh(['invoices', 'payments', 'credit-notes', 'vendor-bills', 'expenses', 'journal'], () => void refresh());

  if (!loaded) return <Skeleton className="h-64 w-full rounded-lg" />;
  // While a new filter loads, only companies it keeps are shown.
  const rows = loaded.filter((c) => legalIds.includes(c.companyId));
  if (!rows.length) {
    return (
      <div className="space-y-3">
        <MissingCompanies missing={missing} />
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">{tr('No figures to show.', 'لا توجد أرقام للعرض.')}</p>
      </div>
    );
  }
  const inside = new Set(treeCompanyIds);
  const base = rows[0].currency;
  const cards: Array<[Metric, string]> = [
    ['owedToUs', tr('Owed to us', 'المستحق لنا')],
    ['weOwe', tr('We owe', 'المستحق علينا')],
    ['cash', tr('Cash and bank', 'النقد والبنك')],
    ['profit', tr('Profit this month', 'ربح هذا الشهر')],
    ['billed', tr('Billed this month', 'المفوتر هذا الشهر')],
    ['collected', tr('Collected this month', 'المحصّل هذا الشهر')],
    ['paidOut', tr('Paid to suppliers this month', 'المدفوع للموردين هذا الشهر')],
  ];
  const columns: Array<[Metric, string]> = [
    ['owedToUs', tr('Owed to us', 'لنا')], ['overdue', tr('Overdue', 'متأخر')], ['weOwe', tr('We owe', 'علينا')],
    ['sistersOweUs', tr('Sisters owe it', 'لها عند أخواتها')], ['weOweSisters', tr('It owes sisters', 'عليها لأخواتها')],
    ['cash', tr('Cash and bank', 'النقد والبنك')], ['profit', tr('Profit this month', 'ربح الشهر')],
  ];
  const buckets: Record<string, string> = {
    current: tr('Not due yet', 'لم يحن موعدها'), '1_30': tr('1–30 days late', 'متأخرة 1–30 يوماً'), '31_60': tr('31–60 days late', 'متأخرة 31–60 يوماً'),
    '61_90': tr('61–90 days late', 'متأخرة 61–90 يوماً'), over_90: tr('Over 90 days late', 'متأخرة أكثر من 90 يوماً'),
  };
  return (
    <div className="space-y-4">
      <MissingCompanies missing={missing} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([metric, label]) => (
          <Card key={metric}>
            <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle></CardHeader>
            <CardContent className="text-2xl font-bold tabular-nums">
              <CurrencyTotals totals={totalsOf(rows, metric, inside, base)} />
              {(metric === 'owedToUs' || metric === 'weOwe') && <p className="mt-1 text-xs font-normal text-muted-foreground">{tr('Outside our companies', 'من خارج شركاتنا')}</p>}
              {metric === 'profit' && rows.length > 1 && <p className="mt-1 text-xs font-normal text-muted-foreground">{tr("The companies' profits together, trade between them included", 'مجموع أرباح الشركات، ويشمل التعامل بينها')}</p>}
            </CardContent>
          </Card>
        ))}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tr('Between our companies', 'بين شركاتنا')}</CardTitle></CardHeader>
          <CardContent className="space-y-1 tabular-nums">
            {([['sistersOweUs', tr('Owed to them', 'لها')], ['weOweSisters', tr('Owed by them', 'عليها')]] as Array<[Metric, string]>).map(([m, label]) => (
              <div key={m} className="flex items-baseline justify-between gap-3"><span className="text-sm text-muted-foreground">{label}</span><span className="font-semibold"><CurrencyTotals totals={totalsOf(rows, m, inside, base)} /></span></div>
            ))}
            <p className="text-xs text-muted-foreground">{tr('Not in Owed to us, We owe, overdue or the ages below. It is in the month figures.', 'لا تدخل في لنا وعلينا والمتأخر وأعمار الديون. وتدخل في أرقام الشهر.')}</p>
          </CardContent>
        </Card>
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{tr('Company', 'الشركة')}</TableHead>
              {columns.map(([m, label]) => <TableHead key={m} className="whitespace-nowrap text-end">{label}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((c) => (
              <TableRow key={c.companyId}>
                <TableCell>
                  <button type="button" onClick={() => setFilter([c.companyId])} className="text-start font-medium hover:underline" title={tr('Show this company only', 'عرض هذه الشركة فقط')}>
                    <bdi>{companyName(c.companyId)}</bdi>
                  </button>
                </TableCell>
                {columns.map(([m]) => {
                  const value = metricOf(c, m, inside);
                  return (
                    <TableCell key={m} className={cn('whitespace-nowrap text-end tabular-nums', (m === 'profit' && value < 0) || (m === 'overdue' && value > 0) ? 'text-red-600 dark:text-red-400' : undefined)}>
                      <CurrencyAmount value={value} currencyCode={c.currency} />
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{tr('How late', 'أعمار الديون')}</CardTitle>
          <p className="text-sm text-muted-foreground">{tr('Without what our companies owe each other.', 'بدون ما بين شركاتنا.')}</p>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead /><TableHead className="text-end">{tr('Owed to us', 'لنا')}</TableHead><TableHead className="text-end">{tr('We owe', 'علينا')}</TableHead></TableRow></TableHeader>
            <TableBody>
              {agingOf(rows, inside, base).map((r) => (
                <TableRow key={r.bucket}>
                  <TableCell>{buckets[r.bucket]}</TableCell>
                  <TableCell className="text-end tabular-nums"><CurrencyTotals totals={r.receivables} className="justify-end" /></TableCell>
                  <TableCell className="text-end tabular-nums"><CurrencyTotals totals={r.payables} className="justify-end" /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
