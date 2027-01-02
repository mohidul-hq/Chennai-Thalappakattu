import { POSOrder, KOTBatch, PrinterConfig, DailySalesReport } from './types';
import {
  TextFormatter,
  calculateBillAmounts,
  isQrDineInOrder,
  resolveBillDocumentTitle,
  resolveTaxComponentLines,
} from './TextFormatter';

function shortOrderRef(id?: string | null): string {
  const s = String(id || '').trim();
  if (!s) return 'N/A';
  return s.length <= 14 ? s : s.slice(-8);
}

export class EscPosGenerator {
  private buffer: number[] = [];
  private formatter: TextFormatter;
  private config: PrinterConfig;

  constructor(config: PrinterConfig) {
    this.config = config;
    this.formatter = new TextFormatter(config.paperWidth);
  }

  init(): this {
    this.buffer.push(0x1b, 0x40);
    return this;
  }

  align(alignment: 'left' | 'center' | 'right'): this {
    const val = alignment === 'center' ? 1 : alignment === 'right' ? 2 : 0;
    this.buffer.push(0x1b, 0x61, val);
    return this;
  }

  bold(enable: boolean): this {
    this.buffer.push(0x1b, 0x45, enable ? 1 : 0);
    return this;
  }

  doubleSize(enable: boolean): this {
    this.buffer.push(0x1d, 0x21, enable ? 0x11 : 0x00);
    return this;
  }

  doubleHeight(enable: boolean): this {
    this.buffer.push(0x1d, 0x21, enable ? 0x01 : 0x00);
    return this;
  }

  feed(lines = 1): this {
    this.buffer.push(0x1b, 0x64, lines);
    return this;
  }

  cut(full = false): this {
    this.buffer.push(0x1d, 0x56, full ? 0x41 : 0x42, 0x00);
    return this;
  }

  openCashDrawer(): this {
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
    this.buffer.push(0x0a);
    return this;
  }

