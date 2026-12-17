import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanPassiveStatText,
  findShortestTreePath,
  parseBuildFileJson,
  sanitizeBuildFilename,
  serializeBuildFile,
  summarizeBuildPassives,
  normalizeBuildPassives,
  type CompactTreeNode,
} from '../build-planner.js';
import {
  analyzeFilterAgainstAlva,
  generateAlvaOverrideSnippet,
  parseLootFilter,
} from '../filter-engine.js';
import {
  analyzeTrade2Listings,
  buildAdvancedTrade2Payload,
  buildTrade2SearchPayload,
  buildTrade2StatIndex,
  matchAlvaPriceCheck,
  matchItemModsToTrade2Stats,
  parsePoe2ClipboardItem,
} from '../price-check.js';
import {
  buildTradeWhisperReplies,
  parseClientLogLines,
} from '../session-engine.js';
import {
  buildItemResearchLinks,
  buildVendorStashRegex,
  buildWaystoneRegex,
  evaluateWaystoneItem,
} from '../waystone-regex.js';
import { CORE_CURRENCY_IDS } from '../brand.js';
import type { AlvaOverviewPayload } from '../types.js';

test('build-planner parses, sanitizes, paths via BFS, and summarizes passives', () => {
  assert.equal(sanitizeBuildFilename('EGOsHIX / Cyclone *2H*'), 'EGOsHIX _ Cyclone _2H_.build');
  assert.equal(
    cleanPassiveStatText('Excess Life Recovery is applied to [EnergyShield|Energy Shield]'),
    'Excess Life Recovery is applied to Energy Shield'
  );

  const raw = JSON.stringify({
    name: 'Master at Arms Cyclone',
    author: 'EGOsHIX',
    ascendancy: 'Master at Arms',
    passives: [
      'start_node',
      { id: 'mid_node', weapon_set: 1, additional_text: 'Take early' },
      'keystone_a',
    ],
    skills: [{ id: 'Cyclone', support_skills: ['Melee Physical Damage'] }],
    inventory_slots: [{ slot: 'Weapon 1', item_name: 'Two-Handed Sword', notes: 'High pDPS' }],
  });

  const parsed = parseBuildFileJson(raw);
  assert.equal(parsed.errors.length, 0);
  assert.ok(parsed.build);
  const reserialized = serializeBuildFile(parsed.build);
  assert.ok(reserialized.includes('"Master at Arms Cyclone"'));

  const nodes: CompactTreeNode[] = [
    { skill: '1', id: 'start_node', name: 'Start', kind: 'classStart', x: 0, y: 0, stats: [], out: ['2'] },
    {
      skill: '2',
      id: 'mid_node',
      name: 'Brutal Strike',
      kind: 'notable',
      x: 100,
      y: 0,
      stats: ['20% increased Physical Damage', '+15 to Strength'],
      out: ['3'],
      str: 15,
    },
    {
      skill: '3',
      id: 'keystone_a',
      name: "Zealot's Oath",
      kind: 'keystone',
      x: 200,
      y: 0,
      stats: ['15% increased Physical Damage'],
      out: [],
    },
  ];
  const path = findShortestTreePath(nodes, new Set(['1']), '3');
  assert.deepEqual(path, ['1', '2', '3']);

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const summary = summarizeBuildPassives(normalizeBuildPassives(parsed.build.passives), nodeById);
  assert.equal(summary.totalAllocated, 3);
  assert.equal(summary.weaponSet1Points, 1);
  assert.deepEqual(summary.keystones, ["Zealot's Oath"]);
  assert.equal(summary.attributes.str, 15);
  assert.equal(summary.aggregatedStats[0]?.value, 35);
});

