'use client';
/** The excuse behind a leave request: a sick note or any other paper (owner 2026-12-13). */
import * as React from 'react';
import { Paperclip, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { readFileAsDataUrl } from '@/services/financeService';
import { openLeaveFile, putLeaveFile, type LeaveFileUpload } from '@/services/hrService';

const MAX_BYTES = 10 * 1024 * 1024;

export async function leaveUpload(file: File): Promise<LeaveFileUpload> {
  return { fileName: file.name, mimeType: file.type || undefined, contentBase64: await readFileAsDataUrl(file) };
}

/** Choosing the file in a request form. */
export function LeaveFilePicker({ value, onChange, id = 'leave-file' }: { value: File | null; onChange: (file: File | null) => void; id?: string }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const input = React.useRef<HTMLInputElement | null>(null);
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{tr('Attachment (sick note or excuse)', 'المرفق (تقرير طبي أو عذر)')}</Label>
      <input
        ref={input}
        id={id}
        type="file"
        accept="image/*,application/pdf"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          e.target.value = '';
          if (file && file.size > MAX_BYTES) {
            toast({ variant: 'destructive', title: tr('The file is over 10 MB.', 'الملف أكبر من ١٠ ميغا.') });
            return;
          }
          onChange(file);
        }}
      />
      {value ? (
        <div className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
          <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <bdi className="min-w-0 flex-1 truncate">{value.name}</bdi>
          <Button type="button" variant="ghost" size="icon" className="h-6 w-6" onClick={() => onChange(null)} aria-label={tr('Remove the file', 'إزالة الملف')}>
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}>
          <Paperclip className="me-1.5 h-3.5 w-3.5" aria-hidden />{tr('Attach a file', 'إرفاق ملف')}
        </Button>
      )}
    </div>
  );
}

/** The attached file on a request: opens it. */
export function LeaveFileLink({ requestId, fileName }: { requestId: string; fileName?: string }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  if (!fileName) return null;
  return (
    <button
      type="button"
      className="mt-0.5 flex max-w-[16rem] items-center gap-1 text-xs text-primary hover:underline"
      onClick={() => { openLeaveFile(requestId).catch((e) => toast({ variant: 'destructive', title: tr('Could not open the file', 'تعذّر فتح الملف'), description: e?.message })); }}
    >
      <Paperclip className="h-3 w-3 shrink-0" aria-hidden />
      <bdi className="truncate">{fileName}</bdi>
    </button>
  );
}

/** Attaching (or replacing) the file of a request already sent, while it waits. */
export function LeaveFileAttach({ requestId, hasFile, onDone }: { requestId: string; hasFile: boolean; onDone: () => void }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const input = React.useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = React.useState(false);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*,application/pdf"
        className="sr-only"
        aria-hidden
        tabIndex={-1}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (file.size > MAX_BYTES) { toast({ variant: 'destructive', title: tr('The file is over 10 MB.', 'الملف أكبر من ١٠ ميغا.') }); return; }
          setBusy(true);
          try {
            await putLeaveFile(requestId, await leaveUpload(file));
            toast({ title: tr('File attached', 'تم إرفاق الملف') });
            onDone();
          } catch (error: any) {
            toast({ variant: 'destructive', title: tr('Could not attach the file', 'تعذّر إرفاق الملف'), description: error?.message });
          } finally {
            setBusy(false);
          }
        }}
      />
      <button type="button" disabled={busy} className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline disabled:opacity-50" onClick={() => input.current?.click()}>
        <Paperclip className="h-3 w-3" aria-hidden />
        {busy ? tr('Attaching…', 'جارٍ الإرفاق…') : hasFile ? tr('Replace the file', 'استبدال الملف') : tr('Attach a file', 'إرفاق ملف')}
      </button>
    </>
  );
}
