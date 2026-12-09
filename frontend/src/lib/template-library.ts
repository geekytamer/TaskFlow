/**
 * The group's one template library (one workplace, phase 2). A template's
 * company is its issuing company: what is made from it is made there, with
 * that company's logo, numbering, tax and bank. A template of a group with no
 * register has no issuing company and makes group work documents only.
 * Mirrors backend/src/types.ts (legalTemplateDocTypes).
 */

const LEGAL_KINDS = ['invoice', 'delivery', 'bill', 'quote'];

/** Kinds a company issues under its register: they always need an issuing company. */
export const isLegalKind = (docType: string): boolean => LEGAL_KINDS.includes(docType);

export interface LibraryRow {
  id: string;
  name: string;
  companyId: string;
  issuingCompanyId: string | null;
  issuingCompanyName: string | null;
  canUse: boolean;
  canEdit: boolean;
  isDefault: boolean;
}

export interface LibraryCompany {
  id: string;
  name: string;
  /** The group with no register of its own. */
  isGroup: boolean;
  canEdit: boolean;
}

/** Templates to create from: usable by the person, and with an issuing company for a legal kind. */
export function usableTemplates<T extends LibraryRow>(rows: readonly T[], docType: string): T[] {
  return rows.filter((t) => t.canUse && (t.issuingCompanyId !== null || !isLegalKind(docType)));
}

/** "Quotation — GIG": the template with the company that issues it. */
export function templateLabel(t: Pick<LibraryRow, 'name' | 'issuingCompanyName'>, language: string): string {
  const issuer = t.issuingCompanyName ?? (language === 'ar' ? 'المجموعة' : 'Group');
  return `${t.name} — ${issuer}`;
}

/**
 * The template a form starts with: the one already chosen while it is still
 * offered, else the default of the open company, else any default, else the first.
 */
export function pickTemplate<T extends LibraryRow>(rows: readonly T[], chosen: string, openCompanyId: string): T | undefined {
  return rows.find((t) => t.id === chosen)
    ?? rows.find((t) => t.isDefault && t.companyId === openCompanyId)
    ?? rows.find((t) => t.isDefault)
    ?? rows[0];
}

/** Who may issue a new template of this kind: companies the person edits templates in; the group only for work kinds. */
export function issuerChoices<T extends LibraryCompany>(companies: readonly T[], docType: string): T[] {
  const legal = isLegalKind(docType);
  // Real companies first, the group last.
  return companies
    .filter((c) => c.canEdit && !(c.isGroup && legal))
    .sort((x, y) => Number(x.isGroup) - Number(y.isGroup));
}
