export type PaperWidth = '58mm' | '80mm';

export type TaxRegime = 'regular_state' | 'regular_ut' | 'interstate' | 'composition' | 'unregistered';

export type PrintEngine = 'universal' | 'windows-spooler' | 'bluetooth' | 'usb';

export type PaymentMethod = 'Cash' | 'UPI' | 'Card' | 'Split' | 'Pending';

export type FrontDeskPrintMode = 'kot_and_bill' | 'bill_only';

export const AUTO_BILL_TIMING_OPTIONS = [
  { value: 0, label: 'Insta', desc: 'Instant (0m)' },
  { value: 1, label: '1m', desc: '1 minute' },
  { value: 3, label: '3m', desc: '3 minutes' },
  { value: 5, label: '5m', desc: '5 minutes' },
  { value: 7, label: '7m', desc: '7 minutes' },
  { value: 10, label: '10m', desc: '10 minutes' },
  { value: 15, label: '15m', desc: '15 minutes' },
  { value: 20, label: '20m', desc: '20 minutes' },
  { value: 25, label: '25m', desc: '25 minutes' },
  { value: 30, label: '30m', desc: '30 minutes' },
] as const;

export interface PrinterConfig {
  paperWidth: PaperWidth;
  engine: PrintEngine;
  windowsPrinterName?: string;
  kitchenPrinterName?: string; // Normal / Main Kitchen Printer
  tandoorPrinterName?: string; // Dedicated Tandoor Station Printer
  frontDeskPrinterName?: string;
  kitchenPrinterEnabled?: boolean; // Normal Kitchen station ON/OFF
  tandoorPrinterEnabled?: boolean; // Tandoor Kitchen station ON/OFF
  frontDeskPrinterEnabled?: boolean; // Front Desk printer station ON/OFF
  autoCut: boolean;
  openCashDrawer: boolean;
  autoPrintKot: boolean; // Auto-print Normal Kitchen KOT
  autoPrintTandoor?: boolean; // Auto-print Tandoor Kitchen KOT
  skipMultiKitchenSplit?: boolean;
  autoPrintFrontDesk?: boolean;
  frontDeskPrintMode?: FrontDeskPrintMode;
  autoBillDelayMinutes?: number; // 0 = Insta (immediate), 1, 3, 5, 7, 10, 15, 20, 25, 30
  upiId?: string;
  gstin?: string;
  fssai?: string;
  headerMessage?: string;
  footerMessage?: string;
  openingOfferEnabled?: boolean;
  taxRegime?: TaxRegime;
  taxRatePercent?: number;
  printSacOnBill?: boolean;
  sacCode?: string;
  invoicePrefix?: string;
}

export interface ComboSubItem {
  name: string;
  quantity: number;
  portion?: string;
  dietary?: 'Veg' | 'Non-Veg' | string;
}

export interface KOTItem {
  id?: number | string;
  name: string;
  quantity: number;
  notes?: string;
  dietary?: string;
  kitchen?: 'Normal' | 'Tandoor' | string;
  isVoided?: boolean;
  voidReason?: string;
  isPromoFree?: boolean;
  isCombo?: boolean;
  comboItems?: ComboSubItem[];
}

export interface KOTBatch {
  id: string;
  batchNumber: number;
  timestamp: number;
  orderId: string;
  invoiceNo?: string;
  tableNumber: string;
  tokenNumber?: string | number;
  customerName?: string;
  customerPhone?: string;
  notes?: string;
  waiterName?: string;
  type: 'NEW' | 'RUNNING' | 'ADDON' | 'CANCEL';
  items: KOTItem[];
  reprintCount?: number;
  isAddon?: boolean;
  isCatchUp?: boolean;
  elapsedMinutes?: number;
  kitchenStation?: 'Normal' | 'Tandoor' | 'All';
  isQrOrder?: boolean;
  source?: string;
  cancelReason?: string;
}

