import QRCode from 'qrcode';
import { POSOrder, KOTBatch, DailySalesReport, PaperWidth, PrinterConfig } from './types';
import {
  calculateBillAmounts,
  isQrDineInOrder,
  resolveBillDocumentTitle,
  resolveTaxComponentLines,
} from './TextFormatter';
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

function formatShortOrderRef(id?: string | null): string {
  const s = String(id || '').trim();
  if (!s) return 'N/A';
  if (s.length <= 14) return s;
  return s.slice(-8);
}

function formatKotNumber(batchNumber?: number): string {
  const n = Math.max(1, Number(batchNumber) || 1);
  return String(n).padStart(2, '0');
}

function normalizeTokenDisplay(token?: string | number | null): string {
  if (token === null || token === undefined || String(token).trim() === '') return '';
  const raw = String(token).trim();
  return raw.startsWith('#') ? raw : `#${raw}`;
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
    if (!upiId || !(amount > 0)) return null;
    try {
      const upiUrl = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(
        restaurantName || 'FlowPOS'
      )}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Order-${orderId}`)}`;

      return await QRCode.toDataURL(upiUrl, {
        width: 320,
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
   * Ultra-compact KOT HTML (No printed station labels, no QTY/ITEM header, max 2 separators).
   */
  static renderKOTHtml(kot: KOTBatch, isDuplicate = false, paperWidth: PaperWidth = '80mm'): string {
    const is58mm = paperWidth === '58mm';
    const isCancel = kot.type === 'CANCEL';
    const isAddon = kot.type === 'ADDON' || kot.type === 'RUNNING' || (Number(kot.batchNumber) || 1) > 1 || Boolean(kot.isAddon);
    const isTakeaway = String(kot.tableNumber || '').toLowerCase().includes('takeaway') || Boolean(kot.tokenNumber);
    const isQrDineIn = !isTakeaway && isQrDineInOrder(kot);

    const statusParts: string[] = [];
    if (isCancel) statusParts.push('CANCELLED');
    else if (isAddon) statusParts.push('ADD-ON');
    else statusParts.push('NEW');
    if (isDuplicate) statusParts.push('REPRINT');
    const statusLabel = statusParts.join(' • ');

    const timeStr = new Date(kot.timestamp || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const kotNumStr = formatKotNumber(kot.batchNumber);
    const orderRef = formatShortOrderRef(kot.orderId);
    const tokenDisplay = normalizeTokenDisplay(kot.tokenNumber);

    const itemRows = (kot.items || [])
      .map((item) => {
        const cleanNotes =
          item.notes &&
          !item.notes.includes('Grand Opening') &&
          !item.notes.includes('Buy 2 Get 1') &&
          !item.notes.includes('FREE PROMO')
            ? item.notes
            : undefined;
        const isCombo = Boolean(item.isCombo || (item.comboItems && item.comboItems.length > 0));
        const qty = Number(item.quantity) || 1;
        const prefix = isCancel ? `${qty}x CANCEL: ` : `${qty}x `;

        return `
          <div style="padding: 2px 0; font-size: ${is58mm ? '12px' : '13px'}; font-weight: 800; line-height: 1.2; color: #000000; word-break: break-word;">
            <span>${escapeHtml(prefix)}${escapeHtml(item.name)}</span>${isCombo ? ' <span>[COMBO]</span>' : ''}
            ${item.comboItems && item.comboItems.length > 0
              ? `<div style="font-size: ${is58mm ? '9.5px' : '10.5px'}; font-weight: 700; padding-left: 10px; line-height: 1.15;">${item.comboItems
                  .map((ci) => `+ ${(Number(ci.quantity) || 1) * qty}x ${escapeHtml(ci.name)}${ci.portion ? ` (${escapeHtml(ci.portion)})` : ''}`)
                  .join(' | ')}</div>`
              : ''}
            ${cleanNotes ? `<div style="font-size: ${is58mm ? '9.5px' : '10.5px'}; font-weight: 700; padding-left: 10px; line-height: 1.15;">Note: ${escapeHtml(cleanNotes)}</div>` : ''}
          </div>
        `;
      })
      .join('');

    const ticketTotalQty = (kot.items || []).reduce((acc, i) => acc + (Number(i.quantity) || 1), 0);

    return `
      <div class="kot-receipt" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #000000; line-height: 1.2; padding: 0 2px; box-sizing: border-box;">
        ${kot.isCatchUp || (kot.elapsedMinutes && kot.elapsedMinutes >= 3)
          ? `<div style="font-size: ${is58mm ? '9.5px' : '10px'}; font-weight: 900; text-align: center; margin-bottom: 2px;">OFFLINE CATCH-UP (${kot.elapsedMinutes || Math.max(1, Math.round((Date.now() - kot.timestamp) / 60000))}M AGO)</div>`
          : ''}

        <!-- Header Line 1: KOT # & Type + Time -->
        <div style="display: flex; justify-content: space-between; align-items: baseline; font-size: ${is58mm ? '12px' : '13px'}; font-weight: 900; color: #000000;">
          <span>KOT #${escapeHtml(kotNumStr)} &bull; ${escapeHtml(statusLabel)}</span>
          <span style="font-size: ${is58mm ? '10px' : '11px'}; font-weight: 700;">${escapeHtml(timeStr)}</span>
        </div>

        <!-- Header Line 2: Prominent Token (Takeaway) OR Table/Sub-table (+ QR ORDER) + Order Ref -->
        ${isTakeaway
          ? `
            <div style="display: flex; justify-content: space-between; align-items: baseline; margin-top: 2px; color: #000000;">
              <span style="font-size: ${is58mm ? '14px' : '16px'}; font-weight: 900; letter-spacing: 0.3px;">${tokenDisplay ? `TOKEN ${escapeHtml(tokenDisplay)}` : 'TAKEAWAY'}</span>
              <span style="font-size: ${is58mm ? '9.5px' : '10.5px'}; font-weight: 700;">Ord #${escapeHtml(orderRef)}</span>
            </div>
          `
          : `
            <div style="display: flex; justify-content: space-between; align-items: baseline; margin-top: 2px; font-size: ${is58mm ? '11.5px' : '12.5px'}; font-weight: 900; color: #000000;">
              <span>TABLE ${escapeHtml(kot.tableNumber || '1')}${isQrDineIn ? ' &bull; QR ORDER' : ''}</span>
              <span style="font-size: ${is58mm ? '9.5px' : '10.5px'}; font-weight: 700;">Ord #${escapeHtml(orderRef)}${kot.waiterName ? ` | ${escapeHtml(kot.waiterName)}` : ''}</span>
            </div>
          `}

        ${(isCancel && kot.cancelReason) ? `<div style="font-size: ${is58mm ? '9.5px' : '10.5px'}; font-weight: 800; margin-top: 1px;">Reason: ${escapeHtml(kot.cancelReason)}</div>` : ''}
        ${kot.notes ? `<div style="font-size: ${is58mm ? '9.5px' : '10.5px'}; font-weight: 800; margin-top: 1px;">Note: ${escapeHtml(kot.notes)}</div>` : ''}

        <!-- Separator 1 -->
        <div style="border-top: 1.5px solid #000000; margin: 3px 0;"></div>

        <!-- Item Rows (No QTY/ITEM headings) -->
        <div>${itemRows}</div>

        <!-- Separator 2 -->
        <div style="border-top: 1.5px solid #000000; margin: 3px 0 2px 0;"></div>

        <div style="display: flex; justify-content: space-between; align-items: center; font-size: ${is58mm ? '11px' : '12px'}; font-weight: 900; color: #000000;">
          <span>Total Items:</span>
          <span>${ticketTotalQty}</span>
        </div>
        ${isDuplicate ? `<div style="font-size: ${is58mm ? '9.5px' : '10px'}; font-weight: 900; text-align: center; margin-top: 2px;">REPRINT - DO NOT DUPLICATE PREP</div>` : ''}
      </div>
    `;
  }

  /**
   * Compact Customer Bill / Tax Invoice HTML (Max 3 separators, no Payment Mode line, strict UPI QR rules).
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
    const isTakeaway = String(order.tableNumber || '').toLowerCase().includes('takeaway') || order.orderType === 'Takeaway';
    const isQrDineIn = !isTakeaway && isQrDineInOrder(order);

    const activeBillItems = [...(order.items || [])].filter((item) => !item.isVoided);

    if (order.promotion && Number(order.promotion.freeQuantity) > 0) {
      const hasPromoItem = activeBillItems.some(
        (it) => it.isPromoFree || String(it.name || '').includes('(FREE PROMO)')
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
          } as any);
        }
      }
    }

    const consolidatedMap = new Map<string, {
      id?: any;
      name: string;
      quantity: number;
      price: number;
      isPromoFree?: boolean;
      isCombo?: boolean;
      comboItems?: Array<{ name: string; quantity: number; portion?: string }>;
    }>();

    for (const item of activeBillItems) {
      const key = `${item.id !== undefined ? item.id : ''}_${(item.name || '').toLowerCase().trim()}_${item.price}`;
      const existing = consolidatedMap.get(key);
      if (existing) {
        existing.quantity += Number(item.quantity) || 1;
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
          comboItems: item.comboItems,
        });
      }
    }

    const consolidatedBillItems = Array.from(consolidatedMap.values());
    const taxRegime = order.taxRegime || config.taxRegime;
    const taxRatePercent = order.taxRatePercent ?? config.taxRatePercent ?? 5;

    const {
      isTaxExempt,
      subtotal,
      discount,
      packingCharge,
      taxableAmount,
      taxAmount,
      finalGrandTotal,
      roundOff,
    } = calculateBillAmounts(
      { ...order, taxRatePercent: taxRegime === 'composition' || taxRegime === 'unregistered' ? 0 : taxRatePercent },
      consolidatedBillItems
    );

    const gstin = restaurantDetails.gstin !== undefined ? String(restaurantDetails.gstin).trim() : String(config?.gstin || '').trim();
    const fssai = restaurantDetails.fssai !== undefined ? String(restaurantDetails.fssai).trim() : String(config?.fssai || '').trim();

    // Strict UPI QR Rule:
    // - UPI selected -> full QR
    // - Split selected -> QR only for splitPayment.upiAmount > 0
    // - Cash, Card, or Pending alone -> NEVER print QR
    const payMode = String(order.paymentMode || 'Pending');
    const isUpiSelected = payMode === 'UPI';
    const isSplitSelected = payMode === 'Split';
    const splitUpiAmount = isSplitSelected && order.splitPayment ? Number(order.splitPayment.upiAmount || 0) : 0;
    const shouldPrintUpiQr = Boolean(config?.upiId) && (
      (isUpiSelected && finalGrandTotal > 0) ||
      (isSplitSelected && splitUpiAmount > 0)
    );
    const targetUpiAmount = isSplitSelected ? splitUpiAmount : finalGrandTotal;
    const upiQrDataUrl = shouldPrintUpiQr && config.upiId
      ? await this.generateUpiQrDataUrl(config.upiId, restaurantDetails.name, targetUpiAmount, order.id)
      : null;

    const itemRows = consolidatedBillItems
      .map((item) => {
        const menuPrice = Number(item.price) || 0;
        const isPromo = Boolean(item.isPromoFree || String(item.name || '').includes('(FREE PROMO)'));
        const divisor = isTaxExempt ? 1 : 1 + taxRatePercent / 100;
        const baseRate = isTaxExempt ? menuPrice : Math.round((menuPrice / divisor) * 100) / 100;
        const baseAmt = Math.round(baseRate * item.quantity * 100) / 100;
        const isCombo = Boolean(item.isCombo || (item.comboItems && item.comboItems.length > 0));

        if (is58mm) {
          return `
            <tr>
              <td colspan="3" style="text-align: left; padding: 2px 0 0 0; font-size: 10.5px; font-weight: 700; word-break: break-word; line-height: 1.15; color: #000000;">
                ${escapeHtml(item.name)}${isPromo ? ' [FREE]' : ''}${isCombo ? ' [COMBO]' : ''}
              </td>
            </tr>
            <tr>
              <td style="width: 34%; text-align: right; padding: 0 2px 2px 0; font-size: 10px; font-weight: 700; font-variant-numeric: tabular-nums; color: #000000;">${isPromo ? '0.00' : baseRate.toFixed(2)}</td>
              <td style="width: 24%; text-align: right; padding: 0 2px 2px 0; font-size: 10px; font-weight: 700; font-variant-numeric: tabular-nums; color: #000000;">${escapeHtml(item.quantity)}x</td>
              <td style="width: 42%; text-align: right; padding: 0 0 2px 0; font-size: 10.5px; font-weight: 800; font-variant-numeric: tabular-nums; color: #000000;">${isPromo ? 'FREE' : baseAmt.toFixed(2)}</td>
            </tr>
          `;
        }
        return `
          <tr>
            <td style="width: 46%; text-align: left; padding: 2px 2px 2px 0; font-size: 10.5px; font-weight: 700; word-break: break-word; line-height: 1.15; color: #000000;">
              ${escapeHtml(item.name)}${isPromo ? ' [FREE]' : ''}${isCombo ? ' [COMBO]' : ''}
            </td>
            <td style="width: 18%; text-align: right; padding: 2px 2px 2px 0; font-size: 10.5px; font-weight: 700; font-variant-numeric: tabular-nums; color: #000000;">${isPromo ? '0.00' : baseRate.toFixed(2)}</td>
            <td style="width: 14%; text-align: right; padding: 2px 2px 2px 0; font-size: 10.5px; font-weight: 700; font-variant-numeric: tabular-nums; color: #000000;">${escapeHtml(item.quantity)}x</td>
            <td style="width: 22%; text-align: right; padding: 2px 0; font-size: 10.5px; font-weight: 800; font-variant-numeric: tabular-nums; color: #000000;">${isPromo ? 'FREE' : baseAmt.toFixed(2)}</td>
          </tr>
        `;
      })
      .join('');

    const dt = new Date(order.createdAt || Date.now());
    const timeStr = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: '2-digit' });
    const orderRef = formatShortOrderRef(order.id);
    const tokenDisplay = normalizeTokenDisplay(order.tokenNumber);
    const docTitle = resolveBillDocumentTitle({ gstin, taxRegime, taxAmount, isDuplicate });
    const taxLines = resolveTaxComponentLines({ taxRegime, taxRatePercent, taxAmount });
    const showSac = Boolean(order.printSacOnBill ?? config.printSacOnBill);
    const sacCode = String(order.sacCode || config.sacCode || '996331').trim();

    const locationLine = isTakeaway
      ? (tokenDisplay ? `TOKEN ${escapeHtml(tokenDisplay)}` : 'TAKEAWAY')
      : `Table: ${escapeHtml(order.tableNumber || '1')}${isQrDineIn ? ' &bull; QR ORDER' : ''}`;

    return `
      <div class="customer-bill" style="font-size: ${is58mm ? '10px' : '10.5px'}; line-height: 1.2; color: #000000; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; padding: 0 2px; box-sizing: border-box;">
        <div class="center" style="margin-bottom: 2px;">
          <img
            src="${RESTAURANT_LOGO_THERMAL_BASE64 || RESTAURANT_LOGO_THERMAL_URL}"
            alt="Logo"
            style="max-height: ${is58mm ? '28px' : '34px'}; max-width: ${is58mm ? '96px' : '120px'}; height: auto; width: auto; object-fit: contain; display: block; margin: 0 auto 2px auto;"
          />
          <div style="font-size: ${is58mm ? '14px' : '16px'}; font-weight: 900; letter-spacing: 0.4px; text-transform: uppercase; color: #000000; line-height: 1.1;">
            ${escapeHtml(restaurantDetails.name || 'FlowPOS')}
          </div>
          ${(restaurantDetails.address || restaurantDetails.phone)
            ? `<div style="font-size: ${is58mm ? '9px' : '9.5px'}; font-weight: 700; color: #000000; margin-top: 1px; line-height: 1.15;">${restaurantDetails.address ? escapeHtml(restaurantDetails.address) : ''}${restaurantDetails.address && restaurantDetails.phone ? ' | ' : ''}${restaurantDetails.phone ? `Ph: ${escapeHtml(restaurantDetails.phone)}` : ''}</div>`
            : ''}
          ${(gstin || fssai)
            ? `<div style="font-size: ${is58mm ? '9px' : '9.5px'}; font-weight: 700; color: #000000; margin-top: 1px; line-height: 1.15;">${gstin ? `GSTIN: ${escapeHtml(gstin)}` : ''}${gstin && fssai ? ' | ' : ''}${fssai ? `FSSAI: ${escapeHtml(fssai)}` : ''}</div>`
            : ''}
          <div style="margin: 3px 0 2px 0; font-size: ${is58mm ? '11px' : '12px'}; font-weight: 900; letter-spacing: 0.8px; text-transform: uppercase; color: #000000;">
            ${escapeHtml(docTitle)}${showSac ? ` (SAC: ${escapeHtml(sacCode)})` : ''}
          </div>
        </div>

        <!-- Separator 1 -->
        <div style="border-top: 1.5px solid #000000; margin: 2px 0 3px 0;"></div>

        <div style="font-size: ${is58mm ? '9.5px' : '10px'}; font-weight: 700; color: #000000; line-height: 1.25; margin-bottom: 3px;">
          <div style="display: flex; justify-content: space-between;">
            <span>${order.invoiceNo ? `Inv: #${escapeHtml(order.invoiceNo)}` : 'Running Bill'}</span>
            <span>${escapeHtml(dateStr)} ${escapeHtml(timeStr)}</span>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span>Ord: #${escapeHtml(orderRef)}</span>
            <span>${locationLine}${!isQrDineIn && order.waiterName ? ` | ${escapeHtml(order.waiterName)}` : ''}</span>
          </div>
        </div>

        <table style="width: 100%; border-collapse: collapse; table-layout: fixed;">
          <thead>
            <tr style="font-size: ${is58mm ? '9.5px' : '10px'}; font-weight: 900; color: #000000;">
              ${is58mm
                ? '<th style="width: 34%; text-align: right; padding: 2px 2px 2px 0;">RATE</th><th style="width: 24%; text-align: right; padding: 2px 2px 2px 0;">QTY</th><th style="width: 42%; text-align: right; padding: 2px 0;">AMOUNT</th>'
                : '<th style="width: 46%; text-align: left; padding: 2px 0;">ITEM</th><th style="width: 18%; text-align: right; padding: 2px 2px 2px 0;">RATE</th><th style="width: 14%; text-align: right; padding: 2px 2px 2px 0;">QTY</th><th style="width: 22%; text-align: right; padding: 2px 0;">AMOUNT</th>'}
            </tr>
          </thead>
          <tbody>
            ${itemRows}
          </tbody>
        </table>

        <!-- Separator 2 -->
        <div style="border-top: 1px solid #000000; margin: 3px 0;"></div>

        <div style="font-size: ${is58mm ? '10px' : '10.5px'}; font-weight: 700; color: #000000; line-height: 1.25;">
          <div style="display: flex; justify-content: space-between;">
            <span>${taxLines.length > 0 ? 'Taxable Value:' : 'Subtotal:'}</span>
            <span style="font-variant-numeric: tabular-nums;">₹${(taxLines.length > 0 ? taxableAmount : subtotal).toFixed(2)}</span>
          </div>
          ${discount > 0
            ? `<div style="display: flex; justify-content: space-between;"><span>Discount:</span><span style="font-variant-numeric: tabular-nums;">-₹${discount.toFixed(2)}</span></div>`
            : ''}
          ${packingCharge > 0
            ? `<div style="display: flex; justify-content: space-between;"><span>Packing Charge:</span><span style="font-variant-numeric: tabular-nums;">+₹${packingCharge.toFixed(2)}</span></div>`
            : ''}
          ${taxLines
            .map(
              (tl) => `<div style="display: flex; justify-content: space-between;"><span>${escapeHtml(tl.label)}:</span><span style="font-variant-numeric: tabular-nums;">₹${tl.amount.toFixed(2)}</span></div>`
            )
            .join('')}
          ${roundOff !== 0
            ? `<div style="display: flex; justify-content: space-between;"><span>Round Off:</span><span style="font-variant-numeric: tabular-nums;">${roundOff < 0 ? `-₹${Math.abs(roundOff).toFixed(2)}` : `+₹${roundOff.toFixed(2)}`}</span></div>`
            : ''}
        </div>

        <!-- Separator 3 -->
        <div style="border-top: 2px solid #000000; margin: 3px 0;"></div>

        <div style="display: flex; justify-content: space-between; align-items: center; padding: 2px 0;">
          <span style="font-size: ${is58mm ? '12px' : '14px'}; font-weight: 900; color: #000000;">GRAND TOTAL:</span>
          <span style="font-size: ${is58mm ? '16px' : '19px'}; font-weight: 900; font-variant-numeric: tabular-nums; color: #000000;">₹${finalGrandTotal.toFixed(2)}</span>
        </div>

        ${isSplitSelected && order.splitPayment
          ? `<div style="font-size: ${is58mm ? '9.5px' : '10px'}; font-weight: 800; color: #000000; margin-top: 2px;">UPI Payable: ₹${Number(order.splitPayment.upiAmount || 0).toFixed(2)} | Remaining: ₹${Math.max(0, finalGrandTotal - Number(order.splitPayment.upiAmount || 0)).toFixed(2)}</div>`
          : ''}

        ${upiQrDataUrl
          ? `
            <div style="margin: 4px auto 2px auto; text-align: center; color: #000000;">
              <div style="font-size: ${is58mm ? '9.5px' : '10px'}; font-weight: 900; margin-bottom: 3px;">
                ${isSplitSelected ? `UPI SHARE: ₹${targetUpiAmount.toFixed(2)}` : `SCAN & PAY (₹${targetUpiAmount.toFixed(2)})`}
              </div>
              ${isDuplicate ? `<div style="font-size: 9px; font-weight: 900; margin-bottom: 2px;">REPRINT - VERIFY BEFORE PAYING</div>` : ''}
              <img
                src="${upiQrDataUrl}"
                alt="UPI QR"
                style="width: ${is58mm ? '100px' : '116px'}; height: ${is58mm ? '100px' : '116px'}; margin: 0 auto; display: block; image-rendering: pixelated;"
              />
              <div style="font-size: ${is58mm ? '8.5px' : '9px'}; font-weight: 700; margin-top: 2px;">UPI: ${escapeHtml(config.upiId)}</div>
            </div>
          `
          : ''}
      </div>
    `;
  }

  /**
   * Authoritative SQLite-driven Z-Report HTML.
   */
  static renderZReportHtml(
    report: DailySalesReport,
    restaurantName: string,
    paperWidth: PaperWidth = '80mm'
  ): string {
    const is58mm = paperWidth === '58mm';
    const statusHeader = report.isFinalClosed
      ? 'FINAL CLOSING Z-REPORT (CLOSED)'
      : 'PROVISIONAL SHIFT REPORT (SHIFT OPEN)';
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
    const directCash = Number(report.cashRevenue || 0);
    const directUpi = Number(report.upiRevenue || 0);
    const cardRev = Number(report.cardRevenue || 0);
    const totalCollected = directCash + directUpi + cardRev + splitCash + splitUpi;

    return `
      <div class="z-report" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #000000; font-size: ${is58mm ? '9.5px' : '10.5px'}; line-height: 1.25; padding: 0 2px;">
        <div class="center">
          <div style="font-size: ${is58mm ? '11px' : '12px'}; font-weight: 900;">${statusHeader}</div>
          <div style="font-size: ${is58mm ? '12px' : '13px'}; font-weight: 900; margin-top: 1px;">${escapeHtml(restaurantName || 'FlowPOS')}</div>
          <div style="font-weight: 700;">Date: ${escapeHtml(report.date)} (${escapeHtml(report.businessWindow || '02:00 AM - 01:59 AM IST')})</div>
          <div style="font-size: 0.9em; font-weight: 700;">Printed: ${escapeHtml(new Date().toLocaleString('en-IN'))}${report.operatorName ? ` | Op: ${escapeHtml(report.operatorName)}` : ''}</div>
        </div>

        <div style="border-top: 1.5px solid #000000; margin: 3px 0;"></div>

        <div style="font-weight: 700;">
          ${report.invoiceRange ? `<div style="display: flex; justify-content: space-between;"><span>Invoices:</span><span>${escapeHtml(report.invoiceRange)} (${report.issuedInvoiceCount ?? report.totalOrders})</span></div>` : ''}
          <div style="display: flex; justify-content: space-between;"><span>Orders:</span><span>Done ${report.completedOrders ?? report.totalOrders} | Cancel ${report.cancelledOrders ?? 0} | Open ${report.openOrders ?? 0}</span></div>
          <div style="display: flex; justify-content: space-between;"><span>Channels:</span><span>Dine ${report.dineInOrders} | Take ${report.takeawayOrders} | QR ${report.onlineQrOrders ?? 0}</span></div>
          ${Number(report.voidedAmount || 0) > 0 ? `<div style="display: flex; justify-content: space-between;"><span>Cancelled/Void Amt:</span><span>₹${Number(report.voidedAmount).toFixed(2)}</span></div>` : ''}
        </div>

        <div style="border-top: 1px solid #000000; margin: 3px 0;"></div>

        <div style="font-weight: 800;">SALES &amp; TAX (GROSS IS GST-INCLUSIVE)</div>
        <div style="font-weight: 700;">
          <div style="display: flex; justify-content: space-between;"><span>Gross Sales (Incl. GST):</span><span>₹${grossInclusive.toFixed(2)}</span></div>
          ${report.totalDiscount > 0 ? `<div style="display: flex; justify-content: space-between;"><span>(-) Discounts:</span><span>-₹${report.totalDiscount.toFixed(2)}</span></div>` : ''}
          <div style="display: flex; justify-content: space-between;"><span>Taxable Sales (Excl. GST):</span><span>₹${taxableSales.toFixed(2)}</span></div>
          ${taxLines.map((tl) => `<div style="display: flex; justify-content: space-between;"><span>(+) ${escapeHtml(tl.label)}:</span><span>₹${tl.amount.toFixed(2)}</span></div>`).join('')}
          ${Number(report.roundOffTotal || 0) !== 0 ? `<div style="display: flex; justify-content: space-between;"><span>Round Off:</span><span>₹${Number(report.roundOffTotal).toFixed(2)}</span></div>` : ''}
        </div>

        <div style="border-top: 2px solid #000000; border-bottom: 2px solid #000000; padding: 3px 0; margin: 3px 0; display: flex; justify-content: space-between; font-size: ${is58mm ? '11.5px' : '13px'}; font-weight: 900;">
          <span>FINAL SALES:</span>
          <span>₹${Number(report.totalRevenue || 0).toFixed(2)}</span>
        </div>

        <div style="font-weight: 800;">ACTUAL COLLECTIONS (NO SPLIT DOUBLE-COUNT)</div>
        <div style="font-weight: 700;">
          <div style="display: flex; justify-content: space-between;"><span>Cash:</span><span>₹${directCash.toFixed(2)}</span></div>
          <div style="display: flex; justify-content: space-between;"><span>UPI (Direct):</span><span>₹${directUpi.toFixed(2)}</span></div>
          <div style="display: flex; justify-content: space-between;"><span>Card:</span><span>₹${cardRev.toFixed(2)}</span></div>
          ${(splitCash > 0 || splitUpi > 0) ? `<div style="display: flex; justify-content: space-between;"><span>Split (Cash ₹${splitCash.toFixed(0)} + UPI ₹${splitUpi.toFixed(0)}):</span><span>₹${(splitCash + splitUpi).toFixed(2)}</span></div>` : ''}
          <div style="display: flex; justify-content: space-between; font-weight: 900;"><span>Total Collected:</span><span>₹${totalCollected.toFixed(2)}</span></div>
          <div style="display: flex; justify-content: space-between;"><span>Outstanding (Open Bills):</span><span>₹${Number(report.outstandingAmount || 0).toFixed(2)}</span></div>
          <div style="display: flex; justify-content: space-between;"><span>Refunds / Credit Notes:</span><span>${escapeHtml(report.refundsStatus || 'Not Tracked')}</span></div>
        </div>

        ${Array.isArray(report.topSellingItems) && report.topSellingItems.length > 0 ? `
          <div style="border-top: 1px solid #000000; margin: 3px 0;"></div>
          <div style="font-weight: 800;">TOP SELLING ITEMS</div>
          <div style="font-weight: 700;">
            ${report.topSellingItems.slice(0, 10).map((it, idx) => `<div style="display: flex; justify-content: space-between;"><span>${idx + 1}. ${escapeHtml(it.name)}</span><span>${it.quantity}x</span></div>`).join('')}
          </div>
        ` : ''}

        <div style="border-top: 1px solid #000000; margin: 3px 0;"></div>
        ${report.cashDrawer ? `
          <div style="font-weight: 700;">
            <div style="display: flex; justify-content: space-between;"><span>Cash Drawer Expected / Counted:</span><span>₹${report.cashDrawer.expectedCash.toFixed(0)} / ₹${report.cashDrawer.actualCash.toFixed(0)}</span></div>
            <div style="display: flex; justify-content: space-between;"><span>Variance:</span><span>₹${report.cashDrawer.variance.toFixed(2)}</span></div>
          </div>
        ` : `<div style="font-weight: 700;">Cash Drawer: Not Tracked</div>`}
        ${report.syncStatus ? `<div style="font-weight: 700;">Cloud Sync: Local ${report.syncStatus.localTotal} | Synced ${report.syncStatus.cloudSynced} | Pending ${report.syncStatus.pending}</div>` : ''}
        <div class="center" style="font-size: 0.85em; font-weight: 700; margin-top: 3px;">Internal shift report only; not a statutory GST return</div>
      </div>
    `;
  }
}
