'use client';

import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Plus, Trash2, Pencil, X, Search, FileText, ArrowRightLeft } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { usePermissions } from '@/context/permissions-context';
import { HiddenValue } from '@/components/hidden-value';
import { BilingualNameFields, namesOf, namesPayload, type BilingualNames } from '@/components/bilingual-name-fields';
import { displayName } from '@/lib/display-name';
import {
  createDepartment,
  createEmployee,
  deleteDepartment,
  updateDepartment,
  deleteEmployee,
  getDepartments,
  getEmployees,
  getEmployeeFilesOverview,
  updateEmployee,
  type PersonFiles,
  type Department,
  type Employee,
  type EmployeeStatus,
  type EmploymentType,
  type ManagerChoice,
  getManagerChoices,
} from '@/services/hrService';
import { useCompanyScope } from '@/context/company-scope-context';
import { fanOut, latest, type MissingCompany } from '@/lib/fan-out';
import { issuingCompanies } from '@/lib/umbrella';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { mergeMissing, openCompanies } from '../lib/open-companies';
import { EmployeeFilesDialog, FILE_TYPE_LABELS } from './employee-files';
import { EmployeeTransferDialog } from './employee-transfer-dialog';
import { useTransferTargets } from '../hooks/use-transfer-targets';
import { attendanceFormOf, attendancePayload, EmployeeAttendanceFields, type AttendanceForm } from './employee-attendance-fields';

const EMPLOYMENT_TYPES: EmploymentType[] = ['Full-time', 'Part-time', 'Contractor', 'Intern'];
const STATUSES: EmployeeStatus[] = ['Active', 'On Leave', 'Terminated'];
const STATUS_STYLES: Record<EmployeeStatus, string> = {
  Active: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
  'On Leave': 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
  Terminated: 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30',
};

type Form = {
  email: string; phone: string; jobTitle: string;
  departmentId: string; managerId: string; employmentType: EmploymentType;
  status: EmployeeStatus; hireDate: string; annualLeaveAllowance: string; notes: string;
  basicSalary: string; allowances: string; deductions: string; bankName: string; iban: string;
  bankCode: string; idType: 'civil_id' | 'passport'; idNumber: string;
};

const emptyForm = (): Form => ({
  email: '', phone: '', jobTitle: '', departmentId: '', managerId: '',
  employmentType: 'Full-time', status: 'Active', hireDate: '', annualLeaveAllowance: '21', notes: '',
  basicSalary: '', allowances: '', deductions: '', bankName: '', iban: '',
  bankCode: '', idType: 'civil_id', idNumber: '',
});

/**
 * The staff of one company, or of a whole group in one list (wave 4). A person
 * is registered in one company (their record's), where they are counted and
 * paid; each row and each action is checked against that company's rights.
 */
