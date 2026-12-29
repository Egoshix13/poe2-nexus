const LS_SESSION_ARCHIVE = 'poe2nexus:session_archive_v1';
const SESSION_ARCHIVE_EVENT = 'nexus:session-archive-changed';
export const MAX_ARCHIVED_SESSIONS = 50;

export const SESSION_STRATEGIES = [
  'General',
  'Breach',
  'Delirium',
  'Ritual',
  'Expedition',
  'Boss Rush',
  'Citadel',
] as const;

export type SessionStrategy = (typeof SESSION_STRATEGIES)[number];

const STRATEGY_SET: ReadonlySet<string> = new Set(SESSION_STRATEGIES);

export interface ArchivedSessionDrop {
  label: string;
  valueDivine: number;
}

export interface ArchivedSession {
  id: string;
  archivedAt: string;
  league: string;
  character: string;
  strategy: SessionStrategy;
  durationSec: number;
  mapsRun: number;
  bossesRun: number;
  deaths: number;
  avgMapDurationSec: number;
  hideoutRatioPct: number;
  totalDivine: number;
  divPerHour: number;
  exaltedPerMap: number;
  topDrops: Array<{ label: string; valueDivine: number }>;
}

export interface StrategyArchiveSummary {
  strategy: SessionStrategy;
  count: number;
  mapsRun: number;
  totalDivine: number;
  avgDivPerHour: number;
}

export interface SessionArchiveStats {
  totalSessions: number;
  totalDivine: number;
  avgDivPerHour: number;
  totalMaps: number;
  totalBosses: number;
  bestDivPerHour: number;
  byStrategy: StrategyArchiveSummary[];
}

function finiteNonNeg(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

export function sanitizeSessionStrategy(raw: unknown): SessionStrategy {
  if (typeof raw === 'string' && STRATEGY_SET.has(raw)) {
    return raw as SessionStrategy;
  }
  return 'General';
}

function sanitizeTopDrops(raw: unknown): ArchivedSessionDrop[] {
  if (!Array.isArray(raw)) return [];
  const out: ArchivedSessionDrop[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Partial<ArchivedSessionDrop>;
    if (typeof d.label !== 'string') continue;
    const label = d.label.trim().slice(0, 80);
    if (!label) continue;
    const valueDivine = Number(finiteNonNeg(d.valueDivine).toFixed(2));
    out.push({ label, valueDivine });
    if (out.length >= 5) break;
  }
  return out;
}

function sanitizeArchivedSession(raw: unknown): ArchivedSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<ArchivedSession>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (typeof r.archivedAt !== 'string' || !r.archivedAt.trim()) return null;
  const parsedTs = Date.parse(r.archivedAt);
  if (!Number.isFinite(parsedTs)) return null;

  return {
    id: r.id.trim().slice(0, 80),
    archivedAt: new Date(parsedTs).toISOString(),
    league:
      typeof r.league === 'string' && r.league.trim()
        ? r.league.trim().slice(0, 80)
        : 'Conquerors of Wraeclast',
    character: typeof r.character === 'string' ? r.character.trim().slice(0, 80) : '',
    strategy: sanitizeSessionStrategy(r.strategy),
    durationSec: Math.round(finiteNonNeg(r.durationSec)),
    mapsRun: Math.round(finiteNonNeg(r.mapsRun)),
    bossesRun: Math.round(finiteNonNeg(r.bossesRun)),
    deaths: Math.round(finiteNonNeg(r.deaths)),
    avgMapDurationSec: Math.round(finiteNonNeg(r.avgMapDurationSec)),
    hideoutRatioPct: Math.min(100, Math.round(finiteNonNeg(r.hideoutRatioPct))),
    totalDivine: Number(finiteNonNeg(r.totalDivine).toFixed(2)),
    divPerHour: Number(finiteNonNeg(r.divPerHour).toFixed(2)),
    exaltedPerMap: Number(finiteNonNeg(r.exaltedPerMap).toFixed(1)),
    topDrops: sanitizeTopDrops(r.topDrops),
  };
}

function sanitizeArchiveList(raw: unknown): ArchivedSession[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ArchivedSession[] = [];
  for (const item of raw) {
    const clean = sanitizeArchivedSession(item);
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    out.push(clean);
    if (out.length >= MAX_ARCHIVED_SESSIONS) break;
  }
  return out;
}

