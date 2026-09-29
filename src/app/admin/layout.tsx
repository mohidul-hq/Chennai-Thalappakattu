'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, UtensilsCrossed, Tags, Settings2, CircleHelp } from 'lucide-react';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  const navItems = [
    { label: 'Dashboard', href: '/admin', icon: LayoutDashboard },
    { label: 'Menu Items', href: '/admin/menu-items', icon: UtensilsCrossed },
    { label: 'Categories', href: '/admin/categories', icon: Tags },
    { label: 'Settings', href: '/admin/settings', icon: Settings2 },
  ];

  return (
    <div className="flex min-h-screen bg-white text-[#0a0a0a]">
      {/* Sidebar */}
      <aside className="fixed inset-y-0 left-0 w-[240px] flex flex-col bg-sidebar border-r border-border p-6 shadow-sm z-10">
        <div className="flex flex-col gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-accent text-accent-foreground font-bold text-sm">
            SH
          </div>
          <div className="pt-2">
            <h1 className="text-base font-semibold tracking-[0.18em] leading-snug">SHIFA HOTEL</h1>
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
          <Link href="/admin/help" className="flex items-center gap-3 px-3 py-2 rounded-sm text-sm text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors">
            <CircleHelp className="w-4 h-4" />
            Help
          </Link>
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
