import rawCatalog from './data/items-catalog.json' with { type: 'json' };
import {
  humanizeMetadataId,
  inferCategoryFromId,
  isTrustedIconUrl,
  resolveFallbackItem,
} from './catalog-lite.js';
import type { CatalogItem, Locale } from './types.js';

export { humanizeMetadataId, inferCategoryFromId, isTrustedIconUrl, resolveFallbackItem };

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

export function getCatalogMeta(): { generatedAt: string; count: number } {
  return {
    generatedAt: catalogData.generatedAt,
    count: catalogData.count,
  };
}
