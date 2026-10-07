'use client';

import { useState, useEffect } from 'react';
import { Plus, GripVertical, Edit, Trash2 } from 'lucide-react';
import { addCategory, updateCategory, deleteCategory, reorderCategories } from '@/app/actions';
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
    <div ref={setNodeRef} style={style} className={`grid grid-cols-[60px_1fr_100px_100px_120px] gap-4 p-4 items-center bg-card hover:bg-muted/30 transition-colors group ${isDragging ? 'shadow-lg opacity-90 relative z-50 bg-background border-y border-primary/20' : ''}`}>
      <div className="flex justify-center cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground" {...attributes} {...listeners}>
        <GripVertical className="w-5 h-5" />
      </div>
      
      <div className="font-medium text-base">{cat.name}</div>
      
      <div className="text-center">
        <span className="bg-muted text-muted-foreground px-2.5 py-1 rounded-full text-xs font-medium">
          -- items
        </span>
      </div>
      
      <div className="text-center">
        <span className={`px-2.5 py-1 rounded-full text-xs font-medium shadow-sm ${cat.status === 'Active' ? 'bg-green-100 text-green-800' : 'bg-muted text-muted-foreground'}`}>
          {cat.status}
        </span>
      </div>
      
      <div className="flex items-center justify-end gap-2 opacity-60 group-hover:opacity-100 transition-opacity">
        <button onClick={() => onEdit(cat)} className="p-1.5 text-muted-foreground hover:text-primary transition-colors hover:bg-muted rounded-md" title="Edit">
          <Edit className="w-4 h-4" />
        </button>
        <button onClick={() => onDelete(cat.id)} className="p-1.5 text-muted-foreground hover:text-destructive transition-colors hover:bg-destructive/10 rounded-md" title="Delete">
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export default function CategoriesClient({ initialCategories }: { initialCategories: any[] }) {
  const [categories, setCategories] = useState(initialCategories);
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
    <div className="flex flex-col gap-8 w-full max-w-[1000px] pb-10 mx-auto">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Categories</h1>
          <p className="text-sm text-muted-foreground mt-1">Organize your menu structure</p>
        </div>
        <button onClick={openAddModal} className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2.5 rounded-md text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm">
          <Plus className="w-4 h-4" />
          Add Category
        </button>
      </header>

      <div className="bg-blue-50 text-blue-800 p-4 rounded-lg text-sm flex gap-3 shadow-sm border border-blue-100">
        <svg className="w-5 h-5 shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd"></path></svg>
        <p>Drag and drop categories using the handle on the left to reorder them. This determines which category shows up first on the public menu.</p>
      </div>

      <div className="bg-card border border-border rounded-lg shadow-sm flex flex-col overflow-hidden relative">
        {isReordering && (
          <div className="absolute inset-0 bg-background/50 backdrop-blur-[1px] z-10 flex items-center justify-center">
            <span className="bg-card shadow-lg px-4 py-2 rounded-full text-sm font-medium animate-pulse border border-border">Saving new order...</span>
          </div>
        )}
        
        <div className="overflow-x-auto">
          <div className="min-w-[600px]">
            <div className="grid grid-cols-[60px_1fr_100px_100px_120px] gap-4 p-4 border-b border-border bg-muted/50 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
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
          <div className="flex flex-col divide-y divide-border">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-card w-full max-w-sm rounded-xl shadow-xl overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b border-border flex justify-between items-center">
              <h2 className="text-lg font-semibold">{editingCat ? 'Edit Category' : 'Add Category'}</h2>
              <button onClick={() => setIsModalOpen(false)} className="text-muted-foreground hover:text-foreground">&times;</button>
            </div>
            <form onSubmit={handleSave} className="p-6 flex flex-col gap-4">
              <div className="grid gap-2">
                <label className="text-sm font-medium">Category Name</label>
                <input required value={name} onChange={e => setName(e.target.value)} type="text" className="border border-border rounded-md px-3 py-2 bg-transparent text-sm outline-none focus:border-primary" />
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">Status</label>
                <select value={status} onChange={e => setStatus(e.target.value)} className="border border-border rounded-md px-3 py-2 bg-transparent text-sm outline-none focus:border-primary">
                  <option>Active</option>
                  <option>Inactive</option>
                </select>
              </div>
              <div className="pt-4 flex justify-end gap-3">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 border border-border rounded-md text-sm font-medium hover:bg-muted">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm font-medium hover:bg-primary/90">Save Category</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
