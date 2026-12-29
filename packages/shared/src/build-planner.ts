/**
 * PoE2 1.0 Native Build Planner Engine (`.build` Version 1 schema + Official Skill Tree)
 * Compatible with Documents/My Games/Path of Exile 2/BuildPlanner/*.build
 */

import type {
  Pob2BuildDetail,
  Pob2EquippedItem,
  Pob2PassiveNodeEntry,
  Pob2SkillGroup,
} from './build-audit.js';

export interface BuildPassiveObject {
  id: string;
  level_interval?: [number, number] | number;
  weapon_set?: 0 | 1 | 2;
  additional_text?: string;
}

export type BuildPassiveEntry = string | BuildPassiveObject;
export type BuildPassive = BuildPassiveEntry;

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
export type BuildSkill = BuildSkillEntry;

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

export type NativePoe2Build = Poe2BuildFile;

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

// ============================================================
// Official PoE2 1.0 `.build` Validator & PoB2 -> `.build` Converter
// ============================================================

export interface NativeBuildValidationResult {
  valid: boolean;
  errors: string[];
}

export interface ConvertPob2ToNativeBuildStats {
  passivesMapped: number;
  passivesSkipped: number;
  skillsMapped: number;
}

export interface ConvertPob2ToNativeBuildResult {
  build: NativePoe2Build;
  filename: string;
  stats: ConvertPob2ToNativeBuildStats;
}

