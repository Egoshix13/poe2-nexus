import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BUILD_ARCHETYPES,
  DEFAULT_SETTINGS,
  analyzeTrade2Listings,
  buildAdvancedTrade2Payload,
  buildItemResearchLinks,
  buildTrade2StatIndex,
  compareClipboardItemDeterministic,
  computeSmartMinRoll,
  computeWeaponDpsFilterPlan,
  enrichPob2Comparison,
  evaluateWaystoneItem,
  getDefaultFatalIdsForArchetype,
  getLocalizedItemName,
  getWeaponArchetype,
  matchAlvaPriceCheck,
  matchItemModsToTrade2Stats,
  parsePoe2ClipboardItem,
  resolveCatalogItem,
  type AlvaOverviewPayload,
  type AppSettings,
  type BuildArchetypeId,
  type MatchedModFilter,
  type Pob2BuildDetail,
  type Pob2ComparisonResult,
  type Trade2ListingMode,
  type Trade2PriceCheckResult,
  type Trade2SearchProgressEvent,
  type Trade2StatIndex,
} from '@poe2-nexus/shared';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  History,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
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
  loadWaystoneProfile,
  saveWaystoneProfile,
  type SavedWaystoneProfile,
} from '../lib/waystoneProfile';
import { formatNumber, formatPrice, formatRelativeTime } from '../lib/format';
import { NexusCrest } from '../components/chrome/Sigils';

function rarityAccent(rarity: string): { border: string; text: string; bg: string; topBar: string } {
  switch (rarity) {
    case 'Unique':
      return { border: 'border-[#af6025]', text: 'text-[#e89452]', bg: 'bg-gradient-to-b from-[#1e1209] to-[#120b06]', topBar: 'from-transparent via-[#df7e38] to-transparent' };
    case 'Rare':
      return { border: 'border-[#d4a843]', text: 'text-[#f6e4b8]', bg: 'bg-gradient-to-b from-[#1e1b14] to-[#111315]', topBar: 'from-transparent via-[#d4a843] to-transparent' };
    case 'Magic':
      return { border: 'border-[#5a7ec8]', text: 'text-[#93c5fd]', bg: 'bg-gradient-to-b from-[#0d1424] to-[#090d16]', topBar: 'from-transparent via-[#60a5fa] to-transparent' };
    case 'Currency':
      return { border: 'border-[#c8a258]/80', text: 'text-[#f0d698]', bg: 'bg-gradient-to-b from-[#191611] to-[#111315]', topBar: 'from-transparent via-[#c8a258] to-transparent' };
    case 'Gem':
      return { border: 'border-[#2ea39c]', text: 'text-[#5eead4]', bg: 'bg-gradient-to-b from-[#0b1b1b] to-[#081212]', topBar: 'from-transparent via-[#2dd4bf] to-transparent' };
    default:
      return { border: 'border-white/20', text: 'text-zinc-200', bg: 'bg-[#0e0e11]', topBar: 'from-transparent via-stone-400 to-transparent' };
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
      return 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40';
    case 'implicit':
      return 'bg-amber-950/70 text-[#e6e8ea] border-[#c94a38]/40';
    case 'rune':
      return 'bg-cyan-950/70 text-cyan-300 border-cyan-500/40';
    case 'desecrated':
      return 'bg-purple-950/70 text-purple-300 border-purple-500/40';
    case 'fractured':
      return 'bg-orange-950/70 text-orange-300 border-orange-500/40';
    case 'enchant':
      return 'bg-sky-950/70 text-sky-300 border-sky-500/40';
    default:
      return 'bg-white/[0.04] text-zinc-400 border-white/10';
  }
}

