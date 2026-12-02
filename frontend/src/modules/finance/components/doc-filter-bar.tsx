'use client';

/**
 * Filter bar for the receivables and payables lists: when it falls due and the
 * issue period inline, the rest under "More filters". Values live in the page
 * address (per-list prefix), so going back or sharing the link keeps them.
 */
import * as React from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/context/i18n-context';
import { activeFilterCount, readFilters, writeFilters, type FilterValues } from '../lib/doc-filters';

/** The filters every list has; each list adds its own keys. */
export const BASE_FILTERS = { due: 'all', period: 'all', from: '', to: '', party: '', campaign: '', partial: '' };

/** Filter state kept in the address under `prefix` (e.g. ap_due=overdue). */
export function useUrlFilters<T extends FilterValues>(prefix: string, defaults: T) {
  const [values, setValues] = React.useState<T>(defaults);
  const defaultsRef = React.useRef(defaults);
  // State, not a ref: the address is written only once the values read from it
  // are in place, or the first write would wipe them.
  const [loaded, setLoaded] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    setValues(readFilters(window.location.search, prefix, defaultsRef.current) as T);
    setLoaded(true);
  }, [prefix]);

  React.useEffect(() => {
    if (!loaded || typeof window === 'undefined') return;
    const next = writeFilters(window.location.href, prefix, values, defaultsRef.current);
    if (next !== window.location.href) window.history.replaceState(window.history.state, '', next);
  }, [prefix, values, loaded]);

  const set = React.useCallback((key: keyof T & string, value: string) => {
    setValues((prev) => ({ ...prev, [key]: value }));
  }, []);
  const reset = React.useCallback(() => setValues(defaultsRef.current), []);
  // from/to belong to the custom period: not counted apart.
  const active = activeFilterCount(values, defaultsRef.current, ['from', 'to']);
  return { values, set, reset, active };
}

/** One labelled select inside "More filters". */
export function FilterSelect({ label, value, onChange, options }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
        <SelectContent>
          {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

type Base = typeof BASE_FILTERS;

export function DocFilterBar<T extends Base>({
  filters,
  partyLabel,
  partyOptions,
  campaignOptions,
  extra,
}: {
  filters: ReturnType<typeof useUrlFilters<T>>;
  partyLabel: string;
  partyOptions: ComboboxOption[];
  campaignOptions: ComboboxOption[];
  /** List-specific controls shown under "More filters". */
  extra?: React.ReactNode;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { values, set, reset, active } = filters;
  // Counted under "More filters": everything except the inline due and period.
  const moreActive = active - (values.due !== 'all' ? 1 : 0) - (values.period !== 'all' ? 1 : 0);

  // A fragment: its controls wrap in one row with the list's own (status).
  return (
    <>
      <Select value={values.due} onValueChange={(v) => set('due', v)}>
        <SelectTrigger className="w-[170px]" aria-label={tr('Due', 'الاستحقاق')}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{tr('Any due date', 'كل تواريخ الاستحقاق')}</SelectItem>
          <SelectItem value="overdue">{tr('Overdue', 'متأخرة')}</SelectItem>
          <SelectItem value="week">{tr('Due this week', 'تستحق هذا الأسبوع')}</SelectItem>
          <SelectItem value="month">{tr('Due this month', 'تستحق هذا الشهر')}</SelectItem>
          <SelectItem value="later">{tr('Not due yet', 'غير مستحقة بعد')}</SelectItem>
        </SelectContent>
      </Select>
      <Select value={values.period} onValueChange={(v) => set('period', v)}>
        <SelectTrigger className="w-[150px]" aria-label={tr('Issued', 'تاريخ الإصدار')}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{tr('Any time', 'كل الفترات')}</SelectItem>
          <SelectItem value="this-month">{tr('This month', 'هذا الشهر')}</SelectItem>
          <SelectItem value="last-month">{tr('Last month', 'الشهر الماضي')}</SelectItem>
          <SelectItem value="this-quarter">{tr('This quarter', 'هذا الربع')}</SelectItem>
          <SelectItem value="this-year">{tr('This year', 'هذه السنة')}</SelectItem>
          <SelectItem value="custom">{tr('From – to…', 'من – إلى…')}</SelectItem>
        </SelectContent>
      </Select>
      {values.period === 'custom' && (
        <div className="flex items-center gap-1">
          <Input type="date" className="h-9 w-[150px]" value={values.from} onChange={(e) => set('from', e.target.value)} aria-label={tr('From', 'من')} />
          <span className="text-muted-foreground">–</span>
          <Input type="date" className="h-9 w-[150px]" value={values.to} onChange={(e) => set('to', e.target.value)} aria-label={tr('To', 'إلى')} />
        </div>
      )}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="h-9">
            <SlidersHorizontal className="me-2 h-4 w-4" />
            {tr('More filters', 'فلاتر أخرى')}
            {moreActive > 0 && (
              <span className="ms-2 rounded-full bg-primary px-1.5 text-xs font-medium text-primary-foreground">{moreActive}</span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">{partyLabel}</Label>
            <Combobox
              options={partyOptions}
              value={values.party}
              onValueChange={(v) => set('party', v)}
              placeholder={tr('Anyone', 'الكل')}
              searchPlaceholder={tr('Search…', 'بحث…')}
              emptyText={tr('No match', 'لا نتائج')}
              clearLabel={tr('Anyone', 'الكل')}
              className="w-full"
            />
          </div>
          {campaignOptions.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">{tr('Campaign', 'الحملة')}</Label>
              <Combobox
                options={campaignOptions}
                value={values.campaign}
                onValueChange={(v) => set('campaign', v)}
                placeholder={tr('Any campaign', 'كل الحملات')}
                searchPlaceholder={tr('Search…', 'بحث…')}
                emptyText={tr('No match', 'لا نتائج')}
                clearLabel={tr('Any campaign', 'كل الحملات')}
                className="w-full"
              />
            </div>
          )}
          {extra}
          <label className="flex items-center justify-between gap-3 pt-1 text-sm">
            <span>{tr('Partly paid only', 'المدفوعة جزئياً فقط')}</span>
            <Switch checked={values.partial === '1'} onCheckedChange={(on) => set('partial', on ? '1' : '')} />
          </label>
        </PopoverContent>
      </Popover>
      {active > 0 && (
        <Button variant="ghost" size="sm" className="h-9" onClick={reset}>
          <X className="me-1 h-4 w-4" />
          {tr('Clear filters', 'مسح الفلاتر')}
        </Button>
      )}
    </>
  );
}
