'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  ChefHat,
  Clock,
  CheckCircle2,
  Bell,
  Utensils,
  Phone,
  ArrowLeft,
  X,
  Share2,
  RefreshCw,
  AlertCircle,
  Receipt,
  Plus,
  Volume2,
  VolumeX,
  Copy,
  ShoppingBag,
  Check,
  UserCheck,
  Gift,
} from 'lucide-react';
import { RESTAURANT_LOGO_BASE64, RESTAURANT_LOGO_URL } from '@/lib/restaurantLogo';
import { useWaiterCall } from '@/lib/waiterCall/useWaiterCall';

export interface OrderStatusData {
  id: string;
  tableNumber: string;
  tokenNumber?: string;
  orderType?: string;
  customerName?: string;
  packingCharge?: number;
  status: 'New' | 'Preparing' | 'Completed' | 'Cancelled' | string;
  invoiceNo?: string;
  createdAt: number | string;
  items: Array<{
    id?: number | string;
    name: string;
    price: number;
    quantity: number;
    dietary?: string;
    batchNumber?: number;
    isVoided?: boolean;
    isAddon?: boolean;
    isPromoFree?: boolean;
  }>;
  totalAmount: number;
  isSettled?: boolean;
  kotPrintCount?: number;
  printCount?: number;
}

interface OrderStatusTrackerProps {
  orderId: string;
  trackingToken?: string;
  initialOrder?: OrderStatusData | null;
  onClose?: () => void;
  onClearOrder?: () => void;
  onTrackAnother?: () => void;
  restaurantName?: string;
  restaurantPhone?: string;
  isModal?: boolean;
  onOrderMore?: () => void;
  onStatusUpdate?: (order: OrderStatusData) => void;
}

