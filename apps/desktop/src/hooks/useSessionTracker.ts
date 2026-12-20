import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  computeLiveZoneElapsedSec,
  parseClientLogLines,
  type ClientSessionScope,
  type ClientSessionSummary,
} from '@poe2-nexus/shared';
import {
  loadSessionState,
  readClientLogTailIfChanged,
  saveSessionState,
  subscribeTauriEvent,
  type SessionTrackerPrefs,
} from '../lib/bridge';

export interface UseSessionTrackerOptions {
  clientLogPath: string;
  enabled?: boolean;
  pollIntervalMs?: number;
  /** Set to false when a child clock component handles the 1s tick to avoid re-rendering heavy views every second. */
  enableTick?: boolean;
}

export interface UseSessionTrackerResult {
  summary: ClientSessionSummary;
  liveZoneSec: number;
  liveSessionSec: number;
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
  const [prefs, setPrefs] = useState<SessionTrackerPrefs>({
    resetAtIso: null,
    scope: 'current',
  });

  const mountedRef = useRef(true);
  const knownSizeRef = useRef<number | null>(null);
  const knownModRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);
  const pollSeqRef = useRef(0);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Load persisted session reset / scope preferences & listen for cross-window updates
  useEffect(() => {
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
  }, []);

  // Reset metadata cache & invalidate any in-flight poll whenever user changes custom Client.txt path
  useEffect(() => {
    pollSeqRef.current += 1;
    knownSizeRef.current = null;
    knownModRef.current = null;
  }, [clientLogPath]);

  const pollLog = useCallback(
    async (force: boolean) => {
      if (!enabled) return;
      // Never drop a forced reload (e.g. path change / manual refresh); only coalesce routine background polls
      if (!force && inFlightRef.current) return;
      const seq = ++pollSeqRef.current;
      inFlightRef.current = true;
      if (force && mountedRef.current) setLoading(true);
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
          setParsedAtMs(Date.now());
        } else if (res.changed !== false) {
          knownSizeRef.current = res.sizeBytes;
          knownModRef.current = res.modifiedAt ?? null;
          setRawTail(res.tailText);
          setParsedAtMs(Date.now());
        }
      } catch {
        // Keep last valid state on transient file lock
      } finally {
        if (seq === pollSeqRef.current) {
          inFlightRef.current = false;
          if (force && mountedRef.current) setLoading(false);
        }
      }
    },
    [clientLogPath, enabled]
  );

  // Initial read when enabled or path changes
  useEffect(() => {
    if (!enabled) return;
    void pollLog(true);
  }, [enabled, pollLog]);

  // Fast metadata-gated polling loop (zero file reads when Client.txt is unchanged or window hidden)
  useEffect(() => {
    if (!enabled || !autoPoll) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      void pollLog(false);
    }, Math.max(1000, pollIntervalMs));
    const onVis = () => {
      if (!document.hidden) {
        if (enableTick) setTickNowMs(Date.now());
        void pollLog(false);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [enabled, autoPoll, pollIntervalMs, enableTick, pollLog]);

  // Smooth 1-second local clock tick (never re-parses the full log text, pauses when window hidden!)
  useEffect(() => {
    if (!enabled || !enableTick) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setTickNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [enabled, enableTick]);

  const summary = useMemo(
    () =>
      parseClientLogLines(rawTail, {
        nowMs: parsedAtMs,
        scope: prefs.scope,
        sessionResetAtIso: prefs.resetAtIso,
      }),
    [rawTail, parsedAtMs, prefs.scope, prefs.resetAtIso]
  );

  const liveZoneSec = useMemo(
    () => computeLiveZoneElapsedSec(summary, tickNowMs),
    [summary, tickNowMs]
  );

  const liveSessionSec = useMemo(() => {
    if (!summary.sessionStartedAt) return 0;
    const startMs = new Date(summary.sessionStartedAt).getTime();
    if (Number.isNaN(startMs)) return 0;
    return Math.max(0, Math.floor((tickNowMs - startMs) / 1000));
  }, [summary.sessionStartedAt, tickNowMs]);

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
