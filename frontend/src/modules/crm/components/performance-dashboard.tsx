'use client';

import * as React from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { useCompanyCurrency } from '@/lib/currency';
import { useCompanyScope } from '@/context/company-scope-context';
import { latest, type MissingCompany } from '@/lib/fan-out';
import type { CurrencyTotal } from '@/lib/money-by-currency';
import { useShowCompanyColumn } from '@/modules/groups/components/company-cell';
import { CurrencyTotals } from '@/modules/groups/components/currency-totals';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useAcross } from '@/modules/groups/hooks/use-across';
import { useKnownCurrencyOf } from '@/modules/groups/hooks/use-currency-of';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { mergePeople, mergeSummaries, rankByCount, rankByMoney, type PersonMoneyKey } from '../lib/pipeline-merge';
import { SectionPageShell } from '@/modules/operations/components/section-page-shell';
import { SectionEmptyState } from '@/modules/operations/components/section-empty-state';
import { getCrmPerformance, getCrmDashboard, type EmployeePerformance, type CrmDashboardSummary } from '@/services/crmService';
import { TrendingUp, Users, AlertCircle, DollarSign } from 'lucide-react';

function StatCard({ label, value, sub, icon: Icon, color }: {
  label: string; value: React.ReactNode; sub?: string;
  icon: React.ElementType; color: string;
}) {
  return (
    <div className="rounded-lg border bg-card p-4 flex items-start gap-3">
      <div className={`p-2 rounded-lg ${color}`}>
        <Icon className="h-4 w-4" />
      </div>
      <div>
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-2xl font-bold mt-0.5">{value}</div>
        {sub && <div className="text-xs text-muted-foreground mt-0.5">{sub}</div>}
      </div>
    </div>
  );
}

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) return <span className="text-yellow-500 font-bold text-base">🥇</span>;
  if (rank === 2) return <span className="text-muted-foreground/70 font-bold text-base">🥈</span>;
  if (rank === 3) return <span className="text-amber-600 dark:text-amber-400 font-bold text-base">🥉</span>;
  return <span className="text-xs text-muted-foreground font-medium ps-1">#{rank}</span>;
}

type SortKey = 'wonRevenue' | 'wonDeals' | 'openLeads' | 'openOpportunityValue' | 'conversionRate' | 'commissionApproved' | 'collectedRevenue';

type PeriodPreset = 'all' | 'mtd' | 'qtd' | 'ytd' | 'last30' | 'last90';

function periodRange(preset: PeriodPreset): { from?: Date; to?: Date } {
  const now = new Date();
  if (preset === 'all') return {};
  if (preset === 'mtd') {
    return { from: new Date(now.getFullYear(), now.getMonth(), 1) };
  }
  if (preset === 'qtd') {
    const q = Math.floor(now.getMonth() / 3) * 3;
    return { from: new Date(now.getFullYear(), q, 1) };
  }
  if (preset === 'ytd') {
    return { from: new Date(now.getFullYear(), 0, 1) };
  }
  if (preset === 'last30') {
    return { from: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000) };
  }
  if (preset === 'last90') {
    return { from: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000) };
  }
  return {};
}

const MONEY_SORTS = new Set<SortKey>(['wonRevenue', 'openOpportunityValue', 'commissionApproved', 'collectedRevenue']);

/**
 * Sales performance. A group open whole shows one page: counts added across
 * its companies, money one figure per currency, and one leaderboard row per
 * person over every company they sell in.
 */
