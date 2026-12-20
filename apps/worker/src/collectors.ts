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
} from '@poe2-nexus/shared/core';
import { notifyWarEventsDiscord } from './discord.js';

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

export function compactNum(n: number): number {
  if (!Number.isFinite(n) || n === 0) return 0;
  if (Number.isInteger(n)) return n;
  return Number(n.toPrecision(7));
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
  console.log(JSON.stringify({ ts: new Date().toISOString(), level, event, ...data }));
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
    throw new Error(`GGG Castles API HTTP ${res.status} for ${league}`);
  }
  const body = (await res.json()) as { data?: unknown; meta?: { last_update?: string } };
  const data = Array.isArray(body?.data) ? (body.data as CastleRecord[]) : [];
  const lastUpdate =
    typeof body?.meta?.last_update === 'string' && body.meta.last_update.trim()
      ? body.meta.last_update.trim()
      : '';
  if (data.length === 0 || !lastUpdate) {
    throw new Error(`GGG Castles API returned empty payload or missing meta.last_update for ${league}`);
  }
  return {
    league,
    data,
    meta: { last_update: lastUpdate },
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

  const prevRow = await db
    .prepare(
      `SELECT last_update, castles_json FROM castle_snapshots
       WHERE league = ? ORDER BY captured_at DESC LIMIT 1`
    )
    .bind(league)
    .first<{ last_update: string; castles_json: string }>();

  if (prevRow) {
    if (prevRow.last_update === lastUpdate) {
      return { inserted: false, eventsCount: 0, lastUpdate };
    }
    const prevMs = Date.parse(prevRow.last_update);
    const nextMs = Date.parse(lastUpdate);
    if (Number.isFinite(prevMs) && Number.isFinite(nextMs) && nextMs <= prevMs) {
      return { inserted: false, eventsCount: 0, lastUpdate };
    }
  }

  const nowIso = new Date().toISOString();
  const counts = computeFactionPoint(snap.data, nowIso);
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT OR IGNORE INTO castle_snapshots
          (league, last_update, captured_at, ezomyte_count, maraketh_count, karui_count, total_commanders, castles_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        league,
        lastUpdate,
        nowIso,
        counts.Ezomyte,
        counts.Maraketh,
        counts.Karui,
        counts.totalCommanders,
        JSON.stringify(snap.data)
      ),
  ];

  let events: CastleEvent[] = [];
  if (prevRow?.castles_json) {
    let prevCastles: CastleRecord[] = [];
    try {
      const parsed = JSON.parse(prevRow.castles_json) as unknown;
      if (Array.isArray(parsed)) prevCastles = parsed as CastleRecord[];
    } catch {
      prevCastles = [];
    }
    // Use snapshot lastUpdate (deterministic across concurrent cron/manual runs) instead of wall-clock nowIso
    events = diffCastleSnapshots(league, prevCastles, snap.data, lastUpdate);
  }
  const eventsCount = events.length;

  const snapBatch = await db.batch([
    statements[0],
    db
      .prepare(`INSERT OR REPLACE INTO sync_state (key, value, updated_at) VALUES (?, ?, ?)`)
      .bind(`castles:${league}`, lastUpdate, nowIso),
  ]);
  const insertedChanges = Number(snapBatch[0]?.meta?.changes ?? 1);
  if (insertedChanges === 0) {
    return { inserted: false, eventsCount: 0, lastUpdate };
  }

  // Insert castle_events in chunks of 50 to avoid D1 batch statement limits
  const EVENT_CHUNK = 50;
  for (let i = 0; i < events.length; i += EVENT_CHUNK) {
    const slice = events.slice(i, i + EVENT_CHUNK);
    await db.batch(
      slice.map((ev) =>
        db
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
            ev.timestamp
          )
      )
    );
  }

  log('info', 'castles_synced', { league, lastUpdate, castles: snap.data.length, eventsCount });

  // Optional Discord alert for major Conquerors of Wraeclast updates (only when secret DISCORD_WEBHOOK_URL is set)
  if (league === 'Conquerors of Wraeclast' && events.length > 0 && discordWebhookUrl) {
    await notifyWarEventsDiscord(discordWebhookUrl, league, events);
  }

  return { inserted: true, eventsCount, lastUpdate };
}

