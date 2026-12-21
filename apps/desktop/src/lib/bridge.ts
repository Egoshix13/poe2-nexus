import {
  BRAND,
  DEFAULT_SETTINGS,
  buildAlvaOverview,
  computeFactionPoint,
  diffCastleSnapshots,
  extractItemHistory,
  resolveCatalogItem,
  type AlertNotification,
  type AlvaItemHistoryPoint,
  type AlvaOverviewPayload,
  type AppSettings,
  type CastleEvent,
  type CastleHistoryFrame,
  type CastlesSnapshot,
  type CompactSkillTree,
  type CompactTreeClass,
  type CompactTreeNode,
  type CoWLeague,
  type HourlyAlvaBatch,
  type LocalBuildSummary,
  type LocalFilterSummary,
  type Locale,
  type OAuthStatus,
  type Poe2NewsPayload,
  type PoeCharacterSummary,
  type PoeCloudItemFilter,
  type PoeTradeLeague,
  type PriceAlert,
  type RawAlvaHourlyResponse,
  type Trade2PriceCheckResult,
  type Trade2StatEntry,
  type WatchedCastle,
  type WorkerCastlesHistoryResponse,
} from '@poe2-nexus/shared';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

// Browser-dev fallback persistence keys
const LS_SETTINGS = 'poe2nexus:settings';
const LS_WATCHES = 'poe2nexus:watches';
const LS_PRICE_ALERTS = 'poe2nexus:price_alerts';
const LS_ALERT_FEED = 'poe2nexus:alert_feed';
const LS_CASTLE_FRAMES_PREFIX = 'poe2nexus:frames:';
const LS_ALVA_RATES = 'poe2nexus:alva_rates_v1';
const ALVA_RATES_EVENT = 'nexus:alva-rates-changed';

export type DesktopAppSettings = AppSettings & {
  minimizeToTray?: boolean;
  priceCheckOnlyInGame?: boolean;
};

export interface SharedAlvaRatesSnapshot {
  league: string;
  coreRates: AlvaOverviewPayload['coreRates'];
  updatedAt: string;
  updatedAtMs: number;
}

export function saveSharedAlvaRates(
  league: string,
  coreRates: AlvaOverviewPayload['coreRates']
): void {
  const nowMs = Date.now();
  const payload: SharedAlvaRatesSnapshot = {
    league,
    coreRates,
    updatedAt: new Date(nowMs).toISOString(),
    updatedAtMs: nowMs,
  };
  writeLS(LS_ALVA_RATES, payload);
  try {
    window.dispatchEvent(new CustomEvent(ALVA_RATES_EVENT, { detail: payload }));
  } catch {
    // ignore
  }
}

export function loadSharedAlvaRates(leagueFilter?: string): SharedAlvaRatesSnapshot | null {
  const raw = readLS<Partial<SharedAlvaRatesSnapshot> | null>(LS_ALVA_RATES, null);
  if (
    !raw ||
    typeof raw.league !== 'string' ||
    !raw.coreRates ||
    typeof raw.coreRates.exaltedPerDivine !== 'number'
  ) {
    return null;
  }
  if (leagueFilter && raw.league !== leagueFilter) return null;
  const updatedAt =
    typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString();
  const parsedMs =
    typeof raw.updatedAtMs === 'number' && Number.isFinite(raw.updatedAtMs)
      ? raw.updatedAtMs
      : Date.parse(updatedAt);
  return {
    league: raw.league,
    coreRates: raw.coreRates,
    updatedAt,
    updatedAtMs: Number.isFinite(parsedMs) ? parsedMs : Date.now(),
  };
}

