'use client';

/**
 * Bringing in the fingerprint device's month report. The file is read by every
 * company in view (each matches its own staff by device number): first a
 * preview, where a person on the device that nobody knows yet can be linked
 * to an employee, then the import itself. Days HR recorded by hand stay.
 */
import * as React from 'react';
import { FileUp, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/context/i18n-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { useToast } from '@/hooks/use-toast';
import { importDeviceReport } from '@/services/hrService';
import { doubleLinks, linksByCompany, mergePreviews, type CompanyPreview } from '../lib/attendance-month';

const MAX_BYTES = 10 * 1024 * 1024;

const readAsBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

export function DeviceImportDialog({ open, onOpenChange, companyIds, onDone }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The companies this person may record attendance in. */
  companyIds: string[];
  onDone: (month: string) => void;
}) {
  const { language } = useI18n();
  const { toast } = useToast();
  const { companyName } = useCompanyScope();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const several = companyIds.length > 1;
  const [file, setFile] = React.useState<{ name: string; data: string } | null>(null);
  const [previews, setPreviews] = React.useState<CompanyPreview[] | null>(null);
  const [failed, setFailed] = React.useState<string[]>([]);
  const [links, setLinks] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    if (open) return;
    setFile(null); setPreviews(null); setFailed([]); setLinks({}); setError(''); setBusy(false);
  }, [open]);

  const merged = previews ? mergePreviews(previews) : null;
  const twice = doubleLinks(links);

  const preview = async (picked: File) => {
    setError('');
    setPreviews(null);
    setLinks({});
    if (picked.size > MAX_BYTES) { setError(tr('The file is over 10 MB.', 'حجم الملف أكبر من 10 ميجابايت.')); return; }
    setBusy(true);
    try {
      const data = await readAsBase64(picked);
      setFile({ name: picked.name, data });
      const answers = await Promise.allSettled(companyIds.map((id) => importDeviceReport(id, { file: data, fileName: picked.name, dryRun: true })));
      const ok: CompanyPreview[] = [];
      const bad: string[] = [];
      answers.forEach((a, i) => (a.status === 'fulfilled' ? ok.push({ companyId: companyIds[i], preview: a.value }) : bad.push(companyIds[i])));
      // The file itself is wrong: every company says so the same way.
      if (!ok.length) {
        const reason = answers.find((a): a is PromiseRejectedResult => a.status === 'rejected')?.reason;
        setError(reason?.message || tr('The file could not be read.', 'تعذرت قراءة الملف.'));
        return;
      }
      setPreviews(ok);
      setFailed(bad);
    } catch (e: any) {
      setError(e?.message || tr('The file could not be read.', 'تعذرت قراءة الملف.'));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!file || !previews || twice.length) return;
    setBusy(true);
    const perCompany = linksByCompany(links);
    let days = 0;
    const errors: string[] = [];
    for (const { companyId } of previews) {
      try {
        const done = await importDeviceReport(companyId, { file: file.data, fileName: file.name, dryRun: false, link: perCompany[companyId] });
        days += done.daysWritten;
      } catch (e: any) {
        errors.push(`${companyName(companyId)}: ${e?.message ?? ''}`);
      }
    }
    setBusy(false);
    if (errors.length) {
      toast({ variant: 'destructive', title: tr('Some companies were not imported', 'لم يُستورد بعض الشركات'), description: errors.join(' · ') });
    } else {
      toast({ title: tr(`Imported ${days} days`, `تم استيراد ${days} يومًا`) });
    }
    onOpenChange(false);
    onDone(merged?.from.slice(0, 7) ?? '');
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{tr('Import from the fingerprint device', 'استيراد من جهاز البصمة')}</DialogTitle>
          <DialogDescription>
            {tr('Export the month’s attendance records from the device (.xls) and choose the file. The first punch of a day is the arrival, the last the departure.',
              'صدّر سجلات الحضور الشهرية من الجهاز (.xls) واختر الملف. أول بصمة في اليوم هي الحضور وآخر بصمة هي الانصراف.')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <label className="flex cursor-pointer items-center gap-3 rounded-md border border-dashed p-4 hover:bg-muted/50">
            {busy && !previews ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : <FileUp className="h-5 w-5 text-muted-foreground" />}
            <span className="text-sm">{file ? file.name : tr('Choose the device file (.xls)', 'اختر ملف الجهاز (.xls)')}</span>
            <input type="file" accept=".xls,application/vnd.ms-excel" className="sr-only" disabled={busy}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void preview(f); }} />
          </label>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

          {merged && (
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-md bg-muted/50 px-3 py-2 tabular-nums">
                <span>{tr('Period', 'الفترة')}: <b>{merged.from} → {merged.to}</b></span>
                <span>{tr('Matched', 'مطابَق')}: <b>{merged.matched.length}</b></span>
                <span>{tr('Days', 'الأيام')}: <b>{merged.daysWritten}</b></span>
                {merged.keptManual > 0 && <span>{tr('Kept as recorded by hand', 'تبقى كما سُجّلت يدويًا')}: <b>{merged.keptManual}</b></span>}
              </div>
              {failed.length > 0 && (
                <p className="text-amber-700 dark:text-amber-400">
                  {tr('Not read in', 'لم تُقرأ في')}: {failed.map(companyName).join('، ')}
                </p>
              )}

              {merged.unmatched.length > 0 && (
                <div className="space-y-2">
                  <p className="font-medium">
                    {tr('On the device but not linked to an employee', 'في الجهاز وغير مربوط بموظف')} ({merged.unmatched.length})
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {tr('Pick the employee for each number to link it now; left alone, that person is not imported. The link is kept for next month.',
                      'اختر الموظف لكل رقم لربطه الآن؛ ومن يُترك لا يُستورد. يبقى الربط للأشهر القادمة.')}
                  </p>
                  <ul className="max-h-64 divide-y overflow-y-auto rounded-md border">
                    {merged.unmatched.map((u) => (
                      <li key={u.deviceId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <div className="min-w-0">
                          <span className="font-mono text-xs text-muted-foreground">#{u.deviceId}</span>{' '}
                          <span className="font-medium">{u.name || '—'}</span>
                          <span className="text-xs text-muted-foreground"> · {u.days} {tr('days', 'يوم')}</span>
                        </div>
                        <Label className="sr-only" htmlFor={`link-${u.deviceId}`}>{tr(`Employee for device number ${u.deviceId}`, `الموظف لرقم الجهاز ${u.deviceId}`)}</Label>
                        <Select value={links[u.deviceId] || 'skip'} onValueChange={(v) => setLinks((p) => ({ ...p, [u.deviceId]: v === 'skip' ? '' : v }))}>
                          <SelectTrigger id={`link-${u.deviceId}`} className="w-60"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="skip">{tr('Skip', 'تجاهل')}</SelectItem>
                            {merged.unlinked.map((e) => (
                              <SelectItem key={e.key} value={e.key}>{e.name}{several ? ` — ${companyName(e.companyId)}` : ''}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </li>
                    ))}
                  </ul>
                  {twice.length > 0 && (
                    <p className="text-destructive" role="alert">{tr('One employee is picked for two device numbers.', 'تم اختيار موظف واحد لرقمين في الجهاز.')}</p>
                  )}
                </div>
              )}

              {merged.matched.length > 0 && (
                <details className="rounded-md border px-3 py-2">
                  <summary className="cursor-pointer font-medium">{tr('Matched employees', 'الموظفون المطابَقون')} ({merged.matched.length})</summary>
                  <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                    {merged.matched.map((m) => (
                      <li key={`${m.companyId}-${m.deviceId}`} className="flex items-center gap-2">
                        <Badge variant="outline" className="font-mono">#{m.deviceId}</Badge>
                        <span className="truncate">{m.employeeName}</span>
                        <span className="text-xs text-muted-foreground">{m.days}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={confirm} disabled={busy || !merged || twice.length > 0 || (merged.matched.length === 0 && !Object.values(links).some(Boolean))}>
            {busy && previews ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : null}
            {tr('Import', 'استيراد')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