export interface POSOrderItem {
  cartItemId?: string;
  id: number | string;
  name: string;
  price: number;
  quantity: number;
  dietary?: string;
  kitchen?: 'Normal' | 'Tandoor' | string;
  notes?: string;
  kotPrintedQuantity?: number; // How many already sent to kitchen
  batchNumber?: number;
  addedAt?: number;
  isAddon?: boolean;
  isVoided?: boolean;
  voidReason?: string;
  voidedAt?: number;
  isPromoFree?: boolean;
  isCombo?: boolean;
  originalPrice?: number;
  savingsAmount?: number;
  comboItems?: ComboSubItem[];
}

export interface POSOrder {
  id: string;
  invoiceNo?: string;
  tableNumber: string;
  tokenNumber?: string | number;
  orderType?: 'Dine-In' | 'Takeaway' | 'Delivery';
  customerName?: string;
  customerPhone?: string;
  waiterName?: string;
  deviceId?: string;
  items: POSOrderItem[];
  subtotal: number;
  discountAmount?: number;
  discountPercent?: number;
  packingCharge?: number;
  taxAmount?: number;
  taxRatePercent?: number;
  roundOff?: number;
  totalAmount: number;
  paymentMode: PaymentMethod;
  status: 'New' | 'Preparing' | 'Completed' | 'Cancelled';
  createdAt: number;
  updatedAt?: number;
  kotBatches?: KOTBatch[];
  pendingKotBatch?: KOTBatch;
  isMerged?: boolean;
  hasAddons?: boolean;
  totalRounds?: number;
  lastAddonAt?: number;
  kotHistory?: KOTBatch[];
  printCount?: number; // Tracks reprint for "DUPLICATE COPY"
  billPrintCount?: number;
  billPrinted?: boolean;
  lastBillPrintedAt?: number;
  kotPrintCount?: number;
  kotPrinted?: boolean;
  lastKotPrintedAt?: number;
  idempotencyKey?: string;
  promotion?: {
    id: string;
    name: string;
    eligibleItemId?: number;
    eligibleItemName?: string;
    paidQuantity: number;
    freeQuantity: number;
    totalQuantity: number;
    unitPrice?: number;
    promoDiscount: number;
    items?: Array<{
      eligibleItemId: number;
      eligibleItemName: string;
      paidQuantity: number;
      freeQuantity: number;
      totalQuantity: number;
      unitPrice: number;
      promoDiscount: number;
    }>;
  };
  splitPayment?: {
    cashAmount: number;
    upiAmount: number;
    cardAmount?: number;
  };
  isSettled?: boolean;
  settledAt?: number;
  isQrOrder?: boolean;
  isCustomerOrder?: boolean;
  source?: string;
  trackingToken?: string;
  taxRegime?: TaxRegime;
  printSacOnBill?: boolean;
  sacCode?: string;
}

export interface DailySalesReport {
  date: string;
  dateKey?: string;
  isFinalClosed?: boolean;
  businessWindow?: string;
  operatorName?: string;
  invoiceRange?: string;
  issuedInvoiceCount?: number;
  totalOrders: number;
  completedOrders?: number;
  cancelledOrders?: number;
  voidedAmount?: number;
  openOrders?: number;
  dineInOrders: number;
  takeawayOrders: number;
  onlineQrOrders?: number;
  grossSalesInclusive?: number;
  taxableSales?: number;
  totalRevenue: number;
  roundOffTotal?: number;
  cashRevenue: number;
  upiRevenue: number;
  cardRevenue: number;
  splitCashRevenue?: number;
  splitUpiRevenue?: number;
  outstandingAmount?: number;
  refundsStatus?: string;
  totalDiscount: number;
  totalTax: number;
  taxRatePercent?: number;
  taxRegime?: TaxRegime;
  topSellingItems: { name: string; quantity: number; amount: number }[];
  syncStatus?: {
    localTotal: number;
    cloudSynced: number;
    pending: number;
  };
  cashDrawer?: {
    openingFloat: number;
    cashSales: number;
    cashExpenses: number;
    expectedCash: number;
    actualCash: number;
    variance: number;
    notes?: string;
  };
}
