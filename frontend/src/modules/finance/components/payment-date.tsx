'use client';

import * as React from 'react';
import { format } from 'date-fns';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';

/** The day money moved, corrected in place: old payments carry the day they were typed in. */
export function PaymentDate({ paidAt, onSave }: { paidAt: Date; onSave: (day: string) => Promise<void> }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const [day, setDay] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  if (day === null) {
    return (
      <button
        type="button"
        className="flex items-center gap-1 whitespace-nowrap hover:underline"
        aria-label={tr('Change the payment date', 'تعديل تاريخ الدفعة')}
        onClick={() => setDay(format(paidAt, 'yyyy-MM-dd'))}
      >
        {format(paidAt, 'MMM d, yyyy')}
        <Pencil className="h-3 w-3 text-muted-foreground" />
      </button>
    );
  }

  const save = async () => {
    setSaving(true);
    try {
      await onSave(day);
      setDay(null);
      toast({ title: tr('Payment date changed', 'عُدّل تاريخ الدفعة') });
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not change the date', 'تعذر تعديل التاريخ'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Input type="date" className="h-8 w-36" value={day} max={format(new Date(), 'yyyy-MM-dd')} onChange={(e) => setDay(e.target.value)} aria-label={tr('Payment date', 'تاريخ الدفعة')} autoFocus />
      <Button size="sm" className="h-8" disabled={saving || !day} onClick={save}>{tr('Save', 'حفظ')}</Button>
      <Button size="sm" variant="ghost" className="h-8" disabled={saving} onClick={() => setDay(null)}>{tr('Cancel', 'إلغاء')}</Button>
    </div>
  );
}
