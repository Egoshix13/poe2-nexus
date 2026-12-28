import type { Pob2WeightFocus } from '@poe2-nexus/shared';

const LS_SNIPER_PINS = 'poe2nexus:upgrade_sniper_v1';
const LS_SNIPER_UNREAD = 'poe2nexus:upgrade_sniper_unread_v1';
const LS_SNIPER_ALERTS = 'poe2nexus:upgrade_sniper_alerts_v1';
const SNIPER_EVENT = 'nexus:upgrade-sniper-changed';
const SNIPER_UNREAD_EVENT = 'nexus:upgrade-sniper-unread-changed';
const SNIPER_ALERTS_EVENT = 'nexus:upgrade-sniper-alerts-changed';
export const MAX_SNIPER_PINS = 3;

export interface SniperAlertConfig {
  /** Minimum % DPS gain required to fire a toast/sound alert (0 disables DPS condition if EHP is also 0). */
  minDpsGainPct: number;
  /** Minimum % eHP gain required to fire a toast/sound alert. */
  minEhpGainPct: number;
  /** Max listing price in Divine (0 = follow each pin's own budgetDivine). */
  maxPriceDivine: number;
  /** Play a subtle audio chime when a threshold-matching upgrade arrives. */
  soundEnabled: boolean;
}

export const DEFAULT_SNIPER_ALERT_CONFIG: SniperAlertConfig = {
  minDpsGainPct: 3,
  minEhpGainPct: 3,
  maxPriceDivine: 0,
  soundEnabled: true,
};

export interface SniperScoredCandidate {
  id: string;
  itemName: string;
  baseType: string;
  priceAmount: number;
  priceCurrency: string;
  /** `null` when no live rate is known for `priceCurrency`. */
  priceDivine: number | null;
  account: string;
  sellerStatus?: 'online' | 'afk' | 'securable' | 'offline';
  isInstantBuyout?: boolean;
  whisper?: string;
  indexedAt: string;
  dpsDeltaPct: number;
  ehpDeltaPct: number;
  lifeDelta: number;
  esDelta: number;
  score: number;
  gainPerDiv: number;
  verdict: 'upgrade' | 'sidegrade' | 'downgrade';
  source: 'pob2_headless' | 'fallback_deterministic';
  /** Synthesized PoB2 item text for 1-click local equip / test in PoB2. */
  rawItemText?: string;
}

export interface UpgradeSniperPin {
  id: string;
  buildPath?: string;
  slot: string;
  trade2Category?: string;
  baseType: string;
  league: string;
  budgetDivine: number;
  focus: Pob2WeightFocus;
  autoScanEnabled: boolean;
  lastScannedAt?: string;
  lastTotalMatches?: number;
  tradeUrl?: string;
  seenListingIds: string[];
  candidates: SniperScoredCandidate[];
}

function sanitizeCandidate(raw: unknown): SniperScoredCandidate | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Partial<SniperScoredCandidate>;
  if (
    typeof c.id !== 'string' ||
    typeof c.itemName !== 'string' ||
    typeof c.priceCurrency !== 'string' ||
    typeof c.account !== 'string' ||
    typeof c.indexedAt !== 'string' ||
    typeof c.priceAmount !== 'number' ||
    !Number.isFinite(c.priceAmount) ||
    typeof c.score !== 'number' ||
    !Number.isFinite(c.score)
  ) {
    return null;
  }
  const finite = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : 0);
  const sellerStatus =
    c.sellerStatus === 'online' ||
    c.sellerStatus === 'afk' ||
    c.sellerStatus === 'securable' ||
    c.sellerStatus === 'offline'
      ? c.sellerStatus
      : undefined;
  const verdict: SniperScoredCandidate['verdict'] =
    c.verdict === 'upgrade' || c.verdict === 'downgrade' ? c.verdict : 'sidegrade';
  const source: SniperScoredCandidate['source'] =
    c.source === 'pob2_headless' ? 'pob2_headless' : 'fallback_deterministic';
  return {
    id: c.id,
    itemName: c.itemName,
    baseType: typeof c.baseType === 'string' ? c.baseType : '',
    priceAmount: c.priceAmount,
    priceCurrency: c.priceCurrency,
    priceDivine:
      typeof c.priceDivine === 'number' && Number.isFinite(c.priceDivine) ? c.priceDivine : null,
    account: c.account,
    sellerStatus,
    isInstantBuyout: typeof c.isInstantBuyout === 'boolean' ? c.isInstantBuyout : undefined,
    whisper: typeof c.whisper === 'string' ? c.whisper : undefined,
    indexedAt: c.indexedAt,
    dpsDeltaPct: finite(c.dpsDeltaPct),
    ehpDeltaPct: finite(c.ehpDeltaPct),
    lifeDelta: finite(c.lifeDelta),
    esDelta: finite(c.esDelta),
    score: c.score,
    gainPerDiv: finite(c.gainPerDiv),
    verdict,
    source,
    rawItemText:
      typeof c.rawItemText === 'string' && c.rawItemText.trim()
        ? c.rawItemText.slice(0, 4000)
        : undefined,
  };
}

