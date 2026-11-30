'use client';

/**
 * Reads per-company lists for a table: the one company open (an error is an
 * error), or every company of a whole group in view (one that can't be read is
 * named, the rest show).
 */
import * as React from 'react';
import { useCompanyScope } from '@/context/company-scope-context';
import { fanOut, type MissingCompany, type MissingReason } from '@/lib/fan-out';

export type AcrossRow<T> = T & { companyId: string };

export function useAcross() {
  const { inTree, companyIds } = useCompanyScope();
  const key = companyIds.join(',');
  const ids = React.useMemo(() => key.split(',').filter(Boolean), [key]);
  const read = React.useCallback(
    async <T extends object>(load: (companyId: string) => Promise<T[]>, skip?: (companyId: string) => MissingReason | null): Promise<{ rows: Array<AcrossRow<T>>; missing: MissingCompany[] }> => {
      if (inTree) return fanOut(ids, load, { skip });
      const id = ids[0];
      if (!id || skip?.(id)) return { rows: [], missing: [] };
      return { rows: (await load(id)).map((row) => ({ ...row, companyId: (row as { companyId?: string }).companyId || id })), missing: [] };
    },
    [inTree, ids],
  );
  /** The one company in view, or '' when several are: for actions on a company as a whole. */
  const only = ids.length === 1 ? ids[0] : '';
  return { ids, key, inTree, only, read };
}
