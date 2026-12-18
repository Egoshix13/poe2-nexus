import React, { useMemo, useState } from 'react';
import {
  buildTradeWhisperReplies,
  formatClockDuration,
  type ClientMapRun,
  type Locale,
} from '@poe2-nexus/shared';
import {
  Activity,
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
  Sparkles,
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
    liveZoneSec,
    liveSessionSec,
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
  } = useSessionTracker({ clientLogPath, enabled: true, pollIntervalMs: 2000 });

  const [runFilter, setRunFilter] = useState<RunFilter>('all');
  const [rightTab, setRightTab] = useState<RightFeedTab>('whispers');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [hoveredBarId, setHoveredBarId] = useState<string | null>(null);

  const filteredRuns = useMemo(() => {
    if (runFilter === 'map') return summary.mapRuns.filter((r) => r.kind === 'map');
    if (runFilter === 'boss') return summary.mapRuns.filter((r) => r.kind === 'boss');
    return summary.mapRuns;
  }, [summary.mapRuns, runFilter]);

  // Last 20 completed runs (chronological left -> right) for the pace bar chart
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

  const isBossZone = summary.currentZoneKind === 'boss';
  const isMapZone = summary.currentZoneKind === 'map';
  const isCampaignZone = summary.currentZoneKind === 'campaign';
  const isCombatZone = isMapZone || isBossZone || isCampaignZone;

  const statusPill = useMemo(() => {
    if (summary.isAfk) {
      return {
        label: 'AFK',
        dotClass: 'bg-amber-400',
        badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
        chronoClass: 'text-amber-300',
      };
    }
    if (isBossZone) {
      return {
        label: isFr ? 'BOSS PINNACLE' : 'BOSS ARENA',
        dotClass: 'bg-fuchsia-400 animate-pulse',
        badgeClass: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-200',
        chronoClass: 'text-fuchsia-200',
      };
    }
    if (isMapZone) {
      return {
        label: isFr ? 'EN MAP' : 'IN MAP',
        dotClass: 'bg-[#3db885] animate-pulse',
        badgeClass: 'border-[#3db885]/40 bg-[#3db885]/15 text-emerald-200',
        chronoClass: 'text-[#8be9c0]',
      };
    }
    if (isCampaignZone) {
      return {
        label: isFr ? 'CAMPAGNE' : 'CAMPAIGN',
        dotClass: 'bg-sky-400 animate-pulse',
        badgeClass: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
        chronoClass: 'text-sky-200',
      };
    }
    return {
      label: summary.currentZoneKind === 'town' ? (isFr ? 'VILLE' : 'TOWN') : 'HIDEOUT',
      dotClass: 'bg-[#c8a258]',
      badgeClass: 'border-[#c8a258]/35 bg-[#c8a258]/12 text-[#f2dfb3]',
      chronoClass: 'text-[#f2dfb3]',
    };
  }, [summary.isAfk, summary.currentZoneKind, isBossZone, isMapZone, isCampaignZone, isFr]);

  const hideoutTone =
    summary.hideoutRatioPct <= 20
      ? 'text-[#3db885]'
      : summary.hideoutRatioPct <= 35
        ? 'text-[#e4c580]'
        : 'text-rose-400';

  const handleCopy = (id: string, text: string) => {
    void copyClipboardText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1300);
  };

  if (!logFound) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#0b0c10] p-6">
        <div className="max-w-lg rounded-2xl border border-[#c8a258]/30 bg-[#11131a] p-6 text-center shadow-2xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#c8a258]/30 bg-[#c8a258]/10 text-[#e4c580]">
            <FolderSearch className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-sm font-bold tracking-wider text-[#f2dfb3] uppercase">
            {isFr ? 'Fichier Client.txt PoE2 non détecté' : 'PoE2 Client.txt Not Detected'}
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-stone-400">
            {isFr
              ? 'PoE2 Nexus lit Client.txt en lecture seule pour suivre vos maps, temps par run, Hideout %, morts et whispers sans aucune modification du jeu.'
              : 'PoE2 Nexus reads Client.txt strictly read-only to track maps, clear times, hideout ratio, deaths, and trade whispers with zero game tampering.'}
          </p>
          <p className="mt-2 font-mono-num text-[10.5px] text-stone-500">
            {logPathUsed || 'Steam / Grinding Gear Games / Path of Exile 2 / logs / Client.txt'}
          </p>
          <div className="mt-5 flex items-center justify-center gap-2.5">
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="nx-btn-gold px-4 py-2 text-[11px] font-semibold uppercase"
              >
                {isFr ? 'Configurer dans Paramètres' : 'Set Path in Settings'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void refreshNow()}
              className="nx-btn flex items-center gap-1.5 px-3.5 py-2 text-[11px] text-stone-300"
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
    <div className="flex h-full w-full flex-col gap-3.5 overflow-y-auto bg-[#0b0c10] p-4 text-xs">
      {/* 1) Hero Live Chrono Banner */}
      <div className="relative shrink-0 overflow-hidden rounded-2xl border border-white/[0.07] bg-gradient-to-br from-[#12151f] via-[#101219] to-[#0d0f15] p-4 shadow-xl">
        <div
          className={`pointer-events-none absolute -top-20 -left-20 h-56 w-56 rounded-full blur-3xl ${
            isBossZone
              ? 'bg-fuchsia-500/12'
              : isMapZone
                ? 'bg-[#3db885]/12'
                : 'bg-[#c8a258]/10'
          }`}
        />

        <div className="relative flex flex-wrap items-center justify-between gap-4">
          {/* Left: Live Zone + Huge Ticking Chrono */}
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex flex-col items-center justify-center rounded-2xl border border-white/[0.08] bg-[#090b10]/90 px-4 py-2.5 shadow-inner">
              <div className="flex items-center gap-1.5 font-mono-num text-[9.5px] tracking-widest text-stone-500 uppercase">
                <Timer className="h-3 w-3 text-[#c8a258]" />
                {isCombatZone ? (isFr ? 'CHRONO MAP' : 'MAP TIMER') : 'HIDEOUT'}
              </div>
              <div
                className={`mt-0.5 font-mono-num text-3xl font-bold tracking-tight tabular-nums ${statusPill.chronoClass}`}
              >
                {formatClockDuration(liveZoneSec)}
              </div>
              <div className="font-mono-num text-[9.5px] text-stone-500">
                {isFr ? 'Session' : 'Session'} {formatClockDuration(liveSessionSec)}
              </div>
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono-num text-[10px] font-semibold tracking-wider uppercase ${statusPill.badgeClass}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${statusPill.dotClass}`} />
                  {statusPill.label}
                </span>

                {summary.currentZoneWaystoneTier !== undefined && (
                  <span className="rounded-full border border-[#c8a258]/40 bg-[#c8a258]/15 px-2.5 py-0.5 font-mono-num text-[10px] font-bold text-[#f2dfb3]">
                    T{summary.currentZoneWaystoneTier} · Lv {summary.currentZoneLevel}
                  </span>
                )}

                {summary.currentZoneWaystoneTier === undefined && summary.currentZoneLevel && (
                  <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-mono-num text-[10px] text-stone-300">
                    Lv {summary.currentZoneLevel}
                  </span>
                )}

                {isCombatZone && summary.currentZonePortals > 1 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/35 bg-sky-500/12 px-2 py-0.5 font-mono-num text-[10px] text-sky-200">
                    <Layers className="h-3 w-3" />
                    {summary.currentZonePortals} {isFr ? 'portails' : 'portals'}
                  </span>
                )}

                {isCombatZone && summary.currentZoneDeaths > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 font-mono-num text-[10px] font-semibold text-rose-200">
                    <Skull className="h-3 w-3" />
                    {summary.currentZoneDeaths}
                  </span>
                )}
              </div>

              <h2 className="truncate font-display text-lg font-bold tracking-wide text-stone-100">
                {summary.currentZone || (isFr ? 'En attente de zone PoE2...' : 'Waiting for PoE2 zone...')}
              </h2>

              <div className="flex flex-wrap items-center gap-3 font-mono-num text-[10.5px] text-stone-400">
                {summary.characterName && (
                  <span className="flex items-center gap-1 text-stone-300">
                    <Crown className="h-3 w-3 text-[#e4c580]" />
                    <strong>{summary.characterName}</strong>
                    {summary.characterAscendancy && (
                      <span className="text-stone-500">({summary.characterAscendancy})</span>
                    )}
                    {summary.characterLevel && (
                      <span className="text-[#e4c580]">Lv {summary.characterLevel}</span>
                    )}
                  </span>
                )}
                <span className="truncate text-stone-500" title={logPathUsed}>
                  {logPathUsed.split(/[/\\]/).slice(-2).join('/')}
                </span>
              </div>
            </div>
          </div>

          {/* Right: Session Controls + Mini HUD Shortcut */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Scope Toggle: Current Launch vs Full Log */}
            <div className="flex items-center gap-0.5 rounded-xl border border-white/[0.07] bg-[#0a0c12] p-1">
              <button
                type="button"
                onClick={() => void setScope('current')}
                className={`rounded-lg px-2.5 py-1 text-[10.5px] font-medium transition-all ${
                  prefs.scope === 'current'
                    ? 'bg-[#c8a258]/20 text-[#f6e6be] ring-1 ring-[#c8a258]/35'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                {isFr ? 'Session active' : 'Current Session'}
              </button>
              <button
                type="button"
                onClick={() => void setScope('all')}
                className={`rounded-lg px-2.5 py-1 text-[10.5px] font-medium transition-all ${
                  prefs.scope === 'all'
                    ? 'bg-[#c8a258]/20 text-[#f6e6be] ring-1 ring-[#c8a258]/35'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                {isFr ? `Tout le log (${summary.sessionCountInLog})` : `Full Log (${summary.sessionCountInLog})`}
              </button>
            </div>

            {prefs.resetAtIso ? (
              <button
                type="button"
                onClick={() => void clearReset()}
                title={isFr ? 'Annuler le reset manuel et revoir la session complète' : 'Undo manual reset'}
                className="flex h-8 items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/12 px-3 text-[10.5px] font-medium text-amber-200 transition-colors hover:bg-amber-500/20"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {isFr ? 'Reset actif · Voir tout' : 'Reset Active · Undo'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void resetSession()}
                title={isFr ? 'Démarrer un nouveau compteur de session (synchronisé avec le Mini-HUD)' : 'Start a fresh session counter (synced with Mini-HUD)'}
                className="flex h-8 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#161923] px-3 text-[10.5px] font-medium text-stone-200 transition-colors hover:border-[#c8a258]/40 hover:text-[#f2dfb3]"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#c8a258]" />
                {isFr ? 'Nouvelle session' : 'New Session'}
              </button>
            )}

            {onToggleHud && (
              <button
                type="button"
                onClick={onToggleHud}
                className={`flex h-8 items-center gap-1.5 rounded-xl border px-3 text-[10.5px] font-medium transition-colors ${
                  hudEnabled
                    ? 'border-[#3db885]/45 bg-[#3db885]/15 text-emerald-200 hover:bg-[#3db885]/25'
                    : 'border-[#c8a258]/35 bg-[#c8a258]/12 text-[#f2dfb3] hover:bg-[#c8a258]/22'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                {hudEnabled
                  ? isFr
                    ? 'Mini-HUD ON'
                    : 'Mini-HUD ON'
                  : isFr
                    ? 'Afficher Mini-HUD'
                    : 'Show Mini-HUD'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setAutoPoll(!autoPoll)}
              title={isFr ? 'Lecture auto toutes les 2 secondes (zéro charge disque si inchangé)' : 'Auto tail every 2s (zero disk read when unchanged)'}
              className={`flex h-8 items-center gap-1.5 rounded-xl border px-2.5 font-mono-num text-[10px] font-medium transition-colors ${
                autoPoll
                  ? 'border-[#3db885]/35 bg-[#3db885]/10 text-emerald-300'
                  : 'border-white/[0.08] bg-[#161923] text-stone-400'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              {autoPoll ? 'LIVE 2s' : 'PAUSE'}
            </button>

            <button
              type="button"
              onClick={() => void refreshNow()}
              title={isFr ? 'Forcer la relecture de Client.txt' : 'Force refresh Client.txt'}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.08] bg-[#161923] text-stone-300 transition-colors hover:border-[#c8a258]/40 hover:text-[#f2dfb3]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* 2) 5-Card Session KPI Strip */}
      <div className="grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-2xl border border-white/[0.06] bg-[#11131a] p-3.5">
          <div className="flex items-center justify-between font-mono-num text-[10px] text-stone-400 uppercase">
            <span>{isFr ? 'Maps terminées' : 'Maps Completed'}</span>
            <Swords className="h-3.5 w-3.5 text-[#c8a258]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2 font-mono-num">
            <span className="text-2xl font-bold text-stone-100">{summary.totalMapsRun}</span>
            {summary.bossesRun > 0 && (
              <span className="rounded-full bg-fuchsia-500/15 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-300">
                {summary.bossesRun} Boss
              </span>
            )}
          </div>
          <div className="mt-1 font-mono-num text-[10px] text-stone-500">
            {isFr ? 'Temps combat' : 'Combat time'}: {formatClockDuration(summary.totalMapTimeSec)}
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.06] bg-[#11131a] p-3.5">
          <div className="flex items-center justify-between font-mono-num text-[10px] text-stone-400 uppercase">
            <span>{isFr ? 'Durée moy. / Map' : 'Avg Map Time'}</span>
            <Clock className="h-3.5 w-3.5 text-[#3db885]" />
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-bold text-[#8be9c0]">
            {summary.avgMapDurationSec > 0 ? formatClockDuration(summary.avgMapDurationSec) : '—'}
          </div>
          <div className="mt-1 truncate font-mono-num text-[10px] text-stone-500">
            {summary.fastestMap ? (
              <>
                <Zap className="mr-0.5 inline h-3 w-3 text-[#e4c580]" />
                {isFr ? 'Record' : 'Best'}: {formatClockDuration(summary.fastestMap.durationSec)}{' '}
                ({summary.fastestMap.zoneName})
              </>
            ) : (
              isFr ? 'Hors temps AFK' : 'Excludes AFK time'
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.06] bg-[#11131a] p-3.5">
          <div className="flex items-center justify-between font-mono-num text-[10px] text-stone-400 uppercase">
            <span>{isFr ? 'Cadence (Maps/h)' : 'Clear Pace'}</span>
            <TrendingUp className="h-3.5 w-3.5 text-[#e4c580]" />
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-bold text-[#f2dfb3]">
            {summary.mapsPerHour > 0 ? `${summary.mapsPerHour.toFixed(1)}` : '—'}
            <span className="ml-1 text-xs font-normal text-stone-500">/h</span>
          </div>
          <div className="mt-1 font-mono-num text-[10px] text-stone-500">
            {summary.totalAfkTimeSec > 0
              ? `${isFr ? 'AFK déduit' : 'AFK excluded'}: ${formatClockDuration(summary.totalAfkTimeSec)}`
              : isFr
                ? 'Rythme actif réel'
                : 'Net active pace'}
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.06] bg-[#11131a] p-3.5">
          <div className="flex items-center justify-between font-mono-num text-[10px] text-stone-400 uppercase">
            <span>{isFr ? 'Hideout is Lava' : 'Hideout Ratio'}</span>
            <Home className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <div className={`mt-1.5 font-mono-num text-2xl font-bold ${hideoutTone}`}>
            {summary.hideoutRatioPct}%
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#3db885] via-[#c8a258] to-rose-400 transition-all duration-500"
              style={{ width: `${Math.min(100, Math.max(4, 100 - summary.hideoutRatioPct))}%` }}
            />
          </div>
          <div className="mt-1 font-mono-num text-[10px] text-stone-500">
            Hideout: {formatClockDuration(summary.totalHideoutTimeSec)}
          </div>
        </div>

        <div className="col-span-2 rounded-2xl border border-white/[0.06] bg-[#11131a] p-3.5 sm:col-span-1">
          <div className="flex items-center justify-between font-mono-num text-[10px] text-stone-400 uppercase">
            <span>{isFr ? 'Morts & Niveaux' : 'Deaths & Levels'}</span>
            <Skull className="h-3.5 w-3.5 text-rose-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-3 font-mono-num">
            <span className="text-2xl font-bold text-rose-400">{summary.deathsCount}</span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#3db885]/35 bg-[#3db885]/12 px-2 py-0.5 text-xs font-semibold text-emerald-300">
              <Sparkles className="h-3 w-3" />+{summary.levelUpsCount} Lv
            </span>
          </div>
          <div className="mt-1 font-mono-num text-[10px] text-stone-500">
            {summary.linesParsed.toLocaleString()} {isFr ? 'lignes lues' : 'log lines'}
          </div>
        </div>
      </div>

      {/* 3) Visual Map Clear-Time Pace Chart (Last 20 Completed Maps) */}
      {paceBars.length >= 2 && (
        <div className="shrink-0 rounded-2xl border border-white/[0.06] bg-[#11131a] px-4 py-3">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono-num text-[10px] font-semibold tracking-wider text-[#c8a258] uppercase">
              <Flame className="h-3.5 w-3.5" />
              {isFr
                ? `Régularité des ${paceBars.length} dernières maps`
                : `Last ${paceBars.length} Completed Map Clear Times`}
            </div>
            <div className="flex items-center gap-3 font-mono-num text-[10px] text-stone-500">
              {hoveredBarId ? (
                (() => {
                  const bar = paceBars.find((b) => b.id === hoveredBarId);
                  if (!bar) return null;
                  return (
                    <span className="text-stone-200">
                      <strong className="text-[#f2dfb3]">{bar.zoneName}</strong>
                      {bar.waystoneTier ? ` T${bar.waystoneTier}` : ''} ·{' '}
                      <strong className="text-[#8be9c0]">{formatClockDuration(bar.activeDurationSec)}</strong>
                      {bar.portals > 1 ? ` · ${bar.portals}P` : ''}
                      {bar.deaths > 0 ? ` · ☠${bar.deaths}` : ''}
                    </span>
                  );
                })()
              ) : (
                <>
                  <span>
                    {isFr ? 'Moy.' : 'Avg'}:{' '}
                    <strong className="text-[#e4c580]">{formatClockDuration(summary.avgMapDurationSec)}</strong>
                  </span>
                  {summary.slowestMap && (
                    <span>
                      Max:{' '}
                      <strong className="text-stone-300">
                        {formatClockDuration(summary.slowestMap.durationSec)}
                      </strong>
                    </span>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="relative flex h-16 items-end gap-1.5 pt-2">
            {/* Average dashed guide line */}
            {summary.avgMapDurationSec > 0 && (
              <div
                className="pointer-events-none absolute right-0 left-0 border-t border-dashed border-[#e4c580]/40"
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
                  ? 'bg-fuchsia-400/75 hover:bg-fuchsia-300'
                  : bar.deaths > 0
                    ? 'bg-rose-400/75 hover:bg-rose-300'
                    : isFast
                      ? 'bg-[#3db885]/80 hover:bg-[#5ce0a8]'
                      : 'bg-[#c8a258]/70 hover:bg-[#e4c580]';
              return (
                <div
                  key={bar.id}
                  onMouseEnter={() => setHoveredBarId(bar.id)}
                  onMouseLeave={() => setHoveredBarId(null)}
                  className="group flex h-full flex-1 flex-col justify-end"
                >
                  <div
                    className={`w-full rounded-t-md transition-all ${barColor}`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4) Main 2-Column Workspace: Map Run Ledger (7 cols) + Whispers & Milestones (5 cols) */}
      <div className="grid min-h-[320px] flex-1 grid-cols-1 gap-3.5 lg:grid-cols-12">
        {/* Left: Map Runs Ledger */}
        <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-[#11131a] lg:col-span-7">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2.5">
            <div className="flex items-center gap-2 font-mono-num text-[10.5px] font-semibold tracking-wider text-[#f2dfb3] uppercase">
              <MapPin className="h-3.5 w-3.5 text-[#c8a258]" />
              {runFilter === 'zones'
                ? isFr
                  ? `Flux brut des zones (${summary.recentZones.length})`
                  : `Raw Zone Feed (${summary.recentZones.length})`
                : isFr
                  ? `Historique des Maps (${filteredRuns.length})`
                  : `Map Runs (${filteredRuns.length})`}
            </div>
            <div className="flex items-center gap-1 rounded-xl border border-white/[0.06] bg-[#0a0c12] p-0.5 font-mono-num text-[10px]">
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
                  className={`rounded-lg px-2 py-0.5 transition-colors ${
                    runFilter === id
                      ? 'bg-[#c8a258]/20 text-[#f2dfb3]'
                      : 'text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 divide-y divide-white/[0.04] overflow-y-auto">
            {runFilter === 'zones' ? (
              summary.recentZones.length === 0 ? (
                <div className="p-6 text-center text-stone-500">
                  {isFr ? 'Aucune zone enregistrée sur cette session.' : 'No zones recorded in this session.'}
                </div>
              ) : (
                summary.recentZones.map((z) => (
                  <div
                    key={z.id}
                    className="flex items-center justify-between gap-3 px-4 py-2 transition-colors hover:bg-white/[0.02]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          z.kind === 'boss'
                            ? 'bg-fuchsia-400'
                            : z.kind === 'map'
                              ? 'bg-[#3db885]'
                              : z.isHideoutOrTown
                                ? 'bg-stone-600'
                                : 'bg-sky-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`truncate font-medium ${
                              z.isHideoutOrTown ? 'text-stone-400' : 'text-stone-100'
                            }`}
                          >
                            {z.zoneName}
                          </span>
                          {z.waystoneTier && (
                            <span className="rounded bg-[#c8a258]/15 px-1.5 py-0.2 font-mono-num text-[9.5px] font-semibold text-[#e4c580]">
                              T{z.waystoneTier}
                            </span>
                          )}
                          {z.areaLevel && !z.waystoneTier && (
                            <span className="font-mono-num text-[9.5px] text-stone-500">
                              Lv {z.areaLevel}
                            </span>
                          )}
                          {z.deaths > 0 && (
                            <span className="font-mono-num text-[9.5px] text-rose-400">
                              ☠ {z.deaths}
                            </span>
                          )}
                        </div>
                        <div className="font-mono-num text-[9.5px] text-stone-500">
                          {new Date(z.enteredAt).toLocaleTimeString()}
                          {z.loadTimeSec !== undefined && ` · load ${z.loadTimeSec.toFixed(1)}s`}
                          {z.afkSec > 0 && ` · AFK ${formatClockDuration(z.afkSec)}`}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono-num text-xs font-medium text-stone-300">
                      {z.isOngoing ? formatClockDuration(liveZoneSec) : formatClockDuration(z.activeDurationSec)}
                    </span>
                  </div>
                ))
              )
            ) : filteredRuns.length === 0 ? (
              <div className="p-6 text-center text-stone-500">
                <p>
                  {isFr
                    ? 'Aucune map détectée dans cette session pour le moment.'
                    : 'No map runs detected in this session yet.'}
                </p>
                {prefs.scope === 'current' && summary.sessionCountInLog > 1 && (
                  <button
                    type="button"
                    onClick={() => void setScope('all')}
                    className="mt-2.5 rounded-lg border border-[#c8a258]/35 bg-[#c8a258]/12 px-3 py-1 text-[10.5px] text-[#f2dfb3] hover:bg-[#c8a258]/20"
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
                const displaySec = isActive ? liveZoneSec : run.activeDurationSec;
                const delta =
                  !isActive && summary.avgMapDurationSec > 0
                    ? run.activeDurationSec - summary.avgMapDurationSec
                    : null;

                return (
                  <div
                    key={run.id}
                    className={`flex items-center justify-between gap-3 px-4 py-2.5 transition-colors ${
                      isActive ? 'bg-[#3db885]/[0.06]' : 'hover:bg-white/[0.02]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isActive && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#3db885]/20 px-2 py-0.5 font-mono-num text-[9px] font-bold text-emerald-300 uppercase">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#3db885]" />
                            {isFr ? 'EN COURS' : 'LIVE'}
                          </span>
                        )}
                        <span className="truncate text-[12.5px] font-semibold text-stone-100">
                          {run.zoneName}
                        </span>
                        {run.kind === 'boss' && (
                          <span className="rounded-full border border-fuchsia-500/35 bg-fuchsia-500/15 px-1.5 py-0.2 font-mono-num text-[9px] font-bold text-fuchsia-200 uppercase">
                            BOSS
                          </span>
                        )}
                        {run.waystoneTier !== undefined ? (
                          <span className="rounded-full border border-[#c8a258]/30 bg-[#c8a258]/12 px-1.5 py-0.2 font-mono-num text-[9.5px] font-semibold text-[#f2dfb3]">
                            T{run.waystoneTier}
                          </span>
                        ) : (
                          run.areaLevel && (
                            <span className="rounded-full bg-white/[0.06] px-1.5 py-0.2 font-mono-num text-[9.5px] text-stone-400">
                              Lv {run.areaLevel}
                            </span>
                          )
                        )}
                        {run.portals > 1 && (
                          <span
                            title={isFr ? 'Entrées de portail fusionnées sur la même seed' : 'Portal re-entries merged by instance seed'}
                            className="rounded-full bg-sky-500/15 px-1.5 py-0.2 font-mono-num text-[9.5px] text-sky-300"
                          >
                            ×{run.portals}P
                          </span>
                        )}
                        {run.deaths > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-500/15 px-1.5 py-0.2 font-mono-num text-[9.5px] font-semibold text-rose-300">
                            <Skull className="h-2.5 w-2.5" />
                            {run.deaths}
                          </span>
                        )}
                        {run.afkSec >= 15 && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/12 px-1.5 py-0.2 font-mono-num text-[9px] text-amber-300">
                            <Coffee className="h-2.5 w-2.5" />
                            -{formatClockDuration(run.afkSec)}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono-num text-[10px] text-stone-500">
                        {new Date(run.startedAt).toLocaleTimeString()}
                        {run.areaLevel ? ` · Area Lv ${run.areaLevel}` : ''}
                        {run.loadTimeSec !== undefined ? ` · Load ${run.loadTimeSec.toFixed(1)}s` : ''}
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-mono-num">
                      <div
                        className={`text-sm font-bold tabular-nums ${
                          isActive ? 'text-[#8be9c0]' : 'text-stone-100'
                        }`}
                      >
                        {formatClockDuration(displaySec)}
                      </div>
                      {delta !== null && (
                        <div
                          className={`text-[9.5px] ${
                            delta <= 0 ? 'text-[#3db885]' : 'text-amber-300/80'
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
        <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-[#11131a] lg:col-span-5">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2.5">
            <div className="flex items-center gap-1 rounded-xl border border-white/[0.06] bg-[#0a0c12] p-0.5 text-[10.5px]">
              <button
                type="button"
                onClick={() => setRightTab('whispers')}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition-colors ${
                  rightTab === 'whispers'
                    ? 'bg-[#c8a258]/20 text-[#f2dfb3]'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                <MessageSquare className="h-3 w-3" />
                {isFr ? 'Whispers' : 'Whispers'} ({summary.whispers.length})
              </button>
              <button
                type="button"
                onClick={() => setRightTab('milestones')}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition-colors ${
                  rightTab === 'milestones'
                    ? 'bg-[#c8a258]/20 text-[#f2dfb3]'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                <Skull className="h-3 w-3" />
                {isFr ? 'Morts & Niveaux' : 'Events'} ({summary.milestones.length})
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 divide-y divide-white/[0.04] overflow-y-auto">
            {rightTab === 'whispers' ? (
              summary.whispers.length === 0 ? (
                <div className="p-6 text-center text-stone-500">
                  {isFr
                    ? 'Aucun whisper détecté dans cette session.'
                    : 'No whispers detected in this session.'}
                </div>
              ) : (
                summary.whispers.map((w) => (
                  <div key={w.id} className="px-4 py-2.5 transition-colors hover:bg-white/[0.02]">
                    <div className="flex items-center justify-between gap-2 font-mono-num text-[10px]">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`truncate font-semibold ${
                            w.direction === 'in' ? 'text-fuchsia-300' : 'text-sky-300'
                          }`}
                        >
                          {w.direction === 'in' ? '←' : '→'} {w.player}
                        </span>
                        {w.isTrade && (
                          <span className="rounded-full bg-[#c8a258]/20 px-1.5 py-0.2 text-[9px] font-bold text-[#f2dfb3]">
                            TRADE
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-stone-500">
                        <span>{new Date(w.timestamp).toLocaleTimeString()}</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(w.id, `@${w.player} `)}
                          className="text-stone-400 hover:text-[#e4c580]"
                          title={isFr ? 'Copier @pseudo' : 'Copy @player'}
                        >
                          {copiedId === w.id ? (
                            <Check className="h-3 w-3 text-[#3db885]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    </div>

                    {(w.tradeItem || w.tradePrice) && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono-num text-[10px]">
                        {w.tradeItem && (
                          <span className="rounded-lg border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-stone-200">
                            {w.tradeItem}
                          </span>
                        )}
                        {w.tradePrice && (
                          <span className="rounded-lg border border-[#c8a258]/40 bg-[#c8a258]/15 px-2 py-0.5 font-bold text-[#f2dfb3]">
                            {w.tradePrice}
                          </span>
                        )}
                      </div>
                    )}

                    <p className="mt-1 text-[11px] leading-relaxed text-stone-300">{w.message}</p>

                    {w.direction === 'in' && (
                      <div className="mt-2 flex flex-wrap gap-1.5 font-mono-num text-[9.5px]">
                        {buildTradeWhisperReplies(w.player).map((rep) => {
                          const rk = `${w.id}:${rep.id}`;
                          return (
                            <button
                              key={rep.id}
                              type="button"
                              onClick={() => handleCopy(rk, rep.command)}
                              title={rep.command}
                              className={`rounded-lg border px-2 py-0.5 font-medium transition-colors ${
                                copiedId === rk
                                  ? 'border-[#3db885]/50 bg-[#3db885]/20 text-emerald-200'
                                  : 'border-white/[0.08] bg-[#0b0d13] text-stone-300 hover:border-[#c8a258]/45 hover:text-[#f2dfb3]'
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
              <div className="p-6 text-center text-stone-500">
                {isFr
                  ? 'Aucune mort ni montée de niveau sur cette session.'
                  : 'No deaths or level-ups recorded in this session.'}
              </div>
            ) : (
              summary.milestones.map((ms) => (
                <div
                  key={ms.id}
                  className="flex items-center justify-between gap-2 px-4 py-2.5 font-mono-num text-[11px]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {ms.kind === 'death' ? (
                      <Skull className="h-4 w-4 shrink-0 text-rose-400" />
                    ) : (
                      <Sparkles className="h-4 w-4 shrink-0 text-[#3db885]" />
                    )}
                    <div className="min-w-0">
                      <span
                        className={`font-semibold ${
                          ms.kind === 'death' ? 'text-rose-300' : 'text-emerald-300'
                        }`}
                      >
                        {ms.character}
                      </span>
                      <span className="ml-1.5 font-sans text-stone-300">{ms.detail}</span>
                    </div>
                  </div>
                  <span className="shrink-0 text-[10px] text-stone-500">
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
