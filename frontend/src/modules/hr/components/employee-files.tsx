'use client';

/**
 * A person's files on their employee record: contract, CV, passport, ID or
 * residence card, visa, certificates. HR adds files that count at once; a file
 * the person sends from My HR waits until HR approves it. Older files of a
 * kind stay as history under the current one.
 */
import * as React from 'react';
import { Check, Download, Eye, FileText, Trash2, Upload, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { readFileAsDataUrl } from '@/services/financeService';
import {
  addEmployeeFile, deleteEmployeeFile, EMPLOYEE_FILE_TYPES, getEmployeeFiles, getMyFiles, openEmployeeFile, reviewEmployeeFile,
  sendMyFile, takeBackMyFile, type EmployeeFile, type EmployeeFileType, type EmployeeFileUpload, type MyFilesRecord,
} from '@/services/hrService';

const MAX_BYTES = 10 * 1024 * 1024;

export const FILE_TYPE_LABELS: Record<EmployeeFileType, [string, string]> = {
  contract: ['Employment contract', 'عقد العمل'],
  cv: ['CV', 'السيرة الذاتية'],
  passport: ['Passport', 'جواز السفر'],
  id_card: ['Civil ID / residence card', 'البطاقة المدنية / الإقامة'],
  visa: ['Visa', 'التأشيرة'],
  certificate: ['Certificate', 'شهادة'],
  other: ['Other', 'أخرى'],
};

const today = () => new Date().toISOString().slice(0, 10);
const daysTo = (date: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) / 864e5);

/** Expired, or expiring within 60 days, as a small badge. */
export function ExpiryBadge({ expiresOn }: { expiresOn?: string }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  if (!expiresOn) return null;
  const days = daysTo(expiresOn);
  // Dates read left to right in Arabic too.
  const date = <bdi dir="ltr" className="tabular-nums">{expiresOn}</bdi>;
  if (days > 60) return <span className="text-xs text-muted-foreground">{tr('Expires', 'ينتهي')} {date}</span>;
  return (
    <Badge variant="outline" className={days < 0 ? 'border-rose-300 text-rose-700 dark:text-rose-300' : 'border-amber-300 text-amber-700 dark:text-amber-300'}>
      {days < 0 ? <>{tr('Expired', 'منتهٍ')} {date}</> : tr(`Expires in ${days} days`, `ينتهي بعد ${days} يوم`)}
    </Badge>
  );
}

const STATUS_TEXT: Record<EmployeeFile['status'], [string, string]> = {
  pending: ['Waiting for HR', 'بانتظار الموارد البشرية'],
  approved: ['Approved', 'معتمد'],
  rejected: ['Not approved', 'غير معتمد'],
};

type UploadForm = { fileType: EmployeeFileType; number: string; issuedOn: string; expiresOn: string; note: string; file: File | null };
const EMPTY: UploadForm = { fileType: 'passport', number: '', issuedOn: '', expiresOn: '', note: '', file: null };

