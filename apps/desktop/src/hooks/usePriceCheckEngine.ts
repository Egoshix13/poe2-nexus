import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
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
  getWeaponArchetype,
  mapTradeCategoryToSlot,
  matchAlvaPriceCheck,
  matchItemModsToTrade2Stats,
  mergeEffectiveBuildWeights,
  parsePoe2ClipboardItem,
  translateClipboardItemToEnglishForPob2,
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
  compareItemWithPob2,
  copyClipboardText,
  equipLocalPob2Item,
  fetchDualTrade2Stats,
  getActivePob2Build,
  loadSettings,
  mergeSettings,
  queryTrade2PriceCheck,
  subscribeTauriEvent,
  type DesktopAppSettings,
} from '../lib/bridge';
import {
  clearPriceCheckHistory,
  loadPriceCheckHistory,
  recordPriceCheckHistory,
  removePriceCheckHistoryEntry,
  subscribePriceCheckHistory,
  updatePriceCheckHistoryEstimate,
  updatePriceCheckHistoryPob2,
  type PriceCheckHistoryEntry,
} from '../lib/priceCheckHistory';
import {
  LS_WAYSTONE_PROFILE,
  loadWaystoneProfile,
  type SavedWaystoneProfile,
} from '../lib/waystoneProfile';
import {
  isAlvaEligibleCandidate,
  isEquippableItem,
} from '../components/pricecheck/priceCheckUtils';

export interface PriceCheckFilterOpts {
  mode: Trade2ListingMode;
  base: boolean;
  ilvl: boolean;
  socks: boolean;
  dps: boolean;
  pdps: boolean;
  edps: boolean;
  def: boolean;
  spirit: boolean;
  corr: 'any' | 'yes' | 'no';
}

interface UsePriceCheckEngineOptions {
  /** 'main' runs Trade2 only when triggered manually; 'popup' auto-queries on item capture & filter changes. */
  mode: 'main' | 'popup';
  league: string;
  alvaOverview: AlvaOverviewPayload | null;
  locale: Locale;
  /** Optional external settings override (e.g. popup window manages full settings + Alva warmup). */
  externalSettings?: DesktopAppSettings;
  /** Optional promise ref for cold-start Alva warmup (popup mode). */
  alvaLoadPromiseRef?: RefObject<Promise<AlvaOverviewPayload | null> | null>;
}

/**
 * Shared Price Check engine powering both the full-tab `PriceCheckView` and the
 * `Ctrl+E` floating `PriceCheckPopup`: Trade2 stats/search, PoB2 headless delta,
 * Decision Verdict, Craft Advisor, Waystone Radar, Weighted Upgrade query, and
 * cross-window persistent history.
 */
