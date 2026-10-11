import { POSOrder, KOTBatch, DailySalesReport, PrinterConfig } from './types';
import { getStoredPrinterConfig, saveStoredPrinterConfig } from './printerStorage';
import { UniversalPrinter } from './UniversalPrint';
import { EscPosGenerator } from './EscPosGenerator';
import { ReceiptRenderer } from './ReceiptRenderer';
import { WebBluetoothDriver } from './WebBluetoothDriver';
import { WebUsbDriver } from './WebUsbDriver';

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
