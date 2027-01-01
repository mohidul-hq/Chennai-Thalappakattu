'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  Trash2,
  Zap,
  RotateCcw,
  ArrowRightLeft,
  Edit3,
  Clock,
  CheckCircle2,
  Receipt,
  Search,
  Printer,
  User,
  UserPlus,
  QrCode,
  Split,
} from 'lucide-react';
import {
  clearClientOrder,
  mergeTableOrders,
  transferTableOrder,
  updateOrderCustomerInfo,
  settleMultipleOrders,
  updateOrderStatus,
  recordOrderPrint,
} from '@/app/actions';
import { PaymentMethod } from '@/lib/printer/types';
import { PrinterService } from '@/lib/printer/PrinterService';
import { markBillAsPrinted } from '@/lib/printer/printerStorage';
import {
  isElectronDesktop,
  settleOrderInSqlite,
  getSqliteTableSeats,
  releaseSqliteTableSeat,
} from '@/lib/electronSqlite';
import { offlineSyncEngine } from '@/lib/offline/offlineSync';
import { tombstoneOrderIds } from '@/lib/operational/operationalStore';
import MultiClientActionModal, { ActionModalType } from '@/components/admin/MultiClientActionModal';
import CancelOrderModal from '@/components/admin/CancelOrderModal';
import TableQrModal from '@/components/admin/TableQrModal';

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
  isPageMode?: boolean;
}

