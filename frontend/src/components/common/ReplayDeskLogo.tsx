import React from 'react';

export const ReplayDeskLogo: React.FC<{ size?: number }> = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-label="TradingView 2.0">
    <rect width="28" height="28" rx="6" fill="#182032" stroke="#2962FF" strokeWidth="1.5" />
    <line x1="8" y1="7" x2="8" y2="21" stroke="#089981" strokeWidth="1.5" strokeLinecap="round" />
    <rect x="6" y="10" width="4" height="7" rx="1" fill="#089981" />
    <line x1="14" y1="6" x2="14" y2="19" stroke="#F23645" strokeWidth="1.5" strokeLinecap="round" />
    <rect x="12" y="9" width="4" height="6" rx="1" fill="#F23645" />
    <path d="M18.5 11.5L23 14.5L18.5 17.5V11.5Z" fill="#2962FF" />
  </svg>
);
