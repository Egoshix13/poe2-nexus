import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ALVA_LEAGUES,
  analyzeTrade2Listings,
  buildAdvancedTrade2Payload,
  buildItemResearchLinks,
  buildTrade2StatIndex,
  computeSmartMinRoll,
  computeWeaponDpsFilterPlan,
  evaluateWaystoneItem,
  getDictionary,
  getLocalizedItemName,
  getWeaponArchetype,
  matchAlvaPriceCheck,
  matchItemModsToTrade2Stats,
  parsePoe2ClipboardItem,
  resolveCatalogItem,
  type AlvaLeague,
  type AlvaOverviewPayload,
  type Locale,
  type MatchedModFilter,
  type Trade2ListingMode,
  type Trade2PriceCheckResult,
  type Trade2SearchProgressEvent,
  type Trade2StatIndex,
} from '@poe2-nexus/shared';
import {
  Activity,
  AlertTriangle,
  Clipboard,
  ExternalLink,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Swords,
  Zap,
} from 'lucide-react';
import {
  copyClipboardText,
  fetchDualTrade2Stats,
  loadSettings,
  openPoeUrl,
  queryTrade2PriceCheck,
  readClipboardText,
  subscribeTauriEvent,
  triggerQuickPriceCheck,
} from '../../lib/bridge';
import { SessionTrackerView } from '../session/SessionTrackerView';
import { loadWaystoneProfile } from '../../lib/waystoneProfile';
import { formatNumber, formatPrice, formatRelativeTime } from '../../lib/format';

interface PriceCheckViewProps {
  league: AlvaLeague;
  onLeagueChange: (league: AlvaLeague) => void;
  alvaOverview: AlvaOverviewPayload | null;
  clientLogPath: string;
  incomingClipboard?: { text: string; nonce: number } | null;
  locale: Locale;
  hudEnabled?: boolean;
  onToggleHud?: () => void;
  onOpenSettings?: () => void;
}

type PcSubTab = 'price' | 'session';

const SAMPLE_DIVINE = `Item Class: Stackable Currency
Rarity: Currency
Divine Orb
--------
Stack Size: 10/20
--------
Randomises the numeric values of the random modifiers on an item`;

const SAMPLE_RARE_WEAPON = `Item Class: Two Hand Swords
Rarity: Rare
Rapture Cleaver
Flamberge
--------
Quality: +20% (augmented)
Physical Damage: 245-465 (augmented)
Elemental Damage: 40-110 (augmented)
Critical Hit Chance: 8.20%
Attacks per Second: 1.45
--------
Sockets: S S
--------
Item Level: 82
--------
+24% to Critical Damage Bonus (implicit)
--------
{ Prefix Modifier "Merciless" (Tier: 1) — Damage, Physical }
174(170-179)% increased Physical Damage
{ Prefix Modifier "Flaring" (Tier: 1) — Damage, Physical }
Adds 28(25-32) to 54(48-60) Physical Damage
{ Suffix Modifier "of Celebration" (Tier: 1) — Attack, Speed }
24(23-25)% increased Attack Speed
{ Suffix Modifier "of Mastery" (Tier: 2) — Skill }
+3 to Level of all Melee Skills`;

const SAMPLE_WAYSTONE = `Item Class: Waystones
Rarity: Rare
Blighted Crucible
Waystone (Tier 15)
--------
Waystone Tier: 15
Waystone Drop Chance: +280%
Item Rarity: +95%
Monster Pack Size: +34%
--------
Monsters Penetrate 15% Elemental Resistances
Players have 40% less Recovery Rate of Life and Energy Shield
Area has patches of Burning Ground
Monsters gain 28% of Damage as Extra Chaos Damage`;

function rarityBorderClass(rarity: string): string {
  switch (rarity) {
    case 'Unique':
      return 'border-[#af6025] text-[#d98544]';
    case 'Rare':
      return 'border-[#d4a843] text-[#f3d98b]';
    case 'Magic':
      return 'border-[#5a7ec8] text-[#93c5fd]';
    case 'Currency':
      return 'border-[#c8a258]/80 text-[#f0d698]';
    case 'Gem':
      return 'border-[#2ea39c] text-[#5eead4]';
    default:
      return 'border-white/20 text-zinc-200';
  }
}

