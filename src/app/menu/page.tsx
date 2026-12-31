import { getItems, getCategories, getSettings, getPopularItems } from '@/app/actions';
import MenuClient from './MenuClient';
import { Wrench } from 'lucide-react';
import { Suspense } from 'react';

import MenuLoading from './loading';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function MenuPage() {
  const [items, categories, settings, popularItems] = await Promise.all([
    getItems(),
    getCategories(),
    getSettings(),
    getPopularItems(10),
  ]);

  if (settings.isMaintenanceMode) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-background text-foreground p-6 text-center">
        <Wrench className="w-16 h-16 text-primary mb-6 animate-pulse" />
        <h1 className="text-4xl font-bold mb-4 tracking-tight">Site Under Maintenance</h1>
        <p className="text-lg text-muted-foreground max-w-md mx-auto">
          We are currently updating our systems to serve you better. Please check back later!
        </p>
      </div>
    );
  }

  return (
    <Suspense fallback={<MenuLoading />}>
      <MenuClient
        items={items}
        categories={categories}
        settings={settings}
        initialPopularItems={popularItems}
      />
    </Suspense>
  );
}
