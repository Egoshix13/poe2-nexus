import { resolveCatalogItem } from './catalog.js';
import type { Trade2Locale } from './build-audit.js';
import type { AlvaItemPrice, AlvaOverviewPayload } from './types.js';

export type ItemRarity = 'Normal' | 'Magic' | 'Rare' | 'Unique' | 'Currency' | 'Gem' | 'Unknown';

export type Trade2ListingMode = 'securable' | 'available' | 'online' | 'any';

export interface ParsedClipboardMod {
  text: string;
  kind: 'implicit' | 'enchant' | 'rune' | 'explicit' | 'desecrated' | 'fractured';
  generation?: 'prefix' | 'suffix' | 'implicit' | 'corrupted' | 'enchant' | 'rune';
  tier?: number;
  modName?: string;
  tags?: string[];
  rollRange?: {
    min: number;
    max: number;
    value: number;
    perfectionPct: number;
  };
}

export interface ItemAffixSummary {
  prefixes: number;
  suffixes: number;
  maxPrefixes: number;
  maxSuffixes: number;
  openPrefixes: number;
  openSuffixes: number;
  t1Count: number;
  t2Count: number;
  hasAdvancedData: boolean;
  craftingGrade?: string;
}

export interface ParsedClipboardItem {
  raw: string;
  /** Language of the PoE2 game client that produced this clipboard snippet (drives regional Trade2 host routing). */
  clientLocale: Trade2Locale;
  itemClass: string;
  tradeCategory?: string;
  rarity: ItemRarity;
  name: string;
  baseType: string;
  stackSize?: { current: number; max: number };
  itemLevel?: number;
  areaLevel?: number;
  quality?: number;
  sockets?: number;
  gemLevel?: number;
  waystoneTier?: number;
  requiredLevel?: number;
  spirit?: number;
  corrupted: boolean;
  mirrored: boolean;
  unidentified: boolean;
  sanctified?: boolean;
  defenses: {
    armour?: number;
    evasion?: number;
    energyShield?: number;
    block?: number;
    q20Armour?: number;
    q20Evasion?: number;
    q20EnergyShield?: number;
  };
  offense: {
    physicalDps?: number;
    elementalDps?: number;
    totalDps?: number;
    q20PhysicalDps?: number;
    q20TotalDps?: number;
    attacksPerSecond?: number;
    critChance?: number;
  };
  mods: ParsedClipboardMod[];
  affixSummary?: ItemAffixSummary;
}

export interface AlvaPriceCheckMatch {
  item: AlvaItemPrice;
  stackCount: number;
  stackValueDivine: number;
  stackValueExalted: number;
  stackValueChaos: number;
  matchMethod: 'exact_en' | 'exact_fr' | 'normalized';
}

export interface Trade2StatEntry {
  id: string;
  text: string;
  group: string;
}

export interface Trade2RateLimitInfo {
  rule?: string;
  state?: string;
  remaining?: number;
  max?: number;
  windowSec?: number;
}

export interface Trade2ListingSummary {
  id: string;
  amount: number;
  currency: string;
  account: string;
  indexedAt: string;
  itemName: string;
  itemLevel?: number;
  corrupted?: boolean;
  isInstantBuyout?: boolean;
  fee?: number;
  whisper?: string;
  sellerStatus?: 'online' | 'afk' | 'securable' | 'offline';
  normalizedExalted?: number;
  normalizedDivine?: number;
  suspectedFixer?: boolean;
}

export interface Trade2PriceCheckResult {
  league: string;
  queryId: string;
  tradeUrl: string;
  total: number;
  listings: Trade2ListingSummary[];
  rateLimit?: Trade2RateLimitInfo;
  searchMs?: number;
  fetchMs?: number;
  elapsedMs?: number;
  cached?: boolean;
  staleFallback?: boolean;
  superseded?: boolean;
  fallbackKind?: 'rate_limit' | 'gateway' | 'base_broadened' | null;
  fallbackNote?: string | null;
  fetchError?: string | null;
  retriesUsed?: number;
}

export interface Trade2SearchProgressEvent {
  reqId?: string | null;
  stage?: 'searching' | 'queued' | 'retrying' | 'fetching';
  league: string;
  queryId?: string;
  tradeUrl?: string;
  total?: number;
  searchMs?: number;
  rateLimit?: Trade2RateLimitInfo;
  fallbackNote?: string | null;
  waitSecs?: number;
  queuePolicy?: 'search' | 'fetch';
  retryingAttempt?: number;
  retryingMax?: number;
  retryingStatus?: number;
}

export interface MatchedModFilter {
  key: string;
  statId: string | null;
  text: string;
  kind: ParsedClipboardMod['kind'] | 'pseudo';
  generation?: ParsedClipboardMod['generation'];
  tier?: number;
  modName?: string;
  tags?: string[];
  rollPerfectionPct?: number;
  rollValue: number | null;
  enabled: boolean;
  min?: number;
  max?: number;
  /** True when the item's mod polarity was inverted to match GGG's Trade2 stat (e.g. "reduced" -> "increased").
   *  UI keeps intuitive positive values (`min: 12` = "at least 12% reduced"), while Trade2 receives `{ max: -12 }`. */
  negated?: boolean;
  isPseudo?: boolean;
  /** Internal smart auto-check score (tier + roll perfection + weapon archetype + chase weight). */
  autoScore?: number;
  /** Short human-readable reason explaining why this mod was auto-selected (for tooltip). */
  autoReason?: string;
}

export type WeaponArchetype = 'caster' | 'attack' | 'none';

export interface WeaponDpsFilterPlan {
  archetype: WeaponArchetype;
  useTotalDps: boolean;
  usePhysicalDps: boolean;
  useElementalDps: boolean;
  totalDpsMin?: number;
  physicalDpsMin?: number;
  elementalDpsMin?: number;
  physicalShare: number;
  elementalShare: number;
}

export interface MatchModsOptions {
  /** Override whether a weapon DPS equipment filter is currently active (suppresses raw local phys/ele dmg lines). */
  dpsFilterActive?: boolean;
  /** Max explicit/implicit mods auto-enabled on non-unique items (defaults to 4). */
  maxAutoEnable?: number;
}

export interface Trade2PriceHistogramBucket {
  label: string;
  minEx: number;
  maxEx: number;
  count: number;
}

export interface Trade2PriceAnalytics {
  sampleCount: number;
  displayCurrency: 'divine' | 'exalted';
  minVal: number;
  q25Val: number;
  medianVal: number;
  q75Val: number;
  fixerCount: number;
  histogram: Trade2PriceHistogramBucket[];
  enrichedListings: Trade2ListingSummary[];
}

export interface AdvancedTrade2QueryOptions {
  listingMode: Trade2ListingMode;
  useBaseType: boolean;
  useCategory: boolean;
  includeItemLevel: boolean;
  includeSockets: boolean;
  includeDps: boolean;
  /** Optional explicit pDPS filter toggle (when omitted alongside includeElementalDps, uses smart Q20 split). */
  includePhysicalDps?: boolean;
  /** Optional explicit eDPS filter toggle (when omitted alongside includePhysicalDps, uses smart Q20 split). */
  includeElementalDps?: boolean;
  includeDefenses: boolean;
  includeSpirit: boolean;
  corruptedFilter: 'any' | 'yes' | 'no';
  collapseByAccount: boolean;
  modFilters: readonly MatchedModFilter[];
}

const ITEM_CLASS_TO_TRADE2_CATEGORY: Record<string, string> = {
  // English (verified against live GGG /api/trade2/data/filters)
  'amulets': 'accessory.amulet',
  'rings': 'accessory.ring',
  'belts': 'accessory.belt',
  'body armours': 'armour.chest',
  'boots': 'armour.boots',
  'gloves': 'armour.gloves',
  'helmets': 'armour.helmet',
  'shields': 'armour.shield',
  'tower shields': 'armour.towershield',
  'targes': 'armour.targe',
  'crest shields': 'armour.crestshield',
  'bucklers': 'armour.buckler',
  'foci': 'armour.focus',
  'quivers': 'armour.quiver',
  'bows': 'weapon.bow',
  'crossbows': 'weapon.crossbow',
  'claws': 'weapon.claw',
  'daggers': 'weapon.dagger',
  'flails': 'weapon.flail',
  'one hand axes': 'weapon.oneaxe',
  'one hand maces': 'weapon.onemace',
  'one hand swords': 'weapon.onesword',
  'two hand axes': 'weapon.twoaxe',
  'two hand maces': 'weapon.twomace',
  'two hand swords': 'weapon.twosword',
  'quarterstaves': 'weapon.warstaff',
  'spears': 'weapon.spear',
  'sceptres': 'weapon.sceptre',
  'staves': 'weapon.staff',
  'wands': 'weapon.wand',
  'talismans': 'weapon.talisman',
  'fishing rods': 'weapon.rod',
  'traps': 'weapon.trap',
  'jewels': 'jewel',
  'charms': 'flask.charm',
  'life flasks': 'flask.life',
  'mana flasks': 'flask.mana',
  'waystones': 'map.waystone',
  'map fragments': 'map.fragment',
  'tablets': 'map.tablet',
  'expedition logbooks': 'map.logbook',
  'breachstones': 'map.breachstone',
  'trial coins': 'map.barya',
  'djinn barya': 'map.barya',
  'inscribed ultimatums': 'map.ultimatum',
  'pinnacle keys': 'map.bosskey',
  'divination cards': 'card',
  'relics': 'sanctum.relic',
  'skill gems': 'gem.activegem',
  'support gems': 'gem.supportgem',
  'meta gems': 'gem.metagem',
  'omens': 'currency.omen',
  'augments': 'currency.socketable',
  'socketable': 'currency.socketable',
  'runes': 'currency.rune',
  'soul cores': 'currency.soulcore',
  'idols': 'currency.idol',
  'stackable currency': 'currency',
  // French
  'amulettes': 'accessory.amulet',
  'bagues': 'accessory.ring',
  'ceintures': 'accessory.belt',
  'armures de torse': 'armour.chest',
  'bottes': 'armour.boots',
  'gants': 'armour.gloves',
  'casques': 'armour.helmet',
  'boucliers': 'armour.shield',
  'pavois': 'armour.towershield',
  'écus': 'armour.crestshield',
  'bocles': 'armour.buckler',
  'focus': 'armour.focus',
  'carquois': 'armour.quiver',
  'arcs': 'weapon.bow',
  'arbalètes': 'weapon.crossbow',
  'griffes': 'weapon.claw',
  'dagues': 'weapon.dagger',
  'fléaux': 'weapon.flail',
  "fléaux d'armes": 'weapon.flail',
  'haches à une main': 'weapon.oneaxe',
  'masses à une main': 'weapon.onemace',
  'massues à une main': 'weapon.onemace',
  'épées à une main': 'weapon.onesword',
  'haches à deux mains': 'weapon.twoaxe',
  'masses à deux mains': 'weapon.twomace',
  'massues à deux mains': 'weapon.twomace',
  'épées à deux mains': 'weapon.twosword',
  'bâtons de guerre': 'weapon.warstaff',
  'bâtons de combat': 'weapon.warstaff',
  'lances': 'weapon.spear',
  'bâtons': 'weapon.staff',
  'baguettes': 'weapon.wand',
  'cannes à pêche': 'weapon.rod',
  'pièges': 'weapon.trap',
  'joyaux': 'jewel',
  'charmes': 'flask.charm',
  'flacons de vie': 'flask.life',
  'flacons de mana': 'flask.mana',
  'pierres de voie': 'map.waystone',
  'pierres de téléportation': 'map.waystone',
  'fragments de carte': 'map.fragment',
  'tablettes': 'map.tablet',
  "journaux d'expédition": 'map.logbook',
  'journaux de bord': 'map.logbook',
  'pierres de brèche': 'map.breachstone',
  "pièces d'épreuve": 'map.barya',
  'ultimatums gravés': 'map.ultimatum',
  "clés d'ultimatum": 'map.ultimatum',
  'clés de sommet': 'map.bosskey',
  'clés de la finalité': 'map.bosskey',
  'cartes divinatoires': 'card',
  'reliques': 'sanctum.relic',
  "gemmes d'aptitude": 'gem.activegem',
  'gemmes de soutien': 'gem.supportgem',
  'gemmes de méta': 'gem.metagem',
  'gemmes méta': 'gem.metagem',
  'présages': 'currency.omen',
  "noyaux d'âme": 'currency.soulcore',
  'idoles': 'currency.idol',
  'objets monétaires empilables': 'currency',
};

