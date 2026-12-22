import {
  BRAND,
  COW_LEAGUES,
  ALVA_LEAGUES,
  META_BUILDS_CATALOG,
  META_BUILD_HUBS,
  SUPPORTED_TRADE2_LOCALES,
  VENDOR_STASH_TOKENS,
  WAYSTONE_MOD_CATALOG,
  analyzeFilterAgainstAlva,
  buildItemCraftPlan,
  buildSlotUpgradeTradeQuery,
  buildTrade2StatIndex,
  buildUpgradeAdvice,
  buildVendorStashRegex,
  buildWaystoneRegex,
  buildWeightedSlotUpgradeQuery,
  computeItemDecisionVerdict,
  deriveHeuristicBuildWeights,
  evaluateWaystoneItem,
  filterMetaBuilds,
  generateAlvaOverrideSnippet,
  normalizeTrade2Locale,
  parseClientLogLines,
  parseLootFilter,
  parsePoe2ClipboardItem,
  rateEquippedItem,
  simulateFilterForItem,
  translateClipboardItemToEnglishForPob2,
  verifyTranslatedItemNumbers,
  type AlvaItemPrice,
  type AlvaOverviewPayload,
  type BuildArchetypeId,
  type ClientSessionScope,
  type MetaBuildPlaystyle,
  type MetaBuildRole,
  type MetaBuildTier,
  type Pob2EquippedItem,
  type Pob2StatSnapshot,
  type Pob2WeightFocus,
  type Trade2StatEntry,
} from '@poe2-nexus/shared';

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
        customFatalIds: { type: 'array', items: { type: 'string' } },
      },
      required: ['itemText'],
    },
  },
  {
    name: 'poe2_waystone_regex',
    description: 'Generate a 250-char-safe PoE2 stash regex excluding fatal waystone modifiers across EN/FR/DE/ES/RU/PT.',
    inputSchema: {
      type: 'object',
      properties: {
        avoidIds: { type: 'array', items: { type: 'string' } },
        minTier: { type: 'number' },
        minWaystoneDropPct: { type: 'number' },
        minRarityPct: { type: 'number' },
        minPackSizePct: { type: 'number' },
        rarityFilter: { type: 'string', enum: ['any', 'rare', 'magic', 'normal'] },
        corruptedFilter: { type: 'string', enum: ['any', 'yes', 'no'] },
        locale: { type: 'string', enum: ['en', 'fr', 'de', 'es', 'ru', 'pt'] },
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
        exaltedPerDivine: { type: 'number', description: 'Optional live Exalted/Divine rate for multi-currency Trade2 price caps' },
        league: { type: 'string' },
        locale: { type: 'string' },
        focus: { type: 'string', enum: ['balanced', 'dps', 'ehp'] },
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
    description: 'Parse a PoE2 .filter file and report syntax/lint diagnostics.',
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
        scope: { type: 'string', enum: ['current', 'all'] },
        freezeAtLastLog: { type: 'boolean', description: 'Freeze ongoing zone/session timers at last parsed log line (default: true for static snippets)' },
        sessionResetAtIso: { type: 'string' },
      },
      required: ['logText'],
    },
  },
  {
    name: 'poe2_trade2_url',
    description: 'Build a verified regional pathofexile.com/trade2 Weighted Sum search URL, browser query, and signed-out API-safe `apiQuery` for upgrading an equipment slot.',
    inputSchema: {
      type: 'object',
      properties: {
        slot: { type: 'string' },
        baseType: { type: 'string' },
        characterLevel: { type: 'number' },
        budgetDivine: { type: 'number' },
        exaltedPerDivine: { type: 'number', description: 'Optional live Exalted/Divine rate for multi-currency Trade2 price caps' },
        league: { type: 'string' },
        locale: { type: 'string' },
        focus: { type: 'string', enum: ['balanced', 'dps', 'ehp'] },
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
  {
    name: 'poe2_craft_plan',
    description: 'Compute context-aware PoE2 1.0 crafting actions (Augment, Exalt, Greater/Perfect Exalt, Homogenising/Catalysing, Sinistral/Dextral Exalt/Erasure/Annul, Whittling) priced against Alva rates.',
    inputSchema: {
      type: 'object',
      properties: {
        itemText: { type: 'string', description: 'Raw Ctrl+C / Ctrl+Alt+C item text from PoE2' },
        targetSlot: { type: 'string' },
        marketMedianDivine: { type: 'number' },
        budgetDivine: { type: 'number' },
        stats: { type: 'object' },
        alvaOverview: { type: 'object' },
      },
      required: ['itemText'],
    },
  },
  {
    name: 'poe2_item_verdict',
    description: 'Compute an instant Equip / Sell / Craft / Keep / Vendor verdict and open-affix hint for a PoE2 clipboard item.',
    inputSchema: {
      type: 'object',
      properties: {
        itemText: { type: 'string' },
        marketMedianDivine: { type: 'number' },
        marketMedianExalted: { type: 'number' },
        marketListingsTotal: { type: 'number' },
        budgetDivine: { type: 'number' },
        stats: { type: 'object' },
      },
      required: ['itemText'],
    },
  },
  {
    name: 'poe2_translate_pob2',
    description: 'Deterministically translate a non-English PoE2 clipboard item (FR/DE/ES/RU/PT) into verified English PoB2 item text with strict 1:1 numeric verification.',
    inputSchema: {
      type: 'object',
      properties: {
        itemText: { type: 'string' },
        statEntries: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              text: { type: 'string' },
              group: { type: 'string' },
              locale: { type: 'string' },
            },
            required: ['id', 'text', 'group'],
          },
        },
      },
      required: ['itemText'],
    },
  },
  {
    name: 'poe2_filter_audit_alva',
    description: 'Audit a PoE2 .filter against valuable Alva items, generate a PoE2-valid Alva override block, and/or simulate which filter rule matches a clipboard item.',
    inputSchema: {
      type: 'object',
      properties: {
        filterText: { type: 'string' },
        alvaItems: { type: 'array', items: { type: 'object' } },
        minPriceDivine: { type: 'number' },
        league: { type: 'string' },
        simulateItemText: { type: 'string' },
      },
      required: ['filterText'],
    },
  },
  {
    name: 'poe2_vendor_regex',
    description: 'Generate a 250-char-safe PoE2 vendor/stash search regex across EN/FR/DE/ES/RU/PT.',
    inputSchema: {
      type: 'object',
      properties: {
        includeIds: { type: 'array', items: { type: 'string' } },
        mode: { type: 'string', enum: ['or', 'and'] },
        excludeCorrupted: { type: 'boolean' },
        locale: { type: 'string', enum: ['en', 'fr', 'de', 'es', 'ru', 'pt'] },
      },
      required: ['includeIds'],
    },
  },
  {
    name: 'poe2_meta_builds',
    description: 'Search curated PoE2 1.0 (Conquerors of Wraeclast) meta build guides and official build hubs.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        tier: { type: 'string', enum: ['all', 'S', 'A', 'Leveling'] },
        baseClass: { type: 'string' },
        playstyle: { type: 'string', enum: ['all', 'ranged', 'melee', 'spell', 'minion', 'trap', 'dot'] },
        role: { type: 'string', enum: ['all', 'starter', 'endgame', 'bossing', 'mapping', 'leveling', 'tanky', 'minions'] },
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
    .filter(Boolean)
    .flatMap((entry) => {
      try {
        const parsed = new URL(entry);
        if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
          return [parsed.origin];
        }
      } catch {
        // Ignore malformed allowlist entries
      }
      return [];
    });
  const allowedOrigins = new Set<string>([defaultOrigin, ...extraOrigins]);
  const allowLocal = process.env.POE2_NEXUS_ALLOW_LOCALHOST === '1';

  try {
    const u = new URL(envUrl);
    if (u.username || u.password) {
      throw new Error('POE2_NEXUS_WORKER_URL must not contain embedded credentials');
    }
    if (u.protocol === 'https:' && allowedOrigins.has(u.origin)) {
      return u.origin;
    }
    if (allowLocal && u.protocol === 'http:' && u.hostname === '127.0.0.1') {
      return u.origin;
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('embedded credentials')) {
      throw err;
    }
    // reject malformed override
  }
  throw new Error(
    `POE2_NEXUS_WORKER_URL origin is not allowlisted (allowed: ${defaultOrigin}; set POE2_NEXUS_ALLOW_LOCALHOST=1 for http://127.0.0.1)`
  );
}

