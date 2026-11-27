'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  Users,
  UtensilsCrossed,
  Utensils,
  Plus,
  Trash2,
  Zap,
  RotateCcw,
  Banknote,
  ArrowRightLeft,
  Edit3,
  Clock,
  LayoutGrid,
  CheckCircle2,
  Receipt,
  Search,
  ChevronDown,
  Printer,
  MoreHorizontal,
  Calendar,
  CheckCheck,
  User,
  UserPlus,
} from 'lucide-react';
import {
  clearClientOrder,
  mergeTableOrders,
  transferTableOrder,
  updateOrderCustomerInfo,
  settleMultipleOrders,
  updateOrderStatus,
} from '@/app/actions';
import { PaymentMethod } from '@/lib/printer/types';
import { PrinterService } from '@/lib/printer/PrinterService';
import MultiClientActionModal, { ActionModalType } from '@/components/admin/MultiClientActionModal';
import CancelOrderModal from '@/components/admin/CancelOrderModal';

export const normalizeTableNumber = (val: string | number | null | undefined): string => {
  if (val === null || val === undefined) return '';
  return String(val)
    .trim()
    .toLowerCase()
    .replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '')
    .replace(/^0+(\d+)/, '$1')
    .trim();
};

interface TableSeatingModalProps {
  isOpen: boolean;
  onClose: () => void;
  tableCount?: number;
  liveOrders: any[];
  onRefreshOrders?: () => void | Promise<void>;
  onSelectTableAndClient?: (tableNumber: string, orderId?: string, isNewClient?: boolean, newClientName?: string) => void;
  settings?: any;
}

