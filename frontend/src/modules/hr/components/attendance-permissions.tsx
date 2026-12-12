'use client';

/**
 * Permissions to arrive late or leave early. Employees ask for their own (My
 * HR); HR can record one for someone. Where the company has an approval
 * policy for permissions, it is decided in Approvals (line manager, then HR);
 * otherwise HR decides here. Approved, the late or early minutes it covers are
 * not counted.
 */
import * as React from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import { useReasonPrompt } from '@/components/ui/reason-dialog';
import { ApprovalChip } from '@/modules/approvals/components/approval-chip';
import { useApprovalStatuses } from '@/modules/approvals/hooks/use-approval-statuses';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useI18n } from '@/context/i18n-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { useToast } from '@/hooks/use-toast';
import { fanOut, latest, type MissingCompany } from '@/lib/fan-out';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import {
  createAttendancePermission, deleteAttendancePermission, getAttendancePermissions, getEmployees, setAttendancePermissionStatus,
  type AttendancePermission, type Employee, type LeaveRequestStatus, type PermissionKind,
} from '@/services/hrService';
import { mergeMissing } from '../lib/open-companies';
import { thisMonth } from '../lib/attendance-month';
import { useHrCompanies } from '../hooks/use-hr-companies';

type Row = AttendancePermission & { companyId: string };

export const PERMISSION_STATUS: Record<LeaveRequestStatus, [string, string]> = {
  Pending: ['Waiting for approval', 'بانتظار الموافقة'],
  Approved: ['Approved', 'معتمد'],
  Rejected: ['Rejected', 'مرفوض'],
  Cancelled: ['Cancelled', 'ملغى'],
};

