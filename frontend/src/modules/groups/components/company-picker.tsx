'use client';

/**
 * Where a new record goes when a whole group is open: the companies in view
 * where the person may create it. The default is the one company the filter
 * shows, else the group company itself.
 */
import * as React from 'react';
import { isWorkRecord, issuingCompanies, writesLegalRecord } from '@/lib/umbrella';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useTreeAccess } from '../hooks/use-company-access';
import { InCompany } from './in-company';

/** Companies in view where `permission` is granted (checked per company), group company first. */
export function usePermittedCompanies(permission: string, withSeparate = false): { ids: string[]; loading: boolean; failed: boolean } {
  const { companyIds: shared, companyIdsWithSeparate } = useCompanyScope();
  const companyIds = withSeparate ? companyIdsWithSeparate : shared;
  const { companies } = useCompany();
  const { accessOf, loading, failed } = useTreeAccess(Boolean(permission), withSeparate);
  // The group with no register of its own holds no legal records: never offered for them.
  const ids = issuingCompanies(companyIds, companies, permission);
  return { ids: permission ? ids.filter((id) => accessOf(id).can(permission)) : [], loading, failed };
}

/** withSeparate: for a page that also lists the group's separate companies (papers). */
export const useCreateChoices = (permission: string, withSeparate = false): string[] => usePermittedCompanies(permission, withSeparate).ids;

/**
 * The company a page's own create form writes to. On a single company it is
 * that company; on a whole group it is chosen with `<CreateTargetSelect>`
 * among the companies where the person may create: the one company the filter
 * shows, else the last one chosen in this section, else the group company.
 */
export function useCreateTarget(permission: string) {
  const { selectedCompany } = useCompany();
  const { inTree, filter, section, oneWorkplace } = useCompanyScope();
  const choices = useCreateChoices(inTree ? permission : '');
  const memory = `taskflow_create_${selectedCompany?.id ?? ''}:${section}`;
  const [picked, setPickedState] = React.useState('');
  React.useEffect(() => {
    try { setPickedState(localStorage.getItem(memory) ?? ''); } catch { setPickedState(''); }
  }, [memory]);
  const setPicked = React.useCallback((id: string) => {
    setPickedState(id);
    try { localStorage.setItem(memory, id); } catch { /* forgets, still works */ }
  }, [memory]);
  // A group with no register of its own is never where a legal record goes, on its own pages either.
  const preferred = selectedCompany?.isUmbrella && writesLegalRecord(permission) ? '' : selectedCompany?.id ?? '';
  // One workplace: tasks and projects go to the group, no choice offered.
  const home = selectedCompany?.id ?? '';
  if (inTree && oneWorkplace && isWorkRecord(permission) && choices.includes(home)) {
    return { inTree, choices: [home], target: home, setTarget: setPicked, fixed: true };
  }
  const only = filter.length === 1 ? filter[0] : '';
  const target = !inTree ? preferred
    : choices.includes(only) ? only
    : choices.includes(picked) ? picked
    : choices.includes(preferred) ? preferred : choices[0] ?? '';
  return { inTree, choices, target, setTarget: setPicked, fixed: false };
}

export function CreateTargetSelect({ choices, target, setTarget, fixed }: { choices: string[]; target: string; setTarget: (id: string) => void; fixed?: boolean }) {
  const { inTree, companyName } = useCompanyScope();
  const { language } = useI18n();
  if (!inTree || fixed || choices.length === 0) return null;
  // One company allowed: say where the record goes rather than offer a choice.
  if (choices.length === 1) {
    return <span className="text-sm text-muted-foreground">{(language === 'ar' ? 'إلى: ' : 'To: ') + companyName(choices[0])}</span>;
  }
  return (
    <Select value={target} onValueChange={setTarget}>
      <SelectTrigger className="h-9 w-[12rem]" aria-label={language === 'ar' ? 'الإضافة إلى' : 'Add to'}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {choices.map((id) => (
          <SelectItem key={id} value={id}>{(language === 'ar' ? 'إلى: ' : 'To: ') + companyName(id)}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * The create control for a list whose dialog finds its company by itself: on
 * a single company it renders `children` as before; on a whole group it adds
 * the company choice and renders `children` inside that company.
 */
export function CreateInCompany({ permission, children }: {
  permission: string;
  /** The create control, or a function of the company it creates in (to pass that company's own lists). */
  children: React.ReactNode | ((companyId: string) => React.ReactNode);
}) {
  const { selectedCompany } = useCompany();
  const { inTree, choices, target, setTarget, fixed } = useCreateTarget(permission);
  const render = (id: string) => (typeof children === 'function' ? children(id) : children);
  if (!inTree) return <>{render(selectedCompany?.id ?? '')}</>;
  if (!target) return null;
  return (
    <div className="flex items-center gap-2">
      <CreateTargetSelect choices={choices} target={target} setTarget={setTarget} fixed={fixed} />
      {/* Another company starts its form afresh: nothing chosen from the last one carries over. */}
      <InCompany key={target} companyId={target}>{render(target)}</InCompany>
    </div>
  );
}
