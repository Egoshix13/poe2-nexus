import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  compactNum,
  fetchAlvaHourFromGGG,
  fetchCastlesFromGGG,
  getLatestCompletedHourTs,
  normalizeIsoTimestamp,
  pruneOldRecords,
  serializeDigestItems,
  syncAllCastles,
  syncAlvaHour,
  syncCastlesForLeague,
  syncRecentAlvaHours,
} from './collectors.js';
import {
  buildWarEventsDiscordPayload,
  isValidDiscordWebhookUrl,
  notifyWarEventsDiscord,
  redactWebhookError,
  sanitizeDiscordText,
} from './discord.js';
import worker, { buildCanonicalCacheKey, resetAdminRateLimitState } from './index.js';
import {
  queryAlvaItemHistory,
  queryAlvaOverview,
  queryCastlesHistory,
  queryHealthFreshness,
  queryLatestCastles,
} from './queries.js';
import type { CastleRecord, RawAlvaMarket } from '@poe2-nexus/shared/core';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = resolve(__dirname, '../migrations');

const DIV_ID = 'Metadata/Items/Currency/CurrencyModValues';
const EXA_ID = 'Metadata/Items/Currency/CurrencyAddModToRare';
const CHA_ID = 'Metadata/Items/Currency/CurrencyRerollRare';
const OMEN_ID = 'Metadata/Items/Currency/OmenOfWhittling';

function createMockDb() {
  const prepared = {
    bind: () => prepared,
    first: async () => null,
    all: async () => ({ results: [] }),
    run: async () => ({ success: true, meta: { changes: 1 } }),
  };
  return {
    prepare: () => prepared,
    batch: async () => [],
  } as unknown as D1Database;
}

/**
 * Real in-memory SQLite adapter implementing the Cloudflare D1 prepared-statement & batch API.
 * Executes actual migrations 0001..0004 and verifies real SQLite SQL, JSON1, indexes, and constraints.
 */
function createSqliteD1(migrationFiles: string[] = [
  '0001_init.sql',
  '0002_alva_top_pairs.sql',
  '0003_timestamp_indexes.sql',
  '0004_alva_digest_items.sql',
]): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  for (const file of migrationFiles) {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, file), 'utf8');
    raw.exec(sql);
  }

  type StmtHandle = {
    sql: string;
    params: unknown[];
    bind: (...args: unknown[]) => StmtHandle;
    first: <T = Record<string, unknown>>() => Promise<T | null>;
    all: <T = Record<string, unknown>>() => Promise<{ results: T[]; success: true; meta: Record<string, unknown> }>;
    run: () => Promise<{ success: true; meta: { changes: number } }>;
  };

  const makeStmt = (sql: string, params: unknown[] = []): StmtHandle => ({
    sql,
    params,
    bind: (...args: unknown[]) => makeStmt(sql, args),
    first: async <T = Record<string, unknown>>() => {
      const row = raw.prepare(sql).get(...(params as never[])) as T | undefined;
      return row ?? null;
    },
    all: async <T = Record<string, unknown>>() => {
      const rows = raw.prepare(sql).all(...(params as never[])) as T[];
      return { results: rows, success: true, meta: {} };
    },
    run: async () => {
      const info = raw.prepare(sql).run(...(params as never[]));
      return { success: true, meta: { changes: Number(info.changes ?? 0) } };
    },
  });

  const db = {
    prepare: (sql: string) => makeStmt(sql),
    batch: async (stmts: StmtHandle[]) => {
      const results: Array<{ success: true; results?: unknown[]; meta: { changes: number } }> = [];
      raw.exec('BEGIN');
      try {
        for (const s of stmts) {
          const trimmed = s.sql.trim().toUpperCase();
          if (trimmed.startsWith('SELECT')) {
            const rows = raw.prepare(s.sql).all(...(s.params as never[]));
            results.push({ success: true, results: rows, meta: { changes: 0 } });
          } else {
            const info = raw.prepare(s.sql).run(...(s.params as never[]));
            results.push({ success: true, meta: { changes: Number(info.changes ?? 0) } });
          }
        }
        raw.exec('COMMIT');
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
      return results;
    },
  } as unknown as D1Database;

  return { db, raw };
}

function createMockCtx(): { ctx: ExecutionContext; pending: Promise<unknown>[] } {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => {
      pending.push(p);
    },
    passThroughOnException: () => {},
    props: {},
  } as unknown as ExecutionContext;
  return { ctx, pending };
}

function makeCastle(index: number, overrides: Partial<CastleRecord> = {}): CastleRecord {
  return {
    index,
    block_x: index * 10,
    block_y: index * 5,
    captured: '2026-12-20T10:00:00Z',
    faction: 'Ezomyte',
    account: 'CommanderA',
    relative_strength: 0.75,
    commanders: 12,
    adjacent_castle_indices: [],
    flags: {},
    ...overrides,
  };
}

function makeAlvaMarkets(league: string, exPerDiv = 200, omenDivPrice = 4): RawAlvaMarket[] {
  return [
    {
      league,
      market_id: `${league}:div-ex`,
      market_pair: [DIV_ID, EXA_ID],
      volume_traded: { [DIV_ID]: 100, [EXA_ID]: 100 * exPerDiv },
      lowest_stock: { [DIV_ID]: 50, [EXA_ID]: 10000 },
      highest_stock: { [DIV_ID]: 200, [EXA_ID]: 40000 },
      lowest_ratio: { [DIV_ID]: 1, [EXA_ID]: exPerDiv - 4 },
      highest_ratio: { [DIV_ID]: 1, [EXA_ID]: exPerDiv + 4 },
    },
    {
      league,
      market_id: `${league}:div-cha`,
      market_pair: [DIV_ID, CHA_ID],
      volume_traded: { [DIV_ID]: 80, [CHA_ID]: 80 * 25 },
      lowest_stock: { [DIV_ID]: 40, [CHA_ID]: 1000 },
      highest_stock: { [DIV_ID]: 160, [CHA_ID]: 4000 },
      lowest_ratio: { [DIV_ID]: 1, [CHA_ID]: 24 },
      highest_ratio: { [DIV_ID]: 1, [CHA_ID]: 26 },
    },
    {
      league,
      market_id: `${league}:omen-div`,
      market_pair: [OMEN_ID, DIV_ID],
      volume_traded: { [OMEN_ID]: 20, [DIV_ID]: 20 * omenDivPrice },
      lowest_stock: { [OMEN_ID]: 10, [DIV_ID]: 40 },
      highest_stock: { [OMEN_ID]: 50, [DIV_ID]: 200 },
      lowest_ratio: { [OMEN_ID]: 1, [DIV_ID]: omenDivPrice },
      highest_ratio: { [OMEN_ID]: 1, [DIV_ID]: omenDivPrice },
    },
  ];
}

afterEach(() => {
  vi.restoreAllMocks();
  resetAdminRateLimitState();
  delete (globalThis as Record<string, unknown>).caches;
});

