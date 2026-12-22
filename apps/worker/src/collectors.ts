import {
  ALVA_LEAGUES,
  BRAND,
  COW_LEAGUES,
  GGG_ENDPOINTS,
  buildAlvaOverview,
  computeFactionPoint,
  diffCastleSnapshots,
  type AlvaItemPrice,
  type CastleEvent,
  type CastleRecord,
  type CastlesSnapshot,
  type CoWLeague,
  type RawAlvaHourlyResponse,
  type RawAlvaMarket,
} from '@poe2-nexus/shared/core';
import { notifyWarEventsDiscord, redactWebhookError } from './discord.js';

/**
 * Compact per-item tuple stored inside alva_hourly_digests.items_json:
 * [priceDivine, priceExalted, priceChaos, volume1hDivine, volumeUnits1h, stockHigh, stockLow, pairCount]
 */
export type CompactAlvaItemTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/**
 * Compact per-pair tuple stored inside alva_hourly_digests.top_pairs_json:
 * [counterItemId, vwapCounterPerItem, volume1hDivine, stockItem, stockCounter]
 */
export type CompactAlvaTopPairTuple = [string, number, number, number, number];

export class UpstreamHttpError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'UpstreamHttpError';
    this.status = status;
  }
}

export function compactNum(n: number): number {
  if (!Number.isFinite(n) || n === 0) return 0;
  if (Number.isInteger(n)) return n;
  return Number(n.toPrecision(7));
}