export function PerformanceDashboard() {
  const { selectedCompany } = useCompany();
  const { t, language } = useI18n();
  const { amount } = useCompanyCurrency();
  const { inTree, companyName } = useCompanyScope();
  const showCompanies = useShowCompanyColumn();
  const across = useAcross();
  const moduleSkip = useModuleSkip();
  const knownCurrencyOf = useKnownCurrencyOf();

  const [employees, setEmployees] = React.useState<Array<EmployeePerformance & { companyId: string }>>([]);
  const [summaries, setSummaries] = React.useState<Array<CrmDashboardSummary & { companyId: string }>>([]);
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [sortBy, setSortBy] = React.useState<SortKey>('wonRevenue');
  const [period, setPeriod] = React.useState<PeriodPreset>('all');
  const company = inTree ? null : summaries[0] ?? null;
  const tickets = React.useRef(latest());

  React.useEffect(() => {
    if (!selectedCompany) { setLoading(false); return; }
    const ticket = tickets.current.next();
    setLoading(true);
    const range = periodRange(period);
    // A group leaves out, without asking, companies where CRM is switched off.
    const skip = inTree ? moduleSkip('crm') : undefined;
    Promise.allSettled([
      across.read((id) => getCrmPerformance(id, range), skip),
      across.read(async (id) => [await getCrmDashboard(id)], skip),
    ]).then((results) => {
      if (!tickets.current.isCurrent(ticket)) return;
      if (results[0].status === 'fulfilled') setEmployees(results[0].value.rows);
      if (results[1].status === 'fulfilled') setSummaries(results[1].value.rows);
      const seen = new Set<string>();
      setMissing(results.flatMap((r) => (r.status === 'fulfilled' ? r.value.missing : []))
        .filter((m) => !seen.has(m.companyId) && seen.add(m.companyId)));
    }).finally(() => { if (tickets.current.isCurrent(ticket)) setLoading(false); });
  }, [selectedCompany, period, inTree, moduleSkip, across.read]);

  const ranked = React.useMemo(() =>
    [...employees].sort((a, b) => b[sortBy] - a[sortBy]),
    [employees, sortBy]
  );
  // A group: one row per person; money ranked currency by currency, never added across currencies.
  const group = inTree ? mergeSummaries(summaries, knownCurrencyOf) : null;
  const people = React.useMemo(() => {
    if (!inTree) return [];
    const merged = mergePeople(employees, knownCurrencyOf);
    if (MONEY_SORTS.has(sortBy)) return rankByMoney(merged, sortBy as PersonMoneyKey);
    return rankByCount(merged, sortBy as 'wonDeals' | 'openLeads' | 'conversionRate');
  }, [inTree, employees, knownCurrencyOf, sortBy]);
  const totalsView = (totals: CurrencyTotal[], className?: string) => (
    totals.length ? <span className={className}><CurrencyTotals totals={totals} /></span> : amount(0)
  );

  const SORT_OPTIONS: { key: SortKey; label: string }[] = [
    { key: 'wonRevenue', label: t('perf.sortRevenue') },
    { key: 'collectedRevenue', label: t('perf.sortCollected') },
    { key: 'wonDeals', label: t('perf.sortDeals') },
    { key: 'openLeads', label: t('perf.sortLeads') },
    { key: 'openOpportunityValue', label: t('perf.sortPipeline') },
    { key: 'conversionRate', label: t('perf.sortConversion') },
    { key: 'commissionApproved', label: t('perf.sortCommission') },
  ];

  const PERIOD_OPTIONS: { key: PeriodPreset; label: string }[] = [
    { key: 'all', label: t('perf.periodAll') },
    { key: 'mtd', label: t('perf.periodMtd') },
    { key: 'qtd', label: t('perf.periodQtd') },
    { key: 'ytd', label: t('perf.periodYtd') },
    { key: 'last30', label: t('perf.periodLast30') },
    { key: 'last90', label: t('perf.periodLast90') },
  ];

  return (
    <SectionPageShell title={t('perf.title')} description={t('perf.description')}>

      <MissingCompanies missing={missing} />

      {/* Company-level stats strip */}
      {loading ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-20" />)}
        </div>
      ) : group ? (summaries.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6" data-tutorial="perf-stats">
          <StatCard label={t('perf.totalRevenue')} value={totalsView(group.money.wonRevenue)}
            sub={`${group.counts.wonDeals} ${t('perf.dealsWon')}`} icon={DollarSign} color="bg-green-100 dark:bg-green-500/15 text-green-700 dark:text-green-300" />
          <StatCard label={t('perf.openPipeline')} value={totalsView(group.money.openOpportunityValue)}
            sub={`${group.counts.openOpportunities} ${t('perf.opportunities')}`} icon={TrendingUp} color="bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300" />
          <StatCard label={t('perf.openLeads')} value={group.counts.openLeads}
            sub={`${group.counts.activeClients} ${t('perf.clients')}`} icon={Users} color="bg-purple-100 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300" />
          <StatCard label={t('perf.overdueFollowups')} value={group.counts.overdueFollowups}
            sub={`${group.counts.openFollowups} ${t('perf.totalFollowups')}`} icon={AlertCircle} color="bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300" />
        </div>
      )) : company && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6" data-tutorial="perf-stats">
          <StatCard label={t('perf.totalRevenue')} value={amount(company.wonRevenue)}
            sub={`${company.wonDeals} ${t('perf.dealsWon')}`} icon={DollarSign} color="bg-green-100 dark:bg-green-500/15 text-green-700 dark:text-green-300" />
          <StatCard label={t('perf.openPipeline')} value={amount(company.openOpportunityValue)}
            sub={`${company.openOpportunities} ${t('perf.opportunities')}`} icon={TrendingUp} color="bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300" />
          <StatCard label={t('perf.openLeads')} value={company.openLeads}
            sub={`${company.activeClients} ${t('perf.clients')}`} icon={Users} color="bg-purple-100 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300" />
          <StatCard label={t('perf.overdueFollowups')} value={company.overdueFollowups}
            sub={`${company.openFollowups} ${t('perf.totalFollowups')}`} icon={AlertCircle} color="bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300" />
        </div>
      )}

      {/* Period selector */}
      <div className="flex flex-wrap gap-2 mb-3" data-tutorial="perf-period">
        <span className="text-xs text-muted-foreground self-center me-1">{t('perf.period')}</span>
        {PERIOD_OPTIONS.map((opt) => (
          <button
            key={opt.key}
            onClick={() => setPeriod(opt.key)}
            className={`px-3 py-1 rounded-full text-xs font-medium border transition-all ${
              period === opt.key
                ? 'bg-primary text-primary-foreground border-transparent'
                : 'bg-transparent border-muted-foreground/30 text-muted-foreground hover:border-muted-foreground'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Sort tabs */}
      <div className="flex flex-wrap gap-2 mb-4" data-tutorial="perf-sort">
        <span className="text-xs text-muted-foreground self-center me-1">{t('perf.rankBy')}</span>
        {SORT_OPTIONS.map(opt => (
          <button key={opt.key} onClick={() => setSortBy(opt.key)}
            className={`px-3 py-1 rounded-full text-xs font-medium border transition-all ${
              sortBy === opt.key
                ? 'bg-primary text-primary-foreground border-transparent'
                : 'bg-transparent border-muted-foreground/30 text-muted-foreground hover:border-muted-foreground'
            }`}>
            {opt.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-2">{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
      ) : inTree ? (people.length === 0 ? (
        <SectionEmptyState title={t('perf.emptyTitle')} description={t('perf.emptyDescription')} />
      ) : (
        <div className="overflow-x-auto">
        <Table data-tutorial="perf-leaderboard">
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">#</TableHead>
              <TableHead>{t('perf.employee')}</TableHead>
              <TableHead className="text-right">{t('perf.wonRevenue')}</TableHead>
              <TableHead className="text-right">{t('perf.collected')}</TableHead>
              <TableHead className="text-right">{t('perf.deals')}</TableHead>
              <TableHead className="text-right">{t('perf.pipeline')}</TableHead>
              <TableHead className="text-right">{t('perf.leads')}</TableHead>
              <TableHead className="text-right">{t('perf.conversion')}</TableHead>
              <TableHead className="text-right">{t('perf.followups')}</TableHead>
              <TableHead className="text-right">{t('perf.commission')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {people.map((p, i) => (
              <TableRow key={p.userId} className={i === 0 ? 'bg-yellow-50/40' : ''}>
                <TableCell><RankBadge rank={i + 1} /></TableCell>
                <TableCell>
                  <div className="font-medium">{p.userName}</div>
                  <div className="text-xs text-muted-foreground">{p.roles.join(' · ')}</div>
                  {showCompanies && (
                    <div className="text-xs text-muted-foreground">
                      {p.companyIds.map((id) => companyName(id)).join(language === 'ar' ? '، ' : ', ')}
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-right font-semibold text-green-700 dark:text-green-300">{totalsView(p.money.wonRevenue, 'inline-flex justify-end')}</TableCell>
                <TableCell className="text-right font-medium text-emerald-700 dark:text-emerald-300">{totalsView(p.money.collectedRevenue, 'inline-flex justify-end')}</TableCell>
                <TableCell className="text-right">
                  <span className="text-green-700 dark:text-green-300 font-medium">{p.counts.wonDeals}W</span>
                  {p.counts.lostDeals > 0 && <span className="text-red-500 text-xs ms-1">{p.counts.lostDeals}L</span>}
                </TableCell>
                <TableCell className="text-right text-sm">{totalsView(p.money.openOpportunityValue, 'inline-flex justify-end')}</TableCell>
                <TableCell className="text-right text-sm">{p.counts.openLeads}</TableCell>
                <TableCell className="text-right">
                  <span className={`text-sm font-medium ${p.conversionRate >= 50 ? 'text-green-600 dark:text-green-400' : p.conversionRate >= 25 ? 'text-orange-500' : 'text-muted-foreground'}`}>
                    {p.conversionRate}%
                  </span>
                </TableCell>
                <TableCell className="text-right">
                  <span className="text-sm">{p.counts.openFollowups}</span>
                  {p.counts.overdueFollowups > 0 && (
                    <Badge variant="destructive" className="ml-1 text-xs px-1 py-0">{p.counts.overdueFollowups} {t('perf.overdue')}</Badge>
                  )}
                </TableCell>
                <TableCell className="text-right text-sm">{totalsView(p.money.commissionApproved, 'inline-flex justify-end')}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>
      )) : ranked.length === 0 ? (
        <SectionEmptyState title={t('perf.emptyTitle')} description={t('perf.emptyDescription')} />
      ) : (
        <Table data-tutorial="perf-leaderboard">
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">#</TableHead>
              <TableHead>{t('perf.employee')}</TableHead>
              <TableHead className="text-right">{t('perf.wonRevenue')}</TableHead>
              <TableHead className="text-right">{t('perf.collected')}</TableHead>
              <TableHead className="text-right">{t('perf.deals')}</TableHead>
              <TableHead className="text-right">{t('perf.pipeline')}</TableHead>
              <TableHead className="text-right">{t('perf.leads')}</TableHead>
              <TableHead className="text-right">{t('perf.conversion')}</TableHead>
              <TableHead className="text-right">{t('perf.followups')}</TableHead>
              <TableHead className="text-right">{t('perf.commission')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ranked.map((emp, i) => (
              <TableRow key={emp.userId} className={i === 0 ? 'bg-yellow-50/40' : ''}>
                <TableCell><RankBadge rank={i + 1} /></TableCell>
                <TableCell>
                  <div className="font-medium">{emp.userName}</div>
                  <div className="text-xs text-muted-foreground">{emp.role}</div>
                </TableCell>
                <TableCell className="text-right font-semibold text-green-700 dark:text-green-300">{amount(emp.wonRevenue)}</TableCell>
                <TableCell className="text-right font-medium text-emerald-700 dark:text-emerald-300">{amount(emp.collectedRevenue || 0)}</TableCell>
                <TableCell className="text-right">
                  <span className="text-green-700 dark:text-green-300 font-medium">{emp.wonDeals}W</span>
                  {emp.lostDeals > 0 && <span className="text-red-500 text-xs ms-1">{emp.lostDeals}L</span>}
                </TableCell>
                <TableCell className="text-right text-sm">{amount(emp.openOpportunityValue)}</TableCell>
                <TableCell className="text-right text-sm">{emp.openLeads}</TableCell>
                <TableCell className="text-right">
                  <span className={`text-sm font-medium ${emp.conversionRate >= 50 ? 'text-green-600 dark:text-green-400' : emp.conversionRate >= 25 ? 'text-orange-500' : 'text-muted-foreground'}`}>
                    {emp.conversionRate}%
                  </span>
                </TableCell>
                <TableCell className="text-right">
                  <span className="text-sm">{emp.openFollowups}</span>
                  {emp.overdueFollowups > 0 && (
                    <Badge variant="destructive" className="ml-1 text-xs px-1 py-0">{emp.overdueFollowups} {t('perf.overdue')}</Badge>
                  )}
                </TableCell>
                <TableCell className="text-right text-sm">{amount(emp.commissionApproved)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </SectionPageShell>
  );
}