describe('poe2-nexus worker routes, security hardening & edge caching', () => {
  const baseEnv = {
    DB: createMockDb(),
    ALLOWED_ORIGIN: '*' as const,
  };

  beforeEach(() => {
    resetAdminRateLimitState();
  });

  it('responds to CORS preflight OPTIONS with security headers and GET/HEAD/OPTIONS methods', async () => {
    const { ctx } = createMockCtx();
    const res = await worker.fetch(
      new Request('https://worker.test/api/health', { method: 'OPTIONS' }),
      baseEnv,
      ctx
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('HEAD');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
  });

  it('rejects OPTIONS on /api/admin/sync and /api/admin/* with 405 Allow: POST and zero CORS headers', async () => {
    for (const p of ['/api/admin/sync', '/api/admin/sync/', '/api/admin/other']) {
      const { ctx } = createMockCtx();
      const res = await worker.fetch(
        new Request(`https://worker.test${p}`, { method: 'OPTIONS' }),
        baseEnv,
        ctx
      );
      expect(res.status).toBe(405);
      expect(res.headers.get('Allow')).toBe('POST');
      expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    }
  });

  it('returns ok on GET and HEAD /api/health with defense-in-depth headers and freshness telemetry', async () => {
    const { ctx } = createMockCtx();
    const res = await worker.fetch(new Request('https://worker.test/api/health'), baseEnv, ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('Strict-Transport-Security')).toContain('max-age=');
    const body = (await res.json()) as {
      status: string;
      brand: string;
      syncCount: number;
      freshness: { degraded: boolean; alvaLastHourTs: number | null };
    };
    expect(body.status).toBe('ok');
    expect(body.brand).toBe('poe2-nexus');
    expect(body.syncCount).toBe(0);
    expect(body.freshness.degraded).toBe(false);

    const headRes = await worker.fetch(
      new Request('https://worker.test/api/health', { method: 'HEAD' }),
      baseEnv,
      createMockCtx().ctx
    );
    expect(headRes.status).toBe(200);
    expect(await headRes.text()).toBe('');
    expect(headRes.headers.get('Content-Type')).toContain('application/json');
  });

  it('enforces 405 Method Not Allowed on wrong HTTP verbs without leaking CORS on admin', async () => {
    const r1 = await worker.fetch(
      new Request('https://worker.test/api/health', { method: 'DELETE' }),
      baseEnv,
      createMockCtx().ctx
    );
    expect(r1.status).toBe(405);
    expect(r1.headers.get('Allow')).toContain('GET');
    expect(r1.headers.get('Allow')).toContain('HEAD');

    const r2 = await worker.fetch(
      new Request('https://worker.test/api/admin/sync', { method: 'GET' }),
      baseEnv,
      createMockCtx().ctx
    );
    expect(r2.status).toBe(405);
    expect(r2.headers.get('Allow')).toBe('POST');
    expect(r2.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('rejects invalid leagues across castles and alva endpoints', async () => {
    const urls = [
      'https://worker.test/api/castles/latest?league=../../etc/passwd',
      'https://worker.test/api/castles/history?league=Standard',
      'https://worker.test/api/alva/overview?league=InjectedLeague',
      `https://worker.test/api/alva/history?league=Unknown&itemId=${DIV_ID}`,
    ];
    for (const u of urls) {
      const res = await worker.fetch(new Request(u), baseEnv, createMockCtx().ctx);
      expect(res.status).toBe(400);
    }
  });

  it('rejects malformed or traversal itemId values on /api/alva/history', async () => {
    const badIds = [
      '',
      '../secret',
      'Metadata/Items/../etc/passwd',
      'javascript:alert(1)',
      'Metadata/Items/Currency/' + 'A'.repeat(200),
    ];
    for (const id of badIds) {
      const res = await worker.fetch(
        new Request(
          `https://worker.test/api/alva/history?league=Conquerors%20of%20Wraeclast&itemId=${encodeURIComponent(id)}`
        ),
        baseEnv,
        createMockCtx().ctx
      );
      expect(res.status).toBe(400);
    }
  });

  it('rejects out-of-range, leading-zero, or non-integer hours parameters strictly', async () => {
    for (const bad of ['0', '024', '+24', '24 ', '-5', '9999', '721', 'abc', '1.5', '1e2']) {
      const res = await worker.fetch(
        new Request(
          `https://worker.test/api/castles/history?league=Conquerors%20of%20Wraeclast&hours=${encodeURIComponent(bad)}`
        ),
        baseEnv,
        createMockCtx().ctx
      );
      expect(res.status).toBe(400);
    }
    const leadingZeroAlva = await worker.fetch(
      new Request(
        `https://worker.test/api/alva/history?league=Conquerors%20of%20Wraeclast&itemId=${encodeURIComponent(DIV_ID)}&hours=024`
      ),
      baseEnv,
      createMockCtx().ctx
    );
    expect(leadingZeroAlva.status).toBe(400);
  });

  it('enforces strict admin token controls, length cap, rate limit (429), and no CORS on POST /api/admin/sync', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // 1) Uniform 401 when unset (no CORS)
    const rUnset = await worker.fetch(
      new Request('https://worker.test/api/admin/sync', {
        method: 'POST',
        headers: { 'CF-Connecting-IP': '198.51.100.1' },
      }),
      baseEnv,
      createMockCtx().ctx
    );
    expect(rUnset.status).toBe(401);
    expect(rUnset.headers.get('Access-Control-Allow-Origin')).toBeNull();

    // 2) Uniform 401 on weak short secret (<24 chars) + logs console.error
    const rWeak = await worker.fetch(
      new Request('https://worker.test/api/admin/sync', {
        method: 'POST',
        headers: { Authorization: 'Bearer short', 'CF-Connecting-IP': '198.51.100.2' },
      }),
      { ...baseEnv, ADMIN_SYNC_TOKEN: 'short' },
      createMockCtx().ctx
    );
    expect(rWeak.status).toBe(401);
    expect(errSpy).toHaveBeenCalled();

    // 3) Rejects wrong token & overly long (>512 chars) token
    const strongSecret = 'poe2-nexus-super-secret-token-2026';
    const rWrong = await worker.fetch(
      new Request('https://worker.test/api/admin/sync', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer wrong-token-value-1234567890',
          'CF-Connecting-IP': '198.51.100.3',
        },
      }),
      { ...baseEnv, ADMIN_SYNC_TOKEN: strongSecret },
      createMockCtx().ctx
    );
    expect(rWrong.status).toBe(401);

    const rHuge = await worker.fetch(
      new Request('https://worker.test/api/admin/sync', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${'x'.repeat(600)}`,
          'CF-Connecting-IP': '198.51.100.4',
        },
      }),
      { ...baseEnv, ADMIN_SYNC_TOKEN: strongSecret },
      createMockCtx().ctx
    );
    expect(rHuge.status).toBe(401);

    // 4) Rejects invalid mode even with valid Bearer token
    const rBadMode = await worker.fetch(
      new Request('https://worker.test/api/admin/sync?mode=dropall', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${strongSecret}`,
          'CF-Connecting-IP': '198.51.100.5',
        },
      }),
      { ...baseEnv, ADMIN_SYNC_TOKEN: strongSecret },
      createMockCtx().ctx
    );
    expect(rBadMode.status).toBe(400);
    expect(rBadMode.headers.get('Access-Control-Allow-Origin')).toBeNull();

    // 5) Rate limit: 11th request from same IP within 60s returns 429 + Retry-After: 60 (no CORS)
    for (let i = 0; i < 10; i++) {
      const r = await worker.fetch(
        new Request('https://worker.test/api/admin/sync', {
          method: 'POST',
          headers: { 'CF-Connecting-IP': '203.0.113.99' },
        }),
        { ...baseEnv, ADMIN_SYNC_TOKEN: strongSecret },
        createMockCtx().ctx
      );
      expect(r.status).toBe(401);
    }
    const rLimited = await worker.fetch(
      new Request('https://worker.test/api/admin/sync', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${strongSecret}`,
          'CF-Connecting-IP': '203.0.113.99',
        },
      }),
      { ...baseEnv, ADMIN_SYNC_TOKEN: strongSecret },
      createMockCtx().ctx
    );
    expect(rLimited.status).toBe(429);
    expect(rLimited.headers.get('Retry-After')).toBe('60');
    expect(rLimited.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('handles unhandled DB exceptions with 500 JSON, console.error redaction, and strict CORS isolation', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const secretWebhook =
      'https://discord.com/api/v10/webhooks/123456789012345678/SuperSecretWebhookToken9876543210';
    const throwingDb = {
      prepare: () => ({
        bind: () => ({
          first: async () => {
            throw new Error(`D1 boom mentioning ${secretWebhook}`);
          },
          all: async () => {
            throw new Error(`D1 boom mentioning ${secretWebhook}`);
          },
        }),
        all: async () => {
          throw new Error(`D1 boom mentioning ${secretWebhook}`);
        },
      }),
      batch: async () => {
        throw new Error('D1 batch boom');
      },
    } as unknown as D1Database;

    const pubRes = await worker.fetch(
      new Request('https://worker.test/api/health'),
      { DB: throwingDb, ALLOWED_ORIGIN: '*', DISCORD_WEBHOOK_URL: secretWebhook },
      createMockCtx().ctx
    );
    expect(pubRes.status).toBe(500);
    expect(pubRes.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const logged = String(errSpy.mock.calls[0]?.[0] ?? '');
    expect(logged).not.toContain('SuperSecretWebhookToken9876543210');
    expect(logged).toContain('[REDACTED_WEBHOOK]');

    // Admin 404/500 also omits CORS
    const admin404 = await worker.fetch(
      new Request('https://worker.test/api/admin/unknown'),
      { DB: throwingDb, ALLOWED_ORIGIN: '*' },
      createMockCtx().ctx
    );
    expect(admin404.status).toBe(404);
    expect(admin404.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('uses Edge Cache HIT/MISS, HEAD without body, and falls through cleanly when cache.match throws', async () => {
    const store = new Map<string, Response>();
    let throwOnMatch = false;
    const fakeCache = {
      match: async (req: Request) => {
        if (throwOnMatch) throw new Error('Transient Cache API error');
        const hit = store.get(req.url);
        return hit ? hit.clone() : undefined;
      },
      put: async (req: Request, res: Response) => {
        store.set(req.url, res.clone());
      },
    };
    (globalThis as Record<string, unknown>).caches = { default: fakeCache };

    // 1) First GET is MISS and populates cache
    const { ctx: ctx1, pending: p1 } = createMockCtx();
    const r1 = await worker.fetch(
      new Request('https://worker.test/api/health?utm_source=test'),
      baseEnv,
      ctx1
    );
    await Promise.all(p1);
    expect(r1.status).toBe(200);
    expect(r1.headers.get('X-Nexus-Cache')).toBe('MISS');
    expect(store.has('https://worker.test/api/health')).toBe(true);

    // 2) Second GET with different ignored query param is HIT
    const r2 = await worker.fetch(
      new Request('https://worker.test/api/health?cb=999'),
      baseEnv,
      createMockCtx().ctx
    );
    expect(r2.status).toBe(200);
    expect(r2.headers.get('X-Nexus-Cache')).toBe('HIT');

    // 3) HEAD reuses cached GET entry with empty body
    const rHead = await worker.fetch(
      new Request('https://worker.test/api/health', { method: 'HEAD' }),
      baseEnv,
      createMockCtx().ctx
    );
    expect(rHead.status).toBe(200);
    expect(rHead.headers.get('X-Nexus-Cache')).toBe('HIT');
    expect(await rHead.text()).toBe('');

    // 4) Cache API match throw degrades gracefully to producer instead of 500
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    throwOnMatch = true;
    const rErr = await worker.fetch(
      new Request('https://worker.test/api/health'),
      baseEnv,
      createMockCtx().ctx
    );
    expect(rErr.status).toBe(200);
    expect(rErr.headers.get('X-Nexus-Cache')).toBe('MISS');
    expect(warnSpy).toHaveBeenCalled();
  });

  it('serves /api/leagues live poe2 list (1800s TTL) and falls back cleanly with short 30s TTL on failure', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // 1) Live GGG success filters non-poe2 & strips extra fields
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          result: [
            { id: 'Settlers', realm: 'pc', text: 'Settlers' },
            { id: 'Conquerors of Wraeclast', realm: 'poe2', text: 'Conquerors of Wraeclast', extra: 'strip' },
            { id: '', realm: 'poe2', text: 'Invalid Empty' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const liveRes = await worker.fetch(
      new Request('https://worker.test/api/leagues'),
      baseEnv,
      createMockCtx().ctx
    );
    expect(liveRes.status).toBe(200);
    expect(liveRes.headers.get('Cache-Control')).toContain('max-age=1800');
    const liveBody = (await liveRes.json()) as { fallback: boolean; leagues: Array<Record<string, unknown>> };
    expect(liveBody.fallback).toBe(false);
    expect(liveBody.leagues).toEqual([
      { id: 'Conquerors of Wraeclast', realm: 'poe2', text: 'Conquerors of Wraeclast' },
    ]);

    // 2) Upstream 503 returns fallback with SHORT 30s TTL (not 300s!)
    fetchSpy.mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }));
    const fbRes = await worker.fetch(
      new Request('https://worker.test/api/leagues'),
      baseEnv,
      createMockCtx().ctx
    );
    expect(fbRes.status).toBe(200);
    expect(fbRes.headers.get('Cache-Control')).toContain('max-age=30, s-maxage=60');
    const fbBody = (await fbRes.json()) as { fallback: boolean; leagues: unknown[] };
    expect(fbBody.fallback).toBe(true);
    expect(fbBody.leagues.length).toBeGreaterThan(0);

    // 3) Network throw also returns short-TTL fallback
    fetchSpy.mockRejectedValueOnce(new Error('ETIMEDOUT'));
    const errRes = await worker.fetch(
      new Request('https://worker.test/api/leagues'),
      baseEnv,
      createMockCtx().ctx
    );
    expect(errRes.status).toBe(200);
    expect(errRes.headers.get('Cache-Control')).toContain('max-age=30');

    // 4) POST rejected with 405
    const postRes = await worker.fetch(
      new Request('https://worker.test/api/leagues', { method: 'POST' }),
      baseEnv,
      createMockCtx().ctx
    );
    expect(postRes.status).toBe(405);
  });

  it('scales /api/castles/history cache TTL by window length (60s / 300s / 900s) and uses bucketed SQL', async () => {
    const queries: Array<{ sql: string; binds: unknown[] }> = [];
    const db = {
      prepare: (sql: string) => {
        let binds: unknown[] = [];
        const stmt = {
          bind: (...args: unknown[]) => {
            binds = args;
            return stmt;
          },
          first: async () => null,
          all: async () => {
            queries.push({ sql, binds });
            return { results: [] };
          },
          run: async () => ({ success: true }),
        };
        return stmt;
      },
      batch: async () => [],
    } as unknown as D1Database;

    const r24 = await worker.fetch(
      new Request('https://worker.test/api/castles/history?league=Conquerors%20of%20Wraeclast&hours=24'),
      { DB: db, ALLOWED_ORIGIN: '*' },
      createMockCtx().ctx
    );
    expect(r24.headers.get('Cache-Control')).toContain('max-age=60');

    const r168 = await worker.fetch(
      new Request('https://worker.test/api/castles/history?league=Conquerors%20of%20Wraeclast&hours=168'),
      { DB: db, ALLOWED_ORIGIN: '*' },
      createMockCtx().ctx
    );
    expect(r168.headers.get('Cache-Control')).toContain('max-age=300');

    const r720 = await worker.fetch(
      new Request('https://worker.test/api/castles/history?league=Conquerors%20of%20Wraeclast&hours=720'),
      { DB: db, ALLOWED_ORIGIN: '*' },
      createMockCtx().ctx
    );
    expect(r720.status).toBe(200);
    expect(r720.headers.get('Cache-Control')).toContain('max-age=900');

    const snapQuery = queries.find((q) => q.sql.includes('castle_snapshots') && q.binds[2] === Math.ceil((720 * 3600) / 95));
    expect(snapQuery).toBeDefined();
    expect(snapQuery!.sql).toContain('WHERE c.id IN (');
    expect(snapQuery!.sql).toContain("CAST(CAST(strftime('%s', captured_at) AS INTEGER) / ? AS INTEGER)");
  });

  it('canonicalizes edge cache keys using strict per-route query allowlists', () => {
    const k1 = buildCanonicalCacheKey(
      'https://worker.test/api/castles/history?hours=720&league=Conquerors%20of%20Wraeclast&_=111&utm_source=x',
      ['league', 'hours']
    );
    const k2 = buildCanonicalCacheKey(
      'https://worker.test/api/castles/history?league=Conquerors%20of%20Wraeclast&hours=720&rand=222#frag',
      ['league', 'hours']
    );
    expect(k1.url).toBe(k2.url);
    expect(k1.url).toBe(
      'https://worker.test/api/castles/history?hours=720&league=Conquerors+of+Wraeclast'
    );

    const kHealth = buildCanonicalCacheKey('https://worker.test/api/health?cb=987654&foo=bar', []);
    expect(kHealth.url).toBe('https://worker.test/api/health');

    const kAlva = buildCanonicalCacheKey(
      `https://worker.test/api/alva/history?hours=168&itemId=${encodeURIComponent(DIV_ID)}&league=Conquerors%20of%20Wraeclast&bust=1`,
      ['league', 'itemId', 'hours']
    );
    expect(kAlva.url).not.toContain('bust=');
    expect(kAlva.url).toContain('itemId=');
  });
});

