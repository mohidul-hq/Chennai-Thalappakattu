import { getItems, getCategories, getSettings } from '@/app/actions';
import AdminDashboardClient from './AdminDashboardClient';

export default async function AdminDashboard() {
  const items = await getItems();
  const categories = await getCategories();
  const settings = await getSettings();
  const visitorCount = settings?.visitors || 0;
  return <AdminDashboardClient items={items} categories={categories} visitorCount={visitorCount} settings={settings} />;
}
