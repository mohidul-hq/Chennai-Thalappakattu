'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import FoodCookingScreen from '@/components/FoodCookingScreen';
import OrderStatusTracker, { OrderStatusData } from '@/components/OrderStatusTracker';
import {
  ArrowLeft,
  Search,
  Utensils,
  ChefHat,
  Receipt,
  RefreshCw,
  AlertCircle,
  HelpCircle,
  CheckCircle2,
  Clock,
  ExternalLink
} from 'lucide-react';
import { RESTAURANT_LOGO_BASE64, RESTAURANT_LOGO_URL } from '@/lib/restaurantLogo';

interface OrderStatusPageClientProps {
  orderId: string;
  trackingToken?: string;
  initialOrder: OrderStatusData | null;
  settings: any;
}

export default function OrderStatusPageClient({
  orderId: initialOrderId,
  trackingToken: initialToken,
  initialOrder,
  settings,
}: OrderStatusPageClientProps) {
  const [activeOrderId, setActiveOrderId] = useState<string>(initialOrderId || '');
  const [activeToken, setActiveToken] = useState<string>(initialToken || '');
  const [orderData, setOrderData] = useState<OrderStatusData | null>(initialOrder);
  const [isReady, setIsReady] = useState(false);

  // Search & Lookup State
  const [searchInput, setSearchInput] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [recentOrderId, setRecentOrderId] = useState('');

  const restaurantDisplayName = settings?.restaurantName?.trim() || 'FlowPOS';

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const storedLastId = localStorage.getItem('shifa_last_order_id') || '';
        const rawSession = localStorage.getItem('shifa_active_order_session');
        let sessionOrderId = '';
        let sessionToken = '';

        if (rawSession) {
          const parsed = JSON.parse(rawSession);
          sessionOrderId = parsed?.orderId || '';
          sessionToken = parsed?.trackingToken || '';
        }

        const candidateRecent = sessionOrderId || storedLastId;
        if (candidateRecent) {
          setRecentOrderId(candidateRecent);
        }

        // 1. If URL has an orderId:
        if (initialOrderId) {
          setActiveOrderId(initialOrderId);
          if (initialToken) {
            setActiveToken(initialToken);
          } else if (sessionOrderId === initialOrderId && sessionToken) {
            setActiveToken(sessionToken);
          }
          if (initialOrder) {
            setOrderData(initialOrder);
          }
        }
        // 2. If NO URL orderId, restore from stored session if present:
        else if (sessionOrderId) {
          setActiveOrderId(sessionOrderId);
          setActiveToken(sessionToken);
        }
      } catch {
        // Safe fallback
      }
    }
    setIsReady(true);
  }, [initialOrderId, initialToken, initialOrder]);

  // Dynamic live status poller: Polls every 8s while order is active (New/Preparing/Ready)
  useEffect(() => {
    if (!activeOrderId) return;
    // Only Completed with isSettled=true is terminal - Cancelled orders may have refunds
    const isCompleted = orderData?.status === 'Completed' && Boolean(orderData?.isSettled);
    if (isCompleted) return;

    let isMounted = true;
    let interval: NodeJS.Timeout | null = null;
    const pollStatus = async () => {
      try {
        const tokenQuery = activeToken ? `&token=${encodeURIComponent(activeToken)}` : '';
        const res = await fetch(`/api/orders/${encodeURIComponent(activeOrderId)}?t=${Date.now()}${tokenQuery}`, {
          cache: 'no-store',
          headers: activeToken ? { 'x-order-token': activeToken } : {},
        });
        if (res.ok && isMounted) {
          const data = await res.json();
          if (data.success && data.order) {
            setOrderData(data.order as OrderStatusData);
          }
        } else if ((res.status === 404 || res.status === 403) && isMounted) {
          if (interval) clearInterval(interval);
          setOrderData(null);
          setSearchError(res.status === 404
            ? 'This order has been completed or cancelled. Please check your order ID or contact the restaurant for assistance.'
            : 'Unable to retrieve order details. Please try again.');
        }
      } catch {
        // silent background polling retry
      }
    };

    interval = setInterval(pollStatus, 8000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [activeOrderId, activeToken, orderData?.status]);

  // Lookup an order by ID or Invoice Number
  const handleLookup = async (lookupId?: string) => {
    const targetId = (lookupId || searchInput).trim();
    if (!targetId) {
      setSearchError('Please enter an Order ID or Invoice number.');
      return;
    }

    setIsSearching(true);
    setSearchError('');

    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(targetId)}?t=${Date.now()}`, {
        cache: 'no-store',
      });
      const data = await res.json();

      if (res.ok && data.success && data.order) {
        const foundOrder = data.order as OrderStatusData;
        setActiveOrderId(foundOrder.id);
        setOrderData(foundOrder);
        setSearchInput('');
        setSearchError('');

        // Store into localStorage for quick retrieval
        if (typeof window !== 'undefined') {
          localStorage.setItem('shifa_last_order_id', foundOrder.id);
          window.history.replaceState(null, '', `/order-status?id=${encodeURIComponent(foundOrder.id)}`);
        }
      } else {
        setSearchError(
          data.error || 'Order not found. Please check your 6-digit Order ID (e.g. ORD-123456).'
        );
      }
    } catch {
      setSearchError('Unable to connect to server. Please check your internet connection.');
    } finally {
      setIsSearching(false);
    }
  };

  const handleClearOrder = () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('shifa_active_order_session');
      localStorage.removeItem('shifa_last_order_id');
      window.history.replaceState(null, '', '/order-status');
    }
    setActiveOrderId('');
    setActiveToken('');
    setOrderData(null);
    setRecentOrderId('');
  };

  const handleTrackAnother = () => {
    setActiveOrderId('');
    setOrderData(null);
    setSearchError('');
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '/order-status');
    }
  };

  if (!isReady) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 text-center">
        <div className="w-32 h-32 rounded-3xl overflow-hidden shadow-lg border border-border/80 bg-card p-2 mb-3">
          <img src="/Loadings.gif" alt="Loading order tracking" className="w-full h-full object-contain" />
        </div>
        <p className="text-xs text-muted-foreground font-medium animate-pulse">Loading order tracking...</p>
      </div>
    );
  }

  return (
    <div className="w-full bg-background text-foreground min-h-screen font-sans selection:bg-primary/20">
      <main className="mx-auto max-w-[440px] min-h-screen flex flex-col">
        {activeOrderId && orderData ? (
          <div className="p-4 flex-1 flex flex-col justify-center">
            <FoodCookingScreen
              order={orderData}
              restaurantName={restaurantDisplayName}
              restaurantPhone={settings?.phone || '+91 9531976493'}
              onClose={handleClearOrder}
              isModal={false}
              trackingToken={activeToken}
            />
          </div>
        ) : (
          /* Live Order Search & Lookup View */
          <div className="flex-1 flex flex-col justify-between p-5 space-y-6">
            
            {/* Top Navigation */}
            <div className="flex items-center justify-between pt-1">
              <Link
                href="/menu"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Menu</span>
              </Link>

              <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                {restaurantDisplayName}
              </span>
            </div>

            {/* Hero Card */}
            <div className="space-y-6 text-center my-auto py-4">
              <div className="mx-auto w-16 h-16 rounded-3xl overflow-hidden border border-border/80 shadow-xs bg-white dark:bg-[#18181b] p-1.5 flex items-center justify-center">
                <img
                  src={RESTAURANT_LOGO_BASE64 || RESTAURANT_LOGO_URL}
                  alt={restaurantDisplayName}
                  className="w-full h-full object-contain rounded-2xl"
                />
              </div>

              <div className="space-y-2">
                <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
                  Track Your Order
                </h1>
                <p className="text-xs text-muted-foreground leading-relaxed max-w-[300px] mx-auto">
                  Enter your 6-digit Order ID or invoice number to monitor food preparation in real-time.
                </p>
              </div>

              {/* Order Lookup Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleLookup();
                }}
                className="space-y-3 max-w-[340px] mx-auto text-left"
              >
                <div className="relative">
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => {
                      setSearchInput(e.target.value);
                      if (searchError) setSearchError('');
                    }}
                    placeholder="e.g. ORD-400876 or 400876"
                    className="w-full h-12 pl-11 pr-4 bg-card text-foreground border-2 border-border focus:border-primary rounded-xl text-sm font-medium outline-none transition-all placeholder:text-muted-foreground shadow-xs"
                    autoFocus
                  />
                  <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                </div>

                {searchError && (
                  <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs font-semibold flex items-start gap-2 text-left">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{searchError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSearching || !searchInput.trim()}
                  className="w-full h-12 bg-primary text-primary-foreground font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-md active:scale-98 transition-all disabled:opacity-50 cursor-pointer"
                >
                  {isSearching ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Checking kitchen line...</span>
                    </>
                  ) : (
                    <>
                      <Search className="w-4 h-4" />
                      <span>Track Live Progress</span>
                    </>
                  )}
                </button>
              </form>

              {/* Quick Resume Button for Stored Order */}
              {recentOrderId && (
                <div className="pt-2">
                  <div className="inline-flex items-center gap-2 p-1.5 pr-3 rounded-full bg-muted/60 border border-border/80 hover:bg-muted text-xs transition-colors">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse ml-1.5" />
                    <span className="text-muted-foreground font-medium">Recent Order:</span>
                    <button
                      type="button"
                      onClick={() => handleLookup(recentOrderId)}
                      className="font-mono font-bold text-primary hover:underline cursor-pointer"
                    >
                      #{recentOrderId}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Helpful Guide & Links */}
            <div className="space-y-3 pt-4 border-t border-border/60">
              <div className="rounded-xl bg-muted/30 border border-border/40 p-3 text-left space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-foreground">
                  <HelpCircle className="w-3.5 h-3.5 text-primary" />
                  <span>Where is my Order ID?</span>
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  Your Order ID (e.g. ORD-123456) is printed at the top of your KOT receipt, on your table order bill, or shown when placing an online order.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <Link
                  href="/menu"
                  className="h-10 rounded-xl bg-muted/70 hover:bg-muted text-foreground font-semibold text-xs flex items-center justify-center gap-1.5 border border-border transition-all active:scale-98"
                >
                  <Utensils className="w-3.5 h-3.5 text-primary" />
                  <span>Digital Menu</span>
                </Link>

                <Link
                  href="/"
                  className="h-10 rounded-xl bg-muted/70 hover:bg-muted text-foreground font-semibold text-xs flex items-center justify-center gap-1.5 border border-border transition-all active:scale-98"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Home</span>
                </Link>
              </div>

              <p className="text-[10px] text-center text-muted-foreground pt-1">
                {restaurantDisplayName} &bull; Live Dining Status
              </p>
              <p className="text-[10px] text-center text-muted-foreground">
                Designed &amp; Developed by{' '}
                <a
                  href="https://mohidul-hq.me/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-foreground hover:text-primary transition-colors underline underline-offset-2"
                >
                  Mohidul
                </a>
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
