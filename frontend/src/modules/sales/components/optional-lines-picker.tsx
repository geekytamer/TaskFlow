'use client';

import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useI18n } from '@/context/i18n-context';
import { CurrencyAmount } from '@/lib/currency';
import { isPriceList } from '@/modules/finance/doc/quote-lines';
import type { Quotation } from '@/modules/finance/types';

/** Indexes (into quote.items) of the quote's optional priced lines. */
export const optionalIndexes = (quote: Quotation): number[] =>
  quote.items.flatMap((item, index) => (item.optional && item.lineType !== 'section' ? [index] : []));

/** What the client took: line index → quantity, as typed. */
export type TakenLines = Record<number, string>;

/** The choice as the server takes it. Quantities go only with a price list; undefined when a ticked quantity is not above zero. */
export function takenPayload(quote: Quotation, taken: TakenLines): { includeOptional: number[]; quantities?: Record<number, number> } | undefined {
  const indexes = optionalIndexes(quote).filter((index) => taken[index] !== undefined);
  if (!isPriceList(quote.items)) return { includeOptional: indexes };
  const quantities = Object.fromEntries(indexes.map((index) => [index, Number(taken[index])]));
  if (!indexes.length || Object.values(quantities).some((q) => !(q > 0))) return undefined;
  return { includeOptional: indexes, quantities };
}

/** Lets the person tick which optional lines the client took (and how much, on a price list), before a quote becomes an order or invoice. */
export function OptionalLinesPicker({ quote, value, onChange }: { quote: Quotation; value: TakenLines; onChange: (next: TakenLines) => void }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const indexes = optionalIndexes(quote);
  if (!indexes.length) return null;
  const priceList = isPriceList(quote.items);
  return (
    <div className="space-y-2">
      <Label>{priceList ? tr('What did the client choose?', 'وش اختار العميل؟') : tr('Optional extras the client took', 'الإضافات الاختيارية التي أخذها العميل')}</Label>
      <p className="text-xs text-muted-foreground">{priceList
        ? tr('Tick each product and write the quantity.', 'علّم على كل منتج واكتب الكمية.')
        : tr('Unticked extras are left out.', 'الإضافات غير المحددة لن تُضاف.')}</p>
      <ul className="space-y-1">
        {indexes.map((index) => {
          const item = quote.items[index];
          const checked = value[index] !== undefined;
          const name = (language === 'ar' ? item.descriptionAr : item.descriptionEn) || item.description;
          return (
            <li key={index} className="flex items-center gap-2 text-sm">
              <Checkbox
                id={`opt-${index}`}
                checked={checked}
                onCheckedChange={(next) => {
                  const { [index]: _gone, ...rest } = value;
                  onChange(next === true ? { ...rest, [index]: String(item.quantity) } : rest);
                }}
              />
              <label htmlFor={`opt-${index}`} className="min-w-0 flex-1"><bdi>{name}</bdi></label>
              {priceList && checked && (
                <Input
                  type="number" min="0" step="any" inputMode="decimal" className="h-8 w-28 text-end"
                  aria-label={`${tr('Quantity', 'الكمية')}: ${name}`}
                  value={value[index]} onChange={(e) => onChange({ ...value, [index]: e.target.value })}
                />
              )}
              <span className="shrink-0 tabular-nums text-muted-foreground">
                <CurrencyAmount value={priceList && item.quantity > 0 ? item.lineTotal / item.quantity : item.lineTotal} currencyCode={quote.currency} />
                {priceList && item.unit ? <> / <bdi>{item.unit}</bdi></> : null}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
