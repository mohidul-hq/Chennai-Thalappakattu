'use client';

import { Plus, Search, Filter } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { updateMenuItem } from '@/app/actions';

export default function AdminDashboardClient({ items: initialItems, categories, visitorCount = 0 }: { items: any[], categories: any[], visitorCount?: number }) {
  const [items, setItems] = useState(initialItems);
  const activeItemsCount = items.filter(i => i.status === 'Available').length;
  const specialItemsCount = items.filter(i => i.isSpecial).length;
  
  const getCategoryName = (id: number) => {
    return categories.find(c => c.id === id)?.name || 'Unknown';
  };

  const toggleSpecial = async (item: any) => {
    const updatedStatus = !item.isSpecial;
    await updateMenuItem(item.id, { isSpecial: updatedStatus });
    setItems(items.map(i => i.id === item.id ? { ...i, isSpecial: updatedStatus } : i));
  };

  return (
    <div className="flex flex-col gap-8 w-full max-w-[1400px] pb-10">
      
      {/* Header */}
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground mt-1">Manage your restaurant</p>
        </div>
        <Link href="/admin/menu-items" className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2.5 rounded-md text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm">
          <Plus className="w-4 h-4" />
          Add menu item
        </Link>
      </header>

      {/* Summary Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {[
          { label: 'Total Visitors', value: visitorCount.toString() },
          { label: 'Total Menu Items', value: items.length.toString() },
          { label: 'Active Items', value: activeItemsCount.toString() },
          { label: 'Categories', value: categories.length.toString() },
          { label: 'Featured Items', value: specialItemsCount.toString() },
        ].map((card) => (
          <div key={card.label} className="bg-card border border-border p-5 rounded-lg shadow-sm flex flex-col gap-2">
            <span className="text-sm text-muted-foreground">{card.label}</span>
            <span className="text-[30px] font-semibold leading-tight">{card.value}</span>
          </div>
        ))}
      </section>

      {/* 2 Column Layout */}
      <section className="grid grid-cols-1 lg:grid-cols-[1.3fr_0.7fr] gap-6">
        
        {/* Recent Menu Items Panel */}
        <div className="bg-card border border-border p-6 rounded-lg shadow-sm">
          <h2 className="text-lg font-semibold mb-6">Recent menu items</h2>
          <div className="flex flex-col">
            {items.slice(-4).reverse().map((item, index) => (
              <div key={item.id} className={`flex flex-col sm:flex-row sm:items-center justify-between py-4 gap-3 sm:gap-0 ${index !== 0 ? 'border-t border-border' : ''}`}>
                <div className="flex items-center gap-4">
                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-base">{item.name}</span>
                    <span className="text-sm text-muted-foreground">₹{item.price}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="bg-muted text-muted-foreground text-xs px-2.5 py-1 rounded-full">{item.dietary}</span>
                  <span className={`text-xs px-2.5 py-1 rounded-full font-medium shadow-sm ${item.status === 'Available' ? 'bg-amber-100 text-amber-800' : 'bg-muted text-muted-foreground'}`}>{item.status}</span>
                  <Link href="/admin/menu-items" className="text-sm font-medium text-primary ml-2 hover:underline">Edit</Link>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Quick Actions Panel */}
        <div className="bg-card border border-border p-6 rounded-lg shadow-sm">
          <h2 className="text-lg font-semibold mb-6">Quick actions</h2>
          <div className="grid grid-cols-2 gap-3">
            {[
              { name: 'Add food item', href: '/admin/menu-items' },
              { name: 'Manage categories', href: '/admin/categories' },
              { name: 'Update prices', href: '/admin/menu-items' },
              { name: 'Availability', href: '/admin/menu-items' }
            ].map((action) => (
              <Link key={action.name} href={action.href} className="bg-muted hover:bg-muted/80 text-foreground border border-border/50 py-4 px-3 rounded-lg text-sm font-medium transition-colors text-center shadow-sm flex items-center justify-center">
                {action.name}
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Menu Management Table */}
      <section className="bg-card border border-border rounded-lg shadow-sm overflow-hidden flex flex-col">
        <div className="p-6 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <h2 className="text-lg font-semibold">Menu management</h2>
          <div className="flex items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input 
                type="text" 
                placeholder="Search menu items..." 
                className="pl-9 pr-4 py-2 bg-transparent border border-border rounded-md text-sm outline-none focus:border-primary w-[240px]"
              />
            </div>
            <button className="flex items-center gap-2 border border-border bg-card px-3 py-2 rounded-md text-sm font-medium text-foreground hover:bg-muted transition-colors shadow-sm">
              <Filter className="w-4 h-4" />
              All categories
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-muted/50 text-muted-foreground font-medium border-b border-border">
              <tr>
                <th className="px-6 py-4">Item</th>
                <th className="px-6 py-4">Category</th>
                <th className="px-6 py-4">Price</th>
                <th className="px-6 py-4 text-center">Special</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((row) => (
                <tr key={row.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-6 py-4 font-medium flex items-center gap-2">
                    {row.name}
                    {row.isSpecial && <span className="text-amber-500 shrink-0" title="Today's Special"><svg className="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg></span>}
                  </td>
                  <td className="px-6 py-4 text-muted-foreground">{getCategoryName(row.categoryId)}</td>
                  <td className="px-6 py-4">₹{row.price}</td>
                  <td className="px-6 py-4 text-center">
                    <button onClick={() => toggleSpecial(row)} className={`p-1.5 transition-colors rounded-md inline-flex items-center justify-center ${row.isSpecial ? 'text-amber-500 bg-amber-50 hover:bg-amber-100' : 'text-muted-foreground hover:text-amber-500 hover:bg-amber-50'}`} title={row.isSpecial ? "Remove from Today's Special" : "Mark as Today's Special"}>
                      <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
                    </button>
                  </td>
                  <td className="px-6 py-4">
                    <span className={`px-2.5 py-1 rounded-full text-xs font-medium shadow-sm ${row.status === 'Available' ? 'bg-amber-100 text-amber-800' : 'bg-muted text-muted-foreground'}`}>
                      {row.status}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right flex justify-end gap-3">
                    <Link href="/admin/menu-items" className="text-primary font-medium hover:underline">Edit</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="p-4 border-t border-border bg-muted/20">
          <p className="text-xs text-muted-foreground text-center">Unavailable dishes stay saved and can be enabled again anytime.</p>
        </div>
      </section>

    </div>
  );
}
