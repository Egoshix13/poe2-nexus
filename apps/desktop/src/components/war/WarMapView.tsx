import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  const coordsWrapRef = useRef<HTMLSpanElement | null>(null);
  const coordsValueRef = useRef<HTMLElement | null>(null);
  const handleCursorCoordsChange = useCallback((coords: { x: number; y: number } | null) => {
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

  const prevLeagueRef = useRef<CoWLeague>(league);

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

  // Wait until the live snapshot actually matches the target league before consuming an external citadel jump
  useEffect(() => {
    if (!externalFocusCastleIndex) return;
    if (!snapshot || snapshot.league !== league) return;
    focusCastle(externalFocusCastleIndex.index);
    onConsumedExternalFocus?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalFocusCastleIndex, snapshot, league]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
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

  useEffect(() => {
    if (!isPlaying || frames.length < 2) return;
    const intervalMs = Math.round(720 / playSpeed);
    const timer = window.setInterval(() => {
      setFrameCursor((prev) => {
        const cur = prev === null ? 0 : prev;
        if (cur >= frames.length - 1) return null;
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
      (w) =>
        w.league === league && w.targetType === 'castle' && w.castleIndex === selectedCastle.index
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
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-ground">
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

        {loading && activeCastles.length === 0 && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-ground/70">
            <div className="flex items-center gap-2.5 rounded-lg border border-line-strong bg-bar px-4 py-2.5 text-lead text-ink-2 shadow-xl">
              <RefreshCw className="h-4 w-4 animate-spin text-accent" />
              <span>{locale === 'fr' ? 'Chargement de la Carte de Guerre…' : 'Loading War Map…'}</span>
            </div>
          </div>
        )}

        {/* Floating Top-Left Control Bar */}
        <div className="pointer-events-none absolute top-3.5 left-3.5 z-20 flex max-w-[calc(100%-160px)] flex-col gap-2">
          <div className="nx-glass pointer-events-auto flex flex-wrap items-center gap-1.5 px-2 py-1.5 text-body">
            <select
              value={league}
              onChange={(e) => onLeagueChange(e.target.value as CoWLeague)}
              className="nx-select h-7.5 px-2.5 text-body font-medium text-ink"
            >
              {COW_LEAGUES.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>

            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-ink-3" />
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
                className="nx-input h-7.5 w-56 pr-12 pl-8 text-body placeholder:text-ink-3"
              />
              {searchQuery && (
                <div className="absolute right-1.5 flex items-center gap-1">
                  <span className="font-mono-num text-small text-accent">
                    {searchMatches.length}
                  </span>
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                    className="p-0.5 text-ink-3 hover:text-ink"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>

            <select
              value={heatmap}
              onChange={(e) => setHeatmap(e.target.value as WarHeatmapMode)}
              className="nx-select h-7.5 px-2.5 text-body text-ink"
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
              aria-label={t.app.refresh}
              className="nx-btn-primary flex h-7.5 w-7.5 items-center justify-center"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {error && (
            <div className="pointer-events-auto flex items-center justify-between gap-3 rounded-lg border border-loss/40 bg-surface/95 px-3 py-2 text-body text-loss-hi shadow-lg">
              <span className="truncate">{error}</span>
              <button
                type="button"
                onClick={onRefresh}
                className="nx-btn shrink-0 px-2.5 py-0.5 text-body"
              >
                {t.app.retry}
              </button>
            </div>
          )}
        </div>

        {/* Floating Bottom-Left Faction Balance Card */}
        <div
          className={`nx-glass pointer-events-auto absolute bottom-3.5 left-3.5 z-20 px-3.5 py-2.5 ${
            drawerOpen ? 'max-w-[calc(100%-530px)]' : 'max-w-[calc(100%-260px)]'
          }`}
        >
          <div className="flex flex-wrap items-center gap-4 text-body">
            {factionSummaries.map((fs) => (
              <div key={fs.faction} className="flex items-center gap-1.5">
                <FactionSigil faction={fs.faction} className="h-3.5 w-3.5" />
                <span className="font-medium text-ink-2">{fs.faction}</span>
                <span className="font-mono-num font-semibold text-ink">{fs.castles}</span>
                <span className="font-mono-num text-small text-ink-3">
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
                    className="animate-blood-pulse flex items-center gap-1 rounded-md border border-loss/50 bg-loss/18 px-2.5 py-0.5 font-mono-num text-small font-semibold text-loss-hi"
                  >
                    <Flame className="h-3 w-3" />
                    {t.war.bloodMoon} {activeBloodMoons.length}
                  </button>
                )}
                {activeAttacks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => focusCastle(activeAttacks[0].index)}
                    className="flex items-center gap-1 rounded-md border border-warn/45 bg-warn/15 px-2.5 py-0.5 font-mono-num text-small font-semibold text-warn-hi"
                  >
                    <Swords className="h-3 w-3" />
                    {activeAttacks.length}
                  </button>
                )}
              </div>
            )}
          </div>

        </div>

        {/* Floating Bottom-Right Map Layers & Zoom Controls */}
        <div
          className={`nx-glass pointer-events-auto absolute bottom-3.5 z-20 flex items-center gap-1 p-1.5 transition-all ${
            drawerOpen ? 'right-[364px]' : 'right-3.5'
          }`}
        >
          <button
            type="button"
            aria-pressed={showTerritories}
            onClick={() => setShowTerritories((v) => !v)}
            title={t.war.territories}
            className={`flex h-7 items-center gap-1.5 rounded-md px-2 text-body font-medium transition-colors ${
              showTerritories
                ? 'bg-accent/16 text-accent-hi'
                : 'text-ink-3 hover:bg-veil hover:text-ink'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span className={drawerOpen ? 'hidden xl:inline' : 'hidden sm:inline'}>
              {t.war.territories}
            </span>
          </button>

          <button
            type="button"
            aria-pressed={frontlinesOnly}
            onClick={() => setFrontlinesOnly((v) => !v)}
            title={t.war.frontline}
            className={`flex h-7 items-center gap-1.5 rounded-md px-2 text-body font-medium transition-colors ${
              frontlinesOnly
                ? 'bg-loss/18 text-loss-hi'
                : 'text-ink-3 hover:bg-veil hover:text-ink'
            }`}
          >
            <Swords className="h-3.5 w-3.5" />
            <span className={drawerOpen ? 'hidden xl:inline' : 'hidden sm:inline'}>
              {t.war.frontline}
            </span>
          </button>

          <span className="mx-0.5 h-4 w-px bg-veil-strong" />

          <button
            type="button"
            onClick={() => setZoomSignal({ delta: 1, nonce: Date.now() + Math.random() })}
            title={t.war.zoomIn}
            aria-label={t.war.zoomIn}
            className="flex h-7 w-7 items-center justify-center rounded-md text-ink-2 hover:bg-veil-strong hover:text-ink"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setZoomSignal({ delta: -1, nonce: Date.now() + Math.random() })}
            title={t.war.zoomOut}
            aria-label={t.war.zoomOut}
            className="flex h-7 w-7 items-center justify-center rounded-md text-ink-2 hover:bg-veil-strong hover:text-ink"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setResetSignal((s) => s + 1)}
            title={t.war.resetView}
            aria-label={t.war.resetView}
            className="flex h-7 w-7 items-center justify-center rounded-md text-ink-2 hover:bg-veil-strong hover:text-ink"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Drawer Re-open Pill */}
        {!drawerOpen && (
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="nx-glass absolute top-3.5 right-3.5 z-20 flex items-center gap-1.5 px-3.5 py-2 text-body font-medium text-ink transition-colors hover:border-accent/45 hover:text-accent-hi"
          >
            <PanelRightOpen className="h-3.5 w-3.5 text-accent" />
            {t.war.intelButton}
          </button>
        )}

        {/* Floating Collapsible Right Drawer */}
        {drawerOpen && (
          <aside className="nx-glass absolute top-3.5 right-3.5 bottom-3.5 z-20 flex w-[340px] flex-col overflow-hidden">
            <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-4">
              <span className="font-display text-title font-semibold text-ink">
                {selectedCastle
                  ? `${t.war.citadel} #${selectedCastle.index}`
                  : t.war.atlasIntel}
              </span>
              <div className="flex items-center gap-1">
                {selectedCastle && (
                  <button
                    type="button"
                    onClick={() => setSelectedCastleIndex(null)}
                    className="rounded-md p-1 text-ink-3 hover:bg-veil-strong hover:text-ink"
                    title="Esc"
                    aria-label="Clear selection"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close drawer"
                  className="rounded-md p-1 text-ink-3 hover:bg-veil-strong hover:text-ink"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {selectedCastle && (
              <div className="shrink-0 space-y-3 border-b border-line bg-veil p-3.5 text-body">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <FactionSigil faction={selectedCastle.faction} className="h-4 w-4 shrink-0" />
                      <span
                        className="font-display text-lead font-semibold"
                        style={{ color: FACTION_COLORS[selectedCastle.faction].primary }}
                      >
                        {selectedCastle.faction}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate font-medium text-ink">
                      {selectedCastle.account}
                    </div>
                  </div>
                  <div className="text-right font-mono-num text-small text-ink-3">
                    <div>
                      [{selectedCastle.block_x}, {selectedCastle.block_y}]
                    </div>
                    <div>{formatRelativeTime(selectedCastle.captured, locale)}</div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-md border border-line bg-inset px-2.5 py-2">
                    <div className="text-small text-ink-3">{t.war.commanders}</div>
                    <div className="font-mono-num text-title font-semibold text-ink">
                      {formatNumber(selectedCastle.commanders)}
                    </div>
                  </div>
                  <div className="rounded-md border border-line bg-inset px-2.5 py-2">
                    <div className="text-small text-ink-3">{t.war.avgStrength}</div>
                    <div className="font-mono-num text-title font-semibold text-gain">
                      {Math.round(selectedCastle.relative_strength * 100)}%
                    </div>
                  </div>
                  <div className="rounded-md border border-line bg-inset px-2.5 py-2">
                    <div className="text-small text-ink-3">{t.war.risk}</div>
                    <div className="font-mono-num text-title font-semibold text-loss">
                      {Math.round(computeVulnerabilityScore(selectedCastle, castleMap) * 100)}%
                    </div>
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-small text-ink-3">
                    {t.war.adjacent} ({selectedCastle.adjacent_castle_indices.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedCastle.adjacent_castle_indices.map((adjIdx) => {
                      const adj = castleMap.get(adjIdx);
                      const col = adj ? FACTION_COLORS[adj.faction].primary : 'var(--color-ink-3)';
                      return (
                        <button
                          key={adjIdx}
                          type="button"
                          onClick={() => focusCastle(adjIdx)}
                          className="flex items-center gap-1.5 rounded-md border border-line bg-inset px-2 py-0.5 font-mono-num text-small text-ink transition-colors hover:border-accent/50"
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: col }}
                          />
                          #{adjIdx}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleWatchCastle(league, selectedCastle.index)}
                    className={`flex items-center justify-center gap-1.5 py-1.5 text-body ${
                      isSelectedCastleWatched ? 'nx-btn-primary' : 'nx-btn'
                    }`}
                  >
                    {isSelectedCastleWatched ? (
                      <BellRing className="h-3.5 w-3.5" />
                    ) : (
                      <Bell className="h-3.5 w-3.5" />
                    )}
                    {isSelectedCastleWatched ? t.war.unwatchCastle : t.war.watchCastle}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleWatchAccount(league, selectedCastle.account)}
                    className={`flex items-center justify-center gap-1.5 py-1.5 text-body ${
                      isSelectedAccountWatched ? 'nx-btn-primary' : 'nx-btn'
                    }`}
                  >
                    <Users className="h-3.5 w-3.5" />
                    {isSelectedAccountWatched ? t.war.unwatchAccount : t.war.watchAccount}
                  </button>
                </div>
              </div>
            )}

            {/* Intel Sub-tabs */}
            <div className="shrink-0 border-b border-line p-2">
              <div className="nx-segment flex w-full">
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
                    className={`flex-1 justify-center rounded-[5px] py-1 text-body font-medium transition-colors ${
                      rightTab === id
                        ? 'bg-raised text-ink'
                        : 'text-ink-3 hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scrollable Intel Body */}
            <div className="min-h-0 flex-1 overflow-y-auto text-body">
              {rightTab === 'leaderboard' && (
                <div className="divide-y divide-line">
                  {leaderboard.length === 0 ? (
                    <div className="p-6 text-center text-body text-ink-3">
                      {loading
                        ? locale === 'fr'
                          ? 'Chargement…'
                          : 'Loading…'
                        : locale === 'fr'
                          ? 'Aucune citadelle chargée pour cette ligue.'
                          : 'No citadels loaded for this league.'}
                    </div>
                  ) : (
                    leaderboard.slice(0, 50).map((entry, idx) => (
                      <button
                        key={entry.account}
                        type="button"
                        onClick={() => focusCastle(entry.strongestCastleIndex)}
                        className="flex w-full items-center justify-between px-3.5 py-2 text-left transition-colors hover:bg-veil"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="w-5 font-mono-num text-small text-ink-3">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <FactionSigil faction={entry.faction} className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate text-ink">{entry.account}</span>
                        </div>
                        <div className="ml-2 flex shrink-0 items-center gap-2.5 font-mono-num text-small">
                          <span className="font-semibold text-ink">{entry.castles}x</span>
                          <span className="w-12 text-right text-ink-3">
                            {formatNumber(entry.totalCommanders)}
                          </span>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}

              {rightTab === 'events' && (
                <div>
                  {events.length === 0 && recentCaptures.length === 0 ? (
                    <div className="p-6 text-center text-body text-ink-3">
                      {loading
                        ? locale === 'fr'
                          ? 'Chargement…'
                          : 'Loading…'
                        : locale === 'fr'
                          ? 'Aucun événement ou capture récente disponible.'
                          : 'No live events or recent captures available.'}
                    </div>
                  ) : (
                    <>
                      {events.length > 0 && (
                        <>
                          <div className="border-b border-line bg-inset px-3.5 py-1.5 text-small font-medium text-ink-2">
                            {t.war.liveEventsHeader} ({events.length})
                          </div>
                          <div className="divide-y divide-line">
                            {events.slice(0, 30).map((ev) => (
                              <button
                                key={ev.id}
                                type="button"
                                onClick={() => focusCastle(ev.castleIndex)}
                                className="w-full px-3.5 py-2 text-left transition-colors hover:bg-veil"
                              >
                                <div className="flex items-center justify-between font-mono-num text-small">
                                  <span className="font-semibold text-ink">
                                    {t.war.citadel} #{ev.castleIndex}
                                  </span>
                                  <span className="text-ink-3">
                                    {formatRelativeTime(ev.timestamp, locale)}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-body text-ink-2">
                                  {ev.eventType === 'captured' ? (
                                    <>
                                      <strong className="text-ink">
                                        {ev.newAccount || ev.newFaction}
                                      </strong>{' '}
                                      {t.war.capturedEvent} #{ev.castleIndex}
                                      {ev.oldFaction ? ` (${ev.oldFaction} → ${ev.newFaction})` : ''}
                                    </>
                                  ) : ev.eventType === 'blood_moon_started' ? (
                                    <span className="text-loss-hi">
                                      {t.war.bloodMoonEvent} #{ev.castleIndex}
                                    </span>
                                  ) : (
                                    <span className="text-warn-hi">
                                      {t.war.citadel} #{ev.castleIndex} {t.war.underAttackEvent}
                                    </span>
                                  )}
                                </div>
                              </button>
                            ))}
                          </div>
                        </>
                      )}

                      <div className="border-y border-line bg-inset px-3.5 py-1.5 text-small font-medium text-ink-3">
                        {t.war.recentCapturesHeader} ({recentCaptures.length})
                      </div>
                      <div className="divide-y divide-line">
                        {recentCaptures.map((c) => (
                          <button
                            key={`cap-${c.index}`}
                            type="button"
                            onClick={() => focusCastle(c.index)}
                            className="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left transition-colors hover:bg-veil"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <FactionSigil faction={c.faction} className="h-3.5 w-3.5 shrink-0" />
                              <div className="min-w-0">
                                <div className="truncate text-ink">{c.account}</div>
                                <div className="font-mono-num text-small text-ink-3">
                                  #{c.index} · {c.faction} · {formatNumber(c.commanders)} cmd
                                </div>
                              </div>
                            </div>
                            <span className="shrink-0 font-mono-num text-small text-ink-3">
                              {formatRelativeTime(c.captured, locale)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {rightTab === 'factions' && (
                <div className="divide-y divide-line">
                  {factionSummaries.length === 0 ? (
                    <div className="p-6 text-center text-body text-ink-3">
                      {loading
                        ? locale === 'fr'
                          ? 'Chargement…'
                          : 'Loading…'
                        : locale === 'fr'
                          ? 'Aucune donnée de faction disponible.'
                          : 'No faction breakdown available.'}
                    </div>
                  ) : (
                    factionSummaries.map((fs) => (
                    <div key={fs.faction} className="p-3.5">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-2">
                          <FactionSigil faction={fs.faction} className="h-4 w-4" />
                          <span
                            className="font-display text-lead font-semibold"
                            style={{ color: FACTION_COLORS[fs.faction].primary }}
                          >
                            {fs.faction}
                          </span>
                        </span>
                        <span className="font-mono-num text-lead font-semibold text-ink">
                          {fs.castles} ({Math.round(fs.share * 100)}%)
                        </span>
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-2 font-mono-num text-small text-ink-3">
                        <div>
                          CMD <strong className="text-ink">{formatNumber(fs.commanders)}</strong>
                        </div>
                        <div>
                          STR{' '}
                          <strong className="text-ink">
                            {Math.round(fs.avgStrength * 100)}%
                          </strong>
                        </div>
                        <div className="text-right">
                          {t.war.frontline}{' '}
                          <strong className="text-loss">{fs.frontlineCastles}</strong>
                        </div>
                      </div>
                    </div>
                  ))
                  )}

                  {hotspots.length > 0 && (
                    <div>
                      <div className="bg-inset px-3.5 py-1.5 text-small font-medium text-loss-hi">
                        {t.war.frontlineHotspots}
                      </div>
                      <div className="divide-y divide-line">
                        {hotspots.map(({ castle, vulnerability, enemyNeighbors }) => (
                          <button
                            key={`hot-${castle.index}`}
                            type="button"
                            onClick={() => focusCastle(castle.index)}
                            className="flex w-full items-center justify-between px-3.5 py-2 text-left transition-colors hover:bg-veil"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <FactionSigil faction={castle.faction} className="h-3.5 w-3.5 shrink-0" />
                              <span className="font-mono-num text-ink">#{castle.index}</span>
                              <span className="truncate text-ink-2">{castle.account}</span>
                            </div>
                            <span className="ml-2 shrink-0 font-mono-num text-small text-loss">
                              {Math.round(vulnerability * 100)}% · {enemyNeighbors}⚔
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {factionTimeline.length >= 2 && (
                    <div className="p-3.5">
                      <div className="mb-2 text-body font-medium text-ink-3">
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

      {/* Bottom Status & Timelapse Strip */}
      <footer className="flex h-10 shrink-0 items-center justify-between gap-4 border-t border-line bg-bar px-4 text-body">
        <div className="flex flex-1 items-center gap-2.5">
          <span className="text-body font-medium text-ink-3">{t.war.timelapse}</span>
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
                className="nx-btn-primary flex h-6.5 items-center gap-1 px-2.5 text-body"
              >
                {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                {isPlaying ? t.war.pause : t.war.play}
              </button>
              <button
                type="button"
                onClick={() => setPlaySpeed((s) => (s === 1 ? 2 : s === 2 ? 4 : 1))}
                className="nx-btn h-6.5 px-2 font-mono-num text-small"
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
              <span className="font-mono-num text-small text-ink-3">
                {(frameCursor === null ? frames.length : frameCursor + 1)}/{frames.length}
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setFrameCursor(null);
                }}
                className={`rounded-md px-2 py-0.5 font-mono-num text-small font-semibold transition-colors ${
                  frameCursor === null
                    ? 'border border-gain/40 bg-gain/15 text-gain-hi'
                    : 'text-ink-3 hover:text-ink'
                }`}
              >
                {t.war.liveNow}
              </button>
            </>
          ) : (
            <span className="truncate text-body text-ink-3">{t.war.noHistoryYet}</span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-4 font-mono-num text-small text-ink-3">
          <span ref={coordsWrapRef} style={{ display: 'none' }}>
            Atlas <strong ref={coordsValueRef} className="text-ink" />
          </span>
          {activeTimestamp && (
            <span>
              {t.war.sync}{' '}
              <strong className="text-ink">{formatRelativeTime(activeTimestamp, locale)}</strong>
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
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="h-[76px] w-full rounded-md border border-line bg-inset p-1"
    >
      {(['Ezomyte', 'Maraketh', 'Karui'] as const).map((f) => (
        <path
          key={f}
          d={buildPath(f)}
          fill="none"
          stroke={FACTION_COLORS[f].primary}
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
};
