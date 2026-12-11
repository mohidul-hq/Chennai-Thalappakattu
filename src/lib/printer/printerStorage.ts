import { PrinterConfig, AUTO_BILL_TIMING_OPTIONS } from './types';
export { AUTO_BILL_TIMING_OPTIONS };

const STORAGE_KEY = 'hotel_pos_printer_config';
const LEGACY_STORAGE_KEY = 'shifa_hotel_printer_config';

export const DEFAULT_PRINTER_CONFIG: PrinterConfig = {
  paperWidth: '80mm',
  engine: 'universal',
  windowsPrinterName: '',
  kitchenPrinterName: '',
  tandoorPrinterName: '',
  frontDeskPrinterName: '',
  kitchenPrinterEnabled: true,
  tandoorPrinterEnabled: true,
  frontDeskPrinterEnabled: true,
  autoCut: true,
  openCashDrawer: true,
  autoPrintKot: false,
  autoPrintTandoor: false,
  autoPrintFrontDesk: true,
  frontDeskPrintMode: 'bill_only',
  autoBillDelayMinutes: 0,
  upiId: '',
  gstin: '',
  fssai: '',
  headerMessage: '',
  footerMessage: 'Thank you for dining with us! Visit again.',
};

export function getStoredPrinterConfig(serverFallback?: Partial<PrinterConfig>): PrinterConfig {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_PRINTER_CONFIG, ...serverFallback };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) {
      const merged = { ...DEFAULT_PRINTER_CONFIG, ...serverFallback };
      if (serverFallback && Object.keys(serverFallback).length > 0) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      }
      return merged;
    }
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_PRINTER_CONFIG, ...serverFallback, ...parsed };
  } catch {
    return { ...DEFAULT_PRINTER_CONFIG, ...serverFallback };
  }
}

export function saveStoredPrinterConfig(config: Partial<PrinterConfig>): PrinterConfig {
  if (typeof window === 'undefined') return DEFAULT_PRINTER_CONFIG;
  try {
    const current = getStoredPrinterConfig();
    const updated = { ...current, ...config };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));

    // Notify all listeners in the current window
    window.dispatchEvent(new CustomEvent('hotel_pos_printer_config_changed', { detail: updated }));

    // Notify all other browser tabs/windows immediately
    try {
      if ('BroadcastChannel' in window) {
        const bc = new BroadcastChannel('hotel_pos_auto_print');
        bc.postMessage({ type: 'CONFIG_CHANGED', config: updated, timestamp: Date.now() });
        bc.close();
      }
    } catch {
      // ignore
    }

    return updated;
  } catch {
    return DEFAULT_PRINTER_CONFIG;
  }
}

/**
 * Synchronizes server-side printer preferences into this browser/device's localStorage.
 * Ensures other devices (tablets, mobiles, laptops) inherit the store UPI ID, paper size, and headers.
 */
export function syncStoredPrinterConfig(serverSettings: any): PrinterConfig {
  if (typeof window === 'undefined' || !serverSettings) return DEFAULT_PRINTER_CONFIG;
  try {
    const current = getStoredPrinterConfig();
    const sPrinter = serverSettings.printer || {};

    const merged: PrinterConfig = {
      ...current,
      // Authoritative server values must overwrite stale localStorage (including cleared fields)
      upiId: sPrinter.upiId !== undefined ? String(sPrinter.upiId || '').trim() : (current.upiId || ''),
      paperWidth: sPrinter.paperWidth || current.paperWidth || '80mm',
      footerMessage: sPrinter.footerMessage !== undefined ? String(sPrinter.footerMessage || '') : (current.footerMessage || 'Thank you for dining with us! Visit again.'),
      gstin: (serverSettings.gstin !== undefined || sPrinter.gstin !== undefined)
        ? String(serverSettings.gstin ?? sPrinter.gstin ?? '').trim()
        : (current.gstin || ''),
      fssai: (serverSettings.fssai !== undefined || sPrinter.fssai !== undefined)
        ? String(serverSettings.fssai ?? sPrinter.fssai ?? '').trim()
        : (current.fssai || ''),
      autoPrintKot: sPrinter.autoPrintKot ?? current.autoPrintKot ?? false,
      autoPrintFrontDesk: sPrinter.autoPrintFrontDesk ?? current.autoPrintFrontDesk ?? false,
      frontDeskPrintMode: sPrinter.frontDeskPrintMode || current.frontDeskPrintMode || 'kot_and_bill',
      autoBillDelayMinutes: sPrinter.autoBillDelayMinutes !== undefined ? Number(sPrinter.autoBillDelayMinutes) : (current.autoBillDelayMinutes ?? 0),
      kitchenPrinterName: sPrinter.kitchenPrinterName !== undefined ? sPrinter.kitchenPrinterName : (current.kitchenPrinterName ?? current.windowsPrinterName ?? ''),
      frontDeskPrinterName: sPrinter.frontDeskPrinterName !== undefined ? sPrinter.frontDeskPrinterName : (current.frontDeskPrinterName ?? current.windowsPrinterName ?? ''),
      windowsPrinterName: sPrinter.windowsPrinterName !== undefined ? sPrinter.windowsPrinterName : current.windowsPrinterName,
    };

    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    return merged;
  } catch {
    return DEFAULT_PRINTER_CONFIG;
  }
}

