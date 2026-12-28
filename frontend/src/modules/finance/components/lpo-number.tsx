'use client';

import * as React from 'react';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { updateInvoice } from '@/services/financeService';
import type { Invoice } from '../types';

/** The client's LPO number under the invoice number. Written at any time, also on a sent or paid invoice. */
export function LpoNumber({ invoice, canEdit, onSaved }: { invoice: Invoice; canEdit: boolean; onSaved: () => void | Promise<void> }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const [value, setValue] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const number = invoice.clientPoNumber;
  const shown = number ? <>LPO <bdi>{number}</bdi></> : null;
  if (!canEdit) return shown && <div className="text-xs font-normal text-muted-foreground">{shown}</div>;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await updateInvoice(invoice.id, { clientPoNumber: value.trim() });
      setOpen(false);
      await onSaved();
      toast({ title: tr('LPO number saved', 'حُفظ رقم أمر الشراء') });
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save the LPO number', 'تعذر حفظ رقم أمر الشراء'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={(next) => { if (next) setValue(number ?? ''); setOpen(next); }}>
      <PopoverTrigger asChild>
        <button type="button" className="flex items-center gap-1 whitespace-nowrap text-xs font-normal text-muted-foreground hover:text-foreground">
          {shown ?? tr('Add LPO number', 'أضف رقم LPO')}
          <Pencil className="h-3 w-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <form onSubmit={save} className="space-y-2">
          <Label htmlFor={`lpo-${invoice.id}`}>{tr('Client LPO number', 'رقم أمر الشراء من العميل (LPO)')}</Label>
          <Input id={`lpo-${invoice.id}`} dir="ltr" value={value} onChange={(e) => setValue(e.target.value)} maxLength={80} autoFocus />
          <Button type="submit" size="sm" disabled={saving}>{tr('Save', 'حفظ')}</Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
