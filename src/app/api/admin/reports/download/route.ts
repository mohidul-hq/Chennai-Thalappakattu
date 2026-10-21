import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { get7DayZReports, getDailySalesSummary, getSettings, getOrders, getArchivedOrders } from '@/app/actions';
import { getBusinessDateKey } from '@/lib/reports';
import { verifySessionToken } from '@/lib/session';

function escapeCsv(val: any): string {
  let str = String(val ?? '');
  // Mitigate CSV Formula Injection (CWE-1236): Prepend single quote if cell starts with formula triggers
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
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
    const dateParam = searchParams.get('date') || '7days';
    const settings = await getSettings();
    const restaurantName = (settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS';

    if (dateParam === '7days') {
      const reports = await get7DayZReports();
      const csvRows: string[] = [];

      // Header block
      csvRows.push(`${escapeCsv(restaurantName)} - 7-DAY CONSOLIDATED Z-REPORT AUDIT`);
      csvRows.push(`Generated: ${new Date().toLocaleString('en-IN')}`);
      csvRows.push(`Cutoff Rule: 02:00 AM Night Shift Rollover`);
      csvRows.push('');

      // Summary Table
      csvRows.push([
        'Business Date',
        'Total Orders',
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

      let weekTotalRev = 0;
      let weekCash = 0;
      let weekUpi = 0;
      let weekCard = 0;
      let weekOrders = 0;
      let weekTax = 0;
      let weekDiscount = 0;

      reports.forEach(r => {
        weekTotalRev += r.totalRevenue;
        weekCash += r.cashRevenue;
        weekUpi += r.upiRevenue;
        weekCard += r.cardRevenue;
        weekOrders += r.totalOrders;
        weekTax += r.totalTax;
        weekDiscount += r.totalDiscount;

        csvRows.push([
          r.formattedDate,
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

      // Weekly Total Row
      csvRows.push([
        '7-DAY TOTAL',
        weekOrders,
        '-',
        '-',
        '-',
        '-',
        weekCash.toFixed(2),
        weekUpi.toFixed(2),
        weekCard.toFixed(2),
        weekDiscount.toFixed(2),
        weekTax.toFixed(2),
        weekTotalRev.toFixed(2),
      ].map(escapeCsv).join(','));

      csvRows.push('');
      csvRows.push('TOP SELLING ITEMS ACROSS 7 DAYS');
      csvRows.push(['Item Name', 'Quantity Sold', 'Gross Amount (₹)'].map(escapeCsv).join(','));

      // Aggregate item sales across all 7 days
      const weeklyItems = new Map<string, { qty: number; amt: number }>();
      reports.forEach(r => {
        r.itemsSold.forEach(it => {
          const ex = weeklyItems.get(it.name) || { qty: 0, amt: 0 };
          weeklyItems.set(it.name, {
            qty: ex.qty + it.quantity,
            amt: ex.amt + it.totalAmount,
          });
        });
      });

      const sortedWeeklyItems = Array.from(weeklyItems.entries())
        .map(([name, data]) => ({ name, ...data }))
        .sort((a, b) => b.qty - a.qty);

      sortedWeeklyItems.forEach(it => {
        csvRows.push([it.name, it.qty, it.amt.toFixed(2)].map(escapeCsv).join(','));
      });

      const csvContent = csvRows.join('\r\n');
      const filename = `Z-Report-7Days-${new Date().toISOString().slice(0, 10)}.csv`;

      return new NextResponse(csvContent, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      });
    }

    // Single Day Report
    const targetDate = dateParam;
    const summary = await getDailySalesSummary(targetDate);
    const [activeOrders, archivedOrders] = await Promise.all([
      getOrders(),
      getArchivedOrders(2000),
    ]);
    const allOrdersMap = new Map<string, any>();
    activeOrders.forEach((o: any) => { if (o?.id) allOrdersMap.set(o.id, o); });
    archivedOrders.forEach((o: any) => { if (o?.id && !allOrdersMap.has(o.id)) allOrdersMap.set(o.id, o); });

    const matchingOrders = Array.from(allOrdersMap.values()).filter(
      (o: any) => o.createdAt && getBusinessDateKey(o.createdAt) === targetDate
    );

    const csvRows: string[] = [];
    csvRows.push(`${escapeCsv(restaurantName)} - DAILY Z-REPORT`);
    csvRows.push(`Business Shift Date: ${summary.date} (${summary.dateKey})`);
    csvRows.push(`2:00 AM Night Rollover Shift`);
    csvRows.push(`Exported At: ${new Date().toLocaleString('en-IN')}`);
    csvRows.push('');

    csvRows.push('FINANCIAL SUMMARY METRICS');
    csvRows.push(`Metric,Value`);
    csvRows.push(`Total Net Revenue,₹${summary.totalRevenue.toFixed(2)}`);
    csvRows.push(`Cash Revenue,₹${summary.cashRevenue.toFixed(2)}`);
    csvRows.push(`UPI / QR Revenue,₹${summary.upiRevenue.toFixed(2)}`);
    csvRows.push(`Card Revenue,₹${summary.cardRevenue.toFixed(2)}`);
    csvRows.push(`Total Orders Placed,${summary.totalOrders}`);
    csvRows.push(`Dine-In Orders,${summary.dineInOrders}`);
    csvRows.push(`Takeaway Orders,${summary.takeawayOrders}`);
    csvRows.push(`Completed Orders,${summary.completedOrders}`);
    csvRows.push(`Cancelled Orders,${summary.cancelledOrders}`);
    csvRows.push(`Total Taxes Collected,₹${summary.totalTax.toFixed(2)}`);
    csvRows.push(`Total Discounts Given,₹${summary.totalDiscount.toFixed(2)}`);
    csvRows.push('');

    csvRows.push('ITEM SALES BREAKDOWN');
    csvRows.push(['Item Name', 'Quantity Sold', 'Gross Amount (₹)'].map(escapeCsv).join(','));
    summary.topSellingItems.forEach((it: any) => {
      csvRows.push([it.name, it.quantity, Number(it.amount ?? it.totalAmount ?? 0).toFixed(2)].map(escapeCsv).join(','));
    });
    csvRows.push('');

    csvRows.push('INDIVIDUAL ORDER TRANSACTION LOG');
    csvRows.push([
      'Order ID',
      'Time Placed',
      'Table',
      'Payment Mode',
      'Items Count',
      'Status',
      'Total Amount (₹)',
    ].map(escapeCsv).join(','));

    matchingOrders.forEach((o: any) => {
      const timeStr = o.createdAt ? new Date(o.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '';
      csvRows.push([
        o.id,
        timeStr,
        o.tableNumber || '1',
        o.paymentMode || 'Cash',
        Array.isArray(o.items) ? o.items.reduce((acc: number, i: any) => acc + (i.quantity || 1), 0) : 1,
        o.status || 'Completed',
        Number(o.totalAmount || 0).toFixed(2),
      ].map(escapeCsv).join(','));
    });

    const csvContent = csvRows.join('\r\n');
    const filename = `Z-Report-${targetDate}.csv`;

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
