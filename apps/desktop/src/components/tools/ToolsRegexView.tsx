import React, { useMemo, useState } from 'react';
import {
  BUILD_ARCHETYPES,
  ENDGAME_CHEATSHEETS,
  POE2_REGEX_MAX_CHARS,
  VENDOR_STASH_TOKENS,
  WAYSTONE_MOD_CATALOG,
  buildVendorStashRegex,
  buildWaystoneRegex,
  getDefaultFatalIdsForArchetype,
  type BuildArchetypeId,
  type Locale,
} from '@poe2-nexus/shared';
import {
  AlertTriangle,
  BookOpen,
  BookmarkPlus,
  Check,
  Copy,
  Filter,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { copyClipboardText } from '../../lib/bridge';

const LS_WAYSTONE_PROFILE = 'poe2nexus:waystone_profile_v1';
const LS_REGEX_PRESETS = 'poe2nexus:regex_presets_v1';

export interface SavedWaystoneProfile {
  archetype: BuildArchetypeId;
  fatalModIds: string[];
}

export interface SavedRegexPreset {
  id: string;
  name: string;
  kind: 'waystone' | 'vendor';
  regex: string;
  createdAt: string;
}

export function loadWaystoneProfile(): SavedWaystoneProfile {
  try {
    const raw = localStorage.getItem(LS_WAYSTONE_PROFILE);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedWaystoneProfile>;
      if (parsed.archetype && Array.isArray(parsed.fatalModIds)) {
        return {
          archetype: parsed.archetype,
          fatalModIds: parsed.fatalModIds.filter((x): x is string => typeof x === 'string'),
        };
      }
    }
  } catch {
    // fallback default
  }
  return {
    archetype: 'balanced',
    fatalModIds: getDefaultFatalIdsForArchetype('balanced'),
  };
}

export function saveWaystoneProfile(profile: SavedWaystoneProfile): void {
  try {
    localStorage.setItem(LS_WAYSTONE_PROFILE, JSON.stringify(profile));
    window.dispatchEvent(new Event('nexus:waystone-profile-changed'));
  } catch {
    // ignore
  }
}

function loadRegexPresets(): SavedRegexPreset[] {
  try {
    const raw = localStorage.getItem(LS_REGEX_PRESETS);
    if (raw) {
      const arr = JSON.parse(raw) as SavedRegexPreset[];
      if (Array.isArray(arr)) return arr;
    }
  } catch {
    // ignore
  }
  return [
    {
      id: 'starter-t15-safe',
      name: 'T15+ Safe Farm (No Pen/MaxRes/Recov)',
      kind: 'waystone',
      regex: '"!penetr|aximum res|ecovery|temporal" "tier: (1[5-6])"',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'starter-vendor-boots',
      name: 'Campaign Vendor: MS 20%+ / +Skills / 2S',
      kind: 'vendor',
      regex: '"[2-3][0-9]%.*movement speed|to level of all|sockets: s s"',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'starter-salvage',
      name: 'Stash Salvage: Quality or Sockets',
      kind: 'vendor',
      regex: '"sockets: s|quality: \\+"',
      createdAt: new Date().toISOString(),
    },
  ];
}

function saveRegexPresets(presets: SavedRegexPreset[]): void {
  try {
    localStorage.setItem(LS_REGEX_PRESETS, JSON.stringify(presets.slice(0, 24)));
  } catch {
    // ignore
  }
}

interface ToolsRegexViewProps {
  locale: Locale;
}

type ToolSubTab = 'waystone' | 'vendor' | 'cheatsheets';

