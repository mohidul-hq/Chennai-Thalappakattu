'use client';

import { useState, useEffect } from 'react';
import { Plus, Search, Trash2, UtensilsCrossed, Flame, Edit, X, Check, Clock } from 'lucide-react';
import Image from 'next/image';
import { addItem, updateMenuItem, deleteItem, uploadImage } from '@/app/actions';
import { OfflineStorage } from '@/lib/offline/offlineStorage';
import { isTandoorItem } from '@/lib/printer/kitchenRouting';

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

const shimmerDataUrl = `data:image/svg+xml;base64,${toBase64(shimmer(400, 300))}`;

function generateDishInitials(name: string): string {
  let str = (name || '').trim();
  const halfMatch = /\(Half\)/i.test(str);
  const personMatch = str.match(/\((\d+)\s*Persons?\)/i);
  const khuskaMatch = /\(Khuska\)/i.test(str);
  str = str.replace(/\(.*?\)/g, '').trim();
  str = str.replace(/[^a-zA-Z0-9\s\-]/g, ' ');
  const words = str.split(/[\s\-]+/).filter(Boolean);
  const codeParts = words.map(w => {
    if (/^\d+$/.test(w)) return w;
    const digitMatch = w.match(/^(\d+)(.*)/);
    if (digitMatch) {
      return digitMatch[1] + (digitMatch[2] ? digitMatch[2][0].toLowerCase() : '');
    }
    return w[0].toLowerCase();
  });
  let code = codeParts.join('');
  if (personMatch) code += personMatch[1];
  else if (halfMatch) code += 'h';
  else if (khuskaMatch) code += 'k';
  return code;
}

