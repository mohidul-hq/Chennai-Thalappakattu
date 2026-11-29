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

  qrCode(data: string, size = 6): this {
    if (!data) return this;
    // Model 2: GS ( k 04 00 31 41 32 00
    this.buffer.push(0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
    // Module size: GS ( k 03 00 31 43 size
    this.buffer.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, Math.min(16, Math.max(1, size)));
    // Error correction Level M: GS ( k 03 00 31 45 31
    this.buffer.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31);
    // Store data: GS ( k pL pH 31 50 30 d1...dk
    const strLen = data.length + 3;
    const pL = strLen % 256;
    const pH = Math.floor(strLen / 256);
    this.buffer.push(0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30);
    for (let i = 0; i < data.length; i++) {
      this.buffer.push(data.charCodeAt(i));
    }
    // Print QR: GS ( k 03 00 31 51 30
    this.buffer.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30);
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
    if (kot.isCatchUp || (kot.elapsedMinutes && kot.elapsedMinutes >= 3)) {
      const mins = kot.elapsedMinutes || Math.max(1, Math.round((Date.now() - kot.timestamp) / 60000));
      this.bold(true).doubleHeight(true);
      this.line('*** OFFLINE CATCH-UP TICKET ***');
      this.doubleHeight(false);
      this.line('*** ORDER PLACED ' + mins + 'M AGO ***');
      this.line('*** VERIFY BEFORE COOKING ***');
      this.line(this.formatter.divider('='));
      this.bold(false);
    }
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
      this.bold(true).line(`* MERGED INTO ORDER: ${kot.orderId} *`).bold(false);
      this.line(`* NEW ITEMS ONLY - TABLE ${kot.tableNumber} *`);
    }
    this.line(this.formatter.divider('='));

    // Order Info
    this.align('left');
    this.line(this.formatter.leftRight(`Order ID: ${kot.orderId}${isAddon ? ` (R#${kot.batchNumber})` : ''}`, new Date(kot.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
    if (kot.waiterName || kot.customerName) {
      if (kot.waiterName && kot.customerName) {
        this.line(this.formatter.leftRight(`Waiter: ${kot.waiterName}`, `Guest: ${kot.customerName}`));
      } else if (kot.waiterName) {
        this.line(`Waiter: ${kot.waiterName}`);
      } else {
        this.line(`Guest: ${kot.customerName}`);
      }
    }

    // Moderately Sized Table Number (Double-height, readable without wasting paper)
    this.align('center');
    this.doubleHeight(true).bold(true);
    if (kot.tokenNumber) {
      const cleanTk = String(kot.tokenNumber).startsWith('#') ? kot.tokenNumber : `#${kot.tokenNumber}`;
      this.line(`TOKEN: ${cleanTk}`);
      if (kot.tableNumber && kot.tableNumber.toLowerCase().includes('table')) {
        this.doubleHeight(false).bold(true);
        this.line(`*** ${kot.tableNumber.toUpperCase()} ***`);
        this.doubleHeight(true).bold(true);
      }
    } else {
      this.line(`TABLE: ${kot.tableNumber}`);
    }
    this.doubleHeight(false).bold(false);
    if (kot.customerName && !kot.tokenNumber) {
      this.bold(true);
      this.line(`GUEST: ${kot.customerName.toUpperCase()}`);
      this.bold(false);
    }
    this.line(this.formatter.divider('-'));

    // Items
    this.align('left');
    this.bold(true);
    this.line(this.formatter.leftRight(isAddon ? ' QTY  ADD-ON ITEM' : ' QTY  ITEM', 'NOTES'));
    this.bold(false);
    this.line(this.formatter.divider('-'));

    for (const item of kot.items) {
      this.bold(true);
      const cleanNotes = item.notes && !item.notes.includes('Grand Opening') && !item.notes.includes('Buy 2 Get 1') && !item.notes.includes('FREE PROMO')
        ? item.notes
        : undefined;
      const isCombo = Boolean(item.isCombo || (item.comboItems && item.comboItems.length > 0));
      const displayName = isCombo ? `[COMBO] ${item.name}` : item.name;
      const rows = this.formatter.formatKOTItemRow(displayName, item.quantity, cleanNotes);
      for (const r of rows) {
        this.line(r);
      }
      if (item.comboItems && item.comboItems.length > 0) {
        for (const ci of item.comboItems) {
          const subQty = (Number(ci.quantity) || 1) * item.quantity;
          const subText = `   + ${subQty}x ${ci.name}${ci.portion ? ` (${ci.portion})` : ''}`;
          const subLines = this.formatter.wrapText(this.formatter.sanitize(subText), this.formatter.width);
          for (const sl of subLines) this.line(sl);
        }
      }
      this.bold(false);
    }

    this.line(this.formatter.divider('='));
    this.align('center');
    this.line(isAddon ? `Add-on Items: ${kot.items.reduce((acc, i) => acc + i.quantity, 0)}` : `Total Items: ${kot.items.reduce((acc, i) => acc + i.quantity, 0)}`);
    this.feed(2);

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
    this.bold(true).doubleHeight(true);
    this.line(restaurantDetails.name || 'Hotel POS');
    this.doubleHeight(false).bold(false);
    this.line('"Delighting Our Guest With The True Taste Of Biryani"');
    this.line(this.formatter.divider('-'));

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
    this.line(this.formatter.divider('-'));
    this.bold(true).line(isDuplicate ? '*** DUPLICATE TAX INVOICE ***' : 'TAX INVOICE').bold(false);

    const activeBillItems = [...(order.items || [])].filter(item => !item.isVoided);

    // Ensure promotional free items from confirmed promotion snapshot are always present on the bill
    if (order.promotion && Number(order.promotion.freeQuantity) > 0) {
      const hasPromoItem = activeBillItems.some(
        it => it.isPromoFree || String(it.name || '').includes('(FREE PROMO)')
      );
      if (!hasPromoItem) {
        if (Array.isArray(order.promotion.items) && order.promotion.items.length > 0) {
          for (const itemSnap of order.promotion.items) {
            if (itemSnap.freeQuantity > 0) {
              activeBillItems.push({
                id: itemSnap.eligibleItemId,
                name: `${itemSnap.eligibleItemName} (FREE PROMO)`,
                price: 0,
                quantity: Number(itemSnap.freeQuantity),
                isPromoFree: true,
                notes: 'Grand Opening Offer: Buy 2 Get 1 Free',
              } as any);
            }
          }
        } else {
          activeBillItems.push({
            id: order.promotion.eligibleItemId || 10,
            name: `${order.promotion.eligibleItemName || 'Chicken Dum Biryani'} (FREE PROMO)`,
            price: 0,
            quantity: Number(order.promotion.freeQuantity),
            isPromoFree: true,
            notes: 'Grand Opening Offer: Buy 2 Get 1 Free',
          } as any);
        }
      }
    }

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
      this.line(`[Merged Bill: ${totalRounds} Rounds]`);
    }

    this.line(this.formatter.divider('-'));

    // Bill Info
    this.align('left');
    const dateLabel = new Date(order.createdAt).toLocaleDateString();
    const timeLabel = new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    if (order.invoiceNo) {
      this.line(this.formatter.leftRight(`Invoice: #${order.invoiceNo}`, dateLabel));
      this.line(this.formatter.leftRight(`Order ID: ${order.id}`, timeLabel));
    } else {
      this.line(this.formatter.leftRight(`Order ID: ${order.id}`, `${dateLabel} ${timeLabel}`));
    }

    const tableLabel = order.tableNumber.toLowerCase().includes('takeaway')
      ? (order.tokenNumber ? `Type: Takeaway (#${order.tokenNumber})` : 'Type: Takeaway')
      : `Table: ${order.tableNumber}`;
    const waiterLabel = order.waiterName ? `Waiter: ${order.waiterName}` : '';
    this.line(this.formatter.leftRight(tableLabel, waiterLabel));
    if (order.customerName && order.customerName.toLowerCase() !== 'guest') {
      this.line(`Cust: ${order.customerName}`);
    }

    const consolidatedMap = new Map<string, {
      id?: any;
      name: string;
      quantity: number;
      price: number;
      isPromoFree?: boolean;
      isCombo?: boolean;
      originalPrice?: number;
      savingsAmount?: number;
      comboItems?: Array<{ name: string; quantity: number; portion?: string; dietary?: string }>;
    }>();
    for (const item of activeBillItems) {
      const key = `${item.id !== undefined ? item.id : ''}_${(item.name || '').toLowerCase().trim()}_${item.price}`;
      const existing = consolidatedMap.get(key);
      if (existing) {
        existing.quantity += (Number(item.quantity) || 1);
        if (item.isPromoFree) existing.isPromoFree = true;
        if (item.isCombo) existing.isCombo = true;
      } else {
        consolidatedMap.set(key, {
          id: item.id,
          name: item.name,
          quantity: Number(item.quantity) || 1,
          price: Number(item.price) || 0,
          isPromoFree: Boolean(item.isPromoFree),
          isCombo: Boolean(item.isCombo),
          originalPrice: item.originalPrice,
          savingsAmount: item.savingsAmount,
          comboItems: item.comboItems,
        });
      }
    }
    const consolidatedBillItems = Array.from(consolidatedMap.values());
    const totalBillQuantity = consolidatedBillItems.reduce((acc, i) => acc + i.quantity, 0);
    const totalComboSavings = consolidatedBillItems.reduce((acc, it) => acc + (it.savingsAmount ? it.savingsAmount * it.quantity : 0), 0);

    if (isMergedBill) {
      this.line(this.formatter.leftRight(`Rounds: ${totalRounds} (Combined)`, `Items: ${totalBillQuantity}`));
    }

    this.line(this.formatter.divider('-'));

    // Table Header - Exact Column Order: 1. Rate, 2. Quantity, 3. Amount
    this.bold(true);
    if (this.formatter.width === 32) {
      this.line(this.formatter.leftRight('RATE      QTY', 'AMOUNT'));
    } else {
      this.line('ITEM'.padEnd(25, ' ') + 'RATE'.padStart(8, ' ') + 'QTY'.padStart(5, ' ') + 'AMOUNT'.padStart(10, ' '));
    }
    this.bold(false);
    this.line(this.formatter.divider('-'));

    const isTaxExempt = order.taxAmount === 0 && order.taxRatePercent === 0;

    // Consolidated item rows displaying calculated base price (Rate & Amount)
    for (const item of consolidatedBillItems) {
      const menuPrice = Number(item.price) || 0;
      const baseRate = isTaxExempt ? menuPrice : Math.round((menuPrice / 1.05) * 100) / 100;
      const baseAmt = Math.round((baseRate * item.quantity) * 100) / 100;
      const isCombo = Boolean(item.isCombo || (item.comboItems && item.comboItems.length > 0));

      const rows = this.formatter.formatItemRow(
        isCombo ? `[C] ${item.name}` : item.name,
        item.quantity,
        baseRate,
        baseAmt
      );
      for (const r of rows) this.line(r);

      if (isCombo && item.comboItems && item.comboItems.length > 0) {
        const incLine = `  Inc: ${item.comboItems.map(c => `${c.quantity}x ${c.name}`).join(', ')}`;
        const wrappedInc = this.formatter.wrapText(this.formatter.sanitize(incLine), this.formatter.width);
        for (const wi of wrappedInc) this.line(wi);
      }
    }

    this.line(this.formatter.divider('-'));

    // Totals - GST Inclusive Pricing (5%) & Default Round-Off = Rs.0.00
    const computedBaseSubtotal = consolidatedBillItems.reduce((acc, i) => {
      const menuP = Number(i.price) || 0;
      const bRate = isTaxExempt ? menuP : Math.round((menuP / 1.05) * 100) / 100;
      return acc + Math.round((bRate * i.quantity) * 100) / 100;
    }, 0);

    const menuSum = consolidatedBillItems.reduce((acc, i) => acc + ((Number(i.price) || 0) * i.quantity), 0);
    const discount = Number(order.discountAmount || 0);
    const netOrderSum = Math.max(0, menuSum - discount);
    const packingCharge = (order.packingCharge !== undefined && order.packingCharge !== null)
      ? Number(order.packingCharge)
      : (String(order.tableNumber || '').toLowerCase().includes('takeaway') || order.orderType === 'Takeaway'
        ? (netOrderSum > 500 ? Math.round((netOrderSum * 0.05) * 100) / 100 : 0)
        : 0);

    const expectedGrandTotal = Math.max(0, Math.round((menuSum - discount + packingCharge) * 100) / 100);
    const finalGrandTotal = (order.totalAmount !== undefined && order.totalAmount !== null && Number(order.totalAmount) > 0)
      ? Number(order.totalAmount)
      : expectedGrandTotal;

    const subtotal = (order.subtotal !== undefined && order.subtotal !== null && Number(order.subtotal) > 0 && Number(order.subtotal) <= finalGrandTotal && !isTaxExempt)
      ? Number(order.subtotal)
      : (isTaxExempt ? expectedGrandTotal : Math.round(computedBaseSubtotal * 100) / 100);

    const taxableAmount = Math.max(0, subtotal - discount);
    const taxAmount = isTaxExempt
      ? 0
      : Math.max(0, Math.round((finalGrandTotal - taxableAmount - packingCharge) * 100) / 100);

    // Default Round-Off is Rs.0.00
    const roundOff = (order.roundOff !== undefined && order.roundOff !== null) ? Number(order.roundOff) : 0;

    this.align('left');
    this.line(this.formatter.leftRight('Subtotal:', `Rs.${subtotal.toFixed(2)}`));

    if (discount > 0) {
      this.line(this.formatter.leftRight('Discount:', `-Rs.${discount.toFixed(2)}`));
    }

    if (packingCharge > 0) {
      this.line(this.formatter.leftRight('Takeaway Packing (5%):', `+Rs.${packingCharge.toFixed(2)}`));
    }

    if (taxAmount > 0) {
      this.line(this.formatter.leftRight('GST (5%):', `+Rs.${taxAmount.toFixed(2)}`));
      this.line(this.formatter.leftRight('  CGST (2.5%):', `Rs.${(taxAmount / 2).toFixed(2)}`));
      this.line(this.formatter.leftRight('  SGST (2.5%):', `Rs.${(taxAmount / 2).toFixed(2)}`));
    }

    const roundLabel = roundOff < 0 ? 'Less: Round Off:' : roundOff > 0 ? 'Add: Round Off:' : 'Less: Round Off:';
    const roundVal = roundOff === 0 ? 'Rs.0.00' : (roundOff < 0 ? `-Rs.${Math.abs(roundOff).toFixed(2)}` : `+Rs.${roundOff.toFixed(2)}`);
    this.line(this.formatter.leftRight(roundLabel, roundVal));

    this.line(this.formatter.divider('='));

    // Grand Total (Big)
    this.bold(true).doubleHeight(true);
    this.line(this.formatter.leftRight('NET TOTAL:', `Rs.${finalGrandTotal.toFixed(2)}`));
    this.doubleHeight(false).bold(false);

    if ((order as any).promotion && (order as any).promotion.promoDiscount > 0) {
      this.line(this.formatter.divider('-'));
      this.bold(true);
      this.line(this.formatter.center(`YOU SAVED Rs.${Number((order as any).promotion.promoDiscount).toFixed(2)}!`));
      this.line(this.formatter.center('Grand Opening: Buy 2 Get 1 FREE'));
      this.bold(false);
    }

    if (totalComboSavings > 0) {
      this.line(this.formatter.divider('-'));
      this.bold(true);
      this.line(this.formatter.center(`COMBO SAVINGS: Rs.${totalComboSavings.toFixed(2)}!`));
      this.line(this.formatter.center('Special Bundled Meal Deal Savings'));
      this.bold(false);
    }

    this.line(this.formatter.divider('-'));



    // Dynamic UPI Payment QR Code for Bluetooth / USB ESC/POS
    if (this.config.upiId) {
      const isSplitPayment = order.paymentMode === 'Split' || Boolean(order.splitPayment && Number(order.splitPayment.upiAmount) > 0);
      const splitUpiVal = isSplitPayment && order.splitPayment ? Number(order.splitPayment.upiAmount || 0) : null;
      const targetUpiAmount = splitUpiVal !== null ? splitUpiVal : Number(order.totalAmount || 0);

      if (targetUpiAmount > 0) {
        const upiUrl = `upi://pay?pa=${encodeURIComponent(this.config.upiId)}&pn=${encodeURIComponent(
          restaurantDetails.name || 'Hotel POS'
        )}&am=${targetUpiAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Order-${order.id}`)}`;

        this.line(this.formatter.divider('-'));
        this.align('center');
        this.bold(true);
        this.line(isSplitPayment ? `UPI SHARE: Rs.${targetUpiAmount.toFixed(2)}` : 'SCAN & PAY WITH ANY UPI');
        this.bold(false);
        this.qrCode(upiUrl, this.formatter.width === 32 ? 5 : 6);
        this.line('GPay / PhonePe / Paytm / BHIM');
        this.line(`UPI ID: ${this.config.upiId}`);
        this.line(this.formatter.divider('-'));
      }
    }

    // Footer custom messages
    if (this.config.footerMessage) {
      const footerLines = this.formatter.wrapText(this.config.footerMessage, this.formatter.width);
      for (const f of footerLines) this.line(f);
    } else {
      this.line('Thank you! Visit us again!');
    }

    this.feed(2);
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

    if (report.cashDrawer) {
      this.line(this.formatter.divider('-'));
      this.bold(true);
      this.line('CASH DRAWER RECONCILIATION:');
      this.bold(false);
      this.line(this.formatter.leftRight('Opening Float:', `Rs.${report.cashDrawer.openingFloat.toFixed(2)}`));
      this.line(this.formatter.leftRight('(+) Cash Sales:', `Rs.${report.cashDrawer.cashSales.toFixed(2)}`));
      if (report.cashDrawer.cashExpenses > 0) {
        this.line(this.formatter.leftRight('(-) Cash Expenses:', `-Rs.${report.cashDrawer.cashExpenses.toFixed(2)}`));
      }
      this.line(this.formatter.leftRight('Expected Cash:', `Rs.${report.cashDrawer.expectedCash.toFixed(2)}`));
      this.line(this.formatter.leftRight('Counted Cash:', `Rs.${report.cashDrawer.actualCash.toFixed(2)}`));
      const varText = report.cashDrawer.variance === 0
        ? 'Rs.0.00 (BALANCED)'
        : (report.cashDrawer.variance > 0
          ? `+Rs.${report.cashDrawer.variance.toFixed(2)} (OVER)`
          : `-Rs.${Math.abs(report.cashDrawer.variance).toFixed(2)} (SHORT)`);
      this.bold(true);
      this.line(this.formatter.leftRight('Discrepancy:', varText));
      this.bold(false);
      if (report.cashDrawer.notes) {
        this.line(`Note: ${report.cashDrawer.notes}`);
      }
    }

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
