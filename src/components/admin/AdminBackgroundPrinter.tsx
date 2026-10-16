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
import { KOTBatch } from '@/lib/printer/types';
import { mergeWithOfflineOrders } from '@/lib/offline/offlineSync';

const LS_AUTO_PRINTED_KEY = 'hotel_pos_auto_printed_ids';
const PREPARATION_AUTO_COMPLETE_MS = 15 * 60 * 1000; // 15 mins cooking duration
const NEW_TO_PREP_TIMEOUT_MS = 45 * 1000; // 45s fallback if not auto-printed

export default function AdminBackgroundPrinter() {
  const isPollingRef = useRef(false);
  const lastTimestampRef = useRef('0');
  const autoPrintedIdsRef = useRef<Set<string>>(new Set());
  const processedTransitionsRef = useRef<Set<string>>(new Set());
  const restaurantDetailsRef = useRef<any>({ name: 'Hotel POS' });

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

  const markOrderPrintedLocal = (orderId: string) => {
    autoPrintedIdsRef.current.add(orderId);
    try {
      const list = Array.from(autoPrintedIdsRef.current).slice(-200);
      localStorage.setItem(LS_AUTO_PRINTED_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    let isMounted = true;

    const backgroundPrintLoop = async () => {
      if (isPollingRef.current) return;
      isPollingRef.current = true;

      try {
        const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
        if (!isOnline) {
          return;
        }

        const currentTimestamp = await getLatestOrderTimestamp();
        const prevTimestamp = lastTimestampRef.current;
        const isFirstPoll = prevTimestamp === '0';

        if (isFirstPoll || currentTimestamp !== prevTimestamp) {
          const freshOrders = await getOrders();
          const merged = await mergeWithOfflineOrders(freshOrders);
          if (!isMounted) return;

          const cfg = getStoredPrinterConfig();
          const isKitchenAuto = Boolean(cfg.autoPrintKot);
          const isFrontDeskAuto = Boolean(cfg.autoPrintFrontDesk);

          const restaurantDetails = restaurantDetailsRef.current;
          const now = Date.now();

          for (const order of merged) {
            if (!order || !order.id) continue;

            const orderCreatedAt = Number(order.createdAt) || now;
            const orderUpdatedAt = Number(order.updatedAt) || orderCreatedAt;
            const status = String(order.status || 'New').trim();

            // 1. AUTO-PRINT NEW ORDERS IN BACKGROUND
            if (
              status === 'New' &&
              (!order.kotPrintCount || order.kotPrintCount === 0) &&
              !autoPrintedIdsRef.current.has(order.id)
            ) {
              if (isKitchenAuto || isFrontDeskAuto) {
                // Register immediately to prevent race conditions
                markOrderPrintedLocal(order.id);

                const kotBatch: KOTBatch = {
                  id: 'KOT-' + Date.now(),
                  batchNumber: 1,
                  timestamp: order.createdAt || Date.now(),
                  orderId: order.id,
                  tableNumber: order.tableNumber || '1',
                  type: 'NEW' as const,
                  items: order.items || [],
                };

                const subtotal = Number(order.subtotal) || Number(order.totalAmount) || 0;
                const taxAmount = Number(order.taxAmount) || Math.round(subtotal * 0.05 * 100) / 100;
                const totalAmount = Number(order.totalAmount) || (subtotal + taxAmount);

                const normalizedOrder = {
                  id: order.id,
                  invoiceNo: order.invoiceNo,
                  tableNumber: order.tableNumber,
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

                // Kitchen KOT Print
                if (isKitchenAuto) {
                  const kitchenPrinter = cfg.kitchenPrinterName || cfg.windowsPrinterName || '';
                  try {
                    const res = await PrinterService.printKOT(kotBatch, false, {
                      ...cfg,
                      windowsPrinterName: kitchenPrinter,
                    });
                    if (res.success) {
                      await recordOrderPrint(order.id, 'kot');
                    }
                  } catch (err) {
                    console.warn('Background Kitchen KOT print error:', err);
                  }
                }

                // Front Desk Receipt Print
                if (isFrontDeskAuto) {
                  const frontDeskPrinter = cfg.frontDeskPrinterName || cfg.windowsPrinterName || '';
                  const mode = cfg.frontDeskPrintMode || 'kot_and_bill';

                  if (mode === 'kot_and_bill') {
                    try {
                      const res = await PrinterService.printKOTAndBill(
                        kotBatch,
                        normalizedOrder,
                        restaurantDetails,
                        {
                          ...cfg,
                          windowsPrinterName: frontDeskPrinter,
                        }
                      );
                      if (res.success) {
                        await recordOrderPrint(order.id, 'bill');
                      }
                    } catch (err) {
                      console.warn('Background Front Desk print error:', err);
                    }
                  } else {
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
                        await recordOrderPrint(order.id, 'bill');
                      }
                    } catch (err) {
                      console.warn('Background Front Desk bill error:', err);
                    }
                  }
                }

                // Automatic transition to Preparing after successful print!
                const transitionKey = `${order.id}-Preparing`;
                if (!processedTransitionsRef.current.has(transitionKey)) {
                  processedTransitionsRef.current.add(transitionKey);
                  updateOrderStatus(order.id, 'Preparing').catch(() => {});
                }
              }
            }

            // 2. AUTOMATIC ORDER STATUS PROGRESSION
            // A. If order is in 'New' and time elapsed > 45s (fallback even if printer was turned off)
            if (status === 'New' && now - orderCreatedAt >= NEW_TO_PREP_TIMEOUT_MS) {
              const transitionKey = `${order.id}-Preparing`;
              if (!processedTransitionsRef.current.has(transitionKey)) {
                processedTransitionsRef.current.add(transitionKey);
                updateOrderStatus(order.id, 'Preparing').catch(() => {});
              }
            }

            // B. If order is in 'Preparing' and cooking time elapsed >= 15 minutes, auto-complete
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

    backgroundPrintLoop();
    // Poll continuously every 4 seconds in the background
    const timer = setInterval(backgroundPrintLoop, 4000);

    return () => {
      isMounted = false;
      clearInterval(timer);
    };
  }, []);

  return null;
}