describe('Discord webhook validation, sanitization & secret redaction', () => {
  it('validates DISCORD_WEBHOOK_URL strictly (v10, ptb/canary, thread_id, rejects ports & SSRF)', () => {
    for (const good of [
      'https://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
      'https://discord.com/api/v10/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789?thread_id=987654321098765432',
      'https://ptb.discord.com/api/v10/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
      'https://canary.discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
    ]) {
      expect(isValidDiscordWebhookUrl(good)).toBe(true);
    }

    for (const bad of [
      undefined,
      '',
      'http://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
      'https://discord.com:8443/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
      'https://user:pass@discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
      'https://evil.example/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
      'https://discord.com/api/webhooks/short/token',
      'https://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz?wait=true',
      'https://169.254.169.254/latest/meta-data',
    ]) {
      expect(isValidDiscordWebhookUrl(bad)).toBe(false);
    }
  });

  it('neutralizes mentions, bidi marks, zero-width chars, headings, and empty symbol-only accounts', () => {
    expect(sanitizeDiscordText('Exile\u202E\u200F\u200B\uFEFF #BigHeading')).toBe('Exile BigHeading');

    const payload = buildWarEventsDiscordPayload('Conquerors of Wraeclast', [
      {
        id: 'ev-1',
        league: 'Conquerors of Wraeclast',
        castleIndex: 42,
        eventType: 'captured',
        oldFaction: 'Karui',
        newFaction: 'Ezomyte',
        newAccount: '@everyone <@12345> [evil](https://evil.example) \\ Exile',
        timestamp: '2026-12-17T16:00:00Z',
      },
      {
        id: 'ev-2',
        league: 'Conquerors of Wraeclast',
        castleIndex: 9,
        eventType: 'captured',
        oldFaction: 'Ezomyte',
        newFaction: 'Karui',
        newAccount: '@@@###***',
        timestamp: '2026-12-17T16:00:00Z',
      },
      {
        id: 'ev-3',
        league: 'Conquerors of Wraeclast',
        castleIndex: 7,
        eventType: 'blood_moon_started',
        newFaction: 'Maraketh',
        timestamp: '2026-12-17T16:00:00Z',
      },
    ]) as { allowed_mentions: { parse: string[] }; embeds: Array<{ description: string; color: number }> };

    expect(payload).not.toBeNull();
    expect(payload.allowed_mentions).toEqual({ parse: [] });
    expect(payload.embeds[0].color).toBe(0xd94c3d);
    expect(payload.embeds[0].description).not.toContain('@everyone');
    expect(payload.embeds[0].description).not.toContain('[evil]');
    expect(payload.embeds[0].description).not.toContain('(https://evil.example)');
    expect(payload.embeds[0].description).not.toContain('\\');
    expect(payload.embeds[0].description).not.toContain('****');
    expect(payload.embeds[0].description).toContain('**Unknown**');
    expect(payload.embeds[0].description).toContain('Blood Moon');
  });

  it('posts webhook cleanly on 204 and redacts both full URL and bare token on errors', async () => {
    const token = 'SecretTokenValue1234567890ABCDEF';
    const url = `https://discord.com/api/v10/webhooks/123456789012345678/${token}`;
    const events = [
      {
        id: 'ev-bm',
        league: 'Conquerors of Wraeclast' as const,
        castleIndex: 12,
        eventType: 'blood_moon_started' as const,
        newFaction: 'Karui' as const,
        timestamp: '2026-12-20T12:00:00Z',
      },
    ];

    expect(redactWebhookError(`fail ${url} and bare ${token}`, url)).toBe(
      'fail [REDACTED_WEBHOOK] and bare [REDACTED_TOKEN]'
    );

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await notifyWarEventsDiscord(url, 'Conquerors of Wraeclast', events)).toBe(true);

    fetchSpy.mockResolvedValueOnce(new Response('rate limited', { status: 429 }));
    expect(await notifyWarEventsDiscord(url, 'Conquerors of Wraeclast', events)).toBe(false);

    fetchSpy.mockRejectedValueOnce(new Error(`Connect failed for ${url} (token ${token})`));
    expect(await notifyWarEventsDiscord(url, 'Conquerors of Wraeclast', events)).toBe(false);
    const errLog = warnSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(errLog).not.toContain(token);
    expect(errLog).toContain('[REDACTED_WEBHOOK]');
    expect(errLog).toContain('[REDACTED_TOKEN]');
  });
});

