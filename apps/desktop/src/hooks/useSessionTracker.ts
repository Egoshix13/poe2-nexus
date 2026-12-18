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

  const knownSizeRef = useRef<number | null>(null);
  const knownModRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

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
    }).then((fn) => {
      if (!active) fn();
      else unsub = fn;
    });

    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, []);

  // Reset metadata cache whenever user changes custom Client.txt path
  useEffect(() => {
    knownSizeRef.current = null;
    knownModRef.current = null;
  }, [clientLogPath]);

  const pollLog = useCallback(
    async (force: boolean) => {
      if (!enabled || inFlightRef.current) return;
      inFlightRef.current = true;
      if (force) setLoading(true);
      try {
        const res = await readClientLogTailIfChanged(
          clientLogPath,
          force ? null : knownSizeRef.current,
          force ? null : knownModRef.current
        );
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
        inFlightRef.current = false;
        if (force) setLoading(false);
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
        setTickNowMs(Date.now());
        void pollLog(false);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [enabled, autoPoll, pollIntervalMs, pollLog]);

  // Smooth 1-second local clock tick (never re-parses the full log text, pauses when window hidden!)
  useEffect(() => {
    if (!enabled) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setTickNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [enabled]);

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
