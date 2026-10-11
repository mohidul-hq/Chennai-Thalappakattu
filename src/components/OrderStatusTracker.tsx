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
  Sparkles,
  ArrowLeft,
  X,
  Share2,
  RefreshCw,
  AlertCircle,
  Flame,
  Coffee,
  HeartHandshake,
  Receipt,
  Plus
} from 'lucide-react';

export interface OrderStatusData {
  id: string;
  tableNumber: string;
  status: 'New' | 'Preparing' | 'Completed' | 'Cancelled' | string;
  createdAt: number | string;
  items: Array<{
    id?: number | string;
    name: string;
    price: number;
    quantity: number;
    dietary?: string;
  }>;
  totalAmount: number;
  kotPrintCount?: number;
  printCount?: number;
}

interface OrderStatusTrackerProps {
  orderId: string;
  trackingToken?: string;
  initialOrder?: OrderStatusData | null;
  onClose?: () => void;
  onClearOrder?: () => void;
  restaurantName?: string;
  restaurantPhone?: string;
  isModal?: boolean;
  onOrderMore?: () => void;
}

export default function OrderStatusTracker({
  orderId,
  trackingToken,
  initialOrder,
  onClose,
  onClearOrder,
  restaurantName = 'SHIFA HOTEL',
  restaurantPhone = '+919933205840',
  isModal = false,
  onOrderMore,
}: OrderStatusTrackerProps) {
  const [order, setOrder] = useState<OrderStatusData | null>(initialOrder || null);
  const [isLoading, setIsLoading] = useState(!initialOrder);
  const [error, setError] = useState<string>('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [tipIndex, setTipIndex] = useState(0);
  const [showItemDetails, setShowItemDetails] = useState(false);
  const lastStatusRef = useRef<string>(initialOrder?.status || '');

  // Comfort tips that cycle every 6 seconds to reassure patrons
  const comfortTips = [
    {
      icon: '🌿',
      title: 'Crafted Fresh with Care',
      text: 'Every order is prepared hot from scratch using authentic spices and fresh ingredients.',
    },
    {
      icon: '⏱️',
      title: 'Standard Prep Time',
      text: 'Dishes typically take 10 to 15 minutes to cook to perfection. Take a breath and unwind!',
    },
    {
      icon: '💧',
      title: 'Need Water or Cutlery?',
      text: 'Our table service staff is nearby. Feel free to wave or tap "Call Staff" below.',
    },
    {
      icon: '👨‍🍳',
      title: 'Direct Kitchen Link',
      text: 'Your order was sent directly to our kitchen line the moment you pressed confirm.',
    },
  ];

  useEffect(() => {
    const timer = setInterval(() => {
      setTipIndex((prev) => (prev + 1) % comfortTips.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [comfortTips.length]);

  const orderRef = useRef<OrderStatusData | null>(initialOrder || null);
  const isFetchingRef = useRef(false);

  useEffect(() => {
    orderRef.current = order;
  }, [order]);

  // Audio chime on status advance
  const playStatusChime = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.3); // A5
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.45);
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
      if (res.status === 403) {
        throw new Error('🔒 Order Access Protected: Only the device that placed this order can view its details.');
      }
      if (!res.ok) {
        throw new Error('Could not retrieve order details');
      }
      const data = await res.json();
      if (data.success && data.order) {
        const newOrder = data.order as OrderStatusData;
        if (lastStatusRef.current && lastStatusRef.current !== newOrder.status) {
          playStatusChime();
          if (typeof navigator !== 'undefined' && navigator.vibrate) {
            navigator.vibrate([100, 50, 100]);
          }
        }
        lastStatusRef.current = newOrder.status;
        orderRef.current = newOrder;
        setOrder(newOrder);
        setError('');
      } else {
        setError(data.error || 'Order not found');
      }
    } catch (err: any) {
      setError(err.message || 'Error updating order status');
    } finally {
      isFetchingRef.current = false;
      setIsLoading(false);
      if (isManual) setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchOrder();
    // Poll every 3.5 seconds while order is active (New or Preparing)
    const interval = setInterval(() => {
      const cur = orderRef.current;
      if (!cur || cur.status === 'New' || cur.status === 'Preparing') {
        fetchOrder();
      }
    }, 3500);

    return () => clearInterval(interval);
  }, [orderId, trackingToken]);

  // Elapsed time calculation
  const getElapsedMinutes = () => {
    if (!order?.createdAt) return 'Just now';
    const diff = Math.max(0, Math.floor((Date.now() - new Date(order.createdAt).getTime()) / 1000));
    if (diff < 60) return `${diff}s ago`;
    const mins = Math.floor(diff / 60);
    return `${mins} min${mins !== 1 ? 's' : ''} ago`;
  };

  const currentStatus = order?.status || 'New';
  const tableLabel = order?.tableNumber
    ? order.tableNumber.toLowerCase().includes('takeaway')
      ? 'Takeaway'
      : `Table ${order.tableNumber}`
    : 'Your Table';

  // Determine stage progression (0: New, 1: Preparing, 2: Completed, -1: Cancelled)
  let currentStageIndex = 0;
  if (currentStatus === 'Preparing') currentStageIndex = 1;
  else if (currentStatus === 'Completed') currentStageIndex = 2;
  else if (currentStatus === 'Cancelled') currentStageIndex = -1;

  const handleShare = () => {
    const shareUrl = typeof window !== 'undefined'
      ? `${window.location.origin}/order-status?id=${orderId}${trackingToken ? `&token=${encodeURIComponent(trackingToken)}` : ''}`
      : '';
    if (navigator.share) {
      navigator.share({
        title: `${restaurantName} - Order #${orderId}`,
        text: `Track our order for ${tableLabel} at ${restaurantName}`,
        url: shareUrl,
      }).catch(() => {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(shareUrl).then(() => {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2500);
      });
    }
  };

  return (
    <div className={`w-full max-w-md mx-auto bg-card text-card-foreground flex flex-col ${isModal ? 'h-full max-h-[92vh] rounded-3xl overflow-hidden shadow-2xl border border-border' : 'min-h-screen'}`}>
      {/* Top Header */}
      <header className="px-5 py-4 border-b border-border/80 bg-background/80 backdrop-blur-md sticky top-0 z-20 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          {onClose ? (
            <button
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-muted/60 hover:bg-muted flex items-center justify-center text-foreground transition-transform active:scale-90"
              aria-label="Back to menu"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          ) : (
            <Link
              href="/menu"
              className="w-9 h-9 rounded-full bg-muted/60 hover:bg-muted flex items-center justify-center text-foreground transition-transform active:scale-90"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
          )}

          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-primary">Live Order Tracker</span>
              <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 animate-pulse">
                Live
              </span>
            </div>
            <h1 className="text-sm font-extrabold tracking-tight text-foreground">
              {tableLabel} &bull; <span className="font-mono text-muted-foreground">#{orderId}</span>
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => fetchOrder(true)}
            disabled={isRefreshing}
            className="w-8 h-8 rounded-full bg-muted/50 hover:bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            title="Refresh order status"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-primary' : ''}`} />
          </button>

          <button
            onClick={handleShare}
            className="w-8 h-8 rounded-full bg-muted/50 hover:bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            title="Share tracking link"
          >
            <Share2 className="w-3.5 h-3.5" />
          </button>

          {isModal && onClose && (
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-muted/50 hover:bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto px-5 py-6 space-y-6">
        {/* Loading State */}
        {isLoading && (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-center">
            <div className="w-12 h-12 rounded-full border-3 border-primary/20 border-t-primary animate-spin" />
            <p className="text-sm font-semibold text-muted-foreground">Connecting to kitchen line...</p>
          </div>
        )}

        {/* Error State */}
        {!isLoading && error && (
          <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 flex items-start gap-3 text-sm">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-500" />
            <div className="flex-1">
              <p className="font-bold">{error}</p>
              <p className="text-xs text-rose-600 dark:text-rose-400 mt-1">
                Please check with restaurant staff or try refreshing.
              </p>
              <button
                onClick={() => fetchOrder(true)}
                className="mt-2.5 px-3 py-1 bg-rose-600 text-white rounded-lg font-bold text-xs hover:bg-rose-700 transition-colors"
              >
                Try Again
              </button>
            </div>
          </div>
        )}

        {!isLoading && order && (
          <>
            {/* HERO STATUS CARD */}
            {currentStatus === 'Cancelled' ? (
              <div className="p-6 rounded-3xl bg-rose-50 dark:bg-rose-950/20 border-2 border-rose-200 dark:border-rose-900 text-center flex flex-col items-center gap-3">
                <div className="w-16 h-16 rounded-full bg-rose-100 dark:bg-rose-900/50 flex items-center justify-center text-rose-600 dark:text-rose-300">
                  <X className="w-8 h-8" />
                </div>
                <div>
                  <h2 className="text-xl font-extrabold text-rose-900 dark:text-rose-200">Order Cancelled</h2>
                  <p className="text-xs text-rose-700 dark:text-rose-300 mt-1 max-w-xs">
                    This order was cancelled by the staff or guest. If this was a mistake, please speak with our captain.
                  </p>
                </div>
              </div>
            ) : (
              <div className="relative overflow-hidden rounded-3xl bg-gradient-to-b from-primary/10 via-background to-background border-2 border-primary/20 p-6 shadow-sm flex flex-col items-center text-center">
                {/* Visual Animated Status Emblem */}
                <div className="relative mb-4">
                  {currentStatus === 'New' && (
                    <div className="relative flex items-center justify-center">
                      <div className="absolute inset-0 bg-blue-500/20 rounded-full blur-xl animate-pulse" />
                      <div className="w-20 h-20 rounded-full bg-blue-500/10 border-2 border-blue-500/40 flex items-center justify-center text-blue-600 dark:text-blue-400">
                        <Bell className="w-10 h-10 animate-bounce" />
                      </div>
                    </div>
                  )}

                  {currentStatus === 'Preparing' && (
                    <div className="relative flex items-center justify-center">
                      <div className="absolute inset-0 bg-amber-500/25 rounded-full blur-xl animate-pulse" />
                      <div className="w-20 h-20 rounded-full bg-amber-500/15 border-2 border-amber-500/40 flex items-center justify-center text-amber-600 dark:text-amber-400">
                        <ChefHat className="w-10 h-10 animate-[bounce_1.5s_infinite]" />
                      </div>
                      <span className="absolute -bottom-1 -right-1 bg-amber-500 text-white p-1 rounded-full shadow-md animate-pulse">
                        <Flame className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  )}

                  {currentStatus === 'Completed' && (
                    <div className="relative flex items-center justify-center">
                      <div className="absolute inset-0 bg-emerald-500/25 rounded-full blur-xl" />
                      <div className="w-20 h-20 rounded-full bg-emerald-500/15 border-2 border-emerald-500/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-10 h-10" />
                      </div>
                      <span className="absolute -top-1 -right-1 bg-emerald-500 text-white p-1 rounded-full shadow-md">
                        <Sparkles className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  )}
                </div>

                {/* Status Title & Friendly Subtext */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                    Current Status
                  </span>
                  <h2 className="text-2xl font-black tracking-tight text-foreground">
                    {currentStatus === 'New' && 'Order Received & Queued'}
                    {currentStatus === 'Preparing' && 'Cooking in Kitchen!'}
                    {currentStatus === 'Completed' && 'Served & Ready to Enjoy!'}
                  </h2>

                  <p className="text-xs text-muted-foreground leading-relaxed max-w-xs mx-auto">
                    {currentStatus === 'New' &&
                      'The kitchen received your order ticket for Table ' + (order.tableNumber || '') + '. Chef is reviewing items now.'}
                    {currentStatus === 'Preparing' &&
                      'Chef has fired up the pans! Your dishes are sizzling and being prepared fresh to order.'}
                    {currentStatus === 'Completed' &&
                      'Your order has been served to your table. Please let our staff know if you need anything else!'}
                  </p>
                </div>

                {/* Time & Reassurance Badges */}
                <div className="mt-5 flex items-center justify-center gap-2 flex-wrap text-xs">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-muted/80 font-medium text-foreground">
                    <Clock className="w-3.5 h-3.5 text-primary" />
                    <span>Ordered: <strong>{getElapsedMinutes()}</strong></span>
                  </div>

                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary/10 text-primary font-semibold">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Est. 10–15 mins</span>
                  </div>
                </div>
              </div>
            )}

            {/* INTERACTIVE 3-STEP PROGRESS TIMELINE */}
            {currentStatus !== 'Cancelled' && (
              <div className="p-5 rounded-3xl border border-border bg-card/60 space-y-4">
                <span className="text-xs font-bold text-foreground block">Kitchen Progress Timeline</span>

                <div className="relative pl-6 space-y-6 before:absolute before:left-2.5 before:top-3 before:bottom-3 before:w-0.5 before:bg-border">
                  {/* Step 1: Placed */}
                  <div className="relative flex items-start gap-3">
                    <div
                      className={`absolute -left-6 top-0.5 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold border-2 transition-all ${
                        currentStageIndex >= 0
                          ? 'bg-blue-600 border-blue-600 text-white ring-4 ring-blue-500/20'
                          : 'bg-muted border-muted-foreground text-muted-foreground'
                      }`}
                    >
                      ✓
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-foreground">1. Order Placed & Confirmed</h3>
                      <p className="text-[11px] text-muted-foreground">Kitchen ticket generated & sent directly to chefs</p>
                    </div>
                  </div>

                  {/* Step 2: Preparing */}
                  <div className="relative flex items-start gap-3">
                    <div
                      className={`absolute -left-6 top-0.5 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold border-2 transition-all ${
                        currentStageIndex > 1
                          ? 'bg-amber-500 border-amber-500 text-white'
                          : currentStageIndex === 1
                          ? 'bg-amber-500 border-amber-500 text-white ring-4 ring-amber-500/30 animate-pulse'
                          : 'bg-background border-border text-muted-foreground'
                      }`}
                    >
                      {currentStageIndex > 1 ? '✓' : '2'}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className={`text-xs font-bold ${currentStageIndex >= 1 ? 'text-foreground' : 'text-muted-foreground'}`}>
                          2. Preparing in Kitchen
                        </h3>
                        {currentStageIndex === 1 && (
                          <span className="text-[10px] font-extrabold px-1.5 py-0.2 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground">Dishes cooked fresh to order</p>
                    </div>
                  </div>

                  {/* Step 3: Ready / Served */}
                  <div className="relative flex items-start gap-3">
                    <div
                      className={`absolute -left-6 top-0.5 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold border-2 transition-all ${
                        currentStageIndex >= 2
                          ? 'bg-emerald-600 border-emerald-600 text-white ring-4 ring-emerald-500/20'
                          : 'bg-background border-border text-muted-foreground'
                      }`}
                    >
                      {currentStageIndex >= 2 ? '✓' : '3'}
                    </div>
                    <div>
                      <h3 className={`text-xs font-bold ${currentStageIndex >= 2 ? 'text-foreground' : 'text-muted-foreground'}`}>
                        3. Served at {tableLabel}
                      </h3>
                      <p className="text-[11px] text-muted-foreground">Food brought to your table for dining</p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* STRESS-REDUCTION COMFORT CARD */}
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3">
              <span className="text-2xl shrink-0">{comfortTips[tipIndex].icon}</span>
              <div className="space-y-0.5 flex-1">
                <h4 className="text-xs font-bold text-amber-950 dark:text-amber-200">
                  {comfortTips[tipIndex].title}
                </h4>
                <p className="text-[11px] text-amber-800 dark:text-amber-300/90 leading-relaxed">
                  {comfortTips[tipIndex].text}
                </p>
              </div>
            </div>

            {/* ORDER ITEMS BREAKDOWN ACCORDION */}
            <div className="rounded-3xl border border-border bg-card overflow-hidden">
              <button
                onClick={() => setShowItemDetails(!showItemDetails)}
                className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-muted/40 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <Receipt className="w-4 h-4 text-primary" />
                  <div>
                    <h3 className="text-xs font-bold text-foreground">Order Summary</h3>
                    <p className="text-[11px] text-muted-foreground">
                      {order.items?.reduce((sum, item) => sum + item.quantity, 0) || 0} items &bull; Total ₹{order.totalAmount}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-bold text-primary">
                  {showItemDetails ? 'Hide' : 'View'}
                </span>
              </button>

              {showItemDetails && (
                <div className="px-5 pb-5 pt-1 border-t border-border/60 divide-y divide-border/40">
                  {order.items?.map((item, idx) => (
                    <div key={idx} className="py-2.5 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-[11px] px-1.5 py-0.5 bg-muted rounded min-w-[20px] text-center text-foreground">
                          {item.quantity}x
                        </span>
                        <span className="font-semibold text-foreground">{item.name}</span>
                      </div>
                      <span className="font-bold text-foreground">₹{item.price * item.quantity}</span>
                    </div>
                  ))}

                  <div className="pt-3 flex justify-between items-center text-sm font-extrabold text-foreground">
                    <span>Total Amount</span>
                    <span className="text-primary text-base">₹{order.totalAmount}</span>
                  </div>
                </div>
              )}
            </div>

            {/* ACTION BUTTONS (ORDER MORE & CALL STAFF) */}
            <div className="space-y-2.5 pt-2">
              {onOrderMore ? (
                <button
                  onClick={onOrderMore}
                  className="w-full h-12 rounded-2xl bg-primary text-primary-foreground font-bold text-sm flex items-center justify-center gap-2 shadow-md active:scale-98 transition-all hover:opacity-95 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Order More Dishes / Drinks</span>
                </button>
              ) : (
                <Link
                  href={`/menu${order.tableNumber ? `?table=${encodeURIComponent(order.tableNumber)}` : ''}`}
                  className="w-full h-12 rounded-2xl bg-primary text-primary-foreground font-bold text-sm flex items-center justify-center gap-2 shadow-md active:scale-98 transition-all hover:opacity-95"
                >
                  <Plus className="w-4 h-4" />
                  <span>Order More Dishes / Drinks</span>
                </Link>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <a
                  href={`tel:${restaurantPhone.replace(/\s+/g, '')}`}
                  className="h-11 rounded-xl border border-border bg-card hover:bg-muted flex items-center justify-center gap-1.5 text-xs font-bold text-foreground transition-colors cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5 text-primary" />
                  <span>Call Waiter</span>
                </a>

                <button
                  onClick={handleShare}
                  className="h-11 rounded-xl border border-border bg-card hover:bg-muted flex items-center justify-center gap-1.5 text-xs font-bold text-foreground transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5 text-primary" />
                  <span>{copiedLink ? 'Link Copied!' : 'Share Status'}</span>
                </button>
              </div>

              {onClearOrder && (
                <button
                  onClick={onClearOrder}
                  className="w-full py-2.5 rounded-xl border border-border/70 hover:bg-muted/40 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer text-center"
                >
                  Finished dining? Start a Fresh Order
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Footer reassurance */}
      <footer className="px-5 py-3 border-t border-border/60 bg-muted/20 text-center text-[10px] text-muted-foreground flex items-center justify-center gap-1.5">
        <HeartHandshake className="w-3.5 h-3.5 text-rose-500" />
        <span>Thank you for dining at {restaurantName}. We are happy to serve you!</span>
      </footer>
    </div>
  );
}