const RARITY_MAP: Record<string, ItemRarity> = {
  normal: 'Normal',
  normale: 'Normal',
  gewöhnlich: 'Normal',
  обычный: 'Normal',
  обычная: 'Normal',
  обычное: 'Normal',
  일반: 'Normal',
  magic: 'Magic',
  magique: 'Magic',
  magisch: 'Magic',
  mágico: 'Magic',
  mágica: 'Magic',
  волшебный: 'Magic',
  волшебная: 'Magic',
  волшебное: 'Magic',
  마법: 'Magic',
  rare: 'Rare',
  selten: 'Rare',
  raro: 'Rare',
  rara: 'Rare',
  редкий: 'Rare',
  редкая: 'Rare',
  редкое: 'Rare',
  희귀: 'Rare',
  unique: 'Unique',
  einzigartig: 'Unique',
  único: 'Unique',
  única: 'Unique',
  уникальный: 'Unique',
  уникальная: 'Unique',
  уникальное: 'Unique',
  고유: 'Unique',
  currency: 'Currency',
  'objet monétaire': 'Currency',
  devise: 'Currency',
  währung: 'Currency',
  moneda: 'Currency',
  валюта: 'Currency',
  moeda: 'Currency',
  화폐: 'Currency',
  gem: 'Gem',
  gemme: 'Gem',
  gemstone: 'Gem',
  gema: 'Gem',
  камень: 'Gem',
  젬: 'Gem',
};

function normalizeNumericText(raw: string): string {
  // Collapse comma/space thousands separators (e.g. "1,250" or "1 250" -> "1250") before handling EU decimal commas ("1,45" -> "1.45")
  return raw
    .replace(/(\d)[,\u00A0 ](\d{3})(?!\d)/g, '$1$2')
    .replace(/(\d)[,\u00A0 ](\d{3})(?!\d)/g, '$1$2')
    .replace(/(\d),(\d)/g, '$1.$2');
}

function parseDamageAvg(raw: string): number {
  let sum = 0;
  const clean = normalizeNumericText(raw);
  const matches = clean.matchAll(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/g);
  for (const m of matches) {
    sum += (Number(m[1]) + Number(m[2])) / 2;
  }
  return sum;
}

function parseFirstNumber(raw: string): number | undefined {
  const clean = normalizeNumericText(raw);
  const m = /([0-9]+(?:\.[0-9]+)?)/.exec(clean);
  return m ? Number(m[1]) : undefined;
}

function stripLeadingPrefix(line: string, prefixes: readonly string[]): string | null {
  const normLine = line.replace(/[’‘]/g, "'").toLowerCase();
  for (const p of prefixes) {
    const normP = p.replace(/[’‘]/g, "'").toLowerCase();
    if (normLine.startsWith(normP)) return line.slice(p.length).trim();
    // Support French PoE2 client typography with a space before the colon (e.g. "Rareté : Rare")
    if (normP.endsWith(':')) {
      const base = normP.slice(0, -1);
      if (normLine.startsWith(base)) {
        const rest = line.slice(base.length);
        const m = /^\s*:\s*(.*)$/.exec(rest);
        if (m) return m[1].trim();
      }
    }
  }
  return null;
}

function projectToQ20(currentVal: number, currentQuality: number, isCorrupted: boolean): number {
  if (isCorrupted || currentQuality >= 20 || currentQuality < 0 || currentVal <= 0) return currentVal;
  const base = currentVal / (1 + currentQuality / 100);
  return Number((base * 1.2).toFixed(1));
}

interface AdvancedModHeader {
  generation?: ParsedClipboardMod['generation'];
  kindOverride?: ParsedClipboardMod['kind'];
  tier?: number;
  modName?: string;
  tags?: string[];
}

/**
 * Parse PoE2 `Ctrl+Alt+C` advanced modifier header lines (EN & FR):
 * e.g. `{ Prefix Modifier "Merciless" (Tier: 1) — Damage, Physical }`
 *      `{ Fractured Suffix Modifier "of Celebration" (Tier: 2) — Attack, Speed }`
 *      `{ Modificateur de préfixe « Impitoyable » (Palier : 1) — Dégâts, Physique }`
 */
function parseAdvancedModHeader(line: string): AdvancedModHeader | null {
  if (!line.startsWith('{') || !line.endsWith('}')) return null;
  const inner = line.slice(1, -1).trim();
  if (!inner) return null;

  const [head, tagPart] = inner.split(/[—–]/).map((s) => s.trim());
  const headLow = head.toLowerCase();

  let generation: ParsedClipboardMod['generation'];
  if (headLow.includes('prefix') || headLow.includes('préfixe') || headLow.includes('prefixe')) {
    generation = 'prefix';
  } else if (headLow.includes('suffix') || headLow.includes('suffixe')) {
    generation = 'suffix';
  } else if (headLow.includes('implicit') || headLow.includes('implicite')) {
    generation = 'implicit';
  } else if (headLow.includes('corrupted') || headLow.includes('corrompu')) {
    generation = 'corrupted';
  } else if (headLow.includes('enchant')) {
    generation = 'enchant';
  } else if (headLow.includes('rune') || headLow.includes('augment')) {
    generation = 'rune';
  }

  let kindOverride: ParsedClipboardMod['kind'] | undefined;
  if (headLow.includes('fractured') || headLow.includes('fractur')) kindOverride = 'fractured';
  else if (headLow.includes('desecrated') || headLow.includes('profan')) kindOverride = 'desecrated';
  else if (generation === 'implicit' || generation === 'corrupted') kindOverride = 'implicit';
  else if (generation === 'enchant') kindOverride = 'enchant';
  else if (generation === 'rune') kindOverride = 'rune';

  const tierMatch = /\((?:Tier|Palier)\s*:\s*(\d+)\)/i.exec(head);
  const tier = tierMatch ? Number(tierMatch[1]) : undefined;

  const nameMatch = /["«]([^"»]+)["»]/.exec(head);
  const modName = nameMatch ? nameMatch[1].trim() : undefined;

  const tags = tagPart
    ? tagPart
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    : undefined;

  return { generation, kindOverride, tier, modName, tags };
}

/**
 * Extract PoE2 `Ctrl+Alt+C` roll range annotations like `176(170-179)%` or `Adds 28(25-32) to 54(48-60)`,
 * returning the clean stat text (for 100% GGG Trade2 stat matching) + computed roll perfection % (0-100).
 */
function stripAndMeasureRollRanges(rawLine: string): {
  cleanText: string;
  rollRange?: ParsedClipboardMod['rollRange'];
} {
  const ranges: Array<{ value: number; min: number; max: number; pct: number }> = [];
  const cleanText = rawLine.replace(
    /([+-]?\d+(?:\.\d+)?)\((-?\d+(?:\.\d+)?)\s*(?:-|–)\s*(-?\d+(?:\.\d+)?)\)/g,
    (_full, valStr: string, minStr: string, maxStr: string) => {
      const rawValue = Number(valStr);
      const a = Number(minStr);
      const b = Number(maxStr);
      // Handle rare lines formatted with a leading minus outside a positive range, e.g. `-12(10-15)%`
      const value = rawValue < 0 && a >= 0 && b >= 0 ? Math.abs(rawValue) : rawValue;
      const min = Math.min(a, b);
      const max = Math.max(a, b);
      const pct = max > min ? Math.max(0, Math.min(100, Math.round(((value - min) / (max - min)) * 100))) : 100;
      ranges.push({ value, min, max, pct });
      return valStr;
    }
  );

  if (ranges.length === 0) {
    return { cleanText };
  }
  const avgPct = Math.round(ranges.reduce((acc, r) => acc + r.pct, 0) / ranges.length);
  const first = ranges[0];
  return {
    cleanText,
    rollRange: {
      min: first.min,
      max: first.max,
      value: first.value,
      perfectionPct: avgPct,
    },
  };
}

/**
 * Parse a Path of Exile 2 `Ctrl+C` or `Ctrl+Alt+C` (Advanced Mod Description) item text snippet
 * (EN or FR client) into structured fields, affix tiers, open prefix/suffix counts,
 * weapon DPS, Q20 projections, defenses, stack size, and categorized modifiers.
 */