const VALID_INVENTORY_SLOT_SET = new Set<string>(POE2_INVENTORY_SLOTS);
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function sanitizeBuildTextLine(raw: string | undefined | null, maxLen = 128): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(CONTROL_CHARS_RE, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function isValidLevelIntervalValue(val: unknown): val is [number, number] | number {
  return (
    (typeof val === 'number' && Number.isFinite(val) && val >= 1 && val <= 100) ||
    (Array.isArray(val) &&
      val.length === 2 &&
      typeof val[0] === 'number' &&
      Number.isFinite(val[0]) &&
      typeof val[1] === 'number' &&
      Number.isFinite(val[1]) &&
      val[0] >= 1 &&
      val[1] <= 100 &&
      val[0] <= val[1])
  );
}

function collectValidAscendancyLookup(tree?: CompactSkillTree | null): {
  canonicalNames: Set<string>;
  byLowerOrId: Map<string, string>;
} {
  const canonicalNames = new Set<string>();
  const byLowerOrId = new Map<string, string>();
  const sources: readonly CompactTreeClass[] =
    tree?.classes && tree.classes.length > 0
      ? [...tree.classes, ...POE2_DEFAULT_CLASSES]
      : POE2_DEFAULT_CLASSES;

  for (const cls of sources) {
    for (const asc of cls.ascendancies) {
      const name = asc.name?.trim();
      if (!name) continue;
      canonicalNames.add(name);
      const lowName = name.toLowerCase();
      if (!byLowerOrId.has(lowName)) byLowerOrId.set(lowName, name);
      const lowId = asc.id?.trim().toLowerCase();
      if (lowId && !byLowerOrId.has(lowId)) byLowerOrId.set(lowId, name);
    }
  }
  return { canonicalNames, byLowerOrId };
}

function resolveCanonicalPoe2Ascendancy(
  raw: string | undefined | null,
  tree?: CompactSkillTree | null
): string | undefined {
  const cleaned = sanitizeBuildTextLine(raw, 64);
  if (!cleaned) return undefined;
  const low = cleaned.toLowerCase();
  if (low === 'none' || low === 'unknown' || low === 'unascended') return undefined;
  const { byLowerOrId } = collectValidAscendancyLookup(tree);
  return byLowerOrId.get(low);
}

/**
 * Validates a `NativePoe2Build` against GGG PoE2 1.0 `.build` schema v1 rules
 * (name, optional HTTP(S) link, valid PoE2 ascendancy when specified, passive node IDs
 * checked against `tree.nodes` when provided, valid skills/supports, and valid inventory slots).
 */
export function validateNativeBuild(
  build: NativePoe2Build | null | undefined,
  tree?: CompactSkillTree | null
): NativeBuildValidationResult {
  const errors: string[] = [];
  if (!build || typeof build !== 'object' || Array.isArray(build)) {
    return { valid: false, errors: ['Build must be a non-null object.'] };
  }

  const name = typeof build.name === 'string' ? build.name.trim() : '';
  if (!name) {
    errors.push('Build "name" must be a non-empty string.');
  } else if (name.length > 128) {
    errors.push('Build "name" exceeds 128 characters.');
  } else if (/[\u0000-\u001F\u007F]/.test(name)) {
    errors.push('Build "name" must not contain control characters.');
  }

  if (build.link !== undefined && build.link !== '') {
    if (typeof build.link !== 'string') {
      errors.push('Build "link" must be a string.');
    } else {
      try {
        const u = new URL(build.link.trim());
        if (u.protocol !== 'https:' && u.protocol !== 'http:') {
          errors.push('Build "link" must use http:// or https://.');
        }
      } catch {
        errors.push('Build "link" is not a valid URL.');
      }
    }
  }

  if (build.ascendancy !== undefined && build.ascendancy !== '') {
    if (typeof build.ascendancy !== 'string') {
      errors.push('Build "ascendancy" must be a string.');
    } else {
      const trimmedAsc = build.ascendancy.trim();
      const { canonicalNames } = collectValidAscendancyLookup(tree);
      if (!canonicalNames.has(trimmedAsc)) {
        errors.push(`Unknown PoE2 ascendancy "${trimmedAsc}".`);
      }
    }
  }

  const validTreeNodeIds =
    tree && Array.isArray(tree.nodes) && tree.nodes.length > 0
      ? new Set(tree.nodes.map((n) => n.id))
      : null;

  if (build.passives !== undefined) {
    if (!Array.isArray(build.passives)) {
      errors.push('Build "passives" must be an array.');
    } else {
      const seenPassives = new Set<string>();
      for (let i = 0; i < build.passives.length; i++) {
        const entry = build.passives[i];
        let pid = '';
        if (typeof entry === 'string') {
          pid = entry.trim();
        } else if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
          pid = typeof entry.id === 'string' ? entry.id.trim() : '';
          if (
            entry.weapon_set !== undefined &&
            entry.weapon_set !== 0 &&
            entry.weapon_set !== 1 &&
            entry.weapon_set !== 2
          ) {
            errors.push(`Passive[${i}] has invalid weapon_set.`);
          }
          if (
            entry.level_interval !== undefined &&
            !isValidLevelIntervalValue(entry.level_interval)
          ) {
            errors.push(`Passive[${i}] has invalid level_interval.`);
          }
        } else {
          errors.push(`Passive[${i}] must be a string or passive object.`);
          continue;
        }
        if (!pid) {
          errors.push(`Passive[${i}] has an empty node id.`);
          continue;
        }
        if (seenPassives.has(pid)) {
          errors.push(`Duplicate passive node id "${pid}".`);
          continue;
        }
        seenPassives.add(pid);
        if (validTreeNodeIds && !validTreeNodeIds.has(pid)) {
          errors.push(`Passive node id "${pid}" does not exist in the PoE2 skill tree.`);
        }
      }
    }
  }

  if (build.skills !== undefined) {
    if (!Array.isArray(build.skills)) {
      errors.push('Build "skills" must be an array.');
    } else {
      for (let i = 0; i < build.skills.length; i++) {
        const sk = build.skills[i];
        if (typeof sk === 'string') {
          if (!sk.trim()) errors.push(`Skill[${i}] must not be empty.`);
        } else if (sk && typeof sk === 'object' && !Array.isArray(sk)) {
          if (typeof sk.id !== 'string' || !sk.id.trim()) {
            errors.push(`Skill[${i}] is missing a non-empty "id".`);
          }
          if (sk.level_interval !== undefined && !isValidLevelIntervalValue(sk.level_interval)) {
            errors.push(`Skill[${i}] has invalid level_interval.`);
          }
          if (sk.support_skills !== undefined) {
            if (!Array.isArray(sk.support_skills)) {
              errors.push(`Skill[${i}].support_skills must be an array.`);
            } else {
              for (let j = 0; j < sk.support_skills.length; j++) {
                const sup = sk.support_skills[j];
                if (typeof sup === 'string') {
                  if (!sup.trim()) errors.push(`Skill[${i}].support_skills[${j}] is empty.`);
                } else if (sup && typeof sup === 'object' && !Array.isArray(sup)) {
                  if (typeof sup.id !== 'string' || !sup.id.trim()) {
                    errors.push(`Skill[${i}].support_skills[${j}] is missing a non-empty "id".`);
                  }
                  if (
                    sup.level_interval !== undefined &&
                    !isValidLevelIntervalValue(sup.level_interval)
                  ) {
                    errors.push(`Skill[${i}].support_skills[${j}] has invalid level_interval.`);
                  }
                } else {
                  errors.push(`Skill[${i}].support_skills[${j}] has invalid type.`);
                }
              }
            }
          }
        } else {
          errors.push(`Skill[${i}] must be a string or skill object.`);
        }
      }
    }
  }

  if (build.inventory_slots !== undefined) {
    if (!Array.isArray(build.inventory_slots)) {
      errors.push('Build "inventory_slots" must be an array.');
    } else {
      for (let i = 0; i < build.inventory_slots.length; i++) {
        const slot = build.inventory_slots[i];
        if (!slot || typeof slot !== 'object' || Array.isArray(slot)) {
          errors.push(`inventory_slots[${i}] must be an object.`);
          continue;
        }
        const slotName = typeof slot.slot === 'string' ? slot.slot.trim() : '';
        if (!slotName) {
          errors.push(`inventory_slots[${i}] is missing a non-empty "slot".`);
        } else if (!VALID_INVENTORY_SLOT_SET.has(slotName)) {
          errors.push(`inventory_slots[${i}] has unsupported slot "${slotName}".`);
        }
      }
    }
  }

  if (errors.length === 0) {
    const parsed = parseBuildFileJson(serializeBuildFile(build));
    if (!parsed.build || parsed.errors.length > 0) {
      errors.push(...parsed.errors);
    }
  }

  return { valid: errors.length === 0, errors };
}

