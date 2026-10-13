'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  getLatestOrderTimestamp,
  updateOrderStatus,
  getOrders,
  getSettings,
  updateSettings,
  getDailySalesSummary,
  recordOrderPrint,
} from '@/app/actions';
import {
  Bell,
  BellOff,
  Volume2,
  CheckCircle,
  ChefHat,
  Clock,
  X,
  RefreshCw,
  TableProperties,
  Printer,
  Receipt,
  FileSpreadsheet,
  Sliders,
  Zap,
} from 'lucide-react';
import { PrinterService } from '@/lib/printer/PrinterService';
import { getStoredPrinterConfig, saveStoredPrinterConfig, syncStoredPrinterConfig } from '@/lib/printer/printerStorage';
import ZReportModal from '@/components/admin/ZReportModal';

interface ToastItem {
  id: string;
  type: 'info' | 'success' | 'error';
  message: string;
}

function timeAgo(isoString: string | number) {
  if (!isoString) return '';
  const diff = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  return `${Math.floor(diff / 3600)}h ago`;
}

export default function OrdersClient({ initialOrders, initialSettings }: { initialOrders: any[]; initialSettings?: any }) {
  const [orders, setOrders] = useState<any[]>(initialOrders);
  const [lastTimestamp, setLastTimestamp] = useState('0');
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [autoPrintEnabled, setAutoPrintEnabled] = useState(false);
  const [tick, setTick] = useState(0);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Tracks orders that have already been printed in this browser session to strictly guarantee 1 copy
  const autoPrintedIdsRef = useRef<Set<string>>(new Set());
  const isPollingRef = useRef<boolean>(false);
  const lastTimestampRef = useRef<string>('0');
  const soundEnabledRef = useRef(soundEnabled);
  const autoPrintEnabledRef = useRef(autoPrintEnabled);
  const printerConfigRef = useRef<any>(null);

  // Direct printing state
  const [restaurantDetails, setRestaurantDetails] = useState({
    name: (initialSettings?.restaurantName && initialSettings.restaurantName !== 'Shifa Hotel' && initialSettings.restaurantName !== 'SHIFA HOTEL') ? initialSettings.restaurantName : 'Hotel POS',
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
          name: (s.restaurantName && s.restaurantName !== 'Shifa Hotel' && s.restaurantName !== 'SHIFA HOTEL') ? s.restaurantName : 'Hotel POS',
          address: s.address || '',
          phone: s.phone || '',
          gstin: s.gstin || s.printer?.gstin || '',
          fssai: s.fssai || s.printer?.fssai || '',
        });

        // If configured on server or in localStorage, activate autoPrint
        const isAuto = Boolean(s.printer?.autoPrintKot ?? localConfig.autoPrintKot);
        setAutoPrintEnabled(isAuto);
        if (isAuto !== localConfig.autoPrintKot) {
          saveStoredPrinterConfig({ autoPrintKot: isAuto });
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
    autoPrintEnabledRef.current = autoPrintEnabled;
  }, [autoPrintEnabled]);

  useEffect(() => {
    printerConfigRef.current = printerConfig;
  }, [printerConfig]);

  const initAudio = () => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
  };

  const playSound = () => {
    if (soundEnabledRef.current && audioCtxRef.current) {
      const ctx = audioCtxRef.current;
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
    }
  };

  // Toggle Auto-Print KOT
  const handleToggleAutoPrint = async () => {
    const nextVal = !autoPrintEnabled;
    setAutoPrintEnabled(nextVal);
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
      `Auto-Print KOT turned ${nextVal ? 'ON (1 copy per incoming order)' : 'OFF'}`
    );
  };

  // Polling loop with rock-solid auto-print of exactly ONE copy per order
  useEffect(() => {
    let isMounted = true;

    const checkOrdersAndAutoPrint = async () => {
      if (isPollingRef.current) return;
      isPollingRef.current = true;

      try {
        const currentTimestamp = await getLatestOrderTimestamp();
        const prevTimestamp = lastTimestampRef.current;
        const isFirstPoll = prevTimestamp === '0';

        if (isFirstPoll || currentTimestamp !== prevTimestamp) {
          const freshOrders = await getOrders();
          if (!isMounted) return;
          setOrders(freshOrders);

          if (!isFirstPoll && currentTimestamp !== prevTimestamp) {
            playSound();
          }

          // Identify unprinted New orders needing 1 copy of KOT
          if (autoPrintEnabledRef.current && freshOrders && freshOrders.length > 0) {
            const unprintedOrders = freshOrders.filter(
              (o: any) =>
                o.status === 'New' &&
                (!o.kotPrintCount || o.kotPrintCount === 0) &&
                !autoPrintedIdsRef.current.has(o.id)
            );

            for (const order of unprintedOrders) {
              // Immediately flag to strictly prevent duplicate printing
              autoPrintedIdsRef.current.add(order.id);

              const tableLabel = order.tableNumber?.toLowerCase().includes('takeaway')
                ? 'Takeaway'
                : `Table ${order.tableNumber}`;

              addToast('info', `🖨️ Auto-printing KOT (1 copy) for ${tableLabel}...`);

              const kotBatch = {
                id: 'KOT-' + Date.now(),
                batchNumber: 1,
                timestamp: order.createdAt || Date.now(),
                orderId: order.id,
                tableNumber: order.tableNumber || '1',
                type: 'NEW' as const,
                items: order.items || [],
              };

              try {
                // Exactly one copy (isDuplicate = false)
                const res = await PrinterService.printKOT(kotBatch, false, printerConfigRef.current);
                if (res.success) {
                  await recordOrderPrint(order.id, 'kot');
                  addToast('success', `✓ 1 KOT printed for ${tableLabel}`);
                } else {
                  addToast('error', `Auto-print failed for ${tableLabel}: ${res.message || 'Printer error'}`);
                }
              } catch (err: any) {
                addToast('error', `Error printing KOT for ${tableLabel}: ${err.message}`);
              }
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
    setOrders(initialOrders);
  }, [initialOrders]);

  const handleUpdateStatus = async (id: string, newStatus: string) => {
    setOrders(prev => prev.map(o => (o.id === id ? { ...o, status: newStatus } : o)));
    await updateOrderStatus(id, newStatus);
    addToast('info', `Order status updated to ${newStatus}`);
  };

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    const freshOrders = await getOrders();
    setOrders(freshOrders);
    setIsRefreshing(false);
    addToast('info', 'Orders refreshed');
  };

  const enableSound = () => {
    initAudio();
    if (audioCtxRef.current?.state === 'suspended') audioCtxRef.current.resume();
    setSoundEnabled(true);
    setTimeout(playSound, 100);
    addToast('success', 'Audio alerts enabled for new orders');
  };

  // Direct 1-Click Print KOT (1 Copy)
  const handleDirectPrintKOT = async (order: any) => {
    const tableLabel = order.tableNumber?.toLowerCase().includes('takeaway') ? 'Takeaway' : `Table ${order.tableNumber}`;
    setPrintingOrderId(order.id);
    setPrintingAction('kot');
    addToast('info', `🖨️ Printing 1 KOT for ${tableLabel}...`);

    try {
      // Mark order so auto-print doesn't duplicate it
      autoPrintedIdsRef.current.add(order.id);

      const isDup = (order.kotPrintCount || 0) > 0;
      const kotBatch = {
        id: 'KOT-' + Date.now(),
        batchNumber: (order.kotPrintCount || 0) + 1,
        timestamp: order.createdAt || Date.now(),
        orderId: order.id,
        tableNumber: order.tableNumber || '1',
        type: 'NEW' as const,
        items: order.items || [],
      };

      const res = await PrinterService.printKOT(kotBatch, isDup);
      if (res.success) {
        await recordOrderPrint(order.id, 'kot');
        const fresh = await getOrders();
        setOrders(fresh);
        addToast('success', `✓ 1 KOT directly printed for ${tableLabel}`);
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
    addToast('info', `🧾 Printing Bill for ${tableLabel}...`);

    try {
      const normalizedOrder = {
        id: order.id,
        invoiceNo: order.invoiceNo,
        tableNumber: order.tableNumber,
        orderType: order.orderType || 'Dine-In',
        items: order.items || [],
        subtotal: order.subtotal || order.totalAmount,
        discountAmount: order.discountAmount || 0,
        taxAmount: order.taxAmount || 0,
        totalAmount: order.totalAmount,
        paymentMode: order.paymentMode || 'Cash',
        status: order.status || 'New',
        createdAt: order.createdAt || Date.now(),
      };

      const res = await PrinterService.printCustomerBill(
        normalizedOrder,
        restaurantDetails,
        (order.printCount || 0) > 0,
        printerConfig
      );

      if (res.success) {
        await recordOrderPrint(order.id, 'bill');
        const fresh = await getOrders();
        setOrders(fresh);
        addToast('success', `✓ Customer Bill directly printed for ${tableLabel}`);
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
    addToast('info', `🖨️ Printing both KOT & Bill for ${tableLabel}...`);

    try {
      autoPrintedIdsRef.current.add(order.id);

      const kotBatch = {
        id: 'KOT-' + Date.now(),
        batchNumber: (order.kotPrintCount || 0) + 1,
        timestamp: order.createdAt || Date.now(),
        orderId: order.id,
        tableNumber: order.tableNumber || '1',
        type: 'NEW' as const,
        items: order.items || [],
      };

      const normalizedOrder = {
        id: order.id,
        invoiceNo: order.invoiceNo,
        tableNumber: order.tableNumber,
        orderType: order.orderType || 'Dine-In',
        items: order.items || [],
        subtotal: order.subtotal || order.totalAmount,
        discountAmount: order.discountAmount || 0,
        taxAmount: order.taxAmount || 0,
        totalAmount: order.totalAmount,
        paymentMode: order.paymentMode || 'Cash',
        status: order.status || 'New',
        createdAt: order.createdAt || Date.now(),
      };

      const res = await PrinterService.printKOTAndBill(
        kotBatch,
        normalizedOrder,
        restaurantDetails,
        printerConfig
      );

      if (res.success) {
        await recordOrderPrint(order.id, 'kot');
        await recordOrderPrint(order.id, 'bill');
        const fresh = await getOrders();
        setOrders(fresh);
        addToast('success', `✓ Both KOT & Bill printed for ${tableLabel}`);
      } else {
        addToast('error', res.message || 'Failed to print KOT & Bill');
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
        addToast('success', '✓ Test ticket printed successfully!');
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
        addToast('success', '✓ Daily Z-Report printed successfully!');
      } else {
        addToast('error', res.message || 'Failed to print Z-Report');
      }
    } catch (e: any) {
      addToast('error', 'Failed to print Daily Z-Report: ' + e.message);
    } finally {
      setIsPrintingZReport(false);
    }
  };

  const newOrders = orders.filter(o => o.status === 'New');
  const preparingOrders = orders.filter(o => o.status === 'Preparing');
  const completedOrders = orders.filter(o => o.status === 'Completed').slice(0, 20);

  const renderOrderCard = (order: any) => (
    <div key={order.id} className="bg-background border border-border rounded-2xl shadow-sm overflow-hidden flex flex-col">
      {/* Top Banner */}
      <div
        className={`flex items-center justify-between px-4 py-3 border-b border-border ${
          order.status === 'New'
            ? 'bg-blue-50/60 dark:bg-blue-950/20'
            : order.status === 'Preparing'
            ? 'bg-amber-50/60 dark:bg-amber-950/20'
            : 'bg-green-50/40 dark:bg-green-950/10'
        }`}
      >
        <div className="flex items-center gap-2">
          <TableProperties className="w-4 h-4 text-muted-foreground" />
          <span className="font-bold text-base tracking-wide">
            {order.tableNumber?.toLowerCase().includes('takeaway') ? 'Takeaway' : `Table ${order.tableNumber}`}
          </span>
          {order.invoiceNo && (
            <span className="text-[10px] font-mono bg-muted text-muted-foreground px-1.5 py-0.5 rounded">
              #{order.invoiceNo}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {order.createdAt && (
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Clock className="w-3 h-3" />
              {timeAgo(order.createdAt)}
            </span>
          )}
          <span className="font-bold text-base text-primary">₹{order.totalAmount}</span>
        </div>
      </div>

      {/* Items List */}
      <div className="px-4 py-3 space-y-1.5 flex-1">
        {order.items?.map((item: any, idx: number) => (
          <div key={idx} className="flex justify-between items-center text-sm">
            <span className="flex items-center gap-2">
              <span className="bg-muted text-muted-foreground font-bold text-[11px] px-1.5 py-0.5 rounded min-w-[22px] text-center">
                {item.quantity}x
              </span>
              <span className="font-medium">{item.name}</span>
            </span>
            <span className="text-muted-foreground text-[13px]">₹{item.price * item.quantity}</span>
          </div>
        ))}
      </div>

      {/* Direct Thermal Print Toolbar */}
      <div className="px-4 py-2 border-t border-border/60 bg-muted/20 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          {order.kotPrintCount ? (
            <span className="bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 font-medium px-2 py-0.5 rounded-md">
              KOT x{order.kotPrintCount}
            </span>
          ) : null}
          {order.printCount ? (
            <span className="bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-medium px-2 py-0.5 rounded-md">
              Bill x{order.printCount}
            </span>
          ) : null}
          {!order.kotPrintCount && !order.printCount && (
            <span className="text-muted-foreground/80 font-medium text-[11px]">Direct Print</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 ml-auto">
          <button
            onClick={() => handleDirectPrintKOT(order)}
            disabled={printingOrderId === order.id}
            className="px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 hover:bg-amber-100 font-semibold text-xs flex items-center gap-1 transition-colors disabled:opacity-50 active:scale-95 cursor-pointer shadow-2xs"
            title="Direct Print 1 copy of Kitchen Ticket (KOT)"
          >
            <Printer className={`w-3.5 h-3.5 ${printingOrderId === order.id && printingAction === 'kot' ? 'animate-spin' : ''}`} />
            <span>KOT</span>
          </button>
          <button
            onClick={() => handleDirectPrintBill(order)}
            disabled={printingOrderId === order.id}
            className="px-2.5 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200 hover:bg-blue-100 font-semibold text-xs flex items-center gap-1 transition-colors disabled:opacity-50 active:scale-95 cursor-pointer shadow-2xs"
            title="Direct Print 1 copy of Customer Bill"
          >
            <Receipt className={`w-3.5 h-3.5 ${printingOrderId === order.id && printingAction === 'bill' ? 'animate-spin' : ''}`} />
            <span>Bill</span>
          </button>
          <button
            onClick={() => handleDirectPrintBoth(order)}
            disabled={printingOrderId === order.id}
            className="px-2.5 py-1.5 rounded-lg border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/30 text-purple-800 dark:text-purple-200 hover:bg-purple-100 font-semibold text-xs flex items-center gap-1 transition-colors disabled:opacity-50 active:scale-95 cursor-pointer shadow-2xs"
            title="Direct Print Both KOT & Bill (1 copy each)"
          >
            <Zap className={`w-3.5 h-3.5 ${printingOrderId === order.id && printingAction === 'both' ? 'animate-spin' : ''}`} />
            <span>Both</span>
          </button>
        </div>
      </div>

      {/* Status Controls */}
      {(order.status === 'New' || order.status === 'Preparing') && (
        <div className="flex gap-2 px-4 pb-4 pt-2">
          {order.status === 'New' && (
            <button
              onClick={() => handleUpdateStatus(order.id, 'Preparing')}
              className="flex-1 bg-amber-500 hover:bg-amber-600 text-white font-bold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 active:scale-95 transition-all shadow-sm cursor-pointer"
            >
              <ChefHat className="w-4 h-4" /> Start Preparing
            </button>
          )}
          {order.status === 'Preparing' && (
            <button
              onClick={() => handleUpdateStatus(order.id, 'Completed')}
              className="flex-1 bg-green-500 hover:bg-green-600 text-white font-bold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 active:scale-95 transition-all shadow-sm cursor-pointer"
            >
              <CheckCircle className="w-4 h-4" /> Mark Completed
            </button>
          )}
          <button
            onClick={() => {
              if (confirm('Cancel this order?')) handleUpdateStatus(order.id, 'Cancelled');
            }}
            className="w-10 h-10 flex items-center justify-center border border-red-200 text-red-500 rounded-xl hover:bg-red-50 active:scale-95 transition-all shrink-0 cursor-pointer"
            title="Cancel Order"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Live Orders & Kitchen</h1>
          <p className="text-muted-foreground mt-1 text-sm">Direct thermal printing and real-time kitchen queue</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Quick Auto-Print Toggle for KOT */}
          <button
            onClick={handleToggleAutoPrint}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-all shadow-xs cursor-pointer ${
              autoPrintEnabled
                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                : 'border-border bg-card text-muted-foreground hover:bg-muted'
            }`}
            title="Toggle automatic printing of 1 KOT copy when new orders arrive"
          >
            <span className={`w-2 h-2 rounded-full ${autoPrintEnabled ? 'bg-emerald-500 animate-pulse' : 'bg-muted-foreground/40'}`} />
            <span>Auto KOT: {autoPrintEnabled ? 'ON' : 'OFF'}</span>
          </button>

          <button
            onClick={() => setIsZModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/40 bg-emerald-50/40 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/50 text-xs font-semibold transition-all shadow-xs cursor-pointer"
            title="View, Print & Download 7-Day Z-Reports / Reset Shift"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Z-Reports (7 Days)</span>
          </button>

          <button
            onClick={handleTestPrint}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-card text-foreground hover:bg-muted text-xs font-semibold transition-all shadow-xs cursor-pointer"
            title="Direct Print Test Receipt"
          >
            <Printer className="w-4 h-4 text-blue-600" />
            <span className="hidden sm:inline">Test Print</span>
          </button>

          <Link
            href="/admin/settings"
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-card text-foreground hover:bg-muted text-xs font-semibold transition-all shadow-xs cursor-pointer"
            title="Hardware & Printer Settings"
          >
            <Sliders className="w-4 h-4 text-blue-600" />
            <span className="hidden sm:inline">Printer Settings</span>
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
            onClick={() => (soundEnabled ? setSoundEnabled(false) : enableSound())}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl border transition-all shadow-sm text-sm font-medium cursor-pointer ${
              soundEnabled
                ? 'border-green-200 bg-green-50 text-green-700 hover:bg-green-100'
                : 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 animate-pulse'
            }`}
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

      {/* Stats Bar */}
      <div className="grid grid-cols-3 gap-4">
        <div className="bg-blue-50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/30 rounded-2xl px-5 py-4 flex items-center gap-4">
          <div className="bg-blue-500 text-white w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" />
          </div>
          <div>
            <p className="text-2xl font-bold text-blue-700 dark:text-blue-400">{newOrders.length}</p>
            <p className="text-xs font-semibold text-blue-600/70 dark:text-blue-400/70">New Orders</p>
          </div>
        </div>
        <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/30 rounded-2xl px-5 py-4 flex items-center gap-4">
          <div className="bg-amber-500 text-white w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
            <ChefHat className="w-5 h-5" />
          </div>
          <div>
            <p className="text-2xl font-bold text-amber-700 dark:text-amber-400">{preparingOrders.length}</p>
            <p className="text-xs font-semibold text-amber-600/70 dark:text-amber-400/70">In Kitchen</p>
          </div>
        </div>
        <div className="bg-green-50 dark:bg-green-950/20 border border-green-100 dark:border-green-900/30 rounded-2xl px-5 py-4 flex items-center gap-4">
          <div className="bg-green-500 text-white w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
            <CheckCircle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-2xl font-bold text-green-700 dark:text-green-400">{completedOrders.length}</p>
            <p className="text-xs font-semibold text-green-600/70 dark:text-green-400/70">Done Today</p>
          </div>
        </div>
      </div>

      {/* Kanban Board */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* New */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-bold text-base flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-500 animate-pulse"></span> New Orders
            </h2>
            <span className="bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 font-bold px-2.5 py-0.5 rounded-full text-xs">
              {newOrders.length}
            </span>
          </div>
          {newOrders.length === 0 ? (
            <div className="border-2 border-dashed border-border rounded-2xl py-12 flex flex-col items-center justify-center text-muted-foreground gap-2">
              <Bell className="w-6 h-6 opacity-30" />
              <p className="text-sm">No new orders</p>
            </div>
          ) : (
            newOrders.map(renderOrderCard)
          )}
        </div>

        {/* Preparing */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-bold text-base flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span> In Kitchen
            </h2>
            <span className="bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 font-bold px-2.5 py-0.5 rounded-full text-xs">
              {preparingOrders.length}
            </span>
          </div>
          {preparingOrders.length === 0 ? (
            <div className="border-2 border-dashed border-border rounded-2xl py-12 flex flex-col items-center justify-center text-muted-foreground gap-2">
              <ChefHat className="w-6 h-6 opacity-30" />
              <p className="text-sm">Nothing being prepared</p>
            </div>
          ) : (
            preparingOrders.map(renderOrderCard)
          )}
        </div>

        {/* Completed */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-bold text-base flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-green-500"></span> Completed
            </h2>
            <span className="bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 font-bold px-2.5 py-0.5 rounded-full text-xs">
              {completedOrders.length}
            </span>
          </div>
          {completedOrders.length === 0 ? (
            <div className="border-2 border-dashed border-border rounded-2xl py-12 flex flex-col items-center justify-center text-muted-foreground gap-2">
              <CheckCircle className="w-6 h-6 opacity-30" />
              <p className="text-sm">No completed orders yet</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3 opacity-80 hover:opacity-100 transition-opacity">
              {completedOrders.map(renderOrderCard)}
            </div>
          )}
        </div>
      </div>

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

      {/* 7-Day Historical Z-Report & 2:00 AM Shift Roll Modal */}
      <ZReportModal
        isOpen={isZModalOpen}
        onClose={() => setIsZModalOpen(false)}
        restaurantName={restaurantDetails.name}
        onShiftReset={async () => {
          const fresh = await getOrders();
          setOrders(fresh);
        }}
        onToast={addToast}
      />
    </div>
  );
}