function sanitizePins(raw: unknown): UpgradeSniperPin[] {
  if (!Array.isArray(raw)) return [];
  const out: UpgradeSniperPin[] = [];
  const seenIds = new Set<string>();
  const seenBuildSlots = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<UpgradeSniperPin>;
    if (typeof p.id !== 'string' || typeof p.slot !== 'string' || typeof p.league !== 'string') {
      continue;
    }
    const buildPath = typeof p.buildPath === 'string' && p.buildPath.trim() ? p.buildPath : undefined;
    const buildSlotKey = `${buildPath || '*'}::${p.slot}`;
    if (seenIds.has(p.id) || seenBuildSlots.has(buildSlotKey)) continue;
    seenIds.add(p.id);
    seenBuildSlots.add(buildSlotKey);

    const budget =
      typeof p.budgetDivine === 'number' && Number.isFinite(p.budgetDivine) && p.budgetDivine > 0
        ? Math.max(0.1, Math.min(1000, p.budgetDivine))
        : 2;
    const focus: Pob2WeightFocus =
      p.focus === 'dps' || p.focus === 'ehp' ? p.focus : 'balanced';
    const candidates = Array.isArray(p.candidates)
      ? p.candidates
          .map(sanitizeCandidate)
          .filter((c): c is SniperScoredCandidate => c !== null)
          .slice(0, 5)
      : [];
    out.push({
      id: p.id,
      buildPath,
      slot: p.slot,
      trade2Category: typeof p.trade2Category === 'string' ? p.trade2Category : undefined,
      baseType: typeof p.baseType === 'string' ? p.baseType : '',
      league: p.league,
      budgetDivine: budget,
      focus,
      autoScanEnabled: Boolean(p.autoScanEnabled),
      lastScannedAt: typeof p.lastScannedAt === 'string' ? p.lastScannedAt : undefined,
      lastTotalMatches:
        typeof p.lastTotalMatches === 'number' && Number.isFinite(p.lastTotalMatches)
          ? p.lastTotalMatches
          : undefined,
      tradeUrl: typeof p.tradeUrl === 'string' ? p.tradeUrl : undefined,
      seenListingIds: Array.isArray(p.seenListingIds)
        ? p.seenListingIds.filter((s): s is string => typeof s === 'string').slice(-60)
        : [],
      candidates,
    });
    if (out.length >= MAX_SNIPER_PINS) break;
  }
  return out;
}

