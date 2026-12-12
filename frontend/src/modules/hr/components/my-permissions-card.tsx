'use client';

/**
 * The person's own permissions to arrive late or leave early: asked before
 * the day, or after it (the time it happened and why). It goes to the
 * company's approvers; approved, those minutes are not counted.
 */
import * as React from 'react';
import { Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { cancelMyPermission, getMyPermissions, requestMyPermission, type MyPermissionsRecord, type PermissionKind } from '@/services/hrService';
import { PERMISSION_STATUS, PermissionFields } from './attendance-permissions';

const EMPTY = { employeeId: '', date: '', kind: 'late' as PermissionKind, time: '', reason: '' };

export function MyPermissionsCard({ onChanged }: { onChanged?: () => void }) {
  const { language } = useI18n();
  const { toast } = useToast();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [records, setRecords] = React.useState<MyPermissionsRecord[]>([]);
  const [open, setOpen] = React.useState(false);
  const [form, setForm] = React.useState(EMPTY);
  const [saving, setSaving] = React.useState(false);

  const load = React.useCallback(async () => {
    try { setRecords(await getMyPermissions()); } catch { setRecords([]); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  if (records.length === 0) return null;

  const submit = async () => {
    if (!form.employeeId || !form.date || !form.time) return;
    setSaving(true);
    try {
      await requestMyPermission({ employeeId: form.employeeId, date: form.date, kind: form.kind, time: form.time, reason: form.reason.trim() || undefined });
      setOpen(false);
      await load();
      onChanged?.();
      toast({ title: tr('Request sent for approval', 'أُرسل الطلب للموافقة') });
    } catch (e: any) {
      toast({ variant: 'destructive', title: tr('Could not send the request', 'تعذر إرسال الطلب'), description: e?.message });
    } finally {
      setSaving(false);
    }
  };

  const cancel = async (id: string) => {
    try { await cancelMyPermission(id); await load(); onChanged?.(); }
    catch (e: any) { toast({ variant: 'destructive', title: tr('Could not cancel', 'تعذر الإلغاء'), description: e?.message }); }
  };

  const kindText = (k: PermissionKind, time: string) => (k === 'late' ? tr(`Late, by ${time}`, `تأخير حتى ${time}`) : tr(`Early, from ${time}`, `انصراف من ${time}`));

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
        <div>
          <CardTitle className="text-base">{tr('My permissions', 'استئذاناتي')}</CardTitle>
          <CardDescription>{tr('To arrive late or leave early: before the day, or after it with the time and the reason.', 'للتأخير أو الانصراف المبكر: قبل اليوم، أو بعده مع الوقت والسبب.')}</CardDescription>
        </div>
        <Button size="sm" onClick={() => { setForm({ ...EMPTY, employeeId: records[0].employeeId }); setOpen(true); }}>
          <Clock className="me-2 h-4 w-4" />{tr('Ask permission', 'طلب استئذان')}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {records.map((r) => (
          <div key={r.employeeId} className="space-y-2">
            {records.length > 1 && <div className="text-sm text-muted-foreground">{r.companyName}</div>}
            {r.permissions.length === 0 ? (
              <p className="text-sm text-muted-foreground">{tr('None yet.', 'لا يوجد بعد.')}</p>
            ) : (
              <ul className="divide-y rounded-md border text-sm">
                {r.permissions.slice(0, 8).map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                    <span className="min-w-0">
                      <span className="tabular-nums">{p.date} · {kindText(p.kind, p.time)}</span>
                      {p.reviewNote && p.status === 'Rejected' && (
                        <span className="block whitespace-pre-wrap break-words text-xs text-destructive" dir="auto">{tr('Why rejected: ', 'سبب الرفض: ')}{p.reviewNote}</span>
                      )}
                    </span>
                    <span className="flex items-center gap-2">
                      <Badge variant={p.status === 'Approved' ? 'default' : 'outline'}>{tr(...PERMISSION_STATUS[p.status])}</Badge>
                      {p.status === 'Pending' && <Button size="sm" variant="ghost" className="h-7" onClick={() => cancel(p.id)}>{tr('Cancel', 'إلغاء')}</Button>}
                    </span>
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
            <DialogTitle>{tr('Ask permission', 'طلب استئذان')}</DialogTitle>
            <DialogDescription>{tr('It goes to your manager, then HR. Approved, the minutes are not counted against you.', 'يصل إلى مسؤولك ثم الموارد البشرية. وعند الموافقة لا تُحسب عليك الدقائق.')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            {records.length > 1 && (
              <div className="space-y-1">
                <Label>{tr('Registered in', 'مسجّل في')}</Label>
                <Select value={form.employeeId} onValueChange={(v) => setForm((p) => ({ ...p, employeeId: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{records.map((r) => <SelectItem key={r.employeeId} value={r.employeeId}>{r.companyName}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            <PermissionFields form={form} setForm={setForm} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>{tr('Cancel', 'إلغاء')}</Button>
            <Button onClick={submit} disabled={saving || !form.date || !form.time}>{tr('Send', 'إرسال')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
