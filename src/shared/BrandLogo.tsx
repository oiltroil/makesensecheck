import React from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 28, className = '' }) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      width={size}
      height={size}
      fill="none"
      className={className}
      aria-label="MakeSenseCheck"
    >
      <defs>
        <linearGradient id="msc-logo-bg" x1="12" y1="8" x2="116" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="55%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#7C3AED" />
        </linearGradient>
        <linearGradient id="msc-logo-sheen" x1="20" y1="10" x2="108" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="6" y="6" width="116" height="116" rx="28" fill="url(#msc-logo-bg)" />
      <rect x="8" y="8" width="112" height="112" rx="26" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="4" />
      <rect x="10" y="10" width="108" height="54" rx="24" fill="url(#msc-logo-sheen)" />
      <path
        d="M31 66.5L52.5 87.5L97 41"
        stroke="#FFFFFF"
        strokeWidth="13"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="96" cy="86" r="8.5" fill="#34D399" stroke="#FFFFFF" strokeWidth="2.5" strokeOpacity="0.85" />
    </svg>
  );
};
