import { getItems, getCategories } from '@/app/actions';
import MenuItemsClient from './MenuItemsClient';

export default async function MenuItemsPage() {
  const items = await getItems();
  const categories = await getCategories();
  
  return <MenuItemsClient initialItems={items} categories={categories} />;
}
