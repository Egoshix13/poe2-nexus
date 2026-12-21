export const LS_REGEX_PRESETS = 'poe2nexus:regex_presets_v1';
const EVENT_REGEX_PRESETS_CHANGED = 'nexus:regex-presets-changed';

export interface SavedRegexPreset {
  id: string;
  name: string;
  kind: 'waystone' | 'vendor';
  regex: string;
  createdAt: string;
}

const STARTER_REGEX_PRESETS: SavedRegexPreset[] = [
  {
    id: 'starter-t15-safe',
    name: 'T15+ Safe Farm (No Pen/MaxRes/Recov)',
    kind: 'waystone',
    regex: '"!penetr|aximum res|ecovery|temporal" "tier: (1[5-6])"',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'starter-vendor-boots',
    name: 'Campaign Vendor: MS 20%+ / +Skills / 2S',
    kind: 'vendor',
    regex: '"[2-3][0-9]%.*movement speed|to level of all|sockets: s s"',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'starter-salvage',
    name: 'Stash Salvage: Quality or Sockets',
    kind: 'vendor',
    regex: '"sockets: s|quality: \\+"',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export function loadRegexPresets(): SavedRegexPreset[] {
  try {
    const raw = localStorage.getItem(LS_REGEX_PRESETS);
    if (raw) {
      const arr = JSON.parse(raw) as unknown;
      if (Array.isArray(arr)) {
        return arr.filter(
          (p): p is SavedRegexPreset =>
            Boolean(p) &&
            typeof p === 'object' &&
            typeof (p as SavedRegexPreset).id === 'string' &&
            typeof (p as SavedRegexPreset).name === 'string' &&
            typeof (p as SavedRegexPreset).regex === 'string'
        );
      }
    }
  } catch {
    // ignore storage errors
  }
  return STARTER_REGEX_PRESETS;
}

export function saveRegexPresets(presets: SavedRegexPreset[]): SavedRegexPreset[] {
  const capped = presets.slice(0, 24);
  try {
    localStorage.setItem(LS_REGEX_PRESETS, JSON.stringify(capped));
    window.dispatchEvent(new CustomEvent(EVENT_REGEX_PRESETS_CHANGED, { detail: capped }));
  } catch {
    // ignore storage quota errors
  }
  return capped;
}

export function subscribeRegexPresets(onChange: (presets: SavedRegexPreset[]) => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === LS_REGEX_PRESETS) onChange(loadRegexPresets());
  };
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<SavedRegexPreset[]>).detail;
    onChange(Array.isArray(detail) ? detail : loadRegexPresets());
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(EVENT_REGEX_PRESETS_CHANGED, onCustom);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(EVENT_REGEX_PRESETS_CHANGED, onCustom);
  };
}
