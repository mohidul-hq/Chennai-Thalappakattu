export interface DailyReportSummary {
  dateKey: string;
  formattedDate: string;
  closedAt: number;
  isAutoClosed: boolean;
  totalOrders: number;
  dineInOrders: number;
  takeawayOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  totalRevenue: number;
  cashRevenue: number;
  upiRevenue: number;
  cardRevenue: number;
  totalDiscount: number;
  totalTax: number;
  itemsSold: Array<{
    name: string;
    quantity: number;
    totalAmount: number;
  }>;
  cashDrawer?: {
    openingFloat: number;
    cashSales: number;
    cashExpenses: number;
    expectedCash: number;
    actualCash: number;
    variance: number;
    notes?: string;
  };
}

export interface DailyReportsStore {
  lastResetBusinessDate: string;
  reports: DailyReportSummary[];
}

/**
 * Restaurant 2:00 AM Business Day Calculation:
 * A restaurant business shift runs from 02:00:00 AM to 01:59:59 AM the next morning in Indian Standard Time (IST, UTC+5:30).
 * Midnight orders between 00:00 and 01:59 AM count as part of yesterday's dinner shift.
 * At 02:00 AM sharp, the shift rolls over to the new day.
 * 
 * Calculated via UTC milliseconds so it is 100% deterministic regardless of server host timezone:
 * IST is UTC+5.5 hours (+19,800,000 ms).
 * 2:00 AM shift cutoff rolls back by 2 hours (-7,200,000 ms).
 * Net offset from UTC: +3.5 hours (+12,600,000 ms).
 */