export const ToolsRegexView: React.FC<ToolsRegexViewProps> = ({ locale }) => {
  const isFr = locale === 'fr';
  const [subTab, setSubTab] = useState<ToolSubTab>('waystone');

  // Shared Waystone Hazard + Regex state
  const initialProfile = useMemo(() => loadWaystoneProfile(), []);
  const [archetype, setArchetype] = useState<BuildArchetypeId>(initialProfile.archetype);
  const [excludeModIds, setExcludeModIds] = useState<string[]>(initialProfile.fatalModIds);
  const [minTierStr, setMinTierStr] = useState<string>('15');
  const minTier = Math.max(1, Math.min(16, Number(minTierStr) || 1));

  React.useEffect(() => {
    const sync = () => {
      const p = loadWaystoneProfile();
      setArchetype(p.archetype);
      setExcludeModIds(p.fatalModIds);
    };
    window.addEventListener('storage', sync);
    window.addEventListener('nexus:waystone-profile-changed', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('nexus:waystone-profile-changed', sync);
    };
  }, []);
  const [minDropPct, setMinDropPct] = useState<number>(0);
  const [minRarityPct, setMinRarityPct] = useState<number>(0);
  const [minPackPct, setMinPackPct] = useState<number>(0);
  const [rarityFilter, setRarityFilter] = useState<'any' | 'rare' | 'magic' | 'normal'>('any');
  const [corruptedFilter, setCorruptedFilter] = useState<'any' | 'yes' | 'no'>('any');
  const [syncedFlash, setSyncedFlash] = useState(false);

  // Vendor / Stash Regex state
  const [vendorIds, setVendorIds] = useState<string[]>(['ms_20', 'skill_lvl', 'sockets_2']);
  const [vendorMode, setVendorMode] = useState<'or' | 'and'>('or');
  const [vendorNoCorrupt, setVendorNoCorrupt] = useState(false);

  // Presets & Copy feedback
  const [presets, setPresets] = useState<SavedRegexPreset[]>(() => loadRegexPresets());
  const [presetName, setPresetName] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const waystoneRegex = useMemo(
    () =>
      buildWaystoneRegex({
        excludeModIds,
        minTier: minTier > 1 ? minTier : undefined,
        minWaystoneDropPct: minDropPct > 0 ? minDropPct : undefined,
        minRarityPct: minRarityPct > 0 ? minRarityPct : undefined,
        minPackSizePct: minPackPct > 0 ? minPackPct : undefined,
        rarityFilter,
        corruptedFilter,
      }),
    [excludeModIds, minTier, minDropPct, minRarityPct, minPackPct, rarityFilter, corruptedFilter]
  );

  const vendorRegex = useMemo(
    () => buildVendorStashRegex(vendorIds, vendorMode, vendorNoCorrupt),
    [vendorIds, vendorMode, vendorNoCorrupt]
  );

  const activeRegex = subTab === 'waystone' ? waystoneRegex : vendorRegex;

  const handleCopy = async (text: string, id: string) => {
    if (!text) return;
    await copyClipboardText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1400);
  };

  const handleSelectArchetype = (nextArch: BuildArchetypeId) => {
    const nextFatal = getDefaultFatalIdsForArchetype(nextArch);
    setArchetype(nextArch);
    setExcludeModIds(nextFatal);
    saveWaystoneProfile({ archetype: nextArch, fatalModIds: nextFatal });
    setSyncedFlash(true);
    window.setTimeout(() => setSyncedFlash(false), 1400);
  };

  const handleToggleWaystoneMod = (modId: string) => {
    const next = excludeModIds.includes(modId)
      ? excludeModIds.filter((id) => id !== modId)
      : [...excludeModIds, modId];
    setExcludeModIds(next);
    saveWaystoneProfile({ archetype, fatalModIds: next });
  };

  const handleSavePreset = () => {
    const clean = activeRegex.regex.trim();
    if (!clean) return;
    const label =
      presetName.trim() ||
      (subTab === 'waystone'
        ? `Waystone T${minTier} (${excludeModIds.length} excl)`
        : `Stash/Vendor (${vendorIds.length} rules)`);
    const nextPreset: SavedRegexPreset = {
      id: `rx:${Date.now()}`,
      name: label.slice(0, 64),
      kind: subTab === 'waystone' ? 'waystone' : 'vendor',
      regex: clean,
      createdAt: new Date().toISOString(),
    };
    const nextList = [nextPreset, ...presets].slice(0, 24);
    setPresets(nextList);
    saveRegexPresets(nextList);
    setPresetName('');
  };

  const handleDeletePreset = (id: string) => {
    const next = presets.filter((p) => p.id !== id);
    setPresets(next);
    saveRegexPresets(next);
  };

  const groupedWaystoneMods = useMemo(() => {
    const groups: Record<string, typeof WAYSTONE_MOD_CATALOG[number][]> = {
      damage: [],
      defense: [],
      recovery: [],
      curse: [],
      ground: [],
    };
    for (const m of WAYSTONE_MOD_CATALOG) {
      groups[m.category].push(m);
    }
    return groups;
  }, []);

  const groupLabels: Record<string, string> = isFr
    ? {
        damage: 'Dégâts Monstres',
        defense: 'Pénétration & Défenses',
        recovery: 'Récupération / Régén',
        curse: 'Malédictions',
        ground: 'Sols Dangereux',
      }
    : {
        damage: 'Monster Damage',
        defense: 'Resistances & Defenses',
        recovery: 'Recovery & Regen',
        curse: 'Curses',
        ground: 'Hazard Ground',
      };

  return (
    <div className="flex h-full w-full flex-col gap-3 overflow-hidden bg-[#0b0c10] p-3.5 text-xs">
      {/* Floating Modern Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-white/[0.06] bg-[#11131a] px-3.5 py-2 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-xs font-bold tracking-[0.14em] text-[#e4c580] uppercase">
            {isFr ? 'Regex Studio & Antisèches' : 'Regex Studio & Cheat Sheets'}
          </h1>
          <div className="flex items-center gap-0.5 rounded-xl border border-white/[0.06] bg-[#0b0d13] p-0.5">
            {(
              [
                ['waystone', ShieldAlert, isFr ? 'Regex Waystones' : 'Waystone Regex'],
                ['vendor', Filter, isFr ? 'Vendor & Stash' : 'Vendor & Stash'],
                ['cheatsheets', BookOpen, isFr ? 'Antisèches Endgame' : 'Endgame Cheat Sheets'],
              ] as const
            ).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-all ${
                  subTab === id
                    ? 'bg-[#c8a258]/20 text-[#f6e6be] ring-1 ring-[#c8a258]/35'
                    : 'text-stone-400 hover:bg-white/[0.05] hover:text-stone-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        <span className="hidden items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 font-mono-num text-[10px] text-emerald-300 ring-1 ring-emerald-500/20 md:inline-flex">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          {isFr
            ? 'Synchronisé avec le Radar Ctrl+E'
            : 'Live-synced with Ctrl+E Radar'}
        </span>
      </div>

      {/* Live Output Card for Waystone & Vendor Regex tabs */}
      {subTab !== 'cheatsheets' && (
        <div className="shrink-0 rounded-2xl border border-[#c8a258]/25 bg-gradient-to-b from-[#171512] to-[#11131a] p-3.5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 font-mono-num text-[10.5px]">
              <span className="font-semibold tracking-wider text-[#e4c580] uppercase">
                {isFr ? 'Regex prêt à coller dans PoE2 (Ctrl+F)' : 'PoE2 In-Game Search Regex (Ctrl+F)'}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${
                  activeRegex.exceedsLimit
                    ? 'bg-rose-500/15 text-rose-300 ring-rose-500/40'
                    : activeRegex.length > 200
                      ? 'bg-amber-500/15 text-amber-200 ring-amber-500/35'
                      : 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30'
                }`}
              >
                {activeRegex.length} / {POE2_REGEX_MAX_CHARS} chars
              </span>
              {activeRegex.exceedsLimit && (
                <span className="flex items-center gap-1 text-rose-300">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {isFr ? 'Limite PoE2 de 250 caractères dépassée !' : 'Exceeds PoE2 250-char search limit!'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder={isFr ? 'Nom du preset...' : 'Preset name...'}
                className="nx-input h-8 w-44 px-2.5 font-mono-num text-[11px]"
              />
              <button
                type="button"
                onClick={handleSavePreset}
                disabled={!activeRegex.regex}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 text-[11px] font-medium text-stone-200 transition-all hover:border-[#c8a258]/40 hover:bg-white/[0.07] hover:text-[#f6e6be] disabled:opacity-40"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                {isFr ? 'Sauver' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => void handleCopy(activeRegex.regex, 'active-main')}
                disabled={!activeRegex.regex}
                className="nx-btn-gold flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-[11px] font-semibold disabled:opacity-40"
              >
                {copiedId === 'active-main' ? (
                  <Check className="h-3.5 w-3.5 text-[#3db885]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === 'active-main' ? (isFr ? 'Copié !' : 'Copied!') : isFr ? 'Copier Regex' : 'Copy Regex'}
              </button>
            </div>
          </div>

          <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-white/[0.07] bg-[#0a0c12] px-3.5 py-2.5 font-mono-num text-[11.5px] text-[#f2dfb3] select-all">
            <span className="min-w-0 flex-1 break-all">
              {activeRegex.regex ||
                (isFr
                  ? '(Sélectionne des mods ou filtres ci-dessous pour générer le regex)'
                  : '(Select mods or filters below to generate your PoE2 regex)')}
            </span>
          </div>

          {/* 250-Char Visual Meter */}
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              style={{ width: `${Math.min(100, (activeRegex.length / POE2_REGEX_MAX_CHARS) * 100)}%` }}
              className={`h-full rounded-full transition-all ${
                activeRegex.exceedsLimit
                  ? 'bg-rose-500'
                  : activeRegex.length > 200
                    ? 'bg-amber-400'
                    : 'bg-[#3db885]'
              }`}
            />
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
        {subTab === 'waystone' && (
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
            {/* Left 8 cols: Build Archetypes + Mod Exclusion Matrix */}
            <div className="space-y-3.5 lg:col-span-8">
              <div className="rounded-2xl border border-white/[0.06] bg-[#11131a] p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono-num text-[10.5px] font-semibold tracking-wider text-[#e4c580] uppercase">
                    {isFr
                      ? 'Profil de Build (Synchronisé avec le Radar Ctrl+E)'
                      : 'Build Danger Archetype (Synced to Ctrl+E Radar)'}
                  </span>
                  <div className="flex items-center gap-2">
                    {syncedFlash && (
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono-num text-[10px] text-emerald-300">
                        ✓ {isFr ? 'Synchronisé Ctrl+E' : 'Synced to Ctrl+E'}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setExcludeModIds([]);
                        saveWaystoneProfile({ archetype, fatalModIds: [] });
                      }}
                      className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[10.5px] text-stone-400 transition-colors hover:border-white/15 hover:text-stone-200"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {isFr ? 'Tout vider' : 'Clear'}
                    </button>
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {BUILD_ARCHETYPES.map((arch) => (
                    <button
                      key={arch.id}
                      type="button"
                      onClick={() => handleSelectArchetype(arch.id)}
                      className={`rounded-xl border px-3 py-1.5 text-[11px] font-medium transition-all ${
                        archetype === arch.id
                          ? 'border-[#c8a258]/50 bg-[#c8a258]/20 text-[#f6e6be] shadow-sm'
                          : 'border-white/[0.07] bg-[#0c0e14] text-stone-400 hover:border-white/15 hover:text-stone-200'
                      }`}
                    >
                      {isFr ? arch.labelFr : arch.labelEn}
                    </button>
                  ))}
                </div>
              </div>

              {/* Categorized Hazardous Mod Matrix */}
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                {Object.entries(groupedWaystoneMods).map(([cat, mods]) => (
                  <div
                    key={cat}
                    className="rounded-2xl border border-white/[0.06] bg-[#11131a] p-3.5 shadow-sm"
                  >
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="font-mono-num text-[10.5px] font-semibold tracking-wider text-stone-400 uppercase">
                        {groupLabels[cat]}
                      </span>
                      <span className="font-mono-num text-[10px] text-stone-500">
                        {mods.filter((m) => excludeModIds.includes(m.id)).length}/{mods.length}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {mods.map((m) => {
                        const checked = excludeModIds.includes(m.id);
                        return (
                          <label
                            key={m.id}
                            className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-[11px] transition-all ${
                              checked
                                ? 'border-rose-500/40 bg-rose-500/12 text-rose-100'
                                : 'border-white/[0.05] bg-[#0c0e14] text-stone-300 hover:border-white/12 hover:bg-white/[0.03]'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleToggleWaystoneMod(m.id)}
                                className="h-3.5 w-3.5 shrink-0 rounded accent-rose-500"
                              />
                              <span className="truncate">{isFr ? m.labelFr : m.labelEn}</span>
                            </span>
                            <code className="shrink-0 rounded-md bg-black/30 px-1.5 py-0.5 font-mono-num text-[9.5px] text-stone-500">
                              !{m.regexToken}
                            </code>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Right 4 cols: Juice Thresholds + Saved Presets */}
            <div className="space-y-3.5 lg:col-span-4">
              <div className="space-y-3 rounded-2xl border border-white/[0.06] bg-[#11131a] p-4 shadow-sm">
                <h2 className="font-mono-num text-[10.5px] font-semibold tracking-wider text-[#e4c580] uppercase">
                  {isFr ? 'Filtres Juice & Palier Waystone' : 'Waystone Tier & Juice Thresholds'}
                </h2>
                <div className="grid grid-cols-2 gap-3 font-mono-num">
                  <label className="block space-y-1">
                    <span className="text-[10px] text-stone-400">Min Tier (1–16)</span>
                    <input
                      type="number"
                      min={1}
                      max={16}
                      value={minTierStr}
                      onChange={(e) => setMinTierStr(e.target.value)}
                      onBlur={() => setMinTierStr(String(minTier))}
                      className="nx-input h-8 w-full px-2.5 text-xs text-[#f2dfb3]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-stone-400">Min Drop %</span>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      value={minDropPct}
                      onChange={(e) => setMinDropPct(Math.max(0, Number(e.target.value) || 0))}
                      className="nx-input h-8 w-full px-2.5 text-xs text-[#f2dfb3]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-stone-400">Min Rarity %</span>
                    <input
                      type="number"
                      min={0}
                      step={10}
                      value={minRarityPct}
                      onChange={(e) => setMinRarityPct(Math.max(0, Number(e.target.value) || 0))}
                      className="nx-input h-8 w-full px-2.5 text-xs text-[#f2dfb3]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-stone-400">Min Pack %</span>
                    <input
                      type="number"
                      min={0}
                      step={5}
                      value={minPackPct}
                      onChange={(e) => setMinPackPct(Math.max(0, Number(e.target.value) || 0))}
                      className="nx-input h-8 w-full px-2.5 text-xs text-[#f2dfb3]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-stone-400">{isFr ? 'Rareté' : 'Rarity'}</span>
                    <select
                      value={rarityFilter}
                      onChange={(e) => setRarityFilter(e.target.value as typeof rarityFilter)}
                      className="nx-select h-8 w-full px-2.5 text-[11px]"
                    >
                      <option value="any">Any</option>
                      <option value="rare">Rare</option>
                      <option value="magic">Magic</option>
                      <option value="normal">Normal</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-stone-400">{isFr ? 'Corrompu' : 'Corrupted'}</span>
                    <select
                      value={corruptedFilter}
                      onChange={(e) => setCorruptedFilter(e.target.value as typeof corruptedFilter)}
                      className="nx-select h-8 w-full px-2.5 text-[11px]"
                    >
                      <option value="any">Any</option>
                      <option value="no">Uncorrupted</option>
                      <option value="yes">Corrupted</option>
                    </select>
                  </label>
                </div>
              </div>

              {/* Saved Presets */}
              <div className="space-y-2.5 rounded-2xl border border-white/[0.06] bg-[#11131a] p-4 shadow-sm">
                <h2 className="font-mono-num text-[10.5px] font-semibold tracking-wider text-[#e4c580] uppercase">
                  {isFr ? 'Mes Presets Regex' : 'Saved Regex Presets'} ({presets.length})
                </h2>
                <div className="space-y-2">
                  {presets.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl border border-white/[0.06] bg-[#0c0e14] p-2.5 font-mono-num transition-colors hover:border-white/12"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-sans text-[11px] font-medium text-stone-200">
                          {p.name}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleCopy(p.regex, p.id)}
                            className="rounded-lg border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] text-[#e4c580] transition-colors hover:border-[#c8a258]/50"
                          >
                            {copiedId === p.id ? '✓' : isFr ? 'Copier' : 'Copy'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePreset(p.id)}
                            className="rounded-lg p-1 text-stone-500 transition-colors hover:bg-rose-500/10 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="mt-1 truncate text-[10px] text-stone-500">{p.regex}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {subTab === 'vendor' && (
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
            <div className="space-y-3.5 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-white/[0.06] bg-[#11131a] p-3.5 shadow-sm">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 font-mono-num text-[10.5px] font-semibold text-[#e4c580] uppercase">
                    {isFr ? 'Templates :' : 'Presets:'}
                  </span>
                  {(
                    [
                      ['Campaign MS+ / +Skills', ['ms_any', 'skill_lvl', 'sockets_2']],
                      ['Salvage (Sockets / Quality)', ['sockets_any', 'quality_any']],
                      ['Endgame Life + Res + Spirit', ['max_life', 'ele_res', 'spirit']],
                      ['iLvl 81+ Craft Bases', ['ilvl_81', 'rarity_found']],
                    ] as const
                  ).map(([name, ids]) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setVendorIds([...ids])}
                      className="rounded-lg border border-white/[0.08] bg-[#0c0e14] px-2.5 py-1 text-[10.5px] text-stone-300 transition-all hover:border-[#c8a258]/45 hover:text-[#f6e6be]"
                    >
                      {name}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2.5 font-mono-num text-[10.5px]">
                  <div className="flex items-center gap-0.5 rounded-xl border border-white/[0.06] bg-[#0b0d13] p-0.5">
                    <button
                      type="button"
                      onClick={() => setVendorMode('or')}
                      className={`rounded-lg px-2.5 py-1 transition-all ${
                        vendorMode === 'or'
                          ? 'bg-[#c8a258]/20 text-[#f6e6be] ring-1 ring-[#c8a258]/35'
                          : 'text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      MATCH ANY (OR)
                    </button>
                    <button
                      type="button"
                      onClick={() => setVendorMode('and')}
                      className={`rounded-lg px-2.5 py-1 transition-all ${
                        vendorMode === 'and'
                          ? 'bg-[#c8a258]/20 text-[#f6e6be] ring-1 ring-[#c8a258]/35'
                          : 'text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      MATCH ALL (AND)
                    </button>
                  </div>
                  <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[#0c0e14] px-2.5 py-1 text-stone-300">
                    <input
                      type="checkbox"
                      checked={vendorNoCorrupt}
                      onChange={(e) => setVendorNoCorrupt(e.target.checked)}
                      className="rounded accent-[#c8a258]"
                    />
                    !Corrupted
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {VENDOR_STASH_TOKENS.map((tok) => {
                  const checked = vendorIds.includes(tok.id);
                  return (
                    <label
                      key={tok.id}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-[11px] transition-all ${
                        checked
                          ? 'border-[#c8a258]/50 bg-[#c8a258]/15 text-[#f6e6be] shadow-sm'
                          : 'border-white/[0.06] bg-[#11131a] text-stone-300 hover:border-white/15 hover:bg-white/[0.03]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setVendorIds((prev) =>
                              prev.includes(tok.id)
                                ? prev.filter((x) => x !== tok.id)
                                : [...prev, tok.id]
                            )
                          }
                          className="h-3.5 w-3.5 shrink-0 rounded accent-[#c8a258]"
                        />
                        <span className="truncate">{isFr ? tok.labelFr : tok.labelEn}</span>
                      </span>
                      <span className="shrink-0 rounded-md bg-white/[0.04] px-1.5 py-0.5 font-mono-num text-[9px] text-stone-500 uppercase">
                        {tok.group}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5 rounded-2xl border border-white/[0.06] bg-[#11131a] p-4 shadow-sm lg:col-span-4">
              <h2 className="font-mono-num text-[10.5px] font-semibold tracking-wider text-[#e4c580] uppercase">
                {isFr ? 'Mes Presets Regex' : 'Saved Regex Presets'} ({presets.length})
              </h2>
              <div className="space-y-2">
                {presets.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-white/[0.06] bg-[#0c0e14] p-2.5 font-mono-num transition-colors hover:border-white/12"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-sans text-[11px] font-medium text-stone-200">
                        {p.name}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopy(p.regex, p.id)}
                          className="rounded-lg border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] text-[#e4c580] transition-colors hover:border-[#c8a258]/50"
                        >
                          {copiedId === p.id ? '✓' : isFr ? 'Copier' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePreset(p.id)}
                          className="rounded-lg p-1 text-stone-500 transition-colors hover:bg-rose-500/10 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-1 truncate text-[10px] text-stone-500">{p.regex}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {subTab === 'cheatsheets' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {ENDGAME_CHEATSHEETS.map((sec) => (
              <section
                key={sec.id}
                className="rounded-2xl border border-white/[0.06] bg-[#11131a] p-4 shadow-sm"
              >
                <div className="border-b border-white/[0.06] pb-3">
                  <div className="flex items-center gap-2 font-display text-xs font-bold tracking-wider text-[#e4c580] uppercase">
                    <Sparkles className="h-3.5 w-3.5" />
                    {isFr ? sec.titleFr : sec.titleEn}
                  </div>
                  <p className="mt-1 text-[11px] text-stone-400">
                    {isFr ? sec.subtitleFr : sec.subtitleEn}
                  </p>
                </div>
                <div className="mt-3 space-y-2.5">
                  {sec.entries.map((entry, idx) => (
                    <div
                      key={idx}
                      className={`rounded-xl border border-white/[0.05] border-l-2 bg-[#0c0e14] px-3.5 py-2.5 ${
                        entry.tag === 'DANGER'
                          ? 'border-l-rose-500'
                          : entry.tag === 'S'
                            ? 'border-l-[#3db885]'
                            : 'border-l-[#c8a258]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono-num text-[9px] font-bold uppercase ${
                            entry.tag === 'DANGER'
                              ? 'bg-rose-500/15 text-rose-300'
                              : entry.tag === 'S'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-amber-500/15 text-[#f2dfb3]'
                          }`}
                        >
                          {entry.tag === 'S' ? 'S-TIER' : entry.tag}
                        </span>
                        <span className="font-semibold text-stone-100">
                          {isFr ? entry.titleFr : entry.titleEn}
                        </span>
                      </div>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-stone-400">
                        {isFr ? entry.detailFr : entry.detailEn}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
