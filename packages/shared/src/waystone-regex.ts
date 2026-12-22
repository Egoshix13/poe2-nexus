/**
 * PoE2 1.0 Waystone Hazard Radar, Native Regex Builder (poe2.re-grade),
 * External Research Links (PoE2DB / PoE2Wiki / Craft of Exile 2),
 * and Bilingual EN/FR Endgame Cheat Sheets.
 */
import { resolveEnglishCatalogName } from './catalog.js';
import type { Locale } from './types.js';
import type { ParsedClipboardItem } from './price-check.js';
import type { Trade2Locale } from './build-audit.js';

export type RegexLocale = 'en' | 'fr' | 'de' | 'es' | 'ru' | 'pt';

export type BuildArchetypeId = 'balanced' | 'es_ci' | 'life_armour' | 'evasion' | 'hc_safe';
export type HazardLevel = 'fatal' | 'warn' | 'safe';

export interface WaystoneModDefinition {
  id: string;
  labelEn: string;
  labelFr: string;
  /** Short PoE2 in-game search token (<= 14 chars, safe inside "!a|b|c") */
  regexToken: string;
  /** Optional localized search tokens for FR/DE/ES/RU/PT game clients */
  tokensByLocale?: Partial<Record<RegexLocale, string>>;
  /** Regex matching EN / FR / DE / ES / RU / PT tooltip lines */
  matcher: RegExp;
  category: 'damage' | 'defense' | 'recovery' | 'curse' | 'ground';
  defaultSeverity: 'critical' | 'warning' | 'info';
  /** Archetypes for which this mod is FATAL by default */
  fatalFor: readonly BuildArchetypeId[];
  /** Archetypes for which this mod is mostly harmless */
  safeFor?: readonly BuildArchetypeId[];
}

