'use client';

import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  UtensilsCrossed,
  Tags,
  Settings2,
  LogOut,
  Menu,
  X,
  Bell,
  Receipt,
  Download,
  Clock,
  Printer,
  Zap,
  ChevronRight,
  ShieldCheck,
  CircleDot,
} from 'lucide-react';
import { logoutAdmin, getSettings, getOrderBadgeCount } from '@/app/actions';
import { useEffect, useState } from 'react';
import AdminBackgroundPrinter from '@/components/admin/AdminBackgroundPrinter';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isLoginPage = pathname === '/admin/login';
  const [restaurantName, setRestaurantName] = useState('Hotel POS');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [pendingOrderCount, setPendingOrderCount] = useState<number>(0);
  const [timeString, setTimeString] = useState<string>('');
  const [dateString, setDateString] = useState<string>('');

  useEffect(() => {
    getSettings().then((settings) => {
      if (settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') {
        setRestaurantName(settings.restaurantName);
      }
    });

    if (isLoginPage) return;

    // Live clock update
    const updateTime = () => {
      const now = new Date();
      setTimeString(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      setDateString(now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }));
    };
    updateTime();
    const timeInterval = setInterval(updateTime, 1000);

    const updateBadge = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const stats = await getOrderBadgeCount();
        setPendingOrderCount(stats.pendingCount > 0 ? stats.pendingCount : (stats.newCount > 0 ? stats.newCount : (stats.totalCount > 0 ? stats.totalCount : 0)));
      } catch {
        // ignore
      }
    };

    updateBadge();
    const interval = setInterval(updateBadge, 5000);
    const handleVisibility = () => {
      if (!document.hidden) updateBadge();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(timeInterval);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isLoginPage]);

  // Close mobile menu when route changes
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  const navItems = [
    { label: 'Dashboard', href: '/admin', icon: LayoutDashboard, desc: 'Overview & metrics' },
    { label: 'POS Billing', href: '/admin/pos', icon: Receipt, desc: 'Fast counter register' },
    { label: 'Live Orders', href: '/admin/orders', icon: Bell, badge: pendingOrderCount, desc: 'Kitchen & queue' },
    { label: 'Menu Items', href: '/admin/menu-items', icon: UtensilsCrossed, desc: 'Dishes & pricing' },
    { label: 'Categories', href: '/admin/categories', icon: Tags, desc: 'Menu sections' },
    { label: 'Settings', href: '/admin/settings', icon: Settings2, desc: 'Printers & config' },
  ];

  const aggregatorNavItems = [
    { label: 'Swiggy Partner', href: '/admin/swiggy', desc: 'Live orders & prep time', brand: 'swiggy' },
  ];

  const getPageTitle = () => {
    switch (pathname) {
      case '/admin': return { title: 'Operations Dashboard', icon: LayoutDashboard };
      case '/admin/pos': return { title: 'Counter POS Billing', icon: Receipt };
      case '/admin/orders': return { title: 'Live Kitchen Orders', icon: Bell };
      case '/admin/menu-items': return { title: 'Menu Items Catalog', icon: UtensilsCrossed };
      case '/admin/categories': return { title: 'Menu Categories', icon: Tags };
      case '/admin/settings': return { title: 'System & Printer Settings', icon: Settings2 };
      case '/admin/swiggy': return { title: 'Swiggy Restaurant Partner', icon: Receipt };
      default: return { title: 'Management Console', icon: ShieldCheck };
    }
  };

  const isPOSPage = Boolean(pathname && pathname.startsWith('/admin/pos'));

  if (isLoginPage) {
    return (
      <div className="min-h-screen bg-background">
        {children}
      </div>
    );
  }

  const getInitials = (name: string) => {
    const words = name.split(' ');
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return name.substring(0, 2).toUpperCase();
  };

  const pageInfo = getPageTitle();
  const PageIcon = pageInfo.icon;

  return (
    <div className={`flex bg-background text-foreground selection:bg-blue-500/20 ${isPOSPage ? 'h-[100dvh] max-h-[100dvh] overflow-hidden' : 'min-h-screen'}`}>
      <AdminBackgroundPrinter />

      {/* Top Mobile Header */}
      <div className="lg:hidden fixed top-0 left-0 right-0 h-16 bg-slate-950/90 backdrop-blur-md text-slate-100 border-b border-slate-800/80 z-40 flex items-center justify-between px-3 sm:px-4 shadow-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white font-extrabold text-xs shadow-md shadow-blue-500/20 ring-1 ring-white/10">
            {getInitials(restaurantName)}
          </div>
          <div className="min-w-0">
            <span className="font-extrabold tracking-wide text-xs sm:text-sm text-white truncate max-w-[130px] sm:max-w-[180px] block leading-tight">
              {restaurantName}
            </span>
            <span className="text-[10px] text-emerald-400 font-semibold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> Active
            </span>
          </div>
        </div>

        {/* Quick Mobile Shortcuts */}
        <div className="flex items-center gap-1.5">
          {!isPOSPage && (
            <Link
              href="/admin/pos"
              className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-black shadow-xs active:scale-95 transition-all"
              title="Open Counter POS"
            >
              <Zap className="w-3.5 h-3.5 fill-current" />
              <span className="text-[11px]">POS</span>
            </Link>
          )}

          {pendingOrderCount > 0 && (
            <Link
              href="/admin/orders"
              className="flex items-center gap-1 px-2.5 py-1.5 bg-sky-500/20 text-sky-300 border border-sky-500/40 rounded-lg text-xs font-bold active:scale-95 transition-all"
              title="View Kitchen Queue"
            >
              <Bell className="w-3.5 h-3.5" />
              <span className="font-mono font-black text-[11px]">{pendingOrderCount}</span>
            </Link>
          )}

          <button
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="p-2 text-slate-300 hover:text-white hover:bg-slate-800/80 rounded-xl transition-all cursor-pointer relative"
            aria-label="Toggle navigation menu"
          >
            {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Sidebar Overlay */}
      {isMobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-40 transition-all duration-300"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Premium Sidebar */}
      <aside className={`
        fixed inset-y-0 left-0 w-[260px] flex flex-col bg-slate-950 text-slate-100 border-r border-slate-800/80 p-5 shadow-2xl z-50
        transition-transform duration-300 ease-in-out
        ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
      `}>
        {/* Brand Header */}
        <div className="flex items-center gap-3.5 px-2 py-3 border-b border-slate-800/80">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-700 text-white font-black text-sm shadow-lg shadow-blue-500/25 ring-1 ring-white/20">
            {getInitials(restaurantName)}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-sm font-extrabold tracking-wide text-white truncate leading-tight">
              {restaurantName}
            </h1>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">FlowPOS &bull; v2.0</p>
            </div>
          </div>
        </div>

        {/* Section Label */}
        <div className="px-3 pt-6 pb-2">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">
            Operations & Menu
          </span>
        </div>

        {/* Navigation Items */}
        <nav className="flex flex-col gap-1.5 overflow-y-auto pb-4 flex-1 pr-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.label}
                href={item.href}
                className={`group flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer relative ${isActive
                    ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30 shadow-xs'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/80'
                  }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`p-1.5 rounded-lg transition-colors ${isActive ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-400 group-hover:text-slate-200'}`}>
                    <Icon className="w-4 h-4 shrink-0" />
                  </div>
                  <div className="truncate">
                    <span className="block leading-none">{item.label}</span>
                    <span className="text-[10px] text-slate-400 font-normal leading-none mt-1 block truncate">
                      {item.desc}
                    </span>
                  </div>
                </div>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="flex h-5 min-w-[20px] px-1.5 items-center justify-center rounded-full bg-sky-400 text-black font-black text-[10px] shadow-sm leading-none shrink-0 animate-pulse">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}

          {/* Online Aggregators Section */}
          <div className="pt-4 pb-1 px-3">
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">
              Online Aggregators
            </span>
          </div>

          {aggregatorNavItems.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.label}
                href={item.href}
                onClick={(e) => {
                  if (typeof window !== 'undefined' && (window as any).electronAPI?.switchTab) {
                    e.preventDefault();
                    (window as any).electronAPI.switchTab('swiggy');
                  }
                }}
                className={`group flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer relative ${isActive
                    ? 'bg-orange-600/20 text-orange-400 border border-orange-500/40 shadow-xs'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/80'
                  }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-1.5 rounded-lg font-bold text-xs flex items-center justify-center w-7 h-7 text-white shadow-xs bg-orange-600">
                    S
                  </div>
                  <div className="truncate">
                    <span className="block leading-none">{item.label}</span>
                    <span className="text-[10px] text-slate-400 font-normal leading-none mt-1 block truncate">
                      {item.desc}
                    </span>
                  </div>
                </div>
                <span className={`w-2 h-2 rounded-full bg-orange-500 ${isActive ? 'animate-ping' : ''}`} />
              </Link>
            );
          })}
        </nav>

        {/* Bottom Status & Actions */}
        <div className="mt-auto pt-4 flex flex-col gap-2.5 border-t border-slate-800/80">
          {/* Windows Desktop App Download */}
          <a
            href="/api/download-app"
            download="Hotel-POS.exe"
            className="flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold bg-emerald-950/40 text-emerald-300 border border-emerald-800/60 hover:bg-emerald-900/50 hover:border-emerald-600/60 transition-all shadow-2xs group cursor-pointer"
            title="Download Windows Desktop App (Silent thermal printing without dialogs)"
          >
            <div className="flex items-center gap-2.5 truncate">
              <div className="p-1 rounded-lg bg-emerald-500/20 text-emerald-400 group-hover:scale-105 transition-transform">
                <Download className="w-3.5 h-3.5" />
              </div>
              <span className="truncate text-[11px] font-bold">Desktop App (.exe)</span>
            </div>
            <span className="text-[9px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded font-mono font-bold shrink-0">
              DESKTOP
            </span>
          </a>

          {/* System Telemetry Badge */}
          <div className="px-3 py-2 rounded-xl bg-slate-900/60 border border-slate-800/60 flex items-center justify-between text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5 font-medium">
              <Printer className="w-3.5 h-3.5 text-blue-400" /> Print Spooler
            </span>
            <span className="font-bold text-emerald-400 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> Active
            </span>
          </div>

          {/* Logout Button */}
          <button
            onClick={async () => {
              await logoutAdmin();
              router.push('/admin/login');
              router.refresh();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-all text-left cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sign Out Session</span>
          </button>

          {/* Developer Attribution */}
          <div className="pt-2 pb-0.5 text-center border-t border-slate-800/60">
            <p className="text-[10px] text-slate-500">
              Designed &amp; Developed by{' '}
              <a
                href="https://mohidul-hq.me/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-slate-400 hover:text-primary transition-colors underline underline-offset-2"
              >
                Mohidul
              </a>
            </p>
          </div>
        </div>
      </aside>

      {/* Main Wrapper */}
      <div className={`flex-1 lg:ml-[260px] flex flex-col ${
        isPOSPage
          ? 'h-[100dvh] max-h-[100dvh] overflow-hidden min-h-0'
          : 'min-h-screen'
      }`}>
        {/* Desktop Sticky Header (Hidden on /admin/pos because POS terminal has its own full header & needs full viewport height) */}
        {!isPOSPage && (
          <header className="hidden lg:flex sticky top-0 z-30 h-16 bg-background/85 backdrop-blur-md border-b border-border/80 px-8 items-center justify-between shadow-2xs transition-all">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-primary/10 text-primary">
                <PageIcon className="w-4 h-4" />
              </div>
              <div className="flex items-center gap-2 text-sm">
                <span className="font-semibold text-muted-foreground">{restaurantName}</span>
                <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/60" />
                <span className="font-bold text-foreground">{pageInfo.title}</span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              {/* Quick Online Aggregator Pills in Header */}
              <div className="flex items-center gap-1.5 bg-muted/40 p-1 rounded-xl border border-border/80">
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined' && (window as any).electronAPI?.switchTab) {
                      (window as any).electronAPI.switchTab('swiggy');
                    } else {
                      router.push('/admin/swiggy');
                    }
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-orange-600 dark:text-orange-400 hover:bg-orange-500/10 border border-transparent hover:border-orange-500/30 transition-all active:scale-95 cursor-pointer"
                  title="Switch to Swiggy Partner (Ctrl+2)"
                >
                  <span className="w-2 h-2 rounded-full bg-orange-500" />
                  <span>Swiggy</span>
                </button>
              </div>

              {/* Live Clock & Shift Badge */}
              {timeString && (
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-muted/60 border border-border/80 text-xs font-semibold text-muted-foreground">
                  <Clock className="w-3.5 h-3.5 text-primary" />
                  <span className="font-mono text-foreground font-bold">{timeString}</span>
                  <span>•</span>
                  <span>{dateString}</span>
                </div>
              )}

              {/* Quick POS Counter Shortcut */}
              <Link
                href="/admin/pos"
                className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-2 rounded-xl text-xs shadow-sm hover:shadow-md transition-all active:scale-95 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 fill-current" />
                <span>Counter POS</span>
              </Link>
            </div>
          </header>
        )}

        {/* Page Content Area */}
        <main className={`flex-1 transition-all box-border flex flex-col ${
          isPOSPage
            ? 'h-[calc(100dvh-4rem)] lg:h-full mt-16 lg:mt-0 p-1.5 sm:p-2 lg:p-2.5 overflow-hidden min-h-0'
            : 'p-3 sm:p-5 md:p-6 lg:p-8 pt-20 lg:pt-6 justify-between'
        }`}>
          <div className={`w-full ${
            isPOSPage
              ? 'max-w-[1920px] mx-auto flex-1 flex flex-col h-full min-h-0 overflow-hidden'
              : 'max-w-[1550px] mx-auto overflow-x-hidden flex-1'
          }`}>
            {children}
          </div>

          {!isPOSPage && (
            <footer className="mt-8 pt-4 pb-2 border-t border-border/40 text-center">
              <p className="text-[11px] text-muted-foreground">
                Designed &amp; Developed by{' '}
                <a
                  href="https://mohidul-hq.me/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-foreground hover:text-primary transition-colors underline underline-offset-2"
                >
                  Mohidul
                </a>
              </p>
            </footer>
          )}
        </main>
      </div>
    </div>
  );
}

