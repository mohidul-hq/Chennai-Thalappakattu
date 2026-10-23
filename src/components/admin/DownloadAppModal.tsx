'use client';

import { useState } from 'react';
import {
  X,
  Download,
  Lock,
  Unlock,
  CheckCircle2,
  AlertCircle,
  Monitor,
  ShieldCheck,
  Server,
  Printer,
  Sparkles,
  Eye,
  EyeOff,
  Clock,
} from 'lucide-react';
import { verifyMaintenancePassword } from '@/app/actions';

interface DownloadAppModalProps {
  isOpen: boolean;
  onClose: () => void;
  restaurantName?: string;
}

export default function DownloadAppModal({
  isOpen,
  onClose,
  restaurantName = 'FlowPOS',
}: DownloadAppModalProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);

  if (!isOpen) return null;

  const handleDownload = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!password.trim()) {
      setError('Please enter the maintenance password');
      return;
    }

    setIsVerifying(true);
    setError('');

    try {
      const res = await verifyMaintenancePassword(password.trim());
      if (!res.success) {
        setError(res.error || 'Invalid maintenance password. Access denied.');
        setIsVerifying(false);
        return;
      }

      setIsSuccess(true);

      // Trigger download with verified token
      const downloadUrl = `/api/download-app?token=${encodeURIComponent(password.trim())}&v=${Date.now()}`;
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = 'FlowPOS.exe';
      document.body.appendChild(link);
      link.click();
      link.remove();

      setTimeout(() => {
        setIsVerifying(false);
      }, 1000);
    } catch (err: any) {
      setError(err?.message || 'Download request failed. Please check network.');
      setIsVerifying(false);
    }
  };

  const handleClose = () => {
    setPassword('');
    setError('');
    setIsSuccess(false);
    setIsVerifying(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        className="bg-card text-card-foreground border border-border w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-border flex items-center justify-between bg-muted/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shadow-xs">
              <Monitor className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-foreground">Download FlowPOS Desktop</h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  Win 10 &amp; 11
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Official single .exe application with silent thermal printing
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 flex flex-col gap-5">
          {/* Feature Highlights Banner */}
          <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 dark:bg-slate-900/60 p-3 rounded-xl border border-border/70">
            <div className="flex items-center gap-2 text-foreground font-medium">
              <ShieldCheck className="w-4 h-4 text-blue-500 shrink-0" />
              <span>Publisher: <strong>FlowPOS</strong></span>
            </div>
            <div className="flex items-center gap-2 text-foreground font-medium">
              <Printer className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>Silent Thermal Printing</span>
            </div>
            <div className="flex items-center gap-2 text-foreground font-medium">
              <Server className="w-4 h-4 text-indigo-500 shrink-0" />
              <span>Server Config on Startup</span>
            </div>
            <div className="flex items-center gap-2 text-foreground font-medium">
              <Clock className="w-4 h-4 text-amber-500 shrink-0" />
              <span>Early Fast Connection</span>
            </div>
          </div>

          {!isSuccess ? (
            <form onSubmit={handleDownload} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-500" />
                    Enter Maintenance Password
                  </span>
                  <span className="text-[10px] text-muted-foreground font-normal">
                    Required for client security
                  </span>
                </label>

                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError('');
                    }}
                    placeholder="Enter maintenance password..."
                    autoFocus
                    className="w-full bg-background border border-border rounded-xl px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 cursor-pointer"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-600 dark:text-rose-400 text-xs font-medium flex items-center gap-2 animate-in fade-in duration-150">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2.5 rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isVerifying || !password.trim()}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold shadow-md hover:shadow-lg transition-all cursor-pointer"
                >
                  {isVerifying ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>Verifying...</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      <span>Download FlowPOS (.exe)</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col gap-4 py-2 text-center animate-in zoom-in-95 duration-200">
              <div className="w-12 h-12 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-foreground">Download Initiated!</h4>
                <p className="text-xs text-muted-foreground mt-1">
                  <strong>FlowPOS.exe</strong> is downloading. Save it to any Windows 10 or 11 computer.
                </p>
              </div>

              <div className="text-left text-[11px] bg-muted/40 p-3.5 rounded-xl border border-border/80 flex flex-col gap-1.5 text-muted-foreground">
                <p className="font-semibold text-foreground">Quick Setup Tips:</p>
                <p>1. Double-click <code>FlowPOS.exe</code> to run.</p>
                <p>2. On startup, you will have time to set the Server URL or connect early.</p>
                <p>3. Application &amp; Publisher metadata will display <strong>FlowPOS</strong>.</p>
              </div>

              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  onClick={handleClose}
                  className="px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-all cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