async function fetchJsonBounded(url: string, parentSignal?: AbortSignal): Promise<{ ok: boolean; status: number; data?: unknown; error?: string }> {
  const timeoutSignal = AbortSignal.timeout(8000);
  const signal = parentSignal ? AbortSignal.any([timeoutSignal, parentSignal]) : timeoutSignal;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': BRAND.userAgent, Accept: 'application/json' },
      redirect: 'error',
      signal,
    });
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: `Network request failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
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
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: `Stream read failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    reader.releaseLock();
  }
  const raw = Buffer.concat(chunks, total).toString('utf8');
  try {
    return { ok: true, status: res.status, data: JSON.parse(raw) };
  } catch {
    return { ok: false, status: res.status, error: 'Malformed JSON response from Worker' };
  }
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

function readFiniteNumber(val: unknown, fallback: number | null, min: number, max: number): number | null {
  if (val === undefined) return fallback;
  if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) return null;
  return val;
}

function readOptionalBoolean(val: unknown, fallback: boolean): boolean | null {
  if (val === undefined) return fallback;
  if (typeof val !== 'boolean') return null;
  return val;
}

const VALID_REGEX_LOCALES = ['en', 'fr', 'de', 'es', 'ru', 'pt'] as const;
type StrictRegexLocale = (typeof VALID_REGEX_LOCALES)[number];

