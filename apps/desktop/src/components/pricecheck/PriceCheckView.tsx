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
  type OAuthStatus,
  type Trade2ListingMode,
  type Trade2PriceCheckResult,
  type Trade2SearchProgressEvent,
  type Trade2StatIndex,
} from '@poe2-nexus/shared';
import {
  Activity,
  AlertTriangle,
  Clipboard,
  Clock,
  Coins,
  ExternalLink,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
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
import { LS_WAYSTONE_PROFILE, loadWaystoneProfile } from '../../lib/waystoneProfile';
import { formatNumber, formatPrice, formatRelativeTime } from '../../lib/format';

interface PriceCheckViewProps {
  league: AlvaLeague;
  onLeagueChange: (league: AlvaLeague) => void;
  alvaOverview: AlvaOverviewPayload | null;
  clientLogPath: string;
  incomingClipboard?: { text: string; nonce: number } | null;
  locale: Locale;
  hudEnabled?: boolean;
  oauthStatus?: OAuthStatus;
  onToggleHud?: () => void;
  onOpenSettings?: () => void;
  onOpenAccount?: () => void;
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
      return 'border-[#af6025]/55 text-[#e89452]';
    case 'Rare':
      return 'border-[#c99c5e]/45 text-[#eed49f]';
    case 'Magic':
      return 'border-[#6b9bc3]/45 text-[#9ac3e8]';
    case 'Currency':
      return 'border-[#c99c5e]/45 text-[#e9cf96]';
    case 'Gem':
      return 'border-[#3aa39a]/45 text-[#6fd4c9]';
    default:
      return 'border-[rgba(245,240,230,0.12)] text-[#ece9e2]';
  }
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

export const PriceCheckView: React.FC<PriceCheckViewProps> = ({
  league,
  onLeagueChange,
  alvaOverview,
  clientLogPath,
  incomingClipboard,
  locale,
  hudEnabled,
  oauthStatus,
  onToggleHud,
  onOpenSettings,
  onOpenAccount,
}) => {
  const t = getDictionary(locale);
  const isFr = locale === 'fr';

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
  const activeReqTokenRef = useRef('');
  const mountedRef = useRef(true);
  const copiedTimerRef = useRef<number | null>(null);

  const [wsProfileTick, setWsProfileTick] = useState(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let unsub: (() => void) | null = null;
    void subscribeTauriEvent<Trade2SearchProgressEvent>('nexus://trade2-search-progress', (ev) => {
      if (ev?.reqId && ev.reqId === activeReqTokenRef.current) {
        setTradeProgress(ev);
      }
    })
      .then((fn) => {
        if (disposed) fn();
        else unsub = fn;
      })
      .catch(() => {});
    const onWsChange = (e: Event) => {
      if (e instanceof StorageEvent && e.key !== null && e.key !== LS_WAYSTONE_PROFILE) return;
      setWsProfileTick((v) => v + 1);
    };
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
      const key = Array.from(new Set(['en', 'fr', ...list]))
        .sort()
        .join(',');
      if (key === statLocaleKeyRef.current) return;
      const seq = ++statLoadSeqRef.current;
      void fetchDualTrade2Stats(false, list)
        .then((entries) => {
          if (active && seq === statLoadSeqRef.current && entries.length > 0) {
            statLocaleKeyRef.current = key;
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
    })
      .then((fn) => {
        if (active) unsubSettings = fn;
        else fn();
      })
      .catch(() => {});

    return () => {
      active = false;
      unsubSettings?.();
    };
  }, []);

  const [copiedPlayer, setCopiedPlayer] = useState<string | null>(null);

  // Respond to global hotkey clipboard push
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
    setUseBaseType(
      parsedItem.rarity === 'Unique' ||
        parsedItem.rarity === 'Normal' ||
        parsedItem.rarity === 'Gem' ||
        parsedItem.rarity === 'Currency'
    );
    setIncludeIlvl(Boolean(parsedItem.itemLevel && parsedItem.itemLevel >= 81));
    setIncludeDef(
      Boolean(
        (parsedItem.defenses.energyShield ?? 0) > 120 ||
          (parsedItem.defenses.evasion ?? 0) > 350 ||
          (parsedItem.defenses.armour ?? 0) > 350
      )
    );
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
      if (!mountedRef.current || reqToken !== activeReqTokenRef.current || res.superseded) return;
      setTradeResult(res);
      setTradeProgress(null);
    } catch (err) {
      if (mountedRef.current && reqToken === activeReqTokenRef.current) setTradeError(String(err));
    } finally {
      if (mountedRef.current && reqToken === activeReqTokenRef.current) setTradeLoading(false);
    }
  };

  const isRateLimitError = Boolean(tradeError && /429|rate.?limit|cooldown|limite/i.test(tradeError));
  const isGatewayError = Boolean(
    tradeError && /HTTP 50[0234]|HTTP 52[0-6]|overloaded|Bad Gateway/i.test(tradeError)
  );

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-[#111110] p-4 text-xs text-[#ece9e2]">
      {/* Header Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-[14px] font-semibold text-[#ece9e2]">
            {t.priceCheck.title}
          </h1>
          <div className="nx-segment">
            <button
              type="button"
              onClick={() => setSubTab('price')}
              className={`nx-segment-btn ${subTab === 'price' ? 'nx-segment-btn-active' : ''}`}
            >
              <Swords className="h-3.5 w-3.5" />
              {t.priceCheck.tabPrice}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('session')}
              className={`nx-segment-btn ${subTab === 'session' ? 'nx-segment-btn-active' : ''}`}
            >
              <Activity className="h-3.5 w-3.5" />
              {t.priceCheck.tabSession}
              <span className="h-1.5 w-1.5 rounded-full bg-[#4eae80]" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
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

          {subTab === 'price' && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void triggerQuickPriceCheck(rawClip.trim() || SAMPLE_RARE_WEAPON).catch(() => {})
                }
                className="nx-btn flex h-8 items-center gap-1.5 px-2.5 text-[11.5px]"
              >
                <Zap className="h-3.5 w-3.5 text-[#c99c5e]" />
                Popup (Ctrl+E)
              </button>
              <button
                type="button"
                onClick={() => void handleReadClipboard()}
                className="nx-btn-primary flex h-8 items-center gap-1.5 px-3 text-[11.5px]"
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
          {/* Left Column (5/12): Clipboard Input & Parsed Item */}
          <div className="flex flex-col space-y-3 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-4 lg:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[#b5b0a6]">
                {isFr ? 'Presse-papiers (Ctrl+C en jeu)' : 'Clipboard input (Ctrl+C in PoE2)'}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setRawClip(SAMPLE_DIVINE);
                    setTradeResult(null);
                  }}
                  className="rounded-md border border-[rgba(245,240,230,0.09)] px-2 py-0.5 text-[10.5px] text-[#938e85] transition-colors hover:border-[#c99c5e]/45 hover:text-[#ece9e2]"
                >
                  {t.priceCheck.loadSampleCurrency}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRawClip(SAMPLE_RARE_WEAPON);
                    setTradeResult(null);
                  }}
                  className="rounded-md border border-[rgba(245,240,230,0.09)] px-2 py-0.5 text-[10.5px] text-[#938e85] transition-colors hover:border-[#c99c5e]/45 hover:text-[#ece9e2]"
                >
                  {t.priceCheck.loadSampleRare}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRawClip(SAMPLE_WAYSTONE);
                    setTradeResult(null);
                  }}
                  className="rounded-md border border-[rgba(245,240,230,0.09)] px-2 py-0.5 text-[10.5px] text-[#938e85] transition-colors hover:border-[#d85c5c]/45 hover:text-[#f0a5a5]"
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
              rows={5}
              placeholder={t.priceCheck.pastePlaceholder}
              className="nx-input w-full p-2.5 font-mono-num text-[11px] leading-relaxed text-[#ece9e2] placeholder:text-[#747068]"
            />

            {/* Parsed Item Card */}
            {parsedItem && (
              <div
                className={`rounded-lg border bg-[#131311] p-3.5 ${rarityBorderClass(parsedItem.rarity)}`}
              >
                <div className="border-b border-[rgba(245,240,230,0.08)] pb-2.5 text-center">
                  <div className="text-[10.5px] text-[#938e85]">
                    {parsedItem.itemClass} · {parsedItem.rarity}
                  </div>
                  <div className="mt-0.5 font-display text-[15px] font-semibold">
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

                {/* Numeric Stat Chips */}
                <div className="mt-2.5 flex flex-wrap gap-1.5 font-mono-num text-[10.5px]">
                  {parsedItem.stackSize && (
                    <span className="rounded-md border border-[#c99c5e]/35 bg-[#c99c5e]/12 px-2 py-0.5 text-[#eed49f]">
                      Stack: {parsedItem.stackSize.current}/{parsedItem.stackSize.max}
                    </span>
                  )}
                  {parsedItem.itemLevel !== undefined && (
                    <span className="rounded-md border border-[rgba(245,240,230,0.09)] bg-[rgba(245,240,230,0.03)] px-2 py-0.5 text-[#b5b0a6]">
                      iLvl {parsedItem.itemLevel}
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
                  {parsedItem.quality !== undefined && (
                    <span className="rounded-md border border-[rgba(245,240,230,0.09)] bg-[rgba(245,240,230,0.03)] px-2 py-0.5 text-[#9bc4e6]">
                      Q+{parsedItem.quality}%
                    </span>
                  )}
                  {parsedItem.sockets !== undefined && (
                    <span className="rounded-md border border-[rgba(245,240,230,0.09)] bg-[rgba(245,240,230,0.03)] px-2 py-0.5 text-[#b5b0a6]">
                      {parsedItem.sockets} Sockets
                    </span>
                  )}
                  {getWeaponArchetype(parsedItem.tradeCategory) !== 'none' && (
                    <span
                      className={`rounded-md border px-2 py-0.5 capitalize ${
                        getWeaponArchetype(parsedItem.tradeCategory) === 'caster'
                          ? 'border-[#9b7bc4]/40 bg-[#9b7bc4]/12 text-[#c7b0e8]'
                          : 'border-[#d69a47]/40 bg-[#d69a47]/12 text-[#ecc280]'
                      }`}
                    >
                      {getWeaponArchetype(parsedItem.tradeCategory)}
                    </span>
                  )}
                  {parsedItem.offense.totalDps !== undefined && (
                    <span className="rounded-md border border-[#d69a47]/35 bg-[#d69a47]/12 px-2 py-0.5 text-[#ecc280]">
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
                    <span className="rounded-md border border-[rgba(245,240,230,0.09)] px-2 py-0.5 text-[#ece9e2]">
                      AR {parsedItem.defenses.armour}
                    </span>
                  )}
                  {parsedItem.defenses.evasion !== undefined && (
                    <span className="rounded-md border border-[rgba(245,240,230,0.09)] px-2 py-0.5 text-[#7fd1a8]">
                      EV {parsedItem.defenses.evasion}
                    </span>
                  )}
                  {parsedItem.defenses.energyShield !== undefined && (
                    <span className="rounded-md border border-[rgba(245,240,230,0.09)] px-2 py-0.5 text-[#9bc4e6]">
                      ES {parsedItem.defenses.energyShield}
                    </span>
                  )}
                  {parsedItem.corrupted && (
                    <span className="rounded-md border border-[#d85c5c]/45 bg-[#d85c5c]/15 px-2 py-0.5 font-semibold text-[#f0a5a5]">
                      Corrupted
                    </span>
                  )}
                </div>

                {/* Interactive Mod Checkboxes */}
                {modFilters.length > 0 && (
                  <div className="mt-3 space-y-1.5 border-t border-[rgba(245,240,230,0.08)] pt-2.5 text-[11.5px]">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-[#938e85]">
                      <span>
                        {isFr ? 'Sous-stats à inclure' : 'Sub-stats to include'} (
                        <b className="font-mono-num text-[#ece9e2]">
                          {modFilters.filter((m) => m.enabled && m.statId).length}
                        </b>
                        <span className="font-mono-num">
                          /{modFilters.filter((m) => m.statId).length} · {statsCount || '…'} EN+FR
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
                            setExactRollMode(false);
                            setModFilters(
                              matchItemModsToTrade2Stats(parsedItem, statIndex, {
                                dpsFilterActive: includeDps || includePdps || includeEdps,
                              })
                            );
                          }}
                          className="rounded border border-[rgba(245,240,230,0.1)] px-1.5 py-0.5 text-[#b5b0a6] hover:border-[#c99c5e]/50 hover:text-[#ece9e2]"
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
                          className="rounded border border-[rgba(245,240,230,0.1)] px-1.5 py-0.5 text-[#b5b0a6] hover:border-[#c99c5e]/50 hover:text-[#ece9e2]"
                        >
                          {isFr ? 'Tout' : 'All'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setModFilters((prev) => prev.map((m) => ({ ...m, enabled: false })))
                          }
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

                    {modFilters.map((m, idx) => (
                      <div
                        key={m.key}
                        onClick={() => {
                          if (!m.statId) return;
                          const next = [...modFilters];
                          next[idx] = { ...m, enabled: !m.enabled };
                          setModFilters(next);
                        }}
                        className={`flex items-center gap-1.5 rounded-md border px-2 py-1.5 transition-colors ${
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
                          }}
                          className="h-3.5 w-3.5 shrink-0 accent-[#c99c5e] disabled:opacity-30"
                        />
                        {(m.generation === 'prefix' || m.generation === 'suffix' || m.tier) && (
                          <span
                            className={`shrink-0 rounded border px-1 font-mono-num text-[9px] uppercase ${
                              m.tier === 1
                                ? 'border-[#c99c5e]/55 bg-[#c99c5e]/18 font-semibold text-[#eed49f]'
                                : 'border-[rgba(245,240,230,0.1)] bg-[rgba(245,240,230,0.04)] text-[#938e85]'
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
                              ? 'text-[#7fd1a8]'
                              : m.kind === 'implicit' || m.kind === 'enchant'
                                ? 'text-[#e5c799]'
                                : m.kind === 'rune'
                                  ? 'text-[#9bc4e6]'
                                  : m.statId
                                    ? 'text-[#ece9e2]'
                                    : 'text-[#938e85]'
                          }`}
                        >
                          {m.text}
                        </span>
                        {m.rollPerfectionPct !== undefined && (
                          <span className="shrink-0 font-mono-num text-[9.5px] text-[#7fd1a8]">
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
                                  ? isFr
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
                              className="nx-input h-5.5 w-12 px-1 text-right font-mono-num text-[10px] text-[#ece9e2]"
                            />
                            <input
                              type="number"
                              step="any"
                              value={m.max ?? ''}
                              placeholder="max"
                              title={
                                m.negated
                                  ? isFr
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
                              className="nx-input h-5.5 w-11 px-1 text-right font-mono-num text-[10px] text-[#b5b0a6] placeholder:text-[#747068]"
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

          {/* Right Column (7/12): Valuation & Live Trade2 Results */}
          <div className="flex flex-col space-y-3.5 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] p-4 lg:col-span-7">
            {/* Instant Waystone Hazard Radar */}
            {waystoneEval?.isWaystone && (
              <div
                className={`rounded-lg border p-3.5 ${
                  waystoneEval.verdict === 'rippy'
                    ? 'border-[#d85c5c]/40 bg-[#d85c5c]/10'
                    : waystoneEval.verdict === 'caution'
                      ? 'border-[#d69a47]/40 bg-[#d69a47]/10'
                      : 'border-[#4eae80]/35 bg-[#4eae80]/10'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`flex items-center gap-1.5 text-[12.5px] font-semibold ${
                      waystoneEval.verdict === 'rippy'
                        ? 'text-[#f0a5a5]'
                        : waystoneEval.verdict === 'caution'
                          ? 'text-[#ecc280]'
                          : 'text-[#7fd1a8]'
                    }`}
                  >
                    {waystoneEval.verdict === 'safe' ? (
                      <ShieldCheck className="h-4 w-4" />
                    ) : (
                      <ShieldAlert className="h-4 w-4" />
                    )}
                    Waystone Radar —{' '}
                    {waystoneEval.verdict === 'rippy'
                      ? isFr
                        ? `Dangereux (${waystoneEval.fatalHits.length} mortel)`
                        : `Rippy (${waystoneEval.fatalHits.length} fatal)`
                      : waystoneEval.verdict === 'caution'
                        ? isFr
                          ? `Prudence (${waystoneEval.safetyScore}/100)`
                          : `Caution (${waystoneEval.safetyScore}/100)`
                        : isFr
                          ? `Safe (${waystoneEval.safetyScore}/100)`
                          : `Safe to run (${waystoneEval.safetyScore}/100)`}
                  </span>
                  <div className="flex items-center gap-1.5 font-mono-num text-[10.5px]">
                    {waystoneEval.juice.waystoneDropPct !== undefined && (
                      <span className="rounded-md border border-[#4eae80]/35 bg-[#131311] px-2 py-0.5 text-[#7fd1a8]">
                        WS +{waystoneEval.juice.waystoneDropPct}%
                      </span>
                    )}
                    {waystoneEval.juice.itemRarityPct !== undefined && (
                      <span className="rounded-md border border-[#d69a47]/35 bg-[#131311] px-2 py-0.5 text-[#ecc280]">
                        Rarity +{waystoneEval.juice.itemRarityPct}%
                      </span>
                    )}
                    {waystoneEval.juice.packSizePct !== undefined && (
                      <span className="rounded-md border border-[#6b9bc3]/35 bg-[#131311] px-2 py-0.5 text-[#9bc4e6]">
                        Pack +{waystoneEval.juice.packSizePct}%
                      </span>
                    )}
                  </div>
                </div>
                {(waystoneEval.fatalHits.length > 0 || waystoneEval.warnHits.length > 0) && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
                    {waystoneEval.fatalHits.map((h) => (
                      <span
                        key={h.modId}
                        className="rounded-md border border-[#d85c5c]/50 bg-[#d85c5c]/18 px-2 py-0.5 font-medium text-[#f2b3b3]"
                      >
                        {isFr ? h.labelFr : h.labelEn}
                      </span>
                    ))}
                    {waystoneEval.warnHits.map((h) => (
                      <span
                        key={h.modId}
                        className="rounded-md border border-[#d69a47]/45 bg-[#d69a47]/15 px-2 py-0.5 text-[#ecc280]"
                      >
                        {isFr ? h.labelFr : h.labelEn}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Instant Alva Match */}
            {alvaMatch && (
              <div className="rounded-lg border border-[#c99c5e]/35 bg-[#191815] p-4">
                <div className="flex items-center justify-between border-b border-[rgba(245,240,230,0.08)] pb-2">
                  <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[#e5c799]">
                    <Coins className="h-3.5 w-3.5 text-[#c99c5e]" />
                    {t.priceCheck.alvaMatchTitle}
                  </span>
                  <span className="text-[11px] text-[#938e85]">
                    {getLocalizedItemName(resolveCatalogItem(alvaMatch.item.itemId), locale)} ·{' '}
                    {alvaMatch.item.category}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5 font-mono-num sm:grid-cols-4">
                  <div className="rounded-md border border-[rgba(245,240,230,0.08)] bg-[#131311] p-2.5">
                    <div className="font-sans text-[10px] text-[#938e85]">
                      {t.priceCheck.unitPrice}
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-[#ece9e2]">
                      {formatPrice(alvaMatch.item.priceInDivine)} Div
                    </div>
                    <div className="text-[10px] text-[#938e85]">
                      {formatPrice(alvaMatch.item.priceInExalted)} Ex ·{' '}
                      {formatPrice(alvaMatch.item.priceInChaos)} Ch
                    </div>
                  </div>
                  <div className="rounded-md border border-[#c99c5e]/35 bg-[#131311] p-2.5">
                    <div className="font-sans text-[10px] text-[#c99c5e]">
                      {t.priceCheck.stackValue} (×{alvaMatch.stackCount})
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-[#eed49f]">
                      {formatPrice(alvaMatch.stackValueDivine)} Div
                    </div>
                    <div className="text-[10px] text-[#938e85]">
                      {formatPrice(alvaMatch.stackValueExalted)} Ex
                    </div>
                  </div>
                  <div className="rounded-md border border-[rgba(245,240,230,0.08)] bg-[#131311] p-2.5">
                    <div className="font-sans text-[10px] text-[#938e85]">24h Volume</div>
                    <div className="mt-0.5 text-sm font-semibold text-[#ece9e2]">
                      {formatNumber(alvaMatch.item.volume24hDivine)} Div
                    </div>
                    <div className="text-[10px] text-[#747068]">
                      {alvaMatch.item.pairCount} pairs
                    </div>
                  </div>
                  <div className="rounded-md border border-[rgba(245,240,230,0.08)] bg-[#131311] p-2.5">
                    <div className="font-sans text-[10px] text-[#938e85]">24h Change</div>
                    <div
                      className={`mt-0.5 text-sm font-semibold ${
                        (alvaMatch.item.change24hPct ?? 0) >= 0
                          ? 'text-[#7fd1a8]'
                          : 'text-[#f0a5a5]'
                      }`}
                    >
                      {alvaMatch.item.change24hPct !== null
                        ? `${alvaMatch.item.change24hPct >= 0 ? '+' : ''}${alvaMatch.item.change24hPct.toFixed(1)}%`
                        : '—'}
                    </div>
                    <div className="text-[10px] text-[#747068]">
                      Stock {formatNumber(alvaMatch.item.stockHigh)}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Official Trade2 Query Section */}
            <div className="flex min-h-0 flex-1 flex-col rounded-lg border border-[rgba(245,240,230,0.08)] bg-[#131311] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(245,240,230,0.08)] pb-2.5">
                <span className="font-display text-[12.5px] font-semibold text-[#ece9e2]">
                  {t.priceCheck.trade2Title}{' '}
                  <span className="font-normal text-[#938e85]">({league})</span>
                </span>
                <div className="flex items-center gap-2">
                  {tradeResult && tradeResult.elapsedMs !== undefined && !tradeLoading && (
                    <span
                      className={`rounded-md border px-2 py-0.5 font-mono-num text-[10px] ${
                        tradeResult.cached
                          ? 'border-[#4eae80]/35 bg-[#4eae80]/12 text-[#7fd1a8]'
                          : 'border-[rgba(245,240,230,0.09)] bg-[rgba(245,240,230,0.03)] text-[#938e85]'
                      }`}
                    >
                      {tradeResult.cached
                        ? 'Cache <1ms'
                        : tradeResult.elapsedMs < 1000
                          ? `${tradeResult.elapsedMs}ms`
                          : `${(tradeResult.elapsedMs / 1000).toFixed(1)}s`}
                    </span>
                  )}
                  {(tradeResult?.tradeUrl || tradeProgress?.tradeUrl) && (
                    <button
                      type="button"
                      onClick={() =>
                        void openPoeUrl(
                          (tradeResult?.tradeUrl || tradeProgress?.tradeUrl)!
                        ).catch(() => {})
                      }
                      className="nx-btn flex h-7 items-center gap-1.5 px-2.5 text-[11px]"
                    >
                      <ExternalLink className="h-3 w-3" />
                      {t.priceCheck.openOnTrade2}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!parsedItem || tradeLoading}
                    onClick={() => void handleTrade2Search(true)}
                    className="nx-btn-primary flex h-7 items-center gap-1.5 px-3 text-[11px]"
                  >
                    <Search className="h-3 w-3" />
                    {tradeLoading ? t.priceCheck.searchingTrade2 : t.priceCheck.searchTrade2}
                  </button>
                </div>
              </div>

              {/* Filter toggles */}
              <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] text-[#b5b0a6]">
                <div className="nx-segment">
                  {(
                    [
                      ['securable', isFr ? 'Achat Direct' : 'Instant Buyout'],
                      ['available', 'Online+'],
                      ['any', isFr ? 'Tous' : 'Any'],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setListingMode(m)}
                      className={`rounded-[5px] px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                        listingMode === m
                          ? 'bg-[#252521] text-[#ece9e2]'
                          : 'text-[#938e85] hover:text-[#ece9e2]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={useBaseType}
                    onChange={(e) => setUseBaseType(e.target.checked)}
                    className="accent-[#c99c5e]"
                  />
                  {isFr ? 'Base exacte' : 'Exact Base'}
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeIlvl}
                    onChange={(e) => setIncludeIlvl(e.target.checked)}
                    className="accent-[#c99c5e]"
                  />
                  {t.priceCheck.includeIlvl}
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeDps}
                    onChange={(e) => setIncludeDps(e.target.checked)}
                    className="accent-[#c99c5e]"
                  />
                  {t.priceCheck.includeDps}
                </label>
                {(parsedItem?.offense.q20PhysicalDps ?? parsedItem?.offense.physicalDps ?? 0) >
                  50 && (
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={includePdps}
                      onChange={(e) => setIncludePdps(e.target.checked)}
                      className="accent-[#d97b38]"
                    />
                    pDPS
                  </label>
                )}
                {parsedItem?.offense.elementalDps !== undefined &&
                  parsedItem.offense.elementalDps > 50 && (
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={includeEdps}
                        onChange={(e) => setIncludeEdps(e.target.checked)}
                        className="accent-[#6b9bc3]"
                      />
                      eDPS
                    </label>
                  )}
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeDef}
                    onChange={(e) => setIncludeDef(e.target.checked)}
                    className="accent-[#c99c5e]"
                  />
                  {t.priceCheck.includeDef}
                </label>
              </div>

              {tradeAnalytics && (
                <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] px-3.5 py-2.5">
                  <div>
                    <div className="text-[10.5px] text-[#938e85]">
                      {isFr
                        ? 'Prix juste (médiane normalisée Alva)'
                        : 'Fair price (Alva-normalized median)'}
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-2.5 font-mono-num">
                      <span className="text-base font-semibold text-[#ece9e2]">
                        {tradeAnalytics.medianVal}{' '}
                        {tradeAnalytics.displayCurrency === 'divine' ? 'Div' : 'Ex'}
                      </span>
                      <span className="text-[11px] text-[#938e85]">
                        Q25–Q75: {tradeAnalytics.q25Val} – {tradeAnalytics.q75Val}
                      </span>
                    </div>
                    {tradeAnalytics.fixerCount > 0 && (
                      <div className="mt-1 flex items-center gap-1 text-[10.5px] text-[#f0a5a5]">
                        <AlertTriangle className="h-3 w-3" />
                        {isFr
                          ? `${tradeAnalytics.fixerCount} price-fixer suspect(s) signalé(s)`
                          : `${tradeAnalytics.fixerCount} suspected price-fixer(s) flagged`}
                      </div>
                    )}
                  </div>
                  <div className="flex h-10 items-end gap-1.5">
                    {tradeAnalytics.histogram.map((b, i) => {
                      const maxC = Math.max(1, ...tradeAnalytics.histogram.map((x) => x.count));
                      return (
                        <div key={i} className="flex flex-col items-center gap-0.5">
                          <div
                            style={{
                              height: `${Math.max(4, Math.round((b.count / maxC) * 26))}px`,
                            }}
                            className="w-4 rounded-t-[2px] bg-[#c99c5e]/75"
                          />
                          <span className="font-mono-num text-[8.5px] text-[#747068]">
                            {b.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {tradeLoading && (
                <div className="mt-3 flex items-center justify-between rounded-md border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] px-3 py-2 text-[11.5px] text-[#ece9e2]">
                  <span className="flex items-center gap-2">
                    {tradeProgress?.stage === 'queued' ? (
                      <Clock className="h-3.5 w-3.5 text-[#d69a47]" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#c99c5e]" />
                    )}
                    {tradeProgress?.stage === 'queued'
                      ? isFr
                        ? `File Trade2 (${tradeProgress.queuePolicy === 'fetch' ? 'détails' : 'recherche'}) · envoi dans ${tradeProgress.waitSecs ?? 1}s…`
                        : `Trade2 queue (${tradeProgress.queuePolicy ?? 'search'}) · sending in ${tradeProgress.waitSecs ?? 1}s…`
                      : tradeProgress?.stage === 'retrying'
                        ? isFr
                          ? `Serveur GGG chargé (HTTP ${tradeProgress.retryingStatus ?? 502}) · nouvelle tentative ${tradeProgress.retryingAttempt ?? 1}/${tradeProgress.retryingMax ?? 2}…`
                          : `GGG Trade2 busy (HTTP ${tradeProgress.retryingStatus ?? 502}) · retry ${tradeProgress.retryingAttempt ?? 1}/${tradeProgress.retryingMax ?? 2}…`
                        : tradeProgress && tradeProgress.total !== undefined
                          ? isFr
                            ? `${tradeProgress.total} annonces (${((tradeProgress.searchMs ?? 0) / 1000).toFixed(1)}s) · chargement du top 10…`
                            : `${tradeProgress.total} matches (${((tradeProgress.searchMs ?? 0) / 1000).toFixed(1)}s) · fetching top 10 listings…`
                          : isFr
                            ? 'Recherche sur GGG Trade2…'
                            : 'Querying GGG Trade2…'}
                  </span>
                </div>
              )}

              {tradeResult?.fallbackNote && !tradeLoading && (
                <div className="mt-2.5 rounded-md border border-[#d69a47]/30 bg-[#d69a47]/10 px-3 py-1.5 text-[11px] text-[#ecc280]">
                  {formatFallbackNotice(tradeResult, isFr)}
                </div>
              )}

              {tradeError && (
                <div className="mt-3 flex items-center justify-between gap-3 rounded-md border border-[#d85c5c]/35 bg-[#d85c5c]/10 px-3 py-2 text-[11.5px] text-[#f2b3b3]">
                  <div className="min-w-0">
                    {isRateLimitError ? (
                      <>
                        <div className="font-semibold text-[#ecc280]">
                          {isFr
                            ? 'Limite de requêtes GGG Trade2 atteinte'
                            : 'GGG Trade2 rate limit active'}
                        </div>
                        <div className="font-mono-num text-[10.5px] text-[#b5b0a6]">
                          {tradeError}
                        </div>
                      </>
                    ) : isGatewayError ? (
                      <>
                        <div className="font-semibold text-[#ecc280]">
                          {isFr
                            ? 'Serveurs Trade2 de GGG temporairement saturés (502/503)'
                            : 'GGG Trade2 servers temporarily overloaded (502/503)'}
                        </div>
                        <div className="font-mono-num text-[10.5px] text-[#b5b0a6]">
                          {tradeError}
                        </div>
                      </>
                    ) : (
                      <div className="font-mono-num text-[11px]">{tradeError}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={tradeLoading}
                    onClick={() => void handleTrade2Search(true)}
                    className="nx-btn shrink-0 px-2.5 py-1 text-[11px]"
                  >
                    {isFr ? 'Réessayer' : 'Retry'}
                  </button>
                </div>
              )}

              {tradeResult && (
                <div className="mt-3 flex min-h-0 flex-1 flex-col">
                  <div className="mb-2 text-[11px] text-[#938e85]">
                    {isFr ? 'Annonces trouvées :' : 'Total matches:'}{' '}
                    <b className="font-mono-num text-[#ece9e2]">{tradeResult.total}</b> ·{' '}
                    {isFr
                      ? `Top ${tradeResult.listings.length}`
                      : `Showing top ${tradeResult.listings.length}`}
                  </div>
                  {tradeResult.listings.length === 0 ? (
                    tradeResult.fetchError && tradeResult.total > 0 ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#d69a47]/35 bg-[#d69a47]/10 px-3.5 py-2.5 text-[11.5px] text-[#ecc280]">
                        <span>
                          {isFr
                            ? `${tradeResult.total} annonces trouvées, mais /fetch GGG a échoué (${tradeResult.fetchError}).`
                            : `${tradeResult.total} matches found, but GGG /fetch failed (${tradeResult.fetchError}).`}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleTrade2Search(true)}
                            className="nx-btn-primary px-2.5 py-1 text-[11px]"
                          >
                            {isFr ? 'Réessayer' : 'Retry'}
                          </button>
                          {tradeResult.tradeUrl && (
                            <button
                              type="button"
                              onClick={() => void openPoeUrl(tradeResult.tradeUrl).catch(() => {})}
                              className="nx-btn px-2.5 py-1 text-[11px]"
                            >
                              {t.priceCheck.openOnTrade2}
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <p className="text-[#938e85]">{t.priceCheck.noListings}</p>
                    )
                  ) : (
                    <div className="overflow-y-auto rounded-md border border-[rgba(245,240,230,0.08)]">
                      <table className="w-full border-collapse text-left font-mono-num text-[11px]">
                        <thead className="bg-[#181816] font-sans text-[10.5px] font-medium text-[#938e85]">
                          <tr className="border-b border-[rgba(245,240,230,0.08)]">
                            <th className="px-3 py-2">{isFr ? 'Prix' : 'Price'}</th>
                            <th className="px-3 py-2">{isFr ? 'Objet' : 'Item'}</th>
                            <th className="px-3 py-2">iLvl</th>
                            <th className="px-3 py-2">{isFr ? 'Compte' : 'Account'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[rgba(245,240,230,0.05)]">
                          {(tradeAnalytics?.enrichedListings || tradeResult.listings).map((l) => (
                            <tr
                              key={l.id}
                              className={
                                l.suspectedFixer
                                  ? 'bg-[#d85c5c]/[0.08] opacity-70'
                                  : 'hover:bg-[rgba(245,240,230,0.03)]'
                              }
                            >
                              <td className="px-3 py-2 font-semibold text-[#ece9e2]">
                                <span className="inline-flex items-center gap-1.5">
                                  {l.isInstantBuyout ? (
                                    <Zap className="h-3 w-3 text-[#4eae80]" />
                                  ) : (
                                    <span
                                      className={`h-1.5 w-1.5 rounded-full ${
                                        l.sellerStatus === 'offline'
                                          ? 'bg-[#747068]'
                                          : l.sellerStatus === 'afk'
                                            ? 'bg-[#d69a47]'
                                            : 'bg-[#4eae80]'
                                      }`}
                                    />
                                  )}
                                  {l.amount} {l.currency}
                                </span>
                                {l.suspectedFixer && (
                                  <span className="ml-1.5 rounded bg-[#d85c5c]/20 px-1 py-0.5 text-[9px] text-[#f0a5a5]">
                                    Fixer?
                                  </span>
                                )}
                                {l.sellerStatus === 'afk' && (
                                  <span className="ml-1.5 rounded bg-[#d69a47]/18 px-1 py-0.5 text-[9px] text-[#ecc280]">
                                    AFK
                                  </span>
                                )}
                                {l.sellerStatus === 'offline' && (
                                  <span className="ml-1.5 rounded bg-[rgba(245,240,230,0.07)] px-1 py-0.5 text-[9px] text-[#938e85]">
                                    Offline
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 font-sans text-[#ece9e2]">
                                {l.itemName}
                                {l.corrupted && (
                                  <span className="ml-1.5 text-[10px] font-medium text-[#f0a5a5]">
                                    Corr
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-[#938e85]">{l.itemLevel ?? '—'}</td>
                              <td className="px-3 py-2 text-[#938e85]">
                                <div className="flex items-center justify-between gap-2">
                                  <span>
                                    {l.account}{' '}
                                    {l.indexedAt && (
                                      <span className="text-[10px] text-[#747068]">
                                        · {formatRelativeTime(l.indexedAt, locale)}
                                      </span>
                                    )}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void copyClipboardText(l.whisper || `@${l.account} `).catch(
                                        () => {}
                                      );
                                      setCopiedPlayer(l.id);
                                      if (copiedTimerRef.current !== null) {
                                        window.clearTimeout(copiedTimerRef.current);
                                      }
                                      copiedTimerRef.current = window.setTimeout(() => {
                                        setCopiedPlayer(null);
                                        copiedTimerRef.current = null;
                                      }, 1200);
                                    }}
                                    title="Copy Trade2 whisper"
                                    className="rounded border border-[rgba(245,240,230,0.1)] px-2 py-0.5 font-sans text-[10px] text-[#b5b0a6] transition-colors hover:border-[#c99c5e]/50 hover:text-[#ece9e2]"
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
                <div className="flex flex-1 items-center justify-center px-6 text-center text-[12px] text-[#938e85]">
                  {isFr ? (
                    <p>
                      Survole un objet dans PoE2 et appuie sur{' '}
                      <span className="nx-kbd mx-1">Ctrl+E</span> pour ouvrir le popup au curseur
                      (Alva + Trade2{' '}
                      {statsCount ? `${statsCount.toLocaleString('fr-FR')} stats` : 'EN+FR'}).
                    </p>
                  ) : (
                    <p>
                      Hover any item in PoE2 and press{' '}
                      <span className="nx-kbd mx-1">Ctrl+E</span> for the floating cursor popup
                      (instant Alva +{' '}
                      {statsCount ? `${statsCount.toLocaleString('en-US')}-stat ` : ''}Trade2
                      valuation).
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CLIENT.TXT LIVE SESSION TRACKER */}
      {subTab === 'session' && (
        <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-[rgba(245,240,230,0.085)]">
          <SessionTrackerView
            clientLogPath={clientLogPath}
            alvaOverview={alvaOverview}
            league={league}
            locale={locale}
            hudEnabled={hudEnabled}
            oauthStatus={oauthStatus}
            onToggleHud={onToggleHud}
            onOpenSettings={onOpenSettings}
            onOpenAccount={onOpenAccount}
          />
        </div>
      )}
    </div>
  );
};
