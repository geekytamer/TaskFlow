'use client';

import { bookOwnerOf, oncePerContact } from '@/lib/contact-book';
import { useCompanyScope } from '@/context/company-scope-context';
import { fanOut, type MissingCompany } from '@/lib/fan-out';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { sumByCurrency } from '@/lib/money-by-currency';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { CurrencyTotals } from '@/modules/groups/components/currency-totals';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { CreateTargetSelect, useCreateTarget } from '@/modules/groups/components/company-picker';
import { useCurrencyOf } from '@/modules/groups/hooks/use-currency-of';
import * as React from 'react';
import { format, startOfMonth } from 'date-fns';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useCompany } from '@/context/company-context';
import { useToast } from '@/hooks/use-toast';
import { useCompanyCurrency } from '@/lib/currency';
import type { PurchaseOrderPayableSummary } from '@/modules/finance/types';
import { SectionEmptyState } from '@/modules/operations/components/section-empty-state';
import { SectionPageShell } from '@/modules/operations/components/section-page-shell';
import { SectionToolbar } from '@/modules/operations/components/section-toolbar';
import { getPurchaseOrderPayables } from '@/services/financeService';
import {
  approvePurchaseOrder,
  createPurchaseOrder,
  getInventoryItems,
  getPurchaseOrders,
  getPurchaseReceipts,
  receivePurchaseOrder,
  rejectPurchaseOrder,
  updatePurchaseOrderStatus,
  updatePurchaseOrder,
  deletePurchaseOrder,
} from '@/services/operationsService';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { getContacts, type Contact } from '@/services/contactService';
import type {
  InventoryItem,
  PurchaseOrder,
  PurchaseOrderStatus,
  PurchaseReceipt,
} from '@/modules/operations/types';
import { PackageCheck, Pencil, ShoppingCart, Trash2 } from 'lucide-react';
import { RecordSupportPanel } from '@/modules/shared/components/record-support-panel';
import { useI18n } from '@/context/i18n-context';
import { usePermissions } from '@/context/permissions-context';
import { useLiveRefresh } from '@/lib/live';
import { displayName } from '@/lib/display-name';
import { ApprovalChip } from '@/modules/approvals/components/approval-chip';
import { useApprovalStatuses } from '@/modules/approvals/hooks/use-approval-statuses';

const statusStyles: Record<PurchaseOrderStatus, string> = {
  Draft: 'bg-muted text-foreground/80 border-border',
  Ordered: 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-500/30',
  'Partially Received': 'bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
  Received: 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
  Cancelled: 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/30',
};

type PurchaseItemForm = {
  inventoryItemId: string;
  /** A line's own text: free-text lines (from an RFQ), or a saved line whose item was archived since. */
  description?: string;
  sku?: string;
  quantity: string;
  unitCost: string;
};

type PurchaseForm = {
  contactId: string;
  orderDate: string;
  expectedDate: string;
  status: PurchaseOrderStatus;
  notes: string;
  items: PurchaseItemForm[];
};

type ReceiptState = {
  open: boolean;
  order?: PurchaseOrder;
  notes: string;
  quantities: Record<number, string>;
  /** Optional batch capture per line — records an InventoryLot on receipt. */
  lots: Record<number, { lotNumber: string; expiryDate: string }>;
};

const emptyPurchaseForm = (): PurchaseForm => ({
  contactId: '',
  orderDate: format(new Date(), 'yyyy-MM-dd'),
  expectedDate: format(new Date(Date.now() + 1000 * 60 * 60 * 24 * 14), 'yyyy-MM-dd'),
  status: 'Draft',
  notes: '',
  items: [{ inventoryItemId: '', quantity: '1', unitCost: '0' }],
});

