import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildItemCraftPlan,
  buildUpgradeAdvice,
  buildWeightedSlotUpgradeQuery,
  compareClipboardItemDeterministic,
  computeItemDecisionVerdict,
  computeSniperGainPerDivine,
  deriveHeuristicBuildWeights,
  enrichPob2Comparison,
  mapTradeCategoryToSlot,
  mergeEffectiveBuildWeights,
  rankBuildStatWeights,
  rateBuildGear,
  rateEquippedItem,
  synthesizePob2ItemTextFromTrade2Listing,
  targetGoodModsForLevel,
  verifyTranslatedItemNumbers,
  type Pob2BuildDetail,
  type Pob2BuildStatWeights,
} from '../build-audit.js';
import {
  cleanPassiveStatText,
  convertPob2DetailToNativeBuild,
  findShortestTreePath,
  parseBuildFileJson,
  sanitizeBuildFilename,
  serializeBuildFile,
  summarizeBuildPassives,
  normalizeBuildPassives,
  validateNativeBuild,
  type CompactSkillTree,
  type CompactTreeNode,
  type NativePoe2Build,
} from '../build-planner.js';
import {
  ALVA_OVERRIDE_BEGIN_MARKER,
  ALVA_OVERRIDE_END_MARKER,
  POB2_BUILD_OVERRIDE_BEGIN_MARKER,
  POB2_BUILD_OVERRIDE_END_MARKER,
  analyzeFilterAgainstAlva,
  generateAlvaOverrideSnippet,
  generateBuildGearFilterSnippet,
  parseLootFilter,
  replaceAlvaOverrideBlock,
  replaceBuildGearOverrideBlock,
  simulateFilterForItem,
} from '../filter-engine.js';
import {
  analyzeTrade2Listings,
  buildAdvancedTrade2Payload,
  buildTrade2StatIndex,
  computeSmartMinRoll,
  computeWeaponDpsFilterPlan,
  extractModRollValue,
  getWeaponArchetype,
  isRedundantLocalWeaponDpsMod,
  matchAlvaPriceCheck,
  matchItemModsToTrade2Stats,
  parsePoe2ClipboardItem,
  scoreModForAutoSelect,
  shouldPreferLocalForStat,
  tradePriceToDivine,
  translateClipboardItemToEnglishForPob2,
} from '../price-check.js';
import {
  buildTradeWhisperReplies,
  classifyZoneKind,
  computeLiveZoneElapsedSec,
  computeSessionProfitSummary,
  convertPriceToDivine,
  diffDumpTabSnapshots,
  formatClockDuration,
  normalizeTradeCurrency,
  parseClientLogLines,
} from '../session-engine.js';
import {
  buildItemResearchLinks,
  buildVendorStashRegex,
  buildWaystoneRegex,
  evaluateWaystoneItem,
} from '../waystone-regex.js';
import {
  META_BUILDS_CATALOG,
  META_BUILD_HUBS,
  buildMetaTemplateFile,
  filterMetaBuilds,
} from '../meta-builds.js';
import {
  buildNewsPlainExcerpt,
  parseNewsInlineSpans,
  parseSteamNewsBlocks,
} from '../news-engine.js';
import { CORE_CURRENCY_IDS } from '../brand.js';
import { resolveCatalogItem } from '../catalog.js';
import { buildAlvaOverview } from '../alva-engine.js';
import { getDictionary } from '../i18n.js';
import { DEFAULT_SETTINGS, type AlvaItemPrice, type AlvaOverviewPayload } from '../types.js';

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

  const payload = buildAdvancedTrade2Payload(parsedRare, {
    listingMode: 'securable',
    useBaseType: true,
    useCategory: Boolean(parsedRare.tradeCategory),
    includeItemLevel: true,
    includeSockets: false,
    includeDps: true,
    includeDefenses: false,
    includeSpirit: false,
    corruptedFilter: 'any',
    collapseByAccount: true,
    modFilters: [],
  });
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

test('v1.1.4 subtle bug sweep: Local vs Global, multi-line stats, decimals, Unidentified, FR pseudo/suffixes, Chaos DPS & Area Level', () => {
  // 1. (Local) vs Global stat selection across Gloves, Quivers, Body Armours & Weapons
  const locGlobIdx = buildTrade2StatIndex([
    { id: 'explicit.stat_210067635', text: '#% increased Attack Speed (Local)', group: 'explicit' },
    { id: 'explicit.stat_681332047', text: '#% increased Attack Speed', group: 'explicit' },
    { id: 'explicit.stat_691932474', text: '# to Accuracy Rating (Local)', group: 'explicit' },
    { id: 'explicit.stat_803737631', text: '# to Accuracy Rating', group: 'explicit' },
    { id: 'explicit.stat_4052037485', text: '# to maximum Energy Shield (Local)', group: 'explicit' },
    { id: 'explicit.stat_3489782002', text: '# to maximum Energy Shield', group: 'explicit' },
    { id: 'explicit.stat_842299438', text: "Bolts fired by Crossbow Attacks have #% chance to not\nexpend Ammunition if you've Reloaded Recently", group: 'explicit' },
    { id: 'implicit.stat_4041853756', text: 'Adds Irradiated to a Map \n# use remaining', group: 'implicit' },
    { id: 'rune.stat_3909696841', text: 'Bonded: #% chance when collecting an Elemental Infusion to gain an\nadditional Elemental Infusion of the same type', group: 'rune' },
    { id: 'explicit.stat_4231559485', text: '-# second to base Energy Shield Recharge delay', group: 'explicit' },
    { id: 'explicit.stat_518292764', text: '#% to Critical Hit Chance', group: 'explicit' },
    { id: 'skill.summon_skeleton_warrior', text: 'Grants Skill: Level # Skeletal Warrior Minion', group: 'skill' },
    { id: 'sanctum.stat_12345', text: '#% increased Resolve', group: 'sanctum' },
    { id: 'explicit.stat_12345', text: '#% increased Resolve', group: 'explicit' },
    { id: 'pseudo.pseudo_total_elemental_resistance', text: '+#% aux Résistances élémentaires au total', group: 'pseudo' },
    { id: 'explicit.stat_3372524247', text: '#% à la Résistance au Feu', group: 'explicit' },
    { id: 'explicit.stat_4220027924', text: '#% à la Résistance au Froid', group: 'explicit' },
  ]);

  assert.equal(shouldPreferLocalForStat('weapon.crossbow', '#% increased attack speed'), true);
  assert.equal(shouldPreferLocalForStat('armour.gloves', '#% increased attack speed'), false);
  assert.equal(shouldPreferLocalForStat('armour.quiver', '#% increased attack speed'), false);
  assert.equal(shouldPreferLocalForStat('armour.quiver', '# to maximum energy shield'), false);
  assert.equal(shouldPreferLocalForStat('armour.chest', '# to maximum energy shield'), true);
  assert.equal(shouldPreferLocalForStat('weapon.crossbow', '# to maximum energy shield'), false);

  const gloves = parsePoe2ClipboardItem(
    [
      'Item Class: Gloves',
      'Rarity: Rare',
      'Fury Grip',
      'Suede Bracers',
      '--------',
      '12% increased Attack Speed',
      '+140 to Accuracy Rating',
      '+42 to maximum Energy Shield',
    ].join('\n')
  );
  assert.ok(gloves);
  const gloveMods = matchItemModsToTrade2Stats(gloves, locGlobIdx);
  assert.equal(gloveMods[0]?.statId, 'explicit.stat_681332047'); // GLOBAL Attack Speed on Gloves!
  assert.equal(gloveMods[1]?.statId, 'explicit.stat_803737631'); // GLOBAL Accuracy on Gloves!
  assert.equal(gloveMods[2]?.statId, 'explicit.stat_4052037485'); // LOCAL ES on Gloves!

  const quiver = parsePoe2ClipboardItem(
    [
      'Item Class: Quivers',
      'Rarity: Rare',
      'Viper Barb',
      'Volant Quiver',
      '--------',
      '10% increased Attack Speed',
      '+35 to maximum Energy Shield',
    ].join('\n')
  );
  assert.ok(quiver);
  const quiverMods = matchItemModsToTrade2Stats(quiver, locGlobIdx);
  assert.equal(quiverMods[0]?.statId, 'explicit.stat_681332047'); // GLOBAL Attack Speed on Quiver!
  assert.equal(quiverMods[1]?.statId, 'explicit.stat_3489782002'); // GLOBAL ES on Quiver!

  // 2. Multi-line PoE2 stats (2-line Crossbow explicit, 2-line Bonded Rune, 2-line Tablet implicit) + Chaos DPS + -# stat
  const multiXbow = parsePoe2ClipboardItem(
    [
      'Item Class: Crossbows',
      'Rarity: Rare',
      'Chaos Bolt',
      'Bombard Crossbow',
      '--------',
      'Physical Damage: 100-200',
      'Chaos Damage: 50-150',
      'Attacks per Second: 1.50',
      '--------',
      'Bonded: 20% chance when collecting an Elemental Infusion to gain an',
      'additional Elemental Infusion of the same type (rune)',
      '--------',
      '15% increased Attack Speed',
      '+4.67% to Critical Hit Chance',
      '-0.5 second to base Energy Shield Recharge delay',
      'Bolts fired by Crossbow Attacks have 25% chance to not',
      "expend Ammunition if you've Reloaded Recently",
    ].join('\n')
  );
  assert.ok(multiXbow);
  assert.equal(multiXbow.clientLocale, 'en');
  assert.equal(multiXbow.offense.totalDps, 375); // (150 phys + 100 chaos) * 1.5 = 375!
  const multiMods = matchItemModsToTrade2Stats(multiXbow, locGlobIdx);
  assert.equal(multiMods[0]?.statId, 'rune.stat_3909696841'); // 2-line Bonded Rune merged!
  assert.equal(multiMods[0]?.kind, 'rune');
  assert.equal(multiMods[1]?.statId, 'explicit.stat_210067635'); // LOCAL Attack Speed on Weapon!
  assert.equal(multiMods[2]?.statId, 'explicit.stat_518292764'); // +4.67% Crit -> floored decimal min = 3.96!
  assert.equal(multiMods[2]?.min, 3.96);
  assert.equal(multiMods[3]?.statId, 'explicit.stat_4231559485'); // -# second matched!
  assert.equal(multiMods[4]?.statId, 'explicit.stat_842299438'); // 2-line Crossbow mod merged!
  assert.equal(multiMods[4]?.rollValue, 25);

  const tablet = parsePoe2ClipboardItem(
    [
      'Item Class: Tablets',
      'Rarity: Magic',
      'Precursor Tablet',
      '--------',
      'Adds Irradiated to a Map',
      '1 use remaining (implicit)',
    ].join('\n')
  );
  assert.ok(tablet);
  const tabletMods = matchItemModsToTrade2Stats(tablet, locGlobIdx);
  assert.equal(tabletMods[0]?.statId, 'implicit.stat_4041853756');
  assert.equal(tabletMods[0]?.kind, 'implicit');

  // 3. Decimal rolls via computeSmartMinRoll never round UP above roll value!
  assert.equal(computeSmartMinRoll(3), 3); // small integer exact
  assert.equal(computeSmartMinRoll(4.67), 3.96); // decimal floors down cleanly without ever rounding UP
  assert.equal(computeSmartMinRoll(0.8), 0.68); // <1 decimal NEVER rounds up to 1!
  assert.ok((computeSmartMinRoll(0.005) ?? 1) <= 0.005); // tiny decimal NEVER exceeds roll!
  assert.equal(computeSmartMinRoll(100), 85);
  assert.equal(computeSmartMinRoll(-18), undefined);

  // 4. Unidentified Unique & Mirrored items + Djinn Barya Area Level + Grants Skill after Spirit
  const unidUnique = parsePoe2ClipboardItem(
    ['Item Class: Belts', 'Rarity: Unique', 'Heavy Belt', '--------', 'Item Level: 80', '--------', 'Unidentified'].join(
      '\n'
    )
  );
  assert.ok(unidUnique);
  assert.equal(unidUnique.unidentified, true);
  const unidPayload = buildAdvancedTrade2Payload(unidUnique, {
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
    modFilters: [],
  });
  const unidQ = unidPayload.query as Record<string, unknown>;
  assert.equal(unidQ.name, undefined); // MUST NOT send query.name = "Heavy Belt"!
  assert.equal(unidQ.type, 'Heavy Belt');
  const unidMisc = (unidQ.filters as Record<string, { filters: Record<string, { option: string }> }>).misc_filters
    .filters;
  assert.equal(unidMisc.identified.option, 'false');

  const barya = parsePoe2ClipboardItem(
    ['Item Class: Trial Coins', 'Rarity: Normal', 'Djinn Barya', '--------', 'Area Level: 80', '--------', 'Mirrored'].join(
      '\n'
    )
  );
  assert.ok(barya);
  assert.equal(barya.tradeCategory, 'map.barya');
  assert.equal(barya.areaLevel, 80);
  assert.equal(barya.mirrored, true);
  const baryaPayload = buildAdvancedTrade2Payload(barya, {
    listingMode: 'any',
    useBaseType: true,
    useCategory: true,
    includeItemLevel: false,
    includeSockets: false,
    includeDps: false,
    includeDefenses: false,
    includeSpirit: false,
    corruptedFilter: 'any',
    collapseByAccount: false,
    modFilters: [],
  });
  const baryaMisc = (
    (baryaPayload.query as Record<string, unknown>).filters as Record<
      string,
      { filters: Record<string, Record<string, unknown>> }
    >
  ).misc_filters.filters;
  assert.equal(baryaMisc.area_level.min, 80);
  assert.equal(baryaMisc.mirrored.option, 'true');

  // Grants Skill kept after Spirit metadata + Sanctum Relic prefers sanctum group
  const sceptre = parsePoe2ClipboardItem(
    [
      'Item Class: Sceptres',
      'Rarity: Rare',
      'Soul Branch',
      'Rattling Sceptre',
      '--------',
      'Spirit: 100',
      'Grants Skill: Level 18 Skeletal Warrior Minion',
    ].join('\n')
  );
  assert.ok(sceptre);
  const sceptreMods = matchItemModsToTrade2Stats(sceptre, locGlobIdx);
  assert.equal(sceptreMods[0]?.statId, 'skill.summon_skeleton_warrior');
  assert.equal(sceptreMods[0]?.rollValue, 18);

  const relic = parsePoe2ClipboardItem(
    ['Item Class: Relics', 'Rarity: Magic', 'Urn Relic', '--------', '15% increased Resolve'].join('\n')
  );
  assert.ok(relic);
  assert.equal(relic.tradeCategory, 'sanctum.relic');
  assert.equal(matchItemModsToTrade2Stats(relic, locGlobIdx)[0]?.statId, 'sanctum.stat_12345');

  // 5. French PoE2 client: clientLocale='fr', (implicite)/(fracturée) stripping, FR Pseudo Res, FR Ajoute de # à #
  assert.equal(extractModRollValue('Ajoute de 14 à 26 Dégâts de Feu aux Attaques'), 20);
  assert.equal(extractModRollValue('Adds 1.5 to 3.5 Physical Damage'), 2.5);

  const frFull = parsePoe2ClipboardItem(
    [
      "\uFEFFClasse d'objet : Armures de torse",
      'Rareté : Rare',
      'Carapace Astrale',
      'Tunique en cuir',
      '--------',
      '+35% à la Résistance au Feu (implicite)',
      '--------',
      '+42% à la Résistance au Froid (fracturée)',
    ].join('\n')
  );
  assert.ok(frFull);
  assert.equal(frFull.clientLocale, 'fr');
  assert.equal(frFull.mods[0]?.kind, 'implicit');
  assert.equal(frFull.mods[1]?.kind, 'fractured');
  const frFullMods = matchItemModsToTrade2Stats(frFull, locGlobIdx);
  const frPseudo = frFullMods.find((m) => m.isPseudo);
  assert.ok(frPseudo);
  assert.equal(frPseudo.statId, 'pseudo.pseudo_total_elemental_resistance');
  assert.equal(frPseudo.rollValue, 77);
});

test('v1.1.6 full-app bug hunt regressions: FR polarity, Minion Res, Magic/Superior baseType, Waystones, FR Client.txt, Filter Continue/None, BuildPlanner BFS, Alva 24h/7d', () => {
  // 1. Price check: French masculine singular "augmenté" polarity flip + Minion res excluded from player Pseudo Res
  const idx = buildTrade2StatIndex([
    { id: 'explicit.stat_fr_red', text: 'Temps de recharge réduit de #%', group: 'explicit' },
    { id: 'explicit.stat_minion_res', text: 'Minions have +#% to all Elemental Resistances', group: 'explicit' },
    { id: 'explicit.stat_fire_res', text: '+#% to Fire Resistance', group: 'explicit' },
    { id: 'pseudo.pseudo_total_elemental_resistance', text: '+#% total Elemental Resistance', group: 'pseudo' },
  ]);

  const frAug = parsePoe2ClipboardItem(
    [
      "Classe d'objet : Baguettes",
      'Rareté : Rare',
      'Sceptre',
      'Baguette',
      '--------',
      "Score d’évasion : 120",
      'Block Chance: 25%',
      '--------',
      'Temps de recharge augmenté de 12%',
    ].join('\n')
  );
  assert.ok(frAug);
  assert.equal(frAug.defenses.evasion, 120);
  assert.equal(frAug.defenses.block, 25);
  const frAugMods = matchItemModsToTrade2Stats(frAug, idx);
  assert.equal(frAugMods[0]?.statId, 'explicit.stat_fr_red');
  assert.equal(frAugMods[0]?.negated, true);

  // Minion All Elemental Resistance MUST NOT inflate player Pseudo Total Ele Res
  const minionSceptre = parsePoe2ClipboardItem(
    [
      'Item Class: Sceptres',
      'Rarity: Rare',
      'Bone Call',
      'Rattling Sceptre',
      '--------',
      'Minions have +28% to all Elemental Resistances',
      '+20% to Fire Resistance',
    ].join('\n')
  );
  assert.ok(minionSceptre);
  const minionMods = matchItemModsToTrade2Stats(minionSceptre, idx);
  assert.equal(minionMods.some((m) => m.isPseudo), false);

  // Superior Normal baseType stripped & Magic identified item omits query.type when category is enabled
  const supNorm = parsePoe2ClipboardItem(
    ['Item Class: Crossbows', 'Rarity: Normal', 'Superior Heavy Crossbow', '--------', 'Quality: +14%'].join('\n')
  );
  assert.ok(supNorm);
  assert.equal(supNorm.baseType, 'Heavy Crossbow');

  const magicXbow = parsePoe2ClipboardItem(
    ['Item Class: Crossbows', 'Rarity: Magic', 'Sparking Heavy Crossbow of the Fox', '--------', '+10% to Fire Resistance'].join(
      '\n'
    )
  );
  assert.ok(magicXbow);
  const magicPayload = buildAdvancedTrade2Payload(magicXbow, {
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
    modFilters: [],
  });
  assert.equal((magicPayload.query as Record<string, unknown>).type, undefined);

  // Unnamed 2-line hybrid prefix under single { Prefix Modifier (Tier: 1) } counts as 1 prefix and 1x T1
  const hybridItem = parsePoe2ClipboardItem(
    [
      'Item Class: Body Armours',
      'Rarity: Rare',
      'Soul Shell',
      'Waxed Jacket',
      '--------',
      '{ Prefix Modifier (Tier: 1) — Defence, Life }',
      '+40(35-45) to maximum Life',
      '+30(25-35) to Armour',
    ].join('\n')
  );
  assert.ok(hybridItem?.affixSummary);
  assert.equal(hybridItem.affixSummary.prefixes, 1);
  assert.equal(hybridItem.affixSummary.t1Count, 1);

  // 2. Waystone regex: Tier 16 exact match, >= 950 / >= 1000 patterns, header exclusion from hazard scan, FR Rare Monsters
  const wsT16 = buildWaystoneRegex({
    excludeModIds: [],
    minTier: 16,
    minWaystoneDropPct: 950,
    minRarityPct: 1000,
    corruptedFilter: 'any',
  });
  assert.ok(wsT16.regex.includes('"tier: 16"'));
  const wsDropPart = wsT16.parts.find((p) => p.includes('drop chance'));
  const rarityPart = wsT16.parts.find((p) => p.includes('item rarity'));
  assert.ok(wsDropPart);
  assert.ok(rarityPart);
  const wsDropRe = new RegExp(wsDropPart.replace(/^"|"$/g, ''), 'i');
  const rarityRe = new RegExp(rarityPart.replace(/^"|"$/g, ''), 'i');
  assert.equal(wsDropRe.test('waystone drop chance: +950%'), true);
  assert.equal(wsDropRe.test('waystone drop chance: +949%'), false);
  assert.equal(rarityRe.test('item rarity: +1050%'), true);
  assert.equal(rarityRe.test('item rarity: +999%'), false);

  const wsHeaderClip = parsePoe2ClipboardItem(
    [
      'Item Class: Waystones',
      'Rarity: Rare',
      'Temporal Chains',
      'Waystone (Tier 15)',
      '--------',
      'Waystone Tier: 15',
      'Monstres rares : +60%',
      '--------',
      'Area contains 2 additional Breaches',
    ].join('\n')
  );
  assert.ok(wsHeaderClip);
  const wsHazardHeader = evaluateWaystoneItem(wsHeaderClip, 'balanced', ['temp_chains']);
  assert.equal(wsHazardHeader.fatalHits.length, 0);
  assert.equal(wsHazardHeader.juice.rareMonstersPct, 60);

  // 3. French Client.txt whisper, death, level-up & Repaire town detection
  const frLog = [
    '2026/12/17 19:00:00 10000 1a2b [INFO Client 1] [SCENE] Set Source [Repaire de la Côte]',
    '2026/12/17 19:01:00 10001 1a2c [INFO Client 1] [SCENE] Set Source [Plaine de sang]',
    '2026/12/17 19:02:00 10002 1a2d [INFO Client 1] @De Acheteur#1234: Bonjour, je voudrais acheter votre Divine Orb affiché pour 200 exalted dans Conquerors of Wraeclast.',
    '2026/12/17 19:03:00 10003 1a2e [INFO Client 1] : Egoshix (Titan) a atteint le niveau 92 !',
    '2026/12/17 19:04:00 10004 1a2f [INFO Client 1] : Egoshix a été tué.',
  ].join('\n');
  const frSummary = parseClientLogLines(frLog);
  assert.equal(frSummary.whispers.length, 1);
  assert.equal(frSummary.whispers[0].direction, 'in');
  assert.equal(frSummary.whispers[0].isTrade, true);
  assert.equal(frSummary.deathsCount, 1);
  assert.equal(frSummary.levelUpsCount, 1);
  const repaireZone = frSummary.recentZones.find((z) => z.zoneName === 'Repaire de la Côte');
  const mapZone = frSummary.recentZones.find((z) => z.zoneName === 'Plaine de sang');
  assert.equal(repaireZone?.isHideoutOrTown, true);
  assert.equal(mapZone?.isHideoutOrTown, false);

  // 4. Filter engine: PlayEffect None valid, CustomAlertSound "None" ignored, backslash sound match, Continue merging, StackSize>1 skipped
  const filterSrc = [
    'Show',
    '    BaseType == "Divine Orb"',
    '    StackSize >= 5',
    '    PlayEffect Red',
    'Show',
    '    BaseType == "Divine Orb"',
    '    PlayEffect Red',
    '    CustomAlertSound "sounds\\chime.mp3" 300',
    '    Continue',
    'Show',
    '    BaseType == "Divine Orb"',
    '    PlayEffect None',
    '    CustomAlertSound "None"',
  ].join('\n');
  const parsedFilter = parseLootFilter(filterSrc, ['sounds/chime.mp3']);
  assert.equal(parsedFilter.diagnostics.length, 0);
  const auditRows = analyzeFilterAgainstAlva(parsedFilter, [
    {
      itemId: CORE_CURRENCY_IDS.divine,
      name: 'Divine Orb',
      nameFr: 'Orbe divin',
      category: 'Currency',
      priceInDivine: 1,
      priceInExalted: 200,
      priceInChaos: 25,
      volume24hDivine: 5000,
      volume1hDivine: 500,
      volumeUnits24h: 5000,
      stockHigh: 300,
      stockLow: 100,
      change24hPct: 0,
      change7dPct: null,
      pairCount: 20,
      sparkline: [1],
    },
  ]);
  // StackSize>=5 block skipped; Continue block had PlayEffect Red which subsequent PlayEffect None cleared -> shown with no sound/beam!
  assert.equal(auditRows[0]?.status, 'shown');
  assert.equal(auditRows[0]?.hasSoundOrBeam, false);

  // 5. BuildPlanner: traversal sanitization, BuildSupportObject preservation, classStart BFS block
  const safeBuildFn = sanitizeBuildFilename('...evil..build...');
  assert.equal(safeBuildFn.includes('..'), false);
  assert.equal(safeBuildFn.startsWith('.'), false);
  assert.equal(safeBuildFn.endsWith('.build'), true);
  const parsedSupportBuild = parseBuildFileJson(
    JSON.stringify({
      name: 'Support Meta Test',
      skills: [{ id: 'Spark', support_skills: [{ id: 'Arcane Surge', level_interval: [1, 20], additional_text: 'Act 1' }] }],
    })
  );
  assert.ok(parsedSupportBuild.build);
  const firstSkill = parsedSupportBuild.build.skills?.[0];
  assert.ok(firstSkill && typeof firstSkill === 'object');
  const supp = firstSkill.support_skills?.[0];
  assert.equal(typeof supp, 'object');
  assert.deepEqual((supp as { level_interval?: number[] }).level_interval, [1, 20]);

  const bfsNodes: CompactTreeNode[] = [
    { skill: '1', id: 'start_a', name: 'Start A', kind: 'normal', x: 0, y: 0, stats: [], out: ['2', '3'] },
    { skill: '2', id: 'other_class', name: 'Other Class', kind: 'classStart', x: 1, y: 0, stats: [], out: ['4'] },
    { skill: '3', id: 'bridge_1', name: 'Bridge 1', kind: 'normal', x: 0, y: 1, stats: [], out: ['5'] },
    { skill: '5', id: 'bridge_2', name: 'Bridge 2', kind: 'normal', x: 1, y: 1, stats: [], out: ['4'] },
    { skill: '4', id: 'target_node', name: 'Target', kind: 'notable', x: 2, y: 0, stats: [], out: [] },
  ];
  const path = findShortestTreePath(bfsNodes, new Set(['1']), '4');
  assert.deepEqual(path, ['1', '3', '5', '4']);

  // 6. Catalog prototype key safety + Alva 24h strict window & 7d >= 48h requirement
  assert.equal(resolveCatalogItem('toString').id, 'toString');
  const batches25 = Array.from({ length: 25 }, (_, i) => ({
    hourTs: 1797400000 + i * 3600,
    markets: [
      {
        league: 'Conquerors of Wraeclast',
        market_id: `${CORE_CURRENCY_IDS.divine}|${CORE_CURRENCY_IDS.exalted}`,
        market_pair: [CORE_CURRENCY_IDS.divine, CORE_CURRENCY_IDS.exalted] as [string, string],
        volume_traded: { [CORE_CURRENCY_IDS.divine]: 10, [CORE_CURRENCY_IDS.exalted]: 2000 },
        lowest_stock: { [CORE_CURRENCY_IDS.divine]: 20, [CORE_CURRENCY_IDS.exalted]: 4000 },
        highest_stock: { [CORE_CURRENCY_IDS.divine]: 40, [CORE_CURRENCY_IDS.exalted]: 8000 },
        lowest_ratio: { [CORE_CURRENCY_IDS.divine]: 1, [CORE_CURRENCY_IDS.exalted]: 195 },
        highest_ratio: { [CORE_CURRENCY_IDS.divine]: 1, [CORE_CURRENCY_IDS.exalted]: 205 },
      },
    ],
  }));
  const ov25 = buildAlvaOverview('Conquerors of Wraeclast', batches25, 'direct');
  const div25 = ov25.items.find((it) => it.itemId === CORE_CURRENCY_IDS.divine);
  assert.ok(div25);
  assert.equal(div25.volume24hDivine, 240); // Strictly 24 hours * 10 div = 240 (NOT 250!)
  assert.equal(div25.change7dPct, null); // Only 25h of data (<48h) -> must NOT emit misleading 7d %!
});

