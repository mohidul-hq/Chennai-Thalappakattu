'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  ChefHat,
  UtensilsCrossed,
  ArrowRight,
  X,
  Plus,
  CheckCircle2,
  XCircle,
  Clock,
  Heart,
  Share2,
  ShoppingCart,
  ShoppingBag,
  Check,
  Bell,
  Gift,
} from 'lucide-react';
import { RESTAURANT_LOGO_BASE64, RESTAURANT_LOGO_URL } from '@/lib/restaurantLogo';
import { useWaiterCall } from '@/lib/waiterCall/useWaiterCall';

export interface CookingOrderData {
  id: string;
  tableNumber: string;
  tokenNumber?: string;
  orderType?: string;
  packingCharge?: number;
  status?: string;
  invoiceNo?: string;
  createdAt?: number | string;
  items: Array<{
    id?: number | string;
    name: string;
    price: number;
    quantity: number;
    dietary?: string;
    batchNumber?: number;
    isVoided?: boolean;
    isAddon?: boolean;
  }>;
  totalAmount: number;
  totalRounds?: number;
  isMerged?: boolean;
  kotBatches?: any[];
}

export function formatTableDisplay(tableNum?: string, tokenNum?: string): string {
  if (tokenNum) {
    const cleanTk = String(tokenNum).startsWith('#') ? tokenNum : `#${tokenNum}`;
    return `Takeaway ${cleanTk}`;
  }
  if (!tableNum) return 'Dine-in';
  const clean = String(tableNum).trim();
  const lower = clean.toLowerCase();
  if (['na', 'n/a', 'none', 'undefined', 'null', ''].includes(lower)) {
    return 'Dine-in';
  }
  if (lower.includes('takeaway')) {
    const match = clean.match(/#\d+/);
    return match ? `Takeaway ${match[0]}` : 'Takeaway';
  }
  const numOnly = clean.replace(/^table\s*[-#:]*/i, '').trim();
  return numOnly ? `Table ${numOnly}` : 'Dine-in';
}

interface FoodCookingScreenProps {
  order: CookingOrderData;
  restaurantName?: string;
  restaurantPhone?: string;
  onClose?: () => void;
  onExploreMore?: () => void;
  onAddToCart?: (dish: any) => void;
  onOpenCart?: () => void;
  cartItemCount?: number;
  isModal?: boolean;
  trackingToken?: string;
}

export default function FoodCookingScreen({
  order,
  restaurantName = 'FlowPOS',
  restaurantPhone,
  onClose,
  onExploreMore,
  onAddToCart,
  onOpenCart,
  cartItemCount = 0,
  isModal = false,
  trackingToken,
}: FoodCookingScreenProps) {
  const [recommendedItems, setRecommendedItems] = useState<any[]>([]);
  const [justAddedIds, setJustAddedIds] = useState<Record<string | number, boolean>>({});

  const isTakeawayOrder = String(order.orderType || '').toLowerCase() === 'takeaway'
    || String(order.tableNumber || '').toLowerCase().includes('takeaway');
  const isCancelledOrder = String(order.status || '').toLowerCase() === 'cancelled';
  const isFinalizedOrder = String(order.status || '').toLowerCase() === 'completed' || Boolean((order as any).isSettled);
  const canCallWaiter = Boolean(!isTakeawayOrder && !isCancelledOrder && !isFinalizedOrder && order.tableNumber && trackingToken);

  const {
    callWaiter,
    cooldownSeconds,
    deliveryState,
    errorMsg: waiterErrorMsg,
    isLocked: isWaiterLocked,
  } = useWaiterCall({
    orderId: order.id,
    trackingToken,
    tableNumber: order.tableNumber,
    subTable: (order as any).seatNumber || ((order as any).customerName && /^TT\d+$/i.test((order as any).customerName) ? (order as any).customerName : undefined),
    isEligible: canCallWaiter,
  });

  // Fetch menu items for the "Explore Other Dishes" section
  useEffect(() => {
    try {
      const cached = localStorage.getItem('hotel_pos_menu_catalog_items');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Filter items not in current order
          const orderedNames = new Set(order.items.map(i => i.name.toLowerCase()));
          const candidates = parsed.filter((it: any) => !orderedNames.has(it.name.toLowerCase()));
          setRecommendedItems(candidates.slice(0, 6));
          return;
        }
      }
    } catch {
      // ignore
    }

    // Default fallback recommendations if cache empty
    setRecommendedItems([
      { id: 101, name: 'Special Chicken Biryani', price: 220, dietary: 'non-veg', category: 'Specials' },
      { id: 102, name: 'Butter Naan & Paneer Butter Masala', price: 180, dietary: 'veg', category: 'Main Course' },
      { id: 103, name: 'Crispy Chicken 65', price: 190, dietary: 'non-veg', category: 'Starters' },
      { id: 104, name: 'Fresh Mint Lime Soda', price: 60, dietary: 'veg', category: 'Beverages' },
      { id: 105, name: 'Gulab Jamun with Ice Cream', price: 90, dietary: 'veg', category: 'Dessert' },
    ]);
  }, [order.items]);

  const handleDishAdd = (dish: any, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (onAddToCart) {
      onAddToCart(dish);
    }
    setJustAddedIds(prev => ({ ...prev, [dish.id]: true }));
    setTimeout(() => {
      setJustAddedIds(prev => ({ ...prev, [dish.id]: false }));
    }, 1800);
  };

  const totalItemsCount = (order.items || [])
    .filter(i => !i.isVoided)
    .reduce((acc, i) => acc + (Number(i.quantity) || 1), 0);

  const displayTable = formatTableDisplay(order.tableNumber, order.tokenNumber);

  const isCancelled = String(order.status || '').toLowerCase().trim() === 'cancelled';

  return (
    <div className={`w-full flex flex-col bg-card border border-border rounded-3xl shadow-2xl overflow-hidden ${isModal ? 'max-h-[90vh]' : 'min-h-[500px]'}`}>
      
      {/* Top Header */}
      <div className="px-5 py-3.5 border-b border-border bg-muted/20 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl overflow-hidden border border-border/80 shadow-2xs bg-white dark:bg-[#18181b] shrink-0 flex items-center justify-center p-0.5">
            <img
              src={RESTAURANT_LOGO_BASE64 || RESTAURANT_LOGO_URL}
              alt={restaurantName}
              className="w-full h-full object-contain rounded-lg"
            />
          </div>
          <div>
            <div className="text-xs font-bold text-foreground">{displayTable}</div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] text-muted-foreground font-mono" title={`Order ID: ${order.id}`}>
                Order: {order.id.length > 18 ? order.id.slice(0, 16) + '…' : order.id}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isCancelled ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30 text-[11px] font-bold">
              <XCircle className="w-3.5 h-3.5" />
              <span>Order Cancelled</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 text-[11px] font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Order Placed</span>
            </span>
          )}
          {onClose && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main Scrollable Body */}
      <div className="p-5 overflow-y-auto space-y-5 text-center">

        {/* Takeaway Pickup Token Banner */}
        {order.tokenNumber && !isCancelled && (
          <div className="mx-auto max-w-xs p-3 rounded-2xl bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-amber-500/10 border border-amber-500/30 flex items-center justify-between shadow-2xs">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center font-black">
                <ShoppingBag className="w-4 h-4" />
              </div>
              <div className="text-left">
                <p className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">Pickup Token</p>
                <p className="text-lg font-black font-mono text-foreground tracking-tight">{order.tokenNumber}</p>
              </div>
            </div>
            <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 bg-amber-500/20 border border-amber-500/30 px-2 py-0.5 rounded-full">
              Show at Counter
            </span>
          </div>
        )}

        {/* --- ANIMATED FOOD ORDER & PACKING TRACKING VISUAL --- */}
        {isCancelled ? (
          <div className="relative py-4 flex flex-col items-center justify-center">
            <div className="absolute w-52 h-52 rounded-full bg-rose-500/15 blur-3xl pointer-events-none" />
            <div className="relative z-10 w-24 h-24 rounded-3xl bg-rose-500/10 border-2 border-rose-500/30 flex items-center justify-center text-rose-600 dark:text-rose-400 shadow-lg">
              <XCircle className="w-12 h-12" />
            </div>
            <div className="mt-4 space-y-1">
              <h2 className="text-xl font-black tracking-tight text-foreground flex items-center justify-center gap-1.5">
                <span>Order Cancelled by Staff</span>
              </h2>
              <p className="text-xs text-muted-foreground max-w-xs mx-auto leading-relaxed">
                {(order as any).cancelReason
                  ? (order as any).cancelReason
                  : 'This order was cancelled by restaurant staff. The kitchen is not preparing these items.'}
              </p>
            </div>
          </div>
        ) : (
          <div className="relative py-3 flex flex-col items-center justify-center">
            {/* Ambient Glow Aura */}
            <div className="absolute w-52 h-52 rounded-full bg-gradient-to-tr from-amber-500/25 via-orange-500/20 to-emerald-500/20 blur-3xl pointer-events-none" />

            {/* Loadings.gif Animated Display */}
            <div className="relative z-10 w-44 h-44 sm:w-48 sm:h-48 rounded-3xl overflow-hidden shadow-2xl border border-amber-500/30 bg-card/80 backdrop-blur-md flex items-center justify-center p-2.5">
              <img
                src="/Loadings.gif"
                alt="Food preparation and packing in progress"
                className="w-full h-full object-contain rounded-2xl drop-shadow-md select-none pointer-events-none"
              />
            </div>

            {/* Heading */}
            <div className="mt-4 space-y-1">
              <h2 className="text-lg font-bold tracking-tight text-foreground flex items-center justify-center gap-1.5">
                <span>Your Food is Being Prepared</span>
              </h2>
              <p className="text-xs text-muted-foreground max-w-xs mx-auto leading-relaxed">
                Our chefs are freshly cooking and packing your meal right now. Hot &amp; delicious food will be served {displayTable.startsWith('Table') ? `at ${displayTable}` : 'to your table'} shortly!
              </p>
            </div>
          </div>
        )}

        {/* --- ORDER SUMMARY CARD --- */}
        <div className={`p-4 rounded-2xl border text-left space-y-3 ${
          isCancelled ? 'bg-rose-500/5 border-rose-500/20' : 'bg-muted/30 border-border'
        }`}>
          <div className="flex items-center justify-between text-xs font-bold pb-2 border-b border-border/60">
            <span className="text-foreground flex items-center gap-1.5 flex-wrap">
              {isCancelled ? (
                <XCircle className="w-3.5 h-3.5 text-rose-500" />
              ) : (
                <UtensilsCrossed className="w-3.5 h-3.5 text-amber-500" />
              )}
              <span>{isCancelled ? 'Cancelled Items' : 'Current Order'} ({totalItemsCount} items)</span>
              {order.items.some(i => (i.batchNumber || 1) > 1) && !isCancelled && (
                <span className="text-[10px] font-bold text-purple-700 dark:text-purple-300 bg-purple-500/15 px-1.5 py-0.5 rounded border border-purple-500/20">
                  Round #{order.totalRounds || Math.max(...order.items.map(i => i.batchNumber || 1))}
                </span>
              )}
            </span>
            <span className={`font-mono text-sm ${isCancelled ? 'line-through text-rose-600 dark:text-rose-400' : 'text-foreground'}`}>
              ₹{order.totalAmount.toFixed(2)}
            </span>
          </div>

          {/* Itemized List */}
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1 text-xs">
            {(() => {
              const activeItems = (order.items || []).filter(i => !i.isVoided);
              const consolidatedMap = new Map<string, { item: any, totalQty: number, maxBatch: number, hasAddon: boolean }>();

              for (const it of activeItems) {
                const key = `${(it.id !== undefined && it.id !== null) ? it.id : it.name.toLowerCase().trim()}_${it.price}`;
                const existing = consolidatedMap.get(key);
                const currentQty = Number(it.quantity) || 1;
                const batch = it.batchNumber || 1;
                const isAddon = !!it.isAddon || batch > 1;

                if (existing) {
                  existing.totalQty += currentQty;
                  if (batch > existing.maxBatch) existing.maxBatch = batch;
                  if (isAddon) existing.hasAddon = true;
                } else {
                  consolidatedMap.set(key, {
                    item: it,
                    totalQty: currentQty,
                    maxBatch: batch,
                    hasAddon: isAddon,
                  });
                }
              }

              return Array.from(consolidatedMap.values()).map(({ item, totalQty, maxBatch, hasAddon }, idx) => (
                <div key={idx} className="flex items-center justify-between py-1 border-b border-border/30 last:border-0">
                  <div className="flex items-center gap-2 truncate">
                    <span className="w-5 text-center font-bold text-muted-foreground font-mono">
                      {totalQty}x
                    </span>
                    <span className="truncate text-foreground font-medium">
                      {item.name}
                    </span>
                    {hasAddon && (
                      <span className="text-[9px] font-bold text-purple-600 dark:text-purple-400 bg-purple-500/10 px-1 py-0.2 rounded shrink-0">
                        R#{maxBatch}
                      </span>
                    )}
                  </div>
                  <span className="text-muted-foreground font-mono shrink-0 ml-2 font-bold">
                    ₹{(item.price * totalQty).toFixed(0)}
                  </span>
                </div>
              ));
            })()}
          </div>

          {/* 5% GST Disclaimer in very small size text */}
          <div className="pt-2 border-t border-dashed border-border/60 flex items-center justify-between text-[10px] text-muted-foreground/80">
            <span>Taxes &amp; Fees</span>
            <span className="font-medium">5% GST will be added to the total order value.</span>
          </div>
        </div>

        {/* Order Confirmation Actions: Claim Rewards + Call Waiter (Dine-In) */}
        {!isCancelled && (
          <div className="space-y-2 text-left">
            <div className={`grid gap-2.5 ${canCallWaiter ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <Link
                href="/loyalty"
                className="h-11 rounded-xl border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 font-bold text-xs flex items-center justify-center gap-1.5 transition-all active:scale-98"
              >
                <Gift className="w-4 h-4 shrink-0" />
                <span>Claim Rewards</span>
              </Link>

              {canCallWaiter && (
                <button
                  type="button"
                  onClick={callWaiter}
                  disabled={isWaiterLocked}
                  className="h-11 rounded-xl border border-border bg-card hover:bg-muted/70 disabled:opacity-70 disabled:cursor-not-allowed text-foreground font-bold text-xs flex items-center justify-center gap-1.5 transition-all active:scale-98 cursor-pointer"
                >
                  <Bell className="w-4 h-4 text-[#FF5722] shrink-0" />
                  <span>
                    {deliveryState === 'sending'
                      ? 'Sending...'
                      : cooldownSeconds > 0
                        ? `Waiter Called (${cooldownSeconds}s)`
                        : 'Call Waiter'}
                  </span>
                </button>
              )}
            </div>

            {canCallWaiter && deliveryState !== 'idle' && (
              <div
                className={`px-3 py-2 rounded-xl text-[11px] font-semibold border flex items-center justify-between ${
                  deliveryState === 'delivered'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : deliveryState === 'unavailable' || deliveryState === 'expired' || deliveryState === 'error'
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                      : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                }`}
              >
                <span>
                  {deliveryState === 'sending' && 'Sending waiter request...'}
                  {deliveryState === 'pending' && 'Pending POS confirmation...'}
                  {deliveryState === 'delivered' && 'Delivered to POS — a waiter is on the way.'}
                  {deliveryState === 'unavailable' && (waiterErrorMsg || 'POS is currently offline. Please alert staff directly.')}
                  {deliveryState === 'expired' && 'Request expired — POS did not acknowledge in time.'}
                  {deliveryState === 'error' && (waiterErrorMsg || 'Could not send request.')}
                </span>
              </div>
            )}
          </div>
        )}

        {/* --- EXPLORE OTHER DISHES / REORDER SECTION --- */}
        <div className="text-left space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                <span>Explore Other Dishes</span>
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Craving appetizers, refreshing drinks, or dessert while you wait?
              </p>
            </div>

            {onExploreMore ? (
              <button
                onClick={onExploreMore}
                className="text-xs font-bold text-primary hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <span>Full Menu</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            ) : (
              <Link
                href="/menu"
                className="text-xs font-bold text-primary hover:underline flex items-center gap-1 shrink-0"
              >
                <span>Full Menu</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
            )}
          </div>

          {/* Recommended Dishes Grid: Clicking card or + directly adds to cart! */}
          <div className="grid grid-cols-2 gap-2.5">
            {recommendedItems.slice(0, 4).map((dish) => {
              const isAdded = justAddedIds[dish.id];
              return (
                <div
                  key={dish.id}
                  onClick={(e) => handleDishAdd(dish, e)}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between group shadow-2xs select-none ${
                    isAdded
                      ? 'border-emerald-500 bg-emerald-500/10 ring-2 ring-emerald-500/30'
                      : 'border-border bg-background hover:border-amber-500/40 hover:bg-amber-500/5'
                  }`}
                  title={`Add ${dish.name} directly to your cart`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className={`w-2 h-2 rounded-full ${dish.dietary === 'veg' ? 'bg-emerald-500' : 'bg-red-500'}`} />
                      <span className="text-[10px] text-muted-foreground font-medium">{dish.category || 'Special'}</span>
                    </div>
                    <div className={`font-bold text-xs line-clamp-2 transition-colors ${isAdded ? 'text-emerald-700 dark:text-emerald-300' : 'text-foreground group-hover:text-amber-600 dark:group-hover:text-amber-400'}`}>
                      {dish.name}
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between pt-1 border-t border-border/40">
                    <span className="font-bold text-xs text-foreground font-mono">₹{dish.price}</span>
                    <button
                      type="button"
                      onClick={(e) => handleDishAdd(dish, e)}
                      className={`px-2 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer active:scale-90 ${
                        isAdded
                          ? 'bg-emerald-500 text-white shadow-xs'
                          : 'bg-muted text-muted-foreground group-hover:bg-amber-500 group-hover:text-white'
                      }`}
                    >
                      {isAdded ? (
                        <>
                          <Check className="w-3 h-3 stroke-[3]" />
                          <span className="text-[10px]">Added</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3 h-3" />
                          <span className="text-[10px]">Add</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

      </div>

      {/* Floating Addon Action Banner inside Modal when items are in cart */}
      {cartItemCount > 0 && (
        <div className="px-5 py-2.5 bg-emerald-500/10 border-t border-emerald-500/20 flex items-center justify-between gap-3 shrink-0 animate-[slideUp_0.2s_ease-out]">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-emerald-500 text-white flex items-center justify-center font-bold text-xs shrink-0">
              {cartItemCount}
            </div>
            <div className="text-left min-w-0">
              <div className="text-xs font-bold text-foreground truncate">Item added to Cart</div>
              <div className="text-[10px] text-muted-foreground truncate">Ready to submit as Round #2</div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (onOpenCart) onOpenCart();
              else if (onExploreMore) onExploreMore();
            }}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 rounded-lg text-xs font-semibold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 shrink-0 tap-target-44"
          >
            <span>Review &amp; Order</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Footer Action */}
      <div className="px-5 py-3 border-t border-border bg-muted/20 flex items-center justify-between gap-3 shrink-0">
        <div className="text-[11px] text-muted-foreground truncate">
          {restaurantPhone ? `Staff Help: ${restaurantPhone}` : 'Relax & Enjoy your dining'}
        </div>

        <button
          onClick={onExploreMore || onClose}
          className={`px-3.5 py-2 rounded-lg text-white font-semibold text-xs flex items-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-95 shrink-0 tap-target-44 ${
            isCancelled
              ? 'bg-rose-600 hover:bg-rose-700'
              : 'bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 dark:text-slate-900'
          }`}
        >
          <span>{isCancelled ? 'Start a New Order' : 'Explore More Dishes'}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="pt-2 text-center">
        <p className="text-[10px] text-muted-foreground">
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
  );
}
