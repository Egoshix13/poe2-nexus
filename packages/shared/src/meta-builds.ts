/**
 * Curated PoE2 1.0 ("Conquerors of Wraeclast") Verified Meta Builds Directory
 *
 * IMPORTANT:
 * - Zero scraped/copied third-party guide bodies. Every entry stores concise factual metadata
 *   (title, author, ascendancy, tags, verified date) and links directly to the author's official guide.
 * - All guide URLs were live-verified (HTTP 200) on 2026-12-18.
 */

import type { Poe2BuildFile } from './build-planner.js';

export type MetaBuildTier = 'S' | 'A' | 'Leveling';
export type MetaBuildSource = 'Maxroll' | 'Mobalytics' | 'PoE Vault' | 'poe.ninja';
export type MetaBuildRole = 'starter' | 'endgame' | 'bossing' | 'mapping' | 'leveling' | 'tanky' | 'minions';
export type MetaBuildPlaystyle = 'ranged' | 'melee' | 'spell' | 'minion' | 'trap' | 'dot';
export type MetaBuildBudget = 'low' | 'mid' | 'high';

export interface MetaBuildEntry {
  id: string;
  title: string;
  baseClass: string;
  ascendancy: string;
  tier: MetaBuildTier;
  roles: MetaBuildRole[];
  playstyle: MetaBuildPlaystyle;
  budget: MetaBuildBudget;
  author: string;
  source: MetaBuildSource;
  guideUrl: string;
  patch: string;
  updatedAt: string; // YYYY-MM-DD
  summaryEn: string;
  summaryFr: string;
  keySkills: string[];
}

export interface MetaBuildHub {
  id: string;
  name: string;
  source: MetaBuildSource;
  url: string;
  descEn: string;
  descFr: string;
}

export const META_BUILD_HUBS: readonly MetaBuildHub[] = [
  {
    id: 'maxroll',
    name: 'Maxroll PoE2 1.0',
    source: 'Maxroll',
    url: 'https://maxroll.gg/poe2/build-guides',
    descEn: 'Expert written guides, leveling & endgame progression',
    descFr: 'Guides écrits complets, leveling et progression endgame',
  },
  {
    id: 'mobalytics',
    name: 'Mobalytics 1.0',
    source: 'Mobalytics',
    url: 'https://mobalytics.gg/poe-2/builds',
    descEn: 'Creator builds, tier lists & native .build exports',
    descFr: 'Builds de créateurs, tier lists et exports .build natifs',
  },
  {
    id: 'poevault',
    name: 'PoE Vault',
    source: 'PoE Vault',
    url: 'https://www.poe-vault.com/poe2',
    descEn: 'Beginner-friendly class guides & interactive planner',
    descFr: 'Guides accessibles par classe et planner interactif',
  },
  {
    id: 'poeninja',
    name: 'poe.ninja Ladder',
    source: 'poe.ninja',
    url: 'https://poe.ninja/poe2/builds/conquerorsofwraeclast',
    descEn: 'Live Conquerors of Wraeclast ladder & meta shares',
    descFr: 'Classement Conquerors en direct & parts de la méta',
  },
] as const;

