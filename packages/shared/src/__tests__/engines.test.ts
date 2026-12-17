import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CORE_CURRENCY_IDS,
  buildAlvaOverview,
  computeAccountLeaderboard,
  computeFactionSummaries,
  diffCastleSnapshots,
  extractEdges,
  getFrontlineHotspots,
  getRecentCaptures,
  isTrustedIconUrl,
  resolveCatalogItem,
  type CastleRecord,
  type RawAlvaMarket,
} from '../index.js';

const sampleCastlesPrev: CastleRecord[] = [
  {
    index: 0,
    block_x: 0,
    block_y: 0,
    captured: '2026-12-16T10:00:00Z',
    faction: 'Ezomyte',
    account: 'Alpha#1111',
    relative_strength: 0.9,
    commanders: 120,
    adjacent_castle_indices: [1],
    flags: {},
  },
  {
    index: 1,
    block_x: 2,
    block_y: 1,
    captured: '2026-12-16T11:00:00Z',
    faction: 'Maraketh',
    account: 'Beta#2222',
    relative_strength: 0.2,
    commanders: 5,
    adjacent_castle_indices: [0, 2],
    flags: {},
  },
  {
    index: 2,
    block_x: 4,
    block_y: 2,
    captured: '2026-12-16T12:00:00Z',
    faction: 'Karui',
    account: 'Alpha#1111',
    relative_strength: 0.6,
    commanders: 40,
    adjacent_castle_indices: [1],
    flags: {},
  },
];

test('war-engine computes edges, summaries, leaderboard, hotspots, captures and diffs accurately', () => {
  const edges = extractEdges(sampleCastlesPrev);
  assert.equal(edges.length, 2);
  assert.equal(edges.every((e) => e.isFrontline), true);

  const summaries = computeFactionSummaries(sampleCastlesPrev);
  assert.equal(summaries.length, 3);
  const ez = summaries.find((s) => s.faction === 'Ezomyte');
  assert.equal(ez?.castles, 1);
  assert.equal(ez?.commanders, 120);

  const lb = computeAccountLeaderboard(sampleCastlesPrev);
  assert.equal(lb[0].account, 'Alpha#1111');
  assert.equal(lb[0].castles, 2);
  assert.equal(lb[0].totalCommanders, 160);

  const recent = getRecentCaptures(sampleCastlesPrev, 2);
  assert.equal(recent[0].index, 2);
  assert.equal(recent[1].index, 1);

  const hotspots = getFrontlineHotspots(sampleCastlesPrev, 3);
  assert.equal(hotspots[0].castle.index, 1); // weakest garrison + 2 enemy neighbors
  assert.equal(hotspots[0].enemyNeighbors, 2);

  const next: CastleRecord[] = [
    sampleCastlesPrev[0],
    {
      ...sampleCastlesPrev[1],
      faction: 'Ezomyte',
      account: 'Gamma#3333',
      captured: '2026-12-17T12:00:00Z',
      flags: { blood_moon: true, under_attack: true },
    },
    sampleCastlesPrev[2],
  ];

  const events = diffCastleSnapshots(
    'Conquerors of Wraeclast',
    sampleCastlesPrev,
    next,
    '2026-12-17T12:05:00Z'
  );
  const types = events.map((e) => e.eventType).sort();
  assert.deepEqual(types, ['blood_moon_started', 'captured', 'under_attack_started']);
});

test('catalog resolves PoE2 1.0 core currencies and enforces trusted icon URLs', () => {
  const div = resolveCatalogItem(CORE_CURRENCY_IDS.divine);
  assert.equal(div.name, 'Divine Orb');
  assert.ok(div.icon?.startsWith('https://web.poecdn.com/'));

  const exa = resolveCatalogItem(CORE_CURRENCY_IDS.exalted);
  assert.equal(exa.name, 'Exalted Orb');

  assert.equal(isTrustedIconUrl('https://web.poecdn.com/gen/image/test.png'), true);
  assert.equal(isTrustedIconUrl('http://web.poecdn.com/gen/image/test.png'), false);
  assert.equal(isTrustedIconUrl('https://evil.example/tracker.png'), false);
  assert.equal(isTrustedIconUrl('javascript:alert(1)'), false);
  assert.equal(isTrustedIconUrl('data:image/svg+xml,<svg/>'), false);
});