test('session-engine v2 handles real PoE2 1.0 seeds/portals, AFK subtraction, PID splits, Uber Bosses, and live chrono', () => {
  const realStyleLog = [
    // Session 1 (PID 9056) — yesterday: 1 Uber Boss + 1 T16 Academy with 2 portals + 10m AFK + 1 death
    '2026/12/17 19:00:00 100 2caa05ff [DEBUG Client 9056] Generating level 65 area "HideoutBlankJungle" with seed 1',
    '2026/12/17 19:00:01 101 775ae813 [INFO Client 9056] [SCENE] Set Source [Jungle Clearing Hideout]',
    '2026/12/17 19:00:30 130 775ae813 [INFO Client 9056] [SCENE] Set Source [Atlas]',
    '2026/12/17 19:00:40 140 775ae813 [INFO Client 9056] [SCENE] Set Source [(null)]',
    '2026/12/17 19:00:40 140 775ae813 [INFO Client 9056] [SCENE] Set Source [Jungle Clearing Hideout]',
    '2026/12/17 19:01:00 160 2caa05ff [DEBUG Client 9056] Generating level 80 area "MapAcademy" with seed 3924886919',
    '2026/12/17 19:01:01 161 775ae813 [INFO Client 9056] [SCENE] Set Source [Academy]',
    '2026/12/17 19:03:00 280 3ef23181 [INFO Client 9056] : AFK mode is now ON. Autoreply "This player is AFK."',
    '2026/12/17 19:13:00 880 3ef23181 [INFO Client 9056] : AFK mode is now OFF.',
    '2026/12/17 19:15:00 1000 3ef23181 [INFO Client 9056] : EGOsHIX has been slain.',
    '2026/12/17 19:16:00 1060 2caa05ff [DEBUG Client 9056] Generating level 65 area "HideoutBlankJungle" with seed 1',
    '2026/12/17 19:16:01 1061 775ae813 [INFO Client 9056] [SCENE] Set Source [Jungle Clearing Hideout]',
    // Re-enter EXACT same MapAcademy instance via Portal #2 (same seed 3924886919) for 120s
    '2026/12/17 19:17:00 1120 2caa05ff [DEBUG Client 9056] Generating level 80 area "MapAcademy" with seed 3924886919',
    '2026/12/17 19:17:01 1121 775ae813 [INFO Client 9056] [SCENE] Set Source [Academy]',
    '2026/12/17 19:19:00 1240 2caa05ff [DEBUG Client 9056] Generating level 65 area "HideoutBlankJungle" with seed 1',
    '2026/12/17 19:19:01 1241 775ae813 [INFO Client 9056] [SCENE] Set Source [Jungle Clearing Hideout]',
    // Session 2 (PID 23512) — today after game restart: 1 Uber Boss + currently active inside Frozen Falls T15
    '2026/12/18 16:31:38 500 775ae813 [INFO Client 23512] [SCENE] Set Source [(unknown)]',
    '2026/12/18 16:37:36 900 2caa05ff [DEBUG Client 23512] Generating level 65 area "HideoutBlankJungle" with seed 1',
    '2026/12/18 16:37:37 901 775ae813 [INFO Client 23512] [SCENE] Set Source [Jungle Clearing Hideout]',
    '2026/12/18 16:38:00 924 2caa05ff [DEBUG Client 23512] Generating level 79 area "MapUberBoss_Delirium" with seed 3970059997',
    '2026/12/18 16:40:00 1044 2caa05ff [DEBUG Client 23512] Generating level 65 area "HideoutBlankJungle" with seed 1',
    '2026/12/18 16:40:01 1045 775ae813 [INFO Client 23512] [SCENE] Set Source [Jungle Clearing Hideout]',
    '2026/12/18 16:41:00 1104 2caa05ff [DEBUG Client 23512] Generating level 79 area "MapFrozenFalls" with seed 2795429318',
    '2026/12/18 16:41:01 1105 775ae813 [INFO Client 23512] [SCENE] Set Source [Frozen Falls]',
    '2026/12/18 16:42:00 1164 3ef23181 [INFO Client 23512] : EGOsHIX (Master at Arms) is now level 89',
  ].join('\n');

  const nowMs = new Date('2026-12-18T16:44:05').getTime();

  // Scope 'all': sees BOTH sessions without overnight 21h inflation!
  const allSum = parseClientLogLines(realStyleLog, { nowMs, scope: 'all' });
  assert.equal(allSum.sessionCountInLog, 2);
  assert.equal(allSum.totalMapsRun, 2); // Academy (deduped 2 portals!) + Uber Boss Delirium; Frozen Falls is still active
  assert.equal(allSum.bossesRun, 1);
  assert.equal(allSum.currentZone, 'Frozen Falls');
  assert.equal(allSum.currentZoneWaystoneTier, 15);
  assert.equal(allSum.currentZoneKind, 'map');
  assert.equal(allSum.characterName, 'EGOsHIX');
  assert.equal(allSum.characterAscendancy, 'Master at Arms');
  assert.equal(allSum.characterLevel, 89);

  const academyRun = allSum.mapRuns.find((r) => r.zoneName === 'Academy');
  assert.ok(academyRun);
  assert.equal(academyRun.portals, 2);
  assert.equal(academyRun.waystoneTier, 16);
  assert.equal(academyRun.deaths, 1);
  assert.equal(academyRun.afkSec, 600);
  // Visit 1 = 15m (900s) - 10m AFK (600s) = 300s; Visit 2 = 2m (120s) -> Total active = 420s!
  assert.equal(academyRun.activeDurationSec, 420);

  const bossRun = allSum.mapRuns.find((r) => r.areaId === 'MapUberBoss_Delirium');
  assert.ok(bossRun);
  assert.equal(bossRun.kind, 'boss');
  assert.equal(bossRun.zoneName, 'Uber Boss: Delirium');
  assert.equal(bossRun.activeDurationSec, 120);

  // Scope 'current': isolates today's PID 23512 launch cleanly!
  const curSum = parseClientLogLines(realStyleLog, { nowMs, scope: 'current' });
  assert.equal(curSum.totalMapsRun, 1); // Only Uber Boss Delirium completed today; Frozen Falls active
  assert.equal(curSum.deathsCount, 0);
  assert.equal(curSum.activeMapRun?.zoneName, 'Frozen Falls');
  assert.equal(computeLiveZoneElapsedSec(curSum, nowMs), 185);
  assert.equal(formatClockDuration(185), '03:05');
  assert.equal(formatClockDuration(3665), '1:01:05');

  // Manual reset timestamp filters out earlier runs while keeping live ongoing zone
  const resetSum = parseClientLogLines(realStyleLog, {
    nowMs,
    scope: 'current',
    sessionResetAtIso: new Date('2026-12-18T16:40:30').toISOString(),
  });
  assert.equal(resetSum.totalMapsRun, 0);
  assert.equal(resetSum.currentZone, 'Frozen Falls');
});

test('meta-builds catalog has unique IDs, verified HTTPS hosts, clean filters, and valid .build templates', () => {
  const allowedHosts = new Set(['maxroll.gg', 'mobalytics.gg', 'www.poe-vault.com', 'poe-vault.com', 'poe.ninja']);
  const ids = new Set<string>();
  for (const b of META_BUILDS_CATALOG) {
    assert.ok(!ids.has(b.id), `Duplicate build id: ${b.id}`);
    ids.add(b.id);
    const u = new URL(b.guideUrl);
    assert.equal(u.protocol, 'https:');
    assert.ok(allowedHosts.has(u.hostname), `Unexpected host: ${u.hostname}`);
    assert.ok(b.author.trim().length > 0);
    assert.equal(b.patch, '1.0');
  }
  for (const h of META_BUILD_HUBS) {
    const u = new URL(h.url);
    assert.equal(u.protocol, 'https:');
    assert.ok(allowedHosts.has(u.hostname));
  }

  const sTier = filterMetaBuilds(META_BUILDS_CATALOG, { tier: 'S' });
  assert.ok(sTier.length >= 4);
  const shadow = filterMetaBuilds(META_BUILDS_CATALOG, { baseClass: 'Shadow', query: 'goratha' });
  assert.equal(shadow.length, 1);
  assert.equal(shadow[0]?.ascendancy, 'Infiltrator');

  const stub = buildMetaTemplateFile(shadow[0]!);
  assert.equal(stub.author, 'goratha');
  assert.equal(stub.ascendancy, 'Infiltrator');
  assert.equal(stub.link, shadow[0]!.guideUrl);
  assert.ok(stub.skills && stub.skills.length >= 2);
});

test('news-engine parses BBCode safely without raw HTML', () => {
  const sample =
    '[h1][b]Conquerors Balance[/b][/h1]' +
    '[p]Gold costs are [b]halved[/b] — see [url=https://www.pathofexile.com/forum]Forum[/url] and [url=javascript:alert(1)]Bad[/url].[/p]' +
    '[list][*][p]Veteran units +50% power[/p][/*][*][p]Elite units +100% power[/p][/*][/list]';

  const blocks = parseSteamNewsBlocks(sample);
  assert.equal(blocks[0]?.kind, 'heading');
  assert.equal(blocks[1]?.kind, 'paragraph');
  if (blocks[1]?.kind === 'paragraph') {
    assert.ok(blocks[1].spans.some((s) => s.kind === 'link' && s.url === 'https://www.pathofexile.com/forum'));
    assert.ok(!blocks[1].spans.some((s) => s.kind === 'link' && s.url.includes('javascript')));
    assert.ok(blocks[1].spans.map((s) => s.text).join('').includes('halved — see Forum'));
  }
  assert.equal(blocks[2]?.kind, 'list');
  if (blocks[2]?.kind === 'list') {
    assert.equal(blocks[2].items.length, 2);
  }
  const excerpt = buildNewsPlainExcerpt(sample, 80);
  assert.ok(excerpt.includes('Gold costs are halved'));
});

test('v1.2.1 competitor-parity weapon auto-check: archetypes, Q20 DPS split, ranked scoring, fractured, FR, and traps', () => {
  // 1. Weapon archetype classification
  assert.equal(getWeaponArchetype('weapon.wand'), 'caster');
  assert.equal(getWeaponArchetype('weapon.staff'), 'caster');
  assert.equal(getWeaponArchetype('weapon.sceptre'), 'caster');
  assert.equal(getWeaponArchetype('armour.focus'), 'caster');
  assert.equal(getWeaponArchetype('weapon.bow'), 'attack');
  assert.equal(getWeaponArchetype('weapon.crossbow'), 'attack');
  assert.equal(getWeaponArchetype('weapon.twosword'), 'attack');
  assert.equal(getWeaponArchetype('weapon.warstaff'), 'attack');
  assert.equal(getWeaponArchetype('armour.chest'), 'none');

  const mkPayload = (
    item: NonNullable<ReturnType<typeof parsePoe2ClipboardItem>>,
    overrides: Partial<Parameters<typeof buildAdvancedTrade2Payload>[1]> = {}
  ) =>
    buildAdvancedTrade2Payload(item, {
      listingMode: 'securable',
      useBaseType: true,
      useCategory: true,
      includeItemLevel: false,
      includeSockets: false,
      includeDps: true,
      includeDefenses: false,
      includeSpirit: false,
      corruptedFilter: 'any',
      collapseByAccount: true,
      modFilters: [],
      ...overrides,
    });

  const getEq = (p: Record<string, unknown>) =>
    ((p.query as Record<string, unknown>).filters as Record<string, { filters: Record<string, { min: number }> }>)
      ?.equipment_filters?.filters;

  // 2. Pure physical weapon (Q0 -> Q20 projection): pdps ONLY (no redundant total dps / edps)
  const purePhysMace = parsePoe2ClipboardItem(
    [
      'Item Class: Two Hand Maces',
      'Rarity: Rare',
      'Skull Crusher',
      'Great Mace',
      '--------',
      'Quality: +0%',
      'Physical Damage: 250-550',
      'Attacks per Second: 1.00',
    ].join('\n')
  );
  assert.ok(purePhysMace);
  assert.equal(purePhysMace.offense.physicalDps, 400);
  assert.equal(purePhysMace.offense.q20PhysicalDps, 480);
  const physPlan = computeWeaponDpsFilterPlan(purePhysMace);
  assert.equal(physPlan.usePhysicalDps, true);
  assert.equal(physPlan.useTotalDps, false);
  assert.equal(physPlan.useElementalDps, false);
  assert.equal(physPlan.physicalDpsMin, Math.floor(480 * 0.85));
  const physEq = getEq(mkPayload(purePhysMace));
  assert.equal(physEq?.pdps?.min, 408);
  assert.equal(physEq?.dps, undefined);
  assert.equal(physEq?.edps, undefined);

  // 3. Dominant phys + meaningful ele (75% phys / 25% ele): pdps + dps (no restrictive edps lock!)
  const physEleSword = parsePoe2ClipboardItem(
    [
      'Item Class: Two Hand Swords',
      'Rarity: Rare',
      'Storm Blade',
      'Broad Greatsword',
      '--------',
      'Quality: +20%',
      'Physical Damage: 200-400 (augmented)',
      'Elemental Damage: 50-150 (augmented)',
      'Attacks per Second: 1.50',
    ].join('\n')
  );
  assert.ok(physEleSword);
  const peEq = getEq(mkPayload(physEleSword));
  assert.equal(peEq?.pdps?.min, Math.floor(450 * 0.85));
  assert.equal(peEq?.dps?.min, Math.floor(600 * 0.85));
  assert.equal(peEq?.edps, undefined);

  // 4. Tri-elemental bow (15.8% phys / 84.2% ele): edps ONLY
  const eleBow = parsePoe2ClipboardItem(
    [
      'Item Class: Bows',
      'Rarity: Rare',
      'Tempest Arc',
      'Dualstring Bow',
      '--------',
      'Quality: +20%',
      'Physical Damage: 40-80 (augmented)',
      'Elemental Damage: 160-480 (augmented)',
      'Attacks per Second: 1.50',
    ].join('\n')
  );
  assert.ok(eleBow);
  const eleEq = getEq(mkPayload(eleBow));
  assert.equal(eleEq?.edps?.min, Math.floor(480 * 0.85));
  assert.equal(eleEq?.pdps, undefined);
  assert.equal(eleEq?.dps, undefined);

  // 5. True 50/50 hybrid crossbow: total dps ONLY
  const hybridXbow = parsePoe2ClipboardItem(
    [
      'Item Class: Crossbows',
      'Rarity: Rare',
      'Twin Fang',
      'Heavy Crossbow',
      '--------',
      'Quality: +20%',
      'Physical Damage: 140-260 (augmented)',
      'Elemental Damage: 100-260 (augmented)',
      'Attacks per Second: 1.40',
    ].join('\n')
  );
  assert.ok(hybridXbow);
  const hyEq = getEq(mkPayload(hybridXbow));
  assert.equal(hyEq?.dps?.min, Math.floor(532 * 0.85));
  assert.equal(hyEq?.pdps, undefined);
  assert.equal(hyEq?.edps, undefined);

  // 6. Caster Wand / Staff never auto-enables attack DPS, yet explicit chip toggle still works
  const casterStaff = parsePoe2ClipboardItem(
    [
      'Item Class: Staves',
      'Rarity: Rare',
      'Astral Spire',
      'Voltaic Staff',
      '--------',
      'Physical Damage: 40-60',
      'Attacks per Second: 1.90',
    ].join('\n')
  );
  assert.ok(casterStaff);
  assert.equal(computeWeaponDpsFilterPlan(casterStaff).useTotalDps, false);
  assert.equal(getEq(mkPayload(casterStaff)), undefined);
  // Quality omitted (0%) projects to Q20 (95 * 1.2 = 114) when user manually enables DPS chip!
  assert.equal(casterStaff.offense.q20TotalDps, 114);
  assert.equal(
    getEq(mkPayload(casterStaff, { includeDps: true, includePhysicalDps: false, includeElementalDps: false }))?.dps
      ?.min,
    Math.floor(114 * 0.85)
  );

  // 7. Xiletrade-aligned redundancy filter: drops raw local phys/fire/cold/light ONLY when DPS active on attack weapons
  assert.equal(isRedundantLocalWeaponDpsMod('150% increased Physical Damage', 'weapon.bow', true), true);
  assert.equal(isRedundantLocalWeaponDpsMod('Adds 22 to 44 Physical Damage', 'weapon.bow', true), true);
  assert.equal(isRedundantLocalWeaponDpsMod('Ajoute de 14 à 26 Dégâts de Feu', 'weapon.crossbow', true), true);
  assert.equal(isRedundantLocalWeaponDpsMod('22% increased Attack Speed', 'weapon.bow', true), false);
  assert.equal(isRedundantLocalWeaponDpsMod('Adds 15 to 30 Chaos Damage', 'weapon.bow', true), false);
  assert.equal(isRedundantLocalWeaponDpsMod('Adds 10 to 20 Fire Damage to Spells', 'weapon.wand', true), false);
  assert.equal(isRedundantLocalWeaponDpsMod('150% increased Physical Damage', 'weapon.bow', false), false);
  assert.equal(isRedundantLocalWeaponDpsMod('150% increased Physical Damage', 'weapon.staff', true), false);

  // 8. Ranked auto-select ignores line order, suppresses local phys/fire on attack weapons, excludes traps, picks top 4!
  const bowIdx = buildTrade2StatIndex([
    { id: 'explicit.inc_phys', text: '#% increased Physical Damage', group: 'explicit' },
    { id: 'explicit.add_fire', text: 'Adds # to # Fire Damage', group: 'explicit' },
    { id: 'explicit.light_rad', text: '#% increased Light Radius', group: 'explicit' },
    { id: 'explicit.leech', text: '#% of Physical Attack Damage Leeched as Life', group: 'explicit' },
    { id: 'explicit.crit_red', text: '#% reduced Extra Damage from Critical Hits', group: 'explicit' },
    { id: 'explicit.proj_lvl', text: '+# to Level of all Projectile Skills', group: 'explicit' },
    { id: 'explicit.add_arrow', text: 'Bow Attacks fire an additional Arrow', group: 'explicit' },
    { id: 'explicit.as_loc', text: '#% increased Attack Speed (Local)', group: 'explicit' },
    { id: 'explicit.crit_dmg', text: '+#% to Critical Damage Bonus', group: 'explicit' },
    { id: 'explicit.spell_lvl', text: '+# to Level of all Spell Skills', group: 'explicit' },
    { id: 'explicit.gain_extra', text: 'Gain #% of Damage as Extra Lightning Damage', group: 'explicit' },
    { id: 'explicit.cast_spd', text: '#% increased Cast Speed', group: 'explicit' },
    { id: 'explicit.spell_dmg', text: '#% increased Spell Damage', group: 'explicit' },
    { id: 'explicit.mana', text: '+# to maximum Mana', group: 'explicit' },
    { id: 'explicit.attr_req', text: '#% reduced Attribute Requirements', group: 'explicit' },
    { id: 'explicit.spirit', text: '+# to Spirit', group: 'explicit' },
    { id: 'skill.skel_warrior', text: 'Grants Skill: Level # Skeletal Warrior Minion', group: 'skill' },
    { id: 'explicit.minion_dmg', text: 'Minions deal #% increased Damage', group: 'explicit' },
    { id: 'explicit.weird_t1', text: '#% increased Stun Buildup', group: 'explicit' },
    { id: 'explicit.fire_res', text: '+#% to Fire Resistance', group: 'explicit' },
    { id: 'explicit.cold_res', text: '+#% to Cold Resistance', group: 'explicit' },
    { id: 'explicit.life', text: '+# to maximum Life', group: 'explicit' },
    { id: 'explicit.rarity', text: '#% increased Rarity of Items found', group: 'explicit' },
    { id: 'explicit.chaos_res', text: '+#% to Chaos Resistance', group: 'explicit' },
    { id: 'pseudo.pseudo_total_elemental_resistance', text: '+#% total Elemental Resistance', group: 'pseudo' },
    { id: 'explicit.fr_crit_dmg', text: '+#% aux Dégâts des Coups critiques', group: 'explicit' },
    { id: 'explicit.fr_as', text: "#% d'augmentation de la vitesse d'attaque (Local)", group: 'explicit' },
    { id: 'explicit.fr_skills', text: '+# au niveau de toutes les aptitudes de Projectile', group: 'explicit' },
  ]);

  const advBow = parsePoe2ClipboardItem(
    [
      'Item Class: Bows',
      'Rarity: Rare',
      'Eagle Song',
      'Dualstring Bow',
      '--------',
      'Quality: +20%',
      'Physical Damage: 180-360 (augmented)',
      'Elemental Damage: 20-40 (augmented)',
      'Attacks per Second: 1.50',
      '--------',
      '{ Prefix Modifier "Merciless" (Tier: 1) — Damage, Physical }',
      '175(170-179)% increased Physical Damage',
      '{ Prefix Modifier "Flaring" (Tier: 1) — Damage, Fire }',
      'Adds 30(25-35) to 55(50-60) Fire Damage',
      '{ Suffix Modifier "of the Leech" (Tier: 6) — Life }',
      '1.2% of Physical Attack Damage Leeched as Life',
      '{ Suffix Modifier "of Dampening" (Tier: 2) — Defence }',
      '20% reduced Extra Damage from Critical Hits',
      '{ Suffix Modifier "of the Bow" (Tier: 1) — Attack }',
      '+4(4-4) to Level of all Projectile Skills',
      '{ Suffix Modifier "of Splitting" (Tier: 1) — Projectile }',
      'Bow Attacks fire an additional Arrow',
      '{ Suffix Modifier "of Celebration" (Tier: 1) — Attack, Speed }',
      '24(22-25)% increased Attack Speed',
      '{ Suffix Modifier "of Destruction" (Tier: 1) — Critical }',
      '+38(35-40)% to Critical Damage Bonus',
    ].join('\n')
  );
  assert.ok(advBow);
  const bowMods = matchItemModsToTrade2Stats(advBow, bowIdx);
  const bowEnabled = bowMods.filter((m) => m.enabled).map((m) => m.statId).sort();
  assert.deepEqual(bowEnabled, [
    'explicit.add_arrow',
    'explicit.as_loc',
    'explicit.crit_dmg',
    'explicit.proj_lvl',
  ]);
  assert.equal(bowMods.find((m) => m.statId === 'explicit.crit_red')?.enabled, false);
  assert.equal(bowMods.find((m) => m.statId === 'explicit.inc_phys')?.enabled, false);
  assert.equal(bowMods.find((m) => m.statId === 'explicit.add_fire')?.enabled, false);

  // 9. Caster Wand picks top 4 caster mods (Spell Skills, Gain Extra, Cast Speed, Spell Dmg) over Mana / Attr Req
  const advWand = parsePoe2ClipboardItem(
    [
      'Item Class: Wands',
      'Rarity: Rare',
      'Rift Rod',
      'Siphoning Wand',
      '--------',
      '15% reduced Attribute Requirements',
      '+140 to maximum Mana',
      '{ Prefix Modifier "Archmage" (Tier: 1) — Spell }',
      '+5 to Level of all Spell Skills',
      'Gain 28% of Damage as Extra Lightning Damage',
      '{ Suffix Modifier "of Casting" (Tier: 2) — Speed }',
      '32% increased Cast Speed',
      '{ Prefix Modifier "Runic" (Tier: 2) — Damage, Caster }',
      '110% increased Spell Damage',
    ].join('\n')
  );
  assert.ok(advWand);
  const wandEnabled = matchItemModsToTrade2Stats(advWand, bowIdx)
    .filter((m) => m.enabled)
    .map((m) => m.statId)
    .sort();
  assert.deepEqual(wandEnabled, [
    'explicit.cast_spd',
    'explicit.gain_extra',
    'explicit.spell_dmg',
    'explicit.spell_lvl',
  ]);

  // 10. Sceptre honors Spirit + Lv19 Grants Skill + Minion Damage
  const sceptre = parsePoe2ClipboardItem(
    [
      'Item Class: Sceptres',
      'Rarity: Rare',
      'Bone Call',
      'Rattling Sceptre',
      '--------',
      'Spirit: 100',
      'Grants Skill: Level 19 Skeletal Warrior Minion',
      '--------',
      '+100 to Spirit',
      'Minions deal 40% increased Damage',
    ].join('\n')
  );
  assert.ok(sceptre);
  const scepEnabled = matchItemModsToTrade2Stats(sceptre, bowIdx)
    .filter((m) => m.enabled)
    .map((m) => m.statId)
    .sort();
  assert.deepEqual(scepEnabled, [
    'explicit.minion_dmg',
    'explicit.spirit',
    'skill.skel_warrior',
  ]);

  // 11. Sidekick fractured priority + EE2 T1/T2 unknown mod fallback + Pseudo Res deduplication
  const fracChest = parsePoe2ClipboardItem(
    [
      'Item Class: Body Armours',
      'Rarity: Rare',
      'Iron Ward',
      'Waxed Jacket',
      '--------',
      '+40% to Fire Resistance',
      '+38% to Cold Resistance',
      '+110 to maximum Life',
      '+30% increased Rarity of Items found',
      '+28% to Chaos Resistance',
      '{ Prefix Modifier "Brutal" (Tier: 1) — Attack }',
      '25% increased Stun Buildup (fractured)',
    ].join('\n')
  );
  assert.ok(fracChest);
  const chestMods = matchItemModsToTrade2Stats(fracChest, bowIdx);
  assert.equal(chestMods.find((m) => m.isPseudo)?.enabled, true);
  assert.equal(chestMods.find((m) => m.statId === 'explicit.fire_res')?.enabled, false);
  assert.equal(chestMods.find((m) => m.statId === 'explicit.cold_res')?.enabled, false);
  assert.equal(chestMods.find((m) => m.statId === 'explicit.weird_t1')?.enabled, true);
  assert.equal(scoreModForAutoSelect({ statId: 'explicit.weird_t1', text: '25% increased Stun Buildup', kind: 'explicit', tier: 1, rollValue: 25 }, fracChest).eligible, true);

  // 12. French weapon auto-check (Arbalète)
  const frXbow = parsePoe2ClipboardItem(
    [
      "Classe d'objet : Arbalètes",
      'Rareté : Rare',
      'Carreau Noir',
      'Arbalète lourde',
      '--------',
      'Qualité : +20%',
      'Dégâts physiques : 180-320',
      'Attaques par seconde : 1.40',
      '--------',
      'Ajoute de 14 à 26 Dégâts de Feu',
      '+35% aux Dégâts des Coups critiques',
      "20% d'augmentation de la vitesse d'attaque",
      '+4 au niveau de toutes les aptitudes de Projectile',
    ].join('\n')
  );
  assert.ok(frXbow);
  const frEnabled = matchItemModsToTrade2Stats(frXbow, bowIdx)
    .filter((m) => m.enabled)
    .map((m) => m.statId)
    .sort();
  assert.deepEqual(frEnabled, [
    'explicit.fr_as',
    'explicit.fr_crit_dmg',
    'explicit.fr_skills',
  ]);
});

