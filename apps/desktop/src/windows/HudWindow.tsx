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
  clearSessionLedger,
  dismissHudWhisper,
  loadSessionLedger,
  subscribeSessionLedger,
  toggleConfirmedSaleWhisper,
  type SessionLedgerState,
} from '../lib/sessionLedger';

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
        dot: 'bg-[#747068]',
        pill: 'bg-white/[0.04] text-[#938e85] ring-1 ring-white/10',
        chrono: 'text-[#938e85]',
        tag: settings.locale === 'fr' ? 'SYNCHRO...' : 'SYNCING...',
      };
    }
    if (!gameRunning) {
      return {
        dot: 'bg-[#747068]',
        pill: 'bg-white/[0.05] text-[#938e85] ring-1 ring-white/10',
        chrono: 'text-[#938e85]',
        tag: t.hud.gameClosed,
      };
    }
    if (awaitingFreshLog) {
      return {
        dot: 'bg-[#c99c5e]',
        pill: 'bg-[#c99c5e]/14 text-[#e5c799] ring-1 ring-[#c99c5e]/35',
        chrono: 'text-[#b5b0a6]',
        tag: settings.locale === 'fr' ? 'LANCÉ' : 'LAUNCHED',
      };
    }
    if (summary.isAfk) {
      return {
        dot: 'bg-[#d69a47]',
        pill: 'bg-[#d69a47]/16 text-[#ebd09f] ring-1 ring-[#d69a47]/35',
        chrono: 'text-[#ebd09f]',
        tag: t.hud.afk,
      };
    }
    if (summary.currentZoneKind === 'boss') {
      return {
        dot: 'bg-[#c482d8] animate-pulse',
        pill: 'bg-[#c482d8]/16 text-[#e4c6ef] ring-1 ring-[#c482d8]/35',
        chrono: 'text-[#e4c6ef]',
        tag: summary.currentZoneWaystoneTier ? `BOSS T${summary.currentZoneWaystoneTier}` : t.hud.inBoss,
      };
    }
    if (summary.currentZoneKind === 'map') {
      return {
        dot: 'bg-[#4eae80] animate-pulse',
        pill: 'bg-[#4eae80]/16 text-[#9fdcb9] ring-1 ring-[#4eae80]/35',
        chrono: 'text-[#9fdcb9]',
        tag: summary.currentZoneWaystoneTier ? `T${summary.currentZoneWaystoneTier}` : t.hud.inMap,
      };
    }
    if (summary.currentZoneKind === 'campaign') {
      return {
        dot: 'bg-[#6b9bc3] animate-pulse',
        pill: 'bg-[#6b9bc3]/16 text-[#b3d1e9] ring-1 ring-[#6b9bc3]/35',
        chrono: 'text-[#b3d1e9]',
        tag: summary.currentZoneLevel ? `Lv ${summary.currentZoneLevel}` : t.hud.inCampaign,
      };
    }
    return {
      dot: 'bg-[#938e85]',
      pill: 'bg-white/[0.06] text-[#ece9e2] ring-1 ring-white/10',
      chrono: 'text-[#ece9e2]',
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
      ? 'text-[#4eae80]'
      : summary.hideoutRatioPct <= 35
        ? 'text-[#ece9e2]'
        : 'text-[#d85c5c]';

  const inTauri = isTauriRuntime();

  return (
    <div
      className={
        inTauri
          ? 'flex h-full w-full flex-col justify-start p-1.5 select-none'
          : 'flex h-full w-full items-start justify-start bg-[#111110] p-6 select-none'
      }
      style={{ opacity: settings.hud.opacity }}
    >
      <div
        className={`flex flex-col justify-between gap-1.5 rounded-[10px] border border-[var(--nx-border-strong)] bg-[#141412]/94 px-3 py-2 shadow-2xl backdrop-blur-md ${
          inTauri ? 'w-full' : 'w-[424px]'
        }`}
      >
        {/* Top Header Strip (Draggable when unlocked) */}
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div
            onMouseDown={() => {
              if (!locked) void startDraggingCurrentWindow();
            }}
            className={`flex min-w-0 items-center gap-1.5 font-display font-semibold text-[#ece9e2] ${
              locked ? 'cursor-default' : 'cursor-move'
            }`}
          >
            {locked ? (
              <Lock className="h-3 w-3 shrink-0 text-[#747068]" />
            ) : (
              <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-[#938e85]" />
            )}
            <span className="truncate">{snapshot?.league || settings.defaultWarLeague}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 font-mono-num">
            {bloodMoons > 0 && (
              <span className="animate-blood-pulse flex items-center gap-0.5 rounded-md bg-[#d85c5c]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#f0b4b4] ring-1 ring-[#d85c5c]/50">
                <Flame className="h-2.5 w-2.5" /> {bloodMoons}
              </span>
            )}
            {attacks > 0 && (
              <span className="flex items-center gap-0.5 rounded-md bg-[#d69a47]/18 px-1.5 py-0.5 text-[10px] font-semibold text-[#ebd09f] ring-1 ring-[#d69a47]/45">
                <Swords className="h-2.5 w-2.5" /> {attacks}
              </span>
            )}
            {settings.hud.showWatchedCount && (
              <span className="text-[10px] text-[#938e85]">
                {t.hud.watched} <strong className="text-[#ece9e2]">{watchCount}</strong>
              </span>
            )}
            {!locked && (
              <div className="flex items-center gap-0.5 pl-0.5">
                {showSessionTimer && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        clearSessionLedger();
                        void resetSession();
                      }}
                      title={t.hud.resetSession}
                      className="rounded-md p-1 text-[#938e85] transition-colors hover:bg-white/10 hover:text-[#ece9e2]"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void focusMainWindow('session')}
                      title={t.hud.openSession}
                      className="rounded-md p-1 text-[#938e85] transition-colors hover:bg-white/10 hover:text-[#7fd1a8]"
                    >
                      <Timer className="h-3 w-3" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void focusMainWindow()}
                  title={t.hud.openCommand}
                  className="rounded-md p-1 text-[#938e85] transition-colors hover:bg-white/10 hover:text-[#ece9e2]"
                >
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Middle Strip: Live Map & Session Chrono (Client.txt) */}
        {showSessionTimer && (
          <div className="rounded-md border border-[var(--nx-border)] bg-[#1a1a18]/90 px-2.5 py-1.5">
            {!logFound ? (
              <div className="flex items-center justify-between font-mono-num text-[10.5px] text-[#747068]">
                <span className="flex items-center gap-1.5">
                  <Timer className="h-3 w-3 text-[#938e85]" />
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
                      className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono-num text-[9.5px] font-semibold uppercase ${zoneVisual.pill}`}
                    >
                      {zoneVisual.tag}
                    </span>
                    <span className="truncate text-[11.5px] font-medium text-[#ece9e2]">
                      {summary.currentZone || '—'}
                    </span>
                    {!summary.currentZoneIsHideout && summary.currentZonePortals > 1 && (
                      <span className="shrink-0 font-mono-num text-[9.5px] text-[#8db9dd]">
                        ×{summary.currentZonePortals}P
                      </span>
                    )}
                  </div>
                  <span
                    className={`shrink-0 font-mono-num text-sm font-semibold tracking-tight tabular-nums ${zoneVisual.chrono}`}
                  >
                    {formatClockDuration(liveZoneSec)}
                  </span>
                </div>

                <div className="mt-1 flex items-center justify-between gap-2 font-mono-num text-[10px] text-[#938e85]">
                  <div className="flex items-center gap-2.5">
                    <span>
                      {t.hud.maps} <strong className="text-[#ece9e2]">{summary.totalMapsRun}</strong>
                    </span>
                    <span>
                      {t.hud.avg}{' '}
                      <strong className="text-[#7fd1a8]">
                        {summary.avgMapDurationSec > 0
                          ? formatClockDuration(summary.avgMapDurationSec)
                          : '—'}
                      </strong>
                    </span>
                    <span className="text-[#ece9e2]">
                      {summary.mapsPerHour > 0 ? `${summary.mapsPerHour.toFixed(1)}${t.hud.perHour}` : '—'}
                    </span>
                    {profit.totalDivine > 0 && (
                      <span
                        title={`${profit.totalDivine.toFixed(2)} Div · ${profit.exaltedPerMap} Ex/map`}
                        className="inline-flex items-center gap-0.5 font-semibold text-[#eed49f]"
                      >
                        <Coins className="h-2.5 w-2.5 text-[#c99c5e]" />
                        {profit.divPerHour.toFixed(1)} D/h
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span>
                      {t.hud.hideoutShort}{' '}
                      <strong className={hideoutColor}>{summary.hideoutRatioPct}%</strong>
                    </span>
                    {summary.deathsCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 font-semibold text-[#d85c5c]">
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
            <div className="flex items-center justify-between gap-2 text-[11px]">
              {summaries.map((fs) => (
                <div key={fs.faction} className="flex items-center gap-1.5">
                  <FactionSigil faction={fs.faction} className="h-3 w-3" />
                  <span className="text-[10.5px] font-medium text-[#b5b0a6]">{fs.faction}</span>
                  <span className="font-mono-num font-semibold text-[#ece9e2]">{fs.castles}</span>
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

        {/* Incoming Trade Whisper Companion Strip (ToS-safe clipboard replies + Stash Coords) */}
        {showSessionTimer && activeTradeWhisper && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-[#c99c5e]/40 bg-[#1a1814]/95 px-2.5 py-1 text-[10px]">
            <div className="flex min-w-0 items-center gap-1.5 font-mono-num">
              <MessageSquare className="h-3 w-3 shrink-0 text-[#c99c5e]" />
              <span className="truncate font-sans font-semibold text-[#ece9e2]">
                {activeTradeWhisper.tradeItem || activeTradeWhisper.player}
              </span>
              {activeTradeWhisper.tradePrice && (
                <span className="shrink-0 font-semibold text-[#eed49f]">
                  {activeTradeWhisper.tradePrice}
                </span>
              )}
              {activeTradeWhisper.stashTab && (
                <span className="shrink-0 rounded bg-[#c99c5e]/16 px-1 py-0.5 text-[9px] text-[#e5c799]">
                  {activeTradeWhisper.stashTab}
                  {activeTradeWhisper.stashX !== undefined && activeTradeWhisper.stashY !== undefined
                    ? ` (${activeTradeWhisper.stashX},${activeTradeWhisper.stashY})`
                    : ''}
                </span>
              )}
            </div>
            {!locked && (
              <div className="flex shrink-0 items-center gap-1 font-mono-num text-[9.5px]">
                <button
                  type="button"
                  onClick={() => handleHudCopy('inv', `/invite ${activeTradeWhisper.player}`)}
                  className="rounded border border-[rgba(245,240,230,0.12)] bg-[#131311] px-1.5 py-0.5 text-[#ece9e2] hover:border-[#c99c5e]/55"
                >
                  {hudCopied === 'inv' ? '✓' : 'Inv'}
                </button>
                <button
                  type="button"
                  onClick={() => handleHudCopy('trd', `/tradewith ${activeTradeWhisper.player}`)}
                  className="rounded border border-[rgba(245,240,230,0.12)] bg-[#131311] px-1.5 py-0.5 text-[#b5b0a6] hover:border-[#c99c5e]/55 hover:text-[#ece9e2]"
                >
                  {hudCopied === 'trd' ? '✓' : 'Trd'}
                </button>
                <button
                  type="button"
                  onClick={() => toggleConfirmedSaleWhisper(activeTradeWhisper.id)}
                  title={settings.locale === 'fr' ? 'Marquer vendu (+Div/h)' : 'Mark sold (+Div/h)'}
                  className="inline-flex items-center gap-0.5 rounded border border-[#4eae80]/45 bg-[#4eae80]/16 px-1.5 py-0.5 font-semibold text-[#7fd1a8] hover:bg-[#4eae80]/25"
                >
                  <Check className="h-2.5 w-2.5" />
                </button>
                <button
                  type="button"
                  onClick={() => dismissHudWhisper(activeTradeWhisper.id)}
                  aria-label="Dismiss whisper"
                  className="rounded p-0.5 text-[#747068] hover:text-[#ece9e2]"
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
