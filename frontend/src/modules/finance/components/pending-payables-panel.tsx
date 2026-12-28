'use client';

import * as React from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { CurrencyTotals } from '@/modules/groups/components/currency-totals';
import { useAcross, type AcrossRow } from '@/modules/groups/hooks/use-across';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { useRowMoney } from '@/modules/groups/hooks/use-row-money';
import { inCompanyCurrencies } from '../lib/finance-rows';
import { groupPayables } from '../lib/payable-groups';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { billPendingPayable, getPendingPayables, type PendingPayable } from '@/services/financeService';
import { ArrowUpRight, ChevronDown, FilePlus2, RefreshCw, ShoppingCart, Megaphone } from 'lucide-react';

/**
 * Money the company owes that nobody has raised a bill for yet: goods received
 * against a purchase order, and campaign deliverables handed to an external
 * vendor. Both are real obligations the moment they happen, but until a vendor
 * bill exists they sit outside AP, so payables ageing understates what is due.
 * This panel stays closed above the bills and shows only what is due; opened,
 * it groups each campaign's work on one line, keeps agreed work that is not
 * delivered yet under Upcoming, and turns any of them into a draft bill.
 */

const sourceIcon = {
  purchase_order: ShoppingCart,
  campaign_deliverable: Megaphone,
} as const;

interface DraftForm {
  amount: string;
  issueDate: string;
  dueDate: string;
  referenceInvoiceNumber: string;
  notes: string;
}

const isoToday = () => format(new Date(), 'yyyy-MM-dd');
const isoInDays = (days: number) => format(new Date(Date.now() + days * 86400000), 'yyyy-MM-dd');

