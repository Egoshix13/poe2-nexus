/**
 * PoE2 Nexus — Build Audit, Level-Aware Gear Rating, Upgrade Advisor,
 * Verified Multi-Locale Translation Guard, and PoB2 Comparison Types.
 *
 * Pure deterministic TypeScript (zero network/OS deps) shared across
 * Desktop, Worker, and MCP Server.
 */

import { normalizeEuNumbers, trade2CategoryToEnItemClass } from './text-utils.js';
import type { ParsedClipboardItem, Trade2ListingSummary } from './price-check.js';
import type { AlvaOverviewPayload } from './types.js';

export type Trade2Locale = 'en' | 'fr' | 'de' | 'es' | 'ru' | 'pt' | 'ko';

export interface Trade2LocaleConfig {
  code: Trade2Locale;
  label: string;
  host: string;
  statsUrl: string;
  regionalHostVerified: boolean;
}

/**
 * Official GGG Trade2 regional hosts verified live via HTTP 200 on `/api/trade2/data/stats`.
 * Note: `ko.pathofexile.com` and `poe.game.daum.net` do not resolve on global DNS, so `ko`
 * intentionally routes to `www.pathofexile.com` until a global endpoint is available.
 */
export const SUPPORTED_TRADE2_LOCALES: Record<Trade2Locale, Trade2LocaleConfig> = {
  en: {
    code: 'en',
    label: 'English',
    host: 'https://www.pathofexile.com',
    statsUrl: 'https://www.pathofexile.com/api/trade2/data/stats',
    regionalHostVerified: true,
  },
  fr: {
    code: 'fr',
    label: 'Français',
    host: 'https://fr.pathofexile.com',
    statsUrl: 'https://fr.pathofexile.com/api/trade2/data/stats',
    regionalHostVerified: true,
  },
  de: {
    code: 'de',
    label: 'Deutsch',
    host: 'https://de.pathofexile.com',
    statsUrl: 'https://de.pathofexile.com/api/trade2/data/stats',
    regionalHostVerified: true,
  },
  es: {
    code: 'es',
    label: 'Español',
    host: 'https://es.pathofexile.com',
    statsUrl: 'https://es.pathofexile.com/api/trade2/data/stats',
    regionalHostVerified: true,
  },
  ru: {
    code: 'ru',
    label: 'Русский',
    host: 'https://ru.pathofexile.com',
    statsUrl: 'https://ru.pathofexile.com/api/trade2/data/stats',
    regionalHostVerified: true,
  },
  pt: {
    code: 'pt',
    label: 'Português (BR)',
    host: 'https://br.pathofexile.com',
    statsUrl: 'https://br.pathofexile.com/api/trade2/data/stats',
    regionalHostVerified: true,
  },
  ko: {
    code: 'ko',
    label: '한국어 (EN host)',
    host: 'https://www.pathofexile.com',
    statsUrl: 'https://www.pathofexile.com/api/trade2/data/stats',
    regionalHostVerified: false,
  },
};

export function normalizeTrade2Locale(raw?: string | null): Trade2Locale {
  const lower = (raw || '').trim().toLowerCase();
  if (/^(?:fr(?:[-_]|$)|fran[çc]ais|french)/.test(lower)) return 'fr';
  if (/^(?:de(?:[-_]|$)|deutsch|german)/.test(lower)) return 'de';
  if (/^(?:es(?:[-_]|$)|espa[ñn]ol|spanish)/.test(lower)) return 'es';
  if (/^(?:ru(?:[-_]|$)|русский|russian)/.test(lower)) return 'ru';
  if (/^(?:pt(?:[-_]|$)|br(?:[-_]|$)|portugu[êe]s|portuguese)/.test(lower)) return 'pt';
  if (/^(?:ko(?:[-_]|$)|kr(?:[-_]|$)|한국어|korean)/.test(lower)) return 'ko';
  return 'en';
}

// ============================================================
// PoB2 Headless Stats & Comparison Types
// ============================================================

export interface Pob2StatSnapshot {
  FullDPS?: number;
  CombinedDPS?: number;
  TotalDPS?: number;
  AverageDamage?: number;
  TotalEHP?: number;
  Life?: number;
  EnergyShield?: number;
  Mana?: number;
  Spirit?: number;
  Armour?: number;
  Evasion?: number;
  FireResist?: number;
  ColdResist?: number;
  LightningResist?: number;
  ChaosResist?: number;
  MovementSpeedMod?: number;
  [key: string]: number | undefined;
}

export interface Pob2SlotComparison {
  slot: string;
  equipped?: string | null;
  stats: Pob2StatSnapshot;
  dpsDelta: number;
  dpsDeltaPct: number;
  ehpDelta: number;
  ehpDeltaPct: number;
  lifeDelta: number;
  esDelta: number;
  fireResDelta: number;
  coldResDelta: number;
  lightningResDelta: number;
  chaosResDelta: number;
  spiritDelta: number;
  verdict: 'upgrade' | 'sidegrade' | 'downgrade';
  score: number;
}

export interface Pob2ComparisonResult {
  ok: boolean;
  source: 'pob2_headless' | 'fallback_deterministic';
  reason?: string;
  buildName?: string;
  buildLevel?: number;
  weaponSet?: number;
  dpsStat: 'FullDPS' | 'CombinedDPS';
  itemName: string;
  unsupportedMods: string[];
  base?: Pob2StatSnapshot;
  slots: Pob2SlotComparison[];
}

export interface Pob2BuildSummary {
  fileName: string;
  path: string;
  name: string;
  className: string;
  ascendancy: string;
  level: number;
  mainSocketGroup: number;
  modifiedAt: string;
  sizeBytes: number;
  source?: 'local' | 'imported';
}

export interface Pob2EquippedItem {
  slot: string;
  id: string;
  rarity: string;
  name: string;
  baseType: string;
  rawText: string;
  itemLevel?: number;
  requiredLevel?: number;
  weaponSet?: number;
  mods: string[];
  implicits: string[];
}

export interface Pob2SkillGem {
  name: string;
  level?: number;
  quality?: number;
  enabled?: boolean;
  isSupport?: boolean;
}

export interface Pob2SkillGroup {
  label?: string;
  slot?: string;
  enabled?: boolean;
  mainActiveSkill?: number;
  activeSkill?: string;
  supportGems?: string[];
  gems?: Pob2SkillGem[];
}

export interface Pob2PassiveNodeEntry {
  id: string | number;
  weaponSet?: 0 | 1 | 2;
  weapon_set?: 0 | 1 | 2;
  level_interval?: [number, number] | number;
  additional_text?: string;
  note?: string;
}

export interface Pob2BuildDetail {
  path: string;
  name: string;
  className: string;
  ascendancy: string;
  level: number;
  mainSocketGroup: number;
  activeWeaponSet: number;
  stats: Pob2StatSnapshot;
  items: Pob2EquippedItem[];
  localChangesCount: number;
  passives?: Array<string | number | Pob2PassiveNodeEntry>;
  weaponSet1Passives?: Array<string | number>;
  weaponSet2Passives?: Array<string | number>;
  skills?: Array<string | Pob2SkillGroup>;
}

export interface LocalEquipChange {
  id: string;
  slot: string;
  itemName: string;
  replacedName?: string | null;
  rawItemText: string;
  weaponSet?: number;
  equippedAt: string;
}

// ============================================================
// Level-Aware Gear Ratings
// ============================================================

export type GearRatingTier = 'Excellent' | 'Good' | 'OK' | 'Weak' | 'Very weak';

export interface RatedModBreakdown {
  line: string;
  score: number; // 0..1
  measurable: boolean;
  category:
    | 'life_ehp'
    | 'resistance'
    | 'offense'
    | 'skill_level'
    | 'speed'
    | 'spirit'
    | 'attribute'
    | 'utility_unmeasured'
    | 'low_impact';
}

export interface SlotRating {
  slot: string;
  itemName: string;
  baseType: string;
  rarity: string;
  itemLevel?: number;
  characterLevel: number;
  targetGoodMods: number;
  effectiveGoodMods: number;
  unmeasuredCount: number;
  scorePct: number; // 0..100
  tier: GearRatingTier;
  tierFr: string;
  skipReason?: string;
  modBreakdown: RatedModBreakdown[];
  missingNotes: string[];
  trade2Category?: string;
}

const TIER_FR_MAP: Record<GearRatingTier, string> = {
  Excellent: 'Excellent',
  Good: 'Bon',
  OK: 'Correct',
  Weak: 'Faible',
  'Very weak': 'Très faible',
};

const RESIST_CAP = 75;
const RESIST_WEIGHTS = {
  fire: 0.3,
  cold: 0.3,
  lightning: 0.3,
  chaos: 0.15,
} as const;

const UNMEASURABLE_RE =
  /light radius|on kill|per enemy killed|reflects?\s+\d|reduced attribute requirements|stun threshold|charm charges|flask charges|gain\s+\d+(?:\.\d+)?\s+life per|gain\s+\d+(?:\.\d+)?\s+mana per/i;
const RARITY_FIND_RE = /item rarity|rarity of items found/i;
const MAX_RES_RE = /to maximum (?:fire|cold|lightning|chaos|all elemental) resistance/i;
const EXTRA_PROJ_RE = /(?:fire|fires)\s+(?:an\s+|\d+\s+)?additional (?:arrow|projectile)/i;
const GAIN_EXTRA_RE = /\bgain\s+\d+%?\s+of [^.\n]{0,48}as extra (?:fire|cold|lightning|chaos|physical)/i;
const LOCAL_CRIT_RE = /^\+?\d+(?:\.\d+)?%\s+to critical hit chance$/i;

const CORE_DEF_RE = /maximum life|maximum energy shield|armour|evasion rating|maximum mana/i;
const CORE_RES_RE =
  /(?:fire|cold|lightning|chaos|all elemental)\s+resistance|resistances/i;
const CORE_SKILL_RE = /level of all [^.\n]{0,40}skills|level of socketed/i;
const CORE_SPEED_RE = /attack speed|cast speed|movement speed/i;
const CORE_SPIRIT_RE = /to spirit|increased spirit/i;
const CORE_ATTR_RE = /to (?:strength|dexterity|intelligence|all attributes)/i;
const CORE_OFF_RE =
  /physical damage|fire damage|cold damage|lightning damage|chaos damage|spell damage|elemental damage|critical hit chance|critical damage bonus|attack damage|projectile|accuracy rating/i;

/** Progressive mod count target: 4 good mods up to lv 40, rising linearly to 6 at lv 80+. */
export function targetGoodModsForLevel(characterLevel: number, isFlaskOrCharm = false): number {
  if (isFlaskOrCharm) return 2;
  const lv = Number.isFinite(characterLevel) ? Math.max(1, Math.min(100, characterLevel)) : 80;
  if (lv <= 40) return 4;
  if (lv >= 80) return 6;
  return Number((4 + ((lv - 40) / 40) * 2).toFixed(2));
}

function classifyGearTier(ratio: number): GearRatingTier {
  const r = Number.isFinite(ratio) ? ratio : 0;
  if (r >= 0.7) return 'Excellent';
  if (r >= 0.5) return 'Good';
  if (r >= 0.33) return 'OK';
  if (r >= 0.17) return 'Weak';
  return 'Very weak';
}

function scoreSingleModLine(line: string, characterLevel: number): RatedModBreakdown {
  const clean = line.replace(/^\{[^}]+\}\s*/, '').trim();
  const scale = characterLevel <= 40 ? 0.65 : characterLevel <= 65 ? 0.85 : 1.0;

  if (UNMEASURABLE_RE.test(clean)) {
    return {
      line: clean,
      score: 0.25,
      measurable: false,
      category: 'utility_unmeasured',
    };
  }
  if (RARITY_FIND_RE.test(clean)) {
    const rMatch = /(\d+(?:\.\d+)?)/.exec(clean);
    const rVal = rMatch ? Number(rMatch[1]) : 15;
    const q = Math.min(1, Math.max(0.45, rVal / (30 * scale)));
    return { line: clean, score: q, measurable: true, category: 'utility_unmeasured' };
  }

  // Avoid Math.max(...spread) call-stack overflow and respect sign / reduced polarity
  const numMatches = [...clean.matchAll(/[-+]?\d+(?:\.\d+)?/g)];
  let lead = 0;
  let hasNegative = false;
  if (numMatches.length >= 2 && /\b(?:adds|to)\b/i.test(clean) && /damage/i.test(clean)) {
    const a = Number(numMatches[0][0]);
    const b = Number(numMatches[1][0]);
    if (Number.isFinite(a) && Number.isFinite(b)) lead = (Math.abs(a) + Math.abs(b)) / 2;
  } else if (numMatches.length > 0) {
    const first = Number(numMatches[0][0]);
    if (Number.isFinite(first)) {
      if (first < 0) hasNegative = true;
      lead = Math.abs(first);
    }
  }
  const isDownside = hasNegative || /\b(?:reduced|less)\b/i.test(clean);
  const isBeneficialReduction =
    /attribute requirements|mana cost|skill cost|reservation|cooldown|duration|movement speed penalty|reload time|damage taken|critical(?: hit| strike)? damage taken|extra damage from critical|recharge|ailment|ignite|shock|chill|freeze|bleed|poison/i.test(
      clean
    );
  if (isDownside && !isBeneficialReduction) {
    return { line: clean, score: 0.05, measurable: true, category: 'low_impact' };
  }

  if (CORE_SKILL_RE.test(clean)) {
    return { line: clean, score: lead >= 2 ? 1.0 : 0.85, measurable: true, category: 'skill_level' };
  }
  if (EXTRA_PROJ_RE.test(clean)) {
    return { line: clean, score: 0.95, measurable: true, category: 'offense' };
  }
  if (GAIN_EXTRA_RE.test(clean)) {
    const q = Math.min(1, Math.max(0.55, lead / (25 * scale)));
    return { line: clean, score: q, measurable: true, category: 'offense' };
  }
  if (LOCAL_CRIT_RE.test(clean)) {
    const q = Math.min(1, Math.max(0.5, lead / (4.5 * scale)));
    return { line: clean, score: q, measurable: true, category: 'offense' };
  }
  if (MAX_RES_RE.test(clean)) {
    const q = Math.min(1, Math.max(0.65, lead / (2 * scale)));
    return { line: clean, score: q, measurable: true, category: 'resistance' };
  }
  if (isDownside && isBeneficialReduction) {
    const q = Math.min(0.9, Math.max(0.5, lead / (20 * scale)));
    return { line: clean, score: q, measurable: true, category: 'speed' };
  }
  if (CORE_SPEED_RE.test(clean)) {
    const q = Math.min(1, Math.max(0.45, lead / (25 * scale)));
    return { line: clean, score: q, measurable: true, category: 'speed' };
  }
  if (CORE_RES_RE.test(clean)) {
    const isAll = /all elemental/i.test(clean);
    const target = isAll ? 14 * scale : 35 * scale;
    const q = Math.min(1, Math.max(0.35, lead / target));
    return { line: clean, score: q, measurable: true, category: 'resistance' };
  }
  if (CORE_SPIRIT_RE.test(clean)) {
    const q = Math.min(1, Math.max(0.5, lead / (45 * scale)));
    return { line: clean, score: q, measurable: true, category: 'spirit' };
  }
  if (CORE_DEF_RE.test(clean)) {
    let target = 90 * scale;
    if (/energy shield/i.test(clean)) target = 70 * scale;
    if (/armour|evasion/i.test(clean)) target = /%/i.test(clean) ? 75 * scale : 150 * scale;
    if (/maximum mana/i.test(clean)) target = 80 * scale;
    const q = Math.min(1, Math.max(0.3, lead / target));
    return { line: clean, score: q, measurable: true, category: 'life_ehp' };
  }
  if (CORE_OFF_RE.test(clean)) {
    const target = /%/i.test(clean) ? 65 * scale : 32 * scale;
    const q = Math.min(1, Math.max(0.35, lead / target));
    return { line: clean, score: q, measurable: true, category: 'offense' };
  }
  if (CORE_ATTR_RE.test(clean)) {
    const q = Math.min(1, Math.max(0.35, lead / (28 * scale)));
    return { line: clean, score: q, measurable: true, category: 'attribute' };
  }

  return { line: clean, score: 0.4, measurable: true, category: 'low_impact' };
}

function inferTrade2CategoryForSlot(slot: string, baseType = ''): string | undefined {
  const s = slot.toLowerCase();
  const b = baseType.toLowerCase();
  if (s.includes('helmet') || s === 'helm') return 'armour.helmet';
  if (s.includes('body') || s === 'chest') return 'armour.chest';
  if (s.includes('glove')) return 'armour.gloves';
  if (s.includes('boot')) return 'armour.boots';
  if (s.includes('belt')) return 'accessory.belt';
  if (s.includes('amulet')) return 'accessory.amulet';
  if (s.includes('ring')) return 'accessory.ring';
  if (s.includes('shield') || s.includes('buckler') || s.includes('targe')) return 'armour.shield';
  if (s.includes('focus')) return 'armour.focus';
  if (s.includes('quiver')) return 'armour.quiver';
  if (s.includes('jewel')) return 'jewel';
  if (s.includes('charm')) return 'flask.charm';
  if (s.includes('flask')) {
    if (b.includes('mana')) return 'flask.mana';
    if (b.includes('life')) return 'flask.life';
    return 'flask';
  }
  if (s.includes('weapon') || s.includes('offhand')) {
    if (b.includes('bow') && !b.includes('crossbow')) return 'weapon.bow';
    if (b.includes('crossbow')) return 'weapon.crossbow';
    if (b.includes('quarterstaff') || b.includes('warstaff')) return 'weapon.warstaff';
    if (b.includes('staff') || b.includes('stave')) return 'weapon.staff';
    if (b.includes('wand')) return 'weapon.wand';
    if (b.includes('sceptre')) return 'weapon.sceptre';
    if (b.includes('spear')) return 'weapon.spear';
    if (b.includes('dagger')) return 'weapon.dagger';
    if (b.includes('claw')) return 'weapon.claw';
    if (b.includes('flail')) return 'weapon.flail';
    if (b.includes('talisman')) return 'weapon.talisman';
    if (b.includes('trap')) return 'weapon.trap';
    if (b.includes('sword')) return b.includes('two') || b.includes('great') ? 'weapon.twosword' : 'weapon.onesword';
    if (b.includes('axe')) return b.includes('two') || b.includes('great') ? 'weapon.twoaxe' : 'weapon.oneaxe';
    if (b.includes('mace') || b.includes('maul') || b.includes('greatclub')) {
      return b.includes('maul') || b.includes('greatclub') || b.includes('two hand') ? 'weapon.twomace' : 'weapon.onemace';
    }
    if (b.includes('shield') || b.includes('buckler') || b.includes('targe')) return 'armour.shield';
    if (b.includes('focus')) return 'armour.focus';
    if (b.includes('quiver')) return 'armour.quiver';
    return 'weapon';
  }
  return undefined;
}

