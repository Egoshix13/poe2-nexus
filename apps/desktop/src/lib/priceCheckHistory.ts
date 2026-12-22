const LS_PRICE_CHECK_HISTORY = 'poe2nexus:pc_history_v1';
const EVENT_PRICE_CHECK_HISTORY = 'nexus:pc-history-changed';
const MAX_HISTORY_ITEMS = 40;

export interface PriceCheckHistoryEntry {
  id: string;
  rawText: string;
  name: string;
  baseType: string;
  rarity: string;
  category: string;
  estimateLabel?: string;
  pob2DeltaLabel?: string;
  timestamp: number;
}

function sanitizeEntry(raw: unknown): PriceCheckHistoryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<PriceCheckHistoryEntry>;
  if (typeof r.rawText !== 'string' || !r.rawText.trim()) return null;
  if (typeof r.name !== 'string' || !r.name.trim()) return null;
  return {
    id: typeof r.id === 'string' && r.id ? r.id : `pc:${r.timestamp ?? Date.now()}`,
    rawText: r.rawText.slice(0, 12_000),
    name: r.name.slice(0, 140),
    baseType: typeof r.baseType === 'string' ? r.baseType.slice(0, 140) : '',
    rarity: typeof r.rarity === 'string' ? r.rarity.slice(0, 32) : 'Rare',
    category: typeof r.category === 'string' ? r.category.slice(0, 48) : '',
    estimateLabel: typeof r.estimateLabel === 'string' ? r.estimateLabel.slice(0, 48) : undefined,
    pob2DeltaLabel: typeof r.pob2DeltaLabel === 'string' ? r.pob2DeltaLabel.slice(0, 32) : undefined,
    timestamp: typeof r.timestamp === 'number' && Number.isFinite(r.timestamp) ? r.timestamp : Date.now(),
  };
}

export function loadPriceCheckHistory(): PriceCheckHistoryEntry[] {
  try {
    const raw = localStorage.getItem(LS_PRICE_CHECK_HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: PriceCheckHistoryEntry[] = [];
    for (const item of parsed) {
      const clean = sanitizeEntry(item);
      if (clean) out.push(clean);
      if (out.length >= MAX_HISTORY_ITEMS) break;
    }
    return out;
  } catch {
    return [];
  }
}

function persistHistory(entries: PriceCheckHistoryEntry[]): PriceCheckHistoryEntry[] {
  const capped = entries.slice(0, MAX_HISTORY_ITEMS);
  try {
    localStorage.setItem(LS_PRICE_CHECK_HISTORY, JSON.stringify(capped));
    window.dispatchEvent(new CustomEvent(EVENT_PRICE_CHECK_HISTORY, { detail: capped }));
  } catch {
    // ignore storage quota errors
  }
  return capped;
}

export function recordPriceCheckHistory(
  entry: Omit<PriceCheckHistoryEntry, 'id' | 'timestamp'> & { timestamp?: number }
): PriceCheckHistoryEntry[] {
  const trimmedRaw = entry.rawText.trim();
  const trimmedName = entry.name.trim();
  if (!trimmedRaw || !trimmedName) return loadPriceCheckHistory();

  const current = loadPriceCheckHistory();
  const now = entry.timestamp ?? Date.now();
  const existing = current.find(
    (h) => h.rawText.trim() === trimmedRaw || (h.name === trimmedName && h.baseType === entry.baseType)
  );
  const nextItem: PriceCheckHistoryEntry = {
    id: existing?.id ?? `pc:${now}:${Math.random().toString(36).slice(2, 6)}`,
    rawText: trimmedRaw.slice(0, 12_000),
    name: trimmedName.slice(0, 140),
    baseType: entry.baseType.slice(0, 140),
    rarity: entry.rarity.slice(0, 32),
    category: entry.category.slice(0, 48),
    estimateLabel: entry.estimateLabel ?? existing?.estimateLabel,
    pob2DeltaLabel: entry.pob2DeltaLabel ?? existing?.pob2DeltaLabel,
    timestamp: now,
  };

  const filtered = current.filter(
    (h) => h.id !== nextItem.id && h.rawText.trim() !== trimmedRaw
  );
  return persistHistory([nextItem, ...filtered]);
}

export function updatePriceCheckHistoryEstimate(
  rawText: string,
  estimateLabel: string
): PriceCheckHistoryEntry[] {
  const trimmedRaw = rawText.trim();
  if (!trimmedRaw || !estimateLabel.trim()) return loadPriceCheckHistory();
  const current = loadPriceCheckHistory();
  let changed = false;
  const next = current.map((h) => {
    if (h.rawText.trim() === trimmedRaw && h.estimateLabel !== estimateLabel) {
      changed = true;
      return { ...h, estimateLabel: estimateLabel.slice(0, 48) };
    }
    return h;
  });
  return changed ? persistHistory(next) : current;
}

export function updatePriceCheckHistoryPob2(
  rawText: string,
  pob2DeltaLabel: string
): PriceCheckHistoryEntry[] {
  const trimmedRaw = rawText.trim();
  if (!trimmedRaw || !pob2DeltaLabel.trim()) return loadPriceCheckHistory();
  const current = loadPriceCheckHistory();
  let changed = false;
  const next = current.map((h) => {
    if (h.rawText.trim() === trimmedRaw && h.pob2DeltaLabel !== pob2DeltaLabel) {
      changed = true;
      return { ...h, pob2DeltaLabel: pob2DeltaLabel.slice(0, 32) };
    }
    return h;
  });
  return changed ? persistHistory(next) : current;
}

export function removePriceCheckHistoryEntry(id: string): PriceCheckHistoryEntry[] {
  const current = loadPriceCheckHistory();
  const next = current.filter((h) => h.id !== id);
  return next.length !== current.length ? persistHistory(next) : current;
}

export function clearPriceCheckHistory(): PriceCheckHistoryEntry[] {
  return persistHistory([]);
}

export function subscribePriceCheckHistory(
  onChange: (entries: PriceCheckHistoryEntry[]) => void
): () => void {
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === LS_PRICE_CHECK_HISTORY) onChange(loadPriceCheckHistory());
  };
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<PriceCheckHistoryEntry[]>).detail;
    onChange(Array.isArray(detail) ? detail : loadPriceCheckHistory());
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(EVENT_PRICE_CHECK_HISTORY, onCustom);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(EVENT_PRICE_CHECK_HISTORY, onCustom);
  };
}
