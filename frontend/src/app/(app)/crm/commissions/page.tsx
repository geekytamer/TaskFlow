'use client';

import * as React from 'react';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { useI18n } from '@/context/i18n-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { usePermittedCompanies } from '@/modules/groups/components/company-picker';
import { Button } from '@/components/ui/button';
import { CommissionsPageV2 as CommissionsPage } from '@/modules/crm/components/commissions-page-v2';

export default function CommissionsRoute() {
  // A whole group opens when any of its companies lets this person in; each row is its own company's.
  const { inTree } = useCompanyScope();
  const anywhere = usePermittedCompanies(inTree ? 'commissions.view' : '');
  const guard = useAuthGuard(inTree ? undefined : 'commissions.view');
  const { user } = guard;
  const loading = guard.loading || (inTree && anywhere.loading && !anywhere.ids.length);
  const allowed = inTree ? anywhere.ids.length > 0 : guard.allowed;
  const { t, language } = useI18n();

  if (loading || !user) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <p className="text-muted-foreground">{t('common.loading')}</p>
      </div>
    );
  }

  if (!allowed && inTree && anywhere.failed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3">
        <p className="text-muted-foreground">{language === 'ar' ? 'تعذر التحقق من صلاحياتك.' : "Your access couldn't be checked."}</p>
        <Button variant="outline" onClick={() => window.location.reload()}>{language === 'ar' ? 'أعد المحاولة' : 'Try again'}</Button>
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <p className="text-muted-foreground">{language === 'ar' ? 'لا صلاحية لك لعرض العمولات.' : 'You have no access to commissions.'}</p>
      </div>
    );
  }

  return <CommissionsPage />;
}
