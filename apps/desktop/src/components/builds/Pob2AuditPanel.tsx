import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildSlotUpgradeTradeQuery,
  buildUpgradeAdvice,
  rateBuildGear,
  type AlvaOverviewPayload,
  type GearRatingTier,
  type LocalEquipChange,
  type Locale,
  type Pob2BuildDetail,
  type Pob2BuildSummary,
  type Pob2StatSnapshot,
  type SlotRating,
  type Trade2Locale,
} from '@poe2-nexus/shared';
import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
  ExternalLink,
  FolderOpen,
  History,
  RefreshCw,
  Shield,
  Sparkles,
  Swords,
  Undo2,
  Zap,
} from 'lucide-react';
import {
  auditPob2BuildItems,
  detectPob2Info,
  fetchAlvaOverview,
  getActivePob2Build,
  listPob2Builds,
  loadSettings,
  openPoeUrl,
  setActivePob2Build,
  subscribeTauriEvent,
  undoLocalPob2Changes,
  type Pob2InstallInfoPayload,
} from '../../lib/bridge';

interface Pob2AuditPanelProps {
  locale: Locale;
}

interface LiveAuditState {
  ok: boolean;
  weaponSet?: number;
  dpsStat?: string;
  stats?: Pob2StatSnapshot;
  withoutSlot?: Record<string, Pob2StatSnapshot>;
  reason?: string;
}

function tierBadgeClass(tier: GearRatingTier): string {
  switch (tier) {
    case 'Excellent':
      return 'border-emerald-500/40 bg-emerald-950/60 text-emerald-300';
    case 'Good':
      return 'border-sky-500/40 bg-sky-950/60 text-sky-300';
    case 'OK':
      return 'border-[#c8a258]/40 bg-[#1f1a0f] text-[#e4c580]';
    case 'Weak':
      return 'border-orange-500/40 bg-orange-950/60 text-orange-300';
    case 'Very weak':
      return 'border-rose-500/45 bg-rose-950/70 text-rose-300';
  }
}

function resistColor(val: number, cap = 75): string {
  if (val >= cap) return 'text-emerald-300';
  if (val >= cap - 20) return 'text-amber-300';
  return 'text-rose-300';
}

function buildDirectSlotUrl(
  rating: SlotRating,
  stats: Pob2StatSnapshot,
  level: number,
  league: string,
  budgetDivine: number,
  tradeLocale: Trade2Locale
): string {
  const hostMap: Record<Trade2Locale, string> = {
    en: 'https://www.pathofexile.com',
    fr: 'https://fr.pathofexile.com',
    de: 'https://de.pathofexile.com',
    es: 'https://es.pathofexile.com',
    ru: 'https://ru.pathofexile.com',
    pt: 'https://br.pathofexile.com',
    ko: 'https://www.pathofexile.com',
  };
  const q = buildSlotUpgradeTradeQuery(rating, stats, level, budgetDivine);
  return `${hostMap[tradeLocale]}/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(
    JSON.stringify(q)
  )}`;
}

function formatSigned(n: number, suffix = ''): string {
  const rounded = Math.round(n);
  if (rounded === 0) return `0${suffix}`;
  return `${rounded > 0 ? '+' : ''}${rounded}${suffix}`;
}

