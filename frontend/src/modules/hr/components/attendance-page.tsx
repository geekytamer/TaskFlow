'use client';

import * as React from 'react';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { usePermissions } from '@/context/permissions-context';
import { useToast } from '@/hooks/use-toast';
import {
  getEmployees, getAttendance, upsertAttendance, deleteAttendance,
  type Employee, type AttendanceRecord, type AttendanceStatus,
} from '@/services/hrService';
import { fanOut, latest, type MissingCompany } from '@/lib/fan-out';
import { issuingCompanies } from '@/lib/umbrella';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { mergeMissing, openCompanies } from '../lib/open-companies';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Search, X } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { attendanceTotals } from '../lib/my-hr';

const STATUSES: AttendanceStatus[] = ['present', 'absent', 'leave', 'holiday'];

/**
 * Attendance for one day, for one company or a whole group in one list. Each
 * person is recorded in the company they are registered in (their employee
 * record's), and each row is checked against that company's rights.
 */
export function AttendancePage() {
  const { selectedCompany, companies } = useCompany();
  const { inTree, companyIds } = useCompanyScope();
  const { language } = useI18n();
  const { toast } = useToast();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { accessOf, answered, loading: accessLoading } = useCompanyAccess();
  const own = usePermissions();
  const canIn = (companyId: string, key: string) => (inTree ? accessOf(companyId).can(key) : own.can(key));
  // The group with no register of its own has no staff: never read.
  const scopeKey = companyIds.join(',');
  const scopedIds = React.useMemo(
    () => issuingCompanies(inTree ? scopeKey.split(',').filter(Boolean) : selectedCompany ? [selectedCompany.id] : [], companies, 'hr.view'),
    [inTree, scopeKey, selectedCompany, companies],
  );
  // A company the person cannot open (a super admin outside it, a refusal, the module off) is named, never read, offered or counted.
  const { open: hrIds, closed } = React.useMemo(
    () => (inTree ? openCompanies(scopedIds, '/hr/attendance', answered, accessOf) : { open: scopedIds, closed: [] as MissingCompany[] }),
    [inTree, scopedIds, answered, accessOf],
  );
  // On a group, read once every company has answered, so no closed company is asked first.
  const accessWait = inTree && accessLoading;
  const hrKey = hrIds.join(',');

  const [date, setDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [query, setQuery] = React.useState('');
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [records, setRecords] = React.useState<Record<string, AttendanceRecord>>({});
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const [loading, setLoading] = React.useState(true);
  const ticket = React.useRef(latest()).current;

  const statusLabel: Record<AttendanceStatus, string> = {
    present: tr('Present', 'حاضر'),
    absent: tr('Absent', 'غائب'),
    leave: tr('Leave', 'إجازة'),
    holiday: tr('Holiday', 'عطلة'),
  };

  const load = React.useCallback(async () => {
    if (accessWait) return;
    const ids = hrKey.split(',').filter(Boolean);
    const mine = ticket.next();
    setLoading(true);
    try {
      // Only companies whose attendance can be read: a company that refuses it is named once.
      const recs = await fanOut(ids, (id) => getAttendance(id, { from: date, to: date }));
      const readable = ids.filter((id) => !recs.missing.some((m) => m.companyId === id));
      const emps = await fanOut(readable, (id) => getEmployees(id));
      if (!ticket.isCurrent(mine)) return;
      setEmployees(emps.rows.filter((e) => e.status === 'Active').sort((a, b) => a.name.localeCompare(b.name)));
      const map: Record<string, AttendanceRecord> = {};
      recs.rows.forEach((r) => { map[r.employeeId] = r; });
      setRecords(map);
      setMissing([...recs.missing, ...emps.missing]);
    } finally {
      if (ticket.isCurrent(mine)) setLoading(false);
    }
  }, [accessWait, hrKey, date, ticket]);

  React.useEffect(() => { void load(); }, [load]);

  const companyOf = (employeeId: string) => employees.find((e) => e.id === employeeId)?.companyId;

  const setStatus = async (employeeId: string, status: AttendanceStatus) => {
    const companyId = companyOf(employeeId);
    if (!companyId) return;
    const prev = records[employeeId];
    const hours = status === 'present' ? (prev?.hours || 8) : 0;
    // Optimistic.
    setRecords((p) => ({ ...p, [employeeId]: { ...(prev as any), employeeId, date, status, hours } }));
    try {
      // Recorded where the person is registered.
      const rec = await upsertAttendance(companyId, { employeeId, date, status, hours });
      setRecords((p) => ({ ...p, [employeeId]: rec }));
    } catch (e: any) {
      toast({ variant: 'destructive', title: tr('Error', 'خطأ'), description: e?.message });
      void load();
    }
  };

  const clearDay = async (employeeId: string) => {
    const rec = records[employeeId];
    if (!rec) return;
    try {
      await deleteAttendance(rec.id);
      setRecords((p) => { const next = { ...p }; delete next[employeeId]; return next; });
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not clear the day', 'تعذر مسح اليوم'), description: error?.message });
    }
  };

  const setHours = async (employeeId: string, hours: number) => {
    const companyId = companyOf(employeeId);
    if (!companyId) return;
    const status = records[employeeId]?.status || 'present';
    try {
      const rec = await upsertAttendance(companyId, { employeeId, date, status, hours });
      setRecords((p) => ({ ...p, [employeeId]: rec }));
    } catch (e: any) {
      toast({ variant: 'destructive', title: tr('Error', 'خطأ'), description: e?.message });
    }
  };

  const needle = query.trim().toLowerCase();
  const shown = needle ? employees.filter((e) => `${e.name} ${e.jobTitle ?? ''}`.toLowerCase().includes(needle)) : employees;
  const totals = attendanceTotals(employees.map((e) => records[e.id]).filter((r): r is AttendanceRecord => Boolean(r)));
  const unrecorded = employees.filter((e) => !records[e.id]).length;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold font-headline">{tr('Attendance', 'الحضور')}</h1>
        <p className="text-muted-foreground mt-1">
          {tr('Record daily attendance for your team.', 'سجّل الحضور اليومي لفريقك.')}
        </p>
      </div>

      {inTree && <MissingCompanies missing={mergeMissing(closed, missing)} />}

      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
        <div className="grid gap-1.5">
          <Label htmlFor="attendance-date" className="text-xs">{tr('Date', 'التاريخ')}</Label>
          <Input id="attendance-date" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-48" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="attendance-search" className="text-xs">{tr('Search', 'بحث')}</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input id="attendance-search" value={query} onChange={(e) => setQuery(e.target.value)} className="w-56 ps-8" placeholder={tr('Name or job title', 'الاسم أو المسمى')} />
          </div>
        </div>
        {!loading && employees.length > 0 && (
          <p className="ms-auto flex flex-wrap gap-3 text-sm text-muted-foreground tabular-nums">
            <span>{statusLabel.present}: <b className="text-foreground">{totals.present}</b></span>
            <span>{statusLabel.absent}: <b className="text-foreground">{totals.absent}</b></span>
            <span>{statusLabel.leave}: <b className="text-foreground">{totals.leave}</b></span>
            <span>{tr('Not recorded', 'غير مسجّل')}: <b className="text-foreground">{unrecorded}</b></span>
          </p>
        )}
      </div>

      {loading ? (
        <Skeleton className="h-64 w-full rounded-lg" />
      ) : shown.length === 0 ? (
        <p className="rounded-lg border border-dashed py-16 text-center text-sm text-muted-foreground">
          {employees.length === 0 ? tr('No active employees.', 'لا يوجد موظفون نشطون.') : tr('No one matches the search.', 'لا أحد يطابق البحث.')}
        </p>
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tr('Employee', 'الموظف')}</TableHead>
                <TableHead className="w-[200px]">{tr('Status', 'الحالة')}</TableHead>
                <TableHead className="w-[120px]">{tr('Hours', 'الساعات')}</TableHead>
                <TableHead className="w-[56px]"><span className="sr-only">{tr('Clear', 'مسح')}</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((e) => {
                const rec = records[e.id];
                const canRecord = canIn(e.companyId, 'hr.create');
                return (
                  <TableRow key={e.id}>
                    <TableCell>
                      <div className="font-medium">{e.name}</div>
                      {e.jobTitle && <div className="text-xs text-muted-foreground">{e.jobTitle}</div>}
                      <CompanyLabel companyId={e.companyId} />
                    </TableCell>
                    <TableCell>
                      <Select value={rec?.status || ''} disabled={!canRecord} onValueChange={(v) => setStatus(e.id, v as AttendanceStatus)}>
                        <SelectTrigger aria-label={tr(`Status of ${e.name}`, `حالة ${e.name}`)}><SelectValue placeholder={tr('Not recorded', 'غير مسجّل')} /></SelectTrigger>
                        <SelectContent>
                          {STATUSES.map((s) => (
                            <SelectItem key={s} value={s}>{statusLabel[s]}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell>
                      <Input
                        type="number" min={0} max={24}
                        aria-label={tr(`Hours of ${e.name}`, `ساعات ${e.name}`)}
                        value={rec?.hours ?? ''}
                        disabled={!canRecord || !rec || rec.status !== 'present'}
                        onChange={(ev) => setRecords((p) => ({ ...p, [e.id]: { ...(rec as any), hours: Number(ev.target.value) } }))}
                        onBlur={(ev) => rec && setHours(e.id, Number(ev.target.value))}
                        className="w-20"
                      />
                    </TableCell>
                    <TableCell className="text-end">
                      {rec && canIn(e.companyId, 'hr.delete') && (
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          title={tr('Clear this day', 'مسح هذا اليوم')} aria-label={tr(`Clear ${e.name}'s record for this day`, `مسح سجل ${e.name} لهذا اليوم`)}
                          onClick={() => clearDay(e.id)}>
                          <X className="h-4 w-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
