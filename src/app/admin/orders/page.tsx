import { getOrders, getSettings, getDailySalesSummary } from '@/app/actions';
import OrdersClient from './OrdersClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function OrdersPage() {
  const [initialOrders, settings, dailySummary] = await Promise.all([
    getOrders(),
    getSettings(),
    getDailySalesSummary(),
  ]);
  
  return (
    <OrdersClient 
      initialOrders={initialOrders} 
      initialSettings={settings} 
      initialDailySummary={dailySummary} 
    />
  );
}
