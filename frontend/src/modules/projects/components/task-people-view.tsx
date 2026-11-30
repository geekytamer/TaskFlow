'use client';

/** Everyone in view and the open tasks they hold, from every company of the group. */
import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useCompany } from '@/context/company-context';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import type { Task } from '../types';
import { tasksByPerson } from '../lib/task-scope';
import { OpenTask, usePlanningData, useTr } from './task-planning-views';

export function TaskPeopleView() {
  const { tr, locale } = useTr();
  const { tasks, names, reload } = usePlanningData();
  const { projects } = useCompany();
  // An archived project's tasks are put away, as in the list.
  const archived = React.useMemo(() => new Set(projects.filter((p) => p.status === 'Archived').map((p) => p.id)), [projects]);
  const [q, setQ] = React.useState('');
  const [open, setOpen] = React.useState<Task | null>(null);
  if (!tasks) return <Skeleton className="h-64 w-full" />;
  const nameOf = (id: string | null) => (id === null ? tr('Unassigned', 'غير مُسندة') : names.get(id) ?? tr('Someone else', 'شخص آخر'));
  const rows = tasksByPerson(tasks.filter((t) => !archived.has(t.projectId)), new Date()).filter((r) => nameOf(r.userId).toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="space-y-3">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Find a person', 'ابحث عن موظف')} aria-label={tr('Find a person', 'ابحث عن موظف')} className="max-w-xs" dir="auto" />
      {rows.length === 0 && <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">{tr('No open tasks.', 'لا توجد مهام مفتوحة.')}</p>}
      {rows.map((r) => (
        <details key={r.userId ?? 'none'} open={r.overdue > 0} className="group rounded-lg border">
          <summary className="flex cursor-pointer items-center gap-2 px-4 py-3">
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
            <bdi className="font-medium">{nameOf(r.userId)}</bdi>
            <span className="ms-auto text-sm tabular-nums text-muted-foreground">{tr(`${r.open.length} open`, `${r.open.length} مفتوحة`)}</span>
            {r.overdue > 0 && <Badge variant="destructive">{tr(`${r.overdue} overdue`, `${r.overdue} متأخرة`)}</Badge>}
          </summary>
          <ul className="divide-y border-t">
            {r.open.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => setOpen(t)} className="flex w-full items-center gap-3 px-4 py-2 text-start hover:bg-accent">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate"><bdi>{t.title}</bdi></span>
                    <CompanyLabel companyId={t.companyId} />
                  </span>
                  {t.dueDate && <span className="shrink-0 text-sm text-muted-foreground">{new Date(t.dueDate).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}</span>}
                </button>
              </li>
            ))}
          </ul>
        </details>
      ))}
      <OpenTask task={open} onClose={() => setOpen(null)} onChanged={reload} />
    </div>
  );
}
