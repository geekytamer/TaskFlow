/**
 * Follow-ups, campaigns and vendor requests of a whole group shown as one
 * page: each company's answer merged, never mixed up. Pure, so it is tested.
 */
import type { FollowupWorkload, FollowupWorkloadRow } from '@/services/crmService';

export interface WorkloadPart {
  companyId: string;
  row: FollowupWorkloadRow;
}

/** One person's load across companies, with each company's own share (to move it in that company). */
export type MergedWorkloadRow = FollowupWorkloadRow & { parts: WorkloadPart[] };

export interface MergedWorkload {
  totals: FollowupWorkload['totals'];
  byUser: MergedWorkloadRow[];
}

const earlier = (a?: Date, b?: Date): Date | undefined => {
  if (!a) return b;
  if (!b) return a;
  return a.getTime() <= b.getTime() ? a : b;
};

/**
 * Every company's workload as one: totals added, one row per person (the same
 * person in two companies is one row), unassigned work one row too. Busiest first.
 */
export function mergeWorkloads(parts: ReadonlyArray<{ companyId: string; workload: FollowupWorkload }>): MergedWorkload {
  const totals = { active: 0, overdue: 0, dueToday: 0, snoozed: 0, unassigned: 0 };
  const rows = new Map<string, MergedWorkloadRow>();
  for (const { companyId, workload } of parts) {
    totals.active += workload.totals.active;
    totals.overdue += workload.totals.overdue;
    totals.dueToday += workload.totals.dueToday;
    totals.snoozed += workload.totals.snoozed;
    totals.unassigned += workload.totals.unassigned;
    for (const row of workload.byUser) {
      const key = row.userId ?? '';
      const had = rows.get(key);
      if (!had) {
        rows.set(key, { ...row, parts: [{ companyId, row }] });
        continue;
      }
      had.open += row.open;
      had.overdue += row.overdue;
      had.dueToday += row.dueToday;
      had.snoozed += row.snoozed;
      had.oldestOverdueAt = earlier(had.oldestOverdueAt, row.oldestOverdueAt);
      had.parts.push({ companyId, row });
    }
  }
  const byUser = [...rows.values()].sort((a, b) => b.open - a.open || b.overdue - a.overdue);
  return { totals, byUser };
}

/** Lists merged by id, the first copy kept (a person who works in two companies is listed once). */
export function uniqueById<T extends { id: string }>(lists: ReadonlyArray<readonly T[]>): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const list of lists) {
    for (const item of list) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

/** The first reason any check gives to leave a company out, or null to ask it. */
export function firstReason<R>(...checks: Array<(companyId: string) => R | null>): (companyId: string) => R | null {
  return (companyId) => {
    for (const check of checks) {
      const reason = check(companyId);
      if (reason) return reason;
    }
    return null;
  };
}
