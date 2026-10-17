import { POSOrder, KOTBatch, PrinterConfig, DailySalesReport } from './types';
import { TextFormatter } from './TextFormatter';

export class EscPosGenerator {
  private buffer: number[] = [];
  private formatter: TextFormatter;
  private config: PrinterConfig;

  constructor(config: PrinterConfig) {
    this.config = config;
    this.formatter = new TextFormatter(config.paperWidth);
  }

  // --- ESC/POS Primitives ---

  init(): this {
    this.buffer.push(0x1b, 0x40); // ESC @
    return this;
  }

  align(alignment: 'left' | 'center' | 'right'): this {
    const val = alignment === 'center' ? 1 : alignment === 'right' ? 2 : 0;
    this.buffer.push(0x1b, 0x61, val); // ESC a n
    return this;
  }

  bold(enable: boolean): this {
    this.buffer.push(0x1b, 0x45, enable ? 1 : 0); // ESC E n
    return this;
  }

  doubleSize(enable: boolean): this {
    // GS ! 0x11 = Double width & height, 0x00 = Normal
    this.buffer.push(0x1d, 0x21, enable ? 0x11 : 0x00);
    return this;
  }

  doubleHeight(enable: boolean): this {
    this.buffer.push(0x1d, 0x21, enable ? 0x01 : 0x00);
    return this;
  }

  feed(lines = 1): this {
    this.buffer.push(0x1b, 0x64, lines); // ESC d n
    return this;
  }

  cut(full = false): this {
    // GS V 66 0 (partial cut) or GS V 65 0 (full cut)
    this.buffer.push(0x1d, 0x56, full ? 0x41 : 0x42, 0x00);
    return this;
  }

  openCashDrawer(): this {
    // ESC p 0 25 250 (pulse pin 2 for 50ms)
    this.buffer.push(0x1b, 0x70, 0x00, 0x19, 0xfa);
    return this;
  }

  text(str: string): this {
    const sanitized = this.formatter.sanitize(str);
    for (let i = 0; i < sanitized.length; i++) {
      this.buffer.push(sanitized.charCodeAt(i));
    }
    return this;
  }

  line(str = ''): this {
    this.text(str);
    this.buffer.push(0x0a); // LF
    return this;
  }

  getBytes(): Uint8Array {
    return new Uint8Array(this.buffer);
  }

  // --- High-Level Ticket Builders ---

