import { getOrders, getSettings } from '@/app/actions';
import OrdersClient from './OrdersClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function OrdersPage() {
  const [initialOrders, settings] = await Promise.all([
    getOrders(),
    getSettings(),
  ]);
  
  return <OrdersClient initialOrders={initialOrders} initialSettings={settings} />;
}