/** The upload dialog: kind, the file, its number and dates. */
function UploadDialog({ open, onOpenChange, title, description, onSubmit }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string;
  onSubmit: (input: EmployeeFileUpload) => Promise<void>;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const [form, setForm] = React.useState<UploadForm>(EMPTY);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => { if (open) setForm(EMPTY); }, [open]);
  const badDates = !!(form.issuedOn && form.expiresOn && form.expiresOn < form.issuedOn);

  const submit = async () => {
    if (!form.file) return;
    if (form.file.size > MAX_BYTES) {
      toast({ variant: 'destructive', title: tr('The file is larger than 10 MB', 'الملف أكبر من 10 ميجابايت') });
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        fileType: form.fileType,
        fileName: form.file.name,
        mimeType: form.file.type || undefined,
        contentBase64: await readFileAsDataUrl(form.file),
        number: form.number.trim() || undefined,
        issuedOn: form.issuedOn || undefined,
        expiresOn: form.expiresOn || undefined,
        note: form.note.trim() || undefined,
      });
      onOpenChange(false);
    } catch (e: any) {
      toast({ variant: 'destructive', title: tr('Could not upload the file', 'تعذر رفع الملف'), description: e?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2">
            <Label>{tr('Kind', 'النوع')}</Label>
            <Select value={form.fileType} onValueChange={(v) => setForm((p) => ({ ...p, fileType: v as EmployeeFileType }))}>
              <SelectTrigger aria-label={tr('Kind', 'النوع')}><SelectValue /></SelectTrigger>
              <SelectContent>{EMPLOYEE_FILE_TYPES.map((t) => <SelectItem key={t} value={t}>{tr(...FILE_TYPE_LABELS[t])}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="employee-file-input">{tr('File (10 MB at most)', 'الملف (10 ميجابايت كحد أقصى)')}</Label>
            <Input id="employee-file-input" type="file" accept="application/pdf,image/*,.doc,.docx"
              onChange={(e) => setForm((p) => ({ ...p, file: e.target.files?.[0] ?? null }))} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="employee-file-number">{tr('Number', 'الرقم')}</Label>
            <Input id="employee-file-number" maxLength={80} value={form.number} onChange={(e) => setForm((p) => ({ ...p, number: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="employee-file-issued">{tr('Issued on', 'تاريخ الإصدار')}</Label>
            <Input id="employee-file-issued" type="date" value={form.issuedOn} onChange={(e) => setForm((p) => ({ ...p, issuedOn: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="employee-file-expires">{tr('Expires on', 'تاريخ الانتهاء')}</Label>
            <Input id="employee-file-expires" type="date" value={form.expiresOn} onChange={(e) => setForm((p) => ({ ...p, expiresOn: e.target.value }))} />
          </div>
          {badDates && <p className="text-xs text-destructive sm:col-span-2">{tr('The expiry date is before the issue date.', 'تاريخ الانتهاء قبل تاريخ الإصدار.')}</p>}
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="employee-file-note">{tr('Note', 'ملاحظة')}</Label>
            <Input id="employee-file-note" maxLength={500} value={form.note} onChange={(e) => setForm((p) => ({ ...p, note: e.target.value }))} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={submit} disabled={saving || !form.file || badDates}><Upload className="me-2 h-4 w-4" />{tr('Upload', 'رفع')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One file's line: kind, number, dates, status, and what the viewer may do with it. */
function FileRow({ file, mine, actions }: { file: EmployeeFile; mine?: boolean; actions?: React.ReactNode }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const open = (download: boolean) => openEmployeeFile(file, { mine, download })
    .catch((e: any) => toast({ variant: 'destructive', title: tr('Could not open the file', 'تعذر فتح الملف'), description: e?.message }));
  return (
    <li className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm ${!file.current && file.status === 'approved' ? 'opacity-60' : ''}`}>
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{tr(...FILE_TYPE_LABELS[file.fileType])}</span>
          {file.status !== 'approved'
            ? <Badge variant="outline" className={file.status === 'pending' ? 'border-amber-300' : 'border-rose-300'}>{tr(...STATUS_TEXT[file.status])}</Badge>
            : !file.current && <Badge variant="outline">{tr('Older copy', 'نسخة سابقة')}</Badge>}
          {file.current && <ExpiryBadge expiresOn={file.expiresOn} />}
        </div>
        <div className="truncate text-xs text-muted-foreground">
          <bdi>{file.fileName}</bdi>{file.number ? <> · <bdi>{file.number}</bdi></> : ''}
          {file.issuedOn ? <> · {tr('issued', 'إصدار')} <bdi dir="ltr" className="tabular-nums">{file.issuedOn}</bdi></> : ''}
          {file.sentBySelf ? ` · ${tr('sent by the employee', 'أرسله الموظف')}` : ''}
          {file.reviewNote ? ` · ${file.reviewNote}` : ''}
        </div>
      </div>
      <div className="flex items-center gap-1">
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={tr(`Open ${file.fileName}`, `فتح ${file.fileName}`)} onClick={() => open(false)}><Eye className="h-4 w-4" /></Button>
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={tr(`Download ${file.fileName}`, `تنزيل ${file.fileName}`)} onClick={() => open(true)}><Download className="h-4 w-4" /></Button>
        {actions}
      </div>
    </li>
  );
}

/** HR's view of one person's files. */
export function EmployeeFilesDialog({ employee, open, onOpenChange, canAdd, canReview, canDelete, onChanged }: {
  employee: { id: string; name: string } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canAdd: boolean;
  canReview: boolean;
  canDelete: boolean;
  onChanged?: () => void;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const confirm = useConfirm();
  const [files, setFiles] = React.useState<EmployeeFile[] | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const employeeId = employee?.id;

  const load = React.useCallback(async () => {
    if (!employeeId) return;
    try { setFiles(await getEmployeeFiles(employeeId)); }
    catch (e: any) { setFiles([]); toast({ variant: 'destructive', title: tr('Could not load the files', 'تعذر تحميل الملفات'), description: e?.message }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeeId]);
  React.useEffect(() => { if (open) { setFiles(null); void load(); } }, [open, load]);

  const changed = async () => { await load(); onChanged?.(); };
  const review = async (f: EmployeeFile, status: 'approved' | 'rejected') => {
    try { await reviewEmployeeFile(f.id, status); await changed(); }
    catch (e: any) { toast({ variant: 'destructive', title: tr('Could not save', 'تعذر الحفظ'), description: e?.message }); }
  };
  const remove = async (f: EmployeeFile) => {
    const ok = await confirm({ title: tr(`Delete ${f.fileName}?`, `حذف ${f.fileName}؟`), description: tr('The file is removed for good.', 'سيُحذف الملف نهائياً.'), destructive: true });
    if (!ok) return;
    try { await deleteEmployeeFile(f.id); await changed(); }
    catch (e: any) { toast({ variant: 'destructive', title: tr('Could not delete', 'تعذر الحذف'), description: e?.message }); }
  };

  const pending = (files ?? []).filter((f) => f.status === 'pending');
  const kept = (files ?? []).filter((f) => f.status !== 'pending');

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{tr(`Files of ${employee?.name ?? ''}`, `ملفات ${employee?.name ?? ''}`)}</DialogTitle>
            <DialogDescription>{tr('Seen by HR and by the employee only.', 'تراها الموارد البشرية والموظف نفسه فقط.')}</DialogDescription>
          </DialogHeader>
          {files === null ? <p className="text-sm text-muted-foreground">{tr('Loading…', 'جارٍ التحميل…')}</p> : (
            <div className="max-h-[60vh] space-y-4 overflow-y-auto">
              {pending.length > 0 && (
                <section className="space-y-1">
                  <h3 className="text-sm font-semibold">{tr('Sent by the employee, to review', 'أرسلها الموظف، للمراجعة')}</h3>
                  <ul className="divide-y rounded-md border border-amber-200 dark:border-amber-500/30">
                    {pending.map((f) => (
                      <FileRow key={f.id} file={f} actions={canReview && (
                        <>
                          <Button size="sm" variant="outline" className="h-8" onClick={() => review(f, 'approved')}><Check className="me-1 h-4 w-4" />{tr('Approve', 'اعتماد')}</Button>
                          <Button size="sm" variant="ghost" className="h-8" onClick={() => review(f, 'rejected')}><X className="me-1 h-4 w-4" />{tr('Turn down', 'رفض')}</Button>
                        </>
                      )} />
                    ))}
                  </ul>
                </section>
              )}
              {kept.length === 0 && pending.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tr('No files yet.', 'لا توجد ملفات بعد.')}</p>
              ) : kept.length > 0 && (
                <ul className="divide-y rounded-md border">
                  {kept.map((f) => (
                    <FileRow key={f.id} file={f} actions={canDelete && (
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:text-destructive" aria-label={tr(`Delete ${f.fileName}`, `حذف ${f.fileName}`)} onClick={() => remove(f)}><Trash2 className="h-4 w-4" /></Button>
                    )} />
                  ))}
                </ul>
              )}
            </div>
          )}
          <DialogFooter>
            {canAdd && <Button onClick={() => setUploading(true)}><Upload className="me-2 h-4 w-4" />{tr('Add a file', 'إضافة ملف')}</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <UploadDialog open={uploading} onOpenChange={setUploading} title={tr('Add a file', 'إضافة ملف')}
        description={tr('It counts at once. An older file of the same kind stays as history.', 'يُعتمد مباشرة، والنسخة السابقة من نفس النوع تبقى في السجل.')}
        onSubmit={async (input) => { if (employeeId) { await addEmployeeFile(employeeId, input); await changed(); } }} />
    </>
  );
}

/** My files in My HR: what HR keeps for me, and sending a new one for HR to approve. */
export function MyFilesCard() {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const [records, setRecords] = React.useState<MyFilesRecord[]>([]);
  const [sendTo, setSendTo] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try { setRecords(await getMyFiles()); } catch { setRecords([]); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  if (records.length === 0) return null;

  const takeBack = async (id: string) => {
    try { await takeBackMyFile(id); await load(); }
    catch (e: any) { toast({ variant: 'destructive', title: tr('Could not take it back', 'تعذر السحب'), description: e?.message }); }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-base"><FileText className="h-4 w-4" />{tr('My files', 'ملفاتي')}</CardTitle>
          <CardDescription>{tr('Contract, passport, ID… A file you send counts once HR approves it.', 'العقد والجواز والبطاقة… الملف الذي ترسله يُعتمد بعد موافقة الموارد البشرية.')}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {records.map((r) => (
          <div key={r.employeeId} className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              {records.length > 1 ? <span className="text-sm text-muted-foreground">{r.companyName}</span> : <span />}
              <Button size="sm" variant="outline" onClick={() => setSendTo(r.employeeId)}><Upload className="me-2 h-4 w-4" />{tr('Send a file', 'إرسال ملف')}</Button>
            </div>
            {r.files.length === 0 ? <p className="text-sm text-muted-foreground">{tr('No files yet.', 'لا توجد ملفات بعد.')}</p> : (
              <ul className="divide-y rounded-md border">
                {r.files.map((f) => (
                  <FileRow key={f.id} file={f} mine actions={f.status === 'pending' && (
                    <Button size="sm" variant="ghost" className="h-8" onClick={() => takeBack(f.id)}>{tr('Take back', 'سحب')}</Button>
                  )} />
                ))}
              </ul>
            )}
          </div>
        ))}
      </CardContent>
      <UploadDialog open={sendTo !== null} onOpenChange={(o) => { if (!o) setSendTo(null); }} title={tr('Send a file', 'إرسال ملف')}
        description={tr('HR checks it first. Until then nothing on your record changes.', 'تراجعه الموارد البشرية أولاً، وحتى ذلك الحين لا يتغير شيء في سجلك.')}
        onSubmit={async (input) => {
          if (!sendTo) return;
          await sendMyFile({ ...input, employeeId: sendTo });
          await load();
          toast({ title: tr('Sent to HR for approval', 'أُرسل إلى الموارد البشرية للموافقة') });
        }} />
    </Card>
  );
}
