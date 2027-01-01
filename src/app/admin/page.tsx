import { getItems, getCategories, getSettings } from '@/app/actions';
import AdminDashboardClient from './AdminDashboardClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function AdminDashboard() {
  const [items, categories, settings] = await Promise.all([
    getItems(),
    getCategories(),
    getSettings(),
  ]);

  const visitorCount = settings?.visitors || 0;

  return (
    <AdminDashboardClient
      items={items || []}
      categories={categories || []}
      visitorCount={visitorCount}
      settings={settings}
      orders={[]}
      salesSummary={null}
    />
  );
}
