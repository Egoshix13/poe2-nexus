import rawCatalog from './data/items-catalog.json' with { type: 'json' };
import {
  inferCategoryFromId,
  isTrustedIconUrl,
  resolveFallbackItem,
} from './catalog-lite.js';
import type { CatalogItem, Locale } from './types.js';

export { inferCategoryFromId, isTrustedIconUrl, resolveFallbackItem };

interface RawCatalogEntry {
  name: string;
  nameFr?: string;
  category: string;
  tradeId?: string;
  icon?: string;
}

interface RawCatalogFile {
  generatedAt: string;
  count: number;
  items: Record<string, RawCatalogEntry>;
}

const catalogData = rawCatalog as RawCatalogFile;

let localizedNameToEnMap: Map<string, string> | null = null;

function normalizeCatalogLookupKey(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Resolves a localized catalog item name (e.g. FR `"Orbe divin"`) back to its canonical
 * English item name (e.g. `"Divine Orb"`) for PoE2Wiki / PoE2DB URL slugs.
 */
export function resolveEnglishCatalogName(localizedName: string): string | null {
  const key = normalizeCatalogLookupKey(localizedName);
  if (!key) return null;
  if (!localizedNameToEnMap) {
    localizedNameToEnMap = new Map<string, string>();
    for (const entry of Object.values(catalogData.items)) {
      if (!entry?.name) continue;
      const enKey = normalizeCatalogLookupKey(entry.name);
      if (enKey && !localizedNameToEnMap.has(enKey)) {
        localizedNameToEnMap.set(enKey, entry.name);
      }
      if (entry.nameFr) {
        const frKey = normalizeCatalogLookupKey(entry.nameFr);
        if (frKey && !localizedNameToEnMap.has(frKey)) {
          localizedNameToEnMap.set(frKey, entry.name);
        }
      }
    }
  }
  return localizedNameToEnMap.get(key) ?? null;
}

export function resolveCatalogItem(metadataId: string): CatalogItem {
  const hit = Object.prototype.hasOwnProperty.call(catalogData.items, metadataId)
    ? catalogData.items[metadataId]
    : undefined;
  if (hit) {
    return {
      id: metadataId,
      name: hit.name,
      nameFr: hit.nameFr,
      category: hit.category,
      tradeId: hit.tradeId,
      icon: isTrustedIconUrl(hit.icon) ? hit.icon : undefined,
    };
  }
  return resolveFallbackItem(metadataId);
}

export function getLocalizedItemName(item: Pick<CatalogItem, 'name' | 'nameFr'>, locale: Locale): string {
  if (locale === 'fr' && item.nameFr) {
    return item.nameFr;
  }
  return item.name;
}
