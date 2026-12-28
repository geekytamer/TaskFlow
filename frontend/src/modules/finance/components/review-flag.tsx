'use client';

import * as React from 'react';
import { Flag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { setReviewFlag } from '@/services/financeService';
import { noteFor } from '../lib/note-language';
import type { ReviewFlag } from '../types';

const FLAGS: ReviewFlag[] = ['yellow', 'red'];
const chip: Record<ReviewFlag, string> = {
  yellow: 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300',
  red: 'bg-red-100 text-red-900 dark:bg-red-500/20 dark:text-red-300',
};
const icon: Record<ReviewFlag, string> = { yellow: 'fill-amber-400 text-amber-500', red: 'fill-red-500 text-red-600' };

/** The row behind a marked document, so it is seen while scrolling. */
export const reviewRow: Record<ReviewFlag, string> = {
  yellow: 'bg-amber-50 dark:bg-amber-500/5',
  red: 'bg-red-50 dark:bg-red-500/5',
};

function useFlagText() {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  return { tr, language, label: { yellow: tr('To check', 'للمراجعة'), red: tr('To correct', 'للتعديل') } as Record<ReviewFlag, string> };
}

type Marked = { id: string; reviewFlag?: ReviewFlag; reviewNote?: string };
export type ReviewMark = { reviewFlag?: ReviewFlag; reviewNote?: string };

/** Our own review mark under the document number: yellow to check, red to correct, with the reason. Never on the printed document. */
export function ReviewFlagMark({ kind, doc, canEdit, onSaved }: {
  kind: 'invoice' | 'vendor_bill'; doc: Marked; canEdit: boolean; onSaved: (mark: ReviewMark) => void;
}) {
  const { tr, language, label } = useFlagText();
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const [flag, setFlag] = React.useState<ReviewFlag>('yellow');
  const [note, setNote] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const current = doc.reviewFlag;

  const mark = current && (
    <span className={cn('mt-1 flex w-56 items-start gap-1.5 rounded px-1.5 py-1 text-start text-xs font-normal', chip[current])}>
      <Flag className={cn('mt-0.5 h-3 w-3 shrink-0', icon[current])} aria-hidden />
      <span className="min-w-0 whitespace-normal break-words"><span className="font-semibold">{label[current]}</span>{doc.reviewNote ? `: ${noteFor(doc.reviewNote, language)}` : ''}</span>
    </span>
  );
  if (!canEdit) return mark ?? null;

  const save = async (next: ReviewFlag | null) => {
    setSaving(true);
    try {
      const saved = await setReviewFlag(kind, doc.id, next, note.trim());
      setOpen(false);
      onSaved(saved);
      toast({ title: next ? tr('Mark saved', 'حُفظت العلامة') : tr('Mark removed', 'أُزيلت العلامة') });
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save the mark', 'تعذر حفظ العلامة'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={(next) => { if (next) { setFlag(current ?? 'yellow'); setNote(doc.reviewNote ?? ''); } setOpen(next); }}>
      <PopoverTrigger asChild>
        {mark ? (
          <button type="button" className="block rounded hover:opacity-80" title={tr('Change the mark', 'تغيير العلامة')}>{mark}</button>
        ) : (
          <button type="button" className="flex items-center gap-1 whitespace-nowrap text-xs font-normal text-muted-foreground hover:text-foreground">
            <Flag className="h-3 w-3" />{tr('Mark for review', 'علّمها للمراجعة')}
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80">
        <form onSubmit={(event) => { event.preventDefault(); void save(flag); }} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {FLAGS.map((f) => (
              <Button key={f} type="button" size="sm" variant="outline" aria-pressed={flag === f}
                className={cn(flag === f && cn(chip[f], 'ring-2 ring-ring'))} onClick={() => setFlag(f)}>
                <Flag className={cn('me-2 h-4 w-4', icon[f])} />{label[f]}
              </Button>
            ))}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`review-${doc.id}`}>{tr('What needs checking or correcting?', 'ما الذي يحتاج مراجعة أو تعديلًا؟')}</Label>
            <Textarea id={`review-${doc.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} />
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={saving || !note.trim()}>{tr('Save', 'حفظ')}</Button>
            {current && <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => void save(null)}>{tr('Done, remove the mark', 'تمت، أزل العلامة')}</Button>}
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/** One button per colour in use, with its count. Hidden when nothing is marked. */
export function ReviewFlagFilter({ docs, value, onChange }: { docs: Marked[]; value: string; onChange: (value: string) => void }) {
  const { label } = useFlagText();
  return (
    <>
      {FLAGS.map((f) => {
        const count = docs.filter((d) => d.reviewFlag === f).length;
        if (!count && value !== f) return null;
        return (
          <Button key={f} type="button" size="sm" variant="outline" aria-pressed={value === f}
            className={cn('h-9', value === f && cn(chip[f], 'ring-2 ring-ring'))} onClick={() => onChange(value === f ? 'all' : f)}>
            <Flag className={cn('me-2 h-4 w-4', icon[f])} />{label[f]}
            <span className="ms-2 tabular-nums">{count}</span>
          </Button>
        );
      })}
    </>
  );
}
