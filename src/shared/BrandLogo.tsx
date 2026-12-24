import React from 'react';
import idle from './mascots/idle.png?inline';
import thinking from './mascots/analyzing.png?inline';
import alert from './mascots/found.png?inline';
import happy from './mascots/clean.png?inline';
import error from './mascots/error.png?inline';

// Keep the content UI self-contained without exposing extension files to pages.
const faces = { idle, thinking, alert, happy, error };
export type MascotMood = keyof typeof faces;

const MEDALLION_TONE: Record<MascotMood, string> = {
  idle: 'border-fur-ring bg-fur-soft dark:border-fur-darkRing dark:bg-fur-darkSoft',
  thinking: 'msc-mood-thinking border-brand-500 bg-brand-50 dark:border-brand-400 dark:bg-brand-950',
  alert: 'border-msc-warnBorder bg-msc-warnBg dark:border-msc-warnDarkBorder dark:bg-msc-warnDarkBg',
  happy: 'border-msc-okBorder bg-msc-okBg dark:border-msc-okDarkBorder dark:bg-msc-okDarkBg',
  error: 'border-msc-errBorder bg-msc-errBg dark:border-msc-errDarkBorder dark:bg-msc-errDarkBg',
};

interface BrandLogoProps {
  size?: number;
  mood?: MascotMood;
  framed?: boolean;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 28,
  mood = 'idle',
  framed = false,
  className,
}) => {
  const image = (
    <img
      key={mood}
      src={faces[mood]}
      width={size}
      height={size}
      className={framed ? 'msc-mood-enter block shrink-0 select-none' : `msc-mood-enter ${className ?? ''}`.trim()}
      data-mood={mood}
      alt=""
      draggable={false}
    />
  );

  if (!framed) return image;

  const pad = size >= 44 ? 6 : size >= 32 ? 4 : 3;
  return (
    <span
      data-msc-medallion={mood}
      style={{ width: size + pad * 2, height: size + pad * 2, padding: pad }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full border shadow-[inset_0_1px_0_rgba(255,255,242,0.85),0_1px_2px_rgba(28,32,18,0.08)] transition-colors duration-200 dark:shadow-[inset_0_1px_0_rgba(255,255,242,0.08),0_1px_3px_rgba(0,0,0,0.35)] ${MEDALLION_TONE[mood]} ${className ?? ''}`.trim()}
    >
      {image}
    </span>
  );
};
