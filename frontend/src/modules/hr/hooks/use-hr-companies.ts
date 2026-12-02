'use client';

import * as React from 'react';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { usePermissions } from '@/context/permissions-context';
import type { MissingCompany } from '@/lib/fan-out';
import { issuingCompanies } from '@/lib/umbrella';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { openCompanies } from '../lib/open-companies';

/**
 * The companies an HR page reads: the one selected, or every company of the
 * group that keeps its own register and that the person can open. The others
 * are named (`closed`), never read. On a group, nothing is read until every
 * company has answered (`wait`).
 */
export function useHrCompanies(pathname: string) {
  const { selectedCompany, companies } = useCompany();
  const { inTree, companyIds } = useCompanyScope();
  const { accessOf, answered, loading } = useCompanyAccess();
  const own = usePermissions();
  const scopeKey = companyIds.join(',');
  const scopedIds = React.useMemo(
    () => issuingCompanies(inTree ? scopeKey.split(',').filter(Boolean) : selectedCompany ? [selectedCompany.id] : [], companies, 'hr.view'),
    [inTree, scopeKey, selectedCompany, companies],
  );
  const { open, closed } = React.useMemo(
    () => (inTree ? openCompanies(scopedIds, pathname, answered, accessOf) : { open: scopedIds, closed: [] as MissingCompany[] }),
    [inTree, scopedIds, pathname, answered, accessOf],
  );
  const can = React.useCallback((companyId: string, key: string) => (inTree ? accessOf(companyId).can(key) : own.can(key)), [inTree, accessOf, own]);
  const nameOf = React.useCallback((id: string) => companies.find((c) => c.id === id)?.name ?? '', [companies]);
  return { inTree, ids: open, idsKey: open.join(','), closed, wait: inTree && loading, can, nameOf };
}
