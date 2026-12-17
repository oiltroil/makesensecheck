import React, { useId } from 'react';

export type MascotMood = 'idle' | 'happy' | 'thinking' | 'alert' | 'error';

interface BrandLogoProps {
  size?: number;
  mood?: MascotMood;
  variant?: 'tile' | 'face' | 'mascot';
  className?: string;
}

/**
 * Minimalist agouti and cream guinea pig assistant mascot for MakeSenseCheck.
 * - `tile` renders the matte khaki icon tile (used in headers, toolbar, favicon).
 * - `face` renders only the guinea pig face on a transparent background (used in FloatingBadge).
 * - `mascot` renders the transparent guinea pig with tiny paws (used in empty states & onboarding).
 * - `mood` adapts expression cleanly to check state without distracting animations.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 28,
  mood = 'idle',
  variant = 'tile',
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const clipId = `msc-gp-head-${uid}`;
  const headPath =
    'M64 25C84 25 99 42 102 65C105 88 89 104 64 104C39 104 23 88 26 65C29 42 44 25 64 25Z';

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={variant === 'face' ? '10 16 108 96' : '0 0 128 128'}
      width={size}
      height={size}
      fill="none"
      className={className}
      data-mood={mood}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <path d={headPath} />
        </clipPath>
      </defs>

      {variant === 'tile' && (
        <>
          <rect x="6" y="6" width="116" height="116" rx="14" fill="#535E32" />
          <rect
            x="7.5"
            y="7.5"
            width="113"
            height="113"
            rx="12.5"
            stroke="#3B4520"
            strokeWidth="3"
          />
        </>
      )}

      {/* Signature droopy petal guinea pig ears */}
      <ellipse cx="26" cy="59" rx="11.5" ry="17" transform="rotate(24 26 59)" fill="#835834" />
      <ellipse cx="27" cy="61" rx="6.5" ry="10.5" transform="rotate(24 27 61)" fill="#513421" />
      <ellipse
        cx="102"
        cy={mood === 'alert' ? 54 : 59}
        rx="11.5"
        ry="17"
        transform={`rotate(${mood === 'alert' ? -14 : -24} 102 ${mood === 'alert' ? 54 : 59})`}
        fill="#835834"
      />
      <ellipse
        cx="101"
        cy={mood === 'alert' ? 56 : 61}
        rx="6.5"
        ry="10.5"
        transform={`rotate(${mood === 'alert' ? -14 : -24} 101 ${mood === 'alert' ? 56 : 61})`}
        fill="#513421"
      />

      {/* Plump cream-white guinea pig face */}
      <path d={headPath} fill="#F6F0D8" />

      {/* Classic agouti and cream coat patches */}
      <g clipPath={`url(#${clipId})`}>
        <ellipse cx="32" cy="48" rx="26" ry="30" fill="#B6834A" />
        <ellipse cx="96" cy="48" rx="26" ry="30" fill="#B6834A" />
        <ellipse cx="64" cy="106" rx="34" ry="10" fill="#EAE3D7" />
      </g>

      <path d={headPath} stroke="#111816" strokeWidth="2.5" strokeOpacity="0.22" />

      {variant !== 'tile' && (
        <path d="M37 78 17 75M38 81 18 84M91 78 111 75M90 81 110 84"
          stroke="#594729" strokeWidth="2" strokeLinecap="round" />
      )}

      {/* Rosy cheeks */}
      <ellipse cx="37" cy="74" rx="5.5" ry="3.2" fill="#E89A8B" fillOpacity="0.45" />
      <ellipse cx="91" cy="74" rx="5.5" ry="3.2" fill="#E89A8B" fillOpacity="0.45" />

      {/* Eyes by mood */}
      {mood === 'happy' ? (
        <>
          <path
            d="M39 62C41.2 57.5 49.8 57.5 52 62"
            stroke="#111816"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <path
            d="M76 62C78.2 57.5 86.8 57.5 89 62"
            stroke="#111816"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          <circle cx="45.5" cy="61" r="6.2" fill="#111816" />
          <circle cx="43.6" cy="58.8" r="2.1" fill="#FFFFFF" />
          <circle cx="82.5" cy="61" r="6.2" fill="#111816" />
          <circle cx="80.6" cy="58.8" r="2.1" fill="#FFFFFF" />
        </>
      )}

      {/* Editorial glasses when thinking / analyzing */}
      {mood === 'thinking' && (
        <g stroke="#535E32" strokeWidth="3.2" fill="none">
          <circle cx="45.5" cy="61" r="11.5" />
          <circle cx="82.5" cy="61" r="11.5" />
          <path d="M57 61H71" strokeLinecap="round" />
        </g>
      )}

      {/* Puzzled eyebrows on error */}
      {mood === 'error' && (
        <g stroke="#3B2B26" strokeWidth="3.2" strokeLinecap="round">
          <path d="M39 50L50 53" />
          <path d="M89 50L78 53" />
        </g>
      )}

      {/* Cute rosy nose & mouth */}
      <ellipse cx="64" cy="72.5" rx="6.2" ry="4.4" fill="#9D553F" />
      {mood === 'error' ? (
        <path
          d="M58 84C60.5 81 67.5 81 70 84"
          stroke="#3B2B26"
          strokeWidth="3"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M64 76.5V82.5M64 82.5C61.5 85 57.5 85 55.5 83M64 82.5C66.5 85 70.5 85 72.5 83"
          stroke="#3B2B26"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {/* Tiny cream paws in full mascot variant */}
      {variant === 'mascot' && (
        <g>
          <ellipse cx="42" cy="105" rx="11" ry="7.5" fill="#F6F0D8" stroke="#111816" strokeOpacity="0.22" strokeWidth="2.2" />
          <ellipse cx="86" cy="105" rx="11" ry="7.5" fill="#F6F0D8" stroke="#111816" strokeOpacity="0.22" strokeWidth="2.2" />
          <path d="M38.5 103V109M45.5 103V109M82.5 103V109M89.5 103V109" stroke="#C8B9A6" strokeWidth="2" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
};
