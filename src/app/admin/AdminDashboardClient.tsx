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
  LayoutGrid,
  CheckCircle2,
  Clock,
  CreditCard,
  Banknote,
  Smartphone,
  Percent,
  Plus,
  ShoppingBag,
  ArrowUpRight,
  Search,
  Calendar,
  RotateCcw,
  User,
  UserPlus,
  Printer,
  ChevronDown,
  X,
  Utensils,
  Download,
  FileText,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import TableQrModal from '@/components/admin/TableQrModal';
import ZReportModal from '@/components/admin/ZReportModal';
import TableSeatingModal from '@/components/admin/TableSeatingModal';
import { OfflineStorage } from '@/lib/offline/offlineStorage';
import { getOrders, getDailySalesSummary, syncAndVerifyAllReportsAction } from '@/app/actions';
import { PrinterService } from '@/lib/printer/PrinterService';

const normalizeTableNumber = (val: string | number | null | undefined): string => {
  if (val === null || val === undefined) return '';
  return String(val)
    .trim()
    .toLowerCase()
    .replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '')
    .replace(/^0+(\d+)/, '$1')
    .trim();
};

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
      } catch { }
    }
    return [];
  });

  const [salesSummary, setSalesSummary] = useState<any>(initialSalesSummary || null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdatedTime, setLastUpdatedTime] = useState<string>('');

  // Table Status Quick Overview & Selected Table state
  const [selectedDashboardTable, setSelectedDashboardTable] = useState<string>('1');
  const [tableSearchQuery, setTableSearchQuery] = useState<string>('');
  const [tableStatusFilter, setTableStatusFilter] = useState<'all' | 'available' | 'occupied' | 'cleaning'>('all');


  const [tableActionLoading, setTableActionLoading] = useState<string | null>(null);
  const [dashboardToast, setDashboardToast] = useState<string>('');

  const [cleaningTables, setCleaningTables] = useState<Set<string>>(() => {
    try {
      const saved = typeof window !== 'undefined' ? localStorage.getItem('hotel_pos_cleaning_tables') : null;
      return saved ? new Set(JSON.parse(saved)) : new Set<string>();
    } catch {
      return new Set<string>();
    }
  });

  const showDashboardToast = (msg: string) => {
    setDashboardToast(msg);
    setTimeout(() => setDashboardToast(''), 3500);
  };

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
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchFreshData(false);
    }, 20000);

    const handleVisibility = () => {
      if (!document.hidden) fetchFreshData(false);
    };
    document.addEventListener('visibilitychange', handleVisibility);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        bc = new BroadcastChannel('hotel_pos_auto_print');
        bc.onmessage = () => {
          fetchFreshData(false);
        };
      }
    } catch {}

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (bc) bc.close();
    };
  }, [fetchFreshData]);

  const [isTableQrOpen, setIsTableQrOpen] = useState(false);
  const [isZReportOpen, setIsZReportOpen] = useState(false);
  const [isTableSeatingOpen, setIsTableSeatingOpen] = useState(false);
  const [isSyncingReports, setIsSyncingReports] = useState(false);
  const [formattedDate, setFormattedDate] = useState('');

  const handleSyncAuditData = async () => {
    setIsSyncingReports(true);
    setDashboardToast('Syncing all historical data with database...');
    try {
      const res = await syncAndVerifyAllReportsAction();
      if (res.success) {
        setDashboardToast(res.message || 'All report data verified correctly');
        await fetchFreshData(true);
      }
    } catch (e: any) {
      setDashboardToast('Sync failed: ' + e.message);
    } finally {
      setIsSyncingReports(false);
    }
  };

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

  // Configured table count from settings
  const configuredTableCount = Math.max(1, Number(settings?.pos?.tableCount) || 12);

  // Active Occupied Tables Map
  const activeTablesMap = useMemo(() => {
    const map = new Map<string, any[]>();
    (orders || []).forEach((o) => {
      const s = String(o?.status || '').toLowerCase().trim();
      const isSettled =
        o?.isSettled === true ||
        (s === 'completed' && (!o?.paymentMode || String(o?.paymentMode).toLowerCase() !== 'pending')) ||
        s === 'paid' ||
        String(o?.paymentStatus || '').toLowerCase() === 'paid';
      if (!isCancelledOrder(o) && !isSettled) {
        if (o?.orderType === 'Takeaway' || String(o?.orderType || '').toLowerCase() === 'takeaway') return;
        const t = normalizeTableNumber(o?.tableNumber);
        if (t && !t.includes('takeaway')) {
          const list = map.get(t) || [];
          list.push(o);
          map.set(t, list);
        }
      }
    });
    return map;
  }, [orders]);

  const dynamicTableNumbers = useMemo(() => {
    return Array.from({ length: configuredTableCount }, (_, i) => (i + 1).toString());
  }, [configuredTableCount]);

  const totalOccupiedTables = activeTablesMap.size;

  const totalCleaningTablesCount = useMemo(() => {
    let count = 0;
    cleaningTables.forEach((t) => {
      const clean = normalizeTableNumber(t);
      const orders = activeTablesMap.get(clean) || [];
      if (orders.length === 0) {
        count++;
      }
    });
    return count;
  }, [cleaningTables, activeTablesMap]);

  const totalAvailableTables = Math.max(0, configuredTableCount - totalOccupiedTables - totalCleaningTablesCount);
  const occupancyPercentage = Math.round((totalOccupiedTables / configuredTableCount) * 100);

  const filteredQuickTables = useMemo(() => {
    return dynamicTableNumbers.filter((t) => {
      const clean = normalizeTableNumber(t);
      const ordersOnT = activeTablesMap.get(clean) || [];
      const isOcc = ordersOnT.length > 0;
      const isCln = !isOcc && cleaningTables.has(clean);

      if (tableStatusFilter === 'occupied' && !isOcc) return false;
      if (tableStatusFilter === 'available' && (isOcc || isCln)) return false;
      if (tableStatusFilter === 'cleaning' && !isCln) return false;

      if (tableSearchQuery.trim()) {
        const q = tableSearchQuery.trim().toLowerCase();
        const matchTable = clean.includes(normalizeTableNumber(q)) || `table ${clean}`.includes(q) || `t${clean}`.includes(q);
        const matchOrder = ordersOnT.some((o) =>
          String(o.invoiceNo || o.id || '').toLowerCase().includes(q) ||
          String(o.customerName || '').toLowerCase().includes(q) ||
          String(o.waiterName || '').toLowerCase().includes(q)
        );
        if (!matchTable && !matchOrder) return false;
      }

      return true;
    });
  }, [dynamicTableNumbers, activeTablesMap, cleaningTables, tableStatusFilter, tableSearchQuery]);

  const selectedCleanT = normalizeTableNumber(selectedDashboardTable) || (dynamicTableNumbers[0] || '1');
  const selectedTableOrders = activeTablesMap.get(selectedCleanT) || [];
  const isSelectedOccupied = selectedTableOrders.length > 0;
  const isSelectedCleaning = !isSelectedOccupied && cleaningTables.has(selectedCleanT);
  const selectedPrimaryOrder = selectedTableOrders[0];
  const selectedTableTotal = selectedTableOrders.reduce((sum, o) => sum + (Number(o.totalAmount || o.finalAmount || 0)), 0);
  const selectedTableGuests = selectedTableOrders.reduce((sum, o) => sum + (Number(o.guestCount || o.guests || 1)), 0);
  const selectedSeatedTs = selectedPrimaryOrder?.createdAt || selectedPrimaryOrder?.timestamp;
  const selectedSeatedMinutes = selectedSeatedTs ? Math.floor((Date.now() - new Date(selectedSeatedTs).getTime()) / 60000) : 0;

  const handleSeatSelectedTable = (t: string) => {
    const clean = normalizeTableNumber(t);
    router.push(`/admin/pos?table=${clean}&isNew=true&guestName=Guest 1`);
  };

  const handleOpenSelectedOrder = (t: string, orderId?: string) => {
    const clean = normalizeTableNumber(t);
    const params = new URLSearchParams();
    if (clean) params.set('table', clean);
    if (orderId) params.set('orderId', orderId);
    router.push(`/admin/pos?${params.toString()}`);
  };

  const handleToggleCleaning = (t: string) => {
    const clean = normalizeTableNumber(t);
    setCleaningTables((prev) => {
      const next = new Set(prev);
      if (next.has(clean)) {
        next.delete(clean);
        showDashboardToast(`Table T${clean} marked Clean & Ready`);
      } else {
        next.add(clean);
        showDashboardToast(`Table T${clean} marked for Cleaning`);
      }
      try {
        localStorage.setItem('hotel_pos_cleaning_tables', JSON.stringify(Array.from(next)));
      } catch { }
      return next;
    });
  };

  const handlePrintBill = async (order: any, tableNum: string) => {
    if (!order) return;
    setTableActionLoading(`print-${order.id}`);
    try {
      showDashboardToast(`Printing bill for Table T${tableNum}...`);
      const restaurantDetails = {
        name: restaurantName,
        address: settings?.address,
        phone: settings?.phone,
        gstin: settings?.gstin,
        fssai: settings?.fssai,
      };
      const printConfig = {
        ...settings?.printer,
        windowsPrinterName: settings?.printer?.frontDeskPrinterName || settings?.printer?.windowsPrinterName || '',
      };
      const res = await PrinterService.printCustomerBill(order, restaurantDetails, false, printConfig);
      if (res && res.success) {
        showDashboardToast(`Customer bill printed for Table T${tableNum}!`);
      } else {
        showDashboardToast(res?.message || 'Bill printed');
      }
    } catch (err: any) {
      showDashboardToast(err?.message || 'Print triggered');
    } finally {
      setTableActionLoading(null);
    }
  };

  const activeFloorTabRevenue = useMemo(() => {
    let rev = 0;
    activeTablesMap.forEach((ordersList) => {
      ordersList.forEach((o) => {
        rev += Number(o.totalAmount || o.finalAmount || 0);
      });
    });
    return rev;
  }, [activeTablesMap]);

  const totalSeatedGuests = useMemo(() => {
    let guests = 0;
    activeTablesMap.forEach((ordersList) => {
      ordersList.forEach((o) => {
        guests += Number(o.guestCount || o.guests || 1);
      });
    });
    return guests;
  }, [activeTablesMap]);

  const occupiedTablesSummaryList = useMemo(() => {
    const list: Array<{
      table: string;
      guestName: string;
      amount: number;
      ordersCount: number;
      durationMinutes: number;
    }> = [];
    activeTablesMap.forEach((ordersList, tableKey) => {
      const primary = ordersList[0];
      const totalAmt = ordersList.reduce((acc, o) => acc + (Number(o.totalAmount || o.finalAmount || 0)), 0);
      const seatedTs = primary?.createdAt || primary?.timestamp;
      const duration = seatedTs ? Math.floor((Date.now() - new Date(seatedTs).getTime()) / 60000) : 0;
      list.push({
        table: tableKey,
        guestName: primary?.customerName || (ordersList.length > 1 ? `${ordersList.length} Clients` : 'Guest'),
        amount: totalAmt,
        ordersCount: ordersList.length,
        durationMinutes: duration,
      });
    });
    return list.sort((a, b) => Number(a.table) - Number(b.table));
  }, [activeTablesMap]);

  // Tax (GST 5%) & Discount Totals
  const totalTaxCollected = useMemo(() => {
    return orders
      .filter((o) => !isCancelledOrder(o))
      .reduce((acc, o) => acc + (Number(o.taxAmount) || 0), 0);
  }, [orders]);

  const totalDiscountGiven = useMemo(() => {
    return orders
      .filter((o) => !isCancelledOrder(o))
      .reduce((acc, o) => acc + (Number(o.discountAmount) || 0), 0);
  }, [orders]);

  const totalNetSales = Math.max(0, todayRevenue - totalTaxCollected);

  // Payment method totals & visual percentage shares
  const totalRecordedPayments = cashRev + upiRev + cardRev;
  const cashPct = totalRecordedPayments > 0 ? Math.round((cashRev / totalRecordedPayments) * 100) : 0;
  const upiPct = totalRecordedPayments > 0 ? Math.round((upiRev / totalRecordedPayments) * 100) : 0;
  const cardPct = totalRecordedPayments > 0 ? Math.round((cardRev / totalRecordedPayments) * 100) : 0;

  // Order types revenue breakdown
  const dineInRevenue = useMemo(() => {
    return orders
      .filter((o) => !isCancelledOrder(o) && (o.orderType === 'Dine-In' || (o.tableNumber && !String(o.tableNumber).toLowerCase().includes('takeaway'))))
      .reduce((acc, o) => acc + Number(o.totalAmount || o.finalAmount || 0), 0);
  }, [orders]);

  const takeawayRevenue = useMemo(() => {
    return orders
      .filter((o) => !isCancelledOrder(o) && (o.orderType === 'Takeaway' || String(o.tableNumber || '').toLowerCase().includes('takeaway')))
      .reduce((acc, o) => acc + Number(o.totalAmount || o.finalAmount || 0), 0);
  }, [orders]);

  const qrOrdersCount = useMemo(() => {
    return orders.filter((o) => !isCancelledOrder(o) && (Boolean(o.deviceId) || Boolean(o.trackingToken))).length;
  }, [orders]);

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

      {/* Toast Notification */}
      {dashboardToast && (
        <div className="fixed top-5 right-5 z-50 bg-slate-900 text-white dark:bg-white dark:text-slate-900 px-4 py-2.5 rounded-xl shadow-lg text-xs font-medium flex items-center gap-2 animate-in fade-in slide-in-from-top-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
          <span>{dashboardToast}</span>
        </div>
      )}

      {/* Prominent Sticky Operations Header */}
      <header className="sticky top-0 z-20 -mx-4 sm:-mx-6 -mt-4 sm:-mt-6 px-4 sm:px-6 py-3 bg-background/95 backdrop-blur-md border-b border-border shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              Operations Dashboard
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Live Sync
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-2">
            <span>{formattedDate || 'Today'}</span>
            {lastUpdatedTime && (
              <>
                <span className="text-muted-foreground/40">&bull;</span>
                <span className="font-mono text-[11px] text-muted-foreground">Updated {lastUpdatedTime}</span>
              </>
            )}
          </p>
        </div>

        {/* Sticky Prominent Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Prominent Refresh Button */}
          <button
            onClick={() => fetchFreshData(true)}
            disabled={isRefreshing}
            title="Refresh Live Data"
            className="px-3 py-1.5 text-xs font-semibold text-foreground bg-card hover:bg-muted rounded-lg border border-border shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-95"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#c59b27]' : 'text-muted-foreground'}`} />
            <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>

          {/* Table QRs Trigger */}
          <button
            onClick={() => setIsTableQrOpen(true)}
            className="px-3 py-1.5 text-xs font-semibold text-foreground bg-card hover:bg-muted rounded-lg border border-border shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
            title="Generate and print Table QR Codes"
          >
            <QrCode className="w-3.5 h-3.5 text-muted-foreground" />
            <span>Table QRs</span>
          </button>

          {/* Floor Plan & Tables Trigger */}
          <button
            onClick={() => setIsTableSeatingOpen(true)}
            className="px-3 py-1.5 text-xs font-semibold text-foreground bg-card hover:bg-muted rounded-lg border border-border shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
            title="Open Floor Plan & Seating"
          >
            <Users className="w-3.5 h-3.5 text-muted-foreground" />
            <span>Floor Plan</span>
          </button>

          {/* Z-Reports Audit Trigger */}
          <button
            onClick={() => setIsZReportOpen(true)}
            className="px-3 py-1.5 text-xs font-semibold text-foreground bg-card hover:bg-muted rounded-lg border border-border shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
            title="Open Z-Reports & Shift Audit (F8)"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#c59b27]" />
            <span>Z-Reports</span>
          </button>

          {/* Quick Download 6-Month Data */}
          <a
            href="/api/admin/reports/download?range=6months"
            download
            className="px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 rounded-lg border border-emerald-500/30 shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
            title="Download 6-Month Consolidated Shift Audit (.CSV)"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Download 6M Data</span>
          </a>

          {/* Open POS Primary Button */}
          <Link
            href="/admin/pos"
            className="flex items-center gap-1.5 bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 font-bold px-3.5 py-1.5 rounded-lg text-xs shadow-xs transition-all active:scale-95 cursor-pointer"
            title="Open POS Terminal (F2)"
          >
            <Zap className="w-3.5 h-3.5 fill-current" />
            <span>Open POS (F2)</span>
          </Link>
        </div>
      </header>

      {/* Distinct, Top-Level KPI Cards (Row 1) - 60-30-10 System */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Today's Net Sales */}
        <div className="bg-card border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs flex flex-col justify-between">
          <div className="text-xs font-medium text-muted-foreground flex items-center justify-between">
            <span>Today’s net sales</span>

          </div>
          <div className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground mt-3 font-mono tabular-nums">
            ₹{Math.round(todayRevenue).toLocaleString('en-IN')}
          </div>
          <div
            className={`text-xs font-medium mt-2 flex items-center gap-1.5 ${revenueComparison.isPositive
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

        {/* KPI 2: Total Orders */}
        <div className="bg-card border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs flex flex-col justify-between">
          <div className="text-xs font-medium text-muted-foreground flex items-center justify-between">
            <span>Total orders</span>

          </div>
          <div className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground mt-3 font-mono tabular-nums">
            {todayOrdersCount}
          </div>
          <div className="text-xs text-muted-foreground mt-2 flex items-center gap-2">
            <span className="font-medium text-foreground">{dineInCount} Dine-In</span>
            <span>&bull;</span>
            <span className="font-medium text-foreground">{takeawayCount} Takeaway</span>
          </div>
        </div>

        {/* KPI 3: Floor & Table Occupancy */}
        <div className="bg-card border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs flex flex-col justify-between">
          <div className="text-xs font-medium text-muted-foreground flex items-center justify-between">
            <span>Floor occupancy</span>
            <span className={`text-[10px] font-medium px-2 py-0.5 rounded-md ${occupancyPercentage > 75
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
              }`}>
              {occupancyPercentage}%
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground mt-3 font-mono tabular-nums">
            {totalOccupiedTables} <span className="text-base text-muted-foreground font-normal">/ {configuredTableCount} Tables</span>
          </div>
          <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden mt-2">
            <div
              className="bg-[#c59b27] h-full transition-all duration-300"
              style={{ width: `${Math.min(100, occupancyPercentage)}%` }}
            />
          </div>
          <div className="text-[11px] text-muted-foreground mt-1 flex items-center justify-between">
            <span className="text-emerald-600 dark:text-emerald-400 font-medium">{totalAvailableTables} Available</span>
            <span className="font-medium">{totalOccupiedTables} Seated</span>
          </div>
        </div>

        {/* KPI 4: Kitchen Queue & Avg Order */}
        <div className="bg-card border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs flex flex-col justify-between">
          <div className="text-xs font-medium text-muted-foreground flex items-center justify-between">
            <span>Kitchen queue</span>

          </div>
          <div className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground mt-3 font-mono flex items-baseline gap-2">
            <span>{kitchenQueueCount}</span>
            <span className="text-xs font-normal text-muted-foreground">KOT tickets</span>
          </div>
          <div className="text-xs text-muted-foreground mt-2 flex items-center justify-between">
            <span className="text-[#c59b27] font-semibold">{newOrdersCount} New Orders</span>
            <span className="font-mono">Avg: ₹{avgOrderValue.toLocaleString('en-IN')}</span>
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* DYNAMIC TABLE STATUS QUICK OVERVIEW & SELECTED TABLE (FIRST ACCESS VIEW)  */}
      {/* ========================================================================= */}
      <section className="bg-card border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-5 shadow-xs space-y-4">
        {/* Top Control Bar (Search, Live Date, Live Time, Status Filters, Floor Layout, Refresh) */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Left: Search input */}
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Find table, guest, or order ID"
              value={tableSearchQuery}
              onChange={(e) => setTableSearchQuery(e.target.value)}
              className="w-full pl-9 pr-8 py-2 text-xs bg-background border border-slate-200 dark:border-slate-800 rounded-lg placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-[#c59b27] focus:border-[#c59b27] transition-all text-foreground shadow-2xs font-medium"
            />
            {tableSearchQuery && (
              <button
                onClick={() => setTableSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Right: Status Filters, Floor Layout, Refresh */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Segmented Filter Control */}
            <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs">
              <button
                onClick={() => setTableStatusFilter('all')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${tableStatusFilter === 'all'
                    ? 'bg-background text-foreground font-bold shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                All <span className="font-mono ml-0.5 text-[11px]">{configuredTableCount}</span>
              </button>
              <button
                onClick={() => setTableStatusFilter('available')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${tableStatusFilter === 'available'
                    ? 'bg-emerald-600 text-white font-bold shadow-2xs'
                    : 'text-emerald-700 dark:text-emerald-400 hover:text-emerald-800'
                  }`}
              >
                Available <span className="font-mono ml-0.5 text-[11px]">{totalAvailableTables}</span>
              </button>
              <button
                onClick={() => setTableStatusFilter('occupied')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${tableStatusFilter === 'occupied'
                    ? 'bg-red-600 text-white font-bold shadow-2xs'
                    : 'text-red-700 dark:text-red-400 hover:text-red-800'
                  }`}
              >
                Occupied <span className="font-mono ml-0.5 text-[11px]">{totalOccupiedTables}</span>
              </button>
              {totalCleaningTablesCount > 0 && (
                <button
                  onClick={() => setTableStatusFilter('cleaning')}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${tableStatusFilter === 'cleaning'
                      ? 'bg-slate-700 text-white font-bold shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-700'
                    }`}
                >
                  Cleaning <span className="font-mono ml-0.5 text-[11px]">{totalCleaningTablesCount}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Dynamic Table Cards Strip (T1 to Tn) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-12 gap-2">
          {filteredQuickTables.map((t) => {
            const clean = normalizeTableNumber(t);
            const ordersOnT = activeTablesMap.get(clean) || [];
            const isOcc = ordersOnT.length > 0;
            const isCln = !isOcc && cleaningTables.has(clean);
            const isSelected = selectedCleanT === clean;
            const primaryOrder = ordersOnT[0];
            const tableTotal = ordersOnT.reduce((sum, o) => sum + (Number(o.totalAmount || o.finalAmount || 0)), 0);
            const guestName = primaryOrder?.customerName || (ordersOnT.length > 1 ? `${ordersOnT.length} Orders` : 'Guest');

            return (
              <div
                key={clean}
                onClick={() => setSelectedDashboardTable(clean)}
                className={`p-2.5 rounded-xl border transition-all cursor-pointer flex flex-col justify-between select-none min-h-[66px] ${isSelected
                    ? isOcc
                      ? 'bg-red-500/15 dark:bg-red-500/25 border-red-500 ring-2 ring-red-500 shadow-sm scale-[1.03]'
                      : isCln
                        ? 'bg-slate-100 dark:bg-slate-800 border-slate-500 ring-2 ring-slate-500 shadow-sm scale-[1.03]'
                        : 'bg-emerald-50 dark:bg-emerald-950/70 border-emerald-500 ring-2 ring-emerald-600 shadow-sm scale-[1.03]'
                    : isOcc
                      ? 'bg-red-500/10 dark:bg-red-500/15 border-red-500/30 hover:border-red-500/60 hover:bg-red-500/20 text-red-900 dark:text-red-300'
                      : isCln
                        ? 'bg-slate-100/70 dark:bg-slate-800/40 border-slate-300 dark:border-slate-700 hover:border-slate-400 text-slate-700 dark:text-slate-300'
                        : 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/60 hover:border-emerald-400 hover:bg-emerald-100/60 text-emerald-900 dark:text-emerald-200'
                  }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs">
                    T{clean}
                  </span>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${isOcc
                        ? 'bg-red-600 animate-pulse'
                        : isCln
                          ? 'bg-slate-400'
                          : 'bg-emerald-500'
                      }`}
                  />
                </div>

                <div className="mt-1 flex items-center justify-between text-[10px]">
                  {isOcc ? (
                    <>
                      <span className="font-mono font-bold text-red-600">
                        ₹{Math.round(tableTotal)}
                      </span>
                      <span className="text-muted-foreground truncate max-w-[50px]">
                        {guestName}
                      </span>
                    </>
                  ) : isCln ? (
                    <span className="text-slate-600 dark:text-slate-400 font-medium">Cleaning</span>
                  ) : (
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">Ready</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* ========================================================= */}
        {/* MAIN CONTENT / SELECTED TABLE DETAILS AREA                */}
        {/* ========================================================= */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-background/80 dark:bg-slate-900/40 p-4 sm:p-5 shadow-xs transition-all">
          {/* Header row of selected table */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800/80">
            <div className="flex items-center gap-3">
              <div
                className={`w-12 h-12 rounded-xl flex items-center justify-center font-bold text-lg shadow-xs shrink-0 ${isSelectedOccupied
                    ? 'bg-red-600 text-white shadow-xs'
                    : isSelectedCleaning
                      ? 'bg-slate-800 text-slate-300 dark:bg-slate-800 border border-slate-700 shadow-xs'
                      : 'bg-emerald-600 text-white shadow-emerald-500/20'
                  }`}
              >
                T{selectedCleanT}
              </div>

              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-lg font-bold text-foreground">
                    Table T{selectedCleanT}
                  </h2>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${isSelectedOccupied
                        ? 'bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30'
                        : isSelectedCleaning
                          ? 'bg-slate-100 text-slate-700 dark:bg-slate-800/80 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                          : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${isSelectedOccupied
                          ? 'bg-red-600 animate-pulse'
                          : isSelectedCleaning
                            ? 'bg-slate-400'
                            : 'bg-emerald-500'
                        }`}
                    />
                    {isSelectedOccupied
                      ? 'Occupied'
                      : isSelectedCleaning
                        ? 'Cleaning'
                        : 'Available'}
                  </span>
                </div>

                <p className="text-xs text-muted-foreground mt-0.5">
                  {isSelectedOccupied ? (
                    <span>
                      Customer: <strong className="text-foreground font-semibold">{selectedPrimaryOrder?.customerName || 'Guest'}</strong>
                      {selectedPrimaryOrder?.waiterName && ` · Waiter: ${selectedPrimaryOrder.waiterName}`}
                      {selectedSeatedMinutes > 0 && ` · Seated for ${selectedSeatedMinutes} minutes`}
                      {selectedTableGuests > 1 && ` · ${selectedTableGuests} Guests`}
                    </span>
                  ) : isSelectedCleaning ? (
                    'Table is being cleaned and sanitized before seating new guests.'
                  ) : (
                    'Table is vacant, sanitized, and ready for guests to be seated.'
                  )}
                </p>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
              {isSelectedOccupied ? (
                <>
                  <button
                    onClick={() => handlePrintBill(selectedPrimaryOrder, selectedCleanT)}
                    disabled={tableActionLoading === `print-${selectedPrimaryOrder?.id}`}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-background hover:bg-slate-100 dark:hover:bg-slate-800 text-foreground transition-all flex items-center gap-1.5 shadow-2xs active:scale-95 cursor-pointer disabled:opacity-50"
                  >
                    <Printer className={`w-3.5 h-3.5 ${tableActionLoading === `print-${selectedPrimaryOrder?.id}` ? 'animate-spin' : ''}`} />
                    <span>Print Bill</span>
                  </button>

                  <button
                    onClick={() => handleOpenSelectedOrder(selectedCleanT, selectedPrimaryOrder?.id)}
                    className="px-4 py-2 text-xs font-bold rounded-lg bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 transition-all flex items-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
                  >
                    <Zap className="w-3.5 h-3.5 fill-current" />
                    <span>Open in POS / Bill</span>
                  </button>
                </>
              ) : isSelectedCleaning ? (
                <button
                  onClick={() => handleToggleCleaning(selectedCleanT)}
                  className="px-4 py-2 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-all flex items-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Mark Clean &amp; Ready</span>
                </button>
              ) : (
                <>
                  <button
                    onClick={() => handleToggleCleaning(selectedCleanT)}
                    className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-background hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-all flex items-center gap-1.5 shadow-2xs active:scale-95 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-amber-500" />
                    <span>Mark Cleaning</span>
                  </button>

                  <button
                    onClick={() => handleSeatSelectedTable(selectedCleanT)}
                    className="px-4 py-2 text-xs font-bold rounded-lg bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 transition-all flex items-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Seat Guests at T{selectedCleanT}</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Details Body */}
          {isSelectedOccupied ? (
            <div className="mt-4 space-y-4">
              {/* 3 Metric Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl border border-slate-100 dark:border-slate-800/80">
                  <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                    <User className="w-3 h-3 text-blue-600" />
                    <span>Guest Information</span>
                  </div>
                  <div className="text-sm font-bold text-foreground mt-1 truncate">
                    {selectedPrimaryOrder?.customerName || 'Walk-in Guest'}
                    {selectedPrimaryOrder?.waiterName && ` · Waiter: ${selectedPrimaryOrder.waiterName}`}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {selectedTableGuests} Guest(s) seated
                  </div>
                </div>

                <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl border border-slate-100 dark:border-slate-800/80">
                  <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                    <Receipt className="w-3 h-3 text-emerald-600" />
                    <span>Running Bill Total</span>
                  </div>
                  <div className="text-base font-bold text-foreground font-mono mt-1 text-emerald-600 dark:text-emerald-400">
                    ₹{Math.round(selectedTableTotal).toLocaleString('en-IN')}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {selectedTableOrders.length} active order ticket(s)
                  </div>
                </div>

                <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl border border-slate-100 dark:border-slate-800/80">
                  <div className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
                    <Clock className="w-3 h-3 text-amber-600" />
                    <span>Active Order ID</span>
                  </div>
                  <div className="text-sm font-bold text-foreground font-mono mt-1 truncate">
                    #{selectedPrimaryOrder?.invoiceNo || selectedPrimaryOrder?.orderId || selectedPrimaryOrder?.id || 'ORD-ACTIVE'}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">Unsettled active order</div>
                </div>
              </div>

              {/* Ordered Items Preview */}
              <div className="pt-1">
                <div className="text-xs font-medium text-muted-foreground mb-2 flex items-center justify-between">
                  <span>Active dishes on table T{selectedCleanT}:</span>
                  <span className="text-[11px] font-mono text-muted-foreground">
                    {selectedTableOrders.reduce((acc, o) => acc + (Array.isArray(o.items) ? o.items.length : 0), 0)} items
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto scrollbar-thin">
                  {selectedTableOrders.flatMap((o) => (Array.isArray(o.items) ? o.items : [])).map((it: any, idx: number) => (
                    <div
                      key={idx}
                      className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-background text-xs shadow-2xs"
                    >
                      <Utensils className="w-3 h-3 text-muted-foreground" />
                      <span className="font-semibold text-foreground">{it.name}</span>
                      <span className="px-1.5 py-0.2 rounded-md bg-slate-100 dark:bg-slate-800 font-mono font-medium text-[11px]">
                        x{it.quantity}
                      </span>
                      <span className="font-mono text-muted-foreground text-[11px]">
                        ₹{Number(it.price || 0) * Number(it.quantity || 1)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : isSelectedCleaning ? (
            <div className="mt-4 p-4 rounded-xl border border-dashed border-amber-200 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/20 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <RotateCcw className="w-5 h-5 text-amber-600 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                    Table T{selectedCleanT} is currently marked for Cleaning
                  </div>
                  <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                    Sanitization in progress. Once staff has finished wiping and setting up the table, mark it clean and ready.
                  </div>
                </div>
              </div>
              <button
                onClick={() => handleToggleCleaning(selectedCleanT)}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white shrink-0 cursor-pointer shadow-xs"
              >
                Done Cleaning
              </button>
            </div>
          ) : (
            <div className="mt-4 p-4 rounded-xl border border-dashed border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/30 dark:bg-emerald-950/10 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                    Table T{selectedCleanT} is Clean &amp; Available
                  </div>
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5">
                    Ready for incoming guests. Click &quot;Seat Guests&quot; to begin taking orders on POS.
                  </div>
                </div>
              </div>
              <button
                onClick={() => handleSeatSelectedTable(selectedCleanT)}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shrink-0 cursor-pointer shadow-xs flex items-center gap-1.5"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Seat Guests</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* ========================================================= */}
      {/* DETAILED RESTAURANT REPORTS: Financials, Payment & Channels */}
      {/* ========================================================= */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Report Card 1: Detailed Financial & Tax Breakdown */}
        <div className="bg-card border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800/80">
              <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Financial summary</span>
              </span>

            </div>

            <div className="space-y-2.5 mt-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Gross Sales:</span>
                <span className="font-mono font-semibold text-foreground">
                  ₹{Math.round(todayRevenue + totalDiscountGiven).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Net Sales:</span>
                <span className="font-mono font-semibold text-foreground">
                  ₹{Math.round(totalNetSales).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">GST Tax (5%):</span>
                <span className="font-mono font-medium text-emerald-600 dark:text-emerald-400">
                  +₹{Math.round(totalTaxCollected).toLocaleString('en-IN')}
                </span>
              </div>
              {totalDiscountGiven > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Discounts Granted:</span>
                  <span className="font-mono font-medium text-rose-600 dark:text-rose-400">
                    -₹{Math.round(totalDiscountGiven).toLocaleString('en-IN')}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800/80">
                <span className="font-semibold text-foreground">Total Revenue Today:</span>
                <span className="font-mono font-semibold text-sm tabular-nums text-[#c59b27] dark:text-[#e0b73c]">
                  ₹{Math.round(todayRevenue).toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Avg Spend / Order:</span>
            <span className="font-mono font-semibold text-foreground">₹{avgOrderValue.toLocaleString('en-IN')}</span>
          </div>
        </div>

        {/* Report Card 2: Payment Modes Split & Share */}
        <div className="bg-card border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800/80">
              <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Payment channels</span>
              </span>
              <span className="text-[10px] font-mono text-muted-foreground bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full">
                {totalRecordedPayments > 0 ? `₹${Math.round(totalRecordedPayments).toLocaleString('en-IN')}` : 'Live'}
              </span>
            </div>

            {/* Visual segmented share bar */}
            <div className="w-full bg-slate-100 dark:bg-slate-800/60 rounded-full h-2.5 overflow-hidden flex my-3">
              <div
                className="bg-emerald-500 h-full transition-all duration-300"
                style={{ width: `${upiPct}%` }}
                title={`UPI: ${upiPct}%`}
              />
              <div
                className="bg-blue-600 h-full transition-all duration-300"
                style={{ width: `${cashPct}%` }}
                title={`Cash: ${cashPct}%`}
              />
              <div
                className="bg-amber-500 h-full transition-all duration-300"
                style={{ width: `${cardPct}%` }}
                title={`Card: ${cardPct}%`}
              />
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between p-1.5 rounded-lg bg-slate-50/60 dark:bg-slate-900/40">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  <span className="font-medium text-foreground">UPI / QR Payment</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-foreground">₹{Math.round(upiRev).toLocaleString('en-IN')}</span>
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 font-mono">({upiPct}%)</span>
                </div>
              </div>

              <div className="flex items-center justify-between p-1.5 rounded-lg bg-slate-50/60 dark:bg-slate-900/40">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
                  <span className="font-medium text-foreground">Cash Register</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-foreground">₹{Math.round(cashRev).toLocaleString('en-IN')}</span>
                  <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 font-mono">({cashPct}%)</span>
                </div>
              </div>

              <div className="flex items-center justify-between p-1.5 rounded-lg bg-slate-50/60 dark:bg-slate-900/40">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                  <span className="font-medium text-foreground">Card Terminal</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-foreground">₹{Math.round(cardRev).toLocaleString('en-IN')}</span>
                  <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 font-mono">({cardPct}%)</span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Primary Collection:</span>
            <span className="font-semibold text-foreground">
              {upiRev >= cashRev && upiRev >= cardRev ? 'UPI Digital' : cashRev >= cardRev ? 'Cash' : 'Card'}
            </span>
          </div>
        </div>

        {/* Report Card 3: Order Channels & Kitchen Velocity */}
        <div className="bg-card border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800/80">
              <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                <UtensilsCrossed className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Service channels</span>
              </span>
              <span className="text-[10px] font-mono text-muted-foreground bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full">
                {todayOrdersCount} Orders
              </span>
            </div>

            <div className="space-y-2.5 mt-3 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span className="text-muted-foreground">Dine-In Service:</span>
                </div>
                <div className="text-right">
                  <span className="font-mono font-semibold text-foreground">
                    {dineInCount} orders
                  </span>
                  <span className="text-[11px] text-muted-foreground font-mono ml-1.5">
                    (₹{Math.round(dineInRevenue).toLocaleString('en-IN')})
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-500" />
                  <span className="text-muted-foreground">Takeaway (Parcel):</span>
                </div>
                <div className="text-right">
                  <span className="font-mono font-semibold text-foreground">
                    {takeawayCount} orders
                  </span>
                  <span className="text-[11px] text-muted-foreground font-mono ml-1.5">
                    (₹{Math.round(takeawayRevenue).toLocaleString('en-IN')})
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <QrCode className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                  <span className="text-muted-foreground">Table QR Orders:</span>
                </div>
                <span className="font-mono font-bold text-purple-600 dark:text-purple-400">
                  {qrOrdersCount} placed
                </span>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800/80">
                <span className="text-muted-foreground">Active Kitchen Queue:</span>
                <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                  {kitchenQueueCount} tickets cooking
                </span>
              </div>
            </div>
          </div>

          <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Kitchen Workload:</span>
            <span className={`font-semibold ${kitchenQueueCount > 5 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
              {kitchenQueueCount > 5 ? 'Heavy Queue' : 'Normal Flow'}
            </span>
          </div>
        </div>
      </section>

      {/* ========================================================= */}
      {/* EXECUTIVE SHIFT AUDIT & REPORT DOWNLOADS */}
      {/* ========================================================= */}
      <section className="bg-card border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border/80">
          <div>
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#c59b27]" />
              <h2 className="text-base font-bold text-foreground">
                Financial Audit &amp; Multi-Month Reports Export
              </h2>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Download audited CSV spreadsheets for tax filing, 6-month historical analysis, and daily Z-reports
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setIsZReportOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-xs cursor-pointer transition-all active:scale-95"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Open Z-Reports Audit</span>
            </button>
            <button
              onClick={handleSyncAuditData}
              disabled={isSyncingReports}
              className="px-3 py-1.5 rounded-xl border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all active:scale-95"
              title="Verify and synchronize all historical data"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-blue-500 ${isSyncingReports ? 'animate-spin' : ''}`} />
              <span>Sync All Data</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
          {/* Card 1: 6-Month Z-Report Audit */}
          <div className="p-3.5 rounded-xl border border-border/80 bg-background/50 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#c59b27]" />
                  <span>6-Month Audit CSV</span>
                </span>
                <span className="text-[10px] bg-[#c59b27]/20 text-[#c59b27] px-1.5 py-0.5 rounded font-mono font-bold">
                  180 Days
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Day-by-day revenue, cash, UPI, card, taxes, and top dishes sold across the last 6 months.
              </p>
            </div>
            <a
              href="/api/admin/reports/download?range=6months"
              download
              className="w-full py-1.5 rounded-lg bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download 6M Audit (.CSV)</span>
            </a>
          </div>

          {/* Card 2: 6-Month Order Transactions */}
          <div className="p-3.5 rounded-xl border border-border/80 bg-background/50 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-blue-500" />
                  <span>6-Month Orders Log</span>
                </span>
                <span className="text-[10px] bg-blue-500/20 text-blue-400 px-1.5 py-0.5 rounded font-mono font-bold">
                  All Orders
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Every individual order placed, table, payment mode, split details, and itemized dish receipts.
              </p>
            </div>
            <a
              href="/api/admin/reports/download?range=6months&type=orders"
              download
              className="w-full py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Orders Log (.CSV)</span>
            </a>
          </div>

          {/* Card 3: 7-Day Fast Audit */}
          <div className="p-3.5 rounded-xl border border-border/80 bg-background/50 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                  <span>7-Day Shift Audit</span>
                </span>
                <span className="text-[10px] bg-emerald-500/20 text-emerald-400 px-1.5 py-0.5 rounded font-mono font-bold">
                  Weekly
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Recent 7-day consolidated shift audit with daily cash reconciliation and weekly sales totals.
              </p>
            </div>
            <a
              href="/api/admin/reports/download?range=7days"
              download
              className="w-full py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download 7-Day CSV</span>
            </a>
          </div>

          {/* Card 4: Today's Shift Snapshot */}
          <div className="p-3.5 rounded-xl border border-border/80 bg-background/50 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Receipt className="w-3.5 h-3.5 text-purple-500" />
                  <span>Today's Z-Report</span>
                </span>
                <span className="text-[10px] bg-purple-500/20 text-purple-400 px-1.5 py-0.5 rounded font-mono font-bold">
                  Live Shift
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Instant snapshot of today's active shift with dish sales and order transaction audit.
              </p>
            </div>
            <a
              href="/api/admin/reports/download?date=today"
              download
              className="w-full py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Today (.CSV)</span>
            </a>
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
              className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 font-medium"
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
                    <span className="font-mono text-sm font-bold font-mono text-foreground">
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
                      className={`px-2 py-0.5 rounded text-[11px] font-medium leading-none ${order.status === 'Completed'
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
              className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 font-medium"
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
                      className={`w-5 h-5 rounded flex items-center justify-center text-xs font-semibold ${idx === 0 ? 'bg-[#c59b27] text-slate-950'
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
                <stop offset="0%" stopColor="#c59b27" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#c59b27" stopOpacity="0.0" />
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
              stroke="#c59b27"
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
                  stroke="#c59b27"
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
