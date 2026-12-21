/**
 * PoE2 1.0 Native Build Planner Engine (`.build` Version 1 schema + Official Skill Tree)
 * Compatible with Documents/My Games/Path of Exile 2/BuildPlanner/*.build
 */

export interface BuildPassiveObject {
  id: string;
  level_interval?: [number, number] | number;
  weapon_set?: 0 | 1 | 2;
  additional_text?: string;
}

export type BuildPassiveEntry = string | BuildPassiveObject;

export interface BuildSupportObject {
  id: string;
  level_interval?: [number, number] | number;
  additional_text?: string;
}

export interface BuildSkillObject {
  id: string;
  level_interval?: [number, number] | number;
  additional_text?: string;
  support_skills?: (string | BuildSupportObject)[];
}

export type BuildSkillEntry = string | BuildSkillObject;

export interface BuildInventorySlot {
  slot: string;
  item_name?: string;
  notes?: string;
  additional_text?: string;
}

export interface Poe2BuildFile {
  name: string;
  author?: string;
  link?: string;
  description?: string;
  ascendancy?: string;
  passives?: BuildPassiveEntry[];
  skills?: BuildSkillEntry[];
  inventory_slots?: BuildInventorySlot[];
}

export interface LocalBuildSummary {
  fileName: string;
  name: string;
  author?: string;
  ascendancy?: string;
  passiveCount: number;
  skillCount: number;
  slotCount: number;
  modifiedAt: string;
  sizeBytes: number;
}

export interface CompactTreeAscendancy {
  id: string;
  name: string;
  flavourText?: string;
}

export interface CompactTreeClass {
  index: number;
  name: string;
  baseStr: number;
  baseDex: number;
  baseInt: number;
  ascendancies: CompactTreeAscendancy[];
}

export type TreeNodeKind = 'normal' | 'notable' | 'keystone' | 'jewel' | 'classStart' | 'ascStart';

export interface CompactTreeNode {
  /** Numeric skill key in data.json (used for edges) */
  skill: string;
  /** String PassiveSkills ID used in PoE2 .build files */
  id: string;
  name: string;
  kind: TreeNodeKind;
  x: number;
  y: number;
  stats: string[];
  out: string[];
  ascendancyId?: string;
  classStartIndices?: number[];
  str?: number;
  dex?: number;
  int?: number;
}

export interface CompactSkillTree {
  version: string;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  classes: CompactTreeClass[];
  nodes: CompactTreeNode[];
}

export interface NormalizedBuildPassive {
  id: string;
  weaponSet: 0 | 1 | 2;
  levelInterval?: [number, number] | number;
  additionalText?: string;
}

export interface BuildStatSummary {
  totalAllocated: number;
  mainSetPoints: number;
  weaponSet1Points: number;
  weaponSet2Points: number;
  keystones: string[];
  notables: string[];
  jewelSockets: number;
  attributes: { str: number; dex: number; int: number };
  aggregatedStats: { label: string; value: number; isPercent: boolean }[];
}

export const POE2_INVENTORY_SLOTS = [
  'Weapon 1',
  'Offhand 1',
  'Weapon 2',
  'Offhand 2',
  'Helmet',
  'Body Armour',
  'Gloves',
  'Boots',
  'Amulet',
  'Ring 1',
  'Ring 2',
  'Belt',
  'Charm 1',
  'Charm 2',
  'Charm 3',
] as const;

