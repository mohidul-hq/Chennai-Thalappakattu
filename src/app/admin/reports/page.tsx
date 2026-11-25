import { getAdminOrders, getSettings, getCategories, getItems, getDailySalesSummary } from '@/app/actions';
import ReportsClient from './ReportsClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function ReportsPage() {
  const [initialOrders, settings, categories, items, dailySummary] = await Promise.all([
    getAdminOrders({ dateRange: 'today' }),
    getSettings(),
    getCategories(),
    getItems(),
    getDailySalesSummary(),
  ]);

  return (
    <ReportsClient
      initialOrders={initialOrders || []}
      settings={settings || {}}
      categories={categories || []}
      menuItems={items || []}
      initialDailySummary={dailySummary || null}
    />
  );
}
