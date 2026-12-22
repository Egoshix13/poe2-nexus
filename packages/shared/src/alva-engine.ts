import { CORE_CURRENCY_IDS } from './brand.js';
import { resolveFallbackItem } from './catalog-lite.js';
import type {
  AlvaItemHistoryPoint,
  AlvaItemPrice,
  AlvaOverviewPayload,
  CatalogItem,
  RawAlvaMarket,
  SpreadOpportunity,
  TriangularArbitrageOpportunity,
} from './types.js';

export interface HourlyAlvaBatch {
  hourTs: number;
  markets: RawAlvaMarket[];
}

interface PairRateEdge {
  from: string;
  to: string;
  /** How many units of `to` you receive for 1 unit of `from` (VWAP) */
  rate: number;
  volFrom: number;
  volTo: number;
  stockFrom: number;
  stockTo: number;
}

const DIV = CORE_CURRENCY_IDS.divine;
const EXA = CORE_CURRENCY_IDS.exalted;
const CHA = CORE_CURRENCY_IDS.chaos;

function readFiniteNonNeg(obj: Record<string, number> | undefined, key: string): number {
  if (!obj || !Object.prototype.hasOwnProperty.call(obj, key)) return 0;
  const v = obj[key];
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
}

function safeRatio(num: number | undefined, den: number | undefined): number | null {
  if (typeof num !== 'number' || typeof den !== 'number' || num <= 0 || den <= 0 || !Number.isFinite(num) || !Number.isFinite(den)) {
    return null;
  }
  const r = num / den;
  return Number.isFinite(r) && r > 0 ? r : null;
}

/**
 * Extracts hourly VWAP rates between the 3 core anchor currencies (Divine, Exalted, Chaos).
 */
function computeCoreRates(markets: RawAlvaMarket[]): {
  exaltedPerDivine: number;
  chaosPerDivine: number;
  exaltedPerChaos: number;
} {
  let exaPerDiv: number | null = null;
  let chaPerDiv: number | null = null;
  let exaPerCha: number | null = null;

  for (const m of markets) {
    const [a, b] = m.market_pair;
    const va = readFiniteNonNeg(m.volume_traded, a);
    const vb = readFiniteNonNeg(m.volume_traded, b);
    if (va <= 0 || vb <= 0) continue;

    if (exaPerDiv === null && ((a === DIV && b === EXA) || (a === EXA && b === DIV))) {
      exaPerDiv = a === DIV ? safeRatio(vb, va) : safeRatio(va, vb);
    } else if (chaPerDiv === null && ((a === DIV && b === CHA) || (a === CHA && b === DIV))) {
      chaPerDiv = a === DIV ? safeRatio(vb, va) : safeRatio(va, vb);
    } else if (exaPerCha === null && ((a === CHA && b === EXA) || (a === EXA && b === CHA))) {
      exaPerCha = a === CHA ? safeRatio(vb, va) : safeRatio(va, vb);
    }
  }

  // Fill any missing leg via cross-rate, keeping the 3-currency FX triangle internally consistent
  if (!exaPerDiv && chaPerDiv && exaPerCha) exaPerDiv = chaPerDiv * exaPerCha;
  if (!chaPerDiv && exaPerDiv && exaPerCha) chaPerDiv = exaPerDiv / exaPerCha;
  if (!exaPerCha && exaPerDiv && chaPerDiv) exaPerCha = exaPerDiv / chaPerDiv;

  // When only 1 of 3 legs traded in a quiet hour, derive the remaining two consistently
  if (exaPerDiv && !chaPerDiv && !exaPerCha) {
    exaPerCha = 8;
    chaPerDiv = exaPerDiv / exaPerCha;
  } else if (chaPerDiv && !exaPerDiv && !exaPerCha) {
    exaPerCha = 8;
    exaPerDiv = chaPerDiv * exaPerCha;
  } else if (exaPerCha && !exaPerDiv && !chaPerDiv) {
    chaPerDiv = 25;
    exaPerDiv = chaPerDiv * exaPerCha;
  }

  const valid = (v: number | null, fallback: number) =>
    v !== null && Number.isFinite(v) && v > 0 ? v : fallback;

  return {
    exaltedPerDivine: valid(exaPerDiv, 200),
    chaosPerDivine: valid(chaPerDiv, 25),
    exaltedPerChaos: valid(exaPerCha, 8),
  };
}

