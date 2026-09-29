import { getItems, getCategories, getSettings } from '@/app/actions';
import MenuClient from './MenuClient';

export default async function MenuPage() {
  const items = await getItems();
  const categories = await getCategories();
  const settings = await getSettings();

  return <MenuClient items={items} categories={categories} settings={settings} />;
}
