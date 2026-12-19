import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  COW_LEAGUES,
  FACTION_COLORS,
  buildCastleMap,
  computeAccountLeaderboard,
  computeFactionSummaries,
  computeVulnerabilityScore,
  getDictionary,
  getFrontlineHotspots,
  getRecentCaptures,
  isBloodMoonActive,
  isUnderAttack,
  type CastleEvent,
  type CastleHistoryFrame,
  type CastlesSnapshot,
  type CoWLeague,
  type FactionCountPoint,
  type Locale,
  type WatchedCastle,
} from '@poe2-nexus/shared';
import {
  Bell,
  BellRing,
  ChevronRight,
  Flame,
  Layers,
  Minus,
  PanelRightOpen,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Swords,
  Users,
  X,
} from 'lucide-react';
import { formatNumber, formatRelativeTime } from '../../lib/format';
import { FactionSigil } from '../chrome/Sigils';
import { WarMapCanvas, type FocusRequest, type WarHeatmapMode } from './WarMapCanvas';

interface WarMapViewProps {
  league: CoWLeague;
  onLeagueChange: (league: CoWLeague) => void;
  snapshot: CastlesSnapshot | null;
  frames: CastleHistoryFrame[];
  events: CastleEvent[];
  factionTimeline: FactionCountPoint[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  watches: WatchedCastle[];
  onToggleWatchCastle: (league: CoWLeague, castleIndex: number) => void;
  onToggleWatchAccount: (league: CoWLeague, account: string) => void;
  locale: Locale;
  externalFocusCastleIndex?: { index: number; nonce: number } | null;
  onConsumedExternalFocus?: () => void;
}

export const WarMapView: React.FC<WarMapViewProps> = ({
  league,
  onLeagueChange,
  snapshot,
  frames,
  events,
  factionTimeline,
  loading,
  error,
  onRefresh,
  watches,
  onToggleWatchCastle,
  onToggleWatchAccount,
  locale,
  externalFocusCastleIndex,
  onConsumedExternalFocus,
}) => {
  const t = getDictionary(locale);
  const [heatmap, setHeatmap] = useState<WarHeatmapMode>('factions');
  const [showTerritories, setShowTerritories] = useState(true);
  const [frontlinesOnly, setFrontlinesOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCastleIndex, setSelectedCastleIndex] = useState<number | null>(null);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [zoomSignal, setZoomSignal] = useState<{ delta: number; nonce: number } | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rightTab, setRightTab] = useState<'leaderboard' | 'events' | 'factions'>('leaderboard');
  const coordsWrapRef = React.useRef<HTMLSpanElement | null>(null);
  const coordsValueRef = React.useRef<HTMLElement | null>(null);
  const handleCursorCoordsChange = React.useCallback((coords: { x: number; y: number } | null) => {
    if (!coordsWrapRef.current || !coordsValueRef.current) return;
    if (!coords) {
      coordsWrapRef.current.style.display = 'none';
      return;
    }
    coordsWrapRef.current.style.display = '';
    coordsValueRef.current.textContent = `[${coords.x}, ${coords.y}]`;
  }, []);

  const [frameCursor, setFrameCursor] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState<1 | 2 | 4>(1);

  const focusCastle = (index: number) => {
    setSelectedCastleIndex(index);
    setFocusRequest({ index, nonce: Date.now() + Math.random() });
    if (!drawerOpen) setDrawerOpen(true);
  };

  const prevLeagueRef = React.useRef<CoWLeague>(league);

  // Reset selection/view on ACTUAL league switches (skip wiping selection when jumping cross-league from AlertsView)
  useEffect(() => {
    if (prevLeagueRef.current === league) return;
    prevLeagueRef.current = league;
    setFrameCursor(null);
    setIsPlaying(false);
    if (!externalFocusCastleIndex) {
      setSelectedCastleIndex(null);
      setFocusRequest(null);
      setResetSignal((s) => s + 1);
    }
  }, [league, externalFocusCastleIndex]);

  // External focus jump (e.g., clicked "Inspect on Map" in Watchlist & Alerts)
  useEffect(() => {
    if (!externalFocusCastleIndex) return;
    focusCastle(externalFocusCastleIndex.index);
    onConsumedExternalFocus?.();
  }, [externalFocusCastleIndex]);

  // Keyboard shortcuts when not focused in text inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;

