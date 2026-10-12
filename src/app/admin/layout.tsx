'use client';

import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { LayoutDashboard, UtensilsCrossed, Tags, Settings2, LogOut, Menu, X, Bell, Receipt, Download } from 'lucide-react';
import { logoutAdmin, getSettings, getOrderBadgeCount } from '@/app/actions';
import { useEffect, useState } from 'react';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [restaurantName, setRestaurantName] = useState('SHIFA HOTEL');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [pendingOrderCount, setPendingOrderCount] = useState<number>(0);

  useEffect(() => {
    getSettings().then((settings) => {
      if (settings?.restaurantName) {
        setRestaurantName(settings.restaurantName);
      }
    });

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
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Close mobile menu when route changes
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  const navItems = [
    { label: 'Dashboard', href: '/admin', icon: LayoutDashboard },
    { label: 'POS Billing', href: '/admin/pos', icon: Receipt },
    { label: 'Orders', href: '/admin/orders', icon: Bell, badge: pendingOrderCount },
    { label: 'Menu Items', href: '/admin/menu-items', icon: UtensilsCrossed },
    { label: 'Categories', href: '/admin/categories', icon: Tags },
    { label: 'Settings', href: '/admin/settings', icon: Settings2 },
  ];

  const isLoginPage = pathname === '/admin/login';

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

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      
      {/* Mobile Header */}
      <div className="lg:hidden fixed top-0 left-0 right-0 h-16 bg-slate-950 text-slate-100 border-b border-slate-800 z-20 flex items-center justify-between px-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white font-bold text-xs shadow-sm">
            {getInitials(restaurantName)}
          </div>
          <span className="font-semibold tracking-[0.1em] text-sm text-white truncate max-w-[150px] sm:max-w-[200px]">
            {restaurantName.toUpperCase()}
          </span>
        </div>
        <button 
          onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          className="relative p-2 -mr-2 text-slate-300 hover:bg-slate-800 rounded-lg transition-colors"
        >
          {isMobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          {pendingOrderCount > 0 && !isMobileMenuOpen && (
            <span className="absolute top-1 right-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-sky-400 text-black font-extrabold text-[9px] shadow-sm leading-none">
              {pendingOrderCount}
            </span>
          )}
        </button>
      </div>

      {/* Mobile Sidebar Overlay */}
      {isMobileMenuOpen && (
        <div 
          className="lg:hidden fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-20 transition-all duration-300"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`
        fixed inset-y-0 left-0 w-[240px] flex flex-col bg-slate-950 text-slate-100 border-r border-slate-800 p-6 shadow-xl z-30
        transition-transform duration-300 ease-in-out
        ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
      `}>
        <div className="flex flex-col gap-2 mt-4 lg:mt-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white font-bold text-sm shadow-sm">
            {getInitials(restaurantName)}
          </div>
          <div className="pt-2">
            <h1 className="text-base font-semibold tracking-[0.18em] leading-snug text-white">{restaurantName.toUpperCase()}</h1>
            <p className="text-sm text-slate-400 mt-1">Menu Admin</p>
          </div>
        </div>

        <nav className="flex flex-col gap-2 mt-12 overflow-y-auto pb-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link 
                key={item.label}
                href={item.href}
                className={`flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-all ${
                  isActive
                    ? 'bg-blue-600 text-white font-medium shadow-md'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </div>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="flex h-5 min-w-[20px] px-1.5 items-center justify-center rounded-full bg-sky-400 text-black font-extrabold text-[11px] shadow-sm leading-none shrink-0 animate-pulse">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto pt-4 flex flex-col gap-2 border-t border-slate-800">
          {(() => {
            const cleanName = (restaurantName || 'Shifa-Hotel').trim().replace(/[^a-zA-Z0-9_\-\s]/g, '').trim().replace(/\s+/g, '-').replace(/-+/g, '-');
            const downloadFilename = `${cleanName || 'Restaurant'}-POS.exe`;
            return (
              <a
                href={`/api/download-app?name=${encodeURIComponent(restaurantName)}`}
                download={downloadFilename}
                className="flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-950/60 text-emerald-300 border border-emerald-800/80 hover:bg-emerald-900/60 hover:text-white transition-all shadow-xs group"
                title={`Download Windows Desktop App for ${restaurantName} (silent thermal printing without browser popups)`}
              >
                <div className="flex items-center gap-2.5 truncate">
                  <Download className="w-4 h-4 text-emerald-400 shrink-0 group-hover:scale-110 transition-transform" />
                  <span className="truncate">{restaurantName} (.exe)</span>
                </div>
                <span className="text-[10px] bg-emerald-800 text-white font-mono px-1.5 py-0.5 rounded font-bold shrink-0">EXE</span>
              </a>
            );
          })()}

          <button 
            onClick={async () => {
              await logoutAdmin();
              router.push('/admin/login');
              router.refresh();
            }} 
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-slate-400 hover:bg-red-500/10 hover:text-red-400 transition-colors text-left"
          >
            <LogOut className="w-4 h-4" />
            Log Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 lg:ml-[240px] p-4 sm:p-6 md:p-8 bg-background min-h-screen pt-20 lg:pt-8 transition-all">
        <div className="max-w-[1400px] mx-auto overflow-x-hidden">
          {children}
        </div>
      </main>
    </div>
  );
}
