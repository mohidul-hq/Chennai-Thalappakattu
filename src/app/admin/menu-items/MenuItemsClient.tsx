'use client';

import { useState } from 'react';
import { Plus, Search, Filter, Edit, Trash2 } from 'lucide-react';
import Image from 'next/image';
import { addItem, updateMenuItem, deleteItem, uploadImage } from '@/app/actions';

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
  const [items, setItems] = useState(initialItems);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<any>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  
  // Form State
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id || 1);
  const [price, setPrice] = useState('');
  const [dietary, setDietary] = useState('Veg');
  const [status, setStatus] = useState('Available');
  const [image, setImage] = useState('');
  const [description, setDescription] = useState('');
  const [isSpecial, setIsSpecial] = useState(false);

  const openAddModal = () => {
    setEditingItem(null);
    setName('');
    setCategoryId(categories[0]?.id || 1);
    setPrice('');
    setDietary('Veg');
    setStatus('Available');
    setImage('');
    setDescription('');
    setIsSpecial(false);
    setIsModalOpen(true);
  };

  const openEditModal = (item: any) => {
    setEditingItem(item);
    setName(item.name || '');
    setCategoryId(item.categoryId || categories[0]?.id || 1);
    setPrice(item.price ? item.price.toString() : '');
    setDietary(item.dietary || 'Veg');
    setStatus(item.status || 'Available');
    setImage(item.image || '');
    setDescription(item.description || '');
    setIsSpecial(item.isSpecial || false);
    setIsModalOpen(true);
  };

  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const payload = {
        name,
        categoryId: Number(categoryId),
        price: Number(price),
        dietary,
        status,
        image,
        description,
        isSpecial
      };

      if (editingItem) {
        await updateMenuItem(editingItem.id, payload);
        setItems(items.map(i => i.id === editingItem.id ? { ...i, ...payload } : i));
      } else {
        const newId = items.length > 0 ? Math.max(...items.map(i => i.id)) + 1 : 1;
        const newItem = { id: newId, ...payload };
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

  const getCategoryName = (id: number) => {
    return categories.find(c => c.id === id)?.name || 'Unknown';
  };

  const filteredItems = items.filter(item => 
    item.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="flex flex-col gap-8 w-full max-w-[1400px] pb-10">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Menu Items</h1>
          <p className="text-sm text-muted-foreground mt-1">Manage your restaurant's food inventory</p>
        </div>
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input 
              type="text" 
              placeholder="Search items..." 
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-card border border-border rounded-md text-sm outline-none focus:border-primary"
            />
          </div>
          <button onClick={openAddModal} className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-md text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm shrink-0">
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Add Item</span>
            <span className="sm:hidden">Add</span>
          </button>
        </div>
      </header>

      {/* Grid of Items */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
        {filteredItems.map((item) => (
          <div key={item.id} className="bg-card border border-border rounded-xl shadow-sm overflow-hidden flex flex-col group">
            <div className="h-48 w-full bg-accent/30 relative flex items-center justify-center overflow-hidden">
              {item.image ? (
                <Image src={item.image} alt={item.name} fill sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw" quality={75} placeholder="blur" blurDataURL={shimmerDataUrl} loading="lazy" className="object-cover transition-transform group-hover:scale-105" />
              ) : (
                <span className="text-accent-foreground/50 font-medium">{item.name}</span>
              )}
              {item.status === 'Unavailable' && (
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                  <span className="bg-card text-foreground px-3 py-1 rounded-full text-xs font-semibold shadow-sm">Unavailable</span>
                </div>
              )}
            </div>
            <div className="p-5 flex flex-col flex-1">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold text-lg leading-tight flex items-center gap-2">
                  {item.name}
                  {item.isSpecial && <span className="text-amber-500 flex shrink-0" title="Today's Special"><svg className="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg></span>}
                </h3>
                <span className="font-bold text-primary">₹{item.price}</span>
              </div>
              
              <div className="flex items-center gap-2 mt-3">
                <span className="bg-muted text-muted-foreground text-[11px] px-2 py-0.5 rounded-full font-medium">{getCategoryName(item.categoryId)}</span>
                <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${item.dietary === 'Veg' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                  {item.dietary}
                </span>
              </div>

              <div className="mt-auto pt-5 flex items-center justify-between border-t border-border mt-4">
                <div className="flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${item.status === 'Available' ? 'bg-green-500' : 'bg-red-500'}`}></span>
                  <span className="text-xs text-muted-foreground">{item.status}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => toggleSpecial(item)} className={`p-1.5 transition-colors rounded-md ${item.isSpecial ? 'text-amber-500 bg-amber-50 hover:bg-amber-100' : 'text-muted-foreground hover:text-amber-500 hover:bg-amber-50'}`} title={item.isSpecial ? "Remove from Today's Special" : "Mark as Today's Special"}>
                    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
                  </button>
                  <button onClick={() => openEditModal(item)} className="p-1.5 text-muted-foreground hover:text-primary transition-colors hover:bg-muted rounded-md" title="Edit">
                    <Edit className="w-4 h-4" />
                  </button>
                  <button onClick={() => handleDelete(item.id)} className="p-1.5 text-muted-foreground hover:text-destructive transition-colors hover:bg-destructive/10 rounded-md" title="Delete">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-card w-full max-w-lg rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-6 py-4 border-b border-border flex justify-between items-center">
              <h2 className="text-lg font-semibold">{editingItem ? 'Edit Item' : 'Add New Item'}</h2>
              <button onClick={() => setIsModalOpen(false)} className="text-muted-foreground hover:text-foreground">&times;</button>
            </div>
            <form onSubmit={handleSave} className="p-6 overflow-y-auto flex flex-col gap-4">
              <div className="grid gap-2">
                <label className="text-sm font-medium">Name</label>
                <input required value={name} onChange={e => setName(e.target.value)} type="text" className="border border-border rounded-md px-3 py-2 bg-transparent text-sm outline-none focus:border-primary" />
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <label className="text-sm font-medium">Price (₹)</label>
                  <input required value={price} onChange={e => setPrice(e.target.value)} type="number" className="border border-border rounded-md px-3 py-2 bg-transparent text-sm outline-none focus:border-primary" />
                </div>
                <div className="grid gap-2">
                  <label className="text-sm font-medium">Category</label>
                  <select value={categoryId} onChange={e => setCategoryId(Number(e.target.value))} className="border border-border rounded-md px-3 py-2 bg-transparent text-sm outline-none focus:border-primary">
                    {categories.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <label className="text-sm font-medium">Dietary</label>
                  <select value={dietary} onChange={e => setDietary(e.target.value)} className="border border-border rounded-md px-3 py-2 bg-transparent text-sm outline-none focus:border-primary">
                    <option>Veg</option>
                    <option>Non-Veg</option>
                  </select>
                </div>
                <div className="grid gap-2">
                  <label className="text-sm font-medium">Status</label>
                  <select value={status} onChange={e => setStatus(e.target.value)} className="border border-border rounded-md px-3 py-2 bg-transparent text-sm outline-none focus:border-primary">
                    <option>Available</option>
                    <option>Unavailable</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-2">
                <label className="text-sm font-medium">Image URL</label>
                <div className="flex gap-2">
                  <input value={image} onChange={e => setImage(e.target.value)} type="text" placeholder="https://..." className="flex-1 border border-border rounded-md px-3 py-2 bg-transparent text-sm outline-none focus:border-primary" />
                  <label className={`flex items-center justify-center px-4 border border-border rounded-md text-sm font-medium cursor-pointer hover:bg-muted transition-colors ${isUploading ? 'opacity-50 pointer-events-none' : ''}`}>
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

              <div className="grid gap-2">
                <label className="text-sm font-medium">Description</label>
                <textarea value={description} onChange={e => setDescription(e.target.value)} rows={3} className="border border-border rounded-md px-3 py-2 bg-transparent text-sm outline-none focus:border-primary resize-none" />
              </div>

              <div className="flex items-center gap-3 py-2">
                <input type="checkbox" id="isSpecial" checked={isSpecial} onChange={e => setIsSpecial(e.target.checked)} className="w-4 h-4 accent-amber-500" />
                <label htmlFor="isSpecial" className="text-sm font-medium cursor-pointer">Mark as "Today's Special"</label>
              </div>

              <div className="pt-4 flex justify-end gap-3">
                <button type="button" onClick={() => setIsModalOpen(false)} disabled={isSaving} className="px-4 py-2 border border-border rounded-md text-sm font-medium hover:bg-muted disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={isSaving} className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm font-medium hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed">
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
