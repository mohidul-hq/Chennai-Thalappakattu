import { getItems, getSettings, getPopularItems } from '@/app/actions';
import LandingClient from './LandingClient';
import { Wrench } from 'lucide-react';

export default async function LandingPage() {
  const [items, settings, popularItems] = await Promise.all([
    getItems(),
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

  return <LandingClient items={items} settings={settings} popularItems={popularItems} />;
}

