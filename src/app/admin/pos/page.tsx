import { Suspense } from 'react';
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
    <Suspense fallback={<div className="h-screen flex items-center justify-center text-sm font-medium text-muted-foreground">Loading POS Billing Terminal...</div>}>
      <POSClient
        categories={categories || []}
        initialItems={items || []}
        settings={settings || {}}
        nextInvoiceNo={nextInvoiceNo || 'INV-001'}
        initialTakeawayToken={nextTakeawayToken || '1'}
      />
    </Suspense>
  );
}
