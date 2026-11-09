'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { loginAdmin, getSettings } from '@/app/actions';
import {
  WifiOff,
  Eye,
  EyeOff,
  User,
  Lock,
  ArrowRight
} from 'lucide-react';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [restaurantName, setRestaurantName] = useState('Chennai Thalappakattu');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = `${restaurantName} - Login`;
    }
    getSettings().then((settings) => {
      if (settings?.restaurantName?.trim()) {
        setRestaurantName(settings.restaurantName.trim());
      }
    }).catch(() => {});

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
  }, [restaurantName]);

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
    <div className="relative h-screen max-h-screen w-full overflow-hidden flex items-center justify-center lg:justify-end p-6 sm:p-10 lg:pr-20 xl:pr-28 select-none bg-slate-950">
      {/* =========================================================================
          FULL-SCREEN BACKGROUND IMAGE (Edge to Edge across 100% of Viewport)
          ========================================================================= */}
      <img
        src="/hero-img.webp"
        alt="Restaurant Background"
        onError={(e) => {
          const target = e.target as HTMLImageElement;
          if (target.src.indexOf('hero-img.webp') !== -1) {
            target.src = '/Hero Img.webp';
          }
        }}
        className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none"
      />

      {/* Ambient Darkened Vignette Overlay for High Contrast and Focus */}
      <div className="absolute inset-0 bg-slate-950/40 backdrop-brightness-[0.88]" />

      {/* Soft Ambient Radial Accents */}
      <div className="absolute -top-32 -left-32 w-96 h-96 bg-amber-500/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 right-1/4 w-80 h-80 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

      {/* =========================================================================
          FLOATING AUTH CARD (Clean, Modern, Only Username, Password & Login Button)
          ========================================================================= */}
      <div className="relative z-10 w-full max-w-sm bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-white/40 dark:border-slate-800 shadow-2xl rounded-3xl p-8 sm:p-9 space-y-4">
        {/* Offline Alert if applicable */}
        {isOffline && (
          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/40 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
            <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="font-semibold text-[11px]">Offline mode active</span>
          </div>
        )}

        {/* Error Alert */}
        {error && (
          <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/40 flex items-center gap-2 text-xs text-red-700 dark:text-red-300 animate-in fade-in duration-150">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" />
            <span className="font-semibold text-[11px]">{error}</span>
          </div>
        )}

        {/* Form with ONLY Username, Password, and Login Button */}
        <form onSubmit={handleLogin} className="space-y-4">
          {/* Username Input */}
          <div className="relative rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 hover:bg-white dark:hover:bg-slate-800 focus-within:bg-white dark:focus-within:bg-slate-800 focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/20 transition-all">
            <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input
              id="username"
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              autoComplete="username"
              className="w-full h-12 pl-10 pr-3.5 bg-transparent text-sm font-medium text-slate-900 dark:text-slate-100 outline-none placeholder:text-slate-400"
            />
          </div>

          {/* Password Input */}
          <div className="relative rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 hover:bg-white dark:hover:bg-slate-800 focus-within:bg-white dark:focus-within:bg-slate-800 focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/20 transition-all">
            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input
              id="password"
              type={passwordVisible ? 'text' : 'password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              autoComplete="current-password"
              className="w-full h-12 pl-10 pr-10 bg-transparent text-sm font-medium text-slate-900 dark:text-slate-100 outline-none placeholder:text-slate-400"
            />
            <button
              type="button"
              onClick={() => setPasswordVisible(!passwordVisible)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors p-1 cursor-pointer"
              title={passwordVisible ? 'Hide password' : 'Show password'}
            >
              {passwordVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {/* Login Button */}
          <button
            type="submit"
            disabled={loading}
            className="w-full h-12 bg-gradient-to-r from-[#f59e0b] via-[#eab308] to-[#facc15] hover:brightness-105 active:scale-[0.99] text-slate-950 font-black text-sm rounded-xl transition-all shadow-lg shadow-amber-500/25 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2 mt-2"
          >
            {loading ? (
              <>
                <span className="w-4 h-4 border-2 border-slate-950/30 border-t-slate-950 rounded-full animate-spin" />
                <span>Logging in...</span>
              </>
            ) : (
              <>
                <span>Login</span>
                <ArrowRight className="w-4 h-4 stroke-[2.5]" />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
