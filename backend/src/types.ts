export type UserRole = 'Admin' | 'Manager' | 'Employee' | 'Accountant';

export interface Company {
  id: string;
  name: string;
  website?: string;
  address?: string;
  logoUrl?: string;
  legalName?: string;
  taxNumber?: string;
  registrationNumber?: string;
  /** Account salaries are paid from (IBAN), and its bank's SWIFT/BIC code, for WPS files. */
  payrollAccount?: string;
  payrollBankCode?: string;
  phone?: string;
  email?: string;
  city?: string;
  country?: string;
  /** Free-form tax/registration details shown on documents (e.g. VAT scheme). */
  taxDetails?: string;
  /** Modules the platform super admin switched off for this company. See permissions/company-modules.ts. */
  disabledModules?: string[];
  /** A TaskFlow Academy practice company: one trainee's sandbox, never mixed with real ones. */
  isTraining?: boolean;
  trainingOwnerUserId?: string;
  /** The company's own look in the app (see branding.ts). Absent = TaskFlow's. */
  branding?: CompanyBranding;
  /** The group this company sits under (companies/tree.ts). Absent = a top company. */
  parentCompanyId?: string;
  /** A group with no register or bank of its own (companies/umbrella.ts). */
  isUmbrella?: boolean;
  /** In a group, but its work (tasks, finance, sales...) stays its own: spec 2026-12-03. */
  keepsSeparate?: boolean;
}

export interface CompanyBranding {
  /** When on, the company's name and logo replace TaskFlow's everywhere in the app. */
  enabled: boolean;
  /** Short name shown in place of "TaskFlow"; falls back to the company name. */
  displayName?: string;
  primaryColor?: string;
  sidebarColor?: string;
  font?: 'default' | 'ibm-plex' | 'tajawal' | 'cairo' | 'inter';
  radius?: 'sharp' | 'soft' | 'round';
  defaultMode?: 'light' | 'dark' | 'system';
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
  /** Purchase orders at or above this amount require approval before ordering. 0 disables the gate. */
  poApprovalThreshold: number;
  /**
   * End-of-service gratuity policy. Deliberately configurable rather than
   * hard-coded: entitlement rules are set by law and by contract, they differ
   * per jurisdiction, and they change. The defaults below follow the common
   * Omani private-sector shape — confirm them against current law and your
   * contracts before relying on the numbers.
   */
  gratuityEnabled: boolean;
  /** Days of wage accrued per year of service, up to gratuityTierYears. */
  gratuityDaysFirstTier: number;
  /** Service years after which the higher rate applies. */
  gratuityTierYears: number;
  /** Days of wage accrued per year of service beyond gratuityTierYears. */
  gratuityDaysAfterTier: number;
  /** No entitlement below this much service. */
  gratuityMinServiceMonths: number;
  updatedAt: Date;
}

/**
 * An amount the business owes that has not been turned into a vendor bill yet.
 * Gathered from the documents that create the obligation, so the origin of
 * every figure stays visible rather than someone re-keying it from memory.
 */
export interface PendingPayable {
  /** What created the obligation. */
  sourceType: 'purchase_order' | 'campaign_deliverable';
  sourceId: string;
  /** Human reference for the source, e.g. PO-0007 or the deliverable title. */
  sourceLabel: string;
  /** Where to go to inspect it. */
  sourceRoute: string;
  /** Extra context: the campaign a deliverable belongs to, or the PO supplier. */
  sourceContext?: string;
  vendorName: string;
  vendorContactId?: string;
  supplierId?: string;
  amount: number;
  currency: string;
  description: string;
  /** Set when part of it has already been billed (purchase orders). */
  alreadyBilled?: number;
  /** 'due' once the goods came or the work was published; 'upcoming' while it is only agreed. */
  stage: 'due' | 'upcoming';
}

/** One employee's accrued end-of-service entitlement at a point in time. */
export interface GratuityLine {
  employeeId: string;
  employeeName: string;
  hireDate?: Date;
  serviceYears: number;
  monthlyWage: number;
  dailyWage: number;
  entitledDays: number;
  entitlement: number;
  reason?: string;
}

export interface GratuityLiabilityReport {
  companyId: string;
  asOf: Date;
  enabled: boolean;
  policy: {
    daysFirstTier: number;
    tierYears: number;
    daysAfterTier: number;
    minServiceMonths: number;
  };
  lines: GratuityLine[];
  totalEntitlement: number;
  alreadyAccrued: number;
  /** What still needs posting to bring the ledger in line. */
  movement: number;
  /**
   * Set by accrueGratuity: the amount this date's accrual entry now carries.
   * Re-running a date replaces its entry rather than adding a second one, so
   * this is the entry's value, not an increment on top of a previous run.
   */
  posted?: number;
}

export interface Position {
  id: string;
  title: string;
  // Positions are global; companyId is kept only for backward compatibility during migration.
  companyId?: string;
}

export interface CompanyRoleAssignment {
  companyId: string;
  role: UserRole;
  positionId?: string;
}

export interface User {
  id: string;
  name: string;
  /** Two-language names; `name` stays filled and on its first side (spec 2026-11-10). */
  nameAr?: string;
  nameEn?: string;
  email: string;
  role: UserRole;
  companyIds: string[];
  positionId?: string;
  companyRoles?: CompanyRoleAssignment[];
  avatar?: string;
  password: string;
  // Platform-wide super-admin flag — separate from per-company Admin role.
  // Grants access to /admin (cross-company KPIs, impersonation, backups,
  // system tools). Default false. Only granted explicitly.
  isSuperAdmin?: boolean;
  /** The one person who decides who is a super admin (set on the server only). */
  isPlatformOwner?: boolean;
  /** On the signed-in person: decides who is a super admin and what the standard roles hold. */
  controlsPlatform?: boolean;
  // Commission profile (configured at user creation / by manager)
  commissionEligible?: boolean;
  defaultCommissionRate?: number;            // percentage 0–100
  defaultCommissionBasis?: CommissionBasis;
  costRatePerHour?: number;                  // for Profit-basis math
  /** Where the person works, set by the super admin (companies/work-scope.ts). */
  workScope?: import('./companies/work-scope').WorkScope | null;
}

export type ContributionRole =
  | 'Sales'
  | 'Account Manager'
  | 'Project Lead'
  | 'Contributor'
  | 'Other';

export const contributionRoles: ContributionRole[] = [
  'Sales',
  'Account Manager',
  'Project Lead',
  'Contributor',
  'Other',
];

export type ContributionSourceType = 'opportunity' | 'project' | 'task' | 'invoice';

