import { HttpError } from '../http';

/**
 * A group with no register or bank of its own (spec 2026-11-30, owner 2026-12-02):
 * it gathers its companies under one name. Head office work (tasks, projects,
 * documents, people) may live in it; nothing that belongs to a legal entity does.
 */
export const UMBRELLA_REFUSAL = 'This group has no register of its own: choose one of its companies.';

/** Permission modules of a legal entity: their records are made in one of the group's companies. */
export const UMBRELLA_MODULES: readonly string[] = [
  'campaigns', 'commissions', 'contacts', 'crm', 'finance', 'hr', 'influencers', 'inventory', 'invoices',
  'logistics', 'manufacturing', 'payroll', 'purchasing', 'quality', 'sales', 'vendor-bills',
];

/** Whether a request writes a legal record (by its declared permission). Deleting stays open, so mistakes can be removed. */
export function writesLegalRecord(method: string, permission: string | undefined): boolean {
  if (!permission || !['POST', 'PUT', 'PATCH'].includes(method)) return false;
  return UMBRELLA_MODULES.includes(permission.split('.')[0]);
}

export function refuseUmbrella(company: { isUmbrella?: boolean } | undefined): void {
  if (company?.isUmbrella) throw new HttpError(400, UMBRELLA_REFUSAL);
}
