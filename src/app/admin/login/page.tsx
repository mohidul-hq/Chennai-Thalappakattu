'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { loginAdmin, getSettings } from '@/app/actions';
import {
  WifiOff,
  ShieldCheck,
  Eye,
  EyeOff,
  KeyRound,
  User,
  Lock,
  ArrowRight
} from 'lucide-react';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(false);
  const [showForgotHelper, setShowForgotHelper] = useState(false);
  const [restaurantName, setRestaurantName] = useState('Chennai Thalappakattu');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = `${restaurantName} - POS Terminal Sign In`;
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

  const getInitials = (name: string) => {
    const words = name.trim().split(/\s+/);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return name.substring(0, 2).toUpperCase() || 'CT';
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
    <div className="admin-theme min-h-screen bg-background text-foreground flex flex-col lg:grid lg:grid-cols-12 selection:bg-[#c59b27]/30 selection:text-foreground">
      {/* LEFT COLUMN: Pure Futuristic Visual Showcase (No text needed, hidden on mobile, visible lg+) */}
      <section className="hidden lg:block lg:col-span-7 xl:col-span-7 2xl:col-span-8 relative bg-slate-950 overflow-hidden select-none border-r border-border/40">
        {/* Full-bleed Futuristic Image */}
        <img
          src="https://images.unsplash.com/photo-1550966871-3ed3cdb5ed0c?q=85&w=1920&auto=format&fit=crop"
          alt=""
          className="absolute inset-0 w-full h-full object-cover object-center scale-105 transition-transform duration-1000"
        />

        {/* Cinematic Tech & Vignette Overlays for Ambient Interface Depth */}
        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-slate-950/20 to-card" />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-slate-950/40" />
        <div className="absolute inset-0 bg-[#090d16]/30 backdrop-contrast-[1.08] backdrop-brightness-95" />

        {/* Ambient Radial Lighting Accents */}
        <div className="absolute -top-24 -left-24 w-96 h-96 bg-[#c59b27]/25 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 left-1/3 w-96 h-96 bg-blue-600/20 rounded-full blur-3xl pointer-events-none" />
      </section>

      {/* RIGHT COLUMN: Modern Clean Terminal Auth Pane */}
      <section className="lg:col-span-5 xl:col-span-5 2xl:col-span-4 flex flex-col justify-between p-6 sm:p-10 xl:p-14 bg-card min-h-screen relative z-10">
        {/* Mobile Top Header (Visible on mobile/tablet screens only) */}
        <div className="lg:hidden flex items-center justify-between pb-6 mb-6 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-[#c59b27] to-[#997415] text-slate-950 font-black text-sm flex items-center justify-center shadow-md">
              {getInitials(restaurantName)}
            </div>
            <div>
              <h2 className="text-sm font-bold text-foreground">{restaurantName}</h2>
              <p className="text-[11px] text-muted-foreground">POS Terminal Sign In</p>
            </div>
          </div>
          {isOffline && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
              <WifiOff className="w-3 h-3" /> Offline
            </span>
          )}
        </div>

        {/* Center Sign In Container */}
        <div className="my-auto w-full max-w-md mx-auto space-y-6">
          <div className="space-y-2 text-left">
            <div className="hidden lg:inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-muted text-muted-foreground text-[11px] font-bold uppercase tracking-wider mb-1">
              <Lock className="w-3 h-3 text-primary" />
              Operator Authentication
            </div>
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
              Sign In to Terminal
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Enter your authorized credentials to unlock POS billing, KDS orders, and dashboard controls.
            </p>
          </div>

          {/* Offline Mode Banner */}
          {isOffline && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
              <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Device Operating in Offline Mode</p>
                <p className="mt-0.5 text-[11px] opacity-90">
                  Network connection is unavailable. Emergency local authentication is active for previously verified terminals.
                </p>
              </div>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleLogin} className="space-y-4">
            {error && (
              <div className="p-3 bg-red-500/10 text-red-600 dark:text-red-400 text-xs rounded-xl border border-red-500/20 font-semibold flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Username Field without Quick Fill */}
            <div className="space-y-1.5">
              <label htmlFor="username" className="text-xs font-bold text-foreground">
                Username or ID
              </label>
              <div className="relative">
                <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">
                  <User className="w-4 h-4" />
                </div>
                <input
                  id="username"
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter username"
                  autoComplete="username"
                  className="w-full h-12 pl-10 pr-3.5 rounded-xl bg-background text-foreground border border-border text-sm font-medium outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all placeholder:text-muted-foreground/50"
                />
              </div>
            </div>

            {/* Password Field without Quick Fill */}
            <div className="space-y-1.5">
              <label htmlFor="password" className="text-xs font-bold text-foreground">
                Access Password
              </label>
              <div className="relative">
                <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  id="password"
                  type={passwordVisible ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="w-full h-12 pl-10 pr-11 rounded-xl bg-background text-foreground border border-border text-sm font-medium outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all placeholder:text-muted-foreground/50"
                />
                <button
                  type="button"
                  onClick={() => setPasswordVisible(!passwordVisible)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer rounded-lg hover:bg-muted"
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

            {/* Remember & Credentials Info Helper */}
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  id="remember-device"
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="w-4 h-4 rounded border-border text-primary focus:ring-primary cursor-pointer accent-[#c59b27]"
                />
                <span className="text-xs text-muted-foreground font-medium">
                  Remember this POS terminal
                </span>
              </label>

              <button
                type="button"
                onClick={() => setShowForgotHelper(!showForgotHelper)}
                className="text-xs font-semibold text-primary hover:underline cursor-pointer"
              >
                Default credentials?
              </button>
            </div>

            {showForgotHelper && (
              <div className="p-3 bg-primary/10 border border-primary/20 rounded-xl text-xs text-foreground flex items-start gap-2.5 animate-in fade-in duration-200">
                <KeyRound className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-foreground">Terminal Default Credentials</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    User: <strong className="font-mono text-foreground">admin</strong> &bull; Password: <strong className="font-mono text-foreground">admin123</strong>
                  </p>
                </div>
              </div>
            )}

            {/* High-Velocity Submit Button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 bg-gradient-to-r from-[#c59b27] via-[#d4a82b] to-[#c59b27] hover:brightness-105 active:scale-[0.99] text-slate-950 font-black text-sm rounded-xl transition-all shadow-md shadow-[#c59b27]/25 disabled:opacity-50 cursor-pointer mt-2 flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <span className="w-4 h-4 border-2 border-slate-950/30 border-t-slate-950 rounded-full animate-spin" />
                  <span>Verifying terminal credentials...</span>
                </>
              ) : (
                <>
                  <span>Sign In to Terminal</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {/* Quick Keyboard Enter Hint */}
          <div className="pt-2 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <span>Press</span>
            <kbd className="px-1.5 py-0.5 rounded bg-muted border border-border font-mono font-bold text-[10px] text-foreground">
              ↵ Enter
            </kbd>
            <span>to authenticate instantly</span>
          </div>
        </div>

        {/* Footer Security Badges */}
        <div className="pt-6 border-t border-border flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span className="font-medium">256-Bit TLS Secured Terminal</span>
          </div>
          <div className="flex items-center gap-3 text-[11px]">
            <span>{restaurantName}</span>
            <span>&bull;</span>
            <span className="font-mono">FlowPOS 3.0</span>
          </div>
        </div>
      </section>
    </div>
  );
}
