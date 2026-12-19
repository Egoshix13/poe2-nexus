import {
  ALVA_LEAGUES,
  BRAND,
  COW_LEAGUES,
  GGG_ENDPOINTS,
  type AlvaLeague,
  type CoWLeague,
} from '@poe2-nexus/shared/core';
import { pruneOldRecords, syncAllCastles, syncRecentAlvaHours } from './collectors.js';
import {
  queryAlvaItemHistory,
  queryAlvaOverview,
  queryCastlesHistory,
  queryLatestCastles,
} from './queries.js';

type WorkerRuntimeEnv = Env & {
  ADMIN_SYNC_TOKEN?: string;
  DISCORD_WEBHOOK_URL?: string;
};

const ITEM_ID_REGEX = /^Metadata\/Items\/[\p{L}\p{N}_/-]{1,145}$/u;
const MIN_ADMIN_TOKEN_LENGTH = 24;

function securityHeaders(env: WorkerRuntimeEnv): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  };
}

function jsonResponse(
  data: unknown,
  env: WorkerRuntimeEnv,
  status = 200,
  cacheSeconds = 0,
  extraHeaders: Record<string, string> = {}
): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    ...securityHeaders(env),
    ...extraHeaders,
  };
  if (cacheSeconds > 0 && status >= 200 && status < 300) {
    const edgeSeconds = Math.min(3600, Math.max(cacheSeconds, cacheSeconds * 2));
    const swrSeconds = Math.min(7200, edgeSeconds * 2);
    headers['Cache-Control'] =
      `public, max-age=${cacheSeconds}, s-maxage=${edgeSeconds}, stale-while-revalidate=${swrSeconds}`;
  } else {
    headers['Cache-Control'] = 'no-store';
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function methodNotAllowed(env: WorkerRuntimeEnv, allow: string): Response {
  return jsonResponse({ error: 'Method not allowed' }, env, 405, 0, { Allow: allow });
}

function isCoWLeague(val: string): val is CoWLeague {
  return (COW_LEAGUES as readonly string[]).includes(val);
}

function isAlvaLeague(val: string): val is AlvaLeague {
  return (ALVA_LEAGUES as readonly string[]).includes(val);
}

function isValidItemId(val: string): boolean {
  return ITEM_ID_REGEX.test(val) && !val.includes('..');
}

function parseHoursParam(raw: string | null, fallback: number, max: number): number | null {
  if (raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) return null;
  return n;
}

async function constantTimeEquals(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const viewA = new Uint8Array(hashA);
  const viewB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < viewA.length; i++) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}

function getEdgeCache(): Cache | null {
  try {
    const c = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
    return c ?? null;
  } catch {
    return null;
  }
}

export function buildCanonicalCacheKey(
  requestUrl: string,
  allowedParams: readonly string[]
): Request {
  const parsed = new URL(requestUrl);
  const filtered = new URLSearchParams();
  for (const key of allowedParams) {
    const val = parsed.searchParams.get(key);
    if (val !== null && val !== '') {
      filtered.set(key, val);
    }
  }
  const sorted = new URLSearchParams(
    [...filtered.entries()].sort(([a], [b]) => a.localeCompare(b))
  );
  parsed.search = sorted.toString();
  parsed.hash = '';
  return new Request(parsed.toString(), { method: 'GET' });
}

async function withEdgeCache(
  request: Request,
  ctx: ExecutionContext,
  allowedParams: readonly string[],
  producer: () => Promise<Response>
): Promise<Response> {
  const cache = getEdgeCache();
  if (!cache || request.method !== 'GET') {
    return producer();
  }
  const cacheKey = buildCanonicalCacheKey(request.url, allowedParams);
  const hit = await cache.match(cacheKey);
  if (hit) {
    const res = new Response(hit.body, hit);
    res.headers.set('X-Nexus-Cache', 'HIT');
    return res;
  }
  const fresh = await producer();
  if (fresh.status >= 200 && fresh.status < 300) {
    const cc = fresh.headers.get('Cache-Control') || '';
    if (cc.includes('public') && !cc.includes('no-store')) {
      ctx.waitUntil(cache.put(cacheKey, fresh.clone()).catch(() => {}));
    }
  }
  const out = new Response(fresh.body, fresh);
  out.headers.set('X-Nexus-Cache', 'MISS');
  return out;
}

