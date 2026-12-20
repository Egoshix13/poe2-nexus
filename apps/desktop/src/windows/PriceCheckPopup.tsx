import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BUILD_ARCHETYPES,
  DEFAULT_SETTINGS,
  analyzeTrade2Listings,
  buildAdvancedTrade2Payload,
  buildItemCraftPlan,
  buildItemResearchLinks,
  buildTrade2StatIndex,
  buildWeightedSlotUpgradeQuery,
  compareClipboardItemDeterministic,
  computeItemDecisionVerdict,
  computeSmartMinRoll,
  computeWeaponDpsFilterPlan,
  enrichPob2Comparison,
  evaluateWaystoneItem,
  getDefaultFatalIdsForArchetype,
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
  type BuildArchetypeId,
  type ItemVerdictAction,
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
  ArrowUpRight,
  Check,
  Clock,
  Coins,
  Copy,
  ExternalLink,
  Hammer,
  History,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import {
  compareItemWithPob2,
  copyClipboardText,
  equipLocalPob2Item,
  fetchAlvaOverview,
  fetchDualTrade2Stats,
  getActivePob2Build,
  hidePriceCheckWindow,
  loadSettings,
  openPoeUrl,
  queryTrade2PriceCheck,
  startDraggingCurrentWindow,
  subscribeTauriEvent,
} from '../lib/bridge';
import {
  LS_WAYSTONE_PROFILE,
  loadWaystoneProfile,
  saveWaystoneProfile,
  type SavedWaystoneProfile,
} from '../lib/waystoneProfile';
import { formatNumber, formatPrice, formatRelativeTime } from '../lib/format';
import { NexusCrest } from '../components/chrome/Sigils';

function rarityAccent(rarity: string): {
  border: string;
  text: string;
  bg: string;
  topBar: string;
} {
  switch (rarity) {
    case 'Unique':
      return {
        border: 'border-[#af6025]/45',
        text: 'text-[#e89452]',
        bg: 'bg-[#1a1511]',
        topBar: 'bg-[#d97b38]',
      };
    case 'Rare':
      return {
        border: 'border-[#c99c5e]/35',
        text: 'text-[#eed49f]',
        bg: 'bg-[#191814]',
        topBar: 'bg-[#c99c5e]',
      };
    case 'Magic':
      return {
        border: 'border-[#6b9bc3]/40',
        text: 'text-[#9ac3e8]',
        bg: 'bg-[#15181d]',
        topBar: 'bg-[#6b9bc3]',
      };
    case 'Currency':
      return {
        border: 'border-[#c99c5e]/40',
        text: 'text-[#e9cf96]',
        bg: 'bg-[#191814]',
        topBar: 'bg-[#c99c5e]',
      };
    case 'Gem':
      return {
        border: 'border-[#3aa39a]/40',
        text: 'text-[#6fd4c9]',
        bg: 'bg-[#141a19]',
        topBar: 'bg-[#3aa39a]',
      };
    default:
      return {
        border: 'border-[rgba(245,240,230,0.09)]',
        text: 'text-[#ece9e2]',
        bg: 'bg-[#181816]',
        topBar: 'bg-[#747068]',
      };
  }
}

const POPUP_DEMO_RARE = `Item Class: Body Armours
Rarity: Rare
Gale Shroud
Waxed Jacket
--------
Quality: +10% (augmented)
Evasion Rating: 420
Energy Shield: 240
--------
Item Level: 82
--------
{ Prefix Modifier "Prime" (Tier: 1) — Life }
+106(100-109) to maximum Life
{ Prefix Modifier "Resplendent" (Tier: 1) — Defences, Energy Shield }
+64(55-65) to maximum Energy Shield
{ Suffix Modifier "of the Magma" (Tier: 1) — Elemental, Fire, Resistance }
+44(41-45)% to Fire Resistance
{ Suffix Modifier "of the Tempest" (Tier: 2) — Elemental, Lightning, Resistance }
+38(36-40)% to Lightning Resistance`;

const POPUP_DEMO_WAYSTONE = `Item Class: Waystones
Rarity: Rare
Blighted Crucible
Waystone (Tier 15)
--------
Waystone Tier: 15
Waystone Drop Chance: +275%
Item Rarity: +90%
Monster Pack Size: +32%
--------
Monsters Penetrate 15% Elemental Resistances
Players have 40% less Recovery Rate of Life and Energy Shield
Area has patches of Burning Ground`;

function modBadgeStyle(kind: MatchedModFilter['kind']): string {
  switch (kind) {
    case 'pseudo':
      return 'bg-[#4eae80]/14 text-[#7fd1a8] border-[#4eae80]/30';
    case 'implicit':
      return 'bg-[#c99c5e]/14 text-[#e5c799] border-[#c99c5e]/30';
    case 'rune':
      return 'bg-[#6b9bc3]/14 text-[#9bc4e6] border-[#6b9bc3]/30';
    case 'desecrated':
      return 'bg-[#9b7bc4]/14 text-[#c7b0e8] border-[#9b7bc4]/30';
    case 'fractured':
      return 'bg-[#d69a47]/15 text-[#ecc280] border-[#d69a47]/35';
    case 'enchant':
      return 'bg-[#6b9bc3]/14 text-[#9bc4e6] border-[#6b9bc3]/30';
    default:
      return 'bg-[rgba(245,240,230,0.04)] text-[#938e85] border-[rgba(245,240,230,0.09)]';
  }
}