export function subscribeSharedAlvaRates(
  handler: (snap: SharedAlvaRatesSnapshot) => void
): () => void {
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<SharedAlvaRatesSnapshot>).detail;
    if (detail?.coreRates) handler(detail);
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === LS_ALVA_RATES) {
      const snap = loadSharedAlvaRates();
      if (snap) handler(snap);
    }
  };
  window.addEventListener(ALVA_RATES_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(ALVA_RATES_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

// In-memory cache of loaded Alva batches for instant item history charts in direct mode
const directAlvaBatchesCache = new Map<string, HourlyAlvaBatch[]>();

function readLS<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeLS(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore storage quota
  }
}

function detectDefaultLocale(): Locale {
  try {
    const lang = (navigator.language || 'en').toLowerCase();
    return lang.startsWith('fr') ? 'fr' : 'en';
  } catch {
    return 'en';
  }
}

export function mergeSettings(
  partial: Partial<DesktopAppSettings> | null | undefined,
  base?: DesktopAppSettings
): DesktopAppSettings {
  const baseDefaults: DesktopAppSettings = base ?? {
    ...DEFAULT_SETTINGS,
    locale: detectDefaultLocale(),
    minimizeToTray: true,
    priceCheckOnlyInGame: true,
  };
  if (!partial || typeof partial !== 'object') {
    return {
      ...baseDefaults,
      hotkeys: { ...baseDefaults.hotkeys },
      hud: { ...baseDefaults.hud },
    };
  }
  const rawHotkeys: Partial<DesktopAppSettings['hotkeys']> =
    partial.hotkeys && typeof partial.hotkeys === 'object' ? partial.hotkeys : {};
  const rawHud: Partial<DesktopAppSettings['hud']> =
    partial.hud && typeof partial.hud === 'object' ? partial.hud : {};
  const safeOpacity =
    typeof rawHud.opacity === 'number' && Number.isFinite(rawHud.opacity)
      ? Math.max(0.4, Math.min(1, rawHud.opacity))
      : baseDefaults.hud.opacity;
  const safeBudget =
    typeof partial.upgradeBudgetDivine === 'number' &&
    Number.isFinite(partial.upgradeBudgetDivine) &&
    partial.upgradeBudgetDivine > 0
      ? Math.max(0.1, Math.min(1000, partial.upgradeBudgetDivine))
      : baseDefaults.upgradeBudgetDivine;

  return {
    ...baseDefaults,
    ...partial,
    locale: partial.locale === 'fr' || partial.locale === 'en' ? partial.locale : baseDefaults.locale,
    workerUrl: typeof partial.workerUrl === 'string' ? partial.workerUrl : baseDefaults.workerUrl,
    poe2DocsPath:
      typeof partial.poe2DocsPath === 'string' ? partial.poe2DocsPath : baseDefaults.poe2DocsPath,
    clientLogPath:
      typeof partial.clientLogPath === 'string'
        ? partial.clientLogPath
        : baseDefaults.clientLogPath,
    oauthClientId:
      typeof partial.oauthClientId === 'string'
        ? partial.oauthClientId
        : baseDefaults.oauthClientId,
    oauthRedirectPort:
      typeof partial.oauthRedirectPort === 'number' && Number.isFinite(partial.oauthRedirectPort)
        ? partial.oauthRedirectPort
        : baseDefaults.oauthRedirectPort,
    upgradeBudgetDivine: safeBudget,
    minimizeToTray:
      typeof partial.minimizeToTray === 'boolean'
        ? partial.minimizeToTray
        : baseDefaults.minimizeToTray ?? true,
    priceCheckOnlyInGame:
      typeof partial.priceCheckOnlyInGame === 'boolean'
        ? partial.priceCheckOnlyInGame
        : baseDefaults.priceCheckOnlyInGame ?? true,
    hotkeys: { ...baseDefaults.hotkeys, ...rawHotkeys },
    hud: { ...baseDefaults.hud, ...rawHud, opacity: safeOpacity },
  };
}

export async function loadSettings(): Promise<DesktopAppSettings> {
  if (isTauriRuntime()) {
    const res = await invoke<Partial<DesktopAppSettings> | null>('load_settings');
    return mergeSettings(res);
  }
  const saved = readLS<Partial<DesktopAppSettings>>(LS_SETTINGS, {});
  return mergeSettings(saved);
}

export async function saveSettings(settings: DesktopAppSettings): Promise<string[]> {
  const clean = mergeSettings(settings);
  if (isTauriRuntime()) {
    const warnings = await invoke<string[] | null>('save_settings', { settings: clean });
    return Array.isArray(warnings) ? warnings : [];
  }
  writeLS(LS_SETTINGS, clean);
  window.dispatchEvent(new CustomEvent('nexus://settings-updated', { detail: clean }));
  return [];
}

export async function fetchCastlesLatest(
  league: CoWLeague,
  workerUrl: string
): Promise<CastlesSnapshot> {
  if (isTauriRuntime()) {
    return await invoke<CastlesSnapshot>('get_castles_latest', {
      league,
      workerUrl,
    });
  }

  // Browser dev mode: try Worker first, then Vite /ggg-cdn proxy
  const trimmed = workerUrl.trim().replace(/\/+$/, '');
  if (trimmed) {
    try {
      const r = await fetch(`${trimmed}/api/castles/latest?league=${encodeURIComponent(league)}`);
      if (r.ok) {
        const snap = (await r.json()) as CastlesSnapshot;
        recordBrowserFrame(league, snap);
        return { ...snap, source: 'worker' };
      }
    } catch {
      // fallback to direct proxy
    }
  }

  const r = await fetch(`/ggg-cdn/api/endgame-castles/${encodeURIComponent(league)}`);
  if (!r.ok) throw new Error(`HTTP ${r.status} fetching castles`);
  const raw = (await r.json()) as { data: CastlesSnapshot['data']; meta: CastlesSnapshot['meta'] };
  const snap: CastlesSnapshot = {
    league,
    data: raw.data || [],
    meta: raw.meta || { last_update: new Date().toISOString() },
    fetchedAt: new Date().toISOString(),
    source: 'direct',
  };
  recordBrowserFrame(league, snap);
  return snap;
}

function recordBrowserFrame(league: CoWLeague, snap: CastlesSnapshot): void {
  const key = `${LS_CASTLE_FRAMES_PREFIX}${league}`;
  const stored = readLS<{ frames: CastleHistoryFrame[]; events: CastleEvent[] }>(key, {
    frames: [],
    events: [],
  });
  const last = stored.frames[stored.frames.length - 1];
  const capturedAt = snap.meta?.last_update || new Date().toISOString();
  if (!last || last.capturedAt !== capturedAt) {
    if (last) {
      const newEvents = diffCastleSnapshots(league, last.data, snap.data, capturedAt);
      stored.events = [...newEvents, ...stored.events].slice(0, 200);
    }
    stored.frames.push({ capturedAt, data: snap.data });
    if (stored.frames.length > 48) {
      stored.frames = stored.frames.slice(stored.frames.length - 48);
    }
    writeLS(key, stored);
  }
}

export async function fetchCastlesHistory(
  league: CoWLeague,
  hours: number,
  workerUrl: string
): Promise<WorkerCastlesHistoryResponse> {
  if (isTauriRuntime()) {
    return await invoke<WorkerCastlesHistoryResponse>('get_castles_history', {
      league,
      hours,
      workerUrl,
    });
  }

  const trimmed = workerUrl.trim().replace(/\/+$/, '');
  if (trimmed) {
    try {
      const r = await fetch(
        `${trimmed}/api/castles/history?league=${encodeURIComponent(league)}&hours=${hours}`
      );
      if (r.ok) {
        const res = (await r.json()) as WorkerCastlesHistoryResponse;
        if (res.frames && res.frames.length > 0) return res;
      }
    } catch {
      // fallback local
    }
  }

  const stored = readLS<{ frames: CastleHistoryFrame[]; events: CastleEvent[] }>(
    `${LS_CASTLE_FRAMES_PREFIX}${league}`,
    { frames: [], events: [] }
  );
  return {
    league,
    frames: stored.frames,
    events: stored.events,
    factionTimeline: stored.frames.map((f) => computeFactionPoint(f.data, f.capturedAt)),
  };
}

function enrichAlvaOverview(overview: AlvaOverviewPayload, source: 'worker' | 'direct' | 'cache'): AlvaOverviewPayload {
  return {
    ...overview,
    items: (overview.items || []).map((item) => {
      const meta = resolveCatalogItem(item.itemId);
      return {
        ...item,
        name: meta.name,
        nameFr: meta.nameFr,
        category: meta.category,
        icon: meta.icon,
      };
    }),
    source,
  };
}

export async function fetchAlvaOverview(
  league: string,
  hours: number,
  workerUrl: string
): Promise<AlvaOverviewPayload> {
  if (isTauriRuntime()) {
    const res = await invoke<
      | { mode: 'worker_overview'; overview: AlvaOverviewPayload }
      | { mode: 'native_overview'; overview: AlvaOverviewPayload }
    >('get_alva_data', { league, hours, workerUrl });

    if (res.mode === 'worker_overview') {
      return enrichAlvaOverview(res.overview, 'worker');
    }
    return enrichAlvaOverview(res.overview, 'direct');
  }

  // Browser dev mode: try worker first, then fetch latest N completed hours via Vite proxy
  const trimmed = workerUrl.trim().replace(/\/+$/, '');
  if (trimmed) {
    try {
      const r = await fetch(
        `${trimmed}/api/alva/overview?league=${encodeURIComponent(league)}&hours=${hours}`
      );
      if (r.ok) {
        const data = (await r.json()) as AlvaOverviewPayload;
        return enrichAlvaOverview(data, 'worker');
      }
    } catch {
      // fallback direct
    }
  }

  const nowSec = Math.floor(Date.now() / 1000) - 3900;
  const latestHour = nowSec - (nowSec % 3600);
  const clamped = Math.max(1, Math.min(24, hours));
  const hourList: number[] = [];
  for (let i = clamped - 1; i >= 0; i--) {
    hourList.push(latestHour - i * 3600);
  }

  const batches: HourlyAlvaBatch[] = [];
  // Fetch in small parallel waves of 4
  for (let i = 0; i < hourList.length; i += 4) {
    const wave = hourList.slice(i, i + 4);
    const results = await Promise.all(
      wave.map(async (h) => {
        try {
          const r = await fetch(`/ggg-cdn/api/currency-exchange/poe2/${h}`);
          if (!r.ok) return null;
          const raw = (await r.json()) as RawAlvaHourlyResponse;
          return {
            hourTs: h,
            markets: (raw.markets || []).filter((m) => m.league === league),
          };
        } catch {
          return null;
        }
      })
    );
    for (const item of results) {
      if (item && item.markets.length > 0) batches.push(item);
    }
  }

  directAlvaBatchesCache.set(league, batches);
  return buildAlvaOverview(league, batches, 'direct', resolveCatalogItem);
}

export async function fetchAlvaItemHistory(
  league: string,
  itemId: string,
  hours: number,
  workerUrl: string
): Promise<AlvaItemHistoryPoint[]> {
  if (isTauriRuntime()) {
    const nativeRes = await invoke<{ points: AlvaItemHistoryPoint[] } | null>(
      'get_alva_worker_history',
      { league, itemId, hours, workerUrl }
    );
    if (nativeRes?.points?.length) {
      return nativeRes.points;
    }
    return [];
  } else if (workerUrl.trim()) {
    try {
      const trimmed = workerUrl.trim().replace(/\/+$/, '');
      const r = await fetch(
        `${trimmed}/api/alva/history?league=${encodeURIComponent(league)}&itemId=${encodeURIComponent(itemId)}&hours=${hours}`
      );
      if (r.ok) {
        const json = (await r.json()) as { points: AlvaItemHistoryPoint[] };
        if (json.points?.length) return json.points;
      }
    } catch {
      // fallback to local batches
    }
  }

  const batches = directAlvaBatchesCache.get(league) || [];
  return extractItemHistory(league, itemId, batches);
}

export async function testWorkerConnection(workerUrl: string): Promise<{ ok: boolean; detail: string }> {
  if (isTauriRuntime()) {
    try {
      const res = await invoke<{ status: string; version: string }>('test_worker_connection', {
        workerUrl,
      });
      return { ok: true, detail: `v${res.version} (${res.status})` };
    } catch (err) {
      return { ok: false, detail: String(err) };
    }
  }
  try {
    const trimmed = workerUrl.trim().replace(/\/+$/, '');
    const r = await fetch(`${trimmed}/api/health`);
    if (!r.ok) return { ok: false, detail: `HTTP ${r.status}` };
    const j = (await r.json()) as { status: string; version: string };
    return { ok: true, detail: `v${j.version} (${j.status})` };
  } catch (err) {
    return { ok: false, detail: String(err) };
  }
}

export async function listWatchedCastles(): Promise<WatchedCastle[]> {
  if (isTauriRuntime()) return await invoke<WatchedCastle[]>('list_watched_castles');
  return readLS<WatchedCastle[]>(LS_WATCHES, []);
}

export async function saveWatchedCastle(watch: WatchedCastle): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('save_watched_castle', { watch });
    return;
  }
  const all = readLS<WatchedCastle[]>(LS_WATCHES, []).filter((w) => w.id !== watch.id);
  writeLS(LS_WATCHES, [watch, ...all]);
}

