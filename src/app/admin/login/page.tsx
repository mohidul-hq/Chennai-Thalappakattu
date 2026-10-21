'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { loginAdmin } from '@/app/actions';
import { WifiOff, ShieldCheck } from 'lucide-react';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = 'FlowPOS - Admin Login';
    }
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
        // Cache offline authorization footprint with password hash
        try {
          const enc = new TextEncoder();
          const hashBuffer = await crypto.subtle.digest(
            'SHA-256',
            enc.encode(`offline_auth_salt:${cleanUser}:${password}`)
          );
          const passHash = Array.from(new Uint8Array(hashBuffer))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');

          localStorage.setItem('hotel_pos_offline_auth', JSON.stringify({
            user: cleanUser,
            passHash,
            token: res.token,
            timestamp: Date.now()
          }));
        } catch {
          // ignore
        }
        window.location.href = '/admin/pos';
      } else {
        setError(res.error || 'Login failed');
        setLoading(false);
      }
    } catch (err: any) {
      console.warn('Network call failed, attempting offline verification:', err);
      try {
        await tryOfflineLogin(cleanUser, password);
      } finally {
        setLoading(false);
      }
    }
  };

  const tryOfflineLogin = async (cleanUser: string, rawPass: string) => {
    try {
      if (!rawPass) {
        setError('Password is required for offline login.');
        setLoading(false);
        return;
      }

      const cached = localStorage.getItem('hotel_pos_offline_auth');
      if (!cached) {
        setError('No verified offline session found for this device. Please connect to the network for first-time login.');
        setLoading(false);
        return;
      }

      const parsed = JSON.parse(cached);
      if (parsed?.user !== cleanUser || !parsed?.token || !parsed?.passHash) {
        setError('Invalid offline credentials for this device.');
        setLoading(false);
        return;
      }

      // Verify password hash
      const enc = new TextEncoder();
      const hashBuffer = await crypto.subtle.digest(
        'SHA-256',
        enc.encode(`offline_auth_salt:${cleanUser}:${rawPass}`)
      );
      const computedHash = Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

      if (computedHash !== parsed.passHash) {
        setError('Invalid offline password.');
        setLoading(false);
        return;
      }

      // Check session freshness (max 8 hours)
      const now = Date.now();
      const age = now - (Number(parsed.timestamp) || 0);
      if (age > 8 * 60 * 60 * 1000) {
        setError('Offline shift has expired (> 8 hours). Please connect to the network to refresh your session.');
        setLoading(false);
        return;
      }

      // Set offline authentication session cookie using valid cached token
      document.cookie = `admin_session=${parsed.token}; path=/; max-age=28800; SameSite=Lax`;
      sessionStorage.setItem('hotel_pos_offline_active', 'true');
      window.location.href = '/admin/pos';
      return;
    } catch {
      setError('Unable to authenticate offline.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-[400px] bg-card border border-border rounded-2xl shadow-xl overflow-hidden">
        
        <div className="p-8 pb-6 flex flex-col items-center text-center border-b border-border bg-muted/20">
          <h1 className="text-3xl font-black tracking-tight text-foreground flex items-center justify-center gap-1">
            Flow<span className="text-primary">POS</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-1.5 font-medium">
            Sign in to manage your restaurant console & orders
          </p>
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
            className="w-full mt-2 bg-primary text-primary-foreground font-bold py-3 rounded-xl hover:opacity-90 transition-opacity disabled:opacity-50 cursor-pointer shadow-sm active:scale-[0.99]"
          >
            {loading ? 'Authenticating...' : 'Sign In to FlowPOS'}
          </button>
        </form>

        <div className="px-6 py-3 bg-muted/40 border-t border-border/70 flex flex-col items-center justify-center gap-1.5 text-center">
          <div className="flex items-center justify-center gap-2">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            <span className="text-[11px] font-semibold text-muted-foreground">
              Secured by <span className="font-extrabold text-foreground">FlowPOS</span> v2.0
            </span>
          </div>
          <p className="text-[10px] text-muted-foreground">
            Designed &amp; Developed by{' '}
            <a
              href="https://mohidul-hq.me/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-foreground hover:text-primary transition-colors underline underline-offset-2"
            >
              Mohidul
            </a>
          </p>
        </div>

      </div>
    </div>
  );
}
