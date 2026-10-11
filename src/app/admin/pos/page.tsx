import { getCategories, getItems, getSettings, getNextInvoiceNumber } from '@/app/actions';
import POSClient from './POSClient';

export const metadata = {
  title: 'POS Billing Counter - Shifa Hotel',
  description: 'Quick order punching and thermal receipt billing terminal',
};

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
