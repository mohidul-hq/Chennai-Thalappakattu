import { Suspense } from 'react';
import { getSettings, getOrderStatus } from '@/app/actions';
import OrderStatusPageClient from './OrderStatusPageClient';

export default async function OrderStatusPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; token?: string }>;
}) {
  const { id, token } = await searchParams;
  const cleanId = id ? decodeURIComponent(id).trim() : '';
  const cleanToken = token ? decodeURIComponent(token).trim() : '';
  const settings = await getSettings();

  let initialOrder = null;
  if (cleanId) {
    const res = await getOrderStatus(cleanId, cleanToken);
    if (res.success && res.order) {
      initialOrder = res.order;
    }
  }

  return (
    <Suspense fallback={
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-10 h-10 border-3 border-primary/20 border-t-primary rounded-full animate-spin" />
      </div>
    }>
      <OrderStatusPageClient
        orderId={cleanId}
        trackingToken={cleanToken}
        initialOrder={initialOrder}
        settings={settings}
      />
    </Suspense>
  );
}