export function AttendancePermissions() {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const reasonPrompt = useReasonPrompt(tr);
  const { toast } = useToast();
  const confirm = useConfirm();
  const { companyName } = useCompanyScope();
  const { inTree, ids, idsKey, closed, wait, can } = useHrCompanies('/hr/attendance');
  const [month, setMonth] = React.useState(thisMonth);
  const [status, setStatus] = React.useState<'all' | LeaveRequestStatus>('Pending');
  const [rows, setRows] = React.useState<Row[]>([]);
  // Under an approval chain the decision is the chain's: manager, then HR (who may decide alone).
  const approvalStatus = useApprovalStatuses('attendance_permission', rows);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [adding, setAdding] = React.useState(false);
  const [form, setForm] = React.useState({ employeeKey: '', date: '', kind: 'late' as PermissionKind, time: '', reason: '' });
  const [saving, setSaving] = React.useState(false);
  const ticket = React.useRef(latest()).current;

  const load = React.useCallback(async () => {
    if (wait) return;
    const list = idsKey.split(',').filter(Boolean);
    const mine = ticket.next();
    setLoading(true);
    try {
      const [y, m] = month.split('-').map(Number);
      const to = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
      const [perms, emps] = await Promise.all([
        fanOut(list, (id) => getAttendancePermissions(id, { status: status === 'all' ? undefined : status, from: `${month}-01`, to })),
        fanOut(list, (id) => getEmployees(id)),
      ]);
      if (!ticket.isCurrent(mine)) return;
      setRows(perms.rows);
      setEmployees(emps.rows.filter((e) => e.status !== 'Terminated').sort((a, b) => a.name.localeCompare(b.name)));
      setMissing(perms.missing);
    } finally {
      if (ticket.isCurrent(mine)) setLoading(false);
    }
  }, [wait, idsKey, month, status, ticket]);
  React.useEffect(() => { void load(); }, [load]);

  const nameOf = (id: string) => employees.find((e) => e.id === id)?.name ?? '—';
  const kindText = (k: PermissionKind, time: string) => (k === 'late' ? tr(`Late, arriving by ${time}`, `تأخير، الحضور حتى ${time}`) : tr(`Early, leaving from ${time}`, `انصراف مبكر من ${time}`));
  const addable = employees.filter((e) => can(e.companyId, 'hr.create'));

  const decide = async (row: Row, next: LeaveRequestStatus) => {
    let note: string | undefined;
    if (next === 'Rejected') {
      const why = await reasonPrompt.ask(tr('Reject this permission', 'رفض الاستئذان'));
      if (!why) return;
      note = why;
    }
    try {
      await setAttendancePermissionStatus(row.id, next, note);
      void load();
    } catch (e: any) {
      const viaApprovals = e?.details?.code === 'APPROVAL_PENDING';
      toast({
        variant: 'destructive',
        title: viaApprovals ? tr('Decided in Approvals', 'يُبتّ فيه من الموافقات') : tr('Could not save', 'تعذر الحفظ'),
        description: viaApprovals ? tr('This company sends permissions for approval: the line manager, then HR, decide it in Approvals.', 'هذه الشركة ترسل الاستئذانات للموافقة: يبتّ فيها المسؤول المباشر ثم الموارد البشرية من صفحة الموافقات.') : e?.message,
      });
    }
  };

  const remove = async (row: Row) => {
    const ok = await confirm({ title: tr('Delete this permission?', 'حذف هذا الاستئذان؟'), confirmText: tr('Delete', 'حذف'), destructive: true });
    if (!ok) return;
    try { await deleteAttendancePermission(row.id); void load(); }
    catch (e: any) { toast({ variant: 'destructive', title: tr('Could not delete', 'تعذر الحذف'), description: e?.message }); }
  };

  const save = async () => {
    const employee = employees.find((e) => `${e.companyId}:${e.id}` === form.employeeKey);
    if (!employee || !form.date || !form.time) return;
    setSaving(true);
    try {
      await createAttendancePermission(employee.companyId, { employeeId: employee.id, date: form.date, kind: form.kind, time: form.time, reason: form.reason.trim() || undefined });
      setAdding(false);
      toast({ title: tr('Permission recorded', 'تم تسجيل الاستئذان') });
      void load();
    } catch (e: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذر الحفظ'), description: e?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {inTree && <MissingCompanies missing={mergeMissing(closed, missing)} />}
      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
        <div className="grid gap-1.5">
          <Label htmlFor="permissions-month" className="text-xs">{tr('Month', 'الشهر')}</Label>
          <Input id="permissions-month" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-44" />
        </div>
        <div className="grid gap-1.5">
          <Label className="text-xs">{tr('Status', 'الحالة')}</Label>
          <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
            <SelectTrigger className="w-48" aria-label={tr('Status', 'الحالة')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr('All', 'الكل')}</SelectItem>
              {(Object.keys(PERMISSION_STATUS) as LeaveRequestStatus[]).map((s) => <SelectItem key={s} value={s}>{tr(...PERMISSION_STATUS[s])}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {addable.length > 0 && (
          <Button className="ms-auto" onClick={() => { setForm({ employeeKey: '', date: '', kind: 'late', time: '', reason: '' }); setAdding(true); }}>
            <Plus className="me-2 h-4 w-4" />{tr('Record a permission', 'تسجيل استئذان')}
          </Button>
        )}
      </div>

      {loading ? <Skeleton className="h-48 w-full rounded-lg" /> : rows.length === 0 ? (
        <p className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">{tr('No permissions.', 'لا توجد استئذانات.')}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tr('Employee', 'الموظف')}</TableHead>
                <TableHead>{tr('Date', 'التاريخ')}</TableHead>
                <TableHead>{tr('Permission', 'الاستئذان')}</TableHead>
                <TableHead>{tr('Reason', 'السبب')}</TableHead>
                <TableHead>{tr('Status', 'الحالة')}</TableHead>
                <TableHead className="w-32" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell><div className="font-medium">{nameOf(r.employeeId)}</div><CompanyLabel companyId={r.companyId} /></TableCell>
                  <TableCell className="tabular-nums">{r.date}</TableCell>
                  <TableCell>{kindText(r.kind, r.time)}</TableCell>
                  <TableCell className="max-w-xs text-sm text-muted-foreground">{r.reason ?? '—'}</TableCell>
                  <TableCell>
                    <Badge variant={r.status === 'Approved' ? 'default' : 'outline'}>{tr(...PERMISSION_STATUS[r.status])}</Badge>
                    {r.reviewedByName && <span className="block text-xs text-muted-foreground">{r.reviewedByName}</span>}
                    {r.reviewNote && r.status !== 'Pending' && <span className="block max-w-[14rem] whitespace-pre-wrap break-words text-xs text-muted-foreground" dir="auto">{r.reviewNote}</span>}
                    <div className="mt-1"><ApprovalChip docType="attendance_permission" row={approvalStatus.statusOf(r.id)} onChanged={() => { void load(); approvalStatus.reload(); }} /></div>
                  </TableCell>
                  <TableCell className="text-end whitespace-nowrap">
                    {r.status === 'Pending' && can(r.companyId, 'hr.approve') && approvalStatus.statusOf(r.id)?.status !== 'pending' && (
                      <>
                        <Button size="icon" variant="ghost" className="h-8 w-8" title={tr('Approve', 'موافقة')} aria-label={tr('Approve', 'موافقة')} onClick={() => decide(r, 'Approved')}><Check className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" className="h-8 w-8" title={tr('Reject', 'رفض')} aria-label={tr('Reject', 'رفض')} onClick={() => decide(r, 'Rejected')}><X className="h-4 w-4" /></Button>
                      </>
                    )}
                    {can(r.companyId, 'hr.delete') && (
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:text-destructive" title={tr('Delete', 'حذف')} aria-label={tr('Delete', 'حذف')} onClick={() => remove(r)}><Trash2 className="h-4 w-4" /></Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr('Record a permission', 'تسجيل استئذان')}</DialogTitle>
            <DialogDescription>{tr('For someone without a login, or asked in person. It follows the same approval as one the employee asks.', 'لمن ليس لديه حساب أو طلبه شفهيًا. يمر بنفس الموافقة كما لو طلبه الموظف.')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1">
              <Label>{tr('Employee', 'الموظف')} *</Label>
              <Select value={form.employeeKey} onValueChange={(v) => setForm((p) => ({ ...p, employeeKey: v }))}>
                <SelectTrigger aria-label={tr('Employee', 'الموظف')}><SelectValue placeholder={tr('Choose', 'اختر')} /></SelectTrigger>
                <SelectContent>
                  {addable.map((e) => <SelectItem key={`${e.companyId}:${e.id}`} value={`${e.companyId}:${e.id}`}>{e.name}{ids.length > 1 ? ` — ${companyName(e.companyId)}` : ''}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <PermissionFields form={form} setForm={setForm} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdding(false)}>{tr('Cancel', 'إلغاء')}</Button>
            <Button onClick={save} disabled={saving || !form.employeeKey || !form.date || !form.time}>{tr('Save', 'حفظ')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {reasonPrompt.element}
    </div>
  );
}

/** Date, late or early, the time and the reason: the same on both sides. */
export function PermissionFields<T extends { date: string; kind: PermissionKind; time: string; reason: string }>({ form, setForm }: {
  form: T;
  setForm: React.Dispatch<React.SetStateAction<T>>;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="permission-date">{tr('Day', 'اليوم')} *</Label>
          <Input id="permission-date" type="date" value={form.date} onChange={(e) => setForm((p) => ({ ...p, date: e.target.value }))} />
        </div>
        <div className="space-y-1">
          <Label>{tr('Kind', 'النوع')}</Label>
          <Select value={form.kind} onValueChange={(v) => setForm((p) => ({ ...p, kind: v as PermissionKind }))}>
            <SelectTrigger aria-label={tr('Kind', 'النوع')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="late">{tr('Arriving late', 'تأخير في الحضور')}</SelectItem>
              <SelectItem value="early">{tr('Leaving early', 'انصراف مبكر')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="permission-time">{form.kind === 'late' ? tr('Arriving by', 'الحضور حتى الساعة') : tr('Leaving at', 'الانصراف الساعة')} *</Label>
        <Input id="permission-time" type="time" value={form.time} onChange={(e) => setForm((p) => ({ ...p, time: e.target.value }))} className="w-40" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="permission-reason">{tr('Reason', 'السبب')}</Label>
        <Textarea id="permission-reason" value={form.reason} onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))} />
      </div>
    </>
  );
}
