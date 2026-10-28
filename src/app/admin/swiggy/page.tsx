'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  UtensilsCrossed,
  ArrowLeft,
  RefreshCw,
  ExternalLink,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Volume2,
  HelpCircle,
  X,
  ChefHat,
  Printer,
  ShoppingBag,
  Clock,
  Sparkles,
} from 'lucide-react';
import Link from 'next/link';

export default function SwiggyPartnerPage() {
  const swiggyUrl = 'https://partner.swiggy.com';
  const [iframeKey, setIframeKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [zoomLevel, setZoomLevel] = useState<number>(100);
  const [showTipsModal, setShowTipsModal] = useState(false);
  const [isElectron, setIsElectron] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Restore saved zoom level
  useEffect(() => {
    try {
      const savedZoom = localStorage.getItem('flowpos_swiggy_zoom');
      if (savedZoom) {
        const num = Number(savedZoom);
        if (num >= 75 && num <= 140) setZoomLevel(num);
      }
    } catch {}

    if (typeof window !== 'undefined' && Boolean((window as any).electronAPI?.isElectron)) {
      setIsElectron(true);
    }
  }, []);

  const handleZoom = (delta: number) => {
    setZoomLevel((prev) => {
      const next = Math.min(140, Math.max(75, prev + delta));
      try {
        localStorage.setItem('flowpos_swiggy_zoom', next.toString());
      } catch {}
      return next;
    });
  };

  const handleResetZoom = () => {
    setZoomLevel(100);
    try {
      localStorage.setItem('flowpos_swiggy_zoom', '100');
    } catch {}
  };

  const handleReload = () => {
    setIsLoading(true);
    setIframeKey((prev) => prev + 1);
  };

  const handlePopout = () => {
    if (typeof window !== 'undefined' && (window as any).electronAPI?.popoutSwiggy) {
      (window as any).electronAPI.popoutSwiggy();
      return;
    }
    window.open(swiggyUrl, '_blank', 'width=1100,height=850,menubar=no,toolbar=no');
  };

  return (
    <div className="flex flex-col h-full w-full min-h-0 overflow-hidden bg-background">
      {/* 1. Integrated FlowPOS Top Utility Bar */}
      <header className="h-13 shrink-0 px-3 sm:px-4 bg-card border-b border-border/80 flex items-center justify-between gap-2 shadow-2xs z-20">
        {/* Left: Swiggy Brand + Live Status Badge */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-orange-600 text-white font-black text-sm flex items-center justify-center shadow-xs shrink-0 tracking-tight">
            S
          </div>

          <div className="min-w-0 flex items-center gap-2">
            <h1 className="font-bold text-xs sm:text-sm text-foreground truncate">
              Swiggy Partner
            </h1>

            <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[11px] font-semibold shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>Live Terminal</span>
            </span>

            <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-muted-foreground font-medium">
              <Volume2 className="w-3 h-3 text-orange-500" />
              <span>Chimes Active</span>
            </span>
          </div>
        </div>

        {/* Center / Right: Fast POS Return & Display Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Quick Counter Billing Return Button */}
          <Link
            href="/admin/pos"
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs active:scale-95 transition-all cursor-pointer"
            title="Return to In-House Billing Counter"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">Billing Counter</span>
            <span className="xs:hidden">POS</span>
          </Link>

          {/* Zoom Controller */}
          <div className="hidden lg:flex items-center bg-muted/60 border border-border rounded-lg p-0.5">
            <button
              onClick={() => handleZoom(-5)}
              disabled={zoomLevel <= 75}
              className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30 rounded hover:bg-muted cursor-pointer transition-colors"
              title="Zoom Out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleResetZoom}
              className="px-1.5 text-[11px] font-mono font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
              title="Reset Zoom to 100%"
            >
              {zoomLevel}%
            </button>
            <button
              onClick={() => handleZoom(5)}
              disabled={zoomLevel >= 140}
              className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30 rounded hover:bg-muted cursor-pointer transition-colors"
              title="Zoom In"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Reload Swiggy Frame */}
          <button
            onClick={handleReload}
            className="flex items-center gap-1 p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg bg-muted/70 hover:bg-muted text-foreground border border-border text-xs font-medium cursor-pointer transition-all active:scale-95"
            title="Reload Swiggy Partner Dashboard (F5)"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-orange-500' : 'text-muted-foreground'}`} />
            <span className="hidden sm:inline text-[11px]">Reload</span>
          </button>

          {/* Pop-out Dual Monitor Window */}
          <button
            onClick={handlePopout}
            className="flex items-center gap-1 p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg bg-muted/70 hover:bg-muted text-foreground border border-border text-xs font-medium cursor-pointer transition-all active:scale-95"
            title="Pop out Swiggy Partner in secondary window (Dual Monitor)"
          >
            <ExternalLink className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="hidden md:inline text-[11px]">Pop Out</span>
          </button>

          {/* Staff Guide & Shortcuts */}
          <button
            onClick={() => setShowTipsModal(true)}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted border border-transparent hover:border-border cursor-pointer transition-colors"
            title="Cashier Tips & Kitchen KOT Guide"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* 2. Full-Screen Embedded Swiggy Portal Viewport */}
      <div className="flex-1 w-full h-full min-h-0 relative bg-slate-950 overflow-hidden">
        {/* Loading Spinner / Splash screen while Swiggy boots */}
        {isLoading && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-slate-900/90 backdrop-blur-xs text-white p-6 transition-opacity">
            <div className="relative mb-4">
              <div className="w-14 h-14 rounded-2xl bg-orange-600 text-white font-black text-2xl flex items-center justify-center shadow-lg animate-pulse">
                S
              </div>
              <div className="absolute -inset-1 rounded-2xl border-2 border-orange-500/40 animate-ping pointer-events-none" />
            </div>

            <h2 className="text-base font-bold text-white tracking-tight">
              Connecting to Swiggy Partner
            </h2>
            <p className="text-xs text-slate-400 mt-1 text-center max-w-sm">
              Loading live restaurant dashboard, active orders, and partner session...
            </p>

            <div className="mt-4 flex items-center gap-2 text-[11px] text-slate-500 bg-slate-800/80 px-3 py-1.5 rounded-full border border-slate-700/60">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>FlowPOS Integrated Terminal</span>
            </div>
          </div>
        )}

        {/* Embedded Portal iframe */}
        <div
          className="w-full h-full overflow-hidden"
          style={{
            transform: zoomLevel !== 100 ? `scale(${zoomLevel / 100})` : undefined,
            transformOrigin: 'top left',
            width: zoomLevel !== 100 ? `${10000 / zoomLevel}%` : '100%',
            height: zoomLevel !== 100 ? `${10000 / zoomLevel}%` : '100%',
          }}
        >
          <iframe
            key={iframeKey}
            ref={iframeRef}
            src={swiggyUrl}
            title="Swiggy Restaurant Partner Portal"
            className="w-full h-full border-0 bg-background"
            allow="autoplay; clipboard-read; clipboard-write; microphone; camera; geolocation"
            onLoad={() => setIsLoading(false)}
          />
        </div>
      </div>

      {/* 3. Cashier Tips & KOT Workflow Modal */}
      {showTipsModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl max-w-md w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-muted/30">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 rounded-lg bg-orange-500/10 text-orange-600">
                  <ChefHat className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-foreground">
                    Swiggy &amp; Kitchen KOT Guide
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Best practices for counter staff and cooks
                  </p>
                </div>
              </div>

              <button
                onClick={() => setShowTipsModal(false)}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-3.5 text-xs">
              <div className="flex items-start gap-3 p-3 rounded-xl bg-orange-500/5 border border-orange-500/15">
                <Printer className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-bold text-foreground">Which Printer Prints What?</h4>
                  <p className="text-muted-foreground text-[11px] mt-0.5 leading-relaxed">
                    <strong>Kitchen KOT:</strong> Prints on your Kitchen Printer for chefs.
                    <br />
                    <strong>Customer Bill:</strong> Prints on your Front Desk Printer for rider packaging.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-xl bg-muted/40 border border-border">
                <UtensilsCrossed className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-bold text-foreground">Punching In-House KOT</h4>
                  <p className="text-muted-foreground text-[11px] mt-0.5 leading-relaxed">
                    When a Swiggy order rings, accept it in Swiggy, then click <strong>Billing Counter</strong> at the top to punch the items in Takeaway/Parcel mode to generate immediate kitchen cooking tickets.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-xl bg-muted/40 border border-border">
                <Volume2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-bold text-foreground">Audio Notifications</h4>
                  <p className="text-muted-foreground text-[11px] mt-0.5 leading-relaxed">
                    Keep your computer or POS sound volume on. Swiggy chimes play continuously whenever a new online order arrives.
                  </p>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3 border-t border-border bg-muted/20 flex justify-end">
              <button
                onClick={() => setShowTipsModal(false)}
                className="px-4 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs cursor-pointer transition-all shadow-xs"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
