'use client';

import React, { useState, useEffect } from 'react';
import { AlertTriangle, X, Check, Loader2 } from 'lucide-react';

interface CancelOrderModalProps {
  isOpen: boolean;
  order: {
    id: string;
    customerName?: string;
    tableNumber?: string;
    totalAmount?: number;
    items?: any[];
  } | null;
  onConfirm: (reason: string) => Promise<void> | void;
  onClose: () => void;
}

const QUICK_REASONS = [
  'Customer cancelled',
  'Entered by mistake',
  'Customer walked out',
  'Items out of stock',
  'Duplicate order',
];

export default function CancelOrderModal({
  isOpen,
  order,
  onConfirm,
  onClose,
}: CancelOrderModalProps) {
  const [selectedReason, setSelectedReason] = useState<string>('Customer cancelled');
  const [customReason, setCustomReason] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setSelectedReason('Customer cancelled');
      setCustomReason('');
      setIsSubmitting(false);
    }
  }, [isOpen]);

  if (!isOpen || !order) return null;

  const handleConfirm = async () => {
    const finalReason = customReason.trim() || selectedReason || 'Customer cancelled';
    setIsSubmitting(true);
    try {
      await onConfirm(finalReason);
      onClose();
    } catch (err) {
      console.error('Failed to cancel order:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const isTakeaway = String(order.tableNumber || '').toLowerCase().includes('takeaway');
  const tableLabel = isTakeaway ? 'Takeaway' : `Table ${order.tableNumber || 'N/A'}`;
  const totalItems = Array.isArray(order.items)
    ? order.items.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0)
    : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-order-title"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-border bg-rose-500/10">
          <div className="flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
            <div className="p-2 rounded-xl bg-rose-500/20 text-rose-600 dark:text-rose-300">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 id="cancel-order-title" className="font-bold text-base text-foreground">
                Cancel Order {order.id}
              </h3>
              <p className="text-xs text-muted-foreground">
                This will void items, free the table, and exclude from sales
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4">
          {/* Order Summary Box */}
          <div className="p-3.5 rounded-xl bg-muted/50 border border-border/80 flex items-center justify-between text-xs">
            <div>
              <span className="font-semibold text-foreground text-sm block">
                {tableLabel} &bull; {order.customerName || 'Guest'}
              </span>
              <span className="text-muted-foreground">
                {totalItems} item{totalItems === 1 ? '' : 's'}
              </span>
            </div>
            <div className="text-right">
              <span className="text-xs text-muted-foreground block">Order Value</span>
              <span className="font-mono font-bold text-base text-foreground">
                ₹{Number(order.totalAmount || 0).toFixed(0)}
              </span>
            </div>
          </div>

          {/* Reason Selection */}
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-2">
              Select Cancellation Reason
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {QUICK_REASONS.map((r) => {
                const isSelected = selectedReason === r && !customReason;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setSelectedReason(r);
                      setCustomReason('');
                    }}
                    className={`px-2.5 py-1 text-xs rounded-lg font-medium transition-colors border ${
                      isSelected
                        ? 'bg-primary text-primary-foreground border-primary font-semibold'
                        : 'bg-muted/60 text-foreground border-border hover:bg-muted'
                    }`}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
            <input
              type="text"
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
              placeholder="Or enter custom reason..."
              disabled={isSubmitting}
              className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 text-xs flex gap-2 items-start">
            <span className="font-bold shrink-0">•</span>
            <span>
              The table seat will be released immediately. The order amount will not be counted in today's sales revenue.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 p-4 border-t border-border bg-muted/20">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="px-4 py-2 text-xs font-semibold rounded-xl border border-border hover:bg-muted text-foreground transition-colors disabled:opacity-50"
          >
            Keep Order
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isSubmitting}
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-rose-600 hover:bg-rose-700 text-white shadow-sm flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Cancelling...
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                Confirm & Cancel
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
