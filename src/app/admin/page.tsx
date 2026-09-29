import { getItems, getCategories } from '@/app/actions';
import AdminDashboardClient from './AdminDashboardClient';

export default async function AdminDashboard() {
  const items = await getItems();
  const categories = await getCategories();
  return <AdminDashboardClient items={items} categories={categories} />;
}
