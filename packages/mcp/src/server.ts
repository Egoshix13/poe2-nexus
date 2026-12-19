import {
  BRAND,
  COW_LEAGUES,
  ALVA_LEAGUES,
  SUPPORTED_TRADE2_LOCALES,
  analyzeFilterAgainstAlva,
  buildSlotUpgradeTradeQuery,
  buildUpgradeAdvice,
  buildWaystoneRegex,
  evaluateWaystoneItem,
  normalizeTrade2Locale,
  parseClientLogLines,
  parseLootFilter,
  parsePoe2ClipboardItem,
  rateEquippedItem,
  verifyTranslatedItemNumbers,
  type BuildArchetypeId,
  type Pob2EquippedItem,
  type Pob2StatSnapshot,
} from '@poe2-nexus/shared';

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDef[] = [
  {
    name: 'poe2_price_parse',
    description:
      'Parse a Path of Exile 2 clipboard item (EN/FR/DE/ES/RU/PT/KO), extracting rarity, tiers, roll perfection %, open affixes, Q20 DPS/defences, and detected regional locale.',
    inputSchema: {
      type: 'object',
      properties: {
        itemText: { type: 'string', description: 'Raw Ctrl+C / Ctrl+Alt+C item text from PoE2' },
      },
      required: ['itemText'],
    },
  },
  {
    name: 'poe2_waystone_eval',
    description: 'Evaluate a Waystone clipboard item for fatal/warning hazards against a build archetype.',
    inputSchema: {
      type: 'object',
      properties: {
        itemText: { type: 'string' },
        archetype: { type: 'string', enum: ['balanced', 'es_ci', 'life_armour', 'evasion', 'hc_safe'] },
      },
      required: ['itemText'],
    },
  },
  {
    name: 'poe2_waystone_regex',
    description: 'Generate a 250-char-safe PoE2 stash regex excluding fatal waystone modifiers.',
    inputSchema: {
      type: 'object',
      properties: {
        avoidIds: { type: 'array', items: { type: 'string' } },
        minTier: { type: 'number' },
        minRarityPct: { type: 'number' },
        minPackSizePct: { type: 'number' },
      },
    },
  },
  {
    name: 'poe2_rate_item',
    description: 'Rate an equipped PoE2 item with progressive level scaling (4 good mods <= Lv40, 6 at Lv80+).',
    inputSchema: {
      type: 'object',
      properties: {
        slot: { type: 'string' },
        name: { type: 'string' },
        baseType: { type: 'string' },
        rarity: { type: 'string' },
        mods: { type: 'array', items: { type: 'string' } },
        characterLevel: { type: 'number' },
      },
      required: ['slot', 'mods', 'characterLevel'],
    },
  },
  {
    name: 'poe2_upgrade_advice',
    description: 'Produce Buy-Now vs Wait (+5 level breakpoint) upgrade advice and pre-filled Trade2 query for a slot.',
    inputSchema: {
      type: 'object',
      properties: {
        slot: { type: 'string' },
        name: { type: 'string' },
        baseType: { type: 'string' },
        rarity: { type: 'string' },
        mods: { type: 'array', items: { type: 'string' } },
        characterLevel: { type: 'number' },
        budgetDivine: { type: 'number' },
        league: { type: 'string' },
        locale: { type: 'string' },
        stats: { type: 'object' },
      },
      required: ['slot', 'mods', 'characterLevel'],
    },
  },
  {
    name: 'poe2_verify_translation',
    description: 'Strictly verify that every numeric value in a translated non-English item text matches the original 1:1.',
    inputSchema: {
      type: 'object',
      properties: {
        originalText: { type: 'string' },
        translatedText: { type: 'string' },
      },
      required: ['originalText', 'translatedText'],
    },
  },
  {
    name: 'poe2_filter_lint',
    description: 'Parse a PoE2 .filter file and report syntax/lint diagnostics (optionally checked against empty Alva baseline).',
    inputSchema: {
      type: 'object',
      properties: {
        filterText: { type: 'string' },
      },
      required: ['filterText'],
    },
  },
  {
    name: 'poe2_session_parse',
    description: 'Parse read-only PoE2 Client.txt lines into zones, portals, map count, deaths, AFK ratio, and trade whispers.',
    inputSchema: {
      type: 'object',
      properties: {
        logText: { type: 'string' },
      },
      required: ['logText'],
    },
  },
  {
    name: 'poe2_trade2_url',
    description: 'Build a verified regional pathofexile.com/trade2 search URL and query payload for upgrading an equipment slot.',
    inputSchema: {
      type: 'object',
      properties: {
        slot: { type: 'string' },
        baseType: { type: 'string' },
        characterLevel: { type: 'number' },
        budgetDivine: { type: 'number' },
        league: { type: 'string' },
        locale: { type: 'string' },
        stats: { type: 'object' },
      },
      required: ['slot', 'characterLevel'],
    },
  },
  {
    name: 'poe2_alva_overview',
    description: 'Fetch live read-only Alva Currency Exchange overview from the public PoE2 Nexus Cloudflare Worker.',
    inputSchema: {
      type: 'object',
      properties: {
        league: { type: 'string' },
        hours: { type: 'number' },
      },
    },
  },
  {
    name: 'poe2_war_map_latest',
    description: 'Fetch live read-only Conquerors of Wraeclast War Map snapshot from the public PoE2 Nexus Cloudflare Worker.',
    inputSchema: {
      type: 'object',
      properties: {
        league: { type: 'string' },
      },
    },
  },
];

