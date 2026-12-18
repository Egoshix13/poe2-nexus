import React, { useMemo, useRef, useState } from 'react';
import {
  META_BUILDS_CATALOG,
  META_BUILD_HUBS,
  buildMetaTemplateFile,
  filterMetaBuilds,
  parseBuildFileJson,
  type Locale,
  type MetaBuildEntry,
  type MetaBuildPlaystyle,
  type MetaBuildRole,
  type MetaBuildTier,
  type Poe2BuildFile,
} from '@poe2-nexus/shared';
import {
  BadgeCheck,
  BookOpen,
  ExternalLink,
  FileUp,
  Filter,
  Search,
  Sparkles,
  Trophy,
  Upload,
} from 'lucide-react';
import { openPoeUrl } from '../../lib/bridge';

interface MetaBuildsPanelProps {
  locale: Locale;
  onLoadTemplate: (build: Poe2BuildFile) => void;
  onInstallImportedBuild: (build: Poe2BuildFile, sourceFileName: string) => Promise<void>;
}

const TIER_STYLES: Record<MetaBuildTier, string> = {
  S: 'border-[#c8a258]/55 bg-[#c8a258]/20 text-[#f8e6b8]',
  A: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
  Leveling: 'border-[#3db885]/40 bg-[#3db885]/15 text-emerald-200',
};

const BUDGET_LABEL: Record<MetaBuildEntry['budget'], { en: string; fr: string; cls: string }> = {
  low: { en: 'Budget', fr: 'Petit budget', cls: 'text-emerald-300 bg-[#3db885]/12 border-[#3db885]/30' },
  mid: { en: 'Mid', fr: 'Budget moyen', cls: 'text-[#e4c580] bg-[#c8a258]/12 border-[#c8a258]/30' },
  high: { en: 'High', fr: 'Gros budget', cls: 'text-rose-300 bg-rose-500/12 border-rose-500/30' },
};

