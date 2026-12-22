import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  computeLiveZoneElapsedSec,
  parseClientLogLines,
  type ClientSessionScope,
  type ClientSessionSummary,
} from '@poe2-nexus/shared';
import {
  getPoe2GameStatus,
  loadSessionState,
  readClientLogTailIfChanged,
  saveSessionState,
  subscribeClientLogLines,
  subscribeTauriEvent,
  type Poe2GameStatusPayload,
  type SessionTrackerPrefs,
} from '../lib/bridge';
import { useWindowVisible } from './useWindowVisible';

const MAX_TAIL_CHARS = 1_500_000;
const FALLBACK_POLL_WHEN_STREAMING_MS = 10_000;
const EMPTY_SUMMARY = parseClientLogLines('', { nowMs: 0, scope: 'current' });

interface UseSessionTrackerOptions {
  clientLogPath: string;
  enabled?: boolean;
  pollIntervalMs?: number;
  /** Set to false when a child clock component handles the 1s tick to avoid re-rendering heavy views every second. */
  enableTick?: boolean;
}

interface UseSessionTrackerResult {
  summary: ClientSessionSummary;
  liveZoneSec: number;
  liveSessionSec: number;
  effectiveNowMs: number;
  gameRunning: boolean;
  gameStatusReady: boolean;
  awaitingFreshLog: boolean;
  gameClosedAt: string | null;
  logFound: boolean;
  logPathUsed: string;
  logSizeBytes: number;
  loading: boolean;
  autoPoll: boolean;
  setAutoPoll: (next: boolean) => void;
  prefs: SessionTrackerPrefs;
  setScope: (scope: ClientSessionScope) => Promise<void>;
  resetSession: () => Promise<void>;
  clearReset: () => Promise<void>;
  refreshNow: () => Promise<void>;
}

function trimTailToCap(text: string): string {
  if (text.length <= MAX_TAIL_CHARS) return text;
  const sliced = text.slice(text.length - MAX_TAIL_CHARS);
  const firstNl = sliced.indexOf('\n');
  return firstNl >= 0 ? sliced.slice(firstNl + 1) : sliced;
}