export const POE2_DEFAULT_CLASSES: readonly CompactTreeClass[] = [
  {
    index: 6,
    name: 'Warrior',
    baseStr: 15,
    baseDex: 7,
    baseInt: 7,
    ascendancies: [
      { id: 'Warrior1', name: 'Titan' },
      { id: 'Warrior2', name: 'Warbringer' },
      { id: 'Warrior3', name: 'Smith of Kitava' },
    ],
  },
  {
    index: 3,
    name: 'Duelist',
    baseStr: 11,
    baseDex: 11,
    baseInt: 7,
    ascendancies: [
      { id: 'Duelist1', name: 'Master at Arms' },
      { id: 'Duelist2', name: 'Knight' },
    ],
  },
  {
    index: 9,
    name: 'Mercenary',
    baseStr: 11,
    baseDex: 11,
    baseInt: 7,
    ascendancies: [
      { id: 'Mercenary1', name: 'Tactician' },
      { id: 'Mercenary2', name: 'Witchhunter' },
      { id: 'Mercenary3', name: 'Gemling Legionnaire' },
    ],
  },
  {
    index: 2,
    name: 'Ranger',
    baseStr: 7,
    baseDex: 15,
    baseInt: 7,
    ascendancies: [
      { id: 'Ranger1', name: 'Deadeye' },
      { id: 'Ranger3', name: 'Pathfinder' },
    ],
  },
  {
    index: 8,
    name: 'Huntress',
    baseStr: 7,
    baseDex: 15,
    baseInt: 7,
    ascendancies: [
      { id: 'Huntress1', name: 'Amazon' },
      { id: 'Huntress2', name: 'Spirit Walker' },
      { id: 'Huntress3', name: 'Ritualist' },
    ],
  },
  {
    index: 10,
    name: 'Monk',
    baseStr: 7,
    baseDex: 11,
    baseInt: 11,
    ascendancies: [
      { id: 'Monk1', name: 'Martial Artist' },
      { id: 'Monk2', name: 'Invoker' },
      { id: 'Monk3', name: 'Acolyte of Chayula' },
    ],
  },
  {
    index: 4,
    name: 'Shadow',
    baseStr: 7,
    baseDex: 11,
    baseInt: 11,
    ascendancies: [
      { id: 'Shadow1', name: 'Assassin' },
      { id: 'Shadow2', name: 'Infiltrator' },
    ],
  },
  {
    index: 7,
    name: 'Sorceress',
    baseStr: 7,
    baseDex: 7,
    baseInt: 15,
    ascendancies: [
      { id: 'Sorceress1', name: 'Stormweaver' },
      { id: 'Sorceress2', name: 'Chronomancer' },
      { id: 'Sorceress3', name: 'Disciple of Varashta' },
    ],
  },
  {
    index: 1,
    name: 'Witch',
    baseStr: 7,
    baseDex: 7,
    baseInt: 15,
    ascendancies: [
      { id: 'Witch1', name: 'Infernalist' },
      { id: 'Witch2', name: 'Blood Mage' },
      { id: 'Witch3', name: 'Lich' },
      { id: 'Witch4', name: 'Abyssal Lich' },
    ],
  },
  {
    index: 11,
    name: 'Druid',
    baseStr: 11,
    baseDex: 7,
    baseInt: 11,
    ascendancies: [
      { id: 'Druid1', name: 'Oracle' },
      { id: 'Druid2', name: 'Shaman' },
    ],
  },
] as const;