export const WAYSTONE_MOD_CATALOG: readonly WaystoneModDefinition[] = [
  {
    id: 'ele_pen',
    labelEn: 'Monsters Penetrate Elemental Resistances',
    labelFr: 'Pénétration des résistances élémentaires',
    regexToken: 'penetr',
    tokensByLocale: { fr: 'pénètr', de: 'durchdring', es: 'penetr', ru: 'пробива', pt: 'penetr' },
    matcher: /penetrat(?:e|ing)[^.\n]{0,40}(?:elemental|resistance)|p[ée]n[èe]trent[^.\n]{0,40}r[ée]sistance|durchdringen[^.\n]{0,40}widerst|penetran[^.\n]{0,40}resist|пробивают[^.\n]{0,40}сопротивл|penetram[^.\n]{0,40}resist/i,
    category: 'damage',
    defaultSeverity: 'critical',
    fatalFor: ['balanced', 'es_ci', 'life_armour', 'evasion', 'hc_safe'],
  },
  {
    id: 'minus_max_res',
    labelEn: '-X% to Maximum Player Resistances',
    labelFr: '-X% aux résistances maximales',
    regexToken: 'aximum res',
    tokensByLocale: { fr: 'résistances max', de: 'maximalen wid', es: 'resistencias máx', ru: 'макс.*сопротив', pt: 'resistências máx' },
    matcher: /(?:-\d+%|players?[^.\n]{0,24})[^.\n]{0,24}maximum[^.\n]{0,20}resistances?|(?:-\d+\s*%|joueurs?[^.\n]{0,24})[^.\n]{0,24}r[ée]sistances? maximales?|(?:-\d+%|spieler)[^.\n]{0,24}maximalen[^.\n]{0,20}widerst|-\d+%[^.\n]{0,24}(?:resistencias? m[áa]ximas?|макс[^\n]{0,20}сопротивл|resist[êe]ncias? m[áa]ximas?)/i,
    category: 'defense',
    defaultSeverity: 'critical',
    fatalFor: ['balanced', 'es_ci', 'life_armour', 'evasion', 'hc_safe'],
  },
  {
    id: 'less_recovery',
    labelEn: 'Less Recovery Rate of Life & Energy Shield',
    labelFr: 'Taux de récupération de Vie / ES réduit',
    regexToken: 'ecovery',
    tokensByLocale: { fr: 'récupération', de: 'erholungsrate', es: 'recuperación', ru: 'восстановлен', pt: 'recuperação' },
    matcher: /less recovery rate|cannot regenerate|taux de r[ée]cup[ée]ration|ne peuvent pas r[ée]g[ée]n[ée]rer|weniger erholungsrate|menor tasa de recuperaci[óo]n|меньше скорость восстановления|menor taxa de recupera[çc][ãa]o/i,
    category: 'recovery',
    defaultSeverity: 'critical',
    fatalFor: ['balanced', 'es_ci', 'life_armour', 'hc_safe'],
  },
  {
    id: 'temp_chains',
    labelEn: 'Players are Cursed with Temporal Chains',
    labelFr: 'Maudit par Chaînes temporelles',
    regexToken: 'temporal',
    tokensByLocale: { fr: 'chaînes temp', de: 'zeitliche ket', es: 'cadenas temp', ru: 'путы времени', pt: 'correntes temp' },
    matcher: /temporal chains|cha[îi]nes temporelles|zeitliche ketten|cadenas temporales|путы времени|correntes temporais/i,
    category: 'curse',
    defaultSeverity: 'critical',
    fatalFor: ['balanced', 'evasion', 'hc_safe'],
  },
  {
    id: 'ele_weakness',
    labelEn: 'Players are Cursed with Elemental Weakness',
    labelFr: 'Maudit par Faiblesse élémentaire',
    regexToken: 'elemental w',
    tokensByLocale: { fr: 'faiblesse élém', de: 'elementarschw', es: 'debilidad elem', ru: 'уязвимость к стих', pt: 'fraqueza elem' },
    matcher: /elemental weakness|faiblesse [ée]l[ée]mentaire|elementarschw[äa]che|debilidad elemental|уязвимость к стихиям|fraqueza elemental/i,
    category: 'curse',
    defaultSeverity: 'warning',
    fatalFor: ['hc_safe'],
  },
  {
    id: 'enfeeble',
    labelEn: 'Players are Cursed with Enfeeble',
    labelFr: 'Maudit par Affaiblissement',
    regexToken: 'enfeeb',
    tokensByLocale: { fr: 'affaibliss', de: 'entkräft', es: 'debilitam', ru: 'слабост', pt: 'enfraquec' },
    matcher: /enfeeble|affaiblissement|entkr[äa]ftung|debilitamiento|слабость|enfraquecimento/i,
    category: 'curse',
    defaultSeverity: 'warning',
    fatalFor: [],
  },
  {
    id: 'crit_multi',
    labelEn: 'Monster Critical Hit Chance & Bonus',
    labelFr: 'Coups critiques & dégâts critiques monstres',
    regexToken: 'crit',
    tokensByLocale: { fr: 'critique', de: 'kritisch', es: 'crític', ru: 'критич', pt: 'crític' },
    matcher: /monsters?[^.\n]{0,32}critical|critical hit chance[^.\n]{0,40}bonus|coups? critiques?[^.\n]{0,32}monstres?|monster[^.\n]{0,32}kritisch|monstruos[^.\n]{0,32}cr[íi]tic|монстры[^.\n]{0,32}критич|monstros[^.\n]{0,32}cr[íi]tic/i,
    category: 'damage',
    defaultSeverity: 'critical',
    fatalFor: ['evasion', 'hc_safe'],
  },
  {
    id: 'extra_chaos',
    labelEn: 'Monsters gain % Damage as Extra Chaos',
    labelFr: 'Dégâts de Chaos supplémentaires',
    regexToken: 'as extra ch',
    tokensByLocale: { fr: 'chaos suppl', de: 'zusätzlichen chaos', es: 'caos adicional', ru: 'доп.*хаосом', pt: 'caos extra' },
    matcher: /extra chaos damage|d[ée]g[âa]ts de chaos suppl[ée]mentaires|zus[äa]tzlichen chaosschaden|da[ñn]o de caos adicional|дополнительн[^\n]{0,20}урон[^\n]{0,16}хаос|dano de caos extra/i,
    category: 'damage',
    defaultSeverity: 'critical',
    fatalFor: ['life_armour', 'evasion', 'hc_safe'],
    safeFor: ['es_ci'],
  },
  {
    id: 'extra_fire',
    labelEn: 'Monsters gain % Damage as Extra Fire',
    labelFr: 'Dégâts de Feu supplémentaires',
    regexToken: 'as extra f',
    tokensByLocale: { fr: 'feu suppl', de: 'zusätzlichen feuer', es: 'fuego adicional', ru: 'доп.*огн', pt: 'fogo extra' },
    matcher: /extra fire damage|d[ée]g[âa]ts de feu suppl[ée]mentaires|zus[äa]tzlichen feuerschaden|da[ñn]o de fuego adicional|дополнительн[^\n]{0,20}урон[^\n]{0,16}огн|dano de fogo extra/i,
    category: 'damage',
    defaultSeverity: 'warning',
    fatalFor: ['hc_safe'],
  },
  {
    id: 'extra_cold',
    labelEn: 'Monsters gain % Damage as Extra Cold',
    labelFr: 'Dégâts de Froid supplémentaires',
    regexToken: 'as extra co',
    tokensByLocale: { fr: 'froid suppl', de: 'zusätzlichen kälte', es: 'hielo adicional', ru: 'доп.*холод', pt: 'gelo extra' },
    matcher: /extra cold damage|d[ée]g[âa]ts de froid suppl[ée]mentaires|zus[äa]tzlichen k[äa]lteschaden|da[ñn]o de hielo adicional|дополнительн[^\n]{0,20}урон[^\n]{0,16}холод|dano de gelo extra/i,
    category: 'damage',
    defaultSeverity: 'warning',
    fatalFor: ['hc_safe'],
  },
  {
    id: 'extra_lightning',
    labelEn: 'Monsters gain % Damage as Extra Lightning',
    labelFr: 'Dégâts de Foudre supplémentaires',
    regexToken: 'as extra l',
    tokensByLocale: { fr: 'foudre suppl', de: 'zusätzlichen blitz', es: 'rayo adicional', ru: 'доп.*молни', pt: 'raio extra' },
    matcher: /extra lightning damage|d[ée]g[âa]ts de foudre suppl[ée]mentaires|zus[äa]tzlichen blitzschaden|da[ñn]o de rayo adicional|дополнительн[^\n]{0,20}урон[^\n]{0,16}молни|dano de raio extra/i,
    category: 'damage',
    defaultSeverity: 'warning',
    fatalFor: ['hc_safe'],
  },
  {
    id: 'burning_ground',
    labelEn: 'Patches of Burning Ground',
    labelFr: 'Zones de Sol enflammé',
    regexToken: 'burning g',
    tokensByLocale: { fr: 'sol enflamm', de: 'brennender bod', es: 'suelo ardient', ru: 'горящая земл', pt: 'solo ardente' },
    matcher: /burning ground|sol enflamm[ée]|brennender boden|suelo ardiente|горящая земля|solo ardente/i,
    category: 'ground',
    defaultSeverity: 'critical',
    fatalFor: ['es_ci', 'hc_safe'],
  },
  {
    id: 'chilled_ground',
    labelEn: 'Patches of Chilled Ground',
    labelFr: 'Zones de Sol glacé',
    regexToken: 'chilled g',
    tokensByLocale: { fr: 'sol glac', de: 'unterkühlter bod', es: 'suelo helado', ru: 'ледяная земл', pt: 'solo gélido' },
    matcher: /chilled ground|sol glac[ée]|unterk[üu]hlter boden|suelo helado|ледяная земля|solo g[ée]lido/i,
    category: 'ground',
    defaultSeverity: 'warning',
    fatalFor: [],
  },
  {
    id: 'shocked_ground',
    labelEn: 'Patches of Shocked Ground',
    labelFr: 'Zones de Sol électrifié',
    regexToken: 'shocked g',
    tokensByLocale: { fr: 'sol électrif', de: 'geschockter bod', es: 'suelo electr', ru: 'наэлектриз', pt: 'solo eletriz' },
    matcher: /shocked ground|sol [ée]lectrifi[ée]|geschockter boden|suelo electrificado|наэлектризованная земля|solo eletrizado/i,
    category: 'ground',
    defaultSeverity: 'warning',
    fatalFor: ['hc_safe'],
  },
  {
    id: 'extra_proj',
    labelEn: 'Monsters fire additional Projectiles',
    labelFr: 'Projectiles supplémentaires des monstres',
    regexToken: 'projectil',
    tokensByLocale: { fr: 'projectil', de: 'projektil', es: 'proyectil', ru: 'снаряд', pt: 'projét' },
    matcher: /additional projectiles?|projectiles? suppl[ée]mentaires?|zus[äa]tzliche projektile|proyectiles adicionales|дополнительн[^\n]{0,16}снаряд|proj[ée]teis adicionais/i,
    category: 'damage',
    defaultSeverity: 'warning',
    fatalFor: ['hc_safe'],
  },
  {
    id: 'monster_speed',
    labelEn: 'Increased Monster Attack / Cast / Move Speed',
    labelFr: 'Vitesse accrue des monstres',
    regexToken: 'cast and m',
    tokensByLocale: { fr: 'incantation et', de: 'zauber- und bew', es: 'lanzamiento y m', ru: 'сотворения и пер', pt: 'conjuração e m' },
    matcher: /attack,?\s*cast and movement speed|vitesse d'attaque[^.\n]{0,40}d[ée]placement|angriffs-, zauber- und bewegungsgeschwindigkeit|velocidad de ataque[^.\n]{0,40}movimiento|скорость атаки[^.\n]{0,40}передвижения|velocidade de ataque[^.\n]{0,40}movimento/i,
    category: 'damage',
    defaultSeverity: 'warning',
    fatalFor: ['hc_safe'],
  },
  {
    id: 'poison_hit',
    labelEn: 'Monsters Poison on Hit',
    labelFr: 'Monstres empoisonnent à l’impact',
    regexToken: 'poison on',
    tokensByLocale: { fr: 'empoisonn', de: 'vergiften bei', es: 'envenenan al', ru: 'отравляют при', pt: 'envenenam ao' },
    matcher: /poison on hit|empoisonnent|vergiften bei treffer|envenenan al golpear|отравляют при попадании|envenenam ao acertar/i,
    category: 'damage',
    defaultSeverity: 'warning',
    fatalFor: [],
    safeFor: ['es_ci'],
  },
  {
    id: 'bleed_hit',
    labelEn: 'Monsters inflict Bleeding on Hit',
    labelFr: 'Monstres infligent Saignement',
    regexToken: 'bleed',
    tokensByLocale: { fr: 'saignement', de: 'blutung', es: 'sangrado', ru: 'кровотечен', pt: 'sangramento' },
    matcher: /bleeding on hit|saignement|blutung bei treffer|sangrado al golpear|кровотечение при попадании|sangramento ao acertar/i,
    category: 'damage',
    defaultSeverity: 'warning',
    fatalFor: [],
  },
  {
    id: 'ailment_thresh',
    labelEn: 'Reduced Player Stun / Elemental Ailment Threshold',
    labelFr: 'Seuil d’étourdissement / altérations joueur réduit',
    regexToken: 'threshold',
    tokensByLocale: { fr: 'seuil d', de: 'schwelle', es: 'umbral de', ru: 'порог оглуш', pt: 'limiar de' },
    // Strictly require player-scoped or negative phrasing so "Monsters have +60% increased Stun Threshold" NEVER false-triggers!
    matcher: /(?:players?[^.\n]{0,40}(?:less|reduced)|(?:less|reduced)\s+(?:player\s+)?)(?:(?:stun|elemental ailment|ailment)[^.\n]{0,20})?threshold|les joueurs[^.\n]{0,40}seuil d'(?:[ée]tourdissement|alt[ée]ration)|seuil d'(?:[ée]tourdissement|alt[ée]ration)[^.\n]{0,24}r[ée]duit|spieler[^.\n]{0,36}(?:bet[äa]ubungs|beeintr[äa]chtigungs)schwelle|(?:los )?jugadores[^.\n]{0,40}(?:menor|reducid[oa])[^.\n]{0,24}umbral|umbral de (?:aturdimiento|estado alterado)[^.\n]{0,24}reducid|(?:у )?игроков[^.\n]{0,40}(?:меньше|снижен)[^.\n]{0,24}порог|порог (?:оглушения|состоян)[^.\n]{0,24}(?:меньше|снижен)|(?:os )?jogadores[^.\n]{0,40}(?:menor|reduzid[oa])[^.\n]{0,24}limiar|limiar de (?:atordoamento|afec[çc][ãa]o)[^.\n]{0,24}reduzid/i,
    category: 'defense',
    defaultSeverity: 'warning',
    fatalFor: ['es_ci'],
  },
  {
    id: 'less_armour',
    labelEn: 'Players have less Armour',
    labelFr: 'Armure des joueurs réduite',
    regexToken: 'less arm',
    tokensByLocale: { fr: 'armure réduite', de: 'weniger rüst', es: 'menos armad', ru: 'меньше брон', pt: 'menos armad' },
    matcher: /less armour|armure r[ée]duite|weniger r[üu]stung|menos armadura|меньше брони/i,
    category: 'defense',
    defaultSeverity: 'warning',
    fatalFor: ['life_armour'],
    safeFor: ['es_ci', 'evasion'],
  },
  {
    id: 'less_evasion',
    labelEn: 'Players have less Evasion',
    labelFr: 'Évasion des joueurs réduite',
    regexToken: 'less eva',
    tokensByLocale: { fr: 'évasion réduite', de: 'weniger ausweich', es: 'menos evas', ru: 'меньше уклон', pt: 'menos evas' },
    matcher: /less evasion|[ée]vasion r[ée]duite|weniger ausweichwert|menos evasi[óo]n|меньше уклонения|menos evas[ãa]o/i,
    category: 'defense',
    defaultSeverity: 'warning',
    fatalFor: ['evasion'],
    safeFor: ['life_armour', 'es_ci'],
  },
  {
    id: 'monster_ele_res',
    labelEn: 'Monsters have +% Elemental Resistances',
    labelFr: 'Monstres +X% Résistances Élémentaires',
    regexToken: 'monster.*res',
    tokensByLocale: { fr: 'monstres.*résist', de: 'monster.*widerst', es: 'monstruos.*resist', ru: 'монстры.*сопротив', pt: 'monstros.*resist' },
    matcher: /monsters? have[^.\n]{0,32}elemental resistances?|monstres? ont[^.\n]{0,32}r[ée]sistances?|monster haben[^.\n]{0,32}widerst|monstruos tienen[^.\n]{0,32}resist|монстры имеют[^.\n]{0,32}сопротив|monstros t[êe]m[^.\n]{0,32}resist/i,
    category: 'defense',
    defaultSeverity: 'info',
    fatalFor: [],
  },
];

