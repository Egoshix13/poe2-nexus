import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALVA_LEAGUES,
  DEFAULT_SETTINGS,
  analyzeTrade2Listings,
  buildAdvancedTrade2Payload,
  buildItemCraftPlan,
  buildItemResearchLinks,
  buildTrade2StatIndex,
  buildWeightedSlotUpgradeQuery,
  compareClipboardItemDeterministic,
  computeItemDecisionVerdict,
  computeWeaponDpsFilterPlan,
  enrichPob2Comparison,
  evaluateWaystoneItem,
  getDictionary,
  getLocalizedItemName,
  getWeaponArchetype,
  mapTradeCategoryToSlot,
  matchAlvaPriceCheck,
  matchItemModsToTrade2Stats,
  mergeEffectiveBuildWeights,
  parsePoe2ClipboardItem,
  resolveCatalogItem,
  translateClipboardItemToEnglishForPob2,
  type AlvaLeague,
  type AlvaOverviewPayload,
  type AppSettings,
  type Locale,
  type MatchedModFilter,
  type Pob2BuildDetail,
  type Pob2BuildStatWeights,
  type Pob2ComparisonResult,
  type Trade2ListingMode,
  type Trade2Locale,
  type Trade2PriceCheckResult,
  type Trade2SearchProgressEvent,
  type Trade2StatIndex,
} from '@poe2-nexus/shared';
import {
  Activity,
  Clipboard,
  Coins,
  ExternalLink,
  History,
  RefreshCw,
  Search,
  Settings,
  Zap,
} from 'lucide-react';
import {
  compareItemWithPob2,
  copyClipboardText,
  equipLocalPob2Item,
  fetchDualTrade2Stats,
  getActivePob2Build,
  loadSettings,
  mergeSettings,
  openPoeUrl,
  queryTrade2PriceCheck,
  readClipboardText,
  subscribeTauriEvent,
  triggerQuickPriceCheck,
} from '../../lib/bridge';
import { formatNumber, formatPrice } from '../../lib/format';
import {
  LS_WAYSTONE_PROFILE,
  loadWaystoneProfile,
  type SavedWaystoneProfile,
} from '../../lib/waystoneProfile';
import { DecisionVerdictCard } from './DecisionVerdictCard';
import { ModFilterMatrix } from './ModFilterMatrix';
import { Pob2DeltaStrip } from './Pob2DeltaStrip';
import {
  PriceCheckMiniSpark,
  SAMPLE_DIVINE,
  SAMPLE_RARE_WEAPON,
  SAMPLE_WAYSTONE,
  formatLatency,
  isEquippableItem,
  rarityAccent,
} from './priceCheckUtils';
import { Trade2ResultsList } from './Trade2ResultsList';
import { WaystoneRadarCard } from './WaystoneRadarCard';

interface PriceCheckViewProps {
  league: AlvaLeague;
  onLeagueChange: (league: AlvaLeague) => void;
  alvaOverview: AlvaOverviewPayload | null;
  incomingClipboard?: { text: string; nonce: number } | null;
  locale: Locale;
  priceCheckHotkey?: string;
  onOpenSession?: () => void;
  onOpenSettings?: () => void;
}