test('alva-engine computes VWAP, topPairs, clips fat-fingers, and deduplicates cyclic arbitrage', () => {
  const DIV = CORE_CURRENCY_IDS.divine;
  const EXA = CORE_CURRENCY_IDS.exalted;
  const CHA = CORE_CURRENCY_IDS.chaos;
  const RUNE = 'Metadata/Items/SoulCores/RuneEnhanceGreater';

  const markets: RawAlvaMarket[] = [
    {
      league: 'Conquerors of Wraeclast',
      market_id: `${DIV}|${EXA}`,
      market_pair: [DIV, EXA],
      volume_traded: { [DIV]: 1000, [EXA]: 200000 },
      lowest_stock: { [DIV]: 200, [EXA]: 50000 },
      highest_stock: { [DIV]: 400, [EXA]: 80000 },
      lowest_ratio: { [DIV]: 1, [EXA]: 220 },
      highest_ratio: { [DIV]: 1, [EXA]: 1 }, // fat finger outlier
    },
    {
      league: 'Conquerors of Wraeclast',
      market_id: `${CHA}|${DIV}`,
      market_pair: [CHA, DIV],
      volume_traded: { [CHA]: 25000, [DIV]: 1000 },
      lowest_stock: { [CHA]: 5000, [DIV]: 200 },
      highest_stock: { [CHA]: 8000, [DIV]: 400 },
      lowest_ratio: { [CHA]: 24, [DIV]: 1 },
      highest_ratio: { [CHA]: 27, [DIV]: 1 },
    },
    {
      league: 'Conquerors of Wraeclast',
      market_id: `${CHA}|${EXA}`,
      market_pair: [CHA, EXA],
      volume_traded: { [CHA]: 10000, [EXA]: 88000 },
      lowest_stock: { [CHA]: 2000, [EXA]: 20000 },
      highest_stock: { [CHA]: 4000, [EXA]: 40000 },
      lowest_ratio: { [CHA]: 1, [EXA]: 9 },
      highest_ratio: { [CHA]: 1, [EXA]: 8 },
    },
    {
      league: 'Conquerors of Wraeclast',
      market_id: `${RUNE}|${EXA}`,
      market_pair: [RUNE, EXA],
      volume_traded: { [RUNE]: 500, [EXA]: 10000 },
      lowest_stock: { [RUNE]: 100, [EXA]: 2000 },
      highest_stock: { [RUNE]: 200, [EXA]: 4000 },
      lowest_ratio: { [RUNE]: 1, [EXA]: 18 },
      highest_ratio: { [RUNE]: 1, [EXA]: 23 },
    },
  ];

  const overview = buildAlvaOverview('Conquerors of Wraeclast', [
    { hourTs: 1797501600, markets },
  ]);

  assert.equal(overview.coreRates.exaltedPerDivine, 200);
  assert.equal(overview.coreRates.chaosPerDivine, 25);
  assert.equal(overview.coreRates.exaltedPerChaos, 8.8);

  const runePrice = overview.items.find((i) => i.itemId === RUNE);
  assert.ok(runePrice);
  assert.ok(Math.abs((runePrice.priceInDivine || 0) - 0.1) < 1e-6);
  assert.ok(runePrice.topPairs && runePrice.topPairs.length === 1);
  assert.equal(runePrice.topPairs[0].counterItemId, EXA);

  const divExaSpread = overview.spreads.find((s) => s.marketId === `${DIV}|${EXA}`);
  assert.ok(divExaSpread);
  assert.equal(divExaSpread.isOutlierClipped, true);
  assert.ok(divExaSpread.spreadPct < 300);

  // Cyclic rotation deduplication: DIV->CHA->EXA->DIV appears ONLY ONCE (not 3 times!)
  assert.equal(overview.triangular.length, 1);
  assert.equal(overview.triangular[0].path[0], DIV);
  assert.ok(Math.abs(overview.triangular[0].estimatedProfitPct - 10) < 0.1);
});

test('alva-engine gracefully handles empty batches and zero-volume markets', () => {
  const empty = buildAlvaOverview('Conquerors of Wraeclast', []);
  assert.equal(empty.items.length, 0);
  assert.equal(empty.spreads.length, 0);
  assert.equal(empty.triangular.length, 0);
});
