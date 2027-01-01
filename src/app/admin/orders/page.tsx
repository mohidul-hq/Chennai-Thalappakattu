import { getSettings } from '@/app/actions';
import OrdersClient from './OrdersClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function OrdersPage() {
  const settings = await getSettings();

  return (
    <OrdersClient
      initialOrders={[]}
      initialSettings={settings}
      initialDailySummary={null}
    />
  );
}
