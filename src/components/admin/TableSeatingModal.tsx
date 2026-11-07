'use client';

import { useState, useMemo, useEffect } from 'react';
import {
  X,
  Users,
  UtensilsCrossed,
  Plus,
  Trash2,
  Zap,
  RotateCcw,
  Banknote,
  ArrowRightLeft,
  Edit3,
  Clock,
  Sparkles,
  LayoutGrid,
  CheckCircle2,
  AlertCircle,
  Receipt,
  UserCheck,
  Search,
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
    .trim();
};

interface TableSeatingModalProps {
  isOpen: boolean;
  onClose: () => void;
  tableCount?: number;
  liveOrders: any[];
  onRefreshOrders?: () => void | Promise<void>;
  onSelectTableAndClient?: (tableNumber: string, orderId?: string, isNewClient?: boolean, newClientName?: string) => void;
}

// Distinct visual themes for independent clients on shared tables
const CLIENT_COLOR_PALETTES = [
  {
    accent: 'border-indigo-500/40 bg-indigo-50/70 dark:bg-indigo-950/25',
    badge: 'bg-indigo-600 text-white',
    badgeText: 'text-indigo-700 dark:text-indigo-300',
    lightBadge: 'bg-indigo-100 dark:bg-indigo-900/50 text-indigo-800 dark:text-indigo-200',
    text: 'text-indigo-900 dark:text-indigo-100',
  },
  {
    accent: 'border-purple-500/40 bg-purple-50/70 dark:bg-purple-950/25',
    badge: 'bg-purple-600 text-white',
    badgeText: 'text-purple-700 dark:text-purple-300',
    lightBadge: 'bg-purple-100 dark:bg-purple-900/50 text-purple-800 dark:text-purple-200',
    text: 'text-purple-900 dark:text-purple-100',
  },
  {
    accent: 'border-teal-500/40 bg-teal-50/70 dark:bg-teal-950/25',
    badge: 'bg-teal-600 text-white',
    badgeText: 'text-teal-700 dark:text-teal-300',
    lightBadge: 'bg-teal-100 dark:bg-teal-900/50 text-teal-800 dark:text-teal-200',
    text: 'text-teal-900 dark:text-teal-100',
  },
  {
    accent: 'border-sky-500/40 bg-sky-50/70 dark:bg-sky-950/25',
    badge: 'bg-sky-600 text-white',
    badgeText: 'text-sky-700 dark:text-sky-300',
    lightBadge: 'bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-200',
    text: 'text-sky-900 dark:text-sky-100',
  },
  {
    accent: 'border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/25',
    badge: 'bg-amber-600 text-white',
    badgeText: 'text-amber-800 dark:text-amber-300',
    lightBadge: 'bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200',
    text: 'text-amber-950 dark:text-amber-100',
  },
];

