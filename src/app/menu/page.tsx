'use client';

import { useState } from 'react';
import Image from 'next/image';
import { Search, MapPin, Sparkles } from 'lucide-react';

export default function MenuPage() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [dietary, setDietary] = useState('All');
  const [sheetOpen, setSheetOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);

  const categories = ['All', 'Breakfast', 'Starters', 'Soups', 'Veg', 'Chicken', 'Mutton', 'Fish', 'Breads'];
  const dietaries = ['Veg only', 'Non-veg', 'Under ₹200'];

  return (
    <div className="w-full bg-white text-[#0a0a0a] min-h-screen">
      <main className="flex flex-col mx-auto max-w-[402px] min-h-screen overflow-x-hidden relative">
        
        {/* Header */}
        <header className="flex items-center justify-between py-5 px-4 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-accent/30 border border-accent text-primary font-bold text-sm">
              SH
            </div>
            <div>
              <h1 className="text-[17px] font-bold tracking-[0.2em] text-primary leading-none">SHIFA HOTEL</h1>
              <p className="text-[11px] text-muted-foreground mt-1">Digital Menu</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setSearchOpen(!searchOpen)} className="flex h-10 w-10 items-center justify-center rounded-2xl bg-card border border-border text-primary" aria-label="Search menu">
              <Search className="w-4 h-4 text-muted-foreground" />
            </button>
            <button className="bg-primary text-primary-foreground rounded-2xl text-xs font-semibold px-3 py-2.5 leading-snug">
              Call Hotel
            </button>
          </div>
        </header>

        {/* Sticky Filter Panel */}
        <div className="sticky top-0 z-20 bg-background/95 backdrop-blur-md border-y border-border px-4 py-3 -mx-4 ml-0 mr-0 w-full max-w-[402px]">


          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide snap-x whitespace-nowrap -mx-4 px-4">
            {categories.map((cat) => (
              <button 
                key={cat}
                onClick={() => setCategory(cat)}
                className={`shrink-0 rounded-full px-4 py-2.5 text-xs snap-center ${category === cat ? 'bg-primary text-primary-foreground font-semibold' : 'border border-border bg-card text-muted-foreground'}`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 mt-3 flex-wrap">
            {dietaries.map((diet) => (
              <button 
                key={diet}
                onClick={() => setDietary(diet)}
                className={`rounded-full px-3 py-2 text-[11px] ${dietary === diet ? 'bg-primary text-primary-foreground font-semibold' : 'border border-border bg-card text-muted-foreground'}`}
              >
                {diet}
              </button>
            ))}
            <button 
              onClick={() => { setCategory('All'); setDietary('All'); setQuery(''); }}
              className="ml-auto rounded-full border border-primary text-primary px-3 py-2 text-[11px] font-semibold"
            >
              Clear
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground mt-3">Showing all 6 dishes</p>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-8">
          
          {/* Featured Section */}
          <section className="pt-7 pb-4">
            <div className="flex items-end justify-between mb-4">
              <div>
                <p className="text-[11px] font-semibold tracking-[0.2em] uppercase text-accent-foreground">Featured</p>
                <h2 className="text-2xl font-bold text-primary mt-1">Today's Special</h2>
              </div>
              <Sparkles className="w-5 h-5 text-accent-foreground mb-1" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              {/* Chicken Biryani Featured */}
              <button onClick={() => setSheetOpen(true)} className="bg-card border border-border rounded-2xl overflow-hidden text-left shadow-sm">
                <div className="h-24 w-full relative">
                  <Image src="https://images.unsplash.com/photo-1631515243349-e0cb75fb8d3a?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3ODc2NDd8MHwxfHNlYXJjaHwxfHxwcmVtaXVtJTIwSW5kaWFuJTIwY2hpY2tlbiUyMGJpcnlhbmklMjBicmFzcyUyMGJvd2wlMjByZXN0YXVyYW50fGVufDF8MHx8fDE3OTA2OTU4Mzl8MA&ixlib=rb-4.1.0&q=80&w=400" alt="Chicken Biryani" fill className="object-cover" />
                </div>
                <div className="p-3 flex items-center justify-between">
                  <div>
                    <p className="font-bold text-[11px]">Chicken Biryani</p>
                    <p className="text-[11px] text-red-600 mt-1">Non-Veg</p>
                  </div>
                  <p className="font-bold text-lg text-primary">₹220</p>
                </div>
              </button>

              {/* Mutton Curry Featured */}
              <button onClick={() => setSheetOpen(true)} className="bg-card border border-border rounded-2xl overflow-hidden text-left shadow-sm">
                <div className="h-24 w-full relative">
                  <Image src="https://images.unsplash.com/photo-1627366422957-3efa9c6df0fc?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3ODc2NDd8MHwxfHNlYXJjaHwxfHxJbmRpYW4lMjBtdXR0b24lMjBjdXJyeSUyMHJlc3RhdXJhbnQlMjBib3dsfGVufDF8MHx8fDE3OTA2OTU4Mzl8MA&ixlib=rb-4.1.0&q=80&w=400" alt="Mutton Curry" fill className="object-cover" />
                </div>
                <div className="p-3 flex flex-col">
                  <p className="text-sm font-bold text-primary truncate">Mutton Curry</p>
                  <p className="text-sm font-bold text-primary mt-1">₹280</p>
                  <p className="text-[10px] text-red-600 mt-1">Non-Veg</p>
                </div>
              </button>
            </div>
          </section>

          {/* Menu Section */}
          <section className="pt-4">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold text-primary">Menu</h2>
              <p className="text-xs text-muted-foreground">Tap a dish for details</p>
            </div>

            <div className="flex flex-col">
              {/* Chicken Biryani */}
              <button onClick={() => setSheetOpen(true)} className="flex items-center gap-4 bg-card border border-border rounded-2xl p-3 mb-3 text-left w-full shadow-sm">
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between gap-2">
                    <p className="font-bold truncate">Chicken Biryani</p>
                    <p className="font-bold text-primary">₹220</p>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2 line-clamp-2">Aromatic basmati rice cooked with tender chicken and traditional spices.</p>
                  <p className="text-[10px] font-semibold text-red-600 mt-3">Non-Veg</p>
                </div>
                <div className="h-24 w-24 shrink-0 rounded-xl overflow-hidden relative">
                  <Image src="https://images.unsplash.com/photo-1631515243349-e0cb75fb8d3a?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3ODc2NDd8MHwxfHNlYXJjaHwxfHxwcmVtaXVtJTIwSW5kaWFuJTIwY2hpY2tlbiUyMGJpcnlhbmklMjBicmFzcyUyMGJvd2wlMjByZXN0YXVyYW50fGVufDF8MHx8fDE3OTA2OTU4Mzl8MA&ixlib=rb-4.1.0&q=80&w=400" alt="Chicken Biryani" fill className="object-cover" />
                </div>
              </button>

              {/* Mutton Curry */}
              <button onClick={() => setSheetOpen(true)} className="flex items-center gap-4 bg-card border border-border rounded-2xl p-3 mb-3 text-left w-full shadow-sm">
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between gap-2">
                    <p className="font-bold truncate">Mutton Curry</p>
                    <p className="font-bold text-primary">₹280</p>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2 line-clamp-2">Slow-cooked mutton in a rich onion and tomato gravy.</p>
                  <p className="text-[10px] font-semibold text-red-600 mt-3">Non-Veg</p>
                </div>
                <div className="h-24 w-24 shrink-0 rounded-xl overflow-hidden relative">
                  <Image src="https://images.unsplash.com/photo-1627366422957-3efa9c6df0fc?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3ODc2NDd8MHwxfHNlYXJjaHwxfHxJbmRpYW4lMjBtdXR0b24lMjBjdXJyeSUyMHJlc3RhdXJhbnQlMjBib3dsfGVufDF8MHx8fDE3OTA2OTU4Mzl8MA&ixlib=rb-4.1.0&q=80&w=400" alt="Mutton Curry" fill className="object-cover" />
                </div>
              </button>

              {/* Paneer Tikka */}
              <button onClick={() => setSheetOpen(true)} className="flex items-center gap-4 bg-card border border-border rounded-2xl p-3 mb-3 text-left w-full shadow-sm">
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between gap-2">
                    <p className="font-bold truncate">Paneer Tikka</p>
                    <p className="font-bold text-primary">₹190</p>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2 line-clamp-2">Char-grilled cottage cheese with peppers and house spices.</p>
                  <p className="text-[10px] font-semibold text-green-700 mt-3">Veg</p>
                </div>
                <div className="h-24 w-24 shrink-0 rounded-xl overflow-hidden relative bg-accent/40 flex items-center justify-center font-semibold text-accent-foreground text-xs text-center p-2">
                  Paneer Tikka
                </div>
              </button>

              {/* Butter Naan */}
              <button onClick={() => setSheetOpen(true)} className="flex items-center gap-4 bg-card border border-border rounded-2xl p-3 mb-3 text-left w-full shadow-sm">
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between gap-2">
                    <p className="font-bold truncate">Butter Naan</p>
                    <p className="font-bold text-primary">₹45</p>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2 line-clamp-2">Soft tandoor-baked bread brushed with butter.</p>
                  <p className="text-[10px] font-semibold text-green-700 mt-3">Veg</p>
                </div>
                <div className="h-24 w-24 shrink-0 rounded-xl overflow-hidden relative">
                  <Image src="https://images.unsplash.com/photo-1788601988466-9f361c34c6cb?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3OTAzMTh8MHwxfHNlYXJjaHwxfHxJbmRpYW4lMjBuYWFuJTIwYnJlYWQlMjByZXN0YXVyYW50JTIwdGFibGV8ZW58MXwwfHx8MTc5MDY5NTgzOXww&ixlib=rb-4.1.0&q=80&w=400" alt="Butter Naan" fill className="object-cover" />
                </div>
              </button>
              
              {/* Fish Curry */}
              <button onClick={() => setSheetOpen(true)} className="flex items-center gap-4 bg-card border border-border rounded-2xl p-3 mb-3 text-left w-full shadow-sm">
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between gap-2">
                    <p className="font-bold truncate">Fish Curry</p>
                    <p className="font-bold text-primary">₹240</p>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2 line-clamp-2">Coastal-style fish curry with coconut and warm spices.</p>
                  <p className="text-[10px] font-semibold text-red-600 mt-3">Non-Veg</p>
                </div>
                <div className="h-24 w-24 shrink-0 rounded-xl overflow-hidden relative bg-accent/40 flex items-center justify-center font-semibold text-accent-foreground text-xs text-center p-2">
                  Fish Curry
                </div>
              </button>
              
              {/* Masala Tea */}
              <button onClick={() => setSheetOpen(true)} className="flex items-center gap-4 bg-card border border-border rounded-2xl p-3 mb-3 text-left w-full shadow-sm">
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between gap-2">
                    <p className="font-bold truncate">Masala Tea</p>
                    <p className="font-bold text-primary">₹35</p>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2 line-clamp-2">Fragrant black tea brewed with ginger and cardamom.</p>
                  <p className="text-[10px] font-semibold text-green-700 mt-3">Veg</p>
                </div>
                <div className="h-24 w-24 shrink-0 rounded-xl overflow-hidden relative bg-accent/40 flex items-center justify-center font-semibold text-accent-foreground text-xs text-center p-2">
                  Masala Tea
                </div>
              </button>

            </div>
          </section>

          {/* Footer Info */}
          <section className="mt-8 pt-5 pb-5 px-5 bg-card border border-border rounded-2xl shadow-sm text-center">
            <h2 className="text-xl font-bold text-primary">Shifa Hotel</h2>
            <p className="text-xs font-semibold text-muted-foreground mt-5">Address</p>
            <p className="text-sm leading-5 mt-1">Opp. Mahindra Showroom, Bathu Basti, Garacharma, Sri Vijaya Puram, South Andaman</p>
            <p className="text-xs font-semibold text-muted-foreground mt-4">Contact</p>
            <p className="text-sm mt-1">+91 9933205840</p>
            <div className="grid grid-cols-3 gap-2 mt-5">
              <button className="border border-primary rounded-xl py-2 text-xs font-semibold text-primary">Call</button>
              <button className="border border-primary rounded-xl py-2 text-xs font-semibold text-primary">WhatsApp</button>
              <button className="border border-primary rounded-xl py-2 text-xs font-semibold text-primary">Get Directions</button>
            </div>
          </section>
          <p className="text-[11px] text-muted-foreground text-center pt-6">Menu prices are subject to change.</p>
        </div>

        {/* Bottom Sheet overlay */}
        {sheetOpen && (
          <div className="absolute inset-0 z-50 flex flex-col pointer-events-none">
            <div className="flex-1 bg-black/40 pointer-events-auto transition-opacity" onClick={() => setSheetOpen(false)}></div>
            <div className="bg-card border-t border-border rounded-t-[2rem] p-4 pb-8 shadow-[0_-12px_35px_rgba(65,45,25,0.2)] pointer-events-auto">
              <div className="h-1 w-12 bg-border rounded-full mx-auto mb-4"></div>
              
              <div className="h-40 w-full rounded-2xl overflow-hidden relative shadow-sm">
                <Image src="https://images.unsplash.com/photo-1631515243349-e0cb75fb8d3a?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3ODc2NDd8MHwxfHNlYXJjaHwxfHxwcmVtaXVtJTIwSW5kaWFuJTIwY2hpY2tlbiUyMGJpcnlhbmklMjBicmFzcyUyMGJvd2wlMjByZXN0YXVyYW50fGVufDF8MHx8fDE3OTA2OTU4Mzl8MA&ixlib=rb-4.1.0&q=80&w=400" alt="Chicken Biryani" fill className="object-cover" />
              </div>

              <div className="flex justify-between items-start mt-4 gap-3">
                <h2 className="text-xl font-bold text-primary">Chicken Biryani</h2>
                <p className="text-lg font-bold text-primary">₹220</p>
              </div>

              <p className="text-sm text-muted-foreground mt-2 leading-5">Aromatic basmati rice cooked with tender chicken and traditional spices.</p>
              <p className="text-xs font-semibold text-red-600 mt-3">Non-Veg</p>

              <div className="mt-4 text-xs">
                <p><span className="font-semibold text-primary">Ingredients:</span> basmati rice, chicken, saffron, fried onion</p>
                <p className="mt-2"><span className="font-semibold text-primary">Serving:</span> one person</p>
              </div>

              <button 
                onClick={() => setSheetOpen(false)}
                className="mt-5 w-full bg-primary text-primary-foreground font-semibold text-sm rounded-2xl py-3 shadow-sm hover:opacity-90 transition-opacity"
              >
                Close
              </button>
            </div>
          </div>
        )}

      </main>
    </div>
  );
}
