import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  getLocalizedItemName,
  getWeaponArchetype,
  mapTradeCategoryToSlot,
  matchAlvaPriceCheck,
  matchItemModsToTrade2Stats,
  mergeEffectiveBuildWeights,
  parsePoe2ClipboardItem,
  resolveCatalogItem,
  translateClipboardItemToEnglishForPob2,
  type AlvaOverviewPayload,
  type AppSettings,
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
  AlertTriangle,
  Coins,
  ExternalLink,
  History,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { NexusCrest } from '../components/chrome/Sigils';
import { DecisionVerdictCard } from '../components/pricecheck/DecisionVerdictCard';
import { ModFilterMatrix } from '../components/pricecheck/ModFilterMatrix';
import { Pob2DeltaStrip } from '../components/pricecheck/Pob2DeltaStrip';
import {
  POPUP_DEMO_RARE,
  POPUP_DEMO_WAYSTONE,
  PriceCheckMiniSpark,
  formatLatency,
  isAlvaEligibleCandidate,
  isEquippableItem,
  rarityAccent,
} from '../components/pricecheck/priceCheckUtils';
import { Trade2ResultsList } from '../components/pricecheck/Trade2ResultsList';
import { WaystoneRadarCard } from '../components/pricecheck/WaystoneRadarCard';
import {
  compareItemWithPob2,
  copyClipboardText,
  equipLocalPob2Item,
  fetchAlvaOverview,
  fetchDualTrade2Stats,
  getActivePob2Build,
  hidePriceCheckWindow,
  loadSettings,
  mergeSettings,
  openPoeUrl,
  queryTrade2PriceCheck,
  startDraggingCurrentWindow,
  subscribeSharedAlvaRates,
  subscribeTauriEvent,
  type DesktopAppSettings,
} from '../lib/bridge';
import { formatNumber, formatPrice } from '../lib/format';
import {
  LS_WAYSTONE_PROFILE,
  loadWaystoneProfile,
  type SavedWaystoneProfile,
} from '../lib/waystoneProfile';

