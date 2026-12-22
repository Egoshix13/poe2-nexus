import {
  buildAlvaOverview,
  resolveFallbackItem,
  type AlvaItemHistoryPoint,
  type AlvaItemPrice,
  type AlvaOverviewPayload,
  type CastleEvent,
  type CastleHistoryFrame,
  type CastleRecord,
  type CastlesSnapshot,
  type CoWLeague,
  type FactionCountPoint,
  type SpreadOpportunity,
  type TriangularArbitrageOpportunity,
  type WorkerCastlesHistoryResponse,
} from '@poe2-nexus/shared/core';
import {
  fetchAlvaHourFromGGG,
  fetchCastlesFromGGG,
  getLatestCompletedHourTs,
  type CompactAlvaItemTuple,
  type CompactAlvaTopPairTuple,
} from './collectors.js';

function decodeTopPairsMap(
  raw: string | null | undefined
): Map<string, NonNullable<AlvaItemPrice['topPairs']>> {
  const out = new Map<string, NonNullable<AlvaItemPrice['topPairs']>>();
  const parsed = safeJsonParse<Record<string, unknown>>(raw, {});
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return out;
  for (const [itemId, entry] of Object.entries(parsed)) {
    if (!Array.isArray(entry) || entry.length === 0) continue;
    const pairs: NonNullable<AlvaItemPrice['topPairs']> = [];
    for (const p of entry) {
      if (Array.isArray(p) && p.length >= 5) {
        const t = p as CompactAlvaTopPairTuple;
        pairs.push({
          counterItemId: String(t[0]),
          vwapCounterPerItem: Number(t[1]) || 0,
          volume1hDivine: Number(t[2]) || 0,
          stockItem: Number(t[3]) || 0,
          stockCounter: Number(t[4]) || 0,
        });
      } else if (p && typeof p === 'object' && 'counterItemId' in p) {
        pairs.push(p as NonNullable<AlvaItemPrice['topPairs']>[number]);
      }
    }
    if (pairs.length > 0) out.set(itemId, pairs);
  }
  return out;
}

function parseCompactItemsMap(
  raw: string | null | undefined
): Record<string, CompactAlvaItemTuple> | null {
  if (!raw) return null;
  const parsed = safeJsonParse<unknown>(raw, null);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return parsed as Record<string, CompactAlvaItemTuple>;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface HealthFreshnessSummary {
  syncCount: number;
  freshness: {
    alvaLastHourTs: number | null;
    alvaAgeMin: number | null;
    castlesByLeague: Record<
      string,
      { lastUpdate: string; updatedAt: string; ageMin: number | null }
    >;
    degraded: boolean;
  };
}

/**
 * Reads the ~5 rows of `sync_state` (same D1 read budget as `COUNT(*)`) to expose
 * real ingestion freshness & staleness telemetry on `/api/health`.
 */
export async function queryHealthFreshness(
  db: D1Database,
  nowMs = Date.now()
): Promise<HealthFreshnessSummary> {
  const res = await db
    .prepare(`SELECT key, value, updated_at FROM sync_state LIMIT 20`)
    .all<{ key: string; value: string; updated_at: string }>();

  const rows = res.results || [];
  let alvaLastHourTs: number | null = null;
  let alvaAgeMin: number | null = null;
  const castlesByLeague: Record<
    string,
    { lastUpdate: string; updatedAt: string; ageMin: number | null }
  > = {};

  for (const r of rows) {
    if (r.key === 'alva:last_hour_ts') {
      const ts = Number(r.value);
      if (Number.isFinite(ts) && ts > 0) {
        alvaLastHourTs = ts;
        alvaAgeMin = Math.max(0, Math.round((nowMs - (ts + 3600) * 1000) / 60_000));
      }
    } else if (r.key.startsWith('castles:')) {
      const league = r.key.slice('castles:'.length);
      const updatedMs = Date.parse(r.updated_at);
      const ageMin = Number.isFinite(updatedMs)
        ? Math.max(0, Math.round((nowMs - updatedMs) / 60_000))
        : null;
      castlesByLeague[league] = {
        lastUpdate: r.value,
        updatedAt: r.updated_at,
        ageMin,
      };
    }
  }

  const mainCastleAge = castlesByLeague['Conquerors of Wraeclast']?.ageMin ?? null;
  const degraded =
    rows.length > 0 &&
    ((alvaAgeMin !== null && alvaAgeMin > 150) ||
      (mainCastleAge !== null && mainCastleAge > 180));

  return {
    syncCount: rows.length,
    freshness: {
      alvaLastHourTs,
      alvaAgeMin,
      castlesByLeague,
      degraded,
    },
  };
}

export async function queryLatestCastles(
  db: D1Database,
  league: CoWLeague
): Promise<CastlesSnapshot> {
  // Uses UNIQUE(league, last_update) index; immune to out-of-order captured_at timestamps
  const row = await db
    .prepare(
      `SELECT last_update, captured_at, castles_json
       FROM castle_snapshots WHERE league = ? ORDER BY last_update DESC LIMIT 1`
    )
    .bind(league)
    .first<{ last_update: string; captured_at: string; castles_json: string }>();

  if (row) {
    const parsed = safeJsonParse<unknown>(row.castles_json, null);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return {
        league,
        data: parsed as CastleRecord[],
        meta: { last_update: row.last_update },
        fetchedAt: row.captured_at,
        source: 'worker',
      };
    }
    console.warn(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'warn',
        event: 'castle_snapshot_corrupt_fallback',
        league,
      })
    );
  }

  // Cold-start or corrupt-row fallback directly to GGG
  return await fetchCastlesFromGGG(league);
}

