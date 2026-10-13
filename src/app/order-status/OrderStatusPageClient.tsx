'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import OrderStatusTracker, { OrderStatusData } from '@/components/OrderStatusTracker';
import { ArrowLeft, ShieldCheck, Utensils, QrCode } from 'lucide-react';

interface OrderStatusPageClientProps {
  orderId: string;
  trackingToken?: string;
  initialOrder: OrderStatusData | null;
  settings: any;
}

export default function OrderStatusPageClient({
  orderId: initialOrderId,
  trackingToken: initialToken,
  initialOrder,
  settings,
}: OrderStatusPageClientProps) {
  const [activeOrderId, setActiveOrderId] = useState<string>(initialOrderId);
  const [activeToken, setActiveToken] = useState<string>(initialToken || '');
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('shifa_active_order_session');
        if (raw) {
          const session = JSON.parse(raw);
          // If no orderId in URL, use the stored active order session
          if (!initialOrderId && session?.orderId) {
            setActiveOrderId(session.orderId);
            setActiveToken(session.trackingToken || '');
          } else if (initialOrderId && session?.orderId === initialOrderId) {
            // Match token from localStorage if not in URL
            if (!initialToken && session.trackingToken) {
              setActiveToken(session.trackingToken);
            }
          }
        }
      } catch {
        // fallback
      }
    }
    setIsReady(true);
  }, [initialOrderId, initialToken]);

  const handleClearOrder = () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('shifa_active_order_session');
      localStorage.removeItem('shifa_last_order_id');
    }
    setActiveOrderId('');
    setActiveToken('');
    window.location.href = '/menu';
  };

  if (!isReady) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-10 h-10 border-3 border-primary/20 border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="w-full bg-background text-foreground min-h-screen">
      <main className="mx-auto max-w-[440px] min-h-screen flex flex-col">
        {activeOrderId ? (
          <OrderStatusTracker
            orderId={activeOrderId}
            trackingToken={activeToken}
            initialOrder={initialOrder}
            onClearOrder={handleClearOrder}
            restaurantName={(settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS'}
            restaurantPhone={settings?.phone || '+919933205840'}
            isModal={false}
          />
        ) : (
          <div className="p-6 flex-1 flex flex-col justify-center items-center text-center space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-muted border border-border flex items-center justify-center text-primary shadow-xs">
              <Utensils className="w-6 h-6" />
            </div>

            <div className="space-y-1.5">
              <h1 className="text-xl font-bold tracking-tight text-foreground">No Active Order</h1>
              <p className="text-xs text-muted-foreground leading-relaxed max-w-xs mx-auto">
                Place an order from the menu or scan your table QR code to track food preparation in real-time.
              </p>
            </div>

            <div className="w-full space-y-2.5 pt-2">
              <Link
                href="/menu"
                className="w-full h-11 bg-primary text-primary-foreground font-bold rounded-xl text-xs shadow-xs flex items-center justify-center gap-2 active:scale-98 transition-all"
              >
                <Utensils className="w-4 h-4" />
                <span>Open Digital Menu</span>
              </Link>
            </div>

            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground pt-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Home</span>
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
