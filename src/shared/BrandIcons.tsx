import React from 'react';

interface IconProps {
  className?: string;
}

/**
 * Editorial fountain-pen nib with a subtle proofreader's check stroke.
 * Used for quick-check and text rewriting (replaces generic SlidersHorizontal).
 */
export const QuillNibIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <path d="M19.5 4.5c-4.5.3-8.7 2.8-11.2 6.8L5 19l7.7-3.3c4-2.5 6.5-6.7 6.8-11.2Z" />
    <path d="M5 19l6.5-6.5" />
    <circle cx="13.5" cy="10.5" r="1.1" fill="currentColor" stroke="none" />
  </svg>
);

/**
 * Closed linen notebook with bookmark ribbon.
 * Used exclusively for Offline / Local dictionary engine (replaces conflicting Cpu icon).
 */
export const OfflineDictIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <path d="M6 4.5h11a2 2 0 0 1 2 2v13a1.5 1.5 0 0 1-1.5 1.5H7.5A2.5 2.5 0 0 1 5 18.5v-12A2 2 0 0 1 6 4.5Z" />
    <path d="M9 4.5v6.5l2-1.5 2 1.5V4.5" />
    <path d="M5 17.5h14" />
  </svg>
);

/**
 * Editorial proofreading prism mark for AI & Modes navigation (replaces microchip Cpu cliché).
 */
export const EditorialAiIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <path d="M12 3.5 14.3 9.7 20.5 12 14.3 14.3 12 20.5 9.7 14.3 3.5 12 9.7 9.7 12 3.5Z" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
  </svg>
);
