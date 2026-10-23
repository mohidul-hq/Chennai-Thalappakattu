'use client';

import { useState, useEffect } from 'react';
import { Plus, GripVertical, Edit, Trash2 } from 'lucide-react';
import { addCategory, updateCategory, deleteCategory, reorderCategories } from '@/app/actions';
import { OfflineStorage } from '@/lib/offline/offlineStorage';
import { 
  DndContext, 
  closestCenter, 
  KeyboardSensor, 
  PointerSensor, 
  useSensor, 
  useSensors,
  DragEndEvent
} from '@dnd-kit/core';
import { 
  arrayMove, 
  SortableContext, 
  sortableKeyboardCoordinates, 
  verticalListSortingStrategy,
  useSortable
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

if (typeof window !== 'undefined') {
  const original = Element.prototype.releasePointerCapture;
  Element.prototype.releasePointerCapture = function (pointerId) {
    try {
      original.call(this, pointerId);
    } catch (e: any) {
      if (e.name !== 'NotFoundError') {
        throw e;
      }
    }
  };
}

function SortableCategoryRow({ cat, onEdit, onDelete }: { cat: any, onEdit: (c: any) => void, onDelete: (id: number) => void }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: cat.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 1 : 0,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`p-3 sm:p-4 bg-card hover:bg-muted/30 transition-colors group ${
        isDragging ? 'shadow-lg opacity-90 relative z-50 bg-background border-y border-primary/20' : ''
      }`}
    >
      {/* Mobile Card Layout (< sm) */}
      <div className="flex sm:hidden items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="flex items-center justify-center p-2 rounded-lg hover:bg-muted cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground shrink-0 touch-none"
            {...attributes}
            {...listeners}
          >
            <GripVertical className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-extrabold text-sm text-foreground truncate">{cat.name}</h3>
            <span className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold border shadow-2xs ${
              cat.status === 'Active'
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                : 'bg-muted text-muted-foreground border-border'
            }`}>
              {cat.status}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => onEdit(cat)}
            className="p-2.5 text-muted-foreground hover:text-primary transition-colors hover:bg-muted rounded-xl min-w-[40px] min-h-[40px] flex items-center justify-center cursor-pointer"
            title="Edit Category"
          >
            <Edit className="w-4 h-4" />
          </button>
          <button
            onClick={() => onDelete(cat.id)}
            className="p-2.5 text-muted-foreground hover:text-destructive transition-colors hover:bg-destructive/10 rounded-xl min-w-[40px] min-h-[40px] flex items-center justify-center cursor-pointer"
            title="Delete Category"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Desktop/Tablet Grid Layout (sm+) */}
      <div className="hidden sm:grid grid-cols-[60px_1fr_100px_100px_120px] gap-4 items-center">
        <div className="flex justify-center cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground touch-none" {...attributes} {...listeners}>
          <GripVertical className="w-5 h-5" />
        </div>
        
        <div className="font-bold text-base text-foreground">{cat.name}</div>
        
        <div className="text-center">
          <span className="bg-muted text-muted-foreground px-2.5 py-1 rounded-full text-xs font-medium">
            -- items
          </span>
        </div>
        
        <div className="text-center">
          <span className={`px-2.5 py-1 rounded-full text-xs font-bold border shadow-xs ${cat.status === 'Active' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30' : 'bg-muted text-muted-foreground border-border'}`}>
            {cat.status}
          </span>
        </div>
        
        <div className="flex items-center justify-end gap-2 opacity-60 group-hover:opacity-100 transition-opacity">
          <button onClick={() => onEdit(cat)} className="p-2 text-muted-foreground hover:text-primary transition-colors hover:bg-muted rounded-md min-w-[36px] min-h-[36px] flex items-center justify-center cursor-pointer" title="Edit">
            <Edit className="w-4 h-4" />
          </button>
          <button onClick={() => onDelete(cat.id)} className="p-2 text-muted-foreground hover:text-destructive transition-colors hover:bg-destructive/10 rounded-md min-w-[36px] min-h-[36px] flex items-center justify-center cursor-pointer" title="Delete">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default function CategoriesClient({ initialCategories }: { initialCategories: any[] }) {
  const [categories, setCategories] = useState<any[]>(() => {
    if (Array.isArray(initialCategories) && initialCategories.length > 0) return initialCategories;
    const cached = OfflineStorage.getCachedMenuCatalog();
    return cached?.categories || [];
  });

  useEffect(() => {
    if (Array.isArray(initialCategories) && initialCategories.length > 0) {
      setCategories(initialCategories);
      const cached = OfflineStorage.getCachedMenuCatalog();
      OfflineStorage.cacheMenuCatalog(initialCategories, cached?.items || []);
    } else {
      const cached = OfflineStorage.getCachedMenuCatalog();
      if (cached?.categories && cached.categories.length > 0) {
        setCategories(cached.categories);
      }
    }
  }, [initialCategories]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<any>(null);
  const [isReordering, setIsReordering] = useState(false);
  
  const [name, setName] = useState('');
  const [status, setStatus] = useState('Active');

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const openAddModal = () => {
    setEditingCat(null);
    setName('');
    setStatus('Active');
    setIsModalOpen(true);
  };

  const openEditModal = (cat: any) => {
    setEditingCat(cat);
    setName(cat.name);
    setStatus(cat.status || 'Active');
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingCat) {
      await updateCategory(editingCat.id, { name, status });
      setCategories(categories.map(c => c.id === editingCat.id ? { ...c, name, status } : c));
    } else {
      await addCategory(name);
      const newId = categories.length > 0 ? Math.max(...categories.map(c => c.id)) + 1 : 1;
      setCategories([...categories, { id: newId, name, status }]);
    }
    setIsModalOpen(false);
  };

  const handleDelete = async (id: number) => {
    if (confirm('Delete this category?')) {
      await deleteCategory(id);
      setCategories(categories.filter(c => c.id !== id));
    }
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    
    if (over && active.id !== over.id) {
      setIsReordering(true);
      const oldIndex = categories.findIndex(c => c.id === active.id);
      const newIndex = categories.findIndex(c => c.id === over.id);
      
      const newCategories = arrayMove(categories, oldIndex, newIndex);
      setCategories(newCategories);
      
      try {
        await reorderCategories(newCategories.map(c => c.id));
      } catch (e) {
        alert("Failed to reorder.");
        setCategories(categories);
      }
      setIsReordering(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 w-full max-w-[1000px] pb-12 mx-auto">
      {/* Top Header Console */}
      <header className="rounded-xl border border-border bg-card p-5 sm:p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            Categories
          </h1>
          <p className="text-muted-foreground mt-1 text-xs sm:text-sm">
            {categories.length} categories &bull; Drag and drop to reorder display sequence on the customer menu
          </p>
        </div>
        <button 
          onClick={openAddModal} 
          className="flex items-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground px-4 py-2.5 rounded-lg text-xs font-semibold shadow-xs transition-all active:scale-95 shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Category</span>
        </button>
      </header>

      {/* Helpful Instructions Banner */}
      <div className="bg-blue-500/10 text-blue-800 dark:text-blue-300 p-4 rounded-2xl text-xs flex items-center gap-3 border border-blue-500/20 shadow-2xs">
        <span className="p-1.5 rounded-lg bg-blue-500/20 text-blue-600 dark:text-blue-400 shrink-0">
          <GripVertical className="w-4 h-4" />
        </span>
        <p className="leading-relaxed">
          Grab the handle on the left to reorder categories. Items at the top will appear first in the customer QR menu and POS navigation tabs.
        </p>
      </div>

      {/* Categories Reorderable Table */}
      <div className="bg-card border border-border/80 rounded-2xl shadow-xs flex flex-col overflow-hidden relative">
        {isReordering && (
          <div className="absolute inset-0 bg-background/60 backdrop-blur-xs z-10 flex items-center justify-center">
            <span className="bg-card shadow-xl px-4 py-2.5 rounded-full text-xs font-black tracking-wide animate-pulse border border-border text-foreground">
              Saving sequence...
            </span>
          </div>
        )}
        
        <div className="w-full">
          <div className="w-full">
            <div className="hidden sm:grid grid-cols-[60px_1fr_100px_100px_120px] gap-4 p-4 border-b border-border/80 bg-muted/40 text-[10px] font-black text-muted-foreground uppercase tracking-wider">
              <div className="text-center">Order</div>
              <div>Category Name</div>
              <div className="text-center">Items</div>
              <div className="text-center">Status</div>
              <div className="text-right pr-2">Actions</div>
            </div>

            <DndContext 
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <div className="flex flex-col divide-y divide-border/60">
                <SortableContext 
                  items={categories.map(c => c.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {categories.map((cat) => (
                    <SortableCategoryRow 
                      key={cat.id} 
                      cat={cat} 
                      onEdit={openEditModal} 
                      onDelete={handleDelete} 
                    />
                  ))}
                </SortableContext>
              </div>
            </DndContext>
          </div>
        </div>
      </div>

      {/* Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-card w-full max-w-sm rounded-2xl shadow-2xl border border-border overflow-hidden flex flex-col animate-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-border flex justify-between items-center bg-muted/30">
              <h2 className="text-base font-black text-foreground">
                {editingCat ? 'Edit Category' : 'Add Category'}
              </h2>
              <button 
                onClick={() => setIsModalOpen(false)} 
                className="text-muted-foreground hover:text-foreground text-lg cursor-pointer p-1 rounded-md"
              >
                &times;
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 flex flex-col gap-4">
              <div className="grid gap-1.5">
                <label className="text-xs font-bold text-foreground">Category Name</label>
                <input 
                  required 
                  value={name} 
                  onChange={e => setName(e.target.value)} 
                  type="text" 
                  placeholder="e.g. Starters, Biryani, Beverages"
                  className="border border-border rounded-xl px-3 py-2 bg-background text-foreground text-xs font-semibold outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-2xs placeholder:text-muted-foreground" 
                />
              </div>
              <div className="grid gap-1.5">
                <label className="text-xs font-bold text-foreground">Status</label>
                <select 
                  value={status} 
                  onChange={e => setStatus(e.target.value)} 
                  className="border border-border rounded-xl px-3 py-2 bg-background text-foreground text-xs font-semibold outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-2xs cursor-pointer"
                >
                  <option>Active</option>
                  <option>Inactive</option>
                </select>
              </div>
              <div className="pt-2 flex justify-end gap-2.5">
                <button 
                  type="button" 
                  onClick={() => setIsModalOpen(false)} 
                  className="px-4 py-2 border border-border rounded-xl text-xs font-bold hover:bg-muted transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black shadow-sm transition-all active:scale-95 cursor-pointer"
                >
                  Save Category
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
