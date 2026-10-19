'use client';

import { useState, useEffect } from 'react';
import {
  X,
  FileSpreadsheet,
  Download,
  Printer,
  RotateCcw,
  Clock,
  Calendar,
  IndianRupee,
  Receipt,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Banknote,
  QrCode,
} from 'lucide-react';
import { get7DayZReports, resetDailyShift } from '@/app/actions';
import { type DailyReportSummary } from '@/lib/reports';
import { PrinterService } from '@/lib/printer/PrinterService';

interface ZReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  restaurantName?: string;
  onShiftReset?: () => void;
  onToast?: (type: 'info' | 'success' | 'error', message: string) => void;
}

export default function ZReportModal({
  isOpen,
  onClose,
  restaurantName = 'Hotel POS',
  onShiftReset,
  onToast,
}: ZReportModalProps) {
  const [reports, setReports] = useState<DailyReportSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isResetting, setIsResetting] = useState(false);
  const [showConfirmReset, setShowConfirmReset] = useState(false);
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const [isPrintingDate, setIsPrintingDate] = useState<string | null>(null);

  const fetchReports = async () => {
    setIsLoading(true);
    try {
      const data = await get7DayZReports();
      setReports(data);
      if (data.length > 0 && !expandedDate) {
        setExpandedDate(data[0].dateKey);
      }
    } catch (err: any) {
      onToast?.('error', 'Failed to load 7-day Z-Reports: ' + err.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchReports();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleManualReset = async () => {
    setIsResetting(true);
    setShowConfirmReset(false);
    try {
      const res = await resetDailyShift();
      if (res.success) {
        onToast?.('success', 'Shift closed and archived to daily reports! Operational counters reset.');
        onShiftReset?.();
        await fetchReports();
      }
    } catch (err: any) {
      onToast?.('error', 'Failed to reset shift: ' + err.message);
    } finally {
      setIsResetting(false);
    }
  };

  const handlePrintReport = async (report: DailyReportSummary) => {
    setIsPrintingDate(report.dateKey);
    onToast?.('info', `Printing Z-Report for ${report.formattedDate}...`);
    try {
      const summaryPayload = {
        date: report.formattedDate,
        dateKey: report.dateKey,
        totalOrders: report.totalOrders,
        dineInOrders: report.dineInOrders,
        takeawayOrders: report.takeawayOrders,
        completedOrders: report.completedOrders,
        cancelledOrders: report.cancelledOrders,
        totalRevenue: report.totalRevenue,
        cashRevenue: report.cashRevenue,
        upiRevenue: report.upiRevenue,
        cardRevenue: report.cardRevenue,
        totalDiscount: report.totalDiscount,
        totalTax: report.totalTax,
        topSellingItems: report.itemsSold.slice(0, 10).map((it) => ({
          name: it.name,
          quantity: it.quantity,
          amount: it.totalAmount,
        })),
      };

      const res = await PrinterService.printZReport(summaryPayload, restaurantName);
      if (res.success) {
        onToast?.('success', `Z-Report printed for ${report.formattedDate}`);
      } else {
        onToast?.('error', res.message || 'Thermal print failed');
      }
    } catch (err: any) {
      onToast?.('error', 'Print error: ' + err.message);
    } finally {
      setIsPrintingDate(null);
    }
  };

  const todayReport = reports[0];
  const total7DayRevenue = reports.reduce((acc, r) => acc + (r.totalRevenue || 0), 0);
  const total7DayOrders = reports.reduce((acc, r) => acc + (r.totalOrders || 0), 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-background/80 backdrop-blur-md animate-[fadeIn_0.2s_ease-out]">
      <div className="w-full max-w-[800px] max-h-[92vh] bg-card border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        
        {/* Header */}
        <div className="px-5 py-4 border-b border-border flex items-center justify-between bg-muted/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight text-foreground flex items-center gap-2">
                <span>Z-Reports & Daily Shift Audit</span>
                <span className="text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary px-2 py-0.5 rounded-full border border-primary/20">
                  Last 7 Days
                </span>
              </h2>
              <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
                <Clock className="w-3.5 h-3.5" />
                <span>Auto-rolls at <strong>2:00 AM nightly</strong> • Stored permanently in server DB</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Bar */}
        <div className="px-5 py-3 border-b border-border/70 bg-background flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <a
              href="/api/admin/reports/download?date=7days"
              download
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all active:scale-95 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download 7-Day Audit (.CSV)</span>
            </a>

            <button
              onClick={() => setShowConfirmReset(true)}
              disabled={isResetting}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-muted hover:bg-muted/80 text-foreground border border-border rounded-xl text-xs font-semibold transition-all active:scale-95 cursor-pointer"
              title="Manually close day shift and roll to new day"
            >
              <RotateCcw className={`w-3.5 h-3.5 text-amber-500 ${isResetting ? 'animate-spin' : ''}`} />
              <span>Reset & Close Shift Now</span>
            </button>
          </div>

          <div className="text-right text-xs">
            <span className="text-muted-foreground">7-Day Total: </span>
            <strong className="text-foreground text-sm font-bold">₹{total7DayRevenue.toLocaleString('en-IN')}</strong>
            <span className="text-muted-foreground font-mono text-[11px] ml-1">({total7DayOrders} orders)</span>
          </div>
        </div>

        {/* Confirmation Modal Overlay */}
        {showConfirmReset && (
          <div className="p-4 bg-amber-500/10 border-b border-amber-500/20 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
              <div className="text-xs">
                <strong className="text-foreground block">Are you sure you want to close and reset today's shift?</strong>
                <span className="text-muted-foreground">
                  Today's totals will be permanently archived into daily reports, and the operational dashboard will start fresh for the next shift.
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setShowConfirmReset(false)}
                className="px-3 py-1.5 rounded-lg border border-border text-xs font-semibold hover:bg-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleManualReset}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                Yes, Reset Now
              </button>
            </div>
          </div>
        )}

        {/* Scrollable List of Last 7 Days */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-muted-foreground">
              <div className="w-8 h-8 border-3 border-primary/20 border-t-primary rounded-full animate-spin" />
              <span className="text-xs">Generating 7-day financial audit...</span>
            </div>
          ) : reports.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground text-xs">
              No historical reports found yet.
            </div>
          ) : (
            reports.map((report, idx) => {
              const isToday = idx === 0;
              const isExpanded = expandedDate === report.dateKey;

              return (
                <div
                  key={report.dateKey}
                  className={`border rounded-xl overflow-hidden transition-all ${
                    isToday
                      ? 'border-emerald-500/40 bg-emerald-50/20 dark:bg-emerald-950/10'
                      : 'border-border bg-card'
                  }`}
                >
                  {/* Row Header */}
                  <div
                    onClick={() => setExpandedDate(isExpanded ? null : report.dateKey)}
                    className="p-3.5 flex items-center justify-between gap-3 cursor-pointer select-none hover:bg-muted/40 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex flex-col text-left">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-foreground">{report.formattedDate}</span>
                          {isToday && (
                            <span className="text-[10px] font-extrabold uppercase tracking-wider bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 px-2 py-0.2 rounded-full">
                              Live Shift
                            </span>
                          )}
                          {report.isAutoClosed && (
                            <span className="text-[10px] text-muted-foreground font-mono">
                              2:00 AM Auto-Closed
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                          {report.totalOrders} Orders ({report.dineInOrders} Dine-in, {report.takeawayOrders} Takeaway)
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      {/* Financial Badges */}
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-extrabold text-sm text-foreground">
                          ₹{report.totalRevenue.toLocaleString('en-IN')}
                        </span>
                        <div className="hidden sm:flex items-center gap-1.5 text-[11px]">
                          <span className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded font-mono inline-flex items-center gap-1">
                            <Banknote className="w-3 h-3" /> ₹{report.cashRevenue}
                          </span>
                          <span className="bg-blue-500/15 text-blue-700 dark:text-blue-400 border border-blue-500/30 px-2 py-0.5 rounded font-mono inline-flex items-center gap-1">
                            <QrCode className="w-3 h-3" /> ₹{report.upiRevenue}
                          </span>
                        </div>
                      </div>

                      {/* Expand Chevron */}
                      <div className="p-1 text-muted-foreground">
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </div>
                    </div>
                  </div>

                  {/* Expanded Details */}
                  {isExpanded && (
                    <div className="p-4 border-t border-border/70 bg-muted/10 space-y-4 text-xs">
                      {/* Metrics Grid */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div className="p-2.5 bg-background rounded-lg border border-border">
                          <span className="text-muted-foreground text-[11px] block">Cash Collected</span>
                          <strong className="text-foreground text-sm font-bold">₹{report.cashRevenue.toFixed(2)}</strong>
                        </div>
                        <div className="p-2.5 bg-background rounded-lg border border-border">
                          <span className="text-muted-foreground text-[11px] block">UPI / QR Payment</span>
                          <strong className="text-foreground text-sm font-bold">₹{report.upiRevenue.toFixed(2)}</strong>
                        </div>
                        <div className="p-2.5 bg-background rounded-lg border border-border">
                          <span className="text-muted-foreground text-[11px] block">Card Payment</span>
                          <strong className="text-foreground text-sm font-bold">₹{report.cardRevenue.toFixed(2)}</strong>
                        </div>
                        <div className="p-2.5 bg-background rounded-lg border border-border">
                          <span className="text-muted-foreground text-[11px] block">Taxes & Discounts</span>
                          <span className="text-foreground font-medium block">
                            Tax: ₹{report.totalTax.toFixed(2)} | Disc: ₹{report.totalDiscount.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {/* Items Sold */}
                      {report.itemsSold.length > 0 && (
                        <div>
                          <span className="font-bold text-[11px] uppercase tracking-wider text-muted-foreground block mb-1.5">
                            Items Sold Breakdown
                          </span>
                          <div className="max-h-36 overflow-y-auto rounded-lg border border-border bg-background divide-y divide-border/60">
                            {report.itemsSold.map((it, idx) => (
                              <div key={idx} className="px-3 py-1.5 flex justify-between items-center text-xs">
                                <span className="flex items-center gap-2">
                                  <span className="font-mono text-muted-foreground">{it.quantity}x</span>
                                  <span className="font-medium">{it.name}</span>
                                </span>
                                <span className="font-bold text-foreground">₹{it.totalAmount}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Row Actions */}
                      <div className="flex items-center justify-end gap-2 pt-1 border-t border-border/50">
                        <a
                          href={`/api/admin/reports/download?date=${report.dateKey}`}
                          download
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Export Day CSV</span>
                        </a>

                        <button
                          onClick={() => handlePrintReport(report)}
                          disabled={isPrintingDate === report.dateKey}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Printer className={`w-3.5 h-3.5 text-blue-600 ${isPrintingDate === report.dateKey ? 'animate-spin' : ''}`} />
                          <span>Print Thermal Z-Report</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-border bg-muted/20 flex items-center justify-between text-xs text-muted-foreground">
          <span>File Location: <code className="bg-muted px-1.5 py-0.5 rounded font-mono text-[11px]">daily_reports.json</code></span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-primary text-primary-foreground font-bold hover:opacity-90 cursor-pointer"
          >
            Done
          </button>
        </div>

      </div>
    </div>
  );
}
