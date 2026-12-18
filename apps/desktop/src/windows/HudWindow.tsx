import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  FACTION_COLORS,
  computeFactionSummaries,
  formatClockDuration,
  getDictionary,
  isBloodMoonActive,
  isUnderAttack,
  type AppSettings,
  type CastlesSnapshot,
} from '@poe2-nexus/shared';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  ExternalLink,
  Flame,
  GripHorizontal,
  Lock,
  RotateCcw,
  Skull,
  Swords,
  Timer,
} from 'lucide-react';
import { FactionSigil } from '../components/chrome/Sigils';
import { useSessionTracker } from '../hooks/useSessionTracker';
import {
  fetchCastlesLatest,
  focusMainWindow,
  isTauriRuntime,
  listWatchedCastles,
  loadSettings,
  saveHudPosition,
  startDraggingCurrentWindow,
  subscribeTauriEvent,
} from '../lib/bridge';

export const HudWindow: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [snapshot, setSnapshot] = useState<CastlesSnapshot | null>(null);
  const [watchCount, setWatchCount] = useState(0);
  const [locked, setLocked] = useState(false);
  const [hudVisible, setHudVisible] = useState(!isTauriRuntime());
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    let active = true;
    void (async () => {
      const s = await loadSettings();
      if (!active) return;
      setSettings(s);
      setLocked(s.hud.locked);
      setHudVisible(!isTauriRuntime() ? true : s.hud.enabled);
      const watches = await listWatchedCastles();
      if (active) setWatchCount(watches.length);
      try {
        const snap = await fetchCastlesLatest(s.defaultWarLeague, s.workerUrl);
        if (active) setSnapshot(snap);
      } catch {
        // wait for live push
      }
    })();

    const unsubs: (() => void)[] = [];
    const registerUnsub = (p: Promise<() => void>) => {
      void p.then((fn) => {
        if (!active) fn();
        else unsubs.push(fn);
      });
    };

    registerUnsub(
      subscribeTauriEvent<CastlesSnapshot>('nexus://castles-updated', (snap) => {
        if (!active) return;
        if (snap.league === settingsRef.current.defaultWarLeague) {
          setSnapshot(snap);
        }
      })
    );
    registerUnsub(
      subscribeTauriEvent<AppSettings>('nexus://settings-updated', (s) => {
        if (!active) return;
        const prev = settingsRef.current;
        const leagueOrWorkerChanged =
          s.defaultWarLeague !== prev.defaultWarLeague || s.workerUrl !== prev.workerUrl;
        setSettings(s);
        setLocked(s.hud.locked);
        if (isTauriRuntime()) setHudVisible(s.hud.enabled);
        if (leagueOrWorkerChanged) {
          void fetchCastlesLatest(s.defaultWarLeague, s.workerUrl)
            .then((snap) => {
              if (active) setSnapshot(snap);
            })
            .catch(() => {});
        }
      })
    );
    registerUnsub(
      subscribeTauriEvent<{ locked: boolean; visible?: boolean }>('nexus://hud-lock-changed', (p) => {
        if (!active) return;
        setLocked(p.locked);
        if (typeof p.visible === 'boolean') setHudVisible(p.visible);
      })
    );
    registerUnsub(
      subscribeTauriEvent<unknown>('nexus://watches-updated', () => {
        void listWatchedCastles().then((w) => {
          if (active) setWatchCount(w.length);
        });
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
            void saveHudPosition(payload.x, payload.y);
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

  const showSessionTimer = settings.hud.showSessionTimer ?? true;
  const showFactions = settings.hud.showFactions ?? true;

  // Metadata-gated 2s Client.txt tail + 1s live chrono (completely idle when HUD is hidden!)
  const { summary, liveZoneSec, logFound, resetSession } = useSessionTracker({
    clientLogPath: settings.clientLogPath,
    enabled: hudVisible && showSessionTimer,
    pollIntervalMs: 2000,
  });

  const t = getDictionary(settings.locale);
  const castles = snapshot?.data || [];
  const summaries = useMemo(() => computeFactionSummaries(castles), [castles]);
  const bloodMoons = useMemo(() => castles.filter(isBloodMoonActive).length, [castles]);
  const attacks = useMemo(() => castles.filter(isUnderAttack).length, [castles]);

  const zoneVisual = useMemo(() => {
    if (summary.isAfk) {
      return {
        dot: 'bg-amber-400',
        pill: 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/40',
        chrono: 'text-amber-300',
        tag: t.hud.afk,
      };
    }
    if (summary.currentZoneKind === 'boss') {
      return {
        dot: 'bg-fuchsia-400 animate-pulse',
        pill: 'bg-fuchsia-500/20 text-fuchsia-200 ring-1 ring-fuchsia-500/40',
        chrono: 'text-fuchsia-200',
        tag: summary.currentZoneWaystoneTier ? `BOSS T${summary.currentZoneWaystoneTier}` : t.hud.inBoss,
      };
    }
    if (summary.currentZoneKind === 'map') {
      return {
        dot: 'bg-[#3db885] animate-pulse',
        pill: 'bg-[#3db885]/20 text-emerald-200 ring-1 ring-[#3db885]/40',
        chrono: 'text-[#8be9c0]',
        tag: summary.currentZoneWaystoneTier ? `T${summary.currentZoneWaystoneTier}` : t.hud.inMap,
      };
    }
    if (summary.currentZoneKind === 'campaign') {
      return {
        dot: 'bg-sky-400 animate-pulse',
        pill: 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-500/40',
        chrono: 'text-sky-200',
        tag: summary.currentZoneLevel ? `Lv ${summary.currentZoneLevel}` : t.hud.inCampaign,
      };
    }
    return {
      dot: 'bg-[#c8a258]',
      pill: 'bg-[#c8a258]/15 text-[#f2dfb3] ring-1 ring-[#c8a258]/35',
      chrono: 'text-[#f2dfb3]',
      tag: summary.currentZoneKind === 'town' ? t.hud.inTown : t.hud.inHideout,
    };
  }, [
    summary.isAfk,
    summary.currentZoneKind,
    summary.currentZoneWaystoneTier,
    summary.currentZoneLevel,
    t.hud,
  ]);

  const hideoutColor =
    summary.hideoutRatioPct <= 20
      ? 'text-[#3db885]'
      : summary.hideoutRatioPct <= 35
        ? 'text-[#e4c580]'
        : 'text-rose-400';

  return (
    <div className="h-full w-full p-1.5 select-none" style={{ opacity: settings.hud.opacity }}>
      <div className="flex h-full flex-col justify-between gap-1.5 rounded-2xl border border-white/[0.11] bg-[#0b0d13]/93 px-3 py-2 shadow-2xl backdrop-blur-md">
        {/* Top Header Strip (Draggable when unlocked) */}
        <div className="flex items-center justify-between gap-2 text-[10px]">
          <div
            onMouseDown={() => {
              if (!locked) void startDraggingCurrentWindow();
            }}
            className={`flex min-w-0 items-center gap-1.5 font-display font-bold tracking-wider text-[#e4c580] uppercase ${
              locked ? 'cursor-default' : 'cursor-move'
            }`}
          >
            {locked ? (
              <Lock className="h-3 w-3 shrink-0 text-stone-500" />
            ) : (
              <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-[#c8a258]" />
            )}
            <span className="truncate">{snapshot?.league || settings.defaultWarLeague}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 font-mono-num">
            {bloodMoons > 0 && (
              <span className="animate-blood-pulse flex items-center gap-0.5 rounded-md bg-[#d94848]/25 px-1.5 py-0.5 font-bold text-rose-200 ring-1 ring-[#d94848]/70">
                <Flame className="h-2.5 w-2.5" /> {bloodMoons}
              </span>
            )}
            {attacks > 0 && (
              <span className="flex items-center gap-0.5 rounded-md bg-[#d99b38]/20 px-1.5 py-0.5 font-bold text-amber-200 ring-1 ring-[#d99b38]/60">
                <Swords className="h-2.5 w-2.5" /> {attacks}
              </span>
            )}
            {settings.hud.showWatchedCount && (
              <span className="text-[9.5px] text-stone-400">
                {t.hud.watched.toUpperCase()} <strong className="text-[#e4c580]">{watchCount}</strong>
              </span>
            )}
            {!locked && (
              <div className="flex items-center gap-1 pl-0.5">
                {showSessionTimer && (
                  <>
                    <button
                      type="button"
                      onClick={() => void resetSession()}
                      title={t.hud.resetSession}
                      className="rounded p-0.5 text-stone-400 transition-colors hover:bg-white/10 hover:text-[#f2dfb3]"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void focusMainWindow('session')}
                      title={t.hud.openSession}
                      className="rounded p-0.5 text-stone-400 transition-colors hover:bg-white/10 hover:text-[#8be9c0]"
                    >
                      <Timer className="h-3 w-3" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void focusMainWindow()}
                  title={t.hud.openCommand}
                  className="rounded p-0.5 text-stone-400 transition-colors hover:bg-white/10 hover:text-[#e4c580]"
                >
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Middle Strip: Live Map & Session Chrono (Client.txt) */}
        {showSessionTimer && (
          <div className="rounded-xl border border-white/[0.06] bg-[#12151f]/90 px-2.5 py-1.5">
            {!logFound ? (
              <div className="flex items-center justify-between font-mono-num text-[10px] text-stone-500">
                <span className="flex items-center gap-1.5">
                  <Timer className="h-3 w-3 text-[#c8a258]/70" />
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
                      className={`shrink-0 rounded-md px-1.5 py-0.2 font-mono-num text-[9px] font-bold uppercase ${zoneVisual.pill}`}
                    >
                      {zoneVisual.tag}
                    </span>
                    <span className="truncate text-[11.5px] font-semibold text-stone-100">
                      {summary.currentZone || '—'}
                    </span>
                    {!summary.currentZoneIsHideout && summary.currentZonePortals > 1 && (
                      <span className="shrink-0 font-mono-num text-[9px] text-sky-300">
                        ×{summary.currentZonePortals}P
                      </span>
                    )}
                  </div>
                  <span
                    className={`shrink-0 font-mono-num text-sm font-bold tracking-tight tabular-nums ${zoneVisual.chrono}`}
                  >
                    {formatClockDuration(liveZoneSec)}
                  </span>
                </div>

                <div className="mt-1 flex items-center justify-between gap-2 font-mono-num text-[9.5px] text-stone-400">
                  <div className="flex items-center gap-2.5">
                    <span>
                      {t.hud.maps} <strong className="text-stone-100">{summary.totalMapsRun}</strong>
                    </span>
                    <span>
                      {t.hud.avg}{' '}
                      <strong className="text-[#8be9c0]">
                        {summary.avgMapDurationSec > 0
                          ? formatClockDuration(summary.avgMapDurationSec)
                          : '—'}
                      </strong>
                    </span>
                    <span className="text-[#e4c580]">
                      {summary.mapsPerHour > 0 ? `${summary.mapsPerHour.toFixed(1)}${t.hud.perHour}` : '—'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span>
                      {t.hud.hideoutShort}{' '}
                      <strong className={hideoutColor}>{summary.hideoutRatioPct}%</strong>
                    </span>
                    {summary.deathsCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 font-semibold text-rose-400">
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
                  <span className="font-display text-[9.5px] text-stone-300 uppercase">
                    {fs.faction}
                  </span>
                  <span className="font-mono-num font-bold text-stone-100">{fs.castles}</span>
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
      </div>
    </div>
  );
};