export function normalizeIsoTimestamp(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

export function serializeDigestItems(items: AlvaItemPrice[]): {
  itemsJson: string;
  topPairsJson: string;
} {
  const itemsMap: Record<string, CompactAlvaItemTuple> = Object.create(null);
  const topPairsMap: Record<string, CompactAlvaTopPairTuple[]> = Object.create(null);
  for (const item of items) {
    itemsMap[item.itemId] = [
      compactNum(item.priceInDivine ?? 0),
      compactNum(item.priceInExalted ?? 0),
      compactNum(item.priceInChaos ?? 0),
      compactNum(item.volume1hDivine),
      compactNum(item.volumeUnits24h),
      Math.round(item.stockHigh),
      Math.round(item.stockLow),
      Math.round(item.pairCount),
    ];
    if (item.topPairs && item.topPairs.length > 0) {
      topPairsMap[item.itemId] = item.topPairs.map((p) => [
        p.counterItemId,
        compactNum(p.vwapCounterPerItem),
        compactNum(p.volume1hDivine),
        Math.round(p.stockItem),
        Math.round(p.stockCounter),
      ]);
    }
  }
  return {
    itemsJson: JSON.stringify(itemsMap),
    topPairsJson: JSON.stringify(topPairsMap),
  };
}

function log(level: 'info' | 'warn' | 'error', event: string, data: Record<string, unknown> = {}) {
  const payload = JSON.stringify({ ts: new Date().toISOString(), level, event, ...data });
  if (level === 'error') {
    console.error(payload);
  } else if (level === 'warn') {
    console.warn(payload);
  } else {
    console.log(payload);
  }
}

function isValidAlvaMarket(m: unknown): m is RawAlvaMarket {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
  const rec = m as Partial<RawAlvaMarket>;
  return (
    typeof rec.league === 'string' &&
    Array.isArray(rec.market_pair) &&
    rec.market_pair.length === 2 &&
    typeof rec.market_pair[0] === 'string' &&
    typeof rec.market_pair[1] === 'string'
  );
}

export async function fetchCastlesFromGGG(league: CoWLeague): Promise<CastlesSnapshot> {
  const url = `${GGG_ENDPOINTS.castlesBase}/${encodeURIComponent(league)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': BRAND.userAgent, Accept: 'application/json' },
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    void res.body?.cancel();
    throw new UpstreamHttpError(`GGG Castles API HTTP ${res.status} for ${league}`, res.status);
  }
  const body = (await res.json()) as { data?: unknown; meta?: { last_update?: unknown } } | null;
  const data = Array.isArray(body?.data) ? (body.data as CastleRecord[]) : [];
  const rawLastUpdate = typeof body?.meta?.last_update === 'string' ? body.meta.last_update : '';
  const normalizedLastUpdate = normalizeIsoTimestamp(rawLastUpdate);
  if (data.length === 0 || !normalizedLastUpdate) {
    throw new Error(
      `GGG Castles API returned empty payload or invalid meta.last_update for ${league}`
    );
  }
  return {
    league,
    data,
    meta: { last_update: normalizedLastUpdate },
    fetchedAt: new Date().toISOString(),
    source: 'worker',
  };
}

export async function syncCastlesForLeague(
  db: D1Database,
  league: CoWLeague,
  discordWebhookUrl?: string
): Promise<{
  inserted: boolean;
  eventsCount: number;
  lastUpdate: string;
}> {
  const snap = await fetchCastlesFromGGG(league);
  const lastUpdate = snap.meta.last_update;
  const nextMs = Date.parse(lastUpdate);
  if (!Number.isFinite(nextMs)) {
    throw new Error(`Invalid normalized last_update for ${league}`);
  }

  // Order by last_update DESC using UNIQUE(league, last_update) index (immune to out-of-order captured_at)
  const prevRow = await db
    .prepare(
      `SELECT last_update, castles_json FROM castle_snapshots
       WHERE league = ? ORDER BY last_update DESC LIMIT 1`
    )
    .bind(league)
    .first<{ last_update: string; castles_json: string }>();

  if (prevRow) {
    if (prevRow.last_update === lastUpdate) {
      // Quiet-period heartbeat: refresh sync_state.updated_at when GGG's snapshot is unchanged
      // so /api/health does not false-alarm as degraded while the 5-minute cron is healthy.
      const heartbeatIso = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO sync_state (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET
             updated_at = excluded.updated_at
           WHERE sync_state.value = excluded.value`
        )
        .bind(`castles:${league}`, lastUpdate, heartbeatIso)
        .run();
      return { inserted: false, eventsCount: 0, lastUpdate };
    }
    const prevMs = Date.parse(prevRow.last_update);
    if (Number.isFinite(prevMs) && nextMs <= prevMs) {
      return { inserted: false, eventsCount: 0, lastUpdate };
    }
  }

  const nowIso = new Date().toISOString();
  const counts = computeFactionPoint(snap.data, nowIso);

  // Guard against concurrent out-of-order inserts: only insert if no newer/equal snapshot committed while in-flight
  const insertResult = await db
    .prepare(
      `INSERT OR IGNORE INTO castle_snapshots
        (league, last_update, captured_at, ezomyte_count, maraketh_count, karui_count, total_commanders, castles_json)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM castle_snapshots WHERE league = ? AND last_update >= ?
       )`
    )
    .bind(
      league,
      lastUpdate,
      nowIso,
      counts.Ezomyte,
      counts.Maraketh,
      counts.Karui,
      counts.totalCommanders,
      JSON.stringify(snap.data),
      league,
      lastUpdate
    )
    .run();

  const insertedChanges = Number(insertResult?.meta?.changes ?? 1);
  if (insertedChanges === 0) {
    return { inserted: false, eventsCount: 0, lastUpdate };
  }

  let events: CastleEvent[] = [];
  if (prevRow?.castles_json) {
    let prevCastles: CastleRecord[] = [];
    try {
      const parsed = JSON.parse(prevRow.castles_json) as unknown;
      if (Array.isArray(parsed)) prevCastles = parsed as CastleRecord[];
    } catch {
      prevCastles = [];
    }
    // Use canonical snapshot lastUpdate (deterministic across concurrent cron/manual runs)
    events = diffCastleSnapshots(league, prevCastles, snap.data, lastUpdate);
  }
  const eventsCount = events.length;

  // Monotonic sync_state update + chunked castle_events inserts (atomic with first chunk)
  const syncStateStmt = db
    .prepare(
      `INSERT INTO sync_state (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at
       WHERE excluded.value > sync_state.value`
    )
    .bind(`castles:${league}`, lastUpdate, nowIso);

  const eventStmts = events.map((ev) => {
    const normalizedEvTs = normalizeIsoTimestamp(ev.timestamp) ?? lastUpdate;
    return db
      .prepare(
        `INSERT OR IGNORE INTO castle_events
          (id, league, castle_index, event_type, old_faction, new_faction, old_account, new_account, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        ev.id,
        ev.league,
        ev.castleIndex,
        ev.eventType,
        ev.oldFaction ?? null,
        ev.newFaction ?? null,
        ev.oldAccount ?? null,
        ev.newAccount ?? null,
        normalizedEvTs
      );
  });

  const EVENT_CHUNK = 45;
  if (eventStmts.length === 0) {
    await db.batch([syncStateStmt]);
  } else {
    await db.batch([syncStateStmt, ...eventStmts.slice(0, EVENT_CHUNK)]);
    for (let i = EVENT_CHUNK; i < eventStmts.length; i += EVENT_CHUNK) {
      await db.batch(eventStmts.slice(i, i + EVENT_CHUNK));
    }
  }

  log('info', 'castles_synced', { league, lastUpdate, castles: snap.data.length, eventsCount });

  // Optional Discord alert for major Conquerors of Wraeclast updates (only when secret DISCORD_WEBHOOK_URL is set)
  if (league === 'Conquerors of Wraeclast' && events.length > 0 && discordWebhookUrl) {
    await notifyWarEventsDiscord(discordWebhookUrl, league, events);
  }

  return { inserted: true, eventsCount, lastUpdate };
}

export async function syncAllCastles(db: D1Database, discordWebhookUrl?: string) {
  const settled = await Promise.allSettled(
    COW_LEAGUES.map(async (league) => {
      const r = await syncCastlesForLeague(db, league, discordWebhookUrl);
      return { league, ok: true as const, ...r };
    })
  );

  return settled.map((res, idx) => {
    const league = COW_LEAGUES[idx];
    if (res.status === 'fulfilled') return res.value;
    const safeErr = redactWebhookError(String(res.reason), discordWebhookUrl);
    log('error', 'castles_sync_failed', { league, error: safeErr });
    return { league, ok: false as const, error: safeErr };
  });
}

export async function fetchAlvaHourFromGGG(hourTs: number): Promise<RawAlvaHourlyResponse> {
  const url = `${GGG_ENDPOINTS.currencyExchangeBase}/${hourTs}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': BRAND.userAgent, Accept: 'application/json' },
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    void res.body?.cancel();
    throw new UpstreamHttpError(
      `GGG Currency Exchange HTTP ${res.status} for hour ${hourTs}`,
      res.status
    );
  }
  const parsed = (await res.json()) as Partial<RawAlvaHourlyResponse> | null;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`GGG Currency Exchange returned invalid JSON payload for hour ${hourTs}`);
  }
  const markets = Array.isArray(parsed.markets) ? parsed.markets.filter(isValidAlvaMarket) : [];
  return {
    next_change_id:
      typeof parsed.next_change_id === 'number' && Number.isFinite(parsed.next_change_id)
        ? parsed.next_change_id
        : hourTs + 3600,
    markets,
  };
}

