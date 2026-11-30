'use client';

/**
 * A panel that belongs to one legal company (its bank, its VAT return), with a
 * whole group open: the company is chosen here, inside the page, and the panel
 * works in it. The choice is remembered per section. On one company it renders
 * the panel as before.
 */
import * as React from 'react';
import { Building2 } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { pickCompany } from '../lib/one-company';
import { usePermittedCompanies } from './company-picker';
import { InCompany } from './in-company';

export function OneCompany({ permission, children }: { permission: string; children: React.ReactNode }) {
  const { inTree, section, companyName } = useCompanyScope();
  const { selectedCompany } = useCompany();
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { ids, loading } = usePermittedCompanies(inTree ? permission : '');
  const memory = `taskflow_one_${selectedCompany?.id ?? ''}:${section}`;
  const [remembered, setRemembered] = React.useState('');
  React.useEffect(() => {
    try { setRemembered(localStorage.getItem(memory) ?? ''); } catch { setRemembered(''); }
  }, [memory]);
  if (!inTree) return <>{children}</>;
  if (loading && !ids.length) return <Skeleton className="h-40 w-full rounded-lg" />;
  const target = pickCompany(ids, remembered);
  if (!target) return <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">{tr('You have no access to this in the companies shown.', 'لا صلاحية لك هنا في الشركات المعروضة.')}</p>;
  const choose = (id: string) => {
    setRemembered(id);
    try { localStorage.setItem(memory, id); } catch { /* forgets, still works */ }
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        {ids.length === 1 ? <span className="font-medium"><bdi>{companyName(target)}</bdi></span> : (
          <Select value={target} onValueChange={choose}>
            <SelectTrigger className="h-9 w-[16rem] max-w-full" aria-label={tr('Company', 'الشركة')}><SelectValue /></SelectTrigger>
            <SelectContent>{ids.map((id) => <SelectItem key={id} value={id}>{companyName(id)}</SelectItem>)}</SelectContent>
          </Select>
        )}
      </div>
      <InCompany key={target} companyId={target}>{children}</InCompany>
    </div>
  );
}
