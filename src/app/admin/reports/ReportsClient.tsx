'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  FileSpreadsheet,
  Download,
  Printer,
  Calendar,
  Search,
  ChevronDown,
  ChevronRight,
  TrendingUp,
  Receipt,
  ShoppingBag,
  UtensilsCrossed,
  Clock,
  Banknote,
  QrCode,
  CreditCard,
  Percent,
  XCircle,
  CheckCircle,
  RefreshCw,
  BarChart3,
  Layers,
  ArrowUpRight,
  Filter,
  AlertTriangle,
  FileText,
  CheckCircle2,
  Coins,
  Lock,
  Scale,
  X,
} from 'lucide-react';
import {
  getAdminOrders,
  getHistoricalZReports,
  syncAndVerifyAllReportsAction,
  resetDailyShift,
} from '@/app/actions';
import { getBusinessDateKey, type DailyReportSummary } from '@/lib/reports';
import { PrinterService } from '@/lib/printer/PrinterService';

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
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'cash' | 'upi' | 'split'>('all');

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

  // Cash Drawer inputs for register audit
  const [openingFloat, setOpeningFloat] = useState<string>('0');
  const [cashExpenses, setCashExpenses] = useState<string>('0');
  const [expenseReason, setExpenseReason] = useState<string>('');
  const [countedCash, setCountedCash] = useState<string>('');
  const [reconciliationNotes, setReconciliationNotes] = useState<string>('');

  const restaurantName = settings?.restaurantName || 'FlowPOS';
  const todayKey = getBusinessDateKey();

  const showToast = (type: 'success' | 'error' | 'info', message: string) => {
    setToastNotification({ type, message });
    setTimeout(() => {
      setToastNotification((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  };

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

  // Fetch orders when dateRange preset changes
  const handleRangeChange = async (preset: DateRangePreset) => {
    setDateRange(preset);
    if (preset === 'custom') return; // Handled separately
    setIsLoading(true);
    try {
      const data = await getAdminOrders({ dateRange: preset === 'all' ? 'all' : preset });
      setOrders(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to load orders for range:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCustomDateSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!customStartDate || !customEndDate) return;
    setIsLoading(true);
    try {
      const all = await getAdminOrders({ dateRange: 'all', limit: 1000 });
      const startMs = new Date(`${customStartDate}T00:00:00`).getTime();
      const endMs = new Date(`${customEndDate}T23:59:59`).getTime();
      const filtered = (all || []).filter((o: any) => {
        const t = Number(o.createdAt || 0);
        return t >= startMs && t <= endMs;
      });
      setOrders(filtered);
    } catch (err) {
      console.error('Failed to filter custom date range:', err);
    } finally {
      setIsLoading(false);
    }
  };

  // Base list of orders matching channel & custom date filter
  const effectiveOrders = useMemo(() => {
    return orders.filter(o => {
      if (!o) return false;
      if (orderTypeFilter === 'takeaway' && !String(o.tableNumber || '').toLowerCase().includes('takeaway')) return false;
      if (orderTypeFilter === 'dinein' && String(o.tableNumber || '').toLowerCase().includes('takeaway')) return false;
      if (paymentFilter !== 'all') {
        const mode = String(o.paymentMode || '').toLowerCase();
        if (paymentFilter === 'cash' && mode !== 'cash') return false;
        if (paymentFilter === 'upi' && mode !== 'upi') return false;
        if (paymentFilter === 'split' && mode !== 'split') return false;
      }
      return true;
    });
  }, [orders, orderTypeFilter, paymentFilter]);

  // Completed & settled orders (excluding cancelled)
  const validCompletedOrders = useMemo(() => {
    return effectiveOrders.filter(o => {
      const s = String(o.status || '').toLowerCase();
      return s !== 'cancelled' && (s === 'completed' || o.isSettled || Boolean(o.invoiceNo));
    });
  }, [effectiveOrders]);

  // Cancelled orders
  const cancelledOrders = useMemo(() => {
    return effectiveOrders.filter(o => {
      const s = String(o.status || '').toLowerCase();
      return s === 'cancelled' || Boolean(o.cancelledAt);
    });
  }, [effectiveOrders]);

  // Running orders
  const runningOrders = useMemo(() => {
    return effectiveOrders.filter(o => {
      const s = String(o.status || '').toLowerCase();
      return s !== 'cancelled' && s !== 'completed' && !o.isSettled;
    });
  }, [effectiveOrders]);

  // Financial aggregates
  const financialMetrics = useMemo(() => {
    let grossSales = 0;
    let netSales = 0;
    let totalDiscount = 0;
    let totalTax = 0;
    let totalPacking = 0;
    let dineInCount = 0;
    let takeawayCount = 0;

    validCompletedOrders.forEach(o => {
      const total = Number(o.totalAmount || 0);
      const sub = Number(o.subtotal || o.totalAmount || 0);
      const disc = Number(o.discountAmount || 0);
      const tax = Number(o.taxAmount || 0);
      const pack = Number(o.packingCharge || 0);

      grossSales += sub;
      netSales += total;
      totalDiscount += disc;
      totalTax += tax;
      totalPacking += pack;

      if (String(o.tableNumber || '').toLowerCase().includes('takeaway')) {
        takeawayCount++;
      } else {
        dineInCount++;
      }
    });

    const aov = validCompletedOrders.length > 0 ? netSales / validCompletedOrders.length : 0;
    const cgst = totalTax / 2;
    const sgst = totalTax / 2;

    const totalCancelledValue = cancelledOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);

    return {
      grossSales,
      netSales,
      totalDiscount,
      totalTax,
      cgst,
      sgst,
      totalPacking,
      dineInCount,
      takeawayCount,
      completedCount: validCompletedOrders.length,
      cancelledCount: cancelledOrders.length,
      runningCount: runningOrders.length,
      totalCancelledValue,
      aov,
    };
  }, [validCompletedOrders, cancelledOrders, runningOrders]);

  // Product sales analysis
  const productMetrics = useMemo(() => {
    const map = new Map<string, { id: any; name: string; categoryId: any; categoryName: string; quantity: number; revenue: number }>();
    const categoryMap = new Map<string | number, string>();
    categories.forEach(c => categoryMap.set(c.id, c.name));

    validCompletedOrders.forEach(o => {
      if (Array.isArray(o.items)) {
        o.items.forEach((it: any) => {
          if (!it) return;
          const key = String(it.id || it.name);
          const existing = map.get(key) || {
            id: it.id,
            name: it.name,
            categoryId: it.categoryId,
            categoryName: categoryMap.get(it.categoryId) || 'General',
            quantity: 0,
            revenue: 0,
          };
          existing.quantity += Number(it.quantity || 1);
          existing.revenue += Number(it.price || 0) * Number(it.quantity || 1);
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
    let splitTotal = 0;

    validCompletedOrders.forEach(o => {
      const mode = String(o.paymentMode || 'Cash').toLowerCase();
      const amt = Number(o.totalAmount || 0);

      if (mode === 'cash') {
        cashTotal += amt;
      } else if (mode === 'upi') {
        upiTotal += amt;
      } else if (mode === 'card') {
        cardTotal += amt;
      } else if (mode === 'split') {
        const sc = Number(o.splitPayment?.cashAmount || 0);
        const su = Number(o.splitPayment?.upiAmount || 0);
        splitCash += sc;
        splitUpi += su;
        splitTotal += (sc + su) || amt;
      } else {
        cashTotal += amt;
      }
    });

    const grand = cashTotal + upiTotal + cardTotal + splitTotal || 1;

    return {
      cashTotal,
      upiTotal,
      cardTotal,
      splitTotal,
      splitCash,
      splitUpi,
      cashPercent: (cashTotal / grand) * 100,
      upiPercent: (upiTotal / grand) * 100,
      splitPercent: (splitTotal / grand) * 100,
    };
  }, [validCompletedOrders]);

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

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  // Cash Drawer calculations & Reconciliation
  const openingFloatNum = Math.max(0, Number(openingFloat) || 0);
  const cashExpensesNum = Math.max(0, Number(cashExpenses) || 0);
  const currentCashSales = paymentMetrics.cashTotal + paymentMetrics.splitCash;
  const expectedCashInDrawer = Math.max(0, Math.round((openingFloatNum + currentCashSales - cashExpensesNum) * 100) / 100);
  const countedCashNum = countedCash === '' ? expectedCashInDrawer : (Number(countedCash) || 0);
  const cashVariance = Math.round((countedCashNum - expectedCashInDrawer) * 100) / 100;

  const totalRunningValue = useMemo(() => {
    return runningOrders.reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0);
  }, [runningOrders]);

  const fetchZReports = async (range: typeof zPeriod = zPeriod, force = false) => {
    setIsZReportsLoading(true);
    try {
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
      const summaryPayload = {
        date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
        dateKey: todayKey,
        totalOrders: validCompletedOrders.length,
        dineInOrders: financialMetrics.dineInCount,
        takeawayOrders: financialMetrics.takeawayCount,
        totalRevenue: financialMetrics.netSales,
        cashRevenue: paymentMetrics.cashTotal + paymentMetrics.splitCash,
        upiRevenue: paymentMetrics.upiTotal + paymentMetrics.splitUpi,
        cardRevenue: paymentMetrics.cardTotal,
        totalDiscount: financialMetrics.totalDiscount,
        totalTax: financialMetrics.totalTax,
        topSellingItems: productMetrics.topProducts.slice(0, 10).map(p => ({
          name: p.name,
          quantity: p.quantity,
          amount: p.revenue,
        })),
        cashDrawer: {
          openingFloat: openingFloatNum,
          cashSales: currentCashSales,
          cashExpenses: cashExpensesNum,
          expectedCash: expectedCashInDrawer,
          actualCash: countedCashNum,
          variance: cashVariance,
          notes: expenseReason ? `${expenseReason}${reconciliationNotes ? ' - ' + reconciliationNotes : ''}` : reconciliationNotes,
        },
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
      const summaryPayload = {
        date: rep.formattedDate || rep.dateKey,
        dateKey: rep.dateKey,
        totalOrders: rep.totalOrders,
        dineInOrders: rep.dineInOrders,
        takeawayOrders: rep.takeawayOrders,
        totalRevenue: rep.totalRevenue,
        cashRevenue: rep.cashRevenue,
        upiRevenue: rep.upiRevenue,
        cardRevenue: rep.cardRevenue,
        totalDiscount: rep.totalDiscount,
        totalTax: rep.totalTax,
        topSellingItems: (rep.itemsSold || []).slice(0, 10).map(it => ({
          name: it.name,
          quantity: it.quantity,
          amount: it.totalAmount,
        })),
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
        notes: expenseReason ? `${expenseReason}${reconciliationNotes ? ' - ' + reconciliationNotes : ''}` : reconciliationNotes,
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
    <div className="space-y-4 max-w-7xl mx-auto p-4 sm:p-6 print:p-0 print:max-w-none">
      {/* Top Header & Report Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-4 print:hidden">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-primary/10 text-primary font-bold">
              <FileSpreadsheet className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
                Business &amp; Sales Reports
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                Audit transactions, revenue, peak business hours, and dish popularity
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={exportDetailedOrdersToCSV}
            className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
            title="Download formatted CSV dataset"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
            title="Print clean summary"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {/* Date Range Selector & Global Filter Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-3 rounded-xl bg-card border border-border shadow-2xs print:hidden">
        {/* Preset Range Buttons */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
          <span className="text-xs font-bold text-muted-foreground mr-1 flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5" /> Range:
          </span>
          {(['today', 'yesterday', '7days', '30days', 'all'] as const).map(preset => (
            <button
              key={preset}
              type="button"
              onClick={() => handleRangeChange(preset)}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer capitalize ${
                dateRange === preset
                  ? 'bg-primary text-primary-foreground shadow-2xs'
                  : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {preset === '7days' ? 'Last 7 Days' : preset === '30days' ? 'Last 30 Days' : preset}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setDateRange('custom')}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              dateRange === 'custom'
                ? 'bg-primary text-primary-foreground shadow-2xs'
                : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            Custom
          </button>
        </div>

        {/* Custom Range Date Pickers */}
        {dateRange === 'custom' && (
          <form onSubmit={handleCustomDateSubmit} className="flex items-center gap-2 flex-wrap">
            <input
              type="date"
              value={customStartDate}
              onChange={e => setCustomStartDate(e.target.value)}
              className="px-2.5 py-1 rounded-lg bg-background border border-border text-xs font-medium"
            />
            <span className="text-xs text-muted-foreground">to</span>
            <input
              type="date"
              value={customEndDate}
              onChange={e => setCustomEndDate(e.target.value)}
              className="px-2.5 py-1 rounded-lg bg-background border border-border text-xs font-medium"
            />
            <button
              type="submit"
              className="px-3 py-1 rounded-lg bg-primary text-primary-foreground text-xs font-bold cursor-pointer"
            >
              Filter
            </button>
          </form>
        )}

        {/* Channel & Payment Filters */}
        <div className="flex items-center gap-2">
          <select
            value={orderTypeFilter}
            onChange={e => setOrderTypeFilter(e.target.value as any)}
            className="px-2.5 py-1 rounded-lg bg-background border border-border text-xs font-semibold text-foreground cursor-pointer"
          >
            <option value="all">All Types</option>
            <option value="dinein">Dine-In</option>
            <option value="takeaway">Parcel/Takeaway</option>
          </select>

          <select
            value={paymentFilter}
            onChange={e => setPaymentFilter(e.target.value as any)}
            className="px-2.5 py-1 rounded-lg bg-background border border-border text-xs font-semibold text-foreground cursor-pointer"
          >
            <option value="all">All Payments</option>
            <option value="cash">Cash Only</option>
            <option value="upi">UPI Only</option>
            <option value="split">Split Only</option>
          </select>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex items-center gap-1.5 border-b border-border overflow-x-auto pb-1 print:hidden">
        <button
          type="button"
          onClick={() => handleTabChange('summary')}
          className={`px-3 py-2 rounded-t-lg text-xs font-bold flex items-center gap-1.5 transition-all border-b-2 cursor-pointer shrink-0 ${
            activeTab === 'summary'
              ? 'border-primary text-primary bg-primary/5'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          <span>Executive Summary</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('zreport')}
          className={`px-3 py-2 rounded-t-lg text-xs font-bold flex items-center gap-1.5 transition-all border-b-2 cursor-pointer shrink-0 ${
            activeTab === 'zreport'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400 bg-amber-500/10'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <FileText className="w-4 h-4 text-amber-500" />
          <span>Z-Report &amp; Shift Close</span>
          {runningOrders.length > 0 && (
            <span className="px-1.5 py-0.2 bg-amber-500 text-slate-950 font-bold rounded-full text-[9px] animate-pulse">
              {runningOrders.length} Open
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('detailed')}
          className={`px-3 py-2 rounded-t-lg text-xs font-bold flex items-center gap-1.5 transition-all border-b-2 cursor-pointer shrink-0 ${
            activeTab === 'detailed'
              ? 'border-primary text-primary bg-primary/5'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Receipt className="w-4 h-4" />
          <span>Detailed Orders ({filteredDetailedOrders.length})</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('products')}
          className={`px-3 py-2 rounded-t-lg text-xs font-bold flex items-center gap-1.5 transition-all border-b-2 cursor-pointer shrink-0 ${
            activeTab === 'products'
              ? 'border-primary text-primary bg-primary/5'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <UtensilsCrossed className="w-4 h-4" />
          <span>Dishes &amp; Categories</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('hourly')}
          className={`px-3 py-2 rounded-t-lg text-xs font-bold flex items-center gap-1.5 transition-all border-b-2 cursor-pointer shrink-0 ${
            activeTab === 'hourly'
              ? 'border-primary text-primary bg-primary/5'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Clock className="w-4 h-4" />
          <span>Peak Hours &amp; Trends</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('payments')}
          className={`px-3 py-2 rounded-t-lg text-xs font-bold flex items-center gap-1.5 transition-all border-b-2 cursor-pointer shrink-0 ${
            activeTab === 'payments'
              ? 'border-primary text-primary bg-primary/5'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Banknote className="w-4 h-4" />
          <span>Payment Breakdown</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('cancellations')}
          className={`px-3 py-2 rounded-t-lg text-xs font-bold flex items-center gap-1.5 transition-all border-b-2 cursor-pointer shrink-0 ${
            activeTab === 'cancellations'
              ? 'border-primary text-primary bg-primary/5'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <XCircle className="w-4 h-4 text-rose-500" />
          <span>Cancellations ({financialMetrics.cancelledCount})</span>
        </button>
      </div>

      {/* TAB 1: EXECUTIVE SUMMARY */}
      {activeTab === 'summary' && (
        <div className="space-y-4">
          {/* Key KPI Cards Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-[11px] font-bold text-muted-foreground uppercase block">Net Revenue</span>
              <div className="text-2xl font-bold font-mono text-primary mt-1">
                ₹{financialMetrics.netSales.toFixed(2)}
              </div>
              <span className="text-[10px] text-muted-foreground mt-0.5 block">
                {financialMetrics.completedCount} settled orders
              </span>
            </div>

            <div className="p-4 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-[11px] font-bold text-muted-foreground uppercase block">Gross Bill Subtotal</span>
              <div className="text-2xl font-bold font-mono text-foreground mt-1">
                ₹{financialMetrics.grossSales.toFixed(2)}
              </div>
              <span className="text-[10px] text-muted-foreground mt-0.5 block">
                Before discounts &amp; rounding
              </span>
            </div>

            <div className="p-4 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-[11px] font-bold text-muted-foreground uppercase block">Avg Order Value (AOV)</span>
              <div className="text-2xl font-bold font-mono text-foreground mt-1">
                ₹{financialMetrics.aov.toFixed(2)}
              </div>
              <span className="text-[10px] text-muted-foreground mt-0.5 block">
                Per completed customer ticket
              </span>
            </div>

            <div className="p-4 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-[11px] font-bold text-muted-foreground uppercase block">GST Collected (5%)</span>
              <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                ₹{financialMetrics.totalTax.toFixed(2)}
              </div>
              <span className="text-[10px] text-muted-foreground mt-0.5 block">
                CGST 2.5% ₹{financialMetrics.cgst.toFixed(2)} + SGST 2.5% ₹{financialMetrics.sgst.toFixed(2)}
              </span>
            </div>
          </div>

          {/* Secondary Financial Indicators */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-muted/30 border border-border">
              <span className="text-[10px] font-bold text-muted-foreground uppercase block">Total Discounts</span>
              <span className="text-base font-bold font-mono text-rose-600 dark:text-rose-400 mt-0.5 block">
                -₹{financialMetrics.totalDiscount.toFixed(2)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-muted/30 border border-border">
              <span className="text-[10px] font-bold text-muted-foreground uppercase block">Parcel Packing Fee</span>
              <span className="text-base font-bold font-mono text-foreground mt-0.5 block">
                ₹{financialMetrics.totalPacking.toFixed(2)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-muted/30 border border-border">
              <span className="text-[10px] font-bold text-muted-foreground uppercase block">Dine-In vs Takeaway</span>
              <span className="text-base font-bold font-mono text-foreground mt-0.5 block">
                {financialMetrics.dineInCount} Dine • {financialMetrics.takeawayCount} Parcel
              </span>
            </div>
            <div className="p-3 rounded-xl bg-muted/30 border border-border">
              <span className="text-[10px] font-bold text-muted-foreground uppercase block">Cancellations</span>
              <span className="text-base font-bold font-mono text-rose-600 dark:text-rose-400 mt-0.5 block">
                {financialMetrics.cancelledCount} voided (₹{financialMetrics.totalCancelledValue.toFixed(2)})
              </span>
            </div>
          </div>

          {/* Top 5 Best Selling Dishes Preview */}
          <div className="p-4 rounded-xl bg-card border border-border shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                <UtensilsCrossed className="w-4 h-4 text-primary" />
                <span>Top Selling Dishes</span>
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('products')}
                className="text-xs font-bold text-primary hover:underline cursor-pointer"
              >
                View All Dishes →
              </button>
            </div>
            <div className="divide-y divide-border">
              {productMetrics.topProducts.slice(0, 5).map((p, idx) => (
                <div key={idx} className="py-2 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-primary/10 text-primary font-bold text-[10px] flex items-center justify-center">
                      #{idx + 1}
                    </span>
                    <div>
                      <span className="font-semibold text-foreground">{p.name}</span>
                      <span className="text-[10px] text-muted-foreground ml-2">({p.categoryName})</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="font-bold font-mono text-foreground">{p.quantity} sold</span>
                    <span className="text-[10px] font-mono text-muted-foreground ml-2 block sm:inline">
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
              className={`p-3 rounded-xl border flex items-center justify-between text-xs font-bold animate-in fade-in slide-in-from-top-2 ${
                toastNotification.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                  : toastNotification.type === 'error'
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-200'
                    : 'bg-primary/10 border-primary/30 text-primary'
              }`}
            >
              <div className="flex items-center gap-2">
                {toastNotification.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
                {toastNotification.type === 'error' && <XCircle className="w-4 h-4 text-rose-600" />}
                {toastNotification.type === 'info' && <RefreshCw className="w-4 h-4 text-primary animate-spin" />}
                <span>{toastNotification.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setToastNotification(null)}
                className="p-1 hover:bg-black/5 rounded cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* AUDIT CHECK 1: ACTIVE / UNSETTLED TABLES WARNING BANNER (REVENUE LEAKAGE PREVENTION) */}
          {runningOrders.length > 0 ? (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
              <div className="flex items-start sm:items-center gap-2.5">
                <div className="p-1.5 rounded-lg bg-amber-500 text-slate-950 shrink-0 mt-0.5 sm:mt-0">
                  <AlertTriangle className="w-4 h-4 font-bold" />
                </div>
                <div>
                  <span className="font-bold text-xs block">
                    Attention: {runningOrders.length} Dining Table(s) / Takeaway Order(s) Currently Unsettled (₹{totalRunningValue.toFixed(2)} Pending)
                  </span>
                  <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">
                    Tables are currently dining or awaiting settlement. Please settle or void them before Shift Close to prevent lost revenue.
                  </p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {runningOrders.map(o => (
                      <span key={o.id} className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 font-mono text-[10px] font-bold">
                        {o.tableNumber ? `Table ${o.tableNumber}` : `#${o.id}`} • ₹{Number(o.totalAmount || 0).toFixed(2)}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              <Link
                href="/admin/pos"
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs shrink-0 text-center transition-colors shadow-2xs"
              >
                Go to POS to Settle
              </Link>
            </div>
          ) : (
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="font-bold">All dining tables and takeaway orders are settled. Shift is ready for closure.</span>
              </div>
              <span className="font-mono text-[10px] opacity-80 hidden sm:inline">Audit check: 0 open tickets</span>
            </div>
          )}

          {/* ACTION BAR: LIVE SHIFT Z-REPORT & CONTROLS */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-card border border-border shadow-2xs">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-primary/10 text-primary">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-sm text-foreground">Live Shift Z-Report</h3>
                  <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold font-mono">
                    ● Active Shift ({todayKey})
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Shift automatically archives at 02:00 AM IST or manually below with cash drawer balancing.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSyncAllZReports}
                disabled={isSyncingAll}
                className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors shadow-2xs"
                title="Verify and synchronize audit logs across database and Redis"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAll ? 'animate-spin' : ''}`} />
                <span>{isSyncingAll ? 'Reconciling...' : 'Reconcile Data'}</span>
              </button>
              <button
                type="button"
                onClick={handlePrintLiveZReport}
                disabled={isPrintingZDate === 'live'}
                className="px-3 py-1.5 rounded-lg border border-primary/30 bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors shadow-2xs"
                title="Print live Z-Report to thermal receipt printer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{isPrintingZDate === 'live' ? 'Printing...' : 'Thermal Print Z-Report'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsShiftCloseConfirmOpen(true)}
                disabled={isClosingShift}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs transition-all disabled:opacity-50"
                title="Archive today's settled orders and start fresh shift"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{isClosingShift ? 'Closing...' : 'Close Shift & Archive'}</span>
              </button>
            </div>
          </div>

          {/* ⭐ BUSINESS OWNER PROBLEM SOLVER: CASH DRAWER BALANCING & DISCREPANCY CALCULATOR */}
          <div className="p-4 rounded-xl bg-card border border-border shadow-2xs space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/60 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600">
                  <Coins className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-xs text-foreground flex items-center gap-1.5">
                    <span>Cash Drawer Balancing &amp; Register Audit</span>
                    <span className="text-[10px] text-muted-foreground font-normal">(Shift Closing Reconciliation)</span>
                  </h4>
                  <p className="text-[11px] text-muted-foreground">
                    Compare physical currency notes against expected cash in till to detect overages, shortages, or cashier errors.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] text-muted-foreground">Audit Status:</span>
                <span className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold ${
                  cashVariance === 0
                    ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : cashVariance < 0
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300'
                      : 'bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300'
                }`}>
                  {cashVariance === 0 ? '✓ Balanced' : cashVariance < 0 ? `-₹${Math.abs(cashVariance).toFixed(2)} Short` : `+₹${cashVariance.toFixed(2)} Over`}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-2.5 rounded-lg bg-muted/30 border border-border space-y-1">
                <label className="text-[10px] font-bold text-muted-foreground uppercase block">
                  1. Opening Float (₹)
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-muted-foreground">₹</span>
                  <input
                    type="number"
                    min="0"
                    value={openingFloat}
                    onChange={e => setOpeningFloat(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-background border border-border rounded px-2 py-1 text-xs font-bold font-mono text-foreground focus:ring-1 focus:ring-primary"
                  />
                </div>
                <span className="text-[9px] text-muted-foreground block">Cash placed in till at start of shift</span>
              </div>

              <div className="p-2.5 rounded-lg bg-muted/30 border border-border space-y-1">
                <span className="text-[10px] font-bold text-muted-foreground uppercase block">
                  2. (+) Cash Register Sales (₹)
                </span>
                <div className="text-sm font-bold font-mono text-emerald-600 dark:text-emerald-400 py-1">
                  ₹{currentCashSales.toFixed(2)}
                </div>
                <span className="text-[9px] text-muted-foreground block">From settled cash bills</span>
              </div>

              <div className="p-2.5 rounded-lg bg-muted/30 border border-border space-y-1">
                <label className="text-[10px] font-bold text-muted-foreground uppercase block">
                  3. (-) Cash Paid Out / Expenses (₹)
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-muted-foreground">₹</span>
                  <input
                    type="number"
                    min="0"
                    value={cashExpenses}
                    onChange={e => setCashExpenses(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-background border border-border rounded px-2 py-1 text-xs font-bold font-mono text-rose-600 focus:ring-1 focus:ring-rose-500"
                  />
                </div>
                <span className="text-[9px] text-muted-foreground block">Petty cash paid from drawer (milk, gas, etc.)</span>
              </div>

              <div className="p-2.5 rounded-lg bg-primary/5 border border-primary/20 space-y-1">
                <span className="text-[10px] font-bold text-primary uppercase block">
                  4. Expected Cash in Till
                </span>
                <div className="text-base font-bold font-mono text-primary py-0.5">
                  ₹{expectedCashInDrawer.toFixed(2)}
                </div>
                <span className="text-[9px] text-muted-foreground block">Float + Cash Sales - Expenses</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="p-3 rounded-lg border border-border bg-background space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Banknote className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Actual Physical Cash Counted (₹):</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setCountedCash(expectedCashInDrawer.toString())}
                    className="text-[10px] text-primary hover:underline font-semibold cursor-pointer"
                  >
                    Match Expected (₹{expectedCashInDrawer.toFixed(2)})
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold font-mono text-muted-foreground">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={countedCash}
                    onChange={e => setCountedCash(e.target.value)}
                    placeholder={expectedCashInDrawer.toFixed(2)}
                    className="w-full text-base font-bold font-mono bg-muted/20 border border-border rounded-lg px-3 py-1.5 text-foreground focus:ring-2 focus:ring-primary"
                  />
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Physically count all paper currency notes &amp; coins in the till at shift close.
                </p>
              </div>

              <div className="p-3 rounded-lg border border-border bg-background space-y-1.5">
                <label className="text-xs font-bold text-foreground block">
                  Expense Reason / Reconciliation Notes:
                </label>
                <input
                  type="text"
                  value={expenseReason}
                  onChange={e => setExpenseReason(e.target.value)}
                  placeholder="e.g. Bought milk ₹150, Gas cylinder ₹400, Change shortage..."
                  className="w-full text-xs bg-muted/20 border border-border rounded-lg px-3 py-1.5 text-foreground placeholder:text-muted-foreground focus:ring-1 focus:ring-primary"
                />
                <p className="text-[10px] text-muted-foreground">
                  These audit notes will be permanently archived on the Z-Report and printed on thermal slip.
                </p>
              </div>
            </div>

            {/* REAL-TIME DISCREPANCY BANNER */}
            <div className={`p-3 rounded-xl border flex items-center justify-between text-xs font-bold ${
              cashVariance === 0
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                : cashVariance < 0
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-200'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
            }`}>
              <div className="flex items-center gap-2">
                {cashVariance === 0 ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : cashVariance < 0 ? (
                  <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span>
                  {cashVariance === 0
                    ? 'EXACT MATCH: Counted cash matches expected drawer balance perfectly (₹0.00 discrepancy).'
                    : cashVariance < 0
                      ? `CASH SHORTAGE DETECTED: Physical drawer has ₹${Math.abs(cashVariance).toFixed(2)} less cash than expected!`
                      : `CASH OVERAGE DETECTED: Physical drawer has ₹${cashVariance.toFixed(2)} more cash than expected.`}
                </span>
              </div>
              <span className="font-mono text-xs">
                Variance: {cashVariance === 0 ? '₹0.00' : (cashVariance > 0 ? `+₹${cashVariance.toFixed(2)}` : `-₹${Math.abs(cashVariance).toFixed(2)}`)}
              </span>
            </div>
          </div>

          {/* LIVE SHIFT KEY METRICS CARDS */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-[10px] font-bold text-muted-foreground uppercase block">Shift Net Sales</span>
              <div className="text-xl font-bold font-mono text-primary mt-1">
                ₹{financialMetrics.netSales.toFixed(2)}
              </div>
              <span className="text-[10px] text-muted-foreground mt-0.5 block">
                {validCompletedOrders.length} settled bill{validCompletedOrders.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-[10px] font-bold text-muted-foreground uppercase block">Cash Collections</span>
              <div className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                ₹{(paymentMetrics.cashTotal + paymentMetrics.splitCash).toFixed(2)}
              </div>
              <span className="text-[10px] text-muted-foreground mt-0.5 block">
                {paymentMetrics.cashPercent.toFixed(1)}% of total turnover
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-[10px] font-bold text-muted-foreground uppercase block">Digital &amp; UPI</span>
              <div className="text-xl font-bold font-mono text-blue-600 dark:text-blue-400 mt-1">
                ₹{(paymentMetrics.upiTotal + paymentMetrics.splitUpi).toFixed(2)}
              </div>
              <span className="text-[10px] text-muted-foreground mt-0.5 block">
                {paymentMetrics.upiPercent.toFixed(1)}% of total turnover
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-card border border-border shadow-2xs">
              <span className="text-[10px] font-bold text-muted-foreground uppercase block">GST Tax Collected (5%)</span>
              <div className="text-xl font-bold font-mono text-foreground mt-1">
                ₹{financialMetrics.totalTax.toFixed(2)}
              </div>
              <span className="text-[10px] text-muted-foreground mt-0.5 block font-mono">
                CGST ₹{financialMetrics.cgst.toFixed(2)} | SGST ₹{financialMetrics.sgst.toFixed(2)}
              </span>
            </div>
          </div>

          {/* HISTORICAL Z-REPORTS ARCHIVE */}
          <div className="p-4 rounded-xl bg-card border border-border shadow-2xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60 pb-3">
              <div>
                <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-primary" />
                  <span>Historical Z-Reports Audit Archive</span>
                </h4>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Permanent daily closing summaries stored across database and audit logs.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Period Range Filter Buttons */}
                <div className="flex items-center gap-1 bg-muted/40 p-0.5 rounded-lg border border-border text-[11px]">
                  {(['7days', '30days', '90days', 'all'] as const).map(p => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleZPeriodChange(p)}
                      className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                        zPeriod === p
                          ? 'bg-primary text-primary-foreground font-bold shadow-2xs'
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
                  className="px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
                  title="Export historical Z-Reports archive to CSV"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
              </div>
            </div>

            {/* Search Input for Historical Z-Reports */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={zSearchQuery}
                  onChange={e => setZSearchQuery(e.target.value)}
                  placeholder="Filter past reports by date (e.g. 2026-11-25) or revenue..."
                  className="w-full bg-background border border-border rounded-lg pl-8.5 pr-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:ring-1 focus:ring-primary"
                />
              </div>
              <button
                type="button"
                onClick={() => fetchZReports(zPeriod, true)}
                disabled={isZReportsLoading}
                className="px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                title="Reload Z-Reports archive"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isZReportsLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {/* Table of Historical Z-Reports */}
            <div className="border border-border rounded-xl overflow-hidden bg-card">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/60 text-[10px] uppercase font-bold text-muted-foreground border-b border-border">
                  <tr>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Shift Status</th>
                    <th className="py-2.5 px-3 text-right">Bills Settled</th>
                    <th className="py-2.5 px-3 text-right">Cash</th>
                    <th className="py-2.5 px-3 text-right">UPI / Online</th>
                    <th className="py-2.5 px-3 text-right">Total Net Sales</th>
                    <th className="py-2.5 px-3 text-center">Cash Reconciliation</th>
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
                              <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                rep.isAutoClosed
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
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-primary">
                              ₹{Number(rep.totalRevenue || 0).toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              {cd ? (
                                <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                                  cd.variance === 0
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
                                  className="p-1.5 rounded-lg border border-border hover:bg-muted text-foreground hover:text-primary transition-colors cursor-pointer"
                                  title="Print thermal Z-Report receipt"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setExpandedZDate(isExpanded ? null : rep.dateKey)}
                                  className="p-1.5 rounded-lg border border-border hover:bg-muted text-foreground transition-colors cursor-pointer"
                                  title="Expand items breakdown"
                                >
                                  {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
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
          <div className="flex items-center gap-2">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search Invoice # (YY/MM/DD/XXXX), Order ID, Token #, Customer..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-background border border-border text-xs font-medium text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary"
              />
            </div>
            <span className="text-xs text-muted-foreground font-mono">
              Showing {filteredDetailedOrders.length} orders
            </span>
          </div>

          {/* Detailed Orders Table */}
          <div className="border border-border rounded-xl bg-card overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/60 text-[10px] uppercase font-bold text-muted-foreground border-b border-border">
                  <tr>
                    <th className="py-2 px-3">Date/Time</th>
                    <th className="py-2 px-3">Invoice #</th>
                    <th className="py-2 px-3">Order ID</th>
                    <th className="py-2 px-2">Type</th>
                    <th className="py-2 px-2">Table/Token</th>
                    <th className="py-2 px-3">Customer</th>
                    <th className="py-2 px-2 text-right">Items</th>
                    <th className="py-2 px-3 text-right">Subtotal</th>
                    <th className="py-2 px-3 text-right">Tax (5%)</th>
                    <th className="py-2 px-3 text-right">Total</th>
                    <th className="py-2 px-2">Payment</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 px-2 text-center">Action</th>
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
                    filteredDetailedOrders.map((o: any) => {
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
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                                  o.status === 'Completed'
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : o.status === 'Cancelled'
                                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {o.status}
                              </span>
                            </td>
                            <td className="py-2 px-2 text-center text-muted-foreground">
                              {isExpanded ? <ChevronDown className="w-4 h-4 mx-auto" /> : <ChevronRight className="w-4 h-4 mx-auto" />}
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
        </div>
      )}

      {/* TAB 3: PRODUCTS & CATEGORIES */}
      {activeTab === 'products' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Top Selling Products Table */}
          <div className="md:col-span-2 p-4 rounded-xl bg-card border border-border shadow-2xs space-y-3">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
              <UtensilsCrossed className="w-4 h-4 text-primary" />
              <span>Dish Sales Performance ({productMetrics.topProducts.length} items)</span>
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/60 text-[10px] uppercase font-bold text-muted-foreground border-b border-border">
                  <tr>
                    <th className="py-2 px-2">#</th>
                    <th className="py-2 px-3">Dish Name</th>
                    <th className="py-2 px-3">Category</th>
                    <th className="py-2 px-3 text-right">Qty Sold</th>
                    <th className="py-2 px-3 text-right">Revenue</th>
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
            <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-primary" />
              <span>Category Revenue Share</span>
            </h3>
            <div className="space-y-3">
              {productMetrics.categorySales.map((c, idx) => {
                const totalRev = financialMetrics.netSales || 1;
                const percent = (c.revenue / totalRev) * 100;
                return (
                  <div key={idx} className="space-y-1">
                    <div className="flex justify-between text-xs font-semibold">
                      <span>{c.categoryName}</span>
                      <span className="font-mono">₹{c.revenue.toFixed(2)} ({percent.toFixed(1)}%)</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-primary rounded-full transition-all"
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
            <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-primary" />
              <span>Hourly Order Volume &amp; Peak Hour Distribution</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Analyzes incoming order volume throughout the day to detect peak kitchen rush periods
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {hourlyMetrics.hours.map(h => {
              const pct = (h.orderCount / hourlyMetrics.maxOrders) * 100;
              const isPeak = h.orderCount >= Math.max(3, hourlyMetrics.maxOrders * 0.7);
              return (
                <div
                  key={h.hour}
                  className={`p-3 rounded-xl border flex flex-col justify-between transition-all ${
                    isPeak
                      ? 'border-[#c59b27]/60 bg-[#c59b27]/10'
                      : h.orderCount > 0
                      ? 'border-border bg-card'
                      : 'border-border/40 bg-muted/20 opacity-60'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold font-mono text-foreground">{h.label}</span>
                    {isPeak && (
                      <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-[#c59b27] text-slate-950">
                        Peak Rush 🔥
                      </span>
                    )}
                  </div>

                  <div className="mt-2 space-y-1">
                    <div className="flex justify-between text-[11px] font-mono">
                      <span className="text-muted-foreground">{h.orderCount} orders</span>
                      <span className="font-bold text-foreground">₹{h.revenue.toFixed(2)}</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-muted overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          isPeak ? 'bg-[#c59b27]' : 'bg-primary'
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
            <div className="flex items-center justify-between text-xs font-bold text-muted-foreground uppercase">
              <span className="flex items-center gap-1.5"><Banknote className="w-4 h-4 text-emerald-600" /> Cash Tendered</span>
              <span>{paymentMetrics.cashPercent.toFixed(1)}%</span>
            </div>
            <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
              ₹{paymentMetrics.cashTotal.toFixed(2)}
            </div>
            <span className="text-[11px] text-muted-foreground block">Direct cash payments received</span>
          </div>

          <div className="p-4 rounded-xl bg-card border border-border shadow-2xs space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-muted-foreground uppercase">
              <span className="flex items-center gap-1.5"><QrCode className="w-4 h-4 text-blue-600" /> UPI QR Payments</span>
              <span>{paymentMetrics.upiPercent.toFixed(1)}%</span>
            </div>
            <div className="text-2xl font-bold font-mono text-blue-600 dark:text-blue-400">
              ₹{paymentMetrics.upiTotal.toFixed(2)}
            </div>
            <span className="text-[11px] text-muted-foreground block">Digital UPI QR collections</span>
          </div>

          <div className="p-4 rounded-xl bg-card border border-border shadow-2xs space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-muted-foreground uppercase">
              <span className="flex items-center gap-1.5"><CreditCard className="w-4 h-4 text-purple-600" /> Split Tender</span>
              <span>{paymentMetrics.splitPercent.toFixed(1)}%</span>
            </div>
            <div className="text-2xl font-bold font-mono text-purple-600 dark:text-purple-400">
              ₹{paymentMetrics.splitTotal.toFixed(2)}
            </div>
            <span className="text-[11px] text-muted-foreground block">
              Cash: ₹{paymentMetrics.splitCash.toFixed(2)} • UPI: ₹{paymentMetrics.splitUpi.toFixed(2)}
            </span>
          </div>
        </div>
      )}

      {/* TAB 6: CANCELLATIONS REPORT */}
      {activeTab === 'cancellations' && (
        <div className="space-y-3">
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <XCircle className="w-4 h-4 text-rose-600" />
              <span className="font-bold text-xs text-rose-800 dark:text-rose-200">
                Cancelled / Voided Orders Log ({cancelledOrders.length})
              </span>
            </div>
            <span className="font-mono font-bold text-xs text-rose-700 dark:text-rose-300">
              Total Voided Value: ₹{financialMetrics.totalCancelledValue.toFixed(2)}
            </span>
          </div>

          <div className="border border-border rounded-xl bg-card overflow-hidden shadow-2xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/60 text-[10px] uppercase font-bold text-muted-foreground border-b border-border">
                <tr>
                  <th className="py-2 px-3">Date/Time</th>
                  <th className="py-2 px-3">Order ID</th>
                  <th className="py-2 px-3">Table/Token</th>
                  <th className="py-2 px-3">Server / Staff</th>
                  <th className="py-2 px-4">Cancellation Reason</th>
                  <th className="py-2 px-3 text-right">Voided Amount</th>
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
                      <td className="py-2 px-3 font-mono text-[11px] text-muted-foreground">
                        {new Date(o.cancelledAt || o.createdAt || Date.now()).toLocaleString()}
                      </td>
                      <td className="py-2 px-3 font-mono font-bold text-foreground">{o.id}</td>
                      <td className="py-2 px-3 font-mono">{o.tokenNumber ? `#${o.tokenNumber}` : o.tableNumber || '—'}</td>
                      <td className="py-2 px-3">{o.waiterName || 'Staff'}</td>
                      <td className="py-2 px-4 text-rose-600 dark:text-rose-400 font-medium">
                        {o.cancelReason || 'Cancelled by staff'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-foreground">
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
          <div className="bg-card border border-border rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <h3 className="font-bold text-sm text-foreground flex items-center gap-2">
                <Lock className="w-4 h-4 text-red-600" />
                <span>Confirm Shift Close &amp; Z-Report Archive</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsShiftCloseConfirmOpen(false)}
                className="p-1 rounded-md hover:bg-muted text-muted-foreground cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <p className="text-muted-foreground">
                Closing shift will finalize today&apos;s Z-Report, archive settled orders to permanent audit history, and reset operational takeaway token counters for tomorrow. Active dining tables will remain open.
              </p>

              {runningOrders.length > 0 && (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300">
                  <span className="font-bold block">⚠️ Warning: {runningOrders.length} active order(s) remain open.</span>
                  <span className="text-[11px]">These tables will carry over to the next shift until settled.</span>
                </div>
              )}

              <div className="p-3 rounded-xl bg-muted/30 border border-border space-y-1.5">
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Date Key:</span>
                  <span className="font-mono font-bold text-foreground">{todayKey}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Total Net Sales:</span>
                  <span className="font-mono font-bold text-primary">₹{financialMetrics.netSales.toFixed(2)}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Expected Cash in Till:</span>
                  <span className="font-mono font-bold text-foreground">₹{expectedCashInDrawer.toFixed(2)}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Actual Counted Cash:</span>
                  <span className="font-mono font-bold text-foreground">₹{countedCashNum.toFixed(2)}</span>
                </div>
                <div className="flex justify-between items-center pt-1 border-t border-border/60">
                  <span className="font-bold text-foreground">Cash Discrepancy:</span>
                  <span className={`font-mono font-bold ${
                    cashVariance === 0 ? 'text-emerald-600' : cashVariance < 0 ? 'text-rose-600' : 'text-amber-600'
                  }`}>
                    {cashVariance === 0 ? '₹0.00 (Balanced)' : cashVariance < 0 ? `-₹${Math.abs(cashVariance).toFixed(2)} (Short)` : `+₹${cashVariance.toFixed(2)} (Over)`}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setIsShiftCloseConfirmOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-border hover:bg-muted text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmCloseShift}
                disabled={isClosingShift}
                className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-2xs transition-all disabled:opacity-50 cursor-pointer"
              >
                {isClosingShift ? 'Closing Shift...' : 'Yes, Close Shift & Archive'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
