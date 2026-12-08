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
      aria-hidden="true"
    >
      <rect x="8" y="8" width="112" height="112" rx="22" fill="#0F766E" />
      <rect x="9.5" y="9.5" width="109" height="109" rx="20.5" stroke="#0B5D56" strokeWidth="3" />
      <path
        d="M39 34H28V94H39"
        stroke="#B8EBE2"
        strokeWidth="8.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M89 34H100V94H89"
        stroke="#B8EBE2"
        strokeWidth="8.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M44 66L58 80L85 48"
        stroke="#FFFFFF"
        strokeWidth="12"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
