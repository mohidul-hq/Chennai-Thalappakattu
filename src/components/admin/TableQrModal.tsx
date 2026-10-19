'use client';

import { useState, useEffect } from 'react';
import { QrCode, X, Printer, Download, ExternalLink, Check, Copy, Utensils } from 'lucide-react';
import QRCode from 'qrcode';

interface TableQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  tableCount?: number;
  restaurantName?: string;
}

interface TableQrItem {
  tableNum: number;
  url: string;
  dataUrl: string;
}

export default function TableQrModal({
  isOpen,
  onClose,
  tableCount = 10,
  restaurantName = 'Hotel POS',
}: TableQrModalProps) {
  const [tableQrs, setTableQrs] = useState<TableQrItem[]>([]);
  const [selectedTable, setSelectedTable] = useState<number | 'all'>('all');
  const [copiedTable, setCopiedTable] = useState<number | null>(null);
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
      const list: TableQrItem[] = [];
      for (let i = 1; i <= count; i++) {
        const url = `${origin}/menu?table=${i}`;
        try {
          const dataUrl = await QRCode.toDataURL(url, {
            width: 320,
            margin: 1,
            errorCorrectionLevel: 'H',
            color: { dark: '#0a0a0a', light: '#ffffff' },
          });
          list.push({ tableNum: i, url, dataUrl });
        } catch {
          // ignore error
        }
      }
      setTableQrs(list);
    };

    generateAll();
  }, [isOpen, origin, tableCount]);

  if (!isOpen) return null;

  const handlePrintAll = () => {
    window.print();
  };

  const handleDownloadSingle = (item: TableQrItem) => {
    const a = document.createElement('a');
    a.href = item.dataUrl;
    a.download = `${restaurantName.replace(/\s+/g, '_')}_Table_${item.tableNum}_QR.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleCopyUrl = (item: TableQrItem) => {
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(item.url);
      setCopiedTable(item.tableNum);
      setTimeout(() => setCopiedTable(null), 2000);
    }
  };

  const displayedList =
    selectedTable === 'all'
      ? tableQrs
      : tableQrs.filter(t => t.tableNum === selectedTable);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      {/* Print-specific style to cleanly print table cards */}
      <style>{`
        @media print {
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
          }
          .no-print {
            display: none !important;
          }
          .table-qr-card {
            page-break-inside: avoid;
            break-inside: avoid;
            border: 2px solid #000000 !important;
            background: #ffffff !important;
            color: #000000 !important;
            margin-bottom: 20px;
          }
          .table-qr-card * {
            color: #000000 !important;
          }
        }
      `}</style>

      <div className="bg-card border border-border rounded-2xl w-full max-w-4xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-border flex items-center justify-between bg-muted/20 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-600/10 text-blue-600 dark:text-blue-400">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-base sm:text-lg flex items-center gap-2">
                Table QR Codes Generator
                <span className="text-xs bg-muted px-2 py-0.5 rounded-full text-muted-foreground font-semibold">
                  {tableQrs.length} Tables
                </span>
              </h2>
              <p className="text-xs text-muted-foreground">
                Customers scan these with their phone camera to view the menu & order for their table.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handlePrintAll}
              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors"
              title="Print table standee cards"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Print Cards</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="px-4 py-2.5 border-b border-border bg-background flex items-center justify-between gap-2 overflow-x-auto shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">Show:</span>
            <button
              onClick={() => setSelectedTable('all')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                selectedTable === 'all'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'bg-muted/50 hover:bg-muted text-muted-foreground'
              }`}
            >
              All Tables ({tableQrs.length})
            </button>
            {tableQrs.map(t => (
              <button
                key={t.tableNum}
                onClick={() => setSelectedTable(t.tableNum)}
                className={`px-2 py-1 rounded-lg text-xs font-bold transition-all ${
                  selectedTable === t.tableNum
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-muted/40 hover:bg-muted text-muted-foreground'
                }`}
              >
                T-{t.tableNum}
              </button>
            ))}
          </div>
        </div>

        {/* QR Cards Grid (Scrollable) */}
        <div id="printable-table-qr-area" className="p-4 sm:p-6 overflow-y-auto flex-1 bg-muted/10">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {displayedList.map(item => (
              <div
                key={item.tableNum}
                className="table-qr-card bg-background border border-border rounded-2xl p-4 sm:p-5 flex flex-col items-center text-center shadow-xs hover:border-blue-500/50 transition-all relative group"
              >
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground">
                  {restaurantName}
                </div>
                <div className="text-2xl font-black text-foreground mt-0.5 mb-2">
                  TABLE {item.tableNum}
                </div>

                {/* Scannable QR Code */}
                <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs mb-3">
                  <img
                    src={item.dataUrl}
                    alt={`Table ${item.tableNum} QR`}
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
                    className="flex-1 py-1 px-2 rounded-lg bg-muted hover:bg-muted/80 text-[11px] font-bold text-foreground flex items-center justify-center gap-1 transition-colors"
                    title="Copy table link to clipboard"
                  >
                    {copiedTable === item.tableNum ? (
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
                    onClick={() => handleDownloadSingle(item)}
                    className="flex-1 py-1 px-2 rounded-lg bg-blue-600/10 hover:bg-blue-600/20 text-[11px] font-bold text-blue-600 dark:text-blue-400 flex items-center justify-center gap-1 transition-colors"
                    title="Download high-res PNG for printing"
                  >
                    <Download className="w-3 h-3" />
                    <span>Download</span>
                  </button>

                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1 rounded-lg bg-muted hover:bg-muted/80 text-muted-foreground transition-colors"
                    title="Test open table menu"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 sm:p-4 border-t border-border bg-muted/20 flex flex-col sm:flex-row items-center justify-between gap-2 shrink-0 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse"></span>
            <span>QR URLs sync automatically to this local IP / domain: <strong className="text-foreground">{origin}</strong></span>
          </div>
          <button
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-1.5 rounded-xl bg-muted hover:bg-muted/80 text-foreground font-bold text-xs transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
