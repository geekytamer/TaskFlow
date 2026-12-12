'use client';

import * as React from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { subtree } from '@/lib/company-tree';
import { fanOut, latest } from '@/lib/fan-out';
import { issuingCompanies } from '@/lib/umbrella';
import { useAccessTo } from '@/modules/groups/hooks/use-company-access';
import { getEmployees, type Employee } from '@/services/hrService';
import { openCompanies } from '../lib/open-companies';

/**
 * A login's staff record: the company it is registered in and a way to open
 * it (that is where the company is changed). Looked for in the open company
 * and those under it that I may read HR in; nothing is shown otherwise.
 */
export function EmployeeRecordLink({ userId }: { userId: string }) {
  const { companies, selectedCompany } = useCompany();
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const ids = React.useMemo(
    () => (selectedCompany ? issuingCompanies(subtree(companies, selectedCompany.id), companies, 'hr.view') : []),
    [companies, selectedCompany],
  );
  const { accessOf, answered, loading, failed } = useAccessTo(ids);
  const { open, closed } = React.useMemo(() => openCompanies(ids, '/hr/employees', answered, accessOf), [ids, answered, accessOf]);
  const readable = open.filter((id) => answered(id) && accessOf(id).can('hr.view'));
  const key = loading ? '' : readable.join(',');
  // "No record" is only said when every company could be read.
  const readsAll = !failed && closed.length === 0 && readable.length === ids.length;

  const ticket = React.useRef(latest()).current;
  const [found, setFound] = React.useState<{ userId: string; records: Employee[]; complete: boolean } | null>(null);
  React.useEffect(() => {
    const mine = ticket.next();
    setFound(null);
    if (!key) return;
    void fanOut(key.split(','), (id) => getEmployees(id)).then(({ rows, missing }) => {
      if (!ticket.isCurrent(mine)) return;
      setFound({ userId, records: rows.filter((e) => e.userId === userId && e.status !== 'Terminated'), complete: missing.length === 0 });
    });
  }, [key, userId, ticket]);

  if (!found || found.userId !== userId) return null;
  if (!found.records.length && !(found.complete && readsAll)) return null;
  return (
    <section aria-labelledby="staff-record-heading" className="mb-6 rounded-lg border p-4">
      <h2 id="staff-record-heading" className="mb-2 text-sm font-semibold">{tr('Staff record', 'السجل الوظيفي')}</h2>
      {found.records.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tr('No staff record is linked to this login.', 'لا يوجد سجل وظيفي مربوط بهذا الحساب.')}</p>
      ) : (
        <ul className="space-y-3">
          {found.records.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 text-sm">
                <p>
                  <span className="text-muted-foreground">{tr('Registered in: ', 'مسجّل في: ')}</span>
                  <span className="font-medium">{companies.find((c) => c.id === e.companyId)?.name}</span>
                </p>
                {e.jobTitle && <p className="text-muted-foreground">{e.jobTitle}</p>}
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href={`/hr/employees?employee=${encodeURIComponent(e.id)}`}>
                  {accessOf(e.companyId).can('hr.edit') ? tr('Open record or change company', 'فتح السجل أو تغيير الشركة') : tr('Open record', 'فتح السجل')}
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