test('filter-engine parses PoE2 filter rules, lints sounds/colors, and runs Alva advisor', () => {
  const sampleFilter = [
    '# VERSION: 0.10.2',
    '# TYPE: 3-STRICT',
    '# AUTHOR: NeverSink',
    '# [[0100]] Currency',
    'Show # Tier S',
    '  BaseType == "Divine Orb" "Mirror of Kalandra"',
    '  SetFontSize 45',
    '  SetTextColor 255 0 0 255',
    '  CustomAlertSound "6veryvaluable.mp3" 300',
    '  PlayEffect Red',
    '',
    'Hide # Hidden Test',
    '  BaseType == "Chaos Orb"',
    '  SetTextColor 999 0 0',
  ].join('\n');

  const parsed = parseLootFilter(sampleFilter, ['6veryvaluable.mp3']);
  assert.equal(parsed.meta.version, '0.10.2');
  assert.equal(parsed.showCount, 1);
  assert.equal(parsed.hideCount, 1);
  assert.equal(parsed.diagnostics.filter((d) => d.severity === 'error').length, 1); // 999 invalid RGBA

  const audit = analyzeFilterAgainstAlva(
    parsed,
    [
      {
        itemId: CORE_CURRENCY_IDS.divine,
        name: 'Divine Orb',
        category: 'Currency',
        priceInDivine: 1,
        priceInExalted: 230,
        priceInChaos: 23,
        volume24hDivine: 50000,
        volume1hDivine: 2000,
        volumeUnits24h: 50000,
        stockHigh: 1000,
        stockLow: 200,
        change24hPct: 1,
        change7dPct: 2,
        pairCount: 50,
        sparkline: [1],
      },
      {
        itemId: CORE_CURRENCY_IDS.chaos,
        name: 'Chaos Orb',
        category: 'Currency',
        priceInDivine: 0.08,
        priceInExalted: 18,
        priceInChaos: 1,
        volume24hDivine: 12000,
        volume1hDivine: 500,
        volumeUnits24h: 150000,
        stockHigh: 5000,
        stockLow: 1000,
        change24hPct: -1,
        change7dPct: 0,
        pairCount: 40,
        sparkline: [0.08],
      },
    ],
    0.05
  );

  assert.equal(audit[0]?.status, 'highlighted');
  assert.equal(audit[1]?.status, 'hidden');
  const snippet = generateAlvaOverrideSnippet(audit, 'Conquerors of Wraeclast');
  assert.ok(snippet.includes('"Divine Orb"'));
});

test('price-check parses PoE2 currency and rare weapon clipboards accurately', () => {
  const currencyClip = [
    'Item Class: Stackable Currency',
    'Rarity: Currency',
    'Divine Orb',
    '--------',
    'Stack Size: 12/20',
    '--------',
    'Randomises the numeric values of the random modifiers on an item',
  ].join('\n');

  const parsedCurr = parsePoe2ClipboardItem(currencyClip);
  assert.ok(parsedCurr);
  assert.equal(parsedCurr.rarity, 'Currency');
  assert.equal(parsedCurr.stackSize?.current, 12);

  const overview: AlvaOverviewPayload = {
    league: 'Conquerors of Wraeclast',
    latestHourTs: 1797516000,
    hoursIncluded: 2,
    coreRates: { exaltedPerDivine: 230, chaosPerDivine: 23, exaltedPerChaos: 10 },
    items: [
      {
        itemId: CORE_CURRENCY_IDS.divine,
        name: 'Divine Orb',
        nameFr: 'Orbe divin',
        category: 'Currency',
        priceInDivine: 1,
        priceInExalted: 230,
        priceInChaos: 23,
        volume24hDivine: 50000,
        volume1hDivine: 2000,
        volumeUnits24h: 50000,
        stockHigh: 1000,
        stockLow: 200,
        change24hPct: 0.5,
        change7dPct: null,
        pairCount: 40,
        sparkline: [1, 1],
      },
    ],
    spreads: [],
    triangular: [],
    source: 'worker',
  };

  const match = matchAlvaPriceCheck(parsedCurr, overview);
  assert.ok(match);
  assert.equal(match.stackCount, 12);
  assert.equal(match.stackValueDivine, 12);
  assert.equal(match.stackValueExalted, 2760);

  const rareClip = [
    'Item Class: Two Hand Swords',
    'Rarity: Rare',
    'Doom Edge',
    'Broad Greatsword',
    '--------',
    'Quality: +20% (augmented)',
    'Physical Damage: 200-400 (augmented)',
    'Elemental Damage: 50-150 (augmented)',
    'Attacks per Second: 1.50',
    'Critical Hit Chance: 7.50%',
    '--------',
    'Sockets: S S',
    '--------',
    'Item Level: 82',
    '--------',
    '150% increased Physical Damage',
    'Adds 22 to 44 Physical Damage',
    'Corrupted',
  ].join('\n');

  const parsedRare = parsePoe2ClipboardItem(rareClip);
  assert.ok(parsedRare);
  assert.equal(parsedRare.offense.physicalDps, 450);
  assert.equal(parsedRare.offense.elementalDps, 150);
  assert.equal(parsedRare.offense.totalDps, 600);
  assert.equal(parsedRare.sockets, 2);
  assert.equal(parsedRare.corrupted, true);

  const payload = buildTrade2SearchPayload(parsedRare, { includeDps: true, includeItemLevel: true });
  assert.equal((payload.query as Record<string, unknown>).type, 'Broad Greatsword');
});