test('P1 regression sweep: filter-engine, price-check, waystone-regex, build-planner, and session-engine', () => {
  // 1. filter-engine: Ritual/SoulCores class matching, Class+BaseType AND, AreaLevel == 50, Rarity >= Magic, catch-all, override dedupe & newline sanitization
  const p1Filter = parseLootFilter(
    [
      'Show',
      '  Class "Helmets"',
      '  BaseType "Divine"',
      '  PlayEffect Purple',
      'Show',
      '  AreaLevel == 50',
      '  BaseType == "Divine Orb"',
      '  PlayEffect Blue',
      'Show',
      '  Rarity >= Magic',
      '  Class "Stackable Currency"',
      '  PlayEffect Green',
      'Show',
      '  Class "Omens"',
      '  PlayEffect Red',
      'Show',
      '  Class "Soul Cores"',
      '  PlayEffect Yellow',
      'Hide',
    ].join('\n')
  );
  const p1Audit = analyzeFilterAgainstAlva(
    p1Filter,
    [
      {
        itemId: CORE_CURRENCY_IDS.divine,
        name: 'Divine Orb',
        category: 'Currency',
        priceInDivine: 1,
        priceInExalted: 200,
        priceInChaos: 25,
        volume24hDivine: 1000,
        volume1hDivine: 50,
        volumeUnits24h: 1000,
        stockHigh: 100,
        stockLow: 20,
        change24hPct: 0,
        change7dPct: null,
        pairCount: 10,
        sparkline: [1],
      },
      {
        itemId: 'Metadata/Items/Ritual/OmenTest',
        name: 'Omen of Whittling',
        category: 'Ritual',
        priceInDivine: 4,
        priceInExalted: 800,
        priceInChaos: 100,
        volume24hDivine: 200,
        volume1hDivine: 10,
        volumeUnits24h: 50,
        stockHigh: 20,
        stockLow: 5,
        change24hPct: 0,
        change7dPct: null,
        pairCount: 4,
        sparkline: [4],
      },
      {
        itemId: 'Metadata/Items/SoulCores/SoulCoreTest',
        name: 'Soul Core of Azcapa',
        category: 'SoulCores',
        priceInDivine: 2,
        priceInExalted: 400,
        priceInChaos: 50,
        volume24hDivine: 200,
        volume1hDivine: 10,
        volumeUnits24h: 100,
        stockHigh: 20,
        stockLow: 5,
        change24hPct: 0,
        change7dPct: null,
        pairCount: 4,
        sparkline: [2],
      },
    ],
    0.05
  );
  // Divine Orb must skip Helmets+Divine, skip AreaLevel==50, skip Rarity>=Magic, and hit bottom catch-all Hide
  assert.equal(p1Audit.find((r) => r.name === 'Divine Orb')?.status, 'hidden');
  assert.equal(p1Audit.find((r) => r.name === 'Omen of Whittling')?.status, 'highlighted');
  assert.equal(p1Audit.find((r) => r.name === 'Soul Core of Azcapa')?.status, 'highlighted');

  // Newline injection in league & name dedupe & BEGIN/END idempotency
  const snippet = generateAlvaOverrideSnippet(
    [...p1Audit, p1Audit[0]],
    'EvilLeague\nHide\n\tClass "Currency"'
  );
  assert.ok(snippet.startsWith(ALVA_OVERRIDE_BEGIN_MARKER));
  assert.ok(snippet.endsWith(ALVA_OVERRIDE_END_MARKER));
  assert.equal(snippet.includes('\nHide\n'), false);
  assert.equal((snippet.match(/"Omen of Whittling"/g) ?? []).length, 1);

  const userFilter = 'Show # User rule\n\tClass "Currency"';
  const legacyV121 = [
    '# =====================================================================',
    '# PoE2 Nexus — Live Alva Economy Override (Standard)',
    '# Generated: 2026-12-18T00:00:00.000Z',
    '# =====================================================================',
    '',
    'Show # PoE2 Nexus Tier S (>= 1 Div)',
    '\tBaseType == "Divine Orb"',
    '\tPlayEffect Red',
    '',
    'Show # PoE2 Nexus Tier A (0.1 - 1 Div)',
    '\tBaseType == "Chaos Orb"',
    '\tPlayEffect Yellow',
    '',
    userFilter,
  ].join('\n');
  const replacedLegacy = replaceAlvaOverrideBlock(legacyV121, snippet);
  assert.equal(replacedLegacy.split(ALVA_OVERRIDE_BEGIN_MARKER).length - 1, 1);
  assert.equal(replacedLegacy.includes('Chaos Orb'), false);
  assert.ok(replacedLegacy.includes(userFilter));
  const replacedTwice = replaceAlvaOverrideBlock(replacedLegacy, snippet);
  assert.equal(replacedTwice.split(ALVA_OVERRIDE_BEGIN_MARKER).length - 1, 1);
  assert.equal(replacedTwice.split('Show # User rule').length - 1, 1);
  assert.equal(generateAlvaOverrideSnippet([], 'Standard'), '');

  // 2. price-check: \benem\b fix, curly apostrophe FR, prototype guard, !mirrored Q20, negative roll range, empty normalized Alva name
  const enemyResItem = parsePoe2ClipboardItem(
    [
      'Item Class: Body Armours',
      'Rarity: Rare',
      'Doom Shell',
      'Waxed Jacket',
      '--------',
      'Nearby Enemies have +20% to Fire Resistance',
      '+20% to Fire Resistance',
    ].join('\n')
  );
  assert.ok(enemyResItem);
  const idx = buildTrade2StatIndex([
    { id: 'explicit.fire_res', text: '+#% to Fire Resistance', group: 'explicit' },
    { id: 'explicit.enemy_fire_res', text: 'Nearby Enemies have +#% to Fire Resistance', group: 'explicit' },
    { id: 'pseudo.ele_res', text: '+#% total Elemental Resistance', group: 'pseudo' },
    { id: 'skill.fr_test', text: 'Grants Skill: Level # Test', group: 'skill' },
  ]);
  const enemyResMatches = matchItemModsToTrade2Stats(enemyResItem, idx);
  assert.equal(enemyResMatches.some((m) => m.isPseudo), false);

  const frCurly = parsePoe2ClipboardItem(
    [
      'Classe d\u2019objet : Journaux d\u2019expédition',
      'Rareté : Rare',
      'Journal Ancien',
      'Journal d\u2019expédition',
      '--------',
      'Confère l\u2019aptitude : Niveau 15 Test',
    ].join('\n')
  );
  assert.ok(frCurly);
  assert.equal(frCurly.tradeCategory, 'map.logbook');
  assert.equal(frCurly.mods[0]?.text, "Confère l'aptitude : Niveau 15 Test");

  const protoAttack = parsePoe2ClipboardItem(
    ['Item Class: constructor', 'Rarity: Rare', 'Bad Item', 'Base'].join('\n')
  );
  assert.ok(protoAttack);
  assert.equal(protoAttack.tradeCategory, undefined);

  const mirroredWeapon = parsePoe2ClipboardItem(
    [
      'Item Class: Two Hand Swords',
      'Rarity: Rare',
      'Mirror Edge',
      'Flamberge',
      '--------',
      'Physical Damage: 200-400',
      'Attacks per Second: 1.50',
      '--------',
      'Mirrored',
    ].join('\n')
  );
  assert.ok(mirroredWeapon);
  assert.equal(mirroredWeapon.mirrored, true);
  assert.equal(mirroredWeapon.offense.physicalDps, 450);
  assert.equal(mirroredWeapon.offense.q20PhysicalDps, undefined);

  const negRollItem = parsePoe2ClipboardItem(
    [
      'Item Class: Body Armours',
      'Rarity: Rare',
      'Grim Shroud',
      'Waxed Jacket',
      '--------',
      '{ Suffix Modifier "of Frost" (Tier: 1) — Cold }',
      '-2(-10--2)% to Cold Resistance',
    ].join('\n')
  );
  assert.ok(negRollItem);
  assert.equal(negRollItem.mods[0]?.rollRange?.min, -10);
  assert.equal(negRollItem.mods[0]?.rollRange?.max, -2);
  assert.equal(negRollItem.mods[0]?.rollRange?.value, -2);
  assert.equal(negRollItem.mods[0]?.rollRange?.perfectionPct, 100);

  const nonAsciiItem = parsePoe2ClipboardItem(
    ['Item Class: Stackable Currency', 'Rarity: Currency', '???'].join('\n')
  );
  assert.ok(nonAsciiItem);
  assert.equal(
    matchAlvaPriceCheck(nonAsciiItem, {
      league: 'Conquerors of Wraeclast',
      latestHourTs: 1,
      hoursIncluded: 1,
      coreRates: { exaltedPerDivine: 200, chaosPerDivine: 25, exaltedPerChaos: 8 },
      items: [
        {
          itemId: 'Metadata/Items/Currency/EmptyNorm',
          name: '!!!',
          category: 'Currency',
          priceInDivine: 10,
          priceInExalted: 2000,
          priceInChaos: 250,
          volume24hDivine: 100,
          volume1hDivine: 10,
          volumeUnits24h: 10,
          stockHigh: 10,
          stockLow: 2,
          change24hPct: 0,
          change7dPct: null,
          pairCount: 1,
          sparkline: [10],
        },
      ],
      spreads: [],
      triangular: [],
      source: 'direct',
    }),
    null
  );

  // 3. waystone-regex: buildNumberGtePattern exactness, float minTier, Note: excluded from hazards
  const wsP1 = buildWaystoneRegex({
    excludeModIds: [],
    minTier: 14.9,
    minWaystoneDropPct: 1299,
    minRarityPct: 5,
    minPackSizePct: 12345,
  });
  assert.ok(wsP1.regex.includes('"tier: (1[4-6])"'));
  const dropRe = new RegExp(
    wsP1.parts.find((p) => p.includes('drop chance'))!.replace(/^"|"$/g, ''),
    'i'
  );
  const rarRe = new RegExp(
    wsP1.parts.find((p) => p.includes('item rarity'))!.replace(/^"|"$/g, ''),
    'i'
  );
  const packRe = new RegExp(
    wsP1.parts.find((p) => p.includes('pack size'))!.replace(/^"|"$/g, ''),
    'i'
  );
  assert.equal(dropRe.test('drop chance: +1200%'), false);
  assert.equal(dropRe.test('drop chance: +1298%'), false);
  assert.equal(dropRe.test('drop chance: +1299%'), true);
  assert.equal(dropRe.test('drop chance: +1300%'), true);
  assert.equal(dropRe.test('drop chance: +10000%'), true);
  assert.equal(rarRe.test('item rarity: +1000%'), true);
  assert.equal(rarRe.test('item rarity: +4%'), false);
  assert.equal(packRe.test('pack size: +12344%'), false);
  assert.equal(packRe.test('pack size: +12345%'), true);
  assert.equal(packRe.test('pack size: +20000%'), true);

  const wsNote = parsePoe2ClipboardItem(
    [
      'Item Class: Waystones',
      'Rarity: Rare',
      'Safe Meadow',
      'Waystone (Tier 15)',
      '--------',
      'Waystone Tier: 15',
      '--------',
      'Note: watch out for burning ground',
      '--------',
      'Area contains 2 additional Breaches',
    ].join('\n')
  );
  assert.ok(wsNote);
  assert.equal(evaluateWaystoneItem(wsNote, 'balanced').fatalHits.length, 0);

  // 4. build-planner: strip invalid javascript: link, Windows reserved device names, passive dedup merge, WS1/WS2 mutual exclusion & negative stats
  const badBuild = parseBuildFileJson(
    JSON.stringify({
      name: 'Unsafe',
      link: 'javascript:alert(1)',
      passives: [{ id: 'n1', level_interval: ['a', 'b'] }],
    })
  );
  assert.ok(badBuild.errors.length > 0);
  assert.equal(badBuild.build?.link, undefined);
  assert.equal(
    (badBuild.build?.passives?.[0] as { level_interval?: unknown })?.level_interval,
    undefined
  );

  assert.equal(sanitizeBuildFilename('CON'), 'CON_build.build');
  assert.equal(sanitizeBuildFilename('com1.test'), 'com1.test_build.build');

  const merged = normalizeBuildPassives([
    { id: 'p1', weapon_set: 1, additional_text: 'Keep me' },
    'p1',
    { id: 'p1' },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0]?.weaponSet, 1);
  assert.equal(merged[0]?.additionalText, 'Keep me');

  const wsNodes: CompactTreeNode[] = [
    { skill: '1', id: 'm', name: 'Main', kind: 'normal', x: 0, y: 0, stats: ['+5 to all Attributes'], out: [] },
    { skill: '2', id: 'w1', name: 'Set1', kind: 'normal', x: 1, y: 0, stats: ['+20 to Strength'], out: [] },
    { skill: '3', id: 'w2', name: 'Set2', kind: 'normal', x: 2, y: 0, stats: ['+30 to Strength', '-10 to Intelligence'], out: [] },
  ];
  const wsMap = new Map(wsNodes.map((n) => [n.id, n]));
  const wsSummary = summarizeBuildPassives(
    [
      { id: 'm', weaponSet: 0 },
      { id: 'w1', weaponSet: 1 },
      { id: 'w2', weaponSet: 2 },
    ],
    wsMap
  );
  assert.equal(wsSummary.weaponSet1Points, 1);
  assert.equal(wsSummary.weaponSet2Points, 1);
  assert.equal(wsSummary.attributes.str, 25); // Main (+5) + WS1 (+20), NOT double-counting WS2 (+30)
  const negSummary = summarizeBuildPassives([{ id: 'w2', weaponSet: 2 }], wsMap);
  assert.equal(negSummary.attributes.int, -10);

  // 5. session-engine: classifyZoneKind precedence/grouping, exclude campaign from totalMapsRun, ignore party deaths, exclamation slain
  assert.equal(classifyZoneKind('Ghost Town', 'MapGhostTown', 79), 'map');
  assert.equal(classifyZoneKind('Factory', 'FactoryZone', 79), 'map');
  const partyAndCampaignLog = [
    '2026/12/18 10:00:00 100 1a [DEBUG Client 1] Generating level 12 area "G1_1" with seed 1234',
    '2026/12/18 10:00:01 101 1a [INFO Client 1] [SCENE] Set Source [Clearfell]',
    '2026/12/18 10:02:00 102 1a [DEBUG Client 1] Generating level 79 area "MapSinterRift" with seed 5555',
    '2026/12/18 10:02:01 103 1a [INFO Client 1] [SCENE] Set Source [Sinter Rift]',
    '2026/12/18 10:02:30 104 1a [INFO Client 1] : MyHero (Titan) is now level 90',
    '2026/12/18 10:03:00 105 1a [INFO Client 1] : PartyBuddy has been slain.',
    '2026/12/18 10:03:30 106 1a [INFO Client 1] : MyHero has been slain!',
    '2026/12/18 10:05:00 107 1a [INFO Client 1] [SCENE] Set Source [Jungle Clearing Hideout]',
  ].join('\n');
  const p1Sess = parseClientLogLines(
    partyAndCampaignLog,
    new Date('2026-12-18T10:06:00').getTime()
  );
  assert.equal(p1Sess.totalMapsRun, 1); // G1_1 campaign excluded
  assert.equal(p1Sess.deathsCount, 1); // Only MyHero, PartyBuddy ignored
});

