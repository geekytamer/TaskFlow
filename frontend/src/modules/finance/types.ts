import type { InventoryItem } from '@/modules/operations/types';

export interface Client {
  id: string;
  reference: string;
  name: string;
  /** Two-language names (spec 2026-11-10); show with displayName(). */
  nameAr?: string;
  nameEn?: string;
  email: string;
  address: string;
  companyId: string;
  contactName?: string;
  phone?: string;
  vatNumber?: string;
  /** What the client could owe now (unpaid invoices + confirmed orders), from the client list. */
  creditExposure?: number;
  creditLimit?: number;
  creditNumber?: string;
  paymentMethod?: string;
  status?: 'Lead' | 'Active' | 'At Risk' | 'Inactive';
  notes?: string;
  /** The contact behind this client row. */
  contactId?: string;
  /** Shared with the same record in other companies of the group (wave 3). */
  groupLinkId?: string | null;
}

export type NumberingEntityType =
  | 'client'
  | 'supplier'
  | 'inventory_item'
  | 'purchase_order'
  | 'purchase_requisition'
  | 'sales_order'
  | 'sales_invoice'
  | 'vendor_invoice'
  | 'delivery'
  | 'quotation';

export interface CompanyNumberingSetting {
  companyId: string;
  entityType: NumberingEntityType;
  prefix: string;
  padLength: number;
  nextNumber: number;
  sample: string;
  updatedAt: Date;
}

export interface CompanyFinanceSettings {
  companyId: string;
  fiscalYearStartMonth: number;
  lockedThroughDate?: Date;
  currencyCode: string;
  poApprovalThreshold: number;
  updatedAt: Date;
}

export type InvoiceStatus = 'Draft' | 'Sent' | 'Paid' | 'Overdue';
export const invoiceStatuses: InvoiceStatus[] = ['Draft', 'Sent', 'Paid', 'Overdue'];

export type InvoiceLineItemType = 'Task' | 'Manual';

export type LineDiscountType = 'percent' | 'amount';

export interface InvoiceLineItem {
  taskId?: string;
  itemType: InvoiceLineItemType;
  sku?: string;
  description: string;
  /** The picked item's name in each language; a document prints its own. */
  descriptionAr?: string;
  descriptionEn?: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  discountType?: LineDiscountType;
  amount: number;
  custom?: Record<string, string>;
  /** How VAT applies to the line; absent means standard-rated. */
  vatTreatment?: import('@/lib/vat').VatTreatment;
  /**
   * 'section' marks a heading row with no price; 'discount' is the discount on
   * the invoice total (negative, printed in the totals, not as a row); absent
   * means an ordinary item.
   */
  lineType?: 'section' | 'discount';
  /** Offered extra: priced and shown, left out of the totals until the client ticks it. */
  optional?: boolean;
  /** Longer text printed under the description. */
  details?: string;
  /** Unit of measure, e.g. "pcs", "day". */
  unit?: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  companyId: string;
  clientId: string;
  contactId?: string;
  salesOrderId?: string;
  templateId?: string;
  /** Frozen copy of the template captured at issue time; render prefers this over the live template. */
  templateSnapshot?: InvoiceTemplate;
  campaignId?: string;
  issueDate: Date;
  dueDate: Date;
  lineItems: InvoiceLineItem[];
  total: number;
  status: InvoiceStatus;
  notes?: string;
  /** The client's purchase order (LPO) number. */
  clientPoNumber?: string;
  /** Our own review mark: yellow needs checking, red needs correcting. */
  reviewFlag?: ReviewFlag;
  reviewNote?: string;
  currency?: string;
  /** How many company-currency units one unit of `currency` is worth; 1 for the company currency. */
  exchangeRate?: number;
  taxRate?: number;
  sentAt?: Date;
  paidAt?: Date;
  paidAmount?: number;
  outstandingAmount?: number;
  creditedAmount?: number;
}

export interface CreditNoteLineItem {
  description: string;
  amount: number;
}

export interface CreditNote {
  id: string;
  companyId: string;
  invoiceId?: string;
  clientId: string;
  creditNoteNumber: string;
  issueDate: Date;
  lineItems: CreditNoteLineItem[];
  total: number;
  reason?: string;
  status: 'Issued' | 'Void';
  createdAt: Date;
}

