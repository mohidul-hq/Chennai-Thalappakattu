'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  ChefHat,
  Sparkles,
  UtensilsCrossed,
  ArrowRight,
  X,
  Plus,
  Flame,
  CheckCircle2,
  Clock,
  Heart,
  Share2,
  ShoppingCart,
  Check,
} from 'lucide-react';

export interface CookingOrderData {
  id: string;
  tableNumber: string;
  status?: string;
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

export function formatTableDisplay(tableNum?: string): string {
  if (!tableNum) return 'Dine-in';
  const clean = String(tableNum).trim();
  const lower = clean.toLowerCase();
  if (['na', 'n/a', 'none', 'undefined', 'null', ''].includes(lower)) {
    return 'Dine-in';
  }
  if (lower.includes('takeaway')) return 'Takeaway';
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
}

export default function FoodCookingScreen({
  order,
  restaurantName = 'Hotel POS',
  restaurantPhone,
  onClose,
  onExploreMore,
  onAddToCart,
  onOpenCart,
  cartItemCount = 0,
  isModal = false,
}: FoodCookingScreenProps) {
  const [recommendedItems, setRecommendedItems] = useState<any[]>([]);
  const [justAddedIds, setJustAddedIds] = useState<Record<string | number, boolean>>({});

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

  const displayTable = formatTableDisplay(order.tableNumber);

  return (
    <div className={`w-full flex flex-col bg-card border border-border rounded-3xl shadow-2xl overflow-hidden ${isModal ? 'max-h-[90vh]' : 'min-h-[500px]'}`}>
      
      {/* Top Header */}
      <div className="px-5 py-3.5 border-b border-border bg-muted/20 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold">
            <ChefHat className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-foreground">{displayTable}</div>
            <div className="text-[10px] text-muted-foreground font-mono">Order #{order.id.slice(-6)}</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 text-[11px] font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Order Placed</span>
          </span>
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
      <div className="p-5 overflow-y-auto space-y-6 text-center">

        {/* --- ANIMATED CHEF COOKING VISUAL --- */}
        <div className="relative py-4 flex flex-col items-center justify-center">
          {/* Glowing Aura */}
          <div className="absolute w-44 h-44 rounded-full bg-gradient-to-tr from-amber-500/20 via-orange-500/20 to-red-500/20 blur-2xl pointer-events-none" />

          {/* Sizzling Pan & Food SVG Animation */}
          <div className="relative z-10 w-36 h-36 flex items-center justify-center">
            <svg viewBox="0 0 160 160" className="w-full h-full drop-shadow-lg">
              <defs>
                <linearGradient id="panGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#334155" />
                  <stop offset="100%" stopColor="#0f172a" />
                </linearGradient>
                <linearGradient id="flameGrad" x1="0%" y1="100%" x2="0%" y2="0%">
                  <stop offset="0%" stopColor="#ef4444" />
                  <stop offset="50%" stopColor="#f97316" />
                  <stop offset="100%" stopColor="#eab308" />
                </linearGradient>
                <linearGradient id="foodGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#fbbf24" />
                  <stop offset="100%" stopColor="#ea580c" />
                </linearGradient>
              </defs>

              {/* Flame at Bottom */}
              <g className="animate-[pulse_1.2s_ease-in-out_infinite]">
                <path d="M 60 135 Q 70 115 80 135 Q 90 115 100 135 Q 80 148 60 135 Z" fill="url(#flameGrad)" />
                <path d="M 68 135 Q 80 120 92 135 Q 80 142 68 135 Z" fill="#fef08a" />
              </g>

              {/* Frying Pan Handle */}
              <rect x="18" y="98" width="38" height="8" rx="4" fill="#475569" transform="rotate(-15 35 100)" />

              {/* Frying Pan Body */}
              <ellipse cx="85" cy="105" rx="42" ry="16" fill="url(#panGrad)" stroke="#64748b" strokeWidth="2.5" />

              {/* Sizzling Pan Base Inner */}
              <ellipse cx="85" cy="104" rx="38" ry="13" fill="#1e293b" />

              {/* Cooking Food Items in Pan */}
              <g className="animate-[bounce_0.8s_ease-in-out_infinite]">
                <circle cx="75" cy="103" r="6" fill="url(#foodGrad)" />
                <circle cx="95" cy="102" r="5.5" fill="url(#foodGrad)" />
                <circle cx="85" cy="99" r="6.5" fill="url(#foodGrad)" />
                <circle cx="88" cy="105" r="4.5" fill="#22c55e" /> {/* Fresh Green Herb */}
                <circle cx="78" cy="98" r="3.5" fill="#ef4444" /> {/* Chili/Tomato Dice */}
              </g>

              {/* Sizzling Floating Particles / Food Drops */}
              <circle cx="70" cy="85" r="2" fill="#f97316" className="animate-[ping_1.5s_cubic-bezier(0,0,0.2,1)_infinite]" />
              <circle cx="98" cy="82" r="2.5" fill="#eab308" className="animate-[ping_1.8s_cubic-bezier(0,0,0.2,1)_infinite]" />

              {/* Steam Waves Rising */}
              <g stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" opacity="0.65" fill="none">
                <path d="M 72 88 Q 66 76 74 64 Q 82 52 74 40" className="animate-[steam_2.2s_ease-in-out_infinite]" />
                <path d="M 85 84 Q 93 72 85 60 Q 77 48 85 36" className="animate-[steam_1.8s_ease-in-out_infinite]" style={{ animationDelay: '0.4s' }} />
                <path d="M 98 88 Q 90 76 98 64 Q 106 52 98 40" className="animate-[steam_2.5s_ease-in-out_infinite]" style={{ animationDelay: '0.8s' }} />
              </g>

              {/* Floating Chef Hat */}
              <g transform="translate(62, 10)">
                <path d="M 18 10 Q 18 2 26 2 Q 34 2 34 10 Q 42 10 42 18 Q 42 26 34 26 L 18 26 Q 10 26 10 18 Q 10 10 18 10 Z" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
                <rect x="14" y="25" width="24" height="5" rx="1.5" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="1" />
                <path d="M 26 8 L 26 22 M 20 12 L 20 22 M 32 12 L 32 22" stroke="#e2e8f0" strokeWidth="1" strokeLinecap="round" />
              </g>
            </svg>
          </div>

          {/* Heading */}
          <div className="mt-3 space-y-1">
            <h2 className="text-xl font-black tracking-tight text-foreground flex items-center justify-center gap-1.5">
              <span>Your Food is Being Prepared!</span>
              <span className="inline-block animate-bounce">👨‍🍳</span>
            </h2>
            <p className="text-xs text-muted-foreground max-w-xs mx-auto leading-relaxed">
              Our chefs are freshly cooking your meal right now. Savor the aroma, hot & delicious food will be served {displayTable.startsWith('Table') ? `at ${displayTable}` : 'to your table'} shortly!
            </p>
          </div>
        </div>

        {/* --- ORDER SUMMARY CARD --- */}
        <div className="p-4 rounded-2xl bg-muted/30 border border-border text-left space-y-3">
          <div className="flex items-center justify-between text-xs font-bold pb-2 border-b border-border/60">
            <span className="text-foreground flex items-center gap-1.5 flex-wrap">
              <UtensilsCrossed className="w-3.5 h-3.5 text-amber-500" />
              <span>Current Order ({totalItemsCount} items)</span>
              {order.items.some(i => (i.batchNumber || 1) > 1) && (
                <span className="text-[10px] font-bold text-purple-700 dark:text-purple-300 bg-purple-500/15 px-1.5 py-0.5 rounded border border-purple-500/20">
                  Round #{order.totalRounds || Math.max(...order.items.map(i => i.batchNumber || 1))}
                </span>
              )}
            </span>
            <span className="text-foreground font-mono text-sm">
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
        </div>

        {/* --- EXPLORE OTHER DISHES / REORDER SECTION --- */}
        <div className="text-left space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-500" />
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
            className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs transition-all flex items-center gap-1 cursor-pointer active:scale-95 shrink-0"
          >
            <span>Review & Order</span>
            <ArrowRight className="w-3 h-3" />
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
          className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs flex items-center gap-1.5 transition-all shadow-md shadow-amber-500/20 cursor-pointer active:scale-95 shrink-0"
        >
          <span>Explore More Dishes</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <style dangerouslySetInnerHTML={{__html: `
        @keyframes steam {
          0% { transform: translateY(0) scaleX(1); opacity: 0; }
          40% { opacity: 0.8; }
          100% { transform: translateY(-22px) scaleX(1.3); opacity: 0; }
        }
      `}} />

    </div>
  );
}
