'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import type { GroupMyWork } from '@/services/dashboardService';

/** The reader's own tasks across the group, above the overview of its companies. */
export function MyWorkStrip({ myWork }: { myWork: GroupMyWork }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const metric = (id: string) => myWork.payload.metrics.find((m) => m.id === id)?.value ?? 0;
  const done = myWork.insights?.kpis.find((k) => k.id === 'tasks-done')?.value ?? 0;
  const tiles = [
    { id: 'open', label: tr('Open', 'مفتوحة'), value: metric('open-tasks') },
    { id: 'overdue', label: tr('Overdue', 'متأخرة'), value: metric('overdue-tasks'), bad: true },
    { id: 'due', label: tr('Due this week', 'مستحقة هذا الأسبوع'), value: metric('due-soon') },
    { id: 'done', label: tr('Finished, 30 days', 'منجزة، 30 يوم'), value: done },
  ];
  return (
    <section aria-label={tr('My work', 'شغلي')} className="rounded-xl border bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <h2 className="text-sm font-semibold">{tr('My work', 'شغلي')}</h2>
        <dl className="flex flex-1 flex-wrap gap-x-6 gap-y-1">
          {tiles.map((tile) => (
            <div key={tile.id} className="flex items-baseline gap-1.5">
              <dt className="text-xs text-muted-foreground">{tile.label}</dt>
              <dd className={cn('text-base font-semibold tabular-nums', tile.bad && tile.value > 0 && 'text-amber-600 dark:text-amber-400')}>
                {tile.value}
              </dd>
            </div>
          ))}
        </dl>
        <Link href="/tasks" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
          {tr('My tasks', 'مهامي')}
          <ArrowRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
