'use client';

import * as React from 'react';
import { useApprovalNeeded } from '@/modules/approvals/hooks/use-approval-needed';
import { WaitingHolds } from '@/modules/approvals/components/waiting-holds';
import { VAT_TREATMENTS, vatTreatmentLabel, type VatTreatment } from '@/lib/vat';
import { format } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import type { MissingCompany } from '@/lib/fan-out';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { CreateTargetSelect, useCreateTarget } from '@/modules/groups/components/company-picker';
import { CurrencyTotals } from '@/modules/groups/components/currency-totals';
import { InCompany } from '@/modules/groups/components/in-company';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useAcross, type AcrossRow } from '@/modules/groups/hooks/use-across';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { useRowMoney } from '@/modules/groups/hooks/use-row-money';
import { inCompanyCurrencies, inputVatRate, newestFirst, ofCompany } from '../lib/finance-rows';
import { useToast } from '@/hooks/use-toast';
import {
  bulkUpdateVendorBillStatus,
  createVendorBillPayment,
  reverseVendorBillPayment,
  updateVendorBillPaymentDate,
  createVendorBill,
  updateVendorBill,
  getLedgerAccounts,
  getPurchaseOrderPayables,
  getVendorBillPayments,
  getVendorBills,
  getVendorBillPayeeDetails,
  getVendorBillDocument,
  setVendorBillTemplate,
  downloadVendorBillPdf,
  updateVendorBillStatus,
  deleteVendorBill,
} from '@/services/financeService';
import { useConfirm } from '@/components/ui/confirm-dialog';
import type {
  LedgerAccount,
  PurchaseOrderPayableSummary,
  VendorBill,
  VendorBillPayment,
  VendorBillStatus,
} from '@/modules/finance/types';
import { getPurchaseOrders, getSuppliers } from '@/services/operationsService';
import type { PurchaseOrder, Supplier } from '@/modules/operations/types';
import { ArrowUpRight, CircleDollarSign, Download, Eye, FilePlus, ListChecks, Pencil, Printer, Send, Undo2, Trash2 } from 'lucide-react';
import { downloadCsv } from '@/modules/finance/lib/csv';
import Link from 'next/link';
import { RecordSupportPanel } from '@/modules/shared/components/record-support-panel';
import { VendorBillPayeeCard } from './vendor-bill-payee';
import { PaymentDate } from './payment-date';
import { SendPaidBillDialog } from './send-paid-bill-dialog';
import { ReviewFlagFilter, ReviewFlagMark, reviewRow } from './review-flag';
import { WideTable } from './wide-table';
import { noteFor } from '../lib/note-language';
import { BASE_FILTERS, DocFilterBar, FilterSelect, useUrlFilters } from './doc-filter-bar';
import { inPeriod, isOpenDoc, isPartlyPaid, matchesDue, periodRange, type DueFilter, type PeriodFilter } from '../lib/doc-filters';
import { getCampaigns, type CrmCampaign } from '@/services/crmService';

const AP_FILTERS = { ...BASE_FILTERS, status: 'all', source: 'all', payout: 'all', review: 'all' };
import { VendorBillDocument } from './vendor-bill-document';
import type { VendorBillDocumentPayload } from '@/services/financeService';
import { SectionToolbar } from '@/modules/operations/components/section-toolbar';
import { useI18n } from '@/context/i18n-context';
import { ApprovalChip } from '@/modules/approvals/components/approval-chip';
import { useApprovalStatuses } from '@/modules/approvals/hooks/use-approval-statuses';
import { usePaper } from '../hooks/use-paper';
import { billValues, fillUntouched, type PaperField } from '../lib/paper-form';
import { PaperNote, PaperPicker, PaperPreview } from './paper-reader';

const vendorPaymentMethods = ['Bank Transfer', 'Cash', 'Card', 'Cheque', 'Other'] as const;

const statusColor: Record<VendorBillStatus, string> = {
  Draft: 'bg-muted text-foreground',
  Approved: 'bg-blue-200 dark:bg-blue-500/25 text-blue-800 dark:text-blue-300',
  Paid: 'bg-green-200 dark:bg-green-500/25 text-green-800 dark:text-green-300',
  Overdue: 'bg-red-200 dark:bg-red-500/25 text-red-800 dark:text-red-300',
};

/**
 * Where the bill came from. A bill raised from a purchase order or a campaign
 * deliverable links back to it; one typed in by hand says so plainly rather
 * than showing an empty dash that reads like missing data.
 */
function BillSourceCell({ bill }: { bill: VendorBill }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const source = bill.source;

  if (!source || source.type === 'manual') {
    return <span className="text-sm text-muted-foreground">{tr('Manual entry', 'إدخال يدوي')}</span>;
  }

  const kind =
    source.type === 'purchase_order'
      ? tr('Purchase order', 'أمر شراء')
      : tr('Campaign deliverable', 'مخرج حملة');

  return (
    <div className="space-y-0.5">
      {source.route ? (
        <Link href={source.route} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
          {source.label}
          <ArrowUpRight className="h-3 w-3" />
        </Link>
      ) : (
        <span className="font-medium">{source.label}</span>
      )}
      <p className="text-xs text-muted-foreground">
        {kind}
        {source.context ? ` \u00b7 ${source.context}` : ''}
      </p>
    </div>
  );
}

/**
 * A company's bills; with a whole group open, every company's in one list. Each
 * row is gated, priced and acted on by its own company; the form works in one.
 */