/**
 * Computes Divine-denominated VWAP price for every item present in a single hour's markets,
 * weighting direct Divine, Chaos, and Exalted anchor pairs by Divine volume.
 */
function priceItemsForHour(
  markets: RawAlvaMarket[],
  coreRates: { exaltedPerDivine: number; chaosPerDivine: number; exaltedPerChaos: number }
): Map<
  string,
  {
    priceInDivine: number;
    volumeDivine: number;
    volumeUnits: number;
    stockHigh: number;
    stockLow: number;
    pairCount: number;
  }
> {
  const anchorValueInDivine = new Map<string, number>([
    [DIV, 1],
    [CHA, 1 / coreRates.chaosPerDivine],
    [EXA, 1 / coreRates.exaltedPerDivine],
  ]);

  const accum = new Map<
    string,
    {
      weightedPriceSum: number;
      weightSum: number;
      volumeDivine: number;
      volumeUnits: number;
      stockHigh: number;
      stockLow: number;
      pairCount: number;
    }
  >();

  const ensure = (id: string) => {
    let rec = accum.get(id);
    if (!rec) {
      rec = {
        weightedPriceSum: 0,
        weightSum: 0,
        volumeDivine: 0,
        volumeUnits: 0,
        stockHigh: 0,
        stockLow: 0,
        pairCount: 0,
      };
      accum.set(id, rec);
    }
    return rec;
  };

  for (const m of markets) {
    const [a, b] = m.market_pair;
    const va = readFiniteNonNeg(m.volume_traded, a);
    const vb = readFiniteNonNeg(m.volume_traded, b);
    const sha = readFiniteNonNeg(m.highest_stock, a);
    const shb = readFiniteNonNeg(m.highest_stock, b);
    const sla = readFiniteNonNeg(m.lowest_stock, a);
    const slb = readFiniteNonNeg(m.lowest_stock, b);

    const recA = ensure(a);
    const recB = ensure(b);
    recA.pairCount++;
    recB.pairCount++;
    recA.stockHigh = Math.max(recA.stockHigh, sha);
    recB.stockHigh = Math.max(recB.stockHigh, shb);
    recA.stockLow = Math.max(recA.stockLow, sla);
    recB.stockLow = Math.max(recB.stockLow, slb);

    if (va <= 0 || vb <= 0) continue;

    recA.volumeUnits += va;
    recB.volumeUnits += vb;

    const anchorA = anchorValueInDivine.get(a);
    const anchorB = anchorValueInDivine.get(b);

    if (anchorB !== undefined) {
      const divVol = vb * anchorB;
      const unitPriceDiv = (vb / va) * anchorB;
      recA.weightedPriceSum += unitPriceDiv * divVol;
      recA.weightSum += divVol;
      recA.volumeDivine += divVol;
      if (anchorA !== undefined) {
        recB.volumeDivine += va * anchorA;
      } else {
        recB.volumeDivine += divVol;
      }
    } else if (anchorA !== undefined) {
      const divVol = va * anchorA;
      const unitPriceDiv = (va / vb) * anchorA;
      recB.weightedPriceSum += unitPriceDiv * divVol;
      recB.weightSum += divVol;
      recB.volumeDivine += divVol;
      recA.volumeDivine += divVol;
    }
  }

  const out = new Map<
    string,
    {
      priceInDivine: number;
      volumeDivine: number;
      volumeUnits: number;
      stockHigh: number;
      stockLow: number;
      pairCount: number;
    }
  >();

  // Ensure the 3 anchor currencies always have exact consistent pricing
  for (const [anchorId, anchorDivPrice] of anchorValueInDivine.entries()) {
    const r = ensure(anchorId);
    out.set(anchorId, {
      priceInDivine: anchorDivPrice,
      volumeDivine: r.volumeDivine,
      volumeUnits: r.volumeUnits,
      stockHigh: r.stockHigh,
      stockLow: r.stockLow,
      pairCount: r.pairCount,
    });
  }

  for (const [id, r] of accum.entries()) {
    if (anchorValueInDivine.has(id)) continue;
    if (r.weightSum > 0) {
      out.set(id, {
        priceInDivine: r.weightedPriceSum / r.weightSum,
        volumeDivine: r.volumeDivine,
        volumeUnits: r.volumeUnits,
        stockHigh: r.stockHigh,
        stockLow: r.stockLow,
        pairCount: r.pairCount,
      });
    }
  }

  return out;
}

const ANCHOR_IDS = new Set<string>([DIV, CHA, EXA]);

