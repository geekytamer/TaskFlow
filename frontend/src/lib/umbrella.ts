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

/**
 * Where a company's tasks and projects live: its group with no register,
 * unless the company (or one above it) keeps its own work. Mirrors
 * backend/src/companies/work-home.ts.
 */
export function workHomeOf(
  companies: readonly { id: string; parentCompanyId?: string | null; isUmbrella?: boolean; keepsSeparate?: boolean }[],
  companyId: string,
): string {
  const byId = new Map(companies.map((c) => [c.id, c]));
  let current = byId.get(companyId);
  if (!current) return companyId;
  let separate = false;
  const seen = new Set<string>();
  while (current.parentCompanyId && byId.has(current.parentCompanyId) && !seen.has(current.id)) {
    seen.add(current.id);
    if (current.keepsSeparate) separate = true;
    current = byId.get(current.parentCompanyId)!;
  }
  return current.id !== companyId && current.isUmbrella && !separate ? current.id : companyId;
}