export function PendingPayablesPanel({ onBilled }: { onBilled?: () => void }) {
  const { key: scopeKey, inTree, read } = useAcross();
  const { accessOf } = useCompanyAccess();
  const { currencyOf, money, baseCurrency } = useRowMoney();
  const skipOff = useModuleSkip();
  const ticket = React.useRef(0);
  const { language } = useI18n();
  const { toast } = useToast();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);

  const [rows, setRows] = React.useState<AcrossRow<PendingPayable>[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [selected, setSelected] = React.useState<AcrossRow<PendingPayable> | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState<DraftForm>({
    amount: '',
    issueDate: isoToday(),
    dueDate: isoInDays(30),
    referenceInvoiceNumber: '',
    notes: '',
  });

  const load = React.useCallback(async () => {
    if (!scopeKey) {
      setRows([]);
      setLoading(false);
      return;
    }
    const mine = ++ticket.current;
    setLoading(true);
    try {
      const answer = await read(getPendingPayables, inTree ? skipOff('vendor-bills') : undefined);
      if (mine !== ticket.current) return;
      setRows(answer.rows);
    } catch (error: any) {
      if (mine !== ticket.current) return;
      toast({
        variant: 'destructive',
        title: tr('Could not load pending payables', 'تعذّر تحميل المستحقات المعلّقة'),
        description: error?.message,
      });
    } finally {
      if (mine === ticket.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, inTree, read, skipOff, toast]);

  React.useEffect(() => {
    load();
  }, [load]);

  const openPreview = (row: AcrossRow<PendingPayable>) => {
    setSelected(row);
    setForm({
      amount: String(row.amount),
      issueDate: isoToday(),
      dueDate: isoInDays(30),
      referenceInvoiceNumber: '',
      notes: row.description,
    });
  };

  const enteredAmount = Number(form.amount);
  const amountValid = Number.isFinite(enteredAmount) && enteredAmount > 0 && (!selected || enteredAmount <= selected.amount + 0.0001);

  const handleCreate = async () => {
    if (!selected || !amountValid) return;
    setSaving(true);
    try {
      const bill = await billPendingPayable(selected.companyId, {
        sourceType: selected.sourceType,
        sourceId: selected.sourceId,
        amount: enteredAmount,
        issueDate: new Date(form.issueDate),
        dueDate: new Date(form.dueDate),
        referenceInvoiceNumber: form.referenceInvoiceNumber.trim() || undefined,
        notes: form.notes.trim() || undefined,
      });
      toast({
        title: tr('Draft bill created', 'تم إنشاء مسودة فاتورة'),
        description: `${bill.billNumber} · ${money(bill.amount, selected.companyId)}`,
      });
      setSelected(null);
      await load();
      onBilled?.();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: tr('Could not create the bill', 'تعذّر إنشاء الفاتورة'),
        description: error?.message,
      });
    } finally {
      setSaving(false);
    }
  };

  const due = rows.filter((row) => row.stage === 'due');
  const upcoming = rows.filter((row) => row.stage === 'upcoming');
  const totalOf = (list: AcrossRow<PendingPayable>[]) => <CurrencyTotals totals={inCompanyCurrencies(list, currencyOf, (row) => row.amount, baseCurrency)} />;
  // A single company shows the button as before; in a group each row asks its own company.
  const canBill = (companyId: string) => !inTree || accessOf(companyId).can('vendor-bills.create');

  const groupList = (list: AcrossRow<PendingPayable>[]) => (
    <ul className="divide-y rounded-md border">
      {groupPayables(list).map((group) => {
        const Icon = sourceIcon[group.sourceType];
        return (
          <li key={group.key}>
            <Collapsible>
              <CollapsibleTrigger className="group flex w-full items-center gap-3 px-3 py-2.5 text-start text-sm hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{group.title}</span>
                  <CompanyLabel companyId={group.companyId} />
                </span>
                <Badge variant="secondary" className="tabular-nums">{group.rows.length}</Badge>
                <span className="whitespace-nowrap font-semibold tabular-nums">{money(group.amount, group.companyId)}</span>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <ul className="divide-y border-t bg-muted/20">
                  {group.rows.map((row) => (
                    <li key={row.sourceId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 ps-10 text-sm">
                      <span className="min-w-0 flex-1 basis-40">
                        <span className="block font-medium">{row.vendorName}</span>
                        <span className="block text-xs text-muted-foreground">
                          {row.sourceType === 'campaign_deliverable' ? row.sourceLabel : row.sourceContext}
                          {row.alreadyBilled ? ` · ${tr('Already billed', 'مفوتر سابقاً')} ${money(row.alreadyBilled, row.companyId)}` : ''}
                        </span>
                      </span>
                      <span className="tabular-nums">{money(row.amount, row.companyId)}</span>
                      {canBill(row.companyId) && (
                        <Button size="sm" variant="outline" onClick={() => openPreview(row)}>
                          {tr('Preview & bill', 'معاينة وفوترة')}
                        </Button>
                      )}
                    </li>
                  ))}
                  <li className="px-3 py-2 ps-10">
                    <Link href={group.sourceRoute} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                      {group.sourceType === 'campaign_deliverable' ? tr('Open the campaign', 'فتح الحملة') : tr('Open the purchase order', 'فتح أمر الشراء')}
                      <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  </li>
                </ul>
              </CollapsibleContent>
            </Collapsible>
          </li>
        );
      })}
    </ul>
  );

  return (
    <Card data-tutorial="finance-pending-payables">
      <Collapsible>
        <CollapsibleTrigger className="group flex w-full items-center gap-3 rounded-lg px-4 py-3 text-start hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <FilePlus2 className="h-5 w-5 shrink-0" />
          <span className="min-w-0 flex-1 font-semibold">{tr('Payables awaiting a bill', 'مستحقات بانتظار الفوترة')}</span>
          {loading ? (
            <Skeleton className="h-5 w-24" />
          ) : due.length > 0 ? (
            <>
              <Badge variant="secondary" className="tabular-nums">{due.length}</Badge>
              <span className="whitespace-nowrap text-sm font-semibold tabular-nums">{totalOf(due)}</span>
            </>
          ) : (
            <span className="text-sm text-muted-foreground">{tr('Nothing due', 'لا يوجد مستحق')}</span>
          )}
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <CardContent className="space-y-3 pt-1">
            <div className="flex items-start justify-between gap-3">
              <CardDescription>
                {tr(
                  'Published campaign work and received orders that have no vendor bill yet.',
                  'شغل حملات منشور وأوامر شراء مستلمة، ولم تُصدر لها فاتورة مورّد بعد.',
                )}
              </CardDescription>
              <Button variant="ghost" size="icon" className="shrink-0" onClick={() => load()} title={tr('Refresh', 'تحديث')} aria-label={tr('Refresh', 'تحديث')}>
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
            {due.length > 0 ? groupList(due) : !loading && (
              <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
                {tr('Everything published or received has a bill.', 'كل ما نُشر أو استُلم له فاتورة.')}
              </p>
            )}
            {upcoming.length > 0 && (
              <Collapsible>
                <CollapsibleTrigger className="group flex w-full items-center gap-3 rounded-md px-3 py-2 text-start text-sm text-muted-foreground hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-data-[state=open]:rotate-180" />
                  <span className="min-w-0 flex-1">{tr('Upcoming: agreed, not published or received yet', 'قادم: متفق عليه ولم يُنشر أو يُستلم بعد')}</span>
                  <Badge variant="outline" className="tabular-nums">{upcoming.length}</Badge>
                  <span className="whitespace-nowrap tabular-nums">{totalOf(upcoming)}</span>
                </CollapsibleTrigger>
                <CollapsibleContent className="pt-2">{groupList(upcoming)}</CollapsibleContent>
              </Collapsible>
            )}
          </CardContent>
        </CollapsibleContent>
      </Collapsible>

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{tr('Preview payable', 'معاينة المستحق')}</DialogTitle>
            <DialogDescription>
              {tr(
                'Check what generated this obligation before turning it into a draft vendor bill.',
                'تحقق مما أنشأ هذا الالتزام قبل تحويله إلى مسودة فاتورة مورّد.',
              )}
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="space-y-4">
              <div className="space-y-2 rounded-lg border bg-muted/20 p-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">{tr('Source', 'المصدر')}</span>
                  <Link href={selected.sourceRoute} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                    {selected.sourceLabel}
                    <ArrowUpRight className="h-3 w-3" />
                  </Link>
                </div>
                {selected.sourceContext && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">{tr('Context', 'السياق')}</span>
                    <span>{selected.sourceContext}</span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">{tr('Vendor', 'المورّد')}</span>
                  <span className="font-medium">{selected.vendorName}</span>
                </div>
                {Boolean(selected.alreadyBilled) && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">{tr('Already billed', 'مفوتر سابقاً')}</span>
                    <span className="tabular-nums">{money(selected.alreadyBilled || 0, selected.companyId)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">{tr('Outstanding', 'المتبقي')}</span>
                  <span className="font-semibold tabular-nums">{money(selected.amount, selected.companyId)}</span>
                </div>
                <p className="border-t pt-2 text-muted-foreground">{selected.description}</p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>{tr('Bill amount', 'مبلغ الفاتورة')}</Label>
                  <Input
                    type="number"
                    min={0}
                    step="0.001"
                    value={form.amount}
                    onChange={(event) => setForm((prev) => ({ ...prev, amount: event.target.value }))}
                  />
                  {!amountValid && (
                    <p className="text-xs text-destructive">
                      {tr(
                        `Enter an amount between 0 and ${selected.amount}.`,
                        `أدخل مبلغاً بين 0 و ${selected.amount}.`,
                      )}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label>{tr("Vendor's invoice no.", 'رقم فاتورة المورّد')}</Label>
                  <Input
                    value={form.referenceInvoiceNumber}
                    onChange={(event) => setForm((prev) => ({ ...prev, referenceInvoiceNumber: event.target.value }))}
                    placeholder={tr('Optional', 'اختياري')}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{tr('Issue date', 'تاريخ الإصدار')}</Label>
                  <Input
                    type="date"
                    value={form.issueDate}
                    onChange={(event) => setForm((prev) => ({ ...prev, issueDate: event.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{tr('Due date', 'تاريخ الاستحقاق')}</Label>
                  <Input
                    type="date"
                    value={form.dueDate}
                    onChange={(event) => setForm((prev) => ({ ...prev, dueDate: event.target.value }))}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>{tr('Notes', 'ملاحظات')}</Label>
                  <Textarea
                    rows={2}
                    value={form.notes}
                    onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))}
                  />
                </div>
              </div>

              {amountValid && enteredAmount < selected.amount - 0.0001 && (
                <p className="text-xs text-muted-foreground">
                  {tr(
                    `Partial bill — ${money(selected.amount - enteredAmount, selected.companyId)} stays outstanding on this source.`,
                    `فوترة جزئية — يبقى ${money(selected.amount - enteredAmount, selected.companyId)} مستحقاً على هذا المصدر.`,
                  )}
                </p>
              )}
              <Badge variant="outline" className="font-normal">
                {tr('Created as Draft — approve it to post to AP.', 'تُنشأ كمسودة — اعتمدها لترحيلها إلى الذمم الدائنة.')}
              </Badge>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSelected(null)} disabled={saving}>
              {tr('Cancel', 'إلغاء')}
            </Button>
            <Button onClick={handleCreate} disabled={saving || !amountValid}>
              {saving ? tr('Creating…', 'جارٍ الإنشاء…') : tr('Create draft bill', 'إنشاء مسودة فاتورة')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
