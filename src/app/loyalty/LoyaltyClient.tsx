'use client';

import React, { useEffect, useState, useRef } from 'react';
import { Gift, CheckCircle, ArrowLeft, Star, Loader2 } from 'lucide-react';
import { verifyLoyaltyStaffPin } from '@/app/actions';

const InstagramIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" className={className}>
    <defs>
      <linearGradient id="ig-grad" x1="0%" y1="100%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#f09433" />
        <stop offset="25%" stopColor="#e6683c" />
        <stop offset="50%" stopColor="#dc2743" />
        <stop offset="75%" stopColor="#cc2366" />
        <stop offset="100%" stopColor="#bc1888" />
      </linearGradient>
    </defs>
    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" fill="url(#ig-grad)" />
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" fill="none" stroke="#fff" strokeWidth="2"/>
    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" fill="none" stroke="#fff" strokeWidth="2" />
  </svg>
);

const FacebookIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" className={className}>
    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.469h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.469h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" fill="#1877F2"/>
    <path d="M16.671 15.542l.532-3.469h-3.328V9.823c0-.949.465-1.874 1.956-1.874h1.514V5.011s-1.374-.235-2.686-.235c-2.741 0-4.533 1.662-4.533 4.669v2.628H7.078v3.469h3.047v8.385a12.09 12.09 0 003.75 0v-8.385h2.796z" fill="#fff"/>
  </svg>
);

