import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  FACTION_COLORS,
  computeFactionSummaries,
  computeSessionProfitSummary,
  formatClockDuration,
  getDictionary,
  isBloodMoonActive,
  isUnderAttack,
  type AlertNotification,
  type AlvaOverviewPayload,
  type AppSettings,
  type CastlesSnapshot,
} from '@poe2-nexus/shared';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  Check,
  Coins,
  ExternalLink,
  Flame,
  GripHorizontal,
  Lock,
  MessageSquare,
  RotateCcw,
  Skull,
  Swords,
  Timer,
  TrendingUp,
  X,
} from 'lucide-react';
import { FactionSigil } from '../components/chrome/Sigils';
import { useSessionTracker } from '../hooks/useSessionTracker';
import {
  copyClipboardText,
  fetchAlvaOverview,
  fetchCastlesLatest,
  focusMainWindow,
  isTauriRuntime,
  listWatchedCastles,
  loadSettings,
  loadSharedAlvaRates,
  mergeSettings,
  saveHudPosition,
  saveSharedAlvaRates,
  startDraggingCurrentWindow,
  subscribeOverlayVisibility,
  subscribeSharedAlvaRates,
  subscribeTauriEvent,
  type DesktopAppSettings,
} from '../lib/bridge';
import {
  addSessionLootDrop,
  clearSessionLedger,
  dismissHudWhisper,
  loadSessionLedger,
  subscribeSessionLedger,
  toggleConfirmedSaleWhisper,
  type SessionLedgerState,
} from '../lib/sessionLedger';

function formatHudPaceDelta(deltaSec: number): string {
  if (deltaSec === 0) return '0s';
  const sign = deltaSec < 0 ? '-' : '+';
  const abs = Math.abs(deltaSec);
  if (abs < 60) return `${sign}${abs}s`;
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  return `${sign}${mins}m${secs > 0 ? `${String(secs).padStart(2, '0')}s` : ''}`;
}