describe('Real SQLite (migrations 0001..0004) D1 integration tests', () => {
  it('applies all 4 migrations cleanly and uses indexes (zero full table scans) on hot queries', () => {
    const { raw } = createSqliteD1();

    const planLatest = raw
      .prepare(
        `EXPLAIN QUERY PLAN SELECT last_update, captured_at, castles_json
         FROM castle_snapshots WHERE league = ? ORDER BY last_update DESC LIMIT 1`
      )
      .all('Conquerors of Wraeclast') as Array<{ detail: string }>;
    expect(planLatest.some((r) => /SEARCH castle_snapshots USING INDEX/i.test(r.detail))).toBe(true);

    const planPruneSnaps = raw
      .prepare(
        `EXPLAIN QUERY PLAN DELETE FROM castle_snapshots
         WHERE id IN (SELECT id FROM castle_snapshots WHERE captured_at < ? ORDER BY captured_at ASC LIMIT 2500)`
      )
      .all('2026-01-01T00:00:00.000Z') as Array<{ detail: string }>;
    expect(planPruneSnaps.some((r) => /idx_castle_snapshots_captured_at/i.test(r.detail))).toBe(true);

    const planPruneEvents = raw
      .prepare(
        `EXPLAIN QUERY PLAN DELETE FROM castle_events
         WHERE rowid IN (SELECT rowid FROM castle_events WHERE timestamp < ? ORDER BY timestamp ASC LIMIT 2500)`
      )
      .all('2026-01-01T00:00:00.000Z') as Array<{ detail: string }>;
    expect(planPruneEvents.some((r) => /idx_castle_events_timestamp/i.test(r.detail))).toBe(true);

    const planAlvaHist = raw
      .prepare(
        `EXPLAIN QUERY PLAN SELECT hour_ts, json_extract(items_json, ?) AS item_tuple
         FROM alva_hourly_digests WHERE league = ? AND hour_ts >= ? ORDER BY hour_ts ASC`
      )
      .all(`$."${DIV_ID}"`, 'Conquerors of Wraeclast', 1700000000) as Array<{ detail: string }>;
    expect(planAlvaHist.some((r) => /idx_alva_digests_league_hour/i.test(r.detail))).toBe(true);
  });

  it('syncCastlesForLeague prevents out-of-order overwrites, diffs events atomically, and rejects invalid meta.last_update', async () => {
    const { db, raw } = createSqliteD1();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // 1) Initial snapshot T1
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [makeCastle(1, { faction: 'Ezomyte', account: 'Alice' })],
          meta: { last_update: '2026-12-20T10:00:00Z' },
        }),
        { status: 200 }
      )
    );
    const r1 = await syncCastlesForLeague(db, 'Conquerors of Wraeclast');
    expect(r1).toEqual({ inserted: true, eventsCount: 0, lastUpdate: '2026-12-20T10:00:00.000Z' });

    // 2) Duplicate snapshot T1 ignored
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [makeCastle(1, { faction: 'Ezomyte', account: 'Alice' })],
          meta: { last_update: '2026-12-20T10:00:00Z' },
        }),
        { status: 200 }
      )
    );
    const rDup = await syncCastlesForLeague(db, 'Conquerors of Wraeclast');
    expect(rDup.inserted).toBe(false);

    // 3) Newer snapshot T3 triggers capture + blood_moon_started + Discord alert
    const webhookUrl =
      'https://discord.com/api/v10/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            makeCastle(1, {
              faction: 'Karui',
              account: 'Bob',
              captured: '2026-12-20T10:05:00Z',
              flags: { blood_moon: true },
            }),
          ],
          meta: { last_update: '2026-12-20T10:05:00Z' },
        }),
        { status: 200 }
      )
    );
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 })); // Discord POST

    const r3 = await syncCastlesForLeague(db, 'Conquerors of Wraeclast', webhookUrl);
    expect(r3.inserted).toBe(true);
    expect(r3.eventsCount).toBe(2);

    const evRows = raw.prepare('SELECT event_type, timestamp FROM castle_events ORDER BY event_type').all() as Array<{
      event_type: string;
      timestamp: string;
    }>;
    expect(evRows.map((e) => e.event_type)).toEqual(['blood_moon_started', 'captured']);
    expect(evRows.every((e) => e.timestamp.endsWith('.000Z'))).toBe(true);

    // 4) Out-of-order older snapshot T2 (between T1 and T3) MUST be rejected and NOT overwrite latest or sync_state
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [makeCastle(1, { faction: 'Maraketh', account: 'StaleRace' })],
          meta: { last_update: '2026-12-20T10:02:00Z' },
        }),
        { status: 200 }
      )
    );
    const rStale = await syncCastlesForLeague(db, 'Conquerors of Wraeclast');
    expect(rStale.inserted).toBe(false);

    const latest = await queryLatestCastles(db, 'Conquerors of Wraeclast');
    expect(latest.meta.last_update).toBe('2026-12-20T10:05:00.000Z');
    expect(latest.data[0].account).toBe('Bob');

    // 5) Invalid meta.last_update throws cleanly in fetchCastlesFromGGG
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [makeCastle(1)],
          meta: { last_update: 'not-a-valid-date' },
        }),
        { status: 200 }
      )
    );
    await expect(fetchCastlesFromGGG('Conquerors of Wraeclast')).rejects.toThrow(/invalid meta\.last_update/i);
  });

  it('syncAllCastles runs all 4 leagues concurrently and isolates individual league failures', async () => {
    const { db } = createSqliteD1();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = String(input);
      if (u.includes('HC%20Conquerors')) {
        return new Response('Upstream error', { status: 503 });
      }
      return new Response(
        JSON.stringify({
          data: [makeCastle(1)],
          meta: { last_update: '2026-12-20T12:00:00Z' },
        }),
        { status: 200 }
      );
    });

    const res = await syncAllCastles(db);
    expect(res).toHaveLength(4);
    expect(res.filter((r) => r.ok)).toHaveLength(3);
    expect(res.find((r) => r.league === 'HC Conquerors of Wraeclast')?.ok).toBe(false);
  });

  it('syncAlvaHour stores compact digests atomically, enforces monotonic cursor, and handles malformed markets', async () => {
    const { db, raw } = createSqliteD1();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const h1 = 1797800400;
    const h2 = h1 + 3600;

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          next_change_id: h2 + 3600,
          markets: [
            ...makeAlvaMarkets('Conquerors of Wraeclast', 250, 5),
            { league: 'Conquerors of Wraeclast', market_pair: null } as unknown,
            null,
          ],
        }),
        { status: 200 }
      )
    );
    const resNew = await syncAlvaHour(db, h2);
    expect(resNew.leaguesStored).toBe(1);
    expect(resNew.totalItemsStored).toBeGreaterThanOrEqual(4);

    // Syncing an OLDER hour h1 must store the digest row but NEVER move alva:last_hour_ts backward!
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          next_change_id: h1 + 3600,
          markets: makeAlvaMarkets('Conquerors of Wraeclast', 200, 4),
        }),
        { status: 200 }
      )
    );
    await syncAlvaHour(db, h1);

    const cursor = raw
      .prepare(`SELECT value FROM sync_state WHERE key = 'alva:last_hour_ts'`)
      .get() as { value: string };
    expect(Number(cursor.value)).toBe(h2);

    // Null JSON payload throws cleanly
    fetchSpy.mockResolvedValueOnce(new Response('null', { status: 200 }));
    await expect(fetchAlvaHourFromGGG(h2 + 3600)).rejects.toThrow(/invalid JSON payload/i);
  });

  it('syncRecentAlvaHours skips permanent 404 without stalling newer hours, but breaks on transient 503', async () => {
    const { db } = createSqliteD1();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const target = getLatestCompletedHourTs();
    const hMinus2 = target - 7200;
    const hMinus1 = target - 3600;

    // 1) hMinus2 is 404, hMinus1 & target are 200 -> must NOT stall!
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = String(input);
      if (u.endsWith(`/${hMinus2}`)) return new Response('Not Found', { status: 404 });
      return new Response(
        JSON.stringify({ markets: makeAlvaMarkets('Conquerors of Wraeclast', 220, 4.5) }),
        { status: 200 }
      );
    });

    const res404 = await syncRecentAlvaHours(db, 3);
    expect(res404).toHaveLength(3);
    expect(res404[0].ok).toBe(false);
    expect(res404[1].ok).toBe(true);
    expect(res404[2].ok).toBe(true);

    // 2) On fresh DB, if first hour is 503 (transient), it breaks immediately
    const { db: db2 } = createSqliteD1();
    vi.restoreAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchSpy2 = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Busy', { status: 503 }));
    const res503 = await syncRecentAlvaHours(db2, 3);
    expect(res503).toHaveLength(1);
    expect(res503[0].ok).toBe(false);
    expect(fetchSpy2).toHaveBeenCalledTimes(1);
    expect(hMinus1).toBeGreaterThan(hMinus2);
  });

  it('getLatestCompletedHourTs has a 3-minute safety margin immune to :04:55 early cron jitter', () => {
    const earlyDispatch = Date.parse('2026-12-21T14:04:55.000Z');
    const exactDispatch = Date.parse('2026-12-21T14:05:00.000Z');
    const expectedHour = Date.parse('2026-12-21T13:00:00.000Z') / 1000;
    expect(getLatestCompletedHourTs(earlyDispatch)).toBe(expectedHour);
    expect(getLatestCompletedHourTs(exactDispatch)).toBe(expectedHour);
  });

  it('queryAlvaOverview fast path uses 6-hour 7d baseline for illiquid items, recalculates stale FX, ignores 0 earliest price, and never falls back on empty "{}" digest', async () => {
    const { db, raw } = createSqliteD1();
    const latestTs = 1797800400;
    const hPrev = latestTs - 3600;
    const hZeroStart = latestTs - 2 * 3600;
    const hBase0 = latestTs - 7 * 24 * 3600; // illiquid Omen missing here!
    const hBase2 = hBase0 + 2 * 3600; // illiquid Omen present 2h later!
    const staleItem = 'Metadata/Items/Currency/CurrencyRemoveMod';

    const insertDigest = raw.prepare(
      `INSERT INTO alva_hourly_digests
        (hour_ts, league, exalted_per_divine, chaos_per_divine, exalted_per_chaos, market_count, spreads_json, triangular_json, ingested_at, items_json, top_pairs_json)
       VALUES (?, 'Conquerors of Wraeclast', ?, ?, ?, 10, '[]', '[]', '2026-12-21T00:00:00Z', ?, ?)`
    );

    // Baseline hour 0: only Divine present
    insertDigest.run(hBase0, 200, 25, 8, JSON.stringify({ [DIV_ID]: [1, 200, 25, 500, 500, 100, 20, 10] }), '{}');
    // Baseline hour 2: Omen traded at 2.0 Div (should become 7d baseline via LIMIT 6!)
    insertDigest.run(
      hBase2,
      200,
      25,
      8,
      JSON.stringify({
        [DIV_ID]: [1, 200, 25, 500, 500, 100, 20, 10],
        [OMEN_ID]: [2, 400, 50, 100, 50, 20, 5, 4],
      }),
      '{}'
    );
    // 2h ago: Omen had a bad 0 price tuple (must NOT poison earliest24hPrice)
    insertDigest.run(
      hZeroStart,
      250,
      25,
      10,
      JSON.stringify({
        [OMEN_ID]: [0, 0, 0, 0, 0, 0, 0, 0],
      }),
      '{}'
    );
    // 1h ago: Omen at 3.0 Div; staleItem at 0.5 Div with OLD FX (150 ex/div -> 75 ex)
    insertDigest.run(
      hPrev,
      300,
      30,
      10,
      JSON.stringify({
        [OMEN_ID]: [3, 900, 90, 200, 66, 30, 8, 5],
        [staleItem]: [0.5, 75, 10, 40, 80, 15, 3, 2],
      }),
      '{}'
    );
    // Latest hour: Omen at 4.5 Div (+50% vs 3.0 Div 24h, +125% vs 2.0 Div 7d); staleItem did not trade this hour -> must recalculate at 400 ex/div & 40 ch/div!
    const { itemsJson: latestJson, topPairsJson } = serializeDigestItems([
      {
        itemId: OMEN_ID,
        name: 'Omen of Whittling',
        category: 'Ritual',
        priceInDivine: 4.5,
        priceInExalted: 1800,
        priceInChaos: 180,
        volume24hDivine: 300,
        volume1hDivine: 300,
        volumeUnits24h: 67,
        stockHigh: 40,
        stockLow: 10,
        change24hPct: null,
        change7dPct: null,
        pairCount: 6,
        sparkline: [4.5],
        topPairs: [
          {
            counterItemId: DIV_ID,
            vwapCounterPerItem: 4.5,
            volume1hDivine: 300,
            stockItem: 40,
            stockCounter: 200,
          },
        ],
      },
    ]);
    insertDigest.run(latestTs, 400, 40, 10, latestJson, topPairsJson);

    const executedSql: string[] = [];
    const trackedDb = {
      prepare: (sql: string) => {
        executedSql.push(sql);
        return db.prepare(sql);
      },
      batch: (stmts: D1PreparedStatement[]) => db.batch(stmts),
    } as unknown as D1Database;

    const ov = await queryAlvaOverview(trackedDb, 'Conquerors of Wraeclast', 72);
    const omen = ov.items.find((i) => i.itemId === OMEN_ID);
    const stale = ov.items.find((i) => i.itemId === staleItem);

    // Must NOT run redundant COUNT(*) scan on fast path, and hoursIncluded must reflect actual read digests
    expect(executedSql.some((s) => /COUNT\(\*\)/i.test(s))).toBe(false);
    expect(ov.hoursIncluded).toBe(3);

    expect(omen).toBeDefined();
    expect(omen!.change24hPct).toBeCloseTo(50, 4); // 3.0 -> 4.5 (ignored 0 tuple)
    expect(omen!.change7dPct).toBeCloseTo(125, 4); // 2.0 (at hBase2!) -> 4.5
    expect(omen!.topPairs?.[0].counterItemId).toBe(DIV_ID);

    expect(stale).toBeDefined();
    expect(stale!.volume1hDivine).toBe(0);
    expect(stale!.priceInExalted).toBeCloseTo(200, 4); // 0.5 * 400 latest FX (not stale 75)
    expect(stale!.priceInChaos).toBeCloseTo(20, 4); // 0.5 * 40 latest FX (not stale 10)
    expect(stale!.topPairs).toBeUndefined();

    // Real SQLite json_extract history query including Unicode itemId
    const unicodeId = 'Metadata/Items/Currency/RuneOlrothsLegacyMjölner';
    insertDigest.run(
      latestTs + 3600,
      400,
      40,
      10,
      JSON.stringify({ [unicodeId]: [1.25, 500, 50, 80, 64, 12, 3, 2] }),
      '{}'
    );
    const hist = await queryAlvaItemHistory(db, 'Conquerors of Wraeclast', unicodeId, 168);
    expect(hist.points).toHaveLength(1);
    expect(hist.points[0].priceInDivine).toBe(1.25);

    // Empty '{}' digest must NOT fall through to legacy alva_item_hourly table
    raw
      .prepare(
        `INSERT INTO alva_item_hourly (hour_ts, league, item_id, price_divine, price_exalted, price_chaos, volume_divine, volume_units, stock_high, stock_low, pair_count)
         VALUES (?, 'Standard', ?, 99, 9999, 999, 10, 1, 1, 1, 1)`
      )
      .run(latestTs, DIV_ID);
    raw
      .prepare(
        `INSERT INTO alva_hourly_digests
          (hour_ts, league, exalted_per_divine, chaos_per_divine, exalted_per_chaos, market_count, spreads_json, triangular_json, ingested_at, items_json, top_pairs_json)
         VALUES (?, 'Standard', 200, 25, 8, 0, '[]', '[]', '2026-12-21T00:00:00Z', '{}', '{}')`
      )
      .run(latestTs);
    const emptyOv = await queryAlvaOverview(db, 'Standard', 24);
    expect(emptyOv.items).toEqual([]);
  });

  it('gracefully supports pre-0004 unmigrated DBs on both write and read with stale-FX recalculation', async () => {
    const { db, raw } = createSqliteD1(['0001_init.sql', '0002_alva_top_pairs.sql', '0003_timestamp_indexes.sql']);
    vi.spyOn(console, 'log').mockImplementation(() => {});

    const h1 = 1797800400;
    const h2 = h1 + 3600;
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ markets: makeAlvaMarkets('Conquerors of Wraeclast', 200, 4) }),
        { status: 200 }
      )
    );
    const synced = await syncAlvaHour(db, h1);
    expect(synced.leaguesStored).toBe(1);

    // Add a newer digest at h2 with shifted FX (400 ex/div, 40 ch/div) while Omen only exists at h1
    raw
      .prepare(
        `INSERT INTO alva_hourly_digests
          (hour_ts, league, exalted_per_divine, chaos_per_divine, exalted_per_chaos, market_count, spreads_json, triangular_json, ingested_at)
         VALUES (?, 'Conquerors of Wraeclast', 400, 40, 10, 1, '[]', '[]', '2026-12-21T01:00:00Z')`
      )
      .run(h2);

    const ov = await queryAlvaOverview(db, 'Conquerors of Wraeclast', 24);
    const omen = ov.items.find((i) => i.itemId === OMEN_ID);
    expect(omen).toBeDefined();
    expect(omen!.priceInDivine).toBeCloseTo(4, 4);
    expect(omen!.priceInExalted).toBeCloseTo(1600, 4); // 4 * 400 latest FX
    expect(omen!.priceInChaos).toBeCloseTo(160, 4); // 4 * 40 latest FX

    const res = await worker.fetch(
      new Request('https://worker.test/api/alva/overview?league=Conquerors%20of%20Wraeclast&hours=24'),
      { DB: db, ALLOWED_ORIGIN: '*' },
      createMockCtx().ctx
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('max-age=300, s-maxage=600, stale-while-revalidate=1200');
  });

  it('pruneOldRecords enforces bounded chunked deletes and preserves recent records', async () => {
    const { db, raw } = createSqliteD1();
    vi.spyOn(console, 'log').mockImplementation(() => {});

    const oldIso = new Date(Date.now() - 120 * 86400 * 1000).toISOString();
    const freshIso = new Date().toISOString();
    const oldHour = Math.floor(Date.now() / 1000) - 120 * 86400;
    const freshHour = Math.floor(Date.now() / 1000) - 3600;

    // Insert 520 old digests (chunk limit is 500!) + 1 fresh digest
    const insDigest = raw.prepare(
      `INSERT INTO alva_hourly_digests
        (hour_ts, league, exalted_per_divine, chaos_per_divine, exalted_per_chaos, market_count, spreads_json, triangular_json, ingested_at)
       VALUES (?, 'Standard', 200, 25, 8, 1, '[]', '[]', ?)`
    );
    raw.exec('BEGIN');
    for (let i = 0; i < 520; i++) {
      insDigest.run(oldHour - i * 3600, oldIso);
    }
    insDigest.run(freshHour, freshIso);
    raw.exec('COMMIT');

    raw
      .prepare(
        `INSERT INTO castle_snapshots (league, last_update, captured_at, ezomyte_count, maraketh_count, karui_count, total_commanders, castles_json)
         VALUES ('Conquerors of Wraeclast', ?, ?, 1, 1, 1, 3, '[]'),
                ('Conquerors of Wraeclast', ?, ?, 1, 1, 1, 3, '[]')`
      )
      .run(oldIso, oldIso, freshIso, freshIso);

    const pruned = await pruneOldRecords(db, 90);
    expect(pruned.alvaDigestsDeleted).toBe(500); // Strictly bounded by LIMIT 500!
    expect(pruned.castleSnapshotsDeleted).toBe(1);

    const remainingDigests = raw.prepare('SELECT COUNT(*) AS c FROM alva_hourly_digests').get() as { c: number };
    expect(remainingDigests.c).toBe(21); // 20 leftover old + 1 fresh

    const remainingSnaps = raw.prepare('SELECT COUNT(*) AS c FROM castle_snapshots').get() as { c: number };
    expect(remainingSnaps.c).toBe(1);
  });

  it('queryHealthFreshness detects healthy vs degraded ingestion state from sync_state', async () => {
    const { db, raw } = createSqliteD1();
    const nowMs = Date.parse('2026-12-21T15:10:00.000Z');
    const freshAlvaHour = Date.parse('2026-12-21T14:00:00.000Z') / 1000;

    raw
      .prepare(`INSERT INTO sync_state (key, value, updated_at) VALUES (?, ?, ?)`)
      .run('alva:last_hour_ts', String(freshAlvaHour), '2026-12-21T15:05:00.000Z');
    raw
      .prepare(`INSERT INTO sync_state (key, value, updated_at) VALUES (?, ?, ?)`)
      .run('castles:Conquerors of Wraeclast', '2026-12-21T15:05:00.000Z', '2026-12-21T15:05:00.000Z');

    const okHealth = await queryHealthFreshness(db, nowMs);
    expect(okHealth.syncCount).toBe(2);
    expect(okHealth.freshness.degraded).toBe(false);
    expect(okHealth.freshness.alvaLastHourTs).toBe(freshAlvaHour);
    expect(okHealth.freshness.alvaAgeMin).toBe(10);

    // Quiet 90-min window with unchanged castles (fresh Alva) MUST NOT false-alarm as degraded!
    const quietCastlesNow = Date.parse('2026-12-21T16:35:00.000Z');
    raw
      .prepare(`UPDATE sync_state SET value = ?, updated_at = ? WHERE key = 'alva:last_hour_ts'`)
      .run(String(Date.parse('2026-12-21T15:00:00.000Z') / 1000), '2026-12-21T16:05:00.000Z');
    const quietHealth = await queryHealthFreshness(db, quietCastlesNow);
    expect(quietHealth.freshness.castlesByLeague['Conquerors of Wraeclast'].ageMin).toBe(90);
    expect(quietHealth.freshness.degraded).toBe(false);

    // Castles outage >180 min triggers degraded even when Alva is fresh
    const castleOutageNow = Date.parse('2026-12-21T18:15:00.000Z');
    raw
      .prepare(`UPDATE sync_state SET value = ?, updated_at = ? WHERE key = 'alva:last_hour_ts'`)
      .run(String(Date.parse('2026-12-21T17:00:00.000Z') / 1000), '2026-12-21T18:05:00.000Z');
    const castleOutageHealth = await queryHealthFreshness(db, castleOutageNow);
    expect(castleOutageHealth.freshness.castlesByLeague['Conquerors of Wraeclast'].ageMin).toBe(190);
    expect(castleOutageHealth.freshness.degraded).toBe(true);

    // Alva stale >150 min also triggers degraded
    const staleHealth = await queryHealthFreshness(db, nowMs + 4 * 3600 * 1000);
    expect(staleHealth.freshness.degraded).toBe(true);
  });
});

