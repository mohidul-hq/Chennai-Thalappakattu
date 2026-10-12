'use client';

import { Plus, Search, Filter, Users, UtensilsCrossed, CheckCircle, Tags, Star, QrCode } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { updateMenuItem } from '@/app/actions';
import TableQrModal from '@/components/admin/TableQrModal';

export default function AdminDashboardClient({
  items: initialItems,
  categories,
  visitorCount = 0,
  settings,
}: {
  items: any[];
  categories: any[];
  visitorCount?: number;
  settings?: any;
}) {
  const [items, setItems] = useState(initialItems);
  const [isTableQrOpen, setIsTableQrOpen] = useState(false);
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
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground mt-1">Manage your restaurant overview</p>
        </div>
        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <button
            onClick={() => setIsTableQrOpen(true)}
            className="flex items-center justify-center gap-2 bg-card border border-border hover:bg-muted text-foreground px-4 py-2.5 rounded-lg text-sm font-semibold transition-all shadow-xs active:scale-95 flex-1 sm:flex-none text-blue-600 dark:text-blue-400"
            title="Generate and print Table QR Codes"
          >
            <QrCode className="w-4 h-4" />
            Table QR Codes
          </button>
          <Link href="/admin/menu-items" className="flex items-center justify-center gap-2 bg-primary text-primary-foreground px-5 py-2.5 rounded-lg text-sm font-medium hover:bg-primary/90 transition-all shadow-sm active:scale-95 flex-1 sm:flex-none">
            <Plus className="w-4 h-4" />
            Add menu item
          </Link>
        </div>
      </header>

      {/* Summary Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Total Visitors', value: visitorCount.toString(), icon: Users, color: 'text-blue-500', bg: 'bg-blue-50 dark:bg-blue-500/10' },
          { label: 'Total Menu Items', value: items.length.toString(), icon: UtensilsCrossed, color: 'text-purple-500', bg: 'bg-purple-50 dark:bg-purple-500/10' },
          { label: 'Active Items', value: activeItemsCount.toString(), icon: CheckCircle, color: 'text-emerald-500', bg: 'bg-emerald-50 dark:bg-emerald-500/10' },
          { label: 'Categories', value: categories.length.toString(), icon: Tags, color: 'text-orange-500', bg: 'bg-orange-50 dark:bg-orange-500/10' },
          { label: 'Featured Items', value: specialItemsCount.toString(), icon: Star, color: 'text-amber-500', bg: 'bg-amber-50 dark:bg-amber-500/10' },
        ].map((card, idx) => (
          <div key={card.label} className={`bg-card border border-border p-5 rounded-xl shadow-sm flex flex-col gap-3 transition-transform hover:-translate-y-1 duration-200 ${idx === 0 ? 'col-span-2 lg:col-span-1' : ''}`}>
            <div className="flex items-center gap-3">
              <div className={`p-2 rounded-lg ${card.bg}`}>
                <card.icon className={`w-5 h-5 ${card.color}`} />
              </div>
              <span className="text-sm font-medium text-muted-foreground">{card.label}</span>
            </div>
            <span className="text-3xl font-bold tracking-tight">{card.value}</span>
          </div>
        ))}
      </section>

      {/* 2 Column Layout */}
      <section className="grid grid-cols-1 xl:grid-cols-[1.5fr_1fr] gap-6">
        
        {/* Recent Menu Items Panel */}
        <div className="bg-card border border-border p-6 rounded-xl shadow-sm flex flex-col h-full">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-bold">Recent Additions</h2>
            <Link href="/admin/menu-items" className="text-sm text-primary font-medium hover:underline">View all</Link>
          </div>
          <div className="flex flex-col gap-4 flex-1">
            {items.slice(-4).reverse().map((item, index) => (
              <div key={item.id} className={`flex items-center justify-between pb-4 ${index !== 3 ? 'border-b border-border/50' : ''}`}>
                <div className="flex flex-col gap-1.5">
                  <span className="font-semibold text-base leading-none">{item.name}</span>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <span className="font-medium text-foreground">₹{item.price}</span>
                    <span>•</span>
                    <span className="truncate max-w-[120px] sm:max-w-[200px]">{getCategoryName(item.categoryId)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-xs px-2.5 py-1 rounded-full font-semibold shadow-sm ${item.status === 'Available' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'}`}>{item.status}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Quick Actions Panel */}
        <div className="bg-card border border-border p-6 rounded-xl shadow-sm flex flex-col h-full">
          <h2 className="text-lg font-bold mb-6">Quick Actions</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
            {[
              { name: 'Add Food Item', href: '/admin/menu-items', icon: Plus },
              { name: 'Manage Categories', href: '/admin/categories', icon: Tags },
              { name: 'Update Prices', href: '/admin/menu-items', icon: UtensilsCrossed },
              { name: 'Change Availability', href: '/admin/menu-items', icon: CheckCircle }
            ].map((action) => (
              <Link key={action.name} href={action.href} className="group bg-muted/50 hover:bg-primary/5 border border-border/50 hover:border-primary/30 p-4 rounded-xl text-sm font-semibold transition-all shadow-sm flex flex-col items-center justify-center gap-3">
                <div className="w-10 h-10 rounded-full bg-background border border-border flex items-center justify-center group-hover:bg-primary group-hover:text-primary-foreground group-hover:border-primary transition-colors">
                  <action.icon className="w-5 h-5" />
                </div>
                {action.name}
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Menu Management Table */}
      <section className="bg-card border border-border rounded-xl shadow-sm overflow-hidden flex flex-col">
        <div className="p-5 sm:p-6 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-muted/10">
          <h2 className="text-lg font-bold">Menu Management</h2>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full sm:w-auto">
            <div className="relative w-full sm:w-auto">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input 
                type="text" 
                placeholder="Search menu items..." 
                className="pl-9 pr-4 py-2 bg-background border border-border rounded-lg text-sm outline-none focus:border-primary w-full sm:w-[260px] shadow-sm transition-colors"
              />
            </div>
            <button className="flex items-center justify-center gap-2 border border-border bg-background px-4 py-2 rounded-lg text-sm font-medium text-foreground hover:bg-muted transition-colors shadow-sm w-full sm:w-auto">
              <Filter className="w-4 h-4" />
              All Categories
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
                    <span className={`px-3 py-1 rounded-full text-xs font-semibold shadow-sm ${row.status === 'Available' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'}`}>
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

      {/* Table QR Codes Generator Modal */}
      {isTableQrOpen && (
        <TableQrModal
          isOpen={isTableQrOpen}
          onClose={() => setIsTableQrOpen(false)}
          tableCount={settings?.pos?.tableCount || 10}
          restaurantName={settings?.restaurantName || 'Shifa Hotel'}
        />
      )}
    </div>
  );
}
