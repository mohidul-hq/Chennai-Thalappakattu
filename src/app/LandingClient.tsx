'use client';

import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, MapPin, Phone } from 'lucide-react';
import { useEffect, useState } from 'react';

export default function LandingClient({ items, settings }: { items: any[], settings: any }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <div className="w-full bg-white text-[#0a0a0a] min-h-screen font-sans">
      <main className="flex flex-col mx-auto max-w-[402px] min-h-screen overflow-hidden px-4 py-4 gap-8">
        
        {/* Elegant Hero Section */}
        <section className={`relative h-[380px] w-[calc(100%+2rem)] -ml-4 -mt-4 mb-4 rounded-b-[2.5rem] overflow-hidden shadow-[0_20px_40px_-15px_rgba(0,0,0,0.5)] border-b-[4px] border-accent transition-all duration-1000 ${mounted ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4'}`}>
          <Image 
            src="https://images.unsplash.com/photo-1631515243349-e0cb75fb8d3a?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3ODc2NDd8MHwxfHNlYXJjaHwxfHxwcmVtaXVtJTIwSW5kaWFuJTIwY2hpY2tlbiUyMGJpcnlhbmklMjBicmFzcyUyMGJvd2wlMjByZXN0YXVyYW50fGVufDF8MHx8fDE3OTA2OTU4Mzl8MA&ixlib=rb-4.1.0&q=80&w=400"
            alt="Shifa Hotel food"
            fill
            sizes="400px"
            className="object-cover scale-[1.05] contrast-[1.1] saturate-[1.2] brightness-90 animate-[slowZoom_20s_ease-in-out_infinite_alternate]"
            priority
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#1a0f074d] via-[#1a0f0780] to-[#1a0f07fa]"></div>
          
          <div className="absolute inset-0 flex flex-col items-center justify-end pb-12 text-center z-10">

            <h1 className="text-[34px] font-bold tracking-[0.2em] text-white drop-shadow-lg mb-2">
              {settings.restaurantName || 'SHIFA HOTEL'}
            </h1>
            <div className="flex items-center gap-3 mt-1">
              <span className="h-[1px] w-8 bg-white/40"></span>
              <p className="text-[11px] tracking-[0.4em] text-white/80 uppercase font-semibold">Digital Menu</p>
              <span className="h-[1px] w-8 bg-white/40"></span>
            </div>
          </div>
        </section>

        {/* Clean Center Content */}
        <section className={`flex flex-col flex-1 pt-2 gap-8 items-center text-center transition-all duration-1000 delay-300 ${mounted ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}>
          
          <div className="flex flex-col gap-2">
            <h2 className="text-[26px] font-semibold tracking-tight text-primary">Welcome to {settings.restaurantName || 'Shifa Hotel'}</h2>
            <p className="text-[15px] text-muted-foreground mt-1">Explore our menu digitally.</p>
          </div>

          <div className="relative group w-full max-w-[280px] h-[54px] rounded-xl overflow-hidden shadow-[0_8px_20px_-5px_rgba(23,23,23,0.4)] active:scale-[0.98] transition-transform">
            {/* Spinning Gradient */}
            <div className="absolute inset-[-150%] animate-[spin_2s_linear_infinite] bg-[conic-gradient(from_0deg,transparent_0_160deg,#ef4444_180deg,transparent_180deg_340deg,#22c55e_360deg)]"></div>
            
            {/* Button Inner */}
            <Link 
              href="/menu" 
              className="absolute inset-[2px] rounded-[10px] bg-primary flex items-center justify-center gap-3 text-primary-foreground font-bold text-sm tracking-[0.15em] hover:bg-[#26160a] transition-colors z-10"
            >
              VIEW FULL MENU
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </Link>
          </div>

          {/* Minimal Location Block */}
          <div className="flex flex-col gap-5 w-full mt-auto mb-4 border-t border-border pt-6 text-left">
            
            <div className="flex items-start gap-3">
              <MapPin className="w-5 h-5 text-muted-foreground shrink-0 mt-0.5" />
              <p className="text-[13px] text-muted-foreground leading-relaxed">
                {settings.address || 'Opp. Mahindra Showroom, Bathu Basti, Garacharma, Sri Vijaya Puram, South Andaman'}
              </p>
            </div>
            
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Phone className="w-5 h-5 text-muted-foreground shrink-0" />
                <p className="text-[14px] font-medium text-foreground">{settings.phone || '+91 9933205840'}</p>
              </div>
              <a href={`tel:${settings.phone || '+919933205840'}`} className="px-4 h-9 flex items-center justify-center rounded-lg text-[13px] font-semibold bg-accent text-accent-foreground hover:opacity-80 transition-opacity">
                Call Hotel
              </a>
            </div>

          </div>
        </section>
        
      </main>

      <style dangerouslySetInnerHTML={{__html: `
        @keyframes slowZoom {
          0% { transform: scale(1); }
          100% { transform: scale(1.1); }
        }
      `}} />
    </div>
  );
}