export const LS_AUTO_PRINTED_BILL_KEY = 'hotel_pos_auto_printed_ids';
export const LS_AUTO_PRINTED_KOT_KEY = 'hotel_pos_auto_printed_kot_batches';

/**
 * Marks a KOT batch as printed immediately across localStorage, 24-hr multi-tab locks, BroadcastChannel, and backend.
 * Guarantees that any order printed manually or automatically is printed strictly ONCE.
 */
export function markKotBatchAsPrinted(orderId: string, batchNumber: number = 1): void {
  if (typeof window === 'undefined' || !orderId) return;
  try {
    const raw = localStorage.getItem(LS_AUTO_PRINTED_KOT_KEY);
    const set = new Set<string>(raw ? JSON.parse(raw) : []);
    const keysToAdd = [
      `${orderId}_initial`,
      `${orderId}_b${batchNumber}`,
      orderId,
      `${orderId}-b${batchNumber}`,
    ];
    keysToAdd.forEach(k => set.add(k));
    const list = Array.from(set).slice(-300);
    localStorage.setItem(LS_AUTO_PRINTED_KOT_KEY, JSON.stringify(list));

    // Multi-tab atomic lock for 24 hours so background auto-print never duplicates it
    const lockExpiry = (Date.now() + 86400000).toString();
    keysToAdd.forEach(k => {
      localStorage.setItem(`hotel_pos_print_lock_kot_${k}`, lockExpiry);
    });

    // Notify other tabs and components via BroadcastChannel
    if ('BroadcastChannel' in window) {
      const bc = new BroadcastChannel('hotel_pos_auto_print');
      bc.postMessage({
        type: 'KOT_PRINTED',
        orderId,
        batchNumber,
        timestamp: Date.now(),
      });
      bc.close();
    }

    // Record asynchronously on server
    import('@/app/actions').then(({ recordOrderPrint }) => {
      recordOrderPrint(orderId, 'kot').catch(() => {});
    }).catch(() => {});
  } catch {
    // ignore
  }
}

/**
 * Checks if a KOT batch has already been printed.
 */
export function isKotBatchPrinted(orderId: string, batchNumber: number = 1, order?: any): boolean {
  if (order) {
    if (order.kotPrintCount && order.kotPrintCount > 0) return true;
    if (order.kotPrinted) return true;
  }
  if (typeof window === 'undefined' || !orderId) return false;
  try {
    const raw = localStorage.getItem(LS_AUTO_PRINTED_KOT_KEY);
    if (!raw) return false;
    const set = new Set<string>(JSON.parse(raw));
    return (
      set.has(`${orderId}_initial`) ||
      set.has(`${orderId}_b${batchNumber}`) ||
      set.has(orderId) ||
      set.has(`${orderId}-b${batchNumber}`)
    );
  } catch {
    return false;
  }
}

/**
 * Marks a customer bill as printed immediately across localStorage, 24-hr multi-tab locks, BroadcastChannel, and backend.
 * Guarantees that any customer bill printed manually or automatically is printed strictly ONCE.
 */
export function markBillAsPrinted(orderId: string, roundNumber: number = 1): void {
  if (typeof window === 'undefined' || !orderId) return;
  try {
    const raw = localStorage.getItem(LS_AUTO_PRINTED_BILL_KEY);
    const set = new Set<string>(raw ? JSON.parse(raw) : []);
    const keysToAdd = [
      orderId,
      `${orderId}_r${roundNumber}`,
    ];
    keysToAdd.forEach(k => set.add(k));
    const list = Array.from(set).slice(-300);
    localStorage.setItem(LS_AUTO_PRINTED_BILL_KEY, JSON.stringify(list));

    // Multi-tab atomic lock for 24 hours so background auto-print never duplicates it
    const lockExpiry = (Date.now() + 86400000).toString();
    keysToAdd.forEach(k => {
      localStorage.setItem(`hotel_pos_print_lock_bill_${k}`, lockExpiry);
    });

    if ('BroadcastChannel' in window) {
      const bc = new BroadcastChannel('hotel_pos_auto_print');
      bc.postMessage({
        type: 'BILL_PRINTED',
        orderId,
        roundNumber,
        timestamp: Date.now(),
      });
      bc.close();
    }

    // Record asynchronously on server
    import('@/app/actions').then(({ recordOrderPrint }) => {
      recordOrderPrint(orderId, 'bill').catch(() => {});
    }).catch(() => {});
  } catch {
    // ignore
  }
}

/**
 * Checks if a customer bill has already been printed.
 */
export function isBillPrinted(orderId: string, roundNumber: number = 1, order?: any): boolean {
  if (order) {
    if (order.billPrintCount && order.billPrintCount > 0) return true;
    if (order.printCount && order.printCount > 0) return true;
    if (order.billPrinted) return true;
  }
  if (typeof window === 'undefined' || !orderId) return false;
  try {
    const raw = localStorage.getItem(LS_AUTO_PRINTED_BILL_KEY);
    if (!raw) return false;
    const set = new Set<string>(JSON.parse(raw));
    return set.has(orderId) || set.has(`${orderId}_r${roundNumber}`);
  } catch {
    return false;
  }
}