      if (e.key === 'r' || e.key === 'R') {
        setResetSignal((s) => s + 1);
      } else if (e.key === '+' || e.key === '=') {
        setZoomSignal({ delta: 1, nonce: Date.now() + Math.random() });
      } else if (e.key === '-') {
        setZoomSignal({ delta: -1, nonce: Date.now() + Math.random() });
      } else if (e.key === 'Escape' && selectedCastleIndex !== null) {
        e.preventDefault();
        e.stopPropagation();
        setSelectedCastleIndex(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedCastleIndex]);

  // Timelapse loop with adjustable speed — cleanly returns to LIVE mode (null) on completion!
  useEffect(() => {
    if (!isPlaying || frames.length < 2) return;
    const intervalMs = Math.round(720 / playSpeed);
    const timer = window.setInterval(() => {
      setFrameCursor((prev) => {
        const cur = prev === null ? 0 : prev;
        if (cur >= frames.length - 1) {
          return null;
        }
        return cur + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, frames.length, playSpeed]);

  useEffect(() => {
    if (isPlaying && frameCursor === null) {
      setIsPlaying(false);
    }
  }, [isPlaying, frameCursor]);

  const activeCastles = useMemo(() => {
    if (frameCursor !== null && frames[frameCursor]) return frames[frameCursor].data;
    return snapshot?.data || [];
  }, [frameCursor, frames, snapshot]);

  const activeTimestamp = useMemo(() => {
    if (frameCursor !== null && frames[frameCursor]) return frames[frameCursor].capturedAt;
    return snapshot?.meta?.last_update || '';
  }, [frameCursor, frames, snapshot]);

  const castleMap = useMemo(() => buildCastleMap(activeCastles), [activeCastles]);
  const factionSummaries = useMemo(() => computeFactionSummaries(activeCastles), [activeCastles]);
  const leaderboard = useMemo(() => computeAccountLeaderboard(activeCastles), [activeCastles]);
  const recentCaptures = useMemo(() => getRecentCaptures(activeCastles, 30), [activeCastles]);
  const hotspots = useMemo(() => getFrontlineHotspots(activeCastles, 10), [activeCastles]);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const numeric = q.startsWith('#') ? q.slice(1) : q;
    return activeCastles.filter(
      (c) =>
        c.account.toLowerCase().includes(q) ||
        c.faction.toLowerCase().includes(q) ||
        String(c.index) === numeric
    );
  }, [activeCastles, searchQuery]);

  const selectedCastle =
    selectedCastleIndex !== null ? castleMap.get(selectedCastleIndex) ?? null : null;

  const isSelectedCastleWatched = useMemo(() => {
    if (!selectedCastle) return false;
    return watches.some(
      (w) => w.league === league && w.targetType === 'castle' && w.castleIndex === selectedCastle.index
    );
  }, [watches, league, selectedCastle]);

  const isSelectedAccountWatched = useMemo(() => {
    if (!selectedCastle) return false;
    return watches.some(
      (w) =>
        w.league === league &&
        w.targetType === 'account' &&
        w.account?.toLowerCase() === selectedCastle.account.toLowerCase()
    );
  }, [watches, league, selectedCastle]);

  const activeBloodMoons = useMemo(() => activeCastles.filter(isBloodMoonActive), [activeCastles]);
  const activeAttacks = useMemo(() => activeCastles.filter(isUnderAttack), [activeCastles]);

  const leagueWatches = useMemo(
    () => watches.filter((w) => w.league === league),
    [watches, league]
  );

  const handleSelectCastle = useCallback((idx: number | null) => {
    setSelectedCastleIndex(idx);
    if (idx !== null) setDrawerOpen(true);
  }, []);

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#070708]">
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <WarMapCanvas
          castles={activeCastles}
          selectedCastleIndex={selectedCastleIndex}
          onSelectCastle={handleSelectCastle}
          heatmap={heatmap}
          showTerritories={showTerritories}
          frontlinesOnly={frontlinesOnly}
          searchQuery={searchQuery}
          watches={leagueWatches}
          locale={locale}
          resetSignal={resetSignal}
          zoomSignal={zoomSignal}
          focusRequest={focusRequest}
          drawerOpen={drawerOpen}
          onCursorCoordsChange={handleCursorCoordsChange}
        />

        {/* Floating Top-Left Clean Control Pill */}
        <div className="pointer-events-none absolute top-3.5 left-3.5 z-20 flex max-w-[calc(100%-160px)] flex-col gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 nx-glass px-2 py-1.5 text-[11px]">
            <select
              value={league}
              onChange={(e) => onLeagueChange(e.target.value as CoWLeague)}
              className="nx-select h-7 px-2.5 font-medium text-[#e4c580]"
            >
              {COW_LEAGUES.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>

            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3 w-3 text-stone-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchMatches.length > 0) {
                    focusCastle(searchMatches[0].index);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setSearchQuery('');
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                placeholder={t.war.searchPlaceholder}
                className="nx-input h-7 w-44 pr-12 pl-7 text-[11px] placeholder:text-stone-500"
              />
              {searchQuery && (
                <div className="absolute right-1.5 flex items-center gap-1">
                  <span className="font-mono-num text-[9px] text-[#e4c580]">
                    {searchMatches.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="p-0.5 text-stone-500 hover:text-stone-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>

            <select
              value={heatmap}
              onChange={(e) => setHeatmap(e.target.value as WarHeatmapMode)}
              className="nx-select h-7 px-2.5 text-[11px] text-stone-200"
            >
              <option value="factions">{t.war.heatmapFactions}</option>
              <option value="commanders">{t.war.heatmapCommanders}</option>
              <option value="strength">{t.war.heatmapStrength}</option>
              <option value="vulnerability">{t.war.heatmapVulnerability}</option>
            </select>

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              title={t.app.refresh}
              className="nx-btn-gold flex h-7 w-7 items-center justify-center disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {error && (
            <div className="pointer-events-auto flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-[#1a0d11]/95 px-3 py-2 text-[11px] text-rose-200 shadow-lg">
              <span className="truncate">{error}</span>
              <button
                type="button"
                onClick={onRefresh}
                className="shrink-0 rounded-lg border border-rose-400/50 px-2.5 py-0.5 font-mono-num text-[10px] uppercase hover:bg-rose-500/20"
              >
                {t.app.retry}
              </button>
            </div>
          )}
        </div>

        {/* Floating Bottom-Left Compact Faction Balance Card */}
        <div className="pointer-events-auto nx-glass absolute bottom-3.5 left-3.5 z-20 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            {factionSummaries.map((fs) => (
              <div key={fs.faction} className="flex items-center gap-1.5">
                <FactionSigil faction={fs.faction} className="h-3.5 w-3.5" />
                <span className="font-medium text-stone-200">{fs.faction}</span>
                <span className="font-mono-num font-bold text-[#e4c580]">{fs.castles}</span>
                <span className="font-mono-num text-[10px] text-stone-500">
                  {Math.round(fs.share * 100)}%
                </span>
              </div>
            ))}

            {(activeBloodMoons.length > 0 || activeAttacks.length > 0) && (
              <div className="flex items-center gap-1.5 pl-1">
                {activeBloodMoons.length > 0 && (
                  <button
                    type="button"
                    onClick={() => focusCastle(activeBloodMoons[0].index)}
                    className="animate-blood-pulse flex items-center gap-1 rounded-full border border-rose-500/60 bg-rose-500/20 px-2.5 py-0.5 font-mono-num text-[10px] font-bold text-rose-100 uppercase"
                  >
                    <Flame className="h-3 w-3" />
                    {t.war.bloodMoon} {activeBloodMoons.length}
                  </button>
                )}
                {activeAttacks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => focusCastle(activeAttacks[0].index)}
                    className="flex items-center gap-1 rounded-full border border-amber-500/50 bg-amber-500/15 px-2.5 py-0.5 font-mono-num text-[10px] font-bold text-amber-100 uppercase"
                  >
                    <Swords className="h-3 w-3" />
                    {activeAttacks.length}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            {factionSummaries.map((fs) => (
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

        {/* Floating Bottom-Right Map Layers & Zoom Controls */}
        <div
          className={`pointer-events-auto nx-glass absolute bottom-3.5 z-20 flex items-center gap-1 p-1.5 transition-all ${
            drawerOpen ? 'right-[364px]' : 'right-3.5'
          }`}
        >
          <button
            type="button"
            onClick={() => setShowTerritories((v) => !v)}
            title={t.war.territories}
            className={`flex h-7 items-center gap-1 rounded-lg px-2 text-[10px] font-medium transition-colors ${
              showTerritories
                ? 'bg-[#c8a258]/20 text-[#f2dfb3]'
                : 'text-stone-400 hover:bg-white/[0.06] hover:text-stone-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.war.territories}</span>
          </button>

          <button
            type="button"
            onClick={() => setFrontlinesOnly((v) => !v)}
            title={t.war.frontline}
            className={`flex h-7 items-center gap-1 rounded-lg px-2 text-[10px] font-medium transition-colors ${
              frontlinesOnly
                ? 'bg-rose-500/20 text-rose-200'
                : 'text-stone-400 hover:bg-white/[0.06] hover:text-stone-200'
            }`}
          >
            <Swords className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.war.frontline}</span>
          </button>

          <span className="mx-0.5 h-4 w-px bg-white/10" />

          <button
            type="button"
            onClick={() => setZoomSignal({ delta: 1, nonce: Date.now() + Math.random() })}
            title={t.war.zoomIn}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-stone-300 hover:bg-white/[0.08] hover:text-white"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setZoomSignal({ delta: -1, nonce: Date.now() + Math.random() })}
            title={t.war.zoomOut}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-stone-300 hover:bg-white/[0.08] hover:text-white"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setResetSignal((s) => s + 1)}
            title={t.war.resetView}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-stone-300 hover:bg-white/[0.08] hover:text-[#e4c580]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Drawer Re-open Pill */}
        {!drawerOpen && (
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="nx-glass absolute top-3.5 right-3.5 z-20 flex items-center gap-1.5 px-3.5 py-2 text-[11px] font-medium text-[#e4c580] transition-colors hover:border-[#e4c580]/50 hover:text-[#fff2cc]"
          >
            <PanelRightOpen className="h-3.5 w-3.5" />
            {t.war.intelButton}
          </button>
        )}

        {/* Floating Collapsible Right Tactical Drawer */}
        {drawerOpen && (
          <aside className="nx-glass absolute top-3.5 right-3.5 bottom-3.5 z-20 flex w-[340px] flex-col overflow-hidden">
            <div className="flex h-11 shrink-0 items-center justify-between border-b border-white/[0.06] px-4">
              <span className="font-display text-[11.5px] font-bold tracking-[0.12em] text-[#e4c580] uppercase">
                {selectedCastle
                  ? `${t.war.citadel} #${selectedCastle.index}`
                  : t.war.atlasIntel}
              </span>
              <div className="flex items-center gap-1">
                {selectedCastle && (
                  <button
                    type="button"
                    onClick={() => setSelectedCastleIndex(null)}
                    className="rounded-lg p-1 text-stone-400 hover:bg-white/[0.06] hover:text-stone-200"
                    title="Esc"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="rounded-lg p-1 text-stone-400 hover:bg-white/[0.06] hover:text-[#e4c580]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {selectedCastle && (
              <div className="shrink-0 space-y-3 border-b border-white/[0.06] bg-white/[0.02] p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <FactionSigil faction={selectedCastle.faction} className="h-4 w-4 shrink-0" />
                      <span
                        className="font-display text-xs font-bold uppercase"
                        style={{ color: FACTION_COLORS[selectedCastle.faction].primary }}
                      >
                        {selectedCastle.faction}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate font-medium text-stone-100">
                      {selectedCastle.account}
                    </div>
                  </div>
                  <div className="text-right font-mono-num text-[10px] text-stone-400">
                    <div>
                      [{selectedCastle.block_x}, {selectedCastle.block_y}]
                    </div>
                    <div>{formatRelativeTime(selectedCastle.captured, locale)}</div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-[#0b0d13] px-2.5 py-2">
                    <div className="text-[9px] tracking-wider text-stone-500 uppercase">
                      {t.war.commanders}
                    </div>
                    <div className="font-mono-num text-sm font-semibold text-[#e4c580]">
                      {formatNumber(selectedCastle.commanders)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#0b0d13] px-2.5 py-2">
                    <div className="text-[9px] tracking-wider text-stone-500 uppercase">
                      {t.war.avgStrength}
                    </div>
                    <div className="font-mono-num text-sm font-semibold text-[#3db885]">
                      {Math.round(selectedCastle.relative_strength * 100)}%
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#0b0d13] px-2.5 py-2">
                    <div className="text-[9px] tracking-wider text-stone-500 uppercase">
                      {t.war.risk}
                    </div>
                    <div className="font-mono-num text-sm font-semibold text-[#e05656]">
                      {Math.round(computeVulnerabilityScore(selectedCastle, castleMap) * 100)}%
                    </div>
                  </div>
                </div>

                <div>
                  <div className="mb-1 font-mono-num text-[9px] tracking-widest text-stone-500 uppercase">
                    {t.war.adjacent} ({selectedCastle.adjacent_castle_indices.length})
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {selectedCastle.adjacent_castle_indices.map((adjIdx) => {
                      const adj = castleMap.get(adjIdx);
                      const col = adj ? FACTION_COLORS[adj.faction].primary : '#71717a';
                      return (
                        <button
                          key={adjIdx}
                          type="button"
                          onClick={() => focusCastle(adjIdx)}
                          className="flex items-center gap-1 border border-white/10 bg-[#070708] px-2 py-0.5 font-mono-num text-[10px] text-stone-200 hover:border-[#c8a258]"
                        >
                          <span className="h-1.5 w-1.5" style={{ backgroundColor: col }} />
                          #{adjIdx}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggleWatchCastle(league, selectedCastle.index)}
                    className={`flex items-center justify-center gap-1.5 py-1.5 text-[10px] font-semibold tracking-wider uppercase ${
                      isSelectedCastleWatched ? 'nx-btn-gold' : 'nx-btn'
                    }`}
                  >
                    {isSelectedCastleWatched ? (
                      <BellRing className="h-3 w-3" />
                    ) : (
                      <Bell className="h-3 w-3" />
                    )}
                    {isSelectedCastleWatched ? t.war.unwatchCastle : t.war.watchCastle}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleWatchAccount(league, selectedCastle.account)}
                    className={`flex items-center justify-center gap-1.5 py-1.5 text-[10px] font-semibold tracking-wider uppercase ${
                      isSelectedAccountWatched ? 'nx-btn-gold' : 'nx-btn'
                    }`}
                  >
                    <Users className="h-3 w-3" />
                    {isSelectedAccountWatched ? t.war.unwatchAccount : t.war.watchAccount}
                  </button>
                </div>
              </div>
            )}

            {/* Intel Sub-tabs */}
            <div className="flex shrink-0 border-b border-white/[0.08] text-[10px] font-semibold tracking-widest uppercase">
              {(
                [
                  ['leaderboard', t.war.tabLeaderboard],
                  ['events', t.war.tabEvents],
                  ['factions', t.war.tabFactions],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRightTab(id)}
                  className={`relative flex-1 py-2 text-center transition-colors ${
                    rightTab === id
                      ? 'bg-[#121110] text-[#e4c580]'
                      : 'text-stone-500 hover:text-stone-300'
                  }`}
                >
                  {label}
                  {rightTab === id && (
                    <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#c8a258]" />
                  )}
                </button>
              ))}
            </div>

            {/* Scrollable Intel Body */}
            <div className="min-h-0 flex-1 overflow-y-auto text-[11px]">
              {rightTab === 'leaderboard' && (
                <div className="divide-y divide-white/[0.05]">
                  {leaderboard.slice(0, 50).map((entry, idx) => (
                    <button
                      key={entry.account}
                      type="button"
                      onClick={() => focusCastle(entry.strongestCastleIndex)}
                      className="flex w-full items-center justify-between px-3 py-1.5 text-left transition-colors hover:bg-white/[0.04]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="w-5 font-mono-num text-[10px] text-stone-600">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <FactionSigil faction={entry.faction} className="h-3 w-3 shrink-0" />
                        <span className="truncate text-stone-200">{entry.account}</span>
                      </div>
                      <div className="ml-2 flex shrink-0 items-center gap-2.5 font-mono-num text-[10px]">
                        <span className="font-semibold text-[#e4c580]">{entry.castles}x</span>
                        <span className="w-12 text-right text-stone-400">
                          {formatNumber(entry.totalCommanders)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {rightTab === 'events' && (
                <div>
                  {events.length > 0 && (
                    <>
                      <div className="border-b border-white/[0.06] bg-[#08080a] px-3 py-1.5 font-mono-num text-[9px] font-semibold tracking-widest text-[#c8a258] uppercase">
                        {t.war.liveEventsHeader} ({events.length})
                      </div>
                      <div className="divide-y divide-white/[0.05]">
                        {events.slice(0, 30).map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => focusCastle(ev.castleIndex)}
                            className="w-full px-3 py-2 text-left hover:bg-white/[0.04]"
                          >
                            <div className="flex items-center justify-between font-mono-num text-[10px]">
                              <span className="font-semibold text-[#e4c580] uppercase">
                                {t.war.citadel} #{ev.castleIndex}
                              </span>
                              <span className="text-stone-500">
                                {formatRelativeTime(ev.timestamp, locale)}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-stone-300">
                              {ev.eventType === 'captured' ? (
                                <>
                                  <strong className="text-stone-100">
                                    {ev.newAccount || ev.newFaction}
                                  </strong>{' '}
                                  {t.war.capturedEvent} #{ev.castleIndex}
                                  {ev.oldFaction ? ` (${ev.oldFaction} → ${ev.newFaction})` : ''}
                                </>
                              ) : ev.eventType === 'blood_moon_started' ? (
                                <span className="text-[#f87171]">
                                  {t.war.bloodMoonEvent} #{ev.castleIndex}
                                </span>
                              ) : (
                                <span className="text-[#d99b38]">
                                  {t.war.citadel} #{ev.castleIndex} {t.war.underAttackEvent}
                                </span>
                              )}
                            </div>
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  {/* Always-populated Live Recent Captures sorted by `captured` timestamp */}
                  <div className="border-y border-white/[0.06] bg-[#08080a] px-3 py-1.5 font-mono-num text-[9px] font-semibold tracking-widest text-stone-400 uppercase">
                    {t.war.recentCapturesHeader} ({recentCaptures.length})
                  </div>
                  <div className="divide-y divide-white/[0.05]">
                    {recentCaptures.map((c) => (
                      <button
                        key={`cap-${c.index}`}
                        type="button"
                        onClick={() => focusCastle(c.index)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-white/[0.04]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <FactionSigil faction={c.faction} className="h-3 w-3 shrink-0" />
                          <div className="min-w-0">
                            <div className="truncate text-stone-100">{c.account}</div>
                            <div className="font-mono-num text-[9px] text-stone-500">
                              #{c.index} · {c.faction} · {formatNumber(c.commanders)} cmd
                            </div>
                          </div>
                        </div>
                        <span className="shrink-0 font-mono-num text-[10px] text-stone-500">
                          {formatRelativeTime(c.captured, locale)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {rightTab === 'factions' && (
                <div className="divide-y divide-white/[0.06]">
                  {factionSummaries.map((fs) => (
                    <div key={fs.faction} className="p-3">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-2">
                          <FactionSigil faction={fs.faction} className="h-4 w-4" />
                          <span
                            className="font-display text-xs font-bold uppercase"
                            style={{ color: FACTION_COLORS[fs.faction].primary }}
                          >
                            {fs.faction}
                          </span>
                        </span>
                        <span className="font-mono-num text-xs font-bold text-[#e4c580]">
                          {fs.castles} ({Math.round(fs.share * 100)}%)
                        </span>
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-2 font-mono-num text-[10px] text-stone-400">
                        <div>
                          CMD <strong className="text-stone-200">{formatNumber(fs.commanders)}</strong>
                        </div>
                        <div>
                          STR{' '}
                          <strong className="text-stone-200">{Math.round(fs.avgStrength * 100)}%</strong>
                        </div>
                        <div className="text-right">
                          {t.war.frontline.toUpperCase()}{' '}
                          <strong className="text-[#d94848]">{fs.frontlineCastles}</strong>
                        </div>
                      </div>
                    </div>
                  ))}

                  {hotspots.length > 0 && (
                    <div>
                      <div className="bg-[#08080a] px-3 py-1.5 font-mono-num text-[9px] font-semibold tracking-widest text-[#d94848] uppercase">
                        {t.war.frontlineHotspots}
                      </div>
                      <div className="divide-y divide-white/[0.04]">
                        {hotspots.map(({ castle, vulnerability, enemyNeighbors }) => (
                          <button
                            key={`hot-${castle.index}`}
                            type="button"
                            onClick={() => focusCastle(castle.index)}
                            className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-white/[0.04]"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <FactionSigil faction={castle.faction} className="h-3 w-3 shrink-0" />
                              <span className="font-mono-num text-[#e4c580]">#{castle.index}</span>
                              <span className="truncate text-stone-300">{castle.account}</span>
                            </div>
                            <span className="ml-2 shrink-0 font-mono-num text-[10px] text-[#d94848]">
                              {Math.round(vulnerability * 100)}% · {enemyNeighbors}⚔
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {factionTimeline.length >= 2 && (
                    <div className="p-3">
                      <div className="mb-2 font-mono-num text-[10px] tracking-wider text-stone-500 uppercase">
                        {t.war.hegemonyCurve} ({factionTimeline.length})
                      </div>
                      <FactionTrendSvg timeline={factionTimeline} />
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Subtle Status & Timelapse Strip */}
      <footer className="flex h-[38px] shrink-0 items-center justify-between gap-4 border-t border-white/[0.06] bg-[#0e1016] px-4 text-[11px]">
        <div className="flex flex-1 items-center gap-2.5">
          <span className="font-mono-num text-[10px] font-semibold tracking-widest text-[#c8a258] uppercase">
            {t.war.timelapse}
          </span>
          {frames.length >= 2 ? (
            <>
              <button
                type="button"
                onClick={() => {
                  if (isPlaying) {
                    setIsPlaying(false);
                  } else {
                    if (frameCursor === null || frameCursor >= frames.length - 1) setFrameCursor(0);
                    setIsPlaying(true);
                  }
                }}
                className="nx-btn-gold flex h-6 items-center gap-1 px-2 text-[10px] font-semibold uppercase"
              >
                {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                {isPlaying ? t.war.pause : t.war.play}
              </button>
              <button
                type="button"
                onClick={() => setPlaySpeed((s) => (s === 1 ? 2 : s === 2 ? 4 : 1))}
                className="nx-btn h-6 px-1.5 font-mono-num text-[10px] text-stone-300"
                title="Playback speed"
              >
                {playSpeed}x
              </button>
              <input
                type="range"
                min={0}
                max={frames.length - 1}
                value={frameCursor === null ? frames.length - 1 : frameCursor}
                onChange={(e) => {
                  setIsPlaying(false);
                  const idx = Number(e.target.value);
                  setFrameCursor(idx === frames.length - 1 ? null : idx);
                }}
                className="nx-range max-w-md flex-1"
              />
              <span className="font-mono-num text-[10px] text-stone-400">
                {(frameCursor === null ? frames.length : frameCursor + 1)}/{frames.length}
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setFrameCursor(null);
                }}
                className={`px-2 py-0.5 font-mono-num text-[10px] font-bold tracking-wider uppercase ${
                  frameCursor === null
                    ? 'bg-[#3db885]/20 text-[#3db885] ring-1 ring-[#3db885]/50'
                    : 'text-stone-500 hover:text-stone-200'
                }`}
              >
                {t.war.liveNow}
              </button>
            </>
          ) : (
            <span className="truncate text-[10px] text-stone-500">{t.war.noHistoryYet}</span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-4 font-mono-num text-[10px] text-stone-400">
          <span ref={coordsWrapRef} style={{ display: 'none' }}>
            ATLAS <strong ref={coordsValueRef} className="text-stone-200" />
          </span>
          {activeTimestamp && (
            <span>
              {t.war.sync.toUpperCase()}{' '}
              <strong className="text-[#e4c580]">{formatRelativeTime(activeTimestamp, locale)}</strong>
            </span>
          )}
        </div>
      </footer>
    </div>
  );
};

const FactionTrendSvg: React.FC<{ timeline: FactionCountPoint[] }> = ({ timeline }) => {
  const w = 300;
  const h = 76;
  const maxVal = Math.max(1, ...timeline.flatMap((p) => [p.Ezomyte, p.Maraketh, p.Karui]));

  const buildPath = (key: 'Ezomyte' | 'Maraketh' | 'Karui') =>
    timeline
      .map((p, i) => {
        const x = (i / Math.max(1, timeline.length - 1)) * w;
        const y = h - 4 - (p[key] / maxVal) * (h - 10);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-[76px] w-full bg-[#070708] p-1">
      {(['Ezomyte', 'Maraketh', 'Karui'] as const).map((f) => (
        <path key={f} d={buildPath(f)} fill="none" stroke={FACTION_COLORS[f].primary} strokeWidth={1.75} />
      ))}
    </svg>
  );
};
