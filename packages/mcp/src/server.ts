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

const MAX_ITEM_TEXT_BYTES = 32 * 1024;
const MAX_DOC_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_ARRAY_ITEMS = 64;
const MAX_MOD_LINE_LEN = 512;
const MAX_WORKER_RESP_BYTES = 5 * 1024 * 1024;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function asTextResult(payload: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    isError,
  };
}

function getWorkerBase(): string {
  const defaultOrigin = new URL(BRAND.defaultWorkerUrl).origin;
  const envUrl = (process.env.POE2_NEXUS_WORKER_URL || '').trim().replace(/\/+$/, '');
  if (!envUrl) return defaultOrigin;

  const extraOrigins = (process.env.POE2_NEXUS_ALLOWED_WORKER_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedOrigins = new Set<string>([defaultOrigin, ...extraOrigins]);
  const allowLocal = process.env.POE2_NEXUS_ALLOW_LOCALHOST === '1';

  try {
    const u = new URL(envUrl);
    if (u.username || u.password) return defaultOrigin;
    if (u.protocol === 'https:' && allowedOrigins.has(u.origin)) {
      return u.origin;
    }
    if (allowLocal && u.protocol === 'http:' && u.hostname === '127.0.0.1') {
      return u.origin;
    }
  } catch {
    // reject malformed override
  }
  throw new Error(
    `POE2_NEXUS_WORKER_URL origin is not allowlisted (allowed: ${defaultOrigin}; set POE2_NEXUS_ALLOW_LOCALHOST=1 for http://127.0.0.1)`
  );
}

async function fetchJsonBounded(url: string, parentSignal?: AbortSignal): Promise<{ ok: boolean; status: number; data?: unknown; error?: string }> {
  const timeoutSignal = AbortSignal.timeout(8000);
  const signal = parentSignal ? AbortSignal.any([timeoutSignal, parentSignal]) : timeoutSignal;
  const res = await fetch(url, {
    headers: { 'User-Agent': BRAND.userAgent, Accept: 'application/json' },
    redirect: 'error',
    signal,
  });
  if (!res.ok) {
    void res.body?.cancel();
    return { ok: false, status: res.status };
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) {
    void res.body?.cancel();
    return { ok: false, status: res.status, error: 'Unexpected non-JSON content-type' };
  }
  const contentLen = Number(res.headers.get('content-length') || '0');
  if (Number.isFinite(contentLen) && contentLen > MAX_WORKER_RESP_BYTES) {
    void res.body?.cancel();
    return { ok: false, status: res.status, error: 'Worker response exceeded size limit' };
  }
  const reader = res.body?.getReader();
  if (!reader) return { ok: false, status: res.status, error: 'Empty response body' };
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_WORKER_RESP_BYTES) {
        await reader.cancel();
        return { ok: false, status: res.status, error: 'Worker response exceeded size limit' };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const raw = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
  return { ok: true, status: res.status, data: JSON.parse(raw) };
}

function readRequiredString(args: Record<string, unknown>, key: string, maxLen: number): string | null {
  const val = args[key];
  if (typeof val !== 'string' || !val.trim() || val.length > maxLen) return null;
  return val;
}

function readOptionalString(args: Record<string, unknown>, key: string, maxLen: number, fallback: string): string | null {
  const val = args[key];
  if (val === undefined) return fallback;
  if (typeof val !== 'string' || val.length > maxLen) return null;
  return val;
}

function readFiniteNumber(val: unknown, fallback: number, min: number, max: number): number | null {
  if (val === undefined) return fallback;
  if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) return null;
  return val;
}

function readStringArray(val: unknown, maxItems: number, maxItemLen: number): string[] | null {
  if (val === undefined) return [];
  if (!Array.isArray(val) || val.length > maxItems) return null;
  const out: string[] = [];
  for (const item of val) {
    if (typeof item !== 'string' || item.length > maxItemLen) return null;
    out.push(item);
  }
  return out;
}

function sanitizeStatsSnapshot(val: unknown): Pob2StatSnapshot | null {
  if (val === undefined) return {};
  if (!isPlainObject(val)) return null;
  const out: Record<string, number> = {};
  for (const key of Object.keys(val)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const num = val[key];
    if (typeof num === 'number' && Number.isFinite(num)) {
      out[key] = num;
    }
  }
  return out as Pob2StatSnapshot;
}

function validateLeagueName(val: unknown, allowlist: readonly string[] | null, fallback: string): string | null {
  if (val === undefined) return fallback;
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 64 || trimmed.includes('..') || /[/\\?#\x00-\x1f]/.test(trimmed)) {
    return null;
  }
  if (allowlist && !allowlist.includes(trimmed)) return null;
  return trimmed;
}