export type SalesOrderStatus = 'Draft' | 'Confirmed' | 'Invoiced' | 'Cancelled';
export const salesOrderStatuses: SalesOrderStatus[] = ['Draft', 'Confirmed', 'Invoiced', 'Cancelled'];

export interface SalesOrderLineItem {
  inventoryItemId?: string;
  sku?: string;
  description: string;
  /** The picked item's name in each language; a document prints its own. */
  descriptionAr?: string;
  descriptionEn?: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  discountType?: LineDiscountType;
  lineTotal: number;
  /** 'section' marks a heading row with no price; absent means an ordinary item. */
  lineType?: 'section';
  /** Offered extra: priced and shown, left out of the totals until the client ticks it. */
  optional?: boolean;
  /** Longer text printed under the description. */
  details?: string;
  /** Unit of measure, e.g. "pcs", "day". */
  unit?: string;
}

/** Stored states plus Expired, which the server derives from validUntil. */
export type QuotationStatus = 'Draft' | 'Sent' | 'Accepted' | 'Declined' | 'Expired';

export interface Quotation {
  id: string;
  companyId: string;
  quoteNumber: string;
  clientId: string;
  contactId?: string;
  opportunityId?: string;
  issueDate: Date;
  validUntil: Date;
  status: QuotationStatus;
  items: SalesOrderLineItem[];
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  totalAmount: number;
  currency: string;
  exchangeRate: number;
  notes?: string;
  templateId?: string;
  /** The language the quote prints in; unset follows whoever opens it. */
  language?: 'ar' | 'en';
  /** The salesperson printed on the quote. */
  ownerUserId?: string;
  ownerName?: string;
  /** Text written for this quote, by slot name. */
  content?: Record<string, unknown>;
  salesOrderId?: string;
  invoiceId?: string;
  sentAt?: Date;
  acceptedAt?: Date;
  declinedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type SalesOrderFulfillmentStatus = 'Unfulfilled' | 'Partially Fulfilled' | 'Fulfilled';

export interface SalesOrder {
  id: string;
  companyId: string;
  orderNumber: string;
  clientId: string;
  contactId?: string;
  orderDate: Date;
  expectedDate?: Date;
  status: SalesOrderStatus;
  items: SalesOrderLineItem[];
  totalAmount: number;
  notes?: string;
  invoiceId?: string;
  fulfillmentStatus?: SalesOrderFulfillmentStatus;
  deliveredQuantityByLine?: number[];
}

export type DeliveryStatus = 'Pending' | 'Shipped' | 'Delivered' | 'Cancelled';
export const deliveryStatuses: DeliveryStatus[] = ['Pending', 'Shipped', 'Delivered', 'Cancelled'];

export interface DeliveryLineItem {
  salesOrderLineIndex: number;
  inventoryItemId?: string;
  sku?: string;
  description: string;
  quantity: number;
  location?: string;
}

export interface Delivery {
  id: string;
  companyId: string;
  deliveryNumber: string;
  salesOrderId: string;
  status: DeliveryStatus;
  items: DeliveryLineItem[];
  carrier?: string;
  trackingNumber?: string;
  notes?: string;
  scheduledFor?: Date;
  dispatchedAt?: Date;
  deliveredAt?: Date;
  cancelledAt?: Date;
  templateId?: string;
  templateSnapshot?: InvoiceTemplate;
  createdAt: Date;
}

export type InvoiceTemplateLayout = 'classic' | 'modern' | 'compact' | 'letterhead';
export type TemplateDocumentType =
  | 'invoice'
  | 'delivery'
  | 'bill'
  | 'quote'
  | 'letter'
  | 'memo'
  | 'certificate'
  | 'statement'
  | 'custom';

export type InvoiceColumnKey = 'sku' | 'description' | 'quantity' | 'unitPrice' | 'amount' | 'custom' | 'index' | 'discount' | 'unit';
export type InvoiceColumnAlign = 'left' | 'center' | 'right';

export interface InvoiceColumn {
  id: string;
  key: InvoiceColumnKey;
  label: string;
  visible: boolean;
  width?: number;
  align?: InvoiceColumnAlign;
}

export interface InvoiceBankAccount {
  id: string;
  bankName?: string;
  accountHolder?: string;
  accountNumber?: string;
  iban?: string;
  swift?: string;
  currency?: string;
}

/** What a company puts on its papers, kept once (backend finance/company-identity.ts). */
export interface CompanyIdentity {
  logoUrl?: string;
  letterheadImageUrl?: string;
  stampUrl?: string;
  signatureUrl?: string;
  primaryColor: string;
  /** Room the letterhead leaves for the text, in mm. */
  space: { top: number; right: number; bottom: number; left: number };
}

export interface InvoiceTemplate {
  id: string;
  companyId: string;
  /** Drawn with its company's identity instead of papers of its own. */
  followsIdentity?: boolean;
  /** Set by the server on a template with no design of its own that follows the identity. */
  pageSpace?: CompanyIdentity['space'];
  name: string;
  layout: InvoiceTemplateLayout;
  isDefault: boolean;
  primaryColor: string;
  accentColor: string;
  logoUrl?: string | null;
  headerImageUrl?: string | null;
  footerImageUrl?: string | null;
  docType?: TemplateDocumentType;
  letterheadPdfUrl?: string | null;
  letterheadImageUrl?: string | null;
  stampUrl?: string | null;
  signatureUrl?: string | null;
  signatureLabel?: string | null;
  paymentInstructions?: string;
  terms?: string;
  footerNote?: string;
  watermarkEnabled: boolean;
  watermarkText?: string;
  watermarkOpacity?: number;
  showCompanyAddress: boolean;
  showTaxId: boolean;
  columns?: InvoiceColumn[];
  bankAccounts?: InvoiceBankAccount[];
  qrEnabled?: boolean;
  qrPosition?: 'left' | 'center' | 'right';
  /** Section keys that should start on a new printed page. */
  sectionBreaks?: InvoiceSectionKey[];
  /** New document-builder model. When present, it drives rendering instead of
   *  the legacy fixed layout. */
  doc?: import('./doc/types').InvoiceDoc;
  createdAt: Date;
  updatedAt: Date;
}

export type InvoiceSectionKey = 'billing' | 'items' | 'payment' | 'terms' | 'notes' | 'signature' | 'qr';

export const invoiceSections: { key: InvoiceSectionKey; label: string }[] = [
  { key: 'billing', label: 'Bill to / dates' },
  { key: 'items', label: 'Line items' },
  { key: 'payment', label: 'Payment & bank details' },
  { key: 'terms', label: 'Terms' },
  { key: 'notes', label: 'Notes' },
  { key: 'signature', label: 'Stamp & signature' },
  { key: 'qr', label: 'QR code' },
];

export interface Payment {
  id: string;
  invoiceId: string;
  amount: number;
  method?: string;
  note?: string;
  paidAt: Date;
}

export type LedgerAccountType = 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense';

export interface LedgerAccount {
  id: string;
  companyId: string;
  code: string;
  name: string;
  type: LedgerAccountType;
  detailType?: string;
  description?: string;
  isActive?: boolean;
  isSystem?: boolean;
}

export type BudgetStatus = 'draft' | 'active' | 'archived';

export interface BudgetLine {
  id: string;
  budgetId: string;
  accountId: string;
  amount: number;
}

export interface Budget {
  id: string;
  companyId: string;
  name: string;
  fiscalYear: number;
  status: BudgetStatus;
  lines: BudgetLine[];
  createdAt: string;
  updatedAt: string;
}

export interface BudgetVarianceLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: LedgerAccountType;
  budget: number;
  actual: number;
  variance: number;
  utilization: number;
}