test('build-audit: level-aware ratings, buy-now vs wait, translation number verifier, and multilocale parsing', () => {
  // 1. Progressive mod target
  assert.equal(targetGoodModsForLevel(25), 4);
  assert.equal(targetGoodModsForLevel(60), 5);
  assert.equal(targetGoodModsForLevel(85), 6);
  assert.equal(targetGoodModsForLevel(85, true), 2);

  // 2. Gear ratings flag unmeasurable mods at 0.25 & sort weakest first
  const ratings = rateBuildGear(
    [
      {
        slot: 'Helmet',
        id: '1',
        rarity: 'Rare',
        name: 'Iron Cap',
        baseType: 'Iron Helmet',
        rawText: '',
        implicits: [],
        mods: ['+12% increased Light Radius'],
      },
      {
        slot: 'Boots',
        id: '2',
        rarity: 'Rare',
        name: 'Fast Greaves',
        baseType: 'Reefsteel Greaves',
        rawText: '',
        implicits: [],
        mods: [
          '+85 to maximum Life',
          '30% increased Movement Speed',
          '+38% to Fire Resistance',
          '+35% to Cold Resistance',
        ],
      },
      {
        slot: 'Flask 1',
        id: '3',
        rarity: 'Magic',
        name: 'Life Flask',
        baseType: 'Life Flask',
        rawText: '',
        implicits: [],
        mods: ['Instant Recovery'],
      },
    ],
    76
  );
  assert.equal(ratings[0].slot, 'Helmet');
  assert.equal(ratings[0].unmeasuredCount, 1);
  assert.equal(ratings[2].slot, 'Flask 1');
  assert.ok(ratings[2].skipReason);

  // 3. Buy now vs wait (+5 level breakpoint at 78 when capped)
  const adviceWait = buildUpgradeAdvice(
    [ratings[1]],
    { FireResist: 75, ColdResist: 75, LightningResist: 75 },
    76,
    'Conquerors of Wraeclast',
    3,
    { exaltedPerDivine: 250, chaosPerDivine: 25, exaltedPerChaos: 10 },
    'de'
  );
  assert.equal(adviceWait[0].verdict, 'wait');
  assert.equal(adviceWait[0].waitLevels, 2);
  assert.equal(adviceWait[0].budgetExalted, 750);
  assert.ok(adviceWait[0].tradeSearchUrl.startsWith('https://de.pathofexile.com/trade2/search/'));

  // 4. Priority buy_now when uncapped resist or critically weak (<40%)
  const adviceBuy = buildUpgradeAdvice(
    [ratings[0]],
    { FireResist: 30, ColdResist: 75, LightningResist: 75 },
    76,
    'Conquerors of Wraeclast',
    2
  );
  assert.equal(adviceBuy[0].verdict, 'buy_now');

  // 5. Strict translation number verifier
  assert.equal(
    verifyTranslatedItemNumbers('+1,234 Rüstung\n+42% Feuer', '+1234 Armour\n+42% Fire').ok,
    true
  );
  assert.equal(
    verifyTranslatedItemNumbers('+106 Leben\n+42% Feuer', '+108 Leben\n+42% Feuer').ok,
    false
  );

  // 6. Multi-locale clipboard parsing (DE / ES / RU / PT / KO)
  assert.equal(
    parsePoe2ClipboardItem('Gegenstandsklasse: Stiefel\nSeltenheit: Selten\nSturm\nStiefel')?.clientLocale,
    'de'
  );
  assert.equal(
    parsePoe2ClipboardItem('Clase de objeto: Botas\nRareza: Raro\nTormenta\nBotas')?.clientLocale,
    'es'
  );
  assert.equal(
    parsePoe2ClipboardItem('Класс предмета: Сапоги\nРедкость: Редкий\nШторм\nСапоги')?.clientLocale,
    'ru'
  );
  assert.equal(
    parsePoe2ClipboardItem('Classe do Item: Botas\nRaridade: Raro\nTempestade\nBotas')?.clientLocale,
    'pt'
  );
  assert.equal(
    parsePoe2ClipboardItem('아이템 종류: 장화\n아이템 희귀도: 희귀\n폭풍\n장화')?.clientLocale,
    'ko'
  );

  // 7. Deterministic fallback comparison
  const item = parsePoe2ClipboardItem(
    'Item Class: Helmets\nRarity: Rare\nCrown\nGreathelm\n--------\nEnergy Shield: 240\n--------\n+100 to maximum Life'
  );
  assert.ok(item);
  const cmp = compareClipboardItemDeterministic(item, [
    {
      slot: 'Helmet',
      id: 'h1',
      rarity: 'Rare',
      name: 'Old Helm',
      baseType: 'Iron Helmet',
      rawText: 'Energy Shield: 100',
      implicits: [],
      mods: ['+40 to maximum Life'],
    },
  ]);
  assert.equal(cmp.source, 'fallback_deterministic');
  assert.equal(cmp.slots[0].lifeDelta, 60);
  assert.equal(cmp.slots[0].esDelta, 140);
  assert.equal(cmp.slots[0].verdict, 'upgrade');

  // 8. Enrich raw PoB2 headless JSON payload
  const enriched = enrichPob2Comparison({
    ok: true,
    source: 'pob2_headless',
    weaponSet: 1,
    dpsStat: 'CombinedDPS',
    itemName: 'Test Crown, Guardian Greathelm',
    base: { TotalEHP: 3652.6, Life: 1773, FireResist: 31, ColdResist: 68, LightningResist: 50, CombinedDPS: 1000 },
    slots: [
      {
        slot: 'Helmet',
        equipped: 'Honour Guardian, Guardian Greathelm',
        stats: { TotalEHP: 4642.8, Life: 1799, FireResist: 73, ColdResist: 75, LightningResist: 70, CombinedDPS: 1120 },
      },
    ],
    unsupportedMods: [],
  });
  assert.equal(enriched.ok, true);
  assert.equal(enriched.slots[0].ehpDelta, 990);
  assert.equal(enriched.slots[0].ehpDeltaPct, 27.1);
  assert.equal(enriched.slots[0].dpsDeltaPct, 12);
  assert.equal(enriched.slots[0].fireResDelta, 42);
  assert.equal(enriched.slots[0].verdict, 'upgrade');
});

test('Phase 1: PoB2 marginal stat weights, Trade2 Weighted Sum queries, and 1-second Ctrl+E Verdict', () => {
  // 1. Heuristic weights differentiate CI ES Spellcaster vs Life Bow build
  const ciSpellWeights = deriveHeuristicBuildWeights(
    { Life: 1, EnergyShield: 6200, Mana: 1800, FireResist: 50, ColdResist: 75, LightningResist: 75, ChaosResist: 100 },
    [
      {
        slot: 'Weapon 1',
        id: 'w1',
        rarity: 'Rare',
        name: 'Spark Wand',
        baseType: 'Attuned Wand',
        rawText: '',
        implicits: [],
        mods: ['+4 to Level of all Spell Skills', '88% increased Spell Damage', '22% increased Cast Speed'],
      },
    ]
  );
  assert.equal(ciSpellWeights.source, 'heuristic_fallback');
  assert.equal(ciSpellWeights.probes.life?.ehpPct, 0); // CI does not value Life
  assert.ok(
    (ciSpellWeights.probes.energyShield?.ehpPct ?? 0) > 0.01 &&
      (ciSpellWeights.probes.energyShield?.ehpPct ?? 0) < 0.05
  ); // Realistic ~1.5% EHP per +100 ES on a 6200 ES build (not 5x inflated!)
  assert.ok((ciSpellWeights.probes.spellSkills?.dpsPct ?? 0) > 5);
  assert.equal(ciSpellWeights.probes.attackSpeed?.dpsPct, 0);

  // 2. Live PoB2 stat weights rank correctly by focus and obey per-slot mod eligibility
  const liveWeights: Pob2BuildStatWeights = {
    source: 'pob2_headless',
    dpsStat: 'CombinedDPS',
    baseDps: 250000,
    baseEhp: 24000,
    probeSlot: 'Ring 2',
    probes: {
      life: { dpsPct: 0, ehpPct: 0.045, unit: 100 },
      fireRes: { dpsPct: 0, ehpPct: 0.25, unit: 30 },
      coldRes: { dpsPct: 0, ehpPct: 0.02, unit: 30 },
      moveSpeed: { dpsPct: 0, ehpPct: 0.01, unit: 15 },
      attackSpeed: { dpsPct: 0.55, ehpPct: 0, unit: 15 },
      physAttack: { dpsPct: 0.22, ehpPct: 0, unit: 20 },
      projSkills: { dpsPct: 11.2, ehpPct: 0, unit: 1 },
      spellSkills: { dpsPct: 0, ehpPct: 0, unit: 1 },
    },
  };

  // On Boots: moveSpeed is eligible & boosted; projSkills & attackSpeed cannot roll on Boots
  const bootRanks = rankBuildStatWeights(liveWeights, 'balanced', 'Boots', 'Lizardscale Boots');
  assert.ok(bootRanks.some((r) => r.key === 'moveSpeed'));
  assert.equal(bootRanks.some((r) => r.key === 'projSkills'), false);
  assert.equal(bootRanks.some((r) => r.key === 'attackSpeed'), false);

  // On Gloves: attackSpeed & physAttack are eligible; moveSpeed is NOT
  const gloveDpsRanks = rankBuildStatWeights(liveWeights, 'dps', 'Gloves', 'Intricate Gloves');
  assert.equal(gloveDpsRanks[0]?.key, 'attackSpeed');
  assert.equal(gloveDpsRanks.some((r) => r.key === 'moveSpeed'), false);

  // Tank focus puts Fire Resistance & Life ahead of Attack Speed on Gloves
  const gloveTankRanks = rankBuildStatWeights(liveWeights, 'ehp', 'Gloves', 'Intricate Gloves');
  assert.equal(gloveTankRanks[0]?.key, 'fireRes');

  // 2b. Hybrid fallback when PoB2 live audit has real EHP but baseDps === 0 (e.g. aura/banner selected in PoB2)
  const zeroDpsLive: Pob2BuildStatWeights = {
    source: 'pob2_headless',
    dpsStat: 'CombinedDPS',
    baseDps: 0,
    baseEhp: 9770,
    probeSlot: 'Ring 2',
    probes: {
      chaosRes: { dpsPct: 0, ehpPct: 0.311, unit: 20 },
      fireRes: { dpsPct: 0, ehpPct: 0.148, unit: 30 },
      life: { dpsPct: 0, ehpPct: 0.0345, unit: 100 },
      attackSpeed: { dpsPct: 0, ehpPct: 0, unit: 15 },
      meleeSkills: { dpsPct: 0, ehpPct: 0, unit: 1 },
    },
  };
  const mergedZeroDps = mergeEffectiveBuildWeights(
    zeroDpsLive,
    { Life: 1900, FireResist: 50, ColdResist: 75, LightningResist: 75 },
    [
      {
        slot: 'Weapon 1',
        id: 'sw1',
        rarity: 'Rare',
        name: 'Doom Blade',
        baseType: 'Broad Greatsword',
        rawText: '',
        implicits: [],
        mods: ['+4 to Level of all Melee Skills', '180% increased Physical Damage'],
      },
    ]
  );
  assert.equal(mergedZeroDps.source, 'pob2_headless');
  assert.equal(mergedZeroDps.probes.chaosRes?.ehpPct, 0.311); // Exact PoB2 EHP kept!
  assert.ok((mergedZeroDps.probes.meleeSkills?.dpsPct ?? 0) > 5); // Backfilled from Greatsword!
  assert.ok((mergedZeroDps.probes.attackSpeed?.dpsPct ?? 0) > 0.2);

  // 3. Authentic Trade2 Weighted Sum query (`type: "weight"`, `sort: { "statgroup.0": "desc" }`) + Boots MS floor
  const bootQuery = buildWeightedSlotUpgradeQuery(
    { slot: 'Boots', trade2Category: 'armour.boots', baseType: 'Lizardscale Boots' },
    { FireResist: 40, ColdResist: 75, LightningResist: 75 },
    88,
    'Conquerors of Wraeclast',
    3.5,
    liveWeights,
    'balanced',
    'fr'
  );
  assert.equal(bootQuery.usedLiveWeights, true);
  assert.ok(bootQuery.tradeSearchUrl.startsWith('https://fr.pathofexile.com/trade2/search/poe2/'));
  const tq = bootQuery.tradeQuery as {
    query: {
      filters: { req_filters: { filters: { lvl: { max: number } } }; trade_filters: { filters: { price: { max: number; option: string } } } };
      stats: Array<{ type: string; value?: { min?: number }; filters: Array<{ id: string; value?: { weight?: number; min?: number } }> }>;
    };
    sort: Record<string, string>;
  };
  assert.equal(tq.sort['statgroup.0'], 'desc');
  assert.equal(tq.query.filters.req_filters.filters.lvl.max, 88);
  assert.equal(tq.query.filters.trade_filters.filters.price.option, 'divine');
  assert.equal(tq.query.filters.trade_filters.filters.price.max, 3.5);
  assert.equal(tq.query.stats[0]?.type, 'weight');
  assert.ok((tq.query.stats[0]?.value?.min ?? 0) >= 1.5);
  // Boots also enforce minimum MS >= 25% at level 88
  assert.equal(tq.query.stats[1]?.type, 'and');
  assert.equal(tq.query.stats[1]?.filters[0]?.id, 'pseudo.pseudo_increased_movement_speed');
  assert.equal(tq.query.stats[1]?.filters[0]?.value?.min, 25);

  // Category-to-slot helper
  assert.equal(mapTradeCategoryToSlot('armour.gloves')?.slot, 'Gloves');
  assert.equal(mapTradeCategoryToSlot('accessory.ring')?.bucket, 'ring');
  assert.equal(mapTradeCategoryToSlot('weapon.bow')?.slot, 'Weapon 1');

  // 4. Instant 1-Second Ctrl+E Verdict Engine
  const rareGloves = parsePoe2ClipboardItem(
    [
      'Item Class: Gloves',
      'Rarity: Rare',
      'Viper Grip',
      'Intricate Gloves',
      '--------',
      'Item Level: 82',
      '--------',
      '{ Prefix Modifier "Prime" (Tier: 1) — Life }',
      '+95(90-99) to maximum Life',
      '{ Suffix Modifier "of Skill" (Tier: 1) — Attack, Speed }',
      '16(14-16)% increased Attack Speed',
      '{ Suffix Modifier "of the Magma" (Tier: 2) — Fire, Resistance }',
      '+36(36-40)% to Fire Resistance',
    ].join('\n')
  );
  assert.ok(rareGloves);

  // 4a. Major PoB2 upgrade -> EQUIP with build-weighted open-prefix craft hint
  const equipVerdict = computeItemDecisionVerdict({
    parsed: rareGloves,
    pob2Result: { ok: true, source: 'pob2_headless', dpsStat: 'CombinedDPS', itemName: 'Viper Grip', unsupportedMods: [], slots: [] },
    activeSlot: {
      slot: 'Gloves',
      equipped: 'Old Gloves',
      dpsDelta: 24000,
      dpsDeltaPct: 9.6,
      ehpDelta: 1200,
      ehpDeltaPct: 5.0,
      lifeDelta: 55,
      esDelta: 0,
      fireResDelta: 20,
      coldResDelta: 0,
      lightningResDelta: 0,
      chaosResDelta: 0,
      spiritDelta: 0,
      stats: {},
      score: 12.6,
      verdict: 'upgrade',
    },
    marketMedianDivine: 1.4,
    marketListingsTotal: 18,
    statWeights: liveWeights,
    budgetDivine: 2,
  });
  assert.equal(equipVerdict?.action, 'equip');
  assert.equal(equipVerdict?.badgeFr, 'UPGRADE MAJEUR');
  assert.ok(equipVerdict?.craftHintEn?.includes('Open Prefix'));
  assert.ok(equipVerdict?.craftHintEn?.includes('Flat Phys'));

  // 4b. Tiny upgrade (+2.5 pts) worth 8 Div (> 2.5x budget) -> SELL FOR UPGRADES (Jackpot override)
  const jackpotVerdict = computeItemDecisionVerdict({
    parsed: rareGloves,
    pob2Result: { ok: true, source: 'pob2_headless', dpsStat: 'CombinedDPS', itemName: 'Viper Grip', unsupportedMods: [], slots: [] },
    activeSlot: {
      slot: 'Gloves',
      equipped: 'Good Gloves',
      dpsDelta: 5000,
      dpsDeltaPct: 2.1,
      ehpDelta: 200,
      ehpDeltaPct: 0.8,
      lifeDelta: 10,
      esDelta: 0,
      fireResDelta: 0,
      coldResDelta: 0,
      lightningResDelta: 0,
      chaosResDelta: 0,
      spiritDelta: 0,
      stats: {},
      score: 2.6,
      verdict: 'upgrade',
    },
    marketMedianDivine: 8.0,
    marketListingsTotal: 9,
    statWeights: liveWeights,
    budgetDivine: 2,
  });
  assert.equal(jackpotVerdict?.action, 'sell');
  assert.equal(jackpotVerdict?.badgeEn, 'SELL FOR UPGRADES');

  // 4c. Not valuable yet + open affix + T1 mods + near-upgrade -> CRAFT POTENTIAL
  const craftVerdict = computeItemDecisionVerdict({
    parsed: rareGloves,
    pob2Result: { ok: true, source: 'pob2_headless', dpsStat: 'CombinedDPS', itemName: 'Viper Grip', unsupportedMods: [], slots: [] },
    activeSlot: {
      slot: 'Gloves',
      equipped: 'Current Gloves',
      dpsDelta: -1000,
      dpsDeltaPct: -0.4,
      ehpDelta: 100,
      ehpDeltaPct: 0.4,
      lifeDelta: 0,
      esDelta: 0,
      fireResDelta: 0,
      coldResDelta: 0,
      lightningResDelta: 0,
      chaosResDelta: 0,
      spiritDelta: 0,
      stats: {},
      score: -0.2,
      verdict: 'sidegrade',
    },
    marketMedianExalted: 10,
    marketListingsTotal: 12,
    statWeights: liveWeights,
    budgetDivine: 2,
  });
  assert.equal(craftVerdict?.action, 'craft');
  assert.equal(craftVerdict?.badgeFr, 'POTENTIEL CRAFT');

  // 4d. Corrupted cheap downgrade -> SKIP / VENDOR
  const junkItem = parsePoe2ClipboardItem(
    [
      'Item Class: Gloves',
      'Rarity: Rare',
      'Rusty Grip',
      'Iron Gloves',
      '--------',
      'Item Level: 75',
      '--------',
      '+12 to maximum Life',
      'Corrupted',
    ].join('\n')
  );
  assert.ok(junkItem);
  const vendorVerdict = computeItemDecisionVerdict({
    parsed: junkItem,
    pob2Result: { ok: true, source: 'pob2_headless', dpsStat: 'CombinedDPS', itemName: 'Viper Grip', unsupportedMods: [], slots: [] },
    activeSlot: {
      slot: 'Gloves',
      equipped: 'Good Gloves',
      dpsDelta: -18000,
      dpsDeltaPct: -7.2,
      ehpDelta: -2000,
      ehpDeltaPct: -8.3,
      lifeDelta: -80,
      esDelta: 0,
      fireResDelta: -30,
      coldResDelta: 0,
      lightningResDelta: 0,
      chaosResDelta: 0,
      spiritDelta: 0,
      stats: {},
      score: -12.2,
      verdict: 'downgrade',
    },
    marketMedianExalted: 3,
    marketListingsTotal: 25,
    statWeights: liveWeights,
  });
  assert.equal(vendorVerdict?.action, 'vendor');
  assert.equal(vendorVerdict?.badgeFr, 'JETER / RECYCLER');
});

test('Phase 2 & 3: Trade Whisper stash locator, Alva Div/h session profit, and PoB2->Filter base loop', () => {
  // 1. EN + FR Trade Whisper parsing with stash tab & (x, y) coords + normalized currency
  const log = [
    '2026/12/20 18:00:00 1000 1a [DEBUG Client 42] Generating level 79 area "MapSinterRift" with seed 9001',
    '2026/12/20 18:00:01 1001 1a [INFO Client 42] [SCENE] Set Source [Sinter Rift]',
    '2026/12/20 18:05:00 1300 1a [INFO Client 42] [SCENE] Set Source [Jungle Clearing Hideout]',
    '2026/12/20 18:05:10 1310 1a [INFO Client 42] @From BuyerEN: Hi, I would like to buy your Gale Shroud Waxed Jacket listed for 2.5 divine in Conquerors of Wraeclast (stash tab "Sell 2D"; position: left 5, top 8)',
    '2026/12/20 18:06:00 1360 1a [INFO Client 42] @De AcheteurFR: Bonjour, je souhaiterais vous acheter votre Bottes du Vent affiché pour 110 exalted dans Conquerors of Wraeclast (onglet de réserve "Vente" ; position : gauche 11, haut 3)',
    '2026/12/20 18:10:00 1600 1a [DEBUG Client 42] Generating level 80 area "MapAcademy" with seed 9002',
    '2026/12/20 18:10:01 1601 1a [INFO Client 42] [SCENE] Set Source [Academy]',
    '2026/12/20 18:15:00 1900 1a [INFO Client 42] [SCENE] Set Source [Jungle Clearing Hideout]',
  ].join('\n');

  const summary = parseClientLogLines(log, new Date('2026/12/20 18:16:00').getTime());
  assert.equal(summary.whispers.length, 2);

  const frWh = summary.whispers[0];
  assert.equal(frWh.player, 'AcheteurFR');
  assert.equal(frWh.tradeAmount, 110);
  assert.equal(frWh.tradeCurrency, 'exalted');
  assert.equal(frWh.stashTab, 'Vente');
  assert.equal(frWh.stashX, 11);
  assert.equal(frWh.stashY, 3);

  const enWh = summary.whispers[1];
  assert.equal(enWh.player, 'BuyerEN');
  assert.equal(enWh.tradeItem, 'Gale Shroud Waxed Jacket');
  assert.equal(enWh.tradeAmount, 2.5);
  assert.equal(enWh.tradeCurrency, 'divine');
  assert.equal(enWh.tradeLeague, 'Conquerors of Wraeclast');
  assert.equal(enWh.stashTab, 'Sell 2D');
  assert.equal(enWh.stashX, 5);
  assert.equal(enWh.stashY, 8);

  // Quick replies include ToS-safe /tradewith
  const replies = buildTradeWhisperReplies('BuyerEN');
  assert.equal(replies.some((r) => r.command === '/tradewith BuyerEN'), true);

  // Currency normalizer & Alva rate conversion
  assert.equal(normalizeTradeCurrency('Orbe divin'), 'divine');
  assert.equal(normalizeTradeCurrency('Exalted Orbs'), 'exalted');
  assert.equal(
    convertPriceToDivine(110, 'exalted', { exaltedPerDivine: 220, chaosPerDivine: 22 }).divine,
    0.5
  );

  // Session Div/h calculation combining confirmed whisper sales + manual drops
  const confirmed = new Set([enWh.id, frWh.id]);
  const profit = computeSessionProfitSummary(
    summary,
    confirmed,
    [
      {
        id: 'drop-1',
        label: 'Divine Orb drop',
        amount: 1,
        currency: 'divine',
        kind: 'drop',
        timestamp: '2026-12-20T18:12:00.000Z',
      },
    ],
    { exaltedPerDivine: 220, chaosPerDivine: 22 }
  );
  assert.equal(profit.confirmedSalesCount, 2);
  assert.equal(profit.dropsCount, 1);
  assert.equal(profit.salesDivine, 3); // 2.5 Div + 110/220 Ex
  assert.equal(profit.dropsDivine, 1);
  assert.equal(profit.totalDivine, 4);
  assert.equal(profit.totalExalted, 880);
  assert.equal(profit.divPerMap, 2); // 4 Div across 2 completed maps
  assert.ok(profit.divPerHour > 10); // 4 Div in ~15 min active time

  // 2. Phase 3: Active PoB2 Build weak slots -> Loot Filter base highlighter (linear & idempotent)
  const buildFilter = generateBuildGearFilterSnippet('Master at Arms Cyclone', 86, [
    { slot: 'Helmet', baseType: 'Guardian Greathelm', scorePct: 45, rarity: 'Rare' },
    { slot: 'Boots', baseType: 'Reefsteel Greaves', scorePct: 62, rarity: 'Rare' },
    { slot: 'Body Armour', baseType: 'Kaom Heart', scorePct: 30, rarity: 'Unique' }, // Unique skipped!
    { slot: 'Gloves', baseType: 'Intricate Gloves', scorePct: 92, rarity: 'Rare' }, // Already >=80% skipped!
  ]);
  assert.equal(buildFilter.recommendations.length, 2);
  assert.ok(buildFilter.snippet.startsWith(POB2_BUILD_OVERRIDE_BEGIN_MARKER));
  assert.ok(buildFilter.snippet.endsWith(POB2_BUILD_OVERRIDE_END_MARKER));
  assert.ok(buildFilter.snippet.includes('"Guardian Greathelm" "Reefsteel Greaves"'));
  assert.equal(buildFilter.snippet.includes('Kaom Heart'), false);
  assert.equal(buildFilter.snippet.includes('Intricate Gloves'), false);

  const injectedOnce = replaceBuildGearOverrideBlock('Show # Base\n\tClass "Currency"', buildFilter.snippet);
  const injectedTwice = replaceBuildGearOverrideBlock(injectedOnce, buildFilter.snippet);
  assert.equal(injectedTwice.split(POB2_BUILD_OVERRIDE_BEGIN_MARKER).length - 1, 1);
  assert.equal(injectedTwice.includes('Show # Base'), true);
});

