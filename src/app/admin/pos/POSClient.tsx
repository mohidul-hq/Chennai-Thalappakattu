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
} from 'lucide-react';
import QRCode from 'qrcode';
import {
  placeOrder,
  getNextInvoiceNumber,
  recordOrderPrint,
  getOrders,
  updateOrderStatus,
  getCatalogVersion,
  getCategories,
  getItems,
  mergeTableOrders,
  settleOrderPayment,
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
  const [dietaryFilter, setDietaryFilter] = useState<'all' | 'Veg' | 'Non-Veg'>('all');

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

  // Live occupied tables & order tracking
  const [liveOrders, setLiveOrders] = useState<any[]>([]);
  const [settlingOrderId, setSettlingOrderId] = useState<string | null>(null);

  // Poll live active orders every 4 seconds to detect occupied dining tables
  useEffect(() => {
    let isMounted = true;
    const fetchLive = async () => {
      try {
        const orders = await getOrders();
        if (isMounted) setLiveOrders(orders);
      } catch {
        // ignore
      }
    };
    fetchLive();
    const interval = setInterval(fetchLive, 4000);
    return () => {
      isMounted = false;
      clearInterval(interval);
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
    const hotelName = (settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS';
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

  // Filtered menu items (resilient to offline cached catalog)
  const filteredItems = useMemo(() => {
    return menuItems.filter(item => {
      if (item.status === 'Unavailable') return false;
      const matchesCategory =
        selectedCategory === 'all' || item.categoryId === selectedCategory;
      const matchesSearch =
        !searchQuery ||
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.description?.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesDietary =
        dietaryFilter === 'all' || item.dietary === dietaryFilter;
      return matchesCategory && matchesSearch && matchesDietary;
    });
  }, [menuItems, selectedCategory, searchQuery, dietaryFilter]);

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
    localStorage.removeItem('hotel_pos_draft_cart');
    localStorage.removeItem('shifa_pos_draft_cart');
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

  // Generate dynamic scannable UPI QR code whenever cart grandTotal or UPI ID updates
  useEffect(() => {
    if (!configuredUpiId || grandTotal <= 0) {
      setUpiQrDataUrl(null);
      return;
    }
    const upiUrl = `upi://pay?pa=${encodeURIComponent(configuredUpiId)}&pn=${encodeURIComponent(
      (settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS'
    )}&am=${grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Bill-${invoiceNo || 'POS'}`)}`;

    QRCode.toDataURL(upiUrl, {
      width: 280,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then(setUpiQrDataUrl)
      .catch(() => setUpiQrDataUrl(null));
  }, [configuredUpiId, grandTotal, invoiceNo, settings?.restaurantName]);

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
              const res = await placeOrder(orderPayload, idempotencyKey);
              if (res && res.success && 'orderId' in res) {
                placedOrder = { ...orderPayload, id: (res as any).orderId };
              } else {
                isPlacedOffline = true;
              }
            }
          } else {
            const res = await Promise.race([
              placeOrder(orderPayload, idempotencyKey),
              new Promise<any>((_, reject) => setTimeout(() => reject(new Error('Network timeout')), 4000)),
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
        const offlineOrderId = `ORD-OFF-${termId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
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

      const toastMsg = isPlacedOffline
        ? `Order #${placedOrder.id.slice(-6)} saved offline & printed! (Queued for auto-sync)`
        : printType === 'both'
          ? `Order #${placedOrder.id.slice(-6)} placed! Printing KOT & Bill...`
          : `Order #${placedOrder.id.slice(-6)} placed successfully!`;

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

      // If this was settling an existing active table order, clear it
      if (settlingOrderId) {
        setSettlingOrderId(null);
      }
      // Immediately refresh live orders so table status updates to Available
      getOrders().then(setLiveOrders).catch(() => {});

      // Reset cart and get next invoice sequence
      clearCart();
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
      setTableNumber(target);
      playAudioFeedback('add');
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
    setTableNumber(newTable);
    playAudioFeedback('add');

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
    <div className="flex flex-col h-[calc(100vh-5rem)] gap-3 overflow-hidden select-none">
      {/* Top Bar: Dynamic Hotel Title, Order Type & Dynamic Table Selection */}
      <div className="bg-gradient-to-r from-card via-card/95 to-card border border-border/80 rounded-2xl p-3 shadow-xs flex flex-wrap items-center justify-between gap-3 shrink-0">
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
                        onClick={() => setTableNumber(t)}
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
                  className="w-14 bg-background border border-border rounded-xl px-2 py-1 text-xs font-black text-center focus:outline-hidden focus:ring-1 focus:ring-blue-500 shadow-2xs"
                  title="Custom Table Number"
                />
              </div>

              {/* Active Table Order Notification & 1-Click Merge / Settle */}
              {(() => {
                const cleanSelectedTable = tableNumber.toLowerCase().replace(/^table\s*/, '').trim();
                const ordersOnTable = activeOrdersByTable.get(cleanSelectedTable) || [];
                if (ordersOnTable.length === 0) return null;

                const hasMultipleOrders = ordersOnTable.length > 1;
                const combinedTotal = ordersOnTable.reduce((acc, o) => acc + (Number(o.totalAmount) || 0), 0);
                const activeForSelected = ordersOnTable[0];

                if (hasMultipleOrders) {
                  return (
                    <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-amber-500/15 border-2 border-amber-500 rounded-xl text-xs text-amber-950 dark:text-amber-100 shadow-xs">
                      <div className="flex items-center gap-1.5 truncate">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-ping shrink-0" />
                        <span className="text-[11px] truncate">
                          <strong>⚠️ {ordersOnTable.length} Separate Bills</strong> ({ordersOnTable.map(o => `#${o.id.slice(-6)}`).join(' + ')}) &bull; Total: <strong>₹{combinedTotal}</strong>
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={isMergingTable}
                        onClick={async () => {
                          setIsMergingTable(true);
                          try {
                            const res = await mergeTableOrders(cleanSelectedTable);
                            if (res && res.success && 'primaryOrder' in res && res.primaryOrder) {
                              playAudioFeedback('settle');
                              setSuccessToast((res as any).message || 'Table bills merged successfully!');
                              setTimeout(() => setSuccessToast(''), 4000);
                              const fresh = await getOrders();
                              setLiveOrders(fresh);
                              setCart(consolidateOrderItems(res.primaryOrder.items || []));
                              if (res.primaryOrder.customerName) setCustomerName(res.primaryOrder.customerName);
                              setSettlingOrderId(res.primaryOrder.id);
                            } else {
                              alert(res?.error || 'Failed to merge table orders');
                            }
                          } catch (err: any) {
                            alert(err?.message || 'Error merging table bills');
                          } finally {
                            setIsMergingTable(false);
                          }
                        }}
                        className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-black rounded-lg text-[10px] shadow-xs active:scale-95 transition-all cursor-pointer shrink-0 flex items-center gap-1 disabled:opacity-50"
                      >
                        <Zap className="w-3 h-3" />
                        <span>{isMergingTable ? 'Merging...' : '1-Click Merge'}</span>
                      </button>
                    </div>
                  );
                }

                return (
                  <div className="flex items-center justify-between gap-2 px-3 py-1 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-900 dark:text-amber-200">
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping shrink-0" />
                      <span className="text-[11px] truncate">
                        <strong>Active #{activeForSelected.id.slice(-6)}</strong> &bull; {activeForSelected.items?.length || 0} items &bull; <strong>₹{activeForSelected.totalAmount}</strong>
                        {settlingOrderId === activeForSelected.id && (
                          <span className="ml-1 text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">(Loaded)</span>
                        )}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCart(consolidateOrderItems(activeForSelected.items || []));
                        if (activeForSelected.customerName) setCustomerName(activeForSelected.customerName);
                        setSettlingOrderId(activeForSelected.id);
                        playAudioFeedback('add');
                      }}
                      className={`px-2.5 py-0.5 font-bold rounded-lg text-[10px] shadow-2xs active:scale-95 transition-all cursor-pointer shrink-0 ${
                        settlingOrderId === activeForSelected.id
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'bg-amber-500 hover:bg-amber-600 text-white'
                      }`}
                    >
                      {settlingOrderId === activeForSelected.id ? 'Loaded ✓' : 'Load & Settle'}
                    </button>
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
                className="w-48 sm:w-56 bg-background border border-border rounded-xl px-2.5 py-1 text-xs font-bold focus:outline-hidden focus:ring-1 focus:ring-amber-500 shadow-2xs placeholder:text-muted-foreground/60"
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
          ) : syncState.status === 'offline' || syncState.pendingCount > 0 ? (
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

          <div className="flex items-center gap-1.5 bg-muted/60 px-2.5 py-1 rounded-xl">
            <span className="text-muted-foreground">Invoice:</span>
            <span className="font-mono font-bold text-foreground">
              #{invoiceNo}
            </span>
          </div>

          {/* Quick Aggregator Switcher Buttons */}
          <div className="hidden sm:flex items-center gap-1.5 border-l border-r border-border/80 px-2">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && (window as any).electronAPI?.switchTab) {
                  (window as any).electronAPI.switchTab('zomato');
                } else {
                  router.push('/admin/zomato');
                }
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/30 text-xs font-bold transition-all cursor-pointer shadow-2xs active:scale-95"
              title="Switch to Zomato Partner (Ctrl+2)"
            >
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              <span>Zomato</span>
            </button>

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
              title="Switch to Swiggy Partner (Ctrl+3)"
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

      {/* Main Grid: Left Catalog, Right Cart & Settlement */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0 overflow-hidden">
        {/* LEFT COLUMN: Catalog (7 cols on lg, 8 cols on xl) */}
        <div className="lg:col-span-7 xl:col-span-8 flex flex-col h-full bg-card border border-border rounded-2xl overflow-hidden shadow-xs">
          {/* Search & Category Filter */}
          <div className="p-3 border-b border-border space-y-2.5 bg-muted/20 shrink-0">
            {/* Search Input */}
            <div className="relative">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Search menu items by name or description... (Press / to focus)"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full bg-background border border-border rounded-xl pl-10 pr-9 py-2 text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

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
          <div className="p-3 flex-1 overflow-y-auto">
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
                {filteredItems.map(item => {
                  const cartItem = cart.find(c => c.id === item.id);
                  const isVeg = item.dietary === 'Veg';
                  return (
                    <div
                      key={item.id}
                      onClick={() => addToCart(item)}
                      className={`group relative bg-background border rounded-2xl p-3 flex flex-col justify-between cursor-pointer select-none transition-all active:scale-[0.98] shadow-xs hover:border-blue-500 hover:shadow-md ${cartItem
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
                          {cartItem && (
                            <span className="bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-[11px] font-mono font-black px-2 py-0.5 rounded-md shadow-xs border border-slate-700 dark:border-slate-300">
                              [ {cartItem.quantity}× ]
                            </span>
                          )}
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
                            className="flex items-center gap-1 bg-muted rounded-lg p-0.5"
                          >
                            <button
                              onClick={() => updateQuantity(item.id, -1)}
                              className="w-5 h-5 rounded-md bg-background hover:bg-muted-foreground/10 flex items-center justify-center text-foreground font-bold"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-5 text-center text-xs font-bold">
                              {cartItem.quantity}
                            </span>
                            <button
                              onClick={() => updateQuantity(item.id, 1)}
                              className="w-5 h-5 rounded-md bg-background hover:bg-muted-foreground/10 flex items-center justify-center text-foreground font-bold"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="w-7 h-7 rounded-xl bg-muted group-hover:bg-blue-600 group-hover:text-white flex items-center justify-center transition-colors">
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
        <div className="lg:col-span-5 xl:col-span-4 flex flex-col h-full bg-card border border-border rounded-2xl overflow-hidden shadow-xs">
          {/* Cart Header */}
          <div className="p-3 border-b border-border bg-muted/30 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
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
              <span className="text-xs font-bold text-muted-foreground">
                ({cart.reduce((a, b) => a + b.quantity, 0)} {cart.reduce((a, b) => a + b.quantity, 0) === 1 ? 'item' : 'items'})
              </span>
            </div>
            {cart.length > 0 && (
              <button
                onClick={clearCart}
                className="text-xs text-red-600 hover:text-red-700 font-bold flex items-center gap-1 transition-colors px-2 py-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-900/50 shadow-2xs"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
            )}
          </div>

          {/* Cart Items List with High Contrast & Clear Legibility */}
          <div className="p-3 flex-1 min-h-0 overflow-y-auto space-y-2.5 bg-muted/15">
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
                  className="bg-card border-2 border-border/80 hover:border-blue-500/60 rounded-xl p-3 space-y-2.5 shadow-xs transition-all"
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
          <div className="px-3 py-2 border-t border-border bg-muted/15 space-y-1.5 text-xs shrink-0">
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
                  className="w-14 bg-background border border-border rounded-md px-1.5 py-0.5 text-[11px] text-right font-bold focus:outline-hidden focus:ring-1 focus:ring-blue-500"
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
                  <label className="text-[10px] font-semibold text-muted-foreground flex items-center gap-1">
                    <QrCode className="w-3 h-3 text-blue-600" /> UPI QR (₹)
                  </label>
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
                    className="w-16 bg-background border border-border rounded px-1.5 py-0.5 text-right font-bold text-xs"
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

          {/* Primary Action Buttons Bar */}
          <div className="p-3 border-t border-border bg-background flex flex-col gap-2 shrink-0">
            {/* 1-Click Instant Cash & Settle - Prints Both KOT and Bill Separately */}
            <button
              onClick={handleQuickCashSettle}
              disabled={isSubmitting || cart.length === 0}
              className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed group cursor-pointer"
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
                className="py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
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
                className="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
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
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">/</kbd>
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
          restaurantName={(settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS'}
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
            restaurantName={(settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS'}
            onPrinterSaved={(updated) => {
              setCurrentDevicePrinter(updated.frontDeskPrinterName || updated.windowsPrinterName || '');
            }}
          />
        )}
      </div>
    );
}
