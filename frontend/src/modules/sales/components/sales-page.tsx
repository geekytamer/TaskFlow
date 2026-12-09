'use client';

import { bookOwnerOf, oncePerContact } from '@/lib/contact-book';
import { allNames, displayName } from '@/lib/display-name';
import { useCompanyScope } from '@/context/company-scope-context';
import { fanOut, type MissingCompany } from '@/lib/fan-out';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { sumByCurrency } from '@/lib/money-by-currency';
import { formatCurrency } from '@/lib/currency';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { CurrencyTotals } from '@/modules/groups/components/currency-totals';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { PerCompany } from '@/modules/groups/components/per-company';
import { CreateTargetSelect, useCreateTarget } from '@/modules/groups/components/company-picker';
import { useCurrencyOf } from '@/modules/groups/hooks/use-currency-of';
import * as React from 'react';
import { format } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { Combobox } from '@/components/ui/combobox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { useCompanyCurrency } from '@/lib/currency';
import { chooseTemplateId } from '@/modules/finance/template-selection';
import { SectionEmptyState } from '@/modules/operations/components/section-empty-state';
import { SectionPageShell } from '@/modules/operations/components/section-page-shell';
import { SectionToolbar } from '@/modules/operations/components/section-toolbar';
import { RecordSupportPanel } from '@/modules/shared/components/record-support-panel';
import type { InventoryItem } from '@/modules/operations/types';
import type { InvoiceTemplate, SalesOrder, SalesOrderStatus } from '@/modules/finance/types';
import {
  createInvoiceFromSalesOrder,
  createSalesOrder,
  deleteSalesOrder,
  updateSalesOrder,
  getInvoices,
  getInvoiceTemplates,
  getSalesOrders,
  updateSalesOrderStatus,
} from '@/services/financeService';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { getContacts, type Contact } from '@/services/contactService';
import { getInventoryItems } from '@/services/operationsService';
import { getServices } from '@/services/servicesService';
import { FileText, Pencil, PlusCircle, Truck, Trash2 } from 'lucide-react';
import { DeliveryManagementDialog } from './delivery-management-dialog';
import { QuotationsPanel } from './quotations-panel';
import { ServicesPanel } from './services-panel';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ReturnsPanel } from './returns-panel';
import { SalesLineItemsEditor, emptyItemRow, formDiscountTotals, formItemsTotal, itemsToForm, prepareItems, type SalesItemForm } from './sales-line-items';
import { usePermissions } from '@/context/permissions-context';
import { useLiveRefresh } from '@/lib/live';

const formatDisplayDate = (value: Date, locale: string) =>
  new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(value);

const interpolate = (value: string, replacements: Record<string, string | number>) =>
  Object.entries(replacements).reduce(
    (text, [key, replacement]) => text.replaceAll(`{${key}}`, String(replacement)),
    value,
  );

const statusStyles: Record<SalesOrderStatus, string> = {
  Draft: 'bg-muted text-foreground/80 border-border',
  Confirmed: 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-500/30',
  Invoiced: 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
  Cancelled: 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/30',
};

const emptyForm = () => ({
  contactId: '',
  orderDate: format(new Date(), 'yyyy-MM-dd'),
  expectedDate: '',
  status: 'Draft' as SalesOrderStatus,
  notes: '',
  items: [emptyItemRow()] as SalesItemForm[],
});