test('v1.4.1 full-stack bug sweep regressions: stable whisper IDs, localized trades, weapon local IAS, heuristic weights, verdicts, leveled gems, BBCode', () => {
  // 1. Sliding 768 KB Client.txt tail must preserve identical whisper IDs even when earlier lines are prepended
  const baseWh =
    '2026/12/20 19:00:10 100 1a [INFO Client 99] @De JoueurFR: Bonjour, je souhaiterais vous acheter votre Anneau Solaire affiché pour 1,200 Orbe d’exaltation dans Standard (onglet de réserve "Vente" ; position : gauche 4, haut 2)';
  const bulkWh =
    "2026/12/20 19:00:20 110 1a [INFO Client 99] @From Trader: Hi, I'd like to buy your 1 Divine Orb for my 220 Exalted Orb in Standard";
  const ruWh =
    '2026/12/20 19:00:30 120 1a [INFO Client 99] @От кого Игрок: Здравствуйте, хочу купить вашу вещь (вкладка "Торг"; позиция: слева 3, сверху 7)';

  const chunkA = [baseWh, bulkWh, ruWh].join('\n');
  const chunkB = [
    '2026/12/20 18:59:00 50 1a [INFO Client 99] [SCENE] Set Source [Jungle Clearing Hideout]',
    '2026/12/20 18:59:01 51 1a [INFO Client 99] [SCENE] Set Source [Atlas]',
    chunkA,
  ].join('\n');
  const sumA = parseClientLogLines(chunkA, new Date('2026/12/20 19:01:00').getTime());
  const sumB = parseClientLogLines(chunkB, new Date('2026/12/20 19:01:00').getTime());
  assert.equal(sumA.whispers.length, 3);
  assert.equal(sumB.whispers.length, 3);
  assert.equal(sumA.whispers[0].id, sumB.whispers[0].id);
  assert.equal(sumA.whispers[1].id, sumB.whispers[1].id);
  assert.equal(sumA.whispers[2].id, sumB.whispers[2].id);

  // FR apostrophe currency + thousands comma (1,200 -> 1200)
  const parsedFrWh = sumA.whispers.find((w) => w.player === 'JoueurFR');
  assert.ok(parsedFrWh?.isTrade);
  assert.equal(parsedFrWh.tradeAmount, 1200);
  assert.equal(parsedFrWh.tradeCurrency, 'exalted');

  // Bulk "'d like to buy ... for my ..." detected as trade
  const parsedBulkWh = sumA.whispers.find((w) => w.player === 'Trader');
  assert.ok(parsedBulkWh?.isTrade);
  assert.equal(parsedBulkWh.tradeAmount, 220);
  assert.equal(parsedBulkWh.tradeCurrency, 'exalted');

  // Russian @От кого + вкладка + Cyrillic currency stem
  const parsedRuWh = sumA.whispers.find((w) => w.player === 'Игрок');
  assert.equal(parsedRuWh?.direction, 'in');
  assert.equal(parsedRuWh?.isTrade, true);
  assert.equal(parsedRuWh?.stashTab, 'Торг');
  assert.equal(parsedRuWh?.stashX, 3);
  assert.equal(parsedRuWh?.stashY, 7);
  assert.equal(normalizeTradeCurrency('божественных сфер'), 'divine');
  assert.equal(normalizeTradeCurrency('сфер возвышения'), 'exalted');

  // 2. Weapon uses LOCAL Attack Speed stat ID, Gloves uses GLOBAL Attack Speed stat ID, and Crowned Quarterstaff / Hooded Vest classify by slot first
  const heur = deriveHeuristicBuildWeights(
    { Life: 1800, EnergyShield: 0, FireResist: 75, ColdResist: 75, LightningResist: 75, ChaosResist: 40 },
    [
      {
        slot: 'Weapon 1',
        id: '1',
        rarity: 'Rare',
        name: 'Test',
        baseType: 'Crowned Quarterstaff',
        rawText: '',
        mods: ['20% increased Attack Speed'],
        implicits: [],
      },
    ]
  );
  // Realistic Life weight: ~0.05/unit (+5.0% EHP per +100 Life at 1800 Life, NOT inflated +25%)
  assert.ok(heur.probes.life.ehpPct >= 0.04 && heur.probes.life.ehpPct <= 0.06);
  const wpnRanks = rankBuildStatWeights(heur, 'dps', 'Weapon 1', 'Crowned Quarterstaff');
  const wpnIas = wpnRanks.find((w) => w.key === 'attackSpeed');
  assert.equal(wpnIas?.tradeStatId, 'explicit.stat_210067635'); // Local IAS on Weapon!
  const gloveRanks = rankBuildStatWeights(heur, 'dps', 'Gloves', 'Intricate Gloves');
  const gloveIas = gloveRanks.find((w) => w.key === 'attackSpeed');
  assert.equal(gloveIas?.tradeStatId, 'explicit.stat_681332047'); // Global IAS on Gloves!
  const bodyRanks = rankBuildStatWeights(heur, 'balanced', 'Body Armour', 'Hooded Vest');
  assert.equal(bodyRanks.some((w) => w.key === 'minionSkills'), false); // Helmet-only stat must NOT leak onto Hooded Vest!

  // 3. computeItemDecisionVerdict formats 0.5 Div without exVal & routes [2.0, 3.0] sidegrade to SELL
  const rareRing = parsePoe2ClipboardItem(
    ['Item Class: Rings', 'Rarity: Rare', 'Sol Loop', 'Gold Ring', '--------', '+40 to maximum Life'].join('\n')
  );
  assert.ok(rareRing);
  const divOnlySell = computeItemDecisionVerdict({
    parsed: rareRing,
    pob2Result: { ok: true, source: 'fallback_deterministic', dpsStat: 'CombinedDPS', itemName: 'Sol Loop', unsupportedMods: [], slots: [] },
    activeSlot: {
      slot: 'Ring 1',
      equipped: 'Old Ring',
      dpsDelta: 0,
      dpsDeltaPct: 0,
      ehpDelta: 0,
      ehpDeltaPct: 0,
      lifeDelta: 10,
      esDelta: 0,
      fireResDelta: 0,
      coldResDelta: 0,
      lightningResDelta: 0,
      chaosResDelta: 0,
      spiritDelta: 0,
      stats: {},
      score: 2.5,
      verdict: 'sidegrade',
    },
    marketMedianDivine: 0.5,
    marketListingsTotal: 12,
  });
  assert.equal(divOnlySell?.action, 'sell');
  assert.ok(divOnlySell?.headlineEn.includes('~0.50 Div'));

  // 4. Leveled Uncut Skill Gem (Level 20) matches Level 20 Alva item instead of generic unleveled entry
  const uncut20 = parsePoe2ClipboardItem(
    ['Item Class: Uncut Skill Gems', 'Rarity: Currency', 'Uncut Skill Gem', '--------', 'Level: 20'].join('\n')
  );
  assert.ok(uncut20);
  const fakeAlvaOverview: AlvaOverviewPayload = {
    league: 'Standard',
    latestHourTs: 1700000000,
    hoursIncluded: 1,
    coreRates: { exaltedPerDivine: 200, chaosPerDivine: 25, exaltedPerChaos: 8 },
    items: [
      {
        itemId: 'uncut-skill-gem',
        name: 'Uncut Skill Gem',
        category: 'uncutgems',
        priceInDivine: 0.005,
        priceInExalted: 1,
        priceInChaos: 0.1,
        volume24hDivine: 50,
        volume1hDivine: 5,
        volumeUnits24h: 1000,
        stockHigh: 500,
        stockLow: 100,
        change24hPct: 0,
        change7dPct: 0,
        pairCount: 2,
        sparkline: [0.005],
      },
      {
        itemId: 'uncut-skill-gem-20',
        name: 'Uncut Skill Gem (Level 20)',
        category: 'uncutgems',
        priceInDivine: 1.5,
        priceInExalted: 300,
        priceInChaos: 37.5,
        volume24hDivine: 80,
        volume1hDivine: 8,
        volumeUnits24h: 60,
        stockHigh: 40,
        stockLow: 5,
        change24hPct: 0,
        change7dPct: 0,
        pairCount: 2,
        sparkline: [1.5],
      },
    ],
    spreads: [],
    triangular: [],
  };
  const gemMatch = matchAlvaPriceCheck(uncut20, fakeAlvaOverview);
  assert.equal(gemMatch?.item.itemId, 'uncut-skill-gem-20');
  assert.equal(gemMatch?.stackValueDivine, 1.5);

  // 5. News BBCode: `[b][url=...]Text[/url][/b]` renders as link without leaking tags & `&amp;lt;` decodes once
  const blocks = parseSteamNewsBlocks(
    '[p]See [b][url=https://pathofexile.com/patch]Patch Notes[/url][/b] &amp;lt;1.4.1&amp;gt;[/p]\nIntro before unclosed [quote=GGG]Trailing note'
  );
  assert.equal(blocks.length >= 2, true);
  assert.equal(blocks[0].kind, 'paragraph');
  if (blocks[0].kind === 'paragraph') {
    const linkSpan = blocks[0].spans.find((s) => s.kind === 'link');
    assert.equal(linkSpan?.text, 'Patch Notes');
    const fullText = blocks[0].spans.map((s) => s.text).join('');
    assert.equal(fullText.includes('[url='), false);
    assert.equal(fullText.includes('&lt;1.4.1&gt;'), true);
  }
  const allNewsText = blocks.map((b) => (b.kind === 'paragraph' ? b.spans.map((s) => s.text).join('') : '')).join(' ');
  assert.equal(allNewsText.includes('Intro before unclosed'), true);
});

test('v1.5.0 multi-locale -> EN PoB2 translator (FR/DE/RU/PT), 0,125 EU decimal, lossless vs lossy base guard, and multi-line stats', () => {
  const multiIdx = buildTrade2StatIndex([
    { id: 'explicit.stat_life', text: '+# to maximum Life', group: 'explicit', locale: 'en' },
    { id: 'explicit.stat_life', text: '+# à la Vie maximale', group: 'explicit', locale: 'fr' },
    { id: 'explicit.stat_life', text: '+# zu maximalem Leben', group: 'explicit', locale: 'de' },
    { id: 'explicit.stat_life', text: '+# к максимуму здоровья', group: 'explicit', locale: 'ru' },
    { id: 'explicit.stat_life', text: '+# de Vida máxima', group: 'explicit', locale: 'pt' },
    { id: 'explicit.stat_fire', text: '+#% to Fire Resistance', group: 'explicit', locale: 'en' },
    { id: 'explicit.stat_fire', text: '+#% à la Résistance au Feu', group: 'explicit', locale: 'fr' },
    { id: 'explicit.stat_fire', text: '+#% zu Feuerwiderstand', group: 'explicit', locale: 'de' },
    { id: 'explicit.stat_fire', text: '+#% к сопротивлению огню', group: 'explicit', locale: 'ru' },
    { id: 'explicit.stat_cast', text: '#% increased Cast Speed', group: 'explicit', locale: 'en' },
    { id: 'explicit.stat_cast', text: "#% d'augmentation de la vitesse d'incantation", group: 'explicit', locale: 'fr' },
    { id: 'explicit.stat_cast', text: '#% erhöhte Zaubergeschwindigkeit', group: 'explicit', locale: 'de' },
    { id: 'explicit.stat_regen', text: 'Regenerate #% of Life per second', group: 'explicit', locale: 'en' },
    { id: 'explicit.stat_regen', text: 'Regeneriert #% Leben pro Sekunde', group: 'explicit', locale: 'de' },
    { id: 'explicit.stat_mana_multi', text: '+# to maximum Mana\n#% increased Mana Regeneration Rate', group: 'explicit', locale: 'en' },
    { id: 'explicit.stat_mana_multi', text: '+# au Mana maximal\n#% d’augmentation de la vitesse de régénération du Mana', group: 'explicit', locale: 'fr' },
  ]);

  // 1. FR Ring (lossless synthetic base) with Ctrl+Alt+C headers, catalyst quality %, NBSP thousands, fixed roll 10(10), and 2-line mod
  const frRing = parsePoe2ClipboardItem(
    [
      "Classe d'objet : Bagues",
      'Rareté : Rare',
      'Anneau Solaire',
      'Bague de rubis',
      '--------',
      "Niveau de l'objet : 82",
      '--------',
      '{ Modificateur de préfixe « Vigoureux » (Palier : 1) — Vie (+20%) }',
      '+1\u00A0050(1\u00A0000–1\u00A0100) à la Vie maximale',
      '{ Modificateur de suffixe « de célérité » (Palier : 1) — Vitesse }',
      "10(10)% d'augmentation de la vitesse d'incantation",
      '+65 au Mana maximal',
      '25% d’augmentation de la vitesse de régénération du Mana',
    ].join('\n')
  );
  assert.ok(frRing);
  assert.equal(frRing.clientLocale, 'fr');
  const trFr = translateClipboardItemToEnglishForPob2(frRing, multiIdx);
  assert.equal(trFr.verified, true);
  assert.equal(trFr.syntheticBaseLossy, false);
  assert.equal(trFr.matchedMods, 4);
  assert.equal(trFr.unmatchedMods, 0);
  assert.ok(trFr.translatedText.includes('Item Class: Rings'));
  assert.ok(trFr.translatedText.includes('Iron Ring'));
  assert.ok(trFr.translatedText.includes('+1050(1000-1100) to maximum Life'));
  assert.ok(trFr.translatedText.includes('10(10)% increased Cast Speed'));
  assert.ok(trFr.translatedText.includes('+65 to maximum Mana'));
  assert.ok(trFr.translatedText.includes('25% increased Mana Regeneration Rate'));
  // Localized modName must be omitted so PoB2 never marks it as crafted
  assert.equal(trFr.translatedText.includes('Vigoureux'), false);

  // 2. DE Ring with „..." quotes, (Stufe: 1), and 0,125 3-decimal EU comma
  const deRing = parsePoe2ClipboardItem(
    [
      'Gegenstandsklasse: Ringe',
      'Seltenheit: Selten',
      'Glutring',
      'Rubinring',
      '--------',
      'Gegenstandsstufe: 80',
      '--------',
      '{ Präfix-Modifikator „Erhaben" (Stufe: 1) — Leben }',
      '+92(85–95) zu maximalem Leben',
      'Regeneriert 0,125% Leben pro Sekunde',
    ].join('\n')
  );
  assert.ok(deRing);
  assert.equal(deRing.clientLocale, 'de');
  const trDe = translateClipboardItemToEnglishForPob2(deRing, multiIdx);
  assert.equal(trDe.verified, true);
  assert.ok(trDe.translatedText.includes('+92(85-95) to maximum Life'));
  assert.ok(trDe.translatedText.includes('Regenerate 0.125% of Life per second'));
  assert.equal(verifyTranslatedItemNumbers('0,125% regen', '0.125% regen').ok, true);
  assert.equal(verifyTranslatedItemNumbers('0,125% regen', '125% regen').ok, false);

  // 3. PT Requires line translates `Força` -> `Str` (NEVER `Strça`!) & RU `Уровень`/`Сила` work with Unicode boundaries
  const ptRing = parsePoe2ClipboardItem(
    [
      'Classe do Item: Anéis',
      'Raridade: Raro',
      'Anel Rubi',
      'Anel de Ferro',
      '--------',
      'Requer: Nível 68, Força 120, Inteligência 80',
      '--------',
      '+80 de Vida máxima',
    ].join('\n')
  );
  assert.ok(ptRing);
  assert.equal(ptRing.clientLocale, 'pt');
  const trPt = translateClipboardItemToEnglishForPob2(ptRing, multiIdx);
  assert.equal(trPt.verified, true);
  assert.ok(trPt.translatedText.includes('Requires: Level 68, Str 120, Int 80'));
  assert.equal(trPt.translatedText.includes('Strça'), false);

  const ruRing = parsePoe2ClipboardItem(
    [
      'Класс предмета: Кольца',
      'Редкость: Редкий',
      'Кольцо',
      'Железное кольцо',
      '--------',
      'Требуется: Уровень 75, Сила 90',
      '--------',
      '+85 к максимуму здоровья',
      '+41% к сопротивлению огню',
    ].join('\n')
  );
  assert.ok(ruRing);
  assert.equal(ruRing.clientLocale, 'ru');
  const trRu = translateClipboardItemToEnglishForPob2(ruRing, multiIdx);
  assert.equal(trRu.verified, true);
  assert.ok(trRu.translatedText.includes('Requires: Level 75, Str 90'));

  // 4. Lossy synthetic base guard: non-EN Rare Body Armour must set syntheticBaseLossy=true & verified=false
  const frChest = parsePoe2ClipboardItem(
    [
      "Classe d'objet : Armures de torse",
      'Rareté : Rare',
      'Carapace',
      'Manteau de cire',
      '--------',
      "Bouclier d'énergie : 520",
      '--------',
      '+110 à la Vie maximale',
    ].join('\n')
  );
  assert.ok(frChest);
  const trChest = translateClipboardItemToEnglishForPob2(frChest, multiIdx);
  assert.equal(trChest.usedSyntheticBase, true);
  assert.equal(trChest.syntheticBaseLossy, true);
  assert.equal(trChest.verified, false);
});

test('v1.5.0 Live Alva Craft Advisor, Dump Tab Auto-Loot Diff, and Upgrade Sniper synthesis', () => {
  const alvaRates: AlvaOverviewPayload = {
    league: 'Conquerors of Wraeclast',
    latestHourTs: 1797600000,
    hoursIncluded: 12,
    coreRates: { exaltedPerDivine: 200, chaosPerDivine: 25, exaltedPerChaos: 8 },
    items: [
      {
        itemId: CORE_CURRENCY_IDS.divine,
        name: 'Divine Orb',
        nameFr: 'Orbe divin',
        category: 'currency',
        priceInDivine: 1,
        priceInExalted: 200,
        priceInChaos: 25,
        volume24hDivine: 5000,
        volume1hDivine: 300,
        volumeUnits24h: 5000,
        stockHigh: 100,
        stockLow: 20,
        change24hPct: 0,
        change7dPct: 0,
        pairCount: 10,
        sparkline: [1],
      },
      {
        itemId: CORE_CURRENCY_IDS.exalted,
        name: 'Exalted Orb',
        nameFr: 'Orbe exalté',
        category: 'currency',
        priceInDivine: 0.005,
        priceInExalted: 1,
        priceInChaos: 0.125,
        volume24hDivine: 4000,
        volume1hDivine: 200,
        volumeUnits24h: 800000,
        stockHigh: 5000,
        stockLow: 1000,
        change24hPct: 0,
        change7dPct: 0,
        pairCount: 10,
        sparkline: [0.005],
      },
      {
        itemId: 'omen-of-greater-exaltation',
        name: 'Omen of Greater Exaltation',
        category: 'omens',
        priceInDivine: 0.15,
        priceInExalted: 30,
        priceInChaos: 3.75,
        volume24hDivine: 300,
        volume1hDivine: 30,
        volumeUnits24h: 2000,
        stockHigh: 50,
        stockLow: 10,
        change24hPct: 0,
        change7dPct: 0,
        pairCount: 4,
        sparkline: [0.15],
      },
      {
        itemId: 'omen-of-whittling',
        name: 'Omen of Whittling',
        category: 'omens',
        priceInDivine: 1.2,
        priceInExalted: 240,
        priceInChaos: 30,
        volume24hDivine: 800,
        volume1hDivine: 50,
        volumeUnits24h: 600,
        stockHigh: 40,
        stockLow: 5,
        change24hPct: 0,
        change7dPct: 0,
        pairCount: 4,
        sparkline: [1.2],
      },
      {
        itemId: 'uncut-skill-gem-20',
        name: 'Uncut Skill Gem (Level 20)',
        category: 'uncutgems',
        priceInDivine: 1.5,
        priceInExalted: 300,
        priceInChaos: 37.5,
        volume24hDivine: 200,
        volume1hDivine: 20,
        volumeUnits24h: 130,
        stockHigh: 20,
        stockLow: 5,
        change24hPct: 0,
        change7dPct: 0,
        pairCount: 2,
        sparkline: [1.5],
      },
    ],
    spreads: [],
    triangular: [],
  };

  // 1. Live Alva Craft Advisor: 2 open affixes with expensive Greater Exaltation (31E > 2E) marks Greater Exaltation NOT recommended!
  const openRare = parsePoe2ClipboardItem(
    [
      'Item Class: Rings',
      'Rarity: Rare',
      'Sol Band',
      'Ruby Ring',
      '--------',
      'Item Level: 82',
      '--------',
      '{ Prefix Modifier "Prime" (Tier: 1) — Life }',
      '+105(100-109) to maximum Life',
      '{ Prefix Modifier "Resplendent" (Tier: 1) — Defences }',
      '+55(50-60) to maximum Energy Shield',
      '{ Suffix Modifier "of the Magma" (Tier: 1) — Resistance }',
      '+43(41-45)% to Fire Resistance',
      '{ Suffix Modifier "of the Glacier" (Tier: 6) — Resistance }',
      '+14(12-16)% to Cold Resistance',
    ].join('\n')
  );
  assert.ok(openRare);
  const plan = buildItemCraftPlan({
    parsed: openRare,
    alvaOverview: alvaRates,
    marketMedianDivine: 2.5,
    budgetDivine: 3,
  });
  assert.ok(plan);
  const exaltStep = plan.steps.find((s) => s.id === 'exalt-slam');
  const greaterStep = plan.steps.find((s) => s.id === 'greater-exalt');
  const whittlingStep = plan.steps.find((s) => s.id === 'whittling-chaos');
  assert.equal(exaltStep?.recommended, true);
  assert.equal(greaterStep?.recommended, false); // 31 Ex > 2× Exalt -> not recommended!
  assert.ok(whittlingStep && whittlingStep.costDivine !== null && whittlingStep.costDivine > 1.2);

  // Plain Ctrl+C 3-mod Rare (no advanced affix data) must NOT recommend bricking with Vaal Orb
  const plainRare = parsePoe2ClipboardItem(
    ['Item Class: Rings', 'Rarity: Rare', 'Basic Loop', 'Iron Ring', '--------', '+80 to maximum Life', '+30% to Fire Resistance'].join('\n')
  );
  assert.ok(plainRare);
  const plainPlan = buildItemCraftPlan({ parsed: plainRare, alvaOverview: alvaRates });
  assert.equal(plainPlan?.steps.some((s) => s.id === 'vaal-corrupt' && s.recommended), false);

  // 2. Dump Tab Snapshot Diff: positive deltas, baseline namespacing, Uncut Gem Lv20, white Normal gear skipped, Divine-DESC sort
  const before = [
    { id: '1', name: '', typeLine: 'Exalted Orb', baseType: 'Exalted Orb', stackSize: 10, frameType: 5 },
    { id: '2', name: '', typeLine: 'Divine Orb', baseType: 'Divine Orb', stackSize: 1, frameType: 5 },
  ];
  const after = [
    { id: '1', name: '', typeLine: 'Exalted Orb', baseType: 'Exalted Orb', stackSize: 50, frameType: 5 }, // +40 Ex = 0.2 Div
    { id: '2', name: '', typeLine: 'Divine Orb', baseType: 'Divine Orb', stackSize: 3, frameType: 5 }, // +2 Div
    { id: '3', name: '', typeLine: 'Uncut Skill Gem', baseType: 'Uncut Skill Gem', stackSize: 1, frameType: 4, gemLevel: 20 }, // +1.5 Div
    { id: '4', name: '', typeLine: 'Waxed Jacket', baseType: 'Waxed Jacket', stackSize: 1, frameType: 0, ilvl: 82 }, // White gear -> SKIP!
  ];
  const diff = diffDumpTabSnapshots('tab_quad_1', before, after, alvaRates, '2026-12-20T22:00:00Z', '2026-12-20T21:00:00Z');
  assert.equal(diff.alvaPricesLoaded, true);
  assert.equal(diff.totalDeltaDivine, 3.7); // 2 + 1.5 + 0.2 = 3.7 Div!
  assert.equal(diff.pricedItems.length, 3);
  assert.equal(diff.unpricedItems.length, 0); // White Waxed Jacket skipped cleanly!
  assert.equal(diff.ledgerEntries[0]?.label.includes('Divine Orb'), true); // Sorted DESC by Divine value!
  assert.ok(diff.ledgerEntries[0]?.id.startsWith(`dump:${diff.baselineKey}:`));

  // 3. Upgrade Sniper PoB2 synthesis: Item Class, Sockets, Grants Skill, multi-line tagged mods + deterministic fallback
  const synthText = synthesizePob2ItemTextFromTrade2Listing(
    {
      id: 'lst-1',
      amount: 1.5,
      currency: 'divine',
      account: 'ExileSeller',
      indexedAt: '2026-12-20T22:00:00Z',
      itemName: 'Storm Branch Rattling Sceptre',
      baseType: 'Rattling Sceptre',
      rarity: 'Rare',
      itemLevel: 82,
      sockets: 2,
      properties: [{ name: 'Spirit', value: '140' }],
      grantedSkills: ['Grants Skill: Level 19 Skeletal Warrior Minion'],
      implicitMods: ['+25% to Fire Resistance'],
      explicitMods: ['+4 to Level of all Minion Skills', 'Allies in your Presence deal 40% increased Damage\nMinions have +20% to all Elemental Resistances'],
    },
    'weapon.sceptre'
  );
  assert.ok(synthText);
  assert.ok(synthText.includes('Item Class: Sceptres'));
  assert.ok(synthText.includes('Sockets: S S'));
  assert.ok(synthText.includes('Grants Skill: Level 19 Skeletal Warrior Minion'));
  assert.ok(synthText.includes('+25% to Fire Resistance (implicit)'));
  const parsedSynth = parsePoe2ClipboardItem(synthText);
  assert.ok(parsedSynth);
  assert.equal(parsedSynth.tradeCategory, 'weapon.sceptre');
  assert.equal(computeSniperGainPerDivine(15, 1.5), 10);
});