export async function removeWatchedCastle(id: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('remove_watched_castle', { id });
    return;
  }
  const all = readLS<WatchedCastle[]>(LS_WATCHES, []).filter((w) => w.id !== id);
  writeLS(LS_WATCHES, all);
}

export async function listPriceAlerts(): Promise<PriceAlert[]> {
  if (isTauriRuntime()) return await invoke<PriceAlert[]>('list_price_alerts');
  return readLS<PriceAlert[]>(LS_PRICE_ALERTS, []);
}

export async function savePriceAlert(alert: PriceAlert): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('save_price_alert', { alert });
    return;
  }
  const all = readLS<PriceAlert[]>(LS_PRICE_ALERTS, []).filter((a) => a.id !== alert.id);
  writeLS(LS_PRICE_ALERTS, [alert, ...all]);
}

export async function removePriceAlert(id: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('remove_price_alert', { id });
    return;
  }
  const all = readLS<PriceAlert[]>(LS_PRICE_ALERTS, []).filter((a) => a.id !== id);
  writeLS(LS_PRICE_ALERTS, all);
}

export async function listAlertFeed(): Promise<AlertNotification[]> {
  if (isTauriRuntime()) return await invoke<AlertNotification[]>('list_alert_feed');
  return readLS<AlertNotification[]>(LS_ALERT_FEED, []);
}

export async function pushAlertNotification(
  notification: AlertNotification,
  showToast: boolean
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('push_alert_notification', { notification, showToast });
    return;
  }
  const all = readLS<AlertNotification[]>(LS_ALERT_FEED, []).filter((n) => n.id !== notification.id);
  writeLS(LS_ALERT_FEED, [notification, ...all].slice(0, 120));
}

export async function clearAlertFeed(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('clear_alerts');
    return;
  }
  writeLS(LS_ALERT_FEED, []);
}

export async function showOverlay(tab?: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('show_overlay', { tab: tab ?? null });
  }
}

export async function hideOverlay(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('hide_overlay');
  }
}

export async function saveHudPosition(x: number, y: number): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('save_hud_position', { x, y });
    return;
  }
  const saved = readLS<Partial<DesktopAppSettings>>(LS_SETTINGS, {});
  const base = mergeSettings(saved);
  const merged = mergeSettings({ hud: { ...base.hud, x, y } }, base);
  writeLS(LS_SETTINGS, merged);
  window.dispatchEvent(new CustomEvent('nexus://settings-updated', { detail: merged }));
}

export async function hideToastWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('hide_toast_window');
  }
}

export async function focusMainWindow(tab?: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('focus_main_window', { tab: tab ?? null });
    return;
  }
  if (tab) {
    window.dispatchEvent(new CustomEvent('nexus://main-tab', { detail: tab }));
  }
}

export async function startDraggingCurrentWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await getCurrentWindow().startDragging();
  }
}

export async function minimizeCurrentWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await getCurrentWindow().minimize();
  }
}

export async function toggleMaximizeCurrentWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await getCurrentWindow().toggleMaximize();
  }
}

export async function closeCurrentWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await getCurrentWindow().close();
  }
}