export function getBusinessDateKey(timestamp: number | string = Date.now()): string {
  const t = typeof timestamp === 'string' ? new Date(timestamp).getTime() : Number(timestamp);
  const validTimestamp = isNaN(t) || t <= 0 ? Date.now() : t;
  const adjusted = new Date(validTimestamp + 12600000);
  const yyyy = adjusted.getUTCFullYear();
  const mm = String(adjusted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(adjusted.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Formats a YYYY-MM-DD dateKey into a human-readable display string (e.g. "10 Nov 2026").
 */
export function formatBusinessDateKey(dateKey: string): string {
  try {
    const [year, month, day] = dateKey.split('-');
    const dateObj = new Date(Date.UTC(parseInt(year, 10), parseInt(month, 10) - 1, parseInt(day, 10), 12, 0, 0));
    return dateObj.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return dateKey;
  }
}

/**
 * Merges two DailyReportSummary objects (e.g. pre-archived shift + subsequent live shift orders).
 */
export function mergeReportSummaries(base: DailyReportSummary, live: DailyReportSummary): DailyReportSummary {
  const mergedItems = new Map<string, { quantity: number; totalAmount: number }>();
  (base.itemsSold || []).forEach((it) => {
    mergedItems.set(it.name, {
      quantity: Number(it.quantity) || 0,
      totalAmount: Number(it.totalAmount) || 0,
    });
  });
  (live.itemsSold || []).forEach((it) => {
    const prev = mergedItems.get(it.name) || { quantity: 0, totalAmount: 0 };
    mergedItems.set(it.name, {
      quantity: prev.quantity + (Number(it.quantity) || 0),
      totalAmount: prev.totalAmount + (Number(it.totalAmount) || 0),
    });
  });

  const itemsSold = Array.from(mergedItems.entries())
    .map(([name, data]) => ({ name, ...data }))
    .sort((a, b) => b.quantity - a.quantity);

  return {
    dateKey: base.dateKey || live.dateKey,
    formattedDate: base.formattedDate || live.formattedDate || formatBusinessDateKey(base.dateKey || live.dateKey),
    closedAt: live.closedAt || base.closedAt || Date.now(),
    isAutoClosed: Boolean(base.isAutoClosed && live.isAutoClosed),
    totalOrders: (Number(base.totalOrders) || 0) + (Number(live.totalOrders) || 0),
    dineInOrders: (Number(base.dineInOrders) || 0) + (Number(live.dineInOrders) || 0),
    takeawayOrders: (Number(base.takeawayOrders) || 0) + (Number(live.takeawayOrders) || 0),
    completedOrders: (Number(base.completedOrders) || 0) + (Number(live.completedOrders) || 0),
    cancelledOrders: (Number(base.cancelledOrders) || 0) + (Number(live.cancelledOrders) || 0),
    totalRevenue: (Number(base.totalRevenue) || 0) + (Number(live.totalRevenue) || 0),
    cashRevenue: (Number(base.cashRevenue) || 0) + (Number(live.cashRevenue) || 0),
    upiRevenue: (Number(base.upiRevenue) || 0) + (Number(live.upiRevenue) || 0),
    cardRevenue: (Number(base.cardRevenue) || 0) + (Number(live.cardRevenue) || 0),
    totalDiscount: (Number(base.totalDiscount) || 0) + (Number(live.totalDiscount) || 0),
    totalTax: (Number(base.totalTax) || 0) + (Number(live.totalTax) || 0),
    itemsSold,
  };
}

/**
 * Computes Z-Report metrics from a list of orders for a specific business date key.
 *
 * Financial integrity: Unsettled running orders MUST NOT inflate completed sales or collected revenue.
 * However, unsettled orders ARE displayed in kitchen for active order tracking.
 */
export function computeZReportFromOrders(orders: any[], dateKey: string, isAuto = false): DailyReportSummary {
  const matchingOrders = orders.filter((o: any) => {
    if (!o) return false;
    const orderDate = o.businessDateKey || (o.createdAt ? getBusinessDateKey(o.createdAt) : null);
    return orderDate === dateKey;
  });

  let totalRevenue = 0;
  let cashRevenue = 0;
  let upiRevenue = 0;
  let cardRevenue = 0;
  let dineInOrders = 0;
  let takeawayOrders = 0;
  let completedOrders = 0;
  let cancelledOrders = 0;
  let totalDiscount = 0;
  let totalTax = 0;
  const unsettledOrders: any[] = [];
  const itemMap = new Map<string, { quantity: number; totalAmount: number }>();

  matchingOrders.forEach((o: any) => {
    const s = String(o.status || '').toLowerCase().trim();
    const isCancelled = s === 'cancelled' || s === 'canceled' || s === 'void' || Boolean(o.cancelledAt);
    if (isCancelled) {
      cancelledOrders++;
      return;
    }

    const tbl = String(o.tableNumber || '').toLowerCase().trim();
    const orderType = String(o.orderType || '').toLowerCase().trim();
    const isTakeaway = orderType === 'takeaway' || tbl.includes('takeaway') || tbl.includes('take') || tbl.includes('parcel');
    if (isTakeaway) {
      takeawayOrders++;
    } else {
      dineInOrders++;
    }

    const mode = String(o.paymentMode || '').toLowerCase().trim();
    const isSettled = Boolean(o.isSettled) || s === 'completed';

    // Track unsettled orders for kitchen display (orders in progress)
    // Financial integrity: Unsettled running orders MUST NOT inflate completed sales or collected revenue!
    if (!isSettled) {
      unsettledOrders.push(o);
      return;
    }

    completedOrders++;
    const total = Number(o.totalAmount || o.finalAmount || o.subtotal || 0);
    totalDiscount += Number(o.discountAmount || 0);
    totalTax += Number(o.taxAmount || 0);

    if (mode === 'split' && o.splitPayment) {
      cashRevenue += Number(o.splitPayment.cashAmount || 0);
      upiRevenue += Number(o.splitPayment.upiAmount || 0);
      cardRevenue += Number(o.splitPayment.cardAmount || 0);
    } else if (mode === 'cash') {
      cashRevenue += total;
    } else if (mode === 'upi' || mode === 'qr' || mode === 'online' || mode === 'gpay' || mode === 'phonepe' || mode === 'paytm') {
      upiRevenue += total;
    } else if (mode === 'card' || mode === 'pos' || mode === 'debit' || mode === 'credit') {
      cardRevenue += total;
    } else {
      // Settled bill without explicit non-cash tender defaults to cash
      cashRevenue += total;
    }

    if (Array.isArray(o.items)) {
      o.items.forEach((it: any) => {
        if (!it || it.isVoided) return;
        const name = String(it.name || 'Item').trim();
        const qty = Number(it.quantity) || 1;
        const unitPrice = Number(it.price) || 0;
        const lineTotal = Number(it.totalAmount) || (unitPrice * qty) || 0;
        const existing = itemMap.get(name) || { quantity: 0, totalAmount: 0 };
        itemMap.set(name, {
          quantity: existing.quantity + qty,
          totalAmount: existing.totalAmount + lineTotal,
        });
      });
    }
  });

  // Financial reconciliation guarantee: Total revenue strictly equals sum of tenders collected
  totalRevenue = Math.round((cashRevenue + upiRevenue + cardRevenue) * 100) / 100;
  const formattedDate = formatBusinessDateKey(dateKey);

  const itemsSold = Array.from(itemMap.entries()).map(([name, data]) => ({
    name,
    quantity: data.quantity,
    totalAmount: data.totalAmount,
  })).sort((a, b) => b.quantity - a.quantity);

  return {
    dateKey,
    formattedDate,
    closedAt: Date.now(),
    isAutoClosed: isAuto,
    totalOrders: completedOrders,
    dineInOrders,
    takeawayOrders,
    completedOrders,
    cancelledOrders,
    totalRevenue,
    cashRevenue,
    upiRevenue,
    cardRevenue,
    totalDiscount,
    totalTax,
    itemsSold,
  };
}