export async function queryCastlesHistory(
  db: D1Database,
  league: CoWLeague,
  hours: number
): Promise<WorkerCastlesHistoryResponse> {
  const clampedHours = Math.max(1, Math.min(720, hours));
  const sinceIso = new Date(Date.now() - clampedHours * 3600 * 1000).toISOString();
  // Bucket snapshots across the entire requested window so 7d/30d queries don't truncate to ~24h
  const bucketSeconds = Math.max(300, Math.ceil((clampedHours * 3600) / 95));

  const [snapsRes, eventsRes] = await Promise.all([
    db
      .prepare(
        `SELECT c.captured_at, c.ezomyte_count, c.maraketh_count, c.karui_count, c.total_commanders, c.castles_json
         FROM castle_snapshots c
         WHERE c.id IN (
           SELECT MAX(id)
           FROM castle_snapshots
           WHERE league = ? AND captured_at >= ?
           GROUP BY CAST(CAST(strftime('%s', captured_at) AS INTEGER) / ? AS INTEGER)
         )
         ORDER BY c.captured_at ASC
         LIMIT 97`
      )
      .bind(league, sinceIso, bucketSeconds)
      .all<{
        captured_at: string;
        ezomyte_count: number;
        maraketh_count: number;
        karui_count: number;
        total_commanders: number;
        castles_json: string;
      }>(),
    db
      .prepare(
        `SELECT id, league, castle_index, event_type, old_faction, new_faction, old_account, new_account, timestamp
         FROM castle_events
         WHERE league = ? AND timestamp >= ?
         ORDER BY timestamp DESC
         LIMIT 250`
      )
      .bind(league, sinceIso)
      .all<{
        id: string;
        league: CoWLeague;
        castle_index: number;
        event_type: CastleEvent['eventType'];
        old_faction: CastleEvent['oldFaction'] | null;
        new_faction: CastleEvent['newFaction'] | null;
        old_account: string | null;
        new_account: string | null;
        timestamp: string;
      }>(),
  ]);

  const rawRows = snapsRes.results || [];
  // Keep up to 96 evenly-spaced timelapse frames
  const rows = rawRows.length > 96 ? rawRows.slice(rawRows.length - 96) : rawRows;
  const frames: CastleHistoryFrame[] = [];
  const factionTimeline: FactionCountPoint[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    factionTimeline.push({
      timestamp: r.captured_at,
      Ezomyte: r.ezomyte_count,
      Maraketh: r.maraketh_count,
      Karui: r.karui_count,
      totalCommanders: r.total_commanders,
    });
    const parsedFrame = safeJsonParse<unknown>(r.castles_json, []);
    frames.push({
      capturedAt: r.captured_at,
      data: Array.isArray(parsedFrame) ? (parsedFrame as CastleRecord[]) : [],
    });
  }

  const events: CastleEvent[] = (eventsRes.results || []).map((e) => ({
    id: e.id,
    league: e.league,
    castleIndex: e.castle_index,
    eventType: e.event_type,
    oldFaction: e.old_faction ?? undefined,
    newFaction: e.new_faction ?? undefined,
    oldAccount: e.old_account ?? undefined,
    newAccount: e.new_account ?? undefined,
    timestamp: e.timestamp,
  }));

  return { league, frames, events, factionTimeline };
}