export function rateEquippedItem(item: Pob2EquippedItem, characterLevel: number): SlotRating {
  const slotLower = item.slot.toLowerCase();
  const isFlaskOrCharm = slotLower.includes('flask') || slotLower.includes('charm');
  const isJewel = slotLower.includes('jewel');
  const lv = Number.isFinite(characterLevel) ? Math.max(1, Math.min(100, characterLevel)) : 80;
  const target = isJewel ? Math.min(4, targetGoodModsForLevel(lv, false)) : targetGoodModsForLevel(lv, isFlaskOrCharm);

  if (isFlaskOrCharm) {
    return {
      slot: item.slot,
      itemName: item.name,
      baseType: item.baseType,
      rarity: item.rarity,
      itemLevel: item.itemLevel,
      characterLevel: lv,
      targetGoodMods: target,
      effectiveGoodMods: item.mods.length,
      unmeasuredCount: 0,
      scorePct: item.mods.length >= 2 ? 75 : item.mods.length === 1 ? 50 : 25,
      tier: item.mods.length >= 2 ? 'Excellent' : item.mods.length === 1 ? 'Good' : 'Weak',
      tierFr: item.mods.length >= 2 ? 'Excellent' : item.mods.length === 1 ? 'Bon' : 'Faible',
      skipReason: 'Flasks & charms are situational (up to 2 magic mods).',
      modBreakdown: [],
      missingNotes: [],
      trade2Category: inferTrade2CategoryForSlot(item.slot, item.baseType),
    };
  }

  // Unique items are scored gently when their defining effect isn't reflected by raw roll count
  const isUnique = item.rarity.toUpperCase() === 'UNIQUE';
  const breakdown = item.mods
    .filter((m) => m.trim().length > 0)
    .map((m) => scoreSingleModLine(m, lv));
  const unmeasuredCount = breakdown.filter((b) => !b.measurable).length;
  const sumScore = breakdown.reduce((acc, b) => acc + b.score, 0);
  const rawRatio = target > 0 ? Math.min(1, sumScore / target) : 0;
  const adjustedRatio = isUnique && breakdown.length > 0 ? Math.max(0.55, rawRatio) : rawRatio;
  const scorePct = Math.round(adjustedRatio * 100);
  const tier = classifyGearTier(adjustedRatio);

  const missingNotes: string[] = [];
  if (breakdown.length < Math.ceil(target)) {
    missingNotes.push(`${breakdown.length}/${Math.ceil(target)} mods for Lv ${lv}`);
  }
  if (!isUnique && !slotLower.includes('weapon') && !breakdown.some((b) => b.category === 'life_ehp')) {
    missingNotes.push('No Life / ES / Defence roll');
  }
  if (slotLower.includes('boot') && !breakdown.some((b) => /movement speed/i.test(b.line))) {
    missingNotes.push('Missing Movement Speed');
  }
  if (unmeasuredCount > 0) {
    missingNotes.push(`${unmeasuredCount} unmeasured mod(s) weighted at 0.25`);
  }

  return {
    slot: item.slot,
    itemName: item.name,
    baseType: item.baseType,
    rarity: item.rarity,
    itemLevel: item.itemLevel,
    characterLevel: lv,
    targetGoodMods: target,
    effectiveGoodMods: Number(sumScore.toFixed(2)),
    unmeasuredCount,
    scorePct,
    tier,
    tierFr: TIER_FR_MAP[tier],
    modBreakdown: breakdown,
    missingNotes,
    trade2Category: inferTrade2CategoryForSlot(item.slot, item.baseType),
  };
}

export function rateBuildGear(items: readonly Pob2EquippedItem[], characterLevel: number): SlotRating[] {
  return items
    .map((item) => rateEquippedItem(item, characterLevel))
    .sort((a, b) => {
      const aSkip = a.skipReason ? 1 : 0;
      const bSkip = b.skipReason ? 1 : 0;
      if (aSkip !== bSkip) return aSkip - bSkip;
      return a.scorePct - b.scorePct;
    });
}

// ============================================================
// "Buy Now vs Wait" Upgrade Advisor (+5 Level Breakpoints)
// ============================================================

const MOD_LEVEL_BREAKPOINTS = [1, 16, 26, 36, 46, 54, 65, 72, 78, 82] as const;

export interface UpgradeAdvice {
  slot: string;
  currentRating: SlotRating;
  verdict: 'buy_now' | 'wait';
  waitLevels: number;
  nextBreakpointLevel: number;
  estimatedScoreGain: number;
  budgetDivine: number;
  budgetExalted: number | null;
  budgetChaos: number | null;
  priorityStats: string[];
  reasonEn: string;
  reasonFr: string;
  tradeQuery: Record<string, unknown>;
  /** Signed-out API-safe query (`count` group, no `weight` group) for direct Trade2 API searches. */
  apiQuery?: Record<string, unknown>;
  tradeSearchUrl: string;
  usedWeightedSum?: boolean;
  usedLiveWeights?: boolean;
  weightedStats?: RankedBuildStatWeight[];
}

// ============================================================
// PoB2 Marginal Stat Weights -> GGG Trade2 Weighted Sum Engine
// ============================================================

export type Pob2WeightFocus = 'balanced' | 'dps' | 'ehp';

export interface Pob2StatProbeDelta {
  /** % DPS change per 1 unit of this stat (e.g. +0.04% per +1 Life) */
  dpsPct: number;
  /** % EHP change per 1 unit of this stat */
  ehpPct: number;
  /** Sample probe amount used by LuaJIT (e.g. 100 for Life, 1 for +Skills) */
  unit: number;
}

export interface Pob2BuildStatWeights {
  source: 'pob2_headless' | 'heuristic_fallback';
  dpsStat?: 'FullDPS' | 'CombinedDPS';
  baseDps?: number;
  baseEhp?: number;
  probeSlot?: string;
  probes: Record<string, Pob2StatProbeDelta>;
}

export interface RankedBuildStatWeight {
  key: string;
  tradeStatId: string;
  labelEn: string;
  labelFr: string;
  unit: number;
  dpsPctPerUnit: number;
  ehpPctPerUnit: number;
  dpsPctPerSample: number;
  ehpPctPerSample: number;
  weightPerUnit: number;
  impactScore: number;
}

export interface WeightedSlotUpgradeQueryResult {
  slot: string;
  focus: Pob2WeightFocus;
  usedLiveWeights: boolean;
  minScore: number;
  budgetDivine: number;
  topWeights: RankedBuildStatWeight[];
  /** Weighted Sum query. Only works on the trade website while signed in: see `apiQuery`. */
  tradeQuery: Record<string, unknown>;
  tradeSearchUrl: string;
  /**
   * Same search for signed-out API calls. Trade2 rejects any `weight` group from them with HTTP 400
   * "Query is too complex", even with a single stat, but accepts a `count` group sorted by one stat.
   */
  apiQuery: Record<string, unknown>;
}

type SlotBucket =
  | 'helmet'
  | 'body'
  | 'gloves'
  | 'boots'
  | 'belt'
  | 'amulet'
  | 'ring'
  | 'quiver'
  | 'focus'
  | 'shield'
  | 'weapon';

interface WeightedStatDef {
  key: string;
  /** Live-verified GGG PoE2 Trade2 stat ID (`/api/trade2/data/stats`) */
  tradeStatId: string;
  labelEn: string;
  labelFr: string;
  unit: number;
  affixKind: 'prefix' | 'suffix' | 'either';
  slots: readonly SlotBucket[];
}

const ALL_ARMOUR_JEWELRY: readonly SlotBucket[] = [
  'helmet',
  'body',
  'gloves',
  'boots',
  'belt',
  'amulet',
  'ring',
  'shield',
  'focus',
];

const ALL_GEAR: readonly SlotBucket[] = [
  'helmet',
  'body',
  'gloves',
  'boots',
  'belt',
  'amulet',
  'ring',
  'quiver',
  'focus',
  'shield',
  'weapon',
];

const POE2_WEIGHTED_STAT_DEFS: readonly WeightedStatDef[] = [
  {
    key: 'life',
    tradeStatId: 'pseudo.pseudo_total_life',
    labelEn: 'Max Life',
    labelFr: 'Vie max',
    unit: 100,
    affixKind: 'prefix',
    slots: [...ALL_ARMOUR_JEWELRY, 'quiver'],
  },
  {
    key: 'energyShield',
    tradeStatId: 'pseudo.pseudo_total_energy_shield',
    labelEn: 'Energy Shield',
    labelFr: 'Bouclier d’énergie',
    unit: 100,
    affixKind: 'prefix',
    slots: ['helmet', 'body', 'gloves', 'boots', 'amulet', 'focus', 'shield'],
  },
  {
    key: 'mana',
    tradeStatId: 'pseudo.pseudo_total_mana',
    labelEn: 'Max Mana',
    labelFr: 'Mana max',
    unit: 100,
    affixKind: 'prefix',
    slots: ['helmet', 'gloves', 'boots', 'belt', 'amulet', 'ring', 'focus', 'weapon'],
  },
  {
    key: 'spirit',
    tradeStatId: 'explicit.stat_3981240776',
    labelEn: 'Spirit',
    labelFr: 'Esprit',
    unit: 30,
    affixKind: 'prefix',
    slots: ['body', 'amulet', 'weapon'],
  },
  {
    key: 'fireRes',
    tradeStatId: 'pseudo.pseudo_total_fire_resistance',
    labelEn: 'Fire Res',
    labelFr: 'Rés. Feu',
    unit: 30,
    affixKind: 'suffix',
    slots: ALL_ARMOUR_JEWELRY,
  },
  {
    key: 'coldRes',
    tradeStatId: 'pseudo.pseudo_total_cold_resistance',
    labelEn: 'Cold Res',
    labelFr: 'Rés. Froid',
    unit: 30,
    affixKind: 'suffix',
    slots: ALL_ARMOUR_JEWELRY,
  },
  {
    key: 'lightningRes',
    tradeStatId: 'pseudo.pseudo_total_lightning_resistance',
    labelEn: 'Lightning Res',
    labelFr: 'Rés. Foudre',
    unit: 30,
    affixKind: 'suffix',
    slots: ALL_ARMOUR_JEWELRY,
  },
  {
    key: 'chaosRes',
    tradeStatId: 'pseudo.pseudo_total_chaos_resistance',
    labelEn: 'Chaos Res',
    labelFr: 'Rés. Chaos',
    unit: 20,
    affixKind: 'suffix',
    slots: ALL_ARMOUR_JEWELRY,
  },
  {
    key: 'str',
    tradeStatId: 'pseudo.pseudo_total_strength',
    labelEn: 'Strength',
    labelFr: 'Force',
    unit: 30,
    affixKind: 'suffix',
    slots: ALL_GEAR,
  },
  {
    key: 'dex',
    tradeStatId: 'pseudo.pseudo_total_dexterity',
    labelEn: 'Dexterity',
    labelFr: 'Dextérité',
    unit: 30,
    affixKind: 'suffix',
    slots: ALL_GEAR,
  },
  {
    key: 'int',
    tradeStatId: 'pseudo.pseudo_total_intelligence',
    labelEn: 'Intelligence',
    labelFr: 'Intelligence',
    unit: 30,
    affixKind: 'suffix',
    slots: ALL_GEAR,
  },
  {
    key: 'moveSpeed',
    tradeStatId: 'pseudo.pseudo_increased_movement_speed',
    labelEn: 'Movement Speed',
    labelFr: 'Vitesse de déplacement',
    unit: 15,
    affixKind: 'prefix',
    slots: ['boots'],
  },
  {
    key: 'attackSpeed',
    tradeStatId: 'explicit.stat_681332047',
    labelEn: 'Attack Speed',
    labelFr: 'Vitesse d’attaque',
    unit: 15,
    affixKind: 'suffix',
    slots: ['gloves', 'quiver', 'weapon'],
  },
  {
    key: 'castSpeed',
    tradeStatId: 'explicit.stat_2891184298',
    labelEn: 'Cast Speed',
    labelFr: 'Vitesse d’incantation',
    unit: 15,
    affixKind: 'suffix',
    slots: ['ring', 'amulet', 'focus', 'weapon'],
  },
  {
    key: 'critChance',
    tradeStatId: 'explicit.stat_587431675',
    labelEn: 'Crit Chance',
    labelFr: 'Chances de crit.',
    unit: 30,
    affixKind: 'suffix',
    slots: ['helmet', 'amulet', 'focus', 'quiver', 'weapon'],
  },
  {
    key: 'critDamage',
    tradeStatId: 'explicit.stat_3556824919',
    labelEn: 'Crit Damage',
    labelFr: 'Dégâts crit.',
    unit: 30,
    affixKind: 'suffix',
    slots: ['gloves', 'amulet', 'focus', 'quiver', 'weapon'],
  },
  {
    key: 'spellDamage',
    tradeStatId: 'explicit.stat_2974417149',
    labelEn: 'Spell Damage',
    labelFr: 'Dégâts des sorts',
    unit: 50,
    affixKind: 'prefix',
    slots: ['amulet', 'focus', 'weapon'],
  },
  {
    key: 'physAttack',
    tradeStatId: 'explicit.stat_3032590688',
    labelEn: 'Flat Phys (Attacks)',
    labelFr: 'Dégâts phys. (Attaques)',
    unit: 20,
    affixKind: 'prefix',
    slots: ['ring', 'gloves', 'quiver'],
  },
  {
    key: 'fireAttack',
    tradeStatId: 'explicit.stat_1573130764',
    labelEn: 'Flat Fire (Attacks)',
    labelFr: 'Dégâts Feu (Attaques)',
    unit: 20,
    affixKind: 'prefix',
    slots: ['ring', 'gloves', 'quiver'],
  },
  {
    key: 'coldAttack',
    tradeStatId: 'explicit.stat_4067062424',
    labelEn: 'Flat Cold (Attacks)',
    labelFr: 'Dégâts Froid (Attaques)',
    unit: 20,
    affixKind: 'prefix',
    slots: ['ring', 'gloves', 'quiver'],
  },
  {
    key: 'lightningAttack',
    tradeStatId: 'explicit.stat_1754445556',
    labelEn: 'Flat Lightning (Attacks)',
    labelFr: 'Dégâts Foudre (Attaques)',
    unit: 20,
    affixKind: 'prefix',
    slots: ['ring', 'gloves', 'quiver'],
  },
  {
    key: 'spellSkills',
    tradeStatId: 'explicit.stat_124131830',
    labelEn: '+Spell Skills',
    labelFr: '+Niv. Sorts',
    unit: 1,
    affixKind: 'prefix',
    slots: ['amulet', 'focus', 'weapon'],
  },
  {
    key: 'projSkills',
    tradeStatId: 'explicit.stat_1202301673',
    labelEn: '+Projectile Skills',
    labelFr: '+Niv. Projectiles',
    unit: 1,
    affixKind: 'prefix',
    slots: ['amulet', 'quiver', 'weapon'],
  },
  {
    key: 'meleeSkills',
    tradeStatId: 'explicit.stat_9187492',
    labelEn: '+Melee Skills',
    labelFr: '+Niv. Mêlée',
    unit: 1,
    affixKind: 'prefix',
    slots: ['gloves', 'amulet', 'weapon'],
  },
  {
    key: 'minionSkills',
    tradeStatId: 'explicit.stat_2162097452',
    labelEn: '+Minion Skills',
    labelFr: '+Niv. Créatures',
    unit: 1,
    affixKind: 'prefix',
    slots: ['helmet', 'amulet', 'weapon'],
  },
];

