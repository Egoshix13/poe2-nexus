import type {
  PoeStashSnapshotPayload,
  SessionLootEntry,
  TradeCurrencyKind,
} from '@poe2-nexus/shared';

const LS_SESSION_LEDGER = 'poe2nexus:session_ledger_v1';
const LS_DUMP_BASELINE = 'poe2nexus:dump_baseline_v1';
const SESSION_LEDGER_EVENT = 'nexus:session-ledger-changed';
const DUMP_BASELINE_EVENT = 'nexus:dump-baseline-changed';

export interface SessionLedgerState {
  confirmedWhisperIds: string[];
  dismissedHudWhisperIds: string[];
  manualDrops: SessionLootEntry[];
}

const EMPTY_LEDGER: SessionLedgerState = {
  confirmedWhisperIds: [],
  dismissedHudWhisperIds: [],
  manualDrops: [],
};

function sanitizeLedger(raw: unknown): SessionLedgerState {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_LEDGER };
  const obj = raw as Partial<SessionLedgerState>;
  const confirmedWhisperIds = Array.isArray(obj.confirmedWhisperIds)
    ? obj.confirmedWhisperIds.filter((x): x is string => typeof x === 'string').slice(-200)
    : [];
  const dismissedHudWhisperIds = Array.isArray(obj.dismissedHudWhisperIds)
    ? obj.dismissedHudWhisperIds.filter((x): x is string => typeof x === 'string').slice(-200)
    : [];
  const manualDrops = Array.isArray(obj.manualDrops)
    ? obj.manualDrops
        .filter(
          (d): d is SessionLootEntry =>
            Boolean(d) &&
            typeof d === 'object' &&
            typeof d.id === 'string' &&
            typeof d.label === 'string' &&
            typeof d.amount === 'number' &&
            Number.isFinite(d.amount) &&
            d.amount > 0 &&
            typeof d.currency === 'string'
        )
        .slice(0, 120)
    : [];
  return { confirmedWhisperIds, dismissedHudWhisperIds, manualDrops };
}

export function loadSessionLedger(): SessionLedgerState {
  try {
    const raw = localStorage.getItem(LS_SESSION_LEDGER);
    if (!raw) return { ...EMPTY_LEDGER };
    return sanitizeLedger(JSON.parse(raw));
  } catch {
    return { ...EMPTY_LEDGER };
  }
}

function saveSessionLedger(next: SessionLedgerState): SessionLedgerState {
  const clean = sanitizeLedger(next);
  try {
    localStorage.setItem(LS_SESSION_LEDGER, JSON.stringify(clean));
  } catch {
    // ignore quota error
  }
  try {
    window.dispatchEvent(new CustomEvent(SESSION_LEDGER_EVENT, { detail: clean }));
  } catch {
    // ignore
  }
  return clean;
}

export function toggleConfirmedSaleWhisper(whisperId: string): SessionLedgerState {
  const cur = loadSessionLedger();
  const exists = cur.confirmedWhisperIds.includes(whisperId);
  const confirmedWhisperIds = exists
    ? cur.confirmedWhisperIds.filter((id) => id !== whisperId)
    : [...cur.confirmedWhisperIds, whisperId];
  // Marking a whisper as sold also dismisses it from the live Mini-HUD banner
  const dismissedHudWhisperIds = !exists && !cur.dismissedHudWhisperIds.includes(whisperId)
    ? [...cur.dismissedHudWhisperIds, whisperId]
    : cur.dismissedHudWhisperIds;
  return saveSessionLedger({ ...cur, confirmedWhisperIds, dismissedHudWhisperIds });
}

export function dismissHudWhisper(whisperId: string): SessionLedgerState {
  const cur = loadSessionLedger();
  if (cur.dismissedHudWhisperIds.includes(whisperId)) return cur;
  return saveSessionLedger({
    ...cur,
    dismissedHudWhisperIds: [...cur.dismissedHudWhisperIds, whisperId],
  });
}

