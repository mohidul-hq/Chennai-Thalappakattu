import { POSOrder, KOTBatch, DailySalesReport, PrinterConfig } from './types';
import { getStoredPrinterConfig, markKotBatchAsPrinted, markBillAsPrinted } from './printerStorage';
import { UniversalPrinter } from './UniversalPrint';
import { EscPosGenerator } from './EscPosGenerator';
import { TextFormatter } from './TextFormatter';
import { ReceiptRenderer } from './ReceiptRenderer';
import { WebBluetoothDriver } from './WebBluetoothDriver';
import { WebUsbDriver } from './WebUsbDriver';
import { printSilentViaWindows } from '@/app/actions';
import { splitKOTItemsByStation } from './kitchenRouting';
import { calculateOpeningOffer } from '@/lib/promotion';

export class PrinterService {
  // Global print FIFO queue to guarantee print jobs are strictly serialized
  // and prevent hardware print spooler deadlocks or skipped tickets.
  private static printQueue: Promise<any> = Promise.resolve();

  /**
   * Enqueues a print job so that concurrent print requests (e.g. KOT + Bill or multi-orders)
   * never collide or lock the thermal printer hardware/driver.
   */
  static enqueuePrint<T>(task: () => Promise<T>): Promise<T> {
    const next = PrinterService.printQueue.then(
      async () => {
        try {
          const result = await task();
          // Safe buffer time after printing for thermal cutter and printer buffer flush
          // 500ms is sufficient for Windows spooler; actual print call adds its own network/USB latency
          await new Promise(r => setTimeout(r, 500));
          return result;
        } catch (err) {
          await new Promise(r => setTimeout(r, 500));
          throw err;
        }
      },
      async (prevErr) => {
        console.warn('Recovering from prior print job error:', prevErr);
        try {
          const result = await task();
          await new Promise(r => setTimeout(r, 500));
          return result;
        } catch (err) {
          await new Promise(r => setTimeout(r, 500));
          throw err;
        }
      }
    );

    PrinterService.printQueue = next.catch(() => {});
    return next;
  }

