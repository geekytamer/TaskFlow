'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { displayName } from '@/lib/display-name';
import { transferEmployee, type Employee } from '@/services/hrService';

/**
 * Move a person to another company of the group from a date. The old
 * employment ends that day; the new one keeps their pay, login, hire date,
 * this year's leave and their files (POST /employees/:id/transfer).
 */
export function EmployeeTransferDialog({ employee, targets, companyName, onClose, onDone }: {
  employee: Employee | null;
  /** Companies the person may be moved to (HR rights there), without their own. */
  targets: string[];
  companyName: (id: string) => string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const [companyId, setCompanyId] = React.useState('');
  const [date, setDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (employee) { setCompanyId(''); setDate(new Date().toISOString().slice(0, 10)); }
  }, [employee]);

  const submit = async () => {
    if (!employee || !companyId || !date) return;
    setSaving(true);
    try {
      await transferEmployee(employee.id, companyId, date);
      toast({ title: tr('Moved', 'تم النقل'), description: tr(`${displayName(employee, language)} now works for ${companyName(companyId)}.`, `${displayName(employee, language)} صار مسجّل في ${companyName(companyId)}.`) });
      onDone();
      onClose();
    } catch (error: any) {
      const code = error?.details?.code;
      const description = code === 'LEAVE_PENDING'
        ? tr('They have leave waiting for a decision. Approve or reject it first.', 'عنده إجازة تنتظر قرار. وافق عليها أو ارفضها أول.')
        : code === 'ENDED'
          ? tr('This employment has already ended.', 'هذا السجل منتهي من قبل.')
          : error?.message;
      toast({ variant: 'destructive', title: tr('Could not move', 'تعذر النقل'), description });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!employee} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tr('Move to another company', 'نقل إلى شركة ثانية')}</DialogTitle>
          <DialogDescription>
            {employee && tr(
              `${displayName(employee, language)} leaves ${companyName(employee.companyId)} on this date. Their pay, login, start date, this year's leave and their files go with them. Old payslips and attendance stay in ${companyName(employee.companyId)}.`,
              `${displayName(employee, language)} ينتهي تسجيله في ${companyName(employee.companyId)} في هذا التاريخ. راتبه وحسابه وتاريخ تعيينه وإجازات هذي السنة وملفاته تنتقل معه. قسائم الراتب والحضور القديمة تبقى في ${companyName(employee.companyId)}.`,
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="transfer-company">{tr('New company', 'الشركة الجديدة')}</Label>
            <Select value={companyId} onValueChange={setCompanyId}>
              <SelectTrigger id="transfer-company"><SelectValue placeholder={tr('Choose a company', 'اختر شركة')} /></SelectTrigger>
              <SelectContent>{targets.map((id) => <SelectItem key={id} value={id}>{companyName(id)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="transfer-date">{tr('From', 'من تاريخ')}</Label>
            <Input id="transfer-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <p className="text-xs text-muted-foreground">{tr('Set their department and manager in the new company afterwards.', 'بعد النقل حدّد له القسم والمدير في الشركة الجديدة.')}</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={submit} disabled={saving || !companyId || !date}>{tr('Move', 'نقل')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
