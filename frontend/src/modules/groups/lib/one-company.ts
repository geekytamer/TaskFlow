/** The company a one-company page works on: the last chosen when it may be, else the first that may. */
export const pickCompany = (allowed: readonly string[], remembered: string): string =>
  allowed.includes(remembered) ? remembered : allowed[0] ?? '';