function classifySlotBucket(slotName: string, baseType = ''): SlotBucket | null {
  const slotLower = slotName.toLowerCase();
  const baseLower = baseType.toLowerCase();

  // Check explicit PoB2 slot names first so bases like "Crowned Staff" or "Hooded Vest" never misclassify as Helmet
  if (slotLower) {
    if (slotLower.includes('helmet') || slotLower.includes('helm')) return 'helmet';
    if (slotLower.includes('body') || slotLower.includes('chest')) return 'body';
    if (slotLower.includes('glove')) return 'gloves';
    if (slotLower.includes('boot')) return 'boots';
    if (slotLower.includes('belt')) return 'belt';
    if (slotLower.includes('amulet')) return 'amulet';
    if (slotLower.includes('ring')) return 'ring';
    if (slotLower.includes('quiver')) return 'quiver';
    if (slotLower.includes('focus')) return 'focus';
    if (slotLower.includes('shield') || slotLower.includes('targe') || slotLower.includes('buckler')) {
      return 'shield';
    }
    if (slotLower.includes('weapon 2') || slotLower.includes('offhand')) {
      if (baseLower.includes('quiver')) return 'quiver';
      if (baseLower.includes('focus')) return 'focus';
      if (baseLower.includes('shield') || baseLower.includes('targe') || baseLower.includes('buckler')) {
        return 'shield';
      }
      return 'weapon';
    }
    if (slotLower.includes('weapon')) return 'weapon';
  }

  // Fallback when slotName is absent or unrecognized: infer from baseType
  if (baseLower.includes('quiver')) return 'quiver';
  if (baseLower.includes('focus')) return 'focus';
  if (baseLower.includes('shield') || baseLower.includes('targe') || baseLower.includes('buckler')) {
    return 'shield';
  }
  if (
    baseLower.includes('bow') ||
    baseLower.includes('wand') ||
    baseLower.includes('staff') ||
    baseLower.includes('sceptre') ||
    baseLower.includes('crossbow') ||
    baseLower.includes('mace') ||
    baseLower.includes('spear') ||
    baseLower.includes('quarterstaff') ||
    baseLower.includes('sword') ||
    baseLower.includes('axe') ||
    baseLower.includes('dagger') ||
    baseLower.includes('claw') ||
    baseLower.includes('flail') ||
    baseLower.includes('talisman') ||
    baseLower.includes('trap') ||
    baseLower.includes('maul') ||
    baseLower.includes('greatclub')
  ) {
    return 'weapon';
  }
  if (
    baseLower.includes('body') ||
    baseLower.includes('chest') ||
    baseLower.includes('vest') ||
    baseLower.includes('robe') ||
    baseLower.includes('armour') ||
    baseLower.includes('armor') ||
    baseLower.includes('jacket') ||
    baseLower.includes('coat') ||
    baseLower.includes('cuirass') ||
    baseLower.includes('brigandine') ||
    baseLower.includes('garb') ||
    baseLower.includes('raiment') ||
    baseLower.includes('mantle')
  ) {
    return 'body';
  }
  if (
    baseLower.includes('helmet') ||
    baseLower.includes('helm') ||
    baseLower.includes('circlet') ||
    baseLower.includes('hood') ||
    baseLower.includes('crown')
  ) {
    return 'helmet';
  }
  if (baseLower.includes('glove') || baseLower.includes('gauntlet') || baseLower.includes('mitt')) {
    return 'gloves';
  }
  if (baseLower.includes('boot') || baseLower.includes('greave') || baseLower.includes('sandal')) {
    return 'boots';
  }
  if (baseLower.includes('belt') || baseLower.includes('sash')) return 'belt';
  if (baseLower.includes('amulet')) return 'amulet';
  if (baseLower.includes('ring')) return 'ring';
  return null;
}

export function mapTradeCategoryToSlot(tradeCategory?: string): { slot: string; bucket: SlotBucket } | null {
  const c = (tradeCategory || '').toLowerCase();
  if (!c) return null;
  if (c.includes('helmet')) return { slot: 'Helmet', bucket: 'helmet' };
  if (c.includes('chest')) return { slot: 'Body Armour', bucket: 'body' };
  if (c.includes('gloves')) return { slot: 'Gloves', bucket: 'gloves' };
  if (c.includes('boots')) return { slot: 'Boots', bucket: 'boots' };
  if (c.includes('belt')) return { slot: 'Belt', bucket: 'belt' };
  if (c.includes('amulet')) return { slot: 'Amulet', bucket: 'amulet' };
  if (c.includes('ring')) return { slot: 'Ring 1', bucket: 'ring' };
  if (c.includes('quiver')) return { slot: 'Weapon 2', bucket: 'quiver' };
  if (c.includes('focus')) return { slot: 'Weapon 2', bucket: 'focus' };
  if (c.includes('shield') || c.includes('buckler') || c.includes('targe')) {
    return { slot: 'Weapon 2', bucket: 'shield' };
  }
  if (c.startsWith('weapon')) return { slot: 'Weapon 1', bucket: 'weapon' };
  return null;
}

/**
 * Derives realistic fallback build weights from PoB2 XML stats and equipped items
 * when a live headless PoB2 audit hasn't been executed yet.
 */
export function deriveHeuristicBuildWeights(
  stats: Pob2StatSnapshot,
  equippedItems?: readonly Pob2EquippedItem[]
): Pob2BuildStatWeights {
  const num = (k: string, fb = 0) => {
    const v = stats[k];
    return typeof v === 'number' && Number.isFinite(v) ? v : fb;
  };
  const life = num('Life', 1800);
  const es = num('EnergyShield', 0);
  const mana = num('Mana', 400);
  const isCi = life <= 10 && es > 100;
  const isEsHeavy = isCi || es > life * 0.7;

  const fireGap = Math.max(0, RESIST_CAP - num('FireResist', 75));
  const coldGap = Math.max(0, RESIST_CAP - num('ColdResist', 75));
  const lightGap = Math.max(0, RESIST_CAP - num('LightningResist', 75));
  const chaosGap = Math.max(0, 50 - num('ChaosResist', 0));

  const weaponText = (equippedItems || [])
    .filter((i) => i.slot.toLowerCase().includes('weapon') || i.slot.toLowerCase().includes('amulet'))
    .map((i) => `${i.baseType} ${i.mods.join(' ')}`)
    .join(' ')
    .toLowerCase();
  const looksSpell = /\b(wand|staff|focus|spell damage|cast speed|all spell skills)\b/.test(weaponText);
  const looksMinion = /\b(sceptre|minion|rattling)\b/.test(weaponText);
  const looksProj = /\b(bow|crossbow|quiver|projectile)\b/.test(weaponText);
  const looksMelee =
    !looksSpell &&
    !looksProj &&
    /\b(mace|quarterstaff|axe|sword|greatsword|claymore|flamberge|blade|rapier|spear|flail|claw|dagger|melee)\b/.test(
      weaponText
    );

  const probes: Record<string, Pob2StatProbeDelta> = {
    // Realistic marginal EHP% per 1 flat point (~5.0% EHP per +100 Life at 1800 Life; ~4.8% per +100 ES at 2000 ES)
    life: { dpsPct: 0, ehpPct: isCi ? 0 : Number((90 / Math.max(1000, life)).toFixed(4)), unit: 100 },
    energyShield: {
      dpsPct: 0,
      ehpPct: isEsHeavy ? Number((95 / Math.max(800, es)).toFixed(4)) : 0.012,
      unit: 100,
    },
    mana: { dpsPct: mana > 1500 ? 0.015 : 0, ehpPct: mana > 1500 ? 0.015 : 0.004, unit: 100 },
    spirit: { dpsPct: looksMinion ? 0.14 : 0.05, ehpPct: 0.02, unit: 30 },
    fireRes: { dpsPct: 0, ehpPct: fireGap > 0 ? 0.28 : 0.025, unit: 30 },
    coldRes: { dpsPct: 0, ehpPct: coldGap > 0 ? 0.28 : 0.025, unit: 30 },
    lightningRes: { dpsPct: 0, ehpPct: lightGap > 0 ? 0.28 : 0.025, unit: 30 },
    chaosRes: { dpsPct: 0, ehpPct: chaosGap > 0 ? 0.16 : 0.02, unit: 20 },
    moveSpeed: { dpsPct: 0.12, ehpPct: 0.18, unit: 15 },
    str: { dpsPct: 0, ehpPct: isCi ? 0 : 0.015, unit: 30 },
    dex: { dpsPct: looksProj ? 0.02 : 0, ehpPct: 0.008, unit: 30 },
    int: { dpsPct: looksSpell ? 0.02 : 0, ehpPct: isEsHeavy ? 0.018 : 0.005, unit: 30 },
    castSpeed: { dpsPct: looksSpell ? 0.42 : 0, ehpPct: 0, unit: 15 },
    spellDamage: { dpsPct: looksSpell ? 0.14 : 0, ehpPct: 0, unit: 50 },
    spellSkills: { dpsPct: looksSpell ? 9.5 : 0, ehpPct: 0, unit: 1 },
    attackSpeed: { dpsPct: !looksSpell ? 0.45 : 0, ehpPct: 0, unit: 15 },
    physAttack: { dpsPct: !looksSpell ? 0.16 : 0, ehpPct: 0, unit: 20 },
    lightningAttack: { dpsPct: looksProj ? 0.14 : !looksSpell ? 0.09 : 0, ehpPct: 0, unit: 20 },
    coldAttack: { dpsPct: !looksSpell ? 0.09 : 0, ehpPct: 0, unit: 20 },
    fireAttack: { dpsPct: !looksSpell ? 0.09 : 0, ehpPct: 0, unit: 20 },
    critChance: { dpsPct: 0.12, ehpPct: 0, unit: 30 },
    critDamage: { dpsPct: 0.14, ehpPct: 0, unit: 30 },
    projSkills: { dpsPct: looksProj ? 8.5 : 0, ehpPct: 0, unit: 1 },
    meleeSkills: { dpsPct: looksMelee ? 8.5 : 0, ehpPct: 0, unit: 1 },
    minionSkills: { dpsPct: looksMinion ? 11.0 : 0, ehpPct: 0, unit: 1 },
  };

  return {
    source: 'heuristic_fallback',
    dpsStat: num('FullDPS') > 0 ? 'FullDPS' : 'CombinedDPS',
    baseDps: num('FullDPS') || num('CombinedDPS') || 0,
    baseEhp: num('TotalEHP') || 0,
    probes,
  };
}

/**
 * Resolves effective stat weights for a build:
 * - Uses live PoB2 headless weights when available.
 * - If PoB2 reported `baseDps === 0` (e.g. an aura/banner socket group was selected or a new 1.0 gem
 *   isn't calculated by PoB2 yet), preserves 100% of PoB2's exact real EHP weights while backfilling
 *   offensive `dpsPct` from the equipped weapon/gear archetype so DPS focus & weapon/glove searches stay useful.
 */
export function mergeEffectiveBuildWeights(
  weights: Pob2BuildStatWeights | null | undefined,
  stats: Pob2StatSnapshot,
  equippedItems?: readonly Pob2EquippedItem[]
): Pob2BuildStatWeights {
  if (!weights || Object.keys(weights.probes || {}).length === 0) {
    return deriveHeuristicBuildWeights(stats, equippedItems);
  }
  if (weights.source === 'pob2_headless' && !((weights.baseDps ?? 0) > 0)) {
    const fb = deriveHeuristicBuildWeights(stats, equippedItems);
    const mergedProbes: Record<string, Pob2StatProbeDelta> = {};
    for (const def of POE2_WEIGHTED_STAT_DEFS) {
      const live = weights.probes[def.key];
      const est = fb.probes[def.key];
      mergedProbes[def.key] = {
        dpsPct: live && live.dpsPct > 0 ? live.dpsPct : (est?.dpsPct ?? 0),
        ehpPct: live ? live.ehpPct : (est?.ehpPct ?? 0),
        unit: live?.unit || est?.unit || def.unit,
      };
    }
    return {
      ...weights,
      probes: mergedProbes,
    };
  }
  return weights;
}

/**
 * Ranks build stat weights for a given focus (`balanced` | `dps` | `ehp`) and optional equipment slot.
 */
export function rankBuildStatWeights(
  weights: Pob2BuildStatWeights,
  focus: Pob2WeightFocus = 'balanced',
  slot?: string,
  baseType = ''
): RankedBuildStatWeight[] {
  const dpsMult = focus === 'dps' ? 1.0 : focus === 'ehp' ? 0.15 : 1.0;
  const ehpMult = focus === 'ehp' ? 1.0 : focus === 'dps' ? 0.15 : 0.72;
  const bucket = slot ? classifySlotBucket(slot, baseType) : null;

  const ranked: RankedBuildStatWeight[] = [];
  const baseLow = baseType.toLowerCase();
  const isSceptreBase = baseLow.includes('sceptre');
  const isAttackWeaponBase =
    bucket === 'weapon' &&
    !isSceptreBase &&
    !baseLow.includes('wand') &&
    !(baseLow.includes('staff') && !baseLow.includes('quarterstaff') && !baseLow.includes('warstaff'));

  for (const def of POE2_WEIGHTED_STAT_DEFS) {
    if (bucket && !def.slots.includes(bucket)) continue;
    // Only Sceptres roll Spirit among weapons; skip Spirit on Bows/Swords/Wands/Staves so it never distorts minScore!
    if (def.key === 'spirit' && bucket === 'weapon' && baseLow.length > 0 && !isSceptreBase) {
      continue;
    }
    const probe = weights.probes[def.key];
    if (!probe) continue;
    const dpsPerUnit = Number.isFinite(probe.dpsPct) ? Math.max(0, probe.dpsPct) : 0;
    const ehpPerUnit = Number.isFinite(probe.ehpPct) ? Math.max(0, probe.ehpPct) : 0;

    // Movement speed on boots has huge real gameplay value even if PoB2 EHP doesn't reflect dodging
    const bootMsBonus =
      def.key === 'moveSpeed' && bucket === 'boots' ? (focus === 'dps' ? 0.14 : 0.24) : 0;

    const weightPerUnit = dpsPerUnit * dpsMult + ehpPerUnit * ehpMult + bootMsBonus;
    if (weightPerUnit < 0.004) continue;

    const unit = Number.isFinite(probe.unit) && probe.unit > 0 ? probe.unit : def.unit;
    const impactScore = weightPerUnit * unit;
    // Weapons roll Local Attack Speed (`explicit.stat_210067635`), whereas Gloves/Quivers roll Global (`explicit.stat_681332047`).
    // Attack weapons also roll Local Critical Hit Chance (`explicit.stat_518292764`, flat +#%) instead of Global (`explicit.stat_587431675`, #% increased).
    const isLocalWeaponCrit = def.key === 'critChance' && isAttackWeaponBase;
    const tradeStatId =
      def.key === 'attackSpeed' && bucket === 'weapon'
        ? 'explicit.stat_210067635'
        : isLocalWeaponCrit
          ? 'explicit.stat_518292764'
          : def.tradeStatId;
    // Preserve impactScore scale when substituting flat local weapon crit (+4% flat vs +30% global increased)
    const effectiveUnit = isLocalWeaponCrit ? Math.min(unit, 4) : unit;
    const effectiveWeightPerUnit = isLocalWeaponCrit ? impactScore / effectiveUnit : weightPerUnit;
    ranked.push({
      key: def.key,
      tradeStatId,
      labelEn: def.labelEn,
      labelFr: def.labelFr,
      unit: effectiveUnit,
      dpsPctPerUnit: dpsPerUnit,
      ehpPctPerUnit: ehpPerUnit,
      dpsPctPerSample: Number((dpsPerUnit * unit).toFixed(2)),
      ehpPctPerSample: Number((ehpPerUnit * unit).toFixed(2)),
      weightPerUnit: Number(effectiveWeightPerUnit.toFixed(3)),
      impactScore: Number(impactScore.toFixed(2)),
    });
  }

  return ranked.sort((a, b) => b.impactScore - a.impactScore);
}

/**
 * Generates an authentic GGG PoE2 Trade2 Weighted Sum query (`type: "weight"`, sorted by `statgroup.0` DESC)
 * computed from the player's actual PoB2 marginal stat weights and filtered by character level & budget.
 */
