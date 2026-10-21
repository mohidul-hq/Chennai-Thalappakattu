import { PrinterConfig } from './types';

const STORAGE_KEY = 'hotel_pos_printer_config';
const LEGACY_STORAGE_KEY = 'shifa_hotel_printer_config';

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

export const DEFAULT_PRINTER_CONFIG: PrinterConfig = {
  paperWidth: '80mm',
  engine: 'universal',
  windowsPrinterName: '',
  kitchenPrinterName: '',
  frontDeskPrinterName: '',
  autoCut: true,
  openCashDrawer: true,
  autoPrintKot: false,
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
      // If local is empty or server has valid value, sync it across devices
      upiId: sPrinter.upiId || current.upiId || '',
      paperWidth: sPrinter.paperWidth || current.paperWidth || '80mm',
      footerMessage: sPrinter.footerMessage || current.footerMessage || 'Thank you for dining with us! Visit again.',
      gstin: serverSettings.gstin || sPrinter.gstin || current.gstin || '',
      fssai: serverSettings.fssai || sPrinter.fssai || current.fssai || '',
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
