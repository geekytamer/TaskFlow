'use client';

/** Where a contract, a design or an invoice stands, in the same colours everywhere in the library. */
import { Badge } from '@/components/ui/badge';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import type { PayState, ReviewStatus, TermState } from '@/services/libraryService';

type Tone = 'good' | 'wait' | 'bad' | 'quiet';
export interface Choice<T extends string> { value: T; en: string; ar: string; tone: Tone }

export const REVIEWS: Array<Choice<ReviewStatus>> = [
  { value: 'draft', en: 'Draft', ar: 'مسودة', tone: 'quiet' },
  { value: 'waiting', en: 'Waiting for approval', ar: 'بانتظار الموافقة', tone: 'wait' },
  { value: 'changes', en: 'Changes asked', ar: 'مطلوب تعديل', tone: 'bad' },
  { value: 'approved', en: 'Approved', ar: 'معتمد', tone: 'good' },
];
export const TERMS: Array<Choice<TermState>> = [
  { value: 'active', en: 'Active', ar: 'ساري', tone: 'good' },
  { value: 'soon', en: 'Ends within 60 days', ar: 'ينتهي خلال ٦٠ يوماً', tone: 'wait' },
  { value: 'expired', en: 'Ended', ar: 'منتهي', tone: 'bad' },
  { value: 'open', en: 'No end date', ar: 'بلا تاريخ انتهاء', tone: 'quiet' },
];
export const PAYS: Array<Choice<PayState>> = [
  { value: 'unpaid', en: 'Unpaid', ar: 'غير مدفوعة', tone: 'wait' },
  { value: 'overdue', en: 'Overdue', ar: 'متأخرة', tone: 'bad' },
  { value: 'paid', en: 'Paid', ar: 'مدفوعة', tone: 'good' },
  { value: 'draft', en: 'Draft', ar: 'مسودة', tone: 'quiet' },
];

const TONES: Record<Tone, string> = {
  good: 'border-emerald-600/40 text-emerald-700 dark:text-emerald-400',
  wait: 'border-amber-500/60 text-amber-700 dark:text-amber-400',
  bad: 'border-red-500/50 text-red-700 dark:text-red-400',
  quiet: 'text-muted-foreground',
};

export function StateBadge<T extends string>({ of, value, className }: { of: Array<Choice<T>>; value: T | undefined; className?: string }) {
  const { language } = useI18n();
  const state = of.find((s) => s.value === value);
  if (!state) return null;
  return <Badge variant="outline" className={cn('whitespace-nowrap bg-background font-medium', TONES[state.tone], className)}>{language === 'ar' ? state.ar : state.en}</Badge>;
}
