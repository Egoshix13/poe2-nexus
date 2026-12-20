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
  Save,
  Search,
  Sparkles,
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
  locale: Locale;
  externalBuildToImport?: Poe2BuildFile | null;
  onConsumedExternalBuild?: () => void;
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
  locale,
  externalBuildToImport,
  onConsumedExternalBuild,
}) => {
  const t = getDictionary(locale);

  const [subTab, setSubTab] = useState<BuildSubTab>('meta');
  const [localBuilds, setLocalBuilds] = useState<LocalBuildSummary[]>([]);
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const [build, setBuild] = useState<Poe2BuildFile>(createBlankBuild);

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

  const refreshBuilds = useCallback(async () => {
    try {
      const list = await listLocalBuilds(poe2DocsPath);
      setLocalBuilds(list);
    } catch {
      setLocalBuilds([]);
    }
  }, [poe2DocsPath]);

  const loadSkillTree = useCallback(async (force = false) => {
    setTreeLoading(true);
    setTreeError(null);
    try {
      const data = await fetchPoe2SkillTree(force);
      setTree(data);
    } catch (err) {
      setTreeError(String(err));
    } finally {
      setTreeLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshBuilds();
    void loadSkillTree(false);
  }, [refreshBuilds, loadSkillTree]);

  const skillRowSeqRef = useRef(0);
  const makeSkillRowKey = () => `sk-${++skillRowSeqRef.current}`;
  const [skillRowKeys, setSkillRowKeys] = useState<string[]>([]);
  const [supportDrafts, setSupportDrafts] = useState<Record<string, string>>({});

  const resetSkillsDraftState = useCallback((count: number) => {
    setSkillRowKeys(Array.from({ length: count }, () => makeSkillRowKey()));
    setSupportDrafts({});
  }, []);

  // Ensure skillRowKeys stays aligned if skills length changes from any path
  const getSkillRowKey = (idx: number) => skillRowKeys[idx] ?? `idx-${idx}`;

  // Accept character tree export from AccountView
  useEffect(() => {
    if (!externalBuildToImport) return;
    resetSkillsDraftState(externalBuildToImport.skills?.length ?? 0);
    setBuild(externalBuildToImport);
    setActiveFileName(null);
    setSubTab('tree');
    setStatusBanner(
      locale === 'fr'
        ? `« ${externalBuildToImport.name} » chargé — clique sur Sauvegarder pour l'installer dans PoE2.`
        : `Loaded "${externalBuildToImport.name}" — click Save to install in PoE2.`
    );
    onConsumedExternalBuild?.();
  }, [externalBuildToImport, onConsumedExternalBuild, locale, resetSkillsDraftState]);

  // Translate numeric GGG OAuth skill hashes (e.g. "52") into official PoE2 PassiveSkills node IDs once tree loads
  useEffect(() => {
    if (!tree || !build.passives?.length) return;
    const byId = new Map(tree.nodes.map((n) => [n.id, n]));
    const bySkill = new Map(tree.nodes.map((n) => [n.skill, n]));
    let changed = false;
    const translated = build.passives.map((entry) => {
      const rawId = typeof entry === 'string' ? entry : entry.id;
      if (byId.has(rawId)) return entry;
      const resolved = bySkill.get(rawId);
      if (!resolved) return entry;
      changed = true;
      return typeof entry === 'string' ? resolved.id : { ...entry, id: resolved.id };
    });
    if (changed) {
      setBuild((prev) => ({ ...prev, passives: translated }));
    }
  }, [tree, build.passives]);

  const parseSupportsForSkill = (sk: BuildSkillObject, draft: string) => {
    const existingById = new Map(
      (sk.support_skills || []).map((sup) => [
        typeof sup === 'string' ? sup : sup.id,
        sup,
      ])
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

  const normalizedPassives = useMemo(() => normalizeBuildPassives(build.passives), [build.passives]);

  const allocatedMap = useMemo(() => {
    const m = new Map<string, (typeof normalizedPassives)[number]>();
    for (const p of normalizedPassives) m.set(p.id, p);
    return m;
  }, [normalizedPassives]);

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

  const summary = useMemo(
    () => summarizeBuildPassives(normalizedPassives, nodeById),
    [normalizedPassives, nodeById]
  );

  const serializedJson = useMemo(() => serializeBuildFile(build), [build]);

  const handleOpenBuild = async (fileName: string) => {
    try {
      const raw = await readLocalBuild(poe2DocsPath, fileName);
      const { build: parsed, errors } = parseBuildFileJson(raw);
      if (parsed) {
        resetSkillsDraftState(parsed.skills?.length ?? 0);
        setBuild(parsed);
        setActiveFileName(fileName);
        setStatusBanner(errors.length ? `Loaded with warnings: ${errors.join('; ')}` : null);
      } else {
        setStatusBanner(errors.join('; '));
      }
    } catch (err) {
      setStatusBanner(String(err));
    }
  };

  const handleSaveBuild = async () => {
    try {
      let buildToSave = build;
      let jsonToSave = serializedJson;
      if (Object.keys(supportDrafts).length > 0) {
        const committedSkills = normalizedSkills.map((sk, idx) => {
          const rowKey = getSkillRowKey(idx);
          const draft = supportDrafts[rowKey];
          if (draft === undefined) return sk;
          return { ...sk, support_skills: parseSupportsForSkill(sk, draft) };
        });
        buildToSave = { ...build, skills: committedSkills };
        jsonToSave = serializeBuildFile(buildToSave);
        setBuild(buildToSave);
        setSupportDrafts({});
      }
      const fileName = activeFileName || sanitizeBuildFilename(buildToSave.name);
      const savedPath = await saveLocalBuild(poe2DocsPath, fileName, jsonToSave);
      setActiveFileName(fileName);
      setStatusBanner(`${t.builds.savedSuccess} (${savedPath})`);
      await refreshBuilds();
    } catch (err) {
      setStatusBanner(`Save failed: ${String(err)}`);
    }
  };

  const handleDeleteBuild = async (fileName: string) => {
    try {
      await deleteLocalBuild(poe2DocsPath, fileName);
      if (activeFileName === fileName) {
        setActiveFileName(null);
        resetSkillsDraftState(0);
        setBuild(createBlankBuild());
      }
      await refreshBuilds();
    } catch (err) {
      setStatusBanner(String(err));
    }
  };

  const handleClickTreeNode = useCallback(
    (node: CompactTreeNode) => {
      const existing = allocatedMap.get(node.id);
      const nextMap = new Map(allocatedMap);

      if (existing) {
        // If clicking an already allocated node with the same brush, deallocate it; else switch weapon set
        if (existing.weaponSet === weaponSetBrush) {
          nextMap.delete(node.id);
        } else {
          nextMap.set(node.id, { ...existing, weaponSet: weaponSetBrush });
        }
      } else if (autoPathMode && tree) {
        // Shortest BFS path from allocated skills (or class start) to clicked target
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
    [allocatedMap, weaponSetBrush, autoPathMode, tree, normalizedPassives, nodeById, nodeBySkill, selectedClass]
  );

  const handleImportSubmit = () => {
    const { build: parsed, errors } = parseBuildFileJson(importRaw);
    if (!parsed) {
      setImportError(errors.join('; '));
      return;
    }
    resetSkillsDraftState(parsed.skills?.length ?? 0);
    setBuild(parsed);
    setActiveFileName(null);
    setImportOpen(false);
    setImportRaw('');
    setImportError(null);
    setStatusBanner(`Imported "${parsed.name}" — ready to save into PoE2 BuildPlanner/.`);
  };

  const normalizedSkills: BuildSkillObject[] = useMemo(
    () =>
      (build.skills || []).map((s) =>
        typeof s === 'string' ? { id: s, support_skills: [] } : { support_skills: [], ...s }
      ),
    [build.skills]
  );

  const updateSkills = (next: BuildSkillObject[]) => setBuild((prev) => ({ ...prev, skills: next }));

  const updateSlots = (next: BuildInventorySlot[]) =>
    setBuild((prev) => ({ ...prev, inventory_slots: next }));

  return (
    <div className="flex h-full w-full flex-col gap-3 overflow-hidden bg-[#111315] p-3.5 text-xs">
      {/* Floating Modern Command Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] px-3.5 py-2 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-xs font-bold tracking-[0.14em] text-[#e6e8ea] uppercase">
            {t.builds.title}
          </h1>
          <div className="flex items-center gap-0.5 rounded-[2px] border border-[#2a2f35] bg-[#0f1113] p-0.5">
            {(['meta', 'pob2', 'tree', 'skills', 'gear', 'summary'] as BuildSubTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setSubTab(tab)}
                className={`rounded-[2px] px-2.5 py-1 text-[11px] font-medium transition-all ${
                  subTab === tab
                    ? 'bg-[#c94a38]/20 text-[#eceef0] ring-1 ring-[#c94a38]/35'
                    : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
                }`}
              >
                {tab === 'meta'
                  ? locale === 'fr'
                    ? 'Méta 1.0 Vérifiés'
                    : 'Verified Meta 1.0'
                  : tab === 'pob2'
                    ? locale === 'fr'
                      ? 'PoB2 Audit'
                      : 'PoB2 Audit'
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

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const blank = createBlankBuild();
              resetSkillsDraftState(blank.skills?.length ?? 0);
              setBuild(blank);
              setActiveFileName(null);
              setStatusBanner(null);
            }}
            className="flex h-7.5 items-center gap-1.5 rounded-[2px] border border-[#323840] bg-white/[0.04] px-2.5 text-[11px] font-medium text-zinc-200 transition-all hover:border-[#c94a38]/40 hover:bg-white/[0.07] hover:text-[#eceef0]"
          >
            <Plus className="h-3.5 w-3.5" />
            {t.builds.newBuild}
          </button>
          <button
            type="button"
            onClick={() => setImportOpen((v) => !v)}
            className="flex h-7.5 items-center gap-1.5 rounded-[2px] border border-[#323840] bg-white/[0.04] px-2.5 text-[11px] font-medium text-zinc-200 transition-all hover:border-[#c94a38]/40 hover:bg-white/[0.07] hover:text-[#eceef0]"
          >
            <Upload className="h-3.5 w-3.5" />
            {t.builds.importJson}
          </button>
          <button
            type="button"
            onClick={() => {
              void copyClipboardText(serializedJson).catch(() => {});
              setCopiedJson(true);
              setTimeout(() => setCopiedJson(false), 1500);
            }}
            className="flex h-7.5 items-center gap-1.5 rounded-[2px] border border-[#323840] bg-white/[0.04] px-2.5 text-[11px] font-medium text-zinc-200 transition-all hover:border-[#c94a38]/40 hover:bg-white/[0.07] hover:text-[#eceef0]"
          >
            {copiedJson ? <Check className="h-3.5 w-3.5 text-[#4ea87b]" /> : <Copy className="h-3.5 w-3.5" />}
            {t.builds.exportJson}
          </button>
          <button
            type="button"
            onClick={() => void handleSaveBuild()}
            className="nx-btn-gold flex h-7.5 items-center gap-1.5 rounded-[2px] px-3.5 text-[11px] font-semibold"
          >
            <Save className="h-3.5 w-3.5" />
            {t.builds.saveToGame}
          </button>
        </div>
      </div>

      {statusBanner && (
        <div className="flex shrink-0 items-center justify-between rounded-[2px] border border-[#c94a38]/30 bg-[#1a1d21] px-3.5 py-2 font-mono-num text-[11px] text-[#eceef0]">
          <span>{statusBanner}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="rounded-md px-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
          >
            ×
          </button>
        </div>
      )}

      {importOpen && (
        <div className="shrink-0 rounded-[2px] border border-[#c94a38]/30 bg-[#1a1d21] p-3.5 shadow-sm">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono-num text-[10.5px] font-semibold tracking-wider text-[#e6e8ea] uppercase">
              {t.builds.importJson} (GGG PoE2 v1 JSON)
            </span>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="rounded-md px-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
            >
              ×
            </button>
          </div>
          <textarea
            value={importRaw}
            onChange={(e) => setImportRaw(e.target.value)}
            rows={4}
            placeholder='{"name":"My PoE2 Build","ascendancy":"Master at Arms","passives":["..."]}'
            className="nx-input w-full p-2.5 font-mono-num text-[11px]"
          />
          {importError && <p className="mt-1.5 text-[11px] text-rose-400">{importError}</p>}
          <div className="mt-2.5 flex justify-end gap-2">
            <button
              type="button"
              onClick={handleImportSubmit}
              className="nx-btn-gold rounded-[2px] px-3.5 py-1.5 text-[11px] font-semibold"
            >
              Load Build
            </button>
          </div>
        </div>
      )}

      {/* Main Split: Floating Left Sidebar | Floating Right Workspace */}
      {subTab === 'pob2' ? (
        <Pob2AuditPanel locale={locale} />
      ) : (
      <div className="flex min-h-0 flex-1 gap-3 overflow-hidden">
        {/* Left Sidebar (276px): Metadata Card + Installed .build Library Card */}
        <aside className="flex w-[276px] shrink-0 flex-col gap-3 overflow-hidden">
          <div className="space-y-2.5 rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] p-3.5 shadow-sm">
            <label className="block space-y-1">
              <span className="text-[10px] font-medium text-zinc-400 uppercase">{t.builds.nameLabel}</span>
              <input
                type="text"
                value={build.name}
                onChange={(e) => setBuild((b) => ({ ...b, name: e.target.value }))}
                className="nx-input h-8 w-full px-2.5 text-xs text-zinc-100"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[10px] font-medium text-zinc-400 uppercase">
                  {t.builds.ascendancyLabel}
                </span>
                <select
                  value={build.ascendancy || ''}
                  onChange={(e) => setBuild((b) => ({ ...b, ascendancy: e.target.value }))}
                  className="nx-select h-8 w-full px-2 text-[11px]"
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
                <span className="text-[10px] font-medium text-zinc-400 uppercase">{t.builds.authorLabel}</span>
                <input
                  type="text"
                  value={build.author || ''}
                  onChange={(e) => setBuild((b) => ({ ...b, author: e.target.value }))}
                  className="nx-input h-8 w-full px-2.5 text-[11px]"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-[10px] font-medium text-zinc-400 uppercase">{t.builds.descLabel}</span>
              <textarea
                rows={2}
                value={build.description || ''}
                onChange={(e) => setBuild((b) => ({ ...b, description: e.target.value }))}
                className="nx-input w-full p-2 text-[11px]"
              />
            </label>
          </div>

          {/* Local BuildPlanner/ Library */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] shadow-sm">
            <div className="flex items-center justify-between border-b border-[#2a2f35] px-3.5 py-2.5">
              <span className="flex items-center gap-1.5 font-mono-num text-[10.5px] font-semibold tracking-wider text-[#e6e8ea] uppercase">
                <FolderOpen className="h-3.5 w-3.5" />
                {t.builds.localBuilds} ({localBuilds.length})
              </span>
              <button
                type="button"
                onClick={() => void refreshBuilds()}
                className="rounded-[2px] p-1 text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-[#e6e8ea]"
                title="Rescan BuildPlanner/"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {localBuilds.length === 0 ? (
                <p className="rounded-[2px] bg-[#16191c] p-3 text-[11px] leading-relaxed text-zinc-500">
                  {t.builds.noLocalBuilds}
                </p>
              ) : (
                localBuilds.map((item) => {
                  const active = activeFileName === item.fileName;
                  return (
                    <div
                      key={item.fileName}
                      className={`group flex items-start justify-between gap-2 rounded-[2px] border px-3 py-2.5 transition-all ${
                        active
                          ? 'border-[#c94a38]/45 bg-[#c94a38]/15'
                          : 'border-white/[0.04] bg-[#16191c] hover:border-white/12 hover:bg-white/[0.03]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleOpenBuild(item.fileName)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate font-semibold text-zinc-100">{item.name}</div>
                        <div className="mt-1 flex flex-wrap gap-x-2 font-mono-num text-[10px] text-zinc-500">
                          {item.ascendancy && <span className="text-[#e6e8ea]">{item.ascendancy}</span>}
                          <span>{item.passiveCount} pts</span>
                          <span>{item.skillCount} gems</span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteBuild(item.fileName)}
                        className="rounded-[2px] p-1 text-zinc-500 opacity-50 transition-all hover:bg-rose-500/15 hover:text-rose-400 group-hover:opacity-100"
                        title={t.builds.deleteBuild}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </aside>

        {/* Right Workspace Card */}
        <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] shadow-sm">
          {subTab === 'meta' && (
            <MetaBuildsPanel
              locale={locale}
              onLoadTemplate={(template) => {
                resetSkillsDraftState(template.skills?.length ?? 0);
                setBuild(template);
                setActiveFileName(null);
                setSubTab('tree');
                setStatusBanner(
                  locale === 'fr'
                    ? `Modèle « ${template.name} » chargé — tu peux annoter ton arbre ou importer le .build officiel de l’auteur.`
                    : `Loaded template "${template.name}" — customize your tree or drop the author's official .build file.`
                );
              }}
              onInstallImportedBuild={async (imported, srcName) => {
                const safeFn = sanitizeBuildFilename(imported.name || srcName);
                const json = serializeBuildFile(imported);
                const savedPath = await saveLocalBuild(poe2DocsPath, safeFn, json);
                resetSkillsDraftState(imported.skills?.length ?? 0);
                setBuild(imported);
                setActiveFileName(safeFn);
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
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#2a2f35] bg-[#14171a] px-3.5 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex items-center">
                    <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-zinc-500" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t.builds.searchTreePlaceholder}
                      className="nx-input h-7.5 w-[240px] pr-2.5 pl-8 text-[11px]"
                    />
                  </div>

                  {/* Weapon Set Brush */}
                  <div className="flex items-center gap-0.5 rounded-[2px] border border-[#2a2f35] bg-[#0f1113] p-0.5">
                    {([0, 1, 2] as const).map((ws) => (
                      <button
                        key={ws}
                        type="button"
                        onClick={() => setWeaponSetBrush(ws)}
                        className={`rounded-[2px] px-2.5 py-1 font-mono-num text-[10px] font-medium uppercase transition-all ${
                          weaponSetBrush === ws
                            ? ws === 1
                              ? 'bg-[#c94343]/30 text-rose-200 ring-1 ring-rose-500/40'
                              : ws === 2
                                ? 'bg-[#3b82c4]/30 text-sky-200 ring-1 ring-sky-500/40'
                                : 'bg-[#c94a38]/20 text-[#eceef0] ring-1 ring-[#c94a38]/35'
                            : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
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
                    onClick={() => setAutoPathMode((v) => !v)}
                    className={`flex h-7.5 items-center gap-1.5 rounded-[2px] border px-2.5 font-mono-num text-[10.5px] font-medium transition-all ${
                      autoPathMode
                        ? 'border-[#4ea87b]/45 bg-[#4ea87b]/15 text-emerald-200'
                        : 'border-[#323840] bg-white/[0.03] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Sparkles className="h-3 w-3" />
                    {t.builds.pathMode}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBuild((b) => ({ ...b, passives: [] }))}
                    className="rounded-[2px] px-2 py-1 font-mono-num text-[10.5px] text-zinc-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
                  >
                    {t.builds.clearPassives}
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadSkillTree(true)}
                    disabled={treeLoading}
                    className="flex h-7.5 items-center gap-1.5 rounded-[2px] border border-[#323840] bg-white/[0.04] px-2.5 font-mono-num text-[10.5px] text-zinc-300 transition-all hover:border-[#c94a38]/40 hover:text-[#eceef0]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t.builds.syncTree}
                  </button>
                </div>
              </div>

              {/* Interactive Canvas */}
              <div className="relative min-h-0 flex-1 bg-[#0f1113]">
                {tree ? (
                  <PassiveTreeCanvas
                    tree={tree}
                    allocatedMap={allocatedMap}
                    searchQuery={searchQuery}
                    selectedAscendancyId={selectedAscendancy?.id}
                    focusClassIndex={selectedClass?.index}
                    onClickNode={handleClickTreeNode}
                  />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-3 text-zinc-400">
                    {treeLoading ? (
                      <>
                        <RefreshCw className="h-5 w-5 animate-spin text-[#d8dee4]" />
                        <span className="font-mono-num text-xs">{t.builds.treeLoading}</span>
                      </>
                    ) : (
                      <>
                        <p className="text-rose-300">{treeError || 'Passive tree not loaded.'}</p>
                        <button
                          type="button"
                          onClick={() => void loadSkillTree(true)}
                          className="nx-btn-gold rounded-[2px] px-3.5 py-1.5 text-[11px] font-semibold"
                        >
                          {t.builds.syncTree}
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* Bottom Compact Floating KPI Pill */}
                <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-3 rounded-[2px] border border-[#323840] bg-[#14171a]/90 px-3.5 py-2 font-mono-num text-[10.5px] shadow-xl backdrop-blur-md">
                  <span className="text-[#eceef0]">
                    {t.builds.allocated}: <b>{summary.totalAllocated}</b>
                  </span>
                  <span className="text-zinc-400">
                    {t.builds.weaponSetMain}: {summary.mainSetPoints}
                  </span>
                  <span className="text-rose-300">Set I: {summary.weaponSet1Points}</span>
                  <span className="text-sky-300">Set II: {summary.weaponSet2Points}</span>
                  <span className="text-zinc-400">
                    {t.builds.keystones}: {summary.keystones.length}
                  </span>
                  <span className="text-zinc-400">
                    {t.builds.notables}: {summary.notables.length}
                  </span>
                  <span className="text-cyan-300">
                    {t.builds.jewels}: {summary.jewelSockets}
                  </span>
                  {tree && (
                    <span className="text-zinc-500">
                      {t.builds.treeReady} · {tree.nodes.length} nodes
                    </span>
                  )}
                </div>
              </div>
            </>
          )}

          {subTab === 'skills' && (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <div className="mb-3.5 flex items-center justify-between">
                <h2 className="font-mono-num text-[11px] font-semibold tracking-wider text-[#e6e8ea] uppercase">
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
                  className="nx-btn-gold flex items-center gap-1.5 rounded-[2px] px-3 py-1.5 text-[11px] font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t.builds.addSkill}
                </button>
              </div>
              {normalizedSkills.length === 0 ? (
                <div className="rounded-[2px] border border-dashed border-[#323840] bg-[#16191c] p-6 text-center text-zinc-400">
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
                      className="rounded-[2px] border border-[#2a2f35] bg-[#16191c] p-3.5"
                    >
                      <div className="grid grid-cols-12 gap-2">
                        <input
                          type="text"
                          value={sk.id}
                          placeholder="Active Skill Gem ID / Name (e.g. Lightning Spear)"
                          onChange={(e) => {
                            const copy = [...normalizedSkills];
                            copy[idx] = { ...sk, id: e.target.value };
                            updateSkills(copy);
                          }}
                          className="nx-input col-span-5 h-8 px-2.5 text-xs"
                        />
                        <input
                          type="text"
                          value={sk.additional_text || ''}
                          placeholder="Notes (e.g. Lv 18, 20% Quality)"
                          onChange={(e) => {
                            const copy = [...normalizedSkills];
                            copy[idx] = { ...sk, additional_text: e.target.value };
                            updateSkills(copy);
                          }}
                          className="nx-input col-span-6 h-8 px-2.5 text-xs"
                        />
                        <button
                          type="button"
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
                          className="col-span-1 flex items-center justify-center rounded-[2px] border border-[#323840] bg-white/[0.03] text-zinc-400 transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400"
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
                              ? 'Soutiens liés (séparés par virgule : Concentrated Effect, Martial Tempo...)'
                              : 'Linked Supports (comma separated: Concentrated Effect, Martial Tempo...)'
                          }
                          onChange={(e) => {
                            setSupportDrafts((prev) => ({ ...prev, [rowKey]: e.target.value }));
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
                          className="nx-input h-8 w-full px-2.5 font-mono-num text-[11px] text-sky-200"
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
                <h2 className="font-mono-num text-[11px] font-semibold tracking-wider text-[#e6e8ea] uppercase">
                  {t.builds.tabGear} ({(build.inventory_slots || []).length})
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    updateSlots([
                      ...(build.inventory_slots || []),
                      { slot: POE2_INVENTORY_SLOTS[0], item_name: '', notes: '' },
                    ])
                  }
                  className="nx-btn-gold flex items-center gap-1.5 rounded-[2px] px-3 py-1.5 text-[11px] font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t.builds.addSlot}
                </button>
              </div>
              {(build.inventory_slots || []).length === 0 ? (
                <div className="rounded-[2px] border border-dashed border-[#323840] bg-[#16191c] p-6 text-center text-zinc-400">
                  {locale === 'fr'
                    ? 'Aucun emplacement d’équipement défini. Ajoute tes pièces clés et priorités de craft.'
                    : 'No gear slots defined yet. Add your target bases, uniques, and stat priorities.'}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {(build.inventory_slots || []).map((slot, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 rounded-[2px] border border-[#2a2f35] bg-[#16191c] p-3"
                    >
                      <select
                        value={slot.slot}
                        onChange={(e) => {
                          const copy = [...(build.inventory_slots || [])];
                          copy[idx] = { ...slot, slot: e.target.value };
                          updateSlots(copy);
                        }}
                        className="nx-select col-span-3 h-8 px-2.5 text-[11px]"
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
                        placeholder="Base / Unique Item"
                        onChange={(e) => {
                          const copy = [...(build.inventory_slots || [])];
                          copy[idx] = { ...slot, item_name: e.target.value };
                          updateSlots(copy);
                        }}
                        className="nx-input col-span-3 h-8 px-2.5 text-[11px]"
                      />
                      <input
                        type="text"
                        value={slot.notes || ''}
                        placeholder="Stat priorities & crafting target..."
                        onChange={(e) => {
                          const copy = [...(build.inventory_slots || [])];
                          copy[idx] = { ...slot, notes: e.target.value };
                          updateSlots(copy);
                        }}
                        className="nx-input col-span-5 h-8 px-2.5 text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateSlots((build.inventory_slots || []).filter((_, i) => i !== idx))
                        }
                        className="col-span-1 flex items-center justify-center rounded-[2px] border border-[#323840] bg-white/[0.03] text-zinc-400 transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400"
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
                <h2 className="font-mono-num text-[10.5px] font-semibold tracking-wider text-[#e6e8ea] uppercase">
                  Aggregated Passive Tree Bonuses
                </h2>
                <div className="grid grid-cols-3 gap-2.5 font-mono-num">
                  <div className="rounded-[2px] border border-rose-500/25 bg-rose-500/10 p-3 text-center">
                    <div className="text-[9.5px] font-semibold text-rose-300 uppercase">Strength</div>
                    <div className="mt-0.5 text-lg font-bold text-zinc-100">+{summary.attributes.str}</div>
                  </div>
                  <div className="rounded-[2px] border border-emerald-500/25 bg-emerald-500/10 p-3 text-center">
                    <div className="text-[9.5px] font-semibold text-emerald-300 uppercase">Dexterity</div>
                    <div className="mt-0.5 text-lg font-bold text-zinc-100">+{summary.attributes.dex}</div>
                  </div>
                  <div className="rounded-[2px] border border-sky-500/25 bg-sky-500/10 p-3 text-center">
                    <div className="text-[9.5px] font-semibold text-sky-300 uppercase">Intelligence</div>
                    <div className="mt-0.5 text-lg font-bold text-zinc-100">+{summary.attributes.int}</div>
                  </div>
                </div>

                {summary.keystones.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-[10px] font-medium text-zinc-400 uppercase">Keystones</div>
                    <div className="flex flex-wrap gap-1.5">
                      {summary.keystones.map((k) => (
                        <span
                          key={k}
                          className="rounded-[2px] border border-[#c94a38]/40 bg-[#c94a38]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#eceef0]"
                        >
                          {k}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-1.5 text-[10px] font-medium text-zinc-400 uppercase">Top Modifiers</div>
                  <div className="space-y-1 rounded-[2px] border border-[#2a2f35] bg-[#16191c] p-2">
                    {summary.aggregatedStats.length === 0 ? (
                      <div className="p-2 text-zinc-500">
                        Allocate passives on the tree to aggregate stats.
                      </div>
                    ) : (
                      summary.aggregatedStats.map((st, idx) => (
                        <div
                          key={idx}
                          className="flex justify-between rounded-[2px] px-2.5 py-1.5 text-[11px] hover:bg-white/[0.03]"
                        >
                          <span className="text-zinc-300">{st.label}</span>
                          <span className="font-mono-num font-semibold text-[#e6e8ea]">
                            {st.isPercent ? `${st.value > 0 ? '+' : ''}${st.value}%` : `+${st.value}`}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="flex min-h-[280px] flex-col">
                <div className="mb-2 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-mono-num text-[10.5px] font-semibold tracking-wider text-[#e6e8ea] uppercase">
                    <FileCode2 className="h-3.5 w-3.5" />
                    Official PoE2 .build Output ({sanitizeBuildFilename(build.name)})
                  </span>
                </div>
                <pre className="min-h-0 flex-1 overflow-auto rounded-[2px] border border-[#2a2f35] bg-[#0f1113] p-3.5 font-mono-num text-[11px] leading-relaxed text-zinc-300">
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
