import { BRAND } from './brand.js';

export type Locale = 'en' | 'fr';

export type FactionName = 'Ezomyte' | 'Maraketh' | 'Karui';

export const FACTION_LIST: readonly FactionName[] = ['Ezomyte', 'Maraketh', 'Karui'] as const;

export const FACTION_COLORS: Record<
  FactionName,
  { primary: string; glow: string; bg: string; border: string }
> = {
  Ezomyte: {
    primary: '#5bb8e8',
    glow: 'rgba(91, 184, 232, 0.42)',
    bg: 'rgba(91, 184, 232, 0.13)',
    border: 'rgba(91, 184, 232, 0.5)',
  },
  Maraketh: {
    primary: '#d99b38',
    glow: 'rgba(217, 155, 56, 0.42)',
    bg: 'rgba(217, 155, 56, 0.14)',
    border: 'rgba(217, 155, 56, 0.52)',
  },
  Karui: {
    primary: '#d94848',
    glow: 'rgba(217, 72, 72, 0.42)',
    bg: 'rgba(217, 72, 72, 0.14)',
    border: 'rgba(217, 72, 72, 0.52)',
  },
};

export const COW_LEAGUES = [
  'Conquerors of Wraeclast',
  'HC Conquerors of Wraeclast',
  'SSF Conquerors of Wraeclast',
  'HC SSF Conquerors of Wraeclast',
] as const;

export type CoWLeague = (typeof COW_LEAGUES)[number];

export const ALVA_LEAGUES = [
  'Conquerors of Wraeclast',
  'HC Conquerors of Wraeclast',
  'Standard',
  'Hardcore',
] as const;

export type AlvaLeague = (typeof ALVA_LEAGUES)[number];

export type CurrencyRef = 'divine' | 'exalted' | 'chaos';

export interface CastleFlags {
  blood_moon?: boolean;
  under_attack?: boolean;
  [key: string]: unknown;
}

export interface CastleRecord {
  index: number;
  block_x: number;
  block_y: number;
  captured: string;
  faction: FactionName;
  account: string;
  relative_strength: number;
  commanders: number;
  adjacent_castle_indices: number[];
  flags: CastleFlags;
}

export interface CastlesSnapshotMeta {
  last_update: string;
}

export interface CastlesSnapshot {
  league: CoWLeague;
  data: CastleRecord[];
  meta: CastlesSnapshotMeta;
  fetchedAt?: string;
  source?: 'worker' | 'direct' | 'cache';
}

export type CastleEventType =
  | 'captured'
  | 'blood_moon_started'
  | 'blood_moon_ended'
  | 'under_attack_started'
  | 'under_attack_ended';

export interface CastleEvent {
  id: string;
  league: CoWLeague;
  castleIndex: number;
  eventType: CastleEventType;
  oldFaction?: FactionName;
  newFaction?: FactionName;
  oldAccount?: string;
  newAccount?: string;
  timestamp: string;
}

export interface FactionCountPoint {
  timestamp: string;
  Ezomyte: number;
  Maraketh: number;
  Karui: number;
  totalCommanders: number;
}

export interface FactionSummary {
  faction: FactionName;
  castles: number;
  share: number;
  commanders: number;
  avgStrength: number;
  frontlineCastles: number;
  underAttackCount: number;
  bloodMoonCount: number;
}

export interface AccountLeaderboardEntry {
  account: string;
  faction: FactionName;
  castles: number;
  totalCommanders: number;
  avgStrength: number;
  castleIndices: number[];
  strongestCastleIndex: number;
}

export interface FrontlineEdge {
  from: number;
  to: number;
  fromFaction: FactionName;
  toFaction: FactionName;
  isFrontline: boolean;
}

export interface CastleHistoryFrame {
  capturedAt: string;
  data: CastleRecord[];
}

export interface WorkerCastlesHistoryResponse {
  league: CoWLeague;
  frames: CastleHistoryFrame[];
  events: CastleEvent[];
  factionTimeline: FactionCountPoint[];
}

// ============================================================
// Alva Currency Exchange Types
// ============================================================

