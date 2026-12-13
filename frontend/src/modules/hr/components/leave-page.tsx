'use client';

import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Plus, Pencil, Trash2, Check, X } from 'lucide-react';
import { usePermissions } from '@/context/permissions-context';
import {
  createLeaveRequest,
  createLeaveType,
  deleteLeaveRequest,
  deleteLeaveType,
  updateLeaveType,
  getEmployees,
  getLeaveBalance,
  getLeaveRequests,
  getLeaveTypes,
  setLeaveRequestStatus,
  type Employee,
  type LeaveBalance,
  type LeaveRequest,
  type LeaveRequestStatus,
  type LeaveType,
} from '@/services/hrService';
import { ApprovalChip } from '@/modules/approvals/components/approval-chip';
import { useCompanyScope } from '@/context/company-scope-context';
import { fanOut, latest, type MissingCompany } from '@/lib/fan-out';
import { issuingCompanies } from '@/lib/umbrella';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { mergeMissing, openCompanies } from '../lib/open-companies';
import { companiesWithout, groupLeaveTypes, typeKey, type GroupLeaveType } from '../lib/group-leave';
import { LeaveFileLink, LeaveFilePicker, leaveUpload } from './leave-file';
import { MyLeaveCard } from './my-leave-card';
import { AttendancePermissions } from './attendance-permissions';
import { useReasonPrompt } from '@/components/ui/reason-dialog';
import { useApprovalStatuses } from '@/modules/approvals/hooks/use-approval-statuses';

const STATUS_STYLES: Record<LeaveRequestStatus, string> = {
  Pending: 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
  Approved: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
  Rejected: 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30',
  Cancelled: 'bg-muted/50 text-foreground/80 border-border',
};

/**
 * Leave for one company, or for a whole group in one list (wave 4): every row
 * says its company, and each action is checked against that company's rights.
 * Leave types are kept per company (leave counts where a person is registered)
 * but shown and edited once by name.
 */