export default function TableSeatingModal({
  isOpen,
  onClose,
  tableCount = 12,
  liveOrders,
  onRefreshOrders,
  onSelectTableAndClient,
  settings: propSettings,
  isPageMode = false,
}: TableSeatingModalProps) {
  const [filter, setFilter] = useState<'all' | 'occupied' | 'available' | 'cleaning' | 'multi'>('all');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string>('');
  const [nowMs, setNowMs] = useState<number>(0);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [tableSearch, setTableSearch] = useState('');
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [selectedOrderPerTable, setSelectedOrderPerTable] = useState<Record<string, string>>({});
  const [openMenuTableId, setOpenMenuTableId] = useState<string | null>(null);
  const [localSettings] = useState<any>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('hotel_pos_settings');
        return stored ? JSON.parse(stored) : null;
      } catch {
        return null;
      }
    }
    return null;
  });
  const settings = propSettings || localSettings;
  const [isTableQrModalOpen, setIsTableQrModalOpen] = useState(false);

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
    showToast(`Table T${clean} is now Clean & Ready for service`);
  };

  // Manual refresh handler
  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      if (onRefreshOrders) {
        await onRefreshOrders();
      }
      setNowMs(Date.now());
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
    }

    const updateTime = () => {
      setNowMs(Date.now());
    };
    updateTime();
    const clockTimer = setInterval(updateTime, 2000);

    const pollTimer = setInterval(() => {
      if (onRefreshOrders) {
        onRefreshOrders();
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
              setNowMs(Date.now());
            }
          }
        };
      }
    } catch {}

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !actionModalConfig && !cancellingOrderData && !isTableQrModalOpen) {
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
  }, [isOpen, onRefreshOrders, actionModalConfig, cancellingOrderData, isTableQrModalOpen, onClose]);

  const count = Math.max(1, Number(tableCount) || 12);
  const tableNumbers = useMemo(() => {
    return Array.from({ length: count }, (_, i) => (i + 1).toString());
  }, [count]);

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

  const multiBillTablesCount = useMemo(() => {
    let multi = 0;
    tableNumbers.forEach((t) => {
      const clean = normalizeTableNumber(t);
      const orders = activeOrdersByTable.get(clean) || [];
      if (orders.length > 1) multi++;
    });
    return multi;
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
    const current = nowMs || time;
    const diffMinutes = Math.floor((current - time) / 60000);
    if (diffMinutes < 1) return 'Just now';
    if (diffMinutes < 60) return `${diffMinutes}m`;
    const hours = Math.floor(diffMinutes / 60);
    const mins = diffMinutes % 60;
    return `${hours}h ${mins}m`;
  };

  const formatClockTime = (timestamp?: number | string | Date): string => {
    if (!timestamp) return 'Just now';
    const d = new Date(timestamp);
    if (isNaN(d.getTime())) return 'Just now';
    return d.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  };

  // Direct print bill handler with automatic settlement matching POS logic
  const handleDirectPrintBill = async (order: any, tableNum: string) => {
    if (!order) return;
    const cleanT = normalizeTableNumber(tableNum);
    setActionLoading(`print-${order.id}`);
    try {
      showToast(`Settling & printing bill for Table T${cleanT}...`);
      const paymentMode = (order.paymentMode && String(order.paymentMode).toLowerCase() !== 'pending' ? order.paymentMode : 'Cash') as any;
      const settledAtTs = Date.now();
      const isElectron = isElectronDesktop();

      // 1. Durable settlement commit FIRST (SQLite-first on Electron, server action on web)
      if (isElectron) {
        const res = await settleOrderInSqlite({
          orderId: order.id,
          paymentMode,
          updatedData: { totalAmount: Number(order.totalAmount || 0) },
        });
        if (!res?.ok) throw new Error('SQLite settlement failed');
      } else {
        const settleRes: any = await clearClientOrder(order.id, paymentMode);
        if (!settleRes?.success) throw new Error(settleRes?.error || 'Failed to settle order');
      }

      // 2. Independent thermal print dispatch (printer failure never blocks settlement)
      const restaurantDetails = {
        name: settings?.restaurantName || 'Chennai Thalappakattu',
        address: settings?.address,
        phone: settings?.phone,
        gstin: settings?.gstin,
        fssai: settings?.fssai,
      };
      const printConfig = {
        ...settings?.printer,
        windowsPrinterName: settings?.printer?.frontDeskPrinterName || settings?.printer?.windowsPrinterName || '',
      };
      const billOrder = { ...order, paymentMode, isSettled: true, settledAt: settledAtTs };
      let printFailed = false;
      let printErrMsg = '';
      try {
        const pRes = await PrinterService.printCustomerBill(billOrder, restaurantDetails, false, printConfig);
        if (pRes?.success) {
          markBillAsPrinted(order.id);
          recordOrderPrint(order.id, 'bill').catch(() => {});
        } else {
          printFailed = true;
          printErrMsg = pRes?.message || 'Printer offline';
        }
      } catch (pErr: any) {
        printFailed = true;
        printErrMsg = pErr?.message || 'Printer error';
      }

      // 3. Release SQLite seats, tombstone shared store, clear drafts, broadcast & sync
      if (isElectron) {
        getSqliteTableSeats().then((seats) => {
          seats.filter((s) => s.orderId === order.id)
            .forEach((s) => releaseSqliteTableSeat({ tableNumber: s.tableNumber, seatNumber: s.seatNumber }).catch(() => {}));
        }).catch(() => {});
      }
      tombstoneOrderIds([order.id], settledAtTs);

      try {
        const saved = localStorage.getItem('hotel_pos_table_drafts');
        if (saved) {
          const draftsObj = JSON.parse(saved);
          delete draftsObj[`T${cleanT}`];
          delete draftsObj[cleanT];
          localStorage.setItem('hotel_pos_table_drafts', JSON.stringify(draftsObj));
        }
      } catch {}

      const remainingOrders = (activeOrdersByTable.get(cleanT) || []).filter((o: any) => o.id !== order.id);
      if (remainingOrders.length === 0) {
        setCleaningTables((prev) => {
          const next = new Set(prev);
          next.add(cleanT);
          try {
            localStorage.setItem('hotel_pos_cleaning_tables', JSON.stringify(Array.from(next)));
          } catch {}
          return next;
        });
      }

      broadcastTableUpdate({
        type: 'ORDER_SETTLED',
        orderIds: [order.id],
        tableNumber: `T${cleanT}`,
      });
      offlineSyncEngine.broadcastQueueChange();

      if (onRefreshOrders) {
        await onRefreshOrders();
      }

      showToast(printFailed
        ? `⚠️ Settled, but bill print failed (${printErrMsg}). Use reprint.`
        : `Bill printed & Table T${cleanT} settled successfully!`);
    } catch (err: any) {
      console.warn('Failed to print & settle bill:', err);
      showToast(err?.message || 'Bill print & settlement failed');
    } finally {
      setActionLoading(null);
    }
  };

  // Print all bills on a table with automatic settlement matching POS logic
  const handlePrintAllBillsForTable = async (tableNum: string) => {
    const cleanT = normalizeTableNumber(tableNum);
    const orders = activeOrdersByTable.get(cleanT) || [];
    if (orders.length === 0) return;
    setActionLoading(`print-all-${cleanT}`);
    try {
      showToast(`Settling & printing ${orders.length} bills for Table T${cleanT}...`);
      const orderIds = orders.map((o: any) => o.id);
      const settledAtTs = Date.now();
      const isElectron = isElectronDesktop();

      // 1. Durable settlement commit FIRST
      if (isElectron) {
        for (const ord of orders) {
          if (!ord?.id || ord.isSettled) continue;
          const mode = (ord.paymentMode && String(ord.paymentMode).toLowerCase() !== 'pending' ? ord.paymentMode : 'Cash') as any;
          const res = await settleOrderInSqlite({
            orderId: ord.id,
            paymentMode: mode,
            updatedData: { totalAmount: Number(ord.totalAmount || 0) },
          });
          if (!res?.ok) throw new Error(`SQLite settlement failed for ${ord.id}`);
        }
      } else {
        await settleMultipleOrders(orderIds, 'Cash');
      }

      // 2. Independent thermal print dispatch
      const restaurantDetails = {
        name: settings?.restaurantName || 'Chennai Thalappakattu',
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
      for (const order of orders) {
        const billOrder = {
          ...order,
          paymentMode: order.paymentMode && String(order.paymentMode).toLowerCase() !== 'pending' ? order.paymentMode : 'Cash',
          isSettled: true,
          settledAt: settledAtTs,
        };
        try {
          const pRes = await PrinterService.printCustomerBill(billOrder, restaurantDetails, false, printConfig);
          if (pRes?.success) {
            markBillAsPrinted(order.id);
            recordOrderPrint(order.id, 'bill').catch(() => {});
          } else {
            anyPrintFailed = true;
          }
        } catch {
          anyPrintFailed = true;
        }
      }

      // 3. Release SQLite seats, tombstone shared store, clear drafts, broadcast & sync
      if (isElectron) {
        getSqliteTableSeats().then((seats) => {
          seats.filter((s) => s.orderId && orderIds.includes(s.orderId))
            .forEach((s) => releaseSqliteTableSeat({ tableNumber: s.tableNumber, seatNumber: s.seatNumber }).catch(() => {}));
        }).catch(() => {});
      }
      tombstoneOrderIds(orderIds, settledAtTs);

      try {
        const saved = localStorage.getItem('hotel_pos_table_drafts');
        if (saved) {
          const draftsObj = JSON.parse(saved);
          delete draftsObj[`T${cleanT}`];
          delete draftsObj[cleanT];
          localStorage.setItem('hotel_pos_table_drafts', JSON.stringify(draftsObj));
        }
      } catch {}

      setCleaningTables((prev) => {
        const next = new Set(prev);
        next.add(cleanT);
        try {
          localStorage.setItem('hotel_pos_cleaning_tables', JSON.stringify(Array.from(next)));
        } catch {}
        return next;
      });

      broadcastTableUpdate({
        type: 'ORDER_SETTLED',
        orderIds,
        tableNumber: `T${cleanT}`,
      });
      offlineSyncEngine.broadcastQueueChange();

      if (onRefreshOrders) {
        await onRefreshOrders();
      }
      if (anyPrintFailed) {
        showToast(`⚠️ Table T${cleanT} settled, but some bills failed to print.`);
      }

      showToast(`All bills printed & Table T${cleanT} settled!`);
    } catch (err: any) {
      console.warn('Failed to print all bills:', err);
      showToast(err?.message || 'Print & settlement failed');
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
    const isMulti = orders.length > 1;

    if (tableSearch.trim()) {
      const q = tableSearch.trim().toLowerCase();
      const matchTable = clean.includes(normalizeTableNumber(q)) || `table ${clean}`.includes(q) || `t${clean}`.includes(q);
      const matchOrder = orders.some((o) =>
        String(o.invoiceNo || o.id || '').toLowerCase().includes(q) ||
        String(o.customerName || '').toLowerCase().includes(q) ||
        String(o.waiterName || '').toLowerCase().includes(q) ||
        (Array.isArray(o.items) && o.items.some((it: any) => String(it.name || '').toLowerCase().includes(q)))
      );
      if (!matchTable && !matchOrder) return false;
    }

    if (filter === 'occupied') return isOcc;
    if (filter === 'multi') return isMulti;
    if (filter === 'cleaning') return isCln;
    if (filter === 'available') return !isOcc && !isCln;
    return true;
  });

  const firstOccupiedTable = tableNumbers.find((table) => (activeOrdersByTable.get(normalizeTableNumber(table)) || []).length > 0) || null;
  const displayedSelectedTable = selectedTable || firstOccupiedTable || tableNumbers[0] || '1';
  const selectedTableClean = normalizeTableNumber(displayedSelectedTable);
  const selectedTableOrders = activeOrdersByTable.get(selectedTableClean) || [];
  const isSelectedTableOccupied = selectedTableOrders.length > 0;
  const selectedTableGuests = selectedTableOrders.reduce((sum, order) => sum + (Number(order.guestCount) || Number(order.guests) || 1), 0);

  // Which order is currently active for the inspector
  const activeSelectedOrderId = selectedOrderPerTable[selectedTableClean] || selectedTableOrders[0]?.id;
  const selectedOrder = selectedTableOrders.find((o) => o.id === activeSelectedOrderId) || selectedTableOrders[0];

  // Coupled settlement handler matching POS: handles print receipt + status settlement + draft clearance
  const handleActionModalSettle = async (
    orderIds: string[],
    selectedMode: PaymentMethod,
    splitData?: { cashAmount?: number; upiAmount?: number; cardAmount?: number },
    shouldPrint: boolean = true
  ) => {
    const cleanT = normalizeTableNumber(actionModalConfig?.tableNumber);
    setActionLoading(`settle-${cleanT}`);
    try {
      // 1. If print requested, dispatch thermal print to front desk printer
      const isElectron = isElectronDesktop();
      const settledAtTs = Date.now();
      const targetOrders = (actionModalConfig?.orders && actionModalConfig.orders.length > 0)
        ? actionModalConfig.orders
        : (liveOrders || []).filter((x: any) => orderIds.includes(x.id));

      // 1. Durable settlement commit FIRST (SQLite-first on Electron, server action on web)
      if (isElectron) {
        for (const oid of orderIds) {
          const ord = targetOrders.find((x: any) => x.id === oid);
          if (ord?.isSettled) continue;
          const res = await settleOrderInSqlite({
            orderId: oid,
            paymentMode: selectedMode,
            splitPayment: splitData as any,
            updatedData: { totalAmount: Number(ord?.totalAmount || 0) },
          });
          if (!res?.ok) throw new Error(`SQLite settlement failed for ${oid}`);
        }
      } else {
        if (orderIds.length === 1) {
          const res: any = await clearClientOrder(orderIds[0], selectedMode, splitData);
          if (!res.success) throw new Error(res.error || 'Failed to settle order');
        } else {
          const res: any = await settleMultipleOrders(orderIds, selectedMode, splitData);
          if (!res.success) throw new Error(res.error || 'Failed to settle table orders');
        }
      }

      // 2. Independent thermal print dispatch (printer failure never blocks settlement)
      let anyPrintFailed = false;
      let printErrMsg = '';
      if (shouldPrint) {
        const restaurantDetails = {
          name: settings?.restaurantName || 'Chennai Thalappakattu',
          address: settings?.address,
          phone: settings?.phone,
          gstin: settings?.gstin,
          fssai: settings?.fssai,
        };
        const frontDeskPrinter = settings?.printer?.frontDeskPrinterName || settings?.printer?.windowsPrinterName || '';

        for (const o of targetOrders) {
          const optimisticBillOrder = {
            ...o,
            paymentMode: selectedMode,
            splitPayment: splitData,
            isSettled: true,
            settledAt: settledAtTs,
          };
          try {
            const pRes = await PrinterService.printCustomerBill(optimisticBillOrder, restaurantDetails, false, {
              ...settings?.printer,
              windowsPrinterName: frontDeskPrinter,
            });
            if (pRes?.success) {
              markBillAsPrinted(o.id);
              recordOrderPrint(o.id, 'bill').catch(() => {});
            } else {
              anyPrintFailed = true;
              printErrMsg = pRes?.message || 'Printer offline';
            }
          } catch (pErr: any) {
            anyPrintFailed = true;
            printErrMsg = pErr?.message || 'Printer error';
          }
        }
      }

      // 3. Release SQLite seats, tombstone shared store, clear drafts, broadcast & sync
      if (isElectron) {
        getSqliteTableSeats().then((seats) => {
          seats.filter((s) => s.orderId && orderIds.includes(s.orderId))
            .forEach((s) => releaseSqliteTableSeat({ tableNumber: s.tableNumber, seatNumber: s.seatNumber }).catch(() => {}));
        }).catch(() => {});
      }
      tombstoneOrderIds(orderIds, settledAtTs);

      showToast(anyPrintFailed
        ? `⚠️ Settled, but bill print failed (${printErrMsg}). Use reprint.`
        : 'Bill settled successfully!');

      try {
        const saved = localStorage.getItem('hotel_pos_table_drafts');
        if (saved) {
          const draftsObj = JSON.parse(saved);
          delete draftsObj[`T${cleanT}`];
          delete draftsObj[cleanT];
          localStorage.setItem('hotel_pos_table_drafts', JSON.stringify(draftsObj));
        }
      } catch {}

      if (cleanT) {
        setCleaningTables((prev) => {
          const next = new Set(prev);
          next.add(cleanT);
          try {
            localStorage.setItem('hotel_pos_cleaning_tables', JSON.stringify(Array.from(next)));
          } catch {}
          return next;
        });
      }

      broadcastTableUpdate({
        type: 'ORDER_SETTLED',
        orderIds,
        tableNumber: actionModalConfig?.tableNumber || '',
      });
      offlineSyncEngine.broadcastQueueChange();

      if (onRefreshOrders) {
        await onRefreshOrders();
      }
    } catch (err: any) {
      alert(err?.message || 'Failed to settle bill');
    } finally {
      setActionLoading(null);
    }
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

  // The inner content: compact single-row controls + direct access to tables
  const content = (
    <div className="w-full flex flex-col font-sans select-none space-y-3">
      
      {/* ========================================================= */}
      {/* COMPACT SINGLE-ROW CONTROL TOOLBAR (SPACE OPTIMIZED)      */}
      {/* ========================================================= */}
      <div className="bg-white border border-slate-200/90 rounded-xl px-3 sm:px-4 py-2.5 shadow-2xs flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        
        {/* Left: Search input */}
        <div className="relative w-full sm:w-64 min-w-[180px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={tableSearch}
            onChange={(e) => setTableSearch(e.target.value)}
            placeholder="Search table, guest, order #..."
            className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-7 text-xs text-slate-800 placeholder:text-slate-400 outline-none transition focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/20"
          />
          {tableSearch && (
            <button
              type="button"
              onClick={() => setTableSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Middle: Segmented Filter Buttons */}
        <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer ${
              filter === 'all'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All <span className="font-normal text-slate-400 ml-0.5 font-mono">{count}</span>
          </button>
          <button
            type="button"
            onClick={() => setFilter('available')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer ${
              filter === 'available'
                ? 'bg-white text-emerald-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Available <span className="font-normal text-emerald-600/80 ml-0.5 font-mono">{totalAvailableTables}</span>
          </button>
          <button
            type="button"
            onClick={() => setFilter('occupied')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer ${
              filter === 'occupied'
                ? 'bg-white text-rose-600 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Occupied <span className="font-normal text-rose-600/80 ml-0.5 font-mono">{totalOccupiedTables}</span>
          </button>
          {multiBillTablesCount > 0 && (
            <button
              type="button"
              onClick={() => setFilter('multi')}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer ${
                filter === 'multi'
                  ? 'bg-white text-purple-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Split <span className="font-normal text-purple-600/80 ml-0.5 font-mono">{multiBillTablesCount}</span>
            </button>
          )}
          {totalCleaningTables > 0 && (
            <button
              type="button"
              onClick={() => setFilter('cleaning')}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer ${
                filter === 'cleaning'
                  ? 'bg-white text-amber-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cleaning <span className="font-normal text-amber-600/80 ml-0.5 font-mono">{totalCleaningTables}</span>
            </button>
          )}
        </div>

        {/* Right: Key Floor Revenue, Quick Seat, QRs & Refresh */}
        <div className="flex items-center gap-2 text-xs">
          {/* Running Floor Revenue Pill */}
          <div className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 font-medium">
            <Receipt className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-slate-500">Floor:</span>
            <strong className="font-mono font-bold text-slate-900">{formatCurrency(totalOccupiedRevenue)}</strong>
          </div>

          {/* Quick Seat Button */}
          {firstAvailableCleanTable && (
            <button
              type="button"
              onClick={() => {
                onSelectTableAndClient?.(firstAvailableCleanTable, undefined, true, 'Guest 1');
                if (!isPageMode) onClose();
              }}
              className="inline-flex h-8 items-center rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
            >
              Seat T{firstAvailableCleanTable}
            </button>
          )}

          {/* Table QRs Trigger */}
          <button
            type="button"
            onClick={() => setIsTableQrModalOpen(true)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs transition-colors cursor-pointer"
            title="Table QR Codes"
          >
            <QrCode className="h-4 w-4 text-slate-600" />
          </button>

          {/* Manual Refresh */}
          <button
            type="button"
            disabled={isRefreshing}
            onClick={handleManualRefresh}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-2xs hover:bg-slate-50 active:scale-95 disabled:opacity-50 transition-all cursor-pointer"
            title="Refresh live floor"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-emerald-600' : 'text-slate-600'}`} />
          </button>

          {/* Close button if modal mode */}
          {!isPageMode && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 shadow-2xs hover:bg-slate-50 hover:text-slate-800 transition-colors cursor-pointer"
              title="Close (Esc)"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Floating Toast Notification */}
      {toastMessage && (
        <div className="px-4 py-2 bg-slate-900 text-white font-medium text-xs rounded-xl shadow-lg flex items-center justify-between border border-slate-800 animate-in slide-in-from-top-1 duration-150 shrink-0">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{toastMessage}</span>
          </div>
          <button onClick={() => setToastMessage('')} className="ml-3 opacity-70 hover:opacity-100 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ========================================================= */}
      {/* TABLES GRID (CLEAN, UN-SLOPPED, MULTI-GUEST CAPABLE)      */}
      {/* ========================================================= */}
      <div className={`grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 ${isPageMode ? '' : 'overflow-y-auto max-h-[calc(95dvh-180px)] pr-1'}`}>
        {filteredTables.map((t) => {
          const clean = normalizeTableNumber(t);
          const orders = activeOrdersByTable.get(clean) || [];
          const isOccupied = orders.length > 0;
          const isCleaning = !isOccupied && cleaningTables.has(clean);
          const isSelected = displayedSelectedTable === clean;
          const totalGuestCount = orders.reduce(
            (acc, o) => acc + (Number(o.guestCount) || Number(o.guests) || 1),
            0
          );
          const tableTotal = orders.reduce((acc, o) => acc + (Number(o.totalAmount) || 0), 0);

          // Active selected order for multi-guest table
          const activeOrderId = selectedOrderPerTable[clean] || orders[0]?.id;
          const currentOrder = orders.find((o) => o.id === activeOrderId) || orders[0];
          const itemCount = currentOrder?.items?.length || 0;
          const isSingleOrder = orders.length === 1;
          const isMultiOrder = orders.length > 1;

          return (
            <div
              key={t}
              onClick={() => setSelectedTable(clean)}
              className={`rounded-xl border bg-white shadow-2xs overflow-hidden flex flex-col justify-between transition-all duration-150 cursor-pointer ${
                isSelected
                  ? isOccupied
                    ? 'border-rose-500 ring-2 ring-rose-500/20 shadow-sm'
                    : 'border-emerald-500 ring-2 ring-emerald-500/20 shadow-sm'
                  : isOccupied
                    ? 'border-rose-200/90 hover:border-rose-300 hover:shadow-xs'
                    : isCleaning
                    ? 'border-amber-200 hover:border-amber-300'
                    : 'border-slate-200/90 hover:border-slate-300 hover:shadow-xs'
              }`}
            >
              {/* Card Header */}
              <div
                className={`px-3.5 py-2.5 flex items-center justify-between border-b ${
                  isOccupied
                    ? 'bg-rose-50/60 border-rose-100'
                    : isCleaning
                    ? 'bg-amber-50/60 border-amber-100'
                    : 'bg-emerald-50/40 border-emerald-100/60'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`h-8 w-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                      isOccupied
                        ? 'bg-rose-600 text-white'
                        : isCleaning
                        ? 'bg-amber-500 text-white'
                        : 'bg-emerald-600 text-white'
                    }`}
                  >
                    T{clean}
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm text-slate-900 truncate">
                      Table {clean}
                    </h3>
                    <p className="text-[11px] text-slate-500 truncate">
                      {isOccupied ? (
                        isSingleOrder ? (
                          `${totalGuestCount} ${totalGuestCount === 1 ? 'guest' : 'guests'} &bull; Seated ${formatSeatedTime(currentOrder?.createdAt || currentOrder?.timestamp)}`
                        ) : (
                          `${totalGuestCount} guests &bull; ${orders.length} split tabs`
                        )
                      ) : isCleaning ? (
                        'Sanitizing Table'
                      ) : (
                        'Clean & Ready'
                      )}
                    </p>
                  </div>
                </div>

                {/* Status pill badge */}
                <div>
                  {isOccupied ? (
                    isMultiOrder ? (
                      <span className="inline-flex items-center gap-1 rounded bg-purple-100 text-purple-800 px-2 py-0.5 text-[10px] font-bold">
                        <Split className="w-3 h-3" />
                        {orders.length} Tabs
                      </span>
                    ) : (
                      <span className="rounded bg-rose-600 text-white px-2 py-0.5 text-[10px] font-bold">
                        Occupied
                      </span>
                    )
                  ) : isCleaning ? (
                    <span className="rounded bg-amber-500 text-white px-2 py-0.5 text-[10px] font-bold">
                      Cleaning
                    </span>
                  ) : (
                    <span className="rounded border border-emerald-300 bg-emerald-50 text-emerald-700 px-2 py-0.5 text-[10px] font-semibold">
                      Available
                    </span>
                  )}
                </div>
              </div>

              {/* Card Body */}
              <div className="p-3.5 flex-1 flex flex-col justify-between space-y-3">
                
                {/* CASE 1: SINGLE GUEST OCCUPIED TABLE */}
                {isOccupied && isSingleOrder && currentOrder && (
                  <div className="space-y-2.5">
                    
                    {/* Guest Name & Order ID */}
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <User className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="font-bold text-slate-800 truncate">
                          {currentOrder.customerName || 'Guest 1'}
                        </span>
                        {currentOrder.waiterName && (
                          <span className="text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded font-medium truncate">
                            {currentOrder.waiterName}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[11px] font-semibold text-slate-500 shrink-0">
                        #ORD-{currentOrder.invoiceNo || currentOrder.id}
                      </span>
                    </div>

                    {/* Financial summary: Total Amount & Items Count */}
                    <div className="grid grid-cols-2 gap-2 bg-slate-50 p-2 rounded-lg border border-slate-100">
                      <div>
                        <span className="text-[10px] text-slate-500 font-medium block">Total Bill</span>
                        <span className="text-lg font-bold font-mono text-slate-900 block mt-0.5">
                          {formatCurrency(currentOrder.totalAmount)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 font-medium block">Items Ordered</span>
                        <span className="text-lg font-bold text-slate-900 block mt-0.5">
                          {itemCount} {itemCount === 1 ? 'dish' : 'dishes'}
                        </span>
                      </div>
                    </div>

                    {/* Ordered items preview */}
                    {Array.isArray(currentOrder.items) && currentOrder.items.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {currentOrder.items.slice(0, 3).map((it: any, idx: number) => (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-[10px] text-slate-700 font-medium"
                          >
                            <span className="font-bold font-mono text-slate-900">{it.quantity}x</span>
                            <span className="truncate max-w-[100px]">{it.name}</span>
                          </span>
                        ))}
                        {currentOrder.items.length > 3 && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-50 text-[10px] text-slate-500 font-semibold">
                            +{currentOrder.items.length - 3} more
                          </span>
                        )}
                      </div>
                    )}

                    {/* Action buttons */}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {/* Print & Settle Button */}
                      <button
                        type="button"
                        disabled={actionLoading === `print-${currentOrder.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDirectPrintBill(currentOrder, clean);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                        title="Print bill & settle order to free table"
                      >
                        <Printer className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Print &amp; Settle</span>
                      </button>

                      {/* View in POS */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectTableAndClient?.(clean, currentOrder.id, false);
                          if (!isPageMode) onClose();
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                        title="View order in POS"
                      >
                        <Receipt className="h-3.5 w-3.5" />
                        <span>Open in POS</span>
                      </button>
                    </div>

                  </div>
                )}

                {/* CASE 2: MULTI-GUEST OCCUPIED TABLE (SPLIT TABS ON SAME TABLE) */}
                {isOccupied && isMultiOrder && (
                  <div className="space-y-2.5">
                    
                    {/* Guest Tab Switcher */}
                    <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-thin">
                      {orders.map((ord: any, idx: number) => {
                        const isTabActive = (currentOrder?.id || orders[0].id) === ord.id;
                        return (
                          <button
                            key={ord.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedOrderPerTable((prev) => ({ ...prev, [clean]: ord.id }));
                              setSelectedTable(clean);
                            }}
                            className={`px-2 py-1 rounded text-[11px] font-semibold transition-all shrink-0 cursor-pointer flex items-center gap-1 ${
                              isTabActive
                                ? 'bg-purple-100 text-purple-900 border border-purple-300 shadow-2xs'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200'
                            }`}
                          >
                            <span>{ord.customerName || `Guest ${idx + 1}`}</span>
                            <span className="font-mono font-bold">({formatCurrency(ord.totalAmount)})</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Active Guest Info Box */}
                    <div className="bg-slate-50 p-2 rounded-lg border border-slate-200 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800 truncate">
                          {currentOrder?.customerName || 'Selected Guest'}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">
                          #ORD-{currentOrder?.invoiceNo || currentOrder?.id}
                        </span>
                      </div>

                      {/* Items of active guest */}
                      {Array.isArray(currentOrder?.items) && currentOrder.items.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {currentOrder.items.slice(0, 3).map((it: any, idx: number) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] text-slate-700 font-medium"
                            >
                              <span className="font-bold font-mono text-slate-900">{it.quantity}x</span>
                              <span className="truncate max-w-[90px]">{it.name}</span>
                            </span>
                          ))}
                          {currentOrder.items.length > 3 && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] text-slate-500 font-semibold">
                              +{currentOrder.items.length - 3} more
                            </span>
                          )}
                        </div>
                      )}

                      {/* Sub-actions for active guest */}
                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        <button
                          type="button"
                          disabled={actionLoading === `print-${currentOrder?.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDirectPrintBill(currentOrder, clean);
                          }}
                          className="inline-flex items-center justify-center gap-1 rounded bg-slate-900 hover:bg-slate-800 py-1.5 text-[11px] font-semibold text-white shadow-2xs transition-colors cursor-pointer"
                          title="Print bill & settle tab"
                        >
                          <Printer className="h-3 w-3 text-emerald-400" />
                          <span>Print &amp; Settle</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectTableAndClient?.(clean, currentOrder?.id, false);
                            if (!isPageMode) onClose();
                          }}
                          className="inline-flex items-center justify-center gap-1 rounded bg-emerald-600 hover:bg-emerald-700 py-1.5 text-[11px] font-semibold text-white shadow-2xs transition-colors cursor-pointer"
                        >
                          <Receipt className="h-3 w-3" />
                          <span>Open in POS</span>
                        </button>
                      </div>
                    </div>

                    {/* Table-level multi-guest actions: Print All & Settle / Merge / Add Guest */}
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePrintAllBillsForTable(clean);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1 rounded bg-slate-900 hover:bg-slate-800 text-white py-1 text-[11px] font-semibold transition-colors cursor-pointer"
                        title="Print all bills and settle this entire table"
                      >
                        <Printer className="h-3 w-3 text-emerald-400" />
                        <span>Print All ({formatCurrency(tableTotal)})</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMergeTable(clean);
                        }}
                        className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 bg-white hover:bg-slate-50 px-2 py-1 text-[11px] font-semibold text-purple-700 transition-colors cursor-pointer"
                        title="Merge all into single bill"
                      >
                        <Zap className="h-3 w-3 text-purple-600" />
                        <span>Merge</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectTableAndClient?.(clean, undefined, true, `Guest ${orders.length + 1}`);
                          if (!isPageMode) onClose();
                        }}
                        className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 bg-white hover:bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 transition-colors cursor-pointer"
                        title="Seat new guest on this table"
                      >
                        <UserPlus className="h-3 w-3 text-slate-600" />
                        <span>+ Guest</span>
                      </button>
                    </div>

                  </div>
                )}

                {/* CASE 3: AVAILABLE TABLE */}
                {!isOccupied && !isCleaning && (
                  <div className="py-4">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectTableAndClient?.(clean, undefined, true, 'Guest 1');
                        if (!isPageMode) onClose();
                      }}
                      className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer text-center"
                    >
                      Seat Guests
                    </button>
                  </div>
                )}

                {/* CASE 4: CLEANING STATE */}
                {!isOccupied && isCleaning && (
                  <div className="py-4">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        markTableReady(clean);
                      }}
                      className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer text-center"
                    >
                      Mark Ready
                    </button>
                  </div>
                )}

              </div>

              {/* Card Footer for Occupied Tables */}
              {isOccupied && (
                <div className="border-t border-slate-100 px-3.5 py-2 flex items-center justify-between text-[11px] text-slate-400 bg-white">
                  <div className="flex items-center gap-1 truncate">
                    <Clock className="h-3 w-3 text-slate-400" />
                    <span>Seated {formatClockTime(currentOrder?.createdAt || currentOrder?.timestamp)}</span>
                  </div>
                  <span className="font-mono text-slate-500 font-semibold truncate ml-2">
                    {isSingleOrder
                      ? formatCurrency(currentOrder?.totalAmount)
                      : `${orders.length} tabs &bull; ${formatCurrency(tableTotal)}`}
                  </span>
                </div>
              )}

            </div>
          );
        })}
      </div>

      {/* ========================================================= */}
      {/* ACTIVE SELECTED TABLE INSPECTOR (COMPACT, ACTION-FOCUSED) */}
      {/* ========================================================= */}
      <section className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-3">
        
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-100 pb-2.5">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Table T{selectedTableClean} Inspector
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {isSelectedTableOccupied
                ? `Occupied &bull; ${selectedTableGuests} guests &bull; ${selectedTableOrders.length} ${selectedTableOrders.length === 1 ? 'bill' : 'split bills'}`
                : 'Available &bull; Clean and ready for incoming party'}
            </p>
          </div>

          <span
            className={`rounded-md px-2.5 py-0.5 text-xs font-semibold ${
              isSelectedTableOccupied
                ? 'bg-rose-600 text-white'
                : 'border border-emerald-300 bg-emerald-50 text-emerald-700'
            }`}
          >
            {isSelectedTableOccupied ? 'Occupied' : 'Available'}
          </span>
        </div>

        {/* Selected Order Breakdown */}
        {selectedOrder ? (
          <div className="space-y-3">
            
            {/* Multi-Order Tab Strip in Inspector */}
            {selectedTableOrders.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-100">
                <span className="text-xs font-bold text-slate-600 shrink-0">Switch Bill:</span>
                {selectedTableOrders.map((ord: any, idx: number) => {
                  const isTabActive = ord.id === selectedOrder.id;
                  return (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => setSelectedOrderPerTable((prev) => ({ ...prev, [selectedTableClean]: ord.id }))}
                      className={`px-2.5 py-1 rounded text-xs font-semibold transition-all shrink-0 cursor-pointer ${
                        isTabActive
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {ord.customerName || `Guest ${idx + 1}`} ({formatCurrency(ord.totalAmount)})
                    </button>
                  );
                })}
              </div>
            )}

            {/* Order meta */}
            <div className="flex items-start justify-between text-xs">
              <div>
                <p className="font-bold text-slate-800">
                  Guest: {selectedOrder.customerName || 'Guest 1'}
                  {selectedOrder.waiterName && <span className="ml-2 font-normal text-slate-500">&bull; Waitstaff: {selectedOrder.waiterName}</span>}
                </p>
                <p className="font-mono text-slate-400 text-[11px] mt-0.5">
                  #ORD-{selectedOrder.invoiceNo || selectedOrder.id} &bull; Seated {formatClockTime(selectedOrder.createdAt || selectedOrder.timestamp)}
                </p>
              </div>
              <div className="text-right">
                <span className="text-[10px] text-slate-400 block uppercase">Payable Total</span>
                <span className="text-xl font-bold font-mono text-emerald-700 block">
                  {formatCurrency(selectedOrder.totalAmount)}
                </span>
              </div>
            </div>

            {/* Dish list */}
            {Array.isArray(selectedOrder.items) && selectedOrder.items.length > 0 && (
              <div className="border border-slate-200 rounded-lg overflow-hidden text-xs">
                <div className="bg-slate-50 px-3 py-1.5 border-b border-slate-200 font-semibold text-slate-600 grid grid-cols-12 gap-2 text-[11px]">
                  <span className="col-span-6">Dish Name</span>
                  <span className="col-span-2 text-center">Qty</span>
                  <span className="col-span-2 text-right">Price</span>
                  <span className="col-span-2 text-right">Total</span>
                </div>
                <div className="divide-y divide-slate-100 max-h-36 overflow-y-auto">
                  {selectedOrder.items.map((it: any, idx: number) => {
                    const lineTotal = Number(it.price || 0) * Number(it.quantity || 1);
                    return (
                      <div key={idx} className="px-3 py-1.5 grid grid-cols-12 gap-2 items-center hover:bg-slate-50/60">
                        <span className="col-span-6 font-medium text-slate-800 truncate">{it.name}</span>
                        <span className="col-span-2 text-center font-mono font-bold text-slate-900">{it.quantity}</span>
                        <span className="col-span-2 text-right font-mono text-slate-600">{formatCurrency(it.price)}</span>
                        <span className="col-span-2 text-right font-mono font-bold text-slate-900">{formatCurrency(lineTotal)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Action Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                disabled={actionLoading === `print-${selectedOrder.id}`}
                onClick={() => handleDirectPrintBill(selectedOrder, selectedTableClean)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                title="Print thermal bill and settle order"
              >
                <Printer className="h-3.5 w-3.5 text-emerald-400" />
                <span>Print &amp; Settle Bill</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onSelectTableAndClient?.(selectedTableClean, selectedOrder.id, false);
                  if (!isPageMode) onClose();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
              >
                <Receipt className="h-3.5 w-3.5" />
                <span>Open in POS</span>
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
                  if (!isPageMode) onClose();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition-colors cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5 text-slate-600" />
                <span>Add Split Guest</span>
              </button>
            </div>

            {/* Secondary Management Actions */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
              <button
                type="button"
                onClick={() => {
                  setActionModalConfig({
                    type: 'transfer',
                    tableNumber: selectedTableClean,
                    orders: [selectedOrder],
                    title: `Transfer Table T${selectedTableClean} to Another Table`,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer"
              >
                <ArrowRightLeft className="w-3.5 h-3.5 text-blue-600" />
                <span>Transfer Table</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActionModalConfig({
                    type: 'rename',
                    tableNumber: selectedTableClean,
                    orders: [selectedOrder],
                    title: `Rename Guest (${selectedOrder.customerName || 'Party 1'})`,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-purple-600" />
                <span>Rename Guest</span>
              </button>

              <button
                type="button"
                onClick={() => toggleCleaning(selectedTableClean)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                <span>Mark Cleaning</span>
              </button>

              <button
                type="button"
                onClick={() => handleCancelClient(selectedOrder, selectedTableClean)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 transition-colors cursor-pointer ml-auto"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                <span>Void Order</span>
              </button>
            </div>

          </div>
        ) : (
          <div className="flex items-center justify-between p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
            <span className="text-slate-600 font-medium">Table T{selectedTableClean} is available.</span>
            <button
              type="button"
              onClick={() => {
                onSelectTableAndClient?.(selectedTableClean, undefined, true, 'Guest 1');
                if (!isPageMode) onClose();
              }}
              className="inline-flex items-center rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer shrink-0"
            >
              Seat Table T{selectedTableClean}
            </button>
          </div>
        )}

      </section>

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

      {/* Cancel Order Modal */}
      {cancellingOrderData && (
        <CancelOrderModal
          isOpen={Boolean(cancellingOrderData)}
          order={cancellingOrderData.ord}
          onConfirm={handleConfirmCancelClient}
          onClose={() => setCancellingOrderData(null)}
        />
      )}

      {/* Table QR Standees Modal */}
      {isTableQrModalOpen && (
        <TableQrModal
          isOpen={isTableQrModalOpen}
          onClose={() => setIsTableQrModalOpen(false)}
          tableCount={count}
          restaurantName={settings?.restaurantName || 'Chennai Thalappakattu'}
        />
      )}

    </div>
  );

  // Return wrapped or direct depending on isPageMode
  if (isPageMode) {
    return content;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-950/60 p-2 sm:p-4 backdrop-blur-xs animate-in fade-in duration-150 select-none">
      <div className="w-full max-w-[1360px] h-[95dvh] max-h-[95dvh] bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden p-4 flex flex-col">
        {content}
      </div>
    </div>
  );
}
