export type NetworkStatus = 'online' | 'offline' | 'syncing';

export interface OfflineOrderItem {
  id?: number | string;
  name: string;
  price: number;
  quantity: number;
  dietary?: string;
  notes?: string;
  isCombo?: boolean;
  originalPrice?: number;
  savingsAmount?: number;
  comboItems?: Array<{
    name: string;
    quantity: number;
    portion?: string;
    dietary?: string;
  }>;
}

export interface OfflineOrder {
  id: string; // e.g. ORD-OFF-TRM1-1712345678-abc
  invoiceNo: string; // e.g. INV-OFF-TRM1-001
  tableNumber: string;
  orderType: 'Dine-In' | 'Takeaway';
  customerName?: string;
  customerPhone?: string;
  items: OfflineOrderItem[];
  subtotal: number;
  discountAmount?: number;
  discountPercent?: number;
  packingCharge?: number;
  taxRatePercent?: number;
  taxAmount?: number;
  roundOff?: number;
  totalAmount: number;
  paymentMode: string;
  status: 'New' | 'Preparing' | 'Ready' | 'Completed' | 'Cancelled';
  isSettled?: boolean;
  cancelledAt?: number;
  cancelReason?: string;
  createdAt: number;
  idempotencyKey: string;
  terminalId: string;
  isOffline: true;
  synced?: boolean;
  kotPrintCount?: number;
  billPrintCount?: number;
  syncAttempts?: number;
  syncFailed?: boolean;
  lastSyncError?: string;
}

export interface OfflineStatusUpdate {
  id: string; // uuid
  orderId: string;
  status: string;
  timestamp: number;
  synced?: boolean;
  syncAttempts?: number;
  syncFailed?: boolean;
  lastSyncError?: string;
}

export interface SyncResult {
  success: boolean;
  syncedOrdersCount: number;
  syncedStatusCount: number;
  errors: string[];
}