/** Strip GGG PoE2 tooltip markup like `[EnergyShield|Energy Shield]` or `[Gain]` */
export function cleanPassiveStatText(raw: string): string {
  return raw
    .replace(/\[[^\]|]+\|([^\]]+)\]/g, '$1')
    .replace(/\[([^\]]+)\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeBuildPassives(passives?: BuildPassiveEntry[]): NormalizedBuildPassive[] {
  if (!Array.isArray(passives)) return [];
  const seen = new Map<string, NormalizedBuildPassive>();
  for (const entry of passives) {
    if (typeof entry === 'string') {
      const id = entry.trim();
      if (id && !seen.has(id)) {
        seen.set(id, { id, weaponSet: 0 });
      }
    } else if (entry && typeof entry === 'object' && typeof entry.id === 'string') {
      const id = entry.id.trim();
      if (!id) continue;
      const prev = seen.get(id);
      const ws =
        entry.weapon_set === 1 || entry.weapon_set === 2
          ? entry.weapon_set
          : (prev?.weaponSet ?? 0);
      seen.set(id, {
        id,
        weaponSet: ws,
        levelInterval: entry.level_interval ?? prev?.levelInterval,
        additionalText: entry.additional_text ?? prev?.additionalText,
      });
    }
  }
  return Array.from(seen.values());
}

export function sanitizeBuildFilename(name: string): string {
  const base = name
    .trim()
    .replace(/\.build$/i, '')
    .replace(/[^A-Za-z0-9 _\-().]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72)
    .replace(/[.\s]+$/g, '');
  const rawSafe = base || 'poe2_nexus_build';
  const safe = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i.test(rawSafe)
    ? `${rawSafe}_build`
    : rawSafe;
  return `${safe}.build`;
}

export function parseBuildFileJson(raw: string): {
  build: Poe2BuildFile | null;
  errors: string[];
} {
  const errors: string[] = [];
  const cleaned = raw.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return { build: null, errors: ['Build file is empty.'] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return { build: null, errors: [`Invalid JSON syntax: ${String(err)}`] };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { build: null, errors: ['Root JSON value must be an object matching GGG Build v1.'] };
  }

  const obj = parsed as Record<string, unknown>;
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : '';
  if (!name) {
    errors.push('Missing required "name" string field.');
  }

  const isValidLevelInterval = (val: unknown): val is [number, number] | number =>
    (typeof val === 'number' && Number.isFinite(val)) ||
    (Array.isArray(val) &&
      val.length === 2 &&
      typeof val[0] === 'number' &&
      Number.isFinite(val[0]) &&
      typeof val[1] === 'number' &&
      Number.isFinite(val[1]));

  let safeLink: string | undefined;
  if (obj.link !== undefined && typeof obj.link === 'string' && obj.link.trim()) {
    const candidate = obj.link.trim();
    try {
      const u = new URL(candidate);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') {
        errors.push('Build "link" must use http:// or https://.');
      } else {
        safeLink = candidate;
      }
    } catch {
      errors.push('Build "link" is not a valid URL.');
    }
  }

  const passives: BuildPassiveEntry[] = [];
  if (Array.isArray(obj.passives)) {
    for (const p of obj.passives) {
      if (typeof p === 'string' && p.trim()) {
        passives.push(p.trim());
      } else if (p && typeof p === 'object') {
        const po = p as Record<string, unknown>;
        const pid =
          typeof po.id === 'string'
            ? po.id.trim()
            : typeof po.node_id === 'string'
              ? po.node_id.trim()
              : '';
        if (pid) {
          const item: BuildPassiveObject = { id: pid };
          if (po.weapon_set === 0 || po.weapon_set === 1 || po.weapon_set === 2) {
            item.weapon_set = po.weapon_set;
          }
          if (isValidLevelInterval(po.level_interval)) {
            item.level_interval = po.level_interval;
          }
          if (typeof po.additional_text === 'string' && po.additional_text.trim()) {
            item.additional_text = po.additional_text.trim();
          } else if (typeof po.note === 'string' && po.note.trim()) {
            item.additional_text = po.note.trim();
          }
          passives.push(item);
        }
      }
    }
  }

  const skills: BuildSkillEntry[] = [];
  if (Array.isArray(obj.skills)) {
    for (const s of obj.skills) {
      if (typeof s === 'string' && s.trim()) {
        skills.push(s.trim());
      } else if (s && typeof s === 'object') {
        const so = s as Record<string, unknown>;
        const sid =
          typeof so.id === 'string'
            ? so.id.trim()
            : typeof so.name === 'string'
              ? so.name.trim()
              : '';
        if (!sid) continue;
        const skillObj: BuildSkillObject = { id: sid };
        if (typeof so.additional_text === 'string' && so.additional_text.trim()) {
          skillObj.additional_text = so.additional_text.trim();
        }
        if (isValidLevelInterval(so.level_interval)) {
          skillObj.level_interval = so.level_interval;
        }
        if (Array.isArray(so.support_skills)) {
          skillObj.support_skills = so.support_skills
            .map((sup) => {
              if (typeof sup === 'string' && sup.trim()) return sup.trim();
              if (sup && typeof sup === 'object') {
                const sub = sup as Record<string, unknown>;
                const subId =
                  typeof sub.id === 'string'
                    ? sub.id.trim()
                    : typeof sub.name === 'string'
                      ? sub.name.trim()
                      : '';
                if (!subId) return null;
                const supObj: BuildSupportObject = { id: subId };
                if (isValidLevelInterval(sub.level_interval)) {
                  supObj.level_interval = sub.level_interval;
                }
                if (typeof sub.additional_text === 'string' && sub.additional_text.trim()) {
                  supObj.additional_text = sub.additional_text.trim();
                } else if (typeof sub.note === 'string' && sub.note.trim()) {
                  supObj.additional_text = sub.note.trim();
                }
                return supObj;
              }
              return null;
            })
            .filter((x): x is string | BuildSupportObject => x !== null);
        }
        skills.push(skillObj);
      }
    }
  }

  const inventory_slots: BuildInventorySlot[] = [];
  if (Array.isArray(obj.inventory_slots)) {
    for (const slot of obj.inventory_slots) {
      if (slot && typeof slot === 'object') {
        const sl = slot as Record<string, unknown>;
        if (typeof sl.slot === 'string' && sl.slot.trim()) {
          const rawNotes = typeof sl.notes === 'string' && sl.notes.trim() ? sl.notes.trim() : undefined;
          const rawAdd =
            typeof sl.additional_text === 'string' && sl.additional_text.trim()
              ? sl.additional_text.trim()
              : undefined;
          inventory_slots.push({
            slot: sl.slot.trim(),
            item_name: typeof sl.item_name === 'string' ? sl.item_name.trim() : undefined,
            notes: rawNotes ?? rawAdd,
            ...(rawAdd ? { additional_text: rawAdd } : {}),
          });
        }
      }
    }
  }

  const build: Poe2BuildFile = {
    name: name || 'Untitled PoE2 Build',
    ...(typeof obj.author === 'string' && obj.author.trim() ? { author: obj.author.trim() } : {}),
    ...(safeLink ? { link: safeLink } : {}),
    ...(typeof obj.description === 'string' && obj.description.trim()
      ? { description: obj.description.trim() }
      : {}),
    ...(typeof obj.ascendancy === 'string' && obj.ascendancy.trim()
      ? { ascendancy: obj.ascendancy.trim() }
      : {}),
    passives,
    skills,
    inventory_slots,
  };

  return { build, errors };
}

