import test from 'node:test';
import assert from 'node:assert/strict';
import { MCP_TOOLS, handleJsonRpcMessage } from '../server.js';

test('MCP server exposes all 17 PoE2 Nexus tools and handles initialize / ping / unknown method', async () => {
  const init = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  assert.ok(init?.result);
  assert.equal((init.result as { serverInfo: { name: string } }).serverInfo.name, 'poe2-nexus-mcp');

  const list = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const tools = (list?.result as { tools: typeof MCP_TOOLS }).tools;
  assert.equal(tools.length, 17);

  const ping = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 3, method: 'ping' });
  assert.deepEqual(ping?.result, {});

  const notif = await handleJsonRpcMessage({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(notif, null);

  const unknown = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 4, method: 'nope/method' });
  assert.equal(unknown?.error?.code, -32601);
});

test('MCP tools execute parse, rating, upgrade advice, regex, and translation verification accurately', async () => {
  const parseRes = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 10,
    method: 'tools/call',
    params: {
      name: 'poe2_price_parse',
      arguments: {
        itemText:
          'Gegenstandsklasse: Brustpanzer\nSeltenheit: Selten\nStahlhaut\nPlattenpanzer\n--------\n+100 to maximum Life',
      },
    },
  });
  const parseBody = JSON.parse(
    (parseRes?.result as { content: Array<{ text: string }> }).content[0].text
  );
  assert.equal(parseBody.ok, true);
  assert.equal(parseBody.item.clientLocale, 'de');
  assert.equal(parseBody.item.rarity, 'Rare');

  const verifyBad = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 11,
    method: 'tools/call',
    params: {
      name: 'poe2_verify_translation',
      arguments: {
        originalText: '+106 zu maximalem Leben',
        translatedText: '+109 to maximum Life',
      },
    },
  });
  const badBody = JSON.parse(
    (verifyBad?.result as { content: Array<{ text: string }> }).content[0].text
  );
  assert.equal(badBody.ok, false);
  assert.deepEqual(badBody.missing, ['106']);

  const rateRes = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 12,
    method: 'tools/call',
    params: {
      name: 'poe2_rate_item',
      arguments: {
        slot: 'Boots',
        characterLevel: 35,
        mods: [
          '+60 to maximum Life',
          '25% increased Movement Speed',
          '+22% to Fire Resistance',
          '+10% increased Light Radius',
        ],
      },
    },
  });
  const rateBody = JSON.parse(
    (rateRes?.result as { content: Array<{ text: string }> }).content[0].text
  );
  assert.equal(rateBody.ok, true);
  assert.equal(rateBody.rating.targetGoodMods, 4);
  assert.equal(rateBody.rating.unmeasuredCount, 1);

  const upgRes = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 13,
    method: 'tools/call',
    params: {
      name: 'poe2_upgrade_advice',
      arguments: {
        slot: 'Boots',
        characterLevel: 76,
        budgetDivine: 3,
        locale: 'fr',
        mods: ['+70 to maximum Life', '25% increased Movement Speed', '+30% to Cold Resistance'],
        stats: { FireResist: 75, ColdResist: 75, LightningResist: 75 },
      },
    },
  });
  const upgBody = JSON.parse(
    (upgRes?.result as { content: Array<{ text: string }> }).content[0].text
  );
  assert.equal(upgBody.ok, true);
  assert.equal(upgBody.advice.verdict, 'wait');
  assert.equal(upgBody.advice.waitLevels, 2);
  assert.ok(upgBody.advice.tradeSearchUrl.startsWith('https://fr.pathofexile.com/trade2/search/'));
});