export const BUILD_ARCHETYPES: readonly {
  id: BuildArchetypeId;
  labelEn: string;
  labelFr: string;
  short: string;
}[] = [
  { id: 'balanced', labelEn: 'Balanced (Softcore)', labelFr: 'Équilibré (SC)', short: 'BAL' },
  { id: 'es_ci', labelEn: 'ES / Chaos Inoculation', labelFr: 'ES / CI (Imm. Chaos)', short: 'ES·CI' },
  { id: 'life_armour', labelEn: 'Life / Armour', labelFr: 'Vie / Armure', short: 'AR' },
  { id: 'evasion', labelEn: 'Evasion / Glass Cannon', labelFr: 'Évasion / Crit', short: 'EVA' },
  { id: 'hc_safe', labelEn: 'Hardcore Ultra-Safe', labelFr: 'Hardcore Sécurité', short: 'HC' },
];

export interface WaystoneHazardHit {
  modId: string;
  labelEn: string;
  labelFr: string;
  line: string;
  level: HazardLevel;
  category: WaystoneModDefinition['category'];
}

export interface WaystoneJuiceStats {
  tier?: number;
  waystoneDropPct?: number;
  itemRarityPct?: number;
  itemQuantityPct?: number;
  packSizePct?: number;
  rareMonstersPct?: number;
  revives?: number;
}

export interface WaystoneEvaluation {
  isWaystone: boolean;
  verdict: 'safe' | 'caution' | 'rippy';
  safetyScore: number; // 0-100
  fatalHits: WaystoneHazardHit[];
  warnHits: WaystoneHazardHit[];
  safeNotes: WaystoneHazardHit[];
  juice: WaystoneJuiceStats;
}

export function getDefaultFatalIdsForArchetype(archetype: BuildArchetypeId): string[] {
  return WAYSTONE_MOD_CATALOG.filter((m) => m.fatalFor.includes(archetype)).map((m) => m.id);
}

function isWaystoneOrTabletItem(parsed: ParsedClipboardItem): boolean {
  const cls = parsed.itemClass.toLowerCase();
  return (
    parsed.tradeCategory === 'map.waystone' ||
    parsed.tradeCategory === 'map.tablet' ||
    cls.includes('waystone') ||
    cls.includes('pierre de voie') ||
    cls.includes('pierres de voie') ||
    cls.includes('pierre de téléportation') ||
    cls.includes('pierres de téléportation') ||
    cls.includes('tablet') ||
    cls.includes('tablette') ||
    parsed.waystoneTier !== undefined
  );
}

