import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ALVA_LEAGUES,
  analyzeTrade2Listings,
  buildAdvancedTrade2Payload,
  buildItemResearchLinks,
  buildTrade2StatIndex,
  buildTradeWhisperReplies,
  computeSmartMinRoll,
  evaluateWaystoneItem,
  getDictionary,
  getLocalizedItemName,
  matchAlvaPriceCheck,
  matchItemModsToTrade2Stats,
  parseClientLogLines,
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
  Check,
  Clipboard,
  Clock,
  Copy,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Skull,
  Sparkles,
  Swords,
  Zap,
} from 'lucide-react';
import {
  copyClipboardText,
  fetchDualTrade2Stats,
  openPoeUrl,
  queryTrade2PriceCheck,
  readClientLogTail,
  readClipboardText,
  subscribeTauriEvent,
  triggerQuickPriceCheck,
} from '../../lib/bridge';
import { loadWaystoneProfile } from '../tools/ToolsRegexView';
import { formatNumber, formatPrice, formatRelativeTime } from '../../lib/format';

interface PriceCheckViewProps {
  league: AlvaLeague;
  onLeagueChange: (league: AlvaLeague) => void;
  alvaOverview: AlvaOverviewPayload | null;
  clientLogPath: string;
  incomingClipboard?: { text: string; nonce: number } | null;
  locale: Locale;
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

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}h ${m % 60}m`;
  }
  return `${m}m ${String(rem).padStart(2, '0')}s`;
}

function rarityBorderClass(rarity: string): string {
  switch (rarity) {
    case 'Unique':
      return 'border-[#af6025] text-[#d98544]';
    case 'Rare':
      return 'border-[#c8a258] text-[#f2dfb3]';
    case 'Magic':
      return 'border-[#5a7ec8] text-[#93c5fd]';
    case 'Currency':
      return 'border-[#c8a258]/70 text-[#e4c580]';
    case 'Gem':
      return 'border-[#2ea39c] text-[#5eead4]';
    default:
      return 'border-white/20 text-stone-200';
  }
}

export const PriceCheckView: React.FC<PriceCheckViewProps> = ({
  league,
  onLeagueChange,
  alvaOverview,
  clientLogPath,
  incomingClipboard,
  locale,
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
  const [includeDps, setIncludeDps] = useState(true);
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

  useEffect(() => {
    void fetchDualTrade2Stats(false)
      .then((entries) => {
        if (entries.length > 0) {
          setStatsCount(entries.length);
          setStatIndex(buildTrade2StatIndex(entries));
        }
      })
      .catch(() => {});
  }, []);

  // Client.txt Session state
  const [logFound, setLogFound] = useState(false);
  const [logPathUsed, setLogPathUsed] = useState('');
  const [logTailText, setLogTailText] = useState('');
  const [logLoading, setLogLoading] = useState(false);
  const [autoTail, setAutoTail] = useState(true);
  const [nowMs, setNowMs] = useState(Date.now());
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
      return;
    }
    setExactRollMode(false);
    setUseBaseType(parsedItem.rarity === 'Unique' || parsedItem.rarity === 'Normal');
    setModFilters(matchItemModsToTrade2Stats(parsedItem, statIndex));
  }, [parsedItem]);

  useEffect(() => {
    if (!parsedItem || !statIndex) return;
    setModFilters((prev) => {
      if (prev.length > 0 && prev.some((m) => m.statId !== null)) return prev;
      return matchItemModsToTrade2Stats(parsedItem, statIndex);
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
    const reqToken = `main-${Date.now()}`;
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

  const refreshClientLog = useCallback(async () => {
    setLogLoading(true);
    try {
      const res = await readClientLogTail(clientLogPath);
      setLogFound(res.found);
      setLogPathUsed(res.path);
      setLogTailText(res.tailText);
      setNowMs(Date.now());
    } catch {
      setLogFound(false);
    } finally {
      setLogLoading(false);
    }
  }, [clientLogPath]);

  useEffect(() => {
    void refreshClientLog();
  }, [refreshClientLog]);

  useEffect(() => {
    if (!autoTail || subTab !== 'session') return;
    const id = window.setInterval(() => {
      void refreshClientLog();
    }, 3000);
    return () => window.clearInterval(id);
  }, [autoTail, subTab, refreshClientLog]);

  const session = useMemo(
    () => parseClientLogLines(logTailText, nowMs),
    [logTailText, nowMs]
  );

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-[#0b0c10] p-3.5 text-xs">
      {/* Floating Rounded Header Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.06] bg-[#11131a] px-3.5 py-2">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-xs font-bold tracking-[0.1em] text-[#f2dfb3] uppercase">
            {t.priceCheck.title}
          </h1>
          <div className="flex items-center gap-0.5 rounded-xl border border-white/[0.06] bg-[#0b0d13] p-0.5">
            <button
              type="button"
              onClick={() => setSubTab('price')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[10.5px] font-medium transition-all ${
                subTab === 'price'
                  ? 'bg-[#c8a258]/20 text-[#f6e6be] ring-1 ring-[#c8a258]/35'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              <Swords className="h-3 w-3" />
              {t.priceCheck.tabPrice}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('session')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[10.5px] font-medium transition-all ${
                subTab === 'session'
                  ? 'bg-[#c8a258]/20 text-[#f6e6be] ring-1 ring-[#c8a258]/35'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              <Activity className="h-3 w-3" />
              {t.priceCheck.tabSession}
              {logFound && <span className="h-1.5 w-1.5 rounded-full bg-[#3db885]" />}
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

          {subTab === 'price' ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void triggerQuickPriceCheck(rawClip.trim() || SAMPLE_RARE_WEAPON)
                }
                className="nx-btn flex h-7.5 items-center gap-1.5 px-2.5 font-mono-num text-[10px] font-medium text-[#f2dfb3]"
              >
                <Zap className="h-3 w-3 text-[#e4c580]" />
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
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAutoTail((v) => !v)}
                className={`flex h-7.5 items-center gap-1.5 rounded-lg border px-2.5 font-mono-num text-[10px] uppercase ${
                  autoTail
                    ? 'border-[#3db885]/45 bg-[#3db885]/15 text-emerald-200'
                    : 'border-white/10 text-stone-400'
                }`}
              >
                <Clock className="h-3 w-3" />
                {t.priceCheck.sessionAutoRefresh}
              </button>
              <button
                type="button"
                onClick={() => void refreshClientLog()}
                className="nx-btn flex h-7.5 items-center gap-1.5 px-2.5 text-[10px] text-stone-300 uppercase"
              >
                <RefreshCw className={`h-3 w-3 ${logLoading ? 'animate-spin' : ''}`} />
                {t.app.refresh}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* TAB 1: ITEM PRICE CHECK */}
      {subTab === 'price' && (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 overflow-y-auto lg:grid-cols-12">
          {/* Left Column (5/12): Floating Rounded Item Input & Card */}
          <div className="flex flex-col space-y-3 rounded-2xl border border-white/[0.06] bg-[#11131a] p-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-num text-[10px] font-semibold tracking-wider text-[#c8a258] uppercase">
                Clipboard Input (Ctrl+C in PoE2)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setRawClip(SAMPLE_DIVINE);
                    setTradeResult(null);
                  }}
                  className="border border-white/10 px-2 py-0.5 font-mono-num text-[9px] text-stone-400 hover:border-[#c8a258]/50 hover:text-[#e4c580]"
                >
                  {t.priceCheck.loadSampleCurrency}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRawClip(SAMPLE_RARE_WEAPON);
                    setTradeResult(null);
                  }}
                  className="border border-white/10 px-2 py-0.5 font-mono-num text-[9px] text-stone-400 hover:border-[#c8a258]/50 hover:text-[#e4c580]"
                >
                  {t.priceCheck.loadSampleRare}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRawClip(SAMPLE_WAYSTONE);
                    setTradeResult(null);
                  }}
                  className="border border-white/10 px-2 py-0.5 font-mono-num text-[9px] text-stone-400 hover:border-rose-400/50 hover:text-rose-200"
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
              className="nx-input w-full bg-[#050507] p-2.5 font-mono-num text-[11px] leading-relaxed text-stone-200 placeholder:text-stone-600"
            />

            {/* Parsed PoE2 Item Tooltip Card */}
            {parsedItem && (
              <div
                className={`rounded-xl border bg-[#0b0d13] p-3.5 shadow-lg ${rarityBorderClass(parsedItem.rarity)}`}
              >
                <div className="border-b border-white/10 pb-2 text-center">
                  <div className="font-mono-num text-[9px] tracking-widest text-stone-500 uppercase">
                    {parsedItem.itemClass} · {parsedItem.rarity}
                  </div>
                  <div className="mt-0.5 font-display text-sm font-bold">{parsedItem.name}</div>
                  {parsedItem.baseType && parsedItem.baseType !== parsedItem.name && (
                    <div className="text-xs text-stone-300">{parsedItem.baseType}</div>
                  )}
                  {researchLinks && (
                    <div className="mt-2 flex items-center justify-center gap-1.5 font-mono-num text-[9.5px]">
                      <button
                        type="button"
                        onClick={() => void openPoeUrl(researchLinks.poe2dbUrl)}
                        className="border border-white/12 px-2 py-0.5 text-stone-300 hover:border-[#c8a258] hover:text-[#e4c580]"
                      >
                        PoE2DB ↗
                      </button>
                      <button
                        type="button"
                        onClick={() => void openPoeUrl(researchLinks.wikiUrl)}
                        className="border border-white/12 px-2 py-0.5 text-stone-300 hover:border-[#c8a258] hover:text-[#e4c580]"
                      >
                        PoE2Wiki ↗
                      </button>
                      <button
                        type="button"
                        onClick={() => void openPoeUrl(researchLinks.craftOfExileUrl)}
                        className="border border-white/12 px-2 py-0.5 text-stone-300 hover:border-[#c8a258] hover:text-[#e4c580]"
                      >
                        Craft of Exile ↗
                      </button>
                    </div>
                  )}
                </div>

                {/* Affix & Crafting Potential Strip (Ctrl+Alt+C) */}
                {parsedItem.affixSummary?.hasAdvancedData && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono-num text-[9.5px]">
                    <span className="border border-white/12 bg-black/40 px-2 py-0.5 text-stone-300">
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
                      <span className="border border-[#c8a258]/60 bg-[#c8a258]/20 px-2 py-0.5 font-bold text-[#f2dfb3]">
                        {parsedItem.affixSummary.t1Count}× T1
                      </span>
                    )}
                  </div>
                )}

                {/* Numeric Stat Chips */}
                <div className="mt-2.5 flex flex-wrap gap-1.5 font-mono-num text-[10px]">
                  {parsedItem.stackSize && (
                    <span className="border border-[#c8a258]/40 bg-[#c8a258]/10 px-2 py-0.5 text-[#f2dfb3]">
                      Stack: {parsedItem.stackSize.current}/{parsedItem.stackSize.max}
                    </span>
                  )}
                  {parsedItem.itemLevel !== undefined && (
                    <span className="border border-white/10 bg-white/[0.03] px-2 py-0.5 text-stone-300">
                      iLvl {parsedItem.itemLevel}
                    </span>
                  )}
                  {parsedItem.areaLevel !== undefined && (
                    <span className="border border-[#c8a258]/40 bg-[#c8a258]/10 px-2 py-0.5 text-[#f2dfb3]">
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
                    <span className="border border-white/10 bg-white/[0.03] px-2 py-0.5 text-stone-300">
                      {parsedItem.sockets} Sockets
                    </span>
                  )}
                  {parsedItem.offense.totalDps !== undefined && (
                    <span className="border border-amber-500/40 bg-amber-950/30 px-2 py-0.5 text-amber-200">
                      DPS {parsedItem.offense.totalDps}
                      {parsedItem.offense.physicalDps
                        ? ` (pDPS ${parsedItem.offense.physicalDps})`
                        : ''}
                    </span>
                  )}
                  {parsedItem.defenses.armour !== undefined && (
                    <span className="border border-white/10 px-2 py-0.5 text-stone-200">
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
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 font-mono-num text-[9px] text-stone-400 uppercase">
                      <span>
                        {locale === 'fr' ? 'Sous-stats à inclure' : 'Sub-Stats to Include'} (
                        <b className="text-[#e4c580]">
                          {modFilters.filter((m) => m.enabled && m.statId).length}
                        </b>
                        /{modFilters.filter((m) => m.statId).length} · {statsCount || '...'} EN+FR)
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setExactRollMode(false);
                            setModFilters(matchItemModsToTrade2Stats(parsedItem, statIndex));
                          }}
                          className="border border-white/12 px-1.5 py-0.5 text-[8.5px] text-stone-300 hover:border-[#c8a258] hover:text-[#e4c580]"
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
                          className="border border-white/12 px-1.5 py-0.5 text-[8.5px] text-stone-300 hover:border-[#c8a258] hover:text-[#e4c580]"
                        >
                          {locale === 'fr' ? 'Tout' : 'All'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setModFilters((prev) => prev.map((m) => ({ ...m, enabled: false })))
                          }
                          className="border border-white/12 px-1.5 py-0.5 text-[8.5px] text-stone-300 hover:border-rose-400/60 hover:text-rose-200"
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
                              ? 'border-[#c8a258] bg-[#c8a258]/20 text-[#f2dfb3]'
                              : 'border-white/12 text-stone-400 hover:text-stone-200'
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
                            ? 'border-[#c8a258]/55 bg-[#c8a258]/[0.11]'
                            : 'border-white/[0.06] bg-white/[0.015] hover:border-white/15'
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
                          className="h-3 w-3 shrink-0 accent-[#c8a258] disabled:opacity-30"
                        />
                        {(m.generation === 'prefix' || m.generation === 'suffix' || m.tier) && (
                          <span
                            className={`shrink-0 border px-1 font-mono-num text-[8.5px] uppercase ${
                              m.tier === 1
                                ? 'border-[#c8a258]/70 bg-[#c8a258]/25 font-bold text-[#f2dfb3]'
                                : 'border-white/12 bg-white/[0.04] text-stone-400'
                            }`}
                          >
                            {m.generation === 'prefix' || m.generation === 'suffix'
                              ? `${m.generation === 'prefix' ? 'P' : 'S'}${m.tier ? `·T${m.tier}` : ''}`
                              : `T${m.tier}`}
                          </span>
                        )}
                        <span
                          className={`min-w-0 flex-1 ${
                            m.isPseudo
                              ? 'text-emerald-300'
                              : m.kind === 'implicit' || m.kind === 'enchant'
                                ? 'text-[#c8a258]'
                                : m.kind === 'rune'
                                  ? 'text-cyan-300'
                                  : m.statId
                                    ? 'text-[#93c5fd]'
                                    : 'text-stone-400'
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
                              className="nx-input h-5 w-12 px-1 text-right font-mono-num text-[10px] text-[#e4c580]"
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
                              className="nx-input h-5 w-11 px-1 text-right font-mono-num text-[10px] text-stone-300 placeholder:text-stone-600"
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
          <div className="flex flex-col space-y-4 rounded-2xl border border-white/[0.06] bg-[#11131a] p-4 lg:col-span-7">
            {/* Instant Waystone Hazard Radar */}
            {waystoneEval?.isWaystone && (
              <div
                className={`rounded-xl border p-4 font-mono-num ${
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
              <div className="border border-[#c8a258]/40 bg-[#12100b] p-4">
                <div className="flex items-center justify-between border-b border-[#c8a258]/20 pb-2">
                  <span className="flex items-center gap-1.5 font-mono-num text-[10px] font-semibold tracking-wider text-[#e4c580] uppercase">
                    <Sparkles className="h-3.5 w-3.5" />
                    {t.priceCheck.alvaMatchTitle}
                  </span>
                  <span className="font-mono-num text-[10px] text-stone-400">
                    {getLocalizedItemName(resolveCatalogItem(alvaMatch.item.itemId), locale)} ·{' '}
                    {alvaMatch.item.category}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 font-mono-num">
                  <div className="border border-white/10 bg-[#070708] p-2.5">
                    <div className="text-[9px] text-stone-500 uppercase">{t.priceCheck.unitPrice}</div>
                    <div className="mt-0.5 text-sm font-bold text-[#e4c580]">
                      {formatPrice(alvaMatch.item.priceInDivine)} Div
                    </div>
                    <div className="text-[10px] text-stone-400">
                      {formatPrice(alvaMatch.item.priceInExalted)} Ex ·{' '}
                      {formatPrice(alvaMatch.item.priceInChaos)} Ch
                    </div>
                  </div>
                  <div className="border border-[#c8a258]/30 bg-[#070708] p-2.5">
                    <div className="text-[9px] text-[#c8a258] uppercase">
                      {t.priceCheck.stackValue} (×{alvaMatch.stackCount})
                    </div>
                    <div className="mt-0.5 text-sm font-bold text-[#f2dfb3]">
                      {formatPrice(alvaMatch.stackValueDivine)} Div
                    </div>
                    <div className="text-[10px] text-stone-400">
                      {formatPrice(alvaMatch.stackValueExalted)} Ex
                    </div>
                  </div>
                  <div className="border border-white/10 bg-[#070708] p-2.5">
                    <div className="text-[9px] text-stone-500 uppercase">24h Volume</div>
                    <div className="mt-0.5 text-sm font-bold text-stone-200">
                      {formatNumber(alvaMatch.item.volume24hDivine)} Div
                    </div>
                    <div className="text-[10px] text-stone-500">
                      {alvaMatch.item.pairCount} pairs
                    </div>
                  </div>
                  <div className="border border-white/10 bg-[#070708] p-2.5">
                    <div className="text-[9px] text-stone-500 uppercase">24h Change</div>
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
                    <div className="text-[10px] text-stone-500">
                      Stock {formatNumber(alvaMatch.item.stockHigh)}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Official Trade2 Query Section */}
            <div className="flex min-h-0 flex-1 flex-col border border-white/10 bg-[#0a0a0c] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                <span className="font-mono-num text-[10px] font-semibold tracking-wider text-[#c8a258] uppercase">
                  {t.priceCheck.trade2Title} ({league})
                </span>
                <div className="flex items-center gap-2">
                  {tradeResult && tradeResult.elapsedMs !== undefined && !tradeLoading && (
                    <span
                      className={`border px-2 py-0.5 font-mono-num text-[9.5px] ${
                        tradeResult.cached
                          ? 'border-emerald-500/45 bg-emerald-950/40 text-emerald-300'
                          : 'border-white/10 bg-white/[0.03] text-stone-400'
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
                      className="flex h-6.5 items-center gap-1 border border-white/15 px-2.5 text-[10px] font-semibold text-stone-200 uppercase hover:border-[#c8a258] hover:text-[#e4c580]"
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
              <div className="mt-2.5 flex flex-wrap items-center gap-3 font-mono-num text-[10px] text-stone-400">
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
                        listingMode === m ? 'bg-[#c8a258]/20 text-[#f2dfb3]' : 'text-stone-500'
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
                    className="accent-[#c8a258]"
                  />
                  Exact Base
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeIlvl}
                    onChange={(e) => setIncludeIlvl(e.target.checked)}
                    className="accent-[#c8a258]"
                  />
                  {t.priceCheck.includeIlvl}
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeDps}
                    onChange={(e) => setIncludeDps(e.target.checked)}
                    className="accent-[#c8a258]"
                  />
                  {t.priceCheck.includeDps}
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeDef}
                    onChange={(e) => setIncludeDef(e.target.checked)}
                    className="accent-[#c8a258]"
                  />
                  {t.priceCheck.includeDef}
                </label>
              </div>

              {tradeAnalytics && (
                <div className="mt-3 flex items-center justify-between gap-3 border border-[#c8a258]/30 bg-[#12100a] px-3 py-2 font-mono-num">
                  <div>
                    <div className="text-[9px] text-stone-500 uppercase">
                      Fair Price (Alva-Normalized Median)
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-base font-bold text-[#e4c580]">
                        {tradeAnalytics.medianVal}{' '}
                        {tradeAnalytics.displayCurrency === 'divine' ? 'Div' : 'Ex'}
                      </span>
                      <span className="text-[10px] text-stone-400">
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
                            className="w-4 bg-[#c8a258]/70"
                          />
                          <span className="text-[8px] text-stone-500">{b.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {tradeLoading && (
                <div className="mt-3 flex items-center justify-between border border-[#c8a258]/30 bg-[#12100a] px-3 py-2 font-mono-num text-[10.5px] text-[#e4c580]">
                  <span className="flex items-center gap-2">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    {tradeProgress
                      ? `${tradeProgress.total} matches (${(tradeProgress.searchMs / 1000).toFixed(1)}s) · fetching top 10 listings...`
                      : 'Querying GGG Trade2 (HTTP/2)...'}
                  </span>
                </div>
              )}

              {tradeResult?.fallbackNote && !tradeLoading && (
                <div className="mt-2 border-l-2 border-l-amber-500 bg-amber-950/20 px-3 py-1.5 font-mono-num text-[10px] text-amber-300">
                  {tradeResult.fallbackNote}
                </div>
              )}

              {tradeError && (
                <div className="mt-3 border-l-2 border-l-rose-500 bg-rose-950/25 px-3 py-2 font-mono-num text-[11px] text-rose-200">
                  {tradeError}
                </div>
              )}

              {tradeResult && (
                <div className="mt-3 flex min-h-0 flex-1 flex-col">
                  <div className="mb-2 font-mono-num text-[10px] text-stone-400">
                    Total matches: <b className="text-[#e4c580]">{tradeResult.total}</b> · Showing top{' '}
                    {tradeResult.listings.length}
                  </div>
                  {tradeResult.listings.length === 0 ? (
                    <p className="text-stone-500">{t.priceCheck.noListings}</p>
                  ) : (
                    <div className="overflow-y-auto border border-white/10">
                      <table className="w-full border-collapse text-left font-mono-num text-[11px]">
                        <thead className="bg-[#070708] text-[9px] text-stone-500 uppercase">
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
                              <td className="px-2.5 py-1.5 font-bold text-[#e4c580]">
                                <span className="inline-flex items-center gap-1">
                                  {l.isInstantBuyout && (
                                    <Zap className="h-3 w-3 text-[#3db885]" />
                                  )}
                                  {l.amount} {l.currency}
                                </span>
                                {l.suspectedFixer && (
                                  <span className="ml-1.5 bg-rose-950 px-1 text-[8.5px] text-rose-300">
                                    FIXER?
                                  </span>
                                )}
                              </td>
                              <td className="px-2.5 py-1.5 font-sans text-stone-200">
                                {l.itemName}
                                {l.corrupted && (
                                  <span className="ml-1.5 text-[9px] text-rose-400 uppercase">
                                    CORR
                                  </span>
                                )}
                              </td>
                              <td className="px-2.5 py-1.5 text-stone-400">{l.itemLevel ?? '—'}</td>
                              <td className="px-2.5 py-1.5 text-stone-400">
                                <div className="flex items-center justify-between gap-2">
                                  <span>
                                    {l.account}{' '}
                                    {l.indexedAt && (
                                      <span className="text-[9px] text-stone-600">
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
                                    className="border border-white/10 px-1.5 py-0.5 text-[9px] text-stone-300 hover:border-[#c8a258] hover:text-[#e4c580]"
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
                <div className="flex flex-1 items-center justify-center text-center text-stone-500">
                  Hover any item in PoE2 and press{' '}
                  <b className="mx-1 text-[#e4c580]">Ctrl+E</b> for the compact floating cursor
                  popup (instant Alva + 9,447-stat Trade2 valuation).
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CLIENT.TXT LIVE SESSION TRACKER */}
      {subTab === 'session' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {!logFound ? (
            <div className="m-6 border border-[#c8a258]/35 bg-[#12100a] p-5 text-stone-300">
              <p className="font-semibold text-[#f2dfb3]">{t.priceCheck.sessionNotFound}</p>
              <p className="mt-1 font-mono-num text-[11px] text-stone-500">
                Checked Steam libraries & Grinding Gear Games default install paths (read-only).
              </p>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              {/* KPI Strip */}
              <div className="grid grid-cols-2 divide-x divide-y divide-white/[0.08] border-b border-white/[0.08] bg-[#0a0a0c] font-mono-num sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
                <div className="p-3">
                  <div className="text-[9px] text-stone-500 uppercase">
                    {t.priceCheck.sessionActiveZone}
                  </div>
                  <div className="mt-0.5 truncate font-sans text-xs font-bold text-[#f2dfb3]">
                    {session.currentZone || '—'}
                  </div>
                  <div className="text-[10px] text-[#c8a258]">
                    {session.currentZoneLevel ? `Area Lv ${session.currentZoneLevel} · ` : ''}
                    {session.recentZones[0] ? formatDuration(session.recentZones[0].durationSec) : '—'}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[9px] text-stone-500 uppercase">
                    {t.priceCheck.sessionMapsRun}
                  </div>
                  <div className="mt-0.5 text-base font-bold text-stone-100">
                    {session.totalMapsRun}
                  </div>
                  <div className="text-[10px] text-stone-500">{session.linesParsed} log lines</div>
                </div>
                <div className="p-3">
                  <div className="text-[9px] text-stone-500 uppercase">
                    {t.priceCheck.sessionAvgMap}
                  </div>
                  <div className="mt-0.5 text-base font-bold text-emerald-300">
                    {formatDuration(session.avgMapDurationSec)}
                  </div>
                  <div className="text-[10px] text-stone-500">completed maps</div>
                </div>
                <div className="p-3">
                  <div className="text-[9px] text-stone-500 uppercase">
                    {t.priceCheck.sessionMapsHr}
                  </div>
                  <div className="mt-0.5 text-base font-bold text-[#e4c580]">
                    {session.mapsPerHour.toFixed(1)}
                  </div>
                  <div className="text-[10px] text-stone-500">pace</div>
                </div>
                <div className="p-3">
                  <div className="text-[9px] text-stone-500 uppercase">
                    {t.priceCheck.sessionHideout}
                  </div>
                  <div className="mt-0.5 text-base font-bold text-sky-300">
                    {session.hideoutRatioPct}%
                  </div>
                  <div className="text-[10px] text-stone-500">downtime</div>
                </div>
                <div className="p-3">
                  <div className="text-[9px] text-stone-500 uppercase">
                    {t.priceCheck.sessionDeaths}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-base font-bold text-rose-400">
                    <Skull className="h-4 w-4" />
                    {session.deathsCount}
                    <span className="text-xs text-emerald-300">+{session.levelUpsCount} Lv</span>
                  </div>
                  <div className="truncate text-[9px] text-stone-600" title={logPathUsed}>
                    {logPathUsed.split(/[/\\]/).slice(-2).join('/')}
                  </div>
                </div>
              </div>

              {/* 3-Column Operational Feed */}
              <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-white/[0.08] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
                {/* Recent Zones */}
                <div className="flex flex-col lg:col-span-5">
                  <div className="border-b border-white/[0.08] bg-[#09090b] px-3 py-2 font-mono-num text-[10px] font-semibold tracking-wider text-[#c8a258] uppercase">
                    {t.priceCheck.sessionRecentZones} ({session.recentZones.length})
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-white/[0.05] font-mono-num text-[11px]">
                    {session.recentZones.map((z) => (
                      <div key={z.id} className="flex items-center justify-between px-3 py-1.5">
                        <div className="min-w-0">
                          <span
                            className={`font-sans font-medium ${
                              z.isHideoutOrTown ? 'text-stone-400' : 'text-stone-100'
                            }`}
                          >
                            {z.zoneName}
                          </span>
                          {z.areaLevel && (
                            <span className="ml-2 text-[10px] text-[#c8a258]">Lv {z.areaLevel}</span>
                          )}
                          {z.loadTimeSec !== undefined && (
                            <span className="ml-2 text-[9px] text-stone-600">
                              load {z.loadTimeSec.toFixed(1)}s
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 text-stone-300">{formatDuration(z.durationSec)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Whispers */}
                <div className="flex flex-col lg:col-span-4">
                  <div className="flex items-center gap-1.5 border-b border-white/[0.08] bg-[#09090b] px-3 py-2 font-mono-num text-[10px] font-semibold tracking-wider text-[#c8a258] uppercase">
                    <MessageSquare className="h-3 w-3" />
                    {t.priceCheck.sessionWhispers} ({session.whispers.length})
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-white/[0.05]">
                    {session.whispers.length === 0 ? (
                      <p className="p-3 text-stone-500">No whispers in the recent log tail.</p>
                    ) : (
                      session.whispers.map((w) => (
                        <div key={w.id} className="px-3 py-2">
                          <div className="flex items-center justify-between gap-2 font-mono-num text-[10px]">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={
                                  w.direction === 'in' ? 'text-fuchsia-300' : 'text-sky-300'
                                }
                              >
                                {w.direction === 'in' ? 'FROM' : 'TO'} {w.player}
                              </span>
                              {w.isTrade && (
                                <span className="bg-[#c8a258]/20 px-1 text-[9px] text-[#e4c580]">
                                  TRADE
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                void copyClipboardText(`@${w.player} `);
                                setCopiedPlayer(w.id);
                                setTimeout(() => setCopiedPlayer(null), 1200);
                              }}
                              className="flex items-center gap-1 text-stone-500 hover:text-[#e4c580]"
                            >
                              {copiedPlayer === w.id ? (
                                <Check className="h-3 w-3 text-[#3db885]" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </button>
                          </div>
                          {(w.tradeItem || w.tradePrice) && (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono-num text-[9.5px]">
                              {w.tradeItem && (
                                <span className="border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-stone-200">
                                  {w.tradeItem}
                                </span>
                              )}
                              {w.tradePrice && (
                                <span className="border border-[#c8a258]/40 bg-[#c8a258]/15 px-1.5 py-0.5 font-bold text-[#e4c580]">
                                  {w.tradePrice}
                                </span>
                              )}
                            </div>
                          )}
                          <p className="mt-0.5 text-[11px] text-stone-300">{w.message}</p>
                          {w.direction === 'in' && (
                            <div className="mt-1.5 flex flex-wrap gap-1 font-mono-num text-[9px]">
                              {buildTradeWhisperReplies(w.player).map((rep) => {
                                const rk = `${w.id}:${rep.id}`;
                                return (
                                  <button
                                    key={rep.id}
                                    type="button"
                                    onClick={() => {
                                      void copyClipboardText(rep.command);
                                      setCopiedPlayer(rk);
                                      setTimeout(() => setCopiedPlayer(null), 1200);
                                    }}
                                    title={rep.command}
                                    className={`border px-1.5 py-0.5 uppercase transition-colors ${
                                      copiedPlayer === rk
                                        ? 'border-emerald-500/60 bg-emerald-950/50 text-emerald-300'
                                        : 'border-white/10 bg-white/[0.02] text-stone-400 hover:border-[#c8a258]/60 hover:text-[#e4c580]'
                                    }`}
                                  >
                                    {copiedPlayer === rk
                                      ? '✓'
                                      : locale === 'fr'
                                        ? rep.labelFr
                                        : rep.labelEn}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Milestones */}
                <div className="flex flex-col lg:col-span-3">
                  <div className="border-b border-white/[0.08] bg-[#09090b] px-3 py-2 font-mono-num text-[10px] font-semibold tracking-wider text-[#c8a258] uppercase">
                    {t.priceCheck.sessionMilestones} ({session.milestones.length})
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-white/[0.05] font-mono-num text-[11px]">
                    {session.milestones.map((ms) => (
                      <div key={ms.id} className="px-3 py-1.5">
                        <span
                          className={
                            ms.kind === 'death' ? 'text-rose-400' : 'text-emerald-300'
                          }
                        >
                          {ms.character}
                        </span>
                        <span className="ml-1.5 text-stone-400">{ms.detail}</span>
                        <div className="text-[9px] text-stone-600">
                          {new Date(ms.timestamp).toLocaleTimeString()}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