export function buildWeightedSlotUpgradeQuery(
  slot: Pick<SlotRating, 'slot' | 'trade2Category' | 'baseType'>,
  stats: Pob2StatSnapshot,
  characterLevel: number,
  league: string,
  budgetDivine: number,
  weights?: Pob2BuildStatWeights | null,
  focus: Pob2WeightFocus = 'balanced',
  locale: Trade2Locale = 'en',
  equippedItems?: readonly Pob2EquippedItem[],
  /**
   * Live Exalted-per-Divine rate. When provided, the budget is sent as an Exalted-equivalent cap so
   * Trade2 returns listings in every currency; `option: 'divine'` only matches Divine-priced ones.
   */
  exaltedPerDivine?: number | null
): WeightedSlotUpgradeQueryResult {
  const safeLv = Number.isFinite(characterLevel)
    ? Math.max(1, Math.min(100, Math.round(characterLevel)))
    : 80;
  const safeBudget = Number.isFinite(budgetDivine) && budgetDivine > 0 ? budgetDivine : 2;
  const effectiveWeights = mergeEffectiveBuildWeights(weights, stats, equippedItems);
  const usedLiveWeights = effectiveWeights.source === 'pob2_headless';

  const ranked = rankBuildStatWeights(effectiveWeights, focus, slot.slot, slot.baseType).slice(0, 10);
  const host = SUPPORTED_TRADE2_LOCALES[locale]?.host ?? 'https://www.pathofexile.com';

  const filters: Record<string, unknown> = {
    type_filters: {
      filters: {
        ...(slot.trade2Category ? { category: { option: slot.trade2Category } } : {}),
        rarity: { option: 'rare' },
      },
    },
    req_filters: {
      filters: {
        lvl: { max: safeLv },
      },
    },
    trade_filters: {
      filters: {
        price:
          typeof exaltedPerDivine === 'number' && Number.isFinite(exaltedPerDivine) && exaltedPerDivine > 0
            ? { max: Math.max(1, Math.round(safeBudget * exaltedPerDivine)) }
            : { option: 'divine', max: Math.max(0.01, Number(safeBudget.toFixed(2))) },
      },
    },
  };

  const statGroups: Array<Record<string, unknown>> = [];
  const slotLower = slot.slot.toLowerCase();

  // For Attack Weapons, add a DPS / pDPS / eDPS floor in equipment_filters based on the equipped weapon
  // so Weighted Sum never ranks a 50 DPS stick above a real weapon!
  const catLow = (slot.trade2Category || '').toLowerCase();
  const isAttackWeaponCat =
    catLow.startsWith('weapon.') &&
    catLow !== 'weapon.wand' &&
    catLow !== 'weapon.staff' &&
    catLow !== 'weapon.sceptre';
  if (isAttackWeaponCat && equippedItems && equippedItems.length > 0) {
    const eqWpn = equippedItems.find((it) => it.slot.toLowerCase() === slotLower);
    if (eqWpn?.rawText) {
      let physAvg = 0;
      let eleAvg = 0;
      let chaosAvg = 0;
      const sumRanges = (line: string) => {
        let tot = 0;
        const cl = normalizeEuNumbers(line, { normalizeDashes: true });
        for (const rm of cl.matchAll(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/g)) {
          tot += (Number(rm[1]) + Number(rm[2])) / 2;
        }
        return tot;
      };
      for (const rawLine of eqWpn.rawText.split(/\r?\n/)) {
        const tr = rawLine.trim();
        if (
          /^(?:Physical Damage|D[ée]g[âa]ts physiques|Physischer Schaden|Da[ñn]o f[íi]sico|Физический урон|Dano F[íi]sico)\s*:/i.test(
            tr
          )
        ) {
          physAvg += sumRanges(tr);
        } else if (
          /^(?:(?:Elemental|Fire|Cold|Lightning)\s+Damage|D[ée]g[âa]ts\s+(?:[ée]l[ée]mentaires|de feu|de froid|de foudre)|(?:Elementar|Feuer|K[äa]lte|Blitz)schaden|Da[ñn]o\s+(?:elemental|de fuego|de hielo|de rayo)|Урон от (?:стихий|огня|холода|молнии)|Dano\s+(?:Elemental|de Fogo|de Gelo|de Raio))\s*:/i.test(
            tr
          )
        ) {
          eleAvg += sumRanges(tr);
        } else if (
          /^(?:Chaos Damage|D[ée]g[âa]ts de chaos|Chaosschaden|Da[ñn]o de caos|Урон хаосом|Dano de Caos)\s*:/i.test(
            tr
          )
        ) {
          chaosAvg += sumRanges(tr);
        }
      }
      const apsM = eqWpn.rawText.match(
        /(?:Attacks per Second|Attaques par seconde|Angriffe pro Sekunde|Ataques por segundo|Атак в секунду|Ataques por Segundo)\s*:\s*(\d+(?:[.,]\d+)?)/i
      );
      const aps = apsM ? Number(apsM[1].replace(',', '.')) : 0;
      if (Number.isFinite(aps) && aps > 0 && physAvg + eleAvg + chaosAvg > 0) {
        const totalDps = (physAvg + eleAvg + chaosAvg) * aps;
        const physDps = physAvg * aps;
        const eleDps = eleAvg * aps;
        const eqFilters: Record<string, unknown> = {};
        if (totalDps > 50) {
          if (physDps / totalDps >= 0.67 && physDps > 50) {
            eqFilters.pdps = { min: Math.floor(physDps * 0.9) };
          } else if (eleDps / totalDps >= 0.67 && eleDps > 50) {
            eqFilters.edps = { min: Math.floor(eleDps * 0.9) };
          } else {
            eqFilters.dps = { min: Math.floor(totalDps * 0.9) };
          }
        }
        if (Object.keys(eqFilters).length > 0) {
          filters.equipment_filters = { filters: eqFilters };
        }
      }
    }
  }

  // Scale minimum weighted score dynamically with top stat impacts (no hard 1.5 cliff on CI Belts / capped-res slots!)
  const topImpact = ranked[0]?.impactScore ?? 4;
  const secondImpact = ranked[1]?.impactScore ?? topImpact * 0.6;
  const rawMinScore = Math.min(topImpact * 0.85, (topImpact + secondImpact) * 0.45);
  const minScore = Number(Math.max(0.2, rawMinScore).toFixed(2));

  if (ranked.length > 0) {
    statGroups.push({
      type: 'weight',
      value: { min: minScore },
      filters: ranked.map((w) => ({
        id: w.tradeStatId,
        value: { weight: w.weightPerUnit },
      })),
    });
  }

  // On Boots, also enforce minimum movement speed floor so slow boots never top the Weighted Sum
  if (slotLower.includes('boot')) {
    statGroups.push({
      type: 'and',
      filters: [
        {
          id: 'pseudo.pseudo_increased_movement_speed',
          value: { min: safeLv >= 65 ? 25 : 15 },
        },
      ],
    });
  }

  const tradeQuery: Record<string, unknown> = {
    query: {
      status: { option: 'available' },
      filters,
      stats: statGroups,
    },
    sort: ranked.length > 0 ? { 'statgroup.0': 'desc' } : { price: 'asc' },
  };

  // Boots already have their own movement speed floor, so it must not use up a slot in the count
  const countStats = ranked
    .filter((w) => !(w.key === 'moveSpeed' && slotLower.includes('boot')))
    .slice(0, 7);
  const apiQuery: Record<string, unknown> = {
    query: {
      status: { option: 'available' },
      filters,
      stats: [
        ...(countStats.length > 0
          ? [
              {
                type: 'count',
                value: { min: Math.min(3, Math.ceil(countStats.length / 2)) },
                filters: countStats.map((w) => ({
                  id: w.tradeStatId,
                  value: { min: Math.max(1, Math.round(w.unit * 0.6)) },
                })),
              },
            ]
          : []),
        ...statGroups.filter((g) => g.type !== 'weight'),
      ],
    },
    sort: countStats.length > 0 ? { [`stat.${countStats[0].tradeStatId}`]: 'desc' } : { price: 'asc' },
  };

  const tradeSearchUrl = `${host}/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(
    JSON.stringify(tradeQuery)
  )}`;

  return {
    slot: slot.slot,
    focus,
    usedLiveWeights,
    minScore,
    budgetDivine: safeBudget,
    topWeights: ranked,
    tradeQuery,
    tradeSearchUrl,
    apiQuery,
  };
}

// ============================================================
// Instant 1-Second Ctrl+E Decision Verdict (Equip / Sell / Craft / Keep / Vendor)
// ============================================================

export type ItemVerdictAction = 'equip' | 'sell' | 'craft' | 'keep' | 'vendor';

export interface ItemDecisionVerdict {
  action: ItemVerdictAction;
  badgeEn: string;
  badgeFr: string;
  headlineEn: string;
  headlineFr: string;
  craftHintEn?: string;
  craftHintFr?: string;
  targetSlot?: string;
  trade2Category?: string;
}

export interface ItemVerdictInput {
  parsed: ParsedClipboardItem;
  pob2Result?: Pob2ComparisonResult | null;
  activeSlot?: Pob2SlotComparison | null;
  marketMedianExalted?: number | null;
  marketMedianDivine?: number | null;
  marketListingsTotal?: number;
  alvaValueExalted?: number | null;
  alvaValueDivine?: number | null;
  statWeights?: Pob2BuildStatWeights | null;
  budgetDivine?: number;
}

export function computeItemDecisionVerdict(input: ItemVerdictInput): ItemDecisionVerdict | null {
  const { parsed, pob2Result, activeSlot, statWeights } = input;
  if (!parsed) return null;

  const catLow = (parsed.tradeCategory || '').toLowerCase();
  const isEquipment =
    parsed.rarity !== 'Currency' &&
    parsed.rarity !== 'Gem' &&
    !catLow.startsWith('map.') &&
    !catLow.startsWith('flask') &&
    catLow !== 'card' &&
    catLow !== 'sanctum.relic' &&
    !catLow.startsWith('currency');

  const mapped = mapTradeCategoryToSlot(parsed.tradeCategory);
  const targetSlot = activeSlot?.slot ?? mapped?.slot;
  const trade2Category = parsed.tradeCategory;

  const divVal =
    (typeof input.marketMedianDivine === 'number' && Number.isFinite(input.marketMedianDivine)
      ? input.marketMedianDivine
      : null) ??
    (typeof input.alvaValueDivine === 'number' && Number.isFinite(input.alvaValueDivine)
      ? input.alvaValueDivine
      : null);
  const exVal =
    (typeof input.marketMedianExalted === 'number' && Number.isFinite(input.marketMedianExalted)
      ? input.marketMedianExalted
      : null) ??
    (typeof input.alvaValueExalted === 'number' && Number.isFinite(input.alvaValueExalted)
      ? input.alvaValueExalted
      : null);
  const totalListings = input.marketListingsTotal ?? 0;
  const budgetDiv =
    typeof input.budgetDivine === 'number' && Number.isFinite(input.budgetDivine) && input.budgetDivine > 0
      ? input.budgetDivine
      : 2;

  const fmtVal = () => {
    if (divVal !== null && divVal >= 0.85) return `~${divVal >= 10 ? divVal.toFixed(0) : divVal.toFixed(1)} Div`;
    if (exVal !== null && exVal >= 1) return `~${Math.round(exVal)} Ex`;
    if (divVal !== null && divVal >= 0.05) return `~${divVal.toFixed(2)} Div`;
    return null;
  };
  const valTag = fmtVal();
  const isValuable = (divVal !== null && divVal >= 0.12) || (exVal !== null && exVal >= 18);
  const isJackpot = divVal !== null && divVal >= Math.max(2, budgetDiv * 2.5);
  const isCheap =
    totalListings >= 5 &&
    (divVal === null || divVal < 0.05) &&
    (exVal !== null && exVal < 8);

  // Build-weighted craft / open-affix hint — NEVER suggest crafting on Corrupted, Mirrored, or Sanctified items!
  let craftHintEn: string | undefined;
  let craftHintFr: string | undefined;
  const isUncraftable = Boolean(parsed.corrupted || parsed.mirrored || parsed.sanctified);
  const openP = !isUncraftable ? (parsed.affixSummary?.openPrefixes ?? 0) : 0;
  const openS = !isUncraftable ? (parsed.affixSummary?.openSuffixes ?? 0) : 0;
  const t1Count = parsed.affixSummary?.t1Count ?? 0;
  const t2Count = parsed.affixSummary?.t2Count ?? 0;
  const hasCraftOpening = isEquipment && !isUncraftable && (openP > 0 || openS > 0);

  if (hasCraftOpening) {
    const hintsEn: string[] = [];
    const hintsFr: string[] = [];
    const rankedSlot =
      statWeights && targetSlot ? rankBuildStatWeights(statWeights, 'balanced', targetSlot, parsed.baseType) : [];

    if (openP > 0) {
      const topPrefix = rankedSlot.find((w) => {
        const def = POE2_WEIGHTED_STAT_DEFS.find((d) => d.key === w.key);
        return def?.affixKind === 'prefix';
      });
      if (topPrefix && topPrefix.impactScore >= 1.5) {
        const gainStr =
          topPrefix.dpsPctPerSample >= topPrefix.ehpPctPerSample
            ? `+${topPrefix.dpsPctPerSample.toFixed(1)}% DPS`
            : `+${topPrefix.ehpPctPerSample.toFixed(1)}% EHP`;
        hintsEn.push(`+${openP} Open Prefix (${topPrefix.labelEn} ≈ ${gainStr})`);
        hintsFr.push(`+${openP} Préfixe libre (${topPrefix.labelFr} ≈ ${gainStr})`);
      } else {
        hintsEn.push(`+${openP} Open Prefix`);
        hintsFr.push(`+${openP} Préfixe libre`);
      }
    }
    if (openS > 0) {
      const topSuffix = rankedSlot.find((w) => {
        const def = POE2_WEIGHTED_STAT_DEFS.find((d) => d.key === w.key);
        return def?.affixKind === 'suffix';
      });
      if (topSuffix && topSuffix.impactScore >= 1.5) {
        const gainStr =
          topSuffix.dpsPctPerSample >= topSuffix.ehpPctPerSample
            ? `+${topSuffix.dpsPctPerSample.toFixed(1)}% DPS`
            : `+${topSuffix.ehpPctPerSample.toFixed(1)}% EHP`;
        hintsEn.push(`+${openS} Open Suffix (${topSuffix.labelEn} ≈ ${gainStr})`);
        hintsFr.push(`+${openS} Suffixe libre (${topSuffix.labelFr} ≈ ${gainStr})`);
      } else {
        hintsEn.push(`+${openS} Open Suffix`);
        hintsFr.push(`+${openS} Suffixe libre`);
      }
    }
    if (hintsEn.length > 0) {
      craftHintEn = hintsEn.join(' · ');
      craftHintFr = hintsFr.join(' · ');
    }
  }

  // Currency / Alva items -> Sell or Keep
  if (!isEquipment) {
    if (isValuable && valTag) {
      return {
        action: 'sell',
        badgeEn: 'SELL / LIQUID',
        badgeFr: 'VENDRE / LIQUIDE',
        headlineEn: `Liquid value ${valTag} on Alva / Trade2.`,
        headlineFr: `Valeur liquide ${valTag} sur Alva / Trade2.`,
      };
    }
    return null;
  }

  const hasPob2 = Boolean(pob2Result?.ok && activeSlot);
  const pobScore = activeSlot?.score ?? 0;
  const dpsPct = activeSlot?.dpsDeltaPct ?? 0;
  const ehpPct = activeSlot?.ehpDeltaPct ?? 0;

  const deltaSummary = (() => {
    const parts: string[] = [];
    if (Math.abs(dpsPct) >= 0.2) parts.push(`${dpsPct > 0 ? '+' : ''}${dpsPct}% DPS`);
    if (Math.abs(ehpPct) >= 0.2) parts.push(`${ehpPct > 0 ? '+' : ''}${ehpPct}% EHP`);
    return parts.join(' · ');
  })();

  // 1) Major upgrade OR clear upgrade within budget -> EQUIP
  const isEquipUpgrade = hasPob2 && activeSlot!.verdict === 'upgrade' && pobScore >= 2.0;
  if (isEquipUpgrade) {
    if (isJackpot && pobScore < 5.5 && valTag) {
      return {
        action: 'sell',
        badgeEn: 'SELL FOR UPGRADES',
        badgeFr: 'VENDRE (JACKPOT)',
        headlineEn: `Small upgrade (${deltaSummary || `+${pobScore} pts`}), but worth ${valTag} — selling funds bigger gear.`,
        headlineFr: `Petit upgrade (${deltaSummary || `+${pobScore} pts`}), mais vaut ${valTag} — vends-le pour financer mieux.`,
        craftHintEn,
        craftHintFr,
        targetSlot,
        trade2Category,
      };
    }
    return {
      action: 'equip',
      badgeEn: pobScore >= 6 ? 'MAJOR UPGRADE' : 'EQUIP',
      badgeFr: pobScore >= 6 ? 'UPGRADE MAJEUR' : 'ÉQUIPER',
      headlineEn: `${deltaSummary || `PoB2 +${pobScore} pts`} on ${activeSlot!.slot}${valTag ? ` · worth ${valTag}` : ''}.`,
      headlineFr: `${deltaSummary || `PoB2 +${pobScore} pts`} sur ${activeSlot!.slot}${valTag ? ` · vaut ${valTag}` : ''}.`,
      craftHintEn,
      craftHintFr,
      targetSlot,
      trade2Category,
    };
  }

  // 2) Not an upgrade for your build, but valuable on Trade2 -> SELL
  if (isValuable && valTag && !isEquipUpgrade) {
    return {
      action: 'sell',
      badgeEn: 'SELL',
      badgeFr: 'VENDRE',
      headlineEn: hasPob2
        ? `${deltaSummary || 'Not an upgrade'} for your build, but worth ${valTag}.`
        : `Estimated market value ${valTag} (${totalListings} listings).`,
      headlineFr: hasPob2
        ? `${deltaSummary || 'Pas un upgrade'} pour ton build, mais vaut ${valTag}.`
        : `Valeur marché estimée ${valTag} (${totalListings} annonces).`,
      craftHintEn,
      craftHintFr,
      targetSlot,
      trade2Category,
    };
  }

  // 3) High craft potential (open affix + T1/T2 base or near-upgrade) -> CRAFT
  if (
    hasCraftOpening &&
    (t1Count >= 1 || t1Count + t2Count >= 2 || (hasPob2 && pobScore >= -2.5))
  ) {
    return {
      action: 'craft',
      badgeEn: 'CRAFT POTENTIAL',
      badgeFr: 'POTENTIEL CRAFT',
      headlineEn:
        t1Count > 0
          ? `${t1Count}× T1 base with open affix — worth an Exalt / Omen slam.`
          : `Near-upgrade (${deltaSummary || 'close to equipped'}) with open craft space.`,
      headlineFr:
        t1Count > 0
          ? `Base ${t1Count}× T1 avec affixe libre — rentable à Exalt / Omen.`
          : `Proche de l'équipé (${deltaSummary || 'équivalent'}) avec place pour crafter.`,
      craftHintEn,
      craftHintFr,
      targetSlot,
      trade2Category,
    };
  }

  // 4) Clear downgrade + cheap market value -> VENDOR
  if (hasPob2 && activeSlot!.verdict === 'downgrade' && pobScore <= -2.0 && (isCheap || (!isValuable && totalListings >= 3))) {
    return {
      action: 'vendor',
      badgeEn: 'SKIP / VENDOR',
      badgeFr: 'JETER / RECYCLER',
      headlineEn: `Downgrade (${deltaSummary || `${pobScore} pts`})${valTag ? ` · low value (${valTag})` : ''}.`,
      headlineFr: `Moins bon (${deltaSummary || `${pobScore} pts`})${valTag ? ` · faible valeur (${valTag})` : ''}.`,
      craftHintEn,
      craftHintFr,
      targetSlot,
      trade2Category,
    };
  }

  // 5) Sidegrade / downgrade awaiting market / uncertain market -> KEEP
  if (hasPob2 || valTag) {
    const isDowngradeOnly = hasPob2 && activeSlot!.verdict === 'downgrade';
    return {
      action: 'keep',
      badgeEn: isDowngradeOnly ? 'DOWNGRADE' : hasPob2 ? 'SIDEGRADE' : 'CHECK MODS',
      badgeFr: isDowngradeOnly ? 'MOINS BON' : hasPob2 ? 'ÉQUIVALENT' : 'VÉRIFIER',
      headlineEn: hasPob2
        ? `${deltaSummary || (isDowngradeOnly ? 'Weaker than equipped' : 'Matches equipped slot')}${valTag ? ` · est. ${valTag}` : ''}.`
        : `Market est. ${valTag} (${totalListings} listings).`,
      headlineFr: hasPob2
        ? `${deltaSummary || (isDowngradeOnly ? 'Moins bon que l’équipé' : 'Équivalent à ton slot actuel')}${valTag ? ` · est. ${valTag}` : ''}.`
        : `Estimation marché ${valTag} (${totalListings} annonces).`,
      craftHintEn,
      craftHintFr,
      targetSlot,
      trade2Category,
    };
  }

  return null;
}

