import QRCode from 'qrcode';
import { POSOrder, KOTBatch, DailySalesReport, PaperWidth, PrinterConfig } from './types';

export class ReceiptRenderer {
  /**
   * Generates a dynamic UPI payment QR Code Data URL.
   */
  static async generateUpiQrDataUrl(
    upiId: string,
    restaurantName: string,
    amount: number,
    orderId: string
  ): Promise<string | null> {
    if (!upiId) return null;
    try {
      const upiUrl = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(
        restaurantName || 'Hotel POS'
      )}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Bill-${orderId.slice(-6)}`)}`;

      return await QRCode.toDataURL(upiUrl, {
        width: 130,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#000000',
          light: '#ffffff',
        },
      });
    } catch (e) {
      console.warn('Failed to generate UPI QR:', e);
      return null;
    }
  }

  /**
   * Renders HTML for Kitchen Order Ticket (KOT).
   */
  static renderKOTHtml(kot: KOTBatch, isDuplicate = false, paperWidth: PaperWidth = '80mm'): string {
    const isRunning = kot.type === 'RUNNING' || kot.batchNumber > 1 || Boolean(kot.isAddon);
    const isCancel = kot.type === 'CANCEL';

    const itemRows = kot.items
      .map(
        item => `
        <tr style="border-bottom: 1px dashed #999;">
          <td style="width: 32%; vertical-align: middle; padding: 5px 0;">
            <span style="display: inline-block; font-size: 1.35em; font-weight: 900; border: 2px solid #000; padding: 2px 8px; border-radius: 4px; font-family: monospace; letter-spacing: 0.5px;">
              ${item.quantity}×
            </span>
          </td>
          <td style="width: 68%; font-weight: 800; font-size: 1.1em; vertical-align: middle; padding: 5px 0;">
            ${item.name}
            ${
              item.notes
                ? `<div style="font-weight: 600; font-size: 0.85em; font-style: italic; margin-top: 2px; color: #333;">* Note: ${item.notes}</div>`
                : ''
            }
          </td>
        </tr>
      `
      )
      .join('');

    const timeStr = new Date(kot.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = new Date(kot.timestamp).toLocaleDateString();

    return `
      <div class="kot-receipt">
        ${isDuplicate ? '<div class="center bold" style="font-size: 1.1em; margin-bottom: 4px;">*** DUPLICATE KOT ***</div>' : ''}
        
        <div class="center bold double-size" style="${isRunning ? 'background: #000; color: #fff; padding: 4px 6px; border-radius: 4px;' : ''}">
          ${isCancel ? '*** CANCELLED KOT ***' : isRunning ? `*** ADD-ON KOT (ROUND #${kot.batchNumber}) ***` : `KITCHEN TICKET #${kot.batchNumber}`}
        </div>
        
        ${isRunning ? `
        <div class="center bold" style="font-size: 0.95em; margin: 4px 0 2px 0; color: #111;">
          * MERGED ITEMS FOR TABLE ${kot.tableNumber} *
        </div>
        <div class="center" style="font-size: 0.8em; color: #555; margin-bottom: 4px;">
          (Add-on order placed from same device within 1 hour)
        </div>
        ` : ''}

        <div class="divider-double"></div>

        <div style="display: flex; justify-content: space-between; font-size: 0.95em;">
          <span>Order: #${String(kot.orderId || kot.id || '').slice(-6)} ${isRunning ? `(Round #${kot.batchNumber})` : ''}</span>
          <span>${timeStr} | ${dateStr}</span>
        </div>

        <div class="center" style="margin: 8px 0;">
          <div style="font-size: 0.85em; text-transform: uppercase; letter-spacing: 1px;">TABLE NUMBER</div>
          <div class="double-size bold" style="font-size: 26px; padding: 2px 0;">
            ${kot.tableNumber || '1'}
          </div>
        </div>

        <div class="divider-dash"></div>

        <table style="margin-top: 4px;">
          <thead>
            <tr style="border-bottom: 1.5px solid #000;">
              <th class="left" style="padding-bottom: 4px; width: 32%;">QTY</th>
              <th class="left" style="padding-bottom: 4px; width: 68%;">ITEM & NOTES ${isRunning ? '(NEWLY ADDED)' : ''}</th>
            </tr>
          </thead>
          <tbody>
            ${itemRows}
          </tbody>
        </table>

        <div class="divider-double"></div>

        <div class="center bold" style="margin-top: 4px;">
          ${isRunning ? `Add-on Items This Round: ${kot.items.reduce((acc, i) => acc + i.quantity, 0)}` : `Total Items: ${kot.items.reduce((acc, i) => acc + i.quantity, 0)}`}
        </div>
      </div>
    `;
  }

  /**
   * Renders HTML for Customer Bill / Tax Invoice.
   */
  static async renderCustomerBillHtml(
    order: POSOrder,
    restaurantDetails: {
      name: string;
      address?: string;
      phone?: string;
      gstin?: string;
      fssai?: string;
    },
    config: Partial<PrinterConfig> = {},
    isDuplicate = false
  ): Promise<string> {
    const is58mm = config?.paperWidth === '58mm';
    const upiQrDataUrl = config?.upiId
      ? await this.generateUpiQrDataUrl(config.upiId, restaurantDetails.name, order.totalAmount, order.id)
      : null;

    const subtotal = Number(order.subtotal || 0);
    const discount = Number(order.discountAmount || 0);
    const taxAmount = Number(order.taxAmount || 0);
    const exactTotal = Math.round((subtotal - discount + taxAmount) * 100) / 100;
    const floatingPaise = Math.round((exactTotal - Math.floor(exactTotal)) * 100) / 100;
    const defaultRoundOff = floatingPaise > 0 ? -floatingPaise : 0;
    const defaultGrandTotal = Math.floor(exactTotal);
    const finalGrandTotal = order.totalAmount !== undefined && order.totalAmount !== null ? Number(order.totalAmount) : defaultGrandTotal;
    const roundOff = order.roundOff !== undefined && order.roundOff !== null ? Number(order.roundOff) : defaultRoundOff;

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

    // Group items by batchNumber if merged, or render flat if single batch
    let itemRows = '';
    if (isMergedBill) {
      const batchMap = new Map<number, typeof activeBillItems>();
      for (const item of activeBillItems) {
        const bNum = item.batchNumber || 1;
        if (!batchMap.has(bNum)) batchMap.set(bNum, []);
        batchMap.get(bNum)!.push(item);
      }
      const sortedBatches = Array.from(batchMap.keys()).sort((a, b) => a - b);

      itemRows = sortedBatches.map(bNum => {
        const bItems = batchMap.get(bNum)!;
        const bHeader = `
          <tr style="background: #f1f5f9;">
            <td colspan="${is58mm ? 3 : 4}" class="bold" style="padding: 3px 4px; font-size: 0.85em; text-transform: uppercase; border-top: 1px dashed #666; border-bottom: 1px dashed #666;">
              ${bNum === 1 ? '▶ ROUND 1 (INITIAL ORDER)' : `▶ ROUND ${bNum} (ADD-ON ORDER)`}
            </td>
          </tr>
        `;
        const bRows = bItems.map(item => {
          const amt = (item.price * item.quantity).toFixed(2);
          if (is58mm) {
            return `
              <tr>
                <td colspan="3" class="bold" style="padding-top: 3px;">${item.name}</td>
              </tr>
              <tr>
                <td style="width: 30%; font-weight: bold; font-family: monospace;">${item.quantity}×</td>
                <td style="width: 35%; text-align: right; color: #555;">₹${item.price.toFixed(0)}</td>
                <td style="width: 35%; text-align: right;" class="bold">₹${amt}</td>
              </tr>
            `;
          }
          return `
            <tr>
              <td style="width: 48%;" class="bold">${item.name}</td>
              <td style="width: 17%; text-align: center; font-weight: bold; font-family: monospace;">${item.quantity}×</td>
              <td style="width: 15%; text-align: right;">₹${item.price.toFixed(0)}</td>
              <td style="width: 20%; text-align: right;" class="bold">₹${amt}</td>
            </tr>
          `;
        }).join('');
        return bHeader + bRows;
      }).join('');
    } else {
      itemRows = activeBillItems
        .map(item => {
          const amt = (item.price * item.quantity).toFixed(2);
          if (is58mm) {
            return `
              <tr>
                <td colspan="3" class="bold" style="padding-top: 3px;">${item.name}</td>
              </tr>
              <tr>
                <td style="width: 30%; font-weight: bold; font-family: monospace;">${item.quantity}×</td>
                <td style="width: 35%; text-align: right; color: #555;">₹${item.price.toFixed(0)}</td>
                <td style="width: 35%; text-align: right;" class="bold">₹${amt}</td>
              </tr>
            `;
          }
          return `
            <tr>
              <td style="width: 48%;" class="bold">${item.name}</td>
              <td style="width: 17%; text-align: center; font-weight: bold; font-family: monospace;">${item.quantity}×</td>
              <td style="width: 15%; text-align: right;">₹${item.price.toFixed(0)}</td>
              <td style="width: 20%; text-align: right;" class="bold">₹${amt}</td>
            </tr>
          `;
        })
        .join('');
    }

    const timeStr = new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = new Date(order.createdAt).toLocaleDateString();

    const gstin = restaurantDetails.gstin || config?.gstin;
    const fssai = restaurantDetails.fssai || config?.fssai;
    const isTakeaway = order.tableNumber.toLowerCase().includes('takeaway');

    const paymentLabel = order.paymentMode === 'Split'
      ? `SPLIT (${order.splitPayment ? `Cash: ₹${order.splitPayment.cashAmount}, UPI: ₹${order.splitPayment.upiAmount}` : 'Cash + UPI'})`
      : String(order.paymentMode || 'Pending').toUpperCase();

    return `
      <div class="customer-bill">
        ${isDuplicate ? '<div class="center bold" style="font-size: 1.1em; margin-bottom: 4px;">*** DUPLICATE RECEIPT ***</div>' : ''}

        <div class="center">
          <div class="double-size bold">${restaurantDetails.name || 'Hotel POS'}</div>
          ${restaurantDetails.address ? `<div style="font-size: 0.9em; margin-top: 2px;">${restaurantDetails.address}</div>` : ''}
          ${restaurantDetails.phone ? `<div style="font-size: 0.9em;">Ph: ${restaurantDetails.phone}</div>` : ''}
          ${gstin ? `<div style="font-size: 0.85em; margin-top: 2px;">GSTIN: ${gstin}</div>` : ''}
          ${fssai ? `<div style="font-size: 0.85em;">FSSAI: ${fssai}</div>` : ''}
        </div>

        ${isMergedBill ? `
        <div style="border: 1.5px dashed #000; padding: 4px; margin: 6px 0; text-align: center; font-weight: bold; font-size: 0.9em; background: #fafafa;">
          *** MERGED BILL (${totalRounds} ROUNDS / ADD-ONS) ***
          <div style="font-size: 0.8em; font-weight: normal; color: #444; margin-top: 2px;">
            Same-device add-on orders consolidated into unified bill
          </div>
        </div>
        ` : ''}

        <div class="divider-double"></div>

        <div style="font-size: 0.9em;">
          <div style="display: flex; justify-content: space-between;">
            <span>${order.invoiceNo ? `Invoice: #${order.invoiceNo}` : `Order: #${order.id.slice(-6)}`}</span>
            <span>${dateStr} ${timeStr}</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin-top: 2px;">
            <span class="bold">${isTakeaway ? 'TYPE: TAKEAWAY' : `TABLE: ${order.tableNumber}`}</span>
            <span>Pay: ${paymentLabel}</span>
          </div>
          ${isMergedBill ? `
          <div style="display: flex; justify-content: space-between; margin-top: 2px; font-size: 0.85em; color: #333;">
            <span>Rounds: ${totalRounds} (Original + Add-ons)</span>
            <span>${activeBillItems.reduce((acc, i) => acc + i.quantity, 0)} Items Total</span>
          </div>
          ` : ''}
        </div>

        <div class="divider-dash"></div>

        <table>
          <thead>
            <tr style="border-bottom: 1px solid #000; font-size: 0.9em;">
              ${
                is58mm
                  ? '<th class="left">ITEM</th><th style="text-align: right;">RATE</th><th class="right">AMT</th>'
                  : '<th class="left" style="width: 48%;">ITEM</th><th class="center" style="width: 17%;">QTY</th><th class="right" style="width: 15%;">RATE</th><th class="right" style="width: 20%;">AMT</th>'
              }
            </tr>
          </thead>
          <tbody>
            ${itemRows}
          </tbody>
        </table>

        <div class="divider-dash"></div>

        <div style="font-size: 0.95em;">
          <div style="display: flex; justify-content: space-between; padding: 1px 0;">
            <span>Subtotal:</span>
            <span>₹${subtotal.toFixed(2)}</span>
          </div>
          ${
            discount > 0
              ? `<div style="display: flex; justify-content: space-between; padding: 1px 0;">
                  <span>Discount:</span>
                  <span>-₹${discount.toFixed(2)}</span>
                </div>`
              : ''
          }
          ${
            taxAmount > 0
              ? `
              <div style="display: flex; justify-content: space-between; padding: 1px 0; font-weight: bold;">
                <span>GST (5%):</span>
                <span>+₹${taxAmount.toFixed(2)}</span>
              </div>
              <div style="display: flex; justify-content: space-between; padding: 0 0 1px 8px; font-size: 0.85em; color: #444;">
                <span>• CGST (2.5%):</span>
                <span>₹${(taxAmount / 2).toFixed(2)}</span>
              </div>
              <div style="display: flex; justify-content: space-between; padding: 0 0 1px 8px; font-size: 0.85em; color: #444;">
                <span>• SGST (2.5%):</span>
                <span>₹${(taxAmount / 2).toFixed(2)}</span>
              </div>
              `
              : ''
          }
          ${
            roundOff !== 0
              ? `<div style="display: flex; justify-content: space-between; padding: 1px 0; font-weight: 600; color: #222;">
                  <span>${roundOff < 0 ? 'Less: Round Off' : 'Add: Round Off'}:</span>
                  <span>${roundOff < 0 ? `-₹${Math.abs(roundOff).toFixed(2)}` : `+₹${roundOff.toFixed(2)}`}</span>
                </div>`
              : `<div style="display: flex; justify-content: space-between; padding: 1px 0; font-size: 0.85em; color: #666;">
                  <span>Round Off:</span>
                  <span>₹0.00</span>
                </div>`
          }
        </div>

        <div class="divider-double"></div>

        <div style="display: flex; justify-content: space-between; align-items: center; margin: 4px 0;">
          <span class="bold" style="font-size: 1.15em;">GRAND TOTAL:</span>
          <span class="double-size bold">₹${finalGrandTotal.toFixed(2)}</span>
        </div>

        ${
          order.paymentMode === 'Split' && order.splitPayment
            ? `
          <div style="font-size: 0.9em; padding: 3px 0; border-top: 1px dashed #666; margin-top: 2px;">
            <div style="display: flex; justify-content: space-between; color: #222;">
              <span>• Tendered Cash:</span>
              <span class="bold">₹${Number(order.splitPayment.cashAmount || 0).toFixed(2)}</span>
            </div>
            <div style="display: flex; justify-content: space-between; color: #222;">
              <span>• Tendered UPI:</span>
              <span class="bold">₹${Number(order.splitPayment.upiAmount || 0).toFixed(2)}</span>
            </div>
          </div>
        `
            : ''
        }

        <div class="divider-dash"></div>

        ${
          upiQrDataUrl
            ? `
          <div class="qr-container center">
            <div style="font-size: 0.85em; font-weight: bold; margin-bottom: 2px;">SCAN & PAY VIA UPI</div>
            <img src="${upiQrDataUrl}" alt="UPI QR Code" />
            <div style="font-size: 0.8em; margin-top: 2px;">UPI: ${config.upiId}</div>
          </div>
          <div class="divider-dash"></div>
        `
            : ''
        }

        <div class="divider-dash"></div>

        <div class="center" style="margin: 8px 0;">
          <div style="font-size: 1.2em; letter-spacing: 3px; font-weight: bold;">&#9733; &#9733; &#9733; &#9733; &#9733;</div>
          <div style="font-size: 0.9em; font-weight: bold; margin-top: 3px; text-transform: uppercase;">Please Rate Us 5 Stars!</div>
          <div style="font-size: 0.78em; color: #444; margin-top: 1px;">We love serving you! Leave us a review</div>
        </div>

        <div class="divider-dash"></div>

        <div class="center" style="margin-top: 6px; font-size: 0.9em;">
          ${config.footerMessage || 'Thank you for dining with us! Visit again.'}
        </div>
      </div>
    `;
  }

  /**
   * Renders HTML for Daily Closing Z-Report.
   */
  static renderZReportHtml(
    report: DailySalesReport,
    restaurantName: string,
    paperWidth: PaperWidth = '80mm'
  ): string {
    return `
      <div class="z-report">
        <div class="center">
          <div class="double-size bold">DAILY SALES REPORT</div>
          <div class="bold" style="margin-top: 2px;">${restaurantName || 'Hotel POS'}</div>
          <div style="font-size: 0.9em;">Date: ${report.date}</div>
        </div>

        <div class="divider-double"></div>

        <div style="font-size: 0.95em;">
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>Total Bills Settled:</span>
            <span class="bold">${report.totalOrders}</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>Dine-In Orders:</span>
            <span>${report.dineInOrders}</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>Takeaway Orders:</span>
            <span>${report.takeawayOrders}</span>
          </div>
        </div>

        <div class="divider-dash"></div>

        <div class="bold" style="margin-bottom: 4px;">PAYMENT MODE BREAKDOWN</div>
        <div style="font-size: 0.95em;">
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>Cash:</span>
            <span class="bold">₹${report.cashRevenue.toFixed(2)}</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>UPI / Online:</span>
            <span class="bold">₹${report.upiRevenue.toFixed(2)}</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>Card:</span>
            <span class="bold">₹${report.cardRevenue.toFixed(2)}</span>
          </div>
        </div>

        <div class="divider-dash"></div>

        <div style="font-size: 0.95em;">
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>Discounts Given:</span>
            <span>₹${report.totalDiscount.toFixed(2)}</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>Taxes Collected:</span>
            <span>₹${report.totalTax.toFixed(2)}</span>
          </div>
        </div>

        <div class="divider-double"></div>

        <div style="display: flex; justify-content: space-between; align-items: center; margin: 6px 0;">
          <span class="bold" style="font-size: 1.15em;">NET SALES:</span>
          <span class="double-size bold">₹${report.totalRevenue.toFixed(2)}</span>
        </div>

        <div class="divider-double"></div>

        <div class="center" style="font-size: 0.85em; margin-top: 6px;">
          Generated on ${new Date().toLocaleString()}
        </div>
      </div>
    `;
  }
}
