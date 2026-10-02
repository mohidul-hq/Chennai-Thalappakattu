'use client';

import React, { useEffect, useState, useRef } from 'react';
import { Gift, CheckCircle, ArrowLeft, Star } from 'lucide-react';

const InstagramIcon = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <rect width="20" height="20" x="2" y="2" rx="5" ry="5"/>
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/>
    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5"/>
  </svg>
);

const FacebookIcon = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>
  </svg>
);
import Link from 'next/link';

// --- SCRATCH CARD COMPONENT ---
function ScratchCard({ children, onScratched, coverText }: { children: React.ReactNode, onScratched: () => void, coverText: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isScratched, setIsScratched] = useState(false);
  const [isDrawing, setIsDrawing] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const resizeObserver = new ResizeObserver(entries => {
      for (let entry of entries) {
        const { width, height } = entry.contentRect;
        if (width && height && canvas.width === 0) {
           canvas.width = width;
           canvas.height = height;
           fillCanvas(canvas, width, height);
        }
      }
    });
    
    resizeObserver.observe(container);
    return () => resizeObserver.disconnect();
  }, [coverText]);

  const fillCanvas = (canvas: HTMLCanvasElement, width: number, height: number) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    
    // Create a beautiful silver/gold scratch-off texture
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, '#d1d5db');
    gradient.addColorStop(0.5, '#f3f4f6');
    gradient.addColorStop(1, '#9ca3af');

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    
    // Add text
    ctx.fillStyle = '#4b5563';
    ctx.font = '900 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(coverText, width / 2, height / 2);
  };

  const getPosition = (e: any) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: clientX - rect.left,
      y: clientY - rect.top
    };
  };

  const handlePointerDown = (e: any) => {
    if (isScratched) return;
    setIsDrawing(true);
    scratch(e);
  };

  const handlePointerMove = (e: any) => {
    if (!isDrawing || isScratched) return;
    scratch(e);
  };

  const handlePointerUp = () => {
    setIsDrawing(false);
    checkCompletion();
  };

  const scratch = (e: any) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { x, y } = getPosition(e);
    
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(x, y, 35, 0, 2 * Math.PI); // Brush size
    ctx.fill();
  };

  const checkCompletion = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let transparentPixels = 0;
    for (let i = 3; i < imageData.data.length; i += 16) {
      if (imageData.data[i] < 128) {
        transparentPixels++;
      }
    }
    const percent = (transparentPixels / ( (canvas.width * canvas.height) / 4 )) * 100;
    if (percent > 45) { // 45% cleared means it's fully scratched
      setIsScratched(true);
      onScratched();
    }
  };

  return (
    <div ref={containerRef} className="relative w-full h-full select-none touch-none rounded-xl overflow-hidden shadow-inner bg-card">
      <div className={`w-full h-full transition-opacity duration-1000 ${isScratched ? 'opacity-100' : 'opacity-30 blur-sm pointer-events-none'}`}>
        {children}
      </div>
      {!isScratched && (
        <canvas
          ref={canvasRef}
          className="absolute top-0 left-0 w-full h-full cursor-crosshair z-20 touch-none"
          onMouseDown={handlePointerDown}
          onMouseMove={handlePointerMove}
          onMouseUp={handlePointerUp}
          onMouseLeave={handlePointerUp}
          onTouchStart={handlePointerDown}
          onTouchMove={handlePointerMove}
          onTouchEnd={handlePointerUp}
        />
      )}
    </div>
  );
}


