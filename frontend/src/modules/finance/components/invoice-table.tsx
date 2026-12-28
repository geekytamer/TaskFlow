'use client';

import * as React from 'react';
import { useApprovalNeeded } from '@/modules/approvals/hooks/use-approval-needed';
import { WaitingHolds } from '@/modules/approvals/components/waiting-holds';
import { isHeld } from '@/services/approvalService';
import { isModuleOn } from '@/modules/companies/lib/company-modules';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PlusCircle, AlertTriangle, Download, ListChecks, Eye, Pencil, Printer, Undo2, Trash2, MessageCircle } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import type { MissingCompany } from '@/lib/fan-out';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { CreateFromTemplate } from '@/modules/groups/components/template-target';
import { CurrencyTotals } from '@/modules/groups/components/currency-totals';
import { InCompany } from '@/modules/groups/components/in-company';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useAcross } from '@/modules/groups/hooks/use-across';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { useRowMoney } from '@/modules/groups/hooks/use-row-money';
import { inCompanyCurrencies, newestFirst, templateFor } from '../lib/finance-rows';
import { invoiceOrigins } from '../lib/invoice-origins';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import {
  bulkUpdateInvoiceStatus,
  createPayment,
  reversePayment,
  updatePaymentDate,
  downloadInvoicePdf,
  createCreditNote,
  getInvoices,
  getInvoiceSendTimes,
  getInvoiceTemplates,
  getPayments,
  updateInvoiceStatus,
  deleteInvoice,
} from '@/services/financeService';
import { useConfirm } from '@/components/ui/confirm-dialog';
import type { Client, Invoice, InvoiceStatus, InvoiceTemplate, Payment } from '../types';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getTasks } from '@/services/projectService';
import type { Task } from '@/modules/projects/types';
import { format } from 'date-fns';
import { EmailInvoiceButton } from './email-invoice-button';
import { getClients } from '@/services/financeService';
import { CreateInvoiceSheet } from './create-invoice-sheet';
import { LpoNumber } from './lpo-number';
import { ReviewFlagFilter, ReviewFlagMark, reviewRow } from './review-flag';
import { WideTable } from './wide-table';
import { noteFor } from '../lib/note-language';
import { PaymentDate } from './payment-date';
import { downloadCsv } from '@/modules/finance/lib/csv';
import { useI18n } from '@/context/i18n-context';
import { SectionToolbar } from '@/modules/operations/components/section-toolbar';
import { RecordSupportPanel } from '@/modules/shared/components/record-support-panel';
import { InvoiceDocument } from './invoice-document';
import { InvoiceCommissionsPanel } from './invoice-commissions-panel';
import { inCompanyCurrency } from '@/lib/currency';
import { getCampaigns, type CrmCampaign } from '@/services/crmService';
import { SendDocumentDialog } from '@/modules/whatsapp/components/send-document-dialog';
import { useLiveRefresh } from '@/lib/live';
import { ApprovalChip } from '@/modules/approvals/components/approval-chip';
import { useApprovalStatuses } from '@/modules/approvals/hooks/use-approval-statuses';
import { BASE_FILTERS, DocFilterBar, FilterSelect, useUrlFilters } from './doc-filter-bar';
import { inPeriod, isOpenDoc, isPartlyPaid, matchesDue, periodRange, type DueFilter, type PeriodFilter } from '../lib/doc-filters';

const AR_FILTERS = { ...BASE_FILTERS, status: 'all', currency: '', sent: 'all', review: 'all' };

/**
 * A company's invoices; with a whole group open, every company's in one list.
 * Each row is gated, priced and acted on by its own company.
 */