export function useSessionTracker({
  clientLogPath,
  enabled = true,
  pollIntervalMs = 2000,
  enableTick = true,
}: UseSessionTrackerOptions): UseSessionTrackerResult {
  const [logFound, setLogFound] = useState(false);
  const [logPathUsed, setLogPathUsed] = useState('');
  const [logSizeBytes, setLogSizeBytes] = useState(0);
  const [rawTail, setRawTail] = useState('');
  const [parsedAtMs, setParsedAtMs] = useState(() => Date.now());
  const [tickNowMs, setTickNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [autoPoll, setAutoPoll] = useState(true);
  // Start conservatively as false until initial status resolves (eliminates optimistic live flash when PoE2 is closed)
  const [gameRunning, setGameRunning] = useState(false);
  const [gameStatusReady, setGameStatusReady] = useState(false);
  const [gameClosedAt, setGameClosedAt] = useState<string | null>(null);
  // Hold clocks frozen after closed -> running relaunch until Client.txt flushes a fresh line (prevents +N hour jump!)
  const [awaitingFreshLog, setAwaitingFreshLog] = useState(false);
  const [relaunchHoldAtMs, setRelaunchHoldAtMs] = useState<number | null>(null);
  const [streamActive, setStreamActive] = useState(false);
  const [prefs, setPrefs] = useState<SessionTrackerPrefs>({
    resetAtIso: null,
    scope: 'current',
  });

  const windowVisible = useWindowVisible();
  const windowVisibleRef = useRef(windowVisible);
  windowVisibleRef.current = windowVisible;
  const mountedRef = useRef(true);
  const knownSizeRef = useRef<number | null>(null);
  const knownModRef = useRef<string | null>(null);
  const inFlightSeqRef = useRef<number | null>(null);
  const pollSeqRef = useRef(0);
  const prevGameRunningRef = useRef<boolean | null>(null);
  const lastGameSeqRef = useRef(-1);
  const gameRunningRef = useRef(gameRunning);
  gameRunningRef.current = gameRunning;
  const awaitingFreshLogRef = useRef(awaitingFreshLog);
  awaitingFreshLogRef.current = awaitingFreshLog;
  const relaunchTailSigRef = useRef<{ size: number; tailLen: number; atMs: number } | null>(null);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const logPathUsedRef = useRef(logPathUsed);
  logPathUsedRef.current = logPathUsed;
  const lastLogTimestampRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Load persisted session reset / scope preferences & listen for cross-window updates (only when enabled)
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void loadSessionState()
      .then((loaded) => {
        if (active) setPrefs(loaded);
      })
      .catch(() => {});

    let unsub: (() => void) | null = null;
    void subscribeTauriEvent<SessionTrackerPrefs>('nexus://session-state-updated', (next) => {
      if (!active || !next) return;
      setPrefs({
        resetAtIso: typeof next.resetAtIso === 'string' ? next.resetAtIso : null,
        scope: next.scope === 'all' ? 'all' : 'current',
      });
    })
      .then((fn) => {
        if (!active) fn();
        else unsub = fn;
      })
      .catch(() => {});

    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [enabled]);

  // Reset metadata cache & invalidate any in-flight poll whenever custom Client.txt path changes or disabled
  useEffect(() => {
    pollSeqRef.current += 1;
    inFlightSeqRef.current = null;
    knownSizeRef.current = null;
    knownModRef.current = null;
    setLoading(false);
    setStreamActive(false);
  }, [clientLogPath, enabled]);

  const pollLog = useCallback(
    async (force: boolean, silent = false) => {
      if (!enabled) return;
      // Never drop a forced reload (path change / manual refresh / final close flush); only coalesce routine background polls
      if (!force && inFlightSeqRef.current !== null) return;
      const seq = ++pollSeqRef.current;
      inFlightSeqRef.current = seq;
      if (force && !silent && mountedRef.current) setLoading(true);
      try {
        const res = await readClientLogTailIfChanged(
          clientLogPath,
          force ? null : knownSizeRef.current,
          force ? null : knownModRef.current
        );
        if (!mountedRef.current || seq !== pollSeqRef.current) return;
        setLogFound(res.found);
        setLogPathUsed(res.path);
        setLogSizeBytes(res.sizeBytes);

        if (!res.found) {
          knownSizeRef.current = null;
          knownModRef.current = null;
          setRawTail('');
          if (gameRunningRef.current) {
            const now = Date.now();
            setParsedAtMs(now);
            setTickNowMs(now);
          }
        } else if (res.changed !== false) {
          const prevSize = knownSizeRef.current;
          knownSizeRef.current = res.sizeBytes;
          knownModRef.current = res.modifiedAt ?? null;
          setRawTail(res.tailText);
          // Only advance parsedAtMs/tickNowMs to Date.now() if PoE2 is running (never clobber closedAt on close flush!)
          if (gameRunningRef.current) {
            const now = Date.now();
            // Release relaunch offline-gap hold as soon as Client.txt actually grows/changes after relaunch
            const sig = relaunchTailSigRef.current;
            if (
              awaitingFreshLogRef.current &&
              sig &&
              (res.sizeBytes !== sig.size || res.tailText.length !== sig.tailLen)
            ) {
              relaunchTailSigRef.current = null;
              setAwaitingFreshLog(false);
              setRelaunchHoldAtMs(null);
            } else if (awaitingFreshLogRef.current && prevSize !== null && res.sizeBytes > prevSize) {
              relaunchTailSigRef.current = null;
              setAwaitingFreshLog(false);
              setRelaunchHoldAtMs(null);
            }
            setParsedAtMs(now);
            setTickNowMs(now);
          }
        }
      } catch {
        // Keep last valid state on transient file lock
      } finally {
        if (inFlightSeqRef.current === seq) {
          inFlightSeqRef.current = null;
        }
        if (seq === pollSeqRef.current && force && !silent && mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [clientLogPath, enabled]
  );

  const pollLogRef = useRef(pollLog);
  pollLogRef.current = pollLog;
  const rawTailLenRef = useRef(0);
  rawTailLenRef.current = rawTail.length;
  const effectiveNowRef = useRef(Date.now());

  // Track live PoE2 window presence ONLY when enabled (subscribe BEFORE initial query to prevent missing transition events)
  useEffect(() => {
    if (!enabled) {
      setGameStatusReady(false);
      return;
    }
    let active = true;
    let unsub: (() => void) | null = null;

    const applyStatus = (
      nextRunning: boolean,
      nextClosedAt: string | null,
      seq: number,
      fromEvent: boolean
    ) => {
      if (!active) return;
      // Drop out-of-order status events using monotonic seq from Contract A
      if (seq > 0) {
        if (seq < lastGameSeqRef.current) return;
        if (seq === lastGameSeqRef.current && !fromEvent) return;
        lastGameSeqRef.current = seq;
      }

      const prev = prevGameRunningRef.current;
      prevGameRunningRef.current = nextRunning;
      gameRunningRef.current = nextRunning;
      setGameRunning(nextRunning);
      setGameStatusReady(true);
      setGameClosedAt(nextRunning ? null : nextClosedAt);

      if (!nextRunning) {
        relaunchTailSigRef.current = null;
        awaitingFreshLogRef.current = false;
        setAwaitingFreshLog(false);
        setRelaunchHoldAtMs(null);
        if (nextClosedAt) {
          const closedMs = Date.parse(nextClosedAt);
          if (Number.isFinite(closedMs)) {
            setTickNowMs(closedMs);
            setParsedAtMs(closedMs);
          }
        }
        // Genuine running -> closed transition: force ONE silent final read (never dropped by inFlightRef!)
        if (fromEvent && prev === true) {
          void pollLogRef.current(true, true);
        }
      } else if (fromEvent && prev === false) {
        // Genuine closed -> running relaunch: hold frozen timestamp until Client.txt actually writes a fresh line
        const holdMs = effectiveNowRef.current;
        relaunchTailSigRef.current = {
          size: knownSizeRef.current ?? -1,
          tailLen: rawTailLenRef.current,
          atMs: Date.now(),
        };
        awaitingFreshLogRef.current = true;
        setAwaitingFreshLog(true);
        setRelaunchHoldAtMs(holdMs);

        // Only re-anchor resetAtIso in `current` scope when it was clicked offline (after last parsed log event)
        const curPrefs = prefsRef.current;
        if (curPrefs.scope === 'current' && curPrefs.resetAtIso) {
          const resetMs = Date.parse(curPrefs.resetAtIso);
          const lastLogMs = lastLogTimestampRef.current
            ? Date.parse(lastLogTimestampRef.current)
            : NaN;
          const isOfflineReset = !Number.isFinite(lastLogMs) || resetMs > lastLogMs;
          if (Number.isFinite(resetMs) && isOfflineReset && Date.now() - resetMs > 5000) {
            const refreshed: SessionTrackerPrefs = {
              ...curPrefs,
              resetAtIso: new Date().toISOString(),
            };
            prefsRef.current = refreshed;
            setPrefs(refreshed);
            void saveSessionState(refreshed).catch(() => {});
          }
        }

        void pollLogRef.current(true, true);
      } else if (prev === null && nextRunning) {
        const now = Date.now();
        setTickNowMs(now);
        setParsedAtMs(now);
      }
    };

    void (async () => {
      try {
        const fn = await subscribeTauriEvent<Poe2GameStatusPayload>(
          'nexus://poe2-game-status',
          (payload) => {
            if (!active || !payload || typeof payload.running !== 'boolean') return;
            applyStatus(
              payload.running,
              typeof payload.closedAt === 'string' ? payload.closedAt : null,
              typeof payload.seq === 'number' && Number.isFinite(payload.seq) ? payload.seq : 0,
              true
            );
          }
        );
        if (!active) {
          fn();
          return;
        }
        unsub = fn;
      } catch {
        // Browser preview fallback
      }

      try {
        const status = await getPoe2GameStatus();
        if (!active) return;
        applyStatus(status.running, status.closedAt ?? null, status.seq ?? 0, false);
      } catch {
        if (active) setGameStatusReady(true);
      }
    })();

    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [enabled]);

  // Initial read when enabled or path changes
  useEffect(() => {
    if (!enabled) return;
    void pollLog(true);
  }, [enabled, pollLog]);

  // Real-time incremental delta push from Rust (`nexus://client-log-lines`, <100ms latency)
  useEffect(() => {
    if (!enabled || !autoPoll || !gameStatusReady || !gameRunning) {
      setStreamActive(false);
      return;
    }
    let active = true;
    let unsub: (() => void) | null = null;

    void subscribeClientLogLines((payload) => {
      if (!active || !payload) return;
      const normalizeWinPath = (p: string) => p.trim().replace(/\\/g, '/').toLowerCase();
      const expectedOverride = normalizeWinPath(clientLogPath);
      if (
        expectedOverride &&
        payload.path &&
        normalizeWinPath(payload.path) !== expectedOverride
      ) {
        return;
      }
      setStreamActive(true);
      setLogFound(true);
      if (payload.path) setLogPathUsed(payload.path);
      if (typeof payload.sizeBytes === 'number' && Number.isFinite(payload.sizeBytes)) {
        setLogSizeBytes(payload.sizeBytes);
        knownSizeRef.current = payload.sizeBytes;
      }
      if (payload.reset) {
        relaunchTailSigRef.current = null;
        setAwaitingFreshLog(false);
        setRelaunchHoldAtMs(null);
        void pollLogRef.current(true, true);
        return;
      }
      if (Array.isArray(payload.lines) && payload.lines.length > 0) {
        const chunk = payload.lines.join('\n');
        setRawTail((prev) => trimTailToCap(prev ? `${prev}\n${chunk}` : chunk));
        const now = Date.now();
        if (awaitingFreshLogRef.current) {
          relaunchTailSigRef.current = null;
          setAwaitingFreshLog(false);
          setRelaunchHoldAtMs(null);
        }
        setParsedAtMs(now);
        setTickNowMs(now);
      }
    })
      .then((fn) => {
        if (!active) fn();
        else unsub = fn;
      })
      .catch(() => {});

    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [enabled, autoPoll, gameStatusReady, gameRunning, clientLogPath]);

  // Fast metadata-gated polling loop (backs off to 10s heartbeat when delta stream is active; 0 IPC when closed or hidden)
  useEffect(() => {
    if (!enabled || !autoPoll || !gameStatusReady || !gameRunning || !windowVisible) return;
    if (enableTick && !awaitingFreshLogRef.current) setTickNowMs(Date.now());
    void pollLog(false);
    const effectivePollMs = streamActive
      ? Math.max(FALLBACK_POLL_WHEN_STREAMING_MS, pollIntervalMs)
      : Math.max(1000, pollIntervalMs);
    const id = window.setInterval(() => {
      if (!windowVisibleRef.current) return;
      void pollLog(false);
    }, effectivePollMs);
    return () => {
      window.clearInterval(id);
    };
  }, [enabled, autoPoll, gameStatusReady, gameRunning, windowVisible, streamActive, pollIntervalMs, enableTick, pollLog]);

  // Smooth 1-second local clock tick (pauses when PoE2 is closed, awaiting relaunch flush, or window hidden)
  useEffect(() => {
    if (!enabled || !enableTick || !gameStatusReady || !gameRunning || awaitingFreshLog || !windowVisible) return;
    setTickNowMs(Date.now());
    const id = window.setInterval(() => {
      if (!windowVisibleRef.current) return;
      setTickNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [enabled, enableTick, gameStatusReady, gameRunning, awaitingFreshLog, windowVisible]);

  const closedAtMs = useMemo(() => {
    if (!gameClosedAt) return null;
    const ms = Date.parse(gameClosedAt);
    return Number.isFinite(ms) ? ms : null;
  }, [gameClosedAt]);

  const clocksFrozen = !gameRunning || !gameStatusReady || awaitingFreshLog;
  const frozenAnchorMs = awaitingFreshLog ? relaunchHoldAtMs : closedAtMs;
  const freezeAtLastLog = clocksFrozen && frozenAnchorMs === null;
  const parseNowMs = clocksFrozen ? (frozenAnchorMs ?? parsedAtMs) : parsedAtMs;

  const summary = useMemo(() => {
    if (!enabled) return EMPTY_SUMMARY;
    return parseClientLogLines(rawTail, {
      nowMs: parseNowMs,
      scope: prefs.scope,
      sessionResetAtIso: prefs.resetAtIso,
      freezeAtLastLog,
    });
  }, [enabled, rawTail, parseNowMs, prefs.scope, prefs.resetAtIso, freezeAtLastLog]);

  const effectiveNowMs = useMemo(() => {
    if (!clocksFrozen) {
      return enableTick ? tickNowMs : Math.max(tickNowMs, parsedAtMs);
    }
    if (frozenAnchorMs !== null) {
      // Never inflate beyond lastLogTimestamp if game opened & closed without logging any lines
      if (summary.lastLogTimestamp) {
        const lastMs = Date.parse(summary.lastLogTimestamp);
        if (Number.isFinite(lastMs) && frozenAnchorMs - lastMs > 30 * 60 * 1000) {
          return lastMs;
        }
      }
      return frozenAnchorMs;
    }
    if (summary.lastLogTimestamp) {
      const lastMs = Date.parse(summary.lastLogTimestamp);
      if (Number.isFinite(lastMs)) return lastMs;
    }
    return parsedAtMs;
  }, [clocksFrozen, enableTick, tickNowMs, parsedAtMs, frozenAnchorMs, summary.lastLogTimestamp]);

  effectiveNowRef.current = effectiveNowMs;
  lastLogTimestampRef.current = summary.lastLogTimestamp ?? null;

  const liveZoneSec = useMemo(
    () => computeLiveZoneElapsedSec(summary, effectiveNowMs),
    [summary, effectiveNowMs]
  );

  const liveSessionSec = useMemo(() => {
    if (!summary.sessionStartedAt) return 0;
    const startMs = new Date(summary.sessionStartedAt).getTime();
    if (Number.isNaN(startMs)) return 0;
    const refMs =
      summary.isAfk && summary.afkStartedAt
        ? Math.max(startMs, Date.parse(summary.afkStartedAt) || effectiveNowMs)
        : effectiveNowMs;
    return Math.max(0, Math.floor((refMs - startMs) / 1000));
  }, [summary.sessionStartedAt, summary.isAfk, summary.afkStartedAt, effectiveNowMs]);

  const setScope = useCallback(async (scope: ClientSessionScope) => {
    const next: SessionTrackerPrefs = { ...prefsRef.current, scope };
    setPrefs(next);
    await saveSessionState(next).catch(() => {});
  }, []);

  const resetSession = useCallback(async () => {
    const next: SessionTrackerPrefs = {
      resetAtIso: new Date().toISOString(),
      scope: 'current',
    };
    setPrefs(next);
    await saveSessionState(next).catch(() => {});
  }, []);

  const clearReset = useCallback(async () => {
    const next: SessionTrackerPrefs = {
      ...prefsRef.current,
      resetAtIso: null,
    };
    setPrefs(next);
    await saveSessionState(next).catch(() => {});
  }, []);

  const refreshNow = useCallback(async () => {
    await pollLog(true);
  }, [pollLog]);

  return {
    summary,
    liveZoneSec,
    liveSessionSec,
    effectiveNowMs,
    gameRunning,
    gameStatusReady,
    awaitingFreshLog,
    gameClosedAt,
    logFound,
    logPathUsed,
    logSizeBytes,
    loading,
    autoPoll,
    setAutoPoll,
    prefs,
    setScope,
    resetSession,
    clearReset,
    refreshNow,
  };
}
