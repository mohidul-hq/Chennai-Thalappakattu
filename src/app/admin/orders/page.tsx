import { getOrders } from '@/app/actions';
import OrdersClient from './OrdersClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function OrdersPage() {
  const initialOrders = await getOrders();
  
  return <OrdersClient initialOrders={initialOrders} />;
}
