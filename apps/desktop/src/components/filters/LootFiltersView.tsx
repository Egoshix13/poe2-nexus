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

  const simItem = useMemo(
    () => (subTab === 'simulator' && simRawText.trim() ? parsePoe2ClipboardItem(simRawText) : null),
    [subTab, simRawText]
  );

  const simResult = useMemo(
    () => (subTab === 'simulator' && simItem ? simulateFilterForItem(parsed, simItem) : null),
    [subTab, parsed, simItem]
  );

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
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-ground p-4 text-body text-ink">
      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-lg border border-line bg-surface px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-title font-semibold text-ink">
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
              className="flex h-8 items-center gap-1.5 rounded-md border border-info/40 bg-info/14 px-3 text-body font-medium text-info-hi transition-colors hover:bg-info/22 disabled:opacity-45"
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
            className="nx-btn flex h-8 items-center gap-1.5 px-2.5 text-body"
          >
            <Plus className="h-3.5 w-3.5" />
            {t.filters.newFilter}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="nx-btn-primary flex h-8 items-center gap-1.5 px-3.5 text-body"
          >
            <Save className="h-3.5 w-3.5" />
            {t.filters.saveWithBackup}
            {isDirty && (
              <span className="h-1.5 w-1.5 rounded-full bg-accent-ink" aria-label="Unsaved changes" />
            )}
          </button>
        </div>
      </div>

      {pendingAction && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/45 bg-warn/12 px-3.5 py-2 text-body text-warn-hi">
          <span>
            {isFr
              ? 'Modifications non sauvegardées sur le filtre actif — continuer et les ignorer ?'
              : 'You have unsaved edits on the active filter — discard them and continue?'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPendingAction(null)}
              className="nx-btn h-7 px-2.5 text-body"
            >
              {isFr ? 'Annuler' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (pendingAction.kind === 'new') executeNewFilter();
                else void executeSelectFilter(pendingAction.fileName);
              }}
              className="rounded-md border border-loss/50 bg-loss/20 px-2.5 py-1 text-body font-semibold text-loss-hi hover:bg-loss/30"
            >
              {isFr ? 'Ignorer les modifications' : 'Discard & Continue'}
            </button>
          </div>
        </div>
      )}

      {banner && (
        <div className="flex shrink-0 items-center justify-between rounded-lg border border-accent/35 bg-surface px-3.5 py-2 text-body text-accent-hi">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="rounded-md px-1.5 text-ink-3 hover:bg-veil-strong hover:text-ink"
          >
            ×
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 gap-3.5 overflow-hidden">
        {/* Left Sidebar (272px) */}
        <aside className="flex w-[272px] shrink-0 flex-col gap-3.5 overflow-hidden">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-surface">
            <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
              <span className="flex items-center gap-1.5 text-lead font-medium text-ink">
                <Filter className="h-3.5 w-3.5 text-accent" />
                {t.filters.localFilters} ({filters.length})
              </span>
              <button
                type="button"
                onClick={() => void loadDirectory()}
                className="rounded-md p-1 text-ink-3 transition-colors hover:bg-veil-strong hover:text-ink"
                title={t.filters.refreshDir}
                aria-label={t.filters.refreshDir}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {filters.length === 0 ? (
                <p className="rounded-md bg-inset p-3 text-body leading-relaxed text-ink-3">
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
                          ? 'border-accent/45 bg-accent/12'
                          : 'border-line bg-inset hover:border-line-strong'
                      }`}
                    >
                      <div className="truncate font-medium text-ink">{f.fileName}</div>
                      <div className="mt-1 flex flex-wrap gap-x-2 font-mono-num text-small text-ink-3">
                        {f.strictness && (
                          <span className="font-sans text-accent">{f.strictness}</span>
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

          <div className="shrink-0 rounded-lg border border-line bg-surface p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-body font-medium text-ink-2">
              <Volume2 className="h-3.5 w-3.5 text-accent" />
              {t.filters.soundsDetected} ({sounds.length})
            </div>
            {sounds.length === 0 ? (
              <p className="text-body text-ink-3">
                {isFr ? 'Aucun fichier .mp3/.wav local détecté.' : 'No local .mp3/.wav detected.'}
              </p>
            ) : (
              <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                {sounds.map((s) => (
                  <span
                    key={s}
                    className="rounded border border-line bg-inset px-2 py-0.5 font-mono-num text-small text-ink-2"
                  >
                    {s}
                  </span>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Right Main Workspace */}
        <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-surface">
          {/* Active Filter Metadata Ribbon */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-bar px-4 py-2.5 font-mono-num text-body text-ink-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-sans font-semibold text-ink">
                {activeFileName || '—'}
              </span>
              {parsed.meta.author && (
                <span className="font-sans text-ink-3">
                  {isFr ? 'par' : 'by'} {parsed.meta.author}
                </span>
              )}
              {parsed.meta.type && (
                <span className="rounded-md border border-accent/35 bg-accent/12 px-2 py-0.5 text-small text-accent-hi">
                  {parsed.meta.type}
                </span>
              )}
              {parsed.meta.version && <span className="text-ink-3">v{parsed.meta.version}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-gain/14 px-2 py-0.5 text-small text-gain-hi">
                Show {parsed.showCount}
              </span>
              <span className="rounded-md bg-veil-strong px-2 py-0.5 text-small text-ink-3">
                Hide {parsed.hideCount}
              </span>
              <span
                className={`rounded-md px-2 py-0.5 text-small ${
                  errorCount > 0
                    ? 'bg-loss/16 text-loss-hi'
                    : 'bg-veil text-ink-3'
                }`}
              >
                {t.filters.errorsCount}: {errorCount}
              </span>
              <span
                className={`rounded-md px-2 py-0.5 text-small ${
                  warnCount > 0
                    ? 'bg-warn/16 text-warn-hi'
                    : 'bg-veil text-ink-3'
                }`}
              >
                {t.filters.warningsCount}: {warnCount}
              </span>
            </div>
          </div>

          {subTab === 'inspector' && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2">
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-ink-3" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t.filters.searchPlaceholder}
                    className="nx-input h-8 w-[320px] pr-2.5 pl-8 text-body"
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
                      className={`whitespace-nowrap rounded-[5px] px-2.5 py-1 text-small font-medium transition-colors ${
                        actionFilter === id
                          ? 'bg-raised text-ink'
                          : 'text-ink-3 hover:text-ink'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3.5">
                {filteredBlocks.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-line bg-inset p-6 text-center text-body text-ink-3">
                    {isFr
                      ? 'Aucune règle ne correspond à ce filtre ou à cette recherche.'
                      : 'No filter rules match the current search or filter.'}
                  </div>
                ) : (
                  filteredBlocks.slice(0, visibleLimit).map((b) => {
                  const previewLabel =
                    b.baseTypes[0] ||
                    b.classes[0] ||
                    b.comment ||
                    b.section ||
                    `${b.action} Rule`;
                  const bg = rgbaToCss(b.backgroundColor, 'var(--color-inset)');
                  const fg = rgbaToCss(
                    b.textColor,
                    b.action === 'Hide' ? 'var(--color-ink-3)' : 'var(--color-accent-hi)'
                  );
                  const bd = rgbaToCss(b.borderColor, 'var(--color-accent)');
                  return (
                    <div
                      key={b.index}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-inset px-3.5 py-2.5 transition-colors hover:border-line-strong"
                    >
                      <div className="min-w-[200px] flex-1">
                        <div className="flex items-center gap-2 font-mono-num text-small">
                          <span
                            className={`rounded px-2 py-0.5 text-small font-semibold ${
                              b.action === 'Show'
                                ? 'bg-gain/15 text-gain-hi'
                                : 'bg-veil-strong text-ink-3'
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
                            className="rounded px-1 py-0.5 text-ink-3 transition-colors hover:bg-accent/16 hover:text-accent-hi"
                          >
                            L{b.lineStart}
                          </button>
                          {b.section && <span className="truncate text-ink">{b.section}</span>}
                          {b.comment && (
                            <span className="truncate text-ink-3">#{b.comment}</span>
                          )}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-mono-num text-body text-ink-2">
                          {b.classes.length > 0 && (
                            <span className="text-info-hi">
                              Class: {b.classes.slice(0, 4).join(', ')}
                            </span>
                          )}
                          {b.baseTypes.length > 0 && (
                            <span className="text-ink">
                              BaseType: {b.baseTypes.slice(0, 5).join(', ')}
                              {b.baseTypes.length > 5 ? ` (+${b.baseTypes.length - 5})` : ''}
                            </span>
                          )}
                          {b.rarity && <span className="text-warn-hi">Rarity {b.rarity}</span>}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {b.playEffect && (
                          <span className="whitespace-nowrap rounded-md border border-line bg-surface px-2 py-0.5 font-mono-num text-small text-warn-hi">
                            Beam: {b.playEffect}
                          </span>
                        )}
                        {(b.customSound || b.alertSound) && (
                          <span className="flex items-center gap-1 whitespace-nowrap rounded-md border border-line bg-surface px-2 py-0.5 font-mono-num text-small text-info-hi">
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
                })
                )}
                {filteredBlocks.length > visibleLimit && (
                  <div className="pt-2 text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((n) => n + 150)}
                      className="nx-btn-primary px-4 py-1.5 text-body"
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
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2.5">
                <span className="flex items-center gap-2 text-body text-ink-2">
                  <Coins className="h-3.5 w-3.5 text-accent" />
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
                    className="nx-btn flex h-8 items-center gap-1.5 px-3 text-body"
                  >
                    {copiedSnippet ? (
                      <Check className="h-3.5 w-3.5 text-gain" />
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
                    className={`h-8 rounded-md border px-2.5 text-body font-medium transition-colors disabled:opacity-45 ${
                      previewDiffMode === 'alva'
                        ? 'border-accent/55 bg-accent/16 text-accent-hi'
                        : 'nx-btn'
                    }`}
                  >
                    {isFr ? 'Aperçu Diff' : 'Diff Preview'}
                  </button>
                  <button
                    type="button"
                    disabled={!alvaOverview || alvaAudit.length === 0 || saving}
                    onClick={() => void handleInjectAlvaOverride()}
                    className="nx-btn-primary flex h-8 items-center gap-1.5 px-3 text-body"
                  >
                    <Coins className="h-3.5 w-3.5" />
                    {t.filters.injectAlva}
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5">
                {/* Collapsible Before/After Override Diff Preview */}
                {overrideDiffPreview && (
                  <div className="rounded-lg border border-accent/40 bg-inset p-3.5">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="font-display text-lead font-semibold text-accent-hi">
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
                          className="nx-btn-primary h-7 px-2.5 text-body"
                        >
                          {isFr ? 'Appliquer & Sauver (.bak)' : 'Apply & Save (.bak)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewDiffMode(null)}
                          className="rounded px-1.5 py-0.5 text-body text-ink-3 hover:text-ink"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                      <div className="rounded border border-loss/25 bg-loss/[0.06] p-2.5">
                        <div className="mb-1 font-mono-num text-small font-semibold text-loss-hi">
                          {isFr ? 'AVANT (existant)' : 'BEFORE (existing)'}
                        </div>
                        <pre className="max-h-40 overflow-auto font-mono-num text-small leading-relaxed text-ink-2">
                          {overrideDiffPreview.previousBlock ||
                            (isFr
                              ? '(Aucun bloc existant — sera inséré en tête du .filter)'
                              : '(No existing block — will be inserted at top of .filter)')}
                        </pre>
                      </div>
                      <div className="rounded border border-gain/30 bg-gain/[0.06] p-2.5">
                        <div className="mb-1 font-mono-num text-small font-semibold text-gain-hi">
                          {isFr ? 'APRÈS (nouveau bloc)' : 'AFTER (new block)'}
                        </div>
                        <pre className="max-h-40 overflow-auto font-mono-num text-small leading-relaxed text-gain-hi">
                          {overrideDiffPreview.nextBlock}
                        </pre>
                      </div>
                    </div>
                  </div>
                )}

                {/* Closed Loop: Active PoB2 Build -> Loot Filter BaseType Highlighter */}
                {activePob2Build && pob2FilterPlan.recommendations.length > 0 && (
                  <div className="rounded-lg border border-info/35 bg-info/[0.07] px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Shield className="h-3.5 w-3.5 text-info-hi" />
                        <span className="font-display text-lead font-semibold text-ink">
                          {locale === 'fr'
                            ? `Boucle PoB2 → Filtre (${activePob2Build.name} · Lv ${activePob2Build.level})`
                            : `PoB2 → Filter Loop (${activePob2Build.name} · Lv ${activePob2Build.level})`}
                        </span>
                        <span className="rounded border border-info/35 bg-info/14 px-1.5 py-0.5 font-mono-num text-small text-info-hi">
                          iLvl {pob2FilterPlan.recommendations[0]?.minItemLevel}+
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewDiffMode((m) => (m === 'pob2' ? null : 'pob2'))
                          }
                          className={`h-7 rounded-md border px-2 text-small font-medium transition-colors ${
                            previewDiffMode === 'pob2'
                              ? 'border-info/60 bg-info/22 text-info-hi'
                              : 'border-line-strong text-ink-2 hover:text-ink'
                          }`}
                        >
                          {isFr ? 'Diff' : 'Diff'}
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleInjectPob2Bases()}
                          className="flex h-7 items-center gap-1.5 rounded-md border border-info/45 bg-info/16 px-3 text-body font-medium text-info-hi transition-colors hover:bg-info/25 disabled:opacity-45"
                        >
                          <Shield className="h-3 w-3" />
                          {locale === 'fr'
                            ? `Injecter ${pob2FilterPlan.recommendations.length} bases PoB2`
                            : `Inject ${pob2FilterPlan.recommendations.length} PoB2 bases`}
                        </button>
                      </div>
                    </div>
                    <p className="mt-1 text-body text-ink-3">
                      {locale === 'fr'
                        ? 'Met en surbrillance Cyan dans ton .filter les bases Rares/Craft correspondant aux slots les plus faibles (< 80 %) de ton build PoB2 actif (avec backup automatique).'
                        : 'Highlights high-iLvl Rare & crafting bases in Cyan for the weakest non-unique slots (< 80%) of your active PoB2 build (with automatic .bak backup).'}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5 font-mono-num text-small">
                      {pob2FilterPlan.recommendations.map((rec) => (
                        <span
                          key={rec.slot}
                          className="rounded border border-line bg-inset px-2 py-0.5 text-ink"
                        >
                          <span className="text-accent">{rec.slot}:</span> {rec.baseType}{' '}
                          <span className="text-ink-3">({rec.currentScorePct}%)</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="overflow-hidden rounded-lg border border-line bg-inset">
                  {!alvaOverview || alvaAudit.length === 0 ? (
                    <div className="p-6 text-center text-body text-ink-3">
                      {!alvaOverview
                        ? isFr
                          ? 'Données Alva en cours de chargement ou indisponibles — vérifie ta connexion.'
                          : 'Alva market data is loading or unavailable — check your connection.'
                        : isFr
                          ? 'Aucun objet Alva liquide (≥ 0,05 Div) à auditer pour cette ligue.'
                          : 'No liquid Alva items (≥ 0.05 Div) available to audit for this league.'}
                    </div>
                  ) : (
                    <table className="w-full border-collapse text-left">
                    <thead className="sticky top-0 bg-raised text-small text-ink-3">
                      <tr className="border-b border-line">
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
                    <tbody className="font-mono-num text-body">
                      {alvaAudit.map((row) => (
                        <tr
                          key={row.itemId}
                          className="border-b border-line transition-colors last:border-b-0 hover:bg-veil"
                        >
                          <td className="px-3.5 py-2 font-sans font-medium text-ink">
                            {row.name}
                          </td>
                          <td className="px-3.5 py-2 font-sans text-ink-3">{row.category}</td>
                          <td className="px-3.5 py-2 text-right font-semibold text-accent-hi">
                            {row.priceInDivine.toFixed(2)}
                          </td>
                          <td className="px-3.5 py-2 text-right text-ink-3">
                            {row.volume24hDivine.toFixed(0)} Div
                          </td>
                          <td className="px-3.5 py-2">
                            <span
                              className={`inline-flex rounded px-2 py-0.5 font-sans text-small font-medium ${
                                row.status === 'highlighted'
                                  ? 'bg-gain/15 text-gain-hi'
                                  : row.status === 'hidden'
                                    ? 'border border-loss/40 bg-loss/15 text-loss-hi'
                                    : row.status === 'shown'
                                      ? 'bg-warn/15 text-warn-hi'
                                      : 'bg-veil-strong text-ink-3'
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
                          <td className="px-3.5 py-2 text-right text-ink-3">
                            {row.matchedBlockLine ? (
                              <button
                                type="button"
                                onClick={() => handleJumpToLine(row.matchedBlockLine!)}
                                className="rounded px-1.5 py-0.5 text-accent hover:bg-accent/16 hover:text-accent-hi"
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
                  )}
                </div>
              </div>
            </div>
          )}

          {subTab === 'linter' && (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {parsed.diagnostics.length === 0 ? (
                <div className="flex items-center gap-2.5 rounded-lg border border-gain/30 bg-gain/10 p-4 text-gain-hi">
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
                      className={`flex w-full items-center gap-2.5 rounded-md border border-l-2 px-3.5 py-2.5 text-left font-mono-num text-body transition-colors hover:brightness-115 ${
                        d.severity === 'error'
                          ? 'border-loss/25 border-l-loss bg-loss/10 text-loss-hi'
                          : 'border-warn/25 border-l-warn bg-warn/10 text-warn-hi'
                      }`}
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span className="w-12 shrink-0 text-accent-hi underline decoration-dotted">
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
            const st = simResult?.style;
            const dropBg = rgbaToCss(st?.backgroundColor, 'var(--color-inset)');
            const dropFg = rgbaToCss(
              st?.textColor,
              simResult?.action === 'Hide' ? 'var(--color-ink-3)' : 'var(--color-accent-hi)'
            );
            const dropBd = rgbaToCss(st?.borderColor, 'var(--color-accent)');
            const dropSize = Math.min(24, Math.max(12, Math.round((st?.fontSize ?? 32) * 0.44)));
            const unmodeled = (
              simResult as { unmodeledPredicates?: string[] } | null
            )?.unmodeledPredicates;

            return (
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FlaskConical className="h-4 w-4 text-accent" />
                    <h2 className="font-display text-title font-semibold text-ink">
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
                        className="nx-btn h-7 px-2.5 text-small"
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
                      className="nx-btn-primary flex h-7 items-center gap-1.5 px-2.5 text-small"
                    >
                      <Clipboard className="h-3 w-3" />
                      {isFr ? 'Lire presse-papiers' : 'Read Clipboard'}
                    </button>
                  </div>
                </div>

                {simError && (
                  <div className="rounded-md border border-loss/35 bg-loss/10 px-3 py-2 text-body text-loss-hi">
                    {simError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-body font-medium text-ink-3">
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
                      className="nx-input w-full resize-none p-3 font-mono-num text-body leading-relaxed"
                    />
                  </div>

                  <div className="space-y-3 rounded-lg border border-line bg-inset p-4">
                    {!simItem ? (
                      <div className="flex h-full min-h-[180px] items-center justify-center text-center text-body text-ink-3">
                        {isFr
                          ? 'Texte non reconnu comme un objet PoE2. Utilisez Ctrl+C en jeu ou un exemple ci-dessus.'
                          : 'Input is not a valid PoE2 item snippet. Copy an item with Ctrl+C in-game or pick a sample above.'}
                      </div>
                    ) : simResult ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded-md border px-2 py-0.5 font-mono-num text-body font-bold uppercase ${
                                simResult.action === 'Show'
                                  ? 'border-gain/45 bg-gain/16 text-gain-hi'
                                  : simResult.action === 'Hide'
                                    ? 'border-loss/45 bg-loss/14 text-loss-hi'
                                    : simResult.action === 'Minimal'
                                      ? 'border-warn/45 bg-warn/14 text-warn-hi'
                                      : 'border-line-strong bg-surface text-ink-2'
                              }`}
                            >
                              {simResult.action}
                            </span>
                            {simResult.tierHint && (
                              <span className="rounded border border-accent/35 bg-accent/12 px-2 py-0.5 font-mono-num text-small text-accent-hi">
                                {simResult.tierHint}
                              </span>
                            )}
                          </div>
                          {simResult.lineStart !== undefined && (
                            <button
                              type="button"
                              onClick={() => handleJumpToLine(simResult.lineStart!)}
                              className="nx-btn px-2.5 py-1 font-mono-num text-small text-accent-hi"
                            >
                              {isFr
                                ? `Voir règle L${simResult.lineStart}`
                                : `Jump to L${simResult.lineStart}`}
                            </button>
                          )}
                        </div>

                        {/* Rendered PoE2 Drop Label Preview */}
                        <div className="flex flex-col items-center justify-center rounded-md border border-line bg-inset px-4 py-6">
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
                          <div className="mt-2 font-mono-num text-small text-ink-3">
                            {simItem.itemClass} · {simItem.rarity}
                            {simItem.itemLevel ? ` · iLvl ${simItem.itemLevel}` : ''}
                            {simItem.waystoneTier ? ` · T${simItem.waystoneTier}` : ''}
                          </div>
                        </div>

                        {/* Metadata & Visual Effects */}
                        <div className="flex flex-wrap gap-1.5 font-mono-num text-small">
                          {st?.fontSize && (
                            <span className="rounded border border-line bg-surface px-2 py-0.5 text-ink-2">
                              Font {st.fontSize}
                            </span>
                          )}
                          {st?.beam && (
                            <span className="rounded border border-accent/35 bg-accent/12 px-2 py-0.5 text-accent-hi">
                              Beam: {st.beam}
                            </span>
                          )}
                          {st?.minimapIcon && (
                            <span className="rounded border border-info/35 bg-info/12 px-2 py-0.5 text-info-hi">
                              Icon: {st.minimapIcon}
                            </span>
                          )}
                          {(st?.alertSound || st?.customSound) && (
                            <span className="flex items-center gap-1 rounded border border-gain/35 bg-gain/12 px-2 py-0.5 text-gain-hi">
                              <Volume2 className="h-3 w-3" />
                              {st.customSound || st.alertSound}
                            </span>
                          )}
                        </div>

                        {(simResult.section || simResult.comment) && (
                          <div className="rounded-md bg-surface px-3 py-1.5 font-mono-num text-small text-ink-2">
                            {simResult.section && <div>Section: {simResult.section}</div>}
                            {simResult.comment && (
                              <div className="text-ink-3">#{simResult.comment}</div>
                            )}
                          </div>
                        )}

                        {simResult.matchedConditions.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-small font-medium text-ink-3">
                              {isFr ? 'Conditions correspondantes' : 'Matched conditions'}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {simResult.matchedConditions.map((cond, idx) => (
                                <span
                                  key={`${cond}-${idx}`}
                                  className="rounded border border-line bg-surface px-2 py-0.5 font-mono-num text-small text-ink"
                                >
                                  {cond}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {unmodeled && unmodeled.length > 0 && (
                          <div className="rounded-md border border-warn/35 bg-warn/10 px-3 py-2 text-small text-warn-hi">
                            <span className="font-medium">
                              {isFr
                                ? 'Prédicats non simulés sur cette règle :'
                                : 'Unmodeled predicates on this rule:'}{' '}
                            </span>
                            <span className="font-mono-num">{unmodeled.join(', ')}</span>
                          </div>
                        )}

                        {!simResult.matched && (
                          <p className="text-body text-ink-3">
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
              <div className="mb-2 flex items-center justify-between gap-2 text-body text-ink-3">
                <div className="flex items-center gap-1.5">
                  <FileCode2 className="h-3.5 w-3.5 text-accent" />
                  <span>
                    {isFr ? 'Source brute .filter PoE2' : 'Raw PoE2 .filter source'} (
                    {rawText.length.toLocaleString(isFr ? 'fr-FR' : 'en-US')} {isFr ? 'octets' : 'bytes'})
                  </span>
                  {isDirty && (
                    <span className="rounded bg-accent/16 px-1.5 py-0.5 font-mono-num text-small text-accent-hi">
                      {isFr ? 'Modifié' : 'Modified'}
                    </span>
                  )}
                </div>
                {highlightedLine !== null && (
                  <span className="flex items-center gap-1.5 rounded border border-accent/40 bg-accent/14 px-2 py-0.5 font-mono-num text-small text-accent-hi">
                    <span>
                      {isFr ? `Ligne ${highlightedLine} sélectionnée` : `Line ${highlightedLine} selected`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setHighlightedLine(null)}
                      className="text-ink-3 hover:text-ink"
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
                className="nx-input min-h-0 flex-1 resize-none overflow-x-auto whitespace-pre p-3.5 font-mono-num text-body leading-relaxed"
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
