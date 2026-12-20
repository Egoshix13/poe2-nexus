import test from 'node:test';
import assert from 'node:assert/strict';
import { MCP_TOOLS, handleJsonRpcMessage } from '../server.js';

test('MCP server exposes all 11 PoE2 Nexus tools and handles initialize / ping / unknown method', async () => {
  const init = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  assert.ok(init?.result);
  assert.equal((init.result as { serverInfo: { name: string } }).serverInfo.name, 'poe2-nexus-mcp');

  const list = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const tools = (list?.result as { tools: typeof MCP_TOOLS }).tools;
  assert.equal(tools.length, 11);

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
