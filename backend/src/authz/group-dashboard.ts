import type { AuthedRequest } from '../routes/shared';
import type { RouteContext } from '../routes/context';
import type { UserRole } from '../types';
import { dashboardInsights } from '../dashboard/insights';
import { rollUpDashboard, type GroupCompany } from './holding-rollup';

/** Who the dashboard route lets in under the legacy engines (route-registry: dashboard.view, ALL). */
const DASHBOARD_ROLES: readonly UserRole[] = ['Admin', 'Manager', 'Accountant', 'Employee'];

/**
 * The dashboard of several companies at once, for a group. Each company is
 * built by the code that builds it alone, and only where this person may see
 * a company dashboard; every other company is named in `missing`, never
 * quietly left out of the totals. The caller decides which companies are in
 * play (a holding group, or a group company's tree, narrowed by a filter).
 */
export function groupDashboard(
  ctx: Pick<RouteContext, 'store' | 'allowsRule' | 'viewerOf' | 'accessibleCompanyIds'>,
  req: AuthedRequest,
  groupId: string,
  companyIds: readonly string[],
) {
  const { store, allowsRule, viewerOf } = ctx;
  const reachable = new Set(ctx.accessibleCompanyIds(req.user!));
  const parts: Array<{ company: GroupCompany; payload: ReturnType<typeof store.getDashboardPayload> }> = [];
  const missing: GroupCompany[] = [];
  for (const companyId of companyIds) {
    const company: GroupCompany = {
      id: companyId,
      name: store.getCompanyById(companyId)?.name ?? companyId,
      currencyCode: store.getCompanyFinanceSettings(companyId).currencyCode,
    };
    const open = reachable.has(companyId);
    const operations = open && allowsRule(req, companyId, 'DASHBOARD_OPERATIONS_READ');
    const finance = open && allowsRule(req, companyId, 'DASHBOARD_FINANCE_READ');
    // The personal variant is one person's own tasks; it says nothing about
    // a company, so a group roll-up leaves that company out.
    if (!operations && !finance) {
      missing.push(company);
      continue;
    }
    parts.push({
      company,
      payload: store.getDashboardPayload(companyId, {
        userId: req.user!.id,
        role: operations && finance ? 'Admin' : operations ? 'Manager' : 'Accountant',
        companyRole: store.authz.mainLegacyRole(req.user!.id, companyId),
        visibleTo: viewerOf(req),
      }),
    });
  }
  return rollUpDashboard(groupId, parts, missing);
}

/** `?companyIds=a,b` as a set, or null when absent: the filter only ever narrows. */
export const askedCompanyIds = (value: unknown): Set<string> | null =>
  typeof value === 'string' && value.trim()
    ? new Set(value.split(',').map((id) => id.trim()).filter(Boolean))
    : null;

type Insights = ReturnType<typeof dashboardInsights>;
interface Kpi { id: string; value: number | null; previous: number | null; format: string; spark?: number[]; sub?: { kind: string; value: number | null } }

/**
 * One person's own figures (their tasks finished, on time, by week) from
 * several companies, as one. Counts add up; the on-time share is weighted by
 * the tasks it was measured on, so a company with one task does not count as
 * much as one with forty.
 */