function mapPob2SlotToNativeSlot(rawSlot: string): (typeof POE2_INVENTORY_SLOTS)[number] | null {
  const low = rawSlot.trim().toLowerCase().replace(/\s+/g, ' ');
  switch (low) {
    case 'weapon 1':
    case 'main hand':
    case 'weapon 1 set 1':
      return 'Weapon 1';
    case 'weapon 2':
    case 'offhand 1':
    case 'off hand':
    case 'weapon 2 set 1':
      return 'Offhand 1';
    case 'weapon 1 swap':
    case 'weapon 1 set 2':
      return 'Weapon 2';
    case 'weapon 2 swap':
    case 'weapon 2 set 2':
    case 'offhand 2':
      return 'Offhand 2';
    case 'helmet':
    case 'helm':
      return 'Helmet';
    case 'body armour':
    case 'body armor':
    case 'chest':
      return 'Body Armour';
    case 'gloves':
      return 'Gloves';
    case 'boots':
      return 'Boots';
    case 'amulet':
      return 'Amulet';
    case 'ring 1':
      return 'Ring 1';
    case 'ring 2':
      return 'Ring 2';
    case 'belt':
      return 'Belt';
    case 'charm 1':
      return 'Charm 1';
    case 'charm 2':
      return 'Charm 2';
    case 'charm 3':
      return 'Charm 3';
    default:
      return null;
  }
}

function formatEquippedItemName(item: Pob2EquippedItem): string {
  const name = sanitizeBuildTextLine(item.name, 80);
  const base = sanitizeBuildTextLine(item.baseType, 80);
  if (name && base && name.toLowerCase() !== base.toLowerCase()) {
    return `${name} (${base})`.slice(0, 120);
  }
  return name || base || 'Equipped Item';
}

function formatEquippedItemNotes(item: Pob2EquippedItem): string {
  const parts: string[] = [];
  const rarity = sanitizeBuildTextLine(item.rarity, 24);
  if (rarity && rarity.toLowerCase() !== 'unknown') {
    parts.push(rarity);
  }
  if (typeof item.itemLevel === 'number' && Number.isFinite(item.itemLevel) && item.itemLevel > 0) {
    parts.push(`iLvl ${Math.round(item.itemLevel)}`);
  }
  const cleanMods = [...(item.implicits ?? []), ...(item.mods ?? [])]
    .map((m) =>
      sanitizeBuildTextLine(cleanPassiveStatText(m.replace(/^\{[^}]+\}\s*/, '')), 80)
    )
    .filter(Boolean)
    .slice(0, 4);
  if (cleanMods.length > 0) {
    parts.push(cleanMods.join('; '));
  }
  return parts.join(' — ').slice(0, 240);
}

