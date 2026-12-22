import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  type RegexLocale,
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
  Trash2,
} from 'lucide-react';
import { copyClipboardText } from '../../lib/bridge';
import {
  loadRegexPresets,
  saveRegexPresets,
  subscribeRegexPresets,
  type SavedRegexPreset,
} from '../../lib/regexPresets';
import {
  LS_WAYSTONE_PROFILE,
  loadWaystoneProfile,
  saveWaystoneProfile,
} from '../../lib/waystoneProfile';

interface ToolsRegexViewProps {
  locale: Locale;
  priceCheckHotkey?: string;
}

type ToolSubTab = 'waystone' | 'vendor' | 'cheatsheets';

const LS_REGEX_LOCALE = 'poe2nexus:regex-locale';
const REGEX_LOCALES: readonly { code: RegexLocale; label: string }[] = [
  { code: 'en', label: 'EN' },
  { code: 'fr', label: 'FR' },
  { code: 'de', label: 'DE' },
  { code: 'es', label: 'ES' },
  { code: 'ru', label: 'RU' },
  { code: 'pt', label: 'PT' },
];

function loadInitialRegexLocale(appLocale: Locale): RegexLocale {
  try {
    const saved = localStorage.getItem(LS_REGEX_LOCALE);
    if (saved && REGEX_LOCALES.some((x) => x.code === saved)) {
      return saved as RegexLocale;
    }
  } catch {
    // ignore storage errors
  }
  return appLocale === 'fr' ? 'fr' : 'en';
}

