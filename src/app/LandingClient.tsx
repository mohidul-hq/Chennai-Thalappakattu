'use client';

import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, MapPin, Phone, ChefHat, Clock } from 'lucide-react';
import { useEffect, useState } from 'react';

import { trackVisitor } from '@/app/actions';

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

export default function LandingClient({ items, settings }: { items: any[], settings: any }) {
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

  return (
    <div className="w-full bg-background text-foreground min-h-screen font-sans flex items-center justify-center">
      <main className="flex flex-col w-full max-w-[480px] min-h-screen relative shadow-2xl bg-card">
        
        {/* Elegant Hero Section */}
        <section className={`relative h-[420px] w-full overflow-hidden transition-all duration-1000 ${mounted ? 'opacity-100 translate-y-0' : 'opacity-0'}`}>
          <Image 
            src={settings.frontPageImage || "https://images.unsplash.com/photo-1631515243349-e0cb75fb8d3a?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3ODc2NDd8MHwxfHNlYXJjaHwxfHxwcmVtaXVtJTIwSW5kaWFuJTIwY2hpY2tlbiUyMGJpcnlhbmklMjBicmFzcyUyMGJvd2wlMjByZXN0YXVyYW50fGVufDF8MHx8fDE3OTA2OTU4Mzl8MA&ixlib=rb-4.1.0&q=80&w=400"}
            alt={`${(settings.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS'} food`}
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
            <p className="text-[11px] tracking-[0.3em] text-primary uppercase font-bold mb-3 px-3 py-1 bg-card/80 backdrop-blur-sm rounded-full">
              Digital Menu
            </p>
            <h1 className="text-[36px] font-extrabold tracking-tight text-card-foreground drop-shadow-sm leading-none mb-2">
              {(settings.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS'}
            </h1>
          </div>
        </section>

        {/* Clean Center Content */}
        <section className={`flex flex-col flex-1 px-6 pb-8 gap-8 items-center text-center transition-all duration-1000 delay-300 ${mounted ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}>
          
          <div className="flex flex-col gap-2 max-w-[320px] mt-2">
            <h2 className="text-xl font-medium text-foreground">Welcome to our restaurant</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Discover our carefully curated menu featuring the finest ingredients and authentic recipes.
            </p>
          </div>

          <div className="relative w-full max-w-[320px]">
            {/* Glowing animated background to highlight the button */}
            <div className="absolute inset-0 bg-primary/40 rounded-xl blur-lg animate-pulse"></div>
            
            <Link 
              href="/menu" 
              className="group relative w-full h-14 rounded-xl bg-primary flex items-center justify-center gap-3 text-primary-foreground font-semibold text-base shadow-[0_8px_30px_rgb(0,0,0,0.15)] hover:shadow-[0_8px_30px_rgb(0,0,0,0.3)] hover:-translate-y-1 transition-all duration-300"
            >
              Explore Menu
              <ArrowRight className="w-5 h-5 group-hover:translate-x-1.5 transition-transform" />
            </Link>
          </div>

          {activeOrderId && mounted ? (
            <Link 
              href={`/order-status?id=${activeOrderId}${activeOrderToken ? `&token=${encodeURIComponent(activeOrderToken)}` : ''}`}
              className="relative w-full max-w-[320px] flex items-center justify-between bg-card border-2 border-primary/50 text-foreground p-4 rounded-xl shadow-md hover:bg-muted/50 transition-all -mt-4 group animate-pulse"
            >
              <div className="flex items-center gap-3 relative z-10">
                <div className="w-10 h-10 bg-primary/10 rounded-full flex items-center justify-center shrink-0 text-primary">
                  <ChefHat className="w-5 h-5" />
                </div>
                <div className="flex flex-col text-left">
                  <span className="font-bold text-sm leading-tight text-primary">Active Order in Kitchen</span>
                  <span className="text-muted-foreground text-xs font-mono">#{activeOrderId}</span>
                </div>
              </div>
              <div className="relative z-10 bg-primary text-primary-foreground px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-sm">
                Track
              </div>
            </Link>
          ) : mounted ? (
            <Link
              href="/order-status"
              className="w-full max-w-[320px] h-12 rounded-xl bg-card border border-border hover:border-primary/50 text-foreground flex items-center justify-center gap-2 text-xs font-semibold shadow-xs hover:bg-muted/40 transition-all -mt-4"
            >
              <Clock className="w-4 h-4 text-primary" />
              <span>Track Order / Check Bill</span>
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
                href={`tel:${settings.phone || '+919933205840'}`} 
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