export const PriceCheckPopup: React.FC = () => {
  const [settings, setSettings] = useState<DesktopAppSettings>(() =>
    mergeSettings(DEFAULT_SETTINGS)
  );
  const [alvaOverview, setAlvaOverview] = useState<AlvaOverviewPayload | null>(null);
  const [statIndex, setStatIndex] = useState<Trade2StatIndex | null>(null);
  const [statsCount, setStatsCount] = useState(0);

  const [rawText, setRawText] = useState('');
  const [nonPoeClipboardHint, setNonPoeClipboardHint] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [history, setHistory] = useState<
    Array<{ id: string; label: string; rarity: string; raw: string }>
  >([]);
  const [waystoneProfile, setWaystoneProfile] = useState<SavedWaystoneProfile>(() =>
    loadWaystoneProfile()
  );
  const [copiedListingId, setCopiedListingId] = useState<string | null>(null);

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

  const [tradeResult, setTradeResult] = useState<Trade2PriceCheckResult | null>(null);
  const [progress, setProgress] = useState<Trade2SearchProgressEvent | null>(null);
  const [loading, setLoading] = useState(false);
  const [pendingRequery, setPendingRequery] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // PoB2 Headless Build Delta & Local "Equipped" tracker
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
  const statLoadSeqRef = useRef(0);
  const statsLoadPromiseRef = useRef<Promise<Trade2StatIndex | null> | null>(null);
  const alvaLoadPromiseRef = useRef<Promise<AlvaOverviewPayload | null> | null>(null);
  const evalSeqRef = useRef(0);
  const equipFlashTimerRef = useRef<number | null>(null);
  const copiedListingTimerRef = useRef<number | null>(null);
  const statLocaleKeyRef = useRef('');
  const statLoadedKeyRef = useRef('');
  const matchedLocaleKeyRef = useRef('');
  const pob2ReqRef = useRef(0);
  const pob2BuildSyncSeqRef = useRef(0);
  const ownEquipUntilRef = useRef(0);
  const pob2BuildRef = useRef<Pob2BuildDetail | null>(null);
  pob2BuildRef.current = pob2ActiveBuild;

  const reqIdRef = useRef(0);
  const activeReqTokenRef = useRef('');
  const debounceRef = useRef<number | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const alvaRef = useRef(alvaOverview);
  alvaRef.current = alvaOverview;
  const statIndexRef = useRef(statIndex);
  statIndexRef.current = statIndex;
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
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

  const settingsReadyRef = useRef<Promise<DesktopAppSettings> | null>(null);
  const settingsLoadedRef = useRef(false);
  const incomingQuickSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (equipFlashTimerRef.current !== null) window.clearTimeout(equipFlashTimerRef.current);
      if (copiedListingTimerRef.current !== null)
        window.clearTimeout(copiedListingTimerRef.current);
    };
  }, []);

  // Warm up settings, Alva Exchange rates, and DUAL EN+FR GGG Trade2 stats in background
  useEffect(() => {
    let active = true;
    const settingsPromise = loadSettings().catch(() => mergeSettings(DEFAULT_SETTINGS));
    settingsReadyRef.current = settingsPromise;

    let resolveStatsGate!: (idx: Trade2StatIndex | null) => void;
    statsLoadPromiseRef.current = new Promise<Trade2StatIndex | null>((resolve) => {
      resolveStatsGate = resolve;
    });

    let resolveAlvaGate!: (ov: AlvaOverviewPayload | null) => void;
    const bootAlvaGate = new Promise<AlvaOverviewPayload | null>((resolve) => {
      resolveAlvaGate = resolve;
    });
    alvaLoadPromiseRef.current = bootAlvaGate;
    const finishBootAlvaGate = (ov: AlvaOverviewPayload | null) => {
      resolveAlvaGate(ov);
      if (alvaLoadPromiseRef.current === bootAlvaGate) {
        alvaLoadPromiseRef.current = null;
      }
    };

    void (async () => {
      try {
        const s = await settingsPromise;
        if (!active) {
          resolveStatsGate(null);
          finishBootAlvaGate(null);
          return;
        }
        if (!settingsLoadedRef.current) {
          settingsLoadedRef.current = true;
          settingsRef.current = s;
          setSettings(s);
        }
        const effectiveSettings = settingsRef.current;
        const initLocales = Array.isArray(effectiveSettings.tradeStatsLocales)
          ? effectiveSettings.tradeStatsLocales
          : [];
        const initKey = Array.from(new Set(['en', 'fr', ...initLocales]))
          .sort()
          .join(',');
        statLocaleKeyRef.current = initKey;
        const statSeq = ++statLoadSeqRef.current;

        const alvaP = fetchAlvaOverview(
          effectiveSettings.defaultAlvaLeague,
          12,
          effectiveSettings.workerUrl
        )
          .then((ov) => {
            if (active) {
              alvaRef.current = ov;
              setAlvaOverview(ov);
            }
            finishBootAlvaGate(ov);
            return ov;
          })
          .catch(() => {
            finishBootAlvaGate(alvaRef.current);
            return null;
          });

        const [stats, activePob2] = await Promise.all([
          fetchDualTrade2Stats(false, initLocales).catch(() => []),
          getActivePob2Build().catch(() => null),
        ]);
        void alvaP;

        if (!active) {
          resolveStatsGate(null);
          return;
        }
        if (activePob2?.build) {
          setPob2ActiveBuild(activePob2.build);
          setPob2StatWeights(activePob2.statWeights ?? null);
        }
        if (statSeq === statLoadSeqRef.current && stats.length > 0) {
          const built = buildTrade2StatIndex(stats);
          setStatsCount(stats.length);
          statLoadedKeyRef.current = initKey;
          statIndexRef.current = built;
          setStatIndex(built);
          resolveStatsGate(built);
        } else {
          if (statSeq === statLoadSeqRef.current) {
            statLocaleKeyRef.current = statLoadedKeyRef.current;
          }
          resolveStatsGate(statIndexRef.current);
        }
      } catch {
        resolveStatsGate(statIndexRef.current);
        finishBootAlvaGate(alvaRef.current);
      }
    })();

    const unsubRates = subscribeSharedAlvaRates((snap) => {
      if (!active || snap.league !== settingsRef.current.defaultAlvaLeague) return;
      setAlvaOverview((prev) => (prev ? { ...prev, coreRates: snap.coreRates } : prev));
    });

    return () => {
      active = false;
      unsubRates();
      resolveStatsGate(null);
      finishBootAlvaGate(null);
    };
  }, []);

  // ESC blurs focused input first, then closes popup; blur auto-closes when unpinned
  useEffect(() => {
    let blurTimer: number | null = null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const activeEl = document.activeElement as HTMLElement | null;
        if (
          activeEl &&
          (activeEl.tagName === 'INPUT' ||
            activeEl.tagName === 'TEXTAREA' ||
            activeEl.tagName === 'SELECT')
        ) {
          activeEl.blur();
          return;
        }
        void hidePriceCheckWindow().catch(() => {});
      }
    };
    const onBlur = () => {
      if (!pinnedRef.current) {
        if (blurTimer) window.clearTimeout(blurTimer);
        blurTimer = window.setTimeout(() => {
          if (!document.hasFocus() && !pinnedRef.current) {
            void hidePriceCheckWindow().catch(() => {});
          }
        }, 140);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const parsed = useMemo(() => parsePoe2ClipboardItem(rawText), [rawText]);
  const pob2Translation = useMemo(
    () => (parsed ? translateClipboardItemToEnglishForPob2(parsed, statIndex) : null),
    [parsed, statIndex]
  );
  const pob2TranslatedKeyRef = useRef<string>('');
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
    () => (parsed ? buildItemResearchLinks(parsed, settings.locale) : null),
    [parsed, settings.locale]
  );

  const runTrade2Query = useCallback(
    async (
      item: NonNullable<ReturnType<typeof parsePoe2ClipboardItem>>,
      mods: readonly MatchedModFilter[],
      opts: {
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
      },
      forceRefresh = false
    ) => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      setPendingRequery(false);
      const reqToken = `pop-${++reqIdRef.current}-${Date.now()}`;
      activeReqTokenRef.current = reqToken;
      setLoading(true);
      setProgress(null);
      setError(null);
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
        const res = await queryTrade2PriceCheck(settingsRef.current.defaultAlvaLeague, payload, {
          reqId: reqToken,
          forceRefresh,
          searchLocale: item.clientLocale,
        });
        if (!mountedRef.current || reqToken !== activeReqTokenRef.current || res.superseded) return;
        setTradeResult(res);
        setProgress(null);
      } catch (err) {
        if (mountedRef.current && reqToken === activeReqTokenRef.current) setError(String(err));
      } finally {
        if (mountedRef.current && reqToken === activeReqTokenRef.current) setLoading(false);
      }
    },
    []
  );

  const modFiltersRef = useRef(modFilters);
  modFiltersRef.current = modFilters;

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
            setPob2Result({
              ...fb,
              reason: tr.reason || fb.reason,
            });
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
                  setPob2Result({
                    ...fb,
                    reason: tr.reason || fb.reason,
                  });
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
            setPob2Result({
              ...fb,
              reason: enriched.reason || fb.reason,
            });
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

  // If multi-locale stats finish loading late or user adds DE/ES/RU/PT in Settings, unlock checkboxes,
  // re-query Trade2 once, AND re-run PoB2 with verified EN translation for non-EN items.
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
      });
      matchedLocaleKeyRef.current = loadedKey;
      setModFilters(matched);
      if (matched.some((m) => m.enabled && m.statId)) {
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
  }, [parsed, rawText, statIndex, waystoneEval?.isWaystone, runTrade2Query, runPob2Compare]);

  const evaluateIncomingItemText = useCallback(
    (itemText: string, addToHistory = true) => {
      if (!itemText) return;
      const evalSeq = ++evalSeqRef.current;
      // Cancel any in-flight or debounced Trade2 & PoB2 queries from the previous item
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      ++pob2ReqRef.current;
      pob2TranslatedKeyRef.current = '';
      ownEquipUntilRef.current = 0;
      setPendingRequery(false);
      activeReqTokenRef.current = '';
      setLoading(false);
      setRawText(itemText);
      setTradeResult(null);
      setProgress(null);
      setError(null);
      setPob2Result(null);
      setPob2SelectedSlot(null);
      setPob2EquippedFlash(null);
      setPob2EquipError(null);
      setPob2Equipping(false);
      setCraftDrawerOpen(false);
      setWaystoneProfile(loadWaystoneProfile());

      const nextParsed = parsePoe2ClipboardItem(itemText);
      if (!nextParsed) {
        // Properly clean up stale UI state and show clear guidance for non-PoE2 clipboard content
        setPob2Loading(false);
        setModFilters([]);
        matchedLocaleKeyRef.current = '';
        setNonPoeClipboardHint(true);
        return;
      }
      setNonPoeClipboardHint(false);

      if (addToHistory) {
        setHistory((prev) => {
          const filtered = prev.filter((h) => h.raw !== itemText);
          return [
            {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              label: nextParsed.name.slice(0, 24),
              rarity: nextParsed.rarity,
              raw: itemText,
            },
            ...filtered,
          ].slice(0, 8);
        });
      }

      if (!alvaRef.current) {
        const pendingAlva = alvaLoadPromiseRef.current;
        if (pendingAlva) {
          void pendingAlva.catch(() => null);
        } else {
          const freshAlva = fetchAlvaOverview(
            settingsRef.current.defaultAlvaLeague,
            12,
            settingsRef.current.workerUrl
          )
            .then((ov) => {
              if (mountedRef.current) {
                alvaRef.current = ov;
                setAlvaOverview(ov);
              }
              return ov;
            })
            .catch(() => null)
            .finally(() => {
              if (alvaLoadPromiseRef.current === freshAlva) {
                alvaLoadPromiseRef.current = null;
              }
            });
          alvaLoadPromiseRef.current = freshAlva;
        }
      }

      const nextDpsPlan = computeWeaponDpsFilterPlan(nextParsed);
      const nextDps = nextDpsPlan.useTotalDps;
      const nextPdps = nextDpsPlan.usePhysicalDps;
      const nextEdps = nextDpsPlan.useElementalDps;
      const initialMods = matchItemModsToTrade2Stats(nextParsed, statIndexRef.current, {
        dpsFilterActive: nextDps || nextPdps || nextEdps,
      });
      setExactRollMode(false);
      setModFilters(initialMods);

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

      const queryOpts = {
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

      const prof = loadWaystoneProfile();
      const wsCheck = evaluateWaystoneItem(nextParsed, prof.archetype, prof.fatalModIds);
      if (wsCheck.isWaystone && nextParsed.rarity !== 'Unique') {
        setPob2Loading(false);
        return;
      }

      const continueAfterAlvaCheck = (resolvedAlva: AlvaOverviewPayload | null) => {
        if (!mountedRef.current || evalSeq !== evalSeqRef.current) return;
        const instantAlva = matchAlvaPriceCheck(nextParsed, resolvedAlva);
        if (instantAlva) {
          setPob2Loading(false);
          setLoading(false);
          return;
        }

        // Run PoB2 headless delta comparison in parallel (never blocks Trade2)
        if (isEquippableItem(nextParsed, wsCheck.isWaystone)) {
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
        } else {
          setPob2Loading(false);
        }

        // Prevent cold-start double-fire: wait up to 1.5s for stats index and record matchedLocaleKeyRef
        const needsStatsForMods =
          !statIndexRef.current &&
          Boolean(statsLoadPromiseRef.current) &&
          nextParsed.mods.length > 0 &&
          nextParsed.rarity !== 'Unique' &&
          nextParsed.rarity !== 'Currency';

        if (needsStatsForMods && statsLoadPromiseRef.current) {
          setLoading(true);
          void Promise.race([
            statsLoadPromiseRef.current,
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
          ]).then((loadedIdx) => {
            if (!mountedRef.current || evalSeq !== evalSeqRef.current) return;
            const idx = loadedIdx ?? statIndexRef.current;
            const resolvedMods = idx
              ? matchItemModsToTrade2Stats(nextParsed, idx, {
                  dpsFilterActive: nextDps || nextPdps || nextEdps,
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

      // Prevent cold-start Alva race for currencies/fragments/omens while initial overview is loading
      if (!alvaRef.current && alvaLoadPromiseRef.current && isAlvaEligibleCandidate(nextParsed)) {
        setLoading(true);
        void Promise.race([
          alvaLoadPromiseRef.current,
          new Promise<AlvaOverviewPayload | null>((resolve) =>
            window.setTimeout(() => resolve(alvaRef.current), 900)
          ),
        ]).then((ov) => continueAfterAlvaCheck(ov ?? alvaRef.current));
        return;
      }

      continueAfterAlvaCheck(alvaRef.current);
    },
    [runTrade2Query, runPob2Compare]
  );

  // Listen for instant Ctrl+E item capture events from Rust
  useEffect(() => {
    let disposed = false;
    const unsubs: (() => void)[] = [];
    const register = <T,>(ev: string, fn: (payload: T) => void) => {
      void subscribeTauriEvent<T>(ev, fn)
        .then((unsub) => {
          if (disposed) unsub();
          else unsubs.push(unsub);
        })
        .catch(() => {});
    };

    register<{ text: string; nonce: number }>('nexus://quick-price-check', (ev) => {
      if (!ev?.text) return;
      const seq = ++incomingQuickSeqRef.current;
      const ready = settingsReadyRef.current;
      if (ready && !settingsLoadedRef.current) {
        void ready.then((loaded) => {
          if (disposed || seq !== incomingQuickSeqRef.current) return;
          if (!settingsLoadedRef.current) {
            settingsLoadedRef.current = true;
            settingsRef.current = loaded;
            setSettings(loaded);
          }
          evaluateIncomingItemText(ev.text, true);
        });
        return;
      }
      evaluateIncomingItemText(ev.text, true);
    });

    register<Partial<AppSettings>>('nexus://settings-updated', (raw) => {
      if (!raw) return;
      const prev = settingsRef.current;
      const s = mergeSettings(raw, prev);
      settingsLoadedRef.current = true;
      settingsRef.current = s;
      setSettings(s);
      if (s.defaultAlvaLeague !== prev.defaultAlvaLeague || s.workerUrl !== prev.workerUrl) {
        void fetchAlvaOverview(s.defaultAlvaLeague, 12, s.workerUrl)
          .then((ov) => {
            if (!disposed) {
              alvaRef.current = ov;
              setAlvaOverview(ov);
            }
          })
          .catch(() => {});
      }
      const nextList = Array.isArray(s.tradeStatsLocales) ? s.tradeStatsLocales : [];
      const nextLocalesKey = Array.from(new Set(['en', 'fr', ...nextList]))
        .sort()
        .join(',');
      if (nextLocalesKey !== statLocaleKeyRef.current) {
        statLocaleKeyRef.current = nextLocalesKey;
        const statSeq = ++statLoadSeqRef.current;
        void fetchDualTrade2Stats(false, nextList)
          .then((stats) => {
            if (!disposed && statSeq === statLoadSeqRef.current && stats.length > 0) {
              const built = buildTrade2StatIndex(stats);
              setStatsCount(stats.length);
              statLoadedKeyRef.current = nextLocalesKey;
              statIndexRef.current = built;
              setStatIndex(built);
            } else if (!disposed && statSeq === statLoadSeqRef.current) {
              statLocaleKeyRef.current = statLoadedKeyRef.current;
            }
          })
          .catch(() => {
            if (!disposed && statSeq === statLoadSeqRef.current) {
              statLocaleKeyRef.current = statLoadedKeyRef.current;
            }
          });
      }
    });

    register<{ kind?: string } | null>('nexus://pob2-build-updated', (payload) => {
      const fromSelfEquip = Date.now() <= ownEquipUntilRef.current;
      const isExternalBuildChange = payload?.kind !== 'local_changes' && !fromSelfEquip;
      if (isExternalBuildChange) {
        ++pob2ReqRef.current;
        setPob2Loading(false);
        setPob2Result(null);
      }
      const syncSeq = ++pob2BuildSyncSeqRef.current;
      void getActivePob2Build()
        .then((res) => {
          if (!disposed && syncSeq === pob2BuildSyncSeqRef.current) {
            setPob2ActiveBuild(res?.build ?? null);
            setPob2StatWeights(res?.statWeights ?? null);
          }
        })
        .catch(() => {});
    });

    register<Pob2BuildStatWeights | null>('nexus://pob2-weights-updated', (weights) => {
      if (!disposed && weights && typeof weights === 'object' && 'probes' in weights) {
        setPob2StatWeights(weights);
      }
    });

    const onStorage = (e: Event) => {
      if (e instanceof StorageEvent && e.key !== null && e.key !== LS_WAYSTONE_PROFILE) return;
      setWaystoneProfile(loadWaystoneProfile());
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('nexus:waystone-profile-changed', onStorage);
    unsubs.push(() => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('nexus:waystone-profile-changed', onStorage);
    });

    register<Trade2SearchProgressEvent>('nexus://trade2-search-progress', (ev) => {
      if (ev?.reqId && ev.reqId === activeReqTokenRef.current) {
        setProgress(ev);
      }
    });

    return () => {
      disposed = true;
      unsubs.forEach((u) => u());
    };
  }, [evaluateIncomingItemText]);

  const scheduleRequery = useCallback(
    (
      nextMods: MatchedModFilter[],
      overrides?: Partial<{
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
      }>,
      delayMs = 500
    ) => {
      if (!parsed) return;
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      const cur = filterOptsRef.current;
      const opts = {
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
    [parsed, runTrade2Query]
  );

  const analytics = useMemo(() => {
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
    if (!parsed || waystoneEval?.isWaystone) return null;
    const exPerDiv = alvaOverview?.coreRates?.exaltedPerDivine || 220;
    const effectiveMedian = analytics ? (analytics.fairMedianVal ?? analytics.medianVal) : null;
    const marketMedianDivine =
      analytics && effectiveMedian !== null
        ? analytics.displayCurrency === 'divine'
          ? effectiveMedian
          : effectiveMedian / exPerDiv
        : null;
    const marketMedianExalted =
      analytics && effectiveMedian !== null
        ? analytics.displayCurrency === 'exalted'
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
      budgetDivine: settings.upgradeBudgetDivine,
    });
  }, [
    parsed,
    waystoneEval,
    alvaOverview,
    pob2Result,
    activePob2Slot,
    analytics,
    tradeResult,
    alvaMatch,
    effectivePob2Weights,
    settings.upgradeBudgetDivine,
  ]);

  const craftPlan = useMemo(() => {
    if (!parsed || waystoneEval?.isWaystone) return null;
    const exPerDiv = alvaOverview?.coreRates?.exaltedPerDivine || 220;
    const effectiveMedian = analytics ? (analytics.fairMedianVal ?? analytics.medianVal) : null;
    const marketMedianDivine =
      analytics && effectiveMedian !== null
        ? analytics.displayCurrency === 'divine'
          ? effectiveMedian
          : effectiveMedian / exPerDiv
        : null;
    return buildItemCraftPlan({
      parsed,
      alvaOverview,
      statWeights: effectivePob2Weights,
      targetSlot: activePob2Slot?.slot ?? decisionVerdict?.targetSlot,
      marketMedianDivine,
      budgetDivine: settings.upgradeBudgetDivine,
    });
  }, [
    parsed,
    waystoneEval,
    alvaOverview,
    analytics,
    effectivePob2Weights,
    activePob2Slot,
    decisionVerdict,
    settings.upgradeBudgetDivine,
  ]);

  const slotWeightedUpgrade = useMemo(() => {
    if (!parsed || !pob2ActiveBuild || waystoneEval?.isWaystone) return null;
    if (parsed.rarity === 'Currency' || parsed.rarity === 'Gem') return null;
    const mapped = mapTradeCategoryToSlot(parsed.tradeCategory);
    const slotName = activePob2Slot?.slot ?? mapped?.slot;
    if (!slotName) return null;
    const budget =
      typeof settings.upgradeBudgetDivine === 'number' &&
      Number.isFinite(settings.upgradeBudgetDivine) &&
      settings.upgradeBudgetDivine > 0
        ? settings.upgradeBudgetDivine
        : 2;
    const tradeLoc: Trade2Locale = settings.locale === 'fr' ? 'fr' : 'en';
    return buildWeightedSlotUpgradeQuery(
      {
        slot: slotName,
        trade2Category: parsed.tradeCategory,
        baseType: parsed.baseType,
      },
      pob2ActiveBuild.stats,
      pob2ActiveBuild.level,
      settings.defaultAlvaLeague,
      budget,
      effectivePob2Weights,
      'balanced',
      tradeLoc,
      pob2ActiveBuild.items
    );
  }, [
    parsed,
    pob2ActiveBuild,
    waystoneEval,
    activePob2Slot,
    settings.upgradeBudgetDivine,
    settings.locale,
    settings.defaultAlvaLeague,
    effectivePob2Weights,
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

  const handleForceSearch = useCallback(() => {
    if (!parsed) return;
    void runTrade2Query(
      parsed,
      modFiltersRef.current,
      {
        mode: listingModeRef.current,
        ...filterOptsRef.current,
      },
      true
    );
  }, [parsed, runTrade2Query]);

  const handleCopyWhisper = useCallback((listingId: string, text: string) => {
    void copyClipboardText(text).catch(() => {});
    setCopiedListingId(listingId);
    if (copiedListingTimerRef.current !== null) {
      window.clearTimeout(copiedListingTimerRef.current);
    }
    copiedListingTimerRef.current = window.setTimeout(() => {
      setCopiedListingId((cur) => (cur === listingId ? null : cur));
      copiedListingTimerRef.current = null;
    }, 1400);
  }, []);

  const accent = rarityAccent(parsed?.rarity || 'Unknown');
  const isFr = settings.locale === 'fr';

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden rounded-[10px] border border-[rgba(245,240,230,0.14)] bg-[#141412]/98 text-[11.5px] text-[#ece9e2] shadow-[0_24px_64px_rgba(0,0,0,0.82)] select-none">
      {/* 2px subtle rarity hairline */}
      <div className={`h-[2px] w-full shrink-0 ${accent.topBar}`} />

      {/* 36px Draggable Header */}
      <header
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          if (e.buttons === 1) void startDraggingCurrentWindow();
        }}
        className="flex h-9 shrink-0 cursor-move items-center justify-between border-b border-[rgba(245,240,230,0.08)] bg-[#181816] px-3"
      >
        <div className="flex min-w-0 items-center gap-2">
          <NexusCrest className="h-3.5 w-3.5 shrink-0" />
          <span className="font-display text-[12px] font-semibold text-[#ece9e2]">
            Price Check
          </span>
          <span className="truncate font-mono-num text-[10px] text-[#938e85]">
            {settings.defaultAlvaLeague}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {tradeResult && tradeResult.elapsedMs !== undefined && !loading && (
            <span
              title={
                tradeResult.cached
                  ? isFr
                    ? 'Servi depuis le cache mémoire 3 min (0 requête GGG)'
                    : 'Served from 3 min in-memory LRU cache (0 GGG calls)'
                  : `POST /search ${formatLatency(tradeResult.searchMs)} + GET /fetch ${formatLatency(tradeResult.fetchMs)}`
              }
              className={`rounded-md border px-1.5 py-0.5 font-mono-num text-[10px] ${
                tradeResult.cached
                  ? 'border-[#4eae80]/35 bg-[#4eae80]/12 text-[#7fd1a8]'
                  : 'border-[rgba(245,240,230,0.09)] bg-[rgba(245,240,230,0.03)] text-[#938e85]'
              }`}
            >
              {tradeResult.cached ? 'Cache <1ms' : formatLatency(tradeResult.elapsedMs)}
            </span>
          )}
          {(tradeResult?.rateLimit || progress?.rateLimit) &&
            (() => {
              const rl = (tradeResult?.rateLimit || progress?.rateLimit)!;
              return (
                <span
                  title={`GGG Trade2 Rate Limit (${rl.rule})`}
                  className={`rounded-md border px-1.5 py-0.5 font-mono-num text-[10px] ${
                    (rl.remaining ?? 5) <= 1
                      ? 'border-[#d69a47]/40 bg-[#d69a47]/14 text-[#ecc280]'
                      : 'border-[rgba(245,240,230,0.09)] bg-[rgba(245,240,230,0.03)] text-[#938e85]'
                  }`}
                >
                  {rl.remaining}/{rl.max}
                </span>
              );
            })()}
          <button
            type="button"
            onClick={() => setPinned((p) => !p)}
            title={
              pinned
                ? isFr
                  ? 'Détacher (fermeture auto hors focus)'
                  : 'Unpin (auto-hide on click outside)'
                : isFr
                  ? 'Épingler le popup'
                  : 'Pin popup open'
            }
            aria-label={pinned ? 'Unpin popup' : 'Pin popup'}
            className={`flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${
              pinned
                ? 'border-[#c99c5e]/50 bg-[#c99c5e]/18 text-[#e5c799]'
                : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:bg-[#232320] hover:text-[#ece9e2]'
            }`}
          >
            {pinned ? <Pin className="h-3 w-3" /> : <PinOff className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={() => void hidePriceCheckWindow().catch(() => {})}
            title="Close (ESC)"
            aria-label="Close popup"
            className="flex h-6 w-6 items-center justify-center rounded-md border border-[rgba(245,240,230,0.09)] text-[#938e85] transition-colors hover:border-[#d85c5c]/45 hover:bg-[#d85c5c]/14 hover:text-[#f0a5a5]"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </header>

      {!parsed ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3.5 p-6 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[rgba(245,240,230,0.09)] bg-[#1c1c19] text-[#c99c5e]">
            {nonPoeClipboardHint ? (
              <AlertTriangle className="h-4.5 w-4.5 text-[#d69a47]" />
            ) : (
              <Search className="h-4.5 w-4.5" />
            )}
          </div>
          {nonPoeClipboardHint && (
            <div className="max-w-[340px] rounded-md border border-[#d69a47]/40 bg-[#d69a47]/10 px-3 py-2 text-[11px] text-[#ecc280]">
              {isFr
                ? `Le presse-papiers ne contient pas un objet PoE2 valide. Place le curseur sur un objet dans PoE2 avant d'appuyer sur ${settings.hotkeys.priceCheck}.`
                : `Clipboard text is not a valid PoE2 item. Focus Path of Exile 2 and hover an item before pressing ${settings.hotkeys.priceCheck}.`}
            </div>
          )}
          <div className="space-y-1">
            <p className="font-display text-[13px] font-semibold text-[#ece9e2]">
              {isFr
                ? `Survole un objet dans PoE2 et appuie sur ${settings.hotkeys.priceCheck}`
                : `Hover any item in PoE2 and press ${settings.hotkeys.priceCheck}`}
            </p>
            <p className="text-[11.5px] text-[#938e85]">
              {isFr
                ? 'Prix Alva + Trade2, Tiers T1/T2, affixes libres et Radar Waystone.'
                : 'Live Alva + Trade2 prices, T1/T2 tiers, open affixes & Waystone Radar.'}
            </p>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => evaluateIncomingItemText(POPUP_DEMO_RARE, true)}
              className="nx-btn-primary px-3 py-1.5 text-[11px]"
            >
              {isFr ? 'Tester Rare T1' : 'Demo Rare T1'}
            </button>
            <button
              type="button"
              onClick={() => evaluateIncomingItemText(POPUP_DEMO_WAYSTONE, true)}
              className="nx-btn px-3 py-1.5 text-[11px]"
            >
              {isFr ? 'Tester Waystone T15' : 'Demo Waystone T15'}
            </button>
          </div>
          <p className="font-mono-num text-[10px] text-[#747068]">
            {statsCount > 0
              ? isFr
                ? `${statsCount} stats GGG Trade2 prêtes`
                : `${statsCount} GGG Trade2 stats ready`
              : isFr
                ? 'Chargement des stats GGG Trade2…'
                : 'Loading GGG Trade2 stats…'}
          </p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Item Title & Metadata Banner */}
          <div className={`shrink-0 border-b px-3 py-2.5 ${accent.border} ${accent.bg}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className={`truncate font-display text-[13px] font-semibold ${accent.text}`}>
                  {parsed.name}
                </div>
                {parsed.baseType && parsed.baseType !== parsed.name && (
                  <div className="truncate text-[11px] text-[#b5b0a6]">{parsed.baseType}</div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1 text-[10px]">
                {researchLinks && (
                  <>
                    <button
                      type="button"
                      onClick={() => void openPoeUrl(researchLinks.poe2dbUrl).catch(() => {})}
                      title="Open on PoE2DB"
                      className="rounded-md border border-[rgba(245,240,230,0.1)] bg-[rgba(245,240,230,0.03)] px-2 py-0.5 text-[#b5b0a6] transition-colors hover:border-[#c99c5e]/50 hover:text-[#ece9e2]"
                    >
                      DB
                    </button>
                    <button
                      type="button"
                      onClick={() => void openPoeUrl(researchLinks.wikiUrl).catch(() => {})}
                      title="Open on PoE2Wiki"
                      className="rounded-md border border-[rgba(245,240,230,0.1)] bg-[rgba(245,240,230,0.03)] px-2 py-0.5 text-[#b5b0a6] transition-colors hover:border-[#c99c5e]/50 hover:text-[#ece9e2]"
                    >
                      Wiki
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void openPoeUrl(researchLinks.craftOfExileUrl).catch(() => {})
                      }
                      title="Open Craft of Exile 2"
                      className="rounded-md border border-[rgba(245,240,230,0.1)] bg-[rgba(245,240,230,0.03)] px-2 py-0.5 text-[#b5b0a6] transition-colors hover:border-[#c99c5e]/50 hover:text-[#ece9e2]"
                    >
                      CoE
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Affix & Tier Crafting Strip (Ctrl+Alt+C) */}
            {parsed.affixSummary?.hasAdvancedData && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1 font-mono-num text-[10px]">
                <span className="rounded-md border border-[rgba(245,240,230,0.1)] bg-[#111110]/70 px-1.5 py-0.5 text-[#b5b0a6]">
                  {parsed.affixSummary.prefixes}/{parsed.affixSummary.maxPrefixes}P ·{' '}
                  {parsed.affixSummary.suffixes}/{parsed.affixSummary.maxSuffixes}S
                </span>
                {parsed.affixSummary.openPrefixes > 0 && (
                  <span className="rounded-md border border-[#4eae80]/35 bg-[#4eae80]/12 px-1.5 py-0.5 font-medium text-[#7fd1a8]">
                    +{parsed.affixSummary.openPrefixes} Open P
                  </span>
                )}
                {parsed.affixSummary.openSuffixes > 0 && (
                  <span className="rounded-md border border-[#6b9bc3]/35 bg-[#6b9bc3]/12 px-1.5 py-0.5 font-medium text-[#9bc4e6]">
                    +{parsed.affixSummary.openSuffixes} Open S
                  </span>
                )}
                {parsed.affixSummary.t1Count > 0 && (
                  <span className="rounded-md border border-[#c99c5e]/45 bg-[#c99c5e]/16 px-1.5 py-0.5 font-semibold text-[#eed49f]">
                    {parsed.affixSummary.t1Count}× T1
                  </span>
                )}
                {parsed.affixSummary.t2Count > 0 && (
                  <span className="rounded-md border border-[#6b9bc3]/30 bg-[#6b9bc3]/10 px-1.5 py-0.5 text-[#9bc4e6]">
                    {parsed.affixSummary.t2Count}× T2
                  </span>
                )}
              </div>
            )}

            {/* 1-Second Decision Verdict & Craft Advisor */}
            <DecisionVerdictCard
              decisionVerdict={decisionVerdict}
              craftPlan={craftPlan}
              slotWeightedUpgrade={slotWeightedUpgrade}
              craftDrawerOpen={craftDrawerOpen}
              onToggleCraftDrawer={() => setCraftDrawerOpen((v) => !v)}
              isFr={isFr}
            />

            {/* PoB2 Headless Build Delta Strip */}
            {parsed.rarity !== 'Currency' &&
              parsed.rarity !== 'Gem' &&
              !waystoneEval?.isWaystone && (
                <Pob2DeltaStrip
                  parsed={parsed}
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

            {/* Interactive Stat Chips */}
            <div className="mt-2 flex flex-wrap gap-1 font-mono-num text-[10px]">
              {parsed.areaLevel !== undefined && (
                <span className="rounded-md border border-[#c99c5e]/35 bg-[#c99c5e]/12 px-1.5 py-0.5 text-[#e5c799]">
                  Area {parsed.areaLevel}
                </span>
              )}
              {parsed.unidentified && (
                <span className="rounded-md border border-[#d85c5c]/40 bg-[#d85c5c]/14 px-1.5 py-0.5 text-[#f0a5a5]">
                  {isFr ? 'Non identifié' : 'Unidentified'}
                </span>
              )}
              {parsed.rarity !== 'Currency' && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !useBaseType;
                    setUseBaseType(next);
                    scheduleRequery(modFilters, { base: next });
                  }}
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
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
              {parsed.itemLevel !== undefined && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !includeIlvl;
                    setIncludeIlvl(next);
                    scheduleRequery(modFilters, { ilvl: next });
                  }}
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    includeIlvl
                      ? 'border-[#c99c5e]/50 bg-[#c99c5e]/16 text-[#eed49f]'
                      : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                  }`}
                >
                  iLvl {parsed.itemLevel}
                </button>
              )}
              {weaponArchetype !== 'none' && (
                <span
                  title={
                    weaponArchetype === 'caster'
                      ? isFr
                        ? 'Profil arme caster (+Sort, Vitesse d’incantation, Esprit, Crit — DPS attaque désactivé)'
                        : 'Caster weapon profile (+Skills, Cast Speed, Spirit, Crit — attack DPS disabled)'
                      : isFr
                        ? 'Profil arme d’attaque (split Q20 pDPS/eDPS/DPS + priorité Crit/AS/+Skills/+Proj)'
                        : 'Attack weapon profile (Q20 pDPS/eDPS/DPS split + Crit/AS/+Skills/+Proj priority)'
                  }
                  className={`rounded-md border px-1.5 py-0.5 capitalize ${
                    weaponArchetype === 'caster'
                      ? 'border-[#9b7bc4]/35 bg-[#9b7bc4]/12 text-[#c7b0e8]'
                      : 'border-[#d69a47]/35 bg-[#d69a47]/12 text-[#ecc280]'
                  }`}
                >
                  {weaponArchetype}
                </span>
              )}
              {parsed.offense.totalDps !== undefined && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !includeDps;
                    setIncludeDps(next);
                    scheduleRequery(modFilters, { dps: next });
                  }}
                  title={isFr ? 'Filtre Total DPS (Q20, -15%)' : 'Total DPS filter (Q20, -15%)'}
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    includeDps
                      ? 'border-[#d69a47]/50 bg-[#d69a47]/16 text-[#ecc280]'
                      : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                  }`}
                >
                  DPS {parsed.offense.q20TotalDps ?? parsed.offense.totalDps}
                  {parsed.offense.q20TotalDps ? ' Q20' : ''}
                </button>
              )}
              {(parsed.offense.q20PhysicalDps ?? parsed.offense.physicalDps ?? 0) > 50 && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !includePdps;
                    setIncludePdps(next);
                    scheduleRequery(modFilters, { pdps: next });
                  }}
                  title={
                    isFr
                      ? `pDPS (${Math.round((dpsPlan?.physicalShare ?? 0) * 100)}% du total — auto ≥ 67%)`
                      : `pDPS (${Math.round((dpsPlan?.physicalShare ?? 0) * 100)}% of total — auto ≥ 67%)`
                  }
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    includePdps
                      ? 'border-[#d97b38]/50 bg-[#d97b38]/16 text-[#f0b484]'
                      : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                  }`}
                >
                  pDPS {parsed.offense.q20PhysicalDps ?? parsed.offense.physicalDps}
                  {parsed.offense.q20PhysicalDps ? ' Q20' : ''}
                </button>
              )}
              {parsed.offense.elementalDps !== undefined && parsed.offense.elementalDps > 50 && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !includeEdps;
                    setIncludeEdps(next);
                    scheduleRequery(modFilters, { edps: next });
                  }}
                  title={
                    isFr
                      ? `eDPS (${Math.round((dpsPlan?.elementalShare ?? 0) * 100)}% du total — auto ≥ 67%)`
                      : `eDPS (${Math.round((dpsPlan?.elementalShare ?? 0) * 100)}% of total — auto ≥ 67%)`
                  }
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    includeEdps
                      ? 'border-[#6b9bc3]/50 bg-[#6b9bc3]/16 text-[#9bc4e6]'
                      : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                  }`}
                >
                  eDPS {parsed.offense.elementalDps}
                </button>
              )}
              {(parsed.defenses.energyShield ||
                parsed.defenses.evasion ||
                parsed.defenses.armour) && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !includeDef;
                    setIncludeDef(next);
                    scheduleRequery(modFilters, { def: next });
                  }}
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    includeDef
                      ? 'border-[#6b9bc3]/50 bg-[#6b9bc3]/16 text-[#9bc4e6]'
                      : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                  }`}
                >
                  {parsed.defenses.energyShield
                    ? `ES ${parsed.defenses.q20EnergyShield ?? parsed.defenses.energyShield}`
                    : parsed.defenses.evasion
                      ? `EV ${parsed.defenses.q20Evasion ?? parsed.defenses.evasion}`
                      : `AR ${parsed.defenses.q20Armour ?? parsed.defenses.armour}`}
                  {(parsed.defenses.q20EnergyShield ||
                    parsed.defenses.q20Evasion ||
                    parsed.defenses.q20Armour) &&
                    ' Q20'}
                </button>
              )}
              {parsed.spirit !== undefined && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !includeSpirit;
                    setIncludeSpirit(next);
                    scheduleRequery(modFilters, { spirit: next });
                  }}
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    includeSpirit
                      ? 'border-[#d69a47]/45 bg-[#d69a47]/15 text-[#ecc280]'
                      : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                  }`}
                >
                  Spirit {parsed.spirit}
                </button>
              )}
              {parsed.sockets !== undefined && parsed.sockets > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !includeSockets;
                    setIncludeSockets(next);
                    scheduleRequery(modFilters, { socks: next });
                  }}
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    includeSockets
                      ? 'border-[#c99c5e]/50 bg-[#c99c5e]/16 text-[#eed49f]'
                      : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                  }`}
                >
                  {parsed.sockets}S
                </button>
              )}
              {parsed.rarity !== 'Currency' && (
                <button
                  type="button"
                  onClick={() => {
                    const next =
                      corruptedFilter === 'any'
                        ? 'no'
                        : corruptedFilter === 'no'
                          ? 'yes'
                          : 'any';
                    setCorruptedFilter(next);
                    scheduleRequery(modFilters, { corr: next });
                  }}
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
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
          </div>

          {/* Instant Waystone Hazard Radar */}
          {waystoneEval?.isWaystone && (
            <WaystoneRadarCard
              waystoneEval={waystoneEval}
              waystoneProfile={waystoneProfile}
              onChangeProfile={setWaystoneProfile}
              sourceTag="popup"
              isFr={isFr}
            />
          )}

          {/* Instant Alva Exchange Hero Card */}
          {alvaMatch && (
            <div className="shrink-0 border-b border-[rgba(245,240,230,0.08)] bg-[#191815] px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#e5c799]">
                  <Coins className="h-3.5 w-3.5 text-[#c99c5e]" />
                  Alva Live ·{' '}
                  {getLocalizedItemName(
                    resolveCatalogItem(alvaMatch.item.itemId),
                    settings.locale
                  )}
                </span>
                <PriceCheckMiniSpark pts={alvaMatch.item.sparkline} />
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 font-mono-num">
                <div className="rounded-md border border-[rgba(245,240,230,0.08)] bg-[#131311] px-2.5 py-1.5">
                  <div className="font-sans text-[10px] text-[#938e85]">
                    {isFr ? 'Unitaire' : 'Unit'}
                  </div>
                  <div className="text-[12.5px] font-semibold text-[#ece9e2]">
                    {formatPrice(alvaMatch.item.priceInDivine)} Div
                  </div>
                  <div className="text-[10px] text-[#938e85]">
                    {formatPrice(alvaMatch.item.priceInExalted)} Ex
                  </div>
                </div>
                <div className="rounded-md border border-[#c99c5e]/35 bg-[#131311] px-2.5 py-1.5">
                  <div className="font-sans text-[10px] text-[#c99c5e]">
                    Stack ×{alvaMatch.stackCount}
                  </div>
                  <div className="text-[12.5px] font-semibold text-[#eed49f]">
                    {formatPrice(alvaMatch.stackValueDivine)} Div
                  </div>
                  <div className="text-[10px] text-[#938e85]">
                    {formatPrice(alvaMatch.stackValueExalted)} Ex
                  </div>
                </div>
                <div className="rounded-md border border-[rgba(245,240,230,0.08)] bg-[#131311] px-2.5 py-1.5">
                  <div className="font-sans text-[10px] text-[#938e85]">Vol 24h</div>
                  <div className="text-[12.5px] font-semibold text-[#ece9e2]">
                    {formatNumber(alvaMatch.item.volume24hDivine)} Div
                  </div>
                  <div
                    className={`text-[10px] ${
                      (alvaMatch.item.change24hPct ?? 0) >= 0
                        ? 'text-[#7fd1a8]'
                        : 'text-[#f0a5a5]'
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

          {/* Listing Mode + Trade2 Action Bar */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[rgba(245,240,230,0.08)] bg-[#161614] px-3 py-1.5">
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
                  onClick={() => {
                    setListingMode(mode);
                    scheduleRequery(modFilters, { mode });
                  }}
                  className={`rounded-[5px] px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                    listingMode === mode
                      ? 'bg-[#252521] text-[#ece9e2]'
                      : 'text-[#938e85] hover:text-[#ece9e2]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              {(tradeResult?.tradeUrl || progress?.tradeUrl) && (
                <button
                  type="button"
                  onClick={() =>
                    void openPoeUrl((tradeResult?.tradeUrl || progress?.tradeUrl)!).catch(() => {})
                  }
                  className="nx-btn flex h-6.5 items-center gap-1 px-2 text-[10.5px]"
                >
                  <ExternalLink className="h-3 w-3" />
                  Trade2
                </button>
              )}
              <button
                type="button"
                disabled={loading}
                onClick={handleForceSearch}
                title={
                  isFr
                    ? 'Lancer une recherche live immédiate (ignore le cache 3 min)'
                    : 'Run immediate live query (bypass 3 min cache)'
                }
                className="nx-btn-primary flex h-6.5 items-center gap-1.5 px-2.5 text-[10.5px]"
              >
                {loading ? (
                  <RefreshCw className="h-3 w-3 animate-spin" />
                ) : (
                  <Search className="h-3 w-3" />
                )}
                {loading
                  ? isFr
                    ? 'En cours'
                    : 'Loading'
                  : pendingRequery
                    ? isFr
                      ? 'Mettre à jour…'
                      : 'Updating…'
                    : isFr
                      ? 'Chercher'
                      : 'Search'}
              </button>
            </div>
          </div>

          {/* Scrollable Body: Mod Filters + Fair Price Band + Listings */}
          <div className="min-h-0 flex-1 overflow-y-auto bg-[#121210]">
            <ModFilterMatrix
              modFilters={modFilters}
              exactRollMode={exactRollMode}
              isFr={isFr}
              onUpdateMods={(next, delayMs) => {
                setModFilters(next);
                scheduleRequery(next, undefined, delayMs);
              }}
              onAutoSelect={() => {
                if (!parsed) return;
                const next = matchItemModsToTrade2Stats(parsed, statIndexRef.current, {
                  dpsFilterActive: includeDps || includePdps || includeEdps,
                });
                setExactRollMode(false);
                setModFilters(next);
                scheduleRequery(next);
              }}
              onToggleExactMode={(nextExact, nextMods) => {
                setExactRollMode(nextExact);
                setModFilters(nextMods);
                scheduleRequery(nextMods);
              }}
            />

            <Trade2ResultsList
              tradeResult={tradeResult}
              analytics={analytics}
              loading={loading}
              progress={progress}
              error={error}
              copiedListingId={copiedListingId}
              locale={settings.locale}
              onRetry={handleForceSearch}
              onCopyWhisper={handleCopyWhisper}
            />
          </div>

          {/* Recent Check History Strip */}
          {history.length > 1 && (
            <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-t border-[rgba(245,240,230,0.08)] bg-[#151513] px-2.5 py-1.5 text-[10px]">
              <History className="h-3 w-3 shrink-0 text-[#747068]" />
              {history.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => evaluateIncomingItemText(h.raw, false)}
                  className={`max-w-[116px] shrink-0 truncate rounded-md border px-2 py-0.5 transition-colors ${
                    h.raw === rawText
                      ? 'border-[#c99c5e]/50 bg-[#c99c5e]/16 text-[#eed49f]'
                      : 'border-[rgba(245,240,230,0.08)] text-[#938e85] hover:border-[rgba(245,240,230,0.2)] hover:text-[#ece9e2]'
                  }`}
                >
                  {h.label}
                </button>
              ))}
            </div>
          )}

          {/* Compact Footer Hint */}
          <footer className="flex h-6 shrink-0 items-center justify-between border-t border-[rgba(245,240,230,0.08)] bg-[#181816] px-3 font-mono-num text-[9.5px] text-[#747068]">
            <span>
              ESC {isFr ? 'fermer' : 'close'} · {settings.hotkeys.priceCheck} ·{' '}
              {isFr ? 'Clic ligne = whisper' : 'Click row = whisper'}
            </span>
            <span>{statsCount > 0 ? `${statsCount} stats` : 'Alva + Trade2'}</span>
          </footer>
        </div>
      )}
    </div>
  );
};
