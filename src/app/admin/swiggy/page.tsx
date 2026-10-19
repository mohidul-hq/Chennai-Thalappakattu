'use client';

import React from 'react';
import { ExternalLink, ShoppingBag, Clock, HelpCircle, UtensilsCrossed, AlertCircle, ArrowLeft, TrendingUp } from 'lucide-react';
import Link from 'next/link';

export default function SwiggyPartnerPage() {
  const swiggyUrl = 'https://partner.swiggy.com';

  const handleLaunchPortal = () => {
    // If inside our Electron desktop app, tell it to switch native view
    if (typeof window !== 'undefined' && (window as any).electronAPI?.switchTab) {
      (window as any).electronAPI.switchTab('swiggy');
      return;
    }
    // Otherwise open in dedicated window
    window.open(swiggyUrl, 'SwiggyPartnerWindow', 'width=1280,height=800,menubar=no,toolbar=no');
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-orange-600 via-amber-600 to-orange-700 rounded-2xl p-6 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 opacity-10 pointer-events-none flex items-center pr-8">
          <span className="text-9xl font-black">S</span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-white text-orange-600 flex items-center justify-center font-black text-2xl shadow-lg shrink-0">
              S
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider bg-white/20 px-2 py-0.5 rounded-full">
                  Aggregator Integration
                </span>
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-xs text-white/90 font-medium">Ready</span>
              </div>
              <h1 className="text-2xl font-black tracking-tight mt-1">Swiggy Restaurant Partner</h1>
              <p className="text-sm text-white/80 mt-0.5">
                Manage live orders, prep times, delivery partners, and daily payout summaries.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={handleLaunchPortal}
              className="bg-white hover:bg-slate-100 text-orange-600 font-extrabold text-sm px-5 py-2.5 rounded-xl shadow-lg transition-all active:scale-95 flex items-center gap-2 cursor-pointer"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Launch Swiggy Portal</span>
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
              <div className="p-2.5 rounded-xl bg-orange-500/10 text-orange-600 dark:text-orange-400">
                <ShoppingBag className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold text-muted-foreground uppercase">Live Orders</span>
            </div>
            <h3 className="font-bold text-base text-foreground">Accept & Dispatch Orders</h3>
            <p className="text-xs text-muted-foreground mt-1">
              Receive live Swiggy orders, assign prep time, and track incoming delivery partner arrival.
            </p>
          </div>
          <button
            onClick={handleLaunchPortal}
            className="mt-4 w-full bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs py-2 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer shadow-xs"
          >
            <span>Open Orders Dashboard</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Card 2: Menu Stock */}
        <div className="bg-card border border-border rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <UtensilsCrossed className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold text-muted-foreground uppercase">Menu Control</span>
            </div>
            <h3 className="font-bold text-base text-foreground">Item Out-of-Stock (86)</h3>
            <p className="text-xs text-muted-foreground mt-1">
              Turn off sold-out food items instantly to maintain a high customer fulfillment rating.
            </p>
          </div>
          <button
            onClick={handleLaunchPortal}
            className="mt-4 w-full bg-muted hover:bg-muted/80 text-foreground font-bold text-xs py-2 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer border border-border"
          >
            <span>Manage Swiggy Menu</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Card 3: Payouts & Performance */}
        <div className="bg-card border border-border rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <TrendingUp className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold text-muted-foreground uppercase">Settlement</span>
            </div>
            <h3 className="font-bold text-base text-foreground">Daily Revenue & Payouts</h3>
            <p className="text-xs text-muted-foreground mt-1">
              Check daily online order totals, commission deductions, and bank settlement status.
            </p>
          </div>
          <button
            onClick={handleLaunchPortal}
            className="mt-4 w-full bg-muted hover:bg-muted/80 text-foreground font-bold text-xs py-2 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer border border-border"
          >
            <span>View Payout Reports</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Cashier Guide & Tips */}
      <div className="bg-muted/40 border border-border rounded-2xl p-5">
        <h4 className="font-bold text-sm text-foreground flex items-center gap-2 mb-3">
          <AlertCircle className="w-4 h-4 text-orange-500" />
          <span>Counter Staff Best Practices</span>
        </h4>
        <ul className="text-xs text-muted-foreground space-y-2 list-disc list-inside">
          <li><strong>Desktop Hotkey:</strong> In the Hotel POS desktop app, press <kbd className="px-1.5 py-0.5 rounded bg-muted border border-border font-mono text-[10px] text-foreground">Ctrl+3</kbd> to jump straight to Swiggy.</li>
          <li><strong>Sound Alert:</strong> Swiggy plays a distinctive chime when a new customer order is placed.</li>
          <li><strong>Split View:</strong> Press <kbd className="px-1.5 py-0.5 rounded bg-muted border border-border font-mono text-[10px] text-foreground">Ctrl+4</kbd> to monitor POS and online delivery orders simultaneously.</li>
          <li><strong>Preparation Time:</strong> Confirm realistic prep times (e.g. 15-20 min) so delivery riders arrive right as the food is packed.</li>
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
