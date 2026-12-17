import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BRAND,
  analyzeFilterAgainstAlva,
  generateAlvaOverrideSnippet,
  getDictionary,
  parseLootFilter,
  rgbaToCss,
  type AlvaOverviewPayload,
  type LocalFilterSummary,
  type Locale,
} from '@poe2-nexus/shared';
import {
  AlertTriangle,
  Check,
  CloudUpload,
  Copy,
  FileCode2,
  Filter,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Volume2,
} from 'lucide-react';
import {
  isTauriRuntime,
  listLocalFilterSounds,
  listLocalFilters,
  pushPoeCloudFilter,
  readLocalFilter,
  saveLocalFilter,
} from '../../lib/bridge';

interface LootFiltersViewProps {
  poe2DocsPath: string;
  alvaOverview: AlvaOverviewPayload | null;
  oauthConnected: boolean;
  locale: Locale;
}

type FilterSubTab = 'inspector' | 'advisor' | 'linter' | 'editor';

const STARTER_FILTER = `# VERSION: 0.2.0
# TYPE: POE2-NEXUS-STARTER
# AUTHOR: PoE2 Nexus
# [[0100]] High-Value Currency
Show # Divine & Mirror
\tClass == "Stackable Currency"
\tBaseType == "Mirror of Kalandra" "Divine Orb" "Perfect Jeweller's Orb"
\tSetFontSize 45
\tSetTextColor 255 0 0 255
\tSetBorderColor 255 0 0 255
\tSetBackgroundColor 255 255 255 255
\tPlayAlertSound 6 300
\tPlayEffect Red
\tMinimapIcon 0 Red Star

Show # Exalted & Chaos
\tClass == "Stackable Currency"
\tBaseType == "Exalted Orb" "Chaos Orb" "Orb of Annulment" "Orb of Chance"
\tSetFontSize 40
\tSetTextColor 240 200 100 255
\tSetBorderColor 240 200 100 255
\tSetBackgroundColor 25 18 10 245
\tPlayAlertSound 1 260
\tPlayEffect Yellow
\tMinimapIcon 1 Yellow Circle
`;

