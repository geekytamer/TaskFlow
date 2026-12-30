import { apiFetch, getStoredToken } from '@/lib/api-client';
import { isHeld, type HeldAnswer } from '@/services/approvalService';
import type {
  AgingBucket,
  ActivityEvent,
  AccountActivityReport,
  Client,
  ClientRevenueSummary,
  CompanyFinanceSettings,
  CompanyNumberingSetting,
  FinanceOverview,
  Expense,
  Invoice,
  CreditNote,
  CreditNoteLineItem,
  InvoiceTemplate,
  InvoiceLineItem,
  JournalEntry,
  JournalEntryLine,
  LedgerAccount,
  LedgerAccountType,
  Budget,
  BudgetStatus,
  BudgetVarianceReport,
  VatReturn,
  VatReturnPreview,
  ManagementReportSummary,
  NumberingEntityType,
  Payment,
  ProfitAndLossReport,
  PurchaseOrderPayableSummary,
  RecordAttachment,
  RecordEntityType,
  RecordTimelineItem,
  SalesOrder,
  SalesOrderLineItem,
  SalesOrderStatus,
  SupplierSpendSummary,
  SupplierPayablesSummary,
  TrialBalanceReport,
  VendorBill,
  VendorBillPayment,
  VendorBillStatus,
} from '@/modules/finance/types';

const toDate = (value: any) => (value ? new Date(value) : undefined);
const stringId = (value: any) => {
  if (!value) return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value.id) return String(value.id);
  return String(value);
};

const mapInvoiceLineItem = (item: any): InvoiceLineItem => {
  const quantity = Number(item?.quantity ?? 1);
  const unitPrice = Number(item?.unitPrice ?? item?.amount ?? 0);
  const fallbackAmount = quantity * unitPrice;
  const amount = Number(item?.amount ?? fallbackAmount);
  const taskId = item?.taskId ? String(item.taskId) : undefined;

  return {
    taskId,
    itemType: item?.itemType === 'Manual' || item?.itemType === 'Task'
      ? item.itemType
      : taskId
        ? 'Task'
        : 'Manual',
    sku: item?.sku ? String(item.sku) : undefined,
    description: String(item?.description || ''),
    quantity: Number.isFinite(quantity) ? quantity : 1,
    unitPrice: Number.isFinite(unitPrice) ? unitPrice : 0,
    discount: Number(item?.discount) > 0 ? Number(item.discount) : undefined,
    discountType: item?.discountType === 'amount' || item?.discountType === 'percent' ? item.discountType : undefined,
    amount: Number.isFinite(amount) ? amount : 0,
    custom: item?.custom && typeof item.custom === 'object' ? item.custom : undefined,
    // Kept as the server sends them, so an edit or print never loses them.
    descriptionAr: item?.descriptionAr ? String(item.descriptionAr) : undefined,
    descriptionEn: item?.descriptionEn ? String(item.descriptionEn) : undefined,
    vatTreatment: item?.vatTreatment && item.vatTreatment !== 'standard' ? item.vatTreatment : undefined,
    lineType: item?.lineType === 'discount' || item?.lineType === 'section' ? item.lineType : undefined,
  };
};

const mapInvoice =(invoice: any): Invoice => ({
  ...invoice,
  clientId: stringId(invoice.clientId) || '',
  contactId: stringId(invoice.contactId),
  salesOrderId: stringId(invoice.salesOrderId),
  templateId: stringId(invoice.templateId),
  templateSnapshot: invoice.templateSnapshot ? mapInvoiceTemplate(invoice.templateSnapshot) : undefined,
  campaignId: stringId(invoice.campaignId),
  total: Number(invoice.total || 0),
  issueDate: toDate(invoice.issueDate) || new Date(),
  dueDate: toDate(invoice.dueDate) || new Date(),
  lineItems: Array.isArray(invoice.lineItems)
    ? invoice.lineItems.map(mapInvoiceLineItem)
    : [],
  sentAt: toDate(invoice.sentAt),
  paidAt: toDate(invoice.paidAt),
  paidAmount: Number(invoice.paidAmount || 0),
  outstandingAmount: Number(invoice.outstandingAmount || 0),
  creditedAmount: Number(invoice.creditedAmount || 0),
});

export const mapSalesOrderLineItem = (item: any): SalesOrderLineItem => {
  const quantity = Number(item?.quantity ?? 0);
  const unitPrice = Number(item?.unitPrice ?? 0);
  const fallbackLineTotal = quantity * unitPrice;
  const lineTotal = Number(item?.lineTotal ?? fallbackLineTotal);

  return {
    inventoryItemId: item?.inventoryItemId ? String(item.inventoryItemId) : undefined,
    sku: item?.sku ? String(item.sku) : undefined,
    description: String(item?.description || ''),
    quantity: Number.isFinite(quantity) ? quantity : 0,
    unitPrice: Number.isFinite(unitPrice) ? unitPrice : 0,
    discount: Number(item?.discount) > 0 ? Number(item.discount) : undefined,
    discountType: Number(item?.discount) > 0 ? item.discountType : undefined,
    lineTotal: Number.isFinite(lineTotal) ? lineTotal : 0,
    // Quote fields: kept only when present so plain lines gain no new keys.
    ...(item?.lineType === 'section' ? { lineType: 'section' as const } : {}),
    ...(item?.optional ? { optional: true } : {}),
    ...(item?.details ? { details: String(item.details) } : {}),
    ...(item?.unit ? { unit: String(item.unit) } : {}),
    ...(item?.descriptionAr ? { descriptionAr: String(item.descriptionAr) } : {}),
    ...(item?.descriptionEn ? { descriptionEn: String(item.descriptionEn) } : {}),
  };
};

const mapSalesOrder = (order: any): SalesOrder => ({
  ...order,
  orderDate: toDate(order.orderDate) || new Date(),
  expectedDate: toDate(order.expectedDate),
  items: Array.isArray(order.items) ? order.items.map(mapSalesOrderLineItem) : [],
  totalAmount: Number(order.totalAmount || 0),
  invoiceId: order.invoiceId || undefined,
  fulfillmentStatus: order.fulfillmentStatus || 'Unfulfilled',
  deliveredQuantityByLine: Array.isArray(order.deliveredQuantityByLine)
    ? order.deliveredQuantityByLine.map((n: any) => Number(n) || 0)
    : [],
});

const mapDelivery = (delivery: any): import('@/modules/finance/types').Delivery => ({
  ...delivery,
  templateId: stringId(delivery.templateId),
  templateSnapshot: delivery.templateSnapshot
    ? mapInvoiceTemplate(delivery.templateSnapshot)
    : undefined,
  items: Array.isArray(delivery.items)
    ? delivery.items.map((item: any) => ({
        salesOrderLineIndex: Number(item.salesOrderLineIndex || 0),
        inventoryItemId: item.inventoryItemId || undefined,
        sku: item.sku || undefined,
        description: String(item.description || ''),
        quantity: Number(item.quantity || 0),
        location: item.location || undefined,
      }))
    : [],
  scheduledFor: toDate(delivery.scheduledFor),
  dispatchedAt: toDate(delivery.dispatchedAt),
  deliveredAt: toDate(delivery.deliveredAt),
  cancelledAt: toDate(delivery.cancelledAt),
  createdAt: toDate(delivery.createdAt) || new Date(),
});