export async function subscribeTauriEvent<T>(
  eventName: string,
  handler: (payload: T) => void
): Promise<UnlistenFn> {
  if (isTauriRuntime()) {
    return await listen<T>(eventName, (ev) => handler(ev.payload));
  }
  const listener = (e: Event) => handler((e as CustomEvent<T>).detail);
  window.addEventListener(eventName, listener);
  return () => window.removeEventListener(eventName, listener);
}

// ============================================================
// V2 Bridge: Build Planner, Official Skill Tree, Loot Filters,
// Price Check, Client.txt Session, GGG OAuth 2.1 PKCE
// ============================================================

const LS_BUILDS = 'poe2nexus:v2:builds';
const LS_FILTERS = 'poe2nexus:v2:filters';
let browserTreeCache: CompactSkillTree | null = null;

export interface DetectedPoe2Paths {
  poe2DocsDir: string;
  docsExists: boolean;
  buildPlannerDir: string;
  clientLogPath?: string | null;
}

export interface ClientLogTailPayload {
  path: string;
  found: boolean;
  changed?: boolean;
  sizeBytes: number;
  modifiedAt?: string | null;
  tailText: string;
}

export interface SessionTrackerPrefs {
  resetAtIso: string | null;
  scope: 'current' | 'all';
}

export interface Poe2GameStatusPayload {
  running: boolean;
  closedAt: string | null;
  changedAt: string | null;
  seq: number;
}

export interface ClientLogLinesPayload {
  path: string;
  lines: string[];
  reset: boolean;
  sizeBytes: number;
}

export interface OverlayVisibilityPayload {
  label: string;
  visible: boolean;
}

export function subscribeClientLogLines(
  handler: (payload: ClientLogLinesPayload) => void
): Promise<UnlistenFn> {
  return subscribeTauriEvent<ClientLogLinesPayload>('nexus://client-log-lines', handler);
}

export function subscribeOverlayVisibility(
  handler: (payload: OverlayVisibilityPayload) => void
): Promise<UnlistenFn> {
  return subscribeTauriEvent<OverlayVisibilityPayload>('nexus://overlay-visibility', handler);
}

const LS_SESSION_PREFS = 'poe2nexus:session_prefs_v1';

function buildBrowserPreviewClientLog(): string {
  const now = Date.now();
  const fmt = (offsetSec: number) => {
    const d = new Date(now + offsetSec * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };
  return [
    `${fmt(-1820)} 100000 2caa05ff [DEBUG Client 23512] Generating level 65 area "HideoutBlankJungle" with seed 1`,
    `${fmt(-1819)} 100001 775ae813 [INFO Client 23512] [SCENE] Set Source [Jungle Clearing Hideout]`,
    `${fmt(-1740)} 100080 2caa05ff [DEBUG Client 23512] Generating level 79 area "MapUberBoss_Delirium" with seed 3970059997`,
    `${fmt(-1738)} 100082 4cba6a99 [INFO Client 23512] [LOADING SCREEN] (Uber Boss: Delirium) Duration = 2.41 seconds`,
    `${fmt(-1510)} 100310 2caa05ff [DEBUG Client 23512] Generating level 65 area "HideoutBlankJungle" with seed 1`,
    `${fmt(-1509)} 100311 775ae813 [INFO Client 23512] [SCENE] Set Source [Jungle Clearing Hideout]`,
    `${fmt(-1450)} 100370 2caa05ff [DEBUG Client 23512] Generating level 80 area "MapAcademy" with seed 3924886919`,
    `${fmt(-1449)} 100371 775ae813 [INFO Client 23512] [SCENE] Set Source [Academy]`,
    `${fmt(-1280)} 100540 3ef23181 [INFO Client 23512] : EGOsHIX has been slain.`,
    `${fmt(-1260)} 100560 2caa05ff [DEBUG Client 23512] Generating level 65 area "HideoutBlankJungle" with seed 1`,
    `${fmt(-1259)} 100561 775ae813 [INFO Client 23512] [SCENE] Set Source [Jungle Clearing Hideout]`,
    `${fmt(-1235)} 100585 2caa05ff [DEBUG Client 23512] Generating level 80 area "MapAcademy" with seed 3924886919`,
    `${fmt(-1234)} 100586 775ae813 [INFO Client 23512] [SCENE] Set Source [Academy]`,
    `${fmt(-1115)} 100705 2caa05ff [DEBUG Client 23512] Generating level 65 area "HideoutBlankJungle" with seed 1`,
    `${fmt(-1114)} 100706 775ae813 [INFO Client 23512] [SCENE] Set Source [Jungle Clearing Hideout]`,
    `${fmt(-1040)} 100780 2caa05ff [DEBUG Client 23512] Generating level 79 area "MapSinterRift" with seed 2027943069`,
    `${fmt(-1039)} 100781 775ae813 [INFO Client 23512] [SCENE] Set Source [Sinter Rift]`,
    `${fmt(-890)} 100930 3ef23181 [INFO Client 23512] : EGOsHIX (Master at Arms) is now level 89`,
    `${fmt(-780)} 101040 2caa05ff [DEBUG Client 23512] Generating level 65 area "HideoutBlankJungle" with seed 1`,
    `${fmt(-779)} 101041 775ae813 [INFO Client 23512] [SCENE] Set Source [Jungle Clearing Hideout]`,
    `${fmt(-710)} 101110 2caa05ff [DEBUG Client 23512] Generating level 79 area "MapPort" with seed 4005247536`,
    `${fmt(-709)} 101111 775ae813 [INFO Client 23512] [SCENE] Set Source [Port]`,
    `${fmt(-460)} 101360 2caa05ff [DEBUG Client 23512] Generating level 65 area "HideoutBlankJungle" with seed 1`,
    `${fmt(-459)} 101361 775ae813 [INFO Client 23512] [SCENE] Set Source [Jungle Clearing Hideout]`,
    `${fmt(-165)} 101655 2caa05ff [DEBUG Client 23512] Generating level 79 area "MapFrozenFalls" with seed 2795429318`,
    `${fmt(-164)} 101656 775ae813 [INFO Client 23512] [SCENE] Set Source [Frozen Falls]`,
    `${fmt(-161)} 101659 4cba6a99 [INFO Client 23512] [LOADING SCREEN] (Frozen Falls) Duration = 2.84 seconds`,
    `${fmt(-95)} 101725 3ef23181 [INFO Client 23512] @From ExileBuyer: Hi, I would like to buy your Waxed Jacket listed for 4 divine in Conquerors of Wraeclast (stash tab "Sell 4D"; position: left 5, top 8)`,
  ].join('\n');
}

export async function detectPoe2Paths(
  docsOverride: string,
  logOverride: string
): Promise<DetectedPoe2Paths> {
  if (isTauriRuntime()) {
    return await invoke<DetectedPoe2Paths>('detect_poe2_paths', {
      docsOverride,
      logOverride,
    });
  }
  return {
    poe2DocsDir: docsOverride || 'Documents/My Games/Path of Exile 2 (Browser Preview)',
    docsExists: false,
    buildPlannerDir: 'Documents/My Games/Path of Exile 2/BuildPlanner',
    clientLogPath: logOverride || null,
  };
}

export async function listLocalBuilds(docsOverride: string): Promise<LocalBuildSummary[]> {
  if (isTauriRuntime()) {
    return await invoke<LocalBuildSummary[]>('list_local_builds', { docsOverride });
  }
  const map = readLS<Record<string, { content: string; modifiedAt: string }>>(LS_BUILDS, {});
  return Object.entries(map).map(([fileName, entry]) => {
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(entry.content) as Record<string, unknown>;
    } catch {
      // ignore
    }
    return {
      fileName,
      name: String(parsed.name || fileName.replace(/\.build$/i, '')),
      author: typeof parsed.author === 'string' ? parsed.author : undefined,
      ascendancy: typeof parsed.ascendancy === 'string' ? parsed.ascendancy : undefined,
      passiveCount: Array.isArray(parsed.passives) ? parsed.passives.length : 0,
      skillCount: Array.isArray(parsed.skills) ? parsed.skills.length : 0,
      slotCount: Array.isArray(parsed.inventory_slots) ? parsed.inventory_slots.length : 0,
      modifiedAt: entry.modifiedAt,
      sizeBytes: entry.content.length,
    };
  });
}

