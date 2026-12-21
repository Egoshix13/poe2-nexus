import type { CatalogItem } from './types.js';

export function humanizeMetadataId(metadataId: string): string {
  const tail = metadataId.split('/').pop() || metadataId;
  return tail
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d+)/g, '$1 $2')
    .replace(/_/g, ' ')
    .trim();
}

export function inferCategoryFromId(metadataId: string): string {
  if (metadataId.startsWith('Metadata/Items/SoulCores/')) {
    return metadataId.includes('Rune') ? 'Runes' : 'SoulCores';
  }
  if (metadataId.startsWith('Metadata/Items/Gems/') || metadataId.startsWith('Metadata/Items/Gem/')) {
    return 'UncutGems';
  }
  if (metadataId.startsWith('Metadata/Items/MapFragments/') || metadataId.startsWith('Metadata/Items/Pinnacle/')) {
    return 'Fragments';
  }
  if (metadataId.startsWith('Metadata/Items/Expedition/')) return 'Expedition';
  if (metadataId.startsWith('Metadata/Items/Ultimatum/')) return 'Ultimatum';
  if (metadataId.includes('Conquerors')) return 'Forgemarks';
  if (metadataId.includes('Abyss')) return 'Abyss';
  if (metadataId.includes('Essence')) return 'Essences';
  if (metadataId.includes('Omen') || metadataId.includes('Ritual')) return 'Ritual';
  if (metadataId.includes('Delirium') || metadataId.includes('Distilled')) return 'Delirium';
  if (metadataId.includes('Breach') || metadataId.includes('Catalyst')) return 'Breach';
  if (metadataId.includes('Verisium')) return 'Verisium';
  if (metadataId.includes('Vaal')) return 'Vaal';
  return 'Currency';
}

export function isTrustedIconUrl(url: string | undefined): url is string {
  if (typeof url !== 'string' || !url || url.includes('\\')) return false;
  try {
    const u = new URL(url);
    return (
      u.protocol === 'https:' &&
      u.hostname === 'web.poecdn.com' &&
      !u.username &&
      !u.password &&
      !u.port
    );
  } catch {
    return false;
  }
}

export function resolveFallbackItem(metadataId: string): CatalogItem {
  return {
    id: metadataId,
    name: humanizeMetadataId(metadataId),
    category: inferCategoryFromId(metadataId),
  };
}