export function mergePersonalInsights(groupId: string, days: number, parts: Insights[]) {
  const kpis = new Map<string, { kpi: Kpi; weight: number; weightedValue: number; prevSum: number; prevCount: number }>();
  const throughput: Array<{ week: string; created: number; completed: number }> = [];
  for (const part of parts) {
    for (const kpi of (part.kpis ?? []) as Kpi[]) {
      const seen = kpis.get(kpi.id);
      const weight = kpi.format === 'percent' ? (kpi.sub?.value ?? 0) : 1;
      if (!seen) {
        kpis.set(kpi.id, {
          kpi: { ...kpi, spark: kpi.spark ? [...kpi.spark] : undefined, sub: kpi.sub ? { ...kpi.sub } : undefined },
          weight: kpi.value === null ? 0 : weight,
          weightedValue: kpi.value === null ? 0 : kpi.value * weight,
          prevSum: kpi.previous ?? 0,
          prevCount: kpi.previous === null ? 0 : 1,
        });
        continue;
      }
      if (kpi.format === 'percent') {
        if (kpi.value !== null) { seen.weight += weight; seen.weightedValue += kpi.value * weight; }
        if (kpi.previous !== null) { seen.prevSum += kpi.previous; seen.prevCount += 1; }
        if (seen.kpi.sub && kpi.sub) seen.kpi.sub.value = (seen.kpi.sub.value ?? 0) + (kpi.sub.value ?? 0);
      } else {
        seen.kpi.value = (seen.kpi.value ?? 0) + (kpi.value ?? 0);
        seen.kpi.previous = seen.kpi.previous === null && kpi.previous === null ? null : (seen.kpi.previous ?? 0) + (kpi.previous ?? 0);
        if (seen.kpi.spark && kpi.spark) seen.kpi.spark = seen.kpi.spark.map((v, i) => v + (kpi.spark![i] ?? 0));
      }
    }
    const weeks = (part.throughput ?? []) as typeof throughput;
    weeks.forEach((w, i) => {
      if (!throughput[i]) throughput[i] = { ...w };
      else { throughput[i].created += w.created; throughput[i].completed += w.completed; }
    });
  }
  const merged = [...kpis.values()].map(({ kpi, weight, weightedValue, prevSum, prevCount }) => kpi.format === 'percent'
    ? { ...kpi, value: weight > 0 ? Math.round(weightedValue / weight) : null, previous: prevCount ? Math.round(prevSum / prevCount) : null }
    : kpi);
  return {
    companyId: groupId,
    days,
    currency: parts[0]?.currency ?? 'USD',
    variant: 'Employee' as const,
    kpis: merged,
    ...(throughput.length ? { throughput } : {}),
  };
}

/**
 * "My work" across a group: the personal dashboard of every company in play
 * that this person may open a dashboard in (company access and dashboard.view,
 * as the single-company route asks), merged. It only ever holds the person's
 * own tasks, so it is shown to staff with no company-wide view anywhere, and
 * as a strip above the group overview to everyone else.
 */
export function groupMyWork(
  ctx: Pick<RouteContext, 'store' | 'allowsKey' | 'viewerOf' | 'accessibleCompanyIds'>,
  req: AuthedRequest,
  groupId: string,
  companyIds: readonly string[],
  days: number,
  nowMs = Date.now(),
) {
  const { store, allowsKey, viewerOf } = ctx;
  const userId = req.user!.id;
  const reachable = new Set(ctx.accessibleCompanyIds(req.user!));
  const parts: Array<{ company: GroupCompany; payload: ReturnType<typeof store.getDashboardPayload> }> = [];
  const insights: Insights[] = [];
  const missing: GroupCompany[] = [];
  for (const companyId of companyIds) {
    const company: GroupCompany = { id: companyId, name: store.getCompanyById(companyId)?.name ?? companyId };
    if (!reachable.has(companyId) || !allowsKey(req, companyId, 'dashboard.view', DASHBOARD_ROLES)) {
      missing.push(company);
      continue;
    }
    parts.push({
      company,
      payload: store.getDashboardPayload(companyId, {
        userId, role: 'Employee', companyRole: store.authz.mainLegacyRole(userId, companyId), visibleTo: viewerOf(req),
      }),
    });
    insights.push(dashboardInsights(store, companyId, { userId, variant: 'Employee' }, days, nowMs));
  }
  const rolled = rollUpDashboard(groupId, parts, missing);
  // The completion rate is taken again from the summed task split: averaging
  // it per company would count a company where the person has no task as 0%.
  const split = rolled.charts.find((c) => c.id === 'task-status')?.data[0]?.values ?? {};
  const tracked = (split.todo ?? 0) + (split.inProgress ?? 0) + (split.done ?? 0);
  const metrics = rolled.metrics.map((m) => m.id === 'completion-rate'
    ? { ...m, value: tracked ? Math.round(((split.done ?? 0) / tracked) * 100) : 0 }
    : m);
  return {
    companies: rolled.companies,
    missing,
    perCompany: rolled.perCompany,
    metrics,
    charts: rolled.charts,
    alerts: rolled.alerts,
    activity: rolled.activity,
    quickActions: rolled.quickActions,
    insights: mergePersonalInsights(groupId, days, insights),
  };
}