export function LeavePage() {
  const { selectedCompany, companies } = useCompany();
  const { inTree, companyIds, companyName } = useCompanyScope();
  const { language } = useI18n();
  const { toast } = useToast();
  const confirm = useConfirm();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { accessOf, answered, loading: accessLoading } = useCompanyAccess();
  const own = usePermissions();
  // On one company its own permissions answer; on a group, each company's.
  const canIn = (companyId: string, key: string) => (inTree ? accessOf(companyId).can(key) : own.can(key));
  // The group with no register of its own has no staff: never read or offered.
  const scopeKey = companyIds.join(',');
  const scopedIds = React.useMemo(
    () => issuingCompanies(inTree ? scopeKey.split(',').filter(Boolean) : selectedCompany ? [selectedCompany.id] : [], companies, 'hr.view'),
    [inTree, scopeKey, selectedCompany, companies],
  );
  // A company the person cannot open (a super admin outside it, a refusal, the module off) is named, never read, offered or counted.
  const { open: hrIds, closed } = React.useMemo(
    () => (inTree ? openCompanies(scopedIds, '/hr/leave', answered, accessOf) : { open: scopedIds, closed: [] as MissingCompany[] }),
    [inTree, scopedIds, answered, accessOf],
  );
  // On a group, read once every company has answered, so no closed company is asked first.
  const accessWait = inTree && accessLoading;
  const createIds = hrIds.filter((id) => canIn(id, 'hr.create'));
  // Leave types: each action needs its own key in each company, as the server checks.
  const editIds = hrIds.filter((id) => canIn(id, 'hr.edit'));
  const deleteIds = hrIds.filter((id) => canIn(id, 'hr.delete'));
  const canCreate = createIds.length > 0;
  const canManage = editIds.length > 0 || createIds.length > 0;
  const [myLeaveKey, setMyLeaveKey] = React.useState(0);
  const [paidTouched, setPaidTouched] = React.useState(false);
  const [deductsTouched, setDeductsTouched] = React.useState(false);
  const [newTypeDeducts, setNewTypeDeducts] = React.useState(true);
  /** The excuse attached to the new request. */
  const [formFile, setFormFile] = React.useState<File | null>(null);
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const ticket = React.useRef(latest()).current;

  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [types, setTypes] = React.useState<LeaveType[]>([]);
  const [requests, setRequests] = React.useState<LeaveRequest[]>([]);
  const approvalStatus = useApprovalStatuses('leave_request', requests);
  const reasonPrompt = useReasonPrompt(tr);
  const [balances, setBalances] = React.useState<Record<string, LeaveBalance>>({});
  const [loading, setLoading] = React.useState(true);

  const [newTypeName, setNewTypeName] = React.useState('');
  const [editingType, setEditingType] = React.useState<LeaveType | null>(null);
  const [newTypePaid, setNewTypePaid] = React.useState(true);
  const [typeDialogOpen, setTypeDialogOpen] = React.useState(false);

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [form, setForm] = React.useState({ employeeId: '', leaveTypeId: '', startDate: '', endDate: '', reason: '' });
  const [saving, setSaving] = React.useState(false);

  const hrKey = hrIds.join(',');
  const load = React.useCallback(async () => {
    if (accessWait) return;
    const ids = hrKey.split(',').filter(Boolean);
    const mine = ticket.next();
    setLoading(true);
    try {
      const [emps, lts, reqs] = await Promise.all([
        fanOut(ids, (id) => getEmployees(id)),
        fanOut(ids, (id) => getLeaveTypes(id)),
        fanOut(ids, (id) => getLeaveRequests(id)),
      ]);
      const balancePairs = await Promise.all(emps.rows.map(async (e) => [e.id, await getLeaveBalance(e.id).catch(() => undefined)] as const));
      if (!ticket.isCurrent(mine)) return;
      setEmployees(emps.rows);
      setTypes(lts.rows);
      setRequests(reqs.rows.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)));
      setBalances(Object.fromEntries(balancePairs.filter((p): p is readonly [string, LeaveBalance] => Boolean(p[1]))));
      // A company is named once, whichever list it failed on.
      const seen = new Set<string>();
      setMyLeaveKey((n) => n + 1);
      setMissing([...emps.missing, ...lts.missing, ...reqs.missing].filter((m) => !seen.has(m.companyId) && Boolean(seen.add(m.companyId))));
    } finally {
      if (ticket.isCurrent(mine)) setLoading(false);
    }
  }, [accessWait, hrKey, ticket]);

  React.useEffect(() => { void load(); }, [load]);

  const employeeName = (id: string) => employees.find((e) => e.id === id)?.name ?? '—';
  const typeName = (id?: string) => types.find((t) => t.id === id)?.name ?? '—';
  const fmt = (d: Date) => new Date(d).toLocaleDateString();
  const groupTypes = React.useMemo(() => groupLeaveTypes(types), [types]);
  const formEmployee = employees.find((e) => e.id === form.employeeId);
  const formTypes = formEmployee ? types.filter((t) => t.companyId === formEmployee.companyId) : [];

  /** Runs one step per company, past a refusal in one, and names the companies it could not change. */
  const eachCompany = async <T,>(items: T[], companyOf: (item: T) => string, step: (item: T) => Promise<unknown>) => {
    const failed: string[] = [];
    for (const item of items) {
      try { await step(item); } catch { failed.push(companyName(companyOf(item))); }
    }
    return failed;
  };
  const reportFailed = (failed: string[], title: string) => {
    if (failed.length) toast({ variant: 'destructive', title, description: tr(`Not changed in: ${failed.join(', ')}`, `لم يتغير في: ${failed.join('، ')}`) });
  };

  // A group type is edited, added or removed in every company where the person may do that.
  const handleAddType = async () => {
    const name = newTypeName.trim();
    if (!name) return;
    const row = editingType ? groupTypes.find((g) => g.types.some((t) => t.id === editingType.id)) : undefined;
    // Renaming onto another type's name would merge two different types.
    if (groupTypes.some((g) => g.key === typeKey(name) && g !== row)) {
      toast({ variant: 'destructive', title: tr('This leave type is already there.', 'نوع الإجازة هذا موجود بالفعل.') });
      return;
    }
    let failed: string[];
    if (editingType) {
      const targets = (row?.types ?? [editingType]).filter((t) => editIds.includes(t.companyId));
      // Each company keeps its own paid setting unless it was changed here.
      // So does its balance setting.
      failed = await eachCompany(targets, (t) => t.companyId, (t) => updateLeaveType(t.id, name, paidTouched ? newTypePaid : t.paid, deductsTouched ? newTypeDeducts : undefined));
    } else {
      failed = await eachCompany(companiesWithout(name, createIds, types), (id) => id, (id) => createLeaveType(id, name, newTypePaid, newTypePaid && newTypeDeducts));
    }
    setEditingType(null);
    setNewTypeName(''); setNewTypePaid(true); setPaidTouched(false); setNewTypeDeducts(true); setDeductsTouched(false);
    setTypeDialogOpen(false);
    await load();
    reportFailed(failed, tr('Could not save leave type everywhere', 'تعذر حفظ نوع الإجازة في كل الشركات'));
  };

  const handleDeleteType = async (row: GroupLeaveType<LeaveType>) => {
    const targets = row.types.filter((t) => deleteIds.includes(t.companyId));
    if (targets.length === 0) return;
    if (targets.length > 1 && !(await confirm({
      title: tr(`Delete "${row.name}"?`, `حذف "${row.name}"؟`),
      description: tr(`It is removed from ${targets.length} companies.`, `سيُحذف من ${targets.length} شركات.`),
      confirmText: tr('Delete', 'حذف'), cancelText: tr('Cancel', 'إلغاء'), destructive: true,
    }))) return;
    const failed = await eachCompany(targets, (t) => t.companyId, (t) => deleteLeaveType(t.id));
    await load();
    reportFailed(failed, tr('Could not delete leave type everywhere', 'تعذر حذف نوع الإجازة في كل الشركات'));
  };

  const handleCreateRequest = async () => {
    if (!formEmployee || !form.startDate || !form.endDate) return;
    setSaving(true);
    try {
      // The request is made where the person is registered: their leave counts there.
      await createLeaveRequest(formEmployee.companyId, {
        employeeId: form.employeeId,
        leaveTypeId: form.leaveTypeId || undefined,
        startDate: form.startDate,
        endDate: form.endDate,
        reason: form.reason.trim() || undefined,
        file: formFile ? await leaveUpload(formFile) : undefined,
      });
      setDialogOpen(false);
      setForm({ employeeId: '', leaveTypeId: '', startDate: '', endDate: '', reason: '' });
      setFormFile(null);
      await load();
      toast({ title: tr('Leave request submitted', 'تم تقديم طلب الإجازة') });
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not submit request', 'تعذر تقديم الطلب'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  const handleSetStatus = async (r: LeaveRequest, status: LeaveRequestStatus) => {
    let note: string | undefined;
    if (status === 'Rejected') {
      const why = await reasonPrompt.ask(tr('Reject this leave', 'رفض الإجازة'));
      if (!why) return;
      note = why;
    }
    try {
      await setLeaveRequestStatus(r.id, status, note);
      await load();
      toast({ title: status === 'Approved' ? tr('Leave approved', 'تمت الموافقة') : tr('Leave rejected', 'تم الرفض') });
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not update request', 'تعذر تحديث الطلب'), description: error?.message });
    }
  };

  const handleDeleteRequest = async (r: LeaveRequest) => {
    if (!(await confirm({
      title: tr('Delete request?', 'حذف الطلب؟'),
      description: tr('This leave request will be permanently removed.', 'سيُحذف طلب الإجازة نهائياً.'),
      confirmText: tr('Delete', 'حذف'), cancelText: tr('Cancel', 'إلغاء'), destructive: true,
    }))) return;
    try {
      await deleteLeaveRequest(r.id);
      await load();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not delete request', 'تعذر حذف الطلب'), description: error?.message });
    }
  };

  return (
    <div className="flex h-full flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold font-headline">{tr('Leave & Time Off', 'الإجازات')}</h1>
          <p className="text-muted-foreground">{tr('Track requests, approvals, and balances.', 'تتبّع الطلبات والموافقات والأرصدة.')}</p>
        </div>
        {canCreate && (
          <Button onClick={() => setDialogOpen(true)} disabled={!employees.some((e) => createIds.includes(e.companyId))}>
            <Plus className="me-2 h-4 w-4" />{tr('New Request', 'طلب جديد')}
          </Button>
        )}
      </div>

      {inTree && <MissingCompanies missing={mergeMissing(closed, missing)} />}
      <MyLeaveCard refreshKey={myLeaveKey} onChanged={() => { void load(); }} />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Leave and permissions, one above the other at the top, each scrolling inside (owner 2026-12-12). */}
        <div className="space-y-6 lg:col-span-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{tr('Requests', 'الطلبات')}</CardTitle>
          </CardHeader>
          <CardContent className="max-h-[28rem] overflow-y-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tr('Employee', 'الموظف')}</TableHead>
                  <TableHead>{tr('Type', 'النوع')}</TableHead>
                  <TableHead>{tr('Dates', 'التواريخ')}</TableHead>
                  <TableHead className="text-end">{tr('Days', 'الأيام')}</TableHead>
                  <TableHead>{tr('Status', 'الحالة')}</TableHead>
                  <TableHead className="text-end">{tr('Actions', 'إجراءات')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow><TableCell colSpan={6} className="h-24 text-center text-muted-foreground">{tr('Loading…', 'جارٍ التحميل…')}</TableCell></TableRow>
                ) : requests.length === 0 ? (
                  <TableRow><TableCell colSpan={6} className="h-24 text-center text-muted-foreground">{tr('No leave requests yet.', 'لا توجد طلبات إجازة بعد.')}</TableCell></TableRow>
                ) : requests.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{employeeName(r.employeeId)}<CompanyLabel companyId={r.companyId} /></TableCell>
                    <TableCell>
                      {typeName(r.leaveTypeId)}
                      {r.reason && <div className="mt-0.5 max-w-[16rem] whitespace-pre-wrap break-words text-xs text-muted-foreground">{r.reason}</div>}
                      <LeaveFileLink requestId={r.id} fileName={r.fileName} />
                    </TableCell>
                    <TableCell className="text-sm">{fmt(r.startDate)} – {fmt(r.endDate)}</TableCell>
                    <TableCell className="text-end">{r.days}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={STATUS_STYLES[r.status]}>{({ Pending: tr('Pending', 'قيد الانتظار'), Approved: tr('Approved', 'معتمدة'), Rejected: tr('Rejected', 'مرفوضة'), Cancelled: tr('Cancelled', 'ملغاة') } as Record<string, string>)[r.status] ?? r.status}</Badge>
                      <div className="mt-1"><ApprovalChip docType="leave_request" row={approvalStatus.statusOf(r.id)} onChanged={() => { void load(); }} /></div>
                      {r.reviewedByName && r.status !== 'Pending' && (
                        <div className="text-xs text-muted-foreground mt-0.5">{r.reviewedByName}</div>
                      )}
                      {r.reviewNote && r.status !== 'Pending' && (
                        <div className="mt-0.5 max-w-[16rem] whitespace-pre-wrap break-words text-xs text-muted-foreground" dir="auto">{r.reviewNote}</div>
                      )}
                    </TableCell>
                    <TableCell className="text-end">
                      {(canIn(r.companyId, 'hr.approve') || canIn(r.companyId, 'hr.delete')) && (
                        <div className="flex justify-end gap-1">
                          {canIn(r.companyId, 'hr.approve') && r.status === 'Pending' && approvalStatus.statusOf(r.id)?.status !== 'pending' && (
                            <>
                              <Button variant="ghost" size="sm" className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300" onClick={() => handleSetStatus(r, 'Approved')}><Check className="h-4 w-4" /></Button>
                              <Button variant="ghost" size="sm" className="text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300" onClick={() => handleSetStatus(r, 'Rejected')}><X className="h-4 w-4" /></Button>
                            </>
                          )}
                          {canIn(r.companyId, 'hr.delete') && <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive" onClick={() => handleDeleteRequest(r)}><Trash2 className="h-4 w-4" /></Button>}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {own.can('hr.view_attendance') && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{tr('Permissions', 'الاستئذانات')}</CardTitle>
            </CardHeader>
            <CardContent className="max-h-[28rem] overflow-y-auto">
              <AttendancePermissions />
            </CardContent>
          </Card>
        )}
        </div>

        <div className="space-y-6">
          {canManage && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">{tr('Leave Types', 'أنواع الإجازات')}</CardTitle>
                <CardDescription>{tr('Choose for each type whether its days come off the annual balance.', 'اختر لكل نوع هل تُخصم أيامه من رصيد الإجازة السنوية.')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-2">
                  {groupTypes.length === 0 && <p className="text-sm text-muted-foreground">{tr('No leave types yet.', 'لا توجد أنواع بعد.')}</p>}
                  {groupTypes.map((row) => {
                    const lacking = inTree ? companiesWithout(row.name, createIds, types) : [];
                    return (
                      <div key={row.key} className="rounded-md border px-3 py-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-sm">{row.name}</span>
                          <div className="flex items-center gap-2">
                            <Badge variant="outline" className={row.paid ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30' : 'bg-muted/50 text-muted-foreground border-border'}>
                              {row.mixed ? tr('Paid in some', 'مدفوعة في بعضها') : row.paid ? tr('Paid', 'مدفوعة') : tr('Unpaid', 'غير مدفوعة')}
                            </Badge>
                            {row.paid && (
                              <Badge variant="outline" className="bg-muted/50 text-muted-foreground border-border">
                                {row.deductsMixed ? tr('From the balance in some', 'تُخصم في بعضها') : row.deducts ? tr('From the balance', 'تُخصم من الرصيد') : tr('Not from the balance', 'لا تُخصم من الرصيد')}
                              </Badge>
                            )}
                            <button type="button" onClick={() => { setEditingType(row.types[0]); setNewTypeName(row.name); setNewTypePaid(row.paid); setPaidTouched(false); setNewTypeDeducts(row.deducts); setDeductsTouched(false); setTypeDialogOpen(true); }} className="text-muted-foreground hover:text-foreground" aria-label={tr(`Edit ${row.name}`, `تعديل ${row.name}`)}><Pencil className="h-3.5 w-3.5" /></button>
                            <button type="button" onClick={() => handleDeleteType(row)} className="text-muted-foreground hover:text-destructive" aria-label={tr(`Delete ${row.name}`, `حذف ${row.name}`)}><Trash2 className="h-3.5 w-3.5" /></button>
                          </div>
                        </div>
                        {lacking.length > 0 && (
                          <button
                            type="button"
                            className="mt-1 text-start text-xs text-amber-700 hover:underline dark:text-amber-300"
                            onClick={async () => {
                              const failed = await eachCompany(lacking, (id) => id, (id) => createLeaveType(id, row.name, row.paid, row.deducts));
                              await load();
                              reportFailed(failed, tr('Could not add leave type everywhere', 'تعذر إضافة نوع الإجازة في كل الشركات'));
                            }}
                          >
                            {tr(`Missing in ${lacking.map(companyName).join('، ')}. Add there`, `غير موجود في ${lacking.map(companyName).join('، ')}. أضِفه هناك`)}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="border-t pt-3">
                  <Button size="sm" variant="outline" onClick={() => { setEditingType(null); setNewTypeName(''); setNewTypePaid(true); setPaidTouched(false); setNewTypeDeducts(true); setDeductsTouched(false); setTypeDialogOpen(true); }}>
                    <Plus className="me-1.5 h-3.5 w-3.5" />{tr('Add leave type', 'إضافة نوع إجازة')}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{tr('Balances', 'الأرصدة')}</CardTitle>
              <CardDescription>{tr('Annual leave remaining this year.', 'المتبقي من الإجازة السنوية هذا العام.')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {employees.length === 0 && <p className="text-sm text-muted-foreground">{tr('No employees yet.', 'لا يوجد موظفون بعد.')}</p>}
              {employees.map((e) => {
                const b = balances[e.id];
                return (
                  <div key={e.id} className="flex items-center justify-between text-sm">
                    <span>{e.name}<CompanyLabel companyId={e.companyId} /></span>
                    <span className="text-muted-foreground">
                      {b ? `${b.remaining} / ${b.allowance}` : '—'}
                      {b && b.pending > 0 ? <span className="text-amber-600 dark:text-amber-400"> (+{b.pending} {tr('pending', 'معلّق')})</span> : null}
                    </span>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr('New Leave Request', 'طلب إجازة جديد')}</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1">
              <Label>{tr('Employee', 'الموظف')} *</Label>
              <Select value={form.employeeId} onValueChange={(v) => setForm((p) => ({ ...p, employeeId: v, leaveTypeId: '' }))}>
                <SelectTrigger><SelectValue placeholder={tr('Select employee', 'اختر موظفاً')} /></SelectTrigger>
                <SelectContent>
                  {employees.filter((e) => createIds.includes(e.companyId)).map((e) => (
                    <SelectItem key={e.id} value={e.id}>{inTree ? `${e.name} · ${companyName(e.companyId)}` : e.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{tr('Leave Type', 'نوع الإجازة')}</Label>
              <Select value={form.leaveTypeId || 'none'} onValueChange={(v) => setForm((p) => ({ ...p, leaveTypeId: v === 'none' ? '' : v }))}>
                <SelectTrigger><SelectValue placeholder={tr('None', 'بدون')} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{tr('None', 'بدون')}</SelectItem>
                  {formTypes.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>{tr('Start', 'البداية')} *</Label>
                <Input type="date" value={form.startDate} onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label>{tr('End', 'النهاية')} *</Label>
                <Input type="date" value={form.endDate} onChange={(e) => setForm((p) => ({ ...p, endDate: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-1">
              <Label>{tr('Reason', 'السبب')}</Label>
              <Textarea value={form.reason} onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))} />
            </div>
            <LeaveFilePicker value={formFile} onChange={setFormFile} id="hr-leave-file" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>{tr('Cancel', 'إلغاء')}</Button>
            <Button onClick={handleCreateRequest} disabled={saving || !formEmployee || !form.startDate || !form.endDate}>{tr('Submit', 'إرسال')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={typeDialogOpen} onOpenChange={(v) => { setTypeDialogOpen(v); if (!v) setEditingType(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>{editingType ? tr('Edit Leave Type', 'تعديل نوع الإجازة') : tr('Add Leave Type', 'إضافة نوع إجازة')}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{tr('Name', 'الاسم')}</Label>
              <Input
                autoFocus
                value={newTypeName}
                onChange={(e) => setNewTypeName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleAddType(); }}
                placeholder={tr('e.g. Sick', 'مثال: مرضية')}
              />
            </div>
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <Label className="cursor-default">{tr('Paid leave', 'إجازة مدفوعة')}</Label>
              <Switch checked={newTypePaid} onCheckedChange={(v) => { setNewTypePaid(v); setPaidTouched(true); }} />
            </div>
            {newTypePaid && (
              <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                <div>
                  <Label htmlFor="leave-type-deducts" className="cursor-default">{tr('Comes off the annual balance', 'تُخصم من رصيد الإجازة السنوية')}</Label>
                  <p className="text-xs text-muted-foreground">{tr('Turn off for sick or special leave.', 'أطفئه للإجازة المرضية أو الخاصة.')}</p>
                </div>
                <Switch id="leave-type-deducts" checked={newTypeDeducts} onCheckedChange={(v) => { setNewTypeDeducts(v); setDeductsTouched(true); }} />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTypeDialogOpen(false)}>{tr('Cancel', 'إلغاء')}</Button>
            <Button onClick={handleAddType} disabled={!newTypeName.trim()}>{editingType ? tr('Save', 'حفظ') : tr('Add', 'إضافة')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {reasonPrompt.element}
    </div>
  );
}
