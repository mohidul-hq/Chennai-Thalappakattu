'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  Plus,
  Search,
  Filter,
  Users,
  UtensilsCrossed,
  CheckCircle,
  Tags,
  Star,
  QrCode,
  Receipt,
  Clock,
  ShoppingBag,
  ChefHat,
  Flame,
  Zap,
  TrendingUp,
  CreditCard,
  Banknote,
  FileSpreadsheet,
  ArrowRight,
  ExternalLink,
} from 'lucide-react';
import { updateMenuItem } from '@/app/actions';
import TableQrModal from '@/components/admin/TableQrModal';
import ZReportModal from '@/components/admin/ZReportModal';

interface AdminDashboardClientProps {
  items: any[];
  categories: any[];
  visitorCount?: number;
  settings?: any;
  orders?: any[];
  salesSummary?: any;
}

export default function AdminDashboardClient({
  items: initialItems,
  categories,
  visitorCount = 0,
  settings,
  orders = [],
  salesSummary,
}: AdminDashboardClientProps) {
  const [items, setItems] = useState(initialItems);
  const [isTableQrOpen, setIsTableQrOpen] = useState(false);
  const [isZReportOpen, setIsZReportOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  const restaurantName = (settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS';

  // Metrics computation
  const activeItemsCount = items.filter((i) => i.status === 'Available').length;
  const specialItemsCount = items.filter((i) => i.isSpecial).length;

  // Active / Kitchen orders
  const activeOrders = useMemo(() => {
    return orders.filter((o) => o.status === 'New' || o.status === 'Preparing');
  }, [orders]);

  const recentOrders = useMemo(() => {
    return [...orders].slice(-6).reverse();
  }, [orders]);

  const todayRevenue = Number(salesSummary?.totalRevenue || 0);
  const todayOrdersCount = Number(salesSummary?.totalOrders || orders.length || 0);
  const dineInCount = Number(salesSummary?.dineInOrders || orders.filter((o) => o.orderType === 'Dine-In' || (o.tableNumber && o.tableNumber !== 'Takeaway')).length);
  const takeawayCount = Number(salesSummary?.takeawayOrders || orders.filter((o) => o.orderType === 'Takeaway' || o.tableNumber === 'Takeaway').length);
  const cashRev = Number(salesSummary?.cashRevenue || 0);
  const upiRev = Number(salesSummary?.upiRevenue || 0);

  const topSelling = useMemo(() => {
    if (salesSummary?.topSellingItems && Array.isArray(salesSummary.topSellingItems) && salesSummary.topSellingItems.length > 0) {
      return salesSummary.topSellingItems.slice(0, 5);
    }
    // Fallback: calculate from recent orders
    const itemMap = new Map<string, { name: string; quantity: number; amount: number }>();
    orders.forEach((o) => {
      if (Array.isArray(o.items)) {
        o.items.forEach((it: any) => {
          const current = itemMap.get(it.name) || { name: it.name, quantity: 0, amount: 0 };
          current.quantity += Number(it.quantity || 1);
          current.amount += Number(it.price || 0) * Number(it.quantity || 1);
          itemMap.set(it.name, current);
        });
      }
    });
    return Array.from(itemMap.values())
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5);
  }, [salesSummary, orders]);

  const getCategoryName = (id: number) => {
    return categories.find((c) => c.id === id)?.name || 'General';
  };

  const toggleSpecial = async (item: any) => {
    const updatedStatus = !item.isSpecial;
    setItems((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, isSpecial: updatedStatus } : i))
    );
    try {
      await updateMenuItem(item.id, { isSpecial: updatedStatus });
    } catch {
      // Revert if error
      setItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, isSpecial: !updatedStatus } : i))
      );
    }
  };

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const matchesSearch =
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        getCategoryName(item.categoryId).toLowerCase().includes(searchQuery.toLowerCase());
      const matchesCat =
        selectedCategory === 'all' || String(item.categoryId) === selectedCategory;
      return matchesSearch && matchesCat;
    });
  }, [items, searchQuery, selectedCategory]);

  return (
    <div className="flex flex-col gap-6 w-full max-w-[1440px] pb-12">
      {/* Top Operations Header */}
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-card border border-border/80 p-5 sm:p-6 rounded-2xl shadow-xs">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Live Operations Console
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground mt-1">
            {restaurantName}
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Quick POS billing, real-time kitchen tracking, and business overview
          </p>
        </div>

        {/* Action Shortcuts Bar */}
        <div className="flex items-center gap-2 flex-wrap">
          <Link
            href="/admin/pos"
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-xl text-xs font-extrabold shadow-sm hover:shadow-md transition-all active:scale-95"
            title="Open Counter POS Terminal"
          >
            <Zap className="w-4 h-4 fill-current" />
            <span>POS Billing Counter</span>
          </Link>

          <Link
            href="/admin/orders"
            className="flex items-center gap-2 bg-card hover:bg-muted text-foreground border border-border px-3.5 py-2.5 rounded-xl text-xs font-bold shadow-2xs transition-all active:scale-95 relative"
            title="View Live Kitchen Orders"
          >
            <ChefHat className="w-4 h-4 text-amber-500" />
            <span>Live Orders</span>
            {activeOrders.length > 0 && (
              <span className="flex h-5 min-w-[20px] px-1.5 items-center justify-center rounded-full bg-amber-500 text-black font-black text-[10px] leading-none animate-pulse">
                {activeOrders.length}
              </span>
            )}
          </Link>

          <button
            onClick={() => setIsZReportOpen(true)}
            className="flex items-center gap-2 bg-card hover:bg-muted text-foreground border border-border px-3.5 py-2.5 rounded-xl text-xs font-bold shadow-2xs transition-all active:scale-95 text-emerald-600 dark:text-emerald-400"
            title="View Daily Z-Report & Sales Audits"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Z-Report</span>
          </button>

          <button
            onClick={() => setIsTableQrOpen(true)}
            className="flex items-center gap-2 bg-card hover:bg-muted text-foreground border border-border px-3.5 py-2.5 rounded-xl text-xs font-bold shadow-2xs transition-all active:scale-95 text-blue-600 dark:text-blue-400"
            title="Generate & print Table QR Codes"
          >
            <QrCode className="w-4 h-4" />
            <span>Table QRs</span>
          </button>

          <Link
            href="/admin/menu-items"
            className="flex items-center gap-2 bg-muted/80 hover:bg-muted text-foreground border border-border/80 px-3.5 py-2.5 rounded-xl text-xs font-bold shadow-2xs transition-all active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>Add Item</span>
          </Link>
        </div>
      </header>

      {/* KPI Overview Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3.5 sm:gap-4">
        {/* Today Revenue */}
        <div className="bg-card border border-border/80 p-4 sm:p-5 rounded-2xl shadow-xs flex flex-col justify-between transition-all hover:border-blue-500/40">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">Today's Revenue</span>
            <div className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <span className="text-2xl sm:text-3xl font-black text-foreground block tracking-tight">
              ₹{todayRevenue.toFixed(2)}
            </span>
            <div className="flex items-center gap-2 mt-1 text-[11px] text-muted-foreground flex-wrap">
              <span className="flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                <Banknote className="w-3 h-3" /> ₹{cashRev.toFixed(0)}
              </span>
              <span>•</span>
              <span className="flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400">
                <QrCode className="w-3 h-3" /> ₹{upiRev.toFixed(0)}
              </span>
            </div>
          </div>
        </div>

        {/* Total Orders */}
        <div className="bg-card border border-border/80 p-4 sm:p-5 rounded-2xl shadow-xs flex flex-col justify-between transition-all hover:border-emerald-500/40">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">Today's Orders</span>
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Receipt className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <span className="text-2xl sm:text-3xl font-black text-foreground block tracking-tight">
              {todayOrdersCount}
            </span>
            <div className="flex items-center gap-2 mt-1 text-[11px] text-muted-foreground">
              <span>🍽️ {dineInCount} Dine-In</span>
              <span>•</span>
              <span>🥡 {takeawayCount} Parcel</span>
            </div>
          </div>
        </div>

        {/* Kitchen Active Queue */}
        <div className={`bg-card border p-4 sm:p-5 rounded-2xl shadow-xs flex flex-col justify-between transition-all ${
          activeOrders.length > 0 ? 'border-amber-500/50 bg-amber-500/5' : 'border-border/80'
        }`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">Kitchen Queue</span>
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <ChefHat className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <div className="flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-black text-foreground tracking-tight">
                {activeOrders.length}
              </span>
              <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
                Active Orders
              </span>
            </div>
            <Link
              href="/admin/orders"
              className="text-[11px] text-blue-600 dark:text-blue-400 font-bold hover:underline flex items-center gap-1 mt-1"
            >
              <span>Manage Kitchen</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
        </div>

        {/* Total Visitors */}
        <div className="bg-card border border-border/80 p-4 sm:p-5 rounded-2xl shadow-xs flex flex-col justify-between transition-all hover:border-purple-500/40">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">Store Visitors</span>
            <div className="p-2 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <span className="text-2xl sm:text-3xl font-black text-foreground block tracking-tight">
              {visitorCount}
            </span>
            <span className="text-[11px] text-muted-foreground mt-1 block">
              Menu QR scans & guests
            </span>
          </div>
        </div>

        {/* Active Dishes */}
        <div className="bg-card border border-border/80 p-4 sm:p-5 rounded-2xl shadow-xs flex flex-col justify-between transition-all hover:border-emerald-500/40 col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">Active Catalog</span>
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <UtensilsCrossed className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <span className="text-2xl sm:text-3xl font-black text-foreground block tracking-tight">
              {activeItemsCount}
            </span>
            <span className="text-[11px] text-muted-foreground mt-1 block">
              {items.length} total dishes • {specialItemsCount} featured
            </span>
          </div>
        </div>
      </section>

      {/* Middle Operations Stream & Analytics */}
      <section className="grid grid-cols-1 xl:grid-cols-[1.4fr_1fr] gap-6">
        {/* Recent Live Orders Stream */}
        <div className="bg-card border border-border/80 p-5 sm:p-6 rounded-2xl shadow-xs flex flex-col">
          <div className="flex items-center justify-between pb-4 border-b border-border/80 mb-4">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                <Receipt className="w-4 h-4" />
              </div>
              <h2 className="text-base font-extrabold text-foreground">Live Orders Activity</h2>
            </div>
            <Link
              href="/admin/orders"
              className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
            >
              <span>View All Orders</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="flex-1 space-y-2.5">
            {recentOrders.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center text-muted-foreground text-center">
                <div className="w-12 h-12 rounded-2xl bg-muted/60 flex items-center justify-center mb-2.5">
                  <ShoppingBag className="w-6 h-6 text-muted-foreground/60" />
                </div>
                <p className="text-sm font-bold text-foreground">No Orders Recorded Yet</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Orders placed from the POS terminal or customer QR codes will appear here in real time.
                </p>
                <Link
                  href="/admin/pos"
                  className="mt-3.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Zap className="w-3.5 h-3.5 fill-current" />
                  <span>Open POS Counter</span>
                </Link>
              </div>
            ) : (
              recentOrders.map((order) => {
                const isDineIn = order.orderType === 'Dine-In' || (order.tableNumber && order.tableNumber !== 'Takeaway');
                const isCompleted = order.status === 'Completed';
                const isNew = order.status === 'New';

                return (
                  <div
                    key={order.id}
                    className="p-3 rounded-xl border border-border/80 bg-background hover:border-blue-500/40 transition-all flex items-center justify-between gap-3 shadow-2xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center font-mono font-black text-xs shrink-0 ${
                          isDineIn
                            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                            : 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20'
                        }`}
                      >
                        {isDineIn ? `T${order.tableNumber}` : '🥡'}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-xs text-foreground truncate">
                            #{order.invoiceNumber || String(order.id).slice(-6)}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                              isCompleted
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : isNew
                                ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400 animate-pulse'
                                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {order.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground truncate max-w-[200px] sm:max-w-xs mt-0.5">
                          {Array.isArray(order.items)
                            ? order.items.map((i: any) => `${i.name} × ${i.quantity}`).join(', ')
                            : 'Order items'}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-black text-sm text-foreground block">
                        ₹{Number(order.totalAmount || 0).toFixed(2)}
                      </span>
                      <span className="text-[10px] text-muted-foreground uppercase font-semibold">
                        {order.paymentMethod || 'Cash'}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Top Selling Dishes & Quick Launchpad */}
        <div className="space-y-6 flex flex-col justify-between">
          {/* Top Dishes Card */}
          <div className="bg-card border border-border/80 p-5 sm:p-6 rounded-2xl shadow-xs flex-1">
            <div className="flex items-center justify-between pb-3.5 border-b border-border/80 mb-3.5">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                  <Flame className="w-4 h-4 fill-current" />
                </div>
                <h2 className="text-base font-extrabold text-foreground">Top Popular Dishes</h2>
              </div>
              <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">
                Sales Volume
              </span>
            </div>

            <div className="space-y-2.5">
              {topSelling.length === 0 ? (
                <p className="text-xs text-muted-foreground py-6 text-center">
                  Top selling dishes will appear after orders are processed.
                </p>
              ) : (
                topSelling.map((dish: any, index: number) => (
                  <div
                    key={dish.name}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-background border border-border/60 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`w-5 h-5 rounded-full flex items-center justify-center font-black text-[10px] shrink-0 ${
                        index === 0
                          ? 'bg-amber-400 text-black'
                          : index === 1
                          ? 'bg-slate-300 text-black'
                          : index === 2
                          ? 'bg-amber-700 text-white'
                          : 'bg-muted text-muted-foreground'
                      }`}>
                        {index + 1}
                      </span>
                      <span className="font-extrabold text-foreground truncate max-w-[140px] sm:max-w-[200px]">
                        {dish.name}
                      </span>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-bold text-foreground">
                        {dish.quantity} sold
                      </span>
                      {dish.amount ? (
                        <span className="text-[10px] text-muted-foreground block">
                          ₹{Number(dish.amount).toFixed(0)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Quick Shortcuts Launchpad */}
          <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white p-5 rounded-2xl shadow-md flex items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-xs font-bold uppercase tracking-wider text-blue-200">
                Speed Terminal
              </span>
              <h3 className="text-base font-extrabold leading-snug">
                Counter POS Terminal
              </h3>
              <p className="text-xs text-blue-100 max-w-[260px]">
                Instant table billing, parcel orders, and thermal receipt printing
              </p>
            </div>
            <Link
              href="/admin/pos"
              className="px-4 py-2.5 rounded-xl bg-white text-blue-700 hover:bg-blue-50 font-black text-xs shadow-md transition-all active:scale-95 shrink-0 flex items-center gap-1.5"
            >
              <span>Launch POS</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* Menu Catalog Quick Management Section */}
      <section className="bg-card border border-border/80 rounded-2xl shadow-xs overflow-hidden flex flex-col">
        {/* Table Header & Search Controls */}
        <div className="p-4 sm:p-5 border-b border-border/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-muted/20">
          <div>
            <h2 className="text-base font-extrabold text-foreground">Menu Catalog Overview</h2>
            <p className="text-xs text-muted-foreground">
              Search dishes, toggle specials, and review real-time prices
            </p>
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            {/* Search Input */}
            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search dishes or categories..."
                className="w-full pl-8 pr-3 py-1.5 bg-background border border-border rounded-xl text-xs font-medium outline-none focus:ring-1 focus:ring-blue-500 shadow-2xs"
              />
            </div>

            {/* Category Filter */}
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="bg-background border border-border rounded-xl px-2.5 py-1.5 text-xs font-semibold outline-none focus:ring-1 focus:ring-blue-500 shadow-2xs text-foreground shrink-0"
            >
              <option value="all">All Categories ({categories.length})</option>
              {categories.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Table Content */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-muted/40 text-muted-foreground font-bold border-b border-border/80 text-[11px] uppercase tracking-wider">
              <tr>
                <th className="px-5 py-3">Dish / Item</th>
                <th className="px-5 py-3">Category</th>
                <th className="px-5 py-3">Price</th>
                <th className="px-5 py-3 text-center">Featured Special</th>
                <th className="px-5 py-3">Availability</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {filteredItems.slice(0, 15).map((row) => (
                <tr key={row.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-5 py-3 font-bold text-foreground flex items-center gap-2">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 border ${
                        row.dietary === 'Veg'
                          ? 'border-green-600 bg-green-500'
                          : 'border-red-600 bg-red-500'
                      }`}
                      title={row.dietary || 'Non-Veg'}
                    />
                    <span className="truncate max-w-[200px]">{row.name}</span>
                    {row.isSpecial && (
                      <span className="text-amber-500 shrink-0" title="Today's Special">
                        <Star className="w-3.5 h-3.5 fill-current" />
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-muted-foreground font-medium">
                    {getCategoryName(row.categoryId)}
                  </td>
                  <td className="px-5 py-3 font-mono font-bold text-foreground">
                    ₹{Number(row.price).toFixed(2)}
                  </td>
                  <td className="px-5 py-3 text-center">
                    <button
                      onClick={() => toggleSpecial(row)}
                      className={`p-1 rounded-md transition-colors inline-flex items-center justify-center ${
                        row.isSpecial
                          ? 'text-amber-500 bg-amber-500/10 hover:bg-amber-500/20'
                          : 'text-muted-foreground hover:text-amber-500 hover:bg-muted'
                      }`}
                      title={row.isSpecial ? "Remove from Today's Special" : "Mark as Today's Special"}
                    >
                      <Star className={`w-3.5 h-3.5 ${row.isSpecial ? 'fill-current' : ''}`} />
                    </button>
                  </td>
                  <td className="px-5 py-3">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        row.status === 'Available'
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {row.status}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <Link
                      href="/admin/menu-items"
                      className="text-blue-600 dark:text-blue-400 font-bold hover:underline inline-flex items-center gap-1"
                    >
                      <span>Edit</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Footer info bar */}
        <div className="p-3.5 border-t border-border/80 bg-muted/15 flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Showing {Math.min(15, filteredItems.length)} of {filteredItems.length} dishes
          </span>
          <Link
            href="/admin/menu-items"
            className="font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
          >
            <span>Manage All in Menu Items</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </section>

      {/* Table QR Codes Generator Modal */}
      {isTableQrOpen && (
        <TableQrModal
          isOpen={isTableQrOpen}
          onClose={() => setIsTableQrOpen(false)}
          tableCount={settings?.pos?.tableCount || 10}
          restaurantName={restaurantName}
        />
      )}

      {/* Daily Z-Report & Night Shift Reset Modal */}
      {isZReportOpen && (
        <ZReportModal
          isOpen={isZReportOpen}
          onClose={() => setIsZReportOpen(false)}
          restaurantName={restaurantName}
        />
      )}
    </div>
  );
}