export async function callMcpTool(
  name: string,
  rawArgs: unknown = {},
  signal?: AbortSignal
) {
  if (!isPlainObject(rawArgs)) {
    return asTextResult({ ok: false, error: 'Tool arguments must be a JSON object' }, true);
  }
  switch (name) {
    case 'poe2_price_parse': {
      const itemText = readRequiredString(rawArgs, 'itemText', MAX_ITEM_TEXT_BYTES);
      if (!itemText) return asTextResult({ ok: false, error: 'itemText is required (<= 32 KB string)' }, true);
      const parsed = parsePoe2ClipboardItem(itemText);
      if (!parsed) return asTextResult({ ok: false, error: 'Unrecognized PoE2 item text' }, true);
      return asTextResult({ ok: true, item: parsed });
    }
    case 'poe2_waystone_eval': {
      const itemText = readRequiredString(rawArgs, 'itemText', MAX_ITEM_TEXT_BYTES);
      if (!itemText) return asTextResult({ ok: false, error: 'itemText is required (<= 32 KB string)' }, true);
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
      const avoidIds = readStringArray(rawArgs.avoidIds, MAX_ARRAY_ITEMS, 80);
      if (!avoidIds) return asTextResult({ ok: false, error: 'avoidIds must be an array of <= 64 strings' }, true);
      const minTier = readFiniteNumber(rawArgs.minTier, 0, 0, 20);
      const minRarityPct = readFiniteNumber(rawArgs.minRarityPct, 0, 0, 999);
      const minPackSizePct = readFiniteNumber(rawArgs.minPackSizePct, 0, 0, 999);
      if (minTier === null || minRarityPct === null || minPackSizePct === null) {
        return asTextResult({ ok: false, error: 'Invalid numeric threshold in poe2_waystone_regex' }, true);
      }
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
      const slot = readRequiredString(rawArgs, 'slot', 64);
      const rarity = readOptionalString(rawArgs, 'rarity', 32, 'Rare');
      const itemName = readOptionalString(rawArgs, 'name', 120, 'Item');
      const baseType = readOptionalString(rawArgs, 'baseType', 120, '');
      const mods = readStringArray(rawArgs.mods, MAX_ARRAY_ITEMS, MAX_MOD_LINE_LEN);
      const lv = readFiniteNumber(rawArgs.characterLevel, NaN, 1, 100);
      if (!slot || rarity === null || itemName === null || baseType === null || !mods || lv === null) {
        return asTextResult({ ok: false, error: 'Invalid arguments for poe2_rate_item (slot, mods[], characterLevel 1..100 required)' }, true);
      }
      const item: Pob2EquippedItem = {
        slot,
        id: 'mcp-1',
        rarity,
        name: itemName,
        baseType,
        rawText: '',
        mods,
        implicits: [],
      };
      return asTextResult({ ok: true, rating: rateEquippedItem(item, lv) });
    }
    case 'poe2_upgrade_advice': {
      const slot = readRequiredString(rawArgs, 'slot', 64);
      const rarity = readOptionalString(rawArgs, 'rarity', 32, 'Rare');
      const itemName = readOptionalString(rawArgs, 'name', 120, 'Equipped Item');
      const baseType = readOptionalString(rawArgs, 'baseType', 120, '');
      const mods = readStringArray(rawArgs.mods, MAX_ARRAY_ITEMS, MAX_MOD_LINE_LEN);
      const lv = readFiniteNumber(rawArgs.characterLevel, NaN, 1, 100);
      const budget = readFiniteNumber(rawArgs.budgetDivine, 2, 0, 10000);
      const league = validateLeagueName(rawArgs.league, null, ALVA_LEAGUES[0]);
      const stats = sanitizeStatsSnapshot(rawArgs.stats);
      if (!slot || rarity === null || itemName === null || baseType === null || !mods || lv === null || budget === null || !league || !stats) {
        return asTextResult({ ok: false, error: 'Invalid arguments for poe2_upgrade_advice' }, true);
      }
      const locale = normalizeTrade2Locale(typeof rawArgs.locale === 'string' ? rawArgs.locale : 'en');
      const item: Pob2EquippedItem = {
        slot,
        id: 'mcp-1',
        rarity,
        name: itemName,
        baseType,
        rawText: '',
        mods,
        implicits: [],
      };
      const rating = rateEquippedItem(item, lv);
      const advice = buildUpgradeAdvice([rating], stats, lv, league, budget, null, locale);
      return asTextResult({ ok: true, advice: advice[0] ?? null });
    }
    case 'poe2_verify_translation': {
      const orig = readRequiredString(rawArgs, 'originalText', MAX_ITEM_TEXT_BYTES);
      const trans = readRequiredString(rawArgs, 'translatedText', MAX_ITEM_TEXT_BYTES);
      if (!orig || !trans) {
        return asTextResult({ ok: false, error: 'originalText and translatedText are required non-empty strings (<= 32 KB)' }, true);
      }
      return asTextResult(verifyTranslatedItemNumbers(orig, trans));
    }
    case 'poe2_filter_lint': {
      const txt = readRequiredString(rawArgs, 'filterText', MAX_DOC_TEXT_BYTES);
      if (!txt) return asTextResult({ ok: false, error: 'filterText is required (<= 2 MB string)' }, true);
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
      const txt = readRequiredString(rawArgs, 'logText', MAX_DOC_TEXT_BYTES);
      if (!txt) return asTextResult({ ok: false, error: 'logText is required (<= 2 MB string)' }, true);
      return asTextResult({ ok: true, summary: parseClientLogLines(txt) });
    }
    case 'poe2_trade2_url': {
      const slot = readRequiredString(rawArgs, 'slot', 64);
      const baseType = readOptionalString(rawArgs, 'baseType', 120, '');
      const lv = readFiniteNumber(rawArgs.characterLevel, NaN, 1, 100);
      const budget = readFiniteNumber(rawArgs.budgetDivine, 2, 0, 10000);
      const league = validateLeagueName(rawArgs.league, null, ALVA_LEAGUES[0]);
      const stats = sanitizeStatsSnapshot(rawArgs.stats);
      if (!slot || baseType === null || lv === null || budget === null || !league || !stats) {
        return asTextResult({ ok: false, error: 'Invalid arguments for poe2_trade2_url' }, true);
      }
      const locale = normalizeTrade2Locale(typeof rawArgs.locale === 'string' ? rawArgs.locale : 'en');
      const fakeRating = rateEquippedItem(
        { slot, id: 'q', rarity: 'Rare', name: 'Target', baseType, rawText: '', mods: [], implicits: [] },
        lv
      );
      const query = buildSlotUpgradeTradeQuery(fakeRating, stats, lv, budget);
      const host = SUPPORTED_TRADE2_LOCALES[locale]?.host ?? 'https://www.pathofexile.com';
      const url = `${host}/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(
        JSON.stringify(query)
      )}`;
      return asTextResult({ ok: true, host, locale, url, query });
    }
    case 'poe2_alva_overview': {
      const league = validateLeagueName(rawArgs.league, ALVA_LEAGUES, ALVA_LEAGUES[0]);
      if (!league) return asTextResult({ ok: false, error: 'Unsupported league for poe2_alva_overview' }, true);
      const hours = readFiniteNumber(rawArgs.hours, 24, 1, 168);
      if (hours === null || !Number.isInteger(hours)) {
        return asTextResult({ ok: false, error: 'hours must be an integer between 1 and 168' }, true);
      }
      const url = `${getWorkerBase()}/api/alva/overview?league=${encodeURIComponent(league)}&hours=${hours}`;
      const res = await fetchJsonBounded(url, signal);
      if (!res.ok) return asTextResult(res, true);
      return asTextResult({ ok: true, data: res.data });
    }
    case 'poe2_war_map_latest': {
      const league = validateLeagueName(rawArgs.league, COW_LEAGUES, COW_LEAGUES[0]);
      if (!league) return asTextResult({ ok: false, error: 'Unsupported league for poe2_war_map_latest' }, true);
      const url = `${getWorkerBase()}/api/castles/latest?league=${encodeURIComponent(league)}`;
      const res = await fetchJsonBounded(url, signal);
      if (!res.ok) return asTextResult(res, true);
      return asTextResult({ ok: true, data: res.data });
    }
    default:
      return asTextResult({ ok: false, error: `Unknown tool: ${name}` }, true);
  }
}

