import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildTradeWhisperReplies,
  computeLiveZoneElapsedSec,
  formatClockDuration,
  type ClientMapRun,
  type ClientSessionSummary,
  type Locale,
} from '@poe2-nexus/shared';
import {
  Activity,
  ArrowUpCircle,
  Check,
  Clock,
  Coffee,
  Copy,
  Crown,
  Eye,
  Flame,
  FolderSearch,
  Home,
  Layers,
  MapPin,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Skull,
  Swords,
  Timer,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { useSessionTracker } from '../../hooks/useSessionTracker';
import { copyClipboardText } from '../../lib/bridge';

interface SessionTrackerViewProps {
  clientLogPath: string;
  locale: Locale;
  hudEnabled?: boolean;
  onToggleHud?: () => void;
  onOpenSettings?: () => void;
}

type RunFilter = 'all' | 'map' | 'boss' | 'zones';
type RightFeedTab = 'whispers' | 'milestones';

function formatDeltaSec(deltaSec: number): string {
  const sign = deltaSec <= 0 ? '-' : '+';
  return `${sign}${formatClockDuration(Math.abs(deltaSec))}`;
}

/** Isolated 1-second zone clock so the full SessionTrackerView never re-renders every second. */
const LiveZoneClock: React.FC<{
  summary: ClientSessionSummary;
  className?: string;
}> = ({ summary, className }) => {
  const active = Boolean(summary.currentZone && !summary.isAfk);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      if (!document.hidden) setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [active, summary]);

  const sec = computeLiveZoneElapsedSec(summary, nowMs);
  return <span className={className}>{formatClockDuration(sec)}</span>;
};

/** Isolated 1-second session duration readout. */
const LiveSessionClock: React.FC<{
  sessionStartedAt?: string | null;
  active: boolean;
}> = ({ sessionStartedAt, active }) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!active || !sessionStartedAt) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      if (!document.hidden) setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [active, sessionStartedAt]);

  let sec = 0;
  if (sessionStartedAt) {
    const startMs = Date.parse(sessionStartedAt);
    if (Number.isFinite(startMs)) {
      sec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
    }
  }
  return <>{formatClockDuration(sec)}</>;
};

