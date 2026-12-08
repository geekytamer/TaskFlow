/**
 * Companies form a tree (a company with children is a group, and a group is a
 * company). The same rules as the server's companies/tree.ts, applied to the
 * companies this person can see.
 */

export interface TreeCompany {
  id: string;
  parentCompanyId?: string | null;
  /** In a group, but its work stays its own (spec 2026-12-03). */
  keepsSeparate?: boolean;
}

export type CompanyScope = 'tree' | 'self';

/** The company itself first, then everything below it, breadth-first. */
export function subtree(companies: readonly TreeCompany[], rootId: string): string[] {
  const out = [rootId];
  const seen = new Set(out);
  for (let i = 0; i < out.length; i += 1) {
    for (const c of companies) {
      if (c.parentCompanyId === out[i] && !seen.has(c.id)) {
        seen.add(c.id);
        out.push(c.id);
      }
    }
  }
  return out;
}

/**
 * The subtree without the companies that keep their own work, nor what sits
 * under them; the root always stays. What a group's shared pages show.
 */
export function sharedSubtree(companies: readonly TreeCompany[], rootId: string): string[] {
  const separate = new Set(companies.filter((c) => c.keepsSeparate).map((c) => c.id));
  const all = subtree(companies, rootId);
  if (!separate.size) return all;
  const byId = new Map(companies.map((c) => [c.id, c]));
  return all.filter((id) => {
    let current: string | null | undefined = id;
    for (let hops = 0; current && current !== rootId && hops < 64; hops += 1) {
      if (separate.has(current)) return false;
      current = byId.get(current)?.parentCompanyId;
    }
    return true;
  });
}

/**
 * The groups a company can be moved under: top companies that gather others
 * (or a group with no register of its own), never itself or one below it. A
 * group with companies under it stays at the top, and a practice company
 * never joins one. A parent inside a group, if it already has one, stays offered.
 */
export function groupChoices(
  companies: readonly (TreeCompany & { isUmbrella?: boolean; isTraining?: boolean })[],
  companyId: string,
): string[] {
  const self = companies.find((c) => c.id === companyId);
  if (!self || self.isTraining) return [];
  const hasChildren = (id: string) => companies.some((c) => c.parentCompanyId === id);
  if (!self.parentCompanyId && (self.isUmbrella || hasChildren(companyId))) return [];
  const own = new Set(subtree(companies, companyId));
  const tops = companies
    .filter((c) => !c.parentCompanyId && !c.isTraining && !own.has(c.id) && (c.isUmbrella || hasChildren(c.id)))
    .map((c) => c.id);
  const parent = self.parentCompanyId;
  return parent && !tops.includes(parent) ? [parent, ...tops] : tops;
}

/**
 * The companies that can be brought into a group: ones standing on their own
 * at the top. A group (with companies, or with no register of its own) and a
 * practice company never join one.
 */
export function joinableCompanies(
  companies: readonly (TreeCompany & { isUmbrella?: boolean; isTraining?: boolean })[],
  groupId: string,
): string[] {
  const hasChildren = (id: string) => companies.some((c) => c.parentCompanyId === id);
  return companies
    .filter((c) => c.id !== groupId && !c.parentCompanyId && !c.isTraining && !c.isUmbrella && !hasChildren(c.id))
    .map((c) => c.id);
}

export const isGroupCompany = (companies: readonly TreeCompany[], id: string): boolean =>
  companies.some((c) => c.parentCompanyId === id);

/**
 * The companies a page shows. `self` is the selected company alone; `tree` is
 * the saved filter (only ids still in the tree, in tree order), or the whole
 * tree when nothing of the filter is left.
 */
export function scopeCompanyIds(
  companies: readonly TreeCompany[],
  selectedId: string,
  scope: CompanyScope,
  savedFilter: readonly string[],
  withSeparate = false,
): string[] {
  if (scope === 'self' || !isGroupCompany(companies, selectedId)) return [selectedId];
  const tree = withSeparate ? subtree(companies, selectedId) : sharedSubtree(companies, selectedId);
  const wanted = new Set(savedFilter);
  const filtered = tree.filter((id) => wanted.has(id));
  return filtered.length ? filtered : tree;
}

/**
 * Companies for a list: each top company (by name), then its companies
 * beneath it, deeper ones indented further. A company whose parent this
 * person can't see is listed as a top.
 */
export function treeOrder<T extends TreeCompany & { name: string }>(companies: readonly T[]): Array<{ company: T; depth: number }> {
  const ids = new Set(companies.map((c) => c.id));
  const byName = (a: T, b: T) => a.name.localeCompare(b.name);
  const out: Array<{ company: T; depth: number }> = [];
  const seen = new Set<string>();
  const visit = (company: T, depth: number) => {
    if (seen.has(company.id)) return;
    seen.add(company.id);
    out.push({ company, depth });
    companies.filter((c) => c.parentCompanyId === company.id).sort(byName).forEach((c) => visit(c, depth + 1));
  };
  companies.filter((c) => !c.parentCompanyId || !ids.has(c.parentCompanyId)).sort(byName).forEach((c) => visit(c, 0));
  return out;
}

/**
 * The company list to send with a group request. The whole group is sent as
 * no list at all: the server then walks the full tree and names every company
 * this person can't see, instead of quietly being asked only about the rest.
 */
export function requestCompanyIds(
  companies: readonly TreeCompany[],
  selectedId: string,
  scope: CompanyScope,
  savedFilter: readonly string[],
): string[] {
  if (scope === 'self' || !isGroupCompany(companies, selectedId)) return [selectedId];
  const tree = new Set(sharedSubtree(companies, selectedId));
  return savedFilter.filter((id) => tree.has(id)).length ? scopeCompanyIds(companies, selectedId, scope, savedFilter) : [];
}
