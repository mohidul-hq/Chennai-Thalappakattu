import { PrinterConfig } from './types';

const STORAGE_KEY = 'shifa_hotel_printer_config';

export const DEFAULT_PRINTER_CONFIG: PrinterConfig = {
  paperWidth: '80mm',
  engine: 'universal',
  windowsPrinterName: '',
  autoCut: true,
  openCashDrawer: true,
  autoPrintKot: false,
  upiId: '',
  gstin: '',
  fssai: '',
  headerMessage: '',
  footerMessage: 'Thank you for dining with us! Visit again.',
};

export function getStoredPrinterConfig(): PrinterConfig {
  if (typeof window === 'undefined') return DEFAULT_PRINTER_CONFIG;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PRINTER_CONFIG;
    return { ...DEFAULT_PRINTER_CONFIG, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PRINTER_CONFIG;
  }
}

export function saveStoredPrinterConfig(config: Partial<PrinterConfig>): PrinterConfig {
  if (typeof window === 'undefined') return DEFAULT_PRINTER_CONFIG;
  try {
    const current = getStoredPrinterConfig();
    const updated = { ...current, ...config };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return DEFAULT_PRINTER_CONFIG;
  }
}
