'use client';

import React, { useState, useEffect, useRef } from 'react';
import { PrinterService } from '@/lib/printer/PrinterService';
import {
  getStoredPrinterConfig,
  isKotBatchPrinted,
  isBillPrinted,
  LS_AUTO_PRINTED_BILL_KEY,
  LS_AUTO_PRINTED_KOT_KEY,
} from '@/lib/printer/printerStorage';
import { KOTBatch } from '@/lib/printer/types';
import {
  getOrders,
  getLatestOrderTimestamp,
  recordOrderPrint,
  updateOrderStatus,
  getSettings,
} from '@/app/actions';
import { mergeWithOfflineOrders } from '@/lib/offline/offlineSync';
import { getBusinessDateKey } from '@/lib/reports';
import OutageCatchUpModal from '@/components/admin/OutageCatchUpModal';

const PREPARATION_AUTO_COMPLETE_MS = 15 * 60 * 1000; // 15 mins cooking duration
const FAST_POLL_INTERVAL_MS = 2000; // 2s polling ensures auto-printing within 2-4 seconds (< 15s)

// Order age threshold before treating as an "outage" (slow systems may genuinely take longer)
// Raised from 90s → 3 minutes to avoid false outage modals on slow connections
const OUTAGE_AGE_THRESHOLD_MS = 3 * 60 * 1000;