test('session-engine parses real PoE2 1.0 Client.txt zones, whispers, deaths, and level-ups', () => {
  const sampleLog = [
    '2026/12/17 16:00:00 93417515 775ae813 [INFO Client 9056] [SCENE] Set Source [Jungle Clearing Hideout]',
    '2026/12/17 16:01:00 93421406 2caa05ff [DEBUG Client 9056] Generating level 79 area "MapSinterRift" with seed 2027943069',
    '2026/12/17 16:01:00 93421953 775ae813 [INFO Client 9056] [SCENE] Set Source [Sinter Rift]',
    '2026/12/17 16:01:03 93424187 4cba6a99 [INFO Client 9056] [LOADING SCREEN] (Sinter Rift) Duration = 3.64 seconds',
    '2026/12/17 16:02:10 93433796 3ef23181 [INFO Client 9056] @From BuyerPlayer: Hi, I would like to buy your Waxed Jacket listed for 3 divine in Conquerors of Wraeclast',
    '2026/12/17 16:03:00 93440000 3ef23181 [INFO Client 9056] : EGOsHIX (Master at Arms) is now level 88',
    '2026/12/17 16:04:00 93450000 3ef23181 [INFO Client 9056] : EGOsHIX has been slain.',
    '2026/12/17 16:05:00 93460000 775ae813 [INFO Client 9056] [SCENE] Set Source [Jungle Clearing Hideout]',
  ].join('\n');

  const summary = parseClientLogLines(sampleLog, new Date('2026-12-17T16:05:30').getTime());
  assert.equal(summary.currentZone, 'Jungle Clearing Hideout');
  assert.equal(summary.totalMapsRun, 1);
  assert.equal(summary.avgMapDurationSec, 240);
  assert.equal(summary.deathsCount, 1);
  assert.equal(summary.levelUpsCount, 1);
  assert.equal(summary.whispers.length, 1);
  assert.equal(summary.whispers[0]?.isTrade, true);
  assert.equal(summary.whispers[0]?.tradeItem, 'Waxed Jacket');
  assert.equal(summary.whispers[0]?.tradePrice, '3 divine');
  assert.equal(buildTradeWhisperReplies('BuyerPlayer')[0]?.command, '/invite BuyerPlayer');
  assert.equal(summary.recentZones[1]?.areaLevel, 79);
  assert.equal(summary.recentZones[1]?.loadTimeSec, 3.64);
});