function formatLatency(ms?: number): string {
  if (ms === undefined || ms === null) return '';
  if (ms <= 1) return '<1ms';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatFallbackNotice(result: Trade2PriceCheckResult, isFr: boolean): string {
  if (!result.fallbackNote) return '';
  if (!isFr) return result.fallbackNote;
  if (result.fallbackKind === 'rate_limit') {
    return 'Limite GGG Trade2 active — affichage des prix récents en cache.';
  }
  if (result.fallbackKind === 'gateway' || result.staleFallback) {
    return 'Serveur GGG temporairement saturé — affichage des prix récents en cache.';
  }
  return "Base exacte inconnue sur Trade2 — élargie automatiquement à la classe d'objet.";
}

function verdictStyle(action: ItemVerdictAction): {
  box: string;
  badge: string;
  headline: string;
} {
  switch (action) {
    case 'equip':
      return {
        box: 'border-[#4eae80]/40 bg-[#4eae80]/10',
        badge: 'border-[#4eae80]/45 bg-[#4eae80]/20 text-[#7fd1a8]',
        headline: 'text-[#d9f1e4]',
      };
    case 'sell':
      return {
        box: 'border-[#c99c5e]/45 bg-[#c99c5e]/11',
        badge: 'border-[#c99c5e]/50 bg-[#c99c5e]/22 text-[#eed49f]',
        headline: 'text-[#f2e6cf]',
      };
    case 'craft':
      return {
        box: 'border-[#6b9bc3]/40 bg-[#6b9bc3]/10',
        badge: 'border-[#6b9bc3]/45 bg-[#6b9bc3]/20 text-[#9bc4e6]',
        headline: 'text-[#dceaf6]',
      };
    case 'vendor':
      return {
        box: 'border-[#d85c5c]/35 bg-[#d85c5c]/9',
        badge: 'border-[#d85c5c]/40 bg-[#d85c5c]/18 text-[#f0a5a5]',
        headline: 'text-[#d7c6c6]',
      };
    default:
      return {
        box: 'border-[rgba(245,240,230,0.12)] bg-[#111110]/70',
        badge: 'border-[rgba(245,240,230,0.14)] bg-[rgba(245,240,230,0.06)] text-[#b5b0a6]',
        headline: 'text-[#c9c4ba]',
      };
  }
}

export const PriceCheckPopup: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [alvaOverview, setAlvaOverview] = useState<AlvaOverviewPayload | null>(null);
  const [statIndex, setStatIndex] = useState<Trade2StatIndex | null>(null);
  const [statsCount, setStatsCount] = useState(0);

  const [rawText, setRawText] = useState('');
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

  const settingsReadyRef = useRef<Promise<AppSettings> | null>(null);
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
    const settingsPromise = loadSettings().catch(() => DEFAULT_SETTINGS);
    settingsReadyRef.current = settingsPromise;
    let resolveStatsGate!: (idx: Trade2StatIndex | null) => void;
    statsLoadPromiseRef.current = new Promise<Trade2StatIndex | null>((resolve) => {
      resolveStatsGate = resolve;
    });

    void (async () => {
      try {
        const s = await settingsPromise;
        if (!active) {
          resolveStatsGate(null);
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
        const [overview, stats, activePob2] = await Promise.all([
          fetchAlvaOverview(effectiveSettings.defaultAlvaLeague, 12, effectiveSettings.workerUrl).catch(
            () => null
          ),
          fetchDualTrade2Stats(false, initLocales).catch(() => []),
          getActivePob2Build().catch(() => null),
        ]);
        if (!active) {
          resolveStatsGate(null);
          return;
        }
        if (overview) setAlvaOverview(overview);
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
      }
    })();

    return () => {
      active = false;
      resolveStatsGate(null);
    };
  }, []);

  // ESC closes popup; blur auto-closes when unpinned
  useEffect(() => {
    let blurTimer: number | null = null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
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
          // Never spawn LuaJIT on untranslated non-EN text or lossy Lv1 synthetic armour/weapon bases;
          // immediately compute deterministic Q20 DPS/Defense fallback against the active PoB2 build.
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
            // If Rust auto-selected a PoB2 build on first Ctrl+E, hydrate active build state immediately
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
      parsed.rarity !== 'Currency' &&
      parsed.rarity !== 'Gem' &&
      Boolean(mapTradeCategoryToSlot(parsed.tradeCategory) || parsed.tradeCategory === 'jewel')
    ) {
      const tr = translateClipboardItemToEnglishForPob2(parsed, statIndex);
      if (tr.verified) {
        runPob2Compare(rawText, parsed, statIndex);
      }
    }
  }, [parsed, rawText, statIndex, runTrade2Query, runPob2Compare]);

  const evaluateIncomingItemText = useCallback(
    (itemText: string, addToHistory = true) => {
      if (!itemText) return;
      const evalSeq = ++evalSeqRef.current;
      // Cancel any in-flight or debounced Trade2 query from the previous item
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      setPendingRequery(false);
      activeReqTokenRef.current = '';
      setLoading(false);
      setRawText(itemText);
      setTradeResult(null);
      setProgress(null);
      setError(null);
      setWaystoneProfile(loadWaystoneProfile());

      const nextParsed = parsePoe2ClipboardItem(itemText);
      if (!nextParsed) return;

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
        void fetchAlvaOverview(
          settingsRef.current.defaultAlvaLeague,
          12,
          settingsRef.current.workerUrl
        )
          .then((ov) => {
            if (mountedRef.current) setAlvaOverview(ov);
          })
          .catch(() => {});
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

      // Cancel any in-flight PoB2 compare from previous item
      ++pob2ReqRef.current;
      pob2TranslatedKeyRef.current = '';
      matchedLocaleKeyRef.current = statIndexRef.current
        ? `${itemText}::${statLoadedKeyRef.current}`
        : '';
      ownEquipUntilRef.current = 0;
      setPob2Result(null);
      setPob2SelectedSlot(null);
      setPob2EquippedFlash(null);
      setPob2EquipError(null);
      setPob2Equipping(false);
      setCraftDrawerOpen(false);

      // Instant Alva Match OR Waystone Hazard Radar: skip automatic Trade2 & PoB2 hits (0ms)
      const instantAlva = matchAlvaPriceCheck(nextParsed, alvaRef.current);
      const prof = loadWaystoneProfile();
      const wsCheck = evaluateWaystoneItem(nextParsed, prof.archetype, prof.fatalModIds);
      if (instantAlva || (wsCheck.isWaystone && nextParsed.rarity !== 'Unique')) {
        setPob2Loading(false);
        return;
      }

      // Run PoB2 headless delta comparison in parallel (never blocks Trade2).
      // Use locale-agnostic tradeCategory first so localized Flasks/Tablets/Fragments never spawn PoB2.
      const tradeCatLow = (nextParsed.tradeCategory || '').toLowerCase();
      const isEquippable =
        nextParsed.rarity !== 'Currency' &&
        nextParsed.rarity !== 'Gem' &&
        !wsCheck.isWaystone &&
        (Boolean(mapTradeCategoryToSlot(nextParsed.tradeCategory)) ||
          tradeCatLow === 'jewel' ||
          (!tradeCatLow &&
            ![
              'flask',
              'flacon',
              'flasche',
              'frasco',
              'флакон',
              'charm',
              'charme',
              'map',
              'carte',
              'fragment',
              'card',
              'tablet',
              'tablette',
              'currency',
              'monnaie',
              'gem',
              'gemme',
            ].some((k) => (nextParsed.itemClass || '').toLowerCase().includes(k))));
      if (isEquippable) {
        if (nextParsed.clientLocale !== 'en' && !statIndexRef.current && statsLoadPromiseRef.current) {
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

      // Prevent cold-start double-fire: if stats index is still booting and the item has mods,
      // wait briefly (up to 1.5s) so we send ONE accurate query instead of 2 back-to-back searches.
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
          if (idx) setModFilters(resolvedMods);
          void runTrade2Query(nextParsed, resolvedMods, queryOpts);
        });
        return;
      }

      void runTrade2Query(nextParsed, initialMods, queryOpts);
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

    register<AppSettings>('nexus://settings-updated', (s) => {
      if (!s) return;
      const prev = settingsRef.current;
      settingsLoadedRef.current = true;
      settingsRef.current = s;
      setSettings(s);
      if (s.defaultAlvaLeague !== prev.defaultAlvaLeague || s.workerUrl !== prev.workerUrl) {
        void fetchAlvaOverview(s.defaultAlvaLeague, 12, s.workerUrl)
          .then((ov) => {
            if (!disposed) setAlvaOverview(ov);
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

  // Coalesce rapid filter/mod clicks into ONE Trade2 request (prevents tripping GGG's 5:10:60 burst rule)
  const scheduleRequery = (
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
    const opts = {
      mode: overrides?.mode ?? listingMode,
      base: overrides?.base ?? useBaseType,
      ilvl: overrides?.ilvl ?? includeIlvl,
      socks: overrides?.socks ?? includeSockets,
      dps: overrides?.dps ?? includeDps,
      pdps: overrides?.pdps ?? includePdps,
      edps: overrides?.edps ?? includeEdps,
      def: overrides?.def ?? includeDef,
      spirit: overrides?.spirit ?? includeSpirit,
      corr: overrides?.corr ?? corruptedFilter,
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
  };

  const analytics = useMemo(() => {
    if (!tradeResult || tradeResult.listings.length === 0) return null;
    const rates = alvaOverview?.coreRates ?? {
      exaltedPerDivine: 220,
      chaosPerDivine: 24,
      exaltedPerChaos: 9.2,
    };
    return analyzeTrade2Listings(tradeResult.listings, rates);
  }, [tradeResult, alvaOverview]);

  const maxHistCount = useMemo(
    () => Math.max(1, ...(analytics?.histogram.map((b) => b.count) || [1])),
    [analytics]
  );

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
    const marketMedianDivine = analytics
      ? analytics.displayCurrency === 'divine'
        ? analytics.medianVal
        : analytics.medianVal / exPerDiv
      : null;
    const marketMedianExalted = analytics
      ? analytics.displayCurrency === 'exalted'
        ? analytics.medianVal
        : analytics.medianVal * exPerDiv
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
    const marketMedianDivine = analytics
      ? analytics.displayCurrency === 'divine'
        ? analytics.medianVal
        : analytics.medianVal / exPerDiv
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

  const accent = rarityAccent(parsed?.rarity || 'Unknown');
  const isFr = settings.locale === 'fr';

  const renderMiniSpark = (pts: number[]) => {
    if (pts.length < 2) return null;
    const finite = pts.filter((v) => Number.isFinite(v));
    if (finite.length < 2) return null;
    const min = Math.min(...finite);
    const max = Math.max(...finite);
    const span = max - min || 1;
    const coords = finite
      .map((v, i) => {
        const x = (i / (finite.length - 1)) * 96;
        const y = 21 - ((v - min) / span) * 16;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    const up = finite[finite.length - 1] >= finite[0];
    return (
      <svg viewBox="0 0 96 24" className="h-6 w-24 shrink-0">
        <polyline
          fill="none"
          stroke={up ? '#4eae80' : '#d85c5c'}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={coords}
        />
      </svg>
    );
  };

  const isRateLimitError = Boolean(error && /429|rate.?limit|cooldown|limite/i.test(error));
  const isGatewayError = Boolean(
    error && /HTTP 50[0234]|HTTP 52[0-6]|overloaded|Bad Gateway/i.test(error)
  );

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
        <div className="flex items-center gap-2 min-w-0">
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
            <Search className="h-4.5 w-4.5" />
          </div>
          <div className="space-y-1">
            <p className="font-display text-[13px] font-semibold text-[#ece9e2]">
              {isFr
                ? 'Survole un objet dans PoE2 et appuie sur Ctrl+E'
                : 'Hover any item in PoE2 and press Ctrl+E'}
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

            {/* Instant 1-Second Decision Verdict (Equip / Sell / Craft / Vendor) */}
            {decisionVerdict &&
              (() => {
                const vs = verdictStyle(decisionVerdict.action);
                const craftHint = isFr
                  ? decisionVerdict.craftHintFr
                  : decisionVerdict.craftHintEn;
                const topWeightHint = slotWeightedUpgrade
                  ? slotWeightedUpgrade.topWeights
                      .slice(0, 3)
                      .map((w) => (isFr ? w.labelFr : w.labelEn))
                      .join(', ')
                  : '';
                return (
                  <div className={`mt-2 rounded-md border px-2.5 py-1.5 ${vs.box}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 font-mono-num text-[9.5px] font-bold tracking-[0.04em] ${vs.badge}`}
                        >
                          {isFr ? decisionVerdict.badgeFr : decisionVerdict.badgeEn}
                        </span>
                        <span className={`truncate text-[10.5px] font-medium ${vs.headline}`}>
                          {isFr ? decisionVerdict.headlineFr : decisionVerdict.headlineEn}
                        </span>
                      </div>
                      {slotWeightedUpgrade && (
                        <button
                          type="button"
                          onClick={() =>
                            void openPoeUrl(slotWeightedUpgrade.tradeSearchUrl).catch(() => {})
                          }
                          title={
                            isFr
                              ? `Trade2 Weighted Sum (${slotWeightedUpgrade.usedLiveWeights ? 'Live PoB2' : 'Est.'}) · Top : ${topWeightHint} · ≤ ${slotWeightedUpgrade.budgetDivine} Div`
                              : `Trade2 Weighted Sum (${slotWeightedUpgrade.usedLiveWeights ? 'Live PoB2' : 'Est.'}) · Top: ${topWeightHint} · ≤ ${slotWeightedUpgrade.budgetDivine} Div`
                          }
                          className="flex shrink-0 items-center gap-0.5 rounded border border-[#c99c5e]/45 bg-[#111110]/70 px-1.5 py-0.5 font-mono-num text-[9.5px] font-medium text-[#eed49f] transition-colors hover:border-[#c99c5e]/75 hover:bg-[#c99c5e]/16"
                        >
                          <span>
                            Weighted ≤{slotWeightedUpgrade.budgetDivine}D
                          </span>
                          <ArrowUpRight className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </div>
                    {(craftHint || craftPlan) && (
                      <div className="mt-1 flex items-center justify-between gap-2 font-mono-num text-[9.5px] text-[#9bc4e6]">
                        <div className="flex min-w-0 items-center gap-1">
                          <Hammer className="h-2.5 w-2.5 shrink-0 text-[#6b9bc3]" />
                          <span className="truncate">
                            {craftHint ||
                              (isFr ? craftPlan?.headlineFr : craftPlan?.headlineEn)}
                          </span>
                        </div>
                        {craftPlan && craftPlan.steps.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setCraftDrawerOpen((v) => !v)}
                            className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-medium transition-colors ${
                              craftDrawerOpen
                                ? 'border-[#6b9bc3]/60 bg-[#6b9bc3]/20 text-[#dceaf6]'
                                : 'border-[#6b9bc3]/35 bg-[#111110]/70 text-[#9bc4e6] hover:border-[#6b9bc3]/60'
                            }`}
                          >
                            {isFr ? 'Coûts Alva' : 'Craft Alva'}
                            {craftPlan.cheapestRecommendedExalted !== null
                              ? ` · ${
                                  craftPlan.cheapestRecommendedDivine !== null &&
                                  craftPlan.cheapestRecommendedDivine >= 0.85
                                    ? `${craftPlan.cheapestRecommendedDivine.toFixed(1)}D`
                                    : `${Math.round(craftPlan.cheapestRecommendedExalted)}E`
                                }`
                              : ''}
                          </button>
                        )}
                      </div>
                    )}
                    {craftDrawerOpen && craftPlan && craftPlan.steps.length > 0 && (
                      <div className="mt-1.5 max-h-[116px] space-y-1 overflow-y-auto border-t border-[rgba(245,240,230,0.08)] pt-1.5 pr-0.5 font-mono-num text-[9.5px]">
                        {(craftPlan.marketCompareEn || craftPlan.marketCompareFr) && (
                          <div className="text-[9.5px] font-medium text-[#eed49f]">
                            {isFr ? craftPlan.marketCompareFr : craftPlan.marketCompareEn}
                          </div>
                        )}
                        {craftPlan.steps.map((st) => (
                          <div
                            key={st.id}
                            className="flex items-start justify-between gap-2 rounded border border-[rgba(245,240,230,0.06)] bg-[#111110]/70 px-2 py-1"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 font-sans text-[10px] font-medium text-[#ece9e2]">
                                <span className="truncate">{isFr ? st.titleFr : st.titleEn}</span>
                                {st.recommended && (
                                  <span className="shrink-0 rounded bg-[#4eae80]/16 px-1 py-0.2 font-mono-num text-[8.5px] text-[#7fd1a8]">
                                    {isFr ? 'OK' : 'BEST'}
                                  </span>
                                )}
                              </div>
                              <div className="truncate font-sans text-[9.5px] text-[#938e85]">
                                {isFr ? st.detailFr : st.detailEn}
                              </div>
                            </div>
                            <span className="shrink-0 font-semibold text-[#eed49f]">
                              {st.currencySummary}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

            {/* Standalone Craft Advisor / Weighted Strip when no Decision Verdict is present */}
            {!decisionVerdict && (craftPlan || slotWeightedUpgrade) && (
              <div className="mt-2 rounded-md border border-[rgba(245,240,230,0.1)] bg-[#111110]/75 px-2.5 py-1.5">
                <div className="flex items-center justify-between gap-2 font-mono-num text-[9.5px] text-[#9bc4e6]">
                  <div className="flex min-w-0 items-center gap-1">
                    {craftPlan && <Hammer className="h-2.5 w-2.5 shrink-0 text-[#6b9bc3]" />}
                    <span className="truncate">
                      {craftPlan
                        ? isFr
                          ? craftPlan.headlineFr
                          : craftPlan.headlineEn
                        : isFr
                          ? 'Recherche Trade2 pondérée PoB2'
                          : 'PoB2 Weighted Trade2 Upgrade'}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {craftPlan && craftPlan.steps.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCraftDrawerOpen((v) => !v)}
                        className={`rounded border px-1.5 py-0.5 text-[9px] font-medium transition-colors ${
                          craftDrawerOpen
                            ? 'border-[#6b9bc3]/60 bg-[#6b9bc3]/20 text-[#dceaf6]'
                            : 'border-[#6b9bc3]/35 bg-[#111110]/70 text-[#9bc4e6] hover:border-[#6b9bc3]/60'
                        }`}
                      >
                        {isFr ? 'Coûts Alva' : 'Craft Alva'}
                        {craftPlan.cheapestRecommendedExalted !== null
                          ? ` · ${
                              craftPlan.cheapestRecommendedDivine !== null &&
                              craftPlan.cheapestRecommendedDivine >= 0.85
                                ? `${craftPlan.cheapestRecommendedDivine.toFixed(1)}D`
                                : `${Math.round(craftPlan.cheapestRecommendedExalted)}E`
                            }`
                          : ''}
                      </button>
                    )}
                    {slotWeightedUpgrade && (
                      <button
                        type="button"
                        onClick={() =>
                          void openPoeUrl(slotWeightedUpgrade.tradeSearchUrl).catch(() => {})
                        }
                        className="flex items-center gap-0.5 rounded border border-[#c99c5e]/45 bg-[#111110]/70 px-1.5 py-0.5 text-[9.5px] font-medium text-[#eed49f] hover:border-[#c99c5e]/75"
                      >
                        <span>Weighted ≤{slotWeightedUpgrade.budgetDivine}D</span>
                        <ArrowUpRight className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>
                </div>
                {craftDrawerOpen && craftPlan && craftPlan.steps.length > 0 && (
                  <div className="mt-1.5 max-h-[116px] space-y-1 overflow-y-auto border-t border-[rgba(245,240,230,0.08)] pt-1.5 pr-0.5 font-mono-num text-[9.5px]">
                    {(craftPlan.marketCompareEn || craftPlan.marketCompareFr) && (
                      <div className="text-[9.5px] font-medium text-[#eed49f]">
                        {isFr ? craftPlan.marketCompareFr : craftPlan.marketCompareEn}
                      </div>
                    )}
                    {craftPlan.steps.map((st) => (
                      <div
                        key={st.id}
                        className="flex items-start justify-between gap-2 rounded border border-[rgba(245,240,230,0.06)] bg-[#141412] px-2 py-1"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-sans text-[10px] font-medium text-[#ece9e2]">
                            <span className="truncate">{isFr ? st.titleFr : st.titleEn}</span>
                            {st.recommended && (
                              <span className="shrink-0 rounded bg-[#4eae80]/16 px-1 py-0.2 font-mono-num text-[8.5px] text-[#7fd1a8]">
                                {isFr ? 'OK' : 'BEST'}
                              </span>
                            )}
                          </div>
                          <div className="truncate font-sans text-[9.5px] text-[#938e85]">
                            {isFr ? st.detailFr : st.detailEn}
                          </div>
                        </div>
                        <span className="shrink-0 font-semibold text-[#eed49f]">
                          {st.currencySummary}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* PoB2 Headless Build Delta Strip */}
            {(pob2Loading || pob2Result) &&
              parsed.rarity !== 'Currency' &&
              parsed.rarity !== 'Gem' &&
              !waystoneEval?.isWaystone && (
                <div className="mt-2 rounded-md border border-[rgba(245,240,230,0.09)] bg-[#111110]/75 px-2.5 py-1.5 font-mono-num text-[10px]">
                  {pob2Loading ? (
                    <div className="flex items-center gap-1.5 text-[#938e85]">
                      <RefreshCw className="h-3 w-3 animate-spin text-[#c99c5e]" />
                      <span>{isFr ? 'Calcul PoB2 headless…' : 'Calculating PoB2 delta…'}</span>
                    </div>
                  ) : pob2Result && pob2Result.ok && activePob2Slot ? (
                    (() => {
                      const activeSlot = activePob2Slot;
                      const deltaParts: Array<{ label: string; val: number; fmt: string }> = [];
                      if (Math.abs(activeSlot.dpsDeltaPct) >= 0.1) {
                        deltaParts.push({
                          label: 'DPS',
                          val: activeSlot.dpsDeltaPct,
                          fmt: `${activeSlot.dpsDeltaPct > 0 ? '+' : ''}${activeSlot.dpsDeltaPct}%`,
                        });
                      }
                      if (Math.abs(activeSlot.ehpDelta) >= 1) {
                        deltaParts.push({
                          label: 'EHP',
                          val: activeSlot.ehpDelta,
                          fmt: `${activeSlot.ehpDelta > 0 ? '+' : ''}${Math.round(activeSlot.ehpDelta)}${
                            activeSlot.ehpDeltaPct !== 0
                              ? ` (${activeSlot.ehpDeltaPct > 0 ? '+' : ''}${activeSlot.ehpDeltaPct}%)`
                              : ''
                          }`,
                        });
                      }
                      if (activeSlot.lifeDelta !== 0) {
                        deltaParts.push({
                          label: 'HP',
                          val: activeSlot.lifeDelta,
                          fmt: `${activeSlot.lifeDelta > 0 ? '+' : ''}${activeSlot.lifeDelta}`,
                        });
                      }
                      if (activeSlot.esDelta !== 0) {
                        deltaParts.push({
                          label: 'ES',
                          val: activeSlot.esDelta,
                          fmt: `${activeSlot.esDelta > 0 ? '+' : ''}${activeSlot.esDelta}`,
                        });
                      }
                      if (activeSlot.fireResDelta !== 0) {
                        deltaParts.push({
                          label: 'F',
                          val: activeSlot.fireResDelta,
                          fmt: `${activeSlot.fireResDelta > 0 ? '+' : ''}${activeSlot.fireResDelta}%`,
                        });
                      }
                      if (activeSlot.coldResDelta !== 0) {
                        deltaParts.push({
                          label: 'C',
                          val: activeSlot.coldResDelta,
                          fmt: `${activeSlot.coldResDelta > 0 ? '+' : ''}${activeSlot.coldResDelta}%`,
                        });
                      }
                      if (activeSlot.lightningResDelta !== 0) {
                        deltaParts.push({
                          label: 'L',
                          val: activeSlot.lightningResDelta,
                          fmt: `${activeSlot.lightningResDelta > 0 ? '+' : ''}${activeSlot.lightningResDelta}%`,
                        });
                      }
                      if (activeSlot.chaosResDelta !== 0) {
                        deltaParts.push({
                          label: 'Ch',
                          val: activeSlot.chaosResDelta,
                          fmt: `${activeSlot.chaosResDelta > 0 ? '+' : ''}${activeSlot.chaosResDelta}%`,
                        });
                      }
                      const wsTag =
                        pob2Result.weaponSet === 3
                          ? 'WS III'
                          : pob2Result.weaponSet === 2
                            ? 'WS II'
                            : pob2Result.weaponSet === 1
                              ? 'WS I'
                              : '';
                      return (
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-1">
                              <span
                                title={
                                  pob2ActiveBuild
                                    ? isFr
                                      ? `Build actif : ${pob2ActiveBuild.name} (Lv ${pob2ActiveBuild.level}) — modifiable dans Build Planner → PoB2 Audit`
                                      : `Active build: ${pob2ActiveBuild.name} (Lv ${pob2ActiveBuild.level}) — switch in Build Planner → PoB2 Audit`
                                    : undefined
                                }
                                className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                                  activeSlot.verdict === 'upgrade'
                                    ? 'border-[#4eae80]/40 bg-[#4eae80]/15 text-[#7fd1a8]'
                                    : activeSlot.verdict === 'downgrade'
                                      ? 'border-[#d85c5c]/40 bg-[#d85c5c]/15 text-[#f0a5a5]'
                                      : 'border-[rgba(245,240,230,0.12)] bg-[rgba(245,240,230,0.04)] text-[#b5b0a6]'
                                }`}
                              >
                                {pob2Result.source === 'pob2_headless' ? 'PoB2' : 'Est.'}
                                {wsTag ? ` · ${wsTag}` : ''}
                              </span>
                              {pob2Result.source === 'pob2_headless' &&
                                parsed.clientLocale !== 'en' &&
                                pob2Translation?.verified && (
                                  <span
                                    title={
                                      isFr
                                        ? `Traduction déterministe ${parsed.clientLocale.toUpperCase()}→EN vérifiée (${pob2Translation.matchedMods}/${pob2Translation.totalMods} mods, 0 LLM)`
                                        : `Verified deterministic ${parsed.clientLocale.toUpperCase()}→EN translation (${pob2Translation.matchedMods}/${pob2Translation.totalMods} mods, 0 LLM)`
                                    }
                                    className="rounded border border-[#6b9bc3]/35 bg-[#6b9bc3]/12 px-1 py-0.5 font-mono-num text-[9px] font-medium text-[#9bc4e6]"
                                  >
                                    {parsed.clientLocale.toUpperCase()}→EN
                                  </span>
                                )}
                              {(pob2Result.buildName || pob2ActiveBuild?.name) && (
                                <span
                                  title={pob2Result.buildName || pob2ActiveBuild?.name}
                                  className="max-w-[105px] truncate rounded border border-[rgba(245,240,230,0.08)] bg-[#1a1a18] px-1.5 py-0.5 font-sans text-[9.5px] text-[#938e85]"
                                >
                                  {pob2Result.buildName || pob2ActiveBuild?.name}
                                </span>
                              )}
                              {pob2Result.slots.length > 1 ? (
                                pob2Result.slots.map((sl) => (
                                  <button
                                    key={sl.slot}
                                    type="button"
                                    onClick={() => setPob2SelectedSlot(sl.slot)}
                                    className={`rounded border px-1.5 py-0.5 text-[9.5px] transition-colors ${
                                      sl.slot === activeSlot.slot
                                        ? 'border-[#c99c5e]/55 bg-[#c99c5e]/16 text-[#eed49f]'
                                        : 'border-[rgba(245,240,230,0.08)] text-[#938e85] hover:text-[#ece9e2]'
                                    }`}
                                  >
                                    {sl.slot}
                                  </button>
                                ))
                              ) : (
                                <span className="text-[#b5b0a6]">{activeSlot.slot}</span>
                              )}
                            </div>

                            <button
                              type="button"
                              disabled={
                                pob2Equipping ||
                                (parsed.clientLocale !== 'en' && !pob2Translation?.verified)
                              }
                              title={
                                parsed.clientLocale !== 'en' && !pob2Translation?.verified
                                  ? statIndex !== null && pob2Translation?.reason
                                    ? pob2Translation.reason
                                    : isFr
                                      ? 'Traduction déterministe EN en attente du dictionnaire GGG Trade2'
                                      : 'Waiting for GGG Trade2 stat dictionary to translate item to EN'
                                  : parsed.clientLocale !== 'en'
                                    ? isFr
                                      ? `Équiper localement via traduction vérifiée ${parsed.clientLocale.toUpperCase()}→EN`
                                      : `Equip locally using verified ${parsed.clientLocale.toUpperCase()}→EN translation`
                                    : undefined
                              }
                              onClick={() => {
                                const seqSnapshot = pob2ReqRef.current;
                                const targetSlot = activeSlot.slot;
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
                                    if (!mountedRef.current || seqSnapshot !== pob2ReqRef.current)
                                      return;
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
                                    if (mountedRef.current && seqSnapshot === pob2ReqRef.current)
                                      setPob2EquipError(String(err));
                                  })
                                  .finally(() => {
                                    if (mountedRef.current && seqSnapshot === pob2ReqRef.current) {
                                      setPob2Equipping(false);
                                    }
                                  });
                              }}
                              className="flex shrink-0 items-center gap-1 rounded border border-[#c99c5e]/45 bg-[#c99c5e]/14 px-1.5 py-0.5 text-[9.5px] font-medium text-[#e5c799] transition-colors hover:bg-[#c99c5e]/22 disabled:opacity-45"
                            >
                              {pob2EquippedFlash === activeSlot.slot ? (
                                <>
                                  <Check className="h-2.5 w-2.5 text-[#7fd1a8]" />
                                  {isFr ? 'Équipé' : 'Saved'}
                                </>
                              ) : isFr ? (
                                `Équiper (${activeSlot.slot})`
                              ) : (
                                `Equip (${activeSlot.slot})`
                              )}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                            {deltaParts.length === 0 ? (
                              <span className="text-[#938e85]">
                                {isFr ? 'Équivalent au slot équipé' : 'No delta vs equipped slot'}
                              </span>
                            ) : (
                              deltaParts.map((dp) => (
                                <span
                                  key={dp.label}
                                  className={
                                    dp.val > 0
                                      ? 'font-semibold text-[#7fd1a8]'
                                      : 'font-semibold text-[#f0a5a5]'
                                  }
                                >
                                  {dp.fmt} {dp.label}
                                </span>
                              ))
                            )}
                            {pob2Result.unsupportedMods.length > 0 && (
                              <span
                                title={pob2Result.unsupportedMods.join('\n')}
                                className="text-[#ecc280]/85"
                              >
                                ({pob2Result.unsupportedMods.length} uncalc)
                              </span>
                            )}
                          </div>
                          {pob2EquipError && (
                            <div className="text-[9.5px] text-[#f0a5a5]">{pob2EquipError}</div>
                          )}
                        </div>
                      );
                    })()
                  ) : pob2Result?.reason ? (
                    <div className="truncate text-[10px] text-[#938e85]" title={pob2Result.reason}>
                      PoB2: {pob2Result.reason}
                    </div>
                  ) : null}
                </div>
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

          {/* Instant Waystone Hazard Radar (< 1ms) */}
          {waystoneEval?.isWaystone && (
            <div
              className={`shrink-0 border-b px-3 py-2 ${
                waystoneEval.verdict === 'rippy'
                  ? 'border-[#d85c5c]/35 bg-[#d85c5c]/10'
                  : waystoneEval.verdict === 'caution'
                    ? 'border-[#d69a47]/35 bg-[#d69a47]/10'
                    : 'border-[#4eae80]/30 bg-[#4eae80]/10'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`flex items-center gap-1.5 text-[11px] font-semibold ${
                    waystoneEval.verdict === 'rippy'
                      ? 'text-[#f0a5a5]'
                      : waystoneEval.verdict === 'caution'
                        ? 'text-[#ecc280]'
                        : 'text-[#7fd1a8]'
                  }`}
                >
                  {waystoneEval.verdict === 'safe' ? (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5" />
                  )}
                  {waystoneEval.verdict === 'rippy'
                    ? isFr
                      ? `Dangereux — ${waystoneEval.fatalHits.length} mod(s) mortel(s)`
                      : `Rippy — ${waystoneEval.fatalHits.length} fatal mod(s)`
                    : waystoneEval.verdict === 'caution'
                      ? isFr
                        ? `Prudence (${waystoneEval.safetyScore}/100)`
                        : `Caution (${waystoneEval.safetyScore}/100)`
                      : isFr
                        ? `Safe à run (${waystoneEval.safetyScore}/100)`
                        : `Safe to run (${waystoneEval.safetyScore}/100)`}
                </span>

                <div className="flex items-center gap-1 font-mono-num text-[9.5px]">
                  {BUILD_ARCHETYPES.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        const next: SavedWaystoneProfile = {
                          archetype: a.id as BuildArchetypeId,
                          fatalModIds: getDefaultFatalIdsForArchetype(a.id),
                        };
                        setWaystoneProfile(next);
                        saveWaystoneProfile(next, 'popup');
                      }}
                      className={`rounded border px-1.5 py-0.5 transition-colors ${
                        waystoneProfile.archetype === a.id
                          ? 'border-[#c99c5e]/55 bg-[#c99c5e]/18 text-[#eed49f]'
                          : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                      }`}
                    >
                      {a.short}
                    </button>
                  ))}
                </div>
              </div>

              {(waystoneEval.juice.waystoneDropPct ||
                waystoneEval.juice.itemRarityPct ||
                waystoneEval.juice.packSizePct ||
                waystoneEval.juice.tier) && (
                <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono-num text-[10px]">
                  {waystoneEval.juice.tier !== undefined && (
                    <span className="rounded border border-[#c99c5e]/35 bg-[#111110]/70 px-1.5 py-0.5 text-[#eed49f]">
                      T{waystoneEval.juice.tier}
                    </span>
                  )}
                  {waystoneEval.juice.waystoneDropPct !== undefined && (
                    <span className="rounded border border-[#4eae80]/35 bg-[#111110]/70 px-1.5 py-0.5 text-[#7fd1a8]">
                      WS +{waystoneEval.juice.waystoneDropPct}%
                    </span>
                  )}
                  {waystoneEval.juice.itemRarityPct !== undefined && (
                    <span className="rounded border border-[#d69a47]/35 bg-[#111110]/70 px-1.5 py-0.5 text-[#ecc280]">
                      Rarity +{waystoneEval.juice.itemRarityPct}%
                    </span>
                  )}
                  {waystoneEval.juice.packSizePct !== undefined && (
                    <span className="rounded border border-[#6b9bc3]/35 bg-[#111110]/70 px-1.5 py-0.5 text-[#9bc4e6]">
                      Pack +{waystoneEval.juice.packSizePct}%
                    </span>
                  )}
                </div>
              )}

              {(waystoneEval.fatalHits.length > 0 || waystoneEval.warnHits.length > 0) && (
                <div className="mt-1.5 flex flex-wrap gap-1 text-[10px]">
                  {waystoneEval.fatalHits.map((h) => (
                    <span
                      key={h.modId}
                      className="rounded border border-[#d85c5c]/50 bg-[#d85c5c]/18 px-1.5 py-0.5 font-medium text-[#f2b3b3]"
                    >
                      {isFr ? h.labelFr : h.labelEn}
                    </span>
                  ))}
                  {waystoneEval.warnHits.map((h) => (
                    <span
                      key={h.modId}
                      className="rounded border border-[#d69a47]/45 bg-[#d69a47]/15 px-1.5 py-0.5 text-[#ecc280]"
                    >
                      {isFr ? h.labelFr : h.labelEn}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Instant Alva Exchange Hero Card (< 10ms) */}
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
                {renderMiniSpark(alvaMatch.item.sparkline)}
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
                onClick={() =>
                  void runTrade2Query(
                    parsed,
                    modFilters,
                    {
                      mode: listingMode,
                      base: useBaseType,
                      ilvl: includeIlvl,
                      socks: includeSockets,
                      dps: includeDps,
                      pdps: includePdps,
                      edps: includeEdps,
                      def: includeDef,
                      spirit: includeSpirit,
                      corr: corruptedFilter,
                    },
                    true
                  )
                }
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
            {/* Interactive Mod Filter Matrix */}
            {modFilters.length > 0 && (
              <div className="border-b border-[rgba(245,240,230,0.08)] bg-[#141412] p-2.5">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-[#938e85]">
                  <span>
                    {isFr ? 'Mods comparés' : 'Active filters'} (
                    <b className="font-mono-num text-[#ece9e2]">
                      {modFilters.filter((m) => m.enabled && m.statId).length}
                    </b>
                    <span className="font-mono-num">
                      /{modFilters.filter((m) => m.statId).length}
                    </span>
                    )
                  </span>
                  <div className="flex items-center gap-1 text-[10px]">
                    <button
                      type="button"
                      title={
                        isFr
                          ? 'Sélection auto intelligente (profil arme, T1/T2, perfection du roll, fracturé)'
                          : 'Smart auto-select (weapon profile, T1/T2, roll perfection, fractured)'
                      }
                      onClick={() => {
                        if (!parsed) return;
                        const next = matchItemModsToTrade2Stats(parsed, statIndexRef.current, {
                          dpsFilterActive: includeDps || includePdps || includeEdps,
                        });
                        setExactRollMode(false);
                        setModFilters(next);
                        scheduleRequery(next);
                      }}
                      className="rounded border border-[rgba(245,240,230,0.1)] px-1.5 py-0.5 text-[#b5b0a6] hover:border-[#c99c5e]/50 hover:text-[#ece9e2]"
                    >
                      Auto
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = modFilters.map((m) =>
                          m.statId ? { ...m, enabled: true } : m
                        );
                        setModFilters(next);
                        scheduleRequery(next);
                      }}
                      className="rounded border border-[rgba(245,240,230,0.1)] px-1.5 py-0.5 text-[#b5b0a6] hover:border-[#c99c5e]/50 hover:text-[#ece9e2]"
                    >
                      {isFr ? 'Tout' : 'All'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = modFilters.map((m) => ({ ...m, enabled: false }));
                        setModFilters(next);
                        scheduleRequery(next);
                      }}
                      className="rounded border border-[rgba(245,240,230,0.1)] px-1.5 py-0.5 text-[#b5b0a6] hover:border-[#d85c5c]/50 hover:text-[#f0a5a5]"
                    >
                      {isFr ? 'Aucun' : 'None'}
                    </button>
                    <button
                      type="button"
                      title={
                        isFr
                          ? 'Basculer entre tolérance -15 % (large) et valeur exacte du roll'
                          : 'Toggle between -15% broad min roll and exact item roll'
                      }
                      onClick={() => {
                        const nextExact = !exactRollMode;
                        setExactRollMode(nextExact);
                        const next = modFilters.map((m) => {
                          if (!m.statId || m.rollValue === null || m.rollValue <= 0) return m;
                          const minVal = nextExact
                            ? m.rollValue
                            : computeSmartMinRoll(m.rollValue, 0.85);
                          return { ...m, min: minVal };
                        });
                        setModFilters(next);
                        scheduleRequery(next);
                      }}
                      className={`rounded border px-1.5 py-0.5 font-mono-num ${
                        exactRollMode
                          ? 'border-[#c99c5e]/55 bg-[#c99c5e]/16 text-[#eed49f]'
                          : 'border-[rgba(245,240,230,0.1)] text-[#938e85] hover:text-[#ece9e2]'
                      }`}
                    >
                      {exactRollMode ? 'Exact' : '-15%'}
                    </button>
                  </div>
                </div>

                <div className="max-h-[172px] space-y-1 overflow-y-auto pr-0.5">
                  {modFilters.map((m, idx) => (
                    <div
                      key={m.key}
                      onClick={() => {
                        if (!m.statId) return;
                        const next = [...modFilters];
                        next[idx] = { ...m, enabled: !m.enabled };
                        setModFilters(next);
                        scheduleRequery(next);
                      }}
                      className={`flex items-center gap-1.5 rounded-md border px-2 py-1 transition-colors ${
                        m.statId ? 'cursor-pointer' : 'cursor-default opacity-70'
                      } ${
                        m.enabled
                          ? 'border-[#c99c5e]/45 bg-[#c99c5e]/[0.10]'
                          : 'border-[rgba(245,240,230,0.06)] bg-[rgba(245,240,230,0.015)] hover:border-[rgba(245,240,230,0.14)]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!m.statId}
                        checked={m.enabled}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const next = [...modFilters];
                          next[idx] = { ...m, enabled: e.target.checked };
                          setModFilters(next);
                          scheduleRequery(next);
                        }}
                        className="h-3.5 w-3.5 shrink-0 accent-[#c99c5e] disabled:opacity-30"
                      />
                      <span
                        className={`shrink-0 rounded border px-1 font-mono-num text-[9px] uppercase ${
                          m.tier === 1
                            ? 'border-[#c99c5e]/55 bg-[#c99c5e]/18 font-semibold text-[#eed49f]'
                            : m.tier === 2
                              ? 'border-[#6b9bc3]/40 bg-[#6b9bc3]/14 text-[#9bc4e6]'
                              : modBadgeStyle(m.kind)
                        }`}
                        title={[
                          m.modName ? `${m.modName} (${m.tags?.join(', ') || m.kind})` : m.kind,
                          m.enabled && m.autoReason ? `Auto: ${m.autoReason}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      >
                        {m.generation === 'prefix' || m.generation === 'suffix'
                          ? `${m.generation === 'prefix' ? 'P' : 'S'}${m.tier ? `·T${m.tier}` : ''}`
                          : m.tier
                            ? `T${m.tier}`
                            : m.kind.slice(0, 4)}
                      </span>
                      <span
                        title={
                          m.statId
                            ? `${m.text} (${m.statId})`
                            : isFr
                              ? 'Stat affichée (filtre Trade2 indisponible pour cette ligne)'
                              : 'Displayed mod (Trade2 filter unavailable for this line)'
                        }
                        className={`min-w-0 flex-1 truncate text-[11px] ${
                          m.statId ? 'text-[#ece9e2]' : 'text-[#938e85]'
                        }`}
                      >
                        {m.text}
                      </span>
                      {m.rollPerfectionPct !== undefined && (
                        <div
                          title={`Roll perfection within tier: ${m.rollPerfectionPct}%`}
                          className="flex shrink-0 items-center gap-1"
                        >
                          <div className="h-1.5 w-6 overflow-hidden rounded-full bg-[rgba(245,240,230,0.08)]">
                            <div
                              style={{ width: `${m.rollPerfectionPct}%` }}
                              className={`h-full rounded-full ${
                                m.rollPerfectionPct >= 80
                                  ? 'bg-[#4eae80]'
                                  : m.rollPerfectionPct >= 45
                                    ? 'bg-[#d69a47]'
                                    : 'bg-[#d85c5c]'
                              }`}
                            />
                          </div>
                          <span
                            className={`w-6 text-right font-mono-num text-[9px] ${
                              m.rollPerfectionPct >= 80
                                ? 'text-[#7fd1a8]'
                                : m.rollPerfectionPct >= 45
                                  ? 'text-[#938e85]'
                                  : 'text-[#f0a5a5]'
                            }`}
                          >
                            {m.rollPerfectionPct}%
                          </span>
                        </div>
                      )}
                      {m.statId && m.rollValue !== null && (
                        <div
                          className="flex shrink-0 items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="number"
                            step="any"
                            value={m.min ?? ''}
                            placeholder="min"
                            title={
                              m.negated
                                ? isFr
                                  ? 'Réduction minimale (inversée automatiquement · clic droit pour vider)'
                                  : 'Minimum reduction (auto-inverted · right-click to clear)'
                                : isFr
                                  ? 'Valeur min (clic droit pour vider)'
                                  : 'Min roll (right-click to clear)'
                            }
                            onContextMenu={(e) => {
                              e.preventDefault();
                              const next = [...modFilters];
                              next[idx] = { ...m, min: undefined, enabled: true };
                              setModFilters(next);
                              scheduleRequery(next);
                            }}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const parsedVal = raw === '' ? undefined : Number(raw);
                              const val =
                                parsedVal !== undefined && Number.isFinite(parsedVal)
                                  ? parsedVal
                                  : undefined;
                              const next = [...modFilters];
                              next[idx] = { ...m, min: val, enabled: true };
                              setModFilters(next);
                              scheduleRequery(next, undefined, 550);
                            }}
                            className="nx-input h-5.5 w-11 px-1 text-right font-mono-num text-[10px] text-[#ece9e2]"
                          />
                          <input
                            type="number"
                            step="any"
                            value={m.max ?? ''}
                            placeholder="max"
                            title={
                              m.negated
                                ? isFr
                                  ? 'Réduction maximale (inversée automatiquement · clic droit pour vider)'
                                  : 'Maximum reduction (auto-inverted · right-click to clear)'
                                : isFr
                                  ? 'Valeur max (clic droit pour vider)'
                                  : 'Max roll (right-click to clear)'
                            }
                            onContextMenu={(e) => {
                              e.preventDefault();
                              const next = [...modFilters];
                              next[idx] = { ...m, max: undefined, enabled: true };
                              setModFilters(next);
                              scheduleRequery(next);
                            }}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const parsedVal = raw === '' ? undefined : Number(raw);
                              const val =
                                parsedVal !== undefined && Number.isFinite(parsedVal)
                                  ? parsedVal
                                  : undefined;
                              const next = [...modFilters];
                              next[idx] = { ...m, max: val, enabled: true };
                              setModFilters(next);
                              scheduleRequery(next, undefined, 550);
                            }}
                            className="nx-input h-5.5 w-10 px-1 text-right font-mono-num text-[10px] text-[#b5b0a6] placeholder:text-[#747068]"
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Error Banner (differentiates 429 rate-limit vs 502 gateway vs other) */}
            {error && (
              <div className="border-b border-[#d85c5c]/35 bg-[#d85c5c]/10 px-3 py-2 text-[11px] text-[#f2b3b3]">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    {isRateLimitError ? (
                      <>
                        <div className="font-semibold text-[#ecc280]">
                          {isFr
                            ? 'Limite de requêtes GGG Trade2 atteinte'
                            : 'GGG Trade2 rate limit active'}
                        </div>
                        <div className="font-mono-num text-[10px] text-[#b5b0a6]">{error}</div>
                      </>
                    ) : isGatewayError ? (
                      <>
                        <div className="font-semibold text-[#ecc280]">
                          {isFr
                            ? 'Serveurs Trade2 de GGG saturés (502/503)'
                            : 'GGG Trade2 servers temporarily overloaded'}
                        </div>
                        <div className="text-[10.5px] text-[#b5b0a6]">
                          {isFr
                            ? 'Surcharge temporaire côté Grinding Gear Games.'
                            : 'Temporary gateway spike on Grinding Gear Games.'}
                        </div>
                      </>
                    ) : (
                      <div className="font-mono-num text-[10.5px]">{error}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      if (parsed) {
                        void runTrade2Query(
                          parsed,
                          modFilters,
                          {
                            mode: listingMode,
                            base: useBaseType,
                            ilvl: includeIlvl,
                            socks: includeSockets,
                            dps: includeDps,
                            pdps: includePdps,
                            edps: includeEdps,
                            def: includeDef,
                            spirit: includeSpirit,
                            corr: corruptedFilter,
                          },
                          true
                        );
                      }
                    }}
                    className="nx-btn shrink-0 px-2.5 py-1 text-[10.5px]"
                  >
                    {isFr ? 'Réessayer' : 'Retry'}
                  </button>
                </div>
              </div>
            )}

            {/* Progressive Streaming / Auto-Queue Banner */}
            {loading && (
              <div className="border-b border-[rgba(245,240,230,0.08)] bg-[#161614] px-3 py-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="flex items-center gap-1.5 text-[#ece9e2]">
                    {progress?.stage === 'queued' ? (
                      <Clock className="h-3.5 w-3.5 text-[#d69a47]" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#c99c5e]" />
                    )}
                    {progress?.stage === 'queued'
                      ? isFr
                        ? `File Trade2 (${progress.queuePolicy === 'fetch' ? 'détails' : 'recherche'}) · envoi dans ${progress.waitSecs ?? 1}s…`
                        : `Trade2 queue (${progress.queuePolicy ?? 'search'}) · sending in ${progress.waitSecs ?? 1}s…`
                      : progress?.stage === 'retrying'
                        ? isFr
                          ? `Serveur GGG chargé (HTTP ${progress.retryingStatus ?? 502}) · tentative ${progress.retryingAttempt ?? 1}/${progress.retryingMax ?? 2}…`
                          : `GGG Trade2 busy (HTTP ${progress.retryingStatus ?? 502}) · retry ${progress.retryingAttempt ?? 1}/${progress.retryingMax ?? 2}…`
                        : progress && progress.total !== undefined
                          ? isFr
                            ? `${progress.total} annonces (${formatLatency(progress.searchMs)}) · chargement du top 10…`
                            : `${progress.total} matches (${formatLatency(progress.searchMs)}) · fetching top 10…`
                          : isFr
                            ? 'Recherche sur GGG Trade2…'
                            : 'Querying GGG Trade2…'}
                  </span>
                  {progress && (
                    <span
                      className={`font-mono-num text-[10px] ${
                        progress.stage === 'queued' || progress.stage === 'retrying'
                          ? 'text-[#ecc280]'
                          : 'text-[#7fd1a8]'
                      }`}
                    >
                      {progress.stage === 'queued'
                        ? 'Queue'
                        : progress.stage === 'retrying'
                          ? 'Retry'
                          : 'Live'}
                    </span>
                  )}
                </div>
                {!tradeResult && (
                  <div className="mt-2 space-y-1.5">
                    {[0, 1, 2, 3].map((row) => (
                      <div
                        key={row}
                        className="flex h-6 items-center justify-between rounded-md bg-[rgba(245,240,230,0.03)] px-2.5 animate-pulse"
                      >
                        <div className="h-2 w-16 rounded bg-[rgba(245,240,230,0.09)]" />
                        <div className="h-2 w-24 rounded bg-[rgba(245,240,230,0.05)]" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Accurate Fallback Notice */}
            {tradeResult?.fallbackNote && !loading && (
              <div className="border-b border-[#d69a47]/25 bg-[#d69a47]/10 px-3 py-1.5 text-[10.5px] text-[#ecc280]">
                {formatFallbackNotice(tradeResult, isFr)}
              </div>
            )}

            {/* Fair Price Band + 6-Bar Histogram */}
            {analytics && (
              <div className="flex items-center justify-between gap-3 border-b border-[rgba(245,240,230,0.08)] bg-[#171715] px-3 py-2.5">
                <div>
                  <div className="text-[10.5px] text-[#938e85]">
                    {isFr ? 'Prix juste (médiane Alva)' : 'Fair price (Alva median)'} ·{' '}
                    <span className="font-mono-num">{tradeResult?.total ?? 0}</span>
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-2 font-mono-num">
                    <span className="text-base font-semibold text-[#ece9e2]">
                      {analytics.medianVal}{' '}
                      {analytics.displayCurrency === 'divine' ? 'Div' : 'Ex'}
                    </span>
                    <span className="text-[10.5px] text-[#938e85]">
                      [{analytics.q25Val} – {analytics.q75Val}]
                    </span>
                  </div>
                  {analytics.fixerCount > 0 && (
                    <div
                      title={
                        isFr
                          ? 'Des annonces anormalement basses ont été détectées — fiez-vous à la médiane Alva plutôt qu’au 1er prix.'
                          : 'Unusually low outlier prices detected — trust the Alva Median rather than the cheapest listing.'
                      }
                      className="mt-1 flex items-center gap-1 text-[10px] text-[#f0a5a5]"
                    >
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      {isFr
                        ? `${analytics.fixerCount} price-fixer suspect(s)`
                        : `${analytics.fixerCount} suspected price-fixer(s)`}
                    </div>
                  )}
                </div>

                <div className="flex h-10 items-end gap-1.5">
                  {analytics.histogram.map((b, i) => (
                    <div key={i} className="flex flex-col items-center gap-0.5">
                      <div
                        style={{
                          height: `${Math.max(4, Math.round((b.count / maxHistCount) * 26))}px`,
                        }}
                        title={`${b.count} listings (~${b.label} ${analytics.displayCurrency === 'divine' ? 'Div' : 'Ex'})`}
                        className="w-4 rounded-t-[2px] bg-[#c99c5e]/75"
                      />
                      <span className="font-mono-num text-[8.5px] text-[#747068]">{b.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Live Trade2 Listings */}
            {tradeResult && (
              <div className="divide-y divide-[rgba(245,240,230,0.05)] font-mono-num text-[11px]">
                {tradeResult.listings.length === 0 ? (
                  tradeResult.fetchError && tradeResult.total > 0 ? (
                    <div className="space-y-2 p-3.5 text-center font-sans">
                      <div className="text-[11px] font-medium text-[#ecc280]">
                        {isFr
                          ? `${tradeResult.total} annonces trouvées, mais /fetch GGG est indisponible (${tradeResult.fetchError})`
                          : `${tradeResult.total} matches found, but GGG /fetch failed (${tradeResult.fetchError})`}
                      </div>
                      <div className="flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (parsed) {
                              void runTrade2Query(
                                parsed,
                                modFilters,
                                {
                                  mode: listingMode,
                                  base: useBaseType,
                                  ilvl: includeIlvl,
                                  socks: includeSockets,
                                  dps: includeDps,
                                  pdps: includePdps,
                                  edps: includeEdps,
                                  def: includeDef,
                                  spirit: includeSpirit,
                                  corr: corruptedFilter,
                                },
                                true
                              );
                            }
                          }}
                          className="nx-btn-primary px-2.5 py-1 text-[10.5px]"
                        >
                          {isFr ? 'Réessayer' : 'Retry'}
                        </button>
                        {tradeResult.tradeUrl && (
                          <button
                            type="button"
                            onClick={() => void openPoeUrl(tradeResult.tradeUrl).catch(() => {})}
                            className="nx-btn px-2.5 py-1 text-[10.5px]"
                          >
                            {isFr ? 'Ouvrir sur Trade2' : 'Open on Trade2'}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 text-center font-sans text-[11.5px] text-[#938e85]">
                      {isFr
                        ? 'Aucune annonce trouvée — essayez de décocher un mod ou de passer sur « Toute base ».'
                        : 'No listings found — uncheck a mod or switch to "Any Base".'}
                    </div>
                  )
                ) : (
                  (analytics?.enrichedListings || tradeResult.listings).map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        const toCopy = l.whisper || `@${l.account} `;
                        void copyClipboardText(toCopy).catch(() => {});
                        setCopiedListingId(l.id);
                        if (copiedListingTimerRef.current !== null) {
                          window.clearTimeout(copiedListingTimerRef.current);
                        }
                        copiedListingTimerRef.current = window.setTimeout(() => {
                          setCopiedListingId((cur) => (cur === l.id ? null : cur));
                          copiedListingTimerRef.current = null;
                        }, 1400);
                      }}
                      title={
                        l.whisper
                          ? isFr
                            ? 'Cliquer pour copier le message de trade officiel'
                            : 'Click to copy official Trade2 whisper'
                          : `Click to copy @${l.account}`
                      }
                      className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors ${
                        l.suspectedFixer
                          ? 'bg-[#d85c5c]/[0.08] opacity-70 hover:bg-[#d85c5c]/[0.13]'
                          : 'hover:bg-[rgba(245,240,230,0.035)]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {l.isInstantBuyout ? (
                          <Zap
                            className="h-3 w-3 shrink-0 text-[#4eae80]"
                            aria-label="Instant Buyout"
                          />
                        ) : (
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              l.sellerStatus === 'offline'
                                ? 'bg-[#747068]'
                                : l.sellerStatus === 'afk'
                                  ? 'bg-[#d69a47]'
                                  : 'bg-[#4eae80]'
                            }`}
                          />
                        )}
                        <span className="font-semibold text-[#ece9e2]">
                          {l.amount} {l.currency}
                        </span>
                        {l.normalizedDivine !== undefined &&
                          l.currency.toLowerCase() !== 'divine' &&
                          l.normalizedDivine >= 0.25 && (
                            <span className="text-[9.5px] text-[#747068]">
                              (≈{l.normalizedDivine.toFixed(2)} Div)
                            </span>
                          )}
                        {l.suspectedFixer && (
                          <span className="rounded bg-[#d85c5c]/20 px-1 py-0.5 text-[8.5px] text-[#f0a5a5]">
                            Fixer?
                          </span>
                        )}
                        {l.sellerStatus === 'afk' && (
                          <span className="rounded bg-[#d69a47]/18 px-1 py-0.5 text-[8.5px] text-[#ecc280]">
                            AFK
                          </span>
                        )}
                        {l.sellerStatus === 'offline' && (
                          <span className="rounded bg-[rgba(245,240,230,0.07)] px-1 py-0.5 text-[8.5px] text-[#938e85]">
                            Offline
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-[10px] text-[#938e85]">
                        {copiedListingId === l.id ? (
                          <span className="flex items-center gap-0.5 font-sans font-semibold text-[#7fd1a8]">
                            <Check className="h-3 w-3" />
                            {isFr ? 'Copié' : 'Copied'}
                          </span>
                        ) : (
                          <>
                            {Boolean(l.itemLevel) && <span>i{l.itemLevel}</span>}
                            {l.corrupted && <span className="text-[#f0a5a5]">C</span>}
                            <span className="max-w-[90px] truncate text-[#747068]">
                              {l.account}
                            </span>
                            <span className="w-11 text-right text-[#747068]">
                              {l.indexedAt
                                ? formatRelativeTime(l.indexedAt, settings.locale)
                                    .replace(/^il y a /, '')
                                    .replace(/ ago$/, '')
                                : '—'}
                            </span>
                            <Copy className="h-2.5 w-2.5 text-[#747068]" />
                          </>
                        )}
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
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