function estimateMarketVolumeDivine(
  a: string,
  b: string,
  va: number,
  vb: number,
  itemDivPrices: Map<string, { priceInDivine: number }>
): number {
  const pA = itemDivPrices.get(a)?.priceInDivine;
  const pB = itemDivPrices.get(b)?.priceInDivine;
  // Prefer the exact anchor leg (Divine > Chaos > Exalted) so a noisy item price never distorts market volume
  if (a === DIV && pA !== undefined) return va * pA;
  if (b === DIV && pB !== undefined) return vb * pB;
  if (ANCHOR_IDS.has(a) && pA !== undefined) return va * pA;
  if (ANCHOR_IDS.has(b) && pB !== undefined) return vb * pB;
  if (pA !== undefined && pB !== undefined) return Math.min(va * pA, vb * pB);
  if (pA !== undefined) return va * pA;
  if (pB !== undefined) return vb * pB;
  return 0;
}

function deduplicateChronologicalBatches(
  league: string,
  batches: HourlyAlvaBatch[]
): HourlyAlvaBatch[] {
  const byHour = new Map<number, Map<string, RawAlvaMarket>>();
  for (const b of batches) {
    if (!Number.isFinite(b.hourTs)) continue;
    let map = byHour.get(b.hourTs);
    for (const m of b.markets) {
      if (m.league !== league) continue;
      if (!map) {
        map = new Map<string, RawAlvaMarket>();
        byHour.set(b.hourTs, map);
      }
      map.set(m.market_id, m);
    }
  }
  return Array.from(byHour.entries())
    .map(([hourTs, marketMap]) => ({ hourTs, markets: Array.from(marketMap.values()) }))
    .filter((b) => b.markets.length > 0)
    .sort((a, b) => a.hourTs - b.hourTs);
}

/**
 * Computes spread opportunities from the latest hour's markets.
 * Protects against single-trade fat-finger outliers by detecting extreme
 * deviations from hourly VWAP (> 2.5x or < 1/2.5x), clipping them, and penalizing their rank.
 */
function scanSpreadOpportunities(
  markets: RawAlvaMarket[],
  itemDivPrices: Map<string, { priceInDivine: number }>,
  options: { minVolumeDivine?: number; minStock?: number; limit?: number } = {}
): SpreadOpportunity[] {
  const minVolumeDivine = options.minVolumeDivine ?? 5;
  const minStock = options.minStock ?? 5;
  const limit = options.limit ?? 60;

  const opportunities: SpreadOpportunity[] = [];

  for (const m of markets) {
    const [a, b] = m.market_pair;
    const va = readFiniteNonNeg(m.volume_traded, a);
    const vb = readFiniteNonNeg(m.volume_traded, b);
    if (va <= 0 || vb <= 0) continue;

    const minStockA = readFiniteNonNeg(m.lowest_stock, a);
    const minStockB = readFiniteNonNeg(m.lowest_stock, b);
    if (minStockA < minStock || minStockB < minStock) continue;

    const volumeDivine = estimateMarketVolumeDivine(a, b, va, vb, itemDivPrices);
    if (!Number.isFinite(volumeDivine) || volumeDivine < minVolumeDivine) continue;

    const vwapBPerA = safeRatio(vb, va);
    if (!vwapBPerA) continue;
    const getOwnNum = (obj: Record<string, number> | undefined, k: string) =>
      obj && Object.prototype.hasOwnProperty.call(obj, k) ? obj[k] : undefined;
    const r1 = safeRatio(getOwnNum(m.lowest_ratio, b), getOwnNum(m.lowest_ratio, a));
    const r2 = safeRatio(getOwnNum(m.highest_ratio, b), getOwnNum(m.highest_ratio, a));
    if (!r1 || !r2) continue;

    let lowBPerA = Math.min(r1, r2);
    let highBPerA = Math.max(r1, r2);

    // Guard against obvious 1-for-1 fat-finger outlier ratios (e.g., 1 Divine = 1 Exalted)
    let isOutlierClipped = false;
    const maxReasonable = vwapBPerA * 2.5;
    const minReasonable = vwapBPerA / 2.5;
    if (lowBPerA < minReasonable) {
      lowBPerA = minReasonable;
      isOutlierClipped = true;
    }
    if (highBPerA > maxReasonable) {
      highBPerA = maxReasonable;
      isOutlierClipped = true;
    }

    if (lowBPerA <= 0 || highBPerA <= lowBPerA) continue;
    const spreadPct = ((highBPerA - lowBPerA) / lowBPerA) * 100;
    if (!Number.isFinite(spreadPct) || spreadPct < 2) continue;

    opportunities.push({
      marketId: m.market_id,
      itemA: a,
      itemB: b,
      vwapBPerA,
      lowBPerA,
      highBPerA,
      spreadPct,
      volumeDivine,
      minStockA,
      minStockB,
      isOutlierClipped,
    });
  }

  const scoreSpread = (s: SpreadOpportunity) =>
    s.spreadPct * Math.log10(1 + s.volumeDivine) * (s.isOutlierClipped ? 0.25 : 1);

  return opportunities
    .sort((x, y) => scoreSpread(y) - scoreSpread(x))
    .slice(0, limit);
}