export default function TableSeatingModal({
  isOpen,
  onClose,
  tableCount = 12,
  liveOrders,
  onRefreshOrders,
  onSelectTableAndClient,
  settings: propSettings,
}: TableSeatingModalProps) {
  const [filter, setFilter] = useState<'all' | 'occupied' | 'available' | 'cleaning'>('all');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string>('');
  const [currentTime, setCurrentTime] = useState<string>('');
  const [currentDate, setCurrentDate] = useState<string>('');
  const [, setLastUpdated] = useState<Date>(new Date());
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [tableSearch, setTableSearch] = useState('');
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [selectedOrderPerTable, setSelectedOrderPerTable] = useState<Record<string, string>>({});
  const [openMenuTableId, setOpenMenuTableId] = useState<string | null>(null);
  const [settings, setSettings] = useState<any>(propSettings || null);

  const menuRef = useRef<HTMLDivElement | null>(null);

  // Close ... dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuTableId(null);
      }
    };
    if (openMenuTableId) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [openMenuTableId]);

  // Load fallback settings if not provided via props
  useEffect(() => {
    if (propSettings) {
      setSettings(propSettings);
    } else {
      try {
        const stored = typeof window !== 'undefined' ? localStorage.getItem('hotel_pos_settings') : null;
        if (stored) {
          setSettings(JSON.parse(stored));
        }
      } catch {}
    }
  }, [propSettings]);

  // Track tables currently being cleaned/sanitized
  const [cleaningTables, setCleaningTables] = useState<Set<string>>(() => {
    try {
      const saved = typeof window !== 'undefined' ? localStorage.getItem('hotel_pos_cleaning_tables') : null;
      return saved ? new Set(JSON.parse(saved)) : new Set<string>();
    } catch {
      return new Set<string>();
    }
  });

  const [actionModalConfig, setActionModalConfig] = useState<{
    type: ActionModalType;
    tableNumber: string;
    orders: any[];
    title?: string;
  } | null>(null);

  const [cancellingOrderData, setCancellingOrderData] = useState<{ ord: any; tableNum: string } | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 3500);
  };

  const broadcastTableUpdate = (extraData?: any) => {
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        const bc = new BroadcastChannel('hotel_pos_auto_print');
        bc.postMessage(extraData || { type: 'FORCE_REFRESH' });
        bc.close();
      }
    } catch {}
  };

  const toggleCleaning = (tableNum: string) => {
    const clean = normalizeTableNumber(tableNum);
    setCleaningTables((prev) => {
      const next = new Set(prev);
      if (next.has(clean)) {
        next.delete(clean);
        showToast(`Table T${clean} marked Clean & Ready`);
      } else {
        next.add(clean);
        showToast(`Table T${clean} marked for Cleaning`);
      }
      try {
        localStorage.setItem('hotel_pos_cleaning_tables', JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });
  };

  const markTableReady = (tableNum: string) => {
    const clean = normalizeTableNumber(tableNum);
    setCleaningTables((prev) => {
      const next = new Set(prev);
      next.delete(clean);
      try {
        localStorage.setItem('hotel_pos_cleaning_tables', JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });
    showToast(`Table T${clean} is now Clean & Ready`);
  };

  // Manual refresh handler
  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      if (onRefreshOrders) {
        await onRefreshOrders();
      }
      setLastUpdated(new Date());
      showToast('Live table data refreshed');
    } catch {
      showToast('Refresh failed');
    } finally {
      setTimeout(() => setIsRefreshing(false), 400);
    }
  };

  // Real-time synchronization & live clock ticker
  useEffect(() => {
    if (!isOpen) return;

    if (onRefreshOrders) {
      onRefreshOrders();
      setLastUpdated(new Date());
    }

    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        })
      );
      setCurrentDate(
        now.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
        })
      );
    };
    updateTime();
    const clockTimer = setInterval(updateTime, 1000);

    const pollTimer = setInterval(() => {
      if (onRefreshOrders) {
        onRefreshOrders();
        setLastUpdated(new Date());
      }
    }, 2500);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        bc = new BroadcastChannel('hotel_pos_auto_print');
        bc.onmessage = (ev) => {
          if (
            ev.data?.type === 'ORDER_CREATED' ||
            ev.data?.type === 'ORDER_UPDATED' ||
            ev.data?.type === 'ORDER_SETTLED' ||
            ev.data?.type === 'FORCE_REFRESH'
          ) {
            if (onRefreshOrders) {
              onRefreshOrders();
              setLastUpdated(new Date());
            }
          }
        };
      }
    } catch {}

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !actionModalConfig && !cancellingOrderData) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      clearInterval(clockTimer);
      clearInterval(pollTimer);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
    };
  }, [isOpen, onRefreshOrders, actionModalConfig, cancellingOrderData, onClose]);

  const count = Math.max(1, Number(tableCount) || 12);
  const tableNumbers = useMemo(() => {
    return Array.from({ length: count }, (_, i) => (i + 1).toString());
  }, [count]);

  const isSameOrder = (id1: any, id2: any): boolean => {
    if (!id1 || !id2) return false;
    const s1 = String(id1).trim();
    const s2 = String(id2).trim();
    if (s1 === s2) return true;
    const clean1 = s1.replace(/^ord[-_:]*/i, '');
    const clean2 = s2.replace(/^ord[-_:]*/i, '');
    return clean1 === clean2;
  };

  const isOrderActiveAndUnsettled = (o: any): boolean => {
    if (!o) return false;
    const s = String(o.status || '').toLowerCase().trim();
    if (s === 'cancelled' || s === 'canceled' || s === 'void' || Boolean(o.cancelledAt)) return false;
    if (o.isSettled === true) return false;
    if (s === 'completed' && (!o.paymentMode || String(o.paymentMode).toLowerCase() !== 'pending')) {
      return false;
    }
    if (s === 'paid') return false;
    if (String(o.paymentStatus || '').toLowerCase() === 'paid') return false;
    if (o.isSettled === false) return true;
    return true;
  };

  const activeOrdersByTable = useMemo(() => {
    const map = new Map<string, any[]>();
    (liveOrders || []).forEach((o) => {
      if (isOrderActiveAndUnsettled(o)) {
        if (o.orderType === 'Takeaway' || String(o.orderType || '').toLowerCase() === 'takeaway') return;
        const t = normalizeTableNumber(o.tableNumber);
        if (t && !t.includes('takeaway')) {
          const list = map.get(t) || [];
          list.push(o);
          map.set(t, list);
        }
      }
    });
    return map;
  }, [liveOrders]);

  const totalOccupiedTables = useMemo(() => {
    let occ = 0;
    tableNumbers.forEach((t) => {
      const clean = normalizeTableNumber(t);
      const orders = activeOrdersByTable.get(clean) || [];
      if (orders.length > 0) occ++;
    });
    return occ;
  }, [tableNumbers, activeOrdersByTable]);

  const totalCleaningTables = useMemo(() => {
    let cln = 0;
    tableNumbers.forEach((t) => {
      const clean = normalizeTableNumber(t);
      const orders = activeOrdersByTable.get(clean) || [];
      if (orders.length === 0 && cleaningTables.has(clean)) {
        cln++;
      }
    });
    return cln;
  }, [tableNumbers, activeOrdersByTable, cleaningTables]);

  const totalAvailableTables = Math.max(0, count - totalOccupiedTables - totalCleaningTables);

  const totalSeatedClients = useMemo(() => {
    let clients = 0;
    activeOrdersByTable.forEach((orders) => {
      clients += orders.length;
    });
    return clients;
  }, [activeOrdersByTable]);

  const totalOccupiedRevenue = useMemo(() => {
    let rev = 0;
    activeOrdersByTable.forEach((orders) => {
      orders.forEach((o) => {
        rev += Number(o.totalAmount || 0);
      });
    });
    return rev;
  }, [activeOrdersByTable]);

  // Currency helper
  const currencySymbol = settings?.currency || '₹';
  const formatCurrency = (amt: number | string | undefined | null) => {
    const val = Number(amt) || 0;
    return `${currencySymbol}${val.toFixed(2)}`;
  };

  const occupiedTablesList = useMemo(() => {
    return tableNumbers
      .map((t) => {
        const clean = normalizeTableNumber(t);
        const orders = activeOrdersByTable.get(clean) || [];
        if (orders.length === 0) return null;
        const totalAmount = orders.reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0);
        const primaryOrder = orders[0];
        const seatedTime = primaryOrder?.createdAt || primaryOrder?.timestamp;
        const minutesSeated = seatedTime ? Math.floor((Date.now() - new Date(seatedTime).getTime()) / 60000) : 0;
        const guestName = primaryOrder?.customerName || (orders.length > 1 ? `${orders.length} Clients` : 'Guest');
        return {
          tableNumber: clean,
          ordersCount: orders.length,
          totalAmount,
          guestName,
          minutesSeated,
          isLongDuration: minutesSeated >= 45,
          primaryOrder,
        };
      })
      .filter(Boolean) as Array<{
        tableNumber: string;
        ordersCount: number;
        totalAmount: number;
        guestName: string;
        minutesSeated: number;
        isLongDuration: boolean;
        primaryOrder: any;
      }>;
  }, [tableNumbers, activeOrdersByTable]);

  const firstAvailableCleanTable = useMemo(() => {
    return tableNumbers.find((t) => {
      const clean = normalizeTableNumber(t);
      const orders = activeOrdersByTable.get(clean) || [];
      return orders.length === 0 && !cleaningTables.has(clean);
    }) || null;
  }, [tableNumbers, activeOrdersByTable, cleaningTables]);

  // Seated time helper
  const formatSeatedTime = (timestamp?: number | string | Date): string => {
    if (!timestamp) return 'Just now';
    const time = new Date(timestamp).getTime();
    if (isNaN(time)) return 'Just now';
    const diffMinutes = Math.floor((Date.now() - time) / 60000);
    if (diffMinutes < 1) return 'Just now';
    if (diffMinutes < 60) return `${diffMinutes} min`;
    const hours = Math.floor(diffMinutes / 60);
    const mins = diffMinutes % 60;
    return `${hours}h ${mins}m`;
  };

  // Table capacity helper
  const getTableCapacity = (tableNum: string): number => {
    const n = Number(tableNum) || 1;
    // Common restaurant layout: alternating 2 and 4 seats
    return n % 2 === 0 ? 4 : 2;
  };

  // Direct print bill handler
  const handleDirectPrintBill = async (order: any, tableNum: string) => {
    if (!order) return;
    setActionLoading(`print-${order.id}`);
    try {
      showToast(`Printing bill for Table T${tableNum}...`);
      const restaurantDetails = {
        name: settings?.restaurantName || 'Shifa Hotel',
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
        showToast(`Customer bill printed for Table T${tableNum}!`);
      } else {
        showToast(res?.message || 'Bill printed');
      }
    } catch (err: any) {
      console.warn('Failed to print bill:', err);
      showToast(err?.message || 'Bill print triggered');
    } finally {
      setActionLoading(null);
    }
  };

  // Filtered tables based on search and status
  const filteredTables = tableNumbers.filter((t) => {
    const clean = normalizeTableNumber(t);
    const orders = activeOrdersByTable.get(clean) || [];
    const isOcc = orders.length > 0;
    const isCln = !isOcc && cleaningTables.has(clean);

    if (tableSearch.trim()) {
      const q = tableSearch.trim().toLowerCase();
      const matchTable = clean.includes(normalizeTableNumber(q)) || `table ${clean}`.includes(q) || `t${clean}`.includes(q);
      const matchOrder = orders.some((o) =>
        String(o.invoiceNo || o.id || '').toLowerCase().includes(q) ||
        String(o.customerName || '').toLowerCase().includes(q)
      );
      if (!matchTable && !matchOrder) return false;
    }

    if (filter === 'occupied') return isOcc;
    if (filter === 'cleaning') return isCln;
    if (filter === 'available') return !isOcc && !isCln;
    return true;
  });

  const firstOccupiedTable = tableNumbers.find((table) => (activeOrdersByTable.get(normalizeTableNumber(table)) || []).length > 0) || null;
  const displayedSelectedTable = selectedTable || firstOccupiedTable || tableNumbers[0] || '1';
  const selectedTableClean = normalizeTableNumber(displayedSelectedTable);
  const selectedTableOrders = activeOrdersByTable.get(selectedTableClean) || [];
  const isSelectedTableOccupied = selectedTableOrders.length > 0;
  const selectedTableTotal = selectedTableOrders.reduce((sum, order) => sum + (Number(order.totalAmount) || 0), 0);
  const selectedTableGuests = selectedTableOrders.reduce((sum, order) => sum + (Number(order.guestCount) || Number(order.guests) || 1), 0);

  // Which order is currently active for the inspector
  const activeSelectedOrderId = selectedOrderPerTable[selectedTableClean] || selectedTableOrders[0]?.id;
  const selectedOrder = selectedTableOrders.find((o) => o.id === activeSelectedOrderId) || selectedTableOrders[0];

  const handleClearClient = (order: any, tableNum: string) => {
    const cleanT = normalizeTableNumber(tableNum);
    const label = order.customerName ? `${order.customerName} (#ORD-${order.invoiceNo || order.id})` : `#ORD-${order.invoiceNo || order.id}`;
    setOpenMenuTableId(null);
    setActionModalConfig({
      type: 'settle',
      tableNumber: cleanT,
      orders: [order],
      title: `Settle Bill (${label})`,
    });
  };

  const handleClearTable = (tableNum: string, ordersCount: number) => {
    const cleanT = normalizeTableNumber(tableNum);
    const orders = activeOrdersByTable.get(cleanT) || [];
    setOpenMenuTableId(null);
    setActionModalConfig({
      type: 'settle',
      tableNumber: cleanT,
      orders,
      title: `Settle Entire Table T${cleanT} (${orders.length} Bills - ${formatCurrency(orders.reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0))})`,
    });
  };

  const handleActionModalSettle = async (
    orderIds: string[],
    selectedMode: PaymentMethod,
    splitData?: { cashAmount?: number; upiAmount?: number; cardAmount?: number }
  ) => {
    if (orderIds.length === 1) {
      const res: any = await clearClientOrder(orderIds[0], selectedMode, splitData);
      if (!res.success) throw new Error(res.error || 'Failed to settle order');
      showToast(res.message || 'Bill settled successfully!');
    } else {
      const res: any = await settleMultipleOrders(orderIds, selectedMode, splitData);
      if (!res.success) throw new Error(res.error || 'Failed to settle table orders');
      showToast(res.message || 'All table bills settled!');
    }

    // Prune drafts from localStorage so POS never restores old items
    try {
      const saved = localStorage.getItem('hotel_pos_table_drafts');
      if (saved) {
        const draftsObj = JSON.parse(saved);
        const cleanT = normalizeTableNumber(actionModalConfig?.tableNumber);
        delete draftsObj[`T${cleanT}`];
        delete draftsObj[cleanT];
        localStorage.setItem('hotel_pos_table_drafts', JSON.stringify(draftsObj));
      }
    } catch { }

    broadcastTableUpdate({
      type: 'ORDER_SETTLED',
      orderIds,
      tableNumber: actionModalConfig?.tableNumber || '',
    });
    onRefreshOrders?.();
  };

  const handleActionModalTransfer = async (orderId: string, targetTable: string) => {
    const cleanTarget = normalizeTableNumber(targetTable);
    const res: any = await transferTableOrder(orderId, `T${cleanTarget}`);
    if (!res.success) throw new Error(res.error || 'Failed to transfer order');
    showToast(res.message || `Moved order to Table T${cleanTarget}!`);
    broadcastTableUpdate();
    onRefreshOrders?.();
  };

  const handleActionModalRename = async (orderId: string, newName: string) => {
    const res: any = await updateOrderCustomerInfo(orderId, newName);
    if (!res.success) throw new Error(res.error || 'Failed to rename guest');
    showToast(res.message || `Guest renamed to ${newName}!`);
    broadcastTableUpdate();
    onRefreshOrders?.();
  };

  const handleCancelClient = (ord: any, t: string) => {
    setOpenMenuTableId(null);
    setCancellingOrderData({ ord, tableNum: t });
  };

  const handleConfirmCancelClient = async (cleanReason: string) => {
    if (!cancellingOrderData) return;
    const { ord, tableNum } = cancellingOrderData;
    const cleanT = normalizeTableNumber(tableNum);
    setActionLoading(`cancel-client-${ord.id}`);
    try {
      await updateOrderStatus(ord.id, 'Cancelled', cleanReason);
      try {
        await PrinterService.printKOTCancellation({
          id: ord.id,
          tableNumber: `T${cleanT}`,
          items: ord.items,
        });
      } catch (printErr) {
        console.warn('Failed to print cancellation slip:', printErr);
      }
      showToast(`Order #ORD-${ord.invoiceNo || ord.id} voided`);
      broadcastTableUpdate();
      onRefreshOrders?.();
    } catch (err: any) {
      alert(err?.message || 'Failed to cancel order');
    } finally {
      setActionLoading(null);
      setCancellingOrderData(null);
    }
  };

  const handleMergeTable = async (tableNum: string) => {
    const cleanT = normalizeTableNumber(tableNum);
    setOpenMenuTableId(null);
    if (!confirm(`Merge all separate bills for Table T${cleanT} into a single unified bill?`)) {
      return;
    }

    setActionLoading(`merge-table-${cleanT}`);
    try {
      const res: any = await mergeTableOrders(`T${cleanT}`);
      if (res && res.success) {
        showToast(res.message || `Bills merged successfully!`);
        broadcastTableUpdate();
        onRefreshOrders?.();
      } else {
        alert(res?.error || 'Failed to merge bills');
      }
    } catch (err: any) {
      alert(err?.message || 'Error merging bills');
    } finally {
      setActionLoading(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-950/50 p-2 sm:p-4 backdrop-blur-[2px] animate-in fade-in duration-150 select-none">
      <div className="bg-[#f8fafc] border border-slate-200/90 w-full max-w-[1220px] h-[95dvh] max-h-[95dvh] rounded-2xl shadow-2xl overflow-hidden flex flex-col font-sans">
        
        {/* ========================================================= */}
        {/* TOP BAR / APP HEADER                                      */}
        {/* ========================================================= */}
        <header className="border-b border-slate-200/90 bg-white px-4 sm:px-6 py-3.5 shadow-xs shrink-0">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            
            {/* Left: App Logo + Title + Status Badge */}
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#059669] text-white shadow-xs">
                <LayoutGrid className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate text-base font-bold tracking-tight text-slate-900">
                    Floor manager
                  </h1>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                    Live service
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 flex items-center gap-1.5 truncate">
                  <span>Main dining floor</span>
                  <span>·</span>
                  <span>Seat guests, track orders, and keep tables moving.</span>
                </p>
              </div>
            </div>

            {/* Right: Key Floor Statistics & Close */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {/* Tables Pill */}
              <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span>
                  <strong className="font-semibold text-slate-900">{count}</strong> tables
                  <span className="mx-1 text-slate-300">·</span>
                  <span className="text-slate-600">{totalAvailableTables} available</span>
                </span>
              </div>

              {/* Seated Parties */}
              <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs">
                <Users className="h-3.5 w-3.5 text-slate-500" />
                <span>
                  <strong className="font-semibold text-slate-900">{totalSeatedClients}</strong> seated {totalSeatedClients === 1 ? 'party' : 'parties'}
                </span>
              </div>

              {/* Active Sales */}
              <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/90 px-3 py-1.5 text-xs font-semibold text-emerald-800 shadow-2xs">
                <Receipt className="h-3.5 w-3.5 text-emerald-600" />
                <span>Active sales: {formatCurrency(totalOccupiedRevenue)}</span>
              </div>

              {/* Close (Esc) */}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close floor manager"
                className="ml-1 flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 shadow-2xs transition-colors hover:bg-slate-50 hover:text-slate-800 cursor-pointer"
                title="Close (Esc)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* ========================================================= */}
        {/* SECONDARY TOOLBAR: Search + Date + Time + Segmented Filter*/}
        {/* ========================================================= */}
        <div className="border-b border-slate-200/80 bg-white px-4 sm:px-6 py-2.5 shadow-2xs flex flex-wrap items-center justify-between gap-3 shrink-0">
          
          {/* Left: Search input */}
          <div className="relative w-full sm:w-80 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              placeholder="Find table, guest, or order ID"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-8 text-xs text-slate-800 placeholder:text-slate-400 outline-none transition focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/20"
            />
            {tableSearch && (
              <button
                type="button"
                onClick={() => setTableSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Right: Date, Time, Filters, View Modes */}
          <div className="flex flex-wrap items-center gap-2">
            
            {/* Date Button */}
            <button
              type="button"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 shadow-2xs hover:bg-slate-50 transition-colors"
            >
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              <span>Today · {currentDate || 'Today'}</span>
              <ChevronDown className="h-3 w-3 text-slate-400 ml-0.5" />
            </button>

            {/* Time / Clock Button */}
            <button
              type="button"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 shadow-2xs hover:bg-slate-50 transition-colors"
            >
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              <span>{currentTime || '11:30 AM'}</span>
              <ChevronDown className="h-3 w-3 text-slate-400 ml-0.5" />
            </button>

            {/* Filter Segmented Control */}
            <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-1 text-xs">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`rounded-md px-3 py-1 font-semibold transition-all cursor-pointer ${
                  filter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All <span className="font-normal text-slate-500 ml-0.5">{count}</span>
              </button>
              <button
                type="button"
                onClick={() => setFilter('available')}
                className={`rounded-md px-3 py-1 font-semibold transition-all cursor-pointer ${
                  filter === 'available'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Available <span className="font-normal text-slate-500 ml-0.5">{totalAvailableTables}</span>
              </button>
              <button
                type="button"
                onClick={() => setFilter('occupied')}
                className={`rounded-md px-3 py-1 font-semibold transition-all cursor-pointer ${
                  filter === 'occupied'
                    ? 'bg-white text-red-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Occupied <span className="font-normal text-slate-500 ml-0.5">{totalOccupiedTables}</span>
              </button>
              {totalCleaningTables > 0 && (
                <button
                  type="button"
                  onClick={() => setFilter('cleaning')}
                  className={`rounded-md px-3 py-1 font-semibold transition-all cursor-pointer ${
                    filter === 'cleaning'
                      ? 'bg-white text-amber-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cleaning <span className="font-normal text-slate-500 ml-0.5">{totalCleaningTables}</span>
                </button>
              )}
            </div>

            {/* Layout Mode Button */}
            <button
              type="button"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-2xs hover:bg-slate-50 transition-colors"
              title="Grid layout active"
            >
              <LayoutGrid className="h-4 w-4 text-slate-600" />
            </button>

            {/* Refresh Button */}
            <button
              type="button"
              disabled={isRefreshing}
              onClick={handleManualRefresh}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-2xs hover:bg-slate-50 active:scale-95 disabled:opacity-50 transition-all cursor-pointer"
              title="Refresh live floor"
            >
              <RotateCcw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-emerald-600' : 'text-slate-600'}`} />
            </button>
          </div>
        </div>

        {/* Floating Toast Notification */}
        {toastMessage && (
          <div className="mx-4 mt-2 px-3.5 py-1.5 bg-[#059669] text-white font-bold text-xs rounded-lg shadow-md flex items-center justify-between animate-in slide-in-from-top-1 duration-150 shrink-0">
            <span>{toastMessage}</span>
            <button onClick={() => setToastMessage('')} className="ml-3 opacity-80 hover:opacity-100 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* ========================================================= */}
        {/* MAIN SCROLLABLE CONTENT: Grid & Bottom Selected Panel     */}
        {/* ========================================================= */}
        <main className="flex-1 min-h-0 overflow-y-auto bg-[#f8fafc] p-3 sm:p-6 space-y-6">
          
          {/* ========================================================= */}
          {/* QUICK FLOOR UPDATE & LIVE STATUS SUMMARY BAR (TOP OF FLOOR) */}
          {/* ========================================================= */}
          <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
            {/* Header row: Status Bar & Key Metrics */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className={`w-11 h-11 rounded-xl flex items-center justify-center font-bold shadow-xs shrink-0 ${
                  totalOccupiedTables > 0 ? 'bg-red-50 text-red-600 border border-red-200' : 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                }`}>
                  <LayoutGrid className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
                      Floor Quick Status
                    </h2>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                      totalOccupiedTables >= count * 0.75
                        ? 'bg-red-100 text-red-700 border border-red-200'
                        : totalOccupiedTables > 0
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-slate-100 text-slate-700 border border-slate-200'
                    }`}>
                      {totalOccupiedTables >= count * 0.75 ? 'Peak Service' : totalOccupiedTables > 0 ? 'Active Service' : 'Quiet Service'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {totalOccupiedTables} of {count} tables occupied ({Math.round((totalOccupiedTables / count) * 100)}% capacity) &bull; {totalAvailableTables} ready to seat
                  </p>
                </div>
              </div>

              {/* Quick Key Stat Badges */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span className="text-slate-500 font-medium">Available:</span>
                  <strong className="text-slate-900 font-bold">{totalAvailableTables}</strong>
                </div>
                <div className="px-3 py-1.5 rounded-xl border border-red-200 bg-red-50/70 text-red-900 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-red-600" />
                  <span className="text-red-700 font-medium">Occupied:</span>
                  <strong className="text-red-900 font-bold">{totalOccupiedTables}</strong>
                </div>
                {totalCleaningTables > 0 && (
                  <div className="px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50/70 text-amber-900 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    <span className="text-amber-700 font-medium">Cleaning:</span>
                    <strong className="text-amber-900 font-bold">{totalCleaningTables}</strong>
                  </div>
                )}
                <div className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center gap-2">
                  <Users className="w-3.5 h-3.5 text-slate-500" />
                  <span className="text-slate-500 font-medium">Guests:</span>
                  <strong className="text-slate-900 font-bold">{totalSeatedClients}</strong>
                </div>
                <div className="px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 text-emerald-900 flex items-center gap-2">
                  <Receipt className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700 font-medium">Running Total:</span>
                  <strong className="text-emerald-900 font-bold font-mono">{formatCurrency(totalOccupiedRevenue)}</strong>
                </div>

                {firstAvailableCleanTable && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTableAndClient?.(firstAvailableCleanTable, undefined, true, 'Guest 1');
                      onClose();
                    }}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer ml-auto"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Quick Seat T{firstAvailableCleanTable}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Progress occupancy bar */}
            <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden flex">
              <div
                className="bg-red-600 h-full transition-all duration-300"
                style={{ width: `${(totalOccupiedTables / count) * 100}%` }}
                title={`Occupied: ${totalOccupiedTables}`}
              />
              <div
                className="bg-amber-400 h-full transition-all duration-300"
                style={{ width: `${(totalCleaningTables / count) * 100}%` }}
                title={`Cleaning: ${totalCleaningTables}`}
              />
              <div
                className="bg-emerald-500 h-full transition-all duration-300"
                style={{ width: `${(totalAvailableTables / count) * 100}%` }}
                title={`Available: ${totalAvailableTables}`}
              />
            </div>

            {/* Live Occupied Tables Status & Quick Navigation Ticker */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span>Live Occupied Tables Status:</span>
                </span>
                {totalCleaningTables > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCleaningTables(new Set());
                      localStorage.setItem('hotel_pos_cleaning_tables', JSON.stringify([]));
                      showToast('All tables marked Clean & Ready');
                    }}
                    className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    <span>Mark all cleaning tables ready</span>
                  </button>
                )}
              </div>

              {occupiedTablesList.length === 0 ? (
                <div className="px-4 py-3 rounded-xl border border-dashed border-emerald-200 bg-emerald-50/40 text-emerald-800 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>All {count} tables are currently clean and available for incoming guests.</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
                  {occupiedTablesList.map((occ) => {
                    const isSelected = displayedSelectedTable === occ.tableNumber;
                    return (
                      <div
                        key={occ.tableNumber}
                        onClick={() => setSelectedTable(occ.tableNumber)}
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border transition-all cursor-pointer shrink-0 select-none ${
                          isSelected
                            ? 'border-emerald-500 bg-emerald-50/80 ring-2 ring-emerald-500/20 shadow-xs'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 shadow-2xs'
                        }`}
                      >
                        <span className="w-6 h-6 rounded-lg bg-red-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                          T{occ.tableNumber}
                        </span>
                        <div className="text-left min-w-0">
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-bold text-slate-900 truncate max-w-[120px]">
                              {occ.guestName}
                            </span>
                            {occ.isLongDuration && (
                              <span className="text-[9px] px-1 py-0.2 rounded bg-amber-100 text-amber-800 font-bold" title="Seated > 45 minutes">
                                {occ.minutesSeated}m
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono">
                            {formatCurrency(occ.totalAmount)} &bull; {occ.minutesSeated}m seated
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
          
          {/* Section Title Bar & Status Legend */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">Main dining floor</h2>
                <span className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-500 shadow-2xs">
                  {count} tables
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Select a table to view guests, print bill, and next actions.
              </p>
            </div>

            {/* Legend */}
            <div className="flex items-center gap-4 text-xs font-medium text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-600" />
                Available (Free)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-red-600" />
                Occupied
              </span>
              {totalCleaningTables > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-amber-500" />
                  Cleaning
                </span>
              )}
            </div>
          </div>

          {/* ========================================================= */}
          {/* TABLES GRID (2 COLUMNS AS IN THE REFERENCE SCREENSHOT)     */}
          {/* ========================================================= */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredTables.map((t) => {
              const clean = normalizeTableNumber(t);
              const orders = activeOrdersByTable.get(clean) || [];
              const isOccupied = orders.length > 0;
              const isCleaning = !isOccupied && cleaningTables.has(clean);
              const isSelected = displayedSelectedTable === clean;
              const capacity = getTableCapacity(clean);
              const totalGuestCount = orders.reduce(
                (acc, o) => acc + (Number(o.guestCount) || Number(o.guests) || 1),
                0
              );
              const tableTotal = orders.reduce((acc, o) => acc + (Number(o.totalAmount) || 0), 0);

              // Selected order for multi-order table
              const activeOrderId = selectedOrderPerTable[clean] || orders[0]?.id;
              const currentOrder = orders.find((o) => o.id === activeOrderId) || orders[0];
              const itemCount = currentOrder?.items?.length || 0;
              const isSingleOrder = orders.length === 1;
              const isMultiOrder = orders.length > 1;

              return (
                <div
                  key={t}
                  onClick={() => setSelectedTable(clean)}
                  className={`rounded-xl border bg-white shadow-xs overflow-hidden flex flex-col justify-between transition-all duration-150 cursor-pointer ${
                    isSelected
                      ? isOccupied
                        ? 'border-red-500/80 ring-2 ring-red-500/20 shadow-md'
                        : 'border-emerald-500/80 ring-2 ring-emerald-500/20 shadow-md'
                      : isOccupied
                        ? 'border-red-200/90 hover:border-red-300 hover:shadow-sm'
                        : 'border-slate-200/90 hover:border-slate-300 hover:shadow-sm'
                  }`}
                >
                  {/* ---------------------------------------------------- */}
                  {/* CARD HEADER                                          */}
                  {/* ---------------------------------------------------- */}
                  <div
                    className={`px-4 py-3 flex items-center justify-between border-b ${
                      isOccupied
                        ? 'bg-red-50/70 border-red-100'
                        : isCleaning
                        ? 'bg-amber-50/60 border-amber-100'
                        : 'bg-emerald-50/40 border-emerald-100/60'
                    }`}
                  >
                    {/* Left: Square Badge + Table Info */}
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`h-10 w-10 rounded-lg flex items-center justify-center font-bold text-base shadow-2xs shrink-0 ${
                          isOccupied
                            ? 'bg-red-600 text-white'
                            : isCleaning
                            ? 'bg-amber-500 text-white'
                            : 'bg-emerald-600 text-white'
                        }`}
                      >
                        T{clean}
                      </div>

                      <div className="min-w-0">
                        <h3 className="font-bold text-base leading-tight text-slate-900 truncate">
                          Table {clean}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 truncate">
                          {isOccupied ? (
                            isSingleOrder ? (
                              `${totalGuestCount} ${totalGuestCount === 1 ? 'guest' : 'guests'} · ${formatSeatedTime(currentOrder?.createdAt || currentOrder?.timestamp)} seated`
                            ) : (
                              `${totalGuestCount} guests · ${orders.length} open orders`
                            )
                          ) : isCleaning ? (
                            'Sanitizing Table'
                          ) : (
                            `${capacity} seats · Clean and ready`
                          )}
                        </p>
                      </div>
                    </div>

                    {/* Right: Status Pill Badge */}
                    <div>
                      {isOccupied ? (
                        <span className="rounded-md bg-red-600 px-2.5 py-0.5 text-xs font-bold text-white shadow-2xs">
                          Occupied
                        </span>
                      ) : isCleaning ? (
                        <span className="rounded-md bg-amber-500 px-2.5 py-0.5 text-xs font-semibold text-white shadow-2xs">
                          Cleaning
                        </span>
                      ) : (
                        <span className="rounded-md border border-emerald-300 bg-emerald-50/80 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 shadow-2xs">
                          Available
                        </span>
                      )}
                    </div>
                  </div>

                  {/* ---------------------------------------------------- */}
                  {/* CARD BODY: OCCUPIED (SINGLE / MULTI) OR AVAILABLE    */}
                  {/* ---------------------------------------------------- */}
                  <div className="p-4 flex-1 flex flex-col justify-between">
                    
                    {/* CASE 1: OCCUPIED SINGLE ORDER (Exact Match with Image 1 & 2) */}
                    {isOccupied && isSingleOrder && currentOrder && (
                      <div className="space-y-4">
                        {/* Order Strip */}
                        <div className="bg-[#f0f9f8] border border-emerald-100/60 rounded-lg px-3.5 py-2.5 flex items-center justify-between">
                          <div className="flex items-center gap-2 min-w-0">
                            <User className="h-4 w-4 text-slate-500 shrink-0" />
                            <span className="font-bold text-sm text-slate-800 truncate">
                              {currentOrder.customerName || 'Order 1'}
                            </span>
                          </div>
                          <span className="rounded bg-[#dff5ec] px-2.5 py-0.5 font-mono text-xs font-bold text-[#0f766e] shrink-0">
                            #ORD-{currentOrder.invoiceNo || currentOrder.id}
                          </span>
                        </div>

                        {/* Current Total & Open Items Stats */}
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <span className="text-xs text-slate-500 font-medium block">Current total</span>
                            <span className="mt-0.5 text-2xl font-bold tracking-tight text-slate-900 block">
                              {formatCurrency(currentOrder.totalAmount)}
                            </span>
                          </div>
                          <div>
                            <span className="text-xs text-slate-500 font-medium block">Open items</span>
                            <span className="mt-0.5 text-2xl font-bold tracking-tight text-slate-900 block">
                              {itemCount} {itemCount === 1 ? 'item' : 'items'}
                            </span>
                          </div>
                        </div>

                        {/* Primary Action Row: View Order + ... Menu */}
                        <div className="flex items-center gap-2 relative">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectTableAndClient?.(clean, currentOrder.id, false);
                              onClose();
                            }}
                            className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-[#059669] hover:bg-[#047857] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors cursor-pointer"
                          >
                            <Receipt className="h-4 w-4" />
                            <span>View order</span>
                          </button>

                          {/* ... Options Trigger */}
                          <div className="relative">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuTableId(openMenuTableId === clean ? null : clean);
                              }}
                              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 shadow-2xs transition-colors cursor-pointer"
                              title="More options"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>

                            {/* Dropdown Menu */}
                            {openMenuTableId === clean && (
                              <div
                                ref={menuRef}
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 bottom-full mb-1 w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl z-20 text-xs font-medium animate-in fade-in zoom-in-95 duration-100"
                              >
                                <button
                                  type="button"
                                  onClick={() => handleClearClient(currentOrder, clean)}
                                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 transition-colors text-left cursor-pointer"
                                >
                                  <Banknote className="h-3.5 w-3.5 text-emerald-600" />
                                  <span>Settle bill</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuTableId(null);
                                    setActionModalConfig({
                                      type: 'transfer',
                                      tableNumber: clean,
                                      orders: [currentOrder],
                                      title: `Transfer Table T${clean} to Another Table`,
                                    });
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition-colors text-left cursor-pointer"
                                >
                                  <ArrowRightLeft className="h-3.5 w-3.5 text-blue-600" />
                                  <span>Transfer table</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuTableId(null);
                                    setActionModalConfig({
                                      type: 'rename',
                                      tableNumber: clean,
                                      orders: [currentOrder],
                                      title: `Rename Guest (${currentOrder.customerName || 'Order 1'})`,
                                    });
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-purple-50 hover:text-purple-700 transition-colors text-left cursor-pointer"
                                >
                                  <Edit3 className="h-3.5 w-3.5 text-purple-600" />
                                  <span>Rename guest</span>
                                </button>
                                <div className="my-1 border-t border-slate-100" />
                                <button
                                  type="button"
                                  onClick={() => handleCancelClient(currentOrder, clean)}
                                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-rose-600 hover:bg-rose-50 transition-colors text-left cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                                  <span>Void / Cancel order</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Secondary Action Row: Print Bill & Add Guest */}
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={actionLoading === `print-${currentOrder.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDirectPrintBill(currentOrder, clean);
                            }}
                            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition-colors cursor-pointer"
                          >
                            <Printer className="h-3.5 w-3.5 text-slate-600" />
                            <span>Print bill</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectTableAndClient?.(clean, undefined, true, `Guest ${orders.length + 1}`);
                              onClose();
                            }}
                            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition-colors cursor-pointer"
                          >
                            <UserPlus className="h-3.5 w-3.5 text-slate-600" />
                            <span>Add guest</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* CASE 2: OCCUPIED MULTIPLE ORDERS (Exact Match with Table 4 in Image 1) */}
                    {isOccupied && isMultiOrder && (
                      <div className="space-y-3">
                        <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-2.5">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-bold text-slate-800">Orders at this table</span>
                            <span className="rounded bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                              {orders.length} orders
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mb-2">
                            Select an order to view its normal actions.
                          </p>

                          {/* List of Orders */}
                          <div className="space-y-1.5 max-h-44 overflow-y-auto">
                            {orders.map((ord, idx) => {
                              const isOrdSelected = (currentOrder?.id || orders[0].id) === ord.id;
                              return (
                                <div
                                  key={ord.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedOrderPerTable((prev) => ({ ...prev, [clean]: ord.id }));
                                    setSelectedTable(clean);
                                  }}
                                  className={`flex items-center justify-between p-2 rounded-lg border transition-all cursor-pointer ${
                                    isOrdSelected
                                      ? 'bg-[#f0f9f8] border-emerald-300 ring-1 ring-emerald-400/30'
                                      : 'bg-white border-slate-200/80 hover:border-slate-300'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <div className="flex h-6 w-6 items-center justify-center rounded bg-slate-100 text-slate-600 shrink-0">
                                      <User className="h-3.5 w-3.5" />
                                    </div>
                                    <div className="min-w-0">
                                      <p className="text-xs font-bold text-slate-800 leading-none truncate">
                                        {ord.customerName || `Order ${idx + 1}`}
                                      </p>
                                      <p className="font-mono text-[10px] text-slate-400 mt-0.5 truncate">
                                        #ORD-{ord.invoiceNo || ord.id}
                                      </p>
                                    </div>
                                  </div>
                                  <span className="font-bold text-xs text-slate-900 shrink-0 ml-2">
                                    {formatCurrency(ord.totalAmount)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Primary Button: View Selected Order + ... Menu */}
                        <div className="flex items-center gap-2 relative">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectTableAndClient?.(clean, currentOrder?.id, false);
                              onClose();
                            }}
                            className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-[#059669] hover:bg-[#047857] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors cursor-pointer"
                          >
                            <Receipt className="h-4 w-4" />
                            <span>View selected order</span>
                          </button>

                          {/* ... Options Trigger */}
                          <div className="relative">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuTableId(openMenuTableId === clean ? null : clean);
                              }}
                              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 shadow-2xs transition-colors cursor-pointer"
                              title="More options"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>

                            {/* Dropdown Menu for Multi-Order Table */}
                            {openMenuTableId === clean && (
                              <div
                                ref={menuRef}
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 bottom-full mb-1 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl z-20 text-xs font-medium animate-in fade-in zoom-in-95 duration-100"
                              >
                                <button
                                  type="button"
                                  onClick={() => handleClearClient(currentOrder, clean)}
                                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 transition-colors text-left cursor-pointer"
                                >
                                  <Banknote className="h-3.5 w-3.5 text-emerald-600" />
                                  <span>Settle selected order</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleClearTable(clean, orders.length)}
                                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 transition-colors text-left cursor-pointer"
                                >
                                  <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />
                                  <span>Settle all bills ({formatCurrency(tableTotal)})</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleMergeTable(clean)}
                                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-purple-700 hover:bg-purple-50 transition-colors text-left cursor-pointer"
                                >
                                  <Zap className="h-3.5 w-3.5 text-purple-600" />
                                  <span>Merge all into 1 bill</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuTableId(null);
                                    setActionModalConfig({
                                      type: 'transfer',
                                      tableNumber: clean,
                                      orders: [currentOrder],
                                      title: `Transfer selected order from Table T${clean}`,
                                    });
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition-colors text-left cursor-pointer"
                                >
                                  <ArrowRightLeft className="h-3.5 w-3.5 text-blue-600" />
                                  <span>Transfer selected order</span>
                                </button>
                                <div className="my-1 border-t border-slate-100" />
                                <button
                                  type="button"
                                  onClick={() => handleCancelClient(currentOrder, clean)}
                                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-rose-600 hover:bg-rose-50 transition-colors text-left cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                                  <span>Void / Cancel selected order</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Secondary Action Row: Print Bill & Add Guest */}
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDirectPrintBill(currentOrder, clean);
                            }}
                            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition-colors cursor-pointer"
                          >
                            <Printer className="h-3.5 w-3.5 text-slate-600" />
                            <span>Print bill</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectTableAndClient?.(clean, undefined, true, `Guest ${orders.length + 1}`);
                              onClose();
                            }}
                            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition-colors cursor-pointer"
                          >
                            <UserPlus className="h-3.5 w-3.5 text-slate-600" />
                            <span>Add guest</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* CASE 3: AVAILABLE CLEAN TABLE (Exact Match with Table 2, 3, etc.) */}
                    {!isOccupied && !isCleaning && (
                      <div className="py-8 flex flex-col items-center justify-center text-center">
                        <div className="w-12 h-12 rounded-full bg-[#ecfdf5] text-[#059669] flex items-center justify-center mb-2.5 shadow-2xs">
                          <UtensilsCrossed className="w-5 h-5" />
                        </div>
                        <h4 className="font-bold text-sm text-slate-800">Clean and ready</h4>
                        <p className="text-xs text-slate-400 mt-0.5">No active order</p>
                      </div>
                    )}

                    {/* CASE 4: CLEANING STATE */}
                    {!isOccupied && isCleaning && (
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                          markTableReady(clean);
                        }}
                        className="py-8 flex flex-col items-center justify-center text-center cursor-pointer group"
                      >
                        <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mb-2.5 shadow-2xs group-hover:scale-105 transition-transform">
                          <RotateCcw className="w-5 h-5 text-amber-500" />
                        </div>
                        <h4 className="font-bold text-sm text-amber-800">Sanitizing Table</h4>
                        <p className="text-xs text-slate-400 mt-0.5">Click to mark Clean &amp; Ready</p>
                      </div>
                    )}

                    {/* Bottom Button for Available / Cleaning Table */}
                    {!isOccupied && (
                      <div className="pt-2">
                        {isCleaning ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              markTableReady(clean);
                            }}
                            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#059669] hover:bg-[#047857] py-2.5 text-sm font-semibold text-white shadow-xs transition-colors cursor-pointer"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            <span>Mark Table Ready</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectTableAndClient?.(clean, undefined, true, 'Guest 1');
                              onClose();
                            }}
                            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#059669] hover:bg-[#047857] py-2.5 text-sm font-semibold text-white shadow-xs transition-colors cursor-pointer"
                          >
                            <Utensils className="h-4 w-4" />
                            <span>Seat guests at T{clean}</span>
                          </button>
                        )}
                      </div>
                    )}

                  </div>

                  {/* ---------------------------------------------------- */}
                  {/* CARD FOOTER (FOR OCCUPIED TABLES)                    */}
                  {/* ---------------------------------------------------- */}
                  {isOccupied && (
                    <div className="border-t border-slate-100 px-4 py-2.5 flex items-center justify-between text-xs text-slate-400 bg-white">
                      <div className="flex items-center gap-1.5 truncate">
                        <Clock className="h-3.5 w-3.5 text-slate-400" />
                        <span>
                          Seated{' '}
                          {new Date(
                            currentOrder?.createdAt || currentOrder?.timestamp || Date.now()
                          ).toLocaleTimeString('en-US', {
                            hour: 'numeric',
                            minute: '2-digit',
                            hour12: true,
                          })}
                        </span>
                      </div>
                      <span className="font-mono text-slate-500 truncate ml-2">
                        {isSingleOrder
                          ? `#ORD-${currentOrder?.invoiceNo || currentOrder?.id}`
                          : `${orders.length} orders · ${formatCurrency(tableTotal)}`}
                      </span>
                    </div>
                  )}

                </div>
              );
            })}
          </div>

          {/* ========================================================= */}
          {/* BOTTOM SELECTED TABLE INSPECTOR PANEL                     */}
          {/* Exact Match with Bottom Section of Image 1                */}
          {/* ========================================================= */}
          <section className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-sm space-y-4">
            
            {/* Panel Header */}
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  SELECTED TABLE
                </p>
                <h3 className="text-xl font-bold text-slate-900 mt-0.5">
                  Table T{selectedTableClean}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isSelectedTableOccupied
                    ? `Occupied · ${selectedTableGuests} ${selectedTableGuests === 1 ? 'guest' : 'guests'}`
                    : 'Available · ready for guests'}
                </p>
              </div>

              <span
                className={`rounded-md px-3 py-1 text-xs font-semibold shadow-2xs ${
                  isSelectedTableOccupied
                    ? 'bg-[#dc2626] text-white'
                    : 'border border-emerald-300 bg-emerald-50 text-[#059669]'
                }`}
              >
                {isSelectedTableOccupied ? 'Occupied' : 'Available'}
              </span>
            </div>

            {/* Panel Body: Active Order Card */}
            {selectedOrder ? (
              <div className="rounded-xl border border-slate-200 p-4 space-y-4 bg-white">
                {/* Order Meta Header */}
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-[11px] font-medium text-slate-400 block">Selected order</span>
                    <h4 className="font-mono text-base font-bold text-slate-900">
                      #ORD-{selectedOrder.invoiceNo || selectedOrder.id}
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {selectedOrder.customerName || 'Order 1'} · {selectedOrder.guestCount || selectedOrder.guests || 1} guests to Table {selectedTableClean} · Seated{' '}
                      {new Date(selectedOrder.createdAt || selectedOrder.timestamp || Date.now()).toLocaleTimeString('en-US', {
                        hour: 'numeric',
                        minute: '2-digit',
                        hour12: true,
                      })}
                    </p>
                  </div>
                  <span className="rounded border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                    Open
                  </span>
                </div>

                {/* Financial Summary */}
                <div className="grid grid-cols-2 gap-4 border-y border-slate-100 py-3">
                  <div>
                    <span className="text-xs text-slate-400 block">Order total</span>
                    <span className="text-xl font-bold tracking-tight text-slate-900 mt-0.5 block font-mono">
                      {formatCurrency(selectedOrder.totalAmount)}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-400 block">Open items</span>
                    <span className="text-xl font-bold tracking-tight text-slate-900 mt-0.5 block">
                      {selectedOrder.items?.length || 0}
                    </span>
                  </div>
                </div>

                {/* Main Action Button */}
                <button
                  type="button"
                  onClick={() => {
                    onSelectTableAndClient?.(selectedTableClean, selectedOrder.id, false);
                    onClose();
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#059669] hover:bg-[#047857] py-2.5 text-sm font-semibold text-white shadow-xs transition-colors cursor-pointer"
                >
                  <Receipt className="h-4 w-4" />
                  <span>Open order #ORD-{selectedOrder.invoiceNo || selectedOrder.id}</span>
                </button>

                {/* Secondary Action Row: Print Bill & Add Another Guest */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleDirectPrintBill(selectedOrder, selectedTableClean)}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition-colors cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5 text-slate-600" />
                    <span>Print bill</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTableAndClient?.(
                        selectedTableClean,
                        undefined,
                        true,
                        `Guest ${selectedTableOrders.length + 1}`
                      );
                      onClose();
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition-colors cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5 text-slate-600" />
                    <span>Add another guest</span>
                  </button>
                </div>

                {/* Timing & Settlement Status */}
                <div className="flex items-center justify-between text-xs pt-1 text-slate-500">
                  <span className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    Seated time:{' '}
                    {new Date(selectedOrder.createdAt || selectedOrder.timestamp || Date.now()).toLocaleTimeString('en-US', {
                      hour: 'numeric',
                      minute: '2-digit',
                      hour12: true,
                    })}
                  </span>
                  <span className="flex items-center gap-1.5 font-medium text-emerald-700">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Table bill is fully available
                  </span>
                </div>
              </div>
            ) : (
              /* Available Table State in Inspector */
              <div className="rounded-xl border border-slate-200 p-5 flex flex-col sm:flex-row items-center justify-between gap-4 bg-slate-50/50">
                <div>
                  <h4 className="font-bold text-sm text-slate-800">Clean and ready for service</h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    No active orders seated at Table T{selectedTableClean}. Seat guests to begin service.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectTableAndClient?.(selectedTableClean, undefined, true, 'Guest 1');
                    onClose();
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#059669] hover:bg-[#047857] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Seat guests at T{selectedTableClean}</span>
                </button>
              </div>
            )}

            {/* Bottom Service Tip Banner (Mint Green) */}
            <div className="rounded-lg border border-emerald-200/80 bg-[#ecfdf5] p-3 flex items-center gap-3">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 shrink-0">
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <div className="text-xs">
                <span className="font-bold text-emerald-950">Keep service moving</span>
                <span className="text-emerald-700 ml-1.5">
                  Seat new guests in under 30 seconds.
                </span>
              </div>
            </div>

          </section>

        </main>

        {/* ========================================================= */}
        {/* COMPACT BOTTOM STATUS BAR                                 */}
        {/* ========================================================= */}
        <footer className="h-8 px-4 sm:px-6 border-t border-slate-200 bg-white flex items-center justify-between gap-2 shrink-0 text-xs">
          <span className="text-[11px] text-slate-500 truncate">
            <strong>Floor controls:</strong> Click table to inspect · Tables support multiple client bills · Press <kbd className="px-1 py-0.5 bg-slate-100 border border-slate-200 rounded font-mono text-[10px]">ESC</kbd> to exit.
          </span>
          <button
            onClick={onClose}
            className="px-2.5 py-0.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-md text-xs font-medium transition-all cursor-pointer shrink-0 shadow-2xs"
          >
            Close (Esc)
          </button>
        </footer>

      </div>

      {/* Multi-Client Actions Modal (Settle / Transfer / Rename) */}
      {actionModalConfig && (
        <MultiClientActionModal
          isOpen={Boolean(actionModalConfig)}
          type={actionModalConfig.type}
          tableNumber={actionModalConfig.tableNumber}
          tableCount={count}
          orders={actionModalConfig.orders}
          title={actionModalConfig.title}
          onClose={() => setActionModalConfig(null)}
          onSettle={handleActionModalSettle}
          onTransfer={handleActionModalTransfer}
          onRename={handleActionModalRename}
        />
      )}

      {/* Cancel Order In-App Modal */}
      {cancellingOrderData && (
        <CancelOrderModal
          isOpen={Boolean(cancellingOrderData)}
          order={cancellingOrderData.ord}
          onConfirm={handleConfirmCancelClient}
          onClose={() => setCancellingOrderData(null)}
        />
      )}
    </div>
  );
}