  /**
   * Prints Kitchen Order Ticket (KOT).
   */
  static async printKOT(
    kot: KOTBatch,
    isDuplicate = false,
    overrideConfig?: Partial<PrinterConfig>
  ): Promise<{ success: boolean; message?: string }> {
    const config = { ...getStoredPrinterConfig(overrideConfig), ...overrideConfig };

    // Opening offer: Only synthesize promotional items if openingOfferEnabled is explicitly TRUE.
    // When offer is closed/turned off in admin settings, NEVER inject promo items and strictly strip any promo items or marketing notes.
    const isOfferActive = Boolean(
      overrideConfig?.openingOfferEnabled !== undefined
        ? overrideConfig.openingOfferEnabled
        : (config as any)?.openingOfferEnabled
    );

    let rawKotItems = Array.isArray(kot.items) ? [...kot.items] : [];

    if (isOfferActive) {
      const hasPromoFreeItem = rawKotItems.some(
        (it: any) => it.isPromoFree || String(it.name || '').includes('(FREE PROMO)')
      );
      if (!hasPromoFreeItem) {
        const offerResult = calculateOpeningOffer(rawKotItems, true);
        if (offerResult.freeItems.length > 0) {
          rawKotItems.push(...offerResult.freeItems);
        }
      }
    } else {
      // Offer is closed/off: eliminate any free promo items from KOT
      rawKotItems = rawKotItems.filter(
        (it: any) => !it.isPromoFree && !String(it.name || '').includes('(FREE PROMO)')
      );
    }

    // Clean promotional marketing notes from KOT items so kitchen cooks only see actual cooking instructions
    rawKotItems = rawKotItems.map((item: any) => {
      if (item.notes && (
        item.notes.includes('Grand Opening') ||
        item.notes.includes('Buy 2 Get 1') ||
        item.notes.includes('FREE PROMO')
      )) {
        return { ...item, notes: undefined };
      }
      return item;
    });

    const resolvedKot: KOTBatch = { ...kot, items: rawKotItems };

    const normalEnabled = overrideConfig?.kitchenPrinterEnabled !== undefined
      ? Boolean(overrideConfig.kitchenPrinterEnabled)
      : config.kitchenPrinterEnabled !== false;

    const tandoorEnabled = overrideConfig?.tandoorPrinterEnabled !== undefined
      ? Boolean(overrideConfig.tandoorPrinterEnabled)
      : config.tandoorPrinterEnabled !== false;

    if (resolvedKot.kitchenStation === 'Normal' && !normalEnabled) {
      return { success: false, message: 'Normal Kitchen printer is toggled OFF in settings.' };
    }

    if (resolvedKot.kitchenStation === 'Tandoor' && !tandoorEnabled) {
      return { success: false, message: 'Tandoor Kitchen printer is toggled OFF in settings.' };
    }

    if (!normalEnabled && !tandoorEnabled) {
      return { success: false, message: 'All kitchen printers are currently toggled OFF in settings.' };
    }

    const hasTandoorPrinter = Boolean(
      tandoorEnabled &&
      config.tandoorPrinterName &&
      config.tandoorPrinterName.trim() &&
      config.tandoorPrinterName !== config.kitchenPrinterName
    );

    // Multi-Kitchen Split: If Tandoor printer is configured and station not explicitly tagged
    if (hasTandoorPrinter && !resolvedKot.kitchenStation && !overrideConfig?.skipMultiKitchenSplit) {
      const { normalItems, tandoorItems } = splitKOTItemsByStation(resolvedKot.items || []);

      if (normalItems.length > 0 && tandoorItems.length > 0) {
        // 1. Normal Kitchen Ticket (if enabled)
        let normalRes: { success: boolean; message?: string } = { success: true, message: '' };
        if (normalEnabled) {
          normalRes = await this.printKOT(
            { ...resolvedKot, items: normalItems, kitchenStation: 'Normal' },
            isDuplicate,
            {
              ...config,
              windowsPrinterName: config.kitchenPrinterName || config.windowsPrinterName,
              skipMultiKitchenSplit: true,
            }
          );
          // Hardware pacing
          await new Promise((r) => setTimeout(r, 600));
        }

        // 2. Tandoor Kitchen Ticket (if enabled)
        let tandoorRes: { success: boolean; message?: string } = { success: true, message: '' };
        if (tandoorEnabled) {
          tandoorRes = await this.printKOT(
            { ...resolvedKot, items: tandoorItems, kitchenStation: 'Tandoor' },
            isDuplicate,
            {
              ...config,
              windowsPrinterName: config.tandoorPrinterName,
              skipMultiKitchenSplit: true,
            }
          );
        }

        return {
          success: normalRes.success || tandoorRes.success,
          message: normalEnabled ? 'KOT printed to Normal & Tandoor kitchens' : 'Tandoor KOT printed (Normal Kitchen OFF)',
        };
      } else if (tandoorItems.length > 0 && tandoorEnabled) {
        return this.printKOT(
          { ...resolvedKot, items: tandoorItems, kitchenStation: 'Tandoor' },
          isDuplicate,
          {
            ...config,
            windowsPrinterName: config.tandoorPrinterName,
            skipMultiKitchenSplit: true,
          }
        );
      } else if (normalItems.length > 0 && normalEnabled) {
        return this.printKOT(
          { ...resolvedKot, items: normalItems, kitchenStation: 'Normal' },
          isDuplicate,
          {
            ...config,
            windowsPrinterName: config.kitchenPrinterName || config.windowsPrinterName,
            skipMultiKitchenSplit: true,
          }
        );
      } else if (normalItems.length > 0 && !normalEnabled) {
        return { success: false, message: 'Normal Kitchen printer is toggled OFF in settings.' };
      }
    }

    const result = await this.enqueuePrint(async () => {
      const targetPrinter = overrideConfig?.windowsPrinterName !== undefined
        ? overrideConfig.windowsPrinterName
        : (resolvedKot.kitchenStation === 'Tandoor'
            ? (config.tandoorPrinterName || config.kitchenPrinterName || config.windowsPrinterName || '')
            : (config.kitchenPrinterName || config.windowsPrinterName || ''));

      try {
        // 1. If running in Electron desktop client (.exe), use native silent printing (zero popups)
        const isElectron = typeof window !== 'undefined' && Boolean((window as any).electronAPI?.isElectron);
        if (isElectron) {
          const html = ReceiptRenderer.renderKOTHtml(resolvedKot, isDuplicate, config.paperWidth);
          const success = await UniversalPrinter.printHtml(html, config.paperWidth, targetPrinter);
          return { success };
        }

        const useWindows =
          config.engine === 'windows-spooler' &&
          Boolean(targetPrinter && targetPrinter.trim());

        if (useWindows) {
          const formatter = new TextFormatter(config.paperWidth);
          const lines: string[] = [];
          if (resolvedKot.isCatchUp || (resolvedKot.elapsedMinutes && resolvedKot.elapsedMinutes >= 3)) {
            const mins = resolvedKot.elapsedMinutes || Math.max(1, Math.round((Date.now() - resolvedKot.timestamp) / 60000));
            lines.push(formatter.divider('='));
            lines.push(formatter.center('*** OFFLINE CATCH-UP TICKET ***'));
            lines.push(formatter.center('*** ORDER PLACED ' + mins + 'M AGO ***'));
            lines.push(formatter.center('*** VERIFY BEFORE COOKING ***'));
            lines.push(formatter.divider('='));
          }
          if (isDuplicate) lines.push(formatter.center('*** DUPLICATE KOT ***'));
          if (resolvedKot.kitchenStation === 'Tandoor') {
            lines.push(formatter.divider('='));
            lines.push(formatter.center('*** TANDOOR KITCHEN ***'));
            lines.push(formatter.divider('='));
          } else if (resolvedKot.kitchenStation === 'Normal') {
            lines.push(formatter.divider('='));
            lines.push(formatter.center('*** NORMAL KITCHEN ***'));
            lines.push(formatter.divider('='));
          }
          const isAddon = resolvedKot.type === 'RUNNING' || resolvedKot.batchNumber > 1 || Boolean(resolvedKot.isAddon);
          if (isAddon) {
            lines.push(formatter.center(`*** ADD-ON KOT (ROUND #${resolvedKot.batchNumber}) ***`));
            lines.push(formatter.center(`* MERGED INTO ORDER ${resolvedKot.orderId} *`));
            lines.push(formatter.center(`* NEW ITEMS ONLY - TABLE ${resolvedKot.tableNumber} *`));
          } else if (resolvedKot.type === 'CANCEL') {
            lines.push(formatter.center('*** CANCELLED KOT ***'));
          } else {
            lines.push(formatter.center(`KITCHEN TICKET #${resolvedKot.batchNumber}`));
          }
          lines.push(formatter.divider('='));
          lines.push(
            formatter.leftRight(
              `Order: ${resolvedKot.invoiceNo || resolvedKot.orderId}${isAddon ? ` (R#${resolvedKot.batchNumber})` : ''}`,
              new Date(resolvedKot.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            )
          );
          if (resolvedKot.waiterName || resolvedKot.customerName) {
            lines.push(
              formatter.leftRight(
                resolvedKot.customerName ? `Guest: ${resolvedKot.customerName}` : '',
                resolvedKot.waiterName ? `Server: ${resolvedKot.waiterName}` : ''
              )
            );
          }
          if (resolvedKot.customerPhone) {
            lines.push(formatter.left(`Phone: ${resolvedKot.customerPhone}`));
          }
          if (resolvedKot.notes) {
            lines.push(formatter.left(`Note: ${resolvedKot.notes}`));
          }
          lines.push(formatter.center(`TABLE: ${resolvedKot.tableNumber}${resolvedKot.customerName ? ` (GUEST: ${resolvedKot.customerName.toUpperCase()})` : ''}`));
          lines.push(formatter.divider('-'));
          lines.push(formatter.leftRight(isAddon ? ' QTY  ADD-ON ITEM' : ' QTY  ITEM', 'NOTES'));
          lines.push(formatter.divider('-'));
          for (const item of resolvedKot.items) {
            lines.push(...formatter.formatKOTItemRow(item.name, item.quantity, item.notes));
          }
          lines.push(formatter.divider('='));
          lines.push(formatter.center(isAddon ? `Add-on Items: ${resolvedKot.items.reduce((acc, i) => acc + i.quantity, 0)}` : `Total Items: ${resolvedKot.items.reduce((acc, i) => acc + i.quantity, 0)}`));
          lines.push('\r\n\r\n');
          const winRes = await printSilentViaWindows(lines.join('\r\n'), targetPrinter);
          if (winRes.success) return winRes;
          console.warn('Direct Windows spooler message:', winRes.message, '- falling back to Universal Print');
        }

        if (config.engine === 'bluetooth') {
          const generator = new EscPosGenerator(config);
          const bytes = generator.buildKOT(resolvedKot, isDuplicate);
          await WebBluetoothDriver.print(bytes);
          return { success: true };
        }

        if (config.engine === 'usb') {
          const generator = new EscPosGenerator(config);
          const bytes = generator.buildKOT(resolvedKot, isDuplicate);
          await WebUsbDriver.print(bytes);
          return { success: true };
        }

        // Universal Driverless Print (only for universal engine)
        const html = ReceiptRenderer.renderKOTHtml(resolvedKot, isDuplicate, config.paperWidth);
        const success = await UniversalPrinter.printHtml(html, config.paperWidth, targetPrinter);
        return { success };
      } catch (err: any) {
        console.warn('Print error:', err.message || err);
        if (config.engine === 'windows-spooler') {
          return { success: false, message: err.message || 'Windows direct print failed' };
        }
        try {
          const html = ReceiptRenderer.renderKOTHtml(resolvedKot, isDuplicate, config.paperWidth);
          const success = await UniversalPrinter.printHtml(html, config.paperWidth, targetPrinter);
          return { success, message: 'Printed via Universal Print' };
        } catch (fallbackErr: any) {
          return { success: false, message: fallbackErr.message || 'Print failed' };
        }
      }
    });
    if (result?.success && kot.orderId) {
      markKotBatchAsPrinted(kot.orderId, kot.batchNumber || 1);
    }
    return result;
  }

  /**
   * Prints Kitchen Order Cancellation Ticket (KOT Cancellation).
   * Informs the kitchen staff immediately to stop cooking.
   */
  static async printKOTCancellation(
    order: { id: string; tableNumber: string; items?: any[] },
    overrideConfig?: Partial<PrinterConfig>
  ): Promise<{ success: boolean; message?: string }> {
    const config = { ...getStoredPrinterConfig(overrideConfig), ...overrideConfig };
    const normalEnabled = overrideConfig?.kitchenPrinterEnabled !== undefined
      ? Boolean(overrideConfig.kitchenPrinterEnabled)
      : config.kitchenPrinterEnabled !== false;
    const tandoorEnabled = overrideConfig?.tandoorPrinterEnabled !== undefined
      ? Boolean(overrideConfig.tandoorPrinterEnabled)
      : config.tandoorPrinterEnabled !== false;

    const hasTandoorPrinter = Boolean(
      tandoorEnabled &&
      config.tandoorPrinterName &&
      config.tandoorPrinterName.trim() &&
      config.tandoorPrinterName !== config.kitchenPrinterName
    );

    // Multi-Kitchen Split for Cancellations
    if (hasTandoorPrinter && !overrideConfig?.skipMultiKitchenSplit && Array.isArray(order.items) && order.items.length > 0) {
      const { normalItems, tandoorItems } = splitKOTItemsByStation(order.items);
      if (normalItems.length > 0 && tandoorItems.length > 0) {
        let normalRes = { success: true };
        if (normalEnabled) {
          normalRes = await this.printKOTCancellation(
            { ...order, items: normalItems },
            { ...config, windowsPrinterName: config.kitchenPrinterName || config.windowsPrinterName, skipMultiKitchenSplit: true }
          );
          await new Promise((r) => setTimeout(r, 600));
        }
        let tandoorRes = { success: true };
        if (tandoorEnabled) {
          tandoorRes = await this.printKOTCancellation(
            { ...order, items: tandoorItems },
            { ...config, windowsPrinterName: config.tandoorPrinterName, skipMultiKitchenSplit: true }
          );
        }
        return {
          success: normalRes.success || tandoorRes.success,
          message: 'Cancellation sent to Normal & Tandoor kitchens',
        };
      } else if (tandoorItems.length > 0 && tandoorEnabled) {
        return this.printKOTCancellation(
          { ...order, items: tandoorItems },
          { ...config, windowsPrinterName: config.tandoorPrinterName, skipMultiKitchenSplit: true }
        );
      } else if (normalItems.length > 0 && normalEnabled) {
        return this.printKOTCancellation(
          { ...order, items: normalItems },
          { ...config, windowsPrinterName: config.kitchenPrinterName || config.windowsPrinterName, skipMultiKitchenSplit: true }
        );
      }
    }

    const result = await this.enqueuePrint(async () => {
      const targetPrinter = overrideConfig?.windowsPrinterName !== undefined
        ? overrideConfig.windowsPrinterName
        : (config.kitchenPrinterName || config.windowsPrinterName || '');

      try {
        const isElectron = typeof window !== 'undefined' && Boolean((window as any).electronAPI?.isElectron);
        if (isElectron) {
          const html = `
            <div style="font-family: monospace; text-align: center; color: red; padding: 4mm;">
              <h2 style="margin: 0; font-size: 18px; border-bottom: 2px solid red; padding-bottom: 4px;">*** CANCELLED ORDER ***</h2>
              <h3 style="margin: 4px 0; color: #000;">DO NOT PREPARE</h3>
              <p style="font-size: 14px; margin: 4px 0;"><strong>TABLE: ${order.tableNumber} | Order: ${order.id}</strong></p>
              <div style="border-top: 1px dashed #000; margin: 6px 0;"></div>
              ${(order.items || []).map((i: any) => `<div style="display: flex; justify-content: space-between; font-weight: bold; margin: 3px 0;"><span>CANCELLED: ${i.name}</span><span>${i.quantity}×</span></div>`).join('')}
              <div style="border-top: 2px solid red; margin: 6px 0;"></div>
              <p style="font-weight: bold; margin: 4px 0;">DISREGARD PREVIOUS KOT</p>
            </div>
          `;
          const success = await UniversalPrinter.printHtml(html, config.paperWidth, targetPrinter);
          return { success };
        }

        const useWindows =
          config.engine === 'windows-spooler' &&
          Boolean(targetPrinter && targetPrinter.trim());

        if (useWindows) {
          const formatter = new TextFormatter(config.paperWidth);
          const lines: string[] = [];
          lines.push(formatter.center('*** CANCELLED ORDER ***'));
          lines.push(formatter.center('!!! DO NOT PREPARE !!!'));
          lines.push(formatter.divider('='));
          lines.push(formatter.leftRight(`Order: ${order.id}`, new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
          lines.push(formatter.center(`TABLE: ${order.tableNumber}`));
          lines.push(formatter.divider('-'));
          for (const item of order.items || []) {
            lines.push(...formatter.formatKOTItemRow(`CANCEL: ${item.name}`, item.quantity, 'VOID / CANCEL'));
          }
          lines.push(formatter.divider('='));
          lines.push(formatter.center('*** DISREGARD PREVIOUS KOT ***'));
          lines.push('\r\n\r\n\r\n');
          return await printSilentViaWindows(lines.join('\r\n'), targetPrinter);
        }

        // Fallback for browser Universal Print
        const html = `
          <div style="font-family: monospace; text-align: center; color: red; padding: 4mm;">
            <h2 style="margin: 0; font-size: 18px; border-bottom: 2px solid red; padding-bottom: 4px;">*** CANCELLED ORDER ***</h2>
            <h3 style="margin: 4px 0; color: #000;">DO NOT PREPARE</h3>
            <p style="font-size: 14px; margin: 4px 0;"><strong>TABLE: ${order.tableNumber} | Order: ${order.id}</strong></p>
            <div style="border-top: 1px dashed #000; margin: 6px 0;"></div>
            ${(order.items || []).map((i: any) => `<div style="display: flex; justify-content: space-between; font-weight: bold; margin: 3px 0;"><span>CANCELLED: ${i.name}</span><span>${i.quantity}×</span></div>`).join('')}
            <div style="border-top: 2px solid red; margin: 6px 0;"></div>
            <p style="font-weight: bold; margin: 4px 0;">DISREGARD PREVIOUS KOT</p>
          </div>
        `;
        const success = await UniversalPrinter.printHtml(html, config.paperWidth, targetPrinter);
        return { success };
      } catch (err: any) {
        console.warn('KOT Cancellation print error:', err?.message || err);
        return { success: false, message: err?.message || 'Cancellation print failed' };
      }
    });
    return result;
  }

  /**
   * Prints Customer Bill / Tax Invoice.
   */
  static async printCustomerBill(
    order: POSOrder,
    restaurantDetails: {
      name: string;
      address?: string;
      phone?: string;
      gstin?: string;
      fssai?: string;
    },
    isDuplicate = false,
    overrideConfig?: Partial<PrinterConfig>
  ): Promise<{ success: boolean; message?: string }> {
    const result = await this.enqueuePrint(async () => {
      const config = { ...getStoredPrinterConfig(overrideConfig), ...overrideConfig };
      const frontDeskEnabled = overrideConfig?.frontDeskPrinterEnabled !== undefined
        ? Boolean(overrideConfig.frontDeskPrinterEnabled)
        : config.frontDeskPrinterEnabled !== false;

      if (!frontDeskEnabled) {
        return { success: false, message: 'Front Desk printer is toggled OFF in settings.' };
      }

      const targetPrinter = overrideConfig?.windowsPrinterName !== undefined
        ? overrideConfig.windowsPrinterName
        : (config.frontDeskPrinterName || config.windowsPrinterName || '');

      try {
        // 1. If running in Electron desktop client (.exe), use native silent printing (zero popups)
        const isElectron = typeof window !== 'undefined' && Boolean((window as any).electronAPI?.isElectron);
        if (isElectron) {
          const html = await ReceiptRenderer.renderCustomerBillHtml(
            order,
            restaurantDetails,
            config,
            isDuplicate
          );
          const success = await UniversalPrinter.printHtml(html, config.paperWidth, targetPrinter);
          return { success };
        }

        // Windows spooler is only used if explicitly selected AND no QR code is needed
        const useWindows =
          config.engine === 'windows-spooler' &&
          !config.upiId &&
          Boolean(targetPrinter && targetPrinter.trim());

        if (useWindows) {
          const formatter = new TextFormatter(config.paperWidth);
          const lines: string[] = [];
          lines.push(formatter.center(isDuplicate ? '*** DUPLICATE TAX INVOICE ***' : 'TAX INVOICE'));
          lines.push(formatter.center(restaurantDetails.name || 'Hotel POS'));
          if (restaurantDetails.address) lines.push(formatter.center(restaurantDetails.address));
          if (restaurantDetails.phone) lines.push(formatter.center(`Tel: ${restaurantDetails.phone}`));
          if (restaurantDetails.gstin || config.gstin) lines.push(formatter.center(`GSTIN: ${restaurantDetails.gstin || config.gstin}`));
          if (restaurantDetails.fssai || config.fssai) lines.push(formatter.center(`FSSAI: ${restaurantDetails.fssai || config.fssai}`));

          const isMergedBill = Boolean(
            order.isMerged ||
            (Array.isArray(order.kotBatches) && order.kotBatches.length > 1) ||
            (order.totalRounds && order.totalRounds > 1) ||
            (Array.isArray(order.items) && order.items.some(item => (item.batchNumber || 1) > 1))
          );
          const maxItemBatch = Array.isArray(order.items) && order.items.length > 0
            ? Math.max(...order.items.map(i => i.batchNumber || 1))
            : 1;
          const totalRounds = order.totalRounds || (
            Array.isArray(order.kotBatches) && order.kotBatches.length > 1
              ? order.kotBatches.length
              : Math.max(maxItemBatch, isMergedBill ? 2 : 1)
          );

          if (isMergedBill) {
            lines.push(formatter.center(`[Merged Bill: ${totalRounds} Rounds]`));
          }

          lines.push(formatter.divider('-'));
          const dateStr = new Date(order.createdAt).toLocaleDateString();
          const timeStr = new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          if (order.invoiceNo) {
            lines.push(formatter.leftRight(`Invoice: #${order.invoiceNo}`, dateStr));
            lines.push(formatter.leftRight(`Order ID: ${order.id}`, timeStr));
          } else {
            lines.push(formatter.leftRight(`Order ID: ${order.id}`, `${dateStr} ${timeStr}`));
          }
          const tableLabel = order.tableNumber.toLowerCase().includes('takeaway') ? (order.tokenNumber ? `Type: Takeaway (#${order.tokenNumber})` : 'Type: Takeaway') : `Table: ${order.tableNumber}`;
          const waiterLabel = order.waiterName ? `Waiter: ${order.waiterName}` : '';
          lines.push(formatter.leftRight(tableLabel, waiterLabel));
          if (order.customerName && order.customerName.toLowerCase() !== 'guest') {
            lines.push(formatter.leftRight(`Customer: ${order.customerName}`, ''));
          }
          const activeItems = (order.items || []).filter(item => !item.isVoided);
          const consolidatedMap = new Map<string, { id?: any; name: string; quantity: number; price: number }>();
          for (const item of activeItems) {
            const key = `${item.id !== undefined ? item.id : ''}_${(item.name || '').toLowerCase().trim()}_${item.price}`;
            const existing = consolidatedMap.get(key);
            if (existing) {
              existing.quantity += (Number(item.quantity) || 1);
            } else {
              consolidatedMap.set(key, {
                id: item.id,
                name: item.name,
                quantity: Number(item.quantity) || 1,
                price: Number(item.price) || 0,
              });
            }
          }
          const consolidatedBillItems = Array.from(consolidatedMap.values());
          const totalBillQuantity = consolidatedBillItems.reduce((acc, i) => acc + i.quantity, 0);

          if (isMergedBill) {
            lines.push(formatter.leftRight(`Rounds: ${totalRounds} (Combined)`, `Items: ${totalBillQuantity}`));
          }
          lines.push(formatter.divider('-'));
          if (config.paperWidth === '58mm' || formatter.width === 32) {
            lines.push(formatter.leftRight('RATE      QTY', 'AMOUNT'));
          } else {
            lines.push('ITEM'.padEnd(25, ' ') + 'RATE'.padStart(8, ' ') + 'QTY'.padStart(5, ' ') + 'AMOUNT'.padStart(10, ' '));
          }
          lines.push(formatter.divider('-'));

          const isTaxExempt = order.taxAmount === 0 && order.taxRatePercent === 0;

          for (const item of consolidatedBillItems) {
            const menuPrice = Number(item.price) || 0;
            const baseRate = isTaxExempt ? menuPrice : Math.round((menuPrice / 1.05) * 100) / 100;
            const baseAmt = Math.round((baseRate * item.quantity) * 100) / 100;
            lines.push(...formatter.formatItemRow(item.name, item.quantity, baseRate, baseAmt));
          }
          lines.push(formatter.divider('-'));

          const computedBaseSubtotal = consolidatedBillItems.reduce((acc, i) => {
            const menuP = Number(i.price) || 0;
            const bRate = isTaxExempt ? menuP : Math.round((menuP / 1.05) * 100) / 100;
            return acc + Math.round((bRate * i.quantity) * 100) / 100;
          }, 0);

          const menuSum = consolidatedBillItems.reduce((acc, i) => acc + ((Number(i.price) || 0) * i.quantity), 0);
          const discount = Number(order.discountAmount || 0);
          const expectedGrandTotal = Math.max(0, Math.round((menuSum - discount) * 100) / 100);
          const finalGrandTotal = (order.totalAmount !== undefined && order.totalAmount !== null && Number(order.totalAmount) > 0)
            ? Number(order.totalAmount)
            : expectedGrandTotal;

          const subtotal = (order.subtotal !== undefined && order.subtotal !== null && Number(order.subtotal) > 0 && Number(order.subtotal) <= finalGrandTotal && !isTaxExempt)
            ? Number(order.subtotal)
            : (isTaxExempt ? expectedGrandTotal : Math.round(computedBaseSubtotal * 100) / 100);

          const taxableAmount = Math.max(0, subtotal - discount);
          const taxAmount = isTaxExempt
            ? 0
            : Math.max(0, Math.round((finalGrandTotal - taxableAmount) * 100) / 100);

          const roundOff = (order.roundOff !== undefined && order.roundOff !== null) ? Number(order.roundOff) : 0;

          lines.push(formatter.leftRight('Subtotal:', `Rs.${subtotal.toFixed(2)}`));
          if (discount > 0) {
            lines.push(formatter.leftRight('Discount:', `-Rs.${discount.toFixed(2)}`));
          }
          if (taxAmount > 0) {
            lines.push(formatter.leftRight('GST (5%):', `+Rs.${taxAmount.toFixed(2)}`));
            lines.push(formatter.leftRight('  CGST (2.5%):', `Rs.${(taxAmount / 2).toFixed(2)}`));
            lines.push(formatter.leftRight('  SGST (2.5%):', `Rs.${(taxAmount / 2).toFixed(2)}`));
          }
          const roundLabel = roundOff < 0 ? 'Less: Round Off:' : roundOff > 0 ? 'Add: Round Off:' : 'Less: Round Off:';
          const roundVal = roundOff === 0 ? 'Rs.0.00' : (roundOff < 0 ? `-Rs.${Math.abs(roundOff).toFixed(2)}` : `+Rs.${roundOff.toFixed(2)}`);
          lines.push(formatter.leftRight(roundLabel, roundVal));
          lines.push(formatter.divider('='));
          lines.push(formatter.leftRight('NET TOTAL:', `Rs.${finalGrandTotal.toFixed(2)}`));
          lines.push(formatter.divider('-'));
                    if (config.upiId) {
            lines.push(formatter.center(`UPI ID: ${config.upiId}`));
          }
          lines.push(formatter.center(config.footerMessage || 'Thank you! Visit us again!'));
          lines.push('\r\n\r\n');
          const winRes = await printSilentViaWindows(lines.join('\r\n'), targetPrinter);
          if (winRes.success) return winRes;
          console.warn('Direct Windows spooler message:', winRes.message, '- falling back to Universal Print');
        }

        if (config.engine === 'bluetooth') {
          const generator = new EscPosGenerator(config);
          const bytes = generator.buildCustomerBill(order, restaurantDetails, isDuplicate);
          await WebBluetoothDriver.print(bytes);
          return { success: true };
        }

        if (config.engine === 'usb') {
          const generator = new EscPosGenerator(config);
          const bytes = generator.buildCustomerBill(order, restaurantDetails, isDuplicate);
          await WebUsbDriver.print(bytes);
          return { success: true };
        }

        // Universal Driverless Print (only for universal engine)
        const html = await ReceiptRenderer.renderCustomerBillHtml(
          order,
          restaurantDetails,
          config,
          isDuplicate
        );
        const success = await UniversalPrinter.printHtml(html, config.paperWidth, targetPrinter);
        return { success };
      } catch (err: any) {
        console.warn('Print error:', err.message || err);
        if (config.engine === 'windows-spooler') {
          return { success: false, message: err.message || 'Windows direct print failed' };
        }
        try {
          const html = await ReceiptRenderer.renderCustomerBillHtml(
            order,
            restaurantDetails,
            config,
            isDuplicate
          );
          const success = await UniversalPrinter.printHtml(html, config.paperWidth, targetPrinter);
          return { success, message: 'Printed via Universal Print' };
        } catch (fallbackErr: any) {
          return { success: false, message: fallbackErr.message || 'Print failed' };
        }
      }
    });
    if (result?.success && order?.id) {
      markBillAsPrinted(order.id, order.totalRounds || 1);
    }
    return result;
  }

  /**
   * Prints Daily Z-Report.
   */
  static async printZReport(
    report: DailySalesReport,
    restaurantName: string,
    overrideConfig?: Partial<PrinterConfig>
  ): Promise<{ success: boolean; message?: string }> {
    const result = await this.enqueuePrint(async () => {
      const config = { ...getStoredPrinterConfig(overrideConfig), ...overrideConfig };
      const targetPrinter = overrideConfig?.windowsPrinterName !== undefined
        ? overrideConfig.windowsPrinterName
        : (config.frontDeskPrinterName || config.windowsPrinterName || '');

      try {
        const isElectron = typeof window !== 'undefined' && Boolean((window as any).electronAPI?.isElectron);
        if (isElectron) {
          const html = ReceiptRenderer.renderZReportHtml(report, restaurantName, config.paperWidth);
          const success = await UniversalPrinter.printHtml(html, config.paperWidth, targetPrinter);
          return { success };
        }

        if (config.engine === 'bluetooth') {
          const generator = new EscPosGenerator(config);
          const bytes = generator.buildZReport(report, restaurantName);
          await WebBluetoothDriver.print(bytes);
          return { success: true };
        }

        if (config.engine === 'usb') {
          const generator = new EscPosGenerator(config);
          const bytes = generator.buildZReport(report, restaurantName);
          await WebUsbDriver.print(bytes);
          return { success: true };
        }

        const html = ReceiptRenderer.renderZReportHtml(report, restaurantName, config.paperWidth);
        const success = await UniversalPrinter.printHtml(html, config.paperWidth, targetPrinter);
        return { success };
      } catch (err: any) {
        console.warn('Direct printer failed, fallback to Universal Print:', err);
        try {
          const html = ReceiptRenderer.renderZReportHtml(report, restaurantName, config.paperWidth);
          const success = await UniversalPrinter.printHtml(html, config.paperWidth, targetPrinter);
          return { success, message: 'Printed via Universal Print (Fallback)' };
        } catch (fallbackErr: any) {
          return { success: false, message: fallbackErr.message || 'Print failed' };
        }
      }
    });
    return result;
  }

  /**
   * Prints both KOT (Kitchen Ticket) and Customer Bill separately in clean serial succession.
   * Ensures physical paper cutter completes and printer buffer clears between tickets.
   */
  static async printKOTAndBill(
    kot: KOTBatch,
    order: POSOrder,
    restaurantDetails: {
      name: string;
      address?: string;
      phone?: string;
      gstin?: string;
      fssai?: string;
    },
    overrideConfig?: Partial<PrinterConfig>
  ): Promise<{ success: boolean; message?: string }> {
    try {
      // 1. Print Kitchen Ticket (KOT) first via FIFO queue
      const kotRes = await this.printKOT(kot, false, overrideConfig);

      // Safe pause between jobs to allow hardware paper cut and spooler flush
      await new Promise(resolve => setTimeout(resolve, 1200));

      // 2. Print Customer Tax Bill second via FIFO queue
      const billRes = await this.printCustomerBill(order, restaurantDetails, false, overrideConfig);

      return {
        success: kotRes.success && billRes.success,
        message: 'KOT and Bill printed separately',
      };
    } catch (err: any) {
      console.error('Error printing both KOT and Bill:', err);
      return { success: false, message: err.message || 'Failed to print KOT and Bill' };
    }
  }

  /**
   * Prints Front Desk tickets based on configured frontDeskPrintMode:
   * - 'kot_and_bill': prints KOT copy followed by Customer Bill to Front Desk printer
   * - 'bill_only': prints Customer Bill only to Front Desk printer
   */
  static async printFrontDeskOrder(
    order: POSOrder,
    kot: KOTBatch,
    restaurantDetails: {
      name: string;
      address?: string;
      phone?: string;
      gstin?: string;
      fssai?: string;
    },
    overrideConfig?: Partial<PrinterConfig>
  ): Promise<{ success: boolean; message?: string }> {
    const config = { ...getStoredPrinterConfig(overrideConfig), ...overrideConfig };
    const frontDeskPrinter = overrideConfig?.windowsPrinterName !== undefined
      ? overrideConfig.windowsPrinterName
      : (config.frontDeskPrinterName || config.windowsPrinterName || '');
    const mode = config.frontDeskPrintMode || 'kot_and_bill';

    const targetConfig: Partial<PrinterConfig> = {
      ...config,
      windowsPrinterName: frontDeskPrinter,
    };

    if (mode === 'kot_and_bill') {
      return this.printKOTAndBill(kot, order, restaurantDetails, targetConfig);
    } else {
      return this.printCustomerBill(order, restaurantDetails, false, targetConfig);
    }
  }

  /**
   * Prints a sample test ticket to verify printer alignment and paper feed.
   */
  static async printTestReceipt(
    restaurantName = 'Hotel POS',
    overrideConfig?: Partial<PrinterConfig>,
    stationTitle = 'TEST'
  ): Promise<{ success: boolean; message?: string }> {
    const isTandoor = stationTitle.toUpperCase().includes('TANDOOR');
    const isNormal = stationTitle.toUpperCase().includes('NORMAL') || stationTitle.toUpperCase().includes('KITCHEN');
    const stationTag = isTandoor ? 'Tandoor' : isNormal ? 'Normal' : 'All';

    const sampleKot: KOTBatch = {
      id: 'TEST-' + Date.now(),
      batchNumber: 1,
      timestamp: Date.now(),
      orderId: 'TEST-001',
      tableNumber: stationTitle,
      type: 'NEW',
      kitchenStation: stationTag as any,
      items: [
        { name: `${stationTitle} Printer OK`, quantity: 1, notes: `${restaurantName} Alignment Test` },
        { name: 'Paper Cutter Test', quantity: 1, notes: 'Auto-cut check' },
      ],
    };

    return this.printKOT(sampleKot, false, {
      ...overrideConfig,
      skipMultiKitchenSplit: true,
    });
  }

  /**
   * Dynamically retrieves all available printers attached to this device at that time.
   * Leverages real-time desktop app (Electron) IPC, system API, or common presets.
   */
  static async getDevicePrinters(): Promise<string[]> {
    const list = new Set<string>();

    // 1. Electron Desktop App environment (directly queries Windows OS API in real time)
    if (typeof window !== 'undefined' && (window as any).electronAPI?.getPrinters) {
      try {
        const electronPrinters = await (window as any).electronAPI.getPrinters();
        if (Array.isArray(electronPrinters) && electronPrinters.length > 0) {
          electronPrinters.forEach((p: any) => {
            const name = typeof p === 'string' ? p : p?.name || p?.displayName;
            if (name && typeof name === 'string' && name.trim()) {
              list.add(name.trim());
            }
          });
        }
      } catch (err) {
        console.warn('Failed querying Electron printers:', err);
      }
    }

    // 2. Server-side / local machine detected printers
    if (list.size === 0) {
      try {
        const { getInstalledWindowsPrinters } = await import('@/app/actions');
        const sPrinters = await getInstalledWindowsPrinters();
        if (Array.isArray(sPrinters) && sPrinters.length > 0) {
          sPrinters.forEach(p => {
            if (p && p.trim()) list.add(p.trim());
          });
        }
      } catch {
        // Safe fallback in offline / remote cloud mode
      }
    }

    // 3. Fallback commonly installed thermal printer drivers
    const presets = [
      'POS-80',
      'POS-58',
      'Thermal Receipt Printer',
      'EPSON TM-T82 Receipt',
      'TVS RP 3160 STAR',
      'Everycom 80mm Series',
      'Xprinter XP-80C',
      'Microsoft Print to PDF',
    ];

    if (list.size === 0) {
      return presets;
    }

    return Array.from(list);
  }
}

