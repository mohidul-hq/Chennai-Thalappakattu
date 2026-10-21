'use client';

import { useState, useEffect, useId, useRef, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { Search, Sparkles, Phone, Gift, ShoppingCart, Plus, Minus, X, XCircle, CheckCircle2, ReceiptText, Utensils, UtensilsCrossed, Lock, ChefHat, Clock, Flame, Bell, ArrowRight } from 'lucide-react';
import { trackVisitor, placeOrder } from '@/app/actions';
import FoodCookingScreen, { CookingOrderData, formatTableDisplay } from '@/components/FoodCookingScreen';

const shimmer = (w: number, h: number) => `
<svg width="${w}" height="${h}" version="1.1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
  <defs>
    <linearGradient id="g">
      <stop stop-color="#f6f7f8" offset="20%" />
      <stop stop-color="#edeef1" offset="50%" />
      <stop stop-color="#f6f7f8" offset="70%" />
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="#f6f7f8" />
  <rect id="r" width="${w}" height="${h}" fill="url(#g)" />
  <animate xlink:href="#r" attributeName="x" from="-${w}" to="${w}" dur="1s" repeatCount="indefinite"  />
</svg>`;

const toBase64 = (str: string) =>
  typeof window === 'undefined'
    ? Buffer.from(str).toString('base64')
    : window.btoa(str);

const shimmerDataUrl = `data:image/svg+xml;base64,${toBase64(shimmer(100, 100))}`;

export default function MenuClient({
  items,
  categories,
  settings,
  initialPopularItems,
}: {
  items: any[];
  categories: any[];
  settings: any;
  initialPopularItems?: any[];
}) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [activeDietary, setActiveDietary] = useState('All');
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [stamps, setStamps] = useState(0);
  const [mounted, setMounted] = useState(false);
  
  // Cart state
  const searchParams = useSearchParams();
  const _urlTable = searchParams.get('table')?.trim() || '';

  const [cart, setCart] = useState<any[]>([]);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [tableNumber, setTableNumber] = useState(_urlTable);
  const [customerName, setCustomerName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  
  // Live Order Tracking state
  const [activeOrderId, setActiveOrderId] = useState<string>('');
  const [activeOrderToken, setActiveOrderToken] = useState<string>('');
  const [activeOrderData, setActiveOrderData] = useState<CookingOrderData | null>(null);
  const [isTrackerOpen, setIsTrackerOpen] = useState(false);
  
  // Idempotency key per cart session
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [tableFromUrl, setTableFromUrl] = useState(!!_urlTable);

  const dietaries = ['Veg', 'Non-Veg'];

  // Persistent device ID to authenticate orders originating from this exact device
  const getOrCreateCustomerDeviceId = () => {
    if (typeof window === 'undefined') return '';
    try {
      let devId = localStorage.getItem('shifa_customer_device_id');
      if (!devId) {
        devId = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
        localStorage.setItem('shifa_customer_device_id', devId);
      }
      document.cookie = `shifa_customer_device_id=${encodeURIComponent(devId)}; path=/; max-age=31536000; SameSite=Lax`;
      return devId;
    } catch {
      return '';
    }
  };

  const handleClearOrderSession = () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('shifa_active_order_session');
      localStorage.removeItem('shifa_last_order_id');
      localStorage.removeItem('shifa_table_number');
    }
    setActiveOrderId('');
    setActiveOrderToken('');
    setActiveOrderData(null);
    setIsTrackerOpen(false);
  };

  useEffect(() => {
    trackVisitor().catch(console.error);
    setMounted(true);
    getOrCreateCustomerDeviceId();
    const savedStamps = parseInt(localStorage.getItem('loyalty_stamps') || '0');
    setStamps(savedStamps);
    setIdempotencyKey(crypto.randomUUID());

    // Restore persistent cart from localStorage if patron refreshed the browser
    try {
      const savedCart = localStorage.getItem('hotel_pos_customer_cart');
      if (savedCart) {
        const parsed = JSON.parse(savedCart);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setCart(parsed);
        }
      }
    } catch {
      // ignore
    }

    // Restore and strictly validate active order session from localStorage / URL
    if (typeof window !== 'undefined') {
      const urlTable = searchParams.get('table')?.trim() || '';
      const trackParam = searchParams.get('track')?.trim() || '';
      const tokenParam = searchParams.get('token')?.trim() || '';

      let session: { orderId: string; trackingToken: string; tableNumber: string; placedAt: number } | null = null;
      try {
        const raw = localStorage.getItem('shifa_active_order_session');
        if (raw) session = JSON.parse(raw);
      } catch {
        session = null;
      }

      // Check 1: If patron scanned a QR code with a table parameter:
      if (urlTable) {
        setTableNumber(urlTable);
        setTableFromUrl(true);

        const cleanSessionTable = String(session?.tableNumber || '').toLowerCase().replace(/^table\s*/, '').trim();
        const cleanUrlTable = urlTable.toLowerCase().replace(/^table\s*/, '').trim();
        // Only clear session if definitely assigned to a different non-empty table
        if (session && cleanSessionTable && cleanUrlTable && cleanSessionTable !== cleanUrlTable) {
          localStorage.removeItem('shifa_active_order_session');
          localStorage.removeItem('shifa_last_order_id');
          session = null;
          setActiveOrderId('');
          setActiveOrderToken('');
          setActiveOrderData(null);
        }
      }

      // Check 2: Expire session strictly after 1 hour (same-device merge window)
      if (session && session.placedAt && Date.now() - session.placedAt > 60 * 60 * 1000) {
        localStorage.removeItem('shifa_active_order_session');
        localStorage.removeItem('shifa_last_order_id');
        session = null;
        setActiveOrderId('');
        setActiveOrderToken('');
        setActiveOrderData(null);
      }

      // Check 3: Explicit track param or valid unexpired session
      if (trackParam) {
        setActiveOrderId(trackParam);
        setActiveOrderToken(tokenParam || session?.trackingToken || '');
        setIsTrackerOpen(true);
      } else if (session) {
        setActiveOrderId(session.orderId);
        setActiveOrderToken(session.trackingToken || '');
        if (session.tableNumber && !urlTable) {
          setTableNumber(session.tableNumber);
        }
      }
    }
  }, [searchParams]);

  // Real-time polling for floating status bar & live modal sync
  useEffect(() => {
    if (!activeOrderId) return;
    let isSubscribed = true;
    let isFetching = false;

    const pollStatus = async () => {
      if (isFetching) return;
      isFetching = true;

      try {
        const tokenQuery = activeOrderToken ? `&token=${encodeURIComponent(activeOrderToken)}` : '';
        const res = await fetch(`/api/orders/${encodeURIComponent(activeOrderId)}?t=${Date.now()}${tokenQuery}`, {
          cache: 'no-store',
        });

        if (res.ok) {
          const data = await res.json();
          if (data.success && data.order && isSubscribed) {
            const ord = data.order;
            // Only auto-dismiss completed orders if completed more than 3 hours ago
            const completedTime = ord.updatedAt || new Date(ord.createdAt).getTime();
            const elapsed = Date.now() - completedTime;
            if (ord.status === 'Completed' && elapsed > 3 * 60 * 60 * 1000) {
              handleClearOrderSession();
              return;
            }
            setActiveOrderData(ord);
          }
        }
      } catch {
        // Silent catch for polling resilience
      } finally {
        isFetching = false;
      }
    };

    pollStatus();
    const interval = setInterval(pollStatus, 2500);
    return () => {
      isSubscribed = false;
      clearInterval(interval);
    };
  }, [activeOrderId, activeOrderToken]);

  const CART_STORAGE_KEY = 'hotel_pos_customer_cart';

  const saveCartToStorage = (updatedCart: any[]) => {
    if (typeof window === 'undefined') return;
    try {
      if (updatedCart.length > 0) {
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(updatedCart));
      } else {
        localStorage.removeItem(CART_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  };

  const addToCart = (item: any) => {
    setCart(prev => {
      const existing = prev.find(i => i.id === item.id);
      let updated: any[];
      if (existing) {
        updated = prev.map(i => i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i);
      } else {
        updated = [...prev, { ...item, quantity: 1 }];
      }
      saveCartToStorage(updated);
      return updated;
    });
  };

  const removeFromCart = (id: number) => {
    setCart(prev => {
      const updated = prev.map(i => i.id === id ? { ...i, quantity: i.quantity - 1 } : i).filter(i => i.quantity > 0);
      saveCartToStorage(updated);
      return updated;
    });
  };

  const handleClearCart = () => {
    setCart([]);
    saveCartToStorage([]);
  };
  
  const getCartCount = () => cart.reduce((acc, i) => acc + i.quantity, 0);
  const getCartTotal = () => cart.reduce((acc, i) => acc + (i.price * i.quantity), 0);
  const getCartItemQuantity = (id: number) => cart.find(i => i.id === id)?.quantity || 0;

  const handlePlaceOrder = async () => {
    if (isSubmitting || isSubmittingRef.current) return;
    if (!tableNumber.trim()) {
      alert("Please enter your Table Number or Your Name.");
      return;
    }
    if (cart.length === 0) {
      return;
    }
    
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    const deviceId = getOrCreateCustomerDeviceId();
    const finalTable = (tableNumber.trim() || activeOrderData?.tableNumber || '').trim();
    const isCancelled = activeOrderData?.status === 'Cancelled';
    const effectiveOrderId = isCancelled ? undefined : (activeOrderId || undefined);
    const orderData = {
      tableNumber: finalTable,
      customerName: customerName.trim() || undefined,
      existingOrderId: effectiveOrderId,
      activeOrderId: effectiveOrderId,
      deviceId,
      items: cart,
      totalAmount: getCartTotal(),
    };
    
    try {
      // 1. Direct high-speed REST API call (~15-30ms, bypasses heavy Next.js RSC re-renders)
      let res: any = null;
      try {
        const response = await fetch('/api/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-device-id': deviceId,
          },
          body: JSON.stringify({ orderData, idempotencyKey }),
          cache: 'no-store',
        });
        if (response.ok) {
          res = await response.json();
        }
      } catch (fetchErr) {
        console.warn('Direct order API failed, falling back to server action:', fetchErr);
      }

      // 2. Safe fallback to placeOrder server action if API was unreachable
      if (!res || !res.success) {
        res = await placeOrder(orderData, idempotencyKey);
      }

      if (res && res.success && res.orderId) {
        const newOrderId = res.orderId;
        const newToken = res.trackingToken || activeOrderToken || '';
        
        let existingSession: any = null;
        try {
          const raw = typeof window !== 'undefined' ? localStorage.getItem('shifa_active_order_session') : null;
          if (raw) existingSession = JSON.parse(raw);
        } catch {}

        const isReorderingSameSession = existingSession && (existingSession.orderId === newOrderId || res.isAddon);
        const initialPlacedAt = isReorderingSameSession && existingSession.placedAt
          ? existingSession.placedAt
          : Date.now();

        const currentRounds = res.batchNumber || res.order?.totalRounds || (isReorderingSameSession && existingSession.rounds ? existingSession.rounds + 1 : 1);

        const newSession = {
          orderId: newOrderId,
          trackingToken: newToken,
          tableNumber: finalTable,
          placedAt: initialPlacedAt,
          rounds: currentRounds,
        };

        if (typeof window !== 'undefined') {
          localStorage.setItem('shifa_active_order_session', JSON.stringify(newSession));
          localStorage.setItem('shifa_last_order_id', newOrderId);
          if (finalTable) {
            localStorage.setItem('shifa_table_number', finalTable);
          }

          try {
            if ('BroadcastChannel' in window) {
              const bc = new BroadcastChannel('hotel_pos_auto_print');
              bc.postMessage({ type: 'ORDER_CREATED', orderId: newOrderId });
              bc.close();
            }
          } catch {
            // ignore
          }
        }

        // Keep all existing items and consolidate new items into the bill!
        if (res.order) {
          setActiveOrderData(res.order);
        } else if (res.isAddon && activeOrderData) {
          const existingList = (activeOrderData.items || []).map((it: any) => ({ ...it }));
          for (const cItem of cart) {
            const exIdx = existingList.findIndex((it: any) =>
              (it.id !== undefined && cItem.id !== undefined && it.id === cItem.id) ||
              (it.name && cItem.name && it.name.toLowerCase().trim() === cItem.name.toLowerCase().trim() && Number(it.price) === Number(cItem.price))
            );
            if (exIdx >= 0) {
              existingList[exIdx].quantity = (Number(existingList[exIdx].quantity) || 0) + (Number(cItem.quantity) || 1);
              existingList[exIdx].isAddon = true;
            } else {
              existingList.push({ ...cItem, isAddon: true });
            }
          }
          setActiveOrderData({
            ...activeOrderData,
            items: existingList,
            totalAmount: (Number(activeOrderData.totalAmount) || 0) + getCartTotal(),
          });
        } else {
          setActiveOrderData({
            id: newOrderId,
            tableNumber: finalTable,
            status: 'New',
            createdAt: Date.now(),
            items: [...cart],
            totalAmount: getCartTotal(),
          });
        }

        setActiveOrderId(newOrderId);
        if (newToken) setActiveOrderToken(newToken);
        setIsTrackerOpen(true);
        handleClearCart();
        setIsCheckoutOpen(false);
        setIdempotencyKey(crypto.randomUUID()); // Reset for next order

        // Authoritative background refresh from API
        try {
          const tokenQuery = newToken ? `?token=${encodeURIComponent(newToken)}` : '';
          fetch(`/api/orders/${encodeURIComponent(newOrderId)}${tokenQuery}`, {
            cache: 'no-store',
          })
            .then((r) => r.json())
            .then((data) => {
              if (data?.success && data?.order) {
                setActiveOrderData(data.order);
              }
            })
            .catch(() => {});
        } catch {
          // ignore
        }
      } else {
        alert(res?.error || "Failed to place order. Please try again.");
      }
    } catch (err: any) {
      alert(err?.message || "Failed to place order. Please try again.");
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const getCategoryName = (id: number) => {
    return categories.find(c => c.id === id)?.name || 'Unknown';
  };

  // Top 10 Popular Dishes on user side (max 10 dishes)
  const popularDishes = useMemo(() => {
    if (Array.isArray(initialPopularItems) && initialPopularItems.length > 0) {
      return initialPopularItems.slice(0, 10);
    }
    const available = items.filter((i) => i.status === 'Available');
    const popular = available.filter((i) => i.isPopular);
    const specials = available.filter((i) => !i.isPopular && i.isSpecial);
    const others = available.filter((i) => !i.isPopular && !i.isSpecial);
    return [...popular, ...specials, ...others].slice(0, 10);
  }, [initialPopularItems, items]);

  const filteredItems = items.filter(item => {
    if (item.status !== 'Available') return false;
    if (activeCategory === 'Popular') {
      return popularDishes.some(p => p.id === item.id);
    }
    if (activeCategory !== 'All' && getCategoryName(item.categoryId) !== activeCategory) return false;
    if (activeDietary !== 'All' && item.dietary !== activeDietary) return false;
    if (query && !item.name.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });

  const specialItems = items.filter(item => item.status === 'Available' && item.isSpecial);

  const hasActiveOrder = Boolean(
    activeOrderId &&
    activeOrderData &&
    activeOrderData.status !== 'Cancelled'
  );

  return (
    <div className="w-full bg-background text-foreground min-h-screen">
      <main className="flex flex-col mx-auto max-w-[402px] min-h-screen overflow-x-hidden relative">
        
        {/* Header */}
        <header className="flex items-center justify-between py-4 px-4 border-b border-border">
          <Link href="/" className="flex items-center gap-3 hover:opacity-80 transition-opacity">
            <div className="flex flex-col justify-center">
              <h1 className="text-[16px] font-bold tracking-[0.15em] text-primary leading-none mb-1">{(settings.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS'}</h1>
              <p className="text-[10px] text-muted-foreground font-semibold uppercase tracking-[0.2em]">Digital Menu</p>
            </div>
          </Link>
          <div className="flex items-center gap-2">
            {activeOrderId ? (
              <button 
                onClick={() => setIsTrackerOpen(true)}
                className={`flex items-center gap-1.5 border rounded-full text-[11px] font-bold px-3 py-1.5 active:scale-95 transition-all shadow-2xs shrink-0 cursor-pointer ${
                  activeOrderData?.status === 'Cancelled'
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300 animate-pulse'
                }`}
                title="View live order status"
              >
                {activeOrderData?.status === 'Cancelled' ? (
                  <XCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                ) : (
                  <ChefHat className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                )}
                <span>
                  {activeOrderData?.status === 'Cancelled'
                    ? 'Cancelled'
                    : activeOrderData?.status === 'Preparing'
                    ? 'Cooking'
                    : activeOrderData?.status === 'Completed'
                    ? 'Served'
                    : 'Kitchen'}
                </span>
              </button>
            ) : (
              <Link
                href="/order-status"
                className="flex items-center gap-1.5 bg-muted/80 hover:bg-muted border border-border/80 text-foreground rounded-full text-[11px] font-semibold px-3 py-1.5 active:scale-95 transition-all shrink-0"
                title="Track order status"
              >
                <Clock className="w-3.5 h-3.5 text-primary" />
                <span>Track</span>
              </Link>
            )}
            <a 
              href={`tel:${settings.phone?.replace(/\s+/g, '') || '+919933205840'}`}
              className="flex items-center gap-1.5 bg-primary text-primary-foreground rounded-full text-[11px] font-bold px-3.5 py-2 hover:opacity-90 active:scale-95 transition-all shadow-sm shrink-0"
            >
              <Phone className="w-3 h-3" />
              <span>Call</span>
            </a>
          </div>
        </header>

        {/* Active Same-Device 1-Hour Order Banner */}
        {hasActiveOrder && (
          <div className="mx-4 mt-3 p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center justify-between gap-2.5 shadow-2xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="p-1.5 bg-amber-500/20 text-amber-700 dark:text-amber-300 rounded-xl shrink-0">
                <ChefHat className="w-4 h-4" />
              </span>
              <div className="text-[11px] leading-tight truncate">
                <span className="font-bold text-amber-800 dark:text-amber-300">
                  Running Bill Active &bull; Order: {activeOrderId} (Round #{activeOrderData?.totalRounds || 1})
                </span>
                <span className="text-muted-foreground block text-[10px] truncate mt-0.5">
                  Order more within 1 hr to add as Round #{(activeOrderData?.totalRounds || 1) + 1} to your bill & KOT
                </span>
              </div>
            </div>
            <button
              onClick={() => setIsTrackerOpen(true)}
              className="text-[10px] font-bold text-amber-800 dark:text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 px-2.5 py-1 rounded-lg shrink-0 cursor-pointer active:scale-95 transition-all"
            >
              Status
            </button>
          </div>
        )}

        {/* Order Cancelled Notification Banner */}
        {activeOrderId && activeOrderData?.status === 'Cancelled' && (
          <div className="mx-4 mt-3 p-3 bg-rose-500/10 border border-rose-500/30 rounded-2xl flex items-center justify-between gap-2.5 shadow-2xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="p-1.5 bg-rose-500/20 text-rose-700 dark:text-rose-300 rounded-xl shrink-0">
                <XCircle className="w-4 h-4" />
              </span>
              <div className="text-[11px] leading-tight truncate">
                <span className="font-bold text-rose-800 dark:text-rose-300">
                  Order Cancelled by Staff
                </span>
                <span className="text-muted-foreground block text-[10px] truncate mt-0.5">
                  {(activeOrderData as any).cancelReason || 'This order was cancelled. Start a fresh order anytime.'}
                </span>
              </div>
            </div>
            <button
              onClick={handleClearOrderSession}
              className="text-[10px] font-bold text-white bg-rose-600 hover:bg-rose-700 px-3 py-1.5 rounded-lg shrink-0 cursor-pointer active:scale-95 transition-all shadow-xs"
            >
              Start New
            </button>
          </div>
        )}

        {/* Sticky Filter Panel */}
        <div className="sticky top-0 z-20 bg-background/95 backdrop-blur-md border-b border-border px-4 py-3 -mx-4 ml-0 mr-0 w-full max-w-[402px]">
          
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide snap-x whitespace-nowrap -mx-4 px-4">
            <button 
              onClick={() => setActiveCategory('All')}
              className={`shrink-0 rounded-full px-4 py-2.5 text-xs snap-center ${activeCategory === 'All' ? 'bg-primary text-primary-foreground font-semibold' : 'border border-border bg-card text-muted-foreground'}`}
            >
              All
            </button>
            {popularDishes.length > 0 && (
              <button 
                onClick={() => setActiveCategory('Popular')}
                className={`shrink-0 rounded-full px-3.5 py-2.5 text-xs snap-center flex items-center gap-1.5 transition-all cursor-pointer ${
                  activeCategory === 'Popular' 
                    ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-white font-bold shadow-xs' 
                    : 'border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-bold hover:bg-amber-500/20'
                }`}
              >
                <Flame className="w-3.5 h-3.5 fill-current text-amber-500" />
                <span>Popular ({popularDishes.length})</span>
              </button>
            )}
            {categories.filter(c => c.status === 'Active').map((cat) => (
              <button 
                key={cat.id}
                onClick={() => setActiveCategory(cat.name)}
                className={`shrink-0 rounded-full px-4 py-2.5 text-xs snap-center ${activeCategory === cat.name ? 'bg-primary text-primary-foreground font-semibold' : 'border border-border bg-card text-muted-foreground'}`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 mt-3 flex-nowrap w-full">
            {dietaries.map((diet) => (
              <button 
                key={diet}
                onClick={() => setActiveDietary(diet)}
                className={`shrink-0 rounded-full px-3 py-2 text-[11px] transition-colors border ${
                  activeDietary === diet 
                    ? diet === 'Veg' ? 'bg-green-600 text-white font-semibold border-green-600'
                      : diet === 'Non-Veg' ? 'bg-red-600 text-white font-semibold border-red-600'
                      : 'bg-primary text-primary-foreground font-semibold border-primary'
                    : diet === 'Veg' ? 'border-green-200 bg-green-50 text-green-700 dark:border-green-800/50 dark:bg-green-900/20 dark:text-green-400 hover:bg-green-100 dark:hover:bg-green-900/40'
                      : diet === 'Non-Veg' ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-800/50 dark:bg-red-900/20 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40'
                      : 'border-border bg-card text-muted-foreground hover:bg-muted/50'
                }`}
              >
                {diet}
              </button>
            ))}
            
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input 
                type="text"
                placeholder="Search..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-2 bg-card border border-border rounded-full text-[12px] text-foreground outline-none focus:border-primary transition-colors placeholder:text-muted-foreground"
              />
            </div>

            <button 
              onClick={() => { setActiveCategory('All'); setActiveDietary('All'); setQuery(''); }}
              className="shrink-0 rounded-full border border-primary text-primary px-3 py-2 text-[11px] font-semibold hover:bg-primary/5 transition-colors"
            >
              Clear
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground mt-3">Showing {filteredItems.length} dishes</p>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-8">
          
          <section className="pt-4">
            
            {/* Top 10 Popular Dishes Card Section (Max 10 Dishes) */}
            {settings.showPopularDishes !== false && popularDishes.length > 0 && !query && activeCategory === 'All' && activeDietary === 'All' && (
              <div className="mb-8">
                <div className="flex items-center justify-between mb-3 px-0.5">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-xl bg-gradient-to-br from-amber-500/20 to-orange-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                      <Flame className="w-4 h-4 fill-amber-500 text-amber-500" />
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h2 className="text-base font-black text-foreground">Popular Dishes</h2>
                        <span className="text-[10px] font-extrabold uppercase bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded-md">
                          Top 10
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">Most ordered & customer favourites</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setActiveCategory('Popular')}
                    className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <span>View all</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>

                <div className="flex gap-3 overflow-x-auto pb-3 scrollbar-hide snap-x -mx-4 px-4">
                  {popularDishes.slice(0, 10).map((item, idx) => {
                    const inCartQty = getCartItemQuantity(item.id);
                    return (
                      <div
                        key={`popular-${item.id}`}
                        className="snap-start shrink-0 w-[164px] bg-card border border-border/80 hover:border-amber-500/40 rounded-2xl p-2.5 flex flex-col justify-between shadow-2xs hover:shadow-md transition-all group"
                      >
                        {/* Image Container with Badges */}
                        <div
                          onClick={() => setSelectedItem(item)}
                          className="h-[124px] w-full rounded-xl overflow-hidden relative bg-muted/40 cursor-pointer mb-2"
                        >
                          {item.image ? (
                            <Image
                              src={item.image}
                              alt={item.name}
                              fill
                              sizes="164px"
                              quality={80}
                              placeholder="blur"
                              blurDataURL={shimmerDataUrl}
                              className="object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs font-semibold text-muted-foreground p-2 text-center">
                              {item.name}
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent pointer-events-none" />

                          {/* Rank Badge */}
                          <div className="absolute top-1.5 left-1.5">
                            <span
                              className={`text-[9px] font-black px-1.5 py-0.5 rounded-md shadow-xs flex items-center gap-0.5 text-white ${
                                idx === 0
                                  ? 'bg-amber-500'
                                  : idx === 1
                                  ? 'bg-slate-500'
                                  : idx === 2
                                  ? 'bg-amber-700'
                                  : 'bg-black/60 backdrop-blur-xs'
                              }`}
                            >
                              {idx === 0 ? '🥇 #1' : idx === 1 ? '🥈 #2' : idx === 2 ? '🥉 #3' : `🔥 #${idx + 1}`}
                            </span>
                          </div>

                          {/* Dietary Badge */}
                          {settings.showDietary && (
                            <div className="absolute top-1.5 right-1.5">
                              <span
                                className={`w-4 h-4 rounded-md flex items-center justify-center bg-white/95 dark:bg-black/80 shadow-2xs border ${
                                  item.dietary === 'Veg' ? 'border-emerald-500' : 'border-rose-500'
                                }`}
                                title={item.dietary}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    item.dietary === 'Veg' ? 'bg-emerald-600' : 'bg-rose-600'
                                  }`}
                                />
                              </span>
                            </div>
                          )}

                          {/* Price Tag in Image */}
                          <div className="absolute bottom-1.5 left-2">
                            <p className="text-white font-black text-sm tracking-tight drop-shadow-md">
                              ₹{item.price}
                            </p>
                          </div>
                        </div>

                        {/* Title & Category */}
                        <div
                          onClick={() => setSelectedItem(item)}
                          className="cursor-pointer mb-2 px-0.5"
                        >
                          <p className="font-extrabold text-[12px] leading-snug text-foreground line-clamp-1 group-hover:text-primary transition-colors">
                            {item.name}
                          </p>
                          <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                            {getCategoryName(item.categoryId)}
                          </p>
                        </div>

                        {/* Cart Stepper / Add Button */}
                        <div className="mt-auto pt-1">
                          {inCartQty > 0 ? (
                            <div className="flex items-center justify-between bg-primary/10 border border-primary/30 rounded-xl p-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeFromCart(item.id);
                                }}
                                className="w-6 h-6 rounded-lg bg-background text-foreground flex items-center justify-center font-bold text-xs shadow-2xs hover:bg-muted active:scale-95 transition-all cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="font-black text-xs text-primary">{inCartQty}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  addToCart(item);
                                }}
                                className="w-6 h-6 rounded-lg bg-primary text-primary-foreground flex items-center justify-center font-bold text-xs shadow-2xs hover:opacity-90 active:scale-95 transition-all cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                addToCart(item);
                              }}
                              className="w-full py-1.5 rounded-xl bg-primary/10 hover:bg-primary text-primary hover:text-primary-foreground font-bold text-xs flex items-center justify-center gap-1 transition-all active:scale-95 border border-primary/20 shadow-2xs cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            
            {settings.showTodaySpecial && specialItems.length > 0 && !query && activeCategory === 'All' && activeDietary === 'All' && (
              <div className="mb-8">
                <div className="flex items-center gap-2 mb-4">
                  <Sparkles className="w-4 h-4 text-amber-500" />
                  <h2 className="text-lg font-bold text-primary">Today's Special</h2>
                </div>
                
                <div className="flex gap-4 overflow-x-auto pb-4 scrollbar-hide snap-x -mx-4 px-4">
                  {specialItems.map((item) => (
                    <button key={`special-${item.id}`} onClick={() => setSelectedItem(item)} className="snap-center shrink-0 w-[160px] flex flex-col text-left group">
                      <div className="h-[140px] w-full rounded-2xl overflow-hidden relative shadow-sm mb-3 border border-border/50 bg-accent/20 flex items-center justify-center font-medium text-accent-foreground text-sm p-2 text-center">
                        {item.image ? (
                          <Image src={item.image} alt={item.name} fill sizes="160px" quality={75} placeholder="blur" blurDataURL={shimmerDataUrl} className="object-cover group-hover:scale-110 transition-transform duration-500" />
                        ) : (
                          item.name
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent opacity-60"></div>
                        <div className="absolute bottom-2 left-3">
                          <p className="text-white font-bold text-sm tracking-tight drop-shadow-md">₹{item.price}</p>
                        </div>
                      </div>
                      <p className="font-semibold text-[13px] leading-tight text-foreground line-clamp-1">{item.name}</p>
                      {settings.showDietary && (
                        <p className={`text-[10px] font-semibold mt-1 ${item.dietary === 'Veg' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{item.dietary}</p>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold text-primary">Menu</h2>
              <p className="text-xs text-muted-foreground">Tap a dish for details</p>
            </div>

            <div className="flex flex-col">
              {filteredItems.length === 0 ? (
                <div className="py-10 text-center text-muted-foreground text-sm">No dishes found.</div>
              ) : (
                filteredItems.map((item) => (
                  <button key={item.id} onClick={() => setSelectedItem(item)} className="flex items-center gap-4 bg-card border border-border rounded-2xl p-3 mb-3 text-left w-full shadow-sm text-foreground">
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between gap-2">
                        <p className="font-bold truncate text-foreground">{item.name}</p>
                        <p className="font-bold text-primary">₹{item.price}</p>
                      </div>
                      <p className="text-xs text-muted-foreground mt-2 line-clamp-2">{item.description}</p>
                      {settings.showDietary && (
                        <p className={`text-[10px] font-semibold mt-3 ${item.dietary === 'Veg' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{item.dietary}</p>
                      )}
                    </div>
                    <div className="h-24 w-24 shrink-0 rounded-xl overflow-hidden relative bg-accent/40 flex items-center justify-center text-accent-foreground font-medium text-xs text-center p-2">
                      {item.image ? (
                        <Image src={item.image} alt={item.name} fill sizes="96px" quality={75} placeholder="blur" blurDataURL={shimmerDataUrl} className="object-cover" />
                      ) : (
                        item.name
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          </section>

          {/* Footer Info */}
          <section className="mt-8 pt-5 pb-5 px-5 bg-card border border-border rounded-2xl shadow-sm text-center">
            <h2 className="text-xl font-bold text-primary">{(settings.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS'}</h2>
            <p className="text-xs font-semibold text-muted-foreground mt-5">Address</p>
            <p className="text-sm leading-5 mt-1 text-foreground">{settings.address || 'Opp. Mahindra Showroom, Bathu Basti, Garacharma, Sri Vijaya Puram, South Andaman'}</p>
            <p className="text-xs font-semibold text-muted-foreground mt-4">Contact</p>
            <p className="text-sm mt-1 text-foreground">{settings.phone || '+91 9933205840'}</p>
            <div className="grid grid-cols-3 gap-2 mt-5">
              <a href={`tel:${settings.phone}`} className="border border-primary flex items-center justify-center rounded-xl py-2 text-xs font-semibold text-primary hover:bg-muted transition-colors">Call</a>
              <button className="border border-primary rounded-xl py-2 text-xs font-semibold text-primary hover:bg-muted transition-colors">WhatsApp</button>
              <a href={settings.mapUrl || `https://maps.google.com/?q=${encodeURIComponent(settings.address || 'Opp. Mahindra Showroom, Bathu Basti, Garacharma, Sri Vijaya Puram, South Andaman')}`} target="_blank" rel="noopener noreferrer" className="border border-primary flex items-center justify-center rounded-xl py-2 text-xs font-semibold text-primary hover:bg-muted transition-colors">Directions</a>
            </div>
          </section>
        </div>

        {/* Bottom Sheet overlay */}
        {selectedItem && (
          <div className="fixed inset-0 z-50 flex flex-col items-center justify-end pointer-events-none">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm pointer-events-auto transition-opacity" onClick={() => setSelectedItem(null)}></div>
            <div className="relative w-full max-w-[402px] bg-card border-t border-border rounded-t-[2rem] p-5 pb-8 shadow-[0_-12px_35px_rgba(0,0,0,0.25)] pointer-events-auto animate-[slideUp_0.3s_ease-out]">
              <div className="h-1.5 w-12 bg-border rounded-full mx-auto mb-5"></div>
              
              <div className="h-[160px] w-full rounded-2xl overflow-hidden relative shadow-sm bg-accent/20 flex items-center justify-center text-accent-foreground font-medium">
                {selectedItem.image ? (
                  <>
                    <Image src={selectedItem.image} alt={selectedItem.name} fill sizes="(max-width: 402px) 402px, 100vw" quality={85} priority placeholder="blur" blurDataURL={shimmerDataUrl} className="object-cover object-center" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent"></div>
                  </>
                ) : (
                  selectedItem.name
                )}
              </div>

              <div className="flex justify-between items-start mt-5 gap-3">
                <h2 className="text-[22px] font-bold text-primary leading-tight">{selectedItem.name}</h2>
                <p className="text-xl font-bold text-primary shrink-0">₹{selectedItem.price}</p>
              </div>

              <p className="text-[15px] text-muted-foreground mt-3 leading-relaxed">{selectedItem.description}</p>
              
              {settings.showDietary && (
                <div className="mt-4 flex items-center gap-1.5">
                  <span className={`w-2.5 h-2.5 rounded-full ${selectedItem.dietary === 'Veg' ? 'bg-emerald-500' : 'bg-rose-500'}`}></span>
                  <p className={`text-xs font-semibold ${selectedItem.dietary === 'Veg' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{selectedItem.dietary}</p>
                </div>
              )}

              {settings.acceptOrders && (
                <div className="mt-6 flex flex-col gap-3">
                  {getCartItemQuantity(selectedItem.id) > 0 ? (
                    <>
                      <div className="w-full flex items-center justify-between bg-accent rounded-xl p-2 border border-border">
                        <button onClick={() => removeFromCart(selectedItem.id)} className="w-12 h-12 flex items-center justify-center bg-background rounded-lg shadow-sm active:scale-95 transition-transform"><Minus className="w-5 h-5" /></button>
                        <span className="font-bold text-lg">{getCartItemQuantity(selectedItem.id)}</span>
                        <button onClick={() => addToCart(selectedItem)} className="w-12 h-12 flex items-center justify-center bg-primary text-primary-foreground rounded-lg shadow-sm active:scale-95 transition-transform"><Plus className="w-5 h-5" /></button>
                      </div>
                      <button 
                        onClick={() => { setSelectedItem(null); setIsCheckoutOpen(true); }}
                        className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[15px] rounded-xl py-4 shadow-md hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer"
                      >
                        Checkout <ShoppingCart className="w-5 h-5" />
                      </button>
                    </>
                  ) : (
                    <button 
                      onClick={() => addToCart(selectedItem)}
                      className="w-full bg-primary text-primary-foreground font-bold text-[15px] rounded-xl py-4 shadow-md hover:opacity-90 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                    >
                      <ShoppingCart className="w-5 h-5" />
                      Add to Cart
                    </button>
                  )}
                </div>
              )}
              <button 
                onClick={() => setSelectedItem(null)} 
                className="w-full text-center text-sm font-bold bg-muted hover:bg-muted/80 text-foreground border border-border mt-4 py-3 rounded-xl transition-all shadow-sm active:scale-[0.98] cursor-pointer"
              >
                Continue Browsing
              </button>
            </div>
          </div>
        )}

        {/* Floating Cart Bar */}
        {settings.acceptOrders && cart.length > 0 && !isCheckoutOpen && !isTrackerOpen && (
          <div className="fixed bottom-0 left-0 right-0 z-40 bg-background/80 backdrop-blur-md border-t border-border p-4 animate-[slideUp_0.3s_ease-out] flex justify-center">
            <div className="w-full max-w-[402px]">
              <button 
                onClick={() => setIsCheckoutOpen(true)}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-between rounded-2xl p-4 shadow-xl active:scale-[0.98] transition-all cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="bg-white/20 w-10 h-10 rounded-full flex items-center justify-center font-bold font-mono">
                    {getCartCount()}
                  </div>
                  <div className="text-left">
                    <p className="text-xs opacity-90 font-medium">
                      {hasActiveOrder ? 'Add-on Total' : 'Total Amount'}
                    </p>
                    <p className="font-bold text-lg font-mono">₹{getCartTotal()}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 font-bold bg-white/20 px-4 py-2 rounded-xl text-xs">
                  {hasActiveOrder ? 'Add to Bill' : 'Checkout'} <ShoppingCart className="w-4 h-4" />
                </div>
              </button>
            </div>
          </div>
        )}

        {/* Checkout Modal */}
        {isCheckoutOpen && (
          <div className="fixed inset-0 z-50 flex flex-col bg-muted/30 backdrop-blur-md animate-[slideUp_0.2s_ease-out]">
            <div className="flex-1 flex flex-col w-full max-w-[402px] mx-auto bg-background shadow-2xl overflow-hidden relative">
              <header className="flex items-center justify-between p-5 border-b border-border bg-card/80 backdrop-blur-sm sticky top-0 z-10">
                <div className="flex items-center gap-3">
                  <div className="bg-primary/10 p-2 rounded-full text-primary">
                    <ReceiptText className="w-5 h-5" />
                  </div>
                  <h2 className="text-xl font-bold tracking-tight">
                    {hasActiveOrder ? 'Add to Running Bill' : 'Order Summary'}
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  {cart.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm('Clear all items from your cart?')) {
                          handleClearCart();
                          setIsCheckoutOpen(false);
                        }
                      }}
                      className="px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg transition-colors cursor-pointer"
                      title="Clear Cart"
                    >
                      Clear
                    </button>
                  )}
                  <button onClick={() => setIsCheckoutOpen(false)} className="p-2 bg-muted hover:bg-muted/80 transition-colors rounded-full text-foreground"><X className="w-5 h-5" /></button>
                </div>
              </header>
              
              <div className="flex-1 overflow-y-auto p-5 pb-24">
                
                {/* Active Running Bill Banner */}
                {hasActiveOrder && (
                  <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 mb-4 flex items-start gap-3">
                    <div className="p-2 bg-amber-500/20 text-amber-700 dark:text-amber-300 rounded-xl shrink-0 mt-0.5">
                      <UtensilsCrossed className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-xs text-amber-800 dark:text-amber-300">
                          Adding to Running Bill
                        </span>
                        <span
                          className="text-[10px] font-mono bg-amber-500/20 text-amber-800 dark:text-amber-200 px-1.5 py-0.5 rounded font-bold"
                          title={`Order ID: ${activeOrderId}`}
                        >
                          ORD: {activeOrderId.length > 18 ? activeOrderId.slice(0, 16) + '…' : activeOrderId}
                        </span>
                        <span className="text-[10px] font-semibold text-muted-foreground">
                          ({activeOrderData?.tableNumber ? (activeOrderData.tableNumber.toLowerCase().includes('takeaway') ? 'Takeaway' : `Table ${activeOrderData.tableNumber}`) : 'Dining'})
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
                        Your previous ordered items remain safely recorded. These new items will be appended into your table&apos;s unified running bill.
                      </p>
                      <div className="mt-2 text-xs font-semibold text-foreground flex items-center justify-between pt-1.5 border-t border-amber-500/20">
                        <span className="text-muted-foreground">Previous: ₹{activeOrderData?.totalAmount}</span>
                        <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                          Combined: ₹{(Number(activeOrderData?.totalAmount) || 0) + getCartTotal()}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <div className="bg-card border border-border rounded-2xl p-1 shadow-sm mb-6">
                  {cart.map((item, idx) => (
                    <div key={item.id} className={`flex justify-between items-center p-3 ${idx !== cart.length - 1 ? 'border-b border-border border-dashed' : ''}`}>
                      <div className="flex-1 min-w-0 pr-3">
                        <p className="font-semibold text-[15px] text-foreground leading-tight">{item.name}</p>
                        <p className="text-muted-foreground font-medium mt-1 text-[13px]">
                          ₹{item.price} <span className="mx-1 text-[11px]">x</span> {item.quantity} <span className="mx-1 text-[11px]">=</span> <span className="text-primary font-bold text-sm font-mono">₹{item.price * item.quantity}</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-3 bg-muted/50 rounded-lg p-1 border border-border">
                        <button onClick={() => removeFromCart(item.id)} className="w-7 h-7 flex items-center justify-center bg-background rounded text-muted-foreground shadow-sm active:scale-95"><Minus className="w-3.5 h-3.5" /></button>
                        <span className="font-bold text-[13px] min-w-[16px] text-center font-mono text-foreground">{item.quantity}</span>
                        <button onClick={() => addToCart(item)} className="w-7 h-7 flex items-center justify-center bg-background rounded text-primary shadow-sm active:scale-95"><Plus className="w-3.5 h-3.5" /></button>
                      </div>
                    </div>
                  ))}
                </div>
                
                <div className="bg-card border border-border rounded-2xl p-5 shadow-sm relative overflow-hidden mb-5">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/5 rounded-bl-full -mr-4 -mt-4 z-0"></div>
                  <label className="relative z-10 flex items-center gap-2 text-sm font-bold mb-3 text-foreground">
                    <Utensils className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> Table Number <span className="text-red-500">*</span>
                    {tableFromUrl && (
                      <span className="ml-auto flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                        <Lock className="w-2.5 h-2.5" /> Auto-filled
                      </span>
                    )}
                  </label>
                  <input 
                    type="text" 
                    value={tableNumber}
                    onChange={(e) => { setTableNumber(e.target.value); setTableFromUrl(false); }}
                    placeholder="e.g. Table 5"
                    readOnly={tableFromUrl}
                    className={`relative z-10 w-full bg-background border rounded-xl px-4 py-3.5 outline-none transition-all font-semibold placeholder:font-medium placeholder:text-muted-foreground/60 text-[15px] ${
                      tableFromUrl
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 cursor-default'
                        : 'text-foreground border-border focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20'
                    }`}
                  />
                  
                  {/* Guest Name / Seat for shared tables */}
                  <div className="mt-3 relative z-10">
                    <label className="text-xs font-bold text-muted-foreground block mb-1.5">
                      Your Name / Seat (Optional &bull; For separate bills on shared table)
                    </label>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g. Rahul, Seat 1, Client A"
                      className="w-full bg-background border border-border focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20 rounded-xl px-4 py-2.5 outline-none transition-all font-semibold placeholder:font-normal placeholder:text-muted-foreground/60 text-sm text-foreground"
                    />
                  </div>

                  <p className="relative z-10 text-[11px] text-muted-foreground mt-2">
                    {tableFromUrl ? '✓ Table detected from your QR code. Enter your name or seat if sharing this table.' : 'Required so our staff knows where to bring your food.'}
                  </p>
                </div>

                {/* Total Breakdown */}
                <div className="bg-muted/40 border border-border rounded-2xl p-4 flex flex-col gap-2 mb-6">
                  {hasActiveOrder ? (
                    <>
                      <div className="flex justify-between items-center text-xs text-muted-foreground">
                        <span>Round #{(activeOrderData?.totalRounds || 1) + 1} Add-on Items</span>
                        <span className="font-mono font-bold text-foreground">+₹{getCartTotal()}</span>
                      </div>
                      <div className="flex justify-between items-center text-xs text-muted-foreground">
                        <span>Current Running Bill ({activeOrderData?.totalRounds || 1} {activeOrderData?.totalRounds === 1 ? 'Round' : 'Rounds'})</span>
                        <span className="font-mono font-bold text-foreground">₹{activeOrderData?.totalAmount}</span>
                      </div>
                      <div className="border-t border-border/80 pt-2 flex justify-between items-center text-foreground font-bold text-base">
                        <span>Combined Bill Total</span>
                        <span className="text-emerald-600 text-lg font-extrabold font-mono">
                          ₹{(Number(activeOrderData?.totalAmount) || 0) + getCartTotal()}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between items-center text-foreground font-bold text-base">
                      <span>Total Amount</span>
                      <span className="text-emerald-600 text-lg font-extrabold font-mono">₹{getCartTotal()}</span>
                    </div>
                  )}
                </div>

              </div>
              
              <div className="p-4 border-t border-border bg-background/95 backdrop-blur-md absolute bottom-0 left-0 right-0 z-20">
                <button 
                  onClick={handlePlaceOrder}
                  disabled={isSubmitting || cart.length === 0}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[16px] rounded-xl py-4 shadow-[0_8px_20px_rgba(16,185,129,0.35)] active:scale-[0.98] transition-all disabled:opacity-75 disabled:cursor-not-allowed flex justify-center items-center gap-2.5 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin shrink-0"></div>
                      <span>Adding to Bill...</span>
                    </>
                  ) : hasActiveOrder ? (
                    <>Add as Round #{(activeOrderData?.totalRounds || 1) + 1} (+₹{getCartTotal()}) <Sparkles className="w-5 h-5 shrink-0" /></>
                  ) : (
                    <>Confirm Order &mdash; ₹{getCartTotal()} <Sparkles className="w-5 h-5 shrink-0" /></>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Full-screen Food Order Placing / Packing Overlay with Loadings.gif */}
        {isSubmitting && (
          <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-background/90 backdrop-blur-md p-6 text-center">
            <div className="w-44 h-44 sm:w-48 sm:h-48 rounded-3xl overflow-hidden shadow-2xl border border-amber-500/30 bg-card p-2.5 mb-4 flex items-center justify-center">
              <img
                src="/Loadings.gif"
                alt="Placing your food order"
                className="w-full h-full object-contain rounded-2xl"
              />
            </div>
            <h3 className="text-lg font-black text-foreground flex items-center gap-2 mb-1">
              <span>{hasActiveOrder ? 'Adding to Running Order...' : 'Sending Order to Kitchen...'}</span>
              <span className="text-amber-500 animate-bounce">👨‍🍳</span>
            </h3>
            <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
              Dispatching to kitchen line & packing station. One moment please...
            </p>
          </div>
        )}

        {/* Floating Live Order Tracker Pill */}
        {activeOrderId && !isTrackerOpen && (
          <div className={`fixed ${cart.length > 0 ? 'bottom-24' : 'bottom-4'} left-0 right-0 z-40 px-4 flex justify-center pointer-events-none`}>
            <div className="w-full max-w-[420px] pointer-events-auto flex items-center gap-2">
              <button
                onClick={() => setIsTrackerOpen(true)}
                className="flex-1 bg-card/95 hover:bg-card border border-border shadow-xl backdrop-blur-md p-3 rounded-2xl flex items-center justify-between gap-3 active:scale-98 transition-all cursor-pointer group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                    (() => {
                      const st = (activeOrderData?.status || '').toLowerCase().trim();
                      if (st === 'preparing' || st === 'cooking') return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30';
                      if (st === 'completed' || st === 'ready' || st === 'served') return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
                      if (st === 'cancelled' || st === 'canceled') return 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30';
                      return 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30';
                    })()
                  }`}>
                    {(() => {
                      const st = (activeOrderData?.status || '').toLowerCase().trim();
                      if (st === 'preparing' || st === 'cooking') return <ChefHat className="w-4.5 h-4.5" />;
                      if (st === 'completed' || st === 'ready' || st === 'served') return <CheckCircle2 className="w-4.5 h-4.5" />;
                      if (st === 'cancelled' || st === 'canceled') return <X className="w-4.5 h-4.5" />;
                      return <Clock className="w-4.5 h-4.5" />;
                    })()}
                  </div>

                  <div className="text-left min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground truncate">
                        {formatTableDisplay(activeOrderData?.tableNumber)}
                      </span>
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse inline-block shrink-0" />
                    </div>
                    <p className="text-xs font-bold text-foreground truncate flex items-center gap-1">
                      {activeOrderData?.status === 'Cancelled' ? (
                        <>
                          <span className="text-rose-600 dark:text-rose-400">Order Cancelled</span>
                          <span>❌</span>
                        </>
                      ) : activeOrderData?.status === 'Completed' ? (
                        <>
                          <span className="text-emerald-600 dark:text-emerald-400">Food Served</span>
                          <span>🍽️</span>
                        </>
                      ) : (
                        <>
                          <span>Food Cooking in Kitchen</span>
                          <span>👨‍🍳</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 text-xs font-bold text-primary group-hover:translate-x-0.5 transition-transform shrink-0">
                  <span>View</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleClearOrderSession();
                }}
                className="h-[52px] w-[52px] bg-card/95 hover:bg-destructive/10 text-muted-foreground hover:text-destructive border border-border hover:border-destructive/40 rounded-2xl shadow-xl backdrop-blur-md transition-all flex items-center justify-center cursor-pointer shrink-0"
                title="Dismiss status"
                aria-label="Dismiss order status"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Food Cooking Screen & Order Summary Modal */}
        {isTrackerOpen && activeOrderData && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-background/80 backdrop-blur-md animate-[slideUp_0.25s_ease-out]">
            <div className="w-full max-w-[420px] max-h-[90vh] flex flex-col">
              <FoodCookingScreen
                order={activeOrderData}
                restaurantName={(settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS'}
                restaurantPhone={settings?.phone || '+919933205840'}
                onClose={() => {
                  if (activeOrderData?.status === 'Cancelled') {
                    handleClearOrderSession();
                  } else {
                    setIsTrackerOpen(false);
                  }
                }}
                onExploreMore={() => {
                  if (activeOrderData?.status === 'Cancelled') {
                    handleClearOrderSession();
                  } else {
                    setIsTrackerOpen(false);
                  }
                }}
                onAddToCart={(dish) => {
                  if (activeOrderData?.status === 'Cancelled') {
                    handleClearOrderSession();
                  }
                  addToCart(dish);
                }}
                onOpenCart={() => {
                  if (activeOrderData?.status === 'Cancelled') {
                    handleClearOrderSession();
                  }
                  setIsTrackerOpen(false);
                  setIsCheckoutOpen(true);
                }}
                cartItemCount={getCartCount()}
                isModal={true}
              />
            </div>
          </div>
        )}

        {/* Floating Loyalty Button */}
        {settings?.loyalty?.enabled && mounted && (
          <div className={`fixed ${activeOrderId && !isTrackerOpen ? 'bottom-28' : 'bottom-20'} right-4 z-30 animate-[bounce_2s_infinite]`}>
            <Link href="/loyalty" className="relative flex items-center justify-center w-12 h-12 bg-amber-500 text-white rounded-full shadow-[0_8px_30px_rgba(245,158,11,0.4)] hover:scale-110 active:scale-95 transition-all border-2 border-amber-300">
              <Gift className="w-5 h-5" />
              {stamps > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] font-bold w-5 h-5 flex items-center justify-center rounded-full border-2 border-background">
                  {stamps}
                </span>
              )}
            </Link>
          </div>
        )}

      </main>

      <style dangerouslySetInnerHTML={{__html: `
        @keyframes slideUp {
          from { transform: translateY(100%); }
          to { transform: translateY(0); }
        }
      `}} />
    </div>
  );
}
