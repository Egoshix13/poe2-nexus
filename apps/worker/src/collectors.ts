import {
  ALVA_LEAGUES,
  BRAND,
  COW_LEAGUES,
  GGG_ENDPOINTS,
  buildAlvaOverview,
  computeFactionPoint,
  diffCastleSnapshots,
  type CastleEvent,
  type CastleRecord,
  type CastlesSnapshot,
  type CoWLeague,
  type RawAlvaHourlyResponse,
} from '@poe2-nexus/shared/core';
import { notifyWarEventsDiscord } from './discord.js';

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
    throw new Error(`GGG Castles API HTTP ${res.status} for ${league}`);
  }
  const body = (await res.json()) as { data: CastleRecord[]; meta: { last_update: string } };
  return {
    league,
    data: body.data || [],
    meta: body.meta || { last_update: new Date().toISOString() },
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
    const prevCastles = JSON.parse(prevRow.castles_json) as CastleRecord[];
    events = diffCastleSnapshots(league, prevCastles, snap.data, nowIso);
    for (const ev of events) {
      statements.push(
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
      );
    }
  }
  const eventsCount = events.length;

  statements.push(
    db
      .prepare(
        `INSERT OR REPLACE INTO sync_state (key, value, updated_at) VALUES (?, ?, ?)`
      )
      .bind(`castles:${league}`, lastUpdate, nowIso)
  );

  await db.batch(statements);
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
    throw new Error(`GGG Currency Exchange HTTP ${res.status} for hour ${hourTs}`);
  }
  return (await res.json()) as RawAlvaHourlyResponse;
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

    // Chunked D1 batch inserts for item time-series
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
      totalItemsStored += slice.length;
    }
  }

  await db
    .prepare(`INSERT OR REPLACE INTO sync_state (key, value, updated_at) VALUES (?, ?, ?)`)
    .bind('alva:last_hour_ts', String(hourTs), nowIso)
    .run();

  log('info', 'alva_hour_synced', { hourTs, leaguesStored, totalItemsStored });
  return { hourTs, leaguesStored, totalItemsStored };
}

export async function syncRecentAlvaHours(db: D1Database, maxCatchupHours = 3) {
  const targetHour = getLatestCompletedHourTs();
  const state = await db
    .prepare(`SELECT value FROM sync_state WHERE key = 'alva:last_hour_ts'`)
    .first<{ value: string }>();

  const lastSynced = state ? Number(state.value) : targetHour - maxCatchupHours * 3600;
  const hoursToFetch: number[] = [];
  let cursor = Math.max(lastSynced + 3600, targetHour - (maxCatchupHours - 1) * 3600);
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
