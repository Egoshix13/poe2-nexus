import { CORE_CURRENCY_IDS } from './brand.js';
import { resolveCatalogItem } from './catalog.js';
import { verifyTranslatedItemNumbers, type Trade2Locale } from './build-audit.js';
import { normalizeEuNumbers, trade2CategoryToEnItemClass } from './text-utils.js';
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
  locale?: Trade2Locale;
}

export interface Trade2RateLimitInfo {
  rule?: string;
  state?: string;
  remaining?: number;
  max?: number;
  windowSec?: number;
}

export interface Trade2ListingProperty {
  name: string;
  value: string;
}

export interface Trade2ListingSummary {
  id: string;
  amount: number;
  currency: string;
  account: string;
  indexedAt: string;
  itemName: string;
  baseType?: string;
  rarity?: string;
  itemLevel?: number;
  corrupted?: boolean;
  forgemarked?: boolean;
  isInstantBuyout?: boolean;
  fee?: number;
  whisper?: string;
  sellerStatus?: 'online' | 'afk' | 'securable' | 'offline';
  normalizedExalted?: number;
  normalizedDivine?: number;
  suspectedFixer?: boolean;
  sockets?: number;
  grantedSkills?: string[];
  properties?: Trade2ListingProperty[];
  implicitMods?: string[];
  explicitMods?: string[];
  enchantMods?: string[];
  fracturedMods?: string[];
  desecratedMods?: string[];
  veiledMods?: string[];
  runeMods?: string[];
}

export type Trade2Listing = Trade2ListingSummary;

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
  /** Estimated PoB2 build impact (%) for this mod when active PoB2 stat weights are available. */
  pob2WeightPct?: number;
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
  /** Optional PoB2 build stat-weight probes to prioritize affixes that matter most to the active build. */
  pob2StatWeights?: {
    probes?: Record<string, { dpsPct?: number; ehpPct?: number }>;
  } | null;
}

export interface Trade2PriceHistogramBucket {
  label: string;
  minEx: number;
  maxEx: number;
  count: number;
}

