import {
  getAdminOrders,
  getSettings,
  getCategories,
  getItems,
  getDailySalesSummary,
  getHistoricalZReports,
} from '@/app/actions';
import ReportsClient from './ReportsClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function ReportsPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const resolvedParams = searchParams ? await searchParams : {};
  const [initialOrders, settings, categories, items, dailySummary, initialZReports] = await Promise.all([
    getAdminOrders({ dateRange: 'today' }),
    getSettings(),
    getCategories(),
    getItems(),
    getDailySalesSummary(),
    getHistoricalZReports({ days: 7 }),
  ]);

  return (
    <ReportsClient
      initialOrders={initialOrders || []}
      settings={settings || {}}
      categories={categories || []}
      menuItems={items || []}
      initialDailySummary={dailySummary || null}
      initialZReports={initialZReports || []}
      initialTabParam={resolvedParams?.tab}
    />
  );
}
