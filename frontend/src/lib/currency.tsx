'use client';

import * as React from 'react';
import { getCurrentLocale } from '@/lib/locale';
import { cn } from '@/lib/utils';
import { useCompany } from '@/context/company-context';
import { getCompanyFinanceSettings } from '@/services/financeService';

export type SupportedCurrencyCode = 'USD' | 'OMR' | 'AED' | 'SAR' | 'EUR' | 'GBP';

export const supportedCurrencies: Array<{
  code: SupportedCurrencyCode;
  label: string;
  labelAr: string;
  decimals: number;
  symbolAsset?: string;
}> = [
  { code: 'USD', label: 'US Dollar', labelAr: 'دولار أمريكي', decimals: 2 },
  { code: 'OMR', label: 'Omani Rial', labelAr: 'ريال عماني', decimals: 3, symbolAsset: '/currency/omr.svg' },
  { code: 'AED', label: 'UAE Dirham', labelAr: 'درهم إماراتي', decimals: 2 },
  { code: 'SAR', label: 'Saudi Riyal', labelAr: 'ريال سعودي', decimals: 2 },
  { code: 'EUR', label: 'Euro', labelAr: 'يورو', decimals: 2 },
  { code: 'GBP', label: 'British Pound', labelAr: 'جنيه إسترليني', decimals: 2 },
];

/** Localized display label for a currency (falls back to the English label). */
export function currencyLabel(
  currency: { label: string; labelAr: string },
  language?: string,
): string {
  return language === 'ar' ? currency.labelAr : currency.label;
}

export const defaultCurrencyCode: SupportedCurrencyCode = 'USD';

export function normalizeCurrencyCode(value?: string | null): SupportedCurrencyCode {
  const normalized = String(value || '').trim().toUpperCase();
  return supportedCurrencies.some((currency) => currency.code === normalized)
    ? (normalized as SupportedCurrencyCode)
    : defaultCurrencyCode;
}

export function getCurrencyMeta(value?: string | null) {
  const code = normalizeCurrencyCode(value);
  return supportedCurrencies.find((currency) => currency.code === code) || supportedCurrencies[0];
}

export function formatCurrency(
  value: number,
  currencyCode?: string | null,
  locale = getCurrentLocale(),
) {
  const currency = getCurrencyMeta(currencyCode);
  const write = (inLocale: string) => new Intl.NumberFormat(inLocale, {
    style: 'currency',
    currency: currency.code,
    minimumFractionDigits: currency.decimals,
    maximumFractionDigits: currency.decimals,
  }).format(value || 0);
  const text = write(locale);
  // Arabic writes the dollar as "700.00 US$", which a right-to-left line shows as "$US 700.00".
  return locale.toLowerCase().startsWith('ar') && /[A-Za-z]\$/.test(text) ? write('en-US') : text;
}

export function CurrencyAmount({
  value,
  currencyCode,
  className,
}: {
  value: number;
  currencyCode?: string | null;
  className?: string;
}) {
  const currency = getCurrencyMeta(currencyCode);
  const [assetMissing, setAssetMissing] = React.useState(false);
  const amount = new Intl.NumberFormat(getCurrentLocale(), {
    minimumFractionDigits: currency.decimals,
    maximumFractionDigits: currency.decimals,
  }).format(value || 0);

  if (!currency.symbolAsset || assetMissing) {
    return <span className={className}>{formatCurrency(value, currency.code)}</span>;
  }

  return (
    <span className={cn('inline-flex items-center justify-end gap-1 align-baseline', className)} dir="ltr">
      <img
        src={currency.symbolAsset}
        alt={currency.code}
        aria-hidden="true"
        style={{
          display: 'inline-block',
          width: '1.15em',
          height: '0.7em',
          maxWidth: '1.15em',
          maxHeight: '0.7em',
          objectFit: 'contain',
          flexShrink: 0,
        }}
        onError={() => setAssetMissing(true)}
      />
      <span>{amount}</span>
    </span>
  );
}

export function useCompanyCurrency() {
  const { selectedCompany } = useCompany();
  const [currencyCode, setCurrencyCode] = React.useState<SupportedCurrencyCode>(defaultCurrencyCode);

  React.useEffect(() => {
    let cancelled = false;
    if (!selectedCompany) {
      setCurrencyCode(defaultCurrencyCode);
      return;
    }
    getCompanyFinanceSettings(selectedCompany.id)
      .then((settings) => {
        if (!cancelled) {
          setCurrencyCode(normalizeCurrencyCode(settings?.currencyCode));
        }
      })
      .catch(() => {
        if (!cancelled) setCurrencyCode(defaultCurrencyCode);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCompany]);

  const money = React.useCallback(
    (value: number) => formatCurrency(value, currencyCode),
    [currencyCode],
  );
  const amount = React.useCallback(
    (value: number, className?: string) => (
      <CurrencyAmount value={value} currencyCode={currencyCode} className={className} />
    ),
    [currencyCode],
  );

  /** An amount in a document's own currency (a foreign invoice keeps its AED); blank means the company's. */
  const amountIn = React.useCallback(
    (value: number, code?: string | null, className?: string) => (
      <CurrencyAmount value={value} currencyCode={code || currencyCode} className={className} />
    ),
    [currencyCode],
  );

  return { currencyCode, money, amount, amountIn };
}

/** A document amount in the company currency, at the document's own rate. */
export function inCompanyCurrency(value: number | undefined | null, rate?: number | null): number {
  return (Number(value) || 0) * (Number(rate) || 1);
}