// ============================================================
// Live Alva Craft Advisor / Slam Cost Calculator (Ctrl+E)
// ============================================================

export interface CraftAdvisorStep {
  id: string;
  titleEn: string;
  titleFr: string;
  detailEn: string;
  detailFr: string;
  costExalted: number | null;
  costDivine: number | null;
  currencySummary: string;
  recommended: boolean;
}

export interface ItemCraftPlan {
  eligible: boolean;
  headlineEn: string;
  headlineFr: string;
  cheapestRecommendedExalted: number | null;
  cheapestRecommendedDivine: number | null;
  marketCompareEn?: string;
  marketCompareFr?: string;
  steps: CraftAdvisorStep[];
}

export interface ItemCraftPlanInput {
  parsed: ParsedClipboardItem;
  alvaOverview?: AlvaOverviewPayload | null;
  statWeights?: Pob2BuildStatWeights | null;
  targetSlot?: string;
  marketMedianDivine?: number | null;
  budgetDivine?: number;
}

const CRAFT_ALVA_IDS = {
  augment: 'Metadata/Items/Currency/CurrencyAddModToMagic',
  exalted: 'Metadata/Items/Currency/CurrencyAddModToRare',
  greaterExalted: 'Metadata/Items/Currency/CurrencyAddModToRare2',
  perfectExalted: 'Metadata/Items/Currency/CurrencyAddModToRare3',
  chaos: 'Metadata/Items/Currency/CurrencyRerollRare',
  regal: 'Metadata/Items/Currency/CurrencyUpgradeMagicToRare',
  annul: 'Metadata/Items/Currency/CurrencyRemoveMod',
  vaal: 'Metadata/Items/Currency/CurrencyCorrupt',
  omenSinistralExalt: 'Metadata/Items/Currency/OmenOnExaltAddPrefixes',
  omenDextralExalt: 'Metadata/Items/Currency/OmenOnExaltAddSuffixes',
  omenGreaterExalt: 'Metadata/Items/Currency/OmenOnExaltAddTwoMods',
  omenHomogenisingExalt: 'Metadata/Items/Currency/OmenOnExaltAddExistingModType',
  omenCatalysingExalt: 'Metadata/Items/Currency/OmenOnExaltConsumeQuality',
  omenSinistralAnnul: 'Metadata/Items/Currency/OmenOnAnnulRemovePrefixes',
  omenDextralAnnul: 'Metadata/Items/Currency/OmenOnAnnulRemoveSuffixes',
  omenSinistralErasure: 'Metadata/Items/Currency/OmenOnChaosPrefix',
  omenDextralErasure: 'Metadata/Items/Currency/OmenOnChaosSuffix',
  omenWhittling: 'Metadata/Items/Currency/OmenOnChaosLowestLevelMod',
} as const;

function formatCraftCostSummary(ex: number | null, div: number | null): string {
  if (div !== null && div >= 0.85) {
    return `${div >= 10 ? div.toFixed(0) : div.toFixed(1)} Div`;
  }
  if (ex !== null && ex >= 1) {
    return `${Math.round(ex)} Ex`;
  }
  if (ex !== null && ex > 0) {
    return `${ex.toFixed(1)} Ex`;
  }
  return '—';
}

/**
 * Computes context-aware PoE2 crafting actions priced live via Alva Exchange rates,
 * paired with build-weighted top open prefix/suffix gains and "Craft vs Buy" guidance.
 */
export function buildItemCraftPlan(input: ItemCraftPlanInput): ItemCraftPlan | null {
  const { parsed, alvaOverview, statWeights, targetSlot, marketMedianDivine, budgetDivine } = input;
  if (!parsed || parsed.corrupted || parsed.mirrored || parsed.unidentified || parsed.sanctified) {
    return null;
  }
  if (parsed.rarity !== 'Rare' && parsed.rarity !== 'Magic') return null;

  const catLow = (parsed.tradeCategory || '').toLowerCase();
  if (
    catLow.startsWith('map.') ||
    catLow.startsWith('flask') ||
    catLow === 'card' ||
    catLow === 'sanctum.relic' ||
    catLow === 'currency' ||
    catLow.startsWith('gem.')
  ) {
    return null;
  }

  const exPerDiv =
    alvaOverview?.coreRates?.exaltedPerDivine &&
    Number.isFinite(alvaOverview.coreRates.exaltedPerDivine) &&
    alvaOverview.coreRates.exaltedPerDivine > 0
      ? alvaOverview.coreRates.exaltedPerDivine
      : 220;
  const exPerChaos =
    alvaOverview?.coreRates?.exaltedPerChaos &&
    Number.isFinite(alvaOverview.coreRates.exaltedPerChaos) &&
    alvaOverview.coreRates.exaltedPerChaos > 0
      ? alvaOverview.coreRates.exaltedPerChaos
      : exPerDiv / 24;

  const byId = new Map((alvaOverview?.items ?? []).map((it) => [it.itemId, it]));
  const byNameLow = new Map(
    (alvaOverview?.items ?? []).map((it) => [it.name.toLowerCase(), it])
  );

  const priceOf = (
    metadataId: string,
    nameFallback: string,
    coreFallbackEx?: number
  ): { ex: number; div: number } | null => {
    const hit = byId.get(metadataId) ?? byNameLow.get(nameFallback.toLowerCase());
    if (hit) {
      const ex =
        typeof hit.priceInExalted === 'number' && Number.isFinite(hit.priceInExalted) && hit.priceInExalted > 0
          ? hit.priceInExalted
          : typeof hit.priceInDivine === 'number' && Number.isFinite(hit.priceInDivine) && hit.priceInDivine > 0
            ? hit.priceInDivine * exPerDiv
            : null;
      const div =
        typeof hit.priceInDivine === 'number' && Number.isFinite(hit.priceInDivine) && hit.priceInDivine > 0
          ? hit.priceInDivine
          : ex !== null
            ? ex / exPerDiv
            : null;
      if (ex !== null && div !== null) {
        return { ex: Number(ex.toFixed(2)), div: Number(div.toFixed(4)) };
      }
    }
    if (coreFallbackEx !== undefined && Number.isFinite(coreFallbackEx) && coreFallbackEx > 0) {
      return {
        ex: Number(coreFallbackEx.toFixed(2)),
        div: Number((coreFallbackEx / exPerDiv).toFixed(4)),
      };
    }
    return null;
  };

  const augmentPrice = priceOf(CRAFT_ALVA_IDS.augment, 'Orb of Augmentation', 0.05);
  const exaltPrice = priceOf(CRAFT_ALVA_IDS.exalted, 'Exalted Orb', 1);
  const greaterExaltOrb = priceOf(CRAFT_ALVA_IDS.greaterExalted, 'Greater Exalted Orb');
  const perfectExaltOrb = priceOf(CRAFT_ALVA_IDS.perfectExalted, 'Perfect Exalted Orb');
  const chaosPrice = priceOf(CRAFT_ALVA_IDS.chaos, 'Chaos Orb', exPerChaos);
  const regalPrice = priceOf(CRAFT_ALVA_IDS.regal, 'Regal Orb');
  const annulPrice = priceOf(CRAFT_ALVA_IDS.annul, 'Orb of Annulment');
  const vaalPrice = priceOf(CRAFT_ALVA_IDS.vaal, 'Vaal Orb');
  const sinistralExalt = priceOf(CRAFT_ALVA_IDS.omenSinistralExalt, 'Omen of Sinistral Exaltation');
  const dextralExalt = priceOf(CRAFT_ALVA_IDS.omenDextralExalt, 'Omen of Dextral Exaltation');
  const greaterExalt = priceOf(CRAFT_ALVA_IDS.omenGreaterExalt, 'Omen of Greater Exaltation');
  const homogenisingExalt = priceOf(CRAFT_ALVA_IDS.omenHomogenisingExalt, 'Omen of Homogenising Exaltation');
  const catalysingExalt = priceOf(CRAFT_ALVA_IDS.omenCatalysingExalt, 'Omen of Catalysing Exaltation');
  const sinistralAnnul = priceOf(CRAFT_ALVA_IDS.omenSinistralAnnul, 'Omen of Sinistral Annulment');
  const dextralAnnul = priceOf(CRAFT_ALVA_IDS.omenDextralAnnul, 'Omen of Dextral Annulment');
  const sinistralErasure = priceOf(CRAFT_ALVA_IDS.omenSinistralErasure, 'Omen of Sinistral Erasure');
  const dextralErasure = priceOf(CRAFT_ALVA_IDS.omenDextralErasure, 'Omen of Dextral Erasure');
  const whittlingPrice = priceOf(CRAFT_ALVA_IDS.omenWhittling, 'Omen of Whittling');

  const openP = parsed.affixSummary?.openPrefixes ?? 0;
  const openS = parsed.affixSummary?.openSuffixes ?? 0;
  const openTotal = openP + openS;
  const t1Count = parsed.affixSummary?.t1Count ?? 0;
  const t2Count = parsed.affixSummary?.t2Count ?? 0;
  const lowTierMods = parsed.mods.filter(
    (m) => (m.kind === 'explicit' || m.kind === 'desecrated') && typeof m.tier === 'number' && m.tier >= 5
  );
  const hasLowTierMod = lowTierMods.length > 0;
  const hasLowTierPrefix = lowTierMods.some((m) => m.generation === 'prefix');
  const hasLowTierSuffix = lowTierMods.some((m) => m.generation === 'suffix');
  const hasAdvanced = Boolean(parsed.affixSummary?.hasAdvancedData);
  const isJewellery =
    catLow === 'accessory.ring' || catLow === 'accessory.amulet' || catLow === 'accessory.belt';

  const slot = targetSlot ?? mapTradeCategoryToSlot(parsed.tradeCategory)?.slot;
  const rankedSlot =
    statWeights && slot ? rankBuildStatWeights(statWeights, 'balanced', slot, parsed.baseType) : [];
  const topPrefix = rankedSlot.find(
    (w) => POE2_WEIGHTED_STAT_DEFS.find((d) => d.key === w.key)?.affixKind === 'prefix'
  );
  const topSuffix = rankedSlot.find(
    (w) => POE2_WEIGHTED_STAT_DEFS.find((d) => d.key === w.key)?.affixKind === 'suffix'
  );
  const fmtGain = (w: RankedBuildStatWeight | undefined): string => {
    if (!w || w.impactScore < 1.2) return '';
    return w.dpsPctPerSample >= w.ehpPctPerSample
      ? ` (+${w.dpsPctPerSample.toFixed(1)}% DPS)`
      : ` (+${w.ehpPctPerSample.toFixed(1)}% EHP)`;
  };

  const steps: CraftAdvisorStep[] = [];
  const sumCost = (
    a: { ex: number; div: number } | null,
    b?: { ex: number; div: number } | null
  ): { ex: number | null; div: number | null } => {
    if (!a) return { ex: null, div: null };
    if (b === undefined) return { ex: a.ex, div: a.div };
    if (!b) return { ex: null, div: null };
    return {
      ex: Number((a.ex + b.ex).toFixed(2)),
      div: Number((a.div + b.div).toFixed(4)),
    };
  };

  if (parsed.rarity === 'Magic') {
    const magicExplicitCount = parsed.mods.filter((m) => m.kind === 'explicit' || m.kind === 'fractured').length;
    const needsAugment = openTotal >= 1 || (!hasAdvanced && magicExplicitCount <= 1);
    if (needsAugment) {
      steps.push({
        id: 'augment-magic',
        titleEn: 'Orb of Augmentation',
        titleFr: 'Orbe d’augmentation',
        detailEn: 'Fill the 2nd Magic affix slot cheaply before spending a Regal or Essence.',
        detailFr: 'Remplit le 2e affixe Magique à bas coût avant de passer au Royal ou à une Essence.',
        costExalted: augmentPrice?.ex ?? null,
        costDivine: augmentPrice?.div ?? null,
        currencySummary: formatCraftCostSummary(augmentPrice?.ex ?? null, augmentPrice?.div ?? null),
        recommended: true,
      });
    }
    const c = sumCost(regalPrice, exaltPrice);
    steps.push({
      id: 'regal-exalt',
      titleEn: 'Regal / Essence + Exalt',
      titleFr: 'Royal / Essence + Exalt',
      detailEn: 'Upgrade 2-mod Magic base to Rare (or use Greater Essence to guarantee a target mod) then slam.',
      detailFr: 'Passe la base Magique 2-mods en Rare (ou Essence majeure pour cibler un mod) puis slam.',
      costExalted: c.ex ?? regalPrice?.ex ?? null,
      costDivine: c.div ?? regalPrice?.div ?? null,
      currencySummary: formatCraftCostSummary(c.ex ?? regalPrice?.ex ?? null, c.div ?? regalPrice?.div ?? null),
      recommended: t1Count >= 1 || (parsed.itemLevel ?? 0) >= 80,
    });
  } else {
    if (openTotal > 0) {
      const targetHintEn =
        openP > 0 && topPrefix
          ? `Can hit ${topPrefix.labelEn}${fmtGain(topPrefix)}`
          : openS > 0 && topSuffix
            ? `Can hit ${topSuffix.labelEn}${fmtGain(topSuffix)}`
            : `${openP} open prefix · ${openS} open suffix`;
      const targetHintFr =
        openP > 0 && topPrefix
          ? `Peut roll ${topPrefix.labelFr}${fmtGain(topPrefix)}`
          : openS > 0 && topSuffix
            ? `Peut roll ${topSuffix.labelFr}${fmtGain(topSuffix)}`
            : `${openP} préfixe(s) · ${openS} suffixe(s) libre(s)`;

      steps.push({
        id: 'exalt-slam',
        titleEn: openTotal > 1 ? `Exalt Slam (×${openTotal} open)` : 'Exalt Slam (1 open)',
        titleFr: openTotal > 1 ? `Slam Exalt (×${openTotal} libres)` : 'Slam Exalt (1 libre)',
        detailEn: targetHintEn,
        detailFr: targetHintFr,
        costExalted: exaltPrice ? Number((exaltPrice.ex * 1).toFixed(2)) : null,
        costDivine: exaltPrice ? exaltPrice.div : null,
        currencySummary: formatCraftCostSummary(exaltPrice?.ex ?? null, exaltPrice?.div ?? null),
        recommended: true,
      });

      // Greater / Perfect Exalted Orb on high-tier iLvl 80+ bases guarantees higher minimum mod tier
      const tieredExalt =
        t1Count >= 2 && perfectExaltOrb
          ? { price: perfectExaltOrb, id: 'perfect-exalt', en: 'Perfect Exalted Orb', fr: 'Orbe exalté parfait', floor: 50 }
          : (t1Count >= 1 || (parsed.itemLevel ?? 0) >= 80) && greaterExaltOrb
            ? { price: greaterExaltOrb, id: 'greater-exalt-orb', en: 'Greater Exalted Orb', fr: 'Orbe exalté majeur', floor: 35 }
            : null;
      if (tieredExalt) {
        steps.push({
          id: tieredExalt.id,
          titleEn: tieredExalt.en,
          titleFr: tieredExalt.fr,
          detailEn: `Higher minimum mod level (Lv ${tieredExalt.floor}+) — avoids rolling dead low-tier affixes.`,
          detailFr: `Niveau minimum garanti (Niv. ${tieredExalt.floor}+) — évite les affixes bas palier.`,
          costExalted: tieredExalt.price.ex,
          costDivine: tieredExalt.price.div,
          currencySummary: formatCraftCostSummary(tieredExalt.price.ex, tieredExalt.price.div),
          recommended:
            marketMedianDivine == null
              ? tieredExalt.price.div <= Math.max(0.5, (budgetDivine ?? 2) * 0.25)
              : tieredExalt.price.div <= marketMedianDivine * 0.35,
        });
      }

      if (openTotal >= 2 && greaterExalt) {
        const c = sumCost(greaterExalt, exaltPrice);
        steps.push({
          id: 'greater-exalt',
          titleEn: 'Omen of Greater Exaltation',
          titleFr: 'Présage d’Exaltation majeure',
          detailEn: 'Adds 2 modifiers from a single Exalted Orb (compare vs 2× Exalt).',
          detailFr: 'Ajoute 2 modificateurs avec un seul Orbe exalté (à comparer à 2× Exalt).',
          costExalted: c.ex,
          costDivine: c.div,
          currencySummary: formatCraftCostSummary(c.ex, c.div),
          recommended: c.ex !== null && exaltPrice !== null && c.ex < exaltPrice.ex * 2,
        });
      }

      // Omen of Homogenising / Catalysing Exaltation for tag-focused or catalysed jewellery slams
      if (isJewellery && (parsed.quality ?? 0) >= 15 && catalysingExalt) {
        const c = sumCost(catalysingExalt, exaltPrice);
        steps.push({
          id: 'catalysing-exalt',
          titleEn: 'Omen of Catalysing Exaltation',
          titleFr: 'Présage d’Exaltation catalysante',
          detailEn: `Consumes +${parsed.quality}% Catalyst quality to strongly weight matching jewellery mods.`,
          detailFr: `Consomme +${parsed.quality}% de qualité Catalyseur pour cibler les mods correspondants.`,
          costExalted: c.ex,
          costDivine: c.div,
          currencySummary: formatCraftCostSummary(c.ex, c.div),
          recommended:
            c.div !== null &&
            (marketMedianDivine == null || c.div <= Math.max(0.5, marketMedianDivine * 0.45)),
        });
      } else if (t1Count >= 2 && homogenisingExalt) {
        const c = sumCost(homogenisingExalt, exaltPrice);
        steps.push({
          id: 'homogenising-exalt',
          titleEn: 'Omen of Homogenising Exaltation',
          titleFr: 'Présage d’Exaltation uniformisante',
          detailEn: 'Forces the Exalt to roll a modifier sharing tags with existing T1 mods.',
          detailFr: 'Force l’Exalt à roll un modificateur partageant les tags de vos mods T1.',
          costExalted: c.ex,
          costDivine: c.div,
          currencySummary: formatCraftCostSummary(c.ex, c.div),
          recommended:
            c.div !== null &&
            (marketMedianDivine == null || c.div <= Math.max(0.5, marketMedianDivine * 0.45)),
        });
      }

      // Targeted Prefix / Suffix Omen is valuable only when BOTH sides are open and base is strong
      if (openP > 0 && openS > 0 && (t1Count >= 1 || (parsed.itemLevel ?? 0) >= 80)) {
        const preferPrefix =
          (topPrefix?.impactScore ?? 0) >= (topSuffix?.impactScore ?? 0);
        const omenCost = preferPrefix ? sinistralExalt : dextralExalt;
        const c = sumCost(omenCost, exaltPrice);
        steps.push({
          id: preferPrefix ? 'sinistral-exalt' : 'dextral-exalt',
          titleEn: preferPrefix ? 'Sinistral Exalt (Prefix)' : 'Dextral Exalt (Suffix)',
          titleFr: preferPrefix ? 'Exalt sénestre (Préfixe)' : 'Exalt dextre (Suffixe)',
          detailEn: preferPrefix
            ? `Guarantees a Prefix roll${topPrefix ? ` — chase ${topPrefix.labelEn}${fmtGain(topPrefix)}` : ''}.`
            : `Guarantees a Suffix roll${topSuffix ? ` — chase ${topSuffix.labelEn}${fmtGain(topSuffix)}` : ''}.`,
          detailFr: preferPrefix
            ? `Garantit un Préfixe${topPrefix ? ` — vise ${topPrefix.labelFr}${fmtGain(topPrefix)}` : ''}.`
            : `Garantit un Suffixe${topSuffix ? ` — vise ${topSuffix.labelFr}${fmtGain(topSuffix)}` : ''}.`,
          costExalted: c.ex,
          costDivine: c.div,
          currencySummary: formatCraftCostSummary(c.ex, c.div),
          recommended:
            c.div !== null &&
            (marketMedianDivine == null || c.div <= Math.max(0.4, marketMedianDivine * 0.5)),
        });
      }
    }

    // Smart Whittling & Targeted Erasure/Annulment gate: ONLY when an actual low-tier mod exists (never on 6× T1/T2!)
    if (t1Count + t2Count >= 2 && hasLowTierMod) {
      const c = sumCost(whittlingPrice, chaosPrice);
      const worthWhittling =
        c.div !== null &&
        (marketMedianDivine == null
          ? c.div <= Math.max(2, budgetDivine ?? 2)
          : marketMedianDivine >= c.div * 1.15);
      steps.push({
        id: 'whittling-chaos',
        titleEn: 'Omen of Whittling + Chaos',
        titleFr: 'Présage d’Amenuisement + Chaos',
        detailEn: 'Safely rerolls only the lowest-level modifier on this high-tier base.',
        detailFr: 'Relance uniquement le mod de plus bas niveau sur cette base haut palier.',
        costExalted: c.ex,
        costDivine: c.div,
        currencySummary: formatCraftCostSummary(c.ex, c.div),
        recommended: Boolean(worthWhittling),
      });

      // Offer Sinistral/Dextral Erasure (Chaos) or Annulment when the brick mod is isolated to Prefix or Suffix
      if (hasLowTierPrefix !== hasLowTierSuffix) {
        const targetIsPrefix = hasLowTierPrefix;
        const erasureOmen = targetIsPrefix ? sinistralErasure : dextralErasure;
        const annulOmen = targetIsPrefix ? sinistralAnnul : dextralAnnul;
        if (erasureOmen) {
          const ce = sumCost(erasureOmen, chaosPrice);
          steps.push({
            id: targetIsPrefix ? 'sinistral-erasure' : 'dextral-erasure',
            titleEn: targetIsPrefix ? 'Sinistral Erasure + Chaos' : 'Dextral Erasure + Chaos',
            titleFr: targetIsPrefix ? 'Effacement sénestre + Chaos' : 'Effacement dextre + Chaos',
            detailEn: targetIsPrefix
              ? 'Restricts Chaos removal to Prefixes only, protecting your Suffixes.'
              : 'Restricts Chaos removal to Suffixes only, protecting your Prefixes.',
            detailFr: targetIsPrefix
              ? 'Limite le Chaos aux Préfixes uniquement, protégeant vos Suffixes.'
              : 'Limite le Chaos aux Suffixes uniquement, protégeant vos Préfixes.',
            costExalted: ce.ex,
            costDivine: ce.div,
            currencySummary: formatCraftCostSummary(ce.ex, ce.div),
            recommended:
              ce.div !== null &&
              marketMedianDivine != null &&
              marketMedianDivine >= ce.div * 1.35,
          });
        } else if (annulOmen && annulPrice) {
          const ca = sumCost(annulOmen, annulPrice);
          steps.push({
            id: targetIsPrefix ? 'sinistral-annul' : 'dextral-annul',
            titleEn: targetIsPrefix ? 'Sinistral Annulment' : 'Dextral Annulment',
            titleFr: targetIsPrefix ? 'Annulation sénestre' : 'Annulation dextre',
            detailEn: targetIsPrefix
              ? 'Removes a Prefix cleanly to open crafting space while protecting Suffixes.'
              : 'Removes a Suffix cleanly to open crafting space while protecting Prefixes.',
            detailFr: targetIsPrefix
              ? 'Retire un Préfixe pour libérer un slot tout en protégeant vos Suffixes.'
              : 'Retire un Suffixe pour libérer un slot tout en protégeant vos Préfixes.',
            costExalted: ca.ex,
            costDivine: ca.div,
            currencySummary: formatCraftCostSummary(ca.ex, ca.div),
            recommended:
              ca.div !== null &&
              marketMedianDivine != null &&
              marketMedianDivine >= ca.div * 1.4,
          });
        }
      }
    }

    const explicitCount = parsed.mods.filter(
      (m) => m.kind === 'explicit' || m.kind === 'fractured' || m.kind === 'desecrated'
    ).length;
    const isLikelyFullModRare = (hasAdvanced && openTotal === 0) || explicitCount >= 6;
    if (
      (!hasAdvanced || openTotal === 0) &&
      (marketMedianDivine == null || marketMedianDivine < 1.2)
    ) {
      steps.push({
        id: 'vaal-corrupt',
        titleEn: 'Vaal Orb Corrupt',
        titleFr: 'Corruption (Orbe vaal)',
        detailEn: 'Budget finisher: chance for extra Rune Socket or Corrupted Implicit.',
        detailFr: 'Finition budget : chance de châsse de Rune bonus ou implicite corrompu.',
        costExalted: vaalPrice?.ex ?? null,
        costDivine: vaalPrice?.div ?? null,
        currencySummary: formatCraftCostSummary(vaalPrice?.ex ?? null, vaalPrice?.div ?? null),
        recommended: isLikelyFullModRare && (marketMedianDivine == null || marketMedianDivine < 0.6),
      });
    }
  }

  if (steps.length === 0) return null;

  const recommendedSteps = steps.filter((s) => s.recommended && s.costExalted !== null);
  recommendedSteps.sort((a, b) => (a.costExalted ?? Infinity) - (b.costExalted ?? Infinity));
  const cheapest = recommendedSteps[0] ?? steps.find((s) => s.costExalted !== null) ?? null;

  let marketCompareEn: string | undefined;
  let marketCompareFr: string | undefined;
  if (
    typeof marketMedianDivine === 'number' &&
    Number.isFinite(marketMedianDivine) &&
    marketMedianDivine > 0 &&
    cheapest?.costDivine !== null &&
    cheapest?.costDivine !== undefined
  ) {
    const costStr = formatCraftCostSummary(cheapest.costExalted, cheapest.costDivine);
    const mktStr = formatCraftCostSummary(marketMedianDivine * exPerDiv, marketMedianDivine);
    if (cheapest.costDivine <= marketMedianDivine * 0.45) {
      marketCompareEn = `Craft (${costStr}) vs Market (${mktStr}) — profitable slam`;
      marketCompareFr = `Craft (${costStr}) vs Marché (${mktStr}) — slam rentable`;
    } else if (cheapest.costDivine > marketMedianDivine * 0.9) {
      marketCompareEn = `Craft (${costStr}) > Market (${mktStr}) — cheaper to buy`;
      marketCompareFr = `Craft (${costStr}) > Marché (${mktStr}) — moins cher d’acheter`;
    }
  }

  return {
    eligible: true,
    headlineEn:
      openTotal > 0
        ? `${openTotal} open affix${openTotal > 1 ? 'es' : ''} — live Alva craft costs`
        : 'Live Alva finishing options',
    headlineFr:
      openTotal > 0
        ? `${openTotal} affixe${openTotal > 1 ? 's' : ''} libre${openTotal > 1 ? 's' : ''} — coûts craft Alva live`
        : 'Options de finition Alva live',
    cheapestRecommendedExalted: cheapest?.costExalted ?? null,
    cheapestRecommendedDivine: cheapest?.costDivine ?? null,
    marketCompareEn,
    marketCompareFr,
    steps: steps.slice(0, 6),
  };
}

