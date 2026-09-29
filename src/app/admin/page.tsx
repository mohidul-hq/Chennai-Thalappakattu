'use client';

import { Plus, Search, Filter } from 'lucide-react';
import Image from 'next/image';

export default function AdminDashboard() {
  const recentItems = [
    { name: 'Chicken Biryani', price: '₹220', dietary: 'Non-Veg', status: 'Available' },
    { name: 'Mutton Curry', price: '₹280', dietary: 'Non-Veg', status: 'Available' },
    { name: 'Paneer Tikka', price: '₹190', dietary: 'Veg', status: 'Available' },
    { name: 'Butter Naan', price: '₹45', dietary: 'Veg', status: 'Available' },
  ];

  const tableData = [
    { name: 'Chicken Biryani', category: 'Biryani', price: '₹220', status: 'Available', highlight: 'Recommended' },
    { name: 'Mutton Curry', category: 'Mutton', price: '₹280', status: 'Available', highlight: 'Special' },
    { name: 'Fish Curry', category: 'Fish', price: '₹240', status: 'Unavailable', highlight: '—' },
    { name: 'Butter Naan', category: 'Breads', price: '₹45', status: 'Available', highlight: '—' },
  ];

  return (
    <div className="flex flex-col gap-8 w-full max-w-[1400px] pb-10">
      
      {/* Header */}
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground mt-1">Monday, 24 June 2024</p>
        </div>
        <button className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2.5 rounded-md text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm">
          <Plus className="w-4 h-4" />
          Add menu item
        </button>
      </header>

      {/* Summary Cards */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Menu Items', value: '48' },
          { label: 'Active Items', value: '42' },
          { label: 'Categories', value: '13' },
          { label: 'Featured Items', value: '4' },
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
            {recentItems.map((item, index) => (
              <div key={item.name} className={`flex items-center justify-between py-4 ${index !== 0 ? 'border-t border-border' : ''}`}>
                <div className="flex items-center gap-4">
                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-base">{item.name}</span>
                    <span className="text-sm text-muted-foreground">{item.price}</span>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="bg-muted text-muted-foreground text-xs px-2.5 py-1 rounded-full">{item.dietary}</span>
                  <span className="bg-amber-100 text-amber-800 text-xs px-2.5 py-1 rounded-full font-medium shadow-sm">{item.status}</span>
                  <button className="text-sm font-medium text-primary ml-2 hover:underline">Edit</button>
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
              'Add food item',
              'Manage categories',
              'Update prices',
              'Availability'
            ].map((action) => (
              <button key={action} className="bg-muted hover:bg-muted/80 text-foreground border border-border/50 py-4 px-3 rounded-lg text-sm font-medium transition-colors text-center shadow-sm">
                {action}
              </button>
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
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Highlight</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {tableData.map((row) => (
                <tr key={row.name} className="hover:bg-muted/30 transition-colors">
                  <td className="px-6 py-4 font-medium">{row.name}</td>
                  <td className="px-6 py-4 text-muted-foreground">{row.category}</td>
                  <td className="px-6 py-4">{row.price}</td>
                  <td className="px-6 py-4">
                    <span className={`px-2.5 py-1 rounded-full text-xs font-medium shadow-sm ${row.status === 'Available' ? 'bg-amber-100 text-amber-800' : 'bg-muted text-muted-foreground'}`}>
                      {row.status}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-muted-foreground">{row.highlight}</td>
                  <td className="px-6 py-4 text-right flex justify-end gap-3">
                    <button className="text-primary font-medium hover:underline">Edit</button>
                    <button className={`${row.status === 'Available' ? 'text-red-600' : 'text-green-700'} font-medium hover:underline`}>
                      {row.status === 'Available' ? 'Disable' : 'Enable'}
                    </button>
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
