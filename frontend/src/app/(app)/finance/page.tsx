'use client';

import * as React from 'react';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { FinancePage } from '@/modules/finance/components/finance-page';
import { useCompanyScope } from '@/context/company-scope-context';
import { usePermittedCompanies } from '@/modules/groups/components/company-picker';
import { useI18n } from '@/context/i18n-context';

export default function FinanceRoute() {
  // A whole group opens when any of its companies lets this person in; each section asks its own.
  const { inTree } = useCompanyScope();
  const anywhere = usePermittedCompanies(inTree ? 'finance.view' : '');
  const guard = useAuthGuard(inTree ? undefined : 'finance.view');
  const { user } = guard;
  const loading = guard.loading || (inTree && anywhere.loading && !anywhere.ids.length);
  const allowed = inTree ? anywhere.ids.length > 0 : guard.allowed;
  const { t } = useI18n();

  if (loading || !user) {
    return (
       <div className="flex h-full w-full items-center justify-center">
        <p className="text-muted-foreground">{t('common.loading')}</p>
      </div>
    );
  }

  if (!allowed) {
     return (
      <div className="flex h-full w-full items-center justify-center">
        <p className="text-muted-foreground">{t('auth.financeOnly')}</p>
      </div>
    );
  }

  return <FinancePage />;
}