export function loadSniperPins(): UpgradeSniperPin[] {
  try {
    const raw = localStorage.getItem(LS_SNIPER_PINS);
    if (!raw) return [];
    return sanitizePins(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveSniperPins(pins: readonly UpgradeSniperPin[]): UpgradeSniperPin[] {
  const clean = sanitizePins(pins);
  try {
    localStorage.setItem(LS_SNIPER_PINS, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
  try {
    window.dispatchEvent(new CustomEvent(SNIPER_EVENT, { detail: clean }));
  } catch {
    // ignore
  }
  return clean;
}

export function subscribeSniperPins(handler: (pins: UpgradeSniperPin[]) => void): () => void {
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<UpgradeSniperPin[]>).detail;
    handler(detail ? sanitizePins(detail) : loadSniperPins());
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === LS_SNIPER_PINS) {
      handler(loadSniperPins());
    }
  };
  window.addEventListener(SNIPER_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SNIPER_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

export function loadSniperUnreadCount(): number {
  try {
    const n = Number(localStorage.getItem(LS_SNIPER_UNREAD) || '0');
    return Number.isFinite(n) && n > 0 ? Math.min(99, Math.floor(n)) : 0;
  } catch {
    return 0;
  }
}

export function setSniperUnreadCount(count: number): number {
  const safe = Number.isFinite(count) && count > 0 ? Math.min(99, Math.floor(count)) : 0;
  try {
    localStorage.setItem(LS_SNIPER_UNREAD, String(safe));
  } catch {
    // ignore
  }
  try {
    window.dispatchEvent(new CustomEvent(SNIPER_UNREAD_EVENT, { detail: safe }));
  } catch {
    // ignore
  }
  return safe;
}

export function incrementSniperUnreadCount(delta = 1): number {
  return setSniperUnreadCount(loadSniperUnreadCount() + Math.max(0, delta));
}

export function subscribeSniperUnreadCount(handler: (count: number) => void): () => void {
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<number>).detail;
    handler(typeof detail === 'number' ? detail : loadSniperUnreadCount());
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === LS_SNIPER_UNREAD) {
      handler(loadSniperUnreadCount());
    }
  };
  window.addEventListener(SNIPER_UNREAD_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SNIPER_UNREAD_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

function sanitizeAlertConfig(raw: unknown): SniperAlertConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SNIPER_ALERT_CONFIG };
  const r = raw as Partial<SniperAlertConfig>;
  const clampPct = (v: unknown, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(200, Number(v.toFixed(1)))) : fb;
  const maxPrice =
    typeof r.maxPriceDivine === 'number' && Number.isFinite(r.maxPriceDivine)
      ? Math.max(0, Math.min(1000, Number(r.maxPriceDivine.toFixed(2))))
      : DEFAULT_SNIPER_ALERT_CONFIG.maxPriceDivine;
  return {
    minDpsGainPct: clampPct(r.minDpsGainPct, DEFAULT_SNIPER_ALERT_CONFIG.minDpsGainPct),
    minEhpGainPct: clampPct(r.minEhpGainPct, DEFAULT_SNIPER_ALERT_CONFIG.minEhpGainPct),
    maxPriceDivine: maxPrice,
    soundEnabled:
      typeof r.soundEnabled === 'boolean' ? r.soundEnabled : DEFAULT_SNIPER_ALERT_CONFIG.soundEnabled,
  };
}

export function loadSniperAlertConfig(): SniperAlertConfig {
  try {
    const raw = localStorage.getItem(LS_SNIPER_ALERTS);
    if (!raw) return { ...DEFAULT_SNIPER_ALERT_CONFIG };
    return sanitizeAlertConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SNIPER_ALERT_CONFIG };
  }
}

export function saveSniperAlertConfig(cfg: Partial<SniperAlertConfig>): SniperAlertConfig {
  const clean = sanitizeAlertConfig({ ...loadSniperAlertConfig(), ...cfg });
  try {
    localStorage.setItem(LS_SNIPER_ALERTS, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
  try {
    window.dispatchEvent(new CustomEvent(SNIPER_ALERTS_EVENT, { detail: clean }));
  } catch {
    // ignore
  }
  return clean;
}

export function subscribeSniperAlertConfig(handler: (cfg: SniperAlertConfig) => void): () => void {
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<SniperAlertConfig>).detail;
    handler(detail ? sanitizeAlertConfig(detail) : loadSniperAlertConfig());
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === LS_SNIPER_ALERTS) {
      handler(loadSniperAlertConfig());
    }
  };
  window.addEventListener(SNIPER_ALERTS_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SNIPER_ALERTS_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

export function matchesSniperAlertThreshold(
  candidate: SniperScoredCandidate,
  pinBudgetDivine: number,
  cfg: SniperAlertConfig
): boolean {
  if (candidate.verdict !== 'upgrade') return false;
  const priceCap = cfg.maxPriceDivine > 0 ? cfg.maxPriceDivine : pinBudgetDivine;
  if (candidate.priceDivine !== null && priceCap > 0 && candidate.priceDivine > priceCap) {
    return false;
  }
  const hasDpsRule = cfg.minDpsGainPct > 0;
  const hasEhpRule = cfg.minEhpGainPct > 0;
  if (!hasDpsRule && !hasEhpRule) return candidate.score >= 4.0;
  const dpsHit = hasDpsRule && candidate.dpsDeltaPct >= cfg.minDpsGainPct;
  const ehpHit = hasEhpRule && candidate.ehpDeltaPct >= cfg.minEhpGainPct;
  // Deterministic fallback when PoB2 headless deltas are both 0
  if (candidate.source === 'fallback_deterministic' && candidate.dpsDeltaPct === 0 && candidate.ehpDeltaPct === 0) {
    return candidate.score >= Math.max(4.0, Math.min(cfg.minDpsGainPct, cfg.minEhpGainPct) * 2);
  }
  return dpsHit || ehpHit;
}
