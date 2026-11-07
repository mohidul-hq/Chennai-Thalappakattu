'use client';

import { useState, useEffect } from 'react';
import { Plus, Search, Trash2, UtensilsCrossed, Flame, Edit, X, Upload, Image as ImageIcon, Check, ChevronDown } from 'lucide-react';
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
    const numericCodes = items
      .map((i: any) => parseInt(String(i.code || '').replace(/\D/g, ''), 10))
      .filter((n: number) => !isNaN(n) && Number.isFinite(n));
    const nextCode = numericCodes.length > 0 ? String(Math.max(...numericCodes) + 1) : '101';
    setCode(nextCode);
    setCategoryId(categories[0]?.id || 1);
    setPrice('');
    setKitchen('');
    setDietary('Veg');
    setStatus('Available');
    setImage('');
    setDescription('');
    setIsSpecial(false);
    setIsPopular(false);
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
      const payload = {
        name,
        code: code.trim() || undefined,
        categoryId: Number(categoryId),
        price: Number(price),
        dietary,
        status,
        image,
        description,
        isSpecial,
        isPopular,
        kitchen: kitchen || undefined,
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
  }, [isModalOpen, name, code, categoryId, price, dietary, status, image, description, isSpecial, isPopular]);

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

  const getCategoryName = (id: number) => {
    return categories.find(c => c.id === id)?.name || 'Unknown';
  };

  const filteredItems = items.filter(item => 
    item.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="flex flex-col gap-6 w-full max-w-[1440px] pb-12">
      {/* Top Header Console */}
      <header className="rounded-xl border border-border bg-card p-5 sm:p-6 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            Menu Items
          </h1>
          <p className="text-muted-foreground mt-1 text-xs sm:text-sm">
            {items.length} dishes registered &bull; {items.filter(i => i.status === 'Available').length} active &bull; {items.filter(i => i.isPopular).length} popular &bull; {items.filter(i => i.isSpecial).length} specials
          </p>
        </div>

        <div className="flex items-center gap-2.5 w-full lg:w-auto flex-wrap">
          <div className="relative flex-1 sm:w-72">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input 
              type="text" 
              placeholder="Search dishes..." 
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
      </header>

      {/* Grid of Items */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
        {filteredItems.map((item) => (
          <div 
            key={item.id} 
            className="bg-card border border-border/80 hover:border-blue-500/40 rounded-2xl shadow-xs overflow-hidden flex flex-col group transition-all hover:shadow-md"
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
              {item.status === 'Unavailable' && (
                <div className="absolute inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center">
                  <span className="bg-rose-500 text-white px-3 py-1 rounded-full text-xs font-black tracking-wide shadow-sm">
                    Out of Stock
                  </span>
                </div>
              )}
              {/* Dietary & Popular Pill Top Right */}
              <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                {item.isPopular && (
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase shadow-xs flex items-center gap-1 backdrop-blur-md bg-orange-950/80 text-orange-300 border border-orange-500/40">
                    <Flame className="w-3 h-3 text-orange-400 fill-orange-400" />
                    Popular
                  </span>
                )}
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase shadow-xs flex items-center gap-1 backdrop-blur-md ${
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
                <h3 className="font-extrabold text-base leading-snug flex items-center gap-1.5 text-foreground">
                  <span className="truncate">{item.name}</span>
                  {item.isSpecial && (
                    <span className="text-amber-500 shrink-0" title="Today's Special">
                      <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                        <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
                      </svg>
                    </span>
                  )}
                </h3>
                <span className="font-black font-mono text-base text-foreground shrink-0">
                  ₹{item.price}
                </span>
              </div>

              <div className="flex items-center gap-2 mt-2">
                <span className="bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[10px] px-2 py-0.5 rounded-md font-mono font-black border border-blue-500/20">
                  #{item.code || item.id}
                </span>
                <span className="bg-muted text-muted-foreground text-[10px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider border border-border/60">
                  {getCategoryName(item.categoryId)}
                </span>
                {isTandoorItem({ ...item, categoryName: getCategoryName(item.categoryId) }) ? (
                  <span className="bg-orange-500/10 text-orange-600 dark:text-orange-400 text-[10px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider border border-orange-500/20 flex items-center gap-1">
                    <Flame className="w-2.5 h-2.5 fill-current" />
                    Tandoor
                  </span>
                ) : (
                  <span className="bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider border border-amber-500/20">
                    Normal
                  </span>
                )}
                {item.description && (
                  <p className="text-[11px] text-muted-foreground truncate max-w-[150px]">
                    {item.description}
                  </p>
                )}
              </div>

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
        <div className="fixed inset-0 z-50 overflow-y-auto bg-background">
          <form onSubmit={handleSave} className="mx-auto min-h-screen max-w-[1180px] pb-24">
            <header className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-card/95 px-5 py-4 backdrop-blur">
              <div>
                <div className="mb-1 flex items-center gap-1 text-xs text-muted-foreground"><span>Menu Items</span><ChevronDown className="h-3 w-3 -rotate-90" /><span>Edit dish</span></div>
                <div className="flex items-center gap-3"><h2 className="text-xl font-bold">{editingItem ? 'Edit ' : 'Add '}{name || 'dish'}</h2><span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700">{status === 'Available' ? 'Active' : 'Inactive'}</span></div>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" className="hidden rounded-md border border-border px-3 py-2 text-xs font-semibold sm:block">Preview</button>
                <button type="button" onClick={() => setIsModalOpen(false)} className="rounded-md p-2 text-muted-foreground hover:bg-muted" aria-label="Close editor"><X className="h-5 w-5" /></button>
              </div>
            </header>

            <div className="grid gap-5 p-5 lg:grid-cols-[1.35fr_1fr]">
              <div className="space-y-5">
                <section className="rounded-xl border border-border bg-card p-5">
                  <h3 className="mb-4 text-sm font-bold">Dish details</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="grid gap-1.5 sm:col-span-2"><span className="text-xs font-semibold">Dish name</span><input required value={name} onChange={e => setName(e.target.value)} className="rounded-md border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-primary focus:ring-1 focus:ring-primary" /></label>
                    <label className="grid gap-1.5"><span className="text-xs font-semibold">Dish code</span><input value={code} onChange={e => setCode(e.target.value)} className="rounded-md border border-input bg-background px-3 py-2.5 font-mono text-sm outline-none focus:border-primary focus:ring-1 focus:ring-primary" /></label>
                    <label className="grid gap-1.5"><span className="text-xs font-semibold">Price</span><div className="flex items-center rounded-md border border-input bg-background"><span className="border-r border-input px-3 text-sm text-muted-foreground">₹</span><input required type="number" min="0" value={price} onChange={e => setPrice(e.target.value)} className="w-full bg-transparent px-3 py-2.5 text-sm outline-none" /></div></label>
                    <label className="grid gap-1.5"><span className="text-xs font-semibold">Category</span><select value={categoryId} onChange={e => setCategoryId(Number(e.target.value))} className="rounded-md border border-input bg-background px-3 py-2.5 text-sm outline-none">{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                    <label className="grid gap-1.5"><span className="text-xs font-semibold">Kitchen Station</span><select value={kitchen} onChange={e => setKitchen(e.target.value)} className="rounded-md border border-input bg-background px-3 py-2.5 text-sm outline-none"><option value="">Auto-Detect (Normal / Tandoor)</option><option value="Normal">Normal Kitchen (Curry, Rice, Chinese)</option><option value="Tandoor">Tandoor Kitchen (Tandoori, Breads, Kebab)</option></select></label>
                    <label className="grid gap-1.5"><span className="text-xs font-semibold">Dietary</span><select value={dietary} onChange={e => setDietary(e.target.value)} className="rounded-md border border-input bg-background px-3 py-2.5 text-sm outline-none"><option>Veg</option><option>Non-Veg</option></select></label>
                    <label className="grid gap-1.5"><span className="text-xs font-semibold">Status</span><select value={status} onChange={e => setStatus(e.target.value)} className="rounded-md border border-input bg-background px-3 py-2.5 text-sm outline-none"><option>Available</option><option>Unavailable</option></select></label>
                    <label className="grid gap-1.5 sm:col-span-2"><span className="text-xs font-semibold">Description</span><textarea value={description} onChange={e => setDescription(e.target.value)} rows={4} className="resize-none rounded-md border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-primary focus:ring-1 focus:ring-primary" /></label>
                  </div>
                  <div className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
                    <label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={isSpecial} onChange={e => setIsSpecial(e.target.checked)} className="h-4 w-4 accent-primary" /> Mark as today&apos;s special</label>
                    <label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={isPopular} onChange={e => setIsPopular(e.target.checked)} className="h-4 w-4 accent-primary" /> Mark as popular dish</label>
                  </div>
                </section>

                <section className="rounded-xl border border-border bg-card p-5">
                  <h3 className="mb-4 text-sm font-bold">Pricing &amp; availability</h3>
                  <div className="overflow-hidden rounded-md border border-border">
                    {Object.keys(availableDays).map(day => <label key={day} className="flex items-center justify-between border-b border-border px-3 py-2.5 text-xs last:border-0"><span>{day}</span><input type="checkbox" checked={availableDays[day]} onChange={e => setAvailableDays({ ...availableDays, [day]: e.target.checked })} className="h-4 w-4 accent-primary" /></label>)}
                  </div>
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={onlineOrdering} onChange={e => setOnlineOrdering(e.target.checked)} className="h-4 w-4 accent-primary" /> Online ordering</label>
                    <label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={swiggyPartner} onChange={e => setSwiggyPartner(e.target.checked)} className="h-4 w-4 accent-primary" /> Swiggy partner</label>
                    <label className="grid gap-1 text-xs font-medium"><span>Prep time</span><select value={prepTime} onChange={e => setPrepTime(e.target.value)} className="rounded-md border border-input bg-background px-2 py-1.5"><option>10 min</option><option>15 min</option><option>20 min</option><option>30 min</option></select></label>
                  </div>
                </section>
              </div>

              <div className="space-y-5">
                <section className="rounded-xl border border-border bg-card p-5">
                  <h3 className="mb-4 text-sm font-bold">Dish image</h3>
                  <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg bg-muted">
                    {image ? <Image src={image} alt={name || 'Dish'} fill unoptimized sizes="(max-width: 1024px) 100vw, 40vw" className="object-cover" /> : <div className="flex flex-col items-center gap-2 text-muted-foreground"><ImageIcon className="h-10 w-10" /><span className="text-xs">No image selected</span></div>}
                  </div>
                  <div className="mt-3 flex gap-2">
                    <label className={`flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-xs font-semibold hover:bg-muted ${isUploading ? 'pointer-events-none opacity-50' : ''}`}><Upload className="h-3.5 w-3.5" />{isUploading ? 'Uploading...' : 'Replace image'}<input type="file" accept="image/*" className="hidden" onChange={async e => { const file = e.target.files?.[0]; if (!file) return; setIsUploading(true); const formData = new FormData(); formData.append('file', file); try { setImage(await uploadImage(formData)); } catch { alert('Failed to upload image'); } finally { setIsUploading(false); } }} /></label>
                    <button type="button" onClick={() => setImage('')} className="rounded-md border border-border px-3 py-2 text-xs font-semibold hover:bg-muted">Remove</button>
                  </div>
                  <p className="mt-2 text-[11px] text-muted-foreground">Recommended 4:3 · JPG or PNG up to 5 MB</p>
                </section>

                <section className="rounded-xl border border-border bg-card p-5">
                  <h3 className="mb-4 text-sm font-bold">Modifier groups</h3>
                  {[['Extra spicy', '₹20'], ['Add onion', '₹15'], ['Add cheese', '₹30']].map(([label, amount]) => <label key={label} className="flex items-center justify-between border-b border-border py-3 last:border-0"><span className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={modifiers[label]} onChange={e => setModifiers({ ...modifiers, [label]: e.target.checked })} className="h-4 w-4 accent-primary" />{label}</span><span className="text-xs text-muted-foreground">{amount}</span></label>)}
                </section>
              </div>
            </div>

            <footer className="fixed bottom-0 left-0 right-0 z-20 border-t border-border bg-card/95 px-5 py-3 backdrop-blur">
              <div className="mx-auto flex max-w-[1180px] items-center justify-between gap-3"><span className="hidden text-[11px] text-muted-foreground sm:block">Esc Cancel · Ctrl+S Save</span><div className="ml-auto flex gap-2"><button type="button" onClick={() => setIsModalOpen(false)} className="rounded-md border border-border px-4 py-2 text-xs font-semibold hover:bg-muted">Cancel</button><button type="button" onClick={() => setIsModalOpen(false)} className="rounded-md border border-border px-4 py-2 text-xs font-semibold hover:bg-muted">Save draft</button><button type="submit" disabled={isSaving} className="rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">{isSaving ? 'Saving...' : 'Save changes'}</button></div></div>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
}