/**
 * A group's period figures (the company dashboard's insights) over every
 * company in play that reports to this person, as one. Money is added only
 * from companies in the group's own currency; the others are named in
 * `otherCurrency`, never converted or quietly summed. Counts add up, rates
 * are weighted by what they were measured on, lists are merged and ranked again.
 */
export function groupInsights(
  ctx: Pick<RouteContext, 'store' | 'allowsRule' | 'accessibleCompanyIds'>,
  req: AuthedRequest,
  groupId: string,
  companyIds: readonly string[],
  days: number,
  nowMs = Date.now(),
) {
  const { store, allowsRule } = ctx;
  const reachable = new Set(ctx.accessibleCompanyIds(req.user!));
  const currency = store.getCompanyFinanceSettings(groupId).currencyCode || 'USD';
  const parts: Array<{ data: Insights; sameCurrency: boolean }> = [];
  const otherCurrency: Array<{ id: string; name: string; currencyCode: string }> = [];
  let finance = false;
  let operations = false;
  for (const companyId of companyIds) {
    if (!reachable.has(companyId)) continue;
    const ops = allowsRule(req, companyId, 'DASHBOARD_OPERATIONS_READ');
    const fin = allowsRule(req, companyId, 'DASHBOARD_FINANCE_READ');
    if (!ops && !fin) continue;
    finance ||= fin;
    operations ||= ops;
    const variant: UserRole = ops && fin ? 'Admin' : ops ? 'Manager' : 'Accountant';
    const data = dashboardInsights(store, companyId, { userId: req.user!.id, variant }, days, nowMs);
    const code = store.getCompanyFinanceSettings(companyId).currencyCode || 'USD';
    const sameCurrency = code === currency;
    if (!sameCurrency) otherCurrency.push({ id: companyId, name: store.getCompanyById(companyId)?.name ?? companyId, currencyCode: code });
    parts.push({ data, sameCurrency });
  }

  type Row = Record<string, any>;
  const sumRows = <T extends Row>(lists: T[][], key: keyof T): T[] => {
    const out: T[] = [];
    for (const list of lists) list.forEach((row, i) => {
      if (!out[i]) { out[i] = { ...row }; return; }
      for (const [k, v] of Object.entries(row)) if (k !== key && typeof v === 'number') (out[i] as Row)[k] = r3((out[i] as Row)[k] + v);
    });
    return out;
  };
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  const pick = (list: typeof parts, field: string) => list.map((p) => (p.data as Row)[field]).filter(Array.isArray) as Row[][];
  const moneyParts = parts.filter((p) => p.sameCurrency);

  // KPIs: money only from the group's currency, counts from all, rates weighted.
  const kpis = new Map<string, Kpi & { w: number; wv: number; pw: number; pwv: number }>();
  for (const part of parts) {
    for (const kpi of ((part.data as Row).kpis ?? []) as Kpi[]) {
      if (kpi.format === 'currency' && !part.sameCurrency) continue;
      const seen = kpis.get(kpi.id);
      const weight = kpi.format === 'percent' ? (kpi.sub?.value ?? 0) : 1;
      if (!seen) {
        kpis.set(kpi.id, {
          ...kpi,
          spark: kpi.spark ? [...kpi.spark] : undefined,
          sub: kpi.sub ? { ...kpi.sub } : undefined,
          w: kpi.value === null ? 0 : weight, wv: kpi.value === null ? 0 : kpi.value * weight,
          pw: kpi.previous === null ? 0 : 1, pwv: kpi.previous ?? 0,
        });
        continue;
      }
      if (kpi.format === 'percent') {
        if (kpi.value !== null) { seen.w += weight; seen.wv += kpi.value * weight; }
        if (kpi.previous !== null) { seen.pw += 1; seen.pwv += kpi.previous; }
        if (seen.sub && kpi.sub) seen.sub.value = (seen.sub.value ?? 0) + (kpi.sub.value ?? 0);
      } else {
        seen.value = seen.value === null && kpi.value === null ? null : r3((seen.value ?? 0) + (kpi.value ?? 0));
        seen.previous = seen.previous === null && kpi.previous === null ? null : r3((seen.previous ?? 0) + (kpi.previous ?? 0));
        if (seen.spark && kpi.spark) seen.spark = seen.spark.map((v, i) => r3(v + (kpi.spark![i] ?? 0)));
        // Days-to-pay and win rate belong to one company; across several they are not shown.
        if (seen.sub && seen.sub.kind !== 'count') seen.sub = { ...seen.sub, value: null };
      }
    }
  }
  const merged = [...kpis.values()].map(({ w, wv, pw, pwv, ...kpi }) => kpi.format === 'percent'
    ? { ...kpi, value: w > 0 ? Math.round(wv / w) : null, previous: pw ? Math.round(pwv / pw) : null }
    : kpi);

  const result: Record<string, unknown> = {
    companyId: groupId,
    days,
    currency,
    variant: finance && operations ? 'Admin' : operations ? 'Manager' : finance ? 'Accountant' : 'Employee',
    kpis: merged,
    otherCurrency,
  };

  const cashflow = pick(moneyParts, 'cashflow');
  if (cashflow.length) result.cashflow = sumRows(cashflow, 'month');
  const forecasts = moneyParts.map((p) => (p.data as Row).forecast).filter(Boolean) as Row[];
  if (forecasts.length) {
    result.forecast = {
      weeks: sumRows(forecasts.map((f) => f.weeks as Row[]), 'from'),
      overdueIncoming: r3(forecasts.reduce((n, f) => n + f.overdueIncoming, 0)),
      overdueOutgoing: r3(forecasts.reduce((n, f) => n + f.overdueOutgoing, 0)),
    };
  }
  const clients = pick(moneyParts, 'topClients').flat();
  if (pick(moneyParts, 'topClients').length) {
    const byName = new Map<string, Row>();
    for (const c of clients) {
      const key = c.name || c.clientId;
      const seen = byName.get(key);
      if (seen) seen.billed = r3(seen.billed + c.billed); else byName.set(key, { ...c });
    }
    const total = [...byName.values()].reduce((n, c) => n + c.billed, 0);
    result.topClients = [...byName.values()].sort((a, b) => b.billed - a.billed).slice(0, 5)
      .map((c) => ({ ...c, share: total > 0 ? Math.round((c.billed / total) * 100) : 0 }));
  }
  // The pipeline mixes counts with money: counts from all, money from the group's currency.
  const pipelines = pick(parts, 'pipeline');
  if (pipelines.length) {
    const rows = sumRows(pick(moneyParts, 'pipeline').length ? pick(moneyParts, 'pipeline') : pipelines.map((l) => l.map((r) => ({ ...r, value: 0, weighted: 0 }))), 'stage');
    const counts = sumRows(pipelines, 'stage');
    result.pipeline = counts.map((row, i) => ({ stage: row.stage, count: row.count, value: rows[i]?.value ?? 0, weighted: rows[i]?.weighted ?? 0 }));
    result.staleDeals = parts.reduce((n, p) => n + (((p.data as Row).staleDeals as number) ?? 0), 0);
  }
  const throughput = pick(parts, 'throughput');
  if (throughput.length) result.throughput = sumRows(throughput, 'week');
  const teams = pick(parts, 'team').flat();
  if (pick(parts, 'team').length) {
    const byUser = new Map<string, Row>();
    for (const t of teams) {
      const seen = byUser.get(t.userId);
      if (seen) { seen.open += t.open; seen.overdue += t.overdue; } else byUser.set(t.userId, { ...t });
    }
    result.team = [...byUser.values()].sort((a, b) => b.overdue - a.overdue || b.open - a.open).slice(0, 8);
  }
  return result;
}
