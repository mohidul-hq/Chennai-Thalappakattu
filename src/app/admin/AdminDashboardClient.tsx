'use client';

import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Search,
  X,
  RefreshCw,
} from 'lucide-react';
import { OfflineStorage } from '@/lib/offline/offlineStorage';
import {
  offlineSyncEngine,
  mergeWithOfflineOrders,
  assertDbPersisted,
  withDbTimeout,
} from '@/lib/offline/offlineSync';
import { OfflineOrder } from '@/lib/offline/types';
import {
  getOrders,
  getAdminOrders,
  getDailySalesSummary,
  syncAndVerifyAllReportsAction,
  placeOrder,
  settleMultipleOrders,
  mergeTableOrders,
  recordOrderPrint,
} from '@/app/actions';
import { PrinterService } from '@/lib/printer/PrinterService';
import { markBillAsPrinted } from '@/lib/printer/printerStorage';
import { operationalStore, tombstoneOrderIds, bindOperationalOrders } from '@/lib/operational/operationalStore';
import {
  getSqliteActiveOrders,
  getSqliteDailySalesClient,
  settleOrderInSqlite,
  getSqliteTableSeats,
  releaseSqliteTableSeat,
  isElectronDesktop,
} from '@/lib/electronSqlite';
import { getBusinessDateKey } from '@/lib/reports';

const normalizeTableNumber = (val: string | number | null | undefined): string => {
  if (val === null || val === undefined) return '';
  return String(val)
    .trim()
    .toLowerCase()
    .replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '')
    .replace(/^0+(\d+)/, '$1')
    .trim();
};

const formatInr = (amount: number): string => {
  return '₹' + Math.round(amount || 0).toLocaleString('en-IN');
};

const isCancelledOrder = (o: any) => {
  if (!o) return false;
  const s = String(o.status || '').toLowerCase().trim();
  return s === 'cancelled' || s === 'canceled' || s === 'void' || Boolean(o.cancelledAt);
};

const isTakeawayOrder = (o: any) => {
  if (!o || isCancelledOrder(o)) return false;
  const ot = String(o.orderType || '').toLowerCase().trim();
  const tbl = String(o.tableNumber || '').toLowerCase().trim();
  return ot === 'takeaway' || tbl.includes('takeaway') || tbl.includes('parcel');
};

/**
 * Checks whether an order was placed by customer scanning table QR code
 */
