import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  POE2_DEFAULT_CLASSES,
  POE2_INVENTORY_SLOTS,
  findShortestTreePath,
  getDictionary,
  normalizeBuildPassives,
  parseBuildFileJson,
  sanitizeBuildFilename,
  serializeBuildFile,
  summarizeBuildPassives,
  type AlvaOverviewPayload,
  type BuildInventorySlot,
  type BuildPassiveObject,
  type BuildSkillObject,
  type CompactSkillTree,
  type CompactTreeNode,
  type LocalBuildSummary,
  type Locale,
  type Poe2BuildFile,
} from '@poe2-nexus/shared';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  Plus,
  RefreshCw,
  Route,
  Save,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  copyClipboardText,
  deleteLocalBuild,
  fetchPoe2SkillTree,
  listLocalBuilds,
  readLocalBuild,
  saveLocalBuild,
} from '../../lib/bridge';
import { MetaBuildsPanel } from './MetaBuildsPanel';
import { PassiveTreeCanvas } from './PassiveTreeCanvas';
import { Pob2AuditPanel } from './Pob2AuditPanel';

interface BuildPlannerViewProps {
  poe2DocsPath: string;
  alvaOverview: AlvaOverviewPayload | null;
  locale: Locale;
  externalBuildToImport?: Poe2BuildFile | null;
  onConsumedExternalBuild?: () => void;
  externalSubTab?: { subTab: 'summary' | 'tree' | 'pob2-audit' | 'meta'; nonce: number } | null;
  onConsumedExternalSubTab?: () => void;
}

type BuildSubTab = 'meta' | 'pob2' | 'tree' | 'skills' | 'gear' | 'summary';

function createBlankBuild(): Poe2BuildFile {
  return {
    name: 'Conquerors 1.0 Build',
    author: '',
    ascendancy: 'Master at Arms',
    description: '',
    passives: [],
    skills: [],
    inventory_slots: [],
  };
}

