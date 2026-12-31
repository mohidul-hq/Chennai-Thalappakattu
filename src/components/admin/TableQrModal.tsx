'use client';

import { useState, useEffect } from 'react';
import {
  QrCode,
  X,
  Printer,
  Download,
  ExternalLink,
  Check,
  Copy,
  Utensils,
  Share2,
  LayoutGrid,
  FileImage,
  MessageCircle,
  Eye,
  Loader2,
} from 'lucide-react';
import QRCode from 'qrcode';

interface TableQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  tableCount?: number;
  restaurantName?: string;
}

interface TableQrItem {
  tableNum: number;
  formattedTable: string;
  url: string;
  qrDataUrl: string;
  posterUrl: string;
}

export default function TableQrModal({
  isOpen,
  onClose,
  tableCount = 10,
  restaurantName = 'Hotel POS',
}: TableQrModalProps) {
  const [tableQrs, setTableQrs] = useState<TableQrItem[]>([]);
  const [selectedTable, setSelectedTable] = useState<number | 'all'>('all');
  const [viewMode, setViewMode] = useState<'standee' | 'compact'>('standee');
  const [copiedTableUrl, setCopiedTableUrl] = useState<number | null>(null);
  const [copiedImageTable, setCopiedImageTable] = useState<number | null>(null);
  const [isDownloadingAll, setIsDownloadingAll] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<{ current: number; total: number } | null>(null);
  const [previewItem, setPreviewItem] = useState<TableQrItem | null>(null);
  const [origin, setOrigin] = useState<string>('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !origin) return;

    const count = Math.max(1, tableCount || 10);
    const generateAll = async () => {
      let signedTokens: Record<number, string> = {};
      try {
        const tokenRes = await fetch(`/api/admin/table-qr-tokens?count=${count}`, { cache: 'no-store' });
        if (tokenRes.ok) {
          const tokenData = await tokenRes.json();
          if (tokenData?.tokens && typeof tokenData.tokens === 'object') {
            signedTokens = tokenData.tokens;
          }
        }
      } catch (err) {
        console.warn('Could not load signed table QR tokens:', err);
      }

      const list: TableQrItem[] = [];
      for (let i = 1; i <= count; i++) {
        const formatted = i < 10 ? `0${i}` : `${i}`;
        const qrParam = signedTokens[i] ? `&qr=${encodeURIComponent(signedTokens[i])}` : '';
        const url = `${origin}/menu?table=${i}${qrParam}`;
        try {
          const qrDataUrl = await QRCode.toDataURL(url, {
            width: 440,
            margin: 1,
            errorCorrectionLevel: 'H',
            color: { dark: '#0f172a', light: '#ffffff' },
          });

          // API route that serves the Sharp-composited 1024x1536 standee poster
          const posterUrl = `/api/admin/table-qr-poster?table=${i}`;

          list.push({
            tableNum: i,
            formattedTable: formatted,
            url,
            qrDataUrl,
            posterUrl,
          });
        } catch (err) {
          console.error(`Error generating QR for table ${i}:`, err);
        }
      }
      setTableQrs(list);
    };

    generateAll();
  }, [isOpen, origin, tableCount]);

  if (!isOpen) return null;

  // Print all cards or posters
  const handlePrintAll = () => {
    window.print();
  };

  // Download a single high-res standee poster
  const handleDownloadPoster = (item: TableQrItem) => {
    const a = document.createElement('a');
    a.href = `/api/admin/table-qr-poster?table=${item.tableNum}&download=1`;
    a.download = `${restaurantName.replace(/\s+/g, '_')}_Table_${item.formattedTable}_Standee_Poster.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  // Download standard square QR code
  const handleDownloadQrOnly = (item: TableQrItem) => {
    const a = document.createElement('a');
    a.href = item.qrDataUrl;
    a.download = `${restaurantName.replace(/\s+/g, '_')}_Table_${item.formattedTable}_QR.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  // Bulk download all posters sequentially
  const handleDownloadAllPosters = async () => {
    if (isDownloadingAll || tableQrs.length === 0) return;
    setIsDownloadingAll(true);
    setDownloadProgress({ current: 0, total: tableQrs.length });

    for (let i = 0; i < tableQrs.length; i++) {
      const item = tableQrs[i];
      setDownloadProgress({ current: i + 1, total: tableQrs.length });

      const a = document.createElement('a');
      a.href = `/api/admin/table-qr-poster?table=${item.tableNum}&download=1`;
      a.download = `${restaurantName.replace(/\s+/g, '_')}_Table_${item.formattedTable}_Standee_Poster.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();

      // Small pause between downloads to prevent browser pop-up suppression
      await new Promise((resolve) => setTimeout(resolve, 350));
    }

    setTimeout(() => {
      setIsDownloadingAll(false);
      setDownloadProgress(null);
    }, 1000);
  };

  // Copy raw image directly into system clipboard (instant Ctrl+V in WhatsApp Web, Telegram, Slack, etc.)
  const handleCopyPosterImage = async (item: TableQrItem) => {
    try {
      const res = await fetch(`/api/admin/table-qr-poster?table=${item.tableNum}`);
      const blob = await res.blob();

      if (navigator.clipboard && typeof (window as any).ClipboardItem !== 'undefined') {
        const itemObj = new (window as any).ClipboardItem({ 'image/png': blob });
        await navigator.clipboard.write([itemObj]);
        setCopiedImageTable(item.tableNum);
        setTimeout(() => setCopiedImageTable(null), 2500);
      } else {
        // Fallback: copy table ordering URL
        await navigator.clipboard.writeText(item.url);
        setCopiedTableUrl(item.tableNum);
        setTimeout(() => setCopiedTableUrl(null), 2000);
      }
    } catch (err) {
      console.warn('Direct image clipboard copy failed:', err);
      // Fallback: copy link
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(item.url);
        setCopiedTableUrl(item.tableNum);
        setTimeout(() => setCopiedTableUrl(null), 2000);
      }
    }
  };

  // Share / Send without paper: native share with attached PNG or WhatsApp fallback
  const handleSharePoster = async (item: TableQrItem) => {
    try {
      const res = await fetch(`/api/admin/table-qr-poster?table=${item.tableNum}`);
      const blob = await res.blob();
      const filename = `Table_${item.formattedTable}_Scan_To_Order.png`;
      const file = new File([blob], filename, { type: 'image/png' });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `${restaurantName} - Table ${item.formattedTable} QR Standee`,
          text: `Scan to Order for Table ${item.formattedTable} at ${restaurantName}: ${item.url}`,
          files: [file],
        });
        return;
      }
    } catch (err) {
      console.log('Native file share skipped or cancelled:', err);
    }

    // Direct WhatsApp share fallback with download link and menu ordering link
    const posterDownloadUrl = `${origin}/api/admin/table-qr-poster?table=${item.tableNum}&download=1`;
    const message =
      `*${restaurantName} - Table ${item.formattedTable}*\n\n` +
      `*Scan to Order Customer Link:*\n${item.url}\n\n` +
      `*Download Printable Standee Poster (HD):*\n${posterDownloadUrl}`;

    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`, '_blank');
  };

  // Copy URL text
  const handleCopyUrl = (item: TableQrItem) => {
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(item.url);
      setCopiedTableUrl(item.tableNum);
      setTimeout(() => setCopiedTableUrl(null), 2000);
    }
  };

  const displayedList =
    selectedTable === 'all'
      ? tableQrs
      : tableQrs.filter((t) => t.tableNum === selectedTable);

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-y-auto">
      {/* Print-specific style for Standee Posters and standard cards */}
      <style>{`
        @media print {
          @page {
            size: auto;
            margin: 10mm;
          }
          body * {
            visibility: hidden;
          }
          #printable-table-qr-area, #printable-table-qr-area * {
            visibility: visible;
          }
          #printable-table-qr-area {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            background: #ffffff !important;
            color: #000000 !important;
            padding: 0 !important;
            margin: 0 !important;
          }
          .no-print {
            display: none !important;
          }
          .table-standee-print-card {
            page-break-after: always;
            break-after: page;
            page-break-inside: avoid;
            break-inside: avoid;
            display: flex !important;
            flex-direction: column !important;
            align-items: center !important;
            justify-content: center !important;
            margin: 0 auto !important;
            padding: 0 !important;
            max-width: 100% !important;
            box-shadow: none !important;
            border: none !important;
            background: transparent !important;
          }
          .table-standee-print-card img {
            max-height: 94vh !important;
            max-width: 100% !important;
            object-fit: contain !important;
            border-radius: 8px !important;
          }
          .table-compact-print-card {
            page-break-inside: avoid;
            break-inside: avoid;
            border: 2px solid #000000 !important;
            background: #ffffff !important;
            color: #000000 !important;
            margin-bottom: 24px;
            padding: 16px;
          }
        }
      `}</style>

      <div className="bg-card border border-border rounded-2xl w-full max-w-5xl shadow-2xl flex flex-col max-h-[94vh] overflow-hidden">
        {/* Modal Top Bar */}
        <div className="p-4 sm:p-5 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-muted/20 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-red-600/10 text-red-600 dark:text-red-400 border border-red-500/20 shrink-0">
              <QrCode className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-semibold text-base sm:text-lg text-foreground flex items-center gap-2">
                  Table QR & Quick Service Standee
                </h2>
                <span className="text-[11px] bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20 px-2 py-0.5 rounded-full font-bold">
                  {tableQrs.length} Tables
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Official Scan to Order template with auto-embedded QR & Table Number — ready to print, download, or send on WhatsApp.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
            {/* Download All Button */}
            <button
              onClick={handleDownloadAllPosters}
              disabled={isDownloadingAll || tableQrs.length === 0}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              title="Download all table posters in sequence"
            >
              {isDownloadingAll ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    Saving {downloadProgress?.current}/{downloadProgress?.total}...
                  </span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>Download All Posters</span>
                </>
              )}
            </button>

            {/* Print All Button */}
            <button
              onClick={handlePrintAll}
              className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
              title="Print table standee cards"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Print Standees</span>
            </button>

            <button
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-muted text-muted-foreground transition-colors cursor-pointer"
              title="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Controls Bar: View Toggle + Table Filter Pills */}
        <div className="px-4 py-2.5 border-b border-border bg-background flex flex-col md:flex-row md:items-center justify-between gap-3 shrink-0">
          {/* View Mode Toggle */}
          <div className="flex items-center gap-1.5 bg-muted/40 p-1 rounded-xl border border-border w-fit">
            <button
              type="button"
              onClick={() => setViewMode('standee')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'standee'
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <FileImage className="w-3.5 h-3.5" />
              <span>Standee Posters</span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode('compact')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'compact'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Compact Badges</span>
            </button>
          </div>

          {/* Table Filter Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
            <span className="text-[11px] font-semibold text-muted-foreground whitespace-nowrap">Filter:</span>
            <button
              onClick={() => setSelectedTable('all')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                selectedTable === 'all'
                  ? 'bg-foreground text-background shadow-xs'
                  : 'bg-muted/40 hover:bg-muted text-muted-foreground'
              }`}
            >
              All Tables ({tableQrs.length})
            </button>
            {tableQrs.map((t) => (
              <button
                key={t.tableNum}
                onClick={() => setSelectedTable(t.tableNum)}
                className={`px-2 py-1 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                  selectedTable === t.tableNum
                    ? 'bg-red-600 text-white shadow-xs'
                    : 'bg-muted/40 hover:bg-muted text-muted-foreground'
                }`}
              >
                T-{t.formattedTable}
              </button>
            ))}
          </div>
        </div>

        {/* Content Area: Grid of Posters or Badges */}
        <div id="printable-table-qr-area" className="p-4 sm:p-6 overflow-y-auto flex-1 bg-muted/10">
          {viewMode === 'standee' ? (
            /* STANDEE POSTER VIEW */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {displayedList.map((item) => (
                <div
                  key={item.tableNum}
                  className="table-standee-print-card bg-card border border-border/80 rounded-2xl p-4 flex flex-col shadow-sm hover:shadow-md hover:border-red-500/40 transition-all relative group"
                >
                  {/* Card Header */}
                  <div className="no-print flex items-center justify-between mb-3 pb-2 border-b border-border/60">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-red-600 dark:text-red-400 bg-red-500/10 px-2 py-0.5 rounded-md border border-red-500/20">
                        Table {item.formattedTable}
                      </span>
                      <span className="text-[11px] font-semibold text-muted-foreground truncate max-w-[130px]">
                        {restaurantName}
                      </span>
                    </div>

                    <button
                      onClick={() => setPreviewItem(item)}
                      className="text-[11px] font-bold text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors cursor-pointer"
                      title="Inspect fullsize standee poster"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Zoom</span>
                    </button>
                  </div>

                  {/* Poster Image Preview */}
                  <div
                    onClick={() => setPreviewItem(item)}
                    className="relative cursor-pointer overflow-hidden rounded-xl border border-border/60 bg-muted/30 shadow-inner group/img aspect-[2/3] flex items-center justify-center"
                  >
                    <img
                      src={item.posterUrl}
                      alt={`Table ${item.formattedTable} Standee Poster`}
                      loading="lazy"
                      className="w-full h-full object-contain transition-transform duration-300 group-hover/img:scale-[1.02]"
                    />
                    <div className="no-print absolute inset-0 bg-black/40 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center gap-2">
                      <span className="px-3 py-1.5 rounded-xl bg-white text-black font-bold text-xs flex items-center gap-1 shadow-lg">
                        <Eye className="w-3.5 h-3.5" /> View High-Res
                      </span>
                    </div>
                  </div>

                  {/* Action Toolbar */}
                  <div className="no-print mt-3.5 pt-3 border-t border-border/60 flex flex-col gap-2">
                    {/* Primary Row: Download + Share */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => handleDownloadPoster(item)}
                        className="py-2 px-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                        title="Download 1024x1536 High-Res PNG poster for printing"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download HD</span>
                      </button>

                      <button
                        onClick={() => handleSharePoster(item)}
                        className="py-2 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                        title="Send via WhatsApp or native share without printing paper"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Send / Share</span>
                      </button>
                    </div>

                    {/* Secondary Row: Copy Image to Clipboard + Copy URL */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => handleCopyPosterImage(item)}
                        className="py-1.5 px-2 rounded-lg bg-muted hover:bg-muted/80 text-[11px] font-bold text-foreground flex items-center justify-center gap-1 transition-colors cursor-pointer"
                        title="Copy image directly to clipboard for pasting into WhatsApp Web or Telegram"
                      >
                        {copiedImageTable === item.tableNum ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span className="text-emerald-600">Copied PNG!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy Image</span>
                          </>
                        )}
                      </button>

                      <button
                        onClick={() => handleCopyUrl(item)}
                        className="py-1.5 px-2 rounded-lg bg-muted hover:bg-muted/80 text-[11px] font-bold text-muted-foreground hover:text-foreground flex items-center justify-center gap-1 transition-colors cursor-pointer"
                        title="Copy customer menu link"
                      >
                        {copiedTableUrl === item.tableNum ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span className="text-emerald-600">URL Copied</span>
                          </>
                        ) : (
                          <>
                            <Utensils className="w-3 h-3" />
                            <span>Copy Link</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Direct ordering link preview */}
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground font-mono pt-1">
                      <span className="truncate max-w-[210px]">{item.url}</span>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-0.5"
                        title="Open customer order page in new tab"
                      >
                        <span>Test</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            /* COMPACT QR BADGE VIEW */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {displayedList.map((item) => (
                <div
                  key={item.tableNum}
                  className="table-compact-print-card bg-background border border-border rounded-2xl p-4 sm:p-5 flex flex-col items-center text-center shadow-xs hover:border-blue-500/50 transition-all relative group"
                >
                  <div className="text-xs font-medium text-muted-foreground">
                    {restaurantName}
                  </div>
                  <div className="text-xl font-semibold text-foreground mt-0.5 mb-2">
                    Table {item.formattedTable}
                  </div>

                  {/* Scannable Square QR Code */}
                  <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs mb-3">
                    <img
                      src={item.qrDataUrl}
                      alt={`Table ${item.formattedTable} QR`}
                      className="w-40 h-40 object-contain"
                    />
                  </div>

                  <div className="flex items-center gap-1 text-[11px] font-bold text-blue-600 dark:text-blue-400 mb-1">
                    <Utensils className="w-3.5 h-3.5" />
                    <span>Scan Camera to Order</span>
                  </div>
                  <div className="text-[10px] text-muted-foreground font-mono truncate max-w-[220px]">
                    {item.url}
                  </div>

                  {/* Actions Toolbar */}
                  <div className="no-print mt-3 pt-3 border-t border-border/60 w-full flex items-center justify-between gap-1.5">
                    <button
                      onClick={() => handleCopyUrl(item)}
                      className="flex-1 py-1.5 px-2 rounded-lg bg-muted hover:bg-muted/80 text-[11px] font-bold text-foreground flex items-center justify-center gap-1 transition-colors cursor-pointer"
                      title="Copy table link to clipboard"
                    >
                      {copiedTableUrl === item.tableNum ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span className="text-emerald-600">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy URL</span>
                        </>
                      )}
                    </button>

                    <button
                      onClick={() => handleDownloadQrOnly(item)}
                      className="flex-1 py-1.5 px-2 rounded-lg bg-blue-600/10 hover:bg-blue-600/20 text-[11px] font-bold text-blue-600 dark:text-blue-400 flex items-center justify-center gap-1 transition-colors cursor-pointer"
                      title="Download square QR image"
                    >
                      <Download className="w-3 h-3" />
                      <span>QR PNG</span>
                    </button>

                    <button
                      onClick={() => handleDownloadPoster(item)}
                      className="flex-1 py-1.5 px-2 rounded-lg bg-red-600/10 hover:bg-red-600/20 text-[11px] font-bold text-red-600 dark:text-red-400 flex items-center justify-center gap-1 transition-colors cursor-pointer"
                      title="Download full standee poster"
                    >
                      <FileImage className="w-3 h-3" />
                      <span>Standee</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Modal Footer Banner */}
        <div className="p-3 sm:p-4 border-t border-border bg-muted/20 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block shrink-0"></span>
            <span>
              Direct ordering domain: <strong className="text-foreground">{origin}</strong>
              <span className="hidden sm:inline"> — Standee posters render in 1024×1536 Ultra-HD</span>
            </span>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-foreground text-background font-bold text-xs hover:opacity-90 transition-opacity cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>

      {/* Lightbox / Zoom Preview Modal */}
      {previewItem && (
        <div
          onClick={() => setPreviewItem(null)}
          className="fixed inset-0 z-60 bg-black/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-border rounded-2xl max-w-xl w-full p-4 flex flex-col shadow-2xl relative max-h-[96vh] overflow-hidden"
          >
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-red-600 bg-red-500/10 px-2 py-0.5 rounded-md border border-red-500/20">
                  Table {previewItem.formattedTable}
                </span>
                <span className="text-xs font-bold text-foreground">
                  High-Resolution Quick Service Standee
                </span>
              </div>
              <button
                onClick={() => setPreviewItem(null)}
                className="p-1 rounded-lg hover:bg-muted text-muted-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-3 flex-1 overflow-y-auto flex items-center justify-center">
              <img
                src={previewItem.posterUrl}
                alt={`Table ${previewItem.formattedTable} Poster Full`}
                className="max-h-[68vh] w-auto object-contain rounded-xl shadow-lg border border-border"
              />
            </div>

            <div className="pt-3 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-2.5">
              <div className="text-[11px] text-muted-foreground font-mono">
                {previewItem.url}
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  onClick={() => handleCopyPosterImage(previewItem)}
                  className="flex-1 sm:flex-none px-3 py-2 rounded-xl bg-muted hover:bg-muted/80 text-foreground font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedImageTable === previewItem.tableNum ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Image</span>
                    </>
                  )}
                </button>

                <button
                  onClick={() => handleSharePoster(previewItem)}
                  className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Send / WhatsApp</span>
                </button>

                <button
                  onClick={() => handleDownloadPoster(previewItem)}
                  className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download HD</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
