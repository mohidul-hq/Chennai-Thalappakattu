'use client';

import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, MapPin, Phone, ChefHat, Clock, Flame } from 'lucide-react';
import { useEffect, useState, useMemo } from 'react';

import { trackVisitor } from '@/app/actions';
import { RESTAURANT_LOGO_BASE64, RESTAURANT_LOGO_URL } from '@/lib/restaurantLogo';

const shimmer = (w: number, h: number) => `
<svg width="${w}" height="${h}" version="1.1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
  <defs>
    <linearGradient id="g">
      <stop stop-color="#f6f7f8" offset="20%" />
      <stop stop-color="#edeef1" offset="50%" />
      <stop stop-color="#f6f7f8" offset="70%" />
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="#f6f7f8" />
  <rect id="r" width="${w}" height="${h}" fill="url(#g)" />
  <animate xlink:href="#r" attributeName="x" from="-${w}" to="${w}" dur="1s" repeatCount="indefinite"  />
</svg>`;

const toBase64 = (str: string) =>
  typeof window === 'undefined'
    ? Buffer.from(str).toString('base64')
    : window.btoa(str);

const shimmerDataUrl = `data:image/svg+xml;base64,${toBase64(shimmer(100, 100))}`;

export default function LandingClient({
  items,
  settings,
  popularItems,
}: {
  items: any[];
  settings: any;
  popularItems?: any[];
}) {
  const [mounted, setMounted] = useState(false);
  const [stamps, setStamps] = useState(0);
  const [activeOrderId, setActiveOrderId] = useState('');
  const [activeOrderToken, setActiveOrderToken] = useState('');

  useEffect(() => {
    setMounted(true);
    trackVisitor().catch(console.error);
    const savedStamps = parseInt(localStorage.getItem('loyalty_stamps') || '0');
    setStamps(savedStamps);

    try {
      const raw = localStorage.getItem('shifa_active_order_session');
      if (raw) {
        const session = JSON.parse(raw);
        if (session && session.orderId && session.placedAt && Date.now() - session.placedAt < 45 * 60 * 1000) {
          setActiveOrderId(session.orderId);
          setActiveOrderToken(session.trackingToken || '');
        } else {
          localStorage.removeItem('shifa_active_order_session');
          localStorage.removeItem('shifa_last_order_id');
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const popularDishes = useMemo(() => {
    if (Array.isArray(popularItems) && popularItems.length > 0) {
      return popularItems.slice(0, 10);
    }
    const available = items.filter((i: any) => i.status === 'Available');
    const popular = available.filter((i: any) => i.isPopular);
    const specials = available.filter((i: any) => !i.isPopular && i.isSpecial);
    const others = available.filter((i: any) => !i.isPopular && !i.isSpecial);
    return [...popular, ...specials, ...others].slice(0, 10);
  }, [popularItems, items]);

  const brandName = settings?.restaurantName?.trim() || 'FlowPOS';

  return (
    <div className="w-full bg-[#f9fafb] dark:bg-[#09090b] text-foreground min-h-screen font-sans flex items-center justify-center">
      <main className="flex flex-col w-full max-w-[480px] min-h-screen relative shadow-2xl bg-white dark:bg-[#141416]">
        
        {/* Elegant Hero Section */}
        <section className={`relative h-[420px] w-full overflow-hidden transition-all duration-1000 ${mounted ? 'opacity-100 translate-y-0' : 'opacity-0'}`}>
          <Image 
            src={settings.frontPageImage || "https://images.unsplash.com/photo-1631515243349-e0cb75fb8d3a?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3ODc2NDd8MHwxfHNlYXJjaHwxfHxwcmVtaXVtJTIwSW5kaWFuJTIwY2hpY2tlbiUyMGJpcnlhbmklMjBicmFzcyUyMGJvd2wlMjByZXN0YXVyYW50fGVufDF8MHx8fDE3OTA2OTU4Mzl8MA&ixlib=rb-4.1.0&q=80&w=400"}
            alt={`${brandName} food`}
            fill
            sizes="(max-width: 480px) 100vw, 480px"
            quality={90}
            placeholder="blur"
            blurDataURL={shimmerDataUrl}
            className="object-cover animate-[slowZoom_20s_ease-in-out_infinite_alternate]"
            priority
          />
          <div className="absolute inset-0 bg-gradient-to-t from-card via-card/60 to-transparent"></div>
          
          <div className="absolute inset-0 flex flex-col items-center justify-end pb-10 text-center z-10 px-6">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden border-2 border-white/90 dark:border-white/20 shadow-xl bg-white dark:bg-[#18181b] mb-3 p-1 flex items-center justify-center shrink-0">
              <img
                src={RESTAURANT_LOGO_BASE64 || RESTAURANT_LOGO_URL}
                alt={brandName}
                className="w-full h-full object-contain rounded-xl"
              />
            </div>
            <p className="text-[11px] tracking-[0.3em] text-[#FF5722] uppercase font-bold mb-2 px-3 py-1 bg-white/90 dark:bg-black/80 backdrop-blur-sm rounded-full shadow-xs">
              Digital Menu &amp; Web App
            </p>
            <h1 className="text-[34px] sm:text-[38px] font-black tracking-tight text-card-foreground drop-shadow-sm leading-none mb-2">
              {brandName}
            </h1>
          </div>
        </section>

        {/* Clean Center Content */}
        <section className={`flex flex-col flex-1 px-6 pb-8 gap-8 items-center text-center transition-all duration-1000 delay-300 ${mounted ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}>
          
          <div className="flex flex-col gap-2 max-w-[320px] mt-2">
            <h2 className="text-xl font-bold text-foreground">Welcome to {brandName}</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Discover our carefully curated menu featuring delicious flavors, fresh ingredients, and authentic recipes.
            </p>
          </div>

          <div className="relative w-full max-w-[320px]">
            {/* Appetite-stimulating glowing background */}
            <div className="absolute inset-0 bg-gradient-to-r from-[#FF5722] to-[#E63946] rounded-2xl blur-lg opacity-40 animate-pulse"></div>
            
            <Link 
              href="/menu" 
              className="group relative w-full h-14 rounded-2xl bg-gradient-to-r from-[#FF5722] to-[#E63946] hover:from-[#f4511e] hover:to-[#d63031] flex items-center justify-center gap-3 text-white font-black text-base shadow-[0_8px_25px_rgba(255,87,34,0.35)] hover:shadow-[0_12px_32px_rgba(255,87,34,0.45)] hover:-translate-y-0.5 active:scale-[0.98] transition-all duration-200 tap-target-44"
            >
              <span>Explore Menu</span>
              <ArrowRight className="w-5 h-5 group-hover:translate-x-1.5 transition-transform" />
            </Link>
          </div>

          {activeOrderId && mounted ? (
            <Link 
              href={`/order-status?id=${activeOrderId}${activeOrderToken ? `&token=${encodeURIComponent(activeOrderToken)}` : ''}`}
              className="relative w-full max-w-[320px] flex items-center justify-between bg-card border-2 border-orange-500/50 text-foreground p-4 rounded-2xl shadow-md hover:bg-muted/50 transition-all -mt-4 group animate-pulse tap-target-44"
            >
              <div className="flex items-center gap-3 relative z-10">
                <div className="w-10 h-10 bg-orange-500/10 rounded-full flex items-center justify-center shrink-0 text-[#FF5722]">
                  <ChefHat className="w-5 h-5" />
                </div>
                <div className="flex flex-col text-left">
                  <span className="font-bold text-sm leading-tight text-[#FF5722]">Food Cooking in Kitchen 👨‍🍳</span>
                  <span className="text-muted-foreground text-xs font-mono">#{activeOrderId}</span>
                </div>
              </div>
              <div className="relative z-10 bg-gradient-to-r from-[#FF5722] to-[#E63946] text-white px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-sm">
                View
              </div>
            </Link>
          ) : mounted ? (
            <Link
              href="/order-status"
              className="w-full max-w-[320px] h-12 rounded-xl bg-card border border-border hover:border-orange-500/50 text-foreground flex items-center justify-center gap-2 text-xs font-semibold shadow-xs hover:bg-muted/40 transition-all -mt-4 tap-target-44"
            >
              <ChefHat className="w-4 h-4 text-[#FF5722]" />
              <span>Check Order Status</span>
            </Link>
          ) : null}

          {settings?.loyalty?.enabled && mounted && (
            <Link 
              href="/loyalty"
              className="relative w-full max-w-[320px] flex items-center justify-between bg-card border-2 border-primary text-foreground p-4 rounded-xl shadow-sm hover:bg-muted/50 transition-colors -mt-4 group"
            >
              <div className="flex items-center gap-3 relative z-10">
                <div className="w-10 h-10 bg-primary/10 rounded-full flex items-center justify-center shrink-0">
                  <span className="text-xl">🎁</span>
                </div>
                <div className="flex flex-col text-left">
                  <span className="font-bold text-base leading-tight">My Gifts</span>
                  <span className="text-muted-foreground text-xs font-medium">You have {stamps} stamp{stamps !== 1 ? 's' : ''}</span>
                </div>
              </div>
              <div className="relative z-10 bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm font-bold shadow-sm">
                View
              </div>
            </Link>
          )}

          {/* Top 10 Popular Dishes Showcase */}
          {settings?.showPopularDishes !== false && popularDishes.length > 0 && mounted && (
            <div className="w-full flex flex-col gap-3 text-left pt-2 border-t border-border/70">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-1.5">
                  <div className="p-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
                    <Flame className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                  </div>
                  <h3 className="font-black text-sm text-foreground">Popular Dishes</h3>
                </div>
                <Link href="/menu" className="text-xs font-bold text-primary flex items-center gap-0.5 hover:underline">
                  <span>See all</span>
                  <ArrowRight className="w-3 h-3" />
                </Link>
              </div>

              <div className="flex gap-2.5 overflow-x-auto pb-2 scrollbar-hide snap-x -mx-6 px-6">
                {popularDishes.slice(0, 10).map((dish: any) => (
                  <Link
                    key={dish.id}
                    href="/menu"
                    className="snap-start shrink-0 w-[140px] bg-card border border-border/80 hover:border-amber-500/50 rounded-2xl p-2 flex flex-col shadow-2xs hover:shadow-md transition-all group"
                  >
                    <div className="h-[95px] w-full rounded-xl overflow-hidden relative bg-muted/40 mb-2">
                      {dish.image ? (
                        <Image
                          src={dish.image}
                          alt={dish.name}
                          fill
                          sizes="140px"
                          quality={75}
                          placeholder="blur"
                          blurDataURL={shimmerDataUrl}
                          className="object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] text-muted-foreground p-1 text-center font-semibold">
                          {dish.name}
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent opacity-60 pointer-events-none" />
                      <div className="absolute bottom-1.5 left-2">
                        <p className="text-white font-black text-xs tracking-tight drop-shadow-md">₹{dish.price}</p>
                      </div>
                      {dish.dietary && (
                        <div className="absolute top-1.5 right-1.5">
                          <span
                            className={`w-3.5 h-3.5 rounded-md flex items-center justify-center bg-white/95 dark:bg-black/80 shadow-2xs border ${
                              dish.dietary === 'Veg' ? 'border-emerald-500' : 'border-rose-500'
                            }`}
                            title={dish.dietary}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                dish.dietary === 'Veg' ? 'bg-emerald-600' : 'bg-rose-600'
                              }`}
                            />
                          </span>
                        </div>
                      )}
                    </div>
                    <span className="font-bold text-[11px] leading-tight text-foreground line-clamp-1 group-hover:text-primary transition-colors">
                      {dish.name}
                    </span>
                    <span className="text-[10px] text-muted-foreground mt-0.5 font-medium">
                      {dish.dietary}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Minimal Location Block */}
          <div className="flex flex-col w-full max-w-[320px] mt-auto pt-8 border-t border-border gap-5">
            <div className="flex items-start gap-4 text-left">
              <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center shrink-0">
                <MapPin className="w-5 h-5 text-foreground" />
              </div>
              <div className="flex flex-col justify-center">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider mb-0.5">Location</span>
                <p className="text-[13px] text-foreground font-medium leading-snug">
                  {settings.address || 'Opp. Mahindra Showroom, Bathu Basti, Garacharma, Sri Vijaya Puram, South Andaman'}
                </p>
              </div>
            </div>
            
            <div className="grid grid-cols-2 gap-3 w-full">
              <a 
                href={`tel:${settings.phone || '+91 9531976493'}`} 
                className="flex items-center justify-center gap-2 h-11 rounded-lg border-2 border-primary text-primary font-semibold text-sm hover:bg-primary/5 transition-colors"
              >
                <Phone className="w-4 h-4" />
                Call Us
              </a>
              <a 
                href={settings.mapUrl || `https://maps.google.com/?q=${encodeURIComponent(settings.address || 'Opp. Mahindra Showroom, Bathu Basti, Garacharma, Sri Vijaya Puram, South Andaman')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 h-11 rounded-lg bg-secondary text-secondary-foreground font-semibold text-sm hover:bg-secondary/80 transition-colors"
              >
                <MapPin className="w-4 h-4" />
                Directions
              </a>
            </div>

            <div className="pt-2 text-center">
              <p className="text-[11px] text-muted-foreground">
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
        </section>
        
      </main>

      <style dangerouslySetInnerHTML={{__html: `
        @keyframes slowZoom {
          0% { transform: scale(1); }
          100% { transform: scale(1.15); }
        }
      `}} />
    </div>
  );
}
