
'use client';

import * as React from 'react';
import { firstCompany } from '@/lib/company-section';
import { canOpen, lockOf, type Lock } from '@/lib/work-scope';
import type { Company } from '@/modules/companies/types';
import type { Project } from '@/modules/projects/types';
import type { User } from '@/modules/users/types';
import { getCompanies } from '@/services/companyService';
import { getProjects } from '@/services/projectService';
import { useCurrentUser } from '@/hooks/use-current-user';

export interface CompanyContextType {
  selectedCompany: Company | null;
  setSelectedCompany: (company: Company | null) => void;
  companies: Company[];
  projects: Project[];
  currentUser: User | null;
  /** The person's role name in the selected company, for display only: gates ask usePermissions().can(). */
  currentRole: User['role'] | null;
  refreshCompanies: () => void;
  refreshProjects: () => void;
  loading: boolean;
  /** The company the super admin fixed for this person (see lib/work-scope.ts). */
  lockedCompanyId?: string;
  lock?: Lock;
}

export const CompanyContext = React.createContext<CompanyContextType | undefined>(undefined);

export function CompanyProvider({ children }: { children: React.ReactNode }) {
  const { user: currentUser, loading: userLoading } = useCurrentUser();
  const [companies, setCompanies] = React.useState<Company[]>([]);
  const [projects, setProjects] = React.useState<Project[]>([]);
  const [selectedCompany, setSelectedCompany] = React.useState<Company | null>(null);
  const [loading, setLoading] = React.useState(true);

  const currentRole = React.useMemo(() => {
    if (!currentUser) return null;
    if (selectedCompany && currentUser.companyRoles && currentUser.companyRoles.length > 0) {
      const match = currentUser.companyRoles.find((c) => c.companyId === selectedCompany.id);
      if (match) return match.role;
    }
    return currentUser.role;
  }, [currentUser, selectedCompany]);

  const fetchCompanies = React.useCallback(async () => {
    if (!currentUser) return [];
    try {
      // The server lists the companies this person reaches: their memberships
      // and, under the v2 engine, the companies a group role covers. Filtering
      // here by companyRoles would drop the group-only ones.
      const accessibleCompanies = await getCompanies();
      setCompanies(accessibleCompanies);
      return accessibleCompanies;
    } catch (error) {
      console.error("Failed to fetch companies:", error);
      setCompanies([]);
      return [];
    }
  }, [currentUser]);

  const fetchProjects = React.useCallback(async () => {
    try {
      const projectData = await getProjects();
      setProjects(projectData);
    } catch (error) {
      console.error("Failed to fetch projects:", error);
    }
  }, []);
  
  const initialize = React.useCallback(async () => {
    setLoading(true);
    // Both need only the sign-in, so ask for them together rather than one after the other.
    const [accessibleCompanies] = await Promise.all([fetchCompanies(), fetchProjects()]);

    if (accessibleCompanies.length > 0) {
      const remembered = (() => { try { return localStorage.getItem('selectedCompanyId'); } catch { return null; } })();
      const lock = lockOf(currentUser?.workScope, Boolean(currentUser?.isSuperAdmin), accessibleCompanies);
      const rememberedCompany = accessibleCompanies.find((c) => c.id === remembered);
      // A fixed company wins over a remembered one it closes (the practice company aside).
      const storedCompanyId = lock && !(rememberedCompany && canOpen(lock, rememberedCompany)) ? lock.companyId : remembered;
      // The last company chosen when still accessible, else a group, else the first.
      const companyToSelect = firstCompany(accessibleCompanies, storedCompanyId, currentUser?.companyIds ?? [])!;
      
      if (!selectedCompany || selectedCompany.id !== companyToSelect.id) {
        setSelectedCompany(companyToSelect);
        try { localStorage.setItem('selectedCompanyId', companyToSelect.id); } catch {}
      }
    } else {
      setSelectedCompany(null);
    }
    setLoading(false);
  }, [fetchCompanies, fetchProjects, selectedCompany, currentUser]);


  React.useEffect(() => {
    if (!userLoading && currentUser) {
      initialize();
    }
    if (!userLoading && !currentUser) {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, userLoading]);


  const lock = React.useMemo(
    () => lockOf(currentUser?.workScope, Boolean(currentUser?.isSuperAdmin), companies),
    [currentUser, companies],
  );
  const lockedCompanyId = lock?.companyId;

  const handleSetSelectedCompany = React.useCallback((company: Company | null) => {
    if (company && !canOpen(lock, company)) return;
    setSelectedCompany(company);
    if (company) {
      try { localStorage.setItem('selectedCompanyId', company.id); } catch {}
    } else {
      try { localStorage.removeItem('selectedCompanyId'); } catch {}
    }
  }, [lock]);

  const isLoading = userLoading || loading;

  const value = React.useMemo(() => ({
    selectedCompany,
    setSelectedCompany: handleSetSelectedCompany,
    companies,
    projects,
    currentUser,
    currentRole,
    refreshCompanies: fetchCompanies,
    refreshProjects: fetchProjects,
    loading: isLoading,
    lockedCompanyId,
    lock,
  }), [
    lockedCompanyId,
    lock,
    selectedCompany,
    handleSetSelectedCompany,
    companies,
    projects,
    currentUser,
    currentRole,
    fetchCompanies,
    fetchProjects,
    isLoading,
  ]);

  return (
    <CompanyContext.Provider value={value}>
      {children}
    </CompanyContext.Provider>
  );
}

export function useCompany() {
  const context = React.useContext(CompanyContext);
  if (context === undefined) {
    throw new Error('useCompany must be used within a CompanyProvider');
  }
  return context;
}