export async function handleJsonRpcMessage(
  msg: unknown,
  signal?: AbortSignal
): Promise<JsonRpcResponse | null> {
  if (Array.isArray(msg)) {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid Request: batch arrays are not supported' },
    };
  }
  if (!isPlainObject(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string' || !msg.method) {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid Request' },
    };
  }
  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id');
  const rawId = msg.id;
  if (
    hasId &&
    rawId !== null &&
    typeof rawId !== 'string' &&
    !(typeof rawId === 'number' && Number.isFinite(rawId))
  ) {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid Request: invalid id type' },
    };
  }
  const id: string | number | null = hasId ? (rawId as string | number | null) : null;
  const isNotification = !hasId;

  if (msg.method === 'notifications/initialized' || msg.method === 'initialized') {
    return null;
  }
  if (msg.method === 'ping') {
    return isNotification ? null : { jsonrpc: '2.0', id, result: {} };
  }
  if (msg.method === 'initialize') {
    return isNotification
      ? null
      : {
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
    return isNotification
      ? null
      : {
          jsonrpc: '2.0',
          id,
          result: { tools: MCP_TOOLS },
        };
  }
  if (msg.method === 'tools/call') {
    const params = isPlainObject(msg.params) ? msg.params : {};
    const toolName = typeof params.name === 'string' ? params.name : '';
    const args = params.arguments === undefined ? {} : params.arguments;
    try {
      const result = await callMcpTool(toolName, args, signal);
      return isNotification ? null : { jsonrpc: '2.0', id, result };
    } catch (err) {
      return isNotification
        ? null
        : {
            jsonrpc: '2.0',
            id,
            result: asTextResult({ ok: false, error: String(err) }, true),
          };
    }
  }
  if (isNotification) return null;
  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${msg.method}` },
  };
}
