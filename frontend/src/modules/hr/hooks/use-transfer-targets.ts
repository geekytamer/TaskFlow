'use client';

import * as React from 'react';
import { useCompany } from '@/context/company-context';
import { useAccessTo } from '@/modules/groups/hooks/use-company-access';
import { openCompanies } from '../lib/open-companies';
import { transferCandidates } from '../lib/transfer-targets';

const NONE: string[] = [];

/**
 * Where a person registered in this company can be moved: the other companies
 * of its group where I may add and change staff. Asked only while a record is
 * open; the same on one company as on the whole group.
 */
export function useTransferTargets(fromCompanyId: string | null): { targets: string[]; hasSisters: boolean } {
  const { companies } = useCompany();
  const ids = React.useMemo(() => (fromCompanyId ? transferCandidates(companies, fromCompanyId) : NONE), [companies, fromCompanyId]);
  const { accessOf, answered } = useAccessTo(ids);
  const targets = React.useMemo(() => {
    const known = ids.filter(answered);
    return openCompanies(known, '/hr/employees', answered, accessOf).open
      .filter((id) => accessOf(id).can('hr.create') && accessOf(id).can('hr.edit'));
  }, [ids, answered, accessOf]);
  return { targets, hasSisters: ids.length > 0 };
}
