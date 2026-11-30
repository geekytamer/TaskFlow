'use client';

/**
 * Each company's currency, for pages that list several companies' money:
 * a row is shown in its own company's currency, never the group's.
 */
import * as React from 'react';
import { useCompanyScope } from '@/context/company-scope-context';
import { defaultCurrencyCode, normalizeCurrencyCode, type SupportedCurrencyCode } from '@/lib/currency';
import { getCompanyFinanceSettings } from '@/services/financeService';

/** A company's currency once it is known; undefined while it loads, or when it could not be read. */
export function useKnownCurrencyOf(): (companyId: string) => SupportedCurrencyCode | undefined {
  const { companyIds } = useCompanyScope();
  const [codes, setCodes] = React.useState<Record<string, SupportedCurrencyCode | undefined>>({});
  const key = companyIds.join(',');
  React.useEffect(() => {
    let active = true;
    Promise.all(key.split(',').filter(Boolean).map(async (id) => {
      try {
        const settings = await getCompanyFinanceSettings(id);
        return [id, normalizeCurrencyCode(settings?.currencyCode)] as const;
      } catch {
        return [id, undefined] as const;
      }
    })).then((pairs) => { if (active) setCodes((prev) => ({ ...prev, ...Object.fromEntries(pairs) })); });
    return () => { active = false; };
  }, [key]);
  return React.useCallback((companyId: string) => codes[companyId], [codes]);
}

export function useCurrencyOf(): (companyId: string) => SupportedCurrencyCode {
  const known = useKnownCurrencyOf();
  return React.useCallback((companyId: string) => known(companyId) ?? defaultCurrencyCode, [known]);
}