describe('scheduled() cron routing & error observability', () => {
  it('runs pruneOldRecords only at 03:05 UTC and logs rejected cron tasks via console.error', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});

    const executedSql: string[] = [];
    const spyDb = {
      prepare: (sql: string) => ({
        bind: () => ({
          first: async () => {
            executedSql.push(sql);
            return null;
          },
          all: async () => {
            executedSql.push(sql);
            return { results: [] };
          },
          run: async () => {
            executedSql.push(sql);
            return { success: true, meta: { changes: 0 } };
          },
        }),
      }),
      batch: async (stmts: unknown[]) => {
        executedSql.push(`BATCH(${stmts.length})`);
        return [];
      },
    } as unknown as D1Database;

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ markets: [] }), { status: 200 })
    );

    // 1) 04:05 UTC -> NO prune batch
    const { ctx: ctx4, pending: p4 } = createMockCtx();
    await worker.scheduled(
      { cron: '5 * * * *', scheduledTime: Date.parse('2026-12-21T04:05:00Z'), noRetry: () => {} } as ScheduledController,
      { DB: spyDb, ALLOWED_ORIGIN: '*' },
      ctx4
    );
    await Promise.all(p4);
    expect(executedSql.some((s) => s.includes('BATCH('))).toBe(false);

    // 2) 03:05 UTC -> triggers prune batch!
    executedSql.length = 0;
    const { ctx: ctx3, pending: p3 } = createMockCtx();
    await worker.scheduled(
      { cron: '5 * * * *', scheduledTime: Date.parse('2026-12-21T03:05:00Z'), noRetry: () => {} } as ScheduledController,
      { DB: spyDb, ALLOWED_ORIGIN: '*' },
      ctx3
    );
    await Promise.all(p3);
    expect(executedSql.some((s) => s.includes('BATCH(4)'))).toBe(true);

    // 3) Rejection in scheduled task MUST log via console.error (never silently swallowed)
    const failingDb = {
      prepare: () => ({
        bind: () => ({
          first: async () => {
            throw new Error('D1 quota exhausted');
          },
        }),
        first: async () => {
          throw new Error('D1 quota exhausted');
        },
      }),
      batch: async () => {
        throw new Error('D1 prune failed');
      },
    } as unknown as D1Database;
    const { ctx: ctxFail, pending: pFail } = createMockCtx();
    await worker.scheduled(
      { cron: '5 * * * *', scheduledTime: Date.parse('2026-12-21T03:05:00Z'), noRetry: () => {} } as ScheduledController,
      { DB: failingDb, ALLOWED_ORIGIN: '*' },
      ctxFail
    );
    await Promise.all(pFail);
    const errors = errSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(errors).toContain('scheduled_task_failed');
    expect(errors).toContain('pruneOldRecords');
  });

  it('routes */5 * * * * cron to syncAllCastles and default cron to both collectors', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db } = createSqliteD1();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = String(input);
      if (u.includes('endgame-castles')) {
        return new Response(
          JSON.stringify({ data: [makeCastle(1)], meta: { last_update: '2026-12-21T10:00:00Z' } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ markets: [] }), { status: 200 });
    });

    const { ctx: c1, pending: p1 } = createMockCtx();
    await worker.scheduled(
      { cron: '*/5 * * * *', scheduledTime: Date.now(), noRetry: () => {} } as ScheduledController,
      { DB: db, ALLOWED_ORIGIN: '*' },
      c1
    );
    await Promise.all(p1);
    expect(fetchSpy).toHaveBeenCalledTimes(4);

    fetchSpy.mockClear();
    const { ctx: c2, pending: p2 } = createMockCtx();
    await worker.scheduled(
      { cron: '0 0 * * *', scheduledTime: Date.now(), noRetry: () => {} } as ScheduledController,
      { DB: db, ALLOWED_ORIGIN: '*' },
      c2
    );
    await Promise.all(p2);
    expect(fetchSpy.mock.calls.some((c) => String(c[0]).includes('endgame-castles'))).toBe(true);
    expect(fetchSpy.mock.calls.some((c) => String(c[0]).includes('currency-exchange'))).toBe(true);
  });
});

