/**
 * Centralized branding configuration for poe2-nexus.
 * Update this single file (and tauri.conf.json identifier) when choosing
 * the final release brand name.
 */
export const BRAND = {
  slug: 'poe2-nexus',
  displayName: 'PoE2 Nexus',
  taglineEn: 'Path of Exile 2 — 1.0 Command Center',
  taglineFr: 'Path of Exile 2 — Centre de Commandement 1.0',
  version: '1.1.1',
  bundleId: 'dev.poe2nexus.app',
  contactEmail: 'egoshix30@gmail.com',
  userAgent: 'poe2-nexus/1.1.1 (contact: egoshix30@gmail.com; https://github.com/Egoshix13/poe2-nexus)',
  githubRepo: 'Egoshix13/poe2-nexus',
  githubUrl: 'https://github.com/Egoshix13/poe2-nexus',
  releasesUrl: 'https://github.com/Egoshix13/poe2-nexus/releases/latest',
  issuesUrl: 'https://github.com/Egoshix13/poe2-nexus/issues/new',
  websiteUrl: 'https://poe2-nexus.voltautonome.workers.dev',
  discordUrl: 'https://discord.gg/SF8yBt2559',
  kofiUrl: 'https://ko-fi.com/egoshix',
  githubSponsorsUrl: 'https://github.com/sponsors/Egoshix13',
  defaultWorkerUrl: 'https://poe2-nexus-worker.voltautonome.workers.dev',
} as const;

export const GGG_ENDPOINTS = {
  castlesBase: 'https://web.poecdn.com/api/endgame-castles',
  currencyExchangeBase: 'https://web.poecdn.com/api/currency-exchange/poe2',
  tradeStaticEn: 'https://www.pathofexile.com/api/trade2/data/static',
  tradeStaticFr: 'https://fr.pathofexile.com/api/trade2/data/static',
  tradeLeagues: 'https://www.pathofexile.com/api/trade2/data/leagues',
  tradeSearchBase: 'https://www.pathofexile.com/api/trade2/search',
  tradeFetchBase: 'https://www.pathofexile.com/api/trade2/fetch',
  skillTreeExportRepo: 'https://github.com/grindinggear/poe2-skilltree-export',
  skillTreeDataUrl: 'https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/main/data.json',
  oauthAuthorize: 'https://www.pathofexile.com/oauth/authorize',
  oauthToken: 'https://www.pathofexile.com/oauth/token',
  apiBase: 'https://api.pathofexile.com',
} as const;

export const CORE_CURRENCY_IDS = {
  divine: 'Metadata/Items/Currency/CurrencyModValues',
  exalted: 'Metadata/Items/Currency/CurrencyAddModToRare',
  chaos: 'Metadata/Items/Currency/CurrencyRerollRare',
  mirror: 'Metadata/Items/Currency/CurrencyDuplicate',
  annul: 'Metadata/Items/Currency/CurrencyRemoveMod',
  regal: 'Metadata/Items/Currency/CurrencyUpgradeMagicToRare',
  alchemy: 'Metadata/Items/Currency/CurrencyUpgradeToRare',
  vaal: 'Metadata/Items/Currency/CurrencyCorrupt',
} as const;