export async function readLocalBuild(docsOverride: string, fileName: string): Promise<string> {
  if (isTauriRuntime()) {
    return await invoke<string>('read_local_build', { docsOverride, fileName });
  }
  const map = readLS<Record<string, { content: string; modifiedAt: string }>>(LS_BUILDS, {});
  if (!map[fileName]) throw new Error(`Build not found: ${fileName}`);
  return map[fileName].content;
}

export async function saveLocalBuild(
  docsOverride: string,
  fileName: string,
  jsonContent: string
): Promise<string> {
  if (isTauriRuntime()) {
    return await invoke<string>('save_local_build', { docsOverride, fileName, jsonContent });
  }
  const map = readLS<Record<string, { content: string; modifiedAt: string }>>(LS_BUILDS, {});
  map[fileName] = { content: jsonContent, modifiedAt: new Date().toISOString() };
  writeLS(LS_BUILDS, map);
  return `browser-preview://${fileName}`;
}

export async function deleteLocalBuild(docsOverride: string, fileName: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('delete_local_build', { docsOverride, fileName });
    return;
  }
  const map = readLS<Record<string, { content: string; modifiedAt: string }>>(LS_BUILDS, {});
  delete map[fileName];
  writeLS(LS_BUILDS, map);
}

export async function fetchPoe2SkillTree(forceRefresh = false): Promise<CompactSkillTree> {
  if (isTauriRuntime()) {
    return await invoke<CompactSkillTree>('get_poe2_skilltree', { forceRefresh });
  }
  if (!forceRefresh && browserTreeCache) return browserTreeCache;
  const resp = await fetch('/github-tree/data.json');
  if (!resp.ok) throw new Error(`Skill tree HTTP ${resp.status}`);
  const raw = (await resp.json()) as {
    min_x?: number;
    min_y?: number;
    max_x?: number;
    max_y?: number;
    classes?: Array<{
      name?: string;
      base_str?: number;
      base_dex?: number;
      base_int?: number;
      ascendancies?: Array<{ id?: string; name?: string | null; flavourText?: string }>;
    }>;
    nodes?: Record<string, Record<string, unknown>>;
  };

  const classes: CompactTreeClass[] = (raw.classes || []).map((c, idx) => ({
    index: idx,
    name: c.name || `Class ${idx}`,
    baseStr: c.base_str ?? 7,
    baseDex: c.base_dex ?? 7,
    baseInt: c.base_int ?? 7,
    ascendancies: (c.ascendancies || [])
      .filter((a) => Boolean(a.name))
      .map((a) => ({
        id: a.id || String(a.name),
        name: String(a.name),
        flavourText: a.flavourText,
      })),
  }));

  const nodes: CompactTreeNode[] = [];
  for (const [skill, n] of Object.entries(raw.nodes || {})) {
    if (typeof n.x !== 'number' || typeof n.y !== 'number') continue;
    const csi = Array.isArray(n.classStartIndex)
      ? (n.classStartIndex as number[])
      : undefined;
    const kind: CompactTreeNode['kind'] =
      csi && csi.length > 0
        ? 'classStart'
        : n.isAscendancyStart
          ? 'ascStart'
          : n.isKeystone
            ? 'keystone'
            : n.isNotable
              ? 'notable'
              : n.isJewelSocket
                ? 'jewel'
                : 'normal';
    const uc = n.unlockConstraint as { ascendancy?: string } | undefined;
    nodes.push({
      skill,
      id: typeof n.id === 'string' ? n.id : skill,
      name: typeof n.name === 'string' ? n.name : skill,
      kind,
      x: Math.round(n.x),
      y: Math.round(n.y),
      stats: Array.isArray(n.stats) ? (n.stats as string[]) : [],
      out: n.hideConnection
        ? []
        : Array.isArray(n.out)
          ? (n.out as Array<string | number>).map(String)
          : [],
      ascendancyId:
        typeof n.ascendancyId === 'string'
          ? n.ascendancyId
          : typeof uc?.ascendancy === 'string'
            ? uc.ascendancy
            : undefined,
      classStartIndices: csi && csi.length > 0 ? csi : undefined,
      str: typeof n.grantedStrength === 'number' && n.grantedStrength ? n.grantedStrength : undefined,
      dex: typeof n.grantedDexterity === 'number' && n.grantedDexterity ? n.grantedDexterity : undefined,
      int: typeof n.grantedIntelligence === 'number' && n.grantedIntelligence ? n.grantedIntelligence : undefined,
    });
  }

  browserTreeCache = {
    version: 'poe2-1.0',
    bounds: {
      minX: Math.round(raw.min_x ?? -22000),
      minY: Math.round(raw.min_y ?? -18000),
      maxX: Math.round(raw.max_x ?? 22000),
      maxY: Math.round(raw.max_y ?? 20000),
    },
    classes,
    nodes,
  };
  return browserTreeCache;
}

export async function listLocalFilters(docsOverride: string): Promise<LocalFilterSummary[]> {
  if (isTauriRuntime()) {
    return await invoke<LocalFilterSummary[]>('list_local_filters', { docsOverride });
  }
  const map = readLS<Record<string, { content: string; modifiedAt: string }>>(LS_FILTERS, {});
  return Object.entries(map).map(([fileName, entry]) => ({
    fileName,
    sizeBytes: entry.content.length,
    modifiedAt: entry.modifiedAt,
    ruleCount: (entry.content.match(/^(Show|Hide|Minimal)\b/gm) || []).length,
  }));
}