export function VendorBillTable() {
  const { selectedCompany, companies } = useCompany();
  const { companyName } = useCompanyScope();
  const { key: scopeKey, ids: scopeIds, inTree, only, read } = useAcross();
  const { accessOf } = useCompanyAccess();
  const { currencyOf, amount, money, baseCurrency } = useRowMoney();
  const skipOff = useModuleSkip();
  const create = useCreateTarget('vendor-bills.create');
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const ticket = React.useRef(0);
  const companyOf = (id: string) => companies.find((c) => c.id === id) ?? null;
  const { toast } = useToast();
  const confirm = useConfirm();
  const { t, language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const canManage = (companyId: string) => accessOf(companyId).can('vendor-bills.edit');
  const canSend = (companyId: string) => accessOf(companyId).can('vendor-bills.pay');
  /** The bill being sent to the person it paid, and how much the message says was paid. */
  const [sending, setSending] = React.useState<{ bill: VendorBill; paid: number } | null>(null);
  const canCreate = inTree ? Boolean(create.target) : canManage(only);

  const openPreview = async (bill: VendorBill) => {
    setPreviewLoading(true);
    try {
      setPreview(await getVendorBillDocument(bill.id));
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: tr('Could not open the bill', 'تعذّر فتح الفاتورة'),
        description: error?.message,
      });
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownloadBillPdf = async (bill: VendorBill) => {
    setDownloading(true);
    try {
      await downloadVendorBillPdf(bill.id, bill.billNumber, language);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: tr('Download failed', 'فشل التنزيل'),
        description: error?.message,
      });
    } finally {
      setDownloading(false);
    }
  };

  const vendorStatusLabel = (status: VendorBillStatus) => t(`vendorBills.status${status}`);
  const vendorMethodLabel = (method: string) => {
    switch (method) {
      case 'Bank Transfer': return t('vendorBills.payMethodBankTransfer');
      case 'Cash': return t('vendorBills.payMethodCash');
      case 'Card': return t('vendorBills.payMethodCard');
      case 'Cheque': return t('vendorBills.payMethodCheque');
      case 'Other': return t('vendorBills.payMethodOther');
      default: return method;
    }
  };

  const [bills, setBills] = React.useState<VendorBill[]>([]);
  const approvalStatus = useApprovalStatuses('vendor_bill', bills);
  const [accounts, setAccounts] = React.useState<AcrossRow<LedgerAccount>[]>([]);
  const [suppliers, setSuppliers] = React.useState<AcrossRow<Supplier>[]>([]);
  const [purchaseOrders, setPurchaseOrders] = React.useState<AcrossRow<PurchaseOrder>[]>([]);
  const [purchasePayables, setPurchasePayables] = React.useState<AcrossRow<PurchaseOrderPayableSummary>[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState('');
  const filters = useUrlFilters('ap_', AP_FILTERS);
  const fv = filters.values;
  const statusFilter = fv.status as 'all' | VendorBillStatus;
  const setStatusFilter = (value: 'all' | VendorBillStatus) => filters.set('status', value);
  /** Per bill: its payee has payment details saved or not (absent: no payee found). */
  const [payeeDetails, setPayeeDetails] = React.useState<{ hidden: boolean; bills: Record<string, 'saved' | 'none'> }>({ hidden: true, bills: {} });
  const [campaigns, setCampaigns] = React.useState<CrmCampaign[]>([]);
  const [openCreate, setOpenCreate] = React.useState(false);
  /** The draft bill being edited in the create dialog; null when creating. */
  const [editingBill, setEditingBill] = React.useState<VendorBill | null>(null);
  // The form's company: the draft's own, or the one a new bill was opened in.
  const [newIn, setNewIn] = React.useState('');
  const formCompanyId = editingBill?.companyId ?? (newIn || create.target);
  const [openPayment, setOpenPayment] = React.useState(false);
  const [preview, setPreview] = React.useState<VendorBillDocumentPayload | null>(null);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [downloading, setDownloading] = React.useState(false);
  const [selectedBill, setSelectedBill] = React.useState<VendorBill | null>(null);
  const [billPayments, setBillPayments] = React.useState<VendorBillPayment[]>([]);
  const [paymentLoading, setPaymentLoading] = React.useState(false);
  const [paymentMode, setPaymentMode] = React.useState<'full' | 'partial'>('full');
  const [reversingPaymentId, setReversingPaymentId] = React.useState<string | null>(null);
  const [form, setForm] = React.useState({
    vendorName: '',
    supplierId: '',
    purchaseOrderId: '',
    referenceInvoiceNumber: '',
    issueDate: format(new Date(), 'yyyy-MM-dd'),
    dueDate: format(new Date(Date.now() + 1000 * 60 * 60 * 24 * 30), 'yyyy-MM-dd'),
    amount: '',
    // A company with a VAT Number reclaims input VAT; one without cannot.
    taxRate: inputVatRate(selectedCompany),
    vatTreatment: 'standard' as VatTreatment,
    status: 'Draft' as VendorBillStatus,
    expenseAccountId: '',
    notes: '',
  });
  /** Payments on the open bill that wait for approval: they count against what is left. */
  const [heldOnBill, setHeldOnBill] = React.useState(0);
  const paymentsNeedApproval = useApprovalNeeded(selectedBill?.companyId, 'vendor_payment');
  const [paymentForm, setPaymentForm] = React.useState({
    amount: '',
    method: '',
    note: '',
    paidAt: format(new Date(), 'yyyy-MM-dd'),
  });

  const load = React.useCallback(async () => {
    if (!scopeKey) {
      setBills([]);
      setAccounts([]);
      setSuppliers([]);
      setPurchaseOrders([]);
      setPurchasePayables([]);
      setLoading(false);
      return;
    }
    const mine = ++ticket.current;
    setLoading(true);
    try {
      const off = inTree ? skipOff('vendor-bills') : undefined;
      const purchasing = skipOff('purchasing');
      const [billData, accountData, supplierData, purchaseOrderData, purchasePayableData] = await Promise.all([
        read(getVendorBills, off),
        read((id) => getLedgerAccounts(id), off),
        read((id) => getSuppliers(id), off),
        read((id) => getPurchaseOrders(id), purchasing),
        read((id) => getPurchaseOrderPayables(id), purchasing),
      ]);
      if (mine !== ticket.current) return;
      setBills(inTree ? newestFirst(billData.rows, (b) => b.issueDate) : billData.rows);
      setMissing(billData.missing);
      setAccounts(accountData.rows);
      setSuppliers(supplierData.rows);
      setPurchaseOrders(purchaseOrderData.rows);
      setPurchasePayables(purchasePayableData.rows);
    } catch (error: any) {
      if (mine !== ticket.current) return;
      setBills([]);
      setAccounts([]);
      setSuppliers([]);
      setPurchaseOrders([]);
      setPurchasePayables([]);
      toast({
        variant: 'destructive',
        title: t('vendorBills.toastUnavailableTitle'),
        description: error?.message || t('vendorBills.toastUnavailableDesc'),
      });
    } finally {
      if (mine === ticket.current) setLoading(false);
    }
  }, [scopeKey, inTree, read, skipOff, toast]);

  React.useEffect(() => {
    load();
  }, [load]);

  // Filter data, following the list. A company that can't be read adds nothing;
  // payment details are hidden only when no company in view shows them.
  React.useEffect(() => {
    let live = true;
    Promise.allSettled(scopeIds.map((id) => getVendorBillPayeeDetails(id))).then((results) => {
      if (!live) return;
      const ok = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
      setPayeeDetails({
        hidden: ok.every((r) => r.hidden),
        bills: Object.assign({}, ...ok.map((r) => r.bills)),
      });
    });
    return () => { live = false; };
  }, [scopeIds, bills]);
  React.useEffect(() => {
    let live = true;
    read((id) => getCampaigns(id, true), skipOff('campaigns'))
      .then((data) => { if (live) setCampaigns(data.rows); })
      .catch(() => { if (live) setCampaigns([]); });
    return () => { live = false; };
  }, [read, skipOff]);

  const accountNameMap = React.useMemo(() => {
    const map = new Map<string, string>();
    accounts.forEach((account) => map.set(account.id, `${account.code} - ${account.name}`));
    return map;
  }, [accounts]);

  const supplierMap = React.useMemo(() => {
    const map = new Map<string, Supplier>();
    suppliers.forEach((supplier) => map.set(supplier.id, supplier));
    return map;
  }, [suppliers]);

  const purchaseOrderMap = React.useMemo(() => {
    const map = new Map<string, PurchaseOrder>();
    purchaseOrders.forEach((order) => map.set(order.id, order));
    return map;
  }, [purchaseOrders]);

  const purchasePayablesMap = React.useMemo(() => {
    const map = new Map<string, PurchaseOrderPayableSummary>();
    purchasePayables.forEach((summary) => map.set(summary.purchaseOrderId, summary));
    return map;
  }, [purchasePayables]);

  const filteredBills = React.useMemo(() => {
    const query = search.trim().toLowerCase();
    const range = periodRange(fv.period as PeriodFilter, fv.from, fv.to);

    return bills.filter((bill) => {
      if (statusFilter !== 'all' && bill.status !== statusFilter) {
        return false;
      }
      const open = isOpenDoc(bill.status, bill.outstandingAmount);
      if (!matchesDue(fv.due as DueFilter, bill.dueDate, open)) return false;
      if (!inPeriod(range, bill.issueDate)) return false;
      if (fv.party && (bill.vendorName ?? '').trim().toLowerCase() !== fv.party) return false;
      if (fv.campaign && bill.campaignId !== fv.campaign) return false;
      if (fv.partial === '1' && !isPartlyPaid(bill.paidAmount, bill.outstandingAmount)) return false;
      if (fv.source !== 'all' && (bill.source?.type ?? 'manual') !== fv.source) return false;
      if (fv.review !== 'all' && bill.reviewFlag !== fv.review) return false;
      if (fv.payout === 'saved' && payeeDetails.bills[bill.id] !== 'saved') return false;
      if (fv.payout === 'none' && payeeDetails.bills[bill.id] === 'saved') return false;

      if (!query) {
        return true;
      }

      const purchaseOrderNumber = purchaseOrderMap.get(bill.purchaseOrderId || '')?.orderNumber || '';
      return [
        bill.billNumber,
        bill.vendorName,
        bill.status,
        purchaseOrderNumber,
        inTree ? companyName(bill.companyId) : '',
      ].some((value) => value.toLowerCase().includes(query));
    });
  }, [bills, purchaseOrderMap, search, statusFilter, fv, payeeDetails, inTree, companyName]);

  // Choices for the filters: only what the list has.
  const partyOptions = React.useMemo(() => {
    const seen = new Map<string, string>();
    for (const bill of bills) {
      const name = (bill.vendorName ?? '').trim();
      if (name) seen.set(name.toLowerCase(), name);
    }
    return [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [bills]);
  const campaignOptions = React.useMemo(() => {
    const used = new Set(bills.map((b) => b.campaignId).filter(Boolean));
    return campaigns.filter((c) => used.has(c.id)).map((c) => ({ value: c.id, label: c.name })).sort((a, b) => a.label.localeCompare(b.label));
  }, [bills, campaigns]);

  // A draft is not owed yet.
  const outstanding = React.useMemo(
    () => inCompanyCurrencies(filteredBills.filter((bill) => bill.status !== 'Draft'), currencyOf, (bill) => bill.outstandingAmount || 0, baseCurrency),
    [filteredBills, currencyOf, baseCurrency],
  );

  // ?bill=<id> (from a campaign's Bill badge): show that bill and open it,
  // once — then drop the parameter so closing it does not reopen it.
  const handledBillLink = React.useRef(false);
  React.useEffect(() => {
    if (handledBillLink.current || loading || typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const id = url.searchParams.get('bill');
    if (!id) return;
    handledBillLink.current = true;
    url.searchParams.delete('bill');
    window.history.replaceState(window.history.state, '', url.toString());
    const bill = bills.find((b) => b.id === id);
    if (!bill) {
      // Of a company the filter leaves out, or of one not listed: open it by itself.
      void openPreview({ id } as VendorBill);
      return;
    }
    filters.reset();
    setSearch(bill.billNumber);
    void openPreview(bill);
  }, [bills, loading]);

  const supplierPurchaseOrders = React.useMemo(() => {
    const own = ofCompany(purchaseOrders, formCompanyId);
    if (!form.supplierId) return own;
    return own.filter(
      (order) =>
        (!order.supplierId || order.supplierId === form.supplierId)
        && (purchasePayablesMap.get(order.id)?.remainingToBill || order.totalAmount) > 0,
    );
  }, [form.supplierId, formCompanyId, purchaseOrders, purchasePayablesMap]);

  const emptyForm = (companyId: string): typeof form => ({
      vendorName: '',
      supplierId: '',
      purchaseOrderId: '',
      referenceInvoiceNumber: '',
      issueDate: format(new Date(), 'yyyy-MM-dd'),
      dueDate: format(new Date(Date.now() + 1000 * 60 * 60 * 24 * 30), 'yyyy-MM-dd'),
      amount: '',
      taxRate: inputVatRate(companyOf(companyId)),
      vatTreatment: 'standard',
      status: 'Draft',
      expenseAccountId: '',
      notes: '',
    });
  const resetForm = (companyId = formCompanyId) => setForm(emptyForm(companyId));

  /** What the paper wrote into the form, to tell it from what the person typed. */
  const [filled, setFilled] = React.useState<Partial<typeof form>>({});
  const paper = usePaper('vendor_bill', formCompanyId, (read) => {
    const own = new Map(ofCompany(suppliers, formCompanyId).map((s) => [s.id, s]));
    const next = fillUntouched(form, emptyForm(formCompanyId), filled, billValues(read, own, Boolean(companyOf(formCompanyId)?.taxNumber)));
    setForm(next.form);
    setFilled(next.filled);
  });
  const dropPaper = () => { paper.clear(); setFilled({}); };
  const note = (field: PaperField, key: keyof typeof form) =>
    !editingBill && <PaperNote state={paper} field={field} filled={key in filled} edited={key in filled && form[key] !== filled[key]}
      blank={key === 'dueDate' && filled.dueDate === '' ? tr("Not on the paper. Left empty, it follows the supplier's payment terms, or the bill's date if there are none.", 'غير مذكور في الورقة. إذا تركته فارغًا يُحسب من مدة السداد المتفق عليها مع المورد، أو يكون تاريخ الفاتورة نفسه إن لم تكن هناك مدة.') : undefined} />;

  const handleCreate = async () => {
    if (!formCompanyId) return;
    const vendorName = form.vendorName || supplierMap.get(form.supplierId)?.name || purchaseOrderMap.get(form.purchaseOrderId)?.supplierName || '';
    const amount = form.amount ? Number(form.amount) : purchaseOrderMap.get(form.purchaseOrderId)?.totalAmount;
    if (!vendorName || !form.issueDate) {
      toast({
        variant: 'destructive',
        title: t('vendorBills.toastMissingFieldsTitle'),
        description: t('vendorBills.toastMissingFieldsDesc'),
      });
      return;
    }
    if (!amount || amount <= 0) {
      toast({
        variant: 'destructive',
        title: t('vendorBills.toastInvalidAmountTitle'),
        description: t('vendorBills.toastInvalidAmountDesc'),
      });
      return;
    }
    if (editingBill) {
      try {
        await updateVendorBill(editingBill.id, {
          vendorName,
          supplierId: form.supplierId,
          referenceInvoiceNumber: form.referenceInvoiceNumber,
          issueDate: new Date(form.issueDate),
          dueDate: form.dueDate ? new Date(form.dueDate) : undefined,
          amount,
          taxRate: form.vatTreatment === 'standard' ? Number(form.taxRate) || 0 : 0,
          vatTreatment: form.vatTreatment,
          notes: form.notes,
          expenseAccountId: form.expenseAccountId || undefined,
        });
        setOpenCreate(false);
        setEditingBill(null);
        resetForm(newIn || create.target);
        await load();
        toast({ title: tr('Draft bill updated', 'تم تحديث مسودة الفاتورة') });
      } catch (error: any) {
        toast({ variant: 'destructive', title: tr('Could not update the bill', 'تعذر تحديث الفاتورة'), description: error?.message });
      }
      return;
    }
    try {
      const created = await createVendorBill(formCompanyId, {
        vendorName,
        supplierId: form.supplierId || undefined,
        purchaseOrderId: form.purchaseOrderId || undefined,
        referenceInvoiceNumber: form.referenceInvoiceNumber || undefined,
        issueDate: new Date(form.issueDate),
        dueDate: form.dueDate ? new Date(form.dueDate) : undefined,
        amount,
        taxRate: form.vatTreatment === 'standard' ? Number(form.taxRate) || 0 : 0,
        vatTreatment: form.vatTreatment,
        status: form.status,
        notes: form.notes || undefined,
        expenseAccountId: form.expenseAccountId || undefined,
      });
      await paper.attachTo(formCompanyId, created.id);
      setOpenCreate(false);
      resetForm();
      dropPaper();
      await load();
      toast({ title: t('vendorBills.toastCreated') });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: t('vendorBills.toastCreateFailedTitle'),
        description: error?.message || t('vendorBills.toastCreateFailedDesc'),
      });
    }
  };

  /** Uploading the paper takes a moment: a second click must not record the bill twice. */
  const [saving, setSaving] = React.useState(false);
  const submitBill = async () => {
    if (saving) return;
    setSaving(true);
    try { await handleCreate(); } finally { setSaving(false); }
  };

  const openPaymentDialog = async (bill: VendorBill) => {
    setSelectedBill(bill);
    setOpenPayment(true);
    setPaymentMode('full');
    setReversingPaymentId(null);
    setHeldOnBill(0);
    setPaymentForm({
      amount: String(bill.outstandingAmount || 0),
      method: 'Bank Transfer',
      note: '',
      paidAt: format(new Date(), 'yyyy-MM-dd'),
    });
    setPaymentLoading(true);
    try {
      const payments = await getVendorBillPayments(bill.id);
      setBillPayments(payments);
    } catch (error: any) {
      setBillPayments([]);
      toast({
        variant: 'destructive',
        title: t('vendorBills.toastPaymentsUnavailableTitle'),
        description: error?.message || t('vendorBills.toastPaymentsUnavailableDesc'),
      });
    } finally {
      setPaymentLoading(false);
    }
  };

  const handleCreatePayment = async () => {
    if (!selectedBill) return;
    const paymentAmount = Number(paymentForm.amount || 0);
    const outstandingAmount = Math.max(0, (selectedBill.outstandingAmount || 0) - heldOnBill);
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      toast({
        variant: 'destructive',
        title: t('vendorBills.toastInvalidPaymentTitle'),
        description: t('vendorBills.toastInvalidPaymentDesc'),
      });
      return;
    }
    if (paymentAmount > outstandingAmount + 0.0001) {
      toast({
        variant: 'destructive',
        title: t('vendorBills.toastInvalidPaymentTitle'),
        description: t('vendorBills.toastPaymentExceedsOutstanding')
          .replace('{amount}', money(outstandingAmount, selectedBill.companyId)),
      });
      return;
    }
    const remainingAmount = Math.max(0, outstandingAmount - paymentAmount);
    if (!(await confirm(paymentsNeedApproval ? {
      title: tr('Send this payment for approval?', 'إرسال هذه الدفعة للموافقة؟'),
      description: tr(
        `${money(paymentAmount, selectedBill.companyId)} against bill ${selectedBill.billNumber} (${vendorMethodLabel(paymentForm.method)}, ${paymentForm.paidAt}) goes for approval. Nothing is paid or posted until it is approved.`,
        `تُرسل ${money(paymentAmount, selectedBill.companyId)} على الفاتورة ${selectedBill.billNumber} (${vendorMethodLabel(paymentForm.method)}، ${paymentForm.paidAt}) للموافقة. لا يُدفع ولا يُرحّل شيء قبل الاعتماد.`,
      ),
      confirmText: tr('Send for approval', 'إرسال للموافقة'),
      cancelText: t('common.cancel'),
    } : {
      title: t('vendorBills.confirmPaymentTitle'),
      description: t('vendorBills.confirmPaymentDesc')
        .replace('{amount}', money(paymentAmount, selectedBill.companyId))
        .replace('{number}', selectedBill.billNumber)
        .replace('{type}', remainingAmount > 0 ? t('vendorBills.partialPayment') : t('vendorBills.fullPayment'))
        .replace('{method}', vendorMethodLabel(paymentForm.method))
        .replace('{date}', paymentForm.paidAt)
        .replace('{remaining}', money(remainingAmount, selectedBill.companyId)),
      confirmText: t('vendorBills.confirmRecordPayment'),
      cancelText: t('common.cancel'),
    }))) return;
    try {
      const answer = await createVendorBillPayment(selectedBill.id, {
        amount: paymentAmount,
        method: paymentForm.method || undefined,
        note: paymentForm.note || undefined,
        paidAt: new Date(paymentForm.paidAt),
      });
      setOpenPayment(false);
      setSelectedBill(null);
      setBillPayments([]);
      await load();
      toast(answer.held
        ? { title: tr('Payment sent for approval', 'أُرسلت الدفعة للموافقة'), description: tr('Nothing is paid until it is approved. Follow it in Approvals → My requests.', 'لا يُدفع شيء قبل الاعتماد. تابعها في الموافقات ← طلباتي.') }
        : { title: t('vendorBills.toastPaymentRecorded') });
      if (!answer.held) setSending({ bill: answer.bill, paid: paymentAmount });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: t('vendorBills.toastPaymentFailedTitle'),
        description: error?.message || t('vendorBills.toastPaymentFailedDesc'),
      });
    }
  };

  const bulkUpdate = async (targetStatus: VendorBillStatus, currentStatus: VendorBillStatus) => {
    if (!only) return;
    try {
      const result = await bulkUpdateVendorBillStatus(only, targetStatus, {
        currentStatus,
      });
      await load();
      toast({
        title: t('vendorBills.toastBulkCompleteTitle'),
        description: t('vendorBills.toastBulkCompleteDesc')
          .replace('{count}', String(result.updatedCount))
          .replace('{status}', targetStatus),
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: t('vendorBills.toastBulkFailedTitle'),
        description: error?.message || t('vendorBills.toastBulkFailedDesc'),
      });
    }
  };

  if (loading) {
    return (
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('vendorBills.colBillNumber')}</TableHead>
              <TableHead>{t('vendorBills.colVendor')}</TableHead>
              <TableHead>{t('vendorBills.colDueDate')}</TableHead>
              <TableHead>{t('vendorBills.colAmount')}</TableHead>
              <TableHead>{t('vendorBills.colStatus')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 4 }).map((_, index) => (
              <TableRow key={index}>
                <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                <TableCell><Skeleton className="h-5 w-28" /></TableCell>
                <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                <TableCell><Skeleton className="h-5 w-24" /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  }

  if (!selectedCompany) {
    return (
      <div className="rounded-lg border">
        <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
          {t('vendorBills.selectCompany')}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <MissingCompanies missing={missing} />
      <SectionToolbar
        search={(
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('vendorBills.searchPlaceholder')}
            className="max-w-md"
          />
        )}
        filters={(
          <Select
            value={statusFilter}
            onValueChange={(value) => setStatusFilter(value as 'all' | VendorBillStatus)}
          >
            <SelectTrigger className="w-[180px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('vendorBills.allStatuses')}</SelectItem>
              <SelectItem value="Draft">{t('vendorBills.statusDraft')}</SelectItem>
              <SelectItem value="Approved">{t('vendorBills.statusApproved')}</SelectItem>
              <SelectItem value="Paid">{t('vendorBills.statusPaid')}</SelectItem>
              <SelectItem value="Overdue">{t('vendorBills.statusOverdue')}</SelectItem>
            </SelectContent>
          </Select>
        )}
        summary={inTree
          ? <span className="inline-flex flex-wrap items-baseline gap-x-2">{tr(`Bills: ${filteredBills.length}. Still to pay:`, `الفواتير: ${filteredBills.length}. المتبقي للدفع:`)} <CurrencyTotals totals={outstanding} /></span>
          : t('vendorBills.summary')
            .replace('{count}', String(filteredBills.length))
            .replace('{amount}', money(outstanding[0]?.value ?? 0, selectedCompany.id))}
        actions={(
          <>
          {/* On a company as a whole: never on several at once. */}
          {only && canManage(only) && (
          <Button variant="outline" size="sm" onClick={() => bulkUpdate('Approved', 'Draft')}>
            <ListChecks className="me-2 h-4 w-4" />
            {t('vendorBills.approveAllDraft')}
          </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              downloadCsv(
                `vendor-bills-${format(new Date(), 'yyyy-MM-dd')}.csv`,
                [
                  ...(inTree ? ['company', 'currency'] : []),
                  'invoiceNumber',
                  'referenceInvoiceNumber',
                  'vendorName',
                  'issueDate',
                  'dueDate',
                  'amount',
                  'status',
                  'expenseAccount',
                ],
                filteredBills.map((bill) => [
                  ...(inTree ? [companyName(bill.companyId), currencyOf(bill.companyId) ?? ''] : []),
                  bill.billNumber,
                  bill.referenceInvoiceNumber || '',
                  bill.vendorName,
                  bill.issueDate.toISOString(),
                  bill.dueDate.toISOString(),
                  bill.amount,
                  bill.status,
                  accountNameMap.get(bill.expenseAccountId || '') || '',
                ]),
              )
            }
          >
            <Download className="me-2 h-4 w-4" />
            {t('vendorBills.exportCsv')}
          </Button>
          {canCreate && <CreateTargetSelect {...create} />}
          {(canCreate || editingBill) && (
          <Dialog open={openCreate} onOpenChange={(open) => { setOpenCreate(open); if (!open && paper.file) { dropPaper(); resetForm(newIn || create.target); } if (open && !editingBill && newIn !== create.target) { setNewIn(create.target); resetForm(create.target); } if (!open && editingBill) { setEditingBill(null); resetForm(newIn || create.target); } }}>
            <DialogTrigger asChild>
              <Button disabled={!canCreate}>
                <FilePlus className="me-2 h-4 w-4" />
                {t('vendorBills.newBill')}
              </Button>
            </DialogTrigger>
            <DialogContent className={paper.file ? 'sm:max-w-5xl' : 'sm:max-w-2xl'}>
              <DialogHeader>
                <DialogTitle>{editingBill ? tr(`Edit draft ${editingBill.billNumber}`, `تعديل المسودة ${editingBill.billNumber}`) : t('vendorBills.createTitle')}</DialogTitle>
                <DialogDescription>
                  {editingBill
                    ? tr('Drafts have no ledger entries yet, so they can change freely. Approve it when it is right.', 'المسودات بلا قيود بعد، لذا يمكن تعديلها بحرية. اعتمدها حين تكون صحيحة.')
                    : t('vendorBills.createDescription')}
                </DialogDescription>
                {inTree && <p className="text-sm font-medium"><bdi>{companyName(formCompanyId)}</bdi></p>}
              </DialogHeader>
              {!editingBill && <PaperPicker state={paper} />}
              <div className={paper.file && !editingBill ? 'grid items-start gap-4 lg:grid-cols-[3fr_2fr]' : undefined}>
              {!editingBill && <PaperPreview state={paper} className="lg:sticky lg:top-0 lg:order-last" />}
              <div className="grid gap-3 py-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>{t('vendorBills.supplierLabel')}</Label>
                  <Select
                    value={form.supplierId || 'manual'}
                    onValueChange={(value) => {
                      const nextSupplierId = value === 'manual' ? '' : value;
                      const supplier = nextSupplierId ? supplierMap.get(nextSupplierId) : undefined;
                      setForm((prev) => ({
                        ...prev,
                        supplierId: nextSupplierId,
                        vendorName: supplier?.name || prev.vendorName,
                        purchaseOrderId:
                          prev.purchaseOrderId &&
                          purchaseOrderMap.get(prev.purchaseOrderId)?.supplierId !== nextSupplierId
                            ? ''
                            : prev.purchaseOrderId,
                      }));
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t('vendorBills.supplierPlaceholder')} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="manual">{t('vendorBills.manualEntry')}</SelectItem>
                      {ofCompany(suppliers, formCompanyId).map((supplier) => (
                        <SelectItem key={supplier.id} value={supplier.id}>
                          {supplier.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {!editingBill && !form.supplierId && Boolean(paper.paper?.supplierChoices.length) && (
                    <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                      {tr('Is it one of these?', 'هل هو أحد هؤلاء؟')}
                      {paper.paper!.supplierChoices.map((s) => (
                        <Button key={s.id} type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => setForm((prev) => ({ ...prev, supplierId: s.id, vendorName: s.name }))}><bdi>{s.name}</bdi></Button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="space-y-1">
                  <Label>{t('vendorBills.purchaseOrderLabel')}</Label>
                  <Select
                    disabled={Boolean(editingBill)}
                    value={form.purchaseOrderId || 'none'}
                    onValueChange={(value) => {
                      const nextOrderId = value === 'none' ? '' : value;
                      const order = nextOrderId ? purchaseOrderMap.get(nextOrderId) : undefined;
                      setForm((prev) => ({
                        ...prev,
                        purchaseOrderId: nextOrderId,
                        supplierId: order?.supplierId || prev.supplierId,
                        vendorName: order?.supplierName || prev.vendorName,
                        amount: order ? String(order.totalAmount) : prev.amount,
                      }));
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t('vendorBills.purchaseOrderPlaceholder')} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t('vendorBills.noLinkedPo')}</SelectItem>
                      {supplierPurchaseOrders.map((order) => (
                        <SelectItem key={order.id} value={order.id}>
                          {order.orderNumber} - {order.supplierName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {form.purchaseOrderId && (
                    <p className="text-xs text-muted-foreground">
                      {t('vendorBills.remainingToBill').replace('{amount}', money(
                        purchasePayablesMap.get(form.purchaseOrderId)?.remainingToBill
                        || purchaseOrderMap.get(form.purchaseOrderId)?.totalAmount
                        || 0,
                        formCompanyId,
                      ))}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label>{t('vendorBills.vendorNameLabel')}</Label>
                  <Input
                    value={form.vendorName}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, vendorName: event.target.value }))
                    }
                    placeholder={t('vendorBills.vendorNamePlaceholder')}
                  />
                  {note('supplier', 'vendorName')}
                </div>
                <div className="space-y-1">
                  <Label>{t('vendorBills.billNumberLabel')}</Label>
                  <div className="flex h-10 items-center rounded-md border bg-muted/30 px-3 text-sm text-muted-foreground">
                    {t('vendorBills.autoGenerated')}
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>{t('vendorBills.referenceLabel')}</Label>
                  <Input
                    value={form.referenceInvoiceNumber}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, referenceInvoiceNumber: event.target.value }))
                    }
                    placeholder={t('vendorBills.referencePlaceholder')}
                  />
                  {note('reference', 'referenceInvoiceNumber')}
                </div>
                <div className="space-y-1">
                  <Label>{t('vendorBills.issueDateLabel')}</Label>
                  <Input
                    type="date"
                    value={form.issueDate}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, issueDate: event.target.value }))
                    }
                  />
                  {note('issueDate', 'issueDate')}
                </div>
                <div className="space-y-1">
                  <Label>{t('vendorBills.dueDateLabel')}</Label>
                  <Input
                    type="date"
                    value={form.dueDate}
                    onChange={(event) => setForm((prev) => ({ ...prev, dueDate: event.target.value }))}
                  />
                  {note('dueDate', 'dueDate')}
                </div>
                <div className="space-y-1">
                  <Label>{t('vendorBills.amountLabel')}</Label>
                  <Input
                    type="number"
                    value={form.amount}
                    onChange={(event) => setForm((prev) => ({ ...prev, amount: event.target.value }))}
                    placeholder="0.00"
                  />
                  {note('amount', 'amount')}
                </div>
                <div className="space-y-1">
                  <Label>{tr('VAT', 'الضريبة')}</Label>
                  <div className="flex gap-2">
                    <Select value={form.vatTreatment} onValueChange={(v) => setForm((prev) => ({ ...prev, vatTreatment: v as VatTreatment }))}>
                      <SelectTrigger className="flex-1" aria-label={tr('VAT treatment', 'المعاملة الضريبية')}><SelectValue /></SelectTrigger>
                      <SelectContent>{VAT_TREATMENTS.map((v) => <SelectItem key={v} value={v}>{vatTreatmentLabel(v, tr)}</SelectItem>)}</SelectContent>
                    </Select>
                    {form.vatTreatment === 'standard' && (
                      <Input className="w-20" type="number" min={0} max={100} step="any" aria-label={tr('VAT %', 'نسبة الضريبة')} value={form.taxRate} onChange={(e) => setForm((prev) => ({ ...prev, taxRate: e.target.value }))} />
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{tr('The amount includes this VAT; it is reclaimed as input VAT.', 'المبلغ شامل لهذه الضريبة، وتُسترد كضريبة مدخلات.')}</p>
                  {note('vat', 'taxRate')}
                </div>
                <div className="space-y-1">
                  <Label>{t('vendorBills.statusLabel')}</Label>
                  <Select
                    disabled={Boolean(editingBill)}
                    value={form.status}
                    onValueChange={(value) =>
                      setForm((prev) => ({ ...prev, status: value as VendorBillStatus }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Draft">{t('vendorBills.statusDraft')}</SelectItem>
                      <SelectItem value="Approved">{t('vendorBills.statusApproved')}</SelectItem>
                      <SelectItem value="Overdue">{t('vendorBills.statusOverdue')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>{t('vendorBills.expenseAccountLabel')}</Label>
                  <Select
                    value={form.expenseAccountId || 'default'}
                    onValueChange={(value) =>
                      setForm((prev) => ({
                        ...prev,
                        expenseAccountId: value === 'default' ? '' : value,
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="default">{t('vendorBills.defaultExpenseAccount')}</SelectItem>
                      {ofCompany(accounts, formCompanyId)
                        .filter((account) => account.type === 'Expense')
                        .map((account) => (
                          <SelectItem key={account.id} value={account.id}>
                            {account.code} - {account.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>{t('vendorBills.notesLabel')}</Label>
                  <Textarea
                    value={form.notes}
                    onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))}
                    placeholder={t('vendorBills.notesPlaceholder')}
                  />
                </div>
              </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => { setOpenCreate(false); if (paper.file) { dropPaper(); resetForm(newIn || create.target); } if (editingBill) { setEditingBill(null); resetForm(newIn || create.target); } }}>
                  {t('vendorBills.cancel')}
                </Button>
            <Button onClick={submitBill} disabled={paper.busy || saving}>{editingBill ? tr('Save changes', 'حفظ التغييرات') : t('vendorBills.createBill')}</Button>
            </DialogFooter>
          </DialogContent>
          </Dialog>
          )}
          </>
        )}
      />
      <div className="flex flex-wrap items-center gap-2">
      <DocFilterBar
        filters={filters}
        partyLabel={tr('Vendor / influencer', 'المورد / المؤثر')}
        partyOptions={partyOptions}
        campaignOptions={campaignOptions}
        extra={(
          <>
            <FilterSelect
              label={tr('Source', 'المصدر')}
              value={fv.source}
              onChange={(v) => filters.set('source', v)}
              options={[
                { value: 'all', label: tr('Any source', 'كل المصادر') },
                { value: 'campaign_deliverable', label: tr('From a campaign', 'من حملة') },
                { value: 'purchase_order', label: tr('From a purchase order', 'من أمر شراء') },
                { value: 'manual', label: tr('Entered by hand', 'يدوية') },
              ]}
            />
            {!payeeDetails.hidden && (
              <FilterSelect
                label={tr('Payment details', 'بيانات الدفع')}
                value={fv.payout}
                onChange={(v) => filters.set('payout', v)}
                options={[
                  { value: 'all', label: tr('Either', 'الكل') },
                  { value: 'saved', label: tr('Bank details saved', 'بياناته البنكية محفوظة') },
                  { value: 'none', label: tr('No bank details', 'بدون بيانات بنكية') },
                ]}
              />
            )}
          </>
        )}
      />
      <ReviewFlagFilter docs={bills} value={fv.review} onChange={(v) => filters.set('review', v)} />
      </div>

      <div className="rounded-lg border border-blue-200 dark:border-blue-500/30 bg-blue-50 dark:bg-blue-500/10 px-3 py-2 text-sm text-blue-900 dark:text-blue-300">
        {t('vendorBills.helperText')} <span className="font-medium">{t('vendorBills.helperRecordPayment')}</span>{t('vendorBills.helperTextSuffix')}
      </div>

      <WideTable>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('vendorBills.colBillNumber')}</TableHead>
              <TableHead>{t('vendorBills.colVendor')}</TableHead>
              <TableHead>{t('vendorBills.colIssueDate')}</TableHead>
              <TableHead>{t('vendorBills.colDueDate')}</TableHead>
              <TableHead className="text-end">{t('vendorBills.colAmount')}</TableHead>
              <TableHead className="text-end">{t('vendorBills.colPaid')}</TableHead>
              <TableHead className="text-end">{t('vendorBills.colOutstanding')}</TableHead>
              <TableHead>{tr('Source', 'المصدر')}</TableHead>
              <TableHead>{t('vendorBills.colExpenseAccount')}</TableHead>
              <TableHead>{t('vendorBills.colStatus')}</TableHead>
              <TableHead className="text-end">{t('vendorBills.colPayment')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredBills.length === 0 ? (
              <TableRow>
                <TableCell colSpan={11} className="h-20 text-center text-muted-foreground">
                  {bills.length === 0
                    ? t('vendorBills.noBillsYet')
                    : t('vendorBills.noBillsMatch')}
                </TableCell>
              </TableRow>
            ) : (
              filteredBills.map((bill) => (
                <TableRow key={bill.id} className={bill.reviewFlag && reviewRow[bill.reviewFlag]}>
                  <TableCell className="font-medium">
                    {bill.billNumber}<CompanyLabel companyId={bill.companyId} />
                    <ReviewFlagMark kind="vendor_bill" doc={bill} canEdit={canManage(bill.companyId)}
                      onSaved={(mark) => setBills((list) => list.map((b) => (b.id === bill.id ? { ...b, ...mark } : b)))} />
                  </TableCell>
                  <TableCell>
                    <div className="space-y-1">
                      <div>{bill.vendorName}</div>
                      {(bill.referenceInvoiceNumber || bill.supplierId) && (
                        <div className="text-xs text-muted-foreground">
                          {bill.referenceInvoiceNumber
                            ? t('vendorBills.supplierRef').replace('{ref}', bill.referenceInvoiceNumber)
                            : t('vendorBills.linkedSupplier')}
                        </div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>{format(bill.issueDate, 'MMM d, yyyy')}</TableCell>
                  <TableCell>{format(bill.dueDate, 'MMM d, yyyy')}</TableCell>
                  <TableCell className="text-end">{amount(bill.amount, bill.companyId)}</TableCell>
                  <TableCell className="text-end">{amount(bill.paidAmount || 0, bill.companyId)}</TableCell>
                  <TableCell className="text-end">{amount(bill.outstandingAmount || 0, bill.companyId)}</TableCell>
                  <TableCell>
                    <BillSourceCell bill={bill} />
                  </TableCell>
                  <TableCell>{accountNameMap.get(bill.expenseAccountId || '') || t('vendorBills.defaultAccountShort')}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      {canManage(bill.companyId) ? (
                      <Select
                        value={bill.status}
                        disabled={bill.status === 'Paid'}
                        onValueChange={async (value) => {
                          try {
                            await updateVendorBillStatus(bill.id, value as VendorBillStatus);
                            await load();
                          } catch (error: any) {
                            toast({
                              variant: 'destructive',
                              title: t('vendorBills.toastStatusFailedTitle'),
                              description: error?.message || t('vendorBills.toastStatusFailedDesc'),
                            });
                          }
                        }}
                      >
                        <SelectTrigger className="w-[140px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Draft">{t('vendorBills.statusDraft')}</SelectItem>
                          <SelectItem value="Approved">{t('vendorBills.statusApproved')}</SelectItem>
                          {bill.status === 'Paid' && <SelectItem value="Paid">{t('vendorBills.statusPaid')}</SelectItem>}
                          <SelectItem value="Overdue">{t('vendorBills.statusOverdue')}</SelectItem>
                        </SelectContent>
                      </Select>
                      ) : null}
                      <Badge className={statusColor[bill.status]}>{vendorStatusLabel(bill.status)}</Badge>
                      <ApprovalChip docType="vendor_bill" row={approvalStatus.statusOf(bill.id)} onChanged={() => { void approvalStatus.reload(); void load(); }} />
                    </div>
                  </TableCell>
                  <TableCell className="text-end">
                    <div className="flex items-center justify-end gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={previewLoading}
                      onClick={() => openPreview(bill)}
                      title={tr('Preview bill', 'معاينة الفاتورة')}
                    >
                      <Eye className="h-4 w-4" />
                    </Button>
                    {canManage(bill.companyId) && bill.status === 'Draft' && (
                      <Button
                        variant="outline"
                        size="sm"
                        title={tr('Edit draft', 'تعديل المسودة')}
                        aria-label={tr('Edit draft', 'تعديل المسودة')}
                        onClick={() => {
                          setEditingBill(bill);
                          setForm({
                            vendorName: bill.vendorName,
                            supplierId: bill.supplierId ?? '',
                            purchaseOrderId: bill.purchaseOrderId ?? '',
                            referenceInvoiceNumber: bill.referenceInvoiceNumber ?? '',
                            issueDate: format(bill.issueDate, 'yyyy-MM-dd'),
                            dueDate: format(bill.dueDate, 'yyyy-MM-dd'),
                            amount: String(bill.amount),
                            taxRate: String(bill.taxRate ?? 0),
                            vatTreatment: bill.vatTreatment ?? (Number(bill.taxRate) > 0 ? 'standard' : 'exempt'),
                            status: bill.status,
                            expenseAccountId: bill.expenseAccountId ?? '',
                            notes: bill.notes ?? '',
                          });
                          setOpenCreate(true);
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                    {!canManage(bill.companyId) ? null : bill.status === 'Draft' ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          try {
                            await updateVendorBillStatus(bill.id, 'Approved');
                            await load();
                            toast({ title: t('vendorBills.toastApproved') });
                          } catch (error: any) {
                            toast({
                              variant: 'destructive',
                              title: t('vendorBills.toastApprovalFailedTitle'),
                              description: error?.message || t('vendorBills.toastApprovalFailedDesc'),
                            });
                          }
                        }}
                      >
                        <ListChecks className="me-2 h-4 w-4" />
                        {t('vendorBills.approveBtn')}
                      </Button>
                    ) : (bill.outstandingAmount || 0) > 0 || (bill.paidAmount || 0) > 0 ? (
                      <Button variant="outline" size="sm" onClick={() => openPaymentDialog(bill)}>
                        <CircleDollarSign className="me-2 h-4 w-4" />
                        {(bill.paidAmount || 0) > 0
                          ? t('vendorBills.managePaymentsBtn')
                          : t('vendorBills.recordPaymentBtn')}
                      </Button>
                    ) : (
                      <span className="text-sm text-muted-foreground">
                        {(bill.paidAmount || 0) > 0 ? t('vendorBills.settled') : t('vendorBills.noAction')}
                      </span>
                    )}
                    {(bill.paidAmount || 0) > 0 && canSend(bill.companyId) && (
                      <Button variant="outline" size="sm" onClick={() => setSending({ bill, paid: bill.paidAmount || 0 })}>
                        <Send className="me-2 h-4 w-4" />
                        {tr('Send bill', 'إرسال الفاتورة')}
                      </Button>
                    )}
                    {canManage(bill.companyId) && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-muted-foreground hover:text-destructive"
                        onClick={async () => {
                          if (!(await confirm({
                            title: t('vendorBills.deleteTitle', 'Delete vendor bill?'),
                            description: t('vendorBills.deleteDesc', 'Delete bill {number}? This cannot be undone.').replace('{number}', bill.billNumber),
                            confirmText: t('common.delete'),
                            cancelText: t('common.cancel'),
                            destructive: true,
                          }))) return;
                          try {
                            await deleteVendorBill(bill.id);
                            await load();
                            toast({ title: t('vendorBills.toastDeleted', 'Vendor bill deleted') });
                          } catch (error: any) {
                            toast({ variant: 'destructive', title: t('vendorBills.toastDeleteFailed', 'Could not delete vendor bill'), description: error?.message });
                          }
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </WideTable>

      <Dialog open={Boolean(preview)} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{tr('Bill preview', 'معاينة الفاتورة')}</DialogTitle>
            <DialogDescription>
              {tr(
                'The bill as it will be filed. Download it as a PDF or print it for your records.',
                'الفاتورة كما ستُحفظ. نزّلها كملف PDF أو اطبعها لسجلاتك.',
              )}
            </DialogDescription>
          </DialogHeader>
          {preview && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
                <div className="flex items-center gap-2">
                  <span className="text-sm text-muted-foreground">{tr('Template', 'القالب')}</span>
                  <Select
                    value={preview.bill.templateId || preview.template?.id || ''}
                    onValueChange={async (value) => {
                      try {
                        await setVendorBillTemplate(preview.bill.id, value);
                        setPreview(await getVendorBillDocument(preview.bill.id));
                        await load();
                      } catch (error: any) {
                        toast({
                          variant: 'destructive',
                          title: tr('Could not change the template', 'تعذّر تغيير القالب'),
                          description: error?.message,
                        });
                      }
                    }}
                    disabled={preview.templates.length === 0}
                  >
                    <SelectTrigger className="w-[220px]">
                      <SelectValue
                        placeholder={
                          preview.templates.length === 0
                            ? tr('No bill template yet', 'لا يوجد قالب فواتير بعد')
                            : tr('Choose a template', 'اختر قالباً')
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {preview.templates.map((option) => (
                        <SelectItem key={option.id} value={option.id}>
                          {option.name}
                          {option.isDefault ? ` · ${tr('Default', 'افتراضي')}` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  onClick={() => handleDownloadBillPdf(preview.bill)}
                  disabled={downloading}
                >
                  <Download className="me-2 h-4 w-4" />
                  {downloading ? tr('Preparing…', 'جارٍ التحضير…') : tr('Download PDF', 'تنزيل PDF')}
                </Button>
                <Button variant="outline" onClick={() => window.print()}>
                  <Printer className="me-2 h-4 w-4" />
                  {tr('Print', 'طباعة')}
                </Button>
                </div>
              </div>
              {preview.templates.length === 0 && (
                <p className="text-xs text-muted-foreground print:hidden">
                  {tr('No bill template has been designed yet — this is the built-in fallback. Design one in ', 'لم يُصمَّم أي قالب فواتير بعد — هذا هو القالب الاحتياطي المدمج. صمّم قالباً في ')}
                  <Link href="/documents?tab=templates&type=bill" className="text-primary hover:underline">
                    {tr('Documents › Templates', 'المستندات › القوالب')}
                  </Link>
                  {tr(' to control the layout.', ' للتحكم في التصميم.')}
                </p>
              )}
              <div className="rounded-lg border bg-card">
                <InCompany companyId={preview.bill.companyId}><VendorBillDocument data={preview} /></InCompany>
              </div>
              <InCompany companyId={preview.bill.companyId}>
              <RecordSupportPanel
                companyId={preview.bill.companyId}
                entityType="vendor_bill"
                entityId={preview.bill.id}
                title={tr("Supplier's own document", 'مستند المورّد')}
                compact
              />
              </InCompany>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={openPayment}
        onOpenChange={(open) => {
          setOpenPayment(open);
          if (!open) {
            setSelectedBill(null);
            setBillPayments([]);
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {(selectedBill?.paidAmount || 0) > 0
                ? t('vendorBills.managePaymentsTitle')
                : t('vendorBills.recordPaymentTitle')}
            </DialogTitle>
            <DialogDescription>
              {t('vendorBills.recordPaymentDesc')}
            </DialogDescription>
          </DialogHeader>
          {selectedBill && (
            <InCompany companyId={selectedBill.companyId}>
            <div className="space-y-4">
              <WaitingHolds
                companyId={selectedBill.companyId} docType="vendor_payment" targetId={selectedBill.id}
                onTotal={(held) => {
                  setHeldOnBill(held);
                  // The full payment is what is left after payments waiting for approval.
                  const left = Math.max(0, (selectedBill.outstandingAmount || 0) - held);
                  setPaymentForm((prev) => (prev.amount === String(selectedBill.outstandingAmount || 0) ? { ...prev, amount: String(Number(left.toFixed(3))) } : prev));
                }}
              />
              <VendorBillPayeeCard billId={selectedBill.id} vendorName={selectedBill.vendorName} />
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-md border p-3 text-sm">
                  <div className="text-muted-foreground">{t('vendorBills.billAmount')}</div>
                  <div className="text-lg font-semibold">{amount(selectedBill.amount, selectedBill.companyId)}</div>
                </div>
                <div className="rounded-md border p-3 text-sm">
                  <div className="text-muted-foreground">{t('vendorBills.colPaid')}</div>
                  <div className="text-lg font-semibold">{amount(selectedBill.paidAmount || 0, selectedBill.companyId)}</div>
                </div>
                <div className="rounded-md border p-3 text-sm">
                  <div className="text-muted-foreground">{t('vendorBills.colOutstanding')}</div>
                  <div className="text-lg font-semibold">{amount(selectedBill.outstandingAmount || 0, selectedBill.companyId)}</div>
                </div>
              </div>

              {(selectedBill.outstandingAmount || 0) > 0 && (
              <div className="space-y-3 py-2">
                <div className="space-y-1">
                  <Label>{t('vendorBills.paymentType')}</Label>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant={paymentMode === 'full' ? 'default' : 'outline'}
                      onClick={() => {
                        setPaymentMode('full');
                        setPaymentForm((prev) => ({
                          ...prev,
                          amount: String(Math.max(0, (selectedBill.outstandingAmount || 0) - heldOnBill)),
                        }));
                      }}
                    >
                      {t('vendorBills.fullPayment')}
                    </Button>
                    <Button
                      type="button"
                      variant={paymentMode === 'partial' ? 'default' : 'outline'}
                      onClick={() => {
                        setPaymentMode('partial');
                        setPaymentForm((prev) => ({ ...prev, amount: '' }));
                      }}
                    >
                      {t('vendorBills.partialPayment')}
                    </Button>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>{t('vendorBills.paymentAmountLabel')}</Label>
                  <Input
                    type="number"
                    step="0.01"
                    max={Math.max(0, (selectedBill.outstandingAmount || 0) - heldOnBill)}
                    value={paymentForm.amount}
                    onChange={(event) => {
                      setPaymentMode('partial');
                      setPaymentForm((prev) => ({ ...prev, amount: event.target.value }));
                    }}
                    placeholder={t('vendorBills.paymentAmountPlaceholder')}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t('vendorBills.paymentAmountHelp')
                      .replace('{amount}', money(Math.max(0, (selectedBill.outstandingAmount || 0) - heldOnBill), selectedBill.companyId))}
                  </p>
                </div>
                <div className="space-y-1">
                  <Label>{t('vendorBills.paidDate')}</Label>
                  <Input
                    type="date"
                    value={paymentForm.paidAt}
                    onChange={(event) =>
                      setPaymentForm((prev) => ({ ...prev, paidAt: event.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t('vendorBills.paymentMethod')}</Label>
                  <Select
                    value={paymentForm.method || 'Bank Transfer'}
                    onValueChange={(value) =>
                      setPaymentForm((prev) => ({ ...prev, method: value }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {vendorPaymentMethods.map((method) => (
                        <SelectItem key={method} value={method}>
                          {vendorMethodLabel(method)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>{t('vendorBills.paymentNote')}</Label>
                  <Textarea
                    value={paymentForm.note}
                    onChange={(event) =>
                      setPaymentForm((prev) => ({ ...prev, note: event.target.value }))
                    }
                    placeholder={t('vendorBills.paymentNotePlaceholder')}
                  />
                </div>
                </div>
              </div>
              )}

              {(selectedBill.outstandingAmount || 0) <= 0 && billPayments.length > 0 && (
                <p className="rounded-md border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
                  {t('vendorBills.fullyPaidManageHelp')}
                </p>
              )}

              <div className="rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('vendorBills.colHistDate')}</TableHead>
                      <TableHead>{t('vendorBills.colHistMethod')}</TableHead>
                      <TableHead>{t('vendorBills.colHistNote')}</TableHead>
                      <TableHead className="text-end">{t('vendorBills.colHistAmount')}</TableHead>
                      <TableHead className="text-end" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paymentLoading &&
                      Array.from({ length: 2 }).map((_, index) => (
                        <TableRow key={index}>
                          <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                          <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                          <TableCell><Skeleton className="h-5 w-32" /></TableCell>
                          <TableCell><Skeleton className="ms-auto h-5 w-16" /></TableCell>
                          <TableCell />
                        </TableRow>
                      ))}
                    {!paymentLoading && billPayments.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={5} className="h-20 text-center text-muted-foreground">
                          {t('vendorBills.noPaymentsYet')}
                        </TableCell>
                      </TableRow>
                    )}
                    {!paymentLoading &&
                      billPayments.map((payment) => (
                        <TableRow key={payment.id}>
                          <TableCell>
                            <PaymentDate
                              paidAt={payment.paidAt}
                              onSave={async (day) => {
                                const updated = await updateVendorBillPaymentDate(selectedBill.id, payment.id, day);
                                setBillPayments(await getVendorBillPayments(selectedBill.id));
                                setSelectedBill(updated);
                                await load();
                              }}
                            />
                          </TableCell>
                          <TableCell>{payment.method || '—'}</TableCell>
                          <TableCell>{noteFor(payment.note, language) || '—'}</TableCell>
                          <TableCell className="text-end">{amount(payment.amount, selectedBill.companyId)}</TableCell>
                          <TableCell className="text-end">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 gap-1 text-xs text-muted-foreground hover:text-destructive"
                              disabled={reversingPaymentId === payment.id}
                              onClick={async () => {
                                if (!selectedBill) return;
                                if (!(await confirm({
                                  title: t('vendorBills.reversePaymentTitle'),
                                  description: t('vendorBills.reversePaymentDesc')
                                    .replace('{amount}', String(payment.amount))
                                    .replace('{number}', selectedBill.billNumber),
                                  confirmText: t('vendorBills.reversePaymentConfirm'),
                                  cancelText: t('common.cancel'),
                                  destructive: true,
                                }))) return;
                                setReversingPaymentId(payment.id);
                                try {
                                  const updatedBill = await reverseVendorBillPayment(selectedBill.id, payment.id);
                                  const refreshed = await getVendorBillPayments(selectedBill.id);
                                  setBillPayments(refreshed);
                                  setSelectedBill(updatedBill);
                                  setPaymentMode('full');
                                  setPaymentForm((prev) => ({
                                    ...prev,
                                    amount: String(updatedBill.outstandingAmount || 0),
                                  }));
                                  await load();
                                  toast({ title: t('vendorBills.toastPaymentReversed') });
                                } catch (error: any) {
                                  toast({
                                    variant: 'destructive',
                                    title: t('vendorBills.toastPaymentReverseFailed'),
                                    description: error?.message,
                                  });
                                } finally {
                                  setReversingPaymentId(null);
                                }
                              }}
                            >
                              <Undo2 className="h-3.5 w-3.5" />
                              {t('vendorBills.reversePaymentBtn')}
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                  </TableBody>
                </Table>
              </div>
              <RecordSupportPanel
                  companyId={selectedBill.companyId}
                  entityType="vendor_bill"
                  entityId={selectedBill.id}
                  title={t('vendorBills.attachmentsTitle')}
                  compact
              />
            </div>
            </InCompany>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenPayment(false)}>
              {t('vendorBills.cancel')}
            </Button>
            {selectedBill && (selectedBill.paidAmount || 0) > 0 && canSend(selectedBill.companyId) && (
              <Button
                variant="outline"
                onClick={() => {
                  setSending({ bill: selectedBill, paid: selectedBill.paidAmount || 0 });
                  setOpenPayment(false);
                  setSelectedBill(null);
                  setBillPayments([]);
                }}
              >
                <Send className="me-2 h-4 w-4" />
                {tr('Send bill', 'إرسال الفاتورة')}
              </Button>
            )}
            {(selectedBill?.outstandingAmount || 0) > 0 && (
            <Button onClick={handleCreatePayment}>{t('vendorBills.recordPaymentBtn')}</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {sending && (
        <SendPaidBillDialog
          key={sending.bill.id}
          bill={sending.bill}
          amountText={money(sending.paid, sending.bill.companyId)}
          canAttach={accessOf(sending.bill.companyId).can('documents.create')}
          onClose={() => setSending(null)}
        />
      )}
    </div>
  );
}
