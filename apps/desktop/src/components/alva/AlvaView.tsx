import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ALVA_LEAGUES,
  CORE_CURRENCY_IDS,
  getDictionary,
  getLocalizedItemName,
  resolveCatalogItem,
  type AlertDirection,
  type AlvaItemHistoryPoint,
  type AlvaItemPrice,
  type AlvaLeague,
  type AlvaOverviewPayload,
  type CurrencyRef,
  type Locale,
  type PriceAlert,
} from '@poe2-nexus/shared';
import {
  ArrowLeftRight,
  ArrowRight,
  Bell,
  BellPlus,
  Check,
  Hammer,
  Info,
  RefreshCw,
  RotateCcw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  isDefaultAlvaWatchlist,
  loadAlvaWatchlist,
  resetAlvaWatchlistDefaults,
  subscribeAlvaWatchlist,
  toggleAlvaWatchlistItem,
} from '../../lib/alvaWatchlistStore';
import { currencyLabel, formatNumber, formatPct, formatPrice } from '../../lib/format';
import { AlvaHistoryChart, Sparkline } from './AlvaCharts';
import { CraftLabPanel } from './CraftLabPanel';

interface AlvaViewProps {
  league: AlvaLeague;
  onLeagueChange: (league: AlvaLeague) => void;
  refCurrency: CurrencyRef;
  onRefCurrencyChange: (ref: CurrencyRef) => void;
  hoursWindow: number;
  onHoursWindowChange: (hours: number) => void;
  overview: AlvaOverviewPayload | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onLoadItemHistory: (itemId: string) => Promise<AlvaItemHistoryPoint[]>;
  priceAlerts: PriceAlert[];
  onCreatePriceAlert: (
    itemId: string,
    refCurrency: CurrencyRef,
    direction: AlertDirection,
    threshold: number
  ) => Promise<boolean> | void;
  onRemovePriceAlert: (id: string) => void;
  externalSelectedItem?: { itemId: string; nonce: number } | null;
  onConsumedExternalItem?: () => void;
  locale: Locale;
}

type MarketSortKey = 'volume24h' | 'price' | 'change24h' | 'stock';
type SpreadSortKey = 'spread' | 'volume' | 'stock';