export function EmployeesPage() {
  const { selectedCompany, companies } = useCompany();
  const { inTree, isGroup, scope, setScope, filter, setFilter, companyIds, companyName } = useCompanyScope();
  const { language } = useI18n();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [editingDept, setEditingDept] = React.useState<Department | null>(null);
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const own = usePermissions();
  const { accessOf, answered, loading: accessLoading } = useCompanyAccess();
  // On one company its own permissions answer; on a group, each company's.
  const accessIn = (companyId: string) => (inTree ? accessOf(companyId) : own);
  const canIn = (companyId: string, key: string) => accessIn(companyId).can(key);
  // The group with no register of its own has no staff: never read or offered.
  const scopeKey = companyIds.join(',');
  const scopedIds = React.useMemo(
    () => issuingCompanies(inTree ? scopeKey.split(',').filter(Boolean) : selectedCompany ? [selectedCompany.id] : [], companies, 'hr.view'),
    [inTree, scopeKey, selectedCompany, companies],
  );
  // A company the person cannot open (a super admin outside it, a refusal, the module off) is named, never read, offered or counted.
  const { open: hrIds, closed } = React.useMemo(
    () => (inTree ? openCompanies(scopedIds, '/hr/employees', answered, accessOf) : { open: scopedIds, closed: [] as MissingCompany[] }),
    [inTree, scopedIds, answered, accessOf],
  );
  // On a group, read once every company has answered, so no closed company is asked first.
  const accessWait = inTree && accessLoading;
  const hrKey = hrIds.join(',');
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const readable = hrIds.filter((id) => !missing.some((m) => m.companyId === id));
  const createIds = readable.filter((id) => canIn(id, 'hr.create'));
  const deptEditIds = readable.filter((id) => canIn(id, 'hr.edit'));
  const canCreate = createIds.length > 0;
  const canManage = deptEditIds.length > 0 || canCreate;
  const ticket = React.useRef(latest()).current;
  const [query, setQuery] = React.useState('');
  // Ended employments (someone who left, or moved to another company of the group) are hidden until asked for.
  const [showEnded, setShowEnded] = React.useState(false);
  const [managerChoices, setManagerChoices] = React.useState<ManagerChoice[] | null>(null);
  /** The company a new employee or department is made in. */
  const [targetCompanyId, setTargetCompanyId] = React.useState('');

  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [newDept, setNewDept] = React.useState('');
  const [deptDialogOpen, setDeptDialogOpen] = React.useState(false);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Employee | null>(null);
  const [moving, setMoving] = React.useState<Employee | null>(null);
  const { targets: moveTargets, hasSisters } = useTransferTargets(moving?.companyId ?? (dialogOpen ? editing?.companyId ?? null : null));
  const [form, setForm] = React.useState<Form>(emptyForm());
  const [names, setNames] = React.useState<BilingualNames>(namesOf(null));
  const nameReady = Boolean(names.nameAr.trim() || names.nameEn.trim());
  const [saving, setSaving] = React.useState(false);

  const load = React.useCallback(async () => {
    if (accessWait) return;
    const ids = hrKey.split(',').filter(Boolean);
    const mine = ticket.next();
    setLoading(true);
    try {
      const [emps, depts] = await Promise.all([
        fanOut(ids, (id) => getEmployees(id)),
        fanOut(ids, (id) => getDepartments(id)),
      ]);
      if (!ticket.isCurrent(mine)) return;
      setEmployees(emps.rows.sort((a, b) => a.name.localeCompare(b.name)));
      setDepartments(depts.rows);
      // A company is named once, whichever list it failed on.
      const seen = new Set<string>();
      setMissing([...emps.missing, ...depts.missing].filter((m) => !seen.has(m.companyId) && Boolean(seen.add(m.companyId))));
    } finally {
      if (ticket.isCurrent(mine)) setLoading(false);
    }
  }, [accessWait, hrKey, ticket]);

  React.useEffect(() => { void load(); }, [load]);

  // Files: read where the person may see ID papers; a company that refuses is simply left out here.
  const filesIds = readable.filter((id) => accessIn(id).field('personal_ids').view);
  const filesKey = filesIds.join(',');
  const [filesOf, setFilesOf] = React.useState<Map<string, PersonFiles>>(new Map());
  const loadFiles = React.useCallback(async () => {
    if (accessWait || !filesKey) { setFilesOf(new Map()); return; }
    const { rows } = await fanOut(filesKey.split(','), (id) => getEmployeeFilesOverview(id));
    setFilesOf(new Map(rows.map((p) => [p.employeeId, p])));
  }, [accessWait, filesKey]);
  React.useEffect(() => { void loadFiles(); }, [loadFiles]);
  const searchParams = useSearchParams();
  const router = useRouter();
  const [filesFor, setFilesFor] = React.useState<Employee | null>(null);
  // A notification opens a person's files: ?files=<employee id>.
  const askedFiles = searchParams.get('files');
  React.useEffect(() => {
    if (!askedFiles || !employees.length) return;
    const e = employees.find((x) => x.id === askedFiles);
    if (e) setFilesFor(e);
  }, [askedFiles, employees]);
  // A person's page opens their record: ?employee=<employee id>. A company
  // filter that hides it is cleared once; a record that still isn't here is said so.
  const askedEmployee = searchParams.get('employee');
  const widened = React.useRef(false);
  React.useEffect(() => {
    if (!askedEmployee || loading || accessWait) return;
    const e = employees.find((x) => x.id === askedEmployee);
    if (!e && isGroup && !widened.current && (scope !== 'tree' || filter.length > 0)) {
      widened.current = true;
      setScope('tree');
      setFilter([]);
      return;
    }
    if (e && canIn(e.companyId, 'hr.edit')) openEdit(e);
    else if (e) setQuery(displayName(e, language));
    else toast({ variant: 'destructive', title: tr('This record is not in the open company', 'هذا السجل ليس في الشركة المفتوحة') });
    router.replace('/hr/employees');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askedEmployee, loading, accessWait, employees]);
  const closeFiles = (open: boolean) => {
    if (open) return;
    setFilesFor(null);
    if (askedFiles) router.replace('/hr/employees');
  };
  const people = [...filesOf.values()];
  const toReview = people.reduce((n, p) => n + p.pending, 0);
  const missingPapers = people.filter((p) => p.missing.length > 0).length;
  const expiringPapers = people.filter((p) => p.expiring.length > 0).length;
  const [filesFilter, setFilesFilter] = React.useState<'' | 'review' | 'missing' | 'expiring'>('');
  const matchesFiles = (e: Employee) => {
    const f = filesOf.get(e.id);
    if (!filesFilter) return true;
    if (!f) return false;
    return filesFilter === 'review' ? f.pending > 0 : filesFilter === 'missing' ? f.missing.length > 0 : f.expiring.length > 0;
  };

  const needle = query.trim().toLowerCase();
  const ended = employees.filter((e) => e.status === 'Terminated').length;
  const shown = (needle
    ? employees.filter((e) => [displayName(e, language), e.name, e.jobTitle, e.email].filter(Boolean).join(' ').toLowerCase().includes(needle))
    : employees).filter(matchesFiles).filter((e) => showEnded || e.status !== 'Terminated');
  const deptName = (id?: string) => departments.find((d) => d.id === id)?.name ?? '—';
  const managerName = (e: Employee) => displayName(employees.find((x) => x.id === e.managerId), language) || e.managerName || '—';

  const pickTarget = (ids: string[]) => setTargetCompanyId((cur) => (ids.includes(cur) ? cur : ids[0] ?? ''));
  const [attendanceForm, setAttendanceForm] = React.useState<AttendanceForm>(() => attendanceFormOf(null));
  const openCreate = () => { pickTarget(createIds); setEditing(null); setForm(emptyForm()); setAttendanceForm(attendanceFormOf(null)); setNames(namesOf(null)); setDialogOpen(true); };
  const openEdit = (e: Employee) => {
    setTargetCompanyId(e.companyId);
    setEditing(e);
    setNames(namesOf(e));
    setAttendanceForm(attendanceFormOf(e));
    setForm({
      email: e.email ?? '', phone: e.phone ?? '', jobTitle: e.jobTitle ?? '',
      departmentId: e.departmentId ?? '', managerId: e.managerId ?? '',
      employmentType: e.employmentType ?? 'Full-time', status: e.status,
      hireDate: e.hireDate ? new Date(e.hireDate).toISOString().slice(0, 10) : '',
      annualLeaveAllowance: String(e.annualLeaveAllowance ?? 0), notes: e.notes ?? '',
      basicSalary: e.basicSalary ? String(e.basicSalary) : '',
      allowances: e.allowances ? String(e.allowances) : '',
      deductions: e.deductions ? String(e.deductions) : '',
      bankName: e.bankName ?? '', iban: e.iban ?? '',
      bankCode: e.bankCode ?? '', idType: e.idType ?? 'civil_id', idNumber: e.idNumber ?? '',
    });
    setDialogOpen(true);
  };

  /**
   * Sensitive groups in the form. On an existing record a group the server
   * left out (masked) is shown as "Hidden" and never sent: sending '' or 0
   * would be a change the person may not make. A group they may see but not
   * change is shown read-only and not sent either.
   */
  // The record's company decides, as the server does (a new one: the company it is made in).
  const formCompanyId = editing?.companyId ?? targetCompanyId;
  const group = (key: 'salary' | 'bank_details' | 'personal_ids', prop: keyof Employee) => {
    const field = (k: string) => (formCompanyId ? accessIn(formCompanyId).field(k) : { view: false, edit: false });
    // Seen through the role, or present because the record is the person's own.
    const shown = editing ? field(key).view || prop in editing : field(key).edit;
    return { shown, editable: shown && field(key).edit };
  };
  const formDepartments = departments.filter((d) => d.companyId === formCompanyId);
  // A manager is someone of the same company: no record points to another company's.
  // The manager line is the group's: anyone working in any of its companies (owner 2026-12-13).
  React.useEffect(() => {
    if (!dialogOpen || !formCompanyId) return undefined;
    let live = true;
    setManagerChoices(null);
    getManagerChoices(formCompanyId).then((rows) => { if (live) setManagerChoices(rows); }).catch(() => { if (live) setManagerChoices(null); });
    return () => { live = false; };
  }, [dialogOpen, formCompanyId]);
  const formManagers: Array<{ id: string; label: string; company?: string }> = (managerChoices
    ?? employees.filter((e) => e.companyId === formCompanyId && e.status !== 'Terminated').map((e) => ({ ...e, companyName: '' })))
    .filter((e) => e.id !== editing?.id)
    .map((e) => ({ id: e.id, label: displayName(e, language), company: e.companyId !== formCompanyId ? e.companyName || companyName(e.companyId) : undefined }))
    .sort((x, y) => x.label.localeCompare(y.label));
  // A manager already set stays shown even before the list arrives.
  if (form.managerId && !formManagers.some((m) => m.id === form.managerId)) {
    const current = employees.find((e) => e.id === form.managerId);
    formManagers.unshift({ id: form.managerId, label: current ? displayName(current, language) : editing?.managerName ?? '…' });
  }
  const salaryGroup = group('salary', 'basicSalary');
  const bankGroup = group('bank_details', 'iban');
  const idGroup = group('personal_ids', 'idNumber');

  const handleSave = async () => {
    if (!formCompanyId || !nameReady) return;
    setSaving(true);
    const payload = {
      ...namesPayload(names, language),
      email: form.email.trim() || undefined,
      phone: form.phone.trim() || undefined,
      jobTitle: form.jobTitle.trim() || undefined,
      departmentId: form.departmentId || undefined,
      managerId: form.managerId || undefined,
      employmentType: form.employmentType,
      status: form.status,
      hireDate: form.hireDate || undefined,
      annualLeaveAllowance: Number(form.annualLeaveAllowance || 0),
      notes: form.notes.trim() || undefined,
      ...attendancePayload(attendanceForm),
      ...(salaryGroup.editable ? {
        basicSalary: Number(form.basicSalary || 0),
        allowances: Number(form.allowances || 0),
        deductions: Number(form.deductions || 0),
      } : {}),
      ...(bankGroup.editable ? {
        bankName: form.bankName.trim() || undefined,
        iban: form.iban.trim().replace(/\s+/g, '').toUpperCase() || undefined,
        bankCode: form.bankCode.trim().toUpperCase() || undefined,
      } : {}),
      ...(idGroup.editable ? {
        idType: form.idType,
        idNumber: form.idNumber.trim() || undefined,
      } : {}),
    } as Partial<Employee>;
    try {
      if (editing) {
        await updateEmployee(editing.id, payload);
        toast({ title: tr('Employee updated', 'تم تحديث الموظف') });
      } else {
        await createEmployee(formCompanyId, payload);
        toast({ title: tr('Employee added', 'تمت إضافة الموظف') });
      }
      setDialogOpen(false);
      await load();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save employee', 'تعذر حفظ الموظف'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (e: Employee) => {
    if (!(await confirm({
      title: tr('Delete employee?', 'حذف الموظف؟'),
      description: tr(`Delete ${displayName(e, language)}? Their leave records will be removed.`, `حذف ${displayName(e, language)}؟ ستُحذف سجلات إجازاتهم.`),
      confirmText: tr('Delete', 'حذف'), cancelText: tr('Cancel', 'إلغاء'), destructive: true,
    }))) return;
    try {
      await deleteEmployee(e.id);
      await load();
      toast({ title: tr('Employee deleted', 'تم حذف الموظف') });
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not delete employee', 'تعذر حذف الموظف'), description: error?.message });
    }
  };

  const handleAddDept = async () => {
    if (!newDept.trim() || (!editingDept && !targetCompanyId)) return;
    try {
      if (editingDept) await updateDepartment(editingDept.id, newDept.trim());
      else await createDepartment(targetCompanyId, newDept.trim());
      setEditingDept(null);
      setNewDept('');
      setDeptDialogOpen(false);
      await load();
    } catch (error: any) {
      toast({ variant: 'destructive', title: editingDept ? tr('Could not rename department', 'تعذرت إعادة تسمية القسم') : tr('Could not add department', 'تعذر إضافة القسم'), description: error?.message });
    }
  };

  const handleDeleteDept = async (d: Department) => {
    if (!(await confirm({
      title: tr(`Delete ${d.name}?`, `حذف ${d.name}؟`),
      description: tr('Employees in it keep their records and become unassigned.', 'يحتفظ موظفوه بسجلاتهم ويصبحون بلا قسم.'),
      confirmText: tr('Delete', 'حذف'), cancelText: tr('Cancel', 'إلغاء'), destructive: true,
    }))) return;
    try {
      await deleteDepartment(d.id);
      await load();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not delete department', 'تعذر حذف القسم'), description: error?.message });
    }
  };

  return (
    <div className="flex h-full flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold font-headline">{tr('Employees', 'الموظفون')}</h1>
          <p className="text-muted-foreground">{tr('Your team directory and org structure.', 'دليل فريقك وهيكله التنظيمي.')}</p>
        </div>
        {canCreate && (
          <Button onClick={openCreate}><Plus className="me-2 h-4 w-4" />{tr('New Employee', 'موظف جديد')}</Button>
        )}
      </div>

      {inTree && <MissingCompanies missing={mergeMissing(closed, missing)} />}

      {canManage && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{tr('Departments', 'الأقسام')}</CardTitle>
            <CardDescription>{tr('Group employees by department.', 'جمّع الموظفين حسب القسم.')}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap items-center gap-2">
              {departments.map((d) => (
                <Badge key={d.id} variant="outline" className="gap-1 py-1">
                  {canIn(d.companyId, 'hr.edit') ? (
                    <button type="button" className="hover:underline" title={tr('Rename', 'إعادة تسمية')}
                      onClick={() => { setEditingDept(d); setNewDept(d.name); setDeptDialogOpen(true); }}>
                      {d.name}
                    </button>
                  ) : <span>{d.name}</span>}
                  <CompanyLabel companyId={d.companyId} className="text-[10px] font-normal text-muted-foreground" />
                  {canIn(d.companyId, 'hr.delete') && (
                    <button type="button" onClick={() => handleDeleteDept(d)} className="ms-1 text-muted-foreground hover:text-destructive" aria-label={tr(`Delete ${d.name}`, `حذف ${d.name}`)}>
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </Badge>
              ))}
              {canCreate && <Button size="sm" variant="outline" onClick={() => { pickTarget(createIds); setEditingDept(null); setNewDept(''); setDeptDialogOpen(true); }}>
                <Plus className="me-1.5 h-3.5 w-3.5" />{tr('Add department', 'أضف قسماً')}
              </Button>}
            </div>
          </CardContent>
        </Card>
      )}

      {filesIds.length > 0 && (toReview > 0 || missingPapers > 0 || expiringPapers > 0) && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="flex items-center gap-1.5 text-muted-foreground"><FileText className="h-4 w-4" />{tr('Employee files:', 'ملفات الموظفين:')}</span>
          {([
            ['review', toReview, tr(`${toReview} to review`, `${toReview} للمراجعة`)],
            ['missing', missingPapers, tr(`${missingPapers} missing papers`, `${missingPapers} بأوراق ناقصة`)],
            ['expiring', expiringPapers, tr(`${expiringPapers} expiring`, `${expiringPapers} قرب الانتهاء`)],
          ] as const).filter(([, n]) => n > 0).map(([key, , label]) => (
            <Button key={key} size="sm" variant={filesFilter === key ? 'default' : 'outline'} className="h-7"
              onClick={() => setFilesFilter((cur) => (cur === key ? '' : key))}>{label}</Button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input aria-label={tr('Search employees', 'ابحث في الموظفين')} value={query} onChange={(e) => setQuery(e.target.value)} className="ps-8" placeholder={tr('Name, job title or email', 'الاسم أو المسمى أو البريد')} />
        </div>
        {ended > 0 && (
          <Button size="sm" variant={showEnded ? 'secondary' : 'ghost'} aria-pressed={showEnded} onClick={() => setShowEnded((v) => !v)}>
            {showEnded
              ? tr('Hide ended records', 'إخفاء السجلات المنتهية')
              : tr(`Show ended records (${ended})`, `عرض السجلات المنتهية (${ended.toLocaleString('ar-OM')})`)}
          </Button>
        )}
      </div>

      <Card className="flex-1">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tr('Name', 'الاسم')}</TableHead>
                <TableHead>{tr('Job Title', 'المسمى الوظيفي')}</TableHead>
                <TableHead>{tr('Department', 'القسم')}</TableHead>
                <TableHead>{tr('Manager', 'المدير')}</TableHead>
                <TableHead>{tr('Type', 'النوع')}</TableHead>
                <TableHead>{tr('Status', 'الحالة')}</TableHead>
                <TableHead className="text-end">{tr('Leave / yr', 'إجازة/سنة')}</TableHead>
                <TableHead className="text-end">{tr('Actions', 'إجراءات')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={8} className="h-24 text-center text-muted-foreground">{tr('Loading…', 'جارٍ التحميل…')}</TableCell></TableRow>
              ) : shown.length === 0 ? (
                <TableRow><TableCell colSpan={8} className="h-24 text-center text-muted-foreground">{employees.length === 0 ? tr('No employees yet.', 'لا يوجد موظفون بعد.') : tr('No one matches the search.', 'لا أحد يطابق البحث.')}</TableCell></TableRow>
              ) : shown.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="font-medium">
                    <bdi>{displayName(e, language)}</bdi>
                    {e.email && <div className="text-xs text-muted-foreground">{e.email}</div>}
                    <CompanyLabel companyId={e.companyId} />
                  </TableCell>
                  <TableCell>{e.jobTitle || '—'}</TableCell>
                  <TableCell>{deptName(e.departmentId)}</TableCell>
                  <TableCell>{managerName(e)}</TableCell>
                  <TableCell>{e.employmentType || '—'}</TableCell>
                  <TableCell><Badge variant="outline" className={STATUS_STYLES[e.status]}>{e.status}</Badge></TableCell>
                  <TableCell className="text-end">{e.annualLeaveAllowance}</TableCell>
                  <TableCell className="text-end">
                    <div className="flex justify-end gap-1">
                      {accessIn(e.companyId).field('personal_ids').view && (() => {
                        const f = filesOf.get(e.id);
                        const warn = f && (f.pending > 0 || f.expiring.length > 0);
                        const hint = f ? [
                          f.pending ? tr(`${f.pending} to review`, `${f.pending} للمراجعة`) : '',
                          f.missing.length ? tr(`Missing: ${f.missing.map((t) => FILE_TYPE_LABELS[t][0]).join(', ')}`, `ناقص: ${f.missing.map((t) => FILE_TYPE_LABELS[t][1]).join('، ')}`) : '',
                          f.expiring.length ? tr(`${f.expiring.length} expiring`, `${f.expiring.length} قرب الانتهاء`) : '',
                        ].filter(Boolean).join(' · ') : '';
                        return (
                          <Button variant="ghost" size="sm" className="relative" title={hint || undefined}
                            aria-label={tr(`Files of ${displayName(e, language)}`, `ملفات ${displayName(e, language)}`)} onClick={() => setFilesFor(e)}>
                            <FileText className="h-4 w-4" />
                            {warn && <span className="absolute end-1 top-1 h-2 w-2 rounded-full bg-amber-500" />}
                          </Button>
                        );
                      })()}
                      {canIn(e.companyId, 'hr.edit') && <Button variant="ghost" size="sm" aria-label={tr(`Edit ${displayName(e, language)}`, `تعديل ${displayName(e, language)}`)} onClick={() => openEdit(e)}><Pencil className="h-4 w-4" /></Button>}
                      {canIn(e.companyId, 'hr.delete') && <Button variant="ghost" size="sm" aria-label={tr(`Delete ${displayName(e, language)}`, `حذف ${displayName(e, language)}`)} className="text-muted-foreground hover:text-destructive" onClick={() => handleDelete(e)}><Trash2 className="h-4 w-4" /></Button>}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <EmployeeTransferDialog
        employee={moving}
        targets={moveTargets}
        companyName={companyName}
        onClose={() => setMoving(null)}
        onDone={() => { void load(); }}
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? tr('Edit Employee', 'تعديل الموظف') : tr('New Employee', 'موظف جديد')}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {(editing ? inTree || hasSisters : inTree && createIds.length > 1) && (
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="employee-company">{tr('Registered in', 'مسجّل في')}</Label>
                {editing ? (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">{companyName(editing.companyId)}</p>
                    {editing.status !== 'Terminated' && moveTargets.length > 0 && (
                      <Button type="button" variant="outline" size="sm" onClick={() => { const e = editing; setDialogOpen(false); setMoving(e); }}>
                        <ArrowRightLeft className="me-1.5 h-4 w-4" />{tr('Move to another company', 'نقل إلى شركة ثانية')}
                      </Button>
                    )}
                  </div>
                ) : (
                  <Select value={targetCompanyId} onValueChange={(v) => { setTargetCompanyId(v); setForm((p) => ({ ...p, departmentId: '' })); }}>
                    <SelectTrigger id="employee-company"><SelectValue placeholder={tr('Choose a company', 'اختر شركة')} /></SelectTrigger>
                    <SelectContent>{createIds.map((id) => <SelectItem key={id} value={id}>{companyName(id)}</SelectItem>)}</SelectContent>
                  </Select>
                )}
                <p className="text-xs text-muted-foreground">{tr('The company that pays them and counts their leave.', 'الشركة التي تدفع راتبه وتحتسب إجازاته.')}</p>
              </div>
            )}
            <div className="sm:col-span-2">
              <BilingualNameFields value={names} onChange={setNames} companyId={formCompanyId || undefined} kind="name" idPrefix="employee-name" />
            </div>
            <div className="space-y-1">
              <Label>{tr('Email', 'البريد')}</Label>
              <Input type="email" value={form.email} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label>{tr('Phone', 'الهاتف')}</Label>
              <Input value={form.phone} onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label>{tr('Job Title', 'المسمى الوظيفي')}</Label>
              <Input value={form.jobTitle} onChange={(e) => setForm((p) => ({ ...p, jobTitle: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label>{tr('Department', 'القسم')}</Label>
              <Select value={form.departmentId || 'none'} onValueChange={(v) => setForm((p) => ({ ...p, departmentId: v === 'none' ? '' : v }))}>
                <SelectTrigger><SelectValue placeholder={tr('None', 'بدون')} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{tr('None', 'بدون')}</SelectItem>
                  {formDepartments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{tr('Manager', 'المدير')}</Label>
              <Select value={form.managerId || 'none'} onValueChange={(v) => setForm((p) => ({ ...p, managerId: v === 'none' ? '' : v }))}>
                <SelectTrigger><SelectValue placeholder={tr('None', 'بدون')} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{tr('None', 'بدون')}</SelectItem>
                  {formManagers.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.label}{m.company && <span className="ms-1.5 text-xs text-muted-foreground">· {m.company}</span>}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{tr('Employment Type', 'نوع التوظيف')}</Label>
              <Select value={form.employmentType} onValueChange={(v) => setForm((p) => ({ ...p, employmentType: v as EmploymentType }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{EMPLOYMENT_TYPES.map((tp) => <SelectItem key={tp} value={tp}>{tp}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{tr('Status', 'الحالة')}</Label>
              <Select value={form.status} onValueChange={(v) => setForm((p) => ({ ...p, status: v as EmployeeStatus }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{tr('Hire Date', 'تاريخ التعيين')}</Label>
              <Input type="date" value={form.hireDate} onChange={(e) => setForm((p) => ({ ...p, hireDate: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label>{tr('Annual Leave (days)', 'الإجازة السنوية (أيام)')}</Label>
              <Input type="number" value={form.annualLeaveAllowance} onChange={(e) => setForm((p) => ({ ...p, annualLeaveAllowance: e.target.value }))} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>{tr('Notes', 'ملاحظات')}</Label>
              <Textarea value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} />
            </div>

            <EmployeeAttendanceFields value={attendanceForm} onChange={setAttendanceForm} />

            <div className="sm:col-span-2 mt-1 border-t pt-3">
              <p className="text-sm font-semibold text-muted-foreground">{tr('Payroll', 'الرواتب')}</p>
            </div>
            {salaryGroup.shown ? (
              <>
                <div className="space-y-1">
                  <Label>{tr('Basic salary', 'الراتب الأساسي')}</Label>
                  <Input type="number" value={form.basicSalary} disabled={!salaryGroup.editable} onChange={(e) => setForm((p) => ({ ...p, basicSalary: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>{tr('Allowances', 'البدلات')}</Label>
                  <Input type="number" value={form.allowances} disabled={!salaryGroup.editable} onChange={(e) => setForm((p) => ({ ...p, allowances: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>{tr('Deductions', 'الاستقطاعات')}</Label>
                  <Input type="number" value={form.deductions} disabled={!salaryGroup.editable} onChange={(e) => setForm((p) => ({ ...p, deductions: e.target.value }))} />
                </div>
              </>
            ) : (
              <div className="space-y-1 sm:col-span-2">
                <Label>{tr('Salary, allowances and deductions', 'الراتب والبدلات والاستقطاعات')}</Label>
                <div><HiddenValue /></div>
              </div>
            )}
            {bankGroup.shown ? (
              <>
                <div className="space-y-1">
                  <Label>{tr('Bank name', 'اسم البنك')}</Label>
                  <Input value={form.bankName} disabled={!bankGroup.editable} onChange={(e) => setForm((p) => ({ ...p, bankName: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>{tr('IBAN', 'رقم الآيبان')}</Label>
                  <Input value={form.iban} disabled={!bankGroup.editable} onChange={(e) => setForm((p) => ({ ...p, iban: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>{tr('Bank SWIFT code', 'رمز سويفت للبنك')}</Label>
                  <Input value={form.bankCode} disabled={!bankGroup.editable} placeholder="BMUSOMRX" onChange={(e) => setForm((p) => ({ ...p, bankCode: e.target.value }))} />
                </div>
              </>
            ) : (
              <div className="space-y-1 sm:col-span-2">
                <Label>{tr('Bank details', 'البيانات المصرفية')}</Label>
                <div><HiddenValue /></div>
              </div>
            )}
            {idGroup.shown ? (
              <>
                <div className="space-y-1">
                  <Label>{tr('ID document', 'وثيقة الهوية')}</Label>
                  <Select value={form.idType} disabled={!idGroup.editable} onValueChange={(v) => setForm((p) => ({ ...p, idType: v as Form['idType'] }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="civil_id">{tr('Civil ID / resident card', 'البطاقة المدنية / بطاقة الإقامة')}</SelectItem>
                      <SelectItem value="passport">{tr('Passport', 'جواز السفر')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>{tr('ID number', 'رقم الهوية')}</Label>
                  <Input value={form.idNumber} disabled={!idGroup.editable} onChange={(e) => setForm((p) => ({ ...p, idNumber: e.target.value }))} />
                </div>
              </>
            ) : (
              <div className="space-y-1 sm:col-span-2">
                <Label>{tr('ID number', 'رقم الهوية')}</Label>
                <div><HiddenValue /></div>
              </div>
            )}
            <p className="text-xs text-muted-foreground sm:col-span-2">{tr('The WPS salary file needs the IBAN, the bank\u2019s SWIFT code and the ID number.', 'يحتاج ملف حماية الأجور إلى الآيبان ورمز سويفت للبنك ورقم الهوية.')}</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>{tr('Cancel', 'إلغاء')}</Button>
            <Button onClick={handleSave} disabled={saving || !nameReady || !formCompanyId}>{tr('Save', 'حفظ')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deptDialogOpen} onOpenChange={(v) => { setDeptDialogOpen(v); if (!v) setEditingDept(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>{editingDept ? tr('Rename Department', 'إعادة تسمية القسم') : tr('Add Department', 'إضافة قسم')}</DialogTitle></DialogHeader>
          {inTree && !editingDept && createIds.length > 1 && (
            <div className="space-y-1">
              <Label htmlFor="department-company">{tr('Company', 'الشركة')}</Label>
              <Select value={targetCompanyId} onValueChange={setTargetCompanyId}>
                <SelectTrigger id="department-company"><SelectValue placeholder={tr('Choose a company', 'اختر شركة')} /></SelectTrigger>
                <SelectContent>{createIds.map((id) => <SelectItem key={id} value={id}>{companyName(id)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1">
            <Label>{tr('Name', 'الاسم')}</Label>
            <Input
              autoFocus
              value={newDept}
              onChange={(e) => setNewDept(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleAddDept(); }}
              placeholder={tr('e.g. Engineering', 'مثال: الهندسة')}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeptDialogOpen(false)}>{tr('Cancel', 'إلغاء')}</Button>
            <Button onClick={handleAddDept} disabled={!newDept.trim() || (!editingDept && !targetCompanyId)}>{editingDept ? tr('Save', 'حفظ') : tr('Add', 'إضافة')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <EmployeeFilesDialog
        employee={filesFor ? { id: filesFor.id, name: displayName(filesFor, language) } : null}
        open={!!filesFor}
        onOpenChange={closeFiles}
        canAdd={!!filesFor && canIn(filesFor.companyId, 'hr.edit') && accessIn(filesFor.companyId).field('personal_ids').edit}
        canReview={!!filesFor && canIn(filesFor.companyId, 'hr.approve') && accessIn(filesFor.companyId).field('personal_ids').edit}
        canDelete={!!filesFor && canIn(filesFor.companyId, 'hr.delete') && accessIn(filesFor.companyId).field('personal_ids').edit}
        onChanged={() => void loadFiles()}
      />
    </div>
  );
}
