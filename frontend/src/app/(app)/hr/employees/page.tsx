'use client';

import * as React from 'react';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { useI18n } from '@/context/i18n-context';
import { EmployeesPage } from '@/modules/hr/components/employees-page';

export default function EmployeesRoute() {
  const { user, loading } = useAuthGuard('hr.view');
  const { t } = useI18n();

  if (loading || !user) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <p className="text-muted-foreground">{t('common.loading')}</p>
      </div>
    );
  }

  // It reads ?files= from the address: useSearchParams needs a Suspense boundary to build.
  return <React.Suspense fallback={null}><EmployeesPage /></React.Suspense>;
}
