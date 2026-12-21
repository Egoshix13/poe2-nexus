import React from 'react';
import {
  FACTION_COLORS,
  type CastlesSnapshot,
  type FactionName,
  type Locale,
} from '@poe2-nexus/shared';

const ORDER: readonly FactionName[] = ['Maraketh', 'Ezomyte', 'Karui'];

/** Live share of the war map held by each faction, kept in sight on every screen. */
export const WarFront: React.FC<{
  snapshot: CastlesSnapshot | null;
  locale: Locale;
  onOpen: () => void;
}> = React.memo(({ snapshot, locale, onOpen }) => {
  if (!snapshot || snapshot.data.length === 0) {
    return <div className="h-[5px] shrink-0 bg-inset" aria-hidden="true" />;
  }
  const held = ORDER.map((faction) => ({
    faction,
    count: snapshot.data.filter((c) => c.faction === faction).length,
  }));
  const label = `${locale === 'fr' ? 'Ligne de front' : 'War front'} (${snapshot.league}): ${held
    .map((h) => `${h.faction} ${h.count}`)
    .join(', ')}`;
  return (
    <button type="button" onClick={onOpen} title={label} aria-label={label} className="nx-front shrink-0">
      {held.map((h) => (
        <span
          key={h.faction}
          style={{ flexGrow: h.count, flexBasis: 0, backgroundColor: FACTION_COLORS[h.faction].primary }}
        />
      ))}
    </button>
  );
});