export default function AdminBackgroundPrinter() {
  const isPollingRef = useRef(false);
  const lastTimestampRef = useRef('0');
  const autoPrintedBillIdsRef = useRef<Set<string>>(new Set());
  const autoPrintedKotBatchesRef = useRef<Set<string>>(new Set());
  const processedTransitionsRef = useRef<Set<string>>(new Set());
  const restaurantDetailsRef = useRef<any>({ name: 'Hotel POS' });
  const settingsRef = useRef<any>(null);
  const prevFrontDeskAutoRef = useRef<boolean>(false);
  const prevKotAutoRef = useRef<boolean>(false);
  const prevAutoBillDelayRef = useRef<number>(0);

  // Outage Detection and Triage state
  const wasOfflineRef = useRef<boolean>(false);
  const offlineStartTimeRef = useRef<number | null>(null);
  const [catchUpOrders, setCatchUpOrders] = useState<any[]>([]);
  const [isCatchUpModalOpen, setIsCatchUpModalOpen] = useState(false);
  const [outageDurationMs, setOutageDurationMs] = useState(0);

  // Load printed IDs from localStorage on mount & listen to real-time cross-tab print events
  useEffect(() => {
    try {
      const savedBills = localStorage.getItem(LS_AUTO_PRINTED_BILL_KEY);
      if (savedBills) {
        const arr = JSON.parse(savedBills);
        if (Array.isArray(arr)) {
          arr.forEach((id: string) => autoPrintedBillIdsRef.current.add(id));
        }
      }
      const savedKots = localStorage.getItem(LS_AUTO_PRINTED_KOT_KEY);
      if (savedKots) {
        const arr = JSON.parse(savedKots);
        if (Array.isArray(arr)) {
          arr.forEach((k: string) => autoPrintedKotBatchesRef.current.add(k));
        }
      }
    } catch {
      // ignore
    }

    // 1. BroadcastChannel real-time sync across tabs/modals/manual actions
    let bc: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('hotel_pos_auto_print');
        bc.onmessage = (event) => {
          const data = event.data;
          if (data?.type === 'KOT_PRINTED' && data.orderId) {
            autoPrintedKotBatchesRef.current.add(`${data.orderId}_initial`);
            autoPrintedKotBatchesRef.current.add(data.orderId);
            if (data.batchNumber) {
              autoPrintedKotBatchesRef.current.add(`${data.orderId}_b${data.batchNumber}`);
              autoPrintedKotBatchesRef.current.add(`${data.orderId}-b${data.batchNumber}`);
            }
          } else if (data?.type === 'BILL_PRINTED' && data.orderId) {
            autoPrintedBillIdsRef.current.add(data.orderId);
            if (data.roundNumber) {
              autoPrintedBillIdsRef.current.add(`${data.orderId}_r${data.roundNumber}`);
            }
          } else if (data?.type === 'CONFIG_CHANGED' && data?.config) {
            restaurantDetailsRef.current = {
              ...restaurantDetailsRef.current,
              gstin: String(data.config.gstin || '').trim(),
              fssai: String(data.config.fssai || '').trim(),
            };
          }
        };
      }
    } catch {
      // ignore
    }

    // 2. Storage event listener for cross-window sync
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === LS_AUTO_PRINTED_KOT_KEY && e.newValue) {
        try {
          const arr = JSON.parse(e.newValue);
          if (Array.isArray(arr)) {
            arr.forEach((k: string) => autoPrintedKotBatchesRef.current.add(k));
          }
        } catch { }
      } else if (e.key === LS_AUTO_PRINTED_BILL_KEY && e.newValue) {
        try {
          const arr = JSON.parse(e.newValue);
          if (Array.isArray(arr)) {
            arr.forEach((id: string) => autoPrintedBillIdsRef.current.add(id));
          }
        } catch { }
      }
    };
    window.addEventListener('storage', handleStorageChange);

    getSettings()
      .then((s) => {
        if (s) {
          settingsRef.current = s;
          restaurantDetailsRef.current = {
            name: s.restaurantName || 'Hotel POS',
            address: s.address || '',
            phone: s.phone || '',
            gstin: s.gstin || s.printer?.gstin || '',
            fssai: s.fssai || '',
            tagline: s.tagline || 'Delighting Our Guest With The True Taste Of Biryani',
          };
        }
      })
      .catch(() => {});

    return () => {
      window.removeEventListener('storage', handleStorageChange);
      if (bc) bc.close();
    };
  }, []);

  // Multi-tab atomic lock: guarantees only ONE tab prints an order even with multiple windows open
  const tryAcquirePrintLock = (jobId: string, channel: 'bill' | 'kot'): boolean => {
    try {
      const lockKey = `hotel_pos_print_lock_${channel}_${jobId}`;
      const now = Date.now();
      const existing = localStorage.getItem(lockKey);
      if (existing) {
        const val = Number(existing);
        // If locked for 24h (already printed) or locked within 25s by another tab/manual action
        if (val > now || now - val < 25000) {
          return false;
        }
      }
      localStorage.setItem(lockKey, (now + 25000).toString());
      return true;
    } catch {
      return true;
    }
  };

  const releasePrintLock = (jobId: string, channel: 'bill' | 'kot') => {
    try {
      const lockKey = `hotel_pos_print_lock_${channel}_${jobId}`;
      localStorage.removeItem(lockKey);
    } catch {
      // ignore
    }
  };

  const commitBillPrinted = (orderId: string) => {
    try {
      autoPrintedBillIdsRef.current.add(orderId);
      const list = Array.from(autoPrintedBillIdsRef.current).slice(-200);
      localStorage.setItem(LS_AUTO_PRINTED_BILL_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
  };

  const commitKotBatchPrinted = (batchKey: string) => {
    try {
      autoPrintedKotBatchesRef.current.add(batchKey);
      const list = Array.from(autoPrintedKotBatchesRef.current).slice(-200);
      localStorage.setItem(LS_AUTO_PRINTED_KOT_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
  };

  /**
   * Auto KOT & Auto Bill must ONLY operate for customer-placed orders (QR menu, mobile UI, customer portal).
   * Cashier / Admin orders created or settled in the POS terminal must NEVER be automatically printed
   * by background sweeps — they strictly obey the cashier's explicit manual button choices.
   */
  const isAutoPrintEligibleCustomerOrder = (order: any): boolean => {
    if (!order) return false;
    // Explicit POS / Admin order flags -> NEVER auto-print via background sweeps
    if (order.isPosOrder === true || order.source === 'pos' || order.source === 'admin') {
      return false;
    }
    // Explicit Customer / QR / Online flags -> Eligible for background auto-print
    if (order.isCustomerOrder === true || order.source === 'customer' || order.source === 'qr' || order.source === 'online') {
      return true;
    }
    // Fallback: customer orders placed from table/device have deviceId and are not POS orders
    return Boolean(order.deviceId && !order.invoiceNo && !order.isSettled);
  };

  /**
   * Helper to print a single initial KOT ticket with error handling & lock management
   */
  const printSingleKot = async (order: any, isCatchUp = false, elapsedMinutes = 0): Promise<boolean> => {
    const cfg = getStoredPrinterConfig();
    const kitchenPrinter = cfg.kitchenPrinterName || cfg.windowsPrinterName || '';
    const now = Date.now();
    const lockKey = `${order.id}_initial`;

    if (!tryAcquirePrintLock(lockKey, 'kot')) return false;

    const isOfferActive = Boolean(settingsRef.current?.openingOfferEnabled);
    let rawKotItems = (order.items || []).map((it: any) => ({
      id: it.id,
      name: it.name,
      quantity: it.quantity,
      notes: it.notes,
      dietary: it.dietary,
      isPromoFree: Boolean(it.isPromoFree || String(it.name || '').includes('(FREE PROMO)')),
    }));

    if (isOfferActive) {
      const hasPromo = rawKotItems.some((it: any) => it.isPromoFree || String(it.name || '').includes('(FREE PROMO)'));
      if (!hasPromo && order.promotion && Number(order.promotion.freeQuantity) > 0) {
        if (Array.isArray((order.promotion as any).items) && (order.promotion as any).items.length > 0) {
          for (const itemSnap of (order.promotion as any).items) {
            if (itemSnap.freeQuantity > 0) {
              rawKotItems.push({
                id: itemSnap.eligibleItemId,
                name: `${itemSnap.eligibleItemName} (FREE PROMO)`,
                quantity: Number(itemSnap.freeQuantity),
                notes: 'Grand Opening Offer: Buy 2 Get 1 Free',
                dietary: 'Non-Veg',
                isPromoFree: true,
              });
            }
          }
        } else {
          rawKotItems.push({
            id: order.promotion.eligibleItemId || 10,
            name: `${order.promotion.eligibleItemName || 'Chicken Dum Biryani'} (FREE PROMO)`,
            quantity: Number(order.promotion.freeQuantity),
            notes: 'Grand Opening Offer: Buy 2 Get 1 Free',
            dietary: 'Non-Veg',
            isPromoFree: true,
          });
        }
      }
    } else {
      rawKotItems = rawKotItems.filter(
        (it: any) => !it.isPromoFree && !String(it.name || '').includes('(FREE PROMO)')
      );
    }

    rawKotItems = rawKotItems.map((item: any) => {
      if (item.notes && (
        item.notes.includes('Grand Opening') ||
        item.notes.includes('Buy 2 Get 1') ||
        item.notes.includes('FREE PROMO')
      )) {
        return { ...item, notes: undefined };
      }
      return item;
    });

    const initialBatch: KOTBatch = {
      id: `${order.id}-b1`,
      batchNumber: 1,
      timestamp: Number(order.createdAt) || now,
      orderId: order.id,
      tableNumber: String(order.tableNumber || 'Takeaway'),
      customerName: order.customerName || undefined,
      waiterName: order.waiterName || undefined,
      tokenNumber: order.tokenNumber,
      type: 'NEW',
      items: rawKotItems,
      isCatchUp,
      elapsedMinutes,
    };

    try {
      const res = await PrinterService.printKOT(initialBatch, false, {
        ...cfg,
        windowsPrinterName: kitchenPrinter,
        openingOfferEnabled: isOfferActive,
      });
      if (res.success) {
        commitKotBatchPrinted(lockKey);
        await recordOrderPrint(order.id, 'kot');
        return true;
      } else {
        releasePrintLock(lockKey, 'kot');
        return false;
      }
    } catch (err) {
      console.warn('printSingleKot error:', err);
      releasePrintLock(lockKey, 'kot');
      return false;
    }
  };

  /**
   * Cashier action: prints checked orders sequentially with 1.5s delay & catch-up banners
   */
  const handleCatchUpPrintSelected = async (selectedOrderIds: string[]) => {
    const selectedSet = new Set(selectedOrderIds);
    const toPrint = catchUpOrders
      .filter((o) => selectedSet.has(o.id))
      .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));

    for (let i = 0; i < toPrint.length; i++) {
      const order = toPrint[i];
      const diffMins = order.createdAt ? Math.floor((Date.now() - order.createdAt) / 60000) : 0;
      await printSingleKot(order, true, diffMins);

      // Auto-transition to Preparing
      const transitionKey = `${order.id}-Preparing`;
      if (!processedTransitionsRef.current.has(transitionKey)) {
        processedTransitionsRef.current.add(transitionKey);
        updateOrderStatus(order.id, 'Preparing').catch(() => {});
      }

      // 1.5s hardware pacing between slips to protect thermal paper cutter
      if (i < toPrint.length - 1) {
        await new Promise((r) => setTimeout(r, 1500));
      }
    }

    // Mark unselected orders as handled so they don't prompt again
    const unselected = catchUpOrders.filter((o) => !selectedSet.has(o.id));
    for (const o of unselected) {
      const lockKey = `${o.id}_initial`;
      commitKotBatchPrinted(lockKey);
    }

    setCatchUpOrders([]);
    setIsCatchUpModalOpen(false);
  };

  /**
   * Cashier action: marks all offline orders handled (staff used paper pads during blackout)
   */
  const handleCatchUpMarkAllHandled = async (orderIds: string[]) => {
    for (const id of orderIds) {
      const lockKey = `${id}_initial`;
      commitKotBatchPrinted(lockKey);
      await recordOrderPrint(id, 'kot').catch(() => {});

      const transitionKey = `${id}-Preparing`;
      if (!processedTransitionsRef.current.has(transitionKey)) {
        processedTransitionsRef.current.add(transitionKey);
        updateOrderStatus(id, 'Preparing').catch(() => {});
      }
    }
    setCatchUpOrders([]);
    setIsCatchUpModalOpen(false);
  };

  const pollCountRef = useRef(0);

  useEffect(() => {
    let isMounted = true;

    const backgroundPrintLoop = async (forceSweep = false) => {
      if (isPollingRef.current) return;
      isPollingRef.current = true;
      pollCountRef.current += 1;

      try {
        const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
        if (!isOnline) {
          wasOfflineRef.current = true;
          if (!offlineStartTimeRef.current) {
            offlineStartTimeRef.current = Date.now();
          }
          return;
        }

        const cfg = getStoredPrinterConfig();
        const isFrontDeskAuto = Boolean(cfg.autoPrintFrontDesk) && cfg.frontDeskPrinterEnabled !== false;
        const isKotAuto =
          (Boolean(cfg.autoPrintKot) && cfg.kitchenPrinterEnabled !== false) ||
          (Boolean(cfg.autoPrintTandoor) && cfg.tandoorPrinterEnabled !== false);
        const autoBillDelayMinutes = Math.max(0, Number(cfg.autoBillDelayMinutes ?? 0));
        const isAnyAuto = isFrontDeskAuto || isKotAuto;

        const wasFrontDeskOff = !prevFrontDeskAutoRef.current;
        const wasKotOff = !prevKotAutoRef.current;
        const delayChanged = autoBillDelayMinutes !== prevAutoBillDelayRef.current;
        prevFrontDeskAutoRef.current = isFrontDeskAuto;
        prevKotAutoRef.current = isKotAuto;
        prevAutoBillDelayRef.current = autoBillDelayMinutes;

        const autoPrintJustEnabled = (isFrontDeskAuto && wasFrontDeskOff) || (isKotAuto && wasKotOff) || delayChanged;

        const currentTimestamp = await getLatestOrderTimestamp();
        const prevTimestamp = lastTimestampRef.current;
        const isFirstPoll = prevTimestamp === '0';
        const hasNewOrderOnServer = currentTimestamp !== prevTimestamp;

        const isPeriodicSweep = isAnyAuto && pollCountRef.current % 25 === 0;

        if (isFirstPoll || hasNewOrderOnServer || autoPrintJustEnabled || forceSweep || isPeriodicSweep) {
          const freshOrders = await getOrders();
          const merged = await mergeWithOfflineOrders(freshOrders);
          if (!isMounted) return;

          const restaurantDetails = restaurantDetailsRef.current;
          const now = Date.now();
          const currentBusinessDate = getBusinessDateKey();

          // ---------------------------------------------------------------
          // 1. KITCHEN AUTO-PRINT (KOT): Auto-prints tickets to Kitchen Printer
          // ---------------------------------------------------------------
          if (isKotAuto) {
            const kitchenPrinter = cfg.kitchenPrinterName || cfg.windowsPrinterName || '';

            // A. Initial Order KOTs (orders with 0 KOT prints)
            // Shift-level freshness: never drop orders because 15 mins passed!
            // Exclusively for customer-placed orders — Cashier POS orders are handled manually!
            const initialKotOrders = merged.filter((order) => {
              if (!order || !order.id) return false;
              if (!isAutoPrintEligibleCustomerOrder(order)) return false;
              const createdAt = Number(order.createdAt) || now;
              const orderDate = order.businessDateKey || getBusinessDateKey(createdAt);
              const isCurrentShift = orderDate === currentBusinessDate;
              const isActive = order.status !== 'Completed' && order.status !== 'Cancelled';
              const isKotUnprinted =
                (!order.kotPrintCount || order.kotPrintCount === 0) &&
                !order.kotPrinted &&
                !autoPrintedKotBatchesRef.current.has(`${order.id}_initial`) &&
                !autoPrintedKotBatchesRef.current.has(order.id) &&
                !isKotBatchPrinted(order.id, 1, order);
              return isCurrentShift && isActive && isKotUnprinted;
            });

            // Sort oldest first (FIFO)
            initialKotOrders.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));

            if (initialKotOrders.length > 0) {
              // Check for Major Outage: multiple orders OR orders older than 90s OR reconnection flag
              const hasDelayedOrders = initialKotOrders.some((o) => {
                const ageMs = now - (Number(o.createdAt) || now);
                return ageMs >= OUTAGE_AGE_THRESHOLD_MS;
              });
              // Only treat as major outage if 3+ orders OR genuinely old orders OR was offline
              const isMajorOutage = initialKotOrders.length >= 3 || hasDelayedOrders || wasOfflineRef.current;

              if (isMajorOutage && !isCatchUpModalOpen) {
                // TIER 2: Major Outage -> Freeze auto-print and ask Cashier via Modal
                setCatchUpOrders(initialKotOrders);
                setIsCatchUpModalOpen(true);
                wasOfflineRef.current = false;
                offlineStartTimeRef.current = null;
                // Halt automatic execution to prevent duplicate cooking
                return;
              } else if (!isMajorOutage) {
                // TIER 1: Micro-Glitch (<90s, single order) -> Auto-print smoothly with 1.2s pacing
                for (let i = 0; i < initialKotOrders.length; i++) {
                  const order = initialKotOrders[i];
                  await printSingleKot(order, false, 0);

                  const transitionKey = `${order.id}-Preparing`;
                  if (!processedTransitionsRef.current.has(transitionKey)) {
                    processedTransitionsRef.current.add(transitionKey);
                    updateOrderStatus(order.id, 'Preparing').catch(() => {});
                  }

                  if (i < initialKotOrders.length - 1) {
                    await new Promise((r) => setTimeout(r, 1200));
                  }
                }
              }
            }

            // B. Add-On Batch KOTs (orders with pendingKotBatch from running tables/devices)
            // Exclusively for customer-placed orders
            const addonKotOrders = merged.filter((order) => {
              if (!order || !order.id || !order.pendingKotBatch) return false;
              if (!isAutoPrintEligibleCustomerOrder(order)) return false;
              const isActive = order.status !== 'Completed' && order.status !== 'Cancelled';
              const batchNum = order.pendingKotBatch.batchNumber || 2;
              const batchKey = `${order.id}_b${batchNum}`;
              return (
                isActive &&
                !autoPrintedKotBatchesRef.current.has(batchKey) &&
                !autoPrintedKotBatchesRef.current.has(`${order.id}-b${batchNum}`) &&
                !isKotBatchPrinted(order.id, batchNum, order)
              );
            });

            for (const order of addonKotOrders) {
              const pending = order.pendingKotBatch;
              const batchNum = pending.batchNumber || 2;
              const lockKey = `${order.id}_b${batchNum}`;
              if (!tryAcquirePrintLock(lockKey, 'kot')) continue;

              const addonBatch: KOTBatch = {
                id: `${order.id}-b${batchNum}`,
                batchNumber: batchNum,
                timestamp: Number(pending.timestamp) || now,
                orderId: order.id,
                tableNumber: String(order.tableNumber || 'Takeaway'),
                customerName: pending.customerName || order.customerName || undefined,
                waiterName: pending.waiterName || order.waiterName || undefined,
                type: 'RUNNING',
                isAddon: true,
                items: (pending.items || []).map((it: any) => ({
                  id: it.id,
                  name: it.name,
                  quantity: it.quantity,
                  notes: it.notes,
                  dietary: it.dietary,
                  batchNumber: batchNum,
                  isAddon: true,
                  isPromoFree: Boolean(it.isPromoFree || String(it.name || '').includes('(FREE PROMO)')),
                })),
              };

              try {
                const res = await PrinterService.printKOT(addonBatch, false, {
                  ...cfg,
                  windowsPrinterName: kitchenPrinter,
                  openingOfferEnabled: Boolean(settingsRef.current?.openingOfferEnabled),
                });
                if (res.success) {
                  commitKotBatchPrinted(lockKey);
                  await recordOrderPrint(order.id, 'kot');
                } else {
                  releasePrintLock(lockKey, 'kot');
                }
              } catch (err) {
                console.warn('Background Kitchen add-on KOT error:', err);
                releasePrintLock(lockKey, 'kot');
              }

              // Pacing between add-on KOTs
              await new Promise((r) => setTimeout(r, 1200));
            }
          }

          // ---------------------------------------------------------------
          // 2. FRONT DESK AUTO-PRINT: Prints 1 copy of Customer Bill
          // ---------------------------------------------------------------
          if (isFrontDeskAuto) {
            const frontDeskPrinter = cfg.frontDeskPrinterName || cfg.windowsPrinterName || '';
            const delayMs = autoBillDelayMinutes * 60 * 1000;

            // Exclusively for customer-placed orders — Cashier POS orders are handled manually!
            const unprintedEligibleOrders = merged.filter((order) => {
              if (!order || !order.id) return false;
              if (!isAutoPrintEligibleCustomerOrder(order)) return false;
              const createdAt = Number(order.createdAt) || now;
              const orderDate = order.businessDateKey || getBusinessDateKey(createdAt);
              const isCurrentShift = orderDate === currentBusinessDate;
              const isActive = order.status !== 'Completed' && order.status !== 'Cancelled';

              const isMerged = Boolean(order.isMerged || (order.totalRounds && order.totalRounds > 1));
              const currentRound = order.totalRounds || 1;
              const billPrintKey = isMerged ? `${order.id}_r${currentRound}` : order.id;

              const isUnprinted =
                (!order.billPrintCount || order.billPrintCount === 0) &&
                (!order.printCount || order.printCount === 0) &&
                !order.billPrinted &&
                !autoPrintedBillIdsRef.current.has(billPrintKey) &&
                !autoPrintedBillIdsRef.current.has(order.id) &&
                !isBillPrinted(order.id, currentRound, order);

              // KOT-FIRST GUARANTEE: Never print bill before KOT has been printed/confirmed!
              const isKotPrinted = Boolean(
                (order.kotPrintCount && order.kotPrintCount > 0) ||
                order.kotPrinted ||
                autoPrintedKotBatchesRef.current.has(`${order.id}_initial`) ||
                isKotBatchPrinted(order.id, 1, order)
              );
              if (!isKotPrinted) {
                return false;
              }

              // Auto Bill timing delay check:
              const elapsedMs = now - createdAt;
              const isDelayMet = delayMs <= 0 || elapsedMs >= delayMs;

              return isCurrentShift && isActive && isUnprinted && isDelayMet;
            });

            unprintedEligibleOrders.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));

            for (const order of unprintedEligibleOrders) {
              const isMerged = Boolean(order.isMerged || (order.totalRounds && order.totalRounds > 1));
              const currentRound = order.totalRounds || 1;
              const billPrintKey = isMerged ? `${order.id}_r${currentRound}` : order.id;

              const lockAcquired = tryAcquirePrintLock(billPrintKey, 'bill');
              if (!lockAcquired) continue;

              const discountAmount = Number(order.discountAmount) || 0;
              const menuSum = (order.items || []).reduce((acc: number, it: any) => acc + (Number(it.price) * Number(it.quantity) || 0), 0);
              const totalAmount = Number(order.totalAmount) || Math.max(0, Math.round((menuSum - discountAmount) * 100) / 100);

              const computedBase = (order.items || []).reduce((acc: number, it: any) => {
                const bRate = Math.round(((Number(it.price) || 0) / 1.05) * 100) / 100;
                return acc + Math.round((bRate * (Number(it.quantity) || 1)) * 100) / 100;
              }, 0);
              const subtotal = (order.subtotal && order.subtotal <= totalAmount) ? Number(order.subtotal) : (computedBase > 0 ? computedBase : totalAmount);
              const taxable = Math.max(0, subtotal - discountAmount);
              const taxAmount = Number(order.taxAmount) || Math.max(0, Math.round((totalAmount - taxable) * 100) / 100);
              const roundOff = order.roundOff !== undefined && order.roundOff !== null ? Number(order.roundOff) : 0;

              const normalizedOrder = {
                id: order.id,
                invoiceNo: order.invoiceNo,
                tableNumber: order.tableNumber,
                customerName: order.customerName || '',
                orderType: order.orderType || 'Dine-In',
                items: order.items || [],
                subtotal,
                discountAmount,
                taxAmount,
                roundOff,
                totalAmount,
                paymentMode: order.paymentMode || 'Cash',
                splitPayment: order.splitPayment,
                status: order.status || 'New',
                createdAt: order.createdAt || Date.now(),
                isMerged: Boolean(order.isMerged || (order.totalRounds && order.totalRounds > 1)),
                totalRounds: order.totalRounds || (order.kotBatches ? order.kotBatches.length : 1),
                hasAddons: Boolean(order.hasAddons || (order.totalRounds && order.totalRounds > 1)),
                kotBatches: order.kotBatches,
              };

              try {
                const res = await PrinterService.printCustomerBill(
                  normalizedOrder,
                  restaurantDetails,
                  false,
                  {
                    ...cfg,
                    windowsPrinterName: frontDeskPrinter,
                  }
                );
                if (res.success) {
                  commitBillPrinted(billPrintKey);
                  commitBillPrinted(order.id);
                  await recordOrderPrint(order.id, 'bill');
                } else {
                  releasePrintLock(billPrintKey, 'bill');
                }
              } catch (err) {
                console.warn('Background Front Desk auto-print bill error:', err);
                releasePrintLock(billPrintKey, 'bill');
              }

              // Auto-transition to Preparing after printing
              const transitionKey = `${order.id}-Preparing`;
              if (!processedTransitionsRef.current.has(transitionKey)) {
                processedTransitionsRef.current.add(transitionKey);
                updateOrderStatus(order.id, 'Preparing').catch(() => {});
              }

              if (unprintedEligibleOrders.length > 1) {
                await new Promise((r) => setTimeout(r, 1200));
              }
            }
          }

          // 3. AUTOMATIC STATUS PROGRESSION FOR PREPARING -> COMPLETED
          for (const order of merged) {
            if (!order || !order.id) continue;
            const orderUpdatedAt = Number(order.updatedAt) || Number(order.createdAt) || now;
            const status = String(order.status || 'New').trim();

            if (status === 'Preparing' && now - orderUpdatedAt >= PREPARATION_AUTO_COMPLETE_MS) {
              const transitionKey = `${order.id}-Completed`;
              if (!processedTransitionsRef.current.has(transitionKey)) {
                processedTransitionsRef.current.add(transitionKey);
                updateOrderStatus(order.id, 'Completed').catch(() => {});
              }
            }
          }

          lastTimestampRef.current = currentTimestamp;
        }
      } catch (err) {
        console.warn('Background printer loop check warning:', err);
      } finally {
        isPollingRef.current = false;
      }
    };

    // Run initial check immediately
    backgroundPrintLoop();

    // Fast 2-second polling with unthrottled Web Worker ticker
    let worker: Worker | null = null;
    let fallbackTimer: NodeJS.Timeout | null = null;

    try {
      const blob = new Blob(
        [
          `let t = null;
          self.onmessage = function(e) {
            if (e.data === 'start') {
              if (t) clearInterval(t);
              t = setInterval(function() {
                self.postMessage('tick');
              }, ${FAST_POLL_INTERVAL_MS});
            } else if (e.data === 'stop') {
              if (t) clearInterval(t);
              t = null;
            }
          };`,
        ],
        { type: 'application/javascript' }
      );
      const workerUrl = URL.createObjectURL(blob);
      worker = new Worker(workerUrl);
      worker.onmessage = () => {
        backgroundPrintLoop();
      };
      worker.postMessage('start');
    } catch {
      fallbackTimer = setInterval(() => backgroundPrintLoop(), FAST_POLL_INTERVAL_MS);
    }

    // Online / Offline window detection
    const handleOnline = () => {
      const now = Date.now();
      if (offlineStartTimeRef.current) {
        setOutageDurationMs(now - offlineStartTimeRef.current);
      }
      wasOfflineRef.current = true;
      backgroundPrintLoop(true);
    };

    const handleOffline = () => {
      wasOfflineRef.current = true;
      if (!offlineStartTimeRef.current) {
        offlineStartTimeRef.current = Date.now();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Immediate check on tab visibility change
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        backgroundPrintLoop(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Listen to local printer config changes
    const handleConfigEvent = () => {
      backgroundPrintLoop(true);
    };
    window.addEventListener('hotel_pos_printer_config_changed', handleConfigEvent);
    window.addEventListener('storage', (e) => {
      if (
        e.key === 'hotel_pos_printer_config' ||
        e.key === LS_AUTO_PRINTED_BILL_KEY ||
        e.key === LS_AUTO_PRINTED_KOT_KEY
      ) {
        backgroundPrintLoop(true);
      }
    });

    // Cross-tab broadcast listener for instant wakeup
    let bc: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('hotel_pos_auto_print');
        bc.onmessage = (event) => {
          if (event.data?.type === 'CONFIG_CHANGED') {
            backgroundPrintLoop(true);
          } else if (event.data?.type === 'ORDER_CREATED') {
            const orderId = event.data?.orderId;
            if (event.data?.alreadyPrintedKot && orderId) {
              // Immediately commit locally so the background loop never double-prints this KOT!
              commitKotBatchPrinted(`${orderId}_initial`);
              if (event.data?.batchNumber) {
                commitKotBatchPrinted(`${orderId}_b${event.data.batchNumber}`);
              }
            }
            backgroundPrintLoop(true);
          }
        };
      }
    } catch {
      // BroadcastChannel unsupported
    }

    return () => {
      isMounted = false;
      if (worker) {
        worker.postMessage('stop');
        worker.terminate();
      }
      if (fallbackTimer) clearInterval(fallbackTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('hotel_pos_printer_config_changed', handleConfigEvent);
      if (bc) bc.close();
    };
  }, [isCatchUpModalOpen]);

  return (
    <>
      <OutageCatchUpModal
        isOpen={isCatchUpModalOpen}
        orders={catchUpOrders}
        outageDurationMs={outageDurationMs}
        onPrintSelected={handleCatchUpPrintSelected}
        onMarkHandled={handleCatchUpMarkAllHandled}
        onClose={() => {
          setIsCatchUpModalOpen(false);
          setCatchUpOrders([]);
        }}
      />
    </>
  );
}
