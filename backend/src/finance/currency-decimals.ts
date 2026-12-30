/** Decimals a currency is kept to: 3 for the rial and the dinars, never fewer than 2. */
export function currencyDecimals(code: string): number {
  try {
    return Math.max(2, new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2);
  } catch {
    return 2;
  }
}
