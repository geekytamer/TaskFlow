'use client';

import * as React from 'react';
import { ToastAction } from '@/components/ui/toast';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { assistantStatusOnce } from '@/services/assistantService';
import { createRecordAttachment, readFileAsDataUrl, readSupplierPaper } from '@/services/financeService';
import { isApiError } from '@/lib/api-client';
import { PaperFileError, preparePaper } from '../lib/paper-file';
import type { Paper } from '../lib/paper-form';

const MAX_ATTACHMENT = 20 * 1024 * 1024;

/**
 * The paper behind a new bill or expense: chosen, read, shown beside the fields
 * and attached once the record is saved. A paper that cannot be read is still attached.
 */
export function usePaper(kind: 'vendor_bill' | 'expense', companyId: string, onRead: (paper: Paper) => void) {
  const { language } = useI18n();
  const { toast } = useToast();
  const tr = React.useCallback((en: string, ar: string) => (language === 'ar' ? ar : en), [language]);
  const [available, setAvailable] = React.useState(false);
  const [file, setFile] = React.useState<File | null>(null);
  const [url, setUrl] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [paper, setPaper] = React.useState<Paper | null>(null);
  const [error, setError] = React.useState('');
  const ticket = React.useRef(0);
  const report = React.useRef(onRead);
  React.useEffect(() => { report.current = onRead; });

  React.useEffect(() => { void assistantStatusOnce().then((s) => setAvailable(Boolean(s.readsPapers))); }, []);
  React.useEffect(() => {
    if (!file) { setUrl(''); return undefined; }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  const clear = React.useCallback(() => {
    ticket.current += 1;
    setFile(null); setPaper(null); setError(''); setBusy(false);
  }, []);

  const read = React.useCallback(async (ready: File) => {
    const mine = ++ticket.current;
    setBusy(true); setError(''); setPaper(null);
    try {
      const answer = await readSupplierPaper(kind, companyId, await readFileAsDataUrl(ready));
      // Closed, or another paper or company chosen, while this one was being read.
      if (mine !== ticket.current) return;
      setPaper(answer);
      if (answer.kind === 'other') setError(tr('This does not look like a bill or a receipt, so nothing was filled in.', 'لا تبدو هذه فاتورة أو إيصالًا، فلم تُعبّأ أي خانة.'));
      else report.current(answer);
    } catch (err) {
      if (mine !== ticket.current) return;
      const code = isApiError(err) ? (err.details as { code?: string } | undefined)?.code : undefined;
      setError({
        PAPER_UNAVAILABLE: tr('Papers cannot be read right now. Type it in; the file will still be attached.', 'قراءة الأوراق غير متاحة الآن. أدخل البيانات يدويًا، وسيُرفق الملف.'),
        PAPER_OFF: tr('Papers cannot be read right now. Type it in; the file will still be attached.', 'قراءة الأوراق غير متاحة الآن. أدخل البيانات يدويًا، وسيُرفق الملف.'),
        PAPER_RATE: tr('You have read 30 papers in the last hour. Type this one in, or try again later.', 'قرأت 30 ورقة خلال الساعة الماضية. أدخل هذه يدويًا أو حاول لاحقًا.'),
        PAPER_TOO_LONG: tr('Only files of up to 5 pages can be read. Type it in; the file will still be attached.', 'يمكن قراءة ملف حتى 5 صفحات فقط. أدخل البيانات يدويًا، وسيُرفق الملف.'),
        ASSISTANT_OFF: tr('The assistant is turned off for you in this company, so papers are not read here.', 'المساعد متوقف لك في هذه الشركة، لذلك لا تُقرأ الأوراق هنا.'),
      }[code ?? ''] ?? tr('The paper could not be read. Try a clearer photo, or type it in.', 'تعذّرت قراءة الورقة. جرّب صورة أوضح أو أدخل البيانات يدويًا.'));
    } finally {
      if (mine === ticket.current) setBusy(false);
    }
  }, [kind, companyId, tr]);

  const choose = async (chosen: File) => {
    clear();
    const mine = ticket.current;
    setBusy(true);
    try {
      const ready = await preparePaper(chosen);
      if (mine !== ticket.current) return;
      setFile(ready);
      await read(ready);
    } catch (err) {
      if (mine !== ticket.current) return;
      setBusy(false);
      const code = err instanceof PaperFileError ? err.code : 'photo';
      const keep = code !== 'type' && chosen.size <= MAX_ATTACHMENT;
      if (keep) setFile(chosen);
      setError(code === 'type' ? tr('Use a photo (JPG, PNG or WebP) or a PDF.', 'استخدم صورة (JPG أو PNG أو WebP) أو ملف PDF.')
        : code === 'size' ? (keep ? tr('Files over 10 MB are not read. Type it in; the file will still be attached.', 'لا تُقرأ الملفات الأكبر من 10 ميغابايت. أدخل البيانات يدويًا، وسيُرفق الملف.') : tr('The file is too large.', 'الملف كبير جدًا.'))
          : keep ? tr('This browser cannot open the photo. Type it in, and the file will still be attached, or use a JPG.', 'لا يستطيع هذا المتصفح فتح الصورة. أدخل البيانات يدويًا وسيُرفق الملف، أو استخدم صورة JPG.') : tr('The file is too large.', 'الملف كبير جدًا.'));
    }
  };

  // What was read was checked against one company: for another it is read again only when asked.
  const company = React.useRef(companyId);
  React.useEffect(() => {
    if (company.current === companyId) return;
    company.current = companyId;
    ticket.current += 1;
    setBusy(false); setPaper(null); setError('');
  }, [companyId]);

  /** After saving: files the paper on the record. A failure never loses the record; it offers to try again. */
  const attachTo = async (recordCompanyId: string, recordId: string) => {
    const chosen = file;
    if (!chosen) return;
    const attach = async () => {
      try {
        await createRecordAttachment(recordCompanyId, kind, recordId, { fileName: chosen.name, mimeType: chosen.type || undefined, sizeBytes: chosen.size, contentBase64: await readFileAsDataUrl(chosen) });
        return true;
      } catch (err) {
        toast({
          variant: 'destructive', duration: 60_000,
          title: tr('Saved, but the paper was not attached', 'حُفظ السجل، لكن لم تُرفق الورقة'),
          description: isApiError(err) ? err.message : undefined,
          action: <ToastAction altText={tr('Try again', 'حاول مرة أخرى')} onClick={() => { void attach().then((ok) => { if (ok) toast({ title: tr('Paper attached', 'أُرفقت الورقة') }); }); }}>{tr('Try again', 'حاول مرة أخرى')}</ToastAction>,
        });
        return false;
      }
    };
    await attach();
  };

  return { available, file, url, busy, paper, error, choose, clear, readAgain: () => { if (file) void read(file); }, attachTo, tr };
}

export type PaperState = ReturnType<typeof usePaper>;
