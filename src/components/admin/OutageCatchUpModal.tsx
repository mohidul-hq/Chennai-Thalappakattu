'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  WifiOff,
  Printer,
  CheckCircle2,
  Clock,
  AlertTriangle,
  X,
  CheckSquare,
  Square,
  UtensilsCrossed,
  ShieldAlert,
} from 'lucide-react';

export interface OutageCatchUpModalProps {
  isOpen: boolean;
  orders: any[];
  outageDurationMs?: number;
  onPrintSelected: (selectedOrderIds: string[]) => Promise<void> | void;
  onMarkHandled: (orderIds: string[]) => Promise<void> | void;
  onClose: () => void;
}

export default function OutageCatchUpModal({
  isOpen,
  orders,
  outageDurationMs = 0,
  onPrintSelected,
  onMarkHandled,
  onClose,
}: OutageCatchUpModalProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isProcessing, setIsProcessing] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Initialize all orders selected by default when opened
  useEffect(() => {
    if (isOpen && orders.length > 0) {
      setSelectedIds(new Set(orders.map((o) => o.id)));

      // Play soft attention recovery chime (Ding-Ding)
      try {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioContextClass) {
          const ctx = audioCtxRef.current || new AudioContextClass();
          audioCtxRef.current = ctx;
          if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
          }

          const now = ctx.currentTime;
          // Note 1 (E5 - 659.25Hz)
          const osc1 = ctx.createOscillator();
          const gain1 = ctx.createGain();
          osc1.type = 'sine';
          osc1.frequency.setValueAtTime(659.25, now);
          gain1.gain.setValueAtTime(0.15, now);
          gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
          osc1.connect(gain1);
          gain1.connect(ctx.destination);
          osc1.start(now);
          osc1.stop(now + 0.35);

          // Note 2 (A5 - 880Hz)
          const osc2 = ctx.createOscillator();
          const gain2 = ctx.createGain();
          osc2.type = 'sine';
          osc2.frequency.setValueAtTime(880, now + 0.18);
          gain2.gain.setValueAtTime(0.2, now + 0.18);
          gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
          osc2.connect(gain2);
          gain2.connect(ctx.destination);
          osc2.start(now + 0.18);
          osc2.stop(now + 0.6);
        }
      } catch {
        // Audio auto-play might be blocked until user gesture, safely ignore
      }
    }
  }, [isOpen, orders]);

  if (!isOpen || orders.length === 0) return null;

  const toggleOrder = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedIds.size === orders.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(orders.map((o) => o.id)));
    }
  };

  const handlePrint = async () => {
    if (selectedIds.size === 0) return;
    setIsProcessing(true);
    try {
      await onPrintSelected(Array.from(selectedIds));
    } finally {
      setIsProcessing(false);
      onClose();
    }
  };

  const handleMarkAllHandled = async () => {
    setIsProcessing(true);
    try {
      await onMarkHandled(orders.map((o) => o.id));
    } finally {
      setIsProcessing(false);
      onClose();
    }
  };

  const formatElapsed = (createdAt?: number) => {
    if (!createdAt) return 'Recent';
    const diffMs = Date.now() - createdAt;
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Just now (<1m)';
    if (mins === 1) return '1m ago';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hours}h ${remMins}m ago`;
  };

  const outageDurationMinutes = outageDurationMs > 0 ? Math.round(outageDurationMs / 60000) : null;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-[fadeIn_0.15s_ease-out]">
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-[scaleUp_0.15s_ease-out]">
        {/* Header */}
        <div className="p-5 border-b border-border bg-amber-500/10 dark:bg-amber-500/15 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0 shadow-xs mt-0.5">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-foreground">
                  Network Restored: Review Offline Orders
                </h2>
                <span className="px-2 py-0.5 rounded-full text-xs font-black bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                  {orders.length} Unprinted
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-1 leading-snug">
                {outageDurationMinutes
                  ? `System was offline for ~${outageDurationMinutes} minutes. `
                  : 'Multiple orders were placed while the front desk was offline. '}
                Review before printing to prevent double-cooking dishes already prepared via handwritten slips.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isProcessing}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-colors cursor-pointer"
            title="Dismiss / Review later"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Toolbar: Select All */}
        <div className="px-5 py-2.5 bg-muted/40 border-b border-border flex items-center justify-between text-xs">
          <button
            onClick={toggleAll}
            className="flex items-center gap-2 font-bold text-foreground hover:text-blue-600 transition-colors cursor-pointer"
          >
            {selectedIds.size === orders.length ? (
              <CheckSquare className="w-4 h-4 text-blue-600" />
            ) : (
              <Square className="w-4 h-4 text-muted-foreground" />
            )}
            <span>
              {selectedIds.size === orders.length ? 'Deselect All' : 'Select All'} ({selectedIds.size}/{orders.length})
            </span>
          </button>

          <span className="text-[11px] text-muted-foreground">
            Oldest orders print first (FIFO) with 1.5s printer pacing
          </span>
        </div>

        {/* Orders List */}
        <div className="p-4 overflow-y-auto flex-1 space-y-2.5 max-h-[48vh] scrollbar-thin">
          {orders.map((order) => {
            const isSelected = selectedIds.has(order.id);
            const elapsed = formatElapsed(order.createdAt);
            const diffMins = order.createdAt ? Math.floor((Date.now() - order.createdAt) / 60000) : 0;
            const isVeryLate = diffMins >= 10;
            const isModerateLate = diffMins >= 3;

            const itemsCount = Array.isArray(order.items)
              ? order.items.reduce((sum: number, it: any) => sum + (Number(it.quantity) || 1), 0)
              : 0;

            const itemsPreview = Array.isArray(order.items)
              ? order.items.map((it: any) => `${it.quantity}x ${it.name}`).join(', ')
              : 'Items in order';

            return (
              <div
                key={order.id}
                onClick={() => toggleOrder(order.id)}
                className={`p-3.5 rounded-xl border transition-all cursor-pointer flex items-start gap-3 select-none ${
                  isSelected
                    ? 'border-blue-500/50 bg-blue-50/50 dark:bg-blue-950/20 shadow-2xs'
                    : 'border-border/70 bg-card hover:bg-muted/30 opacity-70'
                }`}
              >
                <div className="mt-0.5 text-blue-600 dark:text-blue-400 shrink-0">
                  {isSelected ? (
                    <CheckSquare className="w-4 h-4" />
                  ) : (
                    <Square className="w-4 h-4 text-muted-foreground" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-sm text-foreground">
                        {order.tableNumber || 'Takeaway'}
                      </span>
                      <span className="text-[11px] font-mono text-muted-foreground">
                        #{order.id}
                      </span>
                      {order.customerName && order.customerName !== 'Guest' && (
                        <span className="text-[11px] text-muted-foreground truncate max-w-[120px]">
                          ({order.customerName})
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1 ${
                          isVeryLate
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                            : isModerateLate
                            ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        <span>{elapsed}</span>
                        {isVeryLate && <span className="font-black">[LATE RUSH]</span>}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-foreground/90 mt-1 line-clamp-1 font-medium">
                    {itemsPreview}
                  </p>

                  <div className="flex items-center gap-3 mt-1.5 text-[11px] text-muted-foreground">
                    <span>{itemsCount} item{itemsCount !== 1 ? 's' : ''}</span>
                    <span>&bull;</span>
                    <span className="font-semibold text-foreground">
                      ₹{Number(order.totalAmount || 0).toLocaleString('en-IN')}
                    </span>
                    {order.paymentMode && (
                      <>
                        <span>&bull;</span>
                        <span className="text-[10px] uppercase font-bold px-1.5 py-0.2 rounded bg-muted">
                          {order.paymentMode}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-border bg-card flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <button
            onClick={handleMarkAllHandled}
            disabled={isProcessing}
            type="button"
            className="px-4 py-2.5 rounded-xl border border-border bg-muted/50 hover:bg-muted text-foreground text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer order-2 sm:order-1"
            title="Mark these orders as printed/handled without sending paper to the printer"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Mark All Handled (No Print)</span>
          </button>

          <div className="flex items-center gap-2 order-1 sm:order-2">
            <button
              onClick={handlePrint}
              disabled={isProcessing || selectedIds.size === 0}
              type="button"
              className={`flex-1 sm:flex-none px-5 py-2.5 rounded-xl text-xs font-black shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer ${
                selectedIds.size > 0 && !isProcessing
                  ? 'bg-blue-600 hover:bg-blue-700 text-white active:scale-98 shadow-blue-500/20'
                  : 'bg-muted text-muted-foreground cursor-not-allowed'
              }`}
            >
              <Printer className="w-4 h-4" />
              <span>
                {isProcessing
                  ? 'Spooling...'
                  : selectedIds.size > 0
                  ? `Print Selected KOTs (${selectedIds.size})`
                  : 'Select at least 1 order'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
