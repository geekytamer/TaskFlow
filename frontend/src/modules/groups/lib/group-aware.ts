import { issuingCompanies } from '@/lib/umbrella';
import type { MissingCompany } from '@/lib/fan-out';
import { moduleForPath } from '@/modules/companies/lib/company-modules';

/**
 * How each page shows a group opened whole (spec 2026-11-02-group-as-company).
 *
 * - Merged: one list of every company's records, with a company label
 *   (GROUP_AWARE_PAGES).
 * - Per company: every other page is shown once per company of the group,
 *   each section working on its own company with its own rules.
 * - Settings and the like are about the group company itself, and a single
 *   record belongs to its own company: shown as they are.
 */
export const GROUP_AWARE_PAGES: ReadonlySet<string> = new Set([
  '/', '/tasks', '/projects', '/contacts', '/clients', '/suppliers', '/sales', '/purchases',
  '/purchases/requisitions', '/finance', '/approvals', '/crm/commissions', '/documents', '/hr/leave',
  '/hr/me', '/hr/employees', '/hr/attendance', '/hr/payroll',
  // Inventory: one product catalogue, then each company's stock in its own section (the route renders both).
  '/inventory',
  // Phase 4 (2026-12-09): pages once stacked per company, now one page.
  // One company's stock at a time, chosen inside the page (OneCompany).
  '/inventory/counts', '/warehouse',
  // The group's work in one diagram.
  '/diagram',
  // One list of every company's records, the company named on each row.
  '/purchases/rfq', '/purchases/matching', '/shipments', '/manufacturing',
  '/crm/pipeline', '/crm/opportunities', '/crm/performance', '/crm/followups', '/crm/campaigns', '/crm/vendor-requests',
]);

/**
 * About the company itself or the person, or a full-screen workspace whose
 * selection lives in the address (inbox, chats): never repeated per company.
 */
const AS_IS = ['/settings', '/admin', '/academy', '/notifications', '/guide', '/company-profile', '/users', '/companies', '/inbox', '/whatsapp'];

/** Pages of one record (dynamic segments) under a list. */
const RECORD_PAGES = ['/projects/', '/contacts/', '/inventory/warehouses/', '/flexi/accounts/'];

export const framePerCompany = (pathname: string): boolean => {
  if (GROUP_AWARE_PAGES.has(pathname)) return false;
  if (AS_IS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return false;
  return !RECORD_PAGES.some((p) => pathname.startsWith(p));
};

/**
 * The companies a page shown once per company gets a section for: a group
 * with no register of its own has nothing on a page of legal records
 * (stock, staff, invoices...), so it gets no section and no buttons there.
 */
export function sectionCompanies<T extends { id: string; isUmbrella?: boolean }>(ids: readonly string[], companies: readonly T[], pathname: string): string[] {
  const pageModule = moduleForPath(pathname);
  return pageModule ? issuingCompanies(ids, companies, `${pageModule}.view`) : [...ids];
}

/** What a section needs to know of one company's answer (an `Access`). */
interface SectionAccess {
  ready: boolean;
  member: boolean;
  moduleOn: (module: string) => boolean;
}

/**
 * Sections a person cannot open, named instead of shown empty: the company
 * refused them, or answered without membership (a super admin who is not a
 * member: the company's pages still refuse them), or the page's module
 * is switched off there. A company not answered yet keeps its section.
 */
export function closedSections(
  ids: readonly string[],
  pathname: string,
  answered: (companyId: string) => boolean,
  accessOf: (companyId: string) => SectionAccess,
): MissingCompany[] {
  const pageModule = moduleForPath(pathname);
  const closed: MissingCompany[] = [];
  for (const companyId of ids) {
    if (!answered(companyId)) continue;
    const access = accessOf(companyId);
    if (!access.ready || !access.member) closed.push({ companyId, reason: 'forbidden' });
    else if (pageModule && !access.moduleOn(pageModule)) closed.push({ companyId, reason: 'off' });
  }
  return closed;
}
