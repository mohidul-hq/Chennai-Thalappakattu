import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

export default function LandingPage() {
  return (
    <div className="w-full bg-white text-[#0a0a0a] min-h-screen">
      <main className="flex flex-col mx-auto max-w-[402px] min-h-screen overflow-hidden p-4 gap-6">
        
        {/* Hero Section */}
        <section className="relative h-[300px] overflow-hidden rounded-2xl shadow-[0_12px_24px_-8px_rgba(48,31,20,0.35)]">
          <Image 
            src="https://images.unsplash.com/photo-1631515243349-e0cb75fb8d3a?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3ODc2NDd8MHwxfHNlYXJjaHwxfHxwcmVtaXVtJTIwSW5kaWFuJTIwY2hpY2tlbiUyMGJpcnlhbmklMjBicmFzcyUyMGJvd2wlMjByZXN0YXVyYW50fGVufDF8MHx8fDE3OTA2OTU4Mzl8MA&ixlib=rb-4.1.0&q=80&w=400"
            alt="Shifa Hotel food"
            fill
            className="object-cover"
            priority
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#1a0f074d] to-[#1a0f07e0]"></div>
          
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-accent border border-accent/70 shadow-[0_8px_16px_-6px_rgba(0,0,0,0.45)] text-accent-foreground mb-4">
              <span className="text-xl font-medium tracking-wider">SH</span>
            </div>
            <h1 className="text-3xl font-semibold tracking-[0.18em] text-[#fafafa] mb-1">SHIFA HOTEL</h1>
            <p className="text-sm tracking-[0.3em] text-[#fafafa]/75 uppercase">Digital Menu</p>
          </div>
        </section>

        {/* Content Section */}
        <section className="flex flex-col flex-1 px-2 pt-4 gap-6">
          <div className="flex flex-col gap-2">
            <h2 className="text-2xl font-semibold tracking-tight">Welcome to Shifa Hotel</h2>
            <p className="text-base text-muted-foreground">Explore our menu digitally.</p>
          </div>

          <Link href="/menu" className="flex items-center gap-2 bg-accent text-accent-foreground w-fit px-6 h-12 rounded-lg font-semibold text-sm tracking-[0.14em] shadow-[0_6px_12px_-5px_rgba(48,31,20,0.45)] hover:opacity-90 transition-opacity">
            VIEW MENU
            <ArrowRight className="w-4 h-4" />
          </Link>

          {/* Location Block */}
          <div className="flex flex-col gap-4 mt-auto pl-4 border-l-2 border-l-accent/60">
            <div className="flex flex-col gap-1 text-sm text-muted-foreground leading-6">
              <p>Opp. Mahindra Showroom</p>
              <p>Bathu Basti, Garacharma</p>
              <p>Sri Vijaya Puram, South Andaman</p>
            </div>
            
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">+91 9933205840</p>
              <a href="tel:+919933205840" className="px-3 h-9 flex items-center justify-center rounded-lg text-sm font-medium text-primary hover:bg-muted transition-colors">
                Call Hotel
              </a>
            </div>
          </div>
        </section>
        
      </main>
    </div>
  );
}
