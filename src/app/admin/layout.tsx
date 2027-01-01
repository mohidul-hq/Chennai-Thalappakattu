'use client';

import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import {
  BACKUP_UPDATED_EVENT,
  fetchBackupQueueStatus,
  runManualBackupAndSync,
} from '@/lib/offline/manualBackup';
import type { BackupQueueStatus } from '@/lib/electronSqlite';
import {
  LayoutDashboard,
  LayoutGrid,
  UtensilsCrossed,
  Tags,
  Settings2,
  LogOut,
  Menu,
  X,
  Bell,
  Receipt,
  Clock,
  Printer,
  Zap,
  ChevronRight,
  ShieldCheck,
  Calculator,
  Wifi,
  WifiOff,
  RefreshCw,
  PanelLeftClose,
  PanelLeft,
  Keyboard,
  FileSpreadsheet,
  QrCode,
  HardDrive,
  CheckCircle2,
} from 'lucide-react';
import { logoutAdmin, getSettings, getOrderBadgeCount } from '@/app/actions';
import { RESTAURANT_LOGO_BASE64, RESTAURANT_LOGO_URL } from '@/lib/restaurantLogo';
import { useEffect, useState, useCallback, useRef } from 'react';
import AdminBackgroundPrinter from '@/components/admin/AdminBackgroundPrinter';
import AdminSessionGuard from '@/components/admin/AdminSessionGuard';
import TableQrModal from '@/components/admin/TableQrModal';
import { offlineSyncEngine, OfflineSyncState } from '@/lib/offline/offlineSync';
import { quickLogout } from '@/lib/authClient';

