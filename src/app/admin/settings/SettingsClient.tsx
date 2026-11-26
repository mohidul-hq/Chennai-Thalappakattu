'use client';

import { useState, useEffect } from 'react';
import { Save, Gift, Sparkles, Store, MapPin, Users, User, UserCheck, X, Plus, Phone, FileText, FileSpreadsheet, Printer, QrCode, Receipt, Calculator, Monitor, Download, Lock, Unlock, CheckCircle2, AlertCircle, Laptop, Play, Terminal, Keyboard, ChefHat, Flame, UtensilsCrossed, Building2, Zap, ArrowRight, RefreshCw, Sliders, Database, HardDrive, ShieldCheck, Clock } from 'lucide-react';
import { updateSettings, uploadImage, toggleMaintenanceMode, getInstalledWindowsPrinters, verifyMaintenancePassword, getDatabaseMetricsAction, triggerDatabaseRetentionAction, resetInvoiceSequence } from '@/app/actions';
import { saveStoredPrinterConfig, getStoredPrinterConfig } from '@/lib/printer/printerStorage';
import { AUTO_BILL_TIMING_OPTIONS } from '@/lib/printer/types';
import { PrinterService } from '@/lib/printer/PrinterService';
import TableQrModal from '@/components/admin/TableQrModal';
import { OfflineStorage } from '@/lib/offline/offlineStorage';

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
  const [defaultTaxEnabled, setDefaultTaxEnabled] = useState<boolean>(settings.pos?.defaultTaxEnabled ?? false);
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
          taxRate: Number(taxRate) || 5,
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
          taxRate: Number(taxRate) || 5,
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

  useEffect(() => {
    refreshPrinters();
    if (typeof window !== 'undefined') {
      setAppUrl(window.location.origin);
    }
  }, []);

  // Windows Desktop POS App download state
  const [appUrl, setAppUrl] = useState<string>('');
  const [downloadPassword, setDownloadPassword] = useState<string>('');
  const [isAppUnlocked, setIsAppUnlocked] = useState<boolean>(false);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [downloadError, setDownloadError] = useState<string>('');
  const [downloadSuccess, setDownloadSuccess] = useState<string>('');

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
    setDownloadSuccess('Preparing FlowPOS.exe download...');

    try {
      // 1. Check for multi-part binary in public/downloads (100% reliable across all CDNs)
      const metaRes = await fetch('/downloads/flowpos-meta.json?v=' + Date.now()).catch(() => null);
      if (metaRes && metaRes.ok) {
        const meta = await metaRes.json().catch(() => null);
        const parts: string[] = meta?.parts || [];
        if (parts.length > 0) {
          const buffers: Uint8Array[] = [];
          for (let i = 0; i < parts.length; i++) {
            setDownloadSuccess(`Downloading FlowPOS.exe (Part ${i + 1}/${parts.length})...`);
            const partRes = await fetch(`/downloads/${parts[i]}`);
            if (!partRes.ok) {
              throw new Error(`Failed to load ${parts[i]}`);
            }
            const buf = await partRes.arrayBuffer();
            buffers.push(new Uint8Array(buf));
          }

          setDownloadSuccess('Assembling FlowPOS.exe installer...');
          const combinedBlob = new Blob(buffers as any, { type: 'application/vnd.microsoft.portable-executable' });
          const url = window.URL.createObjectURL(combinedBlob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'FlowPOS.exe';
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.URL.revokeObjectURL(url);
          setDownloadSuccess('FlowPOS.exe downloaded successfully! Run to install on Windows 10 & 11.');
          setTimeout(() => setDownloadSuccess(''), 8000);
          return;
        }
      }

      // 2. Direct streaming fallback via API
      const downloadUrl = `/api/download-app?token=${encodeURIComponent(downloadPassword.trim())}&v=${Date.now()}`;
      const res = await fetch(downloadUrl);
      if (!res.ok) {
        const errText = await res.text().catch(() => 'Download failed');
        throw new Error(errText);
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'FlowPOS.exe';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setDownloadSuccess('FlowPOS.exe download started! Ready for Windows 10 & 11.');
      setTimeout(() => setDownloadSuccess(''), 7000);
    } catch (err: any) {
      setDownloadError(err.message || 'Download error');
    } finally {
      setIsDownloading(false);
    }
  };

  const [showDietary, setShowDietary] = useState(settings.showDietary ?? true);
  const [showTodaySpecial, setShowTodaySpecial] = useState(settings.showTodaySpecial ?? false);
  const [showPopularDishes, setShowPopularDishes] = useState(settings.showPopularDishes ?? true);
  const [acceptOrders, setAcceptOrders] = useState(settings.acceptOrders ?? false);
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
      gstin,
      fssai,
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
        taxRate: Number(taxRate) || 5,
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
      upiId,
      gstin,
      fssai,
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
      <div className="sticky top-16 lg:top-18 z-20 bg-background/95 backdrop-blur-md py-2 border-b border-border/60 -mx-2 px-2 sm:mx-0 sm:px-0">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {[
            { id: 'all', label: 'All Settings', icon: Sliders },
            { id: 'profile', label: 'Profile & Brand', icon: Store },
            { id: 'pos', label: 'POS & Billing', icon: Receipt },
            { id: 'printers', label: 'Thermal Printers', icon: Printer },
            { id: 'desktop', label: 'Windows Desktop App', icon: Laptop },
            { id: 'danger', label: 'Danger Zone & DB', icon: AlertCircle },
          ].map(tab => {
            const Icon = tab.icon;
            const isActive = activeSettingsTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveSettingsTab(tab.id as any)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-primary text-primary-foreground font-semibold shadow-xs'
                    : 'bg-card hover:bg-muted text-muted-foreground hover:text-foreground border border-border'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-6">
        {/* Grand Opening Offer Control Banner */}
        <section className="bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-rose-500/10 border-2 border-orange-500/30 rounded-2xl shadow-xs overflow-hidden">
          <div className="p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#FF5722] to-[#E63946] text-white flex items-center justify-center shrink-0 shadow-xs">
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
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#FF5722] focus:ring-offset-2 ${
                  openingOfferEnabled ? 'bg-gradient-to-r from-[#FF5722] to-[#E63946]' : 'bg-muted'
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

        <section className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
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

        <section className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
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

        <section className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
          <div className="border-b border-border bg-muted/20 px-6 py-4 flex items-center gap-2">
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

        <section className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
          <div className="border-b border-border bg-muted/20 px-6 py-4 flex items-center gap-2">
            <h2 className="font-semibold text-lg">Social Media & Reviews</h2>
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
          <section className="bg-card border border-border rounded-2xl shadow-xs overflow-hidden">
            <div className="border-b border-border bg-muted/20 px-6 py-4 flex items-center gap-2">
              <Receipt className="w-5 h-5 text-blue-600" />
              <h2 className="font-semibold text-lg">POS Counter Preferences</h2>
            </div>

          <div className="p-6 flex flex-col gap-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Number of Tables */}
              <div className="grid gap-2">
                <label className="text-sm font-medium">Number of Dine-In Tables</label>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={tableCount}
                  onChange={e => setTableCount(Math.max(1, parseInt(e.target.value) || 1))}
                  className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary font-bold"
                />
                <span className="text-xs text-muted-foreground">
                  Generates T1 through T{tableCount} table buttons on your POS billing counter.
                </span>
                <button
                  type="button"
                  onClick={() => setIsTableQrModalOpen(true)}
                  className="mt-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-md bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800 text-xs font-bold hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors w-fit"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Generate & Print Table QR Codes</span>
                </button>
              </div>

              {/* Default Payment Method */}
              <div className="grid gap-2">
                <label className="text-sm font-medium">Default Mode of Payment</label>
                <div className="flex rounded-md border border-border p-1 bg-muted/20">
                  {(['Cash', 'UPI', 'Card'] as const).map(mode => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setDefaultPaymentMode(mode)}
                      className={`flex-1 py-1.5 rounded text-xs font-bold transition-all ${
                        defaultPaymentMode === mode
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {mode === 'UPI' ? 'UPI QR' : mode}
                    </button>
                  ))}
                </div>
                <span className="text-xs text-muted-foreground">
                  Pre-selected payment mode when creating a new bill.
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              {/* Default Tax / GST Status */}
              <div className="grid gap-2">
                <label className="text-sm font-medium">Default GST / Tax Setting</label>
                <div className="flex items-center h-full pt-1">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={defaultTaxEnabled}
                      onChange={e => setDefaultTaxEnabled(e.target.checked)}
                      className="rounded border-border text-blue-600 h-4 w-4"
                    />
                    <span className="text-sm font-medium">
                      Enable {taxRate}% GST by default on POS orders
                    </span>
                  </label>
                </div>
              </div>

              {/* GST Tax Rate */}
              <div className="grid gap-2">
                <label className="text-sm font-medium">GST Tax Rate (%)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max="28"
                    value={taxRate}
                    onChange={e => setTaxRate(Number(e.target.value) || 0)}
                    className="w-24 border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary font-bold"
                  />
                  <span className="text-sm text-muted-foreground">%</span>
                </div>
              </div>
            </div>

            {/* Waiters & Service Staff Configuration */}
            <div className="pt-4 border-t border-border flex flex-col gap-3">
              <div>
                <label className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-blue-600" />
                  <span>Waiters &amp; Service Staff</span>
                </label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Add waiter names to assign them to tables during POS billing and display their name on printed receipts.
                </p>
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
                  className="flex-1 border border-border rounded-lg px-3 py-2 bg-background text-foreground text-xs outline-none focus:border-primary font-medium"
                />
                <button
                  type="button"
                  onClick={handleAddWaiter}
                  disabled={!newWaiterInput.trim()}
                  className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold transition-all shadow-xs shrink-0 cursor-pointer"
                >
                  + Add Waiter
                </button>
                {waiterSaveFeedback && (
                  <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 animate-in fade-in duration-200 shrink-0">
                    ✓ {waiterSaveFeedback}
                  </span>
                )}
              </div>

              {/* Waiters Badges List */}
              {waiters.length === 0 ? (
                <div className="text-xs text-muted-foreground bg-muted/30 border border-dashed border-border rounded-xl p-3 flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-muted-foreground/60 shrink-0" />
                  <span>No waiters added yet. Add staff members above to quickly assign them at the POS counter.</span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {waiters.map(waiter => (
                    <span
                      key={waiter}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200 text-xs font-bold shadow-2xs"
                    >
                      <User className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                      <span>{waiter}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveWaiter(waiter)}
                        className="text-blue-500 hover:text-red-600 p-0.5 rounded-full hover:bg-blue-100 dark:hover:bg-blue-900 transition-colors cursor-pointer"
                        title={`Remove ${waiter}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  <span className="text-[11px] text-muted-foreground font-mono ml-1">
                    ({waiters.length} staff member{waiters.length === 1 ? '' : 's'})
                  </span>
                </div>
              )}
            </div>
          </div>

            {/* Core Keyboard Navigation & Shortcuts Table */}
            <div className="pt-2">
              <div className="flex items-center justify-between pb-2 mb-3 border-b border-border">
                <div className="flex items-center gap-2">
                  <Keyboard className="w-4 h-4 text-[#c59b27]" />
                  <h3 className="font-bold text-sm text-foreground">Core Keyboard Shortcuts &amp; Navigation</h3>
                </div>
                <span className="text-[11px] text-muted-foreground font-mono">Zero-Mouse Terminal Operations</span>
              </div>

              <div className="border border-border rounded-xl overflow-hidden bg-card shadow-2xs">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#0b132b] text-white border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider">
                      <th className="py-2.5 px-3">Action / Operation</th>
                      <th className="py-2.5 px-3">Shortcut Key</th>
                      <th className="py-2.5 px-3">Execution Scope</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/80">
                    <tr className="hover:bg-muted/40 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-foreground">Operations Dashboard</td>
                      <td className="py-2.5 px-3"><kbd className="px-2 py-0.5 rounded font-mono font-bold bg-muted border border-border text-foreground">F1 / Alt+1</kbd></td>
                      <td className="py-2.5 px-3 text-muted-foreground">Universal / Global Navigation</td>
                    </tr>
                    <tr className="hover:bg-muted/40 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-foreground">POS Billing Terminal</td>
                      <td className="py-2.5 px-3"><kbd className="px-2 py-0.5 rounded font-mono font-bold bg-[#c59b27] text-slate-950">F2 / Alt+2</kbd></td>
                      <td className="py-2.5 px-3 text-muted-foreground">Direct Billing &amp; Counter Checkout</td>
                    </tr>
                    <tr className="hover:bg-muted/40 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-foreground">Kitchen Queue &amp; Live Orders</td>
                      <td className="py-2.5 px-3"><kbd className="px-2 py-0.5 rounded font-mono font-bold bg-muted border border-border text-foreground">F3 / Alt+3</kbd></td>
                      <td className="py-2.5 px-3 text-muted-foreground">Live KOT Tracking &amp; Prep Timer</td>
                    </tr>
                    <tr className="hover:bg-muted/40 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-foreground">Floor Plan &amp; Table Manager</td>
                      <td className="py-2.5 px-3"><kbd className="px-2 py-0.5 rounded font-mono font-bold bg-muted border border-border text-foreground">F4 / Alt+4</kbd></td>
                      <td className="py-2.5 px-3 text-muted-foreground">Visual Table Seating &amp; Status</td>
                    </tr>
                    <tr className="hover:bg-muted/40 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-foreground">Complete &amp; Settle Bill</td>
                      <td className="py-2.5 px-3"><kbd className="px-2 py-0.5 rounded font-mono font-bold bg-[#c59b27] text-slate-950">F9 / Ctrl+Enter</kbd></td>
                      <td className="py-2.5 px-3 text-muted-foreground">POS Cart Checkout &amp; Thermal Print</td>
                    </tr>
                    <tr className="hover:bg-muted/40 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-foreground">Fire KOT to Kitchen</td>
                      <td className="py-2.5 px-3"><kbd className="px-2 py-0.5 rounded font-mono font-bold bg-muted border border-border text-foreground">F6 / Alt+K</kbd></td>
                      <td className="py-2.5 px-3 text-muted-foreground">Kitchen Station Printer Dispatch</td>
                    </tr>
                    <tr className="hover:bg-muted/40 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-foreground">Search Dish by Name or Code</td>
                      <td className="py-2.5 px-3"><kbd className="px-2 py-0.5 rounded font-mono font-bold bg-muted border border-border text-foreground">/ or F3</kbd></td>
                      <td className="py-2.5 px-3 text-muted-foreground">Instant Dish Autofocus &amp; Multiplier</td>
                    </tr>
                    <tr className="hover:bg-muted/40 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-foreground">7-Day Daily Z-Reports</td>
                      <td className="py-2.5 px-3"><kbd className="px-2 py-0.5 rounded font-mono font-bold bg-muted border border-border text-foreground">F8 (Global)</kbd></td>
                      <td className="py-2.5 px-3 text-muted-foreground">Daily Shift Audit &amp; Reconciliation</td>
                    </tr>
                    <tr className="hover:bg-muted/40 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-foreground">Toggle Collapsible Sidebar Rail</td>
                      <td className="py-2.5 px-3"><kbd className="px-2 py-0.5 rounded font-mono font-bold bg-muted border border-border text-foreground">[ or Ctrl+B</kbd></td>
                      <td className="py-2.5 px-3 text-muted-foreground">Maximize Screen Real Estate</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

        </section>
        )}

        {/* Thermal Printer & Multi-Station POS Section */}
        {(activeSettingsTab === 'all' || activeSettingsTab === 'printers') && (
          <section className="bg-card border border-border rounded-2xl shadow-xs overflow-hidden">
            <div className="border-b border-border bg-muted/20 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 rounded-lg">
                  <Printer className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-semibold text-lg">Thermal Printers & Multi-Station Routing</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Configure independent printers for Kitchen Cook Station and Front Desk Cashier
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={refreshPrinters}
              disabled={isScanningPrinters}
              className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg border border-border bg-background hover:bg-muted text-xs font-bold transition-all shadow-2xs cursor-pointer disabled:opacity-50 shrink-0"
              title="Scan all thermal and USB printers connected to this device"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isScanningPrinters ? 'animate-spin text-blue-500' : ''}`} />
              <span>{isScanningPrinters ? 'Scanning...' : 'Detect Device Printers'}</span>
            </button>
          </div>

          <div className="p-6 flex flex-col gap-6">
            {/* Visual Multi-Station Routing Banner */}
            <div className="p-4 rounded-xl bg-slate-100/70 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 text-xs flex flex-col gap-2">
              <span className="font-bold text-foreground flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-amber-500" />
                Multi-Kitchen Automated Order Routing System
              </span>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-1">
                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-background/80 border border-border shadow-2xs">
                  <div className="p-1.5 rounded-md bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300">
                    <ChefHat className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-bold text-foreground">1. Normal Kitchen</div>
                    <div className="text-[11px] text-muted-foreground">KOT for Curries, Rice, Starters, Chinese</div>
                  </div>
                </div>

                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-background/80 border border-border shadow-2xs">
                  <div className="p-1.5 rounded-md bg-orange-100 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300">
                    <Flame className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-bold text-foreground">2. Tandoor Kitchen</div>
                    <div className="text-[11px] text-muted-foreground">KOT for Tandoori, Kebabs, Rotis, Naans</div>
                  </div>
                </div>

                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-background/80 border border-border shadow-2xs">
                  <div className="p-1.5 rounded-md bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-bold text-foreground">3. Front Desk Station</div>
                    <div className="text-[11px] text-muted-foreground">Auto-prints Customer Tax Bill & Receipts</div>
                  </div>
                </div>
              </div>
            </div>

            
            {/* Station Hardware Routing Table with Clear Test Triggers */}
            <div className="border border-border rounded-xl overflow-hidden bg-card shadow-2xs">
              <div className="px-4 py-3 bg-[#0b132b] text-white border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Printer className="w-4 h-4 text-[#c59b27]" />
                  <h3 className="font-bold text-sm text-white">Hardware Routing &amp; Station Assignment Table</h3>
                </div>
                <span className="text-[11px] text-slate-400 font-mono">3 Configured Hardware Nodes</span>
              </div>
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-muted/60 text-muted-foreground border-b border-border text-[11px] font-semibold uppercase tracking-wider">
                    <th className="py-2.5 px-3">Station &amp; Role</th>
                    <th className="py-2.5 px-3">Hardware Device</th>
                    <th className="py-2.5 px-3">Paper Width</th>
                    <th className="py-2.5 px-3">Auto-Print Mode</th>
                    <th className="py-2.5 px-3">Station Status</th>
                    <th className="py-2.5 px-3 text-right">Test Trigger</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/80">
                  <tr className="hover:bg-muted/30 transition-colors">
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300">
                          <ChefHat className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <strong className="text-foreground block">Normal Kitchen Station</strong>
                          <span className="text-[11px] text-muted-foreground">Curries, Biryani, Starters, Chinese</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-foreground font-semibold">
                      {selectedKitchenPrinter || 'Default Windows Printer'}
                    </td>
                    <td className="py-3 px-3 text-muted-foreground font-mono">80mm Thermal</td>
                    <td className="py-3 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${kitchenAutoPrint ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-muted text-muted-foreground'}`}>
                        {kitchenAutoPrint ? 'Instant KOT' : 'Manual Trigger'}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-semibold ${kitchenPrinterEnabled ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20' : 'bg-muted text-muted-foreground'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${kitchenPrinterEnabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                        <span>{kitchenPrinterEnabled ? 'Active' : 'Disabled'}</span>
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        onClick={handleTestPrintKitchen}
                        disabled={isTestingKitchen || !kitchenPrinterEnabled}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 shadow-2xs"
                        title="Trigger test thermal receipt print for Kitchen Station"
                      >
                        <Printer className={`w-3.5 h-3.5 text-[#c59b27] ${isTestingKitchen ? 'animate-spin' : ''}`} />
                        <span>{isTestingKitchen ? 'Printing...' : 'Test Kitchen Print'}</span>
                      </button>
                    </td>
                  </tr>

                  <tr className="hover:bg-muted/30 transition-colors">
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 rounded-md bg-orange-500/15 text-orange-700 dark:text-orange-300">
                          <Flame className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <strong className="text-foreground block">Tandoor Kitchen Station</strong>
                          <span className="text-[11px] text-muted-foreground">Tandoori, Kebabs, Rotis, Naans</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-foreground font-semibold">
                      {selectedTandoorPrinter || 'Default Windows Printer'}
                    </td>
                    <td className="py-3 px-3 text-muted-foreground font-mono">80mm Thermal</td>
                    <td className="py-3 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${tandoorAutoPrint ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-muted text-muted-foreground'}`}>
                        {tandoorAutoPrint ? 'Instant KOT' : 'Manual Trigger'}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-semibold ${tandoorPrinterEnabled ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20' : 'bg-muted text-muted-foreground'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${tandoorPrinterEnabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                        <span>{tandoorPrinterEnabled ? 'Active' : 'Disabled'}</span>
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        onClick={handleTestPrintTandoor}
                        disabled={isTestingTandoor || !tandoorPrinterEnabled}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 shadow-2xs"
                        title="Trigger test thermal receipt print for Tandoor Station"
                      >
                        <Printer className={`w-3.5 h-3.5 text-[#c59b27] ${isTestingTandoor ? 'animate-spin' : ''}`} />
                        <span>{isTestingTandoor ? 'Printing...' : 'Test Tandoor Print'}</span>
                      </button>
                    </td>
                  </tr>

                  <tr className="hover:bg-muted/30 transition-colors">
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 rounded-md bg-blue-500/15 text-blue-700 dark:text-blue-300">
                          <Building2 className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <strong className="text-foreground block">Front Desk Cashier</strong>
                          <span className="text-[11px] text-muted-foreground">Customer GST Invoices &amp; Settlement Slips</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-foreground font-semibold">
                      {selectedFrontDeskPrinter || 'Default Windows Printer'}
                    </td>
                    <td className="py-3 px-3 text-muted-foreground font-mono">80mm / 58mm Bill</td>
                    <td className="py-3 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${frontDeskAutoPrint ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-muted text-muted-foreground'}`}>
                        {frontDeskAutoPrint ? 'Auto on Settle' : 'Manual Trigger'}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-semibold ${frontDeskPrinterEnabled ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20' : 'bg-muted text-muted-foreground'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${frontDeskPrinterEnabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                        <span>{frontDeskPrinterEnabled ? 'Active' : 'Disabled'}</span>
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        onClick={handleTestPrintFrontDesk}
                        disabled={isTestingFrontDesk || !frontDeskPrinterEnabled}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 shadow-2xs"
                        title="Trigger test customer invoice receipt print for Front Desk"
                      >
                        <Printer className={`w-3.5 h-3.5 text-[#c59b27] ${isTestingFrontDesk ? 'animate-spin' : ''}`} />
                        <span>{isTestingFrontDesk ? 'Printing...' : 'Test Front Desk Print'}</span>
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Station 1, 2, 3 Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4.5 sm:gap-5">
              {/* Station 1: Normal Kitchen Printer Card */}
              <div className={`p-4 sm:p-5 rounded-xl border flex flex-col justify-between transition-all duration-200 shadow-2xs ${
                kitchenPrinterEnabled
                  ? 'border-amber-200 dark:border-amber-900/40 bg-amber-50/25 dark:bg-amber-950/15'
                  : 'border-border bg-muted/20 opacity-80'
              }`}>
                <div className="flex flex-col gap-4">
                  {/* Card Header with Status & ON/OFF Toggle */}
                  <div className="flex items-start justify-between gap-3 border-b border-border/60 pb-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`p-2 rounded-lg shrink-0 ${
                        kitchenPrinterEnabled
                          ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200'
                          : 'bg-muted text-muted-foreground'
                      }`}>
                        <ChefHat className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm text-foreground truncate">Normal Kitchen</h3>
                        <p className="text-[11px] text-muted-foreground line-clamp-1">Main Cook Station (Curries, Rice, Starters)</p>
                      </div>
                    </div>
                    {/* Toggle and Status Pill */}
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        kitchenPrinterEnabled
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                          : 'bg-muted text-muted-foreground border-border'
                      }`}>
                        {kitchenPrinterEnabled ? 'ON' : 'OFF'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={kitchenPrinterEnabled}
                        onClick={() => setKitchenPrinterEnabled(!kitchenPrinterEnabled)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 ${
                          kitchenPrinterEnabled ? 'bg-amber-600' : 'bg-muted-foreground/30'
                        }`}
                        title={kitchenPrinterEnabled ? 'Click to turn Normal Kitchen printer OFF' : 'Click to turn Normal Kitchen printer ON'}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            kitchenPrinterEnabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {!kitchenPrinterEnabled && (
                    <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-2">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                      <span>Printer turned OFF. KOTs will not be sent to this station.</span>
                    </div>
                  )}

                  {/* Printer Selection */}
                  <div className="grid gap-1.5">
                    <label className="text-xs font-semibold text-foreground">Select Normal Kitchen Printer</label>
                    <select
                      value={selectedKitchenPrinter}
                      onChange={e => setSelectedKitchenPrinter(e.target.value)}
                      disabled={!kitchenPrinterEnabled}
                      className="border border-border rounded-lg px-3 py-2 bg-background text-xs outline-none focus:border-amber-500 font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <option value="">Default Windows Printer</option>
                      {availablePrinters.map(p => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                    <span className="text-[11px] text-muted-foreground">
                      Device for main kitchen dishes
                    </span>
                  </div>

                  {/* Kitchen Auto-Print Toggle */}
                  <div className={`p-3 rounded-lg bg-background border border-border ${!kitchenPrinterEnabled ? 'opacity-50 pointer-events-none' : ''}`}>
                    <label className="flex items-start gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={kitchenAutoPrint}
                        disabled={!kitchenPrinterEnabled}
                        onChange={e => setKitchenAutoPrint(e.target.checked)}
                        className="mt-0.5 rounded border-border text-amber-600 h-4 w-4 shrink-0 focus:ring-amber-500"
                      />
                      <div>
                        <span className="text-xs font-bold text-foreground block">Auto-Print Normal KOT</span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed block mt-0.5">
                          Prints 1 copy of normal food items to kitchen
                        </span>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Test Normal Kitchen Printer Button */}
                <button
                  type="button"
                  onClick={handleTestPrintKitchen}
                  disabled={isTestingKitchen || !kitchenPrinterEnabled}
                  className="mt-4 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-100/60 dark:bg-amber-900/30 hover:bg-amber-100 text-amber-900 dark:text-amber-200 text-xs font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-2xs"
                >
                  <Printer className={`w-3.5 h-3.5 ${isTestingKitchen ? 'animate-spin' : ''}`} />
                  <span>{isTestingKitchen ? 'Printing Test...' : kitchenPrinterEnabled ? 'Test Normal Kitchen' : 'Printer Disabled'}</span>
                </button>
              </div>

              {/* Station 2: Tandoor Kitchen Printer Card */}
              <div className={`p-4 sm:p-5 rounded-xl border flex flex-col justify-between transition-all duration-200 shadow-2xs ${
                tandoorPrinterEnabled
                  ? 'border-orange-200 dark:border-orange-900/40 bg-orange-50/25 dark:bg-orange-950/15'
                  : 'border-border bg-muted/20 opacity-80'
              }`}>
                <div className="flex flex-col gap-4">
                  {/* Card Header with Status & ON/OFF Toggle */}
                  <div className="flex items-start justify-between gap-3 border-b border-border/60 pb-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`p-2 rounded-lg shrink-0 ${
                        tandoorPrinterEnabled
                          ? 'bg-orange-100 dark:bg-orange-900/40 text-orange-800 dark:text-orange-200'
                          : 'bg-muted text-muted-foreground'
                      }`}>
                        <Flame className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm text-foreground truncate">Tandoor Kitchen</h3>
                        <p className="text-[11px] text-muted-foreground line-clamp-1">Tandoori, Kebabs, Rotis, Naans</p>
                      </div>
                    </div>
                    {/* Toggle and Status Pill */}
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        tandoorPrinterEnabled
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                          : 'bg-muted text-muted-foreground border-border'
                      }`}>
                        {tandoorPrinterEnabled ? 'ON' : 'OFF'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={tandoorPrinterEnabled}
                        onClick={() => setTandoorPrinterEnabled(!tandoorPrinterEnabled)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-2 ${
                          tandoorPrinterEnabled ? 'bg-orange-600' : 'bg-muted-foreground/30'
                        }`}
                        title={tandoorPrinterEnabled ? 'Click to turn Tandoor Kitchen printer OFF' : 'Click to turn Tandoor Kitchen printer ON'}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            tandoorPrinterEnabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {!tandoorPrinterEnabled && (
                    <div className="p-2.5 rounded-lg bg-orange-500/10 border border-orange-500/20 text-[11px] text-orange-800 dark:text-orange-200 flex items-center gap-2">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 text-orange-500" />
                      <span>Printer turned OFF. Tandoor items automatically route to Normal Kitchen.</span>
                    </div>
                  )}

                  {/* Printer Selection */}
                  <div className="grid gap-1.5">
                    <label className="text-xs font-semibold text-foreground">Select Tandoor Printer</label>
                    <select
                      value={selectedTandoorPrinter}
                      onChange={e => setSelectedTandoorPrinter(e.target.value)}
                      disabled={!tandoorPrinterEnabled}
                      className="border border-border rounded-lg px-3 py-2 bg-background text-xs outline-none focus:border-orange-500 font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <option value="">(None / Same as Normal Kitchen)</option>
                      {availablePrinters.map(p => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                    <span className="text-[11px] text-muted-foreground">
                      Device for tandoori dishes, rotis and breads
                    </span>
                  </div>

                  {/* Tandoor Auto-Print Toggle */}
                  <div className={`p-3 rounded-lg bg-background border border-border ${!tandoorPrinterEnabled ? 'opacity-50 pointer-events-none' : ''}`}>
                    <label className="flex items-start gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={tandoorAutoPrint}
                        disabled={!tandoorPrinterEnabled}
                        onChange={e => setTandoorAutoPrint(e.target.checked)}
                        className="mt-0.5 rounded border-border text-orange-600 h-4 w-4 shrink-0 focus:ring-orange-500"
                      />
                      <div>
                        <span className="text-xs font-bold text-foreground block">Auto-Print Tandoor KOT</span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed block mt-0.5">
                          Immediately print tandoor items when order is placed
                        </span>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Test Tandoor Printer Button */}
                <button
                  type="button"
                  onClick={handleTestPrintTandoor}
                  disabled={isTestingTandoor || !tandoorPrinterEnabled}
                  className="mt-4 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-orange-300 dark:border-orange-800 bg-orange-100/60 dark:bg-orange-900/30 hover:bg-orange-100 text-orange-900 dark:text-orange-200 text-xs font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-2xs"
                >
                  <Printer className={`w-3.5 h-3.5 ${isTestingTandoor ? 'animate-spin' : ''}`} />
                  <span>{isTestingTandoor ? 'Printing Test...' : tandoorPrinterEnabled ? 'Test Tandoor Printer' : 'Printer Disabled'}</span>
                </button>
              </div>

              {/* Station 3: Front Desk / Cashier Printer Card */}
              <div className={`p-4 sm:p-5 rounded-xl border flex flex-col justify-between transition-all duration-200 shadow-2xs md:col-span-2 xl:col-span-1 ${
                frontDeskPrinterEnabled
                  ? 'border-blue-200 dark:border-blue-900/40 bg-blue-50/25 dark:bg-blue-950/15'
                  : 'border-border bg-muted/20 opacity-80'
              }`}>
                <div className="flex flex-col gap-4">
                  {/* Card Header with Status & ON/OFF Toggle */}
                  <div className="flex items-start justify-between gap-3 border-b border-border/60 pb-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`p-2 rounded-lg shrink-0 ${
                        frontDeskPrinterEnabled
                          ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-200'
                          : 'bg-muted text-muted-foreground'
                      }`}>
                        <Building2 className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm text-foreground truncate">Front Desk Printer</h3>
                        <p className="text-[11px] text-muted-foreground line-clamp-1">Cashier & Reception Counter</p>
                      </div>
                    </div>
                    {/* Toggle and Status Pill */}
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        frontDeskPrinterEnabled
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                          : 'bg-muted text-muted-foreground border-border'
                      }`}>
                        {frontDeskPrinterEnabled ? 'ON' : 'OFF'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={frontDeskPrinterEnabled}
                        onClick={() => setFrontDeskPrinterEnabled(!frontDeskPrinterEnabled)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
                          frontDeskPrinterEnabled ? 'bg-blue-600' : 'bg-muted-foreground/30'
                        }`}
                        title={frontDeskPrinterEnabled ? 'Click to turn Front Desk printer OFF' : 'Click to turn Front Desk printer ON'}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            frontDeskPrinterEnabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {!frontDeskPrinterEnabled && (
                    <div className="p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-[11px] text-blue-800 dark:text-blue-200 flex items-center gap-2">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 text-blue-500" />
                      <span>Printer turned OFF. Customer bills and front desk receipts will not print.</span>
                    </div>
                  )}

                  {/* Printer Selection */}
                  <div className="grid gap-1.5">
                    <label className="text-xs font-semibold text-foreground">Select Front Desk Printer</label>
                    <select
                      value={selectedFrontDeskPrinter}
                      onChange={e => setSelectedFrontDeskPrinter(e.target.value)}
                      disabled={!frontDeskPrinterEnabled}
                      className="border border-border rounded-lg px-3 py-2 bg-background text-xs outline-none focus:border-blue-500 font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <option value="">Default Windows Printer</option>
                      {availablePrinters.map(p => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                    <span className="text-[11px] text-muted-foreground">
                      Device for customer bills & receipts
                    </span>
                  </div>

                  {/* Front Desk Auto-Print Toggle */}
                  <div className={`p-3 rounded-lg bg-background border border-border ${!frontDeskPrinterEnabled ? 'opacity-50 pointer-events-none' : ''}`}>
                    <label className="flex items-start gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={frontDeskAutoPrint}
                        disabled={!frontDeskPrinterEnabled}
                        onChange={e => setFrontDeskAutoPrint(e.target.checked)}
                        className="mt-0.5 rounded border-border text-blue-600 h-4 w-4 shrink-0 focus:ring-blue-500"
                      />
                      <div>
                        <span className="text-xs font-bold text-foreground block">Auto-Print to Front Desk</span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed block mt-0.5">
                          Immediately print customer bill when any order is received
                        </span>
                      </div>
                    </label>
                  </div>

                  {/* Front Desk Print Behavior: KOT + Bill vs Bill Only */}
                  <div className={`grid gap-1.5 ${!frontDeskPrinterEnabled ? 'opacity-50 pointer-events-none' : ''}`}>
                    <label className="text-xs font-semibold text-foreground">Front Desk Print Mode</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!frontDeskPrinterEnabled}
                        onClick={() => setFrontDeskPrintMode('kot_and_bill')}
                        className={`p-2.5 rounded-lg border text-left flex flex-col gap-1 transition-all cursor-pointer ${
                          frontDeskPrintMode === 'kot_and_bill'
                            ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 shadow-xs'
                            : 'border-border bg-background hover:bg-muted/50 text-muted-foreground'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className={`text-xs font-bold ${frontDeskPrintMode === 'kot_and_bill' ? 'text-blue-700 dark:text-blue-300' : 'text-foreground'}`}>
                            KOT + Bill
                          </span>
                          {frontDeskPrintMode === 'kot_and_bill' && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
                          )}
                        </div>
                        <span className="text-[10px] text-muted-foreground leading-tight">
                          Prints 1 Kitchen ticket + 1 Customer Bill
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={!frontDeskPrinterEnabled}
                        onClick={() => setFrontDeskPrintMode('bill_only')}
                        className={`p-2.5 rounded-lg border text-left flex flex-col gap-1 transition-all cursor-pointer ${
                          frontDeskPrintMode === 'bill_only'
                            ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 shadow-xs'
                            : 'border-border bg-background hover:bg-muted/50 text-muted-foreground'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className={`text-xs font-bold ${frontDeskPrintMode === 'bill_only' ? 'text-blue-700 dark:text-blue-300' : 'text-foreground'}`}>
                            Bill Only (1 Copy)
                          </span>
                          {frontDeskPrintMode === 'bill_only' && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
                          )}
                        </div>
                        <span className="text-[10px] text-muted-foreground leading-tight">
                          Prints exactly 1 Customer Bill copy automatically
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Auto Bill Timing Setting (Insta, 1, 3, 5, 7, 10, 15, 20, 25, 30m) */}
                  <div className={`grid gap-1.5 p-3 rounded-lg bg-background border border-border ${!frontDeskPrinterEnabled ? 'opacity-50 pointer-events-none' : ''}`}>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <label className="text-xs font-bold text-foreground">Auto Bill Delay Timing</label>
                      </div>
                      <span className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 rounded-full border border-blue-200 dark:border-blue-800">
                        {autoBillDelayMinutes === 0 ? 'Insta (0m)' : `${autoBillDelayMinutes} min delay`}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-tight">
                      Instant prints immediately on order arrival, while timed delays give kitchen prep time.
                    </p>
                    <div className="grid grid-cols-5 gap-1.5 mt-1.5">
                      {(AUTO_BILL_TIMING_OPTIONS || []).map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={!frontDeskPrinterEnabled}
                          onClick={() => setAutoBillDelayMinutes(opt.value)}
                          className={`py-1.5 px-1 rounded-md border text-center font-bold text-xs transition-all cursor-pointer ${
                            autoBillDelayMinutes === opt.value
                              ? 'border-blue-600 bg-blue-600 text-white shadow-xs ring-2 ring-blue-500/20'
                              : 'border-border bg-muted/30 hover:bg-muted/70 text-foreground'
                          }`}
                          title={opt.desc}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Test Front Desk Printer Button */}
                <button
                  type="button"
                  onClick={handleTestPrintFrontDesk}
                  disabled={isTestingFrontDesk || !frontDeskPrinterEnabled}
                  className="mt-4 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-100/60 dark:bg-blue-900/30 hover:bg-blue-100 text-blue-900 dark:text-blue-200 text-xs font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-2xs"
                >
                  <Printer className={`w-3.5 h-3.5 ${isTestingFrontDesk ? 'animate-spin' : ''}`} />
                  <span>{isTestingFrontDesk ? 'Printing Test...' : frontDeskPrinterEnabled ? 'Test Front Desk Printer' : 'Printer Disabled'}</span>
                </button>
              </div>
            </div>

            {/* Common Format & Receipt Styling */}
            <div className="border-t border-border pt-4">
              <h3 className="font-semibold text-sm mb-3 text-foreground">Common Paper & Receipt Options</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <label className="text-sm font-medium">Paper Roll Size</label>
                  <div className="flex rounded-md border border-border p-1 bg-muted/20">
                    <button
                      type="button"
                      onClick={() => setPrinterPaperWidth('58mm')}
                      className={`flex-1 py-1.5 rounded text-xs font-bold transition-all ${
                        printerPaperWidth === '58mm' ? 'bg-blue-600 text-white shadow-xs' : 'text-muted-foreground'
                      }`}
                    >
                      58mm (2-Inch Roll)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrinterPaperWidth('80mm')}
                      className={`flex-1 py-1.5 rounded text-xs font-bold transition-all ${
                        printerPaperWidth === '80mm' ? 'bg-blue-600 text-white shadow-xs' : 'text-muted-foreground'
                      }`}
                    >
                      80mm (3-Inch Roll)
                    </button>
                  </div>
                </div>

                <div className="grid gap-2">
                  <label className="text-sm font-medium">Receipt Footer Message</label>
                  <input
                    value={footerMessage}
                    onChange={e => setFooterMessage(e.target.value)}
                    type="text"
                    placeholder="e.g. Thank you for dining with us! Visit again."
                    className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
                <div className="grid gap-2">
                  <label className="text-sm font-medium">GSTIN / Tax Number (Printed on Bill)</label>
                  <input
                    value={gstin}
                    onChange={e => setGstin(e.target.value)}
                    type="text"
                    placeholder="e.g. 35AAAAA0000A1Z5"
                    className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary"
                  />
                </div>

                <div className="grid gap-2">
                  <label className="text-sm font-medium">FSSAI License No. (Printed on Bill)</label>
                  <input
                    value={fssai}
                    onChange={e => setFssai(e.target.value)}
                    type="text"
                    placeholder="e.g. 10020031000123"
                    className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid gap-2 mt-4">
                <label className="text-sm font-medium flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-blue-600" />
                  UPI ID for Dynamic Payment QR Code
                </label>
                <input
                  value={upiId}
                  onChange={e => setUpiId(e.target.value)}
                  type="text"
                  placeholder="e.g. 9933205840@okaxis or hotelpos@okhdfcbank"
                  className="border border-border rounded-md px-3 py-2 bg-background text-foreground text-sm outline-none focus:border-primary"
                />
                <span className="text-xs text-muted-foreground">
                  When provided, a scannable payment QR code will be generated on every customer bill.
                </span>
              </div>
            </div>
          </div>
        </section>
        )}

        {/* Windows Desktop POS Client Application Section */}
        {(activeSettingsTab === 'all' || activeSettingsTab === 'desktop') && (
          <section className="bg-card border border-border rounded-2xl shadow-xs overflow-hidden mt-6">
            <div className="border-b border-border bg-blue-50/50 dark:bg-blue-950/20 px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Laptop className="w-5 h-5 text-blue-600" />
                <h2 className="font-semibold text-lg">Windows POS Desktop Application</h2>
              </div>
            <span className="text-xs font-semibold px-2.5 py-1 bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-300 rounded-full">
              Windows 10 / 11 / POS Terminals
            </span>
          </div>

          <div className="p-6 flex flex-col gap-5">
            <div>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Download the standalone, portable Windows desktop client for cashier and kitchen PCs. 
                Configured for <strong>100% silent direct thermal printing</strong> with zero browser popups, 
                automatic printer detection, and 1-click desktop shortcuts.
              </p>
            </div>

            {/* Direct Instant .EXE Download Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
              <div className="flex flex-col">
                <span className="text-sm font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-emerald-600" />
                  Instant Download Windows Desktop App (.exe)
                </span>
                <span className="text-xs text-muted-foreground mt-0.5">
                  Pre-configured for silent thermal printing with zero browser popups. Runs on any Windows 10/11 PC.
                </span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <a
                  href="/api/download-app?type=portable"
                  download="Hotel-POS.exe"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm transition-all"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Hotel-POS.exe
                </a>
                <a
                  href="/api/download-app?type=installer"
                  download="Hotel-POS-Setup.exe"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-background hover:bg-muted text-foreground border border-border font-bold text-xs shadow-xs transition-all"
                >
                  <Monitor className="w-3.5 h-3.5 text-blue-500" />
                  Download Hotel-POS-Setup.exe
                </a>
              </div>
            </div>

            
            {/* Software Packages & Drivers Clean Table */}
            <div className="border border-border rounded-xl overflow-hidden bg-card shadow-2xs">
              <div className="px-4 py-3 bg-[#0b132b] text-white border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-[#c59b27]" />
                  <h3 className="font-bold text-sm text-white">FlowPOS Desktop Application Packages &amp; Drivers</h3>
                </div>
                <span className="text-[11px] text-slate-400 font-mono">Windows Native Distribution</span>
              </div>
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-muted/60 text-muted-foreground border-b border-border text-[11px] font-semibold uppercase tracking-wider">
                    <th className="py-2.5 px-3">Package Name</th>
                    <th className="py-2.5 px-3">Description</th>
                    <th className="py-2.5 px-3">Platform</th>
                    <th className="py-2.5 px-3">Format</th>
                    <th className="py-2.5 px-3 text-right">Download Trigger</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/80">
                  <tr className="hover:bg-muted/30 transition-colors">
                    <td className="py-3 px-3 font-semibold text-foreground">
                      FlowPOS Portable Executable
                    </td>
                    <td className="py-3 px-3 text-muted-foreground">
                      Zero-install portable cashier desktop app for Windows terminals
                    </td>
                    <td className="py-3 px-3 font-mono text-muted-foreground">Win 10/11 x64</td>
                    <td className="py-3 px-3"><span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">.EXE</span></td>
                    <td className="py-3 px-3 text-right">
                      <a
                        href="/api/download-app?type=portable"
                        download="Hotel-POS.exe"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 font-bold text-xs shadow-xs transition-all cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download .EXE</span>
                      </a>
                    </td>
                  </tr>

                  <tr className="hover:bg-muted/30 transition-colors">
                    <td className="py-3 px-3 font-semibold text-foreground">
                      FlowPOS Windows Installer Setup
                    </td>
                    <td className="py-3 px-3 text-muted-foreground">
                      Full installer setup with desktop shortcuts &amp; auto-start support
                    </td>
                    <td className="py-3 px-3 font-mono text-muted-foreground">Win 10/11 x64</td>
                    <td className="py-3 px-3"><span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold bg-blue-500/15 text-blue-700 dark:text-blue-400">.EXE</span></td>
                    <td className="py-3 px-3 text-right">
                      <a
                        href="/api/download-app?type=installer"
                        download="Hotel-POS-Setup.exe"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground font-semibold text-xs transition-colors cursor-pointer shadow-2xs"
                      >
                        <Download className="w-3.5 h-3.5 text-blue-600" />
                        <span>Download Setup</span>
                      </a>
                    </td>
                  </tr>

                  <tr className="hover:bg-muted/30 transition-colors">
                    <td className="py-3 px-3 font-semibold text-foreground">
                      Silent Thermal Launcher Script
                    </td>
                    <td className="py-3 px-3 text-muted-foreground">
                      Windows Batch script enabling silent ESC/POS thermal printing with zero browser dialogs
                    </td>
                    <td className="py-3 px-3 font-mono text-muted-foreground">Batch Shell</td>
                    <td className="py-3 px-3"><span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400">.BAT</span></td>
                    <td className="py-3 px-3 text-right">
                      <a
                        href="/api/admin/download-pos-bat"
                        download="Hotel-POS.bat"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground font-semibold text-xs transition-colors cursor-pointer shadow-2xs"
                      >
                        <Download className="w-3.5 h-3.5 text-amber-600" />
                        <span>Download .BAT</span>
                      </a>
                    </td>
                  </tr>

                  <tr className="hover:bg-muted/30 transition-colors">
                    <td className="py-3 px-3 font-semibold text-foreground">
                      SSL Security Certificate &amp; Trust Root
                    </td>
                    <td className="py-3 px-3 text-muted-foreground">
                      Localhost SSL certificate for secure hardware WebBluetooth and WebUSB access
                    </td>
                    <td className="py-3 px-3 font-mono text-muted-foreground">X.509 Cert</td>
                    <td className="py-3 px-3"><span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold bg-slate-500/15 text-slate-700 dark:text-slate-400">.CER</span></td>
                    <td className="py-3 px-3 text-right">
                      <a
                        href="/FlowPOS.cer"
                        download="FlowPOS.cer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground font-semibold text-xs transition-colors cursor-pointer shadow-2xs"
                      >
                        <Download className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                        <span>Download .CER</span>
                      </a>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>


            {!isAppUnlocked ? (
              <div className="border border-border/80 rounded-xl p-5 bg-muted/20 flex flex-col gap-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Lock className="w-4 h-4 text-amber-500" />
                  <span>Maintenance Password Required to Download</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  To protect POS client distribution, please enter your Maintenance Password to unlock download and setup.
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
                    placeholder="Enter Maintenance Password..."
                    className="flex-1 border border-border rounded-md px-3.5 py-2 bg-background text-sm outline-none focus:border-primary"
                  />
                  <button
                    onClick={handleUnlockDownload}
                    className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm px-5 py-2 rounded-md transition-all shadow-xs cursor-pointer shrink-0"
                  >
                    <Unlock className="w-4 h-4" />
                    Unlock Download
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
              <div className="border border-blue-200 dark:border-blue-900/60 rounded-xl p-5 bg-blue-50/20 dark:bg-blue-950/10 flex flex-col gap-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Authenticated with Maintenance Password</span>
                  </div>
                  <button
                    onClick={() => {
                      setIsAppUnlocked(false);
                      setDownloadPassword('');
                    }}
                    className="text-xs text-muted-foreground hover:text-foreground underline cursor-pointer"
                  >
                    Lock section
                  </button>
                </div>

                <div className="grid gap-2">
                  <label className="text-sm font-medium">Target Live Web App URL</label>
                  <input
                    type="url"
                    value={appUrl}
                    onChange={e => setAppUrl(e.target.value)}
                    placeholder="e.g. https://your-hotel-domain.vercel.app or http://localhost:3000"
                    className="border border-border rounded-md px-3.5 py-2 bg-background text-sm font-mono outline-none focus:border-primary"
                  />
                  <span className="text-xs text-muted-foreground">
                    The desktop client connects directly to this URL for POS billing and kitchen orders. Pre-filled with your current address.
                  </span>
                </div>

                <div className="pt-2 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      onClick={handleDownloadExe}
                      disabled={isDownloading}
                      className="flex items-center gap-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-5 py-3 rounded-lg font-bold text-sm transition-all shadow-md cursor-pointer hover:shadow-lg hover:-translate-y-0.5 active:translate-y-0"
                    >
                      <Download className={`w-4 h-4 ${isDownloading ? 'animate-spin' : ''}`} />
                      <span>{isDownloading ? 'Downloading...' : 'Download FlowPOS.exe'}</span>
                    </button>

                    <button
                      onClick={handleDownloadBat}
                      disabled={isDownloading}
                      className="flex items-center gap-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-3 rounded-lg font-semibold text-xs transition-all shadow-sm cursor-pointer"
                    >
                      <Terminal className="w-4 h-4" />
                      <span>{isDownloading ? 'Preparing...' : `Download ${(restaurantName || 'Hotel-POS').replace(/[^a-zA-Z0-9_-]/g, '_')}-POS.bat`}</span>
                    </button>

                    <button
                      onClick={handleDownloadWindowsApp}
                      disabled={isDownloading}
                      className="flex items-center gap-2 bg-secondary hover:bg-secondary/80 text-secondary-foreground px-4 py-3 rounded-lg font-semibold text-xs transition-colors cursor-pointer border border-border"
                      title="Download as a complete zip archive"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download as .zip bundle</span>
                    </button>
                  </div>

                  <span className="text-xs text-muted-foreground">
                    <strong>Single File:</strong> No extraction required. Includes 1-time printer detector, desktop shortcut creator & silent kiosk printing.
                  </span>
                </div>

                {downloadSuccess && (
                  <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
                    <span>{downloadSuccess}</span>
                  </div>
                )}

                {downloadError && (
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
                    <span>{downloadError}</span>
                  </div>
                )}

                {/* Easy setup steps */}
                <div className="mt-2 pt-4 border-t border-border/60 text-xs text-muted-foreground flex flex-col gap-2">
                  <span className="font-bold text-foreground flex items-center gap-1.5">
                    <Keyboard className="w-4 h-4 text-primary" />
                    How It Works (Easy 1-Time Setup):
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                    <div className="p-3 rounded-lg border border-border/80 bg-background/50 flex flex-col gap-1">
                      <span className="font-semibold text-foreground text-xs">1. Download Single File</span>
                      <span className="text-[11px] leading-relaxed">Save the single <code>.bat</code> file on any cashier or kitchen Windows computer.</span>
                    </div>
                    <div className="p-3 rounded-lg border border-border/80 bg-background/50 flex flex-col gap-1">
                      <span className="font-semibold text-foreground text-xs">2. 1-Time Printer Setup</span>
                      <span className="text-[11px] leading-relaxed">Runs only once! Automatically detects your thermal printer (type number 1-9 to select) for zero-popup silent printing.</span>
                    </div>
                    <div className="p-3 rounded-lg border border-border/80 bg-background/50 flex flex-col gap-1">
                      <span className="font-semibold text-foreground text-xs">3. Shortcut Key [Ctrl + Alt + P]</span>
                      <span className="text-[11px] leading-relaxed">Automatically creates a Desktop icon with global hotkey <strong>Ctrl + Alt + P</strong>.</span>
                    </div>
                    <div className="p-3 rounded-lg border border-border/80 bg-background/50 flex flex-col gap-1">
                      <span className="font-semibold text-foreground text-xs">4. Instant Daily Launch</span>
                      <span className="text-[11px] leading-relaxed">All future runs skip setup and launch the Admin & POS app instantly with direct thermal printing!</span>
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

        <div className="flex justify-end pt-4">
          <button onClick={handleSave} className="flex items-center gap-2 bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 px-6 py-2.5 rounded-xl font-semibold text-xs shadow-xs transition-colors cursor-pointer">
            <Save className="w-4 h-4" />
            Save All Settings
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