export interface Trade2PriceAnalysis {
  sampleCount: number;
  displayCurrency: 'divine' | 'exalted';
  minVal: number;
  q25Val: number;
  medianVal: number;
  q75Val: number;
  fairMedianVal?: number | null;
  fairQ25Val?: number | null;
  fairQ75Val?: number | null;
  fixerExcludedCount?: number;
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
  'uncut skill gems': 'currency',
  'uncut support gems': 'currency',
  'uncut spirit gems': 'currency',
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
  "gemmes d'aptitude brutes": 'currency',
  'gemmes de soutien brutes': 'currency',
  "gemmes d'esprit brutes": 'currency',
  'présages': 'currency.omen',
  'objets enchâssables': 'currency.socketable',
  "noyaux d'âme": 'currency.soulcore',
  'idoles': 'currency.idol',
  'objets monétaires empilables': 'currency',
  // German (DE)
  'amulette': 'accessory.amulet',
  'ringe': 'accessory.ring',
  'gürtel': 'accessory.belt',
  'körperrüstungen': 'armour.chest',
  'brustpanzer': 'armour.chest',
  'stiefel': 'armour.boots',
  'handschuhe': 'armour.gloves',
  'helme': 'armour.helmet',
  'schilde': 'armour.shield',
  'turmschilde': 'armour.towershield',
  'wappenschilde': 'armour.crestshield',
  'buckler': 'armour.buckler',
  'foki': 'armour.focus',
  'köcher': 'armour.quiver',
  'bögen': 'weapon.bow',
  'armbrüste': 'weapon.crossbow',
  'klauen': 'weapon.claw',
  'dolche': 'weapon.dagger',
  'flegel': 'weapon.flail',
  'fallen': 'weapon.trap',
  'einhandäxte': 'weapon.oneaxe',
  'einhandstreitkolben': 'weapon.onemace',
  'einhandschwerter': 'weapon.onesword',
  'zweihandäxte': 'weapon.twoaxe',
  'zweihandstreitkolben': 'weapon.twomace',
  'zweihandschwerter': 'weapon.twosword',
  'kampfstäbe': 'weapon.warstaff',
  'speere': 'weapon.spear',
  'zepter': 'weapon.sceptre',
  'stäbe': 'weapon.staff',
  'zauberstäbe': 'weapon.wand',
  'juwelen': 'jewel',
  'wegsteine': 'map.waystone',
  'lebensfläschchen': 'flask.life',
  'manafläschchen': 'flask.mana',
  'talismane': 'flask.charm',
  'tafeln': 'map.tablet',
  'kartenfragmente': 'map.fragment',
  'expeditions-logbücher': 'map.logbook',
  'relikte': 'sanctum.relic',
  'fertigkeitengemmen': 'gem.activegem',
  'unterstützungsgemmen': 'gem.supportgem',
  'metagemmen': 'gem.metagem',
  'runen': 'currency.rune',
  'seelenkerne': 'currency.soulcore',
  'stapelbare währung': 'currency',
  'omen': 'currency.omen',
  // Spanish (ES)
  'amuletos': 'accessory.amulet',
  'anillos': 'accessory.ring',
  'cinturones': 'accessory.belt',
  'armaduras corporales': 'armour.chest',
  'botas': 'armour.boots',
  'guantes': 'armour.gloves',
  'cascos': 'armour.helmet',
  'escudos': 'armour.shield',
  'focos': 'armour.focus',
  'carcajes': 'armour.quiver',
  'arcos': 'weapon.bow',
  'ballestas': 'weapon.crossbow',
  'garras': 'weapon.claw',
  'dagas': 'weapon.dagger',
  'mayales': 'weapon.flail',
  'hachas a una mano': 'weapon.oneaxe',
  'mazas a una mano': 'weapon.onemace',
  'espadas a una mano': 'weapon.onesword',
  'hachas a dos manos': 'weapon.twoaxe',
  'mazas a dos manos': 'weapon.twomace',
  'espadas a dos manos': 'weapon.twosword',
  'bastones de combate': 'weapon.warstaff',
  'lanzas': 'weapon.spear',
  'cetros': 'weapon.sceptre',
  'báculos': 'weapon.staff',
  'varitas': 'weapon.wand',
  'joyas': 'jewel',
  'piedras de vía': 'map.waystone',
  'frascos de vida': 'flask.life',
  'frascos de maná': 'flask.mana',
  'amuletos de cintura': 'flask.charm',
  'tablillas': 'map.tablet',
  'fragmentos de mapa': 'map.fragment',
  'diarios de expedición': 'map.logbook',
  'reliquias': 'sanctum.relic',
  'gemas de habilidad': 'gem.activegem',
  'gemas de asistencia': 'gem.supportgem',
  'objetos monetarios apilables': 'currency',
  'augurios': 'currency.omen',
  // Russian (RU)
  'амулеты': 'accessory.amulet',
  'кольца': 'accessory.ring',
  'пояса': 'accessory.belt',
  'нательные доспехи': 'armour.chest',
  'обувь': 'armour.boots',
  'перчатки': 'armour.gloves',
  'шлемы': 'armour.helmet',
  'щиты': 'armour.shield',
  'фокусы': 'armour.focus',
  'колчаны': 'armour.quiver',
  'луки': 'weapon.bow',
  'арбалеты': 'weapon.crossbow',
  'когти': 'weapon.claw',
  'кинжалы': 'weapon.dagger',
  'цепы': 'weapon.flail',
  'одноручные топоры': 'weapon.oneaxe',
  'одноручные булавы': 'weapon.onemace',
  'одноручные мечи': 'weapon.onesword',
  'двуручные топоры': 'weapon.twoaxe',
  'двуручные булавы': 'weapon.twomace',
  'двуручные мечи': 'weapon.twosword',
  'боевые посохи': 'weapon.warstaff',
  'копья': 'weapon.spear',
  'скипетры': 'weapon.sceptre',
  'посохи': 'weapon.staff',
  'жезлы': 'weapon.wand',
  'самоцветы': 'jewel',
  'путевые камни': 'map.waystone',
  'флаконы жизни': 'flask.life',
  'флаконы маны': 'flask.mana',
  'обереги': 'flask.charm',
  'плитки': 'map.tablet',
  'фрагменты карт': 'map.fragment',
  'журналы экспедиции': 'map.logbook',
  'реликвии': 'sanctum.relic',
  'камни умений': 'gem.activegem',
  'камни поддержки': 'gem.supportgem',
  'валюта': 'currency',
  'предзнаменования': 'currency.omen',
  // Portuguese (BR)
  'anéis': 'accessory.ring',
  'cintos': 'accessory.belt',
  'peitorais': 'armour.chest',
  'armaduras': 'armour.chest',
  'luvas': 'armour.gloves',
  'elmos': 'armour.helmet',
  'aljavas': 'armour.quiver',
  'bestas': 'weapon.crossbow',
  'adagas': 'weapon.dagger',
  'manguais': 'weapon.flail',
  'machados de uma mão': 'weapon.oneaxe',
  'maças de uma mão': 'weapon.onemace',
  'espadas de uma mão': 'weapon.onesword',
  'machados de duas mãos': 'weapon.twoaxe',
  'maças de duas mãos': 'weapon.twomace',
  'espadas de duas mãos': 'weapon.twosword',
  'bordões': 'weapon.warstaff',
  'lanças': 'weapon.spear',
  'cajados': 'weapon.staff',
  'varinhas': 'weapon.wand',
  'joias': 'jewel',
  'pedras de via': 'map.waystone',
  'frascos de mana': 'flask.mana',
  'berloques': 'flask.charm',
  'tábuas': 'map.tablet',
  'diários de expedição': 'map.logbook',
  'relíquias': 'sanctum.relic',
  'gemas de habilidade': 'gem.activegem',
  'gemas de suporte': 'gem.supportgem',
  'gemas de meta': 'gem.metagem',
  'talismãs': 'weapon.talisman',
  'runas': 'currency.rune',
  'núcleos de alma': 'currency.soulcore',
  'moedas empilháveis': 'currency',
  'presságios': 'currency.omen',
  // Korean (KO)
  '목걸이': 'accessory.amulet',
  '반지': 'accessory.ring',
  '허리띠': 'accessory.belt',
  '갑옷': 'armour.chest',
  '장화': 'armour.boots',
  '장갑': 'armour.gloves',
  '투구': 'armour.helmet',
  '방패': 'armour.shield',
  '집중구': 'armour.focus',
  '화살통': 'armour.quiver',
  '활': 'weapon.bow',
  '석궁': 'weapon.crossbow',
  '마법봉': 'weapon.wand',
  '지팡이': 'weapon.staff',
  '육척봉': 'weapon.warstaff',
  '셉터': 'weapon.sceptre',
  '창': 'weapon.spear',
  '주얼': 'jewel',
  '길잡이석': 'map.waystone',
  '스킬 젬': 'gem.activegem',
  '보조 젬': 'gem.supportgem',
  '화폐': 'currency',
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

function parseDamageAvg(raw: string): number {
  let sum = 0;
  const clean = normalizeEuNumbers(raw);
  const matches = clean.matchAll(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/g);
  for (const m of matches) {
    sum += (Number(m[1]) + Number(m[2])) / 2;
  }
  return sum;
}

function parseFirstNumber(raw: string): number | undefined {
  const clean = normalizeEuNumbers(raw);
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

  const isDesecratedRu = headLow.includes('осквернён');
  let generation: ParsedClipboardMod['generation'];
  if (
    headLow.includes('prefix') ||
    headLow.includes('préfixe') ||
    headLow.includes('prefixe') ||
    headLow.includes('präfix') ||
    headLow.includes('prefijo') ||
    headLow.includes('префикс') ||
    headLow.includes('prefixo')
  ) {
    generation = 'prefix';
  } else if (
    headLow.includes('suffix') ||
    headLow.includes('suffixe') ||
    headLow.includes('sufijo') ||
    headLow.includes('суффикс') ||
    headLow.includes('sufixo')
  ) {
    generation = 'suffix';
  } else if (
    !isDesecratedRu &&
    (headLow.includes('corrupted') ||
      headLow.includes('corromp') ||
      headLow.includes('verderbt') ||
      headLow.includes('corrupt') ||
      headLow.includes('оскверн'))
  ) {
    generation = 'corrupted';
  } else if (
    headLow.includes('implicit') ||
    headLow.includes('implicite') ||
    headLow.includes('implizit') ||
    headLow.includes('implícit') ||
    headLow.includes('собственн')
  ) {
    generation = 'implicit';
  } else if (
    headLow.includes('enchant') ||
    headLow.includes('verzauber') ||
    headLow.includes('encant') ||
    headLow.includes('зачарован')
  ) {
    generation = 'enchant';
  } else if (headLow.includes('rune') || headLow.includes('augment') || headLow.includes('рун')) {
    generation = 'rune';
  }

  let kindOverride: ParsedClipboardMod['kind'] | undefined;
  if (
    headLow.includes('fractured') ||
    headLow.includes('fractur') ||
    headLow.includes('gebrochen') ||
    headLow.includes('расколот') ||
    headLow.includes('fraturad')
  ) {
    kindOverride = 'fractured';
  } else if (
    isDesecratedRu ||
    headLow.includes('desecrated') ||
    headLow.includes('profan') ||
    headLow.includes('entweiht')
  ) {
    kindOverride = 'desecrated';
  } else if (generation === 'implicit' || generation === 'corrupted') kindOverride = 'implicit';
  else if (generation === 'enchant') kindOverride = 'enchant';
  else if (generation === 'rune') kindOverride = 'rune';

  const tierMatch = /\((?:Tier|Palier|Stufe|Nivel|Уровень|N[íi]vel)\s*:\s*(\d+)\)/i.exec(head);
  const tier = tierMatch ? Number(tierMatch[1]) : undefined;

  const nameMatch = /["«„“]([^"»“”]+)["»“”]/.exec(head);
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
  const norm = normalizeEuNumbers(rawLine, { normalizeDashes: true });
  // Strip both ranged rolls `176(170-179)` AND fixed rolls `10(10)`
  const cleanText = norm
    .replace(
      /([+-]?\d+(?:\.\d+)?)\((-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)\)/g,
      (_full, valStr: string, minStr: string, maxStr: string) => {
        const rawValue = Number(valStr);
        const a = Number(minStr);
        const b = Number(maxStr);
        // Handle rare lines formatted with a leading minus outside a positive range, e.g. `-12(10-15)%`
        const value = rawValue < 0 && a >= 0 && b >= 0 ? Math.abs(rawValue) : rawValue;
        const min = Math.min(a, b);
        const max = Math.max(a, b);
        const pct =
          max > min ? Math.max(0, Math.min(100, Math.round(((value - min) / (max - min)) * 100))) : 100;
        ranges.push({ value, min, max, pct });
        return valStr;
      }
    )
    .replace(/([+-]?\d+(?:\.\d+)?)\((-?\d+(?:\.\d+)?)\)/g, '$1');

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

    const CORRUPTED_LINE_RE =
      /^(?:Corrupted|Corrompue?|Verderbt|Corrupt[oa]|Осквернено|Corrompid[oa]|타락)$/i;
    const MIRRORED_LINE_RE =
      /^(?:Mirrored|Reflétée?|Gespiegelt|Reflejad[oa]|Отражено|Espelhad[oa]|복제됨)$/i;
    const UNIDENTIFIED_LINE_RE =
      /^(?:Unidentified|Non identifiée?|Unidentifiziert|Sin identificar|Неопознано|Não identificad[oa]|미확인)$/i;
    const SANCTIFIED_LINE_RE =
      /^(?:Sanctified|Sanctifiée?|Geheiligt|Santificad[oa]|Освящено|신성화됨)$/i;

    if (sec.length === 1 && CORRUPTED_LINE_RE.test(sec[0])) {
      corrupted = true;
      continue;
    }
    if (sec.length === 1 && MIRRORED_LINE_RE.test(sec[0])) {
      mirrored = true;
      continue;
    }
    if (sec.length === 1 && UNIDENTIFIED_LINE_RE.test(sec[0])) {
      unidentified = true;
      continue;
    }
    if (sec.length === 1 && SANCTIFIED_LINE_RE.test(sec[0])) {
      sanctified = true;
      continue;
    }

    let consumedAsMeta = false;
    let pendingAdv: (AdvancedModHeader & { groupId: number }) | null = null;
    const sectionHasTaggedMod = sec.some((l) =>
      /\((?:implicit|implicite|implizit|impl[íi]cit[oa]|собственное|enchant|enchantement|verzaubert|encantamient[oa]|зачарование|encantamento|run[ae]|augment|augmentée?|руна|desecrated|profanée?|entweiht|profanad[oa]|осквернённое|fractured|fracturée?|gebrochen|fracturad[oa]|расколотое|fraturad[oa])\)$/i.test(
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
      if (CORRUPTED_LINE_RE.test(line)) {
        corrupted = true;
        continue;
      }
      if (MIRRORED_LINE_RE.test(line)) {
        mirrored = true;
        continue;
      }
      if (UNIDENTIFIED_LINE_RE.test(line)) {
        unidentified = true;
        continue;
      }
      if (SANCTIFIED_LINE_RE.test(line)) {
        sanctified = true;
        continue;
      }

      const stackRest = stripLeadingPrefix(line, [
        'Stack Size:',
        'Taille de pile:',
        'Stapelgröße:',
        'Tamaño de pila:',
        'Размер стопки:',
        'Tamanho da Pilha:',
        '중첩 수량:',
      ]);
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

      const ilvlRest = stripLeadingPrefix(line, [
        'Item Level:',
        "Niveau de l'objet:",
        'Gegenstandsstufe:',
        'Nivel de objeto:',
        'Уровень предмета:',
        'Nível do Item:',
        '아이템 레벨:',
      ]);
      if (ilvlRest !== null) {
        itemLevel = parseFirstNumber(ilvlRest);
        consumedAsMeta = true;
        continue;
      }

      const areaLvlRest = stripLeadingPrefix(line, [
        'Area Level:',
        'Niveau de la zone:',
        'Gebietsstufe:',
        'Nivel de área:',
        'Уровень области:',
        'Nível da Área:',
        '지역 레벨:',
      ]);
      if (areaLvlRest !== null) {
        areaLevel = parseFirstNumber(areaLvlRest);
        consumedAsMeta = true;
        continue;
      }

      const qualRest = stripLeadingPrefix(line, [
        'Quality:',
        'Qualité:',
        'Qualität:',
        'Calidad:',
        'Качество:',
        'Qualidade:',
        '퀄리티:',
      ]);
      if (qualRest !== null) {
        quality = parseFirstNumber(qualRest);
        consumedAsMeta = true;
        continue;
      }

      const sockRest = stripLeadingPrefix(line, [
        'Sockets:',
        'Châsses:',
        'Fassungen:',
        'Engarces:',
        'Гнезда:',
        'Encaixes:',
        '홈:',
      ]);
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
        'Wegsteinstufe:',
        'Grado de piedra de vía:',
        'Уровень путевого камня:',
        'Grau da Pedra de Via:',
        '길잡이석 등급:',
      ]);
      if (tierRest !== null) {
        waystoneTier = parseFirstNumber(tierRest);
        consumedAsMeta = true;
        continue;
      }

      const lvlRest = stripLeadingPrefix(line, [
        'Level:',
        'Niveau:',
        'Stufe:',
        'Nivel:',
        'Уровень:',
        'Nível:',
        '레벨:',
      ]);
      if (
        lvlRest !== null &&
        (rarity === 'Gem' ||
          /uncut|gemme.*brute|ungeschnitten|sin tallar|необработан|brut[ao]|미가공/i.test(name) ||
          /uncut|gemme.*brute|ungeschnitten|sin tallar|необработан|brut[ao]|미가공/i.test(baseType))
      ) {
        gemLevel = parseFirstNumber(lvlRest);
        consumedAsMeta = true;
        continue;
      }

      const reqRest = stripLeadingPrefix(line, [
        'Requires:',
        'Requis:',
        'Anforderungen:',
        'Requiere:',
        'Требуется:',
        'Requer:',
        '요구 사항:',
      ]);
      if (reqRest !== null) {
        const lvl = /(?:Level|Niveau|Stufe|Nivel|Уровень|N[íi]vel|레벨)\s+(\d+)/i.exec(reqRest);
        if (lvl) requiredLevel = Number(lvl[1]);
        consumedAsMeta = true;
        continue;
      }

      const spiritRest = stripLeadingPrefix(line, [
        'Spirit:',
        'Esprit:',
        'Wille:',
        'Espíritu:',
        'Дух:',
        'Espírito:',
        '정신력:',
      ]);
      if (spiritRest !== null) {
        spirit = parseFirstNumber(spiritRest);
        consumedAsMeta = true;
        continue;
      }

      const arRest = stripLeadingPrefix(line, [
        'Armour:',
        'Armure:',
        'Rüstung:',
        'Armadura:',
        'Броня:',
        '방어도:',
      ]);
      if (arRest !== null) {
        defenses.armour = parseFirstNumber(arRest);
        consumedAsMeta = true;
        continue;
      }

      const evRest = stripLeadingPrefix(line, [
        'Evasion Rating:',
        "Score d'Évasion:",
        'Ausweichwert:',
        'Evasión:',
        'Уклонение:',
        'Evasão:',
        '회피:',
      ]);
      if (evRest !== null) {
        defenses.evasion = parseFirstNumber(evRest);
        consumedAsMeta = true;
        continue;
      }

      const esRest = stripLeadingPrefix(line, [
        'Energy Shield:',
        "Bouclier d'énergie:",
        'Energieschild:',
        'Escudo de energía:',
        'Энергетический щит:',
        'Escudo de Energia:',
        '에너지 보호막:',
      ]);
      if (esRest !== null) {
        defenses.energyShield = parseFirstNumber(esRest);
        consumedAsMeta = true;
        continue;
      }

      const blkRest = stripLeadingPrefix(line, [
        'Block chance:',
        'Chances de blocage:',
        'Chances de Bloquer:',
        'Chance auf Blocken:',
        'Probabilidad de bloqueo:',
        'Шанс блока:',
        'Chance de Bloqueio:',
        '막기 확률:',
      ]);
      if (blkRest !== null) {
        defenses.block = parseFirstNumber(blkRest);
        consumedAsMeta = true;
        continue;
      }

      const physRest = stripLeadingPrefix(line, [
        'Physical Damage:',
        'Dégâts physiques:',
        'Physischer Schaden:',
        'Daño físico:',
        'Физический урон:',
        'Dano Físico:',
        '물리 피해:',
      ]);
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
        'Elementarschaden:',
        'Feuerschaden:',
        'Kälteschaden:',
        'Blitzschaden:',
        'Daño elemental:',
        'Daño de fuego:',
        'Daño de hielo:',
        'Daño de rayo:',
        'Урон от стихий:',
        'Урон от огня:',
        'Урон от холода:',
        'Урон от молнии:',
        'Dano Elemental:',
        'Dano de Fogo:',
        'Dano de Gelo:',
        'Dano de Raio:',
        '원소 피해:',
        '화염 피해:',
        '냉기 피해:',
        '번개 피해:',
      ]);
      if (elemRest !== null) {
        elemAvg += parseDamageAvg(elemRest);
        consumedAsMeta = true;
        continue;
      }

      const chaosRest = stripLeadingPrefix(line, [
        'Chaos Damage:',
        'Dégâts de chaos:',
        'Chaosschaden:',
        'Daño de caos:',
        'Урон хаосом:',
        'Dano de Caos:',
        '카오스 피해:',
      ]);
      if (chaosRest !== null) {
        chaosAvg += parseDamageAvg(chaosRest);
        consumedAsMeta = true;
        continue;
      }

      const apsRest = stripLeadingPrefix(line, [
        'Attacks per Second:',
        'Attaques par seconde:',
        'Angriffe pro Sekunde:',
        'Ataques por segundo:',
        'Атак в секунду:',
        'Ataques por Segundo:',
        '초당 공격 횟수:',
      ]);
      if (apsRest !== null) {
        offense.attacksPerSecond = parseFirstNumber(apsRest);
        consumedAsMeta = true;
        continue;
      }

      const critRest = stripLeadingPrefix(line, [
        'Critical Hit Chance:',
        'Chances de coup critique:',
        'Kritische Trefferchance:',
        'Probabilidad de impacto crítico:',
        'Шанс критического попадания:',
        'Chance de Acerto Crítico:',
        '치명타 확률:',
      ]);
      if (critRest !== null) {
        offense.critChance = parseFirstNumber(critRest);
        consumedAsMeta = true;
        continue;
      }

      if (
        /^(?:Note|Notiz|Nota|Примечание|메모)\s*:/i.test(line) ||
        /^(?:Monster Level|Revives Available|Waystone Drop Chance|Item Rarity|Item Quantity|Pack Size|Monster Rarity|Monster Pack Size|Magic Monsters|Rare Monsters|Charm Slots|Radius|Uses|Niveau des monstres|Résurrections disponibles|Chances de trouver une pierre de voie|Rareté des objets|Quantité d['’]objets|Taille des groupes|Rareté des monstres|Monsterstufe|Verfügbare Wiederbelebungen|Gegenstandsseltenheit|Gegenstandsmenge|Monstergruppengröße|Nivel de monstruos|Reanimaciones disponibles|Rareza de objetos|Cantidad de objetos|Tamaño de grupo|Уровень монстров|Доступно возрождений|Редкость предметов|Количество предметов|Размер групп монстров|Nível dos Monstros|Ressurreições Disponíveis|Raridade de itens|Quantidade de itens|Tamanho do grupo)\s*:/i.test(
          line
        ) ||
        /^(?:Place into |Right click |Shift click |Can be socketed|Requirements:|Prérequis|Anforderungen:|Requisitos:|Требования:|Reload Time:|Temps de rechargement|Nachladezeit:|Tiempo de recarga:|Время перезарядки:|Tempo de Recarga:|Clic droit|Maj \+ clic|Placez |Hold Alt|Maintenez Alt|Rechtsklick|Umschalt|Platzier|Alt gedrückt|Haz clic|Mantén Alt|Coloca |Нажмите|Поместите|Зажмите Alt|Clique com|Segure Alt|Coloque )/i.test(
          line
        )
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

      // Always capture Grants Skill lines across EN/FR/DE/ES/RU/PT/KO even when preceded by Spirit/Damage metadata!
      if (
        /^(?:Grants Skill|Conf[èe]re l['’]aptitude|Octroie l['’]aptitude|Gew[äa]hrt Fertigkeit|Otorga (?:la )?habilidad|Дарует умение|Concede (?:a )?Habilidade|스킬 부여)\s*:/i.test(
          line
        )
      ) {
        const isImplicitSkill = /\((?:implicit|implicite|implizit|impl[íi]cit[oa]|собственное)\)$/i.test(line);
        pushModLine(
          line.replace(/\s*\((?:implicit|implicite|implizit|impl[íi]cit[oa]|собственное)\)$/i, '').trim(),
          isImplicitSkill ? 'implicit' : 'explicit',
          true
        );
        continue;
      }

      if (/\((?:implicit|implicite|implizit|impl[íi]cit[oa]|собственное)\)$/i.test(line)) {
        if (pendingAdv?.kindOverride && pendingAdv.kindOverride !== 'implicit') pendingAdv = null;
        pushModLine(
          line.replace(/\s*\((?:implicit|implicite|implizit|impl[íi]cit[oa]|собственное)\)$/i, '').trim(),
          'implicit',
          true
        );
      } else if (/\((?:enchant|enchantement|verzaubert|encantamient[oa]|зачарование|encantamento)\)$/i.test(line)) {
        if (pendingAdv?.kindOverride && pendingAdv.kindOverride !== 'enchant') pendingAdv = null;
        pushModLine(
          line
            .replace(/\s*\((?:enchant|enchantement|verzaubert|encantamient[oa]|зачарование|encantamento)\)$/i, '')
            .trim(),
          'enchant',
          true
        );
      } else if (/\((?:run[ae]|augment|augmentée?|руна)\)$/i.test(line)) {
        if (pendingAdv?.kindOverride && pendingAdv.kindOverride !== 'rune') pendingAdv = null;
        pushModLine(
          line.replace(/\s*\((?:run[ae]|augment|augmentée?|руна)\)$/i, '').trim(),
          'rune',
          true
        );
      } else if (/\((?:desecrated|profanée?|entweiht|profanad[oa]|осквернённое)\)$/i.test(line)) {
        if (pendingAdv?.kindOverride && pendingAdv.kindOverride !== 'desecrated') pendingAdv = null;
        pushModLine(
          line.replace(/\s*\((?:desecrated|profanée?|entweiht|profanad[oa]|осквернённое)\)$/i, '').trim(),
          'desecrated',
          true
        );
      } else if (/\((?:fractured|fracturée?|gebrochen|fracturad[oa]|расколотое|fraturad[oa])\)$/i.test(line)) {
        if (pendingAdv?.kindOverride && pendingAdv.kindOverride !== 'fractured') pendingAdv = null;
        pushModLine(
          line
            .replace(/\s*\((?:fractured|fracturée?|gebrochen|fracturad[oa]|расколотое|fraturad[oa])\)$/i, '')
            .trim(),
          'fractured',
          true
        );
      } else if (!consumedAsMeta && !/^(?:Note|Notiz|Nota|Примечание|메모)\s*:/i.test(joined)) {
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
  // Corrupted, Mirrored, and Sanctified items cannot have quality currency applied in PoE2
  const canProjectQ20 = !corrupted && !mirrored && !sanctified && q < 20;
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

  // Strip Superior quality prefix/suffix from Normal or Unidentified items across locales
  if ((rarity === 'Normal' || unidentified) && baseType) {
    baseType = baseType
      .replace(/^Superior\s+/i, '')
      .replace(/\s+de qualit[ée] sup[ée]rieure$/i, '')
      .replace(/^Hochwertige[rs]?\s+/i, '')
      .replace(/\s+superior$/i, '')
      .replace(/\s+высшего качества$/i, '')
      .trim();
  }

  const itemClassKey = itemClass.toLowerCase();
  let tradeCategory = Object.prototype.hasOwnProperty.call(
    ITEM_CLASS_TO_TRADE2_CATEGORY,
    itemClassKey
  )
    ? ITEM_CLASS_TO_TRADE2_CATEGORY[itemClassKey]
    : undefined;
  // Disambiguate German "Talismane" (used for Charms AND potentially Druid Talismans weapons)
  if (
    itemClassKey === 'talismane' &&
    (offense.attacksPerSecond !== undefined || physAvg > 0 || elemAvg > 0 || chaosAvg > 0)
  ) {
    tradeCategory = 'weapon.talisman';
  }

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
  /** Exact English stat template text indexed by GGG stat ID (`explicit.stat_*`, `implicit.stat_*`, etc.)
   *  for zero-latency deterministic non-EN -> EN PoB2 item translation. */
  enTextById: Map<string, string>;
  pseudoResId?: string;
  pseudoLifeId?: string;
  pseudoAllAttrId?: string;
}

/** Normalize a mod line OR GGG stat template into a canonical hashable pattern */
function normalizeStatTemplate(text: string): string {
  return normalizeEuNumbers(text)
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
    .replace(/[^\p{L}#% ]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !STRIP_FILLER_WORDS.has(w));
  return tokens.join(' ');
}

type PolarityAxis = 'inc_red' | 'more_less' | 'fast_slow' | 'long_short' | 'high_low';

function flipPolarityTemplateWithAxis(
  normTmpl: string
): { flipped: string; axis: PolarityAxis } | null {
  const tryFlip = (re: RegExp, repl: string, axis: PolarityAxis) => {
    const out = normTmpl.replace(re, repl);
    return out !== normTmpl ? { flipped: out, axis } : null;
  };
  // Multi-locale polarity pairs (EN, FR, DE, ES, RU, PT — GGG stores "reduced"/"less"/"slower" mods as negated stats!)
  const pairs: Array<[RegExp, string, PolarityAxis]> = [
    [/\breduced\b/g, 'increased', 'inc_red'],
    [/\bincreased\b/g, 'reduced', 'inc_red'],
    [/\bless\b/g, 'more', 'more_less'],
    [/\bmore\b/g, 'less', 'more_less'],
    [/\bslower\b/g, 'faster', 'fast_slow'],
    [/\bfaster\b/g, 'slower', 'fast_slow'],
    [/\bshorter\b/g, 'longer', 'long_short'],
    [/\blonger\b/g, 'shorter', 'long_short'],
    [/\blower\b/g, 'higher', 'high_low'],
    [/\bhigher\b/g, 'lower', 'high_low'],
    [/\bfewer\b/g, 'more', 'more_less'],
    // French GGG polarity pairs — Unicode-safe boundaries
    [/(^|[^a-zà-ÿ])de réduction(?=$|[^a-zà-ÿ])/g, "$1d'augmentation", 'inc_red'],
    [/(^|[^a-zà-ÿ])d'augmentation(?=$|[^a-zà-ÿ])/g, '$1de réduction', 'inc_red'],
    [/(^|[^a-zà-ÿ])réduit(e?s?)(?=$|[^a-zà-ÿ])/g, '$1augmenté$2', 'inc_red'],
    [/(^|[^a-zà-ÿ])augmenté(e?s?)(?=$|[^a-zà-ÿ])/g, '$1réduit$2', 'inc_red'],
    [/(^|[^a-zà-ÿ])de moins(?=$|[^a-zà-ÿ])/g, '$1de plus', 'more_less'],
    [/(^|[^a-zà-ÿ])de plus(?=$|[^a-zà-ÿ])/g, '$1de moins', 'more_less'],
    [/(^|[^a-zà-ÿ])plus lent(?:e)?(s?)(?=$|[^a-zà-ÿ])/g, '$1plus rapide$2', 'fast_slow'],
    [/(^|[^a-zà-ÿ])plus rapide(s?)(?=$|[^a-zà-ÿ])/g, '$1plus lent$2', 'fast_slow'],
    [/(^|[^a-zà-ÿ])plus courte(s?)(?=$|[^a-zà-ÿ])/g, '$1plus longue$2', 'long_short'],
    [/(^|[^a-zà-ÿ])plus court(s?)(?=$|[^a-zà-ÿ])/g, '$1plus long$2', 'long_short'],
    [/(^|[^a-zà-ÿ])plus longue(s?)(?=$|[^a-zà-ÿ])/g, '$1plus courte$2', 'long_short'],
    [/(^|[^a-zà-ÿ])plus long(s?)(?=$|[^a-zà-ÿ])/g, '$1plus court$2', 'long_short'],
    // German (DE)
    [/(?<![\p{L}])verringert(e[rsnm]?|)(?![\p{L}])/gu, 'erhöht$1', 'inc_red'],
    [/(?<![\p{L}])erhöht(e[rsnm]?|)(?![\p{L}])/gu, 'verringert$1', 'inc_red'],
    [/(?<![\p{L}])weniger(?![\p{L}])/gu, 'mehr', 'more_less'],
    [/(?<![\p{L}])mehr(?![\p{L}])/gu, 'weniger', 'more_less'],
    [/(?<![\p{L}])langsamer(?![\p{L}])/gu, 'schneller', 'fast_slow'],
    [/(?<![\p{L}])schneller(?![\p{L}])/gu, 'langsamer', 'fast_slow'],
    [/(?<![\p{L}])kürzer(?![\p{L}])/gu, 'länger', 'long_short'],
    [/(?<![\p{L}])länger(?![\p{L}])/gu, 'kürzer', 'long_short'],
    // Spanish (ES) & Portuguese (PT)
    [/(?<![\p{L}])reducid([oa]s?)(?![\p{L}])/gu, 'aumentad$1', 'inc_red'],
    [/(?<![\p{L}])aumentad([oa]s?)(?![\p{L}])/gu, 'reducid$1', 'inc_red'],
    [/(?<![\p{L}])reduzid([oa]s?)(?![\p{L}])/gu, 'aumentad$1', 'inc_red'],
    [/(?<![\p{L}])menos(?![\p{L}])/gu, 'más', 'more_less'],
    [/(?<![\p{L}])más(?![\p{L}])/gu, 'menos', 'more_less'],
    [/(?<![\p{L}])mais(?![\p{L}])/gu, 'menos', 'more_less'],
    // Russian (RU)
    [/(?<![\p{L}])уменьшен(ие|а|о|ы|ый|ая|ое|ые|)(?![\p{L}])/gu, 'увеличен$1', 'inc_red'],
    [/(?<![\p{L}])увеличен(ие|а|о|ы|ый|ая|ое|ые|)(?![\p{L}])/gu, 'уменьшен$1', 'inc_red'],
    [/(?<![\p{L}])снижен(ие|а|о|ы|)(?![\p{L}])/gu, 'повышен$1', 'inc_red'],
    [/(?<![\p{L}])меньше(?![\p{L}])/gu, 'больше', 'more_less'],
    [/(?<![\p{L}])больше(?![\p{L}])/gu, 'меньше', 'more_less'],
    [/(?<![\p{L}])медленнее(?![\p{L}])/gu, 'быстрее', 'fast_slow'],
    [/(?<![\p{L}])быстрее(?![\p{L}])/gu, 'медленнее', 'fast_slow'],
  ];
  for (const [re, repl, axis] of pairs) {
    const flipped = tryFlip(re, repl, axis);
    if (flipped) return flipped;
  }
  return null;
}

export function extractModRollValue(text: string): number | null {
  const clean = normalizeEuNumbers(text);
  const nums = Array.from(clean.matchAll(/[+-]?\d+(?:\.\d+)?/g)).map((m) => Number(m[0]));
  if (nums.length === 0) return null;
  if (
    nums.length >= 2 &&
    /(?:adds|ajoute(?:\s+de)?|conf[èe]re(?:\s+de)?|infligent(?:\s+de)?|ont(?:\s+de)?|f[üu]gt|agrega|a[ñn]ade|добавляет|adiciona)(?:\s+[^\d\r\n]{1,24})?\s+[+-]?\d+(?:\.\d+)?\s+(?:to|à|bis|a|до)\s+[+-]?\d+(?:\.\d+)?/i.test(
      clean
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
  const enTextById = new Map<string, string>();
  const hasAnyExplicitLocale = entries.some((e) => e.locale !== undefined);
  const nonAsciiLetterRe = /[àâäçéèêëîïôöùûüÿœæäößñáíóúãõа-яё가-힣]/i;
  // Guard against unaccented non-EN stats (e.g. FR "#% aux Chances de Coup Critique") poisoning enTextById when locale is omitted
  const nonEnAsciiHintRe =
    /\b(?:aux|des|les|du|au|sur|avec|dans|par|pour|sans|votre|vos|zu|von|mit|und|der|die|das|bei|nach|del|los|las|con|sin|para|com|dos|das|sem)\b/i;
  let pseudoResId: string | undefined;
  let pseudoLifeId: string | undefined;
  let pseudoAllAttrId: string | undefined;

  for (const e of entries) {
    if (e.locale === 'en') {
      if (!enTextById.has(e.id)) enTextById.set(e.id, e.text);
    } else if (
      !hasAnyExplicitLocale &&
      !enTextById.has(e.id) &&
      !nonAsciiLetterRe.test(e.text) &&
      !nonEnAsciiHintRe.test(e.text)
    ) {
      enTextById.set(e.id, e.text);
    }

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
    enTextById,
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
  preferLocal: boolean,
  tradeCategory?: string,
  enTextById?: ReadonlyMap<string, string>
): Trade2StatEntry | null {
  if (!candidates || candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  // Universal 6-locale `(Local)` disambiguation: if input text was DE/ES/RU/PT/KO,
  // check canonical English template via enTextById so weapons & armours still pick `(Local)`!
  let effectivePreferLocal = preferLocal;
  if (!effectivePreferLocal && tradeCategory && enTextById) {
    for (const c of candidates) {
      const enText = enTextById.get(c.id);
      if (enText && shouldPreferLocalForStat(tradeCategory, normalizeStatTemplate(enText))) {
        effectivePreferLocal = true;
        break;
      }
    }
  }
  const isLocalEntry = (c: Trade2StatEntry): boolean => {
    const low = c.text.toLowerCase();
    if (low.includes('(local') || low.includes('(lokal') || low.includes('(местн')) return true;
    const enText = enTextById?.get(c.id);
    return Boolean(enText && enText.toLowerCase().includes('(local'));
  };
  if (effectivePreferLocal) {
    const loc = candidates.find(isLocalEntry);
    if (loc) return loc;
  } else {
    const glob = candidates.find((c) => !isLocalEntry(c));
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
function isPdpsImportantCategory(tradeCategory: string | undefined): boolean {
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
    // True floor-down to 2 decimals (never rounds UP above `val * tolerance` or `val`)
    const floored = Math.floor(val * tolerance * 100 + 1e-9) / 100;
    return floored >= 0.01 ? floored : Math.min(val, Number((val * tolerance).toFixed(4)));
  }
  return Math.max(1, Math.floor(val * tolerance));
}

function resolveStatEntryForText(
  text: string,
  modKind: ParsedClipboardMod['kind'],
  tradeCategory: string | undefined,
  index: Trade2StatIndex
): { matched: Trade2StatEntry | null; negated: boolean; polarityAxis?: PolarityAxis; tmpl: string } {
  const tmpl = normalizeStatTemplate(text);
  const preferLocal = shouldPreferLocalForStat(tradeCategory, tmpl);
  const isSkillLine =
    /^(?:grants skill|conf[èe]re l['’]aptitude|octroie l['’]aptitude|gew[äa]hrt fertigkeit|otorga (?:la )?habilidad|дарует умение|concede (?:a )?habilidade|스킬 부여)\s*:/i.test(
      text
    );
  const preferredGroup = isSkillLine
    ? 'skill'
    : tradeCategory === 'sanctum.relic' && modKind === 'explicit'
      ? 'sanctum'
      : modKind === 'rune'
        ? 'rune'
        : modKind;

  const pick = (cands: readonly Trade2StatEntry[] | undefined, locPref: boolean) =>
    pickBestStatEntry(cands, locPref, tradeCategory, index.enTextById);

  let matched: Trade2StatEntry | null =
    pick(index.byGroupTemplate.get(`${preferredGroup}:${tmpl}`), preferLocal) ||
    pick(index.byGroupTemplate.get(`explicit:${tmpl}`), preferLocal) ||
    pick(index.anyGroupTemplate.get(tmpl), preferLocal);
  let negated = false;
  let polarityAxis: PolarityAxis | undefined;

  // Stage 2: Polarity flip across EN/FR/DE/ES/RU/PT
  const flipRes = !matched ? flipPolarityTemplateWithAxis(tmpl) : null;
  const flipped = flipRes?.flipped ?? null;
  if (!matched && flipped) {
    const flippedLocal = shouldPreferLocalForStat(tradeCategory, flipped);
    matched =
      pick(index.byGroupTemplate.get(`${preferredGroup}:${flipped}`), flippedLocal) ||
      pick(index.byGroupTemplate.get(`explicit:${flipped}`), flippedLocal) ||
      pick(index.anyGroupTemplate.get(flipped), flippedLocal);
    if (matched) {
      negated = true;
      polarityAxis = flipRes?.axis;
    }
  }

  // Stage 3: Stripped filler-word signature fallback (direct first, then polarity-flipped!)
  if (!matched) {
    const sig = buildStrippedSignature(tmpl);
    if (sig.split(' ').length >= 3) {
      const candidates = index.byStrippedSignature.get(sig);
      const preferred = candidates?.filter((c) => c.group === preferredGroup || c.group === 'explicit');
      matched = pick(preferred && preferred.length > 0 ? preferred : candidates, preferLocal);
    }
  }
  if (!matched && flipped) {
    const flippedSig = buildStrippedSignature(flipped);
    if (flippedSig.split(' ').length >= 3) {
      const flippedLocal = shouldPreferLocalForStat(tradeCategory, flipped);
      const candidates = index.byStrippedSignature.get(flippedSig);
      const preferred = candidates?.filter((c) => c.group === preferredGroup || c.group === 'explicit');
      matched = pick(preferred && preferred.length > 0 ? preferred : candidates, flippedLocal);
      if (matched) {
        negated = true;
        polarityAxis = flipRes?.axis;
      }
    }
  }

  return { matched, negated, polarityAxis, tmpl };
}

/** Match every parsed item mod to GGG's live Trade2 stat IDs + synthesize Pseudo Total Elemental Res
 *  + smart ranked auto-check across ALL 6+ locales (routing through `enTextById` for full DE/ES/RU/PT parity!). */
function matchModToPob2Probe(
  canonicalEvalText: string
): { key: string; unit: number } | null {
  const low = canonicalEvalText.toLowerCase();
  if (isNonPlayerTargetText(low)) return null;
  if (/to level of all .*skills|to level of all spell skills|to level of all melee skills|to level of all projectile skills/.test(low)) {
    return { key: 'allSkills', unit: 1 };
  }
  if (/to maximum life/.test(low)) return { key: 'life', unit: 100 };
  if (/to maximum energy shield|increased energy shield/.test(low)) return { key: 'energyShield', unit: 100 };
  if (/to maximum mana/.test(low)) return { key: 'mana', unit: 100 };
  if (/to spirit/.test(low)) return { key: 'spirit', unit: 30 };
  if (/increased movement speed/.test(low)) return { key: 'moveSpeed', unit: 15 };
  if (/increased attack speed/.test(low)) return { key: 'attackSpeed', unit: 15 };
  if (/increased cast speed/.test(low)) return { key: 'castSpeed', unit: 15 };
  if (/increased critical (?:hit )?chance/.test(low)) return { key: 'critChance', unit: 40 };
  if (/to critical damage bonus|increased critical damage bonus/.test(low)) return { key: 'critMulti', unit: 30 };
  if (/increased spell damage/.test(low)) return { key: 'spellDamage', unit: 40 };
  if (/increased elemental damage|increased (?:fire|cold|lightning) damage/.test(low)) {
    return { key: 'eleDamage', unit: 40 };
  }
  if (/increased physical damage|adds \d+ to \d+ physical damage/.test(low)) {
    return { key: 'physDamage', unit: 40 };
  }
  if (/increased chaos damage/.test(low)) return { key: 'chaosDamage', unit: 40 };
  if (/to all elemental resistances/.test(low)) return { key: 'fireRes', unit: 15 };
  if (/to fire resistance/.test(low)) return { key: 'fireRes', unit: 30 };
  if (/to cold resistance/.test(low)) return { key: 'coldRes', unit: 30 };
  if (/to lightning resistance/.test(low)) return { key: 'lightningRes', unit: 30 };
  if (/to chaos resistance/.test(low)) return { key: 'chaosRes', unit: 20 };
  if (/to all attributes/.test(low)) return { key: 'str', unit: 15 };
  if (/to strength/.test(low)) return { key: 'str', unit: 30 };
  if (/to dexterity/.test(low)) return { key: 'dex', unit: 30 };
  if (/to intelligence/.test(low)) return { key: 'int', unit: 30 };
  if (/increased armour|to armour/.test(low)) return { key: 'armour', unit: 250 };
  if (/increased evasion|to evasion/.test(low)) return { key: 'evasion', unit: 250 };
  return null;
}

function estimateModPob2ImpactPct(
  canonicalEvalText: string,
  rollValue: number | null,
  pob2StatWeights: MatchModsOptions['pob2StatWeights']
): number | null {
  const probes = pob2StatWeights?.probes;
  if (!probes) return null;
  const mapping = matchModToPob2Probe(canonicalEvalText);
  if (!mapping) return null;
  const probe = probes[mapping.key];
  if (!probe) return null;
  const dps = typeof probe.dpsPct === 'number' && Number.isFinite(probe.dpsPct) ? Math.max(0, probe.dpsPct) : 0;
  const ehp = typeof probe.ehpPct === 'number' && Number.isFinite(probe.ehpPct) ? Math.max(0, probe.ehpPct) : 0;
  const baseImpact = dps + ehp * 0.75;
  if (baseImpact < 0.15) return null;
  const scale =
    rollValue !== null && Number.isFinite(rollValue) && rollValue > 0
      ? Math.max(0.25, Math.min(2.5, rollValue / mapping.unit))
      : 1;
  return Number((baseImpact * scale).toFixed(1));
}

export function matchItemModsToTrade2Stats(
  parsed: ParsedClipboardItem,
  index: Trade2StatIndex | null,
  options?: MatchModsOptions
): MatchedModFilter[] {
  const out: MatchedModFilter[] = [];
  const scoringTextByOutIdx: string[] = [];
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
    let polarityAxis: PolarityAxis | undefined;
    let tmpl = normalizeStatTemplate(mod.text);

    if (index) {
      const single = resolveStatEntryForText(mod.text, mod.kind, parsed.tradeCategory, index);
      matched = single.matched;
      negated = single.negated;
      polarityAxis = single.polarityAxis;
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
            polarityAxis = multi.polarityAxis;
            tmpl = multi.tmpl;
            i += span - 1;
            break;
          }
        }
      }
    }

    const rollValue = extractModRollValue(effectiveText);

    // Resolve canonical English text via enTextById when available so DE/ES/RU/PT/KO get 100% parity
    // for Pseudo Total Elemental Resistance, redundant weapon DPS suppression, and smart auto-select!
    let canonicalEvalText = effectiveText;
    if (matched && index?.enTextById) {
      const enTmpl = index.enTextById.get(matched.id);
      if (enTmpl) {
        const tokens = extractRawNumericTokensForTemplate(effectiveText);
        const projected = projectTokensOntoEnglishTemplate(enTmpl, tokens, negated, polarityAxis);
        if (projected) {
          canonicalEvalText = projected;
        } else {
          // Fallback: replace `#` with rollValue (or '10') so regexes expecting digits still match!
          const cleanedEn = enTmpl.replace(/\s*\(Local\)\s*/gi, ' ').trim();
          const flippedEn = negated ? flipEnglishTemplatePolarity(cleanedEn, polarityAxis) : cleanedEn;
          canonicalEvalText = flippedEn.replace(/#/g, rollValue !== null ? String(rollValue) : '10');
        }
      }
    }

    // Track elemental resistance for Pseudo Total Ele Res synthesis across ALL locales (excluding minion/monster/ally!)
    const low = canonicalEvalText.toLowerCase();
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

    scoringTextByOutIdx.push(canonicalEvalText);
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
      const evalText = scoringTextByOutIdx[idx] ?? m.text;
      if (isRedundantLocalWeaponDpsMod(evalText, parsed.tradeCategory, dpsFilterActive)) {
        continue;
      }
      const scored = scoreModForAutoSelect({ ...m, text: evalText }, parsed);
      const pob2Impact = estimateModPob2ImpactPct(evalText, m.rollValue, options?.pob2StatWeights);
      let finalScore = scored.score;
      let finalReason = scored.reason;
      let finalEligible = scored.eligible;
      if (pob2Impact !== null && pob2Impact >= 0.3) {
        m.pob2WeightPct = pob2Impact;
        const pob2Boost = Math.min(45, Math.round(pob2Impact * 6));
        finalScore += pob2Boost;
        finalEligible = true;
        finalReason = finalReason
          ? `PoB2 +${pob2Impact}% · ${finalReason}`
          : `PoB2 +${pob2Impact}%`;
      }
      m.autoScore = finalScore;
      if (finalReason) m.autoReason = finalReason;
      if (!finalEligible) continue;
      // Avoid double-filtering Fire/Cold/Lightning Res when Pseudo Total Elemental Resistance is active
      if (pseudoEleResEnabled && scored.isIndividualEleRes) continue;

      candidates.push({
        idx,
        score: finalScore,
        tier: m.tier ?? 99,
        perf: m.rollPerfectionPct ?? -1,
        reason: finalReason,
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
  coreRates: { exaltedPerDivine: number; chaosPerDivine: number; exaltedPerChaos: number },
  alvaById?: ReadonlyMap<string, AlvaItemPrice>
): number | null {
  const exPerDiv =
    Number.isFinite(coreRates.exaltedPerDivine) && coreRates.exaltedPerDivine > 0
      ? coreRates.exaltedPerDivine
      : 200;
  const exPerChaos =
    Number.isFinite(coreRates.exaltedPerChaos) && coreRates.exaltedPerChaos > 0
      ? coreRates.exaltedPerChaos
      : 8;
  const liveEx = (id: string): number | null => {
    const hit = alvaById?.get(id);
    if (!hit) return null;
    if (typeof hit.priceInExalted === 'number' && Number.isFinite(hit.priceInExalted) && hit.priceInExalted > 0) {
      return hit.priceInExalted;
    }
    if (typeof hit.priceInDivine === 'number' && Number.isFinite(hit.priceInDivine) && hit.priceInDivine > 0) {
      return hit.priceInDivine * exPerDiv;
    }
    return null;
  };
  const c = tag.toLowerCase();
  if (c === 'exalted' || c === 'ex') return 1;
  if (c === 'divine' || c === 'div') return exPerDiv;
  if (c === 'chaos' || c === 'c') return exPerChaos;
  if (c === 'mirror') return liveEx(CORE_CURRENCY_IDS.mirror) ?? exPerDiv * 800;
  if (c === 'annul' || c === 'orb-of-annulment') return liveEx(CORE_CURRENCY_IDS.annul) ?? exPerDiv * 0.2;
  if (c === 'vaal') return liveEx(CORE_CURRENCY_IDS.vaal) ?? 0.35;
  if (c === 'regal') return liveEx(CORE_CURRENCY_IDS.regal) ?? 0.35;
  if (c === 'alch' || c === 'alchemy') return liveEx(CORE_CURRENCY_IDS.alchemy) ?? 0.35;
  if (c === 'chance' || c === 'orb-of-chance') return liveEx(CORE_CURRENCY_IDS.chance) ?? 0.5;
  if (c === 'aug' || c === 'transmute') return 0.05;
  return null;
}

/** Trade2 price tags whose live Divine value can be read from the Alva Exchange overview. */
const TRADE2_TAG_TO_ALVA_ID: Readonly<Record<string, string>> = {
  mirror: CORE_CURRENCY_IDS.mirror,
  annul: CORE_CURRENCY_IDS.annul,
  vaal: CORE_CURRENCY_IDS.vaal,
  regal: CORE_CURRENCY_IDS.regal,
  alch: CORE_CURRENCY_IDS.alchemy,
  chance: CORE_CURRENCY_IDS.chance,
  aug: 'Metadata/Items/Currency/CurrencyAddModToMagic',
  transmute: 'Metadata/Items/Currency/CurrencyUpgradeToMagic',
};

/**
 * Converts a Trade2 listing price to Divine using live Alva rates only.
 * Returns `null` when the currency or its live rate is unknown, so callers never rank on a guessed price.
 */
export function tradePriceToDivine(
  amount: number,
  currency: string,
  alvaOverview?: AlvaOverviewPayload | null
): number | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const tag = currency.trim().toLowerCase();
  if (tag === 'divine') return amount;

  const perDivine =
    tag === 'exalted'
      ? alvaOverview?.coreRates.exaltedPerDivine
      : tag === 'chaos'
        ? alvaOverview?.coreRates.chaosPerDivine
        : undefined;
  if (perDivine !== undefined) {
    return Number.isFinite(perDivine) && perDivine > 0 ? amount / perDivine : null;
  }

  const itemId = Object.hasOwn(TRADE2_TAG_TO_ALVA_ID, tag) ? TRADE2_TAG_TO_ALVA_ID[tag] : undefined;
  if (!itemId) return null;
  const unit = alvaOverview?.items.find((it) => it.itemId === itemId)?.priceInDivine;
  return typeof unit === 'number' && Number.isFinite(unit) && unit > 0 ? amount * unit : null;
}

/**
 * Normalize mixed-currency Trade2 listings using live 1h Alva Exchange rates (and live Alva item prices when provided),
 * flag suspected price-fixers, compute fixer-excluded Fair Median / Q25 / Q75, and build a clean Fair Price Histogram.
 */
export function analyzeTrade2Listings(
  listings: readonly Trade2ListingSummary[],
  coreRates: { exaltedPerDivine: number; chaosPerDivine: number; exaltedPerChaos: number },
  alvaOverview?: AlvaOverviewPayload | null
): Trade2PriceAnalysis | null {
  if (listings.length === 0) return null;

  const alvaById =
    alvaOverview && alvaOverview.items.length > 0
      ? new Map(alvaOverview.items.map((it) => [it.itemId, it]))
      : undefined;
  const exPerDiv = Math.max(1, coreRates.exaltedPerDivine || 200);
  const enriched = listings.map((l) => {
    const mult = currencyTagToExalted(l.currency, coreRates, alvaById);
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

  // Flag suspected price-fixers (<45% of median when sample >= 4, strictly positive price, and not instant buyout)
  let fixerCount = 0;
  for (const l of enriched) {
    if (
      validEx.length >= 4 &&
      l.normalizedExalted !== undefined &&
      Number.isFinite(l.normalizedExalted) &&
      l.normalizedExalted > 0 &&
      l.normalizedExalted < medianEx * 0.45 &&
      !l.isInstantBuyout
    ) {
      l.suspectedFixer = true;
      fixerCount++;
    }
  }

  // Compute fixer-excluded fair market quantiles so price-fixers don't drag down displayed fair value
  const fairEx = enriched
    .filter((l) => !l.suspectedFixer)
    .map((l) => l.normalizedExalted)
    .filter((v): v is number => v !== undefined && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  const fairSource = fairEx.length > 0 ? fairEx : validEx;
  const fairMedianEx = quantile(fairSource, 0.5);
  const fairQ25Ex = quantile(fairSource, 0.25);
  const fairQ75Ex = quantile(fairSource, 0.75);

  // Sort normalized ascending
  enriched.sort(
    (a, b) =>
      (a.normalizedExalted ?? Number.MAX_SAFE_INTEGER) -
      (b.normalizedExalted ?? Number.MAX_SAFE_INTEGER)
  );

  const displayCurrency: 'divine' | 'exalted' = fairMedianEx >= exPerDiv * 0.85 ? 'divine' : 'exalted';
  const conv = (ex: number) =>
    displayCurrency === 'divine' ? Number((ex / exPerDiv).toFixed(2)) : Number(ex.toFixed(1));

  // Build histogram on fair listings; collapse flat identical prices cleanly into 1 bucket instead of fake spread
  const histSource = fairSource;
  const histMin = histSource[0];
  const histMax = histSource[histSource.length - 1];
  const histogram: Trade2PriceHistogramBucket[] = [];

  if (histMax - histMin < 0.01) {
    histogram.push({
      label: `${conv(histMin)}`,
      minEx: histMin,
      maxEx: histMax + 0.001,
      count: histSource.length,
    });
  } else {
    const capMax = Math.max(histMax, histMin + 0.01);
    const upperBound = Math.min(capMax, Math.max(fairQ75Ex * 1.8, histMin + 0.01));
    const bucketCount = Math.min(6, Math.max(3, histSource.length));
    const step = Math.max(0.01, (upperBound - histMin) / bucketCount);

    for (let i = 0; i < bucketCount; i++) {
      const bMin = histMin + i * step;
      const bMax = i === bucketCount - 1 ? capMax + 0.001 : histMin + (i + 1) * step;
      const count = histSource.filter((v) => v >= bMin && v < bMax).length;
      histogram.push({
        label: `${conv(bMin)}`,
        minEx: bMin,
        maxEx: bMax,
        count,
      });
    }
  }

  return {
    sampleCount: validEx.length,
    displayCurrency,
    minVal: conv(minEx),
    q25Val: conv(q25Ex),
    medianVal: conv(medianEx),
    q75Val: conv(q75Ex),
    fairMedianVal: conv(fairMedianEx),
    fairQ25Val: conv(fairQ25Ex),
    fairQ75Val: conv(fairQ75Ex),
    fixerExcludedCount: fixerCount,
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
  if (parsed.rarity === 'Gem' && parsed.quality && parsed.quality >= 10) {
    typeFilters.quality = { min: parsed.quality };
  }
  if (Object.keys(typeFilters).length > 0) {
    filters.type_filters = { filters: typeFilters };
  }

  // EQUIPMENT FILTERS (PoE2: dps, pdps, edps, ar, ev, es, spirit, rune_sockets)
  const eqFilters: Record<string, unknown> = {};
  if (opts.includeSockets && parsed.sockets && parsed.sockets >= 1 && parsed.rarity !== 'Gem') {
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
  if (opts.includeSockets && parsed.rarity === 'Gem' && parsed.sockets && parsed.sockets >= 1) {
    miscFilters.gem_sockets = { min: parsed.sockets };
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

// ============================================================
// Deterministic Multi-Locale -> EN PoB2 Item Translator (0 LLM, 0ms)
// ============================================================

export interface TranslatedPob2ItemResult {
  translatedText: string;
  matchedMods: number;
  unmatchedMods: number;
  totalMods: number;
  verified: boolean;
  usedSyntheticBase: boolean;
  syntheticBaseLossy: boolean;
  reason?: string;
}

/**
 * Categories where PoB2 does NOT override pasted item stats from a base-type defense/weapon table,
 * making a verified PoB2 synthetic base type 100% lossless for headless delta calculation.
 */
const LOSSLESS_SYNTHETIC_BASE_CATEGORIES = new Set([
  'accessory.ring',
  'accessory.amulet',
  'accessory.belt',
  'armour.quiver',
  'jewel',
  'weapon.wand',
  'weapon.staff',
  'weapon.sceptre',
]);

/** Verified PoB2 English base type names (directly matching PoB2 `Data/Bases/*.lua`) per category & defense profile. */
function pickVerifiedPob2BaseType(parsed: ParsedClipboardItem): string | null {
  const cat = parsed.tradeCategory;
  if (!cat) return null;
  const hasAr = (parsed.defenses.armour ?? 0) > 0;
  const hasEv = (parsed.defenses.evasion ?? 0) > 0;
  const hasEs = (parsed.defenses.energyShield ?? 0) > 0;

  if (cat === 'armour.chest') {
    if (hasEv && hasEs) return 'Hermit Garb';
    if (hasAr && hasEs) return 'Pilgrim Vestments';
    if (hasAr && hasEv) return 'Chain Mail';
    if (hasEs) return 'Tattered Robe';
    if (hasEv) return 'Leather Vest';
    return 'Rusted Cuirass';
  }
  if (cat === 'armour.helmet') {
    if (hasEv && hasEs) return 'Hewn Mask';
    if (hasAr && hasEs) return 'Iron Crown';
    if (hasAr && hasEv) return 'Brimmed Helm';
    if (hasEs) return 'Twig Circlet';
    if (hasEv) return 'Shabby Hood';
    return 'Rusted Greathelm';
  }
  if (cat === 'armour.gloves') {
    if (hasEv && hasEs) return 'Gauze Wraps';
    if (hasAr && hasEs) return 'Rope Cuffs';
    if (hasAr && hasEv) return 'Ringmail Gauntlets';
    if (hasEs) return 'Torn Gloves';
    if (hasEv) return 'Suede Bracers';
    return 'Stocky Mitts';
  }
  if (cat === 'armour.boots') {
    if (hasEv && hasEs) return 'Frayed Shoes';
    if (hasAr && hasEs) return 'Padded Leggings';
    if (hasAr && hasEv) return 'Mail Sabatons';
    if (hasEs) return 'Straw Sandals';
    if (hasEv) return 'Rawhide Boots';
    return 'Rough Greaves';
  }

  const map: Record<string, string> = {
    'accessory.amulet': 'Crimson Amulet',
    'accessory.ring': 'Iron Ring',
    'accessory.belt': 'Rawhide Belt',
    'armour.shield': 'Splintered Tower Shield',
    'armour.towershield': 'Splintered Tower Shield',
    'armour.targe': 'Hardwood Targe',
    'armour.crestshield': 'Jingling Crest Shield',
    'armour.buckler': 'Leather Buckler',
    'armour.focus': 'Twig Focus',
    'armour.quiver': 'Broadhead Quiver',
    'weapon.bow': 'Shortbow',
    'weapon.crossbow': 'Makeshift Crossbow',
    'weapon.claw': 'Crude Claw',
    'weapon.dagger': 'Glass Shank',
    'weapon.flail': 'Splintered Flail',
    'weapon.oneaxe': 'Dull Hatchet',
    'weapon.onemace': 'Wooden Club',
    'weapon.onesword': 'Shortsword',
    'weapon.twoaxe': 'Splitting Greataxe',
    'weapon.twomace': 'Felled Greatclub',
    'weapon.twosword': 'Corroded Longsword',
    'weapon.warstaff': 'Wrapped Quarterstaff',
    'weapon.spear': 'Hunting Spear',
    'weapon.sceptre': 'Rattling Sceptre',
    'weapon.staff': 'Ashen Staff',
    'weapon.wand': 'Withered Wand',
    'weapon.talisman': 'Changeling Talisman',
    'weapon.trap': 'Basket Trap',
    jewel: 'Ruby',
  };
  return map[cat] ?? null;
}

function normalizeEuNumbersInLine(line: string): string {
  return normalizeEuNumbers(line, { normalizeDashes: true });
}

function flipEnglishTemplatePolarity(template: string, preferredAxis?: PolarityAxis): string {
  const byAxis: Record<PolarityAxis, Array<[RegExp, string]>> = {
    inc_red: [
      [/\bincreased\b/gi, 'reduced'],
      [/\breduced\b/gi, 'increased'],
    ],
    more_less: [
      [/\bmore\b/gi, 'less'],
      [/\bless\b/gi, 'more'],
      [/\bfewer\b/gi, 'more'],
    ],
    fast_slow: [
      [/\bfaster\b/gi, 'slower'],
      [/\bslower\b/gi, 'faster'],
    ],
    long_short: [
      [/\blonger\b/gi, 'shorter'],
      [/\bshorter\b/gi, 'longer'],
    ],
    high_low: [
      [/\bhigher\b/gi, 'lower'],
      [/\blower\b/gi, 'higher'],
    ],
  };
  const orderedAxes: PolarityAxis[] = preferredAxis
    ? [
        preferredAxis,
        ...(['inc_red', 'more_less', 'fast_slow', 'long_short', 'high_low'] as PolarityAxis[]).filter(
          (a) => a !== preferredAxis
        ),
      ]
    : ['inc_red', 'more_less', 'fast_slow', 'long_short', 'high_low'];

  for (const axis of orderedAxes) {
    for (const [re, repl] of byAxis[axis]) {
      const next = template.replace(re, repl);
      if (next !== template) {
        return next;
      }
    }
  }
  return template;
}

function extractRawNumericTokensForTemplate(line: string): string[] {
  // Captures optional sign + number + optional Ctrl+Alt+C roll range `(min-max)` or fixed roll `(10)` as one token per placeholder
  const clean = normalizeEuNumbersInLine(line);
  const re = /[+-]?\d+(?:\.\d+)?(?:\(-?\d+(?:\.\d+)?(?:\s*-\s*-?\d+(?:\.\d+)?)?\))?/g;
  return Array.from(clean.matchAll(re), (m) => m[0]);
}

function projectTokensOntoEnglishTemplate(
  enTemplate: string,
  tokens: readonly string[],
  negated: boolean,
  polarityAxis?: PolarityAxis
): string | null {
  let tmpl = enTemplate
    .replace(/\s*\(Local\)\s*$/i, '')
    .replace(/\s*\(Local\)\s+/gi, ' ')
    .trim();
  if (negated) {
    tmpl = flipEnglishTemplatePolarity(tmpl, polarityAxis);
  }
  const placeholderCount = (tmpl.match(/#/g) || []).length;
  if (placeholderCount !== tokens.length) {
    return null;
  }
  if (placeholderCount === 0) {
    return tmpl;
  }

  let idx = 0;
  return tmpl.replace(/([+-])?#/g, (_full, signPrefix: string | undefined) => {
    const rawTok = tokens[idx++] ?? '';
    if (signPrefix === '+') {
      if (rawTok.startsWith('+') || rawTok.startsWith('-')) return rawTok;
      return `+${rawTok}`;
    }
    if (signPrefix === '-') {
      if (rawTok.startsWith('-')) return rawTok;
      return `-${rawTok.replace(/^\+/, '')}`;
    }
    return rawTok;
  });
}

function translateMetadataPropertyLine(line: string): string | null {
  const normVal = (rest: string) =>
    normalizeEuNumbersInLine(rest)
      .replace(/\(\s*(?:augmentée?|erhöht|aumentad[oa]|увеличено)\s*\)/gi, '(augmented)')
      .replace(/\(\s*(?:non atteint|nicht erfüllt|no cumplido|не выполнено|não atendido)\s*\)/gi, '(unmet)')
      .trim();

  const headerPrefixes: Array<[readonly string[], string]> = [
    [['Quality:', 'Qualité:', 'Qualität:', 'Calidad:', 'Качество:', 'Qualidade:'], 'Quality'],
    [['Item Level:', "Niveau de l'objet:", 'Gegenstandsstufe:', 'Nivel de objeto:', 'Уровень предмета:', 'Nível do Item:'], 'Item Level'],
    [['Area Level:', 'Niveau de la zone:', 'Gebietsstufe:', 'Nivel de área:', 'Уровень области:', 'Nível da Área:'], 'Area Level'],
    [['Sockets:', 'Châsses:', 'Fassungen:', 'Engarces:', 'Гнезда:', 'Encaixes:'], 'Sockets'],
    [['Spirit:', 'Esprit:', 'Wille:', 'Espíritu:', 'Дух:', 'Espírito:'], 'Spirit'],
    [['Armour:', 'Armure:', 'Rüstung:', 'Armadura:', 'Броня:'], 'Armour'],
    [['Evasion Rating:', "Score d'Évasion:", 'Ausweichwert:', 'Evasión:', 'Уклонение:', 'Evasão:'], 'Evasion Rating'],
    [['Energy Shield:', "Bouclier d'énergie:", 'Energieschild:', 'Escudo de energía:', 'Энергетический щит:', 'Escudo de Energia:'], 'Energy Shield'],
    [['Block chance:', 'Chances de blocage:', 'Chances de Bloquer:', 'Chance auf Blocken:', 'Probabilidad de bloqueo:', 'Шанс блока:', 'Chance de Bloqueio:'], 'Block chance'],
    [['Physical Damage:', 'Dégâts physiques:', 'Physischer Schaden:', 'Daño físico:', 'Физический урон:', 'Dano Físico:'], 'Physical Damage'],
    [['Elemental Damage:', 'Dégâts élémentaires:', 'Elementarschaden:', 'Daño elemental:', 'Урон от стихий:', 'Dano Elemental:'], 'Elemental Damage'],
    [['Fire Damage:', 'Dégâts de feu:', 'Feuerschaden:', 'Daño de fuego:', 'Урон от огня:', 'Dano de Fogo:'], 'Fire Damage'],
    [['Cold Damage:', 'Dégâts de froid:', 'Kälteschaden:', 'Daño de hielo:', 'Урон от холода:', 'Dano de Gelo:'], 'Cold Damage'],
    [['Lightning Damage:', 'Dégâts de foudre:', 'Blitzschaden:', 'Daño de rayo:', 'Урон от молнии:', 'Dano de Raio:'], 'Lightning Damage'],
    [['Chaos Damage:', 'Dégâts de chaos:', 'Chaosschaden:', 'Daño de caos:', 'Урон хаосом:', 'Dano de Caos:'], 'Chaos Damage'],
    [['Attacks per Second:', 'Attaques par seconde:', 'Angriffe pro Sekunde:', 'Ataques por segundo:', 'Атак в секунду:', 'Ataques por Segundo:'], 'Attacks per Second'],
    [['Critical Hit Chance:', 'Chances de coup critique:', 'Kritische Trefferchance:', 'Probabilidad de impacto crítico:', 'Шанс критического попадания:', 'Chance de Acerto Crítico:'], 'Critical Hit Chance'],
    [['Reload Time:', 'Temps de rechargement:', 'Nachladezeit:', 'Tiempo de recarga:', 'Время перезарядки:', 'Tempo de Recarga:'], 'Reload Time'],
  ];

  for (const [prefixes, enLabel] of headerPrefixes) {
    const rest = stripLeadingPrefix(line, prefixes);
    if (rest !== null) {
      return `${enLabel}: ${normVal(rest)}`;
    }
  }

  const reqRest = stripLeadingPrefix(line, [
    'Requires:',
    'Requis:',
    'Anforderungen:',
    'Requiere:',
    'Требуется:',
    'Requer:',
    '요구 사항:',
  ]);
  if (reqRest !== null) {
    const translatedReq = normVal(reqRest)
      .replace(/(?<![\p{L}\p{N}_])(?:Niveau|Stufe|Nivel|Уровень|Nível|레벨)(?![\p{L}\p{N}_])/giu, 'Level')
      .replace(/(?<![\p{L}\p{N}_])(?:Force|Força|Forca|For|Stärke|Fuerza|Сила)(?![\p{L}\p{N}_])/giu, 'Str')
      .replace(/(?<![\p{L}\p{N}_])(?:Dextérité|Dexterite|Dex|Geschicklichkeit|Geschick|Destreza|Ловкость)(?![\p{L}\p{N}_])/giu, 'Dex')
      .replace(/(?<![\p{L}\p{N}_])(?:Intelligence|Int|Intelligenz|Inteligencia|Inteligência|Интеллект)(?![\p{L}\p{N}_])/giu, 'Int');
    return `Requires: ${translatedReq}`;
  }

  const lvlRest = stripLeadingPrefix(line, ['Level:', 'Niveau:', 'Stufe:', 'Nivel:', 'Уровень:', 'Nível:', '레벨:']);
  if (lvlRest !== null) return `Level: ${normVal(lvlRest)}`;
  const strRest = stripLeadingPrefix(line, ['Str:', 'Force:', 'Força:', 'For:', 'Stärke:', 'Fuerza:', 'Сила:']);
  if (strRest !== null) return `Str: ${normVal(strRest)}`;
  const dexRest = stripLeadingPrefix(line, ['Dex:', 'Dextérité:', 'Geschicklichkeit:', 'Geschick:', 'Destreza:', 'Ловкость:']);
  if (dexRest !== null) return `Dex: ${normVal(dexRest)}`;
  const intRest = stripLeadingPrefix(line, ['Int:', 'Intelligence:', 'Intelligenz:', 'Inteligencia:', 'Inteligência:', 'Интеллект:']);
  if (intRest !== null) return `Int: ${normVal(intRest)}`;

  if (/^(?:Requirements|Prérequis|Anforderungen|Requisitos|Требования)\s*:?$/i.test(line)) {
    return 'Requirements:';
  }
  if (/^(?:Corrupted|Corrompue?|Verderbt|Corrupt[oa]|Осквернено|Corrompid[oa]|타락)$/i.test(line)) {
    return 'Corrupted';
  }
  if (/^(?:Mirrored|Reflétée?|Gespiegelt|Reflejad[oa]|Отражено|Espelhad[oa]|복제됨)$/i.test(line)) {
    return 'Mirrored';
  }
  if (/^(?:Unidentified|Non identifiée?|Unidentifiziert|Sin identificar|Неопознано|Não identificad[oa]|미확인)$/i.test(line)) {
    return 'Unidentified';
  }
  if (/^(?:Sanctified|Sanctifiée?|Geheiligt|Santificad[oa]|Освящено|신성화됨)$/i.test(line)) {
    return 'Sanctified';
  }
  return null;
}

function translateAdvancedHeaderLine(line: string): string | null {
  const adv = parseAdvancedModHeader(line);
  if (!adv) return null;
  const kindPrefix =
    adv.kindOverride === 'fractured'
      ? 'Fractured '
      : adv.kindOverride === 'desecrated'
        ? 'Desecrated '
        : '';
  const genLabel =
    adv.generation === 'prefix'
      ? 'Prefix Modifier'
      : adv.generation === 'suffix'
        ? 'Suffix Modifier'
        : adv.generation === 'implicit'
          ? 'Implicit Modifier'
          : adv.generation === 'corrupted'
            ? 'Corrupted Implicit Modifier'
            : adv.generation === 'enchant'
              ? 'Enchantment'
              : adv.generation === 'rune'
                ? 'Rune Modifier'
                : 'Modifier';
  // Omit localized `modName` so PoB2 never misclassifies localized names as crafted modifiers.
  // Preserve every numeric token present in the original `{ ... }` header (e.g. Tier AND catalyst/quality %)
  // so strict 1:1 line-by-line numeric verification passes cleanly.
  const tierPart = adv.tier !== undefined ? ` (Tier: ${adv.tier})` : '';
  const origNorm = normalizeEuNumbersInLine(line);
  const origNums = Array.from(origNorm.matchAll(/[+-]?\d+(?:\.\d+)?/g), (m) => m[0]);
  const extraNums: string[] = [];
  let tierConsumed = adv.tier === undefined;
  const tierStr = adv.tier !== undefined ? String(adv.tier) : '';
  for (const tok of origNums) {
    if (!tierConsumed && tok.replace(/^\+/, '') === tierStr) {
      tierConsumed = true;
      continue;
    }
    extraNums.push(tok);
  }
  const extraPart = extraNums.length > 0 ? ` — ${extraNums.join(' / ')}` : '';
  return `{ ${kindPrefix}${genLabel}${tierPart}${extraPart} }`;
}

function stripLocalizedModTag(line: string): {
  body: string;
  enTag: string;
  kind: ParsedClipboardMod['kind'];
} {
  const rules: Array<[RegExp, string, ParsedClipboardMod['kind']]> = [
    [/\s*\((?:implicit|implicite|implizit|impl[íi]cit[oa]|собственное)\)$/i, ' (implicit)', 'implicit'],
    [/\s*\((?:enchant|enchantement|verzaubert|encantamient[oa]|зачарование|encantamento)\)$/i, ' (enchant)', 'enchant'],
    [/\s*\((?:run[ae]|augment|augmentée?|руна)\)$/i, ' (rune)', 'rune'],
    [/\s*\((?:desecrated|profanée?|entweiht|profanad[oa]|осквернённое)\)$/i, ' (desecrated)', 'desecrated'],
    [/\s*\((?:fractured|fracturée?|gebrochen|fracturad[oa]|расколотое|fraturad[oa])\)$/i, ' (fractured)', 'fractured'],
  ];
  for (const [re, enTag, kind] of rules) {
    if (re.test(line)) {
      return { body: line.replace(re, '').trim(), enTag, kind };
    }
  }
  return { body: line, enTag: '', kind: 'explicit' };
}

function isNonModDecorativeLine(trimmed: string): boolean {
  return (
    trimmed.startsWith('"') ||
    trimmed.startsWith('«') ||
    trimmed.startsWith('„') ||
    (trimmed.startsWith('(') && trimmed.endsWith(')')) ||
    /^(?:Note|Clic droit|Maj \+ clic|Placez|Maintenez Alt|Hold Alt|Right click|Shift click|Rechtsklick|Umschalt|Haz clic|Нажмите|Clique com)/i.test(
      trimmed
    )
  );
}

/**
 * Deterministically translates a non-English PoE2 clipboard item (`FR / DE / ES / RU / PT`) into
 * valid English PoB2 item text using the already-loaded multi-locale GGG Trade2 stat dictionary
 * (0 LLM, 0ms latency) and enforces strict 1:1 numeric verification via `verifyTranslatedItemNumbers`.
 */
export function translateClipboardItemToEnglishForPob2(
  parsed: ParsedClipboardItem,
  statIndex: Trade2StatIndex | null
): TranslatedPob2ItemResult {
  if (parsed.clientLocale === 'en') {
    return {
      translatedText: parsed.raw,
      matchedMods: parsed.mods.length,
      unmatchedMods: 0,
      totalMods: parsed.mods.length,
      verified: true,
      usedSyntheticBase: false,
      syntheticBaseLossy: false,
    };
  }

  const rawLines = parsed.raw.split('\n');
  const outLines: string[] = [];
  let sectionIdx = 0;
  let pendingAdvKind: ParsedClipboardMod['kind'] | null = null;
  let usedSyntheticBase = false;
  let matchedMods = 0;
  let totalMods = 0;

  // Locate the base-type line index inside header section 0 (last non-meta title line)
  let baseTypeLineIdx = -1;
  for (let i = 0; i < rawLines.length; i++) {
    const t = rawLines[i].trim();
    if (/^-{5,}$/.test(t)) break;
    if (
      t &&
      !t.startsWith('<<') &&
      stripLeadingPrefix(t, [
        'Item Class:',
        "Classe d'objet:",
        'Gegenstandsklasse:',
        'Clase de objeto:',
        'Класс предмета:',
        'Classe do Item:',
        '아이템 종류:',
        'Rarity:',
        'Rareté:',
        'Seltenheit:',
        'Rareza:',
        'Редкость:',
        'Raridade:',
        '아이템 희귀도:',
      ]) === null
    ) {
      baseTypeLineIdx = i;
    }
  }

  const verifiedBase = parsed.rarity !== 'Unique' ? pickVerifiedPob2BaseType(parsed) : null;
  const enItemClass = trade2CategoryToEnItemClass(parsed.tradeCategory, 'pob2') || parsed.itemClass;

  for (let i = 0; i < rawLines.length; i++) {
    const rawLine = rawLines[i];
    const trimmed = rawLine.trim();
    if (!trimmed) {
      outLines.push(rawLine);
      continue;
    }
    if (/^-{5,}$/.test(trimmed)) {
      sectionIdx += 1;
      pendingAdvKind = null;
      outLines.push('--------');
      continue;
    }

    if (sectionIdx === 0) {
      if (
        stripLeadingPrefix(trimmed, [
          'Item Class:',
          "Classe d'objet:",
          'Gegenstandsklasse:',
          'Clase de objeto:',
          'Класс предмета:',
          'Classe do Item:',
          '아이템 종류:',
        ]) !== null
      ) {
        outLines.push(`Item Class: ${enItemClass}`);
        continue;
      }
      if (
        stripLeadingPrefix(trimmed, [
          'Rarity:',
          'Rareté:',
          'Seltenheit:',
          'Rareza:',
          'Редкость:',
          'Raridade:',
          '아이템 희귀도:',
        ]) !== null
      ) {
        outLines.push(`Rarity: ${parsed.rarity}`);
        continue;
      }
      if (i === baseTypeLineIdx && verifiedBase && !/\d/.test(trimmed)) {
        outLines.push(verifiedBase);
        usedSyntheticBase = true;
        continue;
      }
      outLines.push(trimmed);
      continue;
    }

    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      const adv = parseAdvancedModHeader(trimmed);
      pendingAdvKind = adv?.kindOverride ?? null;
      const trAdv = translateAdvancedHeaderLine(trimmed);
      outLines.push(trAdv ?? trimmed);
      continue;
    }

    const propLine = translateMetadataPropertyLine(trimmed);
    if (propLine !== null) {
      outLines.push(propLine);
      continue;
    }

    // Ignore flavor text / reminder notes without counting them as mods
    if (isNonModDecorativeLine(trimmed)) {
      outLines.push(trimmed);
      continue;
    }

    // Try matching multi-line GGG Trade2 stats (2..4 consecutive same-kind mod lines) first
    if (statIndex && statIndex.enTextById.size > 0) {
      const firstTag = stripLocalizedModTag(trimmed);
      const groupKind = pendingAdvKind ?? firstTag.kind;
      const candidateLines: Array<{ body: string; cleanText: string; enTag: string }> = [
        {
          body: firstTag.body,
          cleanText: stripAndMeasureRollRanges(normalizeEuNumbersInLine(firstTag.body)).cleanText,
          enTag: firstTag.enTag,
        },
      ];
      for (let look = 1; look < 4 && i + look < rawLines.length; look++) {
        const nextTrim = rawLines[i + look].trim();
        if (
          !nextTrim ||
          /^-{5,}$/.test(nextTrim) ||
          (nextTrim.startsWith('{') && nextTrim.endsWith('}')) ||
          translateMetadataPropertyLine(nextTrim) !== null ||
          isNonModDecorativeLine(nextTrim)
        ) {
          break;
        }
        const nextTag = stripLocalizedModTag(nextTrim);
        if ((pendingAdvKind ?? nextTag.kind) !== groupKind) break;
        candidateLines.push({
          body: nextTag.body,
          cleanText: stripAndMeasureRollRanges(normalizeEuNumbersInLine(nextTag.body)).cleanText,
          enTag: nextTag.enTag,
        });
      }

      let matchedMulti = false;
      for (let span = candidateLines.length; span >= 2; span--) {
        const slice = candidateLines.slice(0, span);
        const joinedClean = slice.map((s) => s.cleanText).join('\n');
        const resolvedMulti = resolveStatEntryForText(
          joinedClean,
          groupKind,
          parsed.tradeCategory,
          statIndex
        );
        if (resolvedMulti.matched) {
          const enTemplate = statIndex.enTextById.get(resolvedMulti.matched.id);
          if (enTemplate) {
            const tmplLines = enTemplate.split('\n');
            if (tmplLines.length === span) {
              const tokens = extractRawNumericTokensForTemplate(
                slice.map((s) => s.body).join('\n')
              );
              const projected = projectTokensOntoEnglishTemplate(
                enTemplate,
                tokens,
                resolvedMulti.negated,
                resolvedMulti.polarityAxis
              );
              if (projected) {
                const projLines = projected.split('\n');
                if (projLines.length === span) {
                  for (let k = 0; k < span; k++) {
                    outLines.push(`${projLines[k]}${slice[k].enTag}`);
                  }
                  totalMods += span;
                  matchedMods += span;
                  i += span - 1;
                  matchedMulti = true;
                  break;
                }
              }
            }
          }
        }
      }
      if (matchedMulti) continue;
    }

    totalMods += 1;
    const { body, enTag, kind: tagKind } = stripLocalizedModTag(trimmed);
    const effectiveKind = pendingAdvKind ?? tagKind;
    const { cleanText } = stripAndMeasureRollRanges(normalizeEuNumbersInLine(body));

    let translatedMod: string | null = null;
    if (statIndex && statIndex.enTextById.size > 0) {
      const resolved = resolveStatEntryForText(cleanText, effectiveKind, parsed.tradeCategory, statIndex);
      if (resolved.matched) {
        const enTemplate = statIndex.enTextById.get(resolved.matched.id);
        if (enTemplate && !enTemplate.includes('\n')) {
          const tokens = extractRawNumericTokensForTemplate(body);
          const projected = projectTokensOntoEnglishTemplate(
            enTemplate,
            tokens,
            resolved.negated,
            resolved.polarityAxis
          );
          if (projected) {
            translatedMod = `${projected}${enTag}`;
          }
        }
      }
    }

    if (translatedMod) {
      matchedMods += 1;
      outLines.push(translatedMod);
    } else {
      outLines.push(`${normalizeEuNumbersInLine(body)}${enTag}`);
    }
  }

  const translatedText = outLines.join('\n');
  const numCheck = verifyTranslatedItemNumbers(parsed.raw, translatedText);
  const unmatchedMods = Math.max(0, totalMods - matchedMods);
  const syntheticBaseLossy =
    usedSyntheticBase &&
    !(parsed.tradeCategory && LOSSLESS_SYNTHETIC_BASE_CATEGORIES.has(parsed.tradeCategory));

  if (!numCheck.ok) {
    return {
      translatedText,
      matchedMods,
      unmatchedMods,
      totalMods,
      verified: false,
      usedSyntheticBase,
      syntheticBaseLossy,
      reason: `Numeric verification mismatch (missing: ${numCheck.missing.join(',') || 'none'}, extra: ${numCheck.extra.join(',') || 'none'})`,
    };
  }
  if (parsed.rarity === 'Unique') {
    return {
      translatedText,
      matchedMods,
      unmatchedMods,
      totalMods,
      verified: false,
      usedSyntheticBase: false,
      syntheticBaseLossy: false,
      reason: `Localized Unique "${parsed.name}" cannot be resolved directly by English PoB2 LuaJIT.`,
    };
  }
  if (syntheticBaseLossy) {
    return {
      translatedText,
      matchedMods,
      unmatchedMods,
      totalMods,
      verified: false,
      usedSyntheticBase,
      syntheticBaseLossy: true,
      reason: `Localized base "${parsed.baseType || parsed.itemClass}" cannot be mapped losslessly to a PoB2 armour/weapon base (using deterministic Q20 fallback).`,
    };
  }
  if (totalMods > 0 && matchedMods === 0) {
    return {
      translatedText,
      matchedMods,
      unmatchedMods,
      totalMods,
      verified: false,
      usedSyntheticBase,
      syntheticBaseLossy: false,
      reason: 'GGG multi-locale stat dictionary not loaded yet for EN translation.',
    };
  }
  const hasSufficientCoverage =
    totalMods === 0 ||
    matchedMods === totalMods ||
    (totalMods >= 3 && matchedMods / totalMods >= 0.75);
  if (!hasSufficientCoverage) {
    return {
      translatedText,
      matchedMods,
      unmatchedMods,
      totalMods,
      verified: false,
      usedSyntheticBase,
      syntheticBaseLossy: false,
      reason: `Incomplete EN mod translation (${matchedMods}/${totalMods} mods matched).`,
    };
  }

  return {
    translatedText,
    matchedMods,
    unmatchedMods,
    totalMods,
    verified: true,
    usedSyntheticBase,
    syntheticBaseLossy: false,
  };
}
