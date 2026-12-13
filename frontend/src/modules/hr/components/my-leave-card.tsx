'use client';

/**
 * The person's own leave, on the HR record(s) linked to their login: balance,
 * their requests, and a request of their own. No HR rights are needed; every
 * request starts Pending and goes to the approvers of the company the person
 * is registered in (where their leave is counted and paid).
 */
import * as React from 'react';
import { CalendarPlus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { getMyLeave, requestMyLeave, type LeaveRequestStatus, type MyLeaveRecord } from '@/services/hrService';
import { LeaveFileAttach, LeaveFileLink, LeaveFilePicker, leaveUpload } from './leave-file';

const STATUS_TEXT: Record<LeaveRequestStatus, [string, string]> = {
  Pending: ['Waiting for approval', 'بانتظار الموافقة'],
  Approved: ['Approved', 'معتمدة'],
  Rejected: ['Rejected', 'مرفوضة'],
  Cancelled: ['Cancelled', 'ملغاة'],
};

const EMPTY = { employeeId: '', leaveTypeId: '', startDate: '', endDate: '', reason: '' };

/** `refreshKey` changes when the page's own list changed (an approval there may be one of mine). */
export function MyLeaveCard({ onChanged, refreshKey = 0 }: { onChanged?: () => void; refreshKey?: number }) {
  const { language } = useI18n();
  const { toast } = useToast();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [records, setRecords] = React.useState<MyLeaveRecord[]>([]);
  const [open, setOpen] = React.useState(false);
  const [form, setForm] = React.useState(EMPTY);
  const [saving, setSaving] = React.useState(false);
  /** A sick note or other excuse sent with the request. */
  const [file, setFile] = React.useState<File | null>(null);

  const load = React.useCallback(async () => {
    try {
      setRecords(await getMyLeave());
    } catch {
      setRecords([]);
    }
  }, []);
  React.useEffect(() => { void load(); }, [load, refreshKey]);

  if (records.length === 0) return null;
  const several = records.length > 1;
  const record = records.find((r) => r.employeeId === form.employeeId);
  const fmt = (d: Date) => new Date(d).toLocaleDateString();

  const start = () => {
    setForm({ ...EMPTY, employeeId: records[0].employeeId });
    setFile(null);
    setOpen(true);
  };

  const submit = async () => {
    if (!record || !form.startDate || !form.endDate) return;
    setSaving(true);
    try {
      await requestMyLeave({
        employeeId: record.employeeId,
        leaveTypeId: form.leaveTypeId || undefined,
        startDate: form.startDate,
        endDate: form.endDate,
        reason: form.reason.trim() || undefined,
        file: file ? await leaveUpload(file) : undefined,
      });
      setOpen(false);
      setFile(null);
      await load();
      onChanged?.();
      toast({ title: tr('Request sent for approval', 'أُرسل الطلب للموافقة') });
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not send the request', 'تعذر إرسال الطلب'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
        <div>
          <CardTitle className="text-base">{tr('My leave', 'إجازاتي')}</CardTitle>
          <CardDescription>{tr('Ask for leave yourself; it goes to your approvers.', 'اطلب إجازتك بنفسك، وتصل إلى المعتمدين لديك.')}</CardDescription>
        </div>
        <Button size="sm" onClick={start}>
          <CalendarPlus className="me-2 h-4 w-4" />{tr('Request leave', 'طلب إجازة')}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {records.map((r) => (
          <div key={r.employeeId} className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="text-muted-foreground">{tr('Registered in', 'مسجّل في')} <span className="font-medium text-foreground">{r.companyName}</span></span>
              <span>
                <span className="font-semibold tabular-nums">{r.balance.remaining}</span>
                <span className="text-muted-foreground"> / {r.balance.allowance} {tr('days left', 'يوم متبقٍ')}</span>
                {r.balance.pending > 0 && <span className="text-amber-600 dark:text-amber-400"> (+{r.balance.pending} {tr('waiting', 'بالانتظار')})</span>}
              </span>
            </div>
            {r.requests.length > 0 && (
              <ul className="divide-y rounded-md border text-sm">
                {r.requests.slice(0, 5).map((q) => (
                  <li key={q.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                    <span className="min-w-0">
                      <span className="tabular-nums">{fmt(q.startDate)} – {fmt(q.endDate)} <span className="text-muted-foreground">({q.days})</span></span>
                      {q.reason && <span className="block truncate text-xs text-muted-foreground" title={q.reason}>{q.reason}</span>}
                      <LeaveFileLink requestId={q.id} fileName={q.fileName} />
                      {q.status === 'Pending' && <LeaveFileAttach requestId={q.id} hasFile={Boolean(q.fileName)} onDone={() => { void load(); }} />}
                      {q.reviewNote && q.status === 'Rejected' && (
                        <span className="block whitespace-pre-wrap break-words text-xs text-destructive" dir="auto">{tr('Why rejected: ', 'سبب الرفض: ')}{q.reviewNote}</span>
                      )}
                    </span>
                    <Badge variant="outline">{tr(...STATUS_TEXT[q.status])}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr('Request leave', 'طلب إجازة')}</DialogTitle>
            <DialogDescription>{tr('It waits for approval; you are told when it is decided.', 'يبقى بانتظار الموافقة، وتصلك النتيجة عند البتّ فيه.')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            {several && (
              <div className="space-y-1">
                <Label>{tr('Registered in', 'مسجّل في')}</Label>
                <Select value={form.employeeId} onValueChange={(v) => setForm((p) => ({ ...p, employeeId: v, leaveTypeId: '' }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{records.map((r) => <SelectItem key={r.employeeId} value={r.employeeId}>{r.companyName}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            {record && record.leaveTypes.length > 0 && (
              <div className="space-y-1">
                <Label>{tr('Leave Type', 'نوع الإجازة')}</Label>
                <Select value={form.leaveTypeId || 'none'} onValueChange={(v) => setForm((p) => ({ ...p, leaveTypeId: v === 'none' ? '' : v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{tr('Not specified', 'غير محدد')}</SelectItem>
                    {record.leaveTypes.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>{tr('From', 'من')} *</Label>
                <Input type="date" value={form.startDate} onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label>{tr('To', 'إلى')} *</Label>
                <Input type="date" value={form.endDate} min={form.startDate || undefined} onChange={(e) => setForm((p) => ({ ...p, endDate: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-1">
              <Label>{tr('Reason', 'السبب')}</Label>
              <Textarea value={form.reason} onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))} />
            </div>
            <LeaveFilePicker value={file} onChange={setFile} id="my-leave-file" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>{tr('Cancel', 'إلغاء')}</Button>
            <Button onClick={submit} disabled={saving || !record || !form.startDate || !form.endDate}>{tr('Send', 'إرسال')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
