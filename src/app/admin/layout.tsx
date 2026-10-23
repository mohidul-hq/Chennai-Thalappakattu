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
  Calculator,
  Wifi,
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import { logoutAdmin, getSettings, getOrderBadgeCount } from '@/app/actions';
import { useEffect, useState } from 'react';
import AdminBackgroundPrinter from '@/components/admin/AdminBackgroundPrinter';
import { offlineSyncEngine, OfflineSyncState } from '@/lib/offline/offlineSync';
import DownloadAppModal from '@/components/admin/DownloadAppModal';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isLoginPage = pathname === '/admin/login';
  const [restaurantName, setRestaurantName] = useState('FlowPOS');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [pendingOrderCount, setPendingOrderCount] = useState<number>(0);
  const [timeString, setTimeString] = useState<string>('');
  const [dateString, setDateString] = useState<string>('');
  const [syncState, setSyncState] = useState<OfflineSyncState>(() => offlineSyncEngine.getState());
  const [isSyncingManual, setIsSyncingManual] = useState(false);
  const [isDownloadModalOpen, setIsDownloadModalOpen] = useState(false);

  useEffect(() => {
    const unsub = offlineSyncEngine.subscribe((st) => {
      setSyncState(st);
    });

    getSettings().then((settings) => {
      setRestaurantName(settings?.restaurantName?.trim() || 'FlowPOS');
    }).catch(() => {});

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
      unsub();
      clearInterval(timeInterval);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isLoginPage]);

  const handleManualSync = async () => {
    setIsSyncingManual(true);
    try {
      await offlineSyncEngine.triggerSync();
    } finally {
      setIsSyncingManual(false);
    }
  };

  // Close mobile menu when route changes
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  const navItems = [
    { label: 'Dashboard', href: '/admin', icon: LayoutDashboard },
    { label: 'POS Billing', href: '/admin/pos', icon: Calculator },
    { label: 'Live Orders', href: '/admin/orders', icon: Bell, badge: pendingOrderCount },
    { label: 'Menu Items', href: '/admin/menu-items', icon: UtensilsCrossed },
    { label: 'Categories', href: '/admin/categories', icon: Tags },
    { label: 'Settings', href: '/admin/settings', icon: Settings2 },
  ];

  const aggregatorNavItems = [
    { label: 'Swiggy Partner', href: '/admin/swiggy', desc: 'Live orders & prep time' },
  ];

  const getPageTitle = () => {
    switch (pathname) {
      case '/admin': return { title: 'Operations Dashboard', icon: LayoutDashboard };
      case '/admin/pos': return { title: 'POS Billing Terminal', icon: Receipt };
      case '/admin/orders': return { title: 'Live Kitchen Orders', icon: Bell };
      case '/admin/menu-items': return { title: 'Menu Items Catalog', icon: UtensilsCrossed };
      case '/admin/categories': return { title: 'Menu Categories', icon: Tags };
      case '/admin/settings': return { title: 'System & Hardware Settings', icon: Settings2 };
      case '/admin/swiggy': return { title: 'Swiggy Restaurant Partner', icon: Receipt };
      default: return { title: 'Console', icon: ShieldCheck };
    }
  };

  const isPOSPage = Boolean(pathname && pathname.startsWith('/admin/pos'));

  if (isLoginPage) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
        {children}
      </div>
    );
  }

  const getInitials = (name: string) => {
    const words = name.trim().split(/\s+/);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return name.substring(0, 2).toUpperCase() || 'MT';
  };

  const pageInfo = getPageTitle();
  const PageIcon = pageInfo.icon;

  return (
    <div className={`admin-theme flex bg-slate-50 dark:bg-slate-950 text-foreground selection:bg-blue-500/20 ${isPOSPage ? 'h-[100dvh] max-h-[100dvh] overflow-hidden' : 'min-h-screen'}`}>
      <AdminBackgroundPrinter />

      {/* Top Mobile Header */}
      <div className="lg:hidden fixed top-0 left-0 right-0 h-16 bg-card/90 backdrop-blur-md text-foreground border-b border-slate-200 dark:border-slate-800 z-40 flex items-center justify-between px-3 sm:px-4 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white font-bold text-xs shadow-xs">
            {getInitials(restaurantName)}
          </div>
          <div className="min-w-0">
            <span className="font-semibold text-xs sm:text-sm text-foreground truncate max-w-[130px] sm:max-w-[180px] block leading-tight">
              {restaurantName}
            </span>
            <span className="text-[10px] text-muted-foreground font-medium">FLOWPOS &bull; V2.0</span>
          </div>
        </div>

        {/* Quick Mobile Shortcuts */}
        <div className="flex items-center gap-1.5">
          {/* Mobile Network Pill */}
          <button
            onClick={handleManualSync}
            className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold border transition-all cursor-pointer ${
              syncState.status === 'offline'
                ? 'bg-amber-500/15 border-amber-500/30 text-amber-600 dark:text-amber-400'
                : syncState.pendingCount > 0
                ? 'bg-blue-500/15 border-blue-500/30 text-blue-600 dark:text-blue-400'
                : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
            }`}
            title={syncState.status === 'offline' ? 'Offline Mode active. Tap to sync.' : 'Online'}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                syncState.status === 'offline'
                  ? 'bg-amber-500 animate-pulse'
                  : syncState.pendingCount > 0
                  ? 'bg-blue-500 animate-pulse'
                  : 'bg-emerald-500'
              }`}
            />
            <span>{syncState.status === 'offline' ? 'Offline' : 'Online'}</span>
            {syncState.pendingCount > 0 && <span>({syncState.pendingCount})</span>}
          </button>

          {!isPOSPage && (
            <Link
              href="/admin/pos"
              className="flex items-center gap-1 px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs active:scale-95 transition-all"
              title="Open Counter POS"
            >
              <Zap className="w-3.5 h-3.5 fill-current" />
              <span className="text-[11px]">POS</span>
            </Link>
          )}

          {pendingOrderCount > 0 && (
            <Link
              href="/admin/orders"
              className="flex items-center gap-1 px-2.5 py-1.5 bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded-lg text-xs font-bold active:scale-95 transition-all"
              title="View Kitchen Queue"
            >
              <Bell className="w-3.5 h-3.5" />
              <span className="font-mono text-[11px]">{pendingOrderCount}</span>
            </Link>
          )}

          <button
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="p-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-all cursor-pointer relative"
            aria-label="Toggle navigation menu"
          >
            {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Sidebar Overlay */}
      {isMobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/40 backdrop-blur-xs z-40 transition-all duration-300"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Modern FlowPOS Sidebar (240px) */}
      <aside className={`
        fixed inset-y-0 left-0 w-[240px] flex flex-col bg-card border-r border-slate-200 dark:border-slate-800 p-4 shadow-sm z-50
        transition-transform duration-300 ease-in-out
        ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
      `}>
        {/* Brand Header */}
        <div className="flex items-center gap-3 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white font-bold text-sm shadow-xs">
            {getInitials(restaurantName)}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-sm font-semibold tracking-tight text-foreground truncate leading-tight">
              {restaurantName}
            </h1>
            <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider mt-0.5">
              FLOWPOS &bull; V2.0
            </p>
          </div>
        </div>

        {/* Section Label: Operations & Menu */}
        <div className="pt-6 pb-2 px-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Operations &amp; Menu
          </span>
        </div>

        {/* Navigation Items */}
        <nav className="flex flex-col gap-1 overflow-y-auto pb-4 flex-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.label}
                href={item.href}
                className={`group flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-all cursor-pointer ${
                  isActive
                    ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-slate-900/60 font-normal'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500 group-hover:text-slate-700 dark:group-hover:text-slate-300'}`} />
                  <span className="truncate">{item.label}</span>
                </div>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="flex h-5 min-w-[20px] px-1.5 items-center justify-center rounded-full bg-blue-600 text-white font-bold text-[10px] leading-none shrink-0 shadow-2xs">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}

          {/* Online Aggregators Section */}
          <div className="pt-5 pb-1 px-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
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
                className={`group flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-all cursor-pointer ${
                  isActive
                    ? 'bg-orange-50 text-orange-600 dark:bg-orange-950/40 dark:text-orange-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-slate-900/60'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-md font-bold text-xs flex items-center justify-center text-white bg-orange-500 shadow-2xs shrink-0">
                    S
                  </div>
                  <div className="truncate min-w-0">
                    <span className="block text-xs font-semibold leading-tight text-foreground">{item.label}</span>
                    <span className="text-[10px] text-muted-foreground font-normal leading-tight block truncate">
                      {item.desc}
                    </span>
                  </div>
                </div>
                <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
              </Link>
            );
          })}
        </nav>

        {/* Bottom Status & Utilities */}
        <div className="mt-auto pt-4 flex flex-col gap-2.5 border-t border-slate-200 dark:border-slate-800">
          {/* Desktop App Download Button (Protected by Maintenance Password) */}
          <button
            type="button"
            onClick={() => setIsDownloadModalOpen(true)}
            className="flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-900 text-foreground border border-slate-200 dark:border-slate-800 hover:bg-slate-200/70 dark:hover:bg-slate-800/70 transition-all cursor-pointer w-full text-left group"
            title="Download FlowPOS Windows Desktop App (.exe)"
          >
            <div className="flex items-center gap-2 truncate">
              <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 group-hover:scale-110 transition-transform" />
              <span className="truncate text-xs font-semibold">FlowPOS App (.exe)</span>
            </div>
            <span className="text-[9px] bg-blue-600 text-white px-1.5 py-0.5 rounded font-mono font-bold shrink-0">
              DESKTOP
            </span>
          </button>

          {/* Print Spooler Status */}
          <div className="px-3 py-2 rounded-lg bg-slate-100/70 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5 font-medium">
              <Printer className="w-3.5 h-3.5 text-slate-500" />
              <span>Print Spooler</span>
            </span>
            <span className="font-semibold text-emerald-600 dark:text-emerald-400 text-xs">
              &bull; Active
            </span>
          </div>

          {/* Storage & Sync Status Indicator */}
          <div className="px-3 py-2 rounded-lg bg-slate-100/70 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
              {syncState.status === 'offline' ? (
                <WifiOff className="w-3.5 h-3.5 text-amber-500" />
              ) : (
                <Wifi className="w-3.5 h-3.5 text-emerald-500" />
              )}
              <span>{syncState.status === 'offline' ? 'Offline Store' : 'Cloud Sync'}</span>
            </span>
            {syncState.pendingCount > 0 ? (
              <button
                onClick={handleManualSync}
                className="text-[10px] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 px-1.5 py-0.5 rounded cursor-pointer transition-all"
                title="Pending offline queue. Click to sync."
              >
                {syncState.pendingCount} queued
              </button>
            ) : (
              <span className="font-semibold text-emerald-600 dark:text-emerald-400 text-[11px]">
                Ready
              </span>
            )}
          </div>

          {/* Sign Out Session Button */}
          <button
            onClick={async () => {
              await logoutAdmin();
              router.push('/admin/login');
              router.refresh();
            }}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-muted-foreground hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-all text-left cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>Sign Out Session</span>
          </button>

          {/* Attribution */}
          <div className="pt-2 text-center border-t border-slate-100 dark:border-slate-800/80">
            <p className="text-[11px] text-muted-foreground">
              Designed &amp; Developed by{' '}
              <a
                href="https://mohidul-hq.me/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-foreground hover:text-blue-600 transition-colors underline underline-offset-2"
              >
                Mohidul
              </a>
            </p>
          </div>
        </div>
      </aside>

      {/* Main Wrapper */}
      <div className={`flex-1 lg:ml-[240px] flex flex-col ${
        isPOSPage
          ? 'h-[100dvh] max-h-[100dvh] overflow-hidden min-h-0'
          : 'min-h-screen'
      }`}>
        {/* Desktop Header */}
        {!isPOSPage && (
          <header className="hidden lg:flex sticky top-0 z-30 h-16 bg-card border-b border-slate-200 dark:border-slate-800 px-8 items-center justify-between shadow-2xs transition-all">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-muted text-foreground">
                <PageIcon className="w-4 h-4 text-muted-foreground" />
              </div>
              <div className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground font-normal">{restaurantName}</span>
                <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="font-semibold text-foreground">{pageInfo.title}</span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              {/* Swiggy Status Pill */}
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== 'undefined' && (window as any).electronAPI?.switchTab) {
                    (window as any).electronAPI.switchTab('swiggy');
                  } else {
                    router.push('/admin/swiggy');
                  }
                }}
                className="flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-800/60 hover:bg-orange-50 dark:hover:bg-orange-950/40 transition-all cursor-pointer"
                title="Switch to Swiggy Partner"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
                <span>Swiggy</span>
              </button>

              {/* Real-time Network & Offline Status Indicator */}
              <button
                onClick={handleManualSync}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium border transition-all cursor-pointer ${
                  syncState.status === 'offline'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20'
                    : syncState.pendingCount > 0
                    ? 'bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400 hover:bg-blue-500/20'
                    : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20'
                }`}
                title={
                  syncState.status === 'offline'
                    ? 'Operating Offline. Click to test connection and sync pending queue.'
                    : syncState.pendingCount > 0
                    ? 'Syncing offline orders to server...'
                    : 'Connected to server • Cloud synchronization active'
                }
              >
                {isSyncingManual ? (
                  <RefreshCw className="w-3 h-3 animate-spin text-blue-500" />
                ) : (
                  <span
                    className={`w-2 h-2 rounded-full ${
                      syncState.status === 'offline'
                        ? 'bg-amber-500 animate-pulse'
                        : syncState.pendingCount > 0
                        ? 'bg-blue-500 animate-pulse'
                        : 'bg-emerald-500'
                    }`}
                  />
                )}
                <span className="font-medium text-[11px]">
                  {syncState.status === 'offline'
                    ? `Offline${syncState.pendingCount > 0 ? ` (${syncState.pendingCount} queued)` : ''}`
                    : syncState.pendingCount > 0
                    ? `Syncing (${syncState.pendingCount})`
                    : 'Online'}
                </span>
              </button>

              {/* Live Clock Badge */}
              {timeString && (
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-md border border-slate-200 dark:border-slate-800 text-xs font-normal text-muted-foreground">
                  <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                  <span className="font-mono text-foreground font-medium">{timeString}</span>
                  <span>&bull;</span>
                  <span>{dateString}</span>
                </div>
              )}

              {/* Quick POS Button */}
              <Link
                href="/admin/pos"
                className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-medium px-3.5 py-1.5 rounded-lg text-xs shadow-xs transition-all active:scale-95 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 fill-current" />
                <span>Counter POS</span>
              </Link>
            </div>
          </header>
        )}

        {/* Offline Alert Strip */}
        {syncState.status === 'offline' && !isPOSPage && (
          <div className="bg-amber-500/10 border-b border-amber-500/20 text-amber-800 dark:text-amber-200 px-4 py-2 text-xs flex items-center justify-between z-20">
            <div className="flex items-center gap-2">
              <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                <strong>Offline Mode Active:</strong> FlowPOS is storing all orders and actions safely in local memory. Everything will auto-sync once connection returns.
              </span>
            </div>
            <button
              onClick={handleManualSync}
              className="px-2.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-700 dark:text-amber-300 font-semibold cursor-pointer text-[11px] shrink-0 transition-colors"
            >
              Test Connection
            </button>
          </div>
        )}

        {/* Page Content Area */}
        <main className={`flex-1 transition-all box-border flex flex-col ${
          isPOSPage
            ? 'h-[calc(100dvh-4rem)] lg:h-full mt-16 lg:mt-0 p-2 sm:p-3 lg:p-4 overflow-hidden min-h-0'
            : 'p-4 sm:p-6 lg:p-6 pt-20 lg:pt-6 justify-between'
        }`}>
          <div className={`w-full ${
            isPOSPage
              ? 'max-w-[1920px] mx-auto flex-1 flex flex-col h-full min-h-0 overflow-hidden'
              : 'max-w-[1400px] mx-auto overflow-x-hidden flex-1'
          }`}>
            {children}
          </div>

          {!isPOSPage && (
            <footer className="mt-8 pt-4 pb-2 border-t border-slate-200/60 dark:border-slate-800/60 text-center">
              <p className="text-xs text-muted-foreground">
                FlowPOS for {restaurantName} &bull; v2.0
              </p>
            </footer>
          )}
        </main>
      </div>

      <DownloadAppModal
        isOpen={isDownloadModalOpen}
        onClose={() => setIsDownloadModalOpen(false)}
        restaurantName={restaurantName}
      />
    </div>
  );
}
