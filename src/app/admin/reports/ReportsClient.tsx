'use client';

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import {
  getAdminOrders,
  getHistoricalZReports,
  syncAndVerifyAllReportsAction,
  resetDailyShift,
  getLatestOrderTimestamp,
} from '@/app/actions';
import { getBusinessDateKey, type DailyReportSummary } from '@/lib/reports';
import { PrinterService } from '@/lib/printer/PrinterService';
import { getSqliteActiveOrders, getSqliteDailySalesClient, getSqliteOrdersByDateClient, getSqliteHistoricalZReportsClient, isElectronDesktop } from '@/lib/electronSqlite';
import { fetchBackupQueueStatus } from '@/lib/offline/manualBackup';

interface ReportsClientProps {
  initialOrders: any[];
  settings: any;
  categories: any[];
  menuItems: any[];
  initialDailySummary?: any;
  initialZReports?: DailyReportSummary[];
  initialTabParam?: string;
}

type ReportTab = 'summary' | 'zreport' | 'detailed' | 'products' | 'hourly' | 'payments' | 'cancellations';
type DateRangePreset = 'today' | 'yesterday' | '7days' | '30days' | 'all' | 'custom';

export default function ReportsClient({
  initialOrders,
  settings,
  categories,
  menuItems,
  initialZReports = [],
  initialTabParam,
}: ReportsClientProps) {
  const [orders, setOrders] = useState<any[]>(initialOrders || []);
  const [activeTab, setActiveTab] = useState<ReportTab>(() => {
    if (initialTabParam && ['summary', 'zreport', 'detailed', 'products', 'hourly', 'payments', 'cancellations'].includes(initialTabParam)) {
      return initialTabParam as ReportTab;
    }
    return 'summary';
  });
  const [dateRange, setDateRange] = useState<DateRangePreset>('today');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedOrderIds, setExpandedOrderIds] = useState<Set<string>>(new Set());
  const [orderTypeFilter, setOrderTypeFilter] = useState<'all' | 'dinein' | 'takeaway'>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'cash' | 'upi' | 'card' | 'split'>('all');
  const [detailedPage, setDetailedPage] = useState<number>(1);
  const [detailedPageSize, setDetailedPageSize] = useState<number>(25);
  const [sqliteAggregate, setSqliteAggregate] = useState<any | null>(null);

  // Z-Report & Cash Drawer Reconciliation State (Integrated Shift Close & Balancing)
  const [zReportsList, setZReportsList] = useState<DailyReportSummary[]>(initialZReports || []);
  const [zPeriod, setZPeriod] = useState<'7days' | '30days' | '90days' | '180days' | 'all'>('7days');
  const [zSearchQuery, setZSearchQuery] = useState<string>('');
  const [expandedZDate, setExpandedZDate] = useState<string | null>(null);
  const [isZReportsLoading, setIsZReportsLoading] = useState<boolean>(false);
  const [isPrintingZDate, setIsPrintingZDate] = useState<string | null>(null);
  const [isClosingShift, setIsClosingShift] = useState<boolean>(false);
  const [isSyncingAll, setIsSyncingAll] = useState<boolean>(false);
  const [isShiftCloseConfirmOpen, setIsShiftCloseConfirmOpen] = useState<boolean>(false);
  const [toastNotification, setToastNotification] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const lastFetchedTimeRef = useRef<number>(0);
  const lastTimestampRef = useRef<string>('0');
  const isRefreshingRef = useRef<boolean>(false);

  // Cash Drawer inputs for register audit
  const [openingFloat, setOpeningFloat] = useState<string>('0');
  const [cashExpenses, setCashExpenses] = useState<string>('0');
  const [expenseReason, setExpenseReason] = useState<string>('');
  const [countedCash, setCountedCash] = useState<string>('');

  const restaurantName = settings?.restaurantName || 'FlowPOS';
  const todayKey = getBusinessDateKey();

  const showToast = (type: 'success' | 'error' | 'info', message: string) => {
    setToastNotification({ type, message });
    setTimeout(() => {
      setToastNotification((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  };

  // Unified fresh data fetcher (guarantees fast real-time updates while strictly respecting Vercel function limits)
  const fetchFreshData = useCallback(async (force = false, targetRange?: DateRangePreset) => {
    if (isRefreshingRef.current) return;
    isRefreshingRef.current = true;
    setIsLoading(true);
    const activeRange = targetRange || dateRange;
    try {
      const isCustom = activeRange === 'custom';
      const rangeParam = activeRange === 'all' ? 'all' : activeRange;

      const ordersPromise = isCustom
        ? (async () => {
          if (!customStartDate || !customEndDate) return orders;
          return await getAdminOrders({
            dateRange: 'custom',
            startDate: customStartDate,
            endDate: customEndDate,
          });
        })()
        : (activeRange === 'today' && isElectronDesktop()
            ? getSqliteOrdersByDateClient(getBusinessDateKey(), 10000)
                .catch(() => getAdminOrders({ dateRange: 'today' }))
            : activeRange === 'yesterday' && isElectronDesktop()
            ? getSqliteOrdersByDateClient(getBusinessDateKey(Date.now() - 24 * 60 * 60 * 1000), 10000)
                .then((res) => (Array.isArray(res) && res.length > 0 ? res : getAdminOrders({ dateRange: 'yesterday' })))
                .catch(() => getAdminOrders({ dateRange: 'yesterday' }))
            : getAdminOrders({ dateRange: rangeParam as any }));

      // Decouple Z-Reports: Load fast from SQLite on Electron when viewing Z-Report tab
      const zReportsPromise = (force || activeTab === 'zreport')
        ? (isElectronDesktop()
            ? getSqliteHistoricalZReportsClient(zPeriod === 'all' ? 365 : zPeriod === '180days' ? 180 : zPeriod === '90days' ? 90 : zPeriod === '30days' ? 30 : 7)
                .then((res) => (Array.isArray(res) && res.length > 0 ? res : getHistoricalZReports({ range: zPeriod, forceRefresh: force })))
                .catch(() => getHistoricalZReports({ range: zPeriod, forceRefresh: force }))
            : getHistoricalZReports({ range: zPeriod, forceRefresh: force }))
        : Promise.resolve(null);

      const targetDateKey = activeRange === 'yesterday'
        ? getBusinessDateKey(Date.now() - 24 * 60 * 60 * 1000)
        : getBusinessDateKey();
      const aggregatePromise =
        (activeRange === 'today' || activeRange === 'yesterday') && isElectronDesktop()
          ? getSqliteDailySalesClient(targetDateKey).catch(() => null)
          : Promise.resolve(null);

      const [data, freshZReports, freshAggregate] = await Promise.all([ordersPromise, zReportsPromise, aggregatePromise]);
      setSqliteAggregate(freshAggregate || null);
      if (Array.isArray(data)) {
        setOrders(data);
      }
      if (Array.isArray(freshZReports)) {
        setZReportsList(freshZReports);
      }
      lastFetchedTimeRef.current = Date.now();
      if (force) {
        showToast('success', 'Reports updated with latest sales data');
      }
    } catch (err: any) {
      console.warn('Reports live sync error:', err);
      if (force) {
        showToast('error', 'Failed to update: ' + (err?.message || 'Server error'));
      }
    } finally {
      setIsLoading(false);
      isRefreshingRef.current = false;
    }
  }, [dateRange, customStartDate, customEndDate, zPeriod, activeTab, orders]);

  const handleTabChange = (tab: ReportTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (tab === 'summary') {
        url.searchParams.delete('tab');
      } else {
        url.searchParams.set('tab', tab);
      }
      window.history.replaceState({}, '', url.toString());
    }
    // Auto-refresh when opening Z-report or switching back to summary after >15s
    if (tab === 'zreport') {
      fetchZReports(zPeriod, true);
    } else if (Date.now() - lastFetchedTimeRef.current > 15000) {
      fetchFreshData(false);
    }
  };

  // Sync tab from URL query if user presses browser back/forward or navigates
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const handlePopState = () => {
        const params = new URLSearchParams(window.location.search);
        const tab = params.get('tab');
        if (tab && ['summary', 'zreport', 'detailed', 'products', 'hourly', 'payments', 'cancellations'].includes(tab)) {
          setActiveTab(tab as ReportTab);
        } else {
          setActiveTab('summary');
        }
      };
      window.addEventListener('popstate', handlePopState);
      return () => window.removeEventListener('popstate', handlePopState);
    }
  }, []);

  // Fast SQLite-first hydration on Electron desktop mount
  useEffect(() => {
    if (!isElectronDesktop()) return;
    let isMounted = true;
    const todayBDate = getBusinessDateKey();
    Promise.all([
      getSqliteOrdersByDateClient(todayBDate, 10000).catch(() => null),
      getSqliteHistoricalZReportsClient(7).catch(() => null),
      getSqliteDailySalesClient(todayBDate).catch(() => null),
    ]).then(([sqliteOrders, sqliteZ, sqliteAgg]) => {
      if (!isMounted) return;
      if (sqliteAgg) {
        setSqliteAggregate(sqliteAgg);
      }
      if (Array.isArray(sqliteOrders)) {
        setOrders(sqliteOrders);
      }
      if (Array.isArray(sqliteZ) && sqliteZ.length > 0) {
        setZReportsList(sqliteZ);
      }
    });
    return () => {
      isMounted = false;
    };
  }, []);

  // Real-time Event-Driven Sync:
  // 1. Browser BroadcastChannel: 0 Vercel function calls, instant <100ms sync across POS and Reports tabs
  // 2. Storage event: Cross-window sync with 0 Vercel calls
  // 3. Tab visibility / window focus: Only checks when user returns to this tab if >20s elapsed
  // 4. Low-frequency heartbeat (45s): Only when tab is actively visible to strictly stay within Vercel's free limit
  useEffect(() => {
    let bc: BroadcastChannel | null = null;
    let bcOp: BroadcastChannel | null = null;
    let refreshTimeout: any = null;

    const triggerDebouncedSync = () => {
      clearTimeout(refreshTimeout);
      refreshTimeout = setTimeout(() => {
        fetchFreshData(false);
      }, 300);
    };

    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        bc = new BroadcastChannel('hotel_pos_auto_print');
        bc.onmessage = (event) => {
          const type = event.data?.type;
          if (
            type === 'ORDER_CREATED' ||
            type === 'ORDER_UPDATED' ||
            type === 'ORDER_SETTLED' ||
            type === 'FORCE_REFRESH' ||
            type === 'BILL_PRINTED' ||
            type === 'KOT_PRINTED'
          ) {
            triggerDebouncedSync();
          }
        };
        bcOp = new BroadcastChannel('hotel_pos_operational');
        bcOp.onmessage = () => {
          triggerDebouncedSync();
        };
      }
    } catch { }

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'hotel_pos_order_sync_timestamp' || e.key === 'hotel_pos_auto_printed_bills') {
        triggerDebouncedSync();
      }
    };
    window.addEventListener('storage', handleStorage);

    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        const elapsed = Date.now() - lastFetchedTimeRef.current;
        if (elapsed > 20000) {
          fetchFreshData(false);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);

    // Heartbeat every 45s ONLY when tab is actively focused to prevent burning Vercel function limit
    const intervalId = setInterval(async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        try {
          const latestTime = await getLatestOrderTimestamp();
          if (latestTime && latestTime !== lastTimestampRef.current && lastTimestampRef.current !== '0') {
            lastTimestampRef.current = latestTime;
            fetchFreshData(false);
          } else if (latestTime) {
            lastTimestampRef.current = latestTime;
          }
        } catch {
          // ignore
        }
      }
    }, 45000);

    return () => {
      if (bc) bc.close();
      if (bcOp) bcOp.close();
      clearTimeout(refreshTimeout);
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
      clearInterval(intervalId);
    };
  }, [fetchFreshData]);

  // Fetch orders when dateRange preset changes
  const handleRangeChange = async (preset: DateRangePreset) => {
    setDateRange(preset);
    if (preset === 'custom') return;
    await fetchFreshData(false, preset);
  };

  const handleCustomDateSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!customStartDate || !customEndDate) return;
    setIsLoading(true);
    try {
      const filtered = await getAdminOrders({
        dateRange: 'custom',
        startDate: customStartDate,
        endDate: customEndDate,
      });
      setOrders(filtered || []);
      lastFetchedTimeRef.current = Date.now();
    } catch (err) {
      console.error('Failed to filter custom date range:', err);
    } finally {
      setIsLoading(false);
    }
  };

  // Base list of orders matching channel & business-day boundary
  const effectiveOrders = useMemo(() => {
    const activeTodayKey = getBusinessDateKey();
    const activeYesterdayKey = getBusinessDateKey(Date.now() - 24 * 60 * 60 * 1000);
    return orders.filter(o => {
      if (!o) return false;
      if (dateRange === 'today') {
        const orderBDate = o.businessDateKey || getBusinessDateKey(o.createdAt || Date.now());
        if (orderBDate !== activeTodayKey) return false;
      } else if (dateRange === 'yesterday') {
        const orderBDate = o.businessDateKey || getBusinessDateKey(o.createdAt || Date.now());
        if (orderBDate !== activeYesterdayKey) return false;
      }
      const tbl = String(o.tableNumber || '').toLowerCase().trim();
      const orderType = String(o.orderType || '').toLowerCase().trim();
      const isTakeaway =
        orderType === 'takeaway' ||
        tbl.includes('takeaway') ||
        tbl.includes('parcel') ||
        tbl.includes('take') ||
        Boolean(o.tokenNumber && !o.tableNumber);

      if (orderTypeFilter === 'takeaway' && !isTakeaway) return false;
      if (orderTypeFilter === 'dinein' && isTakeaway) return false;

      if (paymentFilter !== 'all') {
        const mode = String(o.paymentMode || '').toLowerCase().trim();
        if (paymentFilter === 'cash' && mode !== 'cash') return false;
        if (paymentFilter === 'upi' && !['upi', 'qr', 'online', 'gpay', 'phonepe', 'paytm'].includes(mode)) return false;
        if (paymentFilter === 'card' && !['card', 'pos', 'debit', 'credit'].includes(mode)) return false;
        if (paymentFilter === 'split' && mode !== 'split') return false;
      }
      return true;
    });
  }, [orders, dateRange, orderTypeFilter, paymentFilter]);

  // Helper to determine if an order is truly completed with payment received
  const isOrderSettled = (o: any): boolean => {
    if (!o) return false;
    const s = String(o.status || '').toLowerCase().trim();
    if (s === 'cancelled' || s === 'canceled' || s === 'void' || Boolean(o.cancelledAt)) return false;
    return Boolean(o.isSettled) || s === 'completed' || s === 'paid';
  };

  // Completed & settled orders (strictly excluding cancelled and unpaid/running tables)
  const validCompletedOrders = useMemo(() => {
    return effectiveOrders.filter(isOrderSettled);
  }, [effectiveOrders]);

  // Cancelled orders
  const cancelledOrders = useMemo(() => {
    return effectiveOrders.filter(o => {
      const s = String(o.status || '').toLowerCase().trim();
      return s === 'cancelled' || s === 'canceled' || s === 'void' || Boolean(o.cancelledAt);
    });
  }, [effectiveOrders]);

  // Running orders (active dining tables / takeaway tabs awaiting payment)
  const runningOrders = useMemo(() => {
    return effectiveOrders.filter(o => {
      const s = String(o.status || '').toLowerCase().trim();
      const isCancelled = s === 'cancelled' || s === 'canceled' || s === 'void' || Boolean(o.cancelledAt);
      return !isCancelled && !isOrderSettled(o);
    });
  }, [effectiveOrders]);

  // Financial aggregates
  const financialMetrics = useMemo(() => {
    let grossSales = 0;
    let totalCollected = 0;
    let totalDiscount = 0;
    let totalTax = 0;
    let totalPacking = 0;
    let dineInCount = 0;
    let takeawayCount = 0;
    let qrCount = 0;

    validCompletedOrders.forEach(o => {
      const total = Number(o.totalAmount || 0);
      const disc = Number(o.discountAmount || 0);
      const pack = Number(o.packingCharge || 0);

      // Use persisted tax; only compute 5% inclusive GST fallback when GST is enabled on outlet
      let tax = Number(o.taxAmount || 0);
      if (tax <= 0 && total > 0 && !o.isTaxExempt && settings?.enableGst) {
        const taxable = Math.max(0, total - pack);
        const base = Math.round((taxable / 1.05) * 100) / 100;
        tax = Math.max(0, Math.round((taxable - base) * 100) / 100);
      }

      // Gross items subtotal before discount
      let sub = Number(o.subtotal || 0);
      if (sub <= 0) {
        if (Array.isArray(o.items) && o.items.length > 0) {
          sub = o.items.reduce((sum: number, it: any) => {
            return sum + (Number(it.totalAmount) || (Number(it.price || 0) * Number(it.quantity || 1)));
          }, 0);
        } else {
          sub = Math.max(0, total - pack + disc);
        }
      }

      grossSales += sub;
      totalCollected += total;
      totalDiscount += disc;
      totalTax += tax;
      totalPacking += pack;

      const tbl = String(o.tableNumber || '').toLowerCase().trim();
      const orderType = String(o.orderType || '').toLowerCase().trim();
      const isTakeaway =
        orderType === 'takeaway' ||
        tbl.includes('takeaway') ||
        tbl.includes('parcel') ||
        tbl.includes('take') ||
        Boolean(o.tokenNumber && !o.tableNumber);
      const isQr =
        o.isCustomerOrder === true ||
        o.source === 'customer' ||
        o.source === 'qr-online' ||
        ((Boolean(o.deviceId) || Boolean(o.trackingToken)) && !o.isPosOrder && o.source !== 'pos');

      if (isTakeaway) {
        takeawayCount++;
      } else if (isQr) {
        qrCount++;
        dineInCount++;
      } else {
        dineInCount++;
      }
    });

    // Net sales strictly excludes GST (matches Dashboard & accounting definition)
    const netSales = Math.max(0, Math.round((totalCollected - totalTax) * 100) / 100);
    const runningOrdersValue = runningOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
    const aov = validCompletedOrders.length > 0 ? totalCollected / validCompletedOrders.length : 0;
    const cgst = Math.round((totalTax / 2) * 100) / 100;
    const sgst = Math.round((totalTax / 2) * 100) / 100;
    const totalCancelledValue = cancelledOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);

    if (
      sqliteAggregate &&
      isElectronDesktop() &&
      (dateRange === 'today' || dateRange === 'yesterday') &&
      orderTypeFilter === 'all' &&
      paymentFilter === 'all'
    ) {
      const completedCount = Number(sqliteAggregate.completedOrders ?? sqliteAggregate.totalOrders ?? 0);
      const totalCollected = Number(sqliteAggregate.totalRevenue || 0);
      const totalTaxAgg = Number(sqliteAggregate.totalTax || 0);
      const netSalesAgg = sqliteAggregate.netSales !== undefined
        ? Number(sqliteAggregate.netSales)
        : Math.max(0, Math.round((totalCollected - totalTaxAgg) * 100) / 100);
      return {
        grossSales: Number(sqliteAggregate.grossSales ?? totalCollected),
        netSales: netSalesAgg,
        totalCollected,
        totalDiscount: Number(sqliteAggregate.totalDiscount || 0),
        totalTax: totalTaxAgg,
        cgst: Math.round((totalTaxAgg / 2) * 100) / 100,
        sgst: Math.round((totalTaxAgg / 2) * 100) / 100,
        totalPacking: Number(sqliteAggregate.totalPacking || 0),
        dineInCount: Number(sqliteAggregate.dineInOrders || 0),
        takeawayCount: Number(sqliteAggregate.takeawayOrders || 0),
        qrCount: Number(sqliteAggregate.qrOrders || 0),
        completedCount,
        cancelledCount: Number(sqliteAggregate.cancelledOrders || 0),
        runningCount: Number(sqliteAggregate.runningOrders || 0),
        runningOrdersValue: Number(sqliteAggregate.runningOrdersValue || 0),
        totalCancelledValue: Number(sqliteAggregate.totalCancelledValue || 0),
        aov: completedCount > 0 ? totalCollected / completedCount : 0,
      };
    }

    return {
      grossSales: Math.round(grossSales * 100) / 100,
      netSales,
      totalCollected: Math.round(totalCollected * 100) / 100,
      totalDiscount: Math.round(totalDiscount * 100) / 100,
      totalTax: Math.round(totalTax * 100) / 100,
      cgst,
      sgst,
      totalPacking: Math.round(totalPacking * 100) / 100,
      dineInCount,
      takeawayCount,
      qrCount,
      completedCount: validCompletedOrders.length,
      cancelledCount: cancelledOrders.length,
      runningCount: runningOrders.length,
      runningOrdersValue,
      totalCancelledValue,
      aov,
    };
  }, [validCompletedOrders, cancelledOrders, runningOrders, settings?.enableGst, sqliteAggregate, dateRange, orderTypeFilter, paymentFilter]);

  // Product sales analysis
  const productMetrics = useMemo(() => {
    const map = new Map<string, { id: any; name: string; categoryId: any; categoryName: string; quantity: number; revenue: number }>();
    const categoryMap = new Map<string | number, string>();
    categories.forEach(c => categoryMap.set(c.id, c.name));

    validCompletedOrders.forEach(o => {
      if (Array.isArray(o.items)) {
        o.items.forEach((it: any) => {
          if (!it || it.isVoided) return;
          const key = String(it.id || it.name);
          const lineRevenue = Number(it.totalAmount) || (Number(it.price || 0) * Number(it.quantity || 1));
          const existing = map.get(key) || {
            id: it.id,
            name: it.name,
            categoryId: it.categoryId,
            categoryName: categoryMap.get(it.categoryId) || 'General',
            quantity: 0,
            revenue: 0,
          };
          existing.quantity += Number(it.quantity || 1);
          existing.revenue += lineRevenue;
          map.set(key, existing);
        });
      }
    });

    const list = Array.from(map.values()).sort((a, b) => b.quantity - a.quantity);

    // Group by category
    const catRevenueMap = new Map<string, { categoryName: string; quantity: number; revenue: number }>();
    list.forEach(p => {
      const cName = p.categoryName || 'General';
      const c = catRevenueMap.get(cName) || { categoryName: cName, quantity: 0, revenue: 0 };
      c.quantity += p.quantity;
      c.revenue += p.revenue;
      catRevenueMap.set(cName, c);
    });

    const categoryList = Array.from(catRevenueMap.values()).sort((a, b) => b.revenue - a.revenue);

    return {
      topProducts: list,
      categorySales: categoryList,
    };
  }, [validCompletedOrders, categories]);

  // Hourly distribution & peak hours analysis
  const hourlyMetrics = useMemo(() => {
    const hours = Array.from({ length: 24 }, (_, h) => ({
      hour: h,
      label: `${h === 0 ? 12 : h > 12 ? h - 12 : h} ${h >= 12 ? 'PM' : 'AM'}`,
      orderCount: 0,
      revenue: 0,
    }));

    validCompletedOrders.forEach(o => {
      const time = Number(o.createdAt || o.updatedAt || 0);
      if (time > 0) {
        const d = new Date(time);
        const h = d.getHours();
        if (hours[h]) {
          hours[h].orderCount++;
          hours[h].revenue += Number(o.totalAmount || 0);
        }
      }
    });

    const maxOrders = Math.max(1, ...hours.map(h => h.orderCount));
    return {
      hours,
      maxOrders,
    };
  }, [validCompletedOrders]);

  // Payment method breakdown
  const paymentMetrics = useMemo(() => {
    let cashTotal = 0;
    let upiTotal = 0;
    let cardTotal = 0;
    let splitCash = 0;
    let splitUpi = 0;
    let splitCard = 0;
    let splitTotal = 0;

    validCompletedOrders.forEach(o => {
      const mode = String(o.paymentMode || 'cash').toLowerCase().trim();
      const amt = Number(o.totalAmount || 0);

      if (mode === 'cash') {
        cashTotal += amt;
      } else if (mode === 'upi' || mode === 'qr' || mode === 'online' || mode === 'gpay' || mode === 'phonepe' || mode === 'paytm') {
        upiTotal += amt;
      } else if (mode === 'card' || mode === 'pos' || mode === 'debit' || mode === 'credit') {
        cardTotal += amt;
      } else if (mode === 'split') {
        const sc = Number(o.splitPayment?.cashAmount || 0);
        const su = Number(o.splitPayment?.upiAmount || 0);
        const scard = Number(o.splitPayment?.cardAmount || 0);
        splitCash += sc;
        splitUpi += su;
        splitCard += scard;
        splitTotal += (sc + su + scard) || amt;
      } else {
        cashTotal += amt;
      }
    });

    if (
      sqliteAggregate &&
      isElectronDesktop() &&
      (dateRange === 'today' || dateRange === 'yesterday') &&
      orderTypeFilter === 'all' &&
      paymentFilter === 'all'
    ) {
      const totalCashCollected = Number(sqliteAggregate.cashRevenue || 0);
      const totalUpiCollected = Number(sqliteAggregate.upiRevenue || 0);
      const totalCardCollected = Number(sqliteAggregate.cardRevenue || 0);
      const splitCashAgg = Number(sqliteAggregate.splitCashRevenue || 0);
      const splitUpiAgg = Number(sqliteAggregate.splitUpiRevenue || 0);
      const splitCardAgg = Number(sqliteAggregate.splitCardRevenue || 0);
      const splitTotalAgg = splitCashAgg + splitUpiAgg + splitCardAgg;
      const grandAgg = totalCashCollected + totalUpiCollected + totalCardCollected || 1;
      return {
        cashTotal: Math.max(0, totalCashCollected - splitCashAgg),
        upiTotal: Math.max(0, totalUpiCollected - splitUpiAgg),
        cardTotal: Math.max(0, totalCardCollected - splitCardAgg),
        splitTotal: splitTotalAgg,
        splitCash: splitCashAgg,
        splitUpi: splitUpiAgg,
        splitCard: splitCardAgg,
        totalCashCollected,
        totalUpiCollected,
        totalCardCollected,
        cashPercent: (totalCashCollected / grandAgg) * 100,
        upiPercent: (totalUpiCollected / grandAgg) * 100,
        cardPercent: (totalCardCollected / grandAgg) * 100,
        splitPercent: (splitTotalAgg / grandAgg) * 100,
      };
    }

    const totalCashCollected = cashTotal + splitCash;
    const totalUpiCollected = upiTotal + splitUpi;
    const totalCardCollected = cardTotal + splitCard;
    const grand = totalCashCollected + totalUpiCollected + totalCardCollected || 1;

    return {
      cashTotal,
      upiTotal,
      cardTotal,
      splitTotal,
      splitCash,
      splitUpi,
      splitCard,
      totalCashCollected,
      totalUpiCollected,
      totalCardCollected,
      cashPercent: (totalCashCollected / grand) * 100,
      upiPercent: (totalUpiCollected / grand) * 100,
      cardPercent: (totalCardCollected / grand) * 100,
      splitPercent: (splitTotal / grand) * 100,
    };
  }, [validCompletedOrders, sqliteAggregate, dateRange, orderTypeFilter, paymentFilter]);

  // Filtered detailed orders list
  const filteredDetailedOrders = useMemo(() => {
    return effectiveOrders.filter(o => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.trim().toLowerCase();
      const cleanQ = q.replace(/[\/\-\s]/g, '');
      const oid = String(o.id || '').toLowerCase();
      const inv = String(o.invoiceNo || '').toLowerCase();
      const cleanInv = inv.replace(/[\/\-\s]/g, '');
      const cust = String(o.customerName || '').toLowerCase();
      const phone = String(o.customerPhone || '').toLowerCase();
      const token = String(o.tokenNumber || '').toLowerCase();
      const table = String(o.tableNumber || '').toLowerCase();

      return (
        oid.includes(q) ||
        inv.includes(q) ||
        cleanInv.includes(cleanQ) ||
        cust.includes(q) ||
        phone.includes(q) ||
        token.includes(q) ||
        table.includes(q)
      );
    });
  }, [effectiveOrders, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredDetailedOrders.length / detailedPageSize));
  const paginatedDetailedOrders = useMemo(() => {
    const start = (detailedPage - 1) * detailedPageSize;
    return filteredDetailedOrders.slice(start, start + detailedPageSize);
  }, [filteredDetailedOrders, detailedPage, detailedPageSize]);

  useEffect(() => {
    setDetailedPage(1);
  }, [searchQuery, dateRange, orderTypeFilter, paymentFilter, orders]);

  const toggleRowExpand = (id: string) => {
    setExpandedOrderIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // CSV Export utility
  const exportDetailedOrdersToCSV = () => {
    const headers = [
      'Date/Time',
      'Invoice No',
      'Order ID',
      'Type',
      'Table/Token',
      'Customer Name',
      'Phone',
      'Items',
      'Subtotal',
      'Discount',
      'GST (5%)',
      'Packing',
      'Total Amount',
      'Payment Mode',
      'Status',
    ];

    const rows = filteredDetailedOrders.map(o => {
      const dt = new Date(o.createdAt || Date.now()).toLocaleString();
      const itemsStr = Array.isArray(o.items)
        ? o.items.map((it: any) => `${it.quantity}x ${it.name}`).join('; ')
        : '';
      return [
        `"${dt}"`,
        `"${o.invoiceNo || ''}"`,
        `"${o.id || ''}"`,
        `"${o.orderType || 'Dine-In'}"`,
        `"${o.tokenNumber ? '#' + o.tokenNumber : o.tableNumber || ''}"`,
        `"${(o.customerName || '').replace(/"/g, '""')}"`,
        `"${o.customerPhone || ''}"`,
        `"${itemsStr.replace(/"/g, '""')}"`,
        Number(o.subtotal || o.totalAmount || 0).toFixed(2),
        Number(o.discountAmount || 0).toFixed(2),
        Number(o.taxAmount || 0).toFixed(2),
        Number(o.packingCharge || 0).toFixed(2),
        Number(o.totalAmount || 0).toFixed(2),
        `"${o.paymentMode || 'Pending'}"`,
        `"${o.status || 'New'}"`,
      ].join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `FlowPOS-Report-${dateRange}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Cash Drawer calculations & Reconciliation
  const openingFloatNum = Math.max(0, Number(openingFloat) || 0);
  const cashExpensesNum = Math.max(0, Number(cashExpenses) || 0);
  const currentCashSales = paymentMetrics.totalCashCollected;
  const expectedCashInDrawer = Math.max(0, Math.round((openingFloatNum + currentCashSales - cashExpensesNum) * 100) / 100);
  const countedCashNum = countedCash === '' ? expectedCashInDrawer : (Number(countedCash) || 0);
  const cashVariance = Math.round((countedCashNum - expectedCashInDrawer) * 100) / 100;

  const totalRunningValue = useMemo(() => {
    return runningOrders.reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0);
  }, [runningOrders]);

  const fetchZReports = async (range: typeof zPeriod = zPeriod, force = false) => {
    setIsZReportsLoading(true);
    try {
      if (isElectronDesktop()) {
        const limit = range === 'all' ? 365 : range === '180days' ? 180 : range === '90days' ? 90 : range === '30days' ? 30 : 7;
        const sqliteZ = await getSqliteHistoricalZReportsClient(limit).catch(() => null);
        if (Array.isArray(sqliteZ) && sqliteZ.length > 0) {
          setZReportsList(sqliteZ);
          setIsZReportsLoading(false);
          return;
        }
      }
      const data = await getHistoricalZReports({ range, forceRefresh: force });
      setZReportsList(Array.isArray(data) ? data : []);
    } catch (err: any) {
      showToast('error', 'Failed to load Z-Reports: ' + err.message);
    } finally {
      setIsZReportsLoading(false);
    }
  };

  const handleZPeriodChange = (range: typeof zPeriod) => {
    setZPeriod(range);
    fetchZReports(range);
  };

  const filteredZReports = useMemo(() => {
    if (!zSearchQuery.trim()) return zReportsList;
    const q = zSearchQuery.toLowerCase().trim();
    return zReportsList.filter(
      r =>
        r.dateKey?.toLowerCase().includes(q) ||
        r.formattedDate?.toLowerCase().includes(q) ||
        String(r.totalRevenue).includes(q)
    );
  }, [zReportsList, zSearchQuery]);

  const handlePrintLiveZReport = async () => {
    setIsPrintingZDate('live');
    showToast('info', 'Sending live shift Z-Report to thermal printer...');
    try {
      const issuedInvoices = [...validCompletedOrders, ...cancelledOrders]
        .map(o => String(o.invoiceNo || '').trim())
        .filter(Boolean);
      const invoiceRange = issuedInvoices.length > 0
        ? (issuedInvoices.length === 1
            ? issuedInvoices[0]
            : `${issuedInvoices[0]} to ${issuedInvoices[issuedInvoices.length - 1]}`)
        : 'None';
      const roundOffTotal = Math.round(
        validCompletedOrders.reduce((sum, o) => sum + Number(o.roundOff || 0), 0) * 100
      ) / 100;
      const backupStatus = isElectronDesktop()
        ? await fetchBackupQueueStatus(true).catch(() => null)
        : null;
      const hasCashDrawerInput =
        openingFloatNum > 0 || cashExpensesNum > 0 || countedCash !== '';

      const summaryPayload = {
        date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
        dateKey: todayKey,
        isFinalClosed: false,
        businessWindow: '02:00 AM - 02:00 AM IST',
        invoiceRange,
        issuedInvoiceCount: issuedInvoices.length,
        totalOrders: validCompletedOrders.length,
        completedOrders: validCompletedOrders.length,
        cancelledOrders: financialMetrics.cancelledCount,
        voidedAmount: financialMetrics.totalCancelledValue,
        openOrders: financialMetrics.runningCount,
        dineInOrders: financialMetrics.dineInCount,
        takeawayOrders: financialMetrics.takeawayCount,
        onlineQrOrders: financialMetrics.qrCount,
        grossSalesInclusive: financialMetrics.grossSales,
        taxableSales: financialMetrics.netSales,
        totalRevenue: financialMetrics.totalCollected,
        roundOffTotal,
        cashRevenue: paymentMetrics.totalCashCollected,
        upiRevenue: paymentMetrics.totalUpiCollected,
        cardRevenue: paymentMetrics.totalCardCollected,
        splitCashRevenue: paymentMetrics.splitCash,
        splitUpiRevenue: paymentMetrics.splitUpi,
        outstandingAmount: financialMetrics.runningOrdersValue,
        refundsStatus: 'Not Tracked',
        totalDiscount: financialMetrics.totalDiscount,
        totalTax: financialMetrics.totalTax,
        taxRatePercent: Number(settings?.gstRate || 5),
        taxRegime: settings?.taxRegime,
        topSellingItems: productMetrics.topProducts.slice(0, 10).map(p => ({
          name: p.name,
          quantity: p.quantity,
          amount: p.revenue,
        })),
        syncStatus: backupStatus
          ? {
              localTotal: backupStatus.totalOrders,
              cloudSynced: backupStatus.backedUpOrders,
              pending: backupStatus.pendingOrdersCount,
            }
          : undefined,
        cashDrawer: hasCashDrawerInput
          ? {
              openingFloat: openingFloatNum,
              cashSales: currentCashSales,
              cashExpenses: cashExpensesNum,
              expectedCash: expectedCashInDrawer,
              actualCash: countedCashNum,
              variance: cashVariance,
              notes: expenseReason || undefined,
            }
          : undefined,
      };

      const res = await PrinterService.printZReport(summaryPayload, restaurantName);
      if (res.success) {
        showToast('success', 'Live Z-Report printed successfully!');
      } else {
        showToast('error', res.message || 'Thermal printing failed');
      }
    } catch (err: any) {
      showToast('error', 'Print error: ' + err.message);
    } finally {
      setIsPrintingZDate(null);
    }
  };

  const handlePrintHistoricalZReport = async (rep: DailyReportSummary) => {
    setIsPrintingZDate(rep.dateKey);
    showToast('info', `Sending Z-Report for ${rep.formattedDate || rep.dateKey} to printer...`);
    try {
      const backupStatus = isElectronDesktop()
        ? await fetchBackupQueueStatus(true).catch(() => null)
        : null;
      const summaryPayload = {
        date: rep.formattedDate || rep.dateKey,
        dateKey: rep.dateKey,
        isFinalClosed: true,
        businessWindow: '02:00 AM - 02:00 AM IST',
        totalOrders: rep.totalOrders,
        completedOrders: rep.totalOrders,
        dineInOrders: rep.dineInOrders,
        takeawayOrders: rep.takeawayOrders,
        grossSalesInclusive: Math.round(((rep.totalRevenue || 0) + (rep.totalDiscount || 0)) * 100) / 100,
        taxableSales: Math.max(0, Math.round(((rep.totalRevenue || 0) - (rep.totalTax || 0)) * 100) / 100),
        totalRevenue: rep.totalRevenue,
        cashRevenue: rep.cashRevenue,
        upiRevenue: rep.upiRevenue,
        cardRevenue: rep.cardRevenue,
        refundsStatus: 'Not Tracked',
        totalDiscount: rep.totalDiscount,
        totalTax: rep.totalTax,
        taxRatePercent: Number(settings?.gstRate || 5),
        taxRegime: settings?.taxRegime,
        topSellingItems: (rep.itemsSold || []).slice(0, 10).map(it => ({
          name: it.name,
          quantity: it.quantity,
          amount: it.totalAmount,
        })),
        syncStatus: backupStatus
          ? {
              localTotal: backupStatus.totalOrders,
              cloudSynced: backupStatus.backedUpOrders,
              pending: backupStatus.pendingOrdersCount,
            }
          : undefined,
        cashDrawer: rep.cashDrawer,
      };

      const res = await PrinterService.printZReport(summaryPayload, restaurantName);
      if (res.success) {
        showToast('success', `Z-Report printed for ${rep.formattedDate || rep.dateKey}!`);
      } else {
        showToast('error', res.message || 'Thermal print failed');
      }
    } catch (err: any) {
      showToast('error', 'Print error: ' + err.message);
    } finally {
      setIsPrintingZDate(null);
    }
  };

  const handleConfirmCloseShift = async () => {
    setIsClosingShift(true);
    setIsShiftCloseConfirmOpen(false);
    showToast('info', 'Closing shift, balancing drawer, and archiving data...');
    try {
      const res = await resetDailyShift({
        openingFloat: openingFloatNum,
        cashExpenses: cashExpensesNum,
        actualCash: countedCashNum,
        notes: expenseReason || undefined,
      });

      if (res.success) {
        showToast('success', 'Shift closed & archived successfully! Counters reset for the new shift.');
        // Refresh orders and historical Z-reports
        const updatedOrders = await getAdminOrders({ dateRange: 'today' });
        setOrders(Array.isArray(updatedOrders) ? updatedOrders : []);
        await fetchZReports(zPeriod, true);
      } else {
        showToast('error', 'Failed to close shift');
      }
    } catch (err: any) {
      showToast('error', 'Error closing shift: ' + err.message);
    } finally {
      setIsClosingShift(false);
    }
  };

  const handleSyncAllZReports = async () => {
    setIsSyncingAll(true);
    showToast('info', 'Reconciling all daily Z-reports across operational and historical archives...');
    try {
      const res = await syncAndVerifyAllReportsAction();
      if (res.success) {
        showToast('success', res.message || 'All records successfully synchronized & verified!');
        await fetchZReports(zPeriod, true);
      } else {
        showToast('error', 'Sync encountered an issue');
      }
    } catch (err: any) {
      showToast('error', 'Sync failed: ' + err.message);
    } finally {
      setIsSyncingAll(false);
    }
  };

  const exportZReportsToCSV = () => {
    const headers = [
      'Business Date',
      'Formatted Date',
      'Closed At',
      'Closing Mode',
      'Total Bills Settled',
      'Dine-In Orders',
      'Takeaway Orders',
      'Total Revenue',
      'Cash Sales',
      'UPI Sales',
      'Card Sales',
      'Total Discount',
      'Total Tax (5%)',
      'Opening Float',
      'Cash Expenses',
      'Expected Cash',
      'Counted Cash',
      'Cash Variance',
      'Drawer Status',
      'Notes',
    ];

    const rows = filteredZReports.map(r => {
      const cd = r.cashDrawer;
      const statusText = !cd ? 'Unreconciled' : cd.variance === 0 ? 'Balanced' : cd.variance < 0 ? 'Shortage' : 'Overage';
      return [
        `"${r.dateKey}"`,
        `"${r.formattedDate || r.dateKey}"`,
        `"${r.closedAt ? new Date(r.closedAt).toLocaleString() : 'Active/Live'}"`,
        `"${r.isAutoClosed ? 'Auto (02:00 AM Cron)' : 'Manual Manager Close'}"`,
        r.totalOrders || 0,
        r.dineInOrders || 0,
        r.takeawayOrders || 0,
        Number(r.totalRevenue || 0).toFixed(2),
        Number(r.cashRevenue || 0).toFixed(2),
        Number(r.upiRevenue || 0).toFixed(2),
        Number(r.cardRevenue || 0).toFixed(2),
        Number(r.totalDiscount || 0).toFixed(2),
        Number(r.totalTax || 0).toFixed(2),
        cd ? Number(cd.openingFloat || 0).toFixed(2) : '0.00',
        cd ? Number(cd.cashExpenses || 0).toFixed(2) : '0.00',
        cd ? Number(cd.expectedCash || 0).toFixed(2) : '0.00',
        cd ? Number(cd.actualCash || 0).toFixed(2) : '0.00',
        cd ? Number(cd.variance || 0).toFixed(2) : '0.00',
        `"${statusText}"`,
        `"${(cd?.notes || '').replace(/"/g, '""')}"`,
      ].join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `FlowPOS-ZReports-Archive-${zPeriod}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 max-w-7xl mx-auto p-4 sm:p-6 print:p-0 print:max-w-none">
      {/* Date Range Selector & Global Filter Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-2.5 rounded-xl bg-card border border-border shadow-2xs print:hidden">
        {/* Preset Range Buttons */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1 md:pb-0">
          <span className="text-xs font-medium text-muted-foreground mr-1.5">
            Period
          </span>
          {[
            { id: 'today', label: 'Today' },
            { id: 'yesterday', label: 'Yesterday' },
            { id: '7days', label: '7 Days' },
            { id: '30days', label: '30 Days' },
            { id: 'all', label: 'All Data' },
          ].map(preset => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleRangeChange(preset.id as any)}
              className={`h-7 px-2.5 rounded-md text-xs transition-colors cursor-pointer ${dateRange === preset.id
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-semibold shadow-xs'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/60 font-medium'
                }`}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setDateRange('custom')}
            className={`h-7 px-2.5 rounded-md text-xs transition-colors cursor-pointer ${dateRange === 'custom'
              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-semibold shadow-xs'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60 font-medium'
              }`}
          >
            Custom Range
          </button>
        </div>

        {/* Custom Range Date Pickers */}
        {dateRange === 'custom' && (
          <form onSubmit={handleCustomDateSubmit} className="flex items-center gap-2 flex-wrap">
            <input
              type="date"
              value={customStartDate}
              onChange={e => setCustomStartDate(e.target.value)}
              className="h-7 px-2 rounded-md bg-background border border-border text-xs font-medium"
            />
            <span className="text-xs text-muted-foreground">to</span>
            <input
              type="date"
              value={customEndDate}
              onChange={e => setCustomEndDate(e.target.value)}
              className="h-7 px-2 rounded-md bg-background border border-border text-xs font-medium"
            />
            <button
              type="submit"
              className="h-7 px-3 rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-xs font-medium cursor-pointer"
            >
              Apply
            </button>
          </form>
        )}

        {/* Channel & Payment Filters */}
        <div className="flex items-center gap-2">
          <select
            value={orderTypeFilter}
            onChange={e => setOrderTypeFilter(e.target.value as any)}
            className="h-7 px-2.5 rounded-md bg-background border border-border text-xs font-medium text-foreground cursor-pointer focus:outline-hidden"
          >
            <option value="all">All order types</option>
            <option value="dinein">Dine-In only</option>
            <option value="takeaway">Takeaway / Parcel only</option>
          </select>

          <select
            value={paymentFilter}
            onChange={e => setPaymentFilter(e.target.value as any)}
            className="h-7 px-2.5 rounded-md bg-background border border-border text-xs font-medium text-foreground cursor-pointer focus:outline-hidden"
          >
            <option value="all">All payment modes</option>
            <option value="cash">Cash only</option>
            <option value="upi">UPI only</option>
            <option value="split">Split only</option>
          </select>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex items-center gap-1 border-b border-border overflow-x-auto pb-px print:hidden">
        <button
          type="button"
          onClick={() => handleTabChange('summary')}
          className={`h-9 px-3 text-xs flex items-center gap-1.5 transition-colors border-b-2 cursor-pointer shrink-0 ${activeTab === 'summary'
            ? 'border-[#c59b27] text-foreground font-semibold'
            : 'border-transparent text-muted-foreground hover:text-foreground font-medium'
            }`}
        >
          <span>Executive summary</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('zreport')}
          className={`h-9 px-3 text-xs flex items-center gap-1.5 transition-colors border-b-2 cursor-pointer shrink-0 ${activeTab === 'zreport'
            ? 'border-[#c59b27] text-foreground font-semibold'
            : 'border-transparent text-muted-foreground hover:text-foreground font-medium'
            }`}
        >
          <span>Z-Report &amp; Shift Close</span>
          {runningOrders.length > 0 && (
            <span className="px-1.5 py-0.2 bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-500/30 rounded font-mono text-[10px] font-medium">
              {runningOrders.length} Open
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('detailed')}
          className={`h-9 px-3 text-xs flex items-center gap-1.5 transition-colors border-b-2 cursor-pointer shrink-0 ${activeTab === 'detailed'
            ? 'border-[#c59b27] text-foreground font-semibold'
            : 'border-transparent text-muted-foreground hover:text-foreground font-medium'
            }`}
        >
          <span>Detailed orders</span>
          <span className="text-[10px] font-mono text-muted-foreground">({filteredDetailedOrders.length})</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('products')}
          className={`h-9 px-3 text-xs flex items-center gap-1.5 transition-colors border-b-2 cursor-pointer shrink-0 ${activeTab === 'products'
            ? 'border-[#c59b27] text-foreground font-semibold'
            : 'border-transparent text-muted-foreground hover:text-foreground font-medium'
            }`}
        >
          <span>Dish sales</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('hourly')}
          className={`h-9 px-3 text-xs flex items-center gap-1.5 transition-colors border-b-2 cursor-pointer shrink-0 ${activeTab === 'hourly'
            ? 'border-[#c59b27] text-foreground font-semibold'
            : 'border-transparent text-muted-foreground hover:text-foreground font-medium'
            }`}
        >
          <span>Peak hours</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('payments')}
          className={`h-9 px-3 text-xs flex items-center gap-1.5 transition-colors border-b-2 cursor-pointer shrink-0 ${activeTab === 'payments'
            ? 'border-[#c59b27] text-foreground font-semibold'
            : 'border-transparent text-muted-foreground hover:text-foreground font-medium'
            }`}
        >
          <span>Payment tender</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('cancellations')}
          className={`h-9 px-3 text-xs flex items-center gap-1.5 transition-colors border-b-2 cursor-pointer shrink-0 ${activeTab === 'cancellations'
            ? 'border-[#c59b27] text-foreground font-semibold'
            : 'border-transparent text-muted-foreground hover:text-foreground font-medium'
            }`}
        >
          <span>Cancellations</span>
          <span className="text-[10px] font-mono text-muted-foreground">({financialMetrics.cancelledCount})</span>
        </button>
      </div>

      {/* TAB 1: EXECUTIVE SUMMARY */}
      {activeTab === 'summary' && (
        <div className="space-y-4">
          {/* Key KPI Cards Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-card border border-[#c59b27]/30 shadow-2xs">
              <span className="text-xs font-medium text-muted-foreground block">Net sales</span>
              <div className="text-2xl font-bold font-mono tabular-nums text-foreground mt-1">
                ₹{financialMetrics.netSales.toFixed(2)}
              </div>
              <span className="text-xs text-muted-foreground mt-1 block">
                {financialMetrics.completedCount} settled tickets
              </span>
            </div>

            <div className="p-4 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-xs font-medium text-muted-foreground block">Gross menu subtotal</span>
              <div className="text-2xl font-bold font-mono tabular-nums text-foreground mt-1">
                ₹{financialMetrics.grossSales.toFixed(2)}
              </div>
              <span className="text-xs text-muted-foreground mt-1 block">
                Before discounts &amp; packing
              </span>
            </div>

            <div className="p-4 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-xs font-medium text-muted-foreground block">Average ticket (AOV)</span>
              <div className="text-2xl font-bold font-mono tabular-nums text-foreground mt-1">
                ₹{financialMetrics.aov.toFixed(2)}
              </div>
              <span className="text-xs text-muted-foreground mt-1 block">
                Per completed customer bill
              </span>
            </div>

            <div className="p-4 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-xs font-medium text-muted-foreground block">GST tax collected (5%)</span>
              <div className="text-2xl font-bold font-mono tabular-nums text-foreground mt-1">
                ₹{financialMetrics.totalTax.toFixed(2)}
              </div>
              <span className="text-xs font-mono text-muted-foreground mt-1 block">
                CGST ₹{financialMetrics.cgst.toFixed(2)} · SGST ₹{financialMetrics.sgst.toFixed(2)}
              </span>
            </div>
          </div>

          {/* Secondary Financial Indicators */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-muted/20 border border-border">
              <span className="text-xs font-medium text-muted-foreground block">Discounts given</span>
              <span className="text-base font-semibold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1 block">
                -₹{financialMetrics.totalDiscount.toFixed(2)}
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-muted/20 border border-border">
              <span className="text-xs font-medium text-muted-foreground block">Packaging charges</span>
              <span className="text-base font-semibold font-mono tabular-nums text-foreground mt-1 block">
                ₹{financialMetrics.totalPacking.toFixed(2)}
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-muted/20 border border-border">
              <span className="text-xs font-medium text-muted-foreground block">Dining channels</span>
              <span className="text-base font-semibold font-mono tabular-nums text-foreground mt-1 block">
                {financialMetrics.dineInCount} dine-in · {financialMetrics.takeawayCount} takeaway
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-muted/20 border border-border">
              <span className="text-xs font-medium text-muted-foreground block">Open / running tables</span>
              <span className={`text-base font-semibold font-mono tabular-nums mt-1 block ${financialMetrics.runningCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-foreground'}`}>
                {financialMetrics.runningCount} open (₹{financialMetrics.runningOrdersValue.toFixed(2)})
              </span>
            </div>
          </div>

          {/* Top 5 Best Selling Dishes Preview */}
          <div className="p-4 rounded-xl bg-card border border-border shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                Top selling dishes
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('products')}
                className="text-xs font-medium text-[#c59b27] hover:underline cursor-pointer"
              >
                View all dishes →
              </button>
            </div>
            <div className="divide-y divide-border">
              {productMetrics.topProducts.slice(0, 5).map((p, idx) => (
                <div key={idx} className="py-2.5 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-muted text-muted-foreground font-mono font-medium text-[11px] flex items-center justify-center">
                      {idx + 1}
                    </span>
                    <div>
                      <span className="font-medium text-foreground">{p.name}</span>
                      <span className="text-xs text-muted-foreground ml-2">({p.categoryName})</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="font-mono tabular-nums font-medium text-foreground">{p.quantity} sold</span>
                    <span className="text-xs font-mono tabular-nums text-muted-foreground ml-3 block sm:inline">
                      ₹{p.revenue.toFixed(2)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: UNIFIED Z-REPORT & SHIFT CLOSING (WITH REGISTER BALANCING) */}
      {activeTab === 'zreport' && (
        <div className="space-y-4">
          {/* TOAST / ACTION NOTIFICATION */}
          {toastNotification && (
            <div
              className={`p-3 rounded-xl border flex items-center justify-between text-xs font-bold animate-in fade-in slide-in-from-top-2 ${toastNotification.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                : toastNotification.type === 'error'
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-200'
                  : 'bg-primary/10 border-primary/30 text-primary'
                }`}
            >
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full shrink-0 ${toastNotification.type === 'success' ? 'bg-emerald-600' : toastNotification.type === 'error' ? 'bg-rose-600' : 'bg-primary'}`} />
                <span>{toastNotification.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setToastNotification(null)}
                className="w-5 h-5 flex items-center justify-center hover:bg-black/5 rounded text-xs cursor-pointer"
                title="Dismiss"
              >
                ✕
              </button>
            </div>
          )}

          {/* AUDIT CHECK 1: ACTIVE / UNSETTLED TABLES WARNING BANNER */}
          {runningOrders.length > 0 ? (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                <span className="text-xs font-medium text-amber-900 dark:text-amber-200">
                  {runningOrders.length} active ticket(s) currently open (₹{totalRunningValue.toFixed(2)} pending) — settle before closing shift
                </span>
              </div>
              <Link
                href="/admin/pos"
                className="text-xs font-semibold text-amber-800 dark:text-amber-300 hover:underline shrink-0"
              >
                Go to POS to Settle →
              </Link>
            </div>
          ) : (
            <div className="p-2.5 rounded-xl bg-muted/20 border border-border flex items-center justify-between text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                <span>All dining tables and takeaway orders are settled. Shift is ready for closure.</span>
              </div>
              <span className="font-mono text-[11px]">0 open tickets</span>
            </div>
          )}

          {/* ACTION BAR: LIVE SHIFT Z-REPORT & CONTROLS */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-card border border-border shadow-2xs">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-sm text-foreground">Live Shift Z-Report</h3>
                <span className="px-2 py-0.5 rounded bg-muted text-muted-foreground text-[10px] font-mono">
                  Shift {todayKey}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Daily shift auto-resets at 02:00 AM IST or manually with register balancing
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSyncAllZReports}
                disabled={isSyncingAll}
                className="h-8 px-3 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-medium cursor-pointer disabled:opacity-50 transition-colors shadow-2xs"
                title="Verify and synchronize audit logs across database and Redis"
              >
                {isSyncingAll ? 'Reconciling...' : 'Reconcile Data'}
              </button>
              <button
                type="button"
                onClick={handlePrintLiveZReport}
                disabled={isPrintingZDate === 'live'}
                className="h-8 px-3 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-medium cursor-pointer disabled:opacity-50 transition-colors shadow-2xs"
                title="Print live Z-Report to thermal receipt printer"
              >
                {isPrintingZDate === 'live' ? 'Printing...' : 'Thermal Print Z-Report'}
              </button>
              <button
                type="button"
                onClick={() => setIsShiftCloseConfirmOpen(true)}
                disabled={isClosingShift}
                className="h-8 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer shadow-2xs transition-colors disabled:opacity-50"
                title="Archive today's settled orders and start fresh shift"
              >
                {isClosingShift ? 'Closing...' : 'Close Shift & Archive'}
              </button>
            </div>
          </div>

          {/* CASH DRAWER RECONCILIATION */}
          <div className="p-4 rounded-xl bg-card border border-border shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/60 pb-3">
              <div>
                <h4 className="font-semibold text-sm text-foreground">Cash Drawer Reconciliation</h4>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Verify currency notes in till against expected system cash before shift close
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Drawer status:</span>
                <span className={`px-2.5 py-0.5 rounded text-xs font-mono font-medium ${cashVariance === 0
                  ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                  : cashVariance < 0
                    ? 'bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300'
                    : 'bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300'
                  }`}>
                  {cashVariance === 0 ? 'Balanced (₹0.00)' : cashVariance < 0 ? `-₹${Math.abs(cashVariance).toFixed(2)} Short` : `+₹${cashVariance.toFixed(2)} Over`}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3 rounded-lg bg-muted/20 border border-border space-y-1">
                <label className="text-xs font-medium text-muted-foreground block">
                  1. Opening float
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-mono text-muted-foreground">₹</span>
                  <input
                    type="number"
                    min="0"
                    value={openingFloat}
                    onChange={e => setOpeningFloat(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-background border border-border rounded px-2 py-1 text-xs font-semibold font-mono tabular-nums text-foreground focus:outline-hidden"
                  />
                </div>
                <span className="text-[10px] text-muted-foreground block">Morning starting till</span>
              </div>

              <div className="p-3 rounded-lg bg-muted/20 border border-border space-y-1">
                <span className="text-xs font-medium text-muted-foreground block">
                  2. (+) Cash sales collected
                </span>
                <div className="text-sm font-semibold font-mono tabular-nums text-foreground py-1">
                  ₹{currentCashSales.toFixed(2)}
                </div>
                <span className="text-[10px] text-muted-foreground block">Direct cash &amp; split cash</span>
              </div>

              <div className="p-3 rounded-lg bg-muted/20 border border-border space-y-1">
                <label className="text-xs font-medium text-muted-foreground block">
                  3. (-) Petty expenses paid
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-mono text-muted-foreground">₹</span>
                  <input
                    type="number"
                    min="0"
                    value={cashExpenses}
                    onChange={e => setCashExpenses(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-background border border-border rounded px-2 py-1 text-xs font-semibold font-mono tabular-nums text-rose-600 dark:text-rose-400 focus:outline-hidden"
                  />
                </div>
                <span className="text-[10px] text-muted-foreground block">Petty payments from till</span>
              </div>

              <div className="p-3 rounded-lg bg-[#c59b27]/5 border border-[#c59b27]/20 space-y-1">
                <span className="text-xs font-medium text-[#c59b27] block">
                  4. Expected in drawer
                </span>
                <div className="text-sm font-bold font-mono tabular-nums text-foreground py-1">
                  ₹{expectedCashInDrawer.toFixed(2)}
                </div>
                <span className="text-[10px] text-muted-foreground block">Float + Cash - Expenses</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="p-3 rounded-lg border border-border bg-background space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-foreground">
                    Actual counted cash in till
                  </label>
                  <button
                    type="button"
                    onClick={() => setCountedCash(expectedCashInDrawer.toString())}
                    className="text-xs text-primary hover:underline font-medium cursor-pointer"
                  >
                    Match expected (₹{expectedCashInDrawer.toFixed(2)})
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold font-mono text-muted-foreground">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={countedCash}
                    onChange={e => setCountedCash(e.target.value)}
                    placeholder={expectedCashInDrawer.toFixed(2)}
                    className="w-full text-sm font-semibold font-mono tabular-nums bg-muted/10 border border-border rounded-lg px-2.5 py-1 text-foreground focus:outline-hidden"
                  />
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Physically count currency notes and coins at closing
                </p>
              </div>

              <div className="p-3 rounded-lg border border-border bg-background space-y-1.5">
                <label className="text-xs font-medium text-foreground block">
                  Reconciliation notes &amp; expense reasons
                </label>
                <input
                  type="text"
                  value={expenseReason}
                  onChange={e => setExpenseReason(e.target.value)}
                  placeholder="e.g. Milk purchase ₹120, Cylinder tip ₹50..."
                  className="w-full text-xs bg-muted/10 border border-border rounded-lg px-2.5 py-1.5 text-foreground placeholder:text-muted-foreground focus:outline-hidden"
                />
                <p className="text-[10px] text-muted-foreground">
                  Audit notes will be permanently archived on the Z-Report and thermal slip
                </p>
              </div>
            </div>

            {/* REAL-TIME DISCREPANCY NOTIFICATION */}
            {cashVariance !== 0 && (
              <div className={`p-3 rounded-xl border flex items-center justify-between text-xs font-medium ${cashVariance < 0
                ? 'bg-rose-500/10 border-rose-500/20 text-rose-800 dark:text-rose-300'
                : 'bg-amber-500/10 border-amber-500/20 text-amber-800 dark:text-amber-300'
                }`}>
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${cashVariance < 0 ? 'bg-rose-600' : 'bg-amber-600'}`} />
                  <span>
                    {cashVariance < 0
                      ? `Shortage: Physical drawer has ₹${Math.abs(cashVariance).toFixed(2)} less cash than expected`
                      : `Overage: Physical drawer has ₹${cashVariance.toFixed(2)} more cash than expected`}
                  </span>
                </div>
                <span className="font-mono tabular-nums text-xs font-bold">
                  Variance: {cashVariance > 0 ? `+₹${cashVariance.toFixed(2)}` : `-₹${Math.abs(cashVariance).toFixed(2)}`}
                </span>
              </div>
            )}
          </div>

          {/* LIVE SHIFT KEY METRICS CARDS */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-xs font-medium text-muted-foreground block">Shift Net Sales</span>
              <div className="text-xl font-bold font-mono tabular-nums text-foreground mt-1">
                ₹{financialMetrics.netSales.toFixed(2)}
              </div>
              <span className="text-xs text-muted-foreground mt-0.5 block">
                {validCompletedOrders.length} settled bill{validCompletedOrders.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="p-4 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-xs font-medium text-muted-foreground block">Cash Collections</span>
              <div className="text-xl font-bold font-mono tabular-nums text-foreground mt-1">
                ₹{paymentMetrics.totalCashCollected.toFixed(2)}
              </div>
              <span className="text-xs text-muted-foreground mt-0.5 block">
                {paymentMetrics.cashPercent.toFixed(1)}% of total turnover
              </span>
            </div>

            <div className="p-4 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-xs font-medium text-muted-foreground block">Digital &amp; UPI</span>
              <div className="text-xl font-bold font-mono tabular-nums text-foreground mt-1">
                ₹{paymentMetrics.totalUpiCollected.toFixed(2)}
              </div>
              <span className="text-xs text-muted-foreground mt-0.5 block">
                {paymentMetrics.upiPercent.toFixed(1)}% of total turnover
              </span>
            </div>

            <div className="p-4 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-xs font-medium text-muted-foreground block">GST Tax Collected (5%)</span>
              <div className="text-xl font-bold font-mono tabular-nums text-foreground mt-1">
                ₹{financialMetrics.totalTax.toFixed(2)}
              </div>
              <span className="text-xs text-muted-foreground mt-0.5 block font-mono">
                CGST ₹{financialMetrics.cgst.toFixed(2)} · SGST ₹{financialMetrics.sgst.toFixed(2)}
              </span>
            </div>
          </div>

          {/* HISTORICAL Z-REPORTS ARCHIVE */}
          <div className="p-4 rounded-xl bg-card border border-border shadow-2xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60 pb-3">
              <div>
                <h4 className="font-semibold text-sm text-foreground">
                  Historical Z-Reports Audit Archive
                </h4>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Permanent daily closing summaries stored across database and audit logs
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Period Range Filter Buttons */}
                <div className="flex items-center gap-1 bg-muted/30 p-0.5 rounded-lg border border-border text-xs">
                  {(['7days', '30days', '90days', 'all'] as const).map(p => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleZPeriodChange(p)}
                      className={`h-7 px-2.5 rounded-md font-medium cursor-pointer transition-colors ${zPeriod === p
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-semibold shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                        }`}
                    >
                      {p === '7days' ? '7 Days' : p === '30days' ? '30 Days' : p === '90days' ? '90 Days' : 'All Data'}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={exportZReportsToCSV}
                  className="h-8 px-3 rounded-lg border border-border bg-card hover:bg-muted text-xs font-medium shadow-xs cursor-pointer"
                  title="Export historical Z-Reports archive to CSV"
                >
                  Export CSV
                </button>
              </div>
            </div>

            {/* Search Input for Historical Z-Reports */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type="text"
                  value={zSearchQuery}
                  onChange={e => setZSearchQuery(e.target.value)}
                  placeholder="Filter past reports by date (e.g. 2026-11-25) or revenue..."
                  className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden"
                />
              </div>
              <button
                type="button"
                onClick={() => fetchZReports(zPeriod, true)}
                disabled={isZReportsLoading}
                className="h-8 px-3 rounded-lg border border-border bg-card hover:bg-muted text-xs font-medium cursor-pointer disabled:opacity-50"
                title="Reload Z-Reports archive"
              >
                {isZReportsLoading ? 'Refreshing...' : 'Refresh'}
              </button>
            </div>

            {/* Table of Historical Z-Reports */}
            <div className="border border-border rounded-xl overflow-hidden bg-card">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/40 text-xs font-semibold text-muted-foreground border-b border-border">
                  <tr>
                    <th className="py-2.5 px-3">Business date</th>
                    <th className="py-2.5 px-3">Shift status</th>
                    <th className="py-2.5 px-3 text-right">Bills settled</th>
                    <th className="py-2.5 px-3 text-right">Cash</th>
                    <th className="py-2.5 px-3 text-right">UPI / online</th>
                    <th className="py-2.5 px-3 text-right">Total net sales</th>
                    <th className="py-2.5 px-3 text-center">Cash reconciliation</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredZReports.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-muted-foreground text-xs">
                        {isZReportsLoading ? 'Loading archived Z-Reports...' : 'No historical daily Z-Reports found for this range.'}
                      </td>
                    </tr>
                  ) : (
                    filteredZReports.map(rep => {
                      const isExpanded = expandedZDate === rep.dateKey;
                      const cd = rep.cashDrawer;
                      return (
                        <React.Fragment key={rep.dateKey}>
                          <tr className="hover:bg-muted/20 transition-colors">
                            <td className="py-2.5 px-3">
                              <span className="font-bold text-foreground block font-mono text-[11px]">
                                {rep.formattedDate || rep.dateKey}
                              </span>
                              <span className="text-[10px] text-muted-foreground font-mono">
                                {rep.dateKey}
                              </span>
                            </td>
                            <td className="py-2.5 px-3">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${rep.isAutoClosed
                                ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/30'
                                : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                                }`}>
                                {rep.isAutoClosed ? 'Auto Shift Close' : 'Manager Closed'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground">
                              {rep.totalOrders || 0}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-foreground">
                              ₹{Number(rep.cashRevenue || 0).toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-foreground">
                              ₹{Number(rep.upiRevenue || 0).toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground">
                              ₹{Number(rep.totalRevenue || 0).toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              {cd ? (
                                <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${cd.variance === 0
                                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                  : cd.variance < 0
                                    ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                  }`}>
                                  {cd.variance === 0 ? '✓ Balanced' : cd.variance < 0 ? `-₹${Math.abs(cd.variance).toFixed(2)} Short` : `+₹${cd.variance.toFixed(2)} Over`}
                                </span>
                              ) : (
                                <span className="text-[10px] text-muted-foreground font-mono">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handlePrintHistoricalZReport(rep)}
                                  disabled={isPrintingZDate === rep.dateKey}
                                  className="h-6 px-2 rounded-md border border-border hover:bg-muted text-foreground text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50"
                                  title="Print thermal Z-Report receipt"
                                >
                                  {isPrintingZDate === rep.dateKey ? 'Printing...' : 'Print'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setExpandedZDate(isExpanded ? null : rep.dateKey)}
                                  className="h-6 w-6 rounded-md border border-border hover:bg-muted text-foreground font-mono font-bold text-xs flex items-center justify-center transition-colors cursor-pointer"
                                  title="Expand items breakdown"
                                >
                                  {isExpanded ? '−' : '+'}
                                </button>
                              </div>
                            </td>
                          </tr>

                          {/* EXPANDED BREAKDOWN ROW */}
                          {isExpanded && (
                            <tr className="bg-muted/10 border-b border-border">
                              <td colSpan={8} className="p-3">
                                <div className="space-y-2 text-xs">
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2">
                                    <span className="font-bold text-foreground">
                                      Dishes Sold on {rep.formattedDate || rep.dateKey} ({(rep.itemsSold || []).length} items)
                                    </span>
                                    <div className="flex items-center gap-3 text-muted-foreground font-mono text-[11px]">
                                      <span>Dine-In: {rep.dineInOrders || 0}</span>
                                      <span>Takeaway: {rep.takeawayOrders || 0}</span>
                                      <span>Discounts: ₹{Number(rep.totalDiscount || 0).toFixed(2)}</span>
                                      <span>GST: ₹{Number(rep.totalTax || 0).toFixed(2)}</span>
                                    </div>
                                  </div>

                                  {cd && (
                                    <div className="p-2.5 rounded-lg bg-background border border-border flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                      <div className="flex items-center gap-3">
                                        <span>Opening Float: <strong>₹{cd.openingFloat?.toFixed(2)}</strong></span>
                                        <span>(+) Cash Sales: <strong>₹{cd.cashSales?.toFixed(2)}</strong></span>
                                        {cd.cashExpenses > 0 && <span>(-) Expenses: <strong className="text-rose-600">-₹{cd.cashExpenses?.toFixed(2)}</strong></span>}
                                        <span>Expected: <strong>₹{cd.expectedCash?.toFixed(2)}</strong></span>
                                        <span>Counted: <strong>₹{cd.actualCash?.toFixed(2)}</strong></span>
                                      </div>
                                      <span className={`font-bold font-mono ${cd.variance === 0 ? 'text-emerald-600' : cd.variance < 0 ? 'text-rose-600' : 'text-amber-600'}`}>
                                        Variance: {cd.variance === 0 ? '₹0.00 (Balanced)' : cd.variance < 0 ? `-₹${Math.abs(cd.variance).toFixed(2)} Short` : `+₹${cd.variance.toFixed(2)} Over`}
                                      </span>
                                    </div>
                                  )}

                                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 pt-1">
                                    {(rep.itemsSold || []).slice(0, 16).map((item, idx) => (
                                      <div key={idx} className="p-2 rounded-lg bg-background border border-border/60 flex items-center justify-between text-[11px]">
                                        <span className="truncate pr-1">{item.name}</span>
                                        <span className="font-bold font-mono shrink-0">{item.quantity}x</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DETAILED ORDERS REPORT */}
      {activeTab === 'detailed' && (
        <div className="space-y-3">
          {/* Search Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="relative flex-1 max-w-md">
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search Invoice # (YY/MM/DD/XXXX), Order ID, Token #, Customer..."
                className="w-full px-3 py-1.5 rounded-lg bg-background border border-border text-xs font-medium text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground font-mono">
                Showing {filteredDetailedOrders.length} orders
              </span>
              <button
                type="button"
                onClick={exportDetailedOrdersToCSV}
                className="h-8 px-3 rounded-lg border border-border bg-card hover:bg-muted text-xs font-medium cursor-pointer shadow-2xs"
                title="Export detailed orders to CSV"
              >
                Export CSV
              </button>
            </div>
          </div>

          {/* Detailed Orders Table */}
          <div className="border border-border rounded-xl bg-card overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/40 text-xs font-semibold text-muted-foreground border-b border-border">
                  <tr>
                    <th className="py-2.5 px-3">Date / time</th>
                    <th className="py-2.5 px-3">Invoice</th>
                    <th className="py-2.5 px-3">Order ID</th>
                    <th className="py-2.5 px-2">Type</th>
                    <th className="py-2.5 px-2">Table / token</th>
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-2 text-right">Items</th>
                    <th className="py-2.5 px-3 text-right">Subtotal</th>
                    <th className="py-2.5 px-3 text-right">GST 5%</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                    <th className="py-2.5 px-2">Payment</th>
                    <th className="py-2.5 px-2">Status</th>
                    <th className="py-2.5 px-2 text-center">Items</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredDetailedOrders.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="py-8 text-center text-muted-foreground text-xs">
                        No orders match the selected filters or search query.
                      </td>
                    </tr>
                  ) : (
                    paginatedDetailedOrders.map((o: any) => {
                      const isExpanded = expandedOrderIds.has(o.id);
                      return (
                        <React.Fragment key={o.id}>
                          <tr
                            onClick={() => toggleRowExpand(o.id)}
                            className="hover:bg-muted/30 cursor-pointer transition-colors"
                          >
                            <td className="py-2 px-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                              {new Date(o.createdAt || Date.now()).toLocaleDateString([], { month: 'numeric', day: 'numeric' })}{' '}
                              {new Date(o.createdAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </td>
                            <td className="py-2 px-3 font-mono font-bold text-primary">
                              {o.invoiceNo || '—'}
                            </td>
                            <td className="py-2 px-3 font-mono text-muted-foreground">
                              {o.id}
                            </td>
                            <td className="py-2 px-2 font-medium">
                              {o.orderType || (String(o.tableNumber || '').toLowerCase().includes('takeaway') ? 'Takeaway' : 'Dine-In')}
                            </td>
                            <td className="py-2 px-2 font-mono font-semibold">
                              {o.tokenNumber ? `#${o.tokenNumber}` : o.tableNumber || '—'}
                            </td>
                            <td className="py-2 px-3 font-medium truncate max-w-[120px]">
                              {o.customerName || 'Walk-in'}
                            </td>
                            <td className="py-2 px-2 text-right font-mono font-bold">
                              {Array.isArray(o.items) ? o.items.reduce((s: number, it: any) => s + (Number(it.quantity) || 1), 0) : 0}
                            </td>
                            <td className="py-2 px-3 text-right font-mono">
                              ₹{Number(o.subtotal || o.totalAmount || 0).toFixed(2)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-muted-foreground">
                              ₹{Number(o.taxAmount || 0).toFixed(2)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-foreground">
                              ₹{Number(o.totalAmount || 0).toFixed(2)}
                            </td>
                            <td className="py-2 px-2 font-semibold">
                              {o.paymentMode || 'Pending'}
                            </td>
                            <td className="py-2 px-2 font-bold">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${o.status === 'Completed'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : o.status === 'Cancelled'
                                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  }`}
                              >
                                {o.status}
                              </span>
                            </td>
                            <td className="py-2 px-2 text-center text-muted-foreground font-mono font-bold text-xs">
                              {isExpanded ? '−' : '+'}
                            </td>
                          </tr>

                          {/* Expandable Line-Item Breakdown */}
                          {isExpanded && (
                            <tr className="bg-muted/20">
                              <td colSpan={13} className="p-3 pl-8">
                                <div className="space-y-1.5 bg-card p-3 rounded-lg border border-border">
                                  <div className="font-bold text-xs text-foreground flex items-center justify-between">
                                    <span>Line Items for Order {o.id}</span>
                                    <span className="font-mono text-[11px] text-muted-foreground">
                                      Waiter: {o.waiterName || 'Counter'} {o.customerPhone ? `• Phone: ${o.customerPhone}` : ''}
                                    </span>
                                  </div>
                                  <div className="divide-y divide-border text-xs">
                                    {(o.items || []).map((it: any, i: number) => (
                                      <div key={i} className="py-1 flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                          <span className="font-mono font-bold text-primary">{it.quantity}×</span>
                                          <span className="font-medium text-foreground">{it.name}</span>
                                          {it.notes && <span className="text-[10px] text-amber-600">({it.notes})</span>}
                                        </div>
                                        <div className="font-mono font-medium">
                                          ₹{Number(it.price || 0).toFixed(2)} each = ₹{(Number(it.price || 0) * Number(it.quantity || 1)).toFixed(2)}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pagination Controls */}
          {filteredDetailedOrders.length > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-3 py-2.5 bg-card border border-border rounded-xl text-xs shadow-2xs">
              <div className="flex items-center gap-2 text-muted-foreground">
                <span>
                  Showing{' '}
                  <span className="font-semibold text-foreground font-mono">
                    {Math.min((detailedPage - 1) * detailedPageSize + 1, filteredDetailedOrders.length)}
                  </span>{' '}
                  to{' '}
                  <span className="font-semibold text-foreground font-mono">
                    {Math.min(detailedPage * detailedPageSize, filteredDetailedOrders.length)}
                  </span>{' '}
                  of <span className="font-semibold text-foreground font-mono">{filteredDetailedOrders.length}</span> orders
                </span>
                <span className="hidden sm:inline text-border">|</span>
                <div className="flex items-center gap-1.5">
                  <span className="hidden sm:inline">Per page:</span>
                  <select
                    value={detailedPageSize}
                    onChange={(e) => {
                      setDetailedPageSize(Number(e.target.value));
                      setDetailedPage(1);
                    }}
                    className="bg-background border border-border rounded px-1.5 py-0.5 text-xs font-medium cursor-pointer"
                  >
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDetailedPage(p => Math.max(1, p - 1))}
                  disabled={detailedPage <= 1}
                  className="px-2.5 py-1 rounded border border-border bg-background hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed font-medium transition-colors cursor-pointer"
                >
                  Previous
                </button>
                <span className="px-2 font-mono text-muted-foreground">
                  Page <strong className="text-foreground">{detailedPage}</strong> of{' '}
                  <strong className="text-foreground">{totalPages}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setDetailedPage(p => Math.min(totalPages, p + 1))}
                  disabled={detailedPage >= totalPages}
                  className="px-2.5 py-1 rounded border border-border bg-background hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed font-medium transition-colors cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PRODUCTS & CATEGORIES */}
      {activeTab === 'products' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Top Selling Products Table */}
          <div className="md:col-span-2 p-4 rounded-xl bg-card border border-border shadow-2xs space-y-3">
            <h3 className="text-sm font-semibold text-foreground">
              Dish sales performance ({productMetrics.topProducts.length} items)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/40 text-xs font-semibold text-muted-foreground border-b border-border">
                  <tr>
                    <th className="py-2.5 px-2">#</th>
                    <th className="py-2.5 px-3">Dish name</th>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3 text-right">Quantity sold</th>
                    <th className="py-2.5 px-3 text-right">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {productMetrics.topProducts.map((p, idx) => (
                    <tr key={idx} className="hover:bg-muted/20">
                      <td className="py-2 px-2 font-mono text-muted-foreground font-bold">{idx + 1}</td>
                      <td className="py-2 px-3 font-semibold text-foreground">{p.name}</td>
                      <td className="py-2 px-3 text-muted-foreground">{p.categoryName}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-foreground">{p.quantity}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-primary">₹{p.revenue.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Category Sales Share */}
          <div className="p-4 rounded-xl bg-card border border-border shadow-2xs space-y-3">
            <h3 className="text-sm font-semibold text-foreground">
              Category revenue share
            </h3>
            <div className="space-y-3">
              {productMetrics.categorySales.map((c, idx) => {
                const totalRev = financialMetrics.netSales || 1;
                const percent = (c.revenue / totalRev) * 100;
                return (
                  <div key={idx} className="space-y-1">
                    <div className="flex justify-between text-xs font-medium">
                      <span>{c.categoryName}</span>
                      <span className="font-mono tabular-nums">₹{c.revenue.toFixed(2)} ({percent.toFixed(1)}%)</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-[#c59b27] rounded-full transition-all"
                        style={{ width: `${Math.min(100, Math.max(2, percent))}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: PEAK HOURS & HOURLY DISTRIBUTION */}
      {activeTab === 'hourly' && (
        <div className="p-4 rounded-xl bg-card border border-border shadow-2xs space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Hourly order volume &amp; peak distribution
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Incoming ticket volume by hour to identify kitchen rush periods
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {hourlyMetrics.hours.map(h => {
              const pct = (h.orderCount / hourlyMetrics.maxOrders) * 100;
              const isPeak = h.orderCount >= Math.max(3, hourlyMetrics.maxOrders * 0.7);
              return (
                <div
                  key={h.hour}
                  className={`p-3 rounded-xl border flex flex-col justify-between transition-all ${isPeak
                    ? 'border-[#c59b27]/60 bg-[#c59b27]/10'
                    : h.orderCount > 0
                      ? 'border-border bg-card'
                      : 'border-border/40 bg-muted/20 opacity-60'
                    }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold font-mono text-foreground">{h.label}</span>
                    {isPeak && (
                      <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-[#c59b27]/20 text-[#c59b27] border border-[#c59b27]/30">
                        Peak rush
                      </span>
                    )}
                  </div>

                  <div className="mt-2 space-y-1">
                    <div className="flex justify-between text-[11px] font-mono tabular-nums">
                      <span className="text-muted-foreground">{h.orderCount} orders</span>
                      <span className="font-semibold text-foreground">₹{h.revenue.toFixed(2)}</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${isPeak ? 'bg-[#c59b27]' : 'bg-primary'
                          }`}
                        style={{ width: `${Math.min(100, Math.max(h.orderCount > 0 ? 5 : 0, pct))}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 5: PAYMENT BREAKDOWN */}
      {activeTab === 'payments' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-card border border-border shadow-2xs space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>Cash collections</span>
              <span className="font-mono tabular-nums font-semibold text-foreground">{paymentMetrics.cashPercent.toFixed(1)}%</span>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-foreground">
              ₹{paymentMetrics.totalCashCollected.toFixed(2)}
            </div>
            <span className="text-xs text-muted-foreground block">
              Direct cash ₹{paymentMetrics.cashTotal.toFixed(2)} + Split cash ₹{paymentMetrics.splitCash.toFixed(2)}
            </span>
          </div>

          <div className="p-4 rounded-xl bg-card border border-border shadow-2xs space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>Digital &amp; UPI</span>
              <span className="font-mono tabular-nums font-semibold text-foreground">{paymentMetrics.upiPercent.toFixed(1)}%</span>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-foreground">
              ₹{paymentMetrics.totalUpiCollected.toFixed(2)}
            </div>
            <span className="text-xs text-muted-foreground block">
              Direct UPI ₹{paymentMetrics.upiTotal.toFixed(2)} + Split UPI ₹{paymentMetrics.splitUpi.toFixed(2)}
            </span>
          </div>

          <div className="p-4 rounded-xl bg-card border border-border shadow-2xs space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>Card &amp; POS</span>
              <span className="font-mono tabular-nums font-semibold text-foreground">{paymentMetrics.cardPercent.toFixed(1)}%</span>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-foreground">
              ₹{paymentMetrics.totalCardCollected.toFixed(2)}
            </div>
            <span className="text-xs text-muted-foreground block">
              Direct card ₹{paymentMetrics.cardTotal.toFixed(2)} + Split card ₹{paymentMetrics.splitCard.toFixed(2)}
            </span>
          </div>
        </div>
      )}

      {/* TAB 6: CANCELLATIONS REPORT */}
      {activeTab === 'cancellations' && (
        <div className="space-y-3">
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-between">
            <span className="font-semibold text-xs text-rose-800 dark:text-rose-200">
              Cancelled / voided orders log ({cancelledOrders.length})
            </span>
            <span className="font-mono tabular-nums font-semibold text-xs text-rose-700 dark:text-rose-300">
              Total voided: ₹{financialMetrics.totalCancelledValue.toFixed(2)}
            </span>
          </div>

          <div className="border border-border rounded-xl bg-card overflow-hidden shadow-2xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 text-xs font-semibold text-muted-foreground border-b border-border">
                <tr>
                  <th className="py-2.5 px-3">Date / time</th>
                  <th className="py-2.5 px-3">Order ID</th>
                  <th className="py-2.5 px-3">Table / token</th>
                  <th className="py-2.5 px-3">Server / staff</th>
                  <th className="py-2.5 px-4">Cancellation reason</th>
                  <th className="py-2.5 px-3 text-right">Voided amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {cancelledOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-muted-foreground text-xs">
                      No cancelled orders found in the selected period.
                    </td>
                  </tr>
                ) : (
                  cancelledOrders.map((o: any) => (
                    <tr key={o.id} className="hover:bg-muted/20">
                      <td className="py-2.5 px-3 font-mono text-xs text-muted-foreground">
                        {new Date(o.cancelledAt || o.createdAt || Date.now()).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-medium text-foreground">{o.id}</td>
                      <td className="py-2.5 px-3 font-mono">{o.tokenNumber ? `#${o.tokenNumber}` : o.tableNumber || '—'}</td>
                      <td className="py-2.5 px-3">{o.waiterName || 'Staff'}</td>
                      <td className="py-2.5 px-4 text-rose-600 dark:text-rose-400 font-medium">
                        {o.cancelReason || 'Cancelled by staff'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-foreground">
                        ₹{Number(o.totalAmount || 0).toFixed(2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SHIFT CLOSE CONFIRMATION MODAL */}
      {isShiftCloseConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <h3 className="font-semibold text-sm text-foreground">
                Confirm shift close &amp; Z-Report archive
              </h3>
              <button
                type="button"
                onClick={() => setIsShiftCloseConfirmOpen(false)}
                className="w-5 h-5 flex items-center justify-center hover:bg-muted rounded text-xs text-muted-foreground cursor-pointer"
                title="Close"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <p className="text-muted-foreground">
                Closing shift will finalize today&apos;s Z-Report, archive settled orders to permanent audit history, and reset operational takeaway token counters for tomorrow. Active dining tables will remain open.
              </p>

              {runningOrders.length > 0 && (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300">
                  <span className="font-semibold block">Notice: {runningOrders.length} active ticket(s) remain open</span>
                  <span className="text-[11px]">These tables will carry over to the next shift until settled.</span>
                </div>
              )}

              <div className="p-3 rounded-lg bg-muted/20 border border-border space-y-1.5">
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Business date:</span>
                  <span className="font-mono font-semibold text-foreground">{todayKey}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Total net sales:</span>
                  <span className="font-mono tabular-nums font-semibold text-foreground">₹{financialMetrics.netSales.toFixed(2)}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Expected in drawer:</span>
                  <span className="font-mono tabular-nums font-semibold text-foreground">₹{expectedCashInDrawer.toFixed(2)}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Actual counted cash:</span>
                  <span className="font-mono tabular-nums font-semibold text-foreground">₹{countedCashNum.toFixed(2)}</span>
                </div>
                <div className="flex justify-between items-center pt-1.5 border-t border-border">
                  <span className="font-medium text-foreground">Cash variance:</span>
                  <span className={`font-mono tabular-nums font-semibold ${cashVariance === 0 ? 'text-emerald-600 dark:text-emerald-400' : cashVariance < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'
                    }`}>
                    {cashVariance === 0 ? '₹0.00 (Balanced)' : cashVariance < 0 ? `-₹${Math.abs(cashVariance).toFixed(2)} (Shortage)` : `+₹${cashVariance.toFixed(2)} (Overage)`}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setIsShiftCloseConfirmOpen(false)}
                className="h-8 px-3 rounded-lg border border-border hover:bg-muted text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmCloseShift}
                disabled={isClosingShift}
                className="h-8 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isClosingShift ? 'Closing Shift...' : 'Close Shift & Archive'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