export const AlvaView: React.FC<AlvaViewProps> = ({
  league,
  onLeagueChange,
  refCurrency,
  onRefCurrencyChange,
  hoursWindow,
  onHoursWindowChange,
  overview,
  loading,
  error,
  onRefresh,
  onLoadItemHistory,
  priceAlerts,
  onCreatePriceAlert,
  onRemovePriceAlert,
  externalSelectedItem,
  onConsumedExternalItem,
  locale,
}) => {
  const t = getDictionary(locale);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const alertFlashTimerRef = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);

  const [subTab, setSubTab] = useState<'market' | 'spreads' | 'arbitrage' | 'craft'>('market');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<MarketSortKey>('volume24h');
  const [sortDesc, setSortDesc] = useState(true);
  const marketScrollRef = useRef<HTMLDivElement | null>(null);
  const [marketScrollTop, setMarketScrollTop] = useState(0);
  const [marketViewportH, setMarketViewportH] = useState(640);
  const [spreadLimit, setSpreadLimit] = useState(60);
  const [arbLimit, setArbLimit] = useState(40);

  // Spread scanner controls (string drafts let users backspace naturally)
  const [minSpreadVolStr, setMinSpreadVolStr] = useState('10');
  const minSpreadVol = Math.max(0, Number(minSpreadVolStr) || 0);
  const [hideClipped, setHideClipped] = useState(false);
  const [spreadSort, setSpreadSort] = useState<SpreadSortKey>('spread');
  const [spreadSortDesc, setSpreadSortDesc] = useState(true);

  // Arbitrage controls
  const [minArbVolStr, setMinArbVolStr] = useState('15');
  const minArbVol = Math.max(0, Number(minArbVolStr) || 0);
  const [simCapitalDivStr, setSimCapitalDivStr] = useState('10');
  const simCapitalDiv = Math.max(1, Number(simCapitalDivStr) || 1);
  const [arbSort, setArbSort] = useState<'score' | 'profit' | 'volume'>('score');

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [inspectorDismissed, setInspectorDismissed] = useState(false);
  const [itemHistory, setItemHistory] = useState<AlvaItemHistoryPoint[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Bidirectional converter & inline alert
  const [convertMode, setConvertMode] = useState<'sell' | 'buy'>('sell');
  const [convertQty, setConvertQty] = useState('1');
  const [alertDir, setAlertDir] = useState<AlertDirection>('below');
  const [alertThreshold, setAlertThreshold] = useState('');
  const [alertSavedFlash, setAlertSavedFlash] = useState(false);

  // Persistent Craft Watchlist & active league alerts drawer
  const [watchlistIds, setWatchlistIds] = useState<string[]>(() => loadAlvaWatchlist());
  const [watchlistOnly, setWatchlistOnly] = useState(false);
  const [stripMode, setStripMode] = useState<'craft' | 'movers'>('craft');
  const [showLeagueAlerts, setShowLeagueAlerts] = useState(false);

  useEffect(() => {
    return subscribeAlvaWatchlist(setWatchlistIds);
  }, []);

  useEffect(() => {
    return () => {
      if (alertFlashTimerRef.current !== null) window.clearTimeout(alertFlashTimerRef.current);
      if (scrollRafRef.current !== null) window.cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  // Support external deep-link from Command Palette (Ctrl+K)
  useEffect(() => {
    if (!externalSelectedItem) return;
    setSubTab('market');
    setInspectorDismissed(false);
    setCategory('ALL');
    setWatchlistOnly(false);
    setSearch('');
    setSelectedItemId(externalSelectedItem.itemId);
    onConsumedExternalItem?.();
  }, [externalSelectedItem, onConsumedExternalItem]);

  // Keyboard shortcut `/` focuses search input
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '/' && (subTab === 'market' || subTab === 'spreads')) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [subTab]);

  const selectedItem = useMemo(() => {
    if (inspectorDismissed || !overview?.items?.length) return null;
    if (selectedItemId) {
      const found = overview.items.find((i) => i.itemId === selectedItemId);
      if (found) return found;
    }
    return overview.items[0];
  }, [overview, selectedItemId, inspectorDismissed]);

  useEffect(() => {
    if (!inspectorDismissed && !selectedItemId && overview?.items?.length) {
      setSelectedItemId(overview.items[0].itemId);
    }
  }, [overview, selectedItemId, inspectorDismissed]);

  useEffect(() => {
    if (!selectedItem) return;
    const p =
      refCurrency === 'divine'
        ? selectedItem.priceInDivine
        : refCurrency === 'exalted'
          ? selectedItem.priceInExalted
          : selectedItem.priceInChaos;
    setAlertThreshold(p ? Number(p.toPrecision(4)).toString() : '1');
  }, [selectedItem?.itemId, league, refCurrency]);

  const overviewItemIdSet = useMemo(
    () => new Set((overview?.items || []).map((i) => i.itemId)),
    [overview]
  );

  useEffect(() => {
    if (!selectedItem) return;
    let cancelled = false;
    setHistoryLoading(true);
    onLoadItemHistory(selectedItem.itemId)
      .then((pts) => {
        if (!cancelled) setItemHistory(pts);
      })
      .catch(() => {
        if (!cancelled) setItemHistory([]);
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedItem?.itemId, league, hoursWindow, overview?.latestHourTs, onLoadItemHistory]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of overview?.items || []) {
      counts.set(item.category, (counts.get(item.category) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [overview]);

  useEffect(() => {
    if (category !== 'ALL' && !categories.some(([cat]) => cat === category)) {
      setCategory('ALL');
    }
  }, [category, categories]);

  const marketMovers = useMemo(() => {
    const liquid = (overview?.items || []).filter(
      (i) =>
        i.volume24hDivine >= 15 &&
        i.change24hPct !== null &&
        Number.isFinite(i.change24hPct) &&
        Math.abs(i.change24hPct) <= 400
    );
    const gainers = [...liquid]
      .filter((i) => (i.change24hPct ?? 0) > 1.5)
      .sort((a, b) => (b.change24hPct ?? 0) - (a.change24hPct ?? 0))
      .slice(0, 3);
    const losers = [...liquid]
      .filter((i) => (i.change24hPct ?? 0) < -1.5)
      .sort((a, b) => (a.change24hPct ?? 0) - (b.change24hPct ?? 0))
      .slice(0, 3);
    return { gainers, losers };
  }, [overview]);

  const watchlistSet = useMemo(() => new Set(watchlistIds), [watchlistIds]);

  const watchlistItems = useMemo(() => {
    const items = overview?.items;
    if (!items?.length || watchlistIds.length === 0) return [];
    const byId = new Map<string, AlvaItemPrice>();
    for (const item of items) byId.set(item.itemId, item);
    const out: AlvaItemPrice[] = [];
    for (const id of watchlistIds) {
      const hit = byId.get(id);
      if (hit) out.push(hit);
    }
    return out;
  }, [overview, watchlistIds]);

  const leagueAlerts = useMemo(
    () => priceAlerts.filter((a) => a.league === league),
    [priceAlerts, league]
  );

  const alertsByItemId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of leagueAlerts) {
      counts.set(a.itemId, (counts.get(a.itemId) || 0) + 1);
    }
    return counts;
  }, [leagueAlerts]);

  const getPriceInRef = (item: AlvaItemPrice): number | null => {
    if (refCurrency === 'divine') return item.priceInDivine;
    if (refCurrency === 'exalted') return item.priceInExalted;
    return item.priceInChaos;
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (overview?.items || []).filter((item) => {
      if (watchlistOnly && !watchlistSet.has(item.itemId)) return false;
      if (category !== 'ALL' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.nameFr?.toLowerCase().includes(q) ?? false) ||
        item.category.toLowerCase().includes(q) ||
        item.itemId.toLowerCase().includes(q)
      );
    });

    const mult = sortDesc ? -1 : 1;
    return [...list].sort((a, b) => {
      if (sortBy === 'price') return ((a.priceInDivine || 0) - (b.priceInDivine || 0)) * mult;
      if (sortBy === 'change24h') {
        return ((a.change24hPct ?? -9999) - (b.change24hPct ?? -9999)) * mult;
      }
      if (sortBy === 'stock') return (a.stockHigh - b.stockHigh) * mult;
      return (a.volume24hDivine - b.volume24hDivine) * mult;
    });
  }, [overview, search, category, watchlistOnly, watchlistSet, sortBy, sortDesc]);

  const visibleItems = filteredItems;

  useEffect(() => {
    const el = marketScrollRef.current;
    if (!el || subTab !== 'market') return;
    setMarketViewportH(el.clientHeight || 640);
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height;
      if (h && h > 0) setMarketViewportH(h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [subTab, loading, overview]);

  useEffect(() => {
    setMarketScrollTop(0);
    if (marketScrollRef.current) marketScrollRef.current.scrollTop = 0;
  }, [search, category, watchlistOnly, sortBy, sortDesc]);

  const MARKET_ROW_H = 42;
  const MARKET_OVERSCAN = 10;
  const vStart = Math.max(0, Math.floor(marketScrollTop / MARKET_ROW_H) - MARKET_OVERSCAN);
  const vEnd = Math.min(
    visibleItems.length,
    Math.ceil((marketScrollTop + marketViewportH) / MARKET_ROW_H) + MARKET_OVERSCAN
  );
  const windowItems = visibleItems.slice(vStart, vEnd);
  const padTopPx = vStart * MARKET_ROW_H;
  const padBottomPx = Math.max(0, (visibleItems.length - vEnd) * MARKET_ROW_H);

  const catalogCache = useMemo(() => {
    const cache = new Map<string, ReturnType<typeof resolveCatalogItem>>();
    return (id: string) => {
      let hit = cache.get(id);
      if (!hit) {
        hit = resolveCatalogItem(id);
        cache.set(id, hit);
      }
      return hit;
    };
  }, [overview]);

  const filteredSpreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (overview?.spreads || []).filter((s) => {
      if (s.volumeDivine < minSpreadVol) return false;
      if (hideClipped && s.isOutlierClipped) return false;
      if (!q) return true;
      const a = catalogCache(s.itemA);
      const b = catalogCache(s.itemB);
      return (
        a.name.toLowerCase().includes(q) ||
        b.name.toLowerCase().includes(q) ||
        (a.nameFr?.toLowerCase().includes(q) ?? false) ||
        (b.nameFr?.toLowerCase().includes(q) ?? false)
      );
    });
    const mult = spreadSortDesc ? -1 : 1;
    return [...list].sort((a, b) => {
      if (spreadSort === 'volume') return (a.volumeDivine - b.volumeDivine) * mult;
      if (spreadSort === 'stock') {
        return (Math.min(a.minStockA, a.minStockB) - Math.min(b.minStockA, b.minStockB)) * mult;
      }
      return (a.spreadPct - b.spreadPct) * mult;
    });
  }, [overview, minSpreadVol, hideClipped, search, spreadSort, spreadSortDesc, catalogCache]);

  const filteredTriangular = useMemo(() => {
    const list = (overview?.triangular || []).filter(
      (tr) => tr.bottleneckVolumeDivine >= minArbVol
    );
    return [...list].sort((a, b) => {
      if (arbSort === 'profit') return b.estimatedProfitPct - a.estimatedProfitPct;
      if (arbSort === 'volume') return b.bottleneckVolumeDivine - a.bottleneckVolumeDivine;
      return (
        b.estimatedProfitPct * Math.log10(1 + b.bottleneckVolumeDivine) -
        a.estimatedProfitPct * Math.log10(1 + a.bottleneckVolumeDivine)
      );
    });
  }, [overview, minArbVol, arbSort]);

  const selectedItemAlerts = useMemo(() => {
    if (!selectedItem) return [];
    return priceAlerts.filter((a) => a.league === league && a.itemId === selectedItem.itemId);
  }, [priceAlerts, league, selectedItem]);

  const toggleSort = (key: MarketSortKey) => {
    if (sortBy === key) setSortDesc((d) => !d);
    else {
      setSortBy(key);
      setSortDesc(true);
    }
  };

  const toggleSpreadSort = (key: SpreadSortKey) => {
    if (spreadSort === key) setSpreadSortDesc((d) => !d);
    else {
      setSpreadSort(key);
      setSpreadSortDesc(true);
    }
  };

  const sortArrow = (active: boolean, desc: boolean) =>
    active ? <span className="ml-1 text-accent">{desc ? '▼' : '▲'}</span> : null;

  const renderItemInline = (metadataId: string) => {
    const info = catalogCache(metadataId);
    const label = getLocalizedItemName(info, locale);
    return (
      <span className="inline-flex items-center gap-1.5">
        {info.icon ? (
          <img
            src={info.icon}
            alt=""
            className="h-[18px] w-[18px] shrink-0 object-contain"
            loading="lazy"
          />
        ) : (
          <span className="inline-block h-2 w-2 rotate-45 bg-ink-3" />
        )}
        <span className="truncate font-medium text-ink">{label}</span>
      </span>
    );
  };

  const getLoopStartAmount = (baseId: string): number => {
    const core = overview?.coreRates;
    if (!core) return simCapitalDiv;
    if (baseId === CORE_CURRENCY_IDS.divine) return simCapitalDiv;
    if (baseId === CORE_CURRENCY_IDS.exalted) return simCapitalDiv * core.exaltedPerDivine;
    if (baseId === CORE_CURRENCY_IDS.chaos) return simCapitalDiv * core.chaosPerDivine;
    return simCapitalDiv;
  };

  const parsedQty = Math.max(0, Number(convertQty) || 0);
  const selectedUnitPriceInRef = selectedItem ? getPriceInRef(selectedItem) : null;
  const parsedAlertVal = Number(alertThreshold);
  const alertDeltaPct =
    selectedUnitPriceInRef &&
    selectedUnitPriceInRef > 0 &&
    Number.isFinite(parsedAlertVal) &&
    parsedAlertVal > 0
      ? ((parsedAlertVal - selectedUnitPriceInRef) / selectedUnitPriceInRef) * 100
      : null;
  const alertTriggersImmediately =
    alertDeltaPct !== null &&
    ((alertDir === 'below' && parsedAlertVal >= selectedUnitPriceInRef!) ||
      (alertDir === 'above' && parsedAlertVal <= selectedUnitPriceInRef!));

  const handleInspectCraftItem = (itemId: string) => {
    setSubTab('market');
    setInspectorDismissed(false);
    setCategory('ALL');
    setWatchlistOnly(false);
    setSearch('');
    setSelectedItemId(itemId);
  };

  const applyAlertPreset = (pctOffset: number) => {
    if (!selectedUnitPriceInRef || selectedUnitPriceInRef <= 0) return;
    const nextDir: AlertDirection = pctOffset < 0 ? 'below' : 'above';
    const rawTarget = selectedUnitPriceInRef * (1 + pctOffset / 100);
    const formatted = Number(rawTarget.toPrecision(4));
    setAlertDir(nextDir);
    setAlertThreshold(String(formatted > 0 ? formatted : rawTarget.toFixed(4)));
  };

  return (
    <div className="flex h-full w-full flex-col gap-3 overflow-hidden bg-ground p-4 text-ink">
      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-body">
        <div className="flex flex-wrap items-center gap-2">
          <div className="nx-segment">
            {(
              [
                ['market', t.alva.tabMarket, overview?.items.length ?? 0],
                ['spreads', t.alva.tabSpreads, filteredSpreads.length],
                ['arbitrage', t.alva.tabArbitrage, filteredTriangular.length],
                ['craft', locale === 'fr' ? 'Labo Craft' : 'Craft Lab', null],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`nx-segment-btn ${subTab === id ? 'nx-segment-btn-active' : ''}`}
              >
                {id === 'craft' && <Hammer className="h-3.5 w-3.5 text-accent" />}
                <span>{label}</span>
                {count !== null && (
                  <span className="font-mono-num text-small opacity-65">{count}</span>
                )}
              </button>
            ))}
          </div>

          {(subTab === 'market' || subTab === 'spreads') && (
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-ink-3" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setSearch('');
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                placeholder={t.alva.searchPlaceholder}
                className="nx-input h-8 w-60 pr-7 pl-8 text-body placeholder:text-ink-3"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch('')}
                  className="absolute right-2 text-ink-3 hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          {subTab === 'market' && (
            <>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="nx-select h-8 px-2.5 text-body"
              >
                <option value="ALL">
                  {t.alva.allCategories} ({overview?.items.length ?? 0})
                </option>
                {categories.map(([cat, count]) => (
                  <option key={cat} value={cat}>
                    {cat} ({count})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setWatchlistOnly((v) => !v)}
                title={
                  locale === 'fr'
                    ? 'Filtrer la table sur tes favoris Craft épinglés'
                    : 'Filter market table to pinned Craft Watchlist items'
                }
                className={`flex h-8 items-center gap-1.5 px-2.5 text-body ${
                  watchlistOnly ? 'nx-btn-primary' : 'nx-btn'
                }`}
              >
                <Star
                  className={`h-3.5 w-3.5 ${
                    watchlistOnly ? 'fill-current' : 'text-accent'
                  }`}
                />
                <span>{locale === 'fr' ? 'Craft' : 'Watchlist'}</span>
                <span className="font-mono-num text-small opacity-75">
                  {watchlistItems.length}
                </span>
              </button>

              {leagueAlerts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowLeagueAlerts((v) => !v)}
                  title={
                    locale === 'fr'
                      ? 'Voir et gérer toutes tes alertes de prix actives sur cette ligue'
                      : 'View and manage all active price alerts on this league'
                  }
                  className={`flex h-8 items-center gap-1.5 px-2.5 text-body ${
                    showLeagueAlerts ? 'nx-btn-primary' : 'nx-btn'
                  }`}
                >
                  <Bell className="h-3.5 w-3.5 text-accent" />
                  <span className="font-mono-num text-small font-semibold">
                    {leagueAlerts.length}
                  </span>
                </button>
              )}
            </>
          )}

          {subTab === 'spreads' && (
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-body text-ink-3">
                <span>{t.alva.minVolFilter}</span>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={minSpreadVolStr}
                  onChange={(e) => setMinSpreadVolStr(e.target.value)}
                  onBlur={() => setMinSpreadVolStr(String(minSpreadVol))}
                  className="nx-input h-8 w-16 px-2 font-mono-num text-body"
                />
              </label>
              <button
                type="button"
                onClick={() => setHideClipped((v) => !v)}
                className={`h-8 px-2.5 text-body ${hideClipped ? 'nx-btn-primary' : 'nx-btn'}`}
              >
                {t.alva.hideClipped}
              </button>
            </div>
          )}

          {subTab === 'arbitrage' && (
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-body text-ink-3">
                <span>{t.alva.minVolFilter}</span>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={minArbVolStr}
                  onChange={(e) => setMinArbVolStr(e.target.value)}
                  onBlur={() => setMinArbVolStr(String(minArbVol))}
                  className="nx-input h-8 w-16 px-2 font-mono-num text-gain-hi"
                />
              </label>
              <label className="flex items-center gap-1.5 text-body text-ink-3">
                <span>{t.alva.simCapital}</span>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={simCapitalDivStr}
                  onChange={(e) => setSimCapitalDivStr(e.target.value)}
                  onBlur={() => setSimCapitalDivStr(String(simCapitalDiv))}
                  className="nx-input h-8 w-16 px-2 font-mono-num"
                />
              </label>
              <div className="nx-segment">
                {(['score', 'profit', 'volume'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setArbSort(k)}
                    className={`rounded-[5px] px-2 py-1 text-small font-medium transition-colors ${
                      arbSort === k
                        ? 'bg-raised text-ink'
                        : 'text-ink-3 hover:text-ink'
                    }`}
                  >
                    {k === 'profit'
                      ? t.alva.sortProfit
                      : k === 'volume'
                        ? t.alva.sortVolume
                        : 'Auto'}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2">
          <select
            value={league}
            onChange={(e) => onLeagueChange(e.target.value as AlvaLeague)}
            className="nx-select h-8 px-2.5 text-body font-medium"
          >
            {ALVA_LEAGUES.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <div className="nx-segment">
            {(['divine', 'exalted', 'chaos'] as const).map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => onRefCurrencyChange(cur)}
                className={`rounded-[5px] px-2 py-1 font-mono-num text-small font-medium transition-colors ${
                  refCurrency === cur
                    ? 'bg-raised text-accent-hi'
                    : 'text-ink-3 hover:text-ink'
                }`}
              >
                {currencyLabel(cur)}
              </button>
            ))}
          </div>

          <select
            value={hoursWindow}
            onChange={(e) => onHoursWindowChange(Number(e.target.value))}
            className="nx-select h-8 px-2 font-mono-num text-body"
          >
            <option value={6}>6H</option>
            <option value={12}>12H</option>
            <option value={24}>24H</option>
            <option value={72}>72H</option>
          </select>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            title={t.app.refresh}
            aria-label={t.app.refresh}
            className="nx-btn-primary flex h-8 w-8 items-center justify-center"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Collapsible Active League Price Alerts Drawer */}
      {subTab === 'market' && showLeagueAlerts && leagueAlerts.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg border border-accent/30 bg-surface px-3.5 py-2 text-body">
          <div className="flex items-center gap-1.5 text-small font-medium text-accent-hi">
            <Bell className="h-3.5 w-3.5" />
            <span>
              {locale === 'fr'
                ? `Alertes actives (${leagueAlerts.length})`
                : `Active alerts (${leagueAlerts.length})`}
            </span>
          </div>
          <div className="flex flex-1 flex-wrap items-center gap-1.5">
            {leagueAlerts.map((a) => {
              const info = catalogCache(a.itemId);
              const liveItem = overview?.items.find((it) => it.itemId === a.itemId);
              const livePrice = liveItem
                ? a.refCurrency === 'divine'
                  ? liveItem.priceInDivine
                  : a.refCurrency === 'exalted'
                    ? liveItem.priceInExalted
                    : liveItem.priceInChaos
                : null;
              return (
                <div
                  key={a.id}
                  className="flex items-center gap-1.5 rounded-md border border-line bg-inset px-2 py-1 text-small"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setInspectorDismissed(false);
                      setSelectedItemId(a.itemId);
                    }}
                    className="flex items-center gap-1.5 text-left hover:text-accent-hi"
                  >
                    {info.icon && (
                      <img src={info.icon} alt="" className="h-3.5 w-3.5 shrink-0 object-contain" />
                    )}
                    <span className="max-w-[130px] truncate font-medium text-ink">
                      {getLocalizedItemName(info, locale)}
                    </span>
                    <span className="font-mono-num text-accent-hi">
                      {a.direction === 'above' ? '≥' : '≤'} {a.threshold} {currencyLabel(a.refCurrency)}
                    </span>
                    {livePrice !== null && (
                      <span className="font-mono-num text-ink-3">
                        ({formatPrice(livePrice)})
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={locale === 'fr' ? 'Supprimer alerte' : 'Remove alert'}
                    onClick={() => onRemovePriceAlert(a.id)}
                    className="ml-0.5 text-ink-3 hover:text-loss-hi"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setShowLeagueAlerts(false)}
            aria-label="Close alerts bar"
            className="rounded p-1 text-ink-3 hover:bg-veil hover:text-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Slim Craft Watchlist & 24h Top Movers Strip */}
      {subTab === 'market' &&
        (watchlistItems.length > 0 ||
          marketMovers.gainers.length > 0 ||
          marketMovers.losers.length > 0) && (
          <div className="flex shrink-0 items-center gap-2 overflow-x-auto px-0.5 text-body">
            <div className="nx-segment shrink-0">
              <button
                type="button"
                onClick={() => setStripMode('craft')}
                className={`flex items-center gap-1 rounded-[5px] px-2 py-0.5 text-small font-medium transition-colors ${
                  stripMode === 'craft'
                    ? 'bg-raised text-accent-hi'
                    : 'text-ink-3 hover:text-ink'
                }`}
              >
                <Star className="h-3 w-3 fill-current" />
                <span>{locale === 'fr' ? 'Favoris Craft' : 'Craft Costs'}</span>
              </button>
              <button
                type="button"
                onClick={() => setStripMode('movers')}
                className={`rounded-[5px] px-2 py-0.5 text-small font-medium transition-colors ${
                  stripMode === 'movers'
                    ? 'bg-raised text-ink'
                    : 'text-ink-3 hover:text-ink'
                }`}
              >
                {locale === 'fr' ? 'Tendances 24h' : '24h Movers'}
              </button>
            </div>

            {stripMode === 'craft' ? (
              <>
                {watchlistItems.length === 0 ? (
                  <span className="text-small text-ink-3">
                    {locale === 'fr'
                      ? 'Épingle des devises ou présages avec ★ pour suivre tes coûts de craft.'
                      : 'Star any currency or omen with ★ to pin live craft costs here.'}
                  </span>
                ) : (
                  watchlistItems.map((item) => {
                    const label = getLocalizedItemName(item, locale);
                    const price = getPriceInRef(item);
                    const isSel = selectedItem?.itemId === item.itemId;
                    const alertCount = alertsByItemId.get(item.itemId) || 0;
                    const pct = item.change24hPct;
                    return (
                      <button
                        key={item.itemId}
                        type="button"
                        onClick={() => {
                          setInspectorDismissed(false);
                          setSelectedItemId(item.itemId);
                        }}
                        className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 transition-colors ${
                          isSel
                            ? 'border-accent/60 bg-accent/14 text-ink'
                            : 'border-line bg-surface text-ink hover:border-line-strong hover:bg-raised'
                        }`}
                      >
                        {item.icon && (
                          <img
                            src={item.icon}
                            alt=""
                            className="h-4 w-4 shrink-0 object-contain"
                            loading="lazy"
                          />
                        )}
                        <span className="max-w-[116px] truncate text-small font-medium">
                          {label}
                        </span>
                        <span className="font-mono-num text-small font-semibold text-accent-hi">
                          {formatPrice(price)}
                        </span>
                        {pct !== null && Number.isFinite(pct) && (
                          <span
                            className={`font-mono-num text-micro font-semibold ${
                              pct >= 0 ? 'text-gain-hi' : 'text-loss-hi'
                            }`}
                          >
                            {pct >= 0 ? `+${pct.toFixed(1)}%` : `${pct.toFixed(1)}%`}
                          </span>
                        )}
                        {alertCount > 0 && (
                          <Bell className="h-3 w-3 shrink-0 text-accent" />
                        )}
                      </button>
                    );
                  })
                )}
                {!isDefaultAlvaWatchlist(watchlistIds) && (
                  <button
                    type="button"
                    onClick={() => setWatchlistIds(resetAlvaWatchlistDefaults())}
                    title={
                      locale === 'fr'
                        ? 'Restaurer les indispensables Craft PoE2 par défaut'
                        : 'Restore default PoE2 craft staples'
                    }
                    className="nx-btn ml-auto flex shrink-0 items-center gap-1 px-2 py-1 text-small text-ink-3 hover:text-ink"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>{locale === 'fr' ? 'Défaut' : 'Reset'}</span>
                  </button>
                )}
              </>
            ) : (
              <>
                {marketMovers.gainers.slice(0, 3).map((item) => {
                  const label = getLocalizedItemName(resolveCatalogItem(item.itemId), locale);
                  return (
                    <button
                      key={item.itemId}
                      type="button"
                      onClick={() => {
                        setInspectorDismissed(false);
                        setSelectedItemId(item.itemId);
                      }}
                      className="flex shrink-0 items-center gap-1.5 rounded-md border border-gain/25 bg-gain/[0.08] px-2.5 py-1 text-ink transition-colors hover:border-gain/50"
                    >
                      <span className="max-w-[120px] truncate text-body">{label}</span>
                      <span className="font-mono-num font-semibold text-gain-hi">
                        +{(item.change24hPct ?? 0).toFixed(1)}%
                      </span>
                    </button>
                  );
                })}
                {marketMovers.losers.slice(0, 2).map((item) => {
                  const label = getLocalizedItemName(resolveCatalogItem(item.itemId), locale);
                  return (
                    <button
                      key={item.itemId}
                      type="button"
                      onClick={() => {
                        setInspectorDismissed(false);
                        setSelectedItemId(item.itemId);
                      }}
                      className="flex shrink-0 items-center gap-1.5 rounded-md border border-loss/25 bg-loss/[0.08] px-2.5 py-1 text-ink transition-colors hover:border-loss/50"
                    >
                      <span className="max-w-[120px] truncate text-body">{label}</span>
                      <span className="font-mono-num font-semibold text-loss-hi">
                        {(item.change24hPct ?? 0).toFixed(1)}%
                      </span>
                    </button>
                  );
                })}
              </>
            )}
          </div>
        )}

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-loss/40 bg-loss/10 px-3.5 py-2 text-body text-loss-hi">
          <span className="truncate">{error}</span>
          <button
            type="button"
            onClick={onRefresh}
            className="nx-btn ml-3 shrink-0 px-2.5 py-1 text-body"
          >
            {t.app.retry}
          </button>
        </div>
      )}

      {/* Main Content */}
      <div className="min-h-0 flex-1 overflow-hidden">
        {loading && !overview ? (
          <div className="flex h-full items-center justify-center text-lead text-ink-3">
            <RefreshCw className="mr-2 h-4 w-4 animate-spin text-accent" />
            {t.alva.loadingHours}
          </div>
        ) : subTab === 'market' ? (
          <div className="flex h-full w-full gap-3.5 overflow-hidden">
            {/* Virtualized Market Table */}
            <div
              ref={marketScrollRef}
              onScroll={(e) => {
                const top = e.currentTarget.scrollTop;
                if (scrollRafRef.current !== null) return;
                scrollRafRef.current = window.requestAnimationFrame(() => {
                  scrollRafRef.current = null;
                  setMarketScrollTop(marketScrollRef.current?.scrollTop ?? top);
                });
              }}
              className="min-w-0 flex-1 overflow-y-auto rounded-lg border border-line bg-surface"
            >
              <table className="w-full border-collapse text-left text-lead">
                <thead className="sticky top-0 z-10 border-b border-line bg-raised text-body text-ink-3">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">{t.alva.item}</th>
                    <th
                      aria-sort={
                        sortBy === 'price' ? (sortDesc ? 'descending' : 'ascending') : 'none'
                      }
                      className="whitespace-nowrap px-3 py-2.5 text-right font-medium"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort('price')}
                        className="inline-flex items-center hover:text-ink"
                      >
                        {t.alva.price} ({currencyLabel(refCurrency)})
                        {sortArrow(sortBy === 'price', sortDesc)}
                      </button>
                    </th>
                    <th
                      aria-sort={
                        sortBy === 'change24h' ? (sortDesc ? 'descending' : 'ascending') : 'none'
                      }
                      className="whitespace-nowrap px-3 py-2.5 text-right font-medium"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort('change24h')}
                        className="inline-flex items-center hover:text-ink"
                      >
                        {t.alva.change24h}
                        {sortArrow(sortBy === 'change24h', sortDesc)}
                      </button>
                    </th>
                    <th
                      aria-sort={
                        sortBy === 'volume24h' ? (sortDesc ? 'descending' : 'ascending') : 'none'
                      }
                      className="whitespace-nowrap px-3 py-2.5 text-right font-medium"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort('volume24h')}
                        className="inline-flex items-center hover:text-ink"
                      >
                        {t.alva.volume24h}
                        {sortArrow(sortBy === 'volume24h', sortDesc)}
                      </button>
                    </th>
                    <th
                      aria-sort={
                        sortBy === 'stock' ? (sortDesc ? 'descending' : 'ascending') : 'none'
                      }
                      className="hidden whitespace-nowrap px-3 py-2.5 text-right font-medium xl:table-cell"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort('stock')}
                        className="inline-flex items-center hover:text-ink"
                      >
                        {t.alva.stock}
                        {sortArrow(sortBy === 'stock', sortDesc)}
                      </button>
                    </th>
                    <th className="px-4 py-2.5 text-center font-medium">{t.alva.trend}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {padTopPx > 0 && (
                    <tr aria-hidden="true" style={{ height: padTopPx }}>
                      <td colSpan={6} className="p-0" />
                    </tr>
                  )}
                  {windowItems.map((item, idxInWindow) => {
                    const price = getPriceInRef(item);
                    const isSel = selectedItem?.itemId === item.itemId;
                    const pos = item.change24hPct === null ? null : item.change24hPct >= 0;
                    const globalIdx = vStart + idxInWindow;

                    return (
                      <tr
                        key={item.itemId}
                        tabIndex={0}
                        aria-selected={isSel}
                        onClick={() => {
                          setInspectorDismissed(false);
                          setSelectedItemId(item.itemId);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setInspectorDismissed(false);
                            setSelectedItemId(item.itemId);
                          } else if (e.key === 'ArrowDown' && globalIdx + 1 < visibleItems.length) {
                            e.preventDefault();
                            const nextItem = visibleItems[globalIdx + 1];
                            setInspectorDismissed(false);
                            setSelectedItemId(nextItem.itemId);
                            const nextRow = e.currentTarget.nextElementSibling as HTMLElement | null;
                            if (nextRow && nextRow.tabIndex >= 0) nextRow.focus();
                          } else if (e.key === 'ArrowUp' && globalIdx > 0) {
                            e.preventDefault();
                            const prevItem = visibleItems[globalIdx - 1];
                            setInspectorDismissed(false);
                            setSelectedItemId(prevItem.itemId);
                            const prevRow = e.currentTarget.previousElementSibling as HTMLElement | null;
                            if (prevRow && prevRow.tabIndex >= 0) prevRow.focus();
                          }
                        }}
                        className={`h-[42px] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent ${
                          isSel
                            ? 'bg-accent/11 shadow-[inset_3px_0_0_var(--color-accent)]'
                            : 'hover:bg-veil'
                        }`}
                      >
                        <td className="px-4 py-1.5">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setWatchlistIds(toggleAlvaWatchlistItem(item.itemId));
                              }}
                              aria-label={
                                watchlistSet.has(item.itemId)
                                  ? locale === 'fr'
                                    ? 'Retirer des favoris Craft'
                                    : 'Remove from Craft Watchlist'
                                  : locale === 'fr'
                                    ? 'Épingler dans les favoris Craft'
                                    : 'Pin to Craft Watchlist'
                              }
                              title={
                                watchlistSet.has(item.itemId)
                                  ? locale === 'fr'
                                    ? 'Retirer des favoris Craft'
                                    : 'Unpin from Craft Watchlist'
                                  : locale === 'fr'
                                    ? 'Épingler dans les favoris Craft'
                                    : 'Pin to Craft Watchlist'
                              }
                              className={`shrink-0 rounded p-0.5 transition-colors ${
                                watchlistSet.has(item.itemId)
                                  ? 'text-accent hover:text-accent-hi'
                                  : 'text-ink-3/45 hover:text-accent'
                              }`}
                            >
                              <Star
                                className={`h-3.5 w-3.5 ${
                                  watchlistSet.has(item.itemId) ? 'fill-current' : ''
                                }`}
                              />
                            </button>
                            {item.icon ? (
                              <img
                                src={item.icon}
                                alt=""
                                className="h-5 w-5 shrink-0 object-contain"
                                loading="lazy"
                              />
                            ) : (
                              <span className="inline-block h-2 w-2 rotate-45 bg-ink-3" />
                            )}
                            <span className="truncate font-medium text-ink">
                              {getLocalizedItemName(item, locale)}
                            </span>
                            {(alertsByItemId.get(item.itemId) ?? 0) > 0 && (
                              <span
                                title={
                                  locale === 'fr'
                                    ? `${alertsByItemId.get(item.itemId)} alerte(s) active(s)`
                                    : `${alertsByItemId.get(item.itemId)} active alert(s)`
                                }
                                className="inline-flex shrink-0 items-center gap-0.5 rounded border border-accent/35 bg-accent/12 px-1.5 py-0.5 font-mono-num text-micro font-semibold text-accent-hi"
                              >
                                <Bell className="h-2.5 w-2.5" />
                                {alertsByItemId.get(item.itemId)}
                              </span>
                            )}
                            <span className="hidden rounded-md bg-veil px-2 py-0.5 text-small text-ink-3 xl:inline">
                              {item.category}
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono-num font-semibold text-ink">
                          {formatPrice(price)}
                        </td>
                        <td
                          className={`whitespace-nowrap px-3 py-1.5 text-right font-mono-num ${
                            pos === true
                              ? 'text-gain'
                              : pos === false
                                ? 'text-loss'
                                : 'text-ink-3'
                          }`}
                        >
                          {formatPct(item.change24hPct)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono-num text-ink-2">
                          {formatNumber(item.volume24hDivine, 1)}{' '}
                          <span className="text-ink-3">D</span>
                        </td>
                        <td className="hidden whitespace-nowrap px-3 py-1.5 text-right font-mono-num text-ink-3 xl:table-cell">
                          {formatNumber(item.stockHigh)}
                        </td>
                        <td className="px-4 py-1.5 text-center">
                          <div className="inline-flex justify-center">
                            <Sparkline values={item.sparkline} positive={pos} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {padBottomPx > 0 && (
                    <tr aria-hidden="true" style={{ height: padBottomPx }}>
                      <td colSpan={6} className="p-0" />
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Item Inspector */}
            {selectedItem && (
              <aside className="flex w-[312px] shrink-0 flex-col gap-3 overflow-y-auto rounded-lg border border-line bg-surface p-4 xl:w-[372px]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    {selectedItem.icon && (
                      <img
                        src={selectedItem.icon}
                        alt=""
                        className="h-9 w-9 shrink-0 rounded-md border border-line bg-inset p-1.5 object-contain"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="truncate font-display text-title font-semibold text-ink">
                        {getLocalizedItemName(selectedItem, locale)}
                      </div>
                      <div className="text-body text-ink-3">
                        {selectedItem.category} · {selectedItem.pairCount} {t.alva.pairs}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setWatchlistIds(toggleAlvaWatchlistItem(selectedItem.itemId))}
                      aria-label={
                        watchlistSet.has(selectedItem.itemId)
                          ? locale === 'fr'
                            ? 'Retirer des favoris Craft'
                            : 'Unpin from Craft Watchlist'
                          : locale === 'fr'
                            ? 'Épingler dans les favoris Craft'
                            : 'Pin to Craft Watchlist'
                      }
                      title={
                        watchlistSet.has(selectedItem.itemId)
                          ? locale === 'fr'
                            ? 'Épinglé dans Favoris Craft'
                            : 'Pinned in Craft Watchlist'
                          : locale === 'fr'
                            ? 'Épingler dans Favoris Craft'
                            : 'Pin to Craft Watchlist'
                      }
                      className={`rounded-md p-1.5 transition-colors hover:bg-veil-strong ${
                        watchlistSet.has(selectedItem.itemId)
                          ? 'text-accent'
                          : 'text-ink-3 hover:text-accent'
                      }`}
                    >
                      <Star
                        className={`h-4 w-4 ${
                          watchlistSet.has(selectedItem.itemId) ? 'fill-current' : ''
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectorDismissed(true)}
                      aria-label="Close inspector"
                      className="rounded-md p-1.5 text-ink-3 hover:bg-veil-strong hover:text-ink"
                      title="Close"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Quote Cards */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-md border border-line bg-inset px-3 py-2">
                    <div className="text-small text-ink-3">Divine</div>
                    <div className="font-mono-num text-title font-semibold text-accent-hi">
                      {formatPrice(selectedItem.priceInDivine)}
                    </div>
                  </div>
                  <div className="rounded-md border border-line bg-inset px-3 py-2">
                    <div className="text-small text-ink-3">Exalted</div>
                    <div className="font-mono-num text-title font-semibold text-ink">
                      {formatPrice(selectedItem.priceInExalted)}
                    </div>
                  </div>
                  <div className="rounded-md border border-line bg-inset px-3 py-2">
                    <div className="text-small text-ink-3">Chaos</div>
                    <div className="font-mono-num text-title font-semibold text-info-hi">
                      {formatPrice(selectedItem.priceInChaos)}
                    </div>
                  </div>
                </div>

                {/* Volume & Depth Strip */}
                <div className="flex items-center justify-between rounded-md border border-line bg-inset px-3 py-2 font-mono-num text-body">
                  <div>
                    <span className="text-ink-3">1h </span>
                    <strong className="text-ink">
                      {formatNumber(selectedItem.volume1hDivine, 1)}D
                    </strong>
                  </div>
                  <div>
                    <span className="text-ink-3">24h </span>
                    <strong className="text-ink">
                      {formatNumber(selectedItem.volume24hDivine, 1)}D
                    </strong>
                  </div>
                  <div>
                    <span className="text-ink-3">Stock </span>
                    <strong className="text-ink-2">
                      {formatNumber(selectedItem.stockLow)}–{formatNumber(selectedItem.stockHigh)}
                    </strong>
                  </div>
                </div>

                {/* Hourly Chart */}
                <div className="rounded-md border border-line bg-inset p-3">
                  <div className="mb-2 text-body font-medium text-ink-3">
                    {t.alva.historyTitle}
                  </div>
                  {historyLoading ? (
                    <div className="flex h-36 items-center justify-center rounded-md bg-ground text-body text-ink-3">
                      <RefreshCw className="mr-2 h-3.5 w-3.5 animate-spin text-accent" />
                      {t.alva.loadingHours}
                    </div>
                  ) : (
                    <AlvaHistoryChart
                      points={itemHistory}
                      refCurrency={refCurrency}
                      locale={locale}
                    />
                  )}
                </div>

                {/* Bidirectional Instant Converter */}
                <div className="rounded-md border border-line bg-inset p-3 text-body">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-body font-medium text-ink-3">
                      {t.alva.converterTitle}
                    </span>
                    <button
                      type="button"
                      onClick={() => setConvertMode((m) => (m === 'sell' ? 'buy' : 'sell'))}
                      className="nx-btn flex items-center gap-1 px-2 py-0.5 text-small"
                    >
                      <ArrowLeftRight className="h-3 w-3 text-accent" />
                      {convertMode === 'sell' ? t.alva.converterSell : t.alva.converterBuy}
                    </button>
                  </div>

                  <div className="mb-2.5 flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={convertQty}
                      onChange={(e) => setConvertQty(e.target.value)}
                      className="nx-input h-8 w-24 px-2.5 font-mono-num text-body font-semibold"
                    />
                    <span className="font-mono-num text-body text-ink-3">
                      {convertMode === 'sell' ? '×' : currencyLabel(refCurrency)}
                    </span>
                    <div className="ml-auto flex gap-1">
                      {[1, 10, 50, 100].map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => setConvertQty(String(q))}
                          className="nx-btn px-2 py-0.5 font-mono-num text-small"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>

                  {convertMode === 'sell' ? (
                    <div className="grid grid-cols-3 gap-1.5 text-center font-mono-num text-body">
                      <div className="rounded-md bg-raised py-1.5">
                        <div className="font-semibold text-accent-hi">
                          {formatPrice((selectedItem.priceInDivine || 0) * parsedQty)}
                        </div>
                        <div className="text-micro text-ink-3">DIV</div>
                      </div>
                      <div className="rounded-md bg-raised py-1.5">
                        <div className="font-semibold text-ink">
                          {formatPrice((selectedItem.priceInExalted || 0) * parsedQty)}
                        </div>
                        <div className="text-micro text-ink-3">EX</div>
                      </div>
                      <div className="rounded-md bg-raised py-1.5">
                        <div className="font-semibold text-info-hi">
                          {formatPrice((selectedItem.priceInChaos || 0) * parsedQty)}
                        </div>
                        <div className="text-micro text-ink-3">CHAOS</div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between rounded-md bg-raised px-3 py-2 font-mono-num text-body">
                      <span className="font-sans text-body text-ink-3">{t.alva.youGet}:</span>
                      <span className="font-semibold text-gain-hi">
                        {selectedUnitPriceInRef && selectedUnitPriceInRef > 0
                          ? formatPrice(parsedQty / selectedUnitPriceInRef)
                          : '—'}{' '}
                        <span className="font-sans text-body font-normal text-ink-2">
                          {getLocalizedItemName(selectedItem, locale)}
                        </span>
                      </span>
                    </div>
                  )}
                </div>

                {/* Top Active Pairs */}
                {selectedItem.topPairs && selectedItem.topPairs.length > 0 && (
                  <div className="rounded-md border border-line bg-inset p-3 text-body">
                    <div className="mb-2 text-body font-medium text-ink-3">
                      {t.alva.topPairsTitle}
                    </div>
                    <div className="space-y-1">
                      {selectedItem.topPairs.map((pair) => {
                        const counter = catalogCache(pair.counterItemId);
                        const isListed = overviewItemIdSet.has(pair.counterItemId);
                        return (
                          <button
                            key={pair.counterItemId}
                            type="button"
                            disabled={!isListed}
                            onClick={() => {
                              if (isListed) setSelectedItemId(pair.counterItemId);
                            }}
                            title={
                              isListed
                                ? undefined
                                : locale === 'fr'
                                  ? 'Objet non coté individuellement sur ce créneau'
                                  : 'Counter item not individually listed in this window'
                            }
                            className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors ${
                              isListed
                                ? 'hover:bg-veil'
                                : 'cursor-default opacity-65'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              {counter.icon && (
                                <img
                                  src={counter.icon}
                                  alt=""
                                  className="h-4 w-4 shrink-0 object-contain"
                                />
                              )}
                              <span className="truncate text-ink">
                                {getLocalizedItemName(counter, locale)}
                              </span>
                            </span>
                            <span className="shrink-0 font-mono-num text-small">
                              <strong className="text-ink">
                                {formatPrice(pair.vwapCounterPerItem)}
                              </strong>{' '}
                              <span className="text-ink-3">
                                · {formatNumber(pair.volume1hDivine, 1)}D
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Inline Price Alert Builder */}
                <div className="rounded-md border border-line bg-inset p-3 text-body">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-body font-medium text-ink-3">
                      {t.alva.createAlert} ({currencyLabel(refCurrency)})
                    </span>
                    <div className="flex items-center gap-1">
                      {([-10, -5, 5, 10] as const).map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          disabled={!selectedUnitPriceInRef || selectedUnitPriceInRef <= 0}
                          onClick={() => applyAlertPreset(pct)}
                          title={
                            locale === 'fr'
                              ? `Définir une alerte à ${pct > 0 ? `+${pct}` : pct}% du cours actuel`
                              : `Set alert at ${pct > 0 ? `+${pct}` : pct}% from live price`
                          }
                          className={`rounded border px-1.5 py-0.5 font-mono-num text-micro font-medium transition-colors disabled:opacity-40 ${
                            pct < 0
                              ? 'border-gain/30 bg-gain/10 text-gain-hi hover:border-gain/55'
                              : 'border-warn/30 bg-warn/10 text-warn-hi hover:border-warn/55'
                          }`}
                        >
                          {pct > 0 ? `+${pct}%` : `${pct}%`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={alertDir}
                      onChange={(e) => setAlertDir(e.target.value as AlertDirection)}
                      className="nx-select h-8 shrink-0 px-2 text-body"
                    >
                      <option value="below">≤ {t.alerts.below}</option>
                      <option value="above">≥ {t.alerts.above}</option>
                    </select>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={alertThreshold}
                      onChange={(e) => setAlertThreshold(e.target.value)}
                      className="nx-input h-8 min-w-0 flex-1 px-2 font-mono-num text-body"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const v = Number(alertThreshold);
                        if (Number.isFinite(v) && v > 0) {
                          void Promise.resolve(
                            onCreatePriceAlert(selectedItem.itemId, refCurrency, alertDir, v)
                          ).then((ok) => {
                            if (ok !== false) {
                              setAlertSavedFlash(true);
                              if (alertFlashTimerRef.current !== null) {
                                window.clearTimeout(alertFlashTimerRef.current);
                              }
                              alertFlashTimerRef.current = window.setTimeout(() => {
                                setAlertSavedFlash(false);
                                alertFlashTimerRef.current = null;
                              }, 1800);
                            }
                          });
                        }
                      }}
                      className="nx-btn-primary flex h-8 shrink-0 items-center gap-1 px-2.5 text-body"
                    >
                      {alertSavedFlash ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <BellPlus className="h-3.5 w-3.5" />
                      )}
                      {alertSavedFlash ? t.settings.saved : t.alva.setBtn}
                    </button>
                  </div>

                  {alertDeltaPct !== null && selectedUnitPriceInRef !== null && (
                    <div
                      className={`mt-1.5 font-mono-num text-micro ${
                        alertTriggersImmediately ? 'text-warn-hi' : 'text-ink-3'
                      }`}
                    >
                      {alertTriggersImmediately
                        ? locale === 'fr'
                          ? `Seuil déjà atteint au cours actuel (${formatPrice(selectedUnitPriceInRef)} ${currencyLabel(refCurrency)})`
                          : `Already triggered at live price (${formatPrice(selectedUnitPriceInRef)} ${currencyLabel(refCurrency)})`
                        : locale === 'fr'
                          ? `Cible : ${alertDeltaPct >= 0 ? '+' : ''}${alertDeltaPct.toFixed(1)}% vs cours actuel (${formatPrice(selectedUnitPriceInRef)})`
                          : `Target: ${alertDeltaPct >= 0 ? '+' : ''}${alertDeltaPct.toFixed(1)}% vs live (${formatPrice(selectedUnitPriceInRef)})`}
                    </div>
                  )}

                  {selectedItemAlerts.length > 0 && (
                    <div className="mt-2.5 space-y-1">
                      <div className="text-small text-ink-3">
                        {t.alva.activeItemAlerts} ({selectedItemAlerts.length})
                      </div>
                      {selectedItemAlerts.map((a) => (
                        <div
                          key={a.id}
                          className="flex items-center justify-between rounded-md border border-line bg-surface px-2.5 py-1.5 font-mono-num text-body"
                        >
                          <span className="text-ink-2">
                            {a.direction === 'above' ? '≥' : '≤'}{' '}
                            <strong className="text-ink">
                              {a.threshold} {currencyLabel(a.refCurrency)}
                            </strong>
                          </span>
                          <button
                            type="button"
                            aria-label="Remove alert"
                            onClick={() => onRemovePriceAlert(a.id)}
                            className="p-0.5 text-ink-3 hover:text-loss"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </aside>
            )}
          </div>
        ) : subTab === 'spreads' ? (
          <div className="flex h-full flex-col overflow-hidden rounded-lg border border-line bg-surface">
            <div className="flex shrink-0 items-center gap-2 border-b border-line bg-bar px-4 py-2 text-body text-ink-3">
              <Info className="h-3.5 w-3.5 shrink-0 text-accent" />
              <span>
                {locale === 'fr'
                  ? 'Un spread élevé indique un écart important entre achats bas et ventes hautes chez Alva (VWAP = prix moyen pondéré par le volume).'
                  : 'High Spread % means a wide gap between hourly low buys and high sells on Alva (VWAP = volume-weighted average price).'}
              </span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {filteredSpreads.length === 0 ? (
                <div className="p-8 text-center text-body text-ink-3">{t.alva.noSpreads}</div>
              ) : (
                <>
                  <table className="w-full border-collapse text-left text-body">
                    <thead className="sticky top-0 z-10 border-b border-line bg-raised text-body text-ink-3">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">{t.alva.pair}</th>
                        <th className="px-3 py-2.5 text-right font-medium">{t.alva.vwap}</th>
                        <th className="px-3 py-2.5 text-right font-medium">{t.alva.range}</th>
                        <th
                          aria-sort={
                            spreadSort === 'spread'
                              ? spreadSortDesc
                                ? 'descending'
                                : 'ascending'
                              : 'none'
                          }
                          className="px-3 py-2.5 text-right font-medium"
                        >
                          <button
                            type="button"
                            onClick={() => toggleSpreadSort('spread')}
                            className="inline-flex items-center hover:text-ink"
                          >
                            {t.alva.spreadPct}
                            {sortArrow(spreadSort === 'spread', spreadSortDesc)}
                          </button>
                        </th>
                        <th
                          aria-sort={
                            spreadSort === 'volume'
                              ? spreadSortDesc
                                ? 'descending'
                                : 'ascending'
                              : 'none'
                          }
                          className="px-3 py-2.5 text-right font-medium"
                        >
                          <button
                            type="button"
                            onClick={() => toggleSpreadSort('volume')}
                            className="inline-flex items-center hover:text-ink"
                          >
                            {t.alva.volume1h}
                            {sortArrow(spreadSort === 'volume', spreadSortDesc)}
                          </button>
                        </th>
                        <th
                          aria-sort={
                            spreadSort === 'stock'
                              ? spreadSortDesc
                                ? 'descending'
                                : 'ascending'
                              : 'none'
                          }
                          className="px-4 py-2.5 text-right font-medium"
                        >
                          <button
                            type="button"
                            onClick={() => toggleSpreadSort('stock')}
                            className="inline-flex items-center hover:text-ink"
                          >
                            {t.alva.liquidity}
                            {sortArrow(spreadSort === 'stock', spreadSortDesc)}
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {filteredSpreads.slice(0, spreadLimit).map((s) => (
                        <tr
                          key={s.marketId}
                          className="h-[38px] hover:bg-veil"
                        >
                          <td className="px-4 py-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              {renderItemInline(s.itemA)}
                              <span className="font-mono-num text-ink-3">↔</span>
                              {renderItemInline(s.itemB)}
                              {s.isOutlierClipped && (
                                <span className="rounded border border-warn/40 bg-warn/12 px-1.5 py-0.5 font-mono-num text-micro text-warn-hi">
                                  {t.alva.clippedNote}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono-num text-ink">
                            {formatPrice(s.vwapBPerA)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono-num text-ink-3">
                            {formatPrice(s.lowBPerA)} / {formatPrice(s.highBPerA)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono-num font-semibold text-accent-hi">
                            +{s.spreadPct.toFixed(1)}%
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono-num text-ink-2">
                            {formatNumber(s.volumeDivine, 1)} D
                          </td>
                          <td className="px-4 py-1.5 text-right font-mono-num text-ink-3">
                            {formatNumber(s.minStockA)} / {formatNumber(s.minStockB)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {filteredSpreads.length > spreadLimit && (
                    <div className="flex items-center justify-between border-t border-line bg-raised px-4 py-2.5 text-body text-ink-3">
                      <span>
                        {t.alva.showingOf} {spreadLimit} {t.alva.of} {filteredSpreads.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSpreadLimit((n) => n + 60)}
                        className="nx-btn-primary px-3 py-1 text-body"
                      >
                        +60
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ) : subTab === 'arbitrage' ? (
          <div className="flex h-full flex-col overflow-hidden rounded-lg border border-line bg-surface">
            <div className="flex shrink-0 items-center gap-2 border-b border-line bg-bar px-4 py-2 text-body text-ink-3">
              <Info className="h-3.5 w-3.5 shrink-0 text-accent" />
              <span>{t.alva.arbDisclaimer}</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
              {filteredTriangular.length === 0 ? (
                <div className="p-8 text-center text-body text-ink-3">{t.alva.noArbitrage}</div>
              ) : (
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {filteredTriangular.slice(0, arbLimit).map((arb) => {
                    const startAmt = getLoopStartAmount(arb.path[0]);
                    const leg1Out = startAmt * arb.stepRates[0];
                    const leg2Out = leg1Out * arb.stepRates[1];
                    const endAmt = leg2Out * arb.stepRates[2];
                    const netDiv = (simCapitalDiv * arb.estimatedProfitPct) / 100;

                    return (
                      <div
                        key={arb.id}
                        className="rounded-lg border border-line bg-inset p-3.5 text-body transition-colors hover:border-line-strong"
                      >
                        <div className="mb-2.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="rounded-md border border-gain/40 bg-gain/14 px-2 py-0.5 font-mono-num text-body font-semibold text-gain-hi">
                              +{arb.estimatedProfitPct.toFixed(2)}%
                            </span>
                            <span className="font-mono-num text-body font-semibold text-ink">
                              +{formatPrice(netDiv)} Div
                            </span>
                          </div>
                          <span className="font-mono-num text-small text-ink-3">
                            {t.alva.bottleneckVol}{' '}
                            {formatNumber(arb.bottleneckVolumeDivine, 1)}D · Stock ≥{' '}
                            {formatNumber(arb.bottleneckStockScore)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {renderItemInline(arb.path[0])}
                          <ArrowRight className="h-3 w-3 text-ink-3" />
                          {renderItemInline(arb.path[1])}
                          <ArrowRight className="h-3 w-3 text-ink-3" />
                          {renderItemInline(arb.path[2])}
                          <ArrowRight className="h-3 w-3 text-ink-3" />
                          {renderItemInline(arb.path[3])}
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line pt-2 font-mono-num text-small text-ink-3">
                          <span className="text-ink">{formatPrice(startAmt)}</span>
                          <span className="text-ink-3">→</span>
                          <span>{formatPrice(leg1Out)}</span>
                          <span className="text-ink-3">→</span>
                          <span>{formatPrice(leg2Out)}</span>
                          <span className="text-ink-3">→</span>
                          <span className="font-semibold text-gain-hi">
                            {formatPrice(endAmt)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {filteredTriangular.length > arbLimit && (
                <div className="mt-3 flex items-center justify-between rounded-md border border-line bg-raised px-4 py-2.5 text-body text-ink-3">
                  <span>
                    {t.alva.showingOf} {arbLimit} {t.alva.of} {filteredTriangular.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setArbLimit((n) => n + 40)}
                    className="nx-btn-primary px-3 py-1 text-body"
                  >
                    +40
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <CraftLabPanel
            overview={overview}
            refCurrency={refCurrency}
            league={league}
            locale={locale}
            onInspectItem={handleInspectCraftItem}
          />
        )}
      </div>
    </div>
  );
};