function computeUpgradeScore(base: Pob2StatSnapshot, candidate: Pob2StatSnapshot): number {
  const num = (s: Pob2StatSnapshot, k: string) => {
    const v = s[k];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };
  const dpsKey =
    num(base, 'FullDPS') > 0
      ? 'FullDPS'
      : num(base, 'CombinedDPS') > 0
        ? 'CombinedDPS'
        : num(base, 'TotalDPS') > 0
          ? 'TotalDPS'
          : 'AverageDamage';
  let total = 0;
  for (const k of [dpsKey, 'TotalEHP']) {
    const b = num(base, k);
    if (b > 0) {
      total += ((num(candidate, k) / b) - 1) * 100;
    }
  }
  const fire = (Math.min(num(candidate, 'FireResist'), RESIST_CAP) - Math.min(num(base, 'FireResist'), RESIST_CAP)) * RESIST_WEIGHTS.fire;
  const cold = (Math.min(num(candidate, 'ColdResist'), RESIST_CAP) - Math.min(num(base, 'ColdResist'), RESIST_CAP)) * RESIST_WEIGHTS.cold;
  const light = (Math.min(num(candidate, 'LightningResist'), RESIST_CAP) - Math.min(num(base, 'LightningResist'), RESIST_CAP)) * RESIST_WEIGHTS.lightning;
  const chaos = (Math.min(num(candidate, 'ChaosResist'), RESIST_CAP) - Math.min(num(base, 'ChaosResist'), RESIST_CAP)) * RESIST_WEIGHTS.chaos;
  // Recalibrated MS weight: +15% MS (delta 0.15) = +4.5 pts (matches heuristic weight; never overpowers huge EHP losses)
  const ms = (num(candidate, 'MovementSpeedMod') - num(base, 'MovementSpeedMod')) * 30;
  const rawScore = total + fire + cold + light + chaos + ms;
  return Number.isFinite(rawScore) ? Number(rawScore.toFixed(2)) : 0;
}

export function buildSlotUpgradeTradeQuery(
  slot: SlotRating,
  stats: Pob2StatSnapshot,
  characterLevel: number,
  budgetDivine: number,
  exaltedPerDivine?: number | null
): Record<string, unknown> {
  const safeLv = Number.isFinite(characterLevel) ? Math.max(1, Math.min(100, Math.round(characterLevel))) : 80;
  const filters: Record<string, unknown> = {
    type_filters: {
      filters: {
        ...(slot.trade2Category ? { category: { option: slot.trade2Category } } : {}),
        rarity: { option: 'rare' },
      },
    },
    req_filters: {
      filters: {
        lvl: { max: safeLv },
      },
    },
  };

  if (Number.isFinite(budgetDivine) && budgetDivine > 0) {
    filters.trade_filters = {
      filters: {
        price:
          typeof exaltedPerDivine === 'number' && Number.isFinite(exaltedPerDivine) && exaltedPerDivine > 0
            ? { max: Math.max(1, Math.round(budgetDivine * exaltedPerDivine)) }
            : {
                option: 'divine',
                max: Math.max(0.01, Number(budgetDivine.toFixed(2))),
              },
      },
    };
  }

  const statFilters: Array<{ id: string; value?: { min: number } }> = [];
  const resNum = (v: number | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : 75);
  const fire = resNum(stats.FireResist);
  const cold = resNum(stats.ColdResist);
  const light = resNum(stats.LightningResist);
  const needEleRes = fire < 75 || cold < 75 || light < 75;
  const slotLower = slot.slot.toLowerCase();
  const isJewel = slotLower.includes('jewel');
  const isWeaponOrOffhand =
    slotLower.includes('weapon') ||
    slotLower.includes('offhand') ||
    slotLower.includes('quiver') ||
    slotLower.includes('focus') ||
    slotLower.includes('shield');
  const isCiEsBuild =
    typeof stats.Life === 'number' &&
    Number.isFinite(stats.Life) &&
    stats.Life <= 10 &&
    typeof stats.EnergyShield === 'number' &&
    Number.isFinite(stats.EnergyShield) &&
    stats.EnergyShield > 100;

  if (needEleRes && !isWeaponOrOffhand && !isJewel) {
    statFilters.push({
      id: 'pseudo.pseudo_total_elemental_resistance',
      value: { min: safeLv >= 65 ? 45 : 25 },
    });
  }
  if (slotLower.includes('boot')) {
    statFilters.push({
      id: 'pseudo.pseudo_increased_movement_speed',
      value: { min: safeLv >= 65 ? 25 : 15 },
    });
  } else if (!isWeaponOrOffhand && !isJewel && !isCiEsBuild) {
    statFilters.push({
      id: 'explicit.stat_3299347043',
      value: { min: safeLv >= 65 ? 70 : 40 },
    });
  }

  return {
    query: {
      status: { option: 'available' },
      filters,
      stats: [{ type: 'and', filters: statFilters }],
    },
    sort: { price: 'asc' },
  };
}

