'use client';

/** A person's days in a month, as worked out: what each day was, in and out, late, early. */
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useI18n } from '@/context/i18n-context';
import type { AttendanceDay, DayKind } from '@/services/hrService';
import { hm, WEEKDAYS } from '../lib/attendance-month';

const KIND_STYLE: Record<DayKind, string> = {
  present: 'border-emerald-200 text-emerald-700 dark:border-emerald-500/30 dark:text-emerald-300',
  absent: 'border-rose-200 text-rose-700 dark:border-rose-500/30 dark:text-rose-300',
  leave: 'border-sky-200 text-sky-700 dark:border-sky-500/30 dark:text-sky-300',
  holiday: 'border-violet-200 text-violet-700 dark:border-violet-500/30 dark:text-violet-300',
  off: '',
  nodata: 'text-muted-foreground',
  not_employed: 'text-muted-foreground',
};

export function DayRows({ days }: { days: AttendanceDay[] }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const kindText: Record<DayKind, string> = {
    present: tr('Present', 'حاضر'), absent: tr('Absent', 'غائب'), leave: tr('Leave', 'إجازة'), holiday: tr('Holiday', 'عطلة رسمية'),
    off: tr('Day off', 'يوم راحة'), nodata: tr('No data', 'بلا بيانات'), not_employed: tr('Not employed', 'غير معيّن'),
  };
  // Days off and days outside the employment say nothing unless worked.
  const shown = days.filter((d) => (d.kind !== 'off' && d.kind !== 'not_employed') || d.extraDay);
  if (!shown.length) return <p className="text-sm text-muted-foreground">{tr('Nothing to show.', 'لا شيء لعرضه.')}</p>;
  return (
    <div className="overflow-x-auto rounded-md border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{tr('Date', 'التاريخ')}</TableHead>
            <TableHead>{tr('Day', 'اليوم')}</TableHead>
            <TableHead>{tr('In', 'حضور')}</TableHead>
            <TableHead>{tr('Out', 'انصراف')}</TableHead>
            <TableHead className="text-end">{tr('Late', 'تأخير')}</TableHead>
            <TableHead className="text-end">{tr('Early', 'مبكر')}</TableHead>
            <TableHead className="text-end">{tr('Worked', 'العمل')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((d) => (
            <TableRow key={d.date}>
              <TableCell className="whitespace-nowrap tabular-nums">
                {d.date}
                <span className="ms-2 text-xs text-muted-foreground">{tr(...WEEKDAYS[new Date(`${d.date}T00:00:00Z`).getUTCDay()])}</span>
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap items-center gap-1">
                  <Badge variant="outline" className={KIND_STYLE[d.kind]}>{kindText[d.kind]}</Badge>
                  {d.extraDay && <Badge variant="secondary">{tr('Worked a day off', 'عمل في يوم راحة')}</Badge>}
                  {d.excused && <Badge variant="secondary">{tr('Permission', 'استئذان')}</Badge>}
                  {d.needsReview && !d.extraDay && <Badge variant="outline" className="border-amber-300 text-amber-700 dark:text-amber-300">{tr('One punch', 'بصمة واحدة')}</Badge>}
                </div>
                {(d.holiday || d.note) && <span className="block text-xs text-muted-foreground">{d.holiday ?? d.note}</span>}
              </TableCell>
              <TableCell className="tabular-nums">{d.firstIn ?? '—'}</TableCell>
              <TableCell className="tabular-nums">{d.lastOut ?? '—'}</TableCell>
              <TableCell className={`text-end tabular-nums ${d.lateMinutes ? 'text-rose-600 dark:text-rose-400' : ''}`}>{hm(d.lateMinutes)}</TableCell>
              <TableCell className={`text-end tabular-nums ${d.earlyMinutes ? 'text-rose-600 dark:text-rose-400' : ''}`}>{hm(d.earlyMinutes)}</TableCell>
              <TableCell className="text-end tabular-nums">{hm(d.workedMinutes)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
