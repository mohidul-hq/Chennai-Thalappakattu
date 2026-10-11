import { POSOrder, KOTBatch, DailySalesReport, PrinterConfig } from './types';
import { getStoredPrinterConfig, saveStoredPrinterConfig } from './printerStorage';
import { UniversalPrinter } from './UniversalPrint';
import { EscPosGenerator } from './EscPosGenerator';
import { TextFormatter } from './TextFormatter';
import { ReceiptRenderer } from './ReceiptRenderer';
import { WebBluetoothDriver } from './WebBluetoothDriver';
import { WebUsbDriver } from './WebUsbDriver';
import { printSilentViaWindows } from '@/app/actions';

export class PrinterService {
  /**
   * Prints Kitchen Order Ticket (KOT).
   */
  static async printKOT(
    kot: KOTBatch,
    isDuplicate = false,
    overrideConfig?: Partial<PrinterConfig>
  ): Promise<{ success: boolean; message?: string }> {
    const config = { ...getStoredPrinterConfig(), ...overrideConfig };

    try {
      const useWindows =
        config.engine === 'windows-spooler' ||
        (config.windowsPrinterName && config.windowsPrinterName.trim() !== '' && config.engine !== 'bluetooth' && config.engine !== 'usb');

      if (useWindows) {
        const formatter = new TextFormatter(config.paperWidth);
        const lines: string[] = [];
        if (isDuplicate) lines.push(formatter.center('*** DUPLICATE KOT ***'));
        lines.push(formatter.center(`KITCHEN TICKET #${kot.batchNumber}`));
        lines.push(formatter.divider('='));
        lines.push(formatter.leftRight(`Order: #${kot.orderId.slice(-6)}`, new Date(kot.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
        lines.push(formatter.center(`TABLE: ${kot.tableNumber}`));
        lines.push(formatter.divider('-'));
        for (const item of kot.items) {
          lines.push(...formatter.formatKOTItemRow(item.name, item.quantity, item.notes));
        }
        lines.push(formatter.divider('='));
        lines.push(formatter.center(`Total Items: ${kot.items.reduce((acc, i) => acc + i.quantity, 0)}`));
        lines.push('\r\n\r\n\r\n');
        const winRes = await printSilentViaWindows(lines.join('\r\n'), config.windowsPrinterName);
        if (winRes.success) return winRes;
        console.warn('Direct Windows spooler failed, auto-falling back to Universal Print:', winRes.message);
      }

      if (config.engine === 'bluetooth') {
        const generator = new EscPosGenerator(config);
        const bytes = generator.buildKOT(kot, isDuplicate);
        await WebBluetoothDriver.print(bytes);
        return { success: true };
      }

      if (config.engine === 'usb') {
        const generator = new EscPosGenerator(config);
        const bytes = generator.buildKOT(kot, isDuplicate);
        await WebUsbDriver.print(bytes);
        return { success: true };
      }

      // Default: Universal Driverless Print (Hidden iframe)
      const html = ReceiptRenderer.renderKOTHtml(kot, isDuplicate, config.paperWidth);
      await UniversalPrinter.printHtml(html, config.paperWidth);
      return { success: true };
    } catch (err: any) {
      console.warn('Direct printer failed, auto-reverting to Universal Print:', err.message || err);
      // Ensure configuration reverts to universal to avoid repeat errors
      saveStoredPrinterConfig({ engine: 'universal' });
      try {
        const html = ReceiptRenderer.renderKOTHtml(kot, isDuplicate, config.paperWidth);
        await UniversalPrinter.printHtml(html, config.paperWidth);
        return { success: true, message: 'Printed via System Print' };
      } catch (fallbackErr: any) {
        return { success: false, message: fallbackErr.message || 'Print failed' };
      }
    }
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
    const config = { ...getStoredPrinterConfig(), ...overrideConfig };

    try {
      const useWindows =
        config.engine === 'windows-spooler' ||
        (config.windowsPrinterName && config.windowsPrinterName.trim() !== '' && config.engine !== 'bluetooth' && config.engine !== 'usb');

      if (useWindows) {
        const formatter = new TextFormatter(config.paperWidth);
        const lines: string[] = [];
        if (isDuplicate) lines.push(formatter.center('*** DUPLICATE RECEIPT ***'));
        lines.push(formatter.center(restaurantDetails.name || 'SHIFA HOTEL'));
        if (restaurantDetails.address) lines.push(formatter.center(restaurantDetails.address));
        if (restaurantDetails.phone) lines.push(formatter.center(`Tel: ${restaurantDetails.phone}`));
        if (restaurantDetails.gstin || config.gstin) lines.push(formatter.center(`GSTIN: ${restaurantDetails.gstin || config.gstin}`));
        lines.push(formatter.divider('='));
        lines.push(formatter.leftRight(`Inv: #${order.invoiceNo || order.id.slice(-6)}`, new Date(order.createdAt).toLocaleDateString()));
        lines.push(formatter.leftRight(`Table: ${order.tableNumber}`, new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
        lines.push(formatter.divider('-'));
        lines.push(formatter.leftRight('ITEM                QTY', 'AMOUNT'));
        lines.push(formatter.divider('-'));
        for (const item of order.items) {
          lines.push(...formatter.formatItemRow(item.name, item.quantity, item.price, item.price * item.quantity));
        }
        lines.push(formatter.divider('-'));
        lines.push(formatter.leftRight('Subtotal:', `Rs.${order.subtotal.toFixed(2)}`));
        if (order.discountAmount && order.discountAmount > 0) {
          lines.push(formatter.leftRight('Discount:', `-Rs.${order.discountAmount.toFixed(2)}`));
        }
        if (order.taxAmount && order.taxAmount > 0) {
          lines.push(formatter.leftRight('GST / Tax:', `+Rs.${order.taxAmount.toFixed(2)}`));
        }
        lines.push(formatter.divider('='));
        lines.push(formatter.leftRight('GRAND TOTAL:', `Rs.${order.totalAmount.toFixed(2)}`));
        lines.push(formatter.divider('-'));
        lines.push(formatter.center(`Payment: ${order.paymentMode.toUpperCase()}`));
        lines.push(formatter.center(config.footerMessage || 'Thank you! Visit us again!'));
        lines.push('\r\n\r\n\r\n');
        const winRes = await printSilentViaWindows(lines.join('\r\n'), config.windowsPrinterName);
        if (winRes.success) return winRes;
        console.warn('Direct Windows spooler failed, auto-falling back to Universal Print:', winRes.message);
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

      // Default: Universal Driverless Print
      const html = await ReceiptRenderer.renderCustomerBillHtml(
        order,
        restaurantDetails,
        config,
        isDuplicate
      );
      await UniversalPrinter.printHtml(html, config.paperWidth);
      return { success: true };
    } catch (err: any) {
      console.warn('Direct printer failed, auto-reverting to Universal Print:', err.message || err);
      // Ensure configuration reverts to universal to avoid repeat errors
      saveStoredPrinterConfig({ engine: 'universal' });
      try {
        const html = await ReceiptRenderer.renderCustomerBillHtml(
          order,
          restaurantDetails,
          config,
          isDuplicate
        );
        await UniversalPrinter.printHtml(html, config.paperWidth);
        return { success: true, message: 'Printed via System Print' };
      } catch (fallbackErr: any) {
        return { success: false, message: fallbackErr.message || 'Print failed' };
      }
    }
  }

  /**
   * Prints Daily Z-Report.
   */
  static async printZReport(
    report: DailySalesReport,
    restaurantName: string,
    overrideConfig?: Partial<PrinterConfig>
  ): Promise<{ success: boolean; message?: string }> {
    const config = { ...getStoredPrinterConfig(), ...overrideConfig };

    try {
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
      await UniversalPrinter.printHtml(html, config.paperWidth);
      return { success: true };
    } catch (err: any) {
      console.warn('Direct printer failed, fallback to Universal Print:', err);
      try {
        const html = ReceiptRenderer.renderZReportHtml(report, restaurantName, config.paperWidth);
        await UniversalPrinter.printHtml(html, config.paperWidth);
        return { success: true, message: 'Printed via System Print (Fallback)' };
      } catch (fallbackErr: any) {
        return { success: false, message: fallbackErr.message || 'Print failed' };
      }
    }
  }

  /**
   * Prints both KOT (Kitchen Ticket) and Customer Bill separately in one operation.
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
    const config = { ...getStoredPrinterConfig(), ...overrideConfig };

    try {
      // 1. Print Kitchen Ticket (KOT) first
      const kotRes = await this.printKOT(kot, false, config);

      // Brief delay between jobs to allow hardware paper cut / spooler serialization
      const delayMs = config.engine === 'windows-spooler' ? 350 : 700;
      await new Promise(resolve => setTimeout(resolve, delayMs));

      // 2. Print Customer Tax Bill second
      const billRes = await this.printCustomerBill(order, restaurantDetails, false, config);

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
   * Prints a sample test ticket to verify printer alignment and paper feed.
   */
  static async printTestReceipt(
    restaurantName = 'SHIFA HOTEL',
    overrideConfig?: Partial<PrinterConfig>
  ): Promise<{ success: boolean; message?: string }> {
    const sampleKot: KOTBatch = {
      id: 'TEST-' + Date.now(),
      batchNumber: 1,
      timestamp: Date.now(),
      orderId: 'TEST-001',
      tableNumber: 'TEST',
      type: 'NEW',
      items: [
        { name: 'Thermal Printer Test Item 1', quantity: 2, notes: 'Crispy & Hot' },
        { name: 'Paper Alignment Test 2', quantity: 1, notes: 'OK' },
      ],
    };

    return this.printKOT(sampleKot, false, overrideConfig);
  }
}