/** Serialize to strict GGG PoE2 1.0 `.build` JSON format (no BOM, no trailing commas) */
export function serializeBuildFile(build: Poe2BuildFile): string {
  const out: Record<string, unknown> = {
    name: build.name.trim() || 'Untitled PoE2 Build',
  };
  if (build.author?.trim()) out.author = build.author.trim();
  if (build.link?.trim()) out.link = build.link.trim();
  if (build.description?.trim()) out.description = build.description.trim();
  if (build.ascendancy?.trim()) out.ascendancy = build.ascendancy.trim();

  if (build.passives && build.passives.length > 0) {
    out.passives = build.passives.map((p) => {
      if (typeof p === 'string') return p;
      const hasExtra =
        (p.weapon_set !== undefined && p.weapon_set !== 0) ||
        p.level_interval !== undefined ||
        Boolean(p.additional_text?.trim());
      if (!hasExtra) return p.id;
      const obj: BuildPassiveObject = { id: p.id };
      if (p.weapon_set === 1 || p.weapon_set === 2) obj.weapon_set = p.weapon_set;
      if (p.level_interval !== undefined) obj.level_interval = p.level_interval;
      if (p.additional_text?.trim()) obj.additional_text = p.additional_text.trim();
      return obj;
    });
  }
  if (build.skills && build.skills.length > 0) {
    out.skills = build.skills;
  }
  if (build.inventory_slots && build.inventory_slots.length > 0) {
    out.inventory_slots = build.inventory_slots
      .filter(
        (s) => s.slot.trim() && (s.item_name?.trim() || s.notes?.trim() || s.additional_text?.trim())
      )
      .map((s) => {
        const slotOut: BuildInventorySlot = { slot: s.slot.trim() };
        if (s.item_name?.trim()) slotOut.item_name = s.item_name.trim();
        const addText = s.additional_text?.trim();
        const notesText = s.notes?.trim();
        if (addText) {
          slotOut.additional_text = addText;
          if (notesText && notesText !== addText) slotOut.notes = notesText;
        } else if (notesText) {
          slotOut.notes = notesText;
        }
        return slotOut;
      });
  }
  return `${JSON.stringify(out, null, 2)}\n`;
}

