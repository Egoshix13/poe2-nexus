import React from 'react';
import {
  mapTradeCategoryToSlot,
  type ItemVerdictAction,
  type MatchedModFilter,
  type ParsedClipboardItem,
  type Trade2PriceCheckResult,
} from '@poe2-nexus/shared';

export const SAMPLE_DIVINE = `Item Class: Stackable Currency
Rarity: Currency
Divine Orb
--------
Stack Size: 10/20
--------
Randomises the numeric values of the random modifiers on an item`;

export const SAMPLE_RARE_WEAPON = `Item Class: Two Hand Swords
Rarity: Rare
Rapture Cleaver
Flamberge
--------
Quality: +20% (augmented)
Physical Damage: 245-465 (augmented)
Elemental Damage: 40-110 (augmented)
Critical Hit Chance: 8.20%
Attacks per Second: 1.45
--------
Sockets: S S
--------
Item Level: 82
--------
+24% to Critical Damage Bonus (implicit)
--------
{ Prefix Modifier "Merciless" (Tier: 1) — Damage, Physical }
174(170-179)% increased Physical Damage
{ Prefix Modifier "Flaring" (Tier: 1) — Damage, Physical }
Adds 28(25-32) to 54(48-60) Physical Damage
{ Suffix Modifier "of Celebration" (Tier: 1) — Attack, Speed }
24(23-25)% increased Attack Speed
{ Suffix Modifier "of Mastery" (Tier: 2) — Skill }
+3 to Level of all Melee Skills`;

export const SAMPLE_WAYSTONE = `Item Class: Waystones
Rarity: Rare
Blighted Crucible
Waystone (Tier 15)
--------
Waystone Tier: 15
Waystone Drop Chance: +280%
Item Rarity: +95%
Monster Pack Size: +34%
--------
Monsters Penetrate 15% Elemental Resistances
Players have 40% less Recovery Rate of Life and Energy Shield
Area has patches of Burning Ground
Monsters gain 28% of Damage as Extra Chaos Damage`;

export const POPUP_DEMO_RARE = `Item Class: Body Armours
Rarity: Rare
Gale Shroud
Waxed Jacket
--------
Quality: +10% (augmented)
Evasion Rating: 420
Energy Shield: 240
--------
Item Level: 82
--------
{ Prefix Modifier "Prime" (Tier: 1) — Life }
+106(100-109) to maximum Life
{ Prefix Modifier "Resplendent" (Tier: 1) — Defences, Energy Shield }
+64(55-65) to maximum Energy Shield
{ Suffix Modifier "of the Magma" (Tier: 1) — Elemental, Fire, Resistance }
+44(41-45)% to Fire Resistance
{ Suffix Modifier "of the Tempest" (Tier: 2) — Elemental, Lightning, Resistance }
+38(36-40)% to Lightning Resistance`;

export const POPUP_DEMO_WAYSTONE = `Item Class: Waystones
Rarity: Rare
Blighted Crucible
Waystone (Tier 15)
--------
Waystone Tier: 15
Waystone Drop Chance: +275%
Item Rarity: +90%
Monster Pack Size: +32%
--------
Monsters Penetrate 15% Elemental Resistances
Players have 40% less Recovery Rate of Life and Energy Shield
Area has patches of Burning Ground`;

export function rarityAccent(rarity: string): {
  border: string;
  text: string;
  bg: string;
  topBar: string;
} {
  switch (rarity) {
    case 'Unique':
      return {
        border: 'border-warn/45',
        text: 'text-warn',
        bg: 'bg-surface',
        topBar: 'bg-warn',
      };
    case 'Rare':
      return {
        border: 'border-accent/35',
        text: 'text-accent-hi',
        bg: 'bg-surface',
        topBar: 'bg-accent',
      };
    case 'Magic':
      return {
        border: 'border-info/40',
        text: 'text-info-hi',
        bg: 'bg-surface',
        topBar: 'bg-info',
      };
    case 'Currency':
      return {
        border: 'border-accent/40',
        text: 'text-accent-hi',
        bg: 'bg-surface',
        topBar: 'bg-accent',
      };
    case 'Gem':
      return {
        border: 'border-gain/40',
        text: 'text-gain-hi',
        bg: 'bg-surface',
        topBar: 'bg-gain',
      };
    default:
      return {
        border: 'border-line',
        text: 'text-ink',
        bg: 'bg-surface',
        topBar: 'bg-ink-3',
      };
  }
}

