'use client';

import { Combobox } from '@/components/ui/combobox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/context/i18n-context';
import type { LibraryFilters } from '@/services/libraryService';

const ALL = 'all';

/** One filter over a short, fixed list. */
export function FilterSelect({ value, onChange, all, options, label }: {
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  /** What "no filter" reads as. */
  all: string;
  options: Array<{ value: string; en: string; ar: string }>;
  label: string;
}) {
  const { language } = useI18n();
  return (
    <Select value={value ?? ALL} onValueChange={(v) => onChange(v === ALL ? undefined : v)}>
      <SelectTrigger className="sm:w-44" aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{all}</SelectItem>
        {options.map((o) => <SelectItem key={o.value} value={o.value}><bdi>{language === 'ar' ? o.ar : o.en}</bdi></SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** One filter over names, which can be many: typed to find. */
export function FilterName({ value, onChange, all, options }: {
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  all: string;
  options: Array<{ value: string; label: string }>;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  return (
    <Combobox
      options={options} value={value ?? ''} onValueChange={(v) => onChange(v || undefined)} placeholder={all} clearLabel={all}
      searchPlaceholder={tr('Type a name', 'اكتب الاسم')} emptyText={tr('No match', 'لا نتيجة')} className="min-w-0 sm:w-48"
    />
  );
}

export function FilterDates({ filters, change, from, until }: { filters: LibraryFilters; change: (next: LibraryFilters) => void; from: string; until: string }) {
  return (
    <div className="col-span-2 flex items-center gap-1">
      <Input type="date" className="min-w-0 sm:w-40" value={filters.from ?? ''} max={filters.to} onChange={(e) => change({ from: e.target.value })} aria-label={from} title={from} />
      <span className="text-muted-foreground" aria-hidden>–</span>
      <Input type="date" className="min-w-0 sm:w-40" value={filters.to ?? ''} min={filters.from} onChange={(e) => change({ to: e.target.value })} aria-label={until} title={until} />
    </div>
  );
}
