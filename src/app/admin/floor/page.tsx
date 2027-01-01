import { getSettings } from '@/app/actions';
import FloorClient from './FloorClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function FloorPage() {
  const settings = await getSettings();

  return (
    <FloorClient
      initialOrders={[]}
      settings={settings}
    />
  );
}