/**
 * Scans liquid 3-hop cycles starting and ending in Divine, Chaos, or Exalted
 * using hourly VWAP rates to detect cross-market pricing inefficiencies.
 */
function scanTriangularArbitrage(
  markets: RawAlvaMarket[],
  itemDivPrices: Map<string, { priceInDivine: number }>,
  options: { minVolumeDivine?: number; minProfitPct?: number; maxProfitPct?: number; limit?: number } = {}
): TriangularArbitrageOpportunity[] {
  const minVolumeDivine = options.minVolumeDivine ?? 10;
  const minProfitPct = options.minProfitPct ?? 1.5;
  const maxProfitPct = options.maxProfitPct ?? 60;
  const limit = options.limit ?? 40;

  const adj = new Map<string, Map<string, PairRateEdge>>();
  const addEdge = (edge: PairRateEdge) => {
    let map = adj.get(edge.from);
    if (!map) {
      map = new Map();
      adj.set(edge.from, map);
    }
    map.set(edge.to, edge);
  };

  for (const m of markets) {
    const [a, b] = m.market_pair;
    const va = readFiniteNonNeg(m.volume_traded, a);
    const vb = readFiniteNonNeg(m.volume_traded, b);
    if (va < 2 || vb < 2) continue;

    const volDiv = estimateMarketVolumeDivine(a, b, va, vb, itemDivPrices);
    if (!Number.isFinite(volDiv) || volDiv < minVolumeDivine) continue;

    const sa = readFiniteNonNeg(m.lowest_stock, a);
    const sb = readFiniteNonNeg(m.lowest_stock, b);
    if (sa < 2 || sb < 2) continue;

    const rAB = safeRatio(vb, va);
    const rBA = safeRatio(va, vb);
    if (!rAB || !rBA) continue;

    const rawPA = itemDivPrices.get(a)?.priceInDivine;
    const rawPB = itemDivPrices.get(b)?.priceInDivine;
    const validPA = rawPA !== undefined && Number.isFinite(rawPA) && rawPA > 0 ? rawPA : undefined;
    const validPB = rawPB !== undefined && Number.isFinite(rawPB) && rawPB > 0 ? rawPB : undefined;
    const effPA = validPA ?? (validPB !== undefined ? validPB * rAB : undefined);
    const effPB = validPB ?? (validPA !== undefined ? validPA * rBA : undefined);
    const stockDivA = effPA !== undefined ? sa * effPA : sa;
    const stockDivB = effPB !== undefined ? sb * effPB : sb;

    addEdge({ from: a, to: b, rate: rAB, volFrom: volDiv, volTo: volDiv, stockFrom: stockDivA, stockTo: stockDivB });
    addEdge({ from: b, to: a, rate: rBA, volFrom: volDiv, volTo: volDiv, stockFrom: stockDivB, stockTo: stockDivA });
  }

  const bases = [DIV, CHA, EXA];
  const seen = new Set<string>();
  const results: TriangularArbitrageOpportunity[] = [];

  for (const base of bases) {
    const leg1Map = adj.get(base);
    if (!leg1Map) continue;
    for (const leg1 of leg1Map.values()) {
      const mid1 = leg1.to;
      if (mid1 === base) continue;
      const leg2Map = adj.get(mid1);
      if (!leg2Map) continue;
      for (const leg2 of leg2Map.values()) {
        const mid2 = leg2.to;
        if (mid2 === base || mid2 === mid1) continue;
        const leg3 = adj.get(mid2)?.get(base);
        if (!leg3) continue;

        const product = leg1.rate * leg2.rate * leg3.rate;
        const profitPct = (product - 1) * 100;
        if (!Number.isFinite(profitPct) || profitPct < minProfitPct || profitPct > maxProfitPct) continue;

        // Deduplicate cyclic rotations (A->B->C->A == B->C->A->B == C->A->B->C)
        const nodes = [base, mid1, mid2];
        const minIdx =
          nodes[1] < nodes[0] && nodes[1] <= nodes[2]
            ? 1
            : nodes[2] < nodes[0] && nodes[2] < nodes[1]
              ? 2
              : 0;
        const canonical = `${nodes[minIdx]}->${nodes[(minIdx + 1) % 3]}->${nodes[(minIdx + 2) % 3]}`;
        if (seen.has(canonical)) continue;
        seen.add(canonical);
        const key = `${base}->${mid1}->${mid2}->${base}`;

        const bottleneckVolumeDivine = Math.min(leg1.volFrom, leg2.volFrom, leg3.volFrom);
        const bottleneckStockScore = Number(
          Math.min(leg1.stockTo, leg2.stockTo, leg3.stockTo).toFixed(2)
        );

        results.push({
          id: key,
          path: [base, mid1, mid2, base],
          stepRates: [leg1.rate, leg2.rate, leg3.rate],
          estimatedProfitPct: profitPct,
          bottleneckVolumeDivine,
          bottleneckStockScore,
        });
      }
    }
  }

  return results
    .sort(
      (a, b) =>
        b.estimatedProfitPct * Math.log10(1 + b.bottleneckVolumeDivine) -
        a.estimatedProfitPct * Math.log10(1 + a.bottleneckVolumeDivine)
    )
    .slice(0, limit);
}

