'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { loginAdmin } from '@/app/actions';
import { Lock, WifiOff } from 'lucide-react';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const updateOnlineStatus = () => {
      setIsOffline(typeof navigator !== 'undefined' ? !navigator.onLine : false);
    };
    updateOnlineStatus();
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    return () => {
      window.removeEventListener('online', updateOnlineStatus);
      window.removeEventListener('offline', updateOnlineStatus);
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    const cleanUser = username.trim();

    // Check if device is offline or server unreachable
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      tryOfflineLogin(cleanUser, password);
      return;
    }

    try {
      const res = await loginAdmin(cleanUser, password);
      if (res.success) {
        // Cache offline authorization footprint
        try {
          localStorage.setItem('hotel_pos_offline_auth', JSON.stringify({
            user: cleanUser,
            timestamp: Date.now()
          }));
        } catch {
          // ignore
        }
        router.push('/admin/pos');
        router.refresh();
      } else {
        setError(res.error || 'Login failed');
        setLoading(false);
      }
    } catch (err: any) {
      console.warn('Network call failed, attempting offline verification:', err);
      // Fallback to offline verification if network request failed
      tryOfflineLogin(cleanUser, password);
    }
  };

  const tryOfflineLogin = (cleanUser: string, pass: string) => {
    try {
      let isAllowed = false;
      const cached = localStorage.getItem('hotel_pos_offline_auth');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.user === cleanUser) {
          isAllowed = true;
        }
      }
      // If no cache or first offline launch, verify against standard admin credentials
      if (!isAllowed && cleanUser === 'admin' && pass === 'password123') {
        isAllowed = true;
      }

      if (isAllowed) {
        // Set offline authentication session cookie client-side
        document.cookie = 'admin_session=authenticated; path=/; max-age=28800; SameSite=Lax';
        sessionStorage.setItem('hotel_pos_offline_active', 'true');
        router.push('/admin/pos');
        return;
      } else {
        setError('Invalid offline credentials. Please use your saved admin login.');
        setLoading(false);
      }
    } catch {
      setError('Unable to authenticate offline.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-[400px] bg-card border border-border rounded-2xl shadow-xl overflow-hidden">
        
        <div className="p-8 pb-6 flex flex-col items-center text-center border-b border-border bg-muted/20">
          <div className="w-12 h-12 bg-primary text-primary-foreground rounded-full flex items-center justify-center mb-4 shadow-sm">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Admin Login</h1>
          <p className="text-sm text-muted-foreground mt-2">Sign in to manage your restaurant menu</p>
          {isOffline && (
            <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 text-xs font-semibold">
              <WifiOff className="w-3.5 h-3.5" /> Offline Mode &bull; Emergency Login Available
            </div>
          )}
        </div>

        <form onSubmit={handleLogin} className="p-8 flex flex-col gap-5">
          {error && (
            <div className="p-3 bg-destructive/10 text-destructive text-sm rounded-lg border border-destructive/20 text-center font-medium">
              {error}
            </div>
          )}

          <div className="grid gap-2">
            <label className="text-sm font-semibold text-foreground">Username</label>
            <input 
              type="text" 
              required
              value={username}
              onChange={e => setUsername(e.target.value)}
              className="w-full px-4 py-2.5 bg-background text-foreground border border-border rounded-xl text-sm outline-none focus:border-primary transition-colors placeholder:text-muted-foreground"
              placeholder="Enter username"
            />
          </div>

          <div className="grid gap-2">
            <label className="text-sm font-semibold text-foreground">Password</label>
            <input 
              type="password" 
              required
              value={password}
              onChange={e => setPassword(e.target.value)}
              className="w-full px-4 py-2.5 bg-background text-foreground border border-border rounded-xl text-sm outline-none focus:border-primary transition-colors placeholder:text-muted-foreground"
              placeholder="Enter password"
            />
          </div>

          <button 
            type="submit" 
            disabled={loading}
            className="w-full mt-2 bg-primary text-primary-foreground font-bold py-3 rounded-xl hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {loading ? 'Authenticating...' : 'Sign In'}
          </button>
        </form>

      </div>
    </div>
  );
}
