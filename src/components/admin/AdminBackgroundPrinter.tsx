'use client';

import { useEffect, useRef } from 'react';
import { PrinterService } from '@/lib/printer/PrinterService';
import { getStoredPrinterConfig } from '@/lib/printer/printerStorage';
import {
  getOrders,
  getLatestOrderTimestamp,
  recordOrderPrint,
  updateOrderStatus,
  getSettings,
} from '@/app/actions';
import { mergeWithOfflineOrders } from '@/lib/offline/offlineSync';

const LS_AUTO_PRINTED_KEY = 'hotel_pos_auto_printed_ids';
const MAX_AUTO_PRINT_AGE_MS = 15 * 60 * 1000; // 15 mins freshness window (ignores stale/yesterday orders)
const PREPARATION_AUTO_COMPLETE_MS = 15 * 60 * 1000; // 15 mins cooking duration
const FAST_POLL_INTERVAL_MS = 2000; // 2s polling ensures auto-printing within 2-4 seconds (< 15s)

export default function AdminBackgroundPrinter() {
  const isPollingRef = useRef(false);
  const lastTimestampRef = useRef('0');
  const autoPrintedIdsRef = useRef<Set<string>>(new Set());
  const processedTransitionsRef = useRef<Set<string>>(new Set());
  const restaurantDetailsRef = useRef<any>({ name: 'Hotel POS' });
  const prevAutoPrintEnabledRef = useRef<boolean>(false);

  // Load printed IDs from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LS_AUTO_PRINTED_KEY);
      if (saved) {
        const arr = JSON.parse(saved);
        if (Array.isArray(arr)) {
          arr.forEach((id: string) => autoPrintedIdsRef.current.add(id));
        }
      }
    } catch {
      // ignore
    }

    getSettings()
      .then((s) => {
        if (s) {
          restaurantDetailsRef.current = {
            name: s.restaurantName || 'Hotel POS',
            address: s.address || '',
            phone: s.phone || '',
            gstin: s.gstin || s.printer?.gstin || '',
            fssai: s.fssai || '',
          };
        }
      })
      .catch(() => {});
  }, []);

  // Multi-tab atomic lock: guarantees only ONE tab prints an order even with multiple windows open
  const tryAcquirePrintLock = (orderId: string): boolean => {
    try {
      const lockKey = `hotel_pos_print_lock_${orderId}`;
      const now = Date.now();
      const existing = localStorage.getItem(lockKey);
      if (existing && now - Number(existing) < 25000) {
        // Another tab already claimed this print job within 25 seconds
        return false;
      }
      localStorage.setItem(lockKey, now.toString());
      return true;
    } catch {
      return true;
    }
  };

  const releasePrintLock = (orderId: string) => {
    try {
      const lockKey = `hotel_pos_print_lock_${orderId}`;
      localStorage.removeItem(lockKey);
    } catch {
      // ignore
    }
  };

  const commitOrderPrinted = (orderId: string) => {
    try {
      autoPrintedIdsRef.current.add(orderId);
      const list = Array.from(autoPrintedIdsRef.current).slice(-200);
      localStorage.setItem(LS_AUTO_PRINTED_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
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
          return;
        }

        const cfg = getStoredPrinterConfig();
        const isFrontDeskAuto = Boolean(cfg.autoPrintFrontDesk);
        const wasAutoPrintOff = !prevAutoPrintEnabledRef.current;
        prevAutoPrintEnabledRef.current = isFrontDeskAuto;

        // Detect if auto-print was just toggled from OFF to ON
        const autoPrintJustEnabled = isFrontDeskAuto && wasAutoPrintOff;

        const currentTimestamp = await getLatestOrderTimestamp();
        const prevTimestamp = lastTimestampRef.current;
        const isFirstPoll = prevTimestamp === '0';
        const hasNewOrderOnServer = currentTimestamp !== prevTimestamp;

        // Trigger conditions:
        // 1. A new order arrived (timestamp changed)
        // 2. First boot poll
        // 3. User just turned Auto-Print ON (must check for pending unprinted orders that arrived while OFF!)
        // 4. Forced sweep from visibility change or broadcast event
        // 5. Periodic fallback check every 8 seconds (every 4 ticks) when auto-print is ON, guaranteeing no order ever stays unprinted
        const isPeriodicSweep = isFrontDeskAuto && pollCountRef.current % 4 === 0;

        if (isFirstPoll || hasNewOrderOnServer || autoPrintJustEnabled || forceSweep || isPeriodicSweep) {
          const freshOrders = await getOrders();
          const merged = await mergeWithOfflineOrders(freshOrders);
          if (!isMounted) return;

          const restaurantDetails = restaurantDetailsRef.current;
          const now = Date.now();

          // If Front Desk Auto-Print is ON:
          if (isFrontDeskAuto) {
            // Find all eligible unprinted orders:
            // - Created within the last 15 minutes (protects against printing stale yesterday orders)
            // - Active order (not Completed or Cancelled)
            // - Not already printed (printCount === 0 and billPrintCount === 0)
            // - Not claimed in memory or localStorage
            const unprintedEligibleOrders = merged.filter((order) => {
              if (!order || !order.id) return false;
              const createdAt = Number(order.createdAt) || now;
              const isRecent = now - createdAt <= MAX_AUTO_PRINT_AGE_MS;
              const isActive = order.status !== 'Completed' && order.status !== 'Cancelled';
              const isUnprinted =
                (!order.billPrintCount || order.billPrintCount === 0) &&
                (!order.printCount || order.printCount === 0) &&
                !autoPrintedIdsRef.current.has(order.id);

              return isRecent && isActive && isUnprinted;
            });

            // Sort oldest first so backlog orders print in chronological sequence
            unprintedEligibleOrders.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));

            for (const order of unprintedEligibleOrders) {
              // Attempt atomic multi-tab claim
              const lockAcquired = tryAcquirePrintLock(order.id);
              if (!lockAcquired) continue;

              const subtotal = Number(order.subtotal) || Number(order.totalAmount) || 0;
              const taxAmount = Number(order.taxAmount) || Math.round(subtotal * 0.05 * 100) / 100;
              const totalAmount = Number(order.totalAmount) || subtotal + taxAmount;

              const normalizedOrder = {
                id: order.id,
                invoiceNo: order.invoiceNo,
                tableNumber: order.tableNumber,
                customerName: order.customerName || '',
                orderType: order.orderType || 'Dine-In',
                items: order.items || [],
                subtotal,
                discountAmount: Number(order.discountAmount) || 0,
                taxAmount,
                totalAmount,
                paymentMode: order.paymentMode || 'Cash',
                status: order.status || 'New',
                createdAt: order.createdAt || Date.now(),
              };

              // Front Desk Auto-Print: ONLY ONE COPY OF CUSTOMER BILL
              const frontDeskPrinter = cfg.frontDeskPrinterName || cfg.windowsPrinterName || '';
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
                  commitOrderPrinted(order.id);
                  await recordOrderPrint(order.id, 'bill');
                } else {
                  // Print failed or spooler unavailable: release lock so it can retry
                  releasePrintLock(order.id);
                }
              } catch (err) {
                console.warn('Background Front Desk auto-print bill error:', err);
                releasePrintLock(order.id);
              }

              // Auto-transition to Preparing after printing
              const transitionKey = `${order.id}-Preparing`;
              if (!processedTransitionsRef.current.has(transitionKey)) {
                processedTransitionsRef.current.add(transitionKey);
                updateOrderStatus(order.id, 'Preparing').catch(() => {});
              }

              // Small delay between multiple backlog prints to avoid thermal spooler buffer choke
              if (unprintedEligibleOrders.length > 1) {
                await new Promise((r) => setTimeout(r, 600));
              }
            }
          }

          // 2. AUTOMATIC STATUS PROGRESSION FOR PREPARING -> COMPLETED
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
    // Chrome/Edge throttle background tab setInterval to 60s, but Web Workers are NOT throttled!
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
      // Fallback to standard setInterval if Web Worker is not allowed by environment
      fallbackTimer = setInterval(() => backgroundPrintLoop(), FAST_POLL_INTERVAL_MS);
    }

    // Immediate check on tab visibility change (recovers from browser background timer suspension)
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        backgroundPrintLoop(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Listen to local printer config changes (e.g. user toggles auto-print ON/OFF in header or settings)
    const handleConfigEvent = () => {
      backgroundPrintLoop(true);
    };
    window.addEventListener('hotel_pos_printer_config_changed', handleConfigEvent);
    window.addEventListener('storage', (e) => {
      if (e.key === 'hotel_pos_printer_config' || e.key === LS_AUTO_PRINTED_KEY) {
        backgroundPrintLoop(true);
      }
    });

    // Cross-tab broadcast listener for instant wakeup
    let bc: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('hotel_pos_auto_print');
        bc.onmessage = (event) => {
          if (event.data?.type === 'CONFIG_CHANGED' || event.data?.type === 'ORDER_CREATED') {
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
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('hotel_pos_printer_config_changed', handleConfigEvent);
      if (bc) bc.close();
    };
  }, []);

  return null;
}