export const PriceCheckView: React.FC<PriceCheckViewProps> = ({
  league,
  onLeagueChange,
  alvaOverview,
  incomingClipboard,
  locale,
  priceCheckHotkey = DEFAULT_SETTINGS.hotkeys.priceCheck,
  onOpenSession,
  onOpenSettings,
}) => {
  const t = getDictionary(locale);
  const isFr = locale === 'fr';

  const [rawClip, setRawClip] = useState('');
  const [history, setHistory] = useState<
    Array<{ id: string; label: string; rarity: string; raw: string }>
  >([]);
  const [statIndex, setStatIndex] = useState<Trade2StatIndex | null>(null);
  const [statsCount, setStatsCount] = useState(0);
  const [modFilters, setModFilters] = useState<MatchedModFilter[]>([]);
  const [exactRollMode, setExactRollMode] = useState(false);

  const [listingMode, setListingMode] = useState<Trade2ListingMode>('securable');
  const [useBaseType, setUseBaseType] = useState(true);
  const [includeIlvl, setIncludeIlvl] = useState(false);
  const [includeSockets, setIncludeSockets] = useState(false);
  const [includeDps, setIncludeDps] = useState(false);
  const [includePdps, setIncludePdps] = useState(false);
  const [includeEdps, setIncludeEdps] = useState(false);
  const [includeDef, setIncludeDef] = useState(true);
  const [includeSpirit, setIncludeSpirit] = useState(true);
  const [corruptedFilter, setCorruptedFilter] = useState<'any' | 'yes' | 'no'>('any');
  const [upgradeBudgetDivine, setUpgradeBudgetDivine] = useState(
    DEFAULT_SETTINGS.upgradeBudgetDivine
  );

  const [tradeResult, setTradeResult] = useState<Trade2PriceCheckResult | null>(null);
  const [tradeProgress, setTradeProgress] = useState<Trade2SearchProgressEvent | null>(null);
  const [tradeLoading, setTradeLoading] = useState(false);
  const [tradeError, setTradeError] = useState<string | null>(null);
  const [copiedListingId, setCopiedListingId] = useState<string | null>(null);

  // PoB2 Live Build Delta & Craft Advisor parity with PriceCheckPopup
  const [pob2ActiveBuild, setPob2ActiveBuild] = useState<Pob2BuildDetail | null>(null);
  const [pob2StatWeights, setPob2StatWeights] = useState<Pob2BuildStatWeights | null>(null);
  const [pob2Result, setPob2Result] = useState<Pob2ComparisonResult | null>(null);
  const [pob2Loading, setPob2Loading] = useState(false);
  const [pob2SelectedSlot, setPob2SelectedSlot] = useState<string | null>(null);
  const [pob2EquippedFlash, setPob2EquippedFlash] = useState<string | null>(null);
  const [pob2Equipping, setPob2Equipping] = useState(false);
  const [pob2EquipError, setPob2EquipError] = useState<string | null>(null);
  const [craftDrawerOpen, setCraftDrawerOpen] = useState(false);

  const [waystoneProfile, setWaystoneProfile] = useState<SavedWaystoneProfile>(() =>
    loadWaystoneProfile()
  );

  const activeReqTokenRef = useRef('');
  const mountedRef = useRef(true);
  const copiedTimerRef = useRef<number | null>(null);
  const equipFlashTimerRef = useRef<number | null>(null);
  const reqSeqRef = useRef(0);
  const statLoadSeqRef = useRef(0);
  const statLocaleKeyRef = useRef('');
  const statLoadedKeyRef = useRef('');
  const matchedLocaleKeyRef = useRef('');
  const pob2ReqRef = useRef(0);
  const pob2TranslatedKeyRef = useRef('');
  const pob2BuildSyncSeqRef = useRef(0);
  const ownEquipUntilRef = useRef(0);
  const pob2BuildRef = useRef<Pob2BuildDetail | null>(null);
  pob2BuildRef.current = pob2ActiveBuild;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      if (equipFlashTimerRef.current !== null) window.clearTimeout(equipFlashTimerRef.current);
    };
  }, []);

  // Load Trade2 multi-locale stats, active PoB2 build, and live Tauri events
  useEffect(() => {
    let active = true;
    const unsubs: (() => void)[] = [];
    const register = <T,>(ev: string, fn: (payload: T) => void) => {
      void subscribeTauriEvent<T>(ev, fn)
        .then((unsub) => {
          if (!active) unsub();
          else unsubs.push(unsub);
        })
        .catch(() => {});
    };

    const loadStatsForLocales = (rawLocales: unknown) => {
      const list = Array.isArray(rawLocales) ? rawLocales : [];
      const key = Array.from(new Set(['en', 'fr', ...list]))
        .sort()
        .join(',');
      if (key === statLocaleKeyRef.current) return;
      statLocaleKeyRef.current = key;
      const seq = ++statLoadSeqRef.current;
      void fetchDualTrade2Stats(false, list)
        .then((entries) => {
          if (active && seq === statLoadSeqRef.current && entries.length > 0) {
            statLoadedKeyRef.current = key;
            setStatsCount(entries.length);
            setStatIndex(buildTrade2StatIndex(entries));
          } else if (active && seq === statLoadSeqRef.current) {
            statLocaleKeyRef.current = statLoadedKeyRef.current;
          }
        })
        .catch(() => {
          if (active && seq === statLoadSeqRef.current) {
            statLocaleKeyRef.current = statLoadedKeyRef.current;
          }
        });
    };

    void loadSettings()
      .then((s) => {
        if (!active) return;
        setUpgradeBudgetDivine(s.upgradeBudgetDivine);
        loadStatsForLocales(s.tradeStatsLocales);
      })
      .catch(() => {
        if (active) loadStatsForLocales([]);
      });

    void getActivePob2Build()
      .then((res) => {
        if (!active || !res?.build) return;
        setPob2ActiveBuild(res.build);
        setPob2StatWeights(res.statWeights ?? null);
      })
      .catch(() => {});

    register<Partial<AppSettings>>('nexus://settings-updated', (raw) => {
      if (!active || !raw) return;
      const s = mergeSettings(raw);
      setUpgradeBudgetDivine(s.upgradeBudgetDivine);
      loadStatsForLocales(s.tradeStatsLocales);
    });

    register<Trade2SearchProgressEvent>('nexus://trade2-search-progress', (ev) => {
      if (ev?.reqId && ev.reqId === activeReqTokenRef.current) {
        setTradeProgress(ev);
      }
    });

    register<{ kind?: string } | null>('nexus://pob2-build-updated', (payload) => {
      const fromSelfEquip = Date.now() <= ownEquipUntilRef.current;
      if (payload?.kind !== 'local_changes' && !fromSelfEquip) {
        ++pob2ReqRef.current;
        setPob2Loading(false);
        setPob2Result(null);
      }
      const syncSeq = ++pob2BuildSyncSeqRef.current;
      void getActivePob2Build()
        .then((res) => {
          if (active && syncSeq === pob2BuildSyncSeqRef.current) {
            setPob2ActiveBuild(res?.build ?? null);
            setPob2StatWeights(res?.statWeights ?? null);
          }
        })
        .catch(() => {});
    });

    register<Pob2BuildStatWeights | null>('nexus://pob2-weights-updated', (weights) => {
      if (active && weights && typeof weights === 'object' && 'probes' in weights) {
        setPob2StatWeights(weights);
      }
    });

    const onWsChange = (e: Event) => {
      if (e instanceof StorageEvent && e.key !== null && e.key !== LS_WAYSTONE_PROFILE) return;
      setWaystoneProfile(loadWaystoneProfile());
    };
    window.addEventListener('storage', onWsChange);
    window.addEventListener('nexus:waystone-profile-changed', onWsChange);

    return () => {
      active = false;
      unsubs.forEach((u) => u());
      window.removeEventListener('storage', onWsChange);
      window.removeEventListener('nexus:waystone-profile-changed', onWsChange);
    };
  }, []);

  // Respond to global hotkey clipboard push
  useEffect(() => {
    if (!incomingClipboard?.text) return;
    setRawClip(incomingClipboard.text);
  }, [incomingClipboard]);

  // Cancel any in-flight Trade2 search and clear stale results when item or league changes
  useEffect(() => {
    activeReqTokenRef.current = '';
    setTradeLoading(false);
    setTradeProgress(null);
    setTradeError(null);
    setTradeResult(null);
  }, [rawClip, league]);

  const parsedItem = useMemo(() => parsePoe2ClipboardItem(rawClip), [rawClip]);
  const pob2Translation = useMemo(
    () => (parsedItem ? translateClipboardItemToEnglishForPob2(parsedItem, statIndex) : null),
    [parsedItem, statIndex]
  );
  const weaponArchetype = useMemo(
    () => (parsedItem ? getWeaponArchetype(parsedItem.tradeCategory) : 'none'),
    [parsedItem]
  );
  const dpsPlan = useMemo(
    () => (parsedItem ? computeWeaponDpsFilterPlan(parsedItem) : null),
    [parsedItem]
  );
  const alvaMatch = useMemo(
    () => (parsedItem ? matchAlvaPriceCheck(parsedItem, alvaOverview) : null),
    [parsedItem, alvaOverview]
  );
  const waystoneEval = useMemo(
    () =>
      parsedItem
        ? evaluateWaystoneItem(
            parsedItem,
            waystoneProfile.archetype,
            waystoneProfile.fatalModIds
          )
        : null,
    [parsedItem, waystoneProfile]
  );
  const researchLinks = useMemo(
    () => (parsedItem ? buildItemResearchLinks(parsedItem, locale) : null),
    [parsedItem, locale]
  );

  // Track recent checked items
  useEffect(() => {
    if (!parsedItem || !rawClip.trim()) return;
    setHistory((prev) => {
      const filtered = prev.filter((h) => h.raw !== rawClip);
      return [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label: parsedItem.name.slice(0, 26),
          rarity: parsedItem.rarity,
          raw: rawClip,
        },
        ...filtered,
      ].slice(0, 8);
    });
  }, [parsedItem, rawClip]);

  const runPob2Compare = useCallback(
    (
      itemText: string,
      nextParsed: NonNullable<ReturnType<typeof parsePoe2ClipboardItem>>,
      idx: Trade2StatIndex | null
    ) => {
      const pob2Seq = ++pob2ReqRef.current;
      let translatedArg: string | undefined;
      if (nextParsed.clientLocale !== 'en') {
        const tr = translateClipboardItemToEnglishForPob2(nextParsed, idx);
        if (!tr.verified) {
          if (pob2BuildRef.current?.items?.length) {
            const fb = compareClipboardItemDeterministic(nextParsed, pob2BuildRef.current.items);
            setPob2Result({ ...fb, reason: tr.reason || fb.reason });
            setPob2SelectedSlot(fb.slots[0]?.slot ?? null);
          } else {
            setPob2Result({
              ok: false,
              source: 'fallback_deterministic',
              reason: tr.reason || 'Deterministic EN translation unavailable for this item.',
              dpsStat: 'CombinedDPS',
              itemName: nextParsed.name,
              unsupportedMods: [],
              slots: [],
            });
          }
          setPob2Loading(false);
          return;
        }
        translatedArg = tr.translatedText;
        pob2TranslatedKeyRef.current = `${itemText}::${statLoadedKeyRef.current}`;
      } else {
        pob2TranslatedKeyRef.current = `${itemText}::en`;
      }

      setPob2Loading(true);
      void compareItemWithPob2(itemText, translatedArg)
        .then((raw) => {
          if (!mountedRef.current || pob2Seq !== pob2ReqRef.current) return;
          const enriched = enrichPob2Comparison(raw);
          if (enriched.ok && enriched.slots.length > 0) {
            setPob2Result(enriched);
            setPob2SelectedSlot(enriched.slots[0]?.slot ?? null);
          } else if (pob2BuildRef.current?.items?.length) {
            const fb = compareClipboardItemDeterministic(nextParsed, pob2BuildRef.current.items);
            setPob2Result({ ...fb, reason: enriched.reason || fb.reason });
            setPob2SelectedSlot(fb.slots[0]?.slot ?? null);
          } else {
            setPob2Result(enriched);
          }
        })
        .catch((err) => {
          if (!mountedRef.current || pob2Seq !== pob2ReqRef.current) return;
          setPob2Result({
            ok: false,
            source: 'fallback_deterministic',
            reason: String(err),
            dpsStat: 'CombinedDPS',
            itemName: nextParsed.name,
            unsupportedMods: [],
            slots: [],
          });
        })
        .finally(() => {
          if (mountedRef.current && pob2Seq === pob2ReqRef.current) setPob2Loading(false);
        });
    },
    []
  );

  // Reset filters & kick off live PoB2 delta whenever parsed item changes
  useEffect(() => {
    ++pob2ReqRef.current;
    pob2TranslatedKeyRef.current = '';
    setPob2Result(null);
    setPob2SelectedSlot(null);
    setPob2EquippedFlash(null);
    setPob2EquipError(null);
    setPob2Equipping(false);
    setCraftDrawerOpen(false);

    if (!parsedItem) {
      matchedLocaleKeyRef.current = '';
      setModFilters([]);
      setExactRollMode(false);
      setIncludeDps(false);
      setIncludePdps(false);
      setIncludeEdps(false);
      setPob2Loading(false);
      return;
    }

    const plan = computeWeaponDpsFilterPlan(parsedItem);
    setExactRollMode(false);
    setUseBaseType(
      parsedItem.rarity === 'Unique' ||
        parsedItem.rarity === 'Normal' ||
        parsedItem.rarity === 'Gem' ||
        parsedItem.rarity === 'Currency'
    );
    setIncludeIlvl(Boolean(parsedItem.itemLevel && parsedItem.itemLevel >= 81));
    setIncludeSockets(Boolean(parsedItem.sockets && parsedItem.sockets >= 2));
    setIncludeDef(
      Boolean(
        (parsedItem.defenses.energyShield ?? 0) > 120 ||
          (parsedItem.defenses.evasion ?? 0) > 350 ||
          (parsedItem.defenses.armour ?? 0) > 350
      )
    );
    setIncludeSpirit(Boolean(parsedItem.spirit && parsedItem.spirit >= 40));
    setCorruptedFilter(parsedItem.corrupted ? 'yes' : 'any');
    setIncludeDps(plan.useTotalDps);
    setIncludePdps(plan.usePhysicalDps);
    setIncludeEdps(plan.useElementalDps);

    matchedLocaleKeyRef.current = statIndex ? `${rawClip}::${statLoadedKeyRef.current}` : '';
    setModFilters(
      matchItemModsToTrade2Stats(parsedItem, statIndex, {
        dpsFilterActive: plan.useTotalDps || plan.usePhysicalDps || plan.useElementalDps,
      })
    );

    const wsCheck = evaluateWaystoneItem(
      parsedItem,
      waystoneProfile.archetype,
      waystoneProfile.fatalModIds
    );
    if (isEquippableItem(parsedItem, wsCheck.isWaystone)) {
      runPob2Compare(rawClip, parsedItem, statIndex);
    } else {
      setPob2Loading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsedItem]);

  // Rematch non-EN mods & re-run PoB2 EN translation whenever statIndex finishes loading or locales expand
  useEffect(() => {
    if (!parsedItem || !statIndex || !rawClip) return;
    const loadedKey = `${rawClip}::${statLoadedKeyRef.current}`;
    if (matchedLocaleKeyRef.current !== loadedKey) {
      matchedLocaleKeyRef.current = loadedKey;
      const plan = computeWeaponDpsFilterPlan(parsedItem);
      setModFilters(
        matchItemModsToTrade2Stats(parsedItem, statIndex, {
          dpsFilterActive: plan.useTotalDps || plan.usePhysicalDps || plan.useElementalDps,
        })
      );
    }
    if (
      parsedItem.clientLocale !== 'en' &&
      pob2TranslatedKeyRef.current !== loadedKey &&
      isEquippableItem(parsedItem, Boolean(waystoneEval?.isWaystone))
    ) {
      const tr = translateClipboardItemToEnglishForPob2(parsedItem, statIndex);
      if (tr.verified) {
        runPob2Compare(rawClip, parsedItem, statIndex);
      }
    }
  }, [parsedItem, rawClip, statIndex, waystoneEval?.isWaystone, runPob2Compare]);

  const tradeAnalytics = useMemo(() => {
    if (!tradeResult || tradeResult.listings.length === 0) return null;
    const rates = alvaOverview?.coreRates ?? {
      exaltedPerDivine: 220,
      chaosPerDivine: 24,
      exaltedPerChaos: 9.2,
    };
    return analyzeTrade2Listings(tradeResult.listings, rates, alvaOverview);
  }, [tradeResult, alvaOverview]);

  const activePob2Slot = useMemo(() => {
    if (!pob2Result?.ok || pob2Result.slots.length === 0) return null;
    return pob2Result.slots.find((s) => s.slot === pob2SelectedSlot) ?? pob2Result.slots[0] ?? null;
  }, [pob2Result, pob2SelectedSlot]);

  const effectivePob2Weights = useMemo(() => {
    if (pob2ActiveBuild) {
      return mergeEffectiveBuildWeights(
        pob2StatWeights,
        pob2ActiveBuild.stats,
        pob2ActiveBuild.items
      );
    }
    return pob2StatWeights && Object.keys(pob2StatWeights.probes || {}).length > 0
      ? pob2StatWeights
      : null;
  }, [pob2StatWeights, pob2ActiveBuild]);

  const decisionVerdict = useMemo(() => {
    if (!parsedItem || waystoneEval?.isWaystone) return null;
    const exPerDiv = alvaOverview?.coreRates?.exaltedPerDivine || 220;
    const effectiveMedian = tradeAnalytics
      ? (tradeAnalytics.fairMedianVal ?? tradeAnalytics.medianVal)
      : null;
    const marketMedianDivine =
      tradeAnalytics && effectiveMedian !== null
        ? tradeAnalytics.displayCurrency === 'divine'
          ? effectiveMedian
          : effectiveMedian / exPerDiv
        : null;
    const marketMedianExalted =
      tradeAnalytics && effectiveMedian !== null
        ? tradeAnalytics.displayCurrency === 'exalted'
          ? effectiveMedian
          : effectiveMedian * exPerDiv
        : null;
    return computeItemDecisionVerdict({
      parsed: parsedItem,
      pob2Result,
      activeSlot: activePob2Slot,
      marketMedianExalted,
      marketMedianDivine,
      marketListingsTotal: tradeResult?.total ?? 0,
      alvaValueExalted: alvaMatch?.stackValueExalted ?? null,
      alvaValueDivine: alvaMatch?.stackValueDivine ?? null,
      statWeights: effectivePob2Weights,
      budgetDivine: upgradeBudgetDivine,
    });
  }, [
    parsedItem,
    waystoneEval,
    alvaOverview,
    pob2Result,
    activePob2Slot,
    tradeAnalytics,
    tradeResult,
    alvaMatch,
    effectivePob2Weights,
    upgradeBudgetDivine,
  ]);

  const craftPlan = useMemo(() => {
    if (!parsedItem || waystoneEval?.isWaystone) return null;
    const exPerDiv = alvaOverview?.coreRates?.exaltedPerDivine || 220;
    const effectiveMedian = tradeAnalytics
      ? (tradeAnalytics.fairMedianVal ?? tradeAnalytics.medianVal)
      : null;
    const marketMedianDivine =
      tradeAnalytics && effectiveMedian !== null
        ? tradeAnalytics.displayCurrency === 'divine'
          ? effectiveMedian
          : effectiveMedian / exPerDiv
        : null;
    return buildItemCraftPlan({
      parsed: parsedItem,
      alvaOverview,
      statWeights: effectivePob2Weights,
      targetSlot: activePob2Slot?.slot ?? decisionVerdict?.targetSlot,
      marketMedianDivine,
      budgetDivine: upgradeBudgetDivine,
    });
  }, [
    parsedItem,
    waystoneEval,
    alvaOverview,
    tradeAnalytics,
    effectivePob2Weights,
    activePob2Slot,
    decisionVerdict,
    upgradeBudgetDivine,
  ]);

  const slotWeightedUpgrade = useMemo(() => {
    if (!parsedItem || !pob2ActiveBuild || waystoneEval?.isWaystone) return null;
    if (parsedItem.rarity === 'Currency' || parsedItem.rarity === 'Gem') return null;
    const mapped = mapTradeCategoryToSlot(parsedItem.tradeCategory);
    const slotName = activePob2Slot?.slot ?? mapped?.slot;
    if (!slotName) return null;
    const budget =
      typeof upgradeBudgetDivine === 'number' &&
      Number.isFinite(upgradeBudgetDivine) &&
      upgradeBudgetDivine > 0
        ? upgradeBudgetDivine
        : 2;
    const tradeLoc: Trade2Locale = locale === 'fr' ? 'fr' : 'en';
    return buildWeightedSlotUpgradeQuery(
      {
        slot: slotName,
        trade2Category: parsedItem.tradeCategory,
        baseType: parsedItem.baseType,
      },
      pob2ActiveBuild.stats,
      pob2ActiveBuild.level,
      league,
      budget,
      effectivePob2Weights,
      'balanced',
      tradeLoc,
      pob2ActiveBuild.items
    );
  }, [
    parsedItem,
    pob2ActiveBuild,
    waystoneEval,
    activePob2Slot,
    upgradeBudgetDivine,
    locale,
    league,
    effectivePob2Weights,
  ]);

  const handleReadClipboard = async () => {
    try {
      const txt = await readClipboardText();
      if (txt.trim()) {
        setRawClip(txt);
      }
    } catch (err) {
      setTradeError(String(err));
    }
  };

  const handleTrade2Search = useCallback(
    async (forceRefresh = false) => {
      if (!parsedItem) return;
      const reqToken = `main-${Date.now()}-${++reqSeqRef.current}`;
      activeReqTokenRef.current = reqToken;
      setTradeLoading(true);
      setTradeProgress(null);
      setTradeError(null);
      setTradeResult(null);
      try {
        const payload = buildAdvancedTrade2Payload(parsedItem, {
          listingMode,
          useBaseType,
          useCategory: Boolean(parsedItem.tradeCategory),
          includeItemLevel: includeIlvl,
          includeSockets,
          includeDps,
          includePhysicalDps: includePdps,
          includeElementalDps: includeEdps,
          includeDefenses: includeDef,
          includeSpirit,
          corruptedFilter,
          collapseByAccount: true,
          modFilters,
        });
        const res = await queryTrade2PriceCheck(league, payload, {
          reqId: reqToken,
          forceRefresh,
          searchLocale: parsedItem.clientLocale,
        });
        if (!mountedRef.current || reqToken !== activeReqTokenRef.current || res.superseded) return;
        setTradeResult(res);
        setTradeProgress(null);
      } catch (err) {
        if (mountedRef.current && reqToken === activeReqTokenRef.current) {
          setTradeError(String(err));
        }
      } finally {
        if (mountedRef.current && reqToken === activeReqTokenRef.current) {
          setTradeLoading(false);
        }
      }
    },
    [
      parsedItem,
      listingMode,
      useBaseType,
      includeIlvl,
      includeSockets,
      includeDps,
      includePdps,
      includeEdps,
      includeDef,
      includeSpirit,
      corruptedFilter,
      modFilters,
      league,
    ]
  );

  const handleEquipSlot = useCallback(
    (targetSlot: string) => {
      if (!parsedItem || !pob2Result) return;
      const seqSnapshot = pob2ReqRef.current;
      ownEquipUntilRef.current = Date.now() + 2500;
      setPob2EquipError(null);
      setPob2Equipping(true);
      void equipLocalPob2Item({
        slot: targetSlot,
        itemName: parsedItem.name,
        rawItemText: rawClip,
        weaponSet: pob2Result.weaponSet ?? null,
        translatedText:
          parsedItem.clientLocale !== 'en' && pob2Translation?.verified
            ? pob2Translation.translatedText
            : null,
      })
        .then(() => {
          if (!mountedRef.current || seqSnapshot !== pob2ReqRef.current) return;
          setPob2EquippedFlash(targetSlot);
          if (equipFlashTimerRef.current !== null) {
            window.clearTimeout(equipFlashTimerRef.current);
          }
          equipFlashTimerRef.current = window.setTimeout(() => {
            setPob2EquippedFlash(null);
            equipFlashTimerRef.current = null;
          }, 1800);
        })
        .catch((err) => {
          ownEquipUntilRef.current = 0;
          if (mountedRef.current && seqSnapshot === pob2ReqRef.current) {
            setPob2EquipError(String(err));
          }
        })
        .finally(() => {
          if (mountedRef.current && seqSnapshot === pob2ReqRef.current) {
            setPob2Equipping(false);
          }
        });
    },
    [parsedItem, pob2Result, rawClip, pob2Translation]
  );

  const handleCopyWhisper = useCallback((listingId: string, text: string) => {
    void copyClipboardText(text).catch(() => {});
    setCopiedListingId(listingId);
    if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedListingId((cur) => (cur === listingId ? null : cur));
      copiedTimerRef.current = null;
    }, 1400);
  }, []);

  const accent = rarityAccent(parsedItem?.rarity || 'Unknown');

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-[#111110] p-4 text-xs text-[#ece9e2]">
      {/* Header Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-[14px] font-semibold text-[#ece9e2]">
            {t.priceCheck.title}
          </h1>
          <span className="hidden rounded-md border border-[rgba(245,240,230,0.08)] bg-[#131311] px-2 py-0.5 font-mono-num text-[10.5px] text-[#938e85] md:inline">
            {statsCount > 0
              ? `${statsCount} stats Trade2`
              : isFr
                ? 'Chargement stats…'
                : 'Loading stats…'}
          </span>
          {onOpenSession && (
            <button
              type="button"
              onClick={onOpenSession}
              className="nx-btn flex h-7 items-center gap-1.5 px-2.5 text-[11px]"
            >
              <Activity className="h-3 w-3 text-[#4eae80]" />
              <span>{t.priceCheck.tabSession}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={league}
            onChange={(e) => onLeagueChange(e.target.value as AlvaLeague)}
            className="nx-select h-8 px-2.5 text-[12px]"
          >
            {ALVA_LEAGUES.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              void triggerQuickPriceCheck(rawClip.trim() || SAMPLE_RARE_WEAPON).catch(() => {})
            }
            className="nx-btn flex h-8 items-center gap-1.5 px-2.5 text-[11.5px]"
          >
            <Zap className="h-3.5 w-3.5 text-[#c99c5e]" />
            Popup ({priceCheckHotkey})
          </button>

          <button
            type="button"
            onClick={() => void handleReadClipboard()}
            className="nx-btn-primary flex h-8 items-center gap-1.5 px-3 text-[11.5px]"
          >
            <Clipboard className="h-3.5 w-3.5" />
            {t.priceCheck.readClipboard}
          </button>

          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              title={isFr ? 'Paramètres Price Check & Raccourcis' : 'Price Check & Hotkey Settings'}
              aria-label="Settings"
              className="nx-btn flex h-8 w-8 items-center justify-center p-0"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 overflow-y-auto lg:grid-cols-12">
        {/* Left Column (5/12): Clipboard Input, Parsed Item, Verdict, PoB2 Delta & Mod Matrix */}
        <div className="flex flex-col space-y-3 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-4 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#b5b0a6]">
              {isFr
                ? `Presse-papiers (Ctrl+C ou ${priceCheckHotkey} en jeu)`
                : `Clipboard input (Ctrl+C or ${priceCheckHotkey} in PoE2)`}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setRawClip(SAMPLE_DIVINE)}
                className="rounded-md border border-[rgba(245,240,230,0.09)] px-2 py-0.5 text-[10.5px] text-[#938e85] transition-colors hover:border-[#c99c5e]/45 hover:text-[#ece9e2]"
              >
                {t.priceCheck.loadSampleCurrency}
              </button>
              <button
                type="button"
                onClick={() => setRawClip(SAMPLE_RARE_WEAPON)}
                className="rounded-md border border-[rgba(245,240,230,0.09)] px-2 py-0.5 text-[10.5px] text-[#938e85] transition-colors hover:border-[#c99c5e]/45 hover:text-[#ece9e2]"
              >
                {t.priceCheck.loadSampleRare}
              </button>
              <button
                type="button"
                onClick={() => setRawClip(SAMPLE_WAYSTONE)}
                className="rounded-md border border-[rgba(245,240,230,0.09)] px-2 py-0.5 text-[10.5px] text-[#938e85] transition-colors hover:border-[#d85c5c]/45 hover:text-[#f0a5a5]"
              >
                T15 Waystone
              </button>
            </div>
          </div>

          <textarea
            value={rawClip}
            onChange={(e) => setRawClip(e.target.value)}
            rows={4}
            placeholder={t.priceCheck.pastePlaceholder}
            className="nx-input w-full p-2.5 font-mono-num text-[11px] leading-relaxed text-[#ece9e2] placeholder:text-[#747068]"
          />

          {/* Recent History Strip */}
          {history.length > 1 && (
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 text-[10px]">
              <History className="h-3 w-3 shrink-0 text-[#747068]" />
              {history.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => setRawClip(h.raw)}
                  className={`max-w-[130px] shrink-0 truncate rounded-md border px-2 py-0.5 transition-colors ${
                    h.raw === rawClip
                      ? 'border-[#c99c5e]/50 bg-[#c99c5e]/16 text-[#eed49f]'
                      : 'border-[rgba(245,240,230,0.08)] text-[#938e85] hover:border-[rgba(245,240,230,0.2)] hover:text-[#ece9e2]'
                  }`}
                >
                  {h.label}
                </button>
              ))}
            </div>
          )}

          {/* Parsed Item Card */}
          {parsedItem && (
            <div className={`rounded-lg border bg-[#131311] p-3.5 ${accent.border}`}>
              <div className="border-b border-[rgba(245,240,230,0.08)] pb-2.5 text-center">
                <div className="text-[10.5px] text-[#938e85]">
                  {parsedItem.itemClass} · {parsedItem.rarity}
                </div>
                <div className={`mt-0.5 font-display text-[15px] font-semibold ${accent.text}`}>
                  {parsedItem.name}
                </div>
                {parsedItem.baseType && parsedItem.baseType !== parsedItem.name && (
                  <div className="text-[12px] text-[#b5b0a6]">{parsedItem.baseType}</div>
                )}
                {researchLinks && (
                  <div className="mt-2 flex items-center justify-center gap-1.5 text-[10.5px]">
                    <button
                      type="button"
                      onClick={() => void openPoeUrl(researchLinks.poe2dbUrl).catch(() => {})}
                      className="rounded-md border border-[rgba(245,240,230,0.1)] px-2 py-0.5 text-[#b5b0a6] transition-colors hover:border-[#c99c5e]/50 hover:text-[#ece9e2]"
                    >
                      PoE2DB ↗
                    </button>
                    <button
                      type="button"
                      onClick={() => void openPoeUrl(researchLinks.wikiUrl).catch(() => {})}
                      className="rounded-md border border-[rgba(245,240,230,0.1)] px-2 py-0.5 text-[#b5b0a6] transition-colors hover:border-[#c99c5e]/50 hover:text-[#ece9e2]"
                    >
                      PoE2Wiki ↗
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void openPoeUrl(researchLinks.craftOfExileUrl).catch(() => {})
                      }
                      className="rounded-md border border-[rgba(245,240,230,0.1)] px-2 py-0.5 text-[#b5b0a6] transition-colors hover:border-[#c99c5e]/50 hover:text-[#ece9e2]"
                    >
                      Craft of Exile ↗
                    </button>
                  </div>
                )}
              </div>

              {/* Affix & Crafting Potential Strip */}
              {parsedItem.affixSummary?.hasAdvancedData && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 font-mono-num text-[10px]">
                  <span className="rounded-md border border-[rgba(245,240,230,0.1)] bg-[#1a1a18] px-2 py-0.5 text-[#b5b0a6]">
                    {parsedItem.affixSummary.prefixes}/{parsedItem.affixSummary.maxPrefixes}P ·{' '}
                    {parsedItem.affixSummary.suffixes}/{parsedItem.affixSummary.maxSuffixes}S
                  </span>
                  {parsedItem.affixSummary.openPrefixes > 0 && (
                    <span className="rounded-md border border-[#4eae80]/40 bg-[#4eae80]/12 px-2 py-0.5 font-medium text-[#7fd1a8]">
                      +{parsedItem.affixSummary.openPrefixes} Open Prefix
                    </span>
                  )}
                  {parsedItem.affixSummary.openSuffixes > 0 && (
                    <span className="rounded-md border border-[#6b9bc3]/40 bg-[#6b9bc3]/12 px-2 py-0.5 font-medium text-[#9bc4e6]">
                      +{parsedItem.affixSummary.openSuffixes} Open Suffix
                    </span>
                  )}
                  {parsedItem.affixSummary.t1Count > 0 && (
                    <span className="rounded-md border border-[#c99c5e]/50 bg-[#c99c5e]/16 px-2 py-0.5 font-semibold text-[#eed49f]">
                      {parsedItem.affixSummary.t1Count}× T1
                    </span>
                  )}
                </div>
              )}

              {/* Decision Verdict & Craft Advisor (Full Parity with Popup) */}
              <DecisionVerdictCard
                decisionVerdict={decisionVerdict}
                craftPlan={craftPlan}
                slotWeightedUpgrade={slotWeightedUpgrade}
                craftDrawerOpen={craftDrawerOpen}
                onToggleCraftDrawer={() => setCraftDrawerOpen((v) => !v)}
                isFr={isFr}
              />

              {/* PoB2 Headless Build Delta + Local Equip (Full Parity with Popup) */}
              {parsedItem.rarity !== 'Currency' &&
                parsedItem.rarity !== 'Gem' &&
                !waystoneEval?.isWaystone && (
                  <Pob2DeltaStrip
                    parsed={parsedItem}
                    pob2Loading={pob2Loading}
                    pob2Result={pob2Result}
                    activePob2Slot={activePob2Slot}
                    pob2ActiveBuild={pob2ActiveBuild}
                    pob2Translation={pob2Translation}
                    statIndexLoaded={statIndex !== null}
                    pob2Equipping={pob2Equipping}
                    pob2EquippedFlash={pob2EquippedFlash}
                    pob2EquipError={pob2EquipError}
                    isFr={isFr}
                    onSelectSlot={setPob2SelectedSlot}
                    onEquipSlot={handleEquipSlot}
                  />
                )}

              {/* Interactive Query Filter Chips */}
              <div className="mt-2.5 flex flex-wrap gap-1.5 font-mono-num text-[10.5px]">
                {parsedItem.stackSize && (
                  <span className="rounded-md border border-[#c99c5e]/35 bg-[#c99c5e]/12 px-2 py-0.5 text-[#eed49f]">
                    Stack: {parsedItem.stackSize.current}/{parsedItem.stackSize.max}
                  </span>
                )}
                {parsedItem.areaLevel !== undefined && (
                  <span className="rounded-md border border-[#c99c5e]/35 bg-[#c99c5e]/12 px-2 py-0.5 text-[#eed49f]">
                    Area {parsedItem.areaLevel}
                  </span>
                )}
                {parsedItem.unidentified && (
                  <span className="rounded-md border border-[#d85c5c]/40 bg-[#d85c5c]/14 px-2 py-0.5 text-[#f0a5a5]">
                    {isFr ? 'Non identifié' : 'Unidentified'}
                  </span>
                )}
                {parsedItem.rarity !== 'Currency' && (
                  <button
                    type="button"
                    onClick={() => setUseBaseType((v) => !v)}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      useBaseType
                        ? 'border-[#c99c5e]/50 bg-[#c99c5e]/16 text-[#eed49f]'
                        : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                    }`}
                  >
                    {useBaseType
                      ? isFr
                        ? 'Base exacte'
                        : 'Exact Base'
                      : isFr
                        ? 'Toute base'
                        : 'Any Base'}
                  </button>
                )}
                {parsedItem.itemLevel !== undefined && (
                  <button
                    type="button"
                    onClick={() => setIncludeIlvl((v) => !v)}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      includeIlvl
                        ? 'border-[#c99c5e]/50 bg-[#c99c5e]/16 text-[#eed49f]'
                        : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                    }`}
                  >
                    iLvl {parsedItem.itemLevel}
                  </button>
                )}
                {weaponArchetype !== 'none' && (
                  <span
                    className={`rounded-md border px-2 py-0.5 capitalize ${
                      weaponArchetype === 'caster'
                        ? 'border-[#9b7bc4]/40 bg-[#9b7bc4]/12 text-[#c7b0e8]'
                        : 'border-[#d69a47]/40 bg-[#d69a47]/12 text-[#ecc280]'
                    }`}
                  >
                    {weaponArchetype}
                  </span>
                )}
                {parsedItem.offense.totalDps !== undefined && (
                  <button
                    type="button"
                    onClick={() => setIncludeDps((v) => !v)}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      includeDps
                        ? 'border-[#d69a47]/50 bg-[#d69a47]/16 text-[#ecc280]'
                        : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                    }`}
                  >
                    DPS {parsedItem.offense.q20TotalDps ?? parsedItem.offense.totalDps}
                    {parsedItem.offense.q20TotalDps ? ' Q20' : ''}
                  </button>
                )}
                {(parsedItem.offense.q20PhysicalDps ?? parsedItem.offense.physicalDps ?? 0) > 50 && (
                  <button
                    type="button"
                    onClick={() => setIncludePdps((v) => !v)}
                    title={`pDPS (${Math.round((dpsPlan?.physicalShare ?? 0) * 100)}%)`}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      includePdps
                        ? 'border-[#d97b38]/50 bg-[#d97b38]/16 text-[#f0b484]'
                        : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                    }`}
                  >
                    pDPS {parsedItem.offense.q20PhysicalDps ?? parsedItem.offense.physicalDps}
                  </button>
                )}
                {parsedItem.offense.elementalDps !== undefined &&
                  parsedItem.offense.elementalDps > 50 && (
                    <button
                      type="button"
                      onClick={() => setIncludeEdps((v) => !v)}
                      className={`rounded-md border px-2 py-0.5 transition-colors ${
                        includeEdps
                          ? 'border-[#6b9bc3]/50 bg-[#6b9bc3]/16 text-[#9bc4e6]'
                          : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                      }`}
                    >
                      eDPS {parsedItem.offense.elementalDps}
                    </button>
                  )}
                {(parsedItem.defenses.energyShield ||
                  parsedItem.defenses.evasion ||
                  parsedItem.defenses.armour) && (
                  <button
                    type="button"
                    onClick={() => setIncludeDef((v) => !v)}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      includeDef
                        ? 'border-[#6b9bc3]/50 bg-[#6b9bc3]/16 text-[#9bc4e6]'
                        : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                    }`}
                  >
                    {parsedItem.defenses.energyShield
                      ? `ES ${parsedItem.defenses.q20EnergyShield ?? parsedItem.defenses.energyShield}`
                      : parsedItem.defenses.evasion
                        ? `EV ${parsedItem.defenses.q20Evasion ?? parsedItem.defenses.evasion}`
                        : `AR ${parsedItem.defenses.q20Armour ?? parsedItem.defenses.armour}`}
                  </button>
                )}
                {parsedItem.spirit !== undefined && (
                  <button
                    type="button"
                    onClick={() => setIncludeSpirit((v) => !v)}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      includeSpirit
                        ? 'border-[#d69a47]/45 bg-[#d69a47]/15 text-[#ecc280]'
                        : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                    }`}
                  >
                    Spirit {parsedItem.spirit}
                  </button>
                )}
                {parsedItem.sockets !== undefined && parsedItem.sockets > 0 && (
                  <button
                    type="button"
                    onClick={() => setIncludeSockets((v) => !v)}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      includeSockets
                        ? 'border-[#c99c5e]/50 bg-[#c99c5e]/16 text-[#eed49f]'
                        : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                    }`}
                  >
                    {parsedItem.sockets}S
                  </button>
                )}
                {parsedItem.rarity !== 'Currency' && (
                  <button
                    type="button"
                    onClick={() =>
                      setCorruptedFilter((c) => (c === 'any' ? 'no' : c === 'no' ? 'yes' : 'any'))
                    }
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      corruptedFilter === 'yes'
                        ? 'border-[#d85c5c]/45 bg-[#d85c5c]/15 text-[#f0a5a5]'
                        : corruptedFilter === 'no'
                          ? 'border-[#4eae80]/40 bg-[#4eae80]/14 text-[#7fd1a8]'
                          : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                    }`}
                  >
                    {corruptedFilter === 'any'
                      ? isFr
                        ? 'Corr : Tous'
                        : 'Corr: Any'
                      : corruptedFilter === 'yes'
                        ? isFr
                          ? 'Corrompu'
                          : 'Corrupted'
                        : isFr
                          ? 'Non corrompu'
                          : 'Uncorrupted'}
                  </button>
                )}
              </div>

              {/* Mod Filter Matrix */}
              <ModFilterMatrix
                modFilters={modFilters}
                exactRollMode={exactRollMode}
                statsCount={statsCount}
                isFr={isFr}
                compact={false}
                maxHeightClass="max-h-[300px]"
                onUpdateMods={(next) => setModFilters(next)}
                onAutoSelect={() => {
                  setExactRollMode(false);
                  setModFilters(
                    matchItemModsToTrade2Stats(parsedItem, statIndex, {
                      dpsFilterActive: includeDps || includePdps || includeEdps,
                    })
                  );
                }}
                onToggleExactMode={(nextExact, nextMods) => {
                  setExactRollMode(nextExact);
                  setModFilters(nextMods);
                }}
              />
            </div>
          )}
        </div>

        {/* Right Column (7/12): Waystone Radar, Instant Alva, Trade2 Query & Live Results */}
        <div className="flex flex-col space-y-3.5 lg:col-span-7">
          {waystoneEval?.isWaystone && (
            <WaystoneRadarCard
              waystoneEval={waystoneEval}
              waystoneProfile={waystoneProfile}
              onChangeProfile={setWaystoneProfile}
              sourceTag="main"
              isFr={isFr}
              rounded
            />
          )}

          {alvaMatch && (
            <div className="rounded-lg border border-[#c99c5e]/30 bg-[#1a1a18] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[#e5c799]">
                  <Coins className="h-4 w-4 text-[#c99c5e]" />
                  Alva Live ·{' '}
                  {getLocalizedItemName(resolveCatalogItem(alvaMatch.item.itemId), locale)}
                </span>
                <PriceCheckMiniSpark pts={alvaMatch.item.sparkline} />
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2.5 font-mono-num">
                <div className="rounded-md border border-[rgba(245,240,230,0.08)] bg-[#131311] px-3 py-2">
                  <div className="font-sans text-[10.5px] text-[#938e85]">
                    {isFr ? 'Prix unitaire' : 'Unit price'}
                  </div>
                  <div className="text-[14px] font-semibold text-[#ece9e2]">
                    {formatPrice(alvaMatch.item.priceInDivine)} Div
                  </div>
                  <div className="text-[10.5px] text-[#938e85]">
                    {formatPrice(alvaMatch.item.priceInExalted)} Ex
                  </div>
                </div>
                <div className="rounded-md border border-[#c99c5e]/35 bg-[#131311] px-3 py-2">
                  <div className="font-sans text-[10.5px] text-[#c99c5e]">
                    Stack ×{alvaMatch.stackCount}
                  </div>
                  <div className="text-[14px] font-semibold text-[#eed49f]">
                    {formatPrice(alvaMatch.stackValueDivine)} Div
                  </div>
                  <div className="text-[10.5px] text-[#938e85]">
                    {formatPrice(alvaMatch.stackValueExalted)} Ex
                  </div>
                </div>
                <div className="rounded-md border border-[rgba(245,240,230,0.08)] bg-[#131311] px-3 py-2">
                  <div className="font-sans text-[10.5px] text-[#938e85]">Vol 24h</div>
                  <div className="text-[14px] font-semibold text-[#ece9e2]">
                    {formatNumber(alvaMatch.item.volume24hDivine)} Div
                  </div>
                  <div
                    className={`text-[10.5px] ${
                      (alvaMatch.item.change24hPct ?? 0) >= 0 ? 'text-[#7fd1a8]' : 'text-[#f0a5a5]'
                    }`}
                  >
                    {alvaMatch.item.change24hPct !== null
                      ? `${alvaMatch.item.change24hPct >= 0 ? '+' : ''}${alvaMatch.item.change24hPct.toFixed(1)}%`
                      : '—'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Trade2 Search Panel */}
          <div className="flex min-h-[320px] flex-1 flex-col overflow-hidden rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(245,240,230,0.08)] bg-[#161614] px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <div className="nx-segment">
                  {(
                    [
                      ['securable', isFr ? 'Direct' : 'Instant'],
                      ['available', 'Online+'],
                      ['any', isFr ? 'Tous' : 'Any'],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setListingMode(mode)}
                      className={`rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        listingMode === mode
                          ? 'bg-[#252521] text-[#ece9e2]'
                          : 'text-[#938e85] hover:text-[#ece9e2]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {tradeResult && tradeResult.elapsedMs !== undefined && !tradeLoading && (
                  <span className="rounded border border-[rgba(245,240,230,0.09)] bg-[#131311] px-2 py-0.5 font-mono-num text-[10px] text-[#938e85]">
                    {tradeResult.cached ? 'Cache <1ms' : formatLatency(tradeResult.elapsedMs)}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {(tradeResult?.tradeUrl || tradeProgress?.tradeUrl) && (
                  <button
                    type="button"
                    onClick={() =>
                      void openPoeUrl((tradeResult?.tradeUrl || tradeProgress?.tradeUrl)!).catch(
                        () => {}
                      )
                    }
                    className="nx-btn flex h-7.5 items-center gap-1.5 px-2.5 text-[11px]"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Trade2
                  </button>
                )}
                <button
                  type="button"
                  disabled={!parsedItem || tradeLoading}
                  onClick={() => void handleTrade2Search(true)}
                  className="nx-btn-primary flex h-7.5 items-center gap-1.5 px-3 text-[11.5px] disabled:opacity-45"
                >
                  {tradeLoading ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  {isFr ? 'Rechercher Trade2' : 'Search Trade2'}
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto bg-[#131311]">
              {!parsedItem ? (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 p-6 text-center text-[#747068]">
                  <Search className="h-6 w-6 text-[#c99c5e]/70" />
                  <p className="text-[12.5px] font-medium text-[#b5b0a6]">
                    {isFr
                      ? `Copie un objet dans PoE2 (Ctrl+C ou ${priceCheckHotkey}) ou charge un exemple.`
                      : `Copy an item in PoE2 (Ctrl+C or ${priceCheckHotkey}) or load a sample item.`}
                  </p>
                  <p className="text-[11px]">
                    {isFr
                      ? 'Inclut le verdict 1s, le delta PoB2 headless, le Craft Advisor Alva et la recherche Trade2.'
                      : 'Includes 1s Decision Verdict, live PoB2 delta, Alva Craft Advisor, and live Trade2 search.'}
                  </p>
                </div>
              ) : !tradeLoading && !tradeResult && !tradeError ? (
                <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-3 p-6 text-center">
                  <p className="text-[12px] text-[#938e85]">
                    {isFr
                      ? 'Ajuste les filtres de mods à gauche puis clique sur « Rechercher Trade2 ».'
                      : 'Tune mod filters on the left, then click "Search Trade2" for live listings.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleTrade2Search(false)}
                    className="nx-btn-gold flex h-8 items-center gap-1.5 px-4 text-[12px]"
                  >
                    <Search className="h-3.5 w-3.5" />
                    {isFr ? 'Lancer la recherche Trade2' : 'Run Trade2 Price Check'}
                  </button>
                </div>
              ) : (
                <Trade2ResultsList
                  tradeResult={tradeResult}
                  analytics={tradeAnalytics}
                  loading={tradeLoading}
                  progress={tradeProgress}
                  error={tradeError}
                  copiedListingId={copiedListingId}
                  locale={locale}
                  onRetry={() => void handleTrade2Search(true)}
                  onCopyWhisper={handleCopyWhisper}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
