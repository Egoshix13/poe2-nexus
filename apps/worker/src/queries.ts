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
} from './collectors.js';

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function queryLatestCastles(
  db: D1Database,
  league: CoWLeague
): Promise<CastlesSnapshot> {
  const row = await db
    .prepare(
      `SELECT last_update, captured_at, castles_json
       FROM castle_snapshots WHERE league = ? ORDER BY captured_at DESC LIMIT 1`
    )
    .bind(league)
    .first<{ last_update: string; captured_at: string; castles_json: string }>();

  if (row) {
    const parsed = safeJsonParse<unknown>(row.castles_json, []);
    return {
      league,
      data: Array.isArray(parsed) ? (parsed as CastleRecord[]) : [],
      meta: { last_update: row.last_update },
      fetchedAt: row.captured_at,
      source: 'worker',
    };
  }

  // Cold-start fallback directly to GGG
  return await fetchCastlesFromGGG(league);
}

export async function queryCastlesHistory(
  db: D1Database,
  league: CoWLeague,
  hours: number
): Promise<WorkerCastlesHistoryResponse> {
  const clampedHours = Math.max(1, Math.min(720, hours));
  const sinceIso = new Date(Date.now() - clampedHours * 3600 * 1000).toISOString();
  // Bucket snapshots across the entire requested window so 7d/30d queries don't truncate to ~24h (LIMIT 288)
  const bucketSeconds = Math.max(300, Math.ceil((clampedHours * 3600) / 95));

  const [snapsRes, eventsRes] = await Promise.all([
    db
      .prepare(
        `SELECT c.captured_at, c.ezomyte_count, c.maraketh_count, c.karui_count, c.total_commanders, c.castles_json
         FROM castle_snapshots c
         INNER JOIN (
           SELECT MAX(id) AS max_id
           FROM castle_snapshots
           WHERE league = ? AND captured_at >= ?
           GROUP BY CAST(CAST(strftime('%s', captured_at) AS INTEGER) / ? AS INTEGER)
         ) b ON c.id = b.max_id
         WHERE c.league = ?
         ORDER BY c.captured_at ASC
         LIMIT 97`
      )
      .bind(league, sinceIso, bucketSeconds, league)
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
  const latestDigest = await db
    .prepare(
      `SELECT hour_ts, exalted_per_divine, chaos_per_divine, exalted_per_chaos, spreads_json, triangular_json
       FROM alva_hourly_digests
       WHERE league = ?
       ORDER BY hour_ts DESC
       LIMIT 1`
    )
    .bind(league)
    .first<{
      hour_ts: number;
      exalted_per_divine: number;
      chaos_per_divine: number;
      exalted_per_chaos: number;
      spreads_json: string;
      triangular_json: string;
    }>();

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
  const since24hTs = latestHourTs - 24 * 3600;
  for (const [itemId, bucket] of byItem.entries()) {
    // baseQuery fetches DESC to protect newest hours under LIMIT 25000 — sort chronologically ASC per item
    bucket.rows.sort((a, b) => a.hour_ts - b.hour_ts);
    const latest = bucket.rows[bucket.rows.length - 1];
    const meta = resolveFallbackItem(itemId);

    // Strict 24h window (> since24hTs = 24 hourly buckets, not 25)
    const last24hRows = bucket.rows.filter((r) => r.hour_ts > since24hTs);
    const earliest24h = last24hRows[0];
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

    items.push({
      itemId,
      name: meta.name,
      nameFr: meta.nameFr,
      category: meta.category,
      icon: meta.icon,
      priceInDivine: latest.price_divine,
      priceInExalted: latest.price_exalted,
      priceInChaos: latest.price_chaos,
      volume24hDivine,
      volume1hDivine: latest.hour_ts === latestHourTs ? latest.volume_divine : 0,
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

  items.sort((a, b) => b.volume24hDivine - a.volume24hDivine || (b.priceInDivine || 0) - (a.priceInDivine || 0));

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
  const anchorTs = latestDigest?.hour_ts ?? getLatestCompletedHourTs();
  const sinceTs = anchorTs - clampedHours * 3600;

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
