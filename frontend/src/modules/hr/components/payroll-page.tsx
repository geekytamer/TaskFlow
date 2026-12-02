'use client';

import * as React from 'react';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
  getPayrollRuns, createPayrollRun, deletePayrollRun, downloadWps, setPayrollRunStatus, WpsDownloadError,
  applyAttendancePay, refreshAttendancePay,
  type PayrollRun, type Payslip,
} from '@/services/hrService';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Card, CardContent, CardDescription, CardHeader, CardTitle,
} from '@/components/ui/card';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
  Collapsible, CollapsibleContent, CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Plus, Trash2, Download, ChevronRight, Wallet, RefreshCw, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePermissions } from '@/context/permissions-context';
import { HiddenValue } from '@/components/hidden-value';
import { ApprovalChip } from '@/modules/approvals/components/approval-chip';
import { useCompanyScope } from '@/context/company-scope-context';
import { fanOut, latest, type MissingCompany } from '@/lib/fan-out';
import { issuingCompanies } from '@/lib/umbrella';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { mergeMissing, openCompanies } from '../lib/open-companies';
import { companiesToRun } from '../lib/my-hr';
import { useApprovalStatuses } from '@/modules/approvals/hooks/use-approval-statuses';

function money(n: number) {
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * A payslip's attendance deduction: what attendance suggests (absent days,
 * late and early minutes) and what payroll applied. On a draft, payroll
 * types the amount it takes, or leaves it empty for none.
 */