export function parsePoe2ClipboardItem(rawText: string): ParsedClipboardItem | null {
  // Normalize BOM, CRLF, French non-breaking spaces (\u00A0 / \u202F) and curly apostrophes (\u2018 / \u2019)
  const normalized = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/[\u00A0\u202F]/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .trim();
  const sections = normalized
    .split(/\n-{5,}\n/)
    .map((sec) => sec.split('\n').map((l) => l.trim()).filter(Boolean))
    .filter((lines) => lines.length > 0);

  if (sections.length === 0) return null;

  // Scope header & locale detection strictly to sections[0] so player Note: lines cannot spoof locale
  const headerText = sections[0].join('\n');
  const hasHeader =
    /^(?:Item Class|Rarity|Classe d['’]objet|Rareté|Gegenstandsklasse|Seltenheit|Clase de objeto|Rareza|Класс предмета|Редкость|Classe do Item|Raridade|아이템 종류|아이템 희귀도)\s*:/im.test(
      headerText
    );
  if (!hasHeader) {
    return null;
  }

  const clientLocale: Trade2Locale = /^(?:Classe d['’]objet|Rareté)\s*:/im.test(headerText)
    ? 'fr'
    : /^(?:Gegenstandsklasse|Seltenheit)\s*:/im.test(headerText)
      ? 'de'
      : /^(?:Clase de objeto|Rareza)\s*:/im.test(headerText)
        ? 'es'
        : /^(?:Класс предмета|Редкость)\s*:/im.test(headerText)
          ? 'ru'
          : /^(?:Classe do Item|Raridade)\s*:/im.test(headerText)
            ? 'pt'
            : /^(?:아이템 종류|아이템 희귀도)\s*:/im.test(headerText)
              ? 'ko'
              : 'en';

  let itemClass = 'Unknown';
  let rarity: ItemRarity = 'Unknown';
  let name = '';
  let baseType = '';

  const header = sections[0];
  const titleLines: string[] = [];
  for (const line of header) {
    const cls = stripLeadingPrefix(line, [
      'Item Class:',
      "Classe d'objet:",
      'Gegenstandsklasse:',
      'Clase de objeto:',
      'Класс предмета:',
      'Classe do Item:',
      '아이템 종류:',
    ]);
    if (cls !== null) {
      itemClass = cls;
      continue;
    }
    const rar = stripLeadingPrefix(line, [
      'Rarity:',
      'Rareté:',
      'Seltenheit:',
      'Rareza:',
      'Редкость:',
      'Raridade:',
      '아이템 희귀도:',
    ]);
    if (rar !== null) {
      const rarKey = rar.toLowerCase();
      rarity = Object.prototype.hasOwnProperty.call(RARITY_MAP, rarKey)
        ? RARITY_MAP[rarKey]
        : 'Unknown';
      continue;
    }
    if (!line.startsWith('<<')) {
      titleLines.push(line);
    }
  }

  if (titleLines.length >= 2) {
    name = titleLines[0];
    baseType = titleLines[1];
  } else if (titleLines.length === 1) {
    name = titleLines[0];
    baseType = titleLines[0];
  }

  let stackSize: { current: number; max: number } | undefined;
  let itemLevel: number | undefined;
  let areaLevel: number | undefined;
  let quality: number | undefined;
  let sockets: number | undefined;
  let gemLevel: number | undefined;
  let waystoneTier: number | undefined;
  let requiredLevel: number | undefined;
  let spirit: number | undefined;
  let corrupted = false;
  let mirrored = false;
  let unidentified = false;
  let sanctified = false;

  const defenses: ParsedClipboardItem['defenses'] = {};
  const offense: ParsedClipboardItem['offense'] = {};
  let physAvg = 0;
  let elemAvg = 0;
  let chaosAvg = 0;
  const mods: ParsedClipboardMod[] = [];
  const modAdvGroupIds: Array<number | undefined> = [];
  let advGroupSeq = 0;

  for (let sIdx = 1; sIdx < sections.length; sIdx++) {
    const sec = sections[sIdx];
    const joined = sec.join('\n');

    if (sec.length === 1 && /^(Corrupted|Corrompue?)$/i.test(sec[0])) {
      corrupted = true;
      continue;
    }
    if (sec.length === 1 && /^(Mirrored|Reflétée?)$/i.test(sec[0])) {
      mirrored = true;
      continue;
    }
    if (sec.length === 1 && /^(Unidentified|Non identifiée?)$/i.test(sec[0])) {
      unidentified = true;
      continue;
    }
    if (sec.length === 1 && /^(Sanctified|Sanctifiée?)$/i.test(sec[0])) {
      sanctified = true;
      continue;
    }

    let consumedAsMeta = false;
    let pendingAdv: (AdvancedModHeader & { groupId: number }) | null = null;
    const sectionHasTaggedMod = sec.some((l) =>
      /\((?:implicit|implicite|enchant|enchantement|rune|augment|augmentée?|desecrated|profanée?|fractured|fracturée?)\)$/i.test(
        l
      )
    );
    const modCandidates: Array<ParsedClipboardMod & { _untagged?: boolean; _advGroupId?: number }> = [];

    for (const line of sec) {
      if (line.startsWith('{') && line.endsWith('}')) {
        const adv = parseAdvancedModHeader(line);
        if (adv) {
          advGroupSeq += 1;
          pendingAdv = { ...adv, groupId: advGroupSeq };
          continue;
        }
      }
      if (/^(Corrupted|Corrompue?)$/i.test(line)) {
        corrupted = true;
        continue;
      }
      if (/^(Mirrored|Reflétée?)$/i.test(line)) {
        mirrored = true;
        continue;
      }
      if (/^(Unidentified|Non identifiée?)$/i.test(line)) {
        unidentified = true;
        continue;
      }
      if (/^(Sanctified|Sanctifiée?)$/i.test(line)) {
        sanctified = true;
        continue;
      }

      const stackRest = stripLeadingPrefix(line, ['Stack Size:', 'Taille de pile:']);
      if (stackRest !== null) {
        const m = /(\d(?:[\d, \t]*\d)?)\s*\/\s*(\d(?:[\d, \t]*\d)?)/.exec(stackRest);
        if (m) {
          stackSize = {
            current: Number(m[1].replace(/[,\s]/g, '')),
            max: Number(m[2].replace(/[,\s]/g, '')),
          };
        }
        consumedAsMeta = true;
        continue;
      }

      const ilvlRest = stripLeadingPrefix(line, ['Item Level:', "Niveau de l'objet:"]);
      if (ilvlRest !== null) {
        itemLevel = parseFirstNumber(ilvlRest);
        consumedAsMeta = true;
        continue;
      }

      const areaLvlRest = stripLeadingPrefix(line, ['Area Level:', 'Niveau de la zone:']);
      if (areaLvlRest !== null) {
        areaLevel = parseFirstNumber(areaLvlRest);
        consumedAsMeta = true;
        continue;
      }

      const qualRest = stripLeadingPrefix(line, ['Quality:', 'Qualité:']);
      if (qualRest !== null) {
        quality = parseFirstNumber(qualRest);
        consumedAsMeta = true;
        continue;
      }

      const sockRest = stripLeadingPrefix(line, ['Sockets:', 'Châsses:']);
      if (sockRest !== null) {
        // Strip "(augmented)" / "(augmenté)" before counting standalone socket tokens (avoids counting 'a'/'g'!)
        const cleanSockets = sockRest.replace(/\([^)]*\)/g, '');
        sockets = (cleanSockets.match(/\b[SRGBWA]\b/gi) || []).length;
        consumedAsMeta = true;
        continue;
      }

      const tierRest = stripLeadingPrefix(line, [
        'Waystone Tier:',
        'Palier de pierre de voie:',
        'Palier de pierre de téléportation:',
      ]);
      if (tierRest !== null) {
        waystoneTier = parseFirstNumber(tierRest);
        consumedAsMeta = true;
        continue;
      }

      const lvlRest = stripLeadingPrefix(line, ['Level:', 'Niveau:']);
      if (
        lvlRest !== null &&
        (rarity === 'Gem' ||
          /uncut|gemme.*brute/i.test(name) ||
          /uncut|gemme.*brute/i.test(baseType))
      ) {
        gemLevel = parseFirstNumber(lvlRest);
        consumedAsMeta = true;
        continue;
      }

      const reqRest = stripLeadingPrefix(line, ['Requires:', 'Requis:']);
      if (reqRest !== null) {
        const lvl = /(?:Level|Niveau)\s+(\d+)/i.exec(reqRest);
        if (lvl) requiredLevel = Number(lvl[1]);
        consumedAsMeta = true;
        continue;
      }

      const spiritRest = stripLeadingPrefix(line, ['Spirit:', 'Esprit:']);
      if (spiritRest !== null) {
        spirit = parseFirstNumber(spiritRest);
        consumedAsMeta = true;
        continue;
      }

      const arRest = stripLeadingPrefix(line, ['Armour:', 'Armure:']);
      if (arRest !== null) {
        defenses.armour = parseFirstNumber(arRest);
        consumedAsMeta = true;
        continue;
      }

      const evRest = stripLeadingPrefix(line, ['Evasion Rating:', "Score d'Évasion:"]);
      if (evRest !== null) {
        defenses.evasion = parseFirstNumber(evRest);
        consumedAsMeta = true;
        continue;
      }

      const esRest = stripLeadingPrefix(line, ['Energy Shield:', "Bouclier d'énergie:"]);
      if (esRest !== null) {
        defenses.energyShield = parseFirstNumber(esRest);
        consumedAsMeta = true;
        continue;
      }

      const blkRest = stripLeadingPrefix(line, ['Block chance:', 'Chances de blocage:', 'Chances de Bloquer:']);
      if (blkRest !== null) {
        defenses.block = parseFirstNumber(blkRest);
        consumedAsMeta = true;
        continue;
      }

      const physRest = stripLeadingPrefix(line, ['Physical Damage:', 'Dégâts physiques:']);
      if (physRest !== null) {
        physAvg = parseDamageAvg(physRest);
        consumedAsMeta = true;
        continue;
      }

      const elemRest = stripLeadingPrefix(line, [
        'Elemental Damage:',
        'Fire Damage:',
        'Cold Damage:',
        'Lightning Damage:',
        'Dégâts élémentaires:',
        'Dégâts de feu:',
        'Dégâts de froid:',
        'Dégâts de foudre:',
      ]);
      if (elemRest !== null) {
        elemAvg += parseDamageAvg(elemRest);
        consumedAsMeta = true;
        continue;
      }

      const chaosRest = stripLeadingPrefix(line, ['Chaos Damage:', 'Dégâts de chaos:']);
      if (chaosRest !== null) {
        chaosAvg += parseDamageAvg(chaosRest);
        consumedAsMeta = true;
        continue;
      }

      const apsRest = stripLeadingPrefix(line, ['Attacks per Second:', 'Attaques par seconde:']);
      if (apsRest !== null) {
        offense.attacksPerSecond = parseFirstNumber(apsRest);
        consumedAsMeta = true;
        continue;
      }

      const critRest = stripLeadingPrefix(line, ['Critical Hit Chance:', 'Chances de coup critique:']);
      if (critRest !== null) {
        offense.critChance = parseFirstNumber(critRest);
        consumedAsMeta = true;
        continue;
      }

      if (
        line.startsWith('Note:') ||
        line.startsWith('Place into ') ||
        line.startsWith('Right click ') ||
        line.startsWith('Shift click ') ||
        line.startsWith('Can be socketed') ||
        line.startsWith('Requirements:') ||
        line.startsWith('Reload Time:') ||
        line.startsWith('Temps de rechargement') ||
        line.startsWith('Clic droit') ||
        line.startsWith('Maj + clic') ||
        line.startsWith('Placez ') ||
        line.startsWith('Hold Alt') ||
        line.startsWith('Maintenez Alt')
      ) {
        consumedAsMeta = true;
        continue;
      }

      const pushModLine = (
        rawModText: string,
        defaultKind: ParsedClipboardMod['kind'],
        isTaggedSuffix = false
      ) => {
        const { cleanText, rollRange } = stripAndMeasureRollRanges(rawModText);
        const kind = pendingAdv?.kindOverride ?? defaultKind;
        // If a multi-line implicit/rune/enchant/fractured/desecrated mod only puts "(rune)" on its final line,
        // propagate its kind back to the immediately preceding untagged lines in this section.
        if (isTaggedSuffix && !pendingAdv) {
          for (let j = modCandidates.length - 1; j >= 0; j--) {
            if (modCandidates[j]._untagged) {
              modCandidates[j].kind = kind;
              modCandidates[j]._untagged = false;
            } else {
              break;
            }
          }
        }
        modCandidates.push({
          text: cleanText,
          kind,
          generation: pendingAdv?.generation,
          tier: pendingAdv?.tier,
          modName: pendingAdv?.modName,
          tags: pendingAdv?.tags,
          rollRange,
          _untagged: !isTaggedSuffix && !pendingAdv,
          _advGroupId: pendingAdv?.groupId,
        });
      };

      // Always capture Grants Skill lines even when preceded by Spirit/Damage metadata in the same section!
      if (/^(?:Grants Skill|Conf[èe]re l['’]aptitude|Octroie l['’]aptitude)\s*:/i.test(line)) {
        pushModLine(line.replace(/\s*\((?:implicit|implicite)\)$/i, '').trim(), 'explicit', true);
        continue;
      }

      if (/\((?:implicit|implicite)\)$/i.test(line)) {
        if (pendingAdv?.kindOverride && pendingAdv.kindOverride !== 'implicit') pendingAdv = null;
        pushModLine(line.replace(/\s*\((?:implicit|implicite)\)$/i, '').trim(), 'implicit', true);
      } else if (/\((?:enchant|enchantement)\)$/i.test(line)) {
        if (pendingAdv?.kindOverride && pendingAdv.kindOverride !== 'enchant') pendingAdv = null;
        pushModLine(line.replace(/\s*\((?:enchant|enchantement)\)$/i, '').trim(), 'enchant', true);
      } else if (/\((?:rune|augment|augmentée?)\)$/i.test(line)) {
        if (pendingAdv?.kindOverride && pendingAdv.kindOverride !== 'rune') pendingAdv = null;
        pushModLine(line.replace(/\s*\((?:rune|augment|augmentée?)\)$/i, '').trim(), 'rune', true);
      } else if (/\((?:desecrated|profanée?)\)$/i.test(line)) {
        if (pendingAdv?.kindOverride && pendingAdv.kindOverride !== 'desecrated') pendingAdv = null;
        pushModLine(line.replace(/\s*\((?:desecrated|profanée?)\)$/i, '').trim(), 'desecrated', true);
      } else if (/\((?:fractured|fracturée?)\)$/i.test(line)) {
        if (pendingAdv?.kindOverride && pendingAdv.kindOverride !== 'fractured') pendingAdv = null;
        pushModLine(line.replace(/\s*\((?:fractured|fracturée?)\)$/i, '').trim(), 'fractured', true);
      } else if (!consumedAsMeta && !joined.startsWith('Note:')) {
        const isFlavorOrReminder =
          line.startsWith('"') ||
          line.startsWith('«') ||
          (line.startsWith('(') && line.endsWith(')'));
        const looksLikeMod =
          Boolean(pendingAdv) ||
          sectionHasTaggedMod ||
          /[0-9%+]/.test(line) ||
          /Grants Skill|Cannot be|Cannot |Always|Immune|Your |Enemies |Attacks |Spells |Area has |Players are |Monsters |Culling Strike|Coup de grâce|Allocates |Alloue |Bonded:|Adds |Ajoute |Confère |Octroie |Les joueurs |Les monstres |Ne peut pas |Toujours /i.test(
            line
          ) ||
          // Keep wrapped continuation lines of multi-line PoE2 stats (129 stats in GGG Trade2 contain \n!)
          (modCandidates.length > 0 && !isFlavorOrReminder);
        if (looksLikeMod && !isFlavorOrReminder) {
          pushModLine(line, 'explicit', false);
        }
      }
    }

    for (const { _untagged: _drop, _advGroupId, ...cleanMod } of modCandidates) {
      mods.push(cleanMod);
      modAdvGroupIds.push(_advGroupId);
    }
  }

  const q = quality ?? 0;
  const canProjectQ20 = !corrupted && !mirrored && q < 20;
  if (offense.attacksPerSecond && (physAvg > 0 || elemAvg > 0 || chaosAvg > 0)) {
    const aps = offense.attacksPerSecond;
    if (physAvg > 0) {
      offense.physicalDps = Number((physAvg * aps).toFixed(1));
      if (canProjectQ20) {
        offense.q20PhysicalDps = projectToQ20(offense.physicalDps, q, false);
      }
    }
    if (elemAvg > 0) {
      offense.elementalDps = Number((elemAvg * aps).toFixed(1));
    }
    offense.totalDps = Number(((physAvg + elemAvg + chaosAvg) * aps).toFixed(1));
    if (canProjectQ20 && offense.q20PhysicalDps) {
      const nonPhysDps = (elemAvg + chaosAvg) * aps;
      offense.q20TotalDps = Number((offense.q20PhysicalDps + nonPhysDps).toFixed(1));
    }
  }

  if (canProjectQ20) {
    if (defenses.armour) defenses.q20Armour = Math.round(projectToQ20(defenses.armour, q, false));
    if (defenses.evasion) defenses.q20Evasion = Math.round(projectToQ20(defenses.evasion, q, false));
    if (defenses.energyShield) {
      defenses.q20EnergyShield = Math.round(projectToQ20(defenses.energyShield, q, false));
    }
  }

  if (!name) return null;

  // Strip Superior quality prefix/suffix from Normal or Unidentified items (e.g. Unidentified Superior Waxed Jacket -> Waxed Jacket)
  if ((rarity === 'Normal' || unidentified) && baseType) {
    baseType = baseType
      .replace(/^Superior\s+/i, '')
      .replace(/\s+de qualité supérieure$/i, '')
      .trim();
  }

  const itemClassKey = itemClass.toLowerCase();
  const tradeCategory = Object.prototype.hasOwnProperty.call(
    ITEM_CLASS_TO_TRADE2_CATEGORY,
    itemClassKey
  )
    ? ITEM_CLASS_TO_TRADE2_CATEGORY[itemClassKey]
    : undefined;

  // Summarize Prefix / Suffix slots & Tier distribution from Ctrl+Alt+C advanced mod lines
  let affixSummary: ItemAffixSummary | undefined;
  const hasAdvancedData = mods.some((m) => m.generation === 'prefix' || m.generation === 'suffix');
  if (hasAdvancedData && (rarity === 'Rare' || rarity === 'Magic')) {
    const seenPrefixMods = new Set<string>();
    const seenSuffixMods = new Set<string>();
    let t1Count = 0;
    let t2Count = 0;
    const countedTiers = new Set<string>();

    for (let i = 0; i < mods.length; i++) {
      const m = mods[i];
      const modKey = `${m.generation}:${m.modName ?? (modAdvGroupIds[i] !== undefined ? `grp:${modAdvGroupIds[i]}` : i)}`;
      if (m.generation === 'prefix') seenPrefixMods.add(modKey);
      else if (m.generation === 'suffix') seenSuffixMods.add(modKey);
      if (m.tier && !countedTiers.has(modKey)) {
        countedTiers.add(modKey);
        if (m.tier === 1) t1Count++;
        else if (m.tier === 2) t2Count++;
      }
    }

    const isJewel = tradeCategory === 'jewel';
    const maxPerSide = rarity === 'Magic' ? 1 : isJewel ? 2 : 3;
    const prefixes = Math.min(maxPerSide, seenPrefixMods.size);
    const suffixes = Math.min(maxPerSide, seenSuffixMods.size);
    const openPrefixes = Math.max(0, maxPerSide - prefixes);
    const openSuffixes = Math.max(0, maxPerSide - suffixes);

    const gradeParts: string[] = [];
    if (t1Count > 0) gradeParts.push(`${t1Count}× T1`);
    if (t2Count > 0) gradeParts.push(`${t2Count}× T2`);
    if (openPrefixes > 0) gradeParts.push(`+${openPrefixes} Open P`);
    if (openSuffixes > 0) gradeParts.push(`+${openSuffixes} Open S`);

    affixSummary = {
      prefixes,
      suffixes,
      maxPrefixes: maxPerSide,
      maxSuffixes: maxPerSide,
      openPrefixes,
      openSuffixes,
      t1Count,
      t2Count,
      hasAdvancedData: true,
      craftingGrade: gradeParts.join(' · ') || undefined,
    };
  }

  return {
    raw: normalized,
    clientLocale,
    itemClass,
    tradeCategory,
    rarity,
    name,
    baseType,
    stackSize,
    itemLevel,
    areaLevel,
    quality,
    sockets,
    gemLevel,
    waystoneTier,
    requiredLevel,
    spirit,
    corrupted,
    mirrored,
    unidentified,
    ...(sanctified ? { sanctified: true } : {}),
    defenses,
    offense,
    mods,
    affixSummary,
  };
}

// ============================================================
// Live GGG 9,447-Stat Matcher & Smart Auto-Selector
// ============================================================

export interface Trade2StatIndex {
  byGroupTemplate: Map<string, Trade2StatEntry[]>;
  anyGroupTemplate: Map<string, Trade2StatEntry[]>;
  byStrippedSignature: Map<string, Trade2StatEntry[]>;
  pseudoResId?: string;
  pseudoLifeId?: string;
  pseudoAllAttrId?: string;
}

/** Normalize a mod line OR GGG stat template into a canonical hashable pattern */
export function normalizeStatTemplate(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u00A0\u202F]/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/\s*\(local(?:e)?\)\s*/g, ' ')
    .replace(/\s*\(augment(?:ed|ée?)\)\s*/g, ' ')
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/[+-]#/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

const STRIP_FILLER_WORDS = new Set([
  'to',
  'of',
  'the',
  'a',
  'an',
  'all',
  'maximum',
  'max',
  'de',
  'du',
  'des',
  'la',
  'le',
  'les',
  'au',
  'aux',
  'à',
  'maximale',
  'maximal',
]);

function buildStrippedSignature(normTmpl: string): string {
  const tokens = normTmpl
    .replace(/[^a-zà-ÿ#% ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !STRIP_FILLER_WORDS.has(w));
  return tokens.join(' ');
}

function flipPolarityTemplate(normTmpl: string): string | null {
  const tryFlip = (re: RegExp, repl: string): string | null => {
    const out = normTmpl.replace(re, repl);
    return out !== normTmpl ? out : null;
  };
  // English polarity pairs (GGG stores hundreds of "reduced"/"less"/"slower"/"shorter"/"lower"/"fewer" mods as negated stats!)
  const pairs: Array<[RegExp, string]> = [
    [/\breduced\b/g, 'increased'],
    [/\bincreased\b/g, 'reduced'],
    [/\bless\b/g, 'more'],
    [/\bmore\b/g, 'less'],
    [/\bslower\b/g, 'faster'],
    [/\bfaster\b/g, 'slower'],
    [/\bshorter\b/g, 'longer'],
    [/\blonger\b/g, 'shorter'],
    [/\blower\b/g, 'higher'],
    [/\bhigher\b/g, 'lower'],
    [/\bfewer\b/g, 'more'],
    // French GGG polarity pairs — Unicode-safe boundaries (JS \b breaks on accented chars like é!)
    [/(^|[^a-zà-ÿ])de réduction(?=$|[^a-zà-ÿ])/g, "$1d'augmentation"],
    [/(^|[^a-zà-ÿ])d'augmentation(?=$|[^a-zà-ÿ])/g, '$1de réduction'],
    [/(^|[^a-zà-ÿ])réduit(e?s?)(?=$|[^a-zà-ÿ])/g, '$1augmenté$2'],
    [/(^|[^a-zà-ÿ])augmenté(e?s?)(?=$|[^a-zà-ÿ])/g, '$1réduit$2'],
    [/(^|[^a-zà-ÿ])de moins(?=$|[^a-zà-ÿ])/g, '$1de plus'],
    [/(^|[^a-zà-ÿ])de plus(?=$|[^a-zà-ÿ])/g, '$1de moins'],
    [/(^|[^a-zà-ÿ])plus lent(?:e)?(s?)(?=$|[^a-zà-ÿ])/g, '$1plus rapide$2'],
    [/(^|[^a-zà-ÿ])plus rapide(s?)(?=$|[^a-zà-ÿ])/g, '$1plus lent$2'],
    [/(^|[^a-zà-ÿ])plus courte(s?)(?=$|[^a-zà-ÿ])/g, '$1plus longue$2'],
    [/(^|[^a-zà-ÿ])plus court(s?)(?=$|[^a-zà-ÿ])/g, '$1plus long$2'],
    [/(^|[^a-zà-ÿ])plus longue(s?)(?=$|[^a-zà-ÿ])/g, '$1plus courte$2'],
    [/(^|[^a-zà-ÿ])plus long(s?)(?=$|[^a-zà-ÿ])/g, '$1plus court$2'],
  ];
  for (const [re, repl] of pairs) {
    const flipped = tryFlip(re, repl);
    if (flipped) return flipped;
  }
  return null;
}

export function extractModRollValue(text: string): number | null {
  const nums = Array.from(text.matchAll(/[+-]?\d+(?:\.\d+)?/g)).map((m) => Number(m[0]));
  if (nums.length === 0) return null;
  if (
    nums.length >= 2 &&
    /(?:adds|ajoute(?:\s+de)?|conf[èe]re(?:\s+de)?|infligent(?:\s+de)?|ont(?:\s+de)?)\s+[+-]?\d+(?:\.\d+)?\s+(?:to|à)\s+[+-]?\d+(?:\.\d+)?/i.test(
      text
    )
  ) {
    return Number(((nums[0] + nums[1]) / 2).toFixed(1));
  }
  return nums[0];
}

export function buildTrade2StatIndex(entries: readonly Trade2StatEntry[]): Trade2StatIndex {
  const byGroupTemplate = new Map<string, Trade2StatEntry[]>();
  const anyGroupTemplate = new Map<string, Trade2StatEntry[]>();
  const byStrippedSignature = new Map<string, Trade2StatEntry[]>();
  let pseudoResId: string | undefined;
  let pseudoLifeId: string | undefined;
  let pseudoAllAttrId: string | undefined;

  for (const e of entries) {
    const tmpl = normalizeStatTemplate(e.text);
    const gk = `${e.group}:${tmpl}`;
    let gList = byGroupTemplate.get(gk);
    if (!gList) {
      gList = [];
      byGroupTemplate.set(gk, gList);
    }
    gList.push(e);

    let aList = anyGroupTemplate.get(tmpl);
    if (!aList) {
      aList = [];
      anyGroupTemplate.set(tmpl, aList);
    }
    aList.push(e);

    const sig = buildStrippedSignature(tmpl);
    if (sig.split(' ').length >= 3) {
      let sList = byStrippedSignature.get(sig);
      if (!sList) {
        sList = [];
        byStrippedSignature.set(sig, sList);
      }
      sList.push(e);
    }

    if (e.group === 'pseudo') {
      const low = e.text.toLowerCase();
      if (
        !pseudoResId &&
        (e.id === 'pseudo.pseudo_total_elemental_resistance' ||
          low.includes('total elemental resistance') ||
          low.includes('résistances élémentaires au total') ||
          low.includes('résistance élémentaire totale'))
      ) {
        pseudoResId = e.id;
      }
      if (
        !pseudoLifeId &&
        (e.id === 'pseudo.pseudo_total_life' ||
          low.includes('total maximum life') ||
          low.includes('vie maxi au total') ||
          low.includes('vie maximale totale'))
      ) {
        pseudoLifeId = e.id;
      }
      if (
        !pseudoAllAttrId &&
        (e.id === 'pseudo.pseudo_total_all_attributes' ||
          low.includes('total to all attributes') ||
          low.includes('tous les attributs au total'))
      ) {
        pseudoAllAttrId = e.id;
      }
    }
  }

  return {
    byGroupTemplate,
    anyGroupTemplate,
    byStrippedSignature,
    pseudoResId,
    pseudoLifeId,
    pseudoAllAttrId,
  };
}

/**
 * Determine whether a stat with both `(Local)` and Global Trade2 variants should select `(Local)`.
 * Verified against all 9 `(Local)` entries in live GGG `/api/trade2/data/stats` (EN + FR):
 * - Weapon-local ONLY (`weapon.*`): Attack Speed, Accuracy Rating, Culling Strike
 * - Armour/Shield-local ONLY (`armour.*` EXCEPT `armour.quiver`!): Armour, Evasion, Energy Shield, Block chance
 * Gloves/Quivers with Attack Speed or Accuracy, Quivers with ES/EV, and Weapons with global Armour/ES/EV MUST use Global!
 */
export function shouldPreferLocalForStat(tradeCategory: string | undefined, normTmpl: string): boolean {
  if (!tradeCategory) return false;
  const isWeaponLocalStat =
    normTmpl === '#% increased attack speed' ||
    normTmpl === "#% d'augmentation de la vitesse d'attaque" ||
    normTmpl === '# to accuracy rating' ||
    normTmpl === '# au score de précision' ||
    normTmpl === 'culling strike' ||
    normTmpl === 'coup de grâce';

  if (isWeaponLocalStat) {
    return tradeCategory.startsWith('weapon.');
  }

  const isArmourLocalStat =
    normTmpl === '# to armour' ||
    normTmpl === "# à l'armure" ||
    normTmpl === '#% increased armour' ||
    normTmpl === "#% d'augmentation de l'armure" ||
    normTmpl === '# to evasion rating' ||
    normTmpl === "# au score d'évasion" ||
    normTmpl === '#% increased evasion rating' ||
    normTmpl === "#% d'augmentation du score d'évasion" ||
    normTmpl === '# to maximum energy shield' ||
    normTmpl === "# de bouclier d'énergie maximal" ||
    normTmpl === '#% increased block chance' ||
    normTmpl === "#% d'augmentation des chances de bloquer";

  if (isArmourLocalStat) {
    return tradeCategory.startsWith('armour.') && tradeCategory !== 'armour.quiver';
  }

  return false;
}

function pickBestStatEntry(
  candidates: readonly Trade2StatEntry[] | undefined,
  preferLocal: boolean
): Trade2StatEntry | null {
  if (!candidates || candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  if (preferLocal) {
    const loc = candidates.find((c) => c.text.toLowerCase().includes('(local'));
    if (loc) return loc;
  } else {
    const glob = candidates.find((c) => !c.text.toLowerCase().includes('(local'));
    if (glob) return glob;
  }
  return candidates[0];
}

const CASTER_WEAPON_CATEGORIES = new Set([
  'weapon.wand',
  'weapon.staff',
  'weapon.sceptre',
  'armour.focus',
]);

const ATTACK_WEAPON_CATEGORIES = new Set([
  'weapon.bow',
  'weapon.crossbow',
  'weapon.claw',
  'weapon.dagger',
  'weapon.flail',
  'weapon.oneaxe',
  'weapon.onemace',
  'weapon.onesword',
  'weapon.twoaxe',
  'weapon.twomace',
  'weapon.twosword',
  'weapon.warstaff',
  'weapon.spear',
  'weapon.talisman',
  'weapon.trap',
]);

const PDPS_IMPORTANT_CATEGORIES = new Set([
  'weapon.oneaxe',
  'weapon.twoaxe',
  'weapon.onesword',
  'weapon.twosword',
  'weapon.onemace',
  'weapon.twomace',
  'weapon.bow',
  'weapon.warstaff',
  'weapon.crossbow',
  'weapon.spear',
  'weapon.flail',
  'weapon.trap',
  'weapon.dagger',
  'weapon.claw',
]);

/** Classify an item into a PoE2 weapon archetype (`caster`, `attack`, or `none`). */
export function getWeaponArchetype(tradeCategory: string | undefined): WeaponArchetype {
  if (!tradeCategory) return 'none';
  if (CASTER_WEAPON_CATEGORIES.has(tradeCategory)) return 'caster';
  if (ATTACK_WEAPON_CATEGORIES.has(tradeCategory)) return 'attack';
  return 'none';
}

/** True for attack weapon classes where high physical DPS is a primary pricing axis (EE2 `isPdpsImportant`). */
export function isPdpsImportantCategory(tradeCategory: string | undefined): boolean {
  return Boolean(tradeCategory && PDPS_IMPORTANT_CATEGORIES.has(tradeCategory));
}

/**
 * Compute an Exiled Exchange 2 / Xiletrade-inspired Q20 DPS split plan for Trade2 `equipment_filters`:
 * - Caster weapons (Wand / Staff / Sceptre / Focus) never auto-enable attack DPS.
 * - Dominant physical (>= 67% share on physical-relevant bases) auto-enables `pDPS` (plus `DPS` if ele >= 15%).
 * - Dominant elemental (>= 67% share) auto-enables `eDPS` without constraining low base phys.
 * - Hybrid attack weapons auto-enable `total DPS` only (avoiding 0-result double-filtering).
 */
export function computeWeaponDpsFilterPlan(
  parsed: ParsedClipboardItem,
  tolerance = 0.85
): WeaponDpsFilterPlan {
  const archetype = getWeaponArchetype(parsed.tradeCategory);
  const totalVal = parsed.offense.q20TotalDps ?? parsed.offense.totalDps ?? 0;
  const physVal = parsed.offense.q20PhysicalDps ?? parsed.offense.physicalDps ?? 0;
  const eleVal = parsed.offense.elementalDps ?? 0;
  const physicalShare = totalVal > 0 ? Math.min(1, physVal / totalVal) : 0;
  const elementalShare = totalVal > 0 ? Math.min(1, eleVal / totalVal) : 0;

  if (archetype !== 'attack' || totalVal <= 50) {
    return {
      archetype,
      useTotalDps: false,
      usePhysicalDps: false,
      useElementalDps: false,
      physicalShare,
      elementalShare,
    };
  }

  const physImportant = isPdpsImportantCategory(parsed.tradeCategory);
  const isDominantPhys = physImportant && physVal > 50 && physicalShare >= 0.67;
  const isDominantEle = eleVal > 50 && elementalShare >= 0.67;
  const hasMeaningfulEle = eleVal > 50 && elementalShare >= 0.15;

  if (isDominantPhys) {
    return {
      archetype,
      useTotalDps: hasMeaningfulEle,
      usePhysicalDps: true,
      useElementalDps: false,
      ...(hasMeaningfulEle ? { totalDpsMin: Math.floor(totalVal * tolerance) } : {}),
      physicalDpsMin: Math.floor(physVal * tolerance),
      physicalShare,
      elementalShare,
    };
  }

  if (isDominantEle) {
    return {
      archetype,
      useTotalDps: false,
      usePhysicalDps: false,
      useElementalDps: true,
      elementalDpsMin: Math.floor(eleVal * tolerance),
      physicalShare,
      elementalShare,
    };
  }

  return {
    archetype,
    useTotalDps: true,
    usePhysicalDps: false,
    useElementalDps: false,
    totalDpsMin: Math.floor(totalVal * tolerance),
    physicalShare,
    elementalShare,
  };
}

/**
 * Xiletrade-aligned PoE2 redundancy check: only suppresses the 5 raw local weapon damage lines
 * already absorbed by `pDPS`/`eDPS`/`DPS` on attack weapons when a DPS filter is active.
 * Intentionally keeps Attack Speed, Crit Chance/Damage, +Skills, +Projectiles, Chaos Damage,
 * Gain % as Extra, Elemental Damage with Attacks, and all Spell/Caster lines!
 */
export function isRedundantLocalWeaponDpsMod(
  text: string,
  tradeCategory: string | undefined,
  dpsFilterActive: boolean
): boolean {
  if (!dpsFilterActive || getWeaponArchetype(tradeCategory) !== 'attack') return false;
  const tmpl = normalizeStatTemplate(text);
  return (
    tmpl === '#% increased physical damage' ||
    tmpl === "#% d'augmentation des dégâts physiques" ||
    /^adds # to # (?:physical|fire|cold|lightning) damage$/.test(tmpl) ||
    /^ajoute (?:de )?# à # dégâts (?:physiques|de feu|de froid|de foudre)$/.test(tmpl)
  );
}

interface ModAutoScoreResult {
  score: number;
  eligible: boolean;
  reason?: string;
  isIndividualEleRes: boolean;
}

function isIndividualElementalResistanceLine(low: string): boolean {
  if (
    low.includes('all elemental resistances') ||
    low.includes('toutes les résistances élémentaires')
  ) {
    return false;
  }
  return (
    /\bto (?:fire|cold|lightning) resistance\b/.test(low) ||
    /(?:^|[^a-zà-ÿ])[àa] la r[ée]sistance (?:au feu|au froid|[àa] la foudre)(?=$|[^a-zà-ÿ])/.test(low)
  );
}

function isJunkOrDefensiveTrapMod(low: string): boolean {
  const tmpl = normalizeStatTemplate(low);
  return (
    low.includes('reduced extra damage from critical') ||
    low.includes('extra damage from critical hits') ||
    low.includes('réduit les dégâts supplémentaires des coups critiques') ||
    low.includes('dégâts supplémentaires des coups critiques') ||
    low.includes('reduced attribute requirements') ||
    low.includes('réduit les prérequis') ||
    low.includes('prérequis réduits') ||
    low.includes('light radius') ||
    low.includes('rayon de lumière') ||
    low.includes('thorns') ||
    low.includes('épines') ||
    low.includes('reflects ') ||
    low.includes('renvoie ') ||
    /\b(?:life|mana) on kill\b/.test(low) ||
    /(?:vie|mana) par ennemi tu[ée]/.test(low) ||
    tmpl === '# to accuracy rating' ||
    tmpl === '# au score de précision' ||
    low.includes('stun threshold') ||
    low.includes("seuil d'étourdissement")
  );
}

function isNonPlayerTargetText(low: string): boolean {
  return (
    /\b(?:minion|minions|monster|monsters|enemy|enemies|allies|ally|totem|totems|companion|companions)\b/.test(
      low
    ) ||
    /(?:^|[^a-zà-ÿ])(?:sbire|sbires|monstre|monstres|ennemi|ennemis|alli[ée]s?|totem|totems|compagnon|compagnons)(?=$|[^a-zà-ÿ])/.test(
      low
    )
  );
}

/**
 * Score a resolved item modifier for automatic Trade2 price-check selection by combining:
 * - Weapon archetype awareness (`caster` / `sceptre` / `attack` / non-weapon)
 * - Universal PoE2 chase mods (`+Level of Skills`, `+Arrows/Projectiles`, `Gain % as Extra`, `Spirit`, etc.)
 * - `Ctrl+Alt+C` affix tier (`T1` +40, `T2` +25, `T3` +12, `T5+` -18) + EE2-style `T1/T2` fallback
 * - Roll perfection % within tier (`>=80%` +10, `>=50%` +4, `<20%` -6)
 * - Sidekick-style `fractured` priority (+60) & `desecrated` bonus (+20)
 */
export function scoreModForAutoSelect(
  mod: {
    statId: string | null;
    text: string;
    kind: ParsedClipboardMod['kind'] | 'pseudo';
    tier?: number;
    rollPerfectionPct?: number;
    rollValue: number | null;
  },
  parsed: ParsedClipboardItem
): ModAutoScoreResult {
  const low = mod.text.toLowerCase();
  const isIndividualEleRes = isIndividualElementalResistanceLine(low);

  if (!mod.statId || isJunkOrDefensiveTrapMod(low)) {
    return { score: 0, eligible: false, isIndividualEleRes };
  }

  const archetype = getWeaponArchetype(parsed.tradeCategory);
  const isSceptre = parsed.tradeCategory === 'weapon.sceptre';
  const isCrossbow = parsed.tradeCategory === 'weapon.crossbow';
  const isNonPlayerTarget = isNonPlayerTargetText(low);

  // Granted Skill lines on Sceptres/Staves/Wands (EE2 checks >= 19)
  if (/^(?:grants skill|conf[èe]re l'aptitude|octroie l'aptitude)\s*:/i.test(mod.text)) {
    const lvl = mod.rollValue ?? 0;
    const isStrongSkill = lvl >= 19;
    return {
      score: isStrongSkill ? 96 : 30,
      eligible: isStrongSkill,
      reason: isStrongSkill ? `Skill Lv${lvl}` : undefined,
      isIndividualEleRes: false,
    };
  }

  let base = 0;
  let tag = '';

  // 1) Universal S-Tier chase mods
  if (
    /\bto level of (?:all )?[^.\n]{0,40}(?:skill|spell|attack|melee|projectile|minion|chaos|fire|cold|lightning|physical)/i.test(
      low
    ) ||
    /au niveau de (?:toutes les )?[^.\n]{0,40}(?:aptitude|sort|attaque|m[êe]l[ée]e|projectile|sbire)/i.test(
      low
    )
  ) {
    base = 120;
    tag = '+Skills';
  } else if (
    /\b(?:fire|fires) #? ?additional arrow|\badditional (?:arrow|projectile)|\badditional arrows\b|\b\d+ additional (?:arrow|projectile)/i.test(
      low
    ) ||
    /(?:fl[èe]che|projectile)s? suppl[ée]mentaire/i.test(low)
  ) {
    base = 115;
    tag = '+Proj';
  } else if (
    /\bgain\s+\d+%?\s+of [^.\n]{0,48}as extra (?:fire|cold|lightning|chaos|physical)/i.test(low) ||
    /(?:gagne|ajoute)\s+\d+%?\s+[^.\n]{0,48}(?:en tant que |en )d[ée]g[âa]ts [^.\n]{0,32}suppl[ée]mentaires/i.test(low) ||
    /\d+%\s+des d[ée]g[âa]ts gagn[ée]s en tant que d[ée]g[âa]ts [^.\n]{0,32}suppl[ée]mentaires/i.test(low)
  ) {
    base = 105;
    tag = 'Gain Extra';
  } else if (/\bmovement speed\b|vitesse de d[ée]placement/.test(low) && !low.includes('penalty')) {
    base = 105;
    tag = 'Move Speed';
  } else if (/\bcharm slot\b|emplacement de charme/.test(low)) {
    base = 95;
    tag = '+Charm Slot';
  } else if (/\bto spirit\b|\bincreased spirit\b|[àa] l'esprit|augmentation de l'esprit/.test(low)) {
    base = isSceptre || parsed.tradeCategory === 'accessory.amulet' || parsed.tradeCategory === 'armour.chest' ? 95 : 70;
    tag = 'Spirit';
  } else if (/\bchance to deal double damage\b|d[ée]g[âa]ts doubl[ée]s/.test(low)) {
    base = 90;
    tag = 'Double Dmg';
  } else if (/\bculling strike\b|coup de gr[âa]ce/.test(low)) {
    base = 85;
    tag = 'Culling';
  } else if (/\bskills chain\b|encha[îi]nent/.test(low)) {
    base = 82;
    tag = '+Chain';
  }

  // 2) Archetype-specific weapon / offhand multipliers
  if (base === 0 && archetype === 'caster') {
    if (/\bcast speed\b|vitesse d'incantation/.test(low) && !isNonPlayerTarget) {
      base = 90;
      tag = 'Cast Speed';
    } else if (
      /\bincreased (?:spell|(?:fire|cold|lightning|chaos|physical|elemental)(?: spell)?) damage\b/.test(
        low
      ) ||
      /d'augmentation des d[ée]g[âa]ts (?:des sorts|de feu|de froid|de foudre|de chaos|[ée]l[ée]mentaires)/.test(
        low
      )
    ) {
      if (!isNonPlayerTarget && !low.includes('with attacks') && !low.includes('avec les attaques')) {
        base = 85;
        tag = 'Spell/Ele Dmg';
      } else if (isSceptre && (low.includes('minion') || low.includes('allies') || low.includes('sbire') || low.includes('alli'))) {
        base = 90;
        tag = 'Minion/Ally Dmg';
      }
    } else if (
      isSceptre &&
      /\b(?:minions|allies in your presence)\b|sbires|alli[ée]s/.test(low) &&
      /\b(?:damage|attack speed|cast speed)\b|d[ée]g[âa]ts|vitesse/.test(low)
    ) {
      base = 82;
      tag = 'Sceptre Aura';
    } else if (
      /\bcritical (?:hit |strike )?damage bonus\b|\bcritical (?:strike )?multiplier\b|(?:bonus de |aux )d[ée]g[âa]ts (?:des coups )?critiques/.test(
        low
      )
    ) {
      base = 86;
      tag = 'Crit Dmg';
    } else if (
      /\bcritical (?:hit |strike )?chance\b|chances de coup critique/.test(low) &&
      !isNonPlayerTarget
    ) {
      base = 80;
      tag = 'Crit Chance';
    } else if (/\bmaximum mana\b|mana maximal/.test(low) && !isNonPlayerTarget) {
      base = 75;
      tag = 'Mana';
    } else if (/\bto intelligence\b|[àa] l'intelligence|d'intelligence/.test(low)) {
      base = 55;
      tag = 'Int';
    }
  } else if (base === 0 && archetype === 'attack') {
    if (
      /\bcritical (?:hit |strike )?damage bonus\b|\bcritical (?:strike )?multiplier\b|(?:bonus de |aux )d[ée]g[âa]ts (?:des coups )?critiques/.test(
        low
      )
    ) {
      base = 95;
      tag = 'Crit Dmg';
    } else if (
      /\bcritical (?:hit |strike )?chance\b|chances de coup critique/.test(low) &&
      !isNonPlayerTarget
    ) {
      base = 92;
      tag = 'Crit Chance';
    } else if (/\battack speed\b|vitesse d'attaque/.test(low) && !isNonPlayerTarget) {
      base = 88;
      tag = 'Attack Speed';
    } else if (
      /\belemental damage with attacks\b|\belemental damage with attack skills\b|d[ée]g[âa]ts [ée]l[ée]mentaires avec les attaques/.test(
        low
      )
    ) {
      base = 88;
      tag = 'EDWA';
    } else if (
      /\bincreased (?:attack|projectile) damage\b|d'augmentation des d[ée]g[âa]ts (?:d'attaque|des projectiles)/.test(
        low
      ) &&
      !isNonPlayerTarget
    ) {
      base = 78;
      tag = 'Attack Dmg';
    } else if (isCrossbow && /\breduced reload time\b|temps de rechargement/.test(low)) {
      base = 78;
      tag = 'Reload';
    } else if (
      /\badds \d+(?:\.\d+)? to \d+(?:\.\d+)? chaos damage\b|ajoute (?:de )?\d+(?:\.\d+)? [àa] \d+(?:\.\d+)? d[ée]g[âa]ts de chaos/.test(
        low
      )
    ) {
      base = 72;
      tag = 'Flat Chaos';
    } else if (
      /\b(?:onslaught|tailwind|elusive|intimidate|unnerve)\b|\bassaut\b/.test(low)
    ) {
      base = 76;
      tag = 'Chase Buff';
    } else if (/\bprojectile speed\b|vitesse des projectiles/.test(low)) {
      base = 62;
      tag = 'Proj Speed';
    } else if (/\bleeched as (?:life|mana)\b|drain[ée]s? en (?:vie|mana)/.test(low)) {
      base = 60;
      tag = 'Leech';
    }
  }

  // 3) Universal gear / jewellery / armour high-value mods
  if (base === 0) {
    if (/\brarity of items found\b|raret[ée] des objets trouv[ée]s/.test(low)) {
      base = 85;
      tag = 'Rarity';
    } else if (/\bmaximum life\b|vie maximale/.test(low) && !isNonPlayerTarget) {
      base = 85;
      tag = 'Life';
    } else if (
      (/\b(?:maximum|increased) energy shield\b|bouclier d'[ée]nergie maximal|d'augmentation du bouclier d'[ée]nergie/.test(
        low
      )) &&
      !isNonPlayerTarget
    ) {
      base = 82;
      tag = 'Energy Shield';
    } else if (/\bcast speed\b|vitesse d'incantation/.test(low) && !isNonPlayerTarget) {
      base = 84;
      tag = 'Cast Speed';
    } else if (/\battack speed\b|vitesse d'attaque/.test(low) && !isNonPlayerTarget) {
      base = 82;
      tag = 'Attack Speed';
    } else if (
      /\bcritical (?:hit |strike )?damage bonus\b|\bcritical (?:strike )?multiplier\b|(?:bonus de |aux )d[ée]g[âa]ts (?:des coups )?critiques/.test(
        low
      )
    ) {
      base = 84;
      tag = 'Crit Dmg';
    } else if (/\bcritical (?:hit |strike )?chance\b|chances de coup critique/.test(low) && !isNonPlayerTarget) {
      base = 80;
      tag = 'Crit Chance';
    } else if (
      (/\ball elemental resistances\b|toutes les r[ée]sistances [ée]l[ée]mentaires/.test(low)) &&
      !isNonPlayerTarget
    ) {
      base = 82;
      tag = 'All Ele Res';
    } else if (/\bchaos resistance\b|r[ée]sistance au chaos/.test(low) && !isNonPlayerTarget) {
      base = 78;
      tag = 'Chaos Res';
    } else if (
      /\bincreased (?:spell damage|elemental damage with attacks|elemental damage with attack skills)\b|d'augmentation des d[ée]g[âa]ts (?:des sorts|[ée]l[ée]mentaires avec les attaques)/.test(
        low
      ) &&
      !isNonPlayerTarget
    ) {
      base = 82;
      tag = 'Dmg Mult';
    } else if (
      /\badds \d+(?:\.\d+)? to \d+(?:\.\d+)? (?:physical|fire|cold|lightning|chaos) damage to attacks\b|ajoute (?:de )?\d+(?:\.\d+)? [àa] \d+(?:\.\d+)? d[ée]g[âa]ts [^.\n]{0,32} aux attaques/.test(
        low
      )
    ) {
      base = 72;
      tag = 'Flat Attack';
    } else if (/\bto all attributes\b|[àa] tous les attributs/.test(low)) {
      base = 72;
      tag = 'All Attrs';
    } else if (isIndividualEleRes && !isNonPlayerTarget) {
      base = 62;
      tag = 'Ele Res';
    } else if (/\bmaximum mana\b|mana maximal/.test(low) && !isNonPlayerTarget) {
      base = 60;
      tag = 'Mana';
    } else if (
      /\bto (?:strength|dexterity|intelligence)\b|[àa] la (?:force|dext[ée]rit[ée])|[àa] l'intelligence|(?:^|[^a-zà-ÿ])(?:de force|de dext[ée]rit[ée]|d'intelligence)(?=$|[^a-zà-ÿ])/.test(
        low
      )
    ) {
      base = 55;
      tag = 'Attribute';
    } else if (/\bincreased physical damage\b|d'augmentation des d[ée]g[âa]ts physiques/.test(low) && !isNonPlayerTarget) {
      base = 78;
      tag = 'Phys Dmg';
    }
  }

  // 4) Special mod kind bonuses (Sidekick fractured rule + PoE2 desecrated)
  let kindBonus = 0;
  let kindTag = '';
  if (mod.kind === 'fractured') {
    kindBonus = 60;
    kindTag = 'Fractured';
  } else if (mod.kind === 'desecrated') {
    kindBonus = 20;
    kindTag = 'Desecrated';
  }

  // 5) EE2-style Tier fallback: if Ctrl+Alt+C reports T1/T2 on any non-junk explicit mod, treat it as valuable!
  if (base === 0 && (mod.tier === 1 || mod.tier === 2) && (mod.kind === 'explicit' || mod.kind === 'fractured' || mod.kind === 'desecrated')) {
    base = 50;
    tag = 'High Tier';
  }

  // 6) Tier weighting (so T1/T2 strictly outrank T5/T6 regardless of item line order!)
  let tierBonus = 0;
  let tierTag = '';
  if (mod.tier !== undefined) {
    tierTag = `T${mod.tier}`;
    if (mod.tier === 1) tierBonus = 40;
    else if (mod.tier === 2) tierBonus = 25;
    else if (mod.tier === 3) tierBonus = 12;
    else if (mod.tier >= 5) tierBonus = -18;
  }

  // 7) Roll perfection weighting within tier (0-100%)
  let perfBonus = 0;
  if (mod.rollPerfectionPct !== undefined) {
    if (mod.rollPerfectionPct >= 80) perfBonus = 10;
    else if (mod.rollPerfectionPct >= 50) perfBonus = 4;
    else if (mod.rollPerfectionPct < 20) perfBonus = -6;
  }

  const totalScore = base + kindBonus + tierBonus + perfBonus;
  const eligible = (base > 0 || mod.kind === 'fractured') && totalScore >= 65;
  const reasonParts = [tierTag, kindTag, tag].filter(Boolean);
  return {
    score: totalScore,
    eligible,
    reason: reasonParts.length > 0 ? reasonParts.join(' · ') : undefined,
    isIndividualEleRes,
  };
}