export interface RawAlvaMarket {
  league: string;
  market_id: string;
  market_pair: [string, string];
  volume_traded: Record<string, number>;
  lowest_stock: Record<string, number>;
  highest_stock: Record<string, number>;
  lowest_ratio: Record<string, number>;
  highest_ratio: Record<string, number>;
}

export interface RawAlvaHourlyResponse {
  next_change_id: number;
  markets: RawAlvaMarket[];
}

export interface CatalogItem {
  id: string;
  name: string;
  nameFr?: string;
  category: string;
  tradeId?: string;
  icon?: string;
}

export interface AlvaPairSummary {
  counterItemId: string;
  vwapCounterPerItem: number;
  volume1hDivine: number;
  stockItem: number;
  stockCounter: number;
}

export interface AlvaItemPrice {
  itemId: string;
  name: string;
  nameFr?: string;
  category: string;
  icon?: string;
  priceInDivine: number | null;
  priceInExalted: number | null;
  priceInChaos: number | null;
  volume24hDivine: number;
  volume1hDivine: number;
  volumeUnits24h: number;
  stockHigh: number;
  stockLow: number;
  change24hPct: number | null;
  change7dPct: number | null;
  pairCount: number;
  sparkline: number[];
  topPairs?: AlvaPairSummary[];
}

export interface AlvaItemHistoryPoint {
  hourTs: number;
  priceInDivine: number | null;
  priceInExalted: number | null;
  priceInChaos: number | null;
  volumeDivine: number;
  volumeUnits: number;
  stockHigh: number;
}

export interface SpreadOpportunity {
  marketId: string;
  itemA: string;
  itemB: string;
  vwapBPerA: number;
  lowBPerA: number;
  highBPerA: number;
  spreadPct: number;
  volumeDivine: number;
  minStockA: number;
  minStockB: number;
  isOutlierClipped: boolean;
}

export interface TriangularArbitrageOpportunity {
  id: string;
  path: [string, string, string, string];
  stepRates: [number, number, number];
  estimatedProfitPct: number;
  bottleneckVolumeDivine: number;
  bottleneckStockScore: number;
}

export interface AlvaOverviewPayload {
  league: string;
  latestHourTs: number;
  hoursIncluded: number;
  coreRates: {
    exaltedPerDivine: number;
    chaosPerDivine: number;
    exaltedPerChaos: number;
  };
  items: AlvaItemPrice[];
  spreads: SpreadOpportunity[];
  triangular: TriangularArbitrageOpportunity[];
  source?: 'worker' | 'direct' | 'cache';
}

// ============================================================
// Watchlist, Alerts, Settings & Modular Registry
// ============================================================

export type WatchTargetType = 'castle' | 'account';

export interface WatchedCastle {
  id: string;
  league: CoWLeague;
  targetType: WatchTargetType;
  castleIndex?: number;
  account?: string;
  notifyOnCapture: boolean;
  notifyOnAttack: boolean;
  notifyOnBloodMoon: boolean;
  createdAt: string;
}

export type AlertDirection = 'above' | 'below';

export interface PriceAlert {
  id: string;
  league: string;
  itemId: string;
  refCurrency: CurrencyRef;
  direction: AlertDirection;
  threshold: number;
  enabled: boolean;
  lastTriggeredAt?: string;
  createdAt: string;
}

export type AlertSeverity = 'info' | 'warning' | 'critical' | 'profit';

export interface AlertNotification {
  id: string;
  kind: 'blood_moon' | 'under_attack' | 'castle_captured' | 'price_alert';
  severity: AlertSeverity;
  title: string;
  message: string;
  league: string;
  timestamp: string;
  read?: boolean;
  meta?: Record<string, string | number | boolean>;
}

export interface HudSettings {
  enabled: boolean;
  locked: boolean;
  opacity: number;
  x: number;
  y: number;
  showFactions: boolean;
  showAlerts: boolean;
  showWatchedCount: boolean;
  showSessionTimer: boolean;
}

