import { getLoyaltySettings } from '@/app/actions';
import LoyaltyClient from './LoyaltyClient';

export default async function LoyaltyPage() {
  const loyaltySettings = await getLoyaltySettings();

  return <LoyaltyClient settings={loyaltySettings} />;
}
