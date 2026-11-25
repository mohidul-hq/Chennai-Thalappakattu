'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import TableSeatingModal from '@/components/admin/TableSeatingModal';
import { getOrders } from '@/app/actions';

export default function FloorClient({
  initialOrders,
  settings,
}: {
  initialOrders: any[];
  settings: any;
}) {
  const router = useRouter();
  const [liveOrders, setLiveOrders] = useState(initialOrders || []);

  const handleRefresh = async () => {
    try {
      const fresh = await getOrders();
      setLiveOrders(fresh);
    } catch {}
  };

  return (
    <div className="w-full h-full min-h-[calc(100vh-4rem)] p-2 sm:p-4 flex items-center justify-center">
      <TableSeatingModal
        isOpen={true}
        onClose={() => router.push('/admin')}
        tableCount={settings?.pos?.tableCount || 12}
        liveOrders={liveOrders}
        settings={settings}
        onRefreshOrders={handleRefresh}
        onSelectTableAndClient={(tbl, orderId, isNew, newName) => {
          const params = new URLSearchParams();
          if (tbl) params.set('table', tbl);
          if (orderId) params.set('orderId', orderId);
          if (isNew) params.set('isNew', 'true');
          if (newName) params.set('guestName', newName);
          router.push(`/admin/pos?${params.toString()}`);
        }}
      />
    </div>
  );
}

