'use client';

import * as React from 'react';
import { AlertTriangle, ExternalLink, FileText, Loader2, RefreshCw, ScanText, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { PaperState } from '../hooks/use-paper';
import { warningText, type PaperField } from '../lib/paper-form';

/** "Read from a photo or file", and what came of it. */
export function PaperPicker({ state }: { state: PaperState }) {
  const { tr, busy, file, error, paper } = state;
  const input = React.useRef<HTMLInputElement>(null);
  if (!state.available) return null;
  return (
    <div className="space-y-2 rounded-lg border border-dashed p-3">
      <input
        ref={input} type="file" className="hidden" accept="image/*,application/pdf"
        aria-label={tr('Photo or file of the paper', 'صورة الورقة أو ملفها')}
        onChange={(e) => { const chosen = e.target.files?.[0]; e.target.value = ''; if (chosen) void state.choose(chosen); }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <ScanText className="me-2 h-4 w-4" />}
          {busy ? tr('Reading…', 'جارٍ القراءة…') : file ? tr('Choose another paper', 'اختر ورقة أخرى') : tr('Read from a photo or file', 'اقرأ من صورة أو ملف')}
        </Button>
        {file && !busy && !paper && (
          <Button type="button" variant="ghost" size="sm" onClick={state.readAgain}><RefreshCw className="me-2 h-4 w-4" />{tr('Read again', 'أعد القراءة')}</Button>
        )}
        {file && (
          <Button type="button" variant="ghost" size="sm" onClick={state.clear}><X className="me-2 h-4 w-4" />{tr('Remove the paper', 'أزل الورقة')}</Button>
        )}
      </div>
      <div role="status" aria-live="polite" className="text-xs">
        {error ? <p className="text-amber-700 dark:text-amber-400">{error}</p>
          : paper ? <p>{tr('Compare every field with the paper before saving. The paper is attached when you save.', 'قارن كل خانة بالورقة قبل الحفظ. تُرفق الورقة عند الحفظ.')}</p>
            : <p className="text-muted-foreground">{tr('The photo or PDF is sent to Claude (Anthropic) to be read.', 'تُرسل الصورة أو ملف PDF إلى Claude (شركة Anthropic) لقراءتها.')}</p>}
      </div>
    </div>
  );
}

/** The paper itself, to compare with. */
export function PaperPreview({ state, className }: { state: PaperState; className?: string }) {
  const { tr, file, url } = state;
  if (!file || !url) return null;
  return (
    <div className={className}>
      <div className="overflow-auto rounded-lg border bg-muted/30">
        {file.type === 'application/pdf'
          ? <iframe src={url} title={tr('The paper', 'الورقة')} className="hidden h-[60vh] w-full sm:block" />
          // eslint-disable-next-line @next/next/no-img-element
          : file.type === 'image/jpeg' ? <img src={url} alt={tr('The paper', 'الورقة')} className="max-h-[35vh] w-full object-contain sm:max-h-[60vh]" /> : null}
      </div>
      <a href={url} target="_blank" rel="noreferrer" className="mt-1 inline-flex max-w-full items-center gap-1 text-xs text-primary hover:underline">
        <FileText className="h-3.5 w-3.5 shrink-0" /><bdi className="truncate">{file.name}</bdi><ExternalLink className="h-3 w-3 shrink-0" />
      </a>
    </div>
  );
}

/** Under a field: that its value came from the paper, and what to check. `edited`: the person changed it since. `blank`: what an empty field means. */
export function PaperNote({ state, field, filled, edited, blank }: { state: PaperState; field: PaperField; filled: boolean; edited: boolean; blank?: string }) {
  const { paper, tr } = state;
  if (!paper || edited) return null;
  const warnings = paper.warnings.filter((w) => w.field === field);
  return (
    <div className="space-y-0.5 text-xs">
      {filled && <p className="text-muted-foreground">{blank ?? tr('Read from the paper', 'مقروء من الورقة')}</p>}
      {warnings.map((w) => (
        <p key={`${w.code}${w.id ?? ''}`} className="flex items-start gap-1 text-amber-700 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>
            {warningText(w, paper, tr)}
            {w.recordType === 'vendor_bill' && w.id && <> <a className="underline" target="_blank" rel="noreferrer" href={`/finance?tab=payables&bill=${encodeURIComponent(w.id)}`}>{tr('Open it', 'افتحها')}</a></>}
          </span>
        </p>
      ))}
    </div>
  );
}
