import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildTradeWhisperReplies,
  computeLiveZoneElapsedSec,
  computeSessionProfitSummary,
  convertPriceToDivine,
  diffDumpTabSnapshots,
  formatClockDuration,
  type AlvaOverviewPayload,
  type ClientMapRun,
  type ClientSessionSummary,
  type DumpTabDiffResult,
  type Locale,
  type OAuthStatus,
  type PoeStashSnapshotPayload,
  type PoeStashTabSummary,
  type TradeCurrencyKind,
} from '@poe2-nexus/shared';
import {
  Activity,
  Archive,
  ArrowUpCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Coffee,
  Coins,
  Copy,
  Crown,
  Download,
  Eye,
  Flame,
  FolderSearch,
  Grid2x2,
  Home,
  Image,
  Layers,
  MapPin,
  MessageSquare,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Skull,
  Swords,
  Timer,
  Trash2,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import { useSessionTracker } from '../../hooks/useSessionTracker';
import { useWindowVisible } from '../../hooks/useWindowVisible';
import { copyClipboardText, fetchPoeStashItems, fetchPoeStashTabs } from '../../lib/bridge';
import {
  SESSION_STRATEGIES,
  archiveSessionSnapshot,
  clearSessionArchive,
  computeSessionArchiveStats,
  formatStrategyLabel,
  loadSessionArchive,
  removeArchivedSession,
  subscribeSessionArchive,
  updateArchivedSessionStrategy,
  type ArchivedSession,
  type SessionStrategy,
} from '../../lib/sessionArchiveStore';
import {
  addSessionLootDrop,
  clearSessionLedger,
  loadDumpTabBaseline,
  loadSessionLedger,
  removeSessionLootDrop,
  replaceDumpTabEntries,
  saveDumpTabBaseline,
  subscribeDumpTabBaseline,
  subscribeSessionLedger,
  toggleConfirmedSaleWhisper,
  type SessionLedgerState,
} from '../../lib/sessionLedger';
import {
  buildSessionDiscordSummary,
  copyCardPngToClipboard,
  downloadCardPng,
  renderSessionShareCard,
} from '../../lib/shareCards';

interface SessionTrackerViewProps {
  clientLogPath: string;
  alvaOverview?: AlvaOverviewPayload | null;
  league?: string;
  locale: Locale;
  hudEnabled?: boolean;
  oauthStatus?: OAuthStatus;
  onToggleHud?: () => void;
  onOpenSettings?: () => void;
  onOpenAccount?: () => void;
}

type RunFilter = 'all' | 'map' | 'boss' | 'zones';
type RightFeedTab = 'whispers' | 'ledger' | 'milestones';

// Module-level 60s cache per league so switching tabs never triggers redundant GGG Stash API calls
const stashTabsCache = new Map<string, { tabs: PoeStashTabSummary[]; fetchedAt: number }>();
const STASH_TABS_CACHE_TTL_MS = 60_000;

/** Compact visual 12×12 (or 24×24 Quad) stash grid highlighting the whispered item's exact (x, y) cell. */
const StashCellMiniGrid: React.FC<{ x: number; y: number }> = ({ x, y }) => {
  const isQuad = x > 12 || y > 12;
  const cols = isQuad ? 24 : 12;
  const rows = isQuad ? 24 : 12;
  const cellX = Math.max(1, Math.min(cols, Math.round(x)));
  const cellY = Math.max(1, Math.min(rows, Math.round(y)));
  return (
    <svg
      viewBox={`0 0 ${cols} ${rows}`}
      className="h-7 w-7 shrink-0 rounded border border-accent/35 bg-inset"
      aria-label={`Stash position ${cellX}, ${cellY}`}
    >
      <rect
        x={cellX - 1}
        y={cellY - 1}
        width={isQuad ? 1.8 : 1.15}
        height={isQuad ? 1.8 : 1.15}
        rx={0.25}
        fill="var(--color-accent-hi)"
      />
      <line
        x1={cellX - 0.5}
        y1={0}
        x2={cellX - 0.5}
        y2={rows}
        stroke="var(--color-accent)"
        strokeOpacity={0.22}
        strokeWidth={isQuad ? 0.45 : 0.25}
      />
      <line
        x1={0}
        y1={cellY - 0.5}
        x2={cols}
        y2={cellY - 0.5}
        stroke="var(--color-accent)"
        strokeOpacity={0.22}
        strokeWidth={isQuad ? 0.45 : 0.25}
      />
    </svg>
  );
};

function formatDeltaSec(deltaSec: number): string {
  const sign = deltaSec <= 0 ? '-' : '+';
  return `${sign}${formatClockDuration(Math.abs(deltaSec))}`;
}

/** Shared 1-second clock context so all SessionTrackerView timers stay synchronized with ONE interval. */
const SessionClockContext = createContext<number>(Date.now());

const SessionClockProvider: React.FC<{ active: boolean; children: React.ReactNode }> = ({
  active,
  children,
}) => {
  const windowVisible = useWindowVisible();
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!active || !windowVisible) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [active, windowVisible]);
  return <SessionClockContext.Provider value={nowMs}>{children}</SessionClockContext.Provider>;
};

/** Isolated 1-second zone clock consuming the single shared SessionClockContext. */
const LiveZoneClock: React.FC<{
  summary: ClientSessionSummary;
  gameRunning: boolean;
  awaitingFreshLog: boolean;
  frozenNowMs: number;
  className?: string;
}> = ({ summary, gameRunning, awaitingFreshLog, frozenNowMs, className }) => {
  const tickNowMs = useContext(SessionClockContext);
  const useLiveTick = Boolean(
    gameRunning && !awaitingFreshLog && summary.currentZone && !summary.isAfk
  );
  const refNow = useLiveTick ? tickNowMs : frozenNowMs;
  const sec = computeLiveZoneElapsedSec(summary, refNow);
  return <span className={className}>{formatClockDuration(sec)}</span>;
};

/** Isolated 1-second session duration readout consuming the single shared SessionClockContext. */
const LiveSessionClock: React.FC<{
  summary: ClientSessionSummary;
  active: boolean;
  gameRunning: boolean;
  frozenNowMs: number;
}> = ({ summary, active, gameRunning, frozenNowMs }) => {
  const tickNowMs = useContext(SessionClockContext);
  let sec = summary.sessionDurationSec;
  if (summary.sessionStartedAt) {
    const startMs = Date.parse(summary.sessionStartedAt);
    if (Number.isFinite(startMs)) {
      const afkFreezeMs = summary.isAfk && summary.afkStartedAt ? Date.parse(summary.afkStartedAt) : NaN;
      const refNow =
        !gameRunning
          ? frozenNowMs
          : Number.isFinite(afkFreezeMs)
            ? afkFreezeMs
            : active
              ? tickNowMs
              : frozenNowMs;
      sec = Math.max(summary.sessionDurationSec, Math.floor((refNow - startMs) / 1000));
    }
  }
  return <>{formatClockDuration(sec)}</>;
};

