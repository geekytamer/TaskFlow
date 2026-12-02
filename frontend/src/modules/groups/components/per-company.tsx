'use client';

/**
 * A panel that works on one company, shown for each company of a group in
 * view: one section per company, each inside that company, so everything in
 * it (lists, dialogs, actions) works with that company's own data and rules.
 * On a single company it renders the panel once, as before.
 */
import * as React from 'react';
import { usePathname } from 'next/navigation';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { closedSections, sectionCompanies } from '../lib/group-aware';
import { useCompanyAccess } from '../hooks/use-company-access';
import { InCompany } from './in-company';
import { MissingCompanies } from './missing-companies';

/**
 * Inside one company's section of a group page: the section's position, so the
 * first keeps the page title and the rest drop the repeat. Null outside.
 */
const SectionContext = React.createContext<number | null>(null);
export const useInCompanySection = () => React.useContext(SectionContext);

export function PerCompany({ children }: { children: React.ReactNode }) {
  const { inTree, companyIds, companyName } = useCompanyScope();
  const { companies } = useCompany();
  const pathname = usePathname() ?? '/';
  const { accessOf, answered } = useCompanyAccess();
  if (!inTree) return <>{children}</>;
  const sections = sectionCompanies(companyIds, companies, pathname);
  // A company that refuses the person (or has the page's module off) is named
  // once, not shown as an empty section whose loads all fail.
  const closed = closedSections(sections, pathname, answered, accessOf);
  const closedIds = new Set(closed.map((m) => m.companyId));
  const shown = sections.filter((id) => !closedIds.has(id));
  return (
    <div className="space-y-8">
      <MissingCompanies missing={closed} />
      {shown.map((id, index) => (
        // After the first section, a page's own title is not repeated.
        <section key={id} aria-label={companyName(id)} className={index > 0 ? 'space-y-3 [&_h1]:hidden' : 'space-y-3'}>
          <h2 className="border-b pb-1 text-sm font-semibold text-muted-foreground">{companyName(id)}</h2>
          <SectionContext.Provider value={index}>
            <InCompany companyId={id}>{children}</InCompany>
          </SectionContext.Provider>
        </section>
      ))}
    </div>
  );
}
