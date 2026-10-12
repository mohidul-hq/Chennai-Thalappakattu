'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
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
  Sliders,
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
} from 'lucide-react';
import QRCode from 'qrcode';
import { placeOrder, getNextInvoiceNumber, recordOrderPrint } from '@/app/actions';
import { POSOrderItem, PaymentMethod } from '@/lib/printer/types';
import { PrinterService } from '@/lib/printer/PrinterService';
import { syncStoredPrinterConfig } from '@/lib/printer/printerStorage';
import PrintPreviewModal from '@/components/pos/PrintPreviewModal';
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

export default function POSClient({
  categories,
  initialItems,
  settings,
  nextInvoiceNo: initialInvoiceNo,
}: POSClientProps) {
  // Settings values with robust defaults
  const configuredTableCount = Math.max(1, Number(settings?.pos?.tableCount) || 10);
  const defaultPaymentMode = (settings?.pos?.defaultPaymentMode as PaymentMethod) || 'Cash';
  const defaultTaxEnabled = settings?.pos?.defaultTaxEnabled ?? false;
  const taxRatePercent = Number(settings?.pos?.taxRate ?? 5);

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

  // Cart state
  const [cart, setCart] = useState<POSOrderItem[]>([]);
  const [discountType, setDiscountType] = useState<'percent' | 'flat'>('flat');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [taxEnabled, setTaxEnabled] = useState<boolean>(defaultTaxEnabled);
  const [paymentMode, setPaymentMode] = useState<PaymentMethod>(defaultPaymentMode);

  // Cash Tender / Change Calculator state
  const [cashTendered, setCashTendered] = useState<number | ''>('');

  // Order submission & Printing state
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [lastPlacedOrder, setLastPlacedOrder] = useState<any | null>(null);
  const [printModalOpen, setPrintModalOpen] = useState<boolean>(false);
  const [printModalTab, setPrintModalTab] = useState<'bill' | 'kot'>('bill');
  const [successToast, setSuccessToast] = useState<string>('');
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const [isTableQrModalOpen, setIsTableQrModalOpen] = useState<boolean>(false);

  // Dynamic UPI Payment QR state
  const configuredUpiId = settings?.printer?.upiId || '';
  const [upiQrDataUrl, setUpiQrDataUrl] = useState<string | null>(null);
  const [showFullscreenQr, setShowFullscreenQr] = useState<boolean>(false);
  const [copiedUpi, setCopiedUpi] = useState<boolean>(false);

  // Sync server printer settings into local storage on mount (ensures other devices inherit UPI ID & paper width)
  useEffect(() => {
    if (settings) {
      syncStoredPrinterConfig(settings);
    }
  }, [settings]);

  // Restore draft cart from localStorage on mount and set dynamic page title
  useEffect(() => {
    const hotelName = settings?.restaurantName || 'Hotel';
    if (typeof document !== 'undefined') {
      document.title = `${hotelName} - POS Billing`;
    }
    try {
      const savedDraft = localStorage.getItem('shifa_pos_draft_cart');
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
      localStorage.setItem('shifa_pos_draft_cart', JSON.stringify(cart));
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

  // Filtered menu items
  const filteredItems = useMemo(() => {
    return initialItems.filter(item => {
      if (item.status === 'Unavailable') return false;
      const matchesCategory =
        selectedCategory === 'all' || item.categoryId === selectedCategory;
      const matchesSearch =
        !searchQuery ||
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.description?.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesCategory && matchesSearch;
    });
  }, [initialItems, selectedCategory, searchQuery]);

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
    return (subtotal - discountAmount) * (taxRatePercent / 100);
  }, [subtotal, discountAmount, taxEnabled, taxRatePercent]);

  const grandTotal = useMemo(() => {
    return Math.max(0, Math.round(subtotal - discountAmount + taxAmount));
  }, [subtotal, discountAmount, taxAmount]);

  // Generate dynamic scannable UPI QR code whenever cart grandTotal or UPI ID updates
  useEffect(() => {
    if (!configuredUpiId || grandTotal <= 0) {
      setUpiQrDataUrl(null);
      return;
    }
    const upiUrl = `upi://pay?pa=${encodeURIComponent(configuredUpiId)}&pn=${encodeURIComponent(
      settings?.restaurantName || 'Shifa Hotel'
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
        taxAmount,
        totalAmount: grandTotal,
        paymentMode: selectedPayMode,
        status,
        createdAt: Date.now(),
      };

      const res = await placeOrder(orderPayload, idempotencyKey);
      if (res.success) {
        playAudioFeedback('settle');
        const fullOrder = { ...orderPayload, id: res.orderId };
        setLastPlacedOrder(fullOrder);

        const kotData = {
          id: 'KOT-' + Date.now(),
          batchNumber: 1,
          timestamp: Date.now(),
          orderId: res.orderId,
          tableNumber,
          type: 'NEW' as const,
          items: cart,
        };

        const restaurantDetails = {
          name: settings.restaurantName || 'Hotel',
          address: settings.address,
          phone: settings.phone,
          gstin: settings.gstin,
          fssai: settings.fssai,
        };

        // Immediate silent print triggers (passing authoritative server printer settings)
        if (printType === 'kot') {
          PrinterService.printKOT(kotData, false, settings?.printer);
          recordOrderPrint(res.orderId, 'kot');
        } else if (printType === 'bill') {
          PrinterService.printCustomerBill(fullOrder, restaurantDetails, false, settings?.printer);
          recordOrderPrint(res.orderId, 'bill');
        } else if (printType === 'both') {
          // Prints KOT and Customer Bill both separately in clean serialized queue
          PrinterService.printKOTAndBill(kotData, fullOrder, restaurantDetails, settings?.printer);
          recordOrderPrint(res.orderId, 'kot');
          recordOrderPrint(res.orderId, 'bill');
        }

        const toastMsg =
          printType === 'both'
            ? `Order #${res.orderId.slice(-6)} placed! Printing KOT & Bill...`
            : `Order #${res.orderId.slice(-6)} placed successfully!`;
        setSuccessToast(toastMsg);
        setTimeout(() => setSuccessToast(''), 3000);

        // Reset cart and get next invoice sequence
        clearCart();
        getNextInvoiceNumber().then(setInvoiceNo);
      } else {
        alert('Failed to place order: ' + (res.note || 'Unknown error'));
      }
    } catch (e: any) {
      alert('Error placing order: ' + e.message);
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

  return (
    <div className="flex flex-col h-[calc(100vh-5rem)] gap-3 overflow-hidden select-none">
      {/* Top Bar: Dynamic Hotel Title, Order Type & Dynamic Table Selection */}
      <div className="bg-card border border-border rounded-2xl p-3 shadow-xs flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          {/* Dynamic Hotel Name Title */}
          <div className="flex items-center gap-2.5 pr-3 border-r border-border">
            <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-xs shadow-xs">
              {(settings?.restaurantName || 'H').slice(0, 2).toUpperCase()}
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-wider uppercase text-foreground leading-none">
                {settings?.restaurantName || 'Hotel'}
              </h1>
              <span className="text-[10px] text-muted-foreground font-semibold">POS Billing Counter</span>
            </div>
          </div>

          {/* Dine-In vs Takeaway Selector */}
          <div className="flex bg-muted p-1 rounded-xl">
            <button
              onClick={() => handleOrderTypeChange('Dine-In')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${orderType === 'Dine-In'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
                }`}
            >
              🍽️ Dine-In
            </button>
            <button
              onClick={() => handleOrderTypeChange('Takeaway')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${orderType === 'Takeaway'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
                }`}
            >
              🥡 Takeaway
            </button>
          </div>

          {/* Dynamic Table Buttons with Arrow Key Navigation */}
          {orderType === 'Dine-In' ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => changeTableByDelta(-1)}
                className="w-6 h-6 rounded-md bg-muted/80 hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors shrink-0"
                title="Previous Table (← Left Arrow)"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <div className="flex items-center gap-1.5 overflow-x-auto max-w-[260px] sm:max-w-md lg:max-w-lg py-0.5 scrollbar-thin">
                {tableList.map(t => (
                  <button
                    key={t}
                    id={`table-btn-${t}`}
                    onClick={() => setTableNumber(t)}
                    title={`Table ${t} (← / → Arrow keys to switch)`}
                    className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all shrink-0 ${tableNumber === t
                      ? 'bg-amber-500 text-white shadow-md scale-105 ring-2 ring-amber-300 dark:ring-amber-700'
                      : 'bg-muted/80 hover:bg-muted text-muted-foreground hover:text-foreground'
                      }`}
                  >
                    T{t}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => changeTableByDelta(1)}
                className="w-6 h-6 rounded-md bg-muted/80 hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors shrink-0"
                title="Next Table (→ Right Arrow)"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 px-3 py-1 rounded-lg text-xs font-bold border border-amber-300/40">
              🥡 Parcel / Takeaway Order
            </div>
          )}

          {/* Custom Table Input */}
          {orderType === 'Dine-In' && (
            <div className="flex items-center gap-1 text-xs">
              <span className="text-muted-foreground font-medium">Table:</span>
              <input
                type="text"
                value={tableNumber}
                onChange={e => setTableNumber(e.target.value)}
                placeholder="T#"
                className="w-16 bg-background border border-border rounded-lg px-2 py-1 text-xs font-bold text-center focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              />
            </div>
          )}
        </div>

        {/* Invoice info & Action Shortcuts */}
        <div className="flex items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 bg-muted/60 px-2.5 py-1 rounded-xl">
            <span className="text-muted-foreground">Invoice:</span>
            <span className="font-mono font-bold text-foreground">
              #{invoiceNo}
            </span>
          </div>

          <button
            onClick={() => setShowShortcutsModal(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-border bg-background hover:bg-muted text-muted-foreground hover:text-foreground font-medium transition-colors"
            title="Keyboard Shortcuts (F1, F2, F4, F8)"
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Shortcuts</span>
          </button>

          <button
            onClick={() => setIsTableQrModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-background hover:bg-muted font-semibold transition-colors shadow-xs text-blue-600 dark:text-blue-400"
            title="Generate and print Table QR Codes"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Table QRs</span>
          </button>

          <button
            onClick={() => {
              if (lastPlacedOrder) {
                setPrintModalOpen(true);
              } else {
                alert('Place or settle an order first to open receipt console.');
              }
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-background hover:bg-muted font-semibold transition-colors shadow-xs"
          >
            <Sliders className="w-3.5 h-3.5 text-blue-500" />
            <span>Printer Console</span>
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

            {/* Category horizontal scroll */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
              <button
                onClick={() => setSelectedCategory('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${selectedCategory === 'all'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-background border border-border text-muted-foreground hover:text-foreground'
                  }`}
              >
                All Items ({initialItems.length})
              </button>
              {categories.map(cat => (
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
                        <div className="flex items-center justify-between mb-1.5">
                          <span
                            className={`w-2.5 h-2.5 rounded-full border ${isVeg ? 'border-green-600 bg-green-500' : 'border-red-600 bg-red-500'
                              }`}
                            title={item.dietary || 'Non-Veg'}
                          />
                          {cartItem && (
                            <span className="bg-blue-600 text-white text-[11px] font-black px-2 py-0.5 rounded-full shadow-xs">
                              {cartItem.quantity} in cart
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
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
                <ShoppingBag className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-black text-sm text-foreground leading-none">Active Order</h3>
                <span className="text-[10px] font-semibold text-muted-foreground">Current Bill Items</span>
              </div>
              <span className="bg-blue-600 text-white font-black text-xs px-2.5 py-0.5 rounded-full shadow-xs tracking-wide">
                {cart.reduce((a, b) => a + b.quantity, 0)} {cart.reduce((a, b) => a + b.quantity, 0) === 1 ? 'item' : 'items'}
              </span>
            </div>
            {cart.length > 0 && (
              <button
                onClick={clearCart}
                className="text-xs text-red-600 hover:text-red-700 font-bold flex items-center gap-1 transition-colors px-2.5 py-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-900/50 shadow-2xs"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear Cart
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
                  {/* Item Title, Dietary Dot, Price Breakdown & Total */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2 flex-1 min-w-0">
                      <span
                        className={`w-3 h-3 rounded-full shrink-0 mt-0.5 border-2 ${
                          item.dietary === 'Veg'
                            ? 'border-green-600 bg-green-500'
                            : 'border-red-600 bg-red-500'
                        }`}
                        title={item.dietary || 'Non-Veg'}
                      />
                      <div className="min-w-0 flex-1">
                        <span className="font-extrabold text-sm text-foreground block leading-snug break-words">
                          {item.name}
                        </span>
                        <span className="text-xs font-semibold text-muted-foreground">
                          ₹{item.price} × {item.quantity}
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

          {/* Pricing Summary, GST & Discount */}
          <div className="p-3 border-t border-border bg-muted/10 space-y-2 text-xs shrink-0">
            <div className="flex justify-between text-muted-foreground">
              <span>Subtotal:</span>
              <span className="font-bold text-foreground">₹{subtotal.toFixed(2)}</span>
            </div>

            {/* Discount Selector */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 text-muted-foreground">
                <Percent className="w-3.5 h-3.5" />
                <span>Discount:</span>
              </div>
              <div className="flex items-center gap-1">
                <div className="flex rounded-lg border border-border bg-background p-0.5 text-[10px]">
                  <button
                    onClick={() => setDiscountType('flat')}
                    className={`px-1.5 py-0.5 rounded font-bold ${discountType === 'flat' ? 'bg-blue-600 text-white' : 'text-muted-foreground'
                      }`}
                  >
                    ₹
                  </button>
                  <button
                    onClick={() => setDiscountType('percent')}
                    className={`px-1.5 py-0.5 rounded font-bold ${discountType === 'percent' ? 'bg-blue-600 text-white' : 'text-muted-foreground'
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
                  className="w-16 bg-background border border-border rounded-lg px-2 py-1 text-xs text-right font-bold focus:outline-hidden"
                />
              </div>
            </div>

            {/* Dynamic GST Toggle (initialized from Settings pos.defaultTaxEnabled) */}
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 cursor-pointer text-muted-foreground select-none">
                <input
                  type="checkbox"
                  checked={taxEnabled}
                  onChange={e => setTaxEnabled(e.target.checked)}
                  className="rounded border-border text-blue-600 h-4 w-4"
                />
                <span className="font-medium text-foreground">
                  Apply GST ({taxRatePercent}%)
                </span>
              </label>
              {taxEnabled && (
                <span className="font-bold text-foreground">₹{taxAmount.toFixed(2)}</span>
              )}
            </div>

            {/* Grand Total */}
            <div className="flex justify-between items-center pt-2 border-t border-border">
              <span className="font-extrabold text-sm text-foreground">Grand Total:</span>
              <span className="font-black text-2xl text-blue-600 dark:text-blue-400">
                ₹{grandTotal.toFixed(2)}
              </span>
            </div>
          </div>

          {/* Payment Mode Selector (default preselected from Settings pos.defaultPaymentMode) */}
          <div className="px-3 py-2 border-t border-border bg-muted/20 flex gap-1.5 shrink-0">
            <button
              onClick={() => setPaymentMode('Cash')}
              className={`flex-1 py-1.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-all ${paymentMode === 'Cash'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-background border border-border text-muted-foreground hover:text-foreground'
                }`}
            >
              <Banknote className="w-3.5 h-3.5" /> Cash
            </button>
            <button
              onClick={() => setPaymentMode('UPI')}
              className={`flex-1 py-1.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-all ${paymentMode === 'UPI'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-background border border-border text-muted-foreground hover:text-foreground'
                }`}
            >
              <QrCode className="w-3.5 h-3.5" /> UPI QR
            </button>
            <button
              onClick={() => setPaymentMode('Card')}
              className={`flex-1 py-1.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-all ${paymentMode === 'Card'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'bg-background border border-border text-muted-foreground hover:text-foreground'
                }`}
            >
              <CreditCard className="w-3.5 h-3.5" /> Card
            </button>
          </div>

          {/* Dynamic UPI QR Code Display (Active when UPI is chosen & cart has items) */}
          {paymentMode === 'UPI' && grandTotal > 0 && (
            <div className="px-3 py-2 border-t border-border bg-blue-500/5 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                {upiQrDataUrl ? (
                  <button
                    type="button"
                    onClick={() => setShowFullscreenQr(true)}
                    className="relative group p-1 bg-white rounded-lg border border-border shadow-xs hover:border-blue-500 transition-all cursor-pointer"
                    title="Click to Enlarge QR Code for Customer"
                  >
                    <img src={upiQrDataUrl} alt="UPI QR" className="w-14 h-14 object-contain" />
                    <div className="absolute inset-0 bg-black/40 rounded-lg opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white text-[9px] font-bold">
                      Enlarge
                    </div>
                  </button>
                ) : (
                  <div className="w-14 h-14 bg-muted/60 rounded-lg flex items-center justify-center text-[10px] text-muted-foreground text-center p-1 font-semibold">
                    Set UPI ID in Settings
                  </div>
                )}
                <div className="flex flex-col text-left">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-blue-600 dark:text-blue-400">Scan & Pay via UPI</span>
                    <span className="text-[10px] bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 font-extrabold px-1.5 py-0.2 rounded-full">
                      ₹{grandTotal.toFixed(0)}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-muted-foreground truncate max-w-[170px]" title={configuredUpiId}>
                    {configuredUpiId || 'No UPI ID set'}
                  </span>
                  <span className="text-[10px] text-muted-foreground/80 mt-0.5">
                    GPay • PhonePe • Paytm • BHIM
                  </span>
                </div>
              </div>

              {upiQrDataUrl && (
                <button
                  type="button"
                  onClick={() => setShowFullscreenQr(true)}
                  className="px-2 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold shrink-0 shadow-xs flex items-center gap-1 transition-colors"
                >
                  <Maximize2 className="w-3 h-3" />
                  <span>Show QR</span>
                </button>
              )}
            </div>
          )}

          {/* Cash Tendered & Change Calculator (Active when Cash is chosen) */}
          {paymentMode === 'Cash' && grandTotal > 0 && (
            <div className="px-3 py-2 border-t border-border bg-emerald-500/5 space-y-1.5 shrink-0">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-muted-foreground flex items-center gap-1">
                  <Coins className="w-3.5 h-3.5 text-emerald-600" /> Cash Tendered:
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
                  className={`text-xs font-black px-2 py-1 rounded-md flex justify-between items-center ${changeDue >= 0
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                    : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                    }`}
                >
                  <span>{changeDue >= 0 ? 'Change to Return:' : 'Remaining Due:'}</span>
                  <span className="text-sm font-extrabold">₹{Math.abs(changeDue).toFixed(0)}</span>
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
              className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all disabled:opacity-50"
              title="Settle order in Cash and print both KOT and Bill separately at one click (Alt+Q)"
            >
              <Zap className="w-4 h-4 fill-current" />
              <span>⚡ Quick Cash & Settle (Print KOT + Bill)</span>
            </button>

            {/* Split row: Fire KOT & Settle with selected mode */}
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleSubmitOrder('New', 'kot')}
                disabled={isSubmitting || cart.length === 0}
                className="py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 transition-all disabled:opacity-50"
                title="Save order and fire KOT to kitchen printer (F8)"
              >
                <ChefHat className="w-3.5 h-3.5" />
                <span>Fire KOT (F8)</span>
              </button>

              <button
                onClick={() => handleSubmitOrder('Completed', 'bill')}
                disabled={isSubmitting || cart.length === 0}
                className="py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 transition-all disabled:opacity-50"
                title="Settle with active payment mode and print bill (F4)"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>Settle & Bill (F4)</span>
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
                <span className="text-muted-foreground">⚡ Quick Settle (KOT + Bill)</span>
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

      {/* Fullscreen Customer UPI QR Modal */}
      {showFullscreenQr && upiQrDataUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-3xl p-6 sm:p-8 max-w-sm w-full text-center shadow-2xl flex flex-col items-center gap-4 relative animate-in fade-in zoom-in-95 duration-150">
            <button
              onClick={() => setShowFullscreenQr(false)}
              className="absolute top-4 right-4 p-2 rounded-full hover:bg-muted text-muted-foreground transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex flex-col items-center">
              <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                {settings?.restaurantName || 'Shifa Hotel'}
              </span>
              <span className="text-xl font-black text-foreground mt-0.5">
                Scan to Pay ₹{grandTotal.toFixed(2)}
              </span>
              <span className="text-xs text-muted-foreground">
                Table {tableNumber} • Inv #{invoiceNo}
              </span>
            </div>

            {/* High-Resolution Dynamic QR Display */}
            <div className="bg-white p-4 rounded-2xl border-2 border-slate-200 shadow-md">
              <img
                src={upiQrDataUrl}
                alt="UPI Payment QR Code"
                className="w-56 h-56 object-contain"
              />
            </div>

            {/* UPI ID Info with copy shortcut */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-muted/60 border border-border text-xs w-full justify-between">
              <span className="font-mono text-muted-foreground truncate">{configuredUpiId}</span>
              <button
                type="button"
                onClick={() => {
                  if (navigator?.clipboard && configuredUpiId) {
                    navigator.clipboard.writeText(configuredUpiId);
                    setCopiedUpi(true);
                    setTimeout(() => setCopiedUpi(false), 2000);
                  }
                }}
                className="text-primary hover:underline text-[11px] font-bold flex items-center gap-1 shrink-0"
              >
                {copiedUpi ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedUpi ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="text-[11px] text-muted-foreground">
              Accepts Google Pay, PhonePe, Paytm, BHIM, Cred & Banking UPI apps
            </div>

            <div className="grid grid-cols-2 gap-2 w-full pt-2">
              <button
                type="button"
                onClick={() => setShowFullscreenQr(false)}
                className="py-2.5 rounded-xl bg-muted hover:bg-muted/80 text-foreground font-bold text-xs transition-colors"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowFullscreenQr(false);
                  handleSubmitOrder('Completed', 'bill');
                }}
                className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-colors shadow-xs"
              >
                Paid & Settle (F4)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Table QR Codes Generator Modal */}
      {isTableQrModalOpen && (
        <TableQrModal
          isOpen={isTableQrModalOpen}
          onClose={() => setIsTableQrModalOpen(false)}
          tableCount={configuredTableCount}
          restaurantName={settings?.restaurantName || 'Shifa Hotel'}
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
    </div>
  );
}
