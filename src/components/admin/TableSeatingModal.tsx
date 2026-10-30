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

export default function TableSeatingModal({
  isOpen,
  onClose,
  tableCount = 10,
  liveOrders,
  onRefreshOrders,
  onSelectTableAndClient,
}: TableSeatingModalProps) {
  const [filter, setFilter] = useState<'all' | 'occupied' | 'available'>('all');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string>('');
  const [currentTime, setCurrentTime] = useState<string>('');
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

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

    // Immediately trigger fresh sync when opened
    if (onRefreshOrders) {
      onRefreshOrders();
      setLastUpdated(new Date());
    }

    // Live clock ticker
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

    // Live polling every 2.5s to ensure realtime data
    const pollTimer = setInterval(() => {
      if (onRefreshOrders) {
        onRefreshOrders();
        setLastUpdated(new Date());
      }
    }, 2500);

    // BroadcastChannel listener for immediate reaction to POS orders / updates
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

    // Keyboard shortcut to close on Escape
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

  // Helper to determine if order is active and keeps a table occupied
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

  // Group active orders by normalized table number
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

  // KPI stats
  const totalOccupiedTables = useMemo(() => {
    let occ = 0;
    tableNumbers.forEach((t) => {
      const clean = normalizeTableNumber(t);
      const orders = activeOrdersByTable.get(clean) || [];
      if (orders.length > 0) occ++;
    });
    return occ;
  }, [tableNumbers, activeOrdersByTable]);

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

  if (!isOpen) return null;

  // Handler: Clear an individual client order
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

  // Handler: Clear an entire table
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

  // Handler: Merge bills on a table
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

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-3 overflow-hidden animate-in fade-in duration-200">
      <div className="bg-card border border-border w-full max-w-[98vw] xl:max-w-[1560px] h-[94vh] max-h-[94vh] rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col">
        
        {/* Consolidated Command Header: Title + KPIs + Filter Tabs + Clock + Actions */}
        <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-border bg-gradient-to-r from-card via-card/95 to-card flex flex-col md:flex-row md:items-center justify-between gap-2.5 shrink-0 shadow-2xs">
          {/* Left: Title & Realtime Floor Indicator */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/25 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 shadow-2xs">
              <Users className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-black text-foreground tracking-tight truncate">
                  Table Seating & Floor Manager
                </h2>
                <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 flex items-center gap-1 shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Live Floor
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground hidden sm:block truncate">
                Full dining room floor plan &bull; Instant 1-click seating & separate bill settlement
              </p>
            </div>
          </div>

          {/* Center: Live KPI Summary Chips */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap text-xs">
            {/* Available */}
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 font-bold text-[11px] shadow-2xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>{count - totalOccupiedTables} Available</span>
            </div>

            {/* Booked / Occupied */}
            <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-bold text-[11px] shadow-2xs transition-all ${
              totalOccupiedTables > 0 
                ? 'bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30 ring-1 ring-red-500/20 font-extrabold' 
                : 'bg-muted text-muted-foreground border-border'
            }`}>
              <span className={`w-2 h-2 rounded-full ${totalOccupiedTables > 0 ? 'bg-red-500 animate-pulse' : 'bg-muted-foreground/60'}`} />
              <span>{totalOccupiedTables} {totalOccupiedTables === 1 ? 'Table' : 'Tables'} Booked</span>
            </div>

            {/* Seated Clients */}
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20 font-bold text-[11px] shadow-2xs">
              <Users className="w-3 h-3 text-blue-600 dark:text-blue-400" />
              <span>{totalSeatedClients} Seated Client{totalSeatedClients === 1 ? '' : 's'}</span>
            </div>

            {/* Active Running Total */}
            {totalOccupiedRevenue > 0 && (
              <div className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/25 font-mono font-black text-[11px] shadow-2xs">
                <span>Active: ₹{totalOccupiedRevenue}</span>
              </div>
            )}
          </div>

          {/* Right: Filter tabs + Live Clock + Refresh + Close */}
          <div className="flex items-center gap-1.5 sm:gap-2 self-end md:self-center shrink-0">
            {/* Filter Tabs */}
            <div className="flex items-center gap-0.5 bg-muted/80 p-0.5 rounded-lg border border-border text-[11px]">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`px-2.5 py-1 rounded-md font-bold transition-all cursor-pointer ${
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
                className={`px-2.5 py-1 rounded-md font-bold transition-all cursor-pointer ${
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
                className={`px-2.5 py-1 rounded-md font-bold transition-all cursor-pointer ${
                  filter === 'available'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Available ({count - totalOccupiedTables})
              </button>
            </div>

            {/* Live Clock */}
            <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 bg-muted/60 border border-border text-foreground rounded-lg font-mono text-[11px] font-bold shadow-2xs">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>{currentTime || 'LIVE'}</span>
            </div>

            {/* Manual Refresh */}
            <button
              type="button"
              disabled={isRefreshing}
              onClick={handleManualRefresh}
              className="p-1.5 bg-muted hover:bg-muted/80 text-foreground border border-border rounded-lg transition-all cursor-pointer active:scale-95 disabled:opacity-50 shadow-2xs"
              title="Force refresh live floor data"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-blue-600' : ''}`} />
            </button>

            {/* Close Modal */}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground rounded-lg transition-colors cursor-pointer shadow-2xs"
              title="Close (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Floating Toast Notification */}
        {toastMessage && (
          <div className="mx-4 mt-2 px-3.5 py-1.5 bg-emerald-600 text-white font-bold text-xs rounded-xl shadow-lg flex items-center justify-between animate-in slide-in-from-top-2 duration-150 shrink-0">
            <span>{toastMessage}</span>
            <button onClick={() => setToastMessage('')} className="ml-2 opacity-80 hover:opacity-100 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Comprehensive Floor Grid: 6 Columns on Desktop Fits All 12 Tables in 2 Rows Without Scrolling */}
        <div className="p-2.5 sm:p-4 overflow-y-auto flex-1 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2 sm:gap-2.5">
          {tableNumbers
            .filter((t) => {
              const clean = normalizeTableNumber(t);
              const orders = activeOrdersByTable.get(clean) || [];
              const isOcc = orders.length > 0;
              if (filter === 'occupied') return isOcc;
              if (filter === 'available') return !isOcc;
              return true;
            })
            .map((t) => {
              const clean = normalizeTableNumber(t);
              const orders = activeOrdersByTable.get(clean) || [];
              const isOccupied = orders.length > 0;
              const hasMultipleClients = orders.length > 1;
              const tableTotal = orders.reduce((acc, o) => acc + (Number(o.totalAmount) || 0), 0);
              const isTableClearing = actionLoading === `clear-table-${clean}`;
              const isTableMerging = actionLoading === `merge-table-${clean}`;

              return (
                <div
                  key={t}
                  className={`rounded-xl sm:rounded-2xl border p-2 sm:p-2.5 flex flex-col justify-between transition-all select-none ${
                    isOccupied
                      ? 'bg-red-500/[0.06] border-red-500/80 shadow-xs dark:bg-red-950/25 dark:border-red-600 ring-1 ring-red-500/30'
                      : 'bg-emerald-500/[0.03] border-emerald-500/30 shadow-2xs dark:bg-emerald-950/15 dark:border-emerald-700/30 hover:border-emerald-500/60 hover:bg-emerald-500/[0.06]'
                  }`}
                >
                  {/* Top Header of Table Card */}
                  <div>
                    <div className="flex items-center justify-between pb-1.5 border-b border-border/70 gap-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {/* Table Number Pill */}
                        <div
                          className={`w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center font-black font-mono text-xs shadow-2xs shrink-0 ${
                            isOccupied
                              ? 'bg-red-600 text-white shadow-red-500/30'
                              : 'bg-emerald-600 text-white shadow-emerald-500/30'
                          }`}
                        >
                          T{clean}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <span className="font-black text-xs text-foreground truncate">T{clean}</span>
                            <span
                              className={`text-[9px] font-extrabold px-1.5 py-0.2 rounded border shadow-2xs shrink-0 ${
                                isOccupied
                                  ? 'bg-red-600 text-white border-red-700'
                                  : 'bg-emerald-600 text-white border-emerald-700'
                              }`}
                            >
                              {isOccupied ? 'Booked' : 'Available'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Clear Table button if occupied */}
                      {isOccupied && (
                        <button
                          type="button"
                          disabled={isTableClearing}
                          onClick={() => handleClearTable(clean, orders.length)}
                          className="px-1.5 py-0.5 bg-red-600/10 hover:bg-red-600 text-red-600 hover:text-white border border-red-500/30 rounded text-[10px] font-bold transition-all cursor-pointer flex items-center gap-1 shrink-0"
                          title={`Vacate and settle entire T${clean}`}
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                          <span>{isTableClearing ? '...' : 'Clear'}</span>
                        </button>
                      )}
                    </div>

                    {/* Table Card Body */}
                    {isOccupied ? (
                      /* Occupied Clients / Dining Tabs */
                      <div className="mt-1.5 space-y-1 max-h-[140px] overflow-y-auto scrollbar-thin pr-0.5">
                        {orders.map((ord, idx) => {
                          const clientName = ord.customerName || `Client ${idx + 1}`;
                          const isClientClearing = actionLoading === `clear-order-${ord.id}`;

                          return (
                            <div
                              key={ord.id}
                              className="p-1.5 rounded-lg border border-red-500/20 bg-card/90 hover:bg-card transition-all flex items-center justify-between gap-1 shadow-2xs"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1">
                                  <span className="font-extrabold text-[11px] text-foreground truncate">
                                    {clientName}
                                  </span>
                                  {ord.invoiceNo && (
                                    <span className="text-[9px] font-mono font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 px-1 rounded shrink-0">
                                      #{ord.invoiceNo}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 mt-0.5 text-[10px] text-muted-foreground">
                                  <span>{ord.items?.length || 0} items</span>
                                  <span>&bull;</span>
                                  <span className="font-mono font-bold text-foreground">
                                    ₹{ord.totalAmount}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-0.5 shrink-0">
                                {/* Load into POS Cart */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectTableAndClient?.(clean, ord.id, false);
                                    onClose();
                                  }}
                                  className="px-1.5 py-0.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-[10px] font-bold shadow-2xs transition-all active:scale-95 cursor-pointer"
                                  title="Load this client's cart in POS"
                                >
                                  Load
                                </button>

                                {/* Settle Bill */}
                                <button
                                  type="button"
                                  disabled={isClientClearing}
                                  onClick={() => handleClearClient(ord, clean)}
                                  className="px-1.5 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold transition-all active:scale-95 cursor-pointer disabled:opacity-50 shadow-2xs"
                                  title="Settle this client bill"
                                >
                                  {isClientClearing ? '...' : 'Settle'}
                                </button>

                                {/* Transfer Table */}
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
                                  title="Transfer client to another table"
                                >
                                  <ArrowRightLeft className="w-2.5 h-2.5" />
                                </button>

                                {/* Rename Client */}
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
                                  title="Rename this client"
                                >
                                  <Edit3 className="w-2.5 h-2.5" />
                                </button>

                                {/* Cancel / Void */}
                                <button
                                  type="button"
                                  disabled={actionLoading === `cancel-client-${ord.id}`}
                                  onClick={() => handleCancelClient(ord, clean)}
                                  className="p-1 hover:bg-rose-500/20 text-muted-foreground hover:text-rose-600 rounded transition-colors cursor-pointer"
                                  title="Cancel client order"
                                >
                                  <X className="w-2.5 h-2.5 text-rose-500" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      /* Available Empty Table - Clean, Non-Repetitive, 1-Click Interactive */
                      <div
                        onClick={() => {
                          onSelectTableAndClient?.(clean, undefined, true, 'Client 1');
                          onClose();
                        }}
                        className="py-3 sm:py-4 flex flex-col items-center justify-center text-center cursor-pointer group"
                        title={`Click to seat Client 1 at Table ${clean}`}
                      >
                        <div className="w-8 h-8 rounded-full bg-emerald-500/10 flex items-center justify-center mb-1 group-hover:scale-110 group-hover:bg-emerald-500/20 transition-all">
                          <UtensilsCrossed className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        </div>
                        <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">Clean & Ready</span>
                        <span className="text-[10px] text-muted-foreground">Click to seat guests</span>
                      </div>
                    )}
                  </div>

                  {/* Card Bottom Actions */}
                  <div className="mt-1.5 pt-1.5 border-t border-border/70 flex items-center justify-between gap-1 flex-wrap">
                    {isOccupied ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const nextClientName = `Client ${orders.length + 1}`;
                            onSelectTableAndClient?.(clean, undefined, true, nextClientName);
                            onClose();
                          }}
                          className="flex-1 py-1 px-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 shadow-2xs transition-all active:scale-95 cursor-pointer shrink-0"
                          title={`Seat another client at T${clean}`}
                        >
                          <Plus className="w-3 h-3" />
                          <span>+ Add Client</span>
                        </button>

                        {hasMultipleClients && (
                          <button
                            type="button"
                            onClick={() => {
                              setActionModalConfig({
                                type: 'settle',
                                tableNumber: clean,
                                orders,
                                title: `Settle T${clean} (${orders.length} Clients Together)`,
                              });
                            }}
                            className="py-1 px-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold transition-all active:scale-95 cursor-pointer flex items-center gap-1 shadow-2xs shrink-0"
                            title="Settle all client bills together"
                          >
                            <Banknote className="w-3 h-3" />
                            <span>Settle All</span>
                          </button>
                        )}

                        {hasMultipleClients && (
                          <button
                            type="button"
                            disabled={isTableMerging}
                            onClick={() => handleMergeTable(clean)}
                            className="py-1 px-1.5 bg-purple-600/15 hover:bg-purple-600/25 text-purple-700 dark:text-purple-300 border border-purple-500/30 rounded-lg text-[10px] font-bold transition-all active:scale-95 cursor-pointer disabled:opacity-50 shrink-0"
                            title="Merge all client bills into one"
                          >
                            <Zap className="w-3 h-3" />
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectTableAndClient?.(clean, undefined, true, 'Client 1');
                          onClose();
                        }}
                        className="w-full py-1 px-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 shadow-2xs transition-all active:scale-95 cursor-pointer"
                        title={`Seat client at T${clean}`}
                      >
                        <Plus className="w-3 h-3" />
                        <span>Seat Client at T{clean}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
        </div>

        {/* Streamlined Modal Footer */}
        <div className="px-4 py-2 border-t border-border bg-muted/20 flex items-center justify-between gap-3 shrink-0 text-xs">
          <span className="text-[11px] text-muted-foreground truncate">
            💡 <strong>Floor Controls:</strong> Click any available table to seat instantly &bull; Booked tables show active bills with 1-click Load, Settle, Transfer or Void.
          </span>
          <button
            onClick={onClose}
            className="px-3 py-1 bg-card hover:bg-muted text-foreground border border-border rounded-lg text-xs font-bold transition-all cursor-pointer shrink-0 shadow-2xs"
          >
            Close (Esc)
          </button>
        </div>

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
