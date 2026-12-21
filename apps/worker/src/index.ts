import {
  ALVA_LEAGUES,
  BRAND,
  COW_LEAGUES,
  GGG_ENDPOINTS,
  type AlvaLeague,
  type CoWLeague,
} from '@poe2-nexus/shared/core';
import { pruneOldRecords, syncAllCastles, syncRecentAlvaHours } from './collectors.js';
import { redactWebhookError } from './discord.js';
import {
  queryAlvaItemHistory,
  queryAlvaOverview,
  queryCastlesHistory,
  queryHealthFreshness,
  queryLatestCastles,
} from './queries.js';

type WorkerRuntimeEnv = Env & {
  ADMIN_SYNC_TOKEN?: string;
  DISCORD_WEBHOOK_URL?: string;
};

const ITEM_ID_REGEX = /^Metadata\/Items\/[\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)*$/u;
const STRICT_HOURS_REGEX = /^[1-9]\d{0,2}$/;
const MIN_ADMIN_TOKEN_LENGTH = 24;
const MAX_ADMIN_TOKEN_LENGTH = 512;
const ADMIN_RATE_WINDOW_MS = 60_000;
const ADMIN_MAX_ATTEMPTS_PER_WINDOW = 10;
const adminAttemptsByIp = new Map<string, number[]>();

/** @internal Exported only for deterministic unit testing. */
export function resetAdminRateLimitState(): void {
  adminAttemptsByIp.clear();
}

function checkAdminRateLimit(ip: string): boolean {
  const now = Date.now();
  const prev = (adminAttemptsByIp.get(ip) || []).filter((t) => now - t < ADMIN_RATE_WINDOW_MS);
  if (prev.length >= ADMIN_MAX_ATTEMPTS_PER_WINDOW) {
    adminAttemptsByIp.set(ip, prev);
    return false;
  }
  prev.push(now);
  adminAttemptsByIp.set(ip, prev);
  if (adminAttemptsByIp.size > 512) {
    for (const [k, list] of adminAttemptsByIp.entries()) {
      if (list.every((t) => now - t >= ADMIN_RATE_WINDOW_MS)) adminAttemptsByIp.delete(k);
    }
    while (adminAttemptsByIp.size > 512) {
      const oldestKey = adminAttemptsByIp.keys().next().value;
      if (oldestKey === undefined) break;
      adminAttemptsByIp.delete(oldestKey);
    }
  }
  return true;
}

function isAdminPath(path: string): boolean {
  return path === '/api/admin/sync' || path.startsWith('/api/admin/');
}

function baseSecurityHeaders(): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  };
}

function securityHeaders(env: WorkerRuntimeEnv, allowCors = true): Record<string, string> {
  const base = baseSecurityHeaders();
  if (!allowCors) return base;
  const origin = env.ALLOWED_ORIGIN || '*';
  return {
    ...base,
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    ...(origin !== '*' ? { Vary: 'Origin' } : {}),
  };
}

function jsonResponse(
  data: unknown,
  env: WorkerRuntimeEnv,
  status = 200,
  cacheSeconds = 0,
  extraHeaders: Record<string, string> = {},
  allowCors = true
): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    ...securityHeaders(env, allowCors),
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

function methodNotAllowed(env: WorkerRuntimeEnv, allow: string, allowCors = true): Response {
  return jsonResponse({ error: 'Method not allowed' }, env, 405, 0, { Allow: allow }, allowCors);
}

function isReadMethod(method: string): boolean {
  return method === 'GET' || method === 'HEAD';
}

function isCoWLeague(val: string): val is CoWLeague {
  return (COW_LEAGUES as readonly string[]).includes(val);
}

function isAlvaLeague(val: string): val is AlvaLeague {
  return (ALVA_LEAGUES as readonly string[]).includes(val);
}

function isValidItemId(val: string): boolean {
  return val.length <= 160 && ITEM_ID_REGEX.test(val) && !val.includes('..');
}