const mapInvoiceTemplate = (template: any): InvoiceTemplate => ({
  ...template,
  isDefault: Boolean(template.isDefault),
  qrEnabled: template.qrEnabled === undefined ? true : Boolean(template.qrEnabled),
  qrPosition: (['left', 'center', 'right'].includes(template.qrPosition) ? template.qrPosition : 'center'),
  sectionBreaks: Array.isArray(template.sectionBreaks) ? template.sectionBreaks : undefined,
  watermarkEnabled: template.watermarkEnabled === true,
  watermarkText: template.watermarkText || 'DRAFT',
  watermarkOpacity: Number.isFinite(Number(template.watermarkOpacity))
    ? Number(template.watermarkOpacity)
    : 0.12,
  showCompanyAddress: template.showCompanyAddress !== false,
  showTaxId: template.showTaxId !== false,
  createdAt: toDate(template.createdAt) || new Date(),
  updatedAt: toDate(template.updatedAt) || new Date(),
});

const mapActivityEvent = (event: any): ActivityEvent => ({
  ...event,
  createdAt: toDate(event.createdAt) || new Date(),
});

const mapNumberingSetting = (setting: any): CompanyNumberingSetting => ({
  ...setting,
  padLength: Number(setting.padLength || 1),
  nextNumber: Number(setting.nextNumber || 1),
  updatedAt: toDate(setting.updatedAt) || new Date(),
});

const mapCompanyFinanceSettings = (settings: any): CompanyFinanceSettings => ({
  ...settings,
  fiscalYearStartMonth: Number(settings.fiscalYearStartMonth || 1),
  lockedThroughDate: toDate(settings.lockedThroughDate),
  currencyCode: String(settings.currencyCode || 'USD').toUpperCase(),
  poApprovalThreshold: Number(settings.poApprovalThreshold || 0),
  updatedAt: toDate(settings.updatedAt) || new Date(),
});

const mapRecordAttachment = (attachment: any): RecordAttachment => ({
  ...attachment,
  sizeBytes:
    attachment.sizeBytes === undefined || attachment.sizeBytes === null
      ? undefined
      : Number(attachment.sizeBytes),
  createdAt: toDate(attachment.createdAt) || new Date(),
});

const mapRecordTimelineItem = (item: any): RecordTimelineItem => ({
  ...item,
  createdAt: toDate(item.createdAt) || new Date(),
  activity: item.activity ? mapActivityEvent(item.activity) : undefined,
  attachment: item.attachment ? mapRecordAttachment(item.attachment) : undefined,
});

const mapManagementReportSummary = (summary: any): ManagementReportSummary => ({
  finance: {
    openReceivables: Number(summary?.finance?.openReceivables || 0),
    openPayables: Number(summary?.finance?.openPayables || 0),
    paidThisMonth: Number(summary?.finance?.paidThisMonth || 0),
    paidPayablesThisMonth: Number(summary?.finance?.paidPayablesThisMonth || 0),
    billedThisMonth: Number(summary?.finance?.billedThisMonth || 0),
    expenseReceiptsThisMonth: Number(summary?.finance?.expenseReceiptsThisMonth || 0),
    revenueThisMonth: Number(summary?.finance?.revenueThisMonth || 0),
    expensesThisMonth: Number(summary?.finance?.expensesThisMonth || 0),
    netProfitThisMonth: Number(summary?.finance?.netProfitThisMonth || 0),
    cash: Number(summary?.finance?.cash || 0),
  },
  inventory: {
    totalItems: Number(summary?.inventory?.totalItems || 0),
    stockValue: Number(summary?.inventory?.stockValue || 0),
    lowStockCount: Number(summary?.inventory?.lowStockCount || 0),
    outOfStockCount: Number(summary?.inventory?.outOfStockCount || 0),
  },
  purchases: {
    openOrders: Number(summary?.purchases?.openOrders || 0),
    orderedSpend: Number(summary?.purchases?.orderedSpend || 0),
    awaitingReceiptUnits: Number(summary?.purchases?.awaitingReceiptUnits || 0),
    unbilledValue: Number(summary?.purchases?.unbilledValue || 0),
  },
  topClients: Array.isArray(summary?.topClients)
    ? (summary.topClients as ClientRevenueSummary[]).map((client) => ({
        ...client,
        invoiceCount: Number(client.invoiceCount || 0),
        totalBilled: Number(client.totalBilled || 0),
        paidAmount: Number(client.paidAmount || 0),
        outstandingAmount: Number(client.outstandingAmount || 0),
      }))
    : [],
  topSuppliers: Array.isArray(summary?.topSuppliers)
    ? (summary.topSuppliers as SupplierSpendSummary[]).map((supplier) => ({
        ...supplier,
        purchaseOrderCount: Number(supplier.purchaseOrderCount || 0),
        totalOrderedAmount: Number(supplier.totalOrderedAmount || 0),
        totalBilledAmount: Number(supplier.totalBilledAmount || 0),
        openPayables: Number(supplier.openPayables || 0),
        remainingToBill: Number(supplier.remainingToBill || 0),
      }))
    : [],
  lowStockItems: Array.isArray(summary?.lowStockItems) ? summary.lowStockItems : [],
  recentActivity: Array.isArray(summary?.recentActivity)
    ? summary.recentActivity.map(mapActivityEvent)
    : [],
});

const mapVendorBill = (bill: any): VendorBill => ({
  ...bill,
  amount: Number(bill.amount || 0),
  paidAmount: Number(bill.paidAmount || 0),
  outstandingAmount: Number(bill.outstandingAmount || 0),
  issueDate: toDate(bill.issueDate) || new Date(),
  dueDate: toDate(bill.dueDate) || new Date(),
  paidAt: toDate(bill.paidAt),
});

const mapVendorBillPayment = (payment: any): VendorBillPayment => ({
  ...payment,
  amount: Number(payment.amount || 0),
  paidAt: toDate(payment.paidAt) || new Date(),
});

const mapPurchaseOrderPayableSummary = (summary: any): PurchaseOrderPayableSummary => ({
  ...summary,
  totalAmount: Number(summary.totalAmount || 0),
  billedAmount: Number(summary.billedAmount || 0),
  draftBillAmount: Number(summary.draftBillAmount || 0),
  openPayableAmount: Number(summary.openPayableAmount || 0),
  paidAmount: Number(summary.paidAmount || 0),
  remainingToBill: Number(summary.remainingToBill || 0),
});

const mapSupplierPayablesSummary = (summary: any): SupplierPayablesSummary => ({
  ...summary,
  purchaseOrderCount: Number(summary.purchaseOrderCount || 0),
  vendorBillCount: Number(summary.vendorBillCount || 0),
  totalOrderedAmount: Number(summary.totalOrderedAmount || 0),
  totalBilledAmount: Number(summary.totalBilledAmount || 0),
  openPayables: Number(summary.openPayables || 0),
  paidAmount: Number(summary.paidAmount || 0),
  draftBillAmount: Number(summary.draftBillAmount || 0),
  remainingToBill: Number(summary.remainingToBill || 0),
});

const mapJournalLine = (line: any): JournalEntryLine => ({
  ...line,
  debit: Number(line.debit || 0),
  credit: Number(line.credit || 0),
});

const mapJournalEntry = (entry: any): JournalEntry => ({
  ...entry,
  entryDate: toDate(entry.entryDate) || new Date(),
  createdAt: toDate(entry.createdAt) || new Date(),
  lines: Array.isArray(entry.lines) ? entry.lines.map(mapJournalLine) : [],
});