export function usePriceCheckEngine({
  mode,
  league,
  alvaOverview,
  locale,
  externalSettings,
  alvaLoadPromiseRef,
}: UsePriceCheckEngineOptions) {
  const autoQuery = mode === 'popup';
  const [rawText, setRawTextState] = useState('');
  const [nonPoeClipboardHint, setNonPoeClipboardHint] = useState(false);
  const [history, setHistory] = useState<PriceCheckHistoryEntry[]>(() => loadPriceCheckHistory());
  const [statIndex, setStatIndex] = useState<Trade2StatIndex | null>(null);
  const [statsCount, setStatsCount] = useState(0);
  const [waystoneProfile, setWaystoneProfile] = useState<SavedWaystoneProfile>(() =>
    loadWaystoneProfile()
  );
  const [upgradeBudgetDivine, setUpgradeBudgetDivine] = useState(
    externalSettings?.upgradeBudgetDivine ?? DEFAULT_SETTINGS.upgradeBudgetDivine
  );

  // Interactive query filters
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
  const [modFilters, setModFilters] = useState<MatchedModFilter[]>([]);
  const [exactRollMode, setExactRollMode] = useState(false);

  // Trade2 state
  const [tradeResult, setTradeResult] = useState<Trade2PriceCheckResult | null>(null);
  const [tradeProgress, setTradeProgress] = useState<Trade2SearchProgressEvent | null>(null);
  const [tradeLoading, setTradeLoading] = useState(false);
  const [pendingRequery, setPendingRequery] = useState(false);
  const [tradeError, setTradeError] = useState<string | null>(null);
  const [copiedListingId, setCopiedListingId] = useState<string | null>(null);

  // PoB2 state
  const [pob2ActiveBuild, setPob2ActiveBuild] = useState<Pob2BuildDetail | null>(null);
  const [pob2StatWeights, setPob2StatWeights] = useState<Pob2BuildStatWeights | null>(null);
  const [pob2Result, setPob2Result] = useState<Pob2ComparisonResult | null>(null);
  const [pob2Loading, setPob2Loading] = useState(false);
  const [pob2SelectedSlot, setPob2SelectedSlot] = useState<string | null>(null);
  const [pob2EquippedFlash, setPob2EquippedFlash] = useState<string | null>(null);
  const [pob2Equipping, setPob2Equipping] = useState(false);
  const [pob2EquipError, setPob2EquipError] = useState<string | null>(null);
  const [craftDrawerOpen, setCraftDrawerOpen] = useState(false);

  const mountedRef = useRef(true);
  const settingsRef = useRef<DesktopAppSettings>(
    externalSettings ?? mergeSettings(DEFAULT_SETTINGS)
  );
  const leagueRef = useRef(league);
  leagueRef.current = league;
  const alvaRef = useRef(alvaOverview);
  alvaRef.current = alvaOverview;
  const statIndexRef = useRef(statIndex);
  statIndexRef.current = statIndex;
  const pob2BuildRef = useRef<Pob2BuildDetail | null>(null);
  pob2BuildRef.current = pob2ActiveBuild;
  const effectivePob2WeightsRef = useRef<Pob2BuildStatWeights | null>(null);
  const modFiltersRef = useRef(modFilters);
  modFiltersRef.current = modFilters;
  const listingModeRef = useRef(listingMode);
  listingModeRef.current = listingMode;

  const filterOptsRef = useRef({
    base: useBaseType,
    ilvl: includeIlvl,
    socks: includeSockets,
    dps: includeDps,
    pdps: includePdps,
    edps: includeEdps,
    def: includeDef,
    spirit: includeSpirit,
    corr: corruptedFilter,
  });
  filterOptsRef.current = {
    base: useBaseType,
    ilvl: includeIlvl,
    socks: includeSockets,
    dps: includeDps,
    pdps: includePdps,
    edps: includeEdps,
    def: includeDef,
    spirit: includeSpirit,
    corr: corruptedFilter,
  };

  const reqSeqRef = useRef(0);
  const activeReqTokenRef = useRef('');
  const debounceRef = useRef<number | null>(null);
  const evalSeqRef = useRef(0);
  const statLoadSeqRef = useRef(0);
  const statsLoadPromiseRef = useRef<Promise<Trade2StatIndex | null> | null>(null);
  const statLocaleKeyRef = useRef('');
  const statLoadedKeyRef = useRef('');
  const matchedLocaleKeyRef = useRef('');
  const pob2ReqRef = useRef(0);
  const pob2TranslatedKeyRef = useRef('');
  const pob2BuildSyncSeqRef = useRef(0);
  const ownEquipUntilRef = useRef(0);
  const copiedTimerRef = useRef<number | null>(null);
  const equipFlashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!externalSettings) return;
    settingsRef.current = externalSettings;
    setUpgradeBudgetDivine(externalSettings.upgradeBudgetDivine);
  }, [externalSettings]);

  useEffect(() => {
    mountedRef.current = true;
    const unsubHistory = subscribePriceCheckHistory(setHistory);
    return () => {
      mountedRef.current = false;
      unsubHistory();
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      if (equipFlashTimerRef.current !== null) window.clearTimeout(equipFlashTimerRef.current);
    };
  }, []);

  const loadStatsForLocales = useCallback((rawLocales: unknown) => {
    const list = Array.isArray(rawLocales)
      ? (rawLocales as Array<'en' | 'fr' | 'de' | 'es' | 'ru' | 'pt' | 'ko'>)
      : [];
    const key = Array.from(new Set(['en', 'fr', ...list]))
      .sort()
      .join(',');
    if (key === statLocaleKeyRef.current) return;
    statLocaleKeyRef.current = key;
    const seq = ++statLoadSeqRef.current;

    const p = fetchDualTrade2Stats(false, list)
      .then((entries) => {
        if (mountedRef.current && seq === statLoadSeqRef.current && entries.length > 0) {
          const built = buildTrade2StatIndex(entries);
          statLoadedKeyRef.current = key;
          statIndexRef.current = built;
          setStatsCount(entries.length);
          setStatIndex(built);
          return built;
        }
        if (mountedRef.current && seq === statLoadSeqRef.current) {
          statLocaleKeyRef.current = statLoadedKeyRef.current;
        }
        return statIndexRef.current;
      })
      .catch(() => {
        if (mountedRef.current && seq === statLoadSeqRef.current) {
          statLocaleKeyRef.current = statLoadedKeyRef.current;
        }
        return statIndexRef.current;
      });
    statsLoadPromiseRef.current = p;
  }, []);

  // Bootstrap multi-locale stats, active PoB2 build, and live Tauri events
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

    void loadSettings()
      .then((s) => {
        if (!active) return;
        settingsRef.current = s;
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
      const merged = mergeSettings(raw, settingsRef.current);
      settingsRef.current = merged;
      setUpgradeBudgetDivine(merged.upgradeBudgetDivine);
      loadStatsForLocales(merged.tradeStatsLocales);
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
  }, [loadStatsForLocales]);

  // Cancel stale Trade2 queries whenever league switches
  useEffect(() => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setPendingRequery(false);
    activeReqTokenRef.current = '';
    setTradeLoading(false);
    setTradeProgress(null);
    setTradeError(null);
    setTradeResult(null);
  }, [league]);

  const parsed = useMemo(() => parsePoe2ClipboardItem(rawText), [rawText]);
  const pob2Translation = useMemo(
    () => (parsed ? translateClipboardItemToEnglishForPob2(parsed, statIndex) : null),
    [parsed, statIndex]
  );
  const weaponArchetype = useMemo(
    () => (parsed ? getWeaponArchetype(parsed.tradeCategory) : 'none'),
    [parsed]
  );
  const dpsPlan = useMemo(
    () => (parsed ? computeWeaponDpsFilterPlan(parsed) : null),
    [parsed]
  );
  const alvaMatch = useMemo(
    () => (parsed ? matchAlvaPriceCheck(parsed, alvaOverview) : null),
    [parsed, alvaOverview]
  );
  const waystoneEval = useMemo(
    () =>
      parsed
        ? evaluateWaystoneItem(parsed, waystoneProfile.archetype, waystoneProfile.fatalModIds)
        : null,
    [parsed, waystoneProfile]
  );
  const researchLinks = useMemo(
    () => (parsed ? buildItemResearchLinks(parsed, locale) : null),
    [parsed, locale]
  );

  const runTrade2Query = useCallback(
    async (
      item: NonNullable<ReturnType<typeof parsePoe2ClipboardItem>>,
      mods: readonly MatchedModFilter[],
      opts: PriceCheckFilterOpts,
      forceRefresh = false
    ) => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      setPendingRequery(false);
      const prefix = autoQuery ? 'pop' : 'main';
      const reqToken = `${prefix}-${++reqSeqRef.current}-${Date.now()}`;
      activeReqTokenRef.current = reqToken;
      setTradeLoading(true);
      setTradeProgress(null);
      setTradeError(null);
      if (!autoQuery) setTradeResult(null);
      try {
        const payload = buildAdvancedTrade2Payload(item, {
          listingMode: opts.mode,
          useBaseType: opts.base,
          useCategory: Boolean(item.tradeCategory),
          includeItemLevel: opts.ilvl,
          includeSockets: opts.socks,
          includeDps: opts.dps,
          includePhysicalDps: opts.pdps,
          includeElementalDps: opts.edps,
          includeDefenses: opts.def,
          includeSpirit: opts.spirit,
          corruptedFilter: opts.corr,
          collapseByAccount: true,
          modFilters: mods,
        });
        const res = await queryTrade2PriceCheck(leagueRef.current, payload, {
          reqId: reqToken,
          forceRefresh,
          searchLocale: item.clientLocale,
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
    [autoQuery]
  );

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
            setPob2Loading(false);
            return;
          }
          setPob2Loading(true);
          void getActivePob2Build()
            .then((res) => {
              if (!mountedRef.current || pob2Seq !== pob2ReqRef.current) return;
              if (res?.build) {
                setPob2ActiveBuild(res.build);
                setPob2StatWeights(res.statWeights ?? null);
                if (res.build.items?.length) {
                  const fb = compareClipboardItemDeterministic(nextParsed, res.build.items);
                  setPob2Result({ ...fb, reason: tr.reason || fb.reason });
                  setPob2SelectedSlot(fb.slots[0]?.slot ?? null);
                  return;
                }
              }
              setPob2Result({
                ok: false,
                source: 'fallback_deterministic',
                reason: tr.reason || 'Deterministic EN translation unavailable for this item.',
                dpsStat: 'CombinedDPS',
                itemName: nextParsed.name,
                unsupportedMods: [],
                slots: [],
              });
            })
            .catch(() => {
              if (!mountedRef.current || pob2Seq !== pob2ReqRef.current) return;
              setPob2Result({
                ok: false,
                source: 'fallback_deterministic',
                reason: tr.reason || 'Deterministic EN translation unavailable for this item.',
                dpsStat: 'CombinedDPS',
                itemName: nextParsed.name,
                unsupportedMods: [],
                slots: [],
              });
            })
            .finally(() => {
              if (mountedRef.current && pob2Seq === pob2ReqRef.current) setPob2Loading(false);
            });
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
            if (!pob2BuildRef.current) {
              void getActivePob2Build()
                .then((res) => {
                  if (mountedRef.current && res?.build) {
                    setPob2ActiveBuild(res.build);
                    setPob2StatWeights(res.statWeights ?? null);
                  }
                })
                .catch(() => {});
            }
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

  // Rematch mods & re-run PoB2 EN translation whenever stats index finishes loading or locales expand
  useEffect(() => {
    if (!parsed || !statIndex || !rawText) return;
    const loadedKey = `${rawText}::${statLoadedKeyRef.current}`;
    const curMods = modFiltersRef.current;
    const needsModRematch =
      parsed.mods.length > 0 &&
      (matchedLocaleKeyRef.current !== loadedKey ||
        curMods.length === 0 ||
        !curMods.some((m) => m.statId !== null));

    if (needsModRematch) {
      const matched = matchItemModsToTrade2Stats(parsed, statIndex, {
        dpsFilterActive:
          filterOptsRef.current.dps || filterOptsRef.current.pdps || filterOptsRef.current.edps,
        pob2StatWeights: effectivePob2WeightsRef.current,
      });
      matchedLocaleKeyRef.current = loadedKey;
      setModFilters(matched);
      if (autoQuery && matched.some((m) => m.enabled && m.statId)) {
        const instantAlva = matchAlvaPriceCheck(parsed, alvaRef.current);
        const prof = loadWaystoneProfile();
        const wsCheck = evaluateWaystoneItem(parsed, prof.archetype, prof.fatalModIds);
        if (!instantAlva && !(wsCheck.isWaystone && parsed.rarity !== 'Unique')) {
          void runTrade2Query(parsed, matched, {
            mode: listingModeRef.current,
            ...filterOptsRef.current,
          });
        }
      }
    }

    if (
      parsed.clientLocale !== 'en' &&
      pob2TranslatedKeyRef.current !== loadedKey &&
      isEquippableItem(parsed, Boolean(waystoneEval?.isWaystone))
    ) {
      const tr = translateClipboardItemToEnglishForPob2(parsed, statIndex);
      if (tr.verified) {
        runPob2Compare(rawText, parsed, statIndex);
      }
    }
  }, [parsed, rawText, statIndex, waystoneEval?.isWaystone, autoQuery, runTrade2Query, runPob2Compare]);

  const loadItemText = useCallback(
    (itemText: string, options?: { recordHistory?: boolean; triggerAutoQuery?: boolean }) => {
      const recordHist = options?.recordHistory ?? true;
      const shouldAutoQuery = options?.triggerAutoQuery ?? autoQuery;
      const evalSeq = ++evalSeqRef.current;

      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      ++pob2ReqRef.current;
      pob2TranslatedKeyRef.current = '';
      ownEquipUntilRef.current = 0;
      activeReqTokenRef.current = '';
      setPendingRequery(false);
      setTradeLoading(false);
      setTradeResult(null);
      setTradeProgress(null);
      setTradeError(null);
      setPob2Result(null);
      setPob2SelectedSlot(null);
      setPob2EquippedFlash(null);
      setPob2EquipError(null);
      setPob2Equipping(false);
      setCraftDrawerOpen(false);
      setWaystoneProfile(loadWaystoneProfile());
      setRawTextState(itemText);

      if (!itemText.trim()) {
        setNonPoeClipboardHint(false);
        setPob2Loading(false);
        setModFilters([]);
        setExactRollMode(false);
        setIncludeDps(false);
        setIncludePdps(false);
        setIncludeEdps(false);
        matchedLocaleKeyRef.current = '';
        return;
      }

      const nextParsed = parsePoe2ClipboardItem(itemText);
      if (!nextParsed) {
        setPob2Loading(false);
        setModFilters([]);
        setExactRollMode(false);
        setIncludeDps(false);
        setIncludePdps(false);
        setIncludeEdps(false);
        matchedLocaleKeyRef.current = '';
        setNonPoeClipboardHint(true);
        return;
      }
      setNonPoeClipboardHint(false);

      if (recordHist) {
        recordPriceCheckHistory({
          rawText: itemText,
          name: nextParsed.name,
          baseType: nextParsed.baseType || '',
          rarity: nextParsed.rarity,
          category: nextParsed.tradeCategory || nextParsed.itemClass || '',
        });
      }

      const nextDpsPlan = computeWeaponDpsFilterPlan(nextParsed);
      const nextDps = nextDpsPlan.useTotalDps;
      const nextPdps = nextDpsPlan.usePhysicalDps;
      const nextEdps = nextDpsPlan.useElementalDps;
      const initialMods = matchItemModsToTrade2Stats(nextParsed, statIndexRef.current, {
        dpsFilterActive: nextDps || nextPdps || nextEdps,
        pob2StatWeights: effectivePob2WeightsRef.current,
      });

      const nextBase =
        nextParsed.rarity === 'Unique' ||
        nextParsed.rarity === 'Normal' ||
        nextParsed.rarity === 'Gem' ||
        nextParsed.rarity === 'Currency';
      const nextIlvl = Boolean(nextParsed.itemLevel && nextParsed.itemLevel >= 81);
      const nextSocks = Boolean(nextParsed.sockets && nextParsed.sockets >= 2);
      const nextDef = Boolean(
        (nextParsed.defenses.energyShield ?? 0) > 120 ||
          (nextParsed.defenses.evasion ?? 0) > 350 ||
          (nextParsed.defenses.armour ?? 0) > 350
      );
      const nextSpirit = Boolean(nextParsed.spirit && nextParsed.spirit >= 40);
      const nextCorr: 'any' | 'yes' | 'no' = nextParsed.corrupted ? 'yes' : 'any';

      setExactRollMode(false);
      setModFilters(initialMods);
      setUseBaseType(nextBase);
      setIncludeIlvl(nextIlvl);
      setIncludeSockets(nextSocks);
      setIncludeDps(nextDps);
      setIncludePdps(nextPdps);
      setIncludeEdps(nextEdps);
      setIncludeDef(nextDef);
      setIncludeSpirit(nextSpirit);
      setCorruptedFilter(nextCorr);

      matchedLocaleKeyRef.current = statIndexRef.current
        ? `${itemText}::${statLoadedKeyRef.current}`
        : '';

      const prof = loadWaystoneProfile();
      const wsCheck = evaluateWaystoneItem(nextParsed, prof.archetype, prof.fatalModIds);

      const startPob2IfEquippable = () => {
        if (!isEquippableItem(nextParsed, wsCheck.isWaystone)) {
          setPob2Loading(false);
          return;
        }
        if (
          nextParsed.clientLocale !== 'en' &&
          !statIndexRef.current &&
          statsLoadPromiseRef.current
        ) {
          setPob2Loading(true);
          void Promise.race([
            statsLoadPromiseRef.current,
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
          ]).then((loadedIdx) => {
            if (!mountedRef.current || evalSeq !== evalSeqRef.current) return;
            runPob2Compare(itemText, nextParsed, loadedIdx ?? statIndexRef.current);
          });
        } else {
          runPob2Compare(itemText, nextParsed, statIndexRef.current);
        }
      };

      if (!shouldAutoQuery) {
        startPob2IfEquippable();
        return;
      }

      if (wsCheck.isWaystone && nextParsed.rarity !== 'Unique') {
        setPob2Loading(false);
        return;
      }

      const queryOpts: PriceCheckFilterOpts = {
        mode: listingModeRef.current,
        base: nextBase,
        ilvl: nextIlvl,
        socks: nextSocks,
        dps: nextDps,
        pdps: nextPdps,
        edps: nextEdps,
        def: nextDef,
        spirit: nextSpirit,
        corr: nextCorr,
      };

      const continueAfterAlvaCheck = (resolvedAlva: AlvaOverviewPayload | null) => {
        if (!mountedRef.current || evalSeq !== evalSeqRef.current) return;
        const instantAlva = matchAlvaPriceCheck(nextParsed, resolvedAlva);
        if (instantAlva) {
          setPob2Loading(false);
          setTradeLoading(false);
          return;
        }

        startPob2IfEquippable();

        const needsStatsForMods =
          !statIndexRef.current &&
          Boolean(statsLoadPromiseRef.current) &&
          nextParsed.mods.length > 0 &&
          nextParsed.rarity !== 'Unique' &&
          nextParsed.rarity !== 'Currency';

        if (needsStatsForMods && statsLoadPromiseRef.current) {
          setTradeLoading(true);
          void Promise.race([
            statsLoadPromiseRef.current,
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
          ]).then((loadedIdx) => {
            if (!mountedRef.current || evalSeq !== evalSeqRef.current) return;
            const idx = loadedIdx ?? statIndexRef.current;
            const resolvedMods = idx
              ? matchItemModsToTrade2Stats(nextParsed, idx, {
                  dpsFilterActive: nextDps || nextPdps || nextEdps,
                  pob2StatWeights: effectivePob2WeightsRef.current,
                })
              : initialMods;
            if (idx) {
              matchedLocaleKeyRef.current = `${itemText}::${statLoadedKeyRef.current}`;
              setModFilters(resolvedMods);
            }
            void runTrade2Query(nextParsed, resolvedMods, queryOpts);
          });
          return;
        }

        void runTrade2Query(nextParsed, initialMods, queryOpts);
      };

      const pendingAlva = alvaLoadPromiseRef?.current;
      if (!alvaRef.current && pendingAlva && isAlvaEligibleCandidate(nextParsed)) {
        setTradeLoading(true);
        void Promise.race([
          pendingAlva,
          new Promise<AlvaOverviewPayload | null>((resolve) =>
            window.setTimeout(() => resolve(alvaRef.current), 900)
          ),
        ]).then((ov) => continueAfterAlvaCheck(ov ?? alvaRef.current));
        return;
      }

      continueAfterAlvaCheck(alvaRef.current);
    },
    [autoQuery, alvaLoadPromiseRef, runPob2Compare, runTrade2Query]
  );

  const scheduleRequery = useCallback(
    (
      nextMods: MatchedModFilter[],
      overrides?: Partial<PriceCheckFilterOpts>,
      delayMs = 500
    ) => {
      if (!autoQuery || !parsed) return;
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      const cur = filterOptsRef.current;
      const opts: PriceCheckFilterOpts = {
        mode: overrides?.mode ?? listingModeRef.current,
        base: overrides?.base ?? cur.base,
        ilvl: overrides?.ilvl ?? cur.ilvl,
        socks: overrides?.socks ?? cur.socks,
        dps: overrides?.dps ?? cur.dps,
        pdps: overrides?.pdps ?? cur.pdps,
        edps: overrides?.edps ?? cur.edps,
        def: overrides?.def ?? cur.def,
        spirit: overrides?.spirit ?? cur.spirit,
        corr: overrides?.corr ?? cur.corr,
      };
      if (delayMs <= 0) {
        setPendingRequery(false);
        void runTrade2Query(parsed, nextMods, opts, false);
      } else {
        setPendingRequery(true);
        debounceRef.current = window.setTimeout(() => {
          debounceRef.current = null;
          setPendingRequery(false);
          void runTrade2Query(parsed, nextMods, opts, false);
        }, delayMs);
      }
    },
    [autoQuery, parsed, runTrade2Query]
  );

  const handleTrade2Search = useCallback(
    async (forceRefresh = false) => {
      if (!parsed) return;
      await runTrade2Query(
        parsed,
        modFiltersRef.current,
        {
          mode: listingModeRef.current,
          ...filterOptsRef.current,
        },
        forceRefresh
      );
    },
    [parsed, runTrade2Query]
  );

  const tradeAnalytics = useMemo(() => {
    if (!tradeResult || tradeResult.listings.length === 0) return null;
    const rates = alvaOverview?.coreRates ?? {
      exaltedPerDivine: 220,
      chaosPerDivine: 24,
      exaltedPerChaos: 9.2,
    };
    return analyzeTrade2Listings(tradeResult.listings, rates, alvaOverview);
  }, [tradeResult, alvaOverview]);

  // Enrich shared cross-window history entry with live Alva or Trade2 estimate label
  useEffect(() => {
    if (!parsed || !rawText.trim()) return;
    if (alvaMatch) {
      const label =
        alvaMatch.stackValueDivine >= 0.5
          ? `${alvaMatch.stackValueDivine.toFixed(2)} Div`
          : `${Math.round(alvaMatch.stackValueExalted)} Ex`;
      updatePriceCheckHistoryEstimate(rawText, label);
    } else if (tradeAnalytics) {
      const med = tradeAnalytics.fairMedianVal ?? tradeAnalytics.medianVal;
      const label =
        tradeAnalytics.displayCurrency === 'divine'
          ? `~${med.toFixed(2)} Div`
          : `~${Math.round(med)} Ex`;
      updatePriceCheckHistoryEstimate(rawText, label);
    }
  }, [parsed, rawText, alvaMatch, tradeAnalytics]);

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
  effectivePob2WeightsRef.current = effectivePob2Weights;

  // Persist compact PoB2 delta badge into shared cross-window history
  useEffect(() => {
    if (!parsed || !rawText.trim() || !activePob2Slot) return;
    const dps = activePob2Slot.dpsDeltaPct;
    const ehp = activePob2Slot.ehpDeltaPct;
    let badge = '';
    if (Math.abs(dps) >= 0.5) {
      badge = `${dps >= 0 ? '+' : ''}${dps.toFixed(1)}% DPS`;
    } else if (Math.abs(ehp) >= 0.5) {
      badge = `${ehp >= 0 ? '+' : ''}${ehp.toFixed(1)}% eHP`;
    }
    if (badge) updatePriceCheckHistoryPob2(rawText, badge);
  }, [parsed, rawText, activePob2Slot]);

  const decisionVerdict = useMemo(() => {
    if (!parsed || waystoneEval?.isWaystone) return null;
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
      parsed,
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
    parsed,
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
    if (!parsed || waystoneEval?.isWaystone) return null;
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
      parsed,
      alvaOverview,
      statWeights: effectivePob2Weights,
      targetSlot: activePob2Slot?.slot ?? decisionVerdict?.targetSlot,
      marketMedianDivine,
      budgetDivine: upgradeBudgetDivine,
    });
  }, [
    parsed,
    waystoneEval,
    alvaOverview,
    tradeAnalytics,
    effectivePob2Weights,
    activePob2Slot,
    decisionVerdict,
    upgradeBudgetDivine,
  ]);

  const slotWeightedUpgrade = useMemo(() => {
    if (!parsed || !pob2ActiveBuild || waystoneEval?.isWaystone) return null;
    if (parsed.rarity === 'Currency' || parsed.rarity === 'Gem') return null;
    const mapped = mapTradeCategoryToSlot(parsed.tradeCategory);
    const slotName = activePob2Slot?.slot ?? mapped?.slot;
    if (!slotName) return null;
    const budget =
      typeof upgradeBudgetDivine === 'number' &&
      Number.isFinite(upgradeBudgetDivine) &&
      upgradeBudgetDivine > 0
        ? upgradeBudgetDivine
        : 2;
    const tradeLoc: Trade2Locale = locale === 'fr' ? 'fr' : 'en';
    const exRate = alvaOverview?.league === league ? alvaOverview.coreRates.exaltedPerDivine : null;
    return buildWeightedSlotUpgradeQuery(
      {
        slot: slotName,
        trade2Category: parsed.tradeCategory,
        baseType: parsed.baseType,
      },
      pob2ActiveBuild.stats,
      pob2ActiveBuild.level,
      league,
      budget,
      effectivePob2Weights,
      'balanced',
      tradeLoc,
      pob2ActiveBuild.items,
      exRate
    );
  }, [
    parsed,
    pob2ActiveBuild,
    waystoneEval,
    activePob2Slot,
    upgradeBudgetDivine,
    locale,
    league,
    effectivePob2Weights,
    alvaOverview,
  ]);

  const handleEquipSlot = useCallback(
    (targetSlot: string) => {
      if (!parsed || !pob2Result) return;
      const seqSnapshot = pob2ReqRef.current;
      ownEquipUntilRef.current = Date.now() + 2500;
      setPob2EquipError(null);
      setPob2Equipping(true);
      void equipLocalPob2Item({
        slot: targetSlot,
        itemName: parsed.name,
        rawItemText: rawText,
        weaponSet: pob2Result.weaponSet ?? null,
        translatedText:
          parsed.clientLocale !== 'en' && pob2Translation?.verified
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
    [parsed, pob2Result, rawText, pob2Translation]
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

  const handleUpdateMods = useCallback(
    (next: MatchedModFilter[], delayMs?: number) => {
      setModFilters(next);
      scheduleRequery(next, undefined, delayMs);
    },
    [scheduleRequery]
  );

  const handleAutoSelectMods = useCallback(() => {
    if (!parsed) return;
    const next = matchItemModsToTrade2Stats(parsed, statIndexRef.current, {
      dpsFilterActive:
        filterOptsRef.current.dps || filterOptsRef.current.pdps || filterOptsRef.current.edps,
      pob2StatWeights: effectivePob2WeightsRef.current,
    });
    setExactRollMode(false);
    setModFilters(next);
    scheduleRequery(next);
  }, [parsed, scheduleRequery]);

  const removeHistoryEntry = useCallback((id: string) => {
    removePriceCheckHistoryEntry(id);
  }, []);

  const clearHistory = useCallback(() => {
    clearPriceCheckHistory();
  }, []);

  const handleToggleExactMode = useCallback(
    (nextExact: boolean, nextMods: MatchedModFilter[]) => {
      setExactRollMode(nextExact);
      setModFilters(nextMods);
      scheduleRequery(nextMods);
    },
    [scheduleRequery]
  );

  const updateFilter = useCallback(
    <K extends keyof PriceCheckFilterOpts>(key: K, value: PriceCheckFilterOpts[K]) => {
      switch (key) {
        case 'mode':
          setListingMode(value as Trade2ListingMode);
          break;
        case 'base':
          setUseBaseType(value as boolean);
          break;
        case 'ilvl':
          setIncludeIlvl(value as boolean);
          break;
        case 'socks':
          setIncludeSockets(value as boolean);
          break;
        case 'dps':
          setIncludeDps(value as boolean);
          break;
        case 'pdps':
          setIncludePdps(value as boolean);
          break;
        case 'edps':
          setIncludeEdps(value as boolean);
          break;
        case 'def':
          setIncludeDef(value as boolean);
          break;
        case 'spirit':
          setIncludeSpirit(value as boolean);
          break;
        case 'corr':
          setCorruptedFilter(value as 'any' | 'yes' | 'no');
          break;
      }
      scheduleRequery(modFiltersRef.current, { [key]: value });
    },
    [scheduleRequery]
  );

  return {
    rawText,
    loadItemText,
    nonPoeClipboardHint,
    history,
    removeHistoryEntry,
    clearHistory,
    statIndex,
    statsCount,
    parsed,
    pob2Translation,
    weaponArchetype,
    dpsPlan,
    alvaMatch,
    waystoneEval,
    waystoneProfile,
    setWaystoneProfile,
    researchLinks,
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
    exactRollMode,
    updateFilter,
    handleUpdateMods,
    handleAutoSelectMods,
    handleToggleExactMode,
    tradeResult,
    tradeAnalytics,
    tradeProgress,
    tradeLoading,
    pendingRequery,
    tradeError,
    setTradeError,
    handleTrade2Search,
    copiedListingId,
    handleCopyWhisper,
    pob2ActiveBuild,
    effectivePob2Weights,
    hasPob2Weights: Boolean(effectivePob2Weights),
    pob2Result,
    pob2Loading,
    activePob2Slot,
    setPob2SelectedSlot,
    pob2EquippedFlash,
    pob2Equipping,
    pob2EquipError,
    handleEquipSlot,
    decisionVerdict,
    craftPlan,
    slotWeightedUpgrade,
    craftDrawerOpen,
    setCraftDrawerOpen,
  };
}