function formatLatency(ms?: number): string {
  if (ms === undefined || ms === null) return '';
  if (ms <= 1) return '<1ms';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export const PriceCheckPopup: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [alvaOverview, setAlvaOverview] = useState<AlvaOverviewPayload | null>(null);
  const [statIndex, setStatIndex] = useState<Trade2StatIndex | null>(null);
  const [statsCount, setStatsCount] = useState(0);

  const [rawText, setRawText] = useState('');
  const [pinned, setPinned] = useState(false);
  const [history, setHistory] = useState<Array<{ id: string; label: string; rarity: string; raw: string }>>([]);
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
  const [error, setError] = useState<string | null>(null);

  // PoB2 Headless Build Delta & Local "Equipped" tracker
  const [pob2ActiveBuild, setPob2ActiveBuild] = useState<Pob2BuildDetail | null>(null);
  const [pob2Result, setPob2Result] = useState<Pob2ComparisonResult | null>(null);
  const [pob2Loading, setPob2Loading] = useState(false);
  const [pob2SelectedSlot, setPob2SelectedSlot] = useState<string | null>(null);
  const [pob2EquippedFlash, setPob2EquippedFlash] = useState<string | null>(null);
  const [pob2Equipping, setPob2Equipping] = useState(false);
  const statLoadSeqRef = useRef(0);
  const equipFlashTimerRef = useRef<number | null>(null);
  const statLocaleKeyRef = useRef('');
  useEffect(() => () => {
    if (equipFlashTimerRef.current !== null) window.clearTimeout(equipFlashTimerRef.current);
  }, []);
  const [pob2EquipError, setPob2EquipError] = useState<string | null>(null);
  const pob2ReqRef = useRef(0);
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

  // Warm up settings, Alva Exchange rates, and DUAL EN+FR GGG Trade2 stats in background
  useEffect(() => {
    let active = true;
    const settingsPromise = loadSettings().catch(() => DEFAULT_SETTINGS);
    settingsReadyRef.current = settingsPromise;
    void (async () => {
      const s = await settingsPromise;
      if (!active) return;
      if (!settingsLoadedRef.current) {
        settingsLoadedRef.current = true;
        settingsRef.current = s;
        setSettings(s);
      }
      const effectiveSettings = settingsRef.current;
      const initLocales = Array.isArray(effectiveSettings.tradeStatsLocales)
        ? effectiveSettings.tradeStatsLocales
        : [];
      const initKey = Array.from(new Set(['en', 'fr', ...initLocales])).sort().join(',');
      statLocaleKeyRef.current = initKey;
      const statSeq = ++statLoadSeqRef.current;
      const [overview, stats, activePob2] = await Promise.all([
        fetchAlvaOverview(effectiveSettings.defaultAlvaLeague, 12, effectiveSettings.workerUrl).catch(() => null),
        fetchDualTrade2Stats(false, initLocales).catch(() => []),
        getActivePob2Build().catch(() => null),
      ]);
      if (!active) return;
      if (overview) setAlvaOverview(overview);
      if (activePob2?.build) setPob2ActiveBuild(activePob2.build);
      if (statSeq === statLoadSeqRef.current && stats.length > 0) {
        setStatsCount(stats.length);
        setStatIndex(buildTrade2StatIndex(stats));
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // ESC closes popup; blur auto-closes when unpinned (just like Exiled Exchange 2!)
  useEffect(() => {
    let blurTimer: number | null = null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void hidePriceCheckWindow();
      }
    };
    const onBlur = () => {
      if (!pinnedRef.current) {
        if (blurTimer) window.clearTimeout(blurTimer);
        blurTimer = window.setTimeout(() => {
          if (!document.hasFocus() && !pinnedRef.current) {
            void hidePriceCheckWindow();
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
        if (reqToken !== activeReqTokenRef.current || res.superseded) return;
        setTradeResult(res);
        setProgress(null);
      } catch (err) {
        if (reqToken === activeReqTokenRef.current) setError(String(err));
      } finally {
        if (reqToken === activeReqTokenRef.current) setLoading(false);
      }
    },
    []
  );

  const modFiltersRef = useRef(modFilters);
  modFiltersRef.current = modFilters;

  // If dual EN+FR stats finish loading while an item is already displayed, unlock checkboxes AND re-query once!
  useEffect(() => {
    if (!parsed || !statIndex) return;
    const curMods = modFiltersRef.current;
    if (curMods.length > 0 && curMods.some((m) => m.statId !== null)) return;
    const matched = matchItemModsToTrade2Stats(parsed, statIndex, {
      dpsFilterActive:
        filterOptsRef.current.dps || filterOptsRef.current.pdps || filterOptsRef.current.edps,
    });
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
  }, [parsed, statIndex, runTrade2Query]);

  const evaluateIncomingItemText = useCallback(
    (itemText: string, addToHistory = true) => {
      if (!itemText) return;
      // Cancel any in-flight or debounced Trade2 query from the previous item so stale results never leak!
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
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

      // Refresh Alva if missing
      if (!alvaRef.current) {
        void fetchAlvaOverview(
          settingsRef.current.defaultAlvaLeague,
          12,
          settingsRef.current.workerUrl
        )
          .then((ov) => setAlvaOverview(ov))
          .catch(() => {});
      }

      const dpsPlan = computeWeaponDpsFilterPlan(nextParsed);
      const nextDps = dpsPlan.useTotalDps;
      const nextPdps = dpsPlan.usePhysicalDps;
      const nextEdps = dpsPlan.useElementalDps;
      const nextMods = matchItemModsToTrade2Stats(nextParsed, statIndexRef.current, {
        dpsFilterActive: nextDps || nextPdps || nextEdps,
      });
      setExactRollMode(false);
      setModFilters(nextMods);

      const nextBase = nextParsed.rarity === 'Unique' || nextParsed.rarity === 'Normal';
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
      const pob2Seq = ++pob2ReqRef.current;
      setPob2Result(null);
      setPob2SelectedSlot(null);
      setPob2EquippedFlash(null);
      setPob2EquipError(null);

      // Instant Alva Match OR Waystone Hazard Radar? Skip automatic Trade2 & PoB2 hits (0ms!)
      const instantAlva = matchAlvaPriceCheck(nextParsed, alvaRef.current);
      const prof = loadWaystoneProfile();
      const wsCheck = evaluateWaystoneItem(nextParsed, prof.archetype, prof.fatalModIds);
      if (instantAlva || (wsCheck.isWaystone && nextParsed.rarity !== 'Unique')) {
        setPob2Loading(false);
        return;
      }

      // Run PoB2 headless delta comparison in parallel (never blocks Trade2!)
      const isEquippable =
        nextParsed.rarity !== 'Currency' &&
        nextParsed.rarity !== 'Gem' &&
        !wsCheck.isWaystone &&
        !['Flask', 'Charm', 'Map', 'Fragment', 'Card', 'Tablet', 'Currency', 'Gem'].some((k) =>
          (nextParsed.itemClass || '').toLowerCase().includes(k.toLowerCase())
        );
      if (isEquippable) {
        setPob2Loading(true);
        void compareItemWithPob2(itemText)
          .then((raw) => {
            if (pob2Seq !== pob2ReqRef.current) return;
            const enriched = enrichPob2Comparison(raw);
            if (enriched.ok && enriched.slots.length > 0) {
              setPob2Result(enriched);
              setPob2SelectedSlot(enriched.slots[0]?.slot ?? null);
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
            if (pob2Seq !== pob2ReqRef.current) return;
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
            if (pob2Seq === pob2ReqRef.current) setPob2Loading(false);
          });
      } else {
        setPob2Loading(false);
      }

      // Otherwise auto-run live Trade2 search immediately using the user's selected listing mode!
      void runTrade2Query(nextParsed, nextMods, {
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
      });
    },
    [runTrade2Query]
  );

  // Listen for instant Ctrl+E item capture events from Rust
  useEffect(() => {
    let disposed = false;
    const unsubs: (() => void)[] = [];
    const register = <T,>(ev: string, fn: (payload: T) => void) => {
      void subscribeTauriEvent<T>(ev, fn).then((unsub) => {
        if (disposed) unsub();
        else unsubs.push(unsub);
      });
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
      const prevList = Array.isArray(prev.tradeStatsLocales) ? prev.tradeStatsLocales : [];
      const nextList = Array.isArray(s.tradeStatsLocales) ? s.tradeStatsLocales : [];
      const prevLocalesKey = Array.from(new Set(['en', 'fr', ...prevList])).sort().join(',');
      const nextLocalesKey = Array.from(new Set(['en', 'fr', ...nextList])).sort().join(',');
      if (!statIndexRef.current || (prevLocalesKey !== nextLocalesKey && nextLocalesKey !== statLocaleKeyRef.current)) {
        statLocaleKeyRef.current = nextLocalesKey;
        const statSeq = ++statLoadSeqRef.current;
        void fetchDualTrade2Stats(false, nextList)
          .then((stats) => {
            if (!disposed && statSeq === statLoadSeqRef.current && stats.length > 0) {
              setStatsCount(stats.length);
              setStatIndex(buildTrade2StatIndex(stats));
            }
          })
          .catch(() => {});
      }
    });

    register<unknown>('nexus://pob2-build-updated', () => {
      void getActivePob2Build()
        .then((res) => {
          if (!disposed) {
            setPob2ActiveBuild(res?.build ?? null);
            setPob2Result(null);
          }
        })
        .catch(() => {});
    });

    const onStorage = () => setWaystoneProfile(loadWaystoneProfile());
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

  // Zero-delay auto-requery on discrete toggles/checkboxes; 250ms debounce only on numeric Min typing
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
    delayMs = 0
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
      void runTrade2Query(parsed, nextMods, opts, false);
    } else {
      debounceRef.current = window.setTimeout(() => {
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

  const accent = rarityAccent(parsed?.rarity || 'Unknown');
  const isFr = settings.locale === 'fr';

  // Mini SVG sparkline for instant Alva currency mode
  const renderMiniSpark = (pts: number[]) => {
    if (pts.length < 2) return null;
    const min = Math.min(...pts);
    const max = Math.max(...pts);
    const span = max - min || 1;
    const coords = pts
      .map((v, i) => {
        const x = (i / (pts.length - 1)) * 96;
        const y = 22 - ((v - min) / span) * 18;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    const up = pts[pts.length - 1] >= pts[0];
    return (
      <svg viewBox="0 0 96 24" className="h-6 w-24 shrink-0">
        <polyline
          fill="none"
          stroke={up ? '#4ea87b' : '#d94c3d'}
          strokeWidth="1.6"
          points={coords}
        />
      </svg>
    );
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden rounded-[2px] border border-[#c94a38]/40 bg-[#0d0f16]/98 text-[11px] text-zinc-200 shadow-[0_24px_70px_rgba(0,0,0,0.92)] select-none">
      {/* 2px Rarity-Colored Gilded Top Edge */}
      <div className={`h-[2px] w-full shrink-0 bg-gradient-to-r ${accent.topBar}`} />
      {/* 34px Draggable Header */}
      <header
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          if (e.buttons === 1) void startDraggingCurrentWindow();
        }}
        className="flex h-[34px] shrink-0 cursor-move items-center justify-between border-b border-[#2d333a] bg-[#1c2024] px-3"
      >
        <div className="flex items-center gap-1.5">
          <NexusCrest className="h-3.5 w-3.5" />
          <span className="font-display text-[10px] font-bold tracking-[0.14em] text-[#e6e8ea] uppercase">
            Quick Price Check
          </span>
          <span className="font-mono-num text-[9px] text-zinc-500">
            · {settings.defaultAlvaLeague}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {tradeResult && tradeResult.elapsedMs !== undefined && !loading && (
            <span
              title={
                tradeResult.cached
                  ? 'Served from 45s in-memory LRU cache (0 GGG calls)'
                  : `POST /search ${formatLatency(tradeResult.searchMs)} + GET /fetch ${formatLatency(tradeResult.fetchMs)}`
              }
              className={`border px-1.5 py-0.5 font-mono-num text-[9px] ${
                tradeResult.cached
                  ? 'border-emerald-500/45 bg-emerald-950/50 text-emerald-300'
                  : 'border-white/10 bg-white/[0.03] text-zinc-400'
              }`}
            >
              {tradeResult.cached ? '⚡ CACHE <1ms' : formatLatency(tradeResult.elapsedMs)}
            </span>
          )}
          {(tradeResult?.rateLimit || progress?.rateLimit) && (() => {
            const rl = (tradeResult?.rateLimit || progress?.rateLimit)!;
            return (
              <span
                title={`GGG Trade2 Rate Limit (${rl.rule})`}
                className={`border px-1.5 py-0.5 font-mono-num text-[9px] ${
                  (rl.remaining ?? 5) <= 1
                    ? 'border-rose-500/50 bg-rose-950/50 text-rose-300'
                    : 'border-white/10 bg-white/[0.03] text-zinc-400'
                }`}
              >
                RL {rl.remaining}/{rl.max}
              </span>
            );
          })()}
          <button
            type="button"
            onClick={() => setPinned((p) => !p)}
            title={pinned ? 'Unpin (auto-hide on click outside)' : 'Pin popup open'}
            className={`flex h-6 w-6 items-center justify-center rounded-[2px] border ${
              pinned
                ? 'border-[#c94a38]/60 bg-[#c94a38]/20 text-[#eceef0]'
                : 'border-white/10 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'
            }`}
          >
            {pinned ? <Pin className="h-3 w-3" /> : <PinOff className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={() => void hidePriceCheckWindow()}
            title="Close (ESC)"
            className="flex h-6 w-6 items-center justify-center rounded-[2px] border border-white/10 text-zinc-400 hover:border-rose-500/60 hover:bg-rose-950/60 hover:text-rose-200"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </header>

      {!parsed ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-zinc-400">
          <Sparkles className="h-6 w-6 text-[#e6e8ea]" />
          <div className="space-y-1">
            <p className="font-display text-xs font-bold tracking-wider text-[#eceef0] uppercase">
              {isFr
                ? 'Survole un objet dans PoE2 et appuie sur Ctrl+E'
                : 'Hover any item in PoE2 and press Ctrl+E'}
            </p>
            <p className="text-[11px] text-zinc-400">
              {isFr
                ? 'Prix live Alva + Trade2, Tiers T1/T2, Affixes libres & Radar Waystone.'
                : 'Live Alva + Trade2 prices, T1/T2 tiers, open craft slots & Waystone Radar.'}
            </p>
          </div>
          <div className="flex items-center gap-2 pt-1 font-mono-num text-[10px]">
            <button
              type="button"
              onClick={() => evaluateIncomingItemText(POPUP_DEMO_RARE, true)}
              className="nx-btn-gold px-2.5 py-1 uppercase"
            >
              {isFr ? 'Tester Rare T1' : 'Demo Rare T1'}
            </button>
            <button
              type="button"
              onClick={() => evaluateIncomingItemText(POPUP_DEMO_WAYSTONE, true)}
              className="nx-btn px-2.5 py-1 uppercase"
            >
              {isFr ? 'Tester Waystone T15' : 'Demo Waystone T15'}
            </button>
          </div>
          <p className="font-mono-num text-[9.5px] text-zinc-500">
            {statsCount > 0 ? `${statsCount} GGG Trade2 stats ready` : 'Loading GGG Trade2 stats...'}
          </p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Item Title Banner */}
          <div className={`shrink-0 border-b px-3 py-2 ${accent.border} ${accent.bg}`}>
                <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className={`truncate font-display text-xs font-bold ${accent.text}`}>
                  {parsed.name}
                </div>
                {parsed.baseType && parsed.baseType !== parsed.name && (
                  <div className="truncate text-[10.5px] text-zinc-300">{parsed.baseType}</div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1 font-mono-num text-[9px]">
                {researchLinks && (
                  <>
                    <button
                      type="button"
                      onClick={() => void openPoeUrl(researchLinks.poe2dbUrl)}
                      title="Open on PoE2DB"
                      className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-zinc-300 hover:border-[#c94a38] hover:text-[#e6e8ea]"
                    >
                      DB
                    </button>
                    <button
                      type="button"
                      onClick={() => void openPoeUrl(researchLinks.wikiUrl)}
                      title="Open on PoE2Wiki"
                      className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-zinc-300 hover:border-[#c94a38] hover:text-[#e6e8ea]"
                    >
                      Wiki
                    </button>
                    <button
                      type="button"
                      onClick={() => void openPoeUrl(researchLinks.craftOfExileUrl)}
                      title="Open Craft of Exile 2"
                      className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-zinc-300 hover:border-[#c94a38] hover:text-[#e6e8ea]"
                    >
                      CoE
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Prefix / Suffix / Open Affix & Tier Crafting Strip (Ctrl+Alt+C Advanced Data!) */}
            {parsed.affixSummary?.hasAdvancedData && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1 font-mono-num text-[9px]">
                <span className="border border-white/12 bg-black/40 px-1.5 py-0.5 text-zinc-300">
                  {parsed.affixSummary.prefixes}/{parsed.affixSummary.maxPrefixes}P ·{' '}
                  {parsed.affixSummary.suffixes}/{parsed.affixSummary.maxSuffixes}S
                </span>
                {parsed.affixSummary.openPrefixes > 0 && (
                  <span className="border border-emerald-500/50 bg-emerald-950/50 px-1.5 py-0.5 font-semibold text-emerald-300">
                    +{parsed.affixSummary.openPrefixes} OPEN PREFIX
                  </span>
                )}
                {parsed.affixSummary.openSuffixes > 0 && (
                  <span className="border border-sky-500/50 bg-sky-950/50 px-1.5 py-0.5 font-semibold text-sky-300">
                    +{parsed.affixSummary.openSuffixes} OPEN SUFFIX
                  </span>
                )}
                {parsed.affixSummary.t1Count > 0 && (
                  <span className="border border-[#c94a38]/60 bg-[#c94a38]/20 px-1.5 py-0.5 font-bold text-[#eceef0]">
                    {parsed.affixSummary.t1Count}× T1
                  </span>
                )}
                {parsed.affixSummary.t2Count > 0 && (
                  <span className="border border-sky-400/35 bg-sky-950/35 px-1.5 py-0.5 text-sky-200">
                    {parsed.affixSummary.t2Count}× T2
                  </span>
                )}
              </div>
            )}

            {/* PoB2 Headless Build Delta + Price Check Synergy Strip */}
            {(pob2Loading || pob2Result) &&
              parsed.rarity !== 'Currency' &&
              parsed.rarity !== 'Gem' &&
              !waystoneEval?.isWaystone && (
                <div className="mt-1.5 rounded-[2px] border border-white/10 bg-black/45 px-2 py-1.5 font-mono-num text-[9.5px]">
                  {pob2Loading ? (
                    <div className="flex items-center gap-1.5 text-zinc-400">
                      <RefreshCw className="h-2.5 w-2.5 animate-spin text-[#d8dee4]" />
                      <span>
                        {isFr ? 'Calcul PoB2 headless…' : 'Calculating PoB2 delta…'}
                      </span>
                    </div>
                  ) : pob2Result && pob2Result.ok && pob2Result.slots.length > 0 ? (
                    (() => {
                      const activeSlot =
                        pob2Result.slots.find((s) => s.slot === pob2SelectedSlot) ??
                        pob2Result.slots[0]!;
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
                                className={`rounded border px-1 py-0.5 text-[8.5px] font-bold uppercase ${
                                  activeSlot.verdict === 'upgrade'
                                    ? 'border-emerald-500/50 bg-emerald-950/70 text-emerald-300'
                                    : activeSlot.verdict === 'downgrade'
                                      ? 'border-rose-500/50 bg-rose-950/70 text-rose-300'
                                      : 'border-white/15 bg-white/[0.05] text-zinc-300'
                                }`}
                              >
                                {pob2Result.source === 'pob2_headless' ? 'PoB2' : 'Est.'}{wsTag ? ` · ${wsTag}` : ''}
                              </span>
                              {pob2Result.slots.length > 1 ? (
                                pob2Result.slots.map((sl) => (
                                  <button
                                    key={sl.slot}
                                    type="button"
                                    onClick={() => setPob2SelectedSlot(sl.slot)}
                                    className={`rounded border px-1 py-0.5 text-[8.5px] ${
                                      sl.slot === activeSlot.slot
                                        ? 'border-[#c94a38]/70 bg-[#c94a38]/20 text-[#eceef0]'
                                        : 'border-white/10 text-zinc-400 hover:text-zinc-200'
                                    }`}
                                  >
                                    {sl.slot}
                                  </button>
                                ))
                              ) : (
                                <span className="text-zinc-300">{activeSlot.slot}</span>
                              )}
                            </div>

                            <button
                              type="button"
                              disabled={pob2Equipping || parsed.clientLocale !== 'en'}
                              title={
                                parsed.clientLocale !== 'en'
                                  ? isFr
                                    ? 'Équipement local PoB2 réservé aux objets EN (texte brut requis par PoB2)'
                                    : 'Local PoB2 equip currently requires English item text'
                                  : undefined
                              }
                              onClick={() => {
                                const seqSnapshot = pob2ReqRef.current;
                                const targetSlot = activeSlot.slot;
                                setPob2EquipError(null);
                                setPob2Equipping(true);
                                void equipLocalPob2Item({
                                  slot: targetSlot,
                                  itemName: parsed.name,
                                  rawItemText: rawText,
                                  weaponSet: pob2Result.weaponSet ?? null,
                                })
                                  .then(() => {
                                    if (seqSnapshot !== pob2ReqRef.current) return;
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
                                    if (seqSnapshot === pob2ReqRef.current) setPob2EquipError(String(err));
                                  })
                                  .finally(() => setPob2Equipping(false));
                              }}
                              className="flex shrink-0 items-center gap-1 rounded border border-[#c94a38]/50 bg-[#c94a38]/15 px-1.5 py-0.5 text-[8.5px] font-semibold text-[#eceef0] hover:bg-[#c94a38]/25 disabled:opacity-45"
                            >
                              {pob2EquippedFlash === activeSlot.slot ? (
                                <>
                                  <Check className="h-2.5 w-2.5 text-emerald-300" />
                                  {isFr ? 'Équipé' : 'Saved'}
                                </>
                              ) : isFr ? (
                                `Équipé (${activeSlot.slot})`
                              ) : (
                                `Equipped (${activeSlot.slot})`
                              )}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            {deltaParts.length === 0 ? (
                              <span className="text-zinc-400">
                                {isFr ? 'Équivalent au slot équipé' : 'No delta vs equipped slot'}
                              </span>
                            ) : (
                              deltaParts.map((dp) => (
                                <span
                                  key={dp.label}
                                  className={
                                    dp.val > 0
                                      ? 'font-semibold text-emerald-300'
                                      : 'font-semibold text-rose-300'
                                  }
                                >
                                  {dp.fmt} {dp.label}
                                </span>
                              ))
                            )}
                            {pob2Result.unsupportedMods.length > 0 && (
                              <span
                                title={pob2Result.unsupportedMods.join('\n')}
                                className="text-amber-300/85"
                              >
                                ({pob2Result.unsupportedMods.length} uncalc)
                              </span>
                            )}
                          </div>
                          {pob2EquipError && (
                            <div className="text-[8.5px] text-rose-300">{pob2EquipError}</div>
                          )}
                        </div>
                      );
                    })()
                  ) : pob2Result?.reason ? (
                    <div className="truncate text-[9px] text-zinc-400" title={pob2Result.reason}>
                      PoB2: {pob2Result.reason}
                    </div>
                  ) : null}
                </div>
              )}

            {/* Interactive Stat Chips */}
            <div className="mt-1.5 flex flex-wrap gap-1 font-mono-num text-[9.5px]">
              {parsed.areaLevel !== undefined && (
                <span className="border border-[#c94a38]/40 bg-[#c94a38]/10 px-1.5 py-0.5 text-[#eceef0]">
                  Area {parsed.areaLevel}
                </span>
              )}

              {parsed.unidentified && (
                <span className="border border-rose-500/45 bg-rose-950/35 px-1.5 py-0.5 text-rose-200 uppercase">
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
                  className={`border px-1.5 py-0.5 ${
                    useBaseType
                      ? 'border-[#c94a38]/60 bg-[#c94a38]/20 text-[#eceef0]'
                      : 'border-white/10 text-zinc-500'
                  }`}
                >
                  {useBaseType
                    ? isFr
                      ? 'Base exacte'
                      : 'Exact Base'
                    : isFr
                      ? 'Toute base'
                      : 'Any Class Base'}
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
                  className={`border px-1.5 py-0.5 ${
                    includeIlvl
                      ? 'border-[#c94a38]/60 bg-[#c94a38]/20 text-[#eceef0]'
                      : 'border-white/10 text-zinc-400'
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
                  className={`border px-1.5 py-0.5 uppercase ${
                    weaponArchetype === 'caster'
                      ? 'border-violet-400/45 bg-violet-950/40 text-violet-200'
                      : 'border-amber-500/40 bg-amber-950/30 text-amber-200'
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
                  className={`border px-1.5 py-0.5 ${
                    includeDps
                      ? 'border-amber-500/60 bg-amber-950/50 text-amber-200'
                      : 'border-white/10 text-zinc-400'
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
                  className={`border px-1.5 py-0.5 ${
                    includePdps
                      ? 'border-orange-500/60 bg-orange-950/50 text-orange-200'
                      : 'border-white/10 text-zinc-400'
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
                  className={`border px-1.5 py-0.5 ${
                    includeEdps
                      ? 'border-cyan-500/60 bg-cyan-950/45 text-cyan-200'
                      : 'border-white/10 text-zinc-400'
                  }`}
                >
                  eDPS {parsed.offense.elementalDps}
                </button>
              )}

              {(parsed.defenses.energyShield || parsed.defenses.evasion || parsed.defenses.armour) && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !includeDef;
                    setIncludeDef(next);
                    scheduleRequery(modFilters, { def: next });
                  }}
                  className={`border px-1.5 py-0.5 ${
                    includeDef
                      ? 'border-sky-500/60 bg-sky-950/40 text-sky-200'
                      : 'border-white/10 text-zinc-400'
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
                    ' (Q20)'}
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
                  className={`border px-1.5 py-0.5 ${
                    includeSpirit
                      ? 'border-amber-400/50 bg-amber-950/40 text-amber-200'
                      : 'border-white/10 text-zinc-400'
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
                  className={`border px-1.5 py-0.5 ${
                    includeSockets
                      ? 'border-[#c94a38]/60 bg-[#c94a38]/20 text-[#eceef0]'
                      : 'border-white/10 text-zinc-400'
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
                  className={`border px-1.5 py-0.5 ${
                    corruptedFilter === 'yes'
                      ? 'border-rose-500/60 bg-rose-950/50 text-rose-300'
                      : corruptedFilter === 'no'
                        ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                        : 'border-white/10 text-zinc-500'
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

          {/* INSTANT WAYSTONE / MAP HAZARD RADAR (< 1ms) */}
          {waystoneEval?.isWaystone && (
            <div
              className={`shrink-0 border-b px-3 py-2 font-mono-num ${
                waystoneEval.verdict === 'rippy'
                  ? 'border-rose-500/45 bg-rose-950/35'
                  : waystoneEval.verdict === 'caution'
                    ? 'border-amber-500/45 bg-amber-950/25'
                    : 'border-emerald-500/40 bg-emerald-950/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`flex items-center gap-1.5 text-[10.5px] font-bold uppercase ${
                    waystoneEval.verdict === 'rippy'
                      ? 'text-rose-300'
                      : waystoneEval.verdict === 'caution'
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                  }`}
                >
                  {waystoneEval.verdict === 'safe' ? (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5" />
                  )}
                  {waystoneEval.verdict === 'rippy'
                    ? isFr
                      ? `DANGEREUX — ${waystoneEval.fatalHits.length} MOD(S) MORTEL(S)`
                      : `RIPPY — ${waystoneEval.fatalHits.length} FATAL MOD(S)`
                    : waystoneEval.verdict === 'caution'
                      ? isFr
                        ? `PRUDENCE (${waystoneEval.safetyScore}/100)`
                        : `CAUTION (${waystoneEval.safetyScore}/100)`
                      : isFr
                        ? `SAFE À RUN (${waystoneEval.safetyScore}/100)`
                        : `SAFE TO RUN (${waystoneEval.safetyScore}/100)`}
                </span>

                {/* Quick Build Archetype Switcher */}
                <div className="flex items-center gap-0.5 text-[8.5px]">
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
                        saveWaystoneProfile(next);
                      }}
                      className={`border px-1 py-0.5 ${
                        waystoneProfile.archetype === a.id
                          ? 'border-[#c94a38] bg-[#c94a38]/25 text-[#eceef0]'
                          : 'border-white/10 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {a.short}
                    </button>
                  ))}
                </div>
              </div>

              {/* Waystone Juice Strip */}
              {(waystoneEval.juice.waystoneDropPct ||
                waystoneEval.juice.itemRarityPct ||
                waystoneEval.juice.packSizePct ||
                waystoneEval.juice.tier) && (
                <div className="mt-1.5 flex flex-wrap gap-1.5 text-[9.5px]">
                  {waystoneEval.juice.tier !== undefined && (
                    <span className="border border-[#c94a38]/40 bg-black/40 px-1.5 py-0.5 text-[#eceef0]">
                      T{waystoneEval.juice.tier}
                    </span>
                  )}
                  {waystoneEval.juice.waystoneDropPct !== undefined && (
                    <span className="border border-emerald-500/35 bg-black/40 px-1.5 py-0.5 text-emerald-300">
                      WS +{waystoneEval.juice.waystoneDropPct}%
                    </span>
                  )}
                  {waystoneEval.juice.itemRarityPct !== undefined && (
                    <span className="border border-amber-400/35 bg-black/40 px-1.5 py-0.5 text-amber-200">
                      Rarity +{waystoneEval.juice.itemRarityPct}%
                    </span>
                  )}
                  {waystoneEval.juice.packSizePct !== undefined && (
                    <span className="border border-sky-400/35 bg-black/40 px-1.5 py-0.5 text-sky-200">
                      Pack +{waystoneEval.juice.packSizePct}%
                    </span>
                  )}
                </div>
              )}

              {/* Detected Fatal / Warn Hazards */}
              {(waystoneEval.fatalHits.length > 0 || waystoneEval.warnHits.length > 0) && (
                <div className="mt-1.5 flex flex-wrap gap-1 text-[9.5px]">
                  {waystoneEval.fatalHits.map((h) => (
                    <span
                      key={h.modId}
                      className="border border-rose-500/60 bg-rose-950/70 px-1.5 py-0.5 font-semibold text-rose-200"
                    >
                      ☠ {isFr ? h.labelFr : h.labelEn}
                    </span>
                  ))}
                  {waystoneEval.warnHits.map((h) => (
                    <span
                      key={h.modId}
                      className="border border-amber-500/50 bg-amber-950/50 px-1.5 py-0.5 text-amber-200"
                    >
                      ⚠ {isFr ? h.labelFr : h.labelEn}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* INSTANT ALVA EXCHANGE HERO CARD (< 10ms) */}
          {alvaMatch && (
            <div className="shrink-0 border-b border-[#c94a38]/35 bg-[#171a1e] px-3 py-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 font-mono-num text-[9.5px] font-semibold text-[#e6e8ea] uppercase">
                  <Sparkles className="h-3 w-3" />
                  Alva Live · {getLocalizedItemName(resolveCatalogItem(alvaMatch.item.itemId), settings.locale)}
                </span>
                {renderMiniSpark(alvaMatch.item.sparkline)}
              </div>
              <div className="mt-1.5 grid grid-cols-3 gap-2 font-mono-num">
                <div className="border border-white/10 bg-[#111315] px-2 py-1.5">
                  <div className="text-[8.5px] text-zinc-500 uppercase">
                    {isFr ? 'Unitaire' : 'Unit'}
                  </div>
                  <div className="text-xs font-bold text-[#e6e8ea]">
                    {formatPrice(alvaMatch.item.priceInDivine)} Div
                  </div>
                  <div className="text-[9px] text-zinc-400">
                    {formatPrice(alvaMatch.item.priceInExalted)} Ex
                  </div>
                </div>
                <div className="border border-[#c94a38]/40 bg-[#111315] px-2 py-1.5">
                  <div className="text-[8.5px] text-[#d8dee4] uppercase">
                    Stack ×{alvaMatch.stackCount}
                  </div>
                  <div className="text-xs font-bold text-[#eceef0]">
                    {formatPrice(alvaMatch.stackValueDivine)} Div
                  </div>
                  <div className="text-[9px] text-zinc-400">
                    {formatPrice(alvaMatch.stackValueExalted)} Ex
                  </div>
                </div>
                <div className="border border-white/10 bg-[#111315] px-2 py-1.5">
                  <div className="text-[8.5px] text-zinc-500 uppercase">24h Vol / Δ</div>
                  <div className="text-xs font-bold text-zinc-200">
                    {formatNumber(alvaMatch.item.volume24hDivine)} Div
                  </div>
                  <div
                    className={`text-[9px] ${
                      (alvaMatch.item.change24hPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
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
          <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-white/10 bg-[#0f1113] px-2.5 py-1.5">
            <div className="flex items-center border border-white/10 font-mono-num text-[9.5px]">
              {(
                [
                  ['securable', isFr ? 'Achat Direct' : 'Instant'],
                  ['available', 'Online+'],
                  ['any', 'Any'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setListingMode(mode);
                    scheduleRequery(modFilters, { mode });
                  }}
                  className={`px-2 py-0.5 uppercase ${
                    listingMode === mode
                      ? 'bg-[#c94a38]/25 text-[#eceef0]'
                      : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              {(tradeResult?.tradeUrl || progress?.tradeUrl) && (
                <button
                  type="button"
                  onClick={() => void openPoeUrl((tradeResult?.tradeUrl || progress?.tradeUrl)!)}
                  className="flex h-6 items-center gap-1 border border-white/12 px-2 font-mono-num text-[9.5px] text-zinc-300 uppercase hover:border-[#c94a38] hover:text-[#e6e8ea]"
                >
                  <ExternalLink className="h-2.5 w-2.5" />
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
                title={isFr ? 'Forcer une recherche live (ignore le cache 45s)' : 'Force fresh live query (bypass 45s cache)'}
                className="nx-btn-gold flex h-6 items-center gap-1 px-2.5 font-mono-num text-[9.5px] font-semibold uppercase"
              >
                {loading ? (
                  <RefreshCw className="h-2.5 w-2.5 animate-spin" />
                ) : (
                  <Search className="h-2.5 w-2.5" />
                )}
                {loading ? '...' : isFr ? 'Chercher' : 'Search'}
              </button>
            </div>
          </div>

          {/* Scrollable Body: Mod Filters + Fair Price Band + Listings */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {/* Interactive Mod Filter Matrix (Click any row to toggle + Min/Max + Auto/All/None!) */}
            {modFilters.length > 0 && (
              <div className="border-b border-white/10 bg-[#09090c] p-2">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 font-mono-num text-[9px] text-zinc-400 uppercase">
                  <span>
                    {isFr ? 'Sous-stats à comparer' : 'Sub-Stats to Price Check'} (
                    <b className="text-[#e6e8ea]">
                      {modFilters.filter((m) => m.enabled && m.statId).length}
                    </b>
                    /{modFilters.filter((m) => m.statId).length})
                  </span>
                  <div className="flex items-center gap-1">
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
                        scheduleRequery(next, undefined, 0);
                      }}
                      className="border border-white/12 px-1.5 py-0.5 text-[8.5px] text-zinc-300 hover:border-[#c94a38] hover:text-[#e6e8ea]"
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
                        scheduleRequery(next, undefined, 0);
                      }}
                      className="border border-white/12 px-1.5 py-0.5 text-[8.5px] text-zinc-300 hover:border-[#c94a38] hover:text-[#e6e8ea]"
                    >
                      {isFr ? 'Tout' : 'All'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = modFilters.map((m) => ({ ...m, enabled: false }));
                        setModFilters(next);
                        scheduleRequery(next, undefined, 0);
                      }}
                      className="border border-white/12 px-1.5 py-0.5 text-[8.5px] text-zinc-300 hover:border-rose-400/60 hover:text-rose-200"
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
                        scheduleRequery(next, undefined, 0);
                      }}
                      className={`border px-1.5 py-0.5 text-[8.5px] ${
                        exactRollMode
                          ? 'border-[#c94a38] bg-[#c94a38]/20 text-[#eceef0]'
                          : 'border-white/12 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {exactRollMode ? 'Exact' : '-15%'}
                    </button>
                  </div>
                </div>
                <div className="max-h-[168px] space-y-1 overflow-y-auto pr-0.5">
                  {modFilters.map((m, idx) => (
                    <div
                      key={m.key}
                      onClick={() => {
                        if (!m.statId) return;
                        const next = [...modFilters];
                        next[idx] = { ...m, enabled: !m.enabled };
                        setModFilters(next);
                        scheduleRequery(next, undefined, 0);
                      }}
                      className={`flex items-center gap-1.5 border px-1.5 py-1 transition-colors ${
                        m.statId ? 'cursor-pointer' : 'cursor-default opacity-75'
                      } ${
                        m.enabled
                          ? 'border-[#c94a38]/55 bg-[#c94a38]/[0.11]'
                          : 'border-[#2a2f35] bg-white/[0.015] hover:border-white/15'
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
                          scheduleRequery(next, undefined, 0);
                        }}
                        className="h-3 w-3 shrink-0 accent-[#c94a38] disabled:opacity-30"
                      />
                      <span
                        className={`shrink-0 border px-1 font-mono-num text-[8px] uppercase ${
                          m.tier === 1
                            ? 'border-[#c94a38]/70 bg-[#c94a38]/25 font-bold text-[#eceef0]'
                            : m.tier === 2
                              ? 'border-sky-400/45 bg-sky-950/60 text-sky-200'
                              : modBadgeStyle(m.kind)
                        }`}
                        title={
                          [
                            m.modName ? `${m.modName} (${m.tags?.join(', ') || m.kind})` : m.kind,
                            m.enabled && m.autoReason ? `Auto: ${m.autoReason}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        }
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
                        className={`min-w-0 flex-1 truncate text-[10.5px] ${
                          m.statId ? 'text-zinc-100' : 'text-zinc-400'
                        }`}
                      >
                        {m.text}
                      </span>
                      {m.rollPerfectionPct !== undefined && (
                        <div
                          title={`Roll perfection within tier: ${m.rollPerfectionPct}%`}
                          className="flex shrink-0 items-center gap-1"
                        >
                          <div className="h-1.5 w-6 overflow-hidden bg-white/10">
                            <div
                              style={{ width: `${m.rollPerfectionPct}%` }}
                              className={`h-full ${
                                m.rollPerfectionPct >= 80
                                  ? 'bg-[#4ea87b]'
                                  : m.rollPerfectionPct >= 45
                                    ? 'bg-amber-400'
                                    : 'bg-rose-400'
                              }`}
                            />
                          </div>
                          <span
                            className={`w-6 text-right font-mono-num text-[8.5px] ${
                              m.rollPerfectionPct >= 80
                                ? 'text-emerald-300'
                                : m.rollPerfectionPct >= 45
                                  ? 'text-zinc-400'
                                  : 'text-rose-300/80'
                            }`}
                          >
                            {m.rollPerfectionPct}%
                          </span>
                        </div>
                      )}
                      {m.statId && m.rollValue !== null && (
                        <div
                          className="flex shrink-0 items-center gap-0.5"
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
                                  ? 'Réduction minimale (inversée automatiquement pour GGG Trade2 · clic droit pour vider)'
                                  : 'Minimum reduction (auto-inverted for GGG Trade2 · right-click to clear)'
                                : isFr
                                  ? 'Valeur min (clic droit pour vider)'
                                  : 'Min roll (right-click to clear)'
                            }
                            onContextMenu={(e) => {
                              e.preventDefault();
                              const next = [...modFilters];
                              next[idx] = { ...m, min: undefined, enabled: true };
                              setModFilters(next);
                              scheduleRequery(next, undefined, 0);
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
                              scheduleRequery(next, undefined, 250);
                            }}
                            className="nx-input h-5 w-11 px-1 text-right font-mono-num text-[9.5px] text-[#e6e8ea]"
                          />
                          <input
                            type="number"
                            step="any"
                            value={m.max ?? ''}
                            placeholder="max"
                            title={
                              m.negated
                                ? isFr
                                  ? 'Réduction maximale (inversée automatiquement pour GGG Trade2 · clic droit pour vider)'
                                  : 'Maximum reduction (auto-inverted for GGG Trade2 · right-click to clear)'
                                : isFr
                                  ? 'Valeur max (clic droit pour vider)'
                                  : 'Max roll (right-click to clear)'
                            }
                            onContextMenu={(e) => {
                              e.preventDefault();
                              const next = [...modFilters];
                              next[idx] = { ...m, max: undefined, enabled: true };
                              setModFilters(next);
                              scheduleRequery(next, undefined, 0);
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
                              scheduleRequery(next, undefined, 250);
                            }}
                            className="nx-input h-5 w-10 px-1 text-right font-mono-num text-[9.5px] text-zinc-300 placeholder:text-zinc-600"
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Error Banner (with GGG 502/503/504 detection & 1-click Retry) */}
            {error && (
              <div className="border-b border-rose-500/40 bg-rose-950/30 px-3 py-2 font-mono-num text-[10.5px] text-rose-200">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    {/HTTP 50[0234]|HTTP 52[0-6]|overloaded|Bad Gateway/i.test(error) ? (
                      <>
                        <div className="font-semibold text-amber-200">
                          {isFr
                            ? 'Serveurs Trade2 de GGG saturés (HTTP 502)'
                            : 'GGG Trade2 servers overloaded (HTTP 502)'}
                        </div>
                        <div className="text-[9.5px] text-rose-200/80">
                          {isFr
                            ? '3 tentatives auto effectuées — surcharge côté Grinding Gear Games.'
                            : '3 automatic attempts made — temporary Grinding Gear Games gateway spike.'}
                        </div>
                      </>
                    ) : (
                      <div>{error}</div>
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
                    className="shrink-0 rounded-[2px] border border-[#c94a38]/50 bg-[#c94a38]/15 px-2 py-1 text-[9.5px] font-semibold text-[#eceef0] hover:bg-[#c94a38]/25 disabled:opacity-50"
                  >
                    {isFr ? 'Réessayer' : 'Retry'}
                  </button>
                </div>
              </div>
            )}

            {/* Progressive Streaming Banner (shows live auto-retry on 502 AND search->fetch milestone) */}
            {loading && (
              <div className="border-b border-[#c94a38]/25 bg-[#111315] px-3 py-2 font-mono-num">
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="flex items-center gap-1.5 text-[#e6e8ea]">
                    <RefreshCw className="h-3 w-3 animate-spin" />
                    {progress?.stage === 'retrying'
                      ? isFr
                        ? `Serveur GGG chargé (HTTP ${progress.retryingStatus ?? 502}) · tentative ${progress.retryingAttempt ?? 1}/${progress.retryingMax ?? 2}...`
                        : `GGG Trade2 busy (HTTP ${progress.retryingStatus ?? 502}) · retrying ${progress.retryingAttempt ?? 1}/${progress.retryingMax ?? 2}...`
                      : progress && progress.total !== undefined
                        ? isFr
                          ? `${progress.total} annonces (${formatLatency(progress.searchMs)}) · récupération du top 10...`
                          : `${progress.total} matches (${formatLatency(progress.searchMs)}) · fetching top 10...`
                        : isFr
                          ? 'Recherche GGG Trade2 (HTTP/2)...'
                          : 'Querying GGG Trade2 (HTTP/2)...'}
                  </span>
                  {progress && (
                    <span
                      className={`text-[9px] uppercase ${
                        progress.stage === 'retrying' ? 'text-amber-300' : 'text-emerald-400'
                      }`}
                    >
                      {progress.stage === 'retrying' ? 'Retry' : 'Live'}
                    </span>
                  )}
                </div>
                {!tradeResult && (
                  <div className="mt-2 space-y-1.5">
                    {[0, 1, 2, 3].map((row) => (
                      <div
                        key={row}
                        className="flex h-5 items-center justify-between bg-white/[0.03] px-2 animate-pulse"
                      >
                        <div className="h-2 w-16 bg-white/10" />
                        <div className="h-2 w-24 bg-white/[0.06]" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Fallback Info Notice when GGG auto-broadened unknown base type or served stale cache on 502 */}
            {tradeResult?.fallbackNote && !loading && (
              <div className="border-b border-amber-500/25 bg-amber-950/20 px-3 py-1 font-mono-num text-[9.5px] text-amber-300">
                {tradeResult.staleFallback
                  ? isFr
                    ? 'Serveur GGG saturé (502) — affichage des prix récents en cache.'
                    : tradeResult.fallbackNote
                  : isFr
                    ? "Base exacte inconnue sur Trade2 — élargie automatiquement à la classe d'objet."
                    : tradeResult.fallbackNote}
              </div>
            )}

            {/* Fair Price Band + Mini Histogram (Live Alva-Normalized!) */}
            {analytics && (
              <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-[#0d0c09] px-3 py-2">
                <div className="font-mono-num">
                  <div className="text-[9px] text-zinc-500 uppercase">
                    {isFr ? 'Prix Juste (Médiane Alva)' : 'Fair Price (Alva Median)'} ·{' '}
                    {tradeResult?.total ?? 0} total
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-base font-bold text-[#e6e8ea]">
                      {analytics.medianVal}{' '}
                      {analytics.displayCurrency === 'divine' ? 'Div' : 'Ex'}
                    </span>
                    <span className="text-[10px] text-zinc-400">
                      [{analytics.q25Val} – {analytics.q75Val}]
                    </span>
                  </div>
                  {analytics.fixerCount > 0 && (
                    <div
                      title={
                        isFr
                          ? 'Des annonces anormalement basses ont été détectées — fiez-vous à la médiane Alva plutôt qu’au 1er prix !'
                          : 'Unusually low outlier prices detected — trust the Alva Median rather than the cheapest fake listing!'
                      }
                      className="mt-0.5 flex items-center gap-1 text-[9px] text-rose-300"
                    >
                      <AlertTriangle className="h-2.5 w-2.5" />
                      {isFr
                        ? `${analytics.fixerCount} price-fixer suspect(s) — fiez-vous à la médiane`
                        : `${analytics.fixerCount} suspected price-fixer(s) — trust median`}
                    </div>
                  )}
                </div>

                {/* 6-Bar Mini Histogram */}
                <div className="flex h-10 items-end gap-1">
                  {analytics.histogram.map((b, i) => (
                    <div key={i} className="flex flex-col items-center gap-0.5">
                      <div
                        style={{ height: `${Math.max(4, Math.round((b.count / maxHistCount) * 26))}px` }}
                        title={`${b.count} listings (~${b.label} ${analytics.displayCurrency === 'divine' ? 'Div' : 'Ex'})`}
                        className="w-4 bg-[#c94a38]/70"
                      />
                      <span className="font-mono-num text-[8px] text-zinc-500">{b.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Live Trade2 Listings */}
            {tradeResult && (
              <div className="divide-y divide-white/[0.05] font-mono-num text-[10.5px]">
                {tradeResult.listings.length === 0 ? (
                  tradeResult.fetchError && tradeResult.total > 0 ? (
                    <div className="space-y-2 p-3 text-center">
                      <div className="text-[10.5px] font-semibold text-amber-200">
                        {isFr
                          ? `${tradeResult.total} annonces trouvées, mais le serveur /fetch de GGG est saturé (${tradeResult.fetchError})`
                          : `${tradeResult.total} matches found, but GGG /fetch is overloaded (${tradeResult.fetchError})`}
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
                          className="rounded-[2px] border border-[#c94a38]/50 bg-[#c94a38]/15 px-2.5 py-1 text-[9.5px] font-semibold text-[#eceef0] hover:bg-[#c94a38]/25"
                        >
                          {isFr ? 'Réessayer' : 'Retry'}
                        </button>
                        {tradeResult.tradeUrl && (
                          <button
                            type="button"
                            onClick={() => void openPoeUrl(tradeResult.tradeUrl)}
                            className="rounded-[2px] border border-white/15 bg-white/[0.05] px-2.5 py-1 text-[9.5px] text-zinc-200 hover:border-[#c94a38]"
                          >
                            {isFr ? 'Ouvrir sur Trade2' : 'Open on Trade2'}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 text-center text-zinc-500">
                      {isFr
                        ? 'Aucune annonce trouvée — essayez de décocher un mod ou passer en "Any Base".'
                        : 'No listings found — uncheck a mod or switch to "Any Class Base".'}
                    </div>
                  )
                ) : (
                  (analytics?.enrichedListings || tradeResult.listings).map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        const toCopy = l.whisper || `@${l.account} `;
                        void copyClipboardText(toCopy);
                        setCopiedListingId(l.id);
                        window.setTimeout(
                          () => setCopiedListingId((cur) => (cur === l.id ? null : cur)),
                          1400
                        );
                      }}
                      title={
                        l.whisper
                          ? isFr
                            ? 'Cliquer pour copier le message de trade officiel'
                            : 'Click to copy official Trade2 whisper'
                          : `Click to copy @${l.account}`
                      }
                      className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors ${
                        l.suspectedFixer ? 'bg-rose-950/20 opacity-65' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        {l.isInstantBuyout ? (
                          <Zap
                            className="h-3 w-3 shrink-0 text-[#4ea87b]"
                            aria-label="Instant Buyout"
                          />
                        ) : (
                          <span
                            className={`h-1.5 w-1.5 shrink-0 ${
                              l.sellerStatus === 'afk' ? 'bg-amber-400' : 'bg-emerald-400'
                            }`}
                          />
                        )}
                        <span className="font-bold text-[#e6e8ea]">
                          {l.amount} {l.currency}
                        </span>
                        {l.normalizedDivine !== undefined &&
                          l.currency.toLowerCase() !== 'divine' &&
                          l.normalizedDivine >= 0.25 && (
                            <span className="text-[9px] text-zinc-500">
                              (≈{l.normalizedDivine.toFixed(2)} Div)
                            </span>
                          )}
                        {l.suspectedFixer && (
                          <span className="bg-rose-950 px-1 text-[8px] text-rose-300 uppercase">
                            FIXER?
                          </span>
                        )}
                        {l.sellerStatus === 'afk' && (
                          <span className="bg-amber-950/80 px-1 text-[8px] text-amber-300 uppercase">
                            AFK
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-[9.5px] text-zinc-400">
                        {copiedListingId === l.id ? (
                          <span className="flex items-center gap-0.5 font-semibold text-emerald-300">
                            <Check className="h-2.5 w-2.5" />
                            {isFr ? 'COPIÉ' : 'COPIED'}
                          </span>
                        ) : (
                          <>
                            {Boolean(l.itemLevel) && <span>i{l.itemLevel}</span>}
                            {l.corrupted && <span className="text-rose-400">C</span>}
                            <span className="max-w-[88px] truncate text-zinc-500">{l.account}</span>
                            <span className="w-11 text-right text-zinc-500">
                              {l.indexedAt
                                ? formatRelativeTime(l.indexedAt, settings.locale)
                                    .replace(/^il y a /, '')
                                    .replace(/ ago$/, '')
                                : '—'}
                            </span>
                            <Copy className="h-2.5 w-2.5 text-zinc-600" />
                          </>
                        )}
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Recent Check History Strip (instant <1ms jump-back!) */}
          {history.length > 1 && (
            <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-t border-white/10 bg-[#09090c] px-2 py-1 font-mono-num text-[9px]">
              <History className="h-2.5 w-2.5 shrink-0 text-zinc-500" />
              {history.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => evaluateIncomingItemText(h.raw, false)}
                  className={`shrink-0 truncate border px-1.5 py-0.5 max-w-[110px] ${
                    h.raw === rawText
                      ? 'border-[#c94a38]/60 bg-[#c94a38]/20 text-[#eceef0]'
                      : 'border-white/10 text-zinc-400 hover:border-white/25 hover:text-zinc-200'
                  }`}
                >
                  {h.label}
                </button>
              ))}
            </div>
          )}

          {/* 22px Bottom Hint */}
          <footer className="flex h-[22px] shrink-0 items-center justify-between border-t border-white/10 bg-[#111315] px-2.5 font-mono-num text-[9px] text-zinc-500">
            <span>
              ESC {isFr ? 'fermer' : 'close'} · {settings.hotkeys.priceCheck} ·{' '}
              {isFr ? 'Clic ligne = whisper' : 'Click row = whisper'}
            </span>
            <span>{statsCount > 0 ? `${statsCount} live stats` : 'Alva + Trade2'}</span>
          </footer>
        </div>
      )}
    </div>
  );
};
