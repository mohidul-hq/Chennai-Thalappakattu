import React from 'react';
import Image from 'next/image';

interface FlowPosLogoProps {
  className?: string;
  size?: number;
  iconOnly?: boolean;
}

export default function FlowPosLogo({
  className = '',
  size = 56,
  iconOnly = false,
}: FlowPosLogoProps) {
  const height = Math.round(size * (289 / 312));

  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      {/* Official FlowPOS Dynamic Wing & Receipt Logo */}
      <div
        className="relative flex items-center justify-center shrink-0 transition-transform duration-300 hover:scale-105"
        style={{ width: size, height: height }}
      >
        <Image
          src="/flowpos-logo.png"
          alt="FlowPOS Logo"
          width={size}
          height={height}
          priority
          className="w-full h-full object-contain drop-shadow-md select-none"
        />
      </div>

      {!iconOnly && (
        <span className="font-black text-2xl tracking-tight text-foreground">
          Flow<span className="text-primary">POS</span>
        </span>
      )}
    </div>
  );
}
