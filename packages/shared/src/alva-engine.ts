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

function safeRatio(num: number | undefined, den: number | undefined): number | null {
  if (!num || !den || num <= 0 || den <= 0 || !Number.isFinite(num) || !Number.isFinite(den)) {
    return null;
  }
  return num / den;
}

/**
 * Extracts hourly VWAP rates between the 3 core anchor currencies (Divine, Exalted, Chaos).
 */
export function computeCoreRates(markets: RawAlvaMarket[]): {
  exaltedPerDivine: number;
  chaosPerDivine: number;
  exaltedPerChaos: number;
} {
  let exaPerDiv: number | null = null;
  let chaPerDiv: number | null = null;
  let exaPerCha: number | null = null;

  for (const m of markets) {
    const [a, b] = m.market_pair;
    const va = m.volume_traded[a] || 0;
    const vb = m.volume_traded[b] || 0;
    if (va <= 0 || vb <= 0) continue;

    if ((a === DIV && b === EXA) || (a === EXA && b === DIV)) {
      exaPerDiv = a === DIV ? vb / va : va / vb;
    } else if ((a === DIV && b === CHA) || (a === CHA && b === DIV)) {
      chaPerDiv = a === DIV ? vb / va : va / vb;
    } else if ((a === CHA && b === EXA) || (a === EXA && b === CHA)) {
      exaPerCha = a === CHA ? vb / va : va / vb;
    }
  }

  // Fill any missing leg via cross-rate
  if (!exaPerDiv && chaPerDiv && exaPerCha) exaPerDiv = chaPerDiv * exaPerCha;
  if (!chaPerDiv && exaPerDiv && exaPerCha) chaPerDiv = exaPerDiv / exaPerCha;
  if (!exaPerCha && exaPerDiv && chaPerDiv) exaPerCha = exaPerDiv / chaPerDiv;

  return {
    exaltedPerDivine: exaPerDiv || 200,
    chaosPerDivine: chaPerDiv || 25,
    exaltedPerChaos: exaPerCha || 8,
  };
}

/**
 * Computes Divine-denominated VWAP price for every item present in a single hour's markets,
 * weighting direct Divine, Chaos, and Exalted anchor pairs by Divine volume.
 */
