'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  Printer,
  Receipt,
  CreditCard,
  Banknote,
  QrCode,
  Percent,
  UtensilsCrossed,
  ChefHat,
  ShoppingBag,
  CheckCircle,
  Zap,
  Keyboard,
  X,
  Coins,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Copy,
  Check,
  Wifi,
  WifiOff,
  RefreshCw,
  Users,
  ArrowRightLeft,
  Edit3,
  Eye,
  AlertTriangle,
  Tag,
} from 'lucide-react';
import QRCode from 'qrcode';
import {
  placeOrder,
  getNextInvoiceNumber,
  recordOrderPrint,
  getOrders,
  getLatestOrderTimestamp,
  updateOrderStatus,
  getCatalogVersion,
  getCategories,
  getItems,
  mergeTableOrders,
  settleOrderPayment,
  clearTableOrders,
  clearClientOrder,
  updateRunningOrder,
  transferTableOrder,
  updateOrderCustomerInfo,
  settleMultipleOrders,
} from '@/app/actions';
import { POSOrderItem, PaymentMethod } from '@/lib/printer/types';
import { PrinterService } from '@/lib/printer/PrinterService';
import { syncStoredPrinterConfig, getStoredPrinterConfig } from '@/lib/printer/printerStorage';
import { OfflineStorage } from '@/lib/offline/offlineStorage';
import { offlineSyncEngine, OfflineSyncState } from '@/lib/offline/offlineSync';
import { OfflineOrder } from '@/lib/offline/types';
import PrintPreviewModal from '@/components/pos/PrintPreviewModal';
import PrinterSelectionModal from '@/components/pos/PrinterSelectionModal';
import TableQrModal from '@/components/admin/TableQrModal';
import TableSeatingModal from '@/components/admin/TableSeatingModal';
import MultiClientActionModal, { ActionModalType } from '@/components/admin/MultiClientActionModal';

interface POSClientProps {
  categories: any[];
  initialItems: any[];
  settings: any;
  nextInvoiceNo: string;
}

// Simple synthesizer sound for tactile POS counter feedback
const playAudioFeedback = (type: 'add' | 'settle' | 'remove' = 'add') => {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === 'add') {
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
      osc.start();
      osc.stop(ctx.currentTime + 0.05);
    } else if (type === 'settle') {
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
      osc.start();
      osc.stop(ctx.currentTime + 0.2);
    } else if (type === 'remove') {
      osc.frequency.setValueAtTime(350, ctx.currentTime);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04);
      osc.start();
      osc.stop(ctx.currentTime + 0.04);
    }
  } catch {
    // Ignore audio permission or context errors
  }
};

const consolidateOrderItems = (rawItems: any[]): POSOrderItem[] => {
  const map = new Map<string, POSOrderItem>();
  for (const it of rawItems || []) {
    if (it.isVoided) continue;
    const key = `${it.id !== undefined ? it.id : ''}_${(it.name || '').toLowerCase().trim()}_${it.price}`;
    const ex = map.get(key);
    if (ex) {
      ex.quantity = (Number(ex.quantity) || 0) + (Number(it.quantity) || 1);
    } else {
      map.set(key, {
        id: it.id,
        name: it.name,
        price: Number(it.price) || 0,
        quantity: Number(it.quantity) || 1,
        dietary: it.dietary,
        notes: it.notes || '',
      });
    }
  }
  return Array.from(map.values());
};

const POS_FOOD_TYPO_MAP: Record<string, string> = {
  chikn: 'chicken',
  chiken: 'chicken',
  chkn: 'chicken',
  chickn: 'chicken',
  chikken: 'chicken',
  chikan: 'chicken',
  biryani: 'biryani',
  biriyani: 'biryani',
  briyani: 'biryani',
  biryany: 'biryani',
  beriyani: 'biryani',
  paner: 'paneer',
  panir: 'paneer',
  paneer: 'paneer',
  tandori: 'tandoor',
  tandor: 'tandoor',
  tandoori: 'tandoor',
  tika: 'tikka',
  tikka: 'tikka',
  fride: 'fried',
  fried: 'fried',
  fraid: 'fried',
  roti: 'roti',
  paratha: 'paratha',
  pratha: 'paratha',
  porotta: 'paratha',
  parota: 'paratha',
  kabab: 'kebab',
  kebab: 'kebab',
  kebob: 'kebab',
  kabob: 'kebab',
  rolles: 'roll',
  roll: 'roll',
  rolls: 'roll',
  nodles: 'noodles',
  noodles: 'noodles',
  noddles: 'noodles',
  noodls: 'noodles',
  gravi: 'gravy',
  gravey: 'gravy',
  gravy: 'gravy',
  masla: 'masala',
  masala: 'masala',
  masalah: 'masala',
  lolipop: 'lollipop',
  lolypop: 'lollipop',
  lollipop: 'lollipop',
  loly: 'lollipop',
  manchurian: 'manchurian',
  manchuri: 'manchurian',
  manchorian: 'manchurian',
  chilli: 'chilli',
  chili: 'chilli',
  chilly: 'chilli',
  korma: 'korma',
  kurma: 'korma',
  bhuna: 'bhuna',
  keema: 'keema',
  kima: 'keema',
  ghee: 'ghee',
  butter: 'butter',
  buttr: 'butter',
  dal: 'dal',
  daal: 'dal',
};

