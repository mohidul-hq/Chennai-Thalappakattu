export type PaperWidth = '58mm' | '80mm';

export type PrintEngine = 'universal' | 'windows-spooler' | 'bluetooth' | 'usb';

export type PaymentMethod = 'Cash' | 'UPI' | 'Card' | 'Pending';

export type FrontDeskPrintMode = 'kot_and_bill' | 'bill_only';

export interface PrinterConfig {
  paperWidth: PaperWidth;
  engine: PrintEngine;
  windowsPrinterName?: string;
  kitchenPrinterName?: string;
  frontDeskPrinterName?: string;
  autoCut: boolean;
  openCashDrawer: boolean;
  autoPrintKot: boolean;
  autoPrintFrontDesk?: boolean;
  frontDeskPrintMode?: FrontDeskPrintMode;
  upiId?: string;
  gstin?: string;
  fssai?: string;
  headerMessage?: string;
  footerMessage?: string;
}

export interface KOTItem {
  id?: number | string;
  name: string;
  quantity: number;
  notes?: string;
  dietary?: string;
}

export interface KOTBatch {
  id: string;
  batchNumber: number;
  timestamp: number;
  orderId: string;
  tableNumber: string;
  type: 'NEW' | 'RUNNING' | 'CANCEL';
  items: KOTItem[];
  reprintCount?: number;
}

export interface POSOrderItem {
  id: number | string;
  name: string;
  price: number;
  quantity: number;
  dietary?: string;
  notes?: string;
  kotPrintedQuantity?: number; // How many already sent to kitchen
}

export interface POSOrder {
  id: string;
  invoiceNo?: string;
  tableNumber: string;
  orderType?: 'Dine-In' | 'Takeaway' | 'Delivery';
  customerName?: string;
  customerPhone?: string;
  items: POSOrderItem[];
  subtotal: number;
  discountAmount?: number;
  discountPercent?: number;
  taxAmount?: number;
  taxRatePercent?: number;
  roundOff?: number;
  totalAmount: number;
  paymentMode: PaymentMethod;
  status: 'New' | 'Preparing' | 'Completed' | 'Cancelled';
  createdAt: number;
  kotHistory?: KOTBatch[];
  printCount?: number; // Tracks reprint for "DUPLICATE COPY"
  idempotencyKey?: string;
}

export interface DailySalesReport {
  date: string;
  totalOrders: number;
  dineInOrders: number;
  takeawayOrders: number;
  totalRevenue: number;
  cashRevenue: number;
  upiRevenue: number;
  cardRevenue: number;
  totalDiscount: number;
  totalTax: number;
  topSellingItems: { name: string; quantity: number; amount: number }[];
}