function AttendanceCell({ slip, editable, onApply }: { slip: Payslip; editable: boolean; onApply: (amount: number | null) => Promise<void> }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [value, setValue] = React.useState(slip.attendanceApplied != null ? String(slip.attendanceApplied) : '');
  React.useEffect(() => { setValue(slip.attendanceApplied != null ? String(slip.attendanceApplied) : ''); }, [slip.attendanceApplied]);
  const d = slip.attendanceDetail;
  const why = d ? [
    d.absentDays ? tr(`${d.absentDays} absent day(s)`, `${d.absentDays} يوم غياب`) : '',
    d.lateMinutes ? tr(`${d.lateMinutes} min late`, `${d.lateMinutes} د تأخير`) : '',
    d.earlyMinutes ? tr(`${d.earlyMinutes} min early`, `${d.earlyMinutes} د انصراف مبكر`) : '',
  ].filter(Boolean).join(' · ') : '';
  const save = () => {
    const next = value.trim() === '' ? null : Number(value);
    if (next !== null && (!Number.isFinite(next) || next < 0)) return;
    if (next === (slip.attendanceApplied ?? null)) return;
    void onApply(next);
  };
  return (
    <div className="flex flex-col items-end gap-0.5">
      {editable ? (
        <Input type="number" min={0} step="0.001" className="h-8 w-28 text-end tabular-nums" value={value}
          aria-label={tr(`Attendance deduction for ${slip.employeeName}`, `خصم الحضور لـ ${slip.employeeName}`)}
          placeholder="0" onChange={(e) => setValue(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
      ) : (
        <span className="tabular-nums">{slip.attendanceApplied != null ? money(slip.attendanceApplied) : '—'}</span>
      )}
      {slip.attendanceSuggested != null && (
        <span className="text-xs text-muted-foreground" title={why || undefined}>
          {tr('Suggested', 'المقترح')} {money(slip.attendanceSuggested)}{why ? ` · ${why}` : ''}
        </span>
      )}
    </div>
  );
}

/** A run moves forward only: draft → approved (wages posted to the ledger) → paid. */
function RunCard({ run, onDelete, onChanged, approval, can }: { run: PayrollRun; onDelete: (id: string) => void; onChanged: () => void; approval?: React.ReactNode; can: (key: string) => boolean }) {
  const { language } = useI18n();
  const { toast } = useToast();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [open, setOpen] = React.useState(false);
  const [downloading, setDownloading] = React.useState(false);
  // A payslip figure the server left out (salary hidden from this role) says "Hidden".
  const pay = (n: number | null | undefined) => (n == null ? <HiddenValue /> : money(n));

  const confirm = useConfirm();
  const [moving, setMoving] = React.useState(false);
  const statusLabel = (status: PayrollRun['status']) =>
    ({ draft: tr('Draft', 'مسودة'), approved: tr('Approved', 'معتمد'), paid: tr('Paid', 'مدفوع') } as Record<string, string>)[status] ?? status;

  const move = async (status: PayrollRun['status']) => {
    if (!(await confirm({
      title: status === 'paid' ? tr('Mark this run as paid?', 'تحديد المسير كمدفوع؟') : tr('Approve this run?', 'اعتماد هذا المسير؟'),
      description: status === 'paid'
        ? tr('A paid run is final: it can no longer be changed or deleted.', 'المسير المدفوع نهائي: لا يمكن تغييره أو حذفه بعد ذلك.')
        : tr('Approving posts the wages to the ledger. A run cannot go back to draft.', 'الاعتماد يرحّل الرواتب إلى دفتر الأستاذ، ولا يمكن إرجاع المسير إلى مسودة.'),
      confirmText: status === 'paid' ? tr('Mark paid', 'تحديد كمدفوع') : tr('Approve', 'اعتماد'),
      cancelText: tr('Cancel', 'إلغاء'),
    }))) return;
    setMoving(true);
    try {
      await setPayrollRunStatus(run.id, status);
      onChanged();
    } catch (e: any) {
      toast({ variant: 'destructive', title: tr('Could not update the run', 'تعذر تحديث المسير'), description: e?.message });
    } finally {
      setMoving(false);
    }
  };

  const download = async () => {
    setDownloading(true);
    try { await downloadWps(run.id, run.period); }
    catch (e: any) {
      const problems = e instanceof WpsDownloadError ? e.problems : [];
      toast({
        variant: 'destructive',
        title: problems.length ? tr('The WPS file needs a few details first', 'يحتاج ملف حماية الأجور إلى بعض البيانات أولاً') : tr('Error', 'خطأ'),
        description: problems.length
          ? <ul className="mt-1 list-disc space-y-0.5 ps-4">{problems.map((p) => <li key={p} dir="auto">{p}</li>)}</ul>
          : e?.message,
      });
    }
    finally { setDownloading(false); }
  };

  // Attendance deductions: shown where the company suggests them, changed on a draft only.
  const hasAttendance = run.payslips.some((p) => p.attendanceSuggested != null || p.attendanceApplied != null);
  const editAttendance = run.status === 'draft' && can('payroll.edit') && run.payslips.every((p) => p.net != null);
  const [applying, setApplying] = React.useState(false);
  const attendance = async (fn: () => Promise<unknown>) => {
    setApplying(true);
    try { await fn(); onChanged(); }
    catch (e: any) { toast({ variant: 'destructive', title: tr('Could not change the deductions', 'تعذر تعديل الخصومات'), description: e?.message }); }
    finally { setApplying(false); }
  };

  return (
    <Card>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
          <CollapsibleTrigger className="flex items-center gap-3 text-start">
            <ChevronRight className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-90')} />
            <div>
              <CardTitle className="text-base">{run.period}<CompanyLabel companyId={run.companyId} className="ms-2 inline text-sm font-normal text-muted-foreground" /></CardTitle>
              <CardDescription>
                {run.payslips.length} {tr('employees', 'موظف')} · {tr('Net', 'الصافي')} {money(run.totalNet)}
              </CardDescription>
            </div>
          </CollapsibleTrigger>
          <div className="flex items-center gap-2">
            <Badge variant={run.status === 'paid' ? 'default' : 'secondary'}>{statusLabel(run.status)}</Badge>
            {approval}
            {run.status === 'draft' && can('payroll.edit') && (
              <Button size="sm" onClick={() => move('approved')} disabled={moving}>{tr('Approve', 'اعتماد')}</Button>
            )}
            {run.status === 'approved' && can('payroll.edit') && (
              <Button size="sm" onClick={() => move('paid')} disabled={moving}>{tr('Mark paid', 'تحديد كمدفوع')}</Button>
            )}
            {can('payroll.export') && (
              <Button variant="outline" size="sm" onClick={download} disabled={downloading}>
                <Download className="me-2 h-4 w-4" />{tr('WPS', 'ملف حماية الأجور')}
              </Button>
            )}
            {run.status !== 'paid' && can('payroll.delete') && (
              <Button variant="ghost" size="icon" aria-label={tr('Delete run', 'حذف المسير')} onClick={() => onDelete(run.id)}><Trash2 className="h-4 w-4" /></Button>
            )}
          </div>
        </CardHeader>
        <CollapsibleContent>
          <CardContent className="space-y-3">
            {editAttendance && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">{tr('Attendance deductions:', 'خصومات الحضور:')}</span>
                {hasAttendance && (
                  <Button size="sm" variant="outline" disabled={applying} onClick={() => attendance(() => applyAttendancePay(run.id, { all: 'suggested' }))}>
                    <Check className="me-1.5 h-4 w-4" />{tr('Apply the suggestions', 'تطبيق المقترح')}
                  </Button>
                )}
                {run.payslips.some((p) => p.attendanceApplied != null) && (
                  <Button size="sm" variant="ghost" disabled={applying} onClick={() => attendance(() => applyAttendancePay(run.id, { all: null }))}>
                    {tr('Clear', 'إلغاء الخصومات')}
                  </Button>
                )}
                <Button size="sm" variant="ghost" disabled={applying} onClick={() => attendance(() => refreshAttendancePay(run.id))}>
                  <RefreshCw className="me-1.5 h-4 w-4" />{tr('Work out again from attendance', 'إعادة الحساب من الحضور')}
                </Button>
              </div>
            )}
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tr('Employee', 'الموظف')}</TableHead>
                    <TableHead className="text-end">{tr('Basic', 'الأساسي')}</TableHead>
                    <TableHead className="text-end">{tr('Allowances', 'البدلات')}</TableHead>
                    {hasAttendance && <TableHead className="text-end">{tr('Attendance', 'خصم الحضور')}</TableHead>}
                    <TableHead className="text-end">{tr('Deductions', 'الاستقطاعات')}</TableHead>
                    <TableHead className="text-end">{tr('Net', 'الصافي')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {run.payslips.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium">{p.employeeName}</TableCell>
                      <TableCell className="text-end tabular-nums">{pay(p.basic)}</TableCell>
                      <TableCell className="text-end tabular-nums">{pay(p.allowances)}</TableCell>
                      {hasAttendance && (
                        <TableCell className="text-end">
                          <AttendanceCell slip={p} editable={editAttendance && !applying}
                            onApply={(amount) => attendance(() => applyAttendancePay(run.id, { payslips: [{ payslipId: p.id, amount }] }))} />
                        </TableCell>
                      )}
                      <TableCell className="text-end tabular-nums">{pay(p.deductions)}</TableCell>
                      <TableCell className="text-end tabular-nums font-semibold">{pay(p.net)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

/**
 * Payroll for one company, or for a whole group on one screen (wave 4). A run
 * stays per legal company: its own payslips, approval, ledger posting and WPS
 * file. "Run payroll" makes the period's run in every company the person may
 * run it in that has none yet; one company failing does not stop the others.
 */
export function PayrollPage() {
  const { selectedCompany, companies } = useCompany();
  const { inTree, companyIds, companyName } = useCompanyScope();
  const { language } = useI18n();
  const { toast } = useToast();
  const confirm = useConfirm();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { accessOf, answered, loading: accessLoading } = useCompanyAccess();
  const own = usePermissions();
  const canIn = React.useCallback(
    (companyId: string, key: string) => (inTree ? accessOf(companyId).can(key) : own.can(key)),
    [inTree, accessOf, own],
  );
  // The group with no register of its own pays no one: never read or offered.
  const scopeKey = companyIds.join(',');
  const scopedIds = React.useMemo(
    () => issuingCompanies(inTree ? scopeKey.split(',').filter(Boolean) : selectedCompany ? [selectedCompany.id] : [], companies, 'payroll.view'),
    [inTree, scopeKey, selectedCompany, companies],
  );
  // A company the person cannot open (a super admin outside it, a refusal, the module off) is named, never read, offered or counted.
  const { open: payIds, closed } = React.useMemo(
    () => (inTree ? openCompanies(scopedIds, '/hr/payroll', answered, accessOf) : { open: scopedIds, closed: [] as MissingCompany[] }),
    [inTree, scopedIds, answered, accessOf],
  );
  // On a group, read once every company has answered, so no closed company is asked first.
  const accessWait = inTree && accessLoading;
  const payKey = payIds.join(',');
  const createIds = payIds.filter((id) => canIn(id, 'payroll.create'));

  const [runs, setRuns] = React.useState<PayrollRun[]>([]);
  const approvalStatus = useApprovalStatuses('payroll_run', runs);
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [period, setPeriod] = React.useState(() => new Date().toISOString().slice(0, 7));
  const [running, setRunning] = React.useState(false);
  const ticket = React.useRef(latest()).current;

  const load = React.useCallback(async () => {
    if (accessWait) return;
    const ids = payKey.split(',').filter(Boolean);
    const mine = ticket.next();
    setLoading(true);
    try {
      const got = await fanOut(ids, (id) => getPayrollRuns(id));
      if (!ticket.isCurrent(mine)) return;
      setRuns(got.rows.sort((a, b) => b.period.localeCompare(a.period) || companyName(a.companyId).localeCompare(companyName(b.companyId))));
      setMissing(got.missing);
    } finally {
      if (ticket.isCurrent(mine)) setLoading(false);
    }
  }, [accessWait, payKey, ticket, companyName]);

  React.useEffect(() => { void load(); }, [load]);

  // Read companies only: one that refused its runs is named, not offered.
  const readable = payIds.filter((id) => !missing.some((m) => m.companyId === id));
  const toRun = companiesToRun(period, createIds.filter((id) => readable.includes(id)), runs);

  const run = async () => {
    if (toRun.length === 0) return;
    if (toRun.length > 1 && !(await confirm({
      title: tr(`Run payroll for ${period}?`, `تشغيل رواتب ${period}؟`),
      description: tr(`A separate run is made in each of: ${toRun.map(companyName).join(', ')}.`, `يُنشأ مسيّر منفصل في كل من: ${toRun.map(companyName).join('، ')}.`),
      confirmText: tr('Run payroll', 'تشغيل المسيّر'), cancelText: tr('Cancel', 'إلغاء'),
    }))) return;
    setRunning(true);
    const failed: Array<{ companyId: string; message: string }> = [];
    // One company at a time; a refusal in one does not stop the rest.
    for (const companyId of toRun) {
      try { await createPayrollRun(companyId, period); }
      catch (e: any) { failed.push({ companyId, message: e?.message || '' }); }
    }
    setRunning(false);
    await load();
    const made = toRun.length - failed.length;
    if (made > 0) toast({ title: made > 1 ? tr(`${made} payroll runs created`, `أُنشئ ${made} مسيّرات رواتب`) : tr('Payroll run created', 'تم إنشاء مسير الرواتب') });
    if (failed.length) {
      toast({
        variant: 'destructive',
        title: tr('Could not run payroll everywhere', 'تعذر تشغيل المسيّر في كل الشركات'),
        description: <ul className="mt-1 list-disc space-y-0.5 ps-4">{failed.map((f) => <li key={f.companyId}>{inTree ? `${companyName(f.companyId)}: ` : ''}{f.message || tr('Could not run payroll.', 'تعذر تشغيل مسير الرواتب.')}</li>)}</ul>,
      });
    }
  };

  const remove = async (id: string) => {
    const ok = await confirm({
      title: tr('Delete payroll run?', 'حذف مسير الرواتب؟'),
      description: tr('This removes the run and its payslips.', 'سيؤدي هذا إلى حذف المسير وقسائم الرواتب.'),
      confirmText: tr('Delete', 'حذف'),
    });
    if (!ok) return;
    try { await deletePayrollRun(id); void load(); }
    catch (e: any) { toast({ variant: 'destructive', title: tr('Error', 'خطأ'), description: e?.message }); }
  };

  const statusLabel = (status: PayrollRun['status']) =>
    ({ draft: tr('Draft', 'مسودة'), approved: tr('Approved', 'معتمد'), paid: tr('Paid', 'مدفوع') } as Record<string, string>)[status] ?? status;
  // The period across the group: each company's run, or that it has none yet.
  const periodRows = inTree && readable.length > 1 ? readable.map((companyId) => ({ companyId, run: runs.find((r) => r.companyId === companyId && r.period === period) })) : [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold font-headline">{tr('Payroll', 'الرواتب')}</h1>
        <p className="text-muted-foreground mt-1">
          {tr('Generate monthly payroll from employee salaries and export the WPS file.',
              'أنشئ مسير الرواتب الشهري من رواتب الموظفين وصدّر ملف حماية الأجور (WPS).')}
        </p>
      </div>

      {inTree && <MissingCompanies missing={mergeMissing(closed, missing)} />}

      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
        <div className="grid gap-1.5">
          <Label htmlFor="payroll-period" className="text-xs">{tr('Pay period', 'فترة الدفع')}</Label>
          <Input id="payroll-period" type="month" value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} className="w-48" />
        </div>
        {createIds.length > 0 && (
          <Button data-tutorial="payroll-run" onClick={run} disabled={running || loading || toRun.length === 0}>
            <Plus className="me-2 h-4 w-4" />
            {running ? tr('Running…', 'جارٍ التشغيل…')
              : inTree && toRun.length > 1 ? tr(`Run payroll (${toRun.length} companies)`, `تشغيل المسيّر (${toRun.length} شركات)`)
              : tr('Run payroll', 'تشغيل مسير الرواتب')}
          </Button>
        )}
        {createIds.length > 0 && !loading && toRun.length === 0 && (
          <p className="text-sm text-muted-foreground">{tr('This period has already been run.', 'تم تشغيل هذه الفترة بالفعل.')}</p>
        )}
      </div>

      {periodRows.length > 0 && !loading && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{tr(`${period} by company`, `${period} حسب الشركة`)}</CardTitle>
            <CardDescription>{tr('Each company pays its own registered staff, with its own approval and WPS file.', 'كل شركة تدفع لموظفيها المسجّلين فيها، بموافقتها وملف حماية أجورها.')}</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tr('Company', 'الشركة')}</TableHead>
                  <TableHead>{tr('Status', 'الحالة')}</TableHead>
                  <TableHead className="text-end">{tr('Employees', 'الموظفون')}</TableHead>
                  <TableHead className="text-end">{tr('Net', 'الصافي')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {periodRows.map(({ companyId, run: r }) => (
                  <TableRow key={companyId}>
                    <TableCell className="font-medium">{companyName(companyId)}</TableCell>
                    <TableCell>{r ? <Badge variant={r.status === 'paid' ? 'default' : 'secondary'}>{statusLabel(r.status)}</Badge> : <span className="text-muted-foreground">{tr('Not run yet', 'لم يُشغّل بعد')}</span>}</TableCell>
                    <TableCell className="text-end tabular-nums">{r ? r.payslips.length : '—'}</TableCell>
                    <TableCell className="text-end tabular-nums">{r ? money(r.totalNet) : '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* A reload after a change keeps the runs on screen (an open run stays open). */}
      {loading && runs.length === 0 ? (
        <Skeleton className="h-40 w-full rounded-lg" />
      ) : runs.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-16 text-center">
          <Wallet className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {tr('No payroll runs yet. Add salaries to employees, then run payroll.',
                'لا توجد مسيرات رواتب بعد. أضف الرواتب للموظفين ثم شغّل المسير.')}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {runs.map((r) => (
            <RunCard
              key={r.id}
              run={r}
              can={(key) => canIn(r.companyId, key)}
              onDelete={remove}
              onChanged={() => { void load(); }}
              approval={<ApprovalChip docType="payroll_run" row={approvalStatus.statusOf(r.id)} onChanged={() => { void load(); }} />}
            />
          ))}
        </div>
      )}
    </div>
  );
}
