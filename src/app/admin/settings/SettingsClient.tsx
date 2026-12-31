'use client';

import { useState, useEffect } from 'react';
import { Save, Gift, Store, MapPin, Users, User, UserCheck, X, Phone, FileText, FileSpreadsheet, Printer, QrCode, Receipt, Download, Lock, Unlock, CheckCircle2, AlertCircle, Laptop, Terminal, Keyboard, ChefHat, Flame, Building2, Zap, ArrowRight, RefreshCw, Sliders, Database, HardDrive, ShieldCheck, Clock, Share2, Cloud, Shield } from 'lucide-react';
import { updateSettings, uploadImage, toggleMaintenanceMode, getInstalledWindowsPrinters, verifyMaintenancePassword, getDatabaseMetricsAction, triggerDatabaseRetentionAction, resetInvoiceSequence } from '@/app/actions';
import { saveStoredPrinterConfig, getStoredPrinterConfig } from '@/lib/printer/printerStorage';
import { AUTO_BILL_TIMING_OPTIONS } from '@/lib/printer/types';
import { PrinterService } from '@/lib/printer/PrinterService';
import TableQrModal from '@/components/admin/TableQrModal';
import { OfflineStorage } from '@/lib/offline/offlineStorage';
import {
  checkElectronForUpdate,
  downloadElectronUpdate,
  installElectronUpdate,
  onElectronUpdateAvailable,
  onElectronUpdateDownloaded,
  onElectronDownloadProgress,
  onElectronUpdateChecking,
  onElectronUpdateError,
  onElectronUpdateInstalled,
  onElectronUpdateNotAvailable,
  getElectronAppVersion,
  isElectronDesktop,
} from '@/lib/electronSqlite';