export async function listLocalFilterSounds(docsOverride: string): Promise<string[]> {
  if (isTauriRuntime()) {
    return await invoke<string[]>('list_local_filter_sounds', { docsOverride });
  }
  return [];
}

export async function readLocalFilter(docsOverride: string, fileName: string): Promise<string> {
  if (isTauriRuntime()) {
    return await invoke<string>('read_local_filter', { docsOverride, fileName });
  }
  const map = readLS<Record<string, { content: string; modifiedAt: string }>>(LS_FILTERS, {});
  if (!map[fileName]) throw new Error(`Filter not found: ${fileName}`);
  return map[fileName].content;
}

export async function saveLocalFilter(
  docsOverride: string,
  fileName: string,
  content: string
): Promise<{ savedPath: string; backupPath?: string | null; bytes: number }> {
  if (isTauriRuntime()) {
    return await invoke<{ savedPath: string; backupPath?: string | null; bytes: number }>(
      'save_local_filter',
      { docsOverride, fileName, content }
    );
  }
  const map = readLS<Record<string, { content: string; modifiedAt: string }>>(LS_FILTERS, {});
  map[fileName] = { content, modifiedAt: new Date().toISOString() };
  writeLS(LS_FILTERS, map);
  return { savedPath: `browser-preview://${fileName}`, bytes: content.length };
}

export async function readClientLogTailIfChanged(
  logOverride: string,
  knownSize: number | null,
  knownModifiedAt: string | null
): Promise<ClientLogTailPayload> {
  if (isTauriRuntime()) {
    return await invoke<ClientLogTailPayload>('read_client_log_tail_if_changed', {
      logOverride,
      knownSize,
      knownModifiedAt,
    });
  }
  const sample = buildBrowserPreviewClientLog();
  if (knownSize === sample.length && knownModifiedAt === 'browser-preview') {
    return {
      path: logOverride || 'Path of Exile 2/logs/Client.txt (Preview)',
      found: true,
      changed: false,
      sizeBytes: sample.length,
      modifiedAt: 'browser-preview',
      tailText: '',
    };
  }
  return {
    path: logOverride || 'Path of Exile 2/logs/Client.txt (Preview)',
    found: true,
    changed: true,
    sizeBytes: sample.length,
    modifiedAt: 'browser-preview',
    tailText: sample,
  };
}

export async function getPoe2GameStatus(): Promise<Poe2GameStatusPayload> {
  if (isTauriRuntime()) {
    try {
      const res = await invoke<Partial<Poe2GameStatusPayload>>('get_poe2_game_status');
      return {
        running: typeof res?.running === 'boolean' ? res.running : true,
        closedAt: typeof res?.closedAt === 'string' ? res.closedAt : null,
        changedAt: typeof res?.changedAt === 'string' ? res.changedAt : null,
        seq: typeof res?.seq === 'number' && Number.isFinite(res.seq) ? res.seq : 0,
      };
    } catch {
      return { running: true, closedAt: null, changedAt: null, seq: 0 };
    }
  }
  return { running: true, closedAt: null, changedAt: null, seq: 0 };
}

export async function loadSessionState(): Promise<SessionTrackerPrefs> {
  if (isTauriRuntime()) {
    try {
      const res = await invoke<Partial<SessionTrackerPrefs>>('get_session_state');
      return {
        resetAtIso: typeof res?.resetAtIso === 'string' ? res.resetAtIso : null,
        scope: res?.scope === 'all' ? 'all' : 'current',
      };
    } catch {
      return { resetAtIso: null, scope: 'current' };
    }
  }
  const saved = readLS<Partial<SessionTrackerPrefs>>(LS_SESSION_PREFS, {});
  return {
    resetAtIso: typeof saved.resetAtIso === 'string' ? saved.resetAtIso : null,
    scope: saved.scope === 'all' ? 'all' : 'current',
  };
}

export async function saveSessionState(prefs: SessionTrackerPrefs): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('save_session_state', { sessionState: prefs });
    return;
  }
  writeLS(LS_SESSION_PREFS, prefs);
  window.dispatchEvent(new CustomEvent('nexus://session-state-updated', { detail: prefs }));
}

export async function readClipboardText(): Promise<string> {
  if (isTauriRuntime()) {
    return await invoke<string>('read_clipboard_text');
  }
  if (navigator.clipboard?.readText) {
    return await navigator.clipboard.readText();
  }
  return '';
}

export async function copyClipboardText(text: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('copy_clipboard_text', { text });
    return;
  }
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
  }
}

export async function openPoeUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('open_poe_url', { url });
    return;
  }
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return;
    window.open(u.toString(), '_blank', 'noopener,noreferrer');
  } catch {
    // ignore malformed URL in browser preview mode
  }
}

export async function fetchTrade2Leagues(workerUrl: string): Promise<PoeTradeLeague[]> {
  if (isTauriRuntime()) {
    const res = await invoke<{ leagues?: PoeTradeLeague[] }>('fetch_trade2_leagues', { workerUrl });
    return res.leagues || [];
  }
  const trimmed = workerUrl.trim().replace(/\/+$/, '');
  if (trimmed) {
    try {
      const r = await fetch(`${trimmed}/api/leagues`);
      if (r.ok) {
        const j = (await r.json()) as { leagues?: PoeTradeLeague[] };
        if (j.leagues?.length) return j.leagues;
      }
    } catch {
      // fallback
    }
  }
  return [
    { id: 'Conquerors of Wraeclast', realm: 'poe2', text: 'Conquerors of Wraeclast' },
    { id: 'HC Conquerors of Wraeclast', realm: 'poe2', text: 'HC Conquerors of Wraeclast' },
    { id: 'Standard', realm: 'poe2', text: 'Standard' },
    { id: 'Hardcore', realm: 'poe2', text: 'Hardcore' },
  ];
}

export async function queryTrade2PriceCheck(
  league: string,
  queryPayload: Record<string, unknown>,
  options?: {
    reqId?: string;
    forceRefresh?: boolean;
    searchLocale?: 'en' | 'fr' | 'de' | 'es' | 'ru' | 'pt' | 'ko';
  }
): Promise<Trade2PriceCheckResult> {
  if (isTauriRuntime()) {
    return await invoke<Trade2PriceCheckResult>('query_trade2_price_check', {
      league,
      queryPayload,
      reqId: options?.reqId ?? null,
      forceRefresh: options?.forceRefresh ?? false,
      searchLocale: options?.searchLocale ?? null,
    });
  }
  throw new Error('Live Trade2 queries require the native Windows PoE2 Nexus desktop app (CORS-free).');
}

