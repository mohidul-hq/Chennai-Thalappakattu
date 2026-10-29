import { getCategories, getItems, getSettings, getNextInvoiceNumber, getNextTakeawayTokenNumber } from '@/app/actions';
import POSClient from '@/app/admin/pos/POSClient';

export async function generateMetadata() {
  const settings = await getSettings();
  const hotelName = settings?.restaurantName?.trim() || 'FlowPOS';
  return {
    title: `POS Billing - ${hotelName}`,
    description: `Quick order punching and thermal receipt billing terminal for ${hotelName}`,
  };
}

export default async function POSPage() {
  const [categories, items, settings, nextInvoiceNo, nextTakeawayToken] = await Promise.all([
    getCategories(),
    getItems(),
    getSettings(),
    getNextInvoiceNumber(),
    getNextTakeawayTokenNumber(),
  ]);

  return (
    <POSClient
      categories={categories || []}
      initialItems={items || []}
      settings={settings || {}}
      nextInvoiceNo={nextInvoiceNo || 'INV-001'}
      initialTakeawayToken={nextTakeawayToken || '1'}
    />
  );
}
