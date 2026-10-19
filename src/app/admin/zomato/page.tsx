'use client';

import React, { useState, useEffect } from 'react';
import { ShoppingBag, Clock, UtensilsCrossed, AlertCircle, ArrowLeft, RefreshCw, Maximize2, Minimize2, CheckCircle2, ChevronRight, Laptop } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function ZomatoPartnerPage() {
  const router = useRouter();
  const zomatoUrl = 'https://www.zomato.com/partners/onlineordering';
  const [inAppActive, setInAppActive] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [isElectron, setIsElectron] = useState(false);

  useEffect(() => {
    // If inside our Electron desktop app, immediately switch to native isolated WebContentsView
    if (typeof window !== 'undefined' && (window as any).electronAPI?.switchTab) {
      setIsElectron(true);
      (window as any).electronAPI.switchTab('zomato');
    }
  }, []);

  const handleLaunchInApp = () => {
    if (typeof window !== 'undefined' && (window as any).electronAPI?.switchTab) {
      (window as any).electronAPI.switchTab('zomato');
      return;
    }
    // In web browser, toggle embedded in-app portal view
    setInAppActive(true);
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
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
                  In-App Integration
                </span>
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-xs text-white/90 font-medium">Ready Within App</span>
              </div>
              <h1 className="text-2xl font-black tracking-tight mt-1">Zomato Restaurant Partner</h1>
              <p className="text-sm text-white/80 mt-0.5">
                Manage live orders, food prep times, rider pickups, and menu availability directly within the POS terminal.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
            <button
              onClick={handleLaunchInApp}
              className="bg-white hover:bg-slate-100 text-red-600 font-extrabold text-sm px-5 py-2.5 rounded-xl shadow-lg transition-all active:scale-95 flex items-center gap-2 cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
              <span>{inAppActive ? 'View Embedded Portal' : 'Open In-App Portal'}</span>
            </button>
            {!isElectron && (
              <button
                onClick={() => window.open(zomatoUrl, 'zomato_partner_popup', 'width=1150,height=850,menubar=no,toolbar=no')}
                className="bg-red-800/40 hover:bg-red-800/70 text-white font-bold text-sm px-4 py-2.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer border border-white/20"
                title="Open login window directly"
              >
                <Laptop className="w-4 h-4" />
                <span>Open Login Window</span>
              </button>
            )}
            <Link
              href="/admin/pos"
              className="bg-red-800/60 hover:bg-red-800 text-white font-bold text-sm px-4 py-2.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer border border-white/20"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Billing Counter</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Embedded In-App Portal Frame View */}
      {inAppActive && (
        <div className="bg-card border border-border rounded-2xl p-4 shadow-xl space-y-3">
          <div className="flex items-center justify-between border-b border-border/80 pb-3">
            <div className="flex items-center gap-2.5">
              <span className="w-3 h-3 rounded-full bg-red-500 animate-pulse" />
              <span className="font-bold text-sm text-foreground">Live In-App Zomato Dashboard</span>
              <span className="text-xs text-muted-foreground hidden sm:inline">• Persistent Merchant Session</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIframeKey((prev) => prev + 1)}
                className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-foreground border border-border cursor-pointer transition-all"
                title="Reload Portal Frame"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reload</span>
              </button>
              <button
                onClick={() => setInAppActive(false)}
                className="flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-600 border border-red-500/30 cursor-pointer transition-all"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Minimize</span>
              </button>
            </div>
          </div>

          {!isElectron && (
            <div className="bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 p-2.5 rounded-xl text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span>If Google Sign-In or OTP is restricted by browser third-party cookie policies, click <strong>Open Login Window</strong> or use the <strong>Hotel POS Desktop App</strong>.</span>
              <button
                onClick={() => window.open(zomatoUrl, 'zomato_partner_popup', 'width=1150,height=850')}
                className="underline font-bold hover:text-amber-600 shrink-0 text-left cursor-pointer"
              >
                Open in Dedicated Window →
              </button>
            </div>
          )}

          <div className="w-full h-[750px] rounded-xl overflow-hidden border border-border/60 bg-muted/20 relative">
            <iframe
              key={iframeKey}
              src={zomatoUrl}
              className="w-full h-full border-0"
              title="Zomato Restaurant Partner Dashboard"
              allow="autoplay; clipboard-read; clipboard-write"
            />
          </div>
        </div>
      )}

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
            onClick={handleLaunchInApp}
            className="mt-4 w-full bg-red-600 hover:bg-red-700 text-white font-bold text-xs py-2.5 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer shadow-xs active:scale-98"
          >
            <span>Open In-App Orders</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Card 2: Quick Punch to In-House KOT */}
        <div className="bg-card border border-border rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <UtensilsCrossed className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold text-muted-foreground uppercase">Kitchen Billing</span>
            </div>
            <h3 className="font-bold text-base text-foreground">Punch In-House KOT</h3>
            <p className="text-xs text-muted-foreground mt-1">
              Quickly punch an accepted Zomato parcel order to print the thermal kitchen ticket.
            </p>
          </div>
          <Link
            href="/admin/pos"
            className="mt-4 w-full bg-muted hover:bg-muted/80 text-foreground font-bold text-xs py-2.5 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer border border-border active:scale-98"
          >
            <span>Open Billing Counter</span>
            <ChevronRight className="w-4 h-4" />
          </Link>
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
            <h3 className="font-bold text-base text-foreground">Item Availability & Hours</h3>
            <p className="text-xs text-muted-foreground mt-1">
              Mark dishes as sold out or pause incoming online orders during heavy dining rush.
            </p>
          </div>
          <button
            onClick={handleLaunchInApp}
            className="mt-4 w-full bg-muted hover:bg-muted/80 text-foreground font-bold text-xs py-2.5 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer border border-border active:scale-98"
          >
            <span>Control In-App Status</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Cashier Guide & Tips */}
      <div className="bg-muted/40 border border-border rounded-2xl p-5">
        <h4 className="font-bold text-sm text-foreground flex items-center gap-2 mb-3">
          <AlertCircle className="w-4 h-4 text-red-500" />
          <span>Counter Staff Best Practices (100% In-App)</span>
        </h4>
        <ul className="text-xs text-muted-foreground space-y-2 list-disc list-inside">
          <li><strong>Zero External Windows:</strong> Zomato remains directly within your POS terminal without opening separate browser tabs.</li>
          <li><strong>Desktop Hotkey:</strong> In the Hotel POS desktop app, press <kbd className="px-1.5 py-0.5 rounded bg-muted border border-border font-mono text-[10px] text-foreground">Ctrl+2</kbd> anytime to jump straight to Zomato.</li>
          <li><strong>Split View:</strong> Press <kbd className="px-1.5 py-0.5 rounded bg-muted border border-border font-mono text-[10px] text-foreground">Ctrl+4</kbd> to view POS Billing and Zomato side-by-side simultaneously.</li>
          <li><strong>Order Chimes:</strong> Keep computer volume up to hear incoming online order alert ringtones.</li>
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
