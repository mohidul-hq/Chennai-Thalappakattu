'use client';

import { useState, useEffect, useRef, useCallback } from 'react';

export type WaiterDeliveryState =
  | 'idle'
  | 'sending'
  | 'pending'
  | 'delivered'
  | 'unavailable'
  | 'expired'
  | 'error';

interface StoredWaiterState {
  cooldownUntil: number;
  requestId: string;
  status: WaiterDeliveryState;
}

function normalizeTable(t?: string): string {
  return String(t || '')
    .trim()
    .toLowerCase()
    .replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '')
    .replace(/^0+(\d+)/, '$1')
    .trim();
}

export function useWaiterCall(params: {
  orderId?: string;
  trackingToken?: string;
  tableNumber?: string;
  subTable?: string;
  isEligible: boolean;
}) {
  const { orderId, trackingToken, tableNumber, subTable, isEligible } = params;
  const normTable = normalizeTable(tableNumber);
  const storageKey = normTable ? `flowpos_waiter_call:${normTable}` : '';

  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);
  const [deliveryState, setDeliveryState] = useState<WaiterDeliveryState>('idle');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const inFlightRef = useRef<boolean>(false);
  const esRef = useRef<EventSource | null>(null);

  const persistState = useCallback(
    (next: StoredWaiterState) => {
      if (!storageKey || typeof window === 'undefined') return;
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {}
    },
    [storageKey],
  );

  const openStatusStream = useCallback(
    (requestId: string, oId: string, token: string, cooldownUntil: number) => {
      if (typeof window === 'undefined' || !requestId || !oId || !token) return;
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
      try {
        const url = `/api/waiter-call/status?requestId=${encodeURIComponent(requestId)}&orderId=${encodeURIComponent(oId)}&token=${encodeURIComponent(token)}`;
        const es = new EventSource(url);
        esRef.current = es;
        es.addEventListener('status', (ev: MessageEvent) => {
          try {
            const data = JSON.parse(ev.data);
            const st = data?.status as WaiterDeliveryState | undefined;
            if (st === 'delivered' || st === 'expired' || st === 'unavailable' || st === 'pending') {
              setDeliveryState(st);
              persistState({ cooldownUntil, requestId, status: st });
              if (st !== 'pending') {
                es.close();
                if (esRef.current === es) esRef.current = null;
              }
            }
          } catch {}
        });
        es.onerror = () => {
          es.close();
          if (esRef.current === es) esRef.current = null;
        };
      } catch {}
    },
    [persistState],
  );

  // Restore active cooldown & status on mount / refresh
  useEffect(() => {
    if (!storageKey || typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as StoredWaiterState;
      const remaining = Math.ceil((parsed.cooldownUntil - Date.now()) / 1000);
      if (remaining > 0) {
        setCooldownSeconds(remaining);
        setDeliveryState(parsed.status || 'pending');
        if (parsed.status === 'pending' && parsed.requestId && orderId && trackingToken) {
          openStatusStream(parsed.requestId, orderId, trackingToken, parsed.cooldownUntil);
        }
      } else {
        localStorage.removeItem(storageKey);
      }
    } catch {}
    return () => {
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
    };
  }, [storageKey, orderId, trackingToken, openStatusStream]);

  // 1-second countdown ticker
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds > 0]);

  const callWaiter = useCallback(async () => {
    if (!isEligible || inFlightRef.current || cooldownSeconds > 0) return;
    if (!orderId || !trackingToken || !tableNumber) {
      setDeliveryState('error');
      setErrorMsg('Session or table verification missing.');
      return;
    }

    inFlightRef.current = true;
    setErrorMsg('');
    setDeliveryState('sending');
    const requestId = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `wc_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const timestamp = Date.now();
    const optimisticCooldownUntil = timestamp + 30_000;
    setCooldownSeconds(30);
    persistState({ cooldownUntil: optimisticCooldownUntil, requestId, status: 'pending' });

    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate([40, 40, 40]);
    }

    try {
      const res = await fetch('/api/waiter-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId,
          orderId,
          trackingToken,
          table: tableNumber,
          subTable,
          timestamp,
        }),
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 429 && data?.cooldownSeconds) {
        const secs = Math.max(1, Number(data.cooldownSeconds));
        const nextUntil = Date.now() + secs * 1000;
        setCooldownSeconds(secs);
        setDeliveryState('pending');
        persistState({ cooldownUntil: nextUntil, requestId, status: 'pending' });
        return;
      }
      if (!res.ok || !data?.success) {
        setDeliveryState('error');
        setErrorMsg(data?.error || 'Could not reach staff.');
        return;
      }

      const st = (data.status || 'pending') as WaiterDeliveryState;
      const cdSecs = Number(data.cooldownSeconds) || 30;
      const nextUntil = Date.now() + cdSecs * 1000;
      setCooldownSeconds(cdSecs);
      setDeliveryState(st);
      persistState({ cooldownUntil: nextUntil, requestId, status: st });

      if (st === 'pending') {
        openStatusStream(requestId, orderId, trackingToken, nextUntil);
      }
    } catch {
      setDeliveryState('unavailable');
      setErrorMsg('POS is currently unreachable.');
    } finally {
      inFlightRef.current = false;
    }
  }, [isEligible, cooldownSeconds, orderId, trackingToken, tableNumber, subTable, persistState, openStatusStream]);

  return {
    callWaiter,
    cooldownSeconds,
    deliveryState,
    errorMsg,
    isLocked: inFlightRef.current || cooldownSeconds > 0 || deliveryState === 'sending',
  };
}