// --- MAIN COMPONENT ---
export default function LoyaltyClient({ settings }: { settings: any }) {
  const [stamps, setStamps] = useState(0);
  
  const [scratchedGift1, setScratchedGift1] = useState(false);
  const [scratchedGift2, setScratchedGift2] = useState(false);

  const [claimedGift1, setClaimedGift1] = useState(false);
  const [claimedGift2, setClaimedGift2] = useState(false);
  
  const [loaded, setLoaded] = useState(false);
  const [justEarned, setJustEarned] = useState(false);

  useEffect(() => {
    const savedStamps = parseInt(localStorage.getItem('loyalty_stamps') || '0');
    
    const savedScratched1 = localStorage.getItem('loyalty_scratchedGift1') === 'true';
    const savedScratched2 = localStorage.getItem('loyalty_scratchedGift2') === 'true';
    
    const savedClaimed1 = localStorage.getItem('loyalty_claimedGift1') === 'true';
    const savedClaimed2 = localStorage.getItem('loyalty_claimedGift2') === 'true';

    const lastVisit = localStorage.getItem('loyalty_lastVisitTime');
    const now = Date.now();
    let currentStamps = savedStamps;
    let earnedNow = false;

    // 1-hour cooldown (3600000 ms)
    if (!lastVisit || now - parseInt(lastVisit) > 3600000) {
      currentStamps += 1;
      earnedNow = true;
      localStorage.setItem('loyalty_stamps', currentStamps.toString());
      localStorage.setItem('loyalty_lastVisitTime', now.toString());
    }

    setStamps(currentStamps);
    setScratchedGift1(savedScratched1);
    setScratchedGift2(savedScratched2);
    setClaimedGift1(savedClaimed1);
    setClaimedGift2(savedClaimed2);
    setJustEarned(earnedNow);
    setLoaded(true);
  }, []);

  const handleScratch1 = () => {
    localStorage.setItem('loyalty_scratchedGift1', 'true');
    setScratchedGift1(true);
  };

  const handleScratch2 = () => {
    localStorage.setItem('loyalty_scratchedGift2', 'true');
    setScratchedGift2(true);
  };

  const handleClaim1 = () => {
    localStorage.setItem('loyalty_claimedGift1', 'true');
    setClaimedGift1(true);
  };

  const handleClaim2 = () => {
    localStorage.setItem('loyalty_claimedGift2', 'true');
    setClaimedGift2(true);
  };

  if (!settings?.enabled) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 text-center flex-col gap-4 bg-muted/20">
        <h1 className="text-2xl font-bold">Loyalty Program</h1>
        <p>The loyalty program is currently disabled.</p>
        <Link href="/" className="text-primary hover:underline font-semibold">Return to Home</Link>
      </div>
    );
  }

  if (!loaded) return <div className="min-h-screen flex items-center justify-center bg-muted/20"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div></div>;

  const gift1Target = parseInt(settings.gift1Target) || 3;
  const gift2Target = parseInt(settings.gift2Target) || 7;
  const totalSlots = Math.max(gift1Target, gift2Target);
  const isComplete = stamps >= totalSlots;

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-pink-50 dark:from-indigo-950/20 dark:via-background dark:to-pink-950/20 font-sans text-foreground pb-24">
      {/* Header */}
      <header className="bg-white/80 dark:bg-card/80 backdrop-blur-md sticky top-0 z-20 shadow-sm border-b border-border">
        <div className="max-w-md mx-auto p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/menu" className="p-2 -ml-2 rounded-full hover:bg-muted transition-colors">
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <h1 className="text-xl font-bold tracking-tight bg-gradient-to-r from-primary to-indigo-600 bg-clip-text text-transparent">
              My Rewards
            </h1>
          </div>
          <div className="bg-primary/10 px-3 py-1.5 rounded-full text-sm font-bold text-primary flex items-center gap-1.5">
            <Star className="w-4 h-4 fill-primary" />
            {stamps} / {totalSlots}
          </div>
        </div>
      </header>

      <main className="max-w-md mx-auto p-4 flex flex-col gap-8 mt-4 relative">
        
        {/* Stamp Card */}
        <div className="bg-white dark:bg-card rounded-3xl shadow-xl shadow-primary/5 border border-primary/10 p-8 text-center relative overflow-hidden">
          <h2 className="text-2xl font-extrabold mb-2 text-foreground flex items-center justify-center gap-2">
            {justEarned ? '🎉 Stamp Earned!' : 'Collect Stamps'}
          </h2>
          <p className="text-sm text-muted-foreground mb-8 font-medium">Earn gifts on your favorite visits!</p>
          
          <div className="flex flex-wrap justify-center gap-x-4 gap-y-6 sm:gap-x-6 mb-4 mt-2">
            {Array.from({ length: totalSlots }).map((_, i) => {
              const step = i + 1;
              const isGift1 = step === gift1Target;
              const isGift2 = step === gift2Target;
              const hasGift = isGift1 || isGift2;
              const isEarned = i < stamps;

              let subText = `Visit ${step}`;
              if (isEarned) subText = "Earned!";
              if (hasGift && !isEarned) subText = isGift1 ? "Reward" : "Grand!";
              if (hasGift && isEarned) subText = "Unlocked";

              return (
                <div key={i} className="relative flex flex-col items-center gap-2 w-[60px]">
                  <div 
                    className={`w-14 h-14 rounded-full flex items-center justify-center text-xl font-bold border-2 transition-all duration-300 shadow-sm
                      ${isEarned 
                        ? (hasGift ? 'bg-gradient-to-br from-amber-400 to-orange-500 border-amber-300 text-white scale-110 shadow-orange-500/30' : 'bg-gradient-to-br from-primary to-indigo-500 border-primary/30 text-white scale-105 shadow-primary/30') 
                        : (hasGift ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-300 dark:border-amber-500/50 text-amber-500 border-dashed' : 'bg-slate-50 dark:bg-muted border-border text-muted-foreground')
                      }`}
                  >
                    {isEarned ? (
                       <CheckCircle className="w-7 h-7 text-white drop-shadow-sm" />
                    ) : hasGift ? (
                       <Gift className="w-6 h-6" />
                    ) : (
                       step
                    )}
                  </div>
                  
                  <span className={`text-[10px] font-bold uppercase tracking-wider text-center ${
                    isEarned 
                      ? (hasGift ? 'text-amber-600 dark:text-amber-400' : 'text-primary') 
                      : (hasGift ? 'text-amber-500 dark:text-amber-500/80' : 'text-muted-foreground')
                  }`}>
                    {subText}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Gift 1 Banner */}
        {stamps >= gift1Target && !claimedGift1 && (
          <div className="bg-gradient-to-br from-teal-50 to-emerald-100 dark:from-teal-950/40 dark:to-emerald-900/40 rounded-3xl shadow-lg border border-teal-200 dark:border-teal-800 relative group transition-all p-2">
            {!scratchedGift1 ? (
              <ScratchCard onScratched={handleScratch1} coverText="SCRATCH TO REVEAL">
                <div className="p-8 flex flex-col items-center text-center gap-2">
                  <Gift className="w-12 h-12 text-teal-600 mb-2" />
                  <h3 className="font-extrabold text-teal-900 text-2xl">{settings.gift1Label}</h3>
                </div>
              </ScratchCard>
            ) : (
              <div className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <div className="bg-teal-500 text-white text-[10px] font-black px-3 py-1 rounded-md tracking-widest uppercase">
                    Unlocked
                  </div>
                </div>
                <div className="flex items-center gap-4 mb-4">
                  <div className="w-14 h-14 rounded-full bg-teal-500 flex items-center justify-center shrink-0 shadow-inner">
                    <Gift className="w-7 h-7 text-white drop-shadow-sm" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-teal-900 dark:text-teal-100 text-xl leading-tight mb-1">{settings.gift1Label}</h3>
                    <p className="text-sm text-teal-700 dark:text-teal-300 font-medium">{settings.gift1Description}</p>
                  </div>
                </div>
                <button 
                  onClick={() => {
                    if(confirm(`Staff Only: Confirm giving the ${gift1Target}-stamp reward to this customer?`)) {
                      handleClaim1();
                    }
                  }}
                  className="w-full bg-teal-600 text-white py-3.5 rounded-xl font-bold text-base hover:bg-teal-700 transition-colors shadow-md active:scale-[0.98]"
                >
                  Confirm & Claim Reward
                </button>
              </div>
            )}
          </div>
        )}
        
        {claimedGift1 && (
          <div className="bg-card rounded-3xl border border-border p-5 opacity-75 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <CheckCircle className="w-7 h-7 text-teal-500" />
                <div className="flex flex-col">
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Reward 1</span>
                  <h3 className="font-semibold text-muted-foreground line-through">{settings.gift1Label}</h3>
                </div>
              </div>
              <span className="text-[10px] font-black text-teal-600 bg-teal-500/10 px-3 py-1.5 rounded-lg uppercase tracking-wider">Claimed</span>
            </div>
          </div>
        )}

        {/* Gift 2 Banner */}
        {stamps >= gift2Target && !claimedGift2 && (
          <div className="bg-gradient-to-br from-amber-100 via-orange-100 to-rose-100 dark:from-amber-950/40 dark:via-orange-900/40 dark:to-rose-950/40 rounded-3xl shadow-xl border border-amber-300 dark:border-amber-700 relative group transition-all p-2">
            {!scratchedGift2 ? (
               <ScratchCard onScratched={handleScratch2} coverText="SCRATCH GRAND REWARD">
                 <div className="p-8 flex flex-col items-center text-center gap-2">
                   <Star className="w-16 h-16 text-orange-500 mb-2 fill-orange-500 animate-pulse" />
                   <h3 className="font-black text-orange-900 text-3xl">{settings.gift2Label}</h3>
                 </div>
               </ScratchCard>
            ) : (
              <div className="p-6">
                <div className="flex items-center justify-between mb-5">
                  <div className="bg-gradient-to-r from-orange-500 to-rose-500 text-white text-[10px] font-black px-3 py-1 rounded-md tracking-widest uppercase">
                    Grand Reward
                  </div>
                </div>
                <div className="flex items-center gap-4 mb-5">
                  <div className="w-16 h-16 rounded-full bg-gradient-to-br from-orange-500 to-rose-500 flex items-center justify-center shrink-0 shadow-[0_0_20px_rgba(249,115,22,0.3)]">
                    <Gift className="w-8 h-8 text-white drop-shadow-md" />
                  </div>
                  <div>
                    <h3 className="font-black text-orange-950 dark:text-orange-100 text-2xl leading-tight mb-1">{settings.gift2Label}</h3>
                    <p className="text-sm text-orange-800 dark:text-orange-300 font-medium">{settings.gift2Description}</p>
                  </div>
                </div>
                <button 
                  onClick={() => {
                    if(confirm(`Staff Only: Confirm giving the ${gift2Target}-stamp reward to this customer?`)) {
                      handleClaim2();
                    }
                  }}
                  className="w-full bg-gradient-to-r from-orange-500 to-rose-500 text-white py-4 rounded-xl font-black text-lg hover:opacity-90 transition-opacity shadow-lg shadow-orange-500/20 active:scale-[0.98]"
                >
                  Confirm & Claim Grand Reward
                </button>
              </div>
            )}
          </div>
        )}
        
        {claimedGift2 && (
          <div className="bg-card rounded-3xl border border-border p-5 opacity-75 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <CheckCircle className="w-7 h-7 text-orange-500" />
                <div className="flex flex-col">
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Grand Reward</span>
                  <h3 className="font-semibold text-muted-foreground line-through">{settings.gift2Label}</h3>
                </div>
              </div>
              <span className="text-[10px] font-black text-orange-600 bg-orange-500/10 px-3 py-1.5 rounded-lg uppercase tracking-wider">Claimed</span>
            </div>
          </div>
        )}

        {/* Social Media Links */}
        {(settings.social?.googleReviewUrl || settings.social?.instagramUrl || settings.social?.facebookUrl) && (
          <div className="bg-white/60 dark:bg-card/60 backdrop-blur-sm rounded-3xl p-6 mt-2 border border-border shadow-sm">
            <h3 className="text-sm font-bold text-center mb-4 text-muted-foreground uppercase tracking-widest">Connect With Us</h3>
            <div className="flex items-center justify-center gap-4">
              {settings.social?.googleReviewUrl && (
                <a 
                  href={settings.social.googleReviewUrl} 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400 flex items-center justify-center hover:scale-110 transition-transform shadow-sm border border-blue-100 dark:border-blue-800"
                >
                  <Star className="w-5 h-5 fill-blue-600 dark:fill-blue-400" />
                </a>
              )}
              {settings.social?.instagramUrl && (
                <a 
                  href={settings.social.instagramUrl} 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="w-12 h-12 rounded-full bg-pink-50 text-pink-600 dark:bg-pink-900/30 dark:text-pink-400 flex items-center justify-center hover:scale-110 transition-transform shadow-sm border border-pink-100 dark:border-pink-800"
                >
                  <InstagramIcon className="w-5 h-5" />
                </a>
              )}
              {settings.social?.facebookUrl && (
                <a 
                  href={settings.social.facebookUrl} 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="w-12 h-12 rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 flex items-center justify-center hover:scale-110 transition-transform shadow-sm border border-indigo-100 dark:border-indigo-800"
                >
                  <FacebookIcon className="w-5 h-5" />
                </a>
              )}
            </div>
          </div>
        )}

      </main>
    </div>
  );
}
