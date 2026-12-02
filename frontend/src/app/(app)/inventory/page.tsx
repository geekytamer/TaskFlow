'use client';

import * as React from 'react';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { useI18n } from '@/context/i18n-context';
import { InventoryPage } from '@/modules/inventory/components/inventory-page';
import { useCompanyScope } from '@/context/company-scope-context';
import { PerCompany } from '@/modules/groups/components/per-company';
import { GroupCatalogue } from '@/modules/inventory/components/group-catalogue';

export default function InventoryRoute() {
  const { user, loading, allowed } = useAuthGuard('inventory.view');
  const { t } = useI18n();
  const { inTree, companyIds } = useCompanyScope();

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
        <p className="text-muted-foreground">{t('auth.operationsOnly')}</p>
      </div>
    );
  }

  // A group open whole: one product catalogue, then each company's own stock (a legal register).
  if (inTree) {
    return (
      <div className="space-y-6">
        {companyIds.length > 1 && <GroupCatalogue />}
        <PerCompany><InventoryPage /></PerCompany>
      </div>
    );
  }
  return <InventoryPage />;
}
