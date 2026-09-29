import { getItems, getSettings } from '@/app/actions';
import LandingClient from './LandingClient';

export default async function LandingPage() {
  const items = await getItems();
  const settings = await getSettings();
  
  return <LandingClient items={items} settings={settings} />;
}
