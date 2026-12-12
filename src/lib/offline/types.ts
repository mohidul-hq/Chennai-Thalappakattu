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
  waiterName?: string;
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
  splitPayment?: { cashAmount?: number; upiAmount?: number; cardAmount?: number };
  status: 'New' | 'Preparing' | 'Ready' | 'Completed' | 'Cancelled';
  isSettled?: boolean;
  settledAt?: number;
  cancelledAt?: number;
  cancelReason?: string;
  createdAt: number;
  updatedAt?: number;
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
  reason?: string;
  timestamp: number;
  synced?: boolean;
  syncAttempts?: number;
  syncFailed?: boolean;
  lastSyncError?: string;
}

export type OfflineMutationType =
  | 'settle_order'
  | 'settle_multiple'
  | 'clear_table'
  | 'update_running'
  | 'status_update'
  | 'transfer_table'
  | 'rename_client';

export interface OfflineMutation {
  id: string;
  type: OfflineMutationType;
  payload: Record<string, any>;
  timestamp: number;
  idempotencyKey: string;
  syncAttempts?: number;
  syncFailed?: boolean;
  lastSyncError?: string;
}

export interface CustomerPendingOrder {
  idempotencyKey: string;
  orderData: Record<string, any>;
  createdAt: number;
  syncAttempts?: number;
  lastError?: string;
}

export interface SyncResult {
  success: boolean;
  syncedOrdersCount: number;
  syncedStatusCount: number;
  syncedMutationsCount?: number;
  dbConnected?: boolean;
  errors: string[];
}