const mapAccountActivityReport = (report: any): AccountActivityReport => ({
  ...report,
  from: toDate(report.from),
  to: toDate(report.to),
  openingBalance: Number(report.openingBalance || 0),
  closingBalance: Number(report.closingBalance || 0),
  debitTotal: Number(report.debitTotal || 0),
  creditTotal: Number(report.creditTotal || 0),
  lines: Array.isArray(report.lines)
    ? report.lines.map((line: any) => ({
        ...line,
        entryDate: toDate(line.entryDate) || new Date(),
        debit: Number(line.debit || 0),
        credit: Number(line.credit || 0),
        movement: Number(line.movement || 0),
        runningBalance: Number(line.runningBalance || 0),
      }))
    : [],
});

const mapTrialBalanceReport = (report: any): TrialBalanceReport => ({
  ...report,
  asOf: toDate(report.asOf) || new Date(),
  totalDebit: Number(report.totalDebit || 0),
  totalCredit: Number(report.totalCredit || 0),
  lines: Array.isArray(report.lines)
    ? report.lines.map((line: any) => ({
        ...line,
        debitTotal: Number(line.debitTotal || 0),
        creditTotal: Number(line.creditTotal || 0),
        debitBalance: Number(line.debitBalance || 0),
        creditBalance: Number(line.creditBalance || 0),
      }))
    : [],
});

const mapProfitAndLossReport = (report: any): ProfitAndLossReport => ({
  ...report,
  from: toDate(report.from) || new Date(),
  to: toDate(report.to) || new Date(),
  revenue: Array.isArray(report.revenue)
    ? report.revenue.map((line: any) => ({ ...line, amount: Number(line.amount || 0) }))
    : [],
  expenses: Array.isArray(report.expenses)
    ? report.expenses.map((line: any) => ({ ...line, amount: Number(line.amount || 0) }))
    : [],
  totalRevenue: Number(report.totalRevenue || 0),
  totalExpenses: Number(report.totalExpenses || 0),
  netIncome: Number(report.netIncome || 0),
});

export async function getClients(companyId: string): Promise<Client[]> {
  if (!companyId) return [];
  return apiFetch<Client[]>(`/companies/${companyId}/clients`);
}

export async function getCompanyNumberingSettings(
  companyId: string,
): Promise<CompanyNumberingSetting[]> {
  if (!companyId) return [];
  const settings = await apiFetch<CompanyNumberingSetting[]>(
    `/companies/${companyId}/numbering-settings`,
  );
  return settings.map(mapNumberingSetting);
}

export async function updateCompanyNumberingSetting(
  companyId: string,
  entityType: NumberingEntityType,
  data: Partial<Pick<CompanyNumberingSetting, 'prefix' | 'padLength' | 'nextNumber'>>,
): Promise<CompanyNumberingSetting> {
  const setting = await apiFetch<CompanyNumberingSetting>(
    `/companies/${companyId}/numbering-settings/${entityType}`,
    {
      method: 'PUT',
      body: JSON.stringify(data),
    },
  );
  return mapNumberingSetting(setting);
}

/**
 * Several parts of one screen ask for the same settings at once (a page's
 * currency, each company's currency in a group): one request answers them
 * all for a few seconds. Saving settings forgets the answer.
 */
const settingsAsked = new Map<string, { at: number; answer: Promise<CompanyFinanceSettings | null> }>();
const SETTINGS_SHARE_MS = 3000;

export async function getCompanyFinanceSettings(
  companyId: string,
): Promise<CompanyFinanceSettings | null> {
  if (!companyId) return null;
  const recent = settingsAsked.get(companyId);
  if (recent && Date.now() - recent.at < SETTINGS_SHARE_MS) return recent.answer;
  const answer = apiFetch<CompanyFinanceSettings>(`/companies/${companyId}/finance/settings`).then(mapCompanyFinanceSettings);
  settingsAsked.set(companyId, { at: Date.now(), answer });
  answer.catch(() => settingsAsked.delete(companyId));
  return answer;
}

export async function updateCompanyFinanceSettings(
  companyId: string,
  data: Partial<{
    fiscalYearStartMonth: number;
    lockedThroughDate: Date | null;
    currencyCode: string;
    poApprovalThreshold: number;
  }>,
): Promise<CompanyFinanceSettings> {
  settingsAsked.delete(companyId);
  const settings = await apiFetch<CompanyFinanceSettings>(
    `/companies/${companyId}/finance/settings`,
    {
      method: 'PUT',
      body: JSON.stringify(data),
    },
  );
  return mapCompanyFinanceSettings(settings);
}

export interface CreateClientInput {
  companyId: string;
  name: string;
  email: string;
  address: string;
  contactName?: string;
  phone?: string;
  vatNumber?: string;
  creditLimit?: number;
  creditNumber?: string;
  paymentMethod?: string;
  status?: Client['status'];
  notes?: string;
}

export async function createClient(clientData: CreateClientInput): Promise<Client> {
  return apiFetch<Client>('/clients', {
    method: 'POST',
    body: JSON.stringify(clientData),
  });
}