/**
 * Compute a Trade2 minimum roll filter with smart tolerance:
 * - Small integers 1..5 (+3 Skills, +2 Arrows, +1 Charm Slot) stay exact.
 * - Fractional / decimal rolls (+4.67% Crit, 0.8% Leech, 1.5% Regen) scale cleanly to 2 decimals without ever rounding UP!
 * - Integers > 5 scale with floor(val * tolerance).
 */
export function computeSmartMinRoll(val: number | null, tolerance = 0.85): number | undefined {
  if (val === null || !Number.isFinite(val) || val <= 0) return undefined;
  if (Number.isInteger(val) && val <= 5) return val;
  if (!Number.isInteger(val)) {
    return Number((val * tolerance).toFixed(2));
  }
  return Math.max(1, Math.floor(val * tolerance));
}

function resolveStatEntryForText(
  text: string,
  modKind: ParsedClipboardMod['kind'],
  tradeCategory: string | undefined,
  index: Trade2StatIndex
): { matched: Trade2StatEntry | null; negated: boolean; tmpl: string } {
  const tmpl = normalizeStatTemplate(text);
  const preferLocal = shouldPreferLocalForStat(tradeCategory, tmpl);
  const isSkillLine = /^(?:grants skill|conf[èe]re l['’]aptitude|octroie l['’]aptitude)\s*:/i.test(text);
  const preferredGroup = isSkillLine
    ? 'skill'
    : tradeCategory === 'sanctum.relic' && modKind === 'explicit'
      ? 'sanctum'
      : modKind === 'rune'
        ? 'rune'
        : modKind;

  let matched: Trade2StatEntry | null =
    pickBestStatEntry(index.byGroupTemplate.get(`${preferredGroup}:${tmpl}`), preferLocal) ||
    pickBestStatEntry(index.byGroupTemplate.get(`explicit:${tmpl}`), preferLocal) ||
    pickBestStatEntry(index.anyGroupTemplate.get(tmpl), preferLocal);
  let negated = false;

  // Stage 2: Polarity flip (e.g. "14% reduced Movement Speed Penalty" -> "#% increased Movement Speed Penalty" with negated sign!)
  const flipped = !matched ? flipPolarityTemplate(tmpl) : null;
  if (!matched && flipped) {
    const flippedLocal = shouldPreferLocalForStat(tradeCategory, flipped);
    matched =
      pickBestStatEntry(index.byGroupTemplate.get(`${preferredGroup}:${flipped}`), flippedLocal) ||
      pickBestStatEntry(index.byGroupTemplate.get(`explicit:${flipped}`), flippedLocal) ||
      pickBestStatEntry(index.anyGroupTemplate.get(flipped), flippedLocal);
    if (matched) {
      negated = true;
    }
  }

  // Stage 3: Stripped filler-word signature fallback (direct first, then polarity-flipped!)
  if (!matched) {
    const sig = buildStrippedSignature(tmpl);
    if (sig.split(' ').length >= 3) {
      const candidates = index.byStrippedSignature.get(sig);
      const preferred = candidates?.filter((c) => c.group === preferredGroup || c.group === 'explicit');
      matched = pickBestStatEntry(preferred && preferred.length > 0 ? preferred : candidates, preferLocal);
    }
  }
  if (!matched && flipped) {
    const flippedSig = buildStrippedSignature(flipped);
    if (flippedSig.split(' ').length >= 3) {
      const flippedLocal = shouldPreferLocalForStat(tradeCategory, flipped);
      const candidates = index.byStrippedSignature.get(flippedSig);
      const preferred = candidates?.filter((c) => c.group === preferredGroup || c.group === 'explicit');
      matched = pickBestStatEntry(preferred && preferred.length > 0 ? preferred : candidates, flippedLocal);
      if (matched) {
        negated = true;
      }
    }
  }

  return { matched, negated, tmpl };
}