export const META_BUILDS_CATALOG: readonly MetaBuildEntry[] = [
  {
    id: 'mx-shrapnel-dart-infiltrator',
    title: 'Shrapnel & Dart Trap Infiltrator',
    baseClass: 'Shadow',
    ascendancy: 'Infiltrator',
    tier: 'S',
    roles: ['starter', 'endgame', 'bossing'],
    playstyle: 'trap',
    budget: 'low',
    author: 'goratha',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/shrapnel-and-dart-trap-infiltrator-build-guide',
    patch: '1.0',
    updatedAt: '2026-12-18',
    summaryEn: 'High-burst new 1.0 Shadow trapper excelling at both campaign progression and pinnacle boss melting.',
    summaryFr: 'Trapper Shadow 1.0 à énorme burst monocible, excellent du leveling jusqu’aux boss pinnacle.',
    keySkills: ['Shrapnel Trap', 'Dart Trap'],
  },
  {
    id: 'mx-lightning-arrow-deadeye',
    title: 'Lightning Arrow Deadeye',
    baseClass: 'Ranger',
    ascendancy: 'Deadeye',
    tier: 'S',
    roles: ['starter', 'endgame', 'mapping'],
    playstyle: 'ranged',
    budget: 'mid',
    author: 'Crouching_Tuna',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/lightning-arrow-deadeye',
    patch: '1.0',
    updatedAt: '2026-12-18',
    summaryEn: 'Benchmark fast-clearing bow build with chaining lightning coverage and high movement speed.',
    summaryFr: 'Référence vitesse de clear à l’arc grâce aux chaînes de foudre et une mobilité élevée.',
    keySkills: ['Lightning Arrow', 'Lightning Rod'],
  },
  {
    id: 'mx-shield-wall-titan',
    title: 'Shield Wall Titan',
    baseClass: 'Warrior',
    ascendancy: 'Titan',
    tier: 'S',
    roles: ['endgame', 'bossing', 'tanky'],
    playstyle: 'melee',
    budget: 'mid',
    author: 'carn',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/shield-wall-titan-endgame-build-guide',
    patch: '1.0',
    updatedAt: '2026-12-17',
    summaryEn: 'Ultra-tanky endgame Warrior detonating Shield Wall with heavy armour, block, and safe bossing.',
    summaryFr: 'Guerrier endgame ultra-tanky explosant Shield Wall avec grosse armure et blocage fiable.',
    keySkills: ['Shield Wall', 'Resonating Shield'],
  },
  {
    id: 'mx-earthshatter-titan',
    title: 'Earthshatter Titan',
    baseClass: 'Warrior',
    ascendancy: 'Titan',
    tier: 'S',
    roles: ['starter', 'endgame', 'mapping', 'tanky'],
    playstyle: 'melee',
    budget: 'low',
    author: 'Palsteron',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/earthshatter-titan-build-guide',
    patch: '1.0',
    updatedAt: '2026-12-18',
    summaryEn: 'Explosive slam starter scaling AoE spikes and warcry detonations smoothly into red maps.',
    summaryFr: 'Starter slam explosif qui enchaîne pointes de zone et cris de guerre jusqu’au haut endgame.',
    keySkills: ['Earthshatter', 'Seismic Cry'],
  },
  {
    id: 'mx-minion-army-lich',
    title: 'Minion Army Lich',
    baseClass: 'Witch',
    ascendancy: 'Lich',
    tier: 'S',
    roles: ['starter', 'endgame', 'minions', 'tanky'],
    playstyle: 'minion',
    budget: 'low',
    author: 'helmbreaker',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/minion-army-lich-build-guide',
    patch: '1.0',
    updatedAt: '2026-12-18',
    summaryEn: 'Comfy all-rounder summoner allowing safe movement while your undead army clears maps and bosses.',
    summaryFr: 'Invocateur ultra-confortable qui laisse ton armée gérer maps et boss pendant que tu esquives.',
    keySkills: ['Skeletal Arsonists', 'Skeletal Warriors'],
  },
  {
    id: 'mx-poisonburst-acolyte',
    title: 'Poisonburst Arrow Acolyte of Chayula',
    baseClass: 'Monk',
    ascendancy: 'Acolyte of Chayula',
    tier: 'S',
    roles: ['starter', 'endgame', 'mapping'],
    playstyle: 'ranged',
    budget: 'low',
    author: 'goratha',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/poisonburst-arrow-acolyte-of-chayula-build-guide',
    patch: '1.0',
    updatedAt: '2026-12-16',
    summaryEn: 'Fast chaos-poison bow mapper leveraging Acolyte of Chayula scaling and smooth league-start gear.',
    summaryFr: 'Archer poison/chaos très fluide dès le début de ligue grâce à l’Acolyte of Chayula.',
    keySkills: ['Poisonburst Arrow', 'Gas Arrow'],
  },
  {
    id: 'mx-eviscerate-master-at-arms',
    title: 'Eviscerate Master at Arms',
    baseClass: 'Duelist',
    ascendancy: 'Master at Arms',
    tier: 'A',
    roles: ['starter', 'endgame', 'bossing', 'tanky'],
    playstyle: 'melee',
    budget: 'mid',
    author: 'carn',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/eviscerate-master-at-arms-build-guide',
    patch: '1.0',
    updatedAt: '2026-12-16',
    summaryEn: 'New 1.0 Duelist retaliate/bleed powerhouse rewarding defensive timing with huge cleave hits.',
    summaryFr: 'Nouveau Duelist 1.0 axé contre-attaque et saignement avec de très gros coups défensifs.',
    keySkills: ['Eviscerate'],
  },
  {
    id: 'mx-lightning-spear-amazon',
    title: 'Lightning Spear Amazon',
    baseClass: 'Huntress',
    ascendancy: 'Amazon',
    tier: 'A',
    roles: ['endgame', 'mapping'],
    playstyle: 'ranged',
    budget: 'mid',
    author: 'Crouching_Tuna',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/lightning-spear-amazon',
    patch: '1.0',
    updatedAt: '2026-12-17',
    summaryEn: 'High-speed spear thrower combining Amazon critical scaling with screen-wide lightning chains.',
    summaryFr: 'Lanceuse de javelots très rapide combinant critique Amazon et chaînes de foudre à l’écran.',
    keySkills: ['Lightning Spear'],
  },
  {
    id: 'mx-shield-wall-warbringer',
    title: 'Shield Wall Warbringer',
    baseClass: 'Warrior',
    ascendancy: 'Warbringer',
    tier: 'A',
    roles: ['starter', 'endgame', 'tanky'],
    playstyle: 'melee',
    budget: 'low',
    author: 'carn',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/shield-wall-warbringer-build-guide',
    patch: '1.0',
    updatedAt: '2026-12-17',
    summaryEn: 'Warcry-focused Shield Wall variant trading peak Titan burst for smoother cooldowns and defense.',
    summaryFr: 'Variante Warbringer de Shield Wall privilégiant les cris de guerre et la défense constante.',
    keySkills: ['Shield Wall', 'Warcry'],
  },
  {
    id: 'mx-stormblast-tactician',
    title: 'Stormblast Bolts Tactician',
    baseClass: 'Mercenary',
    ascendancy: 'Tactician',
    tier: 'A',
    roles: ['starter', 'endgame', 'mapping'],
    playstyle: 'ranged',
    budget: 'low',
    author: 'cptngarbage',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/stormblast-bolts-tactician',
    patch: '1.0',
    updatedAt: '2026-12-16',
    summaryEn: 'Explosive crossbow Tactician pinning enemies and chaining lightning bolts across dense packs.',
    summaryFr: 'Arbalétrier Tactician explosif qui immobilise les packs et enchaîne les éclairs.',
    keySkills: ['Stormblast Bolts'],
  },
  {
    id: 'mx-permafrost-witchhunter',
    title: 'Permafrost Bolt Witchhunter',
    baseClass: 'Mercenary',
    ascendancy: 'Witchhunter',
    tier: 'A',
    roles: ['starter', 'endgame', 'mapping'],
    playstyle: 'ranged',
    budget: 'low',
    author: 'aer0',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/permafrost-bolt-witchhunter-build-guide',
    patch: '1.0',
    updatedAt: '2026-12-17',
    summaryEn: 'Safe freeze-and-shatter crossbow mapper with strong crowd control and Witchhunter pops.',
    summaryFr: 'Arbalétrier gel/fracas très sûr avec un excellent contrôle de foule et les explosions Witchhunter.',
    keySkills: ['Permafrost Bolts', 'Fragmentation Rounds'],
  },
  {
    id: 'mx-minion-army-infernalist',
    title: 'Minion Army Infernalist',
    baseClass: 'Witch',
    ascendancy: 'Infernalist',
    tier: 'A',
    roles: ['starter', 'endgame', 'minions'],
    playstyle: 'minion',
    budget: 'low',
    author: 'helmbreaker',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/minion-army-infernalist-build-guide',
    patch: '1.0',
    updatedAt: '2026-12-18',
    summaryEn: 'Classic Infernalist summoner converting life into spirit for extra fiery minions and easy gearing.',
    summaryFr: 'Invocateur Infernalist classique convertissant la vie en Spirit pour aligner plus de sbires.',
    keySkills: ['Infernal Hound', 'Skeletal Arsonists'],
  },
  {
    id: 'mx-minion-army-spirit-walker',
    title: 'Minion Army Spirit Walker',
    baseClass: 'Huntress',
    ascendancy: 'Spirit Walker',
    tier: 'A',
    roles: ['starter', 'endgame', 'minions'],
    playstyle: 'minion',
    budget: 'low',
    author: 'helmbreaker',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/minion-army-spirit-walker-build-guide',
    patch: '1.0',
    updatedAt: '2026-12-18',
    summaryEn: 'Huntress summoner take leveraging Spirit Walker synergies for reliable mapping and bossing.',
    summaryFr: 'Version Huntress invocateur exploitant les synergies Spirit Walker pour mapper sereinement.',
    keySkills: ['Spirit Minions'],
  },
  {
    id: 'mx-minion-army-shaman',
    title: 'Minion Army Shaman',
    baseClass: 'Druid',
    ascendancy: 'Shaman',
    tier: 'A',
    roles: ['starter', 'endgame', 'minions'],
    playstyle: 'minion',
    budget: 'low',
    author: 'helmbreaker',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/minion-army-shaman-build-guide',
    patch: '1.0',
    updatedAt: '2026-12-18',
    summaryEn: 'Druid Shaman summoner setup tailored for smooth 1.0 progression and Conquerors encounters.',
    summaryFr: 'Invocateur Shaman (Druid) pensé pour une progression 1.0 fluide et les combats Conquerors.',
    keySkills: ['Minion Army'],
  },
  {
    id: 'mx-storm-mage-lich',
    title: 'Lightning Minion (Storm Mage) Lich',
    baseClass: 'Witch',
    ascendancy: 'Lich',
    tier: 'A',
    roles: ['endgame', 'minions', 'bossing'],
    playstyle: 'minion',
    budget: 'mid',
    author: 'helmbreaker',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/storm-mage-lich-build-guide',
    patch: '1.0',
    updatedAt: '2026-12-17',
    summaryEn: 'Ranged lightning mage minion setup focused on shock uptime and clean boss arena visibility.',
    summaryFr: 'Sbires mages de foudre à distance, idéal pour garder la visibilité sur les boss endgame.',
    keySkills: ['Skeletal Storm Mages'],
  },
  {
    id: 'mx-disciple-varashta-minion',
    title: 'Disciple of Varashta Minions',
    baseClass: 'Sorceress',
    ascendancy: 'Disciple of Varashta',
    tier: 'A',
    roles: ['endgame', 'minions'],
    playstyle: 'minion',
    budget: 'mid',
    author: 'helmbreaker',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/disciple-of-varashta-minion-build-guide',
    patch: '1.0',
    updatedAt: '2026-12-18',
    summaryEn: 'Hybrid Sorceress command-minion setup built around the Disciple of Varashta ascendancy.',
    summaryFr: 'Invocateur hybride Sorceress articulé autour de l’ascendance Disciple of Varashta.',
    keySkills: ['Varashta Minions'],
  },
  {
    id: 'mx-dagger-shadow-leveling',
    title: 'The Dagger Shadow (Leveling)',
    baseClass: 'Shadow',
    ascendancy: 'Infiltrator',
    tier: 'Leveling',
    roles: ['leveling', 'starter'],
    playstyle: 'melee',
    budget: 'low',
    author: 'ZIGGYD',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/the-dagger-shadow-leveling-guide',
    patch: '1.0',
    updatedAt: '2026-12-18',
    summaryEn: 'Step-by-step Acts 1–6 dagger leveling blueprint for the new PoE2 1.0 Shadow class.',
    summaryFr: 'Parcours Actes 1–6 pas à pas aux dagues pour monter facilement le nouveau Shadow 1.0.',
    keySkills: ['Dagger Skills'],
  },
  {
    id: 'mx-grenade-merc-leveling',
    title: 'Grenade Mercenary (Leveling)',
    baseClass: 'Mercenary',
    ascendancy: 'Witchhunter',
    tier: 'Leveling',
    roles: ['leveling', 'starter'],
    playstyle: 'ranged',
    budget: 'low',
    author: 'ZIGGYD',
    source: 'Maxroll',
    guideUrl: 'https://maxroll.gg/poe2/build-guides/grenade-mercenary-leveling-guide',
    patch: '1.0',
    updatedAt: '2026-12-18',
    summaryEn: 'Fast campaign leveling guide covering Witchhunter, Tactician & Gemling Legionnaire transitions.',
    summaryFr: 'Guide de leveling rapide couvrant Witchhunter, Tactician et Gemling Legionnaire.',
    keySkills: ['Explosive Grenade', 'Gas Grenade'],
  },
] as const;

