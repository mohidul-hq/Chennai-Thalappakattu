'use client';

import React from 'react';

interface FlowPosLogoProps {
  className?: string;
  size?: number;
  iconOnly?: boolean;
}

export default function FlowPosLogo({
  className = '',
  size = 48,
  iconOnly = false,
}: FlowPosLogoProps) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      {/* Fluid 'F' Flow Stream Mark */}
      <div
        className="relative flex items-center justify-center shrink-0 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-sky-400 p-0.5 shadow-lg shadow-blue-500/25 ring-1 ring-white/20"
        style={{ width: size, height: size }}
      >
        <svg
          viewBox="0 0 48 48"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full p-2"
        >
          <defs>
            {/* Top primary flowing ribbon gradient */}
            <linearGradient id="flowGradTop" x1="6" y1="8" x2="42" y2="24" gradientUnits="userSpaceOnUse">
              <stop stopColor="#ffffff" />
              <stop offset="0.7" stopColor="#e0f2fe" />
              <stop offset="1" stopColor="#bae6fd" />
            </linearGradient>

            {/* Mid secondary flowing wave ribbon */}
            <linearGradient id="flowGradMid" x1="12" y1="20" x2="36" y2="34" gradientUnits="userSpaceOnUse">
              <stop stopColor="#ffffff" stopOpacity="0.95" />
              <stop offset="1" stopColor="#93c5fd" stopOpacity="0.9" />
            </linearGradient>

            {/* Ambient inner glow */}
            <radialGradient id="flowGlow" cx="50%" cy="40%" r="50%">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Background ambient lighting */}
          <circle cx="24" cy="24" r="18" fill="url(#flowGlow)" />

          {/* Vertical spine flowing into base curve */}
          <path
            d="M13 10C13 8.34315 14.3431 7 16 7C17.6569 7 19 8.34315 19 10V38C19 39.6569 17.6569 41 16 41C14.3431 41 13 39.6569 13 38V10Z"
            fill="url(#flowGradTop)"
          />

          {/* Top flowing wave ribbon (sweeps right with dynamic fluid taper) */}
          <path
            d="M16 7H33C36.866 7 40 10.134 40 14C40 17.866 36.866 21 33 21H18C16.8954 21 16 20.1046 16 19V7Z"
            fill="url(#flowGradTop)"
          />

          {/* Mid aerodynamic stream wave (staggered flow ribbon) */}
          <path
            d="M16 23H28C31.3137 23 34 25.6863 34 29C34 32.3137 31.3137 35 28 35H18C16.8954 35 16 34.1046 16 33V23Z"
            fill="url(#flowGradMid)"
          />

          {/* Flow Motion Indicator Pulse Dot */}
          <circle cx="36" cy="29" r="2.5" fill="#38bdf8" className="animate-pulse" />
        </svg>
      </div>

      {!iconOnly && (
        <span className="font-black text-2xl tracking-tight text-foreground">
          Flow<span className="text-primary">POS</span>
        </span>
      )}
    </div>
  );
}