export function PurchasesPage() {
  const { selectedCompany, companies } = useCompany();
  const { can } = usePermissions();
  const { accessOf } = useCompanyAccess();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { amountIn } = useCompanyCurrency();
  // A group shown whole: every company's orders; the form works on one company.
  const { companyIds, inTree } = useCompanyScope();
  // Each order is worked on in its own company: its buttons follow the person's rights there.
  const canIn = (companyId: string, key: string) => (inTree ? accessOf(companyId).can(key) : can(key));
  const scopeKey = companyIds.join(',');
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const createTarget = useCreateTarget('purchasing.create');
  const currencyOf = useCurrencyOf();
  const loadTicket = React.useRef(0);
  const skipOff = useModuleSkip();
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [orders, setOrders] = React.useState<PurchaseOrder[]>([]);
  const approvalStatus = useApprovalStatuses('purchase_order', orders);
  const [items, setItems] = React.useState<InventoryItem[]>([]);
  const [suppliers, setSuppliers] = React.useState<Contact[]>([]);
  const [receipts, setReceipts] = React.useState<PurchaseReceipt[]>([]);
  const [payables, setPayables] = React.useState<PurchaseOrderPayableSummary[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [openCreate, setOpenCreate] = React.useState(false);
  const [selectedOrderForDocs, setSelectedOrderForDocs] = React.useState<PurchaseOrder | null>(null);
  const [form, setForm] = React.useState<PurchaseForm>(emptyPurchaseForm);
  // The draft being edited in the same dialog, or null when creating.
  const [editingOrder, setEditingOrder] = React.useState<PurchaseOrder | null>(null);
  // Deep link from elsewhere (e.g. an unbilled payable in Finance) arrives as
  // ?q=PO-1003, so the order it names is the one on screen.
  const [search, setSearch] = React.useState(() =>
    typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('q') || '',
  );
  const [statusFilter, setStatusFilter] = React.useState<'all' | PurchaseOrderStatus>('all');
  const [receiptState, setReceiptState] = React.useState<ReceiptState>({
    open: false,
    notes: '',
    quantities: {},
    lots: {},
  });

  const load = React.useCallback(async (opts?: { quiet?: boolean }) => {
    const quiet = opts?.quiet === true;
    if (!selectedCompany || !scopeKey) {
      setOrders([]);
      setItems([]);
      setSuppliers([]);
      setReceipts([]);
      setPayables([]);
      setLoading(false);
      return;
    }
    if (!quiet) setLoading(true);
    try {
      const ids = scopeKey.split(',');
      // Only the newest load lands: an answer for an earlier scope is dropped.
      const ticket = ++loadTicket.current;
      // Each company answers for itself; one with inventory or contacts off just has none.
      const [orderData, itemData, supplierData, receiptData, payableData] = await Promise.all([
        fanOut(ids, (id) => getPurchaseOrders(id)),
        fanOut(ids, (id) => getInventoryItems(id), { skip: skipOff('inventory') }),
        fanOut(ids, (id) => getContacts(id, 'Vendor'), { skip: skipOff('contacts') }),
        fanOut(ids, (id) => getPurchaseReceipts(id)),
        fanOut(ids, (id) => getPurchaseOrderPayables(id)),
      ]);
      if (ticket !== loadTicket.current) return;
      setOrders(orderData.rows);
      setMissing(orderData.missing);
      setItems(itemData.rows);
      // A group's book: every company answers with the same suppliers, kept once.
      setSuppliers(oncePerContact(supplierData.rows));
      setReceipts(receiptData.rows);
      setPayables(payableData.rows);
    } catch (error: any) {
      if (quiet) return;
      toast({
        variant: 'destructive',
        title: tr('Purchases unavailable', 'المشتريات غير متاحة'),
        description: error?.message || tr('Could not load purchase orders.', 'تعذّر تحميل أوامر الشراء.'),
      });
    } finally {
      setLoading(false);
    }
  }, [selectedCompany, scopeKey, skipOff, toast]);

  // Colleagues' changes show up without reloading.
  useLiveRefresh(['purchase-orders', 'purchase-receipts', 'purchase-requisitions', 'rfqs', 'vendor-bills', 'bill-matches', 'payables', 'inventory-items', 'contacts'], () => load({ quiet: true }));

  React.useEffect(() => {
    load();
  }, [load]);

  const inventoryMap = React.useMemo(() => {
    const map = new Map<string, InventoryItem>();
    items.forEach((item) => map.set(item.id, item));
    return map;
  }, [items]);

  const supplierMap = React.useMemo(() => {
    const map = new Map<string, Contact>();
    suppliers.forEach((c: Contact) => {
      map.set(c.id, c);
      if (c.supplierId) map.set(c.supplierId, c);
    });
    return map;
  }, [suppliers]);

  const receiptTotalsByOrder = React.useMemo(() => {
    const map = new Map<string, Map<number, number>>();
    receipts.forEach((receipt) => {
      const orderMap = map.get(receipt.purchaseOrderId) || new Map<number, number>();
      receipt.items.forEach((item) => {
        orderMap.set(
          item.lineIndex,
          Number(((orderMap.get(item.lineIndex) || 0) + item.quantity).toFixed(4)),
        );
      });
      map.set(receipt.purchaseOrderId, orderMap);
    });
    return map;
  }, [receipts]);

  const payableMap = React.useMemo(() => {
    const map = new Map<string, PurchaseOrderPayableSummary>();
    payables.forEach((summary) => map.set(summary.purchaseOrderId, summary));
    return map;
  }, [payables]);

  const stats = React.useMemo(() => {
    const openOrders = orders.filter(
      (order) =>
        order.status === 'Draft'
        || order.status === 'Ordered'
        || order.status === 'Partially Received',
    );
    // Per company currency: never added across currencies.
    const home = currencyOf(selectedCompany?.id ?? '');
    const orderedSpend = sumByCurrency(openOrders, (order) => currencyOf(order.companyId), (order) => order.totalAmount, home);
    const awaitingReceiptUnits = orders.reduce((sum, order) => {
      if (order.status === 'Received' || order.status === 'Cancelled') {
        return sum;
      }
      const lineTotals = receiptTotalsByOrder.get(order.id) || new Map<number, number>();
      const remainingUnits = order.items.reduce(
        (itemSum, item, lineIndex) =>
          itemSum + Math.max(0, item.quantity - (lineTotals.get(lineIndex) || 0)),
        0,
      );
      return sum + remainingUnits;
    }, 0);
    const monthStart = startOfMonth(new Date());
    const receivedThisMonth = receipts.filter((receipt) => receipt.receivedAt >= monthStart).length;
    const unbilledValue = sumByCurrency(payables as Array<PurchaseOrderPayableSummary & { companyId: string }>,
      (summary) => currencyOf(summary.companyId), (summary) => summary.remainingToBill, home);

    return {
      openOrders: openOrders.length,
      orderedSpend,
      awaitingReceiptUnits,
      receivedThisMonth,
      unbilledValue,
    };
  }, [orders, payables, receiptTotalsByOrder, receipts, currencyOf, selectedCompany]);

  // The company the order form works on: the order's own when editing, else the chosen one.
  const formCompanyId = editingOrder?.companyId ?? createTarget.target;
  const formItems = React.useMemo(() => items.filter((i) => (i as { companyId?: string }).companyId === formCompanyId), [items, formCompanyId]);
  const formSuppliers = React.useMemo(() => suppliers.filter((c) => bookOwnerOf(companies, c.companyId) === bookOwnerOf(companies, formCompanyId)), [suppliers, formCompanyId]);

  const orderReceiptProgress = React.useMemo(() => {
    const map = new Map<string, { receivedUnits: number; totalUnits: number; remainingUnits: number }>();
    orders.forEach((order) => {
      const lineTotals = receiptTotalsByOrder.get(order.id) || new Map<number, number>();
      const totalUnits = order.items.reduce((sum, item) => sum + item.quantity, 0);
      const receivedUnits = order.items.reduce(
        (sum, _item, lineIndex) => sum + (lineTotals.get(lineIndex) || 0),
        0,
      );
      map.set(order.id, {
        totalUnits,
        receivedUnits,
        remainingUnits: Number((totalUnits - receivedUnits).toFixed(4)),
      });
    });
    return map;
  }, [orders, receiptTotalsByOrder]);

  const statusLabel = (status: PurchaseOrderStatus) =>
    tr(status, ({
      'Draft': 'مسودة',
      'Ordered': 'تم الطلب',
      'Partially Received': 'مستلَم جزئيًا',
      'Received': 'مستلَم',
      'Cancelled': 'ملغى',
    } as Record<PurchaseOrderStatus, string>)[status]);

  const resetForm = () => { setForm(emptyPurchaseForm()); setEditingOrder(null); };

  const openEdit = (order: PurchaseOrder) => {
    setEditingOrder(order);
    setForm({
      contactId: order.contactId || [...supplierMap.values()].find((c) => c.supplierId === order.supplierId || c.id === order.supplierId)?.id || order.supplierId || '',
      orderDate: format(order.orderDate, 'yyyy-MM-dd'),
      expectedDate: order.expectedDate ? format(order.expectedDate, 'yyyy-MM-dd') : '',
      status: order.status,
      notes: order.notes || '',
      items: order.items.map((line) => ({
        inventoryItemId: line.inventoryItemId || '',
        description: line.description,
        sku: line.sku,
        quantity: String(line.quantity),
        unitCost: String(line.unitCost),
      })),
    });
    setOpenCreate(true);
  };

  const updateItemRow = (index: number, updates: Partial<PurchaseItemForm>) => {
    setForm((prev) => ({
      ...prev,
      items: prev.items.map((item, itemIndex) => (itemIndex === index ? { ...item, ...updates } : item)),
    }));
  };

  const addItemRow = () => {
    setForm((prev) => ({
      ...prev,
      items: [...prev.items, { inventoryItemId: '', quantity: '1', unitCost: '0' }],
    }));
  };

  const removeItemRow = (index: number) => {
    setForm((prev) => ({
      ...prev,
      items: prev.items.filter((_, itemIndex) => itemIndex !== index),
    }));
  };

  const estimatedTotal = React.useMemo(
    () =>
      form.items.reduce(
        (sum, item) => sum + Number(item.quantity || 0) * Number(item.unitCost || 0),
        0,
      ),
    [form.items],
  );

  const filteredOrders = React.useMemo(() => {
    const query = search.trim().toLowerCase();
    return orders.filter((order) => {
      const matchesQuery =
        !query ||
        [order.orderNumber, order.supplierName, order.notes || ''].some((value) =>
          value.toLowerCase().includes(query),
        ) ||
        order.items.some((item) =>
          [item.description, item.sku || ''].some((value) => value.toLowerCase().includes(query)),
        );
      const matchesStatus = statusFilter === 'all' || order.status === statusFilter;
      return matchesQuery && matchesStatus;
    });
  }, [orders, search, statusFilter]);

  const handleCreate = async () => {
    if (!formCompanyId) return;
    if (!form.contactId || !form.orderDate) {
      toast({
        variant: 'destructive',
        title: tr('Missing required fields', 'حقول مطلوبة ناقصة'),
        description: tr('Supplier and order date are required.', 'المورّد وتاريخ الطلب مطلوبان.'),
      });
      return;
    }
    const selectedContact = supplierMap.get(form.contactId);
    const supplierId = selectedContact?.supplierId || form.contactId;

    const preparedItems = form.items
      .map((item) => {
        const inventoryItem = inventoryMap.get(item.inventoryItemId);
        if (!inventoryItem) {
          // Free-text lines (from an RFQ) are kept as they are.
          const description = item.description?.trim();
          const quantity = Number(item.quantity || 0);
          const unitCost = Number(item.unitCost || 0);
          if (!description || !(quantity > 0)) return null;
          return { inventoryItemId: item.inventoryItemId || undefined, sku: item.sku, description, quantity, unitCost, lineTotal: quantity * unitCost };
        }
        const quantity = Number(item.quantity || 0);
        const unitCost = Number(item.unitCost || inventoryItem.unitCost || 0);

        return {
          inventoryItemId: inventoryItem.id,
          sku: inventoryItem.sku,
          // The item's name in the reader's language (two-language names).
          description: displayName(inventoryItem, language),
          quantity,
          unitCost,
          lineTotal: quantity * unitCost,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    if (!preparedItems.length) {
      toast({
        variant: 'destructive',
        title: tr('Line items required', 'بنود مطلوبة'),
        description: tr('Select at least one inventory item for this purchase order.', 'اختر صنف مخزون واحدًا على الأقل لأمر الشراء هذا.'),
      });
      return;
    }

    try {
      const wasEditing = Boolean(editingOrder);
      if (editingOrder) {
        const updated = await updatePurchaseOrder(editingOrder.id, {
          supplierId,
          orderDate: new Date(form.orderDate),
          expectedDate: form.expectedDate ? new Date(form.expectedDate) : null,
          notes: form.notes || null,
          items: preparedItems as any,
        });
        if (updated.approvalStatus === 'pending' && editingOrder.approvalStatus !== 'pending') {
          toast({ title: tr('Sent for approval again', 'أُرسل للموافقة مجددًا'), description: tr('The new total needs approval before it can be ordered.', 'يحتاج الإجمالي الجديد إلى موافقة قبل الطلب.') });
        }
      } else {
        await createPurchaseOrder(formCompanyId, {
          supplierId,
          contactId: form.contactId,
          orderDate: new Date(form.orderDate),
          expectedDate: form.expectedDate ? new Date(form.expectedDate) : undefined,
          status: form.status,
          notes: form.notes || undefined,
          items: preparedItems as any,
        });
      }
      setOpenCreate(false);
      resetForm();
      await load();
      toast({ title: wasEditing ? tr('Purchase order updated', 'تم تحديث أمر الشراء') : tr('Purchase order created', 'تم إنشاء أمر الشراء') });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: tr('Create failed', 'فشل الإنشاء'),
        description: error?.message || tr('Could not create purchase order.', 'تعذّر إنشاء أمر الشراء.'),
      });
    }
  };

  const handleStatusUpdate = async (orderId: string, status: PurchaseOrderStatus) => {
    try {
      await updatePurchaseOrderStatus(orderId, status);
      await load();
      toast({
        title: tr('Purchase order updated', 'تم تحديث أمر الشراء'),
        description: tr(`Order moved to ${status}.`, `تم نقل الطلب إلى ${statusLabel(status)}.`),
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: tr('Update failed', 'فشل التحديث'),
        description: error?.message || tr('Could not update purchase order status.', 'تعذّر تحديث حالة أمر الشراء.'),
      });
    }
  };

  const handleApprove = async (orderId: string) => {
    try {
      await approvePurchaseOrder(orderId);
      await load();
      toast({ title: tr('Purchase order approved', 'تمت الموافقة على أمر الشراء') });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: tr('Approval failed', 'فشلت الموافقة'),
        description: error?.message || tr('Could not approve purchase order.', 'تعذّرت الموافقة على أمر الشراء.'),
      });
    }
  };

  // Rejecting asks for an optional reason in a dialog; Cancel leaves the order as it was.
  const [rejectingOrder, setRejectingOrder] = React.useState<PurchaseOrder | null>(null);
  const [rejectReason, setRejectReason] = React.useState('');
  const [rejecting, setRejecting] = React.useState(false);
  const handleReject = (orderId: string) => {
    const order = orders.find((o) => o.id === orderId);
    if (!order) return;
    setRejectReason('');
    setRejectingOrder(order);
  };
  const confirmReject = async () => {
    if (!rejectingOrder) return;
    setRejecting(true);
    try {
      await rejectPurchaseOrder(rejectingOrder.id, rejectReason.trim() || undefined);
      setRejectingOrder(null);
      await load();
      toast({ title: tr('Purchase order rejected', 'تم رفض أمر الشراء') });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: tr('Rejection failed', 'فشل الرفض'),
        description: error?.message || tr('Could not reject purchase order.', 'تعذّر رفض أمر الشراء.'),
      });
    } finally {
      setRejecting(false);
    }
  };

  const openReceiveDialog = (order: PurchaseOrder) => {
    const lineTotals = receiptTotalsByOrder.get(order.id) || new Map<number, number>();
    const quantities: Record<number, string> = {};
    order.items.forEach((item, lineIndex) => {
      const remaining = Number((item.quantity - (lineTotals.get(lineIndex) || 0)).toFixed(4));
      if (remaining > 0.0001) {
        quantities[lineIndex] = String(remaining);
      }
    });
    setReceiptState({
      open: true,
      order,
      notes: '',
      quantities,
      lots: {},
    });
  };

  const handleReceive = async () => {
    const order = receiptState.order;
    if (!order) return;
    const receiptItems = Object.entries(receiptState.quantities)
      .map(([lineIndex, quantity]) => {
        const idx = Number(lineIndex);
        const lot = receiptState.lots[idx];
        return {
          lineIndex: idx,
          quantity: Number(quantity || 0),
          lotNumber: lot?.lotNumber?.trim() || undefined,
          expiryDate: lot?.expiryDate || undefined,
        };
      })
      .filter((item) => Number.isFinite(item.quantity) && item.quantity > 0);

    if (!receiptItems.length) {
      toast({
        variant: 'destructive',
        title: tr('Receipt quantities required', 'كميات الاستلام مطلوبة'),
        description: tr('Enter at least one positive quantity to receive.', 'أدخل كمية موجبة واحدة على الأقل للاستلام.'),
      });
      return;
    }

    try {
      await receivePurchaseOrder(order.id, {
        notes: receiptState.notes || undefined,
        items: receiptItems,
      });
      setReceiptState({ open: false, notes: '', quantities: {}, lots: {} });
      await load();
      toast({ title: tr('Receipt recorded', 'تم تسجيل الاستلام') });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: tr('Receipt failed', 'فشل الاستلام'),
        description: error?.message || tr('Could not receive this purchase order.', 'تعذّر استلام أمر الشراء هذا.'),
      });
    }
  };

  if (!selectedCompany) {
    return (
      <SectionPageShell
        title={tr('Purchases', 'المشتريات')}
        description={tr('Manage procurement orders, receiving, and supplier-linked billable exposure.', 'إدارة أوامر التوريد والاستلام والمبالغ القابلة للفوترة المرتبطة بالموردين.')}
      >
        <SectionEmptyState
          title={tr('Choose a company to continue', 'اختر شركة للمتابعة')}
          description={tr('Purchase orders are company-specific. Switch into a company first to create orders, receive stock, and track unbilled PO value.', 'أوامر الشراء خاصة بكل شركة. انتقل إلى شركة أولًا لإنشاء الأوامر واستلام المخزون وتتبّع قيمة أوامر الشراء غير المفوترة.')}
        />
      </SectionPageShell>
    );
  }

  return (
    <SectionPageShell
      title={tr('Purchases', 'المشتريات')}
      description={tr('Manage procurement orders and receive stock directly into inventory.', 'إدارة أوامر التوريد واستلام المخزون مباشرةً في المستودع.')}
    >
      <div className="grid grid-cols-2 gap-3 md:gap-4 md:grid-cols-2 xl:grid-cols-5" data-tutorial="purchases-metrics">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">{tr('Open Orders', 'الأوامر المفتوحة')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.openOrders}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">{tr('Ordered Spend', 'قيمة الطلبات')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold"><CurrencyTotals totals={stats.orderedSpend} /></div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">{tr('Awaiting Receipt', 'بانتظار الاستلام')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">{stats.awaitingReceiptUnits}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">{tr('Received This Month', 'المستلَم هذا الشهر')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{stats.receivedThisMonth}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">{tr('Unbilled PO Value', 'قيمة أوامر الشراء غير المفوترة')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-600 dark:text-amber-400"><CurrencyTotals totals={stats.unbilledValue} /></div>
          </CardContent>
        </Card>
      </div>

      <SectionToolbar
        search={(
          <Input
            data-tutorial="purchases-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={tr('Search by order number, supplier, note, or item', 'البحث برقم الأمر أو المورّد أو الملاحظة أو الصنف')}
            className="max-w-md"
          />
        )}
        filters={(
          <Select
            value={statusFilter}
            onValueChange={(value) => setStatusFilter(value as 'all' | PurchaseOrderStatus)}
          >
            <SelectTrigger className="w-[180px]" data-tutorial="purchases-status-filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr('All statuses', 'جميع الحالات')}</SelectItem>
              <SelectItem value="Draft">{tr('Draft', 'مسودة')}</SelectItem>
              <SelectItem value="Ordered">{tr('Ordered', 'تم الطلب')}</SelectItem>
              <SelectItem value="Partially Received">{tr('Partially Received', 'مستلَم جزئيًا')}</SelectItem>
              <SelectItem value="Received">{tr('Received', 'مستلَم')}</SelectItem>
              <SelectItem value="Cancelled">{tr('Cancelled', 'ملغى')}</SelectItem>
            </SelectContent>
          </Select>
        )}
        summary={tr(`Showing ${filteredOrders.length} of ${orders.length} orders`, `عرض ${filteredOrders.length} من ${orders.length} أمرًا`)}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
          <CreateTargetSelect {...createTarget} />
          <Dialog
          open={openCreate}
          onOpenChange={(open) => {
            setOpenCreate(open);
            if (!open) resetForm();
          }}
        >
          <DialogTrigger asChild>
            <Button disabled={!formItems.length} data-tutorial="purchases-create-btn">
              <ShoppingCart className="me-2 h-4 w-4" />
              {tr('New Purchase Order', 'أمر شراء جديد')}
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>
                {editingOrder
                  ? tr(`Edit purchase order ${editingOrder.orderNumber}`, `تعديل أمر الشراء ${editingOrder.orderNumber}`)
                  : tr('Create Purchase Order', 'إنشاء أمر شراء')}
              </DialogTitle>
              <DialogDescription>
                {tr('Build a purchase order from inventory items and receive stock when the shipment arrives.', 'أنشئ أمر شراء من أصناف المخزون واستلم البضاعة عند وصول الشحنة.')}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 py-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{tr('Order Number', 'رقم الأمر')}</Label>
                <div className="flex h-10 items-center rounded-md border bg-muted/30 px-3 text-sm text-muted-foreground">
                  {tr('Auto-generated when saved', 'يُنشأ تلقائيًا عند الحفظ')}
                </div>
              </div>
                <div className="space-y-1">
                  <Label data-tutorial="purchases-form-supplier">{tr('Supplier', 'المورّد')}</Label>
                  <Combobox
                    options={formSuppliers.map((c: Contact) => ({ value: c.id, label: c.name }))}
                    value={form.contactId}
                    onValueChange={(value) => setForm((prev) => ({ ...prev, contactId: value }))}
                    placeholder={tr('Select supplier', 'اختر المورّد')}
                    searchPlaceholder={tr('Select supplier', 'اختر المورّد')}
                  />
                </div>
              <div className="space-y-1">
                <Label>{tr('Order Date', 'تاريخ الطلب')}</Label>
                <Input
                  type="date"
                  value={form.orderDate}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, orderDate: event.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label data-tutorial="purchases-form-expected">{tr('Expected Date', 'التاريخ المتوقع')}</Label>
                <Input
                  type="date"
                  value={form.expectedDate}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, expectedDate: event.target.value }))
                  }
                />
              </div>
              {!editingOrder && <div className="space-y-1">
                <Label data-tutorial="purchases-form-status">{tr('Initial Status', 'الحالة الأولية')}</Label>
                <Select
                  value={form.status}
                  onValueChange={(value) =>
                    setForm((prev) => ({ ...prev, status: value as PurchaseOrderStatus }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Draft">{tr('Draft', 'مسودة')}</SelectItem>
                    <SelectItem value="Ordered">{tr('Ordered', 'تم الطلب')}</SelectItem>
                    <SelectItem value="Received">{tr('Received', 'مستلَم')}</SelectItem>
                    <SelectItem value="Cancelled">{tr('Cancelled', 'ملغى')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>}
              <div className="space-y-1">
                <Label>{tr('Estimated Total', 'الإجمالي التقديري')}</Label>
                <div className="flex h-10 items-center rounded-md border px-3 text-sm">
                  {amountIn(estimatedTotal, currencyOf(formCompanyId))}
                </div>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>{tr('Notes', 'ملاحظات')}</Label>
                <Textarea
                  value={form.notes}
                  onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))}
                  placeholder={tr('Optional purchasing notes', 'ملاحظات شراء اختيارية')}
                />
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label>{tr('Line Items', 'البنود')}</Label>
                <Button type="button" variant="outline" size="sm" onClick={addItemRow}>
                  {tr('Add Line', 'إضافة بند')}
                </Button>
              </div>
              {form.items.map((item, index) => (
                <div key={index} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
                  {item.description !== undefined && (!item.inventoryItemId || !inventoryMap.has(item.inventoryItemId)) ? (
                    <div className="space-y-1">
                      <Label>{tr('Description', 'الوصف')}</Label>
                      <Input dir="auto" value={item.description} onChange={(e) => updateItemRow(index, { description: e.target.value })} />
                    </div>
                  ) : (
                  <div className="space-y-1">
                    <Label>{tr('Inventory Item', 'صنف المخزون')}</Label>
                    <Select
                      value={item.inventoryItemId}
                      onValueChange={(value) => {
                        const selectedItem = inventoryMap.get(value);
                        updateItemRow(index, {
                          inventoryItemId: value,
                          unitCost: String(selectedItem?.unitCost ?? 0),
                        });
                        if (!form.contactId && selectedItem?.preferredSupplierId) {
                          const preferredContact = supplierMap.get(selectedItem.preferredSupplierId);
                          if (preferredContact) {
                            setForm((prev) => ({ ...prev, contactId: preferredContact.id }));
                          }
                        }
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={tr('Select item', 'اختر صنفًا')} />
                      </SelectTrigger>
                      <SelectContent>
                        {formItems.map((inventoryItem) => (
                          <SelectItem key={inventoryItem.id} value={inventoryItem.id}>
                            {inventoryItem.sku}-{displayName(inventoryItem, language)}-{inventoryItem.barcode || tr('No Barcode', 'بدون باركود')}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  )}
                  <div className="space-y-1">
                    <Label>{tr('Quantity', 'الكمية')}</Label>
                    <Input
                      type="number"
                      min="1"
                      value={item.quantity}
                      onChange={(event) => updateItemRow(index, { quantity: event.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{tr('Unit Cost', 'تكلفة الوحدة')}</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={item.unitCost}
                      onChange={(event) => updateItemRow(index, { unitCost: event.target.value })}
                    />
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="min-w-20 text-sm text-muted-foreground">
                      {amountIn(Number(item.quantity || 0) * Number(item.unitCost || 0), currencyOf(formCompanyId))}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeItemRow(index)}
                      disabled={form.items.length === 1}
                    >
                      {tr('Remove', 'إزالة')}
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setOpenCreate(false)}>
                {tr('Cancel', 'إلغاء')}
              </Button>
            <Button onClick={handleCreate}>{editingOrder ? tr('Save changes', 'حفظ التغييرات') : tr('Create Order', 'إنشاء الأمر')}</Button>
          </DialogFooter>
        </DialogContent>
          </Dialog>
          </div>
        )}
      />
      <MissingCompanies missing={missing} />

      <Dialog
        open={receiptState.open}
        onOpenChange={(open) =>
          setReceiptState((prev) => (open ? prev : { open: false, notes: '', quantities: {}, lots: {} }))
        }
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{tr('Receive Purchase Order', 'استلام أمر الشراء')}</DialogTitle>
            <DialogDescription>
              {tr('Record a full or partial receipt. Only remaining quantities are shown. Add a lot number and expiry date to track the batch for FEFO and expiry alerts.', 'سجّل استلامًا كاملًا أو جزئيًا. تُعرض الكميات المتبقية فقط. أضف رقم الدفعة وتاريخ الانتهاء لتتبّع الدفعة وفق نظام FEFO وتنبيهات الانتهاء.')}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[65vh] space-y-3 overflow-y-auto py-2">
            {receiptState.order?.items.map((item, lineIndex) => {
              const progress =
                receiptTotalsByOrder.get(receiptState.order?.id || '') || new Map<number, number>();
              const received = progress.get(lineIndex) || 0;
              const remaining = Number((item.quantity - received).toFixed(4));
              if (remaining <= 0.0001) return null;
              return (
                <div
                  key={lineIndex}
                  className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[2fr_1fr_1fr]"
                >
                  <div>
                    <div className="font-medium">{item.description}</div>
                    <div className="text-xs text-muted-foreground">
                      {tr('Ordered', 'مطلوب')} {item.quantity} • {tr('Received', 'مستلَم')} {received} • {tr('Remaining', 'متبقٍ')} {remaining}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label>{tr('Receive Qty', 'كمية الاستلام')}</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={receiptState.quantities[lineIndex] ?? ''}
                      onChange={(event) =>
                        setReceiptState((prev) => ({
                          ...prev,
                          quantities: {
                            ...prev.quantities,
                            [lineIndex]: event.target.value,
                          },
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{tr('Unit Cost', 'تكلفة الوحدة')}</Label>
                    <div className="flex h-10 items-center rounded-md border px-3 text-sm">
                      {amountIn(item.unitCost, currencyOf(receiptState.order?.companyId ?? ''))}
                    </div>
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label>{tr('Lot / Batch No. (optional)', 'رقم الدفعة (اختياري)')}</Label>
                    <Input
                      placeholder={tr('Leave blank to skip batch tracking', 'اتركه فارغًا لتجاوز تتبّع الدفعات')}
                      value={receiptState.lots[lineIndex]?.lotNumber ?? ''}
                      onChange={(event) =>
                        setReceiptState((prev) => ({
                          ...prev,
                          lots: {
                            ...prev.lots,
                            [lineIndex]: {
                              lotNumber: event.target.value,
                              expiryDate: prev.lots[lineIndex]?.expiryDate ?? '',
                            },
                          },
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{tr('Expiry Date', 'تاريخ الانتهاء')}</Label>
                    <Input
                      type="date"
                      value={receiptState.lots[lineIndex]?.expiryDate ?? ''}
                      onChange={(event) =>
                        setReceiptState((prev) => ({
                          ...prev,
                          lots: {
                            ...prev.lots,
                            [lineIndex]: {
                              lotNumber: prev.lots[lineIndex]?.lotNumber ?? '',
                              expiryDate: event.target.value,
                            },
                          },
                        }))
                      }
                    />
                  </div>
                </div>
              );
            })}
            <div className="space-y-1">
              <Label>{tr('Notes', 'ملاحظات')}</Label>
              <Textarea
                value={receiptState.notes}
                onChange={(event) =>
                  setReceiptState((prev) => ({ ...prev, notes: event.target.value }))
                }
                placeholder={tr('Packing slip, partial shipment, damaged carton...', 'إشعار التعبئة، شحنة جزئية، صندوق تالف...')}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setReceiptState({ open: false, notes: '', quantities: {}, lots: {} })}
            >
              {tr('Cancel', 'إلغاء')}
            </Button>
            <Button onClick={handleReceive}>
              <PackageCheck className="me-2 h-4 w-4" />
              {tr('Record Receipt', 'تسجيل الاستلام')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {!items.length && !loading && (
        <SectionEmptyState
          title={tr('Inventory items are required first', 'يجب توفّر أصناف المخزون أولًا')}
          description={tr('Purchase orders are linked to tracked stock items so receipts can update inventory automatically. Create inventory items before opening new POs.', 'ترتبط أوامر الشراء بأصناف المخزون المتتبَّعة حتى يحدّث الاستلام المخزون تلقائيًا. أنشئ أصناف المخزون قبل فتح أوامر شراء جديدة.')}
        />
      )}

      <div className="overflow-x-auto rounded-lg border" data-tutorial="purchases-table">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{tr('Order #', 'رقم الأمر')}</TableHead>
              <TableHead>{tr('Supplier', 'المورّد')}</TableHead>
              <TableHead>{tr('Dates', 'التواريخ')}</TableHead>
              <TableHead>{tr('Items', 'الأصناف')}</TableHead>
              <TableHead className="text-end">{tr('Total', 'الإجمالي')}</TableHead>
              <TableHead>{tr('Payables', 'الذمم الدائنة')}</TableHead>
              <TableHead>{tr('Status', 'الحالة')}</TableHead>
              <TableHead className="text-end">{tr('Action', 'الإجراء')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading &&
              Array.from({ length: 5 }).map((_, index) => (
                <TableRow key={index}>
                  <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-28" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-32" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-36" /></TableCell>
                  <TableCell><Skeleton className="ms-auto h-5 w-16" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-28" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                  <TableCell><Skeleton className="ms-auto h-9 w-24" /></TableCell>
                </TableRow>
              ))}
            {!loading &&
              filteredOrders.map((order) => (
                <TableRow key={order.id}>
                  <TableCell className="font-medium">{order.orderNumber}<CompanyLabel companyId={order.companyId} /></TableCell>
                  <TableCell>
                    <div className="space-y-1">
                      <div>{order.supplierName}</div>
                      {order.supplierId && (
                        <div className="text-xs text-muted-foreground">
                          {tr('Linked supplier record', 'سجل مورّد مرتبط')}
                        </div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div>{format(order.orderDate, 'MMM d, yyyy')}</div>
                    <div className="text-xs text-muted-foreground">
                      {order.expectedDate
                        ? `${tr('Expected', 'متوقع')} ${format(order.expectedDate, 'MMM d, yyyy')}`
                        : tr('No ETA', 'لا يوجد موعد متوقع')}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="space-y-1">
                      {order.items.map((item, index) => (
                        <div key={index} className="text-sm">
                          {item.description} x {item.quantity}
                        </div>
                      ))}
                      <div className="text-xs text-muted-foreground">
                        {tr('Received', 'مستلَم')} {orderReceiptProgress.get(order.id)?.receivedUnits || 0} /{' '}
                        {orderReceiptProgress.get(order.id)?.totalUnits || 0}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-end">{amountIn(order.totalAmount, currencyOf(order.companyId))}</TableCell>
                  <TableCell>
                    <div className="space-y-1 text-sm">
                      <div>{tr('Billed', 'مفوتر')} {amountIn(payableMap.get(order.id)?.billedAmount || 0, currencyOf(order.companyId))}</div>
                      <div className="text-muted-foreground">
                        {tr('Remaining', 'متبقٍ')} {amountIn(payableMap.get(order.id)?.remainingToBill || order.totalAmount, currencyOf(order.companyId))}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-1">
                      <Badge variant="outline" className={statusStyles[order.status]}>
                        {tr(order.status, ({
                          'Draft': 'مسودة',
                          'Ordered': 'تم الطلب',
                          'Partially Received': 'مستلَم جزئيًا',
                          'Received': 'مستلَم',
                          'Cancelled': 'ملغى',
                        } as Record<PurchaseOrderStatus, string>)[order.status])}
                      </Badge>
                      <ApprovalChip docType="purchase_order" row={approvalStatus.statusOf(order.id)} onChanged={() => { void load({ quiet: true }); }} />
                      {!approvalStatus.statusOf(order.id) && order.approvalStatus === 'pending' && (
                        <Badge variant="outline" className="bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/30">
                          {tr('Awaiting approval', 'بانتظار الموافقة')}
                        </Badge>
                      )}
                      {!approvalStatus.statusOf(order.id) && order.approvalStatus === 'approved' && (
                        <Badge variant="outline" className="bg-emerald-100 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30">
                          {tr('Approved', 'تمت الموافقة')}{order.approvedBy ? ` · ${order.approvedBy}` : ''}
                        </Badge>
                      )}
                      {!approvalStatus.statusOf(order.id) && order.approvalStatus === 'rejected' && (
                        <Badge
                          variant="outline"
                          className="bg-rose-100 dark:bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-500/30"
                          title={order.rejectionReason || undefined}
                        >
                          {tr('Rejected', 'مرفوض')}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-end">
                    <div className="flex justify-end gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setSelectedOrderForDocs(order)}
                    >
                      {tr('Docs', 'المستندات')}
                    </Button>
                    {order.approvalStatus === 'pending' && canIn(order.companyId, 'purchasing.approve') && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          className="border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/10"
                          onClick={() => handleApprove(order.id)}
                        >
                          {tr('Approve', 'موافقة')}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                          onClick={() => handleReject(order.id)}
                        >
                          {tr('Reject', 'رفض')}
                        </Button>
                      </>
                    )}
                    {order.status === 'Draft' && canIn(order.companyId, 'purchasing.edit') && (
                      <Button variant="outline" size="sm" onClick={() => openEdit(order)}>
                        <Pencil className="me-2 h-4 w-4" />{tr('Edit', 'تعديل')}
                      </Button>
                    )}
                    {order.status === 'Draft' && order.approvalStatus !== 'pending' && order.approvalStatus !== 'rejected' && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleStatusUpdate(order.id, 'Ordered')}
                      >
                        {tr('Place Order', 'تأكيد الطلب')}
                      </Button>
                    )}
                    {(order.status === 'Ordered' || order.status === 'Partially Received') && (
                      <Button size="sm" onClick={() => openReceiveDialog(order)}>
                        <PackageCheck className="me-2 h-4 w-4" />
                        {tr('Receive', 'استلام')}
                      </Button>
                    )}
                    {order.status !== 'Draft' &&
                      order.status !== 'Ordered' &&
                      order.status !== 'Partially Received' && (
                      <span className="text-sm text-muted-foreground">
                        {order.receivedAt
                          ? `${tr('Received', 'استُلم')} ${format(order.receivedAt, 'MMM d')}`
                          : tr('No action', 'لا يوجد إجراء')}
                      </span>
                    )}
                    {canIn(order.companyId, 'purchasing.delete') && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-muted-foreground hover:text-destructive"
                        onClick={async () => {
                          if (!(await confirm({
                            title: tr('Delete purchase order?', 'حذف أمر الشراء؟'),
                            description: tr(`Delete order ${order.orderNumber}? This cannot be undone.`, `هل تريد حذف الأمر ${order.orderNumber}؟ لا يمكن التراجع عن هذا الإجراء.`),
                            confirmText: tr('Delete', 'حذف'),
                            cancelText: tr('Cancel', 'إلغاء'),
                            destructive: true,
                          }))) return;
                          try {
                            await deletePurchaseOrder(order.id);
                            await load();
                            toast({ title: tr('Purchase order deleted', 'تم حذف أمر الشراء') });
                          } catch (error: any) {
                            toast({ variant: 'destructive', title: tr('Could not delete purchase order', 'تعذّر حذف أمر الشراء'), description: error?.message });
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
              <TableRow>
                <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                  {orders.length === 0
                    ? tr('No purchase orders yet. Create one to link procurement with inventory receipts.', 'لا توجد أوامر شراء بعد. أنشئ أمرًا لربط التوريد باستلامات المخزون.')
                    : tr('No purchase orders match the current search or filter.', 'لا توجد أوامر شراء مطابقة للبحث أو عامل التصفية الحالي.')}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{tr('Recent Receipt History', 'سجل الاستلامات الأخيرة')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tr('Date', 'التاريخ')}</TableHead>
                  <TableHead>{tr('Order', 'الأمر')}</TableHead>
                  <TableHead>{tr('Supplier', 'المورّد')}</TableHead>
                  <TableHead>{tr('Items', 'الأصناف')}</TableHead>
                  <TableHead>{tr('Notes', 'ملاحظات')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {receipts.slice(0, 8).map((receipt) => {
                  const order = orders.find((entry) => entry.id === receipt.purchaseOrderId);
                  return (
                    <TableRow key={receipt.id}>
                      <TableCell>{format(receipt.receivedAt, 'MMM d, yyyy')}</TableCell>
                      <TableCell>{order?.orderNumber || receipt.purchaseOrderId}</TableCell>
                      <TableCell>{order?.supplierName || '—'}</TableCell>
                      <TableCell>
                        {receipt.items
                          .map((item) => `${item.description} x ${item.quantity}`)
                          .join(', ')}
                      </TableCell>
                      <TableCell>{receipt.notes || '—'}</TableCell>
                    </TableRow>
                  );
                })}
                {receipts.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                      {tr('No receipts have been recorded yet.', 'لم يتم تسجيل أي استلامات بعد.')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={!!selectedOrderForDocs} onOpenChange={(open) => !open && setSelectedOrderForDocs(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{selectedOrderForDocs?.orderNumber}</DialogTitle>
            <DialogDescription>{tr('Purchase order documents and audit timeline.', 'مستندات أمر الشراء والمخطط الزمني للتدقيق.')}</DialogDescription>
          </DialogHeader>
          {selectedOrderForDocs && (
            <RecordSupportPanel
              companyId={selectedOrderForDocs.companyId}
              entityType="purchase_order"
              entityId={selectedOrderForDocs.id}
              title={tr('Purchase Order Attachments & Timeline', 'مرفقات أمر الشراء والمخطط الزمني')}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(rejectingOrder)} onOpenChange={(v) => { if (!v) setRejectingOrder(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr(`Reject ${rejectingOrder?.orderNumber ?? ''}?`, `رفض ${rejectingOrder?.orderNumber ?? ''}؟`)}</DialogTitle>
            <DialogDescription>{tr('The requester sees the reason. Leave it empty if there is nothing to add.', 'يرى مقدّم الطلب السبب. اتركه فارغاً إن لم يكن هناك ما يُضاف.')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="po-reject-reason">{tr('Reason (optional)', 'السبب (اختياري)')}</Label>
            <Textarea id="po-reject-reason" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRejectingOrder(null)}>{tr('Cancel', 'إلغاء')}</Button>
            <Button type="button" variant="destructive" onClick={() => void confirmReject()} disabled={rejecting}>{tr('Reject', 'رفض')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SectionPageShell>
  );
}
