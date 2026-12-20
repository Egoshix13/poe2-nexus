import { describe, expect, it } from 'vitest';
import { serializeDigestItems } from './collectors.js';
import { buildWarEventsDiscordPayload, isValidDiscordWebhookUrl } from './discord.js';
import worker, { buildCanonicalCacheKey } from './index.js';

function createMockDb() {
  const prepared = {
    bind: () => prepared,
    first: async () => null,
    all: async () => ({ results: [] }),
    run: async () => ({ success: true }),
  };
  return {
    prepare: () => prepared,
    batch: async () => [],
  } as unknown as D1Database;
}

function createMockCtx(): ExecutionContext {
  return {
    waitUntil: () => {},
    passThroughOnException: () => {},
    props: {},
  } as unknown as ExecutionContext;
}

describe('poe2-nexus worker routes & security hardening', () => {
  const baseEnv = {
    DB: createMockDb(),
    ALLOWED_ORIGIN: '*' as const,
  };

  it('responds to CORS preflight OPTIONS with security headers', async () => {
    const res = await worker.fetch(
      new Request('https://worker.test/api/health', { method: 'OPTIONS' }),
      baseEnv,
      createMockCtx()
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
  });

  it('returns ok on /api/health with full defense-in-depth security headers', async () => {
    const res = await worker.fetch(
      new Request('https://worker.test/api/health'),
      baseEnv,
      createMockCtx()
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('Strict-Transport-Security')).toContain('max-age=');
    const body = (await res.json()) as { status: string; brand: string };
    expect(body.status).toBe('ok');
    expect(body.brand).toBe('poe2-nexus');
  });

  it('enforces 405 Method Not Allowed on wrong HTTP verbs', async () => {
    const r1 = await worker.fetch(
      new Request('https://worker.test/api/health', { method: 'DELETE' }),
      baseEnv,
      createMockCtx()
    );
    expect(r1.status).toBe(405);
    expect(r1.headers.get('Allow')).toContain('GET');

    const r2 = await worker.fetch(
      new Request('https://worker.test/api/admin/sync', { method: 'GET' }),
      baseEnv,
      createMockCtx()
    );
    expect(r2.status).toBe(405);
    expect(r2.headers.get('Allow')).toContain('POST');
  });

  it('rejects invalid leagues across castles and alva endpoints', async () => {
    const urls = [
      'https://worker.test/api/castles/latest?league=../../etc/passwd',
      'https://worker.test/api/castles/history?league=Standard',
      'https://worker.test/api/alva/overview?league=InjectedLeague',
      'https://worker.test/api/alva/history?league=Unknown&itemId=Metadata/Items/Currency/CurrencyModValues',
    ];
    for (const u of urls) {
      const res = await worker.fetch(new Request(u), baseEnv, createMockCtx());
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
        createMockCtx()
      );
      expect(res.status).toBe(400);
    }
  });

  it('rejects out-of-range or non-integer hours parameters', async () => {
    for (const bad of ['0', '-5', '9999', 'abc', '1.5']) {
      const res = await worker.fetch(
        new Request(
          `https://worker.test/api/castles/history?league=Conquerors%20of%20Wraeclast&hours=${bad}`
        ),
        baseEnv,
        createMockCtx()
      );
      expect(res.status).toBe(400);
    }
  });

  it('enforces strict admin token controls on POST /api/admin/sync', async () => {
    // 1) Uniform 401 when unset (avoids leaking server config state)
    const rUnset = await worker.fetch(
      new Request('https://worker.test/api/admin/sync', { method: 'POST' }),
      baseEnv,
      createMockCtx()
    );
    expect(rUnset.status).toBe(401);

    // 2) Uniform 401 on weak short secret (<24 chars)
    const rWeak = await worker.fetch(
      new Request('https://worker.test/api/admin/sync', {
        method: 'POST',
        headers: { Authorization: 'Bearer short' },
      }),
      { ...baseEnv, ADMIN_SYNC_TOKEN: 'short' },
      createMockCtx()
    );
    expect(rWeak.status).toBe(401);

    // 3) Rejects wrong token on valid-length secret
    const strongSecret = 'poe2-nexus-super-secret-token-2026';
    const rWrong = await worker.fetch(
      new Request('https://worker.test/api/admin/sync', {
        method: 'POST',
        headers: { Authorization: 'Bearer wrong-token-value-1234567890' },
      }),
      { ...baseEnv, ADMIN_SYNC_TOKEN: strongSecret },
      createMockCtx()
    );
    expect(rWrong.status).toBe(401);

    // 4) Rejects invalid mode even with valid Bearer token
    const rBadMode = await worker.fetch(
      new Request('https://worker.test/api/admin/sync?mode=dropall', {
        method: 'POST',
        headers: { Authorization: `Bearer ${strongSecret}` },
      }),
      { ...baseEnv, ADMIN_SYNC_TOKEN: strongSecret },
      createMockCtx()
    );
    expect(rBadMode.status).toBe(400);
  });

  it('serves /api/alva/overview cleanly from warm D1 digests and item rows', async () => {
    const warmDb = {
      prepare: (sql: string) => ({
        bind: () => ({
          first: async () =>
            sql.includes('alva_hourly_digests')
              ? {
                  hour_ts: 1797516000,
                  exalted_per_divine: 225,
                  chaos_per_divine: 25,
                  exalted_per_chaos: 9,
                  spreads_json: '[]',
                  triangular_json: '[]',
                }
              : null,
          all: async () =>
            sql.includes('GROUP BY item_id')
              ? { results: [] }
              : {
                  results: [
                    {
                      hour_ts: 1797512400,
                      item_id: 'Metadata/Items/Currency/CurrencyModValues',
                      price_divine: 1,
                      price_exalted: 220,
                      price_chaos: 24,
                      volume_divine: 500,
                      volume_units: 500,
                      stock_high: 200,
                      stock_low: 80,
                      pair_count: 15,
                    },
                    {
                      hour_ts: 1797516000,
                      item_id: 'Metadata/Items/Currency/CurrencyModValues',
                      price_divine: 1,
                      price_exalted: 225,
                      price_chaos: 25,
                      volume_divine: 650,
                      volume_units: 650,
                      stock_high: 240,
                      stock_low: 95,
                      pair_count: 16,
                    },
                  ],
                },
          run: async () => ({ success: true }),
        }),
      }),
      batch: async () => [],
    } as unknown as D1Database;

    const res = await worker.fetch(
      new Request('https://worker.test/api/alva/overview?league=Conquerors%20of%20Wraeclast&hours=24'),
      { DB: warmDb, ALLOWED_ORIGIN: '*' },
      createMockCtx()
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('s-maxage=240');
    expect(res.headers.get('Cache-Control')).toContain('stale-while-revalidate=480');
    const body = (await res.json()) as {
      hoursIncluded: number;
      items: Array<{ itemId: string; volume24hDivine: number; sparkline: number[] }>;
    };
    expect(body.hoursIncluded).toBe(2);
    expect(body.items.length).toBe(1);
    expect(body.items[0].volume24hDivine).toBe(1150);
    expect(body.items[0].sparkline).toEqual([1, 1]);
  });

  it('rejects non-GET verbs on /api/leagues with 405', async () => {
    const res = await worker.fetch(
      new Request('https://worker.test/api/leagues', { method: 'POST' }),
      baseEnv,
      createMockCtx()
    );
    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toContain('GET');
  });

  it('validates DISCORD_WEBHOOK_URL strictly and neutralizes mentions in Discord embeds', () => {
    expect(
      isValidDiscordWebhookUrl(
        'https://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'
      )
    ).toBe(true);

    for (const bad of [
      undefined,
      '',
      'http://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
      'https://evil.example/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
      'https://discord.com/api/webhooks/short/token',
      'https://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz?wait=true',
      'https://169.254.169.254/latest/meta-data',
    ]) {
      expect(isValidDiscordWebhookUrl(bad)).toBe(false);
    }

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
    expect(payload.embeds[0].description).toContain('Blood Moon');
  });

  it('accepts Unicode PoE2 itemIds (e.g. Mjölner) and computes strict 24h delta on 72h Alva windows', async () => {
    const unicodeRes = await worker.fetch(
      new Request(
        `https://worker.test/api/alva/history?league=Conquerors%20of%20Wraeclast&itemId=${encodeURIComponent(
          'Metadata/Items/Currency/RuneOlrothsLegacyMjölner'
        )}`
      ),
      baseEnv,
      createMockCtx()
    );
    expect(unicodeRes.status).toBe(200);

    const latestTs = 1797600000;
    const multiDayDb = {
      prepare: (sql: string) => ({
        bind: () => ({
          first: async () =>
            sql.includes('alva_hourly_digests')
              ? {
                  hour_ts: latestTs,
                  exalted_per_divine: 200,
                  chaos_per_divine: 25,
                  exalted_per_chaos: 8,
                  spreads_json: '[]',
                  triangular_json: '[]',
                }
              : null,
          all: async () =>
            sql.includes('MIN(hour_ts)')
              ? { results: [] }
              : {
                  results: [
                    // 72h ago (price 10 -> should NOT be used for 24h change!)
                    {
                      hour_ts: latestTs - 72 * 3600,
                      item_id: 'Metadata/Items/Currency/CurrencyAddModToRare',
                      price_divine: 10,
                      price_exalted: 2000,
                      price_chaos: 250,
                      volume_divine: 50,
                      volume_units: 50,
                      stock_high: 100,
                      stock_low: 20,
                      pair_count: 5,
                    },
                    // 12h ago (price 2 -> inside 24h window)
                    {
                      hour_ts: latestTs - 12 * 3600,
                      item_id: 'Metadata/Items/Currency/CurrencyAddModToRare',
                      price_divine: 2,
                      price_exalted: 400,
                      price_chaos: 50,
                      volume_divine: 100,
                      volume_units: 100,
                      stock_high: 100,
                      stock_low: 20,
                      pair_count: 5,
                    },
                    // Latest (price 3 -> +50% over 24h, NOT -70% over 72h!)
                    {
                      hour_ts: latestTs,
                      item_id: 'Metadata/Items/Currency/CurrencyAddModToRare',
                      price_divine: 3,
                      price_exalted: 600,
                      price_chaos: 75,
                      volume_divine: 200,
                      volume_units: 200,
                      stock_high: 100,
                      stock_low: 20,
                      pair_count: 5,
                    },
                  ],
                },
          run: async () => ({ success: true }),
        }),
      }),
      batch: async () => [],
    } as unknown as D1Database;

    const ovRes = await worker.fetch(
      new Request('https://worker.test/api/alva/overview?league=Conquerors%20of%20Wraeclast&hours=72'),
      { DB: multiDayDb, ALLOWED_ORIGIN: '*' },
      createMockCtx()
    );
    expect(ovRes.status).toBe(200);
    const body = (await ovRes.json()) as {
      items: Array<{ change24hPct: number | null; volume24hDivine: number; sparkline: number[] }>;
    };
    expect(body.items[0].volume24hDivine).toBe(300);
    expect(body.items[0].change24hPct).toBeCloseTo(50, 4);
    expect(body.items[0].sparkline).toEqual([2, 3]);
  });

  it('buckets castle history across full 7d/30d windows instead of truncating at LIMIT 288', async () => {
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

    const res = await worker.fetch(
      new Request('https://worker.test/api/castles/history?league=Conquerors%20of%20Wraeclast&hours=720'),
      { DB: db, ALLOWED_ORIGIN: '*' },
      createMockCtx()
    );
    expect(res.status).toBe(200);
    const snapQuery = queries.find((q) => q.sql.includes('castle_snapshots'));
    expect(snapQuery).toBeDefined();
    expect(snapQuery!.sql).toContain('WHERE c.id IN (');
    expect(snapQuery!.sql).toContain("CAST(CAST(strftime('%s', captured_at) AS INTEGER) / ? AS INTEGER)");
    expect(snapQuery!.sql).not.toContain('LIMIT 288');
    // 720h = 2,592,000s / 95 buckets = 27285s bucket width
    expect(snapQuery!.binds[2]).toBe(Math.ceil((720 * 3600) / 95));
  });

  it('returns topPairs when present and gracefully falls back if migration 0002 is not applied', async () => {
    const latestTs = 1766000000;
    const makeDb = (missingColumn: boolean) =>
      ({
        prepare: (sql: string) => ({
          bind: () => ({
            first: async () =>
              sql.includes('alva_hourly_digests')
                ? {
                    hour_ts: latestTs,
                    exalted_per_divine: 200,
                    chaos_per_divine: 25,
                    exalted_per_chaos: 8,
                    spreads_json: '[]',
                    triangular_json: '[]',
                  }
                : null,
            all: async () => {
              if (sql.includes('top_pairs_json') && missingColumn) {
                throw new Error('no such column: top_pairs_json');
              }
              if (sql.includes('MIN(hour_ts)')) {
                return {
                  results: [
                    {
                      item_id: 'Metadata/Items/Currency/CurrencyAddModToRare',
                      price_divine: 2,
                    },
                  ],
                };
              }
              if (sql.includes('alva_item_hourly')) {
                return {
                  results: [
                    {
                      hour_ts: latestTs - 48 * 3600,
                      item_id: 'Metadata/Items/Currency/CurrencyAddModToRare',
                      price_divine: 4,
                      price_exalted: 800,
                      price_chaos: 100,
                      volume_divine: 50,
                      volume_units: 50,
                      stock_high: 10,
                      stock_low: 2,
                      pair_count: 3,
                      ...(missingColumn
                        ? {}
                        : {
                            top_pairs_json: JSON.stringify([
                              {
                                counterItemId: 'Metadata/Items/Currency/CurrencyRerollRare',
                                vwapCounterPerItem: 25,
                                volume1hDivine: 50,
                                stockItem: 10,
                                stockCounter: 200,
                              },
                            ]),
                          }),
                    },
                  ],
                };
              }
              return { results: [] };
            },
            run: async () => ({ success: true }),
          }),
        }),
        batch: async () => [],
      }) as unknown as D1Database;

    // 1) With top_pairs_json column migrated: returns topPairs, wide 7d delta (+100%), and empty 24h sparkline
    const res1 = await worker.fetch(
      new Request('https://worker.test/api/alva/overview?league=Conquerors%20of%20Wraeclast&hours=72'),
      { DB: makeDb(false), ALLOWED_ORIGIN: '*' },
      createMockCtx()
    );
    expect(res1.status).toBe(200);
    const body1 = (await res1.json()) as {
      items: Array<{
        topPairs?: Array<{ counterItemId: string }>;
        change7dPct: number | null;
        sparkline: number[];
      }>;
    };
    expect(body1.items[0].topPairs?.[0]?.counterItemId).toBe(
      'Metadata/Items/Currency/CurrencyRerollRare'
    );
    expect(body1.items[0].change7dPct).toBeCloseTo(100, 4);
    expect(body1.items[0].sparkline).toEqual([]);

    // 2) Without migration applied: gracefully falls back with 200 and no crash
    const res2 = await worker.fetch(
      new Request('https://worker.test/api/alva/overview?league=Conquerors%20of%20Wraeclast&hours=72'),
      { DB: makeDb(true), ALLOWED_ORIGIN: '*' },
      createMockCtx()
    );
    expect(res2.status).toBe(200);
    const body2 = (await res2.json()) as {
      items: Array<{ topPairs?: unknown }>;
    };
    expect(body2.items[0].topPairs).toBeUndefined();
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

    const kHealth = buildCanonicalCacheKey(
      'https://worker.test/api/health?cb=987654&foo=bar',
      []
    );
    expect(kHealth.url).toBe('https://worker.test/api/health');

    const kAlva = buildCanonicalCacheKey(
      'https://worker.test/api/alva/history?hours=168&itemId=Metadata%2FItems%2FCurrency%2FCurrencyModValues&league=Conquerors%20of%20Wraeclast&bust=1',
      ['league', 'itemId', 'hours']
    );
    expect(kAlva.url).not.toContain('bust=');
    expect(kAlva.url).toContain('itemId=');
  });

  it('serves /api/alva/overview and /api/alva/history from compact digest items_json without touching alva_item_hourly', async () => {
    const latestTs = 1797789600;
    const itemDiv = 'Metadata/Items/Currency/CurrencyModValues';
    const itemEx = 'Metadata/Items/Currency/CurrencyAddModToRare';

    const { itemsJson: latestItemsJson, topPairsJson: latestTopPairsJson } = serializeDigestItems([
      {
        itemId: itemDiv,
        name: 'Divine Orb',
        category: 'Currency',
        priceInDivine: 1,
        priceInExalted: 350,
        priceInChaos: 25,
        volume24hDivine: 800,
        volume1hDivine: 800,
        volumeUnits24h: 800,
        stockHigh: 500,
        stockLow: 120,
        change24hPct: null,
        change7dPct: null,
        pairCount: 22,
        sparkline: [1],
        topPairs: [
          {
            counterItemId: itemEx,
            vwapCounterPerItem: 350,
            volume1hDivine: 600,
            stockItem: 500,
            stockCounter: 20000,
          },
        ],
      },
      {
        itemId: itemEx,
        name: 'Exalted Orb',
        category: 'Currency',
        priceInDivine: 0.004,
        priceInExalted: 1,
        priceInChaos: 0.1,
        volume24hDivine: 400,
        volume1hDivine: 400,
        volumeUnits24h: 100000,
        stockHigh: 20000,
        stockLow: 4000,
        change24hPct: null,
        change7dPct: null,
        pairCount: 40,
        sparkline: [0.004],
      },
    ]);

    const prevItemsJson = JSON.stringify({
      [itemDiv]: [1, 340, 25, 500, 500, 450, 100, 20],
      [itemEx]: [0.002, 1, 0.05, 250, 125000, 18000, 3500, 38],
    });
    const baseline7dItemsJson = JSON.stringify({
      [itemDiv]: [1, 200, 20, 300, 300, 300, 50, 15],
      [itemEx]: [0.005, 1, 0.1, 200, 40000, 10000, 2000, 30],
    });

    const executedSql: string[] = [];
    const digestDb = {
      prepare: (sql: string) => ({
        bind: () => ({
          first: async () => {
            executedSql.push(sql);
            if (sql.includes('COUNT(*) AS cnt')) return { cnt: 72 };
            if (sql.includes('ORDER BY hour_ts ASC') && sql.includes('LIMIT 1')) {
              return { hour_ts: latestTs - 120 * 3600, items_json: baseline7dItemsJson };
            }
            if (sql.includes('alva_hourly_digests')) {
              return {
                hour_ts: latestTs,
                exalted_per_divine: 350,
                chaos_per_divine: 25,
                exalted_per_chaos: 14,
                spreads_json: '[]',
                triangular_json: '[]',
                items_json: latestItemsJson,
                top_pairs_json: latestTopPairsJson,
              };
            }
            return null;
          },
          all: async () => {
            executedSql.push(sql);
            if (sql.includes('json_extract')) {
              return {
                results: [
                  {
                    hour_ts: latestTs - 3600,
                    item_tuple: JSON.stringify([0.002, 1, 0.05, 250, 125000, 18000, 3500, 38]),
                    has_digest: 1,
                  },
                  {
                    hour_ts: latestTs,
                    item_tuple: JSON.stringify([0.004, 1, 0.1, 400, 100000, 20000, 4000, 40]),
                    has_digest: 1,
                  },
                ],
              };
            }
            if (sql.includes('ORDER BY hour_ts DESC') && sql.includes('LIMIT 25')) {
              return {
                results: [
                  { hour_ts: latestTs, items_json: latestItemsJson },
                  { hour_ts: latestTs - 3600, items_json: prevItemsJson },
                ],
              };
            }
            return { results: [] };
          },
          run: async () => ({ success: true }),
        }),
      }),
      batch: async () => [],
    } as unknown as D1Database;

    const ovRes = await worker.fetch(
      new Request('https://worker.test/api/alva/overview?league=Conquerors%20of%20Wraeclast&hours=72'),
      { DB: digestDb, ALLOWED_ORIGIN: '*' },
      createMockCtx()
    );
    expect(ovRes.status).toBe(200);
    const ovBody = (await ovRes.json()) as {
      hoursIncluded: number;
      items: Array<{
        itemId: string;
        volume24hDivine: number;
        volume1hDivine: number;
        change24hPct: number | null;
        change7dPct: number | null;
        sparkline: number[];
        topPairs?: Array<{ counterItemId: string; vwapCounterPerItem: number }>;
      }>;
    };
    expect(ovBody.hoursIncluded).toBe(72);
    const divItem = ovBody.items.find((i) => i.itemId === itemDiv);
    const exItem = ovBody.items.find((i) => i.itemId === itemEx);
    expect(divItem?.volume24hDivine).toBe(1300);
    expect(divItem?.volume1hDivine).toBe(800);
    expect(divItem?.topPairs?.[0]).toMatchObject({ counterItemId: itemEx, vwapCounterPerItem: 350 });
    expect(exItem?.change24hPct).toBeCloseTo(100, 4); // 0.002 -> 0.004
    expect(exItem?.change7dPct).toBeCloseTo(-20, 4); // 0.005 -> 0.004
    expect(exItem?.sparkline).toEqual([0.002, 0.004]);

    const histRes = await worker.fetch(
      new Request(
        `https://worker.test/api/alva/history?league=Conquerors%20of%20Wraeclast&itemId=${encodeURIComponent(itemEx)}&hours=168`
      ),
      { DB: digestDb, ALLOWED_ORIGIN: '*' },
      createMockCtx()
    );
    expect(histRes.status).toBe(200);
    const histBody = (await histRes.json()) as {
      points: Array<{ hourTs: number; priceInDivine: number; volumeDivine: number }>;
    };
    expect(histBody.points).toHaveLength(2);
    expect(histBody.points[0].priceInDivine).toBe(0.002);
    expect(histBody.points[1].priceInDivine).toBe(0.004);

    // Must NEVER touch alva_item_hourly on migrated digests
    expect(executedSql.some((s) => s.includes('alva_item_hourly'))).toBe(false);
  });
});