  qrCode(data: string, size = 5): this {
    if (!data) return this;
    this.buffer.push(0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
    this.buffer.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, Math.min(16, Math.max(1, size)));
    this.buffer.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31);
    const strLen = data.length + 3;
    this.buffer.push(0x1d, 0x28, 0x6b, strLen % 256, Math.floor(strLen / 256), 0x31, 0x50, 0x30);
    for (let i = 0; i < data.length; i++) {
      this.buffer.push(data.charCodeAt(i));
    }
    this.buffer.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30);
    return this;
  }

  getBytes(): Uint8Array {
    return new Uint8Array(this.buffer);
  }

  /**
   * Ultra-compact KOT ESC/POS builder (No station label, no QTY/ITEM header, max 2 dividers).
   */
  buildKOT(kot: KOTBatch, isDuplicate = false): Uint8Array {
    this.buffer = [];
    this.init();

    const isCancel = kot.type === 'CANCEL';
    const isAddon = kot.type === 'ADDON' || kot.type === 'RUNNING' || (Number(kot.batchNumber) || 1) > 1 || Boolean(kot.isAddon);
    const isTakeaway = String(kot.tableNumber || '').toLowerCase().includes('takeaway') || Boolean(kot.tokenNumber);
    const isQrDineIn = !isTakeaway && isQrDineInOrder(kot);

    const kotNum = String(Math.max(1, Number(kot.batchNumber) || 1)).padStart(2, '0');
    const statusParts = [isCancel ? 'CANCELLED' : isAddon ? 'ADD-ON' : 'NEW'];
    if (isDuplicate) statusParts.push('REPRINT');
    const timeStr = new Date(kot.timestamp || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    this.align('left');
    if (kot.isCatchUp || (kot.elapsedMinutes && kot.elapsedMinutes >= 3)) {
      const mins = kot.elapsedMinutes || Math.max(1, Math.round((Date.now() - kot.timestamp) / 60000));
      this.bold(true).line(`OFFLINE CATCH-UP (${mins}M AGO)`).bold(false);
    }

    this.bold(true);
    this.line(this.formatter.leftRight(`KOT #${kotNum} ${statusParts.join(' * ')}`, timeStr));

    if (isTakeaway) {
      const tk = kot.tokenNumber ? (String(kot.tokenNumber).startsWith('#') ? String(kot.tokenNumber) : `#${kot.tokenNumber}`) : '';
      this.doubleHeight(true);
      this.line(this.formatter.leftRight(tk ? `TOKEN ${tk}` : 'TAKEAWAY', `Ord #${shortOrderRef(kot.orderId)}`));
      this.doubleHeight(false);
    } else {
      const tbl = `TABLE ${kot.tableNumber || '1'}${isQrDineIn ? ' QR ORDER' : ''}`;
      const right = `Ord #${shortOrderRef(kot.orderId)}${kot.waiterName ? ` | ${kot.waiterName}` : ''}`;
      this.line(this.formatter.leftRight(tbl, right));
    }
    this.bold(false);

    if (isCancel && kot.cancelReason) {
      this.line(`Reason: ${kot.cancelReason}`);
    }
    if (kot.notes) {
      this.line(`Note: ${kot.notes}`);
    }

    // Divider 1
    this.line(this.formatter.divider('-'));

    let totalQty = 0;
    for (const item of kot.items || []) {
      const qty = Number(item.quantity) || 1;
      totalQty += qty;
      const isCombo = Boolean(item.isCombo || (item.comboItems && item.comboItems.length > 0));
      const rowText = `${qty}x ${isCancel ? 'CANCEL: ' : ''}${item.name}${isCombo ? ' [COMBO]' : ''}`;
      this.bold(true);
      for (const wrapped of this.formatter.wrapText(this.formatter.sanitize(rowText), this.formatter.width)) {
        this.line(wrapped);
      }
      this.bold(false);

      if (item.comboItems && item.comboItems.length > 0) {
        const subLine = `  + ${item.comboItems.map((ci) => `${(Number(ci.quantity) || 1) * qty}x ${ci.name}`).join(', ')}`;
        for (const sl of this.formatter.wrapText(this.formatter.sanitize(subLine), this.formatter.width)) {
          this.line(sl);
        }
      }
      const cleanNotes =
        item.notes &&
        !item.notes.includes('Grand Opening') &&
        !item.notes.includes('Buy 2 Get 1') &&
        !item.notes.includes('FREE PROMO')
          ? item.notes
          : undefined;
      if (cleanNotes) {
        for (const nl of this.formatter.wrapText(this.formatter.sanitize(`  Note: ${cleanNotes}`), this.formatter.width)) {
          this.line(nl);
        }
      }
    }

    // Divider 2
    this.line(this.formatter.divider('-'));
    this.bold(true).line(this.formatter.leftRight('Total Items:', `${totalQty}`)).bold(false);
    if (isDuplicate) {
      this.align('center').bold(true).line('REPRINT - DO NOT DUPLICATE PREP').bold(false);
    }
    this.feed(1);
    if (this.config.autoCut) this.cut();
    return this.getBytes();
  }

  /**
   * Compact Customer Bill ESC/POS builder (Max 3 dividers, no Payment Mode line, strict UPI QR rules).
   */
  buildCustomerBill(
    order: POSOrder,
    restaurantDetails: { name: string; address?: string; phone?: string; gstin?: string; fssai?: string },
    isDuplicate = false
  ): Uint8Array {
    this.buffer = [];
    this.init();

    if (this.config.openCashDrawer && order.paymentMode === 'Cash') {
      this.openCashDrawer();
    }

    const isTakeaway = String(order.tableNumber || '').toLowerCase().includes('takeaway') || order.orderType === 'Takeaway';
    const isQrDineIn = !isTakeaway && isQrDineInOrder(order);
    const activeBillItems = [...(order.items || [])].filter((item) => !item.isVoided);

    if (order.promotion && Number(order.promotion.freeQuantity) > 0) {
      const hasPromoItem = activeBillItems.some((it) => it.isPromoFree || String(it.name || '').includes('(FREE PROMO)'));
      if (!hasPromoItem) {
        if (Array.isArray(order.promotion.items) && order.promotion.items.length > 0) {
          for (const itemSnap of order.promotion.items) {
            if (itemSnap.freeQuantity > 0) {
              activeBillItems.push({ id: itemSnap.eligibleItemId, name: `${itemSnap.eligibleItemName} (FREE PROMO)`, price: 0, quantity: Number(itemSnap.freeQuantity), isPromoFree: true } as any);
            }
          }
        } else {
          activeBillItems.push({ id: order.promotion.eligibleItemId || 10, name: `${order.promotion.eligibleItemName || 'Chicken Dum Biryani'} (FREE PROMO)`, price: 0, quantity: Number(order.promotion.freeQuantity), isPromoFree: true } as any);
        }
      }
    }

    const consolidatedMap = new Map<string, { id?: any; name: string; quantity: number; price: number; isPromoFree?: boolean; isCombo?: boolean }>();
    for (const item of activeBillItems) {
      const key = `${item.id !== undefined ? item.id : ''}_${(item.name || '').toLowerCase().trim()}_${item.price}`;
      const existing = consolidatedMap.get(key);
      if (existing) {
        existing.quantity += Number(item.quantity) || 1;
      } else {
        consolidatedMap.set(key, { id: item.id, name: item.name, quantity: Number(item.quantity) || 1, price: Number(item.price) || 0, isPromoFree: Boolean(item.isPromoFree), isCombo: Boolean(item.isCombo) });
      }
    }
    const consolidatedBillItems = Array.from(consolidatedMap.values());
    const taxRegime = order.taxRegime || this.config.taxRegime;
    const taxRatePercent = order.taxRatePercent ?? this.config.taxRatePercent ?? 5;

    const { isTaxExempt, subtotal, discount, packingCharge, taxableAmount, taxAmount, finalGrandTotal, roundOff } =
      calculateBillAmounts(
        { ...order, taxRatePercent: taxRegime === 'composition' || taxRegime === 'unregistered' ? 0 : taxRatePercent },
        consolidatedBillItems
      );

    const gstin = restaurantDetails.gstin !== undefined ? String(restaurantDetails.gstin).trim() : String(this.config.gstin || '').trim();
    const fssai = restaurantDetails.fssai !== undefined ? String(restaurantDetails.fssai).trim() : String(this.config.fssai || '').trim();
    const docTitle = resolveBillDocumentTitle({ gstin, taxRegime, taxAmount, isDuplicate });
    const taxLines = resolveTaxComponentLines({ taxRegime, taxRatePercent, taxAmount });
    const showSac = Boolean(order.printSacOnBill ?? this.config.printSacOnBill);
    const sacCode = String(order.sacCode || this.config.sacCode || '996331').trim();

    this.align('center');
    this.bold(true).doubleHeight(true).line(restaurantDetails.name || 'FlowPOS').doubleHeight(false).bold(false);
    const addrPhone = [restaurantDetails.address, restaurantDetails.phone ? `Ph: ${restaurantDetails.phone}` : ''].filter(Boolean).join(' | ');
    if (addrPhone) {
      for (const l of this.formatter.wrapText(addrPhone, this.formatter.width)) this.line(l);
    }
    const regLine = [gstin ? `GSTIN: ${gstin}` : '', fssai ? `FSSAI: ${fssai}` : ''].filter(Boolean).join(' | ');
    if (regLine) {
      for (const l of this.formatter.wrapText(regLine, this.formatter.width)) this.line(l);
    }
    this.bold(true).line(showSac ? `${docTitle} (SAC: ${sacCode})` : docTitle).bold(false);

    // Divider 1
    this.line(this.formatter.divider('-'));

    this.align('left');
    const dt = new Date(order.createdAt || Date.now());
    const dateStr = dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: '2-digit' });
    const timeStr = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    this.line(this.formatter.leftRight(order.invoiceNo ? `Inv: #${order.invoiceNo}` : 'Running Bill', `${dateStr} ${timeStr}`));

    const tk = order.tokenNumber ? (String(order.tokenNumber).startsWith('#') ? String(order.tokenNumber) : `#${order.tokenNumber}`) : '';
    const loc = isTakeaway
      ? (tk ? `TOKEN ${tk}` : 'TAKEAWAY')
      : `Table: ${order.tableNumber || '1'}${isQrDineIn ? ' QR ORDER' : ''}`;
    this.line(this.formatter.leftRight(`Ord: #${shortOrderRef(order.id)}`, `${loc}${!isQrDineIn && order.waiterName ? ` | ${order.waiterName}` : ''}`));

    this.bold(true);
    if (this.formatter.width === 32) {
      this.line(this.formatter.leftRight('RATE      QTY', 'AMOUNT'));
    } else {
      this.line('ITEM'.padEnd(25, ' ') + 'RATE'.padStart(8, ' ') + 'QTY'.padStart(5, ' ') + 'AMOUNT'.padStart(10, ' '));
    }
    this.bold(false);

    const divisor = isTaxExempt ? 1 : 1 + taxRatePercent / 100;
    for (const item of consolidatedBillItems) {
      const menuPrice = Number(item.price) || 0;
      const baseRate = isTaxExempt ? menuPrice : Math.round((menuPrice / divisor) * 100) / 100;
      const baseAmt = Math.round(baseRate * item.quantity * 100) / 100;
      for (const r of this.formatter.formatItemRow(item.isCombo ? `[C] ${item.name}` : item.name, item.quantity, baseRate, baseAmt)) {
        this.line(r);
      }
    }

    // Divider 2
    this.line(this.formatter.divider('-'));

    this.line(this.formatter.leftRight(taxLines.length > 0 ? 'Taxable Value:' : 'Subtotal:', `Rs.${(taxLines.length > 0 ? taxableAmount : subtotal).toFixed(2)}`));
    if (discount > 0) this.line(this.formatter.leftRight('Discount:', `-Rs.${discount.toFixed(2)}`));
    if (packingCharge > 0) this.line(this.formatter.leftRight('Packing Charge:', `+Rs.${packingCharge.toFixed(2)}`));
    for (const tl of taxLines) {
      this.line(this.formatter.leftRight(`${tl.label}:`, `Rs.${tl.amount.toFixed(2)}`));
    }
    if (roundOff !== 0) {
      this.line(this.formatter.leftRight('Round Off:', roundOff < 0 ? `-Rs.${Math.abs(roundOff).toFixed(2)}` : `+Rs.${roundOff.toFixed(2)}`));
    }

    // Divider 3
    this.line(this.formatter.divider('='));
    this.bold(true).doubleHeight(true).line(this.formatter.leftRight('GRAND TOTAL:', `Rs.${finalGrandTotal.toFixed(2)}`)).doubleHeight(false).bold(false);

    const payMode = String(order.paymentMode || 'Pending');
    const isUpiSelected = payMode === 'UPI';
    const isSplitSelected = payMode === 'Split';
    const splitUpiAmount = isSplitSelected && order.splitPayment ? Number(order.splitPayment.upiAmount || 0) : 0;

    if (isSplitSelected && order.splitPayment) {
      const rem = Math.max(0, finalGrandTotal - splitUpiAmount);
      this.line(`UPI Payable: Rs.${splitUpiAmount.toFixed(2)} | Rem: Rs.${rem.toFixed(2)}`);
    }

    if (this.config.upiId && ((isUpiSelected && finalGrandTotal > 0) || (isSplitSelected && splitUpiAmount > 0))) {
      const targetUpiAmount = isSplitSelected ? splitUpiAmount : finalGrandTotal;
      const upiUrl = `upi://pay?pa=${encodeURIComponent(this.config.upiId)}&pn=${encodeURIComponent(
        restaurantDetails.name || 'FlowPOS'
      )}&am=${targetUpiAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Order-${order.id}`)}`;
      this.align('center').bold(true);
      this.line(isSplitSelected ? `UPI SHARE: Rs.${targetUpiAmount.toFixed(2)}` : `SCAN & PAY (Rs.${targetUpiAmount.toFixed(2)})`);
      if (isDuplicate) this.line('REPRINT - VERIFY BEFORE PAYING');
      this.bold(false);
      this.qrCode(upiUrl, this.formatter.width === 32 ? 4 : 5);
      this.line(`UPI: ${this.config.upiId}`);
    }

    this.feed(1);
    if (this.config.autoCut) this.cut();
    return this.getBytes();
  }

  buildZReport(report: DailySalesReport, restaurantName: string): Uint8Array {
    this.buffer = [];
    this.init();

    const statusHeader = report.isFinalClosed
      ? 'FINAL CLOSING Z-REPORT (CLOSED)'
      : 'PROVISIONAL SHIFT REPORT (OPEN)';
    const taxLines = resolveTaxComponentLines({
      taxRegime: report.taxRegime,
      taxRatePercent: report.taxRatePercent ?? 5,
      taxAmount: Number(report.totalTax || 0),
    });
    const grossInclusive = Number(
      report.grossSalesInclusive ?? (Number(report.totalRevenue || 0) + Number(report.totalDiscount || 0))
    );
    const taxableSales = Number(
      report.taxableSales ?? Math.max(0, Number(report.totalRevenue || 0) - Number(report.totalTax || 0))
    );
    const splitCash = Number(report.splitCashRevenue || 0);
    const splitUpi = Number(report.splitUpiRevenue || 0);
    const totalCollected =
      Number(report.cashRevenue || 0) +
      Number(report.upiRevenue || 0) +
      Number(report.cardRevenue || 0) +
      splitCash +
      splitUpi;

    this.align('center').bold(true);
    this.line(statusHeader);
    this.line(restaurantName || 'FlowPOS');
    this.bold(false);
    this.line(`Date: ${report.date} (${report.businessWindow || '02:00 AM-01:59 AM'})`);
    this.line(this.formatter.divider('-'));

    this.align('left');
    if (report.invoiceRange) {
      this.line(this.formatter.leftRight('Invoices:', `${report.invoiceRange} (${report.issuedInvoiceCount ?? report.totalOrders})`));
    }
    this.line(`Orders: Done ${report.completedOrders ?? report.totalOrders} | Cancel ${report.cancelledOrders ?? 0} | Open ${report.openOrders ?? 0}`);
    this.line(`Channels: Dine ${report.dineInOrders} | Take ${report.takeawayOrders} | QR ${report.onlineQrOrders ?? 0}`);
    this.line(this.formatter.divider('-'));

    this.bold(true).line('SALES & TAX (GROSS INCL. GST)').bold(false);
    this.line(this.formatter.leftRight('Gross Sales:', `Rs.${grossInclusive.toFixed(2)}`));
    if (report.totalDiscount > 0) this.line(this.formatter.leftRight('(-) Discounts:', `-Rs.${report.totalDiscount.toFixed(2)}`));
    this.line(this.formatter.leftRight('Taxable Sales:', `Rs.${taxableSales.toFixed(2)}`));
    for (const tl of taxLines) {
      this.line(this.formatter.leftRight(`(+) ${tl.label}:`, `Rs.${tl.amount.toFixed(2)}`));
    }
    this.line(this.formatter.divider('='));
    this.bold(true).doubleHeight(true).line(this.formatter.leftRight('FINAL SALES:', `Rs.${Number(report.totalRevenue || 0).toFixed(2)}`)).doubleHeight(false).bold(false);
    this.line(this.formatter.divider('-'));

    this.bold(true).line('COLLECTIONS (NO DOUBLE-COUNT)').bold(false);
    this.line(this.formatter.leftRight('Cash:', `Rs.${Number(report.cashRevenue || 0).toFixed(2)}`));
    this.line(this.formatter.leftRight('UPI (Direct):', `Rs.${Number(report.upiRevenue || 0).toFixed(2)}`));
    this.line(this.formatter.leftRight('Card:', `Rs.${Number(report.cardRevenue || 0).toFixed(2)}`));
    if (splitCash > 0 || splitUpi > 0) {
      this.line(this.formatter.leftRight(`Split (${splitCash.toFixed(0)}+${splitUpi.toFixed(0)}):`, `Rs.${(splitCash + splitUpi).toFixed(2)}`));
    }
    this.bold(true).line(this.formatter.leftRight('Total Collected:', `Rs.${totalCollected.toFixed(2)}`)).bold(false);
    this.line(this.formatter.leftRight('Outstanding Open:', `Rs.${Number(report.outstandingAmount || 0).toFixed(2)}`));
    this.line(this.formatter.leftRight('Refunds/CN:', report.refundsStatus || 'Not Tracked'));

    if (Array.isArray(report.topSellingItems) && report.topSellingItems.length > 0) {
      this.line(this.formatter.divider('-'));
      this.bold(true).line('TOP SELLING ITEMS').bold(false);
      report.topSellingItems.slice(0, 10).forEach((it, idx) => {
        this.line(this.formatter.leftRight(`${idx + 1}. ${it.name}`, `${it.quantity}x`));
      });
    }

    this.line(this.formatter.divider('-'));
    if (report.cashDrawer) {
      this.line(this.formatter.leftRight('Drawer Exp/Cnt:', `${report.cashDrawer.expectedCash.toFixed(0)}/${report.cashDrawer.actualCash.toFixed(0)}`));
    } else {
      this.line('Cash Drawer: Not Tracked');
    }
    if (report.syncStatus) {
      this.line(`Cloud Sync: ${report.syncStatus.cloudSynced}/${report.syncStatus.localTotal} (Pend ${report.syncStatus.pending})`);
    }
    this.align('center').line('Internal report only; not GST return');
    this.feed(2);
    if (this.config.autoCut) this.cut();
    return this.getBytes();
  }
}
