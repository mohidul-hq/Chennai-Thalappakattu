'use client';

import { useState, useEffect, useRef } from 'react';
import {
  getLatestOrderTimestamp,
  updateOrderStatus,
  getOrders,
  getSettings,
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
} from 'lucide-react';
import PrintPreviewModal from '@/components/pos/PrintPreviewModal';
import { PrinterService } from '@/lib/printer/PrinterService';
import { getStoredPrinterConfig } from '@/lib/printer/printerStorage';

function timeAgo(isoString: string) {
  if (!isoString) return '';
  const diff = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  return `${Math.floor(diff / 3600)}h ago`;
}

export default function OrdersClient({ initialOrders }: { initialOrders: any[] }) {
  const [orders, setOrders] = useState<any[]>(initialOrders);
  const [lastTimestamp, setLastTimestamp] = useState('0');
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [tick, setTick] = useState(0);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Thermal Printer state
  const [restaurantDetails, setRestaurantDetails] = useState({
    name: 'SHIFA HOTEL',
    address: '',
    phone: '',
    gstin: '',
    fssai: '',
  });
  const [selectedOrderForPrint, setSelectedOrderForPrint] = useState<any | null>(null);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printModalTab, setPrintModalTab] = useState<'bill' | 'kot'>('bill');
  const [isPrintingZReport, setIsPrintingZReport] = useState(false);

  useEffect(() => {
    getSettings().then(s => {
      if (s) {
        setRestaurantDetails({
          name: s.restaurantName || 'SHIFA HOTEL',
          address: s.address || '',
          phone: s.phone || '',
          gstin: s.gstin || '',
          fssai: s.fssai || '',
        });
      }
    });
  }, []);

  useEffect(() => {
    const t = setInterval(() => setTick(n => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

  const initAudio = () => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
  };

  const playSound = () => {
    if (soundEnabled && audioCtxRef.current) {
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

  useEffect(() => {
    const fetchLatest = async () => {
      try {
        const currentTimestamp = await getLatestOrderTimestamp();
        if (lastTimestamp !== '0' && currentTimestamp !== lastTimestamp) {
          playSound();
          const freshOrders = await getOrders();
          setOrders(freshOrders);

          // Auto-print KOT if configured
          const config = getStoredPrinterConfig();
          if (config.autoPrintKot && freshOrders.length > 0) {
            const newest = freshOrders[0];
            if (newest && newest.status === 'New') {
              PrinterService.printKOT({
                id: 'KOT-' + Date.now(),
                batchNumber: 1,
                timestamp: newest.createdAt || Date.now(),
                orderId: newest.id,
                tableNumber: newest.tableNumber,
                type: 'NEW',
                items: newest.items || [],
              });
              recordOrderPrint(newest.id, 'kot');
            }
          }
        }
        setLastTimestamp(currentTimestamp);
      } catch (e) {
        console.error('Polling error', e);
      }
    };

    if (lastTimestamp === '0') {
      getLatestOrderTimestamp().then(setLastTimestamp);
    }
    const interval = setInterval(fetchLatest, 5000);
    return () => clearInterval(interval);
  }, [lastTimestamp, soundEnabled]);

  useEffect(() => {
    setOrders(initialOrders);
  }, [initialOrders]);

  const handleUpdateStatus = async (id: string, newStatus: string) => {
    setOrders(prev => prev.map(o => (o.id === id ? { ...o, status: newStatus } : o)));
    await updateOrderStatus(id, newStatus);
  };

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    const freshOrders = await getOrders();
    setOrders(freshOrders);
    setIsRefreshing(false);
  };

  const enableSound = () => {
    initAudio();
    if (audioCtxRef.current?.state === 'suspended') audioCtxRef.current.resume();
    setSoundEnabled(true);
    setTimeout(playSound, 100);
  };

  const handleOpenPrintModal = (order: any, tab: 'bill' | 'kot') => {
    setSelectedOrderForPrint(order);
    setPrintModalTab(tab);
    setPrintModalOpen(true);
  };

  const handlePrintZReport = async () => {
    setIsPrintingZReport(true);
    try {
      const summary = await getDailySalesSummary();
      await PrinterService.printZReport(summary, restaurantDetails.name);
    } catch (e: any) {
      alert('Failed to print Daily Z-Report: ' + e.message);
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
        {order.items.map((item: any, idx: number) => (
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

      {/* Thermal Print Toolbar */}
      <div className="px-4 py-2 border-t border-border/60 bg-muted/20 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
          {order.printCount ? (
            <span className="bg-green-100 dark:bg-green-950/50 text-green-700 dark:text-green-300 font-medium px-2 py-0.5 rounded-md">
              Bill Printed x{order.printCount}
            </span>
          ) : (
            <span className="text-muted-foreground/80">Thermal Ready</span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => handleOpenPrintModal(order, 'kot')}
            className="px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 hover:bg-amber-100 font-semibold text-xs flex items-center gap-1 transition-colors"
            title="Print Kitchen Ticket (KOT)"
          >
            <Printer className="w-3.5 h-3.5" /> KOT
          </button>
          <button
            onClick={() => handleOpenPrintModal(order, 'bill')}
            className="px-2.5 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200 hover:bg-blue-100 font-semibold text-xs flex items-center gap-1 transition-colors"
            title="Print Customer Bill"
          >
            <Receipt className="w-3.5 h-3.5" /> Bill
          </button>
        </div>
      </div>

      {/* Status Controls */}
      {(order.status === 'New' || order.status === 'Preparing') && (
        <div className="flex gap-2 px-4 pb-4 pt-2">
          {order.status === 'New' && (
            <button
              onClick={() => handleUpdateStatus(order.id, 'Preparing')}
              className="flex-1 bg-amber-500 hover:bg-amber-600 text-white font-bold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 active:scale-95 transition-all shadow-sm"
            >
              <ChefHat className="w-4 h-4" /> Start Preparing
            </button>
          )}
          {order.status === 'Preparing' && (
            <button
              onClick={() => handleUpdateStatus(order.id, 'Completed')}
              className="flex-1 bg-green-500 hover:bg-green-600 text-white font-bold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 active:scale-95 transition-all shadow-sm"
            >
              <CheckCircle className="w-4 h-4" /> Mark Completed
            </button>
          )}
          <button
            onClick={() => {
              if (confirm('Cancel this order?')) handleUpdateStatus(order.id, 'Cancelled');
            }}
            className="w-10 h-10 flex items-center justify-center border border-red-200 text-red-500 rounded-xl hover:bg-red-50 active:scale-95 transition-all shrink-0"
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
          <h1 className="text-3xl font-bold tracking-tight">Live Orders & POS</h1>
          <p className="text-muted-foreground mt-1 text-sm">Real-time kitchen management and thermal printing console</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handlePrintZReport}
            disabled={isPrintingZReport}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-card text-foreground hover:bg-muted text-xs font-semibold transition-all shadow-xs"
            title="Print Today's End of Day Z-Report"
          >
            <FileSpreadsheet className={`w-4 h-4 text-emerald-600 ${isPrintingZReport ? 'animate-spin' : ''}`} />
            <span>Z-Report</span>
          </button>

          <button
            onClick={() => {
              setSelectedOrderForPrint(orders[0] || null);
              setPrintModalTab('bill');
              setPrintModalOpen(true);
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-card text-foreground hover:bg-muted text-xs font-semibold transition-all shadow-xs"
            title="Thermal Printer Settings"
          >
            <Sliders className="w-4 h-4 text-blue-600" />
            <span className="hidden sm:inline">Printer Config</span>
          </button>

          <button
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            className="flex items-center gap-2 px-3 py-2 rounded-xl border border-border bg-card text-muted-foreground hover:bg-muted text-sm transition-all"
            title="Refresh Orders"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={() => (soundEnabled ? setSoundEnabled(false) : enableSound())}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl border transition-all shadow-sm text-sm font-medium ${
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
            <p className="text-xs font-semibold text-blue-600/70 dark:text-blue-400/70">New</p>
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

      {/* Print Preview & Settings Modal */}
      {printModalOpen && (
        <PrintPreviewModal
          isOpen={printModalOpen}
          onClose={() => setPrintModalOpen(false)}
          order={selectedOrderForPrint}
          defaultTab={printModalTab}
          restaurantDetails={restaurantDetails}
          onPrintSuccess={async () => {
            if (selectedOrderForPrint) {
              await recordOrderPrint(selectedOrderForPrint.id, printModalTab);
              // Refresh orders in background
              const fresh = await getOrders();
              setOrders(fresh);
            }
          }}
        />
      )}
    </div>
  );
}
