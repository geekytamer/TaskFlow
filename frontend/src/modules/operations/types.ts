export interface InventoryItem {
  id: string;
  companyId: string;
  sku: string;
  barcode?: string;
  name: string;
  /** Two-language names (spec 2026-11-10); show with displayName(). */
  nameAr?: string;
  nameEn?: string;
  category: string;
  unit: string;
  vatApplicable: boolean;
  tracksInventory: boolean;
  requiresQc?: boolean;
  onHand: number;
  reorderPoint: number;
  unitCost: number;
  salePrice?: number;
  preferredVendor?: string;
  preferredSupplierId?: string;
  location?: string;
  customFields?: Record<string, unknown>;
  /** Set when the item was removed but records still name it. */
  archivedAt?: string;
  /** Shared with the same record in other companies of the group (wave 3). */
  groupLinkId?: string | null;
}

export interface Supplier {
  id: string;
  companyId: string;
  reference: string;
  name: string;
  contactName?: string;
  email?: string;
  phone?: string;
  paymentTermsDays?: number;
  notes?: string;
  isActive: boolean;
  /** The contact behind this supplier row. */
  contactId?: string;
  /** Shared with the same record in other companies of the group (wave 3). */
  groupLinkId?: string | null;
}

export type PurchaseOrderStatus =
  | 'Draft'
  | 'Ordered'
  | 'Partially Received'
  | 'Received'
  | 'Cancelled';
export const purchaseOrderStatuses: PurchaseOrderStatus[] = [
  'Draft',
  'Ordered',
  'Partially Received',
  'Received',
  'Cancelled',
];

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
}

export interface PurchaseReceiptLine {
  lineIndex: number;
  inventoryItemId?: string;
  sku?: string;
  description: string;
  quantity: number;
  unitCost: number;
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

export interface InventoryLocationBalance {
  companyId: string;
  inventoryItemId: string;
  location: string;
  quantity: number;
}

export interface Warehouse {
  id: string;
  companyId: string;
  name: string;
  code?: string;
  address?: string;
  isDefault: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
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
    | 'inventory_lot';
  referenceId?: string;
  lotId?: string;
  note?: string;
  createdAt: Date;
}

export type InventoryLotStatus = 'Active' | 'Depleted' | 'Expired' | 'Quarantine' | 'Rejected';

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
