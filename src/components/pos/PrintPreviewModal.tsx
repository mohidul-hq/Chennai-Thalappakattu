'use client';

import { useState, useEffect } from 'react';
import { Printer, X, Settings2, Check, RefreshCw, Bluetooth, Usb, Globe, Sliders, Zap, Receipt, ChefHat, Building2 } from 'lucide-react';
import { POSOrder, KOTBatch, PrinterConfig, PaperWidth, PrintEngine } from '@/lib/printer/types';
import { getStoredPrinterConfig, saveStoredPrinterConfig } from '@/lib/printer/printerStorage';
import { PrinterService } from '@/lib/printer/PrinterService';
import { ReceiptRenderer } from '@/lib/printer/ReceiptRenderer';
import { calculateBillAmounts, resolveBillDocumentTitle } from '@/lib/printer/TextFormatter';
import { WebBluetoothDriver } from '@/lib/printer/WebBluetoothDriver';

interface PrintPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  order?: POSOrder | any;
  kot?: KOTBatch;
  defaultTab?: 'bill' | 'kot';
  restaurantDetails: {
    name: string;
    address?: string;
    phone?: string;
    gstin?: string;
    fssai?: string;
    tagline?: string;
  };
  serverPrinterConfig?: Partial<PrinterConfig>;
  onPrintSuccess?: () => void;
}

