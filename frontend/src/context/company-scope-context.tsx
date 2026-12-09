'use client';

/**
 * How much of the selected company a page shows.
 *
 * A group is a company with companies under it. Opened, it shows the whole
 * group by default (`tree`): group-aware pages read `companyIds`, the tree
 * narrowed by the company filter. `self` shows the group company's own
 * records, as every page does for a company without children. Scope and
 * filter are remembered per company and per section (finance, HR, ...), so
 * changing the company in one never changes another.
 */
import * as React from 'react';
import { usePathname } from 'next/navigation';
import { useCompany } from '@/context/company-context';
import { isGroupCompany, requestCompanyIds, scopeCompanyIds, sharedSubtree, subtree, type CompanyScope } from '@/lib/company-tree';
import { sectionOf } from '@/lib/company-section';
import { isOneWorkplace } from '@/lib/umbrella';

const SCOPE_KEY = 'taskflow_scope_';
/** Sections where a company that keeps its own work still shows with its group. */
const SHARED_WITH_SEPARATE = new Set(['hr']);
const FILTER_KEY = 'taskflow_scope_filter_';

interface CompanyScopeContextType {
  /** Scope fixed by the super admin: no "whole group / this company" choice. */
  locked: boolean;
  /**
   * Tasks and projects of a group with no register: one workplace, so the whole
   * group always, no company filter, and new work goes to the group.
   */
  oneWorkplace: boolean;
  /** The selected company has companies under it. */
  isGroup: boolean;
  /** A group, shown whole: what group-aware pages check. */
  inTree: boolean;
  /** The part of the app this page belongs to. */
  section: string;
  scope: CompanyScope;
  setScope: (scope: CompanyScope) => void;
  /** The companies a page should show. */
  companyIds: string[];
  /** What to send the server for a group request: empty = the whole tree. */
  requestIds: string[];
  /** The selected company and everything under it that this person can see. */
  treeCompanyIds: string[];
  /**
   * Like companyIds, with the companies that keep their own work too: for what
   * such a company shares with its group (its papers).
   */
  companyIdsWithSeparate: string[];
  /** The company filter; empty = the whole tree. */
  filter: string[];
  setFilter: (companyIds: string[]) => void;
  companyName: (companyId: string) => string;
}

const CompanyScopeContext = React.createContext<CompanyScopeContextType | undefined>(undefined);

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* a browser that refuses storage still works, it just forgets */
  }
};

/** A company's remembered scope and filter in a section; before sections, one per company. */
const stored = (id: string, section: string): { scope: CompanyScope; filter: string[] } => {
  const scope = read(`${SCOPE_KEY}${id}:${section}`) ?? read(SCOPE_KEY + id);
  const filter = read(`${FILTER_KEY}${id}:${section}`) ?? read(FILTER_KEY + id);
  return { scope: scope === 'self' ? 'self' : 'tree', filter: filter ? filter.split(',').filter(Boolean) : [] };
};

export function CompanyScopeProvider({ children }: { children: React.ReactNode }) {
  const { companies, selectedCompany, lockedCompanyId } = useCompany();
  const selectedId = selectedCompany?.id ?? null;
  // Each company's choice, read from storage the first time it is needed: a
  // switch never renders once with the previous company's scope or filter.
  const [chosen, setChosen] = React.useState<Record<string, { scope: CompanyScope; filter: string[] }>>({});
  const section = sectionOf(usePathname() ?? '/');
  const key = selectedId ? `${selectedId}:${section}` : null;
  const current = selectedId && key ? chosen[key] ?? stored(selectedId, section) : { scope: 'tree' as CompanyScope, filter: [] as string[] };
  // Staff fixed to the group always see the whole group: the choice is the super admin's.
  const fixedHere = Boolean(lockedCompanyId) && lockedCompanyId === selectedId;
  const oneWorkplace = isOneWorkplace(section, selectedCompany);
  const scope: CompanyScope = fixedHere || oneWorkplace ? 'tree' : current.scope;
  // A filter remembered from before the one workplace would hide the group's own work.
  const filter = oneWorkplace ? [] : current.filter;
  const choose = React.useCallback((k: string, patch: Partial<{ scope: CompanyScope; filter: string[] }>, base: { scope: CompanyScope; filter: string[] }) => {
    setChosen((prev) => ({ ...prev, [k]: { ...(prev[k] ?? base), ...patch } }));
  }, []);

  const value = React.useMemo<CompanyScopeContextType>(() => {
    const isGroup = Boolean(selectedId) && isGroupCompany(companies, selectedId!);
    // A company that keeps its own work shows with its group in HR only (spec 2026-12-03).
    const withSeparate = SHARED_WITH_SEPARATE.has(section);
    const treeCompanyIds = selectedId ? (withSeparate ? subtree(companies, selectedId) : sharedSubtree(companies, selectedId)) : [];
    const names = new Map(companies.map((c) => [c.id, c.name]));
    // A remembered company that left the tree, or that I lost, is forgotten.
    const liveFilter = filter.filter((id) => treeCompanyIds.includes(id));
    return {
      locked: fixedHere,
      oneWorkplace,
      isGroup,
      inTree: isGroup && scope === 'tree',
      section,
      scope,
      setScope: (next) => {
        if (!key) return;
        choose(key, { scope: next }, { scope, filter });
        write(`${SCOPE_KEY}${key}`, next);
      },
      setFilter: (ids) => {
        if (!key) return;
        choose(key, { filter: ids }, { scope, filter });
        write(`${FILTER_KEY}${key}`, ids.join(','));
      },
      companyIds: selectedId ? scopeCompanyIds(companies, selectedId, scope, liveFilter, withSeparate) : [],
      companyIdsWithSeparate: selectedId ? scopeCompanyIds(companies, selectedId, scope, filter, true) : [],
      requestIds: selectedId ? requestCompanyIds(companies, selectedId, scope, liveFilter) : [],
      treeCompanyIds,
      filter: liveFilter,
      companyName: (id) => names.get(id) ?? id,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companies, selectedId, key, scope, filter.join(','), choose, fixedHere, oneWorkplace]);

  return <CompanyScopeContext.Provider value={value}>{children}</CompanyScopeContext.Provider>;
}

export function useCompanyScope(): CompanyScopeContextType {
  const context = React.useContext(CompanyScopeContext);
  if (!context) {
    // Above the provider (the login screen): one company, no scope.
    return {
      locked: false, oneWorkplace: false, isGroup: false, inTree: false, section: 'home', scope: 'self', setScope: () => {},
      companyIds: [], companyIdsWithSeparate: [], requestIds: [], treeCompanyIds: [], filter: [], setFilter: () => {}, companyName: (id) => id,
    };
  }
  return context;
}
