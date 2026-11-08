'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import Link from 'next/link';
import {
  getLatestOrderTimestamp,
  updateOrderStatus,
  getOrders,
  getSettings,
  updateSettings,
  getDailySalesSummary,
  recordOrderPrint,
  voidOrderItem,
} from '@/app/actions';
import {
  Bell,
  BellOff,
  Volume2,
  CheckCircle,
  XCircle,
  ChefHat,
  Clock,
  X,
  Trash2,
  RefreshCw,
  TableProperties,
  Printer,
  Receipt,
  FileSpreadsheet,
  Sliders,
  Zap,
  Building2,
  Wifi,
  WifiOff,
  ShoppingBag,
  UtensilsCrossed,
  Banknote,
  QrCode,
  CreditCard,
  Search,
  Tag,
  Filter,
  ChevronDown,
  Timer,
  Maximize2,
  Minimize2,
  LayoutGrid,
} from 'lucide-react';
import { PrinterService } from '@/lib/printer/PrinterService';
import {
  getStoredPrinterConfig,
  saveStoredPrinterConfig,
  syncStoredPrinterConfig,
} from '@/lib/printer/printerStorage';
import { OfflineStorage } from '@/lib/offline/offlineStorage';
import { offlineSyncEngine, OfflineSyncState } from '@/lib/offline/offlineSync';
import ZReportModal from '@/components/admin/ZReportModal';
import CancelOrderModal from '@/components/admin/CancelOrderModal';
import { getBusinessDateKey } from '@/lib/reports';
import { KOTBatch, AUTO_BILL_TIMING_OPTIONS } from '@/lib/printer/types';

interface ToastItem {
  id: string;
  type: 'info' | 'success' | 'error';
  message: string;
}

function timeAgo(isoString: string | number) {
  if (!isoString) return '';
  const diff = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
  if (diff < 0) return 'Just now';
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  return `${Math.floor(diff / 3600)}h ago`;
}