/** Match every parsed item mod to GGG's live Trade2 stat IDs + synthesize Pseudo Total Elemental Res
 *  + smart ranked auto-check (weapon archetype + tier + roll perfection + fractured + Xiletrade/EE2 DPS split). */
export function matchItemModsToTrade2Stats(
  parsed: ParsedClipboardItem,
  index: Trade2StatIndex | null,
  options?: MatchModsOptions
): MatchedModFilter[] {
  const out: MatchedModFilter[] = [];
  let totalEleRes = 0;
  let eleResCount = 0;

  const maxAutoEnable = parsed.rarity === 'Unique' ? 0 : (options?.maxAutoEnable ?? 4);
  const autoPlan = computeWeaponDpsFilterPlan(parsed);
  const dpsFilterActive =
    options?.dpsFilterActive !== undefined
      ? options.dpsFilterActive
      : autoPlan.useTotalDps || autoPlan.usePhysicalDps || autoPlan.useElementalDps;

  for (let i = 0; i < parsed.mods.length; i++) {
    const mod = parsed.mods[i];
    let effectiveText = mod.text;
    let matched: Trade2StatEntry | null = null;
    let negated = false;
    let tmpl = normalizeStatTemplate(mod.text);

    if (index) {
      const single = resolveStatEntryForText(mod.text, mod.kind, parsed.tradeCategory, index);
      matched = single.matched;
      negated = single.negated;
      tmpl = single.tmpl;

      // Multi-line GGG Trade2 stat merger (129 stats span 2..4 lines with \n, e.g. Crossbows, Tablets, Runes, Uniques!)
      if (!matched) {
        const maxSpan = Math.min(4, parsed.mods.length - i);
        for (let span = 2; span <= maxSpan; span++) {
          let sameKind = true;
          const parts: string[] = [mod.text];
          for (let k = 1; k < span; k++) {
            const nextMod = parsed.mods[i + k];
            if (nextMod.kind !== mod.kind) {
              sameKind = false;
              break;
            }
            parts.push(nextMod.text);
          }
          if (!sameKind) break;
          const combined = parts.join(' ');
          const multi = resolveStatEntryForText(combined, mod.kind, parsed.tradeCategory, index);
          if (multi.matched) {
            effectiveText = combined;
            matched = multi.matched;
            negated = multi.negated;
            tmpl = multi.tmpl;
            i += span - 1;
            break;
          }
        }
      }
    }

    const rollValue = extractModRollValue(effectiveText);

    // Track elemental resistance for Pseudo Total Ele Res synthesis (EN + FR, excluding minion/monster/ally lines!)
    const low = effectiveText.toLowerCase();
    const isNonPlayerResTarget = isNonPlayerTargetText(low);
    if (!isNonPlayerResTarget && rollValue && rollValue > 0) {
      if (
        low.includes('to all elemental resistances') ||
        low.includes('à toutes les résistances élémentaires')
      ) {
        totalEleRes += rollValue * 3;
        eleResCount += 2;
      } else if (
        /to (?:fire|cold|lightning) and (?:fire|cold|lightning) resistances/i.test(low) ||
        /aux r[ée]sistances (?:au feu|au froid|[àa] la foudre) et (?:au feu|au froid|[àa] la foudre)/i.test(low)
      ) {
        totalEleRes += rollValue * 2;
        eleResCount += 2;
      } else if (
        low.includes('to fire resistance') ||
        low.includes('to cold resistance') ||
        low.includes('to lightning resistance') ||
        low.includes('à la résistance au feu') ||
        low.includes('à la résistance au froid') ||
        low.includes('à la résistance à la foudre')
      ) {
        totalEleRes += rollValue;
        eleResCount += 1;
      }
    }

    out.push({
      key: `mod:${i}:${matched?.id ?? tmpl}`,
      statId: matched?.id ?? null,
      text: effectiveText,
      kind: mod.kind,
      generation: mod.generation,
      tier: mod.tier,
      modName: mod.modName,
      tags: mod.tags,
      rollPerfectionPct: mod.rollRange?.perfectionPct,
      rollValue,
      enabled: false,
      min: computeSmartMinRoll(rollValue),
      ...(negated ? { negated: true } : {}),
    });
  }

  const pseudoEleResEnabled =
    eleResCount >= 2 && totalEleRes >= 30 && Boolean(index?.pseudoResId) && parsed.rarity !== 'Unique';

  // Ranked auto-selection: score all non-redundant mods first, then enable top N regardless of line order!
  if (parsed.rarity !== 'Unique' && maxAutoEnable > 0) {
    const candidates: Array<{
      idx: number;
      score: number;
      tier: number;
      perf: number;
      reason?: string;
    }> = [];

    for (let idx = 0; idx < out.length; idx++) {
      const m = out[idx];
      if (!m.statId) continue;
      if (isRedundantLocalWeaponDpsMod(m.text, parsed.tradeCategory, dpsFilterActive)) {
        continue;
      }
      const scored = scoreModForAutoSelect(m, parsed);
      m.autoScore = scored.score;
      if (scored.reason) m.autoReason = scored.reason;
      if (!scored.eligible) continue;
      // Avoid double-filtering Fire/Cold/Lightning Res when Pseudo Total Elemental Resistance is active
      if (pseudoEleResEnabled && scored.isIndividualEleRes) continue;

      candidates.push({
        idx,
        score: scored.score,
        tier: m.tier ?? 99,
        perf: m.rollPerfectionPct ?? -1,
        reason: scored.reason,
      });
    }

    candidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (b.perf !== a.perf) return b.perf - a.perf;
      return a.idx - b.idx;
    });

    for (const c of candidates.slice(0, maxAutoEnable)) {
      out[c.idx].enabled = true;
    }
  }

  // Prepend synthesized Pseudo Total Elemental Resistance if >= 2 res lines (just like EE2!)
  if (eleResCount >= 2 && totalEleRes >= 30 && index?.pseudoResId) {
    out.unshift({
      key: `pseudo:ele-res`,
      statId: index.pseudoResId,
      text: `+${Math.round(totalEleRes)}% Total Elemental Resistance (Pseudo)`,
      kind: 'pseudo',
      rollValue: Math.round(totalEleRes),
      enabled: parsed.rarity !== 'Unique',
      min: Math.floor(totalEleRes * 0.85),
      isPseudo: true,
      autoReason: 'Pseudo Ele Res',
    });
  }

  return out;
}

