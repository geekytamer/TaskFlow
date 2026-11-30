'use client';

import * as React from 'react';
import { format } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { CurrencyTotals } from '@/modules/groups/components/currency-totals';
import { useAcross } from '@/modules/groups/hooks/use-across';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { useRowMoney } from '@/modules/groups/hooks/use-row-money';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import type { MissingCompany } from '@/lib/fan-out';
import { inCompanyCurrency } from '@/lib/currency';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useLiveRefresh } from '@/lib/live';
import { inCompanyCurrencies, newestFirst } from '../lib/finance-rows';
import { deleteCreditNote, getCreditNotes, getInvoices } from '@/services/financeService';
import type { CreditNote, Invoice } from '@/modules/finance/types';
import { FileMinus, Trash2 } from 'lucide-react';

/**
 * Every credit note the company issued, with the invoice it corrects. Credit
 * notes are created from an invoice's actions; this is where they are found
 * again and, when issued by mistake, deleted (which removes their ledger entries).
 */
export function CreditNotesPanel({ version = 0 }: { version?: number }) {
  const { key: scopeKey, inTree, read } = useAcross();
  const { accessOf } = useCompanyAccess();
  const { currencyOf, amountIn, baseCurrency } = useRowMoney();
  const skipOff = useModuleSkip();
  const ticket = React.useRef(0);
  const { language } = useI18n();
  const tr = React.useCallback((en: string, ar: string) => (language === 'ar' ? ar : en), [language]);
  const { toast } = useToast();
  const confirm = useConfirm();
  const canManage = (companyId: string) => accessOf(companyId).can('invoices.delete');
  const [notes, setNotes] = React.useState<CreditNote[] | null>(null);
  const [invoicesById, setInvoicesById] = React.useState<Map<string, Pick<Invoice, 'invoiceNumber' | 'currency' | 'exchangeRate'>>>(new Map());
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);

  const load = React.useCallback(async (opts?: { quiet?: boolean }) => {
    if (!scopeKey) return;
    const mine = ++ticket.current;
    try {
      const off = inTree ? skipOff('invoices') : undefined;
      const [list, invoices] = await Promise.all([read(getCreditNotes, off), read(getInvoices, off)]);
      if (mine !== ticket.current) return;
      setNotes(newestFirst(list.rows, (n) => n.issueDate));
      setInvoicesById(new Map(invoices.rows.map((i) => [i.id, i])));
      setMissing(list.missing);
    } catch (error: any) {
      if (opts?.quiet || mine !== ticket.current) return;
      setNotes([]);
      toast({ variant: 'destructive', title: tr('Credit notes unavailable', 'إشعارات الدائن غير متاحة'), description: error?.message });
    }
  }, [scopeKey, inTree, read, skipOff, toast, tr]);

  React.useEffect(() => { void load(); }, [load, version]);
  // A note just issued from the invoice list above shows here.
  useLiveRefresh(['credit-notes'], () => void load({ quiet: true }));

  const handleDelete = async (note: CreditNote) => {
    const ok = await confirm({
      title: tr(`Delete credit note ${note.creditNoteNumber}?`, `حذف إشعار الدائن ${note.creditNoteNumber}؟`),
      description: tr(
        'Its ledger entries are removed and the invoice it credited owes the full amount again. Notes in a locked period cannot be deleted.',
        'تُحذف قيوده من الدفتر وتعود الفاتورة المرتبطة مستحقة بالكامل. لا يمكن حذف إشعار ضمن فترة مقفلة.',
      ),
      confirmText: tr('Delete', 'حذف'),
      cancelText: tr('Cancel', 'إلغاء'),
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteCreditNote(note.id);
      toast({ title: tr('Credit note deleted', 'تم حذف إشعار الدائن') });
      await load();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not delete', 'تعذر الحذف'), description: error?.message });
    }
  };

  // A note is in its invoice's currency, and counts at the invoice's own rate.
  const noteInvoice = (n: CreditNote) => (n.invoiceId ? invoicesById.get(n.invoiceId) : undefined);
  const total = inCompanyCurrencies((notes ?? []).filter((n) => n.status === 'Issued'), currencyOf, (n) => inCompanyCurrency(n.total, noteInvoice(n)?.exchangeRate), baseCurrency);
  const canManageAny = (notes ?? []).some((n) => canManage(n.companyId));
  const cols = canManageAny ? 7 : 6;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileMinus className="h-4 w-4 text-muted-foreground" />
          {tr('Credit notes', 'إشعارات الدائن')}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {tr('Issue a credit note from an invoice’s actions. Issued total: ', 'أصدر إشعار دائن من إجراءات الفاتورة. إجمالي الصادر: ')}
          <span className="inline-flex font-semibold tabular-nums text-foreground"><CurrencyTotals totals={total} /></span>
        </p>
      </CardHeader>
      <CardContent>
        <MissingCompanies missing={missing} />
        <div className="max-h-[50vh] overflow-y-auto rounded-lg border">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-background">
              <TableRow>
                <TableHead>{tr('Number', 'الرقم')}</TableHead>
                <TableHead>{tr('Date', 'التاريخ')}</TableHead>
                <TableHead>{tr('Invoice', 'الفاتورة')}</TableHead>
                <TableHead>{tr('Reason', 'السبب')}</TableHead>
                <TableHead>{tr('Status', 'الحالة')}</TableHead>
                <TableHead className="text-end">{tr('Amount', 'المبلغ')}</TableHead>
                {canManageAny && <TableHead className="text-end">{tr('Actions', 'إجراءات')}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {notes === null && Array.from({ length: 2 }).map((_, i) => (
                <TableRow key={i}>{Array.from({ length: cols }).map((__, j) => <TableCell key={j}><Skeleton className="h-5 w-20" /></TableCell>)}</TableRow>
              ))}
              {notes?.map((n) => (
                <TableRow key={n.id}>
                  <TableCell className="font-medium" ><bdi dir="ltr">{n.creditNoteNumber}</bdi><CompanyLabel companyId={n.companyId} /></TableCell>
                  <TableCell>{format(n.issueDate, 'MMM d, yyyy')}</TableCell>
                  <TableCell dir="ltr">{noteInvoice(n)?.invoiceNumber ?? '—'}</TableCell>
                  <TableCell className="max-w-[260px] truncate text-muted-foreground" dir="auto">{n.reason || '—'}</TableCell>
                  <TableCell><Badge variant={n.status === 'Issued' ? 'secondary' : 'outline'}>{n.status === 'Issued' ? tr('Issued', 'صادر') : tr('Void', 'ملغى')}</Badge></TableCell>
                  <TableCell className="text-end tabular-nums">{amountIn(n.total, noteInvoice(n)?.currency, n.companyId)}</TableCell>
                  {canManageAny && (
                    <TableCell className="text-end">
                      {canManage(n.companyId) && <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive" onClick={() => handleDelete(n)} aria-label={tr('Delete', 'حذف')}>
                        <Trash2 className="h-4 w-4" />
                      </Button>}
                    </TableCell>
                  )}
                </TableRow>
              ))}
              {notes?.length === 0 && (
                <TableRow>
                  <TableCell colSpan={cols} className="h-20 text-center text-muted-foreground">
                    {tr('No credit notes yet.', 'لا توجد إشعارات دائن بعد.')}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
