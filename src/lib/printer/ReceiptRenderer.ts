import QRCode from 'qrcode';
import { POSOrder, KOTBatch, DailySalesReport, PaperWidth, PrinterConfig } from './types';
import { RESTAURANT_LOGO_THERMAL_BASE64, RESTAURANT_LOGO_THERMAL_URL } from '@/lib/restaurantLogo';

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
        width: 360,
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
    const is58mm = paperWidth === '58mm';
    const isRunning = kot.type === 'RUNNING' || kot.batchNumber > 1 || Boolean(kot.isAddon);
    const isCancel = kot.type === 'CANCEL';
    const isTakeaway = String(kot.tableNumber || '').toLowerCase().includes('takeaway') || Boolean(kot.tokenNumber);

    const itemRows = kot.items
      .map(
        item => {
          const cleanNotes = item.notes && !item.notes.includes('Grand Opening') && !item.notes.includes('Buy 2 Get 1') && !item.notes.includes('FREE PROMO')
            ? item.notes
            : undefined;
          const isCombo = Boolean(item.isCombo || (item.comboItems && item.comboItems.length > 0));
          return `
        <tr style="border-bottom: 1px dashed #000000;">
          <td style="width: 22%; vertical-align: middle; padding: 3px 0; text-align: center;">
            <span style="display: inline-block; font-size: ${is58mm ? '13px' : '15px'}; font-weight: 900; border: 1.5px solid #000000; color: #000000; padding: 1px 4px; border-radius: 3px; font-variant-numeric: tabular-nums; line-height: 1.1; min-width: 26px; text-align: center;">
              ${escapeHtml(item.quantity)}×
            </span>
          </td>
          <td style="width: 78%; vertical-align: middle; padding: 3px 0 3px 6px; color: #000000;">
            <div style="font-size: ${is58mm ? '12px' : '13.5px'}; font-weight: 900; line-height: 1.2; word-break: break-word;">
              ${escapeHtml(item.name)}
              ${isCombo ? `<span style="display: inline-block; font-size: ${is58mm ? '9px' : '10px'}; font-weight: 900; background: #000000; color: #ffffff; padding: 1px 4px; border-radius: 2px; margin-left: 4px; vertical-align: middle;">[COMBO]</span>` : ''}
              ${(item.isPromoFree || String(item.name || '').includes('(FREE PROMO)')) ? `<span style="display: inline-block; font-size: ${is58mm ? '9px' : '10px'}; font-weight: 900; background: #000000; color: #ffffff; padding: 1px 4px; border-radius: 2px; margin-left: 4px; vertical-align: middle;">★ FREE OFFER</span>` : ''}
            </div>
            ${item.comboItems && item.comboItems.length > 0 ? `
              <div style="font-size: ${is58mm ? '9px' : '10.5px'}; font-weight: 700; color: #000000; margin-top: 2px; padding: 2px 4px; background: #f8fafc; border-left: 2px solid #000000; border-radius: 2px;">
                ${item.comboItems.map(ci => `<div>+ ${(Number(ci.quantity) || 1) * item.quantity}× ${escapeHtml(ci.name)}${ci.portion ? ` (${escapeHtml(ci.portion)})` : ''}</div>`).join('')}
              </div>
            ` : ''}
            ${cleanNotes
            ? `<div style="font-weight: 800; font-size: ${is58mm ? '9px' : '10px'}; margin-top: 1.5px; padding: 1px 4px; border: 1px solid #000000; border-radius: 2px; display: inline-block; background: #ffffff;">
                    NOTE: ${escapeHtml(cleanNotes)}
                  </div>`
            : ''
          }
          </td>
        </tr>
      `;
        }
      )
      .join('');

    const timeStr = new Date(kot.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = new Date(kot.timestamp).toLocaleDateString();

    return `
      <div class="kot-receipt" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; -webkit-font-smoothing: antialiased; color: #000000; line-height: 1.25; padding: 0 2px; box-sizing: border-box;">
        ${kot.isCatchUp || (kot.elapsedMinutes && kot.elapsedMinutes >= 3) ? `
        <div style="border: 1.5px solid #000000; border-radius: 3px; padding: 2px 4px; margin-bottom: 3px; font-weight: 900; background: #ffffff; text-align: center; font-size: ${is58mm ? '9px' : '10px'}; line-height: 1.2;">
          *** OFFLINE CATCH-UP (${kot.elapsedMinutes || Math.max(1, Math.round((Date.now() - kot.timestamp) / 60000))}M AGO) - VERIFY BEFORE COOKING ***
        </div>` : ''}
        ${isDuplicate ? `<div class="center bold" style="font-size: ${is58mm ? '11px' : '12px'}; margin-bottom: 2px; letter-spacing: 0.5px;">*** DUPLICATE KOT ***</div>` : ''}
        ${kot.kitchenStation === 'Tandoor' ? `
        <div class="center bold" style="background: #000000; color: #ffffff; padding: 2px 4px; border-radius: 3px; margin-bottom: 3px; font-size: ${is58mm ? '11px' : '12.5px'}; letter-spacing: 1px; text-transform: uppercase;">
          *** TANDOOR KITCHEN ***
        </div>
        ` : kot.kitchenStation === 'Normal' ? `
        <div class="center bold" style="background: #000000; color: #ffffff; padding: 2px 4px; border-radius: 3px; margin-bottom: 3px; font-size: ${is58mm ? '11px' : '12.5px'}; letter-spacing: 1px; text-transform: uppercase;">
          *** NORMAL KITCHEN ***
        </div>
        ` : ''}
        <div class="center bold" style="font-size: ${is58mm ? '13px' : '14.5px'}; font-weight: 900; letter-spacing: 0.5px; text-transform: uppercase; margin: 2px 0; ${isRunning ? 'background: #000000; color: #ffffff; padding: 2px 4px; border-radius: 3px;' : ''}">
          ${isCancel ? '*** CANCELLED KOT ***' : isRunning ? `ADD-ON KOT (ROUND #${escapeHtml(String(kot.batchNumber))})` : `KITCHEN TICKET #${escapeHtml(String(kot.batchNumber))}`}
        </div>
        
        ${isRunning ? `
        <div class="center bold" style="font-size: ${is58mm ? '9px' : '10px'}; margin: 1px 0; color: #000000;">
          * MERGED FOR TABLE ${escapeHtml(kot.tableNumber)} (Within 1 hr) *
        </div>
        ` : ''}

        <div style="border-top: 1.5px solid #000000; margin: 3px 0;"></div>

        <!-- Order ID, Time & Server -->
        <div style="font-size: ${is58mm ? '9.5px' : '10.5px'}; font-weight: 700; line-height: 1.3; margin: 2px 0;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span>Order / Inv: <strong>#${escapeHtml(kot.invoiceNo || kot.orderId || kot.id || 'N/A')}</strong> ${isRunning ? `(R#${escapeHtml(String(kot.batchNumber))})` : ''}</span>
            <span>${timeStr} &bull; ${dateStr}</span>
          </div>
          ${kot.waiterName ? `
          <div style="margin-top: 1px; font-size: 0.95em; text-transform: uppercase;">
            Server / Waiter: <strong>${escapeHtml(kot.waiterName)}</strong>
          </div>
          ` : ''}
          ${kot.customerPhone ? `
          <div style="margin-top: 1px; font-size: 0.95em;">
            Phone: <strong>${escapeHtml(kot.customerPhone)}</strong>
          </div>
          ` : ''}
          ${kot.notes ? `
          <div style="margin-top: 2px; font-size: 0.9em; font-weight: 800; border: 1px dashed #000000; padding: 2px 4px; border-radius: 2px;">
            Order Note: ${escapeHtml(kot.notes)}
          </div>
          ` : ''}
        </div>

        <!-- Compact Table & High-Contrast Guest Box -->
        <div style="border: 1.5px solid #000000; border-radius: 4px; padding: 3px 4px; margin: 3px 0; text-align: center; background: #ffffff;">
          <div style="font-size: ${is58mm ? '8px' : '9px'}; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #000000;">
            ${isTakeaway ? 'TAKEAWAY ORDER' : 'DINE-IN TABLE'}
          </div>
          ${isTakeaway ? `
          <div style="font-size: ${is58mm ? '13px' : '15px'}; font-weight: 800; line-height: 1.15; padding: 1px 0; color: #000000; letter-spacing: 0.5px;">
            ${kot.tokenNumber ? `TOKEN ${String(kot.tokenNumber).startsWith('#') ? escapeHtml(String(kot.tokenNumber)) : `#${escapeHtml(String(kot.tokenNumber))}`}` : (kot.tableNumber && kot.tableNumber.toLowerCase() !== 'takeaway' ? escapeHtml(kot.tableNumber).toUpperCase() : 'TAKEAWAY')}
          </div>
          ${(kot.tableNumber && kot.tableNumber.toLowerCase().includes('table')) ? `
          <div style="font-size: ${is58mm ? '9.5px' : '11px'}; font-weight: 900; background: #000000; color: #ffffff; padding: 1px 4px; border-radius: 2px; margin-top: 2px; letter-spacing: 0.5px;">
            *** PARCEL FOR ${escapeHtml(kot.tableNumber).toUpperCase()} ***
          </div>
          ` : ''}
          ` : `
          <div style="font-size: ${is58mm ? '14px' : '16px'}; font-weight: 800; line-height: 1.15; padding: 1px 0; color: #000000; letter-spacing: 0.5px;">
            TABLE ${escapeHtml(kot.tableNumber || '1')}
          </div>
          `}
          ${kot.customerName ? `
          <div style="margin-top: 2px; font-size: ${is58mm ? '10.5px' : '11.5px'}; font-weight: 800; border-top: 1px solid #000000; padding-top: 2px; color: #000000; letter-spacing: 0.3px; text-transform: uppercase;">
            GUEST / CLIENT: <strong>${escapeHtml(kot.customerName)}</strong>
          </div>
          ` : ''}
        </div>

        <table style="width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 3px;">
          <thead>
            <tr style="border-top: 1.5px solid #000000; border-bottom: 1.5px solid #000000; font-size: ${is58mm ? '10px' : '11px'}; font-weight: 900; color: #000000;">
              <th style="width: 22%; text-align: center; padding: 3px 0;">QTY</th>
              <th style="width: 78%; text-align: left; padding: 3px 0 3px 6px;">ITEM ${isRunning ? '(NEW)' : ''}</th>
            </tr>
          </thead>
          <tbody>
            ${itemRows}
          </tbody>
        </table>

        <div style="border-top: 1.5px solid #000000; border-bottom: 1.5px solid #000000; padding: 3px 0; margin-top: 3px;">
          <div style="display: flex; justify-content: space-between; align-items: center; font-size: ${is58mm ? '11px' : '12px'}; font-weight: 900;">
            <span>${isRunning ? 'Add-on Items This Round:' : 'TOTAL ITEMS:'}</span>
            <span style="font-size: ${is58mm ? '13px' : '15px'}; font-weight: 900; font-variant-numeric: tabular-nums; border: 1.5px solid #000000; padding: 1px 6px; border-radius: 3px;">
              ${kot.items.reduce((acc, i) => acc + (Number(i.quantity) || 1), 0)}
            </span>
          </div>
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
      tagline?: string;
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

    const discount = Number(order.discountAmount || 0);
    const isTaxExempt = order.taxAmount === 0 && order.taxRatePercent === 0;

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

    // Consolidate bill items so identical dishes appear as a single row with combined quantity
    const consolidatedMap = new Map<string, {
      id?: any;
      name: string;
      quantity: number;
      price: number;
      isAddon?: boolean;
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
        if (item.isAddon || (item.batchNumber && item.batchNumber > 1)) existing.isAddon = true;
        if (item.isPromoFree) existing.isPromoFree = true;
        if (item.isCombo) existing.isCombo = true;
      } else {
        consolidatedMap.set(key, {
          id: item.id,
          name: item.name,
          quantity: Number(item.quantity) || 1,
          price: Number(item.price) || 0,
          isAddon: Boolean(item.isAddon || (item.batchNumber && item.batchNumber > 1)),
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

    // GST Inclusive Pricing (5%): calculate base rate & base amount excluding GST
    const computedBaseSubtotal = consolidatedBillItems.reduce((acc, item) => {
      const menuP = Number(item.price) || 0;
      const bRate = isTaxExempt ? menuP : Math.round((menuP / 1.05) * 100) / 100;
      return acc + Math.round((bRate * item.quantity) * 100) / 100;
    }, 0);

    const menuItemsSum = consolidatedBillItems.reduce((acc, item) => acc + ((Number(item.price) || 0) * item.quantity), 0);
    const netOrderSum = Math.max(0, menuItemsSum - discount);
    const packingCharge = (order.packingCharge !== undefined && order.packingCharge !== null)
      ? Number(order.packingCharge)
      : (String(order.tableNumber || '').toLowerCase().includes('takeaway') || order.orderType === 'Takeaway'
        ? (netOrderSum > 500 ? Math.round((netOrderSum * 0.05) * 100) / 100 : 0)
        : 0);

    const expectedGrandTotal = Math.max(0, Math.round((menuItemsSum - discount + packingCharge) * 100) / 100);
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

    // Default Round-Off is ₹0.00
    const roundOff = (order.roundOff !== undefined && order.roundOff !== null) ? Number(order.roundOff) : 0;

    // Render item rows: Columns arranged in exact order: 1. Rate, 2. Quantity, 3. Amount
    // Modern uncluttered layout with generous whitespace and strictly right-aligned numerical columns
    const itemRows = consolidatedBillItems
      .map(item => {
        const menuP = Number(item.price) || 0;
        const isPromo = Boolean(item.isPromoFree || menuP === 0 || String(item.name || '').includes('(FREE PROMO)'));
        const isCombo = Boolean(item.isCombo || (item.comboItems && item.comboItems.length > 0));
        const baseRate = isTaxExempt ? menuP : Math.round((menuP / 1.05) * 100) / 100;
        const baseAmt = Math.round((baseRate * item.quantity) * 100) / 100;

        if (is58mm) {
          return `
            <tr style="border: none;">
              <td colspan="3" style="font-size: 10px; font-weight: 700; padding: 3px 0 1px 0; word-break: break-word; color: #000000; line-height: 1.25;">
                ${escapeHtml(item.name)} ${isPromo ? '<span style="font-size: 9px; font-weight: 900; background: #000; color: #fff; padding: 0 3px; border-radius: 2px;">FREE</span>' : ''}${isCombo ? '<span style="font-size: 8.5px; font-weight: 900; background: #000; color: #fff; padding: 0 3px; border-radius: 2px; margin-left: 3px;">COMBO</span>' : ''}
                ${isCombo && item.comboItems && item.comboItems.length > 0 ? `
                  <div style="font-size: 8px; font-weight: 600; color: #333333; margin-top: 1px;">
                    Inc: ${item.comboItems.map(c => `${c.quantity}× ${escapeHtml(c.name)}`).join(', ')}
                  </div>
                ` : ''}
              </td>
            </tr>
            <tr style="border: none;">
              <td style="width: 32%; text-align: right; padding: 0 0 3px 0; font-size: 10px; font-weight: 700; font-variant-numeric: tabular-nums; color: #000000;">${isPromo ? '0.00' : baseRate.toFixed(2)}</td>
              <td style="width: 28%; text-align: right; font-weight: 700; font-size: 10px; padding: 0 0 3px 0; font-variant-numeric: tabular-nums; color: #000000;">${escapeHtml(item.quantity)}×</td>
              <td style="width: 40%; text-align: right; padding: 0 1px 3px 0; font-size: 10.5px; font-weight: 800; font-variant-numeric: tabular-nums; color: #000000;" class="bold">${isPromo ? 'FREE' : baseAmt.toFixed(2)}</td>
            </tr>
          `;
        }
        return `
          <tr style="border: none;">
            <td style="width: 46%; text-align: left; padding: 4px 2px 4px 0; font-size: 10.5px; font-weight: 700; word-break: break-word; line-height: 1.25; color: #000000;">
              ${escapeHtml(item.name)} ${isPromo ? '<span style="font-size: 9px; font-weight: 900; background: #000; color: #fff; padding: 1px 3px; border-radius: 2px; margin-left: 3px;">FREE</span>' : ''}${isCombo ? '<span style="font-size: 8.5px; font-weight: 900; background: #000; color: #fff; padding: 1px 3px; border-radius: 2px; margin-left: 3px;">COMBO</span>' : ''}
              ${isCombo && item.comboItems && item.comboItems.length > 0 ? `
                <div style="font-size: 8.5px; font-weight: 600; color: #333333; margin-top: 1px;">
                  Includes: ${item.comboItems.map(c => `${c.quantity}× ${escapeHtml(c.name)}`).join(', ')}
                </div>
              ` : ''}
            </td>
            <td style="width: 18%; text-align: right; padding: 4px 2px 4px 0; font-size: 10.5px; font-weight: 700; font-variant-numeric: tabular-nums; color: #000000;">${isPromo ? '0.00' : baseRate.toFixed(2)}</td>
            <td style="width: 14%; text-align: right; padding: 4px 2px 4px 0; font-size: 10.5px; font-weight: 700; font-variant-numeric: tabular-nums; color: #000000;">${escapeHtml(item.quantity)}×</td>
            <td style="width: 22%; text-align: right; padding: 4px 1px 4px 0; font-size: 11px; font-weight: 800; font-variant-numeric: tabular-nums; color: #000000;" class="bold">${isPromo ? 'FREE' : baseAmt.toFixed(2)}</td>
          </tr>
        `;
      })
      .join('');

    const timeStr = new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = new Date(order.createdAt).toLocaleDateString();

    const gstin = restaurantDetails.gstin || config?.gstin;
    const fssai = restaurantDetails.fssai || config?.fssai;
    const isTakeaway = String(order.tableNumber || '').toLowerCase().includes('takeaway') || order.orderType === 'Takeaway';

    const paymentLabel = order.paymentMode === 'Split'
      ? `SPLIT (${order.splitPayment ? `Cash: ${order.splitPayment.cashAmount}, UPI: ${order.splitPayment.upiAmount}` : 'Cash + UPI'})`
      : String(order.paymentMode || 'Pending').toUpperCase();

    const isPaid = order.status === 'Completed' || (order.paymentMode && String(order.paymentMode).toLowerCase() !== 'pending');
    const tagline = restaurantDetails.tagline || (restaurantDetails as any)?.tagline || config?.headerMessage || 'Delighting Our Guest With The True Taste Of Biryani';

    return `
      <div class="customer-bill" style="font-size: ${is58mm ? '10px' : '11px'}; line-height: 1.25; color: #000000; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; -webkit-font-smoothing: antialiased; padding: 0 2px; box-sizing: border-box;">
        <div class="center" style="margin-bottom: 3px;">
          <!-- Restaurant Logo (Black & White for Thermal Bill) -->
          <div style="margin-bottom: 3px; display: flex; justify-content: center; align-items: center;">
            <img
              src="${RESTAURANT_LOGO_THERMAL_BASE64 || RESTAURANT_LOGO_THERMAL_URL}"
              alt="Restaurant Logo"
              style="max-height: ${is58mm ? '44px' : '56px'}; max-width: ${is58mm ? '130px' : '175px'}; height: auto; width: auto; object-fit: contain; display: block; margin: 0 auto; image-rendering: -webkit-optimize-contrast; image-rendering: crisp-edges; image-rendering: pixelated;"
            />
          </div>
          <!-- Restaurant Name -->
          <div class="bold" style="margin: 2px 0 1px 0; font-size: ${is58mm ? '16px' : '18px'}; font-weight: 900; letter-spacing: 0.5px; text-transform: uppercase; color: #000000; line-height: 1.15;">
            ${escapeHtml(restaurantDetails.name || 'Hotel POS')}
          </div>
          <!-- Tagline -->
          <div style="font-size: ${is58mm ? '9.5px' : '10px'}; font-weight: 600; font-style: italic; letter-spacing: 0.1px; color: #000000; margin: 1px 0 3px 0; line-height: 1.2;">
            "${escapeHtml(tagline)}"
          </div>

          <!-- Address -->
          ${restaurantDetails.address ? `<div style="font-size: ${is58mm ? '9px' : '10px'}; font-weight: 600; color: #000000; margin: 1px 0; line-height: 1.2;">${escapeHtml(restaurantDetails.address)}</div>` : ''}

          <!-- Phone -->
          ${restaurantDetails.phone ? `<div style="font-size: ${is58mm ? '9.5px' : '10.5px'}; font-weight: 700; color: #000000; margin: 1px 0; line-height: 1.2;">Ph: ${escapeHtml(restaurantDetails.phone)}</div>` : ''}

          <!-- GSTIN & FSSAI -->
          ${(gstin || fssai) ? `<div style="font-size: ${is58mm ? '9px' : '10px'}; font-weight: 700; color: #000000; margin: 1px 0; line-height: 1.2;">${gstin ? `GSTIN: ${escapeHtml(gstin)}` : ''}${gstin && fssai ? ' &bull; ' : ''}${fssai ? `FSSAI: ${escapeHtml(fssai)}` : ''}</div>` : ''}

          <!-- Solid line divider above TAX INVOICE -->
          <div style="border-top: 1px solid #000000; margin: 4px 0 3px 0;"></div>

          <!-- Tax Invoice Title -->
          <div style="margin: 2px 0; font-size: ${is58mm ? '11px' : '12px'}; font-weight: 900; letter-spacing: 1.2px; text-transform: uppercase; color: #000000;">
            ${isDuplicate ? '*** DUPLICATE TAX INVOICE ***' : 'TAX INVOICE'}
          </div>

          <!-- Solid line divider below TAX INVOICE -->
          <div style="border-top: 1px solid #000000; margin: 3px 0 4px 0;"></div>
        </div>

        ${isMergedBill ? `
        <div style="text-align: center; font-size: 0.85em; font-weight: 800; background: #ffffff; padding: 2px 4px; margin: 2px 0; border: 1px solid #000000; border-radius: 3px;">
          [Merged Bill: ${escapeHtml(totalRounds)} Rounds &bull; ${totalBillQuantity} Items]
        </div>
        ` : ''}

        <div style="font-size: ${is58mm ? '10px' : '10.5px'}; font-weight: 700; color: #000000; line-height: 1.3; margin-bottom: 4px;">
          <div style="display: flex; justify-content: space-between;">
            <span class="bold">${order.invoiceNo ? `Invoice: #${escapeHtml(order.invoiceNo)}` : `Bill: Running`}</span>
            <span>${dateStr} ${timeStr}</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin-top: 1px;">
            <span class="bold">${isTakeaway ? (order.tokenNumber ? `TYPE: TAKEAWAY (#${escapeHtml(String(order.tokenNumber))})` : (order.tableNumber && order.tableNumber.toLowerCase() !== 'takeaway' ? escapeHtml(order.tableNumber).toUpperCase() : 'TYPE: TAKEAWAY')) : `TABLE: ${escapeHtml(order.tableNumber)}`}</span>
            ${order.waiterName ? `<span>Waiter: <strong>${escapeHtml(order.waiterName)}</strong></span>` : ''}
          </div>
          ${order.customerName && order.customerName.toLowerCase() !== 'guest' ? `
          <div style="display: flex; justify-content: space-between; margin-top: 1px; font-size: 0.95em; color: #000000;">
            <span>Customer: ${escapeHtml(order.customerName)}</span>
          </div>
          ` : ''}
        </div>

        <table style="width: 100%; border-collapse: collapse; table-layout: fixed;">
          <thead>
            <tr style="border-top: 1.5px solid #000000; border-bottom: 1.5px solid #000000; font-size: ${is58mm ? '10px' : '11px'}; font-weight: 900; color: #000000;">
              ${is58mm
        ? '<th class="right" style="width: 32%; text-align: right; padding: 4px 0; font-weight: 900;">RATE</th><th class="right" style="width: 28%; text-align: right; padding: 4px 0; font-weight: 900;">QTY</th><th class="right" style="width: 40%; text-align: right; padding: 4px 1px 4px 0; font-weight: 900;">AMOUNT</th>'
        : '<th class="left" style="width: 46%; text-align: left; padding: 4px 0; font-weight: 900;">ITEM</th><th class="right" style="width: 18%; text-align: right; padding: 4px 2px 4px 0; font-weight: 900;">RATE</th><th class="right" style="width: 14%; text-align: right; padding: 4px 2px 4px 0; font-weight: 900;">QTY</th><th class="right" style="width: 22%; text-align: right; padding: 4px 1px 4px 0; font-weight: 900;">AMOUNT</th>'
      }
            </tr>
          </thead>
          <tbody>
            ${itemRows}
          </tbody>
        </table>

        <div style="border-top: 1px solid #000000; margin-top: 4px; padding-top: 4px;"></div>

        <div style="font-size: ${is58mm ? '10px' : '10.5px'}; font-weight: 700; color: #000000; padding-right: 1px; line-height: 1.35;">
          <div style="display: flex; justify-content: space-between; align-items: center; padding: 2px 0;">
            <span>Subtotal:</span>
            <span style="text-align: right; font-variant-numeric: tabular-nums;">₹${subtotal.toFixed(2)}</span>
          </div>
          ${discount > 0
        ? `<div style="display: flex; justify-content: space-between; align-items: center; padding: 2px 0;">
                  <span>Discount:</span>
                  <span style="text-align: right; font-variant-numeric: tabular-nums;">-₹${discount.toFixed(2)}</span>
                </div>`
        : ''
      }
          ${packingCharge > 0
        ? `<div style="display: flex; justify-content: space-between; align-items: center; padding: 2px 0; font-weight: 800; color: #000000;">
                  <span>Takeaway Packing (5%):</span>
                  <span style="text-align: right; font-variant-numeric: tabular-nums;">+₹${packingCharge.toFixed(2)}</span>
                </div>`
        : ''
      }
          ${taxAmount > 0
        ? `
              <div style="display: flex; justify-content: space-between; align-items: center; padding: 2px 0; font-weight: 800; color: #000000;">
                <span>GST (5%):</span>
                <span style="text-align: right; font-variant-numeric: tabular-nums;">+₹${taxAmount.toFixed(2)}</span>
              </div>
              <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.5px 0 1px 12px; font-size: 0.92em; font-weight: 600; color: #000000;">
                <span>CGST (2.5%):</span>
                <span style="text-align: right; font-variant-numeric: tabular-nums;">₹${(taxAmount / 2).toFixed(2)}</span>
              </div>
              <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.5px 0 1px 12px; font-size: 0.92em; font-weight: 600; color: #000000;">
                <span>SGST (2.5%):</span>
                <span style="text-align: right; font-variant-numeric: tabular-nums;">₹${(taxAmount / 2).toFixed(2)}</span>
              </div>
              `
        : ''
      }
          <div style="display: flex; justify-content: space-between; align-items: center; padding: 2px 0;">
            <span>${roundOff < 0 ? 'Less: Round Off:' : roundOff > 0 ? 'Add: Round Off:' : 'Round Off:'}</span>
            <span style="text-align: right; font-variant-numeric: tabular-nums;">${roundOff === 0 ? '₹0.00' : (roundOff < 0 ? `-₹${Math.abs(roundOff).toFixed(2)}` : `+₹${roundOff.toFixed(2)}`)}</span>
          </div>
        </div>

        <div style="border-top: 2px solid #000000; border-bottom: 2px solid #000000; padding: 6px 0; margin: 7px 0;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span class="bold" style="font-size: ${is58mm ? '13px' : '15px'}; font-weight: 900; letter-spacing: 0.5px; color: #000000;">NET TOTAL:</span>
            <span class="bold" style="font-size: ${is58mm ? '18px' : '21px'}; font-weight: 900; text-align: right; font-variant-numeric: tabular-nums; color: #000000;">₹${finalGrandTotal.toFixed(2)}</span>
          </div>
        </div>

        ${(order as any).promotion?.promoDiscount > 0
        ? `
          <div style="margin: 5px 0; padding: 4px; border: 1.5px dashed #000000; border-radius: 4px; text-align: center; color: #000000;">
            <div style="font-size: ${is58mm ? '10px' : '11px'}; font-weight: 900; letter-spacing: 0.5px;">
              YOU SAVED ₹${Number((order as any).promotion.promoDiscount).toFixed(2)}!
            </div>
            <div style="font-size: ${is58mm ? '8.5px' : '9.5px'}; font-weight: 700;">
              Grand Opening Offer: Buy 2 Get 1 Free Applied
            </div>
          </div>
          `
        : ''
      }

        ${totalComboSavings > 0
        ? `
          <div style="margin: 5px 0; padding: 4px; border: 1.5px dashed #000000; border-radius: 4px; text-align: center; color: #000000;">
            <div style="font-size: ${is58mm ? '10px' : '11px'}; font-weight: 900; letter-spacing: 0.5px;">
              COMBO SAVINGS: ₹${totalComboSavings.toFixed(2)}!
            </div>
            <div style="font-size: ${is58mm ? '8.5px' : '9.5px'}; font-weight: 700;">
              Special Bundled Value Meal Pricing Applied
            </div>
          </div>
          `
        : ''
      }

        ${order.paymentMode === 'Split' && order.splitPayment
        ? `
          <div style="font-size: 0.9em; padding: 3px 0; border-bottom: 1px solid #000000; margin-bottom: 4px;">
            <div style="display: flex; justify-content: space-between; padding: 1px 0;">
              <span>• Cash Paid:</span>
              <span style="font-weight: 800; text-align: right; font-variant-numeric: tabular-nums;">₹${Number(order.splitPayment.cashAmount || 0).toFixed(2)}</span>
            </div>
            <div style="display: flex; justify-content: space-between; padding: 1px 0;">
              <span>• UPI Paid:</span>
              <span style="font-weight: 800; text-align: right; font-variant-numeric: tabular-nums;">₹${Number(order.splitPayment.upiAmount || 0).toFixed(2)}</span>
            </div>
          </div>
        `
        : ''
      }

        ${upiQrDataUrl
        ? `
          <div class="qr-container center" style="margin: 6px auto; text-align: center; border: none; padding: 0;">
            <div style="font-size: ${is58mm ? '10px' : '11px'}; font-weight: 900; letter-spacing: 0.8px; text-transform: uppercase; margin-bottom: 5px; color: #000000;">
              ${isSplitPayment ? `UPI SHARE: ₹${targetUpiAmount.toFixed(2)}` : 'SCAN & PAY WITH ANY UPI APP'}
            </div>
            <div style="display: inline-block; background: #ffffff; padding: 4px; border: 1.5px solid #000000; border-radius: 4px; margin: 0 auto;">
              <img
                src="${upiQrDataUrl}"
                alt="UPI QR Code"
                style="width: ${is58mm ? '112px' : '136px'}; height: ${is58mm ? '112px' : '136px'}; margin: 0 auto; display: block; border: none; outline: none; image-rendering: -webkit-optimize-contrast; image-rendering: crisp-edges; image-rendering: pixelated;"
              />
            </div>
            <div style="font-size: ${is58mm ? '9px' : '9.5px'}; font-weight: 700; color: #000000; margin-top: 5px; letter-spacing: 0.3px; line-height: 1.2;">
              Google Pay &bull; PhonePe &bull; Paytm &bull; BHIM
            </div>
            <div style="font-size: ${is58mm ? '8.5px' : '9px'}; font-weight: 700; margin-top: 2px; color: #000000;">
              UPI ID: ${escapeHtml(config.upiId)}
            </div>
          </div>
          <div style="border-top: 1px solid #000000; margin: 6px 0 4px 0;"></div>
        `
        : ''
      }

        <div class="center" style="margin-top: 5px; font-size: ${is58mm ? '9px' : '10px'}; font-weight: 700; color: #000000;">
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

        ${report.cashDrawer ? `
          <div class="divider-dash"></div>
          <div class="bold" style="margin-bottom: 4px; font-size: 0.95em;">CASH DRAWER RECONCILIATION</div>
          <div style="font-size: 0.95em;">
            <div style="display: flex; justify-content: space-between; padding: 2px 0;">
              <span>Opening Float:</span>
              <span class="bold">₹${report.cashDrawer.openingFloat.toFixed(2)}</span>
            </div>
            <div style="display: flex; justify-content: space-between; padding: 2px 0;">
              <span>(+) Cash Sales:</span>
              <span class="bold">₹${report.cashDrawer.cashSales.toFixed(2)}</span>
            </div>
            ${report.cashDrawer.cashExpenses > 0 ? `
              <div style="display: flex; justify-content: space-between; padding: 2px 0; color: #b91c1c;">
                <span>(-) Cash Expenses:</span>
                <span class="bold">-₹${report.cashDrawer.cashExpenses.toFixed(2)}</span>
              </div>
            ` : ''}
            <div style="display: flex; justify-content: space-between; padding: 2px 0; font-weight: 700;">
              <span>Expected in Drawer:</span>
              <span>₹${report.cashDrawer.expectedCash.toFixed(2)}</span>
            </div>
            <div style="display: flex; justify-content: space-between; padding: 2px 0; font-weight: 700;">
              <span>Actual Counted Cash:</span>
              <span>₹${report.cashDrawer.actualCash.toFixed(2)}</span>
            </div>
            <div style="display: flex; justify-content: space-between; padding: 3px 0; font-weight: 800; border-top: 1px dashed #000; margin-top: 2px;">
              <span>Cash Discrepancy:</span>
              <span class="${report.cashDrawer.variance < 0 ? 'color: #b91c1c;' : ''}">
                ${report.cashDrawer.variance === 0 ? '₹0.00 (BALANCED)' : (report.cashDrawer.variance > 0 ? `+₹${report.cashDrawer.variance.toFixed(2)} (OVER)` : `-₹${Math.abs(report.cashDrawer.variance).toFixed(2)} (SHORT)`)}
              </span>
            </div>
            ${report.cashDrawer.notes ? `
              <div style="font-size: 0.85em; color: #4b5563; margin-top: 2px; font-style: italic;">
                Note: ${escapeHtml(report.cashDrawer.notes)}
              </div>
            ` : ''}
          </div>
        ` : ''}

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
