import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  getLocalizedItemName,
  resolveCatalogItem,
  type AlertDirection,
  type AlertNotification,
  type AlvaItemHistoryPoint,
  type AlvaLeague,
  type AlvaOverviewPayload,
  type AppSettings,
  type CastleEvent,
  type CastleHistoryFrame,
  type CastlesSnapshot,
  type CoWLeague,
  type CurrencyRef,
  type FactionCountPoint,
  type OAuthStatus,
  type Poe2BuildFile,
  type Poe2NewsPayload,
  type PriceAlert,
  type WatchedCastle,
} from '@poe2-nexus/shared';
import { Flame, ShieldAlert, TrendingUp } from 'lucide-react';
import { ErrorBoundary, SecondaryErrorBoundary } from './components/chrome/ErrorBoundary';
import { TopBar, type PrimaryTab } from './components/chrome/TopBar';
import { useUpgradeSniperMonitor } from './hooks/useUpgradeSniperMonitor';
import { ONBOARDING_STORAGE_KEY } from './lib/constants';
import { WarMapView } from './components/war/WarMapView';
import {
  checkLatestRelease,
  clearAlertFeed,
  fetchAlvaItemHistory,
  fetchAlvaOverview,
  fetchCastlesHistory,
  fetchCastlesLatest,
  fetchPoe2News,
  focusMainWindow,
  getOAuthStatus,
  hideOverlay,
  isTauriRuntime,
  listAlertFeed,
  listPriceAlerts,
  listWatchedCastles,
  loadSettings,
  mergeSettings,
  pushAlertNotification,
  removePriceAlert,
  removeWatchedCastle,
  savePriceAlert,
  saveSettings,
  saveSharedAlvaRates,
  saveWatchedCastle,
  showOverlay,
  subscribeOverlayVisibility,
  subscribeTauriEvent,
  type DesktopAppSettings,
  type ReleaseCheckResult,
} from './lib/bridge';
import { currencyLabel, formatPrice } from './lib/format';
import {
  loadSniperUnreadCount,
  setSniperUnreadCount,
  subscribeSniperUnreadCount,
} from './lib/sniperStore';
import { playAlertChime } from './lib/sound';

// Code-split secondary windows & non-default tabs so Hud, Toast, Ctrl+E PriceCheckPopup, and main cold-start fast!
const loadAlvaView = () => import('./components/alva/AlvaView').then((m) => ({ default: m.AlvaView }));
const loadPriceCheckView = () =>
  import('./components/pricecheck/PriceCheckView').then((m) => ({ default: m.PriceCheckView }));
