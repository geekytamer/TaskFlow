import { sharedSubtreeIds, topOf, type TreeNode } from './tree';

export interface WorkHomeNode extends TreeNode {
  isUmbrella?: boolean;
  keepsSeparate?: boolean;
}

/**
 * Where a company's day-to-day work (tasks, projects) lives (owner 2026-12-09):
 * in a group with no register of its own, the group itself, so staff work in
 * one place; the company is kept as a "for" mark. A separate company, and any
 * company of a group with a register, keeps its own work.
 */
export const workHomeOf = (companies: readonly WorkHomeNode[], companyId: string): string => {
  if (!companies.some((c) => c.id === companyId)) return companyId;
  const top = topOf(companies, companyId);
  if (top === companyId || !companies.find((c) => c.id === top)?.isUmbrella) return companyId;
  const separate = new Set(companies.filter((c) => c.keepsSeparate).map((c) => c.id));
  return sharedSubtreeIds(companies, top, separate).includes(companyId) ? top : companyId;
};
