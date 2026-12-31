'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import {
  Search,
  Sparkles,
  Phone,
  Gift,
  ShoppingCart,
  Plus,
  Minus,
  X,
  XCircle,
  AlertCircle,
  CheckCircle2,
  ReceiptText,
  Utensils,
  UtensilsCrossed,
  Lock,
  ChefHat,
  Clock,
  Flame,
  ArrowRight,
  ShoppingBag,
  Layers,
} from 'lucide-react';
import { trackVisitor, placeOrder } from '@/app/actions';
import { OfflineStorage } from '@/lib/offline/offlineStorage';
import { assertDbPersisted, withDbTimeout } from '@/lib/offline/dbAck';
import type { CustomerPendingOrder } from '@/lib/offline/types';
import FoodCookingScreen, { CookingOrderData, formatTableDisplay } from '@/components/FoodCookingScreen';
import { RESTAURANT_LOGO_BASE64, RESTAURANT_LOGO_URL } from '@/lib/restaurantLogo';

// Low-bandwidth SVG Shimmer Placeholder to avoid Cumulative Layout Shift (CLS)
const shimmer = (w: number, h: number) => `
<svg width="${w}" height="${h}" version="1.1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
  <defs>
    <linearGradient id="g">
      <stop stop-color="#f3f4f6" offset="20%" />
      <stop stop-color="#e5e7eb" offset="50%" />
      <stop stop-color="#f3f4f6" offset="70%" />
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="#f3f4f6" />
  <rect id="r" width="${w}" height="${h}" fill="url(#g)" />
  <animate xlink:href="#r" attributeName="x" from="-${w}" to="${w}" dur="1s" repeatCount="indefinite"  />
</svg>`;

const toBase64 = (str: string) =>
  typeof window === 'undefined'
    ? Buffer.from(str).toString('base64')
    : window.btoa(str);

const shimmerDataUrl = `data:image/svg+xml;base64,${toBase64(shimmer(120, 100))}`;

// Resilient Image Component with graceful fallback for slow/patchy mobile connections
function DishImage({
  src,
  alt,
  priority = false,
  sizes = '110px',
  className = '',
}: {
  src?: string;
  alt: string;
  priority?: boolean;
  sizes?: string;
  className?: string;
}) {
  const [hasError, setHasError] = useState(false);

  if (!src || hasError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-br from-amber-500/10 via-orange-500/10 to-rose-500/10 text-muted-foreground">
        <UtensilsCrossed className="w-6 h-6 text-[#FF5722] opacity-70 mb-1" />
        <span className="text-[10px] font-bold line-clamp-2 text-foreground/80 leading-tight">
          {alt}
        </span>
      </div>
    );
  }

  const isExternalUrl = Boolean(src && /^https?:\/\//i.test(src));

  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      quality={75}
      unoptimized={isExternalUrl}
      priority={priority}
      loading={priority ? undefined : 'lazy'}
      placeholder="blur"
      blurDataURL={shimmerDataUrl}
      onError={() => setHasError(true)}
      className={`object-cover ${className}`}
    />
  );
}