export function loadSessionArchive(): ArchivedSession[] {
  try {
    const raw = localStorage.getItem(LS_SESSION_ARCHIVE);
    if (!raw) return [];
    return sanitizeArchiveList(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveSessionArchive(sessions: readonly ArchivedSession[]): ArchivedSession[] {
  const clean = sanitizeArchiveList(sessions);
  try {
    localStorage.setItem(LS_SESSION_ARCHIVE, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
  try {
    window.dispatchEvent(new CustomEvent(SESSION_ARCHIVE_EVENT, { detail: clean }));
  } catch {
    // ignore
  }
  return clean;
}

export function archiveSessionSnapshot(
  input: Omit<ArchivedSession, 'id' | 'archivedAt'> & { id?: string; archivedAt?: string }
): ArchivedSession[] {
  const now = Date.now();
  const entry: ArchivedSession = {
    ...input,
    id: input.id?.trim() || `sess:${now}:${Math.random().toString(36).slice(2, 6)}`,
    archivedAt: input.archivedAt?.trim() || new Date(now).toISOString(),
  };
  const current = loadSessionArchive();
  return saveSessionArchive([entry, ...current]);
}

export function updateArchivedSessionStrategy(
  id: string,
  strategy: SessionStrategy
): ArchivedSession[] {
  const safeStrategy = sanitizeSessionStrategy(strategy);
  const current = loadSessionArchive();
  let changed = false;
  const next = current.map((s) => {
    if (s.id !== id) return s;
    if (s.strategy === safeStrategy) return s;
    changed = true;
    return { ...s, strategy: safeStrategy };
  });
  return changed ? saveSessionArchive(next) : current;
}

export function removeArchivedSession(id: string): ArchivedSession[] {
  const current = loadSessionArchive();
  const next = current.filter((s) => s.id !== id);
  return next.length === current.length ? current : saveSessionArchive(next);
}

export function clearSessionArchive(): ArchivedSession[] {
  return saveSessionArchive([]);
}

export function subscribeSessionArchive(
  handler: (sessions: ArchivedSession[]) => void
): () => void {
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<ArchivedSession[]>).detail;
    handler(Array.isArray(detail) ? sanitizeArchiveList(detail) : loadSessionArchive());
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === LS_SESSION_ARCHIVE) {
      handler(loadSessionArchive());
    }
  };
  window.addEventListener(SESSION_ARCHIVE_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SESSION_ARCHIVE_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

export function formatStrategyLabel(strategy: SessionStrategy, isFr: boolean): string {
  if (isFr && strategy === 'General') return 'Général';
  return strategy;
}

export function computeSessionArchiveStats(
  sessions: readonly ArchivedSession[]
): SessionArchiveStats {
  let totalDivine = 0;
  let totalMaps = 0;
  let totalBosses = 0;
  let bestDivPerHour = 0;
  let ratedCount = 0;
  let ratedDivPerHourSum = 0;

  const grouped = new Map<
    SessionStrategy,
    { count: number; mapsRun: number; totalDivine: number; ratedCount: number; divPerHourSum: number }
  >();

  for (const s of sessions) {
    totalDivine += s.totalDivine;
    totalMaps += s.mapsRun;
    totalBosses += s.bossesRun;
    if (s.divPerHour > bestDivPerHour) bestDivPerHour = s.divPerHour;

    const countsForRate = s.durationSec >= 60 || s.divPerHour > 0;
    if (countsForRate) {
      ratedCount++;
      ratedDivPerHourSum += s.divPerHour;
    }

    const bucket = grouped.get(s.strategy);
    if (bucket) {
      bucket.count++;
      bucket.mapsRun += s.mapsRun;
      bucket.totalDivine += s.totalDivine;
      if (countsForRate) {
        bucket.ratedCount++;
        bucket.divPerHourSum += s.divPerHour;
      }
    } else {
      grouped.set(s.strategy, {
        count: 1,
        mapsRun: s.mapsRun,
        totalDivine: s.totalDivine,
        ratedCount: countsForRate ? 1 : 0,
        divPerHourSum: countsForRate ? s.divPerHour : 0,
      });
    }
  }

  const byStrategy: StrategyArchiveSummary[] = Array.from(grouped.entries())
    .map(([strategy, b]) => ({
      strategy,
      count: b.count,
      mapsRun: b.mapsRun,
      totalDivine: Number(b.totalDivine.toFixed(2)),
      avgDivPerHour: b.ratedCount > 0 ? Number((b.divPerHourSum / b.ratedCount).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.avgDivPerHour - a.avgDivPerHour || b.count - a.count);

  return {
    totalSessions: sessions.length,
    totalDivine: Number(totalDivine.toFixed(2)),
    avgDivPerHour: ratedCount > 0 ? Number((ratedDivPerHourSum / ratedCount).toFixed(2)) : 0,
    totalMaps,
    totalBosses,
    bestDivPerHour: Number(bestDivPerHour.toFixed(2)),
    byStrategy,
  };
}
