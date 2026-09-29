'use client';

import { useState } from 'react';
import Image from 'next/image';
import { Search, Sparkles } from 'lucide-react';

export default function MenuClient({ items, categories, settings }: { items: any[], categories: any[], settings: any }) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [activeDietary, setActiveDietary] = useState('All');
  const [selectedItem, setSelectedItem] = useState<any>(null);

  const dietaries = ['Veg', 'Non-Veg'];

  const getCategoryName = (id: number) => {
    return categories.find(c => c.id === id)?.name || 'Unknown';
  };

  const filteredItems = items.filter(item => {
    if (item.status !== 'Available') return false;
    if (activeCategory !== 'All' && getCategoryName(item.categoryId) !== activeCategory) return false;
    if (activeDietary !== 'All' && item.dietary !== activeDietary) return false;
    if (query && !item.name.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });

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
              <h1 className="text-[17px] font-bold tracking-[0.2em] text-primary leading-none">{settings.restaurantName || 'SHIFA HOTEL'}</h1>
              <p className="text-[11px] text-muted-foreground mt-1">Digital Menu</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button className="bg-primary text-primary-foreground rounded-2xl text-xs font-semibold px-3 py-2.5 leading-snug">
              Call Hotel
            </button>
          </div>
        </header>

        {/* Sticky Filter Panel */}
        <div className="sticky top-0 z-20 bg-background/95 backdrop-blur-md border-b border-border px-4 py-3 -mx-4 ml-0 mr-0 w-full max-w-[402px]">
          
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide snap-x whitespace-nowrap -mx-4 px-4">
            <button 
              onClick={() => setActiveCategory('All')}
              className={`shrink-0 rounded-full px-4 py-2.5 text-xs snap-center ${activeCategory === 'All' ? 'bg-primary text-primary-foreground font-semibold' : 'border border-border bg-card text-muted-foreground'}`}
            >
              All
            </button>
            {categories.filter(c => c.status === 'Active').map((cat) => (
              <button 
                key={cat.id}
                onClick={() => setActiveCategory(cat.name)}
                className={`shrink-0 rounded-full px-4 py-2.5 text-xs snap-center ${activeCategory === cat.name ? 'bg-primary text-primary-foreground font-semibold' : 'border border-border bg-card text-muted-foreground'}`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 mt-3 flex-wrap">
            {dietaries.map((diet) => (
              <button 
                key={diet}
                onClick={() => setActiveDietary(diet)}
                className={`rounded-full px-3 py-2 text-[11px] ${activeDietary === diet ? 'bg-primary text-primary-foreground font-semibold' : 'border border-border bg-card text-muted-foreground'}`}
              >
                {diet}
              </button>
            ))}
            <button 
              onClick={() => { setActiveCategory('All'); setActiveDietary('All'); setQuery(''); }}
              className="ml-auto rounded-full border border-primary text-primary px-3 py-2 text-[11px] font-semibold"
            >
              Clear
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground mt-3">Showing {filteredItems.length} dishes</p>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-8">
          
          <section className="pt-4">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold text-primary">Menu</h2>
              <p className="text-xs text-muted-foreground">Tap a dish for details</p>
            </div>

            <div className="flex flex-col">
              {filteredItems.length === 0 ? (
                <div className="py-10 text-center text-muted-foreground text-sm">No dishes found.</div>
              ) : (
                filteredItems.map((item) => (
                  <button key={item.id} onClick={() => setSelectedItem(item)} className="flex items-center gap-4 bg-card border border-border rounded-2xl p-3 mb-3 text-left w-full shadow-sm">
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between gap-2">
                        <p className="font-bold truncate">{item.name}</p>
                        <p className="font-bold text-primary">₹{item.price}</p>
                      </div>
                      <p className="text-xs text-muted-foreground mt-2 line-clamp-2">{item.description}</p>
                      {settings.showDietary && (
                        <p className={`text-[10px] font-semibold mt-3 ${item.dietary === 'Veg' ? 'text-green-700' : 'text-red-600'}`}>{item.dietary}</p>
                      )}
                    </div>
                    <div className="h-24 w-24 shrink-0 rounded-xl overflow-hidden relative bg-accent/40 flex items-center justify-center text-accent-foreground font-medium text-xs text-center p-2">
                      {item.image ? (
                        <Image src={item.image} alt={item.name} fill className="object-cover" />
                      ) : (
                        item.name
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          </section>

          {/* Footer Info */}
          <section className="mt-8 pt-5 pb-5 px-5 bg-card border border-border rounded-2xl shadow-sm text-center">
            <h2 className="text-xl font-bold text-primary">{settings.restaurantName || 'Shifa Hotel'}</h2>
            <p className="text-xs font-semibold text-muted-foreground mt-5">Address</p>
            <p className="text-sm leading-5 mt-1">{settings.address || 'Opp. Mahindra Showroom, Bathu Basti, Garacharma, Sri Vijaya Puram, South Andaman'}</p>
            <p className="text-xs font-semibold text-muted-foreground mt-4">Contact</p>
            <p className="text-sm mt-1">{settings.phone || '+91 9933205840'}</p>
            <div className="grid grid-cols-3 gap-2 mt-5">
              <a href={`tel:${settings.phone}`} className="border border-primary flex items-center justify-center rounded-xl py-2 text-xs font-semibold text-primary hover:bg-muted transition-colors">Call</a>
              <button className="border border-primary rounded-xl py-2 text-xs font-semibold text-primary hover:bg-muted transition-colors">WhatsApp</button>
              <button className="border border-primary rounded-xl py-2 text-xs font-semibold text-primary hover:bg-muted transition-colors">Directions</button>
            </div>
          </section>
        </div>

        {/* Bottom Sheet overlay */}
        {selectedItem && (
          <div className="absolute inset-0 z-50 flex flex-col pointer-events-none">
            <div className="flex-1 bg-black/40 pointer-events-auto transition-opacity" onClick={() => setSelectedItem(null)}></div>
            <div className="bg-card border-t border-border rounded-t-[2rem] p-4 pb-8 shadow-[0_-12px_35px_rgba(65,45,25,0.2)] pointer-events-auto mt-auto">
              <div className="h-1 w-12 bg-border rounded-full mx-auto mb-4"></div>
              
              <div className="h-40 w-full rounded-2xl overflow-hidden relative shadow-sm bg-accent/40 flex items-center justify-center text-accent-foreground font-medium">
                {selectedItem.image ? (
                  <Image src={selectedItem.image} alt={selectedItem.name} fill className="object-cover" />
                ) : (
                  selectedItem.name
                )}
              </div>

              <div className="flex justify-between items-start mt-4 gap-3">
                <h2 className="text-xl font-bold text-primary">{selectedItem.name}</h2>
                <p className="text-lg font-bold text-primary">₹{selectedItem.price}</p>
              </div>

              <p className="text-sm text-muted-foreground mt-2 leading-5">{selectedItem.description}</p>
              
              {settings.showDietary && (
                <p className={`text-xs font-semibold mt-3 ${selectedItem.dietary === 'Veg' ? 'text-green-700' : 'text-red-600'}`}>{selectedItem.dietary}</p>
              )}

              <button 
                onClick={() => setSelectedItem(null)}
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
