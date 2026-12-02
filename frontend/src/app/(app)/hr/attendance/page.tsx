'use client';

import * as React from 'react';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { useI18n } from '@/context/i18n-context';
import { AttendancePage } from '@/modules/hr/components/attendance-page';

export default function AttendanceRoute() {
  const { user, loading } = useAuthGuard('hr.view_attendance');
  const { t } = useI18n();

  if (loading || !user) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <p className="text-muted-foreground">{t('common.loading')}</p>
      </div>
    );
  }

  // It reads ?tab= from the address: useSearchParams needs a Suspense boundary to build.
  return <React.Suspense fallback={null}><AttendancePage /></React.Suspense>;
}
