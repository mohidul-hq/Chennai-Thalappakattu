'use client';

import { useState } from 'react';
import { Save, Store, MapPin, Phone, FileText } from 'lucide-react';
import { updateSettings, uploadImage, toggleMaintenanceMode } from '@/app/actions';
export default function SettingsClient({ initialSettings }: { initialSettings: any }) {
  const [settings, setSettings] = useState(initialSettings || {});

  const [restaurantName, setRestaurantName] = useState(settings.restaurantName || '');
  const [address, setAddress] = useState(settings.address || '');
  const [phone, setPhone] = useState(settings.phone || '');
  const [mapUrl, setMapUrl] = useState(settings.mapUrl || '');
  const [showDietary, setShowDietary] = useState(settings.showDietary ?? true);
  const [showTodaySpecial, setShowTodaySpecial] = useState(settings.showTodaySpecial ?? false);
  const [acceptOrders, setAcceptOrders] = useState(settings.acceptOrders ?? false);
  const [theme, setTheme] = useState(settings.theme || 'default');
  const [frontPageImage, setFrontPageImage] = useState(settings.frontPageImage || '');
  const [uploadingImage, setUploadingImage] = useState(false);
  
  const [isMaintenanceMode, setIsMaintenanceMode] = useState(settings.isMaintenanceMode ?? false);
  const [showPasswordPrompt, setShowPasswordPrompt] = useState(false);
  const [maintenancePassword, setMaintenancePassword] = useState('');

  const handleMaintenanceToggleClick = () => {
    setShowPasswordPrompt(true);
    setMaintenancePassword('');
  };

  const handleConfirmMaintenance = async () => {
    if (!maintenancePassword) {
      alert("Password is required");
      return;
    }
    const newStatus = !isMaintenanceMode;
    const res = await toggleMaintenanceMode(maintenancePassword, newStatus);
    if (res.success) {
      setIsMaintenanceMode(newStatus);
      setShowPasswordPrompt(false);
      setMaintenancePassword('');
      alert(`Maintenance mode ${newStatus ? 'enabled' : 'disabled'}`);
    } else {
      alert(res.error || 'Failed to toggle maintenance mode');
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append('file', e.target.files[0]);
      const url = await uploadImage(formData);
      setFrontPageImage(url);
    } catch (err) {
      alert('Failed to upload image');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSave = async () => {
    const payload = {
      restaurantName,
      address,
      phone,
      mapUrl,
      showDietary,
      showTodaySpecial,
      acceptOrders,
      theme,
      frontPageImage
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

            <div className="grid gap-2">
              <label className="text-sm font-medium flex items-center gap-2">
                <MapPin className="w-4 h-4 text-muted-foreground" /> Google Maps URL (Optional)
              </label>
              <input value={mapUrl} onChange={e => setMapUrl(e.target.value)} placeholder="https://maps.app.goo.gl/..." type="url" className="border border-border rounded-md px-3 py-2 bg-transparent text-sm outline-none focus:border-primary" />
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

        <section className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
          <div className="border-b border-border bg-muted/20 px-6 py-4 flex items-center gap-2">
            <FileText className="w-5 h-5 text-muted-foreground" />
            <h2 className="font-semibold text-lg">Appearance</h2>
          </div>
          
          <div className="p-6 flex flex-col gap-5">
            <div className="grid gap-2">
              <label className="text-sm font-medium block">Theme</label>
              <select 
                value={theme}
                onChange={(e) => setTheme(e.target.value)}
                className="border border-border rounded-md px-3 py-2 bg-transparent text-sm outline-none focus:border-primary"
              >
                <option value="default">Default Light</option>
                <option value="dark">Dark Mode</option>
                <option value="warm">Warm & Cozy</option>
                <option value="ocean">Ocean Blue</option>
              </select>
            </div>

            <div className="grid gap-2 border-t border-border pt-5">
              <label className="text-sm font-medium block">Front Page Background Image</label>
              {frontPageImage && (
                <div className="mb-2">
                  <img src={frontPageImage} alt="Front Page Preview" className="w-48 h-32 object-cover rounded-md border border-border" />
                </div>
              )}
              <input 
                type="file" 
                accept="image/*"
                onChange={handleImageUpload}
                disabled={uploadingImage}
                className="text-sm"
              />
              {uploadingImage && <span className="text-xs text-muted-foreground">Uploading...</span>}
            </div>
          </div>
        </section>

        <section className="bg-card border border-border rounded-lg shadow-sm overflow-hidden mt-6">
          <div className="border-b border-border bg-muted/20 px-6 py-4 flex items-center gap-2 text-red-500">
            <h2 className="font-semibold text-lg">Danger Zone</h2>
          </div>
          <div className="p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-sm font-medium block">Site Under Maintenance</span>
                <span className="text-xs text-muted-foreground">Take the site offline for visitors. Password required.</span>
              </div>
              <button 
                onClick={handleMaintenanceToggleClick} 
                className={`px-4 py-2 rounded-md font-semibold text-sm ${isMaintenanceMode ? 'bg-red-500 text-white hover:bg-red-600' : 'bg-secondary text-secondary-foreground hover:bg-secondary/80'}`}
              >
                {isMaintenanceMode ? 'Turn Off Maintenance' : 'Turn On Maintenance'}
              </button>
            </div>
            
            {showPasswordPrompt && (
              <div className="mt-4 p-4 border border-border rounded-md bg-muted/30">
                <label className="text-sm font-medium block mb-2">Enter Maintenance Password:</label>
                <div className="flex gap-2">
                  <input 
                    type="password" 
                    value={maintenancePassword}
                    onChange={(e) => setMaintenancePassword(e.target.value)}
                    className="border border-border rounded-md px-3 py-2 text-sm outline-none focus:border-primary flex-1"
                    placeholder="Password"
                  />
                  <button 
                    onClick={handleConfirmMaintenance}
                    className="bg-primary text-primary-foreground px-4 py-2 rounded-md font-semibold text-sm hover:bg-primary/90"
                  >
                    Confirm
                  </button>
                  <button 
                    onClick={() => setShowPasswordPrompt(false)}
                    className="bg-secondary text-secondary-foreground px-4 py-2 rounded-md font-semibold text-sm hover:bg-secondary/80"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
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