const AlvaView = lazy(loadAlvaView);
const PriceCheckView = lazy(loadPriceCheckView);
const AlertsView = lazy(() =>
  import('./components/alerts/AlertsView').then((m) => ({ default: m.AlertsView }))
);
const SessionTrackerView = lazy(() =>
  import('./components/session/SessionTrackerView').then((m) => ({ default: m.SessionTrackerView }))
);
const ToolsRegexView = lazy(() =>
  import('./components/tools/ToolsRegexView').then((m) => ({ default: m.ToolsRegexView }))
);
const BuildPlannerView = lazy(() =>
  import('./components/builds/BuildPlannerView').then((m) => ({ default: m.BuildPlannerView }))
);
const LootFiltersView = lazy(() =>
  import('./components/filters/LootFiltersView').then((m) => ({ default: m.LootFiltersView }))
);
const AccountView = lazy(() =>
  import('./components/account/AccountView').then((m) => ({ default: m.AccountView }))
);
const NewsPatchesView = lazy(() =>
  import('./components/news/NewsPatchesView').then((m) => ({ default: m.NewsPatchesView }))
);
const SettingsView = lazy(() =>
  import('./components/settings/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const UpdateModal = lazy(() =>
  import('./components/news/UpdateModal').then((m) => ({ default: m.UpdateModal }))
);
const WelcomeGuideModal = lazy(() =>
  import('./components/chrome/WelcomeGuideModal').then((m) => ({ default: m.WelcomeGuideModal }))
);
const CommandPaletteModal = lazy(() =>
  import('./components/chrome/CommandPaletteModal').then((m) => ({
    default: m.CommandPaletteModal,
  }))
);
const HudWindow = lazy(() => import('./windows/HudWindow').then((m) => ({ default: m.HudWindow })));
const PriceCheckPopup = lazy(() =>
  import('./windows/PriceCheckPopup').then((m) => ({ default: m.PriceCheckPopup }))
);
const ToastWindow = lazy(() =>
  import('./windows/ToastWindow').then((m) => ({ default: m.ToastWindow }))
);

const ViewFallback: React.FC = () => (
  <div className="flex h-full w-full items-center justify-center bg-[#111110]">
    <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#c99c5e]/25 border-t-[#c99c5e]" />
  </div>
);

function getWindowMode(): 'main' | 'overlay' | 'hud' | 'toast' | 'pricecheck' {
  const hash = window.location.hash.replace(/^#/, '');
  if (hash === 'overlay' || hash === 'hud' || hash === 'toast' || hash === 'pricecheck') {
    return hash;
  }
  return 'main';
}

export const App: React.FC = () => {
  const [mode, setMode] = useState(getWindowMode);
  useEffect(() => {
    const onHash = () => setMode(getWindowMode());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (mode === 'hud') {
    return (
      <SecondaryErrorBoundary mode="hud">
        <Suspense fallback={null}>
          <HudWindow />
        </Suspense>
      </SecondaryErrorBoundary>
    );
  }
  if (mode === 'toast') {
    return (
      <SecondaryErrorBoundary mode="toast">
        <Suspense fallback={null}>
          <ToastWindow />
        </Suspense>
      </SecondaryErrorBoundary>
    );
  }
  if (mode === 'pricecheck') {
    return (
      <SecondaryErrorBoundary mode="pricecheck">
        <Suspense fallback={null}>
          <PriceCheckPopup />
        </Suspense>
      </SecondaryErrorBoundary>
    );
  }
  return <CommandCenterApp isOverlay={mode === 'overlay'} />;
};

const CommandCenterApp: React.FC<{ isOverlay: boolean }> = ({ isOverlay }) => {
  const [settings, setSettings] = useState<DesktopAppSettings>(() =>
    mergeSettings(DEFAULT_SETTINGS)
  );
  const [activeTab, setActiveTab] = useState<PrimaryTab>('war-map');
  const [overlayVisible, setOverlayVisible] = useState<boolean>(
    () => !isOverlay || !isTauriRuntime()
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sniperUnreadCount, setSniperUnreadCountState] = useState<number>(() =>
    loadSniperUnreadCount()
  );
  const [externalFocusCastle, setExternalFocusCastle] = useState<{
    index: number;
    nonce: number;
  } | null>(null);
  const [externalAlvaItem, setExternalAlvaItem] = useState<{
    itemId: string;
    nonce: number;
  } | null>(null);
  const [externalBuildSubTab, setExternalBuildSubTab] = useState<{
    subTab: 'summary' | 'tree' | 'pob2-audit' | 'meta';
    nonce: number;
  } | null>(null);

  // War Map state
  const [warLeague, setWarLeague] = useState<CoWLeague>(DEFAULT_SETTINGS.defaultWarLeague);
  const [castlesSnap, setCastlesSnap] = useState<CastlesSnapshot | null>(null);
  const [warFrames, setWarFrames] = useState<CastleHistoryFrame[]>([]);
  const [warEvents, setWarEvents] = useState<CastleEvent[]>([]);
  const [factionTimeline, setFactionTimeline] = useState<FactionCountPoint[]>([]);
  const [warLoading, setWarLoading] = useState(false);
  const [warError, setWarError] = useState<string | null>(null);

  // Alva state
  const [alvaLeague, setAlvaLeague] = useState<AlvaLeague>(DEFAULT_SETTINGS.defaultAlvaLeague);
  const [refCurrency, setRefCurrency] = useState<CurrencyRef>(DEFAULT_SETTINGS.defaultCurrencyRef);
  const [alvaHours, setAlvaHours] = useState(12);
  const [alvaOverview, setAlvaOverview] = useState<AlvaOverviewPayload | null>(null);
  const [alvaLoading, setAlvaLoading] = useState(false);
  const [alvaError, setAlvaError] = useState<string | null>(null);

  // Watches, Price Alerts, Feed, V2 State
  const [watches, setWatches] = useState<WatchedCastle[]>([]);
  const [priceAlerts, setPriceAlerts] = useState<PriceAlert[]>([]);
  const [alertFeed, setAlertFeed] = useState<AlertNotification[]>([]);
  const [browserToast, setBrowserToast] = useState<AlertNotification | null>(null);
  const [oauthStatus, setOAuthStatus] = useState<OAuthStatus>({
    connected: false,
    scopes: [],
    encryptedStorage: 'Windows DPAPI',
  });
  const [incomingClipboard, setIncomingClipboard] = useState<{
    text: string;
    nonce: number;
  } | null>(null);
  const [externalBuildToImport, setExternalBuildToImport] = useState<Poe2BuildFile | null>(null);
  const [releaseInfo, setReleaseInfo] = useState<ReleaseCheckResult | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [poeNews, setPoeNews] = useState<Poe2NewsPayload | null>(null);
  const [newsLoading, setNewsLoading] = useState(false);
  const [newsError, setNewsError] = useState<string | null>(null);
  const [lastSeenNewsGid, setLastSeenNewsGid] = useState<string>(() => {
    try {
      return localStorage.getItem('poe2nexus:last_seen_news_gid') || '';
    } catch {
      return '';
    }
  });
  const announcedReleaseRef = useRef<string>('');
  const browserToastTimerRef = useRef<number | null>(null);
  const [guideOpen, setGuideOpen] = useState<boolean>(() => {
    if (isOverlay) return false;
    try {
      return !localStorage.getItem(ONBOARDING_STORAGE_KEY);
    } catch {
      return false;
    }
  });

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const watchesRef = useRef(watches);
  watchesRef.current = watches;
  const priceAlertsRef = useRef(priceAlerts);
  priceAlertsRef.current = priceAlerts;

  // Monotonic request IDs prevent stale out-of-order responses overwriting newer league/timeframe selections
  const warReqIdRef = useRef(0);
  const alvaReqIdRef = useRef(0);
  const inFlightAlertKeysRef = useRef<Set<string>>(new Set());
  const warLeagueRef = useRef(warLeague);
  warLeagueRef.current = warLeague;
  const castlesSnapLeagueRef = useRef<CoWLeague | null>(null);
  castlesSnapLeagueRef.current = castlesSnap?.league ?? null;
  const alvaLeagueRef = useRef(alvaLeague);
  alvaLeagueRef.current = alvaLeague;
  const alvaHoursRef = useRef(alvaHours);
  alvaHoursRef.current = alvaHours;
  const [bootstrapped, setBootstrapped] = useState(false);

  // Sync unread Upgrade Sniper count across windows
  useEffect(() => subscribeSniperUnreadCount(setSniperUnreadCountState), []);

  // Background Upgrade Sniper monitor (main window only, even when hidden in the tray; paused while PoE2 is closed)
  useUpgradeSniperMonitor({
    enabled: !isOverlay && bootstrapped,
    alvaOverview,
    locale: settings.locale,
    toastsEnabled: settings.toastsEnabled,
  });

  // Track overlay visibility so hidden overlay does zero network/CPU work until actually opened
  useEffect(() => {
    if (!isOverlay || !isTauriRuntime()) return;
    let active = true;
    let unsub: (() => void) | null = null;
    void subscribeOverlayVisibility((payload) => {
      if (!active || payload.label !== 'overlay') return;
      setOverlayVisible(payload.visible);
    }).then((fn) => {
      if (!active) fn();
      else unsub = fn;
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, [isOverlay]);

  // Global Ctrl+K Command Palette shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Bootstrap settings & local SQLite tables before initial network fetches (prevents cold-start race)
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [sRes, wRes, paRes, feedRes, oaRes] = await Promise.allSettled([
          loadSettings(),
          listWatchedCastles(),
          listPriceAlerts(),
          listAlertFeed(),
          getOAuthStatus(),
        ]);
        if (!active) return;
        if (sRes.status === 'fulfilled') {
          const s = sRes.value;
          setSettings(s);
          setWarLeague(s.defaultWarLeague);
          setAlvaLeague(s.defaultAlvaLeague);
          setRefCurrency(s.defaultCurrencyRef);
        } else {
          console.warn('[PoE2 Nexus] loadSettings failed during bootstrap:', sRes.reason);
        }
        if (wRes.status === 'fulfilled') {
          setWatches(wRes.value);
        } else {
          console.warn('[PoE2 Nexus] listWatchedCastles failed during bootstrap:', wRes.reason);
        }
        if (paRes.status === 'fulfilled') {
          setPriceAlerts(paRes.value);
        } else {
          console.warn('[PoE2 Nexus] listPriceAlerts failed during bootstrap:', paRes.reason);
        }
        if (feedRes.status === 'fulfilled') {
          setAlertFeed(feedRes.value);
        } else {
          console.warn('[PoE2 Nexus] listAlertFeed failed during bootstrap:', feedRes.reason);
        }
        if (oaRes.status === 'fulfilled') {
          setOAuthStatus(oaRes.value);
        } else {
          setOAuthStatus({
            connected: false,
            scopes: [],
            encryptedStorage: 'Windows DPAPI',
          });
        }
      } catch (err) {
        console.warn('[PoE2 Nexus] Unexpected bootstrap error:', err);
      } finally {
        if (active) setBootstrapped(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = settings.locale;
  }, [settings.locale]);

  const loadPoe2News = useCallback(async (force = false) => {
    setNewsLoading(true);
    setNewsError(null);
    try {
      const data = await fetchPoe2News(force);
      setPoeNews(data);
    } catch (err) {
      setNewsError(String(err));
    } finally {
      setNewsLoading(false);
    }
  }, []);

  const emitNotification = useCallback(async (notif: AlertNotification) => {
    const s = settingsRef.current;
    await pushAlertNotification(notif, s.toastsEnabled);
    setAlertFeed((prev) => [notif, ...prev.filter((x) => x.id !== notif.id)].slice(0, 120));
    if (!isTauriRuntime() && s.toastsEnabled) {
      if (s.soundEnabled) playAlertChime(notif.severity);
      setBrowserToast(notif);
      if (browserToastTimerRef.current !== null) {
        window.clearTimeout(browserToastTimerRef.current);
      }
      browserToastTimerRef.current = window.setTimeout(() => {
        setBrowserToast((cur) => (cur?.id === notif.id ? null : cur));
        browserToastTimerRef.current = null;
      }, 5500);
    }
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'poe2nexus:last_seen_news_gid') {
        setLastSeenNewsGid(e.newValue || '');
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      if (browserToastTimerRef.current !== null) {
        window.clearTimeout(browserToastTimerRef.current);
      }
    };
  }, []);

  // Silent automatic release check (4s after launch + every 4h when enabled)
  useEffect(() => {
    if (isOverlay || !isTauriRuntime() || !bootstrapped) return;
    if (settings.autoCheckUpdates === false) return;
    let active = true;
    const runCheck = () => {
      void checkLatestRelease()
        .then((info) => {
          if (!active) return;
          setReleaseInfo(info);
          if (info.updateAvailable && announcedReleaseRef.current !== info.latestVersion) {
            announcedReleaseRef.current = info.latestVersion;
            const isFr = settingsRef.current.locale === 'fr';
            void emitNotification({
              id: `update:${info.latestVersion}`,
              kind: 'price_alert',
              severity: 'profit',
              title: isFr
                ? `PoE2 Nexus v${info.latestVersion} disponible`
                : `PoE2 Nexus v${info.latestVersion} available`,
              message: isFr
                ? 'Clique sur le badge vert en haut à droite pour installer et relancer en 1 clic.'
                : 'Click the green version badge in the top bar to verify SHA-256 and update in 1 click.',
              league: warLeagueRef.current,
              timestamp: new Date().toISOString(),
            });
          }
        })
        .catch(() => {});
    };
    const timer = window.setTimeout(runCheck, 4000);
    const interval = window.setInterval(runCheck, 4 * 60 * 60 * 1000);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, [isOverlay, bootstrapped, settings.autoCheckUpdates, emitNotification]);

  // Automatic PoE2 official patch notes & news polling (on launch + every 30m, gated on overlay visibility)
  useEffect(() => {
    if (!bootstrapped || !overlayVisible) return;
    void loadPoe2News(false);
    if (isOverlay) return;
    const id = window.setInterval(() => {
      void loadPoe2News(false);
    }, 30 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [bootstrapped, overlayVisible, isOverlay, loadPoe2News]);

  // Idle prefetch of the two hottest secondary tabs so switching feels instant (0ms!)
  useEffect(() => {
    if (!bootstrapped || !overlayVisible) return;
    const t = window.setTimeout(() => {
      void loadAlvaView();
      void loadPriceCheckView();
    }, 1500);
    return () => window.clearTimeout(t);
  }, [bootstrapped, overlayVisible]);

  // Mark latest PoE2 news as seen when opening the News tab
  useEffect(() => {
    if (activeTab !== 'news') return;
    const newest = poeNews?.items?.[0]?.gid;
    if (newest && newest !== lastSeenNewsGid) {
      setLastSeenNewsGid(newest);
      try {
        localStorage.setItem('poe2nexus:last_seen_news_gid', newest);
      } catch {
        // ignore
      }
    }
  }, [activeTab, poeNews, lastSeenNewsGid]);

  // ESC closes overlay cleanly (unless a child handled it or user is typing in an input)
  useEffect(() => {
    if (!isOverlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT')
      ) {
        activeEl.blur();
        return;
      }
      void hideOverlay();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOverlay]);

  const evaluateCastleEvents = useCallback(
    async (incoming: CastleEvent[]) => {
      const currentWatches = watchesRef.current;
      for (const ev of incoming) {
        const matchedWatches = currentWatches.filter((w) => {
          if (w.league !== ev.league) return false;
          if (w.targetType === 'castle' && w.castleIndex === ev.castleIndex) return true;
          if (
            w.targetType === 'account' &&
            w.account &&
            (w.account.toLowerCase() === ev.oldAccount?.toLowerCase() ||
              w.account.toLowerCase() === ev.newAccount?.toLowerCase())
          ) {
            return true;
          }
          return false;
        });

        const wantsBloodMoon =
          matchedWatches.length === 0 || matchedWatches.some((w) => w.notifyOnBloodMoon);
        const wantsAttack = matchedWatches.some((w) => w.notifyOnAttack);
        const wantsCapture = matchedWatches.some((w) => w.notifyOnCapture);

        const isFr = settingsRef.current.locale === 'fr';
        if (ev.eventType === 'blood_moon_started' && wantsBloodMoon) {
          await emitNotification({
            id: `notif:${ev.id}`,
            kind: 'blood_moon',
            severity: 'critical',
            title: isFr
              ? `LUNE DE SANG — CITADELLE #${ev.castleIndex}`
              : `BLOOD MOON — CITADEL #${ev.castleIndex}`,
            message: isFr
              ? `${ev.league} : Lune de Sang active sur la Citadelle #${ev.castleIndex} (${ev.newFaction ?? ''})`
              : `${ev.league}: Blood Moon active at Citadel #${ev.castleIndex} (${ev.newFaction ?? ''})`,
            league: ev.league,
            timestamp: ev.timestamp,
          });
        } else if (ev.eventType === 'under_attack_started' && wantsAttack) {
          await emitNotification({
            id: `notif:${ev.id}`,
            kind: 'under_attack',
            severity: 'warning',
            title: isFr
              ? `SOUS ATTAQUE — CITADELLE #${ev.castleIndex}`
              : `UNDER ATTACK — CITADEL #${ev.castleIndex}`,
            message: isFr
              ? `${ev.league} : Citadelle surveillée #${ev.castleIndex} (${ev.newAccount ?? ''}) attaquée !`
              : `${ev.league}: Watched citadel #${ev.castleIndex} (${ev.newAccount ?? ''}) is under attack!`,
            league: ev.league,
            timestamp: ev.timestamp,
          });
        } else if (ev.eventType === 'captured' && wantsCapture) {
          await emitNotification({
            id: `notif:${ev.id}`,
            kind: 'castle_captured',
            severity: 'warning',
            title: isFr
              ? `CITADELLE CAPTURÉE — #${ev.castleIndex}`
              : `CITADEL CAPTURED — #${ev.castleIndex}`,
            message: isFr
              ? `${ev.newAccount ?? ev.newFaction} a capturé la Citadelle #${ev.castleIndex} (${ev.oldFaction ?? '?'} → ${ev.newFaction ?? '?'})`
              : `${ev.newAccount ?? ev.newFaction} captured Citadel #${ev.castleIndex} (${ev.oldFaction ?? '?'} → ${ev.newFaction ?? '?'})`,
            league: ev.league,
            timestamp: ev.timestamp,
          });
        }
      }
    },
    [emitNotification]
  );

  const evaluatePriceAlerts = useCallback(
    async (overview: AlvaOverviewPayload) => {
      const alerts = priceAlertsRef.current.filter((a) => a.enabled && a.league === overview.league);
      if (alerts.length === 0) return;

      const byId = new Map(overview.items.map((i) => [i.itemId, i]));
      for (const a of alerts) {
        const item = byId.get(a.itemId);
        if (!item) continue;
        const price =
          a.refCurrency === 'divine'
            ? item.priceInDivine
            : a.refCurrency === 'exalted'
              ? item.priceInExalted
              : item.priceInChaos;
        if (price === null) continue;

        const triggered =
          (a.direction === 'above' && price >= a.threshold) ||
          (a.direction === 'below' && price <= a.threshold);
        if (!triggered) continue;

        const lastHourKey = String(overview.latestHourTs);
        if (a.lastTriggeredAt === lastHourKey) continue;
        const dedupKey = `${a.id}:${lastHourKey}`;
        if (inFlightAlertKeysRef.current.has(dedupKey)) continue;
        inFlightAlertKeysRef.current.add(dedupKey);

        try {
          const meta = resolveCatalogItem(a.itemId);
          const isFr = settingsRef.current.locale === 'fr';
          const name = getLocalizedItemName(meta, settingsRef.current.locale);
          const dirLabel = isFr
            ? a.direction === 'above'
              ? 'au-dessus de'
              : 'en dessous de'
            : a.direction;
          await emitNotification({
            id: `price:${a.id}:${lastHourKey}`,
            kind: 'price_alert',
            severity: 'profit',
            title: isFr ? `ALERTE ALVA — ${name}` : `ALVA ALERT — ${name}`,
            message: isFr
              ? `${name} a atteint ${formatPrice(price)} ${currencyLabel(a.refCurrency)} (${dirLabel} ${a.threshold})`
              : `${name} hit ${formatPrice(price)} ${currencyLabel(a.refCurrency)} (${dirLabel} ${a.threshold})`,
            league: overview.league,
            timestamp: new Date().toISOString(),
          });

          const updated: PriceAlert = { ...a, lastTriggeredAt: lastHourKey };
          await savePriceAlert(updated);
          setPriceAlerts((prev) => prev.map((x) => (x.id === a.id ? updated : x)));
        } catch {
          // ignore transient save failure
        } finally {
          inFlightAlertKeysRef.current.delete(dedupKey);
        }
      }
    },
    [emitNotification]
  );

  const loadWarData = useCallback(async (league: CoWLeague, workerUrl: string) => {
    const reqId = ++warReqIdRef.current;
    setWarLoading(true);
    setWarError(null);
    // Clear stale cross-league history immediately so WarMapView never blends two leagues
    if (castlesSnapLeagueRef.current && castlesSnapLeagueRef.current !== league) {
      setCastlesSnap(null);
      setWarFrames([]);
      setWarEvents([]);
      setFactionTimeline([]);
    }
    try {
      const [snapRes, histRes] = await Promise.allSettled([
        fetchCastlesLatest(league, workerUrl),
        fetchCastlesHistory(league, 48, workerUrl),
      ]);
      if (reqId !== warReqIdRef.current) return;
      if (snapRes.status === 'fulfilled') {
        setCastlesSnap(snapRes.value);
      } else {
        setWarError(String(snapRes.reason));
      }
      if (histRes.status === 'fulfilled') {
        setWarFrames(histRes.value.frames);
        setWarEvents(histRes.value.events);
        setFactionTimeline(histRes.value.factionTimeline);
      } else {
        setWarFrames([]);
        setWarEvents([]);
        setFactionTimeline([]);
        if (snapRes.status === 'fulfilled') {
          setWarError(String(histRes.reason));
        }
      }
    } catch (err) {
      if (reqId === warReqIdRef.current) setWarError(String(err));
    } finally {
      if (reqId === warReqIdRef.current) setWarLoading(false);
    }
  }, []);

  const loadAlvaData = useCallback(
    async (league: AlvaLeague, hours: number, workerUrl: string) => {
      const reqId = ++alvaReqIdRef.current;
      setAlvaLoading(true);
      setAlvaError(null);
      try {
        const overview = await fetchAlvaOverview(league, hours, workerUrl);
        if (reqId !== alvaReqIdRef.current) return;
        setAlvaOverview(overview);
        if (!isOverlay) {
          saveSharedAlvaRates(overview.league, overview.coreRates);
          void evaluatePriceAlerts(overview);
        }
      } catch (err) {
        if (reqId === alvaReqIdRef.current) setAlvaError(String(err));
      } finally {
        if (reqId === alvaReqIdRef.current) setAlvaLoading(false);
      }
    },
    [evaluatePriceAlerts, isOverlay]
  );

  useEffect(() => {
    if (!bootstrapped || !overlayVisible) return;
    void loadWarData(warLeague, settings.workerUrl);
  }, [bootstrapped, overlayVisible, warLeague, settings.workerUrl, loadWarData]);

  useEffect(() => {
    if (!bootstrapped || !overlayVisible) return;
    void loadAlvaData(alvaLeague, alvaHours, settings.workerUrl);
  }, [bootstrapped, overlayVisible, alvaLeague, alvaHours, settings.workerUrl, loadAlvaData]);

  // Background hourly (15-min) Alva monitor in the main window so price alerts fire automatically
  useEffect(() => {
    if (isOverlay || !bootstrapped) return;
    const interval = window.setInterval(() => {
      void loadAlvaData(alvaLeagueRef.current, alvaHoursRef.current, settingsRef.current.workerUrl);
      const alertLeagues = new Set(
        priceAlertsRef.current
          .filter((a) => a.enabled && a.league !== alvaLeagueRef.current)
          .map((a) => a.league)
      );
      for (const extraLeague of alertLeagues) {
        void fetchAlvaOverview(extraLeague, 12, settingsRef.current.workerUrl)
          .then((ov) => evaluatePriceAlerts(ov))
          .catch(() => {});
      }
    }, 15 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, [isOverlay, bootstrapped, loadAlvaData, evaluatePriceAlerts]);

  useEffect(() => {
    let disposed = false;
    const unsubs: (() => void)[] = [];
    const register = <T,>(eventName: string, handler: (payload: T) => void) => {
      void subscribeTauriEvent<T>(eventName, handler).then((fn) => {
        if (disposed) {
          fn();
        } else {
          unsubs.push(fn);
        }
      });
    };

    const applyTab = (tab: string) => {
      if (
        tab === 'war-map' ||
        tab === 'alva' ||
        tab === 'price-check' ||
        tab === 'session' ||
        tab === 'news' ||
        tab === 'tools' ||
        tab === 'build-planner' ||
        tab === 'loot-filters' ||
        tab === 'alerts' ||
        tab === 'oauth-profile' ||
        tab === 'settings'
      ) {
        setActiveTab(tab);
      }
    };

    register<string>('nexus://overlay-tab', (tab) => {
      if (isOverlay) setOverlayVisible(true);
      applyTab(tab);
    });
    register<string>('nexus://main-tab', applyTab);

    // Store captured clipboard passively for PriceCheckView without hijacking active tab / unsaved edits!
    register<string>('nexus://price-check-clipboard', (clipText) => {
      if (typeof clipText === 'string' && clipText.trim()) {
        setIncomingClipboard({ text: clipText, nonce: Date.now() + Math.random() });
      }
    });

    register<CastlesSnapshot>('nexus://castles-updated', (snap) => {
      if (snap && snap.league === warLeagueRef.current) setCastlesSnap(snap);
    });

    // Evaluate live castle alerts ONLY in the main window (avoids double notifications with hidden overlay!)
    register<CastleEvent[]>('nexus://castle-events', (evs) => {
      if (!isOverlay && Array.isArray(evs) && evs.length > 0) void evaluateCastleEvents(evs);
    });

    register<Partial<AppSettings>>('nexus://settings-updated', (next) => {
      if (next) setSettings((prev) => mergeSettings(next, prev));
    });

    // Cross-window state synchronization (keeps main & overlay in sync on watches, price alerts, feed)
    register<unknown>('nexus://watches-updated', () => {
      void listWatchedCastles()
        .then((w) => {
          if (!disposed) setWatches(w);
        })
        .catch(() => {});
    });

    register<unknown>('nexus://price-alerts-updated', () => {
      void listPriceAlerts()
        .then((pa) => {
          if (!disposed) setPriceAlerts(pa);
        })
        .catch(() => {});
    });

    register<unknown>('nexus://alert-feed-updated', () => {
      void listAlertFeed()
        .then((feed) => {
          if (!disposed) setAlertFeed(feed);
        })
        .catch(() => {});
    });

    register<unknown>('nexus://oauth-status-updated', () => {
      void getOAuthStatus()
        .then((status) => {
          if (!disposed) setOAuthStatus(status);
        })
        .catch(() => {});
    });

    return () => {
      disposed = true;
      unsubs.forEach((fn) => fn());
    };
  }, [isOverlay, evaluateCastleEvents]);

  const handleToggleWatchCastle = async (league: CoWLeague, castleIndex: number) => {
    const existing = watchesRef.current.find(
      (w) => w.league === league && w.targetType === 'castle' && w.castleIndex === castleIndex
    );
    try {
      if (existing) {
        await removeWatchedCastle(existing.id);
        setWatches((prev) => prev.filter((w) => w.id !== existing.id));
      } else {
        const watch: WatchedCastle = {
          id: `watch:castle:${league}:${castleIndex}`,
          league,
          targetType: 'castle',
          castleIndex,
          notifyOnCapture: true,
          notifyOnAttack: true,
          notifyOnBloodMoon: true,
          createdAt: new Date().toISOString(),
        };
        await saveWatchedCastle(watch);
        setWatches((prev) => [watch, ...prev.filter((w) => w.id !== watch.id)]);
      }
    } catch (err) {
      console.warn('[PoE2 Nexus] Watch castle update failed:', err);
    }
  };

  const handleToggleWatchAccount = async (league: CoWLeague, account: string) => {
    const existing = watchesRef.current.find(
      (w) =>
        w.league === league &&
        w.targetType === 'account' &&
        w.account?.toLowerCase() === account.toLowerCase()
    );
    try {
      if (existing) {
        await removeWatchedCastle(existing.id);
        setWatches((prev) => prev.filter((w) => w.id !== existing.id));
      } else {
        const watch: WatchedCastle = {
          id: `watch:account:${league}:${account.toLowerCase()}`,
          league,
          targetType: 'account',
          account,
          notifyOnCapture: true,
          notifyOnAttack: true,
          notifyOnBloodMoon: true,
          createdAt: new Date().toISOString(),
        };
        await saveWatchedCastle(watch);
        setWatches((prev) => [watch, ...prev.filter((w) => w.id !== watch.id)]);
      }
    } catch (err) {
      console.warn('[PoE2 Nexus] Watch account update failed:', err);
    }
  };

  const handleUpdateWatch = async (watch: WatchedCastle) => {
    try {
      await saveWatchedCastle(watch);
      setWatches((prev) => prev.map((w) => (w.id === watch.id ? watch : w)));
    } catch (err) {
      console.warn('[PoE2 Nexus] Update watch failed:', err);
    }
  };

  const handleRemoveWatch = async (id: string) => {
    const prevSnapshot = watchesRef.current;
    setWatches((prev) => prev.filter((w) => w.id !== id));
    try {
      await removeWatchedCastle(id);
    } catch (err) {
      console.warn('[PoE2 Nexus] Remove watch failed:', err);
      setWatches(prevSnapshot);
    }
  };

  const handleRemovePriceAlert = async (id: string) => {
    const prevSnapshot = priceAlertsRef.current;
    setPriceAlerts((prev) => prev.filter((a) => a.id !== id));
    try {
      await removePriceAlert(id);
    } catch (err) {
      console.warn('[PoE2 Nexus] Remove price alert failed:', err);
      setPriceAlerts(prevSnapshot);
    }
  };

  const handleTogglePriceAlert = async (alert: PriceAlert) => {
    const updated = { ...alert, enabled: !alert.enabled };
    setPriceAlerts((prev) => prev.map((a) => (a.id === alert.id ? updated : a)));
    try {
      await savePriceAlert(updated);
    } catch (err) {
      console.warn('[PoE2 Nexus] Toggle price alert failed:', err);
      setPriceAlerts((prev) => prev.map((a) => (a.id === alert.id ? alert : a)));
    }
  };

  const handleClearAlertFeed = async () => {
    const prevSnapshot = alertFeed;
    setAlertFeed([]);
    try {
      await clearAlertFeed();
    } catch (err) {
      console.warn('[PoE2 Nexus] Clear alert feed failed:', err);
      setAlertFeed(prevSnapshot);
    }
  };

  const handleJumpToCastle = useCallback((league: CoWLeague, castleIndex: number) => {
    setWarLeague(league);
    setActiveTab('war-map');
    setExternalFocusCastle({ index: castleIndex, nonce: Date.now() + Math.random() });
  }, []);

  const handleSelectAlvaItemFromPalette = useCallback((itemId: string) => {
    setActiveTab('alva');
    setExternalAlvaItem({ itemId, nonce: Date.now() + Math.random() });
  }, []);

  const handleOpenPob2Audit = useCallback(() => {
    setSniperUnreadCount(0);
    setActiveTab('build-planner');
    setExternalBuildSubTab({ subTab: 'pob2-audit', nonce: Date.now() + Math.random() });
  }, []);

  const handleTryDemoPriceCheck = useCallback(() => {
    const demoRare = `Item Class: Two Hand Swords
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
{ Prefix Modifier "Merciless" (Tier: 1) — Damage, Physical }
174(170-179)% increased Physical Damage
{ Prefix Modifier "Flaring" (Tier: 1) — Damage, Physical }
Adds 28(25-32) to 54(48-60) Physical Damage
{ Suffix Modifier "of Celebration" (Tier: 1) — Attack, Speed }
24(23-25)% increased Attack Speed
{ Suffix Modifier "of Mastery" (Tier: 2) — Skill }
+3 to Level of all Melee Skills`;
    setIncomingClipboard({ text: demoRare, nonce: Date.now() + Math.random() });
    setActiveTab('price-check');
  }, []);

  const handleCreatePriceAlert = async (
    itemId: string,
    currency: CurrencyRef,
    direction: AlertDirection,
    threshold: number
  ): Promise<boolean> => {
    try {
      const alert: PriceAlert = {
        id: `palert:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`,
        league: alvaLeague,
        itemId,
        refCurrency: currency,
        direction,
        threshold,
        enabled: true,
        createdAt: new Date().toISOString(),
      };
      await savePriceAlert(alert);
      setPriceAlerts((prev) => [alert, ...prev]);
      return true;
    } catch {
      return false;
    }
  };

  const handleSaveSettings = async (next: DesktopAppSettings): Promise<string[]> => {
    const merged = mergeSettings(next, settingsRef.current);
    const warnings = await saveSettings(merged);
    setSettings(merged);
    return warnings;
  };

  const handleToggleHudQuick = async () => {
    const cur = settingsRef.current;
    const next: DesktopAppSettings = { ...cur, hud: { ...cur.hud, enabled: !cur.hud.enabled } };
    setSettings(next);
    try {
      await saveSettings(next);
    } catch {
      setSettings(cur);
    }
  };

  const handleQuickLocaleToggle = async () => {
    const cur = settingsRef.current;
    const nextLocale = cur.locale === 'en' ? 'fr' : 'en';
    const next: DesktopAppSettings = { ...cur, locale: nextLocale };
    setSettings(next);
    try {
      await saveSettings(next);
    } catch {
      setSettings(cur);
    }
  };

  const handleLoadItemHistory = useCallback(
    async (itemId: string): Promise<AlvaItemHistoryPoint[]> => {
      return await fetchAlvaItemHistory(
        alvaLeague,
        itemId,
        Math.max(alvaHours, 24),
        settings.workerUrl
      );
    },
    [alvaLeague, alvaHours, settings.workerUrl]
  );

  const handleCloseUpdateModal = useCallback(() => setUpdateModalOpen(false), []);

  const activeSource = alvaOverview?.source ?? castlesSnap?.source;

  return (
    <div
      className={`flex h-screen w-screen flex-col overflow-hidden border border-[var(--nx-border)] ${
        isOverlay ? 'rounded-[10px] bg-[#111110]/94 shadow-2xl backdrop-blur-xl' : 'bg-[#111110]'
      }`}
    >
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        alertCount={watches.length + priceAlerts.length}
        alvaOverview={alvaOverview}
        sourceMode={activeSource}
        oauthConnected={oauthStatus.connected}
        settings={settings}
        locale={settings.locale}
        isOverlay={isOverlay}
        onToggleLocale={() => void handleQuickLocaleToggle()}
        onOpenOverlay={() => void showOverlay(activeTab)}
        onToggleHud={() => void handleToggleHudQuick()}
        onOpenGuide={isOverlay ? undefined : () => setGuideOpen(true)}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        sniperUnreadCount={sniperUnreadCount}
        onOpenSniperAudit={handleOpenPob2Audit}
        releaseInfo={releaseInfo}
        onOpenUpdateModal={() => {
          if (isOverlay) {
            void focusMainWindow('settings').catch(() => {});
          } else {
            setUpdateModalOpen(true);
          }
        }}
        hasUnreadNews={Boolean(poeNews?.items?.[0]?.gid && poeNews.items[0].gid !== lastSeenNewsGid)}
      />

      <main className="relative min-h-0 flex-1 overflow-hidden">
        <ErrorBoundary key={activeTab} inline>
          <Suspense fallback={<ViewFallback />}>
        {activeTab === 'war-map' && (
          <WarMapView
            league={warLeague}
            onLeagueChange={setWarLeague}
            snapshot={castlesSnap}
            frames={warFrames}
            events={warEvents}
            factionTimeline={factionTimeline}
            loading={warLoading}
            error={warError}
            onRefresh={() => void loadWarData(warLeague, settings.workerUrl)}
            watches={watches}
            onToggleWatchCastle={(l, idx) => void handleToggleWatchCastle(l, idx)}
            onToggleWatchAccount={(l, acc) => void handleToggleWatchAccount(l, acc)}
            locale={settings.locale}
            externalFocusCastleIndex={externalFocusCastle}
            onConsumedExternalFocus={() => setExternalFocusCastle(null)}
          />
        )}

        {activeTab === 'alva' && (
          <AlvaView
            league={alvaLeague}
            onLeagueChange={setAlvaLeague}
            refCurrency={refCurrency}
            onRefCurrencyChange={setRefCurrency}
            hoursWindow={alvaHours}
            onHoursWindowChange={setAlvaHours}
            overview={alvaOverview}
            loading={alvaLoading}
            error={alvaError}
            onRefresh={() => void loadAlvaData(alvaLeague, alvaHours, settings.workerUrl)}
            onLoadItemHistory={handleLoadItemHistory}
            priceAlerts={priceAlerts}
            onCreatePriceAlert={handleCreatePriceAlert}
            onRemovePriceAlert={(id) => void handleRemovePriceAlert(id)}
            externalSelectedItem={externalAlvaItem}
            onConsumedExternalItem={() => setExternalAlvaItem(null)}
            locale={settings.locale}
          />
        )}

        {activeTab === 'alerts' && (
          <AlertsView
            watches={watches}
            priceAlerts={priceAlerts}
            feed={alertFeed}
            onUpdateWatch={(w) => void handleUpdateWatch(w)}
            onRemoveWatch={(id) => void handleRemoveWatch(id)}
            onJumpToCastle={handleJumpToCastle}
            onTogglePriceAlert={(alert) => void handleTogglePriceAlert(alert)}
            onRemovePriceAlert={(id) => void handleRemovePriceAlert(id)}
            onClearFeed={() => void handleClearAlertFeed()}
            onTestToast={() => {
              void emitNotification({
                id: `test:${Date.now()}`,
                kind: 'blood_moon',
                severity: 'critical',
                title:
                  settings.locale === 'fr'
                    ? 'LUNE DE SANG — CITADELLE #18 (TEST)'
                    : 'BLOOD MOON — CITADEL #18 (TEST)',
                message:
                  settings.locale === 'fr'
                    ? 'Alerte overlay active — Conquerors of Wraeclast'
                    : 'In-game overlay alert active — Conquerors of Wraeclast',
                league: warLeague,
                timestamp: new Date().toISOString(),
              });
            }}
            locale={settings.locale}
          />
        )}

        {activeTab === 'price-check' && (
          <PriceCheckView
            league={alvaLeague}
            onLeagueChange={setAlvaLeague}
            alvaOverview={alvaOverview}
            incomingClipboard={incomingClipboard}
            locale={settings.locale}
            priceCheckHotkey={settings.hotkeys.priceCheck}
            onOpenSession={() => setActiveTab('session')}
            onOpenSettings={() => setActiveTab('settings')}
          />
        )}

        {(activeTab === 'session' ||
          activeTab === 'tools' ||
          activeTab === 'build-planner' ||
          activeTab === 'loot-filters') && (
          <div className="flex h-full w-full flex-col overflow-hidden bg-[#111110]">
            {/* Clean Hairline Tools Sub-Navigation */}
            <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--nx-border)] bg-[#161614] px-5">
              <div className="flex h-full items-stretch gap-1">
                {(
                  [
                    ['session', 'Session & Maps'],
                    ['tools', settings.locale === 'fr' ? 'Regex & Antisèches' : 'Regex & Cheat Sheets'],
                    ['build-planner', 'Build Planner'],
                    ['loot-filters', settings.locale === 'fr' ? 'Filtres de Loot' : 'Loot Filters'],
                  ] as const
                ).map(([id, label]) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveTab(id)}
                      className={`relative flex items-center px-3 text-[12px] font-medium transition-colors duration-150 ${
                        active
                          ? 'text-[#ece9e2]'
                          : 'text-[#938e85] hover:text-[#ece9e2]'
                      }`}
                    >
                      {label}
                      {id === 'build-planner' && sniperUnreadCount > 0 && (
                        <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#4eae80] px-1 font-mono-num text-[9px] font-semibold text-[#111110]">
                          {sniperUnreadCount > 9 ? '9+' : sniperUnreadCount}
                        </span>
                      )}
                      {active && (
                        <span className="absolute right-2 bottom-0 left-2 h-[2px] rounded-t-full bg-[#c99c5e]" />
                      )}
                    </button>
                  );
                })}
              </div>
              <span className="hidden text-[11px] text-[#747068] md:inline">
                {settings.locale === 'fr'
                  ? 'Outils locaux en lecture seule · non affilié à Grinding Gear Games'
                  : 'Read-only local companion tools · not affiliated with Grinding Gear Games'}
              </span>
            </div>

            <div className="min-h-0 flex-1 overflow-hidden">
              {activeTab === 'session' && (
                <SessionTrackerView
                  clientLogPath={settings.clientLogPath}
                  alvaOverview={alvaOverview}
                  league={alvaLeague}
                  locale={settings.locale}
                  hudEnabled={settings.hud.enabled}
                  oauthStatus={oauthStatus}
                  onToggleHud={() => void handleToggleHudQuick()}
                  onOpenSettings={() => setActiveTab('settings')}
                  onOpenAccount={() => setActiveTab('oauth-profile')}
                />
              )}
              {activeTab === 'tools' && (
                <ToolsRegexView
                  locale={settings.locale}
                  priceCheckHotkey={settings.hotkeys.priceCheck}
                />
              )}
              {activeTab === 'build-planner' && (
                <BuildPlannerView
                  poe2DocsPath={settings.poe2DocsPath}
                  locale={settings.locale}
                  isOverlay={isOverlay}
                  externalBuildToImport={externalBuildToImport}
                  onConsumedExternalBuild={() => setExternalBuildToImport(null)}
                  externalSubTab={externalBuildSubTab}
                  onConsumedExternalSubTab={() => setExternalBuildSubTab(null)}
                />
              )}
              {activeTab === 'loot-filters' && (
                <LootFiltersView
                  poe2DocsPath={settings.poe2DocsPath}
                  alvaOverview={alvaOverview}
                  oauthConnected={oauthStatus.connected}
                  locale={settings.locale}
                />
              )}
            </div>
          </div>
        )}

        {activeTab === 'oauth-profile' && (
          <AccountView
            settings={settings}
            onSaveSettings={handleSaveSettings}
            onOAuthStatusChanged={setOAuthStatus}
            onExportCharacterToBuild={(b) => {
              setExternalBuildToImport(b);
              setActiveTab('build-planner');
            }}
            locale={settings.locale}
          />
        )}

        {activeTab === 'news' && (
          <NewsPatchesView
            payload={poeNews}
            loading={newsLoading}
            error={newsError}
            onRefresh={() => void loadPoe2News(true)}
            locale={settings.locale}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            onSave={handleSaveSettings}
            releaseInfo={releaseInfo}
            onReleaseInfoUpdate={setReleaseInfo}
            onOpenUpdateModal={() => {
              if (isOverlay) {
                void focusMainWindow('settings').catch(() => {});
              } else {
                setUpdateModalOpen(true);
              }
            }}
          />
        )}
          </Suspense>
        </ErrorBoundary>

        <Suspense fallback={null}>
        {updateModalOpen && (
          <UpdateModal
            open={updateModalOpen}
            releaseInfo={releaseInfo}
            locale={settings.locale}
            onClose={handleCloseUpdateModal}
          />
        )}

        {browserToast && (
          <div
            role="status"
            aria-live="polite"
            className={`fixed right-4 bottom-6 z-50 w-80 rounded-lg border border-[var(--nx-border-strong)] border-l-2 bg-[#1a1a18]/96 px-3.5 py-2.5 text-xs shadow-2xl backdrop-blur-md ${
              browserToast.severity === 'critical'
                ? 'border-l-[#d85c5c]'
                : browserToast.severity === 'profit'
                  ? 'border-l-[#4eae80]'
                  : browserToast.severity === 'warning'
                    ? 'border-l-[#d69a47]'
                    : 'border-l-[#c99c5e]'
            }`}
          >
            <div className="flex items-center gap-2 text-[12px] font-semibold text-[#ece9e2]">
              {browserToast.kind === 'blood_moon' ? (
                <Flame className="h-3.5 w-3.5 shrink-0 text-[#d85c5c]" />
              ) : browserToast.kind === 'price_alert' ? (
                <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[#4eae80]" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#c99c5e]" />
              )}
              <span>{browserToast.title}</span>
            </div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#b5b0a6]">{browserToast.message}</p>
          </div>
        )}

        {paletteOpen && (
          <CommandPaletteModal
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            locale={settings.locale}
            isOverlay={isOverlay}
            hudEnabled={settings.hud.enabled}
            alvaOverview={alvaOverview}
            castlesSnap={castlesSnap}
            warLeague={warLeague}
            onSelectTab={setActiveTab}
            onSelectAlvaItem={handleSelectAlvaItemFromPalette}
            onJumpToCastle={handleJumpToCastle}
            onOpenPob2Audit={handleOpenPob2Audit}
            onToggleHud={() => void handleToggleHudQuick()}
            onOpenOverlay={() => void showOverlay(activeTab)}
            onToggleLocale={() => void handleQuickLocaleToggle()}
            onTryDemoPriceCheck={handleTryDemoPriceCheck}
          />
        )}

        {guideOpen && (
          <WelcomeGuideModal
            open={guideOpen}
            settings={settings}
            onClose={() => setGuideOpen(false)}
            onUpdateSettings={async (next) => {
              await handleSaveSettings(next);
              setAlvaLeague(next.defaultAlvaLeague);
              setWarLeague(next.defaultWarLeague);
            }}
            onJumpToTab={(tab) => setActiveTab(tab)}
            onTryDemoPriceCheck={handleTryDemoPriceCheck}
          />
        )}
        </Suspense>
      </main>
    </div>
  );
};
