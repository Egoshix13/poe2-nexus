import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  FACTION_COLORS,
  computeFactionSummaries,
  getDictionary,
  isBloodMoonActive,
  isUnderAttack,
  type AppSettings,
  type CastlesSnapshot,
} from '@poe2-nexus/shared';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ExternalLink, Flame, GripHorizontal, Lock, Swords } from 'lucide-react';
import { FactionSigil } from '../components/chrome/Sigils';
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
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    let active = true;
    void (async () => {
      const s = await loadSettings();
      if (!active) return;
      setSettings(s);
      setLocked(s.hud.locked);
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
      subscribeTauriEvent<{ locked: boolean }>('nexus://hud-lock-changed', (p) => {
        if (active) setLocked(p.locked);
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

  const t = getDictionary(settings.locale);
  const castles = snapshot?.data || [];
  const summaries = useMemo(() => computeFactionSummaries(castles), [castles]);
  const bloodMoons = useMemo(() => castles.filter(isBloodMoonActive).length, [castles]);
  const attacks = useMemo(() => castles.filter(isUnderAttack).length, [castles]);

  return (
    <div className="h-full w-full p-1 select-none" style={{ opacity: settings.hud.opacity }}>
      <div className="flex h-full flex-col justify-between border border-[#c8a258]/45 bg-[#08080a]/94 px-3 py-2 shadow-2xl backdrop-blur-md">
        <div className="flex items-center justify-between text-[10px]">
          <div
            onMouseDown={() => {
              if (!locked) void startDraggingCurrentWindow();
            }}
            className={`flex items-center gap-1.5 font-display font-bold tracking-widest text-[#e4c580] uppercase ${
              locked ? 'cursor-default' : 'cursor-move'
            }`}
          >
            {locked ? (
              <Lock className="h-3 w-3 text-stone-500" />
            ) : (
              <GripHorizontal className="h-3.5 w-3.5 text-[#c8a258]" />
            )}
            <span>{snapshot?.league || settings.defaultWarLeague}</span>
          </div>

          <div className="flex items-center gap-2 font-mono-num">
            {bloodMoons > 0 && (
              <span className="animate-blood-pulse flex items-center gap-1 bg-[#d94848]/25 px-1.5 py-0.5 font-bold text-rose-200 ring-1 ring-[#d94848]">
                <Flame className="h-3 w-3" /> {bloodMoons}
              </span>
            )}
            {attacks > 0 && (
              <span className="flex items-center gap-1 bg-[#d99b38]/20 px-1.5 py-0.5 font-bold text-amber-200 ring-1 ring-[#d99b38]">
                <Swords className="h-3 w-3" /> {attacks}
              </span>
            )}
            <span className="text-stone-400">
              {t.hud.watched.toUpperCase()} <strong className="text-[#e4c580]">{watchCount}</strong>
            </span>
            {!locked && (
              <button
                type="button"
                onClick={() => void focusMainWindow()}
                title={t.hud.openCommand}
                className="text-stone-400 hover:text-[#e4c580]"
              >
                <ExternalLink className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          {summaries.map((fs) => (
            <div key={fs.faction} className="flex items-center gap-1.5">
              <FactionSigil faction={fs.faction} className="h-3.5 w-3.5" />
              <span className="font-display text-[10px] text-stone-300 uppercase">{fs.faction}</span>
              <span className="font-mono-num font-bold text-stone-100">{fs.castles}</span>
            </div>
          ))}
        </div>

        <div className="flex h-[3px] w-full bg-white/10">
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
    </div>
  );
};
