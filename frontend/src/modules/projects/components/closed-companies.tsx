'use client';

/**
 * Workspace lists read every company the person belongs to in one request;
 * the companies of the group they cannot open (or where the module is off)
 * are named instead of silently left out.
 */
import { useCompanyScope } from '@/context/company-scope-context';
import { closedSections } from '@/modules/groups/lib/group-aware';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';

export function ClosedCompanies({ path }: { path: string }) {
  const { inTree, companyIds } = useCompanyScope();
  const { accessOf, answered } = useCompanyAccess();
  if (!inTree) return null;
  return <MissingCompanies missing={closedSections(companyIds, path, answered, accessOf)} />;
}