export const SessionTrackerView: React.FC<SessionTrackerViewProps> = ({
  clientLogPath,
  locale,
  hudEnabled,
  onToggleHud,
  onOpenSettings,
}) => {
  const isFr = locale === 'fr';
  const {
    summary,
    logFound,
    logPathUsed,
    loading,
    autoPoll,
    setAutoPoll,
    prefs,
    setScope,
    resetSession,
    clearReset,
    refreshNow,
  } = useSessionTracker({
    clientLogPath,
    enabled: true,
    pollIntervalMs: 2000,
    enableTick: false,
  });

  const [runFilter, setRunFilter] = useState<RunFilter>('all');
  const [rightTab, setRightTab] = useState<RightFeedTab>('whispers');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [hoveredBarId, setHoveredBarId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const filteredRuns = useMemo(() => {
    if (runFilter === 'map') return summary.mapRuns.filter((r) => r.kind === 'map');
    if (runFilter === 'boss') return summary.mapRuns.filter((r) => r.kind === 'boss');
    return summary.mapRuns;
  }, [summary.mapRuns, runFilter]);

  const paceBars = useMemo(() => {
    return summary.mapRuns
      .filter((r) => r.status === 'completed' && r.activeDurationSec >= 10)
      .slice(0, 20)
      .reverse();
  }, [summary.mapRuns]);

  const maxBarSec = useMemo(
    () => Math.max(60, ...paceBars.map((b) => b.activeDurationSec)),
    [paceBars]
  );

  const hoveredBar = useMemo(
    () => (hoveredBarId ? paceBars.find((b) => b.id === hoveredBarId) ?? null : null),
    [hoveredBarId, paceBars]
  );

  const isBossZone = summary.currentZoneKind === 'boss';
  const isMapZone = summary.currentZoneKind === 'map';
  const isCampaignZone = summary.currentZoneKind === 'campaign';
  const isCombatZone = isMapZone || isBossZone || isCampaignZone;
  const sessionTickActive = Boolean(summary.sessionStartedAt && !summary.isAfk);

  const statusPill = useMemo(() => {
    if (summary.isAfk) {
      return {
        label: 'AFK',
        dotClass: 'bg-[#d69a47]',
        badgeClass: 'border-[#d69a47]/40 bg-[#d69a47]/14 text-[#ecc280]',
        chronoClass: 'text-[#ecc280]',
      };
    }
    if (isBossZone) {
      return {
        label: isFr ? 'Boss Pinnacle' : 'Boss Arena',
        dotClass: 'bg-[#b785d6] animate-pulse',
        badgeClass: 'border-[#b785d6]/40 bg-[#b785d6]/14 text-[#d8b8ec]',
        chronoClass: 'text-[#d8b8ec]',
      };
    }
    if (isMapZone) {
      return {
        label: isFr ? 'En Map' : 'In Map',
        dotClass: 'bg-[#4eae80] animate-pulse',
        badgeClass: 'border-[#4eae80]/40 bg-[#4eae80]/14 text-[#7fd1a8]',
        chronoClass: 'text-[#7fd1a8]',
      };
    }
    if (isCampaignZone) {
      return {
        label: isFr ? 'Campagne' : 'Campaign',
        dotClass: 'bg-[#6b9bc3] animate-pulse',
        badgeClass: 'border-[#6b9bc3]/40 bg-[#6b9bc3]/14 text-[#9bc4e6]',
        chronoClass: 'text-[#9bc4e6]',
      };
    }
    return {
      label: summary.currentZoneKind === 'town' ? (isFr ? 'Ville' : 'Town') : 'Hideout',
      dotClass: 'bg-[#6b9bc3]',
      badgeClass: 'border-[#6b9bc3]/35 bg-[#6b9bc3]/12 text-[#ece9e2]',
      chronoClass: 'text-[#ece9e2]',
    };
  }, [summary.isAfk, summary.currentZoneKind, isBossZone, isMapZone, isCampaignZone, isFr]);

  const hideoutTone =
    summary.hideoutRatioPct <= 20
      ? 'text-[#4eae80]'
      : summary.hideoutRatioPct <= 35
        ? 'text-[#ece9e2]'
        : 'text-[#d85c5c]';

  const handleCopy = (id: string, text: string) => {
    void copyClipboardText(text).catch(() => {});
    setCopiedId(id);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId((cur) => (cur === id ? null : cur));
      copyTimerRef.current = null;
    }, 1300);
  };

  if (!logFound) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#111110] p-6">
        <div className="max-w-lg rounded-[10px] border border-[rgba(245,240,230,0.1)] bg-[#1a1a18] p-6 text-center shadow-xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg border border-[#c99c5e]/35 bg-[#c99c5e]/12 text-[#c99c5e]">
            <FolderSearch className="h-6 w-6" />
          </div>
          <h1 className="mt-4 font-display text-[15px] font-semibold text-[#ece9e2]">
            {isFr ? 'Fichier Client.txt PoE2 non détecté' : 'PoE2 Client.txt not detected'}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-[#938e85]">
            {isFr
              ? 'PoE2 Nexus lit Client.txt en lecture seule pour suivre vos maps, temps par run, Hideout %, morts et whispers sans aucune modification du jeu.'
              : 'PoE2 Nexus reads Client.txt strictly read-only to track maps, clear times, hideout ratio, deaths, and trade whispers with zero game tampering.'}
          </p>
          <p className="mt-2 font-mono-num text-[10.5px] text-[#747068]">
            {logPathUsed || 'Steam / Grinding Gear Games / Path of Exile 2 / logs / Client.txt'}
          </p>
          <div className="mt-5 flex items-center justify-center gap-2.5">
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="nx-btn-primary px-4 py-2 text-[12px]"
              >
                {isFr ? 'Configurer dans Paramètres' : 'Set path in Settings'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void refreshNow()}
              className="nx-btn flex items-center gap-1.5 px-3.5 py-2 text-[12px]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {isFr ? 'Rescanner' : 'Rescan'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-y-auto bg-[#111110] p-4 text-xs text-[#ece9e2]">
      {/* 1) Hero Live Chrono Banner */}
      <div
        className={`relative shrink-0 overflow-hidden rounded-lg border border-[rgba(245,240,230,0.085)] border-l-2 bg-[#1a1a18] p-4 ${
          isBossZone
            ? 'border-l-[#b785d6]'
            : isMapZone
              ? 'border-l-[#4eae80]'
              : 'border-l-[#c99c5e]'
        }`}
      >
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          {/* Left: Live Zone + Isolated Ticking Chrono */}
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex flex-col items-center justify-center rounded-lg border border-[rgba(245,240,230,0.08)] bg-[#131311] px-4 py-2.5">
              <div className="flex items-center gap-1.5 text-[10.5px] text-[#938e85]">
                <Timer className="h-3 w-3 text-[#c99c5e]" />
                {isCombatZone ? (isFr ? 'Chrono map' : 'Map timer') : 'Hideout'}
              </div>
              <LiveZoneClock
                summary={summary}
                className={`mt-0.5 font-mono-num text-3xl font-semibold tracking-tight tabular-nums ${statusPill.chronoClass}`}
              />
              <div className="font-mono-num text-[10px] text-[#747068]">
                Session{' '}
                <LiveSessionClock
                  sessionStartedAt={summary.sessionStartedAt}
                  active={sessionTickActive}
                />
              </div>
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-[11px] font-medium ${statusPill.badgeClass}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${statusPill.dotClass}`} />
                  {statusPill.label}
                </span>

                {summary.currentZoneWaystoneTier !== undefined && (
                  <span className="rounded-md border border-[#c99c5e]/40 bg-[#c99c5e]/14 px-2 py-0.5 font-mono-num text-[10.5px] font-semibold text-[#eed49f]">
                    T{summary.currentZoneWaystoneTier} · Lv {summary.currentZoneLevel}
                  </span>
                )}

                {summary.currentZoneWaystoneTier === undefined && summary.currentZoneLevel && (
                  <span className="rounded-md border border-[rgba(245,240,230,0.1)] bg-[rgba(245,240,230,0.04)] px-2 py-0.5 font-mono-num text-[10.5px] text-[#b5b0a6]">
                    Lv {summary.currentZoneLevel}
                  </span>
                )}

                {isCombatZone && summary.currentZonePortals > 1 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-[#6b9bc3]/35 bg-[#6b9bc3]/12 px-2 py-0.5 font-mono-num text-[10.5px] text-[#9bc4e6]">
                    <Layers className="h-3 w-3" />
                    {summary.currentZonePortals} {isFr ? 'portails' : 'portals'}
                  </span>
                )}

                {isCombatZone && summary.currentZoneDeaths > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-[#d85c5c]/40 bg-[#d85c5c]/14 px-2 py-0.5 font-mono-num text-[10.5px] font-semibold text-[#f0a5a5]">
                    <Skull className="h-3 w-3" />
                    {summary.currentZoneDeaths}
                  </span>
                )}
              </div>

              <h1 className="truncate font-display text-lg font-semibold text-[#ece9e2]">
                {summary.currentZone ||
                  (isFr ? 'En attente de zone PoE2…' : 'Waiting for PoE2 zone…')}
              </h1>

              <div className="flex flex-wrap items-center gap-3 font-mono-num text-[11px] text-[#938e85]">
                {summary.characterName && (
                  <span className="flex items-center gap-1.5 text-[#b5b0a6]">
                    <Crown className="h-3.5 w-3.5 text-[#c99c5e]" />
                    <strong className="font-sans text-[#ece9e2]">{summary.characterName}</strong>
                    {summary.characterAscendancy && (
                      <span className="font-sans text-[#747068]">
                        ({summary.characterAscendancy})
                      </span>
                    )}
                    {summary.characterLevel && (
                      <span className="text-[#eed49f]">Lv {summary.characterLevel}</span>
                    )}
                  </span>
                )}
                <span className="truncate text-[#747068]" title={logPathUsed}>
                  {logPathUsed.split(/[/\\]/).slice(-2).join('/')}
                </span>
              </div>
            </div>
          </div>

          {/* Right: Session Controls + Mini HUD Shortcut */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="nx-segment">
              <button
                type="button"
                onClick={() => void setScope('current')}
                className={`nx-segment-btn ${prefs.scope === 'current' ? 'nx-segment-btn-active' : ''}`}
              >
                {isFr ? 'Session active' : 'Current session'}
              </button>
              <button
                type="button"
                onClick={() => void setScope('all')}
                className={`nx-segment-btn ${prefs.scope === 'all' ? 'nx-segment-btn-active' : ''}`}
              >
                {isFr
                  ? `Tout le log (${summary.sessionCountInLog})`
                  : `Full log (${summary.sessionCountInLog})`}
              </button>
            </div>

            {prefs.resetAtIso ? (
              <button
                type="button"
                onClick={() => void clearReset()}
                title={
                  isFr
                    ? 'Annuler le reset manuel et revoir la session complète'
                    : 'Undo manual reset'
                }
                className="flex h-8 items-center gap-1.5 rounded-md border border-[#d69a47]/40 bg-[#d69a47]/14 px-3 text-[11px] font-medium text-[#ecc280] transition-colors hover:bg-[#d69a47]/22"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {isFr ? 'Reset actif · Voir tout' : 'Reset active · Undo'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void resetSession()}
                title={
                  isFr
                    ? 'Démarrer un nouveau compteur de session (synchronisé avec le Mini-HUD)'
                    : 'Start a fresh session counter (synced with Mini-HUD)'
                }
                className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[11px]"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#b5b0a6]" />
                {isFr ? 'Nouvelle session' : 'New session'}
              </button>
            )}

            {onToggleHud && (
              <button
                type="button"
                onClick={onToggleHud}
                className={`flex h-8 items-center gap-1.5 rounded-md border px-3 text-[11px] font-medium transition-colors ${
                  hudEnabled
                    ? 'border-[#4eae80]/45 bg-[#4eae80]/15 text-[#7fd1a8] hover:bg-[#4eae80]/22'
                    : 'nx-btn'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                {hudEnabled
                  ? 'Mini-HUD ON'
                  : isFr
                    ? 'Afficher Mini-HUD'
                    : 'Show Mini-HUD'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setAutoPoll(!autoPoll)}
              title={
                isFr
                  ? 'Lecture auto toutes les 2 secondes (zéro charge disque si inchangé)'
                  : 'Auto tail every 2s (zero disk read when unchanged)'
              }
              className={`flex h-8 items-center gap-1.5 rounded-md border px-2.5 font-mono-num text-[10.5px] font-medium transition-colors ${
                autoPoll
                  ? 'border-[#4eae80]/35 bg-[#4eae80]/12 text-[#7fd1a8]'
                  : 'border-[rgba(245,240,230,0.12)] bg-[#232320] text-[#938e85]'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              {autoPoll ? 'Live 2s' : 'Pause'}
            </button>

            <button
              type="button"
              onClick={() => void refreshNow()}
              title={isFr ? 'Forcer la relecture de Client.txt' : 'Force refresh Client.txt'}
              aria-label="Refresh log"
              className="nx-btn flex h-8 w-8 items-center justify-center"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* 2) 5-Card Session KPI Strip */}
      <div className="grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-3.5">
          <div className="flex items-center justify-between text-[11px] text-[#938e85]">
            <span>{isFr ? 'Maps terminées' : 'Maps completed'}</span>
            <Swords className="h-3.5 w-3.5 text-[#c99c5e]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2 font-mono-num">
            <span className="text-2xl font-semibold text-[#ece9e2]">{summary.totalMapsRun}</span>
            {summary.bossesRun > 0 && (
              <span className="rounded-md bg-[#b785d6]/16 px-2 py-0.5 text-[10.5px] font-medium text-[#d8b8ec]">
                {summary.bossesRun} Boss
              </span>
            )}
          </div>
          <div className="mt-1 font-mono-num text-[10.5px] text-[#747068]">
            {isFr ? 'Combat' : 'Combat'}: {formatClockDuration(summary.totalMapTimeSec)}
          </div>
        </div>

        <div className="rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-3.5">
          <div className="flex items-center justify-between text-[11px] text-[#938e85]">
            <span>{isFr ? 'Durée moy. / map' : 'Avg map time'}</span>
            <Clock className="h-3.5 w-3.5 text-[#4eae80]" />
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-[#7fd1a8]">
            {summary.avgMapDurationSec > 0 ? formatClockDuration(summary.avgMapDurationSec) : '—'}
          </div>
          <div className="mt-1 truncate font-mono-num text-[10.5px] text-[#747068]">
            {summary.fastestMap ? (
              <>
                <Zap className="mr-0.5 inline h-3 w-3 text-[#c99c5e]" />
                {isFr ? 'Record' : 'Best'}: {formatClockDuration(summary.fastestMap.durationSec)} (
                {summary.fastestMap.zoneName})
              </>
            ) : isFr ? (
              'Hors temps AFK'
            ) : (
              'Excludes AFK time'
            )}
          </div>
        </div>

        <div className="rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-3.5">
          <div className="flex items-center justify-between text-[11px] text-[#938e85]">
            <span>{isFr ? 'Cadence (maps/h)' : 'Clear pace'}</span>
            <TrendingUp className="h-3.5 w-3.5 text-[#c99c5e]" />
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-[#ece9e2]">
            {summary.mapsPerHour > 0 ? `${summary.mapsPerHour.toFixed(1)}` : '—'}
            <span className="ml-1 text-xs font-normal text-[#747068]">/h</span>
          </div>
          <div className="mt-1 font-mono-num text-[10.5px] text-[#747068]">
            {summary.totalAfkTimeSec > 0
              ? `${isFr ? 'AFK déduit' : 'AFK excluded'}: ${formatClockDuration(summary.totalAfkTimeSec)}`
              : isFr
                ? 'Rythme actif réel'
                : 'Net active pace'}
          </div>
        </div>

        <div className="rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-3.5">
          <div className="flex items-center justify-between text-[11px] text-[#938e85]">
            <span>{isFr ? 'Temps Hideout' : 'Hideout ratio'}</span>
            <Home className="h-3.5 w-3.5 text-[#6b9bc3]" />
          </div>
          <div className={`mt-1.5 font-mono-num text-2xl font-semibold ${hideoutTone}`}>
            {summary.hideoutRatioPct}%
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[rgba(245,240,230,0.07)]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#d85c5c] via-[#d69a47] to-[#4eae80] transition-all duration-500"
              style={{
                width: `${Math.min(100, Math.max(4, 100 - summary.hideoutRatioPct))}%`,
              }}
            />
          </div>
          <div className="mt-1 font-mono-num text-[10.5px] text-[#747068]">
            Hideout: {formatClockDuration(summary.totalHideoutTimeSec)}
          </div>
        </div>

        <div className="col-span-2 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-3.5 sm:col-span-1">
          <div className="flex items-center justify-between text-[11px] text-[#938e85]">
            <span>{isFr ? 'Morts & niveaux' : 'Deaths & levels'}</span>
            <Skull className="h-3.5 w-3.5 text-[#d85c5c]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-3 font-mono-num">
            <span className="text-2xl font-semibold text-[#f0a5a5]">{summary.deathsCount}</span>
            <span className="inline-flex items-center gap-1 rounded-md border border-[#4eae80]/35 bg-[#4eae80]/12 px-2 py-0.5 text-xs font-medium text-[#7fd1a8]">
              <ArrowUpCircle className="h-3 w-3" />+{summary.levelUpsCount} Lv
            </span>
          </div>
          <div className="mt-1 font-mono-num text-[10.5px] text-[#747068]">
            {summary.linesParsed.toLocaleString()} {isFr ? 'lignes lues' : 'log lines'}
          </div>
        </div>
      </div>

      {/* 3) Map Clear-Time Pace Chart */}
      {paceBars.length >= 2 && (
        <div className="shrink-0 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] px-4 py-3">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11.5px] font-medium text-[#b5b0a6]">
              <Flame className="h-3.5 w-3.5 text-[#c99c5e]" />
              {isFr
                ? `Régularité des ${paceBars.length} dernières maps`
                : `Last ${paceBars.length} completed map clear times`}
            </div>
            <div className="flex items-center gap-3 font-mono-num text-[10.5px] text-[#747068]">
              {hoveredBar ? (
                <span className="text-[#ece9e2]">
                  <strong className="font-sans">{hoveredBar.zoneName}</strong>
                  {hoveredBar.waystoneTier ? ` T${hoveredBar.waystoneTier}` : ''} ·{' '}
                  <strong className="text-[#7fd1a8]">
                    {formatClockDuration(hoveredBar.activeDurationSec)}
                  </strong>
                  {hoveredBar.portals > 1 ? ` · ${hoveredBar.portals}P` : ''}
                  {hoveredBar.deaths > 0 ? ` · ☠${hoveredBar.deaths}` : ''}
                </span>
              ) : (
                <>
                  <span>
                    {isFr ? 'Moy.' : 'Avg'}:{' '}
                    <strong className="text-[#ece9e2]">
                      {formatClockDuration(summary.avgMapDurationSec)}
                    </strong>
                  </span>
                  {summary.slowestMap && (
                    <span>
                      Max:{' '}
                      <strong className="text-[#b5b0a6]">
                        {formatClockDuration(summary.slowestMap.durationSec)}
                      </strong>
                    </span>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="relative flex h-16 items-end gap-1.5 pt-2">
            {summary.avgMapDurationSec > 0 && (
              <div
                className="pointer-events-none absolute right-0 left-0 border-t border-dashed border-[#c99c5e]/45"
                style={{
                  bottom: `${Math.min(95, Math.max(8, (summary.avgMapDurationSec / maxBarSec) * 100))}%`,
                }}
              />
            )}
            {paceBars.map((bar) => {
              const pct = Math.max(10, Math.round((bar.activeDurationSec / maxBarSec) * 100));
              const isFast =
                summary.avgMapDurationSec > 0 && bar.activeDurationSec <= summary.avgMapDurationSec;
              const barColor =
                bar.kind === 'boss'
                  ? 'bg-[#9b7bc4]/80 hover:bg-[#b785d6]'
                  : bar.deaths > 0
                    ? 'bg-[#d85c5c]/75 hover:bg-[#e47070]'
                    : isFast
                      ? 'bg-[#4eae80]/75 hover:bg-[#61c093]'
                      : 'bg-[#c99c5e]/65 hover:bg-[#d8ae73]';
              return (
                <div
                  key={bar.id}
                  onMouseEnter={() => setHoveredBarId(bar.id)}
                  onMouseLeave={() => setHoveredBarId(null)}
                  className="group flex h-full flex-1 flex-col justify-end"
                >
                  <div
                    className={`w-full rounded-t-[3px] transition-colors ${barColor}`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4) 2-Column Workspace: Map Run Ledger (7 cols) + Whispers & Milestones (5 cols) */}
      <div className="grid min-h-[320px] flex-1 grid-cols-1 gap-3.5 lg:grid-cols-12">
        {/* Left: Map Runs Ledger */}
        <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] lg:col-span-7">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[rgba(245,240,230,0.08)] px-4 py-2.5">
            <div className="flex items-center gap-2 font-display text-[12.5px] font-semibold text-[#ece9e2]">
              <MapPin className="h-3.5 w-3.5 text-[#c99c5e]" />
              {runFilter === 'zones'
                ? isFr
                  ? `Flux brut des zones (${summary.recentZones.length})`
                  : `Raw zone feed (${summary.recentZones.length})`
                : isFr
                  ? `Historique des maps (${filteredRuns.length})`
                  : `Map runs (${filteredRuns.length})`}
            </div>
            <div className="nx-segment">
              {(
                [
                  ['all', isFr ? 'Toutes' : 'All'],
                  ['map', 'Maps'],
                  ['boss', 'Boss'],
                  ['zones', isFr ? 'Brut' : 'Raw'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRunFilter(id)}
                  className={`rounded-[5px] px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                    runFilter === id
                      ? 'bg-[#252521] text-[#ece9e2]'
                      : 'text-[#938e85] hover:text-[#ece9e2]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 divide-y divide-[rgba(245,240,230,0.045)] overflow-y-auto">
            {runFilter === 'zones' ? (
              summary.recentZones.length === 0 ? (
                <div className="p-6 text-center text-[#938e85]">
                  {isFr
                    ? 'Aucune zone enregistrée sur cette session.'
                    : 'No zones recorded in this session.'}
                </div>
              ) : (
                summary.recentZones.map((z) => (
                  <div
                    key={z.id}
                    className="flex items-center justify-between gap-3 px-4 py-2 transition-colors hover:bg-[rgba(245,240,230,0.025)]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          z.kind === 'boss'
                            ? 'bg-[#b785d6]'
                            : z.kind === 'map'
                              ? 'bg-[#4eae80]'
                              : z.isHideoutOrTown
                                ? 'bg-[#747068]'
                                : 'bg-[#6b9bc3]'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`truncate font-medium ${
                              z.isHideoutOrTown ? 'text-[#938e85]' : 'text-[#ece9e2]'
                            }`}
                          >
                            {z.zoneName}
                          </span>
                          {z.waystoneTier && (
                            <span className="rounded bg-[#c99c5e]/16 px-1.5 py-0.5 font-mono-num text-[9.5px] font-semibold text-[#eed49f]">
                              T{z.waystoneTier}
                            </span>
                          )}
                          {z.areaLevel && !z.waystoneTier && (
                            <span className="font-mono-num text-[10px] text-[#747068]">
                              Lv {z.areaLevel}
                            </span>
                          )}
                          {z.deaths > 0 && (
                            <span className="font-mono-num text-[10px] text-[#f0a5a5]">
                              ☠ {z.deaths}
                            </span>
                          )}
                        </div>
                        <div className="font-mono-num text-[10px] text-[#747068]">
                          {new Date(z.enteredAt).toLocaleTimeString()}
                          {z.loadTimeSec !== undefined && ` · load ${z.loadTimeSec.toFixed(1)}s`}
                          {z.afkSec > 0 && ` · AFK ${formatClockDuration(z.afkSec)}`}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono-num text-xs font-medium text-[#b5b0a6]">
                      {z.isOngoing ? (
                        <LiveZoneClock summary={summary} />
                      ) : (
                        formatClockDuration(z.activeDurationSec)
                      )}
                    </span>
                  </div>
                ))
              )
            ) : filteredRuns.length === 0 ? (
              <div className="p-6 text-center text-[#938e85]">
                <p>
                  {isFr
                    ? 'Aucune map détectée dans cette session pour le moment.'
                    : 'No map runs detected in this session yet.'}
                </p>
                {prefs.scope === 'current' && summary.sessionCountInLog > 1 && (
                  <button
                    type="button"
                    onClick={() => void setScope('all')}
                    className="nx-btn mt-2.5 px-3 py-1 text-[11px]"
                  >
                    {isFr
                      ? `Afficher les ${summary.sessionCountInLog} sessions du log`
                      : `View all ${summary.sessionCountInLog} sessions in log`}
                  </button>
                )}
              </div>
            ) : (
              filteredRuns.map((run: ClientMapRun) => {
                const isActive = run.status === 'active';
                const delta =
                  !isActive && summary.avgMapDurationSec > 0
                    ? run.activeDurationSec - summary.avgMapDurationSec
                    : null;

                return (
                  <div
                    key={run.id}
                    className={`flex items-center justify-between gap-3 px-4 py-2.5 transition-colors ${
                      isActive
                        ? 'bg-[#4eae80]/[0.07]'
                        : 'hover:bg-[rgba(245,240,230,0.025)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isActive && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#4eae80]/18 px-2 py-0.5 font-mono-num text-[9.5px] font-semibold text-[#7fd1a8]">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#4eae80]" />
                            {isFr ? 'En cours' : 'Live'}
                          </span>
                        )}
                        <span className="truncate text-[12.5px] font-medium text-[#ece9e2]">
                          {run.zoneName}
                        </span>
                        {run.kind === 'boss' && (
                          <span className="rounded-md border border-[#b785d6]/35 bg-[#b785d6]/14 px-1.5 py-0.5 font-mono-num text-[9.5px] font-semibold text-[#d8b8ec]">
                            Boss
                          </span>
                        )}
                        {run.waystoneTier !== undefined ? (
                          <span className="rounded-md border border-[#c99c5e]/35 bg-[#c99c5e]/14 px-1.5 py-0.5 font-mono-num text-[9.5px] font-semibold text-[#eed49f]">
                            T{run.waystoneTier}
                          </span>
                        ) : (
                          run.areaLevel && (
                            <span className="rounded-md bg-[rgba(245,240,230,0.06)] px-1.5 py-0.5 font-mono-num text-[9.5px] text-[#938e85]">
                              Lv {run.areaLevel}
                            </span>
                          )
                        )}
                        {run.portals > 1 && (
                          <span
                            title={
                              isFr
                                ? 'Entrées de portail fusionnées sur la même seed'
                                : 'Portal re-entries merged by instance seed'
                            }
                            className="rounded-md bg-[#6b9bc3]/15 px-1.5 py-0.5 font-mono-num text-[9.5px] text-[#9bc4e6]"
                          >
                            ×{run.portals}P
                          </span>
                        )}
                        {run.deaths > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-[#d85c5c]/16 px-1.5 py-0.5 font-mono-num text-[9.5px] font-semibold text-[#f0a5a5]">
                            <Skull className="h-2.5 w-2.5" />
                            {run.deaths}
                          </span>
                        )}
                        {run.afkSec >= 15 && (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-[#d69a47]/14 px-1.5 py-0.5 font-mono-num text-[9.5px] text-[#ecc280]">
                            <Coffee className="h-2.5 w-2.5" />-{formatClockDuration(run.afkSec)}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono-num text-[10px] text-[#747068]">
                        {new Date(run.startedAt).toLocaleTimeString()}
                        {run.areaLevel ? ` · Area Lv ${run.areaLevel}` : ''}
                        {run.loadTimeSec !== undefined
                          ? ` · Load ${run.loadTimeSec.toFixed(1)}s`
                          : ''}
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-mono-num">
                      <div
                        className={`text-sm font-semibold tabular-nums ${
                          isActive ? 'text-[#7fd1a8]' : 'text-[#ece9e2]'
                        }`}
                      >
                        {isActive ? (
                          <LiveZoneClock summary={summary} />
                        ) : (
                          formatClockDuration(run.activeDurationSec)
                        )}
                      </div>
                      {delta !== null && (
                        <div
                          className={`text-[10px] ${
                            delta <= 0 ? 'text-[#4eae80]' : 'text-[#ecc280]'
                          }`}
                        >
                          {formatDeltaSec(delta)} {isFr ? 'vs moy.' : 'vs avg'}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Trade Whispers & Milestones */}
        <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] lg:col-span-5">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[rgba(245,240,230,0.08)] px-4 py-2.5">
            <div className="nx-segment">
              <button
                type="button"
                onClick={() => setRightTab('whispers')}
                className={`nx-segment-btn ${rightTab === 'whispers' ? 'nx-segment-btn-active' : ''}`}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Whispers ({summary.whispers.length})
              </button>
              <button
                type="button"
                onClick={() => setRightTab('milestones')}
                className={`nx-segment-btn ${rightTab === 'milestones' ? 'nx-segment-btn-active' : ''}`}
              >
                <Skull className="h-3.5 w-3.5" />
                {isFr ? 'Morts & niveaux' : 'Events'} ({summary.milestones.length})
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 divide-y divide-[rgba(245,240,230,0.045)] overflow-y-auto">
            {rightTab === 'whispers' ? (
              summary.whispers.length === 0 ? (
                <div className="p-6 text-center text-[#938e85]">
                  {isFr
                    ? 'Aucun whisper détecté dans cette session.'
                    : 'No whispers detected in this session.'}
                </div>
              ) : (
                summary.whispers.map((w) => (
                  <div
                    key={w.id}
                    className="px-4 py-2.5 transition-colors hover:bg-[rgba(245,240,230,0.025)]"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono-num text-[10.5px]">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`truncate font-semibold ${
                            w.direction === 'in' ? 'text-[#d8b8ec]' : 'text-[#9bc4e6]'
                          }`}
                        >
                          {w.direction === 'in' ? '←' : '→'} {w.player}
                        </span>
                        {w.isTrade && (
                          <span className="rounded bg-[#c99c5e]/18 px-1.5 py-0.5 text-[9px] font-semibold text-[#eed49f]">
                            Trade
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-[#747068]">
                        <span>{new Date(w.timestamp).toLocaleTimeString()}</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(w.id, `@${w.player} `)}
                          className="text-[#938e85] hover:text-[#ece9e2]"
                          title={isFr ? 'Copier @pseudo' : 'Copy @player'}
                          aria-label={isFr ? 'Copier pseudo' : 'Copy player'}
                        >
                          {copiedId === w.id ? (
                            <Check className="h-3 w-3 text-[#4eae80]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    </div>

                    {(w.tradeItem || w.tradePrice) && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono-num text-[10.5px]">
                        {w.tradeItem && (
                          <span className="rounded-md border border-[rgba(245,240,230,0.1)] bg-[#131311] px-2 py-0.5 text-[#ece9e2]">
                            {w.tradeItem}
                          </span>
                        )}
                        {w.tradePrice && (
                          <span className="rounded-md border border-[#c99c5e]/40 bg-[#c99c5e]/14 px-2 py-0.5 font-semibold text-[#eed49f]">
                            {w.tradePrice}
                          </span>
                        )}
                      </div>
                    )}

                    <p className="mt-1 text-[11.5px] leading-relaxed text-[#b5b0a6]">{w.message}</p>

                    {w.direction === 'in' && (
                      <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
                        {buildTradeWhisperReplies(w.player).map((rep) => {
                          const rk = `${w.id}:${rep.id}`;
                          return (
                            <button
                              key={rep.id}
                              type="button"
                              onClick={() => handleCopy(rk, rep.command)}
                              title={rep.command}
                              className={`rounded-md border px-2 py-0.5 font-medium transition-colors ${
                                copiedId === rk
                                  ? 'border-[#4eae80]/45 bg-[#4eae80]/16 text-[#7fd1a8]'
                                  : 'border-[rgba(245,240,230,0.1)] bg-[#131311] text-[#b5b0a6] hover:border-[#c99c5e]/45 hover:text-[#ece9e2]'
                              }`}
                            >
                              {copiedId === rk ? '✓' : isFr ? rep.labelFr : rep.labelEn}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))
              )
            ) : summary.milestones.length === 0 ? (
              <div className="p-6 text-center text-[#938e85]">
                {isFr
                  ? 'Aucune mort ni montée de niveau sur cette session.'
                  : 'No deaths or level-ups recorded in this session.'}
              </div>
            ) : (
              summary.milestones.map((ms) => (
                <div
                  key={ms.id}
                  className="flex items-center justify-between gap-2 px-4 py-2.5 text-[11.5px]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {ms.kind === 'death' ? (
                      <Skull className="h-4 w-4 shrink-0 text-[#d85c5c]" />
                    ) : (
                      <ArrowUpCircle className="h-4 w-4 shrink-0 text-[#4eae80]" />
                    )}
                    <div className="min-w-0">
                      <span
                        className={`font-semibold ${
                          ms.kind === 'death' ? 'text-[#f0a5a5]' : 'text-[#7fd1a8]'
                        }`}
                      >
                        {ms.character}
                      </span>
                      <span className="ml-1.5 text-[#b5b0a6]">{ms.detail}</span>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono-num text-[10px] text-[#747068]">
                    {new Date(ms.timestamp).toLocaleTimeString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
