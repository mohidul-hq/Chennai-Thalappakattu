'use client';

import { useState } from 'react';
import {
  X,
  CreditCard,
  Banknote,
  QrCode,
  ArrowRightLeft,
  Edit3,
  Check,
  Printer,
  Users,
  AlertCircle,
  Coins,
} from 'lucide-react';
import { PaymentMethod } from '@/lib/printer/types';

export type ActionModalType = 'settle' | 'transfer' | 'rename' | null;

interface MultiClientActionModalProps {
  isOpen: boolean;
  type: ActionModalType;
  onClose: () => void;
  // Context data
  tableNumber: string;
  tableCount?: number;
  orders: any[]; // one order if single client, multiple if settling entire table
  title?: string;
  // Action callbacks
  onSettle?: (
    orderIds: string[],
    paymentMode: PaymentMethod,
    splitData?: { cashAmount?: number; upiAmount?: number; cardAmount?: number },
    shouldPrint?: boolean
  ) => Promise<void>;
  onTransfer?: (orderId: string, targetTable: string) => Promise<void>;
  onRename?: (orderId: string, newName: string) => Promise<void>;
}

export default function MultiClientActionModal({
  isOpen,
  type,
  onClose,
  tableNumber,
  tableCount = 10,
  orders = [],
  title,
  onSettle,
  onTransfer,
  onRename,
}: MultiClientActionModalProps) {
  const [paymentMode, setPaymentMode] = useState<PaymentMethod>('Cash');
  const [splitCash, setSplitCash] = useState<string>('');
  const [splitUpi, setSplitUpi] = useState<string>('');
  const [shouldPrint, setShouldPrint] = useState<boolean>(true);

  const cleanCurrent = String(tableNumber || '').trim().replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '');
  const displayTable = cleanCurrent ? ('T' + cleanCurrent) : String(tableNumber || '');

  // Transfer state
  const [targetTable, setTargetTable] = useState<string>(cleanCurrent === '1' ? '2' : '1');

  // Rename state
  const primaryOrder = orders[0] || null;
  const [newName, setNewName] = useState<string>(primaryOrder?.customerName || '');

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  if (!isOpen || !type) return null;

  const totalAmount = orders.reduce((acc, o) => acc + (Number(o?.totalAmount) || 0), 0);
  const isMulti = orders.length > 1;

  // Handle Settle submission
  const handleSettleSubmit = async () => {
    setErrorMsg('');
    if (orders.length === 0) {
      setErrorMsg('No orders selected to settle.');
      return;
    }

    let splitData: { cashAmount?: number; upiAmount?: number; cardAmount?: number } | undefined = undefined;
    if (paymentMode === 'Split') {
      const cash = Number(splitCash || 0);
      const upi = Number(splitUpi || 0);
      if (Math.abs((cash + upi) - totalAmount) > 1) {
        setErrorMsg(`Split amounts (Cash ₹${cash} + UPI ₹${upi} = ₹${cash + upi}) must equal total ₹${totalAmount}`);
        return;
      }
      splitData = { cashAmount: cash, upiAmount: upi };
    }

    setIsSubmitting(true);
    try {
      const ids = orders.map(o => o.id);
      await onSettle?.(ids, paymentMode, splitData, shouldPrint);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to settle orders');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Transfer submission
  const handleTransferSubmit = async () => {
    setErrorMsg('');
    if (!primaryOrder) {
      setErrorMsg('No order selected to transfer.');
      return;
    }
    if (targetTable === tableNumber) {
      setErrorMsg(`Order is already at Table ${tableNumber}. Please choose a different table.`);
      return;
    }

    setIsSubmitting(true);
    try {
      await onTransfer?.(primaryOrder.id, targetTable);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to transfer table');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Rename submission
  const handleRenameSubmit = async () => {
    setErrorMsg('');
    if (!primaryOrder) {
      setErrorMsg('No order selected to rename.');
      return;
    }
    if (!newName.trim()) {
      setErrorMsg('Please enter a valid client or seat name.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onRename?.(primaryOrder.id, newName.trim());
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to rename client');
    } finally {
      setIsSubmitting(false);
    }
  };

  const tablesList = Array.from({ length: Math.max(10, tableCount) }, (_, i) => String(i + 1));

  return (
    <div className="fixed inset-0 z-60 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-card border border-border rounded-3xl max-w-md w-full shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-border flex items-center justify-between bg-muted/30">
          <div className="flex items-center gap-2.5">
            <div className={`p-2 rounded-xl text-white ${
              type === 'settle'
                ? 'bg-emerald-600'
                : type === 'transfer'
                ? 'bg-blue-600'
                : 'bg-purple-600'
            }`}>
              {type === 'settle' && <Banknote className="w-5 h-5" />}
              {type === 'transfer' && <ArrowRightLeft className="w-5 h-5" />}
              {type === 'rename' && <Edit3 className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="font-black text-foreground text-base">
                {title || (
                  type === 'settle'
                    ? isMulti
                      ? `Settle Entire Table ${tableNumber} Together`
                      : `Settle Client Bill (Table ${tableNumber})`
                    : type === 'transfer'
                    ? `Transfer Client to Another Table`
                    : `Rename Client / Seat`
                )}
              </h3>
              <p className="text-xs text-muted-foreground">
                Table {tableNumber} {isMulti ? `• ${orders.length} Clients` : `• ${primaryOrder?.customerName || 'Client'}`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* MODE: SETTLE */}
          {type === 'settle' && (
            <div className="space-y-4">
              {/* Bills Summary */}
              <div className="bg-muted/40 rounded-2xl p-3 border border-border space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
                  <span>{isMulti ? 'Client Breakdown:' : 'Order Summary:'}</span>
                  <span>Grand Total</span>
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {orders.map((o, idx) => (
                    <div key={o.id} className="flex items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-foreground truncate max-w-[130px]">
                          {o.customerName || `Client ${idx + 1}`}
                        </span>
                        <span className="font-mono text-[10px] text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 px-1 py-0.5 rounded border border-indigo-200 dark:border-indigo-800">
                          {o.id}
                        </span>
                        {o.invoiceNo && (
                          <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-1 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                            #{o.invoiceNo}
                          </span>
                        )}
                      </div>
                      <span className="font-mono font-bold text-foreground shrink-0">₹{o.totalAmount}</span>
                    </div>
                  ))}
                </div>
                <div className="border-t border-border pt-2 flex items-center justify-between">
                  <span className="font-black text-sm text-foreground">Total to Settle:</span>
                  <span className="font-mono font-black text-lg text-emerald-600 dark:text-emerald-400">
                    ₹{totalAmount}
                  </span>
                </div>
              </div>

              {/* Payment Mode Selector */}
              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-2">
                  Select Settlement Payment Mode:
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {(['Cash', 'UPI', 'Card', 'Split'] as PaymentMethod[]).map(mode => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setPaymentMode(mode)}
                      className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex flex-col items-center gap-1 ${
                        paymentMode === mode
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs ring-2 ring-blue-300 dark:ring-blue-800'
                          : 'bg-card hover:bg-muted text-foreground border-border'
                      }`}
                    >
                      {mode === 'Cash' && <Banknote className="w-4 h-4" />}
                      {mode === 'UPI' && <QrCode className="w-4 h-4" />}
                      {mode === 'Card' && <CreditCard className="w-4 h-4" />}
                      {mode === 'Split' && <Coins className="w-4 h-4" />}
                      <span>{mode}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Split inputs if Split selected */}
              {paymentMode === 'Split' && (
                <div className="p-3 rounded-2xl bg-muted/50 border border-border space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] font-bold text-muted-foreground block mb-1">Cash (₹)</label>
                      <input
                        type="number"
                        value={splitCash}
                        onChange={e => setSplitCash(e.target.value)}
                        placeholder="0"
                        className="w-full bg-background border border-border rounded-xl px-2.5 py-1.5 text-xs font-bold focus:outline-hidden focus:ring-1 focus:ring-blue-500 font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-muted-foreground block mb-1">UPI (₹)</label>
                      <input
                        type="number"
                        value={splitUpi}
                        onChange={e => setSplitUpi(e.target.value)}
                        placeholder="0"
                        className="w-full bg-background border border-border rounded-xl px-2.5 py-1.5 text-xs font-bold focus:outline-hidden focus:ring-1 focus:ring-blue-500 font-mono"
                      />
                    </div>
                  </div>
                  <div className="text-[11px] text-muted-foreground flex justify-between">
                    <span>Allocated: ₹{Number(splitCash || 0) + Number(splitUpi || 0)}</span>
                    <span className={Number(splitCash || 0) + Number(splitUpi || 0) === totalAmount ? 'text-emerald-600 font-bold' : 'text-rose-500 font-bold'}>
                      Remaining: ₹{totalAmount - (Number(splitCash || 0) + Number(splitUpi || 0))}
                    </span>
                  </div>
                </div>
              )}

              {/* Print Receipt checkbox */}
              <label className="flex items-center gap-2 text-xs font-bold text-foreground cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={shouldPrint}
                  onChange={e => setShouldPrint(e.target.checked)}
                  className="rounded border-border text-blue-600 focus:ring-blue-500 w-4 h-4"
                />
                <Printer className="w-3.5 h-3.5 text-muted-foreground" />
                <span>Print receipt upon settlement</span>
              </label>

              {/* Action Buttons */}
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl text-xs font-bold hover:bg-muted text-muted-foreground transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSettleSubmit}
                  disabled={isSubmitting}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black transition-all shadow-md active:scale-95 cursor-pointer flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{isSubmitting ? 'Settling...' : `Confirm & Settle ₹${totalAmount}`}</span>
                </button>
              </div>
            </div>
          )}

          {/* MODE: TRANSFER */}
          {type === 'transfer' && (
            <div className="space-y-4">
              <p className="text-xs text-muted-foreground">
                Move <strong>{primaryOrder?.customerName || 'this client'}</strong> (Order: {primaryOrder?.id}) from <strong>{displayTable}</strong> to:
              </p>

              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-2">
                  Select Destination Table:
                </label>
                <div className="grid grid-cols-5 gap-2 max-h-48 overflow-y-auto p-1">
                  {tablesList.map(t => {
                    const isCurrent = t === cleanCurrent;
                    const isSelected = targetTable === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={isCurrent}
                        onClick={() => setTargetTable(t)}
                        className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex flex-col items-center ${
                          isCurrent
                            ? 'opacity-40 cursor-not-allowed bg-muted border-border text-muted-foreground'
                            : isSelected
                            ? 'bg-blue-600 text-white border-blue-600 ring-2 ring-blue-300 dark:ring-blue-800'
                            : 'bg-card hover:bg-muted text-foreground border-border'
                        }`}
                      >
                        <span>T{t}</span>
                        {isCurrent && <span className="text-[9px]">(Current)</span>}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl text-xs font-bold hover:bg-muted text-muted-foreground transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleTransferSubmit}
                  disabled={isSubmitting || targetTable === cleanCurrent}
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black transition-all shadow-md active:scale-95 cursor-pointer flex items-center gap-1.5"
                >
                  <ArrowRightLeft className="w-4 h-4" />
                  <span>{isSubmitting ? 'Transferring...' : `Move to Table ${targetTable}`}</span>
                </button>
              </div>
            </div>
          )}

          {/* MODE: RENAME */}
          {type === 'rename' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-1.5">
                  Client / Seat Name:
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  placeholder="e.g. Rahul, Seat 2, Window Side, Family"
                  className="w-full bg-background border border-border rounded-xl px-3 py-2 text-sm font-bold text-foreground focus:outline-hidden focus:ring-2 focus:ring-purple-500"
                  autoFocus
                />
              </div>

              {/* Quick Preset Buttons */}
              <div>
                <span className="text-[11px] font-bold text-muted-foreground block mb-1">Quick Presets:</span>
                <div className="flex flex-wrap gap-1.5">
                  {['Seat 1', 'Seat 2', 'Seat 3', 'Seat 4', 'Family', 'Guest A', 'Guest B'].map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setNewName(preset)}
                      className="px-2.5 py-1 bg-muted hover:bg-muted/80 text-foreground border border-border rounded-lg text-xs font-medium cursor-pointer transition-colors"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl text-xs font-bold hover:bg-muted text-muted-foreground transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleRenameSubmit}
                  disabled={isSubmitting || !newName.trim()}
                  className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black transition-all shadow-md active:scale-95 cursor-pointer flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{isSubmitting ? 'Updating...' : 'Save Name'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
