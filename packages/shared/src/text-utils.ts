/**
 * Shared internal text & category helpers used across PoE2 Nexus engines.
 * Not re-exported from package entrypoints — keeps normalization & Trade2 category
 * mappings strictly single-source-of-truth with zero cross-engine drift.
 */

/**
 * Normalizes Unicode spaces and EU/thousands number formatting without corrupting
 * 3-decimal European values like `0,125` (only collapses thousands separators when
 * the leading digit group starts with `[1-9]`).
 */
export function normalizeEuNumbers(
  raw: string,
  options?: { normalizeDashes?: boolean }
): string {
  let s = raw.replace(/[\u00A0\u202F]/g, ' ');
  if (options?.normalizeDashes) {
    s = s.replace(/[−–—]/g, '-');
  }
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s
      .replace(/(^|[^\d])([1-9]\d{0,2})[, ](\d{3})(?!\d)/g, '$1$2$3')
      .replace(/(^|[^\d.])([1-9]\d{0,2})\.(\d{3})\.(\d{3})/g, '$1$2$3$4');
  }
  return s.replace(/(\d),(\d)/g, '$1.$2');
}

const TRADE2_CATEGORY_TO_EN_CLASS: Readonly<Record<string, string>> = {
  'accessory.amulet': 'Amulets',
  'accessory.ring': 'Rings',
  'accessory.belt': 'Belts',
  'armour.chest': 'Body Armours',
  'armour.boots': 'Boots',
  'armour.gloves': 'Gloves',
  'armour.helmet': 'Helmets',
  'armour.shield': 'Shields',
  'armour.towershield': 'Tower Shields',
  'armour.targe': 'Targes',
  'armour.crestshield': 'Crest Shields',
  'armour.buckler': 'Bucklers',
  'armour.focus': 'Foci',
  'armour.quiver': 'Quivers',
  'weapon.bow': 'Bows',
  'weapon.crossbow': 'Crossbows',
  'weapon.claw': 'Claws',
  'weapon.dagger': 'Daggers',
  'weapon.flail': 'Flails',
  'weapon.oneaxe': 'One Hand Axes',
  'weapon.onemace': 'One Hand Maces',
  'weapon.onesword': 'One Hand Swords',
  'weapon.twoaxe': 'Two Hand Axes',
  'weapon.twomace': 'Two Hand Maces',
  'weapon.twosword': 'Two Hand Swords',
  'weapon.warstaff': 'Quarterstaves',
  'weapon.spear': 'Spears',
  'weapon.sceptre': 'Sceptres',
  'weapon.staff': 'Staves',
  'weapon.wand': 'Wands',
  'weapon.talisman': 'Talismans',
  'weapon.rod': 'Fishing Rods',
  'weapon.trap': 'Traps',
  jewel: 'Jewels',
  'flask.charm': 'Charms',
  'flask.life': 'Life Flasks',
  'flask.mana': 'Mana Flasks',
  'map.waystone': 'Waystones',
  'map.fragment': 'Map Fragments',
  'map.tablet': 'Tablets',
  'map.logbook': 'Expedition Logbooks',
  'map.breachstone': 'Breachstones',
  'map.barya': 'Trial Coins',
  'map.ultimatum': 'Inscribed Ultimatums',
  'map.bosskey': 'Pinnacle Keys',
  card: 'Divination Cards',
  'sanctum.relic': 'Relics',
  'gem.activegem': 'Skill Gems',
  'gem.supportgem': 'Support Gems',
  'gem.metagem': 'Meta Gems',
  'currency.omen': 'Omens',
  'currency.socketable': 'Socketable',
  'currency.rune': 'Runes',
  'currency.soulcore': 'Soul Cores',
  'currency.idol': 'Idols',
  currency: 'Stackable Currency',
};

const POB2_SHIELD_SUBCLASSES = new Set([
  'armour.towershield',
  'armour.targe',
  'armour.crestshield',
]);

/**
 * Resolves a Trade2 category ID to its canonical English PoE2 Item Class.
 * - `mode: 'filter'` preserves PoE2 `.filter` shield subclasses & non-equipment classes.
 * - `mode: 'pob2'` collapses shield subclasses to `'Shields'` and returns `undefined` for non-gear.
 */
export function trade2CategoryToEnItemClass(
  tradeCategory: string | undefined,
  mode: 'filter' | 'pob2' = 'filter'
): string | undefined {
  if (!tradeCategory) return undefined;
  if (mode === 'pob2') {
    if (POB2_SHIELD_SUBCLASSES.has(tradeCategory)) return 'Shields';
    if (
      tradeCategory.startsWith('map.') ||
      tradeCategory.startsWith('flask') ||
      tradeCategory.startsWith('gem.') ||
      tradeCategory.startsWith('currency') ||
      tradeCategory === 'card' ||
      tradeCategory === 'sanctum.relic'
    ) {
      return undefined;
    }
  }
  return Object.prototype.hasOwnProperty.call(TRADE2_CATEGORY_TO_EN_CLASS, tradeCategory)
    ? TRADE2_CATEGORY_TO_EN_CLASS[tradeCategory]
    : undefined;
}