/**
 * Returns the latest completed Alva hourly bucket timestamp using a 3-minute safety buffer
 * (3780s = 63m) so the hourly `5 * * * *` cron is never sensitive to early scheduler jitter at :05:00.
 */
export function getLatestCompletedHourTs(nowMs = Date.now()): number {
  const nowSec = Math.floor(nowMs / 1000) - 3780;
  return nowSec - (((nowSec % 3600) + 3600) % 3600);
}

export async function syncAlvaHour(db: D1Database, hourTs: number): Promise<{
  hourTs: number;
  leaguesStored: number;
  totalItemsStored: number;
}> {
  const raw = await fetchAlvaHourFromGGG(hourTs);
  if (!raw.markets || raw.markets.length === 0) {
    return { hourTs, leaguesStored: 0, totalItemsStored: 0 };
  }

  const nowIso = new Date().toISOString();
  const preparedLeagues: Array<{
    league: string;
    marketCount: number;
    overview: ReturnType<typeof buildAlvaOverview>;
    itemsJson: string;
    topPairsJson: string;
  }> = [];

  let totalItemsStored = 0;
  for (const league of ALVA_LEAGUES) {
    const leagueMarkets = raw.markets.filter((m) => m.league === league);
    if (leagueMarkets.length === 0) continue;

    const overview = buildAlvaOverview(league, [{ hourTs, markets: leagueMarkets }], 'worker');
    totalItemsStored += overview.items.length;
    const { itemsJson, topPairsJson } = serializeDigestItems(overview.items);
    preparedLeagues.push({
      league,
      marketCount: leagueMarkets.length,
      overview,
      itemsJson,
      topPairsJson,
    });
  }

  const leaguesStored = preparedLeagues.length;
  if (leaguesStored === 0) {
    return { hourTs, leaguesStored: 0, totalItemsStored: 0 };
  }

  const monotonicCursorStmt = db
    .prepare(
      `INSERT INTO sync_state (key, value, updated_at) VALUES ('alva:last_hour_ts', ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at
       WHERE CAST(sync_state.value AS INTEGER) < CAST(excluded.value AS INTEGER)`
    )
    .bind(String(hourTs), nowIso);

  // Single atomic batch across all leagues + monotonic cursor (~5 statements total, ~288 D1 writes/day)
  try {
    const batchStmts = preparedLeagues.map(({ league, marketCount, overview, itemsJson, topPairsJson }) =>
      db
        .prepare(
          `INSERT OR REPLACE INTO alva_hourly_digests
            (hour_ts, league, exalted_per_divine, chaos_per_divine, exalted_per_chaos, market_count, spreads_json, triangular_json, ingested_at, items_json, top_pairs_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          hourTs,
          league,
          overview.coreRates.exaltedPerDivine,
          overview.coreRates.chaosPerDivine,
          overview.coreRates.exaltedPerChaos,
          marketCount,
          JSON.stringify(overview.spreads),
          JSON.stringify(overview.triangular),
          nowIso,
          itemsJson,
          topPairsJson
        )
    );
    batchStmts.push(monotonicCursorStmt);
    await db.batch(batchStmts);
  } catch (err) {
    // Graceful fallback for unmigrated self-hosted D1 databases without migration 0004
    const msg = err instanceof Error ? err.message : String(err);
    if (!/items_json|top_pairs_json|no such column|has no column/i.test(msg)) {
      throw err;
    }
    const CHUNK = 50;
    for (const { league, marketCount, overview } of preparedLeagues) {
      for (let i = 0; i < overview.items.length; i += CHUNK) {
        const slice = overview.items.slice(i, i + CHUNK);
        const stmts = slice.map((item) =>
          db
            .prepare(
              `INSERT OR REPLACE INTO alva_item_hourly
                (hour_ts, league, item_id, price_divine, price_exalted, price_chaos, volume_divine, volume_units, stock_high, stock_low, pair_count, top_pairs_json)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              hourTs,
              league,
              item.itemId,
              item.priceInDivine ?? 0,
              item.priceInExalted ?? 0,
              item.priceInChaos ?? 0,
              item.volume1hDivine,
              item.volumeUnits24h,
              item.stockHigh,
              item.stockLow,
              item.pairCount,
              item.topPairs && item.topPairs.length > 0 ? JSON.stringify(item.topPairs) : null
            )
        );
        await db.batch(stmts);
      }
      await db
        .prepare(
          `INSERT OR REPLACE INTO alva_hourly_digests
            (hour_ts, league, exalted_per_divine, chaos_per_divine, exalted_per_chaos, market_count, spreads_json, triangular_json, ingested_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          hourTs,
          league,
          overview.coreRates.exaltedPerDivine,
          overview.coreRates.chaosPerDivine,
          overview.coreRates.exaltedPerChaos,
          marketCount,
          JSON.stringify(overview.spreads),
          JSON.stringify(overview.triangular),
          nowIso
        )
        .run();
    }
    await db.batch([monotonicCursorStmt]);
  }

  log('info', 'alva_hour_synced', { hourTs, leaguesStored, totalItemsStored });
  return { hourTs, leaguesStored, totalItemsStored };
}

export async function syncRecentAlvaHours(db: D1Database, maxCatchupHours = 3) {
  const targetHour = getLatestCompletedHourTs();
  const state = await db
    .prepare(`SELECT value FROM sync_state WHERE key = 'alva:last_hour_ts'`)
    .first<{ value: string }>();

  const parsedLast = state ? Number(state.value) : NaN;
  const lastSynced =
    Number.isFinite(parsedLast) && parsedLast > 0
      ? parsedLast
      : targetHour - maxCatchupHours * 3600;
  const hoursToFetch: number[] = [];
  const catchupFloor = targetHour - (maxCatchupHours - 1) * 3600;
  if (lastSynced + 3600 < catchupFloor) {
    log('warn', 'alva_catchup_gap_skipped', { lastSynced, catchupFloor, targetHour });
  }
  let cursor = Math.max(lastSynced + 3600, catchupFloor);
  while (cursor <= targetHour && hoursToFetch.length < maxCatchupHours) {
    hoursToFetch.push(cursor);
    cursor += 3600;
  }
  if (hoursToFetch.length === 0 && lastSynced < targetHour) {
    hoursToFetch.push(targetHour);
  }

  const results = [];
  for (const h of hoursToFetch) {
    try {
      results.push({ ok: true, ...(await syncAlvaHour(db, h)) });
    } catch (err) {
      const isPermanent404 = err instanceof UpstreamHttpError && err.status === 404;
      if (isPermanent404) {
        log('warn', 'alva_hour_missing_404', { hourTs: h, error: String(err) });
        results.push({ ok: false, hourTs: h, status: 404, error: String(err) });
        // Do not block newer completed hours for 3h when a single GGG maintenance hour is missing (404)
        continue;
      }
      log('error', 'alva_sync_failed', { hourTs: h, error: String(err) });
      results.push({ ok: false, hourTs: h, error: String(err) });
      // Stop advancing past transient 5xx/network errors so the next cron cleanly retries the missing hour
      break;
    }
  }
  return results;
}

export interface PruneResult {
  retentionDays: number;
  castleSnapshotsDeleted: number;
  castleEventsDeleted: number;
  alvaDigestsDeleted: number;
  alvaItemsDeleted: number;
}

/**
 * Enforces bounded D1 storage retention using quota-safe chunked deletes so daily pruning
 * can never exceed Cloudflare D1 Free Plan's 100,000 rows_written/day limit.
 */
export async function pruneOldRecords(db: D1Database, retentionDays = 90): Promise<PruneResult> {
  const clampedDays = Math.max(7, Math.min(365, retentionDays));
  const cutoffIso = new Date(Date.now() - clampedDays * 86400 * 1000).toISOString();
  const cutoffHourTs = Math.floor(Date.now() / 1000) - clampedDays * 86400;

  const batchRes = await db.batch([
    db
      .prepare(
        `DELETE FROM castle_snapshots
         WHERE id IN (
           SELECT id FROM castle_snapshots WHERE captured_at < ? ORDER BY captured_at ASC LIMIT 2500
         )`
      )
      .bind(cutoffIso),
    db
      .prepare(
        `DELETE FROM castle_events
         WHERE rowid IN (
           SELECT rowid FROM castle_events WHERE timestamp < ? ORDER BY timestamp ASC LIMIT 2500
         )`
      )
      .bind(cutoffIso),
    db
      .prepare(
        `DELETE FROM alva_hourly_digests
         WHERE rowid IN (
           SELECT rowid FROM alva_hourly_digests WHERE hour_ts < ? ORDER BY hour_ts ASC LIMIT 500
         )`
      )
      .bind(cutoffHourTs),
    db
      .prepare(
        `DELETE FROM alva_item_hourly
         WHERE rowid IN (
           SELECT rowid FROM alva_item_hourly WHERE hour_ts < ? ORDER BY hour_ts ASC LIMIT 5000
         )`
      )
      .bind(cutoffHourTs),
  ]);

  const result: PruneResult = {
    retentionDays: clampedDays,
    castleSnapshotsDeleted: Number(batchRes[0]?.meta?.changes ?? 0),
    castleEventsDeleted: Number(batchRes[1]?.meta?.changes ?? 0),
    alvaDigestsDeleted: Number(batchRes[2]?.meta?.changes ?? 0),
    alvaItemsDeleted: Number(batchRes[3]?.meta?.changes ?? 0),
  };

  log('info', 'd1_retention_pruned', { ...result });
  return result;
}