describe('Additional edge-case, concurrency, admin & SQLite coverage', () => {
  it('sets Vary: Origin when ALLOWED_ORIGIN is a specific origin and omits it for wildcard', async () => {
    const resWildcard = await worker.fetch(
      new Request('https://worker.test/api/health'),
      { DB: createMockDb(), ALLOWED_ORIGIN: '*' },
      createMockCtx().ctx
    );
    expect(resWildcard.headers.get('Vary')).toBeNull();

    const resSpecific = await worker.fetch(
      new Request('https://worker.test/api/health'),
      { DB: createMockDb(), ALLOWED_ORIGIN: 'https://poe2-nexus.voltautonome.workers.dev' as '*' },
      createMockCtx().ctx
    );
    expect(resSpecific.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://poe2-nexus.voltautonome.workers.dev'
    );
    expect(resSpecific.headers.get('Vary')).toBe('Origin');
  });

  it('never caches non-2xx or no-store responses in Edge Cache', async () => {
    const putSpy = vi.fn(async () => {});
    (globalThis as Record<string, unknown>).caches = {
      default: { match: async () => undefined, put: putSpy },
    };

    const badRes = await worker.fetch(
      new Request('https://worker.test/api/castles/latest?league=NotALeague'),
      { DB: createMockDb(), ALLOWED_ORIGIN: '*' },
      createMockCtx().ctx
    );
    expect(badRes.status).toBe(400);
    expect(badRes.headers.get('Cache-Control')).toBe('no-store');
    expect(putSpy).not.toHaveBeenCalled();
  });

  it('executes POST /api/admin/sync?mode=castles and returns 200 on full success or 502 on partial upstream failure', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db } = createSqliteD1();
    const token = 'poe2-nexus-admin-sync-secret-2026-ok';

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({ data: [makeCastle(1)], meta: { last_update: '2026-12-21T11:00:00Z' } }),
          { status: 200 }
        )
    );
    const okRes = await worker.fetch(
      new Request('https://worker.test/api/admin/sync?mode=castles', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'CF-Connecting-IP': '198.51.100.20' },
      }),
      { DB: db, ALLOWED_ORIGIN: '*', ADMIN_SYNC_TOKEN: token },
      createMockCtx().ctx
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Access-Control-Allow-Origin')).toBeNull();
    const okBody = (await okRes.json()) as { ok: boolean; castles: Array<{ ok: boolean }> };
    expect(okBody.ok).toBe(true);
    expect(okBody.castles).toHaveLength(4);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('Down', { status: 503 }));
    const failRes = await worker.fetch(
      new Request('https://worker.test/api/admin/sync?mode=castles', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'CF-Connecting-IP': '198.51.100.21' },
      }),
      { DB: db, ALLOWED_ORIGIN: '*', ADMIN_SYNC_TOKEN: token },
      createMockCtx().ctx
    );
    expect(failRes.status).toBe(502);
    const failBody = (await failRes.json()) as { ok: boolean; castles: Array<{ error?: string }> };
    expect(failBody.ok).toBe(false);
    expect(failBody.castles[0].error).toBe('sync_failed');
  });

  it('SQL conditional INSERT rejects concurrent out-of-order castle race even if prevRow was stale', async () => {
    const { db, raw } = createSqliteD1();
    vi.spyOn(console, 'log').mockImplementation(() => {});

    // Pre-commit T2 directly into DB while mocking an incoming T1 fetch on a wrapper DB
    // whose initial SELECT sees empty prevRow (simulating concurrent race window!)
    raw
      .prepare(
        `INSERT INTO castle_snapshots (league, last_update, captured_at, ezomyte_count, maraketh_count, karui_count, total_commanders, castles_json)
         VALUES ('Conquerors of Wraeclast', '2026-12-20T12:00:00.000Z', '2026-12-20T12:00:01.000Z', 1, 0, 0, 10, ?)`
      )
      .run(JSON.stringify([makeCastle(1, { account: 'WinnerT2' })]));
    raw
      .prepare(`INSERT INTO sync_state (key, value, updated_at) VALUES ('castles:Conquerors of Wraeclast', '2026-12-20T12:00:00.000Z', '2026-12-20T12:00:01.000Z')`)
      .run();

    let firstReadIntercepted = false;
    const raceDb = {
      prepare: (sql: string) => {
        const realStmt = db.prepare(sql);
        if (!firstReadIntercepted && sql.includes('SELECT last_update, castles_json')) {
          firstReadIntercepted = true;
          return {
            bind: () => ({ first: async () => null }),
          };
        }
        return realStmt;
      },
      batch: (stmts: D1PreparedStatement[]) => db.batch(stmts),
    } as unknown as D1Database;

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [makeCastle(1, { account: 'LoserT1' })],
          meta: { last_update: '2026-12-20T11:55:00Z' },
        }),
        { status: 200 }
      )
    );

    const res = await syncCastlesForLeague(raceDb, 'Conquerors of Wraeclast');
    expect(res.inserted).toBe(false);
    const snapCount = raw.prepare('SELECT COUNT(*) AS c FROM castle_snapshots').get() as { c: number };
    expect(snapCount.c).toBe(1);
    const syncVal = raw
      .prepare(`SELECT value FROM sync_state WHERE key = 'castles:Conquerors of Wraeclast'`)
      .get() as { value: string };
    expect(syncVal.value).toBe('2026-12-20T12:00:00.000Z');
  });

  it('queryLatestCastles falls back to GGG when stored castles_json is corrupt', async () => {
    const { db, raw } = createSqliteD1();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    raw
      .prepare(
        `INSERT INTO castle_snapshots (league, last_update, captured_at, ezomyte_count, maraketh_count, karui_count, total_commanders, castles_json)
         VALUES ('Conquerors of Wraeclast', '2026-12-20T10:00:00.000Z', '2026-12-20T10:00:01.000Z', 0, 0, 0, 0, '{corrupt')`
      )
      .run();

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [makeCastle(7, { account: 'RecoveredFromGGG' })],
          meta: { last_update: '2026-12-20T10:05:00Z' },
        }),
        { status: 200 }
      )
    );

    const snap = await queryLatestCastles(db, 'Conquerors of Wraeclast');
    expect(snap.data).toHaveLength(1);
    expect(snap.data[0].account).toBe('RecoveredFromGGG');
    expect(warnSpy).toHaveBeenCalled();
  });

  it('queryCastlesHistory returns bucketed frames, factionTimeline, and ordered events on real SQLite', async () => {
    const { db, raw } = createSqliteD1();
    const t1 = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    const t2 = new Date(Date.now() - 1 * 3600 * 1000).toISOString();

    raw
      .prepare(
        `INSERT INTO castle_snapshots (league, last_update, captured_at, ezomyte_count, maraketh_count, karui_count, total_commanders, castles_json)
         VALUES ('Conquerors of Wraeclast', ?, ?, 10, 5, 3, 180, ?),
                ('Conquerors of Wraeclast', ?, ?, 8, 7, 3, 190, ?)`
      )
      .run(t1, t1, JSON.stringify([makeCastle(1)]), t2, t2, JSON.stringify([makeCastle(1, { faction: 'Maraketh' })]));

    raw
      .prepare(
        `INSERT INTO castle_events (id, league, castle_index, event_type, old_faction, new_faction, old_account, new_account, timestamp)
         VALUES ('ev-1', 'Conquerors of Wraeclast', 1, 'captured', 'Ezomyte', 'Maraketh', 'A', 'B', ?)`
      )
      .run(t2);

    const hist = await queryCastlesHistory(db, 'Conquerors of Wraeclast', 24);
    expect(hist.frames).toHaveLength(2);
    expect(hist.factionTimeline).toHaveLength(2);
    expect(hist.factionTimeline[1].Maraketh).toBe(7);
    expect(hist.events).toHaveLength(1);
    expect(hist.events[0].newFaction).toBe('Maraketh');
  });

  it('queryAlvaItemHistory returns empty points on cold DB and supports legacy alva_item_hourly fallback', async () => {
    const { db } = createSqliteD1();
    const empty = await queryAlvaItemHistory(db, 'Conquerors of Wraeclast', DIV_ID, 168);
    expect(empty.points).toEqual([]);

    const { db: legacyDb, raw: legacyRaw } = createSqliteD1([
      '0001_init.sql',
      '0002_alva_top_pairs.sql',
      '0003_timestamp_indexes.sql',
    ]);
    const h = 1797800400;
    legacyRaw
      .prepare(
        `INSERT INTO alva_hourly_digests (hour_ts, league, exalted_per_divine, chaos_per_divine, exalted_per_chaos, market_count, spreads_json, triangular_json, ingested_at)
         VALUES (?, 'Conquerors of Wraeclast', 200, 25, 8, 1, '[]', '[]', '2026-12-21T00:00:00Z')`
      )
      .run(h);
    legacyRaw
      .prepare(
        `INSERT INTO alva_item_hourly (hour_ts, league, item_id, price_divine, price_exalted, price_chaos, volume_divine, volume_units, stock_high, stock_low, pair_count)
         VALUES (?, 'Conquerors of Wraeclast', ?, 1, 200, 25, 500, 500, 200, 50, 12)`
      )
      .run(h, DIV_ID);

    const legacyHist = await queryAlvaItemHistory(legacyDb, 'Conquerors of Wraeclast', DIV_ID, 168);
    expect(legacyHist.points).toHaveLength(1);
    expect(legacyHist.points[0].priceInExalted).toBe(200);
  });

  it('compactNum and normalizeIsoTimestamp handle edge values safely', () => {
    expect(compactNum(NaN)).toBe(0);
    expect(compactNum(Infinity)).toBe(0);
    expect(compactNum(-0)).toBe(0);
    expect(compactNum(42)).toBe(42);
    expect(compactNum(0.123456789)).toBe(0.1234568);

    expect(normalizeIsoTimestamp('2026-12-20T10:00:00Z')).toBe('2026-12-20T10:00:00.000Z');
    expect(normalizeIsoTimestamp('2026-12-20T12:00:00+02:00')).toBe('2026-12-20T10:00:00.000Z');
    expect(normalizeIsoTimestamp('invalid')).toBeNull();
    expect(normalizeIsoTimestamp('')).toBeNull();
    expect(normalizeIsoTimestamp(undefined)).toBeNull();
  });

  it('returns 200 with short 30s TTL when /api/alva/overview cold-starts on empty GGG response', async () => {
    const { db } = createSqliteD1();
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ markets: [] }), { status: 200 })
    );
    const res = await worker.fetch(
      new Request('https://worker.test/api/alva/overview?league=Conquerors%20of%20Wraeclast&hours=24'),
      { DB: db, ALLOWED_ORIGIN: '*' },
      createMockCtx().ctx
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('max-age=30, s-maxage=60');
  });

  it('catches async errors inside withEdgeCache routes on /api/alva/overview and /api/castles/latest with 500 JSON', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const brokenDb = {
      prepare: () => ({
        bind: () => ({
          first: async () => {
            throw new Error('D1 unavailable');
          },
        }),
      }),
    } as unknown as D1Database;

    const r1 = await worker.fetch(
      new Request('https://worker.test/api/castles/latest?league=Conquerors%20of%20Wraeclast'),
      { DB: brokenDb, ALLOWED_ORIGIN: '*' },
      createMockCtx().ctx
    );
    expect(r1.status).toBe(500);

    const r2 = await worker.fetch(
      new Request('https://worker.test/api/alva/overview?league=Conquerors%20of%20Wraeclast'),
      { DB: brokenDb, ALLOWED_ORIGIN: '*' },
      createMockCtx().ctx
    );
    expect(r2.status).toBe(500);
  });

  it('queryAlvaOverview fast path honors hours > 24 without truncating at 25 digests', async () => {
    const { db, raw } = createSqliteD1();
    const latestTs = 1797951600;
    const illiquidId = 'Metadata/Items/Currency/CurrencyUpgradeRandomly';
    const insertDigest = raw.prepare(
      `INSERT INTO alva_hourly_digests
        (hour_ts, league, exalted_per_divine, chaos_per_divine, exalted_per_chaos, market_count, spreads_json, triangular_json, ingested_at, items_json, top_pairs_json)
       VALUES (?, 'Conquerors of Wraeclast', ?, ?, ?, 10, '[]', '[]', '2026-12-22T00:00:00Z', ?, '{}')`
    );

    raw.exec('BEGIN');
    for (let h = 0; h < 30; h++) {
      const ts = latestTs - h * 3600;
      const exPerDiv = h === 0 ? 400 : 200;
      const items: Record<string, [number, number, number, number, number, number, number, number]> = {
        [DIV_ID]: [1, exPerDiv, 25, 100, 100, 50, 10, 5],
      };
      // Illiquid item last traded 28 hours ago (outside 24h, inside 48h)
      if (h === 28) {
        items[illiquidId] = [0.5, 100, 12.5, 10, 20, 5, 1, 2];
      }
      insertDigest.run(ts, exPerDiv, 25, exPerDiv / 25, JSON.stringify(items));
    }
    raw.exec('COMMIT');

    const ov48 = await queryAlvaOverview(db, 'Conquerors of Wraeclast', 48);
    expect(ov48.hoursIncluded).toBe(30);
    const illiquid48 = ov48.items.find((i) => i.itemId === illiquidId);
    expect(illiquid48).toBeDefined();
    expect(illiquid48!.volume24hDivine).toBe(0);
    expect(illiquid48!.priceInExalted).toBeCloseTo(200, 4); // 0.5 * latest 400 ex/div

    const ov24 = await queryAlvaOverview(db, 'Conquerors of Wraeclast', 24);
    expect(ov24.hoursIncluded).toBe(25);
    expect(ov24.items.find((i) => i.itemId === illiquidId)).toBeUndefined();
  });

  it('syncCastlesForLeague refreshes sync_state.updated_at on unchanged GGG snapshot (quiet-period heartbeat)', async () => {
    const { db, raw } = createSqliteD1();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // Initial snapshot committed 4 hours ago
    const oldUpdatedAt = '2026-12-22T10:00:00.000Z';
    const snapTime = '2026-12-22T09:58:00.000Z';
    raw
      .prepare(
        `INSERT INTO castle_snapshots (league, last_update, captured_at, ezomyte_count, maraketh_count, karui_count, total_commanders, castles_json)
         VALUES ('Conquerors of Wraeclast', ?, ?, 1, 0, 0, 12, ?)`
      )
      .run(snapTime, oldUpdatedAt, JSON.stringify([makeCastle(1)]));
    raw
      .prepare(
        `INSERT INTO sync_state (key, value, updated_at)
         VALUES ('castles:Conquerors of Wraeclast', ?, ?)`
      )
      .run(snapTime, oldUpdatedAt);

    // GGG returns identical last_update on the 5-min cron -> heartbeat refreshes updated_at
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [makeCastle(1)],
          meta: { last_update: snapTime },
        }),
        { status: 200 }
      )
    );
    const r = await syncCastlesForLeague(db, 'Conquerors of Wraeclast');
    expect(r.inserted).toBe(false);

    const stateRow = raw
      .prepare(`SELECT value, updated_at FROM sync_state WHERE key = 'castles:Conquerors of Wraeclast'`)
      .get() as { value: string; updated_at: string };
    expect(stateRow.value).toBe(snapTime);
    expect(Date.parse(stateRow.updated_at)).toBeGreaterThan(Date.parse(oldUpdatedAt));

    const health = await queryHealthFreshness(db, Date.parse(stateRow.updated_at) + 60_000);
    expect(health.freshness.castlesByLeague['Conquerors of Wraeclast'].ageMin).toBe(1);
    expect(health.freshness.degraded).toBe(false);
  });
});