export async function updateClient(clientId: string, data: Partial<Client>): Promise<Client> {
  return apiFetch<Client>(`/clients/${clientId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function getInvoices(companyId: string): Promise<Invoice[]> {
  if (!companyId) return [];
  const invoices = await apiFetch<Invoice[]>(`/companies/${companyId}/invoices`);
  return invoices.map(mapInvoice);
}

const mapCreditNote = (c: any): CreditNote => ({
  ...c,
  issueDate: toDate(c.issueDate) || new Date(),
  createdAt: toDate(c.createdAt) || new Date(),
  total: Number(c.total || 0),
  lineItems: Array.isArray(c.lineItems) ? c.lineItems : [],
});

export async function getCreditNotes(companyId: string): Promise<CreditNote[]> {
  if (!companyId) return [];
  const data = await apiFetch<any[]>(`/companies/${companyId}/credit-notes`);
  return data.map(mapCreditNote);
}

export async function createCreditNote(
  companyId: string,
  input: { invoiceId?: string; clientId?: string; reason?: string; lineItems: CreditNoteLineItem[] },
): Promise<CreditNote | HeldAnswer> {
  const data = await apiFetch<any>(`/companies/${companyId}/credit-notes`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  // With a credit-note policy it is held for approval and nothing is recorded yet.
  return isHeld(data) ? data : mapCreditNote(data);
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4006';

/**
 * Fetches a server-rendered PDF for an invoice and triggers a browser download.
 * The PDF is generated by headless Chromium from the public invoice page, so it
 * matches the on-screen document exactly (no print-dialog fiddling).
 */
export async function downloadInvoicePdf(
  invoiceId: string,
  invoiceNumber: string,
  lang?: string,
): Promise<void> {
  const token = getStoredToken();
  const query = lang ? `?lang=${encodeURIComponent(lang)}` : '';
  const res = await fetch(`${API_BASE_URL}/invoices/${invoiceId}/pdf${query}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    let message = 'Could not generate the PDF.';
    try {
      const data = await res.json();
      if (data?.message) message = data.message;
    } catch {
      // non-JSON error body; keep the default message
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `Invoice-${invoiceNumber.replace(/[^a-zA-Z0-9._-]+/g, '-')}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

export async function getSalesOrders(companyId: string): Promise<SalesOrder[]> {
  if (!companyId) return [];
  const orders = await apiFetch<SalesOrder[]>(`/companies/${companyId}/sales-orders`);
  return orders.map(mapSalesOrder);
}

export async function createSalesOrder(
  companyId: string,
  data: {
    clientId: string;
    contactId?: string;
    orderDate: Date;
    expectedDate?: Date;
    status: SalesOrderStatus;
    notes?: string;
    items: SalesOrderLineItem[];
  },
): Promise<SalesOrder> {
  const order = await apiFetch<SalesOrder>(`/companies/${companyId}/sales-orders`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return mapSalesOrder(order);
}

export async function updateSalesOrder(
  salesOrderId: string,
  data: Partial<{ clientId: string; contactId: string | null; orderDate: Date; expectedDate: Date | null; notes: string | null; items: SalesOrderLineItem[] }>,
): Promise<SalesOrder> {
  const order = await apiFetch<SalesOrder>(`/sales-orders/${salesOrderId}`, { method: 'PUT', body: JSON.stringify(data) });
  return mapSalesOrder(order);
}

export async function updateSalesOrderStatus(
  salesOrderId: string,
  status: SalesOrderStatus,
): Promise<SalesOrder> {
  const order = await apiFetch<SalesOrder>(`/sales-orders/${salesOrderId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  return mapSalesOrder(order);
}

export async function createInvoiceFromSalesOrder(
  salesOrderId: string,
  data: {
    templateId?: string;
    issueDate?: Date;
    dueDate?: Date;
    notes?: string;
    currency?: string;
    taxRate?: number;
  } = {},
): Promise<Invoice> {
  const invoice = await apiFetch<Invoice>(`/sales-orders/${salesOrderId}/invoice`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return mapInvoice(invoice);
}

export async function getInvoice(invoiceId: string): Promise<Invoice | null> {
  if (!invoiceId) return null;
  const invoice = await apiFetch<Invoice>(`/invoices/${invoiceId}`);
  return mapInvoice(invoice);
}

export async function getInvoiceTemplates(
  companyId: string,
  docType: import('@/modules/finance/types').TemplateDocumentType = 'invoice',
): Promise<InvoiceTemplate[]> {
  if (!companyId) return [];
  const query = `?docType=${encodeURIComponent(docType)}`;
  const templates = await apiFetch<InvoiceTemplate[]>(`/companies/${companyId}/invoice-templates${query}`);
  return templates.map(mapInvoiceTemplate);
}

// ============================================================
// Deliveries / Fulfillment
// ============================================================

export async function getDeliveries(
  companyId: string,
): Promise<import('@/modules/finance/types').Delivery[]> {
  if (!companyId) return [];
  const rows = await apiFetch<any[]>(`/companies/${companyId}/deliveries`);
  return rows.map(mapDelivery);
}

export async function getDeliveriesForSalesOrder(
  salesOrderId: string,
): Promise<import('@/modules/finance/types').Delivery[]> {
  if (!salesOrderId) return [];
  const rows = await apiFetch<any[]>(`/sales-orders/${salesOrderId}/deliveries`);
  return rows.map(mapDelivery);
}

export async function createDelivery(
  salesOrderId: string,
  data: {
    items: Array<{ salesOrderLineIndex: number; quantity: number; location?: string }>;
    templateId?: string;
    carrier?: string;
    trackingNumber?: string;
    notes?: string;
    scheduledFor?: Date;
  },
): Promise<import('@/modules/finance/types').Delivery> {
  const body = await apiFetch<any>(`/sales-orders/${salesOrderId}/deliveries`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return mapDelivery(body);
}

export async function updateDeliveryStatus(
  deliveryId: string,
  status: import('@/modules/finance/types').DeliveryStatus,
  options: { occurredAt?: Date; reason?: string } = {},
): Promise<import('@/modules/finance/types').Delivery> {
  const body = await apiFetch<any>(`/deliveries/${deliveryId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({
      status,
      occurredAt: options.occurredAt?.toISOString(),
      reason: options.reason,
    }),
  });
  return mapDelivery(body);
}

export async function cancelDelivery(
  deliveryId: string,
  reason?: string,
): Promise<import('@/modules/finance/types').Delivery> {
  const body = await apiFetch<any>(`/deliveries/${deliveryId}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
  return mapDelivery(body);
}

export type InvoiceTemplateInput = Omit<
  InvoiceTemplate,
  'id' | 'companyId' | 'createdAt' | 'updatedAt'
>;

export async function createInvoiceTemplate(
  companyId: string,
  data: InvoiceTemplateInput,
): Promise<InvoiceTemplate> {
  const template = await apiFetch<InvoiceTemplate>(`/companies/${companyId}/invoice-templates`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return mapInvoiceTemplate(template);
}

export async function updateInvoiceTemplate(
  templateId: string,
  data: Partial<InvoiceTemplateInput>,
): Promise<InvoiceTemplate> {
  const template = await apiFetch<InvoiceTemplate>(`/invoice-templates/${templateId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  return mapInvoiceTemplate(template);
}

/** A template of the group's library, with its issuing company and what the person may do with it. */
export type LibraryTemplate = InvoiceTemplate & import('@/lib/template-library').LibraryRow;
export interface TemplateLibrary {
  templates: LibraryTemplate[];
  /** Companies of the library the person reads; canEdit = may issue a new template there. */
  companies: import('@/lib/template-library').LibraryCompany[];
  /** Companies of the group whose templates the person may not read. */
  missing: string[];
}

/** The group's one template library of a kind, from any company of the group (a separate company: its own). */
export async function getTemplateLibrary(
  companyId: string,
  docType: import('@/modules/finance/types').TemplateDocumentType = 'invoice',
): Promise<TemplateLibrary> {
  if (!companyId) return { templates: [], companies: [], missing: [] };
  const body = await apiFetch<TemplateLibrary>(`/companies/${companyId}/template-library?docType=${encodeURIComponent(docType)}`);
  return {
    ...body,
    templates: body.templates.map((t) => ({ ...mapInvoiceTemplate(t), issuingCompanyId: t.issuingCompanyId, issuingCompanyName: t.issuingCompanyName, canUse: t.canUse, canEdit: t.canEdit })),
  };
}

/** A work template of a group with no register (letter, memo...): no issuing company. */
export async function createWorkTemplate(groupId: string, data: InvoiceTemplateInput): Promise<InvoiceTemplate> {
  return mapInvoiceTemplate(await apiFetch<InvoiceTemplate>(`/companies/${groupId}/work-templates`, { method: 'POST', body: JSON.stringify(data) }));
}

export async function updateWorkTemplate(templateId: string, data: Partial<InvoiceTemplateInput>): Promise<InvoiceTemplate> {
  return mapInvoiceTemplate(await apiFetch<InvoiceTemplate>(`/work-templates/${templateId}`, { method: 'PUT', body: JSON.stringify(data) }));
}

export async function deleteWorkTemplate(templateId: string): Promise<void> {
  await apiFetch(`/work-templates/${templateId}`, { method: 'DELETE' });
}

/** A company's papers, and which of its templates follow them. */
export interface DocumentIdentity {
  identity: import('@/modules/finance/types').CompanyIdentity | null;
  /** Put together from the papers already on its templates, while nothing was saved. */
  suggested: import('@/modules/finance/types').CompanyIdentity | null;
  templates: Array<{ id: string; name: string; docType: import('@/modules/finance/types').TemplateDocumentType; followsIdentity: boolean }>;
  canEdit: boolean;
}

export async function getDocumentIdentity(companyId: string): Promise<DocumentIdentity> {
  return apiFetch<DocumentIdentity>(`/companies/${companyId}/document-identity`);
}

export async function saveDocumentIdentity(companyId: string, data: { identity: import('@/modules/finance/types').CompanyIdentity; follows?: string[] }): Promise<DocumentIdentity> {
  return apiFetch<DocumentIdentity>(`/companies/${companyId}/document-identity`, { method: 'PUT', body: JSON.stringify(data) });
}

/** Another issuing company in the group, while nothing was made from the template. */
export async function moveTemplateIssuer(templateId: string, companyId: string): Promise<InvoiceTemplate> {
  return mapInvoiceTemplate(await apiFetch<InvoiceTemplate>(`/invoice-templates/${templateId}/issuer`, { method: 'PUT', body: JSON.stringify({ companyId }) }));
}

export async function deleteInvoiceTemplate(templateId: string): Promise<void> {
  await apiFetch(`/invoice-templates/${templateId}`, {
    method: 'DELETE',
  });
}

export async function deleteInvoice(invoiceId: string): Promise<void> {
  await apiFetch(`/invoices/${invoiceId}`, { method: 'DELETE' });
}

export async function deleteSalesOrder(salesOrderId: string): Promise<void> {
  await apiFetch(`/sales-orders/${salesOrderId}`, { method: 'DELETE' });
}

export async function deleteCreditNote(creditNoteId: string): Promise<void> {
  await apiFetch(`/credit-notes/${creditNoteId}`, { method: 'DELETE' });
}

export async function deleteVendorBill(billId: string): Promise<void> {
  await apiFetch(`/vendor-bills/${billId}`, { method: 'DELETE' });
}

export async function createInvoice(
  invoiceData: Omit<Invoice, 'id' | 'invoiceNumber'> & { invoiceNumber?: string },
): Promise<Invoice> {
  const invoice = await apiFetch<Invoice>('/invoices', {
    method: 'POST',
    body: JSON.stringify(invoiceData),
  });
  return mapInvoice(invoice);
}

export async function updateInvoiceStatus(
  invoiceId: string,
  status: Invoice['status'],
): Promise<void> {
  await apiFetch(`/invoices/${invoiceId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function updateInvoice(invoiceId: string, data: Partial<Invoice>): Promise<Invoice> {
  const invoice = await apiFetch<Invoice>(`/invoices/${invoiceId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  return mapInvoice(invoice);
}

export interface PaymentInput {
  amount: number;
  method?: string;
  note?: string;
  paidAt?: Date;
}

export async function getPayments(invoiceId: string): Promise<Payment[]> {
  const payments = await apiFetch<Payment[]>(`/invoices/${invoiceId}/payments`);
  return payments.map((p) => ({ ...p, paidAt: toDate(p.paidAt) || new Date() }));
}

export async function createPayment(invoiceId: string, data: PaymentInput): Promise<Payment> {
  const payment = await apiFetch<Payment>(`/invoices/${invoiceId}/payments`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return { ...payment, paidAt: toDate(payment.paidAt) || new Date() };
}

/** The day the client's money arrived. Returns the invoice as it now stands. */
export async function updatePaymentDate(invoiceId: string, paymentId: string, paidAt: string): Promise<Invoice> {
  return mapInvoice(await apiFetch<Invoice>(`/invoices/${invoiceId}/payments/${paymentId}`, {
    method: 'PATCH',
    body: JSON.stringify({ paidAt }),
  }));
}

export async function reversePayment(invoiceId: string, paymentId: string): Promise<Invoice> {
  const invoice = await apiFetch<Invoice>(`/invoices/${invoiceId}/payments/${paymentId}`, {
    method: 'DELETE',
  });
  return mapInvoice(invoice);
}

export async function bulkUpdateInvoiceStatus(
  companyId: string,
  targetStatus: Invoice['status'],
  options?: { invoiceIds?: string[]; currentStatus?: Invoice['status'] },
): Promise<{ updatedCount: number }> {
  return apiFetch<{ updatedCount: number }>(`/companies/${companyId}/invoices/bulk-status`, {
    method: 'POST',
    body: JSON.stringify({
      targetStatus,
      invoiceIds: options?.invoiceIds,
      currentStatus: options?.currentStatus,
    }),
  });
}

export async function getLedgerAccounts(companyId: string): Promise<LedgerAccount[]> {
  if (!companyId) return [];
  return apiFetch<LedgerAccount[]>(`/companies/${companyId}/finance/accounts`);
}

export async function getBudgets(companyId: string): Promise<Budget[]> {
  if (!companyId) return [];
  return apiFetch<Budget[]>(`/companies/${companyId}/budgets`);
}

export async function getBudgetVariance(budgetId: string): Promise<BudgetVarianceReport> {
  return apiFetch<BudgetVarianceReport>(`/budgets/${budgetId}/variance`);
}

export async function createBudget(
  companyId: string,
  data: { name: string; fiscalYear: number; status?: BudgetStatus; lines: { accountId: string; amount: number }[] },
): Promise<Budget> {
  return apiFetch<Budget>(`/companies/${companyId}/budgets`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateBudget(
  budgetId: string,
  data: { name?: string; fiscalYear?: number; status?: BudgetStatus; lines?: { accountId: string; amount: number }[] },
): Promise<Budget> {
  return apiFetch<Budget>(`/budgets/${budgetId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function deleteBudget(budgetId: string): Promise<void> {
  await apiFetch(`/budgets/${budgetId}`, { method: 'DELETE' });
}

export async function getVatPreview(
  companyId: string, from: string, to: string,
): Promise<VatReturnPreview> {
  return apiFetch<VatReturnPreview>(`/companies/${companyId}/vat/preview?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
}

export async function getVatReturns(companyId: string): Promise<VatReturn[]> {
  if (!companyId) return [];
  return apiFetch<VatReturn[]>(`/companies/${companyId}/vat-returns`);
}

export async function fileVatReturn(
  companyId: string, from: string, to: string, notes?: string,
): Promise<VatReturn> {
  return apiFetch<VatReturn>(`/companies/${companyId}/vat-returns`, {
    method: 'POST',
    body: JSON.stringify({ from, to, notes }),
  });
}

export async function deleteVatReturn(id: string): Promise<void> {
  await apiFetch(`/vat-returns/${id}`, { method: 'DELETE' });
}

export async function createLedgerAccount(
  companyId: string,
  data: {
    name: string;
    type: LedgerAccountType;
    detailType?: string;
    description?: string;
    isActive?: boolean;
    isSystem?: boolean;
  },
): Promise<LedgerAccount> {
  return apiFetch<LedgerAccount>(`/companies/${companyId}/finance/accounts`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateLedgerAccount(
  accountId: string,
  data: Partial<{
    name: string;
    type: LedgerAccountType;
    detailType?: string;
    description?: string;
    isActive?: boolean;
  }>,
): Promise<LedgerAccount> {
  return apiFetch<LedgerAccount>(`/finance/accounts/${accountId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function deleteLedgerAccount(accountId: string): Promise<void> {
  await apiFetch(`/finance/accounts/${accountId}`, {
    method: 'DELETE',
  });
}

export async function getJournalEntries(
  companyId: string,
  limit: number = 100,
): Promise<JournalEntry[]> {
  if (!companyId) return [];
  const entries = await apiFetch<JournalEntry[]>(
    `/companies/${companyId}/finance/journal?limit=${limit}`,
  );
  return entries.map(mapJournalEntry);
}

export interface CreateJournalInput {
  memo?: string;
  entryDate: Date;
  sourceType?: JournalEntry['sourceType'];
  sourceId?: string;
  lines: Array<{
    accountId: string;
    description?: string;
    debit: number;
    credit: number;
  }>;
}

export async function createJournalEntry(
  companyId: string,
  data: CreateJournalInput,
): Promise<JournalEntry> {
  const entry = await apiFetch<JournalEntry>(`/companies/${companyId}/finance/journal`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return mapJournalEntry(entry);
}

/** Reverses a manual entry once, with a mirror entry dated today (or the given date). */
export async function reverseJournalEntry(entryId: string, data: { reason?: string; entryDate?: string } = {}): Promise<JournalEntry> {
  const entry = await apiFetch<JournalEntry>(`/journal-entries/${entryId}/reverse`, { method: 'POST', body: JSON.stringify(data) });
  return mapJournalEntry(entry);
}

export async function getAccountActivityReport(
  companyId: string,
  accountId: string,
  options?: { from?: Date; to?: Date; limit?: number },
): Promise<AccountActivityReport | null> {
  if (!companyId || !accountId) return null;
  const params = new URLSearchParams();
  if (options?.from) params.set('from', options.from.toISOString());
  if (options?.to) params.set('to', options.to.toISOString());
  if (options?.limit) params.set('limit', String(options.limit));
  const query = params.toString();
  const report = await apiFetch<AccountActivityReport>(
    `/companies/${companyId}/finance/accounts/${accountId}/activity${query ? `?${query}` : ''}`,
  );
  return mapAccountActivityReport(report);
}

export async function getTrialBalanceReport(
  companyId: string,
  options?: { asOf?: Date },
): Promise<TrialBalanceReport | null> {
  if (!companyId) return null;
  const params = new URLSearchParams();
  if (options?.asOf) params.set('asOf', options.asOf.toISOString());
  const query = params.toString();
  const report = await apiFetch<TrialBalanceReport>(
    `/companies/${companyId}/finance/trial-balance${query ? `?${query}` : ''}`,
  );
  return mapTrialBalanceReport(report);
}

export async function getProfitAndLossReport(
  companyId: string,
  options?: { from?: Date; to?: Date },
): Promise<ProfitAndLossReport | null> {
  if (!companyId) return null;
  const params = new URLSearchParams();
  if (options?.from) params.set('from', options.from.toISOString());
  if (options?.to) params.set('to', options.to.toISOString());
  const query = params.toString();
  const report = await apiFetch<ProfitAndLossReport>(
    `/companies/${companyId}/finance/profit-and-loss${query ? `?${query}` : ''}`,
  );
  return mapProfitAndLossReport(report);
}

export interface VendorBillDocumentPayload {
  bill: VendorBill;
  currency: string;
  template?: InvoiceTemplate;
  templates: Array<{ id: string; name: string; isDefault: boolean }>;
  company?: { id: string; name: string; address?: string; logoUrl?: string; taxId?: string };
  vendor?: { id?: string; name: string; address?: string; email?: string; phone?: string };
  lines: Array<{ description: string; quantity: number; unitCost: number; lineTotal: number }>;
  orderNumber?: string;
  payments: VendorBillPayment[];
}

const mapVendorBillDocument = (payload: any): VendorBillDocumentPayload => ({
  ...payload,
  bill: mapVendorBill(payload.bill),
  template: payload.template ? mapInvoiceTemplate(payload.template) : undefined,
  templates: Array.isArray(payload.templates) ? payload.templates : [],
  lines: Array.isArray(payload.lines) ? payload.lines : [],
  payments: Array.isArray(payload.payments) ? payload.payments.map(mapVendorBillPayment) : [],
});

export async function getVendorBillDocument(billId: string): Promise<VendorBillDocumentPayload> {
  return mapVendorBillDocument(await apiFetch<any>(`/vendor-bills/${billId}/document`));
}

/** Print view fetch: authorised by the one-time ticket in the URL, not a token. */
export async function getVendorBillPrintDocument(
  billId: string,
  ticket: string,
): Promise<VendorBillDocumentPayload> {
  const res = await fetch(
    `${API_BASE_URL}/public/vendor-bills/${billId}?t=${encodeURIComponent(ticket)}`,
  );
  if (!res.ok) {
    let message = 'Could not load this bill.';
    try {
      const data = await res.json();
      if (data?.message) message = data.message;
    } catch {
      /* non-JSON error body; keep the default message */
    }
    throw new Error(message);
  }
  return mapVendorBillDocument(await res.json());
}

export async function setVendorBillTemplate(
  billId: string,
  templateId: string | null,
): Promise<VendorBill> {
  return mapVendorBill(
    await apiFetch<any>(`/vendor-bills/${billId}/template`, {
      method: 'PATCH',
      body: JSON.stringify({ templateId }),
    }),
  );
}

export async function downloadVendorBillPdf(billId: string, billNumber: string, lang?: string): Promise<void> {
  const blob = await fetchVendorBillPdf(billId, lang);
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `Bill-${billNumber.replace(/[^a-zA-Z0-9._-]+/g, '-')}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

/** The bill's PDF. `forPayee`: the copy that goes to the person paid, without our own notes. */
export async function fetchVendorBillPdf(billId: string, lang?: string, opts: { forPayee?: boolean } = {}): Promise<Blob> {
  const token = getStoredToken();
  const query = new URLSearchParams();
  if (lang) query.set('lang', lang);
  if (opts.forPayee) query.set('copy', 'payee');
  const res = await fetch(`${API_BASE_URL}/vendor-bills/${billId}/pdf${query.size ? `?${query}` : ''}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    let message = 'Could not generate the PDF.';
    try {
      const data = await res.json();
      if (data?.message) message = data.message;
    } catch {
      /* non-JSON error body; keep the default message */
    }
    throw new Error(message);
  }
  return res.blob();
}

export interface PendingPayable {
  sourceType: 'purchase_order' | 'campaign_deliverable';
  sourceId: string;
  sourceLabel: string;
  sourceRoute: string;
  sourceContext?: string;
  vendorName: string;
  vendorContactId?: string;
  supplierId?: string;
  amount: number;
  currency: string;
  description: string;
  alreadyBilled?: number;
  /** 'due' once the goods came or the work was published; 'upcoming' while it is only agreed. */
  stage: 'due' | 'upcoming';
}

/** Amounts owed that have not been turned into a vendor bill yet. */
export async function getPendingPayables(companyId: string): Promise<PendingPayable[]> {
  if (!companyId) return [];
  return apiFetch<PendingPayable[]>(`/companies/${companyId}/payables/pending`);
}

export async function billPendingPayable(
  companyId: string,
  data: {
    sourceType: PendingPayable['sourceType'];
    sourceId: string;
    amount?: number;
    issueDate?: Date;
    dueDate?: Date;
    notes?: string;
    referenceInvoiceNumber?: string;
  },
): Promise<VendorBill> {
  const bill = await apiFetch<VendorBill>(`/companies/${companyId}/payables/pending/bill`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return mapVendorBill(bill);
}

/** Payables filter: per bill, whether its payee has payment details saved. */
export async function getVendorBillPayeeDetails(companyId: string): Promise<{ hidden: boolean; bills: Record<string, 'saved' | 'none'> }> {
  if (!companyId) return { hidden: false, bills: {} };
  return apiFetch(`/companies/${companyId}/finance/vendor-bills/payee-details`);
}

/** Receivables filter: when each invoice last went to the client, by email or WhatsApp. */
export async function getInvoiceSendTimes(companyId: string): Promise<Record<string, { at: string; via: 'email' | 'whatsapp' }>> {
  if (!companyId) return {};
  return apiFetch(`/companies/${companyId}/invoices/sent`);
}

export async function getVendorBills(companyId: string): Promise<VendorBill[]> {
  if (!companyId) return [];
  const bills = await apiFetch<VendorBill[]>(`/companies/${companyId}/finance/vendor-bills`);
  return bills.map(mapVendorBill);
}

export async function getPurchaseOrderPayables(
  companyId: string,
): Promise<PurchaseOrderPayableSummary[]> {
  if (!companyId) return [];
  const summaries = await apiFetch<PurchaseOrderPayableSummary[]>(
    `/companies/${companyId}/purchase-order-payables`,
  );
  return summaries.map(mapPurchaseOrderPayableSummary);
}

export async function getSupplierPayables(
  companyId: string,
): Promise<SupplierPayablesSummary[]> {
  if (!companyId) return [];
  const summaries = await apiFetch<SupplierPayablesSummary[]>(
    `/companies/${companyId}/finance/supplier-payables`,
  );
  return summaries.map(mapSupplierPayablesSummary);
}

export interface CreateVendorBillInput {
  vendorName: string;
  supplierId?: string;
  purchaseOrderId?: string;
  referenceInvoiceNumber?: string;
  issueDate: Date;
  dueDate?: Date;
  amount?: number;
  taxRate?: number;
  vatTreatment?: import('@/lib/vat').VatTreatment;
  status?: VendorBillStatus;
  notes?: string;
  expenseAccountId?: string;
}

export async function createVendorBill(
  companyId: string,
  data: CreateVendorBillInput,
): Promise<VendorBill> {
  const bill = await apiFetch<VendorBill>(`/companies/${companyId}/finance/vendor-bills`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return mapVendorBill(bill);
}

/** Edits a draft vendor bill; approved bills change by reversing payments or deleting. */
export async function updateVendorBill(
  billId: string,
  data: Partial<{ vendorName: string; supplierId: string; referenceInvoiceNumber: string; issueDate: Date; dueDate: Date; amount: number; taxRate: number; vatTreatment: import('@/lib/vat').VatTreatment; notes: string; expenseAccountId: string }>,
): Promise<VendorBill> {
  const bill = await apiFetch<VendorBill>(`/vendor-bills/${billId}`, { method: 'PUT', body: JSON.stringify(data) });
  return mapVendorBill(bill);
}

export async function updateVendorBillStatus(
  billId: string,
  status: VendorBillStatus,
): Promise<VendorBill> {
  const bill = await apiFetch<VendorBill>(`/vendor-bills/${billId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  return mapVendorBill(bill);
}

export interface VendorBillPaymentInput {
  amount: number;
  method?: string;
  note?: string;
  paidAt?: Date;
}

/** Who a vendor bill pays and their payment details (hidden without payout_details). */
export interface VendorBillPayee {
  contact: { id: string; name: string; phone?: string; payoutAccounts?: import('./contactService').PayoutAccount[] } | null;
}
export async function getVendorBillPayee(billId: string): Promise<VendorBillPayee> {
  return apiFetch<VendorBillPayee>(`/vendor-bills/${billId}/payee`);
}

export async function getVendorBillPayments(billId: string): Promise<VendorBillPayment[]> {
  const payments = await apiFetch<VendorBillPayment[]>(`/vendor-bills/${billId}/payments`);
  return payments.map(mapVendorBillPayment);
}

export async function createVendorBillPayment(
  billId: string,
  data: VendorBillPaymentInput,
): Promise<{ payment: VendorBillPayment; bill: VendorBill; held?: undefined } | (HeldAnswer & { bill: VendorBill })> {
  const response = await apiFetch<{ payment: VendorBillPayment; bill: VendorBill } | (HeldAnswer & { bill: VendorBill })>(
    `/vendor-bills/${billId}/payments`,
    {
      method: 'POST',
      body: JSON.stringify(data),
    },
  );
  // With a payment policy it is held for approval and nothing is paid yet.
  if (isHeld(response)) return { ...response, bill: mapVendorBill(response.bill) };
  return {
    payment: mapVendorBillPayment(response.payment),
    bill: mapVendorBill(response.bill),
  };
}

/** Marks an invoice or bill for review with its reason; null removes the mark. */
export async function setReviewFlag(
  kind: 'invoice' | 'vendor_bill', id: string, flag: 'yellow' | 'red' | null, note?: string,
): Promise<{ reviewFlag?: 'yellow' | 'red'; reviewNote?: string }> {
  const doc = await apiFetch<any>(`/${kind === 'invoice' ? 'invoices' : 'vendor-bills'}/${id}/review-flag`, {
    method: 'PATCH',
    body: JSON.stringify(flag ? { flag, note } : { flag: null }),
  });
  return { reviewFlag: doc.reviewFlag, reviewNote: doc.reviewNote };
}

/** The day the supplier or influencer was paid. Returns the bill as it now stands. */
export async function updateVendorBillPaymentDate(billId: string, paymentId: string, paidAt: string): Promise<VendorBill> {
  return mapVendorBill(await apiFetch<VendorBill>(`/vendor-bills/${billId}/payments/${paymentId}`, {
    method: 'PATCH',
    body: JSON.stringify({ paidAt }),
  }));
}

export async function reverseVendorBillPayment(billId: string, paymentId: string): Promise<VendorBill> {
  const bill = await apiFetch<VendorBill>(
    `/vendor-bills/${billId}/payments/${paymentId}`,
    { method: 'DELETE' },
  );
  return mapVendorBill(bill);
}

export async function bulkUpdateVendorBillStatus(
  companyId: string,
  targetStatus: VendorBillStatus,
  options?: { billIds?: string[]; currentStatus?: VendorBillStatus },
): Promise<{ updatedCount: number }> {
  return apiFetch<{ updatedCount: number }>(
    `/companies/${companyId}/finance/vendor-bills/bulk-status`,
    {
      method: 'POST',
      body: JSON.stringify({
        targetStatus,
        billIds: options?.billIds,
        currentStatus: options?.currentStatus,
      }),
    },
  );
}

export async function getFinanceOverview(companyId: string): Promise<FinanceOverview> {
  return apiFetch<FinanceOverview>(`/companies/${companyId}/finance/overview`);
}

const mapExpense = (e: any): Expense => ({
  ...e,
  amount: Number(e.amount || 0),
  expenseDate: e.expenseDate ? new Date(e.expenseDate) : new Date(),
  createdAt: e.createdAt ? new Date(e.createdAt) : new Date(),
  updatedAt: e.updatedAt ? new Date(e.updatedAt) : new Date(),
});

export interface CreateExpenseInput {
  category: string;
  amount: number;
  expenseDate?: string;
  vendor?: string;
  description?: string;
  paymentMethod?: string;
  reference?: string;
  projectId?: string;
}

export async function getExpenses(companyId: string): Promise<Expense[]> {
  if (!companyId) return [];
  const rows = await apiFetch<Expense[]>(`/companies/${companyId}/expenses`);
  return rows.map(mapExpense);
}

/** Reads a supplier bill or receipt; saves nothing. */
export const readSupplierPaper = (kind: 'vendor_bill' | 'expense', companyId: string, contentBase64: string) =>
  apiFetch<import('@/modules/finance/lib/paper-form').Paper>(`/companies/${companyId}/${kind === 'expense' ? 'expenses' : 'finance/vendor-bills'}/read-paper`, {
    method: 'POST',
    body: JSON.stringify({ contentBase64 }),
  });

export async function createExpense(companyId: string, data: CreateExpenseInput): Promise<Expense> {
  const created = await apiFetch<Expense>(`/companies/${companyId}/expenses`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return mapExpense(created);
}

/** Edits an expense; the server re-posts its ledger entry. Send '' to clear an optional field. */
export async function updateExpense(expenseId: string, data: Partial<CreateExpenseInput>): Promise<Expense> {
  const updated = await apiFetch<Expense>(`/expenses/${expenseId}`, { method: 'PUT', body: JSON.stringify(data) });
  return mapExpense(updated);
}

export async function deleteExpense(expenseId: string): Promise<void> {
  await apiFetch(`/expenses/${expenseId}`, { method: 'DELETE' });
}

export interface FinanceAgingResponse {
  asOf: string;
  receivables: AgingBucket[];
  payables: AgingBucket[];
  /** The part with each company of the same group. */
  group?: Array<{ companyId: string; receivables: AgingBucket[]; payables: AgingBucket[] }>;
}

export async function getFinanceAging(companyId: string): Promise<FinanceAgingResponse> {
  return apiFetch<FinanceAgingResponse>(`/companies/${companyId}/finance/aging`);
}

export async function getActivityEvents(
  companyId: string,
  options?: {
    entityType?: ActivityEvent['entityType'];
    entityId?: string;
    actorUserId?: string;
    limit?: number;
  },
): Promise<ActivityEvent[]> {
  if (!companyId) return [];
  const params = new URLSearchParams();
  if (options?.entityType) params.set('entityType', options.entityType);
  if (options?.entityId) params.set('entityId', options.entityId);
  if (options?.actorUserId) params.set('actorUserId', options.actorUserId);
  if (options?.limit) params.set('limit', String(options.limit));
  const query = params.toString();
  const events = await apiFetch<ActivityEvent[]>(
    `/companies/${companyId}/activity-events${query ? `?${query}` : ''}`,
  );
  return events.map(mapActivityEvent);
}

export async function getRecordAttachments(
  companyId: string,
  entityType: RecordEntityType,
  entityId: string,
): Promise<RecordAttachment[]> {
  if (!companyId || !entityId) return [];
  const attachments = await apiFetch<RecordAttachment[]>(
    `/companies/${companyId}/records/${entityType}/${entityId}/attachments`,
  );
  return attachments.map(mapRecordAttachment);
}

export async function createRecordAttachment(
  companyId: string,
  entityType: RecordEntityType,
  entityId: string,
  data: {
    fileName: string;
    url?: string;
    mimeType?: string;
    sizeBytes?: number;
    note?: string;
    /** Base64-encoded file bytes (a bare base64 string or a full data: URL). */
    contentBase64?: string;
  },
): Promise<RecordAttachment> {
  const attachment = await apiFetch<RecordAttachment>(
    `/companies/${companyId}/records/${entityType}/${entityId}/attachments`,
    {
      method: 'POST',
      body: JSON.stringify(data),
    },
  );
  return mapRecordAttachment(attachment);
}

export async function deleteRecordAttachment(attachmentId: string): Promise<void> {
  await apiFetch(`/record-attachments/${attachmentId}`, { method: 'DELETE' });
}

/** Reads a File as a base64 data URL (used to ship attachment bytes to the API). */
export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Fetches a stored attachment's bytes through the authenticated API and either
 * opens them in a new tab (view) or saves them to disk (download). A plain
 * anchor can't be used because the download endpoint requires a bearer token.
 */
export async function fetchAttachmentBlob(attachmentId: string, download: boolean): Promise<Blob> {
  const token = getStoredToken();
  const query = download ? '?download=1' : '';
  const res = await fetch(`${API_BASE_URL}/record-attachments/${attachmentId}/content${query}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    let message = 'Could not load the attachment.';
    try {
      const data = await res.json();
      if (data?.message) message = data.message;
    } catch {
      // non-JSON error body; keep the default message
    }
    throw new Error(message);
  }
  return res.blob();
}

export async function viewRecordAttachment(attachmentId: string): Promise<void> {
  const blob = await fetchAttachmentBlob(attachmentId, false);
  const objectUrl = URL.createObjectURL(blob);
  window.open(objectUrl, '_blank', 'noopener,noreferrer');
  // The tab keeps the blob alive; revoke after a delay so it has time to load.
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

export async function downloadRecordAttachment(
  attachmentId: string,
  fileName: string,
): Promise<void> {
  const blob = await fetchAttachmentBlob(attachmentId, true);
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName || 'attachment';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

export async function getRecordTimeline(
  companyId: string,
  entityType: RecordEntityType,
  entityId: string,
  options?: { limit?: number },
): Promise<RecordTimelineItem[]> {
  if (!companyId || !entityId) return [];
  const params = new URLSearchParams();
  if (options?.limit) params.set('limit', String(options.limit));
  const query = params.toString();
  const items = await apiFetch<RecordTimelineItem[]>(
    `/companies/${companyId}/records/${entityType}/${entityId}/timeline${query ? `?${query}` : ''}`,
  );
  return items.map(mapRecordTimelineItem);
}

export async function getManagementReportSummary(
  companyId: string,
): Promise<ManagementReportSummary | null> {
  if (!companyId) return null;
  const summary = await apiFetch<ManagementReportSummary>(
    `/companies/${companyId}/reports/management-summary`,
  );
  return mapManagementReportSummary(summary);
}

export async function downloadReportExport(
  companyId: string,
  dataset: 'management-kpis' | 'clients' | 'suppliers' | 'inventory-alerts' | 'activity-log',
): Promise<void> {
  const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4006';
  const token = getStoredToken();
  const response = await fetch(`${baseUrl}/companies/${companyId}/reports/export/${dataset}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!response.ok) {
    throw new Error(`Could not export ${dataset}.`);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${dataset}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function downloadFinanceExport(
  companyId: string,
  dataset:
    | 'invoices'
    | 'vendor-bills'
    | 'journal'
    | 'accounts'
    | 'aging'
    | 'trial-balance'
    | 'profit-and-loss',
  options?: { asOf?: Date; from?: Date; to?: Date },
): Promise<void> {
  const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4006';
  const token = getStoredToken();
  const params = new URLSearchParams();
  if (options?.asOf) params.set('asOf', options.asOf.toISOString());
  if (options?.from) params.set('from', options.from.toISOString());
  if (options?.to) params.set('to', options.to.toISOString());
  const query = params.toString();
  const response = await fetch(
    `${baseUrl}/companies/${companyId}/finance/export/${dataset}${query ? `?${query}` : ''}`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    },
  );
  if (!response.ok) {
    throw new Error(`Could not export ${dataset}.`);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${dataset}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