export function buildUpgradeAdvice(
  ratings: readonly SlotRating[],
  baseStats: Pob2StatSnapshot,
  characterLevel: number,
  league: string,
  budgetDivine = 2,
  alvaRates?: AlvaOverviewPayload['coreRates'] | null,
  locale: Trade2Locale = 'en',
  statWeights?: Pob2BuildStatWeights | null,
  focus: Pob2WeightFocus = 'balanced',
  equippedItems?: readonly Pob2EquippedItem[]
): UpgradeAdvice[] {
  const safeBudget = Number.isFinite(budgetDivine) && budgetDivine > 0 ? budgetDivine : 2;
  const lv = Number.isFinite(characterLevel) ? Math.max(1, Math.min(100, Math.round(characterLevel))) : 80;
  const nextBp = MOD_LEVEL_BREAKPOINTS.find((bp) => bp > lv && bp - lv <= 5);
  const safeStat = (k: string, fb: number) => {
    const v = baseStats[k];
    return typeof v === 'number' && Number.isFinite(v) ? v : fb;
  };
  const fireRes = safeStat('FireResist', 75);
  const coldRes = safeStat('ColdResist', 75);
  const lightRes = safeStat('LightningResist', 75);
  const chaosRes = safeStat('ChaosResist', 0);
  const resDeficitsEn: string[] = [];
  const resDeficitsFr: string[] = [];
  if (fireRes < RESIST_CAP) {
    resDeficitsEn.push(`Fire ${Math.round(fireRes)}/75%`);
    resDeficitsFr.push(`Feu ${Math.round(fireRes)}/75%`);
  }
  if (coldRes < RESIST_CAP) {
    resDeficitsEn.push(`Cold ${Math.round(coldRes)}/75%`);
    resDeficitsFr.push(`Froid ${Math.round(coldRes)}/75%`);
  }
  if (lightRes < RESIST_CAP) {
    resDeficitsEn.push(`Light ${Math.round(lightRes)}/75%`);
    resDeficitsFr.push(`Foudre ${Math.round(lightRes)}/75%`);
  }
  if (chaosRes < 35) {
    resDeficitsEn.push(`Chaos ${Math.round(chaosRes)}%`);
    resDeficitsFr.push(`Chaos ${Math.round(chaosRes)}%`);
  }
  const resDeficits = locale === 'fr' ? resDeficitsFr : resDeficitsEn;

  return ratings
    .filter((r) => !r.skipReason)
    .slice(0, 6)
    .map((slot) => {
      const slotLower = slot.slot.toLowerCase();
      const deficitPct = Math.max(0, 100 - slot.scorePct);
      const resUrgency =
        !slotLower.includes('weapon') &&
        (fireRes < 75 || coldRes < 75 || lightRes < 75)
          ? 12
          : 0;
      const estimatedGain = Number((deficitPct * 0.28 + resUrgency).toFixed(1));
      const waitLevels = nextBp ? nextBp - lv : 0;

      const exRate =
        alvaRates?.exaltedPerDivine && Number.isFinite(alvaRates.exaltedPerDivine) && alvaRates.exaltedPerDivine > 0
          ? alvaRates.exaltedPerDivine
          : null;
      const chaosRate =
        alvaRates?.chaosPerDivine && Number.isFinite(alvaRates.chaosPerDivine) && alvaRates.chaosPerDivine > 0
          ? alvaRates.chaosPerDivine
          : null;

      // Only advise waiting if slot isn't critically weak (< 40%) and a major mod tier breakpoint is ≤ 5 levels away
      const shouldWait = Boolean(nextBp) && slot.scorePct >= 40 && slot.scorePct < 75 && resUrgency === 0;
      const weighted = buildWeightedSlotUpgradeQuery(
        slot,
        baseStats,
        lv,
        league,
        safeBudget,
        statWeights,
        focus,
        locale,
        equippedItems,
        exRate
      );
      const useWeighted = weighted.topWeights.length >= 2;
      const priorityStats: string[] = useWeighted
        ? weighted.topWeights
            .slice(0, 3)
            .map((w) => (locale === 'fr' ? w.labelFr : w.labelEn))
        : [];
      if (priorityStats.length === 0) {
        if (slotLower.includes('weapon')) {
          priorityStats.push(
            locale === 'fr' ? 'DPS / +Niv. Aptitudes' : 'DPS / +All Skills',
            locale === 'fr' ? 'Vit. Attaque/Sort' : 'Attack/Cast Speed',
            'Crit'
          );
        } else {
          if (slotLower.includes('boot')) {
            priorityStats.push(locale === 'fr' ? 'Vitesse de déplacement' : 'Movement Speed');
          }
          priorityStats.push(locale === 'fr' ? 'Vie / Bouclier d’énergie' : 'Life / ES');
          if (resDeficits.length > 0) priorityStats.push(...resDeficits.slice(0, 2));
        }
      }

      const fallbackQuery = buildSlotUpgradeTradeQuery(slot, baseStats, lv, safeBudget, exRate);
      const host = SUPPORTED_TRADE2_LOCALES[locale]?.host ?? 'https://www.pathofexile.com';
      const tradeQuery = useWeighted ? weighted.tradeQuery : fallbackQuery;
      const apiQuery = useWeighted ? weighted.apiQuery : fallbackQuery;
      const tradeSearchUrl = useWeighted
        ? weighted.tradeSearchUrl
        : `${host}/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(
            JSON.stringify(fallbackQuery)
          )}`;

      return {
        slot: slot.slot,
        currentRating: slot,
        verdict: shouldWait ? 'wait' : 'buy_now',
        waitLevels: shouldWait ? waitLevels : 0,
        nextBreakpointLevel: nextBp ?? lv,
        estimatedScoreGain: estimatedGain,
        budgetDivine: safeBudget,
        budgetExalted: exRate ? Math.round(safeBudget * exRate) : null,
        budgetChaos: chaosRate ? Math.round(safeBudget * chaosRate) : null,
        priorityStats,
        reasonEn: shouldWait
          ? `Wait ${waitLevels} level(s) for Lv ${nextBp} mod tier breakpoint (current ${slot.scorePct}%).`
          : slot.scorePct < 40
            ? `Priority upgrade (${slot.scorePct}% score) — big gain available under ${safeBudget} Div.`
            : resUrgency > 0
              ? `Uncapped elemental resists (${resDeficitsEn.slice(0, 2).join(', ')}) — upgrade now.`
              : `No nearby tier breakpoint — safe to upgrade under ${safeBudget} Div.`,
        reasonFr: shouldWait
          ? `Attends ${waitLevels} niv. pour le palier de mods niv. ${nextBp} (actuel ${slot.scorePct} %).`
          : slot.scorePct < 40
            ? `Upgrade prioritaire (${slot.scorePct} %) — gros gain dispo sous ${safeBudget} Div.`
            : resDeficitsFr.length > 0 && resUrgency > 0
              ? `Résistances non capées (${resDeficitsFr.slice(0, 2).join(', ')}) — upgrade immédiat.`
              : `Aucun palier proche — upgrade rentable sous ${safeBudget} Div.`,
        tradeQuery,
        apiQuery,
        tradeSearchUrl,
        usedWeightedSum: useWeighted,
        usedLiveWeights: weighted.usedLiveWeights,
        weightedStats: weighted.topWeights.slice(0, 5),
      };
    });
}

// ============================================================
// Strict Numeric-Preserving Translation Verifier
// ============================================================

function mapUnicodeDecimalDigit(ch: string): string {
  const cp = ch.codePointAt(0);
  if (cp === undefined) return ch;
  if (cp >= 0xff10 && cp <= 0xff19) return String.fromCharCode(0x30 + (cp - 0xff10));
  if (cp >= 0x0660 && cp <= 0x0669) return String.fromCharCode(0x30 + (cp - 0x0660));
  if (cp >= 0x06f0 && cp <= 0x06f9) return String.fromCharCode(0x30 + (cp - 0x06f0));
  return ch;
}

function canonicalizeDecimalToken(raw: string, negative: boolean): string {
  const withLead = raw.startsWith('.') ? `0${raw}` : raw;
  const trimmedEnd = withLead.replace(/\.+$/, '');
  const [intRaw, fracRaw] = trimmedEnd.split('.');
  const intNorm = intRaw.replace(/^0+/, '') || '0';
  const fracNorm = fracRaw ? fracRaw.replace(/0+$/, '') : '';
  const isZero = intNorm === '0' && fracNorm.length === 0;
  const sign = negative && !isZero ? '-' : '';
  return fracNorm.length > 0 ? `${sign}${intNorm}.${fracNorm}` : `${sign}${intNorm}`;
}

function extractCanonicalNumbers(text: string): { nums: string[]; badToken?: string } {
  const norm = Array.from(
    text.replace(/[\u00A0\u202F]/g, ' ').replace(/[−–—]/g, '-'),
    mapUnicodeDecimalDigit
  ).join('');
  // Reject scientific notation to prevent `1e5` -> ["1","5"] bypasses
  if (/\d[eE][+-]?\d/.test(norm)) {
    return { nums: [], badToken: 'scientific_notation' };
  }
  const collapsed = normalizeEuNumbers(norm);

  const out: string[] = [];
  let idx = 0;
  while (idx < collapsed.length) {
    const ch = collapsed[idx];
    const leadDot = ch === '.' && idx + 1 < collapsed.length && /\d/.test(collapsed[idx + 1]);
    if (/\d/.test(ch) || leadDot) {
      const neg =
        idx > 0 &&
        collapsed[idx - 1] === '-' &&
        (idx < 2 || !/[A-Za-z0-9]/.test(collapsed[idx - 2]));
      let token = leadDot ? '0.' : '';
      if (leadDot) idx += 1;
      let seenDot = leadDot;
      while (idx < collapsed.length) {
        const c = collapsed[idx];
        if (/\d/.test(c)) {
          token += c;
          idx += 1;
        } else if (c === '.' && !seenDot && idx + 1 < collapsed.length && /\d/.test(collapsed[idx + 1])) {
          seenDot = true;
          token += '.';
          idx += 1;
        } else {
          break;
        }
      }
      out.push(canonicalizeDecimalToken(token, neg));
    } else {
      idx += 1;
    }
  }
  return { nums: out.sort() };
}

function diffMultisets(orig: string[], trans: string[]): { missing: string[]; extra: string[] } {
  const count = (arr: string[]) => {
    const map = new Map<string, number>();
    for (const v of arr) map.set(v, (map.get(v) ?? 0) + 1);
    return map;
  };
  const om = count(orig);
  const tm = count(trans);
  const missing: string[] = [];
  const extra: string[] = [];
  for (const [k, v] of om.entries()) {
    const diff = v - (tm.get(k) ?? 0);
    for (let i = 0; i < diff; i++) missing.push(k);
  }
  for (const [k, v] of tm.entries()) {
    const diff = v - (om.get(k) ?? 0);
    for (let i = 0; i < diff; i++) extra.push(k);
  }
  return { missing, extra };
}

/**
 * Strictly refuses any non-English item translation whose numeric values (including sign polarity,
 * decimal precision, and per-line mod pairing when line counts match) do not match 1:1.
 */
export function verifyTranslatedItemNumbers(
  originalText: string,
  translatedText: string
): { ok: boolean; missing: string[]; extra: string[] } {
  if (!originalText.trim() || !translatedText.trim()) {
    return { ok: false, missing: ['<empty>'], extra: [] };
  }
  const origLines = originalText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const transLines = translatedText.split(/\r?\n/).filter((l) => l.trim().length > 0);

  if (origLines.length === transLines.length) {
    const missing: string[] = [];
    const extra: string[] = [];
    for (let i = 0; i < origLines.length; i++) {
      const o = extractCanonicalNumbers(origLines[i]);
      const t = extractCanonicalNumbers(transLines[i]);
      if (o.badToken || t.badToken) {
        return {
          ok: false,
          missing: [o.badToken ?? ''].filter(Boolean),
          extra: [t.badToken ?? ''].filter(Boolean),
        };
      }
      const d = diffMultisets(o.nums, t.nums);
      missing.push(...d.missing);
      extra.push(...d.extra);
    }
    return { ok: missing.length === 0 && extra.length === 0, missing, extra };
  }

  const orig = extractCanonicalNumbers(originalText);
  const trans = extractCanonicalNumbers(translatedText);
  if (orig.badToken || trans.badToken) {
    return { ok: false, missing: [orig.badToken ?? ''].filter(Boolean), extra: [trans.badToken ?? ''].filter(Boolean) };
  }
  const { missing, extra } = diffMultisets(orig.nums, trans.nums);
  return { ok: missing.length === 0 && extra.length === 0, missing, extra };
}

export interface RawPob2CompareSlot {
  slot?: string;
  equipped?: string | null;
  stats?: Pob2StatSnapshot;
}

export interface RawPob2ComparePayload {
  ok?: boolean;
  source?: string;
  reason?: string;
  error?: string;
  buildName?: string;
  buildLevel?: number;
  weaponSet?: number;
  dpsStat?: string;
  itemName?: string;
  unsupportedMods?: string[];
  base?: Pob2StatSnapshot;
  slots?: RawPob2CompareSlot[];
}

/**
 * Converts a raw JSON payload returned by the Rust/Lua PoB2 headless bridge into
 * a strongly typed `Pob2ComparisonResult` with exact DPS / EHP / Life / ES / Res deltas
 * and a composite upgrade verdict sorted best-slot-first.
 */
export function enrichPob2Comparison(raw: RawPob2ComparePayload | null | undefined): Pob2ComparisonResult {
  const dpsStat: 'FullDPS' | 'CombinedDPS' = raw?.dpsStat === 'FullDPS' ? 'FullDPS' : 'CombinedDPS';
  if (!raw || raw.ok !== true) {
    return {
      ok: false,
      source: raw?.source === 'pob2_headless' ? 'pob2_headless' : 'fallback_deterministic',
      reason: raw?.error || raw?.reason || 'PoB2 comparison unavailable.',
      buildName: raw?.buildName,
      buildLevel: raw?.buildLevel,
      weaponSet: raw?.weaponSet,
      dpsStat,
      itemName: raw?.itemName || '',
      unsupportedMods: Array.isArray(raw?.unsupportedMods) ? raw.unsupportedMods : [],
      slots: [],
    };
  }

  const base = raw.base ?? {};
  const n = (s: Pob2StatSnapshot, k: string) => {
    const v = s[k];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };
  const effectiveDpsKey =
    n(base, dpsStat) > 0
      ? dpsStat
      : n(base, 'CombinedDPS') > 0
        ? 'CombinedDPS'
        : n(base, 'TotalDPS') > 0
          ? 'TotalDPS'
          : n(base, 'AverageDamage') > 0
            ? 'AverageDamage'
            : dpsStat;
  const baseDps = n(base, effectiveDpsKey);
  const baseEhp = n(base, 'TotalEHP');
  const baseLife = n(base, 'Life');
  const baseEs = n(base, 'EnergyShield');
  const baseFire = n(base, 'FireResist');
  const baseCold = n(base, 'ColdResist');
  const baseLight = n(base, 'LightningResist');
  const baseChaos = n(base, 'ChaosResist');
  const baseSpirit = n(base, 'Spirit');

  const slots: Pob2SlotComparison[] = (Array.isArray(raw.slots) ? raw.slots : [])
    .filter((s): s is Required<Pick<RawPob2CompareSlot, 'slot'>> & RawPob2CompareSlot =>
      typeof s?.slot === 'string' && s.slot.length > 0
    )
    .map((s) => {
      const st = s.stats ?? {};
      const dpsDelta = Number((n(st, effectiveDpsKey) - baseDps).toFixed(1));
      const dpsDeltaPct = baseDps > 0 ? Number((((n(st, effectiveDpsKey) - baseDps) / baseDps) * 100).toFixed(1)) : 0;
      const ehpDelta = Number((n(st, 'TotalEHP') - baseEhp).toFixed(0));
      const ehpDeltaPct = baseEhp > 0 ? Number((((n(st, 'TotalEHP') - baseEhp) / baseEhp) * 100).toFixed(1)) : 0;
      const lifeDelta = Math.round(n(st, 'Life') - baseLife);
      const esDelta = Math.round(n(st, 'EnergyShield') - baseEs);
      const fireResDelta = Math.round(n(st, 'FireResist') - baseFire);
      const coldResDelta = Math.round(n(st, 'ColdResist') - baseCold);
      const lightningResDelta = Math.round(n(st, 'LightningResist') - baseLight);
      const chaosResDelta = Math.round(n(st, 'ChaosResist') - baseChaos);
      const spiritDelta = Math.round(n(st, 'Spirit') - baseSpirit);
      const score = computeUpgradeScore(base, st);
      const verdict: Pob2SlotComparison['verdict'] =
        score > 1.5 ? 'upgrade' : score < -1.5 ? 'downgrade' : 'sidegrade';

      return {
        slot: s.slot,
        equipped: s.equipped ?? null,
        stats: st,
        dpsDelta,
        dpsDeltaPct,
        ehpDelta,
        ehpDeltaPct,
        lifeDelta,
        esDelta,
        fireResDelta,
        coldResDelta,
        lightningResDelta,
        chaosResDelta,
        spiritDelta,
        verdict,
        score,
      };
    })
    .sort((a, b) => b.score - a.score);

  return {
    ok: true,
    source: raw.source === 'fallback_deterministic' ? 'fallback_deterministic' : 'pob2_headless',
    reason: raw.reason,
    buildName: raw.buildName,
    buildLevel: raw.buildLevel,
    weaponSet: raw.weaponSet,
    dpsStat,
    itemName: raw.itemName || '',
    unsupportedMods: Array.isArray(raw.unsupportedMods) ? raw.unsupportedMods : [],
    base,
    slots,
  };
}

// ============================================================
// Deterministic Fallback Comparison (when PoB2 isn't installed)
// ============================================================

