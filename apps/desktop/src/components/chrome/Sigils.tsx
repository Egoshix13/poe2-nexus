import React from 'react';
import { FACTION_COLORS, type FactionName } from '@poe2-nexus/shared';

export const NexusCrest: React.FC<{ className?: string }> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <polygon
      points="12,1.5 22.5,12 12,22.5 1.5,12"
      stroke="#c8a258"
      strokeWidth="1.3"
      fill="#100f0d"
    />
    <polygon
      points="12,5 19,12 12,19 5,12"
      stroke="#e4c580"
      strokeOpacity="0.45"
      strokeWidth="0.9"
      fill="none"
    />
    <polygon points="12,8.2 15.8,12 12,15.8 8.2,12" fill="#d94848" />
    <path d="M12 1.5V5M12 19V22.5M1.5 12H5M19 12H22.5" stroke="#e4c580" strokeWidth="1.2" />
  </svg>
);

export const FactionSigil: React.FC<{ faction: FactionName; className?: string }> = ({
  faction,
  className = 'h-3.5 w-3.5',
}) => {
  const color = FACTION_COLORS[faction].primary;

  if (faction === 'Ezomyte') {
    // Glacial twin-fang diamond
    return (
      <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
        <polygon points="8,1 14,6 8,15 2,6" stroke={color} strokeWidth="1.25" fill={FACTION_COLORS.Ezomyte.bg} />
        <path d="M8 1V15M4.5 6L8 9.5L11.5 6" stroke={color} strokeWidth="1.1" />
      </svg>
    );
  }

  if (faction === 'Maraketh') {
    // Solar spearhead compass
    return (
      <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
        <polygon points="8,1 10.6,6.4 15,8 10.6,9.6 8,15 5.4,9.6 1,8 5.4,6.4" stroke={color} strokeWidth="1.15" fill={FACTION_COLORS.Maraketh.bg} />
        <rect x="6.7" y="6.7" width="2.6" height="2.6" transform="rotate(45 8 8)" fill={color} />
      </svg>
    );
  }

  // Karui volcanic war-crest
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <polygon points="8,1.5 14.5,8 12,14.5 4,14.5 1.5,8" stroke={color} strokeWidth="1.25" fill={FACTION_COLORS.Karui.bg} />
      <path d="M5 10.5L8 4.5L11 10.5H5Z" fill={color} />
    </svg>
  );
};
