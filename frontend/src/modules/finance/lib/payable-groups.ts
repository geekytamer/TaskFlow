import type { PendingPayable } from '@/services/financeService';

export interface PayableGroup<T> {
  key: string;
  companyId: string;
  sourceType: PendingPayable['sourceType'];
  sourceRoute: string;
  title: string;
  amount: number;
  rows: T[];
}

/** One line per campaign (or purchase order), biggest first. The route names the source, so two campaigns with one name stay apart. */
export function groupPayables<T extends PendingPayable & { companyId: string }>(rows: readonly T[]): PayableGroup<T>[] {
  const groups = new Map<string, PayableGroup<T>>();
  for (const row of rows) {
    const key = `${row.companyId}|${row.sourceRoute}`;
    const group = groups.get(key) ?? {
      key, companyId: row.companyId, sourceType: row.sourceType, sourceRoute: row.sourceRoute,
      title: row.sourceType === 'campaign_deliverable' ? row.sourceContext || row.sourceLabel : row.sourceLabel,
      amount: 0, rows: [],
    };
    group.rows.push(row);
    group.amount += row.amount;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.amount - a.amount);
}
