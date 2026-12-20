import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SUPPORTED_TRADE2_LOCALES,
  buildUpgradeAdvice,
  buildWeightedSlotUpgradeQuery,
  compareClipboardItemDeterministic,
  computeSniperGainPerDivine,
  enrichPob2Comparison,
  mergeEffectiveBuildWeights,
  parsePoe2ClipboardItem,
  rankBuildStatWeights,
  rateBuildGear,
  synthesizePob2ItemTextFromTrade2Listing,
  type AlvaOverviewPayload,
  type GearRatingTier,
  type LocalEquipChange,
  type Locale,
  type Pob2BuildDetail,
  type Pob2BuildStatWeights,
  type Pob2BuildSummary,
  type Pob2StatSnapshot,
  type Pob2WeightFocus,
  type Trade2Locale,
} from '@poe2-nexus/shared';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Check,
  Clock,
  Copy,
  Crosshair,
  Download,
  ExternalLink,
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
  Zap,
} from 'lucide-react';
import {
  copyCardPngToClipboard,
  downloadCardPng,
  renderBuildAuditShareCard,
} from '../../lib/shareCards';
import {
  MAX_SNIPER_PINS,
  loadSniperPins,
  saveSniperPins,
  subscribeSniperPins,
  type SniperScoredCandidate,
  type UpgradeSniperPin,
} from '../../lib/sniperStore';
import {
  auditPob2BuildItems,
  compareItemWithPob2,
  copyClipboardText,
  detectPob2Info,
  fetchAlvaOverview,
  getActivePob2Build,
  importPob2Build,
  listPob2Builds,
  loadSettings,
  openPoeUrl,
  pushAlertNotification,
  queryTrade2PriceCheck,
  setActivePob2Build,
  subscribeTauriEvent,
  undoLocalPob2Changes,
  type Pob2InstallInfoPayload,
} from '../../lib/bridge';

interface Pob2AuditPanelProps {
  locale: Locale;
  isOverlay?: boolean;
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
      return 'border-[#4eae80]/40 bg-[#4eae80]/14 text-[#7fd1a8]';
    case 'Good':
      return 'border-[#6b9bc3]/40 bg-[#6b9bc3]/14 text-[#9bc4e6]';
    case 'OK':
      return 'border-[#d69a47]/40 bg-[#d69a47]/14 text-[#ecc280]';
    case 'Weak':
      return 'border-[#d97b38]/45 bg-[#d97b38]/14 text-[#f0b484]';
    case 'Very weak':
      return 'border-[#d85c5c]/45 bg-[#d85c5c]/16 text-[#f0a5a5]';
  }
}

