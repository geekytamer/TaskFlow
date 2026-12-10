import { HttpError } from '../http';

/**
 * A group with no register or bank of its own (spec 2026-11-30, owner 2026-12-02):
 * it gathers its companies under one name. Head office work (tasks, projects,
 * documents, people) may live in it; nothing that belongs to a legal entity does.
 */
export const UMBRELLA_REFUSAL = 'This group has no register of its own: choose one of its companies.';

/**
 * Permission modules of a legal entity: their records are made in one of the
 * group's companies. Contacts are not among them: the group owns one contact
 * book for its companies (companies/book.ts).
 */
export const UMBRELLA_MODULES: readonly string[] = [
  'campaigns', 'commissions', 'crm', 'finance', 'hr', 'influencers', 'inventory', 'invoices',
  'logistics', 'manufacturing', 'payroll', 'purchasing', 'quality', 'sales', 'vendor-bills',
];

/**
 * A company's own account with a contact (credit limit, payment terms, its
 * reference number) and its partner records: kept by a company with a
 * register, never by the group, though the contact is in the group's book.
 */
export const UMBRELLA_ACCOUNT_ROUTES: readonly string[] = [
  '/clients', '/clients/:id', '/companies/:companyId/suppliers', '/companies/:companyId/intercompany/partners',
];

/** Whether a request writes a legal record (by its declared permission). Deleting stays open, so mistakes can be removed. */
export function writesLegalRecord(method: string, permission: string | undefined, path?: string): boolean {
  if (!permission || !['POST', 'PUT', 'PATCH'].includes(method)) return false;
  if (path && UMBRELLA_ACCOUNT_ROUTES.includes(path)) return true;
  return UMBRELLA_MODULES.includes(permission.split('.')[0]);
}

export function refuseUmbrella(company: { isUmbrella?: boolean } | undefined): void {
  if (company?.isUmbrella) throw new HttpError(400, UMBRELLA_REFUSAL);
}
