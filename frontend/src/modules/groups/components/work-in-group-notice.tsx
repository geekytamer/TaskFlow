'use client';

/**
 * On the tasks and projects pages of a company whose work lives in its group
 * (one workplace, owner 2026-12-09): says so and opens the group, instead of
 * showing an empty list.
 */
import * as React from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { workHomeOf } from '@/lib/umbrella';

export function WorkInGroupNotice() {
  const { companies, selectedCompany, setSelectedCompany } = useCompany();
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  if (!selectedCompany) return null;
  const home = workHomeOf(companies, selectedCompany.id);
  if (home === selectedCompany.id) return null;
  const group = companies.find((c) => c.id === home);
  if (!group) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4 text-sm">
      <p>
        {tr(
          `${selectedCompany.name}'s tasks and projects are in ${group.name}, where the whole team works. New ones are saved there too, marked for ${selectedCompany.name}.`,
          `مهام ومشاريع ${selectedCompany.name} صارت في ${group.name}، حيث يشتغل الفريق كله. والجديد ينحفظ هناك أيضاً ومكتوب عليه أنه لـ${selectedCompany.name}.`,
        )}
      </p>
      <Button size="sm" onClick={() => setSelectedCompany(group)}>
        <ArrowLeftRight className="me-1.5 h-4 w-4" aria-hidden />
        {tr(`Open ${group.name}`, `افتح ${group.name}`)}
      </Button>
    </div>
  );
}
