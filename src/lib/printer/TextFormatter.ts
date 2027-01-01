import { PaperWidth, POSOrder, TaxRegime } from './types';

export class TextFormatter {
  readonly width: number;

  constructor(paperWidth: PaperWidth = '80mm') {
    this.width = paperWidth === '58mm' ? 32 : 48;
  }

  divider(char: '-' | '=' | '*' | '.' = '-'): string {
    return char.repeat(this.width);
  }

  center(text: string): string {
    const clean = this.sanitize(text);
    if (clean.length >= this.width) return clean.slice(0, this.width);
    const leftPad = Math.floor((this.width - clean.length) / 2);
    const rightPad = this.width - clean.length - leftPad;
    return ' '.repeat(leftPad) + clean + ' '.repeat(rightPad);
  }

  left(text: string): string {
    const clean = this.sanitize(text);
    return clean.padEnd(this.width, ' ').slice(0, this.width);
  }

  leftRight(left: string, right: string): string {
    const cleanLeft = this.sanitize(left);
    const cleanRight = this.sanitize(right);
    const spaceCount = this.width - cleanLeft.length - cleanRight.length;
    if (spaceCount <= 0) {
      // Truncate left if overflow
      const maxLeft = Math.max(0, this.width - cleanRight.length - 1);
      return cleanLeft.slice(0, maxLeft) + ' ' + cleanRight;
    }
    return cleanLeft + ' '.repeat(spaceCount) + cleanRight;
  }

  /**
   * Formats an item row into strict tabular columns.
   * 58mm (32 cols): Line 1: Item (32 chars) | Line 2: Rate (10 chars), Qty (8 chars), Amount (14 chars)
   * 80mm (48 cols): Item (20 chars), Rate (9 chars), Qty (7 chars), Amount (12 chars)
   * Exact column order: 1. Rate, 2. Quantity, 3. Amount
   */
  formatItemRow(
    name: string,
    quantity: number,
    price?: number,
    amount?: number
  ): string[] {
    const lines: string[] = [];
    const cleanName = this.sanitize(name);
    const qtyStr = `${quantity}x`;
    const amtStr = amount !== undefined ? amount.toFixed(2) : '';
    const rateStr = price !== undefined ? price.toFixed(2) : '';

    if (this.width === 32) {
      // 58mm layout (32 cols):
      // Line 1: Name
      const wrappedName = this.wrapText(cleanName, 32);
      for (const line of wrappedName) {
        lines.push(line.padEnd(this.width, ' '));
      }
      // Line 2: Rate (10) | Qty (8) | Amount (14) = 32 (all right-aligned)
      const firstLineRate = rateStr.padStart(10, ' ');
      const firstLineQty = qtyStr.padStart(8, ' ');
      const firstLineAmt = amtStr.padStart(14, ' ');
      lines.push(`${firstLineRate}${firstLineQty}${firstLineAmt}`);
    } else {
      // 80mm layout (48 cols): Name (25) | Rate (8) | Qty (5) | Amount (10) = 48
      const nameColWidth = 25;
      const rateColWidth = 8;
      const qtyColWidth = 5;
      const amtColWidth = 10;

      const wrappedName = this.wrapText(cleanName, nameColWidth);
      const firstLineName = wrappedName[0].padEnd(nameColWidth, ' ');
      const firstLineRate = rateStr.padStart(rateColWidth, ' ');
      const firstLineQty = qtyStr.padStart(qtyColWidth, ' ');
      const firstLineAmt = amtStr.padStart(amtColWidth, ' ');

      lines.push(`${firstLineName}${firstLineRate}${firstLineQty}${firstLineAmt}`);

      for (let i = 1; i < wrappedName.length; i++) {
        lines.push(wrappedName[i].padEnd(this.width, ' '));
      }
    }

    return lines;
  }

