import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  BRAND,
  analyzeFilterAgainstAlva,
  generateAlvaOverrideSnippet,
  generateBuildGearFilterSnippet,
  getDictionary,
  parseLootFilter,
  parsePoe2ClipboardItem,
  rateBuildGear,
  replaceAlvaOverrideBlock,
  replaceBuildGearOverrideBlock,
  rgbaToCss,
  simulateFilterForItem,
  type AlvaOverviewPayload,
  type LocalFilterSummary,
  type Locale,
  type Pob2BuildDetail,
} from '@poe2-nexus/shared';
import {
  AlertTriangle,
  Check,
  Clipboard,
  CloudUpload,
  Coins,
  Copy,
  FileCode2,
  Filter,
  FlaskConical,
  Plus,
  RefreshCw,
  Save,
  Search,
  Shield,
  Volume2,
} from 'lucide-react';
import {
  copyClipboardText,
  getActivePob2Build,
  isTauriRuntime,
  listLocalFilterSounds,
  listLocalFilters,
  pushPoeCloudFilter,
  readClipboardText,
  readLocalFilter,
  saveLocalFilter,
  subscribeTauriEvent,
} from '../../lib/bridge';

interface LootFiltersViewProps {
  poe2DocsPath: string;
  alvaOverview: AlvaOverviewPayload | null;
  oauthConnected: boolean;
  locale: Locale;
}

type FilterSubTab = 'inspector' | 'advisor' | 'linter' | 'simulator' | 'editor';