// Isolated leaf component for the live clock to prevent re-rendering the layout tree every second
function AdminClock() {
  const [timeString, setTimeString] = useState('');
  const [dateString, setDateString] = useState('');

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTimeString(
        now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })
      );
      setDateString(
        now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  if (!timeString) return null;

  return (
    <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-normal text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/60 shrink-0 select-none">
      <Clock className="w-3.5 h-3.5 text-slate-400" />
      <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold">
        {timeString}
      </span>
      <span>&bull;</span>
      <span>{dateString}</span>
    </div>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isLoginPage = pathname === '/admin/login';
  const [restaurantName, setRestaurantName] = useState('Chennai Thalappakattu');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('flowpos_sidebar_collapsed') === 'true';
    }
    return false;
  });
  const [pendingOrderCount, setPendingOrderCount] = useState<number>(0);
  const [syncState, setSyncState] = useState<OfflineSyncState>(() => offlineSyncEngine.getState());
  const [isSyncingManual, setIsSyncingManual] = useState(false);
  const [backupQueue, setBackupQueue] = useState<BackupQueueStatus | null>(null);
  const [isBackupPopoverOpen, setIsBackupPopoverOpen] = useState(false);
  const [isRunningHeaderBackup, setIsRunningHeaderBackup] = useState(false);
  const [headerBackupMsg, setHeaderBackupMsg] = useState<string | null>(null);
  const backupPopoverRef = useRef<HTMLDivElement | null>(null);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  const [isTableQrModalOpen, setIsTableQrModalOpen] = useState(false);
  const [waiterToasts, setWaiterToasts] = useState<Array<{ requestId: string; table: string; subTable?: string; timestamp: number }>>([]);
  const seenWaiterCallIdsRef = useRef<Set<string>>(new Set());

  const handleIncomingWaiterCall = useCallback((call: any) => {
    const requestId = String(call?.requestId || '').trim();
    const table = String(call?.table || '').trim();
    if (!requestId || !table) return;
    if (seenWaiterCallIdsRef.current.has(requestId)) return;
    seenWaiterCallIdsRef.current.add(requestId);
    if (seenWaiterCallIdsRef.current.size > 200) {
      const first = seenWaiterCallIdsRef.current.values().next().value;
      if (first) seenWaiterCallIdsRef.current.delete(first);
    }

    setWaiterToasts((prev) => [
      ...prev.slice(-3),
      { requestId, table, subTable: call?.subTable ? String(call.subTable) : undefined, timestamp: Number(call?.timestamp) || Date.now() },
    ]);

    // Acknowledge delivery back to server without stealing focus
    fetch('/api/waiter-call/ack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId, acknowledgedAt: Date.now() }),
      cache: 'no-store',
    }).catch(() => {});

    // Auto-dismiss after 5 seconds
    setTimeout(() => {
      setWaiterToasts((prev) => prev.filter((t) => t.requestId !== requestId));
    }, 5000);
  }, []);

  useEffect(() => {
    if (isLoginPage || typeof window === 'undefined') return;
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/waiter-call/stream');
      es.addEventListener('waiter_call', (ev: MessageEvent) => {
        try {
          const data = JSON.parse(ev.data);
          handleIncomingWaiterCall(data);
        } catch {}
      });
    } catch {}

    const onSyncWaiterCalls = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (Array.isArray(detail)) {
        detail.forEach((c) => handleIncomingWaiterCall(c));
      }
    };
    window.addEventListener('flowpos:waiter-calls', onSyncWaiterCalls);

    return () => {
      if (es) es.close();
      window.removeEventListener('flowpos:waiter-calls', onSyncWaiterCalls);
    };
  }, [isLoginPage, handleIncomingWaiterCall]);

  // Proactively prefetch primary operational admin routes (secondary routes prefetch on link viewport/hover)
  useEffect(() => {
    if (isLoginPage) return;
    try {
      router.prefetch('/admin');
      router.prefetch('/admin/pos');
      router.prefetch('/admin/orders');
      router.prefetch('/admin/reports');
    } catch {}
  }, [router, isLoginPage]);

  const toggleSidebar = useCallback(() => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem('flowpos_sidebar_collapsed', String(next));
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const unsub = offlineSyncEngine.subscribe((st) => {
      setSyncState(st);
    });

    getSettings()
      .then((settings) => {
        setRestaurantName(settings?.restaurantName?.trim() || 'Chennai Thalappakattu');
      })
      .catch(() => {});

    if (isLoginPage) return;

    const updateBadge = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const stats = await getOrderBadgeCount();
        setPendingOrderCount(
          stats.pendingCount > 0
            ? stats.pendingCount
            : stats.newCount > 0
            ? stats.newCount
            : stats.totalCount > 0
            ? stats.totalCount
            : 0
        );
      } catch {
        // ignore
      }
    };

    updateBadge();
    const interval = setInterval(updateBadge, 20000);
    const handleVisibility = () => {
      if (!document.hidden) updateBadge();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        bc = new BroadcastChannel('hotel_pos_auto_print');
        bc.onmessage = () => {
          updateBadge();
        };
      }
    } catch {}

    return () => {
      unsub();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (bc) bc.close();
    };
  }, [isLoginPage]);

  // Global Keyboard Navigation Shortcuts Handler
  useEffect(() => {
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      // Escape always closes any open modals
      if (e.key === 'Escape') {
        if (isTableQrModalOpen) {
          setIsTableQrModalOpen(false);
          e.preventDefault();
          return;
        }
        if (isShortcutsModalOpen) {
          setIsShortcutsModalOpen(false);
          e.preventDefault();
          return;
        }
        if (isMobileMenuOpen) {
          setIsMobileMenuOpen(false);
          e.preventDefault();
          return;
        }
      }

      // Sidebar collapse toggle: Ctrl+B or [ (when not in text input)
      if ((e.ctrlKey && (e.key === 'b' || e.key === 'B')) || (!isInput && e.key === '[')) {
        e.preventDefault();
        toggleSidebar();
        return;
      }

      // Help/Keyboard shortcuts modal: ? or Shift+/ (when not typing in an input)
      if (!isInput && (e.key === '?' || (e.shiftKey && e.key === '/'))) {
        e.preventDefault();
        setIsShortcutsModalOpen((prev) => !prev);
        return;
      }

      // F8: Z-Report & Shift Close trigger -> navigates directly to unified /admin/reports?tab=zreport
      if (e.key === 'F8') {
        e.preventDefault();
        router.push('/admin/reports?tab=zreport');
        return;
      }

      // Core view navigation: F1 / Alt+1, F2 / Alt+2, F3 / Alt+3, F4 / Alt+4
      if (e.key === 'F1' || (e.altKey && (e.key === '1' || e.key === '!'))) {
        e.preventDefault();
        router.push('/admin');
        return;
      }

      if (e.key === 'F2' || (e.altKey && (e.key === '2' || e.key === '@'))) {
        e.preventDefault();
        router.push('/admin/pos');
        return;
      }

      if (e.key === 'F3' || (e.altKey && (e.key === '3' || e.key === '#'))) {
        e.preventDefault();
        router.push('/admin/orders');
        return;
      }

      if (e.key === 'F4' || (e.altKey && (e.key === '4' || e.key === '$'))) {
        e.preventDefault();
        router.push('/admin/floor');
        return;
      }

      if (e.key === 'F5' || (e.altKey && (e.key === '5' || e.key === '%'))) {
        e.preventDefault();
        router.push('/admin/reports');
        return;
      }
    };

    window.addEventListener('keydown', handleGlobalShortcuts);
    return () => window.removeEventListener('keydown', handleGlobalShortcuts);
  }, [router, toggleSidebar, isShortcutsModalOpen, isMobileMenuOpen]);

  const refreshBackupQueue = useCallback(async (summaryOnly = true) => {
    const status = await fetchBackupQueueStatus(summaryOnly).catch(() => null);
    if (status) setBackupQueue(status);
  }, []);

  useEffect(() => {
    if (isLoginPage || typeof window === 'undefined') return;
    void refreshBackupQueue(true);
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void refreshBackupQueue(!isBackupPopoverOpen);
    }, 30000);
    const onBackupUpdated = () => {
      void refreshBackupQueue(!isBackupPopoverOpen);
    };
    window.addEventListener(BACKUP_UPDATED_EVENT, onBackupUpdated);
    return () => {
      clearInterval(timer);
      window.removeEventListener(BACKUP_UPDATED_EVENT, onBackupUpdated);
    };
  }, [isLoginPage, isBackupPopoverOpen, refreshBackupQueue]);

  useEffect(() => {
    if (!isBackupPopoverOpen) return;
    void refreshBackupQueue(false);
    const handleClickOutside = (ev: MouseEvent) => {
      if (backupPopoverRef.current && !backupPopoverRef.current.contains(ev.target as Node)) {
        setIsBackupPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isBackupPopoverOpen, refreshBackupQueue]);

  const handleHeaderBackupNow = async () => {
    setIsRunningHeaderBackup(true);
    setHeaderBackupMsg(null);
    try {
      await offlineSyncEngine.triggerSync();
      const res = await runManualBackupAndSync();
      await refreshBackupQueue();
      if (res.success) {
        if (res.alreadyUpToDate) {
          setHeaderBackupMsg('All local records are already backed up.');
        } else {
          setHeaderBackupMsg(
            `Backed up ${res.pushedOrders ?? 0} order(s) & ${res.pushedReports ?? 0} Z-report(s) to MongoDB.`,
          );
        }
      } else {
        setHeaderBackupMsg(res.error || 'Backup failed.');
      }
    } catch (err: any) {
      setHeaderBackupMsg(err?.message || 'Backup failed.');
    } finally {
      setIsRunningHeaderBackup(false);
    }
  };

  const handleManualSync = async () => {
    setIsSyncingManual(true);
    try {
      await offlineSyncEngine.triggerSync();
      await runManualBackupAndSync().catch(() => null);
      await refreshBackupQueue();
    } finally {
      setIsSyncingManual(false);
    }
  };

  // Close mobile menu when route changes
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  const navItems = [
    { label: 'Dashboard', href: '/admin', icon: LayoutDashboard, shortcut: 'F1' },
    { label: 'POS Billing', href: '/admin/pos', icon: Calculator, shortcut: 'F2' },
    { label: 'Live Orders', href: '/admin/orders', icon: Bell, badge: pendingOrderCount, shortcut: 'F3' },
    { label: 'Reports & Z-Report', href: '/admin/reports', icon: FileSpreadsheet, shortcut: 'F5' },
    { label: 'Floor Plan', href: '/admin/floor', icon: LayoutGrid, shortcut: 'F4' },
    { label: 'Menu Items', href: '/admin/menu-items', icon: UtensilsCrossed },
    { label: 'Categories', href: '/admin/categories', icon: Tags },
    { label: 'Settings', href: '/admin/settings', icon: Settings2 },
  ];

  const aggregatorNavItems = [
    { label: 'Swiggy Partner', href: '/admin/swiggy', desc: 'Live orders & prep time' },
  ];

  const getPageTitle = () => {
    switch (pathname) {
      case '/admin':
        return { title: 'Operations Dashboard', icon: LayoutDashboard };
      case '/admin/floor':
        return { title: 'Floor Plan & Table Manager', icon: LayoutGrid };
      case '/admin/pos':
        return { title: 'POS Billing Terminal', icon: Receipt };
      case '/admin/orders':
        return { title: 'Live Kitchen Orders Queue', icon: Bell };
      case '/admin/reports':
        return { title: 'Sales Reports & Z-Report', icon: FileSpreadsheet };
      case '/admin/menu-items':
        return { title: 'Menu Items Catalog', icon: UtensilsCrossed };
      case '/admin/categories':
        return { title: 'Menu Categories', icon: Tags };
      case '/admin/settings':
        return { title: 'System & Hardware Settings', icon: Settings2 };
      case '/admin/swiggy':
        return { title: 'Swiggy Restaurant Partner', icon: Receipt };
      default:
        return { title: 'Console', icon: ShieldCheck };
    }
  };

  const isPOSPage = Boolean(pathname && pathname.startsWith('/admin/pos'));
  const isSwiggyPage = Boolean(pathname && pathname.startsWith('/admin/swiggy'));
  const isOrdersPage = Boolean(pathname && pathname.startsWith('/admin/orders'));
  const isFullscreenTerminal = isPOSPage || isSwiggyPage;

  if (isLoginPage) {
    return <>{children}</>;
  }

  const getInitials = (name: string) => {
    const words = name.trim().split(/\s+/);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return name.substring(0, 2).toUpperCase() || 'CT';
  };

  const pageInfo = getPageTitle();
  const PageIcon = pageInfo.icon;

  return (
    <div
      className={`admin-theme flex bg-[#f8fafc] dark:bg-[#0b0f19] text-foreground font-sans selection:bg-[#c59b27]/30 selection:text-foreground ${
        isFullscreenTerminal ? 'h-[100dvh] max-h-[100dvh] overflow-hidden' : 'min-h-screen'
      }`}
    >
      <AdminBackgroundPrinter />
      <AdminSessionGuard />

      {/* Top Mobile Header (Dark Slate/Navy Theme) */}
      <div className="lg:hidden fixed top-0 left-0 right-0 h-16 bg-[#0b132b] text-white border-b border-slate-800 z-40 flex items-center justify-between px-3 sm:px-4 shadow-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl overflow-hidden bg-white border border-white/20 p-1 shadow-xs">
            <img
              src={RESTAURANT_LOGO_BASE64 || RESTAURANT_LOGO_URL}
              alt={restaurantName}
              className="w-full h-full object-contain"
            />
          </div>
          <div className="min-w-0">
            <span className="font-semibold text-xs sm:text-sm text-white truncate max-w-[140px] sm:max-w-[200px] block leading-tight">
              {restaurantName}
            </span>
            <span className="text-[10px] text-[#c59b27] font-medium tracking-wide">FlowPOS 3.0</span>
          </div>
        </div>

        {/* Quick Mobile Shortcuts */}
        <div className="flex items-center gap-1.5">
          {/* Mobile Backup Button */}
          <button
            onClick={handleHeaderBackupNow}
            disabled={isRunningHeaderBackup}
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold border transition-all cursor-pointer ${
              (backupQueue ? backupQueue.pendingOrdersCount + backupQueue.pendingReportsCount : syncState.pendingCount) > 0
                ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200'
                : 'bg-slate-800 border-slate-700 text-slate-200'
            }`}
            title="Backup local SQLite records to MongoDB"
          >
            {isRunningHeaderBackup ? (
              <RefreshCw className="w-3 h-3 animate-spin" />
            ) : (
              <HardDrive className="w-3 h-3" />
            )}
            <span>
              {backupQueue
                ? `${backupQueue.backedUpOrders + backupQueue.backedUpReports}/${backupQueue.totalOrders + backupQueue.totalReports}`
                : 'Backup'}
            </span>
          </button>

          {/* Mobile Network Pill */}
          <button
            onClick={handleManualSync}
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold border transition-all cursor-pointer ${
              syncState.status === 'offline'
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                : syncState.pendingCount > 0
                ? 'bg-blue-500/20 border-blue-500/40 text-blue-300'
                : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
            }`}
            title={syncState.status === 'offline' ? 'Offline Mode active. Tap to sync.' : 'Cloud Synced'}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                syncState.status === 'offline'
                  ? 'bg-amber-400 animate-pulse'
                  : syncState.pendingCount > 0
                  ? 'bg-blue-400 animate-pulse'
                  : 'bg-emerald-400'
              }`}
            />
            <span>{syncState.status === 'offline' ? 'Offline' : 'Online'}</span>
            {syncState.pendingCount > 0 && <span>({syncState.pendingCount})</span>}
          </button>

          {!isPOSPage && (
            <Link
              href="/admin/pos"
              className="flex items-center gap-1 px-2.5 py-1.5 bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 rounded-lg text-xs font-semibold shadow-xs active:scale-95 transition-all"
              title="Open POS Terminal (F2)"
            >
              <Zap className="w-3.5 h-3.5 fill-current" />
              <span className="text-[11px]">POS</span>
            </Link>
          )}

          {pendingOrderCount > 0 && (
            <Link
              href="/admin/orders"
              className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-800 text-amber-300 border border-slate-700 rounded-lg text-xs font-bold active:scale-95 transition-all"
              title="View Kitchen Queue (F3)"
            >
              <Bell className="w-3.5 h-3.5" />
              <span className="font-mono text-[11px]">{pendingOrderCount}</span>
            </Link>
          )}

          <button
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-all cursor-pointer relative"
            aria-label="Toggle navigation menu"
          >
            {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Sidebar Overlay */}
      {isMobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/60 backdrop-blur-xs z-40 transition-all duration-300"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Responsive Collapsible Sidebar Menu (Hardware-Accelerated 60fps Transitions) */}
      <aside
        className={`
          fixed inset-y-0 left-0 flex flex-col bg-[#0b132b] dark:bg-[#070d1e] text-slate-100 border-r border-slate-800/80 shadow-md z-50 overflow-x-hidden
          transition-[width,transform,padding] duration-200 ease-out will-change-[width,transform] transform-gpu
          ${isSidebarCollapsed && !isMobileMenuOpen ? 'w-[76px] px-3 py-4' : 'w-[252px] p-4'}
          ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
        `}
      >
        {/* Brand Header: cleanly stacks centered logo + unclipped maximize trigger when minimized */}
        <div
          className={`flex pb-4 border-b border-slate-800/80 ${
            isSidebarCollapsed && !isMobileMenuOpen
              ? 'flex-col items-center gap-2.5'
              : 'items-center justify-between gap-2'
          }`}
        >
          <Link
            href="/admin"
            prefetch={true}
            className={`flex items-center min-w-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c59b27]/70 rounded-xl ${
              isSidebarCollapsed && !isMobileMenuOpen ? 'justify-center' : 'gap-3 flex-1'
            }`}
            title={`${restaurantName} - FlowPOS 3.0`}
          >
            <div
              className={`flex shrink-0 items-center justify-center rounded-xl overflow-hidden bg-white border border-white/20 p-1 shadow-xs transition-transform duration-150 group-hover:scale-[1.03] ${
                isSidebarCollapsed && !isMobileMenuOpen ? 'h-11 w-11' : 'h-10 w-10'
              }`}
            >
              <img
                src={RESTAURANT_LOGO_BASE64 || RESTAURANT_LOGO_URL}
                alt={restaurantName}
                className="w-full h-full object-contain"
              />
            </div>
            {(!isSidebarCollapsed || isMobileMenuOpen) && (
              <div className="min-w-0 flex-1">
                <h1 className="text-sm font-semibold tracking-tight text-white truncate leading-tight">
                  {restaurantName}
                </h1>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-[10px] font-medium text-[#c59b27]">
                    FlowPOS 3.0
                  </span>
                  <span className="w-1 h-1 rounded-full bg-slate-600" />
                  <span className="text-[10px] text-slate-400 font-normal">Enterprise</span>
                </div>
              </div>
            )}
          </Link>

          {/* Desktop Sidebar Minimize / Maximize Trigger (Always visible & unclipped) */}
          <button
            type="button"
            onClick={toggleSidebar}
            className={`hidden lg:flex items-center justify-center shrink-0 rounded-lg border border-slate-700/70 bg-slate-900/70 text-slate-300 hover:text-white hover:bg-slate-800 hover:border-slate-600 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c59b27]/70 ${
              isSidebarCollapsed ? 'h-8 w-11' : 'h-8 w-8'
            }`}
            title={isSidebarCollapsed ? 'Maximize sidebar ([ or Ctrl+B)' : 'Minimize sidebar ([ or Ctrl+B)'}
            aria-label={isSidebarCollapsed ? 'Maximize sidebar' : 'Minimize sidebar'}
            aria-expanded={!isSidebarCollapsed}
          >
            {isSidebarCollapsed ? (
              <PanelLeft className="w-4 h-4 text-[#c59b27]" />
            ) : (
              <PanelLeftClose className="w-4 h-4 text-slate-300" />
            )}
          </button>
        </div>

        {/* Section Label: Operations */}
        {(!isSidebarCollapsed || isMobileMenuOpen) ? (
          <div className="pt-4 pb-2 px-1 flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-400">
              Operations &amp; floor
            </span>
            <span className="text-[10px] text-slate-500 font-mono">v3.0</span>
          </div>
        ) : (
          <div className="pt-3 pb-1 text-center">
            <span className="text-[10px] font-medium text-slate-500">
              Ops
            </span>
          </div>
        )}

        {/* Navigation Items (Instant Prefetch & Snappy 100ms Hover States) */}
        <nav className="flex flex-col gap-1 overflow-y-auto pb-3 flex-1 no-scrollbar">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.label}
                href={item.href}
                prefetch={true}
                onMouseEnter={() => router.prefetch(item.href)}
                onPointerDown={() => router.prefetch(item.href)}
                title={`${item.label} ${item.shortcut ? `(${item.shortcut})` : ''}`}
                className={`group flex items-center rounded-xl text-sm transition-[background-color,color,border-color,transform] duration-150 ease-out cursor-pointer relative select-none ${
                  isSidebarCollapsed && !isMobileMenuOpen
                    ? 'justify-center p-2.5'
                    : 'justify-between px-3 py-2.5'
                } ${
                  isActive
                    ? isSidebarCollapsed && !isMobileMenuOpen
                      ? 'bg-slate-800/90 text-white font-medium ring-1 ring-[#c59b27]/60'
                      : 'bg-slate-800/90 text-white font-medium border-l-[3px] border-[#c59b27]'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/60 font-normal'
                }`}
              >
                <div className={`flex items-center min-w-0 ${isSidebarCollapsed && !isMobileMenuOpen ? 'justify-center' : 'gap-3'}`}>
                  <Icon
                    className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
                      isActive
                        ? 'text-[#c59b27]'
                        : 'text-slate-400 group-hover:text-slate-200'
                    }`}
                  />
                  {(!isSidebarCollapsed || isMobileMenuOpen) && (
                    <span className="truncate tracking-tight">{item.label}</span>
                  )}
                </div>

                {/* Right side shortcut badge or notification count */}
                {(!isSidebarCollapsed || isMobileMenuOpen) ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.badge !== undefined && item.badge > 0 && (
                      <span className="flex h-5 min-w-[20px] px-1.5 items-center justify-center rounded-full bg-[#c59b27] text-slate-950 font-semibold text-[10px] leading-none shrink-0 shadow-xs">
                        {item.badge}
                      </span>
                    )}
                    {item.shortcut && (
                      <span className="opacity-0 group-hover:opacity-100 transition-opacity duration-150 px-1.5 py-0.5 rounded text-[10px] font-mono text-slate-400 bg-slate-800 border border-slate-700/80">
                        {item.shortcut}
                      </span>
                    )}
                  </div>
                ) : (
                  item.badge !== undefined && item.badge > 0 && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#c59b27]" />
                  )
                )}
              </Link>
            );
          })}

          {/* Online Aggregators Section */}
          {(!isSidebarCollapsed || isMobileMenuOpen) ? (
            <div className="pt-4 pb-1 px-1">
              <span className="text-[11px] font-medium text-slate-400">
                Delivery channels
              </span>
            </div>
          ) : (
            <div className="pt-2 border-t border-slate-800/60 my-1" />
          )}

          {aggregatorNavItems.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.label}
                href={item.href}
                prefetch={true}
                onMouseEnter={() => router.prefetch(item.href)}
                onPointerDown={() => router.prefetch(item.href)}
                title={item.label}
                className={`group flex items-center rounded-xl text-sm transition-[background-color,color,border-color,transform] duration-150 ease-out cursor-pointer ${
                  isSidebarCollapsed && !isMobileMenuOpen
                    ? 'justify-center p-2.5'
                    : 'justify-between px-3 py-2'
                } ${
                  isActive
                    ? 'bg-amber-500/15 text-amber-300 font-medium border border-amber-500/40 shadow-xs'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <div className={`flex items-center min-w-0 ${isSidebarCollapsed && !isMobileMenuOpen ? 'justify-center' : 'gap-2.5'}`}>
                  <div
                    className={`w-7 h-7 rounded-md font-semibold text-xs flex items-center justify-center text-white shrink-0 ${
                      isActive ? 'bg-amber-600 shadow-sm' : 'bg-amber-700/80 shadow-2xs'
                    }`}
                  >
                    S
                  </div>
                  {(!isSidebarCollapsed || isMobileMenuOpen) && (
                    <div className="truncate min-w-0">
                      <span className="block text-xs font-semibold leading-tight text-white">
                        {item.label}
                      </span>
                      <span className="text-[10px] text-slate-400 font-normal leading-tight block truncate">
                        {item.desc}
                      </span>
                    </div>
                  )}
                </div>
                {(!isSidebarCollapsed || isMobileMenuOpen) && (
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isActive ? 'bg-amber-400' : 'bg-amber-500/60'
                    }`}
                  />
                )}
              </Link>
            );
          })}
        </nav>

        {/* Bottom Status & Utilities */}
        <div className="mt-auto pt-3 flex flex-col gap-2 border-t border-slate-800/80">
          {(!isSidebarCollapsed || isMobileMenuOpen) && (
            <>
              {/* Print Spooler Status */}
              <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/80 border border-slate-800 flex items-center justify-between text-xs text-slate-300">
                <span className="flex items-center gap-1.5 font-medium text-slate-300">
                  <Printer className="w-3.5 h-3.5 text-slate-400" />
                  <span className="text-[11px]">Print Spooler</span>
                </span>
                <span className="font-semibold text-emerald-400 text-[11px] flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  Active
                </span>
              </div>

              {/* Cloud Storage & Sync Indicator */}
              <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/80 border border-slate-800 flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-medium text-slate-300">
                  {syncState.status === 'offline' ? (
                    <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  <span className="text-[11px]">
                    {syncState.status === 'offline' ? 'Offline Local' : 'Cloud Sync'}
                  </span>
                </span>
                {syncState.pendingCount > 0 ? (
                  <button
                    onClick={handleManualSync}
                    className="text-[10px] font-bold text-amber-300 bg-amber-500/20 hover:bg-amber-500/30 px-1.5 py-0.5 rounded cursor-pointer transition-all active:scale-95"
                    title="Click to sync queue"
                  >
                    {syncState.pendingCount} queued
                  </button>
                ) : (
                  <span className="font-semibold text-emerald-400 text-[11px]">
                    Ready
                  </span>
                )}
              </div>
            </>
          )}

          {/* Keyboard Shortcuts Trigger Button */}
          <button
            onClick={() => setIsShortcutsModalOpen(true)}
            className={`w-full flex items-center rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/80 transition-all duration-150 cursor-pointer active:scale-95 ${
              isSidebarCollapsed && !isMobileMenuOpen
                ? 'justify-center p-2'
                : 'gap-2 px-2.5 py-1.5 text-left'
            }`}
            title="Keyboard Shortcuts (?)"
          >
            <Keyboard className="w-3.5 h-3.5 shrink-0 text-[#c59b27]" />
            {(!isSidebarCollapsed || isMobileMenuOpen) && (
              <div className="flex items-center justify-between w-full">
                <span>Shortcuts</span>
                <span className="px-1.5 py-0.2 rounded text-[10px] font-mono text-slate-400 bg-slate-800">
                  ?
                </span>
              </div>
            )}
          </button>

          {/* Sign Out Session Button */}
          <button
            onClick={() => quickLogout('user')}
            className={`w-full flex items-center rounded-lg text-xs font-medium text-slate-400 hover:text-red-400 hover:bg-red-950/30 transition-all duration-150 cursor-pointer active:scale-95 ${
              isSidebarCollapsed && !isMobileMenuOpen
                ? 'justify-center p-2'
                : 'gap-2 px-2.5 py-1.5 text-left'
            }`}
            title="Sign Out Session (Instant Quick Logout)"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {(!isSidebarCollapsed || isMobileMenuOpen) && <span>Sign Out</span>}
          </button>

          {/* Footer Branding */}
          {(!isSidebarCollapsed || isMobileMenuOpen) && (
            <div className="pt-2 text-center border-t border-slate-800/60">
              <p className="text-[10px] text-slate-500">
                FlowPOS 3.0 &bull; Chennai Thalappakattu
              </p>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Shell with Dynamic Responsive Margin */}
      <div
        className={`flex-1 flex flex-col transition-[margin] duration-200 ease-out will-change-[margin] ${
          isSidebarCollapsed ? 'lg:ml-[76px]' : 'lg:ml-[252px]'
        } ${
          isFullscreenTerminal
            ? 'h-[100dvh] max-h-[100dvh] overflow-hidden min-h-0'
            : 'min-h-screen'
        }`}
      >
        {/* Desktop Header Bar (60-30-10 Enterprise Aesthetic) */}
        {!isFullscreenTerminal && (
          <header className="hidden lg:flex sticky top-0 z-30 h-16 bg-white dark:bg-[#0b132b] border-b border-slate-200 dark:border-slate-800 px-4 xl:px-6 items-center justify-between gap-3 shadow-xs transition-colors">
            {/* Left: Breadcrumbs & Page Icon */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <button
                onClick={toggleSidebar}
                className="p-2 shrink-0 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                title={isSidebarCollapsed ? 'Expand sidebar ([ or Ctrl+B)' : 'Collapse sidebar ([ or Ctrl+B)'}
              >
                {isSidebarCollapsed ? (
                  <PanelLeft className="w-4 h-4" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" />
                )}
              </button>

              <div className="p-2 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300">
                <PageIcon className="w-4 h-4 text-[#c59b27]" />
              </div>

              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="hidden 2xl:inline text-slate-500 dark:text-slate-400 font-medium truncate max-w-[160px]">
                  {restaurantName}
                </span>
                <ChevronRight className="hidden 2xl:inline w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {pageInfo.title}
                </span>
              </div>
            </div>

            {/* Right: Controls & CTAs */}
            <div className="flex items-center gap-1.5 xl:gap-2 shrink-0 whitespace-nowrap">
              {/* Table QRs Quick Trigger in Header */}
              <button
                type="button"
                onClick={() => setIsTableQrModalOpen(true)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                title="Generate & Print Table QR Codes"
              >
                <QrCode className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span className="hidden xl:inline font-semibold">Table QRs</span>
              </button>

              {/* Keyboard Shortcuts Trigger Button */}
              <button
                onClick={() => setIsShortcutsModalOpen(true)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                title="View All Keyboard Shortcuts (?)"
              >
                <Keyboard className="w-3.5 h-3.5 text-[#c59b27]" />
                <span className="hidden xl:inline">Shortcuts</span>
                <span className="font-mono text-[10px] bg-slate-200 dark:bg-slate-800 px-1 py-0.2 rounded text-slate-600 dark:text-slate-400">
                  ?
                </span>
              </button>

              {/* Z-Report Quick Link in Header */}
              <Link
                href="/admin/reports?tab=zreport"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                title="Open Daily Z-Reports & Shift Close (F8)"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-amber-500" />
                <span className="hidden xl:inline font-semibold">Z-Report</span>
                <span className="font-mono text-[10px] bg-slate-200 dark:bg-slate-800 px-1 py-0.2 rounded text-slate-600 dark:text-slate-400">
                  F8
                </span>
              </Link>

              {/* Real-time Network, Database & Offline Status Indicator */}
              <button
                onClick={handleManualSync}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                  syncState.status === 'offline' || !syncState.dbConnected
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-400 hover:bg-amber-500/20'
                    : syncState.pendingCount > 0
                    ? 'bg-blue-500/10 border-blue-500/30 text-blue-700 dark:text-blue-400 hover:bg-blue-500/20'
                    : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20'
                }`}
                title={
                  syncState.status === 'offline'
                    ? 'Operating Offline. Click to test connection & sync pending queue.'
                    : !syncState.dbConnected
                    ? 'Database temporarily unreachable. Orders are safely queued in local SQLite.'
                    : syncState.pendingCount > 0
                    ? 'Syncing queued offline records to database...'
                    : 'Cloud database sync active & connected'
                }
              >
                {isSyncingManual ? (
                  <RefreshCw className="w-3 h-3 animate-spin text-blue-500" />
                ) : (
                  <span
                    className={`w-2 h-2 rounded-full ${
                      syncState.status === 'offline' || !syncState.dbConnected
                        ? 'bg-amber-500 animate-pulse'
                        : syncState.pendingCount > 0
                        ? 'bg-blue-500 animate-pulse'
                        : 'bg-emerald-500'
                    }`}
                  />
                )}
                <span className="font-medium text-[11px]">
                  {syncState.status === 'offline'
                    ? `Offline${syncState.pendingCount > 0 ? ` (${syncState.pendingCount})` : ''}`
                    : !syncState.dbConnected
                    ? `DB Offline${syncState.pendingCount > 0 ? ` (${syncState.pendingCount})` : ''}`
                    : syncState.pendingCount > 0
                    ? `Syncing (${syncState.pendingCount})`
                    : 'Online'}
                </span>
              </button>

              {/* Quick Cloud Backup Button & Queue Popover */}
              {(() => {
                const totalLocal = backupQueue
                  ? backupQueue.totalOrders + backupQueue.totalReports
                  : 0;
                const backedUpTotal = backupQueue
                  ? backupQueue.backedUpOrders + backupQueue.backedUpReports
                  : 0;
                const pendingTotal = backupQueue
                  ? backupQueue.pendingOrdersCount + backupQueue.pendingReportsCount
                  : syncState.pendingCount;

                return (
                  <div className="relative shrink-0" ref={backupPopoverRef}>
                    <button
                      type="button"
                      onClick={() => setIsBackupPopoverOpen((prev) => !prev)}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                        pendingTotal > 0
                          ? 'bg-indigo-500/10 border-indigo-500/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20'
                          : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                      }`}
                      title={
                        backupQueue
                          ? `${pendingTotal} pending backup (${backedUpTotal}/${totalLocal} backed up to MongoDB)`
                          : 'View local vs MongoDB backup status & trigger backup'
                      }
                    >
                      {isRunningHeaderBackup ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-500" />
                      ) : (
                        <HardDrive
                          className={`w-3.5 h-3.5 ${
                            pendingTotal > 0 ? 'text-indigo-500' : 'text-emerald-500'
                          }`}
                        />
                      )}
                      <span className="font-medium text-[11px]">Backup</span>
                      {backupQueue ? (
                        <span
                          className={`px-1.5 py-0.2 rounded font-mono text-[10px] font-bold ${
                            pendingTotal > 0
                              ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {backedUpTotal}/{totalLocal}
                        </span>
                      ) : pendingTotal > 0 ? (
                        <span className="px-1.5 py-0.2 rounded font-mono text-[10px] font-bold bg-amber-500/20 text-amber-700 dark:text-amber-300">
                          {pendingTotal}
                        </span>
                      ) : null}
                    </button>

                    {isBackupPopoverOpen && (
                      <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shadow-xl z-50 overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-900/60">
                          <div className="flex items-center gap-2">
                            <HardDrive className="w-4 h-4 text-indigo-500" />
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              SQLite &amp; MongoDB Backup Queue
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setIsBackupPopoverOpen(false)}
                            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded cursor-pointer"
                            aria-label="Close backup queue"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="p-3.5 space-y-3">
                          {backupQueue ? (
                            <div className="grid grid-cols-3 gap-2 text-center">
                              <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                                <div className="text-[10px] text-slate-500 font-medium">Local Total</div>
                                <div className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                                  {totalLocal}
                                </div>
                                <div className="text-[9px] text-slate-400">
                                  {backupQueue.totalOrders} ord · {backupQueue.totalReports} rep
                                </div>
                              </div>
                              <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                                <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
                                  Backed Up
                                </div>
                                <div className="text-sm font-bold font-mono text-emerald-700 dark:text-emerald-300">
                                  {backedUpTotal}/{totalLocal}
                                </div>
                                <div className="text-[9px] text-emerald-600/80 dark:text-emerald-400/80">
                                  On server
                                </div>
                              </div>
                              <div
                                className={`p-2 rounded-lg border ${
                                  pendingTotal > 0
                                    ? 'bg-amber-500/10 border-amber-500/30'
                                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200/80 dark:border-slate-800'
                                }`}
                              >
                                <div className="text-[10px] text-amber-700 dark:text-amber-400 font-medium">
                                  Pending
                                </div>
                                <div className="text-sm font-bold font-mono text-amber-700 dark:text-amber-300">
                                  {pendingTotal}
                                </div>
                                <div className="text-[9px] text-amber-600/80 dark:text-amber-400/80">
                                  Not on server
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              Click <strong>Backup Now</strong> to sync records with MongoDB.
                            </div>
                          )}

                          {backupQueue && pendingTotal > 0 ? (
                            <div className="space-y-1.5">
                              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                Local records pending server backup ({pendingTotal}):
                              </div>
                              <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                                {backupQueue.pendingOrders.map((ord: any) => (
                                  <div
                                    key={ord.id || ord.orderId}
                                    className="px-2.5 py-2 flex items-center justify-between gap-2 text-xs bg-white dark:bg-slate-950"
                                  >
                                    <div className="min-w-0">
                                      <div className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate">
                                        {ord.invoiceNo || ord.id || ord.orderId}
                                      </div>
                                      <div className="text-[10px] text-slate-500 truncate">
                                        {ord.tableNumber ? `Table ${ord.tableNumber}` : ord.orderType} &bull;{' '}
                                        {ord.status}
                                      </div>
                                    </div>
                                    <div className="text-right shrink-0">
                                      <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                                        ₹{Number(ord.totalAmount || 0).toFixed(0)}
                                      </div>
                                      <div className="text-[9px] text-amber-600 dark:text-amber-400 font-medium">
                                        Pending
                                      </div>
                                    </div>
                                  </div>
                                ))}
                                {backupQueue.pendingReports.map((rep: any) => (
                                  <div
                                    key={`rep-${rep.dateKey}`}
                                    className="px-2.5 py-2 flex items-center justify-between gap-2 text-xs bg-white dark:bg-slate-950"
                                  >
                                    <div className="min-w-0">
                                      <div className="font-mono font-semibold text-indigo-700 dark:text-indigo-300 truncate">
                                        Z-Report {rep.dateKey}
                                      </div>
                                      <div className="text-[10px] text-slate-500">
                                        {rep.totalOrders} orders
                                      </div>
                                    </div>
                                    <div className="text-right shrink-0">
                                      <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                                        ₹{Number(rep.totalRevenue || 0).toFixed(0)}
                                      </div>
                                      <div className="text-[9px] text-amber-600 dark:text-amber-400 font-medium">
                                        Pending
                                      </div>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : backupQueue ? (
                            <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              <span>All local orders &amp; Z-reports are backed up to MongoDB.</span>
                            </div>
                          ) : null}

                          {headerBackupMsg && (
                            <div className="p-2 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-[11px] font-mono text-indigo-700 dark:text-indigo-300">
                              {headerBackupMsg}
                            </div>
                          )}

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <Link
                              href="/admin/settings"
                              onClick={() => setIsBackupPopoverOpen(false)}
                              className="text-[11px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 underline"
                            >
                              Backup Settings
                            </Link>
                            <button
                              type="button"
                              onClick={handleHeaderBackupNow}
                              disabled={isRunningHeaderBackup}
                              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${isRunningHeaderBackup ? 'animate-spin' : ''}`}
                              />
                              <span>{isRunningHeaderBackup ? 'Backing Up...' : 'Backup Now'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Live Digital Clock Badge (Isolated leaf to prevent whole-layout re-renders) */}
              <AdminClock />

              {/* Primary Reserved Muted Gold CTA: Counter POS (F2) */}
              <Link
                href="/admin/pos"
                className="flex items-center gap-1.5 bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 font-bold px-3 py-1.5 rounded-lg text-xs shadow-xs transition-all active:scale-95 cursor-pointer shrink-0 whitespace-nowrap"
                title="Open POS Billing Terminal (F2)"
              >
                <Zap className="w-3.5 h-3.5 fill-current" />
                <span>POS Billing</span>
                <span className="font-mono text-[10px] bg-slate-950/20 px-1 py-0.2 rounded">
                  F2
                </span>
              </Link>
            </div>
          </header>
        )}

        {/* Offline / Database Degraded Alert Strip */}
        {(syncState.status === 'offline' || !syncState.dbConnected || syncState.pendingCount > 0) && !isFullscreenTerminal && (
          <div className="bg-amber-500/10 border-b border-amber-500/20 text-amber-800 dark:text-amber-200 px-4 py-2 text-xs flex items-center justify-between z-20">
            <div className="flex items-center gap-2">
              <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                {!syncState.dbConnected ? (
                  <>
                    <strong>Database Outage Protection Active:</strong> Orders, settlements, and status updates are safely stored in local SQLite ({syncState.pendingCount} pending) and will auto-sync upon DB recovery.
                  </>
                ) : syncState.status === 'offline' ? (
                  <>
                    <strong>Offline Mode Active:</strong> FlowPOS is storing orders safely in local SQLite ({syncState.pendingCount} pending). Orders will auto-sync upon reconnection.
                  </>
                ) : (
                  <>
                    <strong>Syncing Queued Transactions:</strong> {syncState.pendingCount} locally stored transaction(s) pending database confirmation.
                  </>
                )}
              </span>
            </div>
            <button
              onClick={handleManualSync}
              className="px-2.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-700 dark:text-amber-300 font-semibold cursor-pointer text-[11px] shrink-0 transition-colors"
            >
              Retry Sync
            </button>
          </div>
        )}

        {/* Page Content Area (30% Clean Grey/White Cards Layout) */}
        <main
          className={`flex-1 transition-[opacity,transform] duration-150 ease-out box-border flex flex-col ${
            isFullscreenTerminal
              ? 'h-[calc(100dvh-4rem)] lg:h-full mt-16 lg:mt-0 p-0 overflow-hidden min-h-0'
              : 'p-4 sm:p-6 lg:p-6 pt-20 lg:pt-6 justify-between'
          }`}
        >
          <div
            key={pathname}
            className={`w-full animate-in fade-in-50 duration-150 fill-mode-forwards ${
              isFullscreenTerminal
                ? 'w-full flex-1 flex flex-col h-full min-h-0 overflow-hidden'
                : isOrdersPage
                ? 'w-full max-w-none flex-1'
                : 'max-w-[1440px] mx-auto overflow-x-hidden flex-1'
            }`}
          >
            {children}
          </div>

          {!isFullscreenTerminal && (
            <footer className="mt-8 pt-4 pb-2 border-t border-slate-200/80 dark:border-slate-800/80 text-center">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                FlowPOS 3.0 &bull; {restaurantName} &bull; Enterprise Restaurant Management
              </p>
            </footer>
          )}
        </main>
      </div>

      {/* Global Keyboard Shortcuts Cheatsheet Modal */}
      {isShortcutsModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#131b2e] border border-slate-200 dark:border-slate-800 rounded-xl max-w-xl w-full p-5 shadow-xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-[#c59b27]/15 text-[#c59b27]">
                  <Keyboard className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Keyboard Navigation Shortcuts
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Execute core restaurant operations without touching the mouse
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsShortcutsModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[60vh] overflow-y-auto text-xs">
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-300">Operations Dashboard</span>
                <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100">F1 / Alt+1</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-300">POS Billing Screen</span>
                <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded bg-[#c59b27] text-slate-950">F2 / Alt+2</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-300">Kitchen Orders Queue</span>
                <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100">F3 / Alt+3</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-300">Floor Plan &amp; Tables</span>
                <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100">F4 / Alt+4</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-300">Search Menu Items</span>
                <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100">/ or F3</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-300">Complete &amp; Print Bill</span>
                <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded bg-[#c59b27] text-slate-950">F9 / Ctrl+Enter</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-300">Daily Z-Report</span>
                <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100">F8</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-300">Toggle Sidebar Menu</span>
                <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100">[ or Ctrl+B</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-300">Send KOT to Kitchen</span>
                <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100">F6 / Alt+K</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-300">Close Modal / Dismiss</span>
                <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100">Esc</span>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
              <button
                onClick={() => setIsShortcutsModalOpen(false)}
                className="px-4 py-1.5 rounded-lg bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 font-bold text-xs cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Non-intrusive right-side Waiter Call Toasts (never steals focus, dismisses in 5s) */}
      {waiterToasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-16 right-4 z-40 flex flex-col gap-2 max-w-xs w-full pointer-events-none select-none"
        >
          {waiterToasts.map((toast) => (
            <div
              key={toast.requestId}
              className="bg-slate-900/95 dark:bg-slate-800/95 text-white border border-amber-400/50 rounded-xl px-3.5 py-2.5 shadow-lg flex items-center gap-2.5 animate-[slideUp_0.2s_ease-out]"
            >
              <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold leading-tight truncate">
                  Waiter Requested &bull; {/^table/i.test(toast.table) ? toast.table : `Table ${toast.table}`}
                  {toast.subTable ? ` (${toast.subTable})` : ''}
                </p>
                <p className="text-[10px] text-slate-300 mt-0.5">
                  Customer needs assistance at the table
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Global Table QRs Generator Modal */}
      {isTableQrModalOpen && (
        <TableQrModal
          isOpen={isTableQrModalOpen}
          onClose={() => setIsTableQrModalOpen(false)}
          restaurantName={restaurantName}
        />
      )}
    </div>
  );
}