export default function OrdersClient({
  initialOrders,
  initialSettings,
  initialDailySummary,
}: {
  initialOrders: any[];
  initialSettings?: any;
  initialDailySummary?: any;
}) {
  const [orders, setOrders] = useState<any[]>(initialOrders);
  const [dailySummary, setDailySummary] = useState<any>(initialDailySummary || null);
  const [showAllCompleted, setShowAllCompleted] = useState(false);
  const [lastTimestamp, setLastTimestamp] = useState('0');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('hotel_pos_order_sound_enabled');
        if (stored !== null) return stored === 'true';
      } catch {}
    }
    return true; // Default ON
  });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [autoPrintKitchenEnabled, setAutoPrintKitchenEnabled] = useState(false);
  const [autoPrintFrontDeskEnabled, setAutoPrintFrontDeskEnabled] = useState(false);
  const [autoBillDelayMinutes, setAutoBillDelayMinutes] = useState<number>(0);
  const [showAutoBillPopover, setShowAutoBillPopover] = useState<boolean>(false);
  const [syncState, setSyncState] = useState<OfflineSyncState>(offlineSyncEngine.getState());
  const [stationTab, setStationTab] = useState<'all' | 'new' | 'preparing' | 'completed' | 'cancelled'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [orderFilter, setOrderFilter] = useState<'all' | 'running' | 'billed' | 'takeaway' | 'dinein' | 'cancelled'>('all');
  const [tick, setTick] = useState(0);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Item Void Modal state
  const [voidModalItem, setVoidModalItem] = useState<{
    orderId: string;
    item: any;
    itemIndex: number;
  } | null>(null);
  const [voidReason, setVoidReason] = useState<string>('Kitchen Out of Stock');
  const [isVoiding, setIsVoiding] = useState<boolean>(false);
  const [cancellingOrder, setCancellingOrder] = useState<any | null>(null);
  const [isKdsFullscreen, setIsKdsFullscreen] = useState<boolean>(false);

  const toggleKdsFullscreen = () => {
    if (typeof document === 'undefined') return;
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => {
        setIsKdsFullscreen(true);
      }).catch(() => {
        setIsKdsFullscreen(prev => !prev);
      });
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().then(() => {
          setIsKdsFullscreen(false);
        }).catch(() => {
          setIsKdsFullscreen(false);
        });
      } else {
        setIsKdsFullscreen(false);
      }
    }
  };

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleFsChange = () => {
      setIsKdsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Subscribe to offline sync state updates
  useEffect(() => {
    const unsub = offlineSyncEngine.subscribe(setSyncState);
    return () => unsub();
  }, []);

  // Merges server orders with pending offline orders so chefs and cashiers see local orders immediately
  const mergeWithOfflineOrders = async (serverOrders: any[]) => {
    try {
      const offlineQueue = await OfflineStorage.getOfflineOrdersQueue();
      if (!offlineQueue || offlineQueue.length === 0) return serverOrders;
      const existingIds = new Set((serverOrders || []).map((o: any) => String(o.id || '').toUpperCase()));
      const unSynced = offlineQueue.filter((off: any) => !existingIds.has(String(off.id || '').toUpperCase()));
      return [...unSynced, ...serverOrders];
    } catch {
      return serverOrders;
    }
  };

  // Tracks orders that have already been printed in this browser session to strictly guarantee 1 copy
  const autoPrintedIdsRef = useRef<Set<string>>(new Set());
  const isPollingRef = useRef<boolean>(false);
  const lastTimestampRef = useRef<string>('0');
  const soundEnabledRef = useRef(soundEnabled);
  const autoPrintKitchenEnabledRef = useRef(autoPrintKitchenEnabled);
  const autoPrintFrontDeskEnabledRef = useRef(autoPrintFrontDeskEnabled);
  const printerConfigRef = useRef<any>(null);

  // Direct printing state
  const [restaurantDetails, setRestaurantDetails] = useState({
    name: initialSettings?.restaurantName?.trim() || 'FlowPOS',
    address: initialSettings?.address || '',
    phone: initialSettings?.phone || '',
    gstin: initialSettings?.gstin || initialSettings?.printer?.gstin || '',
    fssai: initialSettings?.fssai || initialSettings?.printer?.fssai || '',
  });
  const [printerConfig, setPrinterConfig] = useState<any>(null);
  const [printingOrderId, setPrintingOrderId] = useState<string | null>(null);
  const [printingAction, setPrintingAction] = useState<'kot' | 'bill' | 'both' | null>(null);
  const [isPrintingZReport, setIsPrintingZReport] = useState(false);
  const [isZModalOpen, setIsZModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const addToast = (type: 'info' | 'success' | 'error', message: string) => {
    const id = Date.now().toString() + Math.random().toString(36).substring(2, 6);
    setToasts(prev => [...prev.slice(-4), { id, type, message }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4000);
  };

  const removeToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  // Seed already printed orders on mount to prevent re-printing older orders on page refresh
  useEffect(() => {
    try {
      const saved = localStorage.getItem('hotel_pos_auto_printed_ids');
      if (saved) {
        const arr = JSON.parse(saved);
        if (Array.isArray(arr)) {
          arr.forEach((id: string) => autoPrintedIdsRef.current.add(id));
        }
      }
    } catch {
      // ignore
    }

    if (initialOrders && initialOrders.length > 0) {
      initialOrders.forEach((o: any) => {
        if ((o.kotPrintCount && o.kotPrintCount > 0) || o.status !== 'New') {
          autoPrintedIdsRef.current.add(o.id);
        }
      });
    }
  }, []);

  // Sync settings and Auto-Print preference from server & local storage
  useEffect(() => {
    const localConfig = getStoredPrinterConfig();
    getSettings().then(s => {
      if (s) {
        const synced = syncStoredPrinterConfig(s);
        setPrinterConfig(synced);

        setRestaurantDetails({
          name: s?.restaurantName?.trim() || 'FlowPOS',
          address: s.address || '',
          phone: s.phone || '',
          gstin: s.gstin || s.printer?.gstin || '',
          fssai: s.fssai || s.printer?.fssai || '',
        });

        // If configured on server or in localStorage, activate Kitchen and Front Desk autoPrint
        const isKitchenAuto = Boolean(s.printer?.autoPrintKot ?? localConfig.autoPrintKot);
        setAutoPrintKitchenEnabled(isKitchenAuto);
        if (isKitchenAuto !== localConfig.autoPrintKot) {
          saveStoredPrinterConfig({ autoPrintKot: isKitchenAuto });
        }

        const isFrontDeskAuto = Boolean(s.printer?.autoPrintFrontDesk ?? localConfig.autoPrintFrontDesk ?? false);
        setAutoPrintFrontDeskEnabled(isFrontDeskAuto);
        const storedDelay = Number(s.printer?.autoBillDelayMinutes ?? localConfig.autoBillDelayMinutes ?? 0);
        setAutoBillDelayMinutes(storedDelay);
        if (isFrontDeskAuto !== localConfig.autoPrintFrontDesk || storedDelay !== localConfig.autoBillDelayMinutes) {
          saveStoredPrinterConfig({ autoPrintFrontDesk: isFrontDeskAuto, autoBillDelayMinutes: storedDelay });
        }
      }
    });
  }, []);

  useEffect(() => {
    const t = setInterval(() => setTick(n => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    autoPrintKitchenEnabledRef.current = autoPrintKitchenEnabled;
  }, [autoPrintKitchenEnabled]);

  useEffect(() => {
    autoPrintFrontDeskEnabledRef.current = autoPrintFrontDeskEnabled;
  }, [autoPrintFrontDeskEnabled]);

  useEffect(() => {
    printerConfigRef.current = printerConfig;
  }, [printerConfig]);

  const initAudio = () => {
    try {
      if (!audioCtxRef.current && typeof window !== 'undefined') {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          audioCtxRef.current = new AudioCtx();
        }
      }
      if (audioCtxRef.current?.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
    } catch {
      // AudioContext policy
    }
  };

  // Unlock AudioContext on first user interaction so alerts can play reliably
  useEffect(() => {
    const unlockAudio = () => {
      initAudio();
      window.removeEventListener('click', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      window.removeEventListener('touchstart', unlockAudio);
    };

    window.addEventListener('click', unlockAudio, { once: true });
    window.addEventListener('keydown', unlockAudio, { once: true });
    window.addEventListener('touchstart', unlockAudio, { once: true });

    return () => {
      window.removeEventListener('click', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      window.removeEventListener('touchstart', unlockAudio);
    };
  }, []);

  const playSound = () => {
    if (!soundEnabledRef.current) return;
    try {
      initAudio();
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      [880, 1100, 1320].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.15);
        gain.gain.setValueAtTime(0, ctx.currentTime + i * 0.15);
        gain.gain.linearRampToValueAtTime(0.4, ctx.currentTime + i * 0.15 + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.15 + 0.4);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.15);
        osc.stop(ctx.currentTime + i * 0.15 + 0.4);
      });
    } catch (e) {
      console.warn('Audio alert error:', e);
    }
  };

  // Toggle Auto-Print Kitchen KOT
  const handleToggleAutoPrintKitchen = async () => {
    const nextVal = !autoPrintKitchenEnabled;
    setAutoPrintKitchenEnabled(nextVal);
    saveStoredPrinterConfig({ autoPrintKot: nextVal });

    try {
      const s = await getSettings();
      if (s) {
        await updateSettings({
          ...s,
          printer: {
            ...s.printer,
            autoPrintKot: nextVal,
          },
        });
      }
    } catch {
      // ignore
    }

    addToast(
      nextVal ? 'success' : 'info',
      `Auto-Print Kitchen KOT turned ${nextVal ? 'ON (1 copy per incoming order)' : 'OFF'}`
    );
  };

  // Toggle Auto-Print Front Desk (Customer Bill)
  const handleToggleAutoPrintFrontDesk = async () => {
    const nextVal = !autoPrintFrontDeskEnabled;
    setAutoPrintFrontDeskEnabled(nextVal);
    saveStoredPrinterConfig({
      autoPrintFrontDesk: nextVal,
      autoBillDelayMinutes: autoBillDelayMinutes,
      frontDeskPrintMode: 'bill_only',
    });

    try {
      const s = await getSettings();
      if (s) {
        await updateSettings({
          ...s,
          printer: {
            ...s.printer,
            autoPrintFrontDesk: nextVal,
            autoBillDelayMinutes: autoBillDelayMinutes,
            frontDeskPrintMode: 'bill_only',
          },
        });
      }
    } catch {
      // ignore
    }

    addToast(
      nextVal ? 'success' : 'info',
      `Auto Bill turned ${nextVal ? `ON (${autoBillDelayMinutes === 0 ? 'Insta' : `${autoBillDelayMinutes}m delay`})` : 'OFF'}`
    );
  };

  // Set Auto Bill Timing Preset: null (OFF), 0 (Insta), 1, 3, 5, 7, 10, 15, 20, 25, 30
  const handleSelectAutoBillTiming = async (minutes: number | null) => {
    if (minutes === null) {
      setAutoPrintFrontDeskEnabled(false);
      saveStoredPrinterConfig({ autoPrintFrontDesk: false });
      try {
        const s = await getSettings();
        if (s) {
          await updateSettings({
            ...s,
            printer: {
              ...s.printer,
              autoPrintFrontDesk: false,
            },
          });
        }
      } catch {
        // ignore
      }
      addToast('info', 'Auto Bill turned OFF');
      setShowAutoBillPopover(false);
      return;
    }

    setAutoPrintFrontDeskEnabled(true);
    setAutoBillDelayMinutes(minutes);
    saveStoredPrinterConfig({
      autoPrintFrontDesk: true,
      autoBillDelayMinutes: minutes,
      frontDeskPrintMode: 'bill_only',
    });

    try {
      const s = await getSettings();
      if (s) {
        await updateSettings({
          ...s,
          printer: {
            ...s.printer,
            autoPrintFrontDesk: true,
            autoBillDelayMinutes: minutes,
            frontDeskPrintMode: 'bill_only',
          },
        });
      }
    } catch {
      // ignore
    }

    const label = minutes === 0 ? 'Insta (immediately on order)' : `${minutes} min after order`;
    addToast('success', `Auto Bill timing set to ${label}`);
    setShowAutoBillPopover(false);
  };

  // Polling loop with rock-solid auto-print of exactly ONE copy per order
  useEffect(() => {
    let isMounted = true;

    const checkOrdersAndAutoPrint = async () => {
      if (isPollingRef.current) return;
      isPollingRef.current = true;

      try {
        const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
        if (!isOnline) {
          const merged = await mergeWithOfflineOrders(orders);
          if (isMounted) setOrders(merged);
          return;
        }

        const currentTimestamp = await getLatestOrderTimestamp();
        const prevTimestamp = lastTimestampRef.current;
        const isFirstPoll = prevTimestamp === '0';

        if (isFirstPoll || currentTimestamp !== prevTimestamp) {
          const freshOrders = await getOrders();
          const merged = await mergeWithOfflineOrders(freshOrders);
          if (!isMounted) return;
          setOrders(merged);

          if (!isFirstPoll && currentTimestamp !== prevTimestamp) {
            playSound();
          }

          // Automated order status progression (auto-printing handled exclusively by AdminBackgroundPrinter)
          const now = Date.now();
          for (const order of freshOrders) {
            if (!order || !order.id) continue;
            const createdAt = Number(order.createdAt) || now;
            const updatedAt = Number(order.updatedAt) || createdAt;
            if (order.status === 'New' && now - createdAt >= 45000) {
              handleUpdateStatus(order.id, 'Preparing');
            } else if (order.status === 'Preparing' && now - updatedAt >= 15 * 60 * 1000) {
              handleUpdateStatus(order.id, 'Completed');
            }
          }

          lastTimestampRef.current = currentTimestamp;
          setLastTimestamp(currentTimestamp);
        }
      } catch (e) {
        console.error('Polling error', e);
      } finally {
        isPollingRef.current = false;
      }
    };

    checkOrdersAndAutoPrint();
    const interval = setInterval(checkOrdersAndAutoPrint, 4000);

    const handleVisibility = () => {
      if (!document.hidden) {
        checkOrdersAndAutoPrint();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      isMounted = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  useEffect(() => {
    let baseOrders = Array.isArray(initialOrders) && initialOrders.length > 0 ? initialOrders : [];
    if (baseOrders.length === 0 && typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('hotel_pos_cached_active_orders');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            baseOrders = parsed;
          }
        }
      } catch {}
    }
    mergeWithOfflineOrders(baseOrders).then(setOrders);
  }, [initialOrders]);

  // Cache latest active orders locally for instant offline hydration on refresh
  useEffect(() => {
    if (typeof window !== 'undefined' && Array.isArray(orders) && orders.length > 0) {
      try {
        localStorage.setItem('hotel_pos_cached_active_orders', JSON.stringify(orders));
      } catch {}
    }
  }, [orders]);

  const handleUpdateStatus = async (id: string, newStatus: string, reason?: string) => {
    const now = Date.now();
    const cleanReason = String(reason || 'Cancelled by staff').trim();
    // 1. Optimistic UI update
    setOrders(prev =>
      prev.map(o => {
        if (o.id === id) {
          return {
            ...o,
            status: newStatus,
            updatedAt: now,
            isSettled: newStatus === 'Cancelled' ? true : o.isSettled,
            cancelledAt: newStatus === 'Cancelled' ? now : o.cancelledAt,
            cancelReason: newStatus === 'Cancelled' ? cleanReason : o.cancelReason,
            pendingKotBatch: newStatus === 'Cancelled' ? null : o.pendingKotBatch,
          };
        }
        return o;
      })
    );

    // 2. Check if this is an offline order pending in local queue
    try {
      const offlineOrders = await OfflineStorage.getOfflineOrdersQueue();
      const offlineMatch = offlineOrders.find(o => o.id === id);
      if (offlineMatch) {
        offlineMatch.status = newStatus as any;
        if (newStatus === 'Cancelled') {
          offlineMatch.isSettled = true;
          (offlineMatch as any).cancelReason = cleanReason;
        }
        await OfflineStorage.saveOfflineOrder(offlineMatch);
        offlineSyncEngine.broadcastQueueChange();
        addToast('info', `Order status updated locally to ${newStatus}`);
        return;
      }
    } catch {
      // ignore
    }

    // 3. Update server order or queue offline update if unreachable
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (isOnline) {
      try {
        await updateOrderStatus(id, newStatus, cleanReason);
        addToast('info', `Order status updated to ${newStatus}`);
      } catch (err) {
        console.warn('updateOrderStatus failed, queuing offline status update:', err);
        await OfflineStorage.queueOfflineStatusUpdate(id, newStatus);
        offlineSyncEngine.broadcastQueueChange();
        addToast('info', `Status updated offline (Queued for sync)`);
      }
    } else {
      await OfflineStorage.queueOfflineStatusUpdate(id, newStatus);
      offlineSyncEngine.broadcastQueueChange();
      addToast('info', `Status updated offline (Queued for sync)`);
    }
  };

  const handleConfirmCancelOrder = async (cleanReason: string) => {
    if (!cancellingOrder) return;
    const targetOrder = cancellingOrder;
    try {
      await handleUpdateStatus(targetOrder.id, 'Cancelled', cleanReason);
      try {
        await PrinterService.printKOTCancellation({
          id: targetOrder.id,
          tableNumber: targetOrder.tableNumber,
          items: targetOrder.items,
        });
        addToast('info', `Order ${targetOrder.id} cancelled & kitchen void ticket printed.`);
      } catch (err) {
        console.warn('Failed to print cancellation ticket:', err);
      }
    } catch (err: any) {
      addToast('error', `Failed to cancel order: ${err?.message || 'Error'}`);
    } finally {
      setCancellingOrder(null);
    }
  };

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        await offlineSyncEngine.triggerSync();
      }
      const [freshOrders, freshSummary] = await Promise.all([
        getOrders(),
        getDailySalesSummary(),
      ]);
      const merged = await mergeWithOfflineOrders(freshOrders);
      setOrders(merged);
      setDailySummary(freshSummary);
      addToast('info', 'Orders and shift metrics refreshed');
    } catch {
      try {
        const freshOrders = await getOrders();
        const merged = await mergeWithOfflineOrders(freshOrders);
        setOrders(merged);
        addToast('info', 'Orders refreshed');
      } catch {
        const merged = await mergeWithOfflineOrders(orders);
        setOrders(merged);
        addToast('info', 'Viewing local orders (Offline)');
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  const toggleSoundAlerts = () => {
    const nextVal = !soundEnabled;
    setSoundEnabled(nextVal);
    try {
      localStorage.setItem('hotel_pos_order_sound_enabled', String(nextVal));
    } catch {}

    if (nextVal) {
      initAudio();
      setTimeout(playSound, 80);
      addToast('success', 'Audio alerts enabled for new orders');
    } else {
      addToast('info', 'Audio alerts muted');
    }
  };

  // Direct 1-Click Print KOT (1 Copy)
  const handleDirectPrintKOT = async (order: any) => {
    const tableLabel = order.tableNumber?.toLowerCase().includes('takeaway') ? 'Takeaway' : `Table ${order.tableNumber}`;
    setPrintingOrderId(order.id);
    setPrintingAction('kot');
    addToast('info', `Printing KOT for ${tableLabel}...`);

    try {
      // Mark order so auto-print doesn't duplicate it
      autoPrintedIdsRef.current.add(order.id);

      const isDup = (order.kotPrintCount || 0) > 0;
      
      // Select the correct batch: pending batch takes precedence, then latest batch, or batch 1
      let targetBatch: any = null;
      if (order.pendingKotBatch) {
        targetBatch = order.pendingKotBatch;
      } else if (Array.isArray(order.kotBatches) && order.kotBatches.length > 0) {
        targetBatch = order.kotBatches[order.kotBatches.length - 1];
      }

      const isAddon = Boolean(
        targetBatch?.isAddon ||
        targetBatch?.type === 'RUNNING' ||
        (targetBatch?.batchNumber && targetBatch.batchNumber > 1) ||
        (order.isMerged && order.totalRounds && order.totalRounds > 1)
      );

      const kotBatch: KOTBatch = targetBatch ? {
        id: targetBatch.id || `${order.id}-b${targetBatch.batchNumber || 1}`,
        batchNumber: targetBatch.batchNumber || 1,
        timestamp: targetBatch.timestamp || order.createdAt || Date.now(),
        orderId: order.id,
        tableNumber: String(targetBatch.tableNumber || order.tableNumber || '1'),
        type: isAddon ? 'RUNNING' : 'NEW',
        isAddon,
        items: targetBatch.items || order.items || [],
      } : {
        id: `${order.id}-b1`,
        batchNumber: 1,
        timestamp: order.createdAt || Date.now(),
        orderId: order.id,
        tableNumber: String(order.tableNumber || '1'),
        type: 'NEW' as const,
        isAddon: false,
        items: order.items || [],
      };

      const kitchenPrinter = printerConfig?.kitchenPrinterName || printerConfig?.windowsPrinterName || '';
      const res = await PrinterService.printKOT(kotBatch, isDup, {
        ...printerConfig,
        windowsPrinterName: kitchenPrinter,
      });
      if (res.success) {
        await recordOrderPrint(order.id, 'kot');
        const fresh = await getOrders();
        setOrders(fresh);
        const batchTag = isAddon ? `Add-on Round #${kotBatch.batchNumber}` : 'Initial';
        addToast('success', `KOT (${batchTag}) printed for ${tableLabel} ${kitchenPrinter ? `(${kitchenPrinter})` : ''}`);
      } else {
        addToast('error', res.message || 'Failed to print KOT');
      }
    } catch (err: any) {
      addToast('error', err.message || 'Error printing KOT');
    } finally {
      setPrintingOrderId(null);
      setPrintingAction(null);
    }
  };

  // Direct 1-Click Print Bill (1 Copy)
  const handleDirectPrintBill = async (order: any) => {
    const tableLabel = order.tableNumber?.toLowerCase().includes('takeaway') ? 'Takeaway' : `Table ${order.tableNumber}`;
    setPrintingOrderId(order.id);
    setPrintingAction('bill');
    addToast('info', `Printing Bill for ${tableLabel}...`);

    try {
      const isMergedBill = Boolean(
        order.isMerged ||
        (Array.isArray(order.kotBatches) && order.kotBatches.length > 1) ||
        (order.totalRounds && order.totalRounds > 1)
      );
      const totalRounds = order.totalRounds || (Array.isArray(order.kotBatches) ? order.kotBatches.length : 1);

      const normalizedOrder = {
        id: order.id,
        invoiceNo: order.invoiceNo,
        tableNumber: order.tableNumber,
        orderType: order.orderType || 'Dine-In',
        items: order.items || [],
        subtotal: order.subtotal || order.totalAmount,
        discountAmount: order.discountAmount || 0,
        taxAmount: order.taxAmount || 0,
        roundOff: order.roundOff,
        totalAmount: order.totalAmount,
        paymentMode: order.paymentMode || 'Cash',
        status: order.status || 'New',
        createdAt: order.createdAt || Date.now(),
        isMerged: isMergedBill,
        totalRounds,
        hasAddons: Boolean(order.hasAddons || isMergedBill),
        kotBatches: order.kotBatches,
      };

      const frontDeskPrinter = printerConfig?.frontDeskPrinterName || printerConfig?.windowsPrinterName || '';
      const res = await PrinterService.printCustomerBill(
        normalizedOrder,
        restaurantDetails,
        (order.printCount || 0) > 0,
        {
          ...printerConfig,
          windowsPrinterName: frontDeskPrinter,
        }
      );

      if (res.success) {
        await recordOrderPrint(order.id, 'bill');
        const fresh = await getOrders();
        setOrders(fresh);
        addToast('success', `Customer Bill ${isMergedBill ? `(Merged, ${totalRounds} Rounds)` : ''} printed for ${tableLabel} ${frontDeskPrinter ? `(${frontDeskPrinter})` : ''}`);
      } else {
        addToast('error', res.message || 'Failed to print Bill');
      }
    } catch (err: any) {
      addToast('error', err.message || 'Error printing Bill');
    } finally {
      setPrintingOrderId(null);
      setPrintingAction(null);
    }
  };

  // Direct 1-Click Print Both KOT & Bill (1 Copy each)
  const handleDirectPrintBoth = async (order: any) => {
    const tableLabel = order.tableNumber?.toLowerCase().includes('takeaway') ? 'Takeaway' : `Table ${order.tableNumber}`;
    setPrintingOrderId(order.id);
    setPrintingAction('both');
    addToast('info', `Printing KOT & Bill for ${tableLabel}...`);

    try {
      autoPrintedIdsRef.current.add(order.id);

      // Select batch
      let targetBatch: any = null;
      if (order.pendingKotBatch) {
        targetBatch = order.pendingKotBatch;
      } else if (Array.isArray(order.kotBatches) && order.kotBatches.length > 0) {
        targetBatch = order.kotBatches[order.kotBatches.length - 1];
      }

      const isAddon = Boolean(
        targetBatch?.isAddon ||
        targetBatch?.type === 'RUNNING' ||
        (targetBatch?.batchNumber && targetBatch.batchNumber > 1) ||
        (order.isMerged && order.totalRounds && order.totalRounds > 1)
      );

      const kotBatch: KOTBatch = targetBatch ? {
        id: targetBatch.id || `${order.id}-b${targetBatch.batchNumber || 1}`,
        batchNumber: targetBatch.batchNumber || 1,
        timestamp: targetBatch.timestamp || order.createdAt || Date.now(),
        orderId: order.id,
        tableNumber: String(targetBatch.tableNumber || order.tableNumber || '1'),
        type: isAddon ? 'RUNNING' : 'NEW',
        isAddon,
        items: targetBatch.items || order.items || [],
      } : {
        id: `${order.id}-b1`,
        batchNumber: 1,
        timestamp: order.createdAt || Date.now(),
        orderId: order.id,
        tableNumber: String(order.tableNumber || '1'),
        type: 'NEW' as const,
        isAddon: false,
        items: order.items || [],
      };

      const isMergedBill = Boolean(
        order.isMerged ||
        (Array.isArray(order.kotBatches) && order.kotBatches.length > 1) ||
        (order.totalRounds && order.totalRounds > 1)
      );
      const totalRounds = order.totalRounds || (Array.isArray(order.kotBatches) ? order.kotBatches.length : 1);

      const normalizedOrder = {
        id: order.id,
        invoiceNo: order.invoiceNo,
        tableNumber: order.tableNumber,
        orderType: order.orderType || 'Dine-In',
        items: order.items || [],
        subtotal: order.subtotal || order.totalAmount,
        discountAmount: order.discountAmount || 0,
        taxAmount: order.taxAmount || 0,
        roundOff: order.roundOff,
        totalAmount: order.totalAmount,
        paymentMode: order.paymentMode || 'Cash',
        status: order.status || 'New',
        createdAt: order.createdAt || Date.now(),
        isMerged: isMergedBill,
        totalRounds,
        hasAddons: Boolean(order.hasAddons || isMergedBill),
        kotBatches: order.kotBatches,
      };

      const kitchenPrinter = printerConfig?.kitchenPrinterName || printerConfig?.windowsPrinterName || '';
      const frontDeskPrinter = printerConfig?.frontDeskPrinterName || printerConfig?.windowsPrinterName || '';

      // 1. Send KOT to Kitchen printer
      const kotRes = await PrinterService.printKOT(kotBatch, false, {
        ...printerConfig,
        windowsPrinterName: kitchenPrinter,
      });
      if (kotRes.success) {
        await recordOrderPrint(order.id, 'kot');
      }

      // Safe pause to serialize
      await new Promise(r => setTimeout(r, 1000));

      // 2. Send Bill to Front Desk printer
      const billRes = await PrinterService.printCustomerBill(
        normalizedOrder,
        restaurantDetails,
        false,
        {
          ...printerConfig,
          windowsPrinterName: frontDeskPrinter,
        }
      );
      if (billRes.success) {
        await recordOrderPrint(order.id, 'bill');
      }

      const fresh = await getOrders();
      setOrders(fresh);

      if (kotRes.success && billRes.success) {
        addToast('success', `Kitchen KOT & Front Desk Bill printed for ${tableLabel}`);
      } else if (kotRes.success) {
        addToast('info', `Kitchen KOT printed (Bill failed or offline)`);
      } else if (billRes.success) {
        addToast('info', `Front Desk Bill printed (Kitchen KOT failed)`);
      } else {
        addToast('error', 'Failed to print tickets');
      }
    } catch (err: any) {
      addToast('error', err.message || 'Error printing KOT & Bill');
    } finally {
      setPrintingOrderId(null);
      setPrintingAction(null);
    }
  };

  // Direct Test Receipt Print
  const handleTestPrint = async () => {
    addToast('info', 'Printing test ticket to thermal printer...');
    try {
      const res = await PrinterService.printTestReceipt(restaurantDetails.name);
      if (res.success) {
        addToast('success', 'Test ticket printed successfully');
      } else {
        addToast('error', res.message || 'Test print failed');
      }
    } catch (e: any) {
      addToast('error', e.message || 'Test print failed');
    }
  };

  // Direct Daily Z-Report Print
  const handlePrintZReport = async () => {
    setIsPrintingZReport(true);
    addToast('info', 'Printing daily Z-Report...');
    try {
      const summary = await getDailySalesSummary();
      const res = await PrinterService.printZReport(summary, restaurantDetails.name);
      if (res.success) {
        addToast('success', 'Daily Z-Report printed successfully');
      } else {
        addToast('error', res.message || 'Failed to print Z-Report');
      }
    } catch (e: any) {
      addToast('error', 'Failed to print Daily Z-Report: ' + e.message);
    } finally {
      setIsPrintingZReport(false);
    }
  };

  const isNewStatus = (s?: string) => String(s || '').toLowerCase().trim() === 'new';
  const isPreparingStatus = (s?: string) => String(s || '').toLowerCase().trim() === 'preparing';
  const isCompletedStatus = (s?: string) => {
    const str = String(s || '').toLowerCase().trim();
    return str === 'completed' || str === 'ready' || str === 'served';
  };
  const isCancelledStatus = (s?: string) => String(s || '').toLowerCase().trim() === 'cancelled';

  // Filter orders by date (current day live orders only) and type filters
  const currentBusinessDate = getBusinessDateKey();
  const filteredOrders = useMemo(() => {
    return orders.filter(o => {
      if (!o) return false;

      // Strict UI Requirement: Show only current day's live orders in the Live Orders section
      const orderDateKey = o.businessDateKey || getBusinessDateKey(o.createdAt || Date.now());
      const isToday = orderDateKey === currentBusinessDate;
      const isUnsettledTable = !o.isSettled && !isCancelledStatus(o.status) && !isCompletedStatus(o.status);
      if (!isToday && !isUnsettledTable) {
        return false;
      }

      // Filter tab
      if (orderFilter === 'running') {
        if (isCompletedStatus(o.status) || isCancelledStatus(o.status) || o.isSettled) return false;
      } else if (orderFilter === 'billed') {
        if (isCancelledStatus(o.status) || (!o.invoiceNo && !o.isSettled)) return false;
      } else if (orderFilter === 'cancelled') {
        if (!isCancelledStatus(o.status)) return false;
      } else if (orderFilter === 'takeaway') {
        if (!String(o.tableNumber || '').toLowerCase().includes('takeaway')) return false;
      } else if (orderFilter === 'dinein') {
        if (String(o.tableNumber || '').toLowerCase().includes('takeaway')) return false;
      }

      // Search query filter (Order ID, Invoice No, Table, Customer Name, Items)
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const oid = String(o.id || '').toLowerCase();
        const inv = String(o.invoiceNo || '').toLowerCase();
        const table = String(o.tableNumber || '').toLowerCase();
        const cust = String(o.customerName || '').toLowerCase();
        const waiter = String(o.waiterName || '').toLowerCase();
        const items = Array.isArray(o.items) ? o.items.map((i: any) => String(i.name || '').toLowerCase()).join(' ') : '';

        const matchesOid = oid.includes(q) || oid.replace(/^ord-/, '').includes(q.replace(/^ord-/, ''));
        const matchesInv = inv.includes(q) || inv.replace(/^inv-/, '').includes(q.replace(/^inv-/, ''));
        const matchesTable = table.includes(q) || `table ${table}`.includes(q) || `t${table}`.includes(q);
        const matchesCust = cust.includes(q);
        const matchesItems = items.includes(q);

        return matchesOid || matchesInv || matchesTable || matchesCust || matchesItems || waiter.includes(q);
      }

      return true;
    });
  }, [orders, orderFilter, searchQuery]);

  const newOrders = useMemo(() => filteredOrders.filter(o => isNewStatus(o.status)), [filteredOrders]);
  const preparingOrders = useMemo(() => filteredOrders.filter(o => isPreparingStatus(o.status)), [filteredOrders]);

  // All completed orders, sorted by most recently finished/updated first
  const allCompletedOrders = useMemo(() => {
    return filteredOrders
      .filter(o => isCompletedStatus(o.status))
      .sort((a, b) => {
        const timeB = Number(b.updatedAt || b.createdAt || 0);
        const timeA = Number(a.updatedAt || a.createdAt || 0);
        return timeB - timeA;
      });
  }, [filteredOrders]);

  // All cancelled orders, sorted by most recently cancelled first
  const cancelledOrders = useMemo(() => {
    return filteredOrders
      .filter(o => isCancelledStatus(o.status))
      .sort((a, b) => {
        const timeB = Number(b.cancelledAt || b.updatedAt || b.createdAt || 0);
        const timeA = Number(a.cancelledAt || a.updatedAt || a.createdAt || 0);
        return timeB - timeA;
      });
  }, [filteredOrders]);

  const runningOrdersCount = useMemo(() => {
    return filteredOrders.filter(o => !isCompletedStatus(o.status) && !isCancelledStatus(o.status) && !o.isSettled).length;
  }, [filteredOrders]);

  const totalCancelledCount = useMemo(() => {
    return filteredOrders.filter(o => isCancelledStatus(o.status)).length;
  }, [filteredOrders]);

  // Calculate orders completed in today's business shift (2:00 AM local rollover)
  const completedTodayInSession = allCompletedOrders.filter(o => {
    const t = o.updatedAt || o.createdAt;
    if (!t) return true;
    return getBusinessDateKey(t) === currentBusinessDate;
  });

  // Authoritative total Done Today count (combines live session orders and server daily shift metrics)
  const totalDoneTodayCount = Math.max(
    completedTodayInSession.length,
    Number(dailySummary?.completedOrders) || 0
  );

  const totalDoneTodayRevenue = completedTodayInSession.reduce(
    (sum, o) => sum + (Number(o.totalAmount) || 0),
    0
  );

  // Latest 10 card previews
  const latestCompletedPreviews = showAllCompleted
    ? allCompletedOrders
    : allCompletedOrders.slice(0, 10);

  const renderOrderCard = (order: any) => {
    const isCompleted = isCompletedStatus(order.status);
    const isPrep = isPreparingStatus(order.status);
    const isNew = isNewStatus(order.status);
    const isCancelled = isCancelledStatus(order.status);

    return (
      <div
        key={order.id}
        className={`bg-card border rounded-2xl shadow-xs overflow-hidden flex flex-col transition-all hover:shadow-md ${
          isCancelled
            ? 'border-rose-500/40 hover:border-rose-500/70 shadow-rose-500/5 bg-rose-500/[0.02]'
            : isCompleted
            ? 'border-emerald-500/30 hover:border-emerald-500/60'
            : isPrep
            ? 'border-amber-500/40 hover:border-amber-500/70 shadow-amber-500/5'
            : 'border-blue-500/40 hover:border-blue-500/70 shadow-blue-500/5'
        }`}
      >
        {/* Top Ticket Header Banner */}
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            isCancelled
              ? 'bg-rose-500/15 border-rose-500/30'
              : isNew
              ? 'bg-blue-500/10 border-blue-500/20'
              : isPrep
              ? 'bg-amber-500/10 border-amber-500/20'
              : 'bg-emerald-500/10 border-emerald-500/20'
          }`}
        >
          <div className="flex items-center gap-2 flex-wrap">
            {/* Table / Parcel Identifier */}
            <span className={`px-2.5 py-1 rounded-lg text-xs font-bold font-mono shadow-xs flex items-center gap-1.5 ${
              order.tableNumber?.toLowerCase().includes('takeaway')
                ? 'bg-blue-600 text-white'
                : 'bg-red-600 text-white ring-1 ring-red-500/30'
            }`}>
              {order.tableNumber?.toLowerCase().includes('takeaway') ? (
                <>
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>Parcel{order.customerName && order.customerName !== 'Guest' ? ` • ${order.customerName}` : ''}</span>
                </>
              ) : (
                <>
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>T{order.tableNumber}{order.customerName && order.customerName !== 'Guest' ? ` • ${order.customerName}` : ''}{order.waiterName ? ` • Waiter: ${order.waiterName}` : ''}</span>
                </>
              )}
            </span>

            {/* Clearly Identified Order Tracking ID Badge */}
            <span
              className="text-[11px] font-mono font-bold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 px-2 py-0.5 rounded-md flex items-center gap-1 shadow-2xs"
              title={`Order Tracking ID: ${order.id}`}
            >
              <Tag className="w-3 h-3 text-indigo-500" />
              <span>{order.id}</span>
            </span>

            {/* Clearly Identified Official Tax Invoice Badge (if settled/billed) */}
            {order.invoiceNo ? (
              <span
                className="text-[11px] font-mono font-bold bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-500/35 px-2 py-0.5 rounded-md flex items-center gap-1 shadow-2xs"
                title={`Official Tax Invoice: #${order.invoiceNo}`}
              >
                <Receipt className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                <span>Inv: #{order.invoiceNo}</span>
              </span>
            ) : (
              <span
                className="text-[10px] font-mono font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 px-1.5 py-0.5 rounded-md"
                title="Running dining order (Invoice generated upon settlement)"
              >
                Running
              </span>
            )}

            {(order.isMerged || (Array.isArray(order.kotBatches) && order.kotBatches.length > 1)) && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30 px-1.5 py-0.5 rounded-md shadow-2xs">
                🔄 Merged ({order.kotBatches?.length || order.totalRounds || 2} Rounds)
              </span>
            )}
            {(order.isOffline || (order.id && String(order.id).startsWith('ORD-OFF'))) && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded-md shadow-2xs">
                <WifiOff className="w-2.5 h-2.5 text-amber-600" /> Offline
              </span>
            )}
            {isCompleted && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded-md shadow-2xs">
                <CheckCircle className="w-2.5 h-2.5" /> Served
              </span>
            )}
            {isCancelled && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/40 px-2 py-0.5 rounded-md shadow-2xs">
                <XCircle className="w-2.5 h-2.5" /> CANCELLED
              </span>
            )}
            {/* Auto Bill Timing Status Badge */}
            {autoPrintFrontDeskEnabled && !order.invoiceNo && !order.billPrintCount && !order.printCount && !isCompleted && !isCancelled && (() => {
              const delayMs = (autoBillDelayMinutes || 0) * 60 * 1000;
              const orderTime = Number(order.createdAt) || Date.now();
              const elapsed = Date.now() - orderTime;
              const remainingMs = Math.max(0, delayMs - elapsed);
              const remainingMins = Math.ceil(remainingMs / 60000);

              if (delayMs > 0 && remainingMs > 0) {
                return (
                  <span
                    className="inline-flex items-center gap-1 text-[10px] font-bold bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30 px-1.5 py-0.5 rounded-md shadow-2xs"
                    title={`Auto Bill scheduled to print in ${remainingMins} minute${remainingMins > 1 ? 's' : ''}`}
                  >
                    <Clock className="w-2.5 h-2.5 animate-pulse text-blue-600 dark:text-blue-400" />
                    <span>Auto Bill: {remainingMins}m</span>
                  </span>
                );
              }
              return (
                <span
                  className="inline-flex items-center gap-1 text-[10px] font-bold bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30 px-1.5 py-0.5 rounded-md shadow-2xs"
                  title="Auto Bill ready or printing"
                >
                  <Receipt className="w-2.5 h-2.5 text-blue-600 dark:text-blue-400" />
                  <span>Auto Bill: {autoBillDelayMinutes === 0 ? 'Insta' : 'Ready'}</span>
                </span>
              );
            })()}
          </div>
          <div className="flex items-center gap-2.5">
            {(order.updatedAt || order.createdAt) && (
              <span
                className="flex items-center gap-1 text-[11px] text-muted-foreground font-medium"
                title={new Date(order.updatedAt || order.createdAt).toLocaleTimeString()}
              >
                <Clock className="w-3 h-3 text-muted-foreground/70" />
                {timeAgo(order.updatedAt || order.createdAt)}
              </span>
            )}
            <span className="font-black text-sm font-mono text-foreground">₹{order.totalAmount}</span>
          </div>
        </div>

        {/* Items List - Prominent Quantities & Professional FSSAI Dietary Badge */}
        <div className="px-4 py-3 space-y-2 flex-1 bg-background/50">
          {order.items?.map((item: any, idx: number) => {
            const isVeg = item.dietary === 'Veg';
            const isVoided = Boolean(item.isVoided);
            const canVoid = !isVoided && order.status !== 'Cancelled' && !order.isSettled;

            return (
              <div key={idx} className={`flex justify-between items-center text-xs ${isVoided ? 'opacity-60' : ''}`}>
                <span className="flex items-center gap-2 min-w-0">
                  <span className={`${isVoided ? 'bg-slate-400 dark:bg-slate-700' : 'bg-slate-900 dark:bg-slate-100'} text-white dark:text-slate-900 font-mono font-black text-xs px-2 py-0.5 rounded-md min-w-[28px] text-center shrink-0 border border-slate-700 dark:border-slate-300 shadow-2xs`}>
                    [ {item.quantity}× ]
                  </span>
                  <span
                    className={`w-3.5 h-3.5 rounded-xs border flex items-center justify-center p-0.5 shrink-0 ${
                      isVeg ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30' : 'border-red-600 bg-red-50 dark:bg-red-950/30'
                    }`}
                    title={item.dietary || 'Non-Veg'}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${isVeg ? 'bg-emerald-600' : 'bg-red-600'}`} />
                  </span>
                  <span className={`font-bold truncate ${isVoided ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                    {item.name}
                  </span>
                  {isVoided && (
                    <span className="text-[9px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30 px-1 py-0.5 rounded shrink-0">
                      VOID: {item.voidReason || 'Cancelled'}
                    </span>
                  )}
                  {!isVoided && item.batchNumber && item.batchNumber > 1 && (
                    <span className="text-[9px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-1 py-0.5 rounded font-mono shrink-0">
                      Add-on #{item.batchNumber}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-1.5 shrink-0 ml-2">
                  <span className={`font-mono font-semibold text-[11px] ${isVoided ? 'line-through text-muted-foreground/60' : 'text-muted-foreground'}`}>
                    ₹{item.price * item.quantity}
                  </span>
                  {canVoid && (
                    <button
                      type="button"
                      onClick={() => {
                        setVoidModalItem({
                          orderId: order.id,
                          item,
                          itemIndex: idx,
                        });
                        setVoidReason('Kitchen Out of Stock');
                      }}
                      className="p-1 rounded-md text-muted-foreground/60 hover:text-rose-600 hover:bg-rose-500/10 transition-colors cursor-pointer"
                      title="Void / Cancel this item"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </span>
              </div>
            );
          })}
        </div>

        {/* Direct Thermal Print Toolbar */}
        <div className="px-4 py-2 border-t border-border/80 bg-muted/20 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            {order.paymentMode && (
              <span className="bg-muted px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider text-muted-foreground border border-border/60 flex items-center gap-1.5">
                {String(order.paymentMode).toLowerCase().includes('upi') ? (
                  <QrCode className="w-3 h-3 text-blue-500" />
                ) : String(order.paymentMode).toLowerCase().includes('card') ? (
                  <CreditCard className="w-3 h-3 text-purple-500" />
                ) : (
                  <Banknote className="w-3 h-3 text-emerald-500" />
                )}
                <span>{order.paymentMode}</span>
              </span>
            )}
            {order.kotPrintCount ? (
              <span className="bg-amber-500/10 text-amber-700 dark:text-amber-300 font-bold px-2 py-0.5 rounded-md text-[10px] border border-amber-500/20">
                KOT ×{order.kotPrintCount}
              </span>
            ) : null}
            {order.printCount ? (
              <span className="bg-blue-500/10 text-blue-700 dark:text-blue-300 font-bold px-2 py-0.5 rounded-md text-[10px] border border-blue-500/20">
                Bill ×{order.printCount}
              </span>
            ) : null}
            {!order.kotPrintCount && !order.printCount && !order.paymentMode && (
              <span className="text-muted-foreground/80 font-medium text-[10px]">Print Ready</span>
            )}
          </div>

          <div className="flex items-center gap-1.5 ml-auto">
            <button
              onClick={() => handleDirectPrintKOT(order)}
              disabled={printingOrderId === order.id}
              className={`px-2.5 py-1.5 rounded-lg border font-bold text-xs flex items-center gap-1.5 transition-all disabled:opacity-50 active:scale-95 cursor-pointer shadow-2xs ${
                order.pendingKotBatch
                  ? 'border-amber-500 bg-amber-500 text-white animate-pulse'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20'
              }`}
              title={order.pendingKotBatch ? `Print Pending Add-on KOT (Round #${order.pendingKotBatch.batchNumber})` : 'Direct Print Kitchen Ticket (KOT)'}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>
                {order.pendingKotBatch
                  ? `Add-on KOT #${order.pendingKotBatch.batchNumber}`
                  : (order.isMerged && (order.totalRounds || 1) > 1)
                  ? `KOT (R#${order.totalRounds})`
                  : 'KOT'}
              </span>
            </button>
            <button
              onClick={() => handleDirectPrintBill(order)}
              disabled={printingOrderId === order.id}
              className="px-2.5 py-1.5 rounded-lg border border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 font-bold text-xs flex items-center gap-1.5 transition-all disabled:opacity-50 active:scale-95 cursor-pointer shadow-2xs"
              title="Direct Print 1 copy of Customer Bill"
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>{order.isMerged ? `Merged Bill (${order.totalRounds || 2}R)` : 'Bill'}</span>
            </button>
            <button
              onClick={() => handleDirectPrintBoth(order)}
              disabled={printingOrderId === order.id}
              className="px-2.5 py-1.5 rounded-lg border border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-300 hover:bg-purple-500/20 font-bold text-xs flex items-center gap-1.5 transition-all disabled:opacity-50 active:scale-95 cursor-pointer shadow-2xs"
              title="Direct Print Both KOT & Bill (1 copy each)"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Both</span>
            </button>
          </div>
        </div>

        {/* Interactive Status Indicator & Action Bar */}
        <div className="flex items-center justify-between gap-2 px-4 pb-3.5 pt-2.5 bg-muted/15 border-t border-border/70">
          {isCancelled ? (
            <div className="flex-1 flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
              <div className="flex items-center gap-2 bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 px-3 py-2 rounded-xl text-xs font-bold min-h-[42px] flex-1 min-w-0">
                <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold">Order Cancelled</div>
                  <div className="text-[10px] font-normal text-muted-foreground truncate">
                    {order.cancelReason || 'Cancelled by staff'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await PrinterService.printKOTCancellation({
                      id: order.id,
                      tableNumber: order.tableNumber,
                      items: order.items,
                    });
                    addToast('info', `Reprinted cancellation ticket for ${order.id}`);
                  } catch (err) {
                    console.warn('Failed to print cancellation ticket:', err);
                  }
                }}
                className="px-3 py-2 border border-rose-500/30 text-rose-600 hover:bg-rose-500/10 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer shadow-2xs active:scale-95"
                title="Reprint Kitchen Cancellation Ticket"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Reprint Void</span>
              </button>
            </div>
          ) : (
            <>
              {isNew && (
                <button
                  onClick={() => handleUpdateStatus(order.id, 'Preparing')}
                  className="flex-1 flex items-center justify-between gap-2 bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2.5 rounded-xl text-xs font-black shadow-sm transition-all active:scale-95 cursor-pointer min-h-[42px] group"
                  title="Send order to Kitchen now"
                >
                  <div className="flex items-center gap-2 truncate">
                    <ChefHat className="w-4 h-4 shrink-0" />
                    <span className="truncate">Send to Kitchen</span>
                  </div>
                  <span className="text-[10px] font-black uppercase opacity-90 group-hover:translate-x-0.5 transition-transform flex items-center">
                    Start &rarr;
                  </span>
                </button>
              )}
              {isPrep && (
                <button
                  onClick={() => handleUpdateStatus(order.id, 'Completed')}
                  className="flex-1 flex items-center justify-between gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2.5 rounded-xl text-xs font-black shadow-sm transition-all active:scale-95 cursor-pointer min-h-[42px] group"
                  title="Mark order Ready and Served"
                >
                  <div className="flex items-center gap-2 truncate">
                    <CheckCircle className="w-4 h-4 shrink-0" />
                    <span className="truncate">Mark Ready &amp; Served</span>
                  </div>
                  <span className="text-[10px] font-black uppercase opacity-90 group-hover:translate-x-0.5 transition-transform flex items-center">
                    Done &rarr;
                  </span>
                </button>
              )}
              {isCompleted && (
                <div className="flex-1 flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 px-3.5 py-2 rounded-xl text-xs font-bold min-h-[42px]">
                  <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="truncate text-xs font-bold">Completed &bull; Served</span>
                </div>
              )}
              {(isNew || isPrep) && (
                <button
                  onClick={() => setCancellingOrder(order)}
                  className="w-10 h-10 flex items-center justify-center border border-red-500/30 text-red-500 hover:bg-red-500/10 rounded-xl active:scale-95 transition-all shrink-0 cursor-pointer"
                  title="Cancel Order (Sends VOID ticket to kitchen)"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={`flex flex-col gap-4 sm:gap-5 w-full transition-all ${
      isKdsFullscreen
        ? 'fixed inset-0 z-[100] bg-background p-4 sm:p-6 overflow-y-auto min-h-screen'
        : 'pb-10'
    }`}>
      {/* Top Operations Bar */}
      <div className="rounded-2xl border border-border/80 bg-card p-3 sm:p-4 shadow-xs flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3">
        {/* Left: Clean Live Indicator & Quick Counts */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-blue-500/10 dark:bg-blue-950/40 border border-blue-500/20 text-blue-700 dark:text-blue-300">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-blue-500"></span>
            </span>
            <span className="text-xs font-black tracking-wider uppercase">Live Orders</span>
          </div>

          <div className="h-5 w-[1px] bg-border hidden sm:block" />

          {/* Active Orders Summary Pill */}
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">
              {newOrders.length + preparingOrders.length} in kitchen
            </span>
            <span>&bull;</span>
            <span>{totalDoneTodayCount} completed</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Full Screen Toggle */}
          <button
            type="button"
            onClick={toggleKdsFullscreen}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-all shadow-xs cursor-pointer ${
              isKdsFullscreen
                ? 'border-blue-500 bg-blue-600 text-white shadow-blue-500/20'
                : 'border-border bg-card hover:bg-muted text-foreground'
            }`}
            title={isKdsFullscreen ? 'Exit Full Screen Mode' : 'Enter Full Screen KDS Mode'}
          >
            {isKdsFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Exit Fullscreen</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Full Screen</span>
              </>
            )}
          </button>
          {/* Offline / Online Network Indicator Pill & Sync Action */}
          {syncState.status === 'syncing' ? (
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30 text-xs font-bold shadow-xs">
              <RefreshCw className="w-3.5 h-3.5 text-blue-600 animate-spin" />
              <span>Syncing...</span>
            </div>
          ) : syncState.status === 'offline' ? (
            <button
              onClick={handleManualRefresh}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-200 border border-amber-500/30 text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-95"
              title="Working Offline. Click to test connection and sync pending orders now."
            >
              <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>
                Offline {syncState.pendingCount > 0 ? `(${syncState.pendingCount} Queued)` : ''}
              </span>
              <span className="text-[10px] underline ml-0.5 opacity-80">Sync</span>
            </button>
          ) : syncState.pendingCount > 0 ? (
            <button
              onClick={handleManualRefresh}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 text-blue-800 dark:text-blue-200 border border-blue-500/30 text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-95"
              title="Online. Pending updates queued for sync. Click to sync immediately."
            >
              <RefreshCw className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>
                Online • {syncState.pendingCount} to Sync
              </span>
            </button>
          ) : (
            <div
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 text-xs font-bold shadow-xs"
              title="Connected to server. Offline-first protection active."
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <Wifi className="w-3.5 h-3.5 text-emerald-600" />
              <span>Online</span>
            </div>
          )}

          <button
            onClick={() => setIsZModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 text-xs font-bold transition-all shadow-xs cursor-pointer"
            title="View, Print & Download 7-Day Z-Reports / Reset Shift"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Z-Reports</span>
          </button>

          <button
            onClick={handleToggleAutoPrintKitchen}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-all shadow-xs cursor-pointer ${
              autoPrintKitchenEnabled
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
                : 'border-border bg-card text-muted-foreground hover:bg-muted'
            }`}
            title="Auto-Print KOT to Kitchen Printer on Order Arrival"
          >
            <ChefHat className={`w-4 h-4 ${autoPrintKitchenEnabled ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}`} />
            <span>Auto KOT: {autoPrintKitchenEnabled ? 'ON' : 'OFF'}</span>
          </button>

          {/* Auto Bill Timing Preset Control */}
          <div className="relative">
            <div className="flex items-center rounded-xl border border-border/80 bg-card overflow-hidden shadow-xs">
              <button
                type="button"
                onClick={handleToggleAutoPrintFrontDesk}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs font-bold transition-all cursor-pointer ${
                  autoPrintFrontDeskEnabled
                    ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 hover:bg-blue-500/25'
                    : 'text-muted-foreground hover:bg-muted'
                }`}
                title="Toggle Auto-Print Front Desk Customer Bill"
              >
                <Receipt className={`w-4 h-4 ${autoPrintFrontDeskEnabled ? 'text-blue-600 dark:text-blue-400' : 'text-muted-foreground'}`} />
                <span>
                  Auto Bill: {autoPrintFrontDeskEnabled ? (autoBillDelayMinutes === 0 ? 'Insta' : `${autoBillDelayMinutes}m`) : 'OFF'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShowAutoBillPopover(!showAutoBillPopover)}
                className={`px-2 py-2 border-l border-border/60 text-xs font-bold transition-all cursor-pointer hover:bg-muted ${
                  autoPrintFrontDeskEnabled ? 'text-blue-700 dark:text-blue-300' : 'text-muted-foreground'
                }`}
                title="Choose Auto Bill Timing (Insta, 1m, 3m, 5m, 7m, 10m, 15m, 20m, 25m, 30m)"
              >
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAutoBillPopover ? 'rotate-180 text-blue-600' : ''}`} />
              </button>
            </div>

            {/* Timing Dropdown / Popover */}
            {showAutoBillPopover && (
              <div className="absolute right-0 top-full mt-2 w-72 bg-card border border-border rounded-2xl shadow-xl p-3 z-50 animate-[fadeIn_0.15s_ease-out]">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-border/80">
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-blue-600" />
                    <span className="font-bold text-xs text-foreground">Auto Bill Timing</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAutoBillPopover(false)}
                    className="p-1 rounded-md text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground mb-2.5 leading-snug">
                  Choose how long after an order is placed before the customer bill prints automatically:
                </p>

                {/* OFF Option */}
                <button
                  type="button"
                  onClick={() => handleSelectAutoBillTiming(null)}
                  className={`w-full py-1.5 px-2.5 rounded-lg text-xs font-bold flex items-center justify-between transition-all mb-2 cursor-pointer ${
                    !autoPrintFrontDeskEnabled
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                      : 'bg-muted/40 text-muted-foreground hover:bg-muted border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-500" />
                    <span>Auto Bill Disabled (OFF)</span>
                  </span>
                  {!autoPrintFrontDeskEnabled && <CheckCircle className="w-3.5 h-3.5 text-rose-600" />}
                </button>

                {/* Timing Grid: Insta, 1, 3, 5, 7, 10, 15, 20, 25, 30 */}
                <div className="grid grid-cols-5 gap-1.5">
                  {(AUTO_BILL_TIMING_OPTIONS || []).map((opt) => {
                    const isSelected = autoPrintFrontDeskEnabled && autoBillDelayMinutes === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleSelectAutoBillTiming(opt.value)}
                        className={`py-1.5 px-1 rounded-lg text-xs font-bold text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                          isSelected
                            ? 'bg-blue-600 text-white shadow-xs ring-2 ring-blue-400'
                            : 'bg-muted/50 hover:bg-muted text-foreground border border-border/60 hover:border-blue-500/50'
                        }`}
                        title={opt.desc}
                      >
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-2.5 pt-2 border-t border-border/60 text-[10px] text-muted-foreground flex items-center justify-between">
                  <span>Current: <strong>{autoPrintFrontDeskEnabled ? (autoBillDelayMinutes === 0 ? 'Insta (0m)' : `${autoBillDelayMinutes}m delay`) : 'OFF'}</strong></span>
                  <span className="text-blue-600 dark:text-blue-400 font-medium">10 Presets</span>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={handleTestPrint}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-card text-foreground hover:bg-muted text-xs font-bold transition-all shadow-xs cursor-pointer"
            title="Direct Print Test Receipt"
          >
            <Printer className="w-4 h-4 text-blue-600" />
            <span className="hidden sm:inline">Test Print</span>
          </button>

          <Link
            href="/admin/settings"
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-card text-foreground hover:bg-muted text-xs font-bold transition-all shadow-xs cursor-pointer"
            title="Hardware & Printer Settings"
          >
            <Sliders className="w-4 h-4 text-blue-600" />
            <span className="hidden sm:inline">Settings</span>
          </Link>

          <button
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            className="flex items-center gap-2 px-3 py-2 rounded-xl border border-border bg-card text-muted-foreground hover:bg-muted text-sm transition-all cursor-pointer"
            title="Refresh Orders"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={toggleSoundAlerts}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl border transition-all shadow-xs text-xs font-bold cursor-pointer ${
              soundEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
            }`}
            title={soundEnabled ? 'Order sound alerts are ON (click to mute)' : 'Order sound alerts are MUTED (click to enable)'}
          >
            {soundEnabled ? (
              <>
                <Volume2 className="w-4 h-4" /> Alerts On
              </>
            ) : (
              <>
                <BellOff className="w-4 h-4" /> Enable Alerts
              </>
            )}
          </button>
        </div>
      </div>

      {/* KPI Stats Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-4">
        {/* New Orders */}
        <div className="relative overflow-hidden bg-card border border-border/80 hover:border-blue-500/50 rounded-2xl p-3.5 sm:p-4 flex items-center gap-3.5 shadow-xs transition-all">
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-500 to-indigo-500" />
          <div className="bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-2xs">
            <Bell className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-2xl sm:text-3xl font-black font-mono text-blue-600 dark:text-blue-400 tracking-tight leading-none">
              {newOrders.length}
            </p>
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mt-1">
              New Orders
            </p>
          </div>
        </div>

        {/* In Kitchen */}
        <div className="relative overflow-hidden bg-card border border-border/80 hover:border-amber-500/50 rounded-2xl p-3.5 sm:p-4 flex items-center gap-3.5 shadow-xs transition-all">
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-amber-500 to-orange-500" />
          <div className="bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-2xs">
            <ChefHat className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-2xl sm:text-3xl font-black font-mono text-amber-600 dark:text-amber-400 tracking-tight leading-none">
              {preparingOrders.length}
            </p>
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mt-1">
              In Kitchen Queue
            </p>
          </div>
        </div>

        {/* Done Today */}
        <div className="relative overflow-hidden bg-card border border-border/80 hover:border-emerald-500/50 rounded-2xl p-3.5 sm:p-4 flex items-center gap-3.5 shadow-xs transition-all">
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-500 to-teal-500" />
          <div className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-2xs">
            <CheckCircle className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="text-2xl sm:text-3xl font-black font-mono text-emerald-600 dark:text-emerald-400 tracking-tight leading-none">
                {totalDoneTodayCount}
              </p>
              {totalDoneTodayRevenue > 0 && (
                <span className="text-xs font-black font-mono text-emerald-700 dark:text-emerald-300 truncate bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/20">
                  ₹{totalDoneTodayRevenue.toLocaleString('en-IN')}
                </span>
              )}
            </div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mt-1">
              Completed Today
            </p>
          </div>
        </div>
      </div>

      {/* Search & Organization Filter Bar */}
      <div className="bg-card border border-border/80 rounded-2xl p-3 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Order ID (e.g. ORD-187979 or 187), Invoice # (INV-001 or 001), Table, Customer..."
            className="w-full pl-9 pr-8 py-2 bg-background border border-border rounded-xl text-xs font-semibold text-foreground focus:outline-hidden focus:ring-1 focus:ring-blue-500 shadow-2xs placeholder:text-muted-foreground"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
              title="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-bold text-muted-foreground flex items-center gap-1 mr-1">
            <Filter className="w-3 h-3 text-muted-foreground" />
            <span>Filter:</span>
          </span>
          <button
            type="button"
            onClick={() => setOrderFilter('all')}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              orderFilter === 'all'
                ? 'bg-primary text-primary-foreground shadow-2xs'
                : 'bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground border border-border/60'
            }`}
          >
            All ({filteredOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setOrderFilter('running')}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              orderFilter === 'running'
                ? 'bg-amber-500 text-slate-950 shadow-2xs'
                : 'bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground border border-border/60'
            }`}
            title="Active / Running Dine-In Table Orders (Not yet billed)"
          >
            Running ({runningOrdersCount})
          </button>
          <button
            type="button"
            onClick={() => setOrderFilter('billed')}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              orderFilter === 'billed'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground border border-border/60'
            }`}
            title="Settled Orders with Official Tax Invoice"
          >
            Billed / Invoiced ({filteredOrders.filter(o => !isCancelledStatus(o.status) && (o.invoiceNo || o.isSettled)).length})
          </button>
          <button
            type="button"
            onClick={() => setOrderFilter('dinein')}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              orderFilter === 'dinein'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-2xs'
                : 'bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground border border-border/60'
            }`}
          >
            Dine-In
          </button>
          <button
            type="button"
            onClick={() => setOrderFilter('takeaway')}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              orderFilter === 'takeaway'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground border border-border/60'
            }`}
          >
            Parcel
          </button>
          <button
            type="button"
            onClick={() => {
              setOrderFilter('cancelled');
              setStationTab('cancelled');
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              orderFilter === 'cancelled'
                ? 'bg-rose-600 text-white shadow-2xs'
                : 'bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground border border-border/60'
            }`}
            title="Cancelled and Voided Orders"
          >
            Cancelled ({totalCancelledCount})
          </button>
        </div>
      </div>

      {/* Mobile/Tablet Station Segmented Tab Switcher (< lg) */}
      <div className="flex lg:hidden items-center bg-card border border-border/80 rounded-2xl p-1 shadow-2xs gap-1 overflow-x-auto scrollbar-hide">
        <button
          onClick={() => {
            setStationTab('all');
            if (orderFilter === 'cancelled') setOrderFilter('all');
          }}
          className={`flex-1 min-w-[50px] py-2 px-2.5 rounded-xl text-xs font-bold transition-all text-center cursor-pointer ${
            stationTab === 'all'
              ? 'bg-primary text-primary-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          All
        </button>
        <button
          onClick={() => {
            setStationTab('new');
            if (orderFilter === 'cancelled') setOrderFilter('all');
          }}
          className={`flex-1 min-w-[65px] py-2 px-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            stationTab === 'new'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <span>New</span>
          {newOrders.length > 0 && (
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-black ${
              stationTab === 'new' ? 'bg-white/20 text-white' : 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
            }`}>
              {newOrders.length}
            </span>
          )}
        </button>
        <button
          onClick={() => {
            setStationTab('preparing');
            if (orderFilter === 'cancelled') setOrderFilter('all');
          }}
          className={`flex-1 min-w-[70px] py-2 px-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            stationTab === 'preparing'
              ? 'bg-amber-500 text-slate-950 shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <span>Kitchen</span>
          {preparingOrders.length > 0 && (
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-black ${
              stationTab === 'preparing' ? 'bg-slate-950/20 text-slate-950' : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
            }`}>
              {preparingOrders.length}
            </span>
          )}
        </button>
        <button
          onClick={() => {
            setStationTab('completed');
            if (orderFilter === 'cancelled') setOrderFilter('all');
          }}
          className={`flex-1 min-w-[65px] py-2 px-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            stationTab === 'completed'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <span>Done</span>
          <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-black ${
            stationTab === 'completed' ? 'bg-white/20 text-white' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
          }`}>
            {totalDoneTodayCount}
          </span>
        </button>
        <button
          onClick={() => {
            setStationTab('cancelled');
            setOrderFilter('cancelled');
          }}
          className={`flex-1 min-w-[75px] py-2 px-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            stationTab === 'cancelled'
              ? 'bg-rose-600 text-white shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <span>Void</span>
          {totalCancelledCount > 0 && (
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-black ${
              stationTab === 'cancelled' ? 'bg-white/20 text-white' : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
            }`}>
              {totalCancelledCount}
            </span>
          )}
        </button>
      </div>

      {/* Main Board View */}
      {orderFilter === 'cancelled' || stationTab === 'cancelled' ? (
        /* Dedicated Cancelled Orders Grid View */
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-card border border-rose-500/30 shadow-2xs">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
              <h2 className="font-black text-sm text-foreground">Cancelled &amp; Voided Orders</h2>
            </div>
            <span className="bg-rose-500/15 text-rose-700 dark:text-rose-300 font-black px-2.5 py-0.5 rounded-full text-xs font-mono border border-rose-500/20 shadow-2xs">
              {cancelledOrders.length} Cancelled
            </span>
          </div>

          {cancelledOrders.length === 0 ? (
            <div className="border-2 border-dashed border-border/80 rounded-2xl py-14 flex flex-col items-center justify-center text-muted-foreground gap-2 bg-muted/10">
              <CheckCircle className="w-7 h-7 opacity-30 text-emerald-500" />
              <p className="text-xs font-bold">No cancelled orders found</p>
              <p className="text-[11px] text-muted-foreground/70">All orders are running or completed smoothly</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {cancelledOrders.map(renderOrderCard)}
            </div>
          )}
        </div>
      ) : (
        /* Regular 3-Column Kanban Board */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Column 1: New Orders */}
          <div className={`flex-col gap-3 ${stationTab === 'all' || stationTab === 'new' ? 'flex' : 'hidden lg:flex'}`}>
            <div className="flex items-center justify-between p-3 rounded-xl bg-card border border-border/80 shadow-2xs">
              <h2 className="font-black text-sm flex items-center gap-2 text-foreground">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500 animate-pulse" />
                <span>New Orders</span>
              </h2>
              <span className="bg-blue-500/15 text-blue-700 dark:text-blue-300 font-black px-2.5 py-0.5 rounded-full text-xs font-mono border border-blue-500/20">
                {newOrders.length}
              </span>
            </div>
            {newOrders.length === 0 ? (
              <div className="border-2 border-dashed border-border/80 rounded-2xl py-14 flex flex-col items-center justify-center text-muted-foreground gap-2 bg-muted/10">
                <Bell className="w-7 h-7 opacity-30" />
                <p className="text-xs font-bold">No new orders waiting</p>
              </div>
            ) : (
              newOrders.map(renderOrderCard)
            )}
          </div>

          {/* Column 2: In Kitchen */}
          <div className={`flex-col gap-3 ${stationTab === 'all' || stationTab === 'preparing' ? 'flex' : 'hidden lg:flex'}`}>
            <div className="flex items-center justify-between p-3 rounded-xl bg-card border border-border/80 shadow-2xs">
              <h2 className="font-black text-sm flex items-center gap-2 text-foreground">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                <span>In Kitchen</span>
              </h2>
              <span className="bg-amber-500/15 text-amber-700 dark:text-amber-300 font-black px-2.5 py-0.5 rounded-full text-xs font-mono border border-amber-500/20">
                {preparingOrders.length}
              </span>
            </div>
            {preparingOrders.length === 0 ? (
              <div className="border-2 border-dashed border-border/80 rounded-2xl py-14 flex flex-col items-center justify-center text-muted-foreground gap-2 bg-muted/10">
                <ChefHat className="w-7 h-7 opacity-30" />
                <p className="text-xs font-bold">Kitchen queue clear</p>
              </div>
            ) : (
              preparingOrders.map(renderOrderCard)
            )}
          </div>

          {/* Column 3: Completed */}
          <div className={`flex-col gap-3 ${stationTab === 'all' || stationTab === 'completed' ? 'flex' : 'hidden lg:flex'}`}>
            <div className="flex items-center justify-between p-3 rounded-xl bg-card border border-border/80 shadow-2xs">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                <h2 className="font-black text-sm text-foreground">Completed</h2>
                <span className="text-[10px] font-bold text-muted-foreground bg-muted px-2 py-0.5 rounded-md border border-border/60">
                  Latest 10
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-black px-2.5 py-0.5 rounded-full text-xs font-mono border border-emerald-500/20 shadow-2xs"
                  title={`${totalDoneTodayCount} total orders completed today`}
                >
                  {totalDoneTodayCount} Done Today
                </span>
              </div>
            </div>
            {allCompletedOrders.length === 0 ? (
              <div className="border-2 border-dashed border-border/80 rounded-2xl py-14 flex flex-col items-center justify-center text-muted-foreground gap-2 bg-muted/10">
                <CheckCircle className="w-7 h-7 opacity-30" />
                <p className="text-xs font-bold">No completed orders yet</p>
                <p className="text-[11px] text-muted-foreground/70">Completed orders will preview here</p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {latestCompletedPreviews.map(renderOrderCard)}

                {allCompletedOrders.length > 10 && (
                  <button
                    type="button"
                    onClick={() => setShowAllCompleted(prev => !prev)}
                    className="w-full py-2.5 px-3 text-xs font-bold rounded-xl border border-dashed border-emerald-500/40 text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    {showAllCompleted
                      ? 'Show Latest 10 Previews Only'
                      : `View All ${allCompletedOrders.length} Completed Orders`}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Cancelled Orders Quick Access Footer Link (if any exist and not already in cancelled view) */}
      {totalCancelledCount > 0 && orderFilter !== 'cancelled' && stationTab !== 'cancelled' && (
        <div className="mt-2 p-3 rounded-xl bg-rose-500/5 border border-rose-500/20 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-rose-500" />
            <span className="text-xs font-bold text-muted-foreground">
              {totalCancelledCount} {totalCancelledCount === 1 ? 'order was' : 'orders were'} cancelled
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setOrderFilter('cancelled');
              setStationTab('cancelled');
            }}
            className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span>View Cancelled Orders</span>
            <span>&rarr;</span>
          </button>
        </div>
      )}

      {/* Floating Toast Notification Stack */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
        {toasts.map(toast => (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-xl shadow-xl border text-sm font-medium transition-all transform animate-in slide-in-from-bottom-5 duration-200 ${
              toast.type === 'success'
                ? 'bg-slate-900/95 border-emerald-500/50 text-white shadow-emerald-950/20'
                : toast.type === 'error'
                ? 'bg-slate-900/95 border-rose-500/50 text-white shadow-rose-950/20'
                : 'bg-slate-900/95 border-sky-500/50 text-white shadow-sky-950/20'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {toast.type === 'success' && <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />}
              {toast.type === 'error' && <X className="w-4 h-4 text-rose-400 shrink-0" />}
              {toast.type === 'info' && <Printer className="w-4 h-4 text-sky-400 shrink-0 animate-pulse" />}
              <span className="text-xs leading-snug break-words">{toast.message}</span>
            </div>
            <button
              onClick={() => removeToast(toast.id)}
              className="text-white/60 hover:text-white p-1 rounded-md transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      {/* Item Void Confirmation Modal */}
      {voidModalItem && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-card border border-border rounded-2xl w-full max-w-sm p-4 shadow-xl space-y-3">
            <div className="flex items-center justify-between border-b border-border/80 pb-2">
              <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                <Trash2 className="w-4 h-4" />
                <h3 className="font-black text-sm">Void / Cancel Item</h3>
              </div>
              <button
                type="button"
                onClick={() => setVoidModalItem(null)}
                className="p-1 rounded-lg text-muted-foreground hover:bg-muted"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-muted/30 p-2.5 rounded-xl border border-border/60 text-xs">
              <div className="font-bold text-foreground">{voidModalItem.item.name}</div>
              <div className="text-muted-foreground text-[11px] mt-0.5">
                Qty: {voidModalItem.item.quantity}× &bull; Line Total: ₹{voidModalItem.item.price * voidModalItem.item.quantity}
              </div>
              <div className="text-[10px] text-muted-foreground mt-1">
                Order: {voidModalItem.orderId} &bull; Recalculates bill & sends void KOT to kitchen
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-foreground">Select Void Reason:</label>
              <div className="grid grid-cols-1 gap-1 text-xs">
                {[
                  'Kitchen Out of Stock',
                  'Guest Changed Mind',
                  'Wrong Item Ordered',
                  'Quality / Cooking Issue',
                ].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setVoidReason(r)}
                    className={`px-2.5 py-1.5 rounded-lg text-left text-xs font-semibold border transition-all ${
                      voidReason === r
                        ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300 font-bold'
                        : 'border-border/80 hover:bg-muted text-muted-foreground'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input
                type="text"
                placeholder="Or type custom reason..."
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                className="w-full bg-background border border-border rounded-lg px-2.5 py-1 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:ring-1 focus:ring-rose-500"
              />
            </div>

            <div className="flex gap-2 pt-2 border-t border-border/80">
              <button
                type="button"
                onClick={() => setVoidModalItem(null)}
                className="flex-1 py-1.5 rounded-xl border border-border text-xs font-bold text-muted-foreground hover:bg-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isVoiding}
                onClick={async () => {
                  setIsVoiding(true);
                  try {
                    const res = await voidOrderItem(
                      voidModalItem.orderId,
                      voidModalItem.item.id ?? voidModalItem.itemIndex,
                      voidReason
                    );
                    if (res && res.success) {
                      if (res.voidKotBatch) {
                        const cfg = getStoredPrinterConfig();
                        const kitchenPrinter = cfg.kitchenPrinterName || cfg.windowsPrinterName || '';
                        PrinterService.printKOT(res.voidKotBatch, false, {
                          ...cfg,
                          windowsPrinterName: kitchenPrinter,
                        }).catch(() => {});
                      }
                      const fresh = await getOrders();
                      setOrders(fresh);
                      addToast('success', res.message || 'Item voided successfully');
                      setVoidModalItem(null);
                    } else {
                      alert(res?.error || 'Failed to void item');
                    }
                  } catch (err: any) {
                    alert(err?.message || 'Error voiding item');
                  } finally {
                    setIsVoiding(false);
                  }
                }}
                className="flex-1 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-xs active:scale-95 transition-all cursor-pointer disabled:opacity-50"
              >
                {isVoiding ? 'Voiding...' : 'Confirm Void'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 7-Day Historical Z-Report & 2:00 AM Shift Roll Modal */}
      <ZReportModal
        isOpen={isZModalOpen}
        onClose={() => setIsZModalOpen(false)}
        restaurantName={restaurantDetails.name}
        onShiftReset={async () => {
          const [fresh, freshSummary] = await Promise.all([
            getOrders(),
            getDailySalesSummary(),
          ]);
          setOrders(fresh);
          setDailySummary(freshSummary);
        }}
        onToast={addToast}
      />

      {/* Cancel Order In-App Modal */}
      {cancellingOrder && (
        <CancelOrderModal
          isOpen={Boolean(cancellingOrder)}
          order={cancellingOrder}
          onConfirm={handleConfirmCancelOrder}
          onClose={() => setCancellingOrder(null)}
        />
      )}
    </div>
  );
}
