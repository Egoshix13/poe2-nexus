const LS_ALVA_WATCHLIST = 'poe2nexus:alva_watchlist_v1';
const ALVA_WATCHLIST_EVENT = 'nexus:alva-watchlist-changed';
const MAX_WATCHLIST_ITEMS = 24;

/**
 * Curated PoE2 1.0.1 crafting staples (verified metadata IDs from items-catalog.json).
 * Shown by default in the Alva Craft Watchlist strip and filterable in 1 click.
 */
export const DEFAULT_CRAFT_WATCHLIST_IDS: readonly string[] = [
  'Metadata/Items/Currency/CurrencyModValues', // Divine Orb
  'Metadata/Items/Currency/CurrencyAddModToRare', // Exalted Orb
  'Metadata/Items/Currency/CurrencyRerollRare', // Chaos Orb
  'Metadata/Items/Currency/CurrencyRemoveMod', // Orb of Annulment
  'Metadata/Items/Currency/CurrencyFractureRare', // Fracturing Orb
  'Metadata/Items/Currency/OmenOnChaosLowestLevelMod', // Omen of Whittling
  'Metadata/Items/Currency/OmenOnExaltAddTwoMods', // Omen of Greater Exaltation
  'Metadata/Items/Currency/OmenOnExaltAddPrefixes', // Omen of Sinistral Exaltation
  'Metadata/Items/Currency/OmenOnExaltAddSuffixes', // Omen of Dextral Exaltation
  'Metadata/Items/Currency/CurrencyAddSkillGemSocket5', // Perfect Jeweller's Orb
];

function sanitizeWatchlist(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_CRAFT_WATCHLIST_IDS];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (!trimmed || trimmed.length > 160 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= MAX_WATCHLIST_ITEMS) break;
  }
  return out;
}

export function loadAlvaWatchlist(): string[] {
  try {
    const raw = localStorage.getItem(LS_ALVA_WATCHLIST);
    if (raw === null) return [...DEFAULT_CRAFT_WATCHLIST_IDS];
    return sanitizeWatchlist(JSON.parse(raw));
  } catch {
    return [...DEFAULT_CRAFT_WATCHLIST_IDS];
  }
}

export function saveAlvaWatchlist(ids: readonly string[]): string[] {
  const clean = sanitizeWatchlist([...ids]);
  try {
    localStorage.setItem(LS_ALVA_WATCHLIST, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
  try {
    window.dispatchEvent(new CustomEvent(ALVA_WATCHLIST_EVENT, { detail: clean }));
  } catch {
    // ignore
  }
  return clean;
}

export function toggleAlvaWatchlistItem(itemId: string): string[] {
  const cur = loadAlvaWatchlist();
  const exists = cur.includes(itemId);
  const next = exists ? cur.filter((id) => id !== itemId) : [itemId, ...cur];
  return saveAlvaWatchlist(next);
}

export function resetAlvaWatchlistDefaults(): string[] {
  return saveAlvaWatchlist(DEFAULT_CRAFT_WATCHLIST_IDS);
}

export function isDefaultAlvaWatchlist(ids: readonly string[]): boolean {
  if (ids.length !== DEFAULT_CRAFT_WATCHLIST_IDS.length) return false;
  return ids.every((id, idx) => id === DEFAULT_CRAFT_WATCHLIST_IDS[idx]);
}

export function subscribeAlvaWatchlist(handler: (ids: string[]) => void): () => void {
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<string[]>).detail;
    handler(Array.isArray(detail) ? sanitizeWatchlist(detail) : loadAlvaWatchlist());
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === LS_ALVA_WATCHLIST) {
      handler(loadAlvaWatchlist());
    }
  };
  window.addEventListener(ALVA_WATCHLIST_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(ALVA_WATCHLIST_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}