export default function MenuItemsClient({ initialItems, categories }: { initialItems: any[], categories: any[] }) {
  const [items, setItems] = useState<any[]>(() => {
    if (Array.isArray(initialItems) && initialItems.length > 0) return initialItems;
    const cached = OfflineStorage.getCachedMenuCatalog();
    return cached?.items || [];
  });

  useEffect(() => {
    if (Array.isArray(initialItems) && initialItems.length > 0) {
      setItems(initialItems);
      OfflineStorage.cacheMenuCatalog(categories || [], initialItems);
    } else {
      const cached = OfflineStorage.getCachedMenuCatalog();
      if (cached?.items && cached.items.length > 0) {
        setItems(cached.items);
      }
    }
  }, [initialItems, categories]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<any>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'combos' | 'regular'>('all');
  
  // Form State
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id || 1);
  const [price, setPrice] = useState('');
  const [kitchen, setKitchen] = useState('');
  const [dietary, setDietary] = useState('Veg');
  const [status, setStatus] = useState('Available');
  const [image, setImage] = useState('');
  const [description, setDescription] = useState('');
  const [isSpecial, setIsSpecial] = useState(false);
  const [isPopular, setIsPopular] = useState(false);
  const [isLimited, setIsLimited] = useState(false);
  const [isCombo, setIsCombo] = useState(false);
  const [originalPrice, setOriginalPrice] = useState('');
  const [comboItems, setComboItems] = useState<Array<{ name: string; quantity: number; portion?: string; dietary?: string }>>([
    { name: '', quantity: 1, portion: '', dietary: 'Non-Veg' }
  ]);
  const [onlineOrdering, setOnlineOrdering] = useState(true);
  const [swiggyPartner, setSwiggyPartner] = useState(true);
  const [prepTime, setPrepTime] = useState('15 min');
  const [availableDays, setAvailableDays] = useState<Record<string, boolean>>({
    Mon: true, Tue: true, Wed: true, Thu: true, Fri: true, Sat: true, Sun: true,
  });
  const [modifiers, setModifiers] = useState<Record<string, boolean>>({
    'Extra spicy': false, 'Add onion': false, 'Add cheese': false,
  });
  const [savedConfirmation, setSavedConfirmation] = useState(false);

  const openAddModal = () => {
    setEditingItem(null);
    setName('');
    setCode('');
    setCategoryId(categories[0]?.id || 1);
    setPrice('');
    setKitchen('');
    setDietary('Veg');
    setStatus('Available');
    setImage('');
    setDescription('');
    setIsSpecial(false);
    setIsPopular(false);
    setIsLimited(false);
    setIsCombo(false);
    setOriginalPrice('');
    setComboItems([{ name: '', quantity: 1, portion: '', dietary: 'Non-Veg' }]);
    setOnlineOrdering(true);
    setSwiggyPartner(true);
    setPrepTime('15 min');
    setAvailableDays({ Mon: true, Tue: true, Wed: true, Thu: true, Fri: true, Sat: true, Sun: true });
    setModifiers({ 'Extra spicy': false, 'Add onion': false, 'Add cheese': false });
    setIsModalOpen(true);
  };

  const openEditModal = (item: any) => {
    setEditingItem(item);
    setName(item.name || '');
    setCode(item.code ? String(item.code) : String(item.id || ''));
    setCategoryId(item.categoryId || categories[0]?.id || 1);
    setPrice(item.price ? item.price.toString() : '');
    setKitchen(item.kitchen || '');
    setDietary(item.dietary || 'Veg');
    setStatus(item.status || 'Available');
    setImage(item.image || '');
    setDescription(item.description || '');
    setIsSpecial(item.isSpecial || false);
    setIsPopular(item.isPopular || false);
    setIsLimited(Boolean(item.isLimited));
    setIsCombo(Boolean(item.isCombo));
    setOriginalPrice(item.originalPrice ? String(item.originalPrice) : '');
    setComboItems(
      Array.isArray(item.comboItems) && item.comboItems.length > 0
        ? item.comboItems.map((ci: any) => ({
            name: ci.name || '',
            quantity: Number(ci.quantity) || 1,
            portion: ci.portion || '',
            dietary: ci.dietary || 'Non-Veg',
          }))
        : [{ name: '', quantity: 1, portion: '', dietary: 'Non-Veg' }]
    );
    setOnlineOrdering(true);
    setSwiggyPartner(true);
    setPrepTime('15 min');
    setAvailableDays({ Mon: true, Tue: true, Wed: true, Thu: true, Fri: true, Sat: true, Sun: true });
    setModifiers({ 'Extra spicy': false, 'Add onion': false, 'Add cheese': false });
    setIsModalOpen(true);
  };

  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const parsedOriginalPrice = isCombo && originalPrice ? Number(originalPrice) : undefined;
      const parsedPrice = Number(price);
      const parsedSavings = parsedOriginalPrice && parsedPrice ? Math.max(0, parsedOriginalPrice - parsedPrice) : undefined;
      const cleanComboItems = isCombo
        ? comboItems.filter(ci => ci.name && ci.name.trim().length > 0).map(ci => ({
            name: ci.name.trim(),
            quantity: Number(ci.quantity) || 1,
            portion: ci.portion?.trim() || undefined,
            dietary: ci.dietary || 'Non-Veg',
          }))
        : undefined;

      const payload = {
        name,
        code: code.trim() || undefined,
        categoryId: Number(categoryId),
        price: parsedPrice,
        dietary,
        status,
        image,
        description,
        isSpecial,
        isPopular,
        isLimited,
        kitchen: kitchen || undefined,
        isCombo: Boolean(isCombo),
        originalPrice: parsedOriginalPrice,
        savingsAmount: parsedSavings,
        comboItems: cleanComboItems,
      };

      if (editingItem) {
        await updateMenuItem(editingItem.id, payload);
        setItems(items.map(i => i.id === editingItem.id ? { ...i, ...payload } : i));
      } else {
        const newId = items.length > 0 ? Math.max(...items.map(i => i.id)) + 1 : 1;
        const newItem = { id: newId, ...payload, code: code.trim() || String(newId) };
        await addItem(payload);
        setItems([...items, newItem]);
      }
      setIsModalOpen(false);
      setSavedConfirmation(true);
      window.setTimeout(() => setSavedConfirmation(false), 2400);
    } catch (err: any) {
      alert("Error saving item: " + (err.message || 'Unknown error'));
      console.error(err);
    } finally {
      setIsSaving(false);
    }
  };

  useEffect(() => {
    if (!isModalOpen) return;
    const handleKeyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsModalOpen(false);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void handleSave(event as unknown as React.FormEvent);
      }
    };
    window.addEventListener('keydown', handleKeyboard);
    return () => window.removeEventListener('keydown', handleKeyboard);
  }, [isModalOpen, name, code, categoryId, price, dietary, status, image, description, isSpecial, isPopular, isLimited, isCombo, originalPrice, comboItems]);

  const handleDelete = async (id: number) => {
    if (confirm('Are you sure you want to delete this item?')) {
      await deleteItem(id);
      setItems(items.filter(i => i.id !== id));
    }
  };

  const toggleSpecial = async (item: any) => {
    const updatedStatus = !item.isSpecial;
    await updateMenuItem(item.id, { isSpecial: updatedStatus });
    setItems(items.map(i => i.id === item.id ? { ...i, isSpecial: updatedStatus } : i));
  };

  const togglePopular = async (item: any) => {
    const updatedStatus = !item.isPopular;
    await updateMenuItem(item.id, { isPopular: updatedStatus });
    setItems(items.map(i => i.id === item.id ? { ...i, isPopular: updatedStatus } : i));
  };

  const toggleLimited = async (item: any) => {
    const updatedStatus = !item.isLimited;
    await updateMenuItem(item.id, { isLimited: updatedStatus });
    setItems(items.map(i => i.id === item.id ? { ...i, isLimited: updatedStatus } : i));
  };

  const getCategoryName = (id: number) => {
    return categories.find(c => c.id === id)?.name || 'Unknown';
  };

  const filteredItems = items.filter(item => {
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
      (item.code && String(item.code).toLowerCase().includes(searchQuery.toLowerCase()));
    if (!matchesSearch) return false;
    if (activeTab === 'combos') return Boolean(item.isCombo);
    if (activeTab === 'regular') return !item.isCombo;
    return true;
  });

  return (
    <div className="flex flex-col gap-6 w-full max-w-[1440px] pb-12">
      {/* Top Header Console */}
      <header className="rounded-xl border border-border bg-card p-5 sm:p-6 shadow-2xs flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              Menu Items
            </h1>
            <p className="text-muted-foreground mt-1 text-xs sm:text-sm">
              {items.length} dishes registered &bull; {items.filter(i => i.isCombo).length} combo deals &bull; {items.filter(i => i.isPopular).length} popular &bull; {items.filter(i => i.isLimited).length} limited &bull; {items.filter(i => i.status === 'Available').length} active
            </p>
          </div>

          <div className="flex items-center gap-2.5 w-full lg:w-auto flex-wrap">
            <div className="relative flex-1 sm:w-72">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input 
                type="text" 
                placeholder="Search dishes or codes..." 
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-2 bg-background text-foreground border border-border rounded-lg text-xs font-medium outline-hidden focus:border-primary focus:ring-1 focus:ring-primary shadow-2xs placeholder:text-muted-foreground"
              />
            </div>
            <button 
              onClick={openAddModal} 
              className="flex items-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground px-4 py-2 rounded-lg text-xs font-semibold shadow-xs transition-all active:scale-95 shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add New Dish</span>
            </button>
          </div>
        </div>

        {/* Tab switcher: All / Combos / Regular */}
        <div className="flex items-center gap-1.5 border-t border-border/60 pt-3 flex-wrap">
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'all'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
            }`}
          >
            All Items ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('combos')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'combos'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-muted-foreground hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/30'
            }`}
          >
            <span>Combo Deals &amp; Meals</span>
            <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
              activeTab === 'combos' ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300'
            }`}>
              {items.filter(i => i.isCombo).length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('regular')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'regular'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
            }`}
          >
            Regular Dishes ({items.filter(i => !i.isCombo).length})
          </button>
        </div>
      </header>

      {/* Grid of Items */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
        {filteredItems.map((item) => (
          <div 
            key={item.id} 
            className={`bg-card border rounded-2xl shadow-xs overflow-hidden flex flex-col group transition-all hover:shadow-md ${
              item.isCombo 
                ? 'border-blue-500/40 hover:border-blue-500 ring-1 ring-blue-500/10' 
                : 'border-border/80 hover:border-blue-500/40'
            }`}
          >
            <div className="h-44 w-full bg-muted/40 relative flex items-center justify-center overflow-hidden">
              {item.image ? (
                <Image 
                  src={item.image} 
                  alt={item.name} 
                  fill 
                  sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw" 
                  quality={75} 
                  placeholder="blur" 
                  blurDataURL={shimmerDataUrl} 
                  loading="lazy" 
                  className="object-cover transition-transform duration-300 group-hover:scale-105" 
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-muted-foreground/60 gap-1.5 p-4 text-center">
                  <UtensilsCrossed className="w-8 h-8 text-muted-foreground/40" />
                  <span className="text-xs font-bold text-muted-foreground">{item.name}</span>
                </div>
              )}

              {/* Combo Banner Top Left */}
              {item.isCombo && (
                <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 z-10">
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold shadow-xs flex items-center gap-1 backdrop-blur-md bg-blue-900/90 text-white border border-blue-400/50">
                    COMBO
                  </span>
                  {item.savingsAmount ? (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold shadow-xs bg-emerald-600 text-white">
                      Save ₹{item.savingsAmount}
                    </span>
                  ) : null}
                </div>
              )}

              {item.status === 'Unavailable' && (
                <div className="absolute inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center">
                  <span className="bg-rose-500 text-white px-3 py-1 rounded-full text-xs font-semibold shadow-sm">
                    Out of Stock
                  </span>
                </div>
              )}
              {/* Dietary & Popular/Limited Pill Top Right */}
              <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                {item.isPopular && (
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-medium shadow-xs flex items-center gap-1 backdrop-blur-md bg-orange-950/80 text-orange-300 border border-orange-500/40">
                    <Flame className="w-3 h-3 text-orange-400 fill-orange-400" />
                    Popular
                  </span>
                )}
                {item.isLimited && (
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-medium shadow-xs flex items-center gap-1 backdrop-blur-md bg-rose-950/80 text-rose-300 border border-rose-500/40">
                    <Clock className="w-3 h-3 text-rose-400" />
                    Limited
                  </span>
                )}
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-medium shadow-xs flex items-center gap-1 backdrop-blur-md ${
                  item.dietary === 'Veg' 
                    ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/40' 
                    : 'bg-rose-950/80 text-rose-300 border border-rose-500/40'
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${item.dietary === 'Veg' ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                  {item.dietary}
                </span>
              </div>
            </div>

            <div className="p-4 flex flex-col flex-1">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold text-base leading-snug flex items-center gap-1.5 text-foreground">
                  <span className="truncate">{item.name}</span>
                  {item.isSpecial && (
                    <span className="text-amber-500 shrink-0" title="Today's Special">
                      <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                        <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
                      </svg>
                    </span>
                  )}
                  {item.isLimited && (
                    <span className="text-rose-500 shrink-0" title="Limited Batch (Daily Special)">
                      <Clock className="w-3.5 h-3.5" />
                    </span>
                  )}
                </h3>
                <div className="flex flex-col items-end shrink-0">
                  <span className="font-semibold font-mono tabular-nums text-base text-foreground">
                    ₹{item.price}
                  </span>
                  {item.originalPrice && Number(item.originalPrice) > Number(item.price) && (
                    <span className="text-[11px] line-through text-muted-foreground font-mono">
                      ₹{item.originalPrice}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 mt-2 flex-wrap">
                <span className="bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[10px] px-2 py-0.5 rounded-md font-mono font-medium border border-blue-500/20">
                  #{item.code || item.id}
                </span>
                <span className="bg-muted text-muted-foreground text-[10px] px-2 py-0.5 rounded-md font-medium border border-border/60">
                  {getCategoryName(item.categoryId)}
                </span>
                {isTandoorItem({ ...item, categoryName: getCategoryName(item.categoryId) }) ? (
                  <span className="bg-orange-500/10 text-orange-600 dark:text-orange-400 text-[10px] px-2 py-0.5 rounded-md font-medium border border-orange-500/20 flex items-center gap-1">
                    <Flame className="w-2.5 h-2.5 fill-current" />
                    Tandoor
                  </span>
                ) : (
                  <span className="bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] px-2 py-0.5 rounded-md font-medium border border-amber-500/20">
                    Normal
                  </span>
                )}
                {item.description && !item.isCombo && (
                  <p className="text-[11px] text-muted-foreground truncate max-w-[150px]">
                    {item.description}
                  </p>
                )}
              </div>

              {/* Combo Bundled Sub-Items Checklist */}
              {item.isCombo && item.comboItems && item.comboItems.length > 0 && (
                <div className="mt-2.5 pt-2 border-t border-border/50 text-[11px]">
                  <div className="font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between mb-1.5">
                    <span className="text-blue-600 dark:text-blue-400 font-bold flex items-center gap-1">
                      <span>Includes ({item.comboItems.length} items):</span>
                    </span>
                    {item.savingsAmount ? (
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                        ₹{item.savingsAmount} Savings
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {item.comboItems.map((ci: any, idx: number) => (
                      <span key={idx} className="bg-muted/80 text-foreground px-2 py-0.5 rounded-md text-[10px] font-medium border border-border/50">
                        {ci.quantity}× {ci.name}{ci.portion ? ` (${ci.portion})` : ''}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-auto pt-4 flex items-center justify-between border-t border-border/70 mt-3">
                <div className="flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${item.status === 'Available' ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                  <span className="text-xs font-semibold text-muted-foreground">{item.status}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button 
                    onClick={() => togglePopular(item)} 
                    className={`p-2 transition-all rounded-xl cursor-pointer min-w-[38px] min-h-[38px] flex items-center justify-center ${
                      item.isPopular 
                        ? 'text-orange-500 bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30' 
                        : 'text-muted-foreground hover:text-orange-500 hover:bg-muted'
                    }`} 
                    title={item.isPopular ? "Remove from Popular Dishes" : "Mark as Popular Dish (Featured in Top 10)"}
                  >
                    <Flame className={`w-4 h-4 ${item.isPopular ? 'fill-current' : ''}`} />
                  </button>
                  <button 
                    onClick={() => toggleSpecial(item)} 
                    className={`p-2 transition-all rounded-xl cursor-pointer min-w-[38px] min-h-[38px] flex items-center justify-center ${
                      item.isSpecial 
                        ? 'text-amber-500 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30' 
                        : 'text-muted-foreground hover:text-amber-500 hover:bg-muted'
                    }`} 
                    title={item.isSpecial ? "Remove from Today's Special" : "Mark as Today's Special"}
                  >
                    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
                    </svg>
                  </button>
                  <button 
                    onClick={() => toggleLimited(item)} 
                    className={`p-2 transition-all rounded-xl cursor-pointer min-w-[38px] min-h-[38px] flex items-center justify-center ${
                      item.isLimited 
                        ? 'text-rose-500 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30' 
                        : 'text-muted-foreground hover:text-rose-500 hover:bg-muted'
                    }`} 
                    title={item.isLimited ? "Remove from Limited Batch" : "Mark as Limited Batch (Daily Special)"}
                  >
                    <Clock className="w-4 h-4" />
                  </button>
                  <button 
                    onClick={() => openEditModal(item)} 
                    className="p-2 text-muted-foreground hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-500/10 rounded-xl transition-colors cursor-pointer min-w-[38px] min-h-[38px] flex items-center justify-center" 
                    title="Edit Item"
                  >
                    <Edit className="w-4 h-4" />
                  </button>
                  <button 
                    onClick={() => handleDelete(item.id)} 
                    className="p-2 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 rounded-xl transition-colors cursor-pointer min-w-[38px] min-h-[38px] flex items-center justify-center" 
                    title="Delete Item"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {savedConfirmation && (
        <div className="fixed right-5 top-5 z-[60] flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-lg">
          <Check className="h-4 w-4" /> Changes saved
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-[fadeIn_0.15s_ease-out]">
          <div 
            className="fixed inset-0" 
            onClick={() => setIsModalOpen(false)} 
          />
          <form 
            onSubmit={handleSave} 
            className="relative w-full max-w-[540px] bg-white dark:bg-card rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-100 dark:border-border overflow-hidden flex flex-col my-auto max-h-[92vh] z-10 animate-[scaleIn_0.15s_ease-out]"
          >
            {/* Modal Header */}
            <div className="px-6 pt-6 pb-2 sm:px-7 sm:pt-7 sm:pb-3 flex items-center justify-between shrink-0">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-foreground tracking-tight">
                {editingItem ? 'Edit Item' : 'Add Item'}
              </h2>
              <button 
                type="button" 
                onClick={() => setIsModalOpen(false)} 
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-muted transition-colors cursor-pointer" 
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <div className="px-6 sm:px-7 py-3 overflow-y-auto space-y-4">
              {/* Row 1: Dish Name & Dish Code */}
              <div className="grid grid-cols-1 sm:grid-cols-[1.4fr_1fr] gap-3.5 sm:gap-4">
                <div>
                  <label className="text-xs sm:text-sm font-bold text-slate-900 dark:text-foreground block mb-1.5">
                    Dish Name
                  </label>
                  <input 
                    required 
                    value={name} 
                    onChange={e => {
                      const newName = e.target.value;
                      setName(newName);
                      if (!editingItem && (!code || code === generateDishInitials(name))) {
                        setCode(generateDishInitials(newName));
                      }
                    }} 
                    placeholder="Dish Name" 
                    className="w-full rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-background px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-900 dark:text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-all shadow-2xs" 
                  />
                </div>
                <div>
                  <label className="text-xs sm:text-sm font-bold text-slate-900 dark:text-foreground block mb-1.5">
                    Dish Code
                  </label>
                  <input 
                    value={code} 
                    onChange={e => setCode(e.target.value.toLowerCase())} 
                    placeholder="e.g. bc" 
                    className="w-full rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-background px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-900 dark:text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-all shadow-2xs" 
                  />
                </div>
              </div>

              {/* Row 2: Price (₹) & Category */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
                <div>
                  <label className="text-xs sm:text-sm font-bold text-slate-900 dark:text-foreground block mb-1.5">
                    Price (₹)
                  </label>
                  <input 
                    required 
                    type="number" 
                    min="0" 
                    step="any"
                    value={price} 
                    onChange={e => setPrice(e.target.value)} 
                    placeholder="190" 
                    className="w-full rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-background px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-900 dark:text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-all shadow-2xs" 
                  />
                </div>
                <div>
                  <label className="text-xs sm:text-sm font-bold text-slate-900 dark:text-foreground block mb-1.5">
                    Category
                  </label>
                  <select 
                    value={categoryId} 
                    onChange={e => setCategoryId(Number(e.target.value))} 
                    className="w-full rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-background px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-900 dark:text-foreground outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-all shadow-2xs cursor-pointer"
                  >
                    {categories.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Row 3: Dietary & Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
                <div>
                  <label className="text-xs sm:text-sm font-bold text-slate-900 dark:text-foreground block mb-1.5">
                    Dietary
                  </label>
                  <select 
                    value={dietary} 
                    onChange={e => setDietary(e.target.value)} 
                    className="w-full rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-background px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-900 dark:text-foreground outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-all shadow-2xs cursor-pointer"
                  >
                    <option value="Non-Veg">Non-Veg</option>
                    <option value="Veg">Veg</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs sm:text-sm font-bold text-slate-900 dark:text-foreground block mb-1.5">
                    Status
                  </label>
                  <select 
                    value={status} 
                    onChange={e => setStatus(e.target.value)} 
                    className="w-full rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-background px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-900 dark:text-foreground outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-all shadow-2xs cursor-pointer"
                  >
                    <option value="Available">Available</option>
                    <option value="Unavailable">Unavailable</option>
                  </select>
                </div>
              </div>

              {/* Row 3.5: Kitchen Station */}
              <div>
                <label className="text-xs sm:text-sm font-bold text-slate-900 dark:text-foreground block mb-1.5">
                  Kitchen Station
                </label>
                <select 
                  value={kitchen} 
                  onChange={e => setKitchen(e.target.value)} 
                  className="w-full rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-background px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-900 dark:text-foreground outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-all shadow-2xs cursor-pointer"
                >
                  <option value="">Auto-Detect (Normal / Tandoor)</option>
                  <option value="Normal">Normal Kitchen (Curries, Rice, Chinese)</option>
                  <option value="Tandoor">Tandoor Kitchen (Tandoori, Breads, Kebabs)</option>
                </select>
              </div>

              {/* Combo Deal Toggle & Sub-Item Builder */}
              <div className="rounded-2xl border border-slate-200 dark:border-border p-4 bg-slate-50/70 dark:bg-muted/30 space-y-3.5">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input 
                      type="checkbox" 
                      checked={isCombo} 
                      onChange={e => {
                        const checked = e.target.checked;
                        setIsCombo(checked);
                        if (checked) {
                          const comboCat = categories.find(c => c.name.toLowerCase().includes('combo') || c.id === 23);
                          if (comboCat) setCategoryId(comboCat.id);
                        }
                      }} 
                      className="h-4.5 w-4.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer" 
                    />
                    <div>
                      <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-foreground flex items-center gap-1.5">
                        <span>Value Meal / Combo Deal</span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
                          Special Bundling
                        </span>
                      </span>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Bundle multiple menu items at a discounted package price with savings badge
                      </p>
                    </div>
                  </label>
                </div>

                {isCombo && (
                  <div className="space-y-3 pt-2 border-t border-slate-200/80 dark:border-border/60">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs font-bold text-slate-900 dark:text-foreground block mb-1">
                          Original MRP Sum (₹)
                        </label>
                        <input 
                          type="number" 
                          min="0" 
                          step="any"
                          value={originalPrice} 
                          onChange={e => setOriginalPrice(e.target.value)} 
                          placeholder="e.g. 390 (Unbundled sum)" 
                          className="w-full rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-background px-3 py-2 text-xs sm:text-sm font-medium text-slate-900 dark:text-foreground outline-none focus:border-blue-600 shadow-2xs" 
                        />
                      </div>
                      <div className="flex flex-col justify-end">
                        <div className="rounded-xl border border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/20 px-3 py-2 text-xs flex items-center justify-between">
                          <span className="text-emerald-800 dark:text-emerald-300 font-semibold">Customer Saves:</span>
                          <span className="font-bold text-emerald-700 dark:text-emerald-400 font-mono text-sm">
                            {originalPrice && price && Number(originalPrice) > Number(price) 
                              ? `₹${Number(originalPrice) - Number(price)} (${Math.round(((Number(originalPrice) - Number(price)) / Number(originalPrice)) * 100)}% OFF)`
                              : '₹0 (0% OFF)'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Bundled Sub-Items Section */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-xs font-bold text-slate-900 dark:text-foreground">
                          Included Dishes in this Combo ({comboItems.length})
                        </label>
                        <button
                          type="button"
                          onClick={() => setComboItems([...comboItems, { name: '', quantity: 1, portion: '', dietary: 'Non-Veg' }])}
                          className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add Sub-Item
                        </button>
                      </div>

                      <div className="space-y-2">
                        {comboItems.map((cItem, idx) => (
                          <div key={idx} className="flex items-center gap-2 bg-white dark:bg-background border border-slate-200 dark:border-border p-2 rounded-xl">
                            <input
                              type="text"
                              value={cItem.name}
                              onChange={e => {
                                const updated = [...comboItems];
                                updated[idx].name = e.target.value;
                                setComboItems(updated);
                              }}
                              placeholder="Dish name (e.g. Chicken Dum Biryani)"
                              className="flex-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-border outline-none focus:border-blue-500"
                              required={isCombo}
                            />
                            <div className="w-16">
                              <input
                                type="number"
                                min="1"
                                value={cItem.quantity}
                                onChange={e => {
                                  const updated = [...comboItems];
                                  updated[idx].quantity = Math.max(1, Number(e.target.value));
                                  setComboItems(updated);
                                }}
                                placeholder="Qty"
                                className="w-full text-xs px-2 py-1.5 rounded-lg border border-slate-200 dark:border-border outline-none text-center font-mono"
                              />
                            </div>
                            <input
                              type="text"
                              value={cItem.portion || ''}
                              onChange={e => {
                                const updated = [...comboItems];
                                updated[idx].portion = e.target.value;
                                setComboItems(updated);
                              }}
                              placeholder="Portion (e.g. 1 Pc / 250ml)"
                              className="w-28 text-xs px-2 py-1.5 rounded-lg border border-slate-200 dark:border-border outline-none"
                            />
                            {comboItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setComboItems(comboItems.filter((_, i) => i !== idx))}
                                className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg cursor-pointer"
                                title="Remove sub-item"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Row 4: Image URL with inline Upload button */}
              <div>
                <label className="text-xs sm:text-sm font-bold text-slate-900 dark:text-foreground block mb-1.5">
                  Image URL
                </label>
                <div className="flex items-center gap-2.5">
                  <input 
                    type="text"
                    value={image} 
                    onChange={e => setImage(e.target.value)} 
                    placeholder="https://..." 
                    className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-background px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-900 dark:text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-all shadow-2xs" 
                  />
                  <label className={`shrink-0 flex items-center justify-center px-5 py-2.5 rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-muted/40 hover:bg-slate-50 dark:hover:bg-muted text-slate-900 dark:text-foreground font-bold text-xs sm:text-sm cursor-pointer transition-colors shadow-2xs ${isUploading ? 'opacity-50 pointer-events-none' : ''}`}>
                    <input 
                      type="file" 
                      accept="image/*" 
                      className="hidden" 
                      onChange={async e => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setIsUploading(true);
                        const formData = new FormData();
                        formData.append('file', file);
                        try {
                          const url = await uploadImage(formData);
                          setImage(url);
                        } catch {
                          alert('Failed to upload image');
                        } finally {
                          setIsUploading(false);
                        }
                      }} 
                    />
                    <span>{isUploading ? 'Uploading...' : 'Upload'}</span>
                  </label>
                </div>
              </div>

              {/* Row 5: Description */}
              <div>
                <label className="text-xs sm:text-sm font-bold text-slate-900 dark:text-foreground block mb-1.5">
                  Description
                </label>
                <textarea 
                  rows={3} 
                  value={description} 
                  onChange={e => setDescription(e.target.value)} 
                  placeholder="A savoury restaurant favourite prepared with aromatic seasoning for a satisfying and flavourful meal." 
                  className="w-full resize-none rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-background px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-900 dark:text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-all shadow-2xs leading-relaxed" 
                />
              </div>

              {/* Row 6: Checkboxes */}
              <div className="flex flex-wrap items-center gap-6 pt-1">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input 
                    type="checkbox" 
                    checked={isSpecial} 
                    onChange={e => setIsSpecial(e.target.checked)} 
                    className="h-4.5 w-4.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer" 
                  />
                  <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-foreground">
                    Mark as &quot;Today&apos;s Special&quot;
                  </span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input 
                    type="checkbox" 
                    checked={isPopular} 
                    onChange={e => setIsPopular(e.target.checked)} 
                    className="h-4.5 w-4.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer" 
                  />
                  <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-foreground">
                    Mark as &quot;Popular Dish&quot; (Top 10)
                  </span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input 
                    type="checkbox" 
                    checked={isLimited} 
                    onChange={e => setIsLimited(e.target.checked)} 
                    className="h-4.5 w-4.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer" 
                  />
                  <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-foreground">
                    Mark as &quot;Limited Batch&quot; (Daily Fresh)
                  </span>
                </label>
              </div>
            </div>

            {/* Modal Footer Buttons */}
            <div className="px-6 sm:px-7 pt-4 pb-6 sm:pb-7 flex items-center justify-end gap-3 shrink-0">
              <button 
                type="button" 
                onClick={() => setIsModalOpen(false)} 
                className="px-6 py-2.5 rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-muted/40 hover:bg-slate-50 dark:hover:bg-muted text-slate-900 dark:text-foreground font-bold text-xs sm:text-sm transition-colors cursor-pointer shadow-2xs"
              >
                Cancel
              </button>
              <button 
                type="submit" 
                disabled={isSaving} 
                className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs sm:text-sm shadow-md transition-colors cursor-pointer disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : 'Save Item'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
