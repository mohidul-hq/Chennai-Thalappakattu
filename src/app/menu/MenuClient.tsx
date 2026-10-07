'use client';

import { useState, useEffect, useId, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { Search, Sparkles, Phone, Gift, ShoppingCart, Plus, Minus, X, CheckCircle2, ReceiptText, Utensils, Lock } from 'lucide-react';
import { trackVisitor, placeOrder } from '@/app/actions';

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

export default function MenuClient({ items, categories, settings }: { items: any[], categories: any[], settings: any }) {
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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [orderComplete, setOrderComplete] = useState<{id: string} | null>(null);
  
  // Idempotency key per cart session
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [tableFromUrl, setTableFromUrl] = useState(!!_urlTable);


  const dietaries = ['Veg', 'Non-Veg'];

  useEffect(() => {
    trackVisitor().catch(console.error);
    setMounted(true);
    const savedStamps = parseInt(localStorage.getItem('loyalty_stamps') || '0');
    setStamps(savedStamps);
    setIdempotencyKey(crypto.randomUUID());
  }, []);

  const addToCart = (item: any) => {
    setCart(prev => {
      const existing = prev.find(i => i.id === item.id);
      if (existing) {
        return prev.map(i => i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i);
      }
      return [...prev, { ...item, quantity: 1 }];
    });
  };

  const removeFromCart = (id: number) => {
    setCart(prev => prev.map(i => i.id === id ? { ...i, quantity: i.quantity - 1 } : i).filter(i => i.quantity > 0));
  };
  
  const getCartCount = () => cart.reduce((acc, i) => acc + i.quantity, 0);
  const getCartTotal = () => cart.reduce((acc, i) => acc + (i.price * i.quantity), 0);
  const getCartItemQuantity = (id: number) => cart.find(i => i.id === id)?.quantity || 0;

  const handlePlaceOrder = async () => {
    if (!tableNumber.trim()) {
      alert("Please enter a Table Number.");
      return;
    }
    
    setIsSubmitting(true);
    const orderData = {
      tableNumber,
      items: cart,
      totalAmount: getCartTotal()
    };
    
    try {
      const res = await placeOrder(orderData, idempotencyKey);
      if (res.success) {
        setOrderComplete({ id: res.orderId });
        setCart([]);
        setIdempotencyKey(crypto.randomUUID()); // Reset for next order
      }
    } catch (err) {
      alert("Failed to place order. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const getCategoryName = (id: number) => {
    return categories.find(c => c.id === id)?.name || 'Unknown';
  };

  const filteredItems = items.filter(item => {
    if (item.status !== 'Available') return false;
    if (activeCategory !== 'All' && getCategoryName(item.categoryId) !== activeCategory) return false;
    if (activeDietary !== 'All' && item.dietary !== activeDietary) return false;
    if (query && !item.name.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });

  const specialItems = items.filter(item => item.status === 'Available' && item.isSpecial);

  return (
    <div className="w-full bg-background text-foreground min-h-screen">
      <main className="flex flex-col mx-auto max-w-[402px] min-h-screen overflow-x-hidden relative">
        
        {/* Header */}
        <header className="flex items-center justify-between py-4 px-4 border-b border-border">
          <Link href="/" className="flex items-center gap-3 hover:opacity-80 transition-opacity">
            <div className="flex flex-col justify-center">
              <h1 className="text-[16px] font-bold tracking-[0.15em] text-primary leading-none mb-1">{settings.restaurantName || 'SHIFA HOTEL'}</h1>
              <p className="text-[10px] text-muted-foreground font-semibold uppercase tracking-[0.2em]">Digital Menu</p>
            </div>
          </Link>
          <a 
            href={`tel:${settings.phone?.replace(/\s+/g, '') || '+919933205840'}`}
            className="flex items-center gap-1.5 bg-primary text-primary-foreground rounded-full text-[11px] font-bold px-3.5 py-2 hover:opacity-90 active:scale-95 transition-all shadow-sm shrink-0"
          >
            <Phone className="w-3 h-3" />
            <span>Call</span>
          </a>
        </header>

        {/* Sticky Filter Panel */}
        <div className="sticky top-0 z-20 bg-background/95 backdrop-blur-md border-b border-border px-4 py-3 -mx-4 ml-0 mr-0 w-full max-w-[402px]">
          
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide snap-x whitespace-nowrap -mx-4 px-4">
            <button 
              onClick={() => setActiveCategory('All')}
              className={`shrink-0 rounded-full px-4 py-2.5 text-xs snap-center ${activeCategory === 'All' ? 'bg-primary text-primary-foreground font-semibold' : 'border border-border bg-card text-muted-foreground'}`}
            >
              All
            </button>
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
                className="w-full pl-8 pr-3 py-2 bg-card border border-border rounded-full text-[12px] outline-none focus:border-primary transition-colors placeholder:text-muted-foreground"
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
                        <p className={`text-[10px] font-semibold mt-1 ${item.dietary === 'Veg' ? 'text-green-700' : 'text-red-600'}`}>{item.dietary}</p>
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
                  <button key={item.id} onClick={() => setSelectedItem(item)} className="flex items-center gap-4 bg-card border border-border rounded-2xl p-3 mb-3 text-left w-full shadow-sm">
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between gap-2">
                        <p className="font-bold truncate">{item.name}</p>
                        <p className="font-bold text-primary">₹{item.price}</p>
                      </div>
                      <p className="text-xs text-muted-foreground mt-2 line-clamp-2">{item.description}</p>
                      {settings.showDietary && (
                        <p className={`text-[10px] font-semibold mt-3 ${item.dietary === 'Veg' ? 'text-green-700' : 'text-red-600'}`}>{item.dietary}</p>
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
            <h2 className="text-xl font-bold text-primary">{settings.restaurantName || 'Shifa Hotel'}</h2>
            <p className="text-xs font-semibold text-muted-foreground mt-5">Address</p>
            <p className="text-sm leading-5 mt-1">{settings.address || 'Opp. Mahindra Showroom, Bathu Basti, Garacharma, Sri Vijaya Puram, South Andaman'}</p>
            <p className="text-xs font-semibold text-muted-foreground mt-4">Contact</p>
            <p className="text-sm mt-1">{settings.phone || '+91 9933205840'}</p>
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
                  <span className={`w-2.5 h-2.5 rounded-full ${selectedItem.dietary === 'Veg' ? 'bg-green-500' : 'bg-red-500'}`}></span>
                  <p className={`text-xs font-semibold ${selectedItem.dietary === 'Veg' ? 'text-green-700' : 'text-red-600'}`}>{selectedItem.dietary}</p>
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
                        className="w-full bg-primary text-primary-foreground font-bold text-[15px] rounded-xl py-4 shadow-md hover:opacity-90 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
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
              <button onClick={() => setSelectedItem(null)} className="w-full text-center text-sm font-semibold text-muted-foreground mt-4 py-2">Continue Browsing</button>
            </div>
          </div>
        )}

        {/* Floating Cart Bar */}
        {settings.acceptOrders && cart.length > 0 && !isCheckoutOpen && !orderComplete && (
          <div className="fixed bottom-0 left-0 right-0 z-40 bg-background/80 backdrop-blur-md border-t border-border p-4 animate-[slideUp_0.3s_ease-out] flex justify-center">
            <div className="w-full max-w-[402px]">
              <button 
                onClick={() => setIsCheckoutOpen(true)}
                className="w-full bg-primary text-primary-foreground flex items-center justify-between rounded-2xl p-4 shadow-xl active:scale-[0.98] transition-all"
              >
                <div className="flex items-center gap-3">
                  <div className="bg-primary-foreground/20 w-10 h-10 rounded-full flex items-center justify-center font-bold">
                    {getCartCount()}
                  </div>
                  <div className="text-left">
                    <p className="text-xs opacity-90 font-medium">Total Amount</p>
                    <p className="font-bold text-lg">₹{getCartTotal()}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 font-bold bg-primary-foreground/20 px-4 py-2 rounded-xl">
                  View Cart <ShoppingCart className="w-4 h-4" />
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
                  <h2 className="text-xl font-bold tracking-tight">Order Summary</h2>
                </div>
                <button onClick={() => setIsCheckoutOpen(false)} className="p-2 bg-muted hover:bg-muted/80 transition-colors rounded-full text-foreground"><X className="w-5 h-5" /></button>
              </header>
              
              <div className="flex-1 overflow-y-auto p-5 pb-24">
                
                <div className="bg-card border border-border rounded-2xl p-1 shadow-sm mb-6">
                  {cart.map((item, idx) => (
                    <div key={item.id} className={`flex justify-between items-center p-3 ${idx !== cart.length - 1 ? 'border-b border-border border-dashed' : ''}`}>
                      <div className="flex-1 min-w-0 pr-3">
                        <p className="font-semibold text-[15px] text-foreground leading-tight">{item.name}</p>
                        <p className="text-muted-foreground font-medium mt-1 text-[13px]">
                          ₹{item.price} <span className="mx-1 text-[11px]">x</span> {item.quantity} <span className="mx-1 text-[11px]">=</span> <span className="text-primary font-bold text-sm">₹{item.price * item.quantity}</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-3 bg-muted/50 rounded-lg p-1 border border-border">
                        <button onClick={() => removeFromCart(item.id)} className="w-7 h-7 flex items-center justify-center bg-background rounded text-muted-foreground shadow-sm active:scale-95"><Minus className="w-3.5 h-3.5" /></button>
                        <span className="font-bold text-[13px] min-w-[16px] text-center">{item.quantity}</span>
                        <button onClick={() => addToCart(item)} className="w-7 h-7 flex items-center justify-center bg-background rounded text-primary shadow-sm active:scale-95"><Plus className="w-3.5 h-3.5" /></button>
                      </div>
                    </div>
                  ))}
                </div>
                
                <div className="bg-card border border-border rounded-2xl p-5 shadow-sm relative overflow-hidden mb-6">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-primary/5 rounded-bl-full -mr-4 -mt-4 z-0"></div>
                  <label className="relative z-10 flex items-center gap-2 text-sm font-bold mb-3 text-foreground">
                    <Utensils className="w-4 h-4 text-primary" /> Table Number <span className="text-red-500">*</span>
                    {tableFromUrl && (
                      <span className="ml-auto flex items-center gap-1 text-[10px] font-semibold text-green-700 bg-green-100 px-2 py-0.5 rounded-full">
                        <Lock className="w-2.5 h-2.5" /> Auto-filled
                      </span>
                    )}
                  </label>
                  <input 
                    type="text" 
                    value={tableNumber}
                    onChange={(e) => { setTableNumber(e.target.value); setTableFromUrl(false); }}
                    placeholder="e.g. 5 or Window Seat"
                    readOnly={tableFromUrl}
                    className={`relative z-10 w-full bg-background border rounded-xl px-4 py-3.5 outline-none transition-all font-semibold placeholder:font-medium placeholder:text-muted-foreground/60 text-[15px] ${
                      tableFromUrl
                        ? 'border-green-300 bg-green-50 text-green-800 cursor-default'
                        : 'border-border focus:border-primary focus:ring-2 focus:ring-primary/20'
                    }`}
                  />
                  <p className="relative z-10 text-[11px] text-muted-foreground mt-2">
                    {tableFromUrl ? '✓ Table detected from your QR code.' : 'Required so our staff knows where to bring your food.'}
                  </p>
                </div>
                

              </div>
              
              <div className="p-4 border-t border-border bg-background/95 backdrop-blur-md absolute bottom-0 left-0 right-0 z-20">
                <button 
                  onClick={handlePlaceOrder}
                  disabled={isSubmitting || cart.length === 0}
                  className="w-full bg-primary text-primary-foreground font-bold text-[16px] rounded-xl py-4 shadow-[0_8px_20px_rgba(var(--primary),0.3)] active:scale-[0.98] transition-all disabled:opacity-50 disabled:shadow-none flex justify-center items-center gap-2"
                >
                  {isSubmitting ? (
                    <div className="w-5 h-5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin"></div>
                  ) : (
                    <>Confirm Order &mdash; ₹{getCartTotal()} <Sparkles className="w-5 h-5" /></>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Order Complete Modal */}
        {orderComplete && (
          <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-background p-6 text-center">
            <CheckCircle2 className="w-24 h-24 text-green-500 mb-6 animate-[bounce_1s_ease-out]" />
            <h2 className="text-3xl font-bold mb-2">Order Placed!</h2>
            <p className="text-muted-foreground mb-6">Your order <strong className="text-foreground">{orderComplete.id}</strong> has been sent to the kitchen.</p>
            <button 
              onClick={() => { setOrderComplete(null); setIsCheckoutOpen(false); }}
              className="bg-primary text-primary-foreground font-bold px-8 py-3 rounded-full shadow-lg active:scale-95 transition-transform"
            >
              Back to Menu
            </button>
          </div>
        )}

        {/* Floating Loyalty Button */}
        {settings?.loyalty?.enabled && mounted && (
          <div className="fixed bottom-28 right-6 z-40 animate-[bounce_2s_infinite]">
            <Link href="/loyalty" className="relative flex items-center justify-center w-14 h-14 bg-amber-500 text-white rounded-full shadow-[0_8px_30px_rgba(245,158,11,0.4)] hover:scale-110 active:scale-95 transition-all border-2 border-amber-300">
              <Gift className="w-6 h-6" />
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
