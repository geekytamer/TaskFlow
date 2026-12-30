'use client';

import * as React from 'react';
import { workHomeOf } from '@/lib/umbrella';
import { format } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { CurrencyTotals } from '@/modules/groups/components/currency-totals';
import { useAcross, type AcrossRow } from '@/modules/groups/hooks/use-across';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { useRowMoney } from '@/modules/groups/hooks/use-row-money';
import { CreateTargetSelect, useCreateTarget } from '@/modules/groups/components/company-picker';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import type { MissingCompany } from '@/lib/fan-out';
import { inCompanyCurrencies, newestFirst } from '../lib/finance-rows';
import { createExpense, deleteExpense, getExpenses, updateExpense } from '@/services/financeService';
import type { Expense } from '@/modules/finance/types';
import { RecordSupportPanel } from '@/modules/shared/components/record-support-panel';
import { usePaper } from '../hooks/use-paper';
import { expenseValues, fillUntouched } from '../lib/paper-form';
import { PaperNote, PaperPicker, PaperPreview } from './paper-reader';
import { Pencil, Plus, Trash2, Receipt } from 'lucide-react';
import { ApprovalChip } from '@/modules/approvals/components/approval-chip';
import { useApprovalStatuses } from '@/modules/approvals/hooks/use-approval-statuses';

const emptyForm = () => ({
  category: '',
  amount: '',
  expenseDate: format(new Date(), 'yyyy-MM-dd'),
  vendor: '',
  description: '',
  paymentMethod: '',
  reference: '',
  projectId: '',
});

