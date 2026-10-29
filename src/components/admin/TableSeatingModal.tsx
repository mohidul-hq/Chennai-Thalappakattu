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

    return () => {
      clearInterval(clockTimer);
      clearInterval(pollTimer);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
    };
  }, [isOpen, onRefreshOrders]);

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
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-card border border-border w-full max-w-5xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Header Console */}
        <div className="p-4 sm:p-5 border-b border-border bg-gradient-to-r from-card via-card/95 to-card flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0 shadow-xs">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-foreground tracking-tight">
                  Table Seating & Client Manager
                </h2>
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                  Live Operations
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Seat multiple clients per table, manage active dining tabs, and clear tables with 1 click
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-center">
            {/* Live Status Pill with pulsing dot and ticking clock */}
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 rounded-xl font-mono text-xs font-bold shadow-2xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <span className="tracking-tight font-black">LIVE {currentTime || 'SYNCING...'}</span>
            </div>

            {/* Manual Refresh Button */}
            <button
              type="button"
              disabled={isRefreshing}
              onClick={handleManualRefresh}
              className="px-2.5 py-1.5 bg-muted/80 hover:bg-muted text-foreground border border-border rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 disabled:opacity-50 shadow-2xs"
              title="Force refresh live orders from database"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-blue-600' : ''}`} />
              <span className="hidden sm:inline">{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>

            {/* Close Button */}
            <button
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title="Close Manager"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Telemetry Stats Bar & Filter Controls */}
        <div className="px-4 sm:px-6 py-2.5 bg-muted/30 border-b border-border/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {/* Quick Metrics */}
          <div className="flex items-center gap-2 sm:gap-4 flex-wrap text-xs">
            <div className="flex items-center gap-1.5 font-bold text-emerald-600 dark:text-emerald-400">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>{count - totalOccupiedTables} Available</span>
            </div>
            <span className="text-muted-foreground/50">&bull;</span>
            <div className="flex items-center gap-1.5 font-bold text-red-600 dark:text-red-400">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              <span>{totalOccupiedTables} Tables Booked</span>
            </div>
            <span className="text-muted-foreground/50">&bull;</span>
            <div className="flex items-center gap-1.5 font-bold text-blue-600 dark:text-blue-400">
              <Users className="w-3.5 h-3.5" />
              <span>{totalSeatedClients} Seated Client(s)</span>
            </div>
            {totalOccupiedRevenue > 0 && (
              <>
                <span className="text-muted-foreground/50">&bull;</span>
                <span className="font-mono font-black text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/20">
                  Total Active: ₹{totalOccupiedRevenue}
                </span>
              </>
            )}
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1 bg-muted/80 p-0.5 rounded-xl border border-border">
            <button
              onClick={() => setFilter('all')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                filter === 'all'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              All ({count})
            </button>
            <button
              onClick={() => setFilter('occupied')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                filter === 'occupied'
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Occupied ({totalOccupiedTables})
            </button>
            <button
              onClick={() => setFilter('available')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                filter === 'available'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Available ({count - totalOccupiedTables})
            </button>
          </div>
        </div>

        {/* Floating Toast inside modal */}
        {toastMessage && (
          <div className="mx-6 mt-3 px-4 py-2 bg-emerald-600 text-white font-bold text-xs rounded-xl shadow-lg flex items-center justify-between animate-in slide-in-from-top-2 duration-150">
            <span>{toastMessage}</span>
            <button onClick={() => setToastMessage('')} className="ml-2 opacity-80 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Scrollable Tables Grid */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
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
                  className={`rounded-2xl border p-4 flex flex-col justify-between transition-all ${
                    isOccupied
                      ? 'bg-red-500/[0.05] border-red-500 shadow-sm dark:bg-red-950/25 dark:border-red-600 ring-1 ring-red-500/20'
                      : 'bg-emerald-500/[0.03] border-emerald-500/30 shadow-2xs dark:bg-emerald-950/15 dark:border-emerald-700/30 hover:border-emerald-500/50'
                  }`}
                >
                  {/* Top Table Card Bar */}
                  <div>
                    <div className="flex items-center justify-between pb-3 border-b border-border/70">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center font-black font-mono text-base shadow-sm ${
                            isOccupied
                              ? 'bg-red-600 text-white shadow-red-500/20'
                              : 'bg-emerald-600 text-white shadow-emerald-500/20'
                          }`}
                        >
                          T{clean}
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-black text-sm text-foreground">T{clean}</span>
                            <span
                              className={`text-[11px] font-extrabold px-2 py-0.5 rounded-lg border shadow-2xs ${
                                isOccupied
                                  ? 'bg-red-600 text-white border-red-700'
                                  : 'bg-emerald-600 text-white border-emerald-700'
                              }`}
                            >
                              {isOccupied ? `Booked (₹${tableTotal})` : 'Available'}
                            </span>
                          </div>
                          <span className="text-[11px] text-muted-foreground font-medium">
                            {isOccupied
                              ? `${orders.length} Active Client${orders.length > 1 ? 's' : ''} · ₹${tableTotal}`
                              : 'Table Clean & Empty'}
                          </span>
                        </div>
                      </div>

                      {/* Clear Table button if occupied */}
                      {isOccupied && (
                        <button
                          type="button"
                          disabled={isTableClearing}
                          onClick={() => handleClearTable(clean, orders.length)}
                          className="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white border border-red-700 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 active:scale-95 disabled:opacity-50 shadow-2xs"
                          title={`Vacate and clear entire T${clean}`}
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{isTableClearing ? 'Clearing...' : 'Clear Table'}</span>
                        </button>
                      )}
                    </div>

                    {/* Client List on this table */}
                    {isOccupied ? (
                      <div className="mt-3 space-y-2">
                        {orders.map((ord, idx) => {
                          const clientName = ord.customerName || `Client ${idx + 1}`;
                          const isClientClearing = actionLoading === `clear-order-${ord.id}`;

                          return (
                            <div
                              key={ord.id}
                              className="p-2.5 rounded-xl border border-red-500/20 bg-background/90 hover:bg-background transition-all flex items-center justify-between gap-2 shadow-2xs"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-extrabold text-xs text-foreground truncate">
                                    {clientName}
                                  </span>
                                  <span
                                    className="text-[10px] font-mono font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-1.5 py-0.5 rounded shadow-2xs"
                                    title={`Order ID: ${ord.id}`}
                                  >
                                    ORD: {ord.id.length > 18 ? ord.id.slice(0, 16) + '…' : ord.id}
                                  </span>
                                  {ord.invoiceNo && (
                                    <span className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 rounded shadow-2xs">
                                      Inv: #{ord.invoiceNo}
                                    </span>
                                  )}
                                  {ord.status && (
                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                                      {ord.status}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 mt-1 text-[11px] text-muted-foreground">
                                  <span>{ord.items?.length || 0} items</span>
                                  <span>&bull;</span>
                                  <span className="font-mono font-bold text-foreground">
                                    ₹{ord.totalAmount}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {/* Load in POS */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectTableAndClient?.(clean, ord.id, false);
                                    onClose();
                                  }}
                                  className="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[10px] font-bold shadow-2xs transition-all active:scale-95 cursor-pointer flex items-center gap-1"
                                  title="Load this client's cart in POS"
                                >
                                  <span>Load</span>
                                </button>

                                {/* Rename this client */}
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
                                  className="p-1 bg-muted hover:bg-purple-500/20 text-muted-foreground hover:text-purple-600 rounded-lg text-[10px] font-bold transition-all active:scale-95 cursor-pointer"
                                  title="Rename this client"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>

                                {/* Transfer this client */}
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
                                  className="p-1 bg-muted hover:bg-blue-500/20 text-muted-foreground hover:text-blue-600 rounded-lg text-[10px] font-bold transition-all active:scale-95 cursor-pointer"
                                  title="Transfer client to another table"
                                >
                                  <ArrowRightLeft className="w-3 h-3" />
                                </button>

                                {/* Clear / Settle this client */}
                                <button
                                  type="button"
                                  disabled={isClientClearing}
                                  onClick={() => handleClearClient(ord, clean)}
                                  className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold transition-all active:scale-95 cursor-pointer disabled:opacity-50 shadow-2xs"
                                  title="Settle this client bill"
                                >
                                  {isClientClearing ? '...' : 'Settle'}
                                </button>

                                {/* Cancel / Void this client */}
                                <button
                                  type="button"
                                  disabled={actionLoading === `cancel-client-${ord.id}`}
                                  onClick={() => handleCancelClient(ord, clean)}
                                  className="p-1 bg-muted hover:bg-rose-500/20 text-muted-foreground hover:text-rose-600 rounded-lg text-[10px] font-bold transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                                  title="Cancel client order (Sends VOID ticket to kitchen)"
                                >
                                  <X className="w-3 h-3 text-rose-500" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="py-6 flex flex-col items-center justify-center text-center text-muted-foreground">
                        <UtensilsCrossed className="w-6 h-6 text-emerald-600/40 mb-1" />
                        <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">T{clean} Available</span>
                        <span className="text-[11px] text-muted-foreground">Clean & ready for new guests</span>
                      </div>
                    )}
                  </div>

                  {/* Card Bottom Actions */}
                  <div className="mt-4 pt-3 border-t border-border/70 flex items-center justify-between gap-2 flex-wrap">
                    {isOccupied ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const nextClientName = `Client ${orders.length + 1}`;
                            onSelectTableAndClient?.(clean, undefined, true, nextClientName);
                            onClose();
                          }}
                          className="flex-1 py-1.5 px-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-2xs transition-all active:scale-95 cursor-pointer shrink-0"
                          title={`Seat another client at T${clean}`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>+ Add Client {orders.length + 1}</span>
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
                            className="py-1.5 px-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all active:scale-95 cursor-pointer flex items-center gap-1 shadow-2xs shrink-0"
                            title="Settle all client bills together with Cash/UPI/Card/Split"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            <span>Settle All</span>
                          </button>
                        )}

                        {hasMultipleClients && (
                          <button
                            type="button"
                            disabled={isTableMerging}
                            onClick={() => handleMergeTable(clean)}
                            className="py-1.5 px-2 bg-purple-600/15 hover:bg-purple-600/25 text-purple-700 dark:text-purple-300 border border-purple-500/30 rounded-xl text-xs font-bold transition-all active:scale-95 cursor-pointer disabled:opacity-50 shrink-0"
                            title="Merge all client bills on this table into one"
                          >
                            <Zap className="w-3.5 h-3.5" />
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
                        className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-all active:scale-95 cursor-pointer"
                        title={`Seat client at T${clean}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Seat Client at T{clean}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
        </div>

        {/* Modal Footer */}
        <div className="p-3 sm:p-4 border-t border-border bg-muted/20 flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-muted-foreground">
            💡 <strong>Tip:</strong> Multiple clients can order separately on the same table. Settle them individually, transfer seats, rename tabs, or settle all together.
          </span>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-card hover:bg-muted text-foreground border border-border rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 shadow-2xs"
          >
            Close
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