test('session-engine freezeAtLastLog freezes elapsed zone and session durations when PoE2 is closed', () => {
  const closedLog = [
    '2026/12/20 20:00:00 100000 775ae813 [INFO Client 4412] [SCENE] Set Source [Jungle Clearing Hideout]',
    '2026/12/20 20:02:00 100120 2caa05ff [DEBUG Client 4412] Generating level 79 area "MapFrozenFalls" with seed 2795429318',
    '2026/12/20 20:02:01 100121 775ae813 [INFO Client 4412] [SCENE] Set Source [Frozen Falls]',
    '2026/12/20 20:05:30 100330 3ef23181 [INFO Client 4412] : EGOsHIX has been slain.',
  ].join('\n');

  // Next day (+18 hours later): without freezeAtLastLog, duration inflates; with freezeAtLastLog, frozen at 20:05:30
  const nextDayMs = new Date('2026-12-21T14:00:00').getTime();
  const frozen = parseClientLogLines(closedLog, {
    nowMs: nextDayMs,
    scope: 'current',
    freezeAtLastLog: true,
  });

  assert.equal(frozen.sessionDurationSec, 330); // 20:00:00 -> 20:05:30 (5m30s, NOT 18h!)
  assert.equal(frozen.activeMapRun?.activeDurationSec, 210); // 20:02:00 -> 20:05:30 (3m30s)
  assert.equal(
    computeLiveZoneElapsedSec(frozen, Date.parse(frozen.lastLogTimestamp!)),
    210
  );
});

test('Phase 2 contracts: AppSettings defaults and hud.gameClosed i18n parity', () => {
  assert.equal(DEFAULT_SETTINGS.minimizeToTray, true);
  assert.equal(DEFAULT_SETTINGS.priceCheckOnlyInGame, true);
  assert.equal(getDictionary('en').hud.gameClosed, 'GAME CLOSED');
  assert.equal(getDictionary('fr').hud.gameClosed, 'JEU FERMÉ');
});

test('Phase 2 filter-engine: (Level N) split, Soul Core Vaal classification, != negation, and live simulateFilterForItem', () => {
  // 1) (Level N) Uncut Gems emit valid ItemLevel == N + BaseType == "Uncut Skill Gem", and [DNT] is excluded
  const snippet = generateAlvaOverrideSnippet(
    [
      {
        itemId: 'Metadata/Items/Currency/CurrencyDivine',
        name: 'Divine Orb',
        category: 'Currency',
        priceInDivine: 1.0,
        volume24hDivine: 1000,
        status: 'hidden',
        hasSoundOrBeam: false,
      },
      {
        itemId: 'Metadata/Items/Gems/UncutSkillGem20',
        name: 'Uncut Skill Gem (Level 20)',
        category: 'Gems',
        priceInDivine: 1.8,
        volume24hDivine: 500,
        status: 'hidden',
        hasSoundOrBeam: false,
      },
      {
        itemId: 'Metadata/Items/Currency/DntTest',
        name: '[DNT] Internal Placeholder',
        category: 'Currency',
        priceInDivine: 5.0,
        volume24hDivine: 10,
        status: 'hidden',
        hasSoundOrBeam: false,
      },
    ],
    'Conquerors of Wraeclast'
  );
  assert.ok(snippet.includes('ItemLevel == 20'));
  assert.ok(snippet.includes('BaseType == "Uncut Skill Gem"'));
  assert.equal(snippet.includes('(Level 20)'), false);
  assert.equal(snippet.includes('[DNT]'), false);

  // 2) Soul Cores under Metadata/Items/SoulCores/* with category 'Vaal' match Socketable/Soul Cores, NOT Stackable Currency!
  const filter = parseLootFilter(
    [
      'Show # Tier S Currency',
      '  Class == "Stackable Currency"',
      '  BaseType != "Scroll of Wisdom"',
      '  SetFontSize 45',
      '  PlayEffect Red',
      'Hide # Hide Socketables',
      '  Class "Socketable" "Soul Cores"',
      'Show # Uncut Lv20',
      '  BaseType == "Uncut Skill Gem"',
      '  ItemLevel == 20',
      '  SetFontSize 45',
      '  PlayAlertSound 6 300',
      'Hide # Uncut Low',
      '  BaseType == "Uncut Skill Gem"',
      'Show # Bad PlayEffect Test',
      '  BaseType "Mirror of Kalandra"',
      '  PlayEffect Red InvalidArg',
    ].join('\n')
  );
  assert.ok(filter.diagnostics.some((d) => /PlayEffect/i.test(d.message)));

  const makeAlva = (itemId: string, name: string, category: string, priceInDivine: number): AlvaItemPrice => ({
    itemId,
    name,
    category,
    priceInDivine,
    priceInExalted: priceInDivine * 200,
    priceInChaos: priceInDivine * 25,
    volume24hDivine: 200,
    volume1hDivine: 20,
    volumeUnits24h: 100,
    stockHigh: 50,
    stockLow: 20,
    pairCount: 2,
    change24hPct: null,
    change7dPct: null,
    sparkline: [priceInDivine],
    topPairs: [],
  });

  const audit = analyzeFilterAgainstAlva(
    filter,
    [
      makeAlva('Metadata/Items/SoulCores/SoulCoreAtmohua', 'Soul Core of Atmohua', 'Vaal', 0.5),
      makeAlva('Metadata/Items/Gems/UncutSkillGem20', 'Uncut Skill Gem (Level 20)', 'Gems', 1.5),
      makeAlva('Metadata/Items/Gems/UncutSkillGem10', 'Uncut Skill Gem (Level 10)', 'Gems', 0.15),
    ],
    0.1
  );
  assert.equal(audit.find((r) => r.name === 'Soul Core of Atmohua')?.status, 'hidden');
  assert.equal(audit.find((r) => r.name === 'Uncut Skill Gem (Level 20)')?.status, 'highlighted');
  assert.equal(audit.find((r) => r.name === 'Uncut Skill Gem (Level 10)')?.status, 'hidden');

  // 3) Build gear filter strips Superior quality prefix
  const buildFilter = generateBuildGearFilterSnippet('TestBuild', 82, [
    { slot: 'Belt', baseType: 'Superior Heavy Belt', scorePct: 40 },
    { slot: 'Weapon 1', baseType: 'Expert Dualstring Bow', scorePct: 50 },
  ]);
  assert.ok(buildFilter.snippet.includes('"Heavy Belt"'));
  assert.equal(buildFilter.snippet.includes('Superior Heavy Belt'), false);

  // 4) Live simulateFilterForItem with Continue style inheritance + None reset + localized item class
  const simFilter = parseLootFilter(
    [
      'Show # Base High Ilvl Highlight',
      '  Class == "Boots"',
      '  ItemLevel >= 80',
      '  SetFontSize 44',
      '  SetTextColor 255 215 0 255',
      '  PlayEffect Yellow',
      '  Continue',
      'Show # Corrupted Boots Override',
      '  Class == "Boots"',
      '  Corrupted True',
      '  PlayEffect None',
      '  MinimapIcon 1 Red Star',
      'Hide # Low Waystones',
      '  Class == "Waystones"',
      '  WaystoneTier < 15',
    ].join('\n')
  );

  const frBoots = parsePoe2ClipboardItem(
    [
      "Classe d'objet: Bottes",
      'Rareté: Rare',
      'Marche-Tempête',
      'Bottes en plaques',
      '--------',
      "Niveau de l'objet: 82",
      '--------',
      '+30% à la vitesse de déplacement',
      '--------',
      'Corrompu',
    ].join('\n')
  );
  assert.ok(frBoots);
  const bootSim = simulateFilterForItem(simFilter, frBoots);
  assert.equal(bootSim.matched, true);
  assert.equal(bootSim.action, 'Show');
  assert.equal(bootSim.style.fontSize, 44); // inherited from Continue block!
  assert.deepEqual(bootSim.style.textColor, { r: 255, g: 215, b: 0, a: 255 }); // inherited!
  assert.equal(bootSim.style.beam, undefined); // cleared by PlayEffect None!
  assert.equal(bootSim.style.minimapIcon, '1 Red Star');

  const lowWs = parsePoe2ClipboardItem(
    ['Item Class: Waystones', 'Rarity: Rare', 'Weak Map', 'Waystone (Tier 10)', '--------', 'Waystone Tier: 10'].join('\n')
  );
  assert.ok(lowWs);
  const wsSim = simulateFilterForItem(simFilter, lowWs);
  assert.equal(wsSim.matched, true);
  assert.equal(wsSim.action, 'Hide');
});

test('Phase 2 price-check: 6-locale parity, Sanctified/Mirrored, Price-Fixer fair stats, Gems & 1-Socket filters', () => {
  // 1) German Rare weapon with local AS, flat phys, elemental res, boilerplate Note, and Sanctified
  const deBow = parsePoe2ClipboardItem(
    [
      'Gegenstandsklasse: Bögen',
      'Seltenheit: Selten',
      'Sturmsehne',
      'Kompositbogen',
      '--------',
      'Qualität: +12% (augmented)',
      'Physischer Schaden: 100-200',
      'Angriffe pro Sekunde: 1.50',
      '--------',
      'Gegenstandsstufe: 82',
      '--------',
      '18% erhöhte Angriffsgeschwindigkeit',
      '45% erhöhter physischer Schaden',
      '+38% zu Feuerwiderstand',
      '+42% zu Kältewiderstand',
      '--------',
      'Geheiligt',
      '--------',
      'Notiz: ~price 2 divine',
    ].join('\n')
  );
  assert.ok(deBow);
  assert.equal(deBow.clientLocale, 'de');
  assert.equal(deBow.sanctified, true);
  assert.equal(deBow.offense.q20TotalDps, undefined); // Sanctified cannot be qualitied to Q20!
  assert.equal(deBow.mods.some((m) => m.text.includes('~price')), false); // Note filtered!

  const biIdx = buildTrade2StatIndex([
    { id: 'pseudo.pseudo_total_elemental_resistance', text: '+#% total Elemental Resistance', group: 'pseudo', locale: 'en' },
    { id: 'explicit.stat_210067635', text: '#% increased Attack Speed', group: 'explicit', locale: 'en' },
    { id: 'explicit.stat_681332047', text: '#% increased Attack Speed', group: 'explicit', locale: 'en' },
    { id: 'explicit.stat_1509134228', text: '#% increased Physical Damage', group: 'explicit', locale: 'en' },
    { id: 'explicit.stat_3372524247', text: '+#% to Fire Resistance', group: 'explicit', locale: 'en' },
    { id: 'explicit.stat_4220027924', text: '+#% to Cold Resistance', group: 'explicit', locale: 'en' },
    { id: 'explicit.stat_210067635', text: '#% erhöhte Angriffsgeschwindigkeit', group: 'explicit', locale: 'de' },
    { id: 'explicit.stat_681332047', text: '#% erhöhte Angriffsgeschwindigkeit', group: 'explicit', locale: 'de' },
    { id: 'explicit.stat_1509134228', text: '#% erhöhter physischer Schaden', group: 'explicit', locale: 'de' },
    { id: 'explicit.stat_3372524247', text: '+#% zu Feuerwiderstand', group: 'explicit', locale: 'de' },
    { id: 'explicit.stat_4220027924', text: '+#% zu Kältewiderstand', group: 'explicit', locale: 'de' },
  ]);
  const deMatched = matchItemModsToTrade2Stats(deBow, biIdx);
  // German weapon Attack Speed picks LOCAL stat_210067635 (same as EN) via enTextById!
  assert.equal(deMatched.find((m) => m.text.includes('Angriffsgeschwindigkeit'))?.statId, 'explicit.stat_210067635');
  // Redundant local phys damage on weapon is suppressed in DE too!
  const dePhys = deMatched.find((m) => m.text.includes('physischer Schaden'));
  assert.equal(dePhys?.enabled, false);
  // Pseudo Total Elemental Resistance synthesized for DE item (+38 + +42 = +80)!
  const dePseudo = deMatched.find((m) => m.isPseudo && m.statId === 'pseudo.pseudo_total_elemental_resistance');
  assert.ok(dePseudo);
  assert.equal(dePseudo.rollValue, 80);

  // 2) Localized non-EN Unique flags verified: false in PoB2 translator (baseType cannot be safely translated without unique map)
  const frUnique = parsePoe2ClipboardItem(
    [
      "Classe d'objet: Ceintures",
      'Rareté: Unique',
      'Chasseur de Têtes',
      'Ceinture lourde',
      '--------',
      '+40 à la Force',
    ].join('\n')
  );
  assert.ok(frUnique);
  const trUnique = translateClipboardItemToEnglishForPob2(frUnique, biIdx);
  assert.equal(trUnique.verified, false);
  assert.ok((trUnique.reason ?? '').toLowerCase().includes('unique'));

  // 3) German "Talismane" disambiguation: with weapon damage -> weapon.talisman, without -> flask.charm
  const deCharm = parsePoe2ClipboardItem(
    ['Gegenstandsklasse: Talismane', 'Seltenheit: Magisch', 'Auftauender Talisman'].join('\n')
  );
  assert.equal(deCharm?.tradeCategory, 'flask.charm');
  const deTalismanWpn = parsePoe2ClipboardItem(
    ['Gegenstandsklasse: Talismane', 'Seltenheit: Selten', 'Bestienklaue', 'Talisman', '--------', 'Physischer Schaden: 40-80', 'Angriffe pro Sekunde: 1.40'].join('\n')
  );
  assert.equal(deTalismanWpn?.tradeCategory, 'weapon.talisman');

  // 4) German & Russian range averaging ("20 bis 30", "от 10 до 20")
  assert.equal(extractModRollValue('Fügt Angriffen 20 bis 30 Feuerschaden hinzu'), 25);
  assert.equal(extractModRollValue('Добавляет от 10 до 20 урона от холода к атакам'), 15);

  // 5) 1-socket ring & Gem sockets/quality in buildAdvancedTrade2Payload
  const oneSocketRing = parsePoe2ClipboardItem(
    ['Item Class: Rings', 'Rarity: Rare', 'Test Ring', 'Ruby Ring', '--------', 'Sockets: S', '--------', '+70 to maximum Life'].join('\n')
  );
  assert.ok(oneSocketRing);
  const ringPayload = buildAdvancedTrade2Payload(oneSocketRing, {
    listingMode: 'securable',
    useBaseType: false,
    useCategory: true,
    includeItemLevel: false,
    includeSockets: true,
    includeDps: false,
    includeDefenses: false,
    includeSpirit: false,
    corruptedFilter: 'any',
    collapseByAccount: true,
    modFilters: [],
  });
  const ringEq = (ringPayload.query as { filters: { equipment_filters?: { filters: { rune_sockets?: { min: number } } } } }).filters.equipment_filters;
  assert.equal(ringEq?.filters.rune_sockets?.min, 1);

  const skillGem = parsePoe2ClipboardItem(
    ['Item Class: Skill Gems', 'Rarity: Gem', 'Spark', '--------', 'Level: 20', 'Quality: +20%', 'Sockets: G G G G G'].join('\n')
  );
  assert.ok(skillGem);
  const gemPayload = buildAdvancedTrade2Payload(skillGem, {
    listingMode: 'securable',
    useBaseType: true,
    useCategory: true,
    includeItemLevel: false,
    includeSockets: true,
    includeDps: false,
    includeDefenses: false,
    includeSpirit: false,
    corruptedFilter: 'any',
    collapseByAccount: true,
    modFilters: [],
  });
  const gemFilters = (gemPayload.query as { filters: { misc_filters?: { filters: { gem_sockets?: { min: number } } }; type_filters?: { filters: { quality?: { min: number } } } } }).filters;
  assert.equal(gemFilters.misc_filters?.filters.gem_sockets?.min, 5);
  assert.equal(gemFilters.type_filters?.filters.quality?.min, 20);

  // 6) Price-Fixer Resilient analyzeTrade2Listings: fairMedianVal, fixerExcludedCount, flat histogram
  const listings = [
    { id: 'f1', amount: 10, currency: 'exalted', account: 'Fixer1', indexedAt: '2026-12-20T10:00:00Z', itemName: 'Test Ring', baseType: 'Ring', rarity: 'Rare' },
    { id: 'f2', amount: 15, currency: 'exalted', account: 'Fixer2', indexedAt: '2026-12-20T10:00:00Z', itemName: 'Test Ring', baseType: 'Ring', rarity: 'Rare' },
    { id: 'r1', amount: 1, currency: 'divine', account: 'Real1', indexedAt: '2026-12-20T10:00:00Z', itemName: 'Test Ring', baseType: 'Ring', rarity: 'Rare' },
    { id: 'r2', amount: 1.1, currency: 'divine', account: 'Real2', indexedAt: '2026-12-20T10:00:00Z', itemName: 'Test Ring', baseType: 'Ring', rarity: 'Rare' },
    { id: 'r3', amount: 1.2, currency: 'divine', account: 'Real3', indexedAt: '2026-12-20T10:00:00Z', itemName: 'Test Ring', baseType: 'Ring', rarity: 'Rare' },
    { id: 'r4', amount: 1.25, currency: 'divine', account: 'Real4', indexedAt: '2026-12-20T10:00:00Z', itemName: 'Test Ring', baseType: 'Ring', rarity: 'Rare' },
    { id: 'r5', amount: 1.3, currency: 'divine', account: 'Real5', indexedAt: '2026-12-20T10:00:00Z', itemName: 'Test Ring', baseType: 'Ring', rarity: 'Rare' },
    { id: 'r6', amount: 1.4, currency: 'divine', account: 'Real6', indexedAt: '2026-12-20T10:00:00Z', itemName: 'Test Ring', baseType: 'Ring', rarity: 'Rare' },
  ];
  const analytics = analyzeTrade2Listings(listings, { exaltedPerDivine: 200, chaosPerDivine: 25, exaltedPerChaos: 8 });
  assert.ok(analytics);
  assert.equal(analytics.fixerExcludedCount, 2);
  assert.ok((analytics.fairMedianVal ?? 0) >= 1.2);
  assert.ok((analytics.fairMedianVal ?? 0) > analytics.medianVal);

  // Flat-price listings collapse to 1 histogram bucket instead of 6 empty ones
  const flatAnalytics = analyzeTrade2Listings(
    [1, 2, 3, 4].map((n) => ({
      id: `flat-${n}`,
      amount: 2,
      currency: 'divine',
      account: `Seller${n}`,
      indexedAt: '2026-12-20T10:00:00Z',
      itemName: 'Test Belt',
      baseType: 'Belt',
      rarity: 'Unique',
    })),
    { exaltedPerDivine: 200, chaosPerDivine: 25, exaltedPerChaos: 8 }
  );
  assert.equal(flatAnalytics?.histogram.length, 1);
  assert.equal(flatAnalytics?.histogram[0]?.count, 4);
});

