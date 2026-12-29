import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SUPPORTED_TRADE2_LOCALES,
  buildUpgradeAdvice,
  buildWeightedSlotUpgradeQuery,
  convertPob2DetailToNativeBuild,
  mergeEffectiveBuildWeights,
  rankBuildStatWeights,
  rateBuildGear,
  serializeBuildFile,
  validateNativeBuild,
  type AlvaOverviewPayload,
  type AppSettings,
  type CompactSkillTree,
  type GearRatingTier,
  type LocalEquipChange,
  type Locale,
  type Pob2BuildDetail,
  type Pob2BuildStatWeights,
  type Pob2BuildSummary,
  type Pob2StatSnapshot,
  type Pob2WeightFocus,
  type Trade2Locale,
  type WeightedSlotUpgradeQueryResult,
} from '@poe2-nexus/shared';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  Clock,
  Copy,
  Cpu,
  Crosshair,
  Download,
  ExternalLink,
  FileCode2,
  FolderOpen,
  History,
  Image,
  Link2,
  RefreshCw,
  Scale,
  Shield,
  Swords,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { BuildProgressCard } from './BuildProgressCard';
import {
  clearBuildProgressSnapshots,
  loadBuildProgressSnapshots,
  recordBuildProgressSnapshot,
  removeBuildProgressSnapshot,
  subscribeBuildProgress,
  type Pob2ProgressSnapshot,
} from '../../lib/pob2ProgressStore';
import {
  copyCardPngToClipboard,
  downloadCardPng,
  renderBuildAuditShareCard,
} from '../../lib/shareCards';
import {
  getActiveScanningPinId,
  runSniperScanForPin,
  subscribeSniperScanState,
} from '../../hooks/useUpgradeSniperMonitor';
import {
  MAX_SNIPER_PINS,
  loadSniperAlertConfig,
  loadSniperPins,
  saveSniperAlertConfig,
  saveSniperPins,
  setSniperUnreadCount,
  subscribeSniperAlertConfig,
  subscribeSniperPins,
  type SniperAlertConfig,
  type SniperScoredCandidate,
  type UpgradeSniperPin,
} from '../../lib/sniperStore';
import {
  auditPob2BuildItems,
  copyClipboardText,
  detectPob2Info,
  equipLocalPob2Item,
  fetchPoe2SkillTree,
  getActivePob2Build,
  importPob2Build,
  listPob2Builds,
  loadSettings,
  mergeSettings,
  openPoeUrl,
  saveLocalBuild,
  setActivePob2Build,
  subscribeTauriEvent,
  undoLocalPob2Changes,
  type DesktopAppSettings,
  type Pob2InstallInfoPayload,
} from '../../lib/bridge';

// Module-level skill tree cache so repeated PoB2 -> .build exports skip redundant IPC/network fetches
let cachedSkillTree: CompactSkillTree | null = null;

interface NativeBuildExportFeedback {
  filename: string;
  passivesMapped: number;
  passivesSkipped: number;
  skillsMapped: number;
}

interface Pob2AuditPanelProps {
  locale: Locale;
  alvaOverview: AlvaOverviewPayload | null;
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
      return 'border-gain/40 bg-gain/14 text-gain-hi';
    case 'Good':
      return 'border-info/40 bg-info/14 text-info-hi';
    case 'OK':
      return 'border-accent/40 bg-accent/14 text-accent-hi';
    case 'Weak':
      return 'border-warn/45 bg-warn/16 text-warn-hi';
    case 'Very weak':
      return 'border-loss/45 bg-loss/16 text-loss-hi';
  }
}

function resistColor(val: number, cap = 75): string {
  if (val >= cap) return 'text-gain-hi';
  if (val >= cap - 20) return 'text-warn-hi';
  return 'text-loss-hi';
}