export const PriceCheckView: React.FC<PriceCheckViewProps> = ({
  league,
  onLeagueChange,
  alvaOverview,
  clientLogPath,
  incomingClipboard,
  locale,
  hudEnabled,
  onToggleHud,
  onOpenSettings,
}) => {
  const t = getDictionary(locale);

  const [subTab, setSubTab] = useState<PcSubTab>('price');
  const [rawClip, setRawClip] = useState('');
  const [statIndex, setStatIndex] = useState<Trade2StatIndex | null>(null);
  const [statsCount, setStatsCount] = useState(0);
  const [modFilters, setModFilters] = useState<MatchedModFilter[]>([]);
  const [exactRollMode, setExactRollMode] = useState(false);

  const [listingMode, setListingMode] = useState<Trade2ListingMode>('securable');
  const [useBaseType, setUseBaseType] = useState(true);
  const [includeIlvl, setIncludeIlvl] = useState(false);
  const [includeDps, setIncludeDps] = useState(false);
  const [includePdps, setIncludePdps] = useState(false);
  const [includeEdps, setIncludeEdps] = useState(false);
  const [includeDef, setIncludeDef] = useState(true);

  const [tradeResult, setTradeResult] = useState<Trade2PriceCheckResult | null>(null);
  const [tradeProgress, setTradeProgress] = useState<Trade2SearchProgressEvent | null>(null);
  const [tradeLoading, setTradeLoading] = useState(false);
  const [tradeError, setTradeError] = useState<string | null>(null);
  const activeReqTokenRef = React.useRef('');

  const [wsProfileTick, setWsProfileTick] = useState(0);

  useEffect(() => {
    let disposed = false;
    let unsub: (() => void) | null = null;
    void subscribeTauriEvent<Trade2SearchProgressEvent>('nexus://trade2-search-progress', (ev) => {
      if (ev?.reqId && ev.reqId === activeReqTokenRef.current) {
        setTradeProgress(ev);
      }
    }).then((fn) => {
      if (disposed) fn();
      else unsub = fn;
    });
    const onWsChange = () => setWsProfileTick((v) => v + 1);
    window.addEventListener('storage', onWsChange);
    window.addEventListener('nexus:waystone-profile-changed', onWsChange);
    return () => {
      disposed = true;
      if (unsub) unsub();
      window.removeEventListener('storage', onWsChange);
      window.removeEventListener('nexus:waystone-profile-changed', onWsChange);
    };
  }, []);

  const reqSeqRef = useRef(0);
  const statLoadSeqRef = useRef(0);
  const statLocaleKeyRef = useRef('');

  useEffect(() => {
    let active = true;
    const loadStatsForLocales = (rawLocales: unknown) => {
      const list = Array.isArray(rawLocales) ? rawLocales : [];
      const key = Array.from(new Set(['en', 'fr', ...list])).sort().join(',');
      if (key === statLocaleKeyRef.current) return;
      statLocaleKeyRef.current = key;
      const seq = ++statLoadSeqRef.current;
      void fetchDualTrade2Stats(false, list)
        .then((entries) => {
          if (active && seq === statLoadSeqRef.current && entries.length > 0) {
            setStatsCount(entries.length);
            setStatIndex(buildTrade2StatIndex(entries));
          }
        })
        .catch(() => {});
    };

    void loadSettings()
      .then((s) => {
        if (active) loadStatsForLocales(s?.tradeStatsLocales);
      })
      .catch(() => {
        if (active) loadStatsForLocales([]);
      });

    let unsubSettings: (() => void) | undefined;
    void subscribeTauriEvent<{ tradeStatsLocales?: unknown }>('nexus://settings-updated', (s) => {
      if (active && s) loadStatsForLocales(s.tradeStatsLocales);
    }).then((fn) => {
      if (active) unsubSettings = fn;
      else fn();
    });

    return () => {
      active = false;
      unsubSettings?.();
    };
  }, []);

  const [copiedPlayer, setCopiedPlayer] = useState<string | null>(null);

  // Respond to global Alt+D hotkey clipboard push
  useEffect(() => {
    if (!incomingClipboard?.text) return;
    setRawClip(incomingClipboard.text);
    setSubTab('price');
    setTradeResult(null);
    setTradeError(null);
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

  useEffect(() => {
    if (!parsedItem) {
      setModFilters([]);
      setExactRollMode(false);
      setIncludeDps(false);
      setIncludePdps(false);
      setIncludeEdps(false);
      return;
    }
    const plan = computeWeaponDpsFilterPlan(parsedItem);
    setExactRollMode(false);
    setUseBaseType(parsedItem.rarity === 'Unique' || parsedItem.rarity === 'Normal');
    setIncludeDps(plan.useTotalDps);
    setIncludePdps(plan.usePhysicalDps);
    setIncludeEdps(plan.useElementalDps);
    setModFilters(
      matchItemModsToTrade2Stats(parsedItem, statIndex, {
        dpsFilterActive: plan.useTotalDps || plan.usePhysicalDps || plan.useElementalDps,
      })
    );
  }, [parsedItem]);

  useEffect(() => {
    if (!parsedItem || !statIndex) return;
    const plan = computeWeaponDpsFilterPlan(parsedItem);
    setModFilters((prev) => {
      if (prev.length > 0 && prev.some((m) => m.statId !== null)) return prev;
      return matchItemModsToTrade2Stats(parsedItem, statIndex, {
        dpsFilterActive: plan.useTotalDps || plan.usePhysicalDps || plan.useElementalDps,
      });
    });
  }, [parsedItem, statIndex]);

  const alvaMatch = useMemo(
    () => (parsedItem ? matchAlvaPriceCheck(parsedItem, alvaOverview) : null),
    [parsedItem, alvaOverview]
  );

  const waystoneEval = useMemo(() => {
    if (!parsedItem) return null;
    const prof = loadWaystoneProfile();
    return evaluateWaystoneItem(parsedItem, prof.archetype, prof.fatalModIds);
  }, [parsedItem, wsProfileTick]);

  const researchLinks = useMemo(
    () => (parsedItem ? buildItemResearchLinks(parsedItem, locale) : null),
    [parsedItem, locale]
  );

  const tradeAnalytics = useMemo(() => {
    if (!tradeResult || tradeResult.listings.length === 0) return null;
    const rates = alvaOverview?.coreRates ?? {
      exaltedPerDivine: 220,
      chaosPerDivine: 24,
      exaltedPerChaos: 9.2,
    };
    return analyzeTrade2Listings(tradeResult.listings, rates);
  }, [tradeResult, alvaOverview]);

  const handleReadClipboard = async () => {
    try {
      const txt = await readClipboardText();
      if (txt.trim()) {
        setRawClip(txt);
        setTradeResult(null);
        setTradeError(null);
      }
    } catch (err) {
      setTradeError(String(err));
    }
  };

  const handleTrade2Search = async (forceRefresh = false) => {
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
        includeSockets: Boolean(parsedItem.sockets && parsedItem.sockets >= 2),
        includeDps,
        includePhysicalDps: includePdps,
        includeElementalDps: includeEdps,
        includeDefenses: includeDef,
        includeSpirit: Boolean(parsedItem.spirit && parsedItem.spirit >= 40),
        corruptedFilter: parsedItem.corrupted ? 'yes' : 'any',
        collapseByAccount: true,
        modFilters,
      });
      const res = await queryTrade2PriceCheck(league, payload, {
        reqId: reqToken,
        forceRefresh,
        searchLocale: parsedItem.clientLocale,
      });
      if (reqToken !== activeReqTokenRef.current || res.superseded) return;
      setTradeResult(res);
      setTradeProgress(null);
    } catch (err) {
      if (reqToken === activeReqTokenRef.current) setTradeError(String(err));
    } finally {
      if (reqToken === activeReqTokenRef.current) setTradeLoading(false);
    }
  };

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-[#111315] p-3.5 text-xs">
      {/* Floating Rounded Header Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] px-3.5 py-2">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-xs font-bold tracking-[0.1em] text-[#eceef0] uppercase">
            {t.priceCheck.title}
          </h1>
          <div className="flex items-center gap-0.5 rounded-[2px] border border-[#2a2f35] bg-[#0f1113] p-0.5">
            <button
              type="button"
              onClick={() => setSubTab('price')}
              className={`flex items-center gap-1.5 rounded-[2px] px-2.5 py-1 text-[10.5px] font-medium transition-all ${
                subTab === 'price'
                  ? 'bg-[#c94a38]/20 text-[#eceef0] ring-1 ring-[#c94a38]/35'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Swords className="h-3 w-3" />
              {t.priceCheck.tabPrice}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('session')}
              className={`flex items-center gap-1.5 rounded-[2px] px-2.5 py-1 text-[10.5px] font-medium transition-all ${
                subTab === 'session'
                  ? 'bg-[#c94a38]/20 text-[#eceef0] ring-1 ring-[#c94a38]/35'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Activity className="h-3 w-3" />
              {t.priceCheck.tabSession}
              <span className="h-1.5 w-1.5 rounded-full bg-[#4ea87b]" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={league}
            onChange={(e) => onLeagueChange(e.target.value as AlvaLeague)}
            className="nx-select h-7.5 px-2.5 text-[11px]"
          >
            {ALVA_LEAGUES.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          {subTab === 'price' && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void triggerQuickPriceCheck(rawClip.trim() || SAMPLE_RARE_WEAPON)
                }
                className="nx-btn flex h-7.5 items-center gap-1.5 px-2.5 font-mono-num text-[10px] font-medium text-[#eceef0]"
              >
                <Zap className="h-3 w-3 text-[#e6e8ea]" />
                Popup (Ctrl+E)
              </button>
              <button
                type="button"
                onClick={() => void handleReadClipboard()}
                className="nx-btn-gold flex h-7.5 items-center gap-1.5 px-3 text-[10.5px] font-semibold tracking-wider uppercase"
              >
                <Clipboard className="h-3.5 w-3.5" />
                {t.priceCheck.readClipboard}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* TAB 1: ITEM PRICE CHECK */}
      {subTab === 'price' && (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 overflow-y-auto lg:grid-cols-12">
          {/* Left Column (5/12): Floating Rounded Item Input & Card */}
          <div className="flex flex-col space-y-3 rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] p-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-num text-[10px] font-semibold tracking-wider text-[#d8dee4] uppercase">
                Clipboard Input (Ctrl+C in PoE2)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setRawClip(SAMPLE_DIVINE);
                    setTradeResult(null);
                  }}
                  className="border border-white/10 px-2 py-0.5 font-mono-num text-[9px] text-zinc-400 hover:border-[#c94a38]/50 hover:text-[#e6e8ea]"
                >
                  {t.priceCheck.loadSampleCurrency}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRawClip(SAMPLE_RARE_WEAPON);
                    setTradeResult(null);
                  }}
                  className="border border-white/10 px-2 py-0.5 font-mono-num text-[9px] text-zinc-400 hover:border-[#c94a38]/50 hover:text-[#e6e8ea]"
                >
                  {t.priceCheck.loadSampleRare}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRawClip(SAMPLE_WAYSTONE);
                    setTradeResult(null);
                  }}
                  className="border border-white/10 px-2 py-0.5 font-mono-num text-[9px] text-zinc-400 hover:border-rose-400/50 hover:text-rose-200"
                >
                  T15 Waystone
                </button>
              </div>
            </div>

            <textarea
              value={rawClip}
              onChange={(e) => {
                setRawClip(e.target.value);
                setTradeResult(null);
              }}
              rows={6}
              placeholder={t.priceCheck.pastePlaceholder}
              className="nx-input w-full bg-[#0d0f11] p-2.5 font-mono-num text-[11px] leading-relaxed text-zinc-200 placeholder:text-zinc-600"
            />

            {/* Parsed PoE2 Item Tooltip Card */}
            {parsedItem && (
              <div
                className={`rounded-[2px] border bg-[#0f1113] p-3.5 shadow-lg ${rarityBorderClass(parsedItem.rarity)}`}
              >
                <div className="border-b border-white/10 pb-2 text-center">
                  <div className="font-mono-num text-[9px] tracking-widest text-zinc-500 uppercase">
                    {parsedItem.itemClass} · {parsedItem.rarity}
                  </div>
                  <div className="mt-0.5 font-display text-sm font-bold">{parsedItem.name}</div>
                  {parsedItem.baseType && parsedItem.baseType !== parsedItem.name && (
                    <div className="text-xs text-zinc-300">{parsedItem.baseType}</div>
                  )}
                  {researchLinks && (
                    <div className="mt-2 flex items-center justify-center gap-1.5 font-mono-num text-[9.5px]">
                      <button
                        type="button"
                        onClick={() => void openPoeUrl(researchLinks.poe2dbUrl)}
                        className="border border-white/12 px-2 py-0.5 text-zinc-300 hover:border-[#c94a38] hover:text-[#e6e8ea]"
                      >
                        PoE2DB ↗
                      </button>
                      <button
                        type="button"
                        onClick={() => void openPoeUrl(researchLinks.wikiUrl)}
                        className="border border-white/12 px-2 py-0.5 text-zinc-300 hover:border-[#c94a38] hover:text-[#e6e8ea]"
                      >
                        PoE2Wiki ↗
                      </button>
                      <button
                        type="button"
                        onClick={() => void openPoeUrl(researchLinks.craftOfExileUrl)}
                        className="border border-white/12 px-2 py-0.5 text-zinc-300 hover:border-[#c94a38] hover:text-[#e6e8ea]"
                      >
                        Craft of Exile ↗
                      </button>
                    </div>
                  )}
                </div>

                {/* Affix & Crafting Potential Strip (Ctrl+Alt+C) */}
                {parsedItem.affixSummary?.hasAdvancedData && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono-num text-[9.5px]">
                    <span className="border border-white/12 bg-black/40 px-2 py-0.5 text-zinc-300">
                      {parsedItem.affixSummary.prefixes}/{parsedItem.affixSummary.maxPrefixes}P ·{' '}
                      {parsedItem.affixSummary.suffixes}/{parsedItem.affixSummary.maxSuffixes}S
                    </span>
                    {parsedItem.affixSummary.openPrefixes > 0 && (
                      <span className="border border-emerald-500/50 bg-emerald-950/40 px-2 py-0.5 font-semibold text-emerald-300">
                        +{parsedItem.affixSummary.openPrefixes} OPEN PREFIX
                      </span>
                    )}
                    {parsedItem.affixSummary.openSuffixes > 0 && (
                      <span className="border border-sky-500/50 bg-sky-950/40 px-2 py-0.5 font-semibold text-sky-300">
                        +{parsedItem.affixSummary.openSuffixes} OPEN SUFFIX
                      </span>
                    )}
                    {parsedItem.affixSummary.t1Count > 0 && (
                      <span className="border border-[#c94a38]/60 bg-[#c94a38]/20 px-2 py-0.5 font-bold text-[#eceef0]">
                        {parsedItem.affixSummary.t1Count}× T1
                      </span>
                    )}
                  </div>
                )}

                {/* Numeric Stat Chips */}
                <div className="mt-2.5 flex flex-wrap gap-1.5 font-mono-num text-[10px]">
                  {parsedItem.stackSize && (
                    <span className="border border-[#c94a38]/40 bg-[#c94a38]/10 px-2 py-0.5 text-[#eceef0]">
                      Stack: {parsedItem.stackSize.current}/{parsedItem.stackSize.max}
                    </span>
                  )}
                  {parsedItem.itemLevel !== undefined && (
                    <span className="border border-white/10 bg-white/[0.03] px-2 py-0.5 text-zinc-300">
                      iLvl {parsedItem.itemLevel}
                    </span>
                  )}
                  {parsedItem.areaLevel !== undefined && (
                    <span className="border border-[#c94a38]/40 bg-[#c94a38]/10 px-2 py-0.5 text-[#eceef0]">
                      Area {parsedItem.areaLevel}
                    </span>
                  )}
                  {parsedItem.unidentified && (
                    <span className="border border-rose-500/45 bg-rose-950/35 px-2 py-0.5 text-rose-200 uppercase">
                      {locale === 'fr' ? 'Non identifié' : 'Unidentified'}
                    </span>
                  )}
                  {parsedItem.quality !== undefined && (
                    <span className="border border-white/10 bg-white/[0.03] px-2 py-0.5 text-sky-300">
                      Q+{parsedItem.quality}%
                    </span>
                  )}
                  {parsedItem.sockets !== undefined && (
                    <span className="border border-white/10 bg-white/[0.03] px-2 py-0.5 text-zinc-300">
                      {parsedItem.sockets} Sockets
                    </span>
                  )}
                  {getWeaponArchetype(parsedItem.tradeCategory) !== 'none' && (
                    <span
                      className={`border px-2 py-0.5 uppercase ${
                        getWeaponArchetype(parsedItem.tradeCategory) === 'caster'
                          ? 'border-violet-400/45 bg-violet-950/35 text-violet-200'
                          : 'border-amber-500/40 bg-amber-950/30 text-amber-200'
                      }`}
                    >
                      {getWeaponArchetype(parsedItem.tradeCategory)}
                    </span>
                  )}
                  {parsedItem.offense.totalDps !== undefined && (
                    <span className="border border-amber-500/40 bg-amber-950/30 px-2 py-0.5 text-amber-200">
                      DPS {parsedItem.offense.q20TotalDps ?? parsedItem.offense.totalDps}
                      {parsedItem.offense.physicalDps
                        ? ` · pDPS ${parsedItem.offense.q20PhysicalDps ?? parsedItem.offense.physicalDps}`
                        : ''}
                      {parsedItem.offense.elementalDps
                        ? ` · eDPS ${parsedItem.offense.elementalDps}`
                        : ''}
                    </span>
                  )}
                  {parsedItem.defenses.armour !== undefined && (
                    <span className="border border-white/10 px-2 py-0.5 text-zinc-200">
                      AR {parsedItem.defenses.armour}
                    </span>
                  )}
                  {parsedItem.defenses.evasion !== undefined && (
                    <span className="border border-white/10 px-2 py-0.5 text-emerald-200">
                      EV {parsedItem.defenses.evasion}
                    </span>
                  )}
                  {parsedItem.defenses.energyShield !== undefined && (
                    <span className="border border-white/10 px-2 py-0.5 text-sky-200">
                      ES {parsedItem.defenses.energyShield}
                    </span>
                  )}
                  {parsedItem.corrupted && (
                    <span className="border border-rose-500/50 bg-rose-950/40 px-2 py-0.5 font-bold text-rose-300 uppercase">
                      Corrupted
                    </span>
                  )}
                </div>

                {/* Interactive Mod Checkboxes mapped to DUAL EN+FR GGG Trade2 Stats */}
                {modFilters.length > 0 && (
                  <div className="mt-3 space-y-1 border-t border-white/10 pt-2.5 text-[11px]">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 font-mono-num text-[9px] text-zinc-400 uppercase">
                      <span>
                        {locale === 'fr' ? 'Sous-stats à inclure' : 'Sub-Stats to Include'} (
                        <b className="text-[#e6e8ea]">
                          {modFilters.filter((m) => m.enabled && m.statId).length}
                        </b>
                        /{modFilters.filter((m) => m.statId).length} · {statsCount || '...'} EN+FR)
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          title={
                            locale === 'fr'
                              ? 'Sélection auto intelligente (profil arme, T1/T2, perfection du roll, fracturé)'
                              : 'Smart auto-select (weapon profile, T1/T2, roll perfection, fractured)'
                          }
                          onClick={() => {
                            setExactRollMode(false);
                            setModFilters(
                              matchItemModsToTrade2Stats(parsedItem, statIndex, {
                                dpsFilterActive: includeDps || includePdps || includeEdps,
                              })
                            );
                          }}
                          className="border border-white/12 px-1.5 py-0.5 text-[8.5px] text-zinc-300 hover:border-[#c94a38] hover:text-[#e6e8ea]"
                        >
                          Auto
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setModFilters((prev) =>
                              prev.map((m) => (m.statId ? { ...m, enabled: true } : m))
                            )
                          }
                          className="border border-white/12 px-1.5 py-0.5 text-[8.5px] text-zinc-300 hover:border-[#c94a38] hover:text-[#e6e8ea]"
                        >
                          {locale === 'fr' ? 'Tout' : 'All'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setModFilters((prev) => prev.map((m) => ({ ...m, enabled: false })))
                          }
                          className="border border-white/12 px-1.5 py-0.5 text-[8.5px] text-zinc-300 hover:border-rose-400/60 hover:text-rose-200"
                        >
                          {locale === 'fr' ? 'Aucun' : 'None'}
                        </button>
                        <button
                          type="button"
                          title={
                            locale === 'fr'
                              ? 'Basculer entre tolérance -15 % (large) et valeur exacte du roll'
                              : 'Toggle between -15% broad min roll and exact item roll'
                          }
                          onClick={() => {
                            const nextExact = !exactRollMode;
                            setExactRollMode(nextExact);
                            setModFilters((prev) =>
                              prev.map((m) => {
                                if (!m.statId || m.rollValue === null || m.rollValue <= 0) return m;
                                const minVal = nextExact
                                  ? m.rollValue
                                  : computeSmartMinRoll(m.rollValue, 0.85);
                                return { ...m, min: minVal };
                              })
                            );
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
                    {modFilters.map((m, idx) => (
                      <div
                        key={m.key}
                        onClick={() => {
                          if (!m.statId) return;
                          const next = [...modFilters];
                          next[idx] = { ...m, enabled: !m.enabled };
                          setModFilters(next);
                        }}
                        className={`flex items-center gap-1.5 border px-2 py-1 transition-colors ${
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
                          }}
                          className="h-3 w-3 shrink-0 accent-[#c94a38] disabled:opacity-30"
                        />
                        {(m.generation === 'prefix' || m.generation === 'suffix' || m.tier) && (
                          <span
                            className={`shrink-0 border px-1 font-mono-num text-[8.5px] uppercase ${
                              m.tier === 1
                                ? 'border-[#c94a38]/70 bg-[#c94a38]/25 font-bold text-[#eceef0]'
                                : 'border-white/12 bg-white/[0.04] text-zinc-400'
                            }`}
                          >
                            {m.generation === 'prefix' || m.generation === 'suffix'
                              ? `${m.generation === 'prefix' ? 'P' : 'S'}${m.tier ? `·T${m.tier}` : ''}`
                              : `T${m.tier}`}
                          </span>
                        )}
                        <span
                          title={
                            [
                              m.statId ? m.statId : '',
                              m.enabled && m.autoReason ? `Auto: ${m.autoReason}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ') || undefined
                          }
                          className={`min-w-0 flex-1 ${
                            m.isPseudo
                              ? 'text-emerald-300'
                              : m.kind === 'implicit' || m.kind === 'enchant'
                                ? 'text-[#d8dee4]'
                                : m.kind === 'rune'
                                  ? 'text-cyan-300'
                                  : m.statId
                                    ? 'text-[#93c5fd]'
                                    : 'text-zinc-400'
                          }`}
                        >
                          {m.text}
                        </span>
                        {m.rollPerfectionPct !== undefined && (
                          <span className="shrink-0 font-mono-num text-[9px] text-emerald-300/90">
                            {m.rollPerfectionPct}%
                          </span>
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
                                  ? locale === 'fr'
                                    ? 'Réduction minimale (inversée automatiquement pour GGG Trade2)'
                                    : 'Minimum reduction (auto-inverted for GGG Trade2)'
                                  : undefined
                              }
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
                              }}
                              className="nx-input h-5 w-12 px-1 text-right font-mono-num text-[10px] text-[#e6e8ea]"
                            />
                            <input
                              type="number"
                              step="any"
                              value={m.max ?? ''}
                              placeholder="max"
                              title={
                                m.negated
                                  ? locale === 'fr'
                                    ? 'Réduction maximale (inversée automatiquement pour GGG Trade2)'
                                    : 'Maximum reduction (auto-inverted for GGG Trade2)'
                                  : undefined
                              }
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
                              }}
                              className="nx-input h-5 w-11 px-1 text-right font-mono-num text-[10px] text-zinc-300 placeholder:text-zinc-600"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Column (7/12): Floating Rounded Valuation & Live Trade2 Card */}
          <div className="flex flex-col space-y-4 rounded-[2px] border border-[#2a2f35] bg-[#1a1d21] p-4 lg:col-span-7">
            {/* Instant Waystone Hazard Radar */}
            {waystoneEval?.isWaystone && (
              <div
                className={`rounded-[2px] border p-4 font-mono-num ${
                  waystoneEval.verdict === 'rippy'
                    ? 'border-rose-500/50 bg-rose-950/25'
                    : waystoneEval.verdict === 'caution'
                      ? 'border-amber-500/50 bg-amber-950/20'
                      : 'border-emerald-500/40 bg-emerald-950/20'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`flex items-center gap-1.5 text-xs font-bold uppercase ${
                      waystoneEval.verdict === 'rippy'
                        ? 'text-rose-300'
                        : waystoneEval.verdict === 'caution'
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                    }`}
                  >
                    {waystoneEval.verdict === 'safe' ? (
                      <ShieldCheck className="h-4 w-4" />
                    ) : (
                      <ShieldAlert className="h-4 w-4" />
                    )}
                    Waystone Hazard Radar —{' '}
                    {waystoneEval.verdict === 'rippy'
                      ? `RIPPY (${waystoneEval.fatalHits.length} FATAL)`
                      : waystoneEval.verdict === 'caution'
                        ? `CAUTION (${waystoneEval.safetyScore}/100)`
                        : `SAFE TO RUN (${waystoneEval.safetyScore}/100)`}
                  </span>
                  <div className="flex items-center gap-1.5 text-[10px]">
                    {waystoneEval.juice.waystoneDropPct !== undefined && (
                      <span className="border border-emerald-500/40 bg-black/40 px-2 py-0.5 text-emerald-300">
                        WS +{waystoneEval.juice.waystoneDropPct}%
                      </span>
                    )}
                    {waystoneEval.juice.itemRarityPct !== undefined && (
                      <span className="border border-amber-400/40 bg-black/40 px-2 py-0.5 text-amber-200">
                        Rarity +{waystoneEval.juice.itemRarityPct}%
                      </span>
                    )}
                    {waystoneEval.juice.packSizePct !== undefined && (
                      <span className="border border-sky-400/40 bg-black/40 px-2 py-0.5 text-sky-200">
                        Pack +{waystoneEval.juice.packSizePct}%
                      </span>
                    )}
                  </div>
                </div>
                {(waystoneEval.fatalHits.length > 0 || waystoneEval.warnHits.length > 0) && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px]">
                    {waystoneEval.fatalHits.map((h) => (
                      <span
                        key={h.modId}
                        className="border border-rose-500/60 bg-rose-950/70 px-2 py-0.5 font-semibold text-rose-200"
                      >
                        ☠ {locale === 'fr' ? h.labelFr : h.labelEn}
                      </span>
                    ))}
                    {waystoneEval.warnHits.map((h) => (
                      <span
                        key={h.modId}
                        className="border border-amber-500/50 bg-amber-950/50 px-2 py-0.5 text-amber-200"
                      >
                        ⚠ {locale === 'fr' ? h.labelFr : h.labelEn}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Instant Alva Match */}
            {alvaMatch && (
              <div className="border border-[#c94a38]/40 bg-[#12100b] p-4">
                <div className="flex items-center justify-between border-b border-[#c94a38]/20 pb-2">
                  <span className="flex items-center gap-1.5 font-mono-num text-[10px] font-semibold tracking-wider text-[#e6e8ea] uppercase">
                    <Sparkles className="h-3.5 w-3.5" />
                    {t.priceCheck.alvaMatchTitle}
                  </span>
                  <span className="font-mono-num text-[10px] text-zinc-400">
                    {getLocalizedItemName(resolveCatalogItem(alvaMatch.item.itemId), locale)} ·{' '}
                    {alvaMatch.item.category}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 font-mono-num">
                  <div className="border border-white/10 bg-[#111315] p-2.5">
                    <div className="text-[9px] text-zinc-500 uppercase">{t.priceCheck.unitPrice}</div>
                    <div className="mt-0.5 text-sm font-bold text-[#e6e8ea]">
                      {formatPrice(alvaMatch.item.priceInDivine)} Div
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      {formatPrice(alvaMatch.item.priceInExalted)} Ex ·{' '}
                      {formatPrice(alvaMatch.item.priceInChaos)} Ch
                    </div>
                  </div>
                  <div className="border border-[#c94a38]/30 bg-[#111315] p-2.5">
                    <div className="text-[9px] text-[#d8dee4] uppercase">
                      {t.priceCheck.stackValue} (×{alvaMatch.stackCount})
                    </div>
                    <div className="mt-0.5 text-sm font-bold text-[#eceef0]">
                      {formatPrice(alvaMatch.stackValueDivine)} Div
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      {formatPrice(alvaMatch.stackValueExalted)} Ex
                    </div>
                  </div>
                  <div className="border border-white/10 bg-[#111315] p-2.5">
                    <div className="text-[9px] text-zinc-500 uppercase">24h Volume</div>
                    <div className="mt-0.5 text-sm font-bold text-zinc-200">
                      {formatNumber(alvaMatch.item.volume24hDivine)} Div
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      {alvaMatch.item.pairCount} pairs
                    </div>
                  </div>
                  <div className="border border-white/10 bg-[#111315] p-2.5">
                    <div className="text-[9px] text-zinc-500 uppercase">24h Change</div>
                    <div
                      className={`mt-0.5 text-sm font-bold ${
                        (alvaMatch.item.change24hPct ?? 0) >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {alvaMatch.item.change24hPct !== null
                        ? `${alvaMatch.item.change24hPct >= 0 ? '+' : ''}${alvaMatch.item.change24hPct.toFixed(1)}%`
                        : '—'}
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      Stock {formatNumber(alvaMatch.item.stockHigh)}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Official Trade2 Query Section */}
            <div className="flex min-h-0 flex-1 flex-col border border-white/10 bg-[#0f1113] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                <span className="font-mono-num text-[10px] font-semibold tracking-wider text-[#d8dee4] uppercase">
                  {t.priceCheck.trade2Title} ({league})
                </span>
                <div className="flex items-center gap-2">
                  {tradeResult && tradeResult.elapsedMs !== undefined && !tradeLoading && (
                    <span
                      className={`border px-2 py-0.5 font-mono-num text-[9.5px] ${
                        tradeResult.cached
                          ? 'border-emerald-500/45 bg-emerald-950/40 text-emerald-300'
                          : 'border-white/10 bg-white/[0.03] text-zinc-400'
                      }`}
                    >
                      {tradeResult.cached
                        ? '⚡ CACHE <1ms'
                        : tradeResult.elapsedMs < 1000
                          ? `${tradeResult.elapsedMs}ms`
                          : `${(tradeResult.elapsedMs / 1000).toFixed(1)}s`}
                    </span>
                  )}
                  {(tradeResult?.tradeUrl || tradeProgress?.tradeUrl) && (
                    <button
                      type="button"
                      onClick={() =>
                        void openPoeUrl((tradeResult?.tradeUrl || tradeProgress?.tradeUrl)!)
                      }
                      className="flex h-6.5 items-center gap-1 border border-white/15 px-2.5 text-[10px] font-semibold text-zinc-200 uppercase hover:border-[#c94a38] hover:text-[#e6e8ea]"
                    >
                      <ExternalLink className="h-3 w-3" />
                      {t.priceCheck.openOnTrade2}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!parsedItem || tradeLoading}
                    onClick={() => void handleTrade2Search(true)}
                    className="nx-btn-gold flex h-6.5 items-center gap-1.5 px-3 text-[10px] font-semibold tracking-wider uppercase disabled:opacity-40"
                  >
                    <Search className="h-3 w-3" />
                    {tradeLoading ? t.priceCheck.searchingTrade2 : t.priceCheck.searchTrade2}
                  </button>
                </div>
              </div>

              {/* Filter toggles */}
              <div className="mt-2.5 flex flex-wrap items-center gap-3 font-mono-num text-[10px] text-zinc-400">
                <div className="flex items-center border border-white/10">
                  {(
                    [
                      ['securable', 'Instant Buyout'],
                      ['available', 'Online+'],
                      ['any', 'Any'],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setListingMode(m)}
                      className={`px-2 py-0.5 uppercase ${
                        listingMode === m ? 'bg-[#c94a38]/20 text-[#eceef0]' : 'text-zinc-500'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={useBaseType}
                    onChange={(e) => setUseBaseType(e.target.checked)}
                    className="accent-[#c94a38]"
                  />
                  Exact Base
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeIlvl}
                    onChange={(e) => setIncludeIlvl(e.target.checked)}
                    className="accent-[#c94a38]"
                  />
                  {t.priceCheck.includeIlvl}
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeDps}
                    onChange={(e) => setIncludeDps(e.target.checked)}
                    className="accent-[#c94a38]"
                  />
                  {t.priceCheck.includeDps}
                </label>
                {(parsedItem?.offense.q20PhysicalDps ?? parsedItem?.offense.physicalDps ?? 0) > 50 && (
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={includePdps}
                        onChange={(e) => setIncludePdps(e.target.checked)}
                        className="accent-orange-400"
                      />
                      pDPS
                    </label>
                  )}
                {parsedItem?.offense.elementalDps !== undefined &&
                  parsedItem.offense.elementalDps > 50 && (
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={includeEdps}
                        onChange={(e) => setIncludeEdps(e.target.checked)}
                        className="accent-cyan-400"
                      />
                      eDPS
                    </label>
                  )}
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeDef}
                    onChange={(e) => setIncludeDef(e.target.checked)}
                    className="accent-[#c94a38]"
                  />
                  {t.priceCheck.includeDef}
                </label>
              </div>

              {tradeAnalytics && (
                <div className="mt-3 flex items-center justify-between gap-3 border border-[#c94a38]/30 bg-[#171a1e] px-3 py-2 font-mono-num">
                  <div>
                    <div className="text-[9px] text-zinc-500 uppercase">
                      Fair Price (Alva-Normalized Median)
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-base font-bold text-[#e6e8ea]">
                        {tradeAnalytics.medianVal}{' '}
                        {tradeAnalytics.displayCurrency === 'divine' ? 'Div' : 'Ex'}
                      </span>
                      <span className="text-[10px] text-zinc-400">
                        Q25–Q75: {tradeAnalytics.q25Val} – {tradeAnalytics.q75Val}
                      </span>
                    </div>
                    {tradeAnalytics.fixerCount > 0 && (
                      <div className="mt-0.5 flex items-center gap-1 text-[9.5px] text-rose-300">
                        <AlertTriangle className="h-3 w-3" />
                        {tradeAnalytics.fixerCount} suspected price-fixer(s) flagged
                      </div>
                    )}
                  </div>
                  <div className="flex h-10 items-end gap-1">
                    {tradeAnalytics.histogram.map((b, i) => {
                      const maxC = Math.max(1, ...tradeAnalytics.histogram.map((x) => x.count));
                      return (
                        <div key={i} className="flex flex-col items-center gap-0.5">
                          <div
                            style={{ height: `${Math.max(4, Math.round((b.count / maxC) * 26))}px` }}
                            className="w-4 bg-[#c94a38]/70"
                          />
                          <span className="text-[8px] text-zinc-500">{b.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {tradeLoading && (
                <div className="mt-3 flex items-center justify-between border border-[#c94a38]/30 bg-[#171a1e] px-3 py-2 font-mono-num text-[10.5px] text-[#e6e8ea]">
                  <span className="flex items-center gap-2">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    {tradeProgress?.stage === 'retrying'
                      ? locale === 'fr'
                        ? `Serveur GGG chargé (HTTP ${tradeProgress.retryingStatus ?? 502}) · nouvelle tentative ${tradeProgress.retryingAttempt ?? 1}/${tradeProgress.retryingMax ?? 2}...`
                        : `GGG Trade2 busy (HTTP ${tradeProgress.retryingStatus ?? 502}) · retry ${tradeProgress.retryingAttempt ?? 1}/${tradeProgress.retryingMax ?? 2}...`
                      : tradeProgress && tradeProgress.total !== undefined
                        ? `${tradeProgress.total} matches (${((tradeProgress.searchMs ?? 0) / 1000).toFixed(1)}s) · fetching top 10 listings...`
                        : 'Querying GGG Trade2 (HTTP/2)...'}
                  </span>
                </div>
              )}

              {tradeResult?.fallbackNote && !tradeLoading && (
                <div className="mt-2 rounded-[2px] border-l-2 border-l-amber-500 bg-amber-950/20 px-3 py-1.5 font-mono-num text-[10px] text-amber-300">
                  {tradeResult.staleFallback && locale === 'fr'
                    ? 'Serveur GGG saturé (502) — affichage des prix récents en cache.'
                    : tradeResult.fallbackNote}
                </div>
              )}

              {tradeError && (
                <div className="mt-3 flex items-center justify-between gap-3 rounded-[2px] border-l-2 border-l-rose-500 bg-rose-950/25 px-3 py-2 font-mono-num text-[11px] text-rose-200">
                  <div className="min-w-0">
                    {/HTTP 50[0234]|HTTP 52[0-6]|overloaded|Bad Gateway/i.test(tradeError) ? (
                      <>
                        <div className="font-semibold text-amber-200">
                          {locale === 'fr'
                            ? 'Serveurs Trade2 de GGG temporairement saturés (HTTP 502)'
                            : 'GGG Trade2 servers temporarily overloaded (HTTP 502)'}
                        </div>
                        <div className="text-[10px] text-rose-200/80">{tradeError}</div>
                      </>
                    ) : (
                      tradeError
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={tradeLoading}
                    onClick={() => void handleTrade2Search(true)}
                    className="shrink-0 rounded-[2px] border border-[#c94a38]/50 bg-[#c94a38]/15 px-2.5 py-1 text-[10px] font-semibold text-[#eceef0] hover:bg-[#c94a38]/25 disabled:opacity-50"
                  >
                    {locale === 'fr' ? 'Réessayer' : 'Retry'}
                  </button>
                </div>
              )}

              {tradeResult && (
                <div className="mt-3 flex min-h-0 flex-1 flex-col">
                  <div className="mb-2 font-mono-num text-[10px] text-zinc-400">
                    Total matches: <b className="text-[#e6e8ea]">{tradeResult.total}</b> · Showing top{' '}
                    {tradeResult.listings.length}
                  </div>
                  {tradeResult.listings.length === 0 ? (
                    tradeResult.fetchError && tradeResult.total > 0 ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-amber-500/35 bg-amber-950/20 px-3.5 py-2.5 font-mono-num text-[11px] text-amber-200">
                        <span>
                          {locale === 'fr'
                            ? `${tradeResult.total} annonces trouvées, mais /fetch GGG est saturé (${tradeResult.fetchError}).`
                            : `${tradeResult.total} matches found, but GGG /fetch is overloaded (${tradeResult.fetchError}).`}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleTrade2Search(true)}
                            className="rounded-[2px] border border-[#c94a38]/50 bg-[#c94a38]/15 px-2.5 py-1 text-[10px] font-semibold text-[#eceef0]"
                          >
                            {locale === 'fr' ? 'Réessayer' : 'Retry'}
                          </button>
                          {tradeResult.tradeUrl && (
                            <button
                              type="button"
                              onClick={() => void openPoeUrl(tradeResult.tradeUrl)}
                              className="rounded-[2px] border border-white/15 bg-white/[0.05] px-2.5 py-1 text-[10px] text-zinc-200"
                            >
                              {t.priceCheck.openOnTrade2}
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <p className="text-zinc-500">{t.priceCheck.noListings}</p>
                    )
                  ) : (
                    <div className="overflow-y-auto border border-white/10">
                      <table className="w-full border-collapse text-left font-mono-num text-[11px]">
                        <thead className="bg-[#111315] text-[9px] text-zinc-500 uppercase">
                          <tr className="border-b border-white/10">
                            <th className="px-2.5 py-1.5">Price</th>
                            <th className="px-2.5 py-1.5">Item</th>
                            <th className="px-2.5 py-1.5">iLvl</th>
                            <th className="px-2.5 py-1.5">Account</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.05]">
                          {(tradeAnalytics?.enrichedListings || tradeResult.listings).map((l) => (
                            <tr
                              key={l.id}
                              className={
                                l.suspectedFixer
                                  ? 'bg-rose-950/20 opacity-65'
                                  : 'hover:bg-white/[0.03]'
                              }
                            >
                              <td className="px-2.5 py-1.5 font-bold text-[#e6e8ea]">
                                <span className="inline-flex items-center gap-1">
                                  {l.isInstantBuyout && (
                                    <Zap className="h-3 w-3 text-[#4ea87b]" />
                                  )}
                                  {l.amount} {l.currency}
                                </span>
                                {l.suspectedFixer && (
                                  <span className="ml-1.5 bg-rose-950 px-1 text-[8.5px] text-rose-300">
                                    FIXER?
                                  </span>
                                )}
                              </td>
                              <td className="px-2.5 py-1.5 font-sans text-zinc-200">
                                {l.itemName}
                                {l.corrupted && (
                                  <span className="ml-1.5 text-[9px] text-rose-400 uppercase">
                                    CORR
                                  </span>
                                )}
                              </td>
                              <td className="px-2.5 py-1.5 text-zinc-400">{l.itemLevel ?? '—'}</td>
                              <td className="px-2.5 py-1.5 text-zinc-400">
                                <div className="flex items-center justify-between gap-2">
                                  <span>
                                    {l.account}{' '}
                                    {l.indexedAt && (
                                      <span className="text-[9px] text-zinc-600">
                                        · {formatRelativeTime(l.indexedAt, locale)}
                                      </span>
                                    )}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void copyClipboardText(l.whisper || `@${l.account} `);
                                      setCopiedPlayer(l.id);
                                      setTimeout(() => setCopiedPlayer(null), 1200);
                                    }}
                                    title="Copy Trade2 whisper"
                                    className="border border-white/10 px-1.5 py-0.5 text-[9px] text-zinc-300 hover:border-[#c94a38] hover:text-[#e6e8ea]"
                                  >
                                    {copiedPlayer === l.id ? '✓' : 'Whisper'}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {!parsedItem && !tradeResult && !tradeError && (
                <div className="flex flex-1 items-center justify-center text-center text-zinc-500">
                  {locale === 'fr' ? (
                    <>
                      Survole un objet dans PoE2 et appuie sur{' '}
                      <b className="mx-1 text-[#e6e8ea]">Ctrl+E</b> pour ouvrir le popup au curseur
                      (estimation Alva + Trade2{' '}
                      {statsCount ? `${statsCount.toLocaleString('fr-FR')} stats` : 'EN+FR'}).
                    </>
                  ) : (
                    <>
                      Hover any item in PoE2 and press{' '}
                      <b className="mx-1 text-[#e6e8ea]">Ctrl+E</b> for the compact floating cursor
                      popup (instant Alva +{' '}
                      {statsCount ? `${statsCount.toLocaleString('en-US')}-stat ` : ''}Trade2
                      valuation).
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CLIENT.TXT LIVE SESSION TRACKER (Unified Modern Obsidian Component) */}
      {subTab === 'session' && (
        <div className="min-h-0 flex-1 overflow-hidden rounded-[2px] border border-[#2a2f35]">
          <SessionTrackerView
            clientLogPath={clientLogPath}
            locale={locale}
            hudEnabled={hudEnabled}
            onToggleHud={onToggleHud}
            onOpenSettings={onOpenSettings}
          />
        </div>
      )}
    </div>
  );
};
