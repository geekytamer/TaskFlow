/**
 * A group can be only a name over its companies' registers ("no register of
 * its own"): nothing legal is made in it. Mirrors the server's list in
 * backend/src/companies/umbrella.ts.
 */
// Contacts are not here: the group owns one contact book for its companies (lib/contact-book.ts).
const LEGAL_MODULES = ['campaigns', 'commissions', 'crm', 'finance', 'hr', 'influencers', 'inventory', 'invoices', 'logistics', 'manufacturing', 'payroll', 'purchasing', 'quality', 'sales', 'vendor-bills'];

export function writesLegalRecord(permission: string): boolean {
  return Boolean(permission) && LEGAL_MODULES.includes(permission.split('.')[0]);
}

/** The companies a legal record can be in: the group with no register is left out. */
export function issuingCompanies<T extends { id: string; isUmbrella?: boolean }>(ids: readonly string[], companies: readonly T[], permission: string): string[] {
  if (!writesLegalRecord(permission)) return [...ids];
  const umbrellas = new Set(companies.filter((c) => c.isUmbrella).map((c) => c.id));
  return ids.filter((id) => !umbrellas.has(id));
}