function posLevenshteinDistance(s1: string, s2: string): number {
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

function posGetInitialsMatch(name: string, query: string): boolean {
  const cleanQ = query.toLowerCase().trim();
  if (!cleanQ) return false;
  const words = name.toLowerCase().split(/\s+/).filter(Boolean);
  const initials = words.map(w => w[0]).join('');
  return initials.startsWith(cleanQ);
}

const POS_QUICK_KEYWORDS = ['Biryani', 'Chicken', 'Paneer', 'Tandoor', 'Noodles', 'Rice', 'Paratha', 'Rolls'];

export default function POSClient({
  categories,
  initialItems,
  settings,
  nextInvoiceNo: initialInvoiceNo,
}: POSClientProps) {
  // Settings values with robust defaults
  const configuredTableCount = Math.max(1, Number(settings?.pos?.tableCount) || 10);
  const defaultPaymentMode = (settings?.pos?.defaultPaymentMode as PaymentMethod) || 'Cash';
  const defaultTaxEnabled = settings?.pos?.defaultTaxEnabled ?? true;
  const taxRatePercent = Number(settings?.pos?.taxRate ?? 5);

  const router = useRouter();
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Generate dynamic table numbers [1, 2, 3, ... tableCount]
  const tableList = useMemo(() => {
    return Array.from({ length: configuredTableCount }, (_, i) => (i + 1).toString());
  }, [configuredTableCount]);

  // Order Header state
  const [orderType, setOrderType] = useState<'Dine-In' | 'Takeaway'>('Dine-In');
  const [tableNumber, setTableNumber] = useState<string>('1');
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [invoiceNo, setInvoiceNo] = useState<string>(initialInvoiceNo);

  // Catalog state
  const [selectedCategory, setSelectedCategory] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0);
  const [dietaryFilter, setDietaryFilter] = useState<'all' | 'Veg' | 'Non-Veg'>('all');
  // Responsive view state for mobile/tablet screens (< lg)
  const [mobileTab, setMobileTab] = useState<'catalog' | 'cart'>('catalog');

  // Cart state
  const [cart, setCart] = useState<POSOrderItem[]>([]);
  const [discountType, setDiscountType] = useState<'percent' | 'flat'>('flat');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [taxEnabled, setTaxEnabled] = useState<boolean>(defaultTaxEnabled);
  const [paymentMode, setPaymentMode] = useState<PaymentMethod>(defaultPaymentMode);

  // Cash Tender / Change Calculator state
  const [cashTendered, setCashTendered] = useState<number | ''>('');

  // Split payment state (Cash + UPI)
  const [splitCashAmount, setSplitCashAmount] = useState<number | ''>('');
  const [splitUpiAmount, setSplitUpiAmount] = useState<number | ''>('');
  const [isMergingTable, setIsMergingTable] = useState<boolean>(false);

  // Order submission & Printing state
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [lastPlacedOrder, setLastPlacedOrder] = useState<any | null>(null);
  const [printModalOpen, setPrintModalOpen] = useState<boolean>(false);
  const [printModalTab, setPrintModalTab] = useState<'bill' | 'kot'>('bill');
  const [showPrinterSelectorModal, setShowPrinterSelectorModal] = useState<boolean>(false);
  const [currentDevicePrinter, setCurrentDevicePrinter] = useState<string>('');
  const [successToast, setSuccessToast] = useState<string>('');
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const [isTableQrModalOpen, setIsTableQrModalOpen] = useState<boolean>(false);
  const [isTableSeatingModalOpen, setIsTableSeatingModalOpen] = useState<boolean>(false);
  const [isNewClientMode, setIsNewClientMode] = useState<boolean>(false);
  const [actionModalConfig, setActionModalConfig] = useState<{
    type: ActionModalType;
    tableNumber: string;
    orders: any[];
    title?: string;
  } | null>(null);

  // Live occupied tables & order tracking
  const [liveOrders, setLiveOrders] = useState<any[]>([]);
  const [settlingOrderId, setSettlingOrderId] = useState<string | null>(null);

  // Poll live active orders with timestamp check to avoid heavy unneeded queries
  const lastLiveTimestampRef = useRef<string>('0');
  useEffect(() => {
    let isMounted = true;
    const fetchLive = async (force = false) => {
      try {
        const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
        if (!isOnline) return;

        const currentTimestamp = await getLatestOrderTimestamp();
        const prevTimestamp = lastLiveTimestampRef.current;
        const isFirst = prevTimestamp === '0';

        if (force || isFirst || currentTimestamp !== prevTimestamp) {
          const orders = await getOrders();
          if (isMounted) {
            setLiveOrders(orders);
            lastLiveTimestampRef.current = currentTimestamp;
          }
        }
      } catch {
        // ignore
      }
    };

    fetchLive(true);
    const interval = setInterval(() => fetchLive(false), 4000);

    let bc: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('hotel_pos_auto_print');
        bc.onmessage = (event) => {
          if (event.data?.type === 'ORDER_CREATED') {
            fetchLive(true);
          }
        };
      }
    } catch {
      // BroadcastChannel unsupported
    }

    const handleVisibility = () => {
      if (!document.hidden) {
        fetchLive(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      isMounted = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (bc) bc.close();
    };
  }, []);

  // Helper to determine if an order keeps a table occupied until cashier settles
  const isOrderActiveAndUnsettled = (o: any): boolean => {
    if (!o || o.status === 'Cancelled') return false;
    if (o.isSettled === true) return false;
    if (o.isSettled === false) return true;
    // Backward-compat for legacy orders without explicit isSettled flag:
    if (o.status === 'Completed' && o.paymentMode && String(o.paymentMode).toLowerCase() !== 'pending' && o.invoiceNo) {
      return false;
    }
    return true;
  };

  // Group all active unsettled orders by table number to detect multiple bills on same table
  const activeOrdersByTable = useMemo(() => {
    const map = new Map<string, any[]>();
    liveOrders.forEach((o) => {
      if (isOrderActiveAndUnsettled(o)) {
        const t = String(o.tableNumber || '').toLowerCase().replace(/^table\s*/, '').trim();
        if (t && !t.includes('takeaway')) {
          const list = map.get(t) || [];
          list.push(o);
          map.set(t, list);
        }
      }
    });
    return map;
  }, [liveOrders]);

  const occupiedTablesMap = useMemo(() => {
    const map = new Map<string, any>();
    activeOrdersByTable.forEach((orders, t) => {
      if (orders.length > 0) {
        map.set(t, orders[0]);
      }
    });
    return map;
  }, [activeOrdersByTable]);

  // Overall restaurant seating metrics
  const totalOccupiedTablesCount = useMemo(() => {
    let cnt = 0;
    activeOrdersByTable.forEach((orders) => {
      if (orders.length > 0) cnt++;
    });
    return cnt;
  }, [activeOrdersByTable]);

  const totalSeatedClientsCount = useMemo(() => {
    let cnt = 0;
    activeOrdersByTable.forEach((orders) => {
      cnt += orders.length;
    });
    return cnt;
  }, [activeOrdersByTable]);

  // Dynamic UPI Payment QR state
  const configuredUpiId = settings?.printer?.upiId || '';
  const [upiQrDataUrl, setUpiQrDataUrl] = useState<string | null>(null);

  // Offline-first sync state & cached catalog state
  const [syncState, setSyncState] = useState<OfflineSyncState>(offlineSyncEngine.getState());
  const [menuItems, setMenuItems] = useState<any[]>(initialItems);
  const [menuCategories, setMenuCategories] = useState<any[]>(categories);

  // Subscribe to offline sync engine updates
  useEffect(() => {
    const unsubscribe = offlineSyncEngine.subscribe(setSyncState);
    return () => unsubscribe();
  }, []);

  // Hydrate & cache menu catalog and settings for offline readiness
  useEffect(() => {
    if (categories && categories.length > 0 && initialItems && initialItems.length > 0) {
      OfflineStorage.cacheMenuCatalog(categories, initialItems);
      setMenuCategories(categories);
      setMenuItems(initialItems);
    } else {
      const cached = OfflineStorage.getCachedMenuCatalog();
      if (cached.items.length > 0) {
        setMenuCategories(cached.categories);
        setMenuItems(cached.items);
      }
    }

    if (settings) {
      OfflineStorage.cacheSettings(settings);
    }
  }, [categories, initialItems, settings]);

  const lastCatalogVersionRef = useRef<number>(Date.now());

  // Prevent stale reads across shifts: auto-refresh catalog/pricing when manager updates menu
  useEffect(() => {
    let isMounted = true;
    const checkCatalogFreshness = async () => {
      try {
        const { version } = await getCatalogVersion();
        if (version > lastCatalogVersionRef.current) {
          lastCatalogVersionRef.current = version;
          const [freshCats, freshItems] = await Promise.all([
            getCategories(),
            getItems(),
          ]);
          if (isMounted && freshCats && freshItems) {
            setMenuCategories(freshCats);
            setMenuItems(freshItems);
            OfflineStorage.cacheMenuCatalog(freshCats, freshItems);
          }
        }
      } catch {
        // ignore
      }
    };

    const interval = setInterval(checkCatalogFreshness, 20000);
    window.addEventListener('focus', checkCatalogFreshness);

    // Instant cross-tab update broadcast
    let bc: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('hotel_pos_catalog');
        bc.onmessage = () => {
          checkCatalogFreshness();
        };
      }
    } catch {
      // ignore
    }

    return () => {
      isMounted = false;
      clearInterval(interval);
      window.removeEventListener('focus', checkCatalogFreshness);
      if (bc) bc.close();
    };
  }, []);

  // Sync server printer settings into local storage on mount (ensures other devices inherit UPI ID & paper width)
  useEffect(() => {
    if (settings) {
      syncStoredPrinterConfig(settings);
    }
    const cfg = getStoredPrinterConfig();
    setCurrentDevicePrinter(cfg.frontDeskPrinterName || cfg.windowsPrinterName || '');
  }, [settings]);

  // Restore draft cart from localStorage on mount and set dynamic page title
  useEffect(() => {
    const hotelName = settings?.restaurantName?.trim() || 'M Town';
    if (typeof document !== 'undefined') {
      document.title = `${hotelName} - POS Billing`;
    }
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    try {
      const savedDraft = localStorage.getItem('hotel_pos_draft_cart') || localStorage.getItem('shifa_pos_draft_cart');
      if (savedDraft) {
        const parsed = JSON.parse(savedDraft);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setCart(parsed);
        }
      }
    } catch {
      // ignore
    }
  }, [settings?.restaurantName]);

  // Save draft cart on change
  useEffect(() => {
    try {
      localStorage.setItem('hotel_pos_draft_cart', JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart]);

  // Sync Takeaway table number
  const handleOrderTypeChange = (type: 'Dine-In' | 'Takeaway') => {
    setOrderType(type);
    if (type === 'Takeaway') {
      setTableNumber('Takeaway');
    } else if (tableNumber === 'Takeaway') {
      setTableNumber('1');
    }
  };

  // Reset highlighted item when search query, category, or dietary filter changes
  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchQuery, selectedCategory, dietaryFilter]);

  // Filtered menu items with typo tolerance, acronym search, ID match, and ranking
  const { filteredItems, typoCorrection } = useMemo(() => {
    const rawQ = searchQuery.trim();
    // Strip accidental leading slash if cashier pressed / while focusing, or # for item ID
    const effectiveQ = rawQ.replace(/^[/]+/, '').trim();
    if (!effectiveQ) {
      const items = menuItems.filter(item => {
        if (item.status === 'Unavailable') return false;
        const matchesCategory =
          selectedCategory === 'all' || item.categoryId === selectedCategory;
        const matchesDietary =
          dietaryFilter === 'all' || item.dietary === dietaryFilter;
        return matchesCategory && matchesDietary;
      });
      return { filteredItems: items, typoCorrection: null };
    }

    const lowerQ = effectiveQ.toLowerCase();
    const cleanQ = lowerQ.replace(/^[#/]+/, '');

    // Check typo dictionary for words in the query
    let correctedWord: string | null = null;
    const words = lowerQ.split(/\s+/).filter(Boolean);
    const correctedWords = words.map(w => {
      const stripped = w.replace(/^[/#!]+/, '');
      if (POS_FOOD_TYPO_MAP[stripped]) {
        correctedWord = POS_FOOD_TYPO_MAP[stripped];
        return POS_FOOD_TYPO_MAP[stripped];
      }
      return w;
    });
    const correctedQ = correctedWords.join(' ');
    const typoInfo =
      correctedWord && correctedQ !== lowerQ
        ? { original: effectiveQ, corrected: correctedQ }
        : null;

    // Filter available items (searches globally across all categories when search query is entered)
    const scoredItems: { item: (typeof menuItems)[0]; score: number }[] = [];

    for (const item of menuItems) {
      if (item.status === 'Unavailable') continue;
      if (dietaryFilter !== 'all' && item.dietary !== dietaryFilter) continue;

      const itemName = item.name.toLowerCase();
      const itemDesc = (item.description || '').toLowerCase();
      const itemIdStr = String(item.id);

      // 1. Exact numeric ID match (#12 or 12)
      if (cleanQ === itemIdStr || `#${cleanQ}` === `#${itemIdStr}`) {
        scoredItems.push({ item, score: 1000 });
        continue;
      }

      // 2. Name starts with query
      if (itemName.startsWith(lowerQ)) {
        scoredItems.push({ item, score: 900 - itemName.length });
        continue;
      }

      // 3. Name contains query phrase
      if (itemName.includes(lowerQ)) {
        scoredItems.push({ item, score: 800 - itemName.indexOf(lowerQ) });
        continue;
      }

      // 4. Initials / Acronym match (e.g. "cm" -> Chicken Manchurian)
      if (posGetInitialsMatch(item.name, lowerQ)) {
        scoredItems.push({ item, score: 750 });
        continue;
      }

      // 5. Corrected typo query match
      if (typoInfo) {
        if (itemName.startsWith(correctedQ)) {
          scoredItems.push({ item, score: 650 });
          continue;
        }
        if (itemName.includes(correctedQ)) {
          scoredItems.push({ item, score: 600 });
          continue;
        }
        if (posGetInitialsMatch(item.name, correctedQ)) {
          scoredItems.push({ item, score: 580 });
          continue;
        }
      }

      // 6. All query words present in dish name
      const allWordsInName = words.length > 1 && words.every(w => itemName.includes(w));
      if (allWordsInName) {
        scoredItems.push({ item, score: 500 });
        continue;
      }

      // 7. Found in description
      if (itemDesc.includes(lowerQ) || (typoInfo && itemDesc.includes(correctedQ))) {
        scoredItems.push({ item, score: 400 });
        continue;
      }

      // 8. Fuzzy Levenshtein match for words >= 4 characters
      let fuzzyMatched = false;
      const itemWords = itemName.split(/\s+/).filter(Boolean);
      for (const qWord of words) {
        if (qWord.length >= 4) {
          for (const iWord of itemWords) {
            if (iWord.length >= 4) {
              const maxDist = qWord.length <= 5 ? 1 : 2;
              if (posLevenshteinDistance(qWord, iWord) <= maxDist) {
                fuzzyMatched = true;
                break;
              }
            }
          }
        }
        if (fuzzyMatched) break;
      }

      if (fuzzyMatched) {
        scoredItems.push({ item, score: 300 });
        continue;
      }
    }

    scoredItems.sort((a, b) => b.score - a.score);
    return {
      filteredItems: scoredItems.map(s => s.item),
      typoCorrection: typoInfo,
    };
  }, [menuItems, selectedCategory, searchQuery, dietaryFilter]);

  // Keep highlighted item in view during keyboard navigation
  useEffect(() => {
    if (searchQuery.trim() && filteredItems.length > 0) {
      const el = document.getElementById(`pos-catalog-item-${highlightedIndex}`);
      if (el) {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  }, [highlightedIndex, searchQuery, filteredItems.length]);

  // Fast keyboard navigation inside POS food search
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredItems.length > 0) {
        setHighlightedIndex(prev => (prev + 1) % filteredItems.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredItems.length > 0) {
        setHighlightedIndex(prev => (prev - 1 + filteredItems.length) % filteredItems.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredItems.length > 0) {
        const itemToAdd = filteredItems[highlightedIndex] || filteredItems[0];
        if (itemToAdd) {
          addToCart(itemToAdd);
          // Highlight search text so cashier can either press Enter again for another quantity
          // or immediately start typing the next dish name
          searchInputRef.current?.select();
        }
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setSearchQuery('');
      setHighlightedIndex(0);
      searchInputRef.current?.blur();
    }
  };

  // Cart mutations with audio feedback
  const addToCart = (item: any) => {
    playAudioFeedback('add');
    setCart(prev => {
      const existing = prev.find(i => i.id === item.id);
      if (existing) {
        return prev.map(i =>
          i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      return [
        ...prev,
        {
          id: item.id,
          name: item.name,
          price: item.price,
          quantity: 1,
          dietary: item.dietary,
          notes: '',
        },
      ];
    });
  };

  const updateQuantity = (id: number | string, delta: number) => {
    if (delta > 0) {
      playAudioFeedback('add');
    } else {
      playAudioFeedback('remove');
    }
    setCart(prev => {
      return prev
        .map(i => {
          if (i.id === id) {
            const newQty = i.quantity + delta;
            return newQty > 0 ? { ...i, quantity: newQty } : null;
          }
          return i;
        })
        .filter(Boolean) as POSOrderItem[];
    });
  };

  const removeFromCart = (id: number | string) => {
    playAudioFeedback('remove');
    setCart(prev => prev.filter(i => i.id !== id));
  };

  const updateItemNotes = (id: number | string, notes: string) => {
    setCart(prev =>
      prev.map(i => (i.id === id ? { ...i, notes } : i))
    );
  };

  const clearCart = () => {
    playAudioFeedback('remove');
    setCart([]);
    setDiscountValue(0);
    setCashTendered('');
    setSplitCashAmount('');
    setSplitUpiAmount('');
    setSettlingOrderId(null);
    setIsNewClientMode(false);
    localStorage.removeItem('hotel_pos_draft_cart');
    localStorage.removeItem('shifa_pos_draft_cart');
  };

  // Multi-Client Seating & Table Management Handlers
  const handleStartNewClientOnTable = (targetTable: string, customName?: string) => {
    const cleanT = targetTable.toLowerCase().replace(/^table\s*/, '').trim();
    const orders = activeOrdersByTable.get(cleanT) || [];
    const nextClientNum = orders.length + 1;
    const defaultName = customName || `Client ${nextClientNum}`;

    setOrderType('Dine-In');
    setTableNumber(targetTable);
    setCart([]);
    setSettlingOrderId(null);
    setIsNewClientMode(true);
    setCustomerName(defaultName);
    setCustomerPhone('');
    playAudioFeedback('add');
    setSuccessToast(`Seating new client (${defaultName}) on Table ${targetTable}. Add items!`);
    setTimeout(() => setSuccessToast(''), 4000);
  };

  const handleLoadClientOrder = (order: any) => {
    setOrderType('Dine-In');
    if (order.tableNumber) {
      const cleanT = String(order.tableNumber).replace(/^table\s*/i, '').trim();
      setTableNumber(cleanT || order.tableNumber);
    }
    setCart(consolidateOrderItems(order.items || []));
    if (order.customerName) setCustomerName(order.customerName);
    if (order.customerPhone) setCustomerPhone(order.customerPhone);
    setSettlingOrderId(order.id);
    setIsNewClientMode(false);
    playAudioFeedback('add');
    const label = order.customerName ? `${order.customerName} (Order: ${order.id})` : `Order ${order.id}`;
    setSuccessToast(`Loaded ${label}'s bill (₹${order.totalAmount}) into cart`);
    setTimeout(() => setSuccessToast(''), 3000);
  };

  const handleSelectTable = (t: string) => {
    if (orderType !== 'Dine-In') {
      setOrderType('Dine-In');
    }
    if (t === tableNumber && settlingOrderId) {
      return;
    }

    const cleanT = t.toLowerCase().replace(/^table\s*/, '').trim();
    const ordersOnT = activeOrdersByTable.get(cleanT) || [];

    setTableNumber(t);
    setIsNewClientMode(false);

    if (ordersOnT.length === 1) {
      handleLoadClientOrder(ordersOnT[0]);
    } else if (ordersOnT.length > 1) {
      handleLoadClientOrder(ordersOnT[0]);
      setSuccessToast(`Table ${t} has ${ordersOnT.length} seated clients. Loaded ${ordersOnT[0].customerName || 'Client 1'}.`);
      setTimeout(() => setSuccessToast(''), 3000);
    } else {
      clearCart();
      setCustomerName('');
    }
    playAudioFeedback('add');
  };

  const handleClearClientInPOS = (order: any) => {
    const label = order.customerName ? `${order.customerName} (Order: ${order.id})` : `Order ${order.id}`;
    setActionModalConfig({
      type: 'settle',
      tableNumber,
      orders: [order],
      title: `Settle Client Bill (${label})`,
    });
  };

  const handleClearTableInPOS = (targetTable: string) => {
    const cleanT = targetTable.toLowerCase().replace(/^table\s*/, '').trim();
    const orders = activeOrdersByTable.get(cleanT) || [];
    if (orders.length === 0) {
      alert(`Table ${targetTable} has no active orders.`);
      return;
    }

    setActionModalConfig({
      type: 'settle',
      tableNumber: targetTable,
      orders,
      title: `Settle Entire Table ${targetTable} (${orders.length} Client${orders.length > 1 ? 's' : ''})`,
    });
  };

  const handleActionModalSettle = async (
    orderIds: string[],
    selectedMode: PaymentMethod,
    splitData?: { cashAmount?: number; upiAmount?: number; cardAmount?: number },
    shouldPrint?: boolean
  ) => {
    setIsSubmitting(true);
    try {
      if (orderIds.length === 1) {
        const res: any = await clearClientOrder(orderIds[0], selectedMode, splitData);
        if (!res.success) throw new Error(res.error || 'Failed to settle order');
        if (shouldPrint && res.order) {
          const restaurantDetails = {
            name: settings?.restaurantName || 'Hotel',
            address: settings?.address,
            phone: settings?.phone,
            gstin: settings?.gstin,
            fssai: settings?.fssai,
          };
          PrinterService.printCustomerBill(res.order, restaurantDetails, false, {
            ...settings?.printer,
            windowsPrinterName: settings?.printer?.frontDeskPrinterName || settings?.printer?.windowsPrinterName || '',
          });
        }
      } else {
        const res: any = await settleMultipleOrders(orderIds, selectedMode, splitData);
        if (!res.success) throw new Error(res.error || 'Failed to settle table orders');
        if (shouldPrint) {
          const restaurantDetails = {
            name: settings?.restaurantName || 'Hotel',
            address: settings?.address,
            phone: settings?.phone,
            gstin: settings?.gstin,
            fssai: settings?.fssai,
          };
          const freshOrders = await getOrders();
          for (const oid of orderIds) {
            const o = freshOrders.find((x: any) => x.id === oid);
            if (o) {
              PrinterService.printCustomerBill(o, restaurantDetails, false, {
                ...settings?.printer,
                windowsPrinterName: settings?.printer?.frontDeskPrinterName || settings?.printer?.windowsPrinterName || '',
              });
            }
          }
        }
      }

      playAudioFeedback('settle');
      clearCart();
      const fresh = await getOrders();
      setLiveOrders(fresh);

      // Check if table still has remaining clients
      const cleanT = tableNumber.toLowerCase().replace(/^table\s*/, '').trim();
      const remaining = fresh.filter((o: any) =>
        !o.isSettled &&
        o.status !== 'Cancelled' &&
        !(o.status === 'Completed' && o.invoiceNo) &&
        !orderIds.includes(o.id) &&
        String(o.tableNumber || '').toLowerCase().replace(/^table\s*/, '').trim() === cleanT
      );
      if (remaining.length > 0) {
        handleLoadClientOrder(remaining[0]);
        setSuccessToast(`Settled! Switched to remaining client (${remaining[0].customerName || 'Client'}) on Table ${tableNumber}.`);
      } else {
        setSuccessToast(`Table ${tableNumber} is now vacant!`);
      }
      setTimeout(() => setSuccessToast(''), 4000);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleActionModalTransfer = async (orderId: string, targetTable: string) => {
    const res: any = await transferTableOrder(orderId, targetTable);
    if (!res.success) throw new Error(res.error || 'Failed to transfer order');
    playAudioFeedback('add');
    const fresh = await getOrders();
    setLiveOrders(fresh);
    handleSelectTable(targetTable);
    setSuccessToast(res.message || `Moved to Table ${targetTable}!`);
    setTimeout(() => setSuccessToast(''), 4000);
  };

  const handleActionModalRename = async (orderId: string, newName: string) => {
    const res: any = await updateOrderCustomerInfo(orderId, newName);
    if (!res.success) throw new Error(res.error || 'Failed to rename client');
    playAudioFeedback('add');
    const fresh = await getOrders();
    setLiveOrders(fresh);
    if (settlingOrderId === orderId) {
      setCustomerName(newName);
    }
    setSuccessToast(res.message || `Client renamed to ${newName}!`);
    setTimeout(() => setSuccessToast(''), 4000);
  };

  const handleMergeCurrentTable = async (cleanT: string) => {
    setIsMergingTable(true);
    try {
      const res = await mergeTableOrders(cleanT);
      if (res && res.success && 'primaryOrder' in res && res.primaryOrder) {
        playAudioFeedback('settle');
        setSuccessToast((res as any).message || 'Table bills merged successfully!');
        setTimeout(() => setSuccessToast(''), 4000);
        const fresh = await getOrders();
        setLiveOrders(fresh);
        setCart(consolidateOrderItems(res.primaryOrder.items || []));
        if (res.primaryOrder.customerName) setCustomerName(res.primaryOrder.customerName);
        setSettlingOrderId(res.primaryOrder.id);
        setIsNewClientMode(false);
      } else {
        alert(res?.error || 'Failed to merge table orders');
      }
    } catch (err: any) {
      alert(err?.message || 'Error merging table bills');
    } finally {
      setIsMergingTable(false);
    }
  };

  // Financial calculations
  const subtotal = useMemo(() => {
    return cart.reduce((acc, item) => acc + item.price * item.quantity, 0);
  }, [cart]);

  const discountAmount = useMemo(() => {
    if (!discountValue || discountValue <= 0) return 0;
    if (discountType === 'percent') {
      return (subtotal * discountValue) / 100;
    }
    return Math.min(discountValue, subtotal);
  }, [subtotal, discountType, discountValue]);

  const taxAmount = useMemo(() => {
    if (!taxEnabled || taxRatePercent <= 0) return 0;
    const taxable = Math.max(0, subtotal - discountAmount);
    return Math.round(taxable * (taxRatePercent / 100) * 100) / 100;
  }, [subtotal, discountAmount, taxEnabled, taxRatePercent]);

  const { exactTotal, grandTotal, roundOff } = useMemo(() => {
    const taxable = Math.max(0, subtotal - discountAmount);
    const exact = Math.round((taxable + taxAmount) * 100) / 100;
    const floatingPaise = Math.round((exact - Math.floor(exact)) * 100) / 100;
    const rOff = floatingPaise > 0 ? -floatingPaise : 0;
    const rounded = Math.floor(exact);
    return { exactTotal: exact, grandTotal: rounded, roundOff: rOff };
  }, [subtotal, discountAmount, taxAmount]);

  // Generate dynamic scannable UPI QR code whenever cart grandTotal, paymentMode, or split amounts update
  useEffect(() => {
    if (!configuredUpiId || grandTotal <= 0) {
      setUpiQrDataUrl(null);
      return;
    }

    const isSplit = paymentMode === 'Split';
    const effectiveUpi = isSplit
      ? (typeof splitUpiAmount === 'number' ? splitUpiAmount : Math.max(0, grandTotal - (Number(splitCashAmount) || 0)))
      : grandTotal;

    if (isSplit && effectiveUpi <= 0) {
      setUpiQrDataUrl(null);
      return;
    }

    const upiUrl = `upi://pay?pa=${encodeURIComponent(configuredUpiId)}&pn=${encodeURIComponent(
      settings?.restaurantName?.trim() || 'M Town'
    )}&am=${effectiveUpi.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Bill-${invoiceNo || 'POS'}${isSplit ? '-SplitUPI' : ''}`)}`;

    QRCode.toDataURL(upiUrl, {
      width: 280,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then(setUpiQrDataUrl)
      .catch(() => setUpiQrDataUrl(null));
  }, [configuredUpiId, grandTotal, invoiceNo, paymentMode, splitUpiAmount, splitCashAmount, settings?.restaurantName]);

  // Cash change calculations
  const changeDue = useMemo(() => {
    if (typeof cashTendered !== 'number' || cashTendered <= 0) return null;
    return cashTendered - grandTotal;
  }, [cashTendered, grandTotal]);

  // Common Indian rupee note suggestions for instant calculation
  const cashSuggestions = useMemo(() => {
    if (grandTotal <= 0) return [];
    const suggestions: number[] = [grandTotal];
    const standardNotes = [50, 100, 200, 500, 1000, 2000];
    for (const note of standardNotes) {
      if (note >= grandTotal && !suggestions.includes(note)) {
        suggestions.push(note);
      }
    }
    const next100 = Math.ceil(grandTotal / 100) * 100;
    if (next100 > grandTotal && !suggestions.includes(next100)) {
      suggestions.push(next100);
    }
    return suggestions.sort((a, b) => a - b).slice(0, 4);
  }, [grandTotal]);

  // Order Submission & Printing
  const handleSubmitOrder = async (
    status: 'New' | 'Completed',
    printType: 'kot' | 'bill' | 'both' | 'none',
    overridePaymentMode?: PaymentMethod
  ) => {
    if (cart.length === 0) {
      alert('Please add at least one item to the order.');
      return;
    }

    const selectedPayMode = overridePaymentMode || paymentMode;

    if (selectedPayMode === 'Split') {
      const cash = Number(splitCashAmount || 0);
      const upi = Number(splitUpiAmount || 0);
      if (Math.abs((cash + upi) - grandTotal) > 1) {
        alert(`Split tender (Cash ₹${cash} + UPI ₹${upi} = ₹${cash + upi}) does not match grand total (₹${grandTotal}). Please allocate the full bill amount.`);
        return;
      }
    }

    const splitData = selectedPayMode === 'Split'
      ? {
          cashAmount: Number(splitCashAmount || 0),
          upiAmount: Number(splitUpiAmount || 0),
        }
      : undefined;

    setIsSubmitting(true);
    try {
      const idempotencyKey = `pos-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const orderPayload = {
        invoiceNo,
        tableNumber,
        orderType,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        items: cart,
        subtotal,
        discountAmount,
        discountPercent: discountType === 'percent' ? discountValue : undefined,
        taxRatePercent: taxEnabled ? taxRatePercent : 0,
        taxAmount,
        roundOff,
        totalAmount: grandTotal,
        paymentMode: selectedPayMode,
        splitPayment: splitData,
        status,
        isSettled: status === 'Completed',
        settledAt: status === 'Completed' ? Date.now() : undefined,
        createdAt: Date.now(),
      };

      let placedOrder: any = null;
      let isPlacedOffline = false;

      // Check online status before attempting remote action
      const isNetworkOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

      if (isNetworkOnline) {
        try {
          if (settlingOrderId) {
            if (status === 'Completed') {
              const settleRes = await settleOrderPayment(settlingOrderId, selectedPayMode, splitData, invoiceNo, {
                items: cart,
                subtotal,
                discountAmount,
                taxAmount,
                roundOff,
                totalAmount: grandTotal,
              });
              if (settleRes && settleRes.success && settleRes.order) {
                placedOrder = {
                  ...settleRes.order,
                  items: cart,
                  subtotal,
                  discountAmount,
                  taxAmount,
                  roundOff,
                  totalAmount: grandTotal,
                  invoiceNo: settleRes.order.invoiceNo || invoiceNo,
                  paymentMode: selectedPayMode,
                  splitPayment: splitData,
                };
              } else {
                isPlacedOffline = true;
              }
            } else {
              const updateRes = await updateRunningOrder(settlingOrderId, {
                items: cart,
                subtotal,
                discountAmount,
                taxAmount,
                roundOff,
                totalAmount: grandTotal,
              });
              if (updateRes && updateRes.success && updateRes.order) {
                placedOrder = {
                  ...updateRes.order,
                  items: cart,
                  subtotal,
                  discountAmount,
                  taxAmount,
                  roundOff,
                  totalAmount: grandTotal,
                  invoiceNo: updateRes.order.invoiceNo || invoiceNo,
                };
              } else {
                isPlacedOffline = true;
              }
            }
          } else {
            const res = await Promise.race([
              placeOrder(orderPayload, idempotencyKey),
              new Promise<any>((_, reject) => setTimeout(() => reject(new Error('Network timeout')), 12000)),
            ]);
            if (res && res.success && 'orderId' in res) {
              placedOrder = { ...orderPayload, id: (res as any).orderId };
            } else {
              isPlacedOffline = true;
            }
          }
        } catch (serverErr) {
          console.warn('Server unreachable, saving order offline:', serverErr);
          isPlacedOffline = true;
        }
      } else {
        isPlacedOffline = true;
      }

      // If offline or remote action failed, generate deterministic offline order
      if (isPlacedOffline) {
        const termId = OfflineStorage.getTerminalId();
        const offlineOrderId = OfflineStorage.getNextOfflineOrderId();
        const offlineInvoice = invoiceNo && !invoiceNo.startsWith('INV-OFF') ? invoiceNo : OfflineStorage.getNextOfflineInvoiceNo();

        placedOrder = {
          ...orderPayload,
          id: offlineOrderId,
          invoiceNo: offlineInvoice,
          idempotencyKey,
          terminalId: termId,
          isOffline: true,
          synced: false,
        };

        await OfflineStorage.saveOfflineOrder(placedOrder as OfflineOrder);
        offlineSyncEngine.broadcastQueueChange();
      }

      playAudioFeedback('settle');
      setLastPlacedOrder(placedOrder);

      const kotData = {
        id: 'KOT-' + Date.now(),
        batchNumber: 1,
        timestamp: Date.now(),
        orderId: placedOrder.id,
        tableNumber,
        type: 'NEW' as const,
        items: cart,
      };

      const restaurantDetails = {
        name: settings?.restaurantName || 'Hotel',
        address: settings?.address,
        phone: settings?.phone,
        gstin: settings?.gstin,
        fssai: settings?.fssai,
      };

      // Immediate silent print triggers (runs completely offline via local electronAPI or iframe)
      const kitchenPrinter = settings?.printer?.kitchenPrinterName || settings?.printer?.windowsPrinterName || '';
      const frontDeskPrinter = settings?.printer?.frontDeskPrinterName || settings?.printer?.windowsPrinterName || '';

      if (printType === 'kot') {
        PrinterService.printKOT(kotData, false, {
          ...settings?.printer,
          windowsPrinterName: kitchenPrinter,
        });
        if (!isPlacedOffline) recordOrderPrint(placedOrder.id, 'kot').catch(() => {});
      } else if (printType === 'bill') {
        PrinterService.printCustomerBill(placedOrder, restaurantDetails, false, {
          ...settings?.printer,
          windowsPrinterName: frontDeskPrinter,
        });
        if (!isPlacedOffline) recordOrderPrint(placedOrder.id, 'bill').catch(() => {});
      } else if (printType === 'both') {
        // 1. Send KOT to Kitchen Printer
        PrinterService.printKOT(kotData, false, {
          ...settings?.printer,
          windowsPrinterName: kitchenPrinter,
        });
        if (!isPlacedOffline) recordOrderPrint(placedOrder.id, 'kot').catch(() => {});

        // 2. Send tickets to Front Desk Printer according to Front Desk print mode
        if (settings?.printer?.frontDeskPrintMode === 'kot_and_bill') {
          PrinterService.printKOTAndBill(kotData, placedOrder, restaurantDetails, {
            ...settings?.printer,
            windowsPrinterName: frontDeskPrinter,
          });
        } else {
          PrinterService.printCustomerBill(placedOrder, restaurantDetails, false, {
            ...settings?.printer,
            windowsPrinterName: frontDeskPrinter,
          });
        }
        if (!isPlacedOffline) recordOrderPrint(placedOrder.id, 'bill').catch(() => {});
      }

      const invTag = placedOrder.invoiceNo ? ` [Inv #${placedOrder.invoiceNo}]` : '';
      const toastMsg = isPlacedOffline
        ? `Order ${placedOrder.id} saved offline & printed! (Queued for auto-sync)`
        : printType === 'both'
          ? `Order ${placedOrder.id}${invTag} placed! Printing KOT & Bill...`
          : `Order ${placedOrder.id}${invTag} placed successfully!`;

      setSuccessToast(toastMsg);
      setTimeout(() => setSuccessToast(''), 4000);

      try {
        if ('BroadcastChannel' in window) {
          const bc = new BroadcastChannel('hotel_pos_auto_print');
          bc.postMessage({ type: 'ORDER_CREATED', orderId: placedOrder.id });
          bc.close();
        }
      } catch {
        // ignore
      }

      if (status === 'Completed') {
        const justSettledId = settlingOrderId;
        setSettlingOrderId(null);
        setIsNewClientMode(false);
        clearCart();
        const cleanT = tableNumber.toLowerCase().replace(/^table\s*/, '').trim();
        const fresh = await getOrders();
        setLiveOrders(fresh);

        // Check if there are remaining seated clients on this table
        const remainingOnT = fresh.filter((o: any) =>
          !o.isSettled &&
          o.status !== 'Cancelled' &&
          !(o.status === 'Completed' && o.invoiceNo) &&
          o.id !== justSettledId &&
          String(o.tableNumber || '').toLowerCase().replace(/^table\s*/, '').trim() === cleanT
        );

        if (remainingOnT.length > 0) {
          handleLoadClientOrder(remainingOnT[0]);
          setSuccessToast(`Client settled! Switched to remaining client (${remainingOnT[0].customerName || 'Client'}) on Table ${tableNumber}.`);
        } else {
          setSuccessToast(`Table ${tableNumber} is now fully vacant!`);
        }
      } else {
        // Order remains active on the table (running KOT or saved)
        if (placedOrder?.id) {
          setSettlingOrderId(placedOrder.id);
          setIsNewClientMode(false);
        }
        getOrders().then(setLiveOrders).catch(() => {});
      }

      if (isPlacedOffline) {
        setInvoiceNo(OfflineStorage.getNextOfflineInvoiceNo());
      } else {
        getNextInvoiceNumber()
          .then(setInvoiceNo)
          .catch(() => {
            setInvoiceNo(OfflineStorage.getNextOfflineInvoiceNo());
          });
      }
    } catch (e: any) {
      console.error('POS order execution error:', e);
      setSuccessToast('Order processed locally with emergency recovery');
      setTimeout(() => setSuccessToast(''), 4000);
    } finally {
      setIsSubmitting(false);
    }
  };

  // 1-Click Instant Cash Checkout & Settle (Prints both KOT and Bill separately at one click)
  const handleQuickCashSettle = async () => {
    setPaymentMode('Cash');
    await handleSubmitOrder('Completed', 'both', 'Cash');
  };

  // Navigate table numbers using Arrow keys or chevron buttons
  const changeTableByDelta = (delta: number) => {
    if (tableList.length === 0) return;

    if (orderType === 'Takeaway') {
      setOrderType('Dine-In');
      const target = delta > 0 ? tableList[0] : tableList[tableList.length - 1];
      handleSelectTable(target);
      setTimeout(() => {
        document.getElementById(`table-btn-${target}`)?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
          inline: 'center',
        });
      }, 30);
      return;
    }

    const currentIndex = tableList.indexOf(tableNumber);
    let nextIndex: number;

    if (currentIndex === -1) {
      nextIndex = 0;
    } else {
      nextIndex = currentIndex + delta;
      if (nextIndex < 0) {
        nextIndex = tableList.length - 1; // loop around
      } else if (nextIndex >= tableList.length) {
        nextIndex = 0; // loop around
      }
    }

    const newTable = tableList[nextIndex];
    handleSelectTable(newTable);

    setTimeout(() => {
      document.getElementById(`table-btn-${newTable}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center',
      });
    }, 30);
  };

  // Keyboard shortcuts handler for rapid POS counter operations
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isTyping = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName);

      // Arrow keys to change table number (Left / Right / Up / Down)
      if (
        (!isTyping && (e.key === 'ArrowRight' || e.key === 'ArrowUp')) ||
        (e.altKey && e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        changeTableByDelta(1);
      } else if (
        (!isTyping && (e.key === 'ArrowLeft' || e.key === 'ArrowDown')) ||
        (e.altKey && e.key === 'ArrowLeft')
      ) {
        e.preventDefault();
        changeTableByDelta(-1);
      } else if (e.key === 'F1') {
        e.preventDefault();
        setPaymentMode('Cash');
      } else if (e.key === 'F2') {
        e.preventDefault();
        setPaymentMode('UPI');
      } else if (e.key === 'F3' || (!isTyping && e.key === '/')) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (e.key === 'F4') {
        e.preventDefault();
        if (cart.length > 0 && !isSubmitting) {
          handleSubmitOrder('Completed', 'bill');
        }
      } else if (e.key === 'F8') {
        e.preventDefault();
        if (cart.length > 0 && !isSubmitting) {
          handleSubmitOrder('New', 'kot');
        }
      } else if (e.altKey && (e.key === 'q' || e.key === 'Q')) {
        e.preventDefault();
        if (cart.length > 0 && !isSubmitting) {
          handleQuickCashSettle();
        }
      } else if (e.key === 'Escape') {
        if (searchQuery) setSearchQuery('');
        if (showShortcutsModal) setShowShortcutsModal(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cart, isSubmitting, searchQuery, showShortcutsModal, tableNumber, orderType, tableList]);

  // Manual Sync trigger
  const handleManualSync = async () => {
    setSuccessToast('Checking connection and syncing offline orders...');
    const res = await offlineSyncEngine.triggerSync();
    if (res.success && res.syncedOrdersCount > 0) {
      setSuccessToast(`Synced ${res.syncedOrdersCount} offline order(s) successfully!`);
    } else if (res.errors.length > 0) {
      setSuccessToast(`Sync note: ${res.errors[0]}`);
    } else {
      setSuccessToast(res.success ? 'All orders are in sync!' : 'Server unreachable');
    }
    setTimeout(() => setSuccessToast(''), 4000);
  };

  return (
    <div className="flex flex-col h-full flex-1 min-h-0 gap-2 sm:gap-2.5 overflow-hidden select-none relative">
      {/* Top Bar: Dynamic Hotel Title, Order Type & Dynamic Table Selection */}
      <div className="bg-gradient-to-r from-card via-card/95 to-card border border-border/80 rounded-2xl p-2 sm:p-2.5 shadow-xs flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          {/* Dynamic Hotel Name Title */}
          <div className="flex items-center gap-2.5 pr-3 border-r border-border/80">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center font-black text-xs shadow-xs">
              {(settings?.restaurantName || 'H').slice(0, 2).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <h1 className="text-xs font-black tracking-wider uppercase text-foreground leading-none">
                  {settings?.restaurantName || 'Hotel'}
                </h1>
              </div>
              <span className="text-[10px] text-muted-foreground font-bold">POS Billing Terminal</span>
            </div>
          </div>

          {/* Dine-In vs Takeaway Selector */}
          <div className="flex bg-muted/80 p-0.5 rounded-xl border border-border">
            <button
              onClick={() => handleOrderTypeChange('Dine-In')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${orderType === 'Dine-In'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
                }`}
            >
              <UtensilsCrossed className="w-3.5 h-3.5" />
              <span>Dine-In</span>
            </button>
            <button
              onClick={() => handleOrderTypeChange('Takeaway')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${orderType === 'Takeaway'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
                }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>Takeaway</span>
            </button>
          </div>

          {/* Dynamic Table Buttons or Parcel Token Input */}
          {orderType === 'Dine-In' ? (
            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-1 bg-muted/40 p-0.5 rounded-xl border border-border/80">
                <button
                  type="button"
                  onClick={() => changeTableByDelta(-1)}
                  className="w-6 h-6 rounded-lg bg-card hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors shrink-0 shadow-2xs"
                  title="Previous Table (← Left Arrow)"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <div className="flex items-center gap-1 overflow-x-auto max-w-[240px] sm:max-w-md lg:max-w-lg py-0.5 scrollbar-thin">
                  {tableList.map(t => {
                    const isSelected = tableNumber === t;
                    const cleanT = t.toLowerCase();
                    const ordersOnT = activeOrdersByTable.get(cleanT) || [];
                    const isOccupied = ordersOnT.length > 0;
                    const hasMulti = ordersOnT.length > 1;
                    const tableTotal = ordersOnT.reduce((acc, o) => acc + (Number(o.totalAmount) || 0), 0);

                    return (
                      <button
                        key={t}
                        id={`table-btn-${t}`}
                        onClick={() => handleSelectTable(t)}
                        title={`Table ${t}${isOccupied ? ` • Occupied: ${ordersOnT.length} bill(s) (₹${tableTotal})` : ' • Available'}`}
                        className={`relative px-2.5 py-1 rounded-lg text-xs font-black transition-all shrink-0 flex items-center gap-1.5 cursor-pointer ${
                          isSelected
                            ? 'bg-amber-500 text-white shadow-xs scale-105 ring-2 ring-amber-300 dark:ring-amber-700'
                            : isOccupied
                              ? hasMulti
                                ? 'bg-orange-500/20 border-2 border-orange-500/60 text-orange-800 dark:text-orange-200 hover:bg-orange-500/30'
                                : 'bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
                              : 'bg-card hover:bg-muted text-foreground'
                        }`}
                      >
                        {isOccupied && (
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${hasMulti ? 'bg-orange-500 animate-ping' : 'bg-amber-500 animate-pulse'}`} />
                        )}
                        <span>T{t}</span>
                        {isOccupied && (
                          <span className="text-[10px] opacity-80">
                            {hasMulti ? `${ordersOnT.length}B ₹${tableTotal}` : `₹${tableTotal}`}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => changeTableByDelta(1)}
                  className="w-6 h-6 rounded-lg bg-card hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors shrink-0 shadow-2xs"
                  title="Next Table (→ Right Arrow)"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Custom Table Input */}
              <div className="flex items-center gap-1 text-xs">
                <input
                  type="text"
                  value={tableNumber}
                  onChange={e => setTableNumber(e.target.value)}
                  placeholder="T#"
                  className="w-14 bg-background border border-border rounded-xl px-2 py-1 text-xs font-black text-center text-foreground focus:outline-hidden focus:ring-1 focus:ring-blue-500 shadow-2xs placeholder:text-muted-foreground"
                  title="Custom Table Number"
                />
              </div>

              {/* Seating & Multi-Client Manager Button */}
              <button
                type="button"
                onClick={() => setIsTableSeatingModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-200 text-xs font-black transition-all cursor-pointer shadow-2xs active:scale-95 shrink-0"
                title="Open Table Seating & Multi-Client Manager"
              >
                <Users className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Seating ({totalOccupiedTablesCount} Occ / {totalSeatedClientsCount} Clients)</span>
              </button>

              {/* Dynamic Seating & Multi-Client Controls for Selected Table */}
              {(() => {
                const cleanSelectedTable = tableNumber.toLowerCase().replace(/^table\s*/, '').trim();
                const ordersOnTable = activeOrdersByTable.get(cleanSelectedTable) || [];
                const combinedTotal = ordersOnTable.reduce((acc, o) => acc + (Number(o.totalAmount) || 0), 0);

                if (ordersOnTable.length === 0) {
                  return (
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 rounded-xl text-xs font-bold shadow-2xs">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        <span>Table {tableNumber}: Available</span>
                      </div>
                      <input
                        type="text"
                        value={customerName}
                        onChange={e => setCustomerName(e.target.value)}
                        placeholder="Client / Guest Name (Optional)"
                        className="w-44 bg-background border border-border rounded-xl px-2.5 py-1 text-xs font-bold text-foreground focus:outline-hidden focus:ring-1 focus:ring-blue-500 shadow-2xs placeholder:text-muted-foreground"
                        title="Customer or Seat Name"
                      />
                    </div>
                  );
                }

                return (
                  <div className="flex items-center gap-2 flex-wrap">
                    {/* Seated Clients List */}
                    <div className="flex items-center gap-1.5 overflow-x-auto max-w-[340px] sm:max-w-md py-0.5 scrollbar-thin">
                      {ordersOnTable.map((clientOrd, idx) => {
                        const isLoaded = settlingOrderId === clientOrd.id;
                        const clientLabel = clientOrd.customerName || `Client ${idx + 1}`;

                        return (
                          <div
                            key={clientOrd.id}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold transition-all shadow-2xs shrink-0 ${
                              isLoaded
                                ? 'bg-blue-600 text-white border-blue-600 ring-2 ring-blue-300 dark:ring-blue-800'
                                : 'bg-card hover:bg-muted text-foreground border-border'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleLoadClientOrder(clientOrd)}
                              className="flex items-center gap-1.5 cursor-pointer text-left"
                              title={`Click to load ${clientLabel}'s bill`}
                            >
                              <Users className="w-3 h-3 opacity-80" />
                              <span className="truncate max-w-[90px]">{clientLabel}</span>
                              <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded ${
                                isLoaded ? 'bg-white/20 text-white' : 'bg-muted text-foreground font-black'
                              }`}>
                                ₹{clientOrd.totalAmount}
                              </span>
                              {isLoaded && (
                                <span className="text-[9px] bg-emerald-500 text-white px-1 rounded font-black">
                                  ✓
                                </span>
                              )}
                            </button>

                            {/* Rename client */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActionModalConfig({
                                  type: 'rename',
                                  tableNumber,
                                  orders: [clientOrd],
                                  title: `Rename Client (${clientLabel})`,
                                });
                              }}
                              className={`p-0.5 rounded-md transition-colors cursor-pointer ${
                                isLoaded
                                  ? 'hover:bg-white/20 text-white/80 hover:text-white'
                                  : 'hover:bg-purple-500/20 text-muted-foreground hover:text-purple-600'
                              }`}
                              title={`Rename ${clientLabel}`}
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>

                            {/* Transfer client */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActionModalConfig({
                                  type: 'transfer',
                                  tableNumber,
                                  orders: [clientOrd],
                                  title: `Transfer ${clientLabel} to Another Table`,
                                });
                              }}
                              className={`p-0.5 rounded-md transition-colors cursor-pointer ${
                                isLoaded
                                  ? 'hover:bg-white/20 text-white/80 hover:text-white'
                                  : 'hover:bg-blue-500/20 text-muted-foreground hover:text-blue-600'
                              }`}
                              title={`Transfer ${clientLabel} to another table`}
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                            </button>

                            {/* Settle this client bill separately */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleClearClientInPOS(clientOrd);
                              }}
                              className={`px-1.5 py-0.5 rounded-lg transition-all cursor-pointer ml-0.5 text-[10px] font-black flex items-center gap-1 ${
                                isLoaded
                                  ? 'bg-emerald-500 text-white hover:bg-emerald-600 shadow-2xs'
                                  : 'bg-emerald-500/15 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-300 hover:text-white border border-emerald-500/30'
                              }`}
                              title={`Settle ${clientLabel}'s bill separately with Cash / UPI / Card / Split`}
                            >
                              <Banknote className="w-3 h-3" />
                              <span>Settle</span>
                            </button>

                            {/* Cancel client order */}
                            <button
                              type="button"
                              onClick={async (e) => {
                                e.stopPropagation();
                                const reason = prompt(
                                  `Cancel Order ${clientOrd.id} for ${clientLabel}?\nEnter cancellation reason (optional):`,
                                  'Customer cancelled'
                                );
                                if (reason === null) return;
                                const cleanReason = reason.trim() || 'Cancelled by cashier';
                                try {
                                  await updateOrderStatus(clientOrd.id, 'Cancelled', cleanReason);
                                  try {
                                    await PrinterService.printKOTCancellation({
                                      id: clientOrd.id,
                                      tableNumber,
                                      items: clientOrd.items,
                                    });
                                  } catch (printErr) {
                                    console.warn('Failed to print cancellation ticket:', printErr);
                                  }
                                  if (settlingOrderId === clientOrd.id) {
                                    setSettlingOrderId(null);
                                    clearCart();
                                    setCustomerName('');
                                  }
                                  const fresh = await getOrders();
                                  setLiveOrders(fresh);
                                  setSuccessToast(`Order ${clientOrd.id} cancelled & seat freed`);
                                  setTimeout(() => setSuccessToast(''), 3000);
                                } catch (err: any) {
                                  alert('Failed to cancel order: ' + err.message);
                                }
                              }}
                              className={`p-1 rounded-md transition-colors cursor-pointer ${
                                isLoaded
                                  ? 'hover:bg-white/20 text-white/80 hover:text-white'
                                  : 'hover:bg-rose-500/20 text-muted-foreground hover:text-rose-600'
                              }`}
                              title={`Cancel ${clientLabel}'s order (Sends VOID ticket to kitchen)`}
                            >
                              <X className="w-3 h-3 text-rose-500" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {/* Settle Entire Table Together */}
                    {ordersOnTable.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setActionModalConfig({
                            type: 'settle',
                            tableNumber,
                            orders: ordersOnTable,
                            title: `Settle All ${ordersOnTable.length} Clients on Table ${tableNumber} Together`,
                          });
                        }}
                        className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1 shadow-2xs shrink-0 active:scale-95"
                        title={`Settle all ${ordersOnTable.length} clients together with Cash/UPI/Card/Split`}
                      >
                        <Banknote className="w-3 h-3" />
                        <span>Settle Together (₹{ordersOnTable.reduce((acc, o) => acc + (Number(o.totalAmount) || 0), 0)})</span>
                      </button>
                    )}

                    {/* + Add Client to Table Button */}
                    <button
                      type="button"
                      onClick={() => handleStartNewClientOnTable(tableNumber)}
                      className={`px-2.5 py-1 rounded-xl text-xs font-black border transition-all cursor-pointer flex items-center gap-1 shadow-2xs shrink-0 active:scale-95 ${
                        isNewClientMode
                          ? 'bg-emerald-600 text-white border-emerald-600 animate-pulse'
                          : 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-200 border-amber-500/30'
                      }`}
                      title={`Seat another client at Table ${tableNumber}`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isNewClientMode ? `Adding ${customerName || 'Client'}...` : `+ Add Client ${ordersOnTable.length + 1}`}</span>
                    </button>

                    {/* Clear Entire Table Button */}
                    <button
                      type="button"
                      onClick={() => handleClearTableInPOS(tableNumber)}
                      className="px-2.5 py-1 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1 shadow-2xs shrink-0 active:scale-95"
                      title={`Clear all ${ordersOnTable.length} clients on Table ${tableNumber}`}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span className="hidden sm:inline">Clear Table</span>
                    </button>

                    {/* 1-Click Merge (if multiple clients want to combine) */}
                    {ordersOnTable.length > 1 && (
                      <button
                        type="button"
                        disabled={isMergingTable}
                        onClick={() => handleMergeCurrentTable(cleanSelectedTable)}
                        className="px-2 py-1 bg-purple-500/10 hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/30 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shadow-2xs shrink-0 active:scale-95"
                        title="Merge all client bills on this table"
                      >
                        <Zap className="w-3 h-3" />
                        <span>{isMergingTable ? '...' : 'Merge'}</span>
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <div className="bg-amber-500/10 text-amber-600 dark:text-amber-400 px-3 py-1 rounded-xl text-xs font-bold border border-amber-500/30 shadow-2xs flex items-center gap-1.5">
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>Parcel Order</span>
              </div>
              <input
                type="text"
                value={customerName}
                onChange={e => setCustomerName(e.target.value)}
                placeholder="Customer Name / Token # (Optional)"
                className="w-48 sm:w-56 bg-background border border-border rounded-xl px-2.5 py-1 text-xs font-bold text-foreground focus:outline-hidden focus:ring-1 focus:ring-amber-500 shadow-2xs placeholder:text-muted-foreground"
              />
            </div>
          )}
        </div>

        {/* Invoice info & Action Shortcuts */}
        <div className="flex items-center gap-2 text-xs">
          {/* Offline / Online Network Indicator Pill */}
          {syncState.status === 'syncing' ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30 text-xs font-bold shadow-2xs">
              <RefreshCw className="w-3.5 h-3.5 text-blue-600 animate-spin" />
              <span>Syncing...</span>
            </div>
          ) : syncState.status === 'offline' ? (
            <button
              onClick={handleManualSync}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-200 border border-amber-500/30 text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-95"
              title="Working Offline. Click to test connection and sync pending orders now."
            >
              <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>
                Offline {syncState.pendingCount > 0 ? `(${syncState.pendingCount} Queued)` : ''}
              </span>
              <span className="text-[10px] underline ml-0.5 opacity-80">Sync</span>
            </button>
          ) : syncState.pendingCount > 0 ? (
            <button
              onClick={handleManualSync}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 text-blue-800 dark:text-blue-200 border border-blue-500/30 text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-95"
              title="Online. Pending orders queued for sync. Click to sync immediately."
            >
              <RefreshCw className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>
                Online • {syncState.pendingCount} to Sync
              </span>
            </button>
          ) : (
            <div
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 text-xs font-bold shadow-2xs"
              title="Connected to server. Offline-first protection active."
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <Wifi className="w-3 h-3 text-emerald-600" />
              <span className="hidden sm:inline">Online</span>
            </div>
          )}

          {settlingOrderId && (
            <div className="flex items-center gap-1.5 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25 px-2.5 py-1 rounded-xl shadow-2xs" title={`Active Table Order: ${settlingOrderId}`}>
              <Tag className="w-3.5 h-3.5 text-indigo-500" />
              <span className="text-[11px] font-bold">Order:</span>
              <span className="font-mono font-bold">
                {settlingOrderId}
              </span>
            </div>
          )}

          <div className="flex items-center gap-1.5 bg-muted/60 px-2.5 py-1 rounded-xl border border-border/60 shadow-2xs" title={`Next Tax Invoice to be generated upon settlement: #${invoiceNo}`}>
            <Receipt className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span className="text-muted-foreground font-medium">Inv:</span>
            <span className="font-mono font-bold text-foreground">
              #{invoiceNo}
            </span>
          </div>

          {/* Quick Swiggy Switcher Button */}
          <div className="hidden sm:flex items-center gap-1.5 border-l border-r border-border/80 px-2">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && (window as any).electronAPI?.switchTab) {
                  (window as any).electronAPI.switchTab('swiggy');
                } else {
                  router.push('/admin/swiggy');
                }
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-orange-500/10 hover:bg-orange-500/20 text-orange-600 dark:text-orange-400 border border-orange-500/30 text-xs font-bold transition-all cursor-pointer shadow-2xs active:scale-95"
              title="Switch to Swiggy Partner (Ctrl+2)"
            >
              <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
              <span>Swiggy</span>
            </button>
          </div>

          {/* Active Device Printer Selector Button */}
          <button
            onClick={() => setShowPrinterSelectorModal(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-blue-500/20 bg-blue-500/5 hover:bg-blue-500/15 text-blue-700 dark:text-blue-300 font-bold transition-all cursor-pointer shadow-2xs"
            title="Select & configure thermal printer for this device"
          >
            <Printer className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span className="max-w-[110px] truncate text-[11px]">
              {currentDevicePrinter || 'Select Printer'}
            </span>
          </button>

          <button
            onClick={() => setShowShortcutsModal(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-border bg-background hover:bg-muted text-muted-foreground hover:text-foreground font-medium transition-colors cursor-pointer"
            title="Keyboard Shortcuts (F1, F2, F4, F8)"
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Shortcuts</span>
          </button>
        </div>
      </div>

      {/* Separate Bills Management Panel: Prominently displayed whenever 2+ separate bills exist on this table */}
      {orderType === 'Dine-In' && (() => {
        const cleanSelectedTable = tableNumber.toLowerCase().replace(/^table\s*/, '').trim();
        const ordersOnTable = activeOrdersByTable.get(cleanSelectedTable) || [];
        if (ordersOnTable.length <= 1) return null;
        const combinedTotal = ordersOnTable.reduce((acc, o) => acc + (Number(o.totalAmount) || 0), 0);

        return (
          <div className="bg-amber-500/10 border-2 border-amber-500/40 rounded-2xl p-2.5 shadow-xs shrink-0 space-y-2 max-h-36 overflow-y-auto">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-ping shrink-0" />
                <span className="text-xs font-black text-amber-950 dark:text-amber-100 flex items-center gap-1.5 flex-wrap">
                  <span>⚠️ {ordersOnTable.length} Separate Bills on Table {tableNumber}</span>
                  <span className="text-muted-foreground font-normal">
                    ({ordersOnTable.map((o) => o.customerName ? `${o.customerName} (${o.id})` : o.id).join(' + ')})
                  </span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-300 font-mono">
                    • Total: ₹{combinedTotal}
                  </span>
                </span>
                <span className="text-[11px] text-muted-foreground hidden lg:inline">
                  &mdash; Settle individually below or settle all together
                </span>
              </div>

              {/* Table-wide Actions */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setActionModalConfig({
                      type: 'settle',
                      tableNumber,
                      orders: ordersOnTable,
                      title: `Settle All ${ordersOnTable.length} Bills on Table ${tableNumber} Together`,
                    });
                  }}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs active:scale-95"
                  title="Settle all separate bills on this table in one go"
                >
                  <Banknote className="w-3.5 h-3.5" />
                  <span>Settle Both Together (₹{combinedTotal})</span>
                </button>

                <button
                  type="button"
                  disabled={isMergingTable}
                  onClick={() => handleMergeCurrentTable(cleanSelectedTable)}
                  className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs active:scale-95 disabled:opacity-50"
                  title="Merge all separate bills into 1 unified bill"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{isMergingTable ? 'Merging...' : '1-Click Merge'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleStartNewClientOnTable(tableNumber)}
                  className="px-3 py-1.5 bg-card hover:bg-muted text-foreground border border-border rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs active:scale-95"
                  title="Seat another customer at this table"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Bill #{ordersOnTable.length + 1}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsTableSeatingModalOpen(true)}
                  className="p-1.5 bg-card hover:bg-muted text-muted-foreground hover:text-foreground border border-border rounded-xl transition-all cursor-pointer"
                  title="Open Seating Manager"
                >
                  <Users className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Individual Bills Cards with direct Settle and Load options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {ordersOnTable.map((billOrd, idx) => {
                const isLoaded = settlingOrderId === billOrd.id;
                const clientLabel = billOrd.customerName || `Client ${idx + 1}`;

                return (
                  <div
                    key={billOrd.id}
                    className={`p-3 rounded-xl border transition-all flex flex-col justify-between gap-2 shadow-2xs ${
                      isLoaded
                        ? 'bg-blue-500/10 border-blue-600 ring-2 ring-blue-300 dark:ring-blue-800'
                        : 'bg-card border-border hover:border-amber-500/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-black text-xs text-foreground truncate">
                            {clientLabel}
                          </span>
                          <span
                            className="text-[10px] font-mono font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-1.5 py-0.5 rounded shadow-2xs"
                            title={`Order ID: ${billOrd.id}`}
                          >
                            ORD: {billOrd.id.length > 16 ? billOrd.id.slice(0, 14) + '…' : billOrd.id}
                          </span>
                          {billOrd.invoiceNo && (
                            <span className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 rounded shadow-2xs">
                              Inv: #{billOrd.invoiceNo}
                            </span>
                          )}
                          {isLoaded && (
                            <span className="text-[9px] font-black bg-blue-600 text-white px-1.5 py-0.2 rounded-full">
                              Active in Cart ✓
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {billOrd.items?.length || 0} item{(billOrd.items?.length || 0) === 1 ? '' : 's'}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono font-black text-sm text-foreground">
                          ₹{billOrd.totalAmount}
                        </span>
                      </div>
                    </div>

                    {/* Action buttons for this specific bill */}
                    <div className="flex items-center gap-1.5 pt-2 border-t border-border/60">
                      <button
                        type="button"
                        onClick={() => handleLoadClientOrder(billOrd)}
                        className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 ${
                          isLoaded
                            ? 'bg-blue-600 text-white shadow-2xs'
                            : 'bg-muted hover:bg-muted/80 text-foreground border border-border'
                        }`}
                        title={`Load ${clientLabel} (Order: ${billOrd.id}) into POS Cart`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{isLoaded ? 'Loaded ✓' : 'Load / View'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActionModalConfig({
                            type: 'settle',
                            tableNumber,
                            orders: [billOrd],
                            title: `Settle ${clientLabel} (Order: ${billOrd.id} - ₹${billOrd.totalAmount})`,
                          });
                        }}
                        className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1 shadow-2xs active:scale-95"
                        title={`Settle ${clientLabel} separately with Cash / UPI / Card / Split`}
                      >
                        <Banknote className="w-3.5 h-3.5" />
                        <span>Settle Bill</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActionModalConfig({
                            type: 'transfer',
                            tableNumber,
                            orders: [billOrd],
                            title: `Transfer ${clientLabel} (Order: ${billOrd.id}) to Another Table`,
                          });
                        }}
                        className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-blue-600 border border-transparent hover:border-border transition-colors cursor-pointer"
                        title="Transfer bill to another table"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActionModalConfig({
                            type: 'rename',
                            tableNumber,
                            orders: [billOrd],
                            title: `Rename ${clientLabel} (Order: ${billOrd.id})`,
                          });
                        }}
                        className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-purple-600 border border-transparent hover:border-border transition-colors cursor-pointer"
                        title="Rename client"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* New Client Seating Banner */}
      {isNewClientMode && orderType === 'Dine-In' && (
        <div className="bg-emerald-500/10 border-2 border-emerald-500/30 rounded-2xl px-4 py-2 flex items-center justify-between gap-3 text-xs text-emerald-950 dark:text-emerald-100 shadow-xs shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping shrink-0" />
            <span>
              Punching new order for <strong>{customerName || 'New Client'}</strong> at <strong>Table {tableNumber}</strong> &mdash; Select dishes from catalog below!
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsNewClientMode(false);
              const cleanT = tableNumber.toLowerCase().replace(/^table\s*/, '').trim();
              const ordersOnT = activeOrdersByTable.get(cleanT) || [];
              if (ordersOnT.length > 0) {
                handleLoadClientOrder(ordersOnT[0]);
              } else {
                clearCart();
              }
            }}
            className="px-2.5 py-1 bg-background hover:bg-muted text-foreground border border-border rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0"
          >
            Cancel New Client
          </button>
        </div>
      )}

      {/* Mobile & Tablet Responsive View Switcher (Visible only on screens < lg) */}
      <div className="lg:hidden flex items-center bg-muted/60 p-1 rounded-2xl border border-border/80 shrink-0 gap-1 shadow-2xs">
        <button
          type="button"
          onClick={() => setMobileTab('catalog')}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
            mobileTab === 'catalog'
              ? 'bg-card text-foreground shadow-xs ring-1 ring-border'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <UtensilsCrossed className="w-4 h-4 text-blue-500" />
          <span>Menu Catalog</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('cart')}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 relative cursor-pointer ${
            mobileTab === 'cart'
              ? 'bg-card text-foreground shadow-xs ring-1 ring-border'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <ShoppingBag className="w-4 h-4 text-emerald-500" />
          <span>Cart & Settle</span>
          {cart.length > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-black bg-emerald-600 text-white shadow-2xs">
              {cart.reduce((a, b) => a + b.quantity, 0)} • ₹{grandTotal}
            </span>
          )}
        </button>
      </div>

      {/* Main Container: Left Catalog, Right Cart & Settlement */}
      <div className="flex flex-col lg:flex-row gap-2 sm:gap-2.5 flex-1 min-h-0 overflow-hidden">
        {/* LEFT COLUMN: Catalog */}
        <div className={`flex-1 min-w-0 flex-col h-full min-h-0 bg-card border border-border rounded-2xl overflow-hidden shadow-xs ${mobileTab === 'catalog' ? 'flex' : 'hidden'} lg:flex`}>
          {/* Search & Category Filter */}
          <div className="p-3 border-b border-border space-y-2 bg-muted/20 shrink-0">
            {/* Search Input */}
            <div className="relative">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Search food, initials (cm, cc), or #ID... (/ to focus, ↑↓ nav, ↵ add)"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                className="w-full bg-background border border-border rounded-xl pl-10 pr-24 py-2 text-sm text-foreground focus:outline-hidden focus:ring-2 focus:ring-blue-500 placeholder:text-muted-foreground shadow-2xs font-medium"
              />
              <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                {searchQuery ? (
                  <>
                    <span className="hidden sm:inline-flex items-center text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 border border-blue-300 dark:border-blue-800">
                      ↵ Add
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setHighlightedIndex(0);
                        searchInputRef.current?.focus();
                      }}
                      className="p-1 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                      title="Clear search (Esc)"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </>
                ) : (
                  <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-semibold text-muted-foreground bg-muted rounded border border-border">
                    /
                  </kbd>
                )}
              </div>
            </div>

            {/* Typo Correction Banner */}
            {typoCorrection && (
              <div className="flex items-center justify-between px-3 py-1.5 bg-amber-500/10 border border-amber-500/25 rounded-xl text-xs text-amber-800 dark:text-amber-300 animate-in fade-in">
                <span className="flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    Matched <strong>&ldquo;{typoCorrection.corrected}&rdquo;</strong> for typo &ldquo;{typoCorrection.original}&rdquo;
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setSearchQuery(typoCorrection.original)}
                  className="text-[11px] font-bold underline hover:opacity-80 ml-2 cursor-pointer"
                >
                  Keep exact
                </button>
              </div>
            )}

            {/* Quick 1-tap keyword chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin text-xs">
              <span className="text-[11px] font-black uppercase tracking-wider text-muted-foreground/70 shrink-0 flex items-center gap-1">
                <Zap className="w-3 h-3 text-amber-500" />
                Quick:
              </span>
              {POS_QUICK_KEYWORDS.map(chip => {
                const isActive = searchQuery.toLowerCase() === chip.toLowerCase();
                return (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => {
                      if (isActive) {
                        setSearchQuery('');
                      } else {
                        setSearchQuery(chip);
                        searchInputRef.current?.focus();
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg font-bold text-xs shrink-0 transition-all cursor-pointer ${
                      isActive
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-background hover:bg-muted text-foreground/80 border border-border hover:border-blue-400'
                    }`}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>

            {/* Search active status notice */}
            {searchQuery && (
              <div className="flex items-center justify-between text-[11px] text-muted-foreground px-1">
                <span>
                  Found <strong className="text-foreground font-bold">{filteredItems.length}</strong> matching dish{filteredItems.length === 1 ? '' : 'es'} (all categories)
                </span>
                <span className="hidden sm:inline text-muted-foreground/80">
                  <kbd className="px-1 py-0.2 bg-muted rounded font-mono font-bold">↑</kbd> <kbd className="px-1 py-0.2 bg-muted rounded font-mono font-bold">↓</kbd> navigate • <kbd className="px-1 py-0.2 bg-muted rounded font-mono font-bold">↵</kbd> add
                </span>
              </div>
            )}

            {/* Category horizontal scroll & Dietary Filter */}
            <div className="flex items-center justify-between gap-2 overflow-x-auto pb-1 scrollbar-thin">
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => setSelectedCategory('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${selectedCategory === 'all'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-background border border-border text-muted-foreground hover:text-foreground'
                    }`}
                >
                  All ({menuItems.length})
                </button>
                {menuCategories.map(cat => (
                  <button
                    key={cat.id}
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${selectedCategory === cat.id
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-background border border-border text-muted-foreground hover:text-foreground'
                      }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>

              {/* Fast Veg / Non-Veg Segmented Toggle */}
              <div className="flex items-center bg-muted/80 p-0.5 rounded-xl border border-border shrink-0 text-xs">
                <button
                  onClick={() => setDietaryFilter('all')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-black transition-all ${
                    dietaryFilter === 'all'
                      ? 'bg-card text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  All
                </button>
                <button
                  onClick={() => setDietaryFilter('Veg')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                    dietaryFilter === 'Veg'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-emerald-600 dark:text-emerald-400 hover:text-emerald-700'
                  }`}
                  title="Show Veg items only"
                >
                  <span className={`w-3 h-3 rounded-xs border flex items-center justify-center p-0.5 ${dietaryFilter === 'Veg' ? 'border-white' : 'border-emerald-600'}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${dietaryFilter === 'Veg' ? 'bg-white' : 'bg-emerald-600'}`} />
                  </span>
                  <span>Veg</span>
                </button>
                <button
                  onClick={() => setDietaryFilter('Non-Veg')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                    dietaryFilter === 'Non-Veg'
                      ? 'bg-red-600 text-white shadow-2xs'
                      : 'text-red-600 dark:text-red-400 hover:text-red-700'
                  }`}
                  title="Show Non-Veg items only"
                >
                  <span className={`w-3 h-3 rounded-xs border flex items-center justify-center p-0.5 ${dietaryFilter === 'Non-Veg' ? 'border-white' : 'border-red-600'}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${dietaryFilter === 'Non-Veg' ? 'bg-white' : 'bg-red-600'}`} />
                  </span>
                  <span>Non-Veg</span>
                </button>
              </div>
            </div>
          </div>

          {/* Menu Items Grid */}
          <div className="p-2 sm:p-2.5 flex-1 min-h-0 overflow-y-auto">
            {filteredItems.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-muted-foreground py-16">
                <UtensilsCrossed className="w-10 h-10 opacity-30 mb-2" />
                <p className="text-sm font-medium">No menu items match your search</p>
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="text-xs text-blue-600 font-bold mt-2 hover:underline"
                  >
                    Clear search filter
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
                {filteredItems.map((item, idx) => {
                  const cartItem = cart.find(c => c.id === item.id);
                  const isVeg = item.dietary === 'Veg';
                  const isHighlighted = idx === highlightedIndex && searchQuery.trim().length > 0;
                  return (
                    <div
                      key={item.id}
                      id={`pos-catalog-item-${idx}`}
                      onClick={() => addToCart(item)}
                      className={`group relative bg-background border rounded-2xl p-3 flex flex-col justify-between cursor-pointer select-none transition-all active:scale-[0.98] shadow-xs hover:border-blue-500 hover:shadow-md ${isHighlighted
                        ? 'border-blue-600 ring-2 ring-blue-600 bg-blue-50/50 dark:bg-blue-950/40 shadow-md scale-[1.01]'
                        : cartItem
                        ? 'border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/20 dark:bg-blue-950/20'
                        : 'border-border'
                        }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-1.5 gap-1">
                          <span
                            className="inline-flex items-center gap-1.5 text-[11px] font-bold px-1.5 py-0.5 rounded-md bg-muted/60"
                            title={item.dietary || 'Non-Veg'}
                          >
                            <span className={`w-3 h-3 rounded-xs border flex items-center justify-center p-0.5 shrink-0 ${isVeg ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30' : 'border-red-600 bg-red-50 dark:bg-red-950/30'}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${isVeg ? 'bg-emerald-600' : 'bg-red-600'}`} />
                            </span>
                            <span className={isVeg ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
                              {isVeg ? 'Veg' : 'Non-Veg'}
                            </span>
                          </span>

                          <div className="flex items-center gap-1">
                            {isHighlighted && (
                              <span className="bg-blue-600 text-white text-[10px] font-mono font-bold px-1.5 py-0.5 rounded shadow-2xs">
                                ↵ Enter
                              </span>
                            )}
                            <span className="text-[10px] font-mono text-muted-foreground/60" title={`Item ID: #${item.id}`}>
                              #{item.id}
                            </span>
                            {cartItem && (
                              <span className="bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-[11px] font-mono font-black px-2 py-0.5 rounded-md shadow-xs border border-slate-700 dark:border-slate-300">
                                [ {cartItem.quantity}× ]
                              </span>
                            )}
                          </div>
                        </div>
                        <h4 className="font-bold text-sm leading-snug line-clamp-2 text-foreground group-hover:text-blue-600 transition-colors">
                          {item.name}
                        </h4>
                      </div>

                      <div className="flex items-center justify-between mt-3 pt-2 border-t border-border/50">
                        <span className="font-extrabold text-sm text-foreground">
                          ₹{item.price}
                        </span>

                        {/* If already in cart, show quick stepper right on the card */}
                        {cartItem ? (
                          <div
                            onClick={e => e.stopPropagation()}
                            className="flex items-center gap-1 bg-muted/80 rounded-xl p-0.5 border border-border/60 shadow-2xs"
                          >
                            <button
                              onClick={() => updateQuantity(item.id, -1)}
                              className="w-7 h-7 sm:w-6 sm:h-6 rounded-lg bg-background hover:bg-muted-foreground/15 active:scale-95 flex items-center justify-center text-foreground font-bold transition-all shadow-2xs cursor-pointer"
                              title="Decrease quantity"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-6 text-center text-xs font-mono font-black text-foreground">
                              {cartItem.quantity}
                            </span>
                            <button
                              onClick={() => updateQuantity(item.id, 1)}
                              className="w-7 h-7 sm:w-6 sm:h-6 rounded-lg bg-blue-600 hover:bg-blue-700 active:scale-95 flex items-center justify-center text-white font-bold transition-all shadow-2xs cursor-pointer"
                              title="Increase quantity"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="w-8 h-8 sm:w-7 sm:h-7 rounded-xl bg-muted/80 group-hover:bg-blue-600 group-hover:text-white flex items-center justify-center transition-all shadow-2xs active:scale-95">
                            <Plus className="w-4 h-4" />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Real-Time Cart & Settle Panel */}
        <div className={`w-full lg:w-[380px] xl:w-[410px] 2xl:w-[450px] shrink-0 flex-col h-full min-h-0 bg-card border border-border rounded-2xl overflow-hidden shadow-xs ${mobileTab === 'cart' ? 'flex' : 'hidden'} lg:flex`}>
          {/* Cart Header */}
          <div className="p-3 border-b border-border bg-muted/30 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`px-2.5 py-1 rounded-xl text-xs font-bold border shadow-2xs flex items-center gap-1.5 ${
                orderType === 'Dine-In'
                  ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30'
                  : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
              }`}>
                {orderType === 'Dine-In' ? (
                  <>
                    <UtensilsCrossed className="w-3.5 h-3.5" />
                    <span>Table #{tableNumber}</span>
                  </>
                ) : (
                  <>
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>Parcel {customerName ? `(${customerName})` : ''}</span>
                  </>
                )}
              </span>

              {orderType === 'Dine-In' && (
                settlingOrderId ? (
                  <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-lg flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    <span>{customerName || 'Client'} (Loaded ✓)</span>
                  </span>
                ) : isNewClientMode ? (
                  <span className="text-[10px] font-black text-amber-800 dark:text-amber-200 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-lg flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                    <span>{customerName || 'New Client'}</span>
                  </span>
                ) : null
              )}

              <span className="text-xs font-bold text-muted-foreground">
                ({cart.reduce((a, b) => a + b.quantity, 0)} {cart.reduce((a, b) => a + b.quantity, 0) === 1 ? 'item' : 'items'})
              </span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {/* Quick switch between separate bills on this table */}
              {orderType === 'Dine-In' && (() => {
                const cleanT = tableNumber.toLowerCase().replace(/^table\s*/, '').trim();
                const otherOrdersOnTable = (activeOrdersByTable.get(cleanT) || []).filter(o => o.id !== settlingOrderId);
                if (otherOrdersOnTable.length === 0) return null;

                return (
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-muted-foreground font-bold hidden sm:inline">Switch:</span>
                    {otherOrdersOnTable.map((otherOrd, idx) => (
                      <button
                        key={otherOrd.id}
                        type="button"
                        onClick={() => handleLoadClientOrder(otherOrd)}
                        className="px-2 py-0.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-200 border border-amber-500/30 rounded-md text-[10px] font-bold cursor-pointer transition-all active:scale-95"
                        title={`Switch to ${otherOrd.customerName || `Client ${idx + 1}`} (${otherOrd.id})`}
                      >
                        {otherOrd.customerName && otherOrd.customerName !== 'Guest' ? otherOrd.customerName : otherOrd.id} (₹{otherOrd.totalAmount})
                      </button>
                    ))}
                  </div>
                );
              })()}

              {settlingOrderId && (
                <button
                  type="button"
                  onClick={() => {
                    const ord = liveOrders.find(o => o.id === settlingOrderId);
                    if (ord) handleClearClientInPOS(ord);
                  }}
                  className="text-xs text-emerald-700 dark:text-emerald-300 hover:text-emerald-800 font-bold flex items-center gap-1 transition-colors px-2.5 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 shadow-2xs cursor-pointer"
                  title="Settle this loaded bill separately with payment modal"
                >
                  <Banknote className="w-3.5 h-3.5" />
                  <span>Settle Bill</span>
                </button>
              )}

              {cart.length > 0 && (
                <button
                  onClick={clearCart}
                  className="text-xs text-muted-foreground hover:text-foreground font-bold flex items-center gap-1 transition-colors px-2 py-1 rounded-lg hover:bg-muted border border-border shadow-2xs cursor-pointer"
                  title="Empty Cart"
                >
                  <span>Reset Cart</span>
                </button>
              )}
            </div>
          </div>

          {/* Cart Items List with High Contrast & Clear Legibility */}
          <div className="p-2 sm:p-2.5 flex-1 min-h-0 overflow-y-auto space-y-2 bg-muted/15">
            {cart.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-muted-foreground py-12">
                <div className="w-14 h-14 rounded-2xl bg-muted/60 flex items-center justify-center mb-3 text-muted-foreground/60">
                  <ShoppingBag className="w-7 h-7" />
                </div>
                <p className="text-sm font-bold text-foreground">No Items in Order</p>
                <p className="text-xs text-muted-foreground mt-1 text-center max-w-[220px]">
                  Click or tap food items from the menu catalog on the left to add
                </p>
              </div>
            ) : (
              cart.map(item => (
                <div
                  key={item.id}
                  className="bg-card border-2 border-border/80 hover:border-blue-500/60 rounded-xl p-2.5 space-y-2 shadow-xs transition-all"
                >
                  {/* Item Title, FSSAI Dietary Badge, Prominent QTY Badge & Price */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2 flex-1 min-w-0">
                      <span
                        className={`w-3.5 h-3.5 rounded-xs border flex items-center justify-center p-0.5 shrink-0 mt-0.5 ${
                          item.dietary === 'Veg' ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30' : 'border-red-600 bg-red-50 dark:bg-red-950/30'
                        }`}
                        title={item.dietary || 'Non-Veg'}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${item.dietary === 'Veg' ? 'bg-emerald-600' : 'bg-red-600'}`} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center justify-center font-mono font-black text-xs px-2 py-0.5 rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-2xs border border-slate-700 dark:border-slate-300">
                            [ {item.quantity}× ]
                          </span>
                          <span className="font-extrabold text-sm text-foreground leading-snug break-words">
                            {item.name}
                          </span>
                        </div>
                        <span className="text-xs font-semibold text-muted-foreground mt-0.5 block">
                          ₹{item.price} each
                        </span>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-black text-base text-blue-600 dark:text-blue-400 block leading-tight">
                        ₹{(item.price * item.quantity).toFixed(2)}
                      </span>
                    </div>
                  </div>

                  {/* Quantity Stepper, Cooking Note & Delete Button */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/60">
                    {/* Stepper with Large High-Contrast Buttons */}
                    <div className="flex items-center bg-muted/80 rounded-lg p-0.5 border border-border/80 shrink-0">
                      <button
                        onClick={() => updateQuantity(item.id, -1)}
                        className="w-7 h-7 rounded-md bg-card hover:bg-red-500 hover:text-white text-foreground flex items-center justify-center font-black transition-colors shadow-xs"
                        title="Decrease"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-7 text-center text-xs font-black text-foreground">
                        {item.quantity}
                      </span>
                      <button
                        onClick={() => updateQuantity(item.id, 1)}
                        className="w-7 h-7 rounded-md bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center font-black transition-colors shadow-xs"
                        title="Increase"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Kitchen Note Input */}
                    <input
                      type="text"
                      placeholder="Kitchen note..."
                      value={item.notes || ''}
                      onChange={e => updateItemNotes(item.id, e.target.value)}
                      className="flex-1 min-w-0 bg-background border border-border/80 rounded-lg px-2.5 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                    />

                    {/* Delete Item Button */}
                    <button
                      onClick={() => removeFromCart(item.id)}
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors shrink-0"
                      title="Remove from cart"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Compact & Organized Pricing Summary, GST & Discount */}
          <div className="px-3 py-1.5 border-t border-border bg-muted/15 space-y-1 text-xs shrink-0">
            {/* Row 1: Subtotal and Inline Discount */}
            <div className="flex items-center justify-between text-[11px]">
              <div className="flex items-center gap-1 text-muted-foreground">
                <span>Subtotal:</span>
                <span className="font-bold text-foreground">₹{subtotal.toFixed(2)}</span>
              </div>

              {/* Compact Inline Discount */}
              <div className="flex items-center gap-1">
                <span className="text-muted-foreground">Discount:</span>
                <div className="inline-flex rounded-md border border-border bg-background p-0.5 text-[10px]">
                  <button
                    type="button"
                    onClick={() => setDiscountType('flat')}
                    className={`px-1.5 py-0.2 rounded font-bold transition-colors ${
                      discountType === 'flat' ? 'bg-blue-600 text-white' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    ₹
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscountType('percent')}
                    className={`px-1.5 py-0.2 rounded font-bold transition-colors ${
                      discountType === 'percent' ? 'bg-blue-600 text-white' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    %
                  </button>
                </div>
                <input
                  type="number"
                  min="0"
                  value={discountValue || ''}
                  onChange={e => setDiscountValue(Number(e.target.value) || 0)}
                  placeholder="0"
                  className="w-14 bg-background border border-border rounded-md px-1.5 py-0.5 text-[11px] text-right font-bold text-foreground focus:outline-hidden focus:ring-1 focus:ring-blue-500 placeholder:text-muted-foreground"
                />
              </div>
            </div>

            {/* Row 2: Dynamic GST (5%) with CGST & SGST Breakdown */}
            <div className="space-y-0.5">
              <div className="flex items-center justify-between text-[11px]">
                <label className="flex items-center gap-1.5 cursor-pointer text-muted-foreground select-none">
                  <input
                    type="checkbox"
                    checked={taxEnabled}
                    onChange={e => setTaxEnabled(e.target.checked)}
                    className="rounded border-border text-blue-600 h-3.5 w-3.5"
                  />
                  <span className="font-semibold text-foreground">
                    GST ({taxRatePercent}%)
                  </span>
                </label>
                {taxEnabled && (
                  <span className="font-bold text-foreground">₹{taxAmount.toFixed(2)}</span>
                )}
              </div>
              {taxEnabled && taxAmount > 0 && (
                <div className="flex items-center justify-between text-[10px] text-muted-foreground pl-5 font-medium">
                  <span>CGST (2.5%) + SGST (2.5%)</span>
                  <span>₹{(taxAmount / 2).toFixed(2)} + ₹{(taxAmount / 2).toFixed(2)}</span>
                </div>
              )}
            </div>

            {/* Row 3: Round Off (Next step before Grand Total) */}
            <div className="flex items-center justify-between text-[11px] pt-0.5 border-t border-border/50">
              <span className="text-muted-foreground font-semibold">
                {roundOff < 0 ? 'Less: Round Off:' : roundOff > 0 ? 'Add: Round Off:' : 'Round Off:'}
              </span>
              <span className={`font-mono font-bold ${
                roundOff < 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : roundOff > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-muted-foreground'
              }`}>
                {roundOff < 0 ? `-₹${Math.abs(roundOff).toFixed(2)}` : roundOff > 0 ? `+₹${roundOff.toFixed(2)}` : '₹0.00'}
              </span>
            </div>

            {/* Row 4: Grand Total */}
            <div className="flex justify-between items-center pt-1.5 border-t border-border/80">
              <div>
                <span className="font-extrabold text-xs uppercase tracking-wide text-foreground block">Net Payable:</span>
                <span className="text-[10px] text-muted-foreground font-medium">(Rounded Grand Total)</span>
              </div>
              <span className="font-black text-xl text-blue-600 dark:text-blue-400">
                ₹{grandTotal.toFixed(2)}
              </span>
            </div>
            <p className="text-[9.5px] text-muted-foreground/80 text-right font-medium">
              5% GST will be added to the total order value.
            </p>
          </div>

          {/* Compact Payment Mode Selector */}
          <div className="px-3 py-1.5 border-t border-border bg-muted/20 flex gap-1.5 shrink-0">
            <button
              onClick={() => setPaymentMode('Cash')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                paymentMode === 'Cash'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-background border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Banknote className="w-3.5 h-3.5" />
              <span>Cash</span>
            </button>
            <button
              onClick={() => setPaymentMode('UPI')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                paymentMode === 'UPI'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-background border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>UPI QR</span>
            </button>
            <button
              onClick={() => {
                setPaymentMode('Split');
                if (splitCashAmount === '' && splitUpiAmount === '') {
                  const half = Math.floor(grandTotal / 2);
                  setSplitCashAmount(half);
                  setSplitUpiAmount(grandTotal - half);
                }
              }}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                paymentMode === 'Split'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'bg-background border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Percent className="w-3.5 h-3.5" />
              <span>Split</span>
            </button>
            <button
              onClick={() => setPaymentMode('Card')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                paymentMode === 'Card'
                  ? 'bg-purple-600 text-white shadow-xs'
                  : 'bg-background border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Card</span>
            </button>
          </div>

          {/* Split Payment Tender Calculator */}
          {paymentMode === 'Split' && grandTotal > 0 && (
            <div className="px-3 py-2 border-t border-border bg-amber-500/5 space-y-2 shrink-0">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-foreground flex items-center gap-1.5">
                  <Percent className="w-3.5 h-3.5 text-amber-600" />
                  <span>Split Tender (Cash + UPI):</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const half = Math.floor(grandTotal / 2);
                    setSplitCashAmount(half);
                    setSplitUpiAmount(grandTotal - half);
                  }}
                  className="text-[10px] text-amber-700 dark:text-amber-400 font-bold underline cursor-pointer"
                >
                  Auto 50/50
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-0.5">
                  <label className="text-[10px] font-semibold text-muted-foreground flex items-center gap-1">
                    <Banknote className="w-3 h-3 text-emerald-600" /> Cash (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="₹0"
                    value={splitCashAmount}
                    onChange={(e) => {
                      const val = e.target.value === '' ? '' : Number(e.target.value);
                      setSplitCashAmount(val);
                      if (typeof val === 'number') {
                        setSplitUpiAmount(Math.max(0, grandTotal - val));
                      }
                    }}
                    className="w-full bg-background border border-border rounded-lg px-2 py-1 text-xs font-bold text-foreground focus:ring-1 focus:ring-amber-500"
                  />
                </div>
                <div className="space-y-0.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-semibold text-muted-foreground flex items-center gap-1">
                      <QrCode className="w-3 h-3 text-blue-600" /> UPI QR (₹)
                    </label>
                    {Number(splitUpiAmount) > 0 && (
                      <span className="text-[9px] font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-1.5 py-0.2 rounded border border-blue-500/20">
                        QR: ₹{Number(splitUpiAmount).toFixed(0)} only
                      </span>
                    )}
                  </div>
                  <input
                    type="number"
                    min="0"
                    placeholder="₹0"
                    value={splitUpiAmount}
                    onChange={(e) => {
                      const val = e.target.value === '' ? '' : Number(e.target.value);
                      setSplitUpiAmount(val);
                      if (typeof val === 'number') {
                        setSplitCashAmount(Math.max(0, grandTotal - val));
                      }
                    }}
                    className="w-full bg-background border border-border rounded-lg px-2 py-1 text-xs font-bold text-foreground focus:ring-1 focus:ring-amber-500"
                  />
                </div>
              </div>

              {(() => {
                const totalSplit = (Number(splitCashAmount) || 0) + (Number(splitUpiAmount) || 0);
                const diff = grandTotal - totalSplit;
                const isExact = Math.abs(diff) <= 0.01;

                return (
                  <div
                    className={`text-[11px] font-black px-2 py-1 rounded-md flex justify-between items-center ${
                      isExact
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                        : 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300'
                    }`}
                  >
                    <span>{isExact ? 'Exact Match:' : 'Unallocated Balance:'}</span>
                    <span className="text-xs font-mono font-black">
                      {isExact ? `₹${grandTotal.toFixed(2)} (Cash ₹${Number(splitCashAmount || 0)} + UPI ₹${Number(splitUpiAmount || 0)})` : `₹${diff.toFixed(2)}`}
                    </span>
                  </div>
                );
              })()}

              {/* Split UPI QR note */}
              {Number(splitUpiAmount) > 0 && (
                <div className="flex items-center justify-between text-[10px] text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2 py-1 rounded-md border border-blue-500/20 font-semibold">
                  <span className="flex items-center gap-1">
                    <QrCode className="w-3 h-3" /> UPI QR Bill Share
                  </span>
                  <span className="text-[10px] font-mono font-bold">Only ₹{Number(splitUpiAmount).toFixed(2)} added to QR code</span>
                </div>
              )}
            </div>
          )}

          {/* Minimal 1-line note when UPI selected: QR prints directly on receipt */}
          {paymentMode === 'UPI' && grandTotal > 0 && (
            <div className="px-3 py-1 border-t border-border bg-blue-500/10 flex items-center justify-between text-[11px] text-blue-600 dark:text-blue-400 font-semibold shrink-0">
              <span className="flex items-center gap-1">
                <QrCode className="w-3 h-3" /> UPI Active
              </span>
              <span className="text-[10px] text-muted-foreground">
                QR code will print on receipt
              </span>
            </div>
          )}

          {/* Cash Tendered & Change Calculator (Compact when Cash is chosen) */}
          {paymentMode === 'Cash' && grandTotal > 0 && (
            <div className="px-3 py-1.5 border-t border-border bg-emerald-500/5 space-y-1 shrink-0">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-muted-foreground flex items-center gap-1">
                  <Coins className="w-3.5 h-3.5 text-emerald-600" /> Tendered:
                </span>
                <div className="flex items-center gap-1">
                  {cashSuggestions.map(note => (
                    <button
                      key={note}
                      onClick={() => setCashTendered(note)}
                      className="px-1.5 py-0.5 rounded bg-background border border-border hover:border-emerald-500 text-[10px] font-bold text-foreground transition-colors"
                    >
                      ₹{note}
                    </button>
                  ))}
                  <input
                    type="number"
                    min="0"
                    placeholder="₹..."
                    value={cashTendered || ''}
                    onChange={e => setCashTendered(e.target.value ? Number(e.target.value) : '')}
                    className="w-16 bg-background border border-border rounded px-1.5 py-0.5 text-right font-bold text-xs text-foreground placeholder:text-muted-foreground"
                  />
                </div>
              </div>

              {changeDue !== null && (
                <div
                  className={`text-[11px] font-black px-2 py-0.5 rounded-md flex justify-between items-center ${
                    changeDue >= 0
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                      : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  <span>{changeDue >= 0 ? 'Change to Return:' : 'Remaining Due:'}</span>
                  <span className="text-xs font-mono font-black">₹{Math.abs(changeDue).toFixed(2)}</span>
                </div>
              )}
            </div>
          )}

          {/* Multi-bill settlement indicator */}
          {orderType === 'Dine-In' && settlingOrderId && (() => {
            const cleanT = tableNumber.toLowerCase().replace(/^table\s*/, '').trim();
            const ordersOnT = activeOrdersByTable.get(cleanT) || [];
            if (ordersOnT.length <= 1) return null;
            const tableTotal = ordersOnT.reduce((a, b) => a + (Number(b.totalAmount) || 0), 0);

            return (
              <div className="px-3 py-1.5 border-t border-border bg-amber-500/10 flex items-center justify-between text-xs text-amber-900 dark:text-amber-200 shrink-0">
                <span className="font-bold flex items-center gap-1">
                  <Banknote className="w-3.5 h-3.5 text-amber-600" />
                  <span>Settling Order {settlingOrderId} ({customerName || 'Client'})</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActionModalConfig({
                      type: 'settle',
                      tableNumber,
                      orders: ordersOnT,
                      title: `Settle All ${ordersOnT.length} Bills on Table ${tableNumber} Together`,
                    });
                  }}
                  className="font-black underline text-emerald-700 dark:text-emerald-400 cursor-pointer hover:opacity-85 text-[11px]"
                >
                  Or Settle All {ordersOnT.length} Together (₹{tableTotal})
                </button>
              </div>
            );
          })()}

          {/* Primary Action Buttons Bar */}
          <div className="p-2.5 sm:p-3 border-t border-border bg-background flex flex-col gap-1.5 shrink-0">
            {/* 1-Click Instant Cash & Settle - Prints Both KOT and Bill Separately */}
            <button
              onClick={handleQuickCashSettle}
              disabled={isSubmitting || cart.length === 0}
              className="w-full py-2 sm:py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed group cursor-pointer"
              title="Settle order in Cash and print both KOT and Bill separately at one click (Alt+Q)"
            >
              <Zap className="w-4 h-4 fill-current text-emerald-200 group-hover:scale-110 transition-transform" />
              <span>Quick Cash Settle (Print KOT + Bill)</span>
              <kbd className="hidden sm:inline-block px-1.5 py-0.2 bg-emerald-800 text-white text-[10px] font-mono rounded font-bold">
                Alt+Q
              </kbd>
            </button>

            {/* Split row: Fire KOT & Settle with selected mode */}
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleSubmitOrder('New', 'kot')}
                disabled={isSubmitting || cart.length === 0}
                className="py-2 sm:py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                title="Save order and fire KOT to kitchen printer (F8)"
              >
                <ChefHat className="w-3.5 h-3.5" />
                <span>Fire KOT</span>
                <kbd className="px-1 py-0.2 bg-amber-700 text-white text-[9px] font-mono rounded font-bold">
                  F8
                </kbd>
              </button>

              <button
                onClick={() => handleSubmitOrder('Completed', 'bill')}
                disabled={isSubmitting || cart.length === 0}
                className="py-2 sm:py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                title="Settle with active payment mode and print bill (F4)"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>Settle & Bill</span>
                <kbd className="px-1 py-0.2 bg-blue-800 text-white text-[9px] font-mono rounded font-bold">
                  F4
                </kbd>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Floating Quick-Cart Footer (Visible only on screens < lg when in Catalog mode with items in cart) */}
      {cart.length > 0 && mobileTab === 'catalog' && (
        <div className="lg:hidden fixed bottom-4 left-3 right-3 sm:left-6 sm:right-6 z-40 animate-in slide-in-from-bottom-4 duration-200">
          <button
            type="button"
            onClick={() => setMobileTab('cart')}
            className="w-full bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 p-3 sm:p-3.5 rounded-2xl shadow-2xl flex items-center justify-between border border-white/15 dark:border-slate-800 active:scale-[0.98] transition-all cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-500 text-white shadow-xs">
                <ShoppingBag className="w-4 h-4" />
              </div>
              <div className="text-left">
                <span className="text-xs font-black block leading-tight">
                  {cart.reduce((a, b) => a + b.quantity, 0)} item{cart.reduce((a, b) => a + b.quantity, 0) === 1 ? '' : 's'} added
                </span>
                <span className="text-[10px] opacity-75 font-mono">
                  Table #{tableNumber} {customerName ? `• ${customerName}` : ''}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono font-black text-sm sm:text-base text-emerald-400 dark:text-emerald-600">
                ₹{grandTotal.toFixed(2)}
              </span>
              <span className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-xs flex items-center gap-1">
                <span>View Cart</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </button>
        </div>
      )}

      {/* Success Notification Toast */}
      {successToast && (
        <div className="fixed bottom-6 right-6 z-50 bg-emerald-600 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-2 text-sm font-bold animate-bounce">
          <CheckCircle className="w-5 h-5" />
          <span>{successToast}</span>
        </div>
      )}

      {/* Keyboard Shortcuts Modal */}
      {showShortcutsModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-blue-600" />
                POS Speed Shortcuts
              </h3>
              <button
                onClick={() => setShowShortcutsModal(false)}
                className="p-1 rounded-md hover:bg-muted text-muted-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Switch Table Number</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">← / → Arrows</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Focus Food Search</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">/ or F3</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Navigate Search Results</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">↑ / ↓</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Add Highlighted Dish</span>
                <kbd className="px-2 py-0.5 bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 rounded font-mono font-bold text-[11px]">↵ Enter</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Initials / Acronym Search</span>
                <span className="text-[11px] font-mono font-bold text-blue-600 dark:text-blue-400">e.g. &ldquo;cm&rdquo;, &ldquo;cc&rdquo;</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Search by Numeric ID</span>
                <span className="text-[11px] font-mono font-bold text-amber-600 dark:text-amber-400">e.g. #12 or 12</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Select Cash Mode</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">F1</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Select UPI QR Mode</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">F2</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Quick Settle (KOT + Bill)</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">Alt + Q</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Settle & Print Bill</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">F4</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Fire KOT to Kitchen</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">F8</kbd>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-muted-foreground">Clear Search / Close</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">Esc</kbd>
              </div>
            </div>

            <button
              onClick={() => setShowShortcutsModal(false)}
              className="w-full py-2 bg-blue-600 text-white rounded-xl font-bold text-xs hover:bg-blue-700 transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}



      {/* Table QR Codes Generator Modal */}
      {isTableQrModalOpen && (
        <TableQrModal
          isOpen={isTableQrModalOpen}
          onClose={() => setIsTableQrModalOpen(false)}
          tableCount={configuredTableCount}
          restaurantName={settings?.restaurantName?.trim() || 'M Town'}
        />
      )}

        {/* Print Preview & Settings Modal */}
        {printModalOpen && lastPlacedOrder && (
          <PrintPreviewModal
            isOpen={printModalOpen}
            onClose={() => setPrintModalOpen(false)}
            order={lastPlacedOrder}
            defaultTab={printModalTab}
            serverPrinterConfig={settings?.printer}
            restaurantDetails={{
              name: settings.restaurantName || 'Hotel',
              address: settings.address,
              phone: settings.phone,
              gstin: settings.gstin,
              fssai: settings.fssai,
            }}
          />
        )}

        {/* Real-time Device Printer Selection Modal */}
        {showPrinterSelectorModal && (
          <PrinterSelectionModal
            isOpen={showPrinterSelectorModal}
            onClose={() => setShowPrinterSelectorModal(false)}
            restaurantName={settings?.restaurantName?.trim() || 'M Town'}
            onPrinterSaved={(updated) => {
              setCurrentDevicePrinter(updated.frontDeskPrinterName || updated.windowsPrinterName || '');
            }}
          />
        )}

        {/* Table Seating & Multi-Client Manager Modal */}
        {isTableSeatingModalOpen && (
          <TableSeatingModal
            isOpen={isTableSeatingModalOpen}
            onClose={() => setIsTableSeatingModalOpen(false)}
            tableCount={configuredTableCount}
            liveOrders={liveOrders}
            onRefreshOrders={async () => {
              try {
                const fresh = await getOrders();
                setLiveOrders(fresh);
              } catch {}
            }}
            onSelectTableAndClient={(tbl, orderId, isNew, newName) => {
              setOrderType('Dine-In');
              setTableNumber(tbl);
              if (isNew) {
                handleStartNewClientOnTable(tbl, newName);
              } else if (orderId) {
                const matched = liveOrders.find((o) => o.id === orderId);
                if (matched) {
                  handleLoadClientOrder(matched);
                }
              }
            }}
          />
        )}

        {/* Multi-Client Actions Modal (Settle / Transfer / Rename) */}
        {actionModalConfig && (
          <MultiClientActionModal
            isOpen={Boolean(actionModalConfig)}
            type={actionModalConfig.type}
            tableNumber={actionModalConfig.tableNumber}
            tableCount={configuredTableCount}
            orders={actionModalConfig.orders}
            title={actionModalConfig.title}
            onClose={() => setActionModalConfig(null)}
            onSettle={handleActionModalSettle}
            onTransfer={handleActionModalTransfer}
            onRename={handleActionModalRename}
          />
        )}
      </div>
    );
}
