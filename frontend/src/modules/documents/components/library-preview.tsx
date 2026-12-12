'use client';

/** A file seen without leaving the library or downloading it. */
import * as React from 'react';
import { Download, ExternalLink, FileQuestion, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { isPicture } from '../lib/thumb';

export interface PreviewTarget {
  /** Tells one file from the next. */
  key: string;
  name: string;
  mimeType?: string;
  note?: React.ReactNode;
  load: () => Promise<Blob>;
  /** The words inside, for a kind the browser can't show. */
  text?: () => Promise<string>;
  download: () => void;
  star?: { on: boolean; toggle: () => void };
  actions?: React.ReactNode;
}

type Shown = { kind: 'picture' | 'pdf'; url: string } | { kind: 'text'; text: string } | { kind: 'none' } | { kind: 'error'; message: string };

const kindOf = (target: PreviewTarget): 'picture' | 'pdf' | 'plain' | 'other' => {
  const type = target.mimeType ?? '';
  const name = target.name.toLowerCase();
  if (isPicture(type)) return 'picture';
  if (type === 'application/pdf' || (!type && name.endsWith('.pdf'))) return 'pdf';
  // Never a page of someone's HTML or SVG: those could run code as the person looking.
  if (type === 'text/plain' || type === 'text/csv') return 'plain';
  return 'other';
};

export function LibraryPreview({ target, onClose }: { target: PreviewTarget | null; onClose: () => void }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [shown, setShown] = React.useState<Shown | null>(null);
  const key = target?.key;

  React.useEffect(() => {
    if (!target) return undefined;
    let url = '';
    let gone = false;
    setShown(null);
    (async () => {
      const kind = kindOf(target);
      let next: Shown;
      try {
        if (kind === 'other') {
          const text = await target.text?.().catch(() => '') ?? '';
          next = text.trim() ? { kind: 'text', text } : { kind: 'none' };
        } else {
          const blob = await target.load();
          if (gone) return;
          if (kind === 'plain') next = { kind: 'text', text: (await blob.text()).slice(0, 200_000) };
          else {
            // The type shown is the one checked above, whatever the server said.
            url = URL.createObjectURL(new Blob([blob], { type: kind === 'pdf' ? 'application/pdf' : target.mimeType }));
            next = { kind, url };
          }
        }
      } catch (error: any) {
        next = { kind: 'error', message: error?.message ?? '' };
      }
      if (!gone) setShown(next);
    })();
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
    // One load per file: the rest of the target changes with every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex h-[92dvh] max-h-[92dvh] w-[96vw] max-w-5xl flex-col gap-3 p-4">
        <DialogHeader className="pe-8 text-start">
          <DialogTitle className="truncate text-base"><bdi>{target?.name}</bdi></DialogTitle>
          <DialogDescription asChild><div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{target?.note}</div></DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-hidden rounded-md border bg-muted/40">
          {!shown ? <Skeleton className="h-full w-full" />
            : shown.kind === 'picture'
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={shown.url} alt={target?.name ?? ''} className="h-full w-full object-contain" />
              : shown.kind === 'pdf' ? <iframe src={shown.url} title={target?.name} className="h-full w-full bg-white" />
                : shown.kind === 'text' ? <pre className="h-full overflow-auto whitespace-pre-wrap break-words p-4 font-sans text-sm leading-relaxed" dir="auto">{shown.text}</pre>
                  : (
                    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
                      <FileQuestion className="h-8 w-8 text-muted-foreground" aria-hidden />
                      <p className="font-medium">{shown.kind === 'error' ? tr('Could not open the file', 'تعذّر فتح الملف') : tr('This kind of file opens in its own program', 'هذا النوع يُفتح في برنامجه')}</p>
                      <p className="text-sm text-muted-foreground">{shown.kind === 'error' ? shown.message : tr('Download it to open it.', 'نزّله لفتحه.')}</p>
                    </div>
                  )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {target?.actions}
          <div className="ms-auto flex gap-1">
            {target?.star && (
              <Button variant="ghost" size="sm" onClick={target.star.toggle} aria-pressed={target.star.on}>
                <Star className={cn('h-4 w-4 sm:me-2', target.star.on && 'fill-primary text-primary')} aria-hidden />
                <span className="max-sm:sr-only">{target.star.on ? tr('Starred', 'في المفضلة') : tr('Star', 'أضف للمفضلة')}</span>
              </Button>
            )}
            {shown && 'url' in shown && (
              <Button variant="ghost" size="sm" asChild>
                <a href={shown.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4 sm:me-2" aria-hidden /><span className="max-sm:sr-only">{tr('New tab', 'نافذة جديدة')}</span></a>
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={target?.download}><Download className="me-2 h-4 w-4" aria-hidden />{tr('Download', 'تنزيل')}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