function asTextResult(payload: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    isError,
  };
}

function getWorkerBase(): string {
  const envUrl = (process.env.POE2_NEXUS_WORKER_URL || '').trim().replace(/\/+$/, '');
  if (envUrl) {
    try {
      const u = new URL(envUrl);
      if (u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost'))) {
        return u.origin;
      }
    } catch {
      // fall through to default
    }
  }
  return BRAND.defaultWorkerUrl;
}

export async function callMcpTool(name: string, rawArgs: Record<string, unknown> = {}) {
  switch (name) {
    case 'poe2_price_parse': {
      const itemText = typeof rawArgs.itemText === 'string' ? rawArgs.itemText : '';
      const parsed = parsePoe2ClipboardItem(itemText);
      if (!parsed) return asTextResult({ ok: false, error: 'Unrecognized PoE2 item text' }, true);
      return asTextResult({ ok: true, item: parsed });
    }
    case 'poe2_waystone_eval': {
      const itemText = typeof rawArgs.itemText === 'string' ? rawArgs.itemText : '';
      const parsed = parsePoe2ClipboardItem(itemText);
      if (!parsed) return asTextResult({ ok: false, error: 'Unrecognized Waystone text' }, true);
      const archetype: BuildArchetypeId =
        typeof rawArgs.archetype === 'string' &&
        ['balanced', 'es_ci', 'life_armour', 'evasion', 'hc_safe'].includes(rawArgs.archetype)
          ? (rawArgs.archetype as BuildArchetypeId)
          : 'balanced';
      return asTextResult({ ok: true, evaluation: evaluateWaystoneItem(parsed, archetype) });
    }
    case 'poe2_waystone_regex': {
      const avoidIds = Array.isArray(rawArgs.avoidIds)
        ? rawArgs.avoidIds.filter((x): x is string => typeof x === 'string')
        : [];
      const minTier = typeof rawArgs.minTier === 'number' && Number.isFinite(rawArgs.minTier) ? rawArgs.minTier : 0;
      const minRarityPct =
        typeof rawArgs.minRarityPct === 'number' && Number.isFinite(rawArgs.minRarityPct) ? rawArgs.minRarityPct : 0;
      const minPackSizePct =
        typeof rawArgs.minPackSizePct === 'number' && Number.isFinite(rawArgs.minPackSizePct)
          ? rawArgs.minPackSizePct
          : 0;
      return asTextResult({
        ok: true,
        result: buildWaystoneRegex({
          excludeModIds: avoidIds,
          minTier: minTier > 0 ? minTier : undefined,
          minRarityPct: minRarityPct > 0 ? minRarityPct : undefined,
          minPackSizePct: minPackSizePct > 0 ? minPackSizePct : undefined,
        }),
      });
    }
    case 'poe2_rate_item': {
      const item: Pob2EquippedItem = {
        slot: String(rawArgs.slot || 'Unknown'),
        id: 'mcp-1',
        rarity: String(rawArgs.rarity || 'Rare'),
        name: String(rawArgs.name || 'Item'),
        baseType: String(rawArgs.baseType || ''),
        rawText: '',
        mods: Array.isArray(rawArgs.mods) ? rawArgs.mods.filter((m): m is string => typeof m === 'string') : [],
        implicits: [],
      };
      const lv = typeof rawArgs.characterLevel === 'number' ? rawArgs.characterLevel : 80;
      return asTextResult({ ok: true, rating: rateEquippedItem(item, lv) });
    }
    case 'poe2_upgrade_advice': {
      const item: Pob2EquippedItem = {
        slot: String(rawArgs.slot || 'Body Armour'),
        id: 'mcp-1',
        rarity: String(rawArgs.rarity || 'Rare'),
        name: String(rawArgs.name || 'Equipped Item'),
        baseType: String(rawArgs.baseType || ''),
        rawText: '',
        mods: Array.isArray(rawArgs.mods) ? rawArgs.mods.filter((m): m is string => typeof m === 'string') : [],
        implicits: [],
      };
      const lv = typeof rawArgs.characterLevel === 'number' ? rawArgs.characterLevel : 80;
      const budget = typeof rawArgs.budgetDivine === 'number' ? rawArgs.budgetDivine : 2;
      const league = typeof rawArgs.league === 'string' && rawArgs.league.trim() ? rawArgs.league : ALVA_LEAGUES[0];
      const locale = normalizeTrade2Locale(typeof rawArgs.locale === 'string' ? rawArgs.locale : 'en');
      const stats = (rawArgs.stats && typeof rawArgs.stats === 'object' ? rawArgs.stats : {}) as Pob2StatSnapshot;
      const rating = rateEquippedItem(item, lv);
      const advice = buildUpgradeAdvice([rating], stats, lv, league, budget, null, locale);
      return asTextResult({ ok: true, advice: advice[0] ?? null });
    }
    case 'poe2_verify_translation': {
      const orig = typeof rawArgs.originalText === 'string' ? rawArgs.originalText : '';
      const trans = typeof rawArgs.translatedText === 'string' ? rawArgs.translatedText : '';
      return asTextResult(verifyTranslatedItemNumbers(orig, trans));
    }
    case 'poe2_filter_lint': {
      const txt = typeof rawArgs.filterText === 'string' ? rawArgs.filterText : '';
      const parsed = parseLootFilter(txt);
      const advisor = analyzeFilterAgainstAlva(parsed, []);
      return asTextResult({
        ok: true,
        ruleCount: parsed.blocks.length,
        diagnostics: parsed.diagnostics,
        advisorCount: advisor.length,
      });
    }
    case 'poe2_session_parse': {
      const txt = typeof rawArgs.logText === 'string' ? rawArgs.logText : '';
      return asTextResult({ ok: true, summary: parseClientLogLines(txt) });
    }
    case 'poe2_trade2_url': {
      const slot = String(rawArgs.slot || 'Body Armour');
      const baseType = String(rawArgs.baseType || '');
      const lv = typeof rawArgs.characterLevel === 'number' ? rawArgs.characterLevel : 80;
      const budget = typeof rawArgs.budgetDivine === 'number' ? rawArgs.budgetDivine : 2;
      const league = typeof rawArgs.league === 'string' && rawArgs.league.trim() ? rawArgs.league : ALVA_LEAGUES[0];
      const locale = normalizeTrade2Locale(typeof rawArgs.locale === 'string' ? rawArgs.locale : 'en');
      const stats = (rawArgs.stats && typeof rawArgs.stats === 'object' ? rawArgs.stats : {}) as Pob2StatSnapshot;
      const fakeRating = rateEquippedItem(
        { slot, id: 'q', rarity: 'Rare', name: 'Target', baseType, rawText: '', mods: [], implicits: [] },
        lv
      );
      const query = buildSlotUpgradeTradeQuery(fakeRating, stats, lv, budget);
      const host = SUPPORTED_TRADE2_LOCALES[locale].host;
      const url = `${host}/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(
        JSON.stringify(query)
      )}`;
      return asTextResult({ ok: true, host, locale, url, query });
    }
    case 'poe2_alva_overview': {
      const league =
        typeof rawArgs.league === 'string' && (ALVA_LEAGUES as readonly string[]).includes(rawArgs.league)
          ? rawArgs.league
          : ALVA_LEAGUES[0];
      const hours =
        typeof rawArgs.hours === 'number' && Number.isInteger(rawArgs.hours) && rawArgs.hours >= 1 && rawArgs.hours <= 168
          ? rawArgs.hours
          : 24;
      const url = `${getWorkerBase()}/api/alva/overview?league=${encodeURIComponent(league)}&hours=${hours}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': BRAND.userAgent, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return asTextResult({ ok: false, status: res.status }, true);
      const data = await res.json();
      return asTextResult({ ok: true, data });
    }
    case 'poe2_war_map_latest': {
      const league =
        typeof rawArgs.league === 'string' && (COW_LEAGUES as readonly string[]).includes(rawArgs.league)
          ? rawArgs.league
          : COW_LEAGUES[0];
      const url = `${getWorkerBase()}/api/castles/latest?league=${encodeURIComponent(league)}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': BRAND.userAgent, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return asTextResult({ ok: false, status: res.status }, true);
      const data = await res.json();
      return asTextResult({ ok: true, data });
    }
    default:
      return asTextResult({ ok: false, error: `Unknown tool: ${name}` }, true);
  }
}

export async function handleJsonRpcMessage(msg: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const id = msg.id ?? null;
  if (msg.method === 'notifications/initialized' || msg.method === 'initialized') {
    return null;
  }
  if (msg.method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }
  if (msg.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: {
          name: 'poe2-nexus-mcp',
          version: BRAND.version,
        },
      },
    };
  }
  if (msg.method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: MCP_TOOLS },
    };
  }
  if (msg.method === 'tools/call') {
    const toolName = typeof msg.params?.name === 'string' ? msg.params.name : '';
    const args =
      msg.params?.arguments && typeof msg.params.arguments === 'object'
        ? (msg.params.arguments as Record<string, unknown>)
        : {};
    try {
      const result = await callMcpTool(toolName, args);
      return { jsonrpc: '2.0', id, result };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: asTextResult({ ok: false, error: String(err) }, true),
      };
    }
  }
  if (msg.id === undefined) return null;
  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${msg.method}` },
  };
}