function resistColor(val: number, cap = 75): string {
  if (val >= cap) return 'text-[#7fd1a8]';
  if (val >= cap - 20) return 'text-[#ecc280]';
  return 'text-[#f0a5a5]';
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
  isOverlay = false,
}) => {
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
  const [scanningPinId, setScanningPinId] = useState<string | null>(null);
  const [copiedWhisperId, setCopiedWhisperId] = useState<string | null>(null);
  const [toastsEnabled, setToastsEnabled] = useState(true);
  const cardTimerRef = useRef<number | null>(null);
  const whisperTimerRef = useRef<number | null>(null);
  const sniperBusyRef = useRef(false);
  const sniperSeqRef = useRef(0);
  const sniperPinsRef = useRef(sniperPins);
  sniperPinsRef.current = sniperPins;

  // Separate sequence refs per async action so concurrent events never strand busy states!
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const selectSeqRef = useRef(0);
  const importSeqRef = useRef(0);
  const buildsListSeqRef = useRef(0);
  const auditSeqRef = useRef(0);
  const undoSeqRef = useRef(0);
  const externalSyncSeqRef = useRef(0);
  const activeBuildPathRef = useRef<string | null>(null);
  activeBuildPathRef.current = activeBuild?.path ?? null;
  const preferredExtraLocaleRef = useRef<Trade2Locale | null>(null);
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const relevantSettingsKeyRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    const unsubSniper = subscribeSniperPins(setSniperPins);
    return () => {
      mountedRef.current = false;
      unsubSniper();
      if (cardTimerRef.current !== null) window.clearTimeout(cardTimerRef.current);
      if (whisperTimerRef.current !== null) window.clearTimeout(whisperTimerRef.current);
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
    register<{
      pob2InstallDir?: string;
      pob2BuildsPath?: string;
      defaultAlvaLeague?: string;
      workerUrl?: string;
      upgradeBudgetDivine?: number;
      tradeStatsLocales?: string[];
      toastsEnabled?: boolean;
    }>('nexus://settings-updated', (s) => {
      if (disposed || !s) return;
      if (typeof s.toastsEnabled === 'boolean') {
        setToastsEnabled(s.toastsEnabled);
      }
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
    setAuditing(false);
    setSelectingPath(buildPath);
    setError(null);
    setLiveAudit(null);
    setStatWeights(null);
    try {
      const res = await setActivePob2Build(buildPath);
      if (!mountedRef.current || seq !== selectSeqRef.current) return;
      setActiveBuild(res.build);
      setLocalChanges(res.localChanges || []);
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
    setAuditing(false);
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

  const visibleSniperPins = useMemo(
    () => sniperPins.filter((p) => !p.buildPath || p.buildPath === activeBuild?.path),
    [sniperPins, activeBuild?.path]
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

  const scanSniperPin = useCallback(
    async (pin: UpgradeSniperPin, isManual: boolean) => {
      if (!activeBuild || sniperBusyRef.current) return;
      sniperBusyRef.current = true;
      const scanSeq = ++sniperSeqRef.current;
      const targetBuildPath = activeBuild.path;
      const scanLeague = isManual ? league : pin.league;
      const scanBudget = isManual ? budgetDivine : pin.budgetDivine;
      const scanFocus = isManual ? weightFocus : pin.focus;
      setScanningPinId(pin.id);
      if (isManual) setError(null);
      try {
        // Always query EN Trade2 host for Sniper so GGG /fetch returns English mods PoB2 evaluates natively
        const weighted = buildWeightedSlotUpgradeQuery(
          {
            slot: pin.slot,
            trade2Category: pin.trade2Category,
            baseType: pin.baseType,
          },
          effectiveStats,
          activeBuild.level,
          scanLeague,
          scanBudget,
          effectiveWeights,
          scanFocus,
          'en',
          effectiveItems
        );
        const res = await queryTrade2PriceCheck(scanLeague, weighted.tradeQuery, {
          reqId: `sniper-${pin.id}-${Date.now()}`,
          forceRefresh: isManual,
          searchLocale: 'en',
        });
        if (
          !mountedRef.current ||
          scanSeq !== sniperSeqRef.current ||
          activeBuildPathRef.current !== targetBuildPath ||
          res.superseded
        ) {
          return;
        }
        if (res.fetchError) {
          if (isManual) setError(res.fetchError);
          return;
        }
        const rates = alvaOverview?.coreRates ?? {
          exaltedPerDivine: 220,
          chaosPerDivine: 24,
          exaltedPerChaos: 9.2,
        };
        const exPerDiv =
          rates.exaltedPerDivine > 0 && Number.isFinite(rates.exaltedPerDivine)
            ? rates.exaltedPerDivine
            : 220;
        const chPerDiv =
          rates.chaosPerDivine > 0 && Number.isFinite(rates.chaosPerDivine)
            ? rates.chaosPerDivine
            : 24;
        const listingToDivine = (amount: number, currency: string): number => {
          const cur = currency.trim().toLowerCase();
          if (cur === 'divine' || cur === 'div') return amount;
          if (cur === 'chaos' || cur === 'c') return amount / chPerDiv;
          if (cur === 'mirror' || cur === 'mir') return amount * 1000;
          return amount / exPerDiv;
        };

        // Preserve GGG's `statgroup.0` DESC order directly (never re-sort ascending by price or
        // discard underpriced non-buyout bargains via price-check fixer heuristics!)
        const candidatesToEval = res.listings.filter((l) => Boolean(l.baseType)).slice(0, 3);

        const scored: SniperScoredCandidate[] = [];
        const canRunPob2 = Boolean(info?.installed && info?.hasLua51);
        for (const listing of candidatesToEval) {
          if (
            !mountedRef.current ||
            scanSeq !== sniperSeqRef.current ||
            activeBuildPathRef.current !== targetBuildPath
          ) {
            return;
          }
          const synth = synthesizePob2ItemTextFromTrade2Listing(listing, pin.trade2Category);
          if (!synth) continue;
          let cmp = null;
          if (canRunPob2) {
            const rawCmp = await compareItemWithPob2(synth).catch(() => null);
            const enr = enrichPob2Comparison(rawCmp);
            if (enr.ok && enr.slots.length > 0) cmp = enr;
          }
          if (!cmp) {
            const parsedSynth = parsePoe2ClipboardItem(synth);
            if (parsedSynth) {
              const withCategory = parsedSynth.tradeCategory
                ? parsedSynth
                : { ...parsedSynth, tradeCategory: pin.trade2Category };
              cmp = compareClipboardItemDeterministic(withCategory, effectiveItems);
            }
          }
          if (!cmp || cmp.slots.length === 0) continue;
          const slotMatch = cmp.slots.find((s) => s.slot === pin.slot) ?? cmp.slots[0];
          const priceDiv = listingToDivine(listing.amount, listing.currency);
          scored.push({
            id: listing.id,
            itemName: listing.itemName,
            baseType: listing.baseType || '',
            priceAmount: listing.amount,
            priceCurrency: listing.currency,
            priceDivine: Number(priceDiv.toFixed(2)),
            account: listing.account,
            sellerStatus: listing.sellerStatus,
            isInstantBuyout: listing.isInstantBuyout,
            whisper: listing.whisper,
            indexedAt: listing.indexedAt,
            dpsDeltaPct: slotMatch.dpsDeltaPct,
            ehpDeltaPct: slotMatch.ehpDeltaPct,
            lifeDelta: slotMatch.lifeDelta,
            esDelta: slotMatch.esDelta,
            score: slotMatch.score,
            gainPerDiv: computeSniperGainPerDivine(slotMatch.score, priceDiv),
            verdict: slotMatch.verdict,
            source: cmp.source,
          });
        }

        if (
          !mountedRef.current ||
          scanSeq !== sniperSeqRef.current ||
          activeBuildPathRef.current !== targetBuildPath
        ) {
          return;
        }
        const latestPins = loadSniperPins();
        const livePin = latestPins.find((p) => p.id === pin.id);
        if (!livePin) return;

        scored.sort((a, b) => b.score - a.score);
        const prevSeen = new Set(livePin.seenListingIds);
        const freshUpgrades = scored.filter(
          (c) => !prevSeen.has(c.id) && c.verdict === 'upgrade' && c.score >= 4.0
        );
        const nextSeen = Array.from(
          new Set([...livePin.seenListingIds, ...scored.map((c) => c.id)])
        ).slice(-60);

        saveSniperPins(
          latestPins.map((p) =>
            p.id === pin.id
              ? {
                  ...p,
                  league: scanLeague,
                  budgetDivine: scanBudget,
                  focus: scanFocus,
                  lastScannedAt: new Date().toISOString(),
                  lastTotalMatches: res.total,
                  tradeUrl: res.tradeUrl || weighted.tradeSearchUrl,
                  seenListingIds: nextSeen,
                  candidates: scored,
                }
              : p
          )
        );

        if (freshUpgrades.length > 0) {
          const top = freshUpgrades[0];
          const deltaTxt = [
            Math.abs(top.dpsDeltaPct) >= 0.1
              ? `${top.dpsDeltaPct > 0 ? '+' : ''}${top.dpsDeltaPct}% DPS`
              : '',
            Math.abs(top.ehpDeltaPct) >= 0.1
              ? `${top.ehpDeltaPct > 0 ? '+' : ''}${top.ehpDeltaPct}% EHP`
              : '',
          ]
            .filter(Boolean)
            .join(' · ');
          void pushAlertNotification(
            {
              id: `sniper:${pin.slot}:${top.id}`,
              kind: 'price_alert',
              severity: 'profit',
              title: isFr
                ? `SNIPER UPGRADE — ${pin.slot}`
                : `UPGRADE SNIPER — ${pin.slot}`,
              message: `${top.itemName} (${top.priceAmount} ${top.priceCurrency}) · ${
                deltaTxt || `+${top.score} pts`
              }`,
              league: scanLeague,
              timestamp: new Date().toISOString(),
            },
            toastsEnabled
          ).catch(() => {});
        }
      } catch (err) {
        if (isManual && mountedRef.current && scanSeq === sniperSeqRef.current) {
          setError(String(err));
        }
      } finally {
        sniperBusyRef.current = false;
        if (mountedRef.current && scanSeq === sniperSeqRef.current) {
          setScanningPinId(null);
        }
      }
    },
    [
      activeBuild,
      league,
      budgetDivine,
      weightFocus,
      effectiveStats,
      effectiveWeights,
      effectiveItems,
      alvaOverview,
      info,
      isFr,
      toastsEnabled,
    ]
  );

  const scanSniperPinRef = useRef(scanSniperPin);
  scanSniperPinRef.current = scanSniperPin;

  // Conservative 5-minute auto-poll in Main window only (1 pin at a time, paused when hidden)
  const hasAutoPins = visibleSniperPins.some((p) => p.autoScanEnabled);
  useEffect(() => {
    if (isOverlay || !hasAutoPins || !activeBuild?.path) return;
    const parseTs = (iso?: string) => {
      const n = iso ? Date.parse(iso) : 0;
      return Number.isFinite(n) ? n : 0;
    };
    const id = window.setInterval(() => {
      if (document.hidden || sniperBusyRef.current) return;
      const curBuild = activeBuildPathRef.current;
      const due = sniperPinsRef.current
        .filter((p) => p.autoScanEnabled && (!p.buildPath || p.buildPath === curBuild))
        .sort((a, b) => parseTs(a.lastScannedAt) - parseTs(b.lastScannedAt))[0];
      if (due) {
        void scanSniperPinRef.current(due, false);
      }
    }, 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [isOverlay, hasAutoPins, activeBuild?.path]);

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
      <div className="flex flex-1 items-center justify-center rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-8 text-[#938e85]">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin text-[#c99c5e]" />
        {isFr ? 'Détection de Path of Building 2…' : 'Detecting Path of Building 2…'}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto pr-0.5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium ${
              info?.installed && info?.hasLua51
                ? 'border-[#4eae80]/40 bg-[#4eae80]/14 text-[#7fd1a8]'
                : 'border-[#d69a47]/40 bg-[#d69a47]/14 text-[#ecc280]'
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
            <FolderOpen className="h-3.5 w-3.5 text-[#938e85]" />
            <select
              aria-label={isFr ? 'Sélectionner un build PoB2' : 'Select PoB2 build'}
              value={activeBuild?.path || ''}
              onChange={(e) => void handleSelectBuild(e.target.value)}
              disabled={builds.length === 0 || selectingPath !== null || importing}
              className="nx-select h-8 min-w-[220px] px-2.5 text-[11.5px]"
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
            className={`flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors ${
              importOpen
                ? 'border-[#c99c5e]/55 bg-[#c99c5e]/16 text-[#eed49f]'
                : 'nx-btn'
            }`}
          >
            <Link2 className="h-3.5 w-3.5 text-[#c99c5e]" />
            {isFr ? 'Importer pobb.in' : 'Import pobb.in'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 rounded-md border border-[rgba(245,240,230,0.12)] bg-[#131311] px-2.5 py-1 text-[11px] text-[#b5b0a6]">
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
              className="w-14 bg-transparent text-right font-mono-num font-semibold text-[#ece9e2] outline-none"
            />
            <span className="font-mono-num text-[#c99c5e]">Div</span>
          </label>

          <button
            type="button"
            onClick={() => void loadAll()}
            className="nx-btn flex h-8 items-center gap-1.5 px-2.5 text-[11.5px]"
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
                    : 'Copy a Warm Obsidian PoB2 Audit PNG card ready to paste (Ctrl+V) into Discord / Reddit'
                }
                className={`flex h-8 items-center gap-1.5 rounded-l-md border border-r-0 px-2.5 text-[11px] font-medium transition-colors ${
                  cardStatus !== 'idle'
                    ? 'border-[#4eae80]/45 bg-[#4eae80]/16 text-[#7fd1a8]'
                    : 'border-[#c99c5e]/40 bg-[#c99c5e]/12 text-[#eed49f] hover:bg-[#c99c5e]/20'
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
                className="flex h-8 w-7 items-center justify-center rounded-r-md border border-[#c99c5e]/40 bg-[#131311] text-[#c99c5e] transition-colors hover:bg-[#c99c5e]/16 hover:text-[#eed49f]"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={!activeBuild || !(info?.installed && info?.hasLua51) || auditing}
            onClick={() => void handleRunLiveAudit()}
            className="nx-btn-primary flex h-8 items-center gap-1.5 px-3 text-[11.5px]"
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
          className="flex flex-wrap items-center gap-2 rounded-lg border border-[#c99c5e]/35 bg-[#1a1a18] px-4 py-2.5"
        >
          <Link2 className="h-3.5 w-3.5 shrink-0 text-[#c99c5e]" />
          <input
            type="text"
            value={importInput}
            onChange={(e) => setImportInput(e.target.value)}
            placeholder={
              isFr
                ? 'Colle un lien https://pobb.in/... ou un code d’export PoB2'
                : 'Paste a https://pobb.in/... link or PoB2 export code'
            }
            className="nx-input h-8 min-w-[260px] flex-1 px-2.5 font-mono-num text-[11px]"
          />
          <input
            type="text"
            value={importName}
            onChange={(e) => setImportName(e.target.value)}
            maxLength={48}
            placeholder={isFr ? 'Nom (optionnel)' : 'Name (optional)'}
            className="nx-input h-8 w-40 px-2.5 text-[11px]"
          />
          <button
            type="submit"
            disabled={importing || selectingPath !== null || !importInput.trim()}
            className="nx-btn-primary flex h-8 items-center gap-1.5 px-3 text-[11px] disabled:opacity-45"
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
            className="px-1.5 text-[11px] text-[#938e85] hover:text-[#ece9e2]"
            aria-label={isFr ? 'Fermer' : 'Close'}
          >
            ✕
          </button>
        </form>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-[#d69a47]/40 bg-[#d69a47]/12 px-3.5 py-2 text-[11.5px] text-[#ecc280]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#d69a47]" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-[11px] text-[#ecc280]/80 hover:text-[#ece9e2]"
            aria-label={isFr ? 'Fermer' : 'Dismiss'}
          >
            ✕
          </button>
        </div>
      )}

      {!activeBuild ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-[rgba(245,240,230,0.12)] bg-[#1a1a18]/70 px-6 py-12 text-center">
          <Shield className="h-8 w-8 text-[#c99c5e]/80" />
          <div className="max-w-md space-y-1">
            <h2 className="font-display text-[14.5px] font-semibold text-[#ece9e2]">
              {isFr ? 'Connecte un build Path of Building 2' : 'Connect a Path of Building 2 build'}
            </h2>
            <p className="text-[12px] leading-relaxed text-[#938e85]">
              {isFr
                ? 'PoE2 Nexus lit tes builds XML en lecture seule et exécute le moteur officiel lua51.dll de PoB2 dans un processus isolé pour afficher les vrais deltas DPS / EHP / Résistances dans Ctrl+E.'
                : 'PoE2 Nexus reads your XML builds read-only and executes PoB2’s shipped lua51.dll in an isolated process to display real DPS / EHP / Resist deltas right inside Ctrl+E.'}
            </p>
            {info?.buildsDir && (
              <p className="font-mono-num text-[10.5px] text-[#747068]">
                {isFr ? 'Dossier scanné' : 'Scanned folder'}: {info.buildsDir}
              </p>
            )}
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="nx-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[11.5px]"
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
            <div className="rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-4 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-[15px] font-semibold text-[#ece9e2]">
                    {activeBuild.name}
                  </h2>
                  <span className="rounded-md border border-[rgba(245,240,230,0.1)] bg-[#131311] px-2 py-0.5 font-mono-num text-[10.5px] text-[#b5b0a6]">
                    Lv {activeBuild.level} · {activeBuild.ascendancy || activeBuild.className}
                  </span>
                  <span className="flex items-center gap-1 rounded-md border border-[#c99c5e]/35 bg-[#c99c5e]/12 px-2 py-0.5 font-mono-num text-[10.5px] font-medium text-[#eed49f]">
                    <Swords className="h-3 w-3" />
                    Weapon Set {weaponSetLabel}
                  </span>
                  {liveAudit?.ok && (
                    <span className="rounded-md border border-[#4eae80]/35 bg-[#4eae80]/14 px-2 py-0.5 font-mono-num text-[10.5px] text-[#7fd1a8]">
                      {isFr ? 'Calcul Live PoB2' : 'Live PoB2 Calc'}
                    </span>
                  )}
                </div>
                {weakestSlot && (() => {
                  const q = buildWeightedSlotUpgradeQuery(
                    weakestSlot,
                    effectiveStats,
                    activeBuild.level,
                    league,
                    budgetDivine,
                    effectiveWeights,
                    weightFocus,
                    tradeLocale,
                    effectiveItems
                  );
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
                      className="nx-btn-primary flex items-center gap-1.5 px-2.5 py-1 text-[11px]"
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
                <div className="rounded-md border border-[rgba(245,240,230,0.06)] bg-[#131311] px-3 py-2">
                  <div className="text-[10px] text-[#938e85]">EHP</div>
                  <div className="font-mono-num text-sm font-semibold text-[#ece9e2]">
                    {Math.round(safeFinite(effectiveStats.TotalEHP)).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-md border border-[rgba(245,240,230,0.06)] bg-[#131311] px-3 py-2">
                  <div className="text-[10px] text-[#938e85]">{isFr ? 'Vie' : 'Life'}</div>
                  <div className="font-mono-num text-sm font-semibold text-[#f0a5a5]">
                    {Math.round(safeFinite(effectiveStats.Life)).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-md border border-[rgba(245,240,230,0.06)] bg-[#131311] px-3 py-2">
                  <div className="text-[10px] text-[#938e85]">ES</div>
                  <div className="font-mono-num text-sm font-semibold text-[#9bc4e6]">
                    {Math.round(safeFinite(effectiveStats.EnergyShield)).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-md border border-[rgba(245,240,230,0.06)] bg-[#131311] px-3 py-2">
                  <div className="text-[10px] text-[#938e85]">Fire</div>
                  <div className={`font-mono-num text-sm font-semibold ${resistColor(fireRes)}`}>
                    {Math.round(fireRes)}%
                  </div>
                </div>
                <div className="rounded-md border border-[rgba(245,240,230,0.06)] bg-[#131311] px-3 py-2">
                  <div className="text-[10px] text-[#938e85]">Cold</div>
                  <div className={`font-mono-num text-sm font-semibold ${resistColor(coldRes)}`}>
                    {Math.round(coldRes)}%
                  </div>
                </div>
                <div className="rounded-md border border-[rgba(245,240,230,0.06)] bg-[#131311] px-3 py-2">
                  <div className="text-[10px] text-[#938e85]">Light / Chaos</div>
                  <div className="font-mono-num text-[12.5px] font-semibold">
                    <span className={resistColor(lightRes)}>{Math.round(lightRes)}%</span>
                    <span className="text-[#747068]"> / </span>
                    <span className={resistColor(chaosRes, 35)}>{Math.round(chaosRes)}%</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Local changes diff tracker */}
            <div className="flex flex-col justify-between rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-display text-[12.5px] font-semibold text-[#ece9e2]">
                    <History className="h-3.5 w-3.5 text-[#c99c5e]" />
                    {isFr
                      ? `Modifs locales (${localChanges.length})`
                      : `Local changes (${localChanges.length})`}
                  </div>
                  {localChanges.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleUndo()}
                      className="flex items-center gap-1 rounded-md border border-[#d85c5c]/40 bg-[#d85c5c]/14 px-2 py-0.5 text-[10.5px] text-[#f0a5a5] hover:bg-[#d85c5c]/22"
                    >
                      <Undo2 className="h-2.5 w-2.5" />
                      {isFr ? 'Tout annuler' : 'Undo all'}
                    </button>
                  )}
                </div>

                {localChanges.length === 0 ? (
                  <p className="text-[11.5px] leading-relaxed text-[#747068]">
                    {isFr
                      ? 'Clique sur « Équiper » dans le popup Ctrl+E pour simuler un upgrade localement sans jamais modifier ton XML PoB2.'
                      : 'Click "Equip" in the Ctrl+E popup to track upgrades locally in SQLite without ever touching your PoB2 XML.'}
                  </p>
                ) : (
                  <div className="max-h-24 space-y-1 overflow-y-auto pr-1">
                    {localChanges.map((ch) => (
                      <div
                        key={ch.id}
                        className="flex items-center justify-between rounded-md border border-[#c99c5e]/25 bg-[#131311] px-2.5 py-1 text-[11px]"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-mono-num text-[#c99c5e]">{ch.slot}:</span>{' '}
                          <span className="text-[#ece9e2]">{ch.itemName}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleUndo(ch.slot)}
                          title={isFr ? 'Annuler ce slot' : 'Revert this slot'}
                          aria-label={isFr ? 'Annuler ce slot' : 'Revert slot'}
                          className="ml-2 shrink-0 rounded p-0.5 text-[#938e85] hover:bg-[rgba(245,240,230,0.08)] hover:text-[#f0a5a5]"
                        >
                          <Undo2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="mt-2 font-mono-num text-[10px] text-[#747068]">
                {isFr ? 'XML source intact · lecture seule' : 'Source XML untouched · read-only'}
              </div>
            </div>
          </div>

          {/* PoB2 Stat Weights -> Trade2 Weighted Sum */}
          <section className="rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] px-4 py-3">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Scale className="h-3.5 w-3.5 text-[#c99c5e]" />
                <h3 className="font-display text-[12.5px] font-semibold text-[#ece9e2]">
                  {isFr
                    ? 'Poids PoB2 → Trade2 Weighted Sum'
                    : 'PoB2 Stat Weights → Trade2 Weighted Sum'}
                </h3>
                {effectiveWeights.source === 'pob2_headless' ? (
                  <span className="rounded-md border border-[#4eae80]/35 bg-[#4eae80]/14 px-2 py-0.5 font-mono-num text-[10px] text-[#7fd1a8]">
                    Live PoB2
                    {effectiveWeights.probeSlot ? ` · ${effectiveWeights.probeSlot}` : ''}
                  </span>
                ) : (
                  <span className="rounded-md border border-[rgba(245,240,230,0.1)] bg-[#131311] px-2 py-0.5 font-mono-num text-[10px] text-[#938e85]">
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
                    className={`nx-segment-btn !px-2.5 !py-0.5 !text-[10.5px] ${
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
                    className="flex flex-col justify-between rounded-md border border-[rgba(245,240,230,0.06)] bg-[#131311] px-2.5 py-1.5"
                  >
                    <div className="flex items-center justify-between gap-1 text-[10.5px]">
                      <span className="truncate font-medium text-[#ece9e2]">
                        {isFr ? w.labelFr : w.labelEn}
                      </span>
                      <span className="shrink-0 font-mono-num text-[9.5px] text-[#747068]">
                        {formatWeightSample(w.key, w.unit)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 font-mono-num text-[10.5px]">
                      {w.dpsPctPerSample >= 0.1 && (
                        <span className="font-semibold text-[#eed49f]">
                          +{w.dpsPctPerSample.toFixed(1)}% DPS
                        </span>
                      )}
                      {w.ehpPctPerSample >= 0.1 && (
                        <span className="font-semibold text-[#7fd1a8]">
                          +{w.ehpPctPerSample.toFixed(1)}% EHP
                        </span>
                      )}
                      {w.dpsPctPerSample < 0.1 && w.ehpPctPerSample < 0.1 && (
                        <span className="text-[#938e85]">w {w.weightPerUnit}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* PoB2-Scored Trade2 Upgrade Sniper (Pinned Watchlist, Rate-Limit Safe) */}
          {visibleSniperPins.length > 0 && (
            <section className="rounded-lg border border-[#c99c5e]/28 bg-[#1a1a18] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Crosshair className="h-4 w-4 text-[#c99c5e]" />
                  <h3 className="font-display text-[13px] font-semibold text-[#ece9e2]">
                    {isFr
                      ? `Upgrade Sniper Trade2 scoré PoB2 (${visibleSniperPins.length}/${MAX_SNIPER_PINS})`
                      : `PoB2-scored Trade2 Upgrade Sniper (${visibleSniperPins.length}/${MAX_SNIPER_PINS})`}
                  </h3>
                  <span className="rounded border border-[rgba(245,240,230,0.09)] bg-[#131311] px-2 py-0.5 font-mono-num text-[10px] text-[#938e85]">
                    {isFr ? '100 % ToS-safe · Copie whisper 1 clic' : '100% ToS-safe · 1-click whisper copy'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-3">
                {visibleSniperPins.map((pin) => {
                  const isScanning = scanningPinId === pin.id;
                  return (
                    <div
                      key={pin.id}
                      className="flex flex-col justify-between gap-2 rounded-lg border border-[rgba(245,240,230,0.08)] bg-[#131311] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-semibold text-[#ece9e2]">{pin.slot}</span>
                          <span className="rounded border border-[#c99c5e]/35 bg-[#c99c5e]/12 px-1.5 py-0.5 font-mono-num text-[9.5px] text-[#eed49f]">
                            ≤{pin.budgetDivine}D
                          </span>
                          <span className="rounded border border-[rgba(245,240,230,0.08)] px-1.5 py-0.5 font-mono-num text-[9.5px] uppercase text-[#938e85]">
                            {pin.focus}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleTogglePinAuto(pin.id)}
                            title={
                              isFr
                                ? 'Scan auto conservateur toutes les 5 min (respecte le rate limit GGG)'
                                : 'Conservative 5-minute auto scan (respects GGG rate limits)'
                            }
                            className={`rounded border px-1.5 py-0.5 font-mono-num text-[9.5px] transition-colors ${
                              pin.autoScanEnabled
                                ? 'border-[#4eae80]/45 bg-[#4eae80]/15 text-[#7fd1a8]'
                                : 'border-[rgba(245,240,230,0.1)] text-[#938e85] hover:text-[#ece9e2]'
                            }`}
                          >
                            {pin.autoScanEnabled ? 'Auto 5m' : 'Auto'}
                          </button>
                          <button
                            type="button"
                            disabled={scanningPinId !== null}
                            onClick={() => void scanSniperPin(pin, true)}
                            className="nx-btn-primary flex items-center gap-1 px-2 py-0.5 text-[10px] disabled:opacity-45"
                          >
                            <RefreshCw className={`h-2.5 w-2.5 ${isScanning ? 'animate-spin' : ''}`} />
                            {isScanning ? (isFr ? 'Scan…' : 'Scan…') : 'Scan'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemovePin(pin.id)}
                            aria-label={isFr ? 'Retirer du Sniper' : 'Unpin Sniper slot'}
                            className="rounded p-1 text-[#747068] hover:text-[#f0a5a5]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {pin.candidates.length === 0 ? (
                        <div className="rounded border border-dashed border-[rgba(245,240,230,0.07)] px-2.5 py-3 text-center text-[10.5px] text-[#747068]">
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
                                className="rounded-md border border-[rgba(245,240,230,0.07)] bg-[#1a1a18] px-2.5 py-1.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-[11px] font-medium text-[#ece9e2]">
                                    {cand.itemName}
                                  </span>
                                  <span className="shrink-0 font-mono-num text-[10.5px] font-semibold text-[#eed49f]">
                                    {cand.priceAmount} {cand.priceCurrency}
                                  </span>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5 font-mono-num text-[10px]">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {Math.abs(cand.dpsDeltaPct) >= 0.1 && (
                                      <span
                                        className={
                                          cand.dpsDeltaPct > 0
                                            ? 'font-semibold text-[#7fd1a8]'
                                            : 'text-[#f0a5a5]'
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
                                            ? 'font-semibold text-[#9bc4e6]'
                                            : 'text-[#f0a5a5]'
                                        }
                                      >
                                        {cand.ehpDeltaPct > 0 ? '+' : ''}
                                        {cand.ehpDeltaPct}% EHP
                                      </span>
                                    )}
                                    {Math.abs(cand.dpsDeltaPct) < 0.1 &&
                                      Math.abs(cand.ehpDeltaPct) < 0.1 && (
                                        <span className={isUpgrade ? 'text-[#7fd1a8]' : 'text-[#938e85]'}>
                                          {cand.score > 0 ? '+' : ''}
                                          {cand.score} pts
                                        </span>
                                      )}
                                    {cand.gainPerDiv > 0 && (
                                      <span className="text-[#747068]">
                                        ({cand.gainPerDiv}/D)
                                      </span>
                                    )}
                                  </div>
                                  {cand.whisper && (
                                    <button
                                      type="button"
                                      onClick={() => handleCopySniperWhisper(wKey, cand.whisper!)}
                                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] transition-colors ${
                                        copiedWhisperId === wKey
                                          ? 'border-[#4eae80]/45 bg-[#4eae80]/16 text-[#7fd1a8]'
                                          : 'border-[rgba(245,240,230,0.1)] text-[#b5b0a6] hover:border-[#c99c5e]/50 hover:text-[#ece9e2]'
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
                            );
                          })}
                        </div>
                      )}

                      <div className="flex items-center justify-between font-mono-num text-[9.5px] text-[#747068]">
                        <span>
                          {pin.lastScannedAt
                            ? `${isFr ? 'Scanné' : 'Scanned'} ${new Date(pin.lastScannedAt).toLocaleTimeString()}`
                            : pin.league}
                        </span>
                        {pin.tradeUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              void openPoeUrl(pin.tradeUrl!).catch((err) => setError(String(err)))
                            }
                            className="inline-flex items-center gap-0.5 text-[#c99c5e] hover:text-[#eed49f]"
                          >
                            Trade2 <ArrowUpRight className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Buy Now vs Wait Upgrade Advisor */}
          <section className="rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display text-[13px] font-semibold text-[#ece9e2]">
                <Clock className="h-4 w-4 text-[#c99c5e]" />
                {isFr
                  ? 'Conseiller « Acheter ou attendre » (+5 niveaux)'
                  : '"Buy now vs wait" upgrade advisor (+5 levels)'}
              </div>
              {alvaOverview?.coreRates &&
                Number.isFinite(alvaOverview.coreRates.exaltedPerDivine) &&
                Number.isFinite(alvaOverview.coreRates.chaosPerDivine) && (
                  <div className="font-mono-num text-[11px] text-[#938e85]">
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
                  className="flex flex-col justify-between gap-2 rounded-lg border border-[rgba(245,240,230,0.07)] bg-[#131311] p-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#ece9e2]">{adv.slot}</span>
                      <span
                        className={`rounded border px-2 py-0.5 font-mono-num text-[10px] font-semibold ${
                          adv.verdict === 'buy_now'
                            ? 'border-[#4eae80]/40 bg-[#4eae80]/14 text-[#7fd1a8]'
                            : 'border-[#d69a47]/40 bg-[#d69a47]/14 text-[#ecc280]'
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
                    <p className="text-[11px] leading-snug text-[#938e85]">
                      {isFr ? adv.reasonFr : adv.reasonEn}
                    </p>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {adv.priorityStats.map((stat) => (
                        <span
                          key={stat}
                          className="rounded border border-[rgba(245,240,230,0.09)] bg-[rgba(245,240,230,0.03)] px-1.5 py-0.5 font-mono-num text-[10px] text-[#b5b0a6]"
                        >
                          {stat}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-[rgba(245,240,230,0.07)] pt-2">
                    <span className="font-mono-num text-[10.5px] text-[#938e85]">
                      {adv.currentRating.scorePct}% →{' '}
                      <span className="text-[#eed49f]">+{adv.estimatedScoreGain} pts</span>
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
                            className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] transition-colors ${
                              isPinned
                                ? 'border-[#c99c5e]/55 bg-[#c99c5e]/16 text-[#eed49f]'
                                : 'border-[rgba(245,240,230,0.1)] text-[#938e85] hover:border-[#c99c5e]/45 hover:text-[#ece9e2]'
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
                        className="nx-btn flex items-center gap-1 px-2 py-0.5 text-[10.5px]"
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
          <section className="rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-[13px] font-semibold text-[#ece9e2]">
                {isFr
                  ? `Notation de l’équipement (Lv ${activeBuild.level})`
                  : `Level-aware gear ratings (Lv ${activeBuild.level})`}
              </h3>
              <span className="font-mono-num text-[10.5px] text-[#747068]">
                {isFr
                  ? 'Cible progressive : 4 mods ≤ Lv40 → 6 mods ≥ Lv80'
                  : 'Progressive target: 4 mods ≤ Lv40 → 6 mods ≥ Lv80'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11.5px]">
                <thead className="border-b border-[rgba(245,240,230,0.08)] text-[10.5px] text-[#938e85]">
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
                <tbody className="divide-y divide-[rgba(245,240,230,0.05)]">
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
                          className="cursor-pointer hover:bg-[rgba(245,240,230,0.025)]"
                          onClick={() => setExpandedSlot(isOpen ? null : r.slot)}
                        >
                          <td className="py-2.5 pr-3 font-mono-num font-medium text-[#ece9e2]">
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedSlot(isOpen ? null : r.slot);
                              }}
                              className="inline-flex items-center gap-1.5 text-left hover:text-[#eed49f] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#c99c5e]"
                            >
                              <span>{r.slot}</span>
                            </button>
                            {isLocalOverride && (
                              <span className="ml-1.5 rounded bg-[#c99c5e]/18 px-1.5 py-0.5 text-[9px] text-[#eed49f]">
                                Local
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3">
                            <div className="font-medium text-[#ece9e2]">{r.itemName}</div>
                            <div className="text-[10.5px] text-[#747068]">{r.baseType}</div>
                          </td>
                          <td className="py-2.5 pr-3">
                            <span
                              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono-num text-[10.5px] font-semibold ${tierBadgeClass(
                                r.tier
                              )}`}
                            >
                              {isFr ? r.tierFr : r.tier} · {r.scorePct}%
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 font-mono-num text-[#b5b0a6]">
                            {r.effectiveGoodMods.toFixed(1)} / {r.targetGoodMods}
                            {r.unmeasuredCount > 0 && (
                              <span className="ml-1 text-[10px] text-[#ecc280]">
                                ({r.unmeasuredCount}?)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 font-mono-num text-[11px]">
                            {ehpLoss !== null ? (
                              <span className={ehpLoss < -50 ? 'text-[#f0a5a5]' : 'text-[#938e85]'}>
                                {formatSigned(ehpLoss, ' EHP')}
                                {lifeLoss !== null && Math.round(lifeLoss) !== 0
                                  ? ` · ${formatSigned(lifeLoss, ' HP')}`
                                  : ''}
                              </span>
                            ) : (
                              <span className="text-[#747068]">—</span>
                            )}
                          </td>
                          <td className="py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                            {r.skipReason ? (
                              <span className="text-[10.5px] text-[#747068]">
                                {isFr ? 'Situationnel' : 'Situational'}
                              </span>
                            ) : (() => {
                              const q = buildWeightedSlotUpgradeQuery(
                                r,
                                effectiveStats,
                                activeBuild.level,
                                league,
                                budgetDivine,
                                effectiveWeights,
                                weightFocus,
                                tradeLocale,
                                effectiveItems
                              );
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
                                  className="nx-btn inline-flex items-center gap-1 px-2.5 py-1 text-[10.5px]"
                                >
                                  Weighted
                                  <ExternalLink className="h-3 w-3" />
                                </button>
                              );
                            })()}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-[#131311]">
                            <td colSpan={6} className="px-4 py-3">
                              {r.skipReason ? (
                                <p className="text-[11px] text-[#938e85]">{r.skipReason}</p>
                              ) : (
                                <div className="space-y-2">
                                  {r.missingNotes.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                      {r.missingNotes.map((n, i) => (
                                        <span
                                          key={i}
                                          className="rounded border border-[#d69a47]/35 bg-[#d69a47]/12 px-2 py-0.5 text-[10.5px] text-[#ecc280]"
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
                                        className="flex items-center justify-between gap-2 rounded-md border border-[rgba(245,240,230,0.06)] bg-[#1a1a18] px-2.5 py-1.5 text-[11px]"
                                      >
                                        <span className="text-[#b5b0a6]">{m.line}</span>
                                        <span
                                          className={`shrink-0 font-mono-num text-[10px] ${
                                            m.measurable ? 'text-[#ece9e2]' : 'text-[#ecc280]'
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