export function InvoiceTable() {
  const { selectedCompany, companies } = useCompany();
  const { companyName } = useCompanyScope();
  const { key: scopeKey, ids: scopeIds, inTree, only, read } = useAcross();
  const { accessOf } = useCompanyAccess();
  const { currencyOf, amountIn, money, baseCurrency } = useRowMoney();
  const skipOff = useModuleSkip();
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const ticket = React.useRef(0);
  const companyOf = (id: string) => companies.find((c) => c.id === id) ?? null;
  const [invoices, setInvoices] = React.useState<Invoice[]>([]);
  const approvalStatus = useApprovalStatuses('invoice', invoices);
  const [clients, setClients] = React.useState<Client[]>([]);
  const [templates, setTemplates] = React.useState<InvoiceTemplate[]>([]);
  const [tasks, setTasks] = React.useState<Task[]>([]);
  const [campaigns, setCampaigns] = React.useState<CrmCampaign[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [isSheetOpen, setIsSheetOpen] = React.useState(false);
  const [editingInvoice, setEditingInvoice] = React.useState<Invoice | null>(null);
  const [isEditSheetOpen, setIsEditSheetOpen] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const filters = useUrlFilters('ar_', AR_FILTERS);
  const fv = filters.values;
  const statusFilter = fv.status as 'all' | InvoiceStatus;
  const setStatusFilter = (value: 'all' | InvoiceStatus) => filters.set('status', value);
  /** When each invoice last went to the client (email / WhatsApp), for the "sent" filter. */
  const [sentTimes, setSentTimes] = React.useState<Record<string, { at: string; via: 'email' | 'whatsapp' }>>({});
  const [paymentDialog, setPaymentDialog] = React.useState<{ open: boolean; invoice?: Invoice }>({ open: false });
  const [previewInvoice, setPreviewInvoice] = React.useState<Invoice | null>(null);
  const [pdfPending, setPdfPending] = React.useState(false);
  const [creditDialog, setCreditDialog] = React.useState<{ open: boolean; invoice?: Invoice }>({ open: false });
  const creditsNeedApproval = useApprovalNeeded(creditDialog.invoice?.companyId, 'credit_note');
  const [creditAmount, setCreditAmount] = React.useState('');
  const [creditReason, setCreditReason] = React.useState('');
  const [creditPending, setCreditPending] = React.useState(false);
  const [paymentAmount, setPaymentAmount] = React.useState('');
  const [paymentMethod, setPaymentMethod] = React.useState('');
  const [paymentDay, setPaymentDay] = React.useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [paymentNote, setPaymentNote] = React.useState('');
  const [payments, setPayments] = React.useState<Payment[]>([]);
  const [paymentLoading, setPaymentLoading] = React.useState(false);
  const [reversingPaymentId, setReversingPaymentId] = React.useState<string | null>(null);
  const { toast } = useToast();
  const confirm = useConfirm();
  const { t, language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const canManage = (companyId: string) => accessOf(companyId).can('invoices.edit');
  // WhatsApp: needs the company's number connected and the right to send.
  const canWhatsapp = (companyId: string) => accessOf(companyId).can('whatsapp.send') && accessOf(companyId).moduleOn('whatsapp');
  const [whatsappInvoice, setWhatsappInvoice] = React.useState<Invoice | null>(null);

  const fetchData = React.useCallback(async (opts?: { quiet?: boolean }) => {
    const quiet = opts?.quiet === true;
    if (!scopeKey) {
      setInvoices([]);
      setClients([]);
      setTemplates([]);
      setTasks([]);
      setLoading(false);
      return;
    }
    const mine = ++ticket.current;
    if (!quiet) setLoading(true);
    try {
      const off = inTree ? skipOff('invoices') : undefined;
      const tasksOn = scopeKey.split(',').some((id) => !skipOff('tasks')(id));
      const [invoiceData, clientData, templateData, taskData, campaignData] = await Promise.all([
        read(getInvoices, off),
        read(getClients, off),
        read((id) => getInvoiceTemplates(id), off),
        tasksOn ? getTasks() : Promise.resolve([] as Awaited<ReturnType<typeof getTasks>>),
        read((id) => getCampaigns(id, true), skipOff('campaigns')),
      ]);
      if (mine !== ticket.current) return;
      setInvoices(inTree ? newestFirst(invoiceData.rows, (i) => i.issueDate) : invoiceData.rows);
      setMissing(invoiceData.missing);
      setClients(clientData.rows);
      setTemplates(templateData.rows);
      setTasks(taskData.filter((t) => scopeKey.split(',').includes(t.companyId)));
      setCampaigns(campaignData.rows);
    } catch (error: any) {
      if (quiet || mine !== ticket.current) return;
      setInvoices([]);
      setClients([]);
      setTemplates([]);
      setTasks([]);
      toast({
        variant: 'destructive',
        title: t('invoiceTable.toastErrorTitle'),
        description: error?.message || t('invoiceTable.toastLoadInvoicesFailed'),
      });
    } finally {
      if (mine === ticket.current) setLoading(false);
    }
  }, [scopeKey, inTree, read, skipOff, toast, t]);

  // Colleagues' changes show up without reloading.
  useLiveRefresh(['invoices', 'payments', 'credit-notes', 'sales-orders', 'contacts', 'clients'], () => fetchData({ quiet: true }));

  React.useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Follows the list: a send just made shows once the list reloads. A company
  // that can't be read just has no sends listed.
  React.useEffect(() => {
    let live = true;
    Promise.allSettled(scopeIds.map((id) => getInvoiceSendTimes(id))).then((results) => {
      if (!live) return;
      setSentTimes(Object.assign({}, ...results.map((r) => (r.status === 'fulfilled' ? r.value : {}))));
    });
    return () => { live = false; };
  }, [scopeIds, invoices]);

  const getClientName = (clientId: string, contactId?: string) => {
    return clients.find(c => c.id === clientId || c.id === contactId)?.name || tr('N/A', 'غير متاح');
  };

  const getTaskTitle = (taskId?: string) =>
    taskId ? tasks.find((task) => task.id === taskId)?.title || taskId : undefined;

  const getTemplateName = (templateId?: string) =>
    templateId ? templates.find((template) => template.id === templateId)?.name || tr('Custom', 'مخصص') : tr('Default', 'افتراضي');

  const getCampaignName = (campaignId?: string) =>
    campaignId ? campaigns.find((campaign) => campaign.id === campaignId)?.name || campaignId : undefined;

  const handleDownloadPdf = async (invoice: Invoice) => {
    setPdfPending(true);
    try {
      await downloadInvoicePdf(invoice.id, invoice.invoiceNumber, language);
    } catch (error) {
      toast({
        variant: 'destructive',
        title: t('invoiceTable.pdfErrorTitle'),
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setPdfPending(false);
    }
  };

  const openCreditDialog = (invoice: Invoice) => {
    const outstanding = invoice.outstandingAmount ?? invoice.total;
    setCreditDialog({ open: true, invoice });
    setCreditAmount(outstanding > 0 ? String(outstanding) : '');
    setCreditReason('');
  };

  const submitCreditNote = async () => {
    const invoice = creditDialog.invoice;
    if (!invoice) return;
    const amount = Number(creditAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast({ variant: 'destructive', title: t('invoiceTable.creditInvalid') });
      return;
    }
    setCreditPending(true);
    try {
      const answer = await createCreditNote(invoice.companyId, {
        invoiceId: invoice.id,
        reason: creditReason.trim() || undefined,
        lineItems: [{ description: creditReason.trim() || t('invoiceTable.creditDefaultLine'), amount }],
      });
      toast(isHeld(answer)
        ? { title: tr('Sent for approval', 'أُرسل للموافقة'), description: tr('The credit note is recorded once it is approved. Follow it in Approvals → My requests.', 'يُسجَّل الإشعار الدائن بعد اعتماده. تابعه في الموافقات ← طلباتي.') }
        : { title: t('invoiceTable.creditCreated') });
      setCreditDialog({ open: false });
      await fetchData();
    } catch (error) {
      toast({
        variant: 'destructive',
        title: t('invoiceTable.creditError'),
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setCreditPending(false);
    }
  };

  const getOriginLabel = (invoice: Invoice, item: Invoice['lineItems'][number]) => {
    if (item.taskId) return getTaskTitle(item.taskId);
    if (invoice.campaignId) return t('invoiceTable.campaignPrefix').replace('{name}', getCampaignName(invoice.campaignId) || '');
    return item.description;
  };

  const filteredInvoices = React.useMemo(() => {
    const query = search.trim().toLowerCase();
    const range = periodRange(fv.period as PeriodFilter, fv.from, fv.to);

    return invoices.filter((invoice) => {
      if (statusFilter !== 'all' && invoice.status !== statusFilter) {
        return false;
      }
      const open = isOpenDoc(invoice.status, invoice.outstandingAmount);
      if (!matchesDue(fv.due as DueFilter, invoice.dueDate, open)) return false;
      if (!inPeriod(range, invoice.issueDate)) return false;
      if (fv.party && getClientName(invoice.clientId, invoice.contactId).trim().toLowerCase() !== fv.party) return false;
      if (fv.campaign && invoice.campaignId !== fv.campaign) return false;
      if (fv.partial === '1' && !isPartlyPaid(invoice.paidAmount, invoice.outstandingAmount)) return false;
      if (fv.currency && (invoice.currency || currencyOf(invoice.companyId) || '') !== fv.currency) return false;
      if (fv.review !== 'all' && invoice.reviewFlag !== fv.review) return false;
      if (fv.sent === 'sent' && !sentTimes[invoice.id]) return false;
      if (fv.sent === 'not-sent' && (invoice.status === 'Draft' || sentTimes[invoice.id])) return false;

      if (!query) {
        return true;
      }

      const taskText = invoice.lineItems
        .map((item) => (item.taskId ? getTaskTitle(item.taskId) : item.description) || '')
        .join(' ');

      return [
        invoice.invoiceNumber,
        invoice.clientPoNumber || '',
        getClientName(invoice.clientId, invoice.contactId),
        invoice.status,
        taskText,
        inTree ? companyName(invoice.companyId) : '',
      ].some((value) => value.toLowerCase().includes(query));
    });
  }, [invoices, search, statusFilter, fv, sentTimes, currencyOf, tasks, clients, campaigns, inTree, companyName]);

  // Choices for the filters: only what the list has.
  const partyOptions = React.useMemo(() => {
    const seen = new Map<string, string>();
    for (const invoice of invoices) {
      const name = getClientName(invoice.clientId, invoice.contactId).trim();
      if (name) seen.set(name.toLowerCase(), name);
    }
    return [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [invoices, clients]);
  const campaignOptions = React.useMemo(() => {
    const used = new Set(invoices.map((i) => i.campaignId).filter(Boolean));
    return campaigns.filter((c) => used.has(c.id)).map((c) => ({ value: c.id, label: c.name })).sort((a, b) => a.label.localeCompare(b.label));
  }, [invoices, campaigns]);
  const currencyOptions = React.useMemo(
    () => [...new Set(invoices.map((i) => i.currency || currencyOf(i.companyId) || '').filter(Boolean))].sort(),
    [invoices, currencyOf],
  );

  // In each company's currency: a foreign invoice counts at its own rate; a draft is not owed yet.
  const filteredOutstanding = React.useMemo(
    () => inCompanyCurrencies(filteredInvoices.filter((invoice) => invoice.status !== 'Draft'), currencyOf, (invoice) => inCompanyCurrency(invoice.outstandingAmount, invoice.exchangeRate), baseCurrency),
    [filteredInvoices, currencyOf, baseCurrency],
  );

  const handleStatusChange = async (invoiceId: string, status: InvoiceStatus) => {
    try {
      await updateInvoiceStatus(invoiceId, status);
      await fetchData();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: t('invoiceTable.toastUpdateFailedTitle'),
        description: error?.message || t('invoiceTable.toastUpdateFailedDesc'),
      });
    }
  };

  const handleBulkStatus = async (targetStatus: InvoiceStatus, currentStatus: InvoiceStatus) => {
    if (!only) return;
    try {
      const result = await bulkUpdateInvoiceStatus(only, targetStatus, {
        currentStatus,
      });
      await fetchData();
      toast({
        title: t('invoiceTable.toastBulkCompleteTitle'),
        description: t('invoiceTable.toastBulkCompleteDesc')
          .replace('{count}', String(result.updatedCount))
          .replace('{status}', targetStatus),
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: t('invoiceTable.toastBulkFailedTitle'),
        description: error?.message || t('invoiceTable.toastBulkFailedDesc'),
      });
    }
  };

  const openPaymentDialog = async (invoice: Invoice) => {
    setPaymentDialog({ open: true, invoice });
    setPaymentAmount(String(invoice.outstandingAmount || 0));
    setPaymentMethod('');
    setPaymentNote('');
    setPaymentDay(format(new Date(), 'yyyy-MM-dd'));
    setPayments([]);
    setReversingPaymentId(null);
    setPaymentLoading(true);
    try {
      const paymentHistory = await getPayments(invoice.id);
      setPayments(paymentHistory);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: t('invoiceTable.toastPaymentsUnavailableTitle'),
        description: error?.message || t('invoiceTable.toastPaymentsUnavailableDesc'),
      });
    } finally {
      setPaymentLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('invoiceTable.colNumber')}</TableHead>
              <TableHead>{t('invoiceTable.colClient')}</TableHead>
              <TableHead>{t('invoiceTable.colIssueDate')}</TableHead>
              <TableHead>{t('invoiceTable.colDueDate')}</TableHead>
              <TableHead>{t('invoiceTable.colTemplate')}</TableHead>
              <TableHead>{t('invoiceTable.colTotal')}</TableHead>
              <TableHead>{t('invoiceTable.colStatus')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...Array(3)].map((_, i) => (
              <TableRow key={i}>
                <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                <TableCell><Skeleton className="h-5 w-32" /></TableCell>
                <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                <TableCell><Skeleton className="h-6 w-20 rounded-full" /></TableCell>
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
          {t('invoiceTable.selectCompany')}
        </div>
      </div>
    );
  }

  return (
    <>
      <MissingCompanies missing={missing} />
      <SectionToolbar
        search={(
          <Input
            data-tutorial="invoice-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('invoiceTable.searchPlaceholder')}
            className="max-w-md"
          />
        )}
        filters={(
          <Select
            value={statusFilter}
            onValueChange={(value) => setStatusFilter(value as 'all' | InvoiceStatus)}
          >
            <SelectTrigger className="w-[180px]" data-tutorial="invoice-status-filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('invoiceTable.allStatuses')}</SelectItem>
              {(['Draft', 'Sent', 'Paid', 'Overdue'] as InvoiceStatus[]).map((status) => (
                <SelectItem key={status} value={status}>
                  {t(`invoiceTable.status${status}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        summary={inTree
          ? <span className="inline-flex flex-wrap items-baseline gap-x-2">{tr(`${filteredInvoices.length} invoices, still to collect:`, `${filteredInvoices.length} فاتورة، المتبقي للتحصيل:`)} <CurrencyTotals totals={filteredOutstanding} /></span>
          : t('invoiceTable.invoicesSummary').replace('{count}', String(filteredInvoices.length)).replace('{amount}', money(filteredOutstanding[0]?.value ?? 0, selectedCompany.id))}
        actions={(
          <div data-tutorial="invoice-bulk-actions" className="flex items-center gap-2">
            {/* On a company as a whole: never on several at once. */}
            {only && canManage(only) && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    handleBulkStatus('Sent', 'Draft')
                  }
                >
                  <ListChecks className="me-2 h-4 w-4" />
                  {t('finance.sendAllDraft')}
                </Button>
                <Button variant="outline" size="sm" onClick={() => handleBulkStatus('Paid', 'Sent')}>
                  <ListChecks className="me-2 h-4 w-4" />
                  {t('finance.markAllSentPaid')}
                </Button>
              </>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsv(
                  `invoices-${format(new Date(), 'yyyy-MM-dd')}.csv`,
                  [
                    ...(inTree ? ['company'] : []),
                    'invoiceNumber',
                    'lpoNumber',
                    'client',
                    'issueDate',
                    'dueDate',
                    'total',
                    'status',
                    'currency',
                  ],
                  filteredInvoices.map((invoice) => [
                    ...(inTree ? [companyName(invoice.companyId)] : []),
                    invoice.invoiceNumber,
                    invoice.clientPoNumber || '',
                    getClientName(invoice.clientId, invoice.contactId),
                    invoice.issueDate.toISOString(),
                    invoice.dueDate.toISOString(),
                    invoice.total,
                    invoice.status,
                    invoice.currency || currencyOf(invoice.companyId) || '',
                  ]),
                )
              }
            >
              <Download className="me-2 h-4 w-4" />
              {t('finance.exportCsv')}
            </Button>
            {(inTree || canManage(only)) && (
              <CreateFromTemplate docType="invoice" permission="invoices.create">
                {(_companyId, templateId) => (
                  <CreateInvoiceSheet
                    open={isSheetOpen}
                    onOpenChange={setIsSheetOpen}
                    onInvoiceCreated={fetchData}
                    initialTemplateId={templateId || undefined}
                  >
                    <Button data-tutorial="invoice-create-btn">
                      <PlusCircle className="me-2 h-4 w-4" />
                      {t('finance.createInvoice')}
                    </Button>
                  </CreateInvoiceSheet>
                )}
              </CreateFromTemplate>
            )}
            {editingInvoice && canManage(editingInvoice.companyId) && (
              <InCompany companyId={editingInvoice.companyId}>
                <CreateInvoiceSheet
                  open={isEditSheetOpen}
                  onOpenChange={setIsEditSheetOpen}
                  onInvoiceCreated={fetchData}
                  invoiceToEdit={editingInvoice}
                />
              </InCompany>
            )}
          </div>
        )}
      />
      <div className="my-3 flex flex-wrap items-center gap-2">
      <DocFilterBar
        filters={filters}
        partyLabel={tr('Client', 'العميل')}
        partyOptions={partyOptions}
        campaignOptions={campaignOptions}
        extra={(
          <>
            <FilterSelect
              label={tr('Sent to the client', 'أُرسلت للعميل')}
              value={fv.sent}
              onChange={(v) => filters.set('sent', v)}
              options={[
                { value: 'all', label: tr('Either', 'الكل') },
                { value: 'sent', label: tr('Sent by email or WhatsApp', 'أُرسلت بالبريد أو واتساب') },
                { value: 'not-sent', label: tr('Issued, not sent yet', 'صادرة ولم تُرسل بعد') },
              ]}
            />
            {currencyOptions.length > 1 && (
              <FilterSelect
                label={tr('Currency', 'العملة')}
                value={fv.currency || 'any'}
                onChange={(v) => filters.set('currency', v === 'any' ? '' : v)}
                options={[{ value: 'any', label: tr('Any currency', 'كل العملات') }, ...currencyOptions.map((c) => ({ value: c, label: c }))]}
              />
            )}
          </>
        )}
      />
      <ReviewFlagFilter docs={invoices} value={fv.review} onChange={(v) => filters.set('review', v)} />
      </div>
      <WideTable data-tutorial="invoice-table">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('invoiceTable.colNumber')}</TableHead>
              <TableHead>{t('invoiceTable.colClient')}</TableHead>
              <TableHead>{t('invoiceTable.colIssueDate')}</TableHead>
              <TableHead>{t('invoiceTable.colDueDate')}</TableHead>
              <TableHead>{t('invoiceTable.colTemplate')}</TableHead>
              <TableHead className="text-end">{t('invoiceTable.colTotal')}</TableHead>
              <TableHead className="text-end">{t('invoiceTable.colPaid')}</TableHead>
              <TableHead className="text-end">{t('invoiceTable.colOutstanding')}</TableHead>
              <TableHead>{t('invoiceTable.colStatus')}</TableHead>
              <TableHead>{t('invoiceTable.colOrigin')}</TableHead>
              <TableHead className="text-end">{t('invoiceTable.colActions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredInvoices.map((invoice) => (
              <TableRow key={invoice.id} className={invoice.reviewFlag && reviewRow[invoice.reviewFlag]}>
                <TableCell className="font-medium">
                  {invoice.invoiceNumber}
                  <CompanyLabel companyId={invoice.companyId} />
                  <LpoNumber invoice={invoice} canEdit={canManage(invoice.companyId)} onSaved={() => fetchData({ quiet: true })} />
                  <ReviewFlagMark kind="invoice" doc={invoice} canEdit={canManage(invoice.companyId)}
                    onSaved={(mark) => setInvoices((list) => list.map((i) => (i.id === invoice.id ? { ...i, ...mark } : i)))} />
                </TableCell>
                <TableCell>{getClientName(invoice.clientId, invoice.contactId)}</TableCell>
                <TableCell>{format(invoice.issueDate, 'MMM d, yyyy')}</TableCell>
                <TableCell>{format(invoice.dueDate, 'MMM d, yyyy')}</TableCell>
                <TableCell>{getTemplateName(invoice.templateId)}</TableCell>
                <TableCell className="text-end">{amountIn(invoice.total, invoice.currency, invoice.companyId)}</TableCell>
                <TableCell className="text-end">{amountIn(invoice.paidAmount || 0, invoice.currency, invoice.companyId)}</TableCell>
                <TableCell className="text-end">{amountIn(invoice.outstandingAmount || 0, invoice.currency, invoice.companyId)}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    {canManage(invoice.companyId) ? (
                      <Select
                        value={invoice.status}
                        onValueChange={(value) => handleStatusChange(invoice.id, value as InvoiceStatus)}
                      >
                        <SelectTrigger className="w-[140px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(['Draft', 'Sent', 'Paid', 'Overdue'] as InvoiceStatus[]).map((status) => (
                            <SelectItem key={status} value={status}>
                              {t(`invoiceTable.status${status}`)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Badge variant="outline">{t(`invoiceTable.status${invoice.status}`)}</Badge>
                    )}
                    <ApprovalChip docType="invoice" row={approvalStatus.statusOf(invoice.id)} onChanged={() => { void approvalStatus.reload(); void fetchData({ quiet: true }); }} />
                    {invoice.status !== 'Paid' && invoice.dueDate < new Date() && (
                      <Badge variant="destructive" className="gap-1">
                        <AlertTriangle className="h-3 w-3" />
                        {t('invoiceTable.overdueBadge')}
                      </Badge>
                    )}
                  </div>
                </TableCell>
                <TableCell>
                  {(() => {
                    const { shown, hidden } = invoiceOrigins(invoice.lineItems.map((item) => getOriginLabel(invoice, item)));
                    return (
                      <div className="flex max-w-[16rem] flex-wrap gap-1.5">
                        {shown.map((label) => (
                          <Badge key={label} variant="outline" className="max-w-full" title={label}>
                            <span className="truncate">{label}</span>
                          </Badge>
                        ))}
                        {hidden.length > 0 && (
                          <Badge variant="secondary" title={hidden.join('\n')}>+{hidden.length}</Badge>
                        )}
                      </div>
                    );
                  })()}
                </TableCell>
                <TableCell className="text-end">
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPreviewInvoice(invoice)}
                    >
                      <Eye className="me-2 h-4 w-4" />
                      {t('invoiceTable.previewBtn')}
                    </Button>
                    {canManage(invoice.companyId) && invoice.status === 'Draft' && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditingInvoice(invoice);
                        setIsEditSheetOpen(true);
                      }}
                    >
                      <Pencil className="me-2 h-4 w-4" />
                      {t('invoiceTable.editBtn')}
                    </Button>
                    )}
                    {canManage(invoice.companyId) && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-muted-foreground hover:text-destructive"
                      onClick={async () => {
                        if (!(await confirm({
                          title: t('invoiceTable.deleteInvoiceTitle', 'Delete invoice?'),
                          description: t('invoiceTable.deleteInvoiceDesc', 'Delete invoice {number}? This cannot be undone.').replace('{number}', invoice.invoiceNumber),
                          confirmText: t('common.delete'),
                          cancelText: t('common.cancel'),
                          destructive: true,
                        }))) return;
                        try {
                          await deleteInvoice(invoice.id);
                          await fetchData();
                          toast({ title: t('invoiceTable.toastInvoiceDeleted', 'Invoice deleted') });
                        } catch (error: any) {
                          toast({ variant: 'destructive', title: t('invoiceTable.toastInvoiceDeleteFailed', 'Could not delete invoice'), description: error?.message });
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                    )}
                    {canManage(invoice.companyId) && (
                    <Dialog
                      open={paymentDialog.open && paymentDialog.invoice?.id === invoice.id}
                      onOpenChange={(open) => {
                        if (!open) {
                          setPaymentDialog({ open: false });
                          setPayments([]);
                        } else {
                          openPaymentDialog(invoice);
                        }
                      }}
                    >
                      <DialogTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={
                            invoice.status === 'Draft'
                            || ((invoice.outstandingAmount || 0) <= 0 && (invoice.paidAmount || 0) <= 0)
                          }
                        >
                          {(invoice.paidAmount || 0) > 0
                            ? t('invoiceTable.managePaymentsBtn')
                            : t('invoiceTable.recordPaymentBtn')}
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="sm:max-w-2xl">
                        <DialogHeader>
                          <DialogTitle>
                            {(invoice.paidAmount || 0) > 0
                              ? t('invoiceTable.managePaymentsTitle')
                              : t('invoiceTable.recordPaymentTitle')}
                          </DialogTitle>
                          <DialogDescription>
                            {invoice.invoiceNumber} — {getClientName(invoice.clientId, invoice.contactId)}
                          </DialogDescription>
                        </DialogHeader>
                        <div className="space-y-4 py-2">
                          {(invoice.outstandingAmount || 0) > 0 && (
                            <>
                              <div className="grid gap-3 sm:grid-cols-3">
                                <div className="rounded-md border p-3 text-sm">
                                  <div className="text-muted-foreground">{t('invoiceTable.invoiceTotalLabel')}</div>
                                  <div className="text-lg font-semibold">{amountIn(invoice.total, invoice.currency, invoice.companyId)}</div>
                                </div>
                                <div className="rounded-md border p-3 text-sm">
                                  <div className="text-muted-foreground">{t('invoiceTable.paidLabel')}</div>
                                  <div className="text-lg font-semibold">{amountIn(invoice.paidAmount || 0, invoice.currency, invoice.companyId)}</div>
                                </div>
                                <div className="rounded-md border p-3 text-sm">
                                  <div className="text-muted-foreground">{t('invoiceTable.outstandingLabel')}</div>
                                  <div className="text-lg font-semibold">{amountIn(invoice.outstandingAmount || 0, invoice.currency, invoice.companyId)}</div>
                                </div>
                              </div>
                              <div className="grid gap-3 sm:grid-cols-2">
                                <div className="space-y-1">
                                  <Label htmlFor="payment-received-on">{tr('Date received', 'تاريخ الاستلام')}</Label>
                                  <Input
                                    id="payment-received-on"
                                    type="date"
                                    value={paymentDay}
                                    max={format(new Date(), 'yyyy-MM-dd')}
                                    onChange={(e) => setPaymentDay(e.target.value)}
                                  />
                                </div>
                                <div className="space-y-1">
                                  <Label>{t('invoiceTable.amountLabel')}</Label>
                                  <Input
                                    type="number"
                                    value={paymentAmount}
                                    onChange={(e) => setPaymentAmount(e.target.value)}
                                    placeholder={t('invoiceTable.amountPlaceholder')}
                                  />
                                </div>
                                <div className="space-y-1">
                                  <Label>{t('invoiceTable.methodLabel')}</Label>
                                  <Select value={paymentMethod || undefined} onValueChange={setPaymentMethod}>
                                    <SelectTrigger>
                                      <SelectValue placeholder={t('invoiceTable.methodPlaceholder')} />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="Bank Transfer">{t('vendorBills.payMethodBankTransfer')}</SelectItem>
                                      <SelectItem value="Cash">{t('vendorBills.payMethodCash')}</SelectItem>
                                      <SelectItem value="Card">{t('vendorBills.payMethodCard')}</SelectItem>
                                      <SelectItem value="Cheque">{t('vendorBills.payMethodCheque')}</SelectItem>
                                      <SelectItem value="Other">{t('vendorBills.payMethodOther')}</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                                <div className="space-y-1">
                                  <Label>{t('invoiceTable.noteLabel')}</Label>
                                  <Input
                                    value={paymentNote}
                                    onChange={(e) => setPaymentNote(e.target.value)}
                                    placeholder={t('invoiceTable.notePlaceholder')}
                                  />
                                </div>
                              </div>
                            </>
                          )}
                          {(invoice.outstandingAmount || 0) <= 0 && payments.length > 0 && (
                            <p className="rounded-md border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
                              {t('invoiceTable.fullyPaidManageHelp')}
                            </p>
                          )}
                          <div className="rounded-lg border">
                            <Table>
                              <TableHeader>
                                <TableRow>
                                  <TableHead>{t('invoiceTable.colHistDate')}</TableHead>
                                  <TableHead>{t('invoiceTable.colHistMethod')}</TableHead>
                                  <TableHead>{t('invoiceTable.colHistNote')}</TableHead>
                                  <TableHead className="text-end">{t('invoiceTable.colHistAmount')}</TableHead>
                                  <TableHead className="text-end" />
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {paymentLoading && (
                                  <TableRow>
                                    <TableCell colSpan={5} className="h-16 text-center text-sm text-muted-foreground">
                                      {t('invoiceTable.loadingPayments')}
                                    </TableCell>
                                  </TableRow>
                                )}
                                {!paymentLoading && payments.length === 0 && (
                                  <TableRow>
                                    <TableCell colSpan={5} className="h-16 text-center text-sm text-muted-foreground">
                                      {t('invoiceTable.noPayments')}
                                    </TableCell>
                                  </TableRow>
                                )}
                                {!paymentLoading &&
                                  payments.map((payment) => (
                                    <TableRow key={payment.id}>
                                      <TableCell>
                                        <PaymentDate
                                          paidAt={payment.paidAt}
                                          onSave={async (day) => {
                                            const updated = await updatePaymentDate(invoice.id, payment.id, day);
                                            setPayments(await getPayments(invoice.id));
                                            setPaymentDialog({ open: true, invoice: updated });
                                            await fetchData({ quiet: true });
                                          }}
                                        />
                                      </TableCell>
                                      <TableCell>{payment.method || '—'}</TableCell>
                                      <TableCell>{noteFor(payment.note, language) || '—'}</TableCell>
                                      <TableCell className="text-end">{amountIn(payment.amount, invoice.currency, invoice.companyId)}</TableCell>
                                      <TableCell className="text-end">
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          className="h-7 gap-1 text-xs text-muted-foreground hover:text-destructive"
                                          disabled={reversingPaymentId === payment.id}
                                          onClick={async () => {
                                            if (!(await confirm({
                                              title: t('invoiceTable.reversePaymentTitle'),
                                              description: t('invoiceTable.reversePaymentDesc')
                                                .replace('{amount}', String(payment.amount))
                                                .replace('{number}', invoice.invoiceNumber),
                                              confirmText: t('invoiceTable.reversePaymentConfirm'),
                                              cancelText: t('common.cancel'),
                                              destructive: true,
                                            }))) return;
                                            setReversingPaymentId(payment.id);
                                            try {
                                              const updatedInvoice = await reversePayment(invoice.id, payment.id);
                                              const refreshed = await getPayments(invoice.id);
                                              setPayments(refreshed);
                                              setPaymentDialog({ open: true, invoice: updatedInvoice });
                                              setPaymentAmount(String(updatedInvoice.outstandingAmount || 0));
                                              await fetchData();
                                              toast({ title: t('invoiceTable.toastPaymentReversed') });
                                            } catch (error: any) {
                                              toast({
                                                variant: 'destructive',
                                                title: t('invoiceTable.toastPaymentReverseFailed'),
                                                description: error?.message,
                                              });
                                            } finally {
                                              setReversingPaymentId(null);
                                            }
                                          }}
                                        >
                                          <Undo2 className="h-3.5 w-3.5" />
                                          {t('invoiceTable.reversePaymentBtn')}
                                        </Button>
                                      </TableCell>
                                    </TableRow>
                                  ))}
                              </TableBody>
                            </Table>
                          </div>
                          <InCompany companyId={invoice.companyId}>
                            <RecordSupportPanel
                              companyId={invoice.companyId}
                              entityType="invoice"
                              entityId={invoice.id}
                              title={t('invoiceTable.attachmentsTitle')}
                              compact
                            />
                          </InCompany>
                        </div>
                        {(invoice.outstandingAmount || 0) > 0 && (
                        <DialogFooter>
                          <Button
                            onClick={async () => {
                              const amount = Number(paymentAmount);
                              if (!Number.isFinite(amount) || amount <= 0) {
                                toast({
                                  variant: 'destructive',
                                  title: t('invoiceTable.toastInvalidPaymentTitle'),
                                  description: t('invoiceTable.toastInvalidPaymentDesc'),
                                });
                                return;
                              }
                              if (!(await confirm({
                                title: t('invoiceTable.confirmPaymentTitle'),
                                description: t('invoiceTable.confirmPaymentDesc')
                                  .replace('{amount}', String(amount))
                                  .replace('{number}', invoice.invoiceNumber),
                                confirmText: t('invoiceTable.savePayment'),
                                cancelText: t('common.cancel'),
                              }))) return;
                              try {
                                await createPayment(invoice.id, {
                                  amount,
                                  method: paymentMethod || undefined,
                                  note: paymentNote || undefined,
                                  paidAt: new Date(paymentDay),
                                });
                                setPaymentDialog({ open: false });
                                setPayments([]);
                                setPaymentAmount('');
                                setPaymentMethod('');
                                setPaymentNote('');
                                await fetchData();
                                toast({ title: t('invoiceTable.toastPaymentRecorded') });
                              } catch (error: any) {
                                toast({
                                  variant: 'destructive',
                                  title: t('invoiceTable.toastPaymentFailedTitle'),
                                  description: error?.message || t('invoiceTable.toastPaymentFailedDesc'),
                                });
                              }
                            }}
                            disabled={!paymentAmount || !paymentDay}
                          >
                            {t('invoiceTable.savePayment')}
                          </Button>
                        </DialogFooter>
                        )}
                      </DialogContent>
                    </Dialog>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {filteredInvoices.length === 0 && (
              <TableRow>
                <TableCell colSpan={11} className="h-24 text-center text-sm text-muted-foreground">
                  {invoices.length === 0
                    ? t('invoiceTable.noInvoicesYet')
                    : t('invoiceTable.noInvoicesMatch')}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </WideTable>
      <Dialog open={Boolean(previewInvoice)} onOpenChange={(open) => !open && setPreviewInvoice(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>{t('invoiceTable.previewTitle')}</DialogTitle>
            <DialogDescription>
              {t('invoiceTable.previewSubtitle')
                .replace('{number}', previewInvoice?.invoiceNumber || '')
                .replace('{template}', getTemplateName(previewInvoice?.templateId))}
            </DialogDescription>
          </DialogHeader>
          <div className="invoice-preview-actions flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {t('invoiceTable.printHint')}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {previewInvoice && canManage(previewInvoice.companyId) && previewInvoice.status !== 'Draft' && (previewInvoice.outstandingAmount ?? 0) > 0 ? (
                <Button variant="outline" onClick={() => previewInvoice && openCreditDialog(previewInvoice)}>
                  {t('invoiceTable.creditNote')}
                </Button>
              ) : null}
              {previewInvoice && canManage(previewInvoice.companyId) && previewInvoice.status !== 'Draft' && (
                <EmailInvoiceButton invoiceId={previewInvoice.id} invoiceNumber={previewInvoice.invoiceNumber} defaultTo={clients.find((c) => c.id === previewInvoice.clientId)?.email} />
              )}
              <Button asChild variant="outline">
                <a href={`/finance/invoices/${previewInvoice?.id}/print?print=1`} target="_blank" rel="noopener noreferrer">
                  <Printer className="me-2 h-4 w-4" />
                  {t('invoiceTable.downloadInvoice')}
                </a>
              </Button>
              <Button
                onClick={() => previewInvoice && handleDownloadPdf(previewInvoice)}
                disabled={pdfPending}
              >
                <Download className="me-2 h-4 w-4" />
                {pdfPending ? t('invoiceTable.pdfPending') : t('invoiceTable.downloadPdf')}
              </Button>
              {previewInvoice && canWhatsapp(previewInvoice.companyId) && (
                <Button variant="outline" onClick={() => setWhatsappInvoice(previewInvoice)}>
                  <MessageCircle className="me-2 h-4 w-4" />
                  {tr('Send by WhatsApp', 'إرسال عبر واتساب')}
                </Button>
              )}
            </div>
          </div>
          {previewInvoice && (
            <div className="space-y-3">
              <div className="rounded-lg bg-muted/30 p-3">
                <InvoiceDocument
                  invoice={previewInvoice}
                  client={clients.find((client) => client.id === previewInvoice.clientId)}
                  company={companyOf(previewInvoice.companyId) ?? selectedCompany}
                  template={previewInvoice.templateSnapshot || templateFor(templates, previewInvoice.companyId, previewInvoice.templateId)}
                />
              </div>
              {isModuleOn(companyOf(previewInvoice.companyId), 'commissions') && (
                <InCompany companyId={previewInvoice.companyId}>
                  <InvoiceCommissionsPanel
                    companyId={previewInvoice.companyId}
                    invoiceId={previewInvoice.id}
                  />
                </InCompany>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={creditDialog.open} onOpenChange={(open) => !open && setCreditDialog({ open: false })}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('invoiceTable.creditNoteTitle')}</DialogTitle>
            <DialogDescription>
              {t('invoiceTable.creditNoteSubtitle').replace('{number}', creditDialog.invoice?.invoiceNumber || '')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {creditsNeedApproval && (
              <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
                {tr('Credit notes need approval in this company: it goes for approval and is recorded once approved.', 'الإشعارات الدائنة تحتاج إلى موافقة في هذه الشركة: يُرسل للموافقة ويُسجَّل بعد اعتماده.')}
              </p>
            )}
            {creditDialog.invoice && (
              <InCompany companyId={creditDialog.invoice.companyId}>
                <WaitingHolds companyId={creditDialog.invoice.companyId} docType="credit_note" targetId={creditDialog.invoice.id} currency={creditDialog.invoice.currency} />
              </InCompany>
            )}
            <div className="space-y-1">
              <Label>{t('invoiceTable.creditAmount')}</Label>
              <Input
                type="number"
                value={creditAmount}
                onChange={(e) => setCreditAmount(e.target.value)}
                placeholder="0.00"
              />
              {creditDialog.invoice ? (
                <p className="text-[11px] text-muted-foreground">
                  {t('invoiceTable.creditOutstanding').replace(
                    '{amount}',
                    String(creditDialog.invoice.outstandingAmount ?? creditDialog.invoice.total),
                  )}
                </p>
              ) : null}
            </div>
            <div className="space-y-1">
              <Label>{t('invoiceTable.creditReason')}</Label>
              <Input value={creditReason} onChange={(e) => setCreditReason(e.target.value)} placeholder={t('invoiceTable.creditReasonPh')} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreditDialog({ open: false })}>
              {t('common.cancel')}
            </Button>
            <Button onClick={submitCreditNote} disabled={creditPending}>
              {creditPending ? t('common.saving') : t('invoiceTable.creditNote')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {whatsappInvoice && (
        <InCompany companyId={whatsappInvoice.companyId}>
        <SendDocumentDialog
          open={Boolean(whatsappInvoice)}
          onOpenChange={(open) => !open && setWhatsappInvoice(null)}
          kind="invoice"
          id={whatsappInvoice.id}
          number={whatsappInvoice.invoiceNumber}
          defaultPhone={clients.find((c) => c.id === whatsappInvoice.contactId || c.id === whatsappInvoice.clientId)?.phone || undefined}
        />
        </InCompany>
      )}
    </>
  );
}