export function priceItemsForHour(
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
    const va = m.volume_traded[a] || 0;
    const vb = m.volume_traded[b] || 0;
    const sha = m.highest_stock[a] || 0;
    const shb = m.highest_stock[b] || 0;
    const sla = m.lowest_stock[a] || 0;
    const slb = m.lowest_stock[b] || 0;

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

/**
 * Computes spread opportunities from the latest hour's markets.
 * Protects against single-trade fat-finger outliers by detecting extreme
 * deviations from hourly VWAP (> 3.5x or < 1/3.5x) and flagging/clipping them.
 */
export function scanSpreadOpportunities(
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
    const va = m.volume_traded[a] || 0;
    const vb = m.volume_traded[b] || 0;
    if (va <= 0 || vb <= 0) continue;

    const minStockA = m.lowest_stock[a] || 0;
    const minStockB = m.lowest_stock[b] || 0;
    if (minStockA < minStock || minStockB < minStock) continue;

    const priceA = itemDivPrices.get(a)?.priceInDivine;
    const priceB = itemDivPrices.get(b)?.priceInDivine;
    const volumeDivine =
      priceA !== undefined
        ? va * priceA
        : priceB !== undefined
          ? vb * priceB
          : 0;
    if (volumeDivine < minVolumeDivine) continue;

    const vwapBPerA = vb / va;
    const r1 = safeRatio(m.lowest_ratio[b], m.lowest_ratio[a]);
    const r2 = safeRatio(m.highest_ratio[b], m.highest_ratio[a]);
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
    if (spreadPct < 2) continue;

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

  return opportunities
    .sort((x, y) => y.spreadPct * Math.log10(1 + y.volumeDivine) - x.spreadPct * Math.log10(1 + x.volumeDivine))
    .slice(0, limit);
}

/**
 * Scans liquid 3-hop cycles starting and ending in Divine, Chaos, or Exalted
 * using hourly VWAP rates to detect cross-market pricing inefficiencies.
 */
export function scanTriangularArbitrage(
  markets: RawAlvaMarket[],
  itemDivPrices: Map<string, { priceInDivine: number }>,
  options: { minVolumeDivine?: number; minProfitPct?: number; maxProfitPct?: number; limit?: number } = {}
): TriangularArbitrageOpportunity[] {
  const minVolumeDivine = options.minVolumeDivine ?? 10;
  const minProfitPct = options.minProfitPct ?? 1.5;
  const maxProfitPct = options.maxProfitPct ?? 60;
  const limit = options.limit ?? 40;

  const adj = new Map<string, PairRateEdge[]>();
  const addEdge = (edge: PairRateEdge) => {
    let list = adj.get(edge.from);
    if (!list) {
      list = [];
      adj.set(edge.from, list);
    }
    list.push(edge);
  };

  for (const m of markets) {
    const [a, b] = m.market_pair;
    const va = m.volume_traded[a] || 0;
    const vb = m.volume_traded[b] || 0;
    if (va < 2 || vb < 2) continue;

    const pA = itemDivPrices.get(a)?.priceInDivine;
    const pB = itemDivPrices.get(b)?.priceInDivine;
    const volDiv = pA !== undefined ? va * pA : pB !== undefined ? vb * pB : 0;
    if (volDiv < minVolumeDivine) continue;

    const sa = m.lowest_stock[a] || 0;
    const sb = m.lowest_stock[b] || 0;
    if (sa < 2 || sb < 2) continue;

    addEdge({ from: a, to: b, rate: vb / va, volFrom: volDiv, volTo: volDiv, stockFrom: sa, stockTo: sb });
    addEdge({ from: b, to: a, rate: va / vb, volFrom: volDiv, volTo: volDiv, stockFrom: sb, stockTo: sa });
  }

  const bases = [DIV, CHA, EXA];
  const seen = new Set<string>();
  const results: TriangularArbitrageOpportunity[] = [];

  for (const base of bases) {
    const leg1List = adj.get(base) || [];
    for (const leg1 of leg1List) {
      const mid1 = leg1.to;
      if (mid1 === base) continue;
      const leg2List = adj.get(mid1) || [];
      for (const leg2 of leg2List) {
        const mid2 = leg2.to;
        if (mid2 === base || mid2 === mid1) continue;
        const leg3List = adj.get(mid2) || [];
        const leg3 = leg3List.find((e) => e.to === base);
        if (!leg3) continue;

        const product = leg1.rate * leg2.rate * leg3.rate;
        const profitPct = (product - 1) * 100;
        if (profitPct < minProfitPct || profitPct > maxProfitPct) continue;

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
        const bottleneckStockScore = Math.min(
          leg1.stockTo,
          leg2.stockTo,
          leg3.stockTo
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
  const sorted = [...batches]
    .map((b) => ({
      hourTs: b.hourTs,
      markets: b.markets.filter((m) => m.league === league),
    }))
    .filter((b) => b.markets.length > 0)
    .sort((a, b) => a.hourTs - b.hourTs);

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
  const latestCore = computeCoreRates(latest.markets);

  // Price every hour so we can build sparklines, 24h volume sums, and 24h/7d delta %
  const hourlyPriced = sorted.map((b) => {
    const core = computeCoreRates(b.markets);
    return {
      hourTs: b.hourTs,
      core,
      priced: priceItemsForHour(b.markets, core),
    };
  });

  const latestPriced = hourlyPriced[hourlyPriced.length - 1].priced;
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
    const va = m.volume_traded[a] || 0;
    const vb = m.volume_traded[b] || 0;
    if (va <= 0 || vb <= 0) continue;
    const pA = latestPriced.get(a)?.priceInDivine;
    const pB = latestPriced.get(b)?.priceInDivine;
    const volDiv = pA !== undefined ? va * pA : pB !== undefined ? vb * pB : 0;
    const sa = m.highest_stock[a] || 0;
    const sb = m.highest_stock[b] || 0;

    const pushPair = (from: string, to: string, rate: number, sFrom: number, sTo: number) => {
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
    pushPair(a, b, vb / va, sa, sb);
    pushPair(b, a, va / vb, sb, sa);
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
  const sorted = [...batches]
    .map((b) => ({
      hourTs: b.hourTs,
      markets: b.markets.filter((m) => m.league === league),
    }))
    .filter((b) => b.markets.length > 0)
    .sort((a, b) => a.hourTs - b.hourTs);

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
