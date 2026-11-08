import QRCode from 'qrcode';
import { POSOrder, KOTBatch, DailySalesReport, PaperWidth, PrinterConfig } from './types';

function escapeHtml(unsafe: any): string {
  if (unsafe === null || unsafe === undefined) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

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
      )}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Order-${orderId}`)}`;

      return await QRCode.toDataURL(upiUrl, {
        width: 400,
        margin: 2,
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
        <tr style="border-bottom: 1.5px dashed #000000;">
          <td style="width: 32%; vertical-align: middle; padding: 5px 0;">
            <span style="display: inline-block; font-size: 1.4em; font-weight: 900; border: 2.5px solid #000000; color: #000000; padding: 2px 8px; border-radius: 4px; font-family: monospace; letter-spacing: 0.5px;">
              ${escapeHtml(item.quantity)}×
            </span>
          </td>
          <td style="width: 68%; font-weight: 900; font-size: 1.15em; vertical-align: middle; padding: 5px 0; color: #000000;">
            ${escapeHtml(item.name)}
            ${
              item.notes
                ? `<div style="font-weight: 600; font-size: 0.85em; font-style: italic; margin-top: 2px; color: #000000;">* Note: ${escapeHtml(item.notes)}</div>`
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
        ${kot.isCatchUp || (kot.elapsedMinutes && kot.elapsedMinutes >= 3) ? `
        <div style="border: 2px dashed #000; padding: 4px; margin-bottom: 6px; font-weight: 900; background: #ffffff; text-align: center;">
          *** OFFLINE CATCH-UP TICKET ***<br/>
          PLACED: ${kot.elapsedMinutes || Math.max(1, Math.round((Date.now() - kot.timestamp) / 60000))}M AGO<br/>
          VERIFY BEFORE COOKING
        </div>` : ''}
        ${isDuplicate ? '<div class="center bold" style="font-size: 1.1em; margin-bottom: 4px;">*** DUPLICATE KOT ***</div>' : ''}
        ${kot.kitchenStation === 'Tandoor' ? `
        <div class="center bold" style="background: #000; color: #fff; padding: 4px 6px; border-radius: 4px; margin-bottom: 6px; font-size: 1.15em; letter-spacing: 1.5px;">
          *** TANDOOR KITCHEN ***
        </div>
        ` : kot.kitchenStation === 'Normal' ? `
        <div class="center bold" style="background: #000; color: #fff; padding: 4px 6px; border-radius: 4px; margin-bottom: 6px; font-size: 1.15em; letter-spacing: 1.5px;">
          *** NORMAL KITCHEN ***
        </div>
        ` : ''}
        <div class="center bold double-size" style="${isRunning ? 'background: #000; color: #fff; padding: 4px 6px; border-radius: 4px;' : ''}">
          ${isCancel ? '*** CANCELLED KOT ***' : isRunning ? `*** ADD-ON KOT (ROUND #${escapeHtml(kot.batchNumber)}) ***` : `KITCHEN TICKET #${escapeHtml(kot.batchNumber)}`}
        </div>
        
        ${isRunning ? `
        <div class="center bold" style="font-size: 0.95em; margin: 4px 0 2px 0; color: #111;">
          * MERGED ITEMS FOR TABLE ${escapeHtml(kot.tableNumber)} *
        </div>
        <div class="center" style="font-size: 0.8em; color: #000000; margin-bottom: 4px;">
          (Add-on order placed from same device within 1 hour)
        </div>
        ` : ''}

        <div class="divider-double"></div>

        <div style="display: flex; justify-content: space-between; font-size: 0.95em;">
          <span>Order ID: <strong>${escapeHtml(kot.orderId || kot.id || 'N/A')}</strong> ${isRunning ? `(Round #${escapeHtml(kot.batchNumber)})` : ''}</span>
          <span>${timeStr} | ${dateStr}</span>
        </div>
        ${kot.waiterName ? `
        <div style="font-size: 0.9em; font-weight: 800; margin-top: 2px; text-transform: uppercase;">
          Waiter: <strong>${escapeHtml(kot.waiterName)}</strong>
        </div>
        ` : ''}

        <div class="center" style="margin: 8px 0;">
          <div style="font-size: 0.85em; text-transform: uppercase; letter-spacing: 1px;">TABLE NUMBER</div>
          <div class="double-size bold" style="font-size: 32px; font-weight: 900; padding: 3px 0;">
            ${escapeHtml(kot.tableNumber || '1')}
          </div>
        </div>

        <div class="divider-dash"></div>

        <table style="margin-top: 4px;">
          <thead>
            <tr style="border-bottom: 2px solid #000000;">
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
    const isSplitPayment = order.paymentMode === 'Split' || Boolean(order.splitPayment && Number(order.splitPayment.upiAmount) > 0);
    const splitUpiVal = isSplitPayment && order.splitPayment ? Number(order.splitPayment.upiAmount || 0) : null;
    const targetUpiAmount = splitUpiVal !== null ? splitUpiVal : Number(order.totalAmount || 0);

    const upiQrDataUrl = (config?.upiId && targetUpiAmount > 0)
      ? await this.generateUpiQrDataUrl(config.upiId, restaurantDetails.name, targetUpiAmount, order.id)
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

    // Consolidate bill items so identical dishes appear as a single row with combined quantity
    const consolidatedMap = new Map<string, { id?: any; name: string; quantity: number; price: number; isAddon?: boolean }>();
    for (const item of activeBillItems) {
      const key = `${item.id !== undefined ? item.id : ''}_${(item.name || '').toLowerCase().trim()}_${item.price}`;
      const existing = consolidatedMap.get(key);
      if (existing) {
        existing.quantity += (Number(item.quantity) || 1);
        if (item.isAddon || (item.batchNumber && item.batchNumber > 1)) existing.isAddon = true;
      } else {
        consolidatedMap.set(key, {
          id: item.id,
          name: item.name,
          quantity: Number(item.quantity) || 1,
          price: Number(item.price) || 0,
          isAddon: Boolean(item.isAddon || (item.batchNumber && item.batchNumber > 1)),
        });
      }
    }
    const consolidatedBillItems = Array.from(consolidatedMap.values());
    const totalBillQuantity = consolidatedBillItems.reduce((acc, i) => acc + i.quantity, 0);

    const itemRows = consolidatedBillItems
      .map(item => {
        const amt = (item.price * item.quantity).toFixed(2);
        if (is58mm) {
          return `
            <tr>
              <td colspan="3" class="bold" style="padding-top: 3px;">${escapeHtml(item.name)}</td>
            </tr>
            <tr>
              <td style="width: 30%; font-weight: bold; font-family: monospace;">${escapeHtml(item.quantity)}×</td>
              <td style="width: 35%; text-align: right; color: #000000;">₹${item.price.toFixed(0)}</td>
              <td style="width: 35%; text-align: right;" class="bold">₹${amt}</td>
            </tr>
          `;
        }
        return `
          <tr>
            <td style="width: 48%;" class="bold">${escapeHtml(item.name)}</td>
            <td style="width: 17%; text-align: center; font-weight: bold; font-family: monospace;">${escapeHtml(item.quantity)}×</td>
            <td style="width: 15%; text-align: right;">₹${item.price.toFixed(0)}</td>
            <td style="width: 20%; text-align: right;" class="bold">₹${amt}</td>
          </tr>
        `;
      })
      .join('');

    const timeStr = new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = new Date(order.createdAt).toLocaleDateString();

    const gstin = restaurantDetails.gstin || config?.gstin;
    const fssai = restaurantDetails.fssai || config?.fssai;
    const isTakeaway = String(order.tableNumber || '').toLowerCase().includes('takeaway');

    const paymentLabel = order.paymentMode === 'Split'
      ? `SPLIT (${order.splitPayment ? `Cash: ₹${order.splitPayment.cashAmount}, UPI: ₹${order.splitPayment.upiAmount}` : 'Cash + UPI'})`
      : String(order.paymentMode || 'Pending').toUpperCase();

    const isPaid = order.status === 'Completed' || (order.paymentMode && String(order.paymentMode).toLowerCase() !== 'pending');

    return `
      <div class="customer-bill" style="font-size: ${is58mm ? '12px' : '13px'}; line-height: 1.26; color: #000000; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif, monospace;">
        <div class="center" style="margin-bottom: 2px;">
          <div class="bold" style="font-size: 1.05em; font-weight: 900; letter-spacing: 1px; border: 1.5px solid #000000; display: inline-block; padding: 2px 8px; border-radius: 3px; color: #000000;">${isDuplicate ? '*** DUPLICATE TAX INVOICE ***' : 'TAX INVOICE'}</div>
          <div class="double-size bold" style="margin-top: 3px; font-size: ${is58mm ? '18px' : '22px'}; font-weight: 900; letter-spacing: 0.5px; text-transform: uppercase; color: #000000;">${escapeHtml(restaurantDetails.name || 'Hotel POS')}</div>
          ${restaurantDetails.address ? `<div style="font-size: 0.9em; font-weight: 700; margin-top: 2px; color: #000000;">${escapeHtml(restaurantDetails.address)}</div>` : ''}
          <div style="font-size: 0.85em; font-weight: 800; display: flex; justify-content: center; gap: 8px; flex-wrap: wrap; margin-top: 2px; color: #000000;">
            ${restaurantDetails.phone ? `<span>Ph: ${escapeHtml(restaurantDetails.phone)}</span>` : ''}
            ${gstin ? `<span>GSTIN: <strong>${escapeHtml(gstin)}</strong></span>` : ''}
            ${fssai ? `<span>FSSAI: ${escapeHtml(fssai)}</span>` : ''}
          </div>
        </div>

        ${isMergedBill ? `
        <div style="text-align: center; font-size: 0.8em; font-weight: bold; background: #ffffff; padding: 1px 4px; margin: 2px 0; border: 1.5px dashed #000000;">
          [Merged Bill: ${escapeHtml(totalRounds)} Rounds &bull; ${totalBillQuantity} Items]
        </div>
        ` : ''}

        <div class="divider-dash"></div>

        <div style="font-size: 0.92em; font-weight: 800; color: #000000;">
          <div style="display: flex; justify-content: space-between;">
            <span class="bold">${order.invoiceNo ? `Invoice: #${escapeHtml(order.invoiceNo)}` : `Bill: Running`}</span>
            <span>${dateStr} ${timeStr}</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin-top: 1px;">
            <span class="bold">${isTakeaway ? (order.tokenNumber ? `TYPE: TAKEAWAY (TOKEN #${escapeHtml(String(order.tokenNumber))})` : (order.tableNumber && order.tableNumber.toLowerCase() !== 'takeaway' ? escapeHtml(order.tableNumber).toUpperCase() : 'TYPE: TAKEAWAY')) : `TABLE: ${escapeHtml(order.tableNumber)}`}</span>
            ${order.waiterName ? `<span>Waiter: <strong>${escapeHtml(order.waiterName)}</strong></span>` : ''}
          </div>
          ${order.customerName && order.customerName.toLowerCase() !== 'guest' ? `
          <div style="display: flex; justify-content: space-between; margin-top: 1px; font-size: 0.88em; color: #000000;">
            <span>Customer: ${escapeHtml(order.customerName)}</span>
          </div>
          ` : ''}
        </div>

        <div class="divider-dash"></div>

        <table style="width: 100%; border-collapse: collapse;">
          <thead>
            <tr style="border-top: 1.5px solid #000000; border-bottom: 1.5px solid #000000; font-size: 0.92em; font-weight: 900; color: #000000;">
              ${
                is58mm
                  ? '<th class="left">ITEM</th><th style="text-align: right;">RATE</th><th class="right">AMT</th>'
                  : '<th class="left" style="width: 50%;">ITEM</th><th class="center" style="width: 15%;">QTY</th><th class="right" style="width: 15%;">RATE</th><th class="right" style="width: 20%;">AMT</th>'
              }
            </tr>
          </thead>
          <tbody>
            ${itemRows}
          </tbody>
        </table>

        <div class="divider-dash"></div>

        <div style="font-size: 0.92em; font-weight: 800; color: #000000;">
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
              <div style="display: flex; justify-content: space-between; padding: 0 0 1px 8px; font-size: 0.82em; color: #000000;">
                <span>• CGST (2.5%):</span>
                <span>₹${(taxAmount / 2).toFixed(2)}</span>
              </div>
              <div style="display: flex; justify-content: space-between; padding: 0 0 1px 8px; font-size: 0.82em; color: #000000;">
                <span>• SGST (2.5%):</span>
                <span>₹${(taxAmount / 2).toFixed(2)}</span>
              </div>
              `
              : ''
          }
          ${
            roundOff !== 0
              ? `<div style="display: flex; justify-content: space-between; padding: 1px 0; font-weight: 600;">
                  <span>${roundOff < 0 ? 'Less: Round Off' : 'Add: Round Off'}:</span>
                  <span>${roundOff < 0 ? `-₹${Math.abs(roundOff).toFixed(2)}` : `+₹${roundOff.toFixed(2)}`}</span>
                </div>`
              : ''
          }
        </div>

        <div class="divider-double"></div>

        <div style="display: flex; justify-content: space-between; align-items: center; margin: 3px 0;">
          <span class="bold" style="font-size: ${is58mm ? '1.15em' : '1.3em'}; font-weight: 900; color: #000000;">NET TOTAL:</span>
          <span class="double-size bold" style="font-size: ${is58mm ? '20px' : '24px'}; font-weight: 900; color: #000000;">₹${finalGrandTotal.toFixed(2)}</span>
        </div>

        ${
          order.paymentMode === 'Split' && order.splitPayment
            ? `
          <div style="font-size: 0.85em; padding: 2px 0; border-top: 1.5px dashed #000000; margin-top: 2px;">
            <div style="display: flex; justify-content: space-between;">
              <span>• Cash Paid:</span>
              <span class="bold">₹${Number(order.splitPayment.cashAmount || 0).toFixed(2)}</span>
            </div>
            <div style="display: flex; justify-content: space-between;">
              <span>• UPI Paid:</span>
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
          <div class="qr-container center" style="margin: 6px auto; padding: 6px 4px; border: 1.5px dashed #000000; border-radius: 4px; text-align: center; max-width: ${is58mm ? '210px' : '250px'};">
            <div style="font-size: 13px; font-weight: 900; letter-spacing: 0.5px; text-transform: uppercase; margin-bottom: 2px; color: #000000;">
              ${isSplitPayment ? `UPI SHARE: ₹${targetUpiAmount.toFixed(2)}` : 'SCAN & PAY VIA UPI'}
            </div>
            <div style="font-size: 10px; font-weight: 700; color: #000000; margin-bottom: 4px;">
              (Google Pay, PhonePe, Paytm, BHIM & all UPI)
            </div>
            <div style="background: #ffffff; padding: 4px; display: inline-block; border-radius: 4px; border: 1.5px solid #000000;">
              <img
                src="${upiQrDataUrl}"
                alt="UPI QR Code"
                style="width: ${is58mm ? '145px' : '185px'}; height: ${is58mm ? '145px' : '185px'}; margin: 0 auto; display: block; image-rendering: -webkit-optimize-contrast; image-rendering: crisp-edges; image-rendering: pixelated;"
              />
            </div>
            <div style="font-size: 14px; font-weight: 900; margin-top: 4px; color: #000000;">
              AMOUNT: ₹${targetUpiAmount.toFixed(2)}
            </div>
            <div style="font-size: 11px; font-weight: 800; margin-top: 2px; color: #000000;">
              UPI ID: ${escapeHtml(config.upiId)}
            </div>
          </div>
          <div class="divider-dash"></div>
        `
            : ''
        }

        <div class="center" style="margin-top: 4px; font-size: 0.85em;">
          ${escapeHtml(config.footerMessage || 'Thank you! Visit again.')}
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
          <div class="bold" style="margin-top: 2px;">${escapeHtml(restaurantName || 'Hotel POS')}</div>
          <div style="font-size: 0.92em; font-weight: 800; color: #000000;">Date: ${escapeHtml(report.date)}</div>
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
