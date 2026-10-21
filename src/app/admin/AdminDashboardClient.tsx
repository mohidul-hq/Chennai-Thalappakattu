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
import { useRouter } from 'next/navigation';
import { updateMenuItem, getOrders } from '@/app/actions';
import TableQrModal from '@/components/admin/TableQrModal';
import ZReportModal from '@/components/admin/ZReportModal';
import TableSeatingModal from '@/components/admin/TableSeatingModal';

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
  orders: initialOrders = [],
  salesSummary,
}: AdminDashboardClientProps) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [orders, setOrders] = useState(initialOrders);
  const [isTableQrOpen, setIsTableQrOpen] = useState(false);
  const [isZReportOpen, setIsZReportOpen] = useState(false);
  const [isTableSeatingOpen, setIsTableSeatingOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  const restaurantName = (settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS';

  // Metrics computation
  const activeItemsCount = items.filter((i) => i.status === 'Available').length;
  const specialItemsCount = items.filter((i) => i.isSpecial).length;

  // Active occupied tables count
  const occupiedTablesCount = useMemo(() => {
    const occ = new Set<string>();
    orders.forEach((o) => {
      if (o && o.status !== 'Cancelled' && !o.isSettled) {
        const t = String(o.tableNumber || '').toLowerCase().replace(/^table\s*/, '').trim();
        if (t && !t.includes('takeaway')) {
          occ.add(t);
        }
      }
    });
    return occ.size;
  }, [orders]);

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
      if (o && o.status !== 'Cancelled' && Array.isArray(o.items)) {
        o.items.forEach((it: any) => {
          if (it.isVoided) return;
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
      {/* Top Operations Header Console */}
      <header className="relative overflow-hidden rounded-2xl border border-border/80 bg-gradient-to-r from-card via-card/90 to-card p-5 sm:p-6 shadow-sm backdrop-blur-sm">
        {/* Subtle background glow effect */}
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-64 h-64 rounded-full bg-blue-500/5 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-1/3 -mb-16 w-48 h-48 rounded-full bg-emerald-500/5 blur-3xl pointer-events-none" />

        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
              </span>
              <span className="text-[11px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                Live Operations Active
              </span>
              <span className="text-xs text-muted-foreground hidden sm:inline">&bull; Realtime Telemetry</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground mt-2 flex items-center gap-2.5">
              <span>{restaurantName}</span>
              <span className="text-[11px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 tracking-wide">
                HQ Admin
              </span>
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              Instant POS billing counter, live automated kitchen pipeline, and sales telemetry
            </p>
          </div>

          {/* Action Shortcuts Bar */}
          <div className="flex items-center gap-2 flex-wrap">
            <Link
              href="/admin/pos"
              className="flex items-center gap-2 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 text-white px-4 py-2.5 rounded-xl text-xs font-black shadow-md shadow-blue-500/20 hover:shadow-lg hover:shadow-blue-500/30 transition-all active:scale-95 cursor-pointer"
              title="Open Counter POS Terminal"
            >
              <Zap className="w-4 h-4 fill-current" />
              <span>POS Billing Counter</span>
            </Link>

            <Link
              href="/admin/orders"
              className="flex items-center gap-2 bg-card hover:bg-muted text-foreground border border-border/90 px-3.5 py-2.5 rounded-xl text-xs font-bold shadow-2xs hover:border-amber-500/40 transition-all active:scale-95 relative cursor-pointer"
              title="View Live Kitchen Orders"
            >
              <ChefHat className="w-4 h-4 text-amber-500" />
              <span>Kitchen Queue</span>
              {activeOrders.length > 0 && (
                <span className="flex h-5 min-w-[20px] px-1.5 items-center justify-center rounded-full bg-amber-500 text-black font-black text-[10px] leading-none animate-pulse shadow-xs">
                  {activeOrders.length}
                </span>
              )}
            </Link>

            <button
              onClick={() => setIsTableSeatingOpen(true)}
              className="flex items-center gap-2 bg-card hover:bg-muted text-foreground border border-border/90 px-3.5 py-2.5 rounded-xl text-xs font-bold shadow-2xs hover:border-amber-500/40 transition-all active:scale-95 text-amber-600 dark:text-amber-400 cursor-pointer"
              title="Table Seating & Multi-Client Manager"
            >
              <Users className="w-4 h-4" />
              <span>Table Seating</span>
              {occupiedTablesCount > 0 && (
                <span className="flex h-5 min-w-[20px] px-1.5 items-center justify-center rounded-full bg-amber-500 text-black font-black text-[10px] leading-none shadow-xs">
                  {occupiedTablesCount}
                </span>
              )}
            </button>

            <button
              onClick={() => setIsZReportOpen(true)}
              className="flex items-center gap-2 bg-card hover:bg-muted text-foreground border border-border/90 px-3.5 py-2.5 rounded-xl text-xs font-bold shadow-2xs hover:border-emerald-500/40 transition-all active:scale-95 text-emerald-600 dark:text-emerald-400 cursor-pointer"
              title="View Daily Z-Report & Sales Audits"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Z-Report</span>
            </button>

            <button
              onClick={() => setIsTableQrOpen(true)}
              className="flex items-center gap-2 bg-card hover:bg-muted text-foreground border border-border/90 px-3.5 py-2.5 rounded-xl text-xs font-bold shadow-2xs hover:border-purple-500/40 transition-all active:scale-95 text-purple-600 dark:text-purple-400 cursor-pointer"
              title="Generate & print Table QR Codes"
            >
              <QrCode className="w-4 h-4" />
              <span>Table QRs</span>
            </button>

            <Link
              href="/admin/menu-items"
              className="flex items-center gap-2 bg-muted/70 hover:bg-muted text-foreground border border-border/80 px-3.5 py-2.5 rounded-xl text-xs font-bold shadow-2xs transition-all active:scale-95 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Dish</span>
            </Link>
          </div>
        </div>
      </header>

      {/* KPI Overview Cards Grid */}
      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5 sm:gap-4">
        {/* Today Revenue */}
        <div className="relative overflow-hidden bg-card border border-border/90 hover:border-blue-500/50 p-4 sm:p-5 rounded-2xl shadow-xs transition-all flex flex-col justify-between group">
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-500 to-indigo-500 opacity-80" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Today's Revenue</span>
            <div className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 group-hover:scale-105 transition-transform">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl sm:text-3xl font-black text-foreground block tracking-tight font-mono">
              ₹{todayRevenue.toFixed(2)}
            </span>
            <div className="flex items-center gap-2 mt-2 text-[11px] flex-wrap">
              <span className="flex items-center gap-1 font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded-md border border-emerald-500/20">
                <Banknote className="w-3 h-3" /> ₹{cashRev.toFixed(0)}
              </span>
              <span className="flex items-center gap-1 font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded-md border border-blue-500/20">
                <QrCode className="w-3 h-3" /> ₹{upiRev.toFixed(0)}
              </span>
            </div>
          </div>
        </div>

        {/* Total Orders */}
        <div className="relative overflow-hidden bg-card border border-border/90 hover:border-emerald-500/50 p-4 sm:p-5 rounded-2xl shadow-xs transition-all flex flex-col justify-between group">
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-500 to-teal-500 opacity-80" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Today's Orders</span>
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 group-hover:scale-105 transition-transform">
              <Receipt className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl sm:text-3xl font-black text-foreground block tracking-tight font-mono">
              {todayOrdersCount}
            </span>
            <div className="flex items-center gap-1.5 mt-2 text-[11px] text-muted-foreground font-semibold">
              <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-muted border border-border/60">
                <UtensilsCrossed className="w-3 h-3 text-muted-foreground" />
                <span>{dineInCount} Dine-In</span>
              </span>
              <span>&bull;</span>
              <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-muted border border-border/60">
                <ShoppingBag className="w-3 h-3 text-muted-foreground" />
                <span>{takeawayCount} Parcel</span>
              </span>
            </div>
          </div>
        </div>

        {/* Kitchen Active Queue */}
        <div className={`relative overflow-hidden bg-card border p-4 sm:p-5 rounded-2xl shadow-xs transition-all flex flex-col justify-between group ${
          activeOrders.length > 0 
            ? 'border-amber-500/60 bg-amber-500/5 hover:border-amber-500' 
            : 'border-border/90 hover:border-amber-500/40'
        }`}>
          <div className={`absolute top-0 left-0 right-0 h-1 ${activeOrders.length > 0 ? 'bg-gradient-to-r from-amber-500 to-orange-500 animate-pulse' : 'bg-amber-500/40'}`} />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Kitchen Queue</span>
            <div className={`p-2 rounded-xl border group-hover:scale-105 transition-transform ${
              activeOrders.length > 0 
                ? 'bg-amber-500/20 text-amber-600 dark:text-amber-300 border-amber-500/30' 
                : 'bg-muted text-muted-foreground border-border'
            }`}>
              <ChefHat className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-black text-foreground tracking-tight font-mono">
                {activeOrders.length}
              </span>
              <span className={`text-xs font-extrabold ${activeOrders.length > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}`}>
                {activeOrders.length === 1 ? 'Active Ticket' : 'Active Tickets'}
              </span>
            </div>
            <Link
              href="/admin/orders"
              className="text-[11px] text-blue-600 dark:text-blue-400 font-extrabold hover:underline flex items-center gap-1 mt-2 group-hover:translate-x-0.5 transition-transform"
            >
              <span>Manage Kitchen</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
        </div>

        {/* Store Guests */}
        <div className="relative overflow-hidden bg-card border border-border/90 hover:border-purple-500/50 p-4 sm:p-5 rounded-2xl shadow-xs transition-all flex flex-col justify-between group">
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-purple-500 to-pink-500 opacity-80" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Store Guests</span>
            <div className="p-2 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 group-hover:scale-105 transition-transform">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl sm:text-3xl font-black text-foreground block tracking-tight font-mono">
              {visitorCount}
            </span>
            <span className="text-[11px] text-muted-foreground mt-2 block font-medium">
              Live menu QR scans & guests
            </span>
          </div>
        </div>

        {/* Active Dishes in Catalog */}
        <div className="relative overflow-hidden bg-card border border-border/90 hover:border-emerald-500/50 p-4 sm:p-5 rounded-2xl shadow-xs transition-all flex flex-col justify-between group col-span-2 md:col-span-1">
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-teal-500 to-emerald-500 opacity-80" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Food Catalog</span>
            <div className="p-2 rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20 group-hover:scale-105 transition-transform">
              <UtensilsCrossed className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl sm:text-3xl font-black text-foreground tracking-tight font-mono">
                {activeItemsCount}
              </span>
              <span className="text-xs text-muted-foreground font-semibold">
                / {items.length} active
              </span>
            </div>
            <div className="flex items-center gap-1.5 mt-2 text-[11px] font-bold text-amber-600 dark:text-amber-400">
              <Star className="w-3 h-3 fill-current" />
              <span>{specialItemsCount} Today's Specials</span>
            </div>
          </div>
        </div>
      </section>

      {/* Middle Operations Stream & Analytics */}
      <section className="grid grid-cols-1 xl:grid-cols-[1.45fr_1fr] gap-6">
        {/* Recent Live Orders Stream */}
        <div className="bg-card border border-border/90 p-5 sm:p-6 rounded-2xl shadow-xs flex flex-col">
          <div className="flex items-center justify-between pb-4 border-b border-border/80 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                <Receipt className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-black text-foreground">Live Orders Activity</h2>
                <p className="text-[11px] text-muted-foreground">Real-time transactions and counter bills</p>
              </div>
            </div>
            <Link
              href="/admin/orders"
              className="text-xs font-extrabold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 bg-blue-500/10 hover:bg-blue-500/20 px-3 py-1.5 rounded-lg border border-blue-500/20 transition-all cursor-pointer"
            >
              <span>Kitchen Console</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="flex-1 space-y-2.5">
            {recentOrders.length === 0 ? (
              <div className="py-14 flex flex-col items-center justify-center text-muted-foreground text-center">
                <div className="w-14 h-14 rounded-2xl bg-muted/60 flex items-center justify-center mb-3 border border-border/60">
                  <ShoppingBag className="w-7 h-7 text-muted-foreground/50" />
                </div>
                <p className="text-sm font-extrabold text-foreground">No Orders Recorded Yet</p>
                <p className="text-xs text-muted-foreground max-w-sm mt-1 leading-relaxed">
                  Orders placed from the POS counter terminal or customer QR codes will appear here instantaneously.
                </p>
                <Link
                  href="/admin/pos"
                  className="mt-4 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black inline-flex items-center gap-2 shadow-xs cursor-pointer active:scale-95"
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

                const payMode = String(order.paymentMethod || order.paymentMode || 'Cash').toLowerCase();
                const isUpi = payMode.includes('upi');
                const isCard = payMode.includes('card');

                return (
                  <div
                    key={order.id}
                    className="p-3.5 rounded-xl border border-border/80 bg-background hover:border-blue-500/50 hover:shadow-sm transition-all flex items-start sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center font-mono font-bold text-xs shrink-0 shadow-2xs ${
                          isDineIn
                            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/25'
                            : 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/25'
                        }`}
                        title={isDineIn ? `Dine-In Table #${order.tableNumber}` : 'Takeaway Parcel'}
                      >
                        {isDineIn ? (
                          <div className="text-center leading-none">
                            <span className="text-[9px] block text-muted-foreground font-sans uppercase font-bold">T</span>
                            <span className="font-black text-xs font-mono">{order.tableNumber}</span>
                          </div>
                        ) : (
                          <ShoppingBag className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className="font-mono font-bold text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-1.5 py-0.5 rounded shadow-2xs"
                            title={`Order ID: ${order.id}`}
                          >
                            ORD: {String(order.id).length > 18 ? String(order.id).slice(0, 16) + '…' : order.id}
                          </span>
                          {(order.invoiceNumber || order.invoiceNo) && (
                            <span className="font-mono font-bold text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 rounded shadow-2xs">
                              Inv: #{order.invoiceNumber || order.invoiceNo}
                            </span>
                          )}
                          <span
                            className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                              order.status === 'Cancelled'
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30'
                                : isCompleted
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                                : isNew
                                ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/30 animate-pulse'
                                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                            }`}
                          >
                            {order.status}
                          </span>
                          <span className="text-[10px] text-muted-foreground font-medium flex items-center gap-1">
                            {isDineIn ? (
                              <>
                                <UtensilsCrossed className="w-3 h-3 text-muted-foreground/70" />
                                <span>Table #{order.tableNumber}</span>
                              </>
                            ) : (
                              <>
                                <ShoppingBag className="w-3 h-3 text-muted-foreground/70" />
                                <span>Takeaway Parcel</span>
                              </>
                            )}
                          </span>
                        </div>

                        {/* Prominent Items & Clear Quantities */}
                        <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                          {Array.isArray(order.items) && order.items.length > 0 ? (
                            <>
                              {order.items.slice(0, 4).map((i: any, idx: number) => (
                                <span
                                  key={idx}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold bg-muted/80 text-foreground px-2 py-0.5 rounded-md border border-border/80 shadow-2xs"
                                >
                                  <span className="font-mono font-black text-[11px] px-1.5 py-0.2 bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 rounded">
                                    [ {i.quantity}× ]
                                  </span>
                                  <span className="truncate max-w-[120px]">{i.name}</span>
                                </span>
                              ))}
                              {order.items.length > 4 && (
                                <span className="text-[10px] font-black text-muted-foreground self-center px-1.5 py-0.5 bg-muted rounded">
                                  +{order.items.length - 4} more
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">Order items</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-black text-sm text-foreground block font-mono">
                        ₹{Number(order.totalAmount || 0).toFixed(2)}
                      </span>
                      <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider flex items-center justify-end gap-1 mt-0.5">
                        {isUpi ? (
                          <QrCode className="w-3 h-3 text-blue-500" />
                        ) : isCard ? (
                          <CreditCard className="w-3 h-3 text-purple-500" />
                        ) : (
                          <Banknote className="w-3 h-3 text-emerald-500" />
                        )}
                        <span>{order.paymentMethod || order.paymentMode || 'Cash'}</span>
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
          <div className="bg-card border border-border/90 p-5 sm:p-6 rounded-2xl shadow-xs flex-1">
            <div className="flex items-center justify-between pb-3.5 border-b border-border/80 mb-3.5">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                  <Flame className="w-4 h-4 fill-current" />
                </div>
                <div>
                  <h2 className="text-base font-black text-foreground">Top Popular Dishes</h2>
                  <p className="text-[11px] text-muted-foreground">Highest volume items</p>
                </div>
              </div>
              <span className="text-[10px] uppercase font-black text-muted-foreground tracking-wider bg-muted px-2 py-0.5 rounded-md">
                Sales Volume
              </span>
            </div>

            <div className="space-y-2.5">
              {topSelling.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-xs text-muted-foreground">
                    Top selling dishes will appear here after orders are placed.
                  </p>
                </div>
              ) : (
                topSelling.map((dish: any, index: number) => {
                  const maxQty = Math.max(...topSelling.map((d: any) => d.quantity || 1), 1);
                  const percent = Math.min(100, Math.round((dish.quantity / maxQty) * 100));

                  return (
                    <div
                      key={dish.name}
                      className="p-3 rounded-xl bg-background border border-border/70 hover:border-amber-500/40 transition-all text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className={`w-5 h-5 rounded-md flex items-center justify-center font-black text-[10px] shrink-0 ${
                            index === 0
                              ? 'bg-amber-500 text-white shadow-2xs'
                              : index === 1
                              ? 'bg-slate-500 text-white'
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
                          <span className="font-black text-foreground font-mono">
                            {dish.quantity} sold
                          </span>
                          {dish.amount ? (
                            <span className="text-[10px] text-muted-foreground block font-mono">
                              ₹{Number(dish.amount).toFixed(0)}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {/* Mini visual volume bar */}
                      <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            index === 0
                              ? 'bg-gradient-to-r from-amber-400 to-amber-500'
                              : index === 1
                              ? 'bg-slate-400'
                              : 'bg-blue-500'
                          }`}
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Quick Shortcuts Launchpad */}
          <div className="relative overflow-hidden bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 text-white p-5 rounded-2xl shadow-lg border border-blue-500/30 flex items-center justify-between gap-4">
            <div className="space-y-1 relative z-10">
              <span className="text-[10px] font-black uppercase tracking-wider text-blue-300 bg-blue-500/20 px-2 py-0.5 rounded-full border border-blue-400/30">
                Speed Counter Terminal
              </span>
              <h3 className="text-base font-black leading-snug text-white mt-1">
                Counter POS Terminal
              </h3>
              <p className="text-xs text-slate-300 max-w-[240px] sm:max-w-[280px]">
                Instant table billing, parcel orders, and thermal receipt printing
              </p>
            </div>
            <Link
              href="/admin/pos"
              className="relative z-10 px-4 py-2.5 rounded-xl bg-blue-500 hover:bg-blue-400 text-white font-black text-xs shadow-md shadow-blue-500/30 transition-all active:scale-95 shrink-0 flex items-center gap-1.5 cursor-pointer"
            >
              <span>Launch POS</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* Menu Catalog Quick Management Section */}
      <section className="bg-card border border-border/90 rounded-2xl shadow-xs overflow-hidden flex flex-col">
        {/* Table Header & Search Controls */}
        <div className="p-4 sm:p-5 border-b border-border/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 bg-muted/20">
          <div>
            <h2 className="text-base font-black text-foreground">Menu Catalog Overview</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Live inventory prices, specials toggle, and dietary categorization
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
                placeholder="Search dishes..."
                className="w-full pl-8 pr-3 py-1.5 bg-background border border-border rounded-xl text-xs font-semibold text-foreground outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-2xs placeholder:text-muted-foreground"
              />
            </div>

            {/* Category Filter */}
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="bg-background border border-border rounded-xl px-3 py-1.5 text-xs font-bold outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-2xs text-foreground shrink-0 cursor-pointer"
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

        {/* Responsive Catalog View: Mobile Cards (<md) + Desktop Table (md+) */}
        {/* Mobile Cards List (< md) */}
        <div className="block md:hidden divide-y divide-border/60">
          {filteredItems.slice(0, 15).map((row) => (
            <div key={row.id} className="p-3.5 flex flex-col gap-2.5 bg-card hover:bg-muted/20 transition-colors">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 border ${
                      row.dietary === 'Veg'
                        ? 'border-emerald-600 bg-emerald-500'
                        : 'border-rose-600 bg-rose-500'
                    }`}
                    title={row.dietary || 'Non-Veg'}
                  />
                  <span className="font-extrabold text-sm text-foreground truncate">{row.name}</span>
                  {row.isSpecial && (
                    <span className="text-amber-500 shrink-0" title="Today's Special">
                      <Star className="w-3.5 h-3.5 fill-current" />
                    </span>
                  )}
                </div>
                <span className="font-mono font-black text-sm text-foreground shrink-0">
                  ₹{Number(row.price).toFixed(2)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded-md bg-muted text-[10px] font-bold text-muted-foreground">
                    {getCategoryName(row.categoryId)}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                      row.status === 'Available'
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                        : 'bg-muted text-muted-foreground border-border'
                    }`}
                  >
                    {row.status}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => toggleSpecial(row)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer min-h-[36px] ${
                      row.isSpecial
                        ? 'text-amber-600 bg-amber-500/15 border border-amber-500/30'
                        : 'text-muted-foreground hover:text-amber-600 bg-muted/60 border border-border/80'
                    }`}
                    title={row.isSpecial ? "Remove from Today's Special" : "Mark as Today's Special"}
                  >
                    <Star className={`w-3.5 h-3.5 ${row.isSpecial ? 'fill-current' : ''}`} />
                    <span className="text-[10px]">{row.isSpecial ? 'Special' : 'Mark'}</span>
                  </button>

                  <Link
                    href="/admin/menu-items"
                    className="p-1.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 hover:bg-blue-500/20 border border-blue-500/20 transition-all flex items-center justify-center min-w-[36px] min-h-[36px]"
                    title="Edit Item in Catalog"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-muted/40 text-muted-foreground font-black border-b border-border/80 text-[10px] uppercase tracking-wider">
              <tr>
                <th className="px-5 py-3">Dish / Item</th>
                <th className="px-5 py-3">Category</th>
                <th className="px-5 py-3 font-mono">Price</th>
                <th className="px-5 py-3 text-center">Today's Special</th>
                <th className="px-5 py-3">Availability</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {filteredItems.slice(0, 15).map((row) => (
                <tr key={row.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-5 py-3 font-bold text-foreground flex items-center gap-2.5">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 border ${
                        row.dietary === 'Veg'
                          ? 'border-emerald-600 bg-emerald-500'
                          : 'border-rose-600 bg-rose-500'
                      }`}
                      title={row.dietary || 'Non-Veg'}
                    />
                    <span className="truncate max-w-[220px] font-extrabold">{row.name}</span>
                    {row.isSpecial && (
                      <span className="text-amber-500 shrink-0" title="Today's Special">
                        <Star className="w-3.5 h-3.5 fill-current" />
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-muted-foreground font-medium">
                    <span className="px-2 py-0.5 rounded-md bg-muted text-[11px] font-semibold">
                      {getCategoryName(row.categoryId)}
                    </span>
                  </td>
                  <td className="px-5 py-3 font-mono font-black text-foreground">
                    ₹{Number(row.price).toFixed(2)}
                  </td>
                  <td className="px-5 py-3 text-center">
                    <button
                      onClick={() => toggleSpecial(row)}
                      className={`p-1.5 rounded-lg transition-all inline-flex items-center justify-center cursor-pointer ${
                        row.isSpecial
                          ? 'text-amber-500 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30'
                          : 'text-muted-foreground hover:text-amber-500 hover:bg-muted border border-transparent'
                      }`}
                      title={row.isSpecial ? "Remove from Today's Special" : "Mark as Today's Special"}
                    >
                      <Star className={`w-3.5 h-3.5 ${row.isSpecial ? 'fill-current' : ''}`} />
                    </button>
                  </td>
                  <td className="px-5 py-3">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                        row.status === 'Available'
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                          : 'bg-muted text-muted-foreground border-border'
                      }`}
                    >
                      {row.status}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <Link
                      href="/admin/menu-items"
                      className="text-blue-600 dark:text-blue-400 font-extrabold hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Edit Item</span>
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
          <span className="font-medium">
            Showing {Math.min(15, filteredItems.length)} of {filteredItems.length} dishes in catalog
          </span>
          <Link
            href="/admin/menu-items"
            className="font-extrabold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span>Manage All Items</span>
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

      {/* Table Seating & Multi-Client Manager Modal */}
      {isTableSeatingOpen && (
        <TableSeatingModal
          isOpen={isTableSeatingOpen}
          onClose={() => setIsTableSeatingOpen(false)}
          tableCount={settings?.pos?.tableCount || 10}
          liveOrders={orders}
          onRefreshOrders={async () => {
            try {
              const fresh = await getOrders();
              setOrders(fresh);
            } catch {}
          }}
          onSelectTableAndClient={(tbl, orderId, isNew, newName) => {
            setIsTableSeatingOpen(false);
            router.push('/admin/pos');
          }}
        />
      )}
    </div>
  );
}