  /**
   * KOT Item Row (Name & Qty & Notes)
   */
  formatKOTItemRow(name: string, quantity: number, notes?: string): string[] {
    const lines: string[] = [];
    const cleanName = this.sanitize(name);
    const qtyStr = `[ ${quantity}x ]`;

    const qtyColWidth = 8;
    const nameColWidth = this.width - qtyColWidth;

    const wrappedName = this.wrapText(cleanName, nameColWidth);
    const firstLineQty = qtyStr.padStart(qtyColWidth, ' ');
    const firstLineName = (wrappedName[0] || '').padEnd(nameColWidth, ' ');

    lines.push(`${firstLineQty} ${firstLineName}`.slice(0, this.width));

    for (let i = 1; i < wrappedName.length; i++) {
      lines.push(`         ${wrappedName[i]}`.slice(0, this.width));
    }

    if (notes) {
      const cleanNotes = `* Note: ${this.sanitize(notes)}`;
      const wrappedNotes = this.wrapText(cleanNotes, this.width - 9);
      for (const n of wrappedNotes) {
        lines.push(`         ${n}`);
      }
    }

    return lines;
  }

  wrapText(text: string, maxWidth: number): string[] {
    if (text.length <= maxWidth) return [text];
    const words = text.split(' ');
    const lines: string[] = [];
    let currentLine = '';

    for (const word of words) {
      if ((currentLine + (currentLine ? ' ' : '') + word).length <= maxWidth) {
        currentLine += (currentLine ? ' ' : '') + word;
      } else {
        if (currentLine) lines.push(currentLine);
        if (word.length > maxWidth) {
          // Hard split very long single words
          for (let i = 0; i < word.length; i += maxWidth) {
            lines.push(word.slice(i, i + maxWidth));
          }
          currentLine = '';
        } else {
          currentLine = word;
        }
      }
    }

    if (currentLine) lines.push(currentLine);
    return lines.length > 0 ? lines : [''];
  }

  sanitize(text: string): string {
    if (!text) return '';
    return text
      .replace(/₹/g, 'Rs.')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/[^\x20-\x7E\n]/g, ''); // Keep clean printable ASCII for thermal heads
  }
}

export interface BillAmountSummary {
  isTaxExempt: boolean;
  subtotal: number;
  discount: number;
  packingCharge: number;
  taxableAmount: number;
  taxAmount: number;
  finalGrandTotal: number;
  roundOff: number;
}

/**
 * Shared 5% GST-inclusive bill breakdown used consistently across HTML, ESC/POS, and Windows spooler receipts.
 */
export function calculateBillAmounts(
  order: Pick<
    POSOrder,
    'taxAmount' | 'taxRatePercent' | 'discountAmount' | 'packingCharge' | 'tableNumber' | 'orderType' | 'totalAmount' | 'subtotal' | 'roundOff'
  >,
  consolidatedBillItems: Array<{ price: number; quantity: number }>
): BillAmountSummary {
  const isTaxExempt =
    order.taxAmount === 0 ||
    (order.taxRatePercent === 0 && (order.taxAmount === undefined || order.taxAmount === null));
  const discount = Number(order.discountAmount || 0);

  const computedBaseSubtotal = consolidatedBillItems.reduce((acc, item) => {
    const menuP = Number(item.price) || 0;
    const bRate = isTaxExempt ? menuP : Math.round((menuP / 1.05) * 100) / 100;
    return acc + Math.round((bRate * item.quantity) * 100) / 100;
  }, 0);

  const menuSum = consolidatedBillItems.reduce((acc, item) => acc + ((Number(item.price) || 0) * item.quantity), 0);
  const netOrderSum = Math.max(0, menuSum - discount);
  const packingCharge =
    order.packingCharge !== undefined && order.packingCharge !== null
      ? Number(order.packingCharge)
      : String(order.tableNumber || '').toLowerCase().includes('takeaway') || order.orderType === 'Takeaway'
        ? (netOrderSum > 500 ? Math.round((netOrderSum * 0.05) * 100) / 100 : 0)
        : 0;

  const expectedGrandTotal = Math.max(0, Math.round((menuSum - discount + packingCharge) * 100) / 100);
  const finalGrandTotal =
    order.totalAmount !== undefined && order.totalAmount !== null && Number(order.totalAmount) > 0
      ? Number(order.totalAmount)
      : expectedGrandTotal;

  const subtotal =
    order.subtotal !== undefined &&
    order.subtotal !== null &&
    Number(order.subtotal) > 0 &&
    Number(order.subtotal) <= finalGrandTotal &&
    !isTaxExempt
      ? Number(order.subtotal)
      : isTaxExempt
        ? expectedGrandTotal
        : Math.round(computedBaseSubtotal * 100) / 100;

  const taxableAmount = Math.max(0, subtotal - discount);
  const taxAmount = isTaxExempt
    ? 0
    : Math.max(0, Math.round((finalGrandTotal - taxableAmount - packingCharge) * 100) / 100);

  const roundOff = order.roundOff !== undefined && order.roundOff !== null ? Number(order.roundOff) : 0;

  return {
    isTaxExempt,
    subtotal,
    discount,
    packingCharge,
    taxableAmount,
    taxAmount,
    finalGrandTotal,
    roundOff,
  };
}

