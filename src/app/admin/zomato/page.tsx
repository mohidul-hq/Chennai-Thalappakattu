'use client';

import React from 'react';
import { ExternalLink, ShoppingBag, Clock, HelpCircle, UtensilsCrossed, AlertCircle, ArrowLeft, RefreshCw } from 'lucide-react';
import Link from 'next/link';

export default function ZomatoPartnerPage() {
  const zomatoUrl = 'https://www.zomato.com/partners/onlineordering';

  const handleLaunchPortal = () => {
    // If inside our Electron desktop app, tell it to switch native view
    if (typeof window !== 'undefined' && (window as any).electronAPI?.switchTab) {
      (window as any).electronAPI.switchTab('zomato');
      return;
    }
    // Otherwise open in dedicated window
    window.open(zomatoUrl, 'ZomatoMerchantWindow', 'width=1280,height=800,menubar=no,toolbar=no');
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-red-600 via-rose-600 to-red-700 rounded-2xl p-6 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 opacity-10 pointer-events-none flex items-center pr-8">
          <span className="text-9xl font-black">Z</span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-white text-red-600 flex items-center justify-center font-black text-2xl shadow-lg shrink-0">
              Z
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider bg-white/20 px-2 py-0.5 rounded-full">
                  Aggregator Integration
                </span>
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-xs text-white/90 font-medium">Ready</span>
              </div>
              <h1 className="text-2xl font-black tracking-tight mt-1">Zomato Restaurant Partner</h1>
              <p className="text-sm text-white/80 mt-0.5">
                Manage live orders, food readiness, delivery riders, and menu availability.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={handleLaunchPortal}
              className="bg-white hover:bg-slate-100 text-red-600 font-extrabold text-sm px-5 py-2.5 rounded-xl shadow-lg transition-all active:scale-95 flex items-center gap-2 cursor-pointer"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Launch Zomato Portal</span>
            </button>
          </div>
        </div>
      </div>

      {/* Quick Action Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Card 1: Live Orders */}
        <div className="bg-card border border-border rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="p-2.5 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400">
                <ShoppingBag className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold text-muted-foreground uppercase">Live Orders</span>
            </div>
            <h3 className="font-bold text-base text-foreground">Accept & Prepare Orders</h3>
            <p className="text-xs text-muted-foreground mt-1">
              Receive customer orders in real-time, accept prep times, and alert riders when food is ready.
            </p>
          </div>
          <button
            onClick={handleLaunchPortal}
            className="mt-4 w-full bg-red-600 hover:bg-red-700 text-white font-bold text-xs py-2 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer shadow-xs"
          >
            <span>Open Orders Dashboard</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Card 2: Menu & Stock */}
        <div className="bg-card border border-border rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <UtensilsCrossed className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold text-muted-foreground uppercase">Stock & Pricing</span>
            </div>
            <h3 className="font-bold text-base text-foreground">Item Availability (86)</h3>
            <p className="text-xs text-muted-foreground mt-1">
              Turn dishes on or off if ingredients run out to prevent cancelled orders.
            </p>
          </div>
          <button
            onClick={handleLaunchPortal}
            className="mt-4 w-full bg-muted hover:bg-muted/80 text-foreground font-bold text-xs py-2 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer border border-border"
          >
            <span>Manage Zomato Menu</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Card 3: Outlet Status & Hours */}
        <div className="bg-card border border-border rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
                <Clock className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold text-muted-foreground uppercase">Outlet Status</span>
            </div>
            <h3 className="font-bold text-base text-foreground">Online / Offline Toggle</h3>
            <p className="text-xs text-muted-foreground mt-1">
              Pause incoming online orders during heavy dining rush or close the kitchen for the day.
            </p>
          </div>
          <button
            onClick={handleLaunchPortal}
            className="mt-4 w-full bg-muted hover:bg-muted/80 text-foreground font-bold text-xs py-2 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer border border-border"
          >
            <span>Toggle Outlet Status</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Cashier Guide & Tips */}
      <div className="bg-muted/40 border border-border rounded-2xl p-5">
        <h4 className="font-bold text-sm text-foreground flex items-center gap-2 mb-3">
          <AlertCircle className="w-4 h-4 text-red-500" />
          <span>Counter Staff Best Practices</span>
        </h4>
        <ul className="text-xs text-muted-foreground space-y-2 list-disc list-inside">
          <li><strong>Desktop Hotkey:</strong> In the Hotel POS desktop app, press <kbd className="px-1.5 py-0.5 rounded bg-muted border border-border font-mono text-[10px] text-foreground">Ctrl+2</kbd> to jump straight to Zomato.</li>
          <li><strong>Sound Alert:</strong> Keep your computer speakers unmuted so you hear the order ringing chime immediately.</li>
          <li><strong>Split View:</strong> Press <kbd className="px-1.5 py-0.5 rounded bg-muted border border-border font-mono text-[10px] text-foreground">Ctrl+4</kbd> to view POS Billing and Zomato simultaneously side-by-side.</li>
          <li><strong>Thermal Receipt:</strong> Once accepted on Zomato, you can punch it under POS Parcel/Online order to print an in-house KOT if needed.</li>
        </ul>
      </div>

      {/* Return to POS Link */}
      <div className="flex items-center justify-between pt-2">
        <Link
          href="/admin/pos"
          className="inline-flex items-center gap-2 text-xs font-bold text-primary hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Return to POS Billing Counter</span>
        </Link>
      </div>
    </div>
  );
}