export async function fetchTrade2Stats(
  locale: 'en' | 'fr' | 'de' | 'es' | 'ru' | 'pt' | 'ko',
  forceRefresh = false
): Promise<Trade2StatEntry[]> {
  if (isTauriRuntime()) {
    const res = await invoke<{ locale?: string; entries?: Trade2StatEntry[] }>('get_trade2_stats', {
      locale,
      forceRefresh,
    });
    // `ko` intentionally routes to the EN host; tag returned entries with their true host locale
    const actualLocale = (
      res.locale === 'en' ||
      res.locale === 'fr' ||
      res.locale === 'de' ||
      res.locale === 'es' ||
      res.locale === 'ru' ||
      res.locale === 'pt'
        ? res.locale
        : locale === 'ko'
          ? 'en'
          : locale
    ) as Trade2StatEntry['locale'];
    return (res.entries || []).map((entry) => ({ ...entry, locale: actualLocale }));
  }
  return [];
}

/**
 * Loads English + French (plus any user-selected extra regional PoE2 game locales:
 * DE / ES / RU / PT / KO) simultaneously for seamless cross-language sub-stat matching.
 */
export async function fetchDualTrade2Stats(
  forceRefresh = false,
  extraLocales: Array<'en' | 'fr' | 'de' | 'es' | 'ru' | 'pt' | 'ko'> = []
): Promise<Trade2StatEntry[]> {
  const unique = Array.from(new Set(['en', 'fr', ...extraLocales])) as Array<
    'en' | 'fr' | 'de' | 'es' | 'ru' | 'pt' | 'ko'
  >;
  const batches = await Promise.all(
    unique.map((loc) => fetchTrade2Stats(loc, forceRefresh).catch(() => []))
  );
  return batches.flat();
}

export async function hidePriceCheckWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('hide_pricecheck_window');
  }
}

export async function triggerQuickPriceCheck(itemText: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('trigger_quick_pricecheck', { itemText });
  }
}

export async function getOAuthStatus(): Promise<OAuthStatus> {
  if (isTauriRuntime()) {
    return await invoke<OAuthStatus>('get_oauth_status');
  }
  return {
    connected: false,
    scopes: [],
    encryptedStorage: 'Windows DPAPI (Desktop Only)',
  };
}

export async function startOAuthLogin(clientId: string, redirectPort: number): Promise<OAuthStatus> {
  if (isTauriRuntime()) {
    return await invoke<OAuthStatus>('start_oauth_login', { clientId, redirectPort });
  }
  throw new Error('OAuth 2.1 loopback PKCE flow runs in the native Windows desktop app.');
}

export async function disconnectOAuth(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('disconnect_oauth');
  }
}

export async function fetchPoeCharacters(): Promise<PoeCharacterSummary[]> {
  if (!isTauriRuntime()) return [];
  const res = await invoke<{ characters?: PoeCharacterSummary[] }>('fetch_poe_characters');
  return res.characters || [];
}

export async function fetchPoeCharacterDetail(
  characterName: string
): Promise<Record<string, unknown>> {
  if (!isTauriRuntime()) {
    throw new Error('Character export runs in the native Windows desktop app.');
  }
  return await invoke<Record<string, unknown>>('fetch_poe_character_detail', { characterName });
}

export async function fetchPoeCloudFilters(): Promise<PoeCloudItemFilter[]> {
  if (!isTauriRuntime()) return [];
  const res = await invoke<{ filters?: PoeCloudItemFilter[] }>('fetch_poe_cloud_filters');
  return res.filters || [];
}

export async function pushPoeCloudFilter(
  filterName: string,
  description: string,
  filterText: string
): Promise<unknown> {
  if (!isTauriRuntime()) {
    throw new Error('GGG Cloud Filter sync runs in the native Windows desktop app.');
  }
  return await invoke('push_poe_cloud_filter', { filterName, description, filterText });
}

export async function fetchPoeStashTabs(
  league: string
): Promise<import('@poe2-nexus/shared').PoeStashTabSummary[]> {
  if (!isTauriRuntime()) return [];
  const res = await invoke<{ stashes?: import('@poe2-nexus/shared').PoeStashTabSummary[] }>(
    'fetch_poe_stash_tabs',
    { league }
  );
  return res.stashes || [];
}

export async function fetchPoeStashItems(
  league: string,
  stashId: string
): Promise<import('@poe2-nexus/shared').PoeStashSnapshotPayload> {
  if (!isTauriRuntime()) {
    throw new Error('GGG OAuth Stash API runs in the native Windows desktop app.');
  }
  return await invoke<import('@poe2-nexus/shared').PoeStashSnapshotPayload>('fetch_poe_stash_items', {
    league,
    stashId,
  });
}

export interface ReleaseCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseUrl: string;
  downloadUrl: string | null;
  installerName?: string | null;
  expectedSha256?: string | null;
  fileSizeBytes?: number;
  releaseName: string | null;
  publishedAt: string | null;
  notes: string | null;
  unpublished?: boolean;
}

export interface UpdateProgressEvent {
  stage: 'downloading' | 'verifying' | 'launching';
  downloadedBytes: number;
  totalBytes: number;
  pct: number;
}

export async function checkLatestRelease(): Promise<ReleaseCheckResult> {
  if (isTauriRuntime()) {
    return await invoke<ReleaseCheckResult>('check_latest_release');
  }
  return {
    currentVersion: BRAND.version,
    latestVersion: BRAND.version,
    updateAvailable: false,
    releaseUrl: BRAND.releasesUrl,
    downloadUrl: null,
    installerName: null,
    expectedSha256: null,
    fileSizeBytes: 0,
    releaseName: null,
    publishedAt: null,
    notes: null,
  };
}

export async function installLatestUpdate(
  downloadUrl: string,
  expectedSha256: string,
  version: string
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('install_latest_update', {
      downloadUrl,
      expectedSha256,
      version,
    });
    return;
  }
  throw new Error('Automatic self-update runs in the native Windows desktop app.');
}