export interface AppSettings {
  locale: Locale;
  defaultWarLeague: CoWLeague;
  defaultAlvaLeague: AlvaLeague;
  defaultCurrencyRef: CurrencyRef;
  workerUrl: string;
  soundEnabled: boolean;
  toastsEnabled: boolean;
  autoCheckUpdates?: boolean;
  poe2DocsPath: string;
  clientLogPath: string;
  pob2InstallDir?: string;
  pob2BuildsPath?: string;
  respectHalfRateLimit?: boolean;
  tradeStatsLocales?: ('en' | 'fr' | 'de' | 'es' | 'ru' | 'pt' | 'ko')[];
  upgradeBudgetDivine?: number;
  oauthClientId: string;
  oauthRedirectPort: number;
  hotkeys: {
    toggleOverlay: string;
    openWarMap: string;
    openAlva: string;
    toggleHud: string;
    priceCheck: string;
  };
  hud: HudSettings;
}

export const DEFAULT_SETTINGS: AppSettings = {
  locale: 'en',
  defaultWarLeague: 'Conquerors of Wraeclast',
  defaultAlvaLeague: 'Conquerors of Wraeclast',
  defaultCurrencyRef: 'divine',
  workerUrl: BRAND.defaultWorkerUrl,
  soundEnabled: true,
  toastsEnabled: true,
  autoCheckUpdates: true,
  poe2DocsPath: '',
  clientLogPath: '',
  pob2InstallDir: '',
  pob2BuildsPath: '',
  respectHalfRateLimit: true,
  tradeStatsLocales: ['en', 'fr'],
  upgradeBudgetDivine: 2,
  oauthClientId: '',
  oauthRedirectPort: 48291,
  hotkeys: {
    toggleOverlay: 'Alt+Shift+N',
    openWarMap: 'Alt+W',
    openAlva: 'Alt+E',
    toggleHud: 'Alt+H',
    priceCheck: 'Ctrl+E',
  },
  hud: {
    enabled: false,
    locked: false,
    opacity: 0.9,
    x: 24,
    y: 24,
    showFactions: true,
    showAlerts: true,
    showWatchedCount: true,
    showSessionTimer: true,
  },
};

export interface OAuthStatus {
  connected: boolean;
  accountName?: string;
  realm?: string;
  guild?: string;
  scopes: string[];
  expiresAt?: string;
  encryptedStorage: string;
}

export interface PoeCharacterSummary {
  id: string;
  name: string;
  class: string;
  league: string;
  level: number;
  experience?: number;
  expired?: boolean;
  current?: boolean;
}

export interface PoeCloudItemFilter {
  id: string;
  filter_name: string;
  realm?: string;
  description?: string;
  version?: string;
  type?: string;
  public?: boolean;
  filter?: string;
}

export interface PoeTradeLeague {
  id: string;
  realm: string;
  text: string;
}

export type AppModuleId =
  | 'war-map'
  | 'alva'
  | 'price-check'
  | 'build-planner'
  | 'loot-filters'
  | 'alerts'
  | 'oauth-profile'
  | 'settings';

export interface AppModuleDescriptor {
  id: AppModuleId;
  status: 'active' | 'roadmap';
  versionTag: 'v1' | 'v2';
  hotkeyKey?: keyof AppSettings['hotkeys'];
}

export const APP_MODULES: readonly AppModuleDescriptor[] = [
  { id: 'war-map', status: 'active', versionTag: 'v1', hotkeyKey: 'openWarMap' },
  { id: 'alva', status: 'active', versionTag: 'v1', hotkeyKey: 'openAlva' },
  { id: 'price-check', status: 'active', versionTag: 'v2', hotkeyKey: 'priceCheck' },
  { id: 'build-planner', status: 'active', versionTag: 'v2' },
  { id: 'loot-filters', status: 'active', versionTag: 'v2' },
  { id: 'alerts', status: 'active', versionTag: 'v1' },
  { id: 'oauth-profile', status: 'active', versionTag: 'v2' },
  { id: 'settings', status: 'active', versionTag: 'v1' },
] as const;
