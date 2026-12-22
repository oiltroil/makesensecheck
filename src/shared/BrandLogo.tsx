import React from 'react';
import idle from './mascots/idle.png?inline';
import thinking from './mascots/analyzing.png?inline';
import alert from './mascots/found.png?inline';
import happy from './mascots/clean.png?inline';
import error from './mascots/error.png?inline';

// Keep the content UI self-contained without exposing extension files to pages.
const faces = { idle, thinking, alert, happy, error };
export type MascotMood = keyof typeof faces;

interface BrandLogoProps {
  size?: number;
  mood?: MascotMood;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 28, mood = 'idle', className }) => (
  <img
    src={faces[mood]}
    width={size}
    height={size}
    className={className}
    data-mood={mood}
    alt=""
    draggable={false}
  />
);