export default function OrderStatusTracker({
  orderId,
  trackingToken,
  initialOrder,
  onClose,
  onClearOrder,
  onTrackAnother,
  restaurantName = 'Chennai Thalappakattu',
  restaurantPhone = '+91 9531976493',
  isModal = false,
  onOrderMore,
  onStatusUpdate,
}: OrderStatusTrackerProps) {
  const [order, setOrder] = useState<OrderStatusData | null>(initialOrder || null);
  const [isLoading, setIsLoading] = useState(!initialOrder);
  const [error, setError] = useState<string>('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [showItemDetails, setShowItemDetails] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [currentTime, setCurrentTime] = useState<number>(Date.now());

  const isTakeawayOrd = String(order?.orderType || '').toLowerCase() === 'takeaway'
    || String(order?.tableNumber || '').toLowerCase().includes('takeaway');
  const isOrderTerminal = ['cancelled', 'canceled', 'completed'].includes(String(order?.status || '').toLowerCase()) || Boolean(order?.isSettled);
  const canCallWaiter = Boolean(order && !isTakeawayOrd && !isOrderTerminal && order.tableNumber && trackingToken);

  const {
    callWaiter,
    cooldownSeconds,
    deliveryState,
    errorMsg: waiterErrorMsg,
    isLocked: isWaiterLocked,
  } = useWaiterCall({
    orderId: order?.id || orderId,
    trackingToken,
    tableNumber: order?.tableNumber,
    subTable: order?.customerName && /^TT\d+$/i.test(order.customerName) ? order.customerName : undefined,
    isEligible: canCallWaiter,
  });

  const lastStatusRef = useRef<string>(initialOrder?.status || '');
  const orderRef = useRef<OrderStatusData | null>(initialOrder || null);
  const isFetchingRef = useRef(false);

  useEffect(() => {
    orderRef.current = order;
  }, [order]);

  // Sync when initialOrder prop updates from parent
  useEffect(() => {
    if (initialOrder) {
      setOrder(initialOrder);
      orderRef.current = initialOrder;
      lastStatusRef.current = initialOrder.status || '';
    }
  }, [initialOrder]);

  // Update live clock every 10 seconds for clean elapsed time
  useEffect(() => {
    const clockTimer = setInterval(() => setCurrentTime(Date.now()), 10000);
    return () => clearInterval(clockTimer);
  }, []);

  // Soft sound feedback on status advance
  const playStatusChime = () => {
    if (!soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
      osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.25); // G5
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.4);
    } catch {
      // Audio autoplay policy fallback
    }
  };

  // Fetch / Poll order status
  const fetchOrder = async (isManual = false) => {
    if (!orderId || isFetchingRef.current) return;
    isFetchingRef.current = true;
    if (isManual) setIsRefreshing(true);

    try {
      const tokenQuery = trackingToken ? `&token=${encodeURIComponent(trackingToken)}` : '';
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}?t=${Date.now()}${tokenQuery}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        if (!orderRef.current) {
          throw new Error('Order not found. Please check your Order ID.');
        }
        return;
      }
      const data = await res.json();
      if (data.success && data.order) {
        const newOrder = data.order as OrderStatusData;
        const prevStatus = (lastStatusRef.current || '').toLowerCase().trim();
        const nextStatus = (newOrder.status || '').toLowerCase().trim();

        if (prevStatus && prevStatus !== nextStatus) {
          playStatusChime();
          if (typeof navigator !== 'undefined' && navigator.vibrate) {
            navigator.vibrate([80, 40, 80]);
          }
        }

        lastStatusRef.current = newOrder.status;
        orderRef.current = newOrder;
        setOrder(newOrder);
        onStatusUpdate?.(newOrder);
        setError('');
      } else if (!orderRef.current) {
        setError(data.error || 'Order not found');
      }
    } catch (err: any) {
      if (!orderRef.current) {
        setError(err.message || 'Error updating order status');
      }
    } finally {
      isFetchingRef.current = false;
      setIsLoading(false);
      if (isManual) setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchOrder();
    // Poll every 2.5 seconds while tab is active and order is active (New or Preparing)
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const cur = orderRef.current;
      const st = (cur?.status || '').toLowerCase().trim();
      // Keep polling until completed or cancelled
      if (!cur || st === 'new' || st === 'preparing' || st === 'cooking' || !st) {
        fetchOrder();
      }
    }, 2500);

    const handleVisibility = () => {
      if (!document.hidden) {
        fetchOrder();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [orderId, trackingToken]);

  // Elapsed time format
  const getElapsedString = () => {
    if (!order?.createdAt) return 'Just now';
    const created = new Date(order.createdAt).getTime();
    const diff = Math.max(0, Math.floor((currentTime - created) / 1000));
    if (diff < 60) return `${diff}s ago`;
    const mins = Math.floor(diff / 60);
    return `${mins} min${mins !== 1 ? 's' : ''} ago`;
  };

  // Order placed time format (e.g. 1:45 PM)
  const getPlacedTimeFormatted = () => {
    if (!order?.createdAt) return '';
    try {
      return new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  const rawStatus = (order?.status || 'New').trim();
  const normalizedStatus = rawStatus.toLowerCase();

  // Robust progression index:
  // 0 = Placed/New
  // 1 = Preparing/Cooking
  // 2 = Completed/Served
  // -1 = Cancelled
  let currentStageIndex = 0;
  if (normalizedStatus === 'preparing' || normalizedStatus === 'cooking') {
    currentStageIndex = 1;
  } else if (normalizedStatus === 'completed' || normalizedStatus === 'ready' || normalizedStatus === 'served') {
    currentStageIndex = 2;
  } else if (normalizedStatus === 'cancelled' || normalizedStatus === 'canceled') {
    currentStageIndex = -1;
  }

  const isTakeaway = Boolean(
    order?.orderType === 'Takeaway' ||
    (order?.tableNumber && order.tableNumber.toLowerCase().includes('takeaway')) ||
    order?.tokenNumber
  );

  const tableLabel = isTakeaway
    ? (order?.tokenNumber ? `Takeaway ${order.tokenNumber}` : 'Takeaway')
    : (order?.tableNumber
        ? (!isNaN(Number(order.tableNumber.trim())) ? `Table ${order.tableNumber}` : order.tableNumber)
        : 'Your Order');

  const handleShare = () => {
    const shareUrl = typeof window !== 'undefined'
      ? `${window.location.origin}/order-status?id=${encodeURIComponent(orderId)}`
      : '';
    if (navigator.share) {
      navigator.share({
        title: `${restaurantName} - Order #${orderId}`,
        text: `Live tracking for ${tableLabel} at ${restaurantName}`,
        url: shareUrl,
      }).catch(() => { });
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(shareUrl).then(() => {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
      });
    }
  };

  const handleCopyOrderId = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(orderId).then(() => {
        setCopiedId(true);
        setTimeout(() => setCopiedId(false), 2000);
      });
    }
  };

  const totalItemCount = (order?.items || [])
    .filter(item => !item.isVoided)
    .reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);

  return (
    <div className={`w-full max-w-[420px] mx-auto bg-background text-foreground flex flex-col font-sans ${isModal ? 'h-full max-h-[92vh] rounded-[28px] overflow-hidden shadow-2xl border border-border/80' : 'min-h-screen'}`}>

      {/* Sleek App Header */}
      <header className="px-4 py-3.5 border-b border-border/60 bg-card/90 backdrop-blur-md sticky top-0 z-20 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          {onClose ? (
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-muted/80 hover:bg-muted flex items-center justify-center text-foreground transition-all active:scale-95 shrink-0 cursor-pointer"
              aria-label="Back to menu"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          ) : (
            <Link
              href="/menu"
              className="w-8 h-8 rounded-full bg-muted/80 hover:bg-muted flex items-center justify-center text-foreground transition-all active:scale-95 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
          )}

          <div className="w-9 h-9 rounded-xl overflow-hidden border border-border/80 shadow-2xs bg-white dark:bg-[#18181b] shrink-0 flex items-center justify-center p-0.5">
            <img
              src={RESTAURANT_LOGO_BASE64 || RESTAURANT_LOGO_URL}
              alt="Logo"
              className="w-full h-full object-contain rounded-lg"
            />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-sm text-foreground truncate tracking-tight">
                {tableLabel}
              </span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] font-mono">
              <span className="text-muted-foreground truncate" title={`Order ID: ${orderId}`}>
                ORD: {orderId.length > 18 ? orderId.slice(0, 16) + '…' : orderId}
              </span>
            </div>
          </div>
        </div>

        {/* Header Action Tools */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="w-8 h-8 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer"
            title={soundEnabled ? 'Chime sound is ON' : 'Chime sound is MUTED'}
            aria-label="Toggle chime sound"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-primary" /> : <VolumeX className="w-4 h-4 opacity-50" />}
          </button>

          <button
            onClick={() => fetchOrder(true)}
            disabled={isRefreshing}
            className="w-8 h-8 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer"
            title="Refresh status"
            aria-label="Refresh status"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-primary' : ''}`} />
          </button>

          <button
            onClick={handleShare}
            className="w-8 h-8 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer"
            title="Share tracking link"
            aria-label="Share tracking link"
          >
            {copiedLink ? <Check className="w-4 h-4 text-emerald-500" /> : <Share2 className="w-3.5 h-3.5" />}
          </button>

          {isModal && onClose && (
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer ml-1"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Main Content Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">

        {/* Loading Initial State */}
        {isLoading && (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-center">
            <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
            <p className="text-xs font-medium text-muted-foreground">Checking kitchen line...</p>
          </div>
        )}

        {/* Error State */}
        {!isLoading && error && (
          <div className="p-4 rounded-2xl bg-destructive/10 border border-destructive/20 text-destructive flex items-start gap-3 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-bold">{error}</p>
              <p className="opacity-90 mt-0.5">Please check with restaurant staff or refresh.</p>
              <button
                onClick={() => fetchOrder(true)}
                className="mt-2.5 px-3 py-1 bg-destructive text-destructive-foreground rounded-lg font-bold text-[11px] cursor-pointer"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {!isLoading && order && (
          <>
            {/* 1. HERO KITCHEN STATUS CARD */}
            {currentStageIndex === -1 ? (
              <div className="p-5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-center flex flex-col items-center gap-2.5">
                <div className="w-11 h-11 rounded-full bg-rose-500/15 text-rose-500 flex items-center justify-center font-bold">
                  <X className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-foreground">Order Cancelled</h2>
                  <p className="text-xs text-muted-foreground mt-0.5 max-w-[280px]">
                    {(order as any).cancelReason
                      ? (order as any).cancelReason
                      : 'This order was cancelled by staff. Please speak with your server if you have any questions.'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-border/80 bg-card p-4.5 shadow-xs relative overflow-hidden">
                {/* Dynamic accent line based on currentStageIndex */}
                <div className={`absolute top-0 left-0 right-0 h-1 transition-colors duration-300 ${currentStageIndex === 1
                  ? 'bg-amber-500'
                  : currentStageIndex === 2
                    ? 'bg-emerald-500'
                    : 'bg-primary'
                  }`} />

                <div className="flex items-start justify-between gap-3 pt-1">
                  <div>
                    <span className="text-[10px] font-bold tracking-wider uppercase text-muted-foreground">
                      Kitchen Status
                    </span>
                    <h2 className="text-lg font-extrabold text-foreground tracking-tight mt-0.5">
                      {currentStageIndex === 0 && 'Order Received'}
                      {currentStageIndex === 1 && 'Cooking in Kitchen'}
                      {currentStageIndex === 2 && (tableLabel === 'Takeaway' ? 'Ready for Pickup' : 'Served at Your Table')}
                    </h2>
                    <p className="text-xs text-muted-foreground mt-1 leading-normal">
                      {currentStageIndex === 0 && `Order sent to kitchen line for ${tableLabel}.`}
                      {currentStageIndex === 1 && 'Your dishes are currently being prepared fresh.'}
                      {currentStageIndex === 2 && (tableLabel === 'Takeaway' ? 'Your takeaway meal is packed and ready for pickup at the counter.' : 'All ordered items have been served. Enjoy your meal!')}
                    </p>
                  </div>

                  {/* Status Visual Chip */}
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border transition-all duration-300 ${currentStageIndex === 1
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400'
                    : currentStageIndex === 2
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                      : 'bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400'
                    }`}>
                    {currentStageIndex === 1 && <ChefHat className="w-6 h-6 animate-pulse" />}
                    {currentStageIndex === 2 && <CheckCircle2 className="w-6 h-6" />}
                    {currentStageIndex === 0 && <Clock className="w-6 h-6" />}
                  </div>
                </div>

                {/* Takeaway Pickup Token Card */}
                {isTakeaway && order.tokenNumber && currentStageIndex !== -1 && (
                  <div className="mt-3.5 p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-amber-500/10 border border-amber-500/30 flex items-center justify-between shadow-2xs">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center font-black shrink-0">
                        <ShoppingBag className="w-4.5 h-4.5" />
                      </div>
                      <div>
                        <p className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">Takeaway Pickup Token</p>
                        <p className="text-xl font-black font-mono text-foreground tracking-tight">{order.tokenNumber}</p>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 bg-amber-500/20 border border-amber-500/30 px-2.5 py-1 rounded-full shrink-0">
                      Show at Counter
                    </span>
                  </div>
                )}

                {/* Status Metadata Bar */}
                <div className="mt-4 pt-3 border-t border-border/60 flex items-center justify-between text-[11px] text-muted-foreground font-medium">
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-primary" />
                    <span>Ordered: <strong>{getElapsedString()}</strong></span>
                    {getPlacedTimeFormatted() && (
                      <span className="opacity-70">({getPlacedTimeFormatted()})</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 font-semibold text-foreground">
                    <Utensils className="w-3 h-3 text-muted-foreground" />
                    <span>{totalItemCount} {totalItemCount === 1 ? 'item' : 'items'}</span>
                  </div>
                </div>
              </div>
            )}

            {/* 2. REFINED 3-STEP HORIZONTAL PROGRESS BAR */}
            {currentStageIndex !== -1 && (
              <div className="rounded-2xl border border-border/80 bg-card p-4 space-y-3.5 shadow-xs">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-foreground">Preparation Progress</span>
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    {currentStageIndex === 0 && 'Step 1 of 3: Received'}
                    {currentStageIndex === 1 && 'Step 2 of 3: Cooking Now'}
                    {currentStageIndex === 2 && 'Step 3 of 3: Complete'}
                  </span>
                </div>

                {/* Progress Visual Track */}
                <div className="grid grid-cols-3 gap-2">
                  {/* Step 1: Received */}
                  <div className="space-y-1.5">
                    <div className="h-1.5 rounded-full bg-primary" />
                    <div className="flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                      <span className="text-[11px] font-bold text-foreground truncate">Received</span>
                    </div>
                  </div>

                  {/* Step 2: Preparing */}
                  <div className="space-y-1.5">
                    <div className={`h-1.5 rounded-full transition-all duration-300 ${currentStageIndex >= 1
                      ? 'bg-amber-500'
                      : 'bg-muted'
                      }`} />
                    <div className="flex items-center gap-1">
                      <span className={`w-1.5 h-1.5 rounded-full transition-colors ${currentStageIndex >= 1 ? 'bg-amber-500 animate-pulse' : 'bg-muted-foreground/40'
                        }`} />
                      <span className={`text-[11px] font-bold truncate transition-colors ${currentStageIndex >= 1 ? 'text-foreground font-extrabold' : 'text-muted-foreground'
                        }`}>
                        Cooking
                      </span>
                    </div>
                  </div>

                  {/* Step 3: Served */}
                  <div className="space-y-1.5">
                    <div className={`h-1.5 rounded-full transition-all duration-300 ${currentStageIndex >= 2
                      ? 'bg-emerald-500'
                      : 'bg-muted'
                      }`} />
                    <div className="flex items-center gap-1">
                      <span className={`w-1.5 h-1.5 rounded-full transition-colors ${currentStageIndex >= 2 ? 'bg-emerald-500' : 'bg-muted-foreground/40'
                        }`} />
                      <span className={`text-[11px] font-bold truncate transition-colors ${currentStageIndex >= 2 ? 'text-foreground font-extrabold' : 'text-muted-foreground'
                        }`}>
                        Served
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 3. AUTHENTIC KITCHEN LOG / TIMELINE */}
            {currentStageIndex !== -1 && (
              <div className="rounded-2xl border border-border/70 bg-card/60 p-3.5 space-y-2.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground block">
                  Kitchen Log
                </span>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      <span className="font-medium text-foreground">Order received by system</span>
                    </div>
                    <span className="text-[11px] font-mono">{getPlacedTimeFormatted() || '0m ago'}</span>
                  </div>

                  <div className="flex items-center justify-between text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <span className={`w-1.5 h-1.5 rounded-full transition-colors ${currentStageIndex >= 1 ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`} />
                      <span className={`font-medium ${currentStageIndex >= 1 ? 'text-foreground font-semibold' : 'text-muted-foreground'}`}>
                        Kitchen ticket confirmed
                      </span>
                    </div>
                    <span className="text-[11px] font-mono">
                      {currentStageIndex >= 1 ? '✓ Active' : 'Queued'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <span className={`w-1.5 h-1.5 rounded-full transition-colors ${currentStageIndex >= 2 ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`} />
                      <span className={`font-medium ${currentStageIndex >= 2 ? 'text-foreground font-semibold' : 'text-muted-foreground'}`}>
                        Delivered to {tableLabel}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono">
                      {currentStageIndex >= 2 ? '✓ Served' : 'Pending'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* 4. ORDER SUMMARY RECEIPT CARD */}
            <div className="rounded-2xl border border-border/80 bg-card overflow-hidden shadow-xs">
              <button
                type="button"
                onClick={() => setShowItemDetails(!showItemDetails)}
                className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-muted/30 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-primary" />
                  <span className="text-xs font-bold text-foreground">
                    Order Details ({totalItemCount} {totalItemCount === 1 ? 'item' : 'items'})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold text-foreground">₹{order.totalAmount}</span>
                  <span className="text-[11px] font-semibold text-primary">
                    {showItemDetails ? 'Hide' : 'View'}
                  </span>
                </div>
              </button>

              {showItemDetails && (() => {
                const activeItems = (order.items || []).filter(item => !item.isVoided);
                const consolidatedMap = new Map<string, { id?: any; name: string; quantity: number; price: number }>();
                for (const item of activeItems) {
                  const key = `${item.id !== undefined ? item.id : ''}_${(item.name || '').toLowerCase().trim()}_${item.price}`;
                  const existing = consolidatedMap.get(key);
                  if (existing) {
                    existing.quantity += (Number(item.quantity) || 1);
                  } else {
                    consolidatedMap.set(key, {
                      id: item.id,
                      name: item.name,
                      quantity: Number(item.quantity) || 1,
                      price: Number(item.price) || 0,
                    });
                  }
                }
                const displayItems = Array.from(consolidatedMap.values());

                return (
                  <div className="px-4 pb-4 pt-1 border-t border-border/60 space-y-2">
                    <div className="divide-y divide-border/40">
                      {displayItems.map((item, idx) => (
                        <div key={idx} className="py-2 flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2 min-w-0 pr-2">
                            <span className="font-bold text-[11px] px-1.5 py-0.5 bg-muted rounded text-foreground min-w-[22px] text-center shrink-0">
                              {item.quantity}×
                            </span>
                            <span className="font-semibold text-foreground truncate">
                              {item.name}
                            </span>
                          </div>
                          <span className="font-bold text-foreground shrink-0">
                            ₹{item.price * item.quantity}
                          </span>
                        </div>
                      ))}
                    </div>

                    {(isTakeaway || Boolean(order.packingCharge && order.packingCharge > 0)) && (
                      <div className="pt-2 border-t border-border/40 flex items-center justify-between text-xs text-muted-foreground">
                        <span>Takeaway Packing {order.packingCharge && order.packingCharge > 0 ? '(5%)' : '(Orders ≤ ₹500)'}</span>
                        <span className={`font-mono font-bold ${order.packingCharge && order.packingCharge > 0 ? 'text-foreground' : 'text-emerald-600 dark:text-emerald-400'}`}>
                          {order.packingCharge && order.packingCharge > 0 ? `+₹${Number(order.packingCharge).toFixed(2)}` : '₹0.00 (Free)'}
                        </span>
                      </div>
                    )}

                    <div className="pt-2.5 border-t border-border/60 flex items-center justify-between text-xs">
                      <span className="font-bold text-foreground">Total Bill</span>
                      <span className="text-sm font-extrabold text-primary">₹{order.totalAmount}</span>
                    </div>

                    {/* 5% GST Disclaimer in very small size text */}
                    <p className="text-[10px] text-muted-foreground/80 pt-1 text-right font-medium">
                      Prices are inclusive of 5% GST.
                    </p>

                    {/* Order Reference Pill */}
                    <div className="pt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-medium">Order ID: {orderId}</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyOrderId}
                        className="flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                      >
                        {copiedId ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-500" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy ID</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* 5. PRACTICAL DINING ACTIONS */}
            <div className="space-y-2 pt-1">
              {/* Order Action Button */}
              {currentStageIndex === -1 ? (
                <button
                  type="button"
                  onClick={() => {
                    if (onClearOrder) onClearOrder();
                    else if (onOrderMore) onOrderMore();
                    else if (typeof window !== 'undefined') window.location.href = `/menu${order.tableNumber ? `?table=${encodeURIComponent(order.tableNumber)}` : ''}`;
                  }}
                  className="w-full h-12 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm active:scale-98 transition-all cursor-pointer"
                >
                  <Utensils className="w-4 h-4" />
                  <span>Start Fresh Order</span>
                </button>
              ) : onOrderMore ? (
                <button
                  type="button"
                  onClick={onOrderMore}
                  className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold text-xs flex items-center justify-center gap-2 shadow-sm active:scale-98 transition-all cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add More Items / Drinks</span>
                </button>
              ) : (
                <Link
                  href={(() => {
                    if (!order.tableNumber) return '/menu';
                    let qr = '';
                    try {
                      const raw = typeof window !== 'undefined' ? localStorage.getItem('shifa_table_qr_token') : null;
                      if (raw) qr = JSON.parse(raw)?.qr || '';
                    } catch {}
                    return `/menu?table=${encodeURIComponent(order.tableNumber)}${qr ? `&qr=${encodeURIComponent(qr)}` : ''}`;
                  })()}
                  className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold text-xs flex items-center justify-center gap-2 shadow-sm active:scale-98 transition-all"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add More Items / Drinks</span>
                </Link>
              )}

              {/* Utility Row: Claim Rewards & Call Waiter / Restaurant Call */}
              <div className="grid grid-cols-2 gap-2">
                {canCallWaiter ? (
                  <button
                    type="button"
                    onClick={callWaiter}
                    disabled={isWaiterLocked}
                    className="h-10 rounded-xl border border-border bg-card hover:bg-muted/60 disabled:opacity-70 disabled:cursor-not-allowed active:scale-98 flex items-center justify-center gap-1.5 text-xs font-bold text-foreground transition-all cursor-pointer"
                  >
                    <Bell className="w-3.5 h-3.5 text-primary" />
                    <span>
                      {deliveryState === 'sending'
                        ? 'Sending...'
                        : cooldownSeconds > 0
                          ? `Waiter (${cooldownSeconds}s)`
                          : 'Call Waiter'}
                    </span>
                  </button>
                ) : (
                  <Link
                    href="/loyalty"
                    className="h-10 rounded-xl border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 active:scale-98 flex items-center justify-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300 transition-all"
                  >
                    <Gift className="w-3.5 h-3.5" />
                    <span>Claim Rewards</span>
                  </Link>
                )}

                {canCallWaiter ? (
                  <Link
                    href="/loyalty"
                    className="h-10 rounded-xl border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 active:scale-98 flex items-center justify-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300 transition-all"
                  >
                    <Gift className="w-3.5 h-3.5" />
                    <span>Claim Rewards</span>
                  </Link>
                ) : (
                  <a
                    href={`tel:${restaurantPhone.replace(/\s+/g, '')}`}
                    className="h-10 rounded-xl border border-border bg-card hover:bg-muted/60 active:scale-98 flex items-center justify-center gap-1.5 text-xs font-bold text-foreground transition-all cursor-pointer"
                  >
                    <Phone className="w-3.5 h-3.5 text-primary" />
                    <span>Restaurant Call</span>
                  </a>
                )}
              </div>

              {canCallWaiter && deliveryState !== 'idle' && (
                <div
                  className={`px-3 py-2 rounded-xl text-[11px] font-semibold border ${
                    deliveryState === 'delivered'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : deliveryState === 'unavailable' || deliveryState === 'expired' || deliveryState === 'error'
                        ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {deliveryState === 'sending' && 'Sending waiter request...'}
                  {deliveryState === 'pending' && 'Pending POS confirmation...'}
                  {deliveryState === 'delivered' && 'Delivered to POS — waiter notified.'}
                  {deliveryState === 'unavailable' && (waiterErrorMsg || 'POS is offline. Please alert staff directly.')}
                  {deliveryState === 'expired' && 'Request expired — POS did not acknowledge.'}
                  {deliveryState === 'error' && (waiterErrorMsg || 'Could not send waiter request.')}
                </div>
              )}

              {/* Dining Session Navigation */}
              <div className="flex items-center justify-center gap-4 pt-1">
                {onTrackAnother && (
                  <button
                    type="button"
                    onClick={onTrackAnother}
                    className="text-[11px] font-semibold text-primary hover:underline transition-colors cursor-pointer text-center"
                  >
                    Track another order
                  </button>
                )}
                {onClearOrder && (
                  <button
                    type="button"
                    onClick={onClearOrder}
                    className="text-[11px] font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer text-center"
                  >
                    {onTrackAnother ? '• Start new order' : 'Finished dining? Start a new order'}
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Clean Footnote */}
      <footer className="px-4 py-2.5 border-t border-border/60 bg-muted/20 text-center text-[10px] text-muted-foreground">
        <span>{restaurantName} &bull; Live Dining System</span>
      </footer>
    </div>
  );
}