export async function queryAlvaOverview(
  db: D1Database,
  league: string,
  hours = 24
): Promise<AlvaOverviewPayload> {
  type LatestDigestRow = {
    hour_ts: number;
    exalted_per_divine: number;
    chaos_per_divine: number;
    exalted_per_chaos: number;
    spreads_json: string;
    triangular_json: string;
    items_json?: string | null;
    top_pairs_json?: string | null;
  };

  let latestDigest: LatestDigestRow | null = null;
  try {
    latestDigest = await db
      .prepare(
        `SELECT hour_ts, exalted_per_divine, chaos_per_divine, exalted_per_chaos, spreads_json, triangular_json, items_json, top_pairs_json
         FROM alva_hourly_digests
         WHERE league = ?
         ORDER BY hour_ts DESC
         LIMIT 1`
      )
      .bind(league)
      .first<LatestDigestRow>();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/items_json|top_pairs_json|no such column/i.test(msg)) throw err;
    latestDigest = await db
      .prepare(
        `SELECT hour_ts, exalted_per_divine, chaos_per_divine, exalted_per_chaos, spreads_json, triangular_json
         FROM alva_hourly_digests
         WHERE league = ?
         ORDER BY hour_ts DESC
         LIMIT 1`
      )
      .bind(league)
      .first<LatestDigestRow>();
  }

  if (!latestDigest) {
    // Cold-start fallback: fetch latest completed hour directly from GGG CDN
    const hourTs = getLatestCompletedHourTs();
    const raw = await fetchAlvaHourFromGGG(hourTs);
    return buildAlvaOverview(league, [{ hourTs, markets: raw.markets }], 'direct');
  }

  const latestHourTs = latestDigest.hour_ts;
  const clampedHours = Math.max(1, Math.min(168, hours));
  const sinceHourTs = latestHourTs - clampedHours * 3600;
  const since7dTs = latestHourTs - 7 * 24 * 3600;
  const max7dBaselineTs = latestHourTs - 48 * 3600;
  const since24hTs = latestHourTs - 24 * 3600;

  // Fast path (Migration 0004): read up to clampedHours+1 digest rows + <=6 baseline digest rows (no redundant COUNT(*) scan!)
  // Check startsWith('{') so an empty '{}' digest never falls back to a 25k-row legacy scan
  const recentDigestLimit = Math.min(169, clampedHours + 1);
  if (typeof latestDigest.items_json === 'string' && latestDigest.items_json.trim().startsWith('{')) {
    const [recentDigestsRes, baselineDigestsRes] = await Promise.all([
      db
        .prepare(
          `SELECT hour_ts, items_json
           FROM alva_hourly_digests
           WHERE league = ? AND hour_ts >= ? AND items_json IS NOT NULL
           ORDER BY hour_ts DESC
           LIMIT ?`
        )
        .bind(league, sinceHourTs, recentDigestLimit)
        .all<{ hour_ts: number; items_json: string }>(),
      db
        .prepare(
          `SELECT hour_ts, items_json
           FROM alva_hourly_digests
           WHERE league = ? AND hour_ts >= ? AND hour_ts <= ? AND items_json IS NOT NULL
           ORDER BY hour_ts ASC
           LIMIT 6`
        )
        .bind(league, since7dTs, max7dBaselineTs)
        .all<{ hour_ts: number; items_json: string }>(),
    ]);

    const recentDigests = [...(recentDigestsRes.results || [])].sort(
      (a, b) => a.hour_ts - b.hour_ts
    );

    // Aggregate earliest positive price across up to 6 baseline hours so illiquid items still get 7d deltas
    const weekStartMap = new Map<string, number>();
    const baselineRows = [...(baselineDigestsRes.results || [])].sort(
      (a, b) => a.hour_ts - b.hour_ts
    );
    for (const baseRow of baselineRows) {
      const baselineItems = parseCompactItemsMap(baseRow.items_json);
      if (!baselineItems) continue;
      for (const [itemId, tuple] of Object.entries(baselineItems)) {
        if (
          !weekStartMap.has(itemId) &&
          Array.isArray(tuple) &&
          typeof tuple[0] === 'number' &&
          Number.isFinite(tuple[0]) &&
          tuple[0] > 0
        ) {
          weekStartMap.set(itemId, tuple[0]);
        }
      }
    }

    const topPairsByItem = decodeTopPairsMap(latestDigest.top_pairs_json);

    type ItemAccumulator = {
      latestHourTs: number;
      latestTuple: CompactAlvaItemTuple;
      volume24hDivine: number;
      volumeUnits24h: number;
      earliest24hPrice: number | null;
      sparkline: number[];
    };
    const accByItem = new Map<string, ItemAccumulator>();

    for (const d of recentDigests) {
      const parsed = parseCompactItemsMap(d.items_json);
      if (!parsed) continue;
      const in24h = d.hour_ts > since24hTs;
      for (const [itemId, tuple] of Object.entries(parsed)) {
        if (!Array.isArray(tuple) || tuple.length < 8) continue;
        let acc = accByItem.get(itemId);
        if (!acc) {
          acc = {
            latestHourTs: d.hour_ts,
            latestTuple: tuple,
            volume24hDivine: 0,
            volumeUnits24h: 0,
            earliest24hPrice: null,
            sparkline: [],
          };
          accByItem.set(itemId, acc);
        } else {
          acc.latestHourTs = d.hour_ts;
          acc.latestTuple = tuple;
        }
        if (in24h) {
          const priceDiv = Number(tuple[0]) || 0;
          acc.volume24hDivine += Number(tuple[3]) || 0;
          acc.volumeUnits24h += Number(tuple[4]) || 0;
          if (acc.earliest24hPrice === null && priceDiv > 0) {
            acc.earliest24hPrice = priceDiv;
          }
          acc.sparkline.push(priceDiv);
        }
      }
    }

    const items: AlvaItemPrice[] = [];
    for (const [itemId, acc] of accByItem.entries()) {
      const t = acc.latestTuple;
      const meta = resolveFallbackItem(itemId);
      const latestPriceDiv = Number(t[0]) || 0;
      const change24hPct =
        acc.sparkline.length >= 2 && acc.earliest24hPrice !== null && acc.earliest24hPrice > 0
          ? ((latestPriceDiv - acc.earliest24hPrice) / acc.earliest24hPrice) * 100
          : null;
      const weekStart = weekStartMap.get(itemId);
      const change7dPct =
        weekStart && weekStart > 0 ? ((latestPriceDiv - weekStart) / weekStart) * 100 : null;
      const isCurrentHour = acc.latestHourTs === latestHourTs;
      const topPairs = isCurrentHour ? topPairsByItem.get(itemId) : undefined;
      const priceInExalted =
        isCurrentHour || !(latestDigest.exalted_per_divine > 0)
          ? Number(t[1]) || 0
          : latestPriceDiv * latestDigest.exalted_per_divine;
      const priceInChaos =
        isCurrentHour || !(latestDigest.chaos_per_divine > 0)
          ? Number(t[2]) || 0
          : latestPriceDiv * latestDigest.chaos_per_divine;

      items.push({
        itemId,
        name: meta.name,
        nameFr: meta.nameFr,
        category: meta.category,
        icon: meta.icon,
        priceInDivine: latestPriceDiv,
        priceInExalted,
        priceInChaos,
        volume24hDivine: acc.volume24hDivine,
        volume1hDivine: isCurrentHour ? Number(t[3]) || 0 : 0,
        volumeUnits24h: acc.volumeUnits24h,
        stockHigh: Number(t[5]) || 0,
        stockLow: Number(t[6]) || 0,
        change24hPct,
        change7dPct,
        pairCount: Number(t[7]) || 0,
        sparkline: acc.sparkline,
        ...(topPairs ? { topPairs } : {}),
      });
    }

    items.sort(
      (a, b) =>
        b.volume24hDivine - a.volume24hDivine || (b.priceInDivine || 0) - (a.priceInDivine || 0)
    );

    const spreadsParsed = safeJsonParse<unknown>(latestDigest.spreads_json, []);
    const triParsed = safeJsonParse<unknown>(latestDigest.triangular_json, []);

    return {
      league,
      latestHourTs,
      hoursIncluded: recentDigests.length,
      coreRates: {
        exaltedPerDivine: latestDigest.exalted_per_divine,
        chaosPerDivine: latestDigest.chaos_per_divine,
        exaltedPerChaos: latestDigest.exalted_per_chaos,
      },
      items,
      spreads: Array.isArray(spreadsParsed) ? (spreadsParsed as SpreadOpportunity[]) : [],
      triangular: Array.isArray(triParsed) ? (triParsed as TriangularArbitrageOpportunity[]) : [],
      source: 'worker',
    };
  }

  // Legacy fallback path (pre-0004 databases without items_json populated in alva_hourly_digests)
  type AlvaItemHourlyRow = {
    hour_ts: number;
    item_id: string;
    price_divine: number;
    price_exalted: number;
    price_chaos: number;
    volume_divine: number;
    volume_units: number;
    stock_high: number;
    stock_low: number;
    pair_count: number;
    top_pairs_json?: string | null;
  };

  const loadWindowRows = async (): Promise<{ results?: AlvaItemHourlyRow[] }> => {
    // Order newest-first under the 25,000-row safety cap so 72h/168h requests never truncate latestHourTs or last 24h!
    const baseQuery = await db
      .prepare(
        `SELECT hour_ts, item_id, price_divine, price_exalted, price_chaos, volume_divine, volume_units, stock_high, stock_low, pair_count
         FROM alva_item_hourly
         WHERE league = ? AND hour_ts >= ?
         ORDER BY hour_ts DESC
         LIMIT 25000`
      )
      .bind(league, sinceHourTs)
      .all<AlvaItemHourlyRow>();
    try {
      const pairsRes = await db
        .prepare(
          `SELECT item_id, top_pairs_json
           FROM alva_item_hourly
           WHERE league = ? AND hour_ts = ? AND top_pairs_json IS NOT NULL`
        )
        .bind(league, latestHourTs)
        .all<{ item_id: string; top_pairs_json: string }>();
      const pairMap = new Map<string, string>();
      for (const p of pairsRes.results || []) {
        pairMap.set(p.item_id, p.top_pairs_json);
      }
      for (const r of baseQuery.results || []) {
        if (r.hour_ts === latestHourTs) {
          r.top_pairs_json = pairMap.get(r.item_id) ?? null;
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/top_pairs_json|no such column/i.test(msg)) throw err;
    }
    return baseQuery;
  };

  const [windowRows, weekStartRows] = await Promise.all([
    loadWindowRows(),
    db
      .prepare(
        `SELECT a.item_id, a.price_divine
         FROM alva_item_hourly a
         INNER JOIN (
           SELECT item_id, MIN(hour_ts) AS min_ts
           FROM alva_item_hourly
           WHERE league = ? AND hour_ts >= ? AND hour_ts <= ?
           GROUP BY item_id
         ) m ON a.item_id = m.item_id AND a.hour_ts = m.min_ts
         WHERE a.league = ?`
      )
      .bind(league, since7dTs, max7dBaselineTs, league)
      .all<{ item_id: string; price_divine: number }>(),
  ]);

  const weekStartMap = new Map<string, number>();
  for (const w of weekStartRows.results || []) {
    weekStartMap.set(w.item_id, w.price_divine);
  }

  const byItem = new Map<
    string,
    {
      rows: AlvaItemHourlyRow[];
      hoursSeen: Set<number>;
    }
  >();
  const distinctHours = new Set<number>();

  for (const r of windowRows.results || []) {
    distinctHours.add(r.hour_ts);
    let bucket = byItem.get(r.item_id);
    if (!bucket) {
      bucket = { rows: [], hoursSeen: new Set() };
      byItem.set(r.item_id, bucket);
    }
    bucket.rows.push(r);
    bucket.hoursSeen.add(r.hour_ts);
  }

  const items: AlvaItemPrice[] = [];
  for (const [itemId, bucket] of byItem.entries()) {
    // baseQuery fetches DESC to protect newest hours under LIMIT 25000 — sort chronologically ASC per item
    bucket.rows.sort((a, b) => a.hour_ts - b.hour_ts);
    const latest = bucket.rows[bucket.rows.length - 1];
    const meta = resolveFallbackItem(itemId);

    // Strict 24h window (> since24hTs = 24 hourly buckets, not 25)
    const last24hRows = bucket.rows.filter((r) => r.hour_ts > since24hTs);
    const earliest24h = last24hRows.find((r) => r.price_divine > 0);
    const volume24hDivine = last24hRows.reduce((acc, r) => acc + r.volume_divine, 0);
    const volumeUnits24h = last24hRows.reduce((acc, r) => acc + r.volume_units, 0);
    const change24hPct =
      last24hRows.length >= 2 && earliest24h && earliest24h.price_divine > 0
        ? ((latest.price_divine - earliest24h.price_divine) / earliest24h.price_divine) * 100
        : null;
    const weekStart = weekStartMap.get(itemId);
    const change7dPct =
      weekStart && weekStart > 0
        ? ((latest.price_divine - weekStart) / weekStart) * 100
        : null;

    let topPairs: AlvaItemPrice['topPairs'];
    if (latest.top_pairs_json) {
      try {
        const parsedPairs = JSON.parse(latest.top_pairs_json) as AlvaItemPrice['topPairs'];
        if (Array.isArray(parsedPairs) && parsedPairs.length > 0) {
          topPairs = parsedPairs;
        }
      } catch {
        topPairs = undefined;
      }
    }

    // Recalculate stale Exalted/Chaos prices against latest core FX (parity with fast path)
    const isCurrentHour = latest.hour_ts === latestHourTs;
    const priceInExalted =
      isCurrentHour || !(latestDigest.exalted_per_divine > 0)
        ? latest.price_exalted
        : latest.price_divine * latestDigest.exalted_per_divine;
    const priceInChaos =
      isCurrentHour || !(latestDigest.chaos_per_divine > 0)
        ? latest.price_chaos
        : latest.price_divine * latestDigest.chaos_per_divine;

    items.push({
      itemId,
      name: meta.name,
      nameFr: meta.nameFr,
      category: meta.category,
      icon: meta.icon,
      priceInDivine: latest.price_divine,
      priceInExalted,
      priceInChaos,
      volume24hDivine,
      volume1hDivine: isCurrentHour ? latest.volume_divine : 0,
      volumeUnits24h,
      stockHigh: latest.stock_high,
      stockLow: latest.stock_low,
      change24hPct,
      change7dPct,
      pairCount: latest.pair_count,
      sparkline: last24hRows.map((r) => r.price_divine),
      ...(topPairs ? { topPairs } : {}),
    });
  }

  items.sort(
    (a, b) =>
      b.volume24hDivine - a.volume24hDivine || (b.priceInDivine || 0) - (a.priceInDivine || 0)
  );

  const spreadsParsed = safeJsonParse<unknown>(latestDigest.spreads_json, []);
  const triParsed = safeJsonParse<unknown>(latestDigest.triangular_json, []);
  return {
    league,
    latestHourTs,
    hoursIncluded: distinctHours.size,
    coreRates: {
      exaltedPerDivine: latestDigest.exalted_per_divine,
      chaosPerDivine: latestDigest.chaos_per_divine,
      exaltedPerChaos: latestDigest.exalted_per_chaos,
    },
    items,
    spreads: Array.isArray(spreadsParsed) ? (spreadsParsed as SpreadOpportunity[]) : [],
    triangular: Array.isArray(triParsed) ? (triParsed as TriangularArbitrageOpportunity[]) : [],
    source: 'worker',
  };
}