function parseHoursParam(raw: string | null, fallback: number, max: number): number | null {
  if (raw === null || raw === '') return fallback;
  if (!STRICT_HOURS_REGEX.test(raw)) return null;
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
  const subtleWithTiming = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView) => boolean;
  };
  if (typeof subtleWithTiming.timingSafeEqual === 'function') {
    return subtleWithTiming.timingSafeEqual(hashA, hashB);
  }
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
  allowedParams: readonly string[],
  normalizedOverrides: Record<string, string> = {}
): Request {
  const parsed = new URL(requestUrl);
  const filtered = new URLSearchParams();
  for (const key of allowedParams) {
    const val = Object.prototype.hasOwnProperty.call(normalizedOverrides, key)
      ? normalizedOverrides[key]
      : parsed.searchParams.get(key);
    if (val !== null && val !== '') {
      filtered.set(key, val);
    }
  }
  const sorted = new URLSearchParams(
    [...filtered.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  );
  parsed.search = sorted.toString();
  parsed.hash = '';
  return new Request(parsed.toString(), { method: 'GET' });
}

function finalizeReadResponse(res: Response, method: string, cacheStatus?: 'HIT' | 'MISS'): Response {
  const out = new Response(method === 'HEAD' ? null : res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
  if (cacheStatus) {
    out.headers.set('X-Nexus-Cache', cacheStatus);
  }
  if (method === 'HEAD') {
    void res.body?.cancel();
  }
  return out;
}

async function withEdgeCache(
  request: Request,
  ctx: ExecutionContext,
  allowedParams: readonly string[],
  producer: () => Promise<Response>,
  normalizedOverrides: Record<string, string> = {}
): Promise<Response> {
  const cache = getEdgeCache();
  if (!cache || !isReadMethod(request.method)) {
    const fresh = await producer();
    return finalizeReadResponse(fresh, request.method);
  }
  const cacheKey = buildCanonicalCacheKey(request.url, allowedParams, normalizedOverrides);
  try {
    const hit = await cache.match(cacheKey);
    if (hit) {
      return finalizeReadResponse(hit, request.method, 'HIT');
    }
  } catch (err) {
    console.warn(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'warn',
        event: 'edge_cache_match_error',
        error: String(err),
      })
    );
  }
  const fresh = await producer();
  if (fresh.status >= 200 && fresh.status < 300) {
    const cc = fresh.headers.get('Cache-Control') || '';
    if (cc.includes('public') && !cc.includes('no-store')) {
      ctx.waitUntil(cache.put(cacheKey, fresh.clone()).catch(() => {}));
    }
  }
  return finalizeReadResponse(fresh, request.method, 'MISS');
}

function castlesHistoryCacheSeconds(hours: number): number {
  if (hours <= 24) return 60;
  if (hours <= 168) return 300;
  return 900;
}