// ============================================================
// Instant Alva Valuation + Live Alva-Normalized Trade2 Analytics
// ============================================================

function normalizeLookupName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function matchAlvaPriceCheck(
  parsed: ParsedClipboardItem,
  overview: AlvaOverviewPayload | null
): AlvaPriceCheckMatch | null {
  if (!overview || overview.items.length === 0) return null;
  // Rare/Magic/Unique equipment is priced on Trade2, never as a fungible Alva currency!
  if (parsed.rarity === 'Rare' || parsed.rarity === 'Magic' || parsed.rarity === 'Unique') {
    return null;
  }

  const stackCount = Math.max(1, parsed.stackSize?.current ?? 1);
  const baseTargets = [parsed.name, parsed.baseType].filter(Boolean);
  const leveledTargets: string[] = [];
  if (parsed.gemLevel && parsed.gemLevel >= 1) {
    for (const t of baseTargets) {
      if (!/\((?:Level|Niveau)\s+\d+\)/i.test(t)) {
        leveledTargets.push(`${t} (Level ${parsed.gemLevel})`);
        leveledTargets.push(`${t} (Niveau ${parsed.gemLevel})`);
      }
    }
  }

  const buildResult = (
    item: AlvaItemPrice,
    matchMethod: AlvaPriceCheckMatch['matchMethod']
  ): AlvaPriceCheckMatch => ({
    item,
    stackCount,
    stackValueDivine: (item.priceInDivine ?? 0) * stackCount,
    stackValueExalted: (item.priceInExalted ?? 0) * stackCount,
    stackValueChaos: (item.priceInChaos ?? 0) * stackCount,
    matchMethod,
  });

  const findMatch = (candidateTargets: readonly string[]): AlvaPriceCheckMatch | null => {
    if (candidateTargets.length === 0) return null;
    const targetLower = candidateTargets.map((t) => t.toLowerCase());
    const targetNorm = candidateTargets.map(normalizeLookupName);

    for (const item of overview.items) {
      const meta = resolveCatalogItem(item.itemId);
      const enNames = [item.name, meta.name].filter(Boolean).map((s) => s.toLowerCase());
      const frNames = [item.nameFr, meta.nameFr]
        .filter((s): s is string => Boolean(s))
        .map((s) => s.toLowerCase());
      if (enNames.some((n) => targetLower.includes(n))) return buildResult(item, 'exact_en');
      if (frNames.some((n) => targetLower.includes(n))) return buildResult(item, 'exact_fr');
    }

    for (const item of overview.items) {
      const meta = resolveCatalogItem(item.itemId);
      const allNorm = [item.name, meta.name, item.nameFr, meta.nameFr]
        .filter((s): s is string => Boolean(s))
        .map(normalizeLookupName)
        .filter(Boolean);
      if (allNorm.some((n) => targetNorm.includes(n))) {
        return buildResult(item, 'normalized');
      }
    }
    return null;
  };

  // Match explicit leveled gems (e.g. "Uncut Skill Gem (Level 20)") BEFORE generic unleveled base fallback
  if (leveledTargets.length > 0) {
    const leveledHit = findMatch(leveledTargets);
    if (leveledHit) return leveledHit;
  }

  return findMatch(baseTargets);
}