test('price-check v2.1 matches Trade2 stats, synthesizes pseudo ele res, projects Q20, and detects fixers', () => {
  const frRare = [
    "Classe d'objet: Armures de torse",
    'Rareté: Rare',
    'Égide du Destin',
    'Waxed Jacket',
    '--------',
    'Qualité: +0%',
    "Bouclier d'énergie: 300",
    "Niveau de l'objet: 81",
    '--------',
    '+94 to maximum Life',
    '+38% to Fire Resistance',
    '+34% to Cold Resistance',
    '+40 to Spirit',
  ].join('\n');

  const parsed = parsePoe2ClipboardItem(frRare);
  assert.ok(parsed);
  assert.equal(parsed.rarity, 'Rare');
  assert.equal(parsed.tradeCategory, 'armour.chest');
  assert.equal(parsed.defenses.energyShield, 300);
  assert.equal(parsed.defenses.q20EnergyShield, 360);

  const index = buildTrade2StatIndex([
    { id: 'explicit.stat_3299347043', text: '# to maximum Life', group: 'explicit' },
    { id: 'explicit.stat_3372524247', text: '#% to Fire Resistance', group: 'explicit' },
    { id: 'explicit.stat_4220027924', text: '#% to Cold Resistance', group: 'explicit' },
    { id: 'explicit.stat_3981240776', text: '# to Spirit', group: 'explicit' },
    { id: 'pseudo.pseudo_total_elemental_resistance', text: '+#% total Elemental Resistance', group: 'pseudo' },
  ]);

  const matched = matchItemModsToTrade2Stats(parsed, index);
  const pseudo = matched.find((m) => m.isPseudo);
  assert.ok(pseudo);
  assert.equal(pseudo.statId, 'pseudo.pseudo_total_elemental_resistance');
  assert.equal(pseudo.rollValue, 72);
  assert.equal(pseudo.enabled, true);

  const payload = buildAdvancedTrade2Payload(parsed, {
    listingMode: 'securable',
    useBaseType: true,
    useCategory: true,
    includeItemLevel: true,
    includeSockets: false,
    includeDps: false,
    includeDefenses: true,
    includeSpirit: false,
    corruptedFilter: 'no',
    collapseByAccount: true,
    modFilters: matched,
  });

  const q = payload.query as Record<string, unknown>;
  const filters = q.filters as Record<string, { filters: Record<string, Record<string, unknown>> }>;
  assert.ok(filters.type_filters.filters.ilvl); // Verified PoE2 schema: ilvl under type_filters!
  assert.equal(filters.trade_filters.filters.collapse.option, 'true');

  const analytics = analyzeTrade2Listings(
    [
      { id: '1', amount: 10, currency: 'exalted', account: 'Fixer1', indexedAt: '', itemName: 'X', isInstantBuyout: false },
      { id: '2', amount: 1, currency: 'divine', account: 'Real1', indexedAt: '', itemName: 'X', isInstantBuyout: true },
      { id: '3', amount: 240, currency: 'exalted', account: 'Real2', indexedAt: '', itemName: 'X', isInstantBuyout: true },
      { id: '4', amount: 1.2, currency: 'divine', account: 'Real3', indexedAt: '', itemName: 'X', isInstantBuyout: true },
      { id: '5', amount: 1.5, currency: 'divine', account: 'Real4', indexedAt: '', itemName: 'X', isInstantBuyout: true },
    ],
    { exaltedPerDivine: 230, chaosPerDivine: 23, exaltedPerChaos: 10 }
  );
  assert.ok(analytics);
  assert.equal(analytics.displayCurrency, 'divine');
  assert.equal(analytics.fixerCount, 1);
  assert.ok(analytics.histogram.length >= 3);
});

