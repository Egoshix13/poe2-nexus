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
