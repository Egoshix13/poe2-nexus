import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  deleteLocalBuild,
  fetchPoe2SkillTree,
  listLocalBuilds,
  readLocalBuild,
  saveLocalBuild,
} from '../../lib/bridge';
import { PassiveTreeCanvas } from './PassiveTreeCanvas';

interface BuildPlannerViewProps {
  poe2DocsPath: string;
  locale: Locale;
  externalBuildToImport?: Poe2BuildFile | null;
  onConsumedExternalBuild?: () => void;
}

type BuildSubTab = 'tree' | 'skills' | 'gear' | 'summary';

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

  const [subTab, setSubTab] = useState<BuildSubTab>('tree');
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

  // Accept character tree export from AccountView
  useEffect(() => {
    if (!externalBuildToImport) return;
    setBuild(externalBuildToImport);
    setActiveFileName(null);
    setStatusBanner(
      locale === 'fr'
        ? `« ${externalBuildToImport.name} » chargé — clique sur Sauvegarder pour l'installer dans PoE2.`
        : `Loaded "${externalBuildToImport.name}" — click Save to install in PoE2.`
    );
    onConsumedExternalBuild?.();
  }, [externalBuildToImport, onConsumedExternalBuild, locale]);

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

  const [supportDrafts, setSupportDrafts] = useState<Record<number, string>>({});

  const classes = tree?.classes?.length ? tree.classes : [...POE2_DEFAULT_CLASSES];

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
      const fileName = activeFileName || sanitizeBuildFilename(build.name);
      const savedPath = await saveLocalBuild(poe2DocsPath, fileName, serializedJson);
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
        setBuild(createBlankBuild());
      }
      await refreshBuilds();
    } catch (err) {
      setStatusBanner(String(err));
    }
  };

  const handleClickTreeNode = (node: CompactTreeNode) => {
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
  };

  const handleImportSubmit = () => {
    const { build: parsed, errors } = parseBuildFileJson(importRaw);
    if (!parsed) {
      setImportError(errors.join('; '));
      return;
    }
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
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#070708] text-xs">
      {/* 38px Command Strip */}
      <div className="flex h-[38px] shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0a0a0c] px-3">
        <div className="flex items-center gap-2">
          <h1 className="font-display text-xs font-bold tracking-[0.14em] text-[#e4c580] uppercase">
            {t.builds.title}
          </h1>
          <div className="flex items-center border border-white/10 bg-[#070708]">
            {(['tree', 'skills', 'gear', 'summary'] as BuildSubTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setSubTab(tab)}
                className={`px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase ${
                  subTab === tab
                    ? 'bg-[#c8a258]/20 text-[#f2dfb3]'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                {tab === 'tree'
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

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setBuild(createBlankBuild());
              setActiveFileName(null);
              setStatusBanner(null);
            }}
            className="flex h-6.5 items-center gap-1 border border-white/12 bg-white/[0.03] px-2 text-[10px] font-semibold text-stone-300 uppercase hover:border-[#c8a258]/50 hover:text-[#e4c580]"
          >
            <Plus className="h-3 w-3" />
            {t.builds.newBuild}
          </button>
          <button
            type="button"
            onClick={() => setImportOpen((v) => !v)}
            className="flex h-6.5 items-center gap-1 border border-white/12 bg-white/[0.03] px-2 text-[10px] font-semibold text-stone-300 uppercase hover:border-[#c8a258]/50 hover:text-[#e4c580]"
          >
            <Upload className="h-3 w-3" />
            {t.builds.importJson}
          </button>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(serializedJson);
              setCopiedJson(true);
              setTimeout(() => setCopiedJson(false), 1500);
            }}
            className="flex h-6.5 items-center gap-1 border border-white/12 bg-white/[0.03] px-2 text-[10px] font-semibold text-stone-300 uppercase hover:border-[#c8a258]/50 hover:text-[#e4c580]"
          >
            {copiedJson ? <Check className="h-3 w-3 text-[#3db885]" /> : <Copy className="h-3 w-3" />}
            {t.builds.exportJson}
          </button>
          <button
            type="button"
            onClick={() => void handleSaveBuild()}
            className="nx-btn-gold flex h-6.5 items-center gap-1.5 px-3 text-[10px] font-semibold tracking-wider uppercase"
          >
            <Save className="h-3 w-3" />
            {t.builds.saveToGame}
          </button>
        </div>
      </div>

      {statusBanner && (
        <div className="flex items-center justify-between border-b border-[#c8a258]/35 bg-[#15120a] px-3 py-1.5 font-mono-num text-[11px] text-[#f2dfb3]">
          <span>{statusBanner}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-stone-400 hover:text-stone-100"
          >
            ×
          </button>
        </div>
      )}

      {importOpen && (
        <div className="border-b border-[#c8a258]/40 bg-[#0d0c0a] p-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-mono-num text-[10px] font-semibold tracking-wider text-[#e4c580] uppercase">
              {t.builds.importJson} (GGG PoE2 v1 JSON)
            </span>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="text-stone-400 hover:text-stone-100"
            >
              ×
            </button>
          </div>
          <textarea
            value={importRaw}
            onChange={(e) => setImportRaw(e.target.value)}
            rows={5}
            placeholder='{"name":"My PoE2 Build","ascendancy":"Master at Arms","passives":["..."]}'
            className="nx-input w-full p-2 font-mono-num text-[11px]"
          />
          {importError && <p className="mt-1 text-[11px] text-rose-400">{importError}</p>}
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={handleImportSubmit}
              className="nx-btn-gold px-3 py-1 text-[10px] font-semibold uppercase"
            >
              Load Build
            </button>
          </div>
        </div>
      )}

      {/* Main Split: Left Build Library + Metadata | Right Active Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Sidebar (260px): Metadata + Installed .build Library */}
        <aside className="flex w-[260px] shrink-0 flex-col border-r border-white/[0.08] bg-[#09090b]">
          <div className="space-y-2 border-b border-white/[0.08] p-3">
            <label className="block space-y-0.5">
              <span className="text-[10px] text-stone-500 uppercase">{t.builds.nameLabel}</span>
              <input
                type="text"
                value={build.name}
                onChange={(e) => setBuild((b) => ({ ...b, name: e.target.value }))}
                className="nx-input h-7 w-full px-2 text-xs text-stone-100"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-0.5">
                <span className="text-[10px] text-stone-500 uppercase">
                  {t.builds.ascendancyLabel}
                </span>
                <select
                  value={build.ascendancy || ''}
                  onChange={(e) => setBuild((b) => ({ ...b, ascendancy: e.target.value }))}
                  className="nx-select h-7 w-full px-1.5 text-[11px]"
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
              <label className="block space-y-0.5">
                <span className="text-[10px] text-stone-500 uppercase">{t.builds.authorLabel}</span>
                <input
                  type="text"
                  value={build.author || ''}
                  onChange={(e) => setBuild((b) => ({ ...b, author: e.target.value }))}
                  className="nx-input h-7 w-full px-2 text-[11px]"
                />
              </label>
            </div>
            <label className="block space-y-0.5">
              <span className="text-[10px] text-stone-500 uppercase">{t.builds.descLabel}</span>
              <textarea
                rows={2}
                value={build.description || ''}
                onChange={(e) => setBuild((b) => ({ ...b, description: e.target.value }))}
                className="nx-input w-full p-1.5 text-[11px]"
              />
            </label>
          </div>

          {/* Local BuildPlanner/ Library */}
          <div className="flex items-center justify-between border-b border-white/[0.08] px-3 py-1.5">
            <span className="flex items-center gap-1.5 font-mono-num text-[10px] font-semibold tracking-wider text-[#c8a258] uppercase">
              <FolderOpen className="h-3 w-3" />
              {t.builds.localBuilds} ({localBuilds.length})
            </span>
            <button
              type="button"
              onClick={() => void refreshBuilds()}
              className="text-stone-500 hover:text-[#e4c580]"
              title="Rescan BuildPlanner/"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-white/[0.05]">
            {localBuilds.length === 0 ? (
              <p className="p-3 text-[11px] leading-relaxed text-stone-500">
                {t.builds.noLocalBuilds}
              </p>
            ) : (
              localBuilds.map((item) => {
                const active = activeFileName === item.fileName;
                return (
                  <div
                    key={item.fileName}
                    className={`group flex items-start justify-between gap-1 px-3 py-2 transition-colors ${
                      active ? 'bg-[#c8a258]/12 border-l-2 border-l-[#c8a258]' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleOpenBuild(item.fileName)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate font-semibold text-stone-100">{item.name}</div>
                      <div className="mt-0.5 flex flex-wrap gap-x-2 font-mono-num text-[10px] text-stone-500">
                        {item.ascendancy && <span className="text-[#c8a258]">{item.ascendancy}</span>}
                        <span>{item.passiveCount} pts</span>
                        <span>{item.skillCount} gems</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteBuild(item.fileName)}
                      className="opacity-40 hover:text-rose-400 group-hover:opacity-100"
                      title={t.builds.deleteBuild}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Workspace */}
        <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {subTab === 'tree' && (
            <>
              {/* Tree Toolbar */}
              <div className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#09090b] px-3">
                <div className="flex items-center gap-2">
                  <div className="relative flex items-center">
                    <Search className="pointer-events-none absolute left-2 h-3 w-3 text-stone-500" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t.builds.searchTreePlaceholder}
                      className="nx-input h-6 w-[250px] pr-2 pl-7 text-[11px]"
                    />
                  </div>

                  {/* Weapon Set Brush */}
                  <div className="flex items-center border border-white/10">
                    {([0, 1, 2] as const).map((ws) => (
                      <button
                        key={ws}
                        type="button"
                        onClick={() => setWeaponSetBrush(ws)}
                        className={`px-2 py-0.5 font-mono-num text-[10px] uppercase ${
                          weaponSetBrush === ws
                            ? ws === 1
                              ? 'bg-[#c94343]/30 text-rose-200'
                              : ws === 2
                                ? 'bg-[#3b82c4]/30 text-sky-200'
                                : 'bg-[#c8a258]/25 text-[#f2dfb3]'
                            : 'text-stone-500 hover:text-stone-200'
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
                    className={`flex h-6 items-center gap-1 border px-2 font-mono-num text-[10px] uppercase ${
                      autoPathMode
                        ? 'border-[#3db885]/50 bg-[#3db885]/15 text-emerald-200'
                        : 'border-white/10 text-stone-500'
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
                    className="font-mono-num text-[10px] text-stone-500 uppercase hover:text-rose-300"
                  >
                    {t.builds.clearPassives}
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadSkillTree(true)}
                    disabled={treeLoading}
                    className="flex h-6 items-center gap-1 border border-white/10 px-2 font-mono-num text-[10px] text-stone-400 uppercase hover:border-[#c8a258]/50 hover:text-[#e4c580]"
                  >
                    <Download className="h-3 w-3" />
                    {t.builds.syncTree}
                  </button>
                </div>
              </div>

              {/* Interactive Canvas */}
              <div className="relative min-h-0 flex-1">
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
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-stone-400">
                    {treeLoading ? (
                      <>
                        <RefreshCw className="h-5 w-5 animate-spin text-[#c8a258]" />
                        <span className="font-mono-num text-xs">{t.builds.treeLoading}</span>
                      </>
                    ) : (
                      <>
                        <p className="text-rose-300">{treeError || 'Passive tree not loaded.'}</p>
                        <button
                          type="button"
                          onClick={() => void loadSkillTree(true)}
                          className="nx-btn-gold px-3 py-1 text-[10px] uppercase"
                        >
                          {t.builds.syncTree}
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* Bottom Compact KPI Ribbon */}
                <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-3 border border-white/12 bg-[#09090b]/92 px-3 py-1.5 font-mono-num text-[10px]">
                  <span className="text-[#e4c580]">
                    {t.builds.allocated}: <b>{summary.totalAllocated}</b>
                  </span>
                  <span className="text-stone-400">
                    {t.builds.weaponSetMain}: {summary.mainSetPoints}
                  </span>
                  <span className="text-rose-300">Set I: {summary.weaponSet1Points}</span>
                  <span className="text-sky-300">Set II: {summary.weaponSet2Points}</span>
                  <span className="text-stone-400">
                    {t.builds.keystones}: {summary.keystones.length}
                  </span>
                  <span className="text-stone-400">
                    {t.builds.notables}: {summary.notables.length}
                  </span>
                  <span className="text-cyan-300">
                    {t.builds.jewels}: {summary.jewelSockets}
                  </span>
                  {tree && (
                    <span className="text-stone-600">
                      {t.builds.treeReady} · {tree.nodes.length} nodes
                    </span>
                  )}
                </div>
              </div>
            </>
          )}

          {subTab === 'skills' && (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-mono-num text-[11px] font-semibold tracking-wider text-[#c8a258] uppercase">
                  {t.builds.tabSkills} ({normalizedSkills.length})
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    updateSkills([
                      ...normalizedSkills,
                      { id: '', additional_text: '', support_skills: [] },
                    ])
                  }
                  className="nx-btn-gold flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold uppercase"
                >
                  <Plus className="h-3 w-3" />
                  {t.builds.addSkill}
                </button>
              </div>
              <div className="space-y-2.5">
                {normalizedSkills.map((sk, idx) => (
                  <div
                    key={idx}
                    className="border border-white/10 bg-[#0b0b0e] p-3"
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
                        className="nx-input col-span-5 h-7 px-2 text-xs"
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
                        className="nx-input col-span-6 h-7 px-2 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => updateSkills(normalizedSkills.filter((_, i) => i !== idx))}
                        className="col-span-1 flex items-center justify-center border border-white/10 text-stone-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-2">
                      <input
                        type="text"
                        value={
                          supportDrafts[idx] ??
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
                          setSupportDrafts((prev) => ({ ...prev, [idx]: e.target.value }));
                        }}
                        onBlur={(e) => {
                          const existingById = new Map(
                            (sk.support_skills || []).map((sup) => [
                              typeof sup === 'string' ? sup : sup.id,
                              sup,
                            ])
                          );
                          const supports = e.target.value
                            .split(',')
                            .map((x) => x.trim())
                            .filter(Boolean)
                            .map((id) => existingById.get(id) ?? id);
                          const copy = [...normalizedSkills];
                          copy[idx] = { ...sk, support_skills: supports };
                          updateSkills(copy);
                          setSupportDrafts((prev) => {
                            const next = { ...prev };
                            delete next[idx];
                            return next;
                          });
                        }}
                        className="nx-input h-7 w-full px-2 font-mono-num text-[11px] text-sky-200"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {subTab === 'gear' && (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-mono-num text-[11px] font-semibold tracking-wider text-[#c8a258] uppercase">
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
                  className="nx-btn-gold flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold uppercase"
                >
                  <Plus className="h-3 w-3" />
                  {t.builds.addSlot}
                </button>
              </div>
              <div className="space-y-2">
                {(build.inventory_slots || []).map((slot, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 border border-white/10 bg-[#0b0b0e] p-2.5">
                    <select
                      value={slot.slot}
                      onChange={(e) => {
                        const copy = [...(build.inventory_slots || [])];
                        copy[idx] = { ...slot, slot: e.target.value };
                        updateSlots(copy);
                      }}
                      className="nx-select col-span-3 h-7 px-2 text-[11px]"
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
                      className="nx-input col-span-3 h-7 px-2 text-[11px]"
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
                      className="nx-input col-span-5 h-7 px-2 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateSlots((build.inventory_slots || []).filter((_, i) => i !== idx))
                      }
                      className="col-span-1 flex items-center justify-center border border-white/10 text-stone-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {subTab === 'summary' && (
            <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-white/[0.08] overflow-y-auto lg:grid-cols-2 lg:divide-x lg:divide-y-0">
              <div className="space-y-4 p-4">
                <h2 className="font-mono-num text-[10px] font-semibold tracking-wider text-[#c8a258] uppercase">
                  Aggregated Passive Tree Bonuses
                </h2>
                <div className="grid grid-cols-3 gap-2 font-mono-num">
                  <div className="border border-rose-500/30 bg-rose-950/20 p-2 text-center">
                    <div className="text-[9px] text-rose-300 uppercase">Strength</div>
                    <div className="text-base font-bold text-stone-100">+{summary.attributes.str}</div>
                  </div>
                  <div className="border border-emerald-500/30 bg-emerald-950/20 p-2 text-center">
                    <div className="text-[9px] text-emerald-300 uppercase">Dexterity</div>
                    <div className="text-base font-bold text-stone-100">+{summary.attributes.dex}</div>
                  </div>
                  <div className="border border-sky-500/30 bg-sky-950/20 p-2 text-center">
                    <div className="text-[9px] text-sky-300 uppercase">Intelligence</div>
                    <div className="text-base font-bold text-stone-100">+{summary.attributes.int}</div>
                  </div>
                </div>

                {summary.keystones.length > 0 && (
                  <div>
                    <div className="mb-1 text-[10px] text-stone-500 uppercase">Keystones</div>
                    <div className="flex flex-wrap gap-1.5">
                      {summary.keystones.map((k) => (
                        <span
                          key={k}
                          className="border border-[#c8a258]/40 bg-[#c8a258]/10 px-2 py-0.5 text-[11px] text-[#f2dfb3]"
                        >
                          {k}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-1 text-[10px] text-stone-500 uppercase">Top Modifiers</div>
                  <div className="divide-y divide-white/[0.06] border border-white/10">
                    {summary.aggregatedStats.length === 0 ? (
                      <div className="p-3 text-stone-500">
                        Allocate passives on the tree to aggregate stats.
                      </div>
                    ) : (
                      summary.aggregatedStats.map((st, idx) => (
                        <div key={idx} className="flex justify-between px-2.5 py-1 text-[11px]">
                          <span className="text-stone-300">{st.label}</span>
                          <span className="font-mono-num text-[#e4c580]">
                            {st.isPercent ? `${st.value > 0 ? '+' : ''}${st.value}%` : `+${st.value}`}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-col p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-mono-num text-[10px] font-semibold tracking-wider text-[#c8a258] uppercase">
                    <FileCode2 className="h-3.5 w-3.5" />
                    Official PoE2 .build Output ({sanitizeBuildFilename(build.name)})
                  </span>
                </div>
                <pre className="min-h-0 flex-1 overflow-auto border border-white/10 bg-[#050507] p-3 font-mono-num text-[11px] text-stone-300">
                  {serializedJson}
                </pre>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
