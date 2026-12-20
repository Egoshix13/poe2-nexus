import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SUPPORTED_TRADE2_LOCALES,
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
      return 'border-amber-500/40 bg-amber-950/50 text-amber-200';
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
  const host = SUPPORTED_TRADE2_LOCALES[tradeLocale]?.host ?? 'https://www.pathofexile.com';
  const q = buildSlotUpgradeTradeQuery(rating, stats, level, budgetDivine);
  return `${host}/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(
    JSON.stringify(q)
  )}`;
}

function safeFinite(n: unknown, fallback = 0): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

function formatSigned(n: number, suffix = ''): string {
  if (!Number.isFinite(n)) return '—';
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
  const [budgetInput, setBudgetInput] = useState('2');
  const [tradeLocale, setTradeLocale] = useState<Trade2Locale>(locale === 'fr' ? 'fr' : 'en');
  const [alvaOverview, setAlvaOverview] = useState<AlvaOverviewPayload | null>(null);

  const [loading, setLoading] = useState(true);
  const [selectingPath, setSelectingPath] = useState<string | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [liveAudit, setLiveAudit] = useState<LiveAuditState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedSlot, setExpandedSlot] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const auditSeqRef = useRef(0);
  const activeBuildPathRef = useRef<string | null>(null);
  activeBuildPathRef.current = activeBuild?.path ?? null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadAll = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const [settingsRes, installRes, buildRes, activeRes] = await Promise.allSettled([
        loadSettings(),
        detectPob2Info(),
        listPob2Builds(),
        getActivePob2Build(),
      ]);
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      const errors: string[] = [];
      if (settingsRes.status === 'fulfilled' && settingsRes.value) {
        const s = settingsRes.value;
        setLeague(s.defaultAlvaLeague || 'Conquerors of Wraeclast');
        if (typeof s.upgradeBudgetDivine === 'number' && Number.isFinite(s.upgradeBudgetDivine) && s.upgradeBudgetDivine > 0) {
          const clamped = Math.max(0.1, Math.min(1000, s.upgradeBudgetDivine));
          setBudgetDivine(clamped);
          setBudgetInput(String(clamped));
        }
        const extraLocales = Array.isArray(s.tradeStatsLocales) ? s.tradeStatsLocales : [];
        const preferred = extraLocales.find((l) => l !== 'en' && l !== 'fr' && l in SUPPORTED_TRADE2_LOCALES);
        setTradeLocale(locale === 'fr' ? 'fr' : ((preferred as Trade2Locale) || 'en'));
        void fetchAlvaOverview(s.defaultAlvaLeague, 12, s.workerUrl)
          .then((ov) => {
            if (mountedRef.current && seq === loadSeqRef.current) setAlvaOverview(ov);
          })
          .catch(() => {});
      }
      if (installRes.status === 'fulfilled') setInfo(installRes.value);
      else errors.push(String(installRes.reason));
      if (buildRes.status === 'fulfilled') setBuilds(buildRes.value);
      else errors.push(String(buildRes.reason));
      if (activeRes.status === 'fulfilled' && activeRes.value) {
        setActiveBuild(activeRes.value.build);
        setLocalChanges(activeRes.value.localChanges || []);
      } else {
        if (activeRes.status === 'rejected') errors.push(String(activeRes.reason));
        setActiveBuild(null);
        setLocalChanges([]);
      }
      if (errors.length > 0) setError(errors[0]);
    } catch (err) {
      if (mountedRef.current && seq === loadSeqRef.current) setError(String(err));
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Live refresh when user clicks "Equipped" in the Ctrl+E popup, changes build, or updates settings
  useEffect(() => {
    let disposed = false;
    const unsubs: (() => void)[] = [];
    const register = (ev: string, handler: () => void) => {
      void subscribeTauriEvent(ev, handler).then((fn) => {
        if (disposed) fn();
        else unsubs.push(fn);
      });
    };
    register('nexus://pob2-build-updated', () => {
      const reqSeq = ++auditSeqRef.current;
      void getActivePob2Build()
        .then((res) => {
          if (disposed || reqSeq !== auditSeqRef.current) return;
          if (res) {
            setActiveBuild(res.build);
            setLocalChanges(res.localChanges || []);
            setLiveAudit(null);
          }
        })
        .catch(() => {});
    });
    register('nexus://settings-updated', () => {
      if (!disposed) void loadAll();
    });
    return () => {
      disposed = true;
      for (const fn of unsubs) fn();
    };
  }, [loadAll]);

  const handleSelectBuild = async (buildPath: string) => {
    if (!buildPath) return;
    const seq = ++auditSeqRef.current;
    setSelectingPath(buildPath);
    setError(null);
    setLiveAudit(null);
    try {
      const res = await setActivePob2Build(buildPath);
      if (!mountedRef.current || seq !== auditSeqRef.current) return;
      setActiveBuild(res.build);
      setLocalChanges(res.localChanges || []);
    } catch (err) {
      if (mountedRef.current && seq === auditSeqRef.current) setError(String(err));
    } finally {
      if (mountedRef.current && seq === auditSeqRef.current) setSelectingPath(null);
    }
  };

  const handleRunLiveAudit = async () => {
    if (!activeBuild) return;
    const seq = ++auditSeqRef.current;
    const targetPath = activeBuild.path;
    setAuditing(true);
    setError(null);
    try {
      const raw = await auditPob2BuildItems();
      if (!mountedRef.current || seq !== auditSeqRef.current || activeBuildPathRef.current !== targetPath) {
        return;
      }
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
      if (mountedRef.current && seq === auditSeqRef.current) setError(String(err));
    } finally {
      if (mountedRef.current && seq === auditSeqRef.current) setAuditing(false);
    }
  };

  const handleUndo = async (slot?: string) => {
    const seq = ++auditSeqRef.current;
    setError(null);
    try {
      const next = await undoLocalPob2Changes(slot);
      if (!mountedRef.current || seq !== auditSeqRef.current) return;
      setLocalChanges(next);
      setLiveAudit(null);
      const refreshed = await getActivePob2Build().catch(() => null);
      if (mountedRef.current && seq === auditSeqRef.current && refreshed) {
        setActiveBuild(refreshed.build);
      }
    } catch (err) {
      if (mountedRef.current && seq === auditSeqRef.current) setError(String(err));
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
      <div className="flex flex-1 items-center justify-center rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] p-8 text-zinc-400">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin text-[#d8dee4]" />
        {isFr ? 'Détection de Path of Building 2…' : 'Detecting Path of Building 2…'}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
      {/* Top Bar: PoB2 Detection + XML Picker + Run Audit */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className={`flex items-center gap-1.5 rounded-[2px] border px-2.5 py-1 font-mono-num text-[10px] font-semibold uppercase ${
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
            <FolderOpen className="h-3.5 w-3.5 text-zinc-400" />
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
          <label className="flex items-center gap-1.5 rounded-[2px] border border-[#323840] bg-[#0f1113] px-2.5 py-1 text-[10.5px] text-zinc-300">
            <span>{isFr ? 'Budget' : 'Budget'}</span>
            <input
              type="number"
              min={0.1}
              max={1000}
              step={0.5}
              value={budgetInput}
              onChange={(e) => {
                setBudgetInput(e.target.value);
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0.1 && v <= 1000) {
                  setBudgetDivine(v);
                }
              }}
              onBlur={() => {
                const v = Number(budgetInput);
                const clamped = Number.isFinite(v) && v > 0 ? Math.max(0.1, Math.min(1000, v)) : 2;
                setBudgetDivine(clamped);
                setBudgetInput(String(clamped));
              }}
              className="w-14 bg-transparent text-right font-mono-num font-semibold text-[#eceef0] outline-none"
            />
            <span className="font-mono-num text-[#d8dee4]">Div</span>
          </label>

          <button
            type="button"
            onClick={() => void loadAll()}
            className="flex h-8 items-center gap-1.5 rounded-[2px] border border-[#323840] bg-white/[0.04] px-2.5 text-[11px] font-medium text-zinc-200 hover:border-[#c94a38]/40 hover:text-[#eceef0]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {isFr ? 'Actualiser' : 'Refresh'}
          </button>

          <button
            type="button"
            disabled={!activeBuild || !(info?.installed && info?.hasLua51) || auditing}
            onClick={() => void handleRunLiveAudit()}
            className="nx-btn-gold flex h-8 items-center gap-1.5 rounded-[2px] px-3 text-[11px] font-semibold disabled:opacity-45"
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
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-[2px] border border-amber-500/40 bg-[#1e1917] px-3.5 py-2 text-[11px] text-amber-200"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#d4933b]" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-[10px] text-amber-200/80 hover:text-amber-100"
            aria-label={isFr ? 'Fermer' : 'Dismiss'}
          >
            ✕
          </button>
        </div>
      )}

      {!activeBuild ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-[2px] border border-dashed border-white/10 bg-[#1a1d21]/60 px-6 py-12 text-center">
          <Shield className="h-8 w-8 text-[#d8dee4]/70" />
          <div className="max-w-md space-y-1">
            <h2 className="font-display text-sm font-bold text-[#eceef0]">
              {isFr ? 'Connecte un build Path of Building 2' : 'Connect a Path of Building 2 Build'}
            </h2>
            <p className="text-[11.5px] leading-relaxed text-zinc-400">
              {isFr
                ? 'PoE2 Nexus lit tes builds XML en lecture seule et exécute le moteur officiel lua51.dll de PoB2 dans un processus isolé pour afficher les vrais deltas DPS / EHP / Résistances directement dans Ctrl+E.'
                : 'PoE2 Nexus reads your XML builds read-only and executes PoB2’s shipped lua51.dll in an isolated process to display real DPS / EHP / Resist deltas right inside Ctrl+E.'}
            </p>
            {info?.buildsDir && (
              <p className="font-mono-num text-[10px] text-zinc-500">
                {isFr ? 'Dossier scanné' : 'Scanned folder'}: {info.buildsDir}
              </p>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Active Build Snapshot + Local Changes Diff */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <div className="rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] p-4 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-sm font-bold text-[#eceef0]">
                    {activeBuild.name}
                  </h2>
                  <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono-num text-[10px] text-zinc-300">
                    Lv {activeBuild.level} · {activeBuild.ascendancy || activeBuild.className}
                  </span>
                  <span className="flex items-center gap-1 rounded-md border border-[#c94a38]/35 bg-[#c94a38]/10 px-2 py-0.5 font-mono-num text-[10px] font-semibold text-[#e6e8ea]">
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
                      ).catch((err) => setError(String(err)))
                    }
                    className="flex items-center gap-1 rounded-[2px] border border-[#c94a38]/45 bg-[#c94a38]/15 px-2.5 py-1 text-[10.5px] font-semibold text-[#eceef0] hover:bg-[#c94a38]/25"
                  >
                    <span>
                      {isFr
                        ? `Améliorer ${weakestSlot.slot}`
                        : `Upgrade ${weakestSlot.slot}`}
                    </span>
                    <ExternalLink className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                <div className="rounded-[2px] border border-[#252a30] bg-[#0f1113] px-3 py-2">
                  <div className="text-[9.5px] tracking-wider text-zinc-500 uppercase">EHP</div>
                  <div className="font-mono-num text-sm font-bold text-[#eceef0]">
                    {Math.round(safeFinite(effectiveStats.TotalEHP)).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-[2px] border border-[#252a30] bg-[#0f1113] px-3 py-2">
                  <div className="text-[9.5px] tracking-wider text-zinc-500 uppercase">
                    {isFr ? 'Vie' : 'Life'}
                  </div>
                  <div className="font-mono-num text-sm font-bold text-rose-300">
                    {Math.round(effectiveStats.Life ?? 0).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-[2px] border border-[#252a30] bg-[#0f1113] px-3 py-2">
                  <div className="text-[9.5px] tracking-wider text-zinc-500 uppercase">ES</div>
                  <div className="font-mono-num text-sm font-bold text-sky-300">
                    {Math.round(effectiveStats.EnergyShield ?? 0).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-[2px] border border-[#252a30] bg-[#0f1113] px-3 py-2">
                  <div className="text-[9.5px] tracking-wider text-zinc-500 uppercase">Fire</div>
                  <div className={`font-mono-num text-sm font-bold ${resistColor(effectiveStats.FireResist ?? 0)}`}>
                    {Math.round(effectiveStats.FireResist ?? 0)}%
                  </div>
                </div>
                <div className="rounded-[2px] border border-[#252a30] bg-[#0f1113] px-3 py-2">
                  <div className="text-[9.5px] tracking-wider text-zinc-500 uppercase">Cold</div>
                  <div className={`font-mono-num text-sm font-bold ${resistColor(effectiveStats.ColdResist ?? 0)}`}>
                    {Math.round(effectiveStats.ColdResist ?? 0)}%
                  </div>
                </div>
                <div className="rounded-[2px] border border-[#252a30] bg-[#0f1113] px-3 py-2">
                  <div className="text-[9.5px] tracking-wider text-zinc-500 uppercase">Light / Chaos</div>
                  <div className="font-mono-num text-[12px] font-bold">
                    <span className={resistColor(effectiveStats.LightningResist ?? 0)}>
                      {Math.round(effectiveStats.LightningResist ?? 0)}%
                    </span>
                    <span className="text-zinc-600"> / </span>
                    <span className={resistColor(effectiveStats.ChaosResist ?? 0, 35)}>
                      {Math.round(effectiveStats.ChaosResist ?? 0)}%
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Local changes diff tracker (never mutates user XML) */}
            <div className="flex flex-col justify-between rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] p-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-mono-num text-[10.5px] font-semibold tracking-[0.1em] text-[#e6e8ea] uppercase">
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
                  <p className="text-[11px] leading-relaxed text-zinc-500">
                    {isFr
                      ? 'Clique sur « Équipé » dans la popup Ctrl+E pour simuler un upgrade localement sans jamais modifier ton XML PoB2.'
                      : 'Click "Equipped" in the Ctrl+E popup to track upgrades locally in SQLite without ever touching your PoB2 XML.'}
                  </p>
                ) : (
                  <div className="max-h-24 space-y-1 overflow-y-auto pr-1">
                    {localChanges.map((ch) => (
                      <div
                        key={ch.id}
                        className="flex items-center justify-between rounded-[2px] border border-[#c94a38]/25 bg-[#1d1b1b] px-2.5 py-1 text-[10.5px]"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-mono-num text-[#d8dee4]">{ch.slot}:</span>{' '}
                          <span className="text-zinc-200">{ch.itemName}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleUndo(ch.slot)}
                          title={isFr ? 'Annuler ce slot' : 'Revert this slot'}
                          className="ml-2 shrink-0 rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-rose-300"
                        >
                          <Undo2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="mt-2 font-mono-num text-[9.5px] text-zinc-500">
                {isFr ? 'XML source intact · lecture seule' : 'Source XML untouched · read-only'}
              </div>
            </div>
          </div>

          {/* Buy Now vs Wait Upgrade Advisor */}
          <section className="rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-mono-num text-[10.5px] font-semibold tracking-[0.12em] text-[#d8dee4] uppercase">
                <Clock className="h-3.5 w-3.5" />
                {isFr
                  ? 'Conseiller « Acheter maintenant ou attendre » (+5 niveaux)'
                  : '"Buy Now vs Wait" Upgrade Advisor (+5 levels)'}
              </div>
              {alvaOverview?.coreRates && Number.isFinite(alvaOverview.coreRates.exaltedPerDivine) && Number.isFinite(alvaOverview.coreRates.chaosPerDivine) && (
                <div className="font-mono-num text-[10px] text-zinc-400">
                  {budgetDivine} Div ≈ {Math.round(safeFinite(budgetDivine * alvaOverview.coreRates.exaltedPerDivine))} Ex ·{' '}
                  {Math.round(safeFinite(budgetDivine * alvaOverview.coreRates.chaosPerDivine))} Chaos
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
              {adviceList.map((adv) => (
                <div
                  key={adv.slot}
                  className="flex flex-col justify-between gap-2 rounded-[2px] border border-[#2a2f35] bg-[#0f1113] p-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-100">{adv.slot}</span>
                      <span
                        className={`rounded-[2px] border px-2 py-0.5 font-mono-num text-[9.5px] font-bold uppercase ${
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
                    <p className="text-[10.5px] leading-snug text-zinc-400">
                      {isFr ? adv.reasonFr : adv.reasonEn}
                    </p>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {adv.priorityStats.map((stat) => (
                        <span
                          key={stat}
                          className="rounded border border-[#2d333a] bg-white/[0.03] px-1.5 py-0.5 font-mono-num text-[9.5px] text-zinc-300"
                        >
                          {stat}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-[#252a30] pt-2">
                    <span className="font-mono-num text-[10px] text-zinc-400">
                      {adv.currentRating.scorePct}% →{' '}
                      <span className="text-[#e6e8ea]">+{adv.estimatedScoreGain} pts</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void openPoeUrl(adv.tradeSearchUrl).catch((err) => setError(String(err)))}
                      className="flex items-center gap-1 rounded-md border border-[#c94a38]/40 bg-[#c94a38]/10 px-2 py-0.5 text-[10px] font-semibold text-[#eceef0] hover:bg-[#c94a38]/20"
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
          <section className="rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono-num text-[10.5px] font-semibold tracking-[0.12em] text-[#d8dee4] uppercase">
                {isFr
                  ? `Notation de stuff adaptée au niveau (Lv ${activeBuild.level})`
                  : `Level-Aware Gear Ratings (Lv ${activeBuild.level})`}
              </h3>
              <span className="font-mono-num text-[10px] text-zinc-500">
                {isFr
                  ? 'Cible progressive : 4 mods ≤ Lv40 → 6 mods ≥ Lv80'
                  : 'Progressive target: 4 mods ≤ Lv40 → 6 mods ≥ Lv80'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-[#2a2f35] font-mono-num text-[9.5px] tracking-wider text-zinc-500 uppercase">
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
                          <td className="py-2 pr-3 font-mono-num font-medium text-zinc-200">
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedSlot(isOpen ? null : r.slot);
                              }}
                              className="inline-flex items-center gap-1.5 text-left hover:text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-[#c94a38]"
                            >
                              <span>{r.slot}</span>
                            </button>
                            {isLocalOverride && (
                              <span className="ml-1.5 rounded bg-[#c94a38]/20 px-1 py-0.5 text-[9px] text-[#e6e8ea]">
                                LOCAL
                              </span>
                            )}
                          </td>
                          <td className="py-2 pr-3">
                            <div className="font-medium text-zinc-100">{r.itemName}</div>
                            <div className="text-[10px] text-zinc-500">{r.baseType}</div>
                          </td>
                          <td className="py-2 pr-3">
                            <span
                              className={`inline-flex items-center gap-1 rounded-[2px] border px-2 py-0.5 font-mono-num text-[10px] font-semibold ${tierBadgeClass(
                                r.tier
                              )}`}
                            >
                              {isFr ? r.tierFr : r.tier} · {r.scorePct}%
                            </span>
                          </td>
                          <td className="py-2 pr-3 font-mono-num text-zinc-300">
                            {r.effectiveGoodMods.toFixed(1)} / {r.targetGoodMods}
                            {r.unmeasuredCount > 0 && (
                              <span className="ml-1 text-[9.5px] text-amber-300/80">
                                ({r.unmeasuredCount}?)
                              </span>
                            )}
                          </td>
                          <td className="py-2 pr-3 font-mono-num text-[10.5px]">
                            {ehpLoss !== null ? (
                              <span className={ehpLoss < -50 ? 'text-rose-300' : 'text-zinc-400'}>
                                {formatSigned(ehpLoss, ' EHP')}
                                {lifeLoss !== null && Math.round(lifeLoss) !== 0
                                  ? ` · ${formatSigned(lifeLoss, ' HP')}`
                                  : ''}
                              </span>
                            ) : (
                              <span className="text-zinc-600">—</span>
                            )}
                          </td>
                          <td className="py-2 text-right" onClick={(e) => e.stopPropagation()}>
                            {r.skipReason ? (
                              <span className="text-[10px] text-zinc-500">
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
                                  ).catch((err) => setError(String(err)))
                                }
                                className="inline-flex items-center gap-1 rounded-[2px] border border-[#c94a38]/40 bg-[#c94a38]/10 px-2.5 py-1 text-[10px] font-semibold text-[#eceef0] hover:bg-[#c94a38]/20"
                              >
                                {isFr ? 'Upgrade Trade2' : 'Find Upgrade'}
                                <ExternalLink className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-[#0f1113]/70">
                            <td colSpan={6} className="px-4 py-2.5">
                              {r.skipReason ? (
                                <p className="text-[10.5px] text-zinc-400">{r.skipReason}</p>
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
                                        <span className="text-zinc-300">{m.line}</span>
                                        <span
                                          className={`shrink-0 font-mono-num text-[9.5px] ${
                                            m.measurable ? 'text-[#e6e8ea]' : 'text-amber-300'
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