export interface BudgetVarianceReport {
  budgetId: string;
  companyId: string;
  name: string;
  fiscalYear: number;
  status: BudgetStatus;
  from: string;
  to: string;
  lines: BudgetVarianceLine[];
  totalBudget: number;
  totalActual: number;
  totalVariance: number;
}

export interface VatReturnFigures {
  taxableSales: number;
  outputVat: number;
  taxablePurchases: number;
  inputVat: number;
  netVat: number;
}

export interface VatBreakdown {
  sales: Record<'standard' | 'zero' | 'exempt' | 'out_of_scope', number>;
  salesVat: number;
  purchases: Record<'standard' | 'zero' | 'exempt' | 'out_of_scope' | 'unstated', number>;
  purchasesVat: number;
  outputVatGap: number;
  inputVatGap: number;
}

export interface VatReturnPreview extends VatReturnFigures {
  companyId: string;
  periodStart: string;
  periodEnd: string;
  breakdown?: VatBreakdown;
}

export interface VatReturn extends VatReturnFigures {
  id: string;
  companyId: string;
  periodStart: string;
  periodEnd: string;
  status: 'draft' | 'filed';
  notes?: string;
  filedAt?: string;
  createdAt: string;
}

export interface JournalEntryLine {
  id: string;
  accountId: string;
  description?: string;
  debit: number;
  credit: number;
}