export function compareClipboardItemDeterministic(
  item: ParsedClipboardItem,
  equippedItems: readonly Pob2EquippedItem[]
): Pob2ComparisonResult {
  const cat = (item.tradeCategory || '').toLowerCase();
  const isRing = cat.includes('ring');
  const isWeapon = cat.startsWith('weapon.') || cat === 'weapon';
  const candidateDps = item.offense.totalDps ?? item.offense.q20TotalDps ?? 0;
  const candidateEs = item.defenses.energyShield ?? item.defenses.q20EnergyShield ?? 0;
  const candidateAr = item.defenses.armour ?? item.defenses.q20Armour ?? 0;
  const candidateEv = item.defenses.evasion ?? item.defenses.q20Evasion ?? 0;
  const candidateSpirit = item.spirit ?? 0;

  // Multi-locale deterministic stat extractor (EN/FR/DE/ES/RU/PT) for full non-PoB2 fallback accuracy
  const extractFallbackProfile = (modLines: readonly string[], rawText = '') => {
    let life = 0;
    let fireRes = 0;
    let coldRes = 0;
    let lightRes = 0;
    let chaosRes = 0;
    let moveSpeed = 0;
    let spirit = 0;
    let skillLevels = 0;
    let speed = 0;
    let crit = 0;

    for (const rawLine of modLines) {
      const clean = normalizeEuNumbers(rawLine, { normalizeDashes: true });
      const numM = /([-+]?\d+(?:\.\d+)?)/.exec(clean);
      const val = numM ? Number(numM[1]) : 0;
      if (!Number.isFinite(val)) continue;
      const low = clean.toLowerCase();
      if (
        /(?:^|[^\p{L}])(?:minions?|monsters?|enem(?:y|ies)|sbires?|monstres?|ennemis?|dienern?|gegnern?|esbirros?|monstruos?|enemigos?|lacaios?|monstros?|inimigos?)(?=$|[^\p{L}])|приспешн|монстр|враг/iu.test(
          low
        )
      ) {
        continue;
      }
      if (/to maximum life|[àa] la vie maximale|de vie maximale|zu maximalem leben|a la vida m[áa]xima|к максимуму здоровья|de vida m[áa]xima/i.test(low)) {
        life += val;
      } else if (/to all elemental resistances|[àa] toutes les r[ée]sistances [ée]l[ée]mentaires|zu allen elementarwiderst|a todas las resistencias elementales|ко всем сопротивлениям стихиям|a todas as resist[êe]ncias elementais/i.test(low)) {
        fireRes += val;
        coldRes += val;
        lightRes += val;
      } else {
        if (/to fire resistance|r[ée]sistance au feu|feuerwiderstand|resistencia al fuego|сопротивлению огню|resist[êe]ncia a fogo/i.test(low)) {
          fireRes += val;
        }
        if (/to cold resistance|r[ée]sistance au froid|k[äa]ltewiderstand|resistencia al hielo|сопротивлению холоду|resist[êe]ncia a gelo/i.test(low)) {
          coldRes += val;
        }
        if (/to lightning resistance|r[ée]sistance [àa] la foudre|blitzwiderstand|resistencia al rayo|сопротивлению молнии|resist[êe]ncia a raio/i.test(low)) {
          lightRes += val;
        }
        if (/to chaos resistance|r[ée]sistance au chaos|chaoswiderstand|resistencia al caos|сопротивлению хаосу|resist[êe]ncia a caos/i.test(low)) {
          chaosRes += val;
        }
      }
      const isReducedOrLess =
        /\b(?:reduced|less)\b|r[ée]duit|moins de|verringert|weniger|reducid[oa]|menor|уменьшен|меньше|reduzid[oa]/i.test(
          low
        );
      const signedVal = isReducedOrLess && val > 0 ? -val : val;
      if ((/\bmovement speed\b|vitesse de d[ée]placement|bewegungsgeschwindigkeit|velocidad de movimiento|скорост[^\n]{0,12}передвиж|velocidade de movimento/i.test(low)) && !/penalty|p[ée]nalit/i.test(low)) {
        moveSpeed += signedVal;
      }
      if (/\bto spirit\b|[àa] l'esprit|zu wille|al esp[íi]ritu|к духу|ao esp[íi]rito/i.test(low)) {
        spirit += signedVal;
      }
      if (/\bto level of (?:all )?[^.\n]{0,36}skills|au niveau de (?:toutes les )?[^.\n]{0,36}aptitude|stufe aller|al nivel de todas|к уровню всех|ao n[íi]vel de todas/i.test(low)) {
        skillLevels += val;
      }
      if (/\b(?:attack|cast) speed\b|vitesse d'(?:attaque|incantation)|(?:angriffs|zauber)geschwindigkeit|velocidad de (?:ataque|lanzamiento)|скорост[^\n]{0,12}(?:атаки|сотворения)|velocidade de (?:ataque|conjura)/i.test(low)) {
        speed += signedVal;
      }
      if (/\bcritical (?:hit |strike )?(?:chance|damage bonus|multiplier)\b|coups? critiques?|kritisch|cr[íi]tic|критич/i.test(low)) {
        crit += signedVal;
      }
    }

    const extractHeaderNum = (re: RegExp) => {
      const m = rawText.match(re);
      if (!m) return 0;
      const n = Number(m[1].replace(/[, \t\u00A0\u202F]/g, ''));
      return Number.isFinite(n) ? n : 0;
    };

    const ar = extractHeaderNum(/(?:^|\n)(?:Armour|Armure|R[üu]stung|Armadura|Броня)[ \t]*:[ \t]*([\d, \t\u00A0\u202F]+)/i);
    const ev = extractHeaderNum(/(?:^|\n)(?:Evasion Rating|Score d['’][ÉE]vasion|Ausweichwert|Evasi[óo]n|Уклонение|Evas[ãa]o)[ \t]*:[ \t]*([\d, \t\u00A0\u202F]+)/i);
    const es = extractHeaderNum(/(?:^|\n)(?:Energy Shield|Bouclier d['’][ée]nergie|Energieschild|Escudo de energ[íi]a|Энергетический щит|Escudo de Energia)[ \t]*:[ \t]*([\d, \t\u00A0\u202F]+)/i);
    const hdrSpirit = extractHeaderNum(/(?:^|\n)(?:Spirit|Esprit|Wille|Esp[íi]ritu|Дух|Esp[íi]rito)[ \t]*:[ \t]*([\d, \t\u00A0\u202F]+)/i);

    return {
      life,
      fireRes,
      coldRes,
      lightRes,
      chaosRes,
      moveSpeed,
      spirit: hdrSpirit > 0 ? hdrSpirit : spirit,
      skillLevels,
      speed,
      crit,
      ar,
      ev,
      es,
    };
  };

  const candProfile = extractFallbackProfile(item.mods.map((m) => m.text));
  const candidateLife = candProfile.life;

  const isTwoHandedWeapon =
    isWeapon &&
    (cat.includes('two') ||
      cat.includes('bow') ||
      cat.includes('staff') ||
      cat.includes('quarterstaff') ||
      cat.includes('warstaff'));

  const matchingSlots = equippedItems.filter((eq) => {
    const s = eq.slot.toLowerCase();
    if (isRing) return s.includes('ring');
    if (cat.includes('helmet')) return s.includes('helmet');
    if (cat.includes('chest')) return s.includes('body');
    if (cat.includes('gloves')) return s.includes('glove');
    if (cat.includes('boots')) return s.includes('boot');
    if (cat.includes('belt')) return s.includes('belt');
    if (cat.includes('amulet')) return s.includes('amulet');
    if (
      cat.includes('shield') ||
      cat.includes('focus') ||
      cat.includes('quiver') ||
      cat.includes('targe') ||
      cat.includes('buckler')
    ) {
      return (s.includes('weapon 2') || s.includes('offhand') || s.includes('shield') || s.includes('quiver')) && !s.includes('swap');
    }
    if (cat === 'jewel') return s.includes('jewel');
    if (isWeapon) {
      if (!s.includes('weapon') || s.includes('swap')) return false;
      if (s.includes('weapon 2')) {
        if (isTwoHandedWeapon) return false;
        if (/\b(quiver|shield|buckler|targe|focus)\b/i.test(eq.baseType)) return false;
      }
      return true;
    }
    return false;
  });

  const parseEqRangesAvg = (line: string): number => {
    let total = 0;
    const clean = normalizeEuNumbers(line, { normalizeDashes: true });
    for (const m of clean.matchAll(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/g)) {
      total += (Number(m[1]) + Number(m[2])) / 2;
    }
    return total;
  };

  const slots: Pob2SlotComparison[] = matchingSlots.map((eq) => {
    const eqDpsMatch = eq.rawText.match(/Total DPS:\s*([\d,]+(?:\.\d+)?)/i);
    let eqDps = eqDpsMatch ? Number(eqDpsMatch[1].replace(/,/g, '')) : 0;
    if (eqDps === 0 && isWeapon) {
      let dmgAvg = 0;
      for (const rawLine of eq.rawText.split(/\r?\n/)) {
        if (
          /^(?:Physical|Elemental|Fire|Cold|Lightning|Chaos)\s+Damage\s*:|^D[ée]g[âa]ts\s+(?:physiques|[ée]l[ée]mentaires|de feu|de froid|de foudre|de chaos)\s*:|^(?:Physischer|Elementar|Feuer|K[äa]lte|Blitz|Chaos)schaden\s*:|^Da[ñn]o\s+(?:f[íi]sico|elemental|de fuego|de hielo|de rayo|de caos)\s*:|^(?:Физический урон|Урон от стихий|Урон от огня|Урон от холода|Урон от молнии|Урон хаосом)\s*:|^Dano\s+(?:F[íi]sico|Elemental|de Fogo|de Gelo|de Raio|de Caos)\s*:/i.test(
            rawLine.trim()
          )
        ) {
          dmgAvg += parseEqRangesAvg(rawLine);
        }
      }
      const aps = eq.rawText.match(
        /(?:Attacks per Second|Attaques par seconde|Angriffe pro Sekunde|Ataques por segundo|Атак в секунду|Ataques por Segundo)\s*:\s*(\d+(?:[.,]\d+)?)/i
      );
      if (dmgAvg > 0 && aps) {
        const rate = Number(aps[1].replace(',', '.'));
        if (Number.isFinite(rate)) eqDps = dmgAvg * rate;
      }
    }
    const eqProfile = extractFallbackProfile([...eq.implicits, ...eq.mods], eq.rawText);
    const eqEs = eqProfile.es;
    const eqLife = eqProfile.life;

    const dpsDelta = isWeapon ? Number((candidateDps - eqDps).toFixed(1)) : 0;
    const dpsDeltaPct = isWeapon && eqDps > 0 ? Number((((candidateDps - eqDps) / eqDps) * 100).toFixed(1)) : 0;
    const esDelta = candidateEs - eqEs;
    const arDelta = candidateAr - eqProfile.ar;
    const evDelta = candidateEv - eqProfile.ev;
    const lifeDelta = candidateLife - eqLife;
    const fireResDelta = Math.round(candProfile.fireRes - eqProfile.fireRes);
    const coldResDelta = Math.round(candProfile.coldRes - eqProfile.coldRes);
    const lightningResDelta = Math.round(candProfile.lightRes - eqProfile.lightRes);
    const chaosResDelta = Math.round(candProfile.chaosRes - eqProfile.chaosRes);
    const spiritDelta = Math.round((candidateSpirit || candProfile.spirit) - eqProfile.spirit);
    const msDelta = candProfile.moveSpeed - eqProfile.moveSpeed;
    const skillDelta = candProfile.skillLevels - eqProfile.skillLevels;
    const speedDelta = candProfile.speed - eqProfile.speed;
    const critDelta = candProfile.crit - eqProfile.crit;

    const score =
      (isWeapon ? dpsDeltaPct : 0) +
      lifeDelta * 0.25 +
      esDelta * 0.15 +
      arDelta * 0.015 +
      evDelta * 0.015 +
      (fireResDelta + coldResDelta + lightningResDelta) * 0.22 +
      chaosResDelta * 0.3 +
      msDelta * 0.75 +
      spiritDelta * 0.35 +
      skillDelta * 8.0 +
      speedDelta * 0.45 +
      critDelta * 0.15;
    const verdict: Pob2SlotComparison['verdict'] =
      score > 3 ? 'upgrade' : score < -3 ? 'downgrade' : 'sidegrade';

    return {
      slot: eq.slot,
      equipped: eq.name,
      stats: {},
      dpsDelta,
      dpsDeltaPct,
      ehpDelta: 0,
      ehpDeltaPct: 0,
      lifeDelta,
      esDelta,
      fireResDelta,
      coldResDelta,
      lightningResDelta,
      chaosResDelta,
      spiritDelta,
      verdict,
      score: Number(score.toFixed(1)),
    };
  }).sort((a, b) => b.score - a.score);

  return {
    ok: true,
    source: 'fallback_deterministic',
    reason: 'Fallback deterministic item-stat diff (no active PoB2 headless build).',
    dpsStat: 'CombinedDPS',
    itemName: item.name,
    unsupportedMods: [],
    slots,
  };
}

// ============================================================
// Trade2 Upgrade Sniper — Synthesize PoB2 Item Text from /fetch Listing
// ============================================================

/**
 * Reconstructs valid English Path of Building 2 item clipboard text directly from a
 * GGG Trade2 `/fetch` listing so the Upgrade Sniper can compute exact `% DPS / % EHP`
 * via PoB2 headless (or deterministic fallback) with zero extra network calls.
 */
export function synthesizePob2ItemTextFromTrade2Listing(
  listing: Trade2ListingSummary,
  trade2Category?: string
): string | null {
  const baseType = (listing.baseType || '').trim();
  const hasAnyMods = Boolean(
    listing.explicitMods?.length ||
      listing.implicitMods?.length ||
      listing.enchantMods?.length ||
      listing.fracturedMods?.length ||
      listing.desecratedMods?.length ||
      listing.veiledMods?.length ||
      listing.runeMods?.length ||
      listing.grantedSkills?.length
  );
  if (!baseType || !hasAnyMods) return null;

  const rarity =
    listing.rarity === 'Unique' ||
    listing.rarity === 'Magic' ||
    listing.rarity === 'Normal' ||
    listing.rarity === 'Rare'
      ? listing.rarity
      : 'Rare';

  // Extract custom rare/unique title separately from baseType
  let title = (listing.itemName || '').trim();
  if (title.endsWith(baseType) && title.length > baseType.length) {
    title = title.slice(0, title.length - baseType.length).trim();
  }

  const sections: string[] = [];
  const headerLines: string[] = [];
  const itemClass = trade2CategoryToEnItemClass(trade2Category, 'pob2');
  if (itemClass) {
    headerLines.push(`Item Class: ${itemClass}`);
  }
  headerLines.push(`Rarity: ${rarity}`);
  if ((rarity === 'Rare' || rarity === 'Unique') && title && title !== baseType) {
    headerLines.push(title);
  }
  headerLines.push(baseType);
  sections.push(headerLines.join('\n'));

  const stripBracketMarkup = (mod: string) =>
    mod.replace(/\[([^|\]]+)\|([^\]]+)\]/g, '$2').replace(/\[([^\]]+)\]/g, '$1').trim();

  const propLines: string[] = [];
  if (listing.properties && listing.properties.length > 0) {
    for (const p of listing.properties) {
      const cleanName = stripBracketMarkup(p.name || '').replace(/:+\s*$/, '').trim();
      const cleanVal = stripBracketMarkup(p.value || '');
      if (cleanName && cleanVal) propLines.push(`${cleanName}: ${cleanVal}`);
    }
  }
  if (listing.grantedSkills && listing.grantedSkills.length > 0) {
    for (const gs of listing.grantedSkills) {
      const cleaned = stripBracketMarkup(gs);
      if (cleaned) propLines.push(cleaned);
    }
  }
  if (propLines.length > 0) {
    sections.push(propLines.join('\n'));
  }

  if (typeof listing.sockets === 'number' && listing.sockets > 0) {
    const count = Math.min(6, Math.max(1, Math.floor(listing.sockets)));
    sections.push(`Sockets: ${Array.from({ length: count }, () => 'S').join(' ')}`);
  }

  if (typeof listing.itemLevel === 'number' && listing.itemLevel > 0) {
    sections.push(`Item Level: ${listing.itemLevel}`);
  }

  const expandTaggedMods = (list: readonly string[] | undefined, suffix: string): string[] => {
    const out: string[] = [];
    const suffixLow = suffix.toLowerCase();
    for (const rawMod of list ?? []) {
      const cleaned = stripBracketMarkup(rawMod);
      if (!cleaned) continue;
      for (const line of cleaned.split(/\r?\n/)) {
        const t = line.trim();
        if (t) {
          out.push(suffix && !t.toLowerCase().endsWith(suffixLow) ? `${t} ${suffix}` : t);
        }
      }
    }
    return out;
  };

  const enchants = expandTaggedMods(listing.enchantMods, '(enchant)');
  if (enchants.length > 0) sections.push(enchants.join('\n'));

  const runes = expandTaggedMods(listing.runeMods, '(rune)');
  if (runes.length > 0) sections.push(runes.join('\n'));

  const implicits = expandTaggedMods(listing.implicitMods, '(implicit)');
  if (implicits.length > 0) sections.push(implicits.join('\n'));

  const explicits: string[] = [
    ...expandTaggedMods(listing.fracturedMods, '(fractured)'),
    ...expandTaggedMods(listing.explicitMods, ''),
    ...expandTaggedMods(listing.desecratedMods, '(desecrated)'),
    ...expandTaggedMods(listing.veiledMods, '(veiled)'),
  ];
  if (explicits.length > 0) sections.push(explicits.join('\n'));

  if (listing.corrupted) {
    sections.push('Corrupted');
  }

  return sections.join('\n--------\n');
}

export function computeSniperGainPerDivine(score: number, priceDivine: number): number {
  if (!Number.isFinite(score) || score <= 0) return 0;
  const safePrice = Number.isFinite(priceDivine) && priceDivine > 0 ? Math.max(0.05, priceDivine) : 1;
  return Number((score / safePrice).toFixed(1));
}

/** Each auto-scanned Upgrade Sniper pin is refreshed at most once per interval. */
const SNIPER_SCAN_INTERVAL_MS = 5 * 60 * 1000;
/** Absorbs timer drift (hidden windows wake about once a minute) and the scan's own duration. */
const SNIPER_SCAN_TOLERANCE_MS = 30 * 1000;

export interface SniperScheduleEntry {
  id: string;
  buildPath?: string;
  autoScanEnabled: boolean;
  lastScannedAt?: string;
}

/**
 * Picks the auto-scan pin of the active build that has waited longest, or `null` when none is due.
 * `lastAttemptMs` also spaces out scans that failed and therefore never updated `lastScannedAt`.
 */
export function pickDueSniperPin<T extends SniperScheduleEntry>(
  pins: readonly T[],
  activeBuildPath: string,
  nowMs: number,
  lastAttemptMs: ReadonlyMap<string, number>
): T | null {
  const lastRun = (pin: T): number => {
    const scanned = pin.lastScannedAt ? Date.parse(pin.lastScannedAt) : 0;
    // A timestamp from the future (clock moved back) must not block the pin
    return Math.max(
      ...[scanned, lastAttemptMs.get(pin.id) ?? 0].map((t) => (Number.isFinite(t) && t <= nowMs ? t : 0))
    );
  };
  let due: T | null = null;
  let dueLastRun = Infinity;
  for (const pin of pins) {
    if (!pin.autoScanEnabled || (pin.buildPath && pin.buildPath !== activeBuildPath)) continue;
    const last = lastRun(pin);
    if (nowMs - last < SNIPER_SCAN_INTERVAL_MS - SNIPER_SCAN_TOLERANCE_MS) continue;
    if (last < dueLastRun) {
      due = pin;
      dueLastRun = last;
    }
  }
  return due;
}