export async function queryAlvaItemHistory(
  db: D1Database,
  league: string,
  itemId: string,
  hours = 168
): Promise<{ league: string; itemId: string; points: AlvaItemHistoryPoint[] }> {
  const clampedHours = Math.max(1, Math.min(720, hours));
  const latestDigest = await db
    .prepare(
      `SELECT hour_ts FROM alva_hourly_digests WHERE league = ? ORDER BY hour_ts DESC LIMIT 1`
    )
    .bind(league)
    .first<{ hour_ts: number }>();

  if (!latestDigest) {
    return { league, itemId, points: [] };
  }

  const sinceTs = latestDigest.hour_ts - clampedHours * 3600;

  // Fast path (Migration 0004): extract only the requested item tuple in C inside SQLite (1 row read per hour!)
  if (!itemId.includes('"') && !itemId.includes('\\')) {
    try {
      const jsonPath = `$."${itemId}"`;
      const digestRes = await db
        .prepare(
          `SELECT hour_ts, json_extract(items_json, ?) AS item_tuple, (items_json IS NOT NULL) AS has_digest
           FROM alva_hourly_digests
           WHERE league = ? AND hour_ts >= ?
           ORDER BY hour_ts ASC`
        )
        .bind(jsonPath, league, sinceTs)
        .all<{ hour_ts: number; item_tuple: string | null; has_digest: number }>();

      const digestRows = digestRes.results || [];
      if (digestRows.some((r) => Number(r.has_digest) === 1)) {
        const points: AlvaItemHistoryPoint[] = [];
        for (const r of digestRows) {
          if (!r.item_tuple) continue;
          const t = safeJsonParse<unknown>(r.item_tuple, null);
          if (!Array.isArray(t) || t.length < 6) continue;
          points.push({
            hourTs: r.hour_ts,
            priceInDivine: Number(t[0]) || 0,
            priceInExalted: Number(t[1]) || 0,
            priceInChaos: Number(t[2]) || 0,
            volumeDivine: Number(t[3]) || 0,
            volumeUnits: Number(t[4]) || 0,
            stockHigh: Number(t[5]) || 0,
          });
        }
        return { league, itemId, points };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/items_json|no such column/i.test(msg)) throw err;
    }
  }

  // Legacy fallback (pre-0004 databases)
  const res = await db
    .prepare(
      `SELECT hour_ts, price_divine, price_exalted, price_chaos, volume_divine, volume_units, stock_high
       FROM alva_item_hourly
       WHERE league = ? AND item_id = ? AND hour_ts >= ?
       ORDER BY hour_ts ASC`
    )
    .bind(league, itemId, sinceTs)
    .all<{
      hour_ts: number;
      price_divine: number;
      price_exalted: number;
      price_chaos: number;
      volume_divine: number;
      volume_units: number;
      stock_high: number;
    }>();

  const points: AlvaItemHistoryPoint[] = (res.results || []).map((r) => ({
    hourTs: r.hour_ts,
    priceInDivine: r.price_divine,
    priceInExalted: r.price_exalted,
    priceInChaos: r.price_chaos,
    volumeDivine: r.volume_divine,
    volumeUnits: r.volume_units,
    stockHigh: r.stock_high,
  }));

  return { league, itemId, points };
}
