'use client';

/**
 * The month worked out, per person: present, absent, leave, late and early
 * (with what permissions excused), days to look at, hours. Fingerprint staff
 * from the device reports, field staff present on every working day. One
 * company or a whole group in one list.
 */
import * as React from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Download, FileUp, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useI18n } from '@/context/i18n-context';
import { fanOut, latest, type MissingCompany } from '@/lib/fan-out';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { getAttendanceImports, getAttendanceSummary, type AttendanceImport, type PersonMonth } from '@/services/hrService';
import { mergeMissing } from '../lib/open-companies';
import { hm, thisMonth } from '../lib/attendance-month';
import { useHrCompanies } from '../hooks/use-hr-companies';
import { DayRows } from './attendance-days';
import { DeviceImportDialog } from './device-import-dialog';

type Row = PersonMonth & { companyId: string };

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function MonthAttendance() {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { inTree, ids, idsKey, closed, wait, can, nameOf } = useHrCompanies('/hr/attendance');
  const [month, setMonth] = React.useState(thisMonth);
  const [rows, setRows] = React.useState<Row[]>([]);
  const [imports, setImports] = React.useState<Array<AttendanceImport & { companyId: string }>>([]);
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState('');
  const [attention, setAttention] = React.useState(false);
  const [openRow, setOpenRow] = React.useState<string | null>(null);
  const [importing, setImporting] = React.useState(false);
  const ticket = React.useRef(latest()).current;

  const load = React.useCallback(async () => {
    if (wait) return;
    const list = idsKey.split(',').filter(Boolean);
    const mine = ticket.next();
    setLoading(true);
    try {
      const [people, done] = await Promise.all([
        fanOut(list, async (id) => (await getAttendanceSummary(id, month)).people),
        fanOut(list, (id) => getAttendanceImports(id)),
      ]);
      if (!ticket.isCurrent(mine)) return;
      setRows(people.rows.sort((a, b) => a.name.localeCompare(b.name)));
      setImports(done.rows);
      setMissing(people.missing);
    } finally {
      if (ticket.isCurrent(mine)) setLoading(false);
    }
  }, [wait, idsKey, month, ticket]);
  React.useEffect(() => { void load(); }, [load]);

  const importIds = ids.filter((id) => can(id, 'hr.create'));
  const monthImports = imports.filter((i) => i.to >= `${month}-01` && i.from <= `${month}-31`);
  const needle = query.trim().toLowerCase();
  const needsLook = (r: Row) => r.totals.absent > 0 || r.totals.lateDays > 0 || r.totals.earlyDays > 0 || r.totals.needsReview > 0 || (r.mode === 'biometric' && !r.deviceId);
  const shown = rows
    .filter((r) => !needle || `${r.name} ${r.jobTitle ?? ''} ${r.deviceId ?? ''}`.toLowerCase().includes(needle))
    .filter((r) => !attention || needsLook(r));
  const noDevice = rows.filter((r) => r.mode === 'biometric' && !r.deviceId).length;

  const download = () => {
    const head = [tr('Employee', 'الموظف'), tr('Company', 'الشركة'), tr('Type', 'النوع'), tr('Device no.', 'رقم الجهاز'),
      tr('Working days', 'أيام العمل'), tr('Present', 'حاضر'), tr('Absent', 'غائب'), tr('Leave', 'إجازة'),
      tr('Late days', 'أيام التأخير'), tr('Late minutes', 'دقائق التأخير'), tr('Early days', 'أيام الانصراف المبكر'), tr('Early minutes', 'دقائق الانصراف المبكر'),
      tr('Excused', 'معفى'), tr('To review', 'للمراجعة'), tr('Hours worked', 'ساعات العمل')];
    const lines = rows.map((r) => [r.name, nameOf(r.companyId), r.mode === 'field' ? tr('Field', 'ميداني') : tr('Fingerprint', 'بصمة'), r.deviceId ?? '',
      r.totals.workDays, r.totals.present, r.totals.absent, r.totals.leave, r.totals.lateDays, r.totals.lateMinutes, r.totals.earlyDays, r.totals.earlyMinutes,
      r.totals.excusedDays, r.totals.needsReview, (r.totals.workedMinutes / 60).toFixed(2)]);
    const csv = `﻿${[head, ...lines].map((l) => l.map(csvCell).join(',')).join('\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-4">
      {inTree && <MissingCompanies missing={mergeMissing(closed, missing)} />}

      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
        <div className="grid gap-1.5">
          <Label htmlFor="attendance-month" className="text-xs">{tr('Month', 'الشهر')}</Label>
          <Input id="attendance-month" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-44" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="attendance-month-search" className="text-xs">{tr('Search', 'بحث')}</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input id="attendance-month-search" value={query} onChange={(e) => setQuery(e.target.value)} className="w-56 ps-8" placeholder={tr('Name, job or device no.', 'الاسم أو المسمى أو رقم الجهاز')} />
          </div>
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <Switch checked={attention} onCheckedChange={setAttention} />
          {tr('Needs attention only', 'ما يحتاج متابعة فقط')}
        </label>
        <div className="ms-auto flex flex-wrap gap-2">
          <Button variant="outline" onClick={download} disabled={!rows.length}><Download className="me-2 h-4 w-4" />{tr('Download', 'تنزيل')}</Button>
          {importIds.length > 0 && (
            <Button onClick={() => setImporting(true)}><FileUp className="me-2 h-4 w-4" />{tr('Import device file', 'استيراد ملف البصمة')}</Button>
          )}
        </div>
      </div>

      {!loading && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
          <span>
            {monthImports.length
              ? <>{tr('Device data', 'بيانات الجهاز')}: {monthImports.slice(0, 3).map((i) => `${i.from} → ${i.to}${inTree ? ` (${nameOf(i.companyId)})` : ''}`).join(' · ')}</>
              : tr('No device file imported for this month yet: fingerprint staff show "no data", not absent.', 'لم يُستورد ملف بصمة لهذا الشهر بعد: يظهر موظفو البصمة "بلا بيانات" لا غائبين.')}
          </span>
          {noDevice > 0 && (
            <span className="text-amber-700 dark:text-amber-400">
              <AlertTriangle className="me-1 inline h-4 w-4" />
              {tr(`${noDevice} fingerprint employees have no device number`, `${noDevice} من موظفي البصمة بلا رقم في الجهاز`)}
            </span>
          )}
        </div>
      )}

      {loading ? (
        <Skeleton className="h-64 w-full rounded-lg" />
      ) : shown.length === 0 ? (
        <p className="rounded-lg border border-dashed py-16 text-center text-sm text-muted-foreground">
          {rows.length === 0 ? tr('No employees.', 'لا يوجد موظفون.') : tr('No one matches.', 'لا أحد يطابق.')}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" />
                <TableHead>{tr('Employee', 'الموظف')}</TableHead>
                <TableHead className="text-end">{tr('Present', 'حاضر')}</TableHead>
                <TableHead className="text-end">{tr('Absent', 'غائب')}</TableHead>
                <TableHead className="text-end">{tr('Leave', 'إجازة')}</TableHead>
                <TableHead className="text-end">{tr('Late', 'تأخير')}</TableHead>
                <TableHead className="text-end">{tr('Early leave', 'انصراف مبكر')}</TableHead>
                <TableHead className="text-end">{tr('Excused', 'معفى')}</TableHead>
                <TableHead className="text-end">{tr('To review', 'للمراجعة')}</TableHead>
                <TableHead className="text-end">{tr('Hours', 'الساعات')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => {
                const key = `${r.companyId}:${r.employeeId}`;
                const isOpen = openRow === key;
                const t = r.totals;
                return (
                  <React.Fragment key={key}>
                    <TableRow className="cursor-pointer" onClick={() => setOpenRow(isOpen ? null : key)}>
                      <TableCell>
                        <button type="button" aria-expanded={isOpen} aria-label={tr(`Days of ${r.name}`, `أيام ${r.name}`)} className="text-muted-foreground">
                          {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4 rtl:rotate-180" />}
                        </button>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{r.name}</div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          {r.mode === 'field'
                            ? <Badge variant="secondary" className="text-[10px]">{tr('Field', 'ميداني')}</Badge>
                            : r.deviceId
                              ? <span className="font-mono">#{r.deviceId}</span>
                              : <span className="text-amber-700 dark:text-amber-400">{tr('No device number', 'بلا رقم جهاز')}</span>}
                          {r.jobTitle && <span>{r.jobTitle}</span>}
                        </div>
                        <CompanyLabel companyId={r.companyId} />
                      </TableCell>
                      <TableCell className="text-end tabular-nums">{t.present}<span className="text-muted-foreground">/{t.workDays}</span></TableCell>
                      <TableCell className={`text-end tabular-nums ${t.absent ? 'font-semibold text-rose-600 dark:text-rose-400' : ''}`}>{t.absent || '—'}</TableCell>
                      <TableCell className="text-end tabular-nums">{t.leave || '—'}</TableCell>
                      <TableCell className="text-end tabular-nums">{t.lateDays ? <>{t.lateDays} <span className="text-muted-foreground">· {hm(t.lateMinutes)}</span></> : '—'}</TableCell>
                      <TableCell className="text-end tabular-nums">{t.earlyDays ? <>{t.earlyDays} <span className="text-muted-foreground">· {hm(t.earlyMinutes)}</span></> : '—'}</TableCell>
                      <TableCell className="text-end tabular-nums">{t.excusedDays || '—'}</TableCell>
                      <TableCell className={`text-end tabular-nums ${t.needsReview ? 'text-amber-700 dark:text-amber-400' : ''}`}>{t.needsReview || '—'}</TableCell>
                      <TableCell className="text-end tabular-nums">{hm(t.workedMinutes)}</TableCell>
                    </TableRow>
                    {isOpen && (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={10} className="bg-muted/30 p-3">
                          <p className="mb-2 text-xs text-muted-foreground">
                            {tr('Hours', 'الدوام')}: {r.schedule.start}–{r.schedule.end}, {tr('break', 'استراحة')} {r.schedule.breakMinutes} {tr('min', 'د')}
                          </p>
                          <DayRows days={r.days} />
                        </TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <DeviceImportDialog open={importing} onOpenChange={setImporting} companyIds={importIds}
        onDone={(m) => { if (m && m !== month) setMonth(m); else void load(); }} />
    </div>
  );
}