export interface Contribution {
  id: string;
  companyId: string;
  userId: string;
  userName?: string;
  sourceType: ContributionSourceType;
  sourceId: string;
  role: ContributionRole;
  roleNote?: string;
  weightPercent: number;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type TaskStatus = 'To Do' | 'In Progress' | 'Waiting' | 'In Review' | 'Done';
export const taskStatuses: TaskStatus[] = ['To Do', 'In Progress', 'Waiting', 'In Review', 'Done'];
export type TaskPriority = 'Low' | 'Medium' | 'High' | 'Urgent';
export const taskPriorities: TaskPriority[] = ['Low', 'Medium', 'High', 'Urgent'];
export type ProjectVisibility = 'Public' | 'Private';

export interface Project {
  id: string;
  name: string;
  /** Two-language names; `name` stays filled and on its first side (spec 2026-11-10). */
  nameAr?: string;
  nameEn?: string;
  description: string;
  color: string;
  companyId: string;
  /** In a group with no register: the company this work is for (companies/work-home.ts). */
  forCompanyId?: string;
  visibility: ProjectVisibility;
  memberIds?: string[];
  clientId?: string;
  /** Planning, Active, On Hold, Done or Archived (projects/project-plan.ts). */
  status?: import('./projects/project-plan').ProjectStatus;
  priority?: import('./projects/project-plan').ProjectPriority;
  /** The first planned start, once the project was moved to another date. */
  postponedFrom?: string;
  /** ISO dates; null on an update clears them. */
  startDate?: string | null;
  endDate?: string | null;
  /** Planned spend in the company currency; null on an update clears it. */
  budget?: number | null;
}

export interface TimeEntry {
  id: string;
  companyId: string;
  taskId: string;
  userId: string;
  userName?: string;
  minutes: number;
  spentOn: Date;
  note?: string;
  /** Labor cost = minutes/60 × the user's cost rate at log time (0 if unknown). */
  cost?: number;
  createdAt: Date;
}

export interface Task {
  id: string;
  /** One per person when two or more share the task (tasks/task-parts.ts); empty otherwise. */
  parts?: import('./tasks/task-parts').TaskPart[];
  /** Checklist steps ticked out of all (tasks/task-checklist.ts). */
  checklist?: { done: number; total: number };
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  createdAt: Date;
  dueDate?: Date;
  assignedUserIds?: string[];
  tags: string[];
  companyId: string;
  /** In a group with no register: the company this work is for (companies/work-home.ts). */
  forCompanyId?: string;
  projectId: string;
  color?: string;
  dependencies?: string[];
  parentTaskId?: string;
  // The user who created the task. Used together with isPrivate to scope
  // visibility of personal tasks.
  ownerId?: string;
  // A private task is visible only to its owner and assignees — it overrides
  // the role-based (Manager/Admin sees all) default and the project cascade.
  isPrivate?: boolean;
  /** Repeats on completion (tasks/task-recurrence.ts); null on an update stops it. */
  recurrence?: import('./tasks/task-recurrence').TaskRecurrence | null;
  /** The next round, once this one was finished. */
  recurrenceNextId?: string;
  /** The project stage this task belongs to (project_milestones). null on an update clears it. */
  milestoneId?: string | null;
  /** First day of a task that spans days; dueDate is the last. null on an update clears it. */
  startDate?: Date | null;
  /** How long it should take, in minutes; null on an update clears it. */
  estimateMinutes?: number | null;
  /** When it was last marked Done (kept by the database). */
  completedAt?: Date;
  /** Time logged on it so far, in minutes (read only). */
  loggedMinutes?: number;
  invoiceImage?: string;
  invoiceVendor?: string;
  invoiceNumber?: string;
  invoiceAmount?: number;
  invoiceDate?: Date;
  generatedInvoiceId?: string;
}

export interface Comment {
  id: string;
  taskId: string;
  userId: string;
  content: string;
  createdAt: Date;
}

export interface Client {
  id: string;
  reference: string;
  name: string;
  /** Two-language names; `name` stays filled and on its first side (spec 2026-11-10). */
  nameAr?: string;
  nameEn?: string;
  email: string;
  address: string;
  companyId: string;
  contactName?: string;
  phone?: string;
  vatNumber?: string;
  creditLimit?: number;
  creditNumber?: string;
  paymentMethod?: string;
  status?: 'Lead' | 'Active' | 'At Risk' | 'Inactive';
  notes?: string;
  flexiEnabled?: boolean;
  flexiUpfrontPct?: number | null;
  flexiMaxMonths?: number | null;
  flexiState?: 'active' | 'frozen' | 'closed' | null;
  /** The contact behind this row, and its link to the same record in other group companies (wave 3). */
  contactId?: string;
  groupLinkId?: string | null;
}

export interface Supplier {
  id: string;
  reference: string;
  companyId: string;
  name: string;
  contactName?: string;
  email?: string;
  phone?: string;
  paymentTermsDays?: number;
  notes?: string;
  isActive: boolean;
  /** The contact behind this row, and its link to the same record in other group companies (wave 3). */
  contactId?: string;
  groupLinkId?: string | null;
}

export interface InventoryItem {
  id: string;
  companyId: string;
  sku: string;
  barcode?: string;
  /** Batches arrive in quarantine and need a passed inspection before they can ship. */
  requiresQc?: boolean;
  name: string;
  /** Two-language names; `name` stays filled and on its first side (spec 2026-11-10). */
  nameAr?: string;
  nameEn?: string;
  category: string;
  unit: string;
  vatApplicable: boolean;
  tracksInventory: boolean;
  onHand: number;
  reorderPoint: number;
  unitCost: number;
  salePrice?: number;
  preferredVendor?: string;
  preferredSupplierId?: string;
  location?: string;
  customFields?: Record<string, unknown>;
  /** Set when the item was removed but its history had to stay. */
  archivedAt?: Date;
  /** Shared by copies of the same item in other companies of the group (wave 3). */
  groupLinkId?: string | null;
}

export interface RecipeComponent {
  id: string;
  recipeId: string;
  componentItemId: string;
  /** Quantity of the component consumed to produce one batch. */
  quantity: number;
}

export interface Recipe {
  id: string;
  companyId: string;
  name: string;
  /** Finished-good inventory item this recipe produces. */
  outputItemId: string;
  /** Units of the finished good produced per batch. */
  outputQuantity: number;
  components: RecipeComponent[];
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type WorkOrderStatus = 'planned' | 'in_progress' | 'completed' | 'cancelled';

export interface WorkOrder {
  id: string;
  companyId: string;
  reference: string;
  recipeId: string;
  recipeName: string;
  outputItemId: string;
  batches: number;
  /** batches × recipe.outputQuantity, snapshotted at creation. */
  expectedQuantity: number;
  /** Actual good units produced (set on completion). */
  producedQuantity: number;
  /** Total component cost consumed (set on completion). */
  materialCost: number;
  status: WorkOrderStatus;
  notes?: string;
  createdAt: Date;
  completedAt?: Date;
}

export type StockCountStatus = 'draft' | 'posted';

export interface StockCountLine {
  id: string;
  countId: string;
  inventoryItemId: string;
  sku: string;
  name: string;
  unit: string;
  /** On-hand snapshot at the time the count was opened. */
  systemQty: number;
  /** Physically counted quantity; null until entered. */
  countedQty: number | null;
  /** countedQty − systemQty (0 until counted). */
  variance: number;
}

export interface StockCount {
  id: string;
  companyId: string;
  reference: string;
  location?: string;
  status: StockCountStatus;
  notes?: string;
  lines: StockCountLine[];
  createdAt: Date;
  postedAt?: Date;
}

/** Quarantine: received, awaiting QC. Rejected: failed QC; never shipped or used. */
export type InventoryLotStatus = 'Active' | 'Depleted' | 'Expired' | 'Quarantine' | 'Rejected';

/**
 * A received batch/lot of an inventory item, tracked separately for expiry and
 * FEFO (first-expiry-first-out) consumption. `quantity` is what remains on hand
 * for this lot; the sum of a tracked item's active lots should reconcile with
 * the item's `onHand`.
 */
export interface InventoryLot {
  id: string;
  companyId: string;
  inventoryItemId: string;
  lotNumber: string;
  location: string;
  quantity: number;
  initialQuantity: number;
  unitCost: number;
  expiryDate?: Date;
  manufactureDate?: Date;
  supplierId?: string;
  receivedAt: Date;
  status: InventoryLotStatus;
  note?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type CustomFieldEntityType = 'contact' | 'inventory_item';
export const customFieldEntityTypes: CustomFieldEntityType[] = ['contact', 'inventory_item'];

export type CustomFieldType = 'text' | 'number' | 'date' | 'boolean' | 'select';
export const customFieldTypes: CustomFieldType[] = ['text', 'number', 'date', 'boolean', 'select'];

export interface CustomFieldDefinition {
  id: string;
  companyId: string;
  entityType: CustomFieldEntityType;
  /** Stable machine key used in the entity's customFields map. */
  key: string;
  label: string;
  fieldType: CustomFieldType;
  /** Allowed values for a 'select' field. */
  options?: string[];
  required: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

export type PurchaseOrderStatus =
  | 'Draft'
  | 'Ordered'
  | 'Partially Received'
  | 'Received'
  | 'Cancelled';

export interface PurchaseOrderLineItem {
  inventoryItemId?: string;
  sku?: string;
  description: string;
  quantity: number;
  unitCost: number;
  lineTotal: number;
}

export type PurchaseOrderApprovalStatus =
  | 'not_required'
  | 'pending'
  | 'approved'
  | 'rejected';

export interface PurchaseOrder {
  id: string;
  companyId: string;
  orderNumber: string;
  supplierName: string;
  supplierId?: string;
  contactId?: string;
  orderDate: Date;
  expectedDate?: Date;
  status: PurchaseOrderStatus;
  items: PurchaseOrderLineItem[];
  totalAmount: number;
  notes?: string;
  receivedAt?: Date;
  approvalStatus: PurchaseOrderApprovalStatus;
  approvedBy?: string;
  approvedAt?: Date;
  rejectionReason?: string;
  /** The RFQ whose awarded quote this order came from. */
  rfqId?: string;
}

export type PurchaseRequisitionStatus =
  | 'Draft'
  | 'Submitted'
  | 'Approved'
  | 'Rejected'
  | 'Converted';

export interface PurchaseRequisitionLineItem {
  inventoryItemId?: string;
  sku?: string;
  description: string;
  quantity: number;
  estimatedUnitCost: number;
}

/**
 * An internal request to purchase, approved before it becomes a PO. Sits
 * upstream of PurchaseOrder: Draft → Submitted → Approved → Converted (to a PO).
 */
export interface PurchaseRequisition {
  id: string;
  companyId: string;
  requisitionNumber: string;
  requestedByUserId?: string;
  department?: string;
  status: PurchaseRequisitionStatus;
  items: PurchaseRequisitionLineItem[];
  neededBy?: Date;
  notes?: string;
  preferredSupplierId?: string;
  approvedByUserId?: string;
  approvedAt?: Date;
  rejectionReason?: string;
  purchaseOrderId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type RfqStatus = 'draft' | 'sent' | 'awarded' | 'closed';

export interface RfqLineItem {
  description: string;
  quantity: number;
  unit?: string;
}

export interface RfqQuote {
  id: string;
  rfqId: string;
  supplierId?: string;
  supplierName: string;
  totalAmount: number;
  leadTimeDays?: number;
  notes?: string;
  submittedAt: Date;
}

export interface Rfq {
  id: string;
  companyId: string;
  reference: string;
  title: string;
  status: RfqStatus;
  items: RfqLineItem[];
  quotes: RfqQuote[];
  notes?: string;
  awardedQuoteId?: string;
  /** The purchase order the awarded quote became. */
  purchaseOrderId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PurchaseReceiptLine {
  lineIndex: number;
  inventoryItemId?: string;
  sku?: string;
  description: string;
  quantity: number;
  unitCost: number;
  /** Batch/lot captured at receipt — creates a tracked InventoryLot when set. */
  lotNumber?: string;
  expiryDate?: Date;
  manufactureDate?: Date;
}

export interface PurchaseReceipt {
  id: string;
  companyId: string;
  purchaseOrderId: string;
  receivedAt: Date;
  notes?: string;
  items: PurchaseReceiptLine[];
}

export interface Warehouse {
  id: string;
  companyId: string;
  /** Display name — also the location key used by stock balances/movements. */
  name: string;
  code?: string;
  address?: string;
  isDefault: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface InventoryLocationBalance {
  companyId: string;
  inventoryItemId: string;
  location: string;
  quantity: number;
}

export interface InventoryIssue {
  id: string;
  companyId: string;
  inventoryItemId: string;
  quantity: number;
  location: string;
  issuedAt: Date;
  issuedTo?: string;
  note?: string;
  projectId?: string;
  taskId?: string;
}

export interface InventoryTransfer {
  id: string;
  companyId: string;
  inventoryItemId: string;
  quantity: number;
  fromLocation: string;
  toLocation: string;
  transferredAt: Date;
  note?: string;
}

export type StockMovementType =
  | 'Opening'
  | 'Receipt'
  | 'Adjustment'
  | 'Issue'
  | 'Transfer Out'
  | 'Transfer In';

export interface StockMovement {
  id: string;
  companyId: string;
  inventoryItemId: string;
  movementType: StockMovementType;
  quantityChange: number;
  unitCost?: number;
  referenceType?:
    | 'opening'
    | 'purchase_order'
    | 'manual_adjustment'
    | 'inventory_issue'
    | 'inventory_transfer'
    | 'delivery'
    | 'inventory_lot'
    | 'customer_return';
  referenceId?: string;
  /** The batch/lot this movement received into or consumed from, when tracked. */
  lotId?: string;
  note?: string;
  createdAt: Date;
}

export type InvoiceStatus = 'Draft' | 'Sent' | 'Paid' | 'Overdue';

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
  /** Optional per-line discount; percent (0–100) or fixed amount off the gross. */
  discount?: number;
  discountType?: LineDiscountType;
  amount: number;
  /** Values for template-defined custom columns, keyed by column id. */
  custom?: Record<string, string>;
  /** How VAT applies to this line; absent means standard-rated. */
  vatTreatment?: VatTreatment;
  /**
   * 'discount': the discount on the invoice total. Its amount is negative and
   * it prints in the totals, not as a row. At most one, never more than the rest.
   */
  lineType?: 'discount';
}

export type VatTreatment = 'standard' | 'zero' | 'exempt' | 'out_of_scope';

export type ReviewFlag = 'yellow' | 'red';

export interface Invoice {
  id: string;
  invoiceNumber: string;
  companyId: string;
  clientId: string;
  contactId?: string;
  salesOrderId?: string;
  templateId?: string;
  /** Frozen copy of the template used at issue time, so edits never change issued invoices. */
  templateSnapshot?: InvoiceTemplate;
  issueDate: Date;
  dueDate: Date;
  lineItems: InvoiceLineItem[];
  total: number;
  status: InvoiceStatus;
  notes?: string;
  /** The client's purchase order (LPO) number, printed on the invoice. */
  clientPoNumber?: string;
  /** Internal: the finance team's review mark. Yellow needs checking, red needs correcting. Never shown to the client or vendor. */
  reviewFlag?: ReviewFlag;
  reviewNote?: string;
  currency?: string;
  /**
   * Units of company (base) currency per unit of `currency`. 1 when the invoice
   * is in the company's own currency. The ledger always records base-currency
   * amounts, so foreign-currency invoices must carry a rate.
   */
  exchangeRate?: number;
  taxRate?: number;
  sentAt?: Date;
  paidAt?: Date;
  paidAmount?: number;
  outstandingAmount?: number;
  /** Total of issued credit notes applied to this invoice. */
  creditedAmount?: number;
  campaignId?: string;
}

export interface CreditNoteLineItem {
  description: string;
  amount: number;
}

export interface CreditNote {
  id: string;
  companyId: string;
  /** Invoice this credit note adjusts (optional — a standalone credit is allowed). */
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
export type SalesOrderFulfillmentStatus = 'Unfulfilled' | 'Partially Fulfilled' | 'Fulfilled';

export interface SalesOrderLineItem {
  inventoryItemId?: string;
  sku?: string;
  description: string;
  /** The picked item's name in each language; a document prints its own. Absent on hand-written lines. */
  descriptionAr?: string;
  descriptionEn?: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  discountType?: LineDiscountType;
  lineTotal: number;
  /** A heading row inside a quotation's table; no price, no stock (spec 2026-11-19 §4.5). Absent = a normal line. */
  lineType?: 'section';
  /** Shown with its price, left out of the totals. Quotations only. */
  optional?: boolean;
  /** Longer text printed under the line. */
  details?: string;
  /** Unit the quantity counts in ("day", "pcs"). */
  unit?: string;
}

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

/** Stored quotation states. `Expired` is derived on read from `validUntil`. */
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
  language?: DocumentLanguage;
  /** The salesperson handling the quote. */
  ownerUserId?: string;
  ownerName?: string;
  /** Text written for this quote, by slot; only on single-quote responses. */
  content?: Record<string, unknown>;
  salesOrderId?: string;
  invoiceId?: string;
  sentAt?: Date;
  acceptedAt?: Date;
  declinedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type DocumentLanguage = 'ar' | 'en';

export type DeliveryStatus = 'Pending' | 'Shipped' | 'Delivered' | 'Cancelled';

/** What happens to returned goods: back on the shelf, or written off. */
export type ReturnCondition = 'Restock' | 'Scrap';
export type CustomerReturnStatus = 'Draft' | 'Received' | 'Cancelled';

export interface CustomerReturnLine {
  deliveryLineIndex: number;
  inventoryItemId?: string;
  description: string;
  quantity: number;
  condition: ReturnCondition;
  /** Carrying cost per unit, fixed when the goods are received. */
  unitCost?: number;
}

/** Goods a client sends back against a shipped delivery (RMA). */
export interface CustomerReturn {
  id: string;
  companyId: string;
  returnNumber: string;
  deliveryId: string;
  salesOrderId: string;
  clientId: string;
  status: CustomerReturnStatus;
  reason?: string;
  items: CustomerReturnLine[];
  creditNoteId?: string;
  receivedAt?: Date;
  createdAt: Date;
}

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
  /** Frozen delivery-note design selected when the delivery was created. */
  templateSnapshot?: InvoiceTemplate;
  createdAt: Date;
}

export type InvoiceTemplateLayout = 'classic' | 'modern' | 'compact' | 'letterhead';

export type InvoiceColumnKey = 'sku' | 'description' | 'quantity' | 'unitPrice' | 'amount' | 'custom';
export type InvoiceColumnAlign = 'left' | 'center' | 'right';

export interface InvoiceColumn {
  id: string;
  key: InvoiceColumnKey;
  label: string;
  visible: boolean;
  width?: number; // percentage of table width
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

export const templateDocTypes = [
  'invoice',
  'delivery',
  'bill',
  'quote',
  'letter',
  'memo',
  'certificate',
  'statement',
  'custom',
] as const;
export type TemplateDocType = (typeof templateDocTypes)[number];

/**
 * Kinds a company issues under its register (numbering, tax, bank): their
 * template needs an issuing company. The others are work documents that may
 * live in a group with no register of its own.
 */
export const legalTemplateDocTypes: readonly TemplateDocType[] = ['invoice', 'delivery', 'bill', 'quote'];
export const isLegalTemplateType = (type: TemplateDocType): boolean => legalTemplateDocTypes.includes(type);

// ── General document builder ───────────────────────────────────────────────
// Reusable letterhead-backed documents (letters, memos, quotes, certificates)
// with merge fields. Layout JSON (doc, letterhead) is owned by the frontend
// engine; the backend stores it opaquely.

export type DocumentType = 'letter' | 'memo' | 'quote' | 'certificate' | 'statement' | 'custom';

/** Which system record a document template merges data from. */
export type DocumentDataSource =
  | 'none'
  | 'client'
  | 'invoice'
  | 'contact'
  | 'delivery_note'
  | 'opportunity'
  | 'sales_order';

export interface DocumentManualField {
  /** Token key, e.g. 'subject' → {{subject}}. */
  key: string;
  label: string;
}

export interface DocumentTemplate {
  id: string;
  companyId: string;
  name: string;
  type: DocumentType;
  dataSource: DocumentDataSource;
  /** Letterhead page setup (firstPage/continuation backgrounds, contentBox, pageSize). */
  letterhead?: unknown;
  /** Block tree (the design). */
  doc?: unknown;
  manualFields: DocumentManualField[];
  createdAt: Date;
  updatedAt: Date;
}

export type DocumentStatus = 'draft' | 'final';

/** A produced document instance, bound to a record with a frozen design snapshot. */
export interface DocumentRecord {
  id: string;
  companyId: string;
  templateId: string;
  templateName?: string;
  /** Canonical typed-template category for documents created by the shared builder. */
  templateType?: TemplateDocType;
  /** Frozen canonical template selected when this document was created. */
  templateSnapshot?: InvoiceTemplate;
  title: string;
  recordType?: DocumentDataSource;
  recordId?: string;
  /** Manual field values entered for this document. */
  fieldValues: Record<string, string>;
  /** Frozen copy of the template design at creation, so template edits never change it. */
  docSnapshot?: unknown;
  letterheadSnapshot?: unknown;
  status: DocumentStatus;
  /** Library section and privacy, as on RecordAttachment. */
  sectionId?: string;
  isPrivate?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** What a company puts on its papers (finance/company-identity.ts). */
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
  /** On a template with no design of its own that follows the identity, or did: the room the letterhead leaves, in mm. */
  pageSpace?: CompanyIdentity['space'];
  name: string;
  /** Which document this template designs. Defaults to 'invoice'. */
  docType?: TemplateDocType;
  layout: InvoiceTemplateLayout;
  isDefault: boolean;
  primaryColor: string;
  accentColor: string;
  // Clearable assets/text: null is an explicit "remove" on update.
  logoUrl?: string | null;
  headerImageUrl?: string | null;
  footerImageUrl?: string | null;
  letterheadPdfUrl?: string | null;
  /** Rasterized first page of the letterhead PDF, used as the page background. */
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
  sectionBreaks?: InvoiceSectionKey[];
  /** Document-builder model (opaque JSON owned by the frontend engine). */
  doc?: unknown;
  createdAt: Date;
  updatedAt: Date;
}

export type InvoiceSectionKey = 'billing' | 'items' | 'payment' | 'terms' | 'notes' | 'signature' | 'qr';
export const invoiceSectionKeys: InvoiceSectionKey[] = ['billing', 'items', 'payment', 'terms', 'notes', 'signature', 'qr'];

export interface Payment {
  id: string;
  invoiceId: string;
  amount: number;
  method?: string;
  note?: string;
  paidAt: Date;
}

export type LedgerAccountType =
  | 'Asset'
  | 'Liability'
  | 'Equity'
  | 'Revenue'
  | 'Expense';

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

export interface JournalEntryLine {
  id: string;
  accountId: string;
  description?: string;
  debit: number;
  credit: number;
  /** The group company on the other side of an intercompany line (1160/2050). */
  partnerCompanyId?: string | null;
}

export interface JournalEntry {
  id: string;
  companyId: string;
  sourceType: 'manual' | 'invoice' | 'delivery_cogs' | 'invoice_payment' | 'vendor_bill' | 'vendor_bill_payment' | 'purchase_receipt' | 'expense' | 'payroll' | 'gratuity_accrual' | 'fx_revaluation' | 'commission_accrual' | 'commission_payment' | 'commission_reversal' | 'campaign_expense' | 'credit_note' | 'journal_reversal' | 'delivery_cogs_reversal' | 'customer_return' | 'bank_statement' | 'depreciation' | 'asset_disposal' | 'asset_purchase';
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
  sourceType: JournalEntry['sourceType'];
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
  /** The part of the totals that is trade with each company of the same group: a group holding both leaves it out of its own profit. */
  intercompany: Array<{ companyId: string; revenue: number; expenses: number; stock: number }>;
}

export type VendorBillStatus = 'Draft' | 'Approved' | 'Paid' | 'Overdue';

export interface VendorBill {
  /** Internal: the finance team's review mark. Yellow needs checking, red needs correcting. Never shown to the client or vendor. */
  reviewFlag?: ReviewFlag;
  reviewNote?: string;
  id: string;
  companyId: string;
  vendorName: string;
  supplierId?: string;
  purchaseOrderId?: string;
  campaignId?: string;
  billNumber: string;
  referenceInvoiceNumber?: string;
  issueDate: Date;
  dueDate: Date;
  /** Gross (tax-inclusive) amount payable to the vendor. */
  amount: number;
  /** VAT percentage included in `amount`; drives recoverable input tax. */
  taxRate?: number;
  /** How VAT applies; absent means standard when there is a rate, otherwise not stated. */
  vatTreatment?: VatTreatment;
  status: VendorBillStatus;
  notes?: string;
  expenseAccountId?: string;
  /** Template used to render the bill document; falls back to the default. */
  templateId?: string;
  paidAt?: Date;
  paidAmount?: number;
  outstandingAmount?: number;
  /** Where this bill came from. Computed on read, never stored. */
  source?: VendorBillSource;
}

/** What generated a vendor bill, so a row can link back to its origin. */
export interface VendorBillSource {
  type: 'purchase_order' | 'campaign_deliverable' | 'manual';
  label: string;
  route?: string;
  context?: string;
}

export type BillMatchStatus = 'matched' | 'no_po' | 'variance';

/** Three-way match of a vendor bill against its PO (ordered) and GRNs (received). */
export interface BillMatch {
  billId: string;
  billNumber: string;
  vendorName: string;
  billedTotal: number;
  purchaseOrderId?: string;
  orderNumber?: string;
  orderedTotal: number;
  receivedTotal: number;
  /** billedTotal − orderedTotal. */
  priceVariance: number;
  /** receivedTotal − orderedTotal. */
  receiptVariance: number;
  status: BillMatchStatus;
}

export interface VendorBillPayment {
  id: string;
  billId: string;
  amount: number;
  method?: string;
  note?: string;
  paidAt: Date;
  /** Intercompany: the seller's invoice payment this one matches. */
  matchedPaymentId?: string;
}

export interface PurchaseOrderPayableSummary {
  purchaseOrderId: string;
  companyId: string;
  orderNumber: string;
  supplierId?: string;
  supplierName: string;
  orderStatus: PurchaseOrderStatus;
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

// ============================================================
// WhatsApp (Green API) integration
// ============================================================

export type WhatsAppInstanceState =
  | 'notAuthorized'
  | 'authorized'
  | 'blocked'
  | 'sleepMode'
  | 'starting'
  | 'yellowCard'
  | 'unknown';

/** green = Green API (QR-linked number); cloud = Meta's official Cloud API. */
export type WhatsAppProvider = 'green' | 'cloud';

export interface WhatsAppInstance {
  id: string;
  companyId: string;
  provider: WhatsAppProvider;
  /** Green: instance id. Cloud: the Phone Number ID. */
  idInstance: string;
  /** Cloud only: the WhatsApp Business Account ID (for templates). */
  wabaId?: string;
  /** Cloud only: whether an app secret is stored (webhook signatures). */
  hasAppSecret?: boolean;
  // apiToken and appSecret are intentionally never returned to the frontend.
  phoneNumber?: string;
  displayName?: string;
  state: WhatsAppInstanceState;
  webhookToken: string;
  lastSyncedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type WhatsAppMessageDirection = 'outbound' | 'inbound';
/** `file` is what older rows carry for any attachment. */
export type WhatsAppMessageType = 'text' | 'file' | 'image' | 'document' | 'audio' | 'video';
export type WhatsAppMessageStatus =
  | 'pending'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed';

export interface WhatsAppMessage {
  id: string;
  companyId: string;
  instanceId: string;
  direction: WhatsAppMessageDirection;
  externalId?: string;
  chatId: string;
  phone: string;
  contactId?: string;
  type: WhatsAppMessageType;
  body: string;
  /** A provider link, `cloud-media:<id>` (Meta, through our proxy) or `wa-file:<id>` (a file we sent). */
  mediaUrl?: string;
  fileName?: string;
  mimeType?: string;
  /** Provider id of the message this one answers (a quoted reply). */
  replyToExternalId?: string;
  status: WhatsAppMessageStatus;
  error?: string;
  contextEntityType?: string;
  contextEntityId?: string;
  actorUserId?: string;
  actorName?: string;
  sentAt?: Date;
  deliveredAt?: Date;
  readAt?: Date;
  receivedAt?: Date;
  createdAt: Date;
}

export type WhatsAppChatVisibility = 'shared' | 'private';

/** open = ours to answer; waiting = we answered, the customer's turn; done = closed until they write again. */
export type WhatsAppChatStatus = 'open' | 'waiting' | 'done';

export interface WhatsAppChatSettings {
  companyId: string;
  chatId: string;
  visibility: WhatsAppChatVisibility;
  ownerUserId?: string;
  /** Who answers this chat. */
  assigneeUserId?: string;
  status: WhatsAppChatStatus;
  labels: string[];
  updatedAt: Date;
}

/** A staff note inside a chat; never sent to the customer. */
export interface WhatsAppNote {
  id: string;
  companyId: string;
  chatId: string;
  body: string;
  authorUserId?: string;
  authorName?: string;
  createdAt: Date;
}

/** What fills one {{n}} of a campaign's template. */
export type WhatsAppCampaignVariable = { source: 'name' } | { source: 'text'; value: string };
export type WhatsAppCampaignStatus = 'draft' | 'running' | 'paused' | 'done' | 'cancelled';
export type WhatsAppRecipientStatus = 'queued' | 'sent' | 'failed' | 'skipped';

export interface WhatsAppCampaign {
  id: string;
  companyId: string;
  name: string;
  templateName: string;
  templateLanguage: string;
  variables: WhatsAppCampaignVariable[];
  status: WhatsAppCampaignStatus;
  createdByUserId?: string;
  createdByName?: string;
  createdAt: Date;
  startedAt?: Date;
  finishedAt?: Date;
}

export interface WhatsAppCampaignRecipient {
  id: string;
  campaignId: string;
  contactId?: string;
  name?: string;
  phone: string;
  status: WhatsAppRecipientStatus;
  messageId?: string;
  error?: string;
  sentAt?: Date;
}

/** Welcome and away messages of a company. */
export interface WhatsAppAutomation {
  welcomeEnabled: boolean;
  welcomeText: string;
  awayEnabled: boolean;
  awayText: string;
}

/** A saved text, inserted in the message box by its short code. */
export interface WhatsAppQuickReply {
  id: string;
  companyId: string;
  shortcut: string;
  body: string;
  createdAt: Date;
  updatedAt: Date;
}

export type ContactKind = 'Organization' | 'Person';
export type ContactRoleType = 'Lead' | 'Client' | 'Vendor' | 'Influencer' | 'Partner';
export type ContactRoleSource = 'Manual' | 'SalesOrder' | 'PurchaseOrder' | 'Invoice' | 'VendorBill' | 'Quotation';

export type LeadStatus = 'New' | 'Qualified' | 'Follow-up' | 'Proposal' | 'Won' | 'Lost' | 'Archived';
export type LeadSource = 'Instagram' | 'TikTok' | 'WhatsApp' | 'Referral' | 'Website' | 'Campaign' | 'Former Client' | 'Other';
export type ContactPriority = 'High' | 'Medium' | 'Low';

export const leadStatuses: LeadStatus[] = ['New', 'Qualified', 'Follow-up', 'Proposal', 'Won', 'Lost', 'Archived'];
export const leadSources: LeadSource[] = ['Instagram', 'TikTok', 'WhatsApp', 'Referral', 'Website', 'Campaign', 'Former Client', 'Other'];
export const contactPriorities: ContactPriority[] = ['High', 'Medium', 'Low'];

export interface Contact {
  id: string;
  companyId: string;
  /** A contact of a group's book that a company kept before the move (migration 191): the company it came from. */
  originCompanyId?: string | null;
  kind: ContactKind;
  name: string;
  /** Two-language names; `name` stays filled and on its first side (spec 2026-11-10). */
  nameAr?: string;
  nameEn?: string;
  legalName?: string;
  contactPerson?: string;
  email?: string;
  phone?: string;
  address?: string;
  taxNumber?: string;
  tags?: string[];
  notes?: string;
  roles?: ContactRoleType[];
  clientId?: string;
  supplierId?: string;
  // CRM fields
  leadStatus?: LeadStatus;
  leadSource?: LeadSource;
  priority?: ContactPriority;
  ownerUserId?: string;
  ownerName?: string;
  nextFollowupDate?: Date;
  nextFollowupNote?: string;
  convertedToClientAt?: Date;
  visibility?: 'Public' | 'Private';
  influencerPlatform?: string;
  influencerHandle?: string;
  influencerNiche?: string;
  followerCount?: number;
  engagementRate?: number;
  rateCardAmount?: number;
  location?: string;
  languages?: string[];
  availabilityStatus?: string;
  // Per-platform social accounts for an influencer contact.
  influencerAccounts?: InfluencerAccount[];
  /** Where we pay this contact (an influencer, a vendor): the payout_details field. */
  payoutAccounts?: PayoutAccount[];
  customFields?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
  /** Shared by copies of the same contact in other companies of the group (wave 3). */
  groupLinkId?: string | null;
}

export type PayoutMethod = 'Bank transfer' | 'Cash' | 'Wallet' | 'Other';
export const payoutMethods: PayoutMethod[] = ['Bank transfer', 'Cash', 'Wallet', 'Other'];

/** One way to pay a contact. A bank transfer needs an account number or an IBAN. */
export interface PayoutAccount {
  id: string;
  method: PayoutMethod;
  accountHolder?: string;
  bankName?: string;
  accountNumber?: string;
  iban?: string;
  swift?: string;
  currency?: string;
  /** Wallet or phone number, for a wallet payment. */
  walletNumber?: string;
  notes?: string;
  /** The account a payment goes to unless someone picks another. */
  isDefault?: boolean;
}

export type InfluencerPlatform = 'Instagram' | 'TikTok' | 'Snapchat' | 'Facebook' | 'YouTube' | 'X' | 'Other';
export const influencerPlatforms: InfluencerPlatform[] = ['Instagram', 'TikTok', 'Snapchat', 'Facebook', 'YouTube', 'X', 'Other'];

export interface InfluencerAccount {
  id: string;
  platform: InfluencerPlatform;
  handle?: string;
  url?: string;
  followers?: number;
  avgViews?: number;
  engagementRate?: number;
  /** Manual estimate of average reach/impressions, set by the employee. */
  estimatedAvg?: number;
  notes?: string;
  /** When followers and engagement were last updated from Instagram by the Discover directory. */
  syncedAt?: string;
}

export interface ContactRole {
  id: string;
  contactId: string;
  companyId: string;
  role: ContactRoleType;
  source: ContactRoleSource;
  createdAt: Date;
}

export type ActivityCategory = 'Call' | 'WhatsApp' | 'Email' | 'Meeting' | 'Proposal Sent' | 'Follow-up' | 'Note' | 'Other';
export const activityCategories: ActivityCategory[] = ['Call', 'WhatsApp', 'Email', 'Meeting', 'Proposal Sent', 'Follow-up', 'Note', 'Other'];

// ── Follow-ups (first-class) ───────────────────────────────────────────────
/** What a follow-up can be attached to. */
export type FollowUpEntityType = 'contact' | 'opportunity' | 'invoice';
export const followUpEntityTypes: FollowUpEntityType[] = ['contact', 'opportunity', 'invoice'];
export type FollowUpStatus = 'open' | 'completed' | 'snoozed' | 'cancelled';
export const followUpStatuses: FollowUpStatus[] = ['open', 'completed', 'snoozed', 'cancelled'];
export type FollowUpPriority = 'low' | 'normal' | 'high' | 'urgent';
export const followUpPriorities: FollowUpPriority[] = ['low', 'normal', 'high', 'urgent'];
export type FollowUpChannel = 'Call' | 'WhatsApp' | 'Email' | 'Meeting' | 'Task';
export const followUpChannels: FollowUpChannel[] = ['Call', 'WhatsApp', 'Email', 'Meeting', 'Task'];
/** Structured outcome captured when a follow-up is completed. */
export type FollowUpOutcome =
  | 'connected'
  | 'no_answer'
  | 'left_voicemail'
  | 'busy'
  | 'wrong_number'
  | 'booked_meeting'
  | 'not_interested'
  | 'sent'
  | 'replied'
  | 'bounced'
  | 'opted_out'
  | 'held'
  | 'no_show'
  | 'rescheduled'
  | 'done';
export const followUpOutcomes: FollowUpOutcome[] = [
  'connected', 'no_answer', 'left_voicemail', 'busy', 'wrong_number', 'booked_meeting',
  'not_interested', 'sent', 'replied', 'bounced', 'opted_out', 'held', 'no_show', 'rescheduled', 'done',
];

/** A first-class follow-up: a scheduled next action against a contact, deal, or invoice. */
export interface FollowUp {
  id: string;
  companyId: string;
  /** The primary owner (the rep on point). */
  ownerUserId?: string;
  ownerName?: string;
  /** Additional teammates invited to collaborate on this follow-up (not a transfer of ownership). */
  assignees?: FollowUpAssignee[];
  entityType: FollowUpEntityType;
  entityId: string;
  title?: string;
  type: string;
  channel?: FollowUpChannel;
  status: FollowUpStatus;
  priority: FollowUpPriority;
  dueAt?: Date;
  reminderAt?: Date;
  snoozedUntil?: Date;
  completedAt?: Date;
  completedByUserId?: string;
  outcome?: FollowUpOutcome;
  outcomeNote?: string;
  notes?: string;
  /** Provenance: what business event created it (manual, opportunity_proposal, invoice_overdue, …). */
  sourceTrigger?: string;
  sourceType?: string;
  sourceId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface FollowUpAssignee {
  userId: string;
  name?: string;
  addedByUserId?: string;
  createdAt?: Date;
}

export type OpportunityStage = 'New' | 'Qualified' | 'Proposal' | 'Negotiation' | 'Won' | 'Lost' | 'Cancelled';
export const opportunityStages: OpportunityStage[] = ['New', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost', 'Cancelled'];

export type VendorRequestStatus = 'New' | 'Under Review' | 'Approved' | 'Rejected' | 'Completed' | 'Archived';
export const vendorRequestStatuses: VendorRequestStatus[] = ['New', 'Under Review', 'Approved', 'Rejected', 'Completed', 'Archived'];

export type ProposalStatus = 'Draft' | 'Sent' | 'Accepted' | 'Declined' | 'Expired';
export const proposalStatuses: ProposalStatus[] = ['Draft', 'Sent', 'Accepted', 'Declined', 'Expired'];

/** Proposal: offer sent, waiting for the client. Lost: the client did not take it. Won moves a proposal to Planned. */
export type CampaignStatus = 'Proposal' | 'Planned' | 'Active' | 'On Hold' | 'Completed' | 'Cancelled' | 'Lost' | 'Archived';
export const campaignStatuses: CampaignStatus[] = ['Proposal', 'Planned', 'Active', 'On Hold', 'Completed', 'Cancelled', 'Lost', 'Archived'];
/** An offer not yet taken, or one the client turned down: kept off the portals and reminders. */
export const isUndecidedOrLostCampaign = (status: CampaignStatus | string | undefined) => status === 'Proposal' || status === 'Lost';

export type CampaignFulfillment = 'Internal' | 'External';
export const campaignFulfillments: CampaignFulfillment[] = ['Internal', 'External'];

export type CampaignDeliverableStatus = 'Planned' | 'In Progress' | 'Submitted' | 'Approved' | 'Published' | 'Cancelled';
export const campaignDeliverableStatuses: CampaignDeliverableStatus[] = ['Planned', 'In Progress', 'Submitted', 'Approved', 'Published', 'Cancelled'];

export type CampaignAssignmentStatus = 'Planned' | 'Contacted' | 'Confirmed' | 'Completed' | 'Cancelled';
export const campaignAssignmentStatuses: CampaignAssignmentStatus[] = ['Planned', 'Contacted', 'Confirmed', 'Completed', 'Cancelled'];

export type CampaignExpenseStatus = 'Draft' | 'Submitted' | 'Approved' | 'Rejected' | 'Paid';
export const campaignExpenseStatuses: CampaignExpenseStatus[] = ['Draft', 'Submitted', 'Approved', 'Rejected', 'Paid'];

export type CommissionBasis = 'Revenue' | 'Paid Amount' | 'Profit';
export type CommissionRateType = 'Percent' | 'Fixed';
export type CommissionStatus = 'Draft' | 'Approved' | 'Paid' | 'Voided';
export const commissionBases: CommissionBasis[] = ['Revenue', 'Paid Amount', 'Profit'];
export const commissionRateTypes: CommissionRateType[] = ['Percent', 'Fixed'];
export const commissionStatuses: CommissionStatus[] = ['Draft', 'Approved', 'Paid', 'Voided'];

export interface Opportunity {
  id: string;
  companyId: string;
  contactId: string;
  ownerUserId?: string;
  ownerName?: string;
  title: string;
  serviceType: string;
  stage: OpportunityStage;
  expectedRevenue: number;
  probability: number;
  expectedCloseDate?: Date;
  notes?: string;
  wonSalesOrderId?: string;
  closedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProposalLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface CrmProposal {
  id: string;
  companyId: string;
  opportunityId: string;
  contactId: string;
  proposalNumber: string;
  title: string;
  status: ProposalStatus;
  issueDate: Date;
  validUntil?: Date;
  items: ProposalLineItem[];
  totalAmount: number;
  notes?: string;
  acceptedAt?: Date;
  declinedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface CrmCampaign {
  id: string;
  companyId: string;
  proposalId?: string;
  opportunityId?: string;
  contactId?: string;
  projectId?: string;
  name: string;
  status: CampaignStatus;
  startDate?: Date;
  endDate?: Date;
  budget?: number;
  ownerUserId?: string;
  ownerName?: string;
  visibility: ProjectVisibility;
  notes?: string;
  archivedAt?: Date;
  invoiceId?: string;
  /** The client invoice is agreed and stays as it is: sync never touches it. */
  invoiceLocked?: boolean;
  /** Amount off the client's total, shown as one discount line on the campaign invoice. */
  clientDiscount?: number;
  /** When the client approved the offer. */
  wonAt?: Date;
  /** When and why the client did not take the offer. */
  lostAt?: Date;
  lostReason?: string;
  /** Printed on the campaign proposal under the list. */
  proposalNotes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CampaignDeliverable {
  id: string;
  companyId: string;
  campaignId: string;
  contactId?: string;
  vendorContactId?: string;
  assignedUserId?: string;
  assignedUserName?: string;
  title: string;
  platform?: string;
  dueDate?: Date;
  status: CampaignDeliverableStatus;
  contentUrl?: string;
  publishedAt?: Date;
  notes?: string;
  price?: number;
  cost?: number;
  // 'External' costs are paid to a vendor and generate a vendor bill;
  // 'Internal' costs count toward campaign margin but never become a payable.
  fulfillment?: CampaignFulfillment;
  vendorBillId?: string;
  /** Who on the client invoice this person stands in for. Internal: never on the invoice or portal. */
  replacesName?: string;
  /** Off this deliverable's client price; becomes its invoice line's discount. */
  discount?: number;
  discountType?: LineDiscountType;
  /** No cost on purpose (the influencer does it free, or it is our own work): not a missing cost. */
  noCost?: boolean;
  /** When and where it is filmed: the campaign's shooting schedule. */
  shootDate?: Date;
  shootPlace?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CampaignAssignment {
  id: string;
  companyId: string;
  campaignId: string;
  contactId: string;
  role: ContactRoleType;
  agreedRate?: number;
  status: CampaignAssignmentStatus;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CampaignExpense {
  id: string;
  companyId: string;
  campaignId: string;
  contactId?: string;
  vendorRequestId?: string;
  description: string;
  amount: number;
  expenseDate?: Date;
  status: CampaignExpenseStatus;
  billable: boolean;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface VendorRequest {
  id: string;
  companyId: string;
  contactId?: string;
  requestedByUserId?: string;
  requestedByName?: string;
	  name: string;
	  role: ContactRoleType;
	  requestType?: string;
	  platform?: string;
	  handle?: string;
	  details?: string;
	  dueDate?: Date;
	  cost?: number;
	  status: VendorRequestStatus;
  notes?: string;
  reviewedByUserId?: string;
  reviewedByName?: string;
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface CommissionRule {
  id: string;
  companyId: string;
  userId?: string;                 // NULL = applies to anyone (default)
  role?: ContributionRole;         // NULL = any contribution role
  serviceType?: string;            // NULL = any service type. Legacy: required, kept for back-compat.
  basis: CommissionBasis;
  rateType: CommissionRateType;
  rate: number;
  fixedAmount?: number;
  priority: number;                // higher wins when multiple match
  isActive: boolean;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type CommissionStatusV2 = CommissionStatus | 'Voided';

export interface Commission {
  id: string;
  companyId: string;
  userId?: string;
  userName?: string;
  contributionId?: string;         // v2: which contribution row produced this
  sourceType?: ContributionSourceType;
  sourceId?: string;
  sourceLabel?: string;
  invoiceId?: string;              // v2: the invoice that triggered/links to this commission
  role?: ContributionRole;
  ruleId?: string;
  serviceType: string;
  basis: CommissionBasis;
  basisAmount: number;
  weightPercent?: number;
  ratePercent?: number;
  fixedAmount?: number;
  amount: number;
  status: CommissionStatusV2;
  // Legacy v1 field — kept so existing rows still decode cleanly.
  opportunityId?: string;
  contactId?: string;
  calculatedAt: Date;
  approvedAt?: Date;
  paidAt?: Date;
  voidedAt?: Date;
  approvedByUserId?: string;
  paidByUserId?: string;
}

export interface CrmDashboardSummary {
  companyId: string;
  ownerUserId?: string;
  activeContacts: number;
  activeClients: number;
  openLeads: number;
  wonDeals: number;
  lostDeals: number;
  openOpportunities: number;
  openOpportunityValue: number;
  forecastValue: number;
  wonRevenue: number;
  openTasks: number;
  openFollowups: number;
  overdueFollowups: number;
  openVendorRequests: number;
  commissionDraft: number;
  commissionApproved: number;
  leadsByStatus: Array<{ status: LeadStatus | 'Unspecified'; count: number }>;
  opportunitiesByStage: Array<{ stage: OpportunityStage; count: number; value: number }>;
  upcomingFollowups: Array<{
    id: string;
    contactId: string;
    contactName: string;
    nextFollowupDate: Date;
    nextFollowupNote?: string;
    ownerName?: string;
  }>;
}

export interface ActivityEvent {
  id: string;
  companyId: string;
  actorUserId?: string;
  actorName?: string;
  entityType:
		  | 'contact'
		  | 'quotation'
		    | 'opportunity'
		    | 'proposal'
		    | 'campaign'
		    | 'campaign_deliverable'
		    | 'campaign_assignment'
		    | 'campaign_expense'
		    | 'vendor_request'
	    | 'commission'
	    | 'client'
    | 'project'
    | 'task'
    | 'supplier'
    | 'inventory_item'
    | 'purchase_order'
    | 'purchase_requisition'
    | 'sales_order'
    | 'delivery'
    | 'invoice'
    | 'vendor_bill'
    | 'expense'
    | 'budget'
    | 'vat_return'
    | 'payroll_run'
    | 'rfq'
    | 'work_order'
    | 'document'
    | 'whatsapp_message'
    | 'game'
    | 'customer_return'
    | 'recurring_document'
    | 'bank_statement'
    | 'fixed_asset';
  entityId: string;
  action: string;
  summary: string;
  metadata?: Record<string, unknown>;
  // CRM fields
  category?: ActivityCategory;
  outcome?: string;
  nextAction?: string;
  nextActionDueDate?: Date;
  durationMinutes?: number;
  createdAt: Date;
}

// ── Notifications ──────────────────────────────────────────────────────────
export type NotificationCategory = 'tasks' | 'finance' | 'crm' | 'inventory' | 'messages';
export type NotificationPriority = 'critical' | 'normal';
export type NotificationType =
  | 'task_assigned'
  | 'task_status'
  | 'task_part_done'
  | 'task_mention'
  | 'task_start'
  | 'task_behind'
  | 'task_week'
  | 'project_budget'
  | 'project_postponed'
  | 'task_completed'
  | 'task_comment'
  | 'task_due'
  | 'invoice_overdue'
  | 'invoice_payment'
  | 'vendor_bill_approval'
  | 'followup_due'
  | 'followup_assigned'
  | 'mention'
  | 'lead_assigned'
  | 'low_stock'
  | 'expiry_warning'
  | 'po_approval'
  | 'po_approval_result'
  | 'approval_needed'
  | 'approval_result'
  | 'recurring_document'
  | 'storage_excursion'
  | 'storage_reading_due'
  | 'shipment_due'
  | 'message_received'
  | 'thread_assigned'
  | 'response_overdue'
  | 'whatsapp_assigned'
  | 'paper_expiry'
  | 'library_review'
  | 'employee_file';

export interface Notification {
  id: string;
  companyId: string;
  /** Recipient user. */
  userId: string;
  category: NotificationCategory;
  type: NotificationType;
  priority: NotificationPriority;
  title: string;
  body?: string;
  /** In-app link to the related record. */
  link?: string;
  entityType?: string;
  entityId?: string;
  /** Structured params for client-side localization; title/body are the fallback. */
  data?: Record<string, string | number>;
  readAt?: Date;
  /** When this was included in a sent email (immediate or digest). */
  emailedAt?: Date;
  createdAt: Date;
}

export interface NotificationChannelPref {
  inApp: boolean;
  email: boolean;
  /** Phone notifications on the person's devices (push/push.ts). */
  push: boolean;
}

/** How often the person gets the email summary of their updates and reminders (email-summary.ts). */
export type SummaryFrequency = 'weekly' | 'daily' | 'off';

export type NotificationPrefs = Record<NotificationCategory, NotificationChannelPref> & {
  /** Show the start of a client's message on the lock screen (never internal notes). */
  pushPreview: boolean;
  /** The email summary: weekly (Sunday 08:00 Muscat) unless the person picked daily or off. */
  summary: SummaryFrequency;
};

export type RecordEntityType =
  | ActivityEvent['entityType']
  | 'expense'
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
  /** Documents → Library folder label; none when unset. */
  folder?: string;
  /** Documents → Company papers: which paper a company file is (documents/papers.ts), its number and its dates (YYYY-MM-DD). */
  paperType?: string;
  paperNumber?: string;
  issuedOn?: string;
  expiresOn?: string;
  uploadedByUserId?: string;
  uploadedByName?: string;
  /** Documents → Library section chosen by hand; unset = by its record (documents/library-store.ts). */
  sectionId?: string;
  /** Only the people named on it and the library owners see it. */
  isPrivate?: boolean;
  /** True when the file bytes are stored in the system and can be viewed/downloaded. */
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

export type DashboardScope = 'personal' | 'company';
export type DashboardMetricFormat = 'number' | 'currency' | 'percent';
export type DashboardTone = 'default' | 'info' | 'success' | 'warning' | 'danger';
export type DashboardChartType = 'donut' | 'line' | 'bar' | 'stacked-bar';

export interface DashboardMetric {
  id: string;
  label: string;
  value: number;
  format: DashboardMetricFormat;
  tone?: DashboardTone;
  detail?: string;
}

export interface DashboardChartSeries {
  key: string;
  label: string;
  color: string;
}

export interface DashboardChartDatum {
  label: string;
  values: Record<string, number>;
}

export interface DashboardChart {
  id: string;
  title: string;
  description?: string;
  type: DashboardChartType;
  series: DashboardChartSeries[];
  data: DashboardChartDatum[];
}

export interface DashboardAlert {
  id: string;
  title: string;
  detail: string;
  severity: 'info' | 'warning' | 'critical';
  entityType?: ActivityEvent['entityType'];
  entityId?: string;
  route?: string;
}

export interface DashboardActivityItem {
  id: string;
  title: string;
  detail: string;
  createdAt: Date;
  actorName?: string;
  entityType: ActivityEvent['entityType'];
  entityId: string;
}

export interface DashboardQuickAction {
  id: string;
  label: string;
  route: string;
}

export interface DashboardPayload {
  companyId: string;
  role: UserRole;
  scope: DashboardScope;
  metrics: DashboardMetric[];
  charts: DashboardChart[];
  alerts: DashboardAlert[];
  activity: DashboardActivityItem[];
  quickActions: DashboardQuickAction[];
}

export interface AgingBucket {
  bucket: 'current' | '1_30' | '31_60' | '61_90' | 'over_90';
  amount: number;
}

/**
 * A standalone business expense — recorded directly, independent of any task or
 * campaign. An optional projectId links it to a project for reporting.
 */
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
  /** not_required: posted when recorded. pending: waiting for its approval chain, not posted. */
  approvalStatus?: 'not_required' | 'pending' | 'approved' | 'rejected';
  createdAt: Date;
  updatedAt: Date;
}

export type BudgetStatus = 'draft' | 'active' | 'archived';

export interface BudgetLine {
  id: string;
  budgetId: string;
  accountId: string;
  /** Budgeted amount for the whole fiscal year. */
  amount: number;
}

export interface Budget {
  id: string;
  companyId: string;
  name: string;
  fiscalYear: number;
  status: BudgetStatus;
  lines: BudgetLine[];
  createdAt: Date;
  updatedAt: Date;
}

export interface BudgetVarianceLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: LedgerAccountType;
  budget: number;
  actual: number;
  /** budget − actual. For Expense accounts a negative value means over budget. */
  variance: number;
  /** actual / budget as a percentage (0 when there is no budget). */
  utilization: number;
}

export interface BudgetVarianceReport {
  budgetId: string;
  companyId: string;
  name: string;
  fiscalYear: number;
  status: BudgetStatus;
  from: Date;
  to: Date;
  lines: BudgetVarianceLine[];
  totalBudget: number;
  totalActual: number;
  totalVariance: number;
}

export type VatReturnStatus = 'draft' | 'filed';

export interface VatReturnFigures {
  /** Net standard-rated sales (revenue) in the period. */
  taxableSales: number;
  /** VAT collected on sales (output tax). */
  outputVat: number;
  /** Net purchases with recoverable VAT in the period. */
  taxablePurchases: number;
  /** Recoverable VAT on purchases (input tax). */
  inputVat: number;
  /** outputVat − inputVat. Positive = payable to the tax authority. */
  netVat: number;
}

export interface VatBreakdown {
  /** Net sales per treatment, from the invoices issued in the period less credit notes. */
  sales: Record<VatTreatment, number>;
  /** VAT on standard-rated sales, from the documents. */
  salesVat: number;
  /** Net purchases per treatment from approved bills ('unstated' = no rate and no treatment given). */
  purchases: Record<VatTreatment | 'unstated', number>;
  /** VAT on standard-rated purchases, from the documents. */
  purchasesVat: number;
  /** Ledger minus documents: non-zero means VAT was posted outside invoices and bills (manual entries). */
  outputVatGap: number;
  inputVatGap: number;
}

export interface VatReturnPreview extends VatReturnFigures {
  companyId: string;
  periodStart: Date;
  periodEnd: Date;
  breakdown?: VatBreakdown;
}

export interface VatReturn extends VatReturnFigures {
  breakdown?: VatBreakdown;
  id: string;
  companyId: string;
  periodStart: Date;
  periodEnd: Date;
  status: VatReturnStatus;
  notes?: string;
  filedAt?: Date;
  createdAt: Date;
}

export interface FinanceOverview {
  openReceivables: number;
  openPayables: number;
  paidThisMonth: number;
  paidPayablesThisMonth: number;
  billedThisMonth: number;
  expenseReceiptsThisMonth: number;
  /** Month-to-date accrual figures from the journal-based P&L. */
  revenueThisMonth: number;
  expensesThisMonth: number;
  netProfitThisMonth: number;
  /** What the cash and bank accounts (1000, 1010) hold. */
  cash: number;
}

export interface SanitizedUser extends Omit<User, 'password'> {}

// ─── HR: directory + leave ───────────────────────────────────────────────────

export type EmploymentType = 'Full-time' | 'Part-time' | 'Contractor' | 'Intern';
export type EmployeeStatus = 'Active' | 'On Leave' | 'Terminated';
export type LeaveRequestStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';

export interface Department {
  id: string;
  companyId: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface Employee {
  id: string;
  companyId: string;
  userId?: string;
  name: string;
  /** Two-language names; `name` stays filled and on its first side (spec 2026-11-10). */
  nameAr?: string;
  nameEn?: string;
  email?: string;
  phone?: string;
  jobTitle?: string;
  departmentId?: string;
  managerId?: string;
  employmentType?: EmploymentType;
  status: EmployeeStatus;
  hireDate?: Date;
  endDate?: Date;
  annualLeaveAllowance: number;
  notes?: string;
  // Payroll / WPS
  basicSalary?: number;
  allowances?: number;
  deductions?: number;
  bankName?: string;
  iban?: string;
  /** Bank SWIFT/BIC code, which WPS salary files identify the employee's bank by. */
  bankCode?: string;
  /** Identity document WPS files carry: Omani Civil ID (also resident cards) or passport. */
  idType?: 'civil_id' | 'passport';
  idNumber?: string;
  /** How attendance is taken: fingerprint (default) or field staff, present on every working day. */
  attendanceMode?: 'biometric' | 'field';
  /** The person's number on the fingerprint device. */
  deviceId?: string;
  /** Own working hours; empty means the company's. Weekdays 0 = Sunday. */
  workDays?: number[];
  workStart?: string;
  workEnd?: string;
  breakMinutes?: number;
  createdAt: Date;
  updatedAt: Date;
}

export type PayrollRunStatus = 'draft' | 'approved' | 'paid';

export interface Payslip {
  id: string;
  runId: string;
  companyId: string;
  employeeId: string;
  employeeName: string;
  basic: number;
  allowances: number;
  deductions: number;
  net: number;
  /** What attendance suggests taking off (absent days, late and early minutes); not in net until applied. */
  attendanceSuggested?: number;
  /** The attendance deduction payroll applied: part of `deductions` and so of net. */
  attendanceApplied?: number;
  /** How the suggestion was worked out. */
  attendanceDetail?: { absentDays: number; lateMinutes: number; earlyMinutes: number; dayPay: number; minutePay: number };
}

export interface PayrollRun {
  id: string;
  companyId: string;
  /** Pay period as YYYY-MM. */
  period: string;
  status: PayrollRunStatus;
  notes?: string;
  payslips: Payslip[];
  totalNet: number;
  createdAt: Date;
}

export type AttendanceStatus = 'present' | 'absent' | 'leave' | 'holiday';

export interface AttendanceRecord {
  id: string;
  companyId: string;
  employeeId: string;
  /** Calendar date as YYYY-MM-DD. */
  date: string;
  status: AttendanceStatus;
  hours: number;
  note?: string;
  /** From the fingerprint device: first and last punch of the day and how many there were. */
  firstIn?: string;
  lastOut?: string;
  punchCount?: number;
  /** 'device' when imported from the fingerprint report; 'manual' (or older records: none) by hand. */
  source?: 'device' | 'manual';
  createdAt: Date;
}

export type AttendancePermissionStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';

/** Leave to arrive late or go early on one day ("permission"); approved, it is not counted against the person. */
export interface AttendancePermission {
  id: string;
  companyId: string;
  employeeId: string;
  date: string;
  kind: 'late' | 'early';
  /** Late: arriving by this time. Early: leaving from this time. "HH:MM". */
  time: string;
  reason?: string;
  status: AttendancePermissionStatus;
  reviewedByUserId?: string;
  reviewedByName?: string;
  reviewedAt?: Date;
  reviewNote?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface LeaveType {
  id: string;
  companyId: string;
  name: string;
  paid: boolean;
  /** Days of this type use up the annual leave balance (sick and special leave do not). */
  deductsBalance: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface LeaveRequest {
  id: string;
  companyId: string;
  employeeId: string;
  leaveTypeId?: string;
  startDate: Date;
  endDate: Date;
  days: number;
  reason?: string;
  status: LeaveRequestStatus;
  reviewedByUserId?: string;
  reviewedByName?: string;
  reviewedAt?: Date;
  reviewNote?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface LeaveBalance {
  employeeId: string;
  year: number;
  allowance: number;
  used: number;
  pending: number;
  remaining: number;
}