export const ToolsRegexView: React.FC<ToolsRegexViewProps> = ({
  locale,
  priceCheckHotkey = 'Ctrl+E',
}) => {
  const isFr = locale === 'fr';
  const [subTab, setSubTab] = useState<ToolSubTab>('waystone');
  const [regexLocale, setRegexLocale] = useState<RegexLocale>(() => loadInitialRegexLocale(locale));

  const handleChangeRegexLocale = (nextLoc: RegexLocale) => {
    setRegexLocale(nextLoc);
    try {
      localStorage.setItem(LS_REGEX_LOCALE, nextLoc);
    } catch {
      // ignore
    }
  };

  const initialProfile = useMemo(() => loadWaystoneProfile(), []);
  const [archetype, setArchetype] = useState<BuildArchetypeId>(initialProfile.archetype);
  const [excludeModIds, setExcludeModIds] = useState<string[]>(initialProfile.fatalModIds);
  const [minTierStr, setMinTierStr] = useState<string>('15');
  const [minDropStr, setMinDropStr] = useState<string>('');
  const [minRarityStr, setMinRarityStr] = useState<string>('');
  const [minPackStr, setMinPackStr] = useState<string>('');
  const minTier = Math.max(1, Math.min(16, Number(minTierStr) || 1));
  const minDropPct = Math.max(0, Number(minDropStr) || 0);
  const minRarityPct = Math.max(0, Number(minRarityStr) || 0);
  const minPackPct = Math.max(0, Number(minPackStr) || 0);

  const [rarityFilter, setRarityFilter] = useState<'any' | 'rare' | 'magic' | 'normal'>('any');
  const [corruptedFilter, setCorruptedFilter] = useState<'any' | 'yes' | 'no'>('any');
  const [syncedFlash, setSyncedFlash] = useState(false);

  const [vendorIds, setVendorIds] = useState<string[]>(['ms_20', 'skill_lvl', 'sockets_2']);
  const [vendorMode, setVendorMode] = useState<'or' | 'and'>('or');
  const [vendorNoCorrupt, setVendorNoCorrupt] = useState(false);

  const [presets, setPresets] = useState<SavedRegexPreset[]>(() => loadRegexPresets());
  const [presetName, setPresetName] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copyTimerRef = useRef<number | null>(null);
  const syncFlashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (syncFlashTimerRef.current !== null) window.clearTimeout(syncFlashTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const unsubPresets = subscribeRegexPresets(setPresets);
    const syncFromExternal = (ev: Event) => {
      if (ev instanceof StorageEvent) {
        if (ev.key !== null && ev.key !== LS_WAYSTONE_PROFILE) return;
      }
      if (ev instanceof CustomEvent && ev.detail?.source === 'tools') return;
      const p = loadWaystoneProfile();
      setArchetype(p.archetype);
      setExcludeModIds(p.fatalModIds);
    };
    window.addEventListener('storage', syncFromExternal);
    window.addEventListener('nexus:waystone-profile-changed', syncFromExternal);
    return () => {
      unsubPresets();
      window.removeEventListener('storage', syncFromExternal);
      window.removeEventListener('nexus:waystone-profile-changed', syncFromExternal);
    };
  }, []);

  const waystoneRegex = useMemo(
    () =>
      buildWaystoneRegex(
        {
          excludeModIds,
          minTier: minTier > 1 ? minTier : undefined,
          minWaystoneDropPct: minDropPct > 0 ? minDropPct : undefined,
          minRarityPct: minRarityPct > 0 ? minRarityPct : undefined,
          minPackSizePct: minPackPct > 0 ? minPackPct : undefined,
          rarityFilter,
          corruptedFilter,
          locale: regexLocale,
        },
        regexLocale
      ),
    [
      excludeModIds,
      minTier,
      minDropPct,
      minRarityPct,
      minPackPct,
      rarityFilter,
      corruptedFilter,
      regexLocale,
    ]
  );

  const vendorRegex = useMemo(
    () => buildVendorStashRegex(vendorIds, vendorMode, vendorNoCorrupt, regexLocale),
    [vendorIds, vendorMode, vendorNoCorrupt, regexLocale]
  );

  const activeRegex = subTab === 'waystone' ? waystoneRegex : vendorRegex;

  const handleCopy = async (text: string, id: string) => {
    if (!text) return;
    try {
      await copyClipboardText(text);
      setCopiedId(id);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
        copyTimerRef.current = null;
      }, 1400);
    } catch {
      // ignore clipboard errors gracefully
    }
  };

  const handleSelectArchetype = (nextArch: BuildArchetypeId) => {
    const nextFatal = getDefaultFatalIdsForArchetype(nextArch);
    setArchetype(nextArch);
    setExcludeModIds(nextFatal);
    saveWaystoneProfile({ archetype: nextArch, fatalModIds: nextFatal }, 'tools');
    setSyncedFlash(true);
    if (syncFlashTimerRef.current !== null) window.clearTimeout(syncFlashTimerRef.current);
    syncFlashTimerRef.current = window.setTimeout(() => {
      setSyncedFlash(false);
      syncFlashTimerRef.current = null;
    }, 1400);
  };

  const handleToggleWaystoneMod = (modId: string) => {
    const next = excludeModIds.includes(modId)
      ? excludeModIds.filter((id) => id !== modId)
      : [...excludeModIds, modId];
    setExcludeModIds(next);
    saveWaystoneProfile({ archetype, fatalModIds: next }, 'tools');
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
    const latest = loadRegexPresets();
    const saved = saveRegexPresets([nextPreset, ...latest]);
    setPresets(saved);
    setPresetName('');
  };

  const handleDeletePreset = (id: string) => {
    const latest = loadRegexPresets();
    const saved = saveRegexPresets(latest.filter((p) => p.id !== id));
    setPresets(saved);
  };

  const groupedWaystoneMods = useMemo(() => {
    const groups: Record<string, (typeof WAYSTONE_MOD_CATALOG)[number][]> = {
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
        damage: 'Dégâts monstres',
        defense: 'Pénétration & défenses',
        recovery: 'Récupération / régén',
        curse: 'Malédictions',
        ground: 'Sols dangereux',
      }
    : {
        damage: 'Monster damage',
        defense: 'Resistances & defenses',
        recovery: 'Recovery & regen',
        curse: 'Curses',
        ground: 'Hazard ground',
      };

  const renderSavedPresetsCard = (extraClass = '') => (
    <div
      className={`space-y-2.5 rounded-lg border border-line bg-surface p-4 ${extraClass}`}
    >
      <h2 className="font-display text-title font-semibold text-ink">
        {isFr ? 'Presets enregistrés' : 'Saved regex presets'}{' '}
        <span className="font-mono-num text-body font-normal text-ink-3">
          ({presets.length})
        </span>
      </h2>
      <div className="space-y-2">
        {presets.length === 0 ? (
          <div className="rounded-md border border-dashed border-line bg-inset p-4 text-center text-body text-ink-3">
            {isFr
              ? 'Aucun preset enregistré. Sauvegarde ta regex active pour y accéder depuis Ctrl+K.'
              : 'No saved presets yet. Save your active regex for instant access from Ctrl+K.'}
          </div>
        ) : (
          presets.map((p) => (
            <div
              key={p.id}
              className="rounded-md border border-line bg-inset p-2.5 transition-colors hover:border-line-strong"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 font-mono-num text-micro font-medium ${
                      p.kind === 'waystone'
                        ? 'bg-accent/15 text-accent-hi'
                        : 'bg-info/15 text-info-hi'
                    }`}
                  >
                    {p.kind === 'waystone' ? 'WS' : 'Stash'}
                  </span>
                  <span className="truncate text-body font-medium text-ink">{p.name}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleCopy(p.regex, p.id)}
                    className="nx-btn px-2 py-0.5 text-small"
                  >
                    {copiedId === p.id ? '✓' : isFr ? 'Copier' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    aria-label="Delete preset"
                    onClick={() => handleDeletePreset(p.id)}
                    className="rounded-md p-1 text-ink-3 transition-colors hover:bg-loss/14 hover:text-loss-hi"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div className="mt-1 truncate font-code text-small text-ink-3">{p.regex}</div>
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-ground p-4 text-body text-ink">
      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-lg border border-line bg-surface px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-title font-semibold text-ink">
            {isFr ? 'Regex Studio & Antisèches' : 'Regex Studio & Cheat Sheets'}
          </h1>
          <div className="nx-segment">
            {(
              [
                ['waystone', ShieldAlert, isFr ? 'Regex Waystones' : 'Waystone Regex'],
                ['vendor', Filter, 'Vendor & Stash'],
                ['cheatsheets', BookOpen, isFr ? 'Antisèches Endgame' : 'Endgame Cheat Sheets'],
              ] as const
            ).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`nx-segment-btn ${subTab === id ? 'nx-segment-btn-active' : ''}`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        <span className="hidden items-center gap-1.5 rounded-md border border-gain/25 bg-gain/10 px-2.5 py-1 text-body text-gain-hi md:inline-flex">
          <span className="h-1.5 w-1.5 rounded-full bg-gain" />
          {isFr
            ? `Synchronisé avec le Radar ${priceCheckHotkey}`
            : `Synced with ${priceCheckHotkey} Radar`}
        </span>
      </div>

      {/* Live Regex Output Card */}
      {subTab !== 'cheatsheets' && (
        <div className="shrink-0 rounded-lg border border-line bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-body">
              <span className="font-medium text-ink">
                {isFr
                  ? 'Regex prêt à coller dans PoE2 (Ctrl+F)'
                  : 'PoE2 in-game search regex (Ctrl+F)'}
              </span>
              <div
                className="flex items-center gap-0.5 rounded-md border border-line bg-inset p-0.5 font-mono-num text-small"
                title={
                  isFr
                    ? 'Langue du client de jeu Path of Exile 2 (tokens Regex localisés)'
                    : 'Path of Exile 2 game client language (localized Regex tokens)'
                }
              >
                {REGEX_LOCALES.map((loc) => (
                  <button
                    key={loc.code}
                    type="button"
                    onClick={() => handleChangeRegexLocale(loc.code)}
                    className={`rounded px-1.5 py-0.5 transition-colors ${
                      regexLocale === loc.code
                        ? 'bg-accent/20 font-semibold text-accent-hi'
                        : 'text-ink-3 hover:text-ink'
                    }`}
                  >
                    {loc.label}
                  </button>
                ))}
              </div>
              <span
                className={`rounded-md border px-2 py-0.5 font-mono-num text-small font-semibold ${
                  activeRegex.exceedsLimit
                    ? 'border-loss/45 bg-loss/14 text-loss-hi'
                    : activeRegex.length > 200
                      ? 'border-warn/40 bg-warn/14 text-warn-hi'
                      : 'border-gain/35 bg-gain/12 text-gain-hi'
                }`}
              >
                {activeRegex.length} / {POE2_REGEX_MAX_CHARS}
              </span>
              {activeRegex.exceedsLimit && (
                <span className="flex items-center gap-1 text-body text-loss-hi">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {isFr
                    ? 'Limite PoE2 de 250 caractères dépassée'
                    : 'Exceeds PoE2 250-character search limit'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder={isFr ? 'Nom du preset…' : 'Preset name…'}
                className="nx-input h-8 w-44 px-2.5 text-body"
              />
              <button
                type="button"
                onClick={handleSavePreset}
                disabled={!activeRegex.regex}
                className="nx-btn flex h-8 items-center gap-1.5 px-3 text-body"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                {isFr ? 'Sauver' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => void handleCopy(activeRegex.regex, 'active-main')}
                disabled={!activeRegex.regex}
                className="nx-btn-primary flex h-8 items-center gap-1.5 px-3.5 text-body"
              >
                {copiedId === 'active-main' ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === 'active-main'
                  ? isFr
                    ? 'Copié'
                    : 'Copied'
                  : isFr
                    ? 'Copier Regex'
                    : 'Copy Regex'}
              </button>
            </div>
          </div>

          <div className="mt-2.5 flex items-center gap-2 rounded-md border border-line bg-inset px-3.5 py-2.5 font-code text-lead text-accent-hi select-all">
            <span className="min-w-0 flex-1 break-all">
              {activeRegex.regex || (
                <span className="font-sans text-ink-3">
                  {isFr
                    ? 'Sélectionne des mods ou filtres ci-dessous pour générer le regex'
                    : 'Select mods or filters below to generate your PoE2 regex'}
                </span>
              )}
            </span>
          </div>

          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-veil-strong">
            <div
              style={{
                width: `${Math.min(100, (activeRegex.length / POE2_REGEX_MAX_CHARS) * 100)}%`,
              }}
              className={`h-full rounded-full transition-all ${
                activeRegex.exceedsLimit
                  ? 'bg-loss'
                  : activeRegex.length > 200
                    ? 'bg-warn'
                    : 'bg-gain'
              }`}
            />
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
        {subTab === 'waystone' && (
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
            {/* Left 8 cols */}
            <div className="space-y-3.5 lg:col-span-8">
              <div className="rounded-lg border border-line bg-surface p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-display text-title font-semibold text-ink">
                    {isFr
                      ? `Profil de build (synchronisé ${priceCheckHotkey})`
                      : `Build danger profile (synced to ${priceCheckHotkey})`}
                  </span>
                  <div className="flex items-center gap-2">
                    {syncedFlash && (
                      <span className="rounded-md bg-gain/14 px-2 py-0.5 text-small text-gain-hi">
                        ✓ {isFr ? 'Synchronisé' : 'Synced'}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setExcludeModIds([]);
                        saveWaystoneProfile({ archetype, fatalModIds: [] }, 'tools');
                      }}
                      className="nx-btn flex items-center gap-1 px-2.5 py-1 text-body"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {isFr ? 'Vider' : 'Clear'}
                    </button>
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {BUILD_ARCHETYPES.map((arch) => (
                    <button
                      key={arch.id}
                      type="button"
                      aria-pressed={archetype === arch.id}
                      onClick={() => handleSelectArchetype(arch.id)}
                      className={`rounded-md border px-3 py-1.5 text-body font-medium transition-colors ${
                        archetype === arch.id
                          ? 'border-accent/55 bg-accent/16 text-accent-hi'
                          : 'border-line bg-inset text-ink-2 hover:border-line-strong hover:text-ink'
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
                    className="rounded-lg border border-line bg-surface p-3.5"
                  >
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="text-lead font-medium text-ink-2">
                        {groupLabels[cat]}
                      </span>
                      <span className="font-mono-num text-small text-ink-3">
                        {mods.filter((m) => excludeModIds.includes(m.id)).length}/{mods.length}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {mods.map((m) => {
                        const checked = excludeModIds.includes(m.id);
                        return (
                          <label
                            key={m.id}
                            className={`flex cursor-pointer items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-body transition-colors ${
                              checked
                                ? 'border-loss/45 bg-loss/12 text-loss-hi'
                                : 'border-line bg-inset text-ink-2 hover:border-line-strong hover:text-ink'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleToggleWaystoneMod(m.id)}
                                className="shrink-0 accent-loss"
                              />
                              <span className="truncate">{isFr ? m.labelFr : m.labelEn}</span>
                            </span>
                            <code className="shrink-0 rounded bg-ground/80 px-1.5 py-0.5 font-mono-num text-micro text-ink-3">
                              !{m.tokensByLocale?.[regexLocale] ?? m.regexToken}
                            </code>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Right 4 cols */}
            <div className="space-y-3.5 lg:col-span-4">
              <div className="space-y-3 rounded-lg border border-line bg-surface p-4">
                <h2 className="font-display text-title font-semibold text-ink">
                  {isFr ? 'Seuils Tier & Juice' : 'Waystone tier & juice'}
                </h2>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-body text-ink-3">
                      {isFr ? 'Palier min (1–16)' : 'Min Tier (1–16)'}
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={16}
                      value={minTierStr}
                      onChange={(e) => setMinTierStr(e.target.value)}
                      onBlur={() => setMinTierStr(String(minTier))}
                      className="nx-input h-8 w-full px-2.5 font-mono-num text-body"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-body text-ink-3">
                      {isFr ? 'Drop Waystone min %' : 'Min Drop %'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      placeholder="0"
                      value={minDropStr}
                      onChange={(e) => setMinDropStr(e.target.value)}
                      className="nx-input h-8 w-full px-2.5 font-mono-num text-body placeholder:text-ink-3"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-body text-ink-3">
                      {isFr ? 'Rareté min %' : 'Min Rarity %'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={10}
                      placeholder="0"
                      value={minRarityStr}
                      onChange={(e) => setMinRarityStr(e.target.value)}
                      className="nx-input h-8 w-full px-2.5 font-mono-num text-body placeholder:text-ink-3"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-body text-ink-3">
                      {isFr ? 'Taille de packs min %' : 'Min Pack %'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={5}
                      placeholder="0"
                      value={minPackStr}
                      onChange={(e) => setMinPackStr(e.target.value)}
                      className="nx-input h-8 w-full px-2.5 font-mono-num text-body placeholder:text-ink-3"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-body text-ink-3">
                      {isFr ? 'Rareté' : 'Rarity'}
                    </span>
                    <select
                      value={rarityFilter}
                      onChange={(e) => setRarityFilter(e.target.value as typeof rarityFilter)}
                      className="nx-select h-8 w-full px-2.5 text-body"
                    >
                      <option value="any">{isFr ? 'Toutes' : 'Any'}</option>
                      <option value="rare">Rare</option>
                      <option value="magic">Magic</option>
                      <option value="normal">Normal</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-body text-ink-3">
                      {isFr ? 'Corrompu' : 'Corrupted'}
                    </span>
                    <select
                      value={corruptedFilter}
                      onChange={(e) => setCorruptedFilter(e.target.value as typeof corruptedFilter)}
                      className="nx-select h-8 w-full px-2.5 text-body"
                    >
                      <option value="any">{isFr ? 'Tous' : 'Any'}</option>
                      <option value="no">{isFr ? 'Non corrompu' : 'Uncorrupted'}</option>
                      <option value="yes">{isFr ? 'Corrompu' : 'Corrupted'}</option>
                    </select>
                  </label>
                </div>
              </div>

              {renderSavedPresetsCard()}
            </div>
          </div>
        )}

        {subTab === 'vendor' && (
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
            <div className="space-y-3.5 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-line bg-surface p-3.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-body font-medium text-ink-3">
                    {isFr ? 'Modèles :' : 'Presets:'}
                  </span>
                  {(
                    [
                      [
                        isFr ? 'Campagne Vitesse / +Niv / 2S' : 'Campaign MS+ / +Skills',
                        ['ms_any', 'skill_lvl', 'sockets_2'],
                      ],
                      [
                        isFr ? 'Recyclage (Châsses / Qualité)' : 'Salvage (Sockets / Quality)',
                        ['sockets_any', 'quality_any'],
                      ],
                      [
                        isFr ? 'Endgame Vie + Rés + Esprit' : 'Endgame Life + Res + Spirit',
                        ['max_life', 'ele_res', 'spirit'],
                      ],
                      [
                        isFr ? 'Bases Craft iLvl 81+' : 'iLvl 81+ Craft Bases',
                        ['ilvl_81', 'rarity_found'],
                      ],
                    ] as const
                  ).map(([name, ids]) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setVendorIds([...ids])}
                      className="nx-btn px-2.5 py-1 text-body"
                    >
                      {name}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2.5 text-body">
                  <div className="nx-segment">
                    <button
                      type="button"
                      onClick={() => setVendorMode('or')}
                      className={`rounded-[5px] px-2.5 py-1 text-small font-medium transition-colors ${
                        vendorMode === 'or'
                          ? 'bg-raised text-ink'
                          : 'text-ink-3 hover:text-ink'
                      }`}
                    >
                      {isFr ? 'Au moins un (OU)' : 'Match any (OR)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setVendorMode('and')}
                      className={`rounded-[5px] px-2.5 py-1 text-small font-medium transition-colors ${
                        vendorMode === 'and'
                          ? 'bg-raised text-ink'
                          : 'text-ink-3 hover:text-ink'
                      }`}
                    >
                      {isFr ? 'Tous (ET)' : 'Match all (AND)'}
                    </button>
                  </div>
                  <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-line bg-inset px-2.5 py-1 text-ink-2">
                    <input
                      type="checkbox"
                      checked={vendorNoCorrupt}
                      onChange={(e) => setVendorNoCorrupt(e.target.checked)}
                    />
                    {isFr ? 'Non corrompu' : '!Corrupted'}
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {VENDOR_STASH_TOKENS.map((tok) => {
                  const checked = vendorIds.includes(tok.id);
                  return (
                    <label
                      key={tok.id}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-body transition-colors ${
                        checked
                          ? 'border-accent/50 bg-accent/14 text-accent-hi'
                          : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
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
                          className="shrink-0"
                        />
                        <span className="truncate">{isFr ? tok.labelFr : tok.labelEn}</span>
                      </span>
                      <span className="shrink-0 rounded bg-veil px-1.5 py-0.5 font-mono-num text-micro text-ink-3">
                        {tok.group}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {renderSavedPresetsCard('lg:col-span-4')}
          </div>
        )}

        {subTab === 'cheatsheets' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {ENDGAME_CHEATSHEETS.map((sec) => (
              <section
                key={sec.id}
                className="rounded-lg border border-line bg-surface p-4"
              >
                <div className="border-b border-line pb-3">
                  <div className="flex items-center gap-2 font-display text-title font-semibold text-ink">
                    <BookOpen className="h-4 w-4 text-accent" />
                    {isFr ? sec.titleFr : sec.titleEn}
                  </div>
                  <p className="mt-1 text-body text-ink-3">
                    {isFr ? sec.subtitleFr : sec.subtitleEn}
                  </p>
                </div>
                <div className="mt-3 space-y-2.5">
                  {sec.entries.map((entry, idx) => (
                    <div
                      key={idx}
                      className={`rounded-md border border-line border-l-2 bg-inset px-3.5 py-2.5 ${
                        entry.tag === 'DANGER'
                          ? 'border-l-loss'
                          : entry.tag === 'S'
                            ? 'border-l-gain'
                            : 'border-l-accent'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono-num text-micro font-semibold ${
                            entry.tag === 'DANGER'
                              ? 'bg-loss/16 text-loss-hi'
                              : entry.tag === 'S'
                                ? 'bg-gain/16 text-gain-hi'
                                : 'bg-accent/16 text-accent-hi'
                          }`}
                        >
                          {entry.tag === 'S' ? 'S-Tier' : entry.tag}
                        </span>
                        <span className="font-medium text-ink">
                          {isFr ? entry.titleFr : entry.titleEn}
                        </span>
                      </div>
                      <p className="mt-1.5 text-body leading-relaxed text-ink-3">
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