export default function SettingsClient({ initialSettings }: { initialSettings: any }) {
  const [settings, setSettings] = useState(() => {
    if (initialSettings && Object.keys(initialSettings).length > 0) return initialSettings;
    const cached = OfflineStorage.getCachedSettings();
    return cached && Object.keys(cached).length > 0 ? cached : (initialSettings || {});
  });

  useEffect(() => {
    if (initialSettings && Object.keys(initialSettings).length > 0) {
      setSettings(initialSettings);
      OfflineStorage.cacheSettings(initialSettings);
    } else {
      const cached = OfflineStorage.getCachedSettings();
      if (cached && Object.keys(cached).length > 0) {
        setSettings(cached);
      }
    }
  }, [initialSettings]);
  const [isTableQrModalOpen, setIsTableQrModalOpen] = useState(false);
  const [activeSettingsTab, setActiveSettingsTab] = useState<'all' | 'profile' | 'pos' | 'printers' | 'desktop' | 'danger'>('all');

  // MongoDB Atlas 512MB & Retention State (Protected in Danger Zone)
  const [showDbPasswordPrompt, setShowDbPasswordPrompt] = useState<boolean>(false);
  const [dbPassword, setDbPassword] = useState<string>('');
  const [isDbUnlocked, setIsDbUnlocked] = useState<boolean>(false);
  const [dbUnlockError, setDbUnlockError] = useState<string>('');
  const [isVerifyingDbPass, setIsVerifyingDbPass] = useState<boolean>(false);
  const [dbMetrics, setDbMetrics] = useState<any>(null);
  const [isLoadingDbMetrics, setIsLoadingDbMetrics] = useState<boolean>(false);
  const [isPruningDb, setIsPruningDb] = useState<boolean>(false);
  const [pruneResultMsg, setPruneResultMsg] = useState<string>('');
  const [isResettingCounter, setIsResettingCounter] = useState<boolean>(false);
  const [counterResetMsg, setCounterResetMsg] = useState<string>('');

  const loadDbMetrics = async () => {
    setIsLoadingDbMetrics(true);
    try {
      const m = await getDatabaseMetricsAction();
      setDbMetrics(m);
    } catch (e) {
      console.error('Error fetching db metrics:', e);
    } finally {
      setIsLoadingDbMetrics(false);
    }
  };

  const handleUnlockDatabase = async () => {
    if (!dbPassword.trim()) {
      setDbUnlockError('Maintenance password is required');
      return;
    }
    setIsVerifyingDbPass(true);
    setDbUnlockError('');
    try {
      const res = await verifyMaintenancePassword(dbPassword.trim());
      if (res.success) {
        setIsDbUnlocked(true);
        setShowDbPasswordPrompt(false);
        setDbPassword('');
        loadDbMetrics();
      } else {
        setDbUnlockError(res.error || 'Invalid maintenance password');
      }
    } catch (err: any) {
      setDbUnlockError(err?.message || 'Verification failed');
    } finally {
      setIsVerifyingDbPass(false);
    }
  };

  const handleRunRetentionCheck = async () => {
    setIsPruningDb(true);
    setPruneResultMsg('');
    try {
      const res = await triggerDatabaseRetentionAction(true);
      setPruneResultMsg(res.message);
      if (res.spaceMetricsAfter) {
        setDbMetrics(res.spaceMetricsAfter);
      } else {
        await loadDbMetrics();
      }
    } catch (err: any) {
      setPruneResultMsg(err?.message || 'Error executing retention check');
    } finally {
      setIsPruningDb(false);
    }
  };

  const handleResetInvoiceCounter = async () => {
    if (!window.confirm('Are you sure you want to reset the invoice counter? The next customer bill generated will be INV-001.')) {
      return;
    }
    setIsResettingCounter(true);
    setCounterResetMsg('');
    try {
      const res = await resetInvoiceSequence(0);
      setCounterResetMsg(res.message);
      await loadDbMetrics();
    } catch (err: any) {
      setCounterResetMsg(err?.message || 'Failed to reset invoice counter');
    } finally {
      setIsResettingCounter(false);
    }
  };

  const [restaurantName, setRestaurantName] = useState(settings.restaurantName || '');
  const [address, setAddress] = useState(settings.address || '');
  const [phone, setPhone] = useState(settings.phone || '');
  const [mapUrl, setMapUrl] = useState(settings.mapUrl || '');
  const [gstin, setGstin] = useState(settings.gstin || '');
  const [fssai, setFssai] = useState(settings.fssai || '');
  const [openingOfferEnabled, setOpeningOfferEnabled] = useState<boolean>(settings.openingOfferEnabled ?? false);
  const [offerSaveFeedback, setOfferSaveFeedback] = useState<string>('');

  const handleToggleOpeningOffer = async (enabled: boolean) => {
    setOpeningOfferEnabled(enabled);
    try {
      await updateSettings({ openingOfferEnabled: enabled });
      setOfferSaveFeedback(enabled ? 'Offer activated!' : 'Offer turned off');
      setTimeout(() => setOfferSaveFeedback(''), 3000);
    } catch (err) {
      console.error('Failed to toggle opening offer:', err);
    }
  };
  const [printerPaperWidth, setPrinterPaperWidth] = useState<'58mm' | '80mm'>(settings.printer?.paperWidth || '80mm');
  const [kitchenPrinterEnabled, setKitchenPrinterEnabled] = useState<boolean>(settings.printer?.kitchenPrinterEnabled ?? true);
  const [kitchenAutoPrint, setKitchenAutoPrint] = useState<boolean>(settings.printer?.autoPrintKot ?? false);
  const [selectedKitchenPrinter, setSelectedKitchenPrinter] = useState<string>(
    settings.printer?.kitchenPrinterName !== undefined
      ? settings.printer.kitchenPrinterName
      : (settings.printer?.windowsPrinterName || '')
  );

  // Tandoor Kitchen Station
  const [tandoorPrinterEnabled, setTandoorPrinterEnabled] = useState<boolean>(settings.printer?.tandoorPrinterEnabled ?? true);
  const [tandoorAutoPrint, setTandoorAutoPrint] = useState<boolean>(settings.printer?.autoPrintTandoor ?? false);
  const [selectedTandoorPrinter, setSelectedTandoorPrinter] = useState<string>(
    settings.printer?.tandoorPrinterName || ''
  );
  const [isTestingTandoor, setIsTestingTandoor] = useState(false);

  // Front Desk Station
  const [frontDeskPrinterEnabled, setFrontDeskPrinterEnabled] = useState<boolean>(settings.printer?.frontDeskPrinterEnabled ?? true);
  const [frontDeskAutoPrint, setFrontDeskAutoPrint] = useState<boolean>(settings.printer?.autoPrintFrontDesk ?? true);
  const [frontDeskPrintMode, setFrontDeskPrintMode] = useState<'kot_and_bill' | 'bill_only'>(
    settings.printer?.frontDeskPrintMode || 'bill_only'
  );
  const [selectedFrontDeskPrinter, setSelectedFrontDeskPrinter] = useState<string>(
    settings.printer?.frontDeskPrinterName !== undefined
      ? settings.printer.frontDeskPrinterName
      : (settings.printer?.windowsPrinterName || '')
  );
  const [autoBillDelayMinutes, setAutoBillDelayMinutes] = useState<number>(
    settings.printer?.autoBillDelayMinutes !== undefined ? Number(settings.printer.autoBillDelayMinutes) : 0
  );

  const [upiId, setUpiId] = useState<string>(settings.printer?.upiId || '');
  const [footerMessage, setFooterMessage] = useState<string>(settings.printer?.footerMessage || 'Thank you for dining with us! Visit again.');
  const [availablePrinters, setAvailablePrinters] = useState<string[]>([]);
  const [isTestingKitchen, setIsTestingKitchen] = useState<boolean>(false);
  const [isTestingFrontDesk, setIsTestingFrontDesk] = useState<boolean>(false);

  // POS Preferences state
  const [tableCount, setTableCount] = useState<number>(settings.pos?.tableCount ?? 10);
  const [defaultPaymentMode, setDefaultPaymentMode] = useState<'Cash' | 'UPI' | 'Card'>(settings.pos?.defaultPaymentMode || 'Cash');
  const [defaultTaxEnabled, setDefaultTaxEnabled] = useState<boolean>(settings.pos?.defaultTaxEnabled ?? true);
  const [taxRate, setTaxRate] = useState<number>(settings.pos?.taxRate ?? 5);

  // Waiters / Staff State
  const [waiters, setWaiters] = useState<string[]>(() => {
    if (Array.isArray(settings.pos?.waiters)) {
      return settings.pos.waiters.filter(Boolean);
    }
    if (Array.isArray((settings as any).waiters)) {
      return (settings as any).waiters.filter(Boolean);
    }
    try {
      if (typeof window !== 'undefined') {
        const cached = localStorage.getItem('flowpos_waiters') || localStorage.getItem('hotel_pos_staff_list');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed)) return parsed.filter(Boolean);
        }
      }
    } catch {}
    return [];
  });
  const [newWaiterInput, setNewWaiterInput] = useState<string>('');
  const [waiterSaveFeedback, setWaiterSaveFeedback] = useState<string>('');

  const handleAddWaiter = async () => {
    const trimmed = newWaiterInput.trim();
    if (!trimmed) return;
    if (waiters.some(w => w.toLowerCase() === trimmed.toLowerCase())) {
      alert(`Waiter "${trimmed}" is already added.`);
      return;
    }
    const nextWaiters = [...waiters, trimmed];
    setWaiters(nextWaiters);
    setNewWaiterInput('');

    // Immediately persist to localStorage and Database so it is instantly available in POS Billing
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem('flowpos_waiters', JSON.stringify(nextWaiters));
        localStorage.setItem('flowpos_recent_waiters', JSON.stringify(nextWaiters));
        localStorage.setItem('hotel_pos_staff_list', JSON.stringify(nextWaiters));
        window.dispatchEvent(new Event('flowpos_waiters_updated'));
      }
      await updateSettings({
        pos: {
          ...(settings.pos || {}),
          tableCount: Number(tableCount) || 10,
          defaultPaymentMode,
          defaultTaxEnabled,
          taxRate: Number.isFinite(Number(taxRate)) ? Math.max(0, Number(taxRate)) : 5,
          waiters: nextWaiters,
        },
      });
      setWaiterSaveFeedback(`"${trimmed}" saved!`);
      setTimeout(() => setWaiterSaveFeedback(''), 3500);
    } catch (err: any) {
      console.warn('Failed to auto-save waiter to database:', err);
    }
  };

  const handleRemoveWaiter = async (nameToRemove: string) => {
    const nextWaiters = waiters.filter(w => w !== nameToRemove);
    setWaiters(nextWaiters);

    // Immediately persist changes to localStorage and Database
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem('flowpos_waiters', JSON.stringify(nextWaiters));
        localStorage.setItem('flowpos_recent_waiters', JSON.stringify(nextWaiters));
        localStorage.setItem('hotel_pos_staff_list', JSON.stringify(nextWaiters));
        window.dispatchEvent(new Event('flowpos_waiters_updated'));
      }
      await updateSettings({
        pos: {
          ...(settings.pos || {}),
          tableCount: Number(tableCount) || 10,
          defaultPaymentMode,
          defaultTaxEnabled,
          taxRate: Number.isFinite(Number(taxRate)) ? Math.max(0, Number(taxRate)) : 5,
          waiters: nextWaiters,
        },
      });
      setWaiterSaveFeedback(`Removed "${nameToRemove}"`);
      setTimeout(() => setWaiterSaveFeedback(''), 3500);
    } catch (err: any) {
      console.warn('Failed to auto-save waiter removal:', err);
    }
  };

  const [isScanningPrinters, setIsScanningPrinters] = useState<boolean>(false);

  const refreshPrinters = async () => {
    setIsScanningPrinters(true);
    try {
      const p = await PrinterService.getDevicePrinters();
      setAvailablePrinters(p);
    } catch {
      getInstalledWindowsPrinters().then(setAvailablePrinters);
    } finally {
      setIsScanningPrinters(false);
    }
  };

  // Windows Desktop POS App download state
  const [appUrl, setAppUrl] = useState<string>('');
  const [downloadPassword, setDownloadPassword] = useState<string>('');
  const [isAppUnlocked, setIsAppUnlocked] = useState<boolean>(false);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [downloadError, setDownloadError] = useState<string>('');
  const [downloadSuccess, setDownloadSuccess] = useState<string>('');

  // Auto-update (Electron shell) state
  const [isElectronEnv, setIsElectronEnv] = useState<boolean>(false);
  const [appVersion, setAppVersion] = useState<string>('');
  const [updateStatus, setUpdateStatus] = useState<'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'error' | 'uptodate'>('idle');
  const [updateInfo, setUpdateInfo] = useState<{ version?: string; releaseNotes?: string }>({});
  const [updateMessage, setUpdateMessage] = useState<string>('');
  const [updateProgress, setUpdateProgress] = useState<number>(0);

  useEffect(() => {
    refreshPrinters();
    if (typeof window !== 'undefined') {
      setAppUrl(window.location.origin);
      if (isElectronDesktop()) {
        setIsElectronEnv(true);
        getElectronAppVersion().then((version) => {
          setAppVersion(version || 'unknown');
        });
      }
    }
  }, []);

  // Auto-update wiring (Electron only)
  useEffect(() => {
    if (!isElectronEnv) return;
    const unsubAvailable = onElectronUpdateAvailable(() => {
      setUpdateStatus('available');
      setUpdateMessage('A new version is available');
    });
    const unsubDownloaded = onElectronUpdateDownloaded((releaseNotes, releaseName) => {
      setUpdateStatus('downloaded');
      setUpdateInfo((prev) => ({ ...prev, releaseNotes, releaseName: releaseName ?? undefined }));
      setUpdateMessage(`Update ready to install: ${releaseName ?? ''}`.trim());
    });
    const unsubProgress = onElectronDownloadProgress((progress) => {
      setUpdateProgress(progress.percent);
    });
    const unsubChecking = onElectronUpdateChecking(() => {
      setUpdateStatus('checking');
      setUpdateProgress(0);
    });
    const unsubNotAvailable = onElectronUpdateNotAvailable(() => {
      setUpdateStatus('uptodate');
      setUpdateMessage('You are running the latest version');
    });
    const unsubError = onElectronUpdateError((message) => {
      setUpdateStatus('error');
      setUpdateMessage(message || 'Update check failed');
    });
    const unsubInstalled = onElectronUpdateInstalled(() => {
      setUpdateStatus('uptodate');
      setUpdateMessage('You are running the latest version');
    });
    return () => {
      unsubAvailable();
      unsubDownloaded();
      unsubProgress();
      unsubChecking();
      unsubNotAvailable();
      unsubError();
      unsubInstalled();
    };
  }, [isElectronEnv]);

  const handleCheckForUpdate = async () => {
    if (isElectronEnv) {
      setUpdateStatus('checking');
      const res = await checkElectronForUpdate();
      if (res.status === 'error') {
        setUpdateStatus('error');
        setUpdateMessage(res.message || 'Update check failed');
      } else if (res.status === 'checking') {
        setUpdateStatus('idle');
        setUpdateMessage('Checking for updates...');
      } else if (res.status === 'up-to-date' || res.status === 'uptodate') {
        setUpdateStatus('uptodate');
        setUpdateMessage('You are running the latest version');
      }
    }
  };

  const handleDownloadUpdate = async () => {
    if (isElectronEnv) {
      const res = await downloadElectronUpdate();
      if (res.status === 'error') {
        setUpdateStatus('error');
        setUpdateMessage(res.message || 'Update download failed');
      } else {
        setUpdateStatus('downloading');
        setUpdateMessage('Downloading update...');
      }
    }
  };

  const handleInstallUpdate = async () => {
    if (isElectronEnv) {
      const res = await installElectronUpdate();
      if (res.status === 'error') {
        setUpdateStatus('error');
        setUpdateMessage(res.message || 'Update install failed');
      } else {
        setUpdateStatus('uptodate');
        setUpdateMessage('Update installed. The app will restart automatically.');
      }
    }
  };

  const handleUnlockDownload = async () => {
    if (!downloadPassword.trim()) {
      setDownloadError('Please enter the maintenance password');
      return;
    }
    setDownloadError('');
    const res = await verifyMaintenancePassword(downloadPassword.trim());
    if (res.success) {
      setIsAppUnlocked(true);
    } else {
      setDownloadError(res.error || 'Invalid maintenance password');
    }
  };

  const handleDownloadBat = async () => {
    setIsDownloading(true);
    setDownloadError('');
    setDownloadSuccess('');

    try {
      const targetUrl = appUrl.trim() || (typeof window !== 'undefined' ? window.location.origin : '');
      const res = await fetch('/api/admin/download-pos-bat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: downloadPassword,
          webAppUrl: targetUrl,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to generate Windows POS script');
      }

      const blob = await res.blob();
      const downloadLink = window.URL.createObjectURL(blob);
      const safeName = (restaurantName || 'Hotel_POS').replace(/[^a-zA-Z0-9_-]/g, '_');
      const a = document.createElement('a');
      a.href = downloadLink;
      a.download = `${safeName}-POS.bat`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(downloadLink);
      setDownloadSuccess(`Downloaded ${safeName}-POS.bat successfully! Run it on any Windows PC for 1-time setup.`);
      setTimeout(() => setDownloadSuccess(''), 7000);
    } catch (err: any) {
      setDownloadError(err.message || 'Download error');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleDownloadWindowsApp = async () => {
    setIsDownloading(true);
    setDownloadError('');
    setDownloadSuccess('');

    try {
      const targetUrl = appUrl.trim() || (typeof window !== 'undefined' ? window.location.origin : '');
      const res = await fetch('/api/admin/download-pos-app', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: downloadPassword,
          webAppUrl: targetUrl,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to generate Windows POS package');
      }

      const blob = await res.blob();
      const downloadLink = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = downloadLink;
      a.download = `${(restaurantName || 'Hotel_POS').replace(/[^a-zA-Z0-9_-]/g, '_')}_POS_Client.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(downloadLink);
      setDownloadSuccess('Windows POS client package (.zip) downloaded successfully!');
      setTimeout(() => setDownloadSuccess(''), 6000);
    } catch (err: any) {
      setDownloadError(err.message || 'Download error');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleDownloadExe = async () => {
    setIsDownloading(true);
    setDownloadError('');
    setDownloadSuccess('Downloading the latest FlowPOS installer (v3.0.0)...');

    try {
      // Same-origin download API that resolves the latest GitHub Release asset
      // to a signed CDN URL (objects.githubusercontent.com) and 302-redirects —
      // the browser downloads the file directly with no GitHub page visit.
      // Pass the maintenance password as a token query param for authentication.
      if (isAppUnlocked && downloadPassword.trim()) {
        const installerUrl = `/api/download-app?token=${encodeURIComponent(downloadPassword)}`;

        const a = document.createElement('a');
        a.href = installerUrl;
        a.download = 'FlowPOS_Setup_3.0.0.exe';
        document.body.appendChild(a);
        a.click();
        a.remove();

        setDownloadSuccess('Download started! This version (v3.0.0) includes full Offline SQLite support with auto backup/sync.');
        setTimeout(() => setDownloadSuccess(''), 8000);
      } else {
        throw new Error('Please unlock downloads first with the maintenance password');
      }
    } catch (err: any) {
      setDownloadSuccess('');
      setDownloadError(err.message || 'Download error');
    } finally {
      setIsDownloading(false);
    }
  };

  const [showDietary, setShowDietary] = useState(settings.showDietary ?? true);
  const [showTodaySpecial, setShowTodaySpecial] = useState(settings.showTodaySpecial ?? false);
  const [showPopularDishes, setShowPopularDishes] = useState(settings.showPopularDishes ?? true);
  const [acceptOrders, setAcceptOrders] = useState(settings.acceptOrders ?? false);
  const [isRunningBackup, setIsRunningBackup] = useState(false);
  const [backupMsg, setBackupMsg] = useState('');
  const [theme, setTheme] = useState(settings.theme || 'default');
  const [frontPageImage, setFrontPageImage] = useState(settings.frontPageImage || '');
  const [uploadingImage, setUploadingImage] = useState(false);
  
  const [isMaintenanceMode, setIsMaintenanceMode] = useState(settings.isMaintenanceMode ?? false);
  const [showPasswordPrompt, setShowPasswordPrompt] = useState(false);
  const [maintenancePassword, setMaintenancePassword] = useState('');

  const [loyaltyEnabled, setLoyaltyEnabled] = useState(settings.loyalty?.enabled ?? false);
  const [staffPin, setStaffPin] = useState(settings.loyalty?.staffPin || '1234');
  const [gift1Target, setGift1Target] = useState(settings.loyalty?.gift1Target ?? 3);
  const [gift1Label, setGift1Label] = useState(settings.loyalty?.gift1Label || settings.loyalty?.gift3StampsLabel || 'Free Dessert of your choice');
  const [gift1Description, setGift1Description] = useState(settings.loyalty?.gift1Description || settings.loyalty?.gift3StampsDescription || 'Show this screen to our staff to claim your free dessert!');
  
  const [gift2Target, setGift2Target] = useState(settings.loyalty?.gift2Target ?? 7);
  const [gift2Label, setGift2Label] = useState(settings.loyalty?.gift2Label || settings.loyalty?.gift7DaysLabel || 'One Free Main Course');
  const [gift2Description, setGift2Description] = useState(settings.loyalty?.gift2Description || settings.loyalty?.gift7DaysDescription || 'Show this screen to claim your free main course!');

  const [googleReviewUrl, setGoogleReviewUrl] = useState(settings.social?.googleReviewUrl || '');
  const [instagramUrl, setInstagramUrl] = useState(settings.social?.instagramUrl || '');
  const [facebookUrl, setFacebookUrl] = useState(settings.social?.facebookUrl || '');

  const handleMaintenanceToggleClick = () => {
    setShowPasswordPrompt(true);
    setMaintenancePassword('');
  };

  const handleConfirmMaintenance = async () => {
    if (!maintenancePassword) {
      alert("Password is required");
      return;
    }
    const newStatus = !isMaintenanceMode;
    const res = await toggleMaintenanceMode(maintenancePassword, newStatus);
    if (res.success) {
      setIsMaintenanceMode(newStatus);
      setShowPasswordPrompt(false);
      setMaintenancePassword('');
      alert(`Maintenance mode ${newStatus ? 'enabled' : 'disabled'}`);
    } else {
      alert(res.error || 'Failed to toggle maintenance mode');
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append('file', e.target.files[0]);
      const url = await uploadImage(formData);
      setFrontPageImage(url);
    } catch (err) {
      alert('Failed to upload image');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleTestPrintKitchen = async () => {
    setIsTestingKitchen(true);
    try {
      const res = await PrinterService.printTestReceipt(restaurantName, {
        paperWidth: printerPaperWidth,
        windowsPrinterName: selectedKitchenPrinter,
        kitchenPrinterName: selectedKitchenPrinter,
        kitchenPrinterEnabled: true,
        skipMultiKitchenSplit: true,
      }, 'NORMAL KITCHEN');
      if (res.success) {
        alert(`Normal Kitchen test ticket sent to: ${selectedKitchenPrinter || 'Default Printer'}!`);
      } else {
        alert('Normal Kitchen test print failed: ' + res.message);
      }
    } catch (err: any) {
      alert('Error printing Normal Kitchen test ticket: ' + err.message);
    } finally {
      setIsTestingKitchen(false);
    }
  };

  const handleTestPrintTandoor = async () => {
    setIsTestingTandoor(true);
    try {
      const res = await PrinterService.printTestReceipt(restaurantName, {
        paperWidth: printerPaperWidth,
        windowsPrinterName: selectedTandoorPrinter,
        tandoorPrinterName: selectedTandoorPrinter,
        tandoorPrinterEnabled: true,
        skipMultiKitchenSplit: true,
      }, 'TANDOOR KITCHEN');
      if (res.success) {
        alert(`Tandoor Kitchen test ticket sent to: ${selectedTandoorPrinter || 'Default Printer'}!`);
      } else {
        alert('Tandoor Kitchen test print failed: ' + res.message);
      }
    } catch (err: any) {
      alert('Error printing Tandoor Kitchen test ticket: ' + err.message);
    } finally {
      setIsTestingTandoor(false);
    }
  };

  const handleTestPrintFrontDesk = async () => {
    setIsTestingFrontDesk(true);
    try {
      const res = await PrinterService.printTestReceipt(restaurantName, {
        paperWidth: printerPaperWidth,
        upiId,
        footerMessage,
        frontDeskPrinterEnabled: true,
        windowsPrinterName: selectedFrontDeskPrinter,
      }, 'FRONT DESK');
      if (res.success) {
        alert(`Front Desk test receipt sent to: ${selectedFrontDeskPrinter || 'Default Printer'}!`);
      } else {
        alert('Front Desk test print failed: ' + res.message);
      }
    } catch (err: any) {
      alert('Error printing front desk test receipt: ' + err.message);
    } finally {
      setIsTestingFrontDesk(false);
    }
  };

  const handleSave = async () => {
    const payload = {
      restaurantName,
      address,
      phone,
      mapUrl,
      gstin: gstin.trim(),
      fssai: fssai.trim(),
      showDietary,
      showTodaySpecial,
      showPopularDishes,
      acceptOrders,
      theme,
      frontPageImage,
      pos: {
        tableCount: Number(tableCount) || 10,
        defaultPaymentMode,
        defaultTaxEnabled,
        taxRate: Number.isFinite(Number(taxRate)) ? Math.max(0, Number(taxRate)) : 5,
        waiters: waiters.map(w => w.trim()).filter(Boolean),
      },
      printer: {
        paperWidth: printerPaperWidth,
        autoPrintKot: kitchenAutoPrint,
        autoPrintTandoor: tandoorAutoPrint,
        autoPrintFrontDesk: frontDeskAutoPrint,
        autoBillDelayMinutes,
        frontDeskPrintMode,
        kitchenPrinterName: selectedKitchenPrinter,
        tandoorPrinterName: selectedTandoorPrinter,
        frontDeskPrinterName: selectedFrontDeskPrinter,
        kitchenPrinterEnabled,
        tandoorPrinterEnabled,
        frontDeskPrinterEnabled,
        windowsPrinterName: selectedKitchenPrinter || selectedTandoorPrinter || selectedFrontDeskPrinter || '',
        upiId,
        footerMessage,
      },
      loyalty: {
        enabled: loyaltyEnabled,
        staffPin,
        gift1Target: parseInt(gift1Target.toString()) || 3,
        gift1Label,
        gift1Description,
        gift2Target: parseInt(gift2Target.toString()) || 7,
        gift2Label,
        gift2Description
      },
      social: {
        googleReviewUrl,
        instagramUrl,
        facebookUrl
      }
    };
    await updateSettings(payload);
    if (typeof window !== 'undefined') {
      const cleanWaiters = waiters.map(w => w.trim()).filter(Boolean);
      localStorage.setItem('flowpos_waiters', JSON.stringify(cleanWaiters));
      localStorage.setItem('flowpos_recent_waiters', JSON.stringify(cleanWaiters));
      localStorage.setItem('hotel_pos_staff_list', JSON.stringify(cleanWaiters));
      window.dispatchEvent(new Event('flowpos_waiters_updated'));
    }
    saveStoredPrinterConfig({
      paperWidth: printerPaperWidth,
      autoPrintKot: kitchenAutoPrint,
      autoPrintTandoor: tandoorAutoPrint,
      autoPrintFrontDesk: frontDeskAutoPrint,
      autoBillDelayMinutes,
      frontDeskPrintMode,
      kitchenPrinterName: selectedKitchenPrinter,
      tandoorPrinterName: selectedTandoorPrinter,
      frontDeskPrinterName: selectedFrontDeskPrinter,
      kitchenPrinterEnabled,
      tandoorPrinterEnabled,
      frontDeskPrinterEnabled,
      windowsPrinterName: selectedKitchenPrinter || selectedTandoorPrinter || selectedFrontDeskPrinter || '',
      upiId: upiId.trim(),
      gstin: gstin.trim(),
      fssai: fssai.trim(),
      footerMessage,
      engine: settings.printer?.engine || 'universal',
    });
    setSettings(payload);
    alert('Settings saved successfully!');
  };

  return (
    <div className="flex flex-col gap-6 w-full max-w-[900px] pb-12 mx-auto">
      {/* Top Header Console */}
      <header className="rounded-xl border border-border bg-card p-5 sm:p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            Settings & Hardware
          </h1>
          <p className="text-muted-foreground mt-1 text-xs sm:text-sm">
            Restaurant profile, thermal receipt printers, and POS counter preferences
          </p>
        </div>
        <button
          onClick={handleSave}
          className="flex items-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground px-4 py-2.5 rounded-lg text-xs font-semibold shadow-xs transition-all active:scale-95 shrink-0 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          <span>Save Settings</span>
        </button>
      </header>

      {/* Settings Navigation Tabs */}
      <div className="sticky top-16 lg:top-18 z-20 bg-background/95 backdrop-blur-md py-2.5 border-b border-border/60 -mx-2 px-2 sm:mx-0 sm:px-0">
        <nav className="inline-flex items-center gap-1.5 p-1 rounded-xl bg-muted/60 border border-border/60 overflow-x-auto max-w-full no-scrollbar shadow-2xs">
          {[
            { id: 'all', label: 'All Settings', icon: Sliders },
            { id: 'profile', label: 'Profile & Brand', icon: Store },
            { id: 'pos', label: 'POS & Billing', icon: Receipt },
            { id: 'printers', label: 'Thermal Printers', icon: Printer },
            { id: 'desktop', label: 'Desktop App', icon: Laptop },
            { id: 'danger', label: 'Danger Zone', icon: AlertCircle },
          ].map(tab => {
            const Icon = tab.icon;
            const isActive = activeSettingsTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSettingsTab(tab.id as any)}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-background text-foreground font-bold shadow-xs border border-border/70'
                    : 'text-muted-foreground hover:text-foreground hover:bg-background/40 font-medium'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-primary' : 'text-muted-foreground'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="flex flex-col gap-6">
        {/* Grand Opening Offer Control Banner */}
        <section className="bg-emerald-500/5 dark:bg-emerald-950/20 border border-emerald-500/30 rounded-2xl shadow-xs overflow-hidden">
          <div className="p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Gift className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="font-extrabold text-base sm:text-lg text-foreground tracking-tight">
                    Grand Opening Offer: Buy 2 Get 1 FREE
                  </h2>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                    openingOfferEnabled 
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                      : 'bg-muted text-muted-foreground border border-border'
                  }`}>
                    {openingOfferEnabled ? 'Active for Opening Day' : 'Offer Inactive'}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed max-w-xl">
                  Eligible dishes: <strong>Chicken Dum Biryani (₹180)</strong> &amp; <strong>Chicken 65 Biryani (₹200)</strong>. Buy 2 get 1 Free on each dish independently. Backend calculates and enforces quantities atomically across Customer Menu, Cart, POS, KOT, and Invoices.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
              {offerSaveFeedback && (
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 animate-in fade-in">
                  ✓ {offerSaveFeedback}
                </span>
              )}
              <span className="text-xs font-semibold text-muted-foreground">
                {openingOfferEnabled ? 'Offer ON' : 'Offer OFF'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={openingOfferEnabled}
                onClick={() => handleToggleOpeningOffer(!openingOfferEnabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 ${
                  openingOfferEnabled ? 'bg-emerald-600' : 'bg-muted'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                    openingOfferEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </section>

        {(activeSettingsTab === 'all' || activeSettingsTab === 'profile') && (
          <>
            <section className="bg-card border border-border rounded-2xl shadow-xs overflow-hidden">
              <div className="border-b border-border bg-muted/20 px-6 py-4 flex items-center gap-2">
                <Store className="w-5 h-5 text-muted-foreground" />
                <h2 className="font-semibold text-lg">Restaurant Profile</h2>
              </div>
          
          <div className="p-6 flex flex-col gap-5">
            <div className="grid gap-2">
              <label className="text-sm font-medium">Restaurant Name</label>
              <input value={restaurantName} onChange={e => setRestaurantName(e.target.value)} type="text" className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary" />
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-medium flex items-center gap-2">
                <MapPin className="w-4 h-4 text-muted-foreground" /> Address
              </label>
              <textarea 
                value={address} onChange={e => setAddress(e.target.value)}
                rows={3}
                className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary resize-none" 
              />
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-medium flex items-center gap-2">
                <Phone className="w-4 h-4 text-muted-foreground" /> Contact Number
              </label>
              <input value={phone} onChange={e => setPhone(e.target.value)} type="text" className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary" />
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-medium flex items-center gap-2">
                <MapPin className="w-4 h-4 text-muted-foreground" /> Google Maps URL (Optional)
              </label>
              <input value={mapUrl} onChange={e => setMapUrl(e.target.value)} placeholder="https://maps.app.goo.gl/..." type="url" className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary" />
            </div>
          </div>
        </section>

        <section className="bg-card border border-border rounded-2xl shadow-xs overflow-hidden">
          <div className="border-b border-border bg-muted/20 px-6 py-4 flex items-center gap-2">
            <FileText className="w-5 h-5 text-muted-foreground" />
            <h2 className="font-semibold text-lg">Menu Preferences</h2>
          </div>
          
          <div className="p-6 flex flex-col gap-5">
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <span className="text-sm font-medium block">Show 'Dietary' labels</span>
                <span className="text-xs text-muted-foreground">Display Veg/Non-Veg icons on menu items</span>
              </div>
              <input type="checkbox" checked={showDietary} onChange={e => setShowDietary(e.target.checked)} className="accent-primary w-5 h-5" />
            </label>
            
            <div className="border-t border-border pt-5">
              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <span className="text-sm font-medium block">Show 'Today's Special' Section</span>
                  <span className="text-xs text-muted-foreground">Highlight special items at the top of the menu</span>
                </div>
                <input type="checkbox" checked={showTodaySpecial} onChange={e => setShowTodaySpecial(e.target.checked)} className="accent-primary w-5 h-5" />
              </label>
            </div>
            
            <div className="border-t border-border pt-5">
              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <span className="text-sm font-medium block">Show 'Popular Dishes' Section</span>
                  <span className="text-xs text-muted-foreground">Display Top 10 popular dishes carousel card on user menu</span>
                </div>
                <input type="checkbox" checked={showPopularDishes} onChange={e => setShowPopularDishes(e.target.checked)} className="accent-primary w-5 h-5" />
              </label>
            </div>
            
            <div className="border-t border-border pt-5">
              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <span className="text-sm font-medium block">Accept Digital Orders</span>
                  <span className="text-xs text-muted-foreground">Allow customers to place orders from the menu</span>
                </div>
                <input type="checkbox" checked={acceptOrders} onChange={e => setAcceptOrders(e.target.checked)} className="accent-primary w-5 h-5" />
              </label>
            </div>
          </div>
        </section>

        <section className="bg-card border border-border rounded-2xl shadow-xs overflow-hidden">
          <div className="border-b border-border bg-muted/20 px-6 py-4 flex items-center gap-2">
            <FileText className="w-5 h-5 text-muted-foreground" />
            <h2 className="font-semibold text-lg">Appearance</h2>
          </div>
          
          <div className="p-6 flex flex-col gap-5">
            <div className="grid gap-2">
              <label className="text-sm font-medium block">Theme</label>
              <select 
                value={theme}
                onChange={(e) => setTheme(e.target.value)}
                className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary"
              >
                <option value="default">Default Light</option>
                <option value="dark">Dark Mode</option>
                <option value="warm">Warm & Cozy</option>
                <option value="ocean">Ocean Blue</option>
              </select>
            </div>

            <div className="grid gap-2 border-t border-border pt-5">
              <label className="text-sm font-medium block">Front Page Background Image</label>
              {frontPageImage && (
                <div className="mb-2">
                  <img src={frontPageImage} alt="Front Page Preview" className="w-48 h-32 object-cover rounded-md border border-border" />
                </div>
              )}
              <input 
                type="file" 
                accept="image/*"
                onChange={handleImageUpload}
                disabled={uploadingImage}
                className="text-sm"
              />
              {uploadingImage && <span className="text-xs text-muted-foreground">Uploading...</span>}
            </div>
          </div>
        </section>

        <section className="bg-card border border-border rounded-2xl shadow-xs overflow-hidden">
          <div className="border-b border-border bg-muted/20 px-6 py-4 flex items-center gap-2">
            <Gift className="w-5 h-5 text-muted-foreground" />
            <h2 className="font-semibold text-lg">Loyalty Program</h2>
          </div>
          
          <div className="p-6 flex flex-col gap-5">
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <span className="text-sm font-medium block">Enable Loyalty Stamp System</span>
              </div>
              <input type="checkbox" checked={loyaltyEnabled} onChange={e => setLoyaltyEnabled(e.target.checked)} className="accent-primary w-5 h-5" />
            </label>

            <div className="grid gap-2 border-t border-border pt-5">
              <label className="text-sm font-medium">Staff PIN (Required to award stamps)</label>
              <input value={staffPin} onChange={e => setStaffPin(e.target.value)} type="text" className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary" placeholder="e.g. 1234" />
            </div>
            
            <div className="grid gap-2 border-t border-border pt-5">
              <label className="text-sm font-medium">Stamps Required for Gift 1</label>
              <input value={gift1Target} onChange={e => setGift1Target(e.target.value)} type="number" className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary" />
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-medium">Gift 1 Label</label>
              <input value={gift1Label} onChange={e => setGift1Label(e.target.value)} type="text" className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary" />
            </div>
            
            <div className="grid gap-2">
              <label className="text-sm font-medium">Gift 1 Description</label>
              <input value={gift1Description} onChange={e => setGift1Description(e.target.value)} type="text" className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary" />
            </div>

            <div className="grid gap-2 border-t border-border pt-5">
              <label className="text-sm font-medium">Stamps Required for Gift 2</label>
              <input value={gift2Target} onChange={e => setGift2Target(e.target.value)} type="number" className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary" />
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-medium">Gift 2 Label</label>
              <input value={gift2Label} onChange={e => setGift2Label(e.target.value)} type="text" className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary" />
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-medium">Gift 2 Description</label>
              <input value={gift2Description} onChange={e => setGift2Description(e.target.value)} type="text" className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary" />
            </div>
          </div>
        </section>

        <section className="bg-card border border-border rounded-2xl shadow-xs overflow-hidden">
          <div className="border-b border-border bg-muted/20 px-6 py-4 flex items-center gap-2">
            <Share2 className="w-5 h-5 text-muted-foreground" />
            <h2 className="font-semibold text-lg">Social Media &amp; Reviews</h2>
          </div>
          
          <div className="p-6 flex flex-col gap-5">
            <div className="grid gap-2">
              <label className="text-sm font-medium">Google Review URL</label>
              <input value={googleReviewUrl} onChange={e => setGoogleReviewUrl(e.target.value)} placeholder="https://g.page/r/..." type="url" className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary" />
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-medium">Instagram URL</label>
              <input value={instagramUrl} onChange={e => setInstagramUrl(e.target.value)} placeholder="https://instagram.com/..." type="url" className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary" />
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-medium">Facebook URL</label>
              <input value={facebookUrl} onChange={e => setFacebookUrl(e.target.value)} placeholder="https://facebook.com/..." type="url" className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary" />
            </div>
          </div>
        </section>
          </>
        )}

        {/* POS & Counter Billing Preferences Section */}
        {(activeSettingsTab === 'all' || activeSettingsTab === 'pos') && (
          <section className="bg-card border border-border rounded-xl shadow-2xs overflow-hidden">
            <div className="border-b border-border bg-muted/30 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-lg border border-border bg-background flex items-center justify-center shrink-0">
                  <Receipt className="w-4 h-4 text-foreground" strokeWidth={1.75} />
                </div>
                <div>
                  <h2 className="font-semibold text-base text-foreground leading-tight">
                    POS Counter Preferences
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Floor table count, default tender, tax defaults, and counter service staff
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsTableQrModalOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium text-foreground transition-colors cursor-pointer shrink-0 w-fit focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <QrCode className="w-3.5 h-3.5 text-muted-foreground" strokeWidth={1.75} />
                <span>Table QR Codes</span>
              </button>
            </div>

            <div className="p-6 flex flex-col gap-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                {/* Number of Tables */}
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-medium text-foreground">
                    Dine-in tables
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={tableCount}
                      onChange={e => setTableCount(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-28 h-10 border border-border rounded-lg px-3 bg-background text-foreground text-sm font-medium tabular-nums outline-none focus:border-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <span className="text-xs font-mono text-muted-foreground tabular-nums">
                      T1 – T{tableCount}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Number of active table buttons rendered on the POS billing floor
                  </span>
                </div>

                {/* Default Payment Method */}
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-medium text-foreground">
                    Default payment mode
                  </label>
                  <div className="flex h-10 rounded-lg border border-border p-1 bg-muted/40">
                    {(['Cash', 'UPI', 'Card'] as const).map(mode => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setDefaultPaymentMode(mode)}
                        className={`flex-1 rounded-md text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          defaultPaymentMode === mode
                            ? 'bg-foreground text-background shadow-2xs'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {mode === 'UPI' ? 'UPI QR' : mode}
                      </button>
                    ))}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Pre-selected tender when punching a new order
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2 border-t border-border/60">
                {/* Default Tax / GST Status */}
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-medium text-foreground">
                    Default GST behavior
                  </label>
                  <label className="flex items-center gap-3 h-10 px-3 rounded-lg border border-border bg-background hover:bg-muted/30 transition-colors cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={defaultTaxEnabled}
                      onChange={e => setDefaultTaxEnabled(e.target.checked)}
                      className="rounded border-border text-foreground h-4 w-4 accent-foreground"
                    />
                    <span className="text-sm font-normal text-foreground tabular-nums">
                      Apply {taxRate}% GST by default on POS orders
                    </span>
                  </label>
                </div>

                {/* GST Tax Rate */}
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-medium text-foreground">
                    GST tax rate
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      max="28"
                      value={taxRate}
                      onChange={e => setTaxRate(Math.max(0, Math.min(28, Number(e.target.value) || 0)))}
                      className="w-28 h-10 border border-border rounded-lg px-3 bg-background text-foreground text-sm font-medium tabular-nums outline-none focus:border-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <span className="text-xs font-mono text-muted-foreground">%</span>
                  </div>
                </div>
              </div>

              {/* Waiters & Service Staff Configuration */}
              <div className="pt-5 border-t border-border flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <label className="text-sm font-medium text-foreground flex items-center gap-2">
                      <Users className="w-4 h-4 text-muted-foreground" strokeWidth={1.75} />
                      <span>Waiters &amp; service staff</span>
                    </label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Assign servers to dine-in tables and include their name on printed receipts
                    </p>
                  </div>
                  {waiters.length > 0 && (
                    <span className="text-xs text-muted-foreground font-mono tabular-nums shrink-0">
                      {waiters.length} {waiters.length === 1 ? 'member' : 'members'}
                    </span>
                  )}
                </div>

                {/* Add Waiter Input */}
                <div className="flex items-center gap-2 max-w-lg">
                  <input
                    type="text"
                    placeholder="Enter waiter name (e.g. Rahul, Suresh)"
                    value={newWaiterInput}
                    onChange={e => setNewWaiterInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddWaiter();
                      }
                    }}
                    className="flex-1 h-9 border border-border rounded-lg px-3 bg-background text-foreground text-xs outline-none focus:border-foreground/50 focus-visible:ring-2 focus-visible:ring-ring font-normal"
                  />
                  <button
                    type="button"
                    onClick={handleAddWaiter}
                    disabled={!newWaiterInput.trim()}
                    className="h-9 px-3.5 rounded-lg bg-foreground hover:bg-foreground/90 disabled:opacity-40 text-background text-xs font-medium transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Add Waiter
                  </button>
                  {waiterSaveFeedback && (
                    <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                      {waiterSaveFeedback}
                    </span>
                  )}
                </div>

                {/* Waiters Badges List */}
                {waiters.length === 0 ? (
                  <div className="text-xs text-muted-foreground bg-muted/30 border border-dashed border-border rounded-lg px-3.5 py-3 flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-muted-foreground shrink-0" strokeWidth={1.75} />
                    <span>No staff added yet. Add waiter names above to assign them during billing</span>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {waiters.map(waiter => (
                      <span
                        key={waiter}
                        className="inline-flex items-center gap-2 pl-2.5 pr-1.5 py-1 rounded-lg border border-border bg-muted/40 text-foreground text-xs font-medium"
                      >
                        <User className="w-3.5 h-3.5 text-muted-foreground" strokeWidth={1.75} />
                        <span>{waiter}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveWaiter(waiter)}
                          className="text-muted-foreground hover:text-destructive p-0.5 rounded hover:bg-background transition-colors cursor-pointer"
                          title={`Remove ${waiter}`}
                          aria-label={`Remove ${waiter}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Thermal Printer & Multi-Station POS Section */}
        {(activeSettingsTab === 'all' || activeSettingsTab === 'printers') && (
          <section className="bg-card border border-border rounded-xl shadow-2xs overflow-hidden">
            <div className="border-b border-border bg-muted/30 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-lg border border-border bg-background flex items-center justify-center shrink-0">
                  <Printer className="w-4 h-4 text-foreground" strokeWidth={1.75} />
                </div>
                <div>
                  <h2 className="font-semibold text-base text-foreground leading-tight">
                    Thermal Printers &amp; Multi-Station Routing
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Route kitchen tickets and customer receipts independently across local printers
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={refreshPrinters}
                disabled={isScanningPrinters}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium text-foreground transition-colors cursor-pointer disabled:opacity-50 shrink-0 w-fit focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Scan thermal and USB printers connected to this device"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-muted-foreground ${isScanningPrinters ? 'animate-spin' : ''}`} />
                <span>{isScanningPrinters ? 'Scanning...' : 'Detect Printers'}</span>
              </button>
            </div>

            <div className="p-6 flex flex-col gap-6">
              {/* Compact Station Routing Strip */}
              <div className="grid grid-cols-1 md:grid-cols-3 rounded-lg border border-border bg-muted/25 divide-y md:divide-y-0 md:divide-x divide-border">
                <div className="flex items-center gap-3 px-4 py-3">
                  <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-foreground">Normal Kitchen</div>
                    <div className="text-[11px] text-muted-foreground truncate">Curries, Rice, Starters, Chinese</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 px-4 py-3">
                  <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-foreground">Tandoor Station</div>
                    <div className="text-[11px] text-muted-foreground truncate">Tandoori, Kebabs, Rotis, Naans</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 px-4 py-3">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-foreground">Front Desk</div>
                    <div className="text-[11px] text-muted-foreground truncate">Customer Bills &amp; Tax Invoices</div>
                  </div>
                </div>
              </div>

              {/* Station 1, 2, 3 Cards Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {/* Station 1: Normal Kitchen Printer Card */}
                <div
                  className={`p-5 rounded-xl border flex flex-col justify-between transition-colors duration-150 ${
                    kitchenPrinterEnabled
                      ? 'border-border bg-background'
                      : 'border-border/70 bg-muted/30 opacity-80'
                  }`}
                >
                  <div className="flex flex-col gap-4">
                    <div className="flex items-start justify-between gap-3 pb-3 border-b border-border/60">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ChefHat className="w-4 h-4 text-muted-foreground shrink-0" strokeWidth={1.75} />
                        <div className="min-w-0">
                          <h3 className="font-medium text-sm text-foreground truncate">Normal Kitchen</h3>
                          <p className="text-[11px] text-muted-foreground truncate">Main cook station</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-mono text-muted-foreground">
                          {kitchenPrinterEnabled ? 'ON' : 'OFF'}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={kitchenPrinterEnabled}
                          aria-label="Toggle Normal Kitchen printer"
                          onClick={() => setKitchenPrinterEnabled(!kitchenPrinterEnabled)}
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            kitchenPrinterEnabled ? 'bg-foreground' : 'bg-muted-foreground/30'
                          }`}
                          title={kitchenPrinterEnabled ? 'Turn Normal Kitchen printer OFF' : 'Turn Normal Kitchen printer ON'}
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-background shadow-xs transition-transform duration-150 ${
                              kitchenPrinterEnabled ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {!kitchenPrinterEnabled && (
                      <p className="text-xs text-muted-foreground bg-muted/50 border border-border rounded-lg px-3 py-2">
                        Station disabled. KOT tickets will not print here
                      </p>
                    )}

                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-foreground">Assigned printer</label>
                      <select
                        value={selectedKitchenPrinter}
                        onChange={e => setSelectedKitchenPrinter(e.target.value)}
                        disabled={!kitchenPrinterEnabled}
                        className="h-9 border border-border rounded-lg px-3 bg-background text-xs outline-none focus:border-foreground/50 font-normal disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <option value="">Default Windows Printer</option>
                        {availablePrinters.map(p => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                      <span className="text-[11px] text-muted-foreground">
                        Device for curries, rice, and starters
                      </span>
                    </div>

                    <label
                      className={`p-3 rounded-lg border border-border bg-muted/20 flex items-start gap-2.5 cursor-pointer select-none transition-colors hover:bg-muted/40 ${
                        !kitchenPrinterEnabled ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={kitchenAutoPrint}
                        disabled={!kitchenPrinterEnabled}
                        onChange={e => setKitchenAutoPrint(e.target.checked)}
                        className="mt-0.5 rounded border-border h-4 w-4 shrink-0 accent-foreground"
                      />
                      <div>
                        <span className="text-xs font-medium text-foreground block">Auto-print normal KOT</span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed block mt-0.5">
                          Prints 1 ticket copy when an order arrives
                        </span>
                      </div>
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={handleTestPrintKitchen}
                    disabled={isTestingKitchen || !kitchenPrinterEnabled}
                    className="mt-5 h-9 flex items-center justify-center gap-1.5 px-3 rounded-lg border border-border bg-muted/40 hover:bg-muted text-foreground text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Printer className={`w-3.5 h-3.5 text-muted-foreground ${isTestingKitchen ? 'animate-spin' : ''}`} />
                    <span>{isTestingKitchen ? 'Printing test...' : kitchenPrinterEnabled ? 'Test Normal Kitchen' : 'Station Disabled'}</span>
                  </button>
                </div>

                {/* Station 2: Tandoor Kitchen Printer Card */}
                <div
                  className={`p-5 rounded-xl border flex flex-col justify-between transition-colors duration-150 ${
                    tandoorPrinterEnabled
                      ? 'border-border bg-background'
                      : 'border-border/70 bg-muted/30 opacity-80'
                  }`}
                >
                  <div className="flex flex-col gap-4">
                    <div className="flex items-start justify-between gap-3 pb-3 border-b border-border/60">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Flame className="w-4 h-4 text-muted-foreground shrink-0" strokeWidth={1.75} />
                        <div className="min-w-0">
                          <h3 className="font-medium text-sm text-foreground truncate">Tandoor Kitchen</h3>
                          <p className="text-[11px] text-muted-foreground truncate">Grill, rotis &amp; breads</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-mono text-muted-foreground">
                          {tandoorPrinterEnabled ? 'ON' : 'OFF'}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={tandoorPrinterEnabled}
                          aria-label="Toggle Tandoor Kitchen printer"
                          onClick={() => setTandoorPrinterEnabled(!tandoorPrinterEnabled)}
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            tandoorPrinterEnabled ? 'bg-foreground' : 'bg-muted-foreground/30'
                          }`}
                          title={tandoorPrinterEnabled ? 'Turn Tandoor printer OFF' : 'Turn Tandoor printer ON'}
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-background shadow-xs transition-transform duration-150 ${
                              tandoorPrinterEnabled ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {!tandoorPrinterEnabled && (
                      <p className="text-xs text-muted-foreground bg-muted/50 border border-border rounded-lg px-3 py-2">
                        Station disabled. Tandoor items automatically route to Normal Kitchen
                      </p>
                    )}

                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-foreground">Assigned printer</label>
                      <select
                        value={selectedTandoorPrinter}
                        onChange={e => setSelectedTandoorPrinter(e.target.value)}
                        disabled={!tandoorPrinterEnabled}
                        className="h-9 border border-border rounded-lg px-3 bg-background text-xs outline-none focus:border-foreground/50 font-normal disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <option value="">(None / Same as Normal Kitchen)</option>
                        {availablePrinters.map(p => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                      <span className="text-[11px] text-muted-foreground">
                        Device for tandoori dishes and breads
                      </span>
                    </div>

                    <label
                      className={`p-3 rounded-lg border border-border bg-muted/20 flex items-start gap-2.5 cursor-pointer select-none transition-colors hover:bg-muted/40 ${
                        !tandoorPrinterEnabled ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={tandoorAutoPrint}
                        disabled={!tandoorPrinterEnabled}
                        onChange={e => setTandoorAutoPrint(e.target.checked)}
                        className="mt-0.5 rounded border-border h-4 w-4 shrink-0 accent-foreground"
                      />
                      <div>
                        <span className="text-xs font-medium text-foreground block">Auto-print tandoor KOT</span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed block mt-0.5">
                          Prints tandoor items immediately on order placement
                        </span>
                      </div>
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={handleTestPrintTandoor}
                    disabled={isTestingTandoor || !tandoorPrinterEnabled}
                    className="mt-5 h-9 flex items-center justify-center gap-1.5 px-3 rounded-lg border border-border bg-muted/40 hover:bg-muted text-foreground text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Printer className={`w-3.5 h-3.5 text-muted-foreground ${isTestingTandoor ? 'animate-spin' : ''}`} />
                    <span>{isTestingTandoor ? 'Printing test...' : tandoorPrinterEnabled ? 'Test Tandoor Printer' : 'Station Disabled'}</span>
                  </button>
                </div>

                {/* Station 3: Front Desk / Cashier Printer Card */}
                <div
                  className={`p-5 rounded-xl border flex flex-col justify-between transition-colors duration-150 md:col-span-2 xl:col-span-1 ${
                    frontDeskPrinterEnabled
                      ? 'border-border bg-background'
                      : 'border-border/70 bg-muted/30 opacity-80'
                  }`}
                >
                  <div className="flex flex-col gap-4">
                    <div className="flex items-start justify-between gap-3 pb-3 border-b border-border/60">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Building2 className="w-4 h-4 text-muted-foreground shrink-0" strokeWidth={1.75} />
                        <div className="min-w-0">
                          <h3 className="font-medium text-sm text-foreground truncate">Front Desk</h3>
                          <p className="text-[11px] text-muted-foreground truncate">Cashier &amp; reception</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-mono text-muted-foreground">
                          {frontDeskPrinterEnabled ? 'ON' : 'OFF'}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={frontDeskPrinterEnabled}
                          aria-label="Toggle Front Desk printer"
                          onClick={() => setFrontDeskPrinterEnabled(!frontDeskPrinterEnabled)}
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            frontDeskPrinterEnabled ? 'bg-foreground' : 'bg-muted-foreground/30'
                          }`}
                          title={frontDeskPrinterEnabled ? 'Turn Front Desk printer OFF' : 'Turn Front Desk printer ON'}
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-background shadow-xs transition-transform duration-150 ${
                              frontDeskPrinterEnabled ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {!frontDeskPrinterEnabled && (
                      <p className="text-xs text-muted-foreground bg-muted/50 border border-border rounded-lg px-3 py-2">
                        Station disabled. Customer bills will not auto-print at reception
                      </p>
                    )}

                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-foreground">Assigned printer</label>
                      <select
                        value={selectedFrontDeskPrinter}
                        onChange={e => setSelectedFrontDeskPrinter(e.target.value)}
                        disabled={!frontDeskPrinterEnabled}
                        className="h-9 border border-border rounded-lg px-3 bg-background text-xs outline-none focus:border-foreground/50 font-normal disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <option value="">Default Windows Printer</option>
                        {availablePrinters.map(p => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                      <span className="text-[11px] text-muted-foreground">
                        Device for bills and tax invoices
                      </span>
                    </div>

                    <label
                      className={`p-3 rounded-lg border border-border bg-muted/20 flex items-start gap-2.5 cursor-pointer select-none transition-colors hover:bg-muted/40 ${
                        !frontDeskPrinterEnabled ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={frontDeskAutoPrint}
                        disabled={!frontDeskPrinterEnabled}
                        onChange={e => setFrontDeskAutoPrint(e.target.checked)}
                        className="mt-0.5 rounded border-border h-4 w-4 shrink-0 accent-foreground"
                      />
                      <div>
                        <span className="text-xs font-medium text-foreground block">Auto-print to front desk</span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed block mt-0.5">
                          Automatically prints customer bill on order arrival
                        </span>
                      </div>
                    </label>

                    {/* Front Desk Print Mode */}
                    <div className={`flex flex-col gap-1.5 ${!frontDeskPrinterEnabled ? 'opacity-50 pointer-events-none' : ''}`}>
                      <label className="text-xs font-medium text-foreground">Front desk print mode</label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={!frontDeskPrinterEnabled}
                          onClick={() => setFrontDeskPrintMode('kot_and_bill')}
                          className={`p-2.5 rounded-lg border text-left flex flex-col gap-0.5 transition-colors cursor-pointer ${
                            frontDeskPrintMode === 'kot_and_bill'
                              ? 'border-foreground bg-muted/60 text-foreground'
                              : 'border-border bg-background hover:bg-muted/30 text-muted-foreground'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-foreground">KOT + Bill</span>
                            {frontDeskPrintMode === 'kot_and_bill' && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-foreground" />
                            )}
                          </div>
                          <span className="text-[11px] text-muted-foreground leading-tight">
                            1 KOT + 1 Customer Bill
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={!frontDeskPrinterEnabled}
                          onClick={() => setFrontDeskPrintMode('bill_only')}
                          className={`p-2.5 rounded-lg border text-left flex flex-col gap-0.5 transition-colors cursor-pointer ${
                            frontDeskPrintMode === 'bill_only'
                              ? 'border-foreground bg-muted/60 text-foreground'
                              : 'border-border bg-background hover:bg-muted/30 text-muted-foreground'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-foreground">Bill Only</span>
                            {frontDeskPrintMode === 'bill_only' && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-foreground" />
                            )}
                          </div>
                          <span className="text-[11px] text-muted-foreground leading-tight">
                            1 Customer Bill copy only
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Auto Bill Timing */}
                    <div className={`flex flex-col gap-2 p-3 rounded-lg bg-muted/20 border border-border ${!frontDeskPrinterEnabled ? 'opacity-50 pointer-events-none' : ''}`}>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                          <label className="text-xs font-medium text-foreground">Auto-bill delay</label>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                          {autoBillDelayMinutes === 0 ? 'Insta (0m)' : `${autoBillDelayMinutes}m`}
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {(AUTO_BILL_TIMING_OPTIONS || []).map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={!frontDeskPrinterEnabled}
                            onClick={() => setAutoBillDelayMinutes(opt.value)}
                            className={`h-7 px-1 rounded-md border text-center font-medium text-[11px] tabular-nums transition-colors cursor-pointer ${
                              autoBillDelayMinutes === opt.value
                                ? 'border-foreground bg-foreground text-background'
                                : 'border-border bg-background hover:bg-muted text-foreground'
                            }`}
                            title={opt.desc}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleTestPrintFrontDesk}
                    disabled={isTestingFrontDesk || !frontDeskPrinterEnabled}
                    className="mt-5 h-9 flex items-center justify-center gap-1.5 px-3 rounded-lg border border-border bg-muted/40 hover:bg-muted text-foreground text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Printer className={`w-3.5 h-3.5 text-muted-foreground ${isTestingFrontDesk ? 'animate-spin' : ''}`} />
                    <span>{isTestingFrontDesk ? 'Printing test...' : frontDeskPrinterEnabled ? 'Test Front Desk' : 'Station Disabled'}</span>
                  </button>
                </div>
              </div>

              {/* Common Format & Receipt Styling */}
              <div className="border-t border-border pt-5 flex flex-col gap-4">
                <h3 className="font-medium text-sm text-foreground">Receipt format &amp; tax details</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-2">
                    <label className="text-xs font-medium text-foreground">Paper roll width</label>
                    <div className="flex h-10 rounded-lg border border-border p-1 bg-muted/40">
                      <button
                        type="button"
                        onClick={() => setPrinterPaperWidth('58mm')}
                        className={`flex-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                          printerPaperWidth === '58mm' ? 'bg-foreground text-background shadow-2xs' : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        58mm (2-inch)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPrinterPaperWidth('80mm')}
                        className={`flex-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                          printerPaperWidth === '80mm' ? 'bg-foreground text-background shadow-2xs' : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        80mm (3-inch)
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <label className="text-xs font-medium text-foreground">Receipt footer message</label>
                    <input
                      value={footerMessage}
                      onChange={e => setFooterMessage(e.target.value)}
                      type="text"
                      placeholder="Thank you for dining with us. Visit again."
                      className="h-10 border border-border rounded-lg px-3 bg-background text-foreground text-sm outline-none focus:border-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-2">
                    <label className="text-xs font-medium text-foreground">
                      GSTIN (required for Tax Invoice heading)
                    </label>
                    <input
                      value={gstin}
                      onChange={e => setGstin(e.target.value)}
                      type="text"
                      placeholder="e.g. 35AAAAA0000A1Z5"
                      className="h-10 border border-border rounded-lg px-3 bg-background text-foreground text-sm font-mono outline-none focus:border-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>

                  <div className="flex flex-col gap-2">
                    <label className="text-xs font-medium text-foreground">FSSAI license number</label>
                    <input
                      value={fssai}
                      onChange={e => setFssai(e.target.value)}
                      type="text"
                      placeholder="e.g. 10020031000123"
                      className="h-10 border border-border rounded-lg px-3 bg-background text-foreground text-sm font-mono outline-none focus:border-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-xs font-medium text-foreground flex items-center gap-1.5">
                    <QrCode className="w-3.5 h-3.5 text-muted-foreground" strokeWidth={1.75} />
                    <span>UPI ID for payment QR code</span>
                  </label>
                  <input
                    value={upiId}
                    onChange={e => setUpiId(e.target.value)}
                    type="text"
                    placeholder="e.g. 9933205840@okaxis"
                    className="h-10 border border-border rounded-lg px-3 bg-background text-foreground text-sm font-mono outline-none focus:border-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <span className="text-xs text-muted-foreground">
                    Prints a scannable payment QR code on customer bills when configured
                  </span>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Windows Desktop POS Client Application Section */}
        {(activeSettingsTab === 'all' || activeSettingsTab === 'desktop') && (
          <section className="bg-card border border-border rounded-xl shadow-2xs overflow-hidden">
            <div className="border-b border-border bg-muted/30 px-6 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-lg border border-border bg-background flex items-center justify-center shrink-0">
                  <Laptop className="w-4 h-4 text-foreground" strokeWidth={1.75} />
                </div>
                <div>
                  <h2 className="font-semibold text-base text-foreground leading-tight">
                    Windows POS Desktop Application
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Dedicated desktop terminal wrapper for silent local thermal printing
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-mono px-2.5 py-1 bg-background border border-border text-muted-foreground rounded-md shrink-0">
                Windows 10 / 11
              </span>
            </div>

            <div className="p-6 flex flex-col gap-5">
              {!isAppUnlocked ? (
                <div className="border border-border rounded-xl p-5 bg-muted/20 flex flex-col gap-3">
                  <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <Lock className="w-4 h-4 text-muted-foreground" strokeWidth={1.75} />
                    <span>Maintenance password required</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Enter your maintenance password to access POS terminal installers and launcher scripts
                  </p>

                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    <input
                      type="password"
                      value={downloadPassword}
                      onChange={e => {
                        setDownloadPassword(e.target.value);
                        setDownloadError('');
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') handleUnlockDownload();
                      }}
                      placeholder="Maintenance password"
                      className="flex-1 h-10 border border-border rounded-lg px-3.5 bg-background text-sm outline-none focus:border-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <button
                      type="button"
                      onClick={handleUnlockDownload}
                      className="h-10 inline-flex items-center justify-center gap-2 bg-foreground hover:bg-foreground/90 text-background font-medium text-xs px-5 rounded-lg transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      <span>Unlock Downloads</span>
                    </button>
                  </div>

                  {downloadError && (
                    <div className="flex items-center gap-2 text-xs text-rose-500 font-medium pt-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{downloadError}</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="border border-border rounded-xl p-5 bg-muted/15 flex flex-col gap-5">
                  <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-border/60">
                    <div className="flex items-center gap-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Unlocked for download</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAppUnlocked(false);
                        setDownloadPassword('');
                      }}
                      className="text-xs text-muted-foreground hover:text-foreground underline-offset-4 hover:underline cursor-pointer"
                    >
                      Lock section
                    </button>
                  </div>

                  <div className="flex flex-col gap-2">
                    <label className="text-xs font-medium text-foreground">Target live web app URL</label>
                    <input
                      type="url"
                      value={appUrl}
                      onChange={e => setAppUrl(e.target.value)}
                      placeholder="https://your-restaurant-domain.vercel.app"
                      className="h-10 border border-border rounded-lg px-3.5 bg-background text-sm font-mono outline-none focus:border-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <span className="text-xs text-muted-foreground">
                      Terminal client connects directly to this address for live billing and kitchen routing
                    </span>
                  </div>

                  <div className="flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleDownloadExe}
                        disabled={isDownloading}
                        className="h-10 inline-flex items-center gap-2 bg-foreground hover:bg-foreground/90 disabled:opacity-50 text-background px-4 rounded-lg font-medium text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {isDownloading ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        <span>{isDownloading ? 'Downloading...' : 'Download FlowPOS.exe'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadBat}
                        disabled={isDownloading}
                        className="h-10 inline-flex items-center gap-2 bg-background hover:bg-muted border border-border disabled:opacity-50 text-foreground px-4 rounded-lg font-medium text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Terminal className="w-3.5 h-3.5 text-muted-foreground" />
                        <span>{isDownloading ? 'Preparing...' : `Download ${(restaurantName || 'Hotel-POS').replace(/[^a-zA-Z0-9_-]/g, '_')}-POS.bat`}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadWindowsApp}
                        disabled={isDownloading}
                        className="h-10 inline-flex items-center gap-2 bg-background hover:bg-muted border border-border disabled:opacity-50 text-muted-foreground hover:text-foreground px-3.5 rounded-lg font-medium text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        title="Download complete zip archive"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download .zip bundle</span>
                      </button>

                      {/* Auto-update card (Electron shell only) */}
                      <div className="flex items-center justify-between flex-wrap gap-2 pt-4 border-t border-border/60">
                        <div className="flex flex-col gap-1">
                          <span className="text-sm font-medium text-foreground flex items-center gap-1.5">
                            <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" strokeWidth={1.75} />
                            <span>App Auto-Update</span>
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {isElectronEnv
                              ? `Version ${appVersion || 'unknown'}`
                              : 'Desktop auto-update is available only in the Electron desktop app.'}
                          </span>
                          {updateMessage && (
                            <span className="text-xs text-muted-foreground">{updateMessage}</span>
                          )}
                          {updateProgress > 0 && updateStatus === 'downloading' && (
                            <div className="w-48 h-1.5 bg-border rounded overflow-hidden">
                              <div className="h-full bg-foreground" style={{ width: `${updateProgress}%` }}></div>
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {isElectronEnv && (
                            <>
                              {updateStatus === 'checking' && (
                                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                  <span>Checking for updates...</span>
                                </div>
                              )}
                              {updateStatus === 'downloading' && (
                                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                  <span>Downloading update... {Math.round(updateProgress)}%</span>
                                </div>
                              )}
                              {updateStatus === 'available' && !isDownloading && (
                                <>
                                  <button
                                    type="button"
                                    onClick={handleDownloadUpdate}
                                    disabled={isDownloading}
                                    className="h-9 inline-flex items-center gap-1.5 bg-foreground hover:bg-foreground/90 text-background px-3 rounded-lg font-medium text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>Update Now</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setUpdateStatus('uptodate');
                                      setUpdateMessage('Update dismissed. Will check again later.');
                                    }}
                                    className="h-9 inline-flex items-center gap-1.5 bg-background hover:bg-muted border border-border text-foreground px-3 rounded-lg font-medium text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    <span>Later</span>
                                  </button>
                                </>
                              )}
                              {updateStatus === 'downloaded' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={handleInstallUpdate}
                                    disabled={isDownloading}
                                    className="h-9 inline-flex items-center gap-1.5 bg-foreground hover:bg-foreground/90 text-background px-3 rounded-lg font-medium text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    <ArrowRight className="w-3.5 h-3.5" />
                                    <span>Install Update</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setUpdateStatus('idle');
                                      setUpdateMessage('Update pending installation.');
                                    }}
                                    className="h-9 inline-flex items-center gap-1.5 bg-background hover:bg-muted border border-border text-foreground px-3 rounded-lg font-medium text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    <span>Later</span>
                                  </button>
                                </>
                              )}
                              {updateStatus === 'uptodate' && (
                                <button
                                  type="button"
                                  onClick={handleCheckForUpdate}
                                  disabled={isDownloading}
                                  className="h-9 inline-flex items-center gap-1.5 bg-background hover:bg-muted border border-border text-foreground px-3 rounded-lg font-medium text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>Check for Updates</span>
                                </button>
                              )}
                              {updateStatus === 'error' && (
                                <button
                                  type="button"
                                  onClick={handleCheckForUpdate}
                                  disabled={isDownloading}
                                  className="h-9 inline-flex items-center gap-1.5 bg-foreground hover:bg-foreground/90 text-background px-3 rounded-lg font-medium text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>Retry</span>
                                </button>
                              )}
                            </>
                          )}
                          {!isElectronEnv && (
                            <span className="text-xs text-muted-foreground">Not in Electron</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <span className="text-xs text-muted-foreground">
                      Includes one-time printer selection, desktop shortcut registration, and silent spooler printing
                    </span>
                  </div>

                  {downloadSuccess && (
                    <div className="p-3 bg-emerald-500/10 border border-emerald-500/25 rounded-lg text-emerald-700 dark:text-emerald-300 text-xs font-medium flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{downloadSuccess}</span>
                    </div>
                  )}

                  {downloadError && (
                    <div className="p-3 bg-rose-500/10 border border-rose-500/25 rounded-lg text-rose-600 dark:text-rose-400 text-xs font-medium flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{downloadError}</span>
                    </div>
                  )}

                  {/* Feature Highlights */}
                  <div className="pt-4 border-t border-border/60 flex flex-col gap-3">
                    <span className="text-xs font-medium text-foreground flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-muted-foreground" strokeWidth={1.75} />
                      <span>v3.0.0 Architecture Upgrade</span>
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-lg border border-border bg-background flex flex-col gap-1">
                        <span className="font-medium text-foreground text-xs flex items-center gap-1.5">
                          <Database className="w-3.5 h-3.5 text-emerald-500" />
                          Offline SQLite
                        </span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed">
                          Full local database with auto backup/sync every 30 minutes - handles 100-200 orders/hour offline
                        </span>
                      </div>
                      <div className="p-3.5 rounded-lg border border-border bg-background flex flex-col gap-1">
                        <span className="font-medium text-foreground text-xs flex items-center gap-1.5">
                          <Cloud className="w-3.5 h-3.5 text-emerald-500" />
                          MongoDB Sync
                        </span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed">
                          Cloud backup for QR orders and disaster recovery - sync runs automatically
                        </span>
                      </div>
                      <div className="p-3.5 rounded-lg border border-border bg-background flex flex-col gap-1">
                        <span className="font-medium text-foreground text-xs flex items-center gap-1.5">
                          <Shield className="w-3.5 h-3.5 text-emerald-500" />
                          Offline-First
                        </span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed">
                          Zero-downtime operation - works offline, auto-syncs when connection restored
                        </span>
                      </div>
                      <div className="p-3.5 rounded-lg border border-border bg-background flex flex-col gap-1">
                        <span className="font-medium text-foreground text-xs flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-emerald-500" />
                          Auto Backup
                        </span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed">
                          Database backup every 30 minutes with manual sync option anytime
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Setup Steps */}
                  <div className="pt-4 border-t border-border/60 flex flex-col gap-3">
                    <span className="text-xs font-medium text-foreground flex items-center gap-1.5">
                      <Keyboard className="w-3.5 h-3.5 text-muted-foreground" strokeWidth={1.75} />
                      <span>One-time terminal setup</span>
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-lg border border-border bg-background flex flex-col gap-1">
                        <span className="font-medium text-foreground text-xs">1. Download launcher</span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed">
                          Save the <code className="font-mono text-foreground">.bat</code> file on any cashier or kitchen Windows PC
                        </span>
                      </div>
                      <div className="p-3.5 rounded-lg border border-border bg-background flex flex-col gap-1">
                        <span className="font-medium text-foreground text-xs">2. Bind local printer</span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed">
                          Detects installed thermal printers once (press 1–9 to assign) for zero-popup printing
                        </span>
                      </div>
                      <div className="p-3.5 rounded-lg border border-border bg-background flex flex-col gap-1">
                        <span className="font-medium text-foreground text-xs">3. Register shortcut key</span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed">
                          Creates a desktop icon bound to{' '}
                          <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-muted border border-border rounded text-foreground">
                            Ctrl + Alt + P
                          </kbd>
                        </span>
                      </div>
                      <div className="p-3.5 rounded-lg border border-border bg-background flex flex-col gap-1">
                        <span className="font-medium text-foreground text-xs">4. Instant daily launch</span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed">
                          Future launches skip setup and open Admin &amp; POS with silent thermal printing
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Danger Zone & Database Console */}
        {(activeSettingsTab === 'all' || activeSettingsTab === 'profile' || activeSettingsTab === 'danger') && (
          <section className="bg-card border-2 border-red-500/30 rounded-2xl shadow-xs overflow-hidden mt-6">
            <div className="border-b border-red-500/20 bg-red-500/5 px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <div>
                  <h2 className="font-bold text-lg">Danger Zone</h2>
                  <p className="text-xs text-muted-foreground">High-privilege system controls and emergency maintenance</p>
                </div>
              </div>
            </div>

            <div className="p-6 flex flex-col gap-6 divide-y divide-border/60">
              {/* 1. Site Maintenance Mode */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6">
                <div>
                  <span className="text-sm font-bold block text-foreground">Site Under Maintenance</span>
                  <span className="text-xs text-muted-foreground">Take the public website offline for visitors while keeping POS operational. Password required.</span>
                </div>
                <button 
                  onClick={handleMaintenanceToggleClick} 
                  className={`px-4 py-2.5 rounded-xl font-bold text-xs shadow-xs transition-all active:scale-95 cursor-pointer shrink-0 ${isMaintenanceMode ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-muted hover:bg-muted/80 text-foreground border border-border'}`}
                >
                  {isMaintenanceMode ? 'Turn Off Maintenance' : 'Turn On Maintenance'}
                </button>
              </div>
              
              {showPasswordPrompt && (
                <div className="p-4 border border-border rounded-xl bg-muted/30 mb-2">
                  <label className="text-xs font-bold block mb-2 text-foreground">Enter Maintenance Password:</label>
                  <div className="flex gap-2">
                    <input 
                      type="password" 
                      value={maintenancePassword}
                      onChange={(e) => setMaintenancePassword(e.target.value)}
                      className="border border-border rounded-xl px-3 py-2 text-sm bg-background text-foreground outline-none focus:border-red-500 flex-1"
                      placeholder="Password"
                    />
                    <button 
                      onClick={handleConfirmMaintenance}
                      className="bg-red-600 text-white px-4 py-2 rounded-xl font-bold text-xs hover:bg-red-700 transition-all cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button 
                      onClick={() => setShowPasswordPrompt(false)}
                      className="bg-muted text-muted-foreground hover:text-foreground px-4 py-2 rounded-xl font-bold text-xs border border-border transition-all cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* 2. Advanced System Controls (Reveals Database Console upon password verification) */}
              <div className="pt-6 flex flex-col gap-4">
                {!isDbUnlocked ? (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <span className="text-sm font-bold block text-foreground">Advanced System Controls</span>
                        <span className="text-xs text-muted-foreground">Access maintenance console with your security credentials.</span>
                      </div>
                      <button 
                        type="button"
                        onClick={() => {
                          setShowDbPasswordPrompt(!showDbPasswordPrompt);
                          setDbUnlockError('');
                        }} 
                        className="bg-muted hover:bg-muted/80 text-foreground border border-border px-4 py-2.5 rounded-xl font-bold text-xs shadow-xs transition-all active:scale-95 cursor-pointer shrink-0"
                      >
                        {showDbPasswordPrompt ? 'Cancel' : 'Unlock Controls'}
                      </button>
                    </div>

                    {showDbPasswordPrompt && (
                      <div className="p-4 border border-border rounded-xl bg-muted/30">
                        <label className="text-xs font-bold block mb-2 text-foreground">Enter Maintenance Password:</label>
                        <div className="flex gap-2">
                          <input 
                            type="password" 
                            value={dbPassword}
                            onChange={(e) => setDbPassword(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleUnlockDatabase();
                            }}
                            className="border border-border rounded-xl px-3 py-2 text-sm bg-background text-foreground outline-none focus:border-red-500 flex-1"
                            placeholder="Password"
                          />
                          <button 
                            type="button"
                            onClick={handleUnlockDatabase}
                            disabled={isVerifyingDbPass}
                            className="bg-red-600 text-white px-4 py-2 rounded-xl font-bold text-xs hover:bg-red-700 transition-all cursor-pointer disabled:opacity-50"
                          >
                            {isVerifyingDbPass ? 'Verifying...' : 'Confirm'}
                          </button>
                          <button 
                            type="button"
                            onClick={() => {
                              setShowDbPasswordPrompt(false);
                              setDbUnlockError('');
                              setDbPassword('');
                            }}
                            className="bg-muted text-muted-foreground hover:text-foreground px-4 py-2 rounded-xl font-bold text-xs border border-border transition-all cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                        {dbUnlockError && (
                          <span className="text-xs text-red-500 font-medium block mt-2">{dbUnlockError}</span>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  /* Unlocked: Reveals MongoDB Atlas & 512 MB Storage Engine Dashboard */
                  <div className="flex flex-col gap-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Database className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                        <div>
                          <h3 className="font-bold text-base text-foreground">MongoDB Atlas & 512 MB Storage Engine</h3>
                          <p className="text-xs text-muted-foreground">Multi-outlet storage, 1-Year retention guarantee, and 85% emergency auto-pruner</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                            dbMetrics?.connected
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                              : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${dbMetrics?.connected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
                          {dbMetrics?.connected ? 'Atlas Cluster Connected' : 'Local File / Redis Fallback'}
                        </span>
                        <button
                          type="button"
                          onClick={loadDbMetrics}
                          disabled={isLoadingDbMetrics}
                          className="p-1.5 rounded-lg border border-border hover:bg-muted text-muted-foreground hover:text-foreground transition-all cursor-pointer"
                          title="Refresh Database Metrics"
                        >
                          <RefreshCw className={`w-4 h-4 ${isLoadingDbMetrics ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsDbUnlocked(false);
                            setShowDbPasswordPrompt(false);
                            setDbPassword('');
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-muted/40 hover:bg-muted text-xs font-bold text-muted-foreground hover:text-foreground transition-all cursor-pointer"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>Lock Console</span>
                        </button>
                      </div>
                    </div>
                    {/* Storage Capacity Gauge */}
                    <div className="p-4 rounded-xl border border-border/80 bg-muted/10 flex flex-col gap-3">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <div className="flex items-center gap-1.5 text-foreground">
                          <HardDrive className="w-4 h-4 text-blue-600" />
                          <span>Atlas M0 Free Tier Storage Usage</span>
                        </div>
                        <span className="font-mono text-muted-foreground">
                          {dbMetrics?.totalSizeMB ?? 0} MB / 512 MB ({dbMetrics?.usagePercentage ?? 0}%)
                        </span>
                      </div>

                      {/* Progress bar */}
                      <div className="w-full h-3 bg-muted rounded-full overflow-hidden p-0.5 border border-border/60">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            (dbMetrics?.usagePercentage ?? 0) >= 85
                              ? 'bg-red-500'
                              : (dbMetrics?.usagePercentage ?? 0) >= 65
                              ? 'bg-amber-500'
                              : 'bg-blue-600'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(1, dbMetrics?.usagePercentage ?? 2))}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>Safety Threshold: 85% (435 MB)</span>
                        <span className="font-medium text-foreground">
                          {Math.max(0, 512 - (dbMetrics?.totalSizeMB ?? 0)).toFixed(1)} MB Available
                        </span>
                      </div>

                      {dbMetrics?.isAbove85Percent && (
                        <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>
                            <strong>Capacity Alert:</strong> Database storage has crossed 85%! Emergency 30-day block pruning will automatically activate for records older than 365 days.
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Metrics Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="p-3.5 rounded-xl border border-border/70 bg-card flex flex-col">
                        <span className="text-xs text-muted-foreground font-medium">Active orders</span>
                        <span className="text-xl font-semibold font-mono tabular-nums text-foreground mt-1">{dbMetrics?.activeOrdersCount ?? 0}</span>
                        <span className="text-[10px] text-muted-foreground mt-0.5">Live tables & kitchen</span>
                      </div>
                      <div className="p-3.5 rounded-xl border border-border/70 bg-card flex flex-col">
                        <span className="text-xs text-muted-foreground font-medium">Archived orders</span>
                        <span className="text-xl font-semibold font-mono tabular-nums text-foreground mt-1">{dbMetrics?.historicalOrdersCount ?? 0}</span>
                        <span className="text-[10px] text-muted-foreground mt-0.5">In 365-day archive</span>
                      </div>
                      <div className="p-3.5 rounded-xl border border-border/70 bg-card flex flex-col">
                        <span className="text-xs text-muted-foreground font-medium">Daily reports</span>
                        <span className="text-xl font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">{dbMetrics?.dailyReportsCount ?? 0}</span>
                        <span className="text-[10px] text-muted-foreground mt-0.5">Permanent rollups</span>
                      </div>
                      <div className="p-3.5 rounded-xl border border-border/70 bg-card flex flex-col">
                        <span className="text-xs text-muted-foreground font-medium">Oldest order</span>
                        <span className="text-sm font-semibold text-foreground mt-2 font-mono truncate">{dbMetrics?.oldestOrderDate || 'No past orders'}</span>
                        <span className="text-[10px] text-muted-foreground mt-0.5">Retention tracking</span>
                      </div>
                    </div>

                    {/* 1-Year Retention Guarantee Banner */}
                    <div className="p-4 rounded-xl border border-blue-500/20 bg-blue-500/5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div className="p-2 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 shrink-0">
                          <ShieldCheck className="w-5 h-5" />
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <span className="font-bold text-sm text-foreground">Strict 1-Year Data Protection Guarantee</span>
                          <span className="text-xs text-muted-foreground leading-relaxed">
                            All orders younger than 365 days are locked and protected from deletion. Nightly at 02:00 AM, the system rolls off Day 366+ data. Daily Z-reports and sales analytics are kept permanently.
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleRunRetentionCheck}
                        disabled={isPruningDb}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs hover:shadow-md transition-all active:scale-95 shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <Clock className={`w-3.5 h-3.5 ${isPruningDb ? 'animate-spin' : ''}`} />
                        <span>{isPruningDb ? 'Checking...' : 'Run Retention Check'}</span>
                      </button>
                    </div>

                    {pruneResultMsg && (
                      <div className="p-3 rounded-lg border border-border bg-muted/30 text-xs font-mono text-foreground flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-blue-600 shrink-0" />
                        <span>{pruneResultMsg}</span>
                      </div>
                    )}

                    {/* Manual Cloud & SQLite Backup */}
                    <div className="p-4 rounded-xl border border-indigo-500/30 bg-indigo-500/5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 shrink-0">
                          <HardDrive className="w-5 h-5" />
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <span className="font-bold text-sm text-foreground">Manual SQLite &amp; MongoDB Cloud Backup</span>
                          <span className="text-xs text-muted-foreground leading-relaxed">
                            Creates an immediate local SQLite snapshot and syncs all orders, Z-reports, menu items, and settings with MongoDB Atlas.
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          setIsRunningBackup(true);
                          setBackupMsg('');
                          try {
                            if (typeof window !== 'undefined' && (window as any).electronAPI?.sqliteBackup) {
                              await (window as any).electronAPI.sqliteBackup().catch(() => null);
                            }
                            const res = await fetch('/api/admin/manual-backup', { method: 'POST', cache: 'no-store' });
                            const data = await res.json();
                            if (data?.success) {
                              setBackupMsg(`Backup complete: ${data.pushedOrders ?? 0} orders & ${data.pushedReports ?? 0} reports synced to MongoDB${data.sqliteBackupPath ? ' + local SQLite snapshot saved' : ''}.`);
                            } else {
                              setBackupMsg(`Backup error: ${data?.error || 'Unknown error'}`);
                            }
                          } catch (err: any) {
                            setBackupMsg(`Backup error: ${err?.message || 'Network error'}`);
                          } finally {
                            setIsRunningBackup(false);
                          }
                        }}
                        disabled={isRunningBackup}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs hover:shadow-md transition-all active:scale-95 shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isRunningBackup ? 'animate-spin' : ''}`} />
                        <span>{isRunningBackup ? 'Backing Up...' : 'Backup & Sync Now'}</span>
                      </button>
                    </div>

                    {backupMsg && (
                      <div className="p-3 rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-xs font-mono text-indigo-800 dark:text-indigo-200 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span>{backupMsg}</span>
                      </div>
                    )}

                    {/* Invoice Sequence Counter Reset Tool */}
                    <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div className="p-2 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0">
                          <Receipt className="w-5 h-5" />
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <span className="font-bold text-sm text-foreground">Production Invoice Counter Reset</span>
                          <span className="text-xs text-muted-foreground leading-relaxed">
                            Resets the atomic bill sequence in MongoDB Atlas so client launch starts fresh at <strong>INV-001</strong>.
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleResetInvoiceCounter}
                        disabled={isResettingCounter}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs hover:shadow-md transition-all active:scale-95 shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isResettingCounter ? 'animate-spin' : ''}`} />
                        <span>{isResettingCounter ? 'Resetting...' : 'Reset to INV-001'}</span>
                      </button>
                    </div>

                    {counterResetMsg && (
                      <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs font-mono text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>{counterResetMsg}</span>
                      </div>
                    )}

                    {/* Multi-Month Financial Audit & Data Export Tools */}
                    <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 flex flex-col gap-3">
                      <div className="flex items-start gap-3">
                        <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0">
                          <FileSpreadsheet className="w-5 h-5" />
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <span className="font-bold text-sm text-foreground">Financial Audit &amp; 6-Month Data Download</span>
                          <span className="text-xs text-muted-foreground leading-relaxed">
                            Export certified financial reports, shift rollups, and comprehensive order transaction logs for auditing and accounts.
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-emerald-500/20">
                        <a
                          href="/api/admin/reports/download?range=6months"
                          download
                          className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-all active:scale-95 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>6-Month Audit (.CSV)</span>
                        </a>

                        <a
                          href="/api/admin/reports/download?range=6months&type=orders"
                          download
                          className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition-all active:scale-95 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>6-Month Orders Log (.CSV)</span>
                        </a>

                        <a
                          href="/api/admin/reports/download?range=all"
                          download
                          className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-bold shadow-xs transition-all active:scale-95 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>All-Time Records (.CSV)</span>
                        </a>
                      </div>
                    </div>

                    {/* Multi-Outlet Configuration Note */}
                    <div className="p-3.5 rounded-xl border border-border/70 bg-card flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold text-foreground block">Current Outlet Scope:</span>
                        <span className="text-muted-foreground">Data isolated under outlet ID: <code>{process.env.NEXT_PUBLIC_RESTAURANT_ID || 'shifa-hotel'}</code></span>
                      </div>
                      <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2.5 py-1 rounded-md border border-blue-500/20">
                        Multi-Outlet Ready
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        <div className="flex justify-end pt-4 pb-8">
          <button onClick={handleSave} className="flex items-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground px-6 py-2.5 rounded-xl font-semibold text-xs shadow-xs transition-all active:scale-95 cursor-pointer">
            <Save className="w-4 h-4" />
            <span>Save All Settings</span>
          </button>
        </div>
      </div>

      {/* Table QR Codes Generator Modal */}
      {isTableQrModalOpen && (
        <TableQrModal
          isOpen={isTableQrModalOpen}
          onClose={() => setIsTableQrModalOpen(false)}
          tableCount={Number(tableCount) || 10}
          restaurantName={restaurantName || 'FlowPOS'}
        />
      )}
    </div>
  );
}
