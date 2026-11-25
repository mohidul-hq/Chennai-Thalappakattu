import { getOrders, getSettings } from '@/app/actions';
import FloorClient from './FloorClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function FloorPage() {
  const [initialOrders, settings] = await Promise.all([
    getOrders(),
    getSettings(),
  ]);

  return (
    <FloorClient
      initialOrders={initialOrders}
      settings={settings}
    />
  );
}

