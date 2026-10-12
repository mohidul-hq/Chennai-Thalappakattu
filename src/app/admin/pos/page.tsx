import { getCategories, getItems, getSettings, getNextInvoiceNumber } from '@/app/actions';
import POSClient from '@/app/admin/pos/POSClient';

export async function generateMetadata() {
  const settings = await getSettings();
  const hotelName = (settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS';
  return {
    title: `POS Billing - ${hotelName}`,
    description: `Quick order punching and thermal receipt billing terminal for ${hotelName}`,
  };
}

export default async function POSPage() {
  const [categories, items, settings, nextInvoiceNo] = await Promise.all([
    getCategories(),
    getItems(),
    getSettings(),
    getNextInvoiceNumber(),
  ]);

  return (
    <POSClient
      categories={categories || []}
      initialItems={items || []}
      settings={settings || {}}
      nextInvoiceNo={nextInvoiceNo || 'INV-001'}
    />
  );
}