test('MCP server validates JSON-RPC framing, notifications, SSRF allowlist, and all remaining tools', async () => {
  // Invalid JSON-RPC payloads must not throw
  assert.equal((await handleJsonRpcMessage(null))?.error?.code, -32600);
  assert.equal((await handleJsonRpcMessage([]))?.error?.code, -32600);
  assert.equal((await handleJsonRpcMessage({ jsonrpc: '1.0', id: 1, method: 'ping' }))?.error?.code, -32600);
  assert.equal((await handleJsonRpcMessage({ jsonrpc: '2.0', id: {}, method: 'ping' }))?.error?.code, -32600);

  // Notifications must return null even for ping / tools/list
  assert.equal(await handleJsonRpcMessage({ jsonrpc: '2.0', method: 'ping' }), null);
  assert.equal(await handleJsonRpcMessage({ jsonrpc: '2.0', method: 'tools/list' }), null);

  // Empty verify_translation rejected
  const emptyVerify = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 20,
    method: 'tools/call',
    params: { name: 'poe2_verify_translation', arguments: {} },
  });
  assert.equal((emptyVerify?.result as { isError: boolean }).isError, true);

  // Path traversal league rejected
  const badLeague = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 21,
    method: 'tools/call',
    params: { name: 'poe2_trade2_url', arguments: { slot: 'Boots', characterLevel: 80, league: '..' } },
  });
  assert.equal((badLeague?.result as { isError: boolean }).isError, true);

  // Waystone eval + regex
  const wsEval = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 22,
    method: 'tools/call',
    params: {
      name: 'poe2_waystone_eval',
      arguments: {
        itemText:
          'Item Class: Waystones\nRarity: Rare\nDeadly Map\nWaystone (Tier 15)\n--------\nWaystone Tier: 15\n--------\nPlayers have -12% to all Maximum Resistances',
        archetype: 'hc_safe',
      },
    },
  });
  assert.equal((wsEval?.result as { isError: boolean }).isError, false);

  const wsRegex = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 23,
    method: 'tools/call',
    params: { name: 'poe2_waystone_regex', arguments: { minTier: 15, avoidIds: ['minus_max_res'] } },
  });
  assert.equal((wsRegex?.result as { isError: boolean }).isError, false);

  // Filter lint & session parse & trade2 url
  const fl = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 24,
    method: 'tools/call',
    params: { name: 'poe2_filter_lint', arguments: { filterText: 'Show\n  BaseType "Mirror of Kalandra"\n  SetFontSize 45' } },
  });
  assert.equal((fl?.result as { isError: boolean }).isError, false);

  const sp = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 25,
    method: 'tools/call',
    params: { name: 'poe2_session_parse', arguments: { logText: '2026/12/20 10:00:00 123 abc [INFO Client 1] : You have entered The Hideout.' } },
  });
  assert.equal((sp?.result as { isError: boolean }).isError, false);

  const t2 = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 26,
    method: 'tools/call',
    params: { name: 'poe2_trade2_url', arguments: { slot: 'Boots', characterLevel: 80, locale: 'en' } },
  });
  assert.equal((t2?.result as { isError: boolean }).isError, false);

  // SSRF allowlist rejects arbitrary https host before network call
  const prevUrl = process.env.POE2_NEXUS_WORKER_URL;
  process.env.POE2_NEXUS_WORKER_URL = 'https://evil.example.internal';
  try {
    const alva = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 27,
      method: 'tools/call',
      params: { name: 'poe2_alva_overview', arguments: {} },
    });
    assert.equal((alva?.result as { isError: boolean }).isError, true);

    const war = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 28,
      method: 'tools/call',
      params: { name: 'poe2_war_map_latest', arguments: {} },
    });
    assert.equal((war?.result as { isError: boolean }).isError, true);
  } finally {
    if (prevUrl === undefined) delete process.env.POE2_NEXUS_WORKER_URL;
    else process.env.POE2_NEXUS_WORKER_URL = prevUrl;
  }

  // Invalid hours rejected
  const badHours = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 29,
    method: 'tools/call',
    params: { name: 'poe2_alva_overview', arguments: { hours: 999 } },
  });
  assert.equal((badHours?.result as { isError: boolean }).isError, true);
});