/**
 * Resolves the customer receipt document heading.
 * "TAX INVOICE" is used only when GST is applied (taxAmount > 0) AND a GSTIN is entered; otherwise "BILL".
 */
export function resolveBillDocumentTitle(params: {
  gstin?: string | null;
  taxRegime?: TaxRegime;
  taxAmount?: number | null;
  isDuplicate?: boolean;
}): string {
  const hasGstin = Boolean(String(params.gstin || '').trim());
  const regime = params.taxRegime;
  let baseTitle = 'BILL';
  if (regime === 'composition') {
    baseTitle = 'BILL OF SUPPLY';
  } else if (regime === 'unregistered') {
    baseTitle = 'BILL';
  } else if (regime === 'regular_state' || regime === 'regular_ut' || regime === 'interstate') {
    baseTitle = hasGstin ? 'TAX INVOICE' : 'BILL';
  } else {
    const hasGstApplied = Number(params.taxAmount || 0) > 0;
    baseTitle = hasGstin && hasGstApplied ? 'TAX INVOICE' : 'BILL';
  }
  return params.isDuplicate ? `${baseTitle} (REPRINT)` : baseTitle;
}

export function resolveTaxComponentLines(params: {
  taxRegime?: TaxRegime;
  taxRatePercent?: number;
  taxAmount: number;
}): Array<{ label: string; amount: number }> {
  const amt = Number(params.taxAmount || 0);
  if (amt <= 0 || params.taxRegime === 'composition' || params.taxRegime === 'unregistered') {
    return [];
  }
  const rate = Number(params.taxRatePercent ?? 5);
  const halfRate = Number((rate / 2).toFixed(2));
  const halfAmt = Math.round((amt / 2) * 100) / 100;
  const secondHalfAmt = Math.round((amt - halfAmt) * 100) / 100;

  if (params.taxRegime === 'interstate') {
    return [{ label: `IGST (${rate}%)`, amount: amt }];
  }
  if (params.taxRegime === 'regular_ut') {
    return [
      { label: `CGST (${halfRate}%)`, amount: halfAmt },
      { label: `UTGST (${halfRate}%)`, amount: secondHalfAmt },
    ];
  }
  return [
    { label: `CGST (${halfRate}%)`, amount: halfAmt },
    { label: `SGST (${halfRate}%)`, amount: secondHalfAmt },
  ];
}

export function isQrDineInOrder(order: {
  isQrOrder?: boolean;
  isCustomerOrder?: boolean;
  source?: string;
  deviceId?: string;
  trackingToken?: string;
  orderType?: string;
  tableNumber?: string;
}): boolean {
  const isTakeaway = String(order.tableNumber || '').toLowerCase().includes('takeaway') || order.orderType === 'Takeaway';
  if (isTakeaway) return false;
  if (order.isQrOrder === true || order.isCustomerOrder === true) return true;
  if (order.source === 'customer' || order.source === 'qr-online' || order.source === 'online') return true;
  if ((Boolean(order.deviceId) || Boolean(order.trackingToken)) && order.source !== 'pos' && order.source !== 'pos-sqlite') {
    return true;
  }
  return false;
}