// Psychological price display: shrunken currency symbol to reduce "pain of paying"
function PriceTag({ price, size = 'md' }: { price: number; size?: 'sm' | 'md' | 'lg' }) {
  if (size === 'sm') {
    return (
      <span className="inline-flex items-baseline font-mono tabular-nums">
        <span className="text-[10px] font-medium text-muted-foreground mr-0.5">₹</span>
        <span className="font-extrabold text-xs text-foreground tracking-tight">{price}</span>
      </span>
    );
  }
  if (size === 'lg') {
    return (
      <span className="inline-flex items-baseline font-mono tabular-nums">
        <span className="text-xs font-semibold text-muted-foreground mr-0.5">₹</span>
        <span className="font-black text-xl text-foreground tracking-tight">{price}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-baseline font-mono tabular-nums">
      <span className="text-[11px] font-semibold text-muted-foreground mr-0.5">₹</span>
      <span className="font-black text-[17px] text-foreground tracking-tight">{price}</span>
    </span>
  );
}

export interface FoodieHighlight {
  type: 'offer' | 'limited' | 'special' | 'popular' | 'combo' | 'regular';
  label: string;
  sublabel?: string;
  cardBorderClass: string;
  cardBgClass: string;
  shadowClass: string;
  badgeClass: string;
  imageBadgeClass: string;
  icon: 'gift' | 'clock' | 'sparkles' | 'flame' | 'layers' | null;
}

export function getDishFoodieHighlight(item: any, isOfferActive = true): FoodieHighlight {
  if (!item) {
    return {
      type: 'regular',
      label: '',
      cardBorderClass: 'border-black/[0.06] dark:border-white/[0.08]',
      cardBgClass: 'bg-white dark:bg-[#141416]',
      shadowClass: 'dish-card-shadow hover:dish-card-shadow-hover',
      badgeClass: '',
      imageBadgeClass: '',
      icon: null,
    };
  }

  const isDum = Number(item.id) === 10 || item.name?.trim().toLowerCase() === 'chicken dum biryani';
  const isC65 = Number(item.id) === 11 || item.name?.trim().toLowerCase() === 'chicken 65 biryani';

  // 1. Promotional Opening Offer (Herb Emerald)
  if (isOfferActive && (isDum || isC65)) {
    return {
      type: 'offer',
      label: 'Buy 2 Get 1 Free',
      sublabel: 'Opening Offer',
      cardBorderClass: 'border-emerald-300 dark:border-emerald-500/40 border-l-[4px] border-l-emerald-600',
      cardBgClass: 'bg-gradient-to-r from-emerald-50/70 via-white to-white dark:from-emerald-950/20 dark:via-[#141416] dark:to-[#141416]',
      shadowClass: 'shadow-[0_2px_14px_rgba(16,185,129,0.12)]',
      badgeClass: 'bg-emerald-600 text-white font-black',
      imageBadgeClass: 'bg-emerald-600/95 text-white font-bold',
      icon: 'gift',
    };
  }

  // 2. Limited Batch / Daily Fresh Batch (Smoked Crimson Berry)
  if (item.isLimited) {
    return {
      type: 'limited',
      label: 'Limited Batch',
      sublabel: 'Daily Fresh Batch',
      cardBorderClass: 'border-rose-300 dark:border-rose-500/40 border-l-[4px] border-l-rose-500',
      cardBgClass: 'bg-gradient-to-r from-rose-50/70 via-white to-white dark:from-rose-950/20 dark:via-[#141416] dark:to-[#141416]',
      shadowClass: 'shadow-[0_2px_14px_rgba(244,63,94,0.10)]',
      badgeClass: 'bg-rose-500 text-white font-bold',
      imageBadgeClass: 'bg-rose-500/95 text-white font-bold',
      icon: 'clock',
    };
  }

  // 3. Chef\'s Choice / House Specialty (Golden Saffron Amber)
  if (item.isSpecial) {
    return {
      type: 'special',
      label: "Chef's Choice",
      sublabel: 'Master Recipe',
      cardBorderClass: 'border-amber-300 dark:border-amber-500/40 border-l-[4px] border-l-amber-500',
      cardBgClass: 'bg-gradient-to-r from-amber-50/70 via-white to-white dark:from-amber-950/20 dark:via-[#141416] dark:to-[#141416]',
      shadowClass: 'shadow-[0_2px_14px_rgba(245,158,11,0.12)]',
      badgeClass: 'bg-amber-500 text-white font-bold',
      imageBadgeClass: 'bg-amber-500/95 text-white font-bold',
      icon: 'sparkles',
    };
  }

  // 4. Popular / Bestseller (Smoked Paprika Terracotta)
  if (item.isPopular) {
    return {
      type: 'popular',
      label: 'Bestseller',
      sublabel: 'Most Loved',
      cardBorderClass: 'border-orange-300 dark:border-orange-500/40 border-l-[4px] border-l-orange-500',
      cardBgClass: 'bg-gradient-to-r from-orange-50/70 via-white to-white dark:from-orange-950/20 dark:via-[#141416] dark:to-[#141416]',
      shadowClass: 'shadow-[0_2px_14px_rgba(249,115,22,0.12)]',
      badgeClass: 'bg-gradient-to-r from-[#FF5722] to-[#E63946] text-white font-bold',
      imageBadgeClass: 'bg-[#FF5722]/95 text-white font-bold',
      icon: 'flame',
    };
  }

  // 5. Value Feast / Combo Deal (Royal Azure Indigo)
  if (item.isCombo) {
    return {
      type: 'combo',
      label: 'Value Feast',
      sublabel: 'Combo Meal',
      cardBorderClass: 'border-blue-300 dark:border-blue-500/40 border-l-[4px] border-l-blue-600',
      cardBgClass: 'bg-gradient-to-r from-blue-50/70 via-white to-white dark:from-blue-950/20 dark:via-[#141416] dark:to-[#141416]',
      shadowClass: 'shadow-[0_2px_14px_rgba(37,99,235,0.10)]',
      badgeClass: 'bg-blue-600 text-white font-bold',
      imageBadgeClass: 'bg-blue-600/95 text-white font-bold',
      icon: 'layers',
    };
  }

  // Regular quiet card
  return {
    type: 'regular',
    label: '',
    cardBorderClass: 'border-black/[0.06] dark:border-white/[0.08]',
    cardBgClass: 'bg-white dark:bg-[#141416]',
    shadowClass: 'dish-card-shadow hover:dish-card-shadow-hover',
    badgeClass: '',
    imageBadgeClass: '',
    icon: null,
  };
}

// Clean, sleek, light psychological social proof badging (WITHOUT emojis)
function getSocialBadge(item: any, isOfferActive = true) {
  const highlight = getDishFoodieHighlight(item, isOfferActive);
  if (highlight.type === 'regular') return null;
  return {
    text: highlight.label,
    badgeClass: highlight.imageBadgeClass,
  };
}

// Common Food Typo Dictionary for smart restaurant search correction
const FOOD_TYPO_MAP: Record<string, string[]> = {
  chicken: ['chikn', 'chiken', 'chikin', 'chickn', 'chk', 'chkn', 'chik', 'chick', 'chken', 'chickin'],
  biryani: ['biriyani', 'briyani', 'birani', 'birynai', 'byriani', 'biryany', 'biry', 'biryan'],
  paneer: ['paner', 'panir', 'pneer', 'panneer', 'panner', 'pner'],
  tandoor: ['tandori', 'tanduri', 'tandoori', 'tandur', 'tandoor', 'tandor'],
  manchurian: ['manchurin', 'manchuryan', 'manchuria', 'manchuriya', 'manchur', 'manchuri'],
  kebab: ['kabab', 'kebab', 'kebap', 'kabbab', 'kebabs', 'kababs', 'kabob'],
  noodles: ['nodles', 'noddles', 'noodels', 'nudles', 'noodle', 'nodle', 'nudle'],
  paratha: ['parotha', 'porotta', 'parotta', 'pratha', 'paratha', 'protta', 'parata'],
  roti: ['rotti', 'roty', 'chapati', 'chapatti', 'phulka', 'rotes'],
  chilli: ['chilly', 'chili', 'chill', 'chile', 'chily'],
  masala: ['masla', 'masalla', 'massala', 'msala'],
  mutton: ['muton', 'muttan', 'gosht', 'lamb'],
  fish: ['fsh', 'machli', 'meen', 'fishes'],
  egg: ['anda', 'eggs', 'eg', 'omlet', 'omelette', 'omelet', 'omlette'],
  rice: ['chawal', 'pulao', 'pulav', 'friedrice', 'fried-rice'],
  starter: ['starters', 'strater', 'strtrs', 'snack', 'snacks', 'appetizer', 'staters'],
  gravy: ['gravey', 'curry', 'currie', 'salan', 'sauce', 'gravi'],
  garlic: ['garlik', 'garlick', 'lahsun', 'grlic'],
  butter: ['buttr', 'makhan', 'buter'],
  special: ['spl', 'spcl', 'spcll', 'specail'],
  crispy: ['krispy', 'crisp', 'crunchy', 'crispi'],
  roll: ['rolls', 'rol', 'rols', 'wrap', 'wraps'],
};

// Damerau-Levenshtein edit distance for typo tolerance
function levenshteinDistance(s1: string, s2: string): number {
  const m = s1.length;
  const n = s2.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prevRow = new Array(n + 1).fill(0).map((_, i) => i);
  let currRow = new Array(n + 1).fill(0);

  for (let i = 1; i <= m; i++) {
    currRow[0] = i;
    const c1 = s1.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const c2 = s2.charCodeAt(j - 1);
      const cost = c1 === c2 ? 0 : 1;
      currRow[j] = Math.min(
        currRow[j - 1] + 1,
        prevRow[j] + 1,
        prevRow[j - 1] + cost
      );
    }
    const temp = prevRow;
    prevRow = currRow;
    currRow = temp;
  }
  return prevRow[n];
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function normalizeFoodWord(word: string): string {
  const clean = word.toLowerCase().trim();
  for (const [canonical, variants] of Object.entries(FOOD_TYPO_MAP)) {
    if (canonical === clean || variants.includes(clean)) {
      return canonical;
    }
  }
  return clean;
}

// Typo-tolerant dish matching score (0 to 100)
function scoreDishMatch(item: any, query: string, categoryName: string): { score: number; typoCorrection?: string } {
  const qClean = query.toLowerCase().trim();
  if (!qClean) return { score: 100 };

  const name = (item.name || '').toLowerCase();
  const desc = (item.description || '').toLowerCase();
  const cat = (categoryName || '').toLowerCase();
  const dietary = (item.dietary || '').toLowerCase();

  // 1. Direct substring match (top priority)
  if (name.includes(qClean)) return { score: 100 };
  if (cat.includes(qClean)) return { score: 85 };
  if (desc.includes(qClean)) return { score: 70 };
  if (dietary.includes(qClean)) return { score: 65 };

  // 2. Tokenize query & item words
  const qTokens = tokenize(qClean);
  const nameTokens = tokenize(name);
  const descTokens = tokenize(desc);
  const catTokens = tokenize(cat);
  const allItemTokens = [...nameTokens, ...catTokens, ...descTokens];

  let totalScore = 0;
  let matchesCount = 0;
  let detectedCorrection: string | undefined;

  for (const qTok of qTokens) {
    const normalizedQ = normalizeFoodWord(qTok);
    let bestTokenScore = 0;

    // Check known typo normalization
    if (normalizedQ !== qTok) {
      for (const itemTok of allItemTokens) {
        if (itemTok.includes(normalizedQ) || normalizedQ.includes(itemTok)) {
          bestTokenScore = Math.max(bestTokenScore, nameTokens.includes(itemTok) ? 92 : 75);
          detectedCorrection = normalizedQ;
        }
      }
    }

    // Direct token prefix / inclusion
    for (const itemTok of allItemTokens) {
      if (itemTok === qTok || itemTok === normalizedQ) {
        bestTokenScore = Math.max(bestTokenScore, nameTokens.includes(itemTok) ? 95 : 80);
      } else if (itemTok.startsWith(qTok) || qTok.startsWith(itemTok)) {
        bestTokenScore = Math.max(bestTokenScore, 75);
      } else if (itemTok.includes(qTok)) {
        bestTokenScore = Math.max(bestTokenScore, 65);
      }
    }

    // 3. Fuzzy Levenshtein match for slight typos (e.g., 1-2 character mistakes)
    if (bestTokenScore < 60 && qTok.length >= 3) {
      const maxDistance = qTok.length <= 4 ? 1 : qTok.length <= 7 ? 2 : 3;

      for (const itemTok of allItemTokens) {
        if (Math.abs(itemTok.length - qTok.length) > maxDistance) continue;
        const dist = levenshteinDistance(qTok, itemTok);
        if (dist <= maxDistance) {
          const score = Math.max(45, 80 - dist * 15);
          if (score > bestTokenScore) {
            bestTokenScore = score;
            if (nameTokens.includes(itemTok)) {
              detectedCorrection = itemTok;
            }
          }
        }
      }
    }

    if (bestTokenScore > 0) {
      totalScore += bestTokenScore;
      matchesCount++;
    }
  }

  if (matchesCount > 0 && matchesCount >= Math.ceil(qTokens.length * 0.5)) {
    return { score: totalScore / qTokens.length, typoCorrection: detectedCorrection };
  }

  return { score: 0 };
}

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
  const [cartBounce, setCartBounce] = useState(false);
  const categoryScrollRef = useRef<HTMLDivElement>(null);

  // Cart state
  const searchParams = useSearchParams();
  const _rawUrlTable = searchParams.get('table')?.trim() || '';
  const _rawUrlQr = searchParams.get('qr')?.trim() || '';
  const _isUrlTakeaway = _rawUrlTable.toLowerCase().includes('takeaway');
  const _urlTable = _isUrlTakeaway ? 'Takeaway' : _rawUrlTable;

  const [cart, setCart] = useState<any[]>([]);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [orderType, setOrderType] = useState<'Dine-In' | 'Takeaway'>(
    _isUrlTakeaway || (!_urlTable && !_rawUrlQr) ? 'Takeaway' : 'Dine-In'
  );
  const [tableNumber, setTableNumber] = useState(_urlTable);
  const [customerName, setCustomerName] = useState('');
  const [packForTable, setPackForTable] = useState(Boolean(_urlTable && !_isUrlTakeaway));
  const [tableForParcel, setTableForParcel] = useState(_urlTable && !_isUrlTakeaway ? _urlTable : '');
  const [nameError, setNameError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);

  // Front security sanitizer: strictly allow letters, digits, spaces, dots, hyphens, and apostrophes
  const sanitizeCustomerName = (val: string) => {
    return val.replace(/[^a-zA-Z0-9\s.'-]/g, '').slice(0, 30);
  };

  const handleCustomerNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const sanitized = sanitizeCustomerName(e.target.value);
    setCustomerName(sanitized);
    if (nameError && sanitized.trim().length >= 2) {
      setNameError('');
    }
  };

  // Live Order Tracking state
  const [activeOrderId, setActiveOrderId] = useState<string>('');
  const [activeOrderToken, setActiveOrderToken] = useState<string>('');
  const [activeOrderData, setActiveOrderData] = useState<CookingOrderData | null>(null);
  const [isTrackerOpen, setIsTrackerOpen] = useState(false);
  const [tableQrToken, setTableQrToken] = useState<string>(() => searchParams.get('qr')?.trim() || '');
  const [pollRevision, setPollRevision] = useState<number>(0);

  // Idempotency key per cart session
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [tableFromUrl, setTableFromUrl] = useState(!!_urlTable);
  const [pendingOfflineOrder, setPendingOfflineOrder] = useState<CustomerPendingOrder | null>(null);
  const [pendingRetryError, setPendingRetryError] = useState<string>('');
  const [isRetryingPending, setIsRetryingPending] = useState<boolean>(false);

  const dietaries = ['Veg', 'Non-Veg'];

  // Grand Opening Promotion state
  const isOfferActive = Boolean(settings?.openingOfferEnabled);
  const dumBiryaniCartItem = cart.find(
    (i) => Number(i.id) === 10 || i.name?.trim().toLowerCase() === 'chicken dum biryani'
  );
  const c65BiryaniCartItem = cart.find(
    (i) => Number(i.id) === 11 || i.name?.trim().toLowerCase() === 'chicken 65 biryani'
  );

  const dumBiryaniPaidQty = dumBiryaniCartItem ? Number(dumBiryaniCartItem.quantity) || 0 : 0;
  const c65BiryaniPaidQty = c65BiryaniCartItem ? Number(c65BiryaniCartItem.quantity) || 0 : 0;

  // Independent Buy 2 Get 1 Free: Each dish requires 2 paid plates to earn 1 free plate.
  // 1 Dum + 1 65 yields 0 free plates (no mixing across dishes).
  const dumFreeQty = isOfferActive ? Math.floor(dumBiryaniPaidQty / 2) : 0;
  const c65FreeQty = isOfferActive ? Math.floor(c65BiryaniPaidQty / 2) : 0;
  const freePromoQty = dumFreeQty + c65FreeQty;

  // Derive actual unit prices from cart items (never hardcode)
  const dumBiryaniUnitPrice = dumBiryaniCartItem ? Number(dumBiryaniCartItem.price) || 180 : 180;
  const c65BiryaniUnitPrice = c65BiryaniCartItem ? Number(c65BiryaniCartItem.price) || 200 : 200;
  const promoSavingsAmount = (dumFreeQty * dumBiryaniUnitPrice) + (c65FreeQty * c65BiryaniUnitPrice);

  // Haptic feedback trigger for tactile confirmation on mobile devices
  const triggerHaptic = (duration = 15) => {
    try {
      if (typeof window !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(duration);
      }
    } catch {
      // ignore
    }
  };

  const triggerCartBounce = () => {
    setCartBounce(true);
    setTimeout(() => setCartBounce(false), 350);
  };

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

    // Restore any locally-queued customer order waiting for database confirmation
    OfflineStorage.getCustomerPendingOrders()
      .then((pendingList) => {
        if (pendingList && pendingList.length > 0) {
          setPendingOfflineOrder(pendingList[pendingList.length - 1]);
        }
      })
      .catch(() => {});

    // Restore persistent cart from localStorage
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

    // Restore persistent customer name if previously entered
    try {
      const savedName = localStorage.getItem('shifa_customer_name');
      if (savedName) {
        setCustomerName(sanitizeCustomerName(savedName));
      }
    } catch {
      // ignore
    }

    // Restore and strictly validate active order session from localStorage / URL
    if (typeof window !== 'undefined') {
      const urlTable = searchParams.get('table')?.trim() || '';
      const urlQr = searchParams.get('qr')?.trim() || '';
      const trackParam = searchParams.get('track')?.trim() || '';
      const tokenParam = searchParams.get('token')?.trim() || '';

      if (urlQr && urlTable) {
        setTableQrToken(urlQr);
        try {
          localStorage.setItem('shifa_table_qr_token', JSON.stringify({ table: urlTable, qr: urlQr }));
        } catch {}
      } else if (!urlQr) {
        try {
          const savedQrRaw = localStorage.getItem('shifa_table_qr_token');
          if (savedQrRaw) {
            const parsedQr = JSON.parse(savedQrRaw);
            const cleanSaved = String(parsedQr?.table || '').toLowerCase().replace(/^table\s*/, '').trim();
            const cleanUrl = urlTable.toLowerCase().replace(/^table\s*/, '').trim();
            if (parsedQr?.qr && (!urlTable || (cleanSaved && cleanSaved === cleanUrl))) {
              setTableQrToken(parsedQr.qr);
            }
          }
        } catch {}
      }

      let session: { orderId: string; trackingToken: string; tableNumber: string; qrToken?: string; placedAt: number } | null = null;
      try {
        const raw = localStorage.getItem('shifa_active_order_session');
        if (raw) session = JSON.parse(raw);
      } catch {
        session = null;
      }

      if (urlTable) {
        const isUrlTakeaway = urlTable.toLowerCase().includes('takeaway');
        if (isUrlTakeaway) {
          setOrderType('Takeaway');
          setTableNumber('Takeaway');
        } else {
          setOrderType('Dine-In');
          setTableNumber(urlTable);
        }
        setTableFromUrl(true);

        const cleanSessionTable = String(session?.tableNumber || '').toLowerCase().replace(/^table\s*/, '').trim();
        const cleanUrlTable = urlTable.toLowerCase().replace(/^table\s*/, '').trim();
        if (session && cleanSessionTable && cleanUrlTable && cleanSessionTable !== cleanUrlTable) {
          localStorage.removeItem('shifa_active_order_session');
          localStorage.removeItem('shifa_last_order_id');
          session = null;
          setActiveOrderId('');
          setActiveOrderToken('');
          setActiveOrderData(null);
        } else if (!urlQr && session?.qrToken) {
          setTableQrToken(session.qrToken);
        }
      }

      // Expire session strictly after 1 hour (same-device merge window)
      if (session && session.placedAt && Date.now() - session.placedAt > 60 * 60 * 1000) {
        localStorage.removeItem('shifa_active_order_session');
        localStorage.removeItem('shifa_last_order_id');
        session = null;
        setActiveOrderId('');
        setActiveOrderToken('');
        setActiveOrderData(null);
      }

      if (trackParam) {
        setActiveOrderId(trackParam);
        setActiveOrderToken(tokenParam || session?.trackingToken || '');
        setIsTrackerOpen(true);
      } else if (session) {
        setActiveOrderId(session.orderId);
        setActiveOrderToken(session.trackingToken || '');
        if (session.qrToken && !urlQr) {
          setTableQrToken(session.qrToken);
        }
        if (session.tableNumber && !urlTable) {
          setTableNumber(session.tableNumber);
          if (String(session.tableNumber).toLowerCase().includes('takeaway') || (session as any).orderType === 'Takeaway') {
            setOrderType('Takeaway');
          } else if (session.qrToken) {
            setOrderType('Dine-In');
          }
        }
      }
    }
  }, [searchParams]);

  useEffect(() => {
    if (settings.showPopularDishes === false && activeCategory === 'Popular') {
      setActiveCategory('All');
    }
  }, [settings.showPopularDishes, activeCategory]);

  // Real-time polling for floating status bar & live modal sync
  useEffect(() => {
    if (!activeOrderId) return;
    let isSubscribed = true;
    let isFetching = false;
    let isTerminalStatus = false;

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
            const normStatus = String(ord.status || '').toLowerCase().trim();
            isTerminalStatus = normStatus === 'cancelled' || (normStatus === 'completed' && Boolean(ord.isSettled));
            const completedTime = ord.updatedAt || new Date(ord.createdAt).getTime();
            const elapsed = Date.now() - completedTime;
            if (ord.status === 'Completed' && elapsed > 3 * 60 * 60 * 1000) {
              handleClearOrderSession();
              return;
            }
            setActiveOrderData(ord);
          }
        } else if (res.status === 404 || res.status === 403) {
          if (isSubscribed) {
            handleClearOrderSession();
          }
          return;
        }
      } catch {
        // Silent catch for network resilience on slow connections
      } finally {
        isFetching = false;
      }
    };

    pollStatus();
    const interval = setInterval(() => {
      if (isTerminalStatus) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      pollStatus();
    }, 3000);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        pollStatus();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      isSubscribed = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [activeOrderId, activeOrderToken, pollRevision]);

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

  const isTakeaway = orderType === 'Takeaway';
  const getCartCount = () => cart.reduce((acc, i) => acc + i.quantity, 0);
  const getCartTotal = () => cart.reduce((acc, i) => acc + (i.price * i.quantity), 0);
  const getPackingCharge = () => (isTakeaway && getCartTotal() > 500) ? Math.round((getCartTotal() * 0.05) * 100) / 100 : 0;
  const getCartPayableTotal = () => Math.round((getCartTotal() + getPackingCharge()) * 100) / 100;
  const getCartItemQuantity = (id: number) => cart.find(i => i.id === id)?.quantity || 0;

  const submitCustomerOrderToServer = async (orderData: any, key: string) => {
    let res: any = null;
    let apiFailedWithClientError = false;
    let lastServerErrorMsg = '';

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-device-id': String(orderData.deviceId || ''),
        },
        body: JSON.stringify({ orderData, idempotencyKey: key }),
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      try {
        res = await response.json();
      } catch {
        // non-JSON response
      }
      if (!response.ok) {
        if (response.status >= 400 && response.status < 500) {
          apiFailedWithClientError = true;
          throw new Error(res?.error || 'Invalid order details. Please check your order.');
        }
        lastServerErrorMsg = res?.error || `Server error (${response.status})`;
      }
    } catch (fetchErr: any) {
      if (apiFailedWithClientError) throw fetchErr;
      lastServerErrorMsg = fetchErr?.message || 'Network/API unreachable';
      console.warn('Direct order API failed/timed out, checking server action fallback:', fetchErr);
    }

    if (!apiFailedWithClientError && (!res || !res.success || res.dbPersisted !== true)) {
      try {
        const actionRes = await withDbTimeout(placeOrder(orderData, key), 12000);
        res = actionRes;
      } catch (actionErr: any) {
        throw new Error(actionErr?.message || lastServerErrorMsg || 'Database unavailable');
      }
    }

    assertDbPersisted(res, lastServerErrorMsg || 'Order was not confirmed by the database.');
    return res;
  };

  const finalizeConfirmedCustomerOrder = async (res: any, orderPayload: any, keyUsed: string) => {
    const newOrderId = res.orderId;
    const newToken = res.trackingToken || activeOrderToken || '';
    const isTakeawayOrder = orderPayload.orderType === 'Takeaway';
    const finalTable = orderPayload.tableNumber;
    const packingCharge = Number(orderPayload.packingCharge) || 0;
    const finalTotal = Number(orderPayload.totalAmount) || 0;
    const orderItems = Array.isArray(orderPayload.items) ? orderPayload.items : cart;

    await OfflineStorage.removeCustomerPendingOrder(keyUsed).catch(() => {});
    setPendingOfflineOrder(null);
    setPendingRetryError('');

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
    const resolvedTable = res.order?.tableNumber || finalTable;

    const resolvedQrToken = isTakeawayOrder
      ? undefined
      : (searchParams.get('qr')?.trim() || tableQrToken || undefined);
    const newSession = {
      orderId: newOrderId,
      trackingToken: newToken,
      tableNumber: resolvedTable,
      qrToken: resolvedQrToken,
      tokenNumber: res.order?.tokenNumber || (existingSession ? existingSession.tokenNumber : undefined),
      orderType: isTakeawayOrder ? 'Takeaway' : 'Dine-In',
      placedAt: initialPlacedAt,
      rounds: currentRounds,
    };

    if (typeof window !== 'undefined') {
      localStorage.setItem('shifa_active_order_session', JSON.stringify(newSession));
      localStorage.setItem('shifa_last_order_id', newOrderId);
      if (resolvedTable) {
        localStorage.setItem('shifa_table_number', resolvedTable);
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

    if (res.order) {
      setActiveOrderData(res.order);
    } else if (res.isAddon && activeOrderData) {
      const existingList = (activeOrderData.items || []).map((it: any) => ({ ...it }));
      for (const cItem of orderItems) {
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
        totalAmount: (Number(activeOrderData.totalAmount) || 0) + finalTotal,
      });
    } else {
      setActiveOrderData({
        id: newOrderId,
        tableNumber: resolvedTable,
        tokenNumber: res.order?.tokenNumber,
        orderType: isTakeawayOrder ? 'Takeaway' : 'Dine-In',
        packingCharge,
        status: 'New',
        createdAt: Date.now(),
        items: [...orderItems],
        totalAmount: finalTotal,
      });
    }

    setActiveOrderId(newOrderId);
    if (newToken) setActiveOrderToken(newToken);
    setPollRevision((r) => r + 1);
    setIsTrackerOpen(true);
    handleClearCart();
    setIsCheckoutOpen(false);
    setIdempotencyKey(crypto.randomUUID());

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
  };

  const retryPendingCustomerOrder = async (targetPending?: CustomerPendingOrder | null, isManual = false) => {
    const pending = targetPending || pendingOfflineOrder;
    if (!pending || isRetryingPending || isSubmittingRef.current) return;

    if (isManual) setIsRetryingPending(true);
    try {
      const res = await submitCustomerOrderToServer(pending.orderData, pending.idempotencyKey);
      if (res && res.success && res.dbPersisted === true && res.orderId) {
        await finalizeConfirmedCustomerOrder(res, pending.orderData, pending.idempotencyKey);
      }
    } catch (err: any) {
      const msg = err?.message || 'Still waiting for kitchen database connection...';
      setPendingRetryError(msg);
      const updatedPending: CustomerPendingOrder = {
        ...pending,
        syncAttempts: (pending.syncAttempts || 0) + 1,
        lastError: msg,
      };
      setPendingOfflineOrder(updatedPending);
      await OfflineStorage.saveCustomerPendingOrder(updatedPending).catch(() => {});
    } finally {
      if (isManual) setIsRetryingPending(false);
    }
  };

  // Automatic background retry every 5 seconds while a customer order is pending DB confirmation
  useEffect(() => {
    if (!pendingOfflineOrder) return;
    const retryInterval = setInterval(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        retryPendingCustomerOrder(pendingOfflineOrder, false);
      }
    }, 5000);

    const handleOnlineRetry = () => {
      retryPendingCustomerOrder(pendingOfflineOrder, false);
    };
    window.addEventListener('online', handleOnlineRetry);

    return () => {
      clearInterval(retryInterval);
      window.removeEventListener('online', handleOnlineRetry);
    };
  }, [pendingOfflineOrder]);

  const handlePlaceOrder = async () => {
    if (isSubmitting || isSubmittingRef.current) return;
    if (settings?.acceptOrders === false) {
      alert('Digital ordering is currently paused by the restaurant. Please contact staff.');
      return;
    }
    const isTakeawayOrder = orderType === 'Takeaway';
    if (!isTakeawayOrder && !tableNumber.trim()) {
      alert('Please enter your Table Number.');
      return;
    }

    const cleanCustomerName = sanitizeCustomerName(customerName).trim();
    if (!cleanCustomerName || cleanCustomerName.length < 2) {
      setNameError(isTakeawayOrder
        ? 'Please enter your name (minimum 2 characters) for your takeaway parcel pickup.'
        : 'Please enter your name (minimum 2 characters) so our staff can identify your table and bill.'
      );
      setIsCheckoutOpen(true);
      return;
    }
    setNameError('');
    try {
      localStorage.setItem('shifa_customer_name', cleanCustomerName);
    } catch {}

    if (cart.length === 0) {
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    const deviceId = getOrCreateCustomerDeviceId();
    const isCancelled = activeOrderData?.status === 'Cancelled';
    // Senior Dev Architecture: Never pass existingOrderId of a Dine-In order to a Takeaway order!
    // Takeaway parcels are dedicated tickets routed to the packaging line.
    const effectiveOrderId = isTakeawayOrder ? undefined : (isCancelled ? undefined : (activeOrderId || undefined));

    const linkedDineInTable = (isTakeawayOrder && packForTable && tableForParcel.trim())
      ? tableForParcel.trim().replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '')
      : undefined;

    const finalTable = isTakeawayOrder
      ? (linkedDineInTable ? `Table ${linkedDineInTable} (Parcel)` : 'Takeaway')
      : (tableNumber.trim() || activeOrderData?.tableNumber || '').trim();

    const packingCharge = (isTakeawayOrder && getCartTotal() > 500) ? Math.round((getCartTotal() * 0.05) * 100) / 100 : 0;
    const finalTotal = Math.round((getCartTotal() + packingCharge) * 100) / 100;

    const effectiveQrToken = isTakeawayOrder
      ? undefined
      : (searchParams.get('qr')?.trim() || tableQrToken || undefined);

    if (!isTakeawayOrder && !effectiveQrToken) {
      alert('Please scan the Table QR code to place a Dine-In order, or switch to Takeaway.');
      setIsSubmitting(false);
      isSubmittingRef.current = false;
      return;
    }

    const orderData = {
      orderType: isTakeawayOrder ? 'Takeaway' : 'Dine-In',
      tableNumber: finalTable,
      qrToken: effectiveQrToken,
      linkedTable: linkedDineInTable,
      customerName: cleanCustomerName,
      existingOrderId: effectiveOrderId,
      activeOrderId: effectiveOrderId,
      deviceId,
      items: cart,
      packingCharge,
      totalAmount: finalTotal,
      notes: linkedDineInTable ? `Parcel to pack for Table ${linkedDineInTable}` : undefined,
    };

    try {
      const res = await submitCustomerOrderToServer(orderData, idempotencyKey);
      if (res && res.success && res.dbPersisted === true && res.orderId) {
        await finalizeConfirmedCustomerOrder(res, orderData, idempotencyKey);
      } else {
        throw new Error(res?.error || 'Order could not be confirmed by database.');
      }
    } catch (err: any) {
      const msg = String(err?.message || 'Failed to place order');
      // Only queue locally for server/DB outages or timeouts (do not mask 4xx validation errors)
      const isValidationError =
        msg.includes('Minimum') ||
        msg.includes('minimum') ||
        msg.includes('not currently available') ||
        msg.includes('Too many order') ||
        msg.includes('Invalid') ||
        msg.includes('Customer name');

      if (isValidationError) {
        alert(msg);
      } else {
        // Persist locally so cart/draft is never lost and auto-retries cleanly
        const pendingRecord: CustomerPendingOrder = {
          idempotencyKey,
          orderData,
          createdAt: Date.now(),
          syncAttempts: 1,
          lastError: msg,
        };
        await OfflineStorage.saveCustomerPendingOrder(pendingRecord).catch(() => {});
        setPendingOfflineOrder(pendingRecord);
        setPendingRetryError(msg);
        setIsCheckoutOpen(false);
      }
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const getCategoryName = (id: number) => {
    return categories.find(c => c.id === id)?.name || 'Unknown';
  };

  // Top 10 Popular Dishes on user side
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

  // Smart Typo-Tolerant & Fuzzy Search Engine
  const { filteredItems, detectedTypoCorrection, isTypoResult } = useMemo(() => {
    const available = items.filter((item) => item.status === 'Available');
    const q = query.trim();

    // 1. If no query, normal category & dietary filtering
    if (!q) {
      const res = available.filter((item) => {
        if (activeCategory === 'Popular') {
          if (settings.showPopularDishes === false) return true;
          return popularDishes.some((p) => p.id === item.id);
        }
        if (activeCategory !== 'All' && getCategoryName(item.categoryId) !== activeCategory) return false;
        if (activeDietary !== 'All' && item.dietary !== activeDietary) return false;
        return true;
      });
      return { filteredItems: res, detectedTypoCorrection: null, isTypoResult: false };
    }

    // 2. Score items with smart typo and fuzzy matching
    let hasExactMatches = false;
    let detectedCorrection: string | null = null;

    const scored = available
      .map((item) => {
        // If specific category is selected, prioritize or restrict to it unless "All"
        const catName = getCategoryName(item.categoryId);
        if (activeCategory !== 'All' && activeCategory !== 'Popular' && catName !== activeCategory) {
          return { item, score: 0 };
        }
        if (activeDietary !== 'All' && item.dietary !== activeDietary) {
          return { item, score: 0 };
        }

        const { score, typoCorrection } = scoreDishMatch(item, q, catName);
        if (score >= 90) {
          hasExactMatches = true;
        }
        if (typoCorrection && !detectedCorrection) {
          detectedCorrection = typoCorrection;
        }
        return { item, score };
      })
      .filter((s) => s.score > 35)
      .sort((a, b) => b.score - a.score)
      .map((s) => s.item);

    const isTypo = !hasExactMatches && scored.length > 0 && !!detectedCorrection;

    return {
      filteredItems: scored,
      detectedTypoCorrection: isTypo ? detectedCorrection : null,
      isTypoResult: isTypo,
    };
  }, [items, activeCategory, activeDietary, query, settings.showPopularDishes, popularDishes, categories]);

  const specialItems = useMemo(() => {
    return items.filter(item => item.status === 'Available' && item.isSpecial);
  }, [items]);

  const hasActiveOrder = Boolean(
    activeOrderId &&
    activeOrderData &&
    activeOrderData.status !== 'Cancelled'
  );

  // Directly take hotel / restaurant name from the admin setting
  const brandName = settings?.restaurantName?.trim() || 'FlowPOS';

  const handleCategorySelect = (catName: string, e: React.MouseEvent<HTMLButtonElement>) => {
    triggerHaptic(10);
    setActiveCategory(catName);
    e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  };

  // Quick search recommendation keywords
  const popularKeywords = ['Biryani', 'Chicken', 'Paneer', 'Tandoor', 'Noodles', 'Paratha', 'Rolls'];

  return (
    <div className="w-full bg-[#f9fafb] dark:bg-[#09090b] text-foreground min-h-screen selection:bg-orange-500/20">
      <main className="flex flex-col mx-auto max-w-[440px] min-h-screen relative pb-28">

        {/* Sticky Header & Search Navigation Container */}
        <div className="sticky top-0 z-40 w-full">
          {/* Top Branding Header: Stable, always visible, no up/down jumping */}
          <header className="flex items-center justify-between py-2.5 px-4 bg-white/95 dark:bg-[#141416]/95 backdrop-blur-md border-b border-border/80">
            <Link href="/" className="flex items-center gap-2.5 hover:opacity-85 transition-opacity min-w-0">
              <div className="w-10 h-10 rounded-xl overflow-hidden border border-border/80 shadow-xs bg-white dark:bg-[#18181b] shrink-0 flex items-center justify-center p-0.5">
                <img
                  src={RESTAURANT_LOGO_BASE64 || RESTAURANT_LOGO_URL}
                  alt={brandName}
                  className="w-full h-full object-contain rounded-lg"
                />
              </div>
              <div className="flex flex-col justify-center min-w-0">
                <h1 className="text-[17px] font-black tracking-tight text-foreground leading-tight truncate">
                  {brandName}
                </h1>
                <p className="text-[10px] text-muted-foreground font-semibold tracking-wider uppercase truncate">
                  Digital Menu &amp; Web App
                </p>
              </div>
            </Link>

            <div className="flex items-center gap-2 shrink-0">
              {activeOrderId ? (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(12);
                    setIsTrackerOpen(true);
                  }}
                  className={`flex items-center gap-1.5 border rounded-full text-[11px] font-bold px-3 py-1.5 active:scale-95 transition-all shadow-xs shrink-0 cursor-pointer tap-target-44 ${
                    activeOrderData?.status === 'Cancelled'
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300 animate-pulse'
                  }`}
                  title="View live order status"
                >
                  {activeOrderData?.status === 'Cancelled' ? (
                    <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  ) : (
                    <ChefHat className="w-4 h-4 text-amber-600 dark:text-amber-400" />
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
                  className="flex items-center gap-1.5 bg-muted/70 hover:bg-muted border border-border text-foreground rounded-full text-[11px] font-bold px-3 py-1.5 active:scale-95 transition-all shrink-0 tap-target-44"
                  title="Track order status"
                >
                  <Clock className="w-4 h-4 text-[#FF5722]" />
                  <span>Track</span>
                </Link>
              )}

              <a
                href={`tel:${settings.phone?.replace(/\s+/g, '') || '+919531976493'}`}
                className="flex items-center gap-1.5 bg-gradient-to-r from-[#FF5722] to-[#E63946] text-white rounded-full text-[11px] font-bold px-3.5 py-1.5 hover:opacity-95 active:scale-95 transition-all shadow-xs shadow-orange-500/25 shrink-0 tap-target-44"
              >
                <Phone className="w-3.5 h-3.5 stroke-[2.2]" />
                <span>Call</span>
              </a>
            </div>
          </header>

          {/* Sticky Search & Category Navigation Bar */}
          <div className="bg-[#f9fafb]/95 dark:bg-[#09090b]/95 backdrop-blur-md border-b border-border/80 px-4 pt-3 pb-2.5 shadow-xs transition-all">

          {/* Persistent Search Bar with Instant Clear & Typo Tolerance */}
          <div className="relative w-full mb-2">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#FF5722]" />
            <input
              type="text"
              placeholder="Search dishes (e.g. biryani, chicken, paneer)..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full pl-9.5 pr-8 py-2 bg-white dark:bg-[#141416] border border-border/90 rounded-full text-[13px] text-foreground outline-none focus:border-[#FF5722] focus:ring-2 focus:ring-[#FF5722]/20 transition-all placeholder:text-muted-foreground shadow-2xs"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground cursor-pointer rounded-full"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Quick Dietary Filters (Veg / Non-Veg) & 1-Tap Keywords */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-2 scrollbar-hide -mx-4 px-4 text-[11px]">
            <div className="flex items-center gap-1.5 shrink-0">
              {dietaries.map((diet) => {
                const isSelected = activeDietary === diet;
                return (
                  <button
                    key={diet}
                    type="button"
                    onClick={() => {
                      triggerHaptic(10);
                      setActiveDietary(isSelected ? 'All' : diet);
                    }}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition-all border tap-target-44 flex items-center gap-1 cursor-pointer select-none shrink-0 ${
                      isSelected
                        ? diet === 'Veg'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-rose-600 text-white border-rose-600 shadow-xs'
                        : diet === 'Veg'
                        ? 'border-emerald-200 bg-emerald-50/80 text-emerald-800 dark:border-emerald-800/40 dark:bg-emerald-950/20 dark:text-emerald-300'
                        : 'border-rose-200 bg-rose-50/80 text-rose-800 dark:border-rose-800/40 dark:bg-rose-950/20 dark:text-rose-300'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        diet === 'Veg' ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                    />
                    <span>{diet}</span>
                  </button>
                );
              })}
            </div>

            <div className="w-px h-4 bg-border/80 shrink-0 mx-0.5" />

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-muted-foreground py-0.5 text-[10.5px] font-medium shrink-0">Try:</span>
              {popularKeywords.map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => {
                    triggerHaptic(10);
                    setQuery(kw);
                  }}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-[10.5px] font-medium transition-colors border cursor-pointer ${
                    query.toLowerCase() === kw.toLowerCase()
                      ? 'bg-orange-500/15 border-orange-500/50 text-[#FF5722]'
                      : 'bg-white dark:bg-[#141416] border-border/70 text-muted-foreground hover:text-[#FF5722] hover:border-[#FF5722]/50'
                  }`}
                >
                  {kw}
                </button>
              ))}
            </div>
          </div>

          {/* Typo Correction Feedback Banner */}
          {detectedTypoCorrection && query && (
            <div className="mb-2 px-3 py-1.5 bg-orange-500/10 border border-orange-500/25 rounded-xl flex items-center justify-between gap-2 text-[11px] text-orange-950 dark:text-orange-200">
              <div className="flex items-center gap-1.5 truncate">
                <Sparkles className="w-3.5 h-3.5 text-[#FF5722] shrink-0" />
                <span className="truncate">
                  Showing results for <strong>&ldquo;{detectedTypoCorrection}&rdquo;</strong> (matched from <em>&ldquo;{query}&rdquo;</em>)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-[10px] font-bold text-[#FF5722] hover:underline shrink-0 cursor-pointer"
              >
                Clear
              </button>
            </div>
          )}

          {/* Sticky Horizontal Category Scroll Navigation */}
          <div
            ref={categoryScrollRef}
            className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide snap-x whitespace-nowrap -mx-4 px-4 scroll-smooth"
          >
            <button
              type="button"
              onClick={(e) => handleCategorySelect('All', e)}
              className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold snap-center tap-target-44 transition-all cursor-pointer select-none ${
                activeCategory === 'All'
                  ? 'bg-gradient-to-r from-[#FF5722] to-[#E63946] text-white shadow-xs shadow-orange-500/25 ring-2 ring-orange-500/20 scale-[1.02]'
                  : 'bg-white dark:bg-[#141416] border border-border/90 text-muted-foreground hover:text-foreground hover:bg-muted/40'
              }`}
            >
              All Dishes
            </button>

            {settings.showPopularDishes !== false && popularDishes.length > 0 && (
              <button
                type="button"
                onClick={(e) => handleCategorySelect('Popular', e)}
                className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold snap-center tap-target-44 flex items-center gap-1.5 transition-all cursor-pointer select-none ${
                  activeCategory === 'Popular'
                    ? 'bg-gradient-to-r from-[#FF5722] to-[#E63946] text-white shadow-xs shadow-orange-500/25 ring-2 ring-orange-500/20 scale-[1.02]'
                    : 'bg-amber-500/10 border border-amber-500/40 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20'
                }`}
              >
                <Flame className="w-3.5 h-3.5 fill-current text-amber-500" />
                <span>Popular ({popularDishes.length})</span>
              </button>
            )}

            {categories
              .filter((c) => c.status === 'Active')
              .map((cat) => {
                const isActive = activeCategory === cat.name;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={(e) => handleCategorySelect(cat.name, e)}
                    className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold snap-center tap-target-44 transition-all cursor-pointer select-none ${
                      isActive
                        ? 'bg-gradient-to-r from-[#FF5722] to-[#E63946] text-white shadow-xs shadow-orange-500/25 ring-2 ring-orange-500/20 scale-[1.02]'
                        : 'bg-white dark:bg-[#141416] border border-border/90 text-muted-foreground hover:text-foreground hover:bg-muted/40'
                    }`}
                  >
                    {cat.name}
                  </button>
                );
              })}
          </div>

          {/* Quick status bar showing items count & active filter summary */}
          <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1.5">
            <span>
              Showing <strong className="text-foreground">{filteredItems.length}</strong> items
              {activeCategory !== 'All' ? ` in ${activeCategory}` : ''}
              {activeDietary !== 'All' ? ` (${activeDietary})` : ''}
            </span>
            {(query || activeCategory !== 'All' || activeDietary !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setActiveCategory('All');
                  setActiveDietary('All');
                  setQuery('');
                }}
                className="text-[#FF5722] font-bold hover:underline cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>
        </div>
      </div>

        {/* Grand Opening Celebration Banner */}
        {isOfferActive && (
          <div className="mx-4 mt-3 mb-1 overflow-hidden rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-[#141416] shadow-xs">
            <div className="bg-emerald-700 px-4 py-2 flex items-center gap-2">
              <Gift className="w-4 h-4 text-white shrink-0" />
              <span className="text-[11px] font-black text-white uppercase tracking-widest">Grand Opening Offer</span>
            </div>
            <div className="px-4 py-3 flex items-center gap-3">
              <div className="shrink-0 w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center border border-emerald-200 dark:border-emerald-800/50">
                <Gift className="w-4.5 h-4.5 text-emerald-700 dark:text-emerald-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-black text-[14px] text-foreground leading-tight">
                  Buy 2 Chicken Dum Biryani — Get 1 <span className="text-emerald-700 dark:text-emerald-400">FREE</span>
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                  Add 2 plates and a third is prepared at no charge.
                </p>
              </div>
            </div>
          </div>
        )}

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
                  Order more within 1 hr to add as Round #{(activeOrderData?.totalRounds || 1) + 1}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                setIsTrackerOpen(true);
              }}
              className="text-[10px] font-bold text-amber-900 dark:text-amber-200 bg-amber-500/25 hover:bg-amber-500/35 px-2.5 py-1.5 rounded-lg shrink-0 cursor-pointer active:scale-95 transition-all tap-target-44 flex items-center"
            >
              Status
            </button>
          </div>
        )}

        {/* Digital Ordering Paused Banner */}
        {settings?.acceptOrders === false && (
          <div className="mx-4 mt-3 p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center gap-2.5 shadow-2xs">
            <span className="p-1.5 bg-amber-500/20 text-amber-700 dark:text-amber-300 rounded-xl shrink-0">
              <AlertCircle className="w-4 h-4" />
            </span>
            <div className="text-[11px] leading-tight">
              <span className="font-bold text-amber-800 dark:text-amber-300 block">
                Digital Ordering Paused
              </span>
              <span className="text-muted-foreground block text-[10px] mt-0.5">
                Online/QR ordering is temporarily turned off by staff. You can browse the menu and order directly with a waiter.
              </span>
            </div>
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
              type="button"
              onClick={handleClearOrderSession}
              className="text-[10px] font-bold text-white bg-rose-600 hover:bg-rose-700 px-3 py-1.5 rounded-lg shrink-0 cursor-pointer active:scale-95 transition-all shadow-xs tap-target-44 flex items-center"
            >
              Start New
            </button>
          </div>
        )}

        {/* Main Content Area */}
        <div className="px-4 pt-4">

          {/* Top 10 Popular Dishes Carousel with Direct Add Buttons */}
          {settings.showPopularDishes !== false && popularDishes.length > 0 && !query && activeCategory === 'All' && activeDietary === 'All' && (
            <section className="mb-6">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-1.5">
                  <div className="p-1 rounded-lg bg-orange-500/15 text-[#FF5722]">
                    <Flame className="w-4 h-4 fill-current text-[#FF5722]" />
                  </div>
                  <h2 className="text-[17px] font-black text-foreground tracking-tight">Popular Dishes</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveCategory('Popular')}
                  className="text-xs font-bold text-[#FF5722] hover:underline flex items-center gap-0.5 cursor-pointer tap-target-44"
                >
                  <span>View all</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-hide snap-x -mx-4 px-4">
                {popularDishes.slice(0, 10).map((item) => {
                  const qty = getCartItemQuantity(item.id);
                  const highlight = getDishFoodieHighlight(item, isOfferActive);
                  return (
                    <div
                      key={`popular-${item.id}`}
                      className={`snap-center shrink-0 w-[156px] rounded-2xl border ${
                        highlight.type !== 'regular'
                          ? `${highlight.cardBorderClass} ${highlight.cardBgClass} ${highlight.shadowClass}`
                          : 'border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#141416] dish-card-shadow'
                      } p-2.5 flex flex-col justify-between group`}
                    >
                      {/* Image & Sleek Badges (No Emojis) */}
                      <div
                        onClick={() => setSelectedItem(item)}
                        className="h-[105px] w-full rounded-xl overflow-hidden relative shadow-2xs bg-muted/40 cursor-pointer group-hover:scale-[1.02] transition-transform"
                      >
                        <DishImage src={item.image} alt={item.name} sizes="156px" />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />

                        {/* Reduced Pain-of-Paying Price */}
                        <div className="absolute bottom-1.5 left-2">
                          <p className="text-white font-black text-sm tracking-tight drop-shadow-md font-mono">
                            <span className="text-[10px] font-normal opacity-85 mr-0.5">₹</span>{item.price}
                          </p>
                        </div>

                        {/* Dietary tag */}
                        {settings.showDietary && (
                          <div className="absolute top-2 right-2">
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

                        {/* Foodie Highlight Badge */}
                        {highlight.type !== 'regular' && (
                          <div className="absolute top-1.5 left-1.5">
                            <span className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wider shadow-2xs backdrop-blur-xs ${highlight.imageBadgeClass}`}>
                              {highlight.label}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Title */}
                      <p
                        onClick={() => setSelectedItem(item)}
                        className="font-bold text-[12.5px] leading-tight text-foreground line-clamp-1 mt-2 cursor-pointer group-hover:text-[#FF5722] transition-colors"
                      >
                        {item.name}
                      </p>

                      {/* Direct Add or Stepper CTA */}
                      <div className="mt-2.5">
                        {qty === 0 ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              triggerHaptic(15);
                              addToCart(item);
                              triggerCartBounce();
                            }}
                            className="w-full h-8 min-h-[36px] rounded-xl bg-gradient-to-r from-[#FF5722] to-[#E63946] hover:from-[#f4511e] hover:to-[#d63031] text-white font-extrabold text-[11px] shadow-xs active:scale-95 transition-all flex items-center justify-center gap-1 cursor-pointer tap-target-44"
                            aria-label={`Add ${item.name} to cart`}
                          >
                            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                            <span>ADD</span>
                          </button>
                        ) : (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="w-full h-8 min-h-[36px] rounded-xl bg-gradient-to-r from-[#FF5722] to-[#E63946] text-white shadow-xs flex items-center justify-between px-1 tap-target-44"
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerHaptic(15);
                                removeFromCart(item.id);
                                triggerCartBounce();
                              }}
                              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/20 active:scale-90 transition-transform cursor-pointer"
                              aria-label={`Decrease ${item.name}`}
                            >
                              <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
                            </button>
                            <span className="font-black text-xs font-mono">{qty}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerHaptic(15);
                                addToCart(item);
                                triggerCartBounce();
                              }}
                              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/20 active:scale-90 transition-transform cursor-pointer"
                              aria-label={`Increase ${item.name}`}
                            >
                              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Today's Special Section */}
          {settings.showTodaySpecial && specialItems.length > 0 && !query && activeCategory === 'All' && activeDietary === 'All' && (
            <section className="mb-6">
              <div className="flex items-center gap-1.5 mb-3">
                <div className="p-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  <Sparkles className="w-4 h-4 text-amber-500" />
                </div>
                <h2 className="text-[17px] font-black text-foreground tracking-tight">Today&apos;s Special</h2>
              </div>

              <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-hide snap-x -mx-4 px-4">
                {specialItems.map((item) => {
                  const qty = getCartItemQuantity(item.id);
                  const highlight = getDishFoodieHighlight(item, isOfferActive);
                  return (
                    <div
                      key={`special-${item.id}`}
                      className={`snap-center shrink-0 w-[156px] rounded-2xl border ${
                        highlight.type !== 'regular'
                          ? `${highlight.cardBorderClass} ${highlight.cardBgClass} ${highlight.shadowClass}`
                          : 'border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#141416] dish-card-shadow'
                      } p-2.5 flex flex-col justify-between group`}
                    >
                      <div
                        onClick={() => setSelectedItem(item)}
                        className="h-[105px] w-full rounded-xl overflow-hidden relative shadow-2xs bg-muted/40 cursor-pointer group-hover:scale-[1.02] transition-transform"
                      >
                        <DishImage src={item.image} alt={item.name} sizes="156px" />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />

                        <div className="absolute bottom-1.5 left-2">
                          <p className="text-white font-black text-sm tracking-tight drop-shadow-md font-mono">
                            <span className="text-[10px] font-normal opacity-85 mr-0.5">₹</span>{item.price}
                          </p>
                        </div>

                        {/* Foodie Highlight Badge */}
                        {highlight.type !== 'regular' && (
                          <div className="absolute top-1.5 left-1.5">
                            <span className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wider shadow-2xs backdrop-blur-xs ${highlight.imageBadgeClass}`}>
                              {highlight.label}
                            </span>
                          </div>
                        )}
                      </div>

                      <p
                        onClick={() => setSelectedItem(item)}
                        className="font-bold text-[12.5px] leading-tight text-foreground line-clamp-1 mt-2 cursor-pointer group-hover:text-[#FF5722] transition-colors"
                      >
                        {item.name}
                      </p>

                      <div className="mt-2.5">
                        {qty === 0 ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              triggerHaptic(15);
                              addToCart(item);
                              triggerCartBounce();
                            }}
                            className="w-full h-8 min-h-[36px] rounded-xl bg-gradient-to-r from-[#FF5722] to-[#E63946] hover:from-[#f4511e] hover:to-[#d63031] text-white font-extrabold text-[11px] shadow-xs active:scale-95 transition-all flex items-center justify-center gap-1 cursor-pointer tap-target-44"
                            aria-label={`Add ${item.name} to cart`}
                          >
                            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                            <span>ADD</span>
                          </button>
                        ) : (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="w-full h-8 min-h-[36px] rounded-xl bg-gradient-to-r from-[#FF5722] to-[#E63946] text-white shadow-xs flex items-center justify-between px-1 tap-target-44"
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerHaptic(15);
                                removeFromCart(item.id);
                                triggerCartBounce();
                              }}
                              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/20 active:scale-90 transition-transform cursor-pointer"
                              aria-label={`Decrease ${item.name}`}
                            >
                              <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
                            </button>
                            <span className="font-black text-xs font-mono">{qty}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerHaptic(15);
                                addToCart(item);
                                triggerCartBounce();
                              }}
                              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/20 active:scale-90 transition-transform cursor-pointer"
                              aria-label={`Increase ${item.name}`}
                            >
                              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* All Menu Dish Cards with Direct "Add" Buttons */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[19px] font-black text-foreground tracking-tight">
                {activeCategory === 'All' ? 'Menu' : activeCategory}
              </h2>
              <span className="text-xs text-muted-foreground font-medium">
                Tap card for details
              </span>
            </div>

            <div className="flex flex-col">
              {filteredItems.length === 0 ? (
                <div className="py-8 px-4 text-center bg-white dark:bg-[#141416] rounded-2xl border border-border shadow-xs my-2">
                  <UtensilsCrossed className="w-9 h-9 text-muted-foreground/50 mx-auto mb-2" />
                  <p className="font-bold text-foreground text-sm">
                    {query ? `No dishes found for "${query}"` : 'No dishes found'}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1 max-w-xs mx-auto">
                    {query
                      ? "Check your spelling or explore our popular chef recommendations below:"
                      : "Try selecting a different category or clearing your dietary filter."}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setActiveCategory('All');
                      setActiveDietary('All');
                    }}
                    className="mt-3 px-4 py-2 rounded-xl bg-gradient-to-r from-[#FF5722] to-[#E63946] text-white text-xs font-bold shadow-xs hover:opacity-95 transition-all cursor-pointer tap-target-44 inline-flex items-center gap-1.5"
                  >
                    View All Dishes
                  </button>
                </div>
              ) : (
                filteredItems.map((item) => {
                  const qty = getCartItemQuantity(item.id);
                  const highlight = getDishFoodieHighlight(item, isOfferActive);
                  return (
                    <div
                      key={item.id}
                      className={`group rounded-2xl border ${highlight.cardBorderClass} ${highlight.cardBgClass} ${highlight.shadowClass} transition-all duration-200 p-3.5 mb-3 flex gap-3.5 items-stretch relative`}
                    >
                      {/* Left: Dish Information */}
                      <div
                        className="flex-1 min-w-0 flex flex-col justify-between cursor-pointer select-none"
                        onClick={() => setSelectedItem(item)}
                      >
                        <div>
                          {/* Dietary & Foodie Highlight Badge Row */}
                          <div className="flex items-center flex-wrap gap-1.5 mb-1.5">
                            {/* "Little Word" Foodie Highlight Chip */}
                            {highlight.type !== 'regular' && (
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider shadow-2xs ${highlight.badgeClass}`}>
                                {highlight.icon === 'flame' && <Flame className="w-2.5 h-2.5 fill-current" />}
                                {highlight.icon === 'sparkles' && <Sparkles className="w-2.5 h-2.5" />}
                                {highlight.icon === 'clock' && <Clock className="w-2.5 h-2.5" />}
                                {highlight.icon === 'gift' && <Gift className="w-2.5 h-2.5" />}
                                {highlight.icon === 'layers' && <Layers className="w-2.5 h-2.5" />}
                                <span>{highlight.label}</span>
                              </span>
                            )}

                            {/* Dietary Tag */}
                            {settings.showDietary && (
                              <div className="flex items-center gap-1">
                                <span
                                  className={`w-3.5 h-3.5 rounded-sm flex items-center justify-center border ${
                                    item.dietary === 'Veg' ? 'border-emerald-600' : 'border-rose-600'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      item.dietary === 'Veg' ? 'bg-emerald-600' : 'bg-rose-600'
                                    }`}
                                  />
                                </span>
                                <span
                                  className={`text-[10px] font-bold ${
                                    item.dietary === 'Veg'
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  {item.dietary}
                                </span>
                              </div>
                            )}

                            {highlight.sublabel && (
                              <span className="text-[10px] text-muted-foreground font-medium hidden sm:inline">
                                &bull; {highlight.sublabel}
                              </span>
                            )}
                          </div>

                          {/* Dish Name */}
                          <h3 className="font-bold text-[15px] text-foreground leading-snug line-clamp-2 group-hover:text-[#FF5722] transition-colors">
                            {item.name}
                          </h3>

                          {/* Reduced Pain-of-Paying Price Typography */}
                          <div className="mt-1.5">
                            <PriceTag price={item.price} size="md" />
                          </div>

                          {/* Description */}
                          {item.description && (
                            <p className="text-[12px] text-muted-foreground mt-1.5 line-clamp-2 leading-relaxed">
                              {item.description}
                            </p>
                          )}
                        </div>

                        {/* Subtle Info Prompt */}
                        <div className="mt-2.5 pt-2 border-t border-border/40 flex items-center gap-1 text-[11px] text-muted-foreground/80 font-medium">
                          <span>View recipe &amp; details</span>
                          <ArrowRight className="w-3 h-3 text-muted-foreground/60" />
                        </div>
                      </div>

                      {/* Right: Fixed Aspect Ratio Image & Direct "Add" CTA */}
                      <div className="flex flex-col items-center justify-between shrink-0 w-[110px]">
                        {/* Image Container with Sleek Foodie Badge Overlay */}
                        <div
                          onClick={() => setSelectedItem(item)}
                          className="w-[110px] h-[92px] relative rounded-xl overflow-hidden bg-slate-100 dark:bg-zinc-800 shadow-2xs cursor-pointer group-hover:scale-[1.02] transition-transform"
                        >
                          <DishImage src={item.image} alt={item.name} sizes="110px" />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent pointer-events-none" />

                          {highlight.type !== 'regular' && (
                            <div className="absolute top-1 left-1 right-1 flex justify-start pointer-events-none">
                              <span
                                className={`px-1.5 py-0.5 rounded-full text-[7.5px] font-black uppercase tracking-wider shadow-2xs backdrop-blur-xs truncate ${highlight.imageBadgeClass}`}
                              >
                                {highlight.label}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Direct Add or Stepper CTA Button */}
                        <div className="w-full mt-2 -mb-0.5">
                          {qty === 0 ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerHaptic(15);
                                addToCart(item);
                                triggerCartBounce();
                              }}
                              className="w-full h-10 min-h-[44px] rounded-xl bg-gradient-to-r from-[#FF5722] to-[#E63946] hover:from-[#f4511e] hover:to-[#d63031] text-white font-extrabold text-xs shadow-xs hover:shadow-md active:scale-95 transition-all flex items-center justify-center gap-1 cursor-pointer tap-target-44 select-none"
                              aria-label={`Add ${item.name} to cart`}
                            >
                              <Plus className="w-4 h-4 stroke-[2.5]" />
                              <span>ADD</span>
                            </button>
                          ) : (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="w-full h-10 min-h-[44px] rounded-xl bg-gradient-to-r from-[#FF5722] to-[#E63946] text-white shadow-xs flex items-center justify-between px-1.5 tap-target-44 select-none"
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  triggerHaptic(15);
                                  removeFromCart(item.id);
                                  triggerCartBounce();
                                }}
                                className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white/20 active:scale-90 transition-transform cursor-pointer tap-target-44"
                                aria-label={`Decrease ${item.name}`}
                              >
                                <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
                              </button>
                              <span className="font-black text-xs font-mono px-1">
                                {qty}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  triggerHaptic(15);
                                  addToCart(item);
                                  triggerCartBounce();
                                }}
                                className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white/20 active:scale-90 transition-transform cursor-pointer tap-target-44"
                                aria-label={`Increase ${item.name}`}
                              >
                                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Restaurant Footer Information */}
          <footer className="mt-8 mb-4 pt-6 pb-6 px-5 bg-white dark:bg-[#141416] border border-border/80 rounded-2xl dish-card-shadow text-center">
            <h2 className="text-xl font-black text-foreground tracking-tight">
              {brandName}
            </h2>
            <p className="text-xs font-semibold text-muted-foreground mt-4">Address</p>
            <p className="text-sm leading-snug mt-1 text-foreground/90">
              {settings.address || 'Bathu Basti, Garacharma, Sri Vijaya Puram, South Andaman'}
            </p>
            <p className="text-xs font-semibold text-muted-foreground mt-3">Phone</p>
            <p className="text-sm mt-1 text-foreground font-mono">
              {settings.phone || '+91 9531976493'}
            </p>

            <div className="grid grid-cols-3 gap-2 mt-5">
              <a
                href={`tel:${settings.phone || '+919531976493'}`}
                className="border border-[#FF5722] text-[#FF5722] flex items-center justify-center rounded-xl py-2.5 text-xs font-bold hover:bg-orange-500/10 transition-colors tap-target-44"
              >
                Call
              </a>
              <a
                href={`https://wa.me/${(settings.phone || '9531976493').replace(/\D/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="border border-[#FF5722] text-[#FF5722] flex items-center justify-center rounded-xl py-2.5 text-xs font-bold hover:bg-orange-500/10 transition-colors tap-target-44"
              >
                WhatsApp
              </a>
              <a
                href={
                  settings.mapUrl ||
                  `https://maps.google.com/?q=${encodeURIComponent(
                    settings.address || 'Bathu Basti, Garacharma, Sri Vijaya Puram, South Andaman'
                  )}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="border border-[#FF5722] text-[#FF5722] flex items-center justify-center rounded-xl py-2.5 text-xs font-bold hover:bg-orange-500/10 transition-colors tap-target-44"
              >
                Directions
              </a>
            </div>

            <div className="pt-4 mt-5 border-t border-border/60 text-center">
              <p className="text-[11px] text-muted-foreground">
                Designed &amp; Developed by{' '}
                <a
                  href="https://mohidul-hq.me/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-foreground hover:text-[#FF5722] transition-colors underline underline-offset-2"
                >
                  Mohidul
                </a>
              </p>
            </div>
          </footer>
        </div>

        {/* Detailed Dish Bottom Sheet Modal */}
        {selectedItem && (
          <div className="fixed inset-0 z-50 flex flex-col items-center justify-end pointer-events-none">
            <div
              className="absolute inset-0 bg-black/60 backdrop-blur-xs pointer-events-auto transition-opacity"
              onClick={() => setSelectedItem(null)}
            />
            <div className="relative w-full max-w-[440px] bg-white dark:bg-[#141416] border-t border-border rounded-t-[2rem] p-5 pb-8 shadow-[0_-12px_35px_rgba(0,0,0,0.25)] pointer-events-auto animate-[slideUp_0.25s_ease-out]">
              <div className="h-1.5 w-12 bg-border rounded-full mx-auto mb-4" />

              {/* Large Image View */}
              <div className="h-[180px] w-full rounded-2xl overflow-hidden relative shadow-sm bg-muted/40">
                <DishImage src={selectedItem.image} alt={selectedItem.name} sizes="440px" priority />
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent pointer-events-none" />

                {(() => {
                  const modalHighlight = getDishFoodieHighlight(selectedItem, isOfferActive);
                  if (modalHighlight.type === 'regular') return null;
                  return (
                    <div className="absolute top-3 left-3">
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider shadow-md backdrop-blur-xs ${modalHighlight.imageBadgeClass}`}
                      >
                        {modalHighlight.icon === 'flame' && <Flame className="w-3 h-3 fill-current" />}
                        {modalHighlight.icon === 'sparkles' && <Sparkles className="w-3 h-3" />}
                        {modalHighlight.icon === 'clock' && <Clock className="w-3 h-3" />}
                        {modalHighlight.icon === 'gift' && <Gift className="w-3 h-3" />}
                        {modalHighlight.icon === 'layers' && <Layers className="w-3 h-3" />}
                        <span>{modalHighlight.label}</span>
                      </span>
                    </div>
                  );
                })()}
              </div>

              {/* Header Info */}
              <div className="flex justify-between items-start mt-4 gap-3">
                <div>
                  <h2 className="text-[20px] font-black text-foreground leading-tight">
                    {selectedItem.name}
                  </h2>
                  {(() => {
                    const modalHighlight = getDishFoodieHighlight(selectedItem, isOfferActive);
                    if (modalHighlight.type === 'regular' || !modalHighlight.sublabel) return null;
                    return (
                      <p className="text-[11px] font-bold text-muted-foreground mt-0.5">
                        {modalHighlight.sublabel}
                      </p>
                    );
                  })()}
                  {settings.showDietary && (
                    <div className="mt-1 flex items-center gap-1.5">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          selectedItem.dietary === 'Veg' ? 'bg-emerald-500' : 'bg-rose-500'
                        }`}
                      />
                      <p
                        className={`text-xs font-bold ${
                          selectedItem.dietary === 'Veg'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {selectedItem.dietary}
                      </p>
                    </div>
                  )}
                </div>

                <div className="shrink-0 text-right">
                  <PriceTag price={selectedItem.price} size="lg" />
                </div>
              </div>

              <p className="text-[14px] text-muted-foreground mt-3 leading-relaxed">
                {selectedItem.description || 'Prepared fresh with high quality ingredients and authentic house seasoning.'}
              </p>

              {/* Add to Cart Actions */}
              {settings.acceptOrders && (
                <div className="mt-6 flex flex-col gap-3">
                  {getCartItemQuantity(selectedItem.id) > 0 ? (
                    <>
                      <div className="w-full flex items-center justify-between bg-muted/50 rounded-2xl p-2 border border-border">
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic(15);
                            removeFromCart(selectedItem.id);
                            triggerCartBounce();
                          }}
                          className="w-12 h-12 flex items-center justify-center bg-white dark:bg-[#1f1f23] rounded-xl shadow-xs active:scale-95 transition-transform tap-target-44 cursor-pointer"
                        >
                          <Minus className="w-5 h-5" />
                        </button>
                        <span className="font-black text-lg font-mono">
                          {getCartItemQuantity(selectedItem.id)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic(15);
                            addToCart(selectedItem);
                            triggerCartBounce();
                          }}
                          className="w-12 h-12 flex items-center justify-center bg-gradient-to-r from-[#FF5722] to-[#E63946] text-white rounded-xl shadow-xs active:scale-95 transition-transform tap-target-44 cursor-pointer"
                        >
                          <Plus className="w-5 h-5 stroke-[2.5]" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(15);
                          setSelectedItem(null);
                          setIsCheckoutOpen(true);
                        }}
                        className="w-full bg-gradient-to-r from-[#FF5722] to-[#E63946] hover:from-[#f4511e] hover:to-[#d63031] text-white font-black text-[15px] rounded-xl py-4 shadow-md shadow-orange-500/30 hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer tap-target-44"
                      >
                        <span>Checkout ({getCartCount()} items)</span>
                        <ShoppingCart className="w-5 h-5" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(15);
                        addToCart(selectedItem);
                        triggerCartBounce();
                      }}
                      className="w-full bg-gradient-to-r from-[#FF5722] to-[#E63946] hover:from-[#f4511e] hover:to-[#d63031] text-white font-black text-[15px] rounded-xl py-4 shadow-md shadow-orange-500/30 hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer tap-target-44"
                    >
                      <ShoppingCart className="w-5 h-5" />
                      <span>Add to Cart &bull; ₹{selectedItem.price}</span>
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                className="w-full text-center text-xs font-bold bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground border border-border mt-3 py-3 rounded-xl transition-all cursor-pointer tap-target-44"
              >
                Continue Browsing
              </button>
            </div>
          </div>
        )}

        {/* Floating Sticky Cart Bar in Appetite Colors */}
        {settings.acceptOrders && cart.length > 0 && !isCheckoutOpen && !isTrackerOpen && (
          <div className="fixed bottom-3 left-0 right-0 z-40 px-3 flex justify-center pointer-events-none animate-cart-pop">
            <div className="w-full max-w-[420px] pointer-events-auto">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setIsCheckoutOpen(true);
                }}
                className="w-full bg-gradient-to-r from-[#FF5722] to-[#E63946] hover:from-[#f4511e] hover:to-[#d63031] text-white flex items-center justify-between rounded-2xl p-3.5 shadow-[0_12px_28px_rgba(230,57,70,0.38)] active:scale-[0.98] transition-all cursor-pointer min-h-[58px] tap-target-44"
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center font-black font-mono text-sm shrink-0 shadow-inner ${
                      cartBounce ? 'animate-badge-bounce' : ''
                    }`}
                  >
                    {getCartCount()}
                  </div>
                  <div className="text-left">
                    <p className="text-[11px] font-medium opacity-90 uppercase tracking-wider leading-none">
                      {hasActiveOrder ? 'Add-on Total' : `${getCartCount()} ${getCartCount() === 1 ? 'Item' : 'Items'}`}
                    </p>
                    <p className="font-black text-lg font-mono tracking-tight leading-snug mt-0.5">
                      <span className="text-xs font-normal opacity-85 mr-0.5">₹</span>{getCartTotal()}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 font-black text-xs uppercase tracking-wider bg-white/20 hover:bg-white/25 px-4 py-2.5 rounded-xl shadow-xs transition-colors">
                  <span>{hasActiveOrder ? 'Add to Bill' : 'Checkout'}</span>
                  <ArrowRight className="w-4 h-4" />
                </div>
              </button>
            </div>
          </div>
        )}

        {/* Frictionless Checkout Sheet */}
        {isCheckoutOpen && (
          <div className="fixed inset-0 z-50 flex flex-col bg-black/60 backdrop-blur-xs animate-[slideUp_0.2s_ease-out]">
            <div className="flex-1 flex flex-col w-full max-w-[440px] mx-auto bg-[#f9fafb] dark:bg-[#09090b] shadow-2xl overflow-hidden relative">
              <header className="flex items-center justify-between p-4 border-b border-border bg-white dark:bg-[#141416] sticky top-0 z-10">
                <div className="flex items-center gap-2.5">
                  <div className="bg-orange-500/15 p-2 rounded-xl text-[#FF5722]">
                    <ReceiptText className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <div>
                    <h2 className="text-lg font-black tracking-tight text-foreground leading-tight">
                      {hasActiveOrder ? 'Add to Running Bill' : 'Order Summary'}
                    </h2>
                    <p className="text-[11px] text-muted-foreground font-medium">
                      {cart.length} {cart.length === 1 ? 'dish' : 'dishes'} selected
                    </p>
                  </div>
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
                      className="px-2.5 py-1.5 text-xs font-bold text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer tap-target-44 flex items-center"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsCheckoutOpen(false)}
                    className="p-2 bg-muted hover:bg-muted/80 transition-colors rounded-full text-foreground cursor-pointer tap-target-44 flex items-center justify-center"
                    aria-label="Close checkout"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </header>

              <div className="flex-1 overflow-y-auto p-4 pb-28">

                {/* Active Running Bill Info Banner */}
                {hasActiveOrder && (
                  <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 mb-4 flex items-start gap-3">
                    <div className="p-2 bg-amber-500/20 text-amber-700 dark:text-amber-300 rounded-xl shrink-0 mt-0.5">
                      <ChefHat className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-black text-xs text-amber-800 dark:text-amber-300">
                          Adding to Running Bill
                        </span>
                        <span className="text-[10px] font-mono bg-amber-500/20 text-amber-800 dark:text-amber-200 px-1.5 py-0.5 rounded font-bold">
                          ORD: {activeOrderId.slice(0, 14)}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
                        Previous items are safely recorded in the kitchen. These items will be appended into Round #{(activeOrderData?.totalRounds || 1) + 1}.
                      </p>
                      <div className="mt-2 text-xs font-semibold text-foreground flex items-center justify-between pt-1.5 border-t border-amber-500/20">
                        <span className="text-muted-foreground">Previous: ₹{activeOrderData?.totalAmount}</span>
                        <span className="font-black text-emerald-600 dark:text-emerald-400 font-mono">
                          Combined: ₹{(Number(activeOrderData?.totalAmount) || 0) + getCartTotal()}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Grand Opening Promo Banner inside Checkout */}
                {freePromoQty > 0 && (
                  <div className="border border-emerald-200 dark:border-emerald-800/60 rounded-xl overflow-hidden mb-3">
                    <div className="bg-emerald-700 px-3 py-1.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Gift className="w-3.5 h-3.5 text-white shrink-0" />
                        <span className="text-[11px] font-black text-white uppercase tracking-widest">Grand Opening Offer Applied</span>
                      </div>
                      <span className="text-[11px] font-black text-emerald-100 font-mono bg-emerald-800/50 px-2 py-0.5 rounded">
                        SAVE ₹{promoSavingsAmount}
                      </span>
                    </div>
                    <div className="bg-emerald-50 dark:bg-emerald-950/20 px-3 py-2.5">
                      <p className="text-[12px] text-emerald-800 dark:text-emerald-300 font-semibold leading-snug">
                        {dumFreeQty > 0 && c65FreeQty > 0 ? (
                          <>
                            You get <strong className="font-black">+{dumFreeQty} FREE</strong> Chicken Dum Biryani and <strong className="font-black">+{c65FreeQty} FREE</strong> Chicken 65 Biryani!
                          </>
                        ) : dumFreeQty > 0 ? (
                          <>
                            You get <strong className="font-black">+{dumFreeQty} FREE</strong> {dumFreeQty === 1 ? 'plate' : 'plates'} of Chicken Dum Biryani.{' '}
                            Total <strong className="font-black">{dumBiryaniPaidQty + dumFreeQty} plates</strong> for the price of {dumBiryaniPaidQty}.
                          </>
                        ) : (
                          <>
                            You get <strong className="font-black">+{c65FreeQty} FREE</strong> {c65FreeQty === 1 ? 'plate' : 'plates'} of Chicken 65 Biryani.{' '}
                            Total <strong className="font-black">{c65BiryaniPaidQty + c65FreeQty} plates</strong> for the price of {c65BiryaniPaidQty}.
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                )}

                {/* Upsell nudge when odd number of Chicken Dum Biryani */}
                {isOfferActive && dumBiryaniPaidQty > 0 && dumBiryaniPaidQty % 2 === 1 && (
                  <div className="border border-orange-200 dark:border-orange-800/40 bg-orange-50 dark:bg-orange-950/20 rounded-xl p-3 mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-5 h-5 rounded-full bg-orange-100 dark:bg-orange-900/40 border border-orange-300 dark:border-orange-700 flex items-center justify-center shrink-0">
                        <Plus className="w-3 h-3 text-orange-600 dark:text-orange-400 stroke-[2.5]" />
                      </div>
                      <p className="text-xs text-foreground font-medium leading-tight">
                        Add <strong>1 more</strong> Chicken Dum Biryani to get <strong>1 FREE</strong> plate
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const bItem = items.find((i: any) => Number(i.id) === 10 || i.name?.trim().toLowerCase() === 'chicken dum biryani') || dumBiryaniCartItem;
                        if (bItem) addToCart(bItem);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shrink-0 cursor-pointer shadow-2xs active:scale-95 transition-all"
                    >
                      + Add 1
                    </button>
                  </div>
                )}

                {/* Upsell nudge when odd number of Chicken 65 Biryani */}
                {isOfferActive && c65BiryaniPaidQty > 0 && c65BiryaniPaidQty % 2 === 1 && (
                  <div className="border border-orange-200 dark:border-orange-800/40 bg-orange-50 dark:bg-orange-950/20 rounded-xl p-3 mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-5 h-5 rounded-full bg-orange-100 dark:bg-orange-900/40 border border-orange-300 dark:border-orange-700 flex items-center justify-center shrink-0">
                        <Plus className="w-3 h-3 text-orange-600 dark:text-orange-400 stroke-[2.5]" />
                      </div>
                      <p className="text-xs text-foreground font-medium leading-tight">
                        Add <strong>1 more</strong> Chicken 65 Biryani to get <strong>1 FREE</strong> plate
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const bItem = items.find((i: any) => Number(i.id) === 11 || i.name?.trim().toLowerCase() === 'chicken 65 biryani') || c65BiryaniCartItem;
                        if (bItem) addToCart(bItem);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shrink-0 cursor-pointer shadow-2xs active:scale-95 transition-all"
                    >
                      + Add 1
                    </button>
                  </div>
                )}

                {/* Selected Dishes Stepper List */}
                <div className="bg-white dark:bg-[#141416] border border-border/80 rounded-2xl p-1 dish-card-shadow mb-4">
                  {cart.map((item, idx) => (
                    <div
                      key={item.id}
                      className={`flex justify-between items-center p-3.5 ${
                        idx !== cart.length - 1 ? 'border-b border-border/60 border-dashed' : ''
                      }`}
                    >
                      <div className="flex-1 min-w-0 pr-3">
                        <p className="font-bold text-[14px] text-foreground leading-tight truncate">
                          {item.name}
                        </p>
                        <p className="text-muted-foreground font-medium mt-0.5 text-[12px]">
                          ₹{item.price} &times; {item.quantity} ={' '}
                          <span className="text-foreground font-black font-mono">
                            ₹{item.price * item.quantity}
                          </span>
                        </p>
                      </div>

                      {/* Stepper with tap target min 44px */}
                      <div className="flex items-center gap-2 bg-muted/60 rounded-xl p-1 border border-border/70">
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic(15);
                            removeFromCart(item.id);
                          }}
                          className="w-8 h-8 flex items-center justify-center bg-white dark:bg-[#1f1f23] rounded-lg text-muted-foreground shadow-2xs active:scale-95 cursor-pointer tap-target-44"
                          aria-label={`Decrease ${item.name}`}
                        >
                          <Minus className="w-3.5 h-3.5 stroke-[2.2]" />
                        </button>
                        <span className="font-black text-[13px] min-w-[18px] text-center font-mono text-foreground">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic(15);
                            addToCart(item);
                          }}
                          className="w-8 h-8 flex items-center justify-center bg-white dark:bg-[#1f1f23] rounded-lg text-[#FF5722] shadow-2xs active:scale-95 cursor-pointer tap-target-44"
                          aria-label={`Increase ${item.name}`}
                        >
                          <Plus className="w-3.5 h-3.5 stroke-[2.2]" />
                        </button>
                      </div>
                    </div>
                  ))}

                  {/* Free Promotional Plate Display in Cart */}
                  {dumFreeQty > 0 && (
                    <div className="flex justify-between items-center p-3.5 bg-emerald-50 dark:bg-emerald-950/20 border-t border-emerald-200/60 dark:border-emerald-800/40 border-dashed">
                      <div className="flex-1 min-w-0 pr-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-bold text-[14px] text-emerald-700 dark:text-emerald-400 leading-tight">
                            Chicken Dum Biryani
                          </p>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-emerald-700 text-white uppercase tracking-wider">
                            FREE
                          </span>
                        </div>
                        <p className="text-muted-foreground font-medium mt-0.5 text-[12px]">
                          Grand Opening Gift &times; {dumFreeQty}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-xs line-through text-muted-foreground/70 mr-1.5 font-mono">₹{dumFreeQty * dumBiryaniUnitPrice}</span>
                        <span className="text-sm font-black text-emerald-600 dark:text-emerald-400 font-mono">₹0</span>
                      </div>
                    </div>
                  )}

                  {c65FreeQty > 0 && (
                    <div className="flex justify-between items-center p-3.5 bg-emerald-50 dark:bg-emerald-950/20 border-t border-emerald-200/60 dark:border-emerald-800/40 border-dashed">
                      <div className="flex-1 min-w-0 pr-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-bold text-[14px] text-emerald-700 dark:text-emerald-400 leading-tight">
                            Chicken 65 Biryani
                          </p>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-emerald-700 text-white uppercase tracking-wider">
                            FREE
                          </span>
                        </div>
                        <p className="text-muted-foreground font-medium mt-0.5 text-[12px]">
                          Grand Opening Gift &times; {c65FreeQty}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-xs line-through text-muted-foreground/70 mr-1.5 font-mono">₹{c65FreeQty * c65BiryaniUnitPrice}</span>
                        <span className="text-sm font-black text-emerald-600 dark:text-emerald-400 font-mono">₹0</span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Order Type Selector: Dine-In vs Takeaway */}
                <div className="bg-[#f3f4f6] dark:bg-[#18181b] p-1.5 rounded-2xl flex items-center mb-4 border border-border/70">
                  <button
                    type="button"
                    onClick={() => {
                      setOrderType('Dine-In');
                      if (tableNumber === 'Takeaway') {
                        setTableNumber(_urlTable && !_isUrlTakeaway ? _urlTable : '');
                      }
                      if (_isUrlTakeaway) {
                        setTableFromUrl(false);
                      }
                    }}
                    className={`flex-1 py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 transition-all cursor-pointer tap-target-44 ${
                      orderType === 'Dine-In'
                        ? 'bg-white dark:bg-[#27272a] text-foreground shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Utensils className="w-3.5 h-3.5 text-[#FF5722]" />
                    <span>Dine-In (Table)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setOrderType('Takeaway');
                      setTableNumber('Takeaway');
                    }}
                    className={`flex-1 py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 transition-all cursor-pointer tap-target-44 ${
                      orderType === 'Takeaway'
                        ? 'bg-white dark:bg-[#27272a] text-foreground shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <ShoppingBag className="w-3.5 h-3.5 text-[#FF5722]" />
                    <span>Takeaway (Parcel)</span>
                  </button>
                </div>

                {/* Takeaway Parcel Charge Policy & Table-Link Notice */}
                {orderType === 'Takeaway' && (
                  <div className="space-y-2 mb-4">
                    <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-800 dark:text-emerald-300 text-xs font-semibold">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0"></span>
                      <span>
                        {getCartTotal() <= 500
                          ? 'Free parcel packing on orders ≤ ₹500 (5% applies above ₹500)'
                          : 'Takeaway parcel packing: 5% applied on orders > ₹500'}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl border border-border/80 bg-white dark:bg-[#141416] dish-card-shadow">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={packForTable}
                          onChange={(e) => {
                            setPackForTable(e.target.checked);
                            if (e.target.checked && !tableForParcel) {
                              setTableForParcel(_urlTable && !_isUrlTakeaway ? _urlTable : (tableNumber !== 'Takeaway' ? tableNumber : ''));
                            }
                          }}
                          className="w-4 h-4 rounded text-[#FF5722] accent-[#FF5722] cursor-pointer"
                        />
                        <span className="text-xs font-bold text-foreground">
                          Dining in? Deliver parcel to my table
                        </span>
                      </label>
                      {packForTable && (
                        <div className="mt-2.5 pt-2 border-t border-border/60 flex items-center gap-2 animate-in fade-in">
                          <label className="text-[11px] font-bold text-muted-foreground whitespace-nowrap">
                            Table No:
                          </label>
                          <input
                            type="text"
                            value={tableForParcel}
                            onChange={(e) => setTableForParcel(e.target.value)}
                            placeholder="e.g. 4"
                            className="flex-1 bg-[#f9fafb] dark:bg-[#09090b] border border-border rounded-lg px-2.5 py-1 text-xs font-bold text-foreground outline-none focus:border-[#FF5722]"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Table Identification (Dine-In Only) & Guest Name */}
                <div className="bg-white dark:bg-[#141416] border border-border/80 rounded-2xl p-4 dish-card-shadow mb-4">
                  {orderType === 'Dine-In' && (
                    <div className="mb-3">
                      <label className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider mb-2 text-foreground">
                        <Utensils className="w-4 h-4 text-[#FF5722]" />
                        <span>Table Number</span>
                        <span className="text-rose-500">*</span>
                        {tableFromUrl && (
                          <span className="ml-auto flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                            <Lock className="w-2.5 h-2.5" /> QR Code Scanned
                          </span>
                        )}
                      </label>

                      <input
                        type="text"
                        value={tableNumber}
                        onChange={(e) => {
                          setTableNumber(e.target.value);
                          setTableFromUrl(false);
                        }}
                        placeholder="e.g. Table 4"
                        readOnly={tableFromUrl}
                        className={`w-full bg-[#f9fafb] dark:bg-[#09090b] border rounded-xl px-4 py-3 outline-none transition-all font-bold text-[15px] ${
                          tableFromUrl
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 cursor-default'
                            : 'text-foreground border-border focus:border-[#FF5722] focus:ring-2 focus:ring-[#FF5722]/20'
                        }`}
                      />
                      {!(searchParams.get('qr')?.trim() || tableQrToken) && (
                        <p className="mt-2 text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
                          Dine-In orders require scanning the Table QR code (from Admin → Table QRs → Test/Scan). Without a Table QR scan, please switch to <strong>Takeaway</strong> above.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Guest Name */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-bold text-foreground flex items-center gap-1">
                        <span>Your Name</span>
                        <span className="text-red-500 font-bold">*</span>
                        <span className="text-[10px] text-muted-foreground font-normal">
                          {orderType === 'Takeaway' ? '(For parcel pickup callout)' : '(Required for table bill & staff identification)'}
                        </span>
                      </label>
                      <span className={`text-[10px] font-mono ${customerName.length >= 28 ? 'text-amber-500 font-bold' : 'text-muted-foreground'}`}>
                        {customerName.length}/30
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={30}
                      value={customerName}
                      onChange={handleCustomerNameChange}
                      placeholder="e.g. Rahul Sharma"
                      className={`w-full bg-[#f9fafb] dark:bg-[#09090b] border rounded-xl px-4 py-2.5 outline-none transition-all font-semibold text-sm text-foreground placeholder:font-normal placeholder:text-muted-foreground/60 ${
                        nameError
                          ? 'border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-500/20'
                          : 'border-border focus:border-[#FF5722] focus:ring-2 focus:ring-[#FF5722]/20'
                      }`}
                    />
                    {nameError && (
                      <p className="text-xs text-red-500 font-semibold mt-1 flex items-center gap-1 animate-in fade-in">
                        <span>&bull;</span>
                        <span>{nameError}</span>
                      </p>
                    )}
                  </div>
                </div>

                {/* Total Cost Breakdown */}
                <div className="bg-white dark:bg-[#141416] border border-border/80 rounded-2xl p-4 dish-card-shadow mb-4">
                  {hasActiveOrder ? (
                    <div className="flex flex-col gap-2">
                      <div className="flex justify-between items-center text-xs text-muted-foreground">
                        <span>Round #{(activeOrderData?.totalRounds || 1) + 1} New Items</span>
                        <span className="font-mono font-bold text-foreground">+₹{getCartTotal()}</span>
                      </div>
                      {isTakeaway && (
                        <div className="flex justify-between items-center text-xs text-muted-foreground">
                          <span>Takeaway Packing {getCartTotal() <= 500 ? '(Orders ≤ ₹500)' : '(5%)'}</span>
                          <span className={`font-mono font-bold ${getCartTotal() <= 500 ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground'}`}>
                            {getCartTotal() <= 500 ? '₹0.00 (Free)' : `+₹${getPackingCharge().toFixed(2)}`}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between items-center text-xs text-muted-foreground">
                        <span>Current Running Bill ({activeOrderData?.totalRounds || 1} Rounds)</span>
                        <span className="font-mono font-bold text-foreground">₹{activeOrderData?.totalAmount}</span>
                      </div>
                      <div className="border-t border-border pt-2 flex justify-between items-center text-foreground font-black text-base">
                        <span>Combined Total</span>
                        <span className="text-[#FF5722] text-xl font-black font-mono">
                          ₹{((Number(activeOrderData?.totalAmount) || 0) + getCartPayableTotal()).toFixed(2)}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex justify-between items-center text-xs text-muted-foreground">
                        <span>Items Subtotal</span>
                        <span className="font-mono font-bold text-foreground">₹{getCartTotal()}</span>
                      </div>
                      {isTakeaway && (
                        <div className="flex justify-between items-center text-xs text-muted-foreground">
                          <span>Takeaway Packing {getCartTotal() <= 500 ? '(Orders ≤ ₹500)' : '(5%)'}</span>
                          <span className={`font-mono font-bold ${getCartTotal() <= 500 ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground'}`}>
                            {getCartTotal() <= 500 ? '₹0.00 (Free)' : `+₹${getPackingCharge().toFixed(2)}`}
                          </span>
                        </div>
                      )}
                      <div className="border-t border-border/80 pt-2 flex justify-between items-center text-foreground font-black text-base">
                        <span>Total Payable</span>
                        <span className="text-[#FF5722] text-xl font-black font-mono">
                          ₹{getCartPayableTotal().toFixed(2)}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Promo savings line */}
                  {freePromoQty > 0 && (
                    <div className="flex justify-between items-center text-xs text-emerald-600 dark:text-emerald-400 font-bold pt-2 mt-2 border-t border-dashed border-border/70">
                      <span className="flex items-center gap-1">
                        <Gift className="w-3.5 h-3.5 shrink-0" />
                        Opening Offer Savings
                      </span>
                      <span className="font-mono font-black">+{freePromoQty} Biryani FREE (−₹{promoSavingsAmount})</span>
                    </div>
                  )}
                  <p className="text-[10px] text-muted-foreground/80 pt-1.5 text-right font-medium">
                    Prices are inclusive of 5% GST.
                  </p>
                </div>
              </div>

              {/* Confirm Order Action Bar */}
              <div className="p-4 border-t border-border bg-white dark:bg-[#141416] absolute bottom-0 left-0 right-0 z-20">
                <button
                  type="button"
                  onClick={handlePlaceOrder}
                  disabled={isSubmitting || cart.length === 0}
                  className="w-full bg-gradient-to-r from-[#FF5722] to-[#E63946] hover:from-[#f4511e] hover:to-[#d63031] text-white font-black text-[16px] rounded-xl py-4 shadow-[0_8px_24px_rgba(230,57,70,0.35)] active:scale-[0.98] transition-all disabled:opacity-75 disabled:cursor-not-allowed flex justify-center items-center gap-2 cursor-pointer tap-target-44"
                >
                  {isSubmitting ? (
                    <>
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin shrink-0" />
                      <span>Sending to Kitchen...</span>
                    </>
                  ) : hasActiveOrder ? (
                    <>
                      <span>Add as Round #{(activeOrderData?.totalRounds || 1) + 1} (+₹{getCartPayableTotal().toFixed(2)})</span>
                      <Sparkles className="w-5 h-5 shrink-0" />
                    </>
                  ) : (
                    <>
                      <span>Confirm Order &mdash; ₹{getCartPayableTotal().toFixed(2)}</span>
                      <ArrowRight className="w-5 h-5 shrink-0" />
                    </>
                  )}
                </button>
                <p className="text-[10px] text-center text-muted-foreground/80 mt-2 font-medium">
                  Prices are inclusive of 5% GST.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Full-screen Dispatching Overlay with GIF */}
        {isSubmitting && (
          <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-background/90 backdrop-blur-md p-6 text-center">
            <div className="w-44 h-44 sm:w-48 sm:h-48 rounded-3xl overflow-hidden shadow-2xl border border-orange-500/30 bg-card p-2.5 mb-4 flex items-center justify-center">
              <img
                src="/Loadings.gif"
                alt="Placing your food order"
                className="w-full h-full object-contain rounded-2xl"
              />
            </div>
            <h3 className="text-lg font-black text-foreground flex items-center gap-2 mb-1">
              <span>{hasActiveOrder ? 'Adding to Running Order...' : 'Sending Order to Kitchen...'}</span>
              <span className="text-orange-500 animate-bounce">👨‍🍳</span>
            </h3>
            <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
              Dispatching to kitchen line &amp; packing station. One moment please...
            </p>
          </div>
        )}

        {/* Pending Database Confirmation Banner (Shown when DB/Server outage occurs) */}
        {pendingOfflineOrder && !isSubmitting && (
          <div className="fixed bottom-4 left-0 right-0 z-50 px-4 flex justify-center">
            <div className="w-full max-w-[440px] bg-amber-50 dark:bg-amber-950/95 border-2 border-amber-500/50 shadow-2xl backdrop-blur-md p-4 rounded-2xl space-y-2.5 animate-in slide-in-from-bottom-4 duration-200">
              <div className="flex items-start gap-2.5">
                <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 animate-pulse" />
                <div className="min-w-0 flex-1">
                  <h4 className="text-sm font-black text-amber-950 dark:text-amber-100">
                    Order Saved Locally — Pending Confirmation
                  </h4>
                  <p className="text-xs text-amber-800 dark:text-amber-200/90 mt-0.5 leading-relaxed">
                    Kitchen server is temporarily busy. Your order (₹{pendingOfflineOrder.orderData?.totalAmount || 0}) is safely stored in your device&apos;s local queue and will auto-submit every 5s.
                  </p>
                  {pendingRetryError && (
                    <p className="text-[10px] font-mono text-amber-700 dark:text-amber-300/80 mt-1 truncate">
                      Status: {pendingRetryError}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => retryPendingCustomerOrder(pendingOfflineOrder, true)}
                  disabled={isRetryingPending}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-sm active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {isRetryingPending ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>Confirming...</span>
                    </>
                  ) : (
                    <span>Retry Confirmation Now</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await OfflineStorage.removeCustomerPendingOrder(pendingOfflineOrder.idempotencyKey).catch(() => {});
                    setPendingOfflineOrder(null);
                    setPendingRetryError('');
                  }}
                  className="py-2.5 px-3 rounded-xl border border-amber-500/40 bg-background/80 hover:bg-background text-amber-900 dark:text-amber-200 font-semibold text-xs cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Floating Live Order Tracker Pill */}
        {activeOrderId && !isTrackerOpen && (
          <div className={`fixed ${cart.length > 0 ? 'bottom-20' : 'bottom-4'} left-0 right-0 z-40 px-4 flex justify-center pointer-events-none`}>
            <div className="w-full max-w-[420px] pointer-events-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(12);
                  setIsTrackerOpen(true);
                }}
                className="flex-1 bg-white/95 dark:bg-[#141416]/95 hover:bg-white dark:hover:bg-[#141416] border border-border shadow-xl backdrop-blur-md p-3 rounded-2xl flex items-center justify-between gap-3 active:scale-98 transition-all cursor-pointer group tap-target-44"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                      (() => {
                        const st = (activeOrderData?.status || '').toLowerCase().trim();
                        if (st === 'preparing' || st === 'cooking') return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30';
                        if (st === 'completed' || st === 'ready' || st === 'served') return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
                        if (st === 'cancelled' || st === 'canceled') return 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30';
                        return 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30';
                      })()
                    }`}
                  >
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

                <div className="flex items-center gap-1 text-xs font-bold text-[#FF5722] group-hover:translate-x-0.5 transition-transform shrink-0">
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
                className="h-[52px] w-[52px] bg-white/95 dark:bg-[#141416]/95 hover:bg-rose-500/10 text-muted-foreground hover:text-rose-600 border border-border hover:border-rose-500/40 rounded-2xl shadow-xl backdrop-blur-md transition-all flex items-center justify-center cursor-pointer shrink-0 tap-target-44"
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
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-[slideUp_0.25s_ease-out]">
            <div className="w-full max-w-[420px] max-h-[90vh] flex flex-col">
              <FoodCookingScreen
                order={activeOrderData}
                restaurantName={brandName}
                restaurantPhone={settings?.phone || '+91 9531976493'}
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
                  triggerHaptic(15);
                  addToCart(dish);
                  triggerCartBounce();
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
            <Link
              href="/loyalty"
              className="relative flex items-center justify-center w-12 h-12 bg-[#FF5722] text-white rounded-full shadow-[0_8px_25px_rgba(255,87,34,0.4)] hover:scale-105 active:scale-95 transition-all border-2 border-orange-300 tap-target-44"
              aria-label="Loyalty rewards"
            >
              <Gift className="w-5 h-5" />
              {stamps > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-600 text-white text-[10px] font-bold w-5 h-5 flex items-center justify-center rounded-full border-2 border-background">
                  {stamps}
                </span>
              )}
            </Link>
          </div>
        )}

      </main>
    </div>
  );
}
