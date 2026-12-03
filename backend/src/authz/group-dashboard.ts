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