test('MCP server Phase 2 tools & security hardening (6 new tools + strict validations + embedded creds rejection)', async () => {
  const parseToolJson = (res: unknown) =>
    JSON.parse(((res as { result: { content: Array<{ text: string }> } }).result.content[0]!).text);

  // 1) poe2_craft_plan
  const craftRes = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 30,
    method: 'tools/call',
    params: {
      name: 'poe2_craft_plan',
      arguments: {
        itemText:
          'Item Class: Amulets\nRarity: Magic\nAstral Amulet of the Titan\n--------\nItem Level: 82\n--------\n{ Suffix Modifier "of the Titan" (Tier: 1) }\n+35 to Strength',
      },
    },
  });
  assert.equal((craftRes?.result as { isError: boolean }).isError, false);
  const craftBody = parseToolJson(craftRes);
  assert.equal(craftBody.ok, true);
  assert.ok(craftBody.plan?.steps?.some((s: { id: string }) => s.id === 'augment-magic'));

  // 2) poe2_item_verdict
  const verdictRes = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 31,
    method: 'tools/call',
    params: {
      name: 'poe2_item_verdict',
      arguments: {
        itemText: 'Item Class: Rings\nRarity: Rare\nGold Loop\nGold Ring\n--------\n+90 to maximum Life\n+40% to Fire Resistance',
        marketMedianDivine: 2.5,
      },
    },
  });
  assert.equal((verdictRes?.result as { isError: boolean }).isError, false);
  const verdictBody = parseToolJson(verdictRes);
  assert.equal(verdictBody.ok, true);
  assert.ok(typeof verdictBody.verdict?.action === 'string');

  // 3) poe2_translate_pob2
  const transRes = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 32,
    method: 'tools/call',
    params: {
      name: 'poe2_translate_pob2',
      arguments: {
        itemText:
          'Classe d\'objet: Anneaux\nRareté: Rare\nBoucle d\'Or\nAnneau d\'or\n--------\n+85 à la Vie maximale',
        statEntries: [
          { id: 'explicit.stat_3299347043', text: '+# to maximum Life', group: 'explicit', locale: 'en' },
          { id: 'explicit.stat_3299347043', text: '+# à la Vie maximale', group: 'explicit', locale: 'fr' },
        ],
      },
    },
  });
  assert.equal((transRes?.result as { isError: boolean }).isError, false);
  const transBody = parseToolJson(transRes);
  assert.equal(transBody.ok, true);
  assert.ok(transBody.translation?.translatedText.includes('+85 to maximum Life'));

  // 4) poe2_filter_audit_alva (audit + override + live simulateItemText)
  const filterRes = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 33,
    method: 'tools/call',
    params: {
      name: 'poe2_filter_audit_alva',
      arguments: {
        filterText: 'Show # Currency\n  Class == "Stackable Currency"\n  SetFontSize 45\n  PlayEffect Red\nHide # Hide Boots\n  Class == "Boots"',
        alvaItems: [
          { itemId: 'Metadata/Items/Currency/CurrencyDivine', name: 'Divine Orb', category: 'Currency', priceInDivine: 1 },
        ],
        simulateItemText: 'Item Class: Boots\nRarity: Rare\nBad Boots\nIron Greaves\n--------\n+10 to maximum Life',
      },
    },
  });
  assert.equal((filterRes?.result as { isError: boolean }).isError, false);
  const filterBody = parseToolJson(filterRes);
  assert.equal(filterBody.ok, true);
  assert.equal(filterBody.simulation?.action, 'Hide');

  // 5) poe2_vendor_regex
  const vendorRes = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 34,
    method: 'tools/call',
    params: {
      name: 'poe2_vendor_regex',
      arguments: { includeIds: ['ms_30', 'ele_res'], mode: 'or', excludeCorrupted: true, locale: 'fr' },
    },
  });
  assert.equal((vendorRes?.result as { isError: boolean }).isError, false);
  const vendorBody = parseToolJson(vendorRes);
  assert.equal(vendorBody.ok, true);
  assert.equal(vendorBody.result?.exceedsLimit, false);
  assert.ok(vendorBody.result?.regex.includes('"!corrompu"'));

  // 6) poe2_meta_builds
  const metaRes = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 35,
    method: 'tools/call',
    params: { name: 'poe2_meta_builds', arguments: { tier: 'S' } },
  });
  assert.equal((metaRes?.result as { isError: boolean }).isError, false);
  const metaBody = parseToolJson(metaRes);
  assert.equal(metaBody.ok, true);
  assert.ok(Array.isArray(metaBody.builds) && metaBody.builds.length > 0);
  assert.ok(Array.isArray(metaBody.hubs) && metaBody.hubs.length > 0);

  // 7) poe2_waystone_eval rejects invalid archetype strictly
  const badArch = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 36,
    method: 'tools/call',
    params: {
      name: 'poe2_waystone_eval',
      arguments: {
        itemText: 'Item Class: Waystones\nRarity: Rare\nMap\nWaystone (Tier 15)',
        archetype: 'nonexistent_archetype',
      },
    },
  });
  assert.equal((badArch?.result as { isError: boolean }).isError, true);

  // 8) poe2_waystone_regex exposes unknownIds and supports locale + minWaystoneDropPct
  const wsRegex = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 37,
    method: 'tools/call',
    params: {
      name: 'poe2_waystone_regex',
      arguments: { minTier: 15, avoidIds: ['minus_max_res', 'typo_id'], minWaystoneDropPct: 100, locale: 'de' },
    },
  });
  assert.equal((wsRegex?.result as { isError: boolean }).isError, false);
  const wsRegexBody = parseToolJson(wsRegex);
  assert.deepEqual(wsRegexBody.unknownIds, ['typo_id']);

  // 9) poe2_trade2_url produces Weighted Sum query + supports focus
  const tradeUrlRes = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 38,
    method: 'tools/call',
    params: {
      name: 'poe2_trade2_url',
      arguments: { slot: 'Boots', characterLevel: 85, focus: 'ehp', locale: 'en' },
    },
  });
  assert.equal((tradeUrlRes?.result as { isError: boolean }).isError, false);
  const tradeUrlBody = parseToolJson(tradeUrlRes);
  assert.equal(tradeUrlBody.ok, true);
  assert.ok(Array.isArray(tradeUrlBody.topWeights) && tradeUrlBody.topWeights.length > 0);

  // 10) Embedded credentials in POE2_NEXUS_WORKER_URL rejected fail-closed
  const prevUrl = process.env.POE2_NEXUS_WORKER_URL;
  process.env.POE2_NEXUS_WORKER_URL = 'https://user:pass@poe2-nexus-worker.voltautonome.workers.dev';
  try {
    const credsRes = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 39,
      method: 'tools/call',
      params: { name: 'poe2_alva_overview', arguments: {} },
    });
    assert.equal((credsRes?.result as { isError: boolean }).isError, true);
    assert.ok(parseToolJson(credsRes).error.includes('credentials'));
  } finally {
    if (prevUrl === undefined) delete process.env.POE2_NEXUS_WORKER_URL;
    else process.env.POE2_NEXUS_WORKER_URL = prevUrl;
  }

  // 11) Non-finite coreRates in poe2_craft_plan alvaOverview safely fall back without NaN/Infinity
  const infCraftRes = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 40,
    method: 'tools/call',
    params: {
      name: 'poe2_craft_plan',
      arguments: {
        itemText:
          'Item Class: Rings\nRarity: Rare\nTest Ring\nGold Ring\n--------\nItem Level: 82\n--------\n{ Prefix Modifier "A" (Tier: 1) }\n+100 to maximum Life',
        alvaOverview: {
          coreRates: { exaltedPerDivine: Number.POSITIVE_INFINITY, chaosPerDivine: Number.NaN, exaltedPerChaos: -5 },
          items: [
            { itemId: 'Metadata/Items/Currency/CurrencyAddModToRare', name: 'Exalted Orb', category: 'Currency', priceInDivine: 0.005 },
          ],
        },
      },
    },
  });
  assert.equal((infCraftRes?.result as { isError: boolean }).isError, false);
  const infBody = parseToolJson(infCraftRes);
  assert.equal(infBody.ok, true);
  assert.ok(
    (infBody.plan?.steps ?? []).every(
      (s: { costDivine: number | null; costExalted: number | null }) =>
        (s.costDivine === null || Number.isFinite(s.costDivine)) &&
        (s.costExalted === null || Number.isFinite(s.costExalted))
    )
  );
});
