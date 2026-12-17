import { describe, expect, it } from 'vitest';
import { buildWarEventsDiscordPayload, isValidDiscordWebhookUrl } from './discord.js';
import worker from './index.js';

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
    // 1) Disabled when unset
    const rUnset = await worker.fetch(
      new Request('https://worker.test/api/admin/sync', { method: 'POST' }),
      baseEnv,
      createMockCtx()
    );
    expect(rUnset.status).toBe(403);

    // 2) Rejects weak short secret (<24 chars)
    const rWeak = await worker.fetch(
      new Request('https://worker.test/api/admin/sync', {
        method: 'POST',
        headers: { Authorization: 'Bearer short' },
      }),
      { ...baseEnv, ADMIN_SYNC_TOKEN: 'short' },
      createMockCtx()
    );
    expect(rWeak.status).toBe(503);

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
        newAccount: '@everyone <@12345> Exile',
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
    expect(payload.embeds[0].color).toBe(0xd94848);
    expect(payload.embeds[0].description).not.toContain('@everyone');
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
});