export function addSessionLootDrop(
  label: string,
  amount: number,
  currency: TradeCurrencyKind
): SessionLedgerState {
  const safeAmt = Number.isFinite(amount) && amount > 0 ? Number(amount.toFixed(2)) : 0;
  if (safeAmt <= 0) return loadSessionLedger();
  const cur = loadSessionLedger();
  const entry: SessionLootEntry = {
    id: `drop:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
    label: label.trim().slice(0, 80) || `${safeAmt} ${currency}`,
    amount: safeAmt,
    currency,
    kind: 'drop',
    timestamp: new Date().toISOString(),
  };
  return saveSessionLedger({
    ...cur,
    manualDrops: [entry, ...cur.manualDrops].slice(0, 120),
  });
}

export function removeSessionLootDrop(id: string): SessionLedgerState {
  const cur = loadSessionLedger();
  return saveSessionLedger({
    ...cur,
    manualDrops: cur.manualDrops.filter((d) => d.id !== id),
  });
}

/**
 * Replaces previously synced dump-tab entries for a specific baseline (`baselineKey = "<tabId>:<epoch>"`)
 * atomically so re-diffing the same snapshot updates live `Div/h` without double-counting,
 * while Reset Baseline preserves earlier farmed profit in the same session and large Quad tabs
 * can never evict manual drops.
 */
export function replaceDumpTabEntries(
  baselineKey: string,
  entries: readonly SessionLootEntry[]
): SessionLedgerState {
  const safeKey = baselineKey.replace(/[^A-Za-z0-9_:-]/g, '').slice(0, 80) || 'dump:active';
  const prefix = `dump:${safeKey}:`;
  const cur = loadSessionLedger();
  const keptManual = cur.manualDrops.filter((d) => !d.id.startsWith('dump:'));
  const keptOtherDumps = cur.manualDrops.filter(
    (d) => d.id.startsWith('dump:') && !d.id.startsWith(prefix)
  );
  const cappedDump = entries.slice(0, 60);
  const remainingSlots = Math.max(0, 120 - keptManual.length - cappedDump.length);
  return saveSessionLedger({
    ...cur,
    manualDrops: [...keptManual, ...cappedDump, ...keptOtherDumps.slice(0, remainingSlots)],
  });
}

function sanitizeDumpBaseline(raw: unknown): PoeStashSnapshotPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<PoeStashSnapshotPayload>;
  if (
    typeof parsed.stashId !== 'string' ||
    !parsed.stashId.trim() ||
    typeof parsed.league !== 'string' ||
    !parsed.league.trim() ||
    typeof parsed.name !== 'string' ||
    typeof parsed.capturedAt !== 'string' ||
    !Array.isArray(parsed.items)
  ) {
    return null;
  }
  const items = parsed.items.filter(
    (it) =>
      Boolean(it) &&
      typeof it === 'object' &&
      typeof it.id === 'string' &&
      typeof it.name === 'string' &&
      typeof it.typeLine === 'string' &&
      typeof it.baseType === 'string' &&
      typeof it.stackSize === 'number' &&
      Number.isFinite(it.stackSize) &&
      typeof it.frameType === 'number' &&
      Number.isFinite(it.frameType)
  );
  return {
    league: parsed.league,
    stashId: parsed.stashId,
    name: parsed.name,
    capturedAt: parsed.capturedAt,
    truncated: typeof parsed.truncated === 'boolean' ? parsed.truncated : undefined,
    items,
  };
}

export function loadDumpTabBaseline(): PoeStashSnapshotPayload | null {
  try {
    const raw = localStorage.getItem(LS_DUMP_BASELINE);
    if (!raw) return null;
    return sanitizeDumpBaseline(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveDumpTabBaseline(snap: PoeStashSnapshotPayload | null): void {
  const clean = snap ? sanitizeDumpBaseline(snap) : null;
  try {
    if (!clean) {
      localStorage.removeItem(LS_DUMP_BASELINE);
    } else {
      localStorage.setItem(LS_DUMP_BASELINE, JSON.stringify(clean));
    }
  } catch {
    // ignore quota error
  }
  try {
    window.dispatchEvent(new CustomEvent(DUMP_BASELINE_EVENT, { detail: clean }));
  } catch {
    // ignore
  }
}

export function subscribeDumpTabBaseline(
  handler: (next: PoeStashSnapshotPayload | null) => void
): () => void {
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<PoeStashSnapshotPayload | null>).detail;
    handler(detail === undefined ? loadDumpTabBaseline() : sanitizeDumpBaseline(detail));
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === LS_DUMP_BASELINE) {
      handler(loadDumpTabBaseline());
    }
  };
  window.addEventListener(DUMP_BASELINE_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(DUMP_BASELINE_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

export function clearSessionLedger(): SessionLedgerState {
  saveDumpTabBaseline(null);
  return saveSessionLedger({ ...EMPTY_LEDGER });
}

export function subscribeSessionLedger(handler: (next: SessionLedgerState) => void): () => void {
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<SessionLedgerState>).detail;
    handler(detail ? sanitizeLedger(detail) : loadSessionLedger());
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === LS_SESSION_LEDGER) {
      handler(loadSessionLedger());
    }
  };
  window.addEventListener(SESSION_LEDGER_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SESSION_LEDGER_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}