const SIM_SAMPLE_ITEMS: readonly { labelEn: string; labelFr: string; raw: string }[] = [
  {
    labelEn: 'Divine Orb',
    labelFr: 'Orbe Divin',
    raw: `Item Class: Stackable Currency
Rarity: Currency
Divine Orb
--------
Stack Size: 1/10`,
  },
  {
    labelEn: 'Rare Ring iLvl 82',
    labelFr: 'Anneau Rare iLvl 82',
    raw: `Item Class: Rings
Rarity: Rare
Storm Band
Breach Ring
--------
Item Level: 82
--------
+88 to maximum Life
+42% to Fire Resistance`,
  },
  {
    labelEn: 'Waystone T15',
    labelFr: 'Pierre de voie T15',
    raw: `Item Class: Waystones
Rarity: Rare
Dread Path
Waystone (Tier 15)
--------
Waystone Tier: 15
Item Level: 82`,
  },
];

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
  const isFr = locale === 'fr';

  const [subTab, setSubTab] = useState<FilterSubTab>('inspector');
  const [filters, setFilters] = useState<LocalFilterSummary[]>([]);
  const [sounds, setSounds] = useState<string[]>([]);
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const [rawText, setRawText] = useState('');
  const [savedText, setSavedText] = useState('');
  const [dirLoading, setDirLoading] = useState(false);
  const [fileLoading, setFileLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pushingCloud, setPushingCloud] = useState(false);

  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<'all' | 'Show' | 'Hide' | 'sounds'>('all');
  const [visibleLimit, setVisibleLimit] = useState(120);
  const [banner, setBanner] = useState<string | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [activePob2Build, setActivePob2Build] = useState<Pob2BuildDetail | null>(null);
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);
  const [previewDiffMode, setPreviewDiffMode] = useState<'alva' | 'pob2' | null>(null);
  const [simRawText, setSimRawText] = useState<string>(SIM_SAMPLE_ITEMS[0].raw);
  const [simError, setSimError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<
    { kind: 'select'; fileName: string } | { kind: 'new' } | null
  >(null);

  const mountedRef = useRef(true);
  const dirSeqRef = useRef(0);
  const selectSeqRef = useRef(0);
  const copiedTimerRef = useRef<number | null>(null);
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingJumpLineRef = useRef<number | null>(null);
  const activeFileRef = useRef<string | null>(null);
  activeFileRef.current = activeFileName;
  const rawTextRef = useRef('');
  rawTextRef.current = rawText;

  const isDirty = rawText !== savedText;
  const loading = dirLoading || fileLoading;

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    const loadBuild = () => {
      void getActivePob2Build()
        .then((res) => {
          if (active) setActivePob2Build(res?.build ?? null);
        })
        .catch(() => {});
    };
    loadBuild();
    let unsub: (() => void) | null = null;
    void subscribeTauriEvent('nexus://pob2-build-updated', () => {
      if (active) loadBuild();
    })
      .then((fn) => {
        if (!active) fn();
        else unsub = fn;
      })
      .catch(() => {});
    return () => {
      active = false;
      mountedRef.current = false;
      if (unsub) unsub();
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const loadDirectory = useCallback(async () => {
    const seq = ++dirSeqRef.current;
    const selectSeqAtStart = selectSeqRef.current;
    setDirLoading(true);
    try {
      const [list, snds] = await Promise.all([
        listLocalFilters(poe2DocsPath),
        listLocalFilterSounds(poe2DocsPath),
      ]);
      if (!mountedRef.current || seq !== dirSeqRef.current) return;
      setFilters(list);
      setSounds(snds);
      if (!activeFileRef.current && list.length > 0 && selectSeqRef.current === selectSeqAtStart) {
        const first = list[0].fileName;
        const content = await readLocalFilter(poe2DocsPath, first);
        if (
          !mountedRef.current ||
          seq !== dirSeqRef.current ||
          selectSeqRef.current !== selectSeqAtStart ||
          activeFileRef.current
        ) {
          return;
        }
        setActiveFileName(first);
        setRawText(content);
        setSavedText(content);
      } else if (list.length === 0 && !rawTextRef.current && !activeFileRef.current) {
        setActiveFileName('PoE2_Nexus_Starter.filter');
        setRawText(STARTER_FILTER);
        setSavedText(STARTER_FILTER);
      }
    } catch (err) {
      if (mountedRef.current && seq === dirSeqRef.current) setBanner(String(err));
    } finally {
      if (mountedRef.current && seq === dirSeqRef.current) setDirLoading(false);
    }
  }, [poe2DocsPath]);

  useEffect(() => {
    setActiveFileName(null);
    setRawText('');
    setSavedText('');
    setPendingAction(null);
    activeFileRef.current = null;
    rawTextRef.current = '';
    void loadDirectory();
  }, [loadDirectory]);

  const executeSelectFilter = async (fileName: string) => {
    const seq = ++selectSeqRef.current;
    setFileLoading(true);
    setPendingAction(null);
    try {
      const content = await readLocalFilter(poe2DocsPath, fileName);
      if (!mountedRef.current || seq !== selectSeqRef.current) return;
      setActiveFileName(fileName);
      setRawText(content);
      setSavedText(content);
      setVisibleLimit(120);
      setHighlightedLine(null);
      setPreviewDiffMode(null);
      setBanner(null);
    } catch (err) {
      if (mountedRef.current && seq === selectSeqRef.current) setBanner(String(err));
    } finally {
      if (mountedRef.current && seq === selectSeqRef.current) setFileLoading(false);
    }
  };

  const handleSelectFilter = (fileName: string) => {
    if (fileName === activeFileName) return;
    if (isDirty) {
      setPendingAction({ kind: 'select', fileName });
      return;
    }
    void executeSelectFilter(fileName);
  };

  const executeNewFilter = () => {
    const name = `PoE2_Nexus_${Date.now().toString().slice(-4)}.filter`;
    setPendingAction(null);
    setActiveFileName(name);
    setRawText(STARTER_FILTER);
    setSavedText('');
    setHighlightedLine(null);
    setPreviewDiffMode(null);
    setSubTab('editor');
  };

  const handleJumpToLine = useCallback((lineNumber: number) => {
    if (!Number.isFinite(lineNumber) || lineNumber < 1) return;
    pendingJumpLineRef.current = lineNumber;
    setHighlightedLine(lineNumber);
    setSubTab('editor');
  }, []);

  // Scroll & select target line once the raw editor textarea is mounted
  useEffect(() => {
    if (subTab !== 'editor' || pendingJumpLineRef.current === null) return;
    const targetLine = pendingJumpLineRef.current;
    pendingJumpLineRef.current = null;
    const raf = window.requestAnimationFrame(() => {
      const el = editorTextareaRef.current;
      if (!el) return;
      const lines = rawTextRef.current.split(/\r?\n/);
      const clampedLine = Math.max(1, Math.min(lines.length, targetLine));
      let start = 0;
      for (let i = 0; i < clampedLine - 1; i++) {
        start += lines[i].length + 1;
      }
      const end = start + (lines[clampedLine - 1]?.length ?? 0);
      el.focus();
      el.setSelectionRange(start, end);
      const computedLh = parseFloat(window.getComputedStyle(el).lineHeight);
      const lineHeight = Number.isFinite(computedLh) && computedLh > 0 ? computedLh : 18.4;
      el.scrollTop = Math.max(0, (clampedLine - 5) * lineHeight);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [subTab, highlightedLine]);

  const deferredRawText = useDeferredValue(rawText);

  const parsed = useMemo(
    () => parseLootFilter(deferredRawText, isTauriRuntime() ? sounds : undefined),
    [deferredRawText, sounds]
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
    () =>
      generateAlvaOverrideSnippet(alvaAudit, alvaOverview?.league || 'Conquerors of Wraeclast'),
    [alvaAudit, alvaOverview]
  );

  const pob2FilterPlan = useMemo(() => {
    if (!activePob2Build || activePob2Build.items.length === 0) {
      return { snippet: '', recommendations: [] };
    }
    const ratings = rateBuildGear(activePob2Build.items, activePob2Build.level);
    return generateBuildGearFilterSnippet(
      activePob2Build.name,
      activePob2Build.level,
      ratings.map((r) => ({
        slot: r.slot,
        baseType: r.baseType,
        scorePct: r.scorePct,
        rarity: r.rarity,
        skipReason: r.skipReason,
      }))
    );
  }, [activePob2Build]);

  const { errorCount, warnCount } = useMemo(() => {
    let errors = 0;
    let warns = 0;
    for (const d of parsed.diagnostics) {
      if (d.severity === 'error') errors++;
      else warns++;
    }
    return { errorCount: errors, warnCount: warns };
  }, [parsed.diagnostics]);

  const overrideDiffPreview = useMemo(() => {
    if (!previewDiffMode) return null;
    const isAlva = previewDiffMode === 'alva';
    const nextSnippet = isAlva ? overrideSnippet.trim() : pob2FilterPlan.snippet.trim();
    if (!nextSnippet) return null;
    const startMarker = isAlva
      ? '# === POE2-NEXUS-ALVA-OVERRIDE-START ==='
      : '# === POE2-NEXUS-BUILD-GEAR-START ===';
    const endMarker = isAlva
      ? '# === POE2-NEXUS-ALVA-OVERRIDE-END ==='
      : '# === POE2-NEXUS-BUILD-GEAR-END ===';
    const startIdx = rawText.indexOf(startMarker);
    const endIdx = startIdx >= 0 ? rawText.indexOf(endMarker, startIdx) : -1;
    const previousBlock =
      startIdx >= 0 && endIdx >= 0
        ? rawText.slice(startIdx, endIdx + endMarker.length).trim()
        : null;
    return {
      mode: previewDiffMode,
      previousBlock,
      nextBlock: nextSnippet,
    };
  }, [previewDiffMode, overrideSnippet, pob2FilterPlan.snippet, rawText]);

  const handleSave = async (textOverride?: string): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    const file = activeFileName || 'PoE2_Nexus_Custom.filter';
    const contentToSave = textOverride ?? rawText;
    try {
      const res = await saveLocalFilter(poe2DocsPath, file, contentToSave);
      if (!mountedRef.current) return false;
      setActiveFileName(file);
      activeFileRef.current = file;
      setSavedText(contentToSave);
      setBanner(
        res.backupPath
          ? `${t.filters.backupCreated} (${file})`
          : isFr
            ? `${file} sauvegardé (${(res.bytes / 1024).toFixed(1)} Ko)`
            : `Saved ${file} (${(res.bytes / 1024).toFixed(1)} KB)`
      );
      await loadDirectory();
      return true;
    } catch (err) {
      if (mountedRef.current) {
        setBanner(
          isFr ? `Échec de la sauvegarde : ${String(err)}` : `Save failed: ${String(err)}`
        );
      }
      return false;
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const handleInjectAlvaOverride = async () => {
    if (!alvaOverview || alvaAudit.length === 0 || !overrideSnippet.trim() || saving) return;
    const updated = replaceAlvaOverrideBlock(rawText, overrideSnippet);
    const saved = await handleSave(updated);
    if (saved && mountedRef.current) {
      setRawText(updated);
      setPreviewDiffMode(null);
    }
  };

  const handleInjectPob2Bases = async () => {
    if (!pob2FilterPlan.snippet.trim() || saving) return;
    const updated = replaceBuildGearOverrideBlock(rawText, pob2FilterPlan.snippet);
    const saved = await handleSave(updated);
    if (saved && mountedRef.current) {
      setRawText(updated);
      setPreviewDiffMode(null);
    }
  };

  const handleCloudPush = async () => {
    if (!activeFileName || pushingCloud) return;
    setPushingCloud(true);
    try {
      await pushPoeCloudFilter(
        activeFileName.replace(/\.filter$/i, ''),
        `Synced from PoE2 Nexus v${BRAND.version}`,
        rawText
      );
      if (mountedRef.current) {
        setBanner(
          isFr
            ? `« ${activeFileName} » envoyé vers tes filtres cloud Path of Exile 2.`
            : `Pushed "${activeFileName}" to your Path of Exile 2 account cloud filters.`
        );
      }
    } catch (err) {
      if (mountedRef.current) {
        setBanner(
          isFr ? `Erreur Cloud : ${String(err)}` : `Cloud sync error: ${String(err)}`
        );
      }
    } finally {
      if (mountedRef.current) setPushingCloud(false);
    }
  };

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-[#111110] p-4 text-xs text-[#ece9e2]">
      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-[14px] font-semibold text-[#ece9e2]">
            {t.filters.title}
          </h1>
          <div className="nx-segment">
            {(['inspector', 'advisor', 'linter', 'simulator', 'editor'] as FilterSubTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setSubTab(tab)}
                className={`nx-segment-btn ${subTab === tab ? 'nx-segment-btn-active' : ''}`}
              >
                {tab === 'inspector'
                  ? `${t.filters.tabInspector} (${parsed.blocks.length})`
                  : tab === 'advisor'
                    ? `${t.filters.tabAdvisor} (${alvaAudit.length})`
                    : tab === 'linter'
                      ? `${t.filters.tabLinter} (${errorCount + warnCount})`
                      : tab === 'simulator'
                        ? isFr
                          ? 'Simulateur'
                          : 'Simulator'
                        : t.filters.tabEditor}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {oauthConnected && (
            <button
              type="button"
              disabled={pushingCloud}
              onClick={() => void handleCloudPush()}
              className="flex h-8 items-center gap-1.5 rounded-md border border-[#6b9bc3]/40 bg-[#6b9bc3]/14 px-3 text-[11.5px] font-medium text-[#9bc4e6] transition-colors hover:bg-[#6b9bc3]/22 disabled:opacity-45"
            >
              <CloudUpload className="h-3.5 w-3.5" />
              {t.filters.cloudSync}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (isDirty) {
                setPendingAction({ kind: 'new' });
              } else {
                executeNewFilter();
              }
            }}
            className="nx-btn flex h-8 items-center gap-1.5 px-2.5 text-[11.5px]"
          >
            <Plus className="h-3.5 w-3.5" />
            {t.filters.newFilter}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="nx-btn-primary flex h-8 items-center gap-1.5 px-3.5 text-[11.5px]"
          >
            <Save className="h-3.5 w-3.5" />
            {t.filters.saveWithBackup}
            {isDirty && (
              <span className="h-1.5 w-1.5 rounded-full bg-[#eed49f]" aria-label="Unsaved changes" />
            )}
          </button>
        </div>
      </div>

      {pendingAction && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-[#d69a47]/45 bg-[#d69a47]/12 px-3.5 py-2 text-[11.5px] text-[#ecc280]">
          <span>
            {isFr
              ? 'Modifications non sauvegardées sur le filtre actif — continuer et les ignorer ?'
              : 'You have unsaved edits on the active filter — discard them and continue?'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPendingAction(null)}
              className="nx-btn h-7 px-2.5 text-[11px]"
            >
              {isFr ? 'Annuler' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (pendingAction.kind === 'new') executeNewFilter();
                else void executeSelectFilter(pendingAction.fileName);
              }}
              className="rounded-md border border-[#d85c5c]/50 bg-[#d85c5c]/20 px-2.5 py-1 text-[11px] font-semibold text-[#f2b3b3] hover:bg-[#d85c5c]/30"
            >
              {isFr ? 'Ignorer les modifications' : 'Discard & Continue'}
            </button>
          </div>
        </div>
      )}

      {banner && (
        <div className="flex shrink-0 items-center justify-between rounded-lg border border-[#c99c5e]/35 bg-[#1a1a18] px-3.5 py-2 text-[11.5px] text-[#eed49f]">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="rounded-md px-1.5 text-[#938e85] hover:bg-[rgba(245,240,230,0.06)] hover:text-[#ece9e2]"
          >
            ×
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 gap-3.5 overflow-hidden">
        {/* Left Sidebar (272px) */}
        <aside className="flex w-[272px] shrink-0 flex-col gap-3.5 overflow-hidden">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18]">
            <div className="flex items-center justify-between border-b border-[rgba(245,240,230,0.08)] px-3.5 py-2.5">
              <span className="flex items-center gap-1.5 text-[12px] font-medium text-[#ece9e2]">
                <Filter className="h-3.5 w-3.5 text-[#c99c5e]" />
                {t.filters.localFilters} ({filters.length})
              </span>
              <button
                type="button"
                onClick={() => void loadDirectory()}
                className="rounded-md p-1 text-[#938e85] transition-colors hover:bg-[rgba(245,240,230,0.06)] hover:text-[#ece9e2]"
                title={t.filters.refreshDir}
                aria-label={t.filters.refreshDir}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {filters.length === 0 ? (
                <p className="rounded-md bg-[#131311] p-3 text-[11.5px] leading-relaxed text-[#747068]">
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
                      className={`block w-full rounded-md border px-3 py-2 text-left transition-colors ${
                        active
                          ? 'border-[#c99c5e]/45 bg-[#c99c5e]/12'
                          : 'border-[rgba(245,240,230,0.06)] bg-[#131311] hover:border-[rgba(245,240,230,0.14)]'
                      }`}
                    >
                      <div className="truncate font-medium text-[#ece9e2]">{f.fileName}</div>
                      <div className="mt-1 flex flex-wrap gap-x-2 font-mono-num text-[10px] text-[#747068]">
                        {f.strictness && (
                          <span className="font-sans text-[#c99c5e]">{f.strictness}</span>
                        )}
                        <span>{f.ruleCount} rules</span>
                        <span>{(f.sizeBytes / 1024).toFixed(0)} KB</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="shrink-0 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-[11.5px] font-medium text-[#b5b0a6]">
              <Volume2 className="h-3.5 w-3.5 text-[#c99c5e]" />
              {t.filters.soundsDetected} ({sounds.length})
            </div>
            {sounds.length === 0 ? (
              <p className="text-[11px] text-[#747068]">
                {isFr ? 'Aucun fichier .mp3/.wav local détecté.' : 'No local .mp3/.wav detected.'}
              </p>
            ) : (
              <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                {sounds.map((s) => (
                  <span
                    key={s}
                    className="rounded border border-[rgba(245,240,230,0.08)] bg-[#131311] px-2 py-0.5 font-mono-num text-[10px] text-[#b5b0a6]"
                  >
                    {s}
                  </span>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Right Main Workspace */}
        <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18]">
          {/* Active Filter Metadata Ribbon */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[rgba(245,240,230,0.08)] bg-[#161614] px-4 py-2.5 font-mono-num text-[11px] text-[#938e85]">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-sans font-semibold text-[#ece9e2]">
                {activeFileName || '—'}
              </span>
              {parsed.meta.author && (
                <span className="font-sans text-[#747068]">
                  {isFr ? 'par' : 'by'} {parsed.meta.author}
                </span>
              )}
              {parsed.meta.type && (
                <span className="rounded-md border border-[#c99c5e]/35 bg-[#c99c5e]/12 px-2 py-0.5 text-[10px] text-[#eed49f]">
                  {parsed.meta.type}
                </span>
              )}
              {parsed.meta.version && <span className="text-[#747068]">v{parsed.meta.version}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-[#4eae80]/14 px-2 py-0.5 text-[10.5px] text-[#7fd1a8]">
                Show {parsed.showCount}
              </span>
              <span className="rounded-md bg-[rgba(245,240,230,0.06)] px-2 py-0.5 text-[10.5px] text-[#938e85]">
                Hide {parsed.hideCount}
              </span>
              <span
                className={`rounded-md px-2 py-0.5 text-[10.5px] ${
                  errorCount > 0
                    ? 'bg-[#d85c5c]/16 text-[#f0a5a5]'
                    : 'bg-[rgba(245,240,230,0.04)] text-[#747068]'
                }`}
              >
                {t.filters.errorsCount}: {errorCount}
              </span>
              <span
                className={`rounded-md px-2 py-0.5 text-[10.5px] ${
                  warnCount > 0
                    ? 'bg-[#d69a47]/16 text-[#ecc280]'
                    : 'bg-[rgba(245,240,230,0.04)] text-[#747068]'
                }`}
              >
                {t.filters.warningsCount}: {warnCount}
              </span>
            </div>
          </div>

          {subTab === 'inspector' && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[rgba(245,240,230,0.08)] bg-[#181816] px-4 py-2">
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#747068]" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t.filters.searchPlaceholder}
                    className="nx-input h-8 w-[320px] pr-2.5 pl-8 text-[11.5px]"
                  />
                </div>
                <div className="nx-segment">
                  {(
                    [
                      ['all', isFr ? 'Tout' : 'All'],
                      ['Show', t.filters.onlyShow],
                      ['Hide', t.filters.onlyHide],
                      ['sounds', t.filters.onlySounds],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActionFilter(id)}
                      className={`whitespace-nowrap rounded-[5px] px-2.5 py-1 text-[10.5px] font-medium transition-colors ${
                        actionFilter === id
                          ? 'bg-[#252521] text-[#ece9e2]'
                          : 'text-[#938e85] hover:text-[#ece9e2]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3.5">
                {filteredBlocks.slice(0, visibleLimit).map((b) => {
                  const previewLabel =
                    b.baseTypes[0] ||
                    b.classes[0] ||
                    b.comment ||
                    b.section ||
                    `${b.action} Rule`;
                  const bg = rgbaToCss(b.backgroundColor, 'rgba(17, 17, 16, 0.94)');
                  const fg = rgbaToCss(
                    b.textColor,
                    b.action === 'Hide' ? 'rgba(147,142,133,0.8)' : 'rgba(238,212,159,1)'
                  );
                  const bd = rgbaToCss(b.borderColor, 'rgba(201, 156, 94, 0.45)');
                  return (
                    <div
                      key={b.index}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[rgba(245,240,230,0.07)] bg-[#131311] px-3.5 py-2.5 transition-colors hover:border-[rgba(245,240,230,0.15)]"
                    >
                      <div className="min-w-[200px] flex-1">
                        <div className="flex items-center gap-2 font-mono-num text-[10.5px]">
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                              b.action === 'Show'
                                ? 'bg-[#4eae80]/15 text-[#7fd1a8]'
                                : 'bg-[rgba(245,240,230,0.06)] text-[#938e85]'
                            }`}
                          >
                            {b.action}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleJumpToLine(b.lineStart)}
                            title={
                              isFr
                                ? `Aller à la ligne ${b.lineStart} dans l'éditeur`
                                : `Jump to line ${b.lineStart} in Editor`
                            }
                            className="rounded px-1 py-0.5 text-[#938e85] transition-colors hover:bg-[#c99c5e]/16 hover:text-[#eed49f]"
                          >
                            L{b.lineStart}
                          </button>
                          {b.section && <span className="truncate text-[#ece9e2]">{b.section}</span>}
                          {b.comment && (
                            <span className="truncate text-[#747068]">#{b.comment}</span>
                          )}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-mono-num text-[11px] text-[#b5b0a6]">
                          {b.classes.length > 0 && (
                            <span className="text-[#9bc4e6]">
                              Class: {b.classes.slice(0, 4).join(', ')}
                            </span>
                          )}
                          {b.baseTypes.length > 0 && (
                            <span className="text-[#ece9e2]">
                              BaseType: {b.baseTypes.slice(0, 5).join(', ')}
                              {b.baseTypes.length > 5 ? ` (+${b.baseTypes.length - 5})` : ''}
                            </span>
                          )}
                          {b.rarity && <span className="text-[#ecc280]">Rarity {b.rarity}</span>}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {b.playEffect && (
                          <span className="whitespace-nowrap rounded-md border border-[rgba(245,240,230,0.1)] bg-[#1a1a18] px-2 py-0.5 font-mono-num text-[10px] text-[#ecc280]">
                            Beam: {b.playEffect}
                          </span>
                        )}
                        {(b.customSound || b.alertSound) && (
                          <span className="flex items-center gap-1 whitespace-nowrap rounded-md border border-[rgba(245,240,230,0.1)] bg-[#1a1a18] px-2 py-0.5 font-mono-num text-[10px] text-[#9bc4e6]">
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
                      className="nx-btn-primary px-4 py-1.5 text-[11.5px]"
                    >
                      {isFr
                        ? `Afficher plus (${filteredBlocks.length - visibleLimit} restantes)`
                        : `Show more (${filteredBlocks.length - visibleLimit} remaining)`}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {subTab === 'advisor' && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[rgba(245,240,230,0.08)] bg-[#181816] px-4 py-2.5">
                <span className="flex items-center gap-2 text-[11.5px] text-[#b5b0a6]">
                  <Coins className="h-3.5 w-3.5 text-[#c99c5e]" />
                  {t.filters.advisorHint}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void copyClipboardText(overrideSnippet).catch(() => {});
                      setCopiedSnippet(true);
                      if (copiedTimerRef.current !== null) {
                        window.clearTimeout(copiedTimerRef.current);
                      }
                      copiedTimerRef.current = window.setTimeout(() => {
                        setCopiedSnippet(false);
                        copiedTimerRef.current = null;
                      }, 1500);
                    }}
                    className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[11.5px]"
                  >
                    {copiedSnippet ? (
                      <Check className="h-3.5 w-3.5 text-[#4eae80]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {t.filters.copySnippet}
                  </button>
                  <button
                    type="button"
                    disabled={!alvaOverview || alvaAudit.length === 0}
                    onClick={() =>
                      setPreviewDiffMode((m) => (m === 'alva' ? null : 'alva'))
                    }
                    className={`h-8 rounded-md border px-2.5 text-[11px] font-medium transition-colors disabled:opacity-45 ${
                      previewDiffMode === 'alva'
                        ? 'border-[#c99c5e]/55 bg-[#c99c5e]/16 text-[#eed49f]'
                        : 'nx-btn'
                    }`}
                  >
                    {isFr ? 'Aperçu Diff' : 'Diff Preview'}
                  </button>
                  <button
                    type="button"
                    disabled={!alvaOverview || alvaAudit.length === 0 || saving}
                    onClick={() => void handleInjectAlvaOverride()}
                    className="nx-btn-primary flex h-8 items-center gap-1.5 px-3 text-[11.5px]"
                  >
                    <Coins className="h-3.5 w-3.5" />
                    {t.filters.injectAlva}
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5">
                {/* Collapsible Before/After Override Diff Preview */}
                {overrideDiffPreview && (
                  <div className="rounded-lg border border-[#c99c5e]/40 bg-[#131311] p-3.5">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="font-display text-[12px] font-semibold text-[#eed49f]">
                        {overrideDiffPreview.mode === 'alva'
                          ? isFr
                            ? 'Aperçu Avant / Après — Bloc Override Alva'
                            : 'Before / After Preview — Alva Override Block'
                          : isFr
                            ? 'Aperçu Avant / Après — Bloc Bases PoB2'
                            : 'Before / After Preview — PoB2 Bases Block'}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void (overrideDiffPreview.mode === 'alva'
                              ? handleInjectAlvaOverride()
                              : handleInjectPob2Bases())
                          }
                          className="nx-btn-primary h-7 px-2.5 text-[11px]"
                        >
                          {isFr ? 'Appliquer & Sauver (.bak)' : 'Apply & Save (.bak)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewDiffMode(null)}
                          className="rounded px-1.5 py-0.5 text-[11px] text-[#938e85] hover:text-[#ece9e2]"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                      <div className="rounded border border-[#d85c5c]/25 bg-[#191313] p-2.5">
                        <div className="mb-1 font-mono-num text-[10px] font-semibold text-[#f0a5a5]">
                          {isFr ? 'AVANT (existant)' : 'BEFORE (existing)'}
                        </div>
                        <pre className="max-h-40 overflow-auto font-mono-num text-[10px] leading-relaxed text-[#b5b0a6]">
                          {overrideDiffPreview.previousBlock ||
                            (isFr
                              ? '(Aucun bloc existant — sera inséré en tête du .filter)'
                              : '(No existing block — will be inserted at top of .filter)')}
                        </pre>
                      </div>
                      <div className="rounded border border-[#4eae80]/30 bg-[#121915] p-2.5">
                        <div className="mb-1 font-mono-num text-[10px] font-semibold text-[#7fd1a8]">
                          {isFr ? 'APRÈS (nouveau bloc)' : 'AFTER (new block)'}
                        </div>
                        <pre className="max-h-40 overflow-auto font-mono-num text-[10px] leading-relaxed text-[#d9f1e4]">
                          {overrideDiffPreview.nextBlock}
                        </pre>
                      </div>
                    </div>
                  </div>
                )}

                {/* Closed Loop: Active PoB2 Build -> Loot Filter BaseType Highlighter */}
                {activePob2Build && pob2FilterPlan.recommendations.length > 0 && (
                  <div className="rounded-lg border border-[#6b9bc3]/35 bg-[#15181c] px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Shield className="h-3.5 w-3.5 text-[#9bc4e6]" />
                        <span className="font-display text-[12px] font-semibold text-[#ece9e2]">
                          {locale === 'fr'
                            ? `Boucle PoB2 → Filtre (${activePob2Build.name} · Lv ${activePob2Build.level})`
                            : `PoB2 → Filter Loop (${activePob2Build.name} · Lv ${activePob2Build.level})`}
                        </span>
                        <span className="rounded border border-[#6b9bc3]/35 bg-[#6b9bc3]/14 px-1.5 py-0.5 font-mono-num text-[10px] text-[#9bc4e6]">
                          iLvl {pob2FilterPlan.recommendations[0]?.minItemLevel}+
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewDiffMode((m) => (m === 'pob2' ? null : 'pob2'))
                          }
                          className={`h-7 rounded-md border px-2 text-[10.5px] font-medium transition-colors ${
                            previewDiffMode === 'pob2'
                              ? 'border-[#6b9bc3]/60 bg-[#6b9bc3]/22 text-[#dceaf6]'
                              : 'border-[rgba(245,240,230,0.12)] text-[#b5b0a6] hover:text-[#ece9e2]'
                          }`}
                        >
                          {isFr ? 'Diff' : 'Diff'}
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleInjectPob2Bases()}
                          className="flex h-7 items-center gap-1.5 rounded-md border border-[#6b9bc3]/45 bg-[#6b9bc3]/16 px-3 text-[11px] font-medium text-[#b8d8f2] transition-colors hover:bg-[#6b9bc3]/25 disabled:opacity-45"
                        >
                          <Shield className="h-3 w-3" />
                          {locale === 'fr'
                            ? `Injecter ${pob2FilterPlan.recommendations.length} bases PoB2`
                            : `Inject ${pob2FilterPlan.recommendations.length} PoB2 bases`}
                        </button>
                      </div>
                    </div>
                    <p className="mt-1 text-[11px] text-[#938e85]">
                      {locale === 'fr'
                        ? 'Met en surbrillance Cyan dans ton .filter les bases Rares/Craft correspondant aux slots les plus faibles (< 80 %) de ton build PoB2 actif (avec backup automatique).'
                        : 'Highlights high-iLvl Rare & crafting bases in Cyan for the weakest non-unique slots (< 80%) of your active PoB2 build (with automatic .bak backup).'}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5 font-mono-num text-[10.5px]">
                      {pob2FilterPlan.recommendations.map((rec) => (
                        <span
                          key={rec.slot}
                          className="rounded border border-[rgba(245,240,230,0.1)] bg-[#131311] px-2 py-0.5 text-[#ece9e2]"
                        >
                          <span className="text-[#c99c5e]">{rec.slot}:</span> {rec.baseType}{' '}
                          <span className="text-[#938e85]">({rec.currentScorePct}%)</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="overflow-hidden rounded-lg border border-[rgba(245,240,230,0.08)] bg-[#131311]">
                  <table className="w-full border-collapse text-left">
                    <thead className="sticky top-0 bg-[#1f1f1c] text-[10.5px] text-[#938e85]">
                      <tr className="border-b border-[rgba(245,240,230,0.08)]">
                        <th className="px-3.5 py-2.5 font-medium">{isFr ? 'Objet' : 'Item'}</th>
                        <th className="px-3.5 py-2.5 font-medium">{isFr ? 'Catégorie' : 'Category'}</th>
                        <th className="px-3.5 py-2.5 text-right font-medium">
                          {isFr ? 'Prix (Div)' : 'Price (Div)'}
                        </th>
                        <th className="px-3.5 py-2.5 text-right font-medium">Vol 24h</th>
                        <th className="px-3.5 py-2.5 font-medium">
                          {isFr ? 'Statut Filtre' : 'Filter Status'}
                        </th>
                        <th className="px-3.5 py-2.5 text-right font-medium">
                          {isFr ? 'Ligne' : 'Rule Line'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="font-mono-num text-[11px]">
                      {alvaAudit.map((row) => (
                        <tr
                          key={row.itemId}
                          className="border-b border-[rgba(245,240,230,0.05)] transition-colors last:border-b-0 hover:bg-[rgba(245,240,230,0.03)]"
                        >
                          <td className="px-3.5 py-2 font-sans font-medium text-[#ece9e2]">
                            {row.name}
                          </td>
                          <td className="px-3.5 py-2 font-sans text-[#938e85]">{row.category}</td>
                          <td className="px-3.5 py-2 text-right font-semibold text-[#eed49f]">
                            {row.priceInDivine.toFixed(2)}
                          </td>
                          <td className="px-3.5 py-2 text-right text-[#938e85]">
                            {row.volume24hDivine.toFixed(0)} Div
                          </td>
                          <td className="px-3.5 py-2">
                            <span
                              className={`inline-flex rounded px-2 py-0.5 font-sans text-[10.5px] font-medium ${
                                row.status === 'highlighted'
                                  ? 'bg-[#4eae80]/15 text-[#7fd1a8]'
                                  : row.status === 'hidden'
                                    ? 'border border-[#d85c5c]/40 bg-[#d85c5c]/15 text-[#f0a5a5]'
                                    : row.status === 'shown'
                                      ? 'bg-[#d69a47]/15 text-[#ecc280]'
                                      : 'bg-[rgba(245,240,230,0.06)] text-[#938e85]'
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
                          <td className="px-3.5 py-2 text-right text-[#747068]">
                            {row.matchedBlockLine ? (
                              <button
                                type="button"
                                onClick={() => handleJumpToLine(row.matchedBlockLine!)}
                                className="rounded px-1.5 py-0.5 text-[#c99c5e] hover:bg-[#c99c5e]/16 hover:text-[#eed49f]"
                              >
                                L{row.matchedBlockLine}
                              </button>
                            ) : (
                              '—'
                            )}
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
                <div className="flex items-center gap-2.5 rounded-lg border border-[#4eae80]/30 bg-[#4eae80]/10 p-4 text-[#7fd1a8]">
                  <Check className="h-4 w-4 shrink-0" />
                  <span>
                    {isFr
                      ? `0 erreur et 0 avertissement sur ${parsed.blocks.length} règles.`
                      : `0 errors & 0 warnings across ${parsed.blocks.length} rules.`}
                  </span>
                </div>
              ) : (
                <div className="space-y-2">
                  {parsed.diagnostics.map((d, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleJumpToLine(d.line)}
                      className={`flex w-full items-center gap-2.5 rounded-md border border-l-2 px-3.5 py-2.5 text-left font-mono-num text-[11px] transition-colors hover:brightness-115 ${
                        d.severity === 'error'
                          ? 'border-[#d85c5c]/25 border-l-[#d85c5c] bg-[#d85c5c]/10 text-[#f2b3b3]'
                          : 'border-[#d69a47]/25 border-l-[#d69a47] bg-[#d69a47]/10 text-[#ecc280]'
                      }`}
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span className="w-12 shrink-0 text-[#eed49f] underline decoration-dotted">
                        L{d.line}
                      </span>
                      <span>{d.message}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {subTab === 'simulator' && (() => {
            const simItem = simRawText.trim() ? parsePoe2ClipboardItem(simRawText) : null;
            const simResult = simItem ? simulateFilterForItem(parsed, simItem) : null;
            const st = simResult?.style;
            const dropBg = rgbaToCss(st?.backgroundColor, 'rgba(17, 17, 16, 0.94)');
            const dropFg = rgbaToCss(
              st?.textColor,
              simResult?.action === 'Hide' ? 'rgba(147,142,133,0.85)' : 'rgba(238,212,159,1)'
            );
            const dropBd = rgbaToCss(st?.borderColor, 'rgba(201, 156, 94, 0.5)');
            const dropSize = Math.min(24, Math.max(12, Math.round((st?.fontSize ?? 32) * 0.44)));

            return (
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FlaskConical className="h-4 w-4 text-[#c99c5e]" />
                    <h2 className="font-display text-[13px] font-semibold text-[#ece9e2]">
                      {isFr
                        ? 'Simulateur d’objet sur le filtre actif'
                        : 'Live Item Drop Simulator'}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {SIM_SAMPLE_ITEMS.map((sample) => (
                      <button
                        key={sample.labelEn}
                        type="button"
                        onClick={() => {
                          setSimError(null);
                          setSimRawText(sample.raw);
                        }}
                        className="nx-btn h-7 px-2.5 text-[10.5px]"
                      >
                        {isFr ? sample.labelFr : sample.labelEn}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setSimError(null);
                        void readClipboardText()
                          .then((txt) => {
                            if (!mountedRef.current) return;
                            if (txt.trim()) setSimRawText(txt);
                            else {
                              setSimError(
                                isFr
                                  ? 'Le presse-papiers est vide.'
                                  : 'Clipboard is empty.'
                              );
                            }
                          })
                          .catch((err) => {
                            if (mountedRef.current) setSimError(String(err));
                          });
                      }}
                      className="nx-btn-primary flex h-7 items-center gap-1.5 px-2.5 text-[10.5px]"
                    >
                      <Clipboard className="h-3 w-3" />
                      {isFr ? 'Lire presse-papiers' : 'Read Clipboard'}
                    </button>
                  </div>
                </div>

                {simError && (
                  <div className="rounded-md border border-[#d85c5c]/35 bg-[#d85c5c]/10 px-3 py-2 text-[11px] text-[#f2b3b3]">
                    {simError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11px] font-medium text-[#938e85]">
                      {isFr
                        ? 'Texte Ctrl+C PoE2 (collez un objet copié en jeu)'
                        : 'PoE2 Ctrl+C item text (paste any in-game copied item)'}
                    </label>
                    <textarea
                      value={simRawText}
                      onChange={(e) => {
                        setSimError(null);
                        setSimRawText(e.target.value);
                      }}
                      rows={11}
                      spellCheck={false}
                      placeholder={
                        isFr
                          ? 'Collez ici le texte Ctrl+C d’un objet Path of Exile 2…'
                          : 'Paste Path of Exile 2 Ctrl+C item text here…'
                      }
                      className="nx-input w-full resize-none p-3 font-mono-num text-[11px] leading-relaxed"
                    />
                  </div>

                  <div className="space-y-3 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#131311] p-4">
                    {!simItem ? (
                      <div className="flex h-full min-h-[180px] items-center justify-center text-center text-[11.5px] text-[#747068]">
                        {isFr
                          ? 'Texte non reconnu comme un objet PoE2. Utilisez Ctrl+C en jeu ou un exemple ci-dessus.'
                          : 'Input is not a valid PoE2 item snippet. Copy an item with Ctrl+C in-game or pick a sample above.'}
                      </div>
                    ) : simResult ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded-md border px-2 py-0.5 font-mono-num text-[11px] font-bold uppercase ${
                                simResult.action === 'Show'
                                  ? 'border-[#4eae80]/45 bg-[#4eae80]/16 text-[#7fd1a8]'
                                  : simResult.action === 'Hide'
                                    ? 'border-[#d85c5c]/45 bg-[#d85c5c]/14 text-[#f0a5a5]'
                                    : simResult.action === 'Minimal'
                                      ? 'border-[#d69a47]/45 bg-[#d69a47]/14 text-[#ecc280]'
                                      : 'border-[rgba(245,240,230,0.14)] bg-[#1a1a18] text-[#b5b0a6]'
                              }`}
                            >
                              {simResult.action}
                            </span>
                            {simResult.tierHint && (
                              <span className="rounded border border-[#c99c5e]/35 bg-[#c99c5e]/12 px-2 py-0.5 font-mono-num text-[10px] text-[#eed49f]">
                                {simResult.tierHint}
                              </span>
                            )}
                          </div>
                          {simResult.lineStart !== undefined && (
                            <button
                              type="button"
                              onClick={() => handleJumpToLine(simResult.lineStart!)}
                              className="nx-btn px-2.5 py-1 font-mono-num text-[10.5px] text-[#eed49f]"
                            >
                              {isFr
                                ? `Voir règle L${simResult.lineStart}`
                                : `Jump to L${simResult.lineStart}`}
                            </button>
                          )}
                        </div>

                        {/* Rendered PoE2 Drop Label Preview */}
                        <div className="flex flex-col items-center justify-center rounded-md border border-[rgba(245,240,230,0.07)] bg-[#0b0b0a] px-4 py-6">
                          <div
                            className="rounded px-3.5 py-1.5 font-semibold shadow-sm"
                            style={{
                              backgroundColor: dropBg,
                              color: dropFg,
                              border: `1.5px solid ${dropBd}`,
                              fontSize: `${dropSize}px`,
                              opacity: simResult.action === 'Hide' ? 0.45 : 1,
                            }}
                          >
                            {simItem.name || simItem.baseType}
                          </div>
                          <div className="mt-2 font-mono-num text-[10px] text-[#747068]">
                            {simItem.itemClass} · {simItem.rarity}
                            {simItem.itemLevel ? ` · iLvl ${simItem.itemLevel}` : ''}
                            {simItem.waystoneTier ? ` · T${simItem.waystoneTier}` : ''}
                          </div>
                        </div>

                        {/* Metadata & Visual Effects */}
                        <div className="flex flex-wrap gap-1.5 font-mono-num text-[10px]">
                          {st?.fontSize && (
                            <span className="rounded border border-[rgba(245,240,230,0.09)] bg-[#1a1a18] px-2 py-0.5 text-[#b5b0a6]">
                              Font {st.fontSize}
                            </span>
                          )}
                          {st?.beam && (
                            <span className="rounded border border-[#c99c5e]/35 bg-[#c99c5e]/12 px-2 py-0.5 text-[#eed49f]">
                              Beam: {st.beam}
                            </span>
                          )}
                          {st?.minimapIcon && (
                            <span className="rounded border border-[#6b9bc3]/35 bg-[#6b9bc3]/12 px-2 py-0.5 text-[#9bc4e6]">
                              Icon: {st.minimapIcon}
                            </span>
                          )}
                          {(st?.alertSound || st?.customSound) && (
                            <span className="flex items-center gap-1 rounded border border-[#4eae80]/35 bg-[#4eae80]/12 px-2 py-0.5 text-[#7fd1a8]">
                              <Volume2 className="h-3 w-3" />
                              {st.customSound || st.alertSound}
                            </span>
                          )}
                        </div>

                        {(simResult.section || simResult.comment) && (
                          <div className="rounded-md bg-[#1a1a18] px-3 py-1.5 font-mono-num text-[10.5px] text-[#b5b0a6]">
                            {simResult.section && <div>Section: {simResult.section}</div>}
                            {simResult.comment && (
                              <div className="text-[#847f76]">#{simResult.comment}</div>
                            )}
                          </div>
                        )}

                        {simResult.matchedConditions.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[10.5px] font-medium text-[#938e85]">
                              {isFr ? 'Conditions correspondantes' : 'Matched conditions'}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {simResult.matchedConditions.map((cond, idx) => (
                                <span
                                  key={`${cond}-${idx}`}
                                  className="rounded border border-[rgba(245,240,230,0.08)] bg-[#1a1a18] px-2 py-0.5 font-mono-num text-[10px] text-[#ece9e2]"
                                >
                                  {cond}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {!simResult.matched && (
                          <p className="text-[11px] text-[#938e85]">
                            {isFr
                              ? 'Aucune règle explicite du filtre n’a intercepté cet objet — affichage par défaut PoE2.'
                              : 'No explicit rule in this filter matched this item — falls through to PoE2 default visibility.'}
                          </p>
                        )}
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })()}

          {subTab === 'editor' && (
            <div className="flex min-h-0 flex-1 flex-col p-4">
              <div className="mb-2 flex items-center justify-between gap-2 text-[11.5px] text-[#938e85]">
                <div className="flex items-center gap-1.5">
                  <FileCode2 className="h-3.5 w-3.5 text-[#c99c5e]" />
                  <span>
                    {isFr ? 'Source brute .filter PoE2' : 'Raw PoE2 .filter source'} (
                    {rawText.length.toLocaleString()} {isFr ? 'octets' : 'bytes'})
                  </span>
                  {isDirty && (
                    <span className="rounded bg-[#c99c5e]/16 px-1.5 py-0.5 font-mono-num text-[10px] text-[#eed49f]">
                      {isFr ? 'Modifié' : 'Modified'}
                    </span>
                  )}
                </div>
                {highlightedLine !== null && (
                  <span className="flex items-center gap-1.5 rounded border border-[#c99c5e]/40 bg-[#c99c5e]/14 px-2 py-0.5 font-mono-num text-[10.5px] text-[#eed49f]">
                    <span>
                      {isFr ? `Ligne ${highlightedLine} sélectionnée` : `Line ${highlightedLine} selected`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setHighlightedLine(null)}
                      className="text-[#938e85] hover:text-[#ece9e2]"
                    >
                      ×
                    </button>
                  </span>
                )}
              </div>
              <textarea
                ref={editorTextareaRef}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                spellCheck={false}
                wrap="off"
                className="nx-input min-h-0 flex-1 resize-none overflow-x-auto whitespace-pre p-3.5 font-mono-num text-[11.5px] leading-relaxed"
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
