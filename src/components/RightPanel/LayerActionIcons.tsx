import React from 'react';

interface IconProps {
  className?: string;
}

/**
 * Crisp creative-suite layer mask icon with a true evenodd circular aperture
 * and precision frame border.
 */
export const LayerMaskIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M3 2.75H13C13.9665 2.75 14.75 3.5335 14.75 4.5V11.5C14.75 12.4665 13.9665 13.25 13 13.25H3C2.0335 13.25 1.25 12.4665 1.25 11.5V4.5C1.25 3.5335 2.0335 2.75 3 2.75ZM8 5.15C6.42599 5.15 5.15 6.42599 5.15 8C5.15 9.57401 6.42599 10.85 8 10.85C9.57401 10.85 10.85 9.57401 10.85 8C10.85 6.42599 9.57401 5.15 8 5.15Z"
      fill="currentColor"
      fillOpacity="0.9"
    />
    <rect
      x="1.5"
      y="3"
      width="13"
      height="10"
      rx="1.6"
      stroke="currentColor"
      strokeOpacity="0.35"
      strokeWidth="0.9"
    />
    <circle
      cx="8"
      cy="8"
      r="2.85"
      stroke="currentColor"
      strokeOpacity="0.6"
      strokeWidth="0.9"
    />
  </svg>
);

/**
 * Crisp 45-degree contrast adjustment circle icon with an outer precision ring.
 */
export const AdjustmentLayerIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <circle cx="8" cy="8" r="5.35" fill="currentColor" fillOpacity="0.16" />
    <path
      d="M11.78 4.22A5.35 5.35 0 0 0 4.22 11.78Z"
      fill="currentColor"
      fillOpacity="0.95"
    />
    <circle
      cx="8"
      cy="8"
      r="5.65"
      stroke="currentColor"
      strokeWidth="1.35"
    />
    <line
      x1="4.3"
      y1="11.7"
      x2="11.7"
      y2="4.3"
      stroke="currentColor"
      strokeOpacity="0.45"
      strokeWidth="0.7"
    />
  </svg>
);
