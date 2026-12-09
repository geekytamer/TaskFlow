/**
 * A group can be only a name over its companies' registers ("no register of
 * its own"): nothing legal is made in it. Mirrors the server's list in
 * backend/src/companies/umbrella.ts.
 */
const LEGAL_MODULES = ['campaigns', 'commissions', 'contacts', 'crm', 'finance', 'hr', 'influencers', 'inventory', 'invoices', 'logistics', 'manufacturing', 'payroll', 'purchasing', 'quality', 'sales', 'vendor-bills'];

export function writesLegalRecord(permission: string): boolean {
  return Boolean(permission) && LEGAL_MODULES.includes(permission.split('.')[0]);
}

/** The companies a legal record can be in: the group with no register is left out. */
export function issuingCompanies<T extends { id: string; isUmbrella?: boolean }>(ids: readonly string[], companies: readonly T[], permission: string): string[] {
  if (!writesLegalRecord(permission)) return [...ids];
  const umbrellas = new Set(companies.filter((c) => c.isUmbrella).map((c) => c.id));
  return ids.filter((id) => !umbrellas.has(id));
}

/** Day-to-day work: in a group with no register it all lives in the group (one workplace, owner 2026-12-09). */
const WORK_MODULES = ['tasks', 'projects'];

export function isWorkRecord(permission: string): boolean {
  return Boolean(permission) && WORK_MODULES.includes(permission.split('.')[0]);
}

/** The app section of tasks and projects (lib/company-section.ts). */
export const WORK_SECTION = 'work';

/** Whether a section of a group with no register is one workplace: no company filter, nothing to pick. */
export function isOneWorkplace(section: string, company: { isUmbrella?: boolean } | null | undefined): boolean {
  return section === WORK_SECTION && Boolean(company?.isUmbrella);
}
