'use client';

/** Money in a list of several companies' rows: each in its own company's currency (or the document's own). */
import * as React from 'react';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { CurrencyAmount, formatCurrency, useCompanyCurrency } from '@/lib/currency';
import { useKnownCurrencyOf } from './use-currency-of';

export function useRowMoney() {
  const { inTree } = useCompanyScope();
  const { selectedCompany } = useCompany();
  const own = useCompanyCurrency();
  const treeCurrency = useKnownCurrencyOf();
  const ownCode = own.currencyCode;
  const currencyOf = React.useCallback(
    (companyId: string): string | undefined => (inTree ? treeCurrency(companyId) : ownCode),
    [inTree, treeCurrency, ownCode],
  );
  const amountIn = React.useCallback(
    (value: number, code: string | null | undefined, companyId: string) => {
      const shown = code || currencyOf(companyId);
      // Never a guessed currency: a dash until the company's own is known.
      return shown ? <CurrencyAmount value={value} currencyCode={shown} /> : <span className="text-muted-foreground">—</span>;
    },
    [currencyOf],
  );
  const amount = React.useCallback((value: number, companyId: string) => amountIn(value, null, companyId), [amountIn]);
  const money = React.useCallback((value: number, companyId: string) => {
    const code = currencyOf(companyId);
    return code ? formatCurrency(value, code) : (value || 0).toFixed(3);
  }, [currencyOf]);
  return { currencyOf, amount, amountIn, money, baseCurrency: currencyOf(selectedCompany?.id ?? '') ?? ownCode };
}