const TREE_GRAPH_CACHE = new WeakMap<
  readonly CompactTreeNode[],
  { adjacency: Map<string, string[]>; startSkills: Set<string> }
>();

function getCachedTreeGraph(nodes: readonly CompactTreeNode[]) {
  let cached = TREE_GRAPH_CACHE.get(nodes);
  if (cached) return cached;

  const adjacencySets = new Map<string, Set<string>>();
  const startSkills = new Set<string>();
  const ensure = (k: string) => {
    let set = adjacencySets.get(k);
    if (!set) {
      set = new Set<string>();
      adjacencySets.set(k, set);
    }
    return set;
  };
  for (const n of nodes) {
    if (n.kind === 'classStart' || n.kind === 'ascStart') {
      startSkills.add(n.skill);
    }
    const set = ensure(n.skill);
    for (const to of n.out) {
      if (to === n.skill) continue;
      set.add(to);
      ensure(to).add(n.skill);
    }
  }
  const adjacency = new Map<string, string[]>();
  for (const [k, s] of adjacencySets.entries()) {
    adjacency.set(k, Array.from(s));
  }
  cached = { adjacency, startSkills };
  TREE_GRAPH_CACHE.set(nodes, cached);
  return cached;
}

/**
 * Compute shortest unweighted BFS path across the official PoE2 passive tree graph
 * from any node in `sourceSkills` to `targetSkill`.
 */
