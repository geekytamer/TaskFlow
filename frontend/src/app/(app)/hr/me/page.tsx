'use client';

import * as React from 'react';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { useI18n } from '@/context/i18n-context';
import { MyHrPage } from '@/modules/hr/components/my-hr-page';

/** Everyone's own HR: no HR rights needed, only a login linked to an employee record. */
export default function MyHrRoute() {
  const { user, loading } = useAuthGuard();
  const { t } = useI18n();

  if (loading || !user) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <p className="text-muted-foreground">{t('common.loading')}</p>
      </div>
    );
  }

  return <MyHrPage />;
}