function buildBrowserPreviewNews(): Poe2NewsPayload {
  const nowSec = Math.floor(Date.now() / 1000);
  return {
    source: 'preview',
    fetchedAtTs: nowSec,
    items: [
      {
        gid: '1852363463733708',
        title: 'Path of Exile 2 Full Release - What We Are Working On',
        author: 'Natalia_GGG',
        url: 'https://steamcommunity.com/games/2694490/announcements/detail/1852363463733708',
        dateTs: nowSec - 86400,
        feedLabel: 'Community Announcements',
        category: 'dev',
        contents:
          '[p]It has been four days since Path of Exile 2 went into 1.0! Here are the changes rolling out across Conquerors of Wraeclast.[/p]' +
          '[h1][b]Conquerors League Adjustments[/b][/h1]' +
          '[list][*][p]Halved the [b]Gold cost[/b] of recruiting and upgrading units in Endgame.[/p][/*]' +
          '[*][p]Added a dedicated Gold cache exclusively for the Map Owner at the end of every mission.[/p][/*]' +
          '[*][p]Introduced [b]Veteran (+50%)[/b] and [b]Elite (+100%)[/b] units at Atlas recruitment outposts.[/p][/*][/list]' +
          '[p]Follow full updates on the [url=https://www.pathofexile.com/forum]Official PoE Forum[/url].[/p]',
      },
      {
        gid: '1852363463734180',
        title: '1.0 Loading Screens Wallpapers',
        author: 'Natalia_GGG',
        url: 'https://steamcommunity.com/games/2694490/announcements/detail/1852363463734180',
        dateTs: nowSec - 72000,
        feedLabel: 'Community Announcements',
        category: 'news',
        contents:
          '[p]High-resolution wallpapers featuring the artwork from Acts 1 through 6 loading screens are now available for download.[/p]',
      },
      {
        gid: '1851729137124912',
        title: 'Path of Exile 2 1.0 Full Release is Here!',
        author: 'Natalia_GGG',
        url: 'https://steamcommunity.com/games/2694490/announcements/detail/1851729137124912',
        dateTs: nowSec - 432000,
        feedLabel: 'Community Announcements',
        category: 'league',
        contents:
          '[p]Path of Exile 2 has launched into [b]1.0 Full Release[/b], free-to-play, featuring Acts 5 & 6, Shadow & Duelist classes, and the Conquerors of Wraeclast endgame league.[/p]',
      },
    ],
  };
}

export async function fetchPoe2News(forceRefresh = false): Promise<Poe2NewsPayload> {
  if (isTauriRuntime()) {
    return await invoke<Poe2NewsPayload>('get_poe2_news', { forceRefresh });
  }
  return buildBrowserPreviewNews();
}

// ============================================================
// PoB2 Headless Bridge & Local Equip Diff Wrappers
// ============================================================

export interface Pob2InstallInfoPayload {
  installed: boolean;
  installDir?: string | null;
  hasLua51: boolean;
  buildsDir?: string | null;
  activeBuildPath?: string | null;
  localChangesCount: number;
}

export async function detectPob2Info(): Promise<Pob2InstallInfoPayload> {
  if (isTauriRuntime()) {
    return await invoke<Pob2InstallInfoPayload>('detect_pob2_info');
  }
  return {
    installed: false,
    installDir: null,
    hasLua51: false,
    buildsDir: null,
    activeBuildPath: null,
    localChangesCount: 0,
  };
}

export async function listPob2Builds(): Promise<
  import('@poe2-nexus/shared').Pob2BuildSummary[]
> {
  if (isTauriRuntime()) {
    return await invoke<import('@poe2-nexus/shared').Pob2BuildSummary[]>('list_pob2_builds');
  }
  return [];
}

export async function setActivePob2Build(buildPath: string): Promise<{
  build: import('@poe2-nexus/shared').Pob2BuildDetail;
  localChanges: import('@poe2-nexus/shared').LocalEquipChange[];
  statWeights?: import('@poe2-nexus/shared').Pob2BuildStatWeights | null;
}> {
  if (!isTauriRuntime()) {
    throw new Error('PoB2 headless bridge runs in the native Windows desktop app.');
  }
  return await invoke('set_active_pob2_build', { buildPath });
}

export async function getActivePob2Build(): Promise<{
  build: import('@poe2-nexus/shared').Pob2BuildDetail;
  localChanges: import('@poe2-nexus/shared').LocalEquipChange[];
  statWeights?: import('@poe2-nexus/shared').Pob2BuildStatWeights | null;
} | null> {
  if (isTauriRuntime()) {
    return await invoke('get_active_pob2_build');
  }
  return null;
}

export async function compareItemWithPob2(
  itemText: string,
  translatedText?: string
): Promise<Record<string, unknown>> {
  if (isTauriRuntime()) {
    return await invoke('compare_item_with_pob2', {
      itemText,
      translatedText: translatedText || null,
    });
  }
  return {
    ok: false,
    source: 'fallback_deterministic',
    reason: 'PoB2 headless bridge runs in the native Windows desktop app.',
  };
}

export interface BatchPob2CompareRequestItem {
  id: string;
  itemText: string;
  slotHint?: string | null;
}

export interface BatchPob2CompareResultItem {
  id: string;
  ok: boolean;
  result?: Record<string, unknown>;
  error?: string;
}

export async function compareItemsBatchWithPob2(
  items: readonly BatchPob2CompareRequestItem[]
): Promise<BatchPob2CompareResultItem[]> {
  if (!isTauriRuntime() || items.length === 0) return [];
  const res = await invoke<BatchPob2CompareResultItem[]>('compare_items_batch_with_pob2', {
    items: items.slice(0, 12),
  });
  return Array.isArray(res) ? res : [];
}

export async function auditPob2BuildItems(): Promise<Record<string, unknown>> {
  if (isTauriRuntime()) {
    return await invoke('audit_pob2_build_items');
  }
  return { ok: false, reason: 'PoB2 headless bridge runs in the native Windows desktop app.' };
}

export async function equipLocalPob2Item(args: {
  slot: string;
  itemName: string;
  rawItemText: string;
  weaponSet?: number | null;
  translatedText?: string | null;
}): Promise<import('@poe2-nexus/shared').LocalEquipChange[]> {
  if (!isTauriRuntime()) {
    throw new Error('Local PoB2 equip diff runs in the native Windows desktop app.');
  }
  return await invoke('equip_local_pob2_item', {
    slot: args.slot,
    itemName: args.itemName,
    rawItemText: args.rawItemText,
    weaponSet: args.weaponSet ?? null,
    translatedText: args.translatedText ?? null,
  });
}

export async function undoLocalPob2Changes(
  slot?: string
): Promise<import('@poe2-nexus/shared').LocalEquipChange[]> {
  if (!isTauriRuntime()) {
    throw new Error('Local PoB2 equip diff runs in the native Windows desktop app.');
  }
  return await invoke('undo_local_pob2_changes', { slot: slot ?? null });
}

export async function importPob2Build(
  input: string,
  customName?: string
): Promise<{
  build: import('@poe2-nexus/shared').Pob2BuildDetail;
  localChanges: import('@poe2-nexus/shared').LocalEquipChange[];
}> {
  if (!isTauriRuntime()) {
    throw new Error('PoB2 pobb.in / export code import runs in the native Windows desktop app.');
  }
  return await invoke('import_pob2_build', {
    input,
    customName: customName?.trim() || null,
  });
}
