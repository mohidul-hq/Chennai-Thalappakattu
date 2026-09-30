'use client';

import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { LayoutDashboard, UtensilsCrossed, Tags, Settings2, LogOut } from 'lucide-react';
import { logoutAdmin, getSettings } from '@/app/actions';
import { useEffect, useState } from 'react';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [restaurantName, setRestaurantName] = useState('SHIFA HOTEL');

  useEffect(() => {
    getSettings().then((settings) => {
      if (settings?.restaurantName) {
        setRestaurantName(settings.restaurantName);
      }
    });
  }, []);

  const navItems = [
    { label: 'Dashboard', href: '/admin', icon: LayoutDashboard },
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
      {/* Sidebar */}
      <aside className="fixed inset-y-0 left-0 w-[240px] flex flex-col bg-sidebar border-r border-border p-6 shadow-sm z-10">
        <div className="flex flex-col gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-accent text-accent-foreground font-bold text-sm">
            {getInitials(restaurantName)}
          </div>
          <div className="pt-2">
            <h1 className="text-base font-semibold tracking-[0.18em] leading-snug">{restaurantName.toUpperCase()}</h1>
            <p className="text-sm text-muted-foreground mt-1">Menu Admin</p>
          </div>
        </div>

        <nav className="flex flex-col gap-2 mt-12">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link 
                key={item.label}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2 rounded-sm text-sm transition-colors ${isActive ? 'bg-sidebar-primary text-sidebar-primary-foreground font-medium shadow-sm' : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'}`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto">
          <button 
            onClick={async () => {
              await logoutAdmin();
              router.push('/admin/login');
              router.refresh();
            }} 
            className="w-full flex items-center gap-3 px-3 py-2 rounded-sm text-sm text-sidebar-foreground hover:bg-destructive/10 hover:text-destructive transition-colors text-left"
          >
            <LogOut className="w-4 h-4" />
            Log Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="ml-[240px] flex-1 p-8 bg-background min-h-screen">
        <div className="max-w-[1400px] mx-auto">
          {children}
        </div>
      </main>
    </div>
  );
}