/**
 * Builds the complete Alva Overview from 1..N chronological hourly batches for a single league.
 */
export function buildAlvaOverview(
  league: string,
  batches: HourlyAlvaBatch[],
  source: 'worker' | 'direct' | 'cache' = 'direct',
  itemResolver: (metadataId: string) => CatalogItem = resolveFallbackItem
): AlvaOverviewPayload {
  const sorted = deduplicateChronologicalBatches(league, batches);

  if (sorted.length === 0) {
    return {
      league,
      latestHourTs: 0,
      hoursIncluded: 0,
      coreRates: { exaltedPerDivine: 200, chaosPerDivine: 25, exaltedPerChaos: 8 },
      items: [],
      spreads: [],
      triangular: [],
      source,
    };
  }

  const latest = sorted[sorted.length - 1];

  // Price every hour so we can build sparklines, 24h volume sums, and 24h/7d delta %
  const hourlyPriced = sorted.map((b) => {
    const core = computeCoreRates(b.markets);
    return {
      hourTs: b.hourTs,
      core,
      priced: priceItemsForHour(b.markets, core),
    };
  });

  const latestHour = hourlyPriced[hourlyPriced.length - 1];
  const latestCore = latestHour.core;
  const latestPriced = latestHour.priced;
  const cutoff24h = latest.hourTs - 24 * 3600;
  const cutoff7d = latest.hourTs - 7 * 24 * 3600;

  const allItemIds = new Set<string>();
  for (const hp of hourlyPriced) {
    for (const id of hp.priced.keys()) allItemIds.add(id);
  }

  // Build top active pairs per item from the latest completed hour
  const topPairsMap = new Map<
    string,
    { counterItemId: string; vwapCounterPerItem: number; volume1hDivine: number; stockItem: number; stockCounter: number }[]
  >();
  for (const m of latest.markets) {
    const [a, b] = m.market_pair;
    const va = readFiniteNonNeg(m.volume_traded, a);
    const vb = readFiniteNonNeg(m.volume_traded, b);
    if (va <= 0 || vb <= 0) continue;
    const volDiv = estimateMarketVolumeDivine(a, b, va, vb, latestPriced);
    const sa = readFiniteNonNeg(m.highest_stock, a);
    const sb = readFiniteNonNeg(m.highest_stock, b);

    const pushPair = (from: string, to: string, rate: number | null, sFrom: number, sTo: number) => {
      if (rate === null) return;
      let arr = topPairsMap.get(from);
      if (!arr) {
        arr = [];
        topPairsMap.set(from, arr);
      }
      arr.push({
        counterItemId: to,
        vwapCounterPerItem: rate,
        volume1hDivine: volDiv,
        stockItem: sFrom,
        stockCounter: sTo,
      });
    };
    pushPair(a, b, safeRatio(vb, va), sa, sb);
    pushPair(b, a, safeRatio(va, vb), sb, sa);
  }
  for (const list of topPairsMap.values()) {
    list.sort((x, y) => y.volume1hDivine - x.volume1hDivine);
    if (list.length > 6) list.length = 6;
  }

  const items: AlvaItemPrice[] = [];
  for (const itemId of allItemIds) {
    const meta = itemResolver(itemId);
    const nowRec = latestPriced.get(itemId);

    // Aggregate 24h volume + collect sparkline points
    let volume24hDivine = 0;
    let volumeUnits24h = 0;
    let first24hPrice: number | null = null;
    let first7dPrice: number | null = null;
    let first7dHourTs: number | null = null;
    let obs7dCount = 0;
    let lastSeenPrice: number | null = null;
    let lastStockHigh = 0;
    let lastStockLow = 0;
    let lastPairCount = 0;
    const sparkline: number[] = [];

    for (const hp of hourlyPriced) {
      const rec = hp.priced.get(itemId);
      if (!rec) continue;
      lastSeenPrice = rec.priceInDivine;
      lastStockHigh = rec.stockHigh;
      lastStockLow = rec.stockLow;
      lastPairCount = rec.pairCount;

      if (hp.hourTs >= cutoff7d) {
        obs7dCount++;
        if (first7dPrice === null) {
          first7dPrice = rec.priceInDivine;
          first7dHourTs = hp.hourTs;
        }
      }
      if (hp.hourTs > cutoff24h) {
        volume24hDivine += rec.volumeDivine;
        volumeUnits24h += rec.volumeUnits;
        if (first24hPrice === null) first24hPrice = rec.priceInDivine;
        sparkline.push(rec.priceInDivine);
      }
    }

    const priceInDivine = nowRec?.priceInDivine ?? lastSeenPrice;
    if (priceInDivine === null) continue;

    const change24hPct =
      first24hPrice && first24hPrice > 0 && sparkline.length >= 2
        ? ((priceInDivine - first24hPrice) / first24hPrice) * 100
        : null;
    const change7dPct =
      first7dPrice &&
      first7dPrice > 0 &&
      obs7dCount >= 2 &&
      first7dHourTs !== null &&
      first7dHourTs <= latest.hourTs - 48 * 3600
        ? ((priceInDivine - first7dPrice) / first7dPrice) * 100
        : null;

    items.push({
      itemId,
      name: meta.name,
      nameFr: meta.nameFr,
      category: meta.category,
      icon: meta.icon,
      priceInDivine,
      priceInExalted: priceInDivine * latestCore.exaltedPerDivine,
      priceInChaos: priceInDivine * latestCore.chaosPerDivine,
      volume24hDivine,
      volume1hDivine: nowRec?.volumeDivine ?? 0,
      volumeUnits24h,
      stockHigh: nowRec?.stockHigh ?? lastStockHigh,
      stockLow: nowRec?.stockLow ?? lastStockLow,
      change24hPct,
      change7dPct,
      pairCount: nowRec?.pairCount ?? lastPairCount,
      sparkline,
      topPairs: topPairsMap.get(itemId),
    });
  }

  items.sort((a, b) => b.volume24hDivine - a.volume24hDivine || (b.priceInDivine || 0) - (a.priceInDivine || 0));

  const spreads = scanSpreadOpportunities(latest.markets, latestPriced);
  const triangular = scanTriangularArbitrage(latest.markets, latestPriced);

  return {
    league,
    latestHourTs: latest.hourTs,
    hoursIncluded: sorted.length,
    coreRates: latestCore,
    items,
    spreads,
    triangular,
    source,
  };
}

/**
 * Extracts per-hour price & volume history for one specific item across loaded batches.
 */
export function extractItemHistory(
  league: string,
  itemId: string,
  batches: HourlyAlvaBatch[]
): AlvaItemHistoryPoint[] {
  const sorted = deduplicateChronologicalBatches(league, batches);

  const points: AlvaItemHistoryPoint[] = [];
  for (const b of sorted) {
    const core = computeCoreRates(b.markets);
    const priced = priceItemsForHour(b.markets, core);
    const rec = priced.get(itemId);
    if (!rec) continue;

    points.push({
      hourTs: b.hourTs,
      priceInDivine: rec.priceInDivine,
      priceInExalted: rec.priceInDivine * core.exaltedPerDivine,
      priceInChaos: rec.priceInDivine * core.chaosPerDivine,
      volumeDivine: rec.volumeDivine,
      volumeUnits: rec.volumeUnits,
      stockHigh: rec.stockHigh,
    });
  }
  return points;
}