export const HudWindow: React.FC = () => {
  const [settings, setSettings] = useState<DesktopAppSettings>(() => mergeSettings(DEFAULT_SETTINGS));
  const [snapshot, setSnapshot] = useState<CastlesSnapshot | null>(null);
  const [alvaRates, setAlvaRates] = useState<AlvaOverviewPayload['coreRates'] | undefined>(() => {
    const cached = loadSharedAlvaRates(DEFAULT_SETTINGS.defaultAlvaLeague);
    return cached?.coreRates;
  });
  const [ledger, setLedger] = useState<SessionLedgerState>(() => loadSessionLedger());
  const [hudCopied, setHudCopied] = useState<string | null>(null);
  const [watchCount, setWatchCount] = useState(0);
  const [locked, setLocked] = useState(false);
  const [hudVisible, setHudVisible] = useState(!isTauriRuntime());
  const [whisperTick, setWhisperTick] = useState(0);
  const [confirmResetArmed, setConfirmResetArmed] = useState(false);
  const [quickDropSaved, setQuickDropSaved] = useState(false);
  const [hudAlert, setHudAlert] = useState<AlertNotification | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const hudVisibleRef = useRef(hudVisible);
  hudVisibleRef.current = hudVisible;
  const lastAlvaFetchRef = useRef<number>(0);
  const castlesInFlightRef = useRef(false);
  const alvaInFlightRef = useRef(false);
  const hudCopyTimerRef = useRef<number | null>(null);
  const resetConfirmTimerRef = useRef<number | null>(null);
  const quickDropTimerRef = useRef<number | null>(null);
  const hudAlertTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const unsubLedger = subscribeSessionLedger(setLedger);
    const unsubRates = subscribeSharedAlvaRates((snap) => {
      if (snap.league === settingsRef.current.defaultAlvaLeague) {
        setAlvaRates(snap.coreRates);
        lastAlvaFetchRef.current = Date.now();
      }
    });
    return () => {
      unsubLedger();
      unsubRates();
      if (hudCopyTimerRef.current !== null) window.clearTimeout(hudCopyTimerRef.current);
      if (resetConfirmTimerRef.current !== null) window.clearTimeout(resetConfirmTimerRef.current);
      if (quickDropTimerRef.current !== null) window.clearTimeout(quickDropTimerRef.current);
      if (hudAlertTimerRef.current !== null) window.clearTimeout(hudAlertTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const fetchAlvaRatesIfNeeded = async (s: DesktopAppSettings, force = false) => {
      const cached = loadSharedAlvaRates(s.defaultAlvaLeague);
      if (!force && cached && Date.now() - cached.updatedAtMs < 15 * 60 * 1000) {
        if (active) setAlvaRates(cached.coreRates);
        lastAlvaFetchRef.current = cached.updatedAtMs;
        return;
      }
      try {
        const ov = await fetchAlvaOverview(s.defaultAlvaLeague, 12, s.workerUrl);
        if (!active) return;
        setAlvaRates(ov.coreRates);
        lastAlvaFetchRef.current = Date.now();
        saveSharedAlvaRates(ov.league, ov.coreRates);
      } catch {
        // keep last known rates
      }
    };

    void (async () => {
      try {
        const [sRes, wRes] = await Promise.allSettled([loadSettings(), listWatchedCastles()]);
        if (!active) return;
        const s = sRes.status === 'fulfilled' ? sRes.value : mergeSettings(DEFAULT_SETTINGS);
        settingsRef.current = s;
        setSettings(s);
        setLocked(s.hud.locked);
        const initialVisible = !isTauriRuntime() ? true : s.hud.enabled;
        setHudVisible(initialVisible);
        hudVisibleRef.current = initialVisible;
        if (wRes.status === 'fulfilled') setWatchCount(wRes.value.length);

        const cached = loadSharedAlvaRates(s.defaultAlvaLeague);
        if (cached) {
          setAlvaRates(cached.coreRates);
          lastAlvaFetchRef.current = cached.updatedAtMs;
        }
        // Visibility-gated effect below handles the single initial + periodic fetch when HUD becomes visible
      } catch {
        // fail-soft on startup
      }
    })();

    const unsubs: (() => void)[] = [];
    const registerUnsub = (p: Promise<() => void>) => {
      void p
        .then((fn) => {
          if (!active) fn();
          else unsubs.push(fn);
        })
        .catch(() => {});
    };

    registerUnsub(
      subscribeOverlayVisibility((payload) => {
        if (!active || payload.label !== 'hud') return;
        setHudVisible(payload.visible);
        hudVisibleRef.current = payload.visible;
      })
    );
    registerUnsub(
      subscribeTauriEvent<CastlesSnapshot>('nexus://castles-updated', (snap) => {
        if (!active) return;
        if (snap.league === settingsRef.current.defaultWarLeague) {
          setSnapshot(snap);
        }
      })
    );
    registerUnsub(
      subscribeTauriEvent<Partial<AppSettings>>('nexus://settings-updated', (raw) => {
        if (!active || !raw) return;
        const prev = settingsRef.current;
        const s = mergeSettings(raw, prev);
        const leagueOrWorkerChanged =
          s.defaultWarLeague !== prev.defaultWarLeague || s.workerUrl !== prev.workerUrl;
        const alvaChanged =
          s.defaultAlvaLeague !== prev.defaultAlvaLeague || s.workerUrl !== prev.workerUrl;
        setSettings(s);
        setLocked(s.hud.locked);
        if (isTauriRuntime()) {
          setHudVisible(s.hud.enabled);
          hudVisibleRef.current = s.hud.enabled;
        }
        if (leagueOrWorkerChanged && hudVisibleRef.current) {
          void fetchCastlesLatest(s.defaultWarLeague, s.workerUrl)
            .then((snap) => {
              if (active) setSnapshot(snap);
            })
            .catch(() => {});
        }
        if (alvaChanged && hudVisibleRef.current) {
          void fetchAlvaRatesIfNeeded(s, true);
        }
      })
    );
    registerUnsub(
      subscribeTauriEvent<{ locked: boolean; visible?: boolean }>('nexus://hud-lock-changed', (p) => {
        if (!active) return;
        setLocked(p.locked);
        if (typeof p.visible === 'boolean') {
          setHudVisible(p.visible);
          hudVisibleRef.current = p.visible;
        }
      })
    );
    registerUnsub(
      subscribeTauriEvent<unknown>('nexus://watches-updated', () => {
        void listWatchedCastles()
          .then((w) => {
            if (active) setWatchCount(w.length);
          })
          .catch(() => {});
      })
    );
    registerUnsub(
      subscribeTauriEvent<AlertNotification>('nexus://toast', (notif) => {
        if (!active || !notif) return;
        if (settingsRef.current.hud.showAlerts === false) return;
        if (notif.kind !== 'price_alert' && !notif.id?.startsWith('sniper:')) return;
        setHudAlert(notif);
        if (hudAlertTimerRef.current !== null) {
          window.clearTimeout(hudAlertTimerRef.current);
        }
        hudAlertTimerRef.current = window.setTimeout(() => {
          if (active) setHudAlert(null);
          hudAlertTimerRef.current = null;
        }, 8000);
      })
    );

    // Persist HUD (x, y) coordinates via lightweight saveHudPosition (never toggles HUD visibility or re-registers hotkeys!)
    let moveTimer: number | null = null;
    if (isTauriRuntime()) {
      registerUnsub(
        getCurrentWindow().onMoved(({ payload }) => {
          if (moveTimer) window.clearTimeout(moveTimer);
          moveTimer = window.setTimeout(() => {
            if (!active) return;
            const cur = settingsRef.current;
            if (cur.hud.x === payload.x && cur.hud.y === payload.y) return;
            settingsRef.current = {
              ...cur,
              hud: { ...cur.hud, x: payload.x, y: payload.y },
            };
            void saveHudPosition(payload.x, payload.y).catch(() => {});
          }, 400);
        })
      );
    }

    return () => {
      active = false;
      if (moveTimer) window.clearTimeout(moveTimer);
      if (hudAlertTimerRef.current !== null) {
        window.clearTimeout(hudAlertTimerRef.current);
        hudAlertTimerRef.current = null;
      }
      unsubs.forEach((fn) => fn());
    };
  }, []);

  // When HUD transitions to visible (or every 15m while visible), ensure live Castles & Alva rates stay fresh
  useEffect(() => {
    if (!hudVisible) return;
    let active = true;
    const ensureFresh = () => {
      const s = settingsRef.current;
      if (!snapshotRef.current && !castlesInFlightRef.current) {
        castlesInFlightRef.current = true;
        void fetchCastlesLatest(s.defaultWarLeague, s.workerUrl)
          .then((snap) => {
            if (active) setSnapshot(snap);
          })
          .catch(() => {})
          .finally(() => {
            castlesInFlightRef.current = false;
          });
      }
      if (!alvaInFlightRef.current && Date.now() - lastAlvaFetchRef.current >= 15 * 60 * 1000) {
        const cached = loadSharedAlvaRates(s.defaultAlvaLeague);
        if (cached && Date.now() - cached.updatedAtMs < 15 * 60 * 1000) {
          setAlvaRates(cached.coreRates);
          lastAlvaFetchRef.current = cached.updatedAtMs;
        } else {
          alvaInFlightRef.current = true;
          void fetchAlvaOverview(s.defaultAlvaLeague, 12, s.workerUrl)
            .then((ov) => {
              if (!active) return;
              setAlvaRates(ov.coreRates);
              lastAlvaFetchRef.current = Date.now();
              saveSharedAlvaRates(ov.league, ov.coreRates);
            })
            .catch(() => {})
            .finally(() => {
              alvaInFlightRef.current = false;
            });
        }
      }
    };
    ensureFresh();
    const id = window.setInterval(ensureFresh, 15 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [hudVisible]);

  const showSessionTimer = settings.hud.showSessionTimer ?? true;
  const showFactions = settings.hud.showFactions ?? true;
  const showAlerts = settings.hud.showAlerts ?? true;

  // Metadata-gated Client.txt stream/tail + 1s live chrono (completely idle when HUD is hidden or PoE2 is closed!)
  const {
    summary,
    liveZoneSec,
    liveSessionSec,
    gameRunning,
    gameStatusReady,
    awaitingFreshLog,
    logFound,
    resetSession,
  } = useSessionTracker({
    clientLogPath: settings.clientLogPath,
    enabled: hudVisible && showSessionTimer,
    pollIntervalMs: 2000,
  });

  // Independent 30s tick so 5-min trade whisper auto-expiry still fires even when liveSessionSec === 0 (e.g. after reset)
  useEffect(() => {
    if (!hudVisible || !gameRunning || summary.whispers.length === 0) return;
    const id = window.setInterval(() => setWhisperTick((n) => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, [hudVisible, gameRunning, summary.whispers.length]);

  const confirmedSaleSet = useMemo(
    () => new Set(ledger.confirmedWhisperIds),
    [ledger.confirmedWhisperIds]
  );
  const dismissedWhisperSet = useMemo(
    () => new Set(ledger.dismissedHudWhisperIds),
    [ledger.dismissedHudWhisperIds]
  );

  const profit = useMemo(
    () =>
      computeSessionProfitSummary(
        summary,
        confirmedSaleSet,
        ledger.manualDrops,
        alvaRates,
        liveSessionSec
      ),
    [summary, confirmedSaleSet, ledger.manualDrops, alvaRates, liveSessionSec]
  );

  // Rolling 5-map pace trend vs session average (negative = faster recent pace)
  const recentFiveDeltaSec = useMemo(() => {
    if (summary.avgMapDurationSec <= 0) return null;
    const completed = summary.mapRuns.filter(
      (r) =>
        r.kind !== 'campaign' &&
        r.status === 'completed' &&
        r.activeDurationSec >= 10 &&
        r.activeDurationSec <= 7200
    );
    if (completed.length < 5) return null;
    const last5 = completed.slice(0, 5);
    const avg5 = last5.reduce((acc, r) => acc + r.activeDurationSec, 0) / last5.length;
    return Math.round(avg5 - summary.avgMapDurationSec);
  }, [summary.mapRuns, summary.avgMapDurationSec]);

  const handleQuickDivineDrop = () => {
    addSessionLootDrop('Divine Orb', 1, 'divine');
    setQuickDropSaved(true);
    if (quickDropTimerRef.current !== null) window.clearTimeout(quickDropTimerRef.current);
    quickDropTimerRef.current = window.setTimeout(() => {
      setQuickDropSaved(false);
      quickDropTimerRef.current = null;
    }, 1200);
  };

  const dismissHudAlert = () => {
    if (hudAlertTimerRef.current !== null) {
      window.clearTimeout(hudAlertTimerRef.current);
      hudAlertTimerRef.current = null;
    }
    setHudAlert(null);
  };

  // Surface the newest unconfirmed incoming trade whisper from the last 5 minutes right on the Mini-HUD
  const activeTradeWhisper = useMemo(() => {
    void whisperTick;
    if (!gameRunning) return null;
    const cutoffMs = Date.now() - 5 * 60 * 1000;
    for (const w of summary.whispers) {
      if (w.direction !== 'in' || !w.isTrade) continue;
      if (dismissedWhisperSet.has(w.id) || confirmedSaleSet.has(w.id)) continue;
      const ts = Date.parse(w.timestamp);
      if (Number.isFinite(ts) && ts >= cutoffMs) {
        return w;
      }
    }
    return null;
  }, [gameRunning, summary.whispers, dismissedWhisperSet, confirmedSaleSet, whisperTick]);

  const handleResetButtonClick = () => {
    if (!confirmResetArmed) {
      setConfirmResetArmed(true);
      if (resetConfirmTimerRef.current !== null) window.clearTimeout(resetConfirmTimerRef.current);
      resetConfirmTimerRef.current = window.setTimeout(() => {
        setConfirmResetArmed(false);
        resetConfirmTimerRef.current = null;
      }, 3500);
      return;
    }
    if (resetConfirmTimerRef.current !== null) {
      window.clearTimeout(resetConfirmTimerRef.current);
      resetConfirmTimerRef.current = null;
    }
    setConfirmResetArmed(false);
    clearSessionLedger();
    void resetSession();
  };

  useEffect(() => {
    if (locked && confirmResetArmed) setConfirmResetArmed(false);
  }, [locked, confirmResetArmed]);

  const handleHudCopy = (tag: string, cmd: string) => {
    void copyClipboardText(cmd).catch(() => {});
    setHudCopied(tag);
    if (hudCopyTimerRef.current !== null) window.clearTimeout(hudCopyTimerRef.current);
    hudCopyTimerRef.current = window.setTimeout(() => {
      setHudCopied((cur) => (cur === tag ? null : cur));
      hudCopyTimerRef.current = null;
    }, 1100);
  };

  const t = getDictionary(settings.locale);
  const castles = snapshot?.data || [];
  const summaries = useMemo(() => computeFactionSummaries(castles), [castles]);
  const bloodMoons = useMemo(() => castles.filter(isBloodMoonActive).length, [castles]);
  const attacks = useMemo(() => castles.filter(isUnderAttack).length, [castles]);

  const zoneVisual = useMemo(() => {
    if (!gameStatusReady) {
      return {
        dot: 'bg-ink-3',
        pill: 'bg-white/[0.04] text-ink-3 ring-1 ring-white/10',
        chrono: 'text-ink-3',
        tag: settings.locale === 'fr' ? 'SYNCHRO...' : 'SYNCING...',
      };
    }
    if (!gameRunning) {
      return {
        dot: 'bg-ink-3',
        pill: 'bg-white/[0.05] text-ink-3 ring-1 ring-white/10',
        chrono: 'text-ink-3',
        tag: t.hud.gameClosed,
      };
    }
    if (awaitingFreshLog) {
      return {
        dot: 'bg-accent',
        pill: 'bg-accent/14 text-accent-hi ring-1 ring-accent/35',
        chrono: 'text-ink-2',
        tag: settings.locale === 'fr' ? 'LANCÉ' : 'LAUNCHED',
      };
    }
    if (summary.isAfk) {
      return {
        dot: 'bg-warn',
        pill: 'bg-warn/16 text-accent-hi ring-1 ring-warn/35',
        chrono: 'text-accent-hi',
        tag: t.hud.afk,
      };
    }
    if (summary.currentZoneKind === 'boss') {
      return {
        dot: 'bg-boss animate-pulse',
        pill: 'bg-boss/16 text-boss-hi ring-1 ring-boss/35',
        chrono: 'text-boss-hi',
        tag: summary.currentZoneWaystoneTier ? `BOSS T${summary.currentZoneWaystoneTier}` : t.hud.inBoss,
      };
    }
    if (summary.currentZoneKind === 'map') {
      return {
        dot: 'bg-gain animate-pulse',
        pill: 'bg-gain/16 text-gain-hi ring-1 ring-gain/35',
        chrono: 'text-gain-hi',
        tag: summary.currentZoneWaystoneTier ? `T${summary.currentZoneWaystoneTier}` : t.hud.inMap,
      };
    }
    if (summary.currentZoneKind === 'campaign') {
      return {
        dot: 'bg-info animate-pulse',
        pill: 'bg-info/16 text-info-hi ring-1 ring-info/35',
        chrono: 'text-info-hi',
        tag: summary.currentZoneLevel ? `Lv ${summary.currentZoneLevel}` : t.hud.inCampaign,
      };
    }
    return {
      dot: 'bg-ink-3',
      pill: 'bg-white/[0.06] text-ink ring-1 ring-white/10',
      chrono: 'text-ink',
      tag: summary.currentZoneKind === 'town' ? t.hud.inTown : t.hud.inHideout,
    };
  }, [
    gameStatusReady,
    gameRunning,
    awaitingFreshLog,
    settings.locale,
    summary.isAfk,
    summary.currentZoneKind,
    summary.currentZoneWaystoneTier,
    summary.currentZoneLevel,
    t.hud,
  ]);

  const hideoutColor =
    summary.hideoutRatioPct <= 20
      ? 'text-gain'
      : summary.hideoutRatioPct <= 35
        ? 'text-ink'
        : 'text-loss';

  const inTauri = isTauriRuntime();

  return (
    <div
      className={
        inTauri
          ? 'flex h-full w-full flex-col justify-start p-1.5 select-none'
          : 'flex h-full w-full items-start justify-start bg-ground p-6 select-none'
      }
      style={{ opacity: settings.hud.opacity }}
    >
      <div
        className={`flex flex-col justify-between gap-1.5 rounded-[10px] border border-line-strong bg-inset/94 px-3 py-2 shadow-2xl backdrop-blur-md ${
          inTauri ? 'w-full' : 'w-[424px]'
        }`}
      >
        {/* Top Header Strip (Draggable when unlocked) */}
        <div className="flex items-center justify-between gap-2 text-body">
          <div
            onMouseDown={(e) => {
              if (e.buttons !== 1) return;
              if (!locked) void startDraggingCurrentWindow();
            }}
            className={`flex min-w-0 items-center gap-1.5 font-display font-semibold text-ink ${
              locked ? 'cursor-default' : 'cursor-move'
            }`}
          >
            {locked ? (
              <Lock className="h-3 w-3 shrink-0 text-ink-3" />
            ) : (
              <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-ink-3" />
            )}
            <span className="truncate">{snapshot?.league || settings.defaultWarLeague}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 font-mono-num">
            {bloodMoons > 0 && (
              <span className="animate-blood-pulse flex items-center gap-0.5 rounded-md bg-loss/20 px-1.5 py-0.5 text-small font-semibold text-loss-hi ring-1 ring-loss/50">
                <Flame className="h-2.5 w-2.5" /> {bloodMoons}
              </span>
            )}
            {attacks > 0 && (
              <span className="flex items-center gap-0.5 rounded-md bg-warn/18 px-1.5 py-0.5 text-small font-semibold text-accent-hi ring-1 ring-warn/45">
                <Swords className="h-2.5 w-2.5" /> {attacks}
              </span>
            )}
            {settings.hud.showWatchedCount && (
              <span className="text-small text-ink-3">
                {t.hud.watched} <strong className="text-ink">{watchCount}</strong>
              </span>
            )}
            {!locked && (
              <div className="flex items-center gap-0.5 pl-0.5">
                {showSessionTimer && (
                  <>
                    <button
                      type="button"
                      onClick={handleResetButtonClick}
                      title={
                        confirmResetArmed
                          ? settings.locale === 'fr'
                            ? 'Cliquer encore pour confirmer le reset session & ledger'
                            : 'Click again to confirm session & ledger reset'
                          : t.hud.resetSession
                      }
                      aria-label={
                        confirmResetArmed
                          ? settings.locale === 'fr'
                            ? 'Confirmer le reset session'
                            : 'Confirm session reset'
                          : t.hud.resetSession
                      }
                      className={`rounded-md p-1 transition-colors ${
                        confirmResetArmed
                          ? 'bg-loss/22 text-loss-hi ring-1 ring-loss/50'
                          : 'text-ink-3 hover:bg-white/10 hover:text-ink'
                      }`}
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void focusMainWindow('session')}
                      title={t.hud.openSession}
                      className="rounded-md p-1 text-ink-3 transition-colors hover:bg-white/10 hover:text-gain-hi"
                    >
                      <Timer className="h-3 w-3" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void focusMainWindow()}
                  title={t.hud.openCommand}
                  className="rounded-md p-1 text-ink-3 transition-colors hover:bg-white/10 hover:text-ink"
                >
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Middle Strip: Live Map & Session Chrono (Client.txt) */}
        {showSessionTimer && (
          <div className="rounded-md border border-line bg-surface/90 px-2.5 py-1.5">
            {!logFound ? (
              <div className="flex items-center justify-between font-mono-num text-small text-ink-3">
                <span className="flex items-center gap-1.5">
                  <Timer className="h-3 w-3 text-ink-3" />
                  {t.hud.noClientLog}
                </span>
                <span>00:00</span>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${zoneVisual.dot}`} />
                    <span
                      className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono-num text-micro font-semibold uppercase ${zoneVisual.pill}`}
                    >
                      {zoneVisual.tag}
                    </span>
                    <span className="truncate text-body font-medium text-ink">
                      {summary.currentZone || '—'}
                    </span>
                    {!summary.currentZoneIsHideout && summary.currentZonePortals > 1 && (
                      <span className="shrink-0 font-mono-num text-micro text-info-hi">
                        ×{summary.currentZonePortals}P
                      </span>
                    )}
                  </div>
                  <span
                    className={`shrink-0 font-mono-num text-title font-semibold tracking-tight tabular-nums ${zoneVisual.chrono}`}
                  >
                    {formatClockDuration(liveZoneSec)}
                  </span>
                </div>

                <div className="mt-1 flex items-center justify-between gap-1.5 font-mono-num text-small text-ink-3">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="shrink-0">
                      {t.hud.maps} <strong className="text-ink">{summary.totalMapsRun}</strong>
                    </span>
                    <span className="shrink-0">
                      {t.hud.avg}{' '}
                      <strong className="text-gain-hi">
                        {summary.avgMapDurationSec > 0
                          ? formatClockDuration(summary.avgMapDurationSec)
                          : '—'}
                      </strong>
                    </span>
                    {recentFiveDeltaSec !== null && (
                      <span
                        title={
                          settings.locale === 'fr'
                            ? 'Tendance des 5 dernières maps vs moyenne'
                            : 'Rolling 5-map pace vs session avg'
                        }
                        className={`shrink-0 rounded border px-1 py-0 text-micro font-semibold leading-tight ${
                          recentFiveDeltaSec <= 0
                            ? 'border-gain/40 bg-gain/14 text-gain-hi'
                            : 'border-warn/40 bg-warn/14 text-warn-hi'
                        }`}
                      >
                        {formatHudPaceDelta(recentFiveDeltaSec)}
                      </span>
                    )}
                    <span className="shrink-0 text-ink">
                      {summary.mapsPerHour > 0 ? `${summary.mapsPerHour.toFixed(1)}${t.hud.perHour}` : '—'}
                    </span>
                    {profit.totalDivine > 0 && (
                      <span
                        title={`${profit.totalDivine.toFixed(2)} Div · ${profit.exaltedPerMap} Ex/map`}
                        className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-accent-hi"
                      >
                        <Coins className="h-2.5 w-2.5 text-accent" />
                        {profit.divPerHour.toFixed(1)} D/h
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {!locked && (
                      <button
                        type="button"
                        onClick={handleQuickDivineDrop}
                        title={
                          settings.locale === 'fr'
                            ? 'Enregistrer +1 Divine Orb (+Div/h)'
                            : 'Log +1 Divine Orb (+Div/h)'
                        }
                        aria-label={
                          settings.locale === 'fr'
                            ? 'Enregistrer +1 Divine Orb'
                            : 'Log +1 Divine Orb'
                        }
                        className={`inline-flex items-center gap-0.5 rounded border px-1 py-0 font-mono-num text-micro font-semibold leading-tight transition-colors ${
                          quickDropSaved
                            ? 'border-gain/50 bg-gain/18 text-gain-hi'
                            : 'border-accent/40 bg-inset text-accent-hi hover:bg-accent/16'
                        }`}
                      >
                        {quickDropSaved ? (
                          <>
                            <Check className="h-2.5 w-2.5" />
                            1D
                          </>
                        ) : (
                          '+1D'
                        )}
                      </button>
                    )}
                    <span>
                      {t.hud.hideoutShort}{' '}
                      <strong className={hideoutColor}>{summary.hideoutRatioPct}%</strong>
                    </span>
                    {summary.deathsCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 font-semibold text-loss-hi">
                        <Skull className="h-2.5 w-2.5" />
                        {summary.deathsCount}
                      </span>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* Bottom Strip: War Map Faction Counts & Bar */}
        {showFactions && (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-body">
              {summaries.map((fs) => (
                <div key={fs.faction} className="flex items-center gap-1.5">
                  <FactionSigil faction={fs.faction} className="h-3 w-3" />
                  <span className="text-small font-medium text-ink-2">{fs.faction}</span>
                  <span className="font-mono-num font-semibold text-ink">{fs.castles}</span>
                </div>
              ))}
            </div>

            <div className="flex h-[3px] w-full overflow-hidden rounded-full bg-white/10">
              {summaries.map((fs) => (
                <div
                  key={fs.faction}
                  style={{
                    width: `${fs.share * 100}%`,
                    backgroundColor: FACTION_COLORS[fs.faction].primary,
                  }}
                  className="h-full transition-all duration-500"
                />
              ))}
            </div>
          </div>
        )}

        {/* Ephemeral Price Alert / Upgrade Sniper Banner (auto-hides after 8s, click-to-dismiss) */}
        {showAlerts && hudAlert && (
          <div
            role="status"
            aria-live="polite"
            onClick={!locked ? dismissHudAlert : undefined}
            title={
              !locked
                ? settings.locale === 'fr'
                  ? 'Cliquer pour masquer'
                  : 'Click to dismiss'
                : undefined
            }
            className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1 text-small ${
              hudAlert.severity === 'profit'
                ? 'border-gain/45 bg-gain/14 text-gain-hi'
                : hudAlert.severity === 'warning'
                  ? 'border-warn/45 bg-warn/14 text-warn-hi'
                  : 'border-accent/45 bg-accent/14 text-accent-hi'
            } ${!locked ? 'cursor-pointer' : ''}`}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <TrendingUp className="h-3 w-3 shrink-0" />
              <span className="shrink-0 font-semibold">{hudAlert.title}</span>
              <span className="truncate text-ink-2">{hudAlert.message}</span>
            </div>
            {!locked && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  dismissHudAlert();
                }}
                aria-label={settings.locale === 'fr' ? 'Fermer l’alerte' : 'Dismiss alert'}
                className="shrink-0 rounded p-0.5 text-ink-3 hover:text-ink"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        )}

        {/* Incoming Trade Whisper Companion Strip (ToS-safe clipboard replies + Stash Coords) */}
        {showSessionTimer && activeTradeWhisper && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-accent/40 bg-surface/95 px-2.5 py-1 text-small">
            <div className="flex min-w-0 items-center gap-1.5 font-mono-num">
              <MessageSquare className="h-3 w-3 shrink-0 text-accent" />
              <span className="truncate font-sans font-semibold text-ink">
                {activeTradeWhisper.tradeItem || activeTradeWhisper.player}
              </span>
              {activeTradeWhisper.tradePrice && (
                <span className="shrink-0 font-semibold text-accent-hi">
                  {activeTradeWhisper.tradePrice}
                </span>
              )}
              {activeTradeWhisper.stashTab && (
                <span className="shrink-0 rounded bg-accent/16 px-1 py-0.5 text-micro text-accent-hi">
                  {activeTradeWhisper.stashTab}
                  {activeTradeWhisper.stashX !== undefined && activeTradeWhisper.stashY !== undefined
                    ? ` (${activeTradeWhisper.stashX},${activeTradeWhisper.stashY})`
                    : ''}
                </span>
              )}
            </div>
            {!locked && (
              <div className="flex shrink-0 items-center gap-1 font-mono-num text-micro">
                <button
                  type="button"
                  onClick={() => handleHudCopy('inv', `/invite ${activeTradeWhisper.player}`)}
                  className="rounded border border-line-strong bg-inset px-1.5 py-0.5 text-ink hover:border-accent/55"
                >
                  {hudCopied === 'inv' ? '✓' : 'Inv'}
                </button>
                <button
                  type="button"
                  onClick={() => handleHudCopy('trd', `/tradewith ${activeTradeWhisper.player}`)}
                  className="rounded border border-line-strong bg-inset px-1.5 py-0.5 text-ink-2 hover:border-accent/55 hover:text-ink"
                >
                  {hudCopied === 'trd' ? '✓' : 'Trd'}
                </button>
                <button
                  type="button"
                  onClick={() => toggleConfirmedSaleWhisper(activeTradeWhisper.id)}
                  title={settings.locale === 'fr' ? 'Marquer vendu (+Div/h)' : 'Mark sold (+Div/h)'}
                  className="inline-flex items-center gap-0.5 rounded border border-gain/45 bg-gain/16 px-1.5 py-0.5 font-semibold text-gain-hi hover:bg-gain/25"
                >
                  <Check className="h-2.5 w-2.5" />
                </button>
                <button
                  type="button"
                  onClick={() => dismissHudWhisper(activeTradeWhisper.id)}
                  aria-label="Dismiss whisper"
                  className="rounded p-0.5 text-ink-3 hover:text-ink"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