function readStrictRegexLocale(val: unknown): StrictRegexLocale | null {
  if (val === undefined) return 'en';
  if (typeof val !== 'string') return null;
  const low = val.trim().toLowerCase();
  return (VALID_REGEX_LOCALES as readonly string[]).includes(low) ? (low as StrictRegexLocale) : null;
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

const VALID_ARCHETYPES: readonly BuildArchetypeId[] = ['balanced', 'es_ci', 'life_armour', 'evasion', 'hc_safe'];
const VALID_WAYSTONE_MOD_IDS = new Set(WAYSTONE_MOD_CATALOG.map((m) => m.id));
const VALID_VENDOR_TOKEN_IDS = new Set(VENDOR_STASH_TOKENS.map((t) => t.id));
const VALID_FOCUS: readonly Pob2WeightFocus[] = ['balanced', 'dps', 'ehp'];

function sanitizeStatEntries(val: unknown): Trade2StatEntry[] | null {
  if (val === undefined) return [];
  if (!Array.isArray(val) || val.length > 2000) return null;
  const out: Trade2StatEntry[] = [];
  for (const item of val) {
    if (!isPlainObject(item)) return null;
    if (
      typeof item.id !== 'string' ||
      typeof item.text !== 'string' ||
      typeof item.group !== 'string' ||
      item.id.length > 128 ||
      item.text.length > 512 ||
      item.group.length > 32
    ) {
      return null;
    }
    const loc =
      typeof item.locale === 'string' && item.locale.trim()
        ? normalizeTrade2Locale(item.locale)
        : undefined;
    out.push({ id: item.id, text: item.text, group: item.group, ...(loc ? { locale: loc } : {}) });
  }
  return out;
}

function sanitizeAlvaItems(val: unknown): AlvaItemPrice[] | null {
  if (val === undefined) return [];
  if (!Array.isArray(val) || val.length > 500) return null;
  const out: AlvaItemPrice[] = [];
  for (const raw of val) {
    if (!isPlainObject(raw)) return null;
    if (typeof raw.itemId !== 'string' || typeof raw.name !== 'string') return null;
    const priceDiv = typeof raw.priceInDivine === 'number' && Number.isFinite(raw.priceInDivine) ? raw.priceInDivine : null;
    const priceEx = typeof raw.priceInExalted === 'number' && Number.isFinite(raw.priceInExalted) ? raw.priceInExalted : null;
    const priceCh = typeof raw.priceInChaos === 'number' && Number.isFinite(raw.priceInChaos) ? raw.priceInChaos : null;
    out.push({
      itemId: raw.itemId.slice(0, 128),
      name: raw.name.slice(0, 128),
      nameFr: typeof raw.nameFr === 'string' ? raw.nameFr.slice(0, 128) : undefined,
      category: typeof raw.category === 'string' ? raw.category.slice(0, 48) : 'Currency',
      priceInDivine: priceDiv,
      priceInExalted: priceEx,
      priceInChaos: priceCh,
      volume24hDivine: typeof raw.volume24hDivine === 'number' && Number.isFinite(raw.volume24hDivine) ? raw.volume24hDivine : 10,
      volume1hDivine: typeof raw.volume1hDivine === 'number' && Number.isFinite(raw.volume1hDivine) ? raw.volume1hDivine : 1,
      volumeUnits24h: typeof raw.volumeUnits24h === 'number' && Number.isFinite(raw.volumeUnits24h) ? raw.volumeUnits24h : 10,
      stockHigh: typeof raw.stockHigh === 'number' && Number.isFinite(raw.stockHigh) ? raw.stockHigh : 10,
      stockLow: typeof raw.stockLow === 'number' && Number.isFinite(raw.stockLow) ? raw.stockLow : 2,
      change24hPct: null,
      change7dPct: null,
      pairCount: 1,
      sparkline: [],
    });
  }
  return out;
}

async function callMcpTool(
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
      let archetype: BuildArchetypeId = 'balanced';
      if (rawArgs.archetype !== undefined) {
        if (
          typeof rawArgs.archetype !== 'string' ||
          !VALID_ARCHETYPES.includes(rawArgs.archetype as BuildArchetypeId)
        ) {
          return asTextResult(
            { ok: false, error: `Invalid archetype "${String(rawArgs.archetype)}". Expected one of: ${VALID_ARCHETYPES.join(', ')}` },
            true
          );
        }
        archetype = rawArgs.archetype as BuildArchetypeId;
      }
      const customFatalIds =
        rawArgs.customFatalIds !== undefined
          ? readStringArray(rawArgs.customFatalIds, MAX_ARRAY_ITEMS, 80)
          : undefined;
      if (rawArgs.customFatalIds !== undefined && !customFatalIds) {
        return asTextResult({ ok: false, error: 'customFatalIds must be an array of <= 64 strings' }, true);
      }
      return asTextResult({
        ok: true,
        evaluation: evaluateWaystoneItem(parsed, archetype, customFatalIds ?? undefined),
      });
    }
    case 'poe2_waystone_regex': {
      const avoidIds = readStringArray(rawArgs.avoidIds, MAX_ARRAY_ITEMS, 80);
      if (!avoidIds) return asTextResult({ ok: false, error: 'avoidIds must be an array of <= 64 strings' }, true);
      const unknownIds = avoidIds.filter((id) => !VALID_WAYSTONE_MOD_IDS.has(id));
      const minTier = readFiniteNumber(rawArgs.minTier, 0, 0, 20);
      const minWaystoneDropPct = readFiniteNumber(rawArgs.minWaystoneDropPct, 0, 0, 9999);
      const minRarityPct = readFiniteNumber(rawArgs.minRarityPct, 0, 0, 999);
      const minPackSizePct = readFiniteNumber(rawArgs.minPackSizePct, 0, 0, 999);
      const rarityFilter =
        rawArgs.rarityFilter === undefined
          ? 'any'
          : typeof rawArgs.rarityFilter === 'string' &&
              ['any', 'rare', 'magic', 'normal'].includes(rawArgs.rarityFilter)
            ? (rawArgs.rarityFilter as 'any' | 'rare' | 'magic' | 'normal')
            : null;
      const corruptedFilter =
        rawArgs.corruptedFilter === undefined
          ? 'any'
          : typeof rawArgs.corruptedFilter === 'string' &&
              ['any', 'yes', 'no'].includes(rawArgs.corruptedFilter)
            ? (rawArgs.corruptedFilter as 'any' | 'yes' | 'no')
            : null;
      const locale = readStrictRegexLocale(rawArgs.locale);
      if (
        minTier === null ||
        minWaystoneDropPct === null ||
        minRarityPct === null ||
        minPackSizePct === null ||
        rarityFilter === null ||
        corruptedFilter === null ||
        locale === null
      ) {
        return asTextResult({ ok: false, error: 'Invalid threshold, locale, or filter enum in poe2_waystone_regex' }, true);
      }
      return asTextResult({
        ok: true,
        result: buildWaystoneRegex(
          {
            excludeModIds: avoidIds,
            minTier: minTier > 0 ? minTier : undefined,
            minWaystoneDropPct: minWaystoneDropPct > 0 ? minWaystoneDropPct : undefined,
            minRarityPct: minRarityPct > 0 ? minRarityPct : undefined,
            minPackSizePct: minPackSizePct > 0 ? minPackSizePct : undefined,
            rarityFilter,
            corruptedFilter,
          },
          locale
        ),
        ...(unknownIds.length > 0
          ? { unknownIds, validIds: Array.from(VALID_WAYSTONE_MOD_IDS) }
          : {}),
      });
    }
    case 'poe2_rate_item': {
      const slot = readRequiredString(rawArgs, 'slot', 64);
      const rarity = readOptionalString(rawArgs, 'rarity', 32, 'Rare');
      const itemName = readOptionalString(rawArgs, 'name', 120, 'Item');
      const baseType = readOptionalString(rawArgs, 'baseType', 120, '');
      const mods = readStringArray(rawArgs.mods, MAX_ARRAY_ITEMS, MAX_MOD_LINE_LEN);
      const lv = readFiniteNumber(rawArgs.characterLevel, null, 1, 100);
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
      const lv = readFiniteNumber(rawArgs.characterLevel, null, 1, 100);
      const budget = readFiniteNumber(rawArgs.budgetDivine, 2, 0.01, 10000);
      const exaltedPerDivine = readFiniteNumber(rawArgs.exaltedPerDivine, null, 1, 100000);
      const league = validateLeagueName(rawArgs.league, null, ALVA_LEAGUES[0]);
      const stats = sanitizeStatsSnapshot(rawArgs.stats);
      const focus: Pob2WeightFocus | null =
        rawArgs.focus === undefined
          ? 'balanced'
          : typeof rawArgs.focus === 'string' && VALID_FOCUS.includes(rawArgs.focus as Pob2WeightFocus)
            ? (rawArgs.focus as Pob2WeightFocus)
            : null;
      if (
        !slot ||
        rarity === null ||
        itemName === null ||
        baseType === null ||
        !mods ||
        lv === null ||
        budget === null ||
        (rawArgs.exaltedPerDivine !== undefined && exaltedPerDivine === null) ||
        !league ||
        !stats ||
        !focus
      ) {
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
      const alvaRates =
        exaltedPerDivine !== null
          ? { exaltedPerDivine, chaosPerDivine: 25, exaltedPerChaos: exaltedPerDivine / 25 }
          : null;
      const advice = buildUpgradeAdvice([rating], stats, lv, league, budget, alvaRates, locale, null, focus, [item]);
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
      return asTextResult({
        ok: true,
        ruleCount: parsed.blocks.length,
        diagnostics: parsed.diagnostics,
      });
    }
    case 'poe2_session_parse': {
      const txt = readRequiredString(rawArgs, 'logText', MAX_DOC_TEXT_BYTES);
      if (!txt) return asTextResult({ ok: false, error: 'logText is required (<= 2 MB string)' }, true);
      const scope: ClientSessionScope | null =
        rawArgs.scope === undefined
          ? 'all'
          : rawArgs.scope === 'current' || rawArgs.scope === 'all'
            ? rawArgs.scope
            : null;
      if (!scope) return asTextResult({ ok: false, error: 'scope must be "current" or "all"' }, true);
      const freezeAtLastLog = readOptionalBoolean(rawArgs.freezeAtLastLog, true);
      if (freezeAtLastLog === null) {
        return asTextResult({ ok: false, error: 'freezeAtLastLog must be a boolean' }, true);
      }
      let sessionResetAtIso: string | null = null;
      if (rawArgs.sessionResetAtIso !== undefined) {
        if (
          typeof rawArgs.sessionResetAtIso !== 'string' ||
          !rawArgs.sessionResetAtIso.trim() ||
          rawArgs.sessionResetAtIso.length > 64 ||
          Number.isNaN(Date.parse(rawArgs.sessionResetAtIso.trim()))
        ) {
          return asTextResult({ ok: false, error: 'sessionResetAtIso must be a valid ISO timestamp string' }, true);
        }
        sessionResetAtIso = rawArgs.sessionResetAtIso.trim();
      }
      return asTextResult({
        ok: true,
        summary: parseClientLogLines(txt, { scope, freezeAtLastLog, sessionResetAtIso }),
      });
    }
    case 'poe2_trade2_url': {
      const slot = readRequiredString(rawArgs, 'slot', 64);
      const baseType = readOptionalString(rawArgs, 'baseType', 120, '');
      const lv = readFiniteNumber(rawArgs.characterLevel, null, 1, 100);
      const budget = readFiniteNumber(rawArgs.budgetDivine, 2, 0.01, 10000);
      const exaltedPerDivine = readFiniteNumber(rawArgs.exaltedPerDivine, null, 1, 100000);
      const league = validateLeagueName(rawArgs.league, null, ALVA_LEAGUES[0]);
      const stats = sanitizeStatsSnapshot(rawArgs.stats);
      const focus: Pob2WeightFocus | null =
        rawArgs.focus === undefined
          ? 'balanced'
          : typeof rawArgs.focus === 'string' && VALID_FOCUS.includes(rawArgs.focus as Pob2WeightFocus)
            ? (rawArgs.focus as Pob2WeightFocus)
            : null;
      if (
        !slot ||
        baseType === null ||
        lv === null ||
        budget === null ||
        (rawArgs.exaltedPerDivine !== undefined && exaltedPerDivine === null) ||
        !league ||
        !stats ||
        !focus
      ) {
        return asTextResult({ ok: false, error: 'Invalid arguments for poe2_trade2_url' }, true);
      }
      const locale = normalizeTrade2Locale(typeof rawArgs.locale === 'string' ? rawArgs.locale : 'en');
      const fakeRating = rateEquippedItem(
        { slot, id: 'q', rarity: 'Rare', name: 'Target', baseType, rawText: '', mods: [], implicits: [] },
        lv
      );
      const weighted = buildWeightedSlotUpgradeQuery(
        fakeRating,
        stats,
        lv,
        league,
        budget,
        null,
        focus,
        locale,
        undefined,
        exaltedPerDivine
      );
      const useWeighted = weighted.topWeights.length >= 2;
      const fallbackQuery = buildSlotUpgradeTradeQuery(fakeRating, stats, lv, budget, exaltedPerDivine);
      const query = useWeighted ? weighted.tradeQuery : fallbackQuery;
      const apiQuery = useWeighted ? weighted.apiQuery : fallbackQuery;
      const host = SUPPORTED_TRADE2_LOCALES[locale]?.host ?? 'https://www.pathofexile.com';
      const url = useWeighted
        ? weighted.tradeSearchUrl
        : `${host}/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(
            JSON.stringify(fallbackQuery)
          )}`;
      return asTextResult({
        ok: true,
        host,
        locale,
        usedWeightedSum: useWeighted,
        topWeights: weighted.topWeights.slice(0, 5),
        url,
        query,
        apiQuery,
      });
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
    case 'poe2_craft_plan': {
      const itemText = readRequiredString(rawArgs, 'itemText', MAX_ITEM_TEXT_BYTES);
      if (!itemText) return asTextResult({ ok: false, error: 'itemText is required (<= 32 KB string)' }, true);
      const parsed = parsePoe2ClipboardItem(itemText);
      if (!parsed) return asTextResult({ ok: false, error: 'Unrecognized PoE2 item text' }, true);
      const targetSlot = readOptionalString(rawArgs, 'targetSlot', 64, '');
      const marketMedianDivine = readFiniteNumber(rawArgs.marketMedianDivine, null, 0, 100000);
      const budgetDivine = readFiniteNumber(rawArgs.budgetDivine, 2, 0.01, 10000);
      const stats = sanitizeStatsSnapshot(rawArgs.stats);
      if (
        targetSlot === null ||
        (rawArgs.marketMedianDivine !== undefined && marketMedianDivine === null) ||
        budgetDivine === null ||
        !stats
      ) {
        return asTextResult({ ok: false, error: 'Invalid arguments for poe2_craft_plan' }, true);
      }
      let alvaOverview: AlvaOverviewPayload | null = null;
      if (rawArgs.alvaOverview !== undefined) {
        if (!isPlainObject(rawArgs.alvaOverview) || !Array.isArray(rawArgs.alvaOverview.items)) {
          return asTextResult({ ok: false, error: 'alvaOverview must be an object with an items array' }, true);
        }
        const items = sanitizeAlvaItems(rawArgs.alvaOverview.items);
        if (!items) return asTextResult({ ok: false, error: 'Invalid alvaOverview.items' }, true);
        const cr = isPlainObject(rawArgs.alvaOverview.coreRates) ? rawArgs.alvaOverview.coreRates : {};
        const exPerDiv =
          typeof cr.exaltedPerDivine === 'number' && Number.isFinite(cr.exaltedPerDivine) && cr.exaltedPerDivine > 0
            ? cr.exaltedPerDivine
            : 220;
        const chPerDiv =
          typeof cr.chaosPerDivine === 'number' && Number.isFinite(cr.chaosPerDivine) && cr.chaosPerDivine > 0
            ? cr.chaosPerDivine
            : 24;
        const exPerChaos =
          typeof cr.exaltedPerChaos === 'number' && Number.isFinite(cr.exaltedPerChaos) && cr.exaltedPerChaos > 0
            ? cr.exaltedPerChaos
            : Number((exPerDiv / chPerDiv).toFixed(4));
        alvaOverview = {
          league: typeof rawArgs.alvaOverview.league === 'string' ? rawArgs.alvaOverview.league : ALVA_LEAGUES[0],
          latestHourTs: 0,
          hoursIncluded: 1,
          coreRates: {
            exaltedPerDivine: exPerDiv,
            chaosPerDivine: chPerDiv,
            exaltedPerChaos: exPerChaos,
          },
          items,
          spreads: [],
          triangular: [],
        };
      }
      const statWeights = Object.keys(stats).length > 0 ? deriveHeuristicBuildWeights(stats) : null;
      const plan = buildItemCraftPlan({
        parsed,
        alvaOverview,
        statWeights,
        targetSlot: targetSlot || undefined,
        marketMedianDivine: marketMedianDivine ?? undefined,
        budgetDivine,
      });
      return asTextResult({ ok: true, plan });
    }
    case 'poe2_item_verdict': {
      const itemText = readRequiredString(rawArgs, 'itemText', MAX_ITEM_TEXT_BYTES);
      if (!itemText) return asTextResult({ ok: false, error: 'itemText is required (<= 32 KB string)' }, true);
      const parsed = parsePoe2ClipboardItem(itemText);
      if (!parsed) return asTextResult({ ok: false, error: 'Unrecognized PoE2 item text' }, true);
      const marketMedianDivine = readFiniteNumber(rawArgs.marketMedianDivine, null, 0, 100000);
      const marketMedianExalted = readFiniteNumber(rawArgs.marketMedianExalted, null, 0, 10000000);
      const marketListingsTotal = readFiniteNumber(rawArgs.marketListingsTotal, 0, 0, 1000000);
      const budgetDivine = readFiniteNumber(rawArgs.budgetDivine, 2, 0.01, 10000);
      const stats = sanitizeStatsSnapshot(rawArgs.stats);
      if (
        (rawArgs.marketMedianDivine !== undefined && marketMedianDivine === null) ||
        (rawArgs.marketMedianExalted !== undefined && marketMedianExalted === null) ||
        marketListingsTotal === null ||
        budgetDivine === null ||
        !stats
      ) {
        return asTextResult({ ok: false, error: 'Invalid arguments for poe2_item_verdict' }, true);
      }
      const statWeights = Object.keys(stats).length > 0 ? deriveHeuristicBuildWeights(stats) : null;
      const verdict = computeItemDecisionVerdict({
        parsed,
        marketMedianDivine: marketMedianDivine ?? undefined,
        marketMedianExalted: marketMedianExalted ?? undefined,
        marketListingsTotal,
        budgetDivine,
        statWeights,
      });
      return asTextResult({ ok: true, verdict });
    }
    case 'poe2_translate_pob2': {
      const itemText = readRequiredString(rawArgs, 'itemText', MAX_ITEM_TEXT_BYTES);
      if (!itemText) return asTextResult({ ok: false, error: 'itemText is required (<= 32 KB string)' }, true);
      const parsed = parsePoe2ClipboardItem(itemText);
      if (!parsed) return asTextResult({ ok: false, error: 'Unrecognized PoE2 item text' }, true);
      const entries = sanitizeStatEntries(rawArgs.statEntries);
      if (!entries) {
        return asTextResult({ ok: false, error: 'statEntries must be an array of <= 2000 { id, text, group, locale? } objects' }, true);
      }
      const index = entries.length > 0 ? buildTrade2StatIndex(entries) : null;
      const translation = translateClipboardItemToEnglishForPob2(parsed, index);
      return asTextResult({ ok: true, translation });
    }
    case 'poe2_filter_audit_alva': {
      const filterText = readRequiredString(rawArgs, 'filterText', MAX_DOC_TEXT_BYTES);
      if (!filterText) return asTextResult({ ok: false, error: 'filterText is required (<= 2 MB string)' }, true);
      const alvaItems = sanitizeAlvaItems(rawArgs.alvaItems);
      const minPriceDivine = readFiniteNumber(rawArgs.minPriceDivine, 0.05, 0, 10000);
      const league = validateLeagueName(rawArgs.league, null, ALVA_LEAGUES[0]);
      const simText =
        rawArgs.simulateItemText !== undefined
          ? readRequiredString(rawArgs, 'simulateItemText', MAX_ITEM_TEXT_BYTES)
          : undefined;
      if (
        !alvaItems ||
        minPriceDivine === null ||
        !league ||
        (rawArgs.simulateItemText !== undefined && !simText)
      ) {
        return asTextResult({ ok: false, error: 'Invalid arguments for poe2_filter_audit_alva' }, true);
      }
      const parsedFilter = parseLootFilter(filterText);
      const audit =
        alvaItems.length > 0 ? analyzeFilterAgainstAlva(parsedFilter, alvaItems, minPriceDivine) : [];
      const overrideSnippet = audit.length > 0 ? generateAlvaOverrideSnippet(audit, league) : '';
      let simulation = null;
      if (simText) {
        const parsedItem = parsePoe2ClipboardItem(simText);
        if (!parsedItem) {
          return asTextResult({ ok: false, error: 'Unrecognized PoE2 item text in simulateItemText' }, true);
        }
        simulation = simulateFilterForItem(parsedFilter, parsedItem);
      }
      return asTextResult({
        ok: true,
        ruleCount: parsedFilter.blocks.length,
        diagnostics: parsedFilter.diagnostics,
        audit,
        overrideSnippet,
        simulation,
      });
    }
    case 'poe2_vendor_regex': {
      const includeIds = readStringArray(rawArgs.includeIds, MAX_ARRAY_ITEMS, 80);
      if (!includeIds) return asTextResult({ ok: false, error: 'includeIds must be an array of <= 64 strings' }, true);
      const mode =
        rawArgs.mode === undefined
          ? 'or'
          : rawArgs.mode === 'or' || rawArgs.mode === 'and'
            ? rawArgs.mode
            : null;
      if (!mode) return asTextResult({ ok: false, error: 'mode must be "or" or "and"' }, true);
      const excludeCorrupted = readOptionalBoolean(rawArgs.excludeCorrupted, false);
      const locale = readStrictRegexLocale(rawArgs.locale);
      if (excludeCorrupted === null || locale === null) {
        return asTextResult({ ok: false, error: 'Invalid excludeCorrupted or locale for poe2_vendor_regex' }, true);
      }
      const unknownIds = includeIds.filter((id) => !VALID_VENDOR_TOKEN_IDS.has(id));
      return asTextResult({
        ok: true,
        result: buildVendorStashRegex(includeIds, mode, excludeCorrupted, locale),
        ...(unknownIds.length > 0
          ? { unknownIds, validIds: Array.from(VALID_VENDOR_TOKEN_IDS) }
          : {}),
      });
    }
    case 'poe2_meta_builds': {
      const query = readOptionalString(rawArgs, 'query', 120, '');
      const baseClass = readOptionalString(rawArgs, 'baseClass', 48, 'all');
      const tier =
        rawArgs.tier === undefined
          ? 'all'
          : typeof rawArgs.tier === 'string' && ['all', 'S', 'A', 'Leveling'].includes(rawArgs.tier)
            ? (rawArgs.tier as MetaBuildTier | 'all')
            : null;
      const playstyle =
        rawArgs.playstyle === undefined
          ? 'all'
          : typeof rawArgs.playstyle === 'string' &&
              ['all', 'ranged', 'melee', 'spell', 'minion', 'trap', 'dot'].includes(rawArgs.playstyle)
            ? (rawArgs.playstyle as MetaBuildPlaystyle | 'all')
            : null;
      const role =
        rawArgs.role === undefined
          ? 'all'
          : typeof rawArgs.role === 'string' &&
              ['all', 'starter', 'endgame', 'bossing', 'mapping', 'leveling', 'tanky', 'minions'].includes(
                rawArgs.role
              )
            ? (rawArgs.role as MetaBuildRole | 'all')
            : null;
      if (query === null || baseClass === null || !tier || !playstyle || !role) {
        return asTextResult({ ok: false, error: 'Invalid filter arguments for poe2_meta_builds' }, true);
      }
      const matches = filterMetaBuilds(META_BUILDS_CATALOG, {
        query: query || undefined,
        tier,
        baseClass,
        playstyle,
        role,
      });
      return asTextResult({ ok: true, count: matches.length, builds: matches, hubs: META_BUILD_HUBS });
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