function formatWeightSample(key: string, unit: number): string {
  if (key === 'life' || key === 'energyShield' || key === 'mana' || key === 'spirit') {
    return `+${unit}`;
  }
  if (key === 'str' || key === 'dex' || key === 'int') return `+${unit}`;
  if (
    key === 'spellSkills' ||
    key === 'projSkills' ||
    key === 'meleeSkills' ||
    key === 'minionSkills'
  ) {
    return `+${unit}`;
  }
  if (
    key === 'physAttack' ||
    key === 'fireAttack' ||
    key === 'coldAttack' ||
    key === 'lightningAttack'
  ) {
    return `+${unit} flat`;
  }
  return `+${unit}%`;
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

export const Pob2AuditPanel: React.FC<Pob2AuditPanelProps> = ({
  locale,
  alvaOverview,
}) => {
  const isFr = locale === 'fr';
  const numLocale = isFr ? 'fr-FR' : 'en-US';
  const [info, setInfo] = useState<Pob2InstallInfoPayload | null>(null);
  const [builds, setBuilds] = useState<Pob2BuildSummary[]>([]);
  const [activeBuild, setActiveBuild] = useState<Pob2BuildDetail | null>(null);
  const [localChanges, setLocalChanges] = useState<LocalEquipChange[]>([]);
  const [league, setLeague] = useState('Conquerors of Wraeclast');
  const [budgetDivine, setBudgetDivine] = useState(2);
  const [budgetInput, setBudgetInput] = useState('2');
  const [tradeLocale, setTradeLocale] = useState<Trade2Locale>(locale === 'fr' ? 'fr' : 'en');

  const [loading, setLoading] = useState(true);
  const [selectingPath, setSelectingPath] = useState<string | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [liveAudit, setLiveAudit] = useState<LiveAuditState | null>(null);
  const [statWeights, setStatWeights] = useState<Pob2BuildStatWeights | null>(null);
  const [weightFocus, setWeightFocus] = useState<Pob2WeightFocus>('balanced');
  const [cardStatus, setCardStatus] = useState<'idle' | 'copied' | 'downloaded'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [expandedSlot, setExpandedSlot] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importInput, setImportInput] = useState('');
  const [importName, setImportName] = useState('');
  const [importing, setImporting] = useState(false);
  const [sniperPins, setSniperPins] = useState<UpgradeSniperPin[]>(() => loadSniperPins());
  const [alertConfig, setAlertConfig] = useState<SniperAlertConfig>(() => loadSniperAlertConfig());
  const [showAllBuildPins, setShowAllBuildPins] = useState(false);
  const [scanningPinId, setScanningPinId] = useState<string | null>(() => getActiveScanningPinId());
  const [copiedWhisperId, setCopiedWhisperId] = useState<string | null>(null);
  const [equippingCandKey, setEquippingCandKey] = useState<string | null>(null);
  const [equippedCandKey, setEquippedCandKey] = useState<string | null>(null);
  const [progressSnapshots, setProgressSnapshots] = useState<Pob2ProgressSnapshot[]>([]);
  const [toastsEnabled, setToastsEnabled] = useState(true);
  const [exportingBuild, setExportingBuild] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<NativeBuildExportFeedback | null>(null);
  const cardTimerRef = useRef<number | null>(null);
  const whisperTimerRef = useRef<number | null>(null);
  const equipTimerRef = useRef<number | null>(null);
  const exportFeedbackTimerRef = useRef<number | null>(null);
  const ownBuildActionUntilRef = useRef(0);

  // Separate sequence refs per async action so concurrent events never strand busy states!
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const selectSeqRef = useRef(0);
  const importSeqRef = useRef(0);
  const buildsListSeqRef = useRef(0);
  const auditSeqRef = useRef(0);
  const undoSeqRef = useRef(0);
  const exportSeqRef = useRef(0);
  const externalSyncSeqRef = useRef(0);
  const activeBuildPathRef = useRef<string | null>(null);
  activeBuildPathRef.current = activeBuild?.path ?? null;
  const preferredExtraLocaleRef = useRef<Trade2Locale | null>(null);
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const settingsRef = useRef<DesktopAppSettings>(mergeSettings(null));
  const relevantSettingsKeyRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    setSniperUnreadCount(0);
    const unsubSniper = subscribeSniperPins(setSniperPins);
    const unsubAlerts = subscribeSniperAlertConfig(setAlertConfig);
    const unsubScan = subscribeSniperScanState(setScanningPinId);
    return () => {
      mountedRef.current = false;
      unsubSniper();
      unsubAlerts();
      unsubScan();
      if (cardTimerRef.current !== null) window.clearTimeout(cardTimerRef.current);
      if (whisperTimerRef.current !== null) window.clearTimeout(whisperTimerRef.current);
      if (equipTimerRef.current !== null) window.clearTimeout(equipTimerRef.current);
      if (exportFeedbackTimerRef.current !== null) {
        window.clearTimeout(exportFeedbackTimerRef.current);
      }
    };
  }, []);

  // Update Trade2 host locale locally on EN↔FR toggle with 0 redundant IPC calls
  useEffect(() => {
    setTradeLocale(locale === 'fr' ? 'fr' : preferredExtraLocaleRef.current || 'en');
  }, [locale]);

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
        settingsRef.current = s;
        const extraLocales = Array.isArray(s.tradeStatsLocales) ? s.tradeStatsLocales : [];
        relevantSettingsKeyRef.current = JSON.stringify([
          s.pob2InstallDir || '',
          s.pob2BuildsPath || '',
          s.defaultAlvaLeague || '',
          s.workerUrl || '',
          s.upgradeBudgetDivine ?? '',
          [...extraLocales].sort().join(','),
        ]);
        setLeague(s.defaultAlvaLeague || 'Conquerors of Wraeclast');
        setToastsEnabled(s.toastsEnabled !== false);
        if (
          typeof s.upgradeBudgetDivine === 'number' &&
          Number.isFinite(s.upgradeBudgetDivine) &&
          s.upgradeBudgetDivine > 0
        ) {
          const clamped = Math.max(0.1, Math.min(1000, s.upgradeBudgetDivine));
          setBudgetDivine(clamped);
          setBudgetInput(String(clamped));
        }
        const preferred = extraLocales.find(
          (l) => l !== 'en' && l !== 'fr' && l in SUPPORTED_TRADE2_LOCALES
        );
        preferredExtraLocaleRef.current = (preferred as Trade2Locale) || null;
        setTradeLocale(
          localeRef.current === 'fr' ? 'fr' : preferredExtraLocaleRef.current || 'en'
        );
      }
      if (installRes.status === 'fulfilled') setInfo(installRes.value);
      else errors.push(String(installRes.reason));
      if (buildRes.status === 'fulfilled') setBuilds(buildRes.value);
      else errors.push(String(buildRes.reason));
      if (activeRes.status === 'fulfilled' && activeRes.value) {
        const nextPath = activeRes.value.build?.path ?? null;
        if (nextPath !== activeBuildPathRef.current) {
          setLiveAudit(null);
        }
        setActiveBuild(activeRes.value.build);
        setLocalChanges(activeRes.value.localChanges || []);
        setStatWeights(activeRes.value.statWeights ?? null);
      } else {
        if (activeRes.status === 'rejected') errors.push(String(activeRes.reason));
        setActiveBuild(null);
        setLocalChanges([]);
        setLiveAudit(null);
        setStatWeights(null);
      }
      if (errors.length > 0) setError(errors[0]);
    } catch (err) {
      if (mountedRef.current && seq === loadSeqRef.current) setError(String(err));
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    let disposed = false;
    const unsubs: (() => void)[] = [];
    const register = <T,>(ev: string, handler: (payload: T) => void) => {
      void subscribeTauriEvent<T>(ev, handler)
        .then((fn) => {
          if (disposed) fn();
          else unsubs.push(fn);
        })
        .catch(() => {});
    };
    register('nexus://pob2-build-updated', () => {
      // Suppress self-triggered echo so local Live Audit results are never wiped right after we finish
      if (Date.now() <= ownBuildActionUntilRef.current) return;
      const reqSeq = ++externalSyncSeqRef.current;
      const listSeq = ++buildsListSeqRef.current;
      void getActivePob2Build()
        .then((res) => {
          if (disposed || reqSeq !== externalSyncSeqRef.current) return;
          if (res) {
            setActiveBuild(res.build);
            setLocalChanges(res.localChanges || []);
            setStatWeights(res.statWeights ?? null);
            setLiveAudit(null);
          }
        })
        .catch(() => {});
      void listPob2Builds()
        .then((nextList) => {
          if (!disposed && listSeq === buildsListSeqRef.current) setBuilds(nextList);
        })
        .catch(() => {});
    });
    register<Pob2BuildStatWeights | null>('nexus://pob2-weights-updated', (weights) => {
      if (!disposed && weights && typeof weights === 'object' && 'probes' in weights) {
        setStatWeights(weights);
      }
    });
    register<Partial<AppSettings>>('nexus://settings-updated', (raw) => {
      if (disposed || !raw) return;
      const s = mergeSettings(raw, settingsRef.current);
      settingsRef.current = s;
      setToastsEnabled(s.toastsEnabled !== false);
      const extraLocales = Array.isArray(s.tradeStatsLocales) ? s.tradeStatsLocales : [];
      const nextKey = JSON.stringify([
        s.pob2InstallDir || '',
        s.pob2BuildsPath || '',
        s.defaultAlvaLeague || '',
        s.workerUrl || '',
        s.upgradeBudgetDivine ?? '',
        [...extraLocales].sort().join(','),
      ]);
      // Skip full panel reload on unrelated setting events (HUD drag, locale toggle, hotkeys, toast toggle)
      if (relevantSettingsKeyRef.current !== null && nextKey === relevantSettingsKeyRef.current) {
        return;
      }
      relevantSettingsKeyRef.current = nextKey;
      void loadAll();
    });
    return () => {
      disposed = true;
      for (const fn of unsubs) fn();
    };
  }, [loadAll]);

  const handleSelectBuild = async (buildPath: string) => {
    if (!buildPath) return;
    const seq = ++selectSeqRef.current;
    ++auditSeqRef.current;
    ++exportSeqRef.current;
    ownBuildActionUntilRef.current = Date.now() + 2000;
    setAuditing(false);
    setExportingBuild(false);
    setExportFeedback(null);
    setSelectingPath(buildPath);
    setError(null);
    setLiveAudit(null);
    setStatWeights(null);
    try {
      const res = await setActivePob2Build(buildPath);
      if (!mountedRef.current || seq !== selectSeqRef.current) return;
      setActiveBuild(res.build);
      setLocalChanges(res.localChanges || []);
      setStatWeights(res.statWeights ?? null);
    } catch (err) {
      if (mountedRef.current && seq === selectSeqRef.current) setError(String(err));
    } finally {
      if (mountedRef.current && seq === selectSeqRef.current) setSelectingPath(null);
    }
  };

  const handleRunLiveAudit = async () => {
    if (!activeBuild) return;
    const seq = ++auditSeqRef.current;
    const targetPath = activeBuild.path;
    ownBuildActionUntilRef.current = Date.now() + 3000;
    setAuditing(true);
    setError(null);
    try {
      const raw = await auditPob2BuildItems();
      if (
        !mountedRef.current ||
        seq !== auditSeqRef.current ||
        activeBuildPathRef.current !== targetPath
      ) {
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
      const rawWeights = raw.statWeights as Pob2BuildStatWeights | undefined;
      if (parsed.ok && rawWeights && typeof rawWeights === 'object' && rawWeights.probes) {
        setStatWeights(rawWeights);
      }
      if (!parsed.ok && parsed.reason) {
        setError(parsed.reason);
      }
    } catch (err) {
      if (mountedRef.current && seq === auditSeqRef.current) setError(String(err));
    } finally {
      if (mountedRef.current && seq === auditSeqRef.current) setAuditing(false);
    }
  };

  const handleImportBuild = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = importInput.trim();
    if (!raw || importing || selectingPath !== null) return;
    const seq = ++importSeqRef.current;
    ++selectSeqRef.current;
    ++auditSeqRef.current;
    ++exportSeqRef.current;
    ownBuildActionUntilRef.current = Date.now() + 2500;
    setAuditing(false);
    setExportingBuild(false);
    setExportFeedback(null);
    setImporting(true);
    setError(null);
    setLiveAudit(null);
    setStatWeights(null);
    try {
      const res = await importPob2Build(raw, importName.trim() || undefined);
      if (!mountedRef.current || seq !== importSeqRef.current) return;
      setActiveBuild(res.build);
      setLocalChanges(res.localChanges || []);
      // Optimistically upsert the newly imported build into the selector so it appears selected immediately
      setBuilds((prev) => {
        const filtered = prev.filter((b) => b.path !== res.build.path);
        const optimistic: Pob2BuildSummary = {
          fileName: res.build.path.split(/[/\\]/).pop() || `${res.build.name}.xml`,
          path: res.build.path,
          name: res.build.name,
          className: res.build.className,
          ascendancy: res.build.ascendancy,
          level: res.build.level,
          mainSocketGroup: res.build.mainSocketGroup,
          modifiedAt: new Date().toISOString(),
          sizeBytes: 0,
          source: 'imported',
        };
        return [optimistic, ...filtered];
      });
      setImportInput('');
      setImportName('');
      setImportOpen(false);
      const listSeq = ++buildsListSeqRef.current;
      void listPob2Builds()
        .then((nextList) => {
          if (mountedRef.current && listSeq === buildsListSeqRef.current) setBuilds(nextList);
        })
        .catch(() => {});
    } catch (err) {
      if (mountedRef.current && seq === importSeqRef.current) setError(String(err));
    } finally {
      if (mountedRef.current && seq === importSeqRef.current) setImporting(false);
    }
  };

  const handleUndo = async (slot?: string) => {
    const seq = ++undoSeqRef.current;
    ownBuildActionUntilRef.current = Date.now() + 2500;
    setError(null);
    try {
      const next = await undoLocalPob2Changes(slot);
      if (!mountedRef.current || seq !== undoSeqRef.current) return;
      setLocalChanges(next);
      setLiveAudit(null);
      setStatWeights(null);
      const refreshed = await getActivePob2Build().catch(() => null);
      if (mountedRef.current && seq === undoSeqRef.current && refreshed) {
        setActiveBuild(refreshed.build);
        setStatWeights(refreshed.statWeights ?? null);
      }
    } catch (err) {
      if (mountedRef.current && seq === undoSeqRef.current) setError(String(err));
    }
  };

  const effectiveItems = useMemo(() => activeBuild?.items ?? [], [activeBuild]);

  const effectiveStats: Pob2StatSnapshot = useMemo(() => {
    if (liveAudit?.ok && liveAudit.stats) return liveAudit.stats;
    return activeBuild?.stats ?? {};
  }, [liveAudit, activeBuild]);

  const effectiveWeights: Pob2BuildStatWeights = useMemo(
    () => mergeEffectiveBuildWeights(statWeights, effectiveStats, effectiveItems),
    [statWeights, effectiveStats, effectiveItems]
  );

  const topBuildWeights = useMemo(
    () => rankBuildStatWeights(effectiveWeights, weightFocus).slice(0, 6),
    [effectiveWeights, weightFocus]
  );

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
      tradeLocale,
      effectiveWeights,
      weightFocus,
      effectiveItems
    );
  }, [
    activeBuild,
    ratings,
    effectiveStats,
    league,
    budgetDivine,
    alvaOverview,
    tradeLocale,
    effectiveWeights,
    weightFocus,
    effectiveItems,
  ]);

  const activeWeaponSet = liveAudit?.weaponSet ?? activeBuild?.activeWeaponSet ?? 1;
  const weaponSetLabel = activeWeaponSet === 3 ? 'III' : activeWeaponSet === 2 ? 'II' : 'I';
  const weakestSlot = ratings.find((r) => !r.skipReason) ?? null;

  // Subscribe & auto-record PoB2 build progression snapshots whenever active build stats update
  useEffect(() => {
    const bp = activeBuild?.path;
    if (!bp) {
      setProgressSnapshots([]);
      return;
    }
    setProgressSnapshots(loadBuildProgressSnapshots(bp));
    return subscribeBuildProgress(bp, setProgressSnapshots);
  }, [activeBuild?.path]);

  const effectiveDps =
    safeFinite(effectiveStats.CombinedDPS) ||
    safeFinite(effectiveStats.FullDPS) ||
    safeFinite(effectiveStats.TotalDPS);

  useEffect(() => {
    if (!activeBuild?.path) return;
    const next = recordBuildProgressSnapshot(
      activeBuild.path,
      {
        level: activeBuild.level,
        dps: effectiveDps,
        ehp: safeFinite(effectiveStats.TotalEHP),
        life: safeFinite(effectiveStats.Life),
        es: safeFinite(effectiveStats.EnergyShield),
        fireRes: safeFinite(effectiveStats.FireResist),
        coldRes: safeFinite(effectiveStats.ColdResist),
        lightRes: safeFinite(effectiveStats.LightningResist),
        chaosRes: safeFinite(effectiveStats.ChaosResist),
        source: 'auto',
      },
      false
    );
    setProgressSnapshots(next);
  }, [activeBuild?.path, activeBuild?.level, effectiveDps, effectiveStats]);

  const handleCaptureManualSnapshot = useCallback(() => {
    if (!activeBuild?.path) return;
    const next = recordBuildProgressSnapshot(
      activeBuild.path,
      {
        level: activeBuild.level,
        dps: effectiveDps,
        ehp: safeFinite(effectiveStats.TotalEHP),
        life: safeFinite(effectiveStats.Life),
        es: safeFinite(effectiveStats.EnergyShield),
        fireRes: safeFinite(effectiveStats.FireResist),
        coldRes: safeFinite(effectiveStats.ColdResist),
        lightRes: safeFinite(effectiveStats.LightningResist),
        chaosRes: safeFinite(effectiveStats.ChaosResist),
        source: 'manual',
      },
      true
    );
    setProgressSnapshots(next);
  }, [activeBuild, effectiveDps, effectiveStats]);

  // Pre-compute weighted Trade2 queries once per build/weight/budget change instead of inside JSX map loops
  const weightedQueriesBySlot = useMemo(() => {
    const map = new Map<string, WeightedSlotUpgradeQueryResult>();
    if (!activeBuild) return map;
    const exRate = alvaOverview?.league === league ? alvaOverview.coreRates.exaltedPerDivine : null;
    for (const r of ratings) {
      if (r.skipReason) continue;
      map.set(
        r.slot,
        buildWeightedSlotUpgradeQuery(
          r,
          effectiveStats,
          activeBuild.level,
          league,
          budgetDivine,
          effectiveWeights,
          weightFocus,
          tradeLocale,
          effectiveItems,
          exRate
        )
      );
    }
    return map;
  }, [
    activeBuild,
    ratings,
    effectiveStats,
    league,
    budgetDivine,
    effectiveWeights,
    weightFocus,
    tradeLocale,
    effectiveItems,
    alvaOverview,
  ]);

  const visibleSniperPins = useMemo(
    () => sniperPins.filter((p) => !p.buildPath || p.buildPath === activeBuild?.path),
    [sniperPins, activeBuild?.path]
  );
  const otherBuildSniperPins = useMemo(
    () => sniperPins.filter((p) => Boolean(p.buildPath) && p.buildPath !== activeBuild?.path),
    [sniperPins, activeBuild?.path]
  );
  const displayedSniperPins = showAllBuildPins ? sniperPins : visibleSniperPins;

  const buildLabelForPath = useCallback(
    (path?: string) => {
      if (!path) return isFr ? 'Tous les builds' : 'Any build';
      const found = builds.find((b) => b.path === path);
      if (found) return found.name;
      return path.split(/[/\\]/).pop()?.replace(/\.xml$/i, '') || path;
    },
    [builds, isFr]
  );

  const handleTogglePinSlot = (slotName: string, trade2Category?: string, baseType = '') => {
    const current = loadSniperPins();
    const buildPath = activeBuild?.path;
    const existing = current.find(
      (p) => p.slot === slotName && (!p.buildPath || p.buildPath === buildPath)
    );
    if (existing) {
      saveSniperPins(current.filter((p) => p.id !== existing.id));
      return;
    }
    if (current.length >= MAX_SNIPER_PINS) {
      setError(
        isFr
          ? `Maximum ${MAX_SNIPER_PINS} slots épinglés dans le Sniper (respecte les limites GGG Trade2).`
          : `Maximum ${MAX_SNIPER_PINS} pinned Sniper slots (keeps GGG Trade2 rate limits safe).`
      );
      return;
    }
    const nextPin: UpgradeSniperPin = {
      id: `pin:${slotName}:${Date.now()}`,
      buildPath,
      slot: slotName,
      trade2Category,
      baseType,
      league,
      budgetDivine,
      focus: weightFocus,
      autoScanEnabled: false,
      seenListingIds: [],
      candidates: [],
    };
    saveSniperPins([nextPin, ...current]);
  };

  const handleTogglePinAuto = (pinId: string) => {
    const current = loadSniperPins();
    saveSniperPins(
      current.map((p) => (p.id === pinId ? { ...p, autoScanEnabled: !p.autoScanEnabled } : p))
    );
  };

  const handleRemovePin = (pinId: string) => {
    const current = loadSniperPins();
    saveSniperPins(current.filter((p) => p.id !== pinId));
  };

  const handleCopySniperWhisper = (id: string, text: string) => {
    void copyClipboardText(text).catch(() => {});
    setCopiedWhisperId(id);
    if (whisperTimerRef.current !== null) window.clearTimeout(whisperTimerRef.current);
    whisperTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setCopiedWhisperId((cur) => (cur === id ? null : cur));
      whisperTimerRef.current = null;
    }, 1400);
  };

  const handleTestSniperCandidate = async (
    pin: UpgradeSniperPin,
    cand: SniperScoredCandidate,
    key: string
  ) => {
    if (!cand.rawItemText) return;
    setError(null);
    setEquippingCandKey(key);
    ownBuildActionUntilRef.current = Date.now() + 2500;
    try {
      await equipLocalPob2Item({
        slot: pin.slot,
        itemName: cand.itemName,
        rawItemText: cand.rawItemText,
        weaponSet: activeWeaponSet,
      });
      if (!mountedRef.current) return;
      setEquippedCandKey(key);
      if (equipTimerRef.current !== null) window.clearTimeout(equipTimerRef.current);
      equipTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setEquippedCandKey((cur) => (cur === key ? null : cur));
        equipTimerRef.current = null;
      }, 2000);
      const refreshed = await getActivePob2Build().catch(() => null);
      if (mountedRef.current && refreshed?.build) {
        setActiveBuild(refreshed.build);
        setLocalChanges(refreshed.localChanges ?? []);
      }
    } catch (err) {
      if (mountedRef.current) setError(String(err));
    } finally {
      if (mountedRef.current) setEquippingCandKey((cur) => (cur === key ? null : cur));
    }
  };

  const scanSniperPin = useCallback(
    async (pin: UpgradeSniperPin, isManual: boolean) => {
      if (!activeBuild) return;
      if (isManual) setError(null);
      const result = await runSniperScanForPin({
        pin,
        isManual,
        activeBuild,
        effectiveStats,
        effectiveWeights,
        leagueOverride: isManual ? league : pin.league,
        budgetOverride: isManual ? budgetDivine : pin.budgetDivine,
        focusOverride: isManual ? weightFocus : pin.focus,
        alvaOverview,
        canRunPob2: Boolean(info?.installed && info?.hasLua51),
        locale,
        toastsEnabled,
      });
      if (isManual && result.error && mountedRef.current) {
        setError(result.error);
      }
      if (result.freshUpgradeCount > 0) {
        setSniperUnreadCount(0);
      }
    },
    [
      activeBuild,
      league,
      budgetDivine,
      weightFocus,
      effectiveStats,
      effectiveWeights,
      alvaOverview,
      info,
      locale,
      toastsEnabled,
    ]
  );

  const handleExportNativeBuild = async () => {
    if (!activeBuild || exportingBuild) return;
    const seq = ++exportSeqRef.current;
    const targetPath = activeBuild.path;
    setExportingBuild(true);
    setError(null);
    setExportFeedback(null);
    try {
      let tree = cachedSkillTree;
      if (!tree) {
        tree = await fetchPoe2SkillTree(false).catch(() => null);
        if (tree) cachedSkillTree = tree;
      }
      if (
        !mountedRef.current ||
        seq !== exportSeqRef.current ||
        activeBuildPathRef.current !== targetPath
      ) {
        return;
      }
      const { build, filename, stats } = convertPob2DetailToNativeBuild(activeBuild, tree);
      const validation = validateNativeBuild(build, tree);
      if (!validation.valid) {
        throw new Error(
          validation.errors[0] ||
            (isFr ? 'Échec de validation du fichier .build.' : 'Native .build validation failed.')
        );
      }
      await saveLocalBuild(
        settingsRef.current.poe2DocsPath || '',
        filename,
        serializeBuildFile(build)
      );
      if (
        !mountedRef.current ||
        seq !== exportSeqRef.current ||
        activeBuildPathRef.current !== targetPath
      ) {
        return;
      }
      setExportFeedback({
        filename,
        passivesMapped: stats.passivesMapped,
        passivesSkipped: stats.passivesSkipped,
        skillsMapped: stats.skillsMapped,
      });
      if (exportFeedbackTimerRef.current !== null) {
        window.clearTimeout(exportFeedbackTimerRef.current);
      }
      exportFeedbackTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setExportFeedback(null);
        exportFeedbackTimerRef.current = null;
      }, 10_000);
    } catch (err) {
      if (mountedRef.current && seq === exportSeqRef.current) {
        setError(
          isFr
            ? `Impossible d’exporter le .build : ${String(err)}`
            : `Failed to export .build: ${String(err)}`
        );
      }
    } finally {
      if (mountedRef.current && seq === exportSeqRef.current) {
        setExportingBuild(false);
      }
    }
  };

  const handleShareAuditCard = async (mode: 'copy' | 'download') => {
    if (!activeBuild) return;
    try {
      const canvas = renderBuildAuditShareCard({
        build: activeBuild,
        stats: effectiveStats,
        ratings,
        topWeights: topBuildWeights,
        usedLiveWeights: effectiveWeights.source === 'pob2_headless',
        weaponSetLabel,
        locale,
      });
      const safeSlug =
        activeBuild.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 32) || 'build';
      const fname = `poe2-nexus-audit-${safeSlug}.png`;
      if (mode === 'download') {
        await downloadCardPng(canvas, fname);
        if (!mountedRef.current) return;
        setCardStatus('downloaded');
      } else {
        const res = await copyCardPngToClipboard(canvas, fname);
        if (!mountedRef.current) return;
        setCardStatus(res);
      }
      if (cardTimerRef.current !== null) window.clearTimeout(cardTimerRef.current);
      cardTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setCardStatus('idle');
        cardTimerRef.current = null;
      }, 2000);
    } catch {
      // ignore canvas export errors
    }
  };

  const fireRes = safeFinite(effectiveStats.FireResist, 0);
  const coldRes = safeFinite(effectiveStats.ColdResist, 0);
  const lightRes = safeFinite(effectiveStats.LightningResist, 0);
  const chaosRes = safeFinite(effectiveStats.ChaosResist, 0);

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center rounded-lg border border-line bg-surface p-8 text-ink-3">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin text-accent" />
        {isFr ? 'Détection de Path of Building 2…' : 'Detecting Path of Building 2…'}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto pr-0.5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-line bg-surface px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-body font-medium ${
              info?.installed && info?.hasLua51
                ? 'border-gain/40 bg-gain/14 text-gain-hi'
                : 'border-warn/40 bg-warn/14 text-warn-hi'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            {info?.installed && info?.hasLua51
              ? isFr
                ? 'PoB2 Headless prêt'
                : 'PoB2 Headless ready'
              : isFr
                ? 'PoB2 non détecté (Fallback)'
                : 'PoB2 not detected (Fallback)'}
          </div>

          <div className="flex items-center gap-1.5">
            <FolderOpen className="h-3.5 w-3.5 text-ink-3" />
            <select
              aria-label={isFr ? 'Sélectionner un build PoB2' : 'Select PoB2 build'}
              value={activeBuild?.path || ''}
              onChange={(e) => void handleSelectBuild(e.target.value)}
              disabled={builds.length === 0 || selectingPath !== null || importing}
              className="nx-select h-8 min-w-[220px] px-2.5 text-body"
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
                  {b.source === 'imported' ? '[pobb.in] ' : ''}
                  {b.name} (Lv {b.level} {b.ascendancy || b.className})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setImportOpen((v) => !v)}
            title={
              isFr
                ? 'Importer un build PoB2 depuis un lien pobb.in ou un code d’export PoB2'
                : 'Import a PoB2 build from a pobb.in URL or PoB2 export code'
            }
            className={`flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-body font-medium transition-colors ${
              importOpen
                ? 'border-accent/55 bg-accent/16 text-accent-hi'
                : 'nx-btn'
            }`}
          >
            <Link2 className="h-3.5 w-3.5 text-accent" />
            {isFr ? 'Importer pobb.in' : 'Import pobb.in'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 rounded-md border border-line-strong bg-inset px-2.5 py-1 text-body text-ink-2">
            <span>Budget</span>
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
                const clamped =
                  Number.isFinite(v) && v > 0 ? Math.max(0.1, Math.min(1000, v)) : 2;
                setBudgetDivine(clamped);
                setBudgetInput(String(clamped));
              }}
              className="w-14 bg-transparent text-right font-mono-num font-semibold text-ink outline-none"
            />
            <span className="font-mono-num text-accent">Div</span>
          </label>

          <button
            type="button"
            onClick={() => void loadAll()}
            className="nx-btn flex h-8 items-center gap-1.5 px-2.5 text-body"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {isFr ? 'Actualiser' : 'Refresh'}
          </button>

          {activeBuild && (
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => void handleShareAuditCard('copy')}
                title={
                  isFr
                    ? 'Copier une carte PNG d’Audit PoB2 prête à coller (Ctrl+V) sur Discord / Reddit'
                    : 'Copy a PoB2 Audit PNG card ready to paste (Ctrl+V) into Discord / Reddit'
                }
                className={`flex h-8 items-center gap-1.5 rounded-l-md border border-r-0 px-2.5 text-body font-medium transition-colors ${
                  cardStatus !== 'idle'
                    ? 'border-gain/45 bg-gain/16 text-gain-hi'
                    : 'border-accent/40 bg-accent/12 text-accent-hi hover:bg-accent/20'
                }`}
              >
                {cardStatus !== 'idle' ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Image className="h-3.5 w-3.5" />
                )}
                {cardStatus === 'copied'
                  ? isFr
                    ? 'Copiée'
                    : 'Copied'
                  : cardStatus === 'downloaded'
                    ? 'PNG ✓'
                    : isFr
                      ? 'Carte Audit'
                      : 'Audit Card'}
              </button>
              <button
                type="button"
                onClick={() => void handleShareAuditCard('download')}
                title={isFr ? 'Télécharger en PNG' : 'Download PNG'}
                aria-label={isFr ? 'Télécharger la carte PNG' : 'Download PNG card'}
                className="flex h-8 w-7 items-center justify-center rounded-r-md border border-accent/40 bg-inset text-accent transition-colors hover:bg-accent/16 hover:text-accent-hi"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {activeBuild && (
            <button
              type="button"
              disabled={exportingBuild}
              onClick={() => void handleExportNativeBuild()}
              title={
                isFr
                  ? 'Exporter ce build PoB2 au format officiel PoE2 (.build) dans BuildPlanner/'
                  : 'Export this PoB2 build as an official in-game PoE2 (.build) file in BuildPlanner/'
              }
              className={`flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-body font-medium transition-colors disabled:opacity-45 ${
                exportFeedback
                  ? 'border-gain/45 bg-gain/16 text-gain-hi'
                  : 'nx-btn'
              }`}
            >
              {exportingBuild ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-accent" />
              ) : exportFeedback ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <FileCode2 className="h-3.5 w-3.5 text-accent" />
              )}
              {exportingBuild
                ? isFr
                  ? 'Export…'
                  : 'Exporting…'
                : isFr
                  ? 'Exporter .build'
                  : 'Export .build'}
            </button>
          )}

          <button
            type="button"
            disabled={!activeBuild || !(info?.installed && info?.hasLua51) || auditing}
            onClick={() => void handleRunLiveAudit()}
            className="nx-btn-primary flex h-8 items-center gap-1.5 px-3 text-body"
          >
            <Activity className={`h-3.5 w-3.5 ${auditing ? 'animate-pulse' : ''}`} />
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

      {importOpen && (
        <form
          onSubmit={(e) => void handleImportBuild(e)}
          className="flex flex-wrap items-center gap-2 rounded-lg border border-accent/35 bg-surface px-4 py-2.5"
        >
          <Link2 className="h-3.5 w-3.5 shrink-0 text-accent" />
          <input
            type="text"
            value={importInput}
            onChange={(e) => setImportInput(e.target.value)}
            placeholder={
              isFr
                ? 'Colle un lien https://pobb.in/... ou un code d’export PoB2'
                : 'Paste a https://pobb.in/... link or PoB2 export code'
            }
            className="nx-input h-8 min-w-[260px] flex-1 px-2.5 font-mono-num text-body"
          />
          <input
            type="text"
            value={importName}
            onChange={(e) => setImportName(e.target.value)}
            maxLength={48}
            placeholder={isFr ? 'Nom (optionnel)' : 'Name (optional)'}
            className="nx-input h-8 w-40 px-2.5 text-body"
          />
          <button
            type="submit"
            disabled={importing || selectingPath !== null || !importInput.trim()}
            className="nx-btn-primary flex h-8 items-center gap-1.5 px-3 text-body disabled:opacity-45"
          >
            <RefreshCw className={`h-3 w-3 ${importing ? 'animate-spin' : 'hidden'}`} />
            {importing
              ? isFr
                ? 'Import…'
                : 'Importing…'
              : isFr
                ? 'Importer & Activer'
                : 'Import & Activate'}
          </button>
          <button
            type="button"
            onClick={() => setImportOpen(false)}
            className="px-1.5 text-body text-ink-3 hover:text-ink"
            aria-label={isFr ? 'Fermer' : 'Close'}
          >
            ✕
          </button>
        </form>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-warn/40 bg-warn/12 px-3.5 py-2 text-body text-warn-hi"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warn" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-body text-warn-hi/80 hover:text-ink"
            aria-label={isFr ? 'Fermer' : 'Dismiss'}
          >
            ✕
          </button>
        </div>
      )}

      {exportFeedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-gain/40 bg-gain/12 px-3.5 py-2 text-body text-gain-hi"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Check className="h-3.5 w-3.5 shrink-0" />
            <span>
              {isFr ? 'Exporté dans BuildPlanner/ :' : 'Exported to BuildPlanner/:'}{' '}
              <strong className="font-code text-ink">{exportFeedback.filename}</strong>
              {' · '}
              <span className="font-mono-num">
                {exportFeedback.passivesMapped} {isFr ? 'passifs' : 'passives'}
                {exportFeedback.passivesSkipped > 0
                  ? isFr
                    ? ` (${exportFeedback.passivesSkipped} ignorés)`
                    : ` (${exportFeedback.passivesSkipped} skipped)`
                  : ''}
                {' · '}
                {exportFeedback.skillsMapped} {isFr ? 'gemmes' : 'skills'}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              if (exportFeedbackTimerRef.current !== null) {
                window.clearTimeout(exportFeedbackTimerRef.current);
                exportFeedbackTimerRef.current = null;
              }
              setExportFeedback(null);
            }}
            className="text-body text-gain-hi/80 hover:text-ink"
            aria-label={isFr ? 'Fermer' : 'Dismiss'}
          >
            ✕
          </button>
        </div>
      )}

      {!activeBuild ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-line-strong bg-surface/70 px-6 py-12 text-center">
          <Shield className="h-8 w-8 text-accent/80" />
          <div className="max-w-md space-y-1">
            <h2 className="font-display text-title font-semibold text-ink">
              {isFr ? 'Connecte un build Path of Building 2' : 'Connect a Path of Building 2 build'}
            </h2>
            <p className="text-lead leading-relaxed text-ink-3">
              {isFr
                ? 'PoE2 Nexus lit tes builds XML en lecture seule et exécute le moteur officiel lua51.dll de PoB2 dans un processus isolé pour afficher les vrais deltas DPS / EHP / Résistances dans Ctrl+E.'
                : 'PoE2 Nexus reads your XML builds read-only and executes PoB2’s shipped lua51.dll in an isolated process to display real DPS / EHP / Resist deltas right inside Ctrl+E.'}
            </p>
            {info?.buildsDir && (
              <p className="font-mono-num text-small text-ink-3">
                {isFr ? 'Dossier scanné' : 'Scanned folder'}: {info.buildsDir}
              </p>
            )}
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="nx-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-body"
              >
                <Link2 className="h-3.5 w-3.5" />
                {isFr ? 'Importer via pobb.in ou code PoB2' : 'Import from pobb.in or PoB2 code'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Active Build Snapshot + Local Changes Diff */}
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
            <div className="rounded-lg border border-line bg-surface p-4 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-heading font-semibold text-ink">
                    {activeBuild.name}
                  </h2>
                  <span className="rounded-md border border-line bg-inset px-2 py-0.5 font-mono-num text-small text-ink-2">
                    Lv {activeBuild.level} · {activeBuild.ascendancy || activeBuild.className}
                  </span>
                  <span className="flex items-center gap-1 rounded-md border border-accent/35 bg-accent/12 px-2 py-0.5 font-mono-num text-small font-medium text-accent-hi">
                    <Swords className="h-3 w-3" />
                    Weapon Set {weaponSetLabel}
                  </span>
                  {liveAudit?.ok && (
                    <span className="rounded-md border border-gain/35 bg-gain/14 px-2 py-0.5 font-mono-num text-small text-gain-hi">
                      {isFr ? 'Calcul Live PoB2' : 'Live PoB2 Calc'}
                    </span>
                  )}
                </div>
                {weakestSlot && (() => {
                  const q = weightedQueriesBySlot.get(weakestSlot.slot);
                  if (!q) return null;
                  const topLabel = q.topWeights
                    .slice(0, 3)
                    .map((w) => (isFr ? w.labelFr : w.labelEn))
                    .join(', ');
                  return (
                    <button
                      type="button"
                      title={
                        isFr
                          ? `Trade2 Weighted Sum (${q.usedLiveWeights ? 'Live PoB2' : 'Est.'}) · Top : ${topLabel} · ≤ ${budgetDivine} Div`
                          : `Trade2 Weighted Sum (${q.usedLiveWeights ? 'Live PoB2' : 'Est.'}) · Top: ${topLabel} · ≤ ${budgetDivine} Div`
                      }
                      onClick={() =>
                        void openPoeUrl(q.tradeSearchUrl).catch((err) => setError(String(err)))
                      }
                      className="nx-btn-primary flex items-center gap-1.5 px-2.5 py-1 text-body"
                    >
                      <span>
                        {isFr
                          ? `Améliorer ${weakestSlot.slot} (Weighted)`
                          : `Upgrade ${weakestSlot.slot} (Weighted)`}
                      </span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  );
                })()}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                <div className="rounded-md border border-line bg-inset px-3 py-2">
                  <div className="text-small text-ink-3">EHP</div>
                  <div className="font-mono-num text-title font-semibold text-ink">
                    {Math.round(safeFinite(effectiveStats.TotalEHP)).toLocaleString(numLocale)}
                  </div>
                </div>
                <div className="rounded-md border border-line bg-inset px-3 py-2">
                  <div className="text-small text-ink-3">{isFr ? 'Vie' : 'Life'}</div>
                  <div className="font-mono-num text-title font-semibold text-loss-hi">
                    {Math.round(safeFinite(effectiveStats.Life)).toLocaleString(numLocale)}
                  </div>
                </div>
                <div className="rounded-md border border-line bg-inset px-3 py-2">
                  <div className="text-small text-ink-3">ES</div>
                  <div className="font-mono-num text-title font-semibold text-info-hi">
                    {Math.round(safeFinite(effectiveStats.EnergyShield)).toLocaleString(numLocale)}
                  </div>
                </div>
                <div className="rounded-md border border-line bg-inset px-3 py-2">
                  <div className="text-small text-ink-3">Fire</div>
                  <div className={`font-mono-num text-title font-semibold ${resistColor(fireRes)}`}>
                    {Math.round(fireRes)}%
                  </div>
                </div>
                <div className="rounded-md border border-line bg-inset px-3 py-2">
                  <div className="text-small text-ink-3">Cold</div>
                  <div className={`font-mono-num text-title font-semibold ${resistColor(coldRes)}`}>
                    {Math.round(coldRes)}%
                  </div>
                </div>
                <div className="rounded-md border border-line bg-inset px-3 py-2">
                  <div className="text-small text-ink-3">Light / Chaos</div>
                  <div className="font-mono-num text-lead font-semibold">
                    <span className={resistColor(lightRes)}>{Math.round(lightRes)}%</span>
                    <span className="text-ink-3"> / </span>
                    <span className={resistColor(chaosRes, 35)}>{Math.round(chaosRes)}%</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Local changes diff tracker */}
            <div className="flex flex-col justify-between rounded-lg border border-line bg-surface p-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-display text-lead font-semibold text-ink">
                    <History className="h-3.5 w-3.5 text-accent" />
                    {isFr
                      ? `Modifs locales (${localChanges.length})`
                      : `Local changes (${localChanges.length})`}
                  </div>
                  {localChanges.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleUndo()}
                      className="flex items-center gap-1 rounded-md border border-loss/40 bg-loss/14 px-2 py-0.5 text-small text-loss-hi hover:bg-loss/22"
                    >
                      <Undo2 className="h-2.5 w-2.5" />
                      {isFr ? 'Tout annuler' : 'Undo all'}
                    </button>
                  )}
                </div>

                {localChanges.length === 0 ? (
                  <p className="text-body leading-relaxed text-ink-3">
                    {isFr
                      ? 'Clique sur « Équiper » dans le popup Ctrl+E pour simuler un upgrade localement sans jamais modifier ton XML PoB2.'
                      : 'Click "Equip" in the Ctrl+E popup to track upgrades locally in SQLite without ever touching your PoB2 XML.'}
                  </p>
                ) : (
                  <div className="max-h-24 space-y-1 overflow-y-auto pr-1">
                    {localChanges.map((ch) => (
                      <div
                        key={ch.id}
                        className="flex items-center justify-between rounded-md border border-accent/25 bg-inset px-2.5 py-1 text-body"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-mono-num text-accent">{ch.slot}:</span>{' '}
                          <span className="text-ink">{ch.itemName}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleUndo(ch.slot)}
                          title={isFr ? 'Annuler ce slot' : 'Revert this slot'}
                          aria-label={isFr ? 'Annuler ce slot' : 'Revert slot'}
                          className="ml-2 shrink-0 rounded p-0.5 text-ink-3 hover:bg-veil-strong hover:text-loss-hi"
                        >
                          <Undo2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="mt-2 font-mono-num text-small text-ink-3">
                {isFr ? 'XML source intact · lecture seule' : 'Source XML untouched · read-only'}
              </div>
            </div>
          </div>

          {/* Build Progression Snapshots & Dual-Series Sparkline */}
          <BuildProgressCard
            snapshots={progressSnapshots}
            numLocale={numLocale}
            isFr={isFr}
            onCaptureManual={handleCaptureManualSnapshot}
            onRemoveSnapshot={(snapId) => {
              if (!activeBuild?.path) return;
              setProgressSnapshots(removeBuildProgressSnapshot(activeBuild.path, snapId));
            }}
            onClearSnapshots={() => {
              if (!activeBuild?.path) return;
              setProgressSnapshots(clearBuildProgressSnapshots(activeBuild.path));
            }}
          />

          {/* PoB2 Stat Weights -> Trade2 Weighted Sum */}
          <section className="rounded-lg border border-line bg-surface px-4 py-3">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Scale className="h-3.5 w-3.5 text-accent" />
                <h3 className="font-display text-lead font-semibold text-ink">
                  {isFr
                    ? 'Poids PoB2 → Trade2 Weighted Sum'
                    : 'PoB2 Stat Weights → Trade2 Weighted Sum'}
                </h3>
                {effectiveWeights.source === 'pob2_headless' ? (
                  <span className="rounded-md border border-gain/35 bg-gain/14 px-2 py-0.5 font-mono-num text-small text-gain-hi">
                    Live PoB2
                    {effectiveWeights.probeSlot ? ` · ${effectiveWeights.probeSlot}` : ''}
                  </span>
                ) : (
                  <span className="rounded-md border border-line bg-inset px-2 py-0.5 font-mono-num text-small text-ink-3">
                    {isFr
                      ? 'Estimation XML — lance « Audit Live PoB2 » pour les vrais %'
                      : 'XML estimate — run "Live PoB2 Audit" for exact %'}
                  </span>
                )}
              </div>

              <div className="nx-segment">
                {(
                  [
                    ['balanced', isFr ? 'Équilibré' : 'Balanced'],
                    ['dps', 'DPS'],
                    ['ehp', 'Tank / EHP'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setWeightFocus(key)}
                    className={`nx-segment-btn px-2.5 py-0.5 text-small ${
                      weightFocus === key ? 'nx-segment-btn-active' : ''
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {topBuildWeights.length > 0 && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {topBuildWeights.map((w) => (
                  <div
                    key={w.key}
                    className="flex flex-col justify-between rounded-md border border-line bg-inset px-2.5 py-1.5"
                  >
                    <div className="flex items-center justify-between gap-1 text-small">
                      <span className="truncate font-medium text-ink">
                        {isFr ? w.labelFr : w.labelEn}
                      </span>
                      <span className="shrink-0 font-mono-num text-micro text-ink-3">
                        {formatWeightSample(w.key, w.unit)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 font-mono-num text-small">
                      {w.dpsPctPerSample >= 0.1 && (
                        <span className="font-semibold text-accent-hi">
                          +{w.dpsPctPerSample.toFixed(1)}% DPS
                        </span>
                      )}
                      {w.ehpPctPerSample >= 0.1 && (
                        <span className="font-semibold text-gain-hi">
                          +{w.ehpPctPerSample.toFixed(1)}% EHP
                        </span>
                      )}
                      {w.dpsPctPerSample < 0.1 && w.ehpPctPerSample < 0.1 && (
                        <span className="text-ink-3">w {w.weightPerUnit}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* PoB2-Scored Trade2 Upgrade Sniper (Cross-build pin manager + background monitor) */}
          {sniperPins.length > 0 && (
            <section className="rounded-lg border border-accent/28 bg-surface p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Crosshair className="h-4 w-4 text-accent" />
                  <h3 className="font-display text-title font-semibold text-ink">
                    {isFr
                      ? `Upgrade Sniper Trade2 scoré PoB2 (${sniperPins.length}/${MAX_SNIPER_PINS})`
                      : `PoB2-scored Trade2 Upgrade Sniper (${sniperPins.length}/${MAX_SNIPER_PINS})`}
                  </h3>
                  <span className="rounded border border-line bg-inset px-2 py-0.5 font-mono-num text-small text-ink-3">
                    {isFr
                      ? 'Auto-scan tant que PoE2 est ouvert, même fenêtre masquée'
                      : 'Auto-scans while PoE2 is running, even with this window hidden'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-micro">
                  <span
                    className="flex items-center gap-1 text-ink-3"
                    title={
                      isFr
                        ? 'Notifier (toast + son) uniquement si un upgrade dépasse ces seuils'
                        : 'Fire toast + sound alerts only when an upgrade meets these thresholds'
                    }
                  >
                    <Bell className="h-3 w-3 text-accent" />
                    {isFr ? 'Alerte :' : 'Alert:'}
                  </span>
                  <label className="flex items-center gap-1 rounded border border-line bg-inset px-1.5 py-0.5 text-ink-2">
                    <span className="text-gain-hi">DPS ≥</span>
                    <input
                      type="number"
                      min={0}
                      max={200}
                      step={0.5}
                      value={alertConfig.minDpsGainPct}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          setAlertConfig(saveSniperAlertConfig({ minDpsGainPct: v }));
                        }
                      }}
                      className="nx-no-spin w-9 bg-transparent text-right text-ink focus:outline-none"
                    />
                    <span className="text-ink-3">%</span>
                  </label>
                  <label className="flex items-center gap-1 rounded border border-line bg-inset px-1.5 py-0.5 text-ink-2">
                    <span className="text-info-hi">EHP ≥</span>
                    <input
                      type="number"
                      min={0}
                      max={200}
                      step={0.5}
                      value={alertConfig.minEhpGainPct}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          setAlertConfig(saveSniperAlertConfig({ minEhpGainPct: v }));
                        }
                      }}
                      className="nx-no-spin w-9 bg-transparent text-right text-ink focus:outline-none"
                    />
                    <span className="text-ink-3">%</span>
                  </label>
                  <label
                    className="flex items-center gap-1 rounded border border-line bg-inset px-1.5 py-0.5 text-ink-2"
                    title={
                      isFr
                        ? 'Prix max alerte en Divine (0 = budget du pin)'
                        : 'Max alert price in Divine (0 = follow pin budget)'
                    }
                  >
                    <span className="text-accent">≤</span>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      step={0.5}
                      value={alertConfig.maxPriceDivine}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          setAlertConfig(saveSniperAlertConfig({ maxPriceDivine: v }));
                        }
                      }}
                      className="nx-no-spin w-9 bg-transparent text-right text-ink focus:outline-none"
                    />
                    <span className="text-ink-3">D</span>
                  </label>
                  <button
                    type="button"
                    aria-pressed={alertConfig.soundEnabled}
                    onClick={() =>
                      setAlertConfig(
                        saveSniperAlertConfig({ soundEnabled: !alertConfig.soundEnabled })
                      )
                    }
                    title={
                      alertConfig.soundEnabled
                        ? isFr
                          ? 'Son d’alerte Sniper activé'
                          : 'Sniper alert sound enabled'
                        : isFr
                          ? 'Son d’alerte Sniper coupé'
                          : 'Sniper alert sound muted'
                    }
                    className={`flex items-center gap-1 rounded border px-1.5 py-0.5 transition-colors ${
                      alertConfig.soundEnabled
                        ? 'border-gain/40 bg-gain/12 text-gain-hi'
                        : 'border-line bg-inset text-ink-3 hover:text-ink'
                    }`}
                  >
                    {alertConfig.soundEnabled ? (
                      <Volume2 className="h-3 w-3" />
                    ) : (
                      <VolumeX className="h-3 w-3" />
                    )}
                    <span>{isFr ? 'Son' : 'Sound'}</span>
                  </button>
                  {otherBuildSniperPins.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAllBuildPins((v) => !v)}
                      className={`rounded-md border px-2.5 py-1 text-small font-medium transition-colors ${
                        showAllBuildPins
                          ? 'border-accent/55 bg-accent/16 text-accent-hi'
                          : 'border-line-strong bg-inset text-ink-2 hover:text-ink'
                      }`}
                    >
                      {showAllBuildPins
                        ? isFr
                          ? 'Build actif seul'
                          : 'Active build only'
                        : isFr
                          ? `+${otherBuildSniperPins.length} autre(s) build(s)`
                          : `+${otherBuildSniperPins.length} on other build(s)`}
                    </button>
                  )}
                </div>
              </div>

              {displayedSniperPins.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-line bg-inset px-3 py-2.5 text-body text-ink-3">
                  <span>
                    {isFr
                      ? `Aucun slot épinglé sur ce build, mais ${otherBuildSniperPins.length}/${MAX_SNIPER_PINS} slot(s) sont épinglés sur d'autres builds.`
                      : `No slots pinned for this build, while ${otherBuildSniperPins.length}/${MAX_SNIPER_PINS} slot(s) are pinned on other builds.`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAllBuildPins(true)}
                    className="nx-btn px-2.5 py-1 text-small"
                  >
                    {isFr ? 'Gérer tous les pins' : 'Manage all pins'}
                  </button>
                </div>
              ) : (
              <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-3">
                {displayedSniperPins.map((pin) => {
                  const isScanning = scanningPinId === pin.id;
                  const isOtherBuild = Boolean(pin.buildPath) && pin.buildPath !== activeBuild?.path;
                  return (
                    <div
                      key={pin.id}
                      className={`flex flex-col justify-between gap-2 rounded-lg border bg-inset p-3 ${
                        isOtherBuild
                          ? 'border-line opacity-85'
                          : 'border-line'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="truncate font-semibold text-ink">{pin.slot}</span>
                          {isOtherBuild && (
                            <span
                              title={pin.buildPath}
                              className="max-w-[100px] truncate rounded border border-info/35 bg-info/12 px-1.5 py-0.5 text-micro text-info-hi"
                            >
                              {buildLabelForPath(pin.buildPath)}
                            </span>
                          )}
                          <span className="rounded border border-accent/35 bg-accent/12 px-1.5 py-0.5 font-mono-num text-micro text-accent-hi">
                            ≤{pin.budgetDivine}D
                          </span>
                          <span className="rounded border border-line px-1.5 py-0.5 font-mono-num text-micro text-ink-3">
                            {pin.focus}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {!isOtherBuild && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleTogglePinAuto(pin.id)}
                                title={
                                  isFr
                                    ? 'Scan auto toutes les 5 min tant que PoE2 est ouvert, même fenêtre masquée'
                                    : 'Auto scan every 5 min while PoE2 is running, even with this window hidden'
                                }
                                className={`rounded border px-1.5 py-0.5 font-mono-num text-micro transition-colors ${
                                  pin.autoScanEnabled
                                    ? 'border-gain/45 bg-gain/15 text-gain-hi'
                                    : 'border-line text-ink-3 hover:text-ink'
                                }`}
                              >
                                {pin.autoScanEnabled ? 'Auto 5m' : 'Auto'}
                              </button>
                              <button
                                type="button"
                                disabled={scanningPinId !== null}
                                onClick={() => void scanSniperPin(pin, true)}
                                className="nx-btn-primary flex items-center gap-1 px-2 py-0.5 text-small disabled:opacity-45"
                              >
                                <RefreshCw className={`h-2.5 w-2.5 ${isScanning ? 'animate-spin' : ''}`} />
                                {isScanning ? 'Scan…' : 'Scan'}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemovePin(pin.id)}
                            aria-label={isFr ? 'Retirer du Sniper' : 'Unpin Sniper slot'}
                            className="rounded p-1 text-ink-3 hover:text-loss-hi"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {pin.candidates.length === 0 ? (
                        <div className="rounded border border-dashed border-line px-2.5 py-3 text-center text-small text-ink-3">
                          {pin.lastScannedAt
                            ? isFr
                              ? `Aucun candidat scoré (${pin.lastTotalMatches ?? 0} annonces). Essaie d’ajuster le budget.`
                              : `No scored candidates (${pin.lastTotalMatches ?? 0} matches). Try adjusting budget.`
                            : isFr
                              ? 'Clique sur « Scan » pour évaluer les 3 meilleurs items Trade2 dans PoB2.'
                              : 'Click "Scan" to score the top 3 Trade2 listings in PoB2.'}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {pin.candidates.map((cand) => {
                            const wKey = `${pin.id}:${cand.id}`;
                            const isUpgrade = cand.verdict === 'upgrade';
                            return (
                              <div
                                key={cand.id}
                                className="rounded-md border border-line bg-surface px-2.5 py-1.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-body font-medium text-ink">
                                    {cand.itemName}
                                  </span>
                                  <span className="shrink-0 font-mono-num text-small font-semibold text-accent-hi">
                                    {cand.priceAmount} {cand.priceCurrency}
                                  </span>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5 font-mono-num text-small">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {Math.abs(cand.dpsDeltaPct) >= 0.1 && (
                                      <span
                                        className={
                                          cand.dpsDeltaPct > 0
                                            ? 'font-semibold text-gain-hi'
                                            : 'text-loss-hi'
                                        }
                                      >
                                        {cand.dpsDeltaPct > 0 ? '+' : ''}
                                        {cand.dpsDeltaPct}% DPS
                                      </span>
                                    )}
                                    {Math.abs(cand.ehpDeltaPct) >= 0.1 && (
                                      <span
                                        className={
                                          cand.ehpDeltaPct > 0
                                            ? 'font-semibold text-info-hi'
                                            : 'text-loss-hi'
                                        }
                                      >
                                        {cand.ehpDeltaPct > 0 ? '+' : ''}
                                        {cand.ehpDeltaPct}% EHP
                                      </span>
                                    )}
                                    {Math.abs(cand.dpsDeltaPct) < 0.1 &&
                                      Math.abs(cand.ehpDeltaPct) < 0.1 && (
                                        <span className={isUpgrade ? 'text-gain-hi' : 'text-ink-3'}>
                                          {cand.score > 0 ? '+' : ''}
                                          {cand.score} pts
                                        </span>
                                      )}
                                    {cand.gainPerDiv > 0 && (
                                      <span className="text-ink-3">
                                        ({cand.gainPerDiv}/D)
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1">
                                    {!isOtherBuild && cand.rawItemText && (
                                      <button
                                        type="button"
                                        disabled={equippingCandKey === wKey}
                                        onClick={() => void handleTestSniperCandidate(pin, cand, wKey)}
                                        title={
                                          isFr
                                            ? 'Équiper en local dans PoB2 (sandbox, annulable en 1 clic)'
                                            : 'Test locally in PoB2 (sandboxed, 1-click undo)'
                                        }
                                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-micro transition-colors disabled:opacity-45 ${
                                          equippedCandKey === wKey
                                            ? 'border-gain/45 bg-gain/16 text-gain-hi'
                                            : 'border-info/35 bg-info/10 text-info-hi hover:border-info/60'
                                        }`}
                                      >
                                        {equippedCandKey === wKey ? (
                                          <>
                                            <Check className="h-2.5 w-2.5" />
                                            {isFr ? 'Équipé' : 'Equipped'}
                                          </>
                                        ) : (
                                          <>
                                            <Cpu className="h-2.5 w-2.5" />
                                            {isFr ? 'Tester PoB2' : 'Test PoB2'}
                                          </>
                                        )}
                                      </button>
                                    )}
                                    {cand.whisper && (
                                      <button
                                        type="button"
                                        onClick={() => handleCopySniperWhisper(wKey, cand.whisper!)}
                                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-micro transition-colors ${
                                          copiedWhisperId === wKey
                                            ? 'border-gain/45 bg-gain/16 text-gain-hi'
                                            : 'border-line text-ink-2 hover:border-accent/50 hover:text-ink'
                                        }`}
                                      >
                                        {copiedWhisperId === wKey ? (
                                          <>
                                            <Check className="h-2.5 w-2.5" />
                                            {isFr ? 'Copié' : 'Copied'}
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="h-2.5 w-2.5" />
                                            Whisper
                                          </>
                                        )}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex items-center justify-between font-mono-num text-micro text-ink-3">
                        <span>
                          {pin.lastScannedAt
                            ? `${isFr ? 'Scanné' : 'Scanned'} ${new Date(pin.lastScannedAt).toLocaleTimeString(numLocale)}`
                            : pin.league}
                        </span>
                        {pin.tradeUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              void openPoeUrl(pin.tradeUrl!).catch((err) => setError(String(err)))
                            }
                            className="inline-flex items-center gap-0.5 text-accent hover:text-accent-hi"
                          >
                            Trade2 <ArrowUpRight className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              )}
            </section>
          )}

          {/* Buy Now vs Wait Upgrade Advisor */}
          <section className="rounded-lg border border-line bg-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display text-title font-semibold text-ink">
                <Clock className="h-4 w-4 text-accent" />
                {isFr
                  ? 'Conseiller « Acheter ou attendre » (+5 niveaux)'
                  : '"Buy now vs wait" upgrade advisor (+5 levels)'}
              </div>
              {alvaOverview?.coreRates &&
                Number.isFinite(alvaOverview.coreRates.exaltedPerDivine) &&
                Number.isFinite(alvaOverview.coreRates.chaosPerDivine) && (
                  <div className="font-mono-num text-body text-ink-3">
                    {budgetDivine} Div ≈{' '}
                    {Math.round(safeFinite(budgetDivine * alvaOverview.coreRates.exaltedPerDivine))}{' '}
                    Ex ·{' '}
                    {Math.round(safeFinite(budgetDivine * alvaOverview.coreRates.chaosPerDivine))}{' '}
                    Chaos
                  </div>
                )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
              {adviceList.map((adv) => (
                <div
                  key={adv.slot}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-line bg-inset p-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{adv.slot}</span>
                      <span
                        className={`rounded border px-2 py-0.5 font-mono-num text-small font-semibold ${
                          adv.verdict === 'buy_now'
                            ? 'border-gain/40 bg-gain/14 text-gain-hi'
                            : 'border-warn/40 bg-warn/14 text-warn-hi'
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
                    <p className="text-body leading-snug text-ink-3">
                      {isFr ? adv.reasonFr : adv.reasonEn}
                    </p>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {adv.priorityStats.map((stat) => (
                        <span
                          key={stat}
                          className="rounded border border-line bg-veil px-1.5 py-0.5 font-mono-num text-small text-ink-2"
                        >
                          {stat}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-line pt-2">
                    <span className="font-mono-num text-small text-ink-3">
                      {adv.currentRating.scorePct}% →{' '}
                      <span className="text-accent-hi">+{adv.estimatedScoreGain} pts</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(() => {
                        const isPinned = visibleSniperPins.some((p) => p.slot === adv.slot);
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              handleTogglePinSlot(
                                adv.slot,
                                adv.currentRating.trade2Category,
                                adv.currentRating.baseType
                              )
                            }
                            title={
                              isPinned
                                ? isFr
                                  ? 'Retirer ce slot du Sniper Trade2'
                                  : 'Unpin slot from Trade2 Sniper'
                                : isFr
                                  ? 'Épingler dans l’Upgrade Sniper scoré PoB2'
                                  : 'Pin to PoB2-scored Upgrade Sniper'
                            }
                            className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-small transition-colors ${
                              isPinned
                                ? 'border-accent/55 bg-accent/16 text-accent-hi'
                                : 'border-line text-ink-3 hover:border-accent/45 hover:text-ink'
                            }`}
                          >
                            <Crosshair className="h-3 w-3" />
                            {isPinned ? (isFr ? 'Épinglé' : 'Pinned') : 'Sniper'}
                          </button>
                        );
                      })()}
                      <button
                        type="button"
                        title={
                          adv.usedWeightedSum
                            ? isFr
                              ? `Recherche Trade2 Weighted Sum (${adv.usedLiveWeights ? 'Live PoB2' : 'Est.'}) triée par impact réel`
                              : `Trade2 Weighted Sum search (${adv.usedLiveWeights ? 'Live PoB2' : 'Est.'}) sorted by real build impact`
                            : undefined
                        }
                        onClick={() =>
                          void openPoeUrl(adv.tradeSearchUrl).catch((err) => setError(String(err)))
                        }
                        className="nx-btn flex items-center gap-1 px-2 py-0.5 text-small"
                      >
                        {adv.usedWeightedSum ? 'Weighted' : 'Trade2'}
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Level-Aware Gear Ratings Table */}
          <section className="rounded-lg border border-line bg-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-title font-semibold text-ink">
                {isFr
                  ? `Notation de l’équipement (Lv ${activeBuild.level})`
                  : `Level-aware gear ratings (Lv ${activeBuild.level})`}
              </h3>
              <span className="font-mono-num text-small text-ink-3">
                {isFr
                  ? 'Cible progressive : 4 mods ≤ Lv40 → 6 mods ≥ Lv80'
                  : 'Progressive target: 4 mods ≤ Lv40 → 6 mods ≥ Lv80'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-body">
                <thead className="border-b border-line text-small text-ink-3">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Slot</th>
                    <th className="py-2 pr-3 font-medium">{isFr ? 'Objet' : 'Item'}</th>
                    <th className="py-2 pr-3 font-medium">{isFr ? 'Note' : 'Rating'}</th>
                    <th className="py-2 pr-3 font-medium">{isFr ? 'Mods utiles' : 'Good mods'}</th>
                    <th className="py-2 pr-3 font-medium">
                      {isFr ? 'Impact retrait (Live)' : 'Remove impact'}
                    </th>
                    <th className="py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {ratings.map((r) => {
                    const without = liveAudit?.withoutSlot?.[r.slot];
                    const ehpLoss =
                      without &&
                      liveAudit?.stats?.TotalEHP !== undefined &&
                      without.TotalEHP !== undefined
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
                          className="cursor-pointer hover:bg-veil"
                          onClick={() => setExpandedSlot(isOpen ? null : r.slot)}
                        >
                          <td className="py-2.5 pr-3 font-mono-num font-medium text-ink">
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedSlot(isOpen ? null : r.slot);
                              }}
                              className="inline-flex items-center gap-1.5 text-left hover:text-accent-hi focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                            >
                              <span>{r.slot}</span>
                            </button>
                            {isLocalOverride && (
                              <span className="ml-1.5 rounded bg-accent/18 px-1.5 py-0.5 text-micro text-accent-hi">
                                Local
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3">
                            <div className="font-medium text-ink">{r.itemName}</div>
                            <div className="text-small text-ink-3">{r.baseType}</div>
                          </td>
                          <td className="py-2.5 pr-3">
                            <span
                              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono-num text-small font-semibold ${tierBadgeClass(
                                r.tier
                              )}`}
                            >
                              {isFr ? r.tierFr : r.tier} · {r.scorePct}%
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 font-mono-num text-ink-2">
                            {r.effectiveGoodMods.toFixed(1)} / {r.targetGoodMods}
                            {r.unmeasuredCount > 0 && (
                              <span className="ml-1 text-small text-warn-hi">
                                ({r.unmeasuredCount}?)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 font-mono-num text-body">
                            {ehpLoss !== null ? (
                              <span className={ehpLoss < -50 ? 'text-loss-hi' : 'text-ink-3'}>
                                {formatSigned(ehpLoss, ' EHP')}
                                {lifeLoss !== null && Math.round(lifeLoss) !== 0
                                  ? ` · ${formatSigned(lifeLoss, ' HP')}`
                                  : ''}
                              </span>
                            ) : (
                              <span className="text-ink-3">—</span>
                            )}
                          </td>
                          <td className="py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                            {r.skipReason ? (
                              <span className="text-small text-ink-3">
                                {isFr ? 'Situationnel' : 'Situational'}
                              </span>
                            ) : (() => {
                              const q = weightedQueriesBySlot.get(r.slot);
                              if (!q) return null;
                              const topLabel = q.topWeights
                                .slice(0, 3)
                                .map((w) => (isFr ? w.labelFr : w.labelEn))
                                .join(', ');
                              return (
                                <button
                                  type="button"
                                  title={`Trade2 Weighted Sum (${q.usedLiveWeights ? 'Live PoB2' : 'Est.'}) · ${topLabel}`}
                                  onClick={() =>
                                    void openPoeUrl(q.tradeSearchUrl).catch((err) =>
                                      setError(String(err))
                                    )
                                  }
                                  className="nx-btn inline-flex items-center gap-1 px-2.5 py-1 text-small"
                                >
                                  Weighted
                                  <ExternalLink className="h-3 w-3" />
                                </button>
                              );
                            })()}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-inset">
                            <td colSpan={6} className="px-4 py-3">
                              {r.skipReason ? (
                                <p className="text-body text-ink-3">{r.skipReason}</p>
                              ) : (
                                <div className="space-y-2">
                                  {r.missingNotes.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                      {r.missingNotes.map((n, i) => (
                                        <span
                                          key={i}
                                          className="rounded border border-warn/35 bg-warn/12 px-2 py-0.5 text-small text-warn-hi"
                                        >
                                          {n}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                    {r.modBreakdown.map((m, i) => (
                                      <div
                                        key={i}
                                        className="flex items-center justify-between gap-2 rounded-md border border-line bg-surface px-2.5 py-1.5 text-body"
                                      >
                                        <span className="text-ink-2">{m.line}</span>
                                        <span
                                          className={`shrink-0 font-mono-num text-small ${
                                            m.measurable ? 'text-ink' : 'text-warn-hi'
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