export interface MetaBuildFilter {
  query?: string;
  tier?: MetaBuildTier | 'all';
  baseClass?: string;
  playstyle?: MetaBuildPlaystyle | 'all';
  role?: MetaBuildRole | 'all';
}

export function filterMetaBuilds(
  catalog: readonly MetaBuildEntry[],
  filter: MetaBuildFilter
): MetaBuildEntry[] {
  const q = (filter.query || '').trim().toLowerCase();
  return catalog.filter((entry) => {
    if (filter.tier && filter.tier !== 'all' && entry.tier !== filter.tier) return false;
    if (filter.baseClass && filter.baseClass !== 'all' && entry.baseClass !== filter.baseClass) {
      return false;
    }
    if (filter.playstyle && filter.playstyle !== 'all' && entry.playstyle !== filter.playstyle) {
      return false;
    }
    if (filter.role && filter.role !== 'all' && !entry.roles.includes(filter.role)) {
      return false;
    }
    if (q) {
      const hay = [
        entry.title,
        entry.baseClass,
        entry.ascendancy,
        entry.author,
        entry.source,
        entry.summaryEn,
        entry.summaryFr,
        ...entry.keySkills,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Generates a clean starter `.build` stub linked back to the official author guide so the player
 * can annotate their tree/gear inside PoE2 Nexus or install it into BuildPlanner/.
 */
export function buildMetaTemplateFile(entry: MetaBuildEntry): Poe2BuildFile {
  return {
    name: `${entry.title} (${entry.source})`,
    author: entry.author,
    ascendancy: entry.ascendancy,
    link: entry.guideUrl,
    description: `${entry.summaryEn}\n\nVerified ${entry.source} guide (Patch ${entry.patch}, updated ${entry.updatedAt}). Import the author's official .build file to populate all passive nodes.`,
    passives: [],
    skills: entry.keySkills.map((sk) => ({ id: sk, support_skills: [] })),
    inventory_slots: [],
  };
}