function currencyTagToExalted(
  tag: string,
  coreRates: { exaltedPerDivine: number; chaosPerDivine: number; exaltedPerChaos: number }
): number | null {
  const exPerDiv =
    Number.isFinite(coreRates.exaltedPerDivine) && coreRates.exaltedPerDivine > 0
      ? coreRates.exaltedPerDivine
      : 200;
  const exPerChaos =
    Number.isFinite(coreRates.exaltedPerChaos) && coreRates.exaltedPerChaos > 0
      ? coreRates.exaltedPerChaos
      : 8;
  const c = tag.toLowerCase();
  if (c === 'exalted' || c === 'ex') return 1;
  if (c === 'divine' || c === 'div') return exPerDiv;
  if (c === 'chaos' || c === 'c') return exPerChaos;
  if (c === 'mirror') return exPerDiv * 800;
  if (c === 'annul' || c === 'orb-of-annulment') return exPerDiv * 0.2;
  if (c === 'alch' || c === 'alchemy' || c === 'regal' || c === 'vaal') return 0.35;
  if (c === 'chance' || c === 'orb-of-chance') return 0.5;
  if (c === 'aug' || c === 'transmute') return 0.05;
  return null;
}

/**
 * Normalize mixed-currency Trade2 listings using live 1h Alva Exchange rates,
 * flag suspected price-fixers, and build a 6-bucket Fair Price Histogram.
 */
