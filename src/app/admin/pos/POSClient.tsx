'use client';

import { useState, useEffect, useMemo } from 'react';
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
  RefreshCw,
  CheckCircle,
  Clock,
  Sparkles,
} from 'lucide-react';
import { placeOrder, getNextInvoiceNumber } from '@/app/actions';
import { POSOrderItem, PaymentMethod } from '@/lib/printer/types';
import { PrinterService } from '@/lib/printer/PrinterService';
import PrintPreviewModal from '@/components/pos/PrintPreviewModal';

interface POSClientProps {
  categories: any[];
  initialItems: any[];
  settings: any;
  nextInvoiceNo: string;
}

const COMMON_TABLES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '12', 'Takeaway'];

export default function POSClient({
  categories,
  initialItems,
  settings,
  nextInvoiceNo: initialInvoiceNo,
}: POSClientProps) {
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
  const [taxEnabled, setTaxEnabled] = useState<boolean>(false);
  const [paymentMode, setPaymentMode] = useState<PaymentMethod>('Cash');

  // Order submission & Printing state
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [lastPlacedOrder, setLastPlacedOrder] = useState<any | null>(null);
  const [printModalOpen, setPrintModalOpen] = useState<boolean>(false);
  const [printModalTab, setPrintModalTab] = useState<'bill' | 'kot'>('bill');
  const [successToast, setSuccessToast] = useState<string>('');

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

  // Cart mutations
  const addToCart = (item: any) => {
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
    setCart(prev => prev.filter(i => i.id !== id));
  };

  const updateItemNotes = (id: number | string, notes: string) => {
    setCart(prev =>
      prev.map(i => (i.id === id ? { ...i, notes } : i))
    );
  };

  const clearCart = () => {
    setCart([]);
    setDiscountValue(0);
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
    if (!taxEnabled) return 0;
    return (subtotal - discountAmount) * 0.05; // 5% GST
  }, [subtotal, discountAmount, taxEnabled]);

  const grandTotal = useMemo(() => {
    return Math.max(0, Math.round(subtotal - discountAmount + taxAmount));
  }, [subtotal, discountAmount, taxAmount]);

  // Order Submission & Printing
  const handleSubmitOrder = async (
    status: 'New' | 'Completed',
    printType: 'kot' | 'bill' | 'none'
  ) => {
    if (cart.length === 0) {
      alert('Please add at least one item to the cart.');
      return;
    }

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
        paymentMode,
        status,
        createdAt: Date.now(),
      };

      const res = await placeOrder(orderPayload, idempotencyKey);
      if (res.success) {
        const fullOrder = { ...orderPayload, id: res.orderId };
        setLastPlacedOrder(fullOrder);

        // Print triggers
        if (printType === 'kot') {
          PrinterService.printKOT({
            id: 'KOT-' + Date.now(),
            batchNumber: 1,
            timestamp: Date.now(),
            orderId: res.orderId,
            tableNumber,
            type: 'NEW',
            items: cart,
          });
        } else if (printType === 'bill') {
          PrinterService.printCustomerBill(
            fullOrder,
            {
              name: settings.restaurantName || 'Hotel',
              address: settings.address,
              phone: settings.phone,
              gstin: settings.gstin,
              fssai: settings.fssai,
            },
            false
          );
        }

        setSuccessToast(`Order #${res.orderId.slice(-6)} placed successfully!`);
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

  return (
    <div className="flex flex-col h-[calc(100vh-5rem)] gap-4 overflow-hidden">
      {/* Top Banner / Order Metadata Bar */}
      <div className="bg-card border border-border rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-4 shrink-0">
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
              <span className="text-[10px] text-muted-foreground font-semibold">POS Billing</span>
            </div>
          </div>

          {/* Order Type Toggle */}
          <div className="flex bg-muted p-1 rounded-xl">
            <button
              onClick={() => handleOrderTypeChange('Dine-In')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                orderType === 'Dine-In'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              🍽️ Dine-In
            </button>
            <button
              onClick={() => handleOrderTypeChange('Takeaway')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                orderType === 'Takeaway'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              🥡 Takeaway
            </button>
          </div>

          {/* Table Chips (Dine-in) */}
          {orderType === 'Dine-In' && (
            <div className="flex items-center gap-1.5 overflow-x-auto max-w-[320px] sm:max-w-md py-1">
              {COMMON_TABLES.filter(t => t !== 'Takeaway').map(t => (
                <button
                  key={t}
                  onClick={() => setTableNumber(t)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all shrink-0 ${
                    tableNumber === t
                      ? 'bg-amber-500 text-white shadow-xs scale-105'
                      : 'bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground'
                  }`}
                >
                  T{t}
                </button>
              ))}
            </div>
          )}

          {/* Custom Table Input */}
          <div className="flex items-center gap-1 text-xs">
            <span className="text-muted-foreground font-medium">Table:</span>
            <input
              type="text"
              value={tableNumber}
              onChange={e => setTableNumber(e.target.value)}
              className="w-20 bg-background border border-border rounded-lg px-2 py-1 text-xs font-bold text-center focus:outline-hidden focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">Invoice:</span>
            <span className="font-mono font-bold bg-muted px-2 py-1 rounded-lg text-foreground">
              #{invoiceNo}
            </span>
          </div>

          <button
            onClick={() => {
              if (lastPlacedOrder) {
                setPrintModalOpen(true);
              } else {
                alert('Place an order first to open receipt console.');
              }
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-background hover:bg-muted font-semibold transition-colors shadow-xs"
          >
            <Sliders className="w-3.5 h-3.5 text-blue-500" />
            <span>Printer Console</span>
          </button>
        </div>
      </div>

      {/* Main Grid: Left Catalog, Right Cart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0 overflow-hidden">
        {/* LEFT COLUMN: Catalog (7 cols on lg) */}
        <div className="lg:col-span-7 xl:col-span-8 flex flex-col h-full bg-card border border-border rounded-2xl overflow-hidden shadow-xs">
          {/* Search & Category Pills */}
          <div className="p-4 border-b border-border space-y-3 bg-muted/20 shrink-0">
            {/* Search input */}
            <div className="relative">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search food items by name..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full bg-background border border-border rounded-xl pl-10 pr-4 py-2 text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-foreground"
                >
                  Clear
                </button>
              )}
            </div>

            {/* Categories horizontal scroll */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              <button
                onClick={() => setSelectedCategory('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                  selectedCategory === 'all'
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
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                    selectedCategory === cat.id
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-background border border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </div>

          {/* Food Items Grid */}
          <div className="p-4 flex-1 overflow-y-auto">
            {filteredItems.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-muted-foreground py-16">
                <UtensilsCrossed className="w-10 h-10 opacity-30 mb-2" />
                <p className="text-sm font-medium">No menu items found</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
                {filteredItems.map(item => {
                  const cartItem = cart.find(c => c.id === item.id);
                  const isVeg = item.dietary === 'Veg';
                  return (
                    <div
                      key={item.id}
                      onClick={() => addToCart(item)}
                      className={`group relative bg-background border rounded-2xl p-3 flex flex-col justify-between cursor-pointer select-none transition-all active:scale-95 shadow-xs hover:border-blue-500 hover:shadow-md ${
                        cartItem
                          ? 'border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/20 dark:bg-blue-950/20'
                          : 'border-border'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span
                            className={`w-2.5 h-2.5 rounded-full border ${
                              isVeg ? 'border-green-600 bg-green-500' : 'border-red-600 bg-red-500'
                            }`}
                            title={item.dietary || 'Non-Veg'}
                          />
                          {cartItem && (
                            <span className="bg-blue-600 text-white text-[11px] font-bold px-2 py-0.5 rounded-full">
                              {cartItem.quantity}x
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
                        <div className="w-7 h-7 rounded-xl bg-muted group-hover:bg-blue-600 group-hover:text-white flex items-center justify-center transition-colors">
                          <Plus className="w-4 h-4" />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Real-Time Cart & Settle Panel (5 cols on lg) */}
        <div className="lg:col-span-5 xl:col-span-4 flex flex-col h-full bg-card border border-border rounded-2xl overflow-hidden shadow-xs">
          {/* Cart Header */}
          <div className="p-4 border-b border-border bg-muted/20 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-blue-600" />
              <h3 className="font-bold text-sm">Current Order</h3>
              <span className="bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 font-bold text-xs px-2 py-0.5 rounded-full">
                {cart.reduce((a, b) => a + b.quantity, 0)} items
              </span>
            </div>
            {cart.length > 0 && (
              <button
                onClick={clearCart}
                className="text-xs text-red-500 hover:text-red-600 font-semibold flex items-center gap-1 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
            )}
          </div>

          {/* Cart Items List */}
          <div className="p-4 flex-1 overflow-y-auto space-y-3">
            {cart.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-muted-foreground py-16">
                <ShoppingBag className="w-10 h-10 opacity-30 mb-2" />
                <p className="text-sm font-medium">Cart is empty</p>
                <p className="text-xs text-muted-foreground/80 mt-1">
                  Tap food items from catalog to add
                </p>
              </div>
            ) : (
              cart.map(item => (
                <div
                  key={item.id}
                  className="bg-background border border-border rounded-xl p-3 space-y-2 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold text-sm leading-tight flex-1">
                      {item.name}
                    </span>
                    <span className="font-extrabold text-sm text-foreground">
                      ₹{item.price * item.quantity}
                    </span>
                  </div>

                  {/* Quantity Stepper & Cooking Notes */}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <input
                      type="text"
                      placeholder="Chef note (e.g. less spicy)"
                      value={item.notes || ''}
                      onChange={e => updateItemNotes(item.id, e.target.value)}
                      className="flex-1 bg-muted/40 border border-border rounded-lg px-2 py-1 text-[11px] focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                    />

                    <div className="flex items-center gap-1 bg-muted rounded-lg p-0.5 shrink-0">
                      <button
                        onClick={() => updateQuantity(item.id, -1)}
                        className="w-6 h-6 rounded-md bg-background hover:bg-muted-foreground/10 flex items-center justify-center text-foreground font-bold transition-colors"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-6 text-center text-xs font-bold">{item.quantity}</span>
                      <button
                        onClick={() => updateQuantity(item.id, 1)}
                        className="w-6 h-6 rounded-md bg-background hover:bg-muted-foreground/10 flex items-center justify-center text-foreground font-bold transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <button
                      onClick={() => removeFromCart(item.id)}
                      className="p-1 text-muted-foreground hover:text-red-500 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Pricing Summary & Discounts */}
          <div className="p-4 border-t border-border bg-muted/10 space-y-2 text-xs shrink-0">
            <div className="flex justify-between text-muted-foreground">
              <span>Subtotal:</span>
              <span className="font-bold text-foreground">₹{subtotal.toFixed(2)}</span>
            </div>

            {/* Discount selector */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 text-muted-foreground">
                <Percent className="w-3.5 h-3.5" />
                <span>Discount:</span>
              </div>
              <div className="flex items-center gap-1">
                <div className="flex rounded-lg border border-border bg-background p-0.5 text-[10px]">
                  <button
                    onClick={() => setDiscountType('flat')}
                    className={`px-1.5 py-0.5 rounded font-bold ${
                      discountType === 'flat' ? 'bg-blue-600 text-white' : 'text-muted-foreground'
                    }`}
                  >
                    ₹
                  </button>
                  <button
                    onClick={() => setDiscountType('percent')}
                    className={`px-1.5 py-0.5 rounded font-bold ${
                      discountType === 'percent' ? 'bg-blue-600 text-white' : 'text-muted-foreground'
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

            {/* GST toggle */}
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 cursor-pointer text-muted-foreground select-none">
                <input
                  type="checkbox"
                  checked={taxEnabled}
                  onChange={e => setTaxEnabled(e.target.checked)}
                  className="rounded border-border text-blue-600"
                />
                <span>Apply GST (5%)</span>
              </label>
              {taxEnabled && (
                <span className="font-bold text-foreground">₹{taxAmount.toFixed(2)}</span>
              )}
            </div>

            {/* Grand Total */}
            <div className="flex justify-between items-center pt-2 border-t border-border">
              <span className="font-extrabold text-sm text-foreground">Grand Total:</span>
              <span className="font-black text-xl text-blue-600 dark:text-blue-400">
                ₹{grandTotal.toFixed(2)}
              </span>
            </div>
          </div>

          {/* Payment Mode Selector */}
          <div className="px-4 py-2 border-t border-border bg-muted/20 flex gap-1.5 shrink-0">
            <button
              onClick={() => setPaymentMode('Cash')}
              className={`flex-1 py-1.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-all ${
                paymentMode === 'Cash'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-background border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Banknote className="w-3.5 h-3.5" /> Cash
            </button>
            <button
              onClick={() => setPaymentMode('UPI')}
              className={`flex-1 py-1.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-all ${
                paymentMode === 'UPI'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-background border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" /> UPI QR
            </button>
            <button
              onClick={() => setPaymentMode('Card')}
              className={`flex-1 py-1.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-all ${
                paymentMode === 'Card'
                  ? 'bg-purple-600 text-white shadow-xs'
                  : 'bg-background border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" /> Card
            </button>
          </div>

          {/* Primary Action Buttons */}
          <div className="p-4 border-t border-border bg-background grid grid-cols-2 gap-2 shrink-0">
            {/* Fire KOT */}
            <button
              onClick={() => handleSubmitOrder('New', 'kot')}
              disabled={isSubmitting || cart.length === 0}
              className="py-3 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all disabled:opacity-50"
              title="Save order and print kitchen ticket"
            >
              <ChefHat className="w-4 h-4" />
              <span>Fire KOT</span>
            </button>

            {/* Settle & Print Bill */}
            <button
              onClick={() => handleSubmitOrder('Completed', 'bill')}
              disabled={isSubmitting || cart.length === 0}
              className="py-3 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all disabled:opacity-50"
              title="Collect payment and print customer tax receipt"
            >
              <Receipt className="w-4 h-4" />
              <span>Settle & Bill</span>
            </button>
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

      {/* Print Preview & Settings Modal */}
      {printModalOpen && lastPlacedOrder && (
        <PrintPreviewModal
          isOpen={printModalOpen}
          onClose={() => setPrintModalOpen(false)}
          order={lastPlacedOrder}
          defaultTab={printModalTab}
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
