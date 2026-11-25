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
} from 'lucide-react';
import { getAdminOrders } from '@/app/actions';
import { getBusinessDateKey } from '@/lib/reports';

interface ReportsClientProps {
  initialOrders: any[];
  settings: any;
  categories: any[];
  menuItems: any[];
  initialDailySummary?: any;
}

type ReportTab = 'summary' | 'detailed' | 'products' | 'hourly' | 'payments' | 'cancellations';
type DateRangePreset = 'today' | 'yesterday' | '7days' | '30days' | 'all' | 'custom';

export default function ReportsClient({
  initialOrders,
  settings,
  categories,
  menuItems,
}: ReportsClientProps) {
  const [orders, setOrders] = useState<any[]>(initialOrders || []);
  const [activeTab, setActiveTab] = useState<ReportTab>('summary');
  const [dateRange, setDateRange] = useState<DateRangePreset>('today');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedOrderIds, setExpandedOrderIds] = useState<Set<string>>(new Set());
  const [orderTypeFilter, setOrderTypeFilter] = useState<'all' | 'dinein' | 'takeaway'>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'cash' | 'upi' | 'split'>('all');

  const restaurantName = settings?.restaurantName || 'FlowPOS';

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
          onClick={() => setActiveTab('summary')}
          className={`px-3 py-2 rounded-t-lg text-xs font-bold flex items-center gap-1.5 transition-all border-b-2 cursor-pointer ${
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
          onClick={() => setActiveTab('detailed')}
          className={`px-3 py-2 rounded-t-lg text-xs font-bold flex items-center gap-1.5 transition-all border-b-2 cursor-pointer ${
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
          onClick={() => setActiveTab('products')}
          className={`px-3 py-2 rounded-t-lg text-xs font-bold flex items-center gap-1.5 transition-all border-b-2 cursor-pointer ${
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
          onClick={() => setActiveTab('hourly')}
          className={`px-3 py-2 rounded-t-lg text-xs font-bold flex items-center gap-1.5 transition-all border-b-2 cursor-pointer ${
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
          onClick={() => setActiveTab('payments')}
          className={`px-3 py-2 rounded-t-lg text-xs font-bold flex items-center gap-1.5 transition-all border-b-2 cursor-pointer ${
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
          onClick={() => setActiveTab('cancellations')}
          className={`px-3 py-2 rounded-t-lg text-xs font-bold flex items-center gap-1.5 transition-all border-b-2 cursor-pointer ${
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
    </div>
  );
}