export function analyzeTrade2Listings(
  listings: readonly Trade2ListingSummary[],
  coreRates: { exaltedPerDivine: number; chaosPerDivine: number; exaltedPerChaos: number }
): Trade2PriceAnalytics | null {
  if (listings.length === 0) return null;

  const exPerDiv = Math.max(1, coreRates.exaltedPerDivine || 200);
  const enriched = listings.map((l) => {
    const mult = currencyTagToExalted(l.currency, coreRates);
    const normEx = mult !== null ? l.amount * mult : undefined;
    const normDiv = normEx !== null && normEx !== undefined ? normEx / exPerDiv : undefined;
    return {
      ...l,
      normalizedExalted: normEx,
      normalizedDivine: normDiv,
    };
  });

  const validEx = enriched
    .map((l) => l.normalizedExalted)
    .filter((v): v is number => v !== undefined && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);

  if (validEx.length === 0) return null;

  const quantile = (sorted: number[], q: number) => {
    const pos = (sorted.length - 1) * q;
    const base = Math.floor(pos);
    const rest = pos - base;
    return sorted[base + 1] !== undefined
      ? sorted[base] + rest * (sorted[base + 1] - sorted[base])
      : sorted[base];
  };

  const medianEx = quantile(validEx, 0.5);
  const q25Ex = quantile(validEx, 0.25);
  const q75Ex = quantile(validEx, 0.75);
  const minEx = validEx[0];

  // Flag suspected price-fixers (<45% of median when sample >= 4 and not instant buyout)
  let fixerCount = 0;
  for (const l of enriched) {
    if (
      validEx.length >= 4 &&
      l.normalizedExalted !== undefined &&
      l.normalizedExalted < medianEx * 0.45 &&
      !l.isInstantBuyout
    ) {
      l.suspectedFixer = true;
      fixerCount++;
    }
  }

  // Sort normalized ascending
  enriched.sort(
    (a, b) =>
      (a.normalizedExalted ?? Number.MAX_SAFE_INTEGER) -
      (b.normalizedExalted ?? Number.MAX_SAFE_INTEGER)
  );

  const displayCurrency: 'divine' | 'exalted' = medianEx >= exPerDiv * 0.85 ? 'divine' : 'exalted';
  const conv = (ex: number) =>
    displayCurrency === 'divine' ? Number((ex / exPerDiv).toFixed(2)) : Number(ex.toFixed(1));

  // Build up to 6 clean histogram buckets capped at Q75 * 1.8 to avoid single crazy outlier stretching axis
  const capMax = Math.max(validEx[validEx.length - 1], minEx + 1);
  const upperBound = Math.min(capMax, Math.max(q75Ex * 1.8, minEx + 1));
  const bucketCount = Math.min(6, Math.max(3, validEx.length));
  const step = Math.max(0.01, (upperBound - minEx) / bucketCount);
  const histogram: Trade2PriceHistogramBucket[] = [];

  for (let i = 0; i < bucketCount; i++) {
    const bMin = minEx + i * step;
    const bMax = i === bucketCount - 1 ? capMax + 0.001 : minEx + (i + 1) * step;
    const count = validEx.filter((v) => v >= bMin && v < bMax).length;
    histogram.push({
      label: `${conv(bMin)}`,
      minEx: bMin,
      maxEx: bMax,
      count,
    });
  }

  return {
    sampleCount: validEx.length,
    displayCurrency,
    minVal: conv(minEx),
    q25Val: conv(q25Ex),
    medianVal: conv(medianEx),
    q75Val: conv(q75Ex),
    fixerCount,
    histogram,
    enrichedListings: enriched,
  };
}

// ============================================================
// Official PoE2 Trade2 Search Payload Builders (Verified Schema)
// ============================================================

export function buildAdvancedTrade2Payload(
  parsed: ParsedClipboardItem,
  opts: AdvancedTrade2QueryOptions
): Record<string, unknown> {
  const query: Record<string, unknown> = {
    status: { option: opts.listingMode },
  };

  if (parsed.unidentified) {
    // Unidentified items only carry the base type (never a unique/rare title); sending query.name causes HTTP 400!
    if (opts.useBaseType && parsed.baseType) {
      query.type = parsed.baseType;
    }
  } else if (parsed.rarity === 'Unique' && parsed.name) {
    query.name = parsed.name;
    if (opts.useBaseType && parsed.baseType && parsed.baseType !== parsed.name) {
      query.type = parsed.baseType;
    }
  } else if (parsed.rarity === 'Magic') {
    // Identified Magic items bundle prefix/suffix names into their single title line (e.g. "Sparking Heavy Crossbow of the Fox"),
    // which GGG rejects with HTTP 400 Unknown item base type — never send raw Magic title as query.type!
  } else if ((parsed.rarity === 'Gem' || parsed.rarity === 'Currency') && parsed.baseType) {
    // Gems & non-Alva Currency (Omens, Runes, Soul Cores) must always filter by exact item type!
    query.type = parsed.baseType;
  } else if (opts.useBaseType && parsed.baseType) {
    query.type = parsed.baseType;
  }

  const filters: Record<string, Record<string, unknown>> = {};

  // TYPE FILTERS (Note: PoE2 places ilvl & quality inside type_filters!)
  const typeFilters: Record<string, unknown> = {};
  if (opts.useCategory && parsed.tradeCategory && (parsed.rarity !== 'Unique' || parsed.unidentified)) {
    typeFilters.category = { option: parsed.tradeCategory };
  }
  if (parsed.rarity === 'Unique') {
    typeFilters.rarity = { option: 'unique' };
  } else if (parsed.rarity === 'Rare' || parsed.rarity === 'Magic' || parsed.rarity === 'Normal') {
    typeFilters.rarity = { option: 'nonunique' };
  }
  if (opts.includeItemLevel && parsed.itemLevel && parsed.itemLevel >= 65) {
    typeFilters.ilvl = { min: Math.max(1, parsed.itemLevel - 2) };
  }
  if (Object.keys(typeFilters).length > 0) {
    filters.type_filters = { filters: typeFilters };
  }

  // EQUIPMENT FILTERS (PoE2: dps, pdps, edps, ar, ev, es, spirit, rune_sockets)
  const eqFilters: Record<string, unknown> = {};
  if (opts.includeSockets && parsed.sockets && parsed.sockets >= 2) {
    eqFilters.rune_sockets = { min: parsed.sockets };
  }
  const hasExplicitDpsToggles =
    opts.includePhysicalDps !== undefined || opts.includeElementalDps !== undefined;
  if (hasExplicitDpsToggles) {
    const dpsVal = parsed.offense.q20TotalDps ?? parsed.offense.totalDps;
    const pdpsVal = parsed.offense.q20PhysicalDps ?? parsed.offense.physicalDps;
    const edpsVal = parsed.offense.elementalDps;
    if (opts.includeDps && dpsVal && dpsVal > 50) {
      eqFilters.dps = { min: Math.floor(dpsVal * 0.85) };
    }
    if (opts.includePhysicalDps && pdpsVal && pdpsVal > 50) {
      eqFilters.pdps = { min: Math.floor(pdpsVal * 0.85) };
    }
    if (opts.includeElementalDps && edpsVal && edpsVal > 50) {
      eqFilters.edps = { min: Math.floor(edpsVal * 0.85) };
    }
  } else if (opts.includeDps) {
    const plan = computeWeaponDpsFilterPlan(parsed, 0.85);
    if (plan.useTotalDps && plan.totalDpsMin) {
      eqFilters.dps = { min: plan.totalDpsMin };
    }
    if (plan.usePhysicalDps && plan.physicalDpsMin) {
      eqFilters.pdps = { min: plan.physicalDpsMin };
    }
    if (plan.useElementalDps && plan.elementalDpsMin) {
      eqFilters.edps = { min: plan.elementalDpsMin };
    }
  }
  if (opts.includeDefenses) {
    const esVal = parsed.defenses.q20EnergyShield ?? parsed.defenses.energyShield;
    const evVal = parsed.defenses.q20Evasion ?? parsed.defenses.evasion;
    const arVal = parsed.defenses.q20Armour ?? parsed.defenses.armour;
    if (esVal && esVal > 50) eqFilters.es = { min: Math.floor(esVal * 0.85) };
    if (evVal && evVal > 100) eqFilters.ev = { min: Math.floor(evVal * 0.85) };
    if (arVal && arVal > 100) eqFilters.ar = { min: Math.floor(arVal * 0.85) };
  }
  if (opts.includeSpirit && parsed.spirit && parsed.spirit >= 30) {
    eqFilters.spirit = { min: Math.floor(parsed.spirit * 0.85) };
  }
  if (Object.keys(eqFilters).length > 0) {
    filters.equipment_filters = { filters: eqFilters };
  }

  // MAP / WAYSTONE FILTERS
  if (parsed.waystoneTier) {
    filters.map_filters = {
      filters: {
        map_tier: { min: parsed.waystoneTier, max: parsed.waystoneTier },
      },
    };
  }

  // MISC FILTERS
  const miscFilters: Record<string, unknown> = {};
  if (opts.corruptedFilter === 'yes') {
    miscFilters.corrupted = { option: 'true' };
  } else if (opts.corruptedFilter === 'no') {
    miscFilters.corrupted = { option: 'false' };
  }
  if (parsed.unidentified) {
    miscFilters.identified = { option: 'false' };
  }
  if (parsed.gemLevel && parsed.gemLevel >= 1) {
    miscFilters.gem_level = { min: parsed.gemLevel };
  }
  if (parsed.areaLevel && parsed.areaLevel >= 1) {
    miscFilters.area_level = { min: parsed.areaLevel };
  }
  if (parsed.mirrored) {
    miscFilters.mirrored = { option: 'true' };
  } else if (parsed.rarity === 'Rare' || parsed.rarity === 'Magic' || parsed.rarity === 'Normal') {
    miscFilters.mirrored = { option: 'false' };
  }
  if (Object.keys(miscFilters).length > 0) {
    filters.misc_filters = { filters: miscFilters };
  }

  // TRADE FILTERS (Anti-price-fixer account collapse)
  if (opts.collapseByAccount) {
    filters.trade_filters = {
      filters: {
        collapse: { option: 'true' },
      },
    };
  }

  if (Object.keys(filters).length > 0) {
    query.filters = filters;
  }

  // STAT FILTERS (from GGG live Trade2 stats — negates & swaps min<->max for polarity-flipped stats!)
  const activeStats = opts.modFilters
    .filter((m) => m.enabled && m.statId)
    .map((m) => {
      const value: Record<string, number> = {};
      if (m.negated) {
        // e.g. "14% reduced Movement Speed Penalty" (min: 11, max: 16) -> Trade2 "increased" stat { min: -16, max: -11 }
        if (m.min !== undefined && Number.isFinite(m.min)) value.max = -m.min;
        if (m.max !== undefined && Number.isFinite(m.max)) value.min = -m.max;
      } else {
        if (m.min !== undefined && Number.isFinite(m.min)) value.min = m.min;
        if (m.max !== undefined && Number.isFinite(m.max)) value.max = m.max;
      }
      if (value.min !== undefined && value.max !== undefined && value.min > value.max) {
        const tmp = value.min;
        value.min = value.max;
        value.max = tmp;
      }
      return {
        id: m.statId as string,
        ...(Object.keys(value).length > 0 ? { value } : {}),
        disabled: false,
      };
    });

  if (activeStats.length > 0) {
    query.stats = [{ type: 'and', filters: activeStats }];
  }

  return {
    query,
    sort: { price: 'asc' },
  };
}

/** Backwards-compatible simple wrapper */
export function buildTrade2SearchPayload(
  parsed: ParsedClipboardItem,
  options: {
    includeItemLevel?: boolean;
    includeDps?: boolean;
    includeDefenses?: boolean;
    onlineOnly?: boolean;
  } = {}
): Record<string, unknown> {
  return buildAdvancedTrade2Payload(parsed, {
    listingMode: options.onlineOnly === false ? 'any' : 'securable',
    useBaseType: true,
    useCategory: Boolean(parsed.tradeCategory),
    includeItemLevel: Boolean(options.includeItemLevel),
    includeSockets: false,
    includeDps: Boolean(options.includeDps),
    includeDefenses: Boolean(options.includeDefenses),
    includeSpirit: false,
    corruptedFilter: 'any',
    collapseByAccount: true,
    modFilters: [],
  });
}