const isQrCustomerOrder = (o: any) => {
  if (!o || isCancelledOrder(o)) return false;
  if (o.isCustomerOrder === true) return true;
  if (o.source === 'customer' || o.source === 'qr-online' || o.source === 'online') return true;
  if ((Boolean(o.deviceId) || Boolean(o.trackingToken)) && !o.isPosOrder && o.source !== 'pos' && o.source !== 'pos-sqlite') {
    return true;
  }
  return false;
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
  visitorCount: _visitorCount = 0,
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

  // Full list of today's orders (settled + running + cancelled) so Dashboard KPIs,
  // Dine-in / Takeaway / QR channel totals, Recent Orders & Hourly Sales never lose settled bills.
  const [todayAllOrders, setTodayAllOrders] = useState<any[]>(() => {
    return Array.isArray(initialOrders) ? initialOrders : [];
  });

  const [salesSummary, setSalesSummary] = useState<any>(initialSalesSummary || null);
  const [currentTime, setCurrentTime] = useState<number>(0);

  // Table Floor Matrix state
  const [selectedDashboardTable, setSelectedDashboardTable] = useState<string>('1');
  const [selectedOrderIdPerTable, setSelectedOrderIdPerTable] = useState<Record<string, string>>({});
  const [tableSearchQuery, setTableSearchQuery] = useState<string>('');
  const [tableStatusFilter, setTableStatusFilter] = useState<'all' | 'available' | 'occupied' | 'cleaning'>('all');
  const [tableActionLoading, setTableActionLoading] = useState<string | null>(null);

  // Cleaning tables state
  const [cleaningTables, setCleaningTables] = useState<Set<string>>(() => {
    try {
      const saved = typeof window !== 'undefined' ? localStorage.getItem('hotel_pos_cleaning_tables') : null;
      return saved ? new Set(JSON.parse(saved)) : new Set<string>();
    } catch {
      return new Set<string>();
    }
  });

  // Toasts
  const [dashboardToast, setDashboardToast] = useState<string>('');
  const toastTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const showDashboardToast = useCallback((msg: string) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setDashboardToast(msg);
    toastTimeoutRef.current = setTimeout(() => {
      setDashboardToast('');
    }, 2800);
  }, []);

  // Modals state
  const [isSyncingReports, setIsSyncingReports] = useState(false);

  // Quick POS Order Modal (F2) state
  const [isPosModalOpen, setIsPosModalOpen] = useState(false);
  const [posTarget, setPosTarget] = useState<string>('takeaway');
  const [posPayment, setPosPayment] = useState<'upi' | 'cash' | 'card'>('upi');
  const [posDish, setPosDish] = useState<string>('Butter Chicken & Naan');
  const [posAmount, setPosAmount] = useState<number>(640);
  const [posWater, setPosWater] = useState<string>('');

  // Hourly chart tooltip state
  const [chartTooltip, setChartTooltip] = useState<{
    show: boolean;
    x: number;
    y: number;
    label: string;
    val: number;
  }>({ show: false, x: 0, y: 0, label: '', val: 0 });

  useEffect(() => {
    if (Array.isArray(initialItems) && initialItems.length > 0) {
      setItems(initialItems);
      OfflineStorage.cacheMenuCatalog(categories || [], initialItems);
    }
  }, [initialItems, categories]);

  useEffect(() => {
    if (Array.isArray(initialOrders)) {
      setOrders(initialOrders);
      setTodayAllOrders(initialOrders);
    }
  }, [initialOrders]);

  useEffect(() => {
    if (initialSalesSummary) {
      setSalesSummary(initialSalesSummary);
    }
  }, [initialSalesSummary]);

  // Date and live timer
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(now.getTime());
    };
    updateTime();
    const interval = setInterval(updateTime, 30000);
    return () => clearInterval(interval);
  }, []);

  // Live polling for real-time dashboard updates (SQLite-first on Electron, MongoDB fallback)
  const fetchFreshData = useCallback(async (isManual = false) => {
    try {
      if (isElectronDesktop()) {
        const todayKey = getBusinessDateKey();
        const [allSqlite, sqliteSales] = await Promise.all([
          getSqliteActiveOrders({ limit: 500, includeSettled: true, businessDateKey: todayKey }).catch(() => null),
          getSqliteDailySalesClient(todayKey).catch(() => null),
        ]);
        await operationalStore.reconcile(isManual).catch(() => {});
        if (Array.isArray(allSqlite)) {
          setTodayAllOrders(allSqlite);
        }
        if (sqliteSales) {
          setSalesSummary({
            dateKey: todayKey,
            totalOrders: sqliteSales.totalOrders,
            dineInOrders: sqliteSales.dineInOrders,
            takeawayOrders: sqliteSales.takeawayOrders,
            completedOrders: sqliteSales.completedOrders,
            cancelledOrders: sqliteSales.cancelledOrders,
            totalRevenue: sqliteSales.totalRevenue,
            cashRevenue: sqliteSales.cashRevenue,
            upiRevenue: sqliteSales.upiRevenue,
            cardRevenue: sqliteSales.cardRevenue,
            totalDiscount: sqliteSales.totalDiscount,
            totalTax: sqliteSales.totalTax,
            topSellingItems: (sqliteSales.itemsSold || []).slice(0, 10).map((it: any) => ({
              name: it.name,
              quantity: it.quantity,
              amount: it.totalAmount,
            })),
          });
        } else {
          // Fallback to server/MongoDB if SQLite IPC failed
          const freshSummary = await getDailySalesSummary().catch(() => null);
          if (freshSummary) setSalesSummary(freshSummary);
        }
        if (isManual) {
          showDashboardToast('Dashboard data synchronized from SQLite');
        }
        return;
      }

      const [freshOrders, freshTodayAll, freshSummary] = await Promise.all([
        getOrders().catch(() => null),
        getAdminOrders({ dateRange: 'today' }).catch(() => null),
        getDailySalesSummary().catch(() => null),
      ]);
      if (Array.isArray(freshOrders)) {
        const merged = await mergeWithOfflineOrders(freshOrders);
        operationalStore.reconcileRemoteSnapshot(merged);
      }
      if (Array.isArray(freshTodayAll)) {
        setTodayAllOrders(freshTodayAll);
      }
      if (freshSummary) {
        setSalesSummary(freshSummary);
      }
      if (isManual) {
        showDashboardToast('Dashboard data synchronized');
      }
    } catch (e) {
      console.warn('Dashboard live sync note:', e);
    }
  }, [showDashboardToast]);

  // ============================================================
  // CENTRALIZED OPERATIONAL STORE SUBSCRIPTION
  // Active floor occupancy & kitchen queue flow from the shared store.
  // Today's full orders (settled + active) and sales summary refresh separately
  // so completed Dine-In, Takeaway & QR orders never disappear from KPIs.
  // ============================================================
  useEffect(() => {
    const unsubscribe = bindOperationalOrders(setOrders);
    return unsubscribe;
  }, []);

  useEffect(() => {
    const fetchSummaryAndTodayOrders = async () => {
      try {
        if (isElectronDesktop()) {
          const todayKey = getBusinessDateKey();
          const [allSqlite, sqliteSales] = await Promise.all([
            getSqliteActiveOrders({ limit: 500, includeSettled: true, businessDateKey: todayKey }).catch(() => null),
            getSqliteDailySalesClient(todayKey).catch(() => null),
          ]);
          if (Array.isArray(allSqlite)) setTodayAllOrders(allSqlite);
          if (sqliteSales) {
            setSalesSummary({
              dateKey: todayKey,
              totalOrders: sqliteSales.totalOrders,
              dineInOrders: sqliteSales.dineInOrders,
              takeawayOrders: sqliteSales.takeawayOrders,
              completedOrders: sqliteSales.completedOrders,
              cancelledOrders: sqliteSales.cancelledOrders,
              totalRevenue: sqliteSales.totalRevenue,
              cashRevenue: sqliteSales.cashRevenue,
              upiRevenue: sqliteSales.upiRevenue,
              cardRevenue: sqliteSales.cardRevenue,
              totalDiscount: sqliteSales.totalDiscount,
              totalTax: sqliteSales.totalTax,
              topSellingItems: (sqliteSales.itemsSold || []).slice(0, 10).map((it: any) => ({
                name: it.name,
                quantity: it.quantity,
                amount: it.totalAmount,
              })),
            });
            return;
          }
          // Fallback to server/MongoDB if SQLite IPC failed
          const [freshSummary, freshTodayAll] = await Promise.all([
            getDailySalesSummary().catch(() => null),
            !Array.isArray(allSqlite) ? getAdminOrders({ dateRange: 'today' }).catch(() => null) : Promise.resolve(null),
          ]);
          if (freshSummary) setSalesSummary(freshSummary);
          if (Array.isArray(freshTodayAll)) setTodayAllOrders(freshTodayAll);
          return;
        }
        const [freshSummary, freshTodayAll] = await Promise.all([
          getDailySalesSummary().catch(() => null),
          getAdminOrders({ dateRange: 'today' }).catch(() => null),
        ]);
        if (freshSummary) setSalesSummary(freshSummary);
        if (Array.isArray(freshTodayAll)) setTodayAllOrders(freshTodayAll);
      } catch {}
    };
    fetchSummaryAndTodayOrders();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchSummaryAndTodayOrders();
    }, 10000);

    const handleVisibility = () => {
      if (!document.hidden) fetchSummaryAndTodayOrders();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    let bc: BroadcastChannel | null = null;
    let bcOp: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        bc = new BroadcastChannel('hotel_pos_auto_print');
        bc.onmessage = () => {
          fetchSummaryAndTodayOrders();
        };
        bcOp = new BroadcastChannel('hotel_pos_operational');
        bcOp.onmessage = () => {
          fetchSummaryAndTodayOrders();
        };
      }
    } catch {}

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (bc) bc.close();
      if (bcOp) bcOp.close();
    };
  }, []);

  // Global F2 and Escape Key listeners
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (!isInput && e.key === 'F2') {
        e.preventDefault();
        setIsPosModalOpen((prev) => !prev);
        return;
      }

      if (e.key === 'Escape') {
        if (isPosModalOpen) {
          e.preventDefault();
          setIsPosModalOpen(false);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPosModalOpen]);

  const restaurantName = settings?.restaurantName?.trim() || 'Chennai Thalappakattu';

  // Configured table count (default 20 like reference sample)
  const configuredTableCount = Math.max(1, Number(settings?.pos?.tableCount) || 20);

  // Active Occupied Tables Map
  const activeTablesMap = useMemo(() => {
    const map = new Map<string, any[]>();
    (orders || []).forEach((o) => {
      const s = String(o?.status || '').toLowerCase().trim();
      const isSettled =
        o?.isSettled === true ||
        s === 'completed' ||
        s === 'paid' ||
        String(o?.paymentStatus || '').toLowerCase() === 'paid';
      if (!isCancelledOrder(o) && !isSettled) {
        // Senior Dev Architecture: Check if takeaway parcel is linked to a dining table
        const linkedT = o?.linkedTable ? normalizeTableNumber(o?.linkedTable) : null;
        const rawTable = String(o?.tableNumber || '');
        const matchTableParcel = rawTable.match(/table\s*(\d+|[a-zA-Z0-9]+)\s*\(parcel/i);
        const extractedTable = matchTableParcel ? normalizeTableNumber(matchTableParcel[1]) : null;
        const targetTable = linkedT || extractedTable;

        if (isTakeawayOrder(o)) {
          // If takeaway parcel is linked to a table (e.g. Table 4), group it under Table 4!
          if (targetTable && !targetTable.includes('takeaway')) {
            const list = map.get(targetTable) || [];
            list.push(o);
            map.set(targetTable, list);
          }
          return;
        }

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

  // Dynamic table numbers list: ['1', '2', ..., '20']
  const dynamicTableNumbers = useMemo(() => {
    return Array.from({ length: configuredTableCount }, (_, i) => (i + 1).toString());
  }, [configuredTableCount]);

  // Unified non-cancelled orders for CURRENT business day only (resets cleanly at 2:00 AM IST)
  const currentBusinessDate = getBusinessDateKey();
  const validOrders = useMemo(() => {
    const map = new Map<string, any>();
    const isCurrentBusinessDay = (o: any) => {
      if (!o) return false;
      const dk = o.businessDateKey || getBusinessDateKey(o.createdAt || Date.now());
      return dk === currentBusinessDate;
    };
    (todayAllOrders || []).forEach((o) => {
      if (o?.id && !isCancelledOrder(o) && isCurrentBusinessDay(o)) map.set(String(o.id), o);
    });
    (orders || []).forEach((o) => {
      if (o?.id && !isCancelledOrder(o) && isCurrentBusinessDay(o)) {
        const existing = map.get(String(o.id));
        if (!existing || Number(o.updatedAt || 0) >= Number(existing.updatedAt || 0)) {
          map.set(String(o.id), o);
        }
      }
    });
    return Array.from(map.values()).sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
  }, [todayAllOrders, orders, currentBusinessDate]);

  // Only trust salesSummary if it matches the current business day (never leak yesterday's sales after 2:00 AM)
  const activeSalesSummary = useMemo(() => {
    if (!salesSummary) return null;
    if (salesSummary.dateKey && salesSummary.dateKey !== currentBusinessDate) return null;
    return salesSummary;
  }, [salesSummary, currentBusinessDate]);

  // Strict settled/completed orders for revenue reconciliation (never inflated by running tables)
  const settledOrders = useMemo(() => {
    return validOrders.filter((o) => {
      const s = String(o?.status || '').toLowerCase().trim();
      return Boolean(o?.isSettled) || s === 'completed' || s === 'paid';
    });
  }, [validOrders]);

  // Financial metrics (strictly from settled orders, reconciled with activeSalesSummary)
  const computedSettledRevenue = useMemo(() => {
    return settledOrders.reduce((acc, o) => acc + Number(o.totalAmount || o.finalAmount || 0), 0);
  }, [settledOrders]);

  const todayRevenue = useMemo(() => {
    const summaryRev = Number(activeSalesSummary?.totalRevenue);
    return Math.max(Number.isFinite(summaryRev) ? summaryRev : 0, computedSettledRevenue);
  }, [activeSalesSummary, computedSettledRevenue]);

  const computedSettledTax = useMemo(() => {
    return settledOrders.reduce((acc, o) => {
      let tax = Number(o.taxAmount) || 0;
      const total = Number(o.totalAmount || o.finalAmount || 0);
      const pack = Number(o.packingCharge || 0);
      if (tax <= 0 && total > 0 && !o.isTaxExempt && settings?.enableGst) {
        const taxable = Math.max(0, total - pack);
        tax = Math.max(0, Math.round((taxable - taxable / 1.05) * 100) / 100);
      }
      return acc + tax;
    }, 0);
  }, [settledOrders, settings?.enableGst]);

  const totalTaxCollected = useMemo(() => {
    const summaryTax = Number(activeSalesSummary?.totalTax);
    if (computedSettledRevenue >= (Number(activeSalesSummary?.totalRevenue) || 0) && settledOrders.length > 0) {
      return computedSettledTax;
    }
    return Math.max(Number.isFinite(summaryTax) ? summaryTax : 0, computedSettledTax);
  }, [activeSalesSummary, computedSettledTax, computedSettledRevenue, settledOrders.length]);

  const totalDiscountGiven = useMemo(() => {
    const summaryDisc = Number(activeSalesSummary?.totalDiscount);
    const computedDisc = settledOrders.reduce((acc, o) => acc + (Number(o.discountAmount) || 0), 0);
    return Math.max(Number.isFinite(summaryDisc) ? summaryDisc : 0, computedDisc);
  }, [activeSalesSummary, settledOrders]);

  // Net sales strictly excludes GST; if GST is 0, net sales equals total settled revenue
  const totalNetSales = Math.max(0, Math.round((todayRevenue - totalTaxCollected) * 100) / 100);
  const grossSales = Math.round((todayRevenue + totalDiscountGiven) * 100) / 100;

  // Smooth count-up animation for Net Sales Today whenever the dashboard loads or revenue increases
  const [animatedNetSales, setAnimatedNetSales] = useState<number>(0);
  const prevNetSalesRef = useRef<number>(0);
  useEffect(() => {
    const target = Number.isFinite(totalNetSales) ? totalNetSales : 0;
    const start = prevNetSalesRef.current;
    if (start === target) return;
    const duration = 750;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = start + (target - start) * eased;
      setAnimatedNetSales(progress >= 1 ? target : Math.round(current * 100) / 100);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevNetSalesRef.current = target;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      prevNetSalesRef.current = target;
    };
  }, [totalNetSales]);

  // Comparison vs yesterday's actual shift revenue
  const yesterdayRevenue = Number(salesSummary?.yesterdayRevenue || 0);
  const revenueComparison = useMemo(() => {
    if (yesterdayRevenue > 0) {
      const diff = todayRevenue - yesterdayRevenue;
      const pct = (diff / yesterdayRevenue) * 100;
      const isPositive = pct >= 0;
      return {
        pctText: `${isPositive ? '+' : ''}${pct.toFixed(1)}%`,
        isPositive,
        subtext: 'vs. yesterday · Excl. tax',
      };
    }
    if (todayRevenue > 0) {
      return {
        pctText: '+100%',
        isPositive: true,
        subtext: 'First sales recorded today',
      };
    }
    return {
      pctText: '0.0%',
      isPositive: true,
      subtext: 'Shift active · Excl. tax',
    };
  }, [todayRevenue, yesterdayRevenue]);

  // =========================================================================
  // STRICT CHANNEL CLASSIFICATION:
  // - Admin/Cashier orders (placed via POS) -> Dine-In orders
  // - User/Customer orders (placed via QR code scan) -> QR orders
  // - Parcel/Takeaway orders -> Takeaway orders
  // =========================================================================
  const takeawayOrdersList = useMemo(() => {
    return validOrders.filter((o) => isTakeawayOrder(o));
  }, [validOrders]);

  const qrOrdersList = useMemo(() => {
    return validOrders.filter((o) => !isTakeawayOrder(o) && isQrCustomerOrder(o));
  }, [validOrders]);

  const staffDineInOrdersList = useMemo(() => {
    return validOrders.filter((o) => !isTakeawayOrder(o) && !isQrCustomerOrder(o));
  }, [validOrders]);

  const takeawayCount = takeawayOrdersList.length;
  const takeawayRevenue = takeawayOrdersList.reduce((sum, o) => sum + Number(o.totalAmount || o.finalAmount || 0), 0);

  const qrOrdersCount = qrOrdersList.length;
  const qrRevenue = qrOrdersList.reduce((sum, o) => sum + Number(o.totalAmount || o.finalAmount || 0), 0);

  const staffDineInCount = staffDineInOrdersList.length;
  const staffDineInRevenue = staffDineInOrdersList.reduce((sum, o) => sum + Number(o.totalAmount || o.finalAmount || 0), 0);

  // Total Dine-In counts (staff dine-in + customer QR orders placed at tables)
  const totalDineInCount = staffDineInCount + qrOrdersCount;
  const totalDineInRevenue = staffDineInRevenue + qrRevenue;

  // Total orders today
  const todayOrdersCount = validOrders.length;

  const avgOrderValue = useMemo(() => {
    const count = settledOrders.length || Number(salesSummary?.completedOrders) || 0;
    if (count > 0 && todayRevenue > 0) {
      return Math.round(todayRevenue / count);
    }
    return 0;
  }, [todayRevenue, settledOrders.length, salesSummary?.completedOrders]);

  // Kitchen queue metrics (case-insensitive, across all active unsettled orders)
  const activeKitchenOrders = useMemo(() => {
    return (orders || []).filter((o) => {
      if (!o || isCancelledOrder(o) || o.isSettled === true) return false;
      const s = String(o.status || '').toLowerCase().trim();
      return s === 'new' || s === 'preparing' || s === 'ready';
    });
  }, [orders]);

  const kitchenQueueCount = activeKitchenOrders.length;
  const newOrdersCount = activeKitchenOrders.filter((o) => String(o.status || '').toLowerCase().trim() === 'new').length;
  const preparingOrdersCount = activeKitchenOrders.filter((o) => String(o.status || '').toLowerCase().trim() === 'preparing').length;

  // Payment Breakdown (strictly from settled orders / salesSummary)
  const cashRev = useMemo(() => {
    const summaryCash = Number(salesSummary?.cashRevenue);
    if (Number.isFinite(summaryCash) && summaryCash > 0) return summaryCash;
    return settledOrders.reduce((acc, o) => {
      const mode = String(o.paymentMode || 'Cash').toLowerCase();
      if (mode === 'split' && o.splitPayment) {
        return acc + (Number(o.splitPayment.cashAmount) || 0);
      }
      return mode === 'cash' || mode === '' ? acc + Number(o.totalAmount || o.finalAmount || 0) : acc;
    }, 0);
  }, [salesSummary, settledOrders]);

  const upiRev = useMemo(() => {
    const summaryUpi = Number(salesSummary?.upiRevenue);
    if (Number.isFinite(summaryUpi) && summaryUpi > 0) return summaryUpi;
    return settledOrders.reduce((acc, o) => {
      const mode = String(o.paymentMode || '').toLowerCase();
      if (mode === 'split' && o.splitPayment) {
        return acc + (Number(o.splitPayment.upiAmount) || 0);
      }
      return mode === 'upi' || mode === 'qr' || mode === 'online' || mode === 'gpay' || mode === 'phonepe' || mode === 'paytm'
        ? acc + Number(o.totalAmount || o.finalAmount || 0)
        : acc;
    }, 0);
  }, [salesSummary, settledOrders]);

  const cardRev = useMemo(() => {
    const summaryCard = Number(salesSummary?.cardRevenue);
    if (Number.isFinite(summaryCard) && summaryCard > 0) return summaryCard;
    return settledOrders.reduce((acc, o) => {
      const mode = String(o.paymentMode || '').toLowerCase();
      if (mode === 'split' && o.splitPayment) {
        return acc + (Number(o.splitPayment.cardAmount) || 0);
      }
      return mode === 'card' || mode === 'pos' || mode === 'debit' || mode === 'credit'
        ? acc + Number(o.totalAmount || o.finalAmount || 0)
        : acc;
    }, 0);
  }, [salesSummary, settledOrders]);

  const totalRecordedPayments = cashRev + upiRev + cardRev || (todayRevenue > 0 ? todayRevenue : 1);
  const upiPct = totalRecordedPayments > 0 ? Math.round((upiRev / totalRecordedPayments) * 100) : 0;
  const cashPct = totalRecordedPayments > 0 ? Math.round((cashRev / totalRecordedPayments) * 100) : 0;
  const cardPct = totalRecordedPayments > 0 ? Math.max(0, 100 - upiPct - cashPct) : 0;

  // Occupancy metrics
  const totalOccupiedTables = activeTablesMap.size;
  const totalCleaningTablesCount = useMemo(() => {
    let count = 0;
    cleaningTables.forEach((t) => {
      const clean = normalizeTableNumber(t);
      const ordersOnT = activeTablesMap.get(clean) || [];
      if (ordersOnT.length === 0) {
        count++;
      }
    });
    return count;
  }, [cleaningTables, activeTablesMap]);

  const totalAvailableTables = Math.max(0, configuredTableCount - totalOccupiedTables - totalCleaningTablesCount);
  const occupancyPercentage = Math.round((totalOccupiedTables / configuredTableCount) * 100);

  const totalSeatedGuests = useMemo(() => {
    let guests = 0;
    activeTablesMap.forEach((ordersList) => {
      ordersList.forEach((o) => {
        guests += Number(o.guestCount || o.guests || 1);
      });
    });
    return guests;
  }, [activeTablesMap]);

  // Filtered tables for Floor Matrix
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

  // Selected table state & data
  const selectedCleanT = normalizeTableNumber(selectedDashboardTable) || (dynamicTableNumbers[0] || '1');
  const selectedTableOrders = useMemo(() => {
    return activeTablesMap.get(selectedCleanT) || [];
  }, [activeTablesMap, selectedCleanT]);

  const isSelectedOccupied = selectedTableOrders.length > 0;
  const isSelectedCleaning = !isSelectedOccupied && cleaningTables.has(selectedCleanT);
  const selectedPrimaryOrder = selectedTableOrders[0];
  const selectedTableTotal = selectedTableOrders.reduce((sum, o) => sum + (Number(o.totalAmount || o.finalAmount || 0)), 0);
  const selectedTableGuests = selectedTableOrders.reduce((sum, o) => sum + (Number(o.guestCount || o.guests || 1)), 0);
  const selectedSeatedTs = selectedPrimaryOrder?.createdAt || selectedPrimaryOrder?.timestamp;
  const selectedSeatedMinutes = (selectedSeatedTs && currentTime > 0) ? Math.max(1, Math.floor((currentTime - new Date(selectedSeatedTs).getTime()) / 60000)) : 12;

  // Multi-guest order selection resolution
  const currentSelectedOrder = (selectedTableOrders.length > 0)
    ? (selectedTableOrders.find((o) => o.id === selectedOrderIdPerTable[selectedCleanT]) || selectedTableOrders[0])
    : null;

  const currentSelectedGuestName = currentSelectedOrder?.customerName || (selectedTableOrders.length > 1 ? 'Guest 1' : 'Guest');
  const currentSelectedOrderTotal = Number(currentSelectedOrder?.totalAmount || currentSelectedOrder?.finalAmount || 0);
  const currentSelectedSeatedTs = currentSelectedOrder?.createdAt || currentSelectedOrder?.timestamp || selectedSeatedTs;
  const currentSelectedSeatedMinutes = (currentSelectedSeatedTs && currentTime > 0) ? Math.max(1, Math.floor((currentTime - new Date(currentSelectedSeatedTs).getTime()) / 60000)) : selectedSeatedMinutes;
  const currentSelectedItemsCount = (currentSelectedOrder?.items || []).reduce((sum: number, it: any) => sum + (Number(it.quantity) || 1), 0);

  // Recent orders list with client-side pagination to eliminate UI lag & DOM overloading
  const [recentOrdersPage, setRecentOrdersPage] = useState(1);
  const RECENT_ORDERS_PER_PAGE = 6;

  const allRecentOrders = useMemo(() => {
    if (validOrders.length > 0) {
      return [...validOrders]
        .reverse()
        .map((o, idx) => {
          const orderId =
            o.invoiceNo ||
            o.orderId ||
            o.id ||
            `ORD-${String(idx + 4140)}`;

          const isTakeaway = isTakeawayOrder(o);
          const isQr = isQrCustomerOrder(o);
          const cleanT = normalizeTableNumber(o.tableNumber);

          let channelLabel = 'Takeaway';
          if (!isTakeaway && cleanT) {
            channelLabel = isQr ? `T${cleanT} · QR order` : `T${cleanT} · Dine-in`;
          } else if (!isTakeaway) {
            channelLabel = isQr ? 'QR order' : 'Dine-in';
          }

          const amount = Number(o.totalAmount || o.finalAmount || o.subtotal || 0);

          return {
            id: o.id || o._id || idx,
            orderId,
            channel: channelLabel,
            amount,
            status: o.status || 'Preparing',
            isQr,
          };
        });
    }
    return [];
  }, [validOrders]);

  const recentOrdersTotalPages = Math.max(1, Math.ceil(allRecentOrders.length / RECENT_ORDERS_PER_PAGE));

  const recentOrders = useMemo(() => {
    const start = (recentOrdersPage - 1) * RECENT_ORDERS_PER_PAGE;
    return allRecentOrders.slice(start, start + RECENT_ORDERS_PER_PAGE);
  }, [allRecentOrders, recentOrdersPage]);

  useEffect(() => {
    if (recentOrdersPage > recentOrdersTotalPages) {
      setRecentOrdersPage(recentOrdersTotalPages);
    }
  }, [recentOrdersTotalPages, recentOrdersPage]);

  // Top dishes list formatted like reference sample
  const topDishes: Array<{ name: string; qty: number; revenue: number }> = useMemo(() => {
    if (
      salesSummary?.topSellingItems &&
      Array.isArray(salesSummary.topSellingItems) &&
      salesSummary.topSellingItems.length > 0
    ) {
      return salesSummary.topSellingItems
        .slice(0, 4)
        .map((it: any) => ({
          name: it.name,
          qty: it.quantity || it.soldCount || 1,
          revenue: Number(it.amount || it.totalAmount || 0) || (Number(it.price || 200) * (it.quantity || 1)),
        }));
    }

    const itemMap = new Map<string, { qty: number; revenue: number }>();
    validOrders.forEach((o) => {
      if (Array.isArray(o.items)) {
        o.items.forEach((it: any) => {
          if (it.isVoided) return;
          const cleanName = it.name || 'Chef Special';
          const current = itemMap.get(cleanName) || { qty: 0, revenue: 0 };
          const qty = Number(it.quantity || 1);
          const lineTotal = Number(it.price || 0) * qty;
          itemMap.set(cleanName, {
            qty: current.qty + qty,
            revenue: current.revenue + lineTotal,
          });
        });
      }
    });

    if (itemMap.size > 0) {
      return Array.from(itemMap.entries())
        .sort((a, b) => b[1].qty - a[1].qty)
        .slice(0, 4)
        .map(([name, data]) => ({ name, qty: data.qty, revenue: data.revenue }));
    }

    return [];
  }, [salesSummary, validOrders]);

  // Hourly sales chart data
  const hourlySeries = useMemo(() => {
    const hours = ['9 AM', '10 AM', '11 AM', '12 PM', '1 PM', '2 PM', '3 PM', '4 PM', '5 PM', '6 PM', '7 PM', '8 PM', '9 PM', '10 PM'];
    const buckets: Record<string, number> = {};
    hours.forEach((h) => {
      buckets[h] = 0;
    });

    settledOrders.forEach((o) => {
      const ts = o.settledAt || o.createdAt || (o.kotBatches && o.kotBatches[0]?.timestamp);
      if (!ts) return;
      const d = new Date(ts);
      const h = d.getHours();
      const amount = Number(o.totalAmount || o.finalAmount || o.subtotal || 0);

      let key = '9 AM';
      if (h <= 9) key = '9 AM';
      else if (h === 10) key = '10 AM';
      else if (h === 11) key = '11 AM';
      else if (h === 12) key = '12 PM';
      else if (h === 13) key = '1 PM';
      else if (h === 14) key = '2 PM';
      else if (h === 15) key = '3 PM';
      else if (h === 16) key = '4 PM';
      else if (h === 17) key = '5 PM';
      else if (h === 18) key = '6 PM';
      else if (h === 19) key = '7 PM';
      else if (h === 20) key = '8 PM';
      else if (h === 21) key = '9 PM';
      else key = '10 PM';

      if (buckets[key] !== undefined) {
        buckets[key] += amount;
      }
    });

    return hours.map((label) => ({
      label,
      val: Math.round(buckets[label] || 0),
    }));
  }, [validOrders]);

  const peakHourItem = useMemo(() => {
    return hourlySeries.reduce((best, item) => (item.val > best.val ? item : best), hourlySeries[0]);
  }, [hourlySeries]);

  // Seat guests action
  const handleSeatGuests = (tableCode: string) => {
    const clean = normalizeTableNumber(tableCode);
    setSelectedDashboardTable(clean);
    setPosTarget(clean);
    setIsPosModalOpen(true);
  };

  // Mark table cleaning toggle
  const handleToggleCleaning = (tableCode: string) => {
    const clean = normalizeTableNumber(tableCode);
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
      } catch {}
      return next;
    });
  };

  // Select active guest order on table
  const handleSelectGuestOrder = (orderId: string) => {
    setSelectedOrderIdPerTable((prev) => ({
      ...prev,
      [selectedCleanT]: orderId,
    }));
  };

  // Add guest to table (Multi-guest flow matching POS)
  const handleAddGuestToTable = (tableNum: string) => {
    const cleanT = normalizeTableNumber(tableNum);
    const existingOrders = activeTablesMap.get(cleanT) || [];
    const nextGuestNum = existingOrders.length + 1;
    const defaultGuestName = `Guest ${nextGuestNum}`;
    router.push(`/admin/pos?table=${cleanT}&isNew=true&guestName=${encodeURIComponent(defaultGuestName)}`);
  };

  // 1-Click Merge: merge all guest orders on a table into 1 unified bill (Matching POS)
  const handleMergeTable = async (tableNum: string) => {
    const cleanT = normalizeTableNumber(tableNum);
    setTableActionLoading(`merge-${cleanT}`);
    showDashboardToast(`Merging all guest bills for Table T${cleanT}...`);
    try {
      const res = await mergeTableOrders(cleanT);
      if (res && res.success) {
        showDashboardToast(`Table T${cleanT} guest bills merged successfully!`);
        await fetchFreshData(false);
      } else {
        showDashboardToast(res?.error || 'Failed to merge table bills');
      }
    } catch (err: any) {
      showDashboardToast(`Merge failed: ${err?.message || 'Error'}`);
    } finally {
      setTableActionLoading(null);
    }
  };

  // Thermal bill print & settle matching POSClient logic:
  // Step 1: Durable local SQLite (or server) commit FIRST
  // Step 2: Independent thermal print dispatch (printer failure never reverts settlement)
  // Step 3: Release table/seats, clear drafts, update shared store, broadcast & sync
  const handlePrintBill = async (order: any, tableNum: string, settleAllOnTable: boolean = false) => {
    if (!order) return;
    const cleanT = normalizeTableNumber(tableNum);
    setTableActionLoading(`print-${order.id}`);
    try {
      const activeOrdersOnT = activeTablesMap.get(cleanT) || [order];
      const targetOrders = settleAllOnTable ? activeOrdersOnT : [order];
      const targetOrderIds = targetOrders.map((o) => o.id).filter(Boolean);
      const primaryPayment = (order.paymentMode && String(order.paymentMode).toLowerCase() !== 'pending' ? order.paymentMode : 'Cash') as any;
      const settledAtTs = Date.now();
      const isElectron = isElectronDesktop();

      showDashboardToast(
        settleAllOnTable
          ? `Settling & printing Table T${cleanT} (${targetOrders.length} guests)...`
          : `Settling & printing ${order.customerName || 'Guest'} (Table T${cleanT})...`
      );

      // STEP 1: Durable settlement commit BEFORE print dispatch
      if (targetOrderIds.length > 0) {
        if (isElectron) {
          for (const ord of targetOrders) {
            if (!ord?.id || ord.isSettled) continue;
            const res = await settleOrderInSqlite({
              orderId: ord.id,
              paymentMode: primaryPayment,
              updatedData: {
                totalAmount: Number(ord.totalAmount || ord.finalAmount || 0),
              },
            });
            if (!res?.ok) {
              throw new Error(`SQLite settlement failed for ${ord.id}`);
            }
          }
        } else {
          try {
            const res = await withDbTimeout(settleMultipleOrders(targetOrderIds, primaryPayment), 12000);
            assertDbPersisted(res);
          } catch (dbErr: any) {
            offlineSyncEngine.reportDbFailure(dbErr?.message);
            await OfflineStorage.queueOfflineMutation('settle_multiple', {
              orderIds: targetOrderIds,
              paymentMode: primaryPayment,
            });
            offlineSyncEngine.broadcastQueueChange();
            showDashboardToast(`⚠️ DB unavailable — Table T${cleanT} settlement saved locally & queued`);
            return;
          }
        }
      }

      // STEP 2: Independent thermal print dispatch (printer failure never blocks Completed)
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

      let anyPrintFailed = false;
      let printErrMsg = '';
      for (const ord of targetOrders) {
        const billOrder = {
          ...ord,
          paymentMode: primaryPayment,
          isSettled: true,
          settledAt: settledAtTs,
        };
        try {
          const pRes = await PrinterService.printCustomerBill(billOrder, restaurantDetails, false, printConfig);
          if (pRes?.success) {
            markBillAsPrinted(ord.id);
            recordOrderPrint(ord.id, 'bill').catch(() => {});
          } else {
            anyPrintFailed = true;
            printErrMsg = pRes?.message || 'Front desk printer offline or out of paper';
          }
        } catch (printErr: any) {
          anyPrintFailed = true;
          printErrMsg = printErr?.message || 'Printer hardware error';
        }
      }

      // STEP 3: Release table/seats in SQLite, clear drafts, update state & broadcast
      if (isElectron && targetOrderIds.length > 0) {
        getSqliteTableSeats().then((seats) => {
          seats
            .filter((s) => s.orderId && targetOrderIds.includes(s.orderId))
            .forEach((s) => releaseSqliteTableSeat({ tableNumber: s.tableNumber, seatNumber: s.seatNumber }).catch(() => {}));
        }).catch(() => {});
      }

      tombstoneOrderIds(targetOrderIds, settledAtTs);
      setOrders((prev) =>
        prev.map((o) =>
          targetOrderIds.includes(o.id)
            ? { ...o, isSettled: true, status: 'Completed', settledAt: settledAtTs, paymentMode: primaryPayment }
            : o
        )
      );
      setTodayAllOrders((prev) =>
        prev.map((o) =>
          targetOrderIds.includes(o.id)
            ? { ...o, isSettled: true, status: 'Completed', settledAt: settledAtTs, paymentMode: primaryPayment }
            : o
        )
      );

      const remainingOrdersCount = activeOrdersOnT.filter((o) => !targetOrderIds.includes(o.id)).length;
      if (remainingOrdersCount === 0) {
        setCleaningTables((prev) => {
          const next = new Set(prev);
          next.delete(cleanT);
          try {
            localStorage.setItem('hotel_pos_cleaning_tables', JSON.stringify(Array.from(next)));
          } catch {}
          return next;
        });
        try {
          const saved = localStorage.getItem('hotel_pos_table_drafts');
          if (saved) {
            const draftsObj = JSON.parse(saved);
            delete draftsObj[`T${cleanT}`];
            delete draftsObj[cleanT];
            localStorage.setItem('hotel_pos_table_drafts', JSON.stringify(draftsObj));
          }
        } catch {}
      }

      try {
        if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
          const bc = new BroadcastChannel('hotel_pos_auto_print');
          bc.postMessage({ type: 'ORDER_SETTLED', orderId: targetOrderIds[0], orderIds: targetOrderIds, tableNumber: `T${cleanT}` });
          bc.close();
        }
      } catch {}
      offlineSyncEngine.broadcastQueueChange();
      await fetchFreshData(false);

      if (anyPrintFailed) {
        showDashboardToast(`⚠️ Settled, but bill could not be printed (${printErrMsg}). Use reprint.`);
      } else if (remainingOrdersCount === 0) {
        showDashboardToast(`Bill printed! Table T${cleanT} settled and cleared.`);
      } else {
        showDashboardToast(`Bill printed & ${order.customerName || 'Guest'} settled. ${remainingOrdersCount} guest(s) still seated on T${cleanT}.`);
      }
    } catch (err: any) {
      showDashboardToast(`❌ Settlement failed: ${err?.message || 'Error'}`);
    } finally {
      setTableActionLoading(null);
    }
  };

  // Quick POS order recording (Admin / Cashier placing order)
  const handleRecordPosOrder = async () => {
    const targetVal = posTarget;
    const isTakeaway = targetVal === 'takeaway';
    const cleanTable = isTakeaway ? 'Takeaway' : normalizeTableNumber(targetVal);
    const amount = Math.max(10, Number(posAmount) || 500);
    const dish = posDish.trim() || 'Chef Special';
    const payMode = posPayment.toUpperCase();

    const existingOrdersOnTarget = !isTakeaway ? activeTablesMap.get(cleanTable) || [] : [];
    const nextGuestNum = existingOrdersOnTarget.length + 1;
    const guestLabel = existingOrdersOnTarget.length > 0 ? `Guest ${nextGuestNum}` : 'Guest';

    const newOrderId = `ORD-${Math.floor(4140 + Math.random() * 800)}`;
    const timestamp = Date.now();

    // Optimistic local update:
    // Admin/Cashier order placed from POS is classified with isPosOrder: true -> counts in Dine-in!
    const newOrderObj = {
      id: newOrderId,
      orderId: newOrderId,
      invoiceNo: newOrderId,
      source: 'pos',
      isPosOrder: true,
      isCustomerOrder: false,
      tableNumber: isTakeaway ? 'Takeaway' : cleanTable,
      orderType: isTakeaway ? 'Takeaway' : 'Dine-In',
      customerName: guestLabel,
      paymentMode: payMode,
      status: 'Preparing',
      totalAmount: amount,
      createdAt: timestamp,
      items: [
        {
          id: `item-${timestamp}`,
          name: dish,
          price: amount,
          quantity: 1,
        },
      ],
    };

    setOrders((prev) => [newOrderObj, ...prev]);

    if (!isTakeaway) {
      setSelectedDashboardTable(cleanTable);
      setCleaningTables((prev) => {
        const next = new Set(prev);
        next.delete(cleanTable);
        return next;
      });
    }

    setIsPosModalOpen(false);
    showDashboardToast(`Recorded ${newOrderId} (${formatInr(amount)}) - ${isTakeaway ? 'Takeaway' : cleanTable ? `${guestLabel} (T${cleanTable})` : 'Dine-in'}`);

    // Call server action with strict DB acknowledgment & local queue fallback
    const idempKey = crypto.randomUUID();
    const payload = {
      id: newOrderId,
      source: 'pos',
      isPosOrder: true,
      tableNumber: isTakeaway ? 'Takeaway' : cleanTable,
      orderType: (isTakeaway ? 'Takeaway' : 'Dine-In') as 'Takeaway' | 'Dine-In',
      customerName: guestLabel,
      paymentMode: payMode,
      status: 'Preparing' as const,
      totalAmount: amount,
      subtotal: amount,
      createdAt: timestamp,
      items: [
        {
          name: dish,
          price: amount,
          quantity: 1,
        },
      ],
    };

    try {
      const res = await withDbTimeout(placeOrder(payload, idempKey), 12000);
      assertDbPersisted(res);
      fetchFreshData(false);
    } catch (e: any) {
      console.warn('POS order DB write failed, queuing locally:', e);
      offlineSyncEngine.reportDbFailure(e?.message);
      const offlineOrder: OfflineOrder = {
        ...payload,
        invoiceNo: OfflineStorage.getNextOfflineInvoiceNo(),
        idempotencyKey: idempKey,
        terminalId: OfflineStorage.getTerminalId(),
        isOffline: true,
        synced: false,
      };
      await OfflineStorage.saveOfflineOrder(offlineOrder);
      offlineSyncEngine.broadcastQueueChange();
      showDashboardToast(`⚠️ DB unavailable — Order ${newOrderId} saved locally & queued for sync`);
    }
  };

  // Sync historical audit data
  const handleSyncAuditData = async () => {
    setIsSyncingReports(true);
    showDashboardToast('Syncing all historical data with database...');
    try {
      const res = await syncAndVerifyAllReportsAction();
      if (res.success) {
        showDashboardToast(res.message || 'All report data verified correctly');
        await fetchFreshData(true);
      }
    } catch (e: any) {
      showDashboardToast('Sync failed: ' + e.message);
    } finally {
      setIsSyncingReports(false);
    }
  };

  // Client fallback CSV export
  const handleExportClientCsv = (title: string, filename: string) => {
    const lines = [
      ['Report', 'Date', 'Gross Sales (INR)', 'Net Sales (INR)', 'GST 5% (INR)', 'Dine-in Orders', 'Takeaway Orders', 'QR Orders', 'UPI/QR (INR)', 'Cash (INR)', 'Card (INR)'],
      [
        title,
        new Date().toISOString().split('T')[0],
        Math.round(grossSales),
        Math.round(totalNetSales),
        Math.round(totalTaxCollected),
        staffDineInCount,
        takeawayCount,
        qrOrdersCount,
        Math.round(upiRev),
        Math.round(cashRev),
        Math.round(cardRev),
      ],
    ];
    const csv = lines.map((row) => row.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showDashboardToast(`Downloaded ${filename}`);
  };

  // Render SVG chart path & elements
  const chartWidth = 640;
  const chartHeight = 185;
  const padLeft = 42;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 26;
  const plotW = chartWidth - padLeft - padRight;
  const plotH = chartHeight - padTop - padBottom;
  const maxVal = Math.max(...hourlySeries.map((d) => d.val), 500);

  const chartPoints = hourlySeries.map((d, idx) => {
    const x = padLeft + (plotW / Math.max(1, hourlySeries.length - 1)) * idx;
    const y = padTop + plotH - (d.val / maxVal) * plotH;
    return { x, y, d };
  });

  const chartLinePath = chartPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const chartAreaPath = `${chartLinePath} L ${chartPoints[chartPoints.length - 1].x} ${padTop + plotH} L ${chartPoints[0].x} ${padTop + plotH} Z`;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0b0f19] text-slate-900 dark:text-slate-100 font-sans selection:bg-slate-900 selection:text-white pb-12">
      {/* Toast Notification Container */}
      {dashboardToast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-xs font-medium shadow-xl border border-slate-800 animate-in fade-in slide-in-from-bottom-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
          <span>{dashboardToast}</span>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MAIN WORKSPACE                                                        */}
      {/* ===================================================================== */}
      <main className="max-w-[1600px] w-full mx-auto px-3.5 sm:px-6 lg:px-8 xl:px-10 py-4 sm:py-6 space-y-4 sm:space-y-6">
        {/* =================================================================== */}
        {/* FOUR COMPACT KPI CARDS                                              */}
        {/* =================================================================== */}
        <section aria-label="Key performance indicators" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {/* KPI 1: Net sales today (Unslopped Revenue Card — Neutral Surface, Emerald Accent, Count-Up) */}
          <div className="bg-white dark:bg-[#131b2e] rounded-xl p-3.5 sm:p-4 border border-slate-200/90 dark:border-slate-800 border-l-[3px] border-l-emerald-600 dark:border-l-emerald-400 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-medium text-slate-600 dark:text-slate-300">
                Net sales today
              </span>
              <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full tabular-nums ${revenueComparison.isPositive ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/50' : 'bg-amber-50 text-amber-700 border border-amber-200/70 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800/50'}`}>
                {revenueComparison.pctText}
              </span>
            </div>
            <div className="mt-2 sm:mt-2.5 flex items-baseline gap-1.5 flex-wrap">
              <span className="text-2xl sm:text-[26px] font-semibold tracking-tight text-emerald-700 dark:text-emerald-400 tabular-nums leading-none">
                {formatInr(animatedNetSales)}
              </span>
            </div>
            <p className="mt-1.5 sm:mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {revenueComparison.subtext}
            </p>
          </div>

          {/* KPI 2: Total orders (Dine-in, Takeaway & QR breakdown) */}
          <div className="bg-white dark:bg-[#131b2e] rounded-xl p-3.5 sm:p-4 border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">Total orders</span>
            </div>
            <div className="mt-2 sm:mt-2.5 flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
                {todayOrdersCount}
              </span>
            </div>
            <p className="mt-1.5 sm:mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              Dine-in {staffDineInCount} · Takeaway {takeawayCount} · QR {qrOrdersCount}
            </p>
          </div>

          {/* KPI 3: Floor occupancy */}
          <div className="bg-white dark:bg-[#131b2e] rounded-xl p-3.5 sm:p-4 border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">Floor occupancy</span>
            </div>
            <div className="mt-2 sm:mt-2.5 flex items-baseline gap-1.5 sm:gap-2 flex-wrap">
              <span className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
                {totalOccupiedTables}/{configuredTableCount}
              </span>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-400 tabular-nums">
                ({occupancyPercentage}%)
              </span>
            </div>
            <p className="mt-1.5 sm:mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {totalAvailableTables} tables open · {totalSeatedGuests} guests
            </p>
          </div>

          {/* KPI 4: Kitchen queue */}
          <div className="bg-white dark:bg-[#131b2e] rounded-xl p-3.5 sm:p-4 border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">Kitchen queue</span>
            </div>
            <div className="mt-2 sm:mt-2.5 flex items-baseline gap-1.5 flex-wrap">
              <span className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
                {kitchenQueueCount} active
              </span>
              {(newOrdersCount > 0 || preparingOrdersCount > 0) && (
                <span className="text-[11px] sm:text-xs font-medium text-amber-700 dark:text-amber-400 tabular-nums">
                  ({newOrdersCount} new{preparingOrdersCount > 0 ? ` · ${preparingOrdersCount} prep` : ''})
                </span>
              )}
            </div>
            <p className="mt-1.5 sm:mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              Avg. order {formatInr(avgOrderValue)}
            </p>
          </div>
        </section>

        {/* =================================================================== */}
        {/* MAIN FLOOR MATRIX SECTION (T1–Tn)                                   */}
        {/* =================================================================== */}
        <section
          id="floor-matrix-section"
          aria-label="Dining floor matrix"
          className="bg-white dark:bg-[#131b2e] rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden"
        >
          {/* Toolbar: Title, Tabs, Legend, Search */}
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Table floor matrix</h3>

              {/* Status filter tabs */}
              <div role="tablist" aria-label="Filter tables by status" className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tableStatusFilter === 'all'}
                  onClick={() => setTableStatusFilter('all')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all cursor-pointer tabular-nums ${
                    tableStatusFilter === 'all'
                      ? 'bg-white dark:bg-[#131b2e] text-slate-900 dark:text-white shadow-2xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  All (<span>{configuredTableCount}</span>)
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={tableStatusFilter === 'available'}
                  onClick={() => setTableStatusFilter('available')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all cursor-pointer tabular-nums ${
                    tableStatusFilter === 'available'
                      ? 'bg-white dark:bg-[#131b2e] text-slate-900 dark:text-white shadow-2xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Available (<span>{totalAvailableTables}</span>)
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={tableStatusFilter === 'occupied'}
                  onClick={() => setTableStatusFilter('occupied')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all cursor-pointer tabular-nums ${
                    tableStatusFilter === 'occupied'
                      ? 'bg-white dark:bg-[#131b2e] text-slate-900 dark:text-white shadow-2xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Occupied (<span>{totalOccupiedTables}</span>)
                </button>

                {totalCleaningTablesCount > 0 && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tableStatusFilter === 'cleaning'}
                    onClick={() => setTableStatusFilter('cleaning')}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all cursor-pointer tabular-nums ${
                      tableStatusFilter === 'cleaning'
                        ? 'bg-white dark:bg-[#131b2e] text-slate-900 dark:text-white shadow-2xs font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Cleaning (<span>{totalCleaningTablesCount}</span>)
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              {/* Compact Legend */}
              <div className="flex items-center gap-3.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500"></span>
                  Available
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-rose-500"></span>
                  Occupied
                </span>
                {totalCleaningTablesCount > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-amber-500"></span>
                    Cleaning
                  </span>
                )}
              </div>

              {/* Search Input */}
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={tableSearchQuery}
                  onChange={(e) => setTableSearchQuery(e.target.value)}
                  placeholder="Search table or guest..."
                  aria-label="Search table or guest"
                  className="w-full h-8 pl-8 pr-7 text-xs bg-slate-50/80 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:border-slate-400 transition-colors"
                />
                {tableSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setTableSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Floor Matrix Grid */}
          <div className="p-3.5 sm:p-5">
            {filteredQuickTables.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                No matching tables found.
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10 2xl:grid-cols-12 gap-2 sm:gap-2.5">
                {filteredQuickTables.map((t) => {
                  const clean = normalizeTableNumber(t);
                  const ordersOnT = activeTablesMap.get(clean) || [];
                  const isOcc = ordersOnT.length > 0;
                  const isMultiGuest = ordersOnT.length > 1;
                  const isCln = !isOcc && cleaningTables.has(clean);
                  const isSelected = selectedCleanT === clean;

                  const guests = ordersOnT.reduce((sum, o) => sum + Number(o.guestCount || o.guests || 1), 0);
                  const tableTotal = ordersOnT.reduce((sum, o) => sum + Number(o.totalAmount || o.finalAmount || 0), 0);
                  const primary = ordersOnT[0];
                  const seatedTs = primary?.createdAt || primary?.timestamp;
                  const seatedMin = (seatedTs && currentTime > 0) ? Math.max(1, Math.floor((currentTime - new Date(seatedTs).getTime()) / 60000)) : 15;

                  const cardColors = isOcc
                    ? 'bg-rose-50/70 dark:bg-rose-950/25 border-rose-200 dark:border-rose-900/60 text-rose-950 dark:text-rose-200 hover:border-rose-300'
                    : isCln
                    ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200 dark:border-amber-900/60 text-amber-950 dark:text-amber-200 hover:border-amber-300'
                    : 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-900/60 text-emerald-950 dark:text-emerald-200 hover:border-emerald-300';

                  const subText = isOcc
                    ? isMultiGuest
                      ? `${ordersOnT.length} guests · ${formatInr(tableTotal)}`
                      : `${guests} ${guests === 1 ? 'guest' : 'guests'} · ${seatedMin}m`
                    : isCln
                    ? 'Cleaning'
                    : 'Available';

                  const subColor = isOcc
                    ? 'text-rose-800/80 dark:text-rose-300/80'
                    : isCln
                    ? 'text-amber-800/80 dark:text-amber-300/80'
                    : 'text-emerald-800/80 dark:text-emerald-300/80';

                  const selectedRing = isSelected
                    ? 'ring-2 ring-slate-900 dark:ring-white border-slate-900 dark:border-white shadow-xs'
                    : '';

                  return (
                    <button
                      type="button"
                      key={clean}
                      onClick={() => setSelectedDashboardTable(clean)}
                      className={`flex flex-col justify-between p-2 sm:p-2.5 rounded-lg border text-left transition-colors cursor-pointer min-h-18 sm:min-h-19 ${cardColors} ${selectedRing}`}
                    >
                      <div className="flex items-center justify-between w-full gap-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
                            T{clean}
                          </span>
                          {isMultiGuest && (
                            <span className="px-1 py-0.2 rounded text-[9px] sm:text-[10px] font-bold bg-rose-200/90 dark:bg-rose-900/90 text-rose-800 dark:text-rose-200 shrink-0">
                              {ordersOnT.length}b
                            </span>
                          )}
                        </div>
                        {isOcc && isMultiGuest && (
                          <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                            {ordersOnT.length}
                          </span>
                        )}
                      </div>
                      <span className={`text-[10px] sm:text-[11px] font-medium ${subColor} tabular-nums mt-1.5 truncate`}>
                        {subText}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Selected Table Detail Bar */}
          <div className="px-4 sm:px-5 py-3 sm:py-3.5 bg-slate-50/90 dark:bg-slate-900/60 border-t border-slate-200/80 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold text-xs tabular-nums flex items-center justify-center shrink-0 shadow-xs">
                T{selectedCleanT}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    Table T{selectedCleanT}
                  </span>
                  {isSelectedOccupied ? (
                    <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800">
                      {selectedTableOrders.length > 1 ? `${selectedTableOrders.length} Guests Occupied` : 'Occupied'}
                    </span>
                  ) : isSelectedCleaning ? (
                    <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800">
                      Cleaning
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800">
                      Available
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate mt-0.5">
                  {isSelectedOccupied ? (
                    selectedTableOrders.length > 1 ? (
                      <>
                        {selectedTableOrders.length} guests seated &bull; Active selection:{' '}
                        <strong className="text-slate-900 dark:text-white font-semibold">{currentSelectedGuestName}</strong> (Order{' '}
                        {currentSelectedOrder?.invoiceNo || currentSelectedOrder?.orderId || currentSelectedOrder?.id} &bull;{' '}
                        {currentSelectedItemsCount} {currentSelectedItemsCount === 1 ? 'item' : 'items'} &bull; {currentSelectedSeatedMinutes}m &bull;{' '}
                        {formatInr(currentSelectedOrderTotal)}) &bull; Table Total: {formatInr(selectedTableTotal)}
                      </>
                    ) : (
                      <>
                        {selectedTableGuests} {selectedTableGuests === 1 ? 'guest' : 'guests'} seated ({selectedPrimaryOrder?.customerName || 'Guest'}) &bull; {selectedSeatedMinutes || 12}m elapsed &bull; Order{' '}
                        {selectedPrimaryOrder?.invoiceNo || selectedPrimaryOrder?.orderId || selectedPrimaryOrder?.id || 'ORD-ACTIVE'} &bull;{' '}
                        {formatInr(selectedTableTotal)}
                      </>
                    )
                  ) : isSelectedCleaning ? (
                    'Table is currently marked for sanitization and cleaning.'
                  ) : (
                    'Sanitized and ready for guests to be seated.'
                  )}
                </p>
              </div>
            </div>

            {/* Selected Table Action Buttons */}
            <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0 w-full md:w-auto">
              {isSelectedOccupied ? (
                selectedTableOrders.length > 1 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handlePrintBill(currentSelectedOrder, selectedCleanT, false)}
                      disabled={tableActionLoading === `print-${currentSelectedOrder?.id}`}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center h-8.5 px-3.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 transition-all cursor-pointer shadow-xs disabled:opacity-50"
                      title={`Print bill for ${currentSelectedGuestName} and mark settled`}
                    >
                      <span>{tableActionLoading === `print-${currentSelectedOrder?.id}` ? 'Printing...' : `Print Bill (${currentSelectedGuestName})`}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePrintBill(currentSelectedOrder, selectedCleanT, true)}
                      disabled={tableActionLoading?.startsWith('print-')}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center h-8.5 px-3 rounded-lg text-xs font-semibold bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 transition-all cursor-pointer shadow-xs disabled:opacity-50"
                      title="Print combined bill, settle all guests together, and clear table"
                    >
                      <span>Settle All ({formatInr(selectedTableTotal)})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => router.push(`/admin/pos?table=${selectedCleanT}&orderId=${currentSelectedOrder?.id}`)}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center h-8.5 px-3 rounded-lg text-xs font-medium bg-white dark:bg-[#131b2e] text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
                      title={`Open ${currentSelectedGuestName} order in POS`}
                    >
                      <span>Open in POS</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handlePrintBill(selectedPrimaryOrder, selectedCleanT, true)}
                      disabled={tableActionLoading === `print-${selectedPrimaryOrder?.id}`}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center h-8.5 px-3.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 transition-all cursor-pointer shadow-xs disabled:opacity-50"
                    >
                      <span>{tableActionLoading === `print-${selectedPrimaryOrder?.id}` ? 'Printing...' : 'Print Bill'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => router.push(`/admin/pos?table=${selectedCleanT}&orderId=${selectedPrimaryOrder?.id}`)}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center h-8.5 px-3 rounded-lg text-xs font-medium bg-white dark:bg-[#131b2e] text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
                    >
                      <span>Open in POS</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleAddGuestToTable(selectedCleanT)}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center h-8.5 px-3 rounded-lg text-xs font-medium bg-white dark:bg-[#131b2e] text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
                      title={`Seat another guest at Table T${selectedCleanT}`}
                    >
                      <span>Add Guest</span>
                    </button>
                  </>
                )
              ) : isSelectedCleaning ? (
                <button
                  type="button"
                  onClick={() => handleToggleCleaning(selectedCleanT)}
                  className="w-full sm:w-auto inline-flex items-center justify-center h-8.5 px-3.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-all cursor-pointer shadow-xs"
                >
                  <span>Mark Clean &amp; Ready</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => handleToggleCleaning(selectedCleanT)}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center h-8.5 px-3 rounded-lg text-xs font-medium bg-white dark:bg-[#131b2e] text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
                  >
                    <span>Mark Cleaning</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSeatGuests(selectedCleanT)}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center h-8.5 px-3.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 transition-all cursor-pointer shadow-xs"
                  >
                    <span>Seat guests</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Multi-Guest Interactive Tray (When Table has > 1 Guest seated) */}
          {isSelectedOccupied && selectedTableOrders.length > 1 && (
            <div className="px-5 py-3 bg-slate-100/80 dark:bg-slate-900/80 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Guests Seated at Table T{selectedCleanT} ({selectedTableOrders.length} Bills)
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    &bull; Total: <strong className="text-slate-900 dark:text-white font-mono">{formatInr(selectedTableTotal)}</strong>
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={tableActionLoading === `merge-${selectedCleanT}`}
                    onClick={() => handleMergeTable(selectedCleanT)}
                    className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-white transition-all cursor-pointer shadow-2xs disabled:opacity-50"
                    title="Merge all separate guest bills on this table into 1 unified bill (same as POS 1-Click Merge)"
                  >
                    <span>{tableActionLoading === `merge-${selectedCleanT}` ? 'Merging...' : '1-Click Merge'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAddGuestToTable(selectedCleanT)}
                    className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-medium border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131b2e] text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600 transition-all cursor-pointer shadow-2xs"
                    title={`Seat another guest at Table T${selectedCleanT}`}
                  >
                    <span>Add Guest</span>
                  </button>
                </div>
              </div>

              {/* Guest Bills Pill Row */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
                {selectedTableOrders.map((ord, idx) => {
                  const isThisSelected = currentSelectedOrder?.id === ord.id;
                  const isTakeaway = isTakeawayOrder(ord);
                  const guestName = ord.customerName || (isTakeaway ? `Parcel #${ord.tokenNumber || idx + 1}` : `Guest ${idx + 1}`);
                  const isQr = isQrCustomerOrder(ord);
                  const orderAmt = Number(ord.totalAmount || ord.finalAmount || 0);
                  const itemCount = (ord.items || []).reduce((s: number, it: any) => s + (Number(it.quantity) || 1), 0);

                  return (
                    <button
                      type="button"
                      key={ord.id}
                      onClick={() => handleSelectGuestOrder(ord.id)}
                      className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg border text-xs transition-all cursor-pointer shrink-0 text-left ${
                        isThisSelected
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white shadow-xs font-semibold'
                          : 'bg-white dark:bg-[#131b2e] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 font-medium'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate max-w-32.5">{guestName}</span>
                          <span className={`text-[10px] px-1 py-0.2 rounded font-mono ${
                            isTakeaway
                              ? (isThisSelected ? 'bg-amber-400 text-slate-950 font-bold' : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-bold')
                              : (isThisSelected ? 'bg-white/20 dark:bg-slate-900/20 text-white dark:text-slate-900' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400')
                          }`}>
                            {isTakeaway ? `Parcel #${ord.tokenNumber || 'Takeaway'}` : (isQr ? 'QR' : 'Dine-in')}
                          </span>
                        </div>
                        <p className={`text-[10px] tabular-nums mt-0.5 ${isThisSelected ? 'text-slate-200 dark:text-slate-700' : 'text-slate-400'}`}>
                          {itemCount} {itemCount === 1 ? 'item' : 'items'} &bull; #ORD-{ord.invoiceNo || ord.id}
                        </p>
                      </div>
                      <span className="font-bold tabular-nums ml-2 shrink-0">{formatInr(orderAmt)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Showing count caption */}
          <div className="px-5 py-2.5 bg-white dark:bg-[#131b2e] border-t border-slate-100 dark:border-slate-800/80 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Showing {filteredQuickTables.length} of {configuredTableCount} tables · Select any table to inspect its service status.
          </div>
        </section>

        {/* =================================================================== */}
        {/* BALANCED THREE-COLUMN MIDDLE ROW: FINANCIAL, PAYMENT, SERVICE      */}
        {/* =================================================================== */}
        <section
          id="channels-section"
          aria-label="Financial summary, payment channels, and service channels"
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 xl:gap-5"
        >
          {/* Column 1: Financial summary */}
          <div className="bg-white dark:bg-[#131b2e] rounded-xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800/80">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Financial summary</h3>
              </div>

              <dl className="mt-3 space-y-2.5 text-xs tabular-nums">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Gross sales</dt>
                  <dd className="font-medium text-slate-900 dark:text-white">{formatInr(grossSales)}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Net sales</dt>
                  <dd className="font-medium text-slate-900 dark:text-white">{formatInr(totalNetSales)}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">GST (5%)</dt>
                  <dd className="font-medium text-slate-700 dark:text-slate-300">+{formatInr(totalTaxCollected)}</dd>
                </div>
                {totalDiscountGiven > 0 && (
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-500 dark:text-slate-400">Discounts</dt>
                    <dd className="font-medium text-rose-600 dark:text-rose-400">-{formatInr(totalDiscountGiven)}</dd>
                  </div>
                )}
                <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <dt className="font-semibold text-slate-900 dark:text-white">Total collected</dt>
                  <dd className="font-semibold text-slate-900 dark:text-white">{formatInr(todayRevenue)}</dd>
                </div>
              </dl>
            </div>

            <div className="mt-4 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] tabular-nums">
              <span className="text-slate-500 dark:text-slate-400">Average order</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{formatInr(avgOrderValue)}</span>
            </div>
          </div>

          {/* Column 2: Payment channels */}
          <div className="bg-white dark:bg-[#131b2e] rounded-xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800/80">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Payment channels</h3>
              </div>

              {/* Proportional horizontal bar */}
              <div className="mt-3.5 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                <div
                  className="h-full bg-slate-900 dark:bg-emerald-400 transition-all duration-300"
                  style={{ width: `${upiPct}%` }}
                  title={`UPI: ${upiPct}%`}
                />
                <div
                  className="h-full bg-emerald-600 dark:bg-blue-500 transition-all duration-300"
                  style={{ width: `${cashPct}%` }}
                  title={`Cash: ${cashPct}%`}
                />
                <div
                  className="h-full bg-amber-500 transition-all duration-300"
                  style={{ width: `${cardPct}%` }}
                  title={`Card: ${cardPct}%`}
                />
              </div>

              <div className="mt-4 space-y-2.5 text-xs tabular-nums">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-slate-900 dark:bg-emerald-400 shrink-0" />
                    <span className="font-medium text-slate-800 dark:text-slate-200">UPI / QR</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-900 dark:text-white">{formatInr(upiRev)}</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">({upiPct}%)</span>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-600 dark:bg-blue-500 shrink-0" />
                    <span className="font-medium text-slate-800 dark:text-slate-200">Cash</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-900 dark:text-white">{formatInr(cashRev)}</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">({cashPct}%)</span>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                    <span className="font-medium text-slate-800 dark:text-slate-200">Card</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-900 dark:text-white">{formatInr(cardRev)}</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">({cardPct}%)</span>
                  </div>
                </div>
              </div>
            </div>

            <p className="mt-4 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              Settled across active shift terminals
            </p>
          </div>

          {/* Column 3: Service channels with strict Admin vs QR customer separation */}
          <div className="bg-white dark:bg-[#131b2e] rounded-xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800/80">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Service channels</h3>
              </div>

              <div className="mt-3.5 space-y-2.5 text-xs tabular-nums">
                {/* Dine-in (Admin / Cashier placed orders) */}
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-800 dark:text-slate-200">Dine-in</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {staffDineInCount} orders / {formatInr(staffDineInRevenue)}
                  </span>
                </div>

                {/* Takeaway */}
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-800 dark:text-slate-200">Takeaway</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {takeawayCount} orders / {formatInr(takeawayRevenue)}
                  </span>
                </div>

                {/* QR table ordering (User placed orders from mobile QR scan) */}
                <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-800 dark:text-slate-200">QR table ordering</span>
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                    Enabled · {qrOrdersCount} orders today
                  </span>
                </div>
              </div>
            </div>

            <p className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              QR table orders are placed by customers via table QR codes; Staff POS orders count in Dine-in ({totalDineInCount} total table orders · {formatInr(totalDineInRevenue)}).
            </p>
          </div>
        </section>

        {/* =================================================================== */}
        {/* QUIETER SINGLE ROW: HOURLY SALES CHART & RECENT ORDERS              */}
        {/* =================================================================== */}
        <section
          id="orders-section"
          aria-label="Hourly sales and recent orders"
          className="grid grid-cols-1 lg:grid-cols-12 gap-4 xl:gap-5"
        >
          {/* Hourly Sales Chart (7 cols) */}
          <div className="lg:col-span-7 bg-white dark:bg-[#131b2e] rounded-xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Hourly sales</h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Net sales progression · 9 AM to 10 PM
                </p>
              </div>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                {peakHourItem.val > 0
                  ? `Peak ${peakHourItem.label} · ${formatInr(peakHourItem.val)}`
                  : 'Live shift tracking'}
              </span>
            </div>

            <div
              className="relative w-full h-48 select-none"
              onMouseLeave={() => setChartTooltip((prev) => ({ ...prev, show: false }))}
            >
              <svg className="w-full h-full overflow-visible" viewBox={`0 0 ${chartWidth} ${chartHeight}`} preserveAspectRatio="none">
                <defs>
                  <linearGradient id="calmAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0F172A" stopOpacity="0.10" />
                    <stop offset="100%" stopColor="#0F172A" stopOpacity="0.00" />
                  </linearGradient>
                </defs>

                {/* Grid lines */}
                {[0, 1, 2, 3].map((i) => {
                  const y = padTop + (plotH / 3) * i;
                  const val = Math.round(maxVal * (1 - i / 3));
                  return (
                    <g key={i}>
                      <line
                        x1={padLeft}
                        y1={y}
                        x2={chartWidth - padRight}
                        y2={y}
                        stroke="#E2E8F0"
                        strokeWidth="1"
                        strokeDasharray="2 2"
                        className="dark:stroke-slate-800"
                      />
                      <text
                        x={padLeft - 6}
                        y={y + 3}
                        textAnchor="end"
                        fill="#64748B"
                        fontSize="10"
                        fontFamily="Inter, sans-serif"
                      >
                        ₹{(val / 1000).toFixed(1)}k
                      </text>
                    </g>
                  );
                })}

                {/* Shaded Area & Line */}
                <path d={chartAreaPath} fill="url(#calmAreaFill)" />
                <path
                  d={chartLinePath}
                  fill="none"
                  stroke="#0F172A"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="dark:stroke-slate-200"
                />

                {/* Points & Labels */}
                {chartPoints.map((p, i) => (
                  <g
                    key={i}
                    className="cursor-pointer"
                    onMouseEnter={(e) => {
                      const rect = e.currentTarget.ownerSVGElement?.getBoundingClientRect();
                      if (rect) {
                        setChartTooltip({
                          show: true,
                          x: (p.x / chartWidth) * rect.width,
                          y: (p.y / chartHeight) * rect.height,
                          label: p.d.label,
                          val: p.d.val,
                        });
                      }
                    }}
                  >
                    <circle cx={p.x} cy={p.y} r="11" fill="transparent" />
                    <circle cx={p.x} cy={p.y} r="3" fill="#0F172A" className="dark:fill-slate-200" />
                    {(i % 2 === 0 || i === chartPoints.length - 1) && (
                      <text
                        x={p.x}
                        y={chartHeight - 6}
                        textAnchor="middle"
                        fill="#64748B"
                        fontSize="10"
                        fontFamily="Inter, sans-serif"
                      >
                        {p.d.label}
                      </text>
                    )}
                  </g>
                ))}
              </svg>

              {/* Chart Tooltip */}
              {chartTooltip.show && (
                <div
                  className="absolute z-20 pointer-events-none bg-slate-900 text-white text-[11px] rounded-lg px-2.5 py-1.5 shadow-md tabular-nums transition-all"
                  style={{
                    left: `${Math.min(Math.max(chartTooltip.x - 36, 6), 540)}px`,
                    top: `${Math.max(chartTooltip.y - 48, 4)}px`,
                  }}
                >
                  <div className="text-slate-300 font-medium">{chartTooltip.label}</div>
                  <div className="font-semibold text-xs">{formatInr(chartTooltip.val)}</div>
                </div>
              )}
            </div>
          </div>

          {/* Recent Orders (5 cols) with smooth client-side pagination */}
          <div className="lg:col-span-5 bg-white dark:bg-[#131b2e] rounded-xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800/80">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Recent orders</h3>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums font-mono">
                    ({allRecentOrders.length})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {allRecentOrders.length > RECENT_ORDERS_PER_PAGE && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums font-mono">
                      Page {recentOrdersPage}/{recentOrdersTotalPages}
                    </span>
                  )}
                  <Link
                    href="/admin/orders"
                    className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white font-medium"
                  >
                    <span>View all</span>
                  </Link>
                </div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 mt-1 flex-1">
                {recentOrders.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    No orders recorded today yet.
                  </div>
                ) : (
                  recentOrders.map((ord) => (
                    <div key={ord.id} className="py-2.5 flex items-center justify-between gap-3 text-xs tabular-nums">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">#{ord.orderId}</span>
                          <span className="text-slate-500 dark:text-slate-400 truncate">{ord.channel}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className={`text-[11px] px-1.5 py-0.5 rounded font-medium ${
                            ord.status === 'Completed'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                              : ord.status === 'Ready' || ord.status === 'Served'
                              ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
                          }`}
                        >
                          {ord.status}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-white">{formatInr(ord.amount)}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Pagination Controls */}
            {allRecentOrders.length > RECENT_ORDERS_PER_PAGE && (
              <div className="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-xs">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Showing {(recentOrdersPage - 1) * RECENT_ORDERS_PER_PAGE + 1}–
                  {Math.min(recentOrdersPage * RECENT_ORDERS_PER_PAGE, allRecentOrders.length)} of {allRecentOrders.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRecentOrdersPage(p => Math.max(1, p - 1))}
                    disabled={recentOrdersPage <= 1}
                    className="inline-flex items-center justify-center h-7 px-2.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2e] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer shadow-2xs"
                  >
                    Prev
                  </button>
                  <span className="px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums font-mono">
                    {recentOrdersPage}/{recentOrdersTotalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRecentOrdersPage(p => Math.min(recentOrdersTotalPages, p + 1))}
                    disabled={recentOrdersPage >= recentOrdersTotalPages}
                    className="inline-flex items-center justify-center h-7 px-2.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2e] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer shadow-2xs"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* =================================================================== */}
        {/* COMPACT LOWER SECTION: TOP DISHES & FINANCIAL AUDIT EXPORTS        */}
        {/* =================================================================== */}
        <section
          id="menu-section"
          aria-label="Top dishes and financial audit exports"
          className="grid grid-cols-1 lg:grid-cols-12 gap-4 xl:gap-5"
        >
          {/* Top Dishes (5 cols) */}
          <div className="lg:col-span-5 bg-white dark:bg-[#131b2e] rounded-xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800/80">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Top dishes</h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">Today</span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 mt-1 text-xs tabular-nums">
              {topDishes.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Dishes ordered today will rank here.
                </div>
              ) : (
                topDishes.map((dish, i) => (
                  <div key={i} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate block">
                        {dish.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">{dish.qty} sold</span>
                      <span className="font-semibold text-slate-900 dark:text-white">{formatInr(dish.revenue)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Financial Audit CSV Exports (7 cols) */}
          <div
            id="reports-section"
            className="lg:col-span-7 bg-white dark:bg-[#131b2e] rounded-xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800/80">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Financial audit exports</h3>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">CSV</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => router.push('/admin/reports?tab=zreport')}
                    className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <span>Z-Reports</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSyncAuditData}
                    disabled={isSyncingReports}
                    className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer disabled:opacity-50"
                    title="Verify & synchronize all historical reports"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingReports ? 'animate-spin text-blue-500' : ''}`} />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3.5">
                <a
                  href="/api/admin/reports/download?range=6months"
                  download
                  onClick={(e) => {
                    // Fallback to client CSV if fetch endpoint not available
                    if (validOrders.length === 0) {
                      e.preventDefault();
                      handleExportClientCsv('6-Month Audit CSV', 'flowpos-6-month-audit.csv');
                    }
                  }}
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-slate-200/90 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50/70 dark:hover:bg-slate-800/50 text-left transition-colors cursor-pointer"
                >
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200">6-Month Audit CSV</span>
                  <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">CSV</span>
                </a>

                <a
                  href="/api/admin/reports/download?range=6months&type=orders"
                  download
                  onClick={(e) => {
                    if (validOrders.length === 0) {
                      e.preventDefault();
                      handleExportClientCsv('6-Month Orders Log', 'flowpos-6-month-orders-log.csv');
                    }
                  }}
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-slate-200/90 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50/70 dark:hover:bg-slate-800/50 text-left transition-colors cursor-pointer"
                >
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200">6-Month Orders Log</span>
                  <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">CSV</span>
                </a>

                <a
                  href="/api/admin/reports/download?range=7days"
                  download
                  onClick={(e) => {
                    if (validOrders.length === 0) {
                      e.preventDefault();
                      handleExportClientCsv('7-Day Shift Audit', 'flowpos-7-day-shift-audit.csv');
                    }
                  }}
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-slate-200/90 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50/70 dark:hover:bg-slate-800/50 text-left transition-colors cursor-pointer"
                >
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200">7-Day Shift Audit</span>
                  <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">CSV</span>
                </a>

                <a
                  href="/api/admin/reports/download?date=today"
                  download
                  onClick={(e) => {
                    if (validOrders.length === 0) {
                      e.preventDefault();
                      handleExportClientCsv("Today's Z-Report", 'flowpos-z-report-today.csv');
                    }
                  }}
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-slate-200/90 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50/70 dark:hover:bg-slate-800/50 text-left transition-colors cursor-pointer"
                >
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200">Today's Z-Report</span>
                  <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">CSV</span>
                </a>
              </div>
            </div>

            <p className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400 leading-relaxed">
              Consolidated shift audit with tax reconciliation. Seating guests or recording an order via POS (F2) updates live session totals.
            </p>
          </div>
        </section>
      </main>

      {/* ===================================================================== */}
      {/* QUICK POS ORDER MODAL (F2 / OPEN POS)                                  */}
      {/* ===================================================================== */}
      {isPosModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs"
            onClick={() => setIsPosModalOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pos-modal-title"
            className="relative z-10 bg-white dark:bg-[#131b2e] rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xl max-w-md w-full p-5 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 id="pos-modal-title" className="text-sm font-semibold text-slate-900 dark:text-white">
                  Quick POS order
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Record a dine-in or takeaway order into the active shift
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPosModalOpen(false)}
                aria-label="Close modal"
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pos-channel" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Target
                  </label>
                  <select
                    id="pos-channel"
                    value={posTarget}
                    onChange={(e) => setPosTarget(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:border-slate-400"
                  >
                    <option value="takeaway">Takeaway</option>
                    {dynamicTableNumbers.map((t) => (
                      <option key={t} value={t}>
                        T{t} · Dine-in
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="pos-payment" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Payment
                  </label>
                  <select
                    id="pos-payment"
                    value={posPayment}
                    onChange={(e) => setPosPayment(e.target.value as any)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:border-slate-400"
                  >
                    <option value="upi">UPI / QR</option>
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                  </select>
                </div>
              </div>

              {/* Dishes section - 70% width */}
              <div className="w-7/10">
                <label htmlFor="pos-dish" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Dish
                </label>
                <input
                  id="pos-dish"
                  type="text"
                  list="pos-dish-suggestions"
                  value={posDish}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPosDish(val);
                    const found = items.find((it) => it.name?.toLowerCase() === val.toLowerCase());
                    if (found && Number(found.price) > 0) {
                      setPosAmount(Number(found.price));
                    }
                  }}
                  placeholder="Enter dish name..."
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-slate-400"
                />
                <datalist id="pos-dish-suggestions">
                  {items.slice(0, 30).map((it, idx) => (
                    <option key={it.id || idx} value={it.name} />
                  ))}
                </datalist>
              </div>
              {/* Water selection section - 30% width */}
              <div className="w-3/10">
                <label htmlFor="pos-water" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Water
                  <select
                    id="pos-water"
                    value={posWater}
                    onChange={(e) => setPosWater(e.target.value)}
                    className="w-full h-9 px-2.5 mt-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:border-slate-400 text-xs"
                  >
                    <option value="">No Water</option>
                    <option value="Hot Water">Hot Water</option>
                    <option value="Cold Water">Cold Water</option>
                    <option value="Mineral Water">Mineral Water</option>
                  </select>
                </label>
              </div>
              {/* Amount section - remaining width */}
              <div>
                <label htmlFor="pos-amount" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Amount (₹)
                </label>
                <input
                  id="pos-amount"
                  type="number"
                  min="10"
                  step="10"
                  value={posAmount}
                  onChange={(e) => setPosAmount(Number(e.target.value))}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-slate-400"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setIsPosModalOpen(false);
                  router.push(posTarget === 'takeaway' ? '/admin/pos' : `/admin/pos?table=${posTarget}`);
                }}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <span>Full POS terminal</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsPosModalOpen(false)}
                  className="h-8 px-3 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleRecordPosOrder}
                  className="h-8 px-3.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 cursor-pointer shadow-xs"
                >
                  Record order
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
