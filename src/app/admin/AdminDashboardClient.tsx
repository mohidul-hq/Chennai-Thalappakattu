'use client';

import { useState, useMemo, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Zap,
  Users,
  FileSpreadsheet,
  QrCode,
  ChevronRight,
  TrendingUp,
  TrendingDown,
  Receipt,
  UtensilsCrossed,
  RefreshCw,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import TableQrModal from '@/components/admin/TableQrModal';
import ZReportModal from '@/components/admin/ZReportModal';
import TableSeatingModal from '@/components/admin/TableSeatingModal';
import { OfflineStorage } from '@/lib/offline/offlineStorage';
import { getOrders, getDailySalesSummary } from '@/app/actions';

interface AdminDashboardClientProps {
  items: any[];
  categories: any[];
  visitorCount?: number;
  settings?: any;
  orders?: any[];
  salesSummary?: any;
}

export default function AdminDashboardClient({
  items: initialItems,
  categories,
  visitorCount = 0,
  settings,
  orders: initialOrders = [],
  salesSummary: initialSalesSummary,
}: AdminDashboardClientProps) {
  const router = useRouter();
  const [items, setItems] = useState<any[]>(() => {
    if (Array.isArray(initialItems) && initialItems.length > 0) return initialItems;
    return OfflineStorage.getCachedMenuCatalog()?.items || [];
  });

  const [orders, setOrders] = useState<any[]>(() => {
    if (Array.isArray(initialOrders)) return initialOrders;
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('hotel_pos_cached_active_orders');
        if (cached) return JSON.parse(cached);
      } catch {}
    }
    return [];
  });

  const [salesSummary, setSalesSummary] = useState<any>(initialSalesSummary || null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdatedTime, setLastUpdatedTime] = useState<string>('');

  useEffect(() => {
    if (Array.isArray(initialItems) && initialItems.length > 0) {
      setItems(initialItems);
      OfflineStorage.cacheMenuCatalog(categories || [], initialItems);
    }
  }, [initialItems, categories]);

  useEffect(() => {
    if (Array.isArray(initialOrders)) {
      setOrders(initialOrders);
    }
  }, [initialOrders]);

  useEffect(() => {
    if (initialSalesSummary) {
      setSalesSummary(initialSalesSummary);
    }
  }, [initialSalesSummary]);

  // Live polling for real-time dashboard updates
  const fetchFreshData = useCallback(async (isManual = false) => {
    if (isManual) setIsRefreshing(true);
    try {
      const [freshOrders, freshSummary] = await Promise.all([
        getOrders().catch(() => null),
        getDailySalesSummary().catch(() => null),
      ]);
      if (Array.isArray(freshOrders)) {
        setOrders(freshOrders);
      }
      if (freshSummary) {
        setSalesSummary(freshSummary);
      }
      const now = new Date();
      setLastUpdatedTime(now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    } catch (e) {
      console.warn('Dashboard live sync note:', e);
    } finally {
      if (isManual) setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchFreshData(false);
    const interval = setInterval(() => {
      fetchFreshData(false);
    }, 5000);
    return () => clearInterval(interval);
  }, [fetchFreshData]);

  const [isTableQrOpen, setIsTableQrOpen] = useState(false);
  const [isZReportOpen, setIsZReportOpen] = useState(false);
  const [isTableSeatingOpen, setIsTableSeatingOpen] = useState(false);
  const [formattedDate, setFormattedDate] = useState('');

  useEffect(() => {
    const now = new Date();
    setFormattedDate(
      now.toLocaleDateString('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    );
  }, []);

  const restaurantName = settings?.restaurantName?.trim() || 'FlowPOS';

  const isCancelledOrder = (o: any) => {
    if (!o) return false;
    const s = String(o.status || '').toLowerCase().trim();
    return s === 'cancelled' || s === 'canceled' || s === 'void' || Boolean(o.cancelledAt);
  };

  // 100% Real metrics computation from live orders & verified sales summary
  const todayRevenue = useMemo(() => {
    if (salesSummary?.totalRevenue !== undefined && salesSummary?.totalRevenue !== null) {
      return Number(salesSummary.totalRevenue) || 0;
    }
    return orders
      .filter((o) => !isCancelledOrder(o))
      .reduce((acc, o) => acc + Number(o.totalAmount || o.finalAmount || o.subtotal || 0), 0);
  }, [salesSummary, orders]);

  const todayOrdersCount = useMemo(() => {
    if (salesSummary?.totalOrders !== undefined && salesSummary?.totalOrders !== null) {
      return Number(salesSummary.totalOrders) || 0;
    }
    return orders.filter((o) => !isCancelledOrder(o)).length;
  }, [salesSummary, orders]);

  const dineInCount = useMemo(() => {
    if (salesSummary?.dineInOrders !== undefined && salesSummary?.dineInOrders !== null) {
      return Number(salesSummary.dineInOrders) || 0;
    }
    return orders.filter(
      (o) =>
        !isCancelledOrder(o) &&
        (o.orderType === 'Dine-In' ||
          (o.tableNumber && !String(o.tableNumber).toLowerCase().includes('takeaway')))
    ).length;
  }, [salesSummary, orders]);

  const takeawayCount = useMemo(() => {
    if (salesSummary?.takeawayOrders !== undefined && salesSummary?.takeawayOrders !== null) {
      return Number(salesSummary.takeawayOrders) || 0;
    }
    return orders.filter(
      (o) =>
        !isCancelledOrder(o) &&
        (o.orderType === 'Takeaway' ||
          String(o.tableNumber || '').toLowerCase().includes('takeaway'))
    ).length;
  }, [salesSummary, orders]);

  const activeOrders = useMemo(() => {
    return orders.filter((o) => o && !isCancelledOrder(o) && (o.status === 'New' || o.status === 'Preparing'));
  }, [orders]);

  const kitchenQueueCount = activeOrders.length;
  const newOrdersCount = orders.filter((o) => o && !isCancelledOrder(o) && o.status === 'New').length;

  const avgOrderValue = useMemo(() => {
    if (todayOrdersCount > 0 && todayRevenue > 0) {
      return Math.round(todayRevenue / todayOrdersCount);
    }
    return 0;
  }, [todayRevenue, todayOrdersCount]);

  // Real % comparison vs yesterday's actual shift revenue
  const yesterdayRevenue = Number(salesSummary?.yesterdayRevenue || 0);
  const revenueComparison = useMemo(() => {
    if (yesterdayRevenue > 0) {
      const diff = todayRevenue - yesterdayRevenue;
      const pct = (diff / yesterdayRevenue) * 100;
      const isPositive = pct >= 0;
      return {
        text: `${isPositive ? '+' : ''}${pct.toFixed(1)}% vs yesterday`,
        isPositive,
        subtext: `₹${Math.round(yesterdayRevenue).toLocaleString('en-IN')} yesterday`,
      };
    }
    if (todayRevenue > 0) {
      return {
        text: 'New sales today',
        isPositive: true,
        subtext: 'First sales recorded',
      };
    }
    return {
      text: '0% vs yesterday',
      isPositive: true,
      subtext: 'No sales recorded yet',
    };
  }, [todayRevenue, yesterdayRevenue]);

  // Real Payment Breakdown from today's orders & shift summary
  const cashRev = useMemo(() => {
    if (salesSummary?.cashRevenue !== undefined && salesSummary?.cashRevenue !== null) {
      return Number(salesSummary.cashRevenue) || 0;
    }
    return orders
      .filter((o) => !isCancelledOrder(o))
      .reduce((acc, o) => {
        const mode = String(o.paymentMode || 'Cash').toLowerCase();
        if (mode === 'split' && o.splitPayment) {
          return acc + (Number(o.splitPayment.cashAmount) || 0);
        }
        return mode === 'cash' ? acc + Number(o.totalAmount || o.finalAmount || 0) : acc;
      }, 0);
  }, [salesSummary, orders]);

  const upiRev = useMemo(() => {
    if (salesSummary?.upiRevenue !== undefined && salesSummary?.upiRevenue !== null) {
      return Number(salesSummary.upiRevenue) || 0;
    }
    return orders
      .filter((o) => !isCancelledOrder(o))
      .reduce((acc, o) => {
        const mode = String(o.paymentMode || '').toLowerCase();
        if (mode === 'split' && o.splitPayment) {
          return acc + (Number(o.splitPayment.upiAmount) || 0);
        }
        return mode === 'upi' ? acc + Number(o.totalAmount || o.finalAmount || 0) : acc;
      }, 0);
  }, [salesSummary, orders]);

  const cardRev = useMemo(() => {
    if (salesSummary?.cardRevenue !== undefined && salesSummary?.cardRevenue !== null) {
      return Number(salesSummary.cardRevenue) || 0;
    }
    return orders
      .filter((o) => !isCancelledOrder(o))
      .reduce((acc, o) => {
        const mode = String(o.paymentMode || '').toLowerCase();
        if (mode === 'split' && o.splitPayment) {
          return acc + (Number(o.splitPayment.cardAmount) || 0);
        }
        return mode === 'card' ? acc + Number(o.totalAmount || o.finalAmount || 0) : acc;
      }, 0);
  }, [salesSummary, orders]);

  // Real Recent Orders from today's orders
  const recentOrders = useMemo(() => {
    const validOrders = orders.filter((o) => !isCancelledOrder(o));
    if (validOrders.length > 0) {
      return [...validOrders]
        .slice(-5)
        .reverse()
        .map((o, idx) => {
          const orderId =
            o.orderId ||
            o.invoiceNo ||
            o.id ||
            `ORD-${String(idx + 1000).substring(0, 6).toUpperCase()}`;
          const isTakeaway =
            o.orderType === 'Takeaway' ||
            String(o.tableNumber || '').toLowerCase().includes('takeaway');
          const amount = Number(o.totalAmount || o.finalAmount || o.subtotal || 0);
          return {
            id: o.id || o._id || idx,
            orderId,
            type: isTakeaway
              ? 'Takeaway'
              : o.tableNumber
              ? `Table ${o.tableNumber}`
              : 'Dine-In',
            amount,
            status: o.status || 'New',
          };
        });
    }
    return [];
  }, [orders]);

  // Real Top Dishes from today's sales summary or orders
  const topDishes: Array<{ name: string; soldCount: number }> = useMemo(() => {
    if (
      salesSummary?.topSellingItems &&
      Array.isArray(salesSummary.topSellingItems) &&
      salesSummary.topSellingItems.length > 0
    ) {
      return salesSummary.topSellingItems
        .slice(0, 5)
        .map((it: any) => ({
          name: it.name,
          soldCount: it.quantity || it.soldCount || 0,
        }))
        .filter((it: any) => it.soldCount > 0);
    }

    // Calculate from orders
    const itemMap = new Map<string, number>();
    orders.forEach((o) => {
      if (o && !isCancelledOrder(o) && Array.isArray(o.items)) {
        o.items.forEach((it: any) => {
          if (it.isVoided) return;
          const current = itemMap.get(it.name) || 0;
          itemMap.set(it.name, current + Number(it.quantity || 1));
        });
      }
    });

    if (itemMap.size > 0) {
      return Array.from(itemMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, soldCount]) => ({ name, soldCount }));
    }

    return [];
  }, [salesSummary, orders]);

  // Real Hourly Sales performance computed from today's orders
  const hourlyData = useMemo(() => {
    const buckets: Record<string, number> = {
      '09': 0,
      '11': 0,
      '13': 0,
      '15': 0,
      '17': 0,
      '19': 0,
      '21': 0,
      '23': 0,
    };
    const hourLabels = ['09', '11', '13', '15', '17', '19', '21', '23'];

    orders.forEach((o) => {
      if (!o || isCancelledOrder(o)) return;
      const ts = o.createdAt || (o.kotBatches && o.kotBatches[0]?.timestamp);
      if (!ts) return;
      const h = new Date(ts).getHours();
      const amount = Number(o.totalAmount || o.finalAmount || o.subtotal || 0);

      if (h <= 10) buckets['09'] += amount;
      else if (h <= 12) buckets['11'] += amount;
      else if (h <= 14) buckets['13'] += amount;
      else if (h <= 16) buckets['15'] += amount;
      else if (h <= 18) buckets['17'] += amount;
      else if (h <= 20) buckets['19'] += amount;
      else if (h <= 22) buckets['21'] += amount;
      else buckets['23'] += amount;
    });

    return hourLabels.map((hour) => ({
      hour,
      sales: Math.round(buckets[hour]),
    }));
  }, [orders]);

  // SVG chart dimensions
  const svgWidth = 800;
  const svgHeight = 160;
  const paddingX = 40;
  const paddingY = 24;
  const maxSales = Math.max(...hourlyData.map((d) => d.sales), 0);

  const points = hourlyData.map((d, index) => {
    const x = paddingX + (index / (hourlyData.length - 1)) * (svgWidth - paddingX * 2);
    const y =
      maxSales > 0
        ? svgHeight - paddingY - (d.sales / maxSales) * (svgHeight - paddingY * 2)
        : svgHeight - paddingY;
    return { x, y, hour: d.hour, sales: d.sales };
  });

  const pathD = points.reduce((acc, curr, index) => {
    if (index === 0) return `M ${curr.x} ${curr.y}`;
    const prev = points[index - 1];
    const cpX1 = prev.x + (curr.x - prev.x) / 2;
    const cpY1 = prev.y;
    const cpX2 = prev.x + (curr.x - prev.x) / 2;
    const cpY2 = curr.y;
    return `${acc} C ${cpX1} ${cpY1}, ${cpX2} ${cpY2}, ${curr.x} ${curr.y}`;
  }, '');

  const areaD = `${pathD} L ${points[points.length - 1].x} ${svgHeight - paddingY} L ${points[0].x} ${svgHeight - paddingY} Z`;

  return (
    <div className="flex flex-col gap-5 w-full">
      {/* Modals */}
      <TableQrModal
        isOpen={isTableQrOpen}
        onClose={() => setIsTableQrOpen(false)}
        restaurantName={restaurantName}
      />
      <ZReportModal
        isOpen={isZReportOpen}
        onClose={() => setIsZReportOpen(false)}
        restaurantName={restaurantName}
      />
      <TableSeatingModal
        isOpen={isTableSeatingOpen}
        onClose={() => setIsTableSeatingOpen(false)}
        liveOrders={orders}
        tableCount={settings?.pos?.tableCount}
        settings={settings}
        onSelectTableAndClient={(tbl) => {
          router.push('/admin/pos');
        }}
      />

      {/* Page Header: Overview + Date + Quick Actions */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Overview
            </h1>
            <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Live Sync
            </span>
          </div>
          <p className="text-sm text-muted-foreground mt-0.5">
            {formattedDate || 'Today'}
            {lastUpdatedTime && (
              <span className="text-xs text-muted-foreground/70 ml-2">
                &bull; Updated at {lastUpdatedTime}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Manual Refresh Button */}
          <button
            onClick={() => fetchFreshData(true)}
            disabled={isRefreshing}
            title="Refresh Live Data"
            className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-foreground hover:bg-slate-100 dark:hover:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-blue-600' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          {/* Quick Tools Pills */}
          <div className="hidden md:flex items-center gap-1.5 mr-1">
            <button
              onClick={() => setIsTableSeatingOpen(true)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-foreground hover:bg-slate-100 dark:hover:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Tables</span>
            </button>
            <button
              onClick={() => setIsZReportOpen(true)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-foreground hover:bg-slate-100 dark:hover:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Z-Report</span>
            </button>
            <button
              onClick={() => setIsTableQrOpen(true)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-foreground hover:bg-slate-100 dark:hover:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Table QRs</span>
            </button>
          </div>

          {/* Small Open POS Button */}
          <Link
            href="/admin/pos"
            className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-medium px-3.5 py-2 rounded-lg text-xs shadow-xs transition-all active:scale-95 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5 fill-current" />
            <span>Open POS</span>
          </Link>
        </div>
      </div>

      {/* 4-Card KPI Row - 100% Real Live Restaurant Data */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Today's sales */}
        <div className="bg-card border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs flex flex-col justify-between">
          <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground flex items-center justify-between">
            <span>Today’s sales</span>
            <span className="text-[10px] text-muted-foreground font-mono">Live</span>
          </div>
          <div className="text-2xl font-bold tracking-tight text-foreground mt-3 font-mono">
            ₹{Math.round(todayRevenue).toLocaleString('en-IN')}
          </div>
          <div
            className={`text-xs font-medium mt-1 flex items-center gap-1 ${
              revenueComparison.isPositive
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {revenueComparison.isPositive ? (
              <TrendingUp className="w-3.5 h-3.5" />
            ) : (
              <TrendingDown className="w-3.5 h-3.5" />
            )}
            <span>{revenueComparison.text}</span>
          </div>
        </div>

        {/* KPI 2: Orders */}
        <div className="bg-card border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs flex flex-col justify-between">
          <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground flex items-center justify-between">
            <span>Orders</span>
            <span className="text-[10px] text-muted-foreground font-mono">Today</span>
          </div>
          <div className="text-2xl font-bold tracking-tight text-foreground mt-3 font-mono">
            {todayOrdersCount}
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            {dineInCount} dine-in &bull; {takeawayCount} takeaway
          </div>
        </div>

        {/* KPI 3: Kitchen queue */}
        <div className="bg-card border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs flex flex-col justify-between">
          <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground flex items-center justify-between">
            <span>Kitchen queue</span>
            <span className="text-[10px] text-muted-foreground font-mono">Live</span>
          </div>
          <div className="text-2xl font-bold tracking-tight text-foreground mt-3 font-mono">
            {kitchenQueueCount}
          </div>
          <div className="text-xs text-blue-600 dark:text-blue-400 font-medium mt-1">
            {newOrdersCount} new &bull; {Math.max(0, kitchenQueueCount - newOrdersCount)} preparing
          </div>
        </div>

        {/* KPI 4: Average order */}
        <div className="bg-card border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs flex flex-col justify-between">
          <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground flex items-center justify-between">
            <span>Average order</span>
            <span className="text-[10px] text-muted-foreground font-mono">Today</span>
          </div>
          <div className="text-2xl font-bold tracking-tight text-foreground mt-3 font-mono">
            ₹{avgOrderValue.toLocaleString('en-IN')}
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            {todayOrdersCount > 0 ? `Across ${todayOrdersCount} orders` : 'No orders yet today'}
          </div>
        </div>
      </section>

      {/* Two-Column Section: Recent orders (left) & Top dishes (right) */}
      <section className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* Left Card: Recent orders (3 cols) */}
        <div className="lg:col-span-3 bg-card border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-foreground">Recent orders</h2>
              {recentOrders.length > 0 && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono">
                  {recentOrders.length}
                </span>
              )}
            </div>
            <Link
              href="/admin/orders"
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-medium"
            >
              <span>View all</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 flex-1">
            {recentOrders.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground flex flex-col items-center justify-center gap-2">
                <Receipt className="w-8 h-8 text-slate-300 dark:text-slate-700" />
                <p className="font-medium text-foreground">No orders placed today yet</p>
                <p className="text-[11px] text-muted-foreground">
                  Orders placed in POS or online menu will appear here in real-time.
                </p>
              </div>
            ) : (
              recentOrders.map((order) => (
                <div
                  key={order.orderId}
                  className="px-5 py-3.5 flex items-center justify-between hover:bg-slate-50/60 dark:hover:bg-slate-900/40 transition-colors"
                >
                  <div className="flex items-center gap-4">
                    <span className="font-mono text-sm font-medium text-blue-600 dark:text-blue-400">
                      {order.orderId}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {order.type}
                    </span>
                  </div>

                  <div className="flex items-center gap-4">
                    <span className="text-sm font-medium font-mono text-foreground">
                      ₹{order.amount.toLocaleString('en-IN')}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-medium leading-none ${
                        order.status === 'Completed'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                          : order.status === 'Cancelled'
                          ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400'
                          : 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400'
                      }`}
                    >
                      {order.status}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right Card: Top dishes (2 cols) */}
        <div className="lg:col-span-2 bg-card border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">Top dishes</h2>
            <Link
              href="/admin/menu-items"
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-medium"
            >
              <span>Menu</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 flex-1">
            {topDishes.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground flex flex-col items-center justify-center gap-2">
                <UtensilsCrossed className="w-8 h-8 text-slate-300 dark:text-slate-700" />
                <p className="font-medium text-foreground">No dishes sold today yet</p>
                <p className="text-[11px] text-muted-foreground">
                  As orders are prepared and served, top items will rank here.
                </p>
              </div>
            ) : (
              topDishes.map((dish, idx) => (
                <div
                  key={dish.name}
                  className="px-5 py-3.5 flex items-center justify-between hover:bg-slate-50/60 dark:hover:bg-slate-900/40 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-5 h-5 rounded flex items-center justify-center text-xs font-bold ${
                        idx === 0
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className="text-sm font-medium text-foreground truncate max-w-[170px] sm:max-w-[200px]">
                      {dish.name}
                    </span>
                  </div>

                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    {dish.soldCount} sold
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* "Sales today" Card with real-time hourly performance line chart & verified payment modes */}
      <section className="bg-card border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Sales today</h2>
            <p className="text-xs text-muted-foreground">
              Total Today: <span className="font-mono font-semibold text-foreground">₹{Math.round(todayRevenue).toLocaleString('en-IN')}</span>
            </p>
          </div>
          <span className="text-xs text-muted-foreground font-mono">Hourly Performance</span>
        </div>

        {/* Dynamic SVG Line Chart */}
        <div className="w-full h-44 relative flex items-center justify-center overflow-hidden">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-full overflow-visible"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="blueGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2563eb" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#2563eb" stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Horizontal Grid lines */}
            {[0.25, 0.5, 0.75].map((ratio) => (
              <line
                key={ratio}
                x1={paddingX}
                y1={svgHeight * ratio}
                x2={svgWidth - paddingX}
                y2={svgHeight * ratio}
                stroke="currentColor"
                strokeOpacity="0.06"
                strokeDasharray="4 4"
              />
            ))}

            {/* Shaded Area */}
            {maxSales > 0 && <path d={areaD} fill="url(#blueGradient)" />}

            {/* Line Path */}
            <path
              d={pathD}
              fill="none"
              stroke="#2563eb"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Interactive Points */}
            {points.map((p, i) => (
              <g key={i}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r="4"
                  fill="#ffffff"
                  stroke="#2563eb"
                  strokeWidth="2.5"
                  className="hover:r-6 transition-all cursor-pointer"
                >
                  <title>{`${p.hour}:00 - ₹${p.sales.toLocaleString('en-IN')}`}</title>
                </circle>
              </g>
            ))}
          </svg>
        </div>

        {/* Time X-Axis Markers */}
        <div className="flex justify-between px-8 text-[11px] text-muted-foreground font-mono pt-1 border-t border-slate-100 dark:border-slate-800/60">
          {hourlyData.map((h) => (
            <span key={h.hour}>{h.hour}:00</span>
          ))}
        </div>

        {/* Real Payment Breakdown Legend */}
        <div className="flex items-center gap-6 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs text-muted-foreground flex-wrap">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-blue-600" />
            <span className="font-medium text-foreground">Cash</span>
            <span className="font-mono font-medium">₹{Math.round(cashRev).toLocaleString('en-IN')}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span className="font-medium text-foreground">UPI</span>
            <span className="font-mono font-medium">₹{Math.round(upiRev).toLocaleString('en-IN')}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            <span className="font-medium text-foreground">Card</span>
            <span className="font-mono font-medium">₹{Math.round(cardRev).toLocaleString('en-IN')}</span>
          </div>
        </div>
      </section>
    </div>
  );
}