export default {
  async fetch(request: Request, env: WorkerRuntimeEnv, ctx: ExecutionContext): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: securityHeaders(env) });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      if (path === '/' || path === '/api/health') {
        if (request.method !== 'GET') return methodNotAllowed(env, 'GET, OPTIONS');
        return withEdgeCache(request, ctx, [], async () => {
          const states = await env.DB.prepare(`SELECT key, value, updated_at FROM sync_state`).all<{
            key: string;
            value: string;
            updated_at: string;
          }>();
          return jsonResponse(
            {
              status: 'ok',
              brand: BRAND.slug,
              version: BRAND.version,
              repo: BRAND.githubUrl,
              now: new Date().toISOString(),
              syncCount: (states.results || []).length,
            },
            env,
            200,
            15
          );
        });
      }

      if (path === '/api/leagues') {
        if (request.method !== 'GET') return methodNotAllowed(env, 'GET, OPTIONS');
        return withEdgeCache(request, ctx, [], async () => {
          const fallbackPayload = {
            leagues: ALVA_LEAGUES.map((id) => ({ id, realm: 'poe2', text: id })),
            fallback: true,
          };
          try {
            const res = await fetch(GGG_ENDPOINTS.tradeLeagues, {
              headers: { 'User-Agent': BRAND.userAgent, Accept: 'application/json' },
              redirect: 'manual',
              signal: AbortSignal.timeout(10_000),
            });
            if (!res.ok) {
              return jsonResponse(fallbackPayload, env, 200, 300);
            }
            const raw = (await res.json()) as {
              result?: Array<{ id: string; realm: string; text: string }>;
            };
            const poe2Only = (raw.result || []).filter((l) => l.realm === 'poe2');
            if (poe2Only.length === 0) {
              return jsonResponse(fallbackPayload, env, 200, 300);
            }
            return jsonResponse({ leagues: poe2Only, fallback: false }, env, 200, 1800);
          } catch {
            return jsonResponse(fallbackPayload, env, 200, 300);
          }
        });
      }

      if (path === '/api/castles/latest') {
        if (request.method !== 'GET') return methodNotAllowed(env, 'GET, OPTIONS');
        const leagueParam = url.searchParams.get('league') || 'Conquerors of Wraeclast';
        if (!isCoWLeague(leagueParam)) {
          return jsonResponse({ error: 'Unsupported Conquerors league' }, env, 400);
        }
        return withEdgeCache(request, ctx, ['league'], async () => {
          const snap = await queryLatestCastles(env.DB, leagueParam);
          return jsonResponse(snap, env, 200, 30);
        });
      }

      if (path === '/api/castles/history') {
        if (request.method !== 'GET') return methodNotAllowed(env, 'GET, OPTIONS');
        const leagueParam = url.searchParams.get('league') || 'Conquerors of Wraeclast';
        if (!isCoWLeague(leagueParam)) {
          return jsonResponse({ error: 'Unsupported Conquerors league' }, env, 400);
        }
        const hours = parseHoursParam(url.searchParams.get('hours'), 24, 720);
        if (hours === null) {
          return jsonResponse({ error: 'Invalid hours parameter (integer 1..720)' }, env, 400);
        }
        return withEdgeCache(request, ctx, ['league', 'hours'], async () => {
          const history = await queryCastlesHistory(env.DB, leagueParam, hours);
          return jsonResponse(history, env, 200, 60);
        });
      }

      if (path === '/api/alva/overview') {
        if (request.method !== 'GET') return methodNotAllowed(env, 'GET, OPTIONS');
        const leagueParam = url.searchParams.get('league') || 'Conquerors of Wraeclast';
        if (!isAlvaLeague(leagueParam)) {
          return jsonResponse({ error: 'Unsupported Alva league' }, env, 400);
        }
        const hours = parseHoursParam(url.searchParams.get('hours'), 24, 168);
        if (hours === null) {
          return jsonResponse({ error: 'Invalid hours parameter (integer 1..168)' }, env, 400);
        }
        return withEdgeCache(request, ctx, ['league', 'hours'], async () => {
          const overview = await queryAlvaOverview(env.DB, leagueParam, hours);
          return jsonResponse(overview, env, 200, 120);
        });
      }

      if (path === '/api/alva/history') {
        if (request.method !== 'GET') return methodNotAllowed(env, 'GET, OPTIONS');
        const leagueParam = url.searchParams.get('league') || 'Conquerors of Wraeclast';
        if (!isAlvaLeague(leagueParam)) {
          return jsonResponse({ error: 'Unsupported Alva league' }, env, 400);
        }
        const itemId = url.searchParams.get('itemId') || '';
        if (!isValidItemId(itemId)) {
          return jsonResponse({ error: 'Invalid or missing itemId parameter' }, env, 400);
        }
        const hours = parseHoursParam(url.searchParams.get('hours'), 168, 720);
        if (hours === null) {
          return jsonResponse({ error: 'Invalid hours parameter (integer 1..720)' }, env, 400);
        }
        return withEdgeCache(request, ctx, ['league', 'itemId', 'hours'], async () => {
          const history = await queryAlvaItemHistory(env.DB, leagueParam, itemId, hours);
          return jsonResponse(history, env, 200, 180);
        });
      }

      if (path === '/api/admin/sync') {
        if (request.method !== 'POST') return methodNotAllowed(env, 'POST, OPTIONS');
        if (!env.ADMIN_SYNC_TOKEN) {
          return jsonResponse({ error: 'Manual sync disabled' }, env, 403);
        }
        if (env.ADMIN_SYNC_TOKEN.length < MIN_ADMIN_TOKEN_LENGTH) {
          return jsonResponse({ error: 'Admin token misconfigured (minimum 24 chars)' }, env, 503);
        }
        const auth = request.headers.get('Authorization') || '';
        const provided = auth.startsWith('Bearer ') ? auth.slice(7) : '';
        if (!provided || !(await constantTimeEquals(provided, env.ADMIN_SYNC_TOKEN))) {
          return jsonResponse({ error: 'Unauthorized' }, env, 401);
        }

        const mode = url.searchParams.get('mode') || 'all';
        if (mode !== 'castles' && mode !== 'alva' && mode !== 'all') {
          return jsonResponse({ error: 'Invalid mode (castles | alva | all)' }, env, 400);
        }
        const out: Record<string, unknown> = {};
        if (mode === 'castles' || mode === 'all') {
          out.castles = await syncAllCastles(env.DB);
        }
        if (mode === 'alva' || mode === 'all') {
          out.alva = await syncRecentAlvaHours(env.DB, 3);
        }
        return jsonResponse({ ok: true, ...out }, env);
      }

      return jsonResponse({ error: 'Not found' }, env, 404);
    } catch (err) {
      console.log(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'error',
          event: 'request_error',
          path,
          error: String(err),
        })
      );
      ctx.waitUntil(Promise.resolve());
      return jsonResponse({ error: 'Internal server error' }, env, 500);
    }
  },

  async scheduled(controller: ScheduledController, env: WorkerRuntimeEnv, ctx: ExecutionContext) {
    if (controller.cron === '*/5 * * * *') {
      ctx.waitUntil(syncAllCastles(env.DB, env.DISCORD_WEBHOOK_URL));
    } else if (controller.cron === '5 * * * *') {
      ctx.waitUntil(
        (async () => {
          await syncRecentAlvaHours(env.DB, 3);
          await pruneOldRecords(env.DB, 90);
        })()
      );
    } else {
      ctx.waitUntil(
        Promise.all([
          syncAllCastles(env.DB, env.DISCORD_WEBHOOK_URL),
          syncRecentAlvaHours(env.DB, 2),
        ])
      );
    }
  },
} satisfies ExportedHandler<WorkerRuntimeEnv>;
