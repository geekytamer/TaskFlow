interface TransferCompany {
  id: string;
  parentCompanyId?: string | null;
  isUmbrella?: boolean;
  isTraining?: boolean;
}

/** The top of a company's group, as far as this person can see it (the server leaves out a parent they can't open). */
function topOf(companies: readonly TransferCompany[], id: string): string {
  const byId = new Map(companies.map((c) => [c.id, c]));
  const seen = new Set<string>();
  let current = id;
  while (!seen.has(current)) {
    seen.add(current);
    const parent = byId.get(current)?.parentCompanyId;
    if (!parent) return current;
    current = parent;
  }
  return current;
}

/**
 * The other companies of the same group a person can be registered in,
 * whichever company is open and whatever the page's filter shows. A group
 * with no register of its own employs nobody. Rights are checked after.
 */
export function transferCandidates(companies: readonly TransferCompany[], fromId: string): string[] {
  const top = topOf(companies, fromId);
  return companies
    .filter((c) => c.id !== fromId && !c.isUmbrella && !c.isTraining && topOf(companies, c.id) === top)
    .map((c) => c.id);
}
