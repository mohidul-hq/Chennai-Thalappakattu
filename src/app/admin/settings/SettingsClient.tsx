'use client';

import { useState } from 'react';
import { Save, Store, MapPin, Phone, FileText } from 'lucide-react';
import { updateSettings } from '@/app/actions';

export default function SettingsClient({ initialSettings }: { initialSettings: any }) {
  const [settings, setSettings] = useState(initialSettings || {});

  const [restaurantName, setRestaurantName] = useState(settings.restaurantName || '');
  const [address, setAddress] = useState(settings.address || '');
  const [phone, setPhone] = useState(settings.phone || '');
  const [showDietary, setShowDietary] = useState(settings.showDietary ?? true);
  const [showTodaySpecial, setShowTodaySpecial] = useState(settings.showTodaySpecial ?? false);
  const [acceptOrders, setAcceptOrders] = useState(settings.acceptOrders ?? false);

  const handleSave = async () => {
    const payload = {
      restaurantName,
      address,
      phone,
      showDietary,
      showTodaySpecial,
      acceptOrders
    };
    await updateSettings(payload);
    setSettings(payload);
    alert('Settings saved successfully!');
  };

  return (
    <div className="flex flex-col gap-8 w-full max-w-[800px] pb-10 mx-auto">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground mt-1">Manage your restaurant details and system preferences</p>
      </header>

      <div className="flex flex-col gap-6">
        <section className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
          <div className="border-b border-border bg-muted/20 px-6 py-4 flex items-center gap-2">
            <Store className="w-5 h-5 text-muted-foreground" />
            <h2 className="font-semibold text-lg">Restaurant Profile</h2>
          </div>
          
          <div className="p-6 flex flex-col gap-5">
            <div className="grid gap-2">
              <label className="text-sm font-medium">Restaurant Name</label>
              <input value={restaurantName} onChange={e => setRestaurantName(e.target.value)} type="text" className="border border-border rounded-md px-3 py-2 bg-transparent text-sm outline-none focus:border-primary" />
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-medium flex items-center gap-2">
                <MapPin className="w-4 h-4 text-muted-foreground" /> Address
              </label>
              <textarea 
                value={address} onChange={e => setAddress(e.target.value)}
                rows={3}
                className="border border-border rounded-md px-3 py-2 bg-transparent text-sm outline-none focus:border-primary resize-none" 
              />
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-medium flex items-center gap-2">
                <Phone className="w-4 h-4 text-muted-foreground" /> Contact Number
              </label>
              <input value={phone} onChange={e => setPhone(e.target.value)} type="text" className="border border-border rounded-md px-3 py-2 bg-transparent text-sm outline-none focus:border-primary" />
            </div>
          </div>
        </section>

        <section className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
          <div className="border-b border-border bg-muted/20 px-6 py-4 flex items-center gap-2">
            <FileText className="w-5 h-5 text-muted-foreground" />
            <h2 className="font-semibold text-lg">Menu Preferences</h2>
          </div>
          
          <div className="p-6 flex flex-col gap-5">
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <span className="text-sm font-medium block">Show 'Dietary' labels</span>
                <span className="text-xs text-muted-foreground">Display Veg/Non-Veg icons on menu items</span>
              </div>
              <input type="checkbox" checked={showDietary} onChange={e => setShowDietary(e.target.checked)} className="accent-primary w-5 h-5" />
            </label>
            
            <div className="border-t border-border pt-5">
              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <span className="text-sm font-medium block">Show 'Today's Special' Section</span>
                  <span className="text-xs text-muted-foreground">Highlight special items at the top of the menu</span>
                </div>
                <input type="checkbox" checked={showTodaySpecial} onChange={e => setShowTodaySpecial(e.target.checked)} className="accent-primary w-5 h-5" />
              </label>
            </div>
            
            <div className="border-t border-border pt-5">
              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <span className="text-sm font-medium block">Accept Digital Orders</span>
                  <span className="text-xs text-muted-foreground">Allow customers to place orders from the menu</span>
                </div>
                <input type="checkbox" checked={acceptOrders} onChange={e => setAcceptOrders(e.target.checked)} className="accent-primary w-5 h-5" />
              </label>
            </div>
          </div>
        </section>

        <div className="flex justify-end pt-4">
          <button onClick={handleSave} className="flex items-center gap-2 bg-primary text-primary-foreground px-6 py-3 rounded-md font-semibold hover:bg-primary/90 transition-colors shadow-sm">
            <Save className="w-4 h-4" />
            Save Changes
          </button>
        </div>
      </div>
    </div>
  );
}