export const LootFiltersView: React.FC<LootFiltersViewProps> = ({
  poe2DocsPath,
  alvaOverview,
  oauthConnected,
  locale,
}) => {
  const t = getDictionary(locale);

  const [subTab, setSubTab] = useState<FilterSubTab>('inspector');
  const [filters, setFilters] = useState<LocalFilterSummary[]>([]);
  const [sounds, setSounds] = useState<string[]>([]);
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const [rawText, setRawText] = useState('');
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<'all' | 'Show' | 'Hide' | 'sounds'>('all');
  const [visibleLimit, setVisibleLimit] = useState(120);
  const [banner, setBanner] = useState<string | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const activeFileRef = React.useRef<string | null>(null);
  activeFileRef.current = activeFileName;
  const rawTextRef = React.useRef('');
  rawTextRef.current = rawText;

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    try {
      const [list, snds] = await Promise.all([
        listLocalFilters(poe2DocsPath),
        listLocalFilterSounds(poe2DocsPath),
      ]);
      setFilters(list);
      setSounds(snds);
      if (!activeFileRef.current && list.length > 0) {
        const first = list[0].fileName;
        const content = await readLocalFilter(poe2DocsPath, first);
        setActiveFileName(first);
        setRawText(content);
      } else if (list.length === 0 && !rawTextRef.current) {
        setActiveFileName('PoE2_Nexus_Starter.filter');
        setRawText(STARTER_FILTER);
      }
    } catch (err) {
      setBanner(String(err));
    } finally {
      setLoading(false);
    }
  }, [poe2DocsPath]);

  useEffect(() => {
    setActiveFileName(null);
    setRawText('');
    activeFileRef.current = null;
    rawTextRef.current = '';
    void loadDirectory();
  }, [loadDirectory]);

  const handleSelectFilter = async (fileName: string) => {
    setLoading(true);
    try {
      const content = await readLocalFilter(poe2DocsPath, fileName);
      setActiveFileName(fileName);
      setRawText(content);
      setVisibleLimit(120);
      setBanner(null);
    } catch (err) {
      setBanner(String(err));
    } finally {
      setLoading(false);
    }
  };

  const parsed = useMemo(
    () => parseLootFilter(rawText, isTauriRuntime() ? sounds : undefined),
    [rawText, sounds]
  );

  const filteredBlocks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return parsed.blocks.filter((b) => {
      if (actionFilter === 'Show' && b.action !== 'Show') return false;
      if (actionFilter === 'Hide' && b.action !== 'Hide') return false;
      if (actionFilter === 'sounds' && !b.alertSound && !b.customSound && !b.playEffect) {
        return false;
      }
      if (!q) return true;
      return (
        b.baseTypes.some((x) => x.toLowerCase().includes(q)) ||
        b.classes.some((x) => x.toLowerCase().includes(q)) ||
        (b.section && b.section.toLowerCase().includes(q)) ||
        (b.comment && b.comment.toLowerCase().includes(q))
      );
    });
  }, [parsed.blocks, search, actionFilter]);

  const alvaAudit = useMemo(() => {
    if (!alvaOverview) return [];
    return analyzeFilterAgainstAlva(parsed, alvaOverview.items, 0.05, 45);
  }, [parsed, alvaOverview]);

  const overrideSnippet = useMemo(
    () => generateAlvaOverrideSnippet(alvaAudit, alvaOverview?.league || 'Conquerors of Wraeclast'),
    [alvaAudit, alvaOverview]
  );

  const errorCount = parsed.diagnostics.filter((d) => d.severity === 'error').length;
  const warnCount = parsed.diagnostics.filter((d) => d.severity === 'warning').length;

  const handleSave = async (textOverride?: string) => {
    const file = activeFileName || 'PoE2_Nexus_Custom.filter';
    const contentToSave = textOverride ?? rawText;
    try {
      const res = await saveLocalFilter(poe2DocsPath, file, contentToSave);
      setActiveFileName(file);
      activeFileRef.current = file;
      setBanner(
        res.backupPath
          ? `${t.filters.backupCreated} (${file})`
          : `Saved ${file} (${(res.bytes / 1024).toFixed(1)} KB)`
      );
      await loadDirectory();
    } catch (err) {
      setBanner(`Save failed: ${String(err)}`);
    }
  };

  const handleInjectAlvaOverride = async () => {
    if (!alvaOverview || alvaAudit.length === 0) return;
    // Replace any previously injected PoE2 Nexus Alva Override block instead of stacking duplicates
    const cleaned = rawText.replace(
      /^# === PoE2 Nexus — Live Alva Economy Override[\s\S]*?(?=\n(?:Show|Hide|Minimal|# VERSION:|# TYPE:|# ---)|$)\n*/m,
      ''
    );
    const updated = `${overrideSnippet}\n${cleaned.trimStart()}`;
    setRawText(updated);
    await handleSave(updated);
  };

  const handleCloudPush = async () => {
    if (!activeFileName) return;
    try {
      await pushPoeCloudFilter(
        activeFileName.replace(/\.filter$/i, ''),
        `Synced from PoE2 Nexus v${BRAND.version}`,
        rawText
      );
      setBanner(`Pushed "${activeFileName}" to your Path of Exile 2 account cloud filters.`);
    } catch (err) {
      setBanner(`Cloud sync error: ${String(err)}`);
    }
  };

  return (
    <div className="flex h-full w-full flex-col gap-3 overflow-hidden bg-[#0b0c10] p-3.5 text-xs">
      {/* Floating Modern Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-white/[0.06] bg-[#11131a] px-3.5 py-2 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-xs font-bold tracking-[0.14em] text-[#e4c580] uppercase">
            {t.filters.title}
          </h1>
          <div className="flex items-center gap-0.5 rounded-xl border border-white/[0.06] bg-[#0b0d13] p-0.5">
            {(['inspector', 'advisor', 'linter', 'editor'] as FilterSubTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setSubTab(tab)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-all ${
                  subTab === tab
                    ? 'bg-[#c8a258]/20 text-[#f6e6be] ring-1 ring-[#c8a258]/35'
                    : 'text-stone-400 hover:bg-white/[0.05] hover:text-stone-200'
                }`}
              >
                {tab === 'inspector'
                  ? `${t.filters.tabInspector} (${parsed.blocks.length})`
                  : tab === 'advisor'
                    ? `${t.filters.tabAdvisor} (${alvaAudit.length})`
                    : tab === 'linter'
                      ? `${t.filters.tabLinter} (${errorCount + warnCount})`
                      : t.filters.tabEditor}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {oauthConnected && (
            <button
              type="button"
              onClick={() => void handleCloudPush()}
              className="flex h-7.5 items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/15 px-3 text-[11px] font-medium text-sky-200 transition-all hover:bg-sky-500/25"
            >
              <CloudUpload className="h-3.5 w-3.5" />
              {t.filters.cloudSync}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const name = `PoE2_Nexus_${Date.now().toString().slice(-4)}.filter`;
              setActiveFileName(name);
              setRawText(STARTER_FILTER);
              setSubTab('editor');
            }}
            className="flex h-7.5 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 text-[11px] font-medium text-stone-200 transition-all hover:border-[#c8a258]/40 hover:bg-white/[0.07] hover:text-[#f6e6be]"
          >
            <Plus className="h-3.5 w-3.5" />
            {t.filters.newFilter}
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            className="nx-btn-gold flex h-7.5 items-center gap-1.5 rounded-lg px-3.5 text-[11px] font-semibold"
          >
            <Save className="h-3.5 w-3.5" />
            {t.filters.saveWithBackup}
          </button>
        </div>
      </div>

      {banner && (
        <div className="flex shrink-0 items-center justify-between rounded-xl border border-[#c8a258]/30 bg-[#1a160d] px-3.5 py-2 font-mono-num text-[11px] text-[#f2dfb3]">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="rounded-md px-1.5 text-stone-400 hover:bg-white/5 hover:text-white"
          >
            ×
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 gap-3 overflow-hidden">
        {/* Left Sidebar (272px): Floating Local Filters + Sounds Cards */}
        <aside className="flex w-[272px] shrink-0 flex-col gap-3 overflow-hidden">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-[#11131a] shadow-sm">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-3.5 py-2.5">
              <span className="flex items-center gap-1.5 font-mono-num text-[10.5px] font-semibold tracking-wider text-[#e4c580] uppercase">
                <Filter className="h-3.5 w-3.5" />
                {t.filters.localFilters} ({filters.length})
              </span>
              <button
                type="button"
                onClick={() => void loadDirectory()}
                className="rounded-lg p-1 text-stone-400 transition-colors hover:bg-white/[0.05] hover:text-[#e4c580]"
                title={t.filters.refreshDir}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {filters.length === 0 ? (
                <p className="rounded-xl bg-[#0c0e14] p-3 text-[11px] leading-relaxed text-stone-500">
                  {t.filters.noFilters}
                </p>
              ) : (
                filters.map((f) => {
                  const active = activeFileName === f.fileName;
                  return (
                    <button
                      key={f.fileName}
                      type="button"
                      onClick={() => void handleSelectFilter(f.fileName)}
                      className={`block w-full rounded-xl border px-3 py-2.5 text-left transition-all ${
                        active
                          ? 'border-[#c8a258]/45 bg-[#c8a258]/15'
                          : 'border-white/[0.04] bg-[#0c0e14] hover:border-white/12 hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="truncate font-semibold text-stone-100">{f.fileName}</div>
                      <div className="mt-1 flex flex-wrap gap-x-2 font-mono-num text-[10px] text-stone-500">
                        {f.strictness && <span className="text-[#e4c580]">{f.strictness}</span>}
                        <span>{f.ruleCount} rules</span>
                        <span>{(f.sizeBytes / 1024).toFixed(0)} KB</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Local Custom Sounds Card */}
          <div className="shrink-0 rounded-2xl border border-white/[0.06] bg-[#11131a] p-3.5 shadow-sm">
            <div className="mb-2 flex items-center gap-1.5 font-mono-num text-[10.5px] font-semibold text-stone-300 uppercase">
              <Volume2 className="h-3.5 w-3.5 text-[#c8a258]" />
              {t.filters.soundsDetected} ({sounds.length})
            </div>
            {sounds.length === 0 ? (
              <p className="text-[10.5px] text-stone-500">No local .mp3/.wav detected.</p>
            ) : (
              <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                {sounds.map((s) => (
                  <span
                    key={s}
                    className="rounded-lg border border-white/[0.07] bg-[#0c0e14] px-2 py-0.5 font-mono-num text-[9.5px] text-stone-300"
                  >
                    {s}
                  </span>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Right Main Workspace Card */}
        <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-[#11131a] shadow-sm">
          {/* Active Filter Metadata Ribbon */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0e1017] px-4 py-2.5 font-mono-num text-[10.5px] text-stone-400">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-semibold text-[#f2dfb3]">{activeFileName || '—'}</span>
              {parsed.meta.author && <span className="text-stone-500">by {parsed.meta.author}</span>}
              {parsed.meta.type && (
                <span className="rounded-full bg-[#c8a258]/15 px-2 py-0.5 text-[10px] text-[#f2dfb3] ring-1 ring-[#c8a258]/30">
                  {parsed.meta.type}
                </span>
              )}
              {parsed.meta.version && <span className="text-stone-500">v{parsed.meta.version}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] text-emerald-300">
                Show {parsed.showCount}
              </span>
              <span className="rounded-full bg-white/[0.05] px-2 py-0.5 text-[10px] text-stone-400">
                Hide {parsed.hideCount}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] ${
                  errorCount > 0 ? 'bg-rose-500/15 text-rose-300' : 'bg-white/[0.04] text-stone-500'
                }`}
              >
                {t.filters.errorsCount}: {errorCount}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] ${
                  warnCount > 0 ? 'bg-amber-500/15 text-amber-300' : 'bg-white/[0.04] text-stone-500'
                }`}
              >
                {t.filters.warningsCount}: {warnCount}
              </span>
            </div>
          </div>

          {subTab === 'inspector' && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#101219] px-3.5 py-2">
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-stone-500" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t.filters.searchPlaceholder}
                    className="nx-input h-7.5 w-[280px] pr-2.5 pl-8 text-[11px]"
                  />
                </div>
                <div className="flex items-center gap-0.5 rounded-xl border border-white/[0.06] bg-[#0b0d13] p-0.5">
                  {(
                    [
                      ['all', 'All'],
                      ['Show', t.filters.onlyShow],
                      ['Hide', t.filters.onlyHide],
                      ['sounds', t.filters.onlySounds],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActionFilter(id)}
                      className={`whitespace-nowrap rounded-lg px-2.5 py-1 font-mono-num text-[10.5px] font-medium transition-all ${
                        actionFilter === id
                          ? 'bg-[#c8a258]/20 text-[#f6e6be] ring-1 ring-[#c8a258]/35'
                          : 'text-stone-400 hover:bg-white/[0.04] hover:text-stone-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
                {filteredBlocks.slice(0, visibleLimit).map((b) => {
                  const previewLabel =
                    b.baseTypes[0] || b.classes[0] || b.comment || b.section || `${b.action} Rule`;
                  const bg = rgbaToCss(b.backgroundColor, 'rgba(12, 12, 14, 0.92)');
                  const fg = rgbaToCss(
                    b.textColor,
                    b.action === 'Hide' ? 'rgba(120,113,108,0.8)' : 'rgba(235,220,185,1)'
                  );
                  const bd = rgbaToCss(b.borderColor, 'rgba(200, 162, 88, 0.45)');
                  return (
                    <div
                      key={b.index}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-[#0c0e14] px-3.5 py-2.5 transition-colors hover:border-white/12 hover:bg-[#10131c]"
                    >
                      <div className="min-w-[200px] flex-1">
                        <div className="flex items-center gap-2 font-mono-num text-[10.5px]">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[9.5px] font-semibold uppercase ${
                              b.action === 'Show'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-white/[0.06] text-stone-400'
                            }`}
                          >
                            {b.action}
                          </span>
                          <span className="text-stone-500">L{b.lineStart}</span>
                          {b.section && <span className="truncate text-[#e4c580]">{b.section}</span>}
                          {b.comment && <span className="truncate text-stone-500">#{b.comment}</span>}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-mono-num text-[10.5px] text-stone-300">
                          {b.classes.length > 0 && (
                            <span className="text-sky-300">Class: {b.classes.slice(0, 4).join(', ')}</span>
                          )}
                          {b.baseTypes.length > 0 && (
                            <span className="text-stone-200">
                              BaseType: {b.baseTypes.slice(0, 5).join(', ')}
                              {b.baseTypes.length > 5 ? ` (+${b.baseTypes.length - 5})` : ''}
                            </span>
                          )}
                          {b.rarity && <span className="text-amber-200">Rarity {b.rarity}</span>}
                        </div>
                      </div>

                      {/* Authentic PoE2 Drop Label Preview */}
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {b.playEffect && (
                          <span className="whitespace-nowrap rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 font-mono-num text-[9.5px] text-amber-200 uppercase">
                            Beam: {b.playEffect}
                          </span>
                        )}
                        {(b.customSound || b.alertSound) && (
                          <span className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 font-mono-num text-[9.5px] text-sky-200">
                            <Volume2 className="h-3 w-3 shrink-0" />
                            {b.customSound || b.alertSound}
                          </span>
                        )}
                        <div
                          style={{
                            backgroundColor: bg,
                            color: fg,
                            borderColor: bd,
                            fontSize: `${Math.max(10, Math.min(16, Math.round((b.fontSize || 32) * 0.36)))}px`,
                          }}
                          className="rounded-md border px-2.5 py-1 font-display font-semibold tracking-wide whitespace-nowrap shadow"
                        >
                          {previewLabel}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {filteredBlocks.length > visibleLimit && (
                  <div className="pt-2 text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((n) => n + 150)}
                      className="nx-btn-gold rounded-lg px-4 py-1.5 text-[11px] font-semibold"
                    >
                      Show more ({filteredBlocks.length - visibleLimit} remaining)
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {subTab === 'advisor' && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#15130f] px-4 py-2.5">
                <span className="flex items-center gap-2 text-[11px] text-stone-300">
                  <Sparkles className="h-3.5 w-3.5 text-[#e4c580]" />
                  {t.filters.advisorHint}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(overrideSnippet);
                      setCopiedSnippet(true);
                      setTimeout(() => setCopiedSnippet(false), 1500);
                    }}
                    className="flex h-7.5 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 text-[11px] font-medium text-stone-200 transition-all hover:border-[#c8a258]/40 hover:text-[#f6e6be]"
                  >
                    {copiedSnippet ? <Check className="h-3.5 w-3.5 text-[#3db885]" /> : <Copy className="h-3.5 w-3.5" />}
                    {t.filters.copySnippet}
                  </button>
                  <button
                    type="button"
                    disabled={!alvaOverview || alvaAudit.length === 0}
                    onClick={() => void handleInjectAlvaOverride()}
                    className="nx-btn-gold flex h-7.5 items-center gap-1.5 rounded-lg px-3 text-[11px] font-semibold disabled:opacity-40"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {t.filters.injectAlva}
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-[#0c0e14]">
                  <table className="w-full border-collapse text-left">
                    <thead className="sticky top-0 bg-[#10121a] font-mono-num text-[10px] text-stone-400 uppercase">
                      <tr className="border-b border-white/[0.06]">
                        <th className="px-3.5 py-2.5">Item</th>
                        <th className="px-3.5 py-2.5">Category</th>
                        <th className="px-3.5 py-2.5 text-right">Price (Div)</th>
                        <th className="px-3.5 py-2.5 text-right">24h Vol</th>
                        <th className="px-3.5 py-2.5">Filter Status</th>
                        <th className="px-3.5 py-2.5 text-right">Rule Line</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono-num text-[11px]">
                      {alvaAudit.map((row) => (
                        <tr
                          key={row.itemId}
                          className="border-b border-white/[0.04] transition-colors last:border-b-0 hover:bg-white/[0.03]"
                        >
                          <td className="px-3.5 py-2 font-sans font-medium text-stone-100">{row.name}</td>
                          <td className="px-3.5 py-2 text-stone-400">{row.category}</td>
                          <td className="px-3.5 py-2 text-right font-semibold text-[#e4c580]">
                            {row.priceInDivine.toFixed(2)}
                          </td>
                          <td className="px-3.5 py-2 text-right text-stone-400">
                            {row.volume24hDivine.toFixed(0)} Div
                          </td>
                          <td className="px-3.5 py-2">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                row.status === 'highlighted'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : row.status === 'hidden'
                                    ? 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/35'
                                    : row.status === 'shown'
                                      ? 'bg-amber-500/15 text-amber-200'
                                      : 'bg-white/[0.06] text-stone-400'
                              }`}
                            >
                              {row.status === 'highlighted'
                                ? t.filters.statusHighlighted
                                : row.status === 'hidden'
                                  ? t.filters.statusHidden
                                  : row.status === 'shown'
                                    ? t.filters.statusShown
                                    : t.filters.statusUnmatched}
                            </span>
                          </td>
                          <td className="px-3.5 py-2 text-right text-stone-500">
                            {row.matchedBlockLine ? `L${row.matchedBlockLine}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {subTab === 'linter' && (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {parsed.diagnostics.length === 0 ? (
                <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4 text-emerald-200">
                  <Check className="h-4 w-4 shrink-0" />
                  <span>0 errors & 0 warnings across {parsed.blocks.length} rules.</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {parsed.diagnostics.map((d, idx) => (
                    <div
                      key={idx}
                      className={`flex items-center gap-2.5 rounded-xl border border-l-2 px-3.5 py-2.5 font-mono-num text-[11px] ${
                        d.severity === 'error'
                          ? 'border-rose-500/20 border-l-rose-500 bg-rose-500/10 text-rose-200'
                          : 'border-amber-500/20 border-l-amber-400 bg-amber-500/10 text-amber-200'
                      }`}
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span className="w-12 shrink-0 text-stone-400">L{d.line}</span>
                      <span>{d.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {subTab === 'editor' && (
            <div className="flex min-h-0 flex-1 flex-col p-3.5">
              <div className="mb-2 flex items-center gap-1.5 font-mono-num text-[10.5px] text-stone-400 uppercase">
                <FileCode2 className="h-3.5 w-3.5 text-[#c8a258]" />
                Raw PoE2 .filter source ({rawText.length.toLocaleString()} bytes)
              </div>
              <textarea
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                spellCheck={false}
                className="nx-input min-h-0 flex-1 resize-none rounded-xl bg-[#090b10] p-3.5 font-mono-num text-[11px] leading-relaxed text-stone-200"
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