const GoogleIcon = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" className={className}>
    <path fill="#FFC107" d="M43.611,20.083H42V20H24v8h11.303c-1.649,4.657-6.08,8-11.303,8c-6.627,0-12-5.373-12-12c0-6.627,5.373-12,12-12c3.059,0,5.842,1.154,7.961,3.039l5.657-5.657C34.046,6.053,29.268,4,24,4C12.955,4,4,12.955,4,24c0,11.045,8.955,20,20,20c11.045,0,20-8.955,20-20C44,22.659,43.862,21.35,43.611,20.083z"/>
    <path fill="#FF3D00" d="M6.306,14.691l6.571,4.819C14.655,15.108,18.961,12,24,12c3.059,0,5.842,1.154,7.961,3.039l5.657-5.657C34.046,6.053,29.268,4,24,4C16.318,4,9.656,8.337,6.306,14.691z"/>
    <path fill="#4CAF50" d="M24,44c5.166,0,9.86-1.977,13.409-5.192l-6.19-5.238C29.211,35.091,26.715,36,24,36c-5.202,0-9.619-3.317-11.283-7.946l-6.522,5.025C9.505,39.556,16.227,44,24,44z"/>
    <path fill="#1976D2" d="M43.611,20.083H42V20H24v8h11.303c-0.792,2.237-2.231,4.166-4.087,5.571c0.001-0.001,0.002-0.001,0.003-0.002l6.19,5.238C36.971,39.205,44,34,44,24C44,22.659,43.862,21.35,43.611,20.083z"/>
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
  const [canClaim, setCanClaim] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  useEffect(() => {
    const savedStamps = parseInt(localStorage.getItem('loyalty_stamps') || '0');
    
    const savedScratched1 = localStorage.getItem('loyalty_scratchedGift1') === 'true';
    const savedScratched2 = localStorage.getItem('loyalty_scratchedGift2') === 'true';
    
    const savedClaimed1 = localStorage.getItem('loyalty_claimedGift1') === 'true';
    const savedClaimed2 = localStorage.getItem('loyalty_claimedGift2') === 'true';

    const lastVisit = localStorage.getItem('loyalty_lastVisitTime');
    const now = Date.now();
    let currentStamps = savedStamps;

    // 4-hour cooldown (14400000 ms)
    if (!lastVisit || now - parseInt(lastVisit) > 14400000) {
      setCanClaim(true);
    }

    setStamps(currentStamps);
    setScratchedGift1(savedScratched1);
    setScratchedGift2(savedScratched2);
    setClaimedGift1(savedClaimed1);
    setClaimedGift2(savedClaimed2);
    setLoaded(true);
  }, []);

  const handleClaimStampClick = () => {
    setShowPinModal(true);
    setPinInput('');
    setPinError('');
  };

  const [isSubmittingPin, setIsSubmittingPin] = useState(false);

  const submitPin = async () => {
    if (!pinInput || pinInput.length < 4 || isSubmittingPin) return;
    setIsSubmittingPin(true);
    setPinError('');

    try {
      const res = await verifyLoyaltyStaffPin(pinInput);
      if (res.success) {
        const newStamps = stamps + 1;
        setStamps(newStamps);
        setJustEarned(true);
        setCanClaim(false);
        setShowPinModal(false);
        localStorage.setItem('loyalty_stamps', newStamps.toString());
        localStorage.setItem('loyalty_lastVisitTime', Date.now().toString());
      } else {
        setPinError(res.error || 'Incorrect PIN. Please ask staff.');
      }
    } catch {
      setPinError('Unable to verify PIN. Please try again.');
    } finally {
      setIsSubmittingPin(false);
    }
  };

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
          
          {canClaim && (
            <button 
              onClick={handleClaimStampClick}
              className="w-full bg-primary text-primary-foreground py-3.5 rounded-xl font-bold text-base hover:bg-primary/90 transition-colors shadow-md active:scale-[0.98] mb-8 flex items-center justify-center gap-2"
            >
              <Gift className="w-5 h-5" />
              Claim Your Visit Stamp!
            </button>
          )}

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
                  <h3 className="font-extrabold text-teal-950 dark:text-teal-100 text-2xl">{settings.gift1Label}</h3>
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
                   <h3 className="font-black text-orange-950 dark:text-orange-100 text-3xl">{settings.gift2Label}</h3>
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
                  className="rounded-xl overflow-hidden shadow-md hover:scale-105 transition-transform shrink-0 border border-slate-200 dark:border-slate-700 bg-white"
                >
                  <img 
                    src="https://cre8ive.co.nz/wp-content/uploads/2020/08/Google-Review.jpg" 
                    alt="Review us on Google" 
                    className="h-16 md:h-20 w-auto object-contain" 
                  />
                </a>
              )}
              {settings.social?.instagramUrl && (
                <a 
                  href={settings.social.instagramUrl} 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="w-12 h-12 rounded-full bg-slate-50 dark:bg-slate-800/50 flex items-center justify-center hover:scale-110 transition-transform shadow-sm border border-slate-200 dark:border-slate-700"
                >
                  <InstagramIcon className="w-6 h-6" />
                </a>
              )}
              {settings.social?.facebookUrl && (
                <a 
                  href={settings.social.facebookUrl} 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="w-12 h-12 rounded-full bg-slate-50 dark:bg-slate-800/50 flex items-center justify-center hover:scale-110 transition-transform shadow-sm border border-slate-200 dark:border-slate-700"
                >
                  <FacebookIcon className="w-6 h-6" />
                </a>
              )}
            </div>
          </div>
        )}

      </main>

      {showPinModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white dark:bg-card rounded-2xl shadow-2xl p-6 w-full max-w-sm">
            <h3 className="text-xl font-bold mb-2 text-center text-foreground">Almost there! 🌟</h3>
            <p className="text-sm text-muted-foreground text-center mb-6">Please show this screen to your server so they can securely unlock your stamp.</p>
            
            <input 
              type="password" 
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={4}
              value={pinInput}
              onChange={(e) => { 
                const val = e.target.value.replace(/[^0-9]/g, '');
                if (val.length <= 4) {
                  setPinInput(val);
                }
                setPinError(''); 
              }}
              className="w-full text-center text-3xl tracking-[0.5em] font-mono text-foreground border-2 border-border rounded-xl py-3 focus:border-primary outline-none bg-muted/20 placeholder:text-muted-foreground"
              placeholder="••••"
              autoFocus
            />
            {pinError && <p className="text-red-500 text-sm font-medium text-center mt-3">{pinError}</p>}
            
            <div className="flex gap-3 mt-6">
              <button 
                onClick={() => setShowPinModal(false)}
                className="flex-1 bg-secondary text-secondary-foreground py-3 rounded-xl font-bold hover:bg-secondary/80 transition-colors"
              >
                Cancel
              </button>
              <button 
                onClick={submitPin}
                disabled={isSubmittingPin || pinInput.length < 4}
                className="flex-1 bg-primary text-primary-foreground py-3 rounded-xl font-bold hover:bg-primary/90 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isSubmittingPin && <Loader2 className="w-4 h-4 animate-spin" />}
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