export function StandaloneExpenseTable() {
  const { projects, companies } = useCompany();
  const { key: scopeKey, inTree, only, read } = useAcross();
  const { accessOf } = useCompanyAccess();
  const { currencyOf, amount, baseCurrency } = useRowMoney();
  const create = useCreateTarget('finance.create');
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const ticket = React.useRef(0);
  const { language } = useI18n();
  const { toast } = useToast();
  const confirm = useConfirm();
  const tr = React.useCallback(
    (en: string, ar: string) => (language === 'ar' ? ar : en),
    [language],
  );
  const canManage = (companyId: string) => accessOf(companyId).can('finance.edit');
  const canCreate = inTree ? Boolean(create.target) : canManage(only);

  const [expenses, setExpenses] = React.useState<AcrossRow<Expense>[]>([]);
  const approvalStatus = useApprovalStatuses('expense', expenses);
  const [loading, setLoading] = React.useState(true);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState(emptyForm);
  /** The expense being edited; null while recording a new one. */
  const [editing, setEditing] = React.useState<AcrossRow<Expense> | null>(null);

  const closeDialog = () => { setForm(emptyForm()); setEditing(null); setDialogOpen(false); paper.clear(); setFilled({}); };
  const openEdit = (e: AcrossRow<Expense>) => {
    setEditing(e);
    setForm({
      category: e.category, amount: String(e.amount), expenseDate: format(e.expenseDate, 'yyyy-MM-dd'),
      vendor: e.vendor ?? '', description: e.description ?? '', paymentMethod: e.paymentMethod ?? '', reference: e.reference ?? '', projectId: e.projectId ?? '',
    });
    setDialogOpen(true);
  };

  // The form works on one company: the expense's own, or the one chosen for a new one.
  // Kept from when the form opened: a company answering later never moves what is being written.
  const [newIn, setNewIn] = React.useState('');
  const formCompanyId = editing?.companyId ?? (newIn || create.target);
  /** What the paper wrote into the form, to tell it from what the person typed. */
  const [filled, setFilled] = React.useState<Partial<ReturnType<typeof emptyForm>>>({});
  const paper = usePaper('expense', formCompanyId, (read) => {
    const next = fillUntouched(form, emptyForm(), filled, expenseValues(read, tr));
    setForm(next.form);
    setFilled(next.filled);
  });
  const note = (field: 'supplier' | 'reference' | 'issueDate' | 'amount', key: keyof ReturnType<typeof emptyForm>) =>
    !editing && <PaperNote state={paper} field={field} filled={key in filled} edited={key in filled && form[key] !== filled[key]} />;
  const companyProjects = React.useMemo(
    // A company's costs may go on the projects of the group its work lives in.
    () => projects.filter((p) => p.companyId === formCompanyId || p.companyId === workHomeOf(companies, formCompanyId)),
    [projects, formCompanyId, companies],
  );
  const setTarget = (id: string) => { create.setTarget(id); setNewIn(id); setForm((p) => ({ ...p, projectId: '' })); };

  const load = React.useCallback(async () => {
    if (!scopeKey) {
      setExpenses([]);
      setLoading(false);
      return;
    }
    const mine = ++ticket.current;
    setLoading(true);
    try {
      const answer = await read(getExpenses);
      if (mine !== ticket.current) return;
      setExpenses(inTree ? newestFirst(answer.rows, (e) => e.expenseDate) : answer.rows);
      setMissing(answer.missing);
    } catch (error: any) {
      if (mine !== ticket.current) return;
      toast({
        variant: 'destructive',
        title: tr('Expenses unavailable', 'المصروفات غير متاحة'),
        description: error?.message,
      });
    } finally {
      if (mine === ticket.current) setLoading(false);
    }
  }, [scopeKey, inTree, read, toast, tr]);

  React.useEffect(() => {
    load();
  }, [load]);

  const total = React.useMemo(() => inCompanyCurrencies(expenses, currencyOf, (e) => e.amount, baseCurrency), [expenses, currencyOf, baseCurrency]);
  const canManageAny = expenses.some((e) => canManage(e.companyId));

  const handleCreate = async () => {
    if (!formCompanyId) return;
    if (!form.category.trim() || !form.amount || Number(form.amount) <= 0) {
      toast({
        variant: 'destructive',
        title: tr('Missing required fields', 'حقول مطلوبة مفقودة'),
        description: tr('Category and a positive amount are required.', 'الفئة ومبلغ موجب مطلوبان.'),
      });
      return;
    }
    setSaving(true);
    if (editing) {
      try {
        await updateExpense(editing.id, {
          category: form.category.trim(),
          amount: Number(form.amount),
          expenseDate: form.expenseDate || undefined,
          vendor: form.vendor.trim(),
          description: form.description.trim(),
          paymentMethod: form.paymentMethod.trim(),
          reference: form.reference.trim(),
          projectId: form.projectId,
        });
        closeDialog();
        await load();
        toast({ title: tr('Expense updated', 'تم تحديث المصروف') });
      } catch (error: any) {
        toast({ variant: 'destructive', title: tr('Could not update expense', 'تعذر تحديث المصروف'), description: error?.message });
      } finally {
        setSaving(false);
      }
      return;
    }
    try {
      const created = await createExpense(formCompanyId, {
        category: form.category.trim(),
        amount: Number(form.amount),
        expenseDate: form.expenseDate || undefined,
        vendor: form.vendor.trim() || undefined,
        description: form.description.trim() || undefined,
        paymentMethod: form.paymentMethod.trim() || undefined,
        reference: form.reference.trim() || undefined,
        projectId: form.projectId || undefined,
      });
      await paper.attachTo(formCompanyId, created.id);
      closeDialog();
      await load();
      toast({ title: tr('Expense recorded', 'تم تسجيل المصروف') });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: tr('Could not record expense', 'تعذر تسجيل المصروف'),
        description: error?.message,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (expense: Expense) => {
    if (
      !(await confirm({
        title: tr('Delete expense?', 'حذف المصروف؟'),
        description: tr('This cannot be undone.', 'لا يمكن التراجع عن هذا.'),
        confirmText: tr('Delete', 'حذف'),
        cancelText: tr('Cancel', 'إلغاء'),
        destructive: true,
      }))
    )
      return;
    try {
      await deleteExpense(expense.id);
      await load();
      toast({ title: tr('Expense deleted', 'تم حذف المصروف') });
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not delete', 'تعذر الحذف'), description: error?.message });
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-muted-foreground" />
            {tr('Recorded Expenses', 'المصروفات المسجلة')}
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {tr(
              'Record business expenses directly — no task required.',
              'سجّل مصروفات العمل مباشرة — دون الحاجة إلى مهمة.',
            )}
          </p>
        </div>
        {canCreate && (
          <Button size="sm" onClick={() => { setNewIn(create.target); setDialogOpen(true); }}>
            <Plus className="me-2 h-4 w-4" />
            {tr('Record Expense', 'تسجيل مصروف')}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <div className="mb-3 text-sm text-muted-foreground">
          {tr('Total', 'الإجمالي')}: <span className="inline-flex font-semibold text-foreground"><CurrencyTotals totals={total} /></span>
        </div>
        <MissingCompanies missing={missing} />
        <div className="max-h-[55vh] overflow-y-auto rounded-lg border">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-background">
              <TableRow>
                <TableHead>{tr('Date', 'التاريخ')}</TableHead>
                <TableHead>{tr('Category', 'الفئة')}</TableHead>
                <TableHead>{tr('Vendor', 'المورد')}</TableHead>
                <TableHead>{tr('Description', 'الوصف')}</TableHead>
                <TableHead className="text-end">{tr('Amount', 'المبلغ')}</TableHead>
                {canManageAny && <TableHead className="text-end">{tr('Actions', 'إجراءات')}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading &&
                Array.from({ length: 3 }).map((_, i) => (
                  <TableRow key={i}>
                    {Array.from({ length: canManageAny ? 6 : 5 }).map((__, j) => (
                      <TableCell key={j}>
                        <Skeleton className="h-5 w-20" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              {!loading &&
                expenses.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell>{format(e.expenseDate, 'MMM d, yyyy')}</TableCell>
                    <TableCell className="font-medium">
                      {e.category}
                      <CompanyLabel companyId={e.companyId} />
                      <ApprovalChip docType="expense" className="ms-2" row={approvalStatus.statusOf(e.id)} onChanged={() => { void load(); }} />
                      {!approvalStatus.statusOf(e.id) && e.approvalStatus === 'pending' && <span className="ms-2 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-normal text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">{tr('Awaiting approval', 'بانتظار الموافقة')}</span>}
                      {!approvalStatus.statusOf(e.id) && e.approvalStatus === 'rejected' && <span className="ms-2 rounded border border-red-300 bg-red-50 px-1.5 py-0.5 text-[11px] font-normal text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">{tr('Rejected', 'مرفوض')}</span>}
                    </TableCell>
                    <TableCell>{e.vendor || '—'}</TableCell>
                    <TableCell className="max-w-[260px] truncate text-muted-foreground">{e.description || '—'}</TableCell>
                    <TableCell className="text-end">{amount(e.amount, e.companyId)}</TableCell>
                    {canManageAny && (
                      <TableCell className="whitespace-nowrap text-end">
                        {canManage(e.companyId) && <>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                          onClick={() => openEdit(e)}
                          aria-label={tr('Edit', 'تعديل')}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                          onClick={() => handleDelete(e)}
                          aria-label={tr('Delete', 'حذف')}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                        </>}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              {!loading && expenses.length === 0 && (
                <TableRow>
                  <TableCell colSpan={canManageAny ? 6 : 5} className="h-24 text-center text-muted-foreground">
                    {tr('No expenses recorded yet.', 'لا توجد مصروفات مسجلة بعد.')}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      <Dialog open={dialogOpen} onOpenChange={(v) => { if (!v) closeDialog(); else setDialogOpen(true); }}>
        <DialogContent className={paper.file ? 'sm:max-w-4xl' : 'sm:max-w-lg'}>
          <DialogHeader>
            <DialogTitle>{editing ? tr('Edit Expense', 'تعديل المصروف') : tr('Record Expense', 'تسجيل مصروف')}</DialogTitle>
            <DialogDescription>
              {editing
                ? tr('Changes update the ledger entry too. The date must be in an open period.', 'تُحدِّث التغييرات قيد الدفتر أيضًا. يجب أن يكون التاريخ ضمن فترة مفتوحة.')
                : tr('Capture a business expense. Only category and amount are required.', 'سجّل مصروف عمل. الفئة والمبلغ فقط مطلوبان.')}
            </DialogDescription>
          </DialogHeader>
          {!editing && <CreateTargetSelect choices={create.choices} target={formCompanyId} setTarget={setTarget} />}
          {!editing && <PaperPicker state={paper} />}
          {!editing && paper.paper?.vatAmount ? paper.paper.supplierVat && companies.find((c) => c.id === formCompanyId)?.taxNumber && (
            <p className="text-xs text-muted-foreground">{tr('This paper has VAT. Record it as a vendor bill instead to keep the VAT, so it can be claimed.', 'في هذه الورقة ضريبة قيمة مضافة. سجّلها كفاتورة مورد بدلًا من مصروف ليُحفظ مبلغ الضريبة وتمكن المطالبة به.')}</p>
          ) : null}
          <div className={paper.file && !editing ? 'grid items-start gap-4 sm:grid-cols-2' : undefined}>
          {!editing && <PaperPreview state={paper} className="sm:order-last" />}
          <div className="grid gap-3 py-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{tr('Category', 'الفئة')} *</Label>
              <Input
                value={form.category}
                onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                placeholder={tr('e.g. Utilities, Fuel, Office', 'مثال: مرافق، وقود، مكتب')}
              />
            </div>
            <div className="space-y-1">
              <Label>{tr('Amount', 'المبلغ')} *</Label>
              <Input
                type="number"
                value={form.amount}
                onChange={(e) => setForm((p) => ({ ...p, amount: e.target.value }))}
              />
              {note('amount', 'amount')}
            </div>
            <div className="space-y-1">
              <Label>{tr('Date', 'التاريخ')}</Label>
              <Input
                type="date"
                value={form.expenseDate}
                onChange={(e) => setForm((p) => ({ ...p, expenseDate: e.target.value }))}
              />
              {note('issueDate', 'expenseDate')}
            </div>
            <div className="space-y-1">
              <Label>{tr('Vendor', 'المورد')}</Label>
              <Input
                value={form.vendor}
                onChange={(e) => setForm((p) => ({ ...p, vendor: e.target.value }))}
              />
              {note('supplier', 'vendor')}
            </div>
            <div className="space-y-1">
              <Label>{tr('Receipt number', 'رقم الإيصال')}</Label>
              <Input
                value={form.reference}
                onChange={(e) => setForm((p) => ({ ...p, reference: e.target.value }))}
              />
              {note('reference', 'reference')}
            </div>
            <div className="space-y-1">
              <Label>{tr('Payment Method', 'طريقة الدفع')}</Label>
              <Input
                value={form.paymentMethod}
                onChange={(e) => setForm((p) => ({ ...p, paymentMethod: e.target.value }))}
                placeholder={tr('Cash, card, transfer…', 'نقدًا، بطاقة، تحويل…')}
              />
            </div>
            <div className="space-y-1">
              <Label>{tr('Project (optional)', 'المشروع (اختياري)')}</Label>
              <Select
                value={form.projectId || '__none__'}
                onValueChange={(v) => setForm((p) => ({ ...p, projectId: v === '__none__' ? '' : v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder={tr('No project', 'بدون مشروع')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{tr('No project', 'بدون مشروع')}</SelectItem>
                  {companyProjects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>{tr('Description', 'الوصف')}</Label>
              <Textarea
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              />
            </div>
          </div>
          </div>
          {editing && <RecordSupportPanel companyId={editing.companyId} entityType="expense" entityId={editing.id} title={tr('Receipt and files', 'الإيصال والملفات')} compact />}
          <DialogFooter>
            <Button variant="outline" onClick={closeDialog}>
              {tr('Cancel', 'إلغاء')}
            </Button>
            <Button onClick={handleCreate} disabled={saving || paper.busy}>
              {editing ? tr('Save Changes', 'حفظ التغييرات') : tr('Save Expense', 'حفظ المصروف')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
