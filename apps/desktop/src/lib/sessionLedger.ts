import type { SessionLootEntry, TradeCurrencyKind } from '@poe2-nexus/shared';

const LS_SESSION_LEDGER = 'poe2nexus:session_ledger_v1';
export const SESSION_LEDGER_EVENT = 'nexus:session-ledger-changed';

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
        .slice(-100)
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

export function saveSessionLedger(next: SessionLedgerState): SessionLedgerState {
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
    manualDrops: [entry, ...cur.manualDrops].slice(0, 100),
  });
}

export function removeSessionLootDrop(id: string): SessionLedgerState {
  const cur = loadSessionLedger();
  return saveSessionLedger({
    ...cur,
    manualDrops: cur.manualDrops.filter((d) => d.id !== id),
  });
}

export function clearSessionLedger(): SessionLedgerState {
  return saveSessionLedger({ ...EMPTY_LEDGER });
}

export function subscribeSessionLedger(handler: (next: SessionLedgerState) => void): () => void {
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<SessionLedgerState>).detail;
    handler(detail ? sanitizeLedger(detail) : loadSessionLedger());
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === LS_SESSION_LEDGER) {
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