/**
 * Evaluate a Waystone or Tablet in < 1ms against build-specific fatal hazards + juice metrics.
 */
export function evaluateWaystoneItem(
  parsed: ParsedClipboardItem,
  archetype: BuildArchetypeId = 'balanced',
  customFatalIds?: readonly string[]
): WaystoneEvaluation {
  const isWaystone = isWaystoneOrTabletItem(parsed);
  if (!isWaystone) {
    return {
      isWaystone: false,
      verdict: 'safe',
      safetyScore: 100,
      fatalHits: [],
      warnHits: [],
      safeNotes: [],
      juice: {},
    };
  }

  const NOTE_PREFIX_RE = /^(?:Note|Notiz|Nota|Примечание|메모)\s*:/i;
  const HEADER_META_PREFIX_RE =
    /^(?:Item Class|Rarity|Classe d'objet|Rareté|Gegenstandsklasse|Seltenheit|Clase de objeto|Rareza|Класс предмета|Редкость|Classe do Item|Raridade|아이템 종류|아이템 희귀도|Note|Notiz|Nota|Примечание|메모)\s*:/i;

  const fatalSet = new Set(customFatalIds ?? getDefaultFatalIdsForArchetype(archetype));
  // Split sections once and exclude localized Note sections from both juice & hazard extraction
  const sections = parsed.raw.split(/\n-{5,}\n/);
  const nonNoteLines = sections.flatMap((s) => {
    const secLines = s
      .split('\n')
      .map((l) => l.replace(/[\u2018\u2019]/g, "'").trim())
      .filter(Boolean);
    if (secLines.length === 0 || NOTE_PREFIX_RE.test(secLines[0])) return [];
    return secLines;
  });

  const juice: WaystoneJuiceStats = {
    tier: parsed.waystoneTier,
  };

  for (const line of nonNoteLines) {
    const wsDrop =
      /(?:Waystone Drop Chance|Chances d'obtention de Pierres de (?:voie|t[ée]l[ée]portation)|Wegstein-Beutechance|Probabilidad de (?:bot[íi]n|obtenci[óo]n) de piedras? de v[íi]a|Шанс выпадения путевых камней|Chance de queda de pedras de via)\s*:\s*\+?(\d+)%/i.exec(
        line
      );
    if (wsDrop) juice.waystoneDropPct = Number(wsDrop[1]);

    const rarity =
      /(?:Item Rarity|Raret[ée] des objets|Gegenstandsseltenheit|Rareza de objetos|Редкость предметов|Raridade de itens)\s*:\s*\+?(\d+)%/i.exec(
        line
      );
    if (rarity) juice.itemRarityPct = Number(rarity[1]);

    const qty =
      /(?:Item Quantity|Quantit[ée] des objets|Gegenstandsmenge|Cantidad de objetos|Количество предметов|Quantidade de itens)\s*:\s*\+?(\d+)%/i.exec(
        line
      );
    if (qty) juice.itemQuantityPct = Number(qty[1]);

    const pack =
      /(?:Monster Pack Size|Taille des groupes de monstres|Monstergruppengr[öo](?:ß|ss)e|Tama[ñn]o de grupos?(?: de monstruos)?|Размер групп монстров|Tamanho do grupo(?: de monstros)?)\s*:\s*\+?(\d+)%/i.exec(
        line
      );
    if (pack) juice.packSizePct = Number(pack[1]);

    const rareM =
      /(?:Rare Monsters|Monstres rares|Seltene Monster|Monstruos raros|Редкие монстры|Monstros raros)\s*:\s*\+?(\d+)%|(\d+)%\s+(?:increased number of Rare Monsters|d'augmentation du nombre de monstres rares)/i.exec(
        line
      );
    if (rareM) juice.rareMonstersPct = Number(rareM[1] || rareM[2]);

    const rev =
      /(?:Revives Available|R[ée]surrections disponibles|Wiederbelebungen verf[üu]gbar|Reanimaciones disponibles|Доступно возрождений|Ressurrei[çc][õo]es dispon[íi]veis)\s*:\s*(\d+)/i.exec(
        line
      );
    if (rev) juice.revives = Number(rev[1]);
  }

  const fatalHits: WaystoneHazardHit[] = [];
  const warnHits: WaystoneHazardHit[] = [];
  const safeNotes: WaystoneHazardHit[] = [];
  const matchedIds = new Set<string>();

  // Skip item header & Note/meta sections so titles or player notes never false-trigger hazards!
  const bodyLines = sections
    .slice(1)
    .flatMap((s) => {
      const secLines = s
        .split('\n')
        .map((l) => l.replace(/[\u2018\u2019]/g, "'").trim())
        .filter(Boolean);
      if (secLines.length === 0) return [];
      if (NOTE_PREFIX_RE.test(secLines[0])) return [];
      return secLines;
    });
  const candidateLines = [...parsed.mods.map((m) => m.text.replace(/[\u2018\u2019]/g, "'")), ...bodyLines];
  for (const line of candidateLines) {
    if (
      !line ||
      line.startsWith('{') ||
      line.startsWith('"') ||
      line.startsWith('«') ||
      (line.startsWith('(') && line.endsWith(')')) ||
      HEADER_META_PREFIX_RE.test(line)
    ) {
      continue;
    }
    for (const def of WAYSTONE_MOD_CATALOG) {
      if (matchedIds.has(def.id)) continue;
      if (!def.matcher.test(line)) continue;
      matchedIds.add(def.id);

      let level: HazardLevel;
      if (fatalSet.has(def.id)) {
        level = 'fatal';
      } else if (def.safeFor?.includes(archetype)) {
        level = 'safe';
      } else if (def.defaultSeverity === 'info') {
        level = 'safe';
      } else {
        level = 'warn';
      }

      const hit: WaystoneHazardHit = {
        modId: def.id,
        labelEn: def.labelEn,
        labelFr: def.labelFr,
        line,
        level,
        category: def.category,
      };
      if (level === 'fatal') fatalHits.push(hit);
      else if (level === 'warn') warnHits.push(hit);
      else safeNotes.push(hit);
    }
  }

  const penalty = fatalHits.length * 38 + warnHits.length * 14;
  const safetyScore = Math.max(0, 100 - penalty);
  const verdict: WaystoneEvaluation['verdict'] =
    fatalHits.length > 0 ? 'rippy' : warnHits.length >= 2 ? 'caution' : 'safe';

  return {
    isWaystone: true,
    verdict,
    safetyScore,
    fatalHits,
    warnHits,
    safeNotes,
    juice,
  };
}

// ============================================================
// PoE2 In-Game Search Regex Builder (250-char limit aware!)
// ============================================================

export const POE2_REGEX_MAX_CHARS = 250;

export interface WaystoneRegexOptions {
  excludeModIds: readonly string[];
  minTier?: number; // 1..16
  minWaystoneDropPct?: number; // e.g. 150, 200, 300
  minRarityPct?: number; // e.g. 60, 80, 100
  minPackSizePct?: number; // e.g. 20, 30
  rarityFilter?: 'any' | 'rare' | 'magic' | 'normal';
  corruptedFilter?: 'any' | 'yes' | 'no';
  locale?: Trade2Locale;
}

const REGEX_LABELS: Record<
  RegexLocale,
  {
    tier: string;
    dropChance: string;
    itemRarity: string;
    packSize: string;
    rarityPrefix: string;
    rarities: Record<'rare' | 'magic' | 'normal', string>;
    corrupted: string;
  }
> = {
  en: {
    tier: 'tier: ',
    dropChance: 'drop chance: ',
    itemRarity: 'item rarity: ',
    packSize: 'pack size: ',
    rarityPrefix: 'rarity: ',
    rarities: { rare: 'rare', magic: 'magic', normal: 'normal' },
    corrupted: 'corrupted',
  },
  fr: {
    tier: 'palier.*: ',
    dropChance: 'pierres de.*: ',
    itemRarity: 'rareté des objets.*: ',
    packSize: 'groupes de monstres.*: ',
    rarityPrefix: 'rareté.*: ',
    rarities: { rare: 'rare', magic: 'magique', normal: 'normal' },
    corrupted: 'corrompu',
  },
  de: {
    tier: 'wegsteinstufe: ',
    dropChance: 'wegstein-beutechance: ',
    itemRarity: 'gegenstandsseltenheit: ',
    packSize: 'monstergruppengröße: ',
    rarityPrefix: 'seltenheit: ',
    rarities: { rare: 'selten', magic: 'magisch', normal: 'gewöhnlich' },
    corrupted: 'verderbt',
  },
  es: {
    tier: 'grado.*: ',
    dropChance: 'piedra.*: ',
    itemRarity: 'rareza de objetos: ',
    packSize: 'tamaño de grupo: ',
    rarityPrefix: 'rareza: ',
    rarities: { rare: 'rar', magic: 'mágic', normal: 'normal' },
    corrupted: 'corrupt',
  },
  ru: {
    tier: 'уровень путевого камня: ',
    dropChance: 'шанс выпадения путевых камней: ',
    itemRarity: 'редкость предметов: ',
    packSize: 'размер групп монстров: ',
    rarityPrefix: 'редкость: ',
    rarities: { rare: 'редк', magic: 'волшебн', normal: 'обычн' },
    corrupted: 'осквернено',
  },
  pt: {
    tier: 'grau.*: ',
    dropChance: 'pedras de via: ',
    itemRarity: 'raridade de itens: ',
    packSize: 'tamanho do grupo: ',
    rarityPrefix: 'raridade: ',
    rarities: { rare: 'rar', magic: 'mágic', normal: 'normal' },
    corrupted: 'corrompid',
  },
};

function resolveRegexLocale(locale?: Trade2Locale): RegexLocale {
  if (locale && locale in REGEX_LABELS) return locale as RegexLocale;
  return 'en';
}

export interface GeneratedRegexResult {
  regex: string;
  length: number;
  maxLength: number;
  exceedsLimit: boolean;
  parts: string[];
}

function digitsWildcard(count: number): string {
  if (count <= 0) return '';
  return count === 1 ? '\\d' : `\\d{${count}}`;
}

function digitRangeFrom(d: number): string {
  return d >= 9 ? '9' : `[${d}-9]`;
}

function buildNumberGtePattern(minVal: number): string {
  if (!Number.isFinite(minVal)) return '\\d+';
  const n = Math.max(1, Math.min(999999999, Math.floor(minVal)));
  if (n < 10) {
    return `(${digitRangeFrom(n)}|\\d{2,})`;
  }
  const s = String(n);
  const len = s.length;
  let lastNonZero = len - 1;
  while (lastNonZero > 0 && s[lastNonZero] === '0') {
    lastNonZero -= 1;
  }

  const chunks: string[] = [];
  // Exact boundary + trailing zeros (e.g. 150 -> 1[5-9]\d, 200 -> [2-9]\d{2}, 1299 -> 1299)
  const boundaryDigit = Number(s[lastNonZero]);
  chunks.push(
    `${s.slice(0, lastNonZero)}${digitRangeFrom(boundaryDigit)}${digitsWildcard(len - 1 - lastNonZero)}`
  );
  // Strictly higher prefixes for each digit position before lastNonZero
  for (let i = lastNonZero - 1; i >= 0; i -= 1) {
    const d = Number(s[i]);
    if (d < 9) {
      chunks.push(`${s.slice(0, i)}${digitRangeFrom(d + 1)}${digitsWildcard(len - 1 - i)}`);
    }
  }
  chunks.push(`\\d{${len + 1},}`);
  return `(${chunks.join('|')})`;
}

export function buildWaystoneRegex(
  opts: WaystoneRegexOptions,
  locale?: Trade2Locale
): GeneratedRegexResult {
  const loc = resolveRegexLocale(locale ?? opts.locale);
  const lbl = REGEX_LABELS[loc];
  const parts: string[] = [];

  if (opts.excludeModIds.length > 0) {
    const tokens = Array.from(
      new Set(
        opts.excludeModIds
          .map((id) => {
            const def = WAYSTONE_MOD_CATALOG.find((m) => m.id === id);
            if (!def) return undefined;
            return (loc !== 'en' ? def.tokensByLocale?.[loc] : undefined) ?? def.regexToken;
          })
          .filter((t): t is string => Boolean(t))
      )
    );
    if (tokens.length > 0) {
      parts.push(`"!${tokens.join('|')}"`);
    }
  }

  const minTier =
    opts.minTier !== undefined && Number.isFinite(opts.minTier)
      ? Math.max(1, Math.min(16, Math.floor(opts.minTier)))
      : undefined;
  if (minTier && minTier >= 2) {
    if (minTier >= 16) {
      parts.push(`"${lbl.tier}16"`);
    } else if (minTier === 15) {
      parts.push(`"${lbl.tier}(1[5-6])"`);
    } else if (minTier >= 10) {
      const ones = minTier - 10;
      parts.push(`"${lbl.tier}(1[${ones}-6])"`);
    } else {
      parts.push(`"${lbl.tier}([${minTier}-9]|1[0-6])"`);
    }
  }

  if (opts.minWaystoneDropPct && opts.minWaystoneDropPct > 0) {
    parts.push(`"${lbl.dropChance}\\+${buildNumberGtePattern(opts.minWaystoneDropPct)}%"`);
  }

  if (opts.minRarityPct && opts.minRarityPct > 0) {
    parts.push(`"${lbl.itemRarity}\\+${buildNumberGtePattern(opts.minRarityPct)}%"`);
  }

  if (opts.minPackSizePct && opts.minPackSizePct > 0) {
    parts.push(`"${lbl.packSize}\\+${buildNumberGtePattern(opts.minPackSizePct)}%"`);
  }

  if (opts.rarityFilter && opts.rarityFilter !== 'any') {
    parts.push(`"${lbl.rarityPrefix}${lbl.rarities[opts.rarityFilter]}"`);
  }

  if (opts.corruptedFilter === 'no') {
    parts.push(`"!${lbl.corrupted}"`);
  } else if (opts.corruptedFilter === 'yes') {
    parts.push(`"${lbl.corrupted}"`);
  }

  const regex = parts.join(' ');
  return {
    regex,
    length: regex.length,
    maxLength: POE2_REGEX_MAX_CHARS,
    exceedsLimit: regex.length > POE2_REGEX_MAX_CHARS,
    parts,
  };
}

export interface VendorStashToken {
  id: string;
  labelEn: string;
  labelFr: string;
  group: 'campaign' | 'offense' | 'defense' | 'economy';
  token: string;
  tokensByLocale?: Partial<Record<RegexLocale, string>>;
}

export const VENDOR_STASH_TOKENS: readonly VendorStashToken[] = [
  {
    id: 'ms_any',
    labelEn: 'Movement Speed (Any)',
    labelFr: 'Vitesse de déplacement (Tout)',
    group: 'campaign',
    token: 'movement speed',
    tokensByLocale: { fr: 'vitesse de déplacement', de: 'bewegungsgeschw', es: 'velocidad de movimiento', ru: 'скорост.*передвиж', pt: 'velocidade de mov' },
  },
  {
    id: 'ms_20',
    labelEn: 'Movement Speed 20%+',
    labelFr: 'Vitesse de déplacement 20%+',
    group: 'campaign',
    token: '([2-9]\\d|1\\d{2})%.*movement speed',
    tokensByLocale: { fr: '([2-9]\\d|1\\d{2})%.*vitesse de déplacement', de: '([2-9]\\d|1\\d{2})%.*bewegungsgeschw', es: '([2-9]\\d|1\\d{2})%.*velocidad de movimiento', ru: '([2-9]\\d|1\\d{2})%.*передвиж', pt: '([2-9]\\d|1\\d{2})%.*velocidade de mov' },
  },
  {
    id: 'ms_30',
    labelEn: 'Movement Speed 30%+',
    labelFr: 'Vitesse de déplacement 30%+',
    group: 'campaign',
    token: '([3-9]\\d|1\\d{2})%.*movement speed',
    tokensByLocale: { fr: '([3-9]\\d|1\\d{2})%.*vitesse de déplacement', de: '([3-9]\\d|1\\d{2})%.*bewegungsgeschw', es: '([3-9]\\d|1\\d{2})%.*velocidad de movimiento', ru: '([3-9]\\d|1\\d{2})%.*передвиж', pt: '([3-9]\\d|1\\d{2})%.*velocidade de mov' },
  },
  {
    id: 'sockets_any',
    labelEn: 'Has Sockets (Salvage)',
    labelFr: 'Avec Châsses (Recyclage)',
    group: 'campaign',
    token: 'sockets: s',
    tokensByLocale: { fr: 'châsses.*: s', de: 'fassungen: s', es: 'engarces: s', ru: 'гнезда: s', pt: 'encaixes: s' },
  },
  {
    id: 'sockets_2',
    labelEn: '2+ Sockets',
    labelFr: '2+ Châsses',
    group: 'campaign',
    token: 'sockets: s s',
    tokensByLocale: { fr: 'châsses.*: s s', de: 'fassungen: s s', es: 'engarces: s s', ru: 'гнезда: s s', pt: 'encaixes: s s' },
  },
  {
    id: 'quality_any',
    labelEn: 'Has Quality (Salvage)',
    labelFr: 'Avec Qualité (Recyclage)',
    group: 'campaign',
    token: 'quality: \\+',
    tokensByLocale: { fr: 'qualité.*: \\+', de: 'qualität: \\+', es: 'calidad: \\+', ru: 'качество: \\+', pt: 'qualidade: \\+' },
  },
  {
    id: 'skill_lvl',
    labelEn: '+Level of Skills',
    labelFr: '+Niveau aux Aptitudes',
    group: 'offense',
    token: 'to level of all',
    tokensByLocale: { fr: 'au niveau de toutes les', de: 'stufe aller', es: 'al nivel de todas las', ru: 'к уровню всех', pt: 'ao nível de todas as' },
  },
  {
    id: 'phys_pct',
    labelEn: 'Increased Physical Damage',
    labelFr: 'Dégâts Physiques augmentés',
    group: 'offense',
    token: 'increased physical',
    tokensByLocale: { fr: 'dégâts physiques', de: 'erhöhter physischer', es: 'daño físico aumentado', ru: 'увеличение физического', pt: 'dano físico aumentado' },
  },
  {
    id: 'attack_speed',
    labelEn: 'Attack Speed',
    labelFr: 'Vitesse d’attaque',
    group: 'offense',
    token: 'attack speed',
    tokensByLocale: { fr: "vitesse d'attaque", de: 'angriffsgeschw', es: 'velocidad de ataque', ru: 'скорост.*атаки', pt: 'velocidade de ataque' },
  },
  {
    id: 'cast_speed',
    labelEn: 'Cast Speed',
    labelFr: 'Vitesse d’incantation',
    group: 'offense',
    token: 'cast speed',
    tokensByLocale: { fr: "vitesse d'incantation", de: 'zaubergeschw', es: 'velocidad de lanzamiento', ru: 'скорост.*сотворения', pt: 'velocidade de conjuração' },
  },
  {
    id: 'crit_any',
    labelEn: 'Critical Hit / Bonus',
    labelFr: 'Critique / Bonus critique',
    group: 'offense',
    token: 'critical',
    tokensByLocale: { fr: 'critique', de: 'kritisch', es: 'crític', ru: 'критич', pt: 'crític' },
  },
  {
    id: 'spirit',
    labelEn: '+Spirit',
    labelFr: '+Esprit',
    group: 'defense',
    token: 'to spirit',
    tokensByLocale: { fr: "à l'esprit", de: 'zu wille', es: 'al espíritu', ru: 'к духу', pt: 'ao espírito' },
  },
  {
    id: 'max_life',
    labelEn: 'Maximum Life',
    labelFr: 'Vie Maximale',
    group: 'defense',
    token: 'to maximum life',
    tokensByLocale: { fr: 'vie maximale', de: 'maximalem leben', es: 'vida máxima', ru: 'максимуму здоровья', pt: 'vida máxima' },
  },
  {
    id: 'ele_res',
    labelEn: 'Elemental Resistances',
    labelFr: 'Résistances Élémentaires',
    group: 'defense',
    token: '(?:fire|cold|lightning|all elemental) res',
    tokensByLocale: { fr: 'résistance.*(?:feu|froid|foudre|élémentaire)', de: '(?:feuer|kälte|blitz|elementar)widerstand', es: 'resistencia.*(?:fuego|hielo|rayo|elemental)', ru: 'сопротивлен.*(?:огн|холод|молни|стихи)', pt: 'resistência.*(?:fogo|gelo|raio|elemental)' },
  },
  {
    id: 'chaos_res',
    labelEn: 'Chaos Resistance',
    labelFr: 'Résistance au Chaos',
    group: 'defense',
    token: 'chaos resistance',
    tokensByLocale: { fr: 'résistance au chaos', de: 'chaoswiderstand', es: 'resistencia al caos', ru: 'сопротивлению хаосу', pt: 'resistência a caos' },
  },
  {
    id: 'rarity_found',
    labelEn: 'Item Rarity Found',
    labelFr: 'Rareté des objets trouvés',
    group: 'economy',
    token: 'rarity of items',
    tokensByLocale: { fr: 'rareté des objets', de: 'seltenheit gefundener', es: 'rareza de objetos', ru: 'редкость найденных', pt: 'raridade de itens' },
  },
  {
    id: 'ilvl_81',
    labelEn: 'Item Level 81+',
    labelFr: 'Niveau d’objet 81+',
    group: 'economy',
    token: 'item level: (8[1-9]|9\\d|100)',
    tokensByLocale: { fr: "niveau de l'objet.*: (8[1-9]|9\\d|100)", de: 'gegenstandsstufe: (8[1-9]|9\\d|100)', es: 'nivel de objeto: (8[1-9]|9\\d|100)', ru: 'уровень предмета: (8[1-9]|9\\d|100)', pt: 'nível do item: (8[1-9]|9\\d|100)' },
  },
  {
    id: 'uniques',
    labelEn: 'Uniques Only',
    labelFr: 'Uniques seulement',
    group: 'economy',
    token: 'rarity: unique',
    tokensByLocale: { fr: 'rareté.*: unique', de: 'seltenheit: einzigartig', es: 'rareza: únic', ru: 'редкость: уникальн', pt: 'raridade: únic' },
  },
];

export interface VendorStashRegexOptions {
  includeIds: readonly string[];
  mode?: 'or' | 'and';
  excludeCorrupted?: boolean;
  locale?: Trade2Locale;
}

export function buildVendorStashRegex(
  includeIds: readonly string[],
  mode?: 'or' | 'and',
  excludeCorrupted?: boolean,
  locale?: Trade2Locale
): GeneratedRegexResult;
export function buildVendorStashRegex(
  opts: VendorStashRegexOptions,
  locale?: Trade2Locale
): GeneratedRegexResult;
export function buildVendorStashRegex(
  includeIdsOrOpts: readonly string[] | VendorStashRegexOptions,
  modeOrLocale: 'or' | 'and' | Trade2Locale = 'or',
  excludeCorruptedArg = false,
  localeArg?: Trade2Locale
): GeneratedRegexResult {
  const optsObj: VendorStashRegexOptions | null =
    !Array.isArray(includeIdsOrOpts) ? (includeIdsOrOpts as VendorStashRegexOptions) : null;
  const includeIds: readonly string[] = optsObj
    ? optsObj.includeIds
    : (includeIdsOrOpts as readonly string[]);
  const mode: 'or' | 'and' = optsObj
    ? (optsObj.mode ?? 'or')
    : modeOrLocale === 'and'
      ? 'and'
      : 'or';
  const excludeCorrupted = optsObj ? Boolean(optsObj.excludeCorrupted) : excludeCorruptedArg;
  const loc = resolveRegexLocale(
    optsObj
      ? ((typeof modeOrLocale === 'string' && modeOrLocale !== 'or' && modeOrLocale !== 'and'
          ? (modeOrLocale as Trade2Locale)
          : undefined) ?? optsObj.locale)
      : localeArg
  );
  const lbl = REGEX_LABELS[loc];

  const tokens = Array.from(
    new Set(
      includeIds
        .map((id) => {
          const def = VENDOR_STASH_TOKENS.find((t) => t.id === id);
          if (!def) return undefined;
          return (loc !== 'en' ? def.tokensByLocale?.[loc] : undefined) ?? def.token;
        })
        .filter((t): t is string => Boolean(t))
    )
  );

  const parts: string[] = [];
  if (tokens.length > 0) {
    if (mode === 'or') {
      parts.push(`"${tokens.join('|')}"`);
    } else {
      for (const tok of tokens) {
        parts.push(`"${tok}"`);
      }
    }
  }
  if (excludeCorrupted) {
    parts.push(`"!${lbl.corrupted}"`);
  }

  const regex = parts.join(' ');
  return {
    regex,
    length: regex.length,
    maxLength: POE2_REGEX_MAX_CHARS,
    exceedsLimit: regex.length > POE2_REGEX_MAX_CHARS,
    parts,
  };
}

// ============================================================
// 1-Click External Research Links (PoE2DB, PoE2Wiki, CraftOfExile 2)
// ============================================================

export interface ItemResearchLinks {
  poe2dbUrl: string;
  wikiUrl: string;
  craftOfExileUrl: string;
}

function toUrlSlug(raw: string): string {
  return encodeURIComponent(raw.trim().replace(/\s+/g, '_'));
}

export function buildItemResearchLinks(
  parsed: ParsedClipboardItem,
  locale: Locale
): ItemResearchLinks {
  const rawTargetName =
    parsed.rarity === 'Unique' || parsed.rarity === 'Currency' || parsed.rarity === 'Gem'
      ? parsed.name
      : parsed.baseType || parsed.name;
  // PoE2Wiki and PoE2DB both use canonical English URL slugs even under `/fr/`; resolve localized catalog items when known
  const resolvedEnName =
    resolveEnglishCatalogName(rawTargetName) ??
    (parsed.baseType && parsed.baseType !== rawTargetName
      ? resolveEnglishCatalogName(parsed.baseType)
      : null);
  const slug = toUrlSlug(resolvedEnName ?? rawTargetName);
  const dbLang = locale === 'fr' ? 'fr' : 'us';

  return {
    poe2dbUrl: `https://poe2db.tw/${dbLang}/${slug}`,
    wikiUrl: `https://www.poe2wiki.net/wiki/${slug}`,
    craftOfExileUrl: 'https://www.craftofexile.com/?game=poe2',
  };
}

// ============================================================
// PoE2 1.0 Endgame Quick Reference Cheat Sheets (EN / FR)
// ============================================================

export interface CheatSheetEntry {
  tag: 'S' | 'A' | 'DANGER' | 'TIP';
  titleEn: string;
  titleFr: string;
  detailEn: string;
  detailFr: string;
}

export interface CheatSheetSection {
  id: string;
  titleEn: string;
  titleFr: string;
  subtitleEn: string;
  subtitleFr: string;
  entries: readonly CheatSheetEntry[];
}

export const ENDGAME_CHEATSHEETS: readonly CheatSheetSection[] = [
  {
    id: 'sekhemas',
    titleEn: 'Trial of the Sekhemas (Sanctum)',
    titleFr: 'Épreuve des Sekhemas (Sanctum)',
    subtitleEn: 'Relic priorities, S-tier Boons & run-ending Afflictions',
    subtitleFr: 'Priorités de Reliques, Bénédictions S-tier & Afflictions mortelles',
    entries: [
      {
        tag: 'S',
        titleEn: 'Cap Honour Resistance at 75% FIRST',
        titleFr: 'Capper la Résistance d’Honneur à 75 % EN PRIORITÉ',
        detailEn: 'Cuts all Honour damage taken by 4×. Stack via Seal/Amphora Relics before Max Honour or Merchant Choices.',
        detailFr: 'Divise par 4 tous les dégâts d’Honneur subis. Priorité absolue sur les Reliques avant l’Honneur max.',
      },
      {
        tag: 'S',
        titleEn: 'Best Boons: Hare Foot, Silver Tongue, All-Seeing Eye',
        titleFr: 'Meilleures Bénédictions : Pied de Lièvre, Langue d’Argent, Œil Omniscient',
        detailEn: '+40% Move Speed, 50% cheaper Merchant prices, and full map reveal trivialize Floor 4 Zarokh.',
        detailFr: '+40 % vitesse, marchand -50 % et carte entièrement révélée rendent l’étage 4 (Zarokh) ultra fiable.',
      },
      {
        tag: 'DANGER',
        titleEn: 'NEVER Pick: Deceptive Mirror, Purple Smoke, Hungry Fangs, No ES',
        titleFr: 'À ÉVITER : Miroir Trompeur, Fumée Pourpre, Crocs Affamés, Sans ES',
        detailEn: 'Random room redirection & hidden afflictions brick Zarokh runs; avoid removing Energy Shield on ES builds.',
        detailFr: 'La redirection aléatoire et les afflictions cachées ruinent le run ; ne jamais supprimer son ES.',
      },
      {
        tag: 'TIP',
        titleEn: 'Zarokh Time-Stop Phase',
        titleFr: 'Phase d’arrêt du temps de Zarokh',
        detailEn: 'Touch every hourglass bubble in order — having +30% Move Speed or Blink guarantees zero instant-fail.',
        detailFr: 'Ramassez tous les sabliers — avoir +30 % MS ou Blink évite le wipe instantané.',
      },
    ],
  },
  {
    id: 'chaos_trial',
    titleEn: 'Trial of Chaos (Ultimatum)',
    titleFr: 'Épreuve du Chaos (Ultimatum)',
    subtitleEn: 'Safe Tribulations vs Run-Enders for Soul Cores & Trialmaster',
    subtitleFr: 'Tribulations sûres vs Mortelles pour Soul Cores & Trialmaster',
    entries: [
      {
        tag: 'S',
        titleEn: 'Safest Picks: Monster Speed/Life, Blood Globules (if mobile), Volatile Fiends',
        titleFr: 'Choix les plus sûrs : Vie/Vitesse monstres, Globules de sang (si mobile)',
        detailEn: 'Predictable arena hazards you can sidestep without gutting your character defenses.',
        detailFr: 'Dangers d’arène esquivables qui ne détruisent pas vos défenses.',
      },
      {
        tag: 'DANGER',
        titleEn: 'Avoid: Impending Doom, Petrification Statues, Ruin (Stalking Shade), -Res',
        titleFr: 'À éviter : Ruine (Ombre traqueuse), Statues pétrifiantes, -Résistances',
        detailEn: '7 stacks of Ruin = instant Trial failure regardless of HP/ES. Petrification locks you during escort waves.',
        detailFr: '7 cumuls de Ruine = échec instantané peu importe votre vie/ES. La pétrification tue pendant les escortes.',
      },
      {
        tag: 'TIP',
        titleEn: '3 Fate Fragments → Trialmaster',
        titleFr: '3 Fragments du Destin → Trialmaster',
        detailEn: 'Complete 10-room Ultimatums to farm Cowardly, Deadly & Victorious Fate for Pinnacle loot.',
        detailFr: 'Terminez les 10 salles pour farmer les 3 Fragments (Lâche, Mortel, Victorieux).',
      },
    ],
  },
  {
    id: 'crafting_ilvl',
    titleEn: 'PoE2 1.0 Crafting & iLvl Breakpoints',
    titleFr: 'Paliers iLvl & Craft PoE2 1.0 (Omens / Essences)',
    subtitleEn: 'Key Item Levels, Affix Limits & High-Value Omens',
    subtitleFr: 'Niveaux d’objets clés, limites d’affixes et Omens rentables',
    entries: [
      {
        tag: 'TIP',
        titleEn: 'iLvl 81 / 82 Unlock Top Tier (T1) Weapon & Armour Mods',
        titleFr: 'iLvl 81 / 82 débloquent les meilleurs Tiers (T1) Armes & Armures',
        detailEn: 'Always check iLvl 81+ bases (Flamberge, Waxed Jacket, Dualstring Bow, Boots for 35% MS) before crafting.',
        detailFr: 'Privilégiez toujours les bases iLvl 81+ (bottes 35 % MS, armes T1 Phys/Ele) avant d’investir des Exalted/Omens.',
      },
      {
        tag: 'S',
        titleEn: 'Open Prefix / Open Suffix Check (Ctrl+E)',
        titleFr: 'Vérifier les Affixes Ouverts (Ctrl+E)',
        detailEn: 'Rare gear holds max 3 Prefixes + 3 Suffixes (Jewels 2+2). 1 open slot + 2× T1 = premium crafting base!',
        detailFr: 'Un Rare a max 3 Préfixes + 3 Suffixes (Joyaux 2+2). 1 slot libre + 2× T1 = base de craft très chère !',
      },
      {
        tag: 'S',
        titleEn: 'Key Omens: Whittling · Sinistral/Dextral Erasure · Amelioration',
        titleFr: 'Omens clés : Whittling · Erasure Sinistral/Dextral · Amelioration',
        detailEn: 'Whittling targets lowest-iLvl mod with Chaos; Sinistral/Dextral isolate Prefix vs Suffix on Annul/Exalt.',
        detailFr: 'Whittling cible le mod de plus bas niveau au Chaos ; Sinistral/Dextral isolent Préfixe ou Suffixe.',
      },
    ],
  },
  {
    id: 'endgame_caps',
    titleEn: 'Endgame Caps & Conquerors of Wraeclast 1.0',
    titleFr: 'Caps Endgame & Conquerors of Wraeclast 1.0',
    subtitleEn: 'Resistance penalties, Citadels & Blood Moon rules',
    subtitleFr: 'Malus de résistances, Citadelles & Lune de Sang',
    entries: [
      {
        tag: 'TIP',
        titleEn: 'Resistance Caps: 75% Fire / Cold / Lightning / Chaos (90% Hard Cap)',
        titleFr: 'Caps Résistances : 75 % Feu / Froid / Foudre / Chaos (90 % max absolu)',
        detailEn: 'Campaign acts impose -60% total Ele Res penalty by maps. Overcap by +25% to ignore Elemental Weakness.',
        detailFr: 'La campagne applique -60 % de malus total en maps. Sur-cappez à +25 % pour ignorer Faiblesse élémentaire.',
      },
      {
        tag: 'DANGER',
        titleEn: 'Blood Moon Strongholds (Conquerors War Map)',
        titleFr: 'Forteresses Lune de Sang (War Map Conquerors)',
        detailEn: 'Pin frontlines in War Map to receive live in-game toast alerts when a Citadel ignites Blood Moon or flips.',
        detailFr: 'Épinglez les frontières dans la War Map pour recevoir des alertes toast en direct lors des Lunes de Sang.',
      },
    ],
  },
];