  buildKOT(kot: KOTBatch, isDuplicate = false): Uint8Array {
    this.buffer = [];
    this.init();

    // Header
    this.align('center');
    if (isDuplicate) {
      this.bold(true).line('*** DUPLICATE KOT ***').bold(false);
    }
    const isAddon = kot.type === 'RUNNING' || kot.batchNumber > 1 || Boolean(kot.isAddon);
    this.bold(true).doubleHeight(true);
    if (isAddon) {
      this.line(`*** ADD-ON KOT #${kot.batchNumber} ***`);
    } else if (kot.type === 'CANCEL') {
      this.line('*** CANCELLED KOT ***');
    } else {
      this.line('KITCHEN TICKET #' + kot.batchNumber);
    }
    this.doubleHeight(false).bold(false);
    if (isAddon) {
      this.bold(true).line(`* MERGED INTO ORDER #${kot.orderId.slice(-6)} *`).bold(false);
      this.line(`* NEW ITEMS ONLY - TABLE ${kot.tableNumber} *`);
    }
    this.line(this.formatter.divider('='));

    // Order Info
    this.align('left');
    this.line(this.formatter.leftRight(`Order: #${kot.orderId.slice(-6)}${isAddon ? ` (R#${kot.batchNumber})` : ''}`, new Date(kot.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
    
    // Large Table Number
    this.align('center');
    this.doubleSize(true).bold(true);
    this.line(`TABLE: ${kot.tableNumber}`);
    this.doubleSize(false).bold(false);
    this.line(this.formatter.divider('-'));

    // Items
    this.align('left');
    this.bold(true);
    this.line(this.formatter.leftRight(isAddon ? ' QTY  ADD-ON ITEM' : ' QTY  ITEM', 'NOTES'));
    this.bold(false);
    this.line(this.formatter.divider('-'));

    for (const item of kot.items) {
      this.bold(true);
      const rows = this.formatter.formatKOTItemRow(item.name, item.quantity, item.notes);
      for (const r of rows) {
        this.line(r);
      }
      this.bold(false);
    }

    this.line(this.formatter.divider('='));
    this.align('center');
    this.line(isAddon ? `Add-on Items: ${kot.items.reduce((acc, i) => acc + i.quantity, 0)}` : `Total Items: ${kot.items.reduce((acc, i) => acc + i.quantity, 0)}`);
    this.feed(3);

    if (this.config.autoCut) {
      this.cut();
    }

    return this.getBytes();
  }

  buildCustomerBill(
    order: POSOrder,
    restaurantDetails: { name: string; address?: string; phone?: string; gstin?: string; fssai?: string },
    isDuplicate = false
  ): Uint8Array {
    this.buffer = [];
    this.init();

    // Drawer kick if Cash
    if (this.config.openCashDrawer && order.paymentMode === 'Cash') {
      this.openCashDrawer();
    }

    // Header
    this.align('center');
    if (isDuplicate) {
      this.bold(true).line('*** DUPLICATE RECEIPT ***').bold(false);
    }
    this.bold(true).doubleHeight(true);
    this.line(restaurantDetails.name || 'Hotel POS');
    this.doubleHeight(false).bold(false);

    if (restaurantDetails.address) {
      const addressLines = this.formatter.wrapText(restaurantDetails.address, this.formatter.width);
      for (const a of addressLines) this.line(a);
    }
    if (restaurantDetails.phone) {
      this.line(`Tel: ${restaurantDetails.phone}`);
    }
    if (restaurantDetails.gstin || this.config.gstin) {
      this.line(`GSTIN: ${restaurantDetails.gstin || this.config.gstin}`);
    }
    if (restaurantDetails.fssai || this.config.fssai) {
      this.line(`FSSAI: ${restaurantDetails.fssai || this.config.fssai}`);
    }

    const activeBillItems = (order.items || []).filter(item => !item.isVoided);
    const isMergedBill = Boolean(
      order.isMerged ||
      (Array.isArray(order.kotBatches) && order.kotBatches.length > 1) ||
      (order.totalRounds && order.totalRounds > 1) ||
      (Array.isArray(activeBillItems) && activeBillItems.some(item => (item.batchNumber || 1) > 1))
    );
    const maxItemBatch = Array.isArray(activeBillItems) && activeBillItems.length > 0
      ? Math.max(...activeBillItems.map(i => i.batchNumber || 1))
      : 1;
    const totalRounds = order.totalRounds || (
      Array.isArray(order.kotBatches) && order.kotBatches.length > 1
        ? order.kotBatches.length
        : Math.max(maxItemBatch, isMergedBill ? 2 : 1)
    );

    if (isMergedBill) {
      this.bold(true).line(`*** MERGED BILL (${totalRounds} ROUNDS) ***`).bold(false);
      this.line('(Consolidated same-device orders)');
    }

    this.line(this.formatter.divider('='));

    // Bill Info
    this.align('left');
    const invoiceLabel = order.invoiceNo ? `Inv: #${order.invoiceNo}` : `Ord: #${order.id.slice(-6)}`;
    const dateLabel = new Date(order.createdAt).toLocaleDateString();
    this.line(this.formatter.leftRight(invoiceLabel, dateLabel));
    
    const timeLabel = new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const tableLabel = order.tableNumber.toLowerCase().includes('takeaway') 
      ? 'Type: Takeaway' 
      : `Table: ${order.tableNumber}`;
    this.line(this.formatter.leftRight(tableLabel, timeLabel));

    if (isMergedBill) {
      this.line(this.formatter.leftRight(`Rounds: ${totalRounds} (Add-ons Included)`, `Items: ${activeBillItems.reduce((acc, i) => acc + i.quantity, 0)}`));
    }

    this.line(this.formatter.divider('-'));

    // Table Header
    this.bold(true);
    if (this.formatter.width === 32) {
      this.line(this.formatter.leftRight('ITEM                QTY', 'AMOUNT'));
    } else {
      this.line(this.formatter.leftRight('ITEM                    QTY  RATE', 'AMOUNT'));
    }
    this.bold(false);
    this.line(this.formatter.divider('-'));

    // Item rows grouped by round if merged
    if (isMergedBill) {
      const batchMap = new Map<number, typeof activeBillItems>();
      for (const item of activeBillItems) {
        const bNum = item.batchNumber || 1;
        if (!batchMap.has(bNum)) batchMap.set(bNum, []);
        batchMap.get(bNum)!.push(item);
      }
      const sortedBatches = Array.from(batchMap.keys()).sort((a, b) => a - b);

      for (const bNum of sortedBatches) {
        this.bold(true);
        this.line(bNum === 1 ? '-- Round 1 (Initial) --' : `-- Add-on Round ${bNum} --`);
        this.bold(false);
        const bItems = batchMap.get(bNum)!;
        for (const item of bItems) {
          const rows = this.formatter.formatItemRow(
            item.name,
            item.quantity,
            item.price,
            item.price * item.quantity
          );
          for (const r of rows) this.line(r);
        }
      }
    } else {
      for (const item of activeBillItems) {
        const rows = this.formatter.formatItemRow(
          item.name,
          item.quantity,
          item.price,
          item.price * item.quantity
        );
        for (const r of rows) this.line(r);
      }
    }

    this.line(this.formatter.divider('-'));

    // Totals
    // Totals
    const subtotal = Number(order.subtotal || 0);
    const discount = Number(order.discountAmount || 0);
    const taxAmount = Number(order.taxAmount || 0);
    const exactTotal = Math.round((subtotal - discount + taxAmount) * 100) / 100;
    const floatingPaise = Math.round((exactTotal - Math.floor(exactTotal)) * 100) / 100;
    const defaultRoundOff = floatingPaise > 0 ? -floatingPaise : 0;
    const defaultGrandTotal = Math.floor(exactTotal);
    const finalGrandTotal = order.totalAmount !== undefined && order.totalAmount !== null ? Number(order.totalAmount) : defaultGrandTotal;
    const roundOff = order.roundOff !== undefined && order.roundOff !== null ? Number(order.roundOff) : defaultRoundOff;

    this.align('left');
    this.line(this.formatter.leftRight('Subtotal:', `Rs.${subtotal.toFixed(2)}`));

    if (discount > 0) {
      this.line(this.formatter.leftRight('Discount:', `-Rs.${discount.toFixed(2)}`));
    }

    if (taxAmount > 0) {
      this.line(this.formatter.leftRight('GST (5%):', `+Rs.${taxAmount.toFixed(2)}`));
      this.line(this.formatter.leftRight('  CGST (2.5%):', `Rs.${(taxAmount / 2).toFixed(2)}`));
      this.line(this.formatter.leftRight('  SGST (2.5%):', `Rs.${(taxAmount / 2).toFixed(2)}`));
    }

    if (roundOff !== 0) {
      const roundLabel = roundOff < 0 ? 'Less: Round Off:' : 'Add: Round Off:';
      const roundVal = roundOff < 0 ? `-Rs.${Math.abs(roundOff).toFixed(2)}` : `+Rs.${roundOff.toFixed(2)}`;
      this.line(this.formatter.leftRight(roundLabel, roundVal));
    } else {
      this.line(this.formatter.leftRight('Round Off:', 'Rs.0.00'));
    }

    this.line(this.formatter.divider('='));

    // Grand Total (Big)
    this.bold(true).doubleHeight(true);
    this.line(this.formatter.leftRight('GRAND TOTAL:', `Rs.${finalGrandTotal.toFixed(2)}`));
    this.doubleHeight(false).bold(false);

    this.line(this.formatter.divider('-'));

    // Payment Info
    this.align('center');
    this.bold(true);
    if (order.paymentMode === 'Split' && order.splitPayment) {
      this.line(`Payment: SPLIT (Cash: Rs.${order.splitPayment.cashAmount} + UPI: Rs.${order.splitPayment.upiAmount})`);
      this.line(`Status: ${order.status === 'Completed' ? 'PAID' : 'DUE'}`);
    } else {
      const payModeStr = String(order.paymentMode || 'Pending').toUpperCase();
      this.line(`Payment: ${payModeStr} (${order.status === 'Completed' ? 'PAID' : 'DUE'})`);
    }
    this.bold(false);

    // 5-Star Rating Section
    this.line(this.formatter.divider('-'));
    this.align('center');
    this.line('* * * * *');
    this.bold(true);
    this.line('PLEASE RATE US 5 STARS!');
    this.bold(false);
    this.line('We love serving you!');
    this.line(this.formatter.divider('-'));

    // Footer custom messages
    if (this.config.footerMessage) {
      const footerLines = this.formatter.wrapText(this.config.footerMessage, this.formatter.width);
      for (const f of footerLines) this.line(f);
    } else {
      this.line('Thank you! Visit us again!');
    }

    this.feed(3);
    if (this.config.autoCut) {
      this.cut();
    }

    return this.getBytes();
  }

  buildZReport(report: DailySalesReport, restaurantName: string): Uint8Array {
    this.buffer = [];
    this.init();

    this.align('center');
    this.bold(true).doubleHeight(true);
    this.line('DAILY SALES REPORT');
    this.doubleHeight(false).bold(false);
    this.line(restaurantName || 'Hotel POS');
    this.line(`Date: ${report.date}`);
    this.line(this.formatter.divider('='));

    this.align('left');
    this.line(this.formatter.leftRight('Total Bills Settled:', `${report.totalOrders}`));
    this.line(this.formatter.leftRight('Dine-In Orders:', `${report.dineInOrders}`));
    this.line(this.formatter.leftRight('Takeaway Orders:', `${report.takeawayOrders}`));
    this.line(this.formatter.divider('-'));

    this.bold(true);
    this.line('PAYMENT BREAKDOWN:');
    this.bold(false);
    this.line(this.formatter.leftRight('Cash:', `Rs.${report.cashRevenue.toFixed(2)}`));
    this.line(this.formatter.leftRight('UPI / Online:', `Rs.${report.upiRevenue.toFixed(2)}`));
    this.line(this.formatter.leftRight('Card:', `Rs.${report.cardRevenue.toFixed(2)}`));
    this.line(this.formatter.divider('-'));

    this.line(this.formatter.leftRight('Discounts Given:', `Rs.${report.totalDiscount.toFixed(2)}`));
    this.line(this.formatter.leftRight('Taxes Collected:', `Rs.${report.totalTax.toFixed(2)}`));
    this.line(this.formatter.divider('='));

    this.bold(true).doubleHeight(true);
    this.line(this.formatter.leftRight('NET REVENUE:', `Rs.${report.totalRevenue.toFixed(2)}`));
    this.doubleHeight(false).bold(false);

    this.line(this.formatter.divider('='));
    this.feed(3);
    if (this.config.autoCut) this.cut();

    return this.getBytes();
  }
}