export function findShortestTreePath(
  nodes: readonly CompactTreeNode[],
  sourceSkills: ReadonlySet<string>,
  targetSkill: string
): string[] {
  if (sourceSkills.has(targetSkill)) return [targetSkill];
  const { adjacency, startSkills } = getCachedTreeGraph(nodes);

  const visited = new Set<string>();
  const parent = new Map<string, string | null>();
  const queue: string[] = [];

  for (const src of sourceSkills) {
    if (adjacency.has(src)) {
      visited.add(src);
      parent.set(src, null);
      queue.push(src);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    if (cur === targetSkill) {
      const path: string[] = [];
      let step: string | null | undefined = cur;
      while (step !== null && step !== undefined) {
        path.push(step);
        step = parent.get(step);
      }
      return path.reverse();
    }
    for (const next of adjacency.get(cur) || []) {
      const isBlockedStart =
        startSkills.has(next) && !sourceSkills.has(next) && next !== targetSkill;
      if (!visited.has(next) && !isBlockedStart) {
        visited.add(next);
        parent.set(next, cur);
        queue.push(next);
      }
    }
  }
  return [];
}

/** Aggregate attributes, keystones, notables, and numeric stat totals from allocated passives */
export function summarizeBuildPassives(
  passives: readonly NormalizedBuildPassive[],
  nodeById: ReadonlyMap<string, CompactTreeNode>
): BuildStatSummary {
  let mainSetPoints = 0;
  let weaponSet1Points = 0;
  let weaponSet2Points = 0;
  for (const p of passives) {
    if (p.weaponSet === 1) weaponSet1Points++;
    else if (p.weaponSet === 2) weaponSet2Points++;
    else mainSetPoints++;
  }

  // Weapon Set 1 and Weapon Set 2 are mutually exclusive in PoE2: when both are allocated,
  // summarize Main + Weapon Set 1 rather than double-counting both weapon sets together.
  const excludeWeaponSet2 = weaponSet1Points > 0 && weaponSet2Points > 0;

  let jewelSockets = 0;
  const keystones: string[] = [];
  const notables: string[] = [];
  const attributes = { str: 0, dex: 0, int: 0 };
  const statTotals = new Map<string, { label: string; value: number; isPercent: boolean }>();

  for (const p of passives) {
    if (excludeWeaponSet2 && p.weaponSet === 2) continue;

    const node = nodeById.get(p.id);
    if (!node) continue;

    if (node.kind === 'keystone') keystones.push(node.name);
    else if (node.kind === 'notable') notables.push(node.name);
    else if (node.kind === 'jewel') jewelSockets++;

    if (node.str) attributes.str += node.str;
    if (node.dex) attributes.dex += node.dex;
    if (node.int) attributes.int += node.int;

    for (const rawStat of node.stats) {
      const cleaned = cleanPassiveStatText(rawStat);
      const pctMatch = /^([+-]?\d+(?:\.\d+)?)%\s+(.+)$/.exec(cleaned);
      if (pctMatch) {
        const val = Number(pctMatch[1]);
        const label = pctMatch[2].trim();
        const key = `%:${label.toLowerCase()}`;
        const cur = statTotals.get(key);
        if (cur) cur.value = Number((cur.value + val).toFixed(2));
        else statTotals.set(key, { label, value: Number(val.toFixed(2)), isPercent: true });
        continue;
      }
      const flatMatch = /^([+-]\d+(?:\.\d+)?)\s+to\s+(.+)$/i.exec(cleaned);
      if (flatMatch) {
        const val = Number(flatMatch[1]);
        const label = flatMatch[2].trim();
        const labelLow = label.toLowerCase();
        if (labelLow === 'all attributes') {
          if (!node.str) attributes.str += val;
          if (!node.dex) attributes.dex += val;
          if (!node.int) attributes.int += val;
        } else {
          // Handle both single ("strength") and dual-attribute notables ("strength and dexterity", etc.)
          const attrParts = labelLow.split(/\s+and\s+|\s*,\s*/);
          if (attrParts.every((p) => p === 'strength' || p === 'dexterity' || p === 'intelligence')) {
            if (attrParts.includes('strength') && !node.str) attributes.str += val;
            if (attrParts.includes('dexterity') && !node.dex) attributes.dex += val;
            if (attrParts.includes('intelligence') && !node.int) attributes.int += val;
          }
        }
        const key = `+:${labelLow}`;
        const cur = statTotals.get(key);
        if (cur) cur.value = Number((cur.value + val).toFixed(2));
        else statTotals.set(key, { label, value: Number(val.toFixed(2)), isPercent: false });
      }
    }
  }

  const aggregatedStats = Array.from(statTotals.values()).sort(
    (a, b) => Math.abs(b.value) - Math.abs(a.value)
  );

  return {
    // Weapon Set 1 and Set 2 share the same passive point budget in PoE2 (never double-count both!)
    totalAllocated: mainSetPoints + Math.max(weaponSet1Points, weaponSet2Points),
    mainSetPoints,
    weaponSet1Points,
    weaponSet2Points,
    keystones,
    notables,
    jewelSockets,
    attributes,
    aggregatedStats: aggregatedStats.slice(0, 30),
  };
}
