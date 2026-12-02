'use client';

import * as React from 'react';
import Link from 'next/link';
import { Landmark } from 'lucide-react';
import { HiddenValue } from '@/components/hidden-value';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/context/i18n-context';
import { PayoutAccountsList } from '@/modules/contacts/components/payout-accounts-section';
import { getVendorBillPayee, type VendorBillPayee } from '@/services/financeService';

/**
 * In the payment window: where to send the money. Shows the payee contact's
 * saved payment details, or says plainly that none are saved and links to the
 * contact to add them.
 */
export function VendorBillPayeeCard({ billId, vendorName }: { billId: string; vendorName: string }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [state, setState] = React.useState<{ loading: boolean; payee: VendorBillPayee | null; failed: boolean }>({ loading: true, payee: null, failed: false });

  React.useEffect(() => {
    let live = true;
    setState({ loading: true, payee: null, failed: false });
    getVendorBillPayee(billId)
      .then((payee) => { if (live) setState({ loading: false, payee, failed: false }); })
      .catch(() => { if (live) setState({ loading: false, payee: null, failed: true }); });
    return () => { live = false; };
  }, [billId]);

  const contact = state.payee?.contact ?? null;
  const accounts = [...(contact?.payoutAccounts ?? [])].sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));

  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Landmark className="h-4 w-4" />
          {tr('Pay to', 'الدفع إلى')}: <span className="font-semibold">{contact?.name ?? vendorName}</span>
        </div>
        {contact && (
          <Link href={`/contacts/${contact.id}`} className="text-xs text-primary hover:underline">
            {tr('Open contact', 'فتح جهة الاتصال')}
          </Link>
        )}
      </div>
      {state.loading ? (
        <Skeleton className="h-16 w-full" />
      ) : state.failed ? (
        <p className="text-xs text-muted-foreground">{tr('Could not load the payment details.', 'تعذّر تحميل بيانات الدفع.')}</p>
      ) : !contact ? (
        <p className="rounded-md border border-dashed p-2 text-xs text-muted-foreground">
          {tr(
            'This bill is not linked to a contact, so no payment details can be shown. Check the vendor name or add it as a contact.',
            'هذه الفاتورة غير مرتبطة بجهة اتصال، فلا تظهر بيانات الدفع. تحقق من اسم المورد أو أضفه كجهة اتصال.',
          )}
        </p>
      ) : contact.payoutAccounts === undefined ? (
        <HiddenValue />
      ) : accounts.length === 0 ? (
        <p className="rounded-md border border-dashed border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          {tr(
            `No payment details saved for ${contact.name}. Add the bank account on the contact once and it shows here for every payment.`,
            `لا توجد بيانات دفع محفوظة لـ ${contact.name}. أضف الحساب البنكي في جهة الاتصال مرة واحدة وسيظهر هنا في كل دفعة.`,
          )}{' '}
          <Link href={`/contacts/${contact.id}`} className="font-medium underline">{tr('Add now', 'أضف الآن')}</Link>
        </p>
      ) : (
        <PayoutAccountsList accounts={accounts} columns={accounts.length > 1 ? 2 : 1} />
      )}
    </div>
  );
}