export const Pob2AuditPanel: React.FC<Pob2AuditPanelProps> = ({ locale }) => {
  const isFr = locale === 'fr';
  const [info, setInfo] = useState<Pob2InstallInfoPayload | null>(null);
  const [builds, setBuilds] = useState<Pob2BuildSummary[]>([]);
  const [activeBuild, setActiveBuild] = useState<Pob2BuildDetail | null>(null);
  const [localChanges, setLocalChanges] = useState<LocalEquipChange[]>([]);
  const [league, setLeague] = useState('Conquerors of Wraeclast');
  const [budgetDivine, setBudgetDivine] = useState(2);
  const [alvaOverview, setAlvaOverview] = useState<AlvaOverviewPayload | null>(null);

  const [loading, setLoading] = useState(true);
  const [selectingPath, setSelectingPath] = useState<string | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [liveAudit, setLiveAudit] = useState<LiveAuditState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedSlot, setExpandedSlot] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [settings, installInfo, buildList, activeRes] = await Promise.all([
        loadSettings().catch(() => null),
        detectPob2Info().catch(() => null),
        listPob2Builds().catch(() => []),
        getActivePob2Build().catch(() => null),
      ]);
      if (settings) {
        setLeague(settings.defaultAlvaLeague || 'Conquerors of Wraeclast');
        if (typeof settings.upgradeBudgetDivine === 'number' && settings.upgradeBudgetDivine > 0) {
          setBudgetDivine(settings.upgradeBudgetDivine);
        }
        void fetchAlvaOverview(settings.defaultAlvaLeague, 12, settings.workerUrl)
          .then((ov) => setAlvaOverview(ov))
          .catch(() => {});
      }
      setInfo(installInfo);
      setBuilds(buildList);
      if (activeRes) {
        setActiveBuild(activeRes.build);
        setLocalChanges(activeRes.localChanges || []);
      } else {
        setActiveBuild(null);
        setLocalChanges([]);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Live refresh when user clicks "Equipped" in the Ctrl+E popup or changes active build
  useEffect(() => {
    let disposed = false;
    let unsub: (() => void) | undefined;
    void subscribeTauriEvent('nexus://pob2-build-updated', () => {
      if (disposed) return;
      void getActivePob2Build()
        .then((res) => {
          if (disposed) return;
          if (res) {
            setActiveBuild(res.build);
            setLocalChanges(res.localChanges || []);
            setLiveAudit(null);
          }
        })
        .catch(() => {});
    }).then((fn) => {
      if (disposed) fn();
      else unsub = fn;
    });
    return () => {
      disposed = true;
      unsub?.();
    };
  }, []);

  const handleSelectBuild = async (buildPath: string) => {
    if (!buildPath) return;
    setSelectingPath(buildPath);
    setError(null);
    setLiveAudit(null);
    try {
      const res = await setActivePob2Build(buildPath);
      setActiveBuild(res.build);
      setLocalChanges(res.localChanges || []);
    } catch (err) {
      setError(String(err));
    } finally {
      setSelectingPath(null);
    }
  };

  const handleRunLiveAudit = async () => {
    if (!activeBuild) return;
    setAuditing(true);
    setError(null);
    try {
      const raw = await auditPob2BuildItems();
      const parsed: LiveAuditState = {
        ok: raw.ok === true,
        weaponSet: typeof raw.weaponSet === 'number' ? raw.weaponSet : undefined,
        dpsStat: typeof raw.dpsStat === 'string' ? raw.dpsStat : undefined,
        stats: (raw.stats as Pob2StatSnapshot) || undefined,
        withoutSlot: (raw.withoutSlot as Record<string, Pob2StatSnapshot>) || undefined,
        reason:
          typeof raw.error === 'string'
            ? raw.error
            : typeof raw.reason === 'string'
              ? raw.reason
              : undefined,
      };
      setLiveAudit(parsed);
      if (!parsed.ok && parsed.reason) {
        setError(parsed.reason);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setAuditing(false);
    }
  };

  const handleUndo = async (slot?: string) => {
    setError(null);
    try {
      const next = await undoLocalPob2Changes(slot);
      setLocalChanges(next);
      setLiveAudit(null);
      const refreshed = await getActivePob2Build().catch(() => null);
      if (refreshed) setActiveBuild(refreshed.build);
    } catch (err) {
      setError(String(err));
    }
  };

  // Backend get_active_pob2_build already overlays localChanges cleanly with clipboard+XML parser
  const effectiveItems = useMemo(() => activeBuild?.items ?? [], [activeBuild]);

  const effectiveStats: Pob2StatSnapshot = useMemo(() => {
    if (liveAudit?.ok && liveAudit.stats) return liveAudit.stats;
    return activeBuild?.stats ?? {};
  }, [liveAudit, activeBuild]);

  const ratings = useMemo(() => {
    if (!activeBuild) return [];
    return rateBuildGear(effectiveItems, activeBuild.level);
  }, [activeBuild, effectiveItems]);

  const tradeLocale: Trade2Locale = locale === 'fr' ? 'fr' : 'en';

  const adviceList = useMemo(() => {
    if (!activeBuild || ratings.length === 0) return [];
    return buildUpgradeAdvice(
      ratings,
      effectiveStats,
      activeBuild.level,
      league,
      budgetDivine,
      alvaOverview?.coreRates ?? null,
      tradeLocale
    );
  }, [activeBuild, ratings, effectiveStats, league, budgetDivine, alvaOverview, tradeLocale]);

  const activeWeaponSet = liveAudit?.weaponSet ?? activeBuild?.activeWeaponSet ?? 1;
  const weaponSetLabel = activeWeaponSet === 3 ? 'III' : activeWeaponSet === 2 ? 'II' : 'I';

  const weakestSlot = ratings.find((r) => !r.skipReason) ?? null;

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center rounded-2xl border border-white/[0.06] bg-[#11131a] p-8 text-stone-400">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin text-[#c8a258]" />
        {isFr ? 'Détection de Path of Building 2…' : 'Detecting Path of Building 2…'}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
      {/* Top Bar: PoB2 Detection + XML Picker + Run Audit */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-white/[0.06] bg-[#11131a] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono-num text-[10px] font-semibold uppercase ${
              info?.installed && info?.hasLua51
                ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
                : 'border-amber-500/40 bg-amber-950/50 text-amber-200'
            }`}
          >
            <Zap className="h-3 w-3" />
            {info?.installed && info?.hasLua51
              ? isFr
                ? 'PoB2 Headless Prêt'
                : 'PoB2 Headless Ready'
              : isFr
                ? 'PoB2 Non Détecté (Fallback)'
                : 'PoB2 Not Detected (Fallback)'}
          </div>

          <div className="flex items-center gap-1.5">
            <FolderOpen className="h-3.5 w-3.5 text-stone-400" />
            <select
              aria-label={isFr ? 'Sélectionner un build PoB2' : 'Select PoB2 build'}
              value={activeBuild?.path || ''}
              onChange={(e) => void handleSelectBuild(e.target.value)}
              disabled={builds.length === 0 || selectingPath !== null}
              className="nx-input h-8 min-w-[210px] px-2.5 font-mono-num text-[11px]"
            >
              <option value="">
                {builds.length === 0
                  ? isFr
                    ? 'Aucun XML PoB2 trouvé'
                    : 'No PoB2 XML found'
                  : isFr
                    ? '— Choisir un build PoB2 —'
                    : '— Select a PoB2 build —'}
              </option>
              {builds.map((b) => (
                <option key={b.path} value={b.path}>
                  {b.name} (Lv {b.level} {b.ascendancy || b.className})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#0b0d13] px-2.5 py-1 text-[10.5px] text-stone-300">
            <span>{isFr ? 'Budget' : 'Budget'}</span>
            <input
              type="number"
              min={0.1}
              max={1000}
              step={0.5}
              value={budgetDivine}
              onChange={(e) => {
                const v = Number(e.target.value);
                setBudgetDivine(Number.isFinite(v) && v > 0 ? v : 1);
              }}
              className="w-14 bg-transparent text-right font-mono-num font-semibold text-[#f6e6be] outline-none"
            />
            <span className="font-mono-num text-[#c8a258]">Div</span>
          </label>

          <button
            type="button"
            onClick={() => void loadAll()}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 text-[11px] font-medium text-stone-200 hover:border-[#c8a258]/40 hover:text-[#f6e6be]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {isFr ? 'Actualiser' : 'Refresh'}
          </button>

          <button
            type="button"
            disabled={!activeBuild || !info?.installed || auditing}
            onClick={() => void handleRunLiveAudit()}
            className="nx-btn-gold flex h-8 items-center gap-1.5 rounded-lg px-3 text-[11px] font-semibold disabled:opacity-45"
          >
            <Sparkles className={`h-3.5 w-3.5 ${auditing ? 'animate-pulse' : ''}`} />
            {auditing
              ? isFr
                ? 'Audit PoB2…'
                : 'Auditing…'
              : isFr
                ? 'Audit Live PoB2'
                : 'Live PoB2 Audit'}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-[#1b150b] px-3.5 py-2 text-[11px] text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#d99b38]" />
          <span>{error}</span>
        </div>
      )}

      {!activeBuild ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/10 bg-[#11131a]/60 px-6 py-12 text-center">
          <Shield className="h-8 w-8 text-[#c8a258]/70" />
          <div className="max-w-md space-y-1">
            <h2 className="font-display text-sm font-bold text-[#f2dfb3]">
              {isFr ? 'Connecte un build Path of Building 2' : 'Connect a Path of Building 2 Build'}
            </h2>
            <p className="text-[11.5px] leading-relaxed text-stone-400">
              {isFr
                ? 'PoE2 Nexus lit tes builds XML en lecture seule et exécute le moteur officiel lua51.dll de PoB2 dans un processus isolé pour afficher les vrais deltas DPS / EHP / Résistances directement dans Ctrl+E.'
                : 'PoE2 Nexus reads your XML builds read-only and executes PoB2’s shipped lua51.dll in an isolated process to display real DPS / EHP / Resist deltas right inside Ctrl+E.'}
            </p>
            {info?.buildsDir && (
              <p className="font-mono-num text-[10px] text-stone-500">
                {isFr ? 'Dossier scanné' : 'Scanned folder'}: {info.buildsDir}
              </p>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Active Build Snapshot + Local Changes Diff */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <div className="rounded-2xl border border-white/[0.06] bg-[#11131a] p-4 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-sm font-bold text-[#f6e6be]">
                    {activeBuild.name}
                  </h2>
                  <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono-num text-[10px] text-stone-300">
                    Lv {activeBuild.level} · {activeBuild.ascendancy || activeBuild.className}
                  </span>
                  <span className="flex items-center gap-1 rounded-md border border-[#c8a258]/35 bg-[#c8a258]/10 px-2 py-0.5 font-mono-num text-[10px] font-semibold text-[#e4c580]">
                    <Swords className="h-3 w-3" />
                    Weapon Set {weaponSetLabel}
                  </span>
                  {liveAudit?.ok && (
                    <span className="rounded-md border border-emerald-500/35 bg-emerald-950/60 px-2 py-0.5 font-mono-num text-[10px] text-emerald-300">
                      {isFr ? 'Calcul Live PoB2' : 'Live PoB2 Calc'}
                    </span>
                  )}
                </div>
                {weakestSlot && (
                  <button
                    type="button"
                    onClick={() =>
                      void openPoeUrl(
                        buildDirectSlotUrl(
                          weakestSlot,
                          effectiveStats,
                          activeBuild.level,
                          league,
                          budgetDivine,
                          tradeLocale
                        )
                      )
                    }
                    className="flex items-center gap-1 rounded-lg border border-[#c8a258]/45 bg-[#c8a258]/15 px-2.5 py-1 text-[10.5px] font-semibold text-[#f6e6be] hover:bg-[#c8a258]/25"
                  >
                    <span>
                      {isFr
                        ? `Upgrade ${weakestSlot.slot}`
                        : `Upgrade ${weakestSlot.slot}`}
                    </span>
                    <ExternalLink className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                <div className="rounded-xl border border-white/[0.05] bg-[#0b0d13] px-3 py-2">
                  <div className="text-[9.5px] tracking-wider text-stone-500 uppercase">EHP</div>
                  <div className="font-mono-num text-sm font-bold text-[#f2dfb3]">
                    {Math.round(effectiveStats.TotalEHP ?? 0).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.05] bg-[#0b0d13] px-3 py-2">
                  <div className="text-[9.5px] tracking-wider text-stone-500 uppercase">
                    {isFr ? 'Vie' : 'Life'}
                  </div>
                  <div className="font-mono-num text-sm font-bold text-rose-300">
                    {Math.round(effectiveStats.Life ?? 0).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.05] bg-[#0b0d13] px-3 py-2">
                  <div className="text-[9.5px] tracking-wider text-stone-500 uppercase">ES</div>
                  <div className="font-mono-num text-sm font-bold text-sky-300">
                    {Math.round(effectiveStats.EnergyShield ?? 0).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.05] bg-[#0b0d13] px-3 py-2">
                  <div className="text-[9.5px] tracking-wider text-stone-500 uppercase">Fire</div>
                  <div className={`font-mono-num text-sm font-bold ${resistColor(effectiveStats.FireResist ?? 0)}`}>
                    {Math.round(effectiveStats.FireResist ?? 0)}%
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.05] bg-[#0b0d13] px-3 py-2">
                  <div className="text-[9.5px] tracking-wider text-stone-500 uppercase">Cold</div>
                  <div className={`font-mono-num text-sm font-bold ${resistColor(effectiveStats.ColdResist ?? 0)}`}>
                    {Math.round(effectiveStats.ColdResist ?? 0)}%
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.05] bg-[#0b0d13] px-3 py-2">
                  <div className="text-[9.5px] tracking-wider text-stone-500 uppercase">Light / Chaos</div>
                  <div className="font-mono-num text-[12px] font-bold">
                    <span className={resistColor(effectiveStats.LightningResist ?? 0)}>
                      {Math.round(effectiveStats.LightningResist ?? 0)}%
                    </span>
                    <span className="text-stone-600"> / </span>
                    <span className={resistColor(effectiveStats.ChaosResist ?? 0, 35)}>
                      {Math.round(effectiveStats.ChaosResist ?? 0)}%
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Local changes diff tracker (never mutates user XML) */}
            <div className="flex flex-col justify-between rounded-2xl border border-white/[0.06] bg-[#11131a] p-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-mono-num text-[10.5px] font-semibold tracking-[0.1em] text-[#e4c580] uppercase">
                    <History className="h-3.5 w-3.5" />
                    {isFr
                      ? `Modifs locales (${localChanges.length})`
                      : `Local changes (${localChanges.length})`}
                  </div>
                  {localChanges.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleUndo()}
                      className="flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-950/50 px-2 py-0.5 text-[10px] text-rose-200 hover:bg-rose-900/50"
                    >
                      <Undo2 className="h-2.5 w-2.5" />
                      {isFr ? 'Tout annuler' : 'Undo all'}
                    </button>
                  )}
                </div>

                {localChanges.length === 0 ? (
                  <p className="text-[11px] leading-relaxed text-stone-500">
                    {isFr
                      ? 'Clique sur « Équipé » dans la popup Ctrl+E pour simuler un upgrade localement sans jamais modifier ton XML PoB2.'
                      : 'Click "Equipped" in the Ctrl+E popup to track upgrades locally in SQLite without ever touching your PoB2 XML.'}
                  </p>
                ) : (
                  <div className="max-h-24 space-y-1 overflow-y-auto pr-1">
                    {localChanges.map((ch) => (
                      <div
                        key={ch.id}
                        className="flex items-center justify-between rounded-lg border border-[#c8a258]/25 bg-[#19150d] px-2.5 py-1 text-[10.5px]"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-mono-num text-[#c8a258]">{ch.slot}:</span>{' '}
                          <span className="text-stone-200">{ch.itemName}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleUndo(ch.slot)}
                          title={isFr ? 'Annuler ce slot' : 'Revert this slot'}
                          className="ml-2 shrink-0 rounded p-0.5 text-stone-400 hover:bg-white/10 hover:text-rose-300"
                        >
                          <Undo2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="mt-2 font-mono-num text-[9.5px] text-stone-500">
                {isFr ? 'XML source intact · lecture seule' : 'Source XML untouched · read-only'}
              </div>
            </div>
          </div>

          {/* Buy Now vs Wait Upgrade Advisor */}
          <section className="rounded-2xl border border-white/[0.06] bg-[#11131a] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-mono-num text-[10.5px] font-semibold tracking-[0.12em] text-[#c8a258] uppercase">
                <Clock className="h-3.5 w-3.5" />
                {isFr
                  ? 'Conseiller « Acheter maintenant ou attendre » (+5 niveaux)'
                  : '"Buy Now vs Wait" Upgrade Advisor (+5 levels)'}
              </div>
              {alvaOverview?.coreRates && (
                <div className="font-mono-num text-[10px] text-stone-400">
                  {budgetDivine} Div ≈ {Math.round(budgetDivine * alvaOverview.coreRates.exaltedPerDivine)} Ex ·{' '}
                  {Math.round(budgetDivine * alvaOverview.coreRates.chaosPerDivine)} Chaos
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
              {adviceList.map((adv) => (
                <div
                  key={adv.slot}
                  className="flex flex-col justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0b0d13] p-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-stone-100">{adv.slot}</span>
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono-num text-[9.5px] font-bold uppercase ${
                          adv.verdict === 'buy_now'
                            ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
                            : 'border-amber-500/40 bg-amber-950/60 text-amber-200'
                        }`}
                      >
                        {adv.verdict === 'buy_now'
                          ? isFr
                            ? 'Acheter'
                            : 'Buy now'
                          : isFr
                            ? `Attendre +${adv.waitLevels} niv.`
                            : `Wait ${adv.waitLevels} lvl`}
                      </span>
                    </div>
                    <p className="text-[10.5px] leading-snug text-stone-400">
                      {isFr ? adv.reasonFr : adv.reasonEn}
                    </p>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {adv.priorityStats.map((stat) => (
                        <span
                          key={stat}
                          className="rounded border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 font-mono-num text-[9.5px] text-stone-300"
                        >
                          {stat}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-white/[0.05] pt-2">
                    <span className="font-mono-num text-[10px] text-stone-400">
                      {adv.currentRating.scorePct}% →{' '}
                      <span className="text-[#e4c580]">+{adv.estimatedScoreGain} pts</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void openPoeUrl(adv.tradeSearchUrl)}
                      className="flex items-center gap-1 rounded-md border border-[#c8a258]/40 bg-[#c8a258]/10 px-2 py-0.5 text-[10px] font-semibold text-[#f2dfb3] hover:bg-[#c8a258]/20"
                    >
                      Trade2
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Level-Aware Gear Ratings Table */}
          <section className="rounded-2xl border border-white/[0.06] bg-[#11131a] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono-num text-[10.5px] font-semibold tracking-[0.12em] text-[#c8a258] uppercase">
                {isFr
                  ? `Notation de stuff adaptée au niveau (Lv ${activeBuild.level})`
                  : `Level-Aware Gear Ratings (Lv ${activeBuild.level})`}
              </h3>
              <span className="font-mono-num text-[10px] text-stone-500">
                {isFr
                  ? 'Cible progressive : 4 mods ≤ Lv40 → 6 mods ≥ Lv80'
                  : 'Progressive target: 4 mods ≤ Lv40 → 6 mods ≥ Lv80'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-white/[0.06] font-mono-num text-[9.5px] tracking-wider text-stone-500 uppercase">
                  <tr>
                    <th className="py-2 pr-3">Slot</th>
                    <th className="py-2 pr-3">{isFr ? 'Objet' : 'Item'}</th>
                    <th className="py-2 pr-3">{isFr ? 'Note' : 'Rating'}</th>
                    <th className="py-2 pr-3">{isFr ? 'Mods utiles' : 'Good mods'}</th>
                    <th className="py-2 pr-3">{isFr ? 'Impact retrait (Live)' : 'Remove impact'}</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {ratings.map((r) => {
                    const without = liveAudit?.withoutSlot?.[r.slot];
                    const ehpLoss =
                      without && liveAudit?.stats?.TotalEHP !== undefined && without.TotalEHP !== undefined
                        ? without.TotalEHP - liveAudit.stats.TotalEHP
                        : null;
                    const lifeLoss =
                      without && liveAudit?.stats?.Life !== undefined && without.Life !== undefined
                        ? without.Life - liveAudit.stats.Life
                        : null;
                    const isOpen = expandedSlot === r.slot;
                    const isLocalOverride = localChanges.some((ch) => ch.slot === r.slot);

                    return (
                      <React.Fragment key={r.slot}>
                        <tr
                          className="cursor-pointer hover:bg-white/[0.025]"
                          onClick={() => setExpandedSlot(isOpen ? null : r.slot)}
                        >
                          <td className="py-2 pr-3 font-mono-num font-medium text-stone-200">
                            {r.slot}
                            {isLocalOverride && (
                              <span className="ml-1.5 rounded bg-[#c8a258]/20 px-1 py-0.5 text-[9px] text-[#e4c580]">
                                LOCAL
                              </span>
                            )}
                          </td>
                          <td className="py-2 pr-3">
                            <div className="font-medium text-stone-100">{r.itemName}</div>
                            <div className="text-[10px] text-stone-500">{r.baseType}</div>
                          </td>
                          <td className="py-2 pr-3">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono-num text-[10px] font-semibold ${tierBadgeClass(
                                r.tier
                              )}`}
                            >
                              {isFr ? r.tierFr : r.tier} · {r.scorePct}%
                            </span>
                          </td>
                          <td className="py-2 pr-3 font-mono-num text-stone-300">
                            {r.effectiveGoodMods.toFixed(1)} / {r.targetGoodMods}
                            {r.unmeasuredCount > 0 && (
                              <span className="ml-1 text-[9.5px] text-amber-300/80">
                                ({r.unmeasuredCount}?)
                              </span>
                            )}
                          </td>
                          <td className="py-2 pr-3 font-mono-num text-[10.5px]">
                            {ehpLoss !== null ? (
                              <span className={ehpLoss < -50 ? 'text-rose-300' : 'text-stone-400'}>
                                {formatSigned(ehpLoss, ' EHP')}
                                {lifeLoss !== null && Math.round(lifeLoss) !== 0
                                  ? ` · ${formatSigned(lifeLoss, ' HP')}`
                                  : ''}
                              </span>
                            ) : (
                              <span className="text-stone-600">—</span>
                            )}
                          </td>
                          <td className="py-2 text-right" onClick={(e) => e.stopPropagation()}>
                            {r.skipReason ? (
                              <span className="text-[10px] text-stone-500">
                                {isFr ? 'Situationnel' : 'Situational'}
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  void openPoeUrl(
                                    buildDirectSlotUrl(
                                      r,
                                      effectiveStats,
                                      activeBuild.level,
                                      league,
                                      budgetDivine,
                                      tradeLocale
                                    )
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-[#c8a258]/40 bg-[#c8a258]/10 px-2.5 py-1 text-[10px] font-semibold text-[#f2dfb3] hover:bg-[#c8a258]/20"
                              >
                                {isFr ? 'Upgrade Trade2' : 'Find Upgrade'}
                                <ExternalLink className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-[#0b0d13]/70">
                            <td colSpan={6} className="px-4 py-2.5">
                              {r.skipReason ? (
                                <p className="text-[10.5px] text-stone-400">{r.skipReason}</p>
                              ) : (
                                <div className="space-y-1.5">
                                  {r.missingNotes.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                      {r.missingNotes.map((n, i) => (
                                        <span
                                          key={i}
                                          className="rounded border border-amber-500/35 bg-amber-950/40 px-2 py-0.5 text-[10px] text-amber-200"
                                        >
                                          {n}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                                    {r.modBreakdown.map((m, i) => (
                                      <div
                                        key={i}
                                        className="flex items-center justify-between gap-2 rounded border border-white/[0.04] bg-white/[0.02] px-2 py-1 text-[10.5px]"
                                      >
                                        <span className="text-stone-300">{m.line}</span>
                                        <span
                                          className={`shrink-0 font-mono-num text-[9.5px] ${
                                            m.measurable ? 'text-[#e4c580]' : 'text-amber-300'
                                          }`}
                                        >
                                          {m.measurable ? m.score.toFixed(2) : '0.25?'}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