test('Phase 2 build-audit: Craft Advisor PoE2 1.0, Sanctified/Mirrored guards, Weapon Weighted Sum, and deterministic boots compare', () => {
  const alvaRates = {
    league: 'Conquerors of Wraeclast',
    latestHourTs: 1797501600,
    coreRates: { exaltedPerDivine: 200, chaosPerDivine: 25, exaltedPerChaos: 8 },
    items: [
      { itemId: CORE_CURRENCY_IDS.divine, name: 'Divine Orb', category: 'Currency', priceInDivine: 1, priceInExalted: 200, priceInChaos: 25, volume24hDivine: 10000, liquidityScore: 100 },
      { itemId: CORE_CURRENCY_IDS.exalted, name: 'Exalted Orb', category: 'Currency', priceInDivine: 0.005, priceInExalted: 1, priceInChaos: 0.125, volume24hDivine: 5000, liquidityScore: 100 },
      { itemId: CORE_CURRENCY_IDS.chaos, name: 'Chaos Orb', category: 'Currency', priceInDivine: 0.04, priceInExalted: 8, priceInChaos: 1, volume24hDivine: 4000, liquidityScore: 95 },
      { itemId: 'Metadata/Items/Currency/CurrencyAddModToMagic', name: 'Orb of Augmentation', category: 'Currency', priceInDivine: 0.0005, priceInExalted: 0.1, priceInChaos: 0.01, volume24hDivine: 500, liquidityScore: 80 },
      { itemId: 'Metadata/Items/Currency/CurrencyAddModToRare2', name: 'Greater Exalted Orb', category: 'Currency', priceInDivine: 0.05, priceInExalted: 10, priceInChaos: 1.25, volume24hDivine: 800, liquidityScore: 85 },
      { itemId: 'Metadata/Items/Currency/CurrencyAddModToRare3', name: 'Perfect Exalted Orb', category: 'Currency', priceInDivine: 0.35, priceInExalted: 70, priceInChaos: 8.75, volume24hDivine: 600, liquidityScore: 80 },
      { itemId: 'Metadata/Items/Currency/OmenOnExaltAddExistingModType', name: 'Omen of Homogenising Exaltation', category: 'Omens', priceInDivine: 0.6, priceInExalted: 120, priceInChaos: 15, volume24hDivine: 300, liquidityScore: 70 },
      { itemId: 'Metadata/Items/Currency/OmenOnChaosLowestTier', name: 'Omen of Whittling', category: 'Omens', priceInDivine: 4.0, priceInExalted: 800, priceInChaos: 100, volume24hDivine: 200, liquidityScore: 65 },
    ],
    spreads: [],
    triangular: [],
  } as unknown as AlvaOverviewPayload;

  // 1) Sanctified & Mirrored items get NO craft plan and NEVER get 'craft' verdict
  const mirroredRing = parsePoe2ClipboardItem(
    ['Item Class: Rings', 'Rarity: Rare', 'Mirror Ring', 'Breach Ring', '--------', '+100 to maximum Life', '--------', 'Mirrored'].join('\n')
  );
  assert.ok(mirroredRing);
  assert.equal(buildItemCraftPlan({ parsed: mirroredRing, alvaOverview: alvaRates }), null);
  const mirVerdict = computeItemDecisionVerdict({ parsed: mirroredRing, marketMedianDivine: 0.2 });
  assert.notEqual(mirVerdict?.action, 'craft');

  // 2) 1-mod Magic item gets Orb of Augmentation step first
  const magicOneMod = parsePoe2ClipboardItem(
    [
      'Item Class: Amulets',
      'Rarity: Magic',
      'Astral Amulet of the Titan',
      '--------',
      'Item Level: 82',
      '--------',
      '{ Suffix Modifier "of the Titan" (Tier: 1) }',
      '+35 to Strength',
    ].join('\n')
  );
  assert.ok(magicOneMod);
  const magicPlan = buildItemCraftPlan({ parsed: magicOneMod, alvaOverview: alvaRates });
  assert.ok(magicPlan?.steps.some((s) => s.id === 'augment-magic'));

  // 3) 6x T1 Rare does NOT recommend Omen of Whittling (no low-tier mod to whittle!)
  const mirrorTierRare = parsePoe2ClipboardItem(
    [
      'Item Class: Rings',
      'Rarity: Rare',
      'God Loop',
      'Gold Ring',
      '--------',
      'Item Level: 84',
      '--------',
      '{ Prefix Modifier "A" (Tier: 1) }',
      '+110 to maximum Life',
      '{ Prefix Modifier "B" (Tier: 1) }',
      '+50 to maximum Mana',
      '{ Prefix Modifier "C" (Tier: 2) }',
      'Adds 15 to 25 Fire Damage to Attacks',
      '{ Suffix Modifier "D" (Tier: 1) }',
      '+45% to Fire Resistance',
      '{ Suffix Modifier "E" (Tier: 1) }',
      '+45% to Cold Resistance',
      '{ Suffix Modifier "F" (Tier: 1) }',
      '+45% to Lightning Resistance',
    ].join('\n')
  );
  assert.ok(mirrorTierRare);
  const godPlan = buildItemCraftPlan({ parsed: mirrorTierRare, alvaOverview: alvaRates, marketMedianDivine: 10 });
  assert.equal(Boolean(godPlan?.steps.some((s) => s.id === 'whittling-chaos')), false);

  // 4) Weapon-aware Weighted Sum: uses explicit.stat_518292764 (local crit), adds pdps floor, excludes Spirit on Bows
  const bowWeights: Pob2BuildStatWeights = {
    source: 'pob2_headless',
    baseDps: 80000,
    baseEhp: 25000,
    probes: {
      attackSpeed: { dpsPct: 0.9, ehpPct: 0, unit: 10 },
      critChance: { dpsPct: 0.25, ehpPct: 0, unit: 30 },
      spirit: { dpsPct: 0.4, ehpPct: 0.2, unit: 30 },
    },
  };
  const bowQuery = buildWeightedSlotUpgradeQuery(
    { slot: 'Weapon 1', trade2Category: 'weapon.bow', baseType: 'Expert Dualstring Bow' },
    { Level: 90, Life: 2500, FireResist: 75, ColdResist: 75, LightningResist: 75 },
    90,
    'Conquerors of Wraeclast',
    5,
    bowWeights,
    'dps',
    'en',
    [
      {
        id: 'eq-bow',
        slot: 'Weapon 1',
        name: 'Current Bow',
        baseType: 'Expert Dualstring Bow',
        rarity: 'Rare',
        rawText: 'Physical Damage: 200-400\nAttacks per Second: 1.50\n',
        mods: [],
        implicits: [],
      },
    ]
  );
  const bowEqFilters = (
    bowQuery.tradeQuery.query as { filters: { equipment_filters?: { filters: { pdps?: { min: number } } } } }
  ).filters.equipment_filters;
  assert.equal(bowEqFilters?.filters.pdps?.min, 405); // 300 * 1.5 = 450 * 0.9 = 405!
  assert.ok(bowQuery.topWeights.some((w) => w.key === 'critChance' && w.tradeStatId === 'explicit.stat_518292764'));
  assert.equal(bowQuery.topWeights.some((w) => w.key === 'spirit'), false); // Non-sceptre excludes Spirit!

  // 5) Deterministic clipboard boots compare recognizes 35% MS + triple res + high life as upgrade over weak boots
  const ggBoots = parsePoe2ClipboardItem(
    [
      'Item Class: Boots',
      'Rarity: Rare',
      'Storm Stride',
      'Expert Plate Greaves',
      '--------',
      '+110 to maximum Life',
      '35% increased Movement Speed',
      '+42% to Fire Resistance',
      '+40% to Cold Resistance',
      '+38% to Lightning Resistance',
    ].join('\n')
  );
  assert.ok(ggBoots);
  const cmp = compareClipboardItemDeterministic(ggBoots, [
    {
      id: 'eq-boots',
      slot: 'Boots',
      name: 'Starter Boots',
      baseType: 'Iron Greaves',
      rarity: 'Rare',
      rawText: '',
      mods: ['+30 to maximum Life', '10% increased Movement Speed'],
      implicits: [],
    },
  ]);
  assert.equal(cmp.slots[0]?.verdict, 'upgrade');
  assert.ok((cmp.slots[0]?.score ?? 0) > 10);

  // 6) Synthesize Trade2 listing strips [Tag|Label] markup on properties
  const taggedSynth = synthesizePob2ItemTextFromTrade2Listing(
    {
      id: 'tag-1',
      amount: 1,
      currency: 'divine',
      account: 'Seller',
      indexedAt: '2026-12-20T10:00:00Z',
      itemName: 'Clean Wand',
      baseType: 'Attuned Wand',
      rarity: 'Rare',
      properties: [{ name: '[Spirit|Spirit]', value: '120' }],
      grantedSkills: ['[GrantsSkill|Grants Skill]: Level 18 Spark'],
      explicitMods: ['+3 to Level of all [Spell|Spell] Skills'],
    },
    'weapon.wand'
  );
  assert.ok(taggedSynth);
  assert.equal(taggedSynth.includes('['), false);
  assert.ok(taggedSynth.includes('Spirit: 120'));
});

test('Phase 2 waystone-regex: stun threshold false-positive fixed, ele_res/ms_30 fixed, and 6-locale regex generation', () => {
  // 1) "Monsters have +60% increased Stun Threshold" must NOT trigger player ailment_thresh fatal on ES/CI!
  const safeMapItem = parsePoe2ClipboardItem(
    [
      'Item Class: Waystones',
      'Rarity: Rare',
      'Safe Map',
      'Waystone (Tier 15)',
      '--------',
      'Waystone Tier: 15',
      '--------',
      'Monsters have +60% increased Stun Threshold',
    ].join('\n')
  );
  assert.ok(safeMapItem);
  const safeMap = evaluateWaystoneItem(safeMapItem, 'es_ci');
  assert.equal(safeMap.verdict, 'safe');
  assert.equal(safeMap.fatalHits.length, 0);

  // 2) Localized waystone regex (FR / DE / RU) produces <=250 chars localized tokens
  const frWs = buildWaystoneRegex(
    { minTier: 15, excludeModIds: ['minus_max_res', 'less_recovery'], corruptedFilter: 'no' },
    'fr'
  );
  assert.equal(frWs.exceedsLimit, false);
  assert.ok(frWs.regex.includes('palier'));
  assert.ok(frWs.regex.includes('"!corrompu"'));

  // 3) Vendor stash regex: ele_res excludes fire damage; ms_30 covers 40% MS; supports options-object overload + locale
  const enVendor = buildVendorStashRegex({ includeIds: ['ele_res', 'ms_30'], mode: 'or', excludeCorrupted: true }, 'en');
  assert.equal(enVendor.exceedsLimit, false);
  assert.ok(/fire\|cold\|lightning\|all elemental/i.test(enVendor.regex));
  assert.ok(enVendor.regex.includes('[3-9]\\d')); // covers 30-99%+ MS (including 40%+)!

  const deVendor = buildVendorStashRegex(['max_life', 'ms_20'], 'and', true, 'de');
  assert.equal(deVendor.exceedsLimit, false);
  assert.ok(deVendor.regex.includes('"!verderbt"'));
  assert.ok(deVendor.regex.includes('bewegungsgeschw'));
});

test('Phase 2 session-engine: offline reset, trailing shutdown split, live Div/h delta, currency boundaries, 6-locale log parsing, and Dump Tab fixes', () => {
  // 1) Offline Reset (freezeAtLastLog: true + resetMs > lastLineMs) must clear pre-reset ongoing zone cleanly
  const log = [
    '2026/12/20 20:00:00 100000 1 [INFO Client 100] [SCENE] Set Source [Hideout]',
    '2026/12/20 20:02:00 100120 2 [DEBUG Client 100] Generating level 80 area "MapCrypt" with seed 123',
    '2026/12/20 20:02:01 100121 3 [INFO Client 100] [SCENE] Set Source [Crypt]',
    '2026/12/20 20:05:00 100300 4 [INFO Client 100] : Exile has been slain.',
  ].join('\n');
  const afterReset = parseClientLogLines(log, {
    scope: 'current',
    freezeAtLastLog: true,
    sessionResetAtIso: '2026-12-20T21:00:00',
  });
  assert.equal(afterReset.activeMapRun, null);
  assert.equal(afterReset.totalMapsRun, 0);
  assert.equal(afterReset.sessionDurationSec, 0);

  // 2) Trailing shutdown line >45m later with same PID must NOT wipe the real session
  const logWithShutdown = [
    log,
    '2026/12/20 22:00:00 900000 5 [INFO Client 100] [Engine] Shutdown complete',
  ].join('\n');
  const keptSession = parseClientLogLines(logWithShutdown, {
    scope: 'current',
    freezeAtLastLog: true,
  });
  assert.equal(keptSession.totalMapsRun, 1);

  // 3) Live computeSessionProfitSummary accounts for live elapsed time since parse (no Div/h freeze!)
  const parsed = parseClientLogLines(log, {
    scope: 'current',
    nowMs: new Date('2026-12-20T20:10:00').getTime(),
  });
  // Session parsed at 20:10 (600s elapsed), now liveSessionSec = 1200s (+600s non-AFK delta) -> map time becomes 480 + 600 = 1080s (0.3h)
  const profit = computeSessionProfitSummary(
    parsed,
    new Set(),
    [{ id: 'd1', timestamp: '2026-12-20T20:06:00Z', kind: 'drop', label: 'Divine Orb', amount: 1, currency: 'divine' }],
    { exaltedPerDivine: 200, chaosPerDivine: 25 },
    1200
  );
  assert.ok(profit.divPerHour > 2.5 && profit.divPerHour < 4.5);

  // 4) normalizeTradeCurrency word boundaries + rejects shards & tiered orbs
  assert.equal(normalizeTradeCurrency('extra'), 'other');
  assert.equal(normalizeTradeCurrency('divination'), 'other');
  assert.equal(normalizeTradeCurrency('Mirror Shard'), 'other');
  assert.equal(normalizeTradeCurrency('Greater Exalted Orb'), 'other');
  assert.equal(normalizeTradeCurrency('Orb of Annulment'), 'annul');
  assert.equal(normalizeTradeCurrency('divine'), 'divine');
  assert.equal(formatClockDuration(Number.NaN), '00:00');
  assert.equal(classifyZoneKind('Versteck des Wächters'), 'hideout');
  assert.equal(classifyZoneKind('Убежище'), 'hideout');

  // 5) Multi-locale Client.txt: German whisper + Russian death + Spanish level-up
  const multiLocaleLog = [
    '2026/12/20 20:00:00 100 1 [INFO Client 9] @Von Käufer: Hi, ich möchte deinen Gegenstand "Storm Ring" gelistet für 2 Göttliche Sphäre in Conquerors of Wraeclast kaufen (Truhenfach "Sell"; Position: links 1, oben 1)',
    '2026/12/20 20:01:00 160 2 [INFO Client 9] : Герой был убит.',
    '2026/12/20 20:02:00 220 3 [INFO Client 9] : Campeon (Monk) ahora es nivel 88',
  ].join('\n');
  const mlSession = parseClientLogLines(multiLocaleLog, { scope: 'all', freezeAtLastLog: true });
  assert.equal(mlSession.whispers.length, 1);
  assert.equal(mlSession.whispers[0]?.tradeAmount, 2);
  assert.equal(mlSession.whispers[0]?.tradeCurrency, 'divine');
  assert.equal(mlSession.deathsCount, 1);
  assert.equal(mlSession.levelUpsCount, 1);

  // 6) Dump Tab diff excludes Cut Gems & Foil Uniques, resolves FR Uncut Gem (Niveau 20), avoids ID collisions
  const dumpDiff = diffDumpTabSnapshots(
    'tab_fr',
    [],
    [
      { id: 'u1', name: '', typeLine: "Gemme d'aptitude brute", baseType: 'Uncut Skill Gem', stackSize: 1, frameType: 4, gemLevel: 20 },
      { id: 'c1', name: '', typeLine: 'Spark', baseType: 'Spark', stackSize: 1, frameType: 4, gemLevel: 20 }, // cut gem -> SKIP
      { id: 'f1', name: 'Headhunter', typeLine: 'Heavy Belt', baseType: 'Heavy Belt', stackSize: 1, frameType: 10 }, // foil unique -> SKIP
    ],
    {
      league: 'Conquerors of Wraeclast',
      latestHourTs: 1797501600,
      coreRates: { exaltedPerDivine: 200, chaosPerDivine: 25, exaltedPerChaos: 8 },
      items: [
        { itemId: 'Metadata/Items/Gems/UncutSkillGem20', name: 'Uncut Skill Gem (Level 20)', category: 'Gems', priceInDivine: 1.5, priceInExalted: 300, priceInChaos: 37.5, volume24hDivine: 100, liquidityScore: 80 },
      ],
      spreads: [],
      triangular: [],
    } as unknown as AlvaOverviewPayload
  );
  assert.equal(dumpDiff.pricedItems.length, 1);
  assert.equal(dumpDiff.totalDeltaDivine, 1.5);
  assert.equal(dumpDiff.unpricedItems.length, 0);
});

test('Phase 2 news-engine & build-planner: nested BBCode/HTML entities, weapon-set totalAllocated, and additional_text round-trip', () => {
  // 1) news-engine: nested lists, inline links inside [b], numeric HTML entities, broad patch regex
  const blocks = parseSteamNewsBlocks(
    '[b]Read [url=https://pathofexile2.com]Patch 1.0.2a[/url] notes &mdash; don&#8217;t miss it![/b]\n[list][*]Outer [list][*]Inner item[/list][*]Second[/list]'
  );
  const para = blocks.find((b) => b.kind === 'paragraph');
  assert.ok(para && para.kind === 'paragraph');
  assert.ok(para.spans.some((s) => s.kind === 'link' && s.url === 'https://pathofexile2.com/' && s.text === 'Patch 1.0.2a'));
  assert.ok(para.spans.some((s) => s.text.includes('—') && s.text.includes('’')));
  const list = blocks.find((b) => b.kind === 'list');
  assert.ok(list && list.kind === 'list');
  assert.ok(list.items.length >= 2);

  // 2) build-planner: mutually exclusive Weapon Set 1 + Set 2 not double-counted; additional_text round-trips
  const rawBuild = JSON.stringify({
    name: 'Dual Set Test',
    passives: [
      'n1',
      { id: 'n2', weapon_set: 1 },
      { id: 'n3', weapon_set: 1 },
      { id: 'n4', weapon_set: 2 },
    ],
    inventory_slots: [
      { slot: 'Weapon 1', item_name: 'Bow', notes: 'Main', additional_text: 'Keep swap ready' },
    ],
  });
  const parsedBuild = parseBuildFileJson(rawBuild);
  assert.ok(parsedBuild.build);
  const serialized = serializeBuildFile(parsedBuild.build);
  assert.ok(serialized.includes('"additional_text": "Keep swap ready"'));

  const summary = summarizeBuildPassives(normalizeBuildPassives(parsedBuild.build.passives ?? []), new Map());
  assert.equal(summary.mainSetPoints, 1);
  assert.equal(summary.weaponSet1Points, 2);
  assert.equal(summary.weaponSet2Points, 1);
  assert.equal(summary.totalAllocated, 3); // 1 + max(2, 1) = 3, NOT 4!
});

test('Phase 3C verifier regressions: BBCode flanking [b], resetMs<=lastLineMs, Atlas Idol fragment, FR Soul Core Socketable, inflected tiered currencies, reduced speed negation', () => {
  // 1) BBCode [b] unwrap must NOT span across closing [/b] tags when two [b] blocks flank a [url]
  const spans = parseNewsInlineSpans(
    '[b]Bold intro[/b] plain middle [url=https://www.pathofexile.com/news]Patch Notes[/url] plain tail [b]Bold outro[/b]'
  );
  assert.deepEqual(spans, [
    { kind: 'bold', text: 'Bold intro' },
    { kind: 'text', text: ' plain middle ' },
    { kind: 'link', text: 'Patch Notes', url: 'https://www.pathofexile.com/news' },
    { kind: 'text', text: ' plain tail ' },
    { kind: 'bold', text: 'Bold outro' },
  ]);

  // 2) Offline reset with z.enteredMs < resetMs <= lastLineMs keeps actively-played ongoing zone when PoE2 closes
  const midResetLog = [
    '2026/12/20 10:00:00 100000 1 [INFO Client 77] [SCENE] Set Source [Hideout]',
    '2026/12/20 10:01:00 100060 2 [DEBUG Client 77] Generating level 80 area "MapCrypt" with seed 999',
    '2026/12/20 10:01:01 100061 3 [INFO Client 77] [SCENE] Set Source [Crypt]',
    '2026/12/20 10:04:00 100240 4 [INFO Client 77] : Exile has been slain.',
  ].join('\n');
  const keptMidReset = parseClientLogLines(midResetLog, {
    scope: 'current',
    freezeAtLastLog: true,
    sessionResetAtIso: '2026-12-20T10:02:00',
  });
  assert.ok(keptMidReset.activeMapRun);
  assert.equal(keptMidReset.activeMapRun.zoneName, 'Crypt');

  // 3) Inflected / feminine / ß tiered orbs must NEVER match base Exalted/Divine
  assert.equal(normalizeTradeCurrency('Große Erhabene Sphäre'), 'other');
  assert.equal(normalizeTradeCurrency('Perfekte Göttliche Sphäre'), 'other');
  assert.equal(normalizeTradeCurrency("Orbe d'exaltation majeure"), 'other');
  assert.equal(normalizeTradeCurrency("Orbe d'exaltation parfaite"), 'other');
  assert.equal(normalizeTradeCurrency('Большая сфера возвышения'), 'other');

  // 4) Atlas Fragment "Idol of Estazunti" is NOT classified as Socketable; FR Soul Core IS matched by Class == "Socketable"
  const sockFilter = parseLootFilter(
    [
      'Hide # Hide Socketables',
      '  Class == "Socketable"',
      'Show # Show Map Fragments',
      '  Class "Map Fragments"',
      '  SetFontSize 44',
      '  PlayEffect Orange',
    ].join('\n')
  );
  const atlasAudit = analyzeFilterAgainstAlva(
    sockFilter,
    [
      {
        itemId: 'Metadata/Items/Currency/Atlas/VaalAtlasKey',
        name: 'Idol of Estazunti',
        category: 'Fragments',
        priceInDivine: 0.8,
        priceInExalted: 160,
        priceInChaos: 20,
        volume24hDivine: 100,
        volume1hDivine: 10,
        volumeUnits24h: 120,
        stockHigh: 40,
        stockLow: 20,
        pairCount: 2,
        change24hPct: null,
        change7dPct: null,
        sparkline: [0.8],
        topPairs: [],
      },
    ],
    0.1
  );
  assert.equal(atlasAudit[0]?.status, 'highlighted');

  const frSoulCore = parsePoe2ClipboardItem(
    [
      "Classe d'objet: Noyaux d'âme",
      'Rareté: Objet monétaire',
      "Noyau d'âme d'Atmohua",
    ].join('\n')
  );
  assert.ok(frSoulCore);
  const frCoreSim = simulateFilterForItem(sockFilter, frSoulCore);
  assert.equal(frCoreSim.matched, true);
  assert.equal(frCoreSim.action, 'Hide');

  // 5) compareClipboardItemDeterministic negates "reduced Movement Speed" / "reduced Attack Speed"
  const slowBoots = parsePoe2ClipboardItem(
    [
      'Item Class: Boots',
      'Rarity: Rare',
      'Heavy Boots',
      'Iron Greaves',
      '--------',
      '+60 to maximum Life',
      '10% reduced Movement Speed',
    ].join('\n')
  );
  assert.ok(slowBoots);
  const slowCmp = compareClipboardItemDeterministic(slowBoots, [
    {
      id: 'eq-b',
      slot: 'Boots',
      name: 'Plain Boots',
      baseType: 'Iron Greaves',
      rarity: 'Rare',
      rawText: '',
      mods: ['+60 to maximum Life'],
      implicits: [],
    },
  ]);
  assert.equal(slowCmp.slots[0]?.verdict, 'downgrade');
  assert.ok((slowCmp.slots[0]?.score ?? 0) < 0);
});

test('Core audit fixes: header newline guard, 0,125 EU decimals, multi-predicate filters, zero-amount fixers, currency verdicts, Chance & upgrade apiQuery', () => {
  // 1) extractHeaderNum must NOT eat newlines into next-line digits (Armour: 420\n25% -> 420, not 42025)
  const candChest = parsePoe2ClipboardItem(
    'Item Class: Body Armours\nRarity: Rare\nStrong Vest\nLeather Vest\n--------\nArmour: 600\n--------\n+90 to maximum Life'
  );
  assert.ok(candChest);
  const chestCmp = compareClipboardItemDeterministic(candChest, [
    {
      id: 'eq-chest',
      slot: 'Body Armour',
      rarity: 'Rare',
      name: 'Old Vest',
      baseType: 'Leather Vest',
      rawText: 'Rarity: Rare\nOld Vest\nLeather Vest\nArmour: 420\n25% increased Armour\n+80 to maximum Life',
      mods: ['25% increased Armour', '+80 to maximum Life'],
      implicits: [],
    },
  ]);
  assert.equal(chestCmp.slots[0]?.verdict, 'upgrade');
  assert.ok((chestCmp.slots[0]?.score ?? 0) > 0);

  // 2) EU 3-decimal 0,125 in trade whisper must parse as 0.125 (NOT 125!)
  const euWhisperLog =
    '2026/12/20 12:00:00 100 abc [INFO Client 1] @De Buyer: Bonjour, je souhaiterais acheter votre Ring affiché pour 0,125 Orbe divin dans Conquerors of Wraeclast';
  const euSess = parseClientLogLines(euWhisperLog, { freezeAtLastLog: true });
  assert.equal(euSess.whispers[0]?.tradeAmount, 0.125);
  assert.equal(euSess.whispers[0]?.tradeCurrency, 'divine');

  // 3) Multi-predicate `.filter` range rules (ItemLevel >= 70 + ItemLevel <= 80) + unmodeledPredicates
  const rangeFilter = parseLootFilter(
    [
      'Show # Mid-tier chase',
      '  Class == "Body Armours"',
      '  ItemLevel >= 70',
      '  ItemLevel <= 80',
      '  HasExplicitMod >= 2 "of the"',
      '  SetFontSize 42',
      'Hide # Low-tier',
      '  Class == "Body Armours"',
    ].join('\n')
  );
  assert.deepEqual(rangeFilter.blocks[0]?.itemLevels, ['>= 70', '<= 80']);
  const lowChest = parsePoe2ClipboardItem(
    'Item Class: Body Armours\nRarity: Rare\nLow Vest\nLeather Vest\n--------\nItem Level: 12\n--------\n+5 to maximum Life'
  );
  const midChest = parsePoe2ClipboardItem(
    'Item Class: Body Armours\nRarity: Rare\nMid Vest\nLeather Vest\n--------\nItem Level: 75\n--------\n+50 to maximum Life'
  );
  assert.ok(lowChest && midChest);
  const lowSim = simulateFilterForItem(rangeFilter, lowChest);
  assert.equal(lowSim.action, 'Hide');
  const midSim = simulateFilterForItem(rangeFilter, midChest);
  assert.equal(midSim.action, 'Show');
  assert.deepEqual(midSim.unmodeledPredicates, ['HasExplicitMod >= 2 "of the"']);

  // 4) analyzeTrade2Listings ignores 0-amount unpriced listings for suspectedFixer / fixerCount
  const analysis = analyzeTrade2Listings(
    [
      { id: '0', amount: 0, currency: 'exalted', account: 'a0', indexedAt: '', itemName: 'X' },
      { id: '1', amount: 100, currency: 'exalted', account: 'a1', indexedAt: '', itemName: 'X' },
      { id: '2', amount: 105, currency: 'exalted', account: 'a2', indexedAt: '', itemName: 'X' },
      { id: '3', amount: 110, currency: 'exalted', account: 'a3', indexedAt: '', itemName: 'X' },
      { id: '4', amount: 115, currency: 'exalted', account: 'a4', indexedAt: '', itemName: 'X' },
    ],
    { exaltedPerDivine: 200, chaosPerDivine: 25, exaltedPerChaos: 8 }
  );
  assert.ok(analysis);
  assert.equal(analysis.sampleCount, 4);
  assert.equal(analysis.fixerCount, 0);
  assert.equal(analysis.enrichedListings.find((l) => l.id === '0')?.suspectedFixer, undefined);

  // 5) computeItemDecisionVerdict treats currency.* subtypes with Normal rarity as liquid currency
  const soulCore = parsePoe2ClipboardItem(
    'Item Class: Soul Cores\nRarity: Normal\nSoul Core of Azcapa\n--------\n+10% to Spirit'
  );
  assert.ok(soulCore);
  const scVerdict = computeItemDecisionVerdict({
    parsed: soulCore,
    alvaValueDivine: 0.5,
    alvaValueExalted: 100,
  });
  assert.equal(scVerdict?.action, 'sell');
  assert.equal(scVerdict?.badgeEn, 'SELL / LIQUID');

  // 6) Orb of Chance live Alva pricing in both tradePriceToDivine and convertPriceToDivine
  const chanceOverview = {
    league: 'Conquerors of Wraeclast',
    latestHourTs: 1,
    hoursIncluded: 1,
    coreRates: { exaltedPerDivine: 300, chaosPerDivine: 30, exaltedPerChaos: 10 },
    items: [
      {
        itemId: CORE_CURRENCY_IDS.chance,
        name: 'Orb of Chance',
        category: 'Currency',
        priceInDivine: 0.02,
        priceInExalted: 6,
        priceInChaos: 0.6,
        volume24hDivine: 50,
        volume1hDivine: 5,
        volumeUnits24h: 2500,
        stockHigh: 500,
        stockLow: 200,
        change24hPct: 0,
        change7dPct: 0,
        pairCount: 2,
        sparkline: [],
      },
    ],
    spreads: [],
    triangular: [],
  } as AlvaOverviewPayload;
  assert.equal(tradePriceToDivine(5, 'chance', chanceOverview), 0.1);
  assert.equal(convertPriceToDivine(5, 'chance', null, chanceOverview).divine, 0.1);

  // 7) buildUpgradeAdvice forwards alvaRates.exaltedPerDivine & exposes apiQuery (no weight group)
  const bootsRating = rateEquippedItem(
    { slot: 'Boots', id: 'b1', rarity: 'Rare', name: 'Old Boots', baseType: 'Iron Greaves', rawText: '', mods: ['+20 to maximum Life'], implicits: [] },
    80
  );
  const advice = buildUpgradeAdvice(
    [bootsRating],
    { Life: 2000, FireResist: 75, ColdResist: 75, LightningResist: 75 },
    80,
    'Conquerors of Wraeclast',
    2,
    { exaltedPerDivine: 300, chaosPerDivine: 30, exaltedPerChaos: 10 }
  );
  assert.ok(advice[0]);
  const priceCap = (
    advice[0].tradeQuery as { query: { filters: { trade_filters: { filters: { price: unknown } } } } }
  ).query.filters.trade_filters.filters.price;
  assert.deepEqual(priceCap, { max: 600 });
  assert.ok(advice[0].apiQuery);
  assert.equal(JSON.stringify(advice[0].apiQuery).includes('"type":"weight"'), false);
});

