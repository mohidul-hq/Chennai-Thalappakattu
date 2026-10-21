'use client';

import { useState, useEffect } from 'react';
import { Printer, RefreshCw, Check, X, ChefHat, Building2, Zap, AlertCircle, Laptop, Clock } from 'lucide-react';
import { getStoredPrinterConfig, saveStoredPrinterConfig } from '@/lib/printer/printerStorage';
import { PrinterService } from '@/lib/printer/PrinterService';
import { PrinterConfig, AUTO_BILL_TIMING_OPTIONS } from '@/lib/printer/types';

interface PrinterSelectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  restaurantName?: string;
  onPrinterSaved?: (config: PrinterConfig) => void;
}

export default function PrinterSelectionModal({
  isOpen,
  onClose,
  restaurantName = 'Hotel POS',
  onPrinterSaved,
}: PrinterSelectionModalProps) {
  const [config, setConfig] = useState<PrinterConfig>(getStoredPrinterConfig());
  const [availablePrinters, setAvailablePrinters] = useState<string[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [customFrontDesk, setCustomFrontDesk] = useState('');
  const [customKitchen, setCustomKitchen] = useState('');
  const [testingStation, setTestingStation] = useState<'FRONT' | 'KITCHEN' | null>(null);
  const [statusMessage, setStatusMessage] = useState('');

  // Scan printers on modal open
  const scanPrinters = async () => {
    setIsScanning(true);
    setStatusMessage('');
    try {
      const printers = await PrinterService.getDevicePrinters();
      setAvailablePrinters(printers);
      setStatusMessage(`Found ${printers.length} available printer(s) on this device`);
      setTimeout(() => setStatusMessage(''), 3000);
    } catch (err: any) {
      console.warn('Scan printers error:', err);
      setStatusMessage('Used standard thermal printer profiles');
    } finally {
      setIsScanning(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      const current = getStoredPrinterConfig();
      setConfig(current);
      setCustomFrontDesk(current.frontDeskPrinterName || '');
      setCustomKitchen(current.kitchenPrinterName || '');
      scanPrinters();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSelectFrontDesk = (printerName: string) => {
    const updated = saveStoredPrinterConfig({
      frontDeskPrinterName: printerName,
      windowsPrinterName: printerName || config.kitchenPrinterName || '',
    });
    setConfig(updated);
    setCustomFrontDesk(printerName);
    if (typeof window !== 'undefined' && (window as any).electronAPI?.setPrinter) {
      (window as any).electronAPI.setPrinter(printerName);
    }
    onPrinterSaved?.(updated);
  };

  const handleSelectKitchen = (printerName: string) => {
    const updated = saveStoredPrinterConfig({
      kitchenPrinterName: printerName,
    });
    setConfig(updated);
    setCustomKitchen(printerName);
    onPrinterSaved?.(updated);
  };

  const handleTestPrint = async (station: 'FRONT' | 'KITCHEN') => {
    setTestingStation(station);
    setStatusMessage('');
    try {
      const targetPrinter =
        station === 'FRONT'
          ? config.frontDeskPrinterName || config.windowsPrinterName || ''
          : config.kitchenPrinterName || config.windowsPrinterName || '';

      const res = await PrinterService.printTestReceipt(
        restaurantName,
        {
          paperWidth: config.paperWidth,
          windowsPrinterName: targetPrinter,
        },
        station === 'FRONT' ? 'FRONT DESK' : 'KITCHEN'
      );

      if (res.success) {
        setStatusMessage(`Test ticket sent to ${targetPrinter || 'Default Printer'}!`);
      } else {
        setStatusMessage(`Test print: ${res.message || 'Check printer connection'}`);
      }
    } catch (e: any) {
      setStatusMessage(`Error: ${e.message}`);
    } finally {
      setTestingStation(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-background/80 backdrop-blur-sm animate-[fadeIn_0.2s_ease-out]">
      <div className="w-full max-w-lg bg-card border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Header */}
        <div className="px-5 py-4 border-b border-border bg-muted/20 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-foreground">Select Device Printer</h3>
              <p className="text-xs text-muted-foreground">
                Assign connected thermal printers for this device
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={scanPrinters}
              disabled={isScanning}
              className="p-1.5 rounded-lg border border-border bg-background hover:bg-muted text-muted-foreground hover:text-foreground text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer"
              title="Refresh / Scan available printers on this device"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin text-blue-500' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          
          {/* Status Message */}
          {statusMessage && (
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/50 text-blue-800 dark:text-blue-200 text-xs font-medium flex items-center gap-2 animate-[fadeIn_0.2s_ease-out]">
              <Zap className="w-3.5 h-3.5 shrink-0 text-blue-500" />
              <span>{statusMessage}</span>
            </div>
          )}

          {/* Device notice */}
          <div className="p-3 rounded-xl bg-muted/40 border border-border text-[11px] text-muted-foreground flex items-center gap-2">
            <Laptop className="w-4 h-4 text-blue-500 shrink-0" />
            <span>
              Settings saved here apply to <strong>this computer/terminal</strong>. Multi-device setups can route each cashier or tablet independently.
            </span>
          </div>

          {/* Station 1: Front Desk / Cashier Printer */}
          <div className="p-4 rounded-xl border border-blue-500/20 bg-blue-500/5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span className="font-bold text-foreground text-xs">Front Desk / Cashier Printer</span>
              </div>
              <button
                onClick={() => handleTestPrint('FRONT')}
                disabled={testingStation === 'FRONT'}
                className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Printer className={`w-3 h-3 ${testingStation === 'FRONT' ? 'animate-spin' : ''}`} />
                <span>{testingStation === 'FRONT' ? 'Testing...' : 'Test Print'}</span>
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] text-muted-foreground font-semibold">Active Selection:</label>
              <select
                value={config.frontDeskPrinterName || ''}
                onChange={(e) => handleSelectFrontDesk(e.target.value)}
                className="w-full bg-background border border-border rounded-xl px-3 py-2 text-xs font-bold text-foreground focus:ring-2 focus:ring-blue-500 outline-none"
              >
                <option value="">(Default Windows Printer)</option>
                {availablePrinters.map((p) => (
                  <option key={p} value={p}>
                    {p} {config.frontDeskPrinterName === p ? '(Active)' : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Custom input if needed */}
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                placeholder="Or type custom printer name (e.g. POS-80)..."
                value={customFrontDesk}
                onChange={(e) => setCustomFrontDesk(e.target.value)}
                className="flex-1 bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground/60 focus:ring-1 focus:ring-blue-500 outline-none"
              />
              <button
                type="button"
                onClick={() => handleSelectFrontDesk(customFrontDesk.trim())}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors cursor-pointer shadow-xs"
              >
                Apply
              </button>
            </div>
          </div>

          {/* Station 2: Kitchen Printer */}
          <div className="p-4 rounded-xl border border-amber-500/20 bg-amber-500/5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ChefHat className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span className="font-bold text-foreground text-xs">Kitchen / Cook Station Printer</span>
              </div>
              <button
                onClick={() => handleTestPrint('KITCHEN')}
                disabled={testingStation === 'KITCHEN'}
                className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Printer className={`w-3 h-3 ${testingStation === 'KITCHEN' ? 'animate-spin' : ''}`} />
                <span>{testingStation === 'KITCHEN' ? 'Testing...' : 'Test Print'}</span>
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] text-muted-foreground font-semibold">Active Selection:</label>
              <select
                value={config.kitchenPrinterName || ''}
                onChange={(e) => handleSelectKitchen(e.target.value)}
                className="w-full bg-background border border-border rounded-xl px-3 py-2 text-xs font-bold text-foreground focus:ring-2 focus:ring-amber-500 outline-none"
              >
                <option value="">(Default Windows Printer)</option>
                {availablePrinters.map((p) => (
                  <option key={p} value={p}>
                    {p} {config.kitchenPrinterName === p ? '(Active)' : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Custom input if needed */}
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                placeholder="Or type custom printer name (e.g. Kitchen-POS)..."
                value={customKitchen}
                onChange={(e) => setCustomKitchen(e.target.value)}
                className="flex-1 bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground/60 focus:ring-1 focus:ring-amber-500 outline-none"
              />
              <button
                type="button"
                onClick={() => handleSelectKitchen(customKitchen.trim())}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors cursor-pointer shadow-xs"
              >
                Apply
              </button>
            </div>
          </div>

          {/* Auto Bill Print Timing Preset */}
          <div className="p-3.5 rounded-xl bg-muted/30 border border-border space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span className="font-semibold text-foreground text-xs">Auto Bill Delay Timing:</span>
              </div>
              <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 rounded-full border border-blue-200 dark:border-blue-800">
                {(config.autoBillDelayMinutes ?? 0) === 0 ? 'Insta (0m)' : `${config.autoBillDelayMinutes}m delay`}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-tight">
              Customer bill auto-print timing after order placed:
            </p>
            <div className="grid grid-cols-5 gap-1.5">
              {(AUTO_BILL_TIMING_OPTIONS || []).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    const updated = saveStoredPrinterConfig({ autoBillDelayMinutes: opt.value });
                    setConfig(updated);
                    onPrinterSaved?.(updated);
                  }}
                  className={`py-1.5 px-1 rounded-lg text-center text-[11px] font-bold transition-all cursor-pointer ${
                    (config.autoBillDelayMinutes ?? 0) === opt.value
                      ? 'bg-blue-600 text-white shadow-xs ring-2 ring-blue-500/20'
                      : 'bg-background border border-border text-muted-foreground hover:text-foreground'
                  }`}
                  title={opt.desc}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Quick Paper Width Toggle */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/30 border border-border">
            <span className="font-semibold text-foreground text-xs">Paper Roll Width:</span>
            <div className="flex gap-1.5">
              {(['58mm', '80mm'] as const).map((width) => (
                <button
                  key={width}
                  type="button"
                  onClick={() => {
                    const updated = saveStoredPrinterConfig({ paperWidth: width });
                    setConfig(updated);
                    onPrinterSaved?.(updated);
                  }}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                    config.paperWidth === width
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-background border border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {width} ({width === '58mm' ? '2"' : '3"'})
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-border bg-muted/20 flex items-center justify-end shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>

      </div>
    </div>
  );
}
