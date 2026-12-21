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
  ArrowUpCircle,
  Check,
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
  Zap,
} from 'lucide-react';
import { useSessionTracker } from '../../hooks/useSessionTracker';
import { copyClipboardText, fetchPoeStashItems, fetchPoeStashTabs } from '../../lib/bridge';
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
      className="h-7 w-7 shrink-0 rounded border border-[#c99c5e]/35 bg-[#0f0f0e]"
      aria-label={`Stash position ${cellX}, ${cellY}`}
    >
      <rect
        x={cellX - 1}
        y={cellY - 1}
        width={isQuad ? 1.8 : 1.15}
        height={isQuad ? 1.8 : 1.15}
        rx={0.25}
        fill="#eed49f"
      />
      <line
        x1={cellX - 0.5}
        y1={0}
        x2={cellX - 0.5}
        y2={rows}
        stroke="rgba(201,156,94,0.22)"
        strokeWidth={isQuad ? 0.45 : 0.25}
      />
      <line
        x1={0}
        y1={cellY - 0.5}
        x2={cols}
        y2={cellY - 0.5}
        stroke="rgba(201,156,94,0.22)"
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
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      if (!document.hidden) setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [active]);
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
  const [coarseNowMs, setCoarseNowMs] = useState(() => Date.now());
  const copyTimerRef = useRef<number | null>(null);
  const cardTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const dumpSeqRef = useRef(0);

  const hasStashScope = Boolean(
    oauthStatus?.connected && oauthStatus.scopes?.includes('account:stashes')
  );

  useEffect(() => {
    mountedRef.current = true;
    const unsubLedger = subscribeSessionLedger(setLedger);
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
      unsubBaseline();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (cardTimerRef.current !== null) window.clearTimeout(cardTimerRef.current);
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
      if (!document.hidden) setCoarseNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(id);
  }, [gameRunning, awaitingFreshLog, summary.isAfk, hasLoggedEarnings, summary.sessionStartedAt]);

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
        liveSessionSec
      ),
    [summary, confirmedSaleSet, ledger.manualDrops, alvaOverview, liveSessionSec]
  );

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
        dotClass: 'bg-[#747068]',
        badgeClass: 'border-[rgba(245,240,230,0.1)] bg-[rgba(245,240,230,0.03)] text-[#938e85]',
        chronoClass: 'text-[#938e85]',
      };
    }
    if (!gameRunning) {
      return {
        label: isFr ? 'Jeu fermé' : 'Game closed',
        dotClass: 'bg-[#747068]',
        badgeClass: 'border-[rgba(245,240,230,0.12)] bg-[rgba(245,240,230,0.04)] text-[#938e85]',
        chronoClass: 'text-[#938e85]',
      };
    }
    if (awaitingFreshLog) {
      return {
        label: isFr ? 'PoE2 lancé' : 'PoE2 launched',
        dotClass: 'bg-[#c99c5e]',
        badgeClass: 'border-[#c99c5e]/35 bg-[#c99c5e]/12 text-[#eed49f]',
        chronoClass: 'text-[#b5b0a6]',
      };
    }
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
    <SessionClockProvider active={sharedClockActive}>
    <div className="flex h-full w-full flex-col gap-3.5 overflow-y-auto bg-[#111110] p-4 text-xs text-[#ece9e2]">
      {/* 1) Hero Live Chrono Banner */}
      <div
        className={`relative shrink-0 overflow-hidden rounded-lg border border-[rgba(245,240,230,0.085)] border-l-2 bg-[#1a1a18] p-4 ${
          !gameRunning
            ? 'border-l-[#747068]'
            : isBossZone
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
                gameRunning={gameRunning}
                awaitingFreshLog={awaitingFreshLog}
                frozenNowMs={effectiveNowMs}
                className={`mt-0.5 font-mono-num text-3xl font-semibold tracking-tight tabular-nums ${statusPill.chronoClass}`}
              />
              <div className="font-mono-num text-[10px] text-[#747068]">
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
                onClick={() => {
                  clearSessionLedger();
                  setDumpBaseline(null);
                  setDumpLastDiff(null);
                  void resetSession();
                }}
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

            <div className="flex items-center">
              <button
                type="button"
                onClick={() => void handleShareCard('copy')}
                title={
                  isFr
                    ? 'Copier une carte PNG Warm Obsidian prête à coller (Ctrl+V) sur Discord / Reddit'
                    : 'Copy a Warm Obsidian PNG card ready to paste (Ctrl+V) into Discord / Reddit'
                }
                className={`flex h-8 items-center gap-1.5 rounded-l-md border border-r-0 px-2.5 text-[11px] font-medium transition-colors ${
                  cardStatus !== 'idle'
                    ? 'border-[#4eae80]/45 bg-[#4eae80]/16 text-[#7fd1a8]'
                    : 'border-[#c99c5e]/40 bg-[#c99c5e]/12 text-[#eed49f] hover:bg-[#c99c5e]/20'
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
                onClick={() => void handleShareCard('download')}
                title={isFr ? 'Télécharger en PNG' : 'Download PNG'}
                aria-label={isFr ? 'Télécharger la carte PNG' : 'Download PNG card'}
                className="flex h-8 w-7 items-center justify-center rounded-r-md border border-[#c99c5e]/40 bg-[#131311] text-[#c99c5e] transition-colors hover:bg-[#c99c5e]/16 hover:text-[#eed49f]"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            </div>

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
              className={`flex h-8 items-center gap-1.5 rounded-md border px-2.5 font-mono-num text-[10.5px] font-medium transition-colors ${
                autoPoll && gameRunning
                  ? 'border-[#4eae80]/35 bg-[#4eae80]/12 text-[#7fd1a8]'
                  : autoPoll && !gameRunning
                    ? 'border-[#c99c5e]/28 bg-[#c99c5e]/10 text-[#b5a282]'
                    : 'border-[rgba(245,240,230,0.12)] bg-[#232320] text-[#938e85]'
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
            Combat: {formatClockDuration(summary.totalMapTimeSec)}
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

        <div className="rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-3.5">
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

        {/* 6th KPI: Live Div/h & Quick Drop Logger (Alva Rates) */}
        <div className="rounded-lg border border-[#c99c5e]/28 bg-[#1a1a18] p-3.5">
          <div className="flex items-center justify-between text-[11px] text-[#938e85]">
            <span>{isFr ? 'Gains (Alva)' : 'Earnings (Alva)'}</span>
            <Coins className="h-3.5 w-3.5 text-[#c99c5e]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5 font-mono-num">
            <span className="text-2xl font-semibold text-[#eed49f]">
              {profit.totalDivine > 0 ? profit.divPerHour.toFixed(1) : '0.0'}
            </span>
            <span className="text-xs font-normal text-[#c99c5e]">Div/h</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-1 font-mono-num text-[10px] text-[#938e85]">
            <span className="truncate">
              {profit.totalDivine.toFixed(2)} Div
              {summary.totalMapsRun > 0 ? ` · ${profit.exaltedPerMap} Ex/m` : ''}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => addSessionLootDrop('Divine Orb', 1, 'divine')}
                title={isFr ? 'Ajouter +1 Divine drop' : 'Log +1 Divine drop'}
                className="rounded border border-[#c99c5e]/40 bg-[#131311] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#eed49f] hover:bg-[#c99c5e]/16"
              >
                +1D
              </button>
              <button
                type="button"
                onClick={() => addSessionLootDrop('Exalted Orbs', 10, 'exalted')}
                title={isFr ? 'Ajouter +10 Exalted' : 'Log +10 Exalted'}
                className="rounded border border-[rgba(245,240,230,0.12)] bg-[#131311] px-1.5 py-0.5 text-[9.5px] text-[#b5b0a6] hover:text-[#ece9e2]"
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
                className={`rounded border px-1.5 py-0.5 text-[9.5px] font-medium transition-colors ${
                  dumpOpen || dumpBaseline
                    ? 'border-[#4eae80]/45 bg-[#4eae80]/14 text-[#7fd1a8]'
                    : 'border-[rgba(245,240,230,0.12)] bg-[#131311] text-[#b5b0a6] hover:text-[#ece9e2]'
                }`}
              >
                Dump
              </button>
              <button
                type="button"
                onClick={() => setCustomDropOpen((v) => !v)}
                title={isFr ? 'Ajouter un drop / vente manuel' : 'Log custom drop / sale'}
                className="rounded border border-[rgba(245,240,230,0.12)] bg-[#131311] p-0.5 text-[#b5b0a6] hover:text-[#ece9e2]"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {dumpOpen && (
        <div className="flex shrink-0 flex-col gap-2 rounded-lg border border-[#4eae80]/35 bg-[#1a1a18] px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Package className="h-3.5 w-3.5 text-[#7fd1a8]" />
              <span className="font-display text-[12px] font-semibold text-[#ece9e2]">
                {isFr ? 'Auto-Loot Dump Tab (Alva)' : 'Dump Tab Auto-Loot (Alva)'}
              </span>
              {dumpBaseline && (
                <span className="rounded border border-[#4eae80]/35 bg-[#4eae80]/12 px-1.5 py-0.5 font-mono-num text-[10px] text-[#7fd1a8]">
                  {dumpBaseline.name} ({dumpBaseline.league}) · {dumpBaseline.items.length}{' '}
                  {isFr ? 'objets (base)' : 'items (baseline)'}
                </span>
              )}
              {dumpLastDiff && (
                <span className="rounded border border-[#c99c5e]/40 bg-[#c99c5e]/14 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-[#eed49f]">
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
                  className="nx-select h-7 min-w-[150px] px-2 text-[11px]"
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
                  className="nx-btn h-7 px-2.5 text-[11px] disabled:opacity-45"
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
                  className="nx-btn-primary h-7 px-2.5 text-[11px] disabled:opacity-45"
                >
                  {isFr ? 'Diff → Div/h' : 'Diff → Div/h'}
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#938e85]">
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
                    className="nx-btn-primary h-7 px-2.5 text-[11px]"
                  >
                    {isFr ? 'Ouvrir Compte GGG' : 'Open GGG Account'}
                  </button>
                )}
              </div>
            )}
          </div>
          {dumpBaseline && dumpBaseline.league !== league && (
            <div className="text-[10.5px] text-[#ecc280]">
              {isFr
                ? `Attention : snapshot pris sur « ${dumpBaseline.league} » (ligue actuelle : « ${league} »). Clique sur « Nouveau départ » si tu as changé de ligue.`
                : `Note: baseline captured on "${dumpBaseline.league}" (current league: "${league}"). Click "Reset baseline" if you switched leagues.`}
            </div>
          )}
          {dumpLastDiff && !dumpLastDiff.alvaPricesLoaded && (
            <div className="text-[10.5px] text-[#ecc280]">
              {isFr
                ? 'Tarifs Alva pas encore chargés — seules les monnaies principales (Divine/Exalted/Chaos) ont été valorisées.'
                : 'Alva Exchange rates not loaded yet — only core currencies (Divine/Exalted/Chaos) were valued.'}
            </div>
          )}
          {dumpTruncated && (
            <div className="text-[10.5px] text-[#ecc280]">
              {isFr
                ? 'Onglet très rempli (> 600 objets) : certains objets au-delà de la limite de sécurité ont été ignorés.'
                : 'Very large stash tab (> 600 items): items past the safety cap were truncated.'}
            </div>
          )}
          {dumpError && (
            <div className="text-[11px] text-[#ecc280]">{dumpError}</div>
          )}
        </div>
      )}

      {customDropOpen && (
        <form
          onSubmit={handleSubmitCustomDrop}
          className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg border border-[#c99c5e]/35 bg-[#1a1a18] px-3.5 py-2.5"
        >
          <Coins className="h-3.5 w-3.5 text-[#c99c5e]" />
          <input
            type="text"
            value={customDropLabel}
            onChange={(e) => setCustomDropLabel(e.target.value)}
            placeholder={isFr ? 'Objet / drop (ex. Omen of Whittling)' : 'Item / drop (e.g. Omen of Whittling)'}
            className="nx-input h-7 min-w-[200px] flex-1 px-2.5 text-[11.5px]"
          />
          <input
            type="number"
            min="0.05"
            step="0.1"
            value={customDropAmount}
            onChange={(e) => setCustomDropAmount(e.target.value)}
            className="nx-input h-7 w-20 px-2 text-right font-mono-num text-[11.5px]"
          />
          <select
            value={customDropCurrency}
            onChange={(e) => setCustomDropCurrency(e.target.value as TradeCurrencyKind)}
            className="nx-select h-7 px-2 text-[11px]"
          >
            <option value="divine">Divine</option>
            <option value="exalted">Exalted</option>
            <option value="chaos">Chaos</option>
          </select>
          <button type="submit" className="nx-btn-primary h-7 px-3 text-[11px]">
            {isFr ? 'Ajouter' : 'Log drop'}
          </button>
        </form>
      )}

      {/* 3) Map Clear-Time Pace Chart */}
      {paceBars.length >= 2 && (
        <div className="shrink-0 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] px-4 py-3">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11.5px] font-medium text-[#b5b0a6]">
              <Flame className="h-3.5 w-3.5 text-[#c99c5e]" />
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
                  className={`rounded border px-1.5 py-0.5 font-mono-num text-[9.5px] font-semibold ${
                    recentFiveDeltaSec <= 0
                      ? 'border-[#4eae80]/40 bg-[#4eae80]/14 text-[#7fd1a8]'
                      : 'border-[#d69a47]/40 bg-[#d69a47]/14 text-[#ecc280]'
                  }`}
                >
                  5-map {formatDeltaSec(recentFiveDeltaSec)}
                </span>
              )}
              <span className="hidden text-[10px] text-[#747068] sm:inline">
                · {isFr ? 'Clic barre = voir la map' : 'Click bar to jump to run'}
              </span>
            </div>
            <div className="flex items-center gap-3 font-mono-num text-[10.5px] text-[#747068]">
              {hoveredBar ? (
                <span className="text-[#ece9e2]">
                  <strong className="font-sans">{hoveredBar.zoneName}</strong>
                  {hoveredBar.waystoneTier ? ` T${hoveredBar.waystoneTier}` : ''} ·{' '}
                  <strong className="text-[#7fd1a8]">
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
              const isSelectedBar = selectedRunId === bar.id;
              return (
                <button
                  key={bar.id}
                  type="button"
                  onMouseEnter={() => setHoveredBarId(bar.id)}
                  onMouseLeave={() => setHoveredBarId(null)}
                  onClick={() => handleDrillDownPaceBar(bar)}
                  title={`${bar.zoneName} · ${formatClockDuration(bar.activeDurationSec)}`}
                  className="group flex h-full flex-1 flex-col justify-end focus:outline-none"
                >
                  <div
                    className={`w-full rounded-t-[3px] transition-all ${barColor} ${
                      isSelectedBar ? 'ring-1 ring-[#eed49f] brightness-125' : ''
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

          <div
            ref={runsListRef}
            className="min-h-0 flex-1 divide-y divide-[rgba(245,240,230,0.045)] overflow-y-auto"
          >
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

                const isSelectedRun = selectedRunId === run.id;
                return (
                  <div
                    key={run.id}
                    data-run-id={run.id}
                    onClick={() => setSelectedRunId((cur) => (cur === run.id ? null : run.id))}
                    className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 transition-colors ${
                      isSelectedRun
                        ? 'bg-[#c99c5e]/14 ring-1 ring-inset ring-[#c99c5e]/45'
                        : isActive && gameRunning
                          ? 'bg-[#4eae80]/[0.07]'
                          : 'hover:bg-[rgba(245,240,230,0.025)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isActive && gameRunning && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#4eae80]/18 px-2 py-0.5 font-mono-num text-[9.5px] font-semibold text-[#7fd1a8]">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#4eae80]" />
                            {isFr ? 'En cours' : 'Live'}
                          </span>
                        )}
                        {isActive && !gameRunning && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[rgba(245,240,230,0.06)] px-2 py-0.5 font-mono-num text-[9.5px] font-medium text-[#938e85]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#747068]" />
                            {isFr ? 'En veille' : 'Paused'}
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
                          isActive && gameRunning
                            ? 'text-[#7fd1a8]'
                            : isActive
                              ? 'text-[#938e85]'
                              : 'text-[#ece9e2]'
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
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5 font-mono-num text-[10.5px]">
                            {w.tradeItem && (
                              <span className="rounded-md border border-[rgba(245,240,230,0.1)] bg-[#131311] px-2 py-0.5 text-[#ece9e2]">
                                {w.tradeItem}
                              </span>
                            )}
                            {w.tradePrice && (
                              <span className="rounded-md border border-[#c99c5e]/40 bg-[#c99c5e]/14 px-2 py-0.5 font-semibold text-[#eed49f]">
                                {w.tradePrice}
                                {converted &&
                                  w.tradeCurrency !== 'divine' &&
                                  converted.divine >= 0.05 && (
                                    <span className="ml-1 font-normal text-[#c99c5e]">
                                      (≈{converted.divine.toFixed(2)}D)
                                    </span>
                                  )}
                              </span>
                            )}
                            {w.stashTab && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-[#6b9bc3]/35 bg-[#6b9bc3]/12 px-2 py-0.5 text-[10px] text-[#9bc4e6]">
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
                              className={`shrink-0 rounded-md border px-2 py-0.5 font-mono-num text-[10px] font-semibold transition-colors ${
                                isConfirmedSale
                                  ? 'border-[#4eae80]/50 bg-[#4eae80]/18 text-[#7fd1a8]'
                                  : 'border-[rgba(245,240,230,0.12)] bg-[#131311] text-[#b5b0a6] hover:border-[#4eae80]/45 hover:text-[#7fd1a8]'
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
            ) : rightTab === 'ledger' ? (
              profit.confirmedSalesCount + profit.dropsCount === 0 ? (
                <div className="space-y-2 p-6 text-center text-[#938e85]">
                  <p>
                    {isFr
                      ? 'Aucune vente confirmée ni drop enregistré sur cette session.'
                      : 'No confirmed sales or drops logged in this session yet.'}
                  </p>
                  <p className="text-[11px] text-[#747068]">
                    {isFr
                      ? 'Clique sur « + Vendu » sur un whisper entrant ou utilise +1D / +10E ci-dessus.'
                      : 'Click "+ Sold" on any incoming trade whisper or use +1D / +10E above.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[rgba(245,240,230,0.045)]">
                  <div className="flex items-center justify-between bg-[#161614] px-4 py-2 font-mono-num text-[10.5px] text-[#938e85]">
                    <span>
                      {isFr ? 'Ventes' : 'Sales'}:{' '}
                      <strong className="text-[#eed49f]">{profit.salesDivine.toFixed(2)}D</strong> ·{' '}
                      Drops:{' '}
                      <strong className="text-[#7fd1a8]">{profit.dropsDivine.toFixed(2)}D</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => clearSessionLedger()}
                      className="text-[10px] text-[#938e85] hover:text-[#f0a5a5]"
                    >
                      {isFr ? 'Vider' : 'Clear'}
                    </button>
                  </div>
                  {profit.entries.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-2 px-4 py-2.5 text-[11.5px]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono-num text-[9px] font-semibold ${
                            entry.kind === 'sale'
                              ? 'bg-[#c99c5e]/16 text-[#eed49f]'
                              : 'bg-[#4eae80]/16 text-[#7fd1a8]'
                          }`}
                        >
                          {entry.kind === 'sale' ? 'SALE' : 'DROP'}
                        </span>
                        <span className="truncate font-medium text-[#ece9e2]">{entry.label}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 font-mono-num text-[11px]">
                        <span className="font-semibold text-[#eed49f]">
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
                          className="rounded p-0.5 text-[#747068] hover:text-[#f0a5a5]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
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
    </SessionClockProvider>
  );
};