test('6-locale parity matrix (EN/FR/DE/ES/RU/PT): currency plurals, whispers, waystones, mod tags, weapon DPS & research slugs', () => {
  // 1) Plural & inflected currency names across locales
  const pluralCases: Array<[string, string]> = [
    ['Divine Orbs', 'divine'],
    ['Exalted Orbs', 'exalted'],
    ['Orbes divins', 'divine'],
    ['Orbes exaltés', 'exalted'],
    ['Göttlichen Sphären', 'divine'],
    ['Erhabenen Sphären', 'exalted'],
    ['Orbes divinos', 'divine'],
    ['Orbes exaltados', 'exalted'],
    ['Orbes divinas', 'divine'],
    ['Miroirs de Kalandra', 'mirror'],
    ['Божественных сфер', 'divine'],
  ];
  for (const [raw, expected] of pluralCases) {
    assert.equal(normalizeTradeCurrency(raw), expected, `Failed plural currency "${raw}"`);
  }

  // 2) DE whisper without trailing "kaufen" + FR multi-orb whisper
  const multiLog = [
    '2026/12/20 12:00:00 100 abc [INFO Client 1] @Von Käufer: Hi, ich möchte deinen Ring gelistet für 2 Göttlichen Sphären in Conquerors of Wraeclast',
    '2026/12/20 12:01:00 100 abc [INFO Client 1] @De Acheteur: Bonjour, je souhaiterais acheter votre Arc affiché pour 3 Orbes divins dans Conquerors of Wraeclast',
  ].join('\n');
  const logSummary = parseClientLogLines(multiLog, { freezeAtLastLog: true });
  assert.equal(logSummary.whispers.length, 2);
  const deW = logSummary.whispers.find((w) => w.player === 'Käufer');
  const frW = logSummary.whispers.find((w) => w.player === 'Acheteur');
  assert.equal(deW?.isTrade, true);
  assert.equal(deW?.tradeCurrency, 'divine');
  assert.equal(deW?.tradeAmount, 2);
  assert.equal(frW?.isTrade, true);
  assert.equal(frW?.tradeCurrency, 'divine');
  assert.equal(frW?.tradeAmount, 3);

  // 3) 6-locale Waystone Radar juice extraction, localized Note skipping, and PT/ES/RU hazards
  const wsCases: Array<{
    loc: string;
    raw: string;
    expectedRarity: number;
    expectedPack: number;
    expectedHazard: string;
  }> = [
    {
      loc: 'de',
      raw: 'Gegenstandsklasse: Wegsteine\nSeltenheit: Selten\nMap\nWegstein (Stufe 15)\n--------\nWegsteinstufe: 15\nGegenstandsseltenheit: +85%\nMonstergruppengröße: +30%\n--------\nMonster durchdringen 25% Elementarwiderstand\n--------\nNotiz: ~price 10 exalted (Players are Cursed with Temporal Chains)',
      expectedRarity: 85,
      expectedPack: 30,
      expectedHazard: 'ele_pen',
    },
    {
      loc: 'es',
      raw: 'Clase de objeto: Piedras de vía\nRareza: Raro\nMapa\nPiedra de vía (Grado 15)\n--------\nGrado de piedra de vía: 15\nRareza de objetos: +70%\nTamaño de grupo: +22%\n--------\nLos jugadores tienen 40% menor umbral de aturdimiento\n--------\nNota: ~price 5 exalted (Monsters Penetrate Elemental Resistances)',
      expectedRarity: 70,
      expectedPack: 22,
      expectedHazard: 'ailment_thresh',
    },
    {
      loc: 'pt',
      raw: 'Classe do Item: Pedras de via\nRaridade: Raro\nMapa\nPedra de via (Grau 15)\n--------\nGrau da Pedra de Via: 15\nRaridade de itens: +90%\nTamanho do grupo: +25%\n--------\nMonstros têm 30% de chance de acerto crítico aumentada\n--------\nNota: ~price 5 exalted (Monsters Penetrate Elemental Resistances)',
      expectedRarity: 90,
      expectedPack: 25,
      expectedHazard: 'crit_multi',
    },
    {
      loc: 'ru',
      raw: 'Класс предмета: Путевые камни\nРедкость: Редкий\nКарта\nПутевой камень (Уровень 15)\n--------\nУровень путевого камня: 15\nРедкость предметов: +65%\nРазмер групп монстров: +18%\n--------\nУ игроков на 35% меньше порог оглушения\n--------\nПримечание: ~price 5 exalted (Monsters Penetrate Elemental Resistances)',
      expectedRarity: 65,
      expectedPack: 18,
      expectedHazard: 'ailment_thresh',
    },
  ];
  for (const tc of wsCases) {
    const parsedWs = parsePoe2ClipboardItem(tc.raw);
    assert.ok(parsedWs, `Failed to parse ${tc.loc} waystone`);
    const ev = evaluateWaystoneItem(parsedWs, 'es_ci');
    assert.equal(ev.juice.itemRarityPct, tc.expectedRarity, `${tc.loc} rarity`);
    assert.equal(ev.juice.packSizePct, tc.expectedPack, `${tc.loc} packSize`);
    const allHitIds = [...ev.fatalHits, ...ev.warnHits, ...ev.safeNotes].map((h) => h.modId);
    assert.ok(allHitIds.includes(tc.expectedHazard), `${tc.loc} missing hazard ${tc.expectedHazard}`);
    assert.equal(allHitIds.includes('temp_chains'), false, `${tc.loc} leaked Note section`);
    if (tc.expectedHazard !== 'ele_pen') {
      assert.equal(allHitIds.includes('ele_pen'), false, `${tc.loc} leaked Note section`);
    }
  }

  // 4) ES/PT mod suffix tags: (runa), (fracturada), (fraturada), (profanada), (implícita)
  const esItem = parsePoe2ClipboardItem(
    [
      'Clase de objeto: Anillos',
      'Rareza: Raro',
      'Anillo de Prueba',
      'Anillo de oro',
      '--------',
      '+20 a la vida máxima (implícita)',
      '--------',
      '+15% a la resistencia al fuego (runa)',
      '+90 a la vida máxima (fracturada)',
      '+30% a la resistencia al hielo (profanada)',
    ].join('\n')
  );
  assert.ok(esItem);
  assert.deepEqual(
    esItem.mods.map((m) => m.kind),
    ['implicit', 'rune', 'fractured', 'desecrated']
  );

  // 5) buildItemResearchLinks resolves French catalog name ("Orbe divin") to canonical English slug ("Divine_Orb")
  const frDivine = parsePoe2ClipboardItem(
    "Classe d'objet: Objets monétaires empilables\nRareté: Objet monétaire\nOrbe divin\n--------\nTaille de pile: 1/20"
  );
  assert.ok(frDivine);
  const links = buildItemResearchLinks(frDivine, 'fr');
  assert.equal(links.wikiUrl, 'https://www.poe2wiki.net/wiki/Divine_Orb');
  assert.equal(links.poe2dbUrl, 'https://poe2db.tw/fr/Divine_Orb');

  // 6) buildWeightedSlotUpgradeQuery extracts weapon DPS floor from DE localized equipped weapon
  const deWpn = {
    id: 'w-de',
    slot: 'Weapon 1',
    rarity: 'Rare',
    name: 'Schwert',
    baseType: 'Broad Greatsword',
    rawText: 'Physischer Schaden: 200-400\nAngriffe pro Sekunde: 1,50',
    mods: [],
    implicits: [],
  };
  const deQ = buildWeightedSlotUpgradeQuery(
    { slot: 'Weapon 1', trade2Category: 'weapon.twosword', baseType: 'Broad Greatsword' },
    { Life: 2000 },
    85,
    'Conquerors of Wraeclast',
    3,
    null,
    'dps',
    'de',
    [deWpn],
    250
  );
  const eqFilters = (
    deQ.tradeQuery as { query: { filters: { equipment_filters?: { filters?: { pdps?: { min: number } } } } } }
  ).query.filters.equipment_filters?.filters;
  assert.equal(eqFilters?.pdps?.min, Math.floor(450 * 0.9));
});

test('PoB2-weighted smart mod auto-select prioritizes active build high-weight affixes', () => {
  const sampleRing = [
    'Item Class: Rings',
    'Rarity: Rare',
    'Storm Band',
    'Sapphire Ring',
    '--------',
    'Item Level: 82',
    '--------',
    '+65 to maximum Life',
    '+18% increased Cast Speed',
    '+28% increased Spell Damage',
    '+35 to maximum Mana',
    '+22 to Strength',
    '+18 to Accuracy Rating',
  ].join('\n');
  const parsed = parsePoe2ClipboardItem(sampleRing);
  assert.ok(parsed);
  const index = buildTrade2StatIndex([
    { id: 'explicit.stat_life', text: '+# to maximum Life', group: 'explicit' },
    { id: 'explicit.stat_cast', text: '#% increased Cast Speed', group: 'explicit' },
    { id: 'explicit.stat_spell', text: '#% increased Spell Damage', group: 'explicit' },
    { id: 'explicit.stat_mana', text: '+# to maximum Mana', group: 'explicit' },
    { id: 'explicit.stat_str', text: '+# to Strength', group: 'explicit' },
    { id: 'explicit.stat_acc', text: '+# to Accuracy Rating', group: 'explicit' },
  ]);

  const casterWeights = {
    probes: {
      castSpeed: { dpsPct: 6.5, ehpPct: 0 },
      spellDamage: { dpsPct: 5.2, ehpPct: 0 },
      life: { dpsPct: 0, ehpPct: 4.0 },
      mana: { dpsPct: 0.4, ehpPct: 0 },
    },
  };

  const matched = matchItemModsToTrade2Stats(parsed, index, {
    maxAutoEnable: 3,
    pob2StatWeights: casterWeights,
  });
  const enabledIds = matched.filter((m) => m.enabled).map((m) => m.statId);
  assert.equal(enabledIds.length, 3);
  assert.ok(enabledIds.includes('explicit.stat_cast'), 'Cast Speed should be prioritized');
  assert.ok(enabledIds.includes('explicit.stat_spell'), 'Spell Damage should be prioritized');
  assert.ok(enabledIds.includes('explicit.stat_life'), 'Life should be prioritized');
  const castMod = matched.find((m) => m.statId === 'explicit.stat_cast');
  assert.ok(castMod?.pob2WeightPct && castMod.pob2WeightPct > 5);
  assert.ok(castMod?.autoReason?.includes('PoB2'));
});

test('GGG PoE2 1.0.0 veiledMods and forgemarked listing reconstruction for PoB2 & Sniper', () => {
  // 1) Item with veiledMods + explicitMods + forgemarked=true reconstructs all mods cleanly
  const text = synthesizePob2ItemTextFromTrade2Listing(
    {
      id: 'v10-listing-1',
      amount: 3,
      currency: 'divine',
      account: 'ExileForge',
      indexedAt: '2026-12-28T12:00:00Z',
      itemName: 'Doom Crown Greathelm',
      baseType: 'Greathelm',
      rarity: 'Rare',
      itemLevel: 82,
      forgemarked: true,
      explicitMods: ['+98 to maximum Life'],
      veiledMods: [
        '+25% to [Resistances|Fire and Chaos Resistance]',
        'Veiled Suffix (veiled)',
      ],
    },
    'armour.helmet'
  );
  assert.ok(text, 'listing with veiledMods must reconstruct item text');
  assert.ok(text.includes('Item Class: Helmets'));
  assert.ok(text.includes('+98 to maximum Life'));
  assert.ok(text.includes('+25% to Fire and Chaos Resistance (veiled)'));
  assert.ok(
    text.includes('Veiled Suffix (veiled)') && !text.includes('(veiled) (veiled)'),
    'must not double-tag veiled suffix'
  );
  assert.equal(text.includes('Forgemarked'), false, 'must not inject non-PoB2 footer line');

  // 2) Item with ONLY veiledMods still passes mod presence check (never dropped to null!)
  const veiledOnly = synthesizePob2ItemTextFromTrade2Listing(
    {
      id: 'v10-listing-2',
      amount: 1,
      currency: 'divine',
      account: 'ExileVeil',
      indexedAt: '2026-12-28T12:05:00Z',
      itemName: 'Veiled Band Sapphire Ring',
      baseType: 'Sapphire Ring',
      rarity: 'Rare',
      veiledMods: ['+18% increased Cast Speed'],
    },
    'accessory.ring'
  );
  assert.ok(veiledOnly, 'veiledMods-only listing must not return null');
  assert.ok(veiledOnly.includes('+18% increased Cast Speed (veiled)'));
});

test('convertPob2DetailToNativeBuild produces strictly valid PoE2 1.0 .build with tree filtering, weapon sets, skills & gear', () => {
  const miniTree: CompactSkillTree = {
    version: 'poe2-1.0',
    bounds: { minX: -500, minY: -500, maxX: 500, maxY: 500 },
    classes: [
      {
        index: 2,
        name: 'Ranger',
        baseStr: 7,
        baseDex: 15,
        baseInt: 7,
        ascendancies: [
          { id: 'Ranger1', name: 'Deadeye' },
          { id: 'Ranger3', name: 'Pathfinder' },
        ],
      },
    ],
    nodes: [
      { skill: '100', id: 'ranger_start', name: 'Ranger Start', kind: 'classStart', x: 0, y: 0, stats: [], out: ['200'] },
      { skill: '200', id: 'finesse_notable', name: 'Finesse', kind: 'notable', x: 50, y: 0, stats: ['12% increased Attack Speed'], out: ['300'] },
      { skill: '300', id: 'bow_mastery_1', name: 'Bow Mastery', kind: 'notable', x: 100, y: 0, stats: ['20% increased Bow Damage'], out: [] },
      { skill: '400', id: 'swap_spear_1', name: 'Spear Mastery', kind: 'notable', x: 100, y: 50, stats: ['20% increased Spear Damage'], out: [] },
    ],
  };

  const detail: Pob2BuildDetail = {
    path: 'C:/Builds/LA_Deadeye.xml',
    name: 'LA Deadeye / Endgame *1.0*',
    className: 'Ranger',
    ascendancy: 'deadeye',
    level: 94,
    mainSocketGroup: 1,
    activeWeaponSet: 1,
    stats: {
      FullDPS: 425000,
      TotalEHP: 48500,
      Life: 2450,
      EnergyShield: 1120,
      Spirit: 160,
      FireResist: 75,
      ColdResist: 75,
      LightningResist: 75,
      ChaosResist: 42,
    },
    items: [
      {
        slot: 'Weapon 1',
        id: '1',
        rarity: 'Rare',
        name: 'Storm Wing',
        baseType: 'Dualstring Bow',
        rawText: '',
        itemLevel: 82,
        mods: ['+4 to Level of all Projectile Skills', '180% increased Physical Damage'],
        implicits: ['Bow Attacks fire an additional Arrow'],
      },
      {
        slot: 'Weapon 2',
        id: '2',
        rarity: 'Rare',
        name: 'Viper Quiver',
        baseType: 'Primed Quiver',
        rawText: '',
        mods: ['+2 to Level of all Projectile Skills'],
        implicits: [],
      },
      {
        slot: 'Weapon 1 Swap',
        id: '3',
        rarity: 'Unique',
        name: 'Tangletongue',
        baseType: 'Forked Spear',
        rawText: '',
        mods: ['+15% to Critical Hit Chance'],
        implicits: [],
      },
      {
        slot: 'Flask 1',
        id: '4',
        rarity: 'Magic',
        name: 'Ultimate Life Flask',
        baseType: 'Ultimate Life Flask',
        rawText: '',
        mods: ['Instant Recovery'],
        implicits: [],
      },
    ],
    localChangesCount: 0,
    passives: [
      'ranger_start',
      200, // numeric skill hash resolves -> finesse_notable
      { id: '300', weaponSet: 1, note: 'Bow set' },
      'unknown_hash_99999', // must be filtered out and counted in passivesSkipped
      '', // empty must be skipped
    ],
    weaponSet1Passives: ['200'], // upgrades finesse_notable to weapon_set: 1 without duplicating!
    weaponSet2Passives: [400, 999999], // 400 maps -> swap_spear_1 (ws2); 999999 skipped
    skills: [
      {
        label: 'Clear',
        slot: 'Weapon 1',
        enabled: true,
        gems: [
          { name: 'Lightning Arrow', level: 20, quality: 20, enabled: true, isSupport: false },
          { name: 'Martial Tempo', enabled: true, isSupport: true },
          { name: 'Primal Armament', enabled: true, isSupport: true },
          { name: 'Disabled Support', enabled: false, isSupport: true },
        ],
      },
      {
        activeSkill: 'Lightning Rod',
        supportGems: ['Scattershot', 'Scattershot', 'Lightning Infusion'],
      },
      {
        label: 'Disabled Group',
        enabled: false,
        activeSkill: 'Ice Shot',
        supportGems: ['Cold Infusion'],
      },
      'Herald of Thunder',
    ],
  };

  const converted = convertPob2DetailToNativeBuild(detail, miniTree);
  assert.equal(converted.filename, 'LA Deadeye _ Endgame _1.0_.build');
  assert.equal(converted.build.ascendancy, 'Deadeye');
  assert.equal(converted.stats.passivesMapped, 4);
  assert.equal(converted.stats.passivesSkipped, 3); // unknown_hash_99999, '', 999999
  assert.equal(converted.stats.skillsMapped, 3);

  // Verify weapon sets preserved and numeric skill hashes resolved to canonical node IDs
  const normPassives = normalizeBuildPassives(converted.build.passives);
  assert.deepEqual(
    normPassives.map((p) => [p.id, p.weaponSet]),
    [
      ['ranger_start', 0],
      ['finesse_notable', 1],
      ['bow_mastery_1', 1],
      ['swap_spear_1', 2],
    ]
  );

  // Verify skills + deduped enabled supports
  const firstSkill = converted.build.skills?.[0];
  assert.ok(firstSkill && typeof firstSkill === 'object');
  assert.equal(firstSkill.id, 'Lightning Arrow');
  assert.deepEqual(firstSkill.support_skills, ['Martial Tempo', 'Primal Armament']);
  const secondSkill = converted.build.skills?.[1];
  assert.ok(secondSkill && typeof secondSkill === 'object');
  assert.equal(secondSkill.id, 'Lightning Rod');
  assert.deepEqual(secondSkill.support_skills, ['Scattershot', 'Lightning Infusion']);

  // Verify PoB2 slots mapped to official POE2_INVENTORY_SLOTS and Flask 1 routed to description
  assert.deepEqual(
    converted.build.inventory_slots?.map((s) => s.slot),
    ['Weapon 1', 'Offhand 1', 'Weapon 2']
  );
  assert.ok(converted.build.description?.includes('Level 94 · Ranger · Deadeye'));
  assert.ok(converted.build.description?.includes('425,000'));
  assert.ok(converted.build.description?.includes('Flask 1: Ultimate Life Flask'));

  // Strict schema compliance: 0 validation errors against miniTree AND round-trip parse
  const validation = validateNativeBuild(converted.build, miniTree);
  assert.equal(validation.valid, true, `Unexpected validation errors: ${validation.errors.join('; ')}`);
  assert.deepEqual(validation.errors, []);

  const roundTrip = parseBuildFileJson(serializeBuildFile(converted.build));
  assert.deepEqual(roundTrip.errors, []);
  assert.ok(roundTrip.build);

  // Unascended / invalid PoE1 ascendancy & null tree fallback
  const unascended = convertPob2DetailToNativeBuild(
    {
      path: 'C:/Builds/CON.xml',
      name: 'CON',
      className: 'Witch',
      ascendancy: 'Necromancer', // PoE1 ascendancy -> must be omitted!
      level: 45,
      mainSocketGroup: 1,
      activeWeaponSet: 1,
      stats: {},
      items: [],
      localChangesCount: 0,
      passives: ['custom_node_1', '   '],
    },
    null
  );
  assert.equal(unascended.filename, 'CON_build.build');
  assert.equal(unascended.build.ascendancy, undefined);
  assert.equal(unascended.stats.passivesMapped, 1);
  assert.equal(unascended.stats.passivesSkipped, 1);
  assert.equal(validateNativeBuild(unascended.build).valid, true);

  // validateNativeBuild catches schema violations cleanly
  const invalidBuild: NativePoe2Build = {
    name: '',
    ascendancy: 'Necromancer',
    link: 'javascript:alert(1)',
    passives: ['ranger_start', 'ranger_start', 'not_in_tree'],
    inventory_slots: [{ slot: 'Flask 1', item_name: 'Bad Slot' }],
  };
  const badCheck = validateNativeBuild(invalidBuild, miniTree);
  assert.equal(badCheck.valid, false);
  assert.ok(badCheck.errors.length >= 5);
});