export type JournalSourceType =
  | 'manual'
  | 'invoice'
  | 'invoice_payment'
  | 'vendor_bill'
  | 'vendor_bill_payment'
  | 'journal_reversal';

export interface JournalEntry {
  id: string;
  companyId: string;
  sourceType: JournalSourceType;
  sourceId?: string;
  memo?: string;
  entryDate: Date;
  createdAt: Date;
  lines: JournalEntryLine[];
}

export interface AccountActivityLine {
  entryId: string;
  lineId: string;
  entryDate: Date;
  sourceType: JournalSourceType;
  sourceId?: string;
  memo?: string;
  description?: string;
  debit: number;
  credit: number;
  movement: number;
  runningBalance: number;
}

export interface AccountActivityReport {
  companyId: string;
  account: LedgerAccount;
  from?: Date;
  to?: Date;
  openingBalance: number;
  closingBalance: number;
  debitTotal: number;
  creditTotal: number;
  lines: AccountActivityLine[];
}

export interface TrialBalanceLine {
  accountId: string;
  code: string;
  name: string;
  type: LedgerAccountType;
  debitTotal: number;
  creditTotal: number;
  debitBalance: number;
  creditBalance: number;
}

export interface TrialBalanceReport {
  companyId: string;
  asOf: Date;
  lines: TrialBalanceLine[];
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
}

export interface ProfitAndLossLine {
  accountId: string;
  code: string;
  name: string;
  amount: number;
}

export interface ProfitAndLossReport {
  companyId: string;
  from: Date;
  to: Date;
  revenue: ProfitAndLossLine[];
  expenses: ProfitAndLossLine[];
  totalRevenue: number;
  totalExpenses: number;
  netIncome: number;
  /** The part that is trade with each company of the same group. */
  intercompany: Array<{ companyId: string; revenue: number; expenses: number; stock: number }>;
}

export type VendorBillStatus = 'Draft' | 'Approved' | 'Paid' | 'Overdue';
export const vendorBillStatuses: VendorBillStatus[] = ['Draft', 'Approved', 'Paid', 'Overdue'];

export type ReviewFlag = 'yellow' | 'red';

export interface VendorBill {
  /** Our own review mark: yellow needs checking, red needs correcting. */
  reviewFlag?: ReviewFlag;
  reviewNote?: string;
  id: string;
  companyId: string;
  vendorName: string;
  supplierId?: string;
  purchaseOrderId?: string;
  /** The campaign it was billed for (campaign deliverable bills). */
  campaignId?: string;
  billNumber: string;
  referenceInvoiceNumber?: string;
  issueDate: Date;
  dueDate: Date;
  amount: number;
  status: VendorBillStatus;
  notes?: string;
  expenseAccountId?: string;
  /** VAT percentage included in `amount`; drives recoverable input tax. */
  taxRate?: number;
  vatTreatment?: import('@/lib/vat').VatTreatment;
  /** Template used to render the bill document; falls back to the default. */
  templateId?: string;
  paidAt?: Date;
  paidAmount?: number;
  outstandingAmount?: number;
  /** What generated this bill. Computed server-side on read. */
  source?: VendorBillSource;
}

export interface VendorBillSource {
  type: 'purchase_order' | 'campaign_deliverable' | 'manual';
  label: string;
  route?: string;
  context?: string;
}

export interface VendorBillPayment {
  id: string;
  billId: string;
  amount: number;
  method?: string;
  note?: string;
  paidAt: Date;
}