export const MetaBuildsPanel: React.FC<MetaBuildsPanelProps> = ({
  locale,
  onLoadTemplate,
  onInstallImportedBuild,
}) => {
  const isFr = locale === 'fr';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [query, setQuery] = useState('');
  const [tier, setTier] = useState<MetaBuildTier | 'all'>('all');
  const [baseClass, setBaseClass] = useState('all');
  const [playstyle, setPlaystyle] = useState<MetaBuildPlaystyle | 'all'>('all');
  const [role, setRole] = useState<MetaBuildRole | 'all'>('all');

  const [dragActive, setDragActive] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const [dropBusy, setDropBusy] = useState(false);

  const uniqueClasses = useMemo(
    () => Array.from(new Set(META_BUILDS_CATALOG.map((b) => b.baseClass))).sort(),
    []
  );

  const filtered = useMemo(
    () => filterMetaBuilds(META_BUILDS_CATALOG, { query, tier, baseClass, playstyle, role }),
    [query, tier, baseClass, playstyle, role]
  );

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    setDropError(null);
    if (file.size > 512 * 1024) {
      setDropError(
        isFr ? 'Fichier trop volumineux (max 512 Ko).' : 'File too large (max 512 KB).'
      );
      return;
    }
    setDropBusy(true);
    try {
      const text = await file.text();
      const { build, errors } = parseBuildFileJson(text);
      if (!build) {
        setDropError(
          errors.length > 0
            ? errors.join('; ')
            : isFr
              ? 'Format .build JSON invalide.'
              : 'Invalid .build JSON format.'
        );
        return;
      }
      await onInstallImportedBuild(build, file.name);
    } catch (err) {
      setDropError(String(err));
    } finally {
      setDropBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const resetFilters = () => {
    setQuery('');
    setTier('all');
    setBaseClass('all');
    setPlaystyle('all');
    setRole('all');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4">
      {/* Top Row: Official Verified Hubs + 1-Click .build File Dropzone */}
      <div className="grid shrink-0 grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Official Hubs (8/12) */}
        <div className="rounded-2xl border border-white/[0.06] bg-[#0c0e14] p-3.5 lg:col-span-8">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-mono-num text-[10px] font-semibold tracking-wider text-[#e4c580] uppercase">
              <Trophy className="h-3.5 w-3.5" />
              {isFr
                ? 'Portails Officiels & Ladder PoE2 1.0'
                : 'Official PoE2 1.0 Build Hubs & Ladder'}
            </span>
            <span className="font-mono-num text-[9.5px] text-stone-500">
              {isFr ? 'Liens directs HTTPS vérifiés' : 'Verified direct HTTPS links'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {META_BUILD_HUBS.map((hub) => (
              <button
                key={hub.id}
                type="button"
                onClick={() => void openPoeUrl(hub.url)}
                className="group flex flex-col items-start rounded-xl border border-white/[0.06] bg-[#131620] px-3 py-2.5 text-left transition-all hover:border-[#c8a258]/45 hover:bg-[#171a26]"
              >
                <div className="flex w-full items-center justify-between gap-1.5">
                  <span className="truncate text-[11.5px] font-semibold text-stone-100 group-hover:text-[#f6e6be]">
                    {hub.name}
                  </span>
                  <ExternalLink className="h-3 w-3 shrink-0 text-stone-500 group-hover:text-[#e4c580]" />
                </div>
                <span className="mt-1 line-clamp-2 text-[10px] leading-snug text-stone-400">
                  {isFr ? hub.descFr : hub.descEn}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* 1-Click .build Dropzone (4/12) */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            void handleFile(e.dataTransfer.files?.[0]);
          }}
          className={`flex flex-col items-center justify-center rounded-2xl border border-dashed p-3.5 text-center transition-all lg:col-span-4 ${
            dragActive
              ? 'border-[#e4c580] bg-[#c8a258]/15'
              : 'border-[#c8a258]/35 bg-[#12110e] hover:border-[#c8a258]/60'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".build,.json"
            className="hidden"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
          <FileUp className="h-5 w-5 text-[#e4c580]" />
          <div className="mt-1.5 text-[11.5px] font-semibold text-[#f2dfb3]">
            {isFr ? 'Importer un fichier .build en 1 clic' : '1-Click .build File Install'}
          </div>
          <p className="mt-0.5 text-[10px] leading-snug text-stone-400">
            {isFr
              ? 'Glisse un .build de Maxroll / Mobalytics ici pour l’installer directement dans PoE2.'
              : 'Drop a .build from Maxroll / Mobalytics to install it straight into PoE2.'}
          </p>
          <button
            type="button"
            disabled={dropBusy}
            onClick={() => fileInputRef.current?.click()}
            className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-[#c8a258]/45 bg-[#c8a258]/18 px-3 py-1 text-[10.5px] font-semibold text-[#f8e9c6] transition-colors hover:bg-[#c8a258]/28 disabled:opacity-50"
          >
            <Upload className="h-3 w-3" />
            {dropBusy
              ? isFr
                ? 'Import...'
                : 'Importing...'
              : isFr
                ? 'Choisir un .build'
                : 'Browse .build'}
          </button>
          {dropError && (
            <p className="mt-1.5 font-mono-num text-[9.5px] text-rose-300">{dropError}</p>
          )}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-white/[0.06] bg-[#0c0e14] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-stone-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                isFr ? 'Build, skill, auteur, ascendance...' : 'Build, skill, author, ascendancy...'
              }
              className="nx-input h-8 w-52 pr-2.5 pl-8 text-[11px]"
            />
          </div>

          <div className="flex items-center gap-0.5 rounded-xl border border-white/[0.06] bg-[#141720] p-0.5 font-mono-num text-[10px]">
            {(
              [
                ['all', isFr ? 'Tous' : 'All'],
                ['S', 'S-Tier'],
                ['A', 'A-Tier'],
                ['Leveling', 'Leveling'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setTier(val)}
                className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                  tier === val
                    ? 'bg-[#c8a258]/22 text-[#f6e6be] ring-1 ring-[#c8a258]/40'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={baseClass}
            onChange={(e) => setBaseClass(e.target.value)}
            className="nx-select h-8 px-2.5 text-[11px]"
          >
            <option value="all">{isFr ? 'Toutes classes' : 'All Classes'}</option>
            {uniqueClasses.map((cl) => (
              <option key={cl} value={cl}>
                {cl}
              </option>
            ))}
          </select>

          <select
            value={playstyle}
            onChange={(e) => setPlaystyle(e.target.value as MetaBuildPlaystyle | 'all')}
            className="nx-select h-8 px-2.5 text-[11px]"
          >
            <option value="all">{isFr ? 'Tous styles' : 'All Styles'}</option>
            <option value="ranged">{isFr ? 'Distance / Arc / Arbalète' : 'Ranged / Bow / Crossbow'}</option>
            <option value="melee">{isFr ? 'Mêlée' : 'Melee'}</option>
            <option value="minion">{isFr ? 'Minions / Invocateur' : 'Minions'}</option>
            <option value="trap">{isFr ? 'Pièges' : 'Traps'}</option>
            <option value="spell">{isFr ? 'Sorts' : 'Spells'}</option>
          </select>

          <select
            value={role}
            onChange={(e) => setRole(e.target.value as MetaBuildRole | 'all')}
            className="nx-select h-8 px-2.5 text-[11px]"
          >
            <option value="all">{isFr ? 'Tous rôles' : 'All Roles'}</option>
            <option value="starter">{isFr ? 'League Starter' : 'League Starter'}</option>
            <option value="endgame">{isFr ? 'Endgame' : 'Endgame'}</option>
            <option value="bossing">{isFr ? 'Boss Killer' : 'Boss Killer'}</option>
            <option value="mapping">{isFr ? 'Mapping rapide' : 'Fast Mapper'}</option>
            <option value="tanky">{isFr ? 'Tanky' : 'Tanky'}</option>
            <option value="leveling">{isFr ? 'Leveling Actes 1–6' : 'Acts 1–6 Leveling'}</option>
          </select>
        </div>

        <div className="flex items-center gap-2 font-mono-num text-[10.5px] text-stone-400">
          <Filter className="h-3.5 w-3.5 text-[#c8a258]" />
          <span>
            <strong className="text-stone-100">{filtered.length}</strong> / {META_BUILDS_CATALOG.length}{' '}
            {isFr ? 'builds vérifiés' : 'verified builds'}
          </span>
          {(query || tier !== 'all' || baseClass !== 'all' || playstyle !== 'all' || role !== 'all') && (
            <button
              type="button"
              onClick={resetFilters}
              className="rounded-lg border border-white/[0.08] px-2 py-0.5 text-[10px] text-stone-300 hover:border-[#c8a258]/40 hover:text-[#f2dfb3]"
            >
              {isFr ? 'Réinitialiser' : 'Reset'}
            </button>
          )}
        </div>
      </div>

      {/* Verified Meta Builds Card Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.06] bg-[#0c0e14] p-8 text-center text-stone-400">
          {isFr
            ? 'Aucun build ne correspond à ces filtres.'
            : 'No verified builds match these filters.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((entry) => {
            const budget = BUDGET_LABEL[entry.budget];
            return (
              <article
                key={entry.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-white/[0.06] bg-[#0c0e14] p-4 transition-all hover:border-[#c8a258]/35 hover:bg-[#10131c]"
              >
                <div className="space-y-2.5">
                  {/* Top Meta Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[9.5px]">
                      <span
                        className={`rounded-full border px-2 py-0.5 font-bold uppercase ${TIER_STYLES[entry.tier]}`}
                      >
                        {entry.tier === 'Leveling' ? 'LVL' : `${entry.tier}-TIER`}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-stone-300">
                        <BadgeCheck className="h-3 w-3 text-[#3db885]" />
                        {entry.source} · {entry.patch}
                      </span>
                      <span className={`rounded-full border px-2 py-0.5 ${budget.cls}`}>
                        {isFr ? budget.fr : budget.en}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono-num text-[9.5px] text-stone-500">
                      {entry.updatedAt.slice(5)}
                    </span>
                  </div>

                  {/* Title & Author */}
                  <div>
                    <h3 className="font-display text-[13.5px] font-bold tracking-wide text-[#f4e6c6]">
                      {entry.title}
                    </h3>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-stone-400">
                      <span className="font-medium text-stone-200">{entry.ascendancy}</span>
                      <span className="text-stone-600">·</span>
                      <span>{entry.baseClass}</span>
                      <span className="text-stone-600">·</span>
                      <span className="text-[#c8a258]">
                        {isFr ? 'par' : 'by'} {entry.author}
                      </span>
                    </div>
                  </div>

                  {/* Summary */}
                  <p className="text-[11px] leading-relaxed text-stone-300">
                    {isFr ? entry.summaryFr : entry.summaryEn}
                  </p>

                  {/* Skills & Role Tags */}
                  <div className="flex flex-wrap gap-1.5 font-mono-num text-[9.5px]">
                    {entry.keySkills.map((sk) => (
                      <span
                        key={sk}
                        className="rounded-lg border border-white/[0.07] bg-[#151824] px-2 py-0.5 text-stone-200"
                      >
                        {sk}
                      </span>
                    ))}
                    {entry.roles.slice(0, 3).map((r) => (
                      <span
                        key={r}
                        className="rounded-lg bg-white/[0.03] px-1.5 py-0.5 text-stone-500 uppercase"
                      >
                        {r}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Action Footer */}
                <div className="flex items-center gap-2 border-t border-white/[0.05] pt-3">
                  <button
                    type="button"
                    onClick={() => void openPoeUrl(entry.guideUrl)}
                    className="nx-btn-gold flex h-8 flex-1 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[10.5px] font-semibold whitespace-nowrap"
                  >
                    <BookOpen className="h-3.5 w-3.5 shrink-0" />
                    <span>{isFr ? 'Voir le guide' : 'Open Guide'}</span>
                    <ExternalLink className="h-3 w-3 shrink-0 opacity-80" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoadTemplate(buildMetaTemplateFile(entry))}
                    title={
                      isFr
                        ? 'Charge un modèle .build pré-rempli (nom, auteur, ascendance, skills & lien) dans le Build Planner'
                        : 'Load a pre-tagged .build template (name, author, ascendancy, skills & guide link) into the Build Planner'
                    }
                    className="flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#161923] px-2.5 text-[10.5px] font-medium whitespace-nowrap text-stone-200 transition-colors hover:border-[#c8a258]/40 hover:text-[#f6e6be]"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#c8a258]" />
                    <span>{isFr ? 'Modèle .build' : '.build Stub'}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Attribution Footer */}
      <p className="shrink-0 pt-1 text-center text-[10px] text-stone-500">
        {isFr
          ? 'Tous les guides appartiennent à leurs auteurs respectifs (Maxroll, Mobalytics, PoE Vault, poe.ninja). PoE2 Nexus affiche uniquement des résumés factuels et des liens directs.'
          : 'All build guides belong to their respective authors (Maxroll, Mobalytics, PoE Vault, poe.ninja). PoE2 Nexus displays factual summaries and direct links only.'}
      </p>
    </div>
  );
};
