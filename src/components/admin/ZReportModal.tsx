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
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Banknote,
  QrCode,
  CreditCard,
  FileText,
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
  restaurantName = 'Chennai Thalappakattu',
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

  const total7DayRevenue = reports.reduce((acc, r) => acc + (r.totalRevenue || 0), 0);
  const total7DayOrders = reports.reduce((acc, r) => acc + (r.totalOrders || 0), 0);
  const total7DayCash = reports.reduce((acc, r) => acc + (r.cashRevenue || 0), 0);
  const total7DayUPI = reports.reduce((acc, r) => acc + (r.upiRevenue || 0), 0);
  const total7DayCard = reports.reduce((acc, r) => acc + (r.cardRevenue || 0), 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs font-sans">
      <div className="w-full max-w-5xl max-h-[92vh] bg-white dark:bg-[#131b2e] border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header (60% Dark Slate & Navy Theme) */}
        <div className="px-6 py-4 bg-[#0b132b] text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#c59b27] text-slate-950 flex items-center justify-center font-bold shadow-xs">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-white">
                  Z-Reports &amp; Daily Shift Audit
                </h2>
                <span className="text-[10px] font-bold uppercase tracking-wider bg-[#c59b27]/20 text-[#c59b27] border border-[#c59b27]/40 px-2 py-0.5 rounded-md">
                  7-Day Cycle
                </span>
              </div>
              <p className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
                <Clock className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  {restaurantName} &bull; Auto-rolls daily at 2:00 AM &bull; Archived permanently
                </span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            title="Close (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Top Summary KPI Cards (30% Clean Grey/White Cards with 10% Muted Gold) */}
        <div className="p-4 sm:p-5 bg-slate-50 dark:bg-slate-900/40 border-b border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white dark:bg-[#18233a] p-3 rounded-lg border border-slate-200 dark:border-slate-800 shadow-xs">
            <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider block">
              7-Day Net Revenue
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono text-[#c59b27] mt-1 block">
              ₹{Math.round(total7DayRevenue).toLocaleString('en-IN')}
            </span>
            <span className="text-[10px] text-slate-400 mt-0.5 block">Across all shifts</span>
          </div>

          <div className="bg-white dark:bg-[#18233a] p-3 rounded-lg border border-slate-200 dark:border-slate-800 shadow-xs">
            <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider block">
              Audited Orders
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono text-slate-900 dark:text-slate-100 mt-1 block">
              {total7DayOrders}
            </span>
            <span className="text-[10px] text-slate-400 mt-0.5 block">Completed &amp; Settled</span>
          </div>

          <div className="bg-white dark:bg-[#18233a] p-3 rounded-lg border border-slate-200 dark:border-slate-800 shadow-xs">
            <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider block">
              Cash vs UPI Split
            </span>
            <div className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 mt-1">
              ₹{Math.round(total7DayCash).toLocaleString('en-IN')}{' '}
              <span className="text-xs text-slate-400 font-normal">/</span>{' '}
              ₹{Math.round(total7DayUPI).toLocaleString('en-IN')}
            </div>
            <span className="text-[10px] text-slate-400 mt-0.5 block">Cash / UPI Total</span>
          </div>

          <div className="bg-white dark:bg-[#18233a] p-3 rounded-lg border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between">
            <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider block">
              Card Terminal Total
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono text-slate-900 dark:text-slate-100 mt-1 block">
              ₹{Math.round(total7DayCard).toLocaleString('en-IN')}
            </span>
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium block">
              Reconciled
            </span>
          </div>
        </div>

        {/* Global Action Bar with Triggers */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2e] flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <a
              href="/api/admin/reports/download?date=7days"
              download
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 rounded-lg text-xs font-bold shadow-xs transition-all active:scale-95 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download 7-Day Audit (.CSV)</span>
            </a>

            <button
              onClick={() => setShowConfirmReset(true)}
              disabled={isResetting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold transition-all active:scale-95 cursor-pointer"
              title="Manually close day shift and roll to new day"
            >
              <RotateCcw className={`w-3.5 h-3.5 text-amber-500 ${isResetting ? 'animate-spin' : ''}`} />
              <span>Reset &amp; Close Shift Now</span>
            </button>
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400">
            Click any row to expand dish-level item sales breakdown
          </div>
        </div>

        {/* Shift Reset Confirmation Banner */}
        {showConfirmReset && (
          <div className="p-4 bg-amber-500/10 border-b border-amber-500/30 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
              <div className="text-xs">
                <strong className="text-slate-900 dark:text-slate-100 block">
                  Close and archive current daily shift?
                </strong>
                <span className="text-slate-600 dark:text-slate-400">
                  Current shift totals will be permanently archived into daily reports, and operational counters will reset fresh for the next shift.
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setShowConfirmReset(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleManualReset}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                Yes, Close Shift
              </button>
            </div>
          </div>
        )}

        {/* Clean Enterprise Data Table */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {isLoading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-400">
              <div className="w-8 h-8 border-2 border-[#c59b27]/30 border-t-[#c59b27] rounded-full animate-spin" />
              <span className="text-xs font-medium">Loading shift audit data...</span>
            </div>
          ) : reports.length === 0 ? (
            <div className="py-16 text-center text-slate-400 text-xs">
              No historical reports found yet.
            </div>
          ) : (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-[#18233a] shadow-xs">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[#0b132b] text-white border-b border-slate-800 font-semibold uppercase text-[11px] tracking-wider">
                    <th className="py-3 px-3.5">Date &amp; Shift</th>
                    <th className="py-3 px-3">Orders</th>
                    <th className="py-3 px-3">Gross Sales</th>
                    <th className="py-3 px-3">Cash</th>
                    <th className="py-3 px-3">UPI</th>
                    <th className="py-3 px-3">Card</th>
                    <th className="py-3 px-3">GST Tax</th>
                    <th className="py-3 px-3 text-right">Download &amp; Print</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                  {reports.map((report, idx) => {
                    const isToday = idx === 0;
                    const isExpanded = expandedDate === report.dateKey;

                    return (
                      <tr
                        key={report.dateKey}
                        className={`transition-colors ${
                          isToday
                            ? 'bg-amber-500/[0.04] dark:bg-[#c59b27]/[0.05]'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-3 px-3.5 font-medium">
                          <button
                            type="button"
                            onClick={() => setExpandedDate(isExpanded ? null : report.dateKey)}
                            className="flex items-center gap-2 text-left cursor-pointer group"
                          >
                            <span className="font-bold text-slate-900 dark:text-slate-100 group-hover:text-[#c59b27]">
                              {report.formattedDate}
                            </span>
                            {isToday && (
                              <span className="text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 px-1.5 py-0.2 rounded">
                                Active Shift
                              </span>
                            )}
                            {report.isAutoClosed && (
                              <span className="text-[10px] text-slate-400 font-mono">
                                (Auto)
                              </span>
                            )}
                            <div className="text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-200">
                              {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </div>
                          </button>
                        </td>
                        <td className="py-3 px-3 text-slate-700 dark:text-slate-300 font-mono">
                          <span className="font-bold">{report.totalOrders}</span>
                          <span className="text-[10px] text-slate-400 block">
                            {report.dineInOrders} Dine &bull; {report.takeawayOrders} Take
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-slate-900 dark:text-slate-100">
                          ₹{Math.round(report.totalRevenue).toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-700 dark:text-slate-300">
                          ₹{Math.round(report.cashRevenue).toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-700 dark:text-slate-300">
                          ₹{Math.round(report.upiRevenue).toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-700 dark:text-slate-300">
                          ₹{Math.round(report.cardRevenue).toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-600 dark:text-slate-400">
                          ₹{Math.round(report.totalTax).toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {/* Clear Download Trigger */}
                            <a
                              href={`/api/admin/reports/download?date=${report.dateKey}`}
                              download
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                              title="Download Daily CSV Trigger"
                            >
                              <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            </a>

                            {/* Clear Print Trigger */}
                            <button
                              onClick={() => handlePrintReport(report)}
                              disabled={isPrintingDate === report.dateKey}
                              className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-semibold transition-colors cursor-pointer"
                              title="Print Thermal Z-Report Slip"
                            >
                              <Printer className={`w-3.5 h-3.5 text-[#c59b27] ${isPrintingDate === report.dateKey ? 'animate-spin' : ''}`} />
                              <span>Print Slip</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {/* Sub-table / Expanded details for selected date */}
              {expandedDate && (() => {
                const selectedReport = reports.find((r) => r.dateKey === expandedDate);
                if (!selectedReport) return null;
                return (
                  <div className="p-4 bg-slate-50 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200 dark:border-slate-800">
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-[#c59b27]" />
                        <span>Item-Level Sales Breakdown &bull; {selectedReport.formattedDate}</span>
                      </span>
                      <span className="text-[11px] text-slate-500 font-mono">
                        {selectedReport.itemsSold.length} unique dishes sold
                      </span>
                    </div>

                    {selectedReport.itemsSold.length === 0 ? (
                      <p className="text-xs text-slate-400 italic">No dish sales recorded for this shift.</p>
                    ) : (
                      <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2e]">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 text-[11px]">
                              <th className="py-1.5 px-3">Item Name</th>
                              <th className="py-1.5 px-3 text-center">Qty Sold</th>
                              <th className="py-1.5 px-3 text-right">Total Revenue</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {selectedReport.itemsSold.map((it, idx) => (
                              <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                <td className="py-1.5 px-3 font-medium text-slate-800 dark:text-slate-200">{it.name}</td>
                                <td className="py-1.5 px-3 text-center font-mono font-bold text-slate-700 dark:text-slate-300">{it.quantity}</td>
                                <td className="py-1.5 px-3 text-right font-mono font-bold text-slate-900 dark:text-slate-100">₹{it.totalAmount}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b132b] flex items-center justify-between text-xs text-slate-500">
          <span>FlowPOS 3.0 &bull; Daily Shift Audit Log</span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 font-bold cursor-pointer transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