export interface PurchaseOrderPayableSummary {
  purchaseOrderId: string;
  companyId: string;
  orderNumber: string;
  supplierId?: string;
  supplierName: string;
  orderStatus: 'Draft' | 'Ordered' | 'Partially Received' | 'Received' | 'Cancelled';
  totalAmount: number;
  billedAmount: number;
  draftBillAmount: number;
  openPayableAmount: number;
  paidAmount: number;
  remainingToBill: number;
}

export interface SupplierPayablesSummary {
  supplierId: string;
  companyId: string;
  supplierName: string;
  purchaseOrderCount: number;
  vendorBillCount: number;
  totalOrderedAmount: number;
  totalBilledAmount: number;
  openPayables: number;
  paidAmount: number;
  draftBillAmount: number;
  remainingToBill: number;
}

export interface ActivityEvent {
  id: string;
  companyId: string;
  actorUserId?: string;
  actorName?: string;
  entityType:
    | 'client'
    | 'project'
    | 'task'
    | 'supplier'
    | 'inventory_item'
    | 'purchase_order'
    | 'sales_order'
    | 'invoice'
    | 'vendor_bill';
  entityId: string;
  action: string;
  summary: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
}

export type RecordEntityType =
  | ActivityEvent['entityType']
  | 'expense'
  | 'contact'
  | 'company'
  | 'ledger_account'
  | 'journal_entry'
  | 'payment'
  | 'vendor_payment'
  | 'purchase_receipt'
  | 'stock_movement';

export interface RecordAttachment {
  id: string;
  companyId: string;
  entityType: RecordEntityType;
  entityId: string;
  fileName: string;
  url?: string;
  mimeType?: string;
  sizeBytes?: number;
  note?: string;
  uploadedByUserId?: string;
  uploadedByName?: string;
  /** True when file bytes are stored and can be viewed/downloaded from the server. */
  hasContent?: boolean;
  createdAt: Date;
}

export interface RecordTimelineItem {
  id: string;
  type: 'activity' | 'attachment';
  title: string;
  detail?: string;
  actorName?: string;
  createdAt: Date;
  entityType: RecordEntityType;
  entityId: string;
  activity?: ActivityEvent;
  attachment?: RecordAttachment;
}

export interface InventoryReportSummary {
  totalItems: number;
  stockValue: number;
  lowStockCount: number;
  outOfStockCount: number;
}

export interface PurchaseReportSummary {
  openOrders: number;
  orderedSpend: number;
  awaitingReceiptUnits: number;
  unbilledValue: number;
}

export interface ClientRevenueSummary {
  clientId: string;
  clientName: string;
  invoiceCount: number;
  totalBilled: number;
  paidAmount: number;
  outstandingAmount: number;
}

export interface SupplierSpendSummary {
  supplierId: string;
  supplierName: string;
  purchaseOrderCount: number;
  totalOrderedAmount: number;
  totalBilledAmount: number;
  openPayables: number;
  remainingToBill: number;
}

export interface ManagementReportSummary {
  finance: FinanceOverview;
  inventory: InventoryReportSummary;
  purchases: PurchaseReportSummary;
  topClients: ClientRevenueSummary[];
  topSuppliers: SupplierSpendSummary[];
  lowStockItems: InventoryItem[];
  recentActivity: ActivityEvent[];
}

export interface AgingBucket {
  bucket: 'current' | '1_30' | '31_60' | '61_90' | 'over_90';
  amount: number;
}

export interface Expense {
  id: string;
  companyId: string;
  expenseDate: Date;
  category: string;
  vendor?: string;
  amount: number;
  description?: string;
  paymentMethod?: string;
  reference?: string;
  projectId?: string;
  attachmentUrl?: string;
  /** pending: waiting for approval and not yet in the books. */
  approvalStatus?: 'not_required' | 'pending' | 'approved' | 'rejected';
  createdAt: Date;
  updatedAt: Date;
}

export interface FinanceOverview {
  openReceivables: number;
  openPayables: number;
  paidThisMonth: number;
  paidPayablesThisMonth: number;
  billedThisMonth: number;
  expenseReceiptsThisMonth: number;
  revenueThisMonth: number;
  expensesThisMonth: number;
  netProfitThisMonth: number;
  /** What the cash and bank accounts hold. */
  cash: number;
}
