'use client';

import { useState, useEffect } from 'react';
import { Plus, Search, Filter, Edit, Trash2, UtensilsCrossed, Flame, WifiOff } from 'lucide-react';
import Image from 'next/image';
import { addItem, updateMenuItem, deleteItem, uploadImage } from '@/app/actions';
import { OfflineStorage } from '@/lib/offline/offlineStorage';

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
  const [dietary, setDietary] = useState('Veg');
  const [status, setStatus] = useState('Available');
  const [image, setImage] = useState('');
  const [description, setDescription] = useState('');
  const [isSpecial, setIsSpecial] = useState(false);
  const [isPopular, setIsPopular] = useState(false);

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
    setDietary('Veg');
    setStatus('Available');
    setImage('');
    setDescription('');
    setIsSpecial(false);
    setIsPopular(false);
    setIsModalOpen(true);
  };

  const openEditModal = (item: any) => {
    setEditingItem(item);
    setName(item.name || '');
    setCode(item.code ? String(item.code) : String(item.id || ''));
    setCategoryId(item.categoryId || categories[0]?.id || 1);
    setPrice(item.price ? item.price.toString() : '');
    setDietary(item.dietary || 'Veg');
    setStatus(item.status || 'Available');
    setImage(item.image || '');
    setDescription(item.description || '');
    setIsSpecial(item.isSpecial || false);
    setIsPopular(item.isPopular || false);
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
    } catch (err: any) {
      alert("Error saving item: " + (err.message || 'Unknown error'));
      console.error(err);
    } finally {
      setIsSaving(false);
    }
  };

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

      {/* Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-4">
          <div className="bg-card w-full max-w-lg rounded-2xl shadow-2xl border border-border overflow-hidden flex flex-col max-h-[90dvh] animate-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-border flex justify-between items-center bg-muted/30 shrink-0">
              <h2 className="text-base font-black text-foreground">{editingItem ? 'Edit Item' : 'Add New Item'}</h2>
              <button onClick={() => setIsModalOpen(false)} className="text-muted-foreground hover:text-foreground text-xl cursor-pointer p-1 rounded-md leading-none">&times;</button>
            </div>
            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 sm:p-6 flex flex-col gap-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2 grid gap-1.5">
                  <label className="text-xs font-bold text-foreground">Dish Name</label>
                  <input required value={name} onChange={e => setName(e.target.value)} type="text" className="border border-border rounded-xl px-3 py-2 bg-background text-foreground text-xs font-semibold outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-2xs" />
                </div>
                <div className="grid gap-1.5">
                  <label className="text-xs font-bold text-foreground">Dish Code</label>
                  <input value={code} onChange={e => setCode(e.target.value)} placeholder="e.g. 101" type="text" className="border border-border rounded-xl px-3 py-2 bg-background text-foreground text-xs font-mono font-black text-center outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-2xs" />
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                <div className="grid gap-1.5">
                  <label className="text-xs font-bold text-foreground">Price (₹)</label>
                  <input required value={price} onChange={e => setPrice(e.target.value)} type="number" className="border border-border rounded-xl px-3 py-2 bg-background text-foreground text-xs font-semibold outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-2xs" />
                </div>
                <div className="grid gap-1.5">
                  <label className="text-xs font-bold text-foreground">Category</label>
                  <select value={categoryId} onChange={e => setCategoryId(Number(e.target.value))} className="border border-border rounded-xl px-3 py-2 bg-background text-foreground text-xs font-semibold outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-2xs cursor-pointer">
                    {categories.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                <div className="grid gap-1.5">
                  <label className="text-xs font-bold text-foreground">Dietary</label>
                  <select value={dietary} onChange={e => setDietary(e.target.value)} className="border border-border rounded-xl px-3 py-2 bg-background text-foreground text-xs font-semibold outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-2xs cursor-pointer">
                    <option>Veg</option>
                    <option>Non-Veg</option>
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <label className="text-xs font-bold text-foreground">Status</label>
                  <select value={status} onChange={e => setStatus(e.target.value)} className="border border-border rounded-xl px-3 py-2 bg-background text-foreground text-xs font-semibold outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-2xs cursor-pointer">
                    <option>Available</option>
                    <option>Unavailable</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-1.5">
                <label className="text-xs font-bold text-foreground">Image URL</label>
                <div className="flex gap-2">
                  <input value={image} onChange={e => setImage(e.target.value)} type="text" placeholder="https://..." className="flex-1 border border-border rounded-xl px-3 py-2 bg-background text-foreground text-xs font-semibold outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-2xs placeholder:text-muted-foreground" />
                  <label className={`flex items-center justify-center px-3.5 border border-border rounded-xl text-xs font-bold cursor-pointer hover:bg-muted transition-colors shrink-0 shadow-2xs ${isUploading ? 'opacity-50 pointer-events-none' : ''}`}>
                    {isUploading ? 'Uploading...' : 'Upload'}
                    <input 
                      type="file" 
                      accept="image/*" 
                      className="hidden" 
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          setIsUploading(true);
                          const formData = new FormData();
                          formData.append('file', file);
                          try {
                            const url = await uploadImage(formData);
                            setImage(url);
                          } catch (err) {
                            alert('Failed to upload image');
                          }
                          setIsUploading(false);
                        }
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="grid gap-1.5">
                <label className="text-xs font-bold text-foreground">Description</label>
                <textarea value={description} onChange={e => setDescription(e.target.value)} rows={3} className="border border-border rounded-xl px-3 py-2 bg-background text-foreground text-xs font-medium outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 resize-none placeholder:text-muted-foreground shadow-2xs" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 py-1">
                <div className="flex items-center gap-2.5">
                  <input type="checkbox" id="isSpecial" checked={isSpecial} onChange={e => setIsSpecial(e.target.checked)} className="w-4 h-4 accent-amber-500 rounded" />
                  <label htmlFor="isSpecial" className="text-xs font-bold cursor-pointer text-foreground">Mark as "Today's Special"</label>
                </div>
                <div className="flex items-center gap-2.5">
                  <input type="checkbox" id="isPopular" checked={isPopular} onChange={e => setIsPopular(e.target.checked)} className="w-4 h-4 accent-orange-500 rounded" />
                  <label htmlFor="isPopular" className="text-xs font-bold cursor-pointer text-foreground">Mark as "Popular Dish" (Top 10)</label>
                </div>
              </div>

              <div className="pt-3 border-t border-border mt-auto flex justify-end gap-2.5 shrink-0">
                <button type="button" onClick={() => setIsModalOpen(false)} disabled={isSaving} className="px-4 py-2 border border-border rounded-xl text-xs font-bold hover:bg-muted disabled:opacity-50 cursor-pointer">Cancel</button>
                <button type="submit" disabled={isSaving} className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-all active:scale-95">
                  {isSaving ? 'Saving...' : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
