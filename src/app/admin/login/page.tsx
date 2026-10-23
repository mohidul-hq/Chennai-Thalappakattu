'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { loginAdmin, getSettings } from '@/app/actions';
import { WifiOff, ShieldCheck, Eye, EyeOff, KeyRound, HelpCircle } from 'lucide-react';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(false);
  const [showForgotHelper, setShowForgotHelper] = useState(false);
  const [restaurantName, setRestaurantName] = useState('FlowPOS');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = 'FlowPOS - Admin Sign In';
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
  }, []);

  const getInitials = (name: string) => {
    const words = name.trim().split(/\s+/);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return name.substring(0, 2).toUpperCase() || 'FP';
  };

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
    <div className="admin-theme min-h-screen bg-slate-50 dark:bg-slate-950 text-foreground flex items-center justify-center p-4 selection:bg-blue-500/20">
      <main className="w-full max-w-[448px] flex flex-col items-center gap-6">
        {/* Sign-in Card */}
        <div className="w-full bg-card border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs p-8 flex flex-col gap-6">
          {/* Card Header Top */}
          <div className="flex flex-col items-center gap-4 text-center">
            {/* Small blue square MT mark */}
            <div className="h-10 w-10 rounded-lg bg-blue-600 text-white font-bold text-sm flex items-center justify-center shadow-xs">
              {getInitials(restaurantName)}
            </div>

            <div className="flex flex-col items-center gap-1">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                Welcome back
              </h1>
              <p className="text-sm text-muted-foreground">
                Sign in to manage {restaurantName}
              </p>
            </div>

            {isOffline && (
              <div className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 text-xs font-medium">
                <WifiOff className="w-3.5 h-3.5" />
                <span>Offline Mode &bull; Emergency Login Active</span>
              </div>
            )}
          </div>

          {/* Form */}
          <form onSubmit={handleLogin} className="flex flex-col gap-4">
            {error && (
              <div className="p-3 bg-red-500/10 text-red-600 dark:text-red-400 text-xs rounded-lg border border-red-500/20 text-center font-medium">
                {error}
              </div>
            )}

            {/* Username Input */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="username" className="text-xs font-semibold text-foreground">
                Username
              </label>
              <input
                id="username"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="you@flowpos.com"
                className="h-11 px-3.5 rounded-lg bg-background text-foreground border border-slate-200 dark:border-slate-800 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 transition-all placeholder:text-muted-foreground/60"
              />
            </div>

            {/* Password Input with Eye Icon */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="password" className="text-xs font-semibold text-foreground">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={passwordVisible ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full h-11 pl-3.5 pr-10 rounded-lg bg-background text-foreground border border-slate-200 dark:border-slate-800 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 transition-all placeholder:text-muted-foreground/60"
                />
                <button
                  type="button"
                  onClick={() => setPasswordVisible(!passwordVisible)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer rounded-md"
                  aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                >
                  {passwordVisible ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Remember Me & Forgot Password Row */}
            <div className="flex items-center justify-between pt-0.5">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  id="remember-device"
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                />
                <span className="text-xs text-muted-foreground font-normal">
                  Remember this device
                </span>
              </label>

              <button
                type="button"
                onClick={() => setShowForgotHelper(!showForgotHelper)}
                className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 hover:underline cursor-pointer"
              >
                Forgot password?
              </button>
            </div>

            {showForgotHelper && (
              <div className="p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 rounded-lg text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2">
                <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Terminal Default Credentials</p>
                  <p className="mt-0.5 text-blue-700 dark:text-blue-300">
                    Use username <span className="font-mono font-bold">admin</span> and password <span className="font-mono font-bold">admin123</span> (or credentials set in your environment file).
                  </p>
                </div>
              </div>
            )}

            {/* Full-width blue primary button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white font-medium text-sm rounded-lg transition-all shadow-xs disabled:opacity-50 cursor-pointer mt-1 flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Signing in...</span>
                </>
              ) : (
                'Sign in'
              )}
            </button>
          </form>

          {/* Subtle line with shield icon plus "Secure session" */}
          <div className="flex items-center justify-center gap-1.5 pt-1 text-xs text-muted-foreground border-t border-slate-100 dark:border-slate-800/80">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span>Secure session</span>
          </div>
        </div>

        {/* Small muted footer below the card */}
        <p className="text-xs text-muted-foreground text-center">
          FlowPOS for {restaurantName} &bull; v2.0
        </p>
      </main>
    </div>
  );
}