export const BuildPlannerView: React.FC<BuildPlannerViewProps> = ({
  poe2DocsPath,
  alvaOverview,
  locale,
  externalBuildToImport,
  onConsumedExternalBuild,
  externalSubTab,
  onConsumedExternalSubTab,
}) => {
  const t = getDictionary(locale);
  const isFr = locale === 'fr';

  const [subTab, setSubTab] = useState<BuildSubTab>('meta');
  const [localBuilds, setLocalBuilds] = useState<LocalBuildSummary[]>([]);
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const [build, setBuild] = useState<Poe2BuildFile>(createBlankBuild);
  const [savedJsonSnapshot, setSavedJsonSnapshot] = useState<string>(() =>
    serializeBuildFile(createBlankBuild())
  );
  const [pendingDiscardAction, setPendingDiscardAction] = useState<
    | { kind: 'new' }
    | { kind: 'open'; fileName: string }
    | { kind: 'template'; template: Poe2BuildFile }
    | { kind: 'clear-passives' }
    | null
  >(null);

  const [tree, setTree] = useState<CompactSkillTree | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [weaponSetBrush, setWeaponSetBrush] = useState<0 | 1 | 2>(0);
  const [autoPathMode, setAutoPathMode] = useState(true);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importRaw, setImportRaw] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingFile, setDeletingFile] = useState<string | null>(null);
  const [confirmDeleteFile, setConfirmDeleteFile] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const refreshSeqRef = useRef(0);
  const treeSeqRef = useRef(0);
  const openSeqRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);
  const treeLoadedOnceRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const refreshBuilds = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    try {
      const list = await listLocalBuilds(poe2DocsPath);
      if (mountedRef.current && seq === refreshSeqRef.current) setLocalBuilds(list);
    } catch {
      if (mountedRef.current && seq === refreshSeqRef.current) setLocalBuilds([]);
    }
  }, [poe2DocsPath]);

  const loadSkillTree = useCallback(async (force = false) => {
    const seq = ++treeSeqRef.current;
    setTreeLoading(true);
    setTreeError(null);
    try {
      const data = await fetchPoe2SkillTree(force);
      if (mountedRef.current && seq === treeSeqRef.current) setTree(data);
    } catch (err) {
      if (mountedRef.current && seq === treeSeqRef.current) setTreeError(String(err));
    } finally {
      if (mountedRef.current && seq === treeSeqRef.current) setTreeLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshBuilds();
  }, [refreshBuilds]);

  // Lazy-load the heavy PoE2 skill tree only when user actually opens Tree or Summary tab
  useEffect(() => {
    if ((subTab === 'tree' || subTab === 'summary') && !treeLoadedOnceRef.current) {
      treeLoadedOnceRef.current = true;
      void loadSkillTree(false);
    }
  }, [subTab, loadSkillTree]);

  // Support external deep-links (e.g. Command Palette or Upgrade Sniper badge -> PoB2 Audit)
  useEffect(() => {
    if (!externalSubTab) return;
    setSubTab(externalSubTab.subTab === 'pob2-audit' ? 'pob2' : externalSubTab.subTab);
    onConsumedExternalSubTab?.();
  }, [externalSubTab, onConsumedExternalSubTab]);

  const skillRowSeqRef = useRef(0);
  const makeSkillRowKey = () => `sk-${++skillRowSeqRef.current}`;
  const [skillRowKeys, setSkillRowKeys] = useState<string[]>([]);
  const [supportDrafts, setSupportDrafts] = useState<Record<string, string>>({});

  const slotRowSeqRef = useRef(0);
  const makeSlotRowKey = () => `sl-${++slotRowSeqRef.current}`;
  const [slotRowKeys, setSlotRowKeys] = useState<string[]>([]);

  const resetSkillsDraftState = useCallback((skillCount: number, slotCount = 0) => {
    setSkillRowKeys(Array.from({ length: skillCount }, () => makeSkillRowKey()));
    setSlotRowKeys(Array.from({ length: slotCount }, () => makeSlotRowKey()));
    setSupportDrafts({});
  }, []);

  const getSkillRowKey = (idx: number) => skillRowKeys[idx] ?? `idx-${idx}`;
  const getSlotRowKey = (idx: number) => slotRowKeys[idx] ?? `slot-${idx}`;

  useEffect(() => {
    if (!externalBuildToImport) return;
    resetSkillsDraftState(
      externalBuildToImport.skills?.length ?? 0,
      externalBuildToImport.inventory_slots?.length ?? 0
    );
    setBuild(externalBuildToImport);
    setSavedJsonSnapshot('');
    setActiveFileName(null);
    setPendingDiscardAction(null);
    setSubTab('tree');
    setStatusBanner(
      locale === 'fr'
        ? `« ${externalBuildToImport.name} » chargé — clique sur Sauvegarder pour l'installer dans PoE2.`
        : `Loaded "${externalBuildToImport.name}" — click Save to install in PoE2.`
    );
    onConsumedExternalBuild?.();
  }, [externalBuildToImport, onConsumedExternalBuild, locale, resetSkillsDraftState]);

  const { nodeById, nodeBySkill } = useMemo(() => {
    const byId = new Map<string, CompactTreeNode>();
    const bySkill = new Map<string, CompactTreeNode>();
    if (tree) {
      for (const n of tree.nodes) {
        byId.set(n.id, n);
        bySkill.set(n.skill, n);
      }
    }
    return { nodeById: byId, nodeBySkill: bySkill };
  }, [tree]);

  // Translate numeric GGG OAuth skill hashes into official PoE2 PassiveSkills node IDs using memoized maps
  useEffect(() => {
    if (nodeById.size === 0 || !build.passives?.length) return;
    let changed = false;
    const translated = build.passives.map((entry) => {
      const rawId = typeof entry === 'string' ? entry : entry.id;
      if (nodeById.has(rawId)) return entry;
      const resolved = nodeBySkill.get(rawId);
      if (!resolved) return entry;
      changed = true;
      return typeof entry === 'string' ? resolved.id : { ...entry, id: resolved.id };
    });
    if (changed) {
      setBuild((prev) => ({ ...prev, passives: translated }));
    }
  }, [nodeById, nodeBySkill, build.passives]);

  const parseSupportsForSkill = (sk: BuildSkillObject, draft: string) => {
    const existingById = new Map(
      (sk.support_skills || []).map((sup) => [typeof sup === 'string' ? sup : sup.id, sup])
    );
    return draft
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
      .map((id) => existingById.get(id) ?? id);
  };

  const classes = useMemo(
    () => (tree?.classes?.length ? tree.classes : [...POE2_DEFAULT_CLASSES]),
    [tree?.classes]
  );

  const { selectedClass, selectedAscendancy } = useMemo(() => {
    const ascName = (build.ascendancy || '').toLowerCase();
    for (const c of classes) {
      const hit = c.ascendancies.find((a) => a.name.toLowerCase() === ascName);
      if (hit) return { selectedClass: c, selectedAscendancy: hit };
    }
    return { selectedClass: classes[0], selectedAscendancy: classes[0]?.ascendancies[0] };
  }, [classes, build.ascendancy]);

  const normalizedPassives = useMemo(
    () => normalizeBuildPassives(build.passives),
    [build.passives]
  );

  const allocatedMap = useMemo(() => {
    const m = new Map<string, (typeof normalizedPassives)[number]>();
    for (const p of normalizedPassives) m.set(p.id, p);
    return m;
  }, [normalizedPassives]);

  const summary = useMemo(
    () => summarizeBuildPassives(normalizedPassives, nodeById),
    [normalizedPassives, nodeById]
  );

  const serializedJson = useMemo(() => serializeBuildFile(build), [build]);
  const isDirty = serializedJson !== savedJsonSnapshot || Object.keys(supportDrafts).length > 0;

  const normalizedSkills: BuildSkillObject[] = useMemo(
    () =>
      (build.skills || []).map((s) =>
        typeof s === 'string' ? { id: s, support_skills: [] } : { support_skills: [], ...s }
      ),
    [build.skills]
  );

  const executeOpenBuild = async (fileName: string) => {
    const seq = ++openSeqRef.current;
    setPendingDiscardAction(null);
    try {
      const raw = await readLocalBuild(poe2DocsPath, fileName);
      if (!mountedRef.current || seq !== openSeqRef.current) return;
      const { build: parsed, errors } = parseBuildFileJson(raw);
      if (parsed) {
        resetSkillsDraftState(parsed.skills?.length ?? 0, parsed.inventory_slots?.length ?? 0);
        setBuild(parsed);
        setSavedJsonSnapshot(serializeBuildFile(parsed));
        setActiveFileName(fileName);
        setConfirmDeleteFile(null);
        setStatusBanner(
          errors.length
            ? isFr
              ? `Chargé avec avertissements : ${errors.join('; ')}`
              : `Loaded with warnings: ${errors.join('; ')}`
            : null
        );
      } else {
        setStatusBanner(errors.join('; '));
      }
    } catch (err) {
      if (mountedRef.current && seq === openSeqRef.current) setStatusBanner(String(err));
    }
  };

  const handleOpenBuild = (fileName: string) => {
    if (fileName === activeFileName && !isDirty) return;
    if (isDirty) {
      setPendingDiscardAction({ kind: 'open', fileName });
      return;
    }
    void executeOpenBuild(fileName);
  };

  const executeNewBuild = () => {
    const blank = createBlankBuild();
    resetSkillsDraftState(blank.skills?.length ?? 0);
    setBuild(blank);
    setSavedJsonSnapshot(serializeBuildFile(blank));
    setActiveFileName(null);
    setPendingDiscardAction(null);
    setStatusBanner(null);
  };

  const executeLoadTemplate = (template: Poe2BuildFile) => {
    resetSkillsDraftState(template.skills?.length ?? 0);
    setBuild(template);
    setSavedJsonSnapshot('');
    setActiveFileName(null);
    setPendingDiscardAction(null);
    setSubTab('tree');
    setStatusBanner(
      locale === 'fr'
        ? `Modèle « ${template.name} » chargé — tu peux annoter ton arbre ou importer le .build officiel de l’auteur.`
        : `Loaded template "${template.name}" — customize your tree or drop the author's official .build file.`
    );
  };

  const commitPendingSupportDrafts = (): { buildToCommit: Poe2BuildFile; jsonToCommit: string } => {
    if (Object.keys(supportDrafts).length === 0) {
      return { buildToCommit: build, jsonToCommit: serializedJson };
    }
    const committedSkills = normalizedSkills.map((sk, idx) => {
      const rowKey = getSkillRowKey(idx);
      const draft = supportDrafts[rowKey];
      if (draft === undefined) return sk;
      return { ...sk, support_skills: parseSupportsForSkill(sk, draft) };
    });
    const nextBuild: Poe2BuildFile = { ...build, skills: committedSkills };
    setBuild(nextBuild);
    setSupportDrafts({});
    return { buildToCommit: nextBuild, jsonToCommit: serializeBuildFile(nextBuild) };
  };

  const handleSaveBuild = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const { buildToCommit: buildToSave, jsonToCommit: jsonToSave } = commitPendingSupportDrafts();
      const fileName = activeFileName || sanitizeBuildFilename(buildToSave.name);
      const savedPath = await saveLocalBuild(poe2DocsPath, fileName, jsonToSave);
      if (!mountedRef.current) return;
      setActiveFileName(fileName);
      setSavedJsonSnapshot(jsonToSave);
      setPendingDiscardAction(null);
      setStatusBanner(`${t.builds.savedSuccess} (${savedPath})`);
      await refreshBuilds();
    } catch (err) {
      if (mountedRef.current) {
        setStatusBanner(
          isFr ? `Échec de la sauvegarde : ${String(err)}` : `Save failed: ${String(err)}`
        );
      }
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const handleDeleteBuild = async (fileName: string) => {
    if (deletingFile) return;
    setDeletingFile(fileName);
    setConfirmDeleteFile(null);
    try {
      await deleteLocalBuild(poe2DocsPath, fileName);
      if (!mountedRef.current) return;
      if (activeFileName === fileName) {
        const blank = createBlankBuild();
        setActiveFileName(null);
        resetSkillsDraftState(0, 0);
        setBuild(blank);
        setSavedJsonSnapshot(serializeBuildFile(blank));
      }
      await refreshBuilds();
    } catch (err) {
      if (mountedRef.current) setStatusBanner(String(err));
    } finally {
      if (mountedRef.current) setDeletingFile(null);
    }
  };

  const handleClickTreeNode = useCallback(
    (node: CompactTreeNode) => {
      const existing = allocatedMap.get(node.id);
      const nextMap = new Map(allocatedMap);

      if (existing) {
        if (existing.weaponSet === weaponSetBrush) {
          nextMap.delete(node.id);
        } else {
          nextMap.set(node.id, { ...existing, weaponSet: weaponSetBrush });
        }
      } else if (autoPathMode && tree) {
        const sourceSkills = new Set<string>();
        for (const p of normalizedPassives) {
          const n = nodeById.get(p.id);
          if (n) sourceSkills.add(n.skill);
        }
        if (sourceSkills.size === 0 && selectedClass) {
          const classStart = tree.nodes.find((n) =>
            n.classStartIndices?.includes(selectedClass.index)
          );
          if (classStart) sourceSkills.add(classStart.skill);
        }
        const path =
          sourceSkills.size > 0
            ? findShortestTreePath(tree.nodes, sourceSkills, node.skill)
            : [node.skill];
        const skillsToAdd = path.length > 0 ? path : [node.skill];
        for (const sk of skillsToAdd) {
          const pn = nodeBySkill.get(sk);
          if (pn && pn.kind !== 'classStart' && !nextMap.has(pn.id)) {
            nextMap.set(pn.id, { id: pn.id, weaponSet: weaponSetBrush });
          }
        }
      } else {
        nextMap.set(node.id, { id: node.id, weaponSet: weaponSetBrush });
      }

      const nextPassives: (string | BuildPassiveObject)[] = Array.from(nextMap.values()).map((p) =>
        p.weaponSet === 0 && !p.additionalText && !p.levelInterval
          ? p.id
          : {
              id: p.id,
              ...(p.weaponSet ? { weapon_set: p.weaponSet } : {}),
              ...(p.levelInterval !== undefined ? { level_interval: p.levelInterval } : {}),
              ...(p.additionalText ? { additional_text: p.additionalText } : {}),
            }
      );
      setBuild((prev) => ({ ...prev, passives: nextPassives }));
    },
    [
      allocatedMap,
      weaponSetBrush,
      autoPathMode,
      tree,
      normalizedPassives,
      nodeById,
      nodeBySkill,
      selectedClass,
    ]
  );

  const handleImportSubmit = () => {
    const { build: parsed, errors } = parseBuildFileJson(importRaw);
    if (!parsed) {
      setImportError(errors.join('; '));
      return;
    }
    resetSkillsDraftState(parsed.skills?.length ?? 0, parsed.inventory_slots?.length ?? 0);
    setBuild(parsed);
    setSavedJsonSnapshot('');
    setActiveFileName(null);
    setPendingDiscardAction(null);
    setImportOpen(false);
    setImportRaw('');
    setImportError(null);
    setStatusBanner(
      isFr
        ? `« ${parsed.name} » importé — prêt à sauvegarder dans PoE2 BuildPlanner/.`
        : `Imported "${parsed.name}" — ready to save into PoE2 BuildPlanner/.`
    );
  };

  const updateSkills = (next: BuildSkillObject[]) =>
    setBuild((prev) => ({ ...prev, skills: next }));

  const updateSlots = (next: BuildInventorySlot[]) =>
    setBuild((prev) => ({ ...prev, inventory_slots: next }));

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-ground p-4 text-body text-ink">
      {/* Command Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-lg border border-line bg-surface px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-title font-semibold text-ink">
            {t.builds.title}
          </h1>
          <div className="nx-segment">
            {(['meta', 'pob2', 'tree', 'skills', 'gear', 'summary'] as BuildSubTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setSubTab(tab)}
                className={`nx-segment-btn ${subTab === tab ? 'nx-segment-btn-active' : ''}`}
              >
                {tab === 'meta'
                  ? locale === 'fr'
                    ? 'Méta 1.0'
                    : 'Meta 1.0'
                  : tab === 'pob2'
                    ? 'PoB2 Audit'
                    : tab === 'tree'
                      ? t.builds.tabTree
                      : tab === 'skills'
                        ? t.builds.tabSkills
                        : tab === 'gear'
                          ? t.builds.tabGear
                          : t.builds.tabSummary}
              </button>
            ))}
          </div>
        </div>

        {subTab !== 'pob2' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (isDirty) setPendingDiscardAction({ kind: 'new' });
                else executeNewBuild();
              }}
              className="nx-btn flex h-8 items-center gap-1.5 px-2.5 text-body"
            >
              <Plus className="h-3.5 w-3.5" />
              {t.builds.newBuild}
            </button>
            <button
              type="button"
              onClick={() => setImportOpen((v) => !v)}
              className="nx-btn flex h-8 items-center gap-1.5 px-2.5 text-body"
            >
              <Upload className="h-3.5 w-3.5" />
              {t.builds.importJson}
            </button>
            <button
              type="button"
              onClick={() => {
                const { jsonToCommit } = commitPendingSupportDrafts();
                void copyClipboardText(jsonToCommit).catch(() => {});
                setCopiedJson(true);
                if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
                copyTimerRef.current = window.setTimeout(() => {
                  setCopiedJson(false);
                  copyTimerRef.current = null;
                }, 1500);
              }}
              className="nx-btn flex h-8 items-center gap-1.5 px-2.5 text-body"
            >
              {copiedJson ? (
                <Check className="h-3.5 w-3.5 text-gain" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {t.builds.exportJson}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveBuild()}
              className="nx-btn-primary flex h-8 items-center gap-1.5 px-3.5 text-body"
            >
              <Save className="h-3.5 w-3.5" />
              {t.builds.saveToGame}
              {isDirty && (
                <span className="h-1.5 w-1.5 rounded-full bg-accent-ink" aria-label="Unsaved changes" />
              )}
            </button>
          </div>
        )}
      </div>

      {pendingDiscardAction && subTab !== 'pob2' && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/45 bg-warn/12 px-3.5 py-2 text-body text-warn-hi">
          <span>
            {pendingDiscardAction.kind === 'clear-passives'
              ? isFr
                ? `Effacer les ${normalizedPassives.length} nœuds passifs alloués sur ce build ?`
                : `Clear all ${normalizedPassives.length} allocated passive nodes on this build?`
              : isFr
                ? 'Modifications non sauvegardées sur le build actif — continuer et les ignorer ?'
                : 'You have unsaved edits on the active build — discard them and continue?'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPendingDiscardAction(null)}
              className="nx-btn h-7 px-2.5 text-body"
            >
              {isFr ? 'Annuler' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (pendingDiscardAction.kind === 'new') executeNewBuild();
                else if (pendingDiscardAction.kind === 'open') {
                  void executeOpenBuild(pendingDiscardAction.fileName);
                } else if (pendingDiscardAction.kind === 'template') {
                  executeLoadTemplate(pendingDiscardAction.template);
                } else {
                  setBuild((b) => ({ ...b, passives: [] }));
                  setPendingDiscardAction(null);
                }
              }}
              className="rounded-md border border-loss/50 bg-loss/20 px-2.5 py-1 text-body font-semibold text-loss-hi hover:bg-loss/30"
            >
              {pendingDiscardAction.kind === 'clear-passives'
                ? isFr
                  ? 'Effacer l’arbre'
                  : 'Clear passives'
                : isFr
                  ? 'Ignorer et continuer'
                  : 'Discard & Continue'}
            </button>
          </div>
        </div>
      )}

      {statusBanner && (
        <div className="flex shrink-0 items-center justify-between rounded-lg border border-accent/35 bg-surface px-3.5 py-2 text-body text-accent-hi">
          <span>{statusBanner}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="rounded-md px-1.5 text-ink-3 hover:bg-veil-strong hover:text-ink"
          >
            ×
          </button>
        </div>
      )}

      {importOpen && subTab !== 'pob2' && (
        <div className="shrink-0 rounded-lg border border-accent/35 bg-surface p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-display text-lead font-semibold text-ink">
              {t.builds.importJson} (GGG PoE2 v1 JSON)
            </span>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="rounded-md px-1.5 text-ink-3 hover:bg-veil-strong hover:text-ink"
            >
              ×
            </button>
          </div>
          <textarea
            value={importRaw}
            onChange={(e) => setImportRaw(e.target.value)}
            rows={4}
            placeholder='{"name":"My PoE2 Build","ascendancy":"Master at Arms","passives":["..."]}'
            className="nx-input w-full p-2.5 font-mono-num text-body"
          />
          {importError && <p className="mt-1.5 text-body text-loss-hi">{importError}</p>}
          <div className="mt-2.5 flex justify-end">
            <button
              type="button"
              onClick={handleImportSubmit}
              className="nx-btn-primary px-3.5 py-1.5 text-body"
            >
              {locale === 'fr' ? 'Charger le build' : 'Load build'}
            </button>
          </div>
        </div>
      )}

      {/* Main Split */}
      {subTab === 'pob2' ? (
        <Pob2AuditPanel locale={locale} alvaOverview={alvaOverview} />
      ) : (
        <div className="flex min-h-0 flex-1 gap-3.5 overflow-hidden">
          {/* Left Sidebar (292px) */}
          <aside className="flex w-[292px] shrink-0 flex-col gap-3.5 overflow-hidden">
            <div className="space-y-2.5 rounded-lg border border-line bg-surface p-3.5">
              <label className="block space-y-1">
                <span className="text-body text-ink-3">{t.builds.nameLabel}</span>
                <input
                  type="text"
                  value={build.name}
                  onChange={(e) => setBuild((b) => ({ ...b, name: e.target.value }))}
                  className="nx-input h-8 w-full px-2.5 text-body"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-body text-ink-3">{t.builds.ascendancyLabel}</span>
                <select
                  value={build.ascendancy || ''}
                  onChange={(e) => setBuild((b) => ({ ...b, ascendancy: e.target.value }))}
                  className="nx-select h-8 w-full px-2.5 text-body"
                >
                  {classes.map((c) =>
                    c.ascendancies.map((a) => (
                      <option key={a.id} value={a.name}>
                        {a.name} ({c.name})
                      </option>
                    ))
                  )}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-body text-ink-3">{t.builds.authorLabel}</span>
                <input
                  type="text"
                  value={build.author || ''}
                  onChange={(e) => setBuild((b) => ({ ...b, author: e.target.value }))}
                  className="nx-input h-8 w-full px-2.5 text-body"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-body text-ink-3">{t.builds.descLabel}</span>
                <textarea
                  rows={2}
                  value={build.description || ''}
                  onChange={(e) => setBuild((b) => ({ ...b, description: e.target.value }))}
                  className="nx-input w-full p-2 text-body"
                />
              </label>
            </div>

            {/* Local BuildPlanner/ Library */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-surface">
              <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
                <span className="flex items-center gap-1.5 text-lead font-medium text-ink">
                  <FolderOpen className="h-3.5 w-3.5 text-accent" />
                  {t.builds.localBuilds} ({localBuilds.length})
                </span>
                <button
                  type="button"
                  onClick={() => void refreshBuilds()}
                  className="rounded-md p-1 text-ink-3 transition-colors hover:bg-veil-strong hover:text-ink"
                  title="Rescan BuildPlanner/"
                  aria-label="Rescan local builds"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
                {localBuilds.length === 0 ? (
                  <p className="rounded-md bg-inset p-3 text-body leading-relaxed text-ink-3">
                    {t.builds.noLocalBuilds}
                  </p>
                ) : (
                  localBuilds.map((item) => {
                    const active = activeFileName === item.fileName;
                    return (
                      <div
                        key={item.fileName}
                        className={`group flex items-start justify-between gap-2 rounded-md border px-3 py-2 transition-colors ${
                          active
                            ? 'border-accent/45 bg-accent/12'
                            : 'border-line bg-inset hover:border-line-strong'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenBuild(item.fileName)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate font-medium text-ink">{item.name}</div>
                          <div className="mt-1 flex flex-wrap gap-x-2 font-mono-num text-small text-ink-3">
                            {item.ascendancy && (
                              <span className="font-sans text-accent">{item.ascendancy}</span>
                            )}
                            <span>{item.passiveCount} pts</span>
                            <span>{item.skillCount} gems</span>
                          </div>
                        </button>
                        {confirmDeleteFile === item.fileName ? (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingFile === item.fileName}
                              onClick={() => void handleDeleteBuild(item.fileName)}
                              className="rounded border border-loss/55 bg-loss/20 px-1.5 py-0.5 text-small font-semibold text-loss-hi hover:bg-loss/30 disabled:opacity-40"
                            >
                              {isFr ? 'Suppr.' : 'Delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteFile(null)}
                              aria-label={isFr ? 'Annuler' : 'Cancel'}
                              className="rounded px-1 py-0.5 text-small text-ink-3 hover:text-ink"
                            >
                              ×
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={deletingFile === item.fileName}
                            onClick={() => setConfirmDeleteFile(item.fileName)}
                            className="rounded-md p-1 text-ink-3 opacity-60 transition-colors hover:bg-loss/14 hover:text-loss-hi group-hover:opacity-100 disabled:opacity-30"
                            title={t.builds.deleteBuild}
                            aria-label={t.builds.deleteBuild}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </aside>

          {/* Right Workspace */}
          <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-surface">
            {subTab === 'meta' && (
              <MetaBuildsPanel
                locale={locale}
                onLoadTemplate={(template) => {
                  if (isDirty) {
                    setPendingDiscardAction({ kind: 'template', template });
                  } else {
                    executeLoadTemplate(template);
                  }
                }}
                onInstallImportedBuild={async (imported, srcName) => {
                  const safeFn = sanitizeBuildFilename(imported.name || srcName);
                  const json = serializeBuildFile(imported);
                  const savedPath = await saveLocalBuild(poe2DocsPath, safeFn, json);
                  if (!mountedRef.current) return;
                  resetSkillsDraftState(imported.skills?.length ?? 0);
                  setBuild(imported);
                  setSavedJsonSnapshot(json);
                  setActiveFileName(safeFn);
                  setPendingDiscardAction(null);
                  setSubTab('tree');
                  setStatusBanner(
                    locale === 'fr'
                      ? `« ${imported.name} » installé dans BuildPlanner/ (${savedPath})`
                      : `Installed "${imported.name}" into BuildPlanner/ (${savedPath})`
                  );
                  await refreshBuilds();
                }}
              />
            )}

            {subTab === 'tree' && (
              <>
                {/* Tree Toolbar */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-bar px-3.5 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex items-center">
                      <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-ink-3" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={t.builds.searchTreePlaceholder}
                        className="nx-input h-8 w-[280px] pr-2.5 pl-8 text-body"
                      />
                    </div>

                    <div className="nx-segment">
                      {([0, 1, 2] as const).map((ws) => (
                        <button
                          key={ws}
                          type="button"
                          onClick={() => setWeaponSetBrush(ws)}
                          className={`rounded-[5px] px-2.5 py-1 text-small font-medium transition-colors ${
                            weaponSetBrush === ws
                              ? ws === 1
                                ? 'bg-loss/22 text-loss-hi'
                                : ws === 2
                                  ? 'bg-info/22 text-info-hi'
                                  : 'bg-accent/20 text-accent-hi'
                              : 'text-ink-3 hover:text-ink'
                          }`}
                        >
                          {ws === 0
                            ? t.builds.weaponSetMain
                            : ws === 1
                              ? t.builds.weaponSet1
                              : t.builds.weaponSet2}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      aria-pressed={autoPathMode}
                      onClick={() => setAutoPathMode((v) => !v)}
                      className={`flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-body font-medium transition-colors ${
                        autoPathMode
                          ? 'border-gain/40 bg-gain/14 text-gain-hi'
                          : 'nx-btn'
                      }`}
                    >
                      <Route className="h-3.5 w-3.5" />
                      {t.builds.pathMode}
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={normalizedPassives.length === 0}
                      onClick={() => {
                        if (normalizedPassives.length > 0) {
                          setPendingDiscardAction({ kind: 'clear-passives' });
                        }
                      }}
                      className="rounded-md px-2.5 py-1 text-body text-ink-3 transition-colors hover:bg-loss/12 hover:text-loss-hi disabled:opacity-40"
                    >
                      {t.builds.clearPassives}
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadSkillTree(true)}
                      disabled={treeLoading}
                      className="nx-btn flex h-8 items-center gap-1.5 px-2.5 text-body"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t.builds.syncTree}
                    </button>
                  </div>
                </div>

                {/* Interactive Canvas */}
                <div className="relative min-h-0 flex-1 bg-ground">
                  {tree ? (
                    <PassiveTreeCanvas
                      tree={tree}
                      allocatedMap={allocatedMap}
                      searchQuery={searchQuery}
                      selectedAscendancyId={selectedAscendancy?.id}
                      focusClassIndex={selectedClass?.index}
                      locale={locale}
                      onClickNode={handleClickTreeNode}
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-3 text-ink-3">
                      {treeLoading ? (
                        <>
                          <RefreshCw className="h-5 w-5 animate-spin text-accent" />
                          <span className="text-body">{t.builds.treeLoading}</span>
                        </>
                      ) : (
                        <>
                          <p className="text-loss-hi">
                            {treeError || 'Passive tree not loaded.'}
                          </p>
                          <button
                            type="button"
                            onClick={() => void loadSkillTree(true)}
                            className="nx-btn-primary px-3.5 py-1.5 text-body"
                          >
                            {t.builds.syncTree}
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {/* Bottom Floating KPI Pill */}
                  <div className="nx-glass pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-3 px-3.5 py-2 font-mono-num text-body">
                    <span className="text-accent-hi">
                      {t.builds.allocated}: <b>{summary.totalAllocated}</b>
                    </span>
                    <span className="text-ink-3">
                      {t.builds.weaponSetMain}: {summary.mainSetPoints}
                    </span>
                    <span className="text-loss-hi">Set I: {summary.weaponSet1Points}</span>
                    <span className="text-info-hi">Set II: {summary.weaponSet2Points}</span>
                    <span className="text-ink-3">
                      {t.builds.keystones}: {summary.keystones.length}
                    </span>
                    <span className="text-ink-3">
                      {t.builds.notables}: {summary.notables.length}
                    </span>
                    <span className="text-info-hi">
                      {t.builds.jewels}: {summary.jewelSockets}
                    </span>
                    {tree && (
                      <span className="text-ink-3">{tree.nodes.length} nodes</span>
                    )}
                  </div>
                </div>
              </>
            )}

            {subTab === 'skills' && (
              <div className="min-h-0 flex-1 overflow-y-auto p-4">
                <div className="mb-3.5 flex items-center justify-between">
                  <h2 className="font-display text-title font-semibold text-ink">
                    {t.builds.tabSkills} ({normalizedSkills.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setSkillRowKeys((prev) => {
                        const aligned =
                          prev.length === normalizedSkills.length
                            ? prev
                            : normalizedSkills.map((_, i) => prev[i] ?? makeSkillRowKey());
                        return [...aligned, makeSkillRowKey()];
                      });
                      updateSkills([
                        ...normalizedSkills,
                        { id: '', additional_text: '', support_skills: [] },
                      ]);
                    }}
                    className="nx-btn-primary flex items-center gap-1.5 px-3 py-1.5 text-body"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {t.builds.addSkill}
                  </button>
                </div>
                {normalizedSkills.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-line-strong bg-inset p-6 text-center text-ink-3">
                    {locale === 'fr'
                      ? 'Aucune gemme configurée. Clique sur « Ajouter » pour lier tes compétences actives et soutiens.'
                      : 'No skill gems configured yet. Click Add to link your active skills and support gems.'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {normalizedSkills.map((sk, idx) => {
                      const rowKey = getSkillRowKey(idx);
                      return (
                        <div
                          key={rowKey}
                          className="rounded-lg border border-line bg-inset p-3.5"
                        >
                          <div className="grid grid-cols-12 gap-2">
                            <input
                              type="text"
                              value={sk.id}
                              placeholder={
                                isFr
                                  ? 'Compétence active (ex. Lightning Spear)'
                                  : 'Active Skill Gem ID / Name (e.g. Lightning Spear)'
                              }
                              onChange={(e) => {
                                const copy = [...normalizedSkills];
                                copy[idx] = { ...sk, id: e.target.value };
                                updateSkills(copy);
                              }}
                              className="nx-input col-span-5 h-8 px-2.5 text-body"
                            />
                            <input
                              type="text"
                              value={sk.additional_text || ''}
                              placeholder={
                                isFr
                                  ? 'Notes (ex. Niv 18, Qualité 20%)'
                                  : 'Notes (e.g. Lv 18, 20% Quality)'
                              }
                              onChange={(e) => {
                                const copy = [...normalizedSkills];
                                copy[idx] = { ...sk, additional_text: e.target.value };
                                updateSkills(copy);
                              }}
                              className="nx-input col-span-6 h-8 px-2.5 text-body"
                            />
                            <button
                              type="button"
                              aria-label="Remove skill"
                              onClick={() => {
                                setSkillRowKeys((prev) => prev.filter((_, i) => i !== idx));
                                setSupportDrafts((prev) => {
                                  if (!(rowKey in prev)) return prev;
                                  const next = { ...prev };
                                  delete next[rowKey];
                                  return next;
                                });
                                updateSkills(normalizedSkills.filter((_, i) => i !== idx));
                              }}
                              className="col-span-1 flex items-center justify-center rounded-md border border-line text-ink-3 transition-colors hover:border-loss/45 hover:bg-loss/12 hover:text-loss-hi"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="mt-2">
                            <input
                              type="text"
                              value={
                                supportDrafts[rowKey] ??
                                (sk.support_skills || [])
                                  .map((sup) => (typeof sup === 'string' ? sup : sup.id))
                                  .join(', ')
                              }
                              placeholder={
                                locale === 'fr'
                                  ? 'Soutiens liés (séparés par virgule : Concentrated Effect, Martial Tempo…)'
                                  : 'Linked supports (comma separated: Concentrated Effect, Martial Tempo…)'
                              }
                              onChange={(e) => {
                                setSupportDrafts((prev) => ({
                                  ...prev,
                                  [rowKey]: e.target.value,
                                }));
                              }}
                              onBlur={(e) => {
                                const supports = parseSupportsForSkill(sk, e.target.value);
                                const copy = [...normalizedSkills];
                                copy[idx] = { ...sk, support_skills: supports };
                                updateSkills(copy);
                                setSupportDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[rowKey];
                                  return next;
                                });
                              }}
                              className="nx-input h-8 w-full px-2.5 font-mono-num text-body text-info-hi"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {subTab === 'gear' && (
              <div className="min-h-0 flex-1 overflow-y-auto p-4">
                <div className="mb-3.5 flex items-center justify-between">
                  <h2 className="font-display text-title font-semibold text-ink">
                    {t.builds.tabGear} ({(build.inventory_slots || []).length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      const cur = build.inventory_slots || [];
                      setSlotRowKeys((prev) => {
                        const aligned =
                          prev.length === cur.length
                            ? prev
                            : cur.map((_, i) => prev[i] ?? makeSlotRowKey());
                        return [...aligned, makeSlotRowKey()];
                      });
                      updateSlots([
                        ...cur,
                        { slot: POE2_INVENTORY_SLOTS[0], item_name: '', notes: '' },
                      ]);
                    }}
                    className="nx-btn-primary flex items-center gap-1.5 px-3 py-1.5 text-body"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {t.builds.addSlot}
                  </button>
                </div>
                {(build.inventory_slots || []).length === 0 ? (
                  <div className="rounded-lg border border-dashed border-line-strong bg-inset p-6 text-center text-ink-3">
                    {locale === 'fr'
                      ? 'Aucun emplacement d’équipement défini. Ajoute tes pièces clés et priorités de craft.'
                      : 'No gear slots defined yet. Add your target bases, uniques, and stat priorities.'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {(build.inventory_slots || []).map((slot, idx) => (
                      <div
                        key={getSlotRowKey(idx)}
                        className="grid grid-cols-12 gap-2 rounded-lg border border-line bg-inset p-3"
                      >
                        <select
                          value={slot.slot}
                          onChange={(e) => {
                            const copy = [...(build.inventory_slots || [])];
                            copy[idx] = { ...slot, slot: e.target.value };
                            updateSlots(copy);
                          }}
                          className="nx-select col-span-3 h-8 px-2.5 text-body"
                        >
                          {POE2_INVENTORY_SLOTS.map((sl) => (
                            <option key={sl} value={sl}>
                              {sl}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={slot.item_name || ''}
                          placeholder={isFr ? 'Base / Objet unique' : 'Base / Unique Item'}
                          onChange={(e) => {
                            const copy = [...(build.inventory_slots || [])];
                            copy[idx] = { ...slot, item_name: e.target.value };
                            updateSlots(copy);
                          }}
                          className="nx-input col-span-3 h-8 px-2.5 text-body"
                        />
                        <input
                          type="text"
                          value={slot.notes || ''}
                          placeholder={
                            isFr
                              ? 'Priorités de stats & objectif de craft…'
                              : 'Stat priorities & crafting target…'
                          }
                          onChange={(e) => {
                            const copy = [...(build.inventory_slots || [])];
                            copy[idx] = { ...slot, notes: e.target.value };
                            updateSlots(copy);
                          }}
                          className="nx-input col-span-5 h-8 px-2.5 text-body"
                        />
                        <button
                          type="button"
                          aria-label={isFr ? 'Supprimer cet emplacement' : 'Remove slot'}
                          onClick={() => {
                            setSlotRowKeys((prev) => prev.filter((_, i) => i !== idx));
                            updateSlots((build.inventory_slots || []).filter((_, i) => i !== idx));
                          }}
                          className="col-span-1 flex items-center justify-center rounded-md border border-line text-ink-3 transition-colors hover:border-loss/45 hover:bg-loss/12 hover:text-loss-hi"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {subTab === 'summary' && (
              <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-2">
                <div className="space-y-4">
                  <h2 className="font-display text-title font-semibold text-ink">
                    {locale === 'fr'
                      ? 'Bonus cumulés de l’arbre passif'
                      : 'Aggregated passive tree bonuses'}
                  </h2>
                  <div className="grid grid-cols-3 gap-2.5 font-mono-num">
                    <div className="rounded-lg border border-loss/30 bg-loss/10 p-3 text-center">
                      <div className="font-sans text-small font-medium text-loss-hi">
                        {isFr ? 'Force' : 'Strength'}
                      </div>
                      <div className="mt-0.5 text-heading font-semibold text-ink">
                        +{summary.attributes.str}
                      </div>
                    </div>
                    <div className="rounded-lg border border-gain/30 bg-gain/10 p-3 text-center">
                      <div className="font-sans text-small font-medium text-gain-hi">
                        {isFr ? 'Dextérité' : 'Dexterity'}
                      </div>
                      <div className="mt-0.5 text-heading font-semibold text-ink">
                        +{summary.attributes.dex}
                      </div>
                    </div>
                    <div className="rounded-lg border border-info/30 bg-info/10 p-3 text-center">
                      <div className="font-sans text-small font-medium text-info-hi">
                        Intelligence
                      </div>
                      <div className="mt-0.5 text-heading font-semibold text-ink">
                        +{summary.attributes.int}
                      </div>
                    </div>
                  </div>

                  {summary.keystones.length > 0 && (
                    <div>
                      <div className="mb-1.5 text-body font-medium text-ink-3">Keystones</div>
                      <div className="flex flex-wrap gap-1.5">
                        {summary.keystones.map((k) => (
                          <span
                            key={k}
                            className="rounded-md border border-accent/40 bg-accent/14 px-2.5 py-0.5 text-body font-medium text-accent-hi"
                          >
                            {k}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="mb-1.5 text-body font-medium text-ink-3">
                      {locale === 'fr' ? 'Modificateurs principaux' : 'Top modifiers'}
                    </div>
                    <div className="space-y-1 rounded-lg border border-line bg-inset p-2">
                      {summary.aggregatedStats.length === 0 ? (
                        <div className="p-2 text-ink-3">
                          {locale === 'fr'
                            ? 'Alloue des passifs sur l’arbre pour agréger les stats.'
                            : 'Allocate passives on the tree to aggregate stats.'}
                        </div>
                      ) : (
                        summary.aggregatedStats.map((st, idx) => (
                          <div
                            key={idx}
                            className="flex justify-between rounded-md px-2.5 py-1.5 text-body hover:bg-veil"
                          >
                            <span className="text-ink-2">{st.label}</span>
                            <span className="font-mono-num font-semibold text-ink">
                              {st.isPercent
                                ? `${st.value > 0 ? '+' : ''}${st.value}%`
                                : `+${st.value}`}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex min-h-[280px] flex-col">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-lead font-medium text-ink">
                      <FileCode2 className="h-3.5 w-3.5 text-accent" />
                      Official PoE2 .build ({sanitizeBuildFilename(build.name)})
                    </span>
                  </div>
                  <pre className="min-h-0 flex-1 overflow-auto rounded-lg border border-line bg-inset p-3.5 font-mono-num text-body leading-relaxed text-ink-2">
                    {serializedJson}
                  </pre>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
