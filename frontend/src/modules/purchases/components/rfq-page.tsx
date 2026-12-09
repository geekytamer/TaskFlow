'use client';

import * as React from 'react';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
  getRfqs, getRfq, createRfq, updateRfq, addRfqQuote, deleteRfqQuote, awardRfqQuote, deleteRfq, createPurchaseOrderFromRfq,
  getSuppliers, type Rfq,
} from '@/services/operationsService';
import type { Supplier } from '@/modules/operations/types';
import { SectionPageShell } from '@/modules/operations/components/section-page-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger, SheetFooter,
} from '@/components/ui/sheet';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Plus, Pencil, Trash2, ArrowLeft, Award, FileQuestion, Trophy, ShoppingCart } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { MissingCompany } from '@/lib/fan-out';
import { useAcross } from '@/modules/groups/hooks/use-across';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { useRowMoney } from '@/modules/groups/hooks/use-row-money';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { CreateInGroup, ForCompanyLine } from '@/modules/groups/components/create-in-group';

function money(n: number) {
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Creates an RFQ, or edits one when `rfq` is given (items lock once a quote is awarded). */
function RfqSheet({ onCreated, rfq, open: openProp, onOpenChange, companyId: forCompany }: {
  onCreated: (rfq: Rfq) => void; rfq?: Rfq; open?: boolean; onOpenChange?: (open: boolean) => void;
  /** A group open whole: the company the new RFQ goes to (the form runs inside it). */
  companyId?: string;
}) {
  const { selectedCompany } = useCompany();
  const { language } = useI18n();
  const { toast } = useToast();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [openState, setOpenState] = React.useState(false);
  const open = openProp ?? openState;
  const setOpen = (v: boolean) => { if (onOpenChange) onOpenChange(v); else setOpenState(v); };
  const [title, setTitle] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [items, setItems] = React.useState([{ description: '', quantity: '', unit: '' }]);
  const [saving, setSaving] = React.useState(false);
  const itemsLocked = Boolean(rfq?.awardedQuoteId || rfq?.purchaseOrderId);

  React.useEffect(() => {
    if (!rfq || !open) return;
    setTitle(rfq.title);
    setNotes(rfq.notes ?? '');
    setItems(rfq.items.map((i) => ({ description: i.description, quantity: String(i.quantity), unit: i.unit ?? '' })));
  }, [rfq, open]);

  const submit = async () => {
    if (!selectedCompany) return;
    const clean = items
      .filter((i) => i.description.trim() && Number(i.quantity) > 0)
      .map((i) => ({ description: i.description.trim(), quantity: Number(i.quantity), unit: i.unit.trim() || undefined }));
    if (!title.trim() || clean.length === 0) {
      toast({ variant: 'destructive', title: tr('Missing details', 'تفاصيل ناقصة'), description: tr('Add a title and at least one item.', 'أضف عنواناً وصنفاً واحداً على الأقل.') });
      return;
    }
    setSaving(true);
    try {
      const saved = rfq
        ? await updateRfq(rfq.id, { title: title.trim(), notes: notes.trim(), ...(itemsLocked ? {} : { items: clean }) })
        : await createRfq(selectedCompany.id, { title: title.trim(), notes: notes.trim() || undefined, items: clean });
      toast({ title: rfq ? tr('RFQ updated', 'تم تحديث طلب عروض الأسعار') : tr('RFQ created', 'تم إنشاء طلب عروض الأسعار') });
      setOpen(false);
      if (!rfq) { setTitle(''); setNotes(''); setItems([{ description: '', quantity: '', unit: '' }]); }
      onCreated(saved);
    } catch (e: any) { toast({ variant: 'destructive', title: tr('Error', 'خطأ'), description: e?.message }); }
    finally { setSaving(false); }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      {!rfq && openProp === undefined && (
        <SheetTrigger asChild>
          <Button data-tutorial="rfq-create"><Plus className="me-2 h-4 w-4" />{tr('New RFQ', 'طلب عروض جديد')}</Button>
        </SheetTrigger>
      )}
      <SheetContent className="w-full sm:max-w-lg flex flex-col">
        <SheetHeader>
          <SheetTitle>{rfq ? tr(`Edit ${rfq.reference}`, `تعديل ${rfq.reference}`) : tr('New request for quotation', 'طلب عروض أسعار جديد')}</SheetTitle>
          {!rfq && <ForCompanyLine companyId={forCompany} />}
          {itemsLocked && <p className="text-sm text-muted-foreground">{tr('A quote is awarded, so the items are fixed. Title and notes can still change.', 'تمت ترسية عرض، لذا الأصناف ثابتة. يمكن تغيير العنوان والملاحظات.')}</p>}
        </SheetHeader>
        <div className="flex-1 overflow-y-auto py-4 flex flex-col gap-4">
          <div className="grid gap-2">
            <Label>{tr('Title', 'العنوان')}</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr('e.g. Frozen fruit supply', 'مثال: توريد فواكه مجمدة')} />
          </div>
          <div className="flex flex-col gap-2">
            <Label>{tr('Items', 'الأصناف')}</Label>
            {items.map((it, i) => (
              <fieldset key={i} disabled={itemsLocked} className="flex items-center gap-2 disabled:opacity-60">
                <Input className="flex-1" placeholder={tr('Description', 'الوصف')} value={it.description}
                  onChange={(e) => setItems((p) => p.map((x, j) => j === i ? { ...x, description: e.target.value } : x))} />
                <Input className="w-20" type="number" placeholder={tr('Qty', 'الكمية')} value={it.quantity}
                  onChange={(e) => setItems((p) => p.map((x, j) => j === i ? { ...x, quantity: e.target.value } : x))} />
                <Input className="w-20" placeholder={tr('Unit', 'الوحدة')} value={it.unit}
                  onChange={(e) => setItems((p) => p.map((x, j) => j === i ? { ...x, unit: e.target.value } : x))} />
                <Button variant="ghost" size="icon" disabled={items.length === 1}
                  onClick={() => setItems((p) => p.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
              </fieldset>
            ))}
            <Button variant="outline" size="sm" className="self-start" disabled={itemsLocked} onClick={() => setItems((p) => [...p, { description: '', quantity: '', unit: '' }])}>
              <Plus className="me-2 h-3.5 w-3.5" />{tr('Add item', 'إضافة صنف')}
            </Button>
          </div>
          <div className="grid gap-2">
            <Label>{tr('Notes', 'ملاحظات')}</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <SheetFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={submit} disabled={saving}>{rfq ? tr('Save', 'حفظ') : tr('Create', 'إنشاء')}</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/**
 * The awarded quote becomes a draft purchase order. A quote holds only a
 * total, so each line's unit cost is confirmed here, starting from the total
 * spread by quantity.
 */
function OrderFromQuote({ rfq, quote, suppliers, onOrdered, fmt = money }: {
  rfq: Rfq; quote: Rfq['quotes'][number]; suppliers: Supplier[]; onOrdered: (purchaseOrderId: string) => void;
  fmt?: (n: number) => string;
}) {
  const { language } = useI18n();
  const { toast } = useToast();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const totalQty = rfq.items.reduce((sum, item) => sum + item.quantity, 0) || 1;
  const [costs, setCosts] = React.useState(() => rfq.items.map(() => String(Number((quote.totalAmount / totalQty).toFixed(4)))));
  const [supplierId, setSupplierId] = React.useState(quote.supplierId || suppliers.find((s) => s.name === quote.supplierName)?.id || '');
  const [saving, setSaving] = React.useState(false);
  const orderTotal = rfq.items.reduce((sum, item, i) => sum + item.quantity * (Number(costs[i]) || 0), 0);

  if (rfq.purchaseOrderId) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-600/30 bg-emerald-500/5 p-4">
        <p className="text-sm">{tr('This RFQ has become a purchase order.', 'تحوّل طلب عروض الأسعار هذا إلى أمر شراء.')}</p>
        <Button variant="outline" size="sm" asChild><a href="/purchases">{tr('Open purchases', 'فتح المشتريات')}</a></Button>
      </div>
    );
  }

  const submit = async () => {
    setSaving(true);
    try {
      const po = await createPurchaseOrderFromRfq(rfq.id, { supplierId: supplierId || undefined, unitCosts: costs.map((c) => Number(c) || 0) });
      toast({ title: tr(`Purchase order ${po.orderNumber} created as a draft`, `تم إنشاء أمر الشراء ${po.orderNumber} كمسودة`) });
      onOrdered(po.id);
    } catch (e: any) {
      toast({ variant: 'destructive', title: tr('Could not create the purchase order', 'تعذر إنشاء أمر الشراء'), description: e?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-lg border p-4" aria-labelledby="rfq-order">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h4 id="rfq-order" className="text-sm font-semibold">{tr('Order from the awarded quote', 'الطلب من العرض المُرسى')}</h4>
        <p className="text-sm text-muted-foreground"><bdi>{quote.supplierName}</bdi> · {tr('quoted', 'العرض')} <span className="tabular-nums">{fmt(quote.totalAmount)}</span></p>
      </div>
      {!quote.supplierId && (
        <div className="mb-3 max-w-xs space-y-1">
          <Label>{tr('Supplier record', 'سجل المورّد')}</Label>
          <Select value={supplierId} onValueChange={setSupplierId}>
            <SelectTrigger><SelectValue placeholder={tr('Choose the supplier to order from', 'اختر المورّد')} /></SelectTrigger>
            <SelectContent>{suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      )}
      <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{tr('Item', 'الصنف')}</TableHead>
            <TableHead className="text-end">{tr('Qty', 'الكمية')}</TableHead>
            <TableHead className="w-36 text-end">{tr('Unit cost', 'تكلفة الوحدة')}</TableHead>
            <TableHead className="text-end">{tr('Line total', 'الإجمالي')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rfq.items.map((item, i) => (
            <TableRow key={i}>
              <TableCell>{item.description}</TableCell>
              <TableCell className="text-end tabular-nums">{item.quantity}{item.unit ? ` ${item.unit}` : ''}</TableCell>
              <TableCell>
                <Input className="text-end" type="number" min="0" step="0.0001" aria-label={tr(`Unit cost for ${item.description}`, `تكلفة الوحدة لـ ${item.description}`)}
                  value={costs[i]} onChange={(e) => setCosts((prev) => prev.map((c, j) => (j === i ? e.target.value : c)))} />
              </TableCell>
              <TableCell className="text-end tabular-nums">{fmt(item.quantity * (Number(costs[i]) || 0))}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className={cn('text-sm', Math.abs(orderTotal - quote.totalAmount) > 0.01 ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground')}>
          {tr('Order total', 'إجمالي الطلب')} <span className="tabular-nums font-medium">{fmt(orderTotal)}</span>
          {Math.abs(orderTotal - quote.totalAmount) > 0.01 && ` · ${tr('differs from the quote', 'يختلف عن العرض')}`}
        </p>
        <Button onClick={submit} disabled={saving || (!quote.supplierId && !supplierId)}>
          <ShoppingCart className="me-2 h-4 w-4" />{tr('Create purchase order', 'إنشاء أمر شراء')}
        </Button>
      </div>
    </section>
  );
}

function RfqDetail({ rfq: initial, suppliers, onBack, fmt = money }: {
  rfq: Rfq; suppliers: Supplier[]; onBack: () => void; fmt?: (n: number) => string;
}) {
  const { language } = useI18n();
  const { toast } = useToast();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [rfq, setRfq] = React.useState(initial);
  const [supplierId, setSupplierId] = React.useState('');
  const [supplierName, setSupplierName] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [lead, setLead] = React.useState('');
  const [editOpen, setEditOpen] = React.useState(false);


  const addQuote = async () => {
    const nameFromSupplier = suppliers.find((s) => s.id === supplierId)?.name;
    const name = nameFromSupplier || supplierName.trim();
    if (!name || !(Number(amount) > 0)) {
      toast({ variant: 'destructive', title: tr('Missing details', 'تفاصيل ناقصة'), description: tr('Add a supplier and amount.', 'أضف مورّداً ومبلغاً.') });
      return;
    }
    try {
      const updated = await addRfqQuote(rfq.id, {
        supplierId: supplierId || undefined, supplierName: name,
        totalAmount: Number(amount), leadTimeDays: lead ? Number(lead) : undefined,
      });
      setRfq(updated); setSupplierId(''); setSupplierName(''); setAmount(''); setLead('');
    } catch (e: any) { toast({ variant: 'destructive', title: tr('Error', 'خطأ'), description: e?.message }); }
  };

  const award = async (quoteId: string) => {
    try { setRfq(await awardRfqQuote(rfq.id, quoteId)); }
    catch (e: any) { toast({ variant: 'destructive', title: tr('Error', 'خطأ'), description: e?.message }); }
  };

  const removeQuote = async (quoteId: string) => {
    try { setRfq(await deleteRfqQuote(rfq.id, quoteId)); }
    catch (e: any) { toast({ variant: 'destructive', title: tr('Error', 'خطأ'), description: e?.message }); }
  };

  const best = rfq.quotes.length ? Math.min(...rfq.quotes.map((q) => q.totalAmount)) : 0;
  const awardedQuote = rfq.quotes.find((q) => q.id === rfq.awardedQuoteId);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="me-2 h-4 w-4" />{tr('Back', 'رجوع')}</Button>
        <div className="flex-1">
          <h3 className="text-lg font-semibold">{rfq.title}</h3>
          <p className="text-sm text-muted-foreground">{rfq.reference}</p>
          <CompanyLabel companyId={rfq.companyId} />
        </div>
        <Badge variant={rfq.status === 'awarded' ? 'default' : 'secondary'}>{rfq.status}</Badge>
        <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}><Pencil className="me-1.5 h-4 w-4" />{tr('Edit', 'تعديل')}</Button>
        <RfqSheet rfq={rfq} open={editOpen} onOpenChange={setEditOpen} onCreated={(saved) => setRfq(saved)} />
      </div>

      <div className="rounded-lg border p-4">
        <p className="mb-2 text-sm font-semibold text-muted-foreground">{tr('Requested items', 'الأصناف المطلوبة')}</p>
        <div className="flex flex-wrap gap-2">
          {rfq.items.map((it, i) => (
            <Badge key={i} variant="outline">{it.description} · {it.quantity}{it.unit ? ` ${it.unit}` : ''}</Badge>
          ))}
        </div>
      </div>

      {awardedQuote && (
        <OrderFromQuote key={awardedQuote.id} rfq={rfq} quote={awardedQuote} suppliers={suppliers} fmt={fmt} onOrdered={(poId) => setRfq({ ...rfq, purchaseOrderId: poId })} />
      )}

      <div className="rounded-lg border">
        <div className="flex items-center justify-between border-b px-4 py-2.5">
          <p className="text-sm font-semibold">{tr('Quotes', 'العروض')}</p>
        </div>
        <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{tr('Supplier', 'المورّد')}</TableHead>
              <TableHead className="text-end">{tr('Amount', 'المبلغ')}</TableHead>
              <TableHead className="text-end">{tr('Lead time', 'مدة التوريد')}</TableHead>
              <TableHead className="text-end">{tr('Actions', 'إجراءات')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rfq.quotes.length === 0 && (
              <TableRow><TableCell colSpan={4} className="text-center text-sm text-muted-foreground py-6">{tr('No quotes yet.', 'لا توجد عروض بعد.')}</TableCell></TableRow>
            )}
            {rfq.quotes.map((q) => {
              const awarded = rfq.awardedQuoteId === q.id;
              const isBest = q.totalAmount === best;
              return (
                <TableRow key={q.id} className={cn(awarded && 'bg-emerald-500/10')}>
                  <TableCell className="font-medium">
                    <span className="flex items-center gap-2">
                      {q.supplierName}
                      {isBest && !awarded && <Badge variant="outline" className="text-emerald-600 dark:text-emerald-400 border-emerald-600/40">{tr('Lowest', 'الأقل')}</Badge>}
                      {awarded && <Badge className="gap-1"><Trophy className="h-3 w-3" />{tr('Awarded', 'تمت الترسية')}</Badge>}
                    </span>
                  </TableCell>
                  <TableCell className="text-end tabular-nums font-medium">{fmt(q.totalAmount)}</TableCell>
                  <TableCell className="text-end tabular-nums">{q.leadTimeDays ? `${q.leadTimeDays} ${tr('days', 'يوم')}` : '—'}</TableCell>
                  <TableCell className="text-end">
                    {!awarded && <Button variant="ghost" size="sm" onClick={() => award(q.id)}><Award className="me-1 h-4 w-4" />{tr('Award', 'ترسية')}</Button>}
                    <Button variant="ghost" size="icon" onClick={() => removeQuote(q.id)}><Trash2 className="h-4 w-4" /></Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        </div>
        <div className="flex flex-wrap items-end gap-2 border-t p-3">
          {suppliers.length > 0 ? (
            <Select value={supplierId} onValueChange={setSupplierId}>
              <SelectTrigger className="w-48"><SelectValue placeholder={tr('Supplier', 'المورّد')} /></SelectTrigger>
              <SelectContent>
                {suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          ) : (
            <Input className="w-48" placeholder={tr('Supplier name', 'اسم المورّد')} value={supplierName} onChange={(e) => setSupplierName(e.target.value)} />
          )}
          <Input className="w-32" type="number" placeholder={tr('Total amount', 'المبلغ الإجمالي')} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Input className="w-28" type="number" placeholder={tr('Lead (days)', 'مدة (أيام)')} value={lead} onChange={(e) => setLead(e.target.value)} />
          <Button onClick={addQuote}><Plus className="me-2 h-4 w-4" />{tr('Add quote', 'إضافة عرض')}</Button>
        </div>
      </div>
    </div>
  );
}

export function RfqPage() {
  const { language } = useI18n();
  const { toast } = useToast();
  const confirm = useConfirm();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  // One company, or a whole group as one list: each RFQ stays in its own company.
  const { inTree, read, key: scopeKey } = useAcross();
  const skipOff = useModuleSkip();
  const { money: moneyIn } = useRowMoney();
  const fmtFor = (companyId: string) => (inTree ? (n: number) => moneyIn(n, companyId) : money);

  const [rfqs, setRfqs] = React.useState<Array<Rfq & { companyId: string }>>([]);
  const [suppliers, setSuppliers] = React.useState<Array<Supplier & { companyId: string }>>([]);
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [active, setActive] = React.useState<Rfq | null>(null);
  const loadTicket = React.useRef(0);

  const load = React.useCallback(async () => {
    if (!scopeKey) return;
    // Only the newest load lands: an answer for an earlier scope is dropped.
    const ticket = ++loadTicket.current;
    setLoading(true);
    try {
      const skip = skipOff('purchasing');
      const [r, s] = await Promise.all([read(getRfqs, skip), read(getSuppliers, skip)]);
      if (ticket !== loadTicket.current) return;
      setRfqs(inTree ? [...r.rows].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')) : r.rows);
      setSuppliers(s.rows);
      setMissing(r.missing);
    } catch {
      if (ticket !== loadTicket.current) return;
      setRfqs([]); setSuppliers([]); setMissing([]);
    } finally { if (ticket === loadTicket.current) setLoading(false); }
  }, [scopeKey, read, skipOff, inTree]);

  React.useEffect(() => { setActive(null); void load(); }, [load]);

  const open = async (id: string) => {
    try { setActive(await getRfq(id)); }
    catch (e: any) { toast({ variant: 'destructive', title: tr('Error', 'خطأ'), description: e?.message }); }
  };

  const remove = async (id: string) => {
    const ok = await confirm({ title: tr('Delete RFQ?', 'حذف الطلب؟'), confirmText: tr('Delete', 'حذف') });
    if (!ok) return;
    try { await deleteRfq(id); load(); }
    catch (e: any) { toast({ variant: 'destructive', title: tr('Error', 'خطأ'), description: e?.message }); }
  };

  return (
    <SectionPageShell
      title={tr('Requests for Quotation', 'طلبات عروض الأسعار')}
      description={tr('Collect supplier quotes for a purchase and award the best one.',
                      'اجمع عروض أسعار المورّدين لعملية شراء ورسِّ على الأفضل.')}
    >
      {active ? (
        <RfqDetail rfq={active} fmt={fmtFor(active.companyId)}
          suppliers={inTree ? suppliers.filter((x) => x.companyId === active.companyId) : suppliers}
          onBack={() => { setActive(null); load(); }} />
      ) : loading ? (
        <Skeleton className="h-64 w-full rounded-lg" />
      ) : (
        <div className="flex flex-col gap-4">
          <MissingCompanies missing={missing} />
          <div className="flex justify-end">
            <CreateInGroup permission="purchasing.create" label={tr('New RFQ', 'طلب عروض جديد')} outside={<RfqSheet onCreated={() => load()} />}>
              {({ open: sheetOpen, onOpenChange, companyId }) => (
                <RfqSheet open={sheetOpen} onOpenChange={onOpenChange} companyId={companyId} onCreated={() => load()} />
              )}
            </CreateInGroup>
          </div>
          {rfqs.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-16 text-center">
              <FileQuestion className="h-8 w-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{tr('No RFQs yet.', 'لا توجد طلبات عروض بعد.')}</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tr('Reference', 'المرجع')}</TableHead>
                    <TableHead>{tr('Title', 'العنوان')}</TableHead>
                    <TableHead>{tr('Quotes', 'العروض')}</TableHead>
                    <TableHead>{tr('Status', 'الحالة')}</TableHead>
                    <TableHead className="text-end">{tr('Actions', 'إجراءات')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rfqs.map((r) => (
                    <TableRow key={r.id} className="cursor-pointer" onClick={() => open(r.id)}>
                      <TableCell className="font-medium">{r.reference}<CompanyLabel companyId={r.companyId} /></TableCell>
                      <TableCell>{r.title}</TableCell>
                      <TableCell>{r.quotes.length}</TableCell>
                      <TableCell><Badge variant={r.status === 'awarded' ? 'default' : 'secondary'}>{r.status}</Badge></TableCell>
                      <TableCell className="whitespace-nowrap text-end" onClick={(e) => e.stopPropagation()}>
                        <Button variant="ghost" size="sm" onClick={() => open(r.id)}>{tr('Open', 'فتح')}</Button>
                        <Button variant="ghost" size="icon" onClick={() => remove(r.id)}><Trash2 className="h-4 w-4" /></Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}
    </SectionPageShell>
  );
}
