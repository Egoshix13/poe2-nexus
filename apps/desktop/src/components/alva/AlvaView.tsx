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
  BellPlus,
  Check,
  Info,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { currencyLabel, formatNumber, formatPct, formatPrice } from '../../lib/format';
import { AlvaHistoryChart, Sparkline } from './AlvaCharts';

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
  ) => void;
  onRemovePriceAlert: (id: string) => void;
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
  locale,
}) => {
  const t = getDictionary(locale);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [subTab, setSubTab] = useState<'market' | 'spreads' | 'arbitrage'>('market');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<MarketSortKey>('volume24h');
  const [sortDesc, setSortDesc] = useState(true);
  const [showAllRows, setShowAllRows] = useState(false);

  // Spread scanner controls
  const [minSpreadVol, setMinSpreadVol] = useState(10);
  const [hideClipped, setHideClipped] = useState(false);
  const [spreadSort, setSpreadSort] = useState<SpreadSortKey>('spread');
  const [spreadSortDesc, setSpreadSortDesc] = useState(true);

  // Arbitrage controls
  const [minArbVol, setMinArbVol] = useState(15);
  const [simCapitalDiv, setSimCapitalDiv] = useState(10);
  const [arbSort, setArbSort] = useState<'score' | 'profit' | 'volume'>('score');

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [itemHistory, setItemHistory] = useState<AlvaItemHistoryPoint[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Bidirectional converter & inline alert
  const [convertMode, setConvertMode] = useState<'sell' | 'buy'>('sell');
  const [convertQty, setConvertQty] = useState('1');
  const [alertDir, setAlertDir] = useState<AlertDirection>('below');
  const [alertThreshold, setAlertThreshold] = useState('');
  const [alertSavedFlash, setAlertSavedFlash] = useState(false);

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

  // Keep selected item synced with latest overview payload (no stale object reference across refreshes)
  const selectedItem = useMemo(() => {
    if (!overview?.items?.length) return null;
    if (selectedItemId) {
      const found = overview.items.find((i) => i.itemId === selectedItemId);
      if (found) return found;
    }
    return overview.items[0];
  }, [overview, selectedItemId]);

  useEffect(() => {
    if (!selectedItemId && overview?.items?.length) {
      setSelectedItemId(overview.items[0].itemId);
    }
  }, [overview, selectedItemId]);

  useEffect(() => {
    if (!selectedItem) return;
    const p =
      refCurrency === 'divine'
        ? selectedItem.priceInDivine
        : refCurrency === 'exalted'
          ? selectedItem.priceInExalted
          : selectedItem.priceInChaos;
    setAlertThreshold(p ? Number(p.toPrecision(4)).toString() : '1');
  }, [selectedItem?.itemId, refCurrency]);

  useEffect(() => {
    if (!selectedItem) return;
    let cancelled = false;
    setHistoryLoading(true);
    onLoadItemHistory(selectedItem.itemId)
      .then((pts) => {
        if (!cancelled) setItemHistory(pts);
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedItem?.itemId, league, hoursWindow, onLoadItemHistory]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of overview?.items || []) {
      counts.set(item.category, (counts.get(item.category) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [overview]);

  // 24h Market Movers (liquid >= 15 Div, realistic <= 400% move) — inspired by poe2scout & poe.ninja!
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

  const getPriceInRef = (item: AlvaItemPrice): number | null => {
    if (refCurrency === 'divine') return item.priceInDivine;
    if (refCurrency === 'exalted') return item.priceInExalted;
    return item.priceInChaos;
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (overview?.items || []).filter((item) => {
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
  }, [overview, search, category, sortBy, sortDesc]);

  const visibleItems = showAllRows ? filteredItems : filteredItems.slice(0, 200);

  const filteredSpreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (overview?.spreads || []).filter((s) => {
      if (s.volumeDivine < minSpreadVol) return false;
      if (hideClipped && s.isOutlierClipped) return false;
      if (!q) return true;
      const a = resolveCatalogItem(s.itemA);
      const b = resolveCatalogItem(s.itemB);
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
  }, [overview, minSpreadVol, hideClipped, search, spreadSort, spreadSortDesc]);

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
    active ? <span className="ml-1 text-[#e4c580]">{desc ? '▼' : '▲'}</span> : null;

  const renderItemInline = (metadataId: string) => {
    const info = resolveCatalogItem(metadataId);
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
          <span className="inline-block h-2 w-2 rotate-45 bg-[#c8a258]" />
        )}
        <span className="truncate font-medium text-stone-100">{label}</span>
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

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#070708]">
      {/* Row 1: Single 38px Control Bar */}
      <div className="flex h-[38px] shrink-0 items-stretch justify-between border-b border-white/[0.08] bg-[#0a0a0c] text-[11px]">
        <div className="flex items-stretch">
          {(
            [
              ['market', t.alva.tabMarket, overview?.items.length ?? 0],
              ['spreads', t.alva.tabSpreads, filteredSpreads.length],
              ['arbitrage', t.alva.tabArbitrage, filteredTriangular.length],
            ] as const
          ).map(([id, label, count]) => {
            const active = subTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`relative flex items-center gap-2 border-r border-white/[0.06] px-3.5 text-[10px] font-semibold tracking-[0.1em] uppercase transition-colors ${
                  active
                    ? 'bg-[#121110] text-[#e4c580]'
                    : 'text-stone-400 hover:bg-white/[0.03] hover:text-stone-200'
                }`}
              >
                <span>{label}</span>
                <span className="font-mono-num text-[10px] text-stone-500">{count}</span>
                {active && <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#c8a258]" />}
              </button>
            );
          })}

          {(subTab === 'market' || subTab === 'spreads') && (
            <div className="relative flex items-center border-r border-white/[0.06] px-2">
              <Search className="pointer-events-none absolute left-4 h-3 w-3 text-stone-500" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setSearch('');
                }}
                placeholder={t.alva.searchPlaceholder}
                className="nx-input h-6.5 w-52 pr-6 pl-6.5 text-[11px] placeholder:text-stone-600"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-3.5 text-stone-500 hover:text-stone-200"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )}

          {subTab === 'spreads' && (
            <div className="flex items-center">
              <label className="flex items-center gap-1.5 border-r border-white/[0.06] px-2.5 text-[10px] tracking-wider text-stone-400 uppercase">
                <span>{t.alva.minVolFilter}</span>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={minSpreadVol}
                  onChange={(e) => setMinSpreadVol(Math.max(0, Number(e.target.value)))}
                  className="nx-input h-6 w-14 px-1.5 font-mono-num text-[#e4c580]"
                />
              </label>
              <button
                type="button"
                onClick={() => setHideClipped((v) => !v)}
                className={`mx-2 px-2 py-1 font-mono-num text-[10px] font-semibold uppercase ${
                  hideClipped ? 'nx-btn-gold' : 'nx-btn'
                }`}
              >
                {t.alva.hideClipped}
              </button>
            </div>
          )}

          {subTab === 'arbitrage' && (
            <div className="flex items-center">
              <label className="flex items-center gap-1.5 border-r border-white/[0.06] px-2.5 text-[10px] tracking-wider text-stone-400 uppercase">
                <span>{t.alva.minVolFilter}</span>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={minArbVol}
                  onChange={(e) => setMinArbVol(Math.max(0, Number(e.target.value)))}
                  className="nx-input h-6 w-14 px-1.5 font-mono-num text-[#3db885]"
                />
              </label>
              <label className="flex items-center gap-1.5 border-r border-white/[0.06] px-2.5 text-[10px] tracking-wider text-stone-400 uppercase">
                <span>{t.alva.simCapital}</span>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={simCapitalDiv}
                  onChange={(e) => setSimCapitalDiv(Math.max(1, Number(e.target.value)))}
                  className="nx-input h-6 w-14 px-1.5 font-mono-num text-[#e4c580]"
                />
              </label>
              <div className="flex items-center gap-1 px-2">
                {(['score', 'profit', 'volume'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setArbSort(k)}
                    className={`px-2 py-0.5 font-mono-num text-[9px] font-semibold uppercase ${
                      arbSort === k ? 'nx-btn-gold' : 'nx-btn'
                    }`}
                  >
                    {k === 'profit' ? t.alva.sortProfit : k === 'volume' ? t.alva.sortVolume : 'AUTO'}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 px-2.5">
          <select
            value={league}
            onChange={(e) => onLeagueChange(e.target.value as AlvaLeague)}
            className="nx-select h-6.5 px-2 text-[11px] font-medium text-[#e4c580]"
          >
            {ALVA_LEAGUES.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <div className="flex border border-white/[0.12] bg-[#070708]">
            {(['divine', 'exalted', 'chaos'] as const).map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => onRefCurrencyChange(cur)}
                className={`px-2 py-1 font-mono-num text-[10px] font-semibold uppercase transition-colors ${
                  refCurrency === cur
                    ? 'bg-[#c8a258]/25 text-[#e4c580]'
                    : 'text-stone-500 hover:text-stone-200'
                }`}
              >
                {currencyLabel(cur)}
              </button>
            ))}
          </div>

          <select
            value={hoursWindow}
            onChange={(e) => onHoursWindowChange(Number(e.target.value))}
            className="nx-select h-6.5 px-2 font-mono-num text-[10px]"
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
            className="nx-btn-gold flex h-6.5 w-6.5 items-center justify-center disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Row 2: 1-Click Category Strip */}
      {subTab === 'market' && (
        <div className="flex flex-wrap shrink-0 items-stretch border-b border-white/[0.08] bg-[#08080a] text-[10px]">
          <button
            type="button"
            onClick={() => {
              setCategory('ALL');
              setShowAllRows(false);
            }}
            className={`shrink-0 border-r border-white/[0.06] px-2.5 py-1.5 font-mono-num font-semibold tracking-wider uppercase transition-colors ${
              category === 'ALL'
                ? 'bg-[#c8a258]/18 text-[#e4c580]'
                : 'text-stone-500 hover:bg-white/[0.03] hover:text-stone-200'
            }`}
          >
            {t.alva.allCategories.toUpperCase()} ({overview?.items.length ?? 0})
          </button>
          {categories.map(([cat, count]) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategory(cat);
                setShowAllRows(false);
              }}
              className={`shrink-0 border-r border-white/[0.06] px-2.5 py-1.5 font-mono-num tracking-wider uppercase transition-colors ${
                category === cat
                  ? 'bg-[#c8a258]/18 font-semibold text-[#e4c580]'
                  : 'text-stone-400 hover:bg-white/[0.03] hover:text-stone-200'
              }`}
            >
              {cat} <span className="text-stone-600">{count}</span>
            </button>
          ))}
        </div>
      )}

      {/* Row 2.5: 24h Liquid Market Movers Strip (Top Gainers & Top Losers) */}
      {subTab === 'market' &&
        (marketMovers.gainers.length > 0 || marketMovers.losers.length > 0) && (
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-white/[0.07] bg-[#09090b] px-3 py-1 font-mono-num text-[10px]">
            {marketMovers.gainers.length > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="text-[9px] font-semibold tracking-wider text-emerald-400 uppercase">
                  {locale === 'fr' ? 'Hausses 24h' : '24h Gainers'}:
                </span>
                {marketMovers.gainers.map((item) => {
                  const label = getLocalizedItemName(resolveCatalogItem(item.itemId), locale);
                  return (
                    <button
                      key={item.itemId}
                      type="button"
                      onClick={() => setSelectedItemId(item.itemId)}
                      className="flex items-center gap-1 border border-emerald-500/25 bg-emerald-950/30 px-1.5 py-0.5 text-stone-200 hover:border-emerald-400"
                    >
                      <span className="max-w-[115px] truncate font-sans">{label}</span>
                      <span className="font-semibold text-emerald-300">
                        +{(item.change24hPct ?? 0).toFixed(1)}%
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {marketMovers.losers.length > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="text-[9px] font-semibold tracking-wider text-rose-400 uppercase">
                  {locale === 'fr' ? 'Baisses 24h' : '24h Losers'}:
                </span>
                {marketMovers.losers.map((item) => {
                  const label = getLocalizedItemName(resolveCatalogItem(item.itemId), locale);
                  return (
                    <button
                      key={item.itemId}
                      type="button"
                      onClick={() => setSelectedItemId(item.itemId)}
                      className="flex items-center gap-1 border border-rose-500/25 bg-rose-950/30 px-1.5 py-0.5 text-stone-200 hover:border-rose-400"
                    >
                      <span className="max-w-[115px] truncate font-sans">{label}</span>
                      <span className="font-semibold text-rose-300">
                        {(item.change24hPct ?? 0).toFixed(1)}%
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

      {error && (
        <div className="flex items-center justify-between border-b border-[#d94848]/50 bg-[#1a0a0c] px-3 py-1.5 text-[11px] text-rose-200">
          <span className="truncate">{error}</span>
          <button
            type="button"
            onClick={onRefresh}
            className="ml-3 shrink-0 border border-rose-400/50 px-2 py-0.5 font-mono-num text-[10px] uppercase hover:bg-rose-500/20"
          >
            {t.app.retry}
          </button>
        </div>
      )}

      {/* Main Content */}
      <div className="min-h-0 flex-1 overflow-hidden">
        {loading && !overview ? (
          <div className="flex h-full items-center justify-center font-mono-num text-xs text-[#c8a258]">
            <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
            {t.alva.loadingHours}
          </div>
        ) : subTab === 'market' ? (
          <div className="flex h-full w-full overflow-hidden">
            {/* Dense Market Table */}
            <div className="min-w-0 flex-1 overflow-y-auto">
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="sticky top-0 z-10 border-b border-white/[0.1] bg-[#0a0a0c] font-mono-num text-[10px] tracking-wider text-stone-500 uppercase">
                  <tr>
                    <th className="px-3 py-2 font-medium">{t.alva.item}</th>
                    <th
                      onClick={() => toggleSort('price')}
                      className="cursor-pointer px-3 py-2 text-right font-medium hover:text-[#e4c580]"
                    >
                      {t.alva.price} ({currencyLabel(refCurrency)})
                      {sortArrow(sortBy === 'price', sortDesc)}
                    </th>
                    <th
                      onClick={() => toggleSort('change24h')}
                      className="cursor-pointer px-3 py-2 text-right font-medium hover:text-[#e4c580]"
                    >
                      {t.alva.change24h}
                      {sortArrow(sortBy === 'change24h', sortDesc)}
                    </th>
                    <th
                      onClick={() => toggleSort('volume24h')}
                      className="cursor-pointer px-3 py-2 text-right font-medium hover:text-[#e4c580]"
                    >
                      {t.alva.volume24h}
                      {sortArrow(sortBy === 'volume24h', sortDesc)}
                    </th>
                    <th
                      onClick={() => toggleSort('stock')}
                      className="cursor-pointer px-3 py-2 text-right font-medium hover:text-[#e4c580]"
                    >
                      {t.alva.stock}
                      {sortArrow(sortBy === 'stock', sortDesc)}
                    </th>
                    <th className="px-3 py-2 text-center font-medium">{t.alva.trend}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.045]">
                  {visibleItems.map((item) => {
                    const price = getPriceInRef(item);
                    const isSel = selectedItem?.itemId === item.itemId;
                    const pos = item.change24hPct === null ? null : item.change24hPct >= 0;

                    return (
                      <tr
                        key={item.itemId}
                        onClick={() => setSelectedItemId(item.itemId)}
                        className={`h-[34px] cursor-pointer transition-colors ${
                          isSel
                            ? 'bg-[#c8a258]/14 shadow-[inset_2px_0_0_#c8a258]'
                            : 'hover:bg-white/[0.03]'
                        }`}
                      >
                        <td className="px-3 py-1">
                          <div className="flex items-center gap-2">
                            {item.icon ? (
                              <img
                                src={item.icon}
                                alt=""
                                className="h-5 w-5 shrink-0 object-contain"
                                loading="lazy"
                              />
                            ) : (
                              <span className="inline-block h-2 w-2 rotate-45 bg-[#c8a258]" />
                            )}
                            <span className="truncate font-medium text-stone-100">
                              {getLocalizedItemName(item, locale)}
                            </span>
                            <span className="hidden font-mono-num text-[9px] text-stone-600 uppercase xl:inline">
                              {item.category}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-1 text-right font-mono-num font-semibold text-[#e4c580]">
                          {formatPrice(price)}
                        </td>
                        <td
                          className={`px-3 py-1 text-right font-mono-num ${
                            pos === true
                              ? 'text-[#3db885]'
                              : pos === false
                                ? 'text-[#d94848]'
                                : 'text-stone-600'
                          }`}
                        >
                          {formatPct(item.change24hPct)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1 text-right font-mono-num text-stone-300">
                          {formatNumber(item.volume24hDivine, 1)}{' '}
                          <span className="text-stone-600">D</span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-1 text-right font-mono-num text-stone-400">
                          {formatNumber(item.stockHigh)}
                        </td>
                        <td className="px-3 py-1 text-center">
                          <div className="inline-flex justify-center">
                            <Sparkline values={item.sparkline} positive={pos} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {filteredItems.length > visibleItems.length && (
                <div className="flex items-center justify-between border-t border-white/[0.08] bg-[#0a0a0c] px-3 py-2 font-mono-num text-[10px] text-stone-400">
                  <span>
                    {t.alva.showingOf} {visibleItems.length} {t.alva.of} {filteredItems.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAllRows(true)}
                    className="nx-btn-gold px-2.5 py-1 text-[10px] uppercase"
                  >
                    {t.alva.showAll} ({filteredItems.length})
                  </button>
                </div>
              )}
            </div>

            {/* Right Edge-to-Edge Item Inspector */}
            {selectedItem && (
              <aside className="flex w-[380px] shrink-0 flex-col overflow-y-auto border-l border-[#c8a258]/25 bg-[#0a0a0c]">
                {/* Header */}
                <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {selectedItem.icon && (
                      <img
                        src={selectedItem.icon}
                        alt=""
                        className="h-8 w-8 shrink-0 border border-[#c8a258]/30 bg-[#070708] p-1 object-contain"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="truncate font-display text-xs font-bold text-[#e4c580] uppercase">
                        {getLocalizedItemName(selectedItem, locale)}
                      </div>
                      <div className="font-mono-num text-[10px] text-stone-500 uppercase">
                        {selectedItem.category} · {selectedItem.pairCount} {t.alva.pairs}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedItemId(null)}
                    className="p-1 text-stone-500 hover:text-stone-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Quote Matrix */}
                <div className="grid grid-cols-3 border-b border-white/[0.08] bg-[#070708]">
                  <div className="border-r border-white/[0.08] px-3 py-2">
                    <div className="font-mono-num text-[9px] text-stone-500 uppercase">DIVINE</div>
                    <div className="font-mono-num text-sm font-semibold text-[#e4c580]">
                      {formatPrice(selectedItem.priceInDivine)}
                    </div>
                  </div>
                  <div className="border-r border-white/[0.08] px-3 py-2">
                    <div className="font-mono-num text-[9px] text-stone-500 uppercase">EXALTED</div>
                    <div className="font-mono-num text-sm font-semibold text-stone-100">
                      {formatPrice(selectedItem.priceInExalted)}
                    </div>
                  </div>
                  <div className="px-3 py-2">
                    <div className="font-mono-num text-[9px] text-stone-500 uppercase">CHAOS</div>
                    <div className="font-mono-num text-sm font-semibold text-[#5bb8e8]">
                      {formatPrice(selectedItem.priceInChaos)}
                    </div>
                  </div>
                </div>

                {/* Volume & Depth Strip */}
                <div className="grid grid-cols-3 border-b border-white/[0.08] bg-[#09090b] font-mono-num text-[10px]">
                  <div className="border-r border-white/[0.06] px-3 py-1.5">
                    <span className="text-stone-500">1H </span>
                    <strong className="text-stone-200">{formatNumber(selectedItem.volume1hDivine, 1)}D</strong>
                  </div>
                  <div className="border-r border-white/[0.06] px-3 py-1.5">
                    <span className="text-stone-500">24H </span>
                    <strong className="text-stone-200">{formatNumber(selectedItem.volume24hDivine, 1)}D</strong>
                  </div>
                  <div className="px-3 py-1.5 text-right">
                    <span className="text-stone-500">STK </span>
                    <strong className="text-stone-300">
                      {formatNumber(selectedItem.stockLow)}–{formatNumber(selectedItem.stockHigh)}
                    </strong>
                  </div>
                </div>

                {/* Hourly Chart */}
                <div className="border-b border-white/[0.08] p-3.5">
                  <div className="mb-2 font-mono-num text-[10px] tracking-widest text-stone-500 uppercase">
                    {t.alva.historyTitle}
                  </div>
                  {historyLoading ? (
                    <div className="flex h-36 items-center justify-center border border-white/[0.08] bg-[#070708] font-mono-num text-[11px] text-stone-500">
                      <RefreshCw className="mr-2 h-3.5 w-3.5 animate-spin" />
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
                <div className="border-b border-white/[0.08] p-3.5 text-[11px]">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="font-mono-num text-[10px] tracking-widest text-stone-500 uppercase">
                      {t.alva.converterTitle}
                    </span>
                    <button
                      type="button"
                      onClick={() => setConvertMode((m) => (m === 'sell' ? 'buy' : 'sell'))}
                      className="nx-btn flex items-center gap-1 px-2 py-0.5 font-mono-num text-[9px] uppercase"
                    >
                      <ArrowLeftRight className="h-2.5 w-2.5 text-[#c8a258]" />
                      {convertMode === 'sell' ? t.alva.converterSell : t.alva.converterBuy}
                    </button>
                  </div>

                  <div className="mb-2 flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={convertQty}
                      onChange={(e) => setConvertQty(e.target.value)}
                      className="nx-input h-7.5 w-24 px-2 font-mono-num text-xs font-semibold text-[#e4c580]"
                    />
                    <span className="font-mono-num text-[10px] text-stone-400">
                      {convertMode === 'sell' ? '×' : currencyLabel(refCurrency)}
                    </span>
                    <div className="ml-auto flex gap-1">
                      {[1, 10, 50, 100].map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => setConvertQty(String(q))}
                          className="nx-btn px-1.5 py-0.5 font-mono-num text-[9px]"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>

                  {convertMode === 'sell' ? (
                    <div className="grid grid-cols-3 border border-white/[0.08] bg-[#070708] text-center font-mono-num text-[10px]">
                      <div className="border-r border-white/[0.06] py-1.5">
                        <div className="text-[#e4c580]">
                          {formatPrice((selectedItem.priceInDivine || 0) * parsedQty)}
                        </div>
                        <div className="text-[8px] text-stone-500">DIV</div>
                      </div>
                      <div className="border-r border-white/[0.06] py-1.5">
                        <div className="text-stone-200">
                          {formatPrice((selectedItem.priceInExalted || 0) * parsedQty)}
                        </div>
                        <div className="text-[8px] text-stone-500">EX</div>
                      </div>
                      <div className="py-1.5">
                        <div className="text-[#5bb8e8]">
                          {formatPrice((selectedItem.priceInChaos || 0) * parsedQty)}
                        </div>
                        <div className="text-[8px] text-stone-500">CHAOS</div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between border border-white/[0.08] bg-[#070708] px-3 py-2 font-mono-num text-xs">
                      <span className="text-[10px] text-stone-400">{t.alva.youGet}:</span>
                      <span className="font-semibold text-[#3db885]">
                        {selectedUnitPriceInRef && selectedUnitPriceInRef > 0
                          ? formatPrice(parsedQty / selectedUnitPriceInRef)
                          : '—'}{' '}
                        <span className="text-[10px] text-stone-300">
                          {getLocalizedItemName(selectedItem, locale)}
                        </span>
                      </span>
                    </div>
                  )}
                </div>

                {/* Top Active Pairs (1h) */}
                {selectedItem.topPairs && selectedItem.topPairs.length > 0 && (
                  <div className="border-b border-white/[0.08] p-3.5 text-[11px]">
                    <div className="mb-2 font-mono-num text-[10px] tracking-widest text-stone-500 uppercase">
                      {t.alva.topPairsTitle}
                    </div>
                    <div className="divide-y divide-white/[0.05] border border-white/[0.08] bg-[#070708]">
                      {selectedItem.topPairs.map((pair) => {
                        const counter = resolveCatalogItem(pair.counterItemId);
                        return (
                          <button
                            key={pair.counterItemId}
                            type="button"
                            onClick={() => setSelectedItemId(pair.counterItemId)}
                            className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-white/[0.04]"
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              {counter.icon && (
                                <img
                                  src={counter.icon}
                                  alt=""
                                  className="h-4 w-4 shrink-0 object-contain"
                                />
                              )}
                              <span className="truncate text-stone-200">
                                {getLocalizedItemName(counter, locale)}
                              </span>
                            </span>
                            <span className="shrink-0 font-mono-num text-[10px]">
                              <strong className="text-[#e4c580]">
                                {formatPrice(pair.vwapCounterPerItem)}
                              </strong>{' '}
                              <span className="text-stone-500">
                                · {formatNumber(pair.volume1hDivine, 1)}D
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Inline Price Alert Builder + Existing Alerts on this Item */}
                <div className="p-3.5 text-[11px]">
                  <div className="mb-2 font-mono-num text-[10px] tracking-widest text-stone-500 uppercase">
                    {t.alva.createAlert} ({currencyLabel(refCurrency)})
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={alertDir}
                      onChange={(e) => setAlertDir(e.target.value as AlertDirection)}
                      className="nx-select h-8 shrink-0 px-2 text-[11px]"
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
                      className="nx-input h-8 min-w-0 flex-1 px-2 font-mono-num text-xs text-[#e4c580]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const v = Number(alertThreshold);
                        if (Number.isFinite(v) && v > 0) {
                          onCreatePriceAlert(selectedItem.itemId, refCurrency, alertDir, v);
                          setAlertSavedFlash(true);
                          setTimeout(() => setAlertSavedFlash(false), 1800);
                        }
                      }}
                      className="nx-btn-gold flex h-8 shrink-0 items-center gap-1 px-2.5 text-[10px] font-semibold tracking-wider uppercase"
                    >
                      {alertSavedFlash ? (
                        <Check className="h-3.5 w-3.5 text-[#3db885]" />
                      ) : (
                        <BellPlus className="h-3.5 w-3.5" />
                      )}
                      {alertSavedFlash ? t.settings.saved : t.alva.setBtn}
                    </button>
                  </div>

                  {selectedItemAlerts.length > 0 && (
                    <div className="mt-2.5 space-y-1">
                      <div className="font-mono-num text-[9px] tracking-wider text-stone-500 uppercase">
                        {t.alva.activeItemAlerts} ({selectedItemAlerts.length})
                      </div>
                      {selectedItemAlerts.map((a) => (
                        <div
                          key={a.id}
                          className="flex items-center justify-between border border-white/[0.08] bg-[#070708] px-2.5 py-1 font-mono-num text-[10px]"
                        >
                          <span className="text-stone-300">
                            {a.direction === 'above' ? '≥' : '≤'}{' '}
                            <strong className="text-[#e4c580]">
                              {a.threshold} {currencyLabel(a.refCurrency)}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => onRemovePriceAlert(a.id)}
                            className="p-0.5 text-stone-500 hover:text-[#d94848]"
                          >
                            <Trash2 className="h-3 w-3" />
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
          <div className="h-full overflow-y-auto">
            <div className="flex items-center gap-2 border-b border-white/[0.08] bg-[#0b0a0c] px-3 py-1.5 text-[11px] text-stone-400">
              <Info className="h-3.5 w-3.5 shrink-0 text-[#c8a258]" />
              <span>
                {locale === 'fr'
                  ? 'Astuce débutant : un Spread élevé montre un gros écart entre les achats bas et ventes hautes de l’heure chez Alva (VWAP = prix moyen réel pondéré par le volume).'
                  : 'Beginner tip: High Spread % means a wide gap between hourly low buys and high sells on Alva (VWAP = true volume-weighted average price).'}
              </span>
            </div>
            {filteredSpreads.length === 0 ? (
              <div className="p-8 text-center font-mono-num text-xs text-stone-500">
                {t.alva.noSpreads}
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="sticky top-0 z-10 border-b border-white/[0.1] bg-[#0a0a0c] font-mono-num text-[10px] tracking-wider text-stone-500 uppercase">
                  <tr>
                    <th className="px-3 py-2 font-medium">{t.alva.pair}</th>
                    <th className="px-3 py-2 text-right font-medium">{t.alva.vwap}</th>
                    <th className="px-3 py-2 text-right font-medium">{t.alva.range}</th>
                    <th
                      onClick={() => toggleSpreadSort('spread')}
                      className="cursor-pointer px-3 py-2 text-right font-medium hover:text-[#e4c580]"
                    >
                      {t.alva.spreadPct}
                      {sortArrow(spreadSort === 'spread', spreadSortDesc)}
                    </th>
                    <th
                      onClick={() => toggleSpreadSort('volume')}
                      className="cursor-pointer px-3 py-2 text-right font-medium hover:text-[#e4c580]"
                    >
                      {t.alva.volume1h}
                      {sortArrow(spreadSort === 'volume', spreadSortDesc)}
                    </th>
                    <th
                      onClick={() => toggleSpreadSort('stock')}
                      className="cursor-pointer px-3 py-2 text-right font-medium hover:text-[#e4c580]"
                    >
                      {t.alva.liquidity}
                      {sortArrow(spreadSort === 'stock', spreadSortDesc)}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.045]">
                  {filteredSpreads.map((s) => (
                    <tr key={s.marketId} className="h-[34px] hover:bg-white/[0.03]">
                      <td className="px-3 py-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {renderItemInline(s.itemA)}
                          <span className="font-mono-num text-stone-600">↔</span>
                          {renderItemInline(s.itemB)}
                          {s.isOutlierClipped && (
                            <span className="border border-[#c8a258]/40 bg-[#c8a258]/10 px-1.5 py-0.5 font-mono-num text-[9px] text-[#e4c580] uppercase">
                              {t.alva.clippedNote}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-1 text-right font-mono-num text-stone-200">
                        {formatPrice(s.vwapBPerA)}
                      </td>
                      <td className="px-3 py-1 text-right font-mono-num text-stone-400">
                        {formatPrice(s.lowBPerA)} / {formatPrice(s.highBPerA)}
                      </td>
                      <td className="px-3 py-1 text-right font-mono-num font-bold text-[#e4c580]">
                        +{s.spreadPct.toFixed(1)}%
                      </td>
                      <td className="px-3 py-1 text-right font-mono-num text-stone-200">
                        {formatNumber(s.volumeDivine, 1)} D
                      </td>
                      <td className="px-3 py-1 text-right font-mono-num text-stone-400">
                        {formatNumber(s.minStockA)} / {formatNumber(s.minStockB)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="flex h-full flex-col overflow-hidden">
            <div className="flex items-center gap-2 border-b border-white/[0.06] bg-[#09090b] px-3 py-1.5 text-[10px] text-stone-400">
              <Info className="h-3.5 w-3.5 shrink-0 text-[#c8a258]" />
              <span>{t.alva.arbDisclaimer}</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {filteredTriangular.length === 0 ? (
                <div className="p-8 text-center font-mono-num text-xs text-stone-500">
                  {t.alva.noArbitrage}
                </div>
              ) : (
                <div className="grid grid-cols-1 divide-y divide-white/[0.06] lg:grid-cols-2 lg:divide-y-0">
                  {filteredTriangular.map((arb) => {
                    const startAmt = getLoopStartAmount(arb.path[0]);
                    const leg1Out = startAmt * arb.stepRates[0];
                    const leg2Out = leg1Out * arb.stepRates[1];
                    const endAmt = leg2Out * arb.stepRates[2];
                    const netDiv = (simCapitalDiv * arb.estimatedProfitPct) / 100;

                    return (
                      <div
                        key={arb.id}
                        className="border-r border-b border-white/[0.06] bg-[#09090b] p-3 text-[11px] transition-colors hover:bg-[#0e0e11]"
                      >
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="border border-[#3db885]/50 bg-[#3db885]/15 px-2 py-0.5 font-mono-num text-xs font-bold text-[#3db885]">
                              +{arb.estimatedProfitPct.toFixed(2)}%
                            </span>
                            <span className="font-mono-num text-xs font-semibold text-[#e4c580]">
                              +{formatPrice(netDiv)} Div
                            </span>
                          </div>
                          <span className="font-mono-num text-[10px] text-stone-500">
                            {t.alva.bottleneckVol.toUpperCase()}{' '}
                            {formatNumber(arb.bottleneckVolumeDivine, 1)}D · STOCK ≥{' '}
                            {formatNumber(arb.bottleneckStockScore)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {renderItemInline(arb.path[0])}
                          <ArrowRight className="h-3 w-3 text-stone-600" />
                          {renderItemInline(arb.path[1])}
                          <ArrowRight className="h-3 w-3 text-stone-600" />
                          {renderItemInline(arb.path[2])}
                          <ArrowRight className="h-3 w-3 text-stone-600" />
                          {renderItemInline(arb.path[3])}
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-white/[0.05] pt-1.5 font-mono-num text-[10px] text-stone-400">
                          <span className="text-stone-200">{formatPrice(startAmt)}</span>
                          <span className="text-stone-600">→</span>
                          <span>{formatPrice(leg1Out)}</span>
                          <span className="text-stone-600">→</span>
                          <span>{formatPrice(leg2Out)}</span>
                          <span className="text-stone-600">→</span>
                          <span className="font-semibold text-[#3db885]">{formatPrice(endAmt)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