export default {
  async fetch(request: Request, env: WorkerRuntimeEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const adminRoute = isAdminPath(path);

    if (request.method === 'OPTIONS') {
      if (adminRoute) {
        return new Response(null, {
          status: 405,
          headers: { ...baseSecurityHeaders(), Allow: 'POST' },
        });
      }
      return new Response(null, { status: 204, headers: securityHeaders(env, true) });
    }

    try {
      if (path === '/' || path === '/api/health') {
        if (!isReadMethod(request.method)) return methodNotAllowed(env, 'GET, HEAD, OPTIONS');
        return await withEdgeCache(request, ctx, [], async () => {
          const health = await queryHealthFreshness(env.DB);
          return jsonResponse(
            {
              status: health.freshness.degraded ? 'degraded' : 'ok',
              brand: BRAND.slug,
              version: BRAND.version,
              repo: BRAND.githubUrl,
              now: new Date().toISOString(),
              syncCount: health.syncCount,
              freshness: health.freshness,
            },
            env,
            200,
            15
          );
        });
      }

      if (path === '/api/leagues') {
        if (!isReadMethod(request.method)) return methodNotAllowed(env, 'GET, HEAD, OPTIONS');
        return await withEdgeCache(request, ctx, [], async () => {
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
              void res.body?.cancel();
              // Short 30s TTL on fallback so transient GGG hiccups recover quickly
              return jsonResponse(fallbackPayload, env, 200, 30);
            }
            const raw = (await res.json()) as {
              result?: Array<{ id?: unknown; realm?: unknown; text?: unknown }>;
            } | null;
            const poe2Only = Array.isArray(raw?.result)
              ? raw.result
                  .filter(
                    (l): l is { id: string; realm: 'poe2'; text: string } =>
                      Boolean(l) &&
                      l.realm === 'poe2' &&
                      typeof l.id === 'string' &&
                      l.id.trim().length > 0 &&
                      typeof l.text === 'string' &&
                      l.text.trim().length > 0
                  )
                  .map((l) => ({ id: l.id.trim(), realm: 'poe2' as const, text: l.text.trim() }))
              : [];
            if (poe2Only.length === 0) {
              return jsonResponse(fallbackPayload, env, 200, 30);
            }
            return jsonResponse({ leagues: poe2Only, fallback: false }, env, 200, 1800);
          } catch {
            return jsonResponse(fallbackPayload, env, 200, 30);
          }
        });
      }

      if (path === '/api/castles/latest') {
        if (!isReadMethod(request.method)) return methodNotAllowed(env, 'GET, HEAD, OPTIONS');
        const leagueParam = url.searchParams.get('league') || 'Conquerors of Wraeclast';
        if (!isCoWLeague(leagueParam)) {
          return jsonResponse({ error: 'Unsupported Conquerors league' }, env, 400);
        }
        return await withEdgeCache(
          request,
          ctx,
          ['league'],
          async () => {
            const snap = await queryLatestCastles(env.DB, leagueParam);
            return jsonResponse(snap, env, 200, snap.data.length > 0 ? 30 : 15);
          },
          { league: leagueParam }
        );
      }

      if (path === '/api/castles/history') {
        if (!isReadMethod(request.method)) return methodNotAllowed(env, 'GET, HEAD, OPTIONS');
        const leagueParam = url.searchParams.get('league') || 'Conquerors of Wraeclast';
        if (!isCoWLeague(leagueParam)) {
          return jsonResponse({ error: 'Unsupported Conquerors league' }, env, 400);
        }
        const hours = parseHoursParam(url.searchParams.get('hours'), 24, 720);
        if (hours === null) {
          return jsonResponse({ error: 'Invalid hours parameter (integer 1..720)' }, env, 400);
        }
        return await withEdgeCache(
          request,
          ctx,
          ['league', 'hours'],
          async () => {
            const history = await queryCastlesHistory(env.DB, leagueParam, hours);
            return jsonResponse(history, env, 200, castlesHistoryCacheSeconds(hours));
          },
          { league: leagueParam, hours: String(hours) }
        );
      }

      if (path === '/api/alva/overview') {
        if (!isReadMethod(request.method)) return methodNotAllowed(env, 'GET, HEAD, OPTIONS');
        const leagueParam = url.searchParams.get('league') || 'Conquerors of Wraeclast';
        if (!isAlvaLeague(leagueParam)) {
          return jsonResponse({ error: 'Unsupported Alva league' }, env, 400);
        }
        const hours = parseHoursParam(url.searchParams.get('hours'), 24, 168);
        if (hours === null) {
          return jsonResponse({ error: 'Invalid hours parameter (integer 1..168)' }, env, 400);
        }
        return await withEdgeCache(
          request,
          ctx,
          ['league', 'hours'],
          async () => {
            const overview = await queryAlvaOverview(env.DB, leagueParam, hours);
            // Alva refreshes hourly at :05; 300s browser / 600s edge cuts D1 reads ~2.5x while staying fresh
            const ttl = overview.items.length > 0 ? 300 : 30;
            return jsonResponse(overview, env, 200, ttl);
          },
          { league: leagueParam, hours: String(hours) }
        );
      }

      if (path === '/api/alva/history') {
        if (!isReadMethod(request.method)) return methodNotAllowed(env, 'GET, HEAD, OPTIONS');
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
        return await withEdgeCache(
          request,
          ctx,
          ['league', 'itemId', 'hours'],
          async () => {
            const history = await queryAlvaItemHistory(env.DB, leagueParam, itemId, hours);
            const ttl = history.points.length > 0 ? 300 : 30;
            return jsonResponse(history, env, 200, ttl);
          },
          { league: leagueParam, itemId, hours: String(hours) }
        );
      }

      if (path === '/api/admin/sync') {
        if (request.method !== 'POST') {
          return methodNotAllowed(env, 'POST', false);
        }
        const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
        if (!checkAdminRateLimit(clientIp)) {
          return jsonResponse(
            { error: 'Too many requests' },
            env,
            429,
            0,
            { 'Retry-After': '60' },
            false
          );
        }
        if (!env.ADMIN_SYNC_TOKEN || env.ADMIN_SYNC_TOKEN.length < MIN_ADMIN_TOKEN_LENGTH) {
          if (env.ADMIN_SYNC_TOKEN) {
            console.error(
              JSON.stringify({
                ts: new Date().toISOString(),
                level: 'error',
                event: 'admin_token_too_short',
              })
            );
          }
          return jsonResponse({ error: 'Unauthorized' }, env, 401, 0, {}, false);
        }
        const auth = request.headers.get('Authorization') || '';
        const provided = auth.startsWith('Bearer ') ? auth.slice(7) : '';
        if (
          !provided ||
          provided.length > MAX_ADMIN_TOKEN_LENGTH ||
          !(await constantTimeEquals(provided, env.ADMIN_SYNC_TOKEN))
        ) {
          return jsonResponse({ error: 'Unauthorized' }, env, 401, 0, {}, false);
        }

        const mode = url.searchParams.get('mode') || 'all';
        if (mode !== 'castles' && mode !== 'alva' && mode !== 'all') {
          return jsonResponse(
            { error: 'Invalid mode (castles | alva | all)' },
            env,
            400,
            0,
            {},
            false
          );
        }
        const out: Record<string, unknown> = {};
        let allOk = true;
        if (mode === 'castles' || mode === 'all') {
          const castleRes = await syncAllCastles(env.DB, env.DISCORD_WEBHOOK_URL);
          if (castleRes.some((r) => !r.ok)) allOk = false;
          out.castles = castleRes.map(({ league, ok, ...rest }) =>
            ok ? { league, ok, ...rest } : { league, ok, error: 'sync_failed' }
          );
        }
        if (mode === 'alva' || mode === 'all') {
          const alvaRes = await syncRecentAlvaHours(env.DB, 3);
          if (alvaRes.some((r) => !r.ok)) allOk = false;
          out.alva = alvaRes.map(({ ok, ...rest }) =>
            ok ? { ok, ...rest } : { ok, hourTs: rest.hourTs, error: 'sync_failed' }
          );
        }
        return jsonResponse({ ok: allOk, ...out }, env, allOk ? 200 : 502, 0, {}, false);
      }

      return jsonResponse({ error: 'Not found' }, env, 404, 0, {}, !adminRoute);
    } catch (err) {
      console.error(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'error',
          event: 'request_error',
          path,
          error: redactWebhookError(String(err), env.DISCORD_WEBHOOK_URL),
        })
      );
      return jsonResponse({ error: 'Internal server error' }, env, 500, 0, {}, !adminRoute);
    }
  },

  async scheduled(controller: ScheduledController, env: WorkerRuntimeEnv, ctx: ExecutionContext) {
    const runNamedTasks = async (tasks: Array<{ name: string; promise: Promise<unknown> }>) => {
      const settled = await Promise.allSettled(tasks.map((t) => t.promise));
      settled.forEach((res, idx) => {
        if (res.status === 'rejected') {
          console.error(
            JSON.stringify({
              ts: new Date().toISOString(),
              level: 'error',
              event: 'scheduled_task_failed',
              cron: controller.cron,
              task: tasks[idx].name,
              error: redactWebhookError(String(res.reason), env.DISCORD_WEBHOOK_URL),
            })
          );
        }
      });
    };

    if (controller.cron === '*/5 * * * *') {
      ctx.waitUntil(
        runNamedTasks([
          { name: 'syncAllCastles', promise: syncAllCastles(env.DB, env.DISCORD_WEBHOOK_URL) },
        ])
      );
    } else if (controller.cron === '5 * * * *') {
      // Run D1 retention prune once daily at 03:05 UTC instead of scanning tables 24x/day
      const scheduledTime =
        typeof controller.scheduledTime === 'number' && Number.isFinite(controller.scheduledTime)
          ? controller.scheduledTime
          : Date.now();
      const tasks: Array<{ name: string; promise: Promise<unknown> }> = [
        { name: 'syncRecentAlvaHours', promise: syncRecentAlvaHours(env.DB, 3) },
      ];
      if (new Date(scheduledTime).getUTCHours() === 3) {
        tasks.push({ name: 'pruneOldRecords', promise: pruneOldRecords(env.DB, 90) });
      }
      ctx.waitUntil(runNamedTasks(tasks));
    } else {
      ctx.waitUntil(
        runNamedTasks([
          { name: 'syncAllCastles', promise: syncAllCastles(env.DB, env.DISCORD_WEBHOOK_URL) },
          { name: 'syncRecentAlvaHours', promise: syncRecentAlvaHours(env.DB, 2) },
        ])
      );
    }
  },
} satisfies ExportedHandler<WorkerRuntimeEnv>;