export function SalesPage() {
  const { selectedCompany, companies } = useCompany();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { can } = usePermissions();
  const canManage = can('sales.edit');
  const canDelete = can('sales.delete');
  const { t, language } = useI18n();
  const { amountIn } = useCompanyCurrency();
  // A group shown whole: every company's orders; the form works on one company.
  const { companyIds } = useCompanyScope();
  const scopeKey = companyIds.join(',');
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const createTarget = useCreateTarget('sales.create');
  const currencyOf = useCurrencyOf();
  const loadTicket = React.useRef(0);
  const skipOff = useModuleSkip();
  const [orders, setOrders] = React.useState<SalesOrder[]>([]);
  const [clients, setClients] = React.useState<Contact[]>([]);
  const [items, setItems] = React.useState<InventoryItem[]>([]);
  const [invoiceIds, setInvoiceIds] = React.useState<Set<string>>(new Set());
  const [invoiceTemplates, setInvoiceTemplates] = React.useState<InvoiceTemplate[]>([]);
  const [invoiceOrder, setInvoiceOrder] = React.useState<SalesOrder | null>(null);
  const [invoiceTemplateId, setInvoiceTemplateId] = React.useState('');
  const [invoicing, setInvoicing] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [openCreate, setOpenCreate] = React.useState(false);
  const [selectedOrderForDocs, setSelectedOrderForDocs] = React.useState<SalesOrder | null>(null);
  const [deliveryOrder, setDeliveryOrder] = React.useState<SalesOrder | null>(null);
  const [form, setForm] = React.useState(emptyForm);
  // The draft being edited in the same dialog, or null when creating.
  const [editingOrder, setEditingOrder] = React.useState<SalesOrder | null>(null);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | SalesOrderStatus>('all');
  const locale = language === 'ar' ? 'ar' : 'en-US';
  type SalesTab = 'orders' | 'quotations' | 'returns' | 'services';
  const [tab, setTab] = React.useState<SalesTab>('orders');
  // Opening a quotation link (?tab=quotations) lands on that tab; switching keeps the URL shareable.
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const requested = new URLSearchParams(window.location.search).get('tab');
    if (requested === 'quotations' || requested === 'returns' || requested === 'services') setTab(requested);
  }, []);
  const selectTab = (value: SalesTab) => {
    setTab(value);
    const url = new URL(window.location.href);
    if (value === 'orders') url.searchParams.delete('tab'); else url.searchParams.set('tab', value);
    window.history.replaceState(null, '', url.toString());
  };

  const statusLabel = React.useCallback(
    (status: SalesOrderStatus) => {
      const keyByStatus: Record<SalesOrderStatus, string> = {
        Draft: 'sales.statusDraft',
        Confirmed: 'sales.statusConfirmed',
        Invoiced: 'sales.statusInvoiced',
        Cancelled: 'sales.statusCancelled',
      };
      return t(keyByStatus[status]);
    },
    [t],
  );

  const load = React.useCallback(async (opts?: { quiet?: boolean }) => {
    const quiet = opts?.quiet === true;
    if (!selectedCompany || !scopeKey) {
      setOrders([]);
      setClients([]);
      setItems([]);
      setInvoiceIds(new Set());
      setInvoiceTemplates([]);
      setLoading(false);
      return;
    }
    if (!quiet) setLoading(true);
    try {
      const ids = scopeKey.split(',');
      // Only the newest load lands: an answer for an earlier scope is dropped.
      const ticket = ++loadTicket.current;
      const [orderData, clientData, itemData, invoiceData, templateData] = await Promise.all([
        fanOut(ids, (id) => getSalesOrders(id)),
        fanOut(ids, (id) => getContacts(id, 'Client')),
        // With inventory off a company still sells its services (non-stock items behind sales).
        fanOut(ids, (id) => (skipOff('inventory')(id) ? getServices(id) : getInventoryItems(id))),
        fanOut(ids, (id) => getInvoices(id)),
        fanOut(ids, (id) => getInvoiceTemplates(id, 'invoice')),
      ]);
      if (ticket !== loadTicket.current) return;
      setOrders(orderData.rows);
      setMissing(orderData.missing);
      // A group's book: every company answers with the same clients, kept once.
      setClients(oncePerContact(clientData.rows));
      setItems(itemData.rows);
      setInvoiceIds(new Set(invoiceData.rows.map((invoice) => invoice.id)));
      setInvoiceTemplates(templateData.rows);
    } catch (error: any) {
      if (quiet) return;
      toast({
        variant: 'destructive',
        title: t('sales.unavailableTitle'),
        description: error?.message || t('sales.unavailableDescription'),
      });
    } finally {
      setLoading(false);
    }
  }, [selectedCompany, scopeKey, skipOff, toast]);

  // Colleagues' changes show up without reloading.
  useLiveRefresh(['sales-orders', 'quotations', 'deliveries', 'customer-returns', 'invoices', 'inventory-items', 'contacts'], () => load({ quiet: true }));

  React.useEffect(() => {
    load();
  }, [load]);

  const clientMap = React.useMemo(() => {
    const map = new Map<string, Contact>();
    clients.forEach((c: Contact) => {
      map.set(c.id, c);
      if (c.clientId) map.set(c.clientId, c);
    });
    return map;
  }, [clients]);
  const inventoryMap = React.useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

  const stats = React.useMemo(() => {
    const openOrders = orders.filter((order) => order.status === 'Draft' || order.status === 'Confirmed');
    return {
      openOrders: openOrders.length,
      // Per company currency: never added across currencies.
      confirmedValue: sumByCurrency(orders.filter((order) => order.status === 'Confirmed'),
        (order) => currencyOf(order.companyId), (order) => order.totalAmount, currencyOf(selectedCompany?.id ?? '')),
      invoicedValue: sumByCurrency(orders.filter((order) => order.status === 'Invoiced'),
        (order) => currencyOf(order.companyId), (order) => order.totalAmount, currencyOf(selectedCompany?.id ?? '')),
      cancelled: orders.filter((order) => order.status === 'Cancelled').length,
    };
  }, [orders, currencyOf, selectedCompany]);

  // The company the order form works on: the order's own when editing, else the chosen one.
  const formCompanyId = editingOrder?.companyId ?? createTarget.target;
  const formClients = React.useMemo(() => clients.filter((c) => bookOwnerOf(companies, c.companyId) === bookOwnerOf(companies, formCompanyId)), [clients, formCompanyId]);
  const formItems = React.useMemo(() => items.filter((i) => (i as { companyId?: string }).companyId === formCompanyId), [items, formCompanyId]);

  const estimatedTotal = React.useMemo(() => formItemsTotal(form.items), [form.items]);
  const estimatedDiscount = React.useMemo(() => formDiscountTotals(form.items), [form.items]);

  const filteredOrders = React.useMemo(() => {
    const query = search.trim().toLowerCase();
    return orders.filter((order) => {
      const clientName = clientMap.get(order.clientId)?.name || '';
      const matchesQuery =
        !query ||
        [order.orderNumber, clientName, order.notes || ''].some((value) =>
          value.toLowerCase().includes(query),
        ) ||
        order.items.some((item) =>
          [item.description, item.sku || ''].some((value) => value.toLowerCase().includes(query)),
        );
      const matchesStatus = statusFilter === 'all' || order.status === statusFilter;
      return matchesQuery && matchesStatus;
    });
  }, [clientMap, orders, search, statusFilter]);

  const resetForm = () => { setForm(emptyForm()); setEditingOrder(null); };

  const openEdit = (order: SalesOrder) => {
    setEditingOrder(order);
    setForm({
      contactId: order.contactId || clients.find((c) => c.clientId === order.clientId)?.id || order.clientId,
      orderDate: format(order.orderDate, 'yyyy-MM-dd'),
      expectedDate: order.expectedDate ? format(order.expectedDate, 'yyyy-MM-dd') : '',
      status: order.status,
      notes: order.notes || '',
      items: itemsToForm(order.items),
    });
    setOpenCreate(true);
  };

  const handleCreate = async () => {
    if (!formCompanyId) return;
    if (!form.contactId || !form.orderDate) {
      toast({ variant: 'destructive', title: t('sales.missingFieldsTitle'), description: t('sales.missingFieldsDescription') });
      return;
    }
    const selectedContact = clientMap.get(form.contactId);
    const clientId = selectedContact?.clientId || form.contactId;

    const preparedItems = prepareItems(form.items, inventoryMap);

    if (!preparedItems.length) {
      toast({ variant: 'destructive', title: t('sales.lineItemsRequiredTitle'), description: t('sales.lineItemsRequiredDescription') });
      return;
    }

    try {
      if (editingOrder) {
        await updateSalesOrder(editingOrder.id, {
          clientId,
          contactId: selectedContact ? form.contactId : null,
          orderDate: new Date(form.orderDate),
          expectedDate: form.expectedDate ? new Date(form.expectedDate) : null,
          notes: form.notes || null,
          items: preparedItems,
        });
      } else {
        await createSalesOrder(formCompanyId, {
          clientId,
          contactId: form.contactId,
          orderDate: new Date(form.orderDate),
          expectedDate: form.expectedDate ? new Date(form.expectedDate) : undefined,
          status: form.status,
          notes: form.notes || undefined,
          items: preparedItems,
        });
      }
      const wasEditing = Boolean(editingOrder);
      setOpenCreate(false);
      resetForm();
      await load();
      toast({ title: wasEditing ? t('sales.updatedOrderToast', 'Sales order updated') : t('sales.createdToast') });
    } catch (error: any) {
      toast({ variant: 'destructive', title: t('sales.createFailedTitle'), description: error?.message || t('sales.createFailedDescription') });
    }
  };

  const handleStatusUpdate = async (orderId: string, status: SalesOrderStatus) => {
    try {
      await updateSalesOrderStatus(orderId, status);
      await load();
      toast({
        title: t('sales.updatedToast'),
        description: interpolate(t('sales.updatedToastDescription'), { status: statusLabel(status) }),
      });
    } catch (error: any) {
      toast({ variant: 'destructive', title: t('sales.updateFailedTitle'), description: error?.message || t('sales.updateFailedDescription') });
    }
  };

  const openInvoiceDialog = (order: SalesOrder) => {
    setInvoiceTemplateId(chooseTemplateId(invoiceTemplates.filter((tpl) => (tpl as { companyId?: string }).companyId === order.companyId)));
    setInvoiceOrder(order);
  };

  const handleCreateInvoice = async () => {
    if (!invoiceOrder) return;
    setInvoicing(true);
    try {
      const invoice = await createInvoiceFromSalesOrder(invoiceOrder.id, {
        templateId: invoiceTemplateId || undefined,
      });
      await load();
      toast({
        title: t('sales.invoiceCreatedToast'),
        description: interpolate(t('sales.invoiceCreatedDescription'), {
          invoiceNumber: invoice.invoiceNumber,
          orderNumber: invoiceOrder.orderNumber,
        }),
      });
      setInvoiceOrder(null);
    } catch (error: any) {
      toast({ variant: 'destructive', title: t('sales.invoiceFailedTitle'), description: error?.message || t('sales.invoiceFailedDescription') });
    } finally {
      setInvoicing(false);
    }
  };

  if (!selectedCompany) {
    return (
      <SectionPageShell title={t('sales.title')} description={t('sales.emptySubtitle')}>
        <SectionEmptyState
          title={t('sales.emptyTitle')}
          description={t('sales.emptyDescription')}
        />
      </SectionPageShell>
    );
  }

  return (
    <SectionPageShell title={t('sales.title')} description={t('sales.subtitle')}>
      <Tabs value={tab} onValueChange={(value) => selectTab(value as SalesTab)}>
        <TabsList>
          <TabsTrigger value="orders">{t('sales.ordersTab')}</TabsTrigger>
          <TabsTrigger value="quotations">{t('quotes.tab')}</TabsTrigger>
          <TabsTrigger value="returns">{language === 'ar' ? 'المرتجعات' : 'Returns'}</TabsTrigger>
          <TabsTrigger value="services">{language === 'ar' ? 'الخدمات والأسعار' : 'Services & prices'}</TabsTrigger>
        </TabsList>
        <TabsContent value="services" className="mt-4">
          <ServicesPanel />
        </TabsContent>
        <TabsContent value="quotations" className="mt-4">
          <QuotationsPanel />
        </TabsContent>
        <TabsContent value="returns" className="mt-4">
          <PerCompany><ReturnsPanel /></PerCompany>
        </TabsContent>
        <TabsContent value="orders" className="mt-4 space-y-6">
      <div className="grid grid-cols-2 gap-3 md:gap-4 md:grid-cols-2 xl:grid-cols-4" data-tutorial="sales-metrics">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">{t('sales.openOrders')}</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{stats.openOrders}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">{t('sales.confirmedValue')}</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-blue-600 dark:text-blue-400"><CurrencyTotals totals={stats.confirmedValue} /></div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">{t('sales.invoicedValue')}</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400"><CurrencyTotals totals={stats.invoicedValue} /></div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">{t('sales.cancelled')}</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-red-600 dark:text-red-400">{stats.cancelled}</div></CardContent>
        </Card>
      </div>

      <SectionToolbar
        search={<Input data-tutorial="sales-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('sales.searchPlaceholder')} className="max-w-md" />}
        filters={(
          <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as 'all' | SalesOrderStatus)}>
            <SelectTrigger className="w-[180px]" data-tutorial="sales-status-filter"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('sales.allStatuses')}</SelectItem>
              <SelectItem value="Draft">{statusLabel('Draft')}</SelectItem>
              <SelectItem value="Confirmed">{statusLabel('Confirmed')}</SelectItem>
              <SelectItem value="Invoiced">{statusLabel('Invoiced')}</SelectItem>
              <SelectItem value="Cancelled">{statusLabel('Cancelled')}</SelectItem>
            </SelectContent>
          </Select>
        )}
        summary={interpolate(t('sales.showingSummary'), { shown: filteredOrders.length, total: orders.length })}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
          <CreateTargetSelect {...createTarget} />
          <Dialog open={openCreate} onOpenChange={(open) => { setOpenCreate(open); if (!open) resetForm(); }}>
            <DialogTrigger asChild>
              <Button disabled={!formClients.length} data-tutorial="sales-create-btn">
                <PlusCircle className="me-2 h-4 w-4" />
                {t('sales.newOrder')}
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-3xl">
              <DialogHeader>
                <DialogTitle>{editingOrder ? t('sales.editTitle', 'Edit sales order {{number}}', { number: editingOrder.orderNumber }) : t('sales.createTitle')}</DialogTitle>
                <DialogDescription>{t('sales.createDescription')}</DialogDescription>
              </DialogHeader>
              <div className="grid gap-3 py-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>{t('sales.orderNumber')}</Label>
                  <div className="flex h-10 items-center rounded-md border bg-muted/30 px-3 text-sm text-muted-foreground">{t('sales.autoGenerated')}</div>
                </div>
                <div className="space-y-1" data-tutorial="sales-form-client">
                  <Label>{t('sales.client')}</Label>
                  <Combobox
                    options={formClients.map((c: Contact) => ({ value: c.id, label: displayName(c, language), keywords: allNames(c) }))}
                    value={form.contactId}
                    onValueChange={(value) => setForm((prev) => ({ ...prev, contactId: value }))}
                    placeholder={t('sales.selectClient')}
                    searchPlaceholder={t('sales.selectClient')}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t('sales.orderDate')}</Label>
                  <Input type="date" value={form.orderDate} onChange={(event) => setForm((prev) => ({ ...prev, orderDate: event.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label data-tutorial="sales-form-expected">{t('sales.expectedDate')}</Label>
                  <Input type="date" value={form.expectedDate} onChange={(event) => setForm((prev) => ({ ...prev, expectedDate: event.target.value }))} />
                </div>
                {!editingOrder && <div className="space-y-1">
                  <Label data-tutorial="sales-form-status">{t('sales.initialStatus')}</Label>
                  <Select value={form.status} onValueChange={(value) => setForm((prev) => ({ ...prev, status: value as SalesOrderStatus }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Draft">{statusLabel('Draft')}</SelectItem>
                      <SelectItem value="Confirmed">{statusLabel('Confirmed')}</SelectItem>
                      <SelectItem value="Cancelled">{statusLabel('Cancelled')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>}
                <div className="space-y-1">
                  <Label>{t('sales.estimatedTotal')}</Label>
                  <div className="flex h-10 items-center rounded-md border px-3 text-sm">{amountIn(estimatedTotal, currencyOf(formCompanyId))}</div>
                  {estimatedDiscount.discount > 0 && (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {language === 'ar' ? 'قبل الخصم' : 'Before discount'} {amountIn(estimatedDiscount.gross, currencyOf(formCompanyId))}
                      {' · '}
                      {language === 'ar' ? 'الخصم' : 'Discount'} {amountIn(-estimatedDiscount.discount, currencyOf(formCompanyId))}
                    </p>
                  )}
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>{t('sales.notes')}</Label>
                  <Textarea value={form.notes} onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))} placeholder={t('sales.optionalNotes')} />
                </div>
              </div>

              <div className="min-w-0 overflow-x-auto">
                <SalesLineItemsEditor rows={form.items} onChange={(rows) => setForm((prev) => ({ ...prev, items: rows }))} inventory={formItems} currencyCode={currencyOf(formCompanyId)} />
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setOpenCreate(false)}>{t('common.cancel')}</Button>
                <Button onClick={handleCreate}>{editingOrder ? t('sales.saveChanges', 'Save changes') : t('sales.createOrder')}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          </div>
        )}
      />
      <MissingCompanies missing={missing} />

      <div className="overflow-x-auto rounded-lg border" data-tutorial="sales-table">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('sales.orderHash')}</TableHead>
              <TableHead>{t('sales.client')}</TableHead>
              <TableHead>{t('sales.dates')}</TableHead>
              <TableHead>{t('sales.items')}</TableHead>
              <TableHead className="text-end">{t('sales.total')}</TableHead>
              <TableHead>{t('sales.status')}</TableHead>
              <TableHead>{t('sales.invoice')}</TableHead>
              <TableHead className="text-end">{t('sales.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && (
              <TableRow><TableCell colSpan={8} className="h-24 text-center text-sm text-muted-foreground">{t('sales.loadingOrders')}</TableCell></TableRow>
            )}
            {!loading && filteredOrders.map((order) => (
              <TableRow key={order.id}>
                <TableCell className="font-medium">{order.orderNumber}<CompanyLabel companyId={order.companyId} /></TableCell>
                <TableCell>{clientMap.get(order.clientId)?.name || t('sales.unknownClient')}</TableCell>
                <TableCell>
                  <div className="text-sm">{formatDisplayDate(order.orderDate, locale)}</div>
                  <div className="text-xs text-muted-foreground">
                    {order.expectedDate
                      ? interpolate(t('sales.expectedPrefix'), { date: formatDisplayDate(order.expectedDate, locale) })
                      : t('sales.noExpectedDate')}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {order.items.slice(0, 3).map((item, index) => (
                      <Badge key={`${order.id}-${index}`} variant="outline">{item.description}</Badge>
                    ))}
                    {order.items.length > 3 && <Badge variant="outline">+{order.items.length - 3}</Badge>}
                  </div>
                </TableCell>
                <TableCell className="text-end">{amountIn(order.totalAmount, currencyOf(order.companyId))}</TableCell>
                <TableCell>
                  <Select value={order.status} onValueChange={(value) => handleStatusUpdate(order.id, value as SalesOrderStatus)} disabled={order.status === 'Invoiced'}>
                    <SelectTrigger className="w-[145px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Draft">{statusLabel('Draft')}</SelectItem>
                      <SelectItem value="Confirmed">{statusLabel('Confirmed')}</SelectItem>
                      <SelectItem value="Cancelled">{statusLabel('Cancelled')}</SelectItem>
                      <SelectItem value="Invoiced" disabled={!order.invoiceId}>{statusLabel('Invoiced')}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Badge variant="outline" className={`mt-2 block w-fit ${statusStyles[order.status]}`}>{statusLabel(order.status)}</Badge>
                  {order.fulfillmentStatus && order.fulfillmentStatus !== 'Unfulfilled' && (
                    <Badge
                      variant="outline"
                      className={`mt-1 block w-fit ${
                        order.fulfillmentStatus === 'Fulfilled'
                          ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30'
                          : 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30'
                      }`}
                    >
                      {order.fulfillmentStatus === 'Fulfilled'
                        ? t('sales.fulfilled')
                        : t('sales.partiallyFulfilled')}
                    </Badge>
                  )}
                </TableCell>
                <TableCell>
                  {order.invoiceId && invoiceIds.has(order.invoiceId) ? (
                    <a className="text-sm font-medium text-primary underline-offset-4 hover:underline" href="/finance">{t('sales.openInFinance')}</a>
                  ) : order.invoiceId ? (
                    <span className="text-sm text-muted-foreground">{t('sales.linked')}</span>
                  ) : (
                    <span className="text-sm text-muted-foreground">{t('sales.notInvoiced')}</span>
                  )}
                </TableCell>
                <TableCell className="text-end">
                  <div className="flex justify-end gap-2">
                    {canManage && order.status === 'Draft' && !order.invoiceId && (
                      <Button variant="outline" size="sm" onClick={() => openEdit(order)}>
                        <Pencil className="me-2 h-4 w-4" />{t('sales.edit', 'Edit')}
                      </Button>
                    )}
                    <Button variant="outline" size="sm" onClick={() => setSelectedOrderForDocs(order)}>{t('sales.docs')}</Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDeliveryOrder(order)}
                      disabled={order.status === 'Draft' || order.status === 'Cancelled'}
                      title={t('sales.manageDeliveries')}
                    >
                      <Truck className="me-2 h-4 w-4" />
                      {t('sales.deliveries')}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => openInvoiceDialog(order)} disabled={order.status !== 'Confirmed' || Boolean(order.invoiceId)}>
                      <FileText className="me-2 h-4 w-4" />
                      {t('sales.createInvoice')}
                    </Button>
                    {canDelete && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-muted-foreground hover:text-destructive"
                        aria-label={language === 'ar' ? 'حذف أمر البيع' : 'Delete sales order'}
                        title={language === 'ar' ? 'حذف أمر البيع' : 'Delete sales order'}
                        onClick={async () => {
                          if (!(await confirm({
                            title: t('sales.deleteTitle', 'Delete sales order?'),
                            description: t('sales.deleteDesc', 'Delete order {number}? This cannot be undone.').replace('{number}', order.orderNumber)
                              + (language === 'ar' ? ' أي تسليم لم يُشحن بعد يُحذف معه.' : ' Any delivery that has not shipped is deleted with it.'),
                            confirmText: t('common.delete'),
                            cancelText: t('common.cancel'),
                            destructive: true,
                          }))) return;
                          try {
                            await deleteSalesOrder(order.id);
                            await load();
                            toast({ title: t('sales.toastDeleted', 'Sales order deleted') });
                          } catch (error: any) {
                            toast({ variant: 'destructive', title: t('sales.toastDeleteFailed', 'Could not delete sales order'), description: error?.message });
                          }
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {!loading && filteredOrders.length === 0 && (
              <TableRow><TableCell colSpan={8} className="h-24 text-center text-sm text-muted-foreground">{t('sales.noMatches')}</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>

        </TabsContent>
      </Tabs>

      <DeliveryManagementDialog
        order={deliveryOrder}
        open={Boolean(deliveryOrder)}
        onOpenChange={(open) => { if (!open) setDeliveryOrder(null); }}
        onChanged={() => { load(); }}
      />

      <Dialog open={Boolean(invoiceOrder)} onOpenChange={(open) => { if (!open) setInvoiceOrder(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('sales.createInvoice')}</DialogTitle>
            <DialogDescription>
              {invoiceOrder
                ? `${invoiceOrder.orderNumber} — ${formatCurrency(invoiceOrder.totalAmount, currencyOf(invoiceOrder.companyId))}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>{t('finance.invoiceTemplate')}</Label>
            <Select value={invoiceTemplateId} onValueChange={setInvoiceTemplateId}>
              <SelectTrigger>
                <SelectValue placeholder={t('createInvoice.selectTemplate')} />
              </SelectTrigger>
              <SelectContent>
                {invoiceTemplates.filter((tpl) => (tpl as { companyId?: string }).companyId === invoiceOrder?.companyId).map((template) => (
                  <SelectItem key={template.id} value={template.id}>
                    {template.name}{template.isDefault ? ' (Default)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInvoiceOrder(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={handleCreateInvoice} disabled={invoicing || !invoiceTemplateId}>
              {invoicing ? t('common.loading') : t('sales.createInvoice')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(selectedOrderForDocs)} onOpenChange={(open) => !open && setSelectedOrderForDocs(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t('sales.supportTitle')}</DialogTitle>
            <DialogDescription>
              {interpolate(t('sales.supportDescription'), { orderNumber: selectedOrderForDocs?.orderNumber || '' })}
            </DialogDescription>
          </DialogHeader>
          {selectedOrderForDocs && (
            <RecordSupportPanel
              companyId={selectedOrderForDocs.companyId}
              entityType="sales_order"
              entityId={selectedOrderForDocs.id}
              title={t('sales.supportPanelTitle')}
            />
          )}
        </DialogContent>
      </Dialog>
    </SectionPageShell>
  );
}
