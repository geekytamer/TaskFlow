'use client';

/** Money in a list of several companies' rows: each in its own company's currency (or the document's own). */
import * as React from 'react';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { CurrencyAmount, formatCurrency, useCompanyCurrency } from '@/lib/currency';
import { useCurrencyOf } from './use-currency-of';

export function useRowMoney() {
  const { inTree } = useCompanyScope();
  const { selectedCompany } = useCompany();
  const own = useCompanyCurrency();
  const treeCurrency = useCurrencyOf();
  const ownCode = own.currencyCode;
  const currencyOf = React.useCallback(
    (companyId: string): string => (inTree ? treeCurrency(companyId) : ownCode),
    [inTree, treeCurrency, ownCode],
  );
  const amountIn = React.useCallback(
    (value: number, code: string | null | undefined, companyId: string) => <CurrencyAmount value={value} currencyCode={code || currencyOf(companyId)} />,
    [currencyOf],
  );
  const amount = React.useCallback((value: number, companyId: string) => amountIn(value, null, companyId), [amountIn]);
  const money = React.useCallback((value: number, companyId: string) => formatCurrency(value, currencyOf(companyId)), [currencyOf]);
  return { currencyOf, amount, amountIn, money, baseCurrency: currencyOf(selectedCompany?.id ?? '') };
}