function normalizeSkillGroups(
  rawSkills: Pob2BuildDetail['skills']
): BuildSkillObject[] {
  if (!Array.isArray(rawSkills) || rawSkills.length === 0) return [];
  const out: BuildSkillObject[] = [];
  const seenKeys = new Set<string>();

  const pushSkill = (idRaw: string, supportsRaw: string[], noteRaw?: string) => {
    const id = sanitizeBuildTextLine(idRaw, 80);
    if (!id) return;
    const dedupSupports: string[] = [];
    const supSeen = new Set<string>();
    for (const s of supportsRaw) {
      const clean = sanitizeBuildTextLine(s, 80);
      if (!clean) continue;
      const low = clean.toLowerCase();
      if (supSeen.has(low)) continue;
      supSeen.add(low);
      dedupSupports.push(clean);
    }
    const key = `${id.toLowerCase()}|${dedupSupports.map((s) => s.toLowerCase()).join(',')}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);

    const skillObj: BuildSkillObject = { id };
    if (dedupSupports.length > 0) {
      skillObj.support_skills = dedupSupports;
    }
    const note = sanitizeBuildTextLine(noteRaw, 100);
    if (note && note.toLowerCase() !== id.toLowerCase()) {
      skillObj.additional_text = note;
    }
    out.push(skillObj);
  };

  for (const entry of rawSkills) {
    if (typeof entry === 'string') {
      pushSkill(entry, []);
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;
    const group = entry as Pob2SkillGroup;
    if (group.enabled === false) continue;

    if (typeof group.activeSkill === 'string' && group.activeSkill.trim()) {
      const supports = Array.isArray(group.supportGems) ? group.supportGems : [];
      pushSkill(group.activeSkill, supports, group.label || group.slot);
      continue;
    }

    if (Array.isArray(group.gems) && group.gems.length > 0) {
      const enabledGems = group.gems.filter(
        (g) => g && g.enabled !== false && typeof g.name === 'string' && g.name.trim().length > 0
      );
      if (enabledGems.length === 0) continue;
      const supportGems = enabledGems.filter((g) => g.isSupport === true).map((g) => g.name);
      const activeGems = enabledGems.filter((g) => g.isSupport !== true);
      if (activeGems.length === 0) continue;

      // Prioritize mainActiveSkill (1-based) when multiple active gems share a socket group
      const orderedActive = [...activeGems];
      if (
        typeof group.mainActiveSkill === 'number' &&
        Number.isInteger(group.mainActiveSkill) &&
        group.mainActiveSkill >= 2 &&
        group.mainActiveSkill <= orderedActive.length
      ) {
        const [mainGem] = orderedActive.splice(group.mainActiveSkill - 1, 1);
        orderedActive.unshift(mainGem);
      }
      for (const act of orderedActive) {
        const gemMeta: string[] = [];
        if (group.label?.trim() && group.label.trim().toLowerCase() !== act.name.trim().toLowerCase()) {
          gemMeta.push(group.label.trim());
        } else if (group.slot?.trim()) {
          gemMeta.push(group.slot.trim());
        }
        if (typeof act.level === 'number' && Number.isFinite(act.level) && act.level > 0) {
          gemMeta.push(`Lv ${Math.round(act.level)}`);
        }
        if (typeof act.quality === 'number' && Number.isFinite(act.quality) && act.quality > 0) {
          gemMeta.push(`${Math.round(act.quality)}% Q`);
        }
        pushSkill(act.name, supportGems, gemMeta.join(' · '));
      }
    }
  }

  return out;
}

/**
 * Converts a `Pob2BuildDetail` (from PoB2 XML / headless bridge) into an official PoE2 1.0
 * in-game `.build` object strictly compliant with `validateNativeBuild()` (0 validation errors).
 *
 * When `tree` is provided, passive node IDs / numeric PoB2 skill hashes are resolved and filtered
 * strictly against `tree.nodes` so PoE2 never rejects unknown hashes, preserving weapon set 1/2 tags.
 */
export function convertPob2DetailToNativeBuild(
  detail: Pob2BuildDetail,
  tree?: CompactSkillTree | null
): ConvertPob2ToNativeBuildResult {
  const buildName = sanitizeBuildTextLine(detail?.name, 120) || 'PoB2 Build';
  const ascendancy = resolveCanonicalPoe2Ascendancy(detail?.ascendancy, tree);

  // 1) Passive tree mapping (supports canonical node IDs AND numeric skill hashes, preserving weapon sets)
  const hasTree = Boolean(tree && Array.isArray(tree.nodes) && tree.nodes.length > 0);
  const nodeById = new Map<string, CompactTreeNode>();
  const nodeBySkill = new Map<string, CompactTreeNode>();
  if (hasTree && tree) {
    for (const n of tree.nodes) {
      nodeById.set(n.id, n);
      nodeBySkill.set(n.skill, n);
    }
  }

  interface ResolvedPassiveState {
    id: string;
    weaponSet: 0 | 1 | 2;
    levelInterval?: [number, number] | number;
    additionalText?: string;
  }

  const passiveMap = new Map<string, ResolvedPassiveState>();
  let passivesSkipped = 0;

  const ingestPassive = (
    rawEntry: string | number | Pob2PassiveNodeEntry,
    forcedWeaponSet?: 1 | 2
  ) => {
    let rawId = '';
    let ws: 0 | 1 | 2 = forcedWeaponSet ?? 0;
    let levelInterval: [number, number] | number | undefined;
    let additionalText: string | undefined;

    if (typeof rawEntry === 'string' || typeof rawEntry === 'number') {
      rawId = sanitizeBuildTextLine(String(rawEntry), 128);
    } else if (rawEntry && typeof rawEntry === 'object') {
      rawId = sanitizeBuildTextLine(
        rawEntry.id !== undefined && rawEntry.id !== null ? String(rawEntry.id) : '',
        128
      );
      const entryWs = rawEntry.weaponSet ?? rawEntry.weapon_set;
      if (forcedWeaponSet) {
        ws = forcedWeaponSet;
      } else if (entryWs === 1 || entryWs === 2) {
        ws = entryWs;
      }
      if (isValidLevelIntervalValue(rawEntry.level_interval)) {
        levelInterval = rawEntry.level_interval;
      }
      const note = sanitizeBuildTextLine(rawEntry.additional_text ?? rawEntry.note, 160);
      if (note) additionalText = note;
    }

    if (!rawId) {
      passivesSkipped += 1;
      return;
    }

    let resolvedId = rawId;
    if (hasTree) {
      const matched = nodeById.get(rawId) ?? nodeBySkill.get(rawId);
      if (!matched) {
        passivesSkipped += 1;
        return;
      }
      resolvedId = matched.id;
    }

    const existing = passiveMap.get(resolvedId);
    if (existing) {
      if (ws === 1 || ws === 2) existing.weaponSet = ws;
      if (levelInterval !== undefined && existing.levelInterval === undefined) {
        existing.levelInterval = levelInterval;
      }
      if (additionalText && !existing.additionalText) {
        existing.additionalText = additionalText;
      }
      return;
    }

    passiveMap.set(resolvedId, {
      id: resolvedId,
      weaponSet: ws,
      levelInterval,
      additionalText,
    });
  };

  for (const p of detail?.passives ?? []) {
    ingestPassive(p);
  }
  for (const p of detail?.weaponSet1Passives ?? []) {
    ingestPassive(p, 1);
  }
  for (const p of detail?.weaponSet2Passives ?? []) {
    ingestPassive(p, 2);
  }

  const passives: BuildPassive[] = Array.from(passiveMap.values()).map((p) => {
    const hasMeta =
      p.weaponSet === 1 ||
      p.weaponSet === 2 ||
      p.levelInterval !== undefined ||
      Boolean(p.additionalText);
    if (!hasMeta) return p.id;
    const obj: BuildPassiveObject = { id: p.id };
    if (p.weaponSet === 1 || p.weaponSet === 2) obj.weapon_set = p.weaponSet;
    if (p.levelInterval !== undefined) obj.level_interval = p.levelInterval;
    if (p.additionalText) obj.additional_text = p.additionalText;
    return obj;
  });

  // 2) Skills + support gems
  const skills: BuildSkill[] = normalizeSkillGroups(detail?.skills);

  // 3) Equipped gear -> official PoE2 inventory_slots + overflow notes for description
  const inventorySlots: BuildInventorySlot[] = [];
  const seenSlots = new Set<string>();
  const extraGearNotes: string[] = [];

  for (const item of detail?.items ?? []) {
    if (!item || typeof item !== 'object') continue;
    const mappedSlot = mapPob2SlotToNativeSlot(item.slot || '');
    const itemName = formatEquippedItemName(item);
    const notes = formatEquippedItemNotes(item);

    if (mappedSlot && !seenSlots.has(mappedSlot)) {
      seenSlots.add(mappedSlot);
      inventorySlots.push({
        slot: mappedSlot,
        item_name: itemName,
        ...(notes ? { notes } : {}),
      });
    } else if (item.slot?.trim()) {
      const slotLabel = sanitizeBuildTextLine(item.slot, 32);
      extraGearNotes.push(`${slotLabel}: ${itemName}${notes ? ` (${notes})` : ''}`);
    }
  }

  // 4) Human-readable description (class, level, PoB2 stats snapshot, extra gear notes)
  const descLines: string[] = [];
  const levelNum =
    typeof detail?.level === 'number' && Number.isFinite(detail.level) && detail.level > 0
      ? Math.max(1, Math.min(100, Math.round(detail.level)))
      : null;
  const className = sanitizeBuildTextLine(detail?.className, 40);
  const classLabel = className && className.toLowerCase() !== 'unknown' ? className : '';
  const identityParts: string[] = [];
  if (levelNum !== null) identityParts.push(`Level ${levelNum}`);
  if (classLabel) identityParts.push(classLabel);
  if (ascendancy) identityParts.push(ascendancy);
  descLines.push(
    identityParts.length > 0
      ? `Exported from Path of Building 2 (${identityParts.join(' · ')}).`
      : 'Exported from Path of Building 2.'
  );

  const st = detail?.stats ?? {};
  const finitePos = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  const finiteNum = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;

  const statSummary: string[] = [];
  const dps =
    finitePos(st.FullDPS) ?? finitePos(st.CombinedDPS) ?? finitePos(st.TotalDPS);
  if (dps !== null) statSummary.push(`DPS: ${Math.round(dps).toLocaleString('en-US')}`);
  const ehp = finitePos(st.TotalEHP);
  if (ehp !== null) statSummary.push(`EHP: ${Math.round(ehp).toLocaleString('en-US')}`);
  const life = finitePos(st.Life);
  if (life !== null) statSummary.push(`Life: ${Math.round(life)}`);
  const es = finitePos(st.EnergyShield);
  if (es !== null) statSummary.push(`ES: ${Math.round(es)}`);
  const spirit = finitePos(st.Spirit);
  if (spirit !== null) statSummary.push(`Spirit: ${Math.round(spirit)}`);
  const fRes = finiteNum(st.FireResist);
  const cRes = finiteNum(st.ColdResist);
  const lRes = finiteNum(st.LightningResist);
  const chRes = finiteNum(st.ChaosResist);
  if (fRes !== null && cRes !== null && lRes !== null) {
    const resStr = `${Math.round(fRes)}/${Math.round(cRes)}/${Math.round(lRes)}${
      chRes !== null ? `/${Math.round(chRes)}` : ''
    }%`;
    statSummary.push(`Res: ${resStr}`);
  }
  if (statSummary.length > 0) {
    descLines.push(statSummary.join(' | '));
  }
  if (extraGearNotes.length > 0) {
    descLines.push(`Extra Gear: ${extraGearNotes.slice(0, 8).join(' | ')}`);
  }

  const description = descLines.join('\n').slice(0, 2000);

  const build: NativePoe2Build = {
    name: buildName,
    ...(ascendancy ? { ascendancy } : {}),
    ...(description ? { description } : {}),
    passives,
    skills,
    inventory_slots: inventorySlots,
  };

  return {
    build,
    filename: sanitizeBuildFilename(buildName),
    stats: {
      passivesMapped: passives.length,
      passivesSkipped,
      skillsMapped: skills.length,
    },
  };
}
