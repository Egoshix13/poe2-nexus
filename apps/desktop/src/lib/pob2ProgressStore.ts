const LS_POB2_PROGRESS = 'poe2nexus:pob2_progress_v1';
const PROGRESS_EVENT = 'nexus:pob2-progress-changed';
const MAX_SNAPSHOTS_PER_BUILD = 30;
const MAX_BUILDS_TRACKED = 12;
const AUTO_MIN_INTERVAL_MS = 10 * 60 * 1000; // 10 min dedupe for automatic captures

export interface Pob2ProgressSnapshot {
  id: string;
  timestamp: string;
  level: number;
  dps: number;
  ehp: number;
  life: number;
  es: number;
  fireRes: number;
  coldRes: number;
  lightRes: number;
  chaosRes: number;
  source: 'auto' | 'manual';
}

type ProgressStoreMap = Record<string, Pob2ProgressSnapshot[]>;

function sanitizeSnapshot(raw: unknown): Pob2ProgressSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<Pob2ProgressSnapshot>;
  if (typeof r.id !== 'string' || typeof r.timestamp !== 'string') return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return {
    id: r.id.slice(0, 64),
    timestamp: r.timestamp.slice(0, 40),
    level: Math.max(1, Math.min(100, Math.round(num(r.level) || 1))),
    dps: Math.max(0, Math.round(num(r.dps))),
    ehp: Math.max(0, Math.round(num(r.ehp))),
    life: Math.max(0, Math.round(num(r.life))),
    es: Math.max(0, Math.round(num(r.es))),
    fireRes: Math.round(num(r.fireRes)),
    coldRes: Math.round(num(r.coldRes)),
    lightRes: Math.round(num(r.lightRes)),
    chaosRes: Math.round(num(r.chaosRes)),
    source: r.source === 'manual' ? 'manual' : 'auto',
  };
}

function loadStore(): ProgressStoreMap {
  try {
    const raw = localStorage.getItem(LS_POB2_PROGRESS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: ProgressStoreMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!k || !Array.isArray(v)) continue;
      const list = v
        .map(sanitizeSnapshot)
        .filter((s): s is Pob2ProgressSnapshot => s !== null)
        .slice(-MAX_SNAPSHOTS_PER_BUILD);
      if (list.length > 0) out[k] = list;
    }
    return out;
  } catch {
    return {};
  }
}

function persistStore(store: ProgressStoreMap): ProgressStoreMap {
  const keys = Object.keys(store);
  if (keys.length > MAX_BUILDS_TRACKED) {
    keys.sort((a, b) => {
      const la = store[a]?.[store[a].length - 1]?.timestamp ?? '';
      const lb = store[b]?.[store[b].length - 1]?.timestamp ?? '';
      return lb.localeCompare(la);
    });
    for (const drop of keys.slice(MAX_BUILDS_TRACKED)) {
      delete store[drop];
    }
  }
  try {
    localStorage.setItem(LS_POB2_PROGRESS, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
  try {
    window.dispatchEvent(new CustomEvent(PROGRESS_EVENT, { detail: store }));
  } catch {
    // ignore
  }
  return store;
}

export function loadBuildProgressSnapshots(buildPath: string): Pob2ProgressSnapshot[] {
  if (!buildPath) return [];
  return loadStore()[buildPath] ?? [];
}

export function recordBuildProgressSnapshot(
  buildPath: string,
  input: Omit<Pob2ProgressSnapshot, 'id' | 'timestamp'>,
  forceManual = false
): Pob2ProgressSnapshot[] {
  if (!buildPath) return [];
  const store = loadStore();
  const list = store[buildPath] ?? [];
  const last = list[list.length - 1];
  const nowMs = Date.now();

  const dps = Math.max(0, Math.round(input.dps));
  const ehp = Math.max(0, Math.round(input.ehp));
  const life = Math.max(0, Math.round(input.life));
  const es = Math.max(0, Math.round(input.es));

  // Avoid empty/unloaded snapshots
  if (dps <= 0 && ehp <= 0 && life <= 0 && es <= 0) return list;

  if (!forceManual && last) {
    const unchanged =
      last.dps === dps &&
      last.ehp === ehp &&
      last.life === life &&
      last.es === es &&
      last.level === input.level;
    if (unchanged) return list;
    const lastMs = Date.parse(last.timestamp);
    if (Number.isFinite(lastMs) && nowMs - lastMs < AUTO_MIN_INTERVAL_MS) {
      // Update latest auto snapshot in place if within 10-min window and meaningful stat changed
      const updated: Pob2ProgressSnapshot = {
        ...last,
        timestamp: new Date(nowMs).toISOString(),
        level: input.level,
        dps,
        ehp,
        life,
        es,
        fireRes: Math.round(input.fireRes),
        coldRes: Math.round(input.coldRes),
        lightRes: Math.round(input.lightRes),
        chaosRes: Math.round(input.chaosRes),
      };
      const nextList = [...list.slice(0, -1), updated];
      store[buildPath] = nextList;
      persistStore(store);
      return nextList;
    }
  }

  const snap: Pob2ProgressSnapshot = {
    id: `snap:${nowMs}:${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date(nowMs).toISOString(),
    level: Math.max(1, Math.min(100, Math.round(input.level || 1))),
    dps,
    ehp,
    life,
    es,
    fireRes: Math.round(input.fireRes),
    coldRes: Math.round(input.coldRes),
    lightRes: Math.round(input.lightRes),
    chaosRes: Math.round(input.chaosRes),
    source: forceManual ? 'manual' : 'auto',
  };

  const nextList = [...list, snap].slice(-MAX_SNAPSHOTS_PER_BUILD);
  store[buildPath] = nextList;
  persistStore(store);
  return nextList;
}

export function removeBuildProgressSnapshot(
  buildPath: string,
  snapshotId: string
): Pob2ProgressSnapshot[] {
  if (!buildPath) return [];
  const store = loadStore();
  const list = store[buildPath] ?? [];
  const next = list.filter((s) => s.id !== snapshotId);
  if (next.length === list.length) return list;
  if (next.length === 0) delete store[buildPath];
  else store[buildPath] = next;
  persistStore(store);
  return next;
}

export function clearBuildProgressSnapshots(buildPath: string): Pob2ProgressSnapshot[] {
  if (!buildPath) return [];
  const store = loadStore();
  if (!(buildPath in store)) return [];
  delete store[buildPath];
  persistStore(store);
  return [];
}

export function subscribeBuildProgress(
  buildPath: string,
  handler: (snapshots: Pob2ProgressSnapshot[]) => void
): () => void {
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<ProgressStoreMap>).detail;
    handler(detail ? (detail[buildPath] ?? []) : loadBuildProgressSnapshots(buildPath));
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === LS_POB2_PROGRESS) {
      handler(loadBuildProgressSnapshots(buildPath));
    }
  };
  window.addEventListener(PROGRESS_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(PROGRESS_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}
