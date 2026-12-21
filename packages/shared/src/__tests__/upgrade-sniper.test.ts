import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWeightedSlotUpgradeQuery, pickDueSniperPin } from '../build-audit.js';
import { CORE_CURRENCY_IDS } from '../brand.js';
import { tradePriceToDivine } from '../price-check.js';
import type { AlvaOverviewPayload } from '../types.js';

const overview = {
  league: 'Conquerors of Wraeclast',
  coreRates: { exaltedPerDivine: 300, chaosPerDivine: 30, exaltedPerChaos: 10 },
  items: [
    { itemId: CORE_CURRENCY_IDS.mirror, priceInDivine: 1980 },
    { itemId: CORE_CURRENCY_IDS.annul, priceInDivine: 0.36 },
  ],
} as unknown as AlvaOverviewPayload;

test('tradePriceToDivine converts each currency at its own live rate', () => {
  assert.equal(tradePriceToDivine(2, 'divine', overview), 2);
  assert.equal(tradePriceToDivine(150, 'exalted', overview), 0.5);
  assert.equal(tradePriceToDivine(15, 'chaos', overview), 0.5);
  assert.equal(tradePriceToDivine(1, 'mirror', overview), 1980);
  assert.equal(tradePriceToDivine(2, 'annul', overview), 0.72);
});

test('tradePriceToDivine returns null instead of guessing an unknown rate', () => {
  assert.equal(tradePriceToDivine(5, 'vaal', overview), null); // known tag, no live price
  assert.equal(tradePriceToDivine(5, 'some-new-orb', overview), null);
  assert.equal(tradePriceToDivine(5, 'constructor', overview), null);
  assert.equal(tradePriceToDivine(5, 'exalted', null), null);
  assert.equal(tradePriceToDivine(5, 'divine', null), 5);
  assert.equal(tradePriceToDivine(0, 'divine', overview), null);
  assert.equal(tradePriceToDivine(Number.NaN, 'divine', overview), null);
  const zeroRates = { ...overview, coreRates: { exaltedPerDivine: 0, chaosPerDivine: 0, exaltedPerChaos: 0 } };
  assert.equal(tradePriceToDivine(5, 'exalted', zeroRates), null);
});

test('weighted query matches every currency when the live Exalted rate is known', () => {
  const priceFilter = (rate?: number | null) => {
    const { tradeQuery } = buildWeightedSlotUpgradeQuery(
      { slot: 'Boots', trade2Category: 'armour.boots', baseType: 'Lizardscale Boots' },
      {},
      80,
      'Conquerors of Wraeclast',
      1.5,
      null,
      'balanced',
      'en',
      [],
      rate
    );
    return (tradeQuery as { query: { filters: { trade_filters: { filters: { price: unknown } } } } }).query.filters
      .trade_filters.filters.price;
  };
  // No `option` = GGG's "Exalted Orb Equivalent", which includes Chaos, Exalted, Divine...
  assert.deepEqual(priceFilter(300), { max: 450 });
  assert.deepEqual(priceFilter(null), { option: 'divine', max: 1.5 });
  assert.deepEqual(priceFilter(0), { option: 'divine', max: 1.5 });
  assert.deepEqual(priceFilter(), { option: 'divine', max: 1.5 });
});

test('apiQuery has no weight group, which the signed-out trade API rejects', () => {
  type Query = {
    query: { stats: { type: string; value?: { min: number }; filters: { id: string; value: { min?: number } }[] }[] };
    sort: Record<string, string>;
  };
  const build = (slot: string, trade2Category: string) => {
    const res = buildWeightedSlotUpgradeQuery(
      { slot, trade2Category, baseType: '' },
      {},
      80,
      'Conquerors of Wraeclast',
      1,
      null,
      'balanced',
      'en',
      [],
      300
    );
    return { res, api: res.apiQuery as unknown as Query };
  };

  const { res, api } = build('Boots', 'armour.boots');
  assert.deepEqual(api.query.stats.map((g) => g.type), ['count', 'and']);
  const [count, floor] = api.query.stats;
  assert.equal(count.filters.some((f) => f.id === 'pseudo.pseudo_increased_movement_speed'), false);
  assert.equal(floor.filters[0].id, 'pseudo.pseudo_increased_movement_speed');
  assert.ok(count.value && count.value.min >= 1 && count.value.min <= count.filters.length);
  assert.ok(count.filters.every((f) => (f.value.min ?? 0) >= 1));
  assert.deepEqual(api.sort, { [`stat.${count.filters[0].id}`]: 'desc' });
  // The website link keeps the Weighted Sum
  assert.ok(JSON.stringify(res.tradeQuery).includes('"type":"weight"'));
  assert.ok(decodeURIComponent(res.tradeSearchUrl).includes('"type":"weight"'));

  assert.deepEqual(build('Belt', 'accessory.belt').api.query.stats.map((g) => g.type), ['count']);
});

test('pickDueSniperPin refreshes each auto pin every 5 minutes, oldest first', () => {
  const t0 = Date.parse('2026-12-21T20:00:00Z');
  const min = 60_000;
  const none = new Map<string, number>();
  const pin = (id: string, agoMin: number | null, extra = {}) => ({
    id,
    buildPath: 'a.xml',
    autoScanEnabled: true,
    lastScannedAt: agoMin === null ? undefined : new Date(t0 - agoMin * min).toISOString(),
    ...extra,
  });

  assert.equal(pickDueSniperPin([pin('x', 6), pin('y', 9), pin('z', 1)], 'a.xml', t0, none)?.id, 'y');
  assert.equal(pickDueSniperPin([pin('x', 6), pin('new', null)], 'a.xml', t0, none)?.id, 'new');
  assert.equal(pickDueSniperPin([pin('x', 2)], 'a.xml', t0, none), null);
  assert.equal(pickDueSniperPin([pin('x', 9, { autoScanEnabled: false })], 'a.xml', t0, none), null);
  assert.equal(pickDueSniperPin([pin('x', 9)], 'other.xml', t0, none), null);
  assert.equal(pickDueSniperPin([pin('x', 9, { buildPath: undefined })], 'other.xml', t0, none)?.id, 'x');
  // A scan that just failed never updated lastScannedAt: it still waits its turn
  assert.equal(pickDueSniperPin([pin('x', 9)], 'a.xml', t0, new Map([['x', t0 - min]])), null);
  // The system clock moved back: the pin is not blocked until the old date
  assert.equal(pickDueSniperPin([pin('x', -60)], 'a.xml', t0, none)?.id, 'x');
});

test('three auto pins are each scanned every 5 minutes with one scan per 1-minute tick', () => {
  const start = Date.parse('2026-12-21T20:00:00Z');
  const pins = ['a', 'b', 'c'].map((id) => ({ id, autoScanEnabled: true, lastScannedAt: undefined as string | undefined }));
  const attempts = new Map<string, number>();
  const scans: Record<string, number[]> = { a: [], b: [], c: [] };
  for (let minute = 1; minute <= 30; minute++) {
    const now = start + minute * 60_000;
    const due = pickDueSniperPin(pins, 'build.xml', now, attempts);
    if (!due) continue;
    attempts.set(due.id, now);
    due.lastScannedAt = new Date(now + 8_000).toISOString(); // a scan takes a few seconds
    scans[due.id].push(minute);
  }
  assert.deepEqual(scans, { a: [1, 6, 11, 16, 21, 26], b: [2, 7, 12, 17, 22, 27], c: [3, 8, 13, 18, 23, 28] });
});