test('v0.3.0 parses Ctrl+Alt+C advanced tiers, roll perfection, open affixes, waystone hazards, and regex', () => {
  const advRare = [
    'Item Class: Body Armours',
    'Rarity: Rare',
    'Gale Shroud',
    'Waxed Jacket',
    '--------',
    'Item Level: 82',
    '--------',
    '{ Prefix Modifier "Prime" (Tier: 1) — Life }',
    '+108(100-109) to maximum Life',
    '{ Prefix Modifier "Resplendent" (Tier: 2) — Defences, Energy Shield }',
    '+62(55-65) to maximum Energy Shield',
    '{ Suffix Modifier "of the Magma" (Tier: 1) — Elemental, Fire, Resistance }',
    '+44(41-45)% to Fire Resistance',
    '{ Suffix Modifier "of the Tempest" (Tier: 1) — Elemental, Lightning, Resistance }',
    '+43(41-45)% to Lightning Resistance',
    '{ Suffix Modifier "of the Glacier" (Tier: 2) — Elemental, Cold, Resistance }',
    '+39(36-40)% to Cold Resistance',
  ].join('\n');

  const parsed = parsePoe2ClipboardItem(advRare);
  assert.ok(parsed);
  assert.ok(parsed.affixSummary?.hasAdvancedData);
  assert.equal(parsed.affixSummary?.prefixes, 2);
  assert.equal(parsed.affixSummary?.suffixes, 3);
  assert.equal(parsed.affixSummary?.openPrefixes, 1);
  assert.equal(parsed.affixSummary?.openSuffixes, 0);
  assert.equal(parsed.affixSummary?.t1Count, 3);
  assert.equal(parsed.affixSummary?.t2Count, 2);
  assert.equal(parsed.mods[0]?.text, '+108 to maximum Life');
  assert.equal(parsed.mods[0]?.tier, 1);
  assert.equal(parsed.mods[0]?.generation, 'prefix');
  assert.equal(parsed.mods[0]?.rollRange?.perfectionPct, 89);

  // Research links
  const links = buildItemResearchLinks(parsed, 'fr');
  assert.equal(links.poe2dbUrl, 'https://poe2db.tw/fr/Waxed_Jacket');
  assert.equal(links.wikiUrl, 'https://www.poe2wiki.net/wiki/Waxed_Jacket');

  // Waystone Hazard Radar: ES/CI ignores Extra Chaos & Poison, flags Burning Ground + Less Recovery!
  const waystoneClip = [
    'Item Class: Waystones',
    'Rarity: Rare',
    'Blighted Passage',
    'Waystone (Tier 15)',
    '--------',
    'Waystone Tier: 15',
    'Waystone Drop Chance: +260%',
    'Item Rarity: +85%',
    'Monster Pack Size: +32%',
    '--------',
    'Monsters gain 30% of Damage as Extra Chaos Damage',
    'Area has patches of Burning Ground',
    'Players have 40% less Recovery Rate of Life and Energy Shield',
  ].join('\n');
  const wsParsed = parsePoe2ClipboardItem(waystoneClip);
  assert.ok(wsParsed);

  const esEval = evaluateWaystoneItem(wsParsed, 'es_ci');
  assert.equal(esEval.isWaystone, true);
  assert.equal(esEval.verdict, 'rippy');
  assert.equal(esEval.juice.waystoneDropPct, 260);
  assert.equal(esEval.juice.itemRarityPct, 85);
  assert.equal(esEval.fatalHits.some((h) => h.modId === 'burning_ground'), true);
  assert.equal(esEval.fatalHits.some((h) => h.modId === 'extra_chaos'), false);
  assert.equal(esEval.safeNotes.some((h) => h.modId === 'extra_chaos'), true);

  // Waystone & Vendor Regex generation stays clean and <= 250 chars
  const wsRegex = buildWaystoneRegex({
    excludeModIds: ['ele_pen', 'minus_max_res', 'less_recovery', 'burning_ground'],
    minTier: 15,
    minWaystoneDropPct: 200,
    corruptedFilter: 'no',
  });
  assert.equal(wsRegex.exceedsLimit, false);
  assert.ok(wsRegex.regex.includes('"!penetr|aximum res|ecovery|burning g"'));
  assert.ok(wsRegex.regex.includes('"tier: (1[5-6])"'));

  const vendorRegex = buildVendorStashRegex(['ms_20', 'skill_lvl', 'sockets_2'], 'or', true);
  assert.equal(vendorRegex.exceedsLimit, false);
  assert.ok(vendorRegex.regex.includes('"!corrupted"'));

  // Official PoE2 French client tooltip with space / NBSP before colon (" : ")
  const frSpaced = [
    "Classe d'objet\u00A0: Armures de torse",
    'Rareté : Rare',
    'Manteau de Tempête',
    'Waxed Jacket',
    '--------',
    'Qualité : +10%',
    "Bouclier d'énergie : 220",
    "Niveau de l'objet : 82",
    '--------',
    '{ Modificateur de préfixe « Prime » (Palier : 1) — Vie }',
    '+105(100-109) à la Vie maximale',
  ].join('\n');
  const parsedFr = parsePoe2ClipboardItem(frSpaced);
  assert.ok(parsedFr);
  assert.equal(parsedFr.rarity, 'Rare');
  assert.equal(parsedFr.itemLevel, 82);
  assert.equal(parsedFr.quality, 10);
  assert.equal(parsedFr.defenses.energyShield, 220);
  assert.equal(parsedFr.affixSummary?.t1Count, 1);
  assert.equal(parsedFr.affixSummary?.openPrefixes, 2);

  // Dual EN+FR index + fuzzy fallback + Min/Max payload verification
  const dualIdx = buildTrade2StatIndex([
    { id: 'explicit.stat_3299347043', text: '# to maximum Life', group: 'explicit' },
    { id: 'explicit.stat_3299347043', text: '# à la Vie maximale', group: 'explicit' },
    { id: 'explicit.stat_2023107756', text: 'Recover #% of maximum Life on Kill', group: 'explicit' },
  ]);
  const frMatched = matchItemModsToTrade2Stats(parsedFr, dualIdx);
  assert.equal(frMatched[0]?.statId, 'explicit.stat_3299347043');

  const enFuzzy = parsePoe2ClipboardItem(
    ['Item Class: Body Armours', 'Rarity: Rare', 'Test', 'Waxed Jacket', '--------', 'Recover 2% of Life on Kill'].join('\n')
  );
  assert.ok(enFuzzy);
  const fuzzyMatched = matchItemModsToTrade2Stats(enFuzzy, dualIdx);
  assert.equal(fuzzyMatched[0]?.statId, 'explicit.stat_2023107756');

  const mmPayload = buildAdvancedTrade2Payload(enFuzzy, {
    listingMode: 'securable',
    useBaseType: true,
    useCategory: true,
    includeItemLevel: false,
    includeSockets: false,
    includeDps: false,
    includeDefenses: false,
    includeSpirit: false,
    corruptedFilter: 'any',
    collapseByAccount: true,
    modFilters: [{ ...fuzzyMatched[0]!, enabled: true, min: 2, max: 4 }],
  });
  const statsArr = (mmPayload.query as { stats: Array<{ filters: Array<{ value?: { min?: number; max?: number } }> }> }).stats;
  assert.equal(statsArr[0]?.filters[0]?.value?.min, 2);
  assert.equal(statsArr[0]?.filters[0]?.value?.max, 4);

  // Polarity-flipped stats ("14% reduced Movement Speed Penalty..." -> GGG "increased" stat with negated max: -11!)
  const polarityIdx = buildTrade2StatIndex([
    {
      id: 'explicit.stat_2590797182',
      text: '#% increased Movement Speed Penalty from using Skills while moving',
      group: 'explicit',
    },
    {
      id: 'implicit.stat_2590797182',
      text: '#% increased Movement Speed Penalty from using Skills while moving',
      group: 'implicit',
    },
    {
      id: 'explicit.stat_2590797182',
      text: "#% d'Augmentation de Pénalité de Vitesse de déplacement lorsque vous utilisez des Aptitudes pendant le déplacement",
      group: 'explicit',
    },
  ]);

  const crossbowClip = [
    'Item Class: Crossbows',
    'Rarity: Rare',
    'Viper Volley',
    'Bombard Crossbow',
    '--------',
    'Item Level: 79',
    '--------',
    '14% reduced Movement Speed Penalty from using Skills while moving (implicit)',
    '--------',
    '14% reduced Movement Speed Penalty from using Skills while moving',
  ].join('\n');
  const parsedXbow = parsePoe2ClipboardItem(crossbowClip);
  assert.ok(parsedXbow);
  assert.equal(parsedXbow.tradeCategory, 'weapon.crossbow');

  const xbowMods = matchItemModsToTrade2Stats(parsedXbow, polarityIdx);
  assert.equal(xbowMods[0]?.statId, 'implicit.stat_2590797182');
  assert.equal(xbowMods[0]?.negated, true);
  assert.equal(xbowMods[0]?.min, 11);
  assert.equal(xbowMods[1]?.statId, 'explicit.stat_2590797182');
  assert.equal(xbowMods[1]?.negated, true);

  const negPayload = buildAdvancedTrade2Payload(parsedXbow, {
    listingMode: 'any',
    useBaseType: false,
    useCategory: true,
    includeItemLevel: false,
    includeSockets: false,
    includeDps: false,
    includeDefenses: false,
    includeSpirit: false,
    corruptedFilter: 'any',
    collapseByAccount: true,
    modFilters: [
      { ...xbowMods[0]!, enabled: true, min: 12, max: 16 },
      { ...xbowMods[1]!, enabled: true, min: 11, max: undefined },
    ],
  });
  const negStats = (
    negPayload.query as { stats: Array<{ filters: Array<{ id: string; value?: { min?: number; max?: number } }> }> }
  ).stats[0].filters;
  assert.equal(negStats[0]?.id, 'implicit.stat_2590797182');
  assert.equal(negStats[0]?.value?.min, -16);
  assert.equal(negStats[0]?.value?.max, -12);
  assert.equal(negStats[1]?.id, 'explicit.stat_2590797182');
  assert.equal(negStats[1]?.value?.min, undefined);
  assert.equal(negStats[1]?.value?.max, -11);

  // French "de Réduction" <-> "d'Augmentation" polarity flip + negation
  const frXbow = parsePoe2ClipboardItem(
    [
      "Classe d'objet : Arbalètes",
      'Rareté : Rare',
      'Trait',
      'Arbalète',
      '--------',
      '14% de Réduction de Pénalité de Vitesse de déplacement lorsque vous utilisez des Aptitudes pendant le déplacement',
    ].join('\n')
  );
  assert.ok(frXbow);
  const frXbowMods = matchItemModsToTrade2Stats(frXbow, polarityIdx);
  assert.equal(frXbowMods[0]?.statId, 'explicit.stat_2590797182');
  assert.equal(frXbowMods[0]?.negated, true);
});