export const SessionTrackerView: React.FC<SessionTrackerViewProps> = ({
  clientLogPath,
  alvaOverview,
  league = 'Conquerors of Wraeclast',
  locale,
  hudEnabled,
  oauthStatus,
  onToggleHud,
  onOpenSettings,
  onOpenAccount,
}) => {
  const isFr = locale === 'fr';
  const {
    summary,
    effectiveNowMs,
    gameRunning,
    gameStatusReady,
    awaitingFreshLog,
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
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const runsListRef = useRef<HTMLDivElement | null>(null);
  const [ledger, setLedger] = useState<SessionLedgerState>(() => loadSessionLedger());
  const [customDropOpen, setCustomDropOpen] = useState(false);
  const [customDropLabel, setCustomDropLabel] = useState('');
  const [customDropAmount, setCustomDropAmount] = useState('1');
  const [customDropCurrency, setCustomDropCurrency] = useState<TradeCurrencyKind>('divine');
  const [sharePreviewUrl, setSharePreviewUrl] = useState<string | null>(null);
  const [shareTextCopied, setShareTextCopied] = useState(false);
  const shareTextTimerRef = useRef<number | null>(null);
  const [dumpOpen, setDumpOpen] = useState(false);
  const [stashTabs, setStashTabs] = useState<PoeStashTabSummary[]>([]);
  const [selectedTabId, setSelectedTabId] = useState<string>(
    () => loadDumpTabBaseline()?.stashId ?? ''
  );
  const [dumpBaseline, setDumpBaseline] = useState<PoeStashSnapshotPayload | null>(() =>
    loadDumpTabBaseline()
  );
  const [dumpLastDiff, setDumpLastDiff] = useState<DumpTabDiffResult | null>(null);
  const [dumpTruncated, setDumpTruncated] = useState(false);
  const [dumpBusy, setDumpBusy] = useState(false);
  const dumpBusyRef = useRef(false);
  dumpBusyRef.current = dumpBusy;
  const [dumpError, setDumpError] = useState<string | null>(null);
  const [cardStatus, setCardStatus] = useState<'idle' | 'copied' | 'downloaded'>('idle');
  const [confirmResetTarget, setConfirmResetTarget] = useState<'session' | 'ledger' | 'archive' | null>(null);
  const [archivedSessions, setArchivedSessions] = useState<ArchivedSession[]>(() =>
    loadSessionArchive()
  );
  const [strategy, setStrategy] = useState<SessionStrategy>('General');
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveStrategyFilter, setArchiveStrategyFilter] = useState<SessionStrategy | 'all'>('all');
  const [archiveSavedFlash, setArchiveSavedFlash] = useState(false);
  const [coarseNowMs, setCoarseNowMs] = useState(() => Date.now());
  const windowVisible = useWindowVisible();
  const numLocale = isFr ? 'fr-FR' : 'en-US';
  const copyTimerRef = useRef<number | null>(null);
  const cardTimerRef = useRef<number | null>(null);
  const confirmTimerRef = useRef<number | null>(null);
  const archiveFlashTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const dumpSeqRef = useRef(0);

  const armResetConfirm = (target: 'session' | 'ledger' | 'archive') => {
    setConfirmResetTarget(target);
    if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
    confirmTimerRef.current = window.setTimeout(() => {
      setConfirmResetTarget(null);
      confirmTimerRef.current = null;
    }, 4500);
  };

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
    };
  }, []);

  const hasStashScope = Boolean(
    oauthStatus?.connected && oauthStatus.scopes?.includes('account:stashes')
  );

  useEffect(() => {
    mountedRef.current = true;
    const unsubLedger = subscribeSessionLedger(setLedger);
    const unsubArchive = subscribeSessionArchive(setArchivedSessions);
    const unsubBaseline = subscribeDumpTabBaseline((next) => {
      setDumpBaseline(next);
      if (!next) {
        setDumpLastDiff(null);
        setDumpTruncated(false);
      }
    });
    return () => {
      mountedRef.current = false;
      unsubLedger();
      unsubArchive();
      unsubBaseline();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (cardTimerRef.current !== null) window.clearTimeout(cardTimerRef.current);
      if (archiveFlashTimerRef.current !== null) window.clearTimeout(archiveFlashTimerRef.current);
    };
  }, []);

  const loadStashTabsForLeague = async (forceRefresh = false, ignoreBusy = false) => {
    if (!hasStashScope || (!ignoreBusy && dumpBusyRef.current)) return;
    if (!forceRefresh) {
      const cached = stashTabsCache.get(league);
      if (cached && Date.now() - cached.fetchedAt < STASH_TABS_CACHE_TTL_MS) {
        setStashTabs(cached.tabs);
        setSelectedTabId((prev) => {
          if (cached.tabs.length === 0) return '';
          if (prev && cached.tabs.some((t) => t.id === prev)) return prev;
          const dumpGuess =
            cached.tabs.find((t) => /dump|loot|farm|quad/i.test(t.name) || t.type === 'QuadStash') ??
            cached.tabs[0];
          return dumpGuess.id;
        });
        return;
      }
    }
    const seq = ++dumpSeqRef.current;
    dumpBusyRef.current = true;
    setDumpBusy(true);
    setDumpError(null);
    try {
      const tabs = await fetchPoeStashTabs(league);
      if (!mountedRef.current || seq !== dumpSeqRef.current) return;
      stashTabsCache.set(league, { tabs, fetchedAt: Date.now() });
      setStashTabs(tabs);
      setSelectedTabId((prev) => {
        if (tabs.length === 0) return '';
        if (prev && tabs.some((t) => t.id === prev)) return prev;
        const dumpGuess =
          tabs.find((t) => /dump|loot|farm|quad/i.test(t.name) || t.type === 'QuadStash') ??
          tabs[0];
        return dumpGuess.id;
      });
    } catch (err) {
      if (mountedRef.current && seq === dumpSeqRef.current) setDumpError(String(err));
    } finally {
      if (mountedRef.current && seq === dumpSeqRef.current) {
        dumpBusyRef.current = false;
        setDumpBusy(false);
      }
    }
  };

  // Clear stale tab list whenever league or stash scope changes, then auto-load if Dump panel is open
  useEffect(() => {
    ++dumpSeqRef.current;
    dumpBusyRef.current = false;
    setDumpBusy(false);
    setDumpError(null);
    setStashTabs([]);
    setSelectedTabId(
      dumpBaseline && dumpBaseline.league === league ? dumpBaseline.stashId : ''
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [league, hasStashScope]);

  useEffect(() => {
    if (dumpOpen && hasStashScope && stashTabs.length === 0) {
      void loadStashTabsForLeague(false, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dumpOpen, hasStashScope, league, stashTabs.length]);

  const handleCaptureDumpBaseline = async () => {
    if (!selectedTabId || dumpBusy) return;
    const seq = ++dumpSeqRef.current;
    setDumpBusy(true);
    setDumpError(null);
    try {
      const snap = await fetchPoeStashItems(league, selectedTabId);
      if (!mountedRef.current || seq !== dumpSeqRef.current) return;
      setDumpBaseline(snap);
      saveDumpTabBaseline(snap);
      setDumpLastDiff(null);
      setDumpTruncated(Boolean(snap.truncated));
    } catch (err) {
      if (mountedRef.current && seq === dumpSeqRef.current) setDumpError(String(err));
    } finally {
      if (mountedRef.current && seq === dumpSeqRef.current) setDumpBusy(false);
    }
  };

  const handleDiffDumpSnapshot = async () => {
    if (!dumpBaseline || dumpBusy) return;
    const seq = ++dumpSeqRef.current;
    setDumpBusy(true);
    setDumpError(null);
    try {
      const afterSnap = await fetchPoeStashItems(dumpBaseline.league, dumpBaseline.stashId);
      if (!mountedRef.current || seq !== dumpSeqRef.current) return;
      const diff = diffDumpTabSnapshots(
        dumpBaseline.stashId,
        dumpBaseline.items,
        afterSnap.items,
        alvaOverview,
        afterSnap.capturedAt,
        dumpBaseline.capturedAt
      );
      setDumpLastDiff(diff);
      setDumpTruncated(Boolean(dumpBaseline.truncated || afterSnap.truncated));
      replaceDumpTabEntries(diff.baselineKey, diff.ledgerEntries);
      if (diff.ledgerEntries.length > 0) {
        setRightTab('ledger');
      }
    } catch (err) {
      if (mountedRef.current && seq === dumpSeqRef.current) setDumpError(String(err));
    } finally {
      if (mountedRef.current && seq === dumpSeqRef.current) setDumpBusy(false);
    }
  };

  // Coarse 15s clock tick so Div/h stays synced with Mini-HUD during early sessions before 60s of closed maps
  const hasLoggedEarnings =
    ledger.confirmedWhisperIds.length > 0 || ledger.manualDrops.length > 0;
  useEffect(() => {
    if (
      !windowVisible ||
      !gameRunning ||
      awaitingFreshLog ||
      summary.isAfk ||
      !hasLoggedEarnings ||
      !summary.sessionStartedAt
    ) {
      return;
    }
    setCoarseNowMs(Date.now());
    const id = window.setInterval(() => {
      setCoarseNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(id);
  }, [windowVisible, gameRunning, awaitingFreshLog, summary.isAfk, hasLoggedEarnings, summary.sessionStartedAt]);

  const liveSessionSec = useMemo(() => {
    if (!summary.sessionStartedAt) return summary.sessionDurationSec;
    const startMs = Date.parse(summary.sessionStartedAt);
    if (!Number.isFinite(startMs)) return summary.sessionDurationSec;
    if (!gameRunning || awaitingFreshLog) {
      return Math.max(0, Math.floor((effectiveNowMs - startMs) / 1000));
    }
    if (summary.isAfk) {
      const afkMs = summary.afkStartedAt ? Date.parse(summary.afkStartedAt) : NaN;
      const refMs = Number.isFinite(afkMs) ? Math.max(startMs, afkMs) : effectiveNowMs;
      return Math.max(0, Math.floor((refMs - startMs) / 1000));
    }
    return Math.max(summary.sessionDurationSec, Math.floor((coarseNowMs - startMs) / 1000));
  }, [
    gameRunning,
    awaitingFreshLog,
    summary.isAfk,
    summary.afkStartedAt,
    summary.sessionStartedAt,
    summary.sessionDurationSec,
    effectiveNowMs,
    coarseNowMs,
  ]);

  const confirmedSaleSet = useMemo(
    () => new Set(ledger.confirmedWhisperIds),
    [ledger.confirmedWhisperIds]
  );

  const profit = useMemo(
    () =>
      computeSessionProfitSummary(
        summary,
        confirmedSaleSet,
        ledger.manualDrops,
        alvaOverview?.coreRates,
        liveSessionSec,
        alvaOverview
      ),
    [summary, confirmedSaleSet, ledger.manualDrops, alvaOverview, liveSessionSec]
  );

  const canArchiveSession = summary.totalMapsRun > 0 || profit.totalDivine > 0;

  const archiveCurrentSession = (showFlash = false) => {
    if (!canArchiveSession) return;
    const durationSec = Math.max(
      liveSessionSec,
      summary.sessionDurationSec,
      summary.totalMapTimeSec + summary.totalHideoutTimeSec
    );
    const next = archiveSessionSnapshot({
      league,
      character: summary.characterName || '',
      strategy,
      durationSec,
      mapsRun: summary.totalMapsRun,
      bossesRun: summary.bossesRun,
      deaths: summary.deathsCount,
      avgMapDurationSec: summary.avgMapDurationSec,
      hideoutRatioPct: summary.hideoutRatioPct,
      totalDivine: profit.totalDivine,
      divPerHour: profit.divPerHour,
      exaltedPerMap: profit.exaltedPerMap,
      topDrops: profit.topEntries.slice(0, 5).map((entry) => ({
        label: entry.label,
        valueDivine: Number(entry.valueDivine.toFixed(2)),
      })),
    });
    setArchivedSessions(next);
    if (showFlash) {
      setArchiveSavedFlash(true);
      if (archiveFlashTimerRef.current !== null) window.clearTimeout(archiveFlashTimerRef.current);
      archiveFlashTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setArchiveSavedFlash(false);
        archiveFlashTimerRef.current = null;
      }, 1800);
    }
  };

  const archiveStats = useMemo(
    () => computeSessionArchiveStats(archivedSessions),
    [archivedSessions]
  );

  const visibleArchivedSessions = useMemo(() => {
    if (archiveStrategyFilter === 'all') return archivedSessions;
    return archivedSessions.filter((s) => s.strategy === archiveStrategyFilter);
  }, [archivedSessions, archiveStrategyFilter]);

  useEffect(() => {
    if (
      archiveStrategyFilter !== 'all' &&
      !archivedSessions.some((s) => s.strategy === archiveStrategyFilter)
    ) {
      setArchiveStrategyFilter('all');
    }
  }, [archivedSessions, archiveStrategyFilter]);

  useEffect(() => {
    if (!sharePreviewUrl) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSharePreviewUrl(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sharePreviewUrl]);

  useEffect(() => {
    return () => {
      if (shareTextTimerRef.current !== null) window.clearTimeout(shareTextTimerRef.current);
    };
  }, []);

  const handleOpenSharePreview = () => {
    try {
      const canvas = renderSessionShareCard({
        summary,
        profit,
        league,
        locale,
      });
      setSharePreviewUrl(canvas.toDataURL('image/png'));
    } catch {
      // ignore canvas errors
    }
  };

  const handleCopyDiscordMarkdown = async () => {
    try {
      const md = buildSessionDiscordSummary({
        summary,
        profit,
        league,
        locale,
      });
      await copyClipboardText(md);
      if (!mountedRef.current) return;
      setShareTextCopied(true);
      if (shareTextTimerRef.current !== null) window.clearTimeout(shareTextTimerRef.current);
      shareTextTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setShareTextCopied(false);
        shareTextTimerRef.current = null;
      }, 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleShareCard = async (mode: 'copy' | 'download') => {
    try {
      const canvas = renderSessionShareCard({
        summary,
        profit,
        league,
        locale,
      });
      const stamp = new Date().toISOString().slice(0, 10);
      const fname = `poe2-nexus-session-${stamp}.png`;
      if (mode === 'download') {
        await downloadCardPng(canvas, fname);
        if (!mountedRef.current) return;
        setCardStatus('downloaded');
      } else {
        const res = await copyCardPngToClipboard(canvas, fname);
        if (!mountedRef.current) return;
        setCardStatus(res);
      }
      if (cardTimerRef.current !== null) window.clearTimeout(cardTimerRef.current);
      cardTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setCardStatus('idle');
        cardTimerRef.current = null;
      }, 2000);
    } catch {
      // ignore canvas errors
    }
  };

  const handleSubmitCustomDrop = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(customDropAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    addSessionLootDrop(
      customDropLabel.trim() || `${amt} ${customDropCurrency}`,
      amt,
      customDropCurrency
    );
    setCustomDropLabel('');
    setCustomDropAmount('1');
    setCustomDropOpen(false);
  };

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

  // Rolling 5-map trend vs overall average (negative = faster recent pace!)
  const recentFiveDeltaSec = useMemo(() => {
    if (paceBars.length < 5 || summary.avgMapDurationSec <= 0) return null;
    const last5 = paceBars.slice(-5);
    const avg5 = last5.reduce((acc, r) => acc + r.activeDurationSec, 0) / last5.length;
    return Math.round(avg5 - summary.avgMapDurationSec);
  }, [paceBars, summary.avgMapDurationSec]);

  const handleDrillDownPaceBar = (run: ClientMapRun) => {
    setSelectedRunId(run.id);
    if (runFilter === 'zones' || (runFilter === 'map' && run.kind !== 'map') || (runFilter === 'boss' && run.kind !== 'boss')) {
      setRunFilter('all');
    }
    window.requestAnimationFrame(() => {
      const container = runsListRef.current;
      if (!container) return;
      const row = container.querySelector<HTMLElement>(`[data-run-id="${CSS.escape(run.id)}"]`);
      row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const isBossZone = summary.currentZoneKind === 'boss';
  const isMapZone = summary.currentZoneKind === 'map';
  const isCampaignZone = summary.currentZoneKind === 'campaign';
  const isCombatZone = isMapZone || isBossZone || isCampaignZone;
  const sessionTickActive = Boolean(
    gameRunning && !awaitingFreshLog && summary.sessionStartedAt && !summary.isAfk
  );
  const sharedClockActive = Boolean(
    gameRunning && !awaitingFreshLog && !summary.isAfk && (summary.currentZone || summary.sessionStartedAt)
  );

  const statusPill = useMemo(() => {
    if (!gameStatusReady) {
      return {
        label: isFr ? 'Synchro…' : 'Syncing…',
        dotClass: 'bg-ink-3',
        badgeClass: 'border-line bg-veil text-ink-3',
        chronoClass: 'text-ink-3',
      };
    }
    if (!gameRunning) {
      return {
        label: isFr ? 'Jeu fermé' : 'Game closed',
        dotClass: 'bg-ink-3',
        badgeClass: 'border-line-strong bg-veil text-ink-3',
        chronoClass: 'text-ink-3',
      };
    }
    if (awaitingFreshLog) {
      return {
        label: isFr ? 'PoE2 lancé' : 'PoE2 launched',
        dotClass: 'bg-accent',
        badgeClass: 'border-accent/35 bg-accent/12 text-accent-hi',
        chronoClass: 'text-ink-2',
      };
    }
    if (summary.isAfk) {
      return {
        label: 'AFK',
        dotClass: 'bg-warn',
        badgeClass: 'border-warn/40 bg-warn/14 text-warn-hi',
        chronoClass: 'text-warn-hi',
      };
    }
    if (isBossZone) {
      return {
        label: isFr ? 'Boss Pinnacle' : 'Boss Arena',
        dotClass: 'bg-boss animate-pulse',
        badgeClass: 'border-boss/40 bg-boss/14 text-boss-hi',
        chronoClass: 'text-boss-hi',
      };
    }
    if (isMapZone) {
      return {
        label: isFr ? 'En Map' : 'In Map',
        dotClass: 'bg-gain animate-pulse',
        badgeClass: 'border-gain/40 bg-gain/14 text-gain-hi',
        chronoClass: 'text-gain-hi',
      };
    }
    if (isCampaignZone) {
      return {
        label: isFr ? 'Campagne' : 'Campaign',
        dotClass: 'bg-info animate-pulse',
        badgeClass: 'border-info/40 bg-info/14 text-info-hi',
        chronoClass: 'text-info-hi',
      };
    }
    return {
      label: summary.currentZoneKind === 'town' ? (isFr ? 'Ville' : 'Town') : 'Hideout',
      dotClass: 'bg-info',
      badgeClass: 'border-info/35 bg-info/12 text-ink',
      chronoClass: 'text-ink',
    };
  }, [
    gameStatusReady,
    gameRunning,
    awaitingFreshLog,
    summary.isAfk,
    summary.currentZoneKind,
    isBossZone,
    isMapZone,
    isCampaignZone,
    isFr,
  ]);

  const hideoutTone =
    summary.hideoutRatioPct <= 20
      ? 'text-gain'
      : summary.hideoutRatioPct <= 35
        ? 'text-ink'
        : 'text-loss';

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
      <div className="flex h-full w-full items-center justify-center bg-ground p-6">
        <div className="max-w-lg rounded-[10px] border border-line bg-surface p-6 text-center shadow-xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg border border-accent/35 bg-accent/12 text-accent">
            <FolderSearch className="h-6 w-6" />
          </div>
          <h1 className="mt-4 font-display text-heading font-semibold text-ink">
            {isFr ? 'Fichier Client.txt PoE2 non détecté' : 'PoE2 Client.txt not detected'}
          </h1>
          <p className="mt-2 text-body leading-relaxed text-ink-3">
            {isFr
              ? 'PoE2 Nexus lit Client.txt en lecture seule pour suivre vos maps, temps par run, Hideout %, morts et whispers sans aucune modification du jeu.'
              : 'PoE2 Nexus reads Client.txt strictly read-only to track maps, clear times, hideout ratio, deaths, and trade whispers with zero game tampering.'}
          </p>
          <p className="mt-2 font-mono-num text-small text-ink-3">
            {logPathUsed || 'Steam / Grinding Gear Games / Path of Exile 2 / logs / Client.txt'}
          </p>
          <div className="mt-5 flex items-center justify-center gap-2.5">
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="nx-btn-primary px-4 py-2 text-lead"
              >
                {isFr ? 'Configurer dans Paramètres' : 'Set path in Settings'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void refreshNow()}
              className="nx-btn flex items-center gap-1.5 px-3.5 py-2 text-lead"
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
    <SessionClockProvider active={sharedClockActive}>
    <div className="flex h-full w-full flex-col gap-3.5 overflow-y-auto bg-ground p-4 text-body text-ink">
      {/* 1) Hero Live Chrono Banner */}
      <div
        className={`relative shrink-0 overflow-hidden rounded-lg border border-line border-l-2 bg-surface p-4 ${
          !gameRunning
            ? 'border-l-ink-3'
            : isBossZone
              ? 'border-l-boss'
              : isMapZone
                ? 'border-l-gain'
                : 'border-l-accent'
        }`}
      >
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          {/* Left: Live Zone + Isolated Ticking Chrono */}
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex flex-col items-center justify-center rounded-lg border border-line bg-inset px-4 py-2.5">
              <div className="flex items-center gap-1.5 text-small text-ink-3">
                <Timer className="h-3 w-3 text-accent" />
                {isCombatZone ? (isFr ? 'Chrono map' : 'Map timer') : 'Hideout'}
              </div>
              <LiveZoneClock
                summary={summary}
                gameRunning={gameRunning}
                awaitingFreshLog={awaitingFreshLog}
                frozenNowMs={effectiveNowMs}
                className={`mt-0.5 font-mono-num text-3xl font-semibold tracking-tight tabular-nums ${statusPill.chronoClass}`}
              />
              <div className="font-mono-num text-small text-ink-3">
                Session{' '}
                <LiveSessionClock
                  summary={summary}
                  active={sessionTickActive}
                  gameRunning={gameRunning}
                  frozenNowMs={effectiveNowMs}
                />
              </div>
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-body font-medium ${statusPill.badgeClass}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${statusPill.dotClass}`} />
                  {statusPill.label}
                </span>

                {summary.currentZoneWaystoneTier !== undefined && (
                  <span className="rounded-md border border-accent/40 bg-accent/14 px-2 py-0.5 font-mono-num text-small font-semibold text-accent-hi">
                    T{summary.currentZoneWaystoneTier} · Lv {summary.currentZoneLevel}
                  </span>
                )}

                {summary.currentZoneWaystoneTier === undefined && summary.currentZoneLevel && (
                  <span className="rounded-md border border-line bg-veil px-2 py-0.5 font-mono-num text-small text-ink-2">
                    Lv {summary.currentZoneLevel}
                  </span>
                )}

                {isCombatZone && summary.currentZonePortals > 1 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-info/35 bg-info/12 px-2 py-0.5 font-mono-num text-small text-info-hi">
                    <Layers className="h-3 w-3" />
                    {summary.currentZonePortals} {isFr ? 'portails' : 'portals'}
                  </span>
                )}

                {isCombatZone && summary.currentZoneDeaths > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-loss/40 bg-loss/14 px-2 py-0.5 font-mono-num text-small font-semibold text-loss-hi">
                    <Skull className="h-3 w-3" />
                    {summary.currentZoneDeaths}
                  </span>
                )}
              </div>

              <h1 className="truncate font-display text-heading font-semibold text-ink">
                {summary.currentZone ||
                  (isFr ? 'En attente de zone PoE2…' : 'Waiting for PoE2 zone…')}
              </h1>

              <div className="flex flex-wrap items-center gap-3 font-mono-num text-body text-ink-3">
                {summary.characterName && (
                  <span className="flex items-center gap-1.5 text-ink-2">
                    <Crown className="h-3.5 w-3.5 text-accent" />
                    <strong className="font-sans text-ink">{summary.characterName}</strong>
                    {summary.characterAscendancy && (
                      <span className="font-sans text-ink-3">
                        ({summary.characterAscendancy})
                      </span>
                    )}
                    {summary.characterLevel && (
                      <span className="text-accent-hi">Lv {summary.characterLevel}</span>
                    )}
                  </span>
                )}
                <span className="truncate text-ink-3" title={logPathUsed}>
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

            <div className="flex items-center gap-1">
              <select
                aria-label={isFr ? 'Stratégie de farm' : 'Farming strategy'}
                title={
                  isFr
                    ? 'Stratégie de farm taguée lors de l’archivage'
                    : 'Farming strategy tag saved on archive'
                }
                value={strategy}
                onChange={(e) => setStrategy(e.target.value as SessionStrategy)}
                className="nx-select h-8 px-2.5 text-body"
              >
                {SESSION_STRATEGIES.map((st) => (
                  <option key={st} value={st}>
                    {formatStrategyLabel(st, isFr)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!canArchiveSession}
                onClick={() => archiveCurrentSession(true)}
                title={
                  canArchiveSession
                    ? isFr
                      ? 'Archiver cette session dans l’historique multi-sessions'
                      : 'Archive this session snapshot into multi-session history'
                    : isFr
                      ? 'Terminez au moins 1 map ou ajoutez un gain pour archiver'
                      : 'Complete at least 1 map or log earnings to archive'
                }
                className={`flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-body font-medium transition-colors disabled:opacity-45 ${
                  archiveSavedFlash
                    ? 'border-gain/45 bg-gain/16 text-gain-hi'
                    : 'nx-btn'
                }`}
              >
                {archiveSavedFlash ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Archive className="h-3.5 w-3.5 text-accent" />
                )}
                {archiveSavedFlash
                  ? isFr
                    ? 'Archivée'
                    : 'Archived'
                  : isFr
                    ? 'Archiver'
                    : 'Archive'}
              </button>
            </div>

            {prefs.resetAtIso ? (
              <button
                type="button"
                onClick={() => void clearReset()}
                title={
                  isFr
                    ? 'Réafficher les maps du log précédent (le ledger effacé reste vide)'
                    : 'Show earlier maps from log again (cleared manual drops/sales remain empty)'
                }
                className="flex h-8 items-center gap-1.5 rounded-md border border-warn/40 bg-warn/14 px-3 text-body font-medium text-warn-hi transition-colors hover:bg-warn/22"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {isFr ? 'Reset actif · Voir log' : 'Reset active · Show log'}
              </button>
            ) : confirmResetTarget === 'session' ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (confirmTimerRef.current !== null) {
                      window.clearTimeout(confirmTimerRef.current);
                      confirmTimerRef.current = null;
                    }
                    setConfirmResetTarget(null);
                    if (summary.totalMapsRun > 0 || profit.totalDivine > 0) {
                      archiveCurrentSession(false);
                    }
                    clearSessionLedger();
                    setDumpBaseline(null);
                    setDumpLastDiff(null);
                    void resetSession();
                  }}
                  className="flex h-8 items-center gap-1.5 rounded-md border border-loss/50 bg-loss/18 px-3 text-body font-semibold text-loss-hi transition-colors hover:bg-loss/28"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {isFr ? 'Confirmer reset (archive + efface)' : 'Confirm reset (archives & clears)'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetTarget(null)}
                  className="nx-btn h-8 px-2 text-body"
                >
                  {isFr ? 'Annuler' : 'Cancel'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => armResetConfirm('session')}
                title={
                  isFr
                    ? 'Archiver la session en cours et démarrer un nouveau compteur (efface aussi les gains et le Dump Tab)'
                    : 'Auto-archive current session and start a fresh counter (clears logged earnings & Dump Tab baseline)'
                }
                className="nx-btn flex h-8 items-center gap-1.5 px-3 text-body"
              >
                <RotateCcw className="h-3.5 w-3.5 text-ink-2" />
                {isFr ? 'Nouvelle session' : 'New session'}
              </button>
            )}

            <div className="flex items-center">
              <button
                type="button"
                onClick={() => void handleShareCard('copy')}
                title={
                  isFr
                    ? 'Copier une carte PNG prête à coller (Ctrl+V) sur Discord / Reddit'
                    : 'Copy a PNG card ready to paste (Ctrl+V) into Discord / Reddit'
                }
                className={`flex h-8 items-center gap-1.5 rounded-l-md border border-r-0 px-2.5 text-body font-medium transition-colors ${
                  cardStatus !== 'idle'
                    ? 'border-gain/45 bg-gain/16 text-gain-hi'
                    : 'border-accent/40 bg-accent/12 text-accent-hi hover:bg-accent/20'
                }`}
              >
                {cardStatus !== 'idle' ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Image className="h-3.5 w-3.5" />
                )}
                {cardStatus === 'copied'
                  ? isFr
                    ? 'Copiée'
                    : 'Copied'
                  : cardStatus === 'downloaded'
                    ? 'PNG ✓'
                    : isFr
                      ? 'Carte Discord'
                      : 'Share Card'}
              </button>
              <button
                type="button"
                onClick={handleOpenSharePreview}
                title={
                  isFr
                    ? 'Aperçu de la carte Discord & copie texte Markdown'
                    : 'Preview Discord card & copy Markdown recap'
                }
                aria-label={isFr ? 'Aperçu de la carte session' : 'Preview session card'}
                className="flex h-8 w-7 items-center justify-center border border-r-0 border-accent/40 bg-inset text-accent transition-colors hover:bg-accent/16 hover:text-accent-hi"
              >
                <Eye className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleShareCard('download')}
                title={isFr ? 'Télécharger en PNG' : 'Download PNG'}
                aria-label={isFr ? 'Télécharger la carte PNG' : 'Download PNG card'}
                className="flex h-8 w-7 items-center justify-center rounded-r-md border border-accent/40 bg-inset text-accent transition-colors hover:bg-accent/16 hover:text-accent-hi"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            </div>

            {onToggleHud && (
              <button
                type="button"
                onClick={onToggleHud}
                className={`flex h-8 items-center gap-1.5 rounded-md border px-3 text-body font-medium transition-colors ${
                  hudEnabled
                    ? 'border-gain/45 bg-gain/15 text-gain-hi hover:bg-gain/22'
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
                !autoPoll
                  ? isFr
                    ? 'Lecture auto en pause manuelle — cliquez pour reprendre'
                    : 'Auto tail manually paused — click to resume'
                  : !gameRunning
                    ? isFr
                      ? 'PoE2 fermé — lecture de Client.txt suspendue automatiquement jusqu’au lancement du jeu'
                      : 'PoE2 closed — Client.txt polling automatically paused until the game launches'
                    : isFr
                      ? 'Lecture auto toutes les 2 secondes (zéro charge disque si inchangé)'
                      : 'Auto tail every 2s (zero disk read when unchanged)'
              }
              className={`flex h-8 items-center gap-1.5 rounded-md border px-2.5 font-mono-num text-small font-medium transition-colors ${
                autoPoll && gameRunning
                  ? 'border-gain/35 bg-gain/12 text-gain-hi'
                  : autoPoll && !gameRunning
                    ? 'border-accent/28 bg-accent/10 text-ink-2'
                    : 'border-line-strong bg-raised text-ink-3'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              {!autoPoll
                ? 'Pause'
                : !gameRunning
                  ? isFr
                    ? 'Veille (jeu fermé)'
                    : 'Idle (game off)'
                  : 'Live 2s'}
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

      {/* 2) 6-Card Session KPI Strip (including Live Alva Div/h) */}
      <div className="grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-lg border border-line bg-surface p-3.5">
          <div className="flex items-center justify-between text-body text-ink-3">
            <span>{isFr ? 'Maps terminées' : 'Maps completed'}</span>
            <Swords className="h-3.5 w-3.5 text-accent" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2 font-mono-num">
            <span className="text-2xl font-semibold text-ink">{summary.totalMapsRun}</span>
            {summary.bossesRun > 0 && (
              <span className="rounded-md bg-boss/16 px-2 py-0.5 text-small font-medium text-boss-hi">
                {summary.bossesRun} Boss
              </span>
            )}
          </div>
          <div className="mt-1 font-mono-num text-small text-ink-3">
            Combat: {formatClockDuration(summary.totalMapTimeSec)}
          </div>
        </div>

        <div className="rounded-lg border border-line bg-surface p-3.5">
          <div className="flex items-center justify-between text-body text-ink-3">
            <span>{isFr ? 'Durée moy. / map' : 'Avg map time'}</span>
            <Clock className="h-3.5 w-3.5 text-gain" />
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-gain-hi">
            {summary.avgMapDurationSec > 0 ? formatClockDuration(summary.avgMapDurationSec) : '—'}
          </div>
          <div className="mt-1 truncate font-mono-num text-small text-ink-3">
            {summary.fastestMap ? (
              <>
                <Zap className="mr-0.5 inline h-3 w-3 text-accent" />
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

        <div className="rounded-lg border border-line bg-surface p-3.5">
          <div className="flex items-center justify-between text-body text-ink-3">
            <span>{isFr ? 'Cadence (maps/h)' : 'Clear pace'}</span>
            <TrendingUp className="h-3.5 w-3.5 text-accent" />
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-ink">
            {summary.mapsPerHour > 0 ? `${summary.mapsPerHour.toFixed(1)}` : '—'}
            <span className="ml-1 text-body font-normal text-ink-3">/h</span>
          </div>
          <div className="mt-1 font-mono-num text-small text-ink-3">
            {summary.totalAfkTimeSec > 0
              ? `${isFr ? 'AFK déduit' : 'AFK excluded'}: ${formatClockDuration(summary.totalAfkTimeSec)}`
              : isFr
                ? 'Rythme actif réel'
                : 'Net active pace'}
          </div>
        </div>

        <div className="rounded-lg border border-line bg-surface p-3.5">
          <div className="flex items-center justify-between text-body text-ink-3">
            <span>{isFr ? 'Temps Hideout' : 'Hideout ratio'}</span>
            <Home className="h-3.5 w-3.5 text-info" />
          </div>
          <div className={`mt-1.5 font-mono-num text-2xl font-semibold ${hideoutTone}`}>
            {summary.hideoutRatioPct}%
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-veil-strong">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                summary.hideoutRatioPct <= 20
                  ? 'bg-gain'
                  : summary.hideoutRatioPct <= 35
                    ? 'bg-warn'
                    : 'bg-loss'
              }`}
              style={{
                width: `${Math.min(100, Math.max(4, 100 - summary.hideoutRatioPct))}%`,
              }}
            />
          </div>
          <div className="mt-1 font-mono-num text-small text-ink-3">
            Hideout: {formatClockDuration(summary.totalHideoutTimeSec)}
          </div>
        </div>

        <div className="rounded-lg border border-line bg-surface p-3.5">
          <div className="flex items-center justify-between text-body text-ink-3">
            <span>{isFr ? 'Morts & niveaux' : 'Deaths & levels'}</span>
            <Skull className="h-3.5 w-3.5 text-loss" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-3 font-mono-num">
            <span className="text-2xl font-semibold text-loss-hi">{summary.deathsCount}</span>
            <span className="inline-flex items-center gap-1 rounded-md border border-gain/35 bg-gain/12 px-2 py-0.5 text-body font-medium text-gain-hi">
              <ArrowUpCircle className="h-3 w-3" />+{summary.levelUpsCount} Lv
            </span>
          </div>
          <div className="mt-1 font-mono-num text-small text-ink-3">
            {summary.linesParsed.toLocaleString(numLocale)} {isFr ? 'lignes lues' : 'log lines'}
          </div>
        </div>

        {/* 6th KPI: Live Div/h & Quick Drop Logger (Alva Rates) */}
        <div className="rounded-lg border border-accent/28 bg-surface p-3.5">
          <div className="flex items-center justify-between text-body text-ink-3">
            <span>{isFr ? 'Gains (Alva)' : 'Earnings (Alva)'}</span>
            <button
              type="button"
              onClick={() => setCustomDropOpen((v) => !v)}
              title={isFr ? 'Ajouter un drop / vente manuel' : 'Log custom drop / sale'}
              aria-label={isFr ? 'Ajouter un drop / vente manuel' : 'Log custom drop / sale'}
              className="rounded border border-line-strong bg-inset p-0.5 text-ink-2 hover:text-ink"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5 font-mono-num">
            <span className="text-2xl font-semibold text-accent-hi">
              {profit.totalDivine > 0 ? profit.divPerHour.toFixed(1) : '0.0'}
            </span>
            <span className="text-body font-normal text-accent">Div/h</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-1 font-mono-num text-small text-ink-3">
            <span className="truncate">
              {profit.totalDivine.toFixed(2)} Div
              {summary.totalMapsRun > 0 ? ` · ${profit.exaltedPerMap} Ex/m` : ''}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => addSessionLootDrop('Divine Orb', 1, 'divine')}
                title={isFr ? 'Ajouter +1 Divine drop' : 'Log +1 Divine drop'}
                className="rounded border border-accent/40 bg-inset px-1.5 py-0.5 text-micro font-semibold text-accent-hi hover:bg-accent/16"
              >
                +1D
              </button>
              <button
                type="button"
                onClick={() => addSessionLootDrop('Exalted Orbs', 10, 'exalted')}
                title={isFr ? 'Ajouter +10 Exalted' : 'Log +10 Exalted'}
                className="rounded border border-line-strong bg-inset px-1.5 py-0.5 text-micro text-ink-2 hover:text-ink"
              >
                +10E
              </button>
              <button
                type="button"
                onClick={() => setDumpOpen((v) => !v)}
                title={
                  isFr
                    ? 'Auto-Loot Dump Tab (snapshot GGG OAuth valorisé via Alva)'
                    : 'Dump Tab Auto-Loot (GGG OAuth snapshot valued via live Alva)'
                }
                className={`rounded border px-1.5 py-0.5 text-micro font-medium transition-colors ${
                  dumpOpen || dumpBaseline
                    ? 'border-gain/45 bg-gain/14 text-gain-hi'
                    : 'border-line-strong bg-inset text-ink-2 hover:text-ink'
                }`}
              >
                Dump
              </button>
            </div>
          </div>
        </div>
      </div>

      {dumpOpen && (
        <div className="flex shrink-0 flex-col gap-2 rounded-lg border border-gain/35 bg-surface px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Package className="h-3.5 w-3.5 text-gain-hi" />
              <span className="font-display text-lead font-semibold text-ink">
                {isFr ? 'Auto-Loot Dump Tab (Alva)' : 'Dump Tab Auto-Loot (Alva)'}
              </span>
              {dumpBaseline && (
                <span className="rounded border border-gain/35 bg-gain/12 px-1.5 py-0.5 font-mono-num text-small text-gain-hi">
                  {dumpBaseline.name} ({dumpBaseline.league}) · {dumpBaseline.items.length}{' '}
                  {isFr ? 'objets (base)' : 'items (baseline)'}
                </span>
              )}
              {dumpLastDiff && (
                <span className="rounded border border-accent/40 bg-accent/14 px-1.5 py-0.5 font-mono-num text-small font-semibold text-accent-hi">
                  +{dumpLastDiff.totalDeltaDivine.toFixed(2)} Div (
                  {dumpLastDiff.pricedItems.length} {isFr ? 'valorisés' : 'valued'}
                  {dumpLastDiff.unpricedItems.length > 0
                    ? ` · ${dumpLastDiff.unpricedItems.length} ${isFr ? 'hors Alva' : 'unpriced'}`
                    : ''}
                  )
                </span>
              )}
            </div>

            {hasStashScope ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label={isFr ? 'Onglet de réserve Dump' : 'Dump Stash Tab'}
                  value={selectedTabId}
                  onChange={(e) => setSelectedTabId(e.target.value)}
                  disabled={dumpBusy || stashTabs.length === 0}
                  className="nx-select h-7 min-w-[150px] px-2 text-body"
                >
                  {stashTabs.length === 0 ? (
                    <option value="">{isFr ? 'Charger les onglets…' : 'Load stash tabs…'}</option>
                  ) : (
                    stashTabs.map((tab) => (
                      <option key={tab.id} value={tab.id}>
                        {tab.parentName ? `${tab.parentName} / ` : ''}
                        {tab.name} ({tab.type.replace(/Stash$/, '')})
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  disabled={dumpBusy}
                  onClick={() => void loadStashTabsForLeague(true)}
                  title={isFr ? 'Rafraîchir la liste des onglets' : 'Refresh stash tab list'}
                  className="nx-btn flex h-7 w-7 items-center justify-center"
                >
                  <RefreshCw className={`h-3 w-3 ${dumpBusy ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  disabled={dumpBusy || !selectedTabId}
                  onClick={() => void handleCaptureDumpBaseline()}
                  className="nx-btn h-7 px-2.5 text-body disabled:opacity-45"
                >
                  {dumpBaseline
                    ? isFr
                      ? 'Nouveau départ'
                      : 'Reset baseline'
                    : isFr
                      ? 'Capturer départ'
                      : 'Start snapshot'}
                </button>
                <button
                  type="button"
                  disabled={dumpBusy || !dumpBaseline}
                  onClick={() => void handleDiffDumpSnapshot()}
                  className="nx-btn-primary h-7 px-2.5 text-body disabled:opacity-45"
                >
                  {isFr ? 'Diff → Div/h' : 'Diff → Div/h'}
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-body text-ink-3">
                <span>
                  {oauthStatus?.connected
                    ? isFr
                      ? 'Reconnecte ton compte GGG pour autoriser la lecture des onglets (account:stashes).'
                      : 'Reconnect your GGG account to grant read-only stash access (account:stashes).'
                    : isFr
                      ? 'Connecte ton compte GGG OAuth (lecture seule) pour valoriser automatiquement ton Dump Tab.'
                      : 'Connect GGG OAuth (read-only) to auto-value your Dump Tab into live Div/h.'}
                </span>
                {onOpenAccount && (
                  <button
                    type="button"
                    onClick={onOpenAccount}
                    className="nx-btn-primary h-7 px-2.5 text-body"
                  >
                    {isFr ? 'Ouvrir Compte GGG' : 'Open GGG Account'}
                  </button>
                )}
              </div>
            )}
          </div>
          {dumpBaseline && dumpBaseline.league !== league && (
            <div className="text-small text-warn-hi">
              {isFr
                ? `Attention : snapshot pris sur « ${dumpBaseline.league} » (ligue actuelle : « ${league} »). Clique sur « Nouveau départ » si tu as changé de ligue.`
                : `Note: baseline captured on "${dumpBaseline.league}" (current league: "${league}"). Click "Reset baseline" if you switched leagues.`}
            </div>
          )}
          {dumpLastDiff && !dumpLastDiff.alvaPricesLoaded && (
            <div className="text-small text-warn-hi">
              {isFr
                ? 'Tarifs Alva pas encore chargés — seules les monnaies principales (Divine/Exalted/Chaos) ont été valorisées.'
                : 'Alva Exchange rates not loaded yet — only core currencies (Divine/Exalted/Chaos) were valued.'}
            </div>
          )}
          {dumpTruncated && (
            <div className="text-small text-warn-hi">
              {isFr
                ? 'Onglet très rempli (> 600 objets) : certains objets au-delà de la limite de sécurité ont été ignorés.'
                : 'Very large stash tab (> 600 items): items past the safety cap were truncated.'}
            </div>
          )}
          {dumpError && (
            <div className="text-body text-loss-hi">{dumpError}</div>
          )}
        </div>
      )}

      {customDropOpen && (
        <form
          onSubmit={handleSubmitCustomDrop}
          className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg border border-accent/35 bg-surface px-3.5 py-2.5"
        >
          <Coins className="h-3.5 w-3.5 text-accent" />
          <input
            type="text"
            value={customDropLabel}
            onChange={(e) => setCustomDropLabel(e.target.value)}
            placeholder={isFr ? 'Objet / drop (ex. Omen of Whittling)' : 'Item / drop (e.g. Omen of Whittling)'}
            className="nx-input h-7 min-w-[200px] flex-1 px-2.5 text-body"
          />
          <input
            type="number"
            min="0.05"
            step="0.1"
            value={customDropAmount}
            onChange={(e) => setCustomDropAmount(e.target.value)}
            className="nx-input h-7 w-20 px-2 text-right font-mono-num text-body"
          />
          <select
            value={customDropCurrency}
            onChange={(e) => setCustomDropCurrency(e.target.value as TradeCurrencyKind)}
            className="nx-select h-7 px-2 text-body"
          >
            <option value="divine">Divine</option>
            <option value="exalted">Exalted</option>
            <option value="chaos">Chaos</option>
          </select>
          <button type="submit" className="nx-btn-primary h-7 px-3 text-body">
            {isFr ? 'Ajouter' : 'Log drop'}
          </button>
        </form>
      )}

      {/* 3) Map Clear-Time Pace Chart */}
      {paceBars.length >= 2 && (
        <div className="shrink-0 rounded-lg border border-line bg-surface px-4 py-3">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-body font-medium text-ink-2">
              <Flame className="h-3.5 w-3.5 text-accent" />
              {isFr
                ? `Régularité des ${paceBars.length} dernières maps`
                : `Last ${paceBars.length} completed map clear times`}
              {recentFiveDeltaSec !== null && (
                <span
                  title={
                    isFr
                      ? 'Tendance des 5 dernières maps comparée à la moyenne de session'
                      : 'Rolling 5-map trend compared to session average'
                  }
                  className={`rounded border px-1.5 py-0.5 font-mono-num text-micro font-semibold ${
                    recentFiveDeltaSec <= 0
                      ? 'border-gain/40 bg-gain/14 text-gain-hi'
                      : 'border-warn/40 bg-warn/14 text-warn-hi'
                  }`}
                >
                  5-map {formatDeltaSec(recentFiveDeltaSec)}
                </span>
              )}
              <span className="hidden text-small text-ink-3 sm:inline">
                · {isFr ? 'Clic barre = voir la map' : 'Click bar to jump to run'}
              </span>
            </div>
            <div className="flex items-center gap-3 font-mono-num text-small text-ink-3">
              {hoveredBar ? (
                <span className="text-ink">
                  <strong className="font-sans">{hoveredBar.zoneName}</strong>
                  {hoveredBar.waystoneTier ? ` T${hoveredBar.waystoneTier}` : ''} ·{' '}
                  <strong className="text-gain-hi">
                    {formatClockDuration(hoveredBar.activeDurationSec)}
                  </strong>
                  {hoveredBar.afkSec >= 10 ? ` · AFK -${formatClockDuration(hoveredBar.afkSec)}` : ''}
                  {hoveredBar.portals > 1 ? ` · ${hoveredBar.portals}P` : ''}
                  {hoveredBar.deaths > 0 ? ` · ☠${hoveredBar.deaths}` : ''}
                </span>
              ) : (
                <>
                  <span>
                    {isFr ? 'Moy.' : 'Avg'}:{' '}
                    <strong className="text-ink">
                      {formatClockDuration(summary.avgMapDurationSec)}
                    </strong>
                  </span>
                  {summary.slowestMap && (
                    <span>
                      Max:{' '}
                      <strong className="text-ink-2">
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
                className="pointer-events-none absolute right-0 left-0 border-t border-dashed border-accent/45"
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
                  ? 'bg-boss/80 hover:bg-boss'
                  : bar.deaths > 0
                    ? 'bg-loss/75 hover:bg-loss'
                    : isFast
                      ? 'bg-gain/75 hover:bg-gain'
                      : 'bg-accent/65 hover:bg-accent-hi';
              const isSelectedBar = selectedRunId === bar.id;
              return (
                <button
                  key={bar.id}
                  type="button"
                  onMouseEnter={() => setHoveredBarId(bar.id)}
                  onMouseLeave={() => setHoveredBarId(null)}
                  onClick={() => handleDrillDownPaceBar(bar)}
                  title={`${bar.zoneName} · ${formatClockDuration(bar.activeDurationSec)}`}
                  className="group flex h-full max-w-12 flex-1 flex-col justify-end"
                >
                  <div
                    className={`w-full rounded-t-[3px] transition-all ${barColor} ${
                      isSelectedBar ? 'ring-1 ring-accent-hi brightness-125' : ''
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 4) 2-Column Workspace: Map Run Ledger (7 cols) + Whispers & Milestones (5 cols) */}
      <div className="grid min-h-[320px] flex-1 grid-cols-1 gap-3.5 lg:grid-cols-12">
        {/* Left: Map Runs Ledger */}
        <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-line bg-surface lg:col-span-7">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
            <div className="flex items-center gap-2 font-display text-lead font-semibold text-ink">
              <MapPin className="h-3.5 w-3.5 text-accent" />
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
                  className={`rounded-[5px] px-2 py-0.5 text-small font-medium transition-colors ${
                    runFilter === id
                      ? 'bg-raised text-ink'
                      : 'text-ink-3 hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div
            ref={runsListRef}
            className="min-h-0 flex-1 divide-y divide-line overflow-y-auto"
          >
            {runFilter === 'zones' ? (
              summary.recentZones.length === 0 ? (
                <div className="p-6 text-center text-ink-3">
                  {isFr
                    ? 'Aucune zone enregistrée sur cette session.'
                    : 'No zones recorded in this session.'}
                </div>
              ) : (
                summary.recentZones.map((z) => (
                  <div
                    key={z.id}
                    className="flex items-center justify-between gap-3 px-4 py-2 transition-colors hover:bg-veil"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          z.kind === 'boss'
                            ? 'bg-boss'
                            : z.kind === 'map'
                              ? 'bg-gain'
                              : z.isHideoutOrTown
                                ? 'bg-ink-3'
                                : 'bg-info'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`truncate font-medium ${
                              z.isHideoutOrTown ? 'text-ink-3' : 'text-ink'
                            }`}
                          >
                            {z.zoneName}
                          </span>
                          {z.waystoneTier && (
                            <span className="rounded bg-accent/16 px-1.5 py-0.5 font-mono-num text-micro font-semibold text-accent-hi">
                              T{z.waystoneTier}
                            </span>
                          )}
                          {z.areaLevel && !z.waystoneTier && (
                            <span className="font-mono-num text-small text-ink-3">
                              Lv {z.areaLevel}
                            </span>
                          )}
                          {z.deaths > 0 && (
                            <span className="font-mono-num text-small text-loss-hi">
                              ☠ {z.deaths}
                            </span>
                          )}
                        </div>
                        <div className="font-mono-num text-small text-ink-3">
                          {new Date(z.enteredAt).toLocaleTimeString(numLocale)}
                          {z.loadTimeSec !== undefined && ` · load ${z.loadTimeSec.toFixed(1)}s`}
                          {z.afkSec > 0 && ` · AFK ${formatClockDuration(z.afkSec)}`}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono-num text-body font-medium text-ink-2">
                      {z.isOngoing ? (
                        <LiveZoneClock
                          summary={summary}
                          gameRunning={gameRunning}
                          awaitingFreshLog={awaitingFreshLog}
                          frozenNowMs={effectiveNowMs}
                        />
                      ) : (
                        formatClockDuration(z.activeDurationSec)
                      )}
                    </span>
                  </div>
                ))
              )
            ) : filteredRuns.length === 0 ? (
              <div className="p-6 text-center text-ink-3">
                <p>
                  {isFr
                    ? 'Aucune map détectée dans cette session pour le moment.'
                    : 'No map runs detected in this session yet.'}
                </p>
                {prefs.scope === 'current' && summary.sessionCountInLog > 1 && (
                  <button
                    type="button"
                    onClick={() => void setScope('all')}
                    className="nx-btn mt-2.5 px-3 py-1 text-body"
                  >
                    {isFr
                      ? `Afficher les ${summary.sessionCountInLog} sessions du log`
                      : `View all ${summary.sessionCountInLog} sessions in log`}
                  </button>
                )}
              </div>
            ) : (
              filteredRuns.map((run: ClientMapRun, runIdx: number) => {
                const isActive = run.status === 'active';
                const delta =
                  !isActive && summary.avgMapDurationSec > 0
                    ? run.activeDurationSec - summary.avgMapDurationSec
                    : null;

                const isSelectedRun = selectedRunId === run.id;
                return (
                  <div
                    key={run.id}
                    data-run-id={run.id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelectedRun}
                    onClick={() => setSelectedRunId((cur) => (cur === run.id ? null : run.id))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedRunId((cur) => (cur === run.id ? null : run.id));
                      } else if (e.key === 'ArrowDown' && runIdx + 1 < filteredRuns.length) {
                        e.preventDefault();
                        const nextEl = e.currentTarget.nextElementSibling as HTMLElement | null;
                        nextEl?.focus();
                      } else if (e.key === 'ArrowUp' && runIdx > 0) {
                        e.preventDefault();
                        const prevEl = e.currentTarget.previousElementSibling as HTMLElement | null;
                        prevEl?.focus();
                      }
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent ${
                      isSelectedRun
                        ? 'bg-accent/14 ring-1 ring-inset ring-accent/45'
                        : isActive && gameRunning
                          ? 'bg-gain/[0.07]'
                          : 'hover:bg-veil'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isActive && gameRunning && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-gain/18 px-2 py-0.5 font-mono-num text-micro font-semibold text-gain-hi">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-gain" />
                            {isFr ? 'En cours' : 'Live'}
                          </span>
                        )}
                        {isActive && !gameRunning && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-veil-strong px-2 py-0.5 font-mono-num text-micro font-medium text-ink-3">
                            <span className="h-1.5 w-1.5 rounded-full bg-ink-3" />
                            {isFr ? 'En veille' : 'Paused'}
                          </span>
                        )}
                        <span className="truncate text-lead font-medium text-ink">
                          {run.zoneName}
                        </span>
                        {run.kind === 'boss' && (
                          <span className="rounded-md border border-boss/35 bg-boss/14 px-1.5 py-0.5 font-mono-num text-micro font-semibold text-boss-hi">
                            Boss
                          </span>
                        )}
                        {run.waystoneTier !== undefined ? (
                          <span className="rounded-md border border-accent/35 bg-accent/14 px-1.5 py-0.5 font-mono-num text-micro font-semibold text-accent-hi">
                            T{run.waystoneTier}
                          </span>
                        ) : (
                          run.areaLevel && (
                            <span className="rounded-md bg-veil-strong px-1.5 py-0.5 font-mono-num text-micro text-ink-3">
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
                            className="rounded-md bg-info/15 px-1.5 py-0.5 font-mono-num text-micro text-info-hi"
                          >
                            ×{run.portals}P
                          </span>
                        )}
                        {run.deaths > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-loss/16 px-1.5 py-0.5 font-mono-num text-micro font-semibold text-loss-hi">
                            <Skull className="h-2.5 w-2.5" />
                            {run.deaths}
                          </span>
                        )}
                        {run.afkSec >= 15 && (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-warn/14 px-1.5 py-0.5 font-mono-num text-micro text-warn-hi">
                            <Coffee className="h-2.5 w-2.5" />-{formatClockDuration(run.afkSec)}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono-num text-small text-ink-3">
                        {new Date(run.startedAt).toLocaleTimeString(numLocale)}
                        {run.areaLevel ? ` · Area Lv ${run.areaLevel}` : ''}
                        {run.loadTimeSec !== undefined
                          ? ` · Load ${run.loadTimeSec.toFixed(1)}s`
                          : ''}
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-mono-num">
                      <div
                        className={`text-title font-semibold tabular-nums ${
                          isActive && gameRunning
                            ? 'text-gain-hi'
                            : isActive
                              ? 'text-ink-3'
                              : 'text-ink'
                        }`}
                      >
                        {isActive ? (
                          <LiveZoneClock
                            summary={summary}
                            gameRunning={gameRunning}
                            awaitingFreshLog={awaitingFreshLog}
                            frozenNowMs={effectiveNowMs}
                          />
                        ) : (
                          formatClockDuration(run.activeDurationSec)
                        )}
                      </div>
                      {delta !== null && (
                        <div
                          className={`text-small ${
                            delta <= 0 ? 'text-gain' : 'text-warn-hi'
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
        <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-line bg-surface lg:col-span-5">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-2.5">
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
                onClick={() => setRightTab('ledger')}
                className={`nx-segment-btn ${rightTab === 'ledger' ? 'nx-segment-btn-active' : ''}`}
              >
                <Coins className="h-3.5 w-3.5" />
                {isFr ? 'Gains' : 'Loot'} ({profit.confirmedSalesCount + profit.dropsCount})
              </button>
              <button
                type="button"
                onClick={() => setRightTab('milestones')}
                className={`nx-segment-btn ${rightTab === 'milestones' ? 'nx-segment-btn-active' : ''}`}
              >
                <Skull className="h-3.5 w-3.5" />
                {isFr ? 'Événements' : 'Events'} ({summary.milestones.length})
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
            {rightTab === 'whispers' ? (
              summary.whispers.length === 0 ? (
                <div className="p-6 text-center text-ink-3">
                  {isFr
                    ? 'Aucun whisper détecté dans cette session.'
                    : 'No whispers detected in this session.'}
                </div>
              ) : (
                summary.whispers.map((w) => (
                  <div
                    key={w.id}
                    className="px-4 py-2.5 transition-colors hover:bg-veil"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono-num text-small">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`truncate font-semibold ${
                            w.direction === 'in' ? 'text-boss-hi' : 'text-info-hi'
                          }`}
                        >
                          {w.direction === 'in' ? '←' : '→'} {w.player}
                        </span>
                        {w.isTrade && (
                          <span className="rounded bg-accent/18 px-1.5 py-0.5 text-micro font-semibold text-accent-hi">
                            Trade
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-ink-3">
                        <span>{new Date(w.timestamp).toLocaleTimeString(numLocale)}</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(w.id, `@${w.player} `)}
                          className="text-ink-3 hover:text-ink"
                          title={isFr ? 'Copier @pseudo' : 'Copy @player'}
                          aria-label={isFr ? 'Copier pseudo' : 'Copy player'}
                        >
                          {copiedId === w.id ? (
                            <Check className="h-3 w-3 text-gain" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    </div>

                    {(w.tradeItem || w.tradePrice || w.stashTab) && (() => {
                      const isConfirmedSale = confirmedSaleSet.has(w.id);
                      const converted =
                        w.tradeAmount && w.tradeCurrency
                          ? convertPriceToDivine(
                              w.tradeAmount,
                              w.tradeCurrency,
                              alvaOverview?.coreRates
                            )
                          : null;
                      return (
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5 font-mono-num text-small">
                            {w.tradeItem && (
                              <span className="rounded-md border border-line bg-inset px-2 py-0.5 text-ink">
                                {w.tradeItem}
                              </span>
                            )}
                            {w.tradePrice && (
                              <span className="rounded-md border border-accent/40 bg-accent/14 px-2 py-0.5 font-semibold text-accent-hi">
                                {w.tradePrice}
                                {converted &&
                                  w.tradeCurrency !== 'divine' &&
                                  converted.divine >= 0.05 && (
                                    <span className="ml-1 font-normal text-accent">
                                      (≈{converted.divine.toFixed(2)}D)
                                    </span>
                                  )}
                              </span>
                            )}
                            {w.stashTab && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-info/35 bg-info/12 px-2 py-0.5 text-small text-info-hi">
                                <Grid2x2 className="h-2.5 w-2.5" />
                                {w.stashTab}
                                {w.stashX !== undefined && w.stashY !== undefined
                                  ? ` · L${w.stashX}, T${w.stashY}`
                                  : ''}
                              </span>
                            )}
                          </div>
                          {w.stashX !== undefined && w.stashY !== undefined && (
                            <StashCellMiniGrid x={w.stashX} y={w.stashY} />
                          )}
                          {w.direction === 'in' && w.tradeAmount && w.tradeCurrency && (
                            <button
                              type="button"
                              onClick={() => toggleConfirmedSaleWhisper(w.id)}
                              title={
                                isConfirmedSale
                                  ? isFr
                                    ? 'Retirer des gains de session'
                                    : 'Remove from session earnings'
                                  : isFr
                                    ? 'Compter cette vente dans le Div/h'
                                    : 'Count this sale in live Div/h'
                              }
                              className={`shrink-0 rounded-md border px-2 py-0.5 font-mono-num text-small font-semibold transition-colors ${
                                isConfirmedSale
                                  ? 'border-gain/50 bg-gain/18 text-gain-hi'
                                  : 'border-line-strong bg-inset text-ink-2 hover:border-gain/45 hover:text-gain-hi'
                              }`}
                            >
                              {isConfirmedSale
                                ? isFr
                                  ? 'Vendu ✓'
                                  : 'Sold ✓'
                                : isFr
                                  ? '+ Vendu'
                                  : '+ Sold'}
                            </button>
                          )}
                        </div>
                      );
                    })()}

                    <p className="mt-1 text-body leading-relaxed text-ink-2">{w.message}</p>

                    {w.direction === 'in' && (
                      <div className="mt-2 flex flex-wrap gap-1.5 text-small">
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
                                  ? 'border-gain/45 bg-gain/16 text-gain-hi'
                                  : 'border-line bg-inset text-ink-2 hover:border-accent/45 hover:text-ink'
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
            ) : rightTab === 'ledger' ? (
              profit.confirmedSalesCount + profit.dropsCount === 0 ? (
                <div className="space-y-2 p-6 text-center text-ink-3">
                  <p>
                    {isFr
                      ? 'Aucune vente confirmée ni drop enregistré sur cette session.'
                      : 'No confirmed sales or drops logged in this session yet.'}
                  </p>
                  <p className="text-body text-ink-3">
                    {isFr
                      ? 'Clique sur « + Vendu » sur un whisper entrant ou utilise +1D / +10E ci-dessus.'
                      : 'Click "+ Sold" on any incoming trade whisper or use +1D / +10E above.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-line">
                  <div className="flex items-center justify-between bg-bar px-4 py-2 font-mono-num text-small text-ink-3">
                    <span>
                      {isFr ? 'Ventes' : 'Sales'}:{' '}
                      <strong className="text-accent-hi">{profit.salesDivine.toFixed(2)}D</strong> ·{' '}
                      Drops:{' '}
                      <strong className="text-gain-hi">{profit.dropsDivine.toFixed(2)}D</strong>
                    </span>
                    {confirmResetTarget === 'ledger' ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (confirmTimerRef.current !== null) {
                              window.clearTimeout(confirmTimerRef.current);
                              confirmTimerRef.current = null;
                            }
                            setConfirmResetTarget(null);
                            clearSessionLedger();
                          }}
                          className="rounded border border-loss/50 bg-loss/18 px-2 py-0.5 text-small font-semibold text-loss-hi hover:bg-loss/28"
                        >
                          {isFr ? 'Confirmer' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmResetTarget(null)}
                          className="text-small text-ink-3 hover:text-ink"
                        >
                          {isFr ? 'Annuler' : 'Cancel'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => armResetConfirm('ledger')}
                        className="text-small text-ink-3 hover:text-loss-hi"
                      >
                        {isFr ? 'Vider' : 'Clear'}
                      </button>
                    )}
                  </div>
                  {profit.entries.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-2 px-4 py-2.5 text-body"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono-num text-micro font-semibold ${
                            entry.kind === 'sale'
                              ? 'bg-accent/16 text-accent-hi'
                              : 'bg-gain/16 text-gain-hi'
                          }`}
                        >
                          {entry.kind === 'sale' ? 'SALE' : 'DROP'}
                        </span>
                        <span className="truncate font-medium text-ink">{entry.label}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 font-mono-num text-body">
                        <span className="font-semibold text-accent-hi">
                          {entry.valueDivine >= 0.25
                            ? `${entry.valueDivine.toFixed(2)} Div`
                            : `${Math.round(entry.valueExalted)} Ex`}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (entry.sourceWhisperId) {
                              toggleConfirmedSaleWhisper(entry.sourceWhisperId);
                            } else {
                              removeSessionLootDrop(entry.id);
                            }
                          }}
                          aria-label={isFr ? 'Supprimer' : 'Remove'}
                          className="rounded p-0.5 text-ink-3 hover:text-loss-hi"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : summary.milestones.length === 0 ? (
              <div className="p-6 text-center text-ink-3">
                {isFr
                  ? 'Aucune mort ni montée de niveau sur cette session.'
                  : 'No deaths or level-ups recorded in this session.'}
              </div>
            ) : (
              summary.milestones.map((ms) => (
                <div
                  key={ms.id}
                  className="flex items-center justify-between gap-2 px-4 py-2.5 text-body"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {ms.kind === 'death' ? (
                      <Skull className="h-4 w-4 shrink-0 text-loss" />
                    ) : (
                      <ArrowUpCircle className="h-4 w-4 shrink-0 text-gain" />
                    )}
                    <div className="min-w-0">
                      <span
                        className={`font-semibold ${
                          ms.kind === 'death' ? 'text-loss-hi' : 'text-gain-hi'
                        }`}
                      >
                        {ms.character}
                      </span>
                      <span className="ml-1.5 text-ink-2">{ms.detail}</span>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono-num text-small text-ink-3">
                    {new Date(ms.timestamp).toLocaleTimeString(numLocale)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* 5) Collapsible Multi-Session Farming Archive */}
      <section className="shrink-0 overflow-hidden rounded-lg border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <button
            type="button"
            aria-expanded={archiveOpen}
            onClick={() => setArchiveOpen((v) => !v)}
            className="flex min-w-0 items-center gap-2 text-left text-ink transition-colors hover:text-accent-hi"
          >
            {archiveOpen ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-ink-3" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" />
            )}
            <Archive className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span className="font-display text-lead font-semibold">
              {isFr
                ? `Historique des sessions (${archivedSessions.length})`
                : `Session Archive (${archivedSessions.length})`}
            </span>
            {archivedSessions.length > 0 && (
              <span className="hidden items-center gap-2 pl-1 font-mono-num text-small text-ink-3 sm:inline-flex">
                <span>
                  <strong className="text-accent-hi">{archiveStats.totalDivine.toFixed(1)}</strong> Div
                </span>
                <span>·</span>
                <span>
                  <strong className="text-gain-hi">{archiveStats.avgDivPerHour.toFixed(1)}</strong>{' '}
                  Div/h
                </span>
                <span>·</span>
                <span>
                  <strong className="text-ink">{archiveStats.totalMaps}</strong> maps
                </span>
              </span>
            )}
          </button>

          {archiveOpen && archivedSessions.length > 0 && (
            <div className="flex items-center gap-1.5">
              {confirmResetTarget === 'archive' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (confirmTimerRef.current !== null) {
                        window.clearTimeout(confirmTimerRef.current);
                        confirmTimerRef.current = null;
                      }
                      setConfirmResetTarget(null);
                      setArchivedSessions(clearSessionArchive());
                    }}
                    className="rounded-md border border-loss/50 bg-loss/18 px-2.5 py-1 text-small font-semibold text-loss-hi transition-colors hover:bg-loss/28"
                  >
                    {isFr ? 'Confirmer tout effacer' : 'Confirm clear all'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetTarget(null)}
                    className="nx-btn px-2 py-1 text-small"
                  >
                    {isFr ? 'Annuler' : 'Cancel'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => armResetConfirm('archive')}
                  className="nx-btn flex items-center gap-1 px-2.5 py-1 text-small text-ink-2 hover:text-loss-hi"
                >
                  <Trash2 className="h-3 w-3" />
                  {isFr ? 'Tout effacer' : 'Clear all'}
                </button>
              )}
            </div>
          )}
        </div>

        {archiveOpen && (
          <div className="space-y-3 border-t border-line px-4 py-3">
            {archivedSessions.length === 0 ? (
              <div className="rounded-md border border-dashed border-line bg-inset px-4 py-5 text-center text-body text-ink-3">
                {isFr
                  ? 'Aucune session archivée. Les sessions actives sont sauvegardées automatiquement lors d’un reset ou en 1 clic via « Archiver ».'
                  : 'No archived sessions yet. Active sessions auto-archive before a reset or in 1 click via "Archive".'}
              </div>
            ) : (
              <>
                {/* Aggregate KPI Strip */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-md border border-line bg-inset px-3 py-2">
                    <div className="text-small text-ink-3">Total Div</div>
                    <div className="mt-0.5 font-mono-num text-title font-semibold text-accent-hi">
                      {archiveStats.totalDivine.toFixed(2)} Div
                    </div>
                  </div>
                  <div className="rounded-md border border-line bg-inset px-3 py-2">
                    <div className="text-small text-ink-3">
                      {isFr ? 'Moy Div/h' : 'Avg Div/h'}
                    </div>
                    <div className="mt-0.5 font-mono-num text-title font-semibold text-gain-hi">
                      {archiveStats.avgDivPerHour.toFixed(1)} Div/h
                    </div>
                  </div>
                  <div className="rounded-md border border-line bg-inset px-3 py-2">
                    <div className="text-small text-ink-3">Maps</div>
                    <div className="mt-0.5 flex items-baseline gap-2 font-mono-num">
                      <span className="text-title font-semibold text-ink">
                        {archiveStats.totalMaps}
                      </span>
                      {archiveStats.totalBosses > 0 && (
                        <span className="rounded bg-boss/16 px-1.5 py-0.5 text-micro font-medium text-boss-hi">
                          {archiveStats.totalBosses} Boss
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-md border border-line bg-inset px-3 py-2">
                    <div className="text-small text-ink-3">Best Div/h</div>
                    <div className="mt-0.5 font-mono-num text-title font-semibold text-accent-hi">
                      {archiveStats.bestDivPerHour.toFixed(1)} Div/h
                    </div>
                  </div>
                </div>

                {/* Per-strategy average Div/h pills */}
                {archiveStats.byStrategy.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-small">
                    <button
                      type="button"
                      onClick={() => setArchiveStrategyFilter('all')}
                      className={`rounded-md border px-2 py-0.5 transition-colors ${
                        archiveStrategyFilter === 'all'
                          ? 'border-accent/50 bg-accent/16 font-semibold text-accent-hi'
                          : 'border-line bg-inset text-ink-2 hover:border-line-strong hover:text-ink'
                      }`}
                    >
                      {isFr ? 'Toutes' : 'All'} ({archivedSessions.length})
                    </button>
                    {archiveStats.byStrategy.map((st, idx) => {
                      const activeFilter = archiveStrategyFilter === st.strategy;
                      return (
                        <button
                          key={st.strategy}
                          type="button"
                          onClick={() =>
                            setArchiveStrategyFilter((cur) =>
                              cur === st.strategy ? 'all' : st.strategy
                            )
                          }
                          title={`${formatStrategyLabel(st.strategy, isFr)} · ${st.totalDivine.toFixed(2)} Div · ${st.mapsRun} maps`}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors ${
                            activeFilter
                              ? 'border-accent/55 bg-accent/18 font-semibold text-accent-hi'
                              : idx === 0 && st.avgDivPerHour > 0
                                ? 'border-gain/40 bg-gain/12 text-gain-hi hover:bg-gain/18'
                                : 'border-line bg-inset text-ink-2 hover:border-line-strong hover:text-ink'
                          }`}
                        >
                          <span className="font-sans font-medium">
                            {formatStrategyLabel(st.strategy, isFr)}
                          </span>
                          <span className="font-semibold">{st.avgDivPerHour.toFixed(1)} D/h</span>
                          <span className="text-micro text-ink-3">({st.count})</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Archived Sessions Table */}
                <div className="max-h-[340px] overflow-x-auto overflow-y-auto rounded-md border border-line bg-inset">
                  <table className="w-full text-left text-body">
                    <thead className="sticky top-0 z-10 border-b border-line bg-bar text-small text-ink-3">
                      <tr>
                        <th className="px-3 py-2 font-medium">Date</th>
                        <th className="px-3 py-2 font-medium">
                          {isFr ? 'Stratégie' : 'Strategy'}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {isFr ? 'Durée' : 'Duration'}
                        </th>
                        <th className="px-3 py-2 font-medium">Maps</th>
                        <th className="px-3 py-2 font-medium">Hideout</th>
                        <th className="px-3 py-2 font-medium">
                          {isFr ? 'Gains' : 'Earnings'}
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          {isFr ? 'Suppr.' : 'Del'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {visibleArchivedSessions.map((sess) => {
                        const topDrop = sess.topDrops[0];
                        return (
                          <tr key={sess.id} className="transition-colors hover:bg-veil">
                            <td className="px-3 py-2">
                              <div className="font-mono-num text-small font-medium text-ink">
                                {new Date(sess.archivedAt).toLocaleString(numLocale, {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </div>
                              <div className="truncate text-micro text-ink-3">
                                {sess.character ? `${sess.character} · ` : ''}
                                {sess.league}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <select
                                aria-label={
                                  isFr
                                    ? 'Modifier la stratégie de la session'
                                    : 'Change session strategy'
                                }
                                value={sess.strategy}
                                onChange={(e) =>
                                  setArchivedSessions(
                                    updateArchivedSessionStrategy(
                                      sess.id,
                                      e.target.value as SessionStrategy
                                    )
                                  )
                                }
                                className="nx-select h-7 px-2 text-small"
                              >
                                {SESSION_STRATEGIES.map((st) => (
                                  <option key={st} value={st}>
                                    {formatStrategyLabel(st, isFr)}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-3 py-2 font-mono-num text-small text-ink-2">
                              {formatClockDuration(sess.durationSec)}
                            </td>
                            <td className="px-3 py-2 font-mono-num text-small">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="font-semibold text-ink">{sess.mapsRun}</span>
                                {sess.bossesRun > 0 && (
                                  <span className="rounded bg-boss/16 px-1 py-0.5 text-micro text-boss-hi">
                                    {sess.bossesRun}B
                                  </span>
                                )}
                                {sess.deaths > 0 && (
                                  <span className="rounded bg-loss/16 px-1 py-0.5 text-micro text-loss-hi">
                                    ☠{sess.deaths}
                                  </span>
                                )}
                              </div>
                              {sess.avgMapDurationSec > 0 && (
                                <div className="text-micro text-ink-3">
                                  {isFr ? 'moy.' : 'avg'}{' '}
                                  {formatClockDuration(sess.avgMapDurationSec)}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 font-mono-num text-small">
                              <span
                                className={
                                  sess.hideoutRatioPct <= 20
                                    ? 'text-gain-hi'
                                    : sess.hideoutRatioPct <= 35
                                      ? 'text-ink-2'
                                      : 'text-loss-hi'
                                }
                              >
                                {sess.hideoutRatioPct}%
                              </span>
                            </td>
                            <td className="px-3 py-2 font-mono-num text-small">
                              <div className="flex flex-wrap items-baseline gap-1.5">
                                <span className="font-semibold text-accent-hi">
                                  {sess.totalDivine.toFixed(2)} Div
                                </span>
                                <span className="text-gain-hi">
                                  {sess.divPerHour.toFixed(1)} D/h
                                </span>
                                {sess.mapsRun > 0 && sess.exaltedPerMap > 0 && (
                                  <span className="text-micro text-ink-3">
                                    · {sess.exaltedPerMap} Ex/m
                                  </span>
                                )}
                              </div>
                              {topDrop && (
                                <div
                                  title={sess.topDrops
                                    .map((d) => `${d.label} (${d.valueDivine.toFixed(2)}D)`)
                                    .join(', ')}
                                  className="max-w-[220px] truncate font-sans text-micro text-ink-3"
                                >
                                  Top: {topDrop.label} ({topDrop.valueDivine.toFixed(2)}D)
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setArchivedSessions(removeArchivedSession(sess.id))
                                }
                                title={isFr ? 'Supprimer cette session' : 'Delete this session'}
                                aria-label={
                                  isFr ? 'Supprimer la session archivée' : 'Delete archived session'
                                }
                                className="rounded p-1 text-ink-3 transition-colors hover:bg-veil-strong hover:text-loss-hi"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      {/* Session Discord Share Card Preview Modal */}
      {sharePreviewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isFr ? 'Aperçu de la carte de session' : 'Session Share Card Preview'}
          onClick={() => setSharePreviewUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-inset/82 p-6 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-4xl flex-col gap-3 rounded-xl border border-line-strong bg-surface p-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Image className="h-4 w-4 text-accent" />
                <h3 className="font-display text-title font-semibold text-ink">
                  {isFr ? 'Carte Session Discord (1200×630)' : 'Discord Session Card (1200×630)'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSharePreviewUrl(null)}
                aria-label={isFr ? 'Fermer' : 'Close'}
                className="rounded-md p-1.5 text-ink-3 hover:bg-veil hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-hidden rounded-lg border border-line bg-inset">
              <img
                src={sharePreviewUrl}
                alt={isFr ? 'Aperçu carte session PoE2 Nexus' : 'PoE2 Nexus Session Card Preview'}
                className="block h-auto w-full"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-small text-ink-3">
                {isFr
                  ? 'Colle directement avec Ctrl+V dans Discord ou copie le résumé texte.'
                  : 'Paste directly with Ctrl+V into Discord or copy the Markdown text recap.'}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyDiscordMarkdown()}
                  className={`flex h-8 items-center gap-1.5 rounded-md border px-3 text-body font-medium transition-colors ${
                    shareTextCopied
                      ? 'border-gain/45 bg-gain/16 text-gain-hi'
                      : 'nx-btn'
                  }`}
                >
                  {shareTextCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {shareTextCopied
                    ? isFr
                      ? 'Texte copié'
                      : 'Text copied'
                    : isFr
                      ? 'Copier texte Discord'
                      : 'Copy Discord text'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareCard('download')}
                  className="nx-btn flex h-8 items-center gap-1.5 px-3 text-body"
                >
                  <Download className="h-3.5 w-3.5" />
                  {isFr ? 'Télécharger PNG' : 'Download PNG'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareCard('copy')}
                  className="nx-btn-primary flex h-8 items-center gap-1.5 px-3 text-body"
                >
                  {cardStatus !== 'idle' ? <Check className="h-3.5 w-3.5" /> : <Image className="h-3.5 w-3.5" />}
                  {cardStatus === 'copied'
                    ? isFr
                      ? 'PNG copié !'
                      : 'PNG copied!'
                    : isFr
                      ? 'Copier PNG'
                      : 'Copy PNG'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
    </SessionClockProvider>
  );
};