export default function PrintPreviewModal({
  isOpen,
  onClose,
  order,
  kot,
  defaultTab = 'bill',
  restaurantDetails,
  serverPrinterConfig,
  onPrintSuccess,
}: PrintPreviewModalProps) {
  const [activeTab, setActiveTab] = useState<'bill' | 'kot'>(defaultTab);
  const [config, setConfig] = useState<PrinterConfig>(getStoredPrinterConfig(serverPrinterConfig));
  const [showConfig, setShowConfig] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string>('');
  const [isPrinting, setIsPrinting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [selectedBatchIndex, setSelectedBatchIndex] = useState<number>(-1);

  useEffect(() => {
    if (isOpen) {
      const stored = getStoredPrinterConfig(serverPrinterConfig);
      const merged = { ...stored, ...serverPrinterConfig };
      setConfig(merged);
      setActiveTab(defaultTab);
      setStatusMsg('');
      if (Array.isArray(order?.kotBatches) && order.kotBatches.length > 0) {
        setSelectedBatchIndex(order.kotBatches.length - 1);
      } else {
        setSelectedBatchIndex(-1);
      }
    }
  }, [isOpen, defaultTab, serverPrinterConfig, order]);

  // Generate preview whenever tab, config, order, or selected batch changes
  useEffect(() => {
    if (!isOpen) return;

    const generatePreview = async () => {
      if (activeTab === 'kot') {
        let targetKot: KOTBatch;
        if (kot) {
          targetKot = kot;
        } else if (order?.pendingKotBatch && (selectedBatchIndex === -1 || selectedBatchIndex === (order.kotBatches?.length || 1) - 1)) {
          targetKot = order.pendingKotBatch;
        } else if (Array.isArray(order?.kotBatches) && order.kotBatches.length > 0) {
          if (selectedBatchIndex >= 0 && selectedBatchIndex < order.kotBatches.length) {
            targetKot = order.kotBatches[selectedBatchIndex];
          } else {
            // All items combined
            targetKot = {
              id: `${order.id}-all`,
              batchNumber: 1,
              timestamp: order.createdAt || Date.now(),
              orderId: order.id,
              tableNumber: order.tableNumber || '1',
              customerName: order.customerName,
              waiterName: order.waiterName,
              type: 'NEW',
              items: order.items || [],
              isAddon: false,
            };
          }
        } else {
          targetKot = {
            id: 'KOT-' + Date.now(),
            batchNumber: 1,
            timestamp: order?.createdAt || Date.now(),
            orderId: order?.id || 'ORD-001',
            tableNumber: order?.tableNumber || '1',
            customerName: order?.customerName,
            waiterName: order?.waiterName,
            type: 'NEW',
            items: order?.items || [],
            isAddon: false,
          };
        }
        const html = ReceiptRenderer.renderKOTHtml(targetKot, false, config.paperWidth);
        setPreviewHtml(html);
      } else if (order) {
        // Ensure order has all required fields
        const isMerged = Boolean(order.isMerged || (Array.isArray(order.kotBatches) && order.kotBatches.length > 1) || (order.totalRounds && order.totalRounds > 1));
        const totalRounds = order.totalRounds || (Array.isArray(order.kotBatches) ? order.kotBatches.length : 1);

        const normalizedOrder: POSOrder = {
          id: order.id || 'ORD-001',
          invoiceNo: order.invoiceNo,
          tableNumber: order.tableNumber || '1',
          orderType: order.orderType,
          items: order.items || [],
          subtotal: order.subtotal || order.totalAmount || 0,
          discountAmount: order.discountAmount || 0,
          packingCharge: order.packingCharge,
          taxAmount: order.taxAmount || 0,
          roundOff: order.roundOff,
          totalAmount: order.totalAmount || 0,
          paymentMode: order.paymentMode || 'Cash',
          status: order.status || 'New',
          createdAt: order.createdAt || Date.now(),
          customerName: order.customerName || undefined,
          waiterName: order.waiterName || undefined,
          kotBatches: order.kotBatches || undefined,
          isMerged,
          totalRounds,
          hasAddons: Boolean(order.hasAddons || isMerged),
        };

        const html = await ReceiptRenderer.renderCustomerBillHtml(
          normalizedOrder,
          restaurantDetails,
          config,
          (order.printCount || 0) > 0
        );
        setPreviewHtml(html);
      }
    };

    generatePreview();
  }, [isOpen, activeTab, config, order, kot, restaurantDetails, selectedBatchIndex]);

  if (!isOpen) return null;

  const handleConfigChange = (changes: Partial<PrinterConfig>) => {
    const updated = saveStoredPrinterConfig(changes);
    setConfig(updated);
  };

  const handlePrint = async () => {
    setIsPrinting(true);
    setStatusMsg('');

    try {
      if (activeTab === 'kot') {
        let targetKot: KOTBatch;
        if (kot) {
          targetKot = kot;
        } else if (order?.pendingKotBatch && (selectedBatchIndex === -1 || selectedBatchIndex === (order.kotBatches?.length || 1) - 1)) {
          targetKot = order.pendingKotBatch;
        } else if (Array.isArray(order?.kotBatches) && order.kotBatches.length > 0) {
          if (selectedBatchIndex >= 0 && selectedBatchIndex < order.kotBatches.length) {
            targetKot = order.kotBatches[selectedBatchIndex];
          } else {
            targetKot = {
              id: `${order.id}-all`,
              batchNumber: 1,
              timestamp: order.createdAt || Date.now(),
              orderId: order.id,
              tableNumber: order.tableNumber || '1',
              customerName: order.customerName,
              waiterName: order.waiterName,
              type: 'NEW',
              items: order.items || [],
              isAddon: false,
            };
          }
        } else {
          targetKot = {
            id: 'KOT-' + Date.now(),
            batchNumber: 1,
            timestamp: order?.createdAt || Date.now(),
            orderId: order?.id || 'ORD-001',
            tableNumber: order?.tableNumber || '1',
            customerName: order?.customerName,
            waiterName: order?.waiterName,
            type: 'NEW',
            items: order?.items || [],
            isAddon: false,
          };
        }

        const res = await PrinterService.printKOT(targetKot, false, config);
        if (res.success) {
          setStatusMsg('KOT sent to printer!');
          onPrintSuccess?.();
          setTimeout(onClose, 1200);
        } else {
          setStatusMsg(res.message || 'Failed to print KOT');
        }
      } else if (order) {
        const normalizedOrder: POSOrder = {
          id: order.id,
          invoiceNo: order.invoiceNo,
          tableNumber: order.tableNumber,
          orderType: order.orderType,
          items: order.items,
          subtotal: order.subtotal || order.totalAmount,
          discountAmount: order.discountAmount || 0,
          packingCharge: order.packingCharge,
          taxAmount: order.taxAmount || 0,
          roundOff: order.roundOff,
          totalAmount: order.totalAmount,
          paymentMode: order.paymentMode || 'Cash',
          status: order.status,
          createdAt: order.createdAt,
        };

        const res = await PrinterService.printCustomerBill(
          normalizedOrder,
          restaurantDetails,
          (order.printCount || 0) > 0,
          config
        );

        if (res.success) {
          setStatusMsg('Bill sent to printer!');
          onPrintSuccess?.();
          setTimeout(onClose, 1200);
        } else {
          setStatusMsg(res.message || 'Failed to print bill');
        }
      }
    } catch (err: any) {
      setStatusMsg(err.message || 'Error occurred while printing');
    } finally {
      setIsPrinting(false);
    }
  };

  const handleConnectBluetooth = async () => {
    try {
      setStatusMsg('Searching for Bluetooth printer...');
      await WebBluetoothDriver.connect();
      handleConfigChange({ engine: 'bluetooth' });
      setStatusMsg('Connected to ' + (WebBluetoothDriver.getDeviceName() || 'Bluetooth printer'));
    } catch (e: any) {
      handleConfigChange({ engine: 'universal' });
      setStatusMsg(e.message || 'Direct Bluetooth unavailable. Switched to Universal System Print.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-card border border-border text-card-foreground rounded-2xl shadow-2xl max-w-xl w-full overflow-hidden flex flex-col my-auto max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/40">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-base tracking-tight">Thermal Printer Console</h2>
              <p className="text-xs text-muted-foreground">Preview & Print for Any Thermal Printer</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowConfig(!showConfig)}
              className={`p-2 rounded-xl border text-sm transition-all flex items-center gap-1.5 ${
                showConfig
                  ? 'bg-blue-500 text-white border-blue-500'
                  : 'bg-background hover:bg-muted border-border text-muted-foreground'
              }`}
              title="Printer Settings"
            >
              <Sliders className="w-4 h-4" />
              <span className="text-xs font-semibold hidden sm:inline">Settings</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-muted-foreground hover:bg-muted transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Settings Drawer (Expandable) */}
        {showConfig && (
          <div className="bg-muted/30 border-b border-border p-4 space-y-3 transition-all text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Paper Width */}
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Paper Roll Size</label>
                <div className="flex rounded-lg border border-border bg-background p-1 gap-1">
                  <button
                    onClick={() => handleConfigChange({ paperWidth: '58mm' })}
                    className={`flex-1 py-1.5 rounded-md font-medium text-xs transition-colors ${
                      config.paperWidth === '58mm'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    58mm (2 Inch)
                  </button>
                  <button
                    onClick={() => handleConfigChange({ paperWidth: '80mm' })}
                    className={`flex-1 py-1.5 rounded-md font-medium text-xs transition-colors ${
                      config.paperWidth === '80mm'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    80mm (3 Inch)
                  </button>
                </div>
              </div>

              {/* Print Engine */}
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Print Channel</label>
                <div className="flex rounded-lg border border-border bg-background p-1 gap-1">
                  <button
                    onClick={() => handleConfigChange({ engine: 'universal' })}
                    className={`flex-1 py-1.5 rounded-md font-medium text-xs flex items-center justify-center gap-1 transition-colors ${
                      config.engine === 'universal'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                    title="Works with 100% of printers & devices"
                  >
                    <Globe className="w-3 h-3" /> System
                  </button>
                  <button
                    onClick={() => handleConfigChange({ engine: 'windows-spooler' })}
                    className={`flex-1 py-1.5 rounded-md font-medium text-xs flex items-center justify-center gap-1 transition-colors ${
                      config.engine === 'windows-spooler'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                    title="Silent background printing with 0 popups via Windows spooler"
                  >
                    <Zap className="w-3 h-3 text-amber-300" /> Silent Spool
                  </button>
                  <button
                    onClick={() => handleConfigChange({ engine: 'usb' })}
                    className={`flex-1 py-1.5 rounded-md font-medium text-xs flex items-center justify-center gap-1 transition-colors ${
                      config.engine === 'usb'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                    title="Direct USB cable raw"
                  >
                    <Usb className="w-3 h-3" /> USB
                  </button>
                </div>
              </div>
            </div>

            {/* Active Destination Station indicator */}
            <div className="flex items-center justify-between p-2 rounded-lg bg-background border border-border text-[11px]">
              <span className="text-muted-foreground font-medium">Printer Destination:</span>
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                {activeTab === 'kot' ? (
                  <>
                    <ChefHat className="w-3.5 h-3.5 text-amber-500" />
                    Kitchen ({config.kitchenPrinterName || config.windowsPrinterName || 'Default Printer'})
                  </>
                ) : (
                  <>
                    <Building2 className="w-3.5 h-3.5 text-blue-500" />
                    Front Desk ({config.frontDeskPrinterName || config.windowsPrinterName || 'Default Printer'})
                  </>
                )}
              </span>
            </div>

            {/* UPI ID setting */}
            <div className="flex items-center gap-2">
              <span className="font-semibold text-muted-foreground whitespace-nowrap">UPI ID (for QR):</span>
              <input
                type="text"
                placeholder="e.g. hotelpos@upi"
                value={config.upiId || ''}
                onChange={e => handleConfigChange({ upiId: e.target.value })}
                className="flex-1 bg-background border border-border rounded-lg px-2.5 py-1 text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              />
            </div>
          </div>
        )}

        {/* Zero-Popup Tip Banner */}
        <div className="mx-6 mt-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
          <Zap className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-foreground">Want to print with ZERO popups?</div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">
              Run <code className="bg-amber-500/20 text-amber-900 dark:text-amber-200 px-1 py-0.5 rounded font-mono font-bold">POS-Silent.bat</code> or install the Desktop Client (.exe) for direct silent printing!
            </div>
          </div>
        </div>

        {/* Tab Selection */}
        <div className="flex items-center gap-2 px-6 pt-3">
          <button
            onClick={() => setActiveTab('bill')}
            className={`flex-1 py-2 text-xs font-bold rounded-xl border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'bill'
                ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            {order
              ? (resolveBillDocumentTitle({
                  gstin: restaurantDetails?.gstin !== undefined ? String(restaurantDetails.gstin).trim() : String(config?.gstin || '').trim(),
                  taxAmount: calculateBillAmounts(order, (order.items || []).filter((i: any) => !i?.isVoided)).taxAmount,
                }) === 'TAX INVOICE'
                  ? 'Tax Invoice'
                  : 'Customer Bill')
              : 'Customer Bill'}
          </button>
          <button
            onClick={() => setActiveTab('kot')}
            className={`flex-1 py-2 text-xs font-bold rounded-xl border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'kot'
                ? 'border-amber-600 bg-amber-600 text-white shadow-xs'
                : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <ChefHat className="w-3.5 h-3.5" />
            Kitchen Order Ticket (KOT)
          </button>
        </div>

        {/* Multi-Round Batch Selector for KOT */}
        {activeTab === 'kot' && Array.isArray(order?.kotBatches) && order.kotBatches.length > 1 && (
          <div className="flex items-center gap-1.5 px-6 pt-2.5 overflow-x-auto text-xs">
            <span className="font-semibold text-muted-foreground shrink-0 text-[11px]">Select Round:</span>
            {order.kotBatches.map((b: any, idx: number) => (
              <button
                key={b.id || idx}
                type="button"
                onClick={() => setSelectedBatchIndex(idx)}
                className={`px-2.5 py-1 text-[11px] font-bold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                  selectedBatchIndex === idx
                    ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                    : 'bg-muted/50 text-muted-foreground hover:bg-muted border-border'
                }`}
              >
                Round #{b.batchNumber || idx + 1} {b.isAddon ? '(Add-on)' : ''}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSelectedBatchIndex(-2)}
              className={`px-2.5 py-1 text-[11px] font-bold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                selectedBatchIndex === -2
                  ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                  : 'bg-muted/50 text-muted-foreground hover:bg-muted border-border'
              }`}
            >
              All Items Combined
            </button>
          </div>
        )}

        {/* Receipt Live Preview Box */}
        <div className="p-6 flex-1 overflow-y-auto">
          <div className="flex justify-center bg-muted/40 p-4 rounded-2xl border border-dashed border-border min-h-[300px]">
            <div
              className={`bg-white text-black p-4 shadow-xl border border-gray-200 transition-all font-mono text-xs ${
                config.paperWidth === '58mm' ? 'w-[260px]' : 'w-[340px]'
              }`}
              style={{
                fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif, monospace',
                lineHeight: '1.25',
              }}
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          </div>
        </div>

        {/* Status / Error Banner */}
        {statusMsg && (
          <div className="px-6 py-2 bg-blue-50 dark:bg-blue-950/40 border-t border-blue-100 dark:border-blue-900/30 text-blue-700 dark:text-blue-300 text-xs font-medium text-center">
            {statusMsg}
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-border bg-muted/20 gap-3">
          <div className="text-xs text-muted-foreground">
            Width: <span className="font-bold text-foreground">{config.paperWidth}</span> • Mode:{' '}
            <span className="font-bold text-foreground uppercase">{config.engine}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold border border-border bg-background hover:bg-muted transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handlePrint}
              disabled={isPrinting}
              className="px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-2 shadow-sm active:scale-95 transition-all disabled:opacity-50"
            >
              {isPrinting ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Printing...
                </>
              ) : (
                <>
                  <Printer className="w-3.5 h-3.5" /> Print {activeTab === 'kot' ? 'KOT' : 'Bill'}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
