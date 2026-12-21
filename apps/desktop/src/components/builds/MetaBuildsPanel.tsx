import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  FileCode2,
  FileUp,
  Filter,
  Search,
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
  S: 'border-accent/50 bg-accent/16 text-accent-hi',
  A: 'border-info/40 bg-info/14 text-info-hi',
  Leveling: 'border-gain/40 bg-gain/14 text-gain-hi',
};

const BUDGET_LABEL: Record<MetaBuildEntry['budget'], { en: string; fr: string; cls: string }> = {
  low: {
    en: 'Budget',
    fr: 'Petit budget',
    cls: 'text-gain-hi bg-gain/12 border-gain/30',
  },
  mid: {
    en: 'Mid',
    fr: 'Budget moyen',
    cls: 'text-warn-hi bg-warn/12 border-warn/30',
  },
  high: {
    en: 'High',
    fr: 'Gros budget',
    cls: 'text-loss-hi bg-loss/12 border-loss/30',
  },
};

export const MetaBuildsPanel: React.FC<MetaBuildsPanelProps> = ({
  locale,
  onLoadTemplate,
  onInstallImportedBuild,
}) => {
  const isFr = locale === 'fr';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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
    if (!file || dropBusy) return;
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
      if (!mountedRef.current) return;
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
      if (mountedRef.current) setDropError(String(err));
    } finally {
      if (mountedRef.current) {
        setDropBusy(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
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
      {/* Top Row: Official Verified Hubs + .build File Dropzone */}
      <div className="grid shrink-0 grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="rounded-lg border border-line bg-inset p-3.5 lg:col-span-8">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-display text-lead font-semibold text-ink">
              <Trophy className="h-3.5 w-3.5 text-accent" />
              {isFr
                ? 'Portails officiels & ladder PoE2 1.0'
                : 'Official PoE2 1.0 build hubs & ladder'}
            </span>
            <span className="text-small text-ink-3">
              {isFr ? 'Liens directs HTTPS vérifiés' : 'Verified direct HTTPS links'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {META_BUILD_HUBS.map((hub) => (
              <button
                key={hub.id}
                type="button"
                onClick={() => void openPoeUrl(hub.url).catch(() => {})}
                className="group flex flex-col items-start rounded-md border border-line bg-surface px-3 py-2.5 text-left transition-colors hover:border-accent/45 hover:bg-raised"
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span className="truncate text-body font-semibold text-ink group-hover:text-accent-hi">
                    {hub.name}
                  </span>
                  <ExternalLink className="h-3 w-3 shrink-0 text-ink-3 group-hover:text-accent" />
                </div>
                <span className="mt-1 line-clamp-2 text-small leading-snug text-ink-3">
                  {isFr ? hub.descFr : hub.descEn}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* 1-Click .build Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
            setDragActive(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            void handleFile(e.dataTransfer.files?.[0]);
          }}
          className={`flex flex-col items-center justify-center rounded-lg border border-dashed p-3.5 text-center transition-colors lg:col-span-4 ${
            dragActive
              ? 'border-accent bg-accent/14'
              : 'border-accent/35 bg-inset hover:border-accent/60'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".build,.json"
            className="hidden"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
          <FileUp className="h-5 w-5 text-accent" />
          <div className="mt-1.5 text-lead font-semibold text-ink">
            {isFr ? 'Importer un fichier .build' : '1-click .build file install'}
          </div>
          <p className="mt-0.5 text-small leading-snug text-ink-3">
            {isFr
              ? 'Glisse un .build Maxroll / Mobalytics ici pour l’installer dans PoE2.'
              : 'Drop a .build from Maxroll / Mobalytics to install straight into PoE2.'}
          </p>
          <button
            type="button"
            disabled={dropBusy}
            onClick={() => fileInputRef.current?.click()}
            className="nx-btn mt-2.5 flex items-center gap-1.5 px-3 py-1 text-body"
          >
            <Upload className="h-3 w-3" />
            {dropBusy
              ? isFr
                ? 'Import…'
                : 'Importing…'
              : isFr
                ? 'Choisir un .build'
                : 'Browse .build'}
          </button>
          {dropError && (
            <p className="mt-1.5 font-mono-num text-small text-loss-hi">{dropError}</p>
          )}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-lg border border-line bg-inset px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-ink-3" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                isFr ? 'Build, skill, auteur, ascendance…' : 'Build, skill, author, ascendancy…'
              }
              className="nx-input h-8 w-56 pr-2.5 pl-8 text-body"
            />
          </div>

          <div className="nx-segment">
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
                className={`rounded-[5px] px-2.5 py-1 text-small font-medium transition-colors ${
                  tier === val
                    ? 'bg-raised text-accent-hi'
                    : 'text-ink-3 hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={baseClass}
            onChange={(e) => setBaseClass(e.target.value)}
            className="nx-select h-8 px-2.5 text-body"
          >
            <option value="all">{isFr ? 'Toutes classes' : 'All classes'}</option>
            {uniqueClasses.map((cl) => (
              <option key={cl} value={cl}>
                {cl}
              </option>
            ))}
          </select>

          <select
            value={playstyle}
            onChange={(e) => setPlaystyle(e.target.value as MetaBuildPlaystyle | 'all')}
            className="nx-select h-8 px-2.5 text-body"
          >
            <option value="all">{isFr ? 'Tous styles' : 'All styles'}</option>
            <option value="ranged">
              {isFr ? 'Distance / Arc / Arbalète' : 'Ranged / Bow / Crossbow'}
            </option>
            <option value="melee">{isFr ? 'Mêlée' : 'Melee'}</option>
            <option value="minion">{isFr ? 'Minions / Invocateur' : 'Minions'}</option>
            <option value="trap">{isFr ? 'Pièges' : 'Traps'}</option>
            <option value="spell">{isFr ? 'Sorts' : 'Spells'}</option>
          </select>

          <select
            value={role}
            onChange={(e) => setRole(e.target.value as MetaBuildRole | 'all')}
            className="nx-select h-8 px-2.5 text-body"
          >
            <option value="all">{isFr ? 'Tous rôles' : 'All roles'}</option>
            <option value="starter">League Starter</option>
            <option value="endgame">Endgame</option>
            <option value="bossing">Boss Killer</option>
            <option value="mapping">{isFr ? 'Mapping rapide' : 'Fast Mapper'}</option>
            <option value="tanky">Tanky</option>
            <option value="leveling">{isFr ? 'Leveling Actes 1–6' : 'Acts 1–6 Leveling'}</option>
          </select>
        </div>

        <div className="flex items-center gap-2 font-mono-num text-body text-ink-3">
          <Filter className="h-3.5 w-3.5 text-accent" />
          <span>
            <strong className="text-ink">{filtered.length}</strong> /{' '}
            {META_BUILDS_CATALOG.length}{' '}
            <span className="font-sans">{isFr ? 'builds vérifiés' : 'verified builds'}</span>
          </span>
          {(query ||
            tier !== 'all' ||
            baseClass !== 'all' ||
            playstyle !== 'all' ||
            role !== 'all') && (
            <button
              type="button"
              onClick={resetFilters}
              className="nx-btn px-2 py-0.5 font-sans text-small"
            >
              {isFr ? 'Réinitialiser' : 'Reset'}
            </button>
          )}
        </div>
      </div>

      {/* Verified Meta Builds Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-lg border border-line bg-inset p-8 text-center text-ink-3">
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
                className="flex flex-col justify-between gap-3 rounded-lg border border-line bg-inset p-4 transition-colors hover:border-accent/35"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 flex-wrap items-center gap-1 text-micro">
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 font-mono-num font-semibold whitespace-nowrap ${TIER_STYLES[entry.tier]}`}
                      >
                        {entry.tier === 'Leveling' ? 'LVL' : `${entry.tier}-Tier`}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded border border-line bg-veil px-1.5 py-0.5 font-mono-num whitespace-nowrap text-ink-2">
                        <BadgeCheck className="h-2.5 w-2.5 text-gain" />
                        {entry.source} · {entry.patch}
                      </span>
                      <span className={`shrink-0 rounded border px-1.5 py-0.5 whitespace-nowrap ${budget.cls}`}>
                        {isFr ? budget.fr : budget.en}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono-num text-small text-ink-3">
                      {entry.updatedAt.slice(5)}
                    </span>
                  </div>

                  <div>
                    <h3 className="font-display text-title font-semibold text-ink">
                      {entry.title}
                    </h3>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-body text-ink-3">
                      <span className="font-medium text-accent-hi">{entry.ascendancy}</span>
                      <span className="text-ink-3">·</span>
                      <span>{entry.baseClass}</span>
                      <span className="text-ink-3">·</span>
                      <span className="text-ink-2">
                        {isFr ? 'par' : 'by'} {entry.author}
                      </span>
                    </div>
                  </div>

                  <p className="text-body leading-relaxed text-ink-2">
                    {isFr ? entry.summaryFr : entry.summaryEn}
                  </p>

                  <div className="flex flex-wrap gap-1.5 font-mono-num text-small">
                    {entry.keySkills.map((sk) => (
                      <span
                        key={sk}
                        className="rounded border border-line bg-surface px-2 py-0.5 text-ink"
                      >
                        {sk}
                      </span>
                    ))}
                    {entry.roles.slice(0, 3).map((r) => (
                      <span
                        key={r}
                        className="rounded bg-veil px-1.5 py-0.5 text-ink-3 capitalize"
                      >
                        {r}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 border-t border-line pt-3">
                  <button
                    type="button"
                    onClick={() => void openPoeUrl(entry.guideUrl).catch(() => {})}
                    className="nx-btn-primary flex h-8 flex-1 items-center justify-center gap-1.5 px-2.5 text-body whitespace-nowrap"
                  >
                    <BookOpen className="h-3.5 w-3.5 shrink-0" />
                    <span>{isFr ? 'Voir le guide' : 'Open guide'}</span>
                    <ExternalLink className="h-3 w-3 shrink-0 opacity-80" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoadTemplate(buildMetaTemplateFile(entry))}
                    title={
                      isFr
                        ? 'Charge un modèle .build pré-rempli dans le Build Planner'
                        : 'Load a pre-tagged .build template into the Build Planner'
                    }
                    className="nx-btn flex h-8 shrink-0 items-center gap-1.5 px-2.5 text-body whitespace-nowrap"
                  >
                    <FileCode2 className="h-3.5 w-3.5 shrink-0 text-accent" />
                    <span>{isFr ? 'Modèle .build' : '.build stub'}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <p className="shrink-0 pt-1 text-center text-small text-ink-3">
        {isFr
          ? 'Tous les guides appartiennent à leurs auteurs respectifs (Maxroll, Mobalytics, PoE Vault, poe.ninja). PoE2 Nexus affiche uniquement des résumés factuels et des liens directs.'
          : 'All build guides belong to their respective authors (Maxroll, Mobalytics, PoE Vault, poe.ninja). PoE2 Nexus displays factual summaries and direct links only.'}
      </p>
    </div>
  );
};
