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
}

export interface DailyReportsStore {
  lastResetBusinessDate: string;
  reports: DailyReportSummary[];
}

/**
 * Restaurant 2:00 AM Business Day Calculation:
 * A restaurant business shift runs from 02:00:00 AM to 01:59:59 AM the next morning.
 * Midnight orders between 00:00 and 01:59 AM count as part of yesterday's dinner shift.
 * At 02:00 AM sharp, the shift rolls over to the new day.
 */
export function getBusinessDateKey(timestamp: number | string = Date.now()): string {
  const d = new Date(timestamp);
  // Subtract 2 hours so that 00:00 to 01:59 maps to the previous date in local restaurant time
  const adjusted = new Date(d.getTime() - 2 * 60 * 60 * 1000);
  const yyyy = adjusted.getFullYear();
  const mm = String(adjusted.getMonth() + 1).padStart(2, '0');
  const dd = String(adjusted.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Computes Z-Report metrics from a list of orders for a specific business date key.
 */
export function computeZReportFromOrders(orders: any[], dateKey: string, isAuto = false): DailyReportSummary {
  const matchingOrders = orders.filter((o: any) => {
    if (!o.createdAt) return false;
    return getBusinessDateKey(o.createdAt) === dateKey;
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
  const itemMap = new Map<string, { quantity: number; totalAmount: number }>();

  matchingOrders.forEach((o: any) => {
    const s = String(o.status || '').toLowerCase().trim();
    const isCancelled = s === 'cancelled' || s === 'canceled' || s === 'void' || Boolean(o.cancelledAt);
    if (isCancelled) {
      cancelledOrders++;
      return;
    }
    if (s === 'completed' || s === 'ready' || s === 'served') {
      completedOrders++;
    }

    const total = Number(o.totalAmount) || 0;
    totalRevenue += total;
    totalDiscount += Number(o.discountAmount) || 0;
    totalTax += Number(o.taxAmount) || 0;

    const mode = String(o.paymentMode || 'Cash').toLowerCase();
    if (mode === 'split' && o.splitPayment) {
      cashRevenue += Number(o.splitPayment.cashAmount) || 0;
      upiRevenue += Number(o.splitPayment.upiAmount) || 0;
      cardRevenue += Number(o.splitPayment.cardAmount) || 0;
    } else if (mode === 'cash') cashRevenue += total;
    else if (mode === 'upi') upiRevenue += total;
    else if (mode === 'card') cardRevenue += total;
    else cashRevenue += total;

    if (o.tableNumber && o.tableNumber.toLowerCase().includes('takeaway')) {
      takeawayOrders++;
    } else {
      dineInOrders++;
    }

    if (Array.isArray(o.items)) {
      o.items.forEach((it: any) => {
        if (it.isVoided) return;
        const name = String(it.name || 'Item').trim();
        const qty = Number(it.quantity) || 1;
        const lineTotal = Number(it.price) * qty || 0;
        const existing = itemMap.get(name) || { quantity: 0, totalAmount: 0 };
        itemMap.set(name, {
          quantity: existing.quantity + qty,
          totalAmount: existing.totalAmount + lineTotal,
        });
      });
    }
  });

  const [year, month, day] = dateKey.split('-');
  const dateObj = new Date(parseInt(year, 10), parseInt(month, 10) - 1, parseInt(day, 10));
  const formattedDate = dateObj.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  const itemsSold = Array.from(itemMap.entries()).map(([name, data]) => ({
    name,
    quantity: data.quantity,
    totalAmount: data.totalAmount,
  })).sort((a, b) => b.quantity - a.quantity);

  // Net valid settled/active orders (excluding cancelled)
  const validTotalOrders = Math.max(0, matchingOrders.length - cancelledOrders);

  return {
    dateKey,
    formattedDate,
    closedAt: Date.now(),
    isAutoClosed: isAuto,
    totalOrders: validTotalOrders,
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