export async function syncAllCastles(db: D1Database, discordWebhookUrl?: string) {
  const results = [];
  for (const league of COW_LEAGUES) {
    try {
      const r = await syncCastlesForLeague(db, league, discordWebhookUrl);
      results.push({ league, ok: true, ...r });
    } catch (err) {
      log('error', 'castles_sync_failed', { league, error: String(err) });
      results.push({ league, ok: false, error: String(err) });
    }
  }
  return results;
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
    throw new Error(`GGG Currency Exchange HTTP ${res.status} for hour ${hourTs}`);
  }
  const parsed = (await res.json()) as Partial<RawAlvaHourlyResponse>;
  return {
    next_change_id: parsed.next_change_id ?? hourTs + 3600,
    markets: Array.isArray(parsed.markets) ? parsed.markets : [],
  } as RawAlvaHourlyResponse;
}

export function getLatestCompletedHourTs(): number {
  const nowSec = Math.floor(Date.now() / 1000) - 3900; // completed hour with 5m margin
  return nowSec - (nowSec % 3600);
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
  let leaguesStored = 0;
  let totalItemsStored = 0;

  for (const league of ALVA_LEAGUES) {
    const leagueMarkets = raw.markets.filter((m) => m.league === league);
    if (leagueMarkets.length === 0) continue;

    const overview = buildAlvaOverview(league, [{ hourTs, markets: leagueMarkets }], 'worker');
    leaguesStored++;
    totalItemsStored += overview.items.length;

    const { itemsJson, topPairsJson } = serializeDigestItems(overview.items);

    // Single-row write per (hour_ts, league) into alva_hourly_digests (~288 D1 writes/day vs ~92,000/day in alva_item_hourly)
    try {
      await db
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
          leagueMarkets.length,
          JSON.stringify(overview.spreads),
          JSON.stringify(overview.triangular),
          nowIso,
          itemsJson,
          topPairsJson
        )
        .run();
    } catch (err) {
      // Graceful fallback for unmigrated self-hosted D1 databases without migration 0004
      const msg = err instanceof Error ? err.message : String(err);
      if (!/items_json|top_pairs_json|no such column|has no column/i.test(msg)) {
        throw err;
      }
      const CHUNK = 50;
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
          leagueMarkets.length,
          JSON.stringify(overview.spreads),
          JSON.stringify(overview.triangular),
          nowIso
        )
        .run();
    }
  }

  // Only advance cursor when at least one tracked league actually had data stored
  if (leaguesStored > 0) {
    await db
      .prepare(`INSERT OR REPLACE INTO sync_state (key, value, updated_at) VALUES (?, ?, ?)`)
      .bind('alva:last_hour_ts', String(hourTs), nowIso)
      .run();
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
      log('error', 'alva_sync_failed', { hourTs: h, error: String(err) });
      results.push({ ok: false, hourTs: h, error: String(err) });
      // Stop advancing cursor past a failed hour so the next cron cleanly retries the missing hour
      break;
    }
  }
  return results;
}

/**
 * Enforces bounded D1 storage retention by pruning snapshots/digests older than `retentionDays`.
 */
export async function pruneOldRecords(db: D1Database, retentionDays = 90): Promise<void> {
  const clampedDays = Math.max(7, Math.min(365, retentionDays));
  const cutoffIso = new Date(Date.now() - clampedDays * 86400 * 1000).toISOString();
  const cutoffHourTs = Math.floor(Date.now() / 1000) - clampedDays * 86400;

  await db.batch([
    db.prepare(`DELETE FROM castle_snapshots WHERE captured_at < ?`).bind(cutoffIso),
    db.prepare(`DELETE FROM castle_events WHERE timestamp < ?`).bind(cutoffIso),
    db.prepare(`DELETE FROM alva_hourly_digests WHERE hour_ts < ?`).bind(cutoffHourTs),
    db.prepare(`DELETE FROM alva_item_hourly WHERE hour_ts < ?`).bind(cutoffHourTs),
  ]);
  log('info', 'd1_retention_pruned', { retentionDays: clampedDays });
}
