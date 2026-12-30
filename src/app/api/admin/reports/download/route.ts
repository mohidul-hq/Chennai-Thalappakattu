import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import {
  getHistoricalZReports,
  getDailySalesSummary,
  getSettings,
  getAdminOrders,
  getOrders,
  getArchivedOrders,
} from '@/app/actions';
import { getBusinessDateKey, formatBusinessDateKey } from '@/lib/reports';
import { verifySessionToken } from '@/lib/session';

function escapeCsv(val: any): string {
  let str = String(val ?? '');
  // Mitigate CSV Formula Injection (CWE-1236): Prepend single quote if cell starts with formula triggers
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(req: NextRequest) {
  try {
    const cookieStore = await cookies();
    const isAdmin = await verifySessionToken(cookieStore.get('admin_session')?.value);
    if (!isAdmin) {
      return NextResponse.json({ error: 'Unauthorized: Admin login required' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const rangeParam = (searchParams.get('range') || searchParams.get('period') || '').toLowerCase().trim();
    const dateParam = (searchParams.get('date') || '').trim();
    const typeParam = (searchParams.get('type') || 'zreport').toLowerCase().trim();

    // Determine target range / mode
    let targetRange = rangeParam;
    if (!targetRange) {
      if (dateParam === '6months' || dateParam === '180days') targetRange = '6months';
      else if (dateParam === '30days' || dateParam === '1month') targetRange = '30days';
      else if (dateParam === '90days' || dateParam === '3months') targetRange = '90days';
      else if (dateParam === 'all' || dateParam === '365days' || dateParam === '1year') targetRange = 'all';
      else if (dateParam === '7days') targetRange = '7days';
      else if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) targetRange = 'single';
      else targetRange = '7days';
    }

    const settings = await getSettings();
    const restaurantName = settings?.restaurantName?.trim() || 'FlowPOS';

    // =========================================================================
    // 1. DETAILED ORDER TRANSACTION LOG EXPORT (type=orders)
    // =========================================================================
    if (typeParam === 'orders') {
      const adminRange = targetRange === '6months' || targetRange === '180days' || targetRange === '90days' || targetRange === 'all'
        ? 'all'
        : targetRange === '30days'
          ? '30days'
          : targetRange === '7days'
            ? '7days'
            : 'all';
      const [adminOrders, activeOrders, archivedOrders] = await Promise.all([
        getAdminOrders({ dateRange: adminRange as any, limit: 5000 }).catch(() => []),
        getOrders(true).catch(() => []),
        getArchivedOrders(50000).catch(() => []),
      ]);

      const allOrdersMap = new Map<string, any>();
      (adminOrders || []).forEach((o: any) => { if (o?.id) allOrdersMap.set(o.id, o); });
      (activeOrders || []).forEach((o: any) => { if (o?.id && !allOrdersMap.has(o.id)) allOrdersMap.set(o.id, o); });
      (archivedOrders || []).forEach((o: any) => { if (o?.id && !allOrdersMap.has(o.id)) allOrdersMap.set(o.id, o); });
      const allOrders = Array.from(allOrdersMap.values());

      // Filter by requested date range
      let daysCount = 7;
      if (targetRange === '6months' || targetRange === '180days') daysCount = 180;
      else if (targetRange === '30days') daysCount = 30;
      else if (targetRange === '90days') daysCount = 90;
      else if (targetRange === 'all') daysCount = 3650; // up to 10 years
      else if (targetRange === 'single' && dateParam) daysCount = 1;

      const cutoffMs = Date.now() - daysCount * 24 * 60 * 60 * 1000;
      const filteredOrders = allOrders.filter((o) => {
        if (!o) return false;
        if (targetRange === 'single') {
          const bDate = o.businessDateKey || (o.createdAt ? getBusinessDateKey(o.createdAt) : '');
          return bDate === dateParam;
        }
        if (targetRange === 'all') return true;
        const time = Number(o.createdAt || o.updatedAt || 0);
        return time >= cutoffMs;
      }).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

      const csvRows: string[] = [];
      const titleLabel = targetRange === '6months' ? '6-MONTH' : targetRange === '30days' ? '30-DAY' : targetRange === 'all' ? 'ALL-TIME' : targetRange === 'single' ? `DAY (${dateParam})` : '7-DAY';

      csvRows.push(`${escapeCsv(restaurantName)} - ${titleLabel} ORDER TRANSACTION AUDIT LOG`);
      csvRows.push(`Exported On: ${new Date().toLocaleString('en-IN')}`);
      csvRows.push(`Total Transactions Exported: ${filteredOrders.length}`);
      csvRows.push('');

      // Header row
      csvRows.push([
        'Order ID',
        'Invoice No',
        'Business Date',
        'Date & Time',
        'Table / Channel',
        'Customer Name',
        'Order Status',
        'Payment Mode',
        'Split Cash (₹)',
        'Split UPI (₹)',
        'Split Card (₹)',
        'Items Count',
        'Subtotal (₹)',
        'Discount (₹)',
        'Tax / GST (₹)',
        'Total Amount (₹)',
        'Dishes & Items Detail',
      ].map(escapeCsv).join(','));

      let grandTotal = 0;
      let grandCash = 0;
      let grandUpi = 0;
      let grandCard = 0;
      let grandTax = 0;
      let grandDiscount = 0;

      filteredOrders.forEach((o) => {
        const s = String(o.status || '').toLowerCase().trim();
        const isCancelled = s.includes('cancel') || s === 'void' || Boolean(o.cancelledAt);
        const isSettled = Boolean(o.isSettled) || s === 'completed' || s === 'paid';
        const total = Number(o.totalAmount || o.finalAmount || o.subtotal || 0);
        const subtotal = Number(o.subtotal || total);
        const discount = Number(o.discountAmount || 0);
        const tax = Number(o.taxAmount || 0);
        const bDate = o.businessDateKey || (o.createdAt ? getBusinessDateKey(o.createdAt) : '');
        const timeStr = o.createdAt ? new Date(o.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '';
        const mode = String(o.paymentMode || 'Cash');
        const splitCash = o.splitPayment ? Number(o.splitPayment.cashAmount || 0) : mode.toLowerCase() === 'cash' ? total : 0;
        const splitUpi = o.splitPayment ? Number(o.splitPayment.upiAmount || 0) : (mode.toLowerCase() === 'upi' || mode.toLowerCase() === 'qr') ? total : 0;
        const splitCard = o.splitPayment ? Number(o.splitPayment.cardAmount || 0) : mode.toLowerCase() === 'card' ? total : 0;

        if (!isCancelled && isSettled) {
          grandTotal += total;
          grandCash += splitCash;
          grandUpi += splitUpi;
          grandCard += splitCard;
          grandTax += tax;
          grandDiscount += discount;
        }

        const itemsDetail = Array.isArray(o.items)
          ? o.items.map((i: any) => `${i.quantity || 1}x ${i.name || 'Item'} (₹${i.price || 0})`).join('; ')
          : '';

        csvRows.push([
          o.id,
          o.invoiceNo || '-',
          bDate,
          timeStr,
          o.tableNumber || 'Takeaway',
          o.customerName || 'Walk-in',
          o.status || 'Completed',
          mode,
          splitCash.toFixed(2),
          splitUpi.toFixed(2),
          splitCard.toFixed(2),
          Array.isArray(o.items) ? o.items.reduce((acc: number, it: any) => acc + (it.quantity || 1), 0) : 1,
          subtotal.toFixed(2),
          discount.toFixed(2),
          tax.toFixed(2),
          total.toFixed(2),
          itemsDetail,
        ].map(escapeCsv).join(','));
      });

      csvRows.push('');
      csvRows.push([
        'AUDITED PERIOD TOTAL',
        '-',
        '-',
        '-',
        '-',
        '-',
        '-',
        '-',
        grandCash.toFixed(2),
        grandUpi.toFixed(2),
        grandCard.toFixed(2),
        '-',
        '-',
        grandDiscount.toFixed(2),
        grandTax.toFixed(2),
        grandTotal.toFixed(2),
        '-',
      ].map(escapeCsv).join(','));

      const filename = `Orders-Transactions-${titleLabel.replace(/[^A-Za-z0-9]/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`;
      const csvContent = '\uFEFF' + csvRows.join('\r\n');

      return new NextResponse(csvContent, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      });
    }

    // =========================================================================
    // 2. SINGLE DAY DAILY Z-REPORT EXPORT
    // =========================================================================
    if (targetRange === 'single') {
      const targetDate = dateParam || getBusinessDateKey();
      const summary = await getDailySalesSummary(targetDate);
      const [activeOrders, archivedOrders] = await Promise.all([
        getOrders(true),
        getArchivedOrders(5000),
      ]);

      const allOrdersMap = new Map<string, any>();
      activeOrders.forEach((o: any) => { if (o?.id) allOrdersMap.set(o.id, o); });
      archivedOrders.forEach((o: any) => { if (o?.id && !allOrdersMap.has(o.id)) allOrdersMap.set(o.id, o); });

      const matchingOrders = Array.from(allOrdersMap.values()).filter(
        (o: any) => (o.businessDateKey || (o.createdAt ? getBusinessDateKey(o.createdAt) : '')) === targetDate
      );

      const csvRows: string[] = [];
      csvRows.push(`${escapeCsv(restaurantName)} - DAILY Z-REPORT SHIFT AUDIT`);
      csvRows.push(`Business Shift Date: ${summary.date} (${summary.dateKey})`);
      csvRows.push(`Cutoff Rule: 02:00 AM Night Shift Rollover (IST)`);
      csvRows.push(`Exported At: ${new Date().toLocaleString('en-IN')}`);
      csvRows.push('');

      csvRows.push('FINANCIAL SUMMARY METRICS');
      csvRows.push('Metric,Value');
      csvRows.push(`Total Net Revenue,₹${Number(summary.totalRevenue || 0).toFixed(2)}`);
      csvRows.push(`Cash Revenue,₹${Number(summary.cashRevenue || 0).toFixed(2)}`);
      csvRows.push(`UPI / QR Revenue,₹${Number(summary.upiRevenue || 0).toFixed(2)}`);
      csvRows.push(`Card Revenue,₹${Number(summary.cardRevenue || 0).toFixed(2)}`);
      csvRows.push(`Total Orders Placed,${summary.totalOrders || 0}`);
      csvRows.push(`Dine-In Orders,${summary.dineInOrders || 0}`);
      csvRows.push(`Takeaway Orders,${summary.takeawayOrders || 0}`);
      csvRows.push(`Completed Orders,${summary.completedOrders || 0}`);
      csvRows.push(`Cancelled Orders,${summary.cancelledOrders || 0}`);
      csvRows.push(`Total Taxes Collected,₹${Number(summary.totalTax || 0).toFixed(2)}`);
      csvRows.push(`Total Discounts Given,₹${Number(summary.totalDiscount || 0).toFixed(2)}`);
      csvRows.push('');

      csvRows.push('ITEM SALES BREAKDOWN');
      csvRows.push(['Item Name', 'Quantity Sold', 'Gross Amount (₹)'].map(escapeCsv).join(','));
      (summary.topSellingItems || []).forEach((it: any) => {
        csvRows.push([it.name, it.quantity, Number(it.amount ?? it.totalAmount ?? 0).toFixed(2)].map(escapeCsv).join(','));
      });
      csvRows.push('');

      csvRows.push('INDIVIDUAL ORDER TRANSACTION LOG');
      csvRows.push([
        'Order ID',
        'Invoice No',
        'Time Placed',
        'Table',
        'Payment Mode',
        'Items Count',
        'Status',
        'Total Amount (₹)',
      ].map(escapeCsv).join(','));

      matchingOrders.forEach((o: any) => {
        const timeStr = o.createdAt ? new Date(o.createdAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '';
        csvRows.push([
          o.id,
          o.invoiceNo || '-',
          timeStr,
          o.tableNumber || 'Takeaway',
          o.paymentMode || 'Cash',
          Array.isArray(o.items) ? o.items.reduce((acc: number, i: any) => acc + (i.quantity || 1), 0) : 1,
          o.status || 'Completed',
          Number(o.totalAmount || 0).toFixed(2),
        ].map(escapeCsv).join(','));
      });

      const filename = `Z-Report-${targetDate}.csv`;
      const csvContent = '\uFEFF' + csvRows.join('\r\n');

      return new NextResponse(csvContent, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      });
    }

    // =========================================================================
    // 3. CONSOLIDATED PERIOD Z-REPORT EXPORT (6 Months, 30 Days, 7 Days, All)
    // =========================================================================
    const daysMap: Record<string, number> = {
      '7days': 7,
      '30days': 30,
      '90days': 90,
      '6months': 180,
      '180days': 180,
      'all': 365,
    };
    const days = daysMap[targetRange] || 7;
    const reports = await getHistoricalZReports({
      days,
      range: targetRange === 'all' ? 'all' : undefined,
    });

    const csvRows: string[] = [];
    const periodLabel = targetRange === '6months' || targetRange === '180days'
      ? '6-MONTH'
      : targetRange === '30days'
      ? '30-DAY'
      : targetRange === '90days'
      ? '90-DAY'
      : targetRange === 'all'
      ? 'ALL-TIME'
      : '7-DAY';

    // Header block
    csvRows.push(`${escapeCsv(restaurantName)} - ${periodLabel} CONSOLIDATED Z-REPORT AUDIT`);
    csvRows.push(`Exported On: ${new Date().toLocaleString('en-IN')}`);
    csvRows.push(`Total Business Shifts Audited: ${reports.length}`);
    csvRows.push(`Shift Cutoff: 02:00 AM Night Shift Rollover (IST)`);
    csvRows.push('');

    // Summary Table
    csvRows.push([
      'Business Date',
      'Display Date',
      'Total Valid Orders',
      'Completed',
      'Cancelled',
      'Dine-In',
      'Takeaway',
      'Cash (₹)',
      'UPI (₹)',
      'Card (₹)',
      'Discounts (₹)',
      'Taxes (₹)',
      'Net Revenue (₹)',
    ].map(escapeCsv).join(','));

    let totalRevenue = 0;
    let totalCash = 0;
    let totalUpi = 0;
    let totalCard = 0;
    let totalOrders = 0;
    let totalTax = 0;
    let totalDiscount = 0;
    let totalCompleted = 0;
    let totalCancelled = 0;
    let totalDineIn = 0;
    let totalTakeaway = 0;

    reports.forEach((r) => {
      totalRevenue += Number(r.totalRevenue || 0);
      totalCash += Number(r.cashRevenue || 0);
      totalUpi += Number(r.upiRevenue || 0);
      totalCard += Number(r.cardRevenue || 0);
      totalOrders += Number(r.totalOrders || 0);
      totalCompleted += Number(r.completedOrders || 0);
      totalCancelled += Number(r.cancelledOrders || 0);
      totalDineIn += Number(r.dineInOrders || 0);
      totalTakeaway += Number(r.takeawayOrders || 0);
      totalTax += Number(r.totalTax || 0);
      totalDiscount += Number(r.totalDiscount || 0);

      csvRows.push([
        r.dateKey,
        r.formattedDate || formatBusinessDateKey(r.dateKey),
        r.totalOrders,
        r.completedOrders,
        r.cancelledOrders,
        r.dineInOrders,
        r.takeawayOrders,
        r.cashRevenue.toFixed(2),
        r.upiRevenue.toFixed(2),
        r.cardRevenue.toFixed(2),
        r.totalDiscount.toFixed(2),
        r.totalTax.toFixed(2),
        r.totalRevenue.toFixed(2),
      ].map(escapeCsv).join(','));
    });

    // Period Total Row
    csvRows.push([
      `${periodLabel} CONSOLIDATED TOTAL`,
      '-',
      totalOrders,
      totalCompleted,
      totalCancelled,
      totalDineIn,
      totalTakeaway,
      totalCash.toFixed(2),
      totalUpi.toFixed(2),
      totalCard.toFixed(2),
      totalDiscount.toFixed(2),
      totalTax.toFixed(2),
      totalRevenue.toFixed(2),
    ].map(escapeCsv).join(','));

    // Financial Performance Metrics
    const avgDailyRev = reports.length > 0 ? (totalRevenue / reports.length) : 0;
    const avgOrderVal = totalOrders > 0 ? (totalRevenue / totalOrders) : 0;
    const cashPct = totalRevenue > 0 ? ((totalCash / totalRevenue) * 100).toFixed(1) : '0.0';
    const upiPct = totalRevenue > 0 ? ((totalUpi / totalRevenue) * 100).toFixed(1) : '0.0';
    const cardPct = totalRevenue > 0 ? ((totalCard / totalRevenue) * 100).toFixed(1) : '0.0';

    csvRows.push('');
    csvRows.push(`${periodLabel} AUDIT EXECUTIVE SUMMARY`);
    csvRows.push('Metric,Value');
    csvRows.push(`Total Net Revenue,₹${totalRevenue.toFixed(2)}`);
    csvRows.push(`Average Daily Sales,₹${avgDailyRev.toFixed(2)}`);
    csvRows.push(`Average Order Value (AOV),₹${avgOrderVal.toFixed(2)}`);
    csvRows.push(`Cash Payment Share,${cashPct}% (₹${totalCash.toFixed(2)})`);
    csvRows.push(`UPI Payment Share,${upiPct}% (₹${totalUpi.toFixed(2)})`);
    csvRows.push(`Card Payment Share,${cardPct}% (₹${totalCard.toFixed(2)})`);
    csvRows.push(`Total GST Collected,₹${totalTax.toFixed(2)}`);
    csvRows.push(`Total Discounts Granted,₹${totalDiscount.toFixed(2)}`);
    csvRows.push(`Total Valid Orders,${totalOrders}`);
    csvRows.push(`Total Dine-In Orders,${totalDineIn}`);
    csvRows.push(`Total Takeaway Orders,${totalTakeaway}`);
    csvRows.push('');

    // Aggregate item sales across all reports in period
    csvRows.push(`TOP SELLING DISHES ACROSS ${periodLabel}`);
    csvRows.push(['Dish Name', 'Total Quantity Sold', 'Gross Revenue (₹)'].map(escapeCsv).join(','));

    const aggregatedItems = new Map<string, { qty: number; amt: number }>();
    reports.forEach((r) => {
      (r.itemsSold || []).forEach((it) => {
        const ex = aggregatedItems.get(it.name) || { qty: 0, amt: 0 };
        aggregatedItems.set(it.name, {
          qty: ex.qty + (Number(it.quantity) || 0),
          amt: ex.amt + (Number(it.totalAmount) || 0),
        });
      });
    });

    const sortedItems = Array.from(aggregatedItems.entries())
      .map(([name, data]) => ({ name, ...data }))
      .sort((a, b) => b.qty - a.qty);

    if (sortedItems.length === 0) {
      csvRows.push('No dish items recorded in this period,0,0.00');
    } else {
      sortedItems.forEach((it) => {
        csvRows.push([it.name, it.qty, it.amt.toFixed(2)].map(escapeCsv).join(','));
      });
    }

    const filename = `Z-Report-${periodLabel}-${new Date().toISOString().slice(0, 10)}.csv`;
    const csvContent = '\uFEFF' + csvRows.join('\r\n');

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to export Z-report' }, { status: 500 });
  }
}