export function modBadgeStyle(kind: MatchedModFilter['kind']): string {
  switch (kind) {
    case 'pseudo':
      return 'bg-gain/14 text-gain-hi border-gain/30';
    case 'implicit':
      return 'bg-accent/14 text-accent-hi border-accent/30';
    case 'rune':
      return 'bg-info/14 text-info-hi border-info/30';
    case 'desecrated':
      return 'bg-boss/14 text-boss-hi border-boss/30';
    case 'fractured':
      return 'bg-warn/15 text-warn-hi border-warn/35';
    case 'enchant':
      return 'bg-info/14 text-info-hi border-info/30';
    default:
      return 'bg-veil text-ink-3 border-line';
  }
}

export function formatLatency(ms?: number): string {
  if (ms === undefined || ms === null) return '';
  if (ms <= 1) return '<1ms';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatFallbackNotice(result: Trade2PriceCheckResult, isFr: boolean): string {
  if (!result.fallbackNote) return '';
  if (!isFr) return result.fallbackNote;
  if (result.fallbackKind === 'rate_limit') {
    return 'Limite GGG Trade2 active — affichage des prix récents en cache.';
  }
  if (result.fallbackKind === 'gateway' || result.staleFallback) {
    return 'Serveur GGG temporairement saturé — affichage des prix récents en cache.';
  }
  return "Base exacte inconnue sur Trade2 — élargie automatiquement à la classe d'objet.";
}

export function verdictStyle(action: ItemVerdictAction): {
  box: string;
  badge: string;
  headline: string;
} {
  switch (action) {
    case 'equip':
      return {
        box: 'border-gain/40 bg-gain/10',
        badge: 'border-gain/45 bg-gain/20 text-gain-hi',
        headline: 'text-gain-hi',
      };
    case 'sell':
      return {
        box: 'border-accent/45 bg-accent/11',
        badge: 'border-accent/50 bg-accent/22 text-accent-hi',
        headline: 'text-accent-hi',
      };
    case 'craft':
      return {
        box: 'border-info/40 bg-info/10',
        badge: 'border-info/45 bg-info/20 text-info-hi',
        headline: 'text-info-hi',
      };
    case 'vendor':
      return {
        box: 'border-loss/35 bg-loss/9',
        badge: 'border-loss/40 bg-loss/18 text-loss-hi',
        headline: 'text-loss-hi',
      };
    default:
      return {
        box: 'border-line-strong bg-ground/70',
        badge: 'border-line-strong bg-veil-strong text-ink-2',
        headline: 'text-ink-2',
      };
  }
}

export function isEquippableItem(parsed: ParsedClipboardItem, isWaystone: boolean): boolean {
  if (parsed.rarity === 'Currency' || parsed.rarity === 'Gem' || isWaystone) return false;
  const tradeCatLow = (parsed.tradeCategory || '').toLowerCase();
  if (mapTradeCategoryToSlot(parsed.tradeCategory) || tradeCatLow === 'jewel') return true;
  if (tradeCatLow) return false;
  return ![
    'flask',
    'flacon',
    'flasche',
    'frasco',
    'флакон',
    'charm',
    'charme',
    'map',
    'carte',
    'fragment',
    'card',
    'tablet',
    'tablette',
    'currency',
    'monnaie',
    'gem',
    'gemme',
  ].some((k) => (parsed.itemClass || '').toLowerCase().includes(k));
}

export function isAlvaEligibleCandidate(parsed: ParsedClipboardItem): boolean {
  if (parsed.rarity === 'Currency') return true;
  const cls = (parsed.itemClass || '').toLowerCase();
  return /currency|monnaie|fragment|omen|présage|scarab|catalyst|essence|distilled|rune|soul core|noyau|splinter|éclat|expedition|ritual|breach|delirium|tablet/i.test(
    cls
  );
}

export const PriceCheckMiniSpark: React.FC<{ pts: number[] }> = React.memo(({ pts }) => {
  if (pts.length < 2) return null;
  const finite = pts.filter((v) => Number.isFinite(v));
  if (finite.length < 2) return null;
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = max - min || 1;
  const coords = finite
    .map((v, i) => {
      const x = (i / (finite.length - 1)) * 96;
      const y = 21 - ((v - min) / span) * 16;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const up = finite[finite.length - 1] >= finite[0];
  return (
    <svg viewBox="0 0 96 24" className="h-6 w-24 shrink-0">
      <polyline
        fill="none"
        stroke={up ? 'var(--color-gain)' : 'var(--color-loss)'}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
});