export default function TableSeatingModal({
  isOpen,
  onClose,
  tableCount = 10,
  liveOrders,
  onRefreshOrders,
  onSelectTableAndClient,
}: TableSeatingModalProps) {
  const [filter, setFilter] = useState<'all' | 'occupied' | 'available' | 'cleaning'>('all');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string>('');
  const [currentTime, setCurrentTime] = useState<string>('');
  const [, setLastUpdated] = useState<Date>(new Date());
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [tableSearch, setTableSearch] = useState('');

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

  const broadcastTableUpdate = () => {
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        const bc = new BroadcastChannel('hotel_pos_auto_print');
        bc.postMessage({ type: 'FORCE_REFRESH' });
        bc.close();
      }
    } catch {}
  };

  const toggleCleaning = (tableNum: string) => {
    const clean = normalizeTableNumber(tableNum);
    setCleaningTables(prev => {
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
    setCleaningTables(prev => {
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
        now.toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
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

  const count = Math.max(1, Number(tableCount) || 10);
  const tableNumbers = useMemo(() => {
    return Array.from({ length: count }, (_, i) => (i + 1).toString());
  }, [count]);

  const isOrderActiveAndUnsettled = (o: any): boolean => {
    if (!o) return false;
    const s = String(o.status || '').toLowerCase().trim();
    if (s === 'cancelled' || s === 'canceled' || s === 'void' || Boolean(o.cancelledAt)) return false;
    if (o.isSettled === true) return false;
    if (o.isSettled === false) return true;
    if (s === 'completed' && o.paymentMode && String(o.paymentMode).toLowerCase() !== 'pending' && o.invoiceNo) {
      return false;
    }
    return true;
  };

  const activeOrdersByTable = useMemo(() => {
    const map = new Map<string, any[]>();
    (liveOrders || []).forEach((o) => {
      if (isOrderActiveAndUnsettled(o)) {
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

  const formatSeatedTime = (timestamp?: number | string | Date): string => {
    if (!timestamp) return 'Just now';
    const time = new Date(timestamp).getTime();
    if (isNaN(time)) return 'Just now';
    const diffMinutes = Math.floor((Date.now() - time) / 60000);
    if (diffMinutes < 1) return 'Just now';
    if (diffMinutes < 60) return `${diffMinutes}m`;
    const hours = Math.floor(diffMinutes / 60);
    const mins = diffMinutes % 60;
    return `${hours}h ${mins}m`;
  };

  if (!isOpen) return null;

  const handleClearClient = (order: any, tableNum: string) => {
    const cleanT = normalizeTableNumber(tableNum);
    const label = order.customerName ? `${order.customerName} (Order: ${order.id})` : `Order: ${order.id}`;
    setActionModalConfig({
      type: 'settle',
      tableNumber: cleanT,
      orders: [order],
      title: `Settle Client Bill (${label})`,
    });
  };

  const handleClearTable = (tableNum: string, ordersCount: number) => {
    const cleanT = normalizeTableNumber(tableNum);
    const orders = activeOrdersByTable.get(cleanT) || [];
    setActionModalConfig({
      type: 'settle',
      tableNumber: cleanT,
      orders,
      title: `Settle Entire T${cleanT} (${orders.length} Client${orders.length > 1 ? 's' : ''})`,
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
      showToast(res.message || 'Client bill settled!');
    } else {
      const res: any = await settleMultipleOrders(orderIds, selectedMode, splitData);
      if (!res.success) throw new Error(res.error || 'Failed to settle table orders');
      showToast(res.message || 'Table settled successfully!');
    }
    broadcastTableUpdate();
    onRefreshOrders?.();
  };

  const handleActionModalTransfer = async (orderId: string, targetTable: string) => {
    const cleanTarget = normalizeTableNumber(targetTable);
    const res: any = await transferTableOrder(orderId, `T${cleanTarget}`);
    if (!res.success) throw new Error(res.error || 'Failed to transfer order');
    showToast(res.message || `Moved to T${cleanTarget}!`);
    broadcastTableUpdate();
    onRefreshOrders?.();
  };

  const handleActionModalRename = async (orderId: string, newName: string) => {
    const res: any = await updateOrderCustomerInfo(orderId, newName);
    if (!res.success) throw new Error(res.error || 'Failed to rename client');
    showToast(res.message || `Client renamed to ${newName}!`);
    broadcastTableUpdate();
    onRefreshOrders?.();
  };

  const handleCancelClient = (ord: any, t: string) => {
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
      showToast(`Order ${ord.id} cancelled & seat freed`);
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
    if (!confirm(`Merge all separate bills for T${cleanT} into a single unified bill?`)) {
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

  const filteredTables = tableNumbers.filter((t) => {
    const clean = normalizeTableNumber(t);
    if (tableSearch.trim() && !clean.includes(normalizeTableNumber(tableSearch))) return false;
    const orders = activeOrdersByTable.get(clean) || [];
    const isOcc = orders.length > 0;
    const isCln = !isOcc && cleaningTables.has(clean);
    if (filter === 'occupied') return isOcc;
    if (filter === 'cleaning') return isCln;
    if (filter === 'available') return !isOcc && !isCln;
    return true;
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-1.5 sm:p-2.5 overflow-hidden animate-in fade-in duration-150 select-none">
      <div className="bg-card border border-border w-full max-w-[99vw] xl:max-w-[1720px] 2xl:max-w-[1880px] h-[96dvh] max-h-[96dvh] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        
        <header className="border-b border-border bg-card px-4 py-3 shadow-2xs sm:px-6">
          
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <LayoutGrid className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate text-base font-bold tracking-tight text-foreground sm:text-lg">Floor manager</h1>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> Live
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">Main dining floor <span className="mx-1">·</span> Seat guests, track active bills, and keep tables ready.</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Total Tables */}
            <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 font-semibold text-muted-foreground">
              <span className="font-mono text-foreground">{count}</span> Total
            </div>

            {/* Available */}
            <div className="flex items-center gap-1 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 font-semibold text-emerald-700 dark:text-emerald-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span>{totalAvailableTables} Available</span>
            </div>

            {/* Occupied */}
            <div className={`flex items-center gap-1 rounded-lg border px-3 py-2 font-semibold ${
              totalOccupiedTables > 0
                ? 'bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30'
                : 'bg-muted text-muted-foreground border-border'
            }`}>
              <span className={`w-1.5 h-1.5 rounded-full ${totalOccupiedTables > 0 ? 'bg-red-500 animate-pulse' : 'bg-muted-foreground/60'}`} />
              <span>{totalOccupiedTables} Occupied</span>
            </div>

            {/* Cleaning */}
            {totalCleaningTables > 0 && (
              <div className="flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/15 px-3 py-2 font-semibold text-amber-700 dark:text-amber-400">
                <Sparkles className="w-3 h-3 text-amber-500" />
                <span>{totalCleaningTables} Cleaning</span>
              </div>
            )}

            {/* Seated Clients */}
            <div className="flex items-center gap-1 rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-3 py-2 font-semibold text-indigo-700 dark:text-indigo-400">
              <Users className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
              <span>{totalSeatedClients} Seated Client{totalSeatedClients === 1 ? '' : 's'}</span>
            </div>

            {/* Total Active Balance */}
            {totalOccupiedRevenue > 0 && (
              <div className="flex items-center gap-1 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 font-mono text-xs font-black text-emerald-700 dark:text-emerald-400">
                <span>Active: ₹{totalOccupiedRevenue}</span>
              </div>
            )}
            </div>
          </div>

          <div className="mt-3 flex flex-col gap-2 border-t border-border/70 pt-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative min-w-0 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                value={tableSearch}
                onChange={(event) => setTableSearch(event.target.value)}
                placeholder="Find a table..."
                aria-label="Find a table"
                className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
            {/* Filter Toggle */}
            <div className="flex items-center gap-0.5 overflow-x-auto rounded-lg border border-border bg-muted/80 p-1 text-xs">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`min-h-8 rounded-md px-3 font-semibold transition-all cursor-pointer ${
                  filter === 'all'
                    ? 'bg-card text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                All ({count})
              </button>
              <button
                type="button"
                onClick={() => setFilter('occupied')}
                className={`min-h-8 rounded-md px-3 font-semibold transition-all cursor-pointer ${
                  filter === 'occupied'
                    ? 'bg-red-600 text-white shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Occupied ({totalOccupiedTables})
              </button>
              <button
                type="button"
                onClick={() => setFilter('available')}
                className={`min-h-8 rounded-md px-3 font-semibold transition-all cursor-pointer ${
                  filter === 'available'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Available ({totalAvailableTables})
              </button>
              {totalCleaningTables > 0 && (
                <button
                  type="button"
                  onClick={() => setFilter('cleaning')}
                  className={`min-h-8 rounded-md px-3 font-semibold transition-all cursor-pointer ${
                    filter === 'cleaning'
                      ? 'bg-amber-600 text-white shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Cleaning ({totalCleaningTables})
                </button>
              )}
            </div>

            {/* Live Clock with AM/PM */}
            <div className="hidden items-center gap-1 rounded-lg border border-border bg-muted/50 px-3 py-2 font-mono text-xs font-bold text-foreground lg:flex">
              <Clock className="w-3 h-3 text-muted-foreground" />
              <span>{currentTime || 'LIVE'}</span>
            </div>

            {/* Refresh */}
            <button
              type="button"
              disabled={isRefreshing}
              onClick={handleManualRefresh}
              aria-label="Refresh live floor"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-card text-foreground shadow-2xs transition-all hover:bg-muted active:scale-95 disabled:opacity-50"
              title="Refresh live floor"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-primary' : ''}`} />
            </button>

            {/* Close (Esc) */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close floor manager"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground shadow-2xs transition-colors hover:bg-muted hover:text-foreground"
              title="Close (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
            </div>
          </div>
        </header>

        {/* Floating Toast Notification */}
        {toastMessage && (
          <div className="mx-4 mt-2 px-3 py-1 bg-emerald-600 text-white font-bold text-xs rounded-lg shadow-md flex items-center justify-between animate-in slide-in-from-top-1 duration-150 shrink-0">
            <span>{toastMessage}</span>
            <button onClick={() => setToastMessage('')} className="ml-2 opacity-80 hover:opacity-100 cursor-pointer">
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Floor grid */}
        <main
          className={`flex-1 min-h-0 overflow-y-auto bg-muted/20 p-3 sm:p-5 grid content-start gap-3 sm:gap-4 ${
            filteredTables.length <= 6
              ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6'
              : filteredTables.length <= 12
              ? 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6'
              : 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6'
          }`}
        >
          {filteredTables.map((t) => {
            const clean = normalizeTableNumber(t);
            const orders = activeOrdersByTable.get(clean) || [];
            const isOccupied = orders.length > 0;
            const isCleaning = !isOccupied && cleaningTables.has(clean);
            const hasMultipleClients = orders.length > 1;
            const tableTotal = orders.reduce((acc, o) => acc + (Number(o.totalAmount) || 0), 0);
            const totalGuestCount = orders.reduce((acc, o) => acc + (Number(o.guestCount) || Number(o.guests) || 1), 0);
            const isTableClearing = actionLoading === `clear-table-${clean}`;
            const isTableMerging = actionLoading === `merge-table-${clean}`;

            return (
              <div
                key={t}
                className={`min-h-[220px] rounded-xl border flex flex-col justify-between overflow-hidden transition-all duration-150 p-4 ${
                  isOccupied
                    ? 'bg-red-500/[0.04] border-red-500/60 ring-1 ring-red-500/20 shadow-2xs dark:bg-red-950/20 dark:border-red-600/70'
                    : isCleaning
                    ? 'bg-amber-500/[0.05] border-amber-500/60 ring-1 ring-amber-500/20 shadow-2xs dark:bg-amber-950/20 dark:border-amber-600/70'
                    : 'bg-emerald-500/[0.03] border-emerald-500/40 hover:border-emerald-500/70 hover:bg-emerald-500/[0.06] shadow-2xs dark:bg-emerald-950/15 dark:border-emerald-700/40'
                }`}
              >
                {/* 1. TOP SECTION: Table Number, Status Badge & Guest Count */}
                <div className="pb-1.5 border-b border-border/70 flex items-center justify-between gap-1 shrink-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {/* Table Number Pill */}
                    <div
                      className={`w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center font-black font-mono text-xs shadow-2xs shrink-0 ${
                        isOccupied
                          ? 'bg-red-600 text-white shadow-red-500/30'
                          : isCleaning
                          ? 'bg-amber-500 text-white shadow-amber-500/30'
                          : 'bg-emerald-600 text-white shadow-emerald-500/30'
                      }`}
                    >
                      T{clean}
                    </div>

                    {/* Table Label & Status Badge */}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="font-extrabold text-xs text-foreground truncate">Table {clean}</span>
                        <span
                          className={`text-[9px] font-black uppercase px-1.5 py-0.2 rounded border shadow-2xs shrink-0 ${
                            isOccupied
                              ? 'bg-red-600 text-white border-red-700'
                              : isCleaning
                              ? 'bg-amber-500 text-white border-amber-600'
                              : 'bg-emerald-600 text-white border-emerald-700'
                          }`}
                        >
                          {isOccupied ? 'Occupied' : isCleaning ? 'Cleaning' : 'Available'}
                        </span>
                      </div>
                      
                      {/* Secondary Guest / Client Count */}
                      <span className="text-[10px] text-muted-foreground font-semibold block truncate">
                        {isOccupied
                          ? `${orders.length} Client${orders.length > 1 ? 's' : ''} (${totalGuestCount} Guests)`
                          : isCleaning
                          ? 'Sanitizing Table'
                          : 'Clean & Ready'}
                      </span>
                    </div>
                  </div>

                  {/* Top Right Quick Table Actions */}
                  <div className="flex items-center gap-1 shrink-0">
                    {isOccupied ? (
                      <div className="flex items-center gap-1">
                        <span className="font-mono font-black text-xs text-red-600 dark:text-red-400 bg-red-500/10 px-1.5 py-0.5 rounded border border-red-500/20 shrink-0">
                          ₹{tableTotal}
                        </span>
                        <button
                          type="button"
                          disabled={isTableClearing}
                          onClick={() => handleClearTable(clean, orders.length)}
                          className="p-1 hover:bg-red-600 hover:text-white text-red-600 rounded transition-colors cursor-pointer"
                          title={`Settle and vacate entire Table ${clean}`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggleCleaning(clean)}
                        className={`p-1 rounded transition-colors cursor-pointer ${
                          isCleaning
                            ? 'text-amber-600 bg-amber-500/15 hover:bg-amber-500/25'
                            : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                        }`}
                        title={isCleaning ? 'Mark table as Available' : 'Mark table as Cleaning/Sanitizing'}
                      >
                        <Sparkles className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* 2. MIDDLE SECTION: Clients List OR Empty Dining State */}
                <div className="flex-1 min-h-0 py-1 flex flex-col justify-center overflow-hidden">
                  {isOccupied ? (
                    /* MULTIPLE CLIENTS ON SINGLE TABLE: Visually Distinguishable Client Cards */
                    <div
                      className={`h-full min-h-0 flex flex-col justify-center gap-1 overflow-hidden ${
                        orders.length === 1 ? 'space-y-0' : 'space-y-0.5'
                      }`}
                    >
                      {orders.map((ord, idx) => {
                        const clientName = ord.customerName || `Client ${idx + 1}`;
                        const clientTheme = CLIENT_COLOR_PALETTES[idx % CLIENT_COLOR_PALETTES.length];
                        const isClientClearing = actionLoading === `clear-order-${ord.id}`;
                        const itemCount = ord.items?.length || 0;
                        const guestCount = ord.guestCount || ord.guests || 1;
                        const seatedTime = formatSeatedTime(ord.createdAt || ord.timestamp);

                        return (
                          <div
                            key={ord.id}
                            className={`rounded-lg border ${clientTheme.accent} p-1.5 flex items-center justify-between gap-1 shadow-2xs transition-all overflow-hidden`}
                          >
                            {/* Client Identifier & Bill Info */}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1 min-w-0">
                                {/* Client Badge */}
                                <span className={`w-4 h-4 rounded text-[9px] font-mono font-black flex items-center justify-center shrink-0 ${clientTheme.badge}`}>
                                  C{idx + 1}
                                </span>
                                <span className="font-extrabold text-[11px] text-foreground truncate">
                                  {clientName}
                                </span>
                                {ord.invoiceNo && (
                                  <span className="text-[9px] font-mono text-muted-foreground bg-muted px-1 rounded shrink-0">
                                    #{ord.invoiceNo}
                                  </span>
                                )}
                              </div>

                              {/* Guest Count, Items & Individual Bill */}
                              <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-muted-foreground">
                                <span className="font-medium">{guestCount} G</span>
                                <span>&bull;</span>
                                <span>{itemCount} items</span>
                                <span>&bull;</span>
                                <span className="text-muted-foreground/75">{seatedTime}</span>
                                <span>&bull;</span>
                                <span className="font-mono font-extrabold text-foreground">
                                  ₹{ord.totalAmount}
                                </span>
                              </div>
                            </div>

                            {/* Client Quick Action Controls */}
                            <div className="flex items-center gap-0.5 shrink-0">
                              {/* Load in POS Cart */}
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectTableAndClient?.(clean, ord.id, false);
                                  onClose();
                                }}
                                className="px-1.5 py-0.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-[10px] font-bold shadow-2xs transition-all active:scale-95 cursor-pointer"
                                title="Open this client's cart in POS"
                              >
                                Load
                              </button>

                              {/* Settle Bill */}
                              <button
                                type="button"
                                disabled={isClientClearing}
                                onClick={() => handleClearClient(ord, clean)}
                                className="px-1.5 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold transition-all active:scale-95 cursor-pointer disabled:opacity-50 shadow-2xs"
                                title="Settle individual client bill"
                              >
                                {isClientClearing ? '...' : 'Settle'}
                              </button>

                              {/* Transfer */}
                              <button
                                type="button"
                                onClick={() => {
                                  setActionModalConfig({
                                    type: 'transfer',
                                    tableNumber: clean,
                                    orders: [ord],
                                    title: `Transfer ${clientName} to Another Table`,
                                  });
                                }}
                                className="p-1 hover:bg-muted text-muted-foreground hover:text-blue-600 rounded transition-colors cursor-pointer"
                                title="Transfer client seat to another table"
                              >
                                <ArrowRightLeft className="w-2.5 h-2.5" />
                              </button>

                              {/* Rename */}
                              <button
                                type="button"
                                onClick={() => {
                                  setActionModalConfig({
                                    type: 'rename',
                                    tableNumber: clean,
                                    orders: [ord],
                                    title: `Rename Client (${clientName})`,
                                  });
                                }}
                                className="p-1 hover:bg-muted text-muted-foreground hover:text-purple-600 rounded transition-colors cursor-pointer"
                                title="Rename client"
                              >
                                <Edit3 className="w-2.5 h-2.5" />
                              </button>

                              {/* Cancel */}
                              <button
                                type="button"
                                disabled={actionLoading === `cancel-client-${ord.id}`}
                                onClick={() => handleCancelClient(ord, clean)}
                                className="p-1 hover:bg-rose-500/20 text-muted-foreground hover:text-rose-600 rounded transition-colors cursor-pointer"
                                title="Void client order"
                              >
                                <X className="w-2.5 h-2.5 text-rose-500" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : isCleaning ? (
                    /* CLEANING STATE */
                    <div
                      onClick={() => markTableReady(clean)}
                      className="h-full flex flex-col items-center justify-center text-center cursor-pointer group"
                      title="Click to mark Clean & Ready"
                    >
                      <div className="w-8 h-8 rounded-full bg-amber-500/15 flex items-center justify-center mb-1 group-hover:scale-110 transition-transform">
                        <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      </div>
                      <span className="text-xs font-bold text-amber-700 dark:text-amber-300">Sanitizing Table</span>
                      <span className="text-[10px] text-muted-foreground">Click to mark ready</span>
                    </div>
                  ) : (
                    /* AVAILABLE CLEAN TABLE */
                    <div
                      onClick={() => {
                        onSelectTableAndClient?.(clean, undefined, true, 'Client 1');
                        onClose();
                      }}
                      className="h-full flex flex-col items-center justify-center text-center cursor-pointer group"
                      title={`Click to seat Client 1 at Table ${clean}`}
                    >
                      <div className="w-8 h-8 rounded-full bg-emerald-500/15 flex items-center justify-center mb-1 group-hover:scale-110 transition-transform">
                        <UtensilsCrossed className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      </div>
                      <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">Clean & Ready</span>
                      <span className="text-[10px] text-muted-foreground">Click to seat guests</span>
                    </div>
                  )}
                </div>

                {/* 3. BOTTOM SECTION: Quick Action Buttons */}
                <div className="pt-1.5 border-t border-border/70 flex items-center justify-between gap-1 shrink-0">
                  {isOccupied ? (
                    <>
                      {/* Add Another Client to Table */}
                      <button
                        type="button"
                        onClick={() => {
                          const nextClientName = `Client ${orders.length + 1}`;
                          onSelectTableAndClient?.(clean, undefined, true, nextClientName);
                          onClose();
                        }}
                        className="flex-1 py-1 px-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 shadow-2xs transition-all active:scale-95 cursor-pointer shrink-0"
                        title={`Seat another independent client at Table ${clean}`}
                      >
                        <Plus className="w-3 h-3" />
                        <span>+ Add Client {orders.length + 1}</span>
                      </button>

                      {/* Multi-Client Combined Settle */}
                      {hasMultipleClients && (
                        <button
                          type="button"
                          onClick={() => {
                            setActionModalConfig({
                              type: 'settle',
                              tableNumber: clean,
                              orders,
                              title: `Settle Entire Table ${clean} (${orders.length} Clients - ₹${tableTotal})`,
                            });
                          }}
                          className="py-1 px-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold transition-all active:scale-95 cursor-pointer flex items-center gap-1 shadow-2xs shrink-0"
                          title="Settle all client bills on this table in one go"
                        >
                          <Banknote className="w-3 h-3" />
                          <span>Settle All (₹{tableTotal})</span>
                        </button>
                      )}

                      {/* 1-Click Merge Bills */}
                      {hasMultipleClients && (
                        <button
                          type="button"
                          disabled={isTableMerging}
                          onClick={() => handleMergeTable(clean)}
                          className="p-1 bg-purple-600/15 hover:bg-purple-600/25 text-purple-700 dark:text-purple-300 border border-purple-500/30 rounded-lg text-[10px] font-bold transition-all active:scale-95 cursor-pointer disabled:opacity-50 shrink-0"
                          title="Merge all client orders on this table into one unified bill"
                        >
                          <Zap className="w-3 h-3" />
                        </button>
                      )}
                    </>
                  ) : isCleaning ? (
                    <button
                      type="button"
                      onClick={() => markTableReady(clean)}
                      className="w-full py-1 px-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1 shadow-2xs transition-all active:scale-95 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Mark Table Ready</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTableAndClient?.(clean, undefined, true, 'Client 1');
                        onClose();
                      }}
                      className="w-full py-1 px-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1 shadow-2xs transition-all active:scale-95 cursor-pointer"
                      title={`Seat client at Table ${clean}`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+ Seat Client at T{clean}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </main>

        {/* COMPACT BOTTOM STATUS BAR: Quick tips & keyboard ergonomics */}
        <footer className="h-8 px-4 border-t border-border bg-muted/20 flex items-center justify-between gap-2 shrink-0 text-xs">
          <span className="text-[11px] text-muted-foreground truncate">
            <strong>Floor controls:</strong> Select an available table to seat a guest &bull; Tables support multiple client bills &bull; Press <kbd className="px-1 py-0.2 bg-muted border border-border rounded font-mono text-[10px]">ESC</kbd> to exit.
          </span>
          <button
            onClick={onClose}
            className="px-2.5 py-0.5 bg-card hover:bg-muted text-foreground border border-border rounded-md text-xs font-bold transition-all cursor-pointer shrink-0 shadow-2xs"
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
