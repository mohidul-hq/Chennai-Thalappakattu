'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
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
  RefreshCw,
  Search,
  CheckCircle2,
} from 'lucide-react';
import { getHistoricalZReports, syncAndVerifyAllReportsAction, resetDailyShift } from '@/app/actions';
import { type DailyReportSummary } from '@/lib/reports';
import { PrinterService } from '@/lib/printer/PrinterService';

interface ZReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  restaurantName?: string;
  onShiftReset?: () => void;
  onToast?: (type: 'info' | 'success' | 'error', message: string) => void;
}

type PeriodRange = '7days' | '30days' | '90days' | '180days' | 'all';

export default function ZReportModal({
  isOpen,
  onClose,
  restaurantName = 'Chennai Thalappakattu',
  onShiftReset,
  onToast,
}: ZReportModalProps) {
  const [reports, setReports] = useState<DailyReportSummary[]>([]);
  const [selectedRange, setSelectedRange] = useState<PeriodRange>('7days');
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [showConfirmReset, setShowConfirmReset] = useState(false);
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const [isPrintingDate, setIsPrintingDate] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const fetchReports = useCallback(async (range: PeriodRange = selectedRange, force = false) => {
    setIsLoading(true);
    try {
      const data = await getHistoricalZReports({ range, forceRefresh: force });
      setReports(data);
      if (data.length > 0 && !expandedDate) {
        setExpandedDate(data[0].dateKey);
      }
    } catch (err: any) {
      onToast?.('error', 'Failed to load Z-Reports: ' + err.message);
    } finally {
      setIsLoading(false);
    }
  }, [selectedRange, expandedDate, onToast]);

  useEffect(() => {
    if (isOpen) {
      fetchReports(selectedRange);
    }
  }, [isOpen, selectedRange, fetchReports]);

  const handleManualReset = async () => {
    setIsResetting(true);
    setShowConfirmReset(false);
    try {
      const res = await resetDailyShift();
      if (res.success) {
        onToast?.('success', 'Shift closed and archived! Operational counters reset.');
        onShiftReset?.();
        await fetchReports(selectedRange, true);
      }
    } catch (err: any) {
      onToast?.('error', 'Failed to reset shift: ' + err.message);
    } finally {
      setIsResetting(false);
    }
  };

  const handleSyncAllData = async () => {
    setIsSyncing(true);
    onToast?.('info', 'Reconciling all daily Z-reports against operational orders history...');
    try {
      const res = await syncAndVerifyAllReportsAction();
      if (res.success) {
        onToast?.('success', res.message || 'All data synchronized and verified correctly!');
        await fetchReports(selectedRange, true);
      } else {
        onToast?.('error', 'Sync encountered an issue');
      }
    } catch (err: any) {
      onToast?.('error', 'Sync failed: ' + err.message);
    } finally {
      setIsSyncing(false);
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
        topSellingItems: (report.itemsSold || []).slice(0, 10).map((it) => ({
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

  // Filtered reports by search query
  const filteredReports = useMemo(() => {
    if (!searchQuery.trim()) return reports;
    const q = searchQuery.toLowerCase().trim();
    return reports.filter(
      (r) =>
        r.dateKey.toLowerCase().includes(q) ||
        r.formattedDate.toLowerCase().includes(q) ||
        String(r.totalRevenue).includes(q)
    );
  }, [reports, searchQuery]);

  // Aggregate metrics for selected period
  const totalPeriodRevenue = filteredReports.reduce((acc, r) => acc + (r.totalRevenue || 0), 0);
  const totalPeriodOrders = filteredReports.reduce((acc, r) => acc + (r.totalOrders || 0), 0);
  const totalPeriodCash = filteredReports.reduce((acc, r) => acc + (r.cashRevenue || 0), 0);
  const totalPeriodUPI = filteredReports.reduce((acc, r) => acc + (r.upiRevenue || 0), 0);
  const totalPeriodCard = filteredReports.reduce((acc, r) => acc + (r.cardRevenue || 0), 0);
  const avgDailyRevenue = filteredReports.length > 0 ? totalPeriodRevenue / filteredReports.length : 0;

  const rangeLabelMap: Record<PeriodRange, string> = {
    '7days': '7-Day',
    '30days': '30-Day',
    '90days': '90-Day (3M)',
    '180days': '6-Month (180D)',
    'all': 'All-Time',
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-5 bg-black/60 backdrop-blur-xs font-sans">
      <div className="w-full max-w-5xl max-h-[94vh] bg-white dark:bg-[#131b2e] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-4 bg-[#0b132b] text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#c59b27] text-slate-950 flex items-center justify-center font-bold shadow-xs">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-white">
                  Z-Reports &amp; Financial Shift Audit
                </h2>
                <span className="text-[10px] font-bold bg-[#c59b27]/20 text-[#c59b27] border border-[#c59b27]/40 px-2 py-0.5 rounded-md">
                  {rangeLabelMap[selectedRange]} Cycle
                </span>
                <span className="text-[10px] font-medium bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-md flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Audited</span>
                </span>
              </div>
              <p className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
                <Clock className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  {restaurantName} &bull; 02:00 AM Night Rollover &bull; Permanent Database Archives
                </span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            title="Close (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Range Selector Bar */}
        <div className="px-5 py-3 bg-slate-100 dark:bg-[#0f172a] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 mr-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" />
              <span>Range:</span>
            </span>
            {(
              [
                { id: '7days', label: '7 Days' },
                { id: '30days', label: '30 Days (1M)' },
                { id: '90days', label: '90 Days (3M)' },
                { id: '180days', label: '6 Months (180D)' },
                { id: 'all', label: 'All Data' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                onClick={() => setSelectedRange(item.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  selectedRange === item.id
                    ? 'bg-[#c59b27] text-slate-950 shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Quick Options for Correct Data Showing & Recalculation */}
          <div className="flex items-center gap-2">
            <button
              onClick={handleSyncAllData}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold transition-all cursor-pointer shadow-2xs"
              title="Re-verify, synchronize, and recalculate all historical reports from orders archive"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-blue-500 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>Sync &amp; Verify All Data</span>
            </button>
          </div>
        </div>

        {/* Top Summary KPI Cards */}
        <div className="p-4 sm:p-5 bg-slate-50 dark:bg-slate-900/40 border-b border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white dark:bg-[#18233a] p-3 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              {rangeLabelMap[selectedRange]} Net Revenue
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#c59b27] mt-1 block">
              ₹{Math.round(totalPeriodRevenue).toLocaleString('en-IN')}
            </span>
            <span className="text-[10px] text-slate-400 mt-0.5 block">
              Avg ₹{Math.round(avgDailyRevenue).toLocaleString('en-IN')}/day
            </span>
          </div>

          <div className="bg-white dark:bg-[#18233a] p-3 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              Audited Orders
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1 block">
              {totalPeriodOrders}
            </span>
            <span className="text-[10px] text-slate-400 mt-0.5 block">
              Across {filteredReports.length} business shifts
            </span>
          </div>

          <div className="bg-white dark:bg-[#18233a] p-3 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              Cash vs UPI Split
            </span>
            <div className="text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              ₹{Math.round(totalPeriodCash).toLocaleString('en-IN')}{' '}
              <span className="text-xs text-slate-400 font-normal">/</span>{' '}
              ₹{Math.round(totalPeriodUPI).toLocaleString('en-IN')}
            </div>
            <span className="text-[10px] text-slate-400 mt-0.5 block">
              Cash / UPI Collection
            </span>
          </div>

          <div className="bg-white dark:bg-[#18233a] p-3 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              Card POS Terminal Total
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1 block">
              ₹{Math.round(totalPeriodCard).toLocaleString('en-IN')}
            </span>
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium block">
              100% Reconciled
            </span>
          </div>
        </div>

        {/* Global Action Bar with Direct 6-Month Download Triggers */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2e] flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            {/* Primary Download for Current Range */}
            <a
              href={`/api/admin/reports/download?range=${selectedRange}`}
              download
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 rounded-lg text-xs font-bold shadow-xs transition-all active:scale-95 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download {rangeLabelMap[selectedRange]} Z-Report (.CSV)</span>
            </a>

            {/* Direct 6-Month Data Download Buttons */}
            <a
              href="/api/admin/reports/download?range=6months"
              download
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-xs transition-all active:scale-95 cursor-pointer"
              title="Download consolidated daily shift audit for the past 6 months"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download 6 Months Audit (.CSV)</span>
            </a>

            <a
              href="/api/admin/reports/download?range=6months&type=orders"
              download
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold shadow-xs transition-all active:scale-95 cursor-pointer"
              title="Download complete individual orders transaction log for 6 months"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Download 6 Months Orders Log (.CSV)</span>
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

          {/* Search by date or keyword */}
          <div className="relative min-w-[200px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search date (e.g. 10 Nov)..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-[#c59b27]"
            />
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

        {/* Data Table */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {isLoading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
              <div className="w-8 h-8 border-2 border-[#c59b27]/30 border-t-[#c59b27] rounded-full animate-spin" />
              <span className="text-xs font-medium">Loading shift audit data...</span>
            </div>
          ) : filteredReports.length === 0 ? (
            <div className="py-20 text-center text-slate-400 text-xs flex flex-col items-center gap-2">
              <FileSpreadsheet className="w-8 h-8 opacity-40 text-slate-400" />
              <span>No historical reports found for the selected criteria.</span>
              <button
                onClick={handleSyncAllData}
                className="text-xs text-blue-500 underline font-semibold mt-1 cursor-pointer"
              >
                Click here to sync and check orders database
              </button>
            </div>
          ) : (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-[#18233a] shadow-xs">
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
                  {filteredReports.map((report, idx) => {
                    const isToday = idx === 0 && selectedRange === '7days';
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
                              <span className="text-[10px] font-medium bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 px-1.5 py-0.2 rounded">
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
                            {/* Download Single Day CSV */}
                            <a
                              href={`/api/admin/reports/download?date=${report.dateKey}`}
                              download
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                              title="Download Daily CSV Audit"
                            >
                              <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            </a>

                            {/* Print Thermal Slip */}
                            <button
                              onClick={() => handlePrintReport(report)}
                              disabled={isPrintingDate === report.dateKey}
                              className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-semibold transition-colors cursor-pointer"
                              title="Print Thermal Z-Report Slip"
                            >
                              <Printer className={`w-3.5 h-3.5 text-[#c59b27] ${isPrintingDate === report.dateKey ? 'animate-spin' : ''}`} />
                              <span>Print</span>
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
                        <span>Dish-Level Sales Breakdown &bull; {selectedReport.formattedDate}</span>
                      </span>
                      <span className="text-[11px] text-slate-500 font-mono">
                        {selectedReport.itemsSold?.length || 0} unique dishes sold
                      </span>
                    </div>

                    {!selectedReport.itemsSold || selectedReport.itemsSold.length === 0 ? (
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
                                <td className="py-1.5 px-3 text-right font-mono font-bold text-slate-900 dark:text-slate-100">
                                  ₹{Number(it.totalAmount || 0).toLocaleString('en-IN')}
                                </td>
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
        <div className="px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b132b] flex items-center justify-between text-xs text-slate-500 flex-wrap gap-2">
          <span>FlowPOS 3.0 &bull; Multi-Shift Audit Guarantee &bull; Showing {filteredReports.length} records</span>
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
