'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  getLatestOrderTimestamp,
  updateOrderStatus,
  getOrders,
  getSettings,
  updateSettings,
  getDailySalesSummary,
  recordOrderPrint,
  voidOrderItem,
  reopenOrderForEditing,
} from '@/app/actions';
import { PrinterService } from '@/lib/printer/PrinterService';
import {
  getStoredPrinterConfig,
  saveStoredPrinterConfig,
  syncStoredPrinterConfig,
  markKotBatchAsPrinted,
  markBillAsPrinted,
} from '@/lib/printer/printerStorage';
import { OfflineStorage } from '@/lib/offline/offlineStorage';
import {
  offlineSyncEngine,
  OfflineSyncState,
  mergeWithOfflineOrders,
  assertDbPersisted,
  withDbTimeout,
} from '@/lib/offline/offlineSync';
import CancelOrderModal from '@/components/admin/CancelOrderModal';
import { getBusinessDateKey } from '@/lib/reports';
import { operationalStore, bindOperationalOrders } from '@/lib/operational/operationalStore';
import { KOTBatch, AUTO_BILL_TIMING_OPTIONS } from '@/lib/printer/types';
import { isElectronDesktop, updateOrderStatusInSqlite, reopenOrderInSqlite, getSqliteActiveOrders, enqueuePrintJobInSqlite, markPrintJobInSqlite } from '@/lib/electronSqlite';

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
  const router = useRouter();
  const [orders, setOrders] = useState<any[]>(initialOrders);

  // Shared operational store subscription: merge active orders into current state
  // without wiping Completed/Cancelled orders or resetting initialOrders to [].
  useEffect(() => {
    const unsubscribe = operationalStore.subscribe((snapshot) => {
      if (snapshot.revision === 0 && snapshot.orders.length === 0) return;
      setOrders((prev) => {
        const byId = new Map<string, any>();
        prev.forEach((o) => { if (o?.id) byId.set(o.id, o); });
        snapshot.orders.forEach((o) => { if (o?.id) byId.set(o.id, o); });
        return Array.from(byId.values());
      });
    });
    return unsubscribe;
  }, []);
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
  const [activeTab, setActiveTab] = useState<'all' | 'running' | 'completed' | 'cancelled'>('running');
  const [channelFilter, setChannelFilter] = useState<'all' | 'dinein' | 'takeaway'>('all');
  const [dateRange, setDateRange] = useState<'today' | 'yesterday' | '7days' | '30days' | 'all'>('today');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'all' | 'paid' | 'pending'>('all');
  const [selectedOrderForDetail, setSelectedOrderForDetail] = useState<any | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  // Client-side pagination states to prevent UI lag / DOM overloading on large lists
  const [newOrdersPage, setNewOrdersPage] = useState<number>(1);
  const [preparingOrdersPage, setPreparingOrdersPage] = useState<number>(1);
  const RUNNING_PAGE_SIZE = 12;
  const [completedPage, setCompletedPage] = useState<number>(1);
  const [completedPageSize, setCompletedPageSize] = useState<number>(12);
  const [cancelledPage, setCancelledPage] = useState<number>(1);
  const [cancelledPageSize, setCancelledPageSize] = useState<number>(12);
  const [kanbanCompletedPage, setKanbanCompletedPage] = useState<number>(1);
  const KANBAN_COMPLETED_PAGE_SIZE = 8;

  // Auto-reset pagination whenever search or filter options change
  useEffect(() => {
    setNewOrdersPage(1);
    setPreparingOrdersPage(1);
    setCompletedPage(1);
    setCancelledPage(1);
    setKanbanCompletedPage(1);
  }, [searchQuery, channelFilter, paymentStatusFilter, dateRange, activeTab]);

  const [tick, setTick] = useState(0);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const handleDateRangeChange = async (range: 'today' | 'yesterday' | '7days' | '30days' | 'all') => {
    setDateRange(range);
    setIsRefreshing(true);
    try {
      const { getAdminOrders } = await import('@/app/actions');
      const loaded = await getAdminOrders({ dateRange: range });
      const merged = await mergeWithOfflineOrders(loaded);
      setOrders(merged);
    } catch (err) {
      console.warn('Failed to fetch historical orders:', err);
    } finally {
      setIsRefreshing(false);
    }
  };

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

  // Tracks orders that have already been printed in this browser session to strictly guarantee 1 copy
  const autoPrintedIdsRef = useRef<Set<string>>(new Set());
  const isPollingRef = useRef<boolean>(false);
  const lastTimestampRef = useRef<string>('0');
  const soundEnabledRef = useRef(soundEnabled);
  const dateRangeRef = useRef(dateRange);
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
    dateRangeRef.current = dateRange;
  }, [dateRange]);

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
        // On Electron desktop, SQLite is the single source of truth — read directly from
        // local SQLite (including settled/completed/cancelled) so polling never flickers
        // between local SQLite and remote server snapshots.
        if (isElectronDesktop()) {
          await operationalStore.reconcile(false);
          if (dateRangeRef.current !== 'today') {
            return;
          }
          const allSqliteOrders = await getSqliteActiveOrders({
            limit: 1000,
            includeSettled: true,
            businessDateKey: getBusinessDateKey(),
          }).catch(() => null);
          if (isMounted && Array.isArray(allSqliteOrders)) {
            setOrders((prev) => {
              if (prev.length === allSqliteOrders.length) {
                let same = true;
                for (let i = 0; i < prev.length; i++) {
                  const a = prev[i];
                  const b = allSqliteOrders[i];
                  if (
                    a.id !== b.id ||
                    a.status !== b.status ||
                    Boolean(a.isSettled) !== Boolean(b.isSettled) ||
                    (a.updatedAt || 0) !== (b.updatedAt || 0) ||
                    (a.totalAmount || 0) !== (b.totalAmount || 0) ||
                    (a.discountAmount || 0) !== (b.discountAmount || 0) ||
                    (a.paymentMode || '') !== (b.paymentMode || '') ||
                    (a.tableNumber || '') !== (b.tableNumber || '') ||
                    ((a as any).kotPrintCount || 0) !== ((b as any).kotPrintCount || 0) ||
                    ((a as any).printCount || 0) !== ((b as any).printCount || 0) ||
                    (a.items?.length || 0) !== (b.items?.length || 0)
                  ) {
                    same = false;
                    break;
                  }
                  const aItems = a.items || [];
                  const bItems = b.items || [];
                  for (let j = 0; j < aItems.length; j++) {
                    if (
                      aItems[j]?.quantity !== bItems[j]?.quantity ||
                      aItems[j]?.price !== bItems[j]?.price ||
                      Boolean(aItems[j]?.isVoided) !== Boolean(bItems[j]?.isVoided)
                    ) {
                      same = false;
                      break;
                    }
                  }
                  if (!same) break;
                }
                if (same) return prev;
              }
              return allSqliteOrders;
            });
          }
          return;
        }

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
          operationalStore.reconcileRemoteSnapshot(merged);

          if (!isFirstPoll && currentTimestamp !== prevTimestamp) {
            playSound();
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
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      checkOrdersAndAutoPrint();
    }, 8000);

    const handleVisibility = () => {
      if (!document.hidden) {
        checkOrdersAndAutoPrint();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    let bc: BroadcastChannel | null = null;
    let bcOperational: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        bc = new BroadcastChannel('hotel_pos_auto_print');
        bc.onmessage = () => {
          checkOrdersAndAutoPrint();
        };
        bcOperational = new BroadcastChannel('hotel_pos_operational');
        bcOperational.onmessage = () => {
          checkOrdersAndAutoPrint();
        };
      }
    } catch {}

    return () => {
      isMounted = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (bc) bc.close();
      if (bcOperational) bcOperational.close();
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    // On Electron desktop, immediately hydrate from SQLite (including settled/completed/cancelled)
    // instead of letting a potentially partial initialOrders SSR payload overwrite state.
    if (isElectronDesktop()) {
      getSqliteActiveOrders({ limit: 500, includeSettled: true, businessDateKey: getBusinessDateKey() })
        .then((allSqliteOrders) => {
          if (isMounted && Array.isArray(allSqliteOrders) && allSqliteOrders.length > 0) {
            setOrders(allSqliteOrders);
          } else if (isMounted && Array.isArray(initialOrders) && initialOrders.length > 0) {
            setOrders((prev) => (prev.length > 0 ? prev : initialOrders));
          }
        })
        .catch(() => {});
      return () => {
        isMounted = false;
      };
    }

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
    mergeWithOfflineOrders(baseOrders).then((merged) => {
      if (isMounted) setOrders(merged);
    });
    return () => {
      isMounted = false;
    };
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
    const isElectron = isElectronDesktop();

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

    // 3. Persist status update - use SQLite-native in Electron mode, server action in browser mode
    if (isElectron) {
      try {
        const res = await updateOrderStatusInSqlite({ orderId: id, status: newStatus, reason: cleanReason });
        if (res?.ok) {
          operationalStore.applyLocalCommit({
            id,
            status: newStatus,
            updatedAt: now,
            ...(newStatus === 'Cancelled' ? { isSettled: true, cancelledAt: now, cancelReason: cleanReason } : {}),
            ...(newStatus === 'Completed' ? { isSettled: true, settledAt: now } : {}),
          });
          // Notify cloud (MongoDB + Redis) asynchronously so online QR customers see status/cancellation immediately
          void updateOrderStatus(id, newStatus, cleanReason).catch(() => {});
          addToast('info', `Order status updated to ${newStatus}`);
        } else {
          throw new Error('SQLite status update failed');
        }
      } catch (err: any) {
        console.warn('SQLite status update failed, queueing locally:', err);
        offlineSyncEngine.reportDbFailure(err?.message);
        await OfflineStorage.queueOfflineStatusUpdate(id, newStatus, cleanReason);
        offlineSyncEngine.broadcastQueueChange();
        addToast('info', `⚠️ SQLite unavailable — Status (${newStatus}) saved locally & queued for sync`);
      }
    } else {
      // Browser mode: use server action
      try {
        const res = await withDbTimeout(updateOrderStatus(id, newStatus, cleanReason), 12000);
        assertDbPersisted(res);
        addToast('info', `Order status updated to ${newStatus}`);
      } catch (err: any) {
        console.warn('Database unavailable during status update, queueing locally:', err);
        offlineSyncEngine.reportDbFailure(err?.message);
        await OfflineStorage.queueOfflineStatusUpdate(id, newStatus, cleanReason);
        offlineSyncEngine.broadcastQueueChange();
        addToast('info', `⚠️ DB unavailable — Status (${newStatus}) saved locally & queued for sync`);
      }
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
      if (isElectronDesktop()) {
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          await operationalStore.reconcile(true).catch(() => {});
        }
        const [allSqliteOrders, freshSummary] = await Promise.all([
          getSqliteActiveOrders({ limit: 500, includeSettled: true, businessDateKey: getBusinessDateKey() }),
          getDailySalesSummary().catch(() => null),
        ]);
        if (Array.isArray(allSqliteOrders)) {
          setOrders(allSqliteOrders);
        }
        if (freshSummary) {
          setDailySummary(freshSummary);
        }
        addToast('info', 'Orders and shift metrics refreshed');
        return;
      }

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
        customerName: targetBatch.customerName || order.customerName || undefined,
        waiterName: targetBatch.waiterName || order.waiterName || undefined,
        type: isAddon ? 'RUNNING' : 'NEW',
        isAddon,
        items: targetBatch.items || order.items || [],
      } : {
        id: `${order.id}-b1`,
        batchNumber: 1,
        timestamp: order.createdAt || Date.now(),
        orderId: order.id,
        tableNumber: String(order.tableNumber || '1'),
        customerName: order.customerName || undefined,
        waiterName: order.waiterName || undefined,
        type: 'NEW' as const,
        isAddon: false,
        items: order.items || [],
      };

      const kitchenPrinter = printerConfig?.kitchenPrinterName || printerConfig?.windowsPrinterName || '';
      const printJobId = `kot-${order.id}-${kotBatch.batchNumber || 1}-${Date.now()}`;
      await enqueuePrintJobInSqlite({ jobId: printJobId, orderId: order.id, station: 'Kitchen', payload: kotBatch });
      const res = await PrinterService.printKOT(kotBatch, isDup, {
        ...printerConfig,
        windowsPrinterName: kitchenPrinter,
      });
      if (res.success) {
        markKotBatchAsPrinted(order.id, kotBatch.batchNumber || 1);
        await markPrintJobInSqlite(printJobId, 'Confirmed');
        await recordOrderPrint(order.id, 'kot').catch(() => null);
        const fresh = isElectronDesktop()
          ? await getSqliteActiveOrders({ limit: 300, includeSettled: true, businessDateKey: getBusinessDateKey() })
          : await getOrders();
        setOrders(fresh);
        const batchTag = isAddon ? `Add-on Round #${kotBatch.batchNumber}` : 'Initial';
        addToast('success', `KOT (${batchTag}) printed for ${tableLabel} ${kitchenPrinter ? `(${kitchenPrinter})` : ''}`);
      } else {
        await markPrintJobInSqlite(printJobId, 'Failed', res.message || 'Failed to print KOT');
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
      const billJobId = `bill-${order.id}-${Date.now()}`;
      await enqueuePrintJobInSqlite({ jobId: billJobId, orderId: order.id, station: 'FrontDesk', payload: normalizedOrder });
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
        markBillAsPrinted(order.id, totalRounds);
        await markPrintJobInSqlite(billJobId, 'Confirmed');
        await recordOrderPrint(order.id, 'bill').catch(() => null);
        const fresh = isElectronDesktop()
          ? await getSqliteActiveOrders({ limit: 300, includeSettled: true, businessDateKey: getBusinessDateKey() })
          : await getOrders();
        setOrders(fresh);
        addToast('success', `Customer Bill ${isMergedBill ? `(Merged, ${totalRounds} Rounds)` : ''} printed for ${tableLabel} ${frontDeskPrinter ? `(${frontDeskPrinter})` : ''}`);
      } else {
        await markPrintJobInSqlite(billJobId, 'Failed', res.message || 'Failed to print Bill');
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
        customerName: targetBatch.customerName || order.customerName || undefined,
        waiterName: targetBatch.waiterName || order.waiterName || undefined,
        type: isAddon ? 'RUNNING' : 'NEW',
        isAddon,
        items: targetBatch.items || order.items || [],
      } : {
        id: `${order.id}-b1`,
        batchNumber: 1,
        timestamp: order.createdAt || Date.now(),
        orderId: order.id,
        tableNumber: String(order.tableNumber || '1'),
        customerName: order.customerName || undefined,
        waiterName: order.waiterName || undefined,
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
      const kotJobId = `both-kot-${order.id}-${kotBatch.batchNumber || 1}-${Date.now()}`;
      await enqueuePrintJobInSqlite({ jobId: kotJobId, orderId: order.id, station: 'Kitchen', payload: kotBatch });
      const kotRes = await PrinterService.printKOT(kotBatch, false, {
        ...printerConfig,
        windowsPrinterName: kitchenPrinter,
      });
      if (kotRes.success) {
        markKotBatchAsPrinted(order.id, kotBatch.batchNumber || 1);
        await markPrintJobInSqlite(kotJobId, 'Confirmed');
        await recordOrderPrint(order.id, 'kot').catch(() => null);
      } else {
        await markPrintJobInSqlite(kotJobId, 'Failed', kotRes.message || 'KOT print failed');
      }

      // Safe pause to serialize
      await new Promise(r => setTimeout(r, 1000));

      // 2. Send Bill to Front Desk printer
      const billJobId = `both-bill-${order.id}-${Date.now()}`;
      await enqueuePrintJobInSqlite({ jobId: billJobId, orderId: order.id, station: 'FrontDesk', payload: normalizedOrder });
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
        markBillAsPrinted(order.id, totalRounds);
        await markPrintJobInSqlite(billJobId, 'Confirmed');
        await recordOrderPrint(order.id, 'bill').catch(() => null);
      } else {
        await markPrintJobInSqlite(billJobId, 'Failed', billRes.message || 'Bill print failed');
      }

      const fresh = isElectronDesktop()
        ? await getSqliteActiveOrders({ limit: 500, includeSettled: true, businessDateKey: getBusinessDateKey() })
        : await getOrders();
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

  // Reopen Settled / Takeaway Order back to POS Cart for editing or recalculating
  const handleReopenToCart = async (order: any) => {
    if (!order?.id) return;
    try {
      addToast('info', `Reopening order #${order.invoiceNo || order.id} to cart...`);
      if (isElectronDesktop()) {
        const sqliteRes = await reopenOrderInSqlite(order.id);
        if (sqliteRes?.ok) {
          const reopenedId = sqliteRes.orderId || order.id;
          operationalStore.applyLocalCommit({
            id: reopenedId,
            status: 'New',
            isSettled: false,
            settledAt: undefined,
            updatedAt: Date.now(),
          });
          void reopenOrderForEditing(reopenedId).catch(() => {});
          addToast('success', `Order #${order.invoiceNo || reopenedId} reopened into active status!`);
          const targetTable = order.tableNumber ? `&table=${encodeURIComponent(order.tableNumber)}` : '';
          router.push(`/admin/pos?orderId=${reopenedId}&reopened=true${targetTable}`);
          return;
        }
      }
      const res = await reopenOrderForEditing(order.id);
      if (res?.success) {
        addToast('success', res.message || 'Order reopened into active status!');
        const targetTable = order.tableNumber ? `&table=${encodeURIComponent(order.tableNumber)}` : '';
        router.push(`/admin/pos?orderId=${order.id}&reopened=true${targetTable}`);
      } else {
        addToast('error', res?.error || 'Failed to reopen order');
      }
    } catch (err: any) {
      addToast('error', err?.message || 'Error reopening order');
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
  const isPreparingStatus = (s?: string) => {
    const str = String(s || '').toLowerCase().trim();
    return str === 'preparing' || str === 'ready' || str === 'served';
  };
  const isCompletedStatus = (s?: string) => String(s || '').toLowerCase().trim() === 'completed';
  const isCancelledStatus = (s?: string) => String(s || '').toLowerCase().trim() === 'cancelled';

  // Base list of today's live orders (for current business day)
  const currentBusinessDate = getBusinessDateKey();
  const todayOrders = useMemo(() => {
    return orders.filter(o => {
      if (!o) return false;
      const orderDateKey = o.businessDateKey || getBusinessDateKey(o.createdAt || Date.now());
      const isToday = orderDateKey === currentBusinessDate;
      if (activeTab === 'all') {
        return isToday;
      }
      const isUnsettledTable = !o.isSettled && !isCancelledStatus(o.status) && !isCompletedStatus(o.status);
      return isToday || isUnsettledTable;
    });
  }, [orders, currentBusinessDate, activeTab]);

  // Reliable, independent counts that never corrupt each other
  const runningOrdersCount = useMemo(() => {
    return todayOrders.filter(o => !isCompletedStatus(o.status) && !isCancelledStatus(o.status) && !o.isSettled).length;
  }, [todayOrders]);

  const allCompletedOrders = useMemo(() => {
    return todayOrders
      .filter(o => !isCancelledStatus(o.status) && (isCompletedStatus(o.status) || Boolean(o.isSettled)))
      .sort((a, b) => {
        const timeB = Number(b.updatedAt || b.createdAt || 0);
        const timeA = Number(a.updatedAt || a.createdAt || 0);
        return timeB - timeA;
      });
  }, [todayOrders]);

  const completedOrdersCount = allCompletedOrders.length;

  const cancelledOrders = useMemo(() => {
    return todayOrders
      .filter(o => isCancelledStatus(o.status))
      .sort((a, b) => {
        const timeB = Number(b.cancelledAt || b.updatedAt || b.createdAt || 0);
        const timeA = Number(a.cancelledAt || a.updatedAt || a.createdAt || 0);
        return timeB - timeA;
      });
  }, [todayOrders]);

  const totalCancelledCount = cancelledOrders.length;

  // Authoritative total Done Today count (combines live session orders and server daily shift metrics)
  const totalDoneTodayCount = Math.max(
    completedOrdersCount,
    Number(dailySummary?.completedOrders) || 0
  );

  const totalDoneTodayRevenue = allCompletedOrders.reduce(
    (sum, o) => sum + (Number(o.totalAmount) || 0),
    0
  );

  // Filter orders by active tab, channel, date range, payment status, and search query
  const filteredOrders = useMemo(() => {
    const baseList = dateRange === 'today' ? todayOrders : orders;
    const searchQ = searchQuery.trim().toLowerCase();
    const searchCleanQ = searchQ.replace(/[\/\-\s]/g, '');

    return baseList.filter(o => {
      if (!o) return false;

      // Primary Tab Filter: seamless switching
      if (activeTab === 'running') {
        if (isCompletedStatus(o.status) || isCancelledStatus(o.status) || o.isSettled) return false;
      } else if (activeTab === 'completed') {
        if (isCancelledStatus(o.status) || (!isCompletedStatus(o.status) && !o.isSettled)) return false;
      } else if (activeTab === 'cancelled') {
        if (!isCancelledStatus(o.status)) return false;
      }

      // Channel Filter (Dine-In vs Takeaway)
      if (channelFilter === 'takeaway') {
        if (!String(o.tableNumber || '').toLowerCase().includes('takeaway')) return false;
      } else if (channelFilter === 'dinein') {
        if (String(o.tableNumber || '').toLowerCase().includes('takeaway')) return false;
      }

      // Payment Status Filter
      if (paymentStatusFilter === 'paid') {
        const isPaid = (isCompletedStatus(o.status) || o.isSettled) && o.paymentMode && String(o.paymentMode).toLowerCase() !== 'pending';
        if (!isPaid) return false;
      } else if (paymentStatusFilter === 'pending') {
        const isPending = !o.isSettled && !isCompletedStatus(o.status) && !isCancelledStatus(o.status);
        if (!isPending) return false;
      }

      // Fast pre-calculated search query filter (Invoice ID, Order ID, Takeaway Token, Phone, Name, Table, Items)
      if (searchQ) {
        const oid = String(o.id || '').toLowerCase();
        const inv = String(o.invoiceNo || '').toLowerCase();
        const cleanInv = inv.replace(/[\/\-\s]/g, '');
        const table = String(o.tableNumber || '').toLowerCase();
        const token = String(o.tokenNumber || '').toLowerCase();
        const cust = String(o.customerName || '').toLowerCase();
        const phone = String(o.customerPhone || '').toLowerCase();
        const waiter = String(o.waiterName || '').toLowerCase();
        const items = Array.isArray(o.items) ? o.items.map((i: any) => String(i.name || '').toLowerCase()).join(' ') : '';

        const matchesOid = oid.includes(searchQ) || oid.replace(/^ord-/, '').includes(searchQ.replace(/^ord-/, ''));
        const matchesInv = inv.includes(searchQ) || cleanInv.includes(searchCleanQ) || (inv.split('/').pop()?.includes(searchQ) ?? false);
        const matchesToken = token.includes(searchQ) || token === searchQ || `token ${token}`.includes(searchQ) || `#${token}`.includes(searchQ);
        const matchesPhone = phone.includes(searchQ);
        const matchesTable = table.includes(searchQ) || `table ${table}`.includes(searchQ) || `t${table}`.includes(searchQ);
        const matchesCust = cust.includes(searchQ);
        const matchesItems = items.includes(searchQ);
        const matchesWaiter = waiter.includes(searchQ);

        return matchesOid || matchesInv || matchesToken || matchesPhone || matchesTable || matchesCust || matchesItems || matchesWaiter;
      }

      return true;
    });
  }, [todayOrders, orders, dateRange, activeTab, channelFilter, paymentStatusFilter, searchQuery]);

  const newOrders = useMemo(() => filteredOrders.filter(o => isNewStatus(o.status)), [filteredOrders]);
  const preparingOrders = useMemo(() => filteredOrders.filter(o => isPreparingStatus(o.status)), [filteredOrders]);
  const newOrdersTotalPages = Math.max(1, Math.ceil(newOrders.length / RUNNING_PAGE_SIZE));
  const paginatedNewOrders = useMemo(() => {
    const start = (newOrdersPage - 1) * RUNNING_PAGE_SIZE;
    return newOrders.slice(start, start + RUNNING_PAGE_SIZE);
  }, [newOrders, newOrdersPage]);
  const preparingOrdersTotalPages = Math.max(1, Math.ceil(preparingOrders.length / RUNNING_PAGE_SIZE));
  const paginatedPreparingOrders = useMemo(() => {
    const start = (preparingOrdersPage - 1) * RUNNING_PAGE_SIZE;
    return preparingOrders.slice(start, start + RUNNING_PAGE_SIZE);
  }, [preparingOrders, preparingOrdersPage]);
  const completedOrders = useMemo(() => {
    return filteredOrders
      .filter(o => !isCancelledStatus(o.status) && (isCompletedStatus(o.status) || Boolean(o.isSettled)))
      .sort((a, b) => Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0));
  }, [filteredOrders]);
  const activeCancelledOrders = useMemo(() => {
    return filteredOrders
      .filter(o => isCancelledStatus(o.status))
      .sort((a, b) => Number(b.cancelledAt || b.updatedAt || b.createdAt || 0) - Number(a.cancelledAt || a.updatedAt || a.createdAt || 0));
  }, [filteredOrders]);

  // Derived paginated lists to guarantee zero lag and fast rendering
  const completedTotalPages = Math.max(1, Math.ceil(completedOrders.length / completedPageSize));
  const paginatedCompletedOrders = useMemo(() => {
    const start = (completedPage - 1) * completedPageSize;
    return completedOrders.slice(start, start + completedPageSize);
  }, [completedOrders, completedPage, completedPageSize]);

  const cancelledTotalPages = Math.max(1, Math.ceil(activeCancelledOrders.length / cancelledPageSize));
  const paginatedCancelledOrders = useMemo(() => {
    const start = (cancelledPage - 1) * cancelledPageSize;
    return activeCancelledOrders.slice(start, start + cancelledPageSize);
  }, [activeCancelledOrders, cancelledPage, cancelledPageSize]);

  const kanbanCompletedTotalPages = Math.max(1, Math.ceil(completedOrders.length / KANBAN_COMPLETED_PAGE_SIZE));
  const paginatedKanbanCompletedOrders = useMemo(() => {
    const start = (kanbanCompletedPage - 1) * KANBAN_COMPLETED_PAGE_SIZE;
    return completedOrders.slice(start, start + KANBAN_COMPLETED_PAGE_SIZE);
  }, [completedOrders, kanbanCompletedPage]);

  // Latest 10 card previews for the completed column in Kanban view
  const latestCompletedPreviews = showAllCompleted
    ? completedOrders
    : completedOrders.slice(0, 10);

  const renderOrderCard = (order: any) => {
    const isCompleted = isCompletedStatus(order.status);
    const isPrep = isPreparingStatus(order.status);
    const isNew = isNewStatus(order.status);
    const isCancelled = isCancelledStatus(order.status);

    const isTakeaway = order.tableNumber?.toLowerCase().includes('takeaway');
    const tableLabel = isTakeaway
      ? `Parcel${order.customerName && order.customerName !== 'Guest' ? ` · ${order.customerName}` : ''}`
      : `Table ${order.tableNumber}${order.customerName && order.customerName !== 'Guest' ? ` · ${order.customerName}` : ''}${order.waiterName ? ` (${order.waiterName})` : ''}`;

    return (
      <div
        key={order.id}
        className={`bg-card border rounded-xl shadow-xs overflow-hidden flex flex-col transition-all hover:shadow-sm ${
          isCancelled
            ? 'border-rose-500/30 bg-rose-500/[0.02]'
            : isCompleted
            ? 'border-emerald-500/30'
            : isPrep
            ? 'border-[#c59b27]/40'
            : 'border-slate-200 dark:border-slate-800'
        }`}
      >
        {/* Top Ticket Header Banner */}
        <div
          className={`flex items-center justify-between px-3.5 py-2.5 border-b text-xs ${
            isCancelled
              ? 'bg-rose-500/10 border-rose-500/25'
              : isNew
              ? 'bg-slate-100/60 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800'
              : isPrep
              ? 'bg-[#c59b27]/10 border-[#c59b27]/25'
              : 'bg-emerald-500/10 border-emerald-500/20'
          }`}
        >
          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Table / Parcel Identifier */}
            <span className={`px-2 py-0.5 rounded text-xs font-bold font-mono ${
              isTakeaway
                ? 'bg-slate-800 text-white dark:bg-slate-700'
                : 'bg-slate-950 text-[#c59b27] dark:bg-slate-900 border border-[#c59b27]/40'
            }`}>
              {tableLabel}
            </span>

            {/* Order Tracking ID Badge */}
            <span
              className="text-[11px] font-mono font-medium bg-muted text-foreground border border-border px-1.5 py-0.5 rounded"
              title={`Order Tracking ID: ${order.id}`}
            >
              {order.id}
            </span>

            {/* Tax Invoice Badge or Running Badge */}
            {order.invoiceNo ? (
              <span
                className="text-[11px] font-mono font-bold bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-500/30 px-1.5 py-0.5 rounded"
                title={`Invoice: #${order.invoiceNo}`}
              >
                Inv #{order.invoiceNo}
              </span>
            ) : (
              <span
                className="text-[10px] font-mono font-medium bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 px-1.5 py-0.5 rounded"
              >
                Running
              </span>
            )}

            {(order.isMerged || (Array.isArray(order.kotBatches) && order.kotBatches.length > 1)) && (
              <span className="text-[10px] font-bold bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30 px-1.5 py-0.5 rounded">
                Round {order.kotBatches?.length || order.totalRounds || 2}
              </span>
            )}
            {(order.isOffline || (order.id && String(order.id).startsWith('ORD-OFF'))) && (
              <span className="text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded">
                Offline
              </span>
            )}
            {isCompleted && (
              <span className="text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded">
                Served
              </span>
            )}
            {isCancelled && (
              <span className="text-[10px] font-bold bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/40 px-1.5 py-0.5 rounded">
                Cancelled
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {(order.updatedAt || order.createdAt) && (
              <span className="text-[11px] text-muted-foreground font-mono">
                {timeAgo(order.updatedAt || order.createdAt)}
              </span>
            )}
            <span className="font-bold text-sm font-mono tabular-nums text-foreground">
              ₹{order.totalAmount}
            </span>
          </div>
        </div>

        {/* Items List */}
        <div className="px-3.5 py-2.5 space-y-1.5 flex-1 bg-background/50">
          {order.items?.map((item: any, idx: number) => {
            const isVeg = item.dietary === 'Veg';
            const isVoided = Boolean(item.isVoided);
            const canVoid = !isVoided && order.status !== 'Cancelled' && !order.isSettled;

            return (
              <div key={idx} className={`flex justify-between items-center text-xs ${isVoided ? 'opacity-50' : ''}`}>
                <span className="flex items-center gap-2 min-w-0">
                  <span className={`${isVoided ? 'bg-slate-400 dark:bg-slate-700' : 'bg-slate-900 dark:bg-slate-100'} text-white dark:text-slate-900 font-mono font-medium text-[11px] px-1.5 py-0.2 rounded min-w-[24px] text-center shrink-0`}>
                    {item.quantity}×
                  </span>
                  {/* FSSAI veg / non-veg dietary marker */}
                  <span
                    className={`w-3 h-3 rounded-xs border flex items-center justify-center p-0.5 shrink-0 ${
                      isVeg ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30' : 'border-red-600 bg-red-50 dark:bg-red-950/30'
                    }`}
                    title={item.dietary || 'Non-Veg'}
                  >
                    <span className={`w-1 h-1 rounded-full ${isVeg ? 'bg-emerald-600' : 'bg-red-600'}`} />
                  </span>
                  <span className={`font-medium truncate ${isVoided ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                    {item.name}
                  </span>
                  {isVoided && (
                    <span className="text-[9px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-400 px-1 py-0.2 rounded shrink-0">
                      VOID: {item.voidReason || 'Cancelled'}
                    </span>
                  )}
                  {!isVoided && item.batchNumber && item.batchNumber > 1 && (
                    <span className="text-[9px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 px-1 py-0.2 rounded font-mono shrink-0">
                      Add-on #{item.batchNumber}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-1.5 shrink-0 ml-2">
                  <span className={`font-mono text-[11px] ${isVoided ? 'line-through text-muted-foreground/60' : 'text-muted-foreground'}`}>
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
                      className="p-1 rounded text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10 transition-colors cursor-pointer text-xs font-bold leading-none"
                      title="Void / Cancel this item"
                    >
                      ✕
                    </button>
                  )}
                </span>
              </div>
            );
          })}
        </div>

        {/* Direct Thermal Print Toolbar */}
        <div className="px-3.5 py-2 border-t border-border/70 bg-muted/20 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground font-mono">
            {order.paymentMode && (
              <span className="bg-muted px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider text-muted-foreground border border-border/60">
                {order.paymentMode}
              </span>
            )}
            {order.kotPrintCount ? (
              <span className="bg-amber-500/10 text-amber-700 dark:text-amber-300 font-bold px-1.5 py-0.5 rounded text-[10px] border border-amber-500/20">
                KOT ×{order.kotPrintCount}
              </span>
            ) : null}
            {order.printCount ? (
              <span className="bg-blue-500/10 text-blue-700 dark:text-blue-300 font-bold px-1.5 py-0.5 rounded text-[10px] border border-blue-500/20">
                Bill ×{order.printCount}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-1 ml-auto">
            <button
              type="button"
              onClick={() => setSelectedOrderForDetail(order)}
              className="px-2 py-1 rounded-md border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted font-semibold text-xs transition-all cursor-pointer"
              title="View full order itemization & taxes"
            >
              Details
            </button>
            <button
              onClick={() => handleDirectPrintKOT(order)}
              disabled={printingOrderId === order.id}
              className={`px-2.5 py-1 rounded-md border font-semibold text-xs transition-all disabled:opacity-50 cursor-pointer ${
                order.pendingKotBatch
                  ? 'border-[#c59b27] bg-[#c59b27] text-slate-950 font-bold'
                  : 'border-border bg-card text-foreground hover:bg-muted'
              }`}
              title="Print Kitchen Ticket (KOT)"
            >
              {order.pendingKotBatch
                ? `KOT Round #${order.pendingKotBatch.batchNumber}`
                : (order.isMerged && (order.totalRounds || 1) > 1)
                ? `KOT (R#${order.totalRounds})`
                : 'KOT'}
            </button>
            <button
              onClick={() => handleDirectPrintBill(order)}
              disabled={printingOrderId === order.id}
              className="px-2.5 py-1 rounded-md border border-border bg-card text-foreground hover:bg-muted font-semibold text-xs transition-all disabled:opacity-50 cursor-pointer"
              title="Print Customer Bill"
            >
              {order.isMerged ? `Bill (${order.totalRounds || 2}R)` : 'Bill'}
            </button>
            <button
              onClick={() => handleDirectPrintBoth(order)}
              disabled={printingOrderId === order.id}
              className="px-2 py-1 rounded-md border border-border bg-card text-foreground hover:bg-muted font-semibold text-xs transition-all disabled:opacity-50 cursor-pointer"
              title="Print Both KOT & Bill"
            >
              Both
            </button>
          </div>
        </div>

        {/* Interactive Status Indicator & Action Bar */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-muted/10 border-t border-border/70">
          {isCancelled ? (
            <div className="flex-1 flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
              <div className="text-xs text-rose-700 dark:text-rose-300">
                <span className="font-bold">Cancelled: </span>
                <span>{order.cancelReason || 'Cancelled by staff'}</span>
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
                className="px-2.5 py-1 border border-rose-500/30 text-rose-600 hover:bg-rose-500/10 rounded-md text-xs font-semibold cursor-pointer"
                title="Reprint Kitchen Cancellation Ticket"
              >
                Reprint Void
              </button>
            </div>
          ) : (
            <>
              {isNew && (
                <button
                  onClick={() => handleUpdateStatus(order.id, 'Preparing')}
                  className="flex-1 flex items-center justify-between px-3 py-2 bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                  title="Send order to Kitchen now"
                >
                  <span>Start Cooking</span>
                  <span>→</span>
                </button>
              )}
              {isPrep && (
                <button
                  onClick={() => handleUpdateStatus(order.id, 'Completed')}
                  className="flex-1 flex items-center justify-between px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                  title="Mark order Ready and Served"
                >
                  <span>Mark Served &amp; Ready</span>
                  <span>→</span>
                </button>
              )}
              {isCompleted && (
                <div className="flex-1 flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    ✓ Completed &amp; Served
                  </span>
                  {(order.businessDateKey || getBusinessDateKey(order.createdAt || Date.now())) === currentBusinessDate && (
                    <button
                      type="button"
                      onClick={() => handleReopenToCart(order)}
                      className="px-2.5 py-1 border border-primary/40 bg-primary/10 hover:bg-primary/20 text-primary rounded-md text-xs font-semibold cursor-pointer"
                      title="Reopen order to POS cart to add items, modify bill, or re-settle"
                    >
                      Reopen to Cart
                    </button>
                  )}
                </div>
              )}
              {(isNew || isPrep) && (
                <button
                  onClick={() => setCancellingOrder(order)}
                  className="px-2.5 py-2 border border-rose-500/30 text-rose-600 hover:bg-rose-500/10 rounded-lg text-xs font-semibold transition-all shrink-0 cursor-pointer"
                  title="Cancel Order"
                >
                  Cancel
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
      <div className="rounded-xl border border-border bg-card p-3 sm:p-4 shadow-xs flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3">
        {/* Left: Operational Status & Sync State */}
        <div className="flex items-center gap-3 min-w-0 flex-wrap">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-400">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
            <span className="text-xs font-semibold uppercase tracking-wider">Live Kitchen</span>
          </div>

          <div className="h-5 w-[1px] bg-border hidden sm:block" />

          {/* Quick Summary Counts */}
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">
              {newOrders.length + preparingOrders.length} in queue
            </span>
            <span>·</span>
            <span>{totalDoneTodayCount} completed</span>
          </div>

          <div className="h-5 w-[1px] bg-border hidden sm:block" />

          {/* Offline / Online Network Indicator */}
          {syncState.status === 'syncing' ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20 text-xs font-medium">
              <span className="inline-block animate-spin text-xs">↻</span>
              <span>Syncing...</span>
            </div>
          ) : syncState.status === 'offline' ? (
            <button
              onClick={handleManualRefresh}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/25 text-xs font-medium transition-all cursor-pointer"
              title="Working Offline. Click to test connection and sync."
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              <span>Offline {syncState.pendingCount > 0 ? `(${syncState.pendingCount} Queued)` : ''}</span>
              <span className="underline ml-1">Sync</span>
            </button>
          ) : syncState.pendingCount > 0 ? (
            <button
              onClick={handleManualRefresh}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-800 dark:text-blue-300 border border-blue-500/25 text-xs font-medium transition-all cursor-pointer"
              title="Pending updates queued for sync. Click to sync."
            >
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
              <span>Online · {syncState.pendingCount} to Sync</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 text-xs font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span>Online</span>
            </div>
          )}
        </div>

        {/* Right: Operational Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Audio Alerts Toggle */}
          <button
            onClick={toggleSoundAlerts}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
              soundEnabled
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                : 'border-border bg-card text-muted-foreground hover:bg-muted'
            }`}
            title={soundEnabled ? 'Audio alerts active for new incoming orders' : 'Audio alerts muted'}
          >
            {soundEnabled ? 'Alerts On' : 'Alerts Muted'}
          </button>

          {/* Auto KOT Toggle */}
          <button
            onClick={handleToggleAutoPrintKitchen}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
              autoPrintKitchenEnabled
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20'
                : 'border-border bg-card text-muted-foreground hover:bg-muted'
            }`}
            title="Auto-Print KOT to kitchen printer on order arrival"
          >
            Auto KOT: {autoPrintKitchenEnabled ? 'ON' : 'OFF'}
          </button>

          {/* Auto Bill Preset Dropdown */}
          <div className="relative">
            <div className="flex items-center rounded-lg border border-border bg-card overflow-hidden">
              <button
                type="button"
                onClick={handleToggleAutoPrintFrontDesk}
                className={`px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  autoPrintFrontDeskEnabled
                    ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20'
                    : 'text-muted-foreground hover:bg-muted'
                }`}
                title="Toggle Auto-Print Front Desk Customer Bill"
              >
                Auto Bill: {autoPrintFrontDeskEnabled ? (autoBillDelayMinutes === 0 ? 'Insta' : `${autoBillDelayMinutes}m`) : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => setShowAutoBillPopover(!showAutoBillPopover)}
                className="px-2 py-1.5 border-l border-border text-xs text-muted-foreground hover:bg-muted cursor-pointer"
                title="Choose Auto Bill Timing"
              >
                ▾
              </button>
            </div>

            {showAutoBillPopover && (
              <div className="absolute right-0 top-full mt-2 w-72 bg-card border border-border rounded-xl shadow-xl p-3 z-50">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-border">
                  <span className="font-semibold text-xs text-foreground">Auto Bill Timing</span>
                  <button
                    type="button"
                    onClick={() => setShowAutoBillPopover(false)}
                    className="p-1 rounded text-muted-foreground hover:text-foreground text-xs cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground mb-2.5 leading-snug">
                  Choose delay before customer bill prints automatically:
                </p>

                <button
                  type="button"
                  onClick={() => handleSelectAutoBillTiming(null)}
                  className={`w-full py-1.5 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-between transition-all mb-2 cursor-pointer ${
                    !autoPrintFrontDeskEnabled
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                      : 'bg-muted/40 text-muted-foreground hover:bg-muted border border-transparent'
                  }`}
                >
                  <span>Auto Bill Disabled (OFF)</span>
                  {!autoPrintFrontDeskEnabled && <span className="text-rose-600 font-bold">✓</span>}
                </button>

                <div className="grid grid-cols-5 gap-1.5">
                  {(AUTO_BILL_TIMING_OPTIONS || []).map((opt) => {
                    const isSelected = autoPrintFrontDeskEnabled && autoBillDelayMinutes === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleSelectAutoBillTiming(opt.value)}
                        className={`py-1.5 px-1 rounded-md text-xs font-bold text-center transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-muted/50 hover:bg-muted text-foreground border border-border/60'
                        }`}
                        title={opt.desc}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Full Screen Toggle */}
          <button
            type="button"
            onClick={toggleKdsFullscreen}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
              isKdsFullscreen
                ? 'border-[#c59b27] bg-[#c59b27] text-slate-950 font-bold'
                : 'border-border bg-card hover:bg-muted text-foreground'
            }`}
            title={isKdsFullscreen ? 'Exit Full Screen' : 'Enter Full Screen KDS Mode'}
          >
            {isKdsFullscreen ? 'Exit Fullscreen' : 'Full Screen'}
          </button>

          {/* Refresh Button */}
          <button
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold transition-all cursor-pointer disabled:opacity-50"
            title="Refresh Orders"
          >
            {isRefreshing ? 'Refreshing…' : 'Refresh'}
          </button>

          {/* Test Print */}
          <button
            onClick={handleTestPrint}
            className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold transition-all cursor-pointer"
            title="Print test ticket"
          >
            Test Print
          </button>

          {/* Quick Nav Links */}
          <button
            onClick={() => router.push('/admin/reports?tab=zreport')}
            className="px-3 py-1.5 rounded-lg border border-border bg-card text-foreground hover:bg-muted text-xs font-semibold transition-all cursor-pointer"
            title="View Z-Reports"
          >
            Z-Reports
          </button>

          <Link
            href="/admin/settings"
            className="px-3 py-1.5 rounded-lg border border-border bg-card text-foreground hover:bg-muted text-xs font-semibold transition-all cursor-pointer"
            title="Settings"
          >
            Settings
          </Link>
        </div>
      </div>

      {/* KPI Stats Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        {/* New Orders */}
        <div className="bg-card border border-border border-l-4 border-l-blue-500 rounded-xl p-4 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">New Orders</span>
            <span className="text-[10px] font-semibold font-mono bg-blue-500/10 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded">Incoming</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold font-mono text-foreground tabular-nums tracking-tight">
              {newOrders.length}
            </span>
            <span className="text-xs text-muted-foreground">tickets to dispatch</span>
          </div>
        </div>

        {/* In Kitchen */}
        <div className="bg-card border border-border border-l-4 border-l-[#c59b27] rounded-xl p-4 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">In Kitchen</span>
            <span className="text-[10px] font-semibold font-mono bg-[#c59b27]/10 text-[#c59b27] px-2 py-0.5 rounded">Cooking</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold font-mono text-[#c59b27] tabular-nums tracking-tight">
              {preparingOrders.length}
            </span>
            <span className="text-xs text-muted-foreground">in active prep</span>
          </div>
        </div>

        {/* Done Today */}
        <div className="bg-card border border-border border-l-4 border-l-emerald-500 rounded-xl p-4 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Completed Today</span>
            {totalDoneTodayRevenue > 0 && (
              <span className="text-xs font-bold font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                ₹{totalDoneTodayRevenue.toLocaleString('en-IN')}
              </span>
            )}
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold font-mono text-foreground tabular-nums tracking-tight">
              {totalDoneTodayCount}
            </span>
            <span className="text-xs text-muted-foreground">orders served</span>
          </div>
        </div>
      </div>

      {/* Primary Status Tabs & Search Controls */}
      <div className="bg-card border border-border rounded-xl p-3 shadow-xs flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        {/* Primary Segmented Tabs: Running, Completed, All, Void */}
        <div className="flex items-center p-1 bg-muted/60 border border-border/80 rounded-lg gap-1 overflow-x-auto scrollbar-hide shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('running')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
              activeTab === 'running'
                ? 'bg-[#c59b27] text-slate-950 shadow-2xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>Running</span>
            <span className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] ${
              activeTab === 'running' ? 'bg-slate-950/20 text-slate-950 font-semibold' : 'bg-muted text-foreground'
            }`}>
              {runningOrdersCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('completed')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
              activeTab === 'completed'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>Completed</span>
            <span className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] ${
              activeTab === 'completed' ? 'bg-white/20 text-white font-semibold' : 'bg-muted text-foreground'
            }`}>
              {completedOrdersCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
              activeTab === 'all'
                ? 'bg-primary text-primary-foreground shadow-2xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>All</span>
            <span className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] ${
              activeTab === 'all' ? 'bg-primary-foreground/20 text-primary-foreground font-semibold' : 'bg-muted text-foreground'
            }`}>
              {todayOrders.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('cancelled')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
              activeTab === 'cancelled'
                ? 'bg-rose-600 text-white shadow-2xs'
                : 'text-rose-600 dark:text-rose-400 hover:text-rose-700'
            }`}
          >
            <span>Void / Cancelled</span>
            <span className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] ${
              activeTab === 'cancelled' ? 'bg-white/20 text-white font-semibold' : 'bg-rose-500/10 text-rose-600'
            }`}>
              {totalCancelledCount}
            </span>
          </button>
        </div>

        {/* Secondary: Filters & Live Search Input */}
        <div className="flex items-center gap-2 flex-1 justify-end flex-wrap sm:flex-nowrap">
          {/* Date Range Selector Pills */}
          <div className="flex items-center p-0.5 bg-muted/50 border border-border/60 rounded-lg text-xs shrink-0">
            {(['today', 'yesterday', '7days', '30days', 'all'] as const).map(range => (
              <button
                key={range}
                type="button"
                onClick={() => handleDateRangeChange(range)}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer capitalize ${
                  dateRange === range
                    ? 'bg-background text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {range === '7days' ? '7 Days' : range === '30days' ? '30 Days' : range}
              </button>
            ))}
          </div>

          {/* Payment Status Pills */}
          <div className="flex items-center p-0.5 bg-muted/50 border border-border/60 rounded-lg text-xs shrink-0 hidden md:flex">
            {(['all', 'paid', 'pending'] as const).map(mode => (
              <button
                key={mode}
                type="button"
                onClick={() => setPaymentStatusFilter(mode)}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer capitalize ${
                  paymentStatusFilter === mode
                    ? 'bg-background text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {mode === 'all' ? 'All Pay' : mode}
              </button>
            ))}
          </div>

          {/* Channel Filter Pills */}
          <div className="flex items-center p-0.5 bg-muted/50 border border-border/60 rounded-lg text-xs shrink-0">
            <button
              type="button"
              onClick={() => setChannelFilter('all')}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                channelFilter === 'all'
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setChannelFilter('dinein')}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                channelFilter === 'dinein'
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Dine-In
            </button>
            <button
              type="button"
              onClick={() => setChannelFilter('takeaway')}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                channelFilter === 'takeaway'
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Parcel
            </button>
          </div>

          {/* Search Input */}
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search invoice, ID, token, phone, table..."
              className="w-full px-3 py-1.5 bg-background border border-border rounded-lg text-xs font-medium text-foreground focus:outline-hidden focus:ring-1 focus:ring-[#c59b27] shadow-2xs placeholder:text-muted-foreground"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded text-xs cursor-pointer"
                title="Clear search"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Dynamic Main Board View based on activeTab */}
      {activeTab === 'cancelled' ? (
        /* Dedicated Cancelled Orders View */
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-card border border-rose-500/30 shadow-2xs">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
              <h2 className="font-bold text-sm text-foreground">Cancelled &amp; Voided Orders Today</h2>
            </div>
            <span className="bg-rose-500/15 text-rose-700 dark:text-rose-300 font-bold px-2.5 py-0.5 rounded-full text-xs font-mono border border-rose-500/20 shadow-2xs">
              {activeCancelledOrders.length} Cancelled
            </span>
          </div>

          {activeCancelledOrders.length === 0 ? (
            <div className="border border-border/70 rounded-xl py-12 px-4 flex flex-col items-center justify-center text-center bg-card shadow-2xs">
              <p className="text-xs font-semibold text-foreground">No Cancelled Orders</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                All customer orders today have been processed cleanly without cancellations.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {paginatedCancelledOrders.map(renderOrderCard)}
              </div>

              {/* Cancelled Orders Pagination Bar */}
              {activeCancelledOrders.length > cancelledPageSize && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3 bg-card border border-border rounded-xl text-xs shadow-2xs">
                  <span className="text-muted-foreground tabular-nums">
                    Showing <strong className="text-foreground">{(cancelledPage - 1) * cancelledPageSize + 1}</strong>–
                    <strong className="text-foreground">{Math.min(cancelledPage * cancelledPageSize, activeCancelledOrders.length)}</strong> of{' '}
                    <strong className="text-foreground">{activeCancelledOrders.length}</strong> cancelled orders
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCancelledPage(p => Math.max(1, p - 1))}
                      disabled={cancelledPage <= 1}
                      className="inline-flex items-center justify-center h-8 px-3 rounded-lg border border-border bg-background text-foreground hover:bg-muted disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer text-xs font-semibold"
                    >
                      Prev
                    </button>
                    <span className="px-2.5 py-1 text-xs font-mono font-bold text-foreground">
                      {cancelledPage} / {cancelledTotalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCancelledPage(p => Math.min(cancelledTotalPages, p + 1))}
                      disabled={cancelledPage >= cancelledTotalPages}
                      className="inline-flex items-center justify-center h-8 px-3 rounded-lg border border-border bg-background text-foreground hover:bg-muted disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer text-xs font-semibold"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : activeTab === 'completed' ? (
        /* Dedicated Completed Orders View with Full Pagination */
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-card border border-border shadow-2xs">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              <h2 className="font-bold text-sm text-foreground">Completed &amp; Served Orders Today</h2>
            </div>
            <div className="flex items-center gap-2">
              <span className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-bold px-2.5 py-0.5 rounded-full text-xs font-mono border border-emerald-500/20 shadow-2xs">
                {completedOrders.length} Done
              </span>
            </div>
          </div>

          {completedOrders.length === 0 ? (
            <div className="border border-border/70 rounded-xl py-12 px-4 flex flex-col items-center justify-center text-center bg-card shadow-2xs">
              <p className="text-xs font-semibold text-foreground">No Completed Orders Yet</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Orders marked as served or settled today will list here.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {/* Top Quick Status & Page Size Selector */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 bg-card border border-border/80 rounded-xl text-xs shadow-2xs">
                <span className="text-muted-foreground tabular-nums font-medium">
                  Showing <strong className="text-foreground">{(completedPage - 1) * completedPageSize + 1}</strong>–
                  <strong className="text-foreground">{Math.min(completedPage * completedPageSize, completedOrders.length)}</strong> of{' '}
                  <strong className="text-foreground">{completedOrders.length}</strong> orders
                </span>
                <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                  <span className="text-muted-foreground text-[11px]">Per page:</span>
                  <select
                    value={completedPageSize}
                    onChange={(e) => {
                      setCompletedPageSize(Number(e.target.value));
                      setCompletedPage(1);
                    }}
                    className="bg-background border border-border rounded-md px-2 py-1 text-xs font-medium text-foreground outline-none cursor-pointer"
                  >
                    <option value={12}>12 orders</option>
                    <option value={24}>24 orders</option>
                    <option value={48}>48 orders</option>
                  </select>
                </div>
              </div>

              {/* Paginated Orders Grid (Fast render, zero DOM bloat) */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {paginatedCompletedOrders.map(renderOrderCard)}
              </div>

              {/* Bottom Pagination Bar */}
              {completedOrders.length > completedPageSize && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3 bg-card border border-border rounded-xl mt-1 text-xs shadow-2xs">
                  <span className="text-muted-foreground tabular-nums">
                    Page <strong className="text-foreground">{completedPage}</strong> of{' '}
                    <strong className="text-foreground">{completedTotalPages}</strong>
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap justify-center">
                    <button
                      type="button"
                      onClick={() => setCompletedPage(1)}
                      disabled={completedPage <= 1}
                      className="inline-flex items-center justify-center h-8 px-2.5 rounded-lg border border-border bg-background text-foreground hover:bg-muted disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer text-xs font-medium"
                      title="First Page"
                    >
                      «
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompletedPage(p => Math.max(1, p - 1))}
                      disabled={completedPage <= 1}
                      className="inline-flex items-center justify-center h-8 px-3 rounded-lg border border-border bg-background text-foreground hover:bg-muted disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer text-xs font-semibold"
                    >
                      Prev
                    </button>

                    <div className="flex items-center gap-1">
                      {Array.from({ length: completedTotalPages }, (_, i) => i + 1)
                        .filter(p => p === 1 || p === completedTotalPages || Math.abs(p - completedPage) <= 1)
                        .map((p, idx, arr) => {
                          const prev = arr[idx - 1];
                          const hasGap = prev && p - prev > 1;
                          return (
                            <div key={p} className="flex items-center gap-1">
                              {hasGap && <span className="px-1 text-muted-foreground">…</span>}
                              <button
                                type="button"
                                onClick={() => setCompletedPage(p)}
                                className={`h-8 min-w-[32px] px-2.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                  completedPage === p
                                    ? 'bg-foreground text-background shadow-xs'
                                    : 'border border-border bg-background text-muted-foreground hover:text-foreground hover:bg-muted'
                                }`}
                              >
                                {p}
                              </button>
                            </div>
                          );
                        })}
                    </div>

                    <button
                      type="button"
                      onClick={() => setCompletedPage(p => Math.min(completedTotalPages, p + 1))}
                      disabled={completedPage >= completedTotalPages}
                      className="inline-flex items-center justify-center h-8 px-3 rounded-lg border border-border bg-background text-foreground hover:bg-muted disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer text-xs font-semibold"
                    >
                      Next
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompletedPage(completedTotalPages)}
                      disabled={completedPage >= completedTotalPages}
                      className="inline-flex items-center justify-center h-8 px-2.5 rounded-lg border border-border bg-background text-foreground hover:bg-muted disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer text-xs font-medium"
                      title="Last Page"
                    >
                      »
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : activeTab === 'running' ? (
        /* Focused Running Orders View (New + Kitchen) */
        newOrders.length === 0 && preparingOrders.length === 0 ? (
          <div className="border border-border/70 rounded-xl py-14 px-4 flex flex-col items-center justify-center text-center bg-card shadow-2xs">
            <h3 className="text-sm font-bold text-foreground">Kitchen Queue Clear</h3>
            <p className="text-xs text-muted-foreground mt-1 max-w-sm">
              All active orders have been prepared and served. Incoming orders will show up here automatically.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Column 1: New Orders */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between p-3 rounded-xl bg-card border border-border shadow-2xs">
                <h2 className="font-bold text-sm flex items-center gap-2 text-foreground">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-500 animate-pulse" />
                  <span>New Orders</span>
                </h2>
                <span className="bg-muted text-foreground font-bold px-2.5 py-0.5 rounded-full text-xs font-mono border border-border">
                  {newOrders.length}
                </span>
              </div>
              {newOrders.length === 0 ? (
                <div className="border border-border/70 rounded-xl py-10 px-4 flex flex-col items-center justify-center text-center bg-card/50 shadow-2xs">
                  <p className="text-xs font-semibold text-foreground">No New Orders</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">All tickets have been dispatched to kitchen.</p>
                </div>
              ) : (
                <>
                  {paginatedNewOrders.map(renderOrderCard)}
                  {newOrders.length > RUNNING_PAGE_SIZE && (
                    <div className="flex items-center justify-between px-3 py-2 rounded-xl border border-border bg-card text-xs">
                      <span className="text-muted-foreground">Page {newOrdersPage} / {newOrdersTotalPages} ({newOrders.length})</span>
                      <div className="flex gap-1.5">
                        <button type="button" onClick={() => setNewOrdersPage(p => Math.max(1, p - 1))} disabled={newOrdersPage <= 1} className="px-2.5 py-1 rounded-lg border border-border bg-background disabled:opacity-40 cursor-pointer">Prev</button>
                        <button type="button" onClick={() => setNewOrdersPage(p => Math.min(newOrdersTotalPages, p + 1))} disabled={newOrdersPage >= newOrdersTotalPages} className="px-2.5 py-1 rounded-lg border border-border bg-background disabled:opacity-40 cursor-pointer">Next</button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Column 2: In Kitchen */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between p-3 rounded-xl bg-card border border-border shadow-2xs">
                <h2 className="font-bold text-sm flex items-center gap-2 text-foreground">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#c59b27] animate-pulse" />
                  <span>In Kitchen</span>
                </h2>
                <span className="bg-[#c59b27]/15 text-[#c59b27] font-bold px-2.5 py-0.5 rounded-full text-xs font-mono border border-[#c59b27]/30">
                  {preparingOrders.length}
                </span>
              </div>
              {preparingOrders.length === 0 ? (
                <div className="border border-border/70 rounded-xl py-10 px-4 flex flex-col items-center justify-center text-center bg-card/50 shadow-2xs">
                  <p className="text-xs font-semibold text-foreground">Cooking Queue Clear</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">Chefs are caught up on all cooking tickets.</p>
                </div>
              ) : (
                <>
                  {paginatedPreparingOrders.map(renderOrderCard)}
                  {preparingOrders.length > RUNNING_PAGE_SIZE && (
                    <div className="flex items-center justify-between px-3 py-2 rounded-xl border border-border bg-card text-xs">
                      <span className="text-muted-foreground">Page {preparingOrdersPage} / {preparingOrdersTotalPages} ({preparingOrders.length})</span>
                      <div className="flex gap-1.5">
                        <button type="button" onClick={() => setPreparingOrdersPage(p => Math.max(1, p - 1))} disabled={preparingOrdersPage <= 1} className="px-2.5 py-1 rounded-lg border border-border bg-background disabled:opacity-40 cursor-pointer">Prev</button>
                        <button type="button" onClick={() => setPreparingOrdersPage(p => Math.min(preparingOrdersTotalPages, p + 1))} disabled={preparingOrdersPage >= preparingOrdersTotalPages} className="px-2.5 py-1 rounded-lg border border-border bg-background disabled:opacity-40 cursor-pointer">Next</button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )
      ) : (
        /* Regular 3-Column Kanban Board (activeTab === 'all') */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Column 1: New Orders */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between p-3 rounded-xl bg-card border border-border shadow-2xs">
              <h2 className="font-bold text-sm flex items-center gap-2 text-foreground">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                <span>New Orders</span>
              </h2>
              <span className="bg-muted text-foreground font-bold px-2.5 py-0.5 rounded-full text-xs font-mono border border-border">
                {newOrders.length}
              </span>
            </div>
            {newOrders.length === 0 ? (
              <div className="border border-border/70 rounded-xl py-10 px-4 flex flex-col items-center justify-center text-center bg-card/50 shadow-2xs">
                <p className="text-xs font-semibold text-foreground">No new orders</p>
              </div>
            ) : (
              <>
                {paginatedNewOrders.map(renderOrderCard)}
                {newOrders.length > RUNNING_PAGE_SIZE && (
                  <div className="flex items-center justify-between px-3 py-2 rounded-xl border border-border bg-card text-xs">
                    <span className="text-muted-foreground">Page {newOrdersPage} / {newOrdersTotalPages} ({newOrders.length})</span>
                    <div className="flex gap-1.5">
                      <button type="button" onClick={() => setNewOrdersPage(p => Math.max(1, p - 1))} disabled={newOrdersPage <= 1} className="px-2.5 py-1 rounded-lg border border-border bg-background disabled:opacity-40 cursor-pointer">Prev</button>
                      <button type="button" onClick={() => setNewOrdersPage(p => Math.min(newOrdersTotalPages, p + 1))} disabled={newOrdersPage >= newOrdersTotalPages} className="px-2.5 py-1 rounded-lg border border-border bg-background disabled:opacity-40 cursor-pointer">Next</button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Column 2: In Kitchen */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between p-3 rounded-xl bg-card border border-border shadow-2xs">
              <h2 className="font-bold text-sm flex items-center gap-2 text-foreground">
                <span className="w-2.5 h-2.5 rounded-full bg-[#c59b27]" />
                <span>In Kitchen</span>
              </h2>
              <span className="bg-[#c59b27]/15 text-[#c59b27] font-bold px-2.5 py-0.5 rounded-full text-xs font-mono border border-[#c59b27]/30">
                {preparingOrders.length}
              </span>
            </div>
            {preparingOrders.length === 0 ? (
              <div className="border border-border/70 rounded-xl py-10 px-4 flex flex-col items-center justify-center text-center bg-card/50 shadow-2xs">
                <p className="text-xs font-semibold text-foreground">Kitchen queue clear</p>
              </div>
            ) : (
              <>
                {paginatedPreparingOrders.map(renderOrderCard)}
                {preparingOrders.length > RUNNING_PAGE_SIZE && (
                  <div className="flex items-center justify-between px-3 py-2 rounded-xl border border-border bg-card text-xs">
                    <span className="text-muted-foreground">Page {preparingOrdersPage} / {preparingOrdersTotalPages} ({preparingOrders.length})</span>
                    <div className="flex gap-1.5">
                      <button type="button" onClick={() => setPreparingOrdersPage(p => Math.max(1, p - 1))} disabled={preparingOrdersPage <= 1} className="px-2.5 py-1 rounded-lg border border-border bg-background disabled:opacity-40 cursor-pointer">Prev</button>
                      <button type="button" onClick={() => setPreparingOrdersPage(p => Math.min(preparingOrdersTotalPages, p + 1))} disabled={preparingOrdersPage >= preparingOrdersTotalPages} className="px-2.5 py-1 rounded-lg border border-border bg-background disabled:opacity-40 cursor-pointer">Next</button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Column 3: Completed */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between p-3 rounded-xl bg-card border border-border shadow-2xs">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                <h2 className="font-bold text-sm text-foreground">Completed</h2>
              </div>
              <span className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-bold px-2.5 py-0.5 rounded-full text-xs font-mono border border-emerald-500/30 shadow-2xs">
                {completedOrders.length} Done
              </span>
            </div>
            {completedOrders.length === 0 ? (
              <div className="border border-border/70 rounded-xl py-10 px-4 flex flex-col items-center justify-center text-center bg-card/50 shadow-2xs">
                <p className="text-xs font-semibold text-foreground">No completed orders yet</p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {(showAllCompleted ? paginatedKanbanCompletedOrders : latestCompletedPreviews).map(renderOrderCard)}

                {completedOrders.length > 10 && !showAllCompleted && (
                  <button
                    type="button"
                    onClick={() => setShowAllCompleted(true)}
                    className="w-full py-2.5 px-3 text-xs font-bold rounded-xl border border-dashed border-emerald-500/40 text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    View All {completedOrders.length} Completed Orders (Paginated)
                  </button>
                )}

                {showAllCompleted && (
                  <div className="flex items-center justify-between p-2 rounded-xl bg-card border border-border text-xs shadow-2xs">
                    <button
                      type="button"
                      onClick={() => setShowAllCompleted(false)}
                      className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      Top 10 only
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setKanbanCompletedPage(p => Math.max(1, p - 1))}
                        disabled={kanbanCompletedPage <= 1}
                        className="h-7 px-2 rounded-md border border-border bg-background text-foreground hover:bg-muted disabled:opacity-40 disabled:pointer-events-none text-xs font-semibold cursor-pointer"
                      >
                        Prev
                      </button>
                      <span className="text-[11px] font-mono font-bold px-1.5 text-foreground">
                        {kanbanCompletedPage}/{kanbanCompletedTotalPages}
                      </span>
                      <button
                        type="button"
                        onClick={() => setKanbanCompletedPage(p => Math.min(kanbanCompletedTotalPages, p + 1))}
                        disabled={kanbanCompletedPage >= kanbanCompletedTotalPages}
                        className="h-7 px-2 rounded-md border border-border bg-background text-foreground hover:bg-muted disabled:opacity-40 disabled:pointer-events-none text-xs font-semibold cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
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
              {toast.type === 'success' && <span className="text-emerald-400 font-bold text-xs shrink-0">✓</span>}
              {toast.type === 'error' && <span className="text-rose-400 font-bold text-xs shrink-0">✕</span>}
              {toast.type === 'info' && <span className="text-sky-400 font-bold text-xs shrink-0">●</span>}
              <span className="text-xs leading-snug break-words">{toast.message}</span>
            </div>
            <button
              onClick={() => removeToast(toast.id)}
              className="text-white/60 hover:text-white p-1 rounded-md transition-colors shrink-0 cursor-pointer text-xs leading-none"
            >
              ✕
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
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                <h3 className="font-semibold text-sm">Void / Cancel Item</h3>
              </div>
              <button
                type="button"
                onClick={() => setVoidModalItem(null)}
                className="p-1 rounded-lg text-muted-foreground hover:bg-muted text-xs cursor-pointer"
              >
                ✕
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
                className="flex-1 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                {isVoiding ? 'Voiding...' : 'Confirm Void'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Order In-App Modal */}
      {cancellingOrder && (
        <CancelOrderModal
          isOpen={Boolean(cancellingOrder)}
          order={cancellingOrder}
          onConfirm={handleConfirmCancelOrder}
          onClose={() => setCancellingOrder(null)}
        />
      )}

      {/* Complete Order Details & Audit Modal */}
      {selectedOrderForDetail && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-card border border-border rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="p-4 border-b border-border flex items-center justify-between bg-muted/40">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="font-bold text-base text-foreground">
                  Order Details
                </span>
                <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-primary/15 text-primary border border-primary/25 font-bold">
                  {selectedOrderForDetail.id}
                </span>
                {selectedOrderForDetail.invoiceNo && (
                  <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-bold">
                    Inv: #{selectedOrderForDetail.invoiceNo}
                  </span>
                )}
                {selectedOrderForDetail.tokenNumber && (
                  <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-slate-800 text-white dark:bg-slate-700 font-bold">
                    Token #{selectedOrderForDetail.tokenNumber}
                  </span>
                )}
              </div>
              <button
                onClick={() => setSelectedOrderForDetail(null)}
                className="p-1 rounded-lg text-muted-foreground hover:bg-muted transition-colors cursor-pointer text-sm"
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 overflow-y-auto space-y-4 flex-1 text-xs">
              {/* Key Meta Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-muted/30 border border-border">
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase font-bold block">Type & Destination</span>
                  <span className="font-semibold text-foreground text-xs mt-0.5 block">
                    {selectedOrderForDetail.orderType || (selectedOrderForDetail.tableNumber?.toLowerCase().includes('takeaway') ? 'Takeaway' : 'Dine-In')} • {selectedOrderForDetail.tableNumber}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase font-bold block">Customer</span>
                  <span className="font-semibold text-foreground text-xs mt-0.5 block">
                    {selectedOrderForDetail.customerName || 'Walk-in Guest'}
                    {selectedOrderForDetail.customerPhone ? ` (${selectedOrderForDetail.customerPhone})` : ''}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase font-bold block">Waiter / Server</span>
                  <span className="font-semibold text-foreground text-xs mt-0.5 block">
                    {selectedOrderForDetail.waiterName || 'Counter Staff'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase font-bold block">Status & Payment</span>
                  <span className="font-semibold text-foreground text-xs mt-0.5 block">
                    {selectedOrderForDetail.status} • {selectedOrderForDetail.paymentMode || 'Pending'}
                  </span>
                </div>
              </div>

              {/* Items Table */}
              <div>
                <h4 className="font-bold text-xs text-foreground mb-1.5 flex items-center justify-between">
                  <span>Ordered Items ({selectedOrderForDetail.items?.length || 0})</span>
                  <span className="text-muted-foreground font-normal">Prices inclusive of 5% GST</span>
                </h4>
                <div className="border border-border rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/60 text-[10px] uppercase font-bold text-muted-foreground border-b border-border">
                      <tr>
                        <th className="py-1.5 px-3">Item</th>
                        <th className="py-1.5 px-2 text-center">Dietary</th>
                        <th className="py-1.5 px-2 text-center">Qty</th>
                        <th className="py-1.5 px-3 text-right">Price</th>
                        <th className="py-1.5 px-3 text-right">Line Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {(selectedOrderForDetail.items || []).map((it: any, idx: number) => (
                        <tr key={idx} className="hover:bg-muted/20">
                          <td className="py-2 px-3 font-medium text-foreground">
                            <div>{it.name}</div>
                            {it.notes && <div className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5">Note: {it.notes}</div>}
                          </td>
                          <td className="py-2 px-2 text-center">
                            <span className={`inline-block w-2.5 h-2.5 rounded-full ${it.dietary === 'Veg' ? 'bg-emerald-600' : 'bg-red-600'}`} />
                          </td>
                          <td className="py-2 px-2 text-center font-bold font-mono">{it.quantity}×</td>
                          <td className="py-2 px-3 text-right font-mono">₹{Number(it.price || 0).toFixed(2)}</td>
                          <td className="py-2 px-3 text-right font-bold font-mono">₹{(Number(it.price || 0) * Number(it.quantity || 1)).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Bill Financial Breakdown */}
              <div className="p-3 rounded-xl bg-muted/40 border border-border space-y-1.5 font-mono text-xs">
                <div className="flex justify-between text-muted-foreground">
                  <span>Subtotal:</span>
                  <span>₹{Number(selectedOrderForDetail.subtotal || selectedOrderForDetail.totalAmount || 0).toFixed(2)}</span>
                </div>
                {Number(selectedOrderForDetail.discountAmount || 0) > 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                    <span>Discount:</span>
                    <span>-₹{Number(selectedOrderForDetail.discountAmount).toFixed(2)}</span>
                  </div>
                )}
                {Number(selectedOrderForDetail.taxAmount || 0) > 0 && (
                  <div className="flex justify-between text-muted-foreground text-[11px]">
                    <span>GST (5% Inclusive: CGST 2.5% + SGST 2.5%):</span>
                    <span>₹{Number(selectedOrderForDetail.taxAmount).toFixed(2)}</span>
                  </div>
                )}
                {Number(selectedOrderForDetail.packingCharge || 0) > 0 && (
                  <div className="flex justify-between text-muted-foreground text-[11px]">
                    <span>Packing Charges:</span>
                    <span>₹{Number(selectedOrderForDetail.packingCharge).toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-sm text-foreground pt-1.5 border-t border-border">
                  <span>Grand Total:</span>
                  <span className="text-primary font-bold text-base">₹{Number(selectedOrderForDetail.totalAmount || 0).toFixed(2)}</span>
                </div>
              </div>

              {/* Cancellation Reason if cancelled */}
              {selectedOrderForDetail.status === 'Cancelled' && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-800 dark:text-rose-200">
                  <span className="font-bold block text-xs">Cancellation Reason:</span>
                  <span className="text-xs mt-0.5 block">{selectedOrderForDetail.cancelReason || 'Cancelled by staff'}</span>
                  {selectedOrderForDetail.cancelledAt && (
                    <span className="text-[10px] text-muted-foreground mt-1 block">
                      Cancelled at: {new Date(selectedOrderForDetail.cancelledAt).toLocaleString()}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Modal Actions Footer */}
            <div className="p-3 border-t border-border bg-muted/40 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDirectPrintKOT(selectedOrderForDetail)}
                  className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold cursor-pointer shadow-xs"
                >
                  Reprint KOT
                </button>
                <button
                  type="button"
                  onClick={() => handleDirectPrintBill(selectedOrderForDetail)}
                  className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold cursor-pointer shadow-xs"
                >
                  Reprint Bill
                </button>
                <button
                  type="button"
                  onClick={() => handleDirectPrintBoth(selectedOrderForDetail)}
                  className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold cursor-pointer shadow-xs"
                >
                  Print Both
                </button>
              </div>

              <div className="flex items-center gap-2">
                {selectedOrderForDetail.status === 'Completed' &&
                  (selectedOrderForDetail.businessDateKey || getBusinessDateKey(selectedOrderForDetail.createdAt || Date.now())) === currentBusinessDate && (
                  <button
                    type="button"
                    onClick={() => {
                      handleReopenToCart(selectedOrderForDetail);
                      setSelectedOrderForDetail(null);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-primary/40 bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold cursor-pointer shadow-xs active:scale-95"
                    title="Reopen order to POS cart to add items, modify bill, or re-settle"
                  >
                    Reopen to Cart
                  </button>
                )}
                {selectedOrderForDetail.status !== 'Cancelled' && (
                  <button
                    type="button"
                    onClick={() => {
                      setCancellingOrder(selectedOrderForDetail);
                      setSelectedOrderForDetail(null);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer"
                  >
                    Cancel Order
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedOrderForDetail(null)}
                  className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
