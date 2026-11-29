export interface OutletDocument {
  outletId: string;
  name: string;
  address?: string;
  phone?: string;
  gstin?: string;
  fssai?: string;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CategoryDocument {
  outletId: string;
  id: number;
  name: string;
  status: 'Active' | 'Inactive';
  sortOrder?: number;
}

export interface MenuItemDocument {
  outletId: string;
  id: number;
  name: string;
  categoryId: number;
  price: number;
  dietary: 'Veg' | 'Non-Veg';
  status: 'Available' | 'Sold Out' | string;
  image?: string;
  description?: string;
  isSpecial?: boolean;
  isPopular?: boolean;
  isLimited?: boolean;
  sortOrder?: number;
  code?: string;
  kitchen?: 'Normal' | 'Tandoor' | string;
  isCombo?: boolean;
  originalPrice?: number;
  savingsAmount?: number;
  comboItems?: Array<{
    name: string;
    quantity: number;
    portion?: string;
    dietary?: 'Veg' | 'Non-Veg' | string;
  }>;
}

export interface OrderItem {
  id?: number;
  name: string;
  price: number;
  quantity: number;
  dietary?: string;
  kitchen?: 'Normal' | 'Tandoor' | string;
  notes?: string;
  batchNumber?: number;
  isAddon?: boolean;
  isVoided?: boolean;
  addedAt?: number;
  updatedAt?: number;
  isPromoFree?: boolean;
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

export interface OrderDocument {
  outletId: string;
  id: string; // e.g. ORD-746765
  invoiceNo?: string;
  tableNumber: string;
  orderType: 'Dine-In' | 'Takeaway' | string;
  items: OrderItem[];
  subtotal: number;
  discountAmount: number;
  taxRatePercent?: number;
  taxAmount: number;
  roundOff?: number;
  totalAmount: number;
  paymentMode: 'Cash' | 'UPI' | 'Card' | 'Split' | 'Pending' | string;
  splitPayment?: {
    cashAmount?: number;
    upiAmount?: number;
    cardAmount?: number;
  };
  status: 'New' | 'Preparing' | 'Ready' | 'Served' | 'Completed' | 'Cancelled' | string;
  isSettled: boolean;
  createdAt: number;
  updatedAt?: number;
  settledAt?: number;
  deviceId?: string;
  trackingToken?: string;
  customerName?: string;
  waiterName?: string;
  idempotencyKey?: string;
  idempotencyKeys?: string[];
  kotBatches?: any[];
  totalRounds?: number;
  isMerged?: boolean;
  mergedIntoOrderId?: string;
  kotPrintCount?: number;
  kotPrinted?: boolean;
  lastKotPrintedAt?: number;
  pendingKotBatch?: any;
  printCount?: number;
  billPrintCount?: number;
  billPrinted?: boolean;
  lastBillPrintedAt?: number;
  businessDateKey: string;
  source?: 'pos' | 'customer' | 'online';
}

export interface DailyReportItemSold {
  id?: number;
  name: string;
  quantity: number;
  totalAmount: number;
}

export interface DailySalesReportDocument {
  outletId: string;
  dateKey: string; // e.g. "2026-10-21"
  formattedDate: string;
  closedAt: number;
  isAutoClosed: boolean;
  totalOrders: number;
  dineInOrders: number;
  takeawayOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  totalRevenue: number;
  cashRevenue: number;
  upiRevenue: number;
  cardRevenue: number;
  totalDiscount: number;
  totalTax: number;
  itemsSold: DailyReportItemSold[];
  createdAt: number;
  updatedAt: number;
}

export interface OutletSettingsDocument {
  outletId: string;
  settings: Record<string, any>;
  updatedAt: number;
}

export interface DatabaseStorageMetrics {
  connected: boolean;
  dbName: string;
  totalSizeMB: number;
  dataSizeMB: number;
  storageSizeMB: number;
  indexSizeMB: number;
  maxTierMB: number;
  usagePercentage: number;
  isAbove85Percent: boolean;
  historicalOrdersCount: number;
  activeOrdersCount: number;
  dailyReportsCount: number;
  oldestOrderDate: string | null;
  newestOrderDate: string | null;
  retentionWindowDays: number;
  lastPruneTime?: number;
  lastPruneSummary?: string;
}

export interface PruneResult {
  triggered: boolean;
  reason: 'routine_365_days' | 'emergency_85_threshold' | 'manual' | 'not_needed';
  ordersPruned: number;
  ordersCompacted: number;
  oldestRemainingDate: string | null;
  spaceMetricsBefore: DatabaseStorageMetrics;
  spaceMetricsAfter?: DatabaseStorageMetrics;
  message: string;
}
