/**
 * PoE2 Nexus — Build Audit, Level-Aware Gear Rating, Upgrade Advisor,
 * Verified Multi-Locale Translation Guard, and PoB2 Comparison Types.
 *
 * Pure deterministic TypeScript (zero network/OS deps) shared across
 * Desktop, Worker, and MCP Server.
 */

import type { ParsedClipboardItem } from './price-check.js';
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
  /light radius|on kill|per enemy killed|reflects?\s+\d|reduced attribute requirements|item rarity|rarity of items|stun threshold|charm charges|flask charges|gain\s+\d+(?:\.\d+)?\s+life per|gain\s+\d+(?:\.\d+)?\s+mana per/i;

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

export function classifyGearTier(ratio: number): GearRatingTier {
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
  if (isDownside && !/attribute requirements|mana cost|cooldown|duration/i.test(clean)) {
    return { line: clean, score: 0.05, measurable: true, category: 'low_impact' };
  }

  if (CORE_SKILL_RE.test(clean)) {
    return { line: clean, score: lead >= 2 ? 1.0 : 0.85, measurable: true, category: 'skill_level' };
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

export function inferTrade2CategoryForSlot(slot: string, baseType = ''): string | undefined {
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
  tradeSearchUrl: string;
}

export function computeUpgradeScore(base: Pob2StatSnapshot, candidate: Pob2StatSnapshot): number {
  const num = (s: Pob2StatSnapshot, k: string) => {
    const v = s[k];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };
  const dpsKey = num(base, 'FullDPS') > 0 ? 'FullDPS' : 'CombinedDPS';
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
  const ms = (num(candidate, 'MovementSpeedMod') - num(base, 'MovementSpeedMod')) * 100;
  const rawScore = total + fire + cold + light + chaos + ms;
  return Number.isFinite(rawScore) ? Number(rawScore.toFixed(2)) : 0;
}

export function buildSlotUpgradeTradeQuery(
  slot: SlotRating,
  stats: Pob2StatSnapshot,
  characterLevel: number,
  budgetDivine: number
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
        price: {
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
  locale: Trade2Locale = 'en'
): UpgradeAdvice[] {
  const safeBudget = Number.isFinite(budgetDivine) && budgetDivine > 0 ? budgetDivine : 2;
  const lv = Number.isFinite(characterLevel) ? Math.max(1, Math.min(100, Math.round(characterLevel))) : 80;
  const nextBp = MOD_LEVEL_BREAKPOINTS.find((bp) => bp > lv && bp - lv <= 5);
  const resDeficits: string[] = [];
  if ((baseStats.FireResist ?? 75) < RESIST_CAP) {
    resDeficits.push(`Fire ${Math.round(baseStats.FireResist ?? 0)}/75%`);
  }
  if ((baseStats.ColdResist ?? 75) < RESIST_CAP) {
    resDeficits.push(`Cold ${Math.round(baseStats.ColdResist ?? 0)}/75%`);
  }
  if ((baseStats.LightningResist ?? 75) < RESIST_CAP) {
    resDeficits.push(`Light ${Math.round(baseStats.LightningResist ?? 0)}/75%`);
  }
  if ((baseStats.ChaosResist ?? 0) < 35) {
    resDeficits.push(`Chaos ${Math.round(baseStats.ChaosResist ?? 0)}%`);
  }

  const host = SUPPORTED_TRADE2_LOCALES[locale]?.host ?? 'https://www.pathofexile.com';

  return ratings
    .filter((r) => !r.skipReason)
    .slice(0, 6)
    .map((slot) => {
      const slotLower = slot.slot.toLowerCase();
      const deficitPct = Math.max(0, 100 - slot.scorePct);
      const resUrgency =
        !slotLower.includes('weapon') &&
        ((baseStats.FireResist ?? 75) < 75 ||
          (baseStats.ColdResist ?? 75) < 75 ||
          (baseStats.LightningResist ?? 75) < 75)
          ? 12
          : 0;
      const estimatedGain = Number((deficitPct * 0.28 + resUrgency).toFixed(1));
      const waitLevels = nextBp ? nextBp - lv : 0;

      // Only advise waiting if slot isn't critically weak (< 40%) and a major mod tier breakpoint is ≤ 5 levels away
      const shouldWait = Boolean(nextBp) && slot.scorePct >= 40 && slot.scorePct < 75 && resUrgency === 0;
      const priorityStats: string[] = [];
      if (slotLower.includes('weapon')) {
        priorityStats.push('DPS / +All Skills', 'Attack/Cast Speed', 'Crit');
      } else {
        if (slotLower.includes('boot')) priorityStats.push('Movement Speed');
        priorityStats.push('Life / ES');
        if (resDeficits.length > 0) priorityStats.push(...resDeficits.slice(0, 2));
      }

      const tradeQuery = buildSlotUpgradeTradeQuery(slot, baseStats, lv, safeBudget);
      const tradeSearchUrl = `${host}/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(
        JSON.stringify(tradeQuery)
      )}`;

      const exRate =
        alvaRates?.exaltedPerDivine && Number.isFinite(alvaRates.exaltedPerDivine) && alvaRates.exaltedPerDivine > 0
          ? alvaRates.exaltedPerDivine
          : null;
      const chaosRate =
        alvaRates?.chaosPerDivine && Number.isFinite(alvaRates.chaosPerDivine) && alvaRates.chaosPerDivine > 0
          ? alvaRates.chaosPerDivine
          : null;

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
              ? `Uncapped elemental resists (${resDeficits.slice(0, 2).join(', ')}) — upgrade now.`
              : `No nearby tier breakpoint — safe to upgrade under ${safeBudget} Div.`,
        reasonFr: shouldWait
          ? `Attends ${waitLevels} niv. pour le palier de mods niv. ${nextBp} (actuel ${slot.scorePct} %).`
          : slot.scorePct < 40
            ? `Upgrade prioritaire (${slot.scorePct} %) — gros gain dispo sous ${safeBudget} Div.`
            : resDeficits.length > 0 && resUrgency > 0
              ? `Résistances non capées (${resDeficits.slice(0, 2).join(', ')}) — upgrade immédiat.`
              : `Aucun palier proche — upgrade rentable sous ${safeBudget} Div.`,
        tradeQuery,
        tradeSearchUrl,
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
  // Repeatedly collapse thousands groups (EN `1,234,567`, FR/RU `1 234 567`, DE/ES/PT `1.234.567`)
  let collapsed = norm;
  let prev = '';
  while (collapsed !== prev) {
    prev = collapsed;
    collapsed = collapsed
      .replace(/(\d)[, ](\d{3})(?!\d)/g, '$1$2')
      .replace(/(^|[^\d.])(\d{1,3})\.(\d{3})\.(\d{3})/g, '$1$2$3$4');
  }
  // Convert remaining EU decimal commas between digits (e.g. `1,5%`) to dot
  collapsed = collapsed.replace(/(\d),(\d)/g, '$1.$2');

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
  const baseDps = n(base, dpsStat);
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
      const dpsDelta = Number((n(st, dpsStat) - baseDps).toFixed(1));
      const dpsDeltaPct = baseDps > 0 ? Number((((n(st, dpsStat) - baseDps) / baseDps) * 100).toFixed(1)) : 0;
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
  const LIFE_LINE_RE = /([-+]?\d+(?:\.\d+)?)\s*(?:\([^)]+\))?\s*(?:to maximum life|[àa] la vie maximale|de vie maximale)/i;
  const candidateLife = item.mods
    .filter((m) => LIFE_LINE_RE.test(m.text))
    .reduce((sum, m) => {
      const lm = LIFE_LINE_RE.exec(m.text);
      return sum + (m.rollRange?.value ?? (lm ? Number(lm[1]) : 0));
    }, 0);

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
    if (isWeapon) return s.includes('weapon') && !s.includes('swap');
    return false;
  });

  const parseEqRangesAvg = (line: string): number => {
    let total = 0;
    const clean = line.replace(/(\d)[,\u00A0 ](\d{3})(?!\d)/g, '$1$2').replace(/(\d),(\d)/g, '$1.$2');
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
          /^(?:Physical|Elemental|Fire|Cold|Lightning|Chaos)\s+Damage\s*:|^D[ée]g[âa]ts\s+(?:physiques|[ée]l[ée]mentaires|de feu|de froid|de foudre|de chaos)\s*:/i.test(
            rawLine.trim()
          )
        ) {
          dmgAvg += parseEqRangesAvg(rawLine);
        }
      }
      const aps = eq.rawText.match(/(?:Attacks per Second|Attaques par seconde)\s*:\s*(\d+(?:[.,]\d+)?)/i);
      if (dmgAvg > 0 && aps) {
        const rate = Number(aps[1].replace(',', '.'));
        if (Number.isFinite(rate)) eqDps = dmgAvg * rate;
      }
    }
    const eqEsMatch = eq.rawText.match(/(?:Energy Shield|Bouclier d'[ée]nergie)\s*:\s*([\d, ]+)/i);
    const eqEs = eqEsMatch ? Number(eqEsMatch[1].replace(/[, ]/g, '')) : 0;
    const eqLife = eq.mods
      .filter((m) => LIFE_LINE_RE.test(m))
      .reduce((sum, m) => {
        const lm = LIFE_LINE_RE.exec(m);
        return sum + (lm ? Number(lm[1]) : 0);
      }, 0);

    const dpsDelta = isWeapon ? Number((candidateDps - eqDps).toFixed(1)) : 0;
    const dpsDeltaPct = isWeapon && eqDps > 0 ? Number((((candidateDps - eqDps) / eqDps) * 100).toFixed(1)) : 0;
    const esDelta = candidateEs - eqEs;
    const lifeDelta = candidateLife - eqLife;
    const score = (isWeapon ? dpsDeltaPct : 0) + lifeDelta * 0.25 + esDelta * 0.15;
    const verdict = score > 3 ? 'upgrade' : score < -3 ? 'downgrade' : 'sidegrade';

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
      fireResDelta: 0,
      coldResDelta: 0,
      lightningResDelta: 0,
      chaosResDelta: 0,
      spiritDelta: 0,
      verdict,
      score: Number(score.toFixed(1)),
    };
  });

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
