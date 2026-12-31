import { getItems, getCategories, getSettings, getOrders, getDailySalesSummary } from '@/app/actions';
import AdminDashboardClient from './AdminDashboardClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function AdminDashboard() {
  const [items, categories, settings, orders, salesSummary] = await Promise.all([
    getItems(),
    getCategories(),
    getSettings(),
    getOrders(),
    getDailySalesSummary().catch(() => null),
  ]);

  const visitorCount = settings?.visitors || 0;

  return (
    <AdminDashboardClient
      items={items || []}
      categories={categories || []}
      visitorCount={visitorCount}
      settings={settings}
      orders={orders || []}
      salesSummary={salesSummary}
    />
  );
}
