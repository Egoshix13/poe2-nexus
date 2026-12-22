import { trade2CategoryToEnItemClass } from './text-utils.js';
import type { AlvaItemPrice } from './types.js';
import type { ParsedClipboardItem } from './price-check.js';

export type FilterAction = 'Show' | 'Hide' | 'Minimal';

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface FilterRuleBlock {
  index: number;
  lineStart: number;
  lineEnd: number;
  action: FilterAction;
  section?: string;
  comment?: string;
  classes: string[];
  exactClass?: boolean;
  negatedClass?: boolean;
  baseTypes: string[];
  exactBaseType: boolean;
  negatedBaseType?: boolean;
  rarity?: string;
  rarities?: string[];
  areaLevel?: string;
  areaLevels?: string[];
  itemLevel?: string;
  itemLevels?: string[];
  gemLevel?: string;
  gemLevels?: string[];
  waystoneTier?: string;
  waystoneTiers?: string[];
  stackSize?: string;
  stackSizes?: string[];
  corrupted?: boolean;
  identified?: boolean;
  mirrored?: boolean;
  unmodeledConditions?: string[];
  fontSize?: number;
  textColor?: RgbaColor;
  borderColor?: RgbaColor;
  backgroundColor?: RgbaColor;
  alertSound?: string;
  customSound?: string;
  playEffect?: string;
  minimapIcon?: string;
  disableDropSound?: boolean;
  continueProcessing?: boolean;
  rawLines: string[];
}

export interface FilterLintDiagnostic {
  line: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface ParsedLootFilter {
  meta: {
    version?: string;
    type?: string;
    style?: string;
    author?: string;
  };
  sections: string[];
  blocks: FilterRuleBlock[];
  showCount: number;
  hideCount: number;
  minimalCount: number;
  referencedSounds: string[];
  diagnostics: FilterLintDiagnostic[];
}

export interface LocalFilterSummary {
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
  version?: string;
  strictness?: string;
  author?: string;
  ruleCount: number;
}

export interface AlvaFilterAuditRow {
  itemId: string;
  name: string;
  category: string;
  priceInDivine: number;
  volume24hDivine: number;
  status: 'highlighted' | 'shown' | 'hidden' | 'unmatched';
  matchedBlockLine?: number;
  matchedAction?: FilterAction;
  hasSoundOrBeam: boolean;
}

export interface FilterSimulationStyle {
  textColor?: RgbaColor;
  borderColor?: RgbaColor;
  backgroundColor?: RgbaColor;
  fontSize?: number;
  beam?: string;
  minimapIcon?: string;
  alertSound?: string;
  customSound?: string;
}

export interface FilterSimulationResult {
  matched: boolean;
  action: FilterAction | 'Default';
  ruleIndex: number | null;
  lineStart?: number;
  lineEnd?: number;
  section?: string;
  comment?: string;
  tierHint?: string;
  matchedConditions: string[];
  unmodeledPredicates?: string[];
  style: FilterSimulationStyle;
}

const VALID_EFFECT_COLORS = new Set([
  'Red',
  'Green',
  'Blue',
  'Brown',
  'White',
  'Yellow',
  'Cyan',
  'Grey',
  'Orange',
  'Pink',
  'Purple',
  'None',
]);

function extractQuotedTokens(rest: string): {
  exact: boolean;
  negated: boolean;
  tokens: string[];
} {
  let s = rest.trim();
  let exact = false;
  let negated = false;
  if (s.startsWith('!=')) {
    negated = true;
    exact = true;
    s = s.slice(2).trim();
  } else if (s.startsWith('==')) {
    exact = true;
    s = s.slice(2).trim();
  } else if (s.startsWith('=')) {
    s = s.slice(1).trim();
  }
  const tokens: string[] = [];
  const regex = /"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(s)) !== null) {
    const tok = (m[1] ?? m[2] ?? '').trim();
    if (tok) tokens.push(tok);
  }
  return { exact, negated, tokens };
}

function parseFilterBool(rest: string): boolean | undefined {
  const low = rest.trim().toLowerCase();
  if (low === 'true') return true;
  if (low === 'false') return false;
  return undefined;
}

function evaluateNumericExpr(expr: string | undefined, val: number | undefined): boolean {
  if (!expr) return true;
  if (val === undefined || !Number.isFinite(val)) return false;
  const m = /^(==|!=|>=|<=|>|<|=)?\s*(-?\d+(?:\.\d+)?)/.exec(expr.trim());
  if (!m) return true;
  const op = m[1] || '==';
  const target = Number(m[2]);
  if (!Number.isFinite(target)) return true;
  switch (op) {
    case '==':
    case '=':
      return val === target;
    case '!=':
      return val !== target;
    case '>=':
      return val >= target;
    case '<=':
      return val <= target;
    case '>':
      return val > target;
    case '<':
      return val < target;
    default:
      return true;
  }
}

const RARITY_ORDER: Record<string, number> = {
  normal: 0,
  magic: 1,
  rare: 2,
  unique: 3,
};

function evaluateRarityExpr(expr: string | undefined, itemRarity: string): boolean {
  if (!expr) return true;
  const m = /^(==|=|!=|>=|<=|>|<)?\s*(normal|magic|rare|unique)\b/i.exec(expr.trim());
  if (!m) return true;
  const op = m[1] || '==';
  const targetRank = RARITY_ORDER[m[2].toLowerCase()];
  // PoE2 treats Currency / Gem items as Normal rarity for Rarity comparisons
  const itemKey = itemRarity.toLowerCase();
  const itemRank =
    itemKey in RARITY_ORDER
      ? RARITY_ORDER[itemKey]
      : itemKey === 'currency' || itemKey === 'gem'
        ? 0
        : -1;
  if (itemRank < 0) return false;
  switch (op) {
    case '==':
    case '=':
      return itemRank === targetRank;
    case '!=':
      return itemRank !== targetRank;
    case '>=':
      return itemRank >= targetRank;
    case '<=':
      return itemRank <= targetRank;
    case '>':
      return itemRank > targetRank;
    case '<':
      return itemRank < targetRank;
    default:
      return true;
  }
}

function stripFilterComment(rawLine: string): {
  code: string;
  comment: string;
  unclosedQuote: boolean;
} {
  let inQuotes = false;
  for (let c = 0; c < rawLine.length; c++) {
    const ch = rawLine[c];
    if (ch === '"') inQuotes = !inQuotes;
    if (ch === '#' && !inQuotes) {
      return {
        code: rawLine.slice(0, c),
        comment: rawLine.slice(c + 1).trim(),
        unclosedQuote: false,
      };
    }
  }
  return { code: rawLine, comment: '', unclosedQuote: inQuotes };
}

function parseRgba(rest: string, line: number, diagnostics: FilterLintDiagnostic[]): RgbaColor | undefined {
  const nums = rest
    .trim()
    .split(/\s+/)
    .map((x) => Number(x));
  if (nums.length < 3 || nums.length > 4 || nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    diagnostics.push({
      line,
      severity: 'error',
      message: `Invalid RGBA color values: "${rest.trim()}" (expected 3-4 integers 0..255).`,
    });
    return undefined;
  }
  return { r: nums[0], g: nums[1], b: nums[2], a: nums[3] ?? 255 };
}

export function rgbaToCss(c?: RgbaColor, fallback = 'rgba(200, 162, 88, 1)'): string {
  if (!c) return fallback;
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${(c.a / 255).toFixed(2)})`;
}

export function parseLootFilter(
  rawText: string,
  availableSounds?: readonly string[]
): ParsedLootFilter {
  const lines = rawText.replace(/^\uFEFF/, '').split(/\r?\n/);
  const meta: ParsedLootFilter['meta'] = {};
  const sectionsSet = new Set<string>();
  const blocks: FilterRuleBlock[] = [];
  const diagnostics: FilterLintDiagnostic[] = [];
  const referencedSounds = new Set<string>();
  const normalizeSoundPath = (s: string) =>
    s.replace(/\\/g, '/').replace(/^\.\//, '').trim().toLowerCase();
  const soundLookup = availableSounds
    ? new Set(availableSounds.map(normalizeSoundPath))
    : null;

  let currentSection: string | undefined;
  let currentBlock: FilterRuleBlock | null = null;
  let showCount = 0;
  let hideCount = 0;
  let minimalCount = 0;

  const flushBlock = () => {
    if (!currentBlock) return;
    if (currentBlock.rawLines.length <= 1) {
      diagnostics.push({
        line: currentBlock.lineStart,
        severity: 'warning',
        message: `Empty ${currentBlock.action} block with no conditions or actions.`,
      });
    }
    blocks.push(currentBlock);
    currentBlock = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      continue;
    }

    if (trimmed.startsWith('#')) {
      const ver = /^#\s*VERSION:\s*(.+)$/i.exec(trimmed);
      if (ver && !meta.version) meta.version = ver[1].trim();
      const typ = /^#\s*TYPE:\s*(.+)$/i.exec(trimmed);
      if (typ && !meta.type) meta.type = typ[1].trim();
      const sty = /^#\s*STYLE:\s*(.+)$/i.exec(trimmed);
      if (sty && !meta.style) meta.style = sty[1].trim();
      const aut = /^#\s*AUTHOR:\s*(.+)$/i.exec(trimmed);
      if (aut && !meta.author) meta.author = aut[1].trim();

      const sec = /^#\s*\[\[([0-9]+)\]\]\s*(.+)$/.exec(trimmed) || /^#\s*Section:\s*(.+)$/i.exec(trimmed);
      if (sec) {
        const label = (sec[2] ?? sec[1] ?? '').trim();
        if (label) {
          currentSection = label;
          sectionsSet.add(label);
        }
      }
      continue;
    }

    // Strip inline comments outside quotes
    const {
      code: codePart,
      comment: inlineComment,
      unclosedQuote,
    } = stripFilterComment(rawLine);
    if (unclosedQuote) {
      diagnostics.push({
        line: lineNum,
        severity: 'error',
        message: 'Unclosed quotation mark in filter rule.',
      });
    }
    const clean = codePart.trim();
    if (!clean) continue;

    const actionMatch = /^(Show|Hide|Minimal)\b(.*)$/.exec(clean);
    if (actionMatch) {
      flushBlock();
      const action = actionMatch[1] as FilterAction;
      if (actionMatch[2].trim()) {
        diagnostics.push({
          line: lineNum,
          severity: 'warning',
          message: `Unexpected inline tokens after "${action}": "${actionMatch[2].trim().slice(0, 48)}".`,
        });
      }
      if (action === 'Show') showCount++;
      else if (action === 'Hide') hideCount++;
      else minimalCount++;

      currentBlock = {
        index: blocks.length,
        lineStart: lineNum,
        lineEnd: lineNum,
        action,
        section: currentSection,
        comment: inlineComment || undefined,
        classes: [],
        baseTypes: [],
        exactBaseType: false,
        rawLines: [rawLine],
      };
      continue;
    }

    if (!currentBlock) {
      diagnostics.push({
        line: lineNum,
        severity: 'warning',
        message: `Directive outside Show/Hide/Minimal block: "${clean.slice(0, 60)}"`,
      });
      continue;
    }

    currentBlock.lineEnd = lineNum;
    currentBlock.rawLines.push(rawLine);

    const firstSpace = clean.search(/\s/);
    const keyword = firstSpace === -1 ? clean : clean.slice(0, firstSpace);
    const rest = firstSpace === -1 ? '' : clean.slice(firstSpace + 1).trim();

    switch (keyword) {
      case 'Class': {
        const parsed = extractQuotedTokens(rest);
        currentBlock.exactClass = parsed.exact;
        currentBlock.negatedClass = parsed.negated;
        currentBlock.classes.push(...parsed.tokens);
        break;
      }
      case 'BaseType': {
        const parsed = extractQuotedTokens(rest);
        currentBlock.exactBaseType = parsed.exact;
        currentBlock.negatedBaseType = parsed.negated;
        currentBlock.baseTypes.push(...parsed.tokens);
        break;
      }
      case 'Rarity':
        if (rest) {
          (currentBlock.rarities ??= []).push(rest);
          currentBlock.rarity = currentBlock.rarities.join(' & ');
        }
        break;
      case 'AreaLevel':
        if (rest) {
          (currentBlock.areaLevels ??= []).push(rest);
          currentBlock.areaLevel = currentBlock.areaLevels.join(' & ');
        }
        break;
      case 'ItemLevel':
        if (rest) {
          (currentBlock.itemLevels ??= []).push(rest);
          currentBlock.itemLevel = currentBlock.itemLevels.join(' & ');
        }
        break;
      case 'GemLevel':
        if (rest) {
          (currentBlock.gemLevels ??= []).push(rest);
          currentBlock.gemLevel = currentBlock.gemLevels.join(' & ');
        }
        break;
      case 'WaystoneTier':
        if (rest) {
          (currentBlock.waystoneTiers ??= []).push(rest);
          currentBlock.waystoneTier = currentBlock.waystoneTiers.join(' & ');
        }
        break;
      case 'StackSize':
        if (rest) {
          (currentBlock.stackSizes ??= []).push(rest);
          currentBlock.stackSize = currentBlock.stackSizes.join(' & ');
        }
        break;
      case 'Corrupted':
        currentBlock.corrupted = parseFilterBool(rest);
        break;
      case 'Identified':
        currentBlock.identified = parseFilterBool(rest);
        break;
      case 'Mirrored':
        currentBlock.mirrored = parseFilterBool(rest);
        break;
      case 'SetFontSize': {
        const sz = Number(rest);
        if (!Number.isFinite(sz) || sz < 1 || sz > 45) {
          diagnostics.push({
            line: lineNum,
            severity: 'warning',
            message: `Font size "${rest}" is outside PoE2's 1..45 range.`,
          });
        } else {
          currentBlock.fontSize = sz;
        }
        break;
      }
      case 'SetTextColor':
        currentBlock.textColor = parseRgba(rest, lineNum, diagnostics);
        break;
      case 'SetBorderColor':
        currentBlock.borderColor = parseRgba(rest, lineNum, diagnostics);
        break;
      case 'SetBackgroundColor':
        currentBlock.backgroundColor = parseRgba(rest, lineNum, diagnostics);
        break;
      case 'PlayAlertSound':
      case 'PlayAlertSoundPositional':
        currentBlock.alertSound = rest;
        break;
      case 'CustomAlertSound':
      case 'CustomAlertSoundOptional': {
        const { tokens } = extractQuotedTokens(rest);
        const file = tokens[0];
        if (file) {
          currentBlock.customSound = file;
          if (file.toLowerCase() !== 'none') {
            referencedSounds.add(file);
            if (
              keyword === 'CustomAlertSound' &&
              soundLookup &&
              !soundLookup.has(normalizeSoundPath(file))
            ) {
              diagnostics.push({
                line: lineNum,
                severity: 'warning',
                message: `Custom sound "${file}" not found in Documents/My Games/Path of Exile 2/.`,
              });
            }
          }
        }
        break;
      }
      case 'PlayEffect': {
        currentBlock.playEffect = rest;
        const parts = rest.split(/\s+/).filter(Boolean);
        const color = parts[0];
        if (color && !VALID_EFFECT_COLORS.has(color)) {
          diagnostics.push({
            line: lineNum,
            severity: 'error',
            message: `Invalid PlayEffect beam color "${color}".`,
          });
        }
        if (parts.length > 1 && parts[1] !== 'Temp') {
          diagnostics.push({
            line: lineNum,
            severity: 'warning',
            message: `Unexpected PlayEffect modifier "${parts[1]}" (only "Temp" is supported in PoE2).`,
          });
        }
        break;
      }
      case 'MinimapIcon':
        currentBlock.minimapIcon = rest;
        break;
      case 'DisableDropSound':
        currentBlock.disableDropSound = true;
        break;
      case 'Continue':
        currentBlock.continueProcessing = true;
        break;
      default:
        if (!STYLE_AND_CONTROL_KEYWORDS.has(keyword)) {
          (currentBlock.unmodeledConditions ??= []).push(rest ? `${keyword} ${rest}` : keyword);
        }
        break;
    }
  }

  flushBlock();

  return {
    meta,
    sections: Array.from(sectionsSet),
    blocks,
    showCount,
    hideCount,
    minimalCount,
    referencedSounds: Array.from(referencedSounds),
    diagnostics,
  };
}

function isActiveFilterEffect(val: string | undefined, kind: 'sound' | 'beam' | 'icon'): boolean {
  if (!val) return false;
  const first = val.trim().split(/\s+/)[0]?.replace(/^["']|["']$/g, '').toLowerCase() ?? '';
  if (!first || first === 'none') return false;
  if (kind === 'icon' && first === '-1') return false;
  return true;
}

export const ALVA_OVERRIDE_BEGIN_MARKER = '# BEGIN PoE2 Nexus — Live Alva Economy Override';
export const ALVA_OVERRIDE_END_MARKER = '# END PoE2 Nexus — Live Alva Economy Override';

const STYLE_AND_CONTROL_KEYWORDS = new Set([
  'Show',
  'Hide',
  'Minimal',
  'SetFontSize',
  'SetTextColor',
  'SetBorderColor',
  'SetBackgroundColor',
  'PlayAlertSound',
  'PlayAlertSoundPositional',
  'CustomAlertSound',
  'CustomAlertSoundOptional',
  'PlayEffect',
  'MinimapIcon',
  'DisableDropSound',
  'EnableDropSound',
  'DisableDropSoundIfAlertSound',
  'Continue',
]);

function getPredicateExprs(list: readonly string[] | undefined, single: string | undefined): readonly string[] {
  if (list && list.length > 0) return list;
  return single ? [single] : [];
}

function blockAllowsSingleEndgameDrop(b: FilterRuleBlock): boolean {
  // Skip rules restricted to large stacks (e.g. StackSize >= 10) or low campaign zones (AreaLevel < 65)
  for (const expr of getPredicateExprs(b.stackSizes, b.stackSize)) {
    const ss = /^(>=|>|=|==)?\s*(\d+)/.exec(expr.trim());
    if (ss) {
      const op = ss[1] || '==';
      const n = Number(ss[2]);
      if ((op === '>' && n >= 1) || ((op === '>=' || op === '=' || op === '==') && n > 1)) {
        return false;
      }
    }
  }
  for (const expr of getPredicateExprs(b.areaLevels, b.areaLevel)) {
    const al = /^(<=|<|==|=)?\s*(\d+)/.exec(expr.trim());
    if (al) {
      const op = al[1] || '==';
      const n = Number(al[2]);
      if ((op === '<' && n <= 65) || ((op === '<=' || op === '=' || op === '==') && n < 65)) {
        return false;
      }
    }
  }
  return true;
}

function blockAllowsAlvaRarity(b: Pick<FilterRuleBlock, 'rarity' | 'rarities'>): boolean {
  for (const expr of getPredicateExprs(b.rarities, b.rarity)) {
    const m = /^(==|=|!=|>=|<=|>|<)?\s*(normal|magic|rare|unique)\b/i.exec(expr.trim());
    if (!m) continue;
    const op = m[1] || '==';
    const r = m[2].toLowerCase();
    // Currency Exchange items drop as Normal/Currency rarity (never Magic/Rare/Unique)
    if (op === '==' || op === '=' || op === '>=') {
      if (r !== 'normal') return false;
    } else if (op === '!=') {
      if (r === 'normal') return false;
    } else if (op === '>') {
      return false;
    } else if (op === '<') {
      if (r === 'normal') return false;
    }
  }
  return true;
}

const STACKABLE_CURRENCY_ALVA_CATEGORIES = new Set([
  'currency',
  'essences',
  'delirium',
  'breach',
  'expedition',
  'ritual',
  'omens',
  'vaal',
  'abyss',
  'forgemarks',
  'verisium',
  'other',
]);

function parseLeveledAlvaItemName(name: string): { baseName: string; level?: number } {
  const m = /^(.+?)\s*\(Level\s+(\d+)\)$/i.exec(name.trim());
  if (!m) return { baseName: name.trim() };
  const lvl = Number(m[2]);
  return {
    baseName: m[1].trim(),
    level: Number.isFinite(lvl) && lvl >= 1 ? lvl : undefined,
  };
}

function isDisallowedFilterBaseName(name: string): boolean {
  return /\[DNT\]|\(not visible to players\)/i.test(name);
}

function isSocketableAlvaItem(itemId: string | undefined, catLow: string, nameLow: string): boolean {
  if (catLow === 'fragments' || (itemId && itemId.startsWith('Metadata/Items/Currency/Atlas/'))) {
    return false;
  }
  if (itemId && itemId.startsWith('Metadata/Items/SoulCores/')) return true;
  if (catLow === 'runes' || catLow === 'soulcores' || catLow === 'soul cores') return true;
  if (/\bsoul core\b|\brune\b|\bidol\b/.test(nameLow)) return true;
  return false;
}

function classMatchesAlvaCategory(
  clLow: string,
  catLow: string,
  itemId?: string,
  itemName?: string
): boolean {
  const nameLow = (itemName || '').toLowerCase();
  const isSocketable = isSocketableAlvaItem(itemId, catLow, nameLow);
  const isRune = Boolean(
    (itemId && itemId.startsWith('Metadata/Items/SoulCores/') && itemId.includes('Rune')) ||
      catLow === 'runes' ||
      /\brune\b/.test(nameLow)
  );
  const isIdol = Boolean(
    (itemId && itemId.startsWith('Metadata/Items/SoulCores/Idol')) || /\bidol\b/.test(nameLow)
  );
  const isSoulCore = isSocketable && !isRune && !isIdol;

  if (clLow.includes('socketable') || clLow.includes('augment')) {
    return isSocketable;
  }
  if (clLow.includes('soul core')) return isSoulCore;
  if (clLow.includes('rune')) return isRune;
  if (clLow.includes('idol')) return isIdol;

  // Socketables (Soul Cores / Runes / Idols) are NOT Stackable Currency even when catalog category is 'Vaal'/'Ritual'
  if (clLow.includes('currency') && !isSocketable && STACKABLE_CURRENCY_ALVA_CATEGORIES.has(catLow)) {
    return true;
  }
  if (clLow.includes('omen') && !isSocketable && (catLow === 'ritual' || catLow === 'omens')) {
    return true;
  }
  if (clLow.includes('essence') && catLow === 'essences') return true;
  if (clLow.includes('delirium') || clLow.includes('emotion') || clLow.includes('distilled')) {
    if (catLow === 'delirium') return true;
  }
  if (clLow.includes('breach') || clLow.includes('catalyst')) {
    if (catLow === 'breach' || (clLow.includes('breachstone') && catLow === 'fragments')) return true;
  }
  if (clLow.includes('expedition') || clLow.includes('artifact')) {
    if (catLow === 'expedition' && !isSocketable) return true;
  }
  if (clLow.includes('ultimatum') || clLow.includes('inscribed')) {
    if (catLow === 'ultimatum') return true;
  }
  if (
    clLow.includes('fragment') ||
    clLow.includes('splinter') ||
    clLow.includes('tablet') ||
    clLow.includes('pinnacle') ||
    clLow.includes('trial coin') ||
    clLow.includes('breachstone')
  ) {
    if (catLow === 'fragments') return true;
  }
  if (clLow.includes('gem') && catLow === 'uncutgems') return true;
  if (clLow.includes('abyss') && catLow === 'abyss' && !isSocketable) return true;
  if (clLow.includes('forgemark') && catLow === 'forgemarks') return true;
  if (clLow.includes('vaal') && catLow === 'vaal' && !isSocketable) return true;
  if (clLow.includes('verisium') && catLow === 'verisium') return true;
  return false;
}

function isCatchAllBlock(b: FilterRuleBlock): boolean {
  if (
    b.baseTypes.length > 0 ||
    b.classes.length > 0 ||
    b.rarity ||
    b.itemLevel ||
    b.gemLevel ||
    b.waystoneTier ||
    b.areaLevel ||
    b.stackSize ||
    b.corrupted !== undefined ||
    b.identified !== undefined ||
    b.mirrored !== undefined
  ) {
    return false;
  }
  for (const raw of b.rawLines) {
    const clean = stripFilterComment(raw).code.trim();
    if (!clean) continue;
    const firstSpace = clean.search(/\s/);
    const keyword = firstSpace === -1 ? clean : clean.slice(0, firstSpace);
    if (!STYLE_AND_CONTROL_KEYWORDS.has(keyword)) {
      return false;
    }
  }
  return true;
}

/**
 * Audit top valuable Alva Economy items against a parsed `.filter` file.
 * Evaluates Continue style inheritance, `!=` negation, ItemLevel/GemLevel on leveled items,
 * Corrupted/Identified/Mirrored/WaystoneTier gates, and authoritative SoulCore/Socketable matching.
 */
export function analyzeFilterAgainstAlva(
  parsed: ParsedLootFilter,
  items: readonly AlvaItemPrice[],
  minPriceDivine = 0.05,
  limit = 45
): AlvaFilterAuditRow[] {
  const candidates = items
    .filter(
      (i) =>
        (i.priceInDivine ?? 0) >= minPriceDivine &&
        i.volume24hDivine >= 5 &&
        !isDisallowedFilterBaseName(i.name)
    )
    .sort((a, b) => (b.priceInDivine ?? 0) - (a.priceInDivine ?? 0))
    .slice(0, limit);

  // Pre-filter and pre-lowercase eligible blocks ONCE instead of repeating inside the items × blocks loop
  const preparedBlocks = parsed.blocks
    .filter(
      (b) =>
        blockAllowsSingleEndgameDrop(b) &&
        blockAllowsAlvaRarity(b) &&
        getPredicateExprs(b.waystoneTiers, b.waystoneTier).length === 0 &&
        b.corrupted !== true &&
        b.mirrored !== true &&
        b.identified !== false
    )
    .map((b) => ({
      block: b,
      isCatchAll: b.baseTypes.length === 0 && b.classes.length === 0 ? isCatchAllBlock(b) : false,
      baseTypesLower: b.baseTypes.map((bt) => bt.toLowerCase()),
      classesLower: b.classes.map((cl) => cl.toLowerCase()),
    }));

  return candidates.map((item) => {
    const { baseName, level: itemLevelVal } = parseLeveledAlvaItemName(item.name);
    const nameLower = baseName.toLowerCase();
    const catLow = item.category.toLowerCase();
    let matched: FilterRuleBlock | undefined;
    let effectiveSound = false;
    let effectiveCustomSound = false;
    let effectiveBeam = false;
    let effectiveIcon = false;

    for (const pb of preparedBlocks) {
      const b = pb.block;
      // Evaluate ItemLevel / GemLevel constraints when present on the rule block (all stacked lines must pass)
      const gemExprs = getPredicateExprs(b.gemLevels, b.gemLevel);
      if (gemExprs.length > 0 && !gemExprs.every((e) => evaluateNumericExpr(e, itemLevelVal))) {
        continue;
      }
      const ilvlExprs = getPredicateExprs(b.itemLevels, b.itemLevel);
      if (ilvlExprs.length > 0) {
        if (itemLevelVal !== undefined) {
          if (!ilvlExprs.every((e) => evaluateNumericExpr(e, itemLevelVal))) continue;
        } else {
          // Non-leveled currency/fragments don't match equipment ItemLevel rules unless explicitly naming this BaseType
          if (pb.baseTypesLower.length === 0) continue;
        }
      }

      let hit = false;
      if (pb.baseTypesLower.length === 0 && pb.classesLower.length === 0) {
        hit = pb.isCatchAll;
      } else {
        const baseMatchRaw =
          pb.baseTypesLower.length === 0
            ? true
            : pb.baseTypesLower.some((btLower) =>
                b.exactBaseType ? btLower === nameLower : nameLower.includes(btLower)
              );
        const baseTypeOk =
          pb.baseTypesLower.length === 0
            ? true
            : b.negatedBaseType
              ? !baseMatchRaw
              : baseMatchRaw;

        const classMatchRaw =
          pb.classesLower.length === 0
            ? true
            : pb.classesLower.some((clLow) =>
                classMatchesAlvaCategory(clLow, catLow, item.itemId, baseName)
              );
        const classOk =
          pb.classesLower.length === 0
            ? true
            : b.negatedClass
              ? !classMatchRaw
              : classMatchRaw;

        hit = baseTypeOk && classOk;
      }
      if (hit) {
        matched = b;
        if (b.alertSound !== undefined) effectiveSound = isActiveFilterEffect(b.alertSound, 'sound');
        if (b.customSound !== undefined) {
          effectiveCustomSound = isActiveFilterEffect(b.customSound, 'sound');
        }
        if (b.playEffect !== undefined) effectiveBeam = isActiveFilterEffect(b.playEffect, 'beam');
        if (b.minimapIcon !== undefined) effectiveIcon = isActiveFilterEffect(b.minimapIcon, 'icon');
        if (!b.continueProcessing) break;
      }
    }

    if (!matched) {
      return {
        itemId: item.itemId,
        name: item.name,
        category: item.category,
        priceInDivine: item.priceInDivine ?? 0,
        volume24hDivine: item.volume24hDivine,
        status: 'unmatched',
        hasSoundOrBeam: false,
      };
    }

    const hasSoundOrBeam = effectiveSound || effectiveCustomSound || effectiveBeam || effectiveIcon;

    return {
      itemId: item.itemId,
      name: item.name,
      category: item.category,
      priceInDivine: item.priceInDivine ?? 0,
      volume24hDivine: item.volume24hDivine,
      status:
        matched.action === 'Hide'
          ? 'hidden'
          : hasSoundOrBeam
            ? 'highlighted'
            : 'shown',
      matchedBlockLine: matched.lineStart,
      matchedAction: matched.action,
      hasSoundOrBeam,
    };
  });
}

/** Generate a clean, PoE2-valid `.filter` override block for high-value Alva items.
 *  Splits `(Level N)` items (Uncut Gems / Flux) into valid `ItemLevel == N` + `BaseType ==` blocks
 *  and excludes `[DNT]` internal entries so PoE2 never rejects the filter on load. */
export function generateAlvaOverrideSnippet(
  items: readonly AlvaFilterAuditRow[],
  league: string
): string {
  const safeLeague =
    league.replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').trim() || 'Standard';

  const sanitizeName = (name: string): string =>
    name.replace(/["\r\n\u0000-\u001f\u007f]+/g, '').trim();

  const partitionTier = (
    rows: readonly AlvaFilterAuditRow[]
  ): { plain: string[]; byLevel: Map<number, string[]> } => {
    const seenPlain = new Set<string>();
    const plain: string[] = [];
    const seenByLevel = new Map<number, Set<string>>();
    const byLevel = new Map<number, string[]>();

    for (const row of rows) {
      if (isDisallowedFilterBaseName(row.name)) continue;
      const { baseName, level } = parseLeveledAlvaItemName(row.name);
      const clean = sanitizeName(baseName);
      if (!clean || isDisallowedFilterBaseName(clean)) continue;
      const key = clean.toLowerCase();

      if (level !== undefined) {
        let lvlSeen = seenByLevel.get(level);
        if (!lvlSeen) {
          lvlSeen = new Set<string>();
          seenByLevel.set(level, lvlSeen);
        }
        if (lvlSeen.has(key)) continue;
        lvlSeen.add(key);
        let list = byLevel.get(level);
        if (!list) {
          list = [];
          byLevel.set(level, list);
        }
        list.push(`"${clean}"`);
      } else {
        if (seenPlain.has(key)) continue;
        seenPlain.add(key);
        plain.push(`"${clean}"`);
      }
    }
    return { plain, byLevel };
  };

  const tierS = partitionTier(items.filter((i) => i.priceInDivine >= 1));
  const tierA = partitionTier(
    items.filter((i) => i.priceInDivine >= 0.1 && i.priceInDivine < 1)
  );

  if (
    tierS.plain.length === 0 &&
    tierS.byLevel.size === 0 &&
    tierA.plain.length === 0 &&
    tierA.byLevel.size === 0
  ) {
    return '';
  }

  const lines: string[] = [
    ALVA_OVERRIDE_BEGIN_MARKER,
    `# =====================================================================`,
    `# PoE2 Nexus — Live Alva Economy Override (${safeLeague})`,
    `# Generated: ${new Date().toISOString()}`,
    `# =====================================================================`,
    ``,
  ];

  const pushTierSBlock = (label: string, quoted: string[], itemLevel?: number) => {
    lines.push(`Show # PoE2 Nexus Tier S (${label})`);
    if (itemLevel !== undefined) lines.push(`\tItemLevel == ${itemLevel}`);
    lines.push(
      `\tBaseType == ${quoted.join(' ')}`,
      `\tSetFontSize 45`,
      `\tSetTextColor 255 0 0 255`,
      `\tSetBorderColor 255 0 0 255`,
      `\tSetBackgroundColor 255 255 255 255`,
      `\tPlayAlertSound 6 300`,
      `\tPlayEffect Red`,
      `\tMinimapIcon 0 Red Star`,
      ``
    );
  };

  const pushTierABlock = (label: string, quoted: string[], itemLevel?: number) => {
    lines.push(`Show # PoE2 Nexus Tier A (${label})`);
    if (itemLevel !== undefined) lines.push(`\tItemLevel == ${itemLevel}`);
    lines.push(
      `\tBaseType == ${quoted.join(' ')}`,
      `\tSetFontSize 42`,
      `\tSetTextColor 240 200 100 255`,
      `\tSetBorderColor 240 200 100 255`,
      `\tSetBackgroundColor 28 20 12 245`,
      `\tPlayAlertSound 1 280`,
      `\tPlayEffect Yellow`,
      `\tMinimapIcon 1 Yellow Diamond`,
      ``
    );
  };

  if (tierS.plain.length > 0) {
    pushTierSBlock('>= 1 Div', tierS.plain);
  }
  for (const [lvl, quoted] of Array.from(tierS.byLevel.entries()).sort((a, b) => b[0] - a[0])) {
    pushTierSBlock(`>= 1 Div, Lv ${lvl}`, quoted, lvl);
  }

  if (tierA.plain.length > 0) {
    pushTierABlock('0.1 - 1 Div', tierA.plain);
  }
  for (const [lvl, quoted] of Array.from(tierA.byLevel.entries()).sort((a, b) => b[0] - a[0])) {
    pushTierABlock(`0.1 - 1 Div, Lv ${lvl}`, quoted, lvl);
  }

  lines.push(ALVA_OVERRIDE_END_MARKER);

  return lines.join('\n');
}

/**
 * Replace any previously injected PoE2 Nexus Alva Economy Override block (marked or legacy v1.2.1)
 * instead of stacking duplicate override blocks on repeated clicks.
 */
export function replaceAlvaOverrideBlock(rawText: string, overrideSnippet: string): string {
  // Linear marker-based stripping avoids quadratic [\s\S]*? backtracking on unclosed blocks
  let cleaned = rawText;
  const beginMarker = '# BEGIN PoE2 Nexus — Live Alva Economy Override';
  const endMarker = '# END PoE2 Nexus — Live Alva Economy Override';
  let safety = 0;
  while (safety < 16) {
    safety += 1;
    const bIdx = cleaned.indexOf(beginMarker);
    if (bIdx === -1) break;
    const eIdx = cleaned.indexOf(endMarker, bIdx);
    if (eIdx === -1) break;
    const lineEnd = cleaned.indexOf('\n', eIdx);
    const cutEnd = lineEnd === -1 ? cleaned.length : lineEnd + 1;
    cleaned = cleaned.slice(0, bIdx) + cleaned.slice(cutEnd);
  }

  // Linearly strip legacy v1.2.1 unmarked override blocks without backtracking regexes
  const lines = cleaned.split(/\r?\n/);
  const kept: string[] = [];
  let inLegacy = false;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (
      !inLegacy &&
      /^# =+$/.test(line) &&
      i + 1 < lines.length &&
      lines[i + 1].startsWith('# PoE2 Nexus — Live Alva Economy Override')
    ) {
      inLegacy = true;
      i += 2;
      continue;
    }
    if (inLegacy) {
      const isBoundary =
        (/^(?:Show|Hide|Minimal)\b/.test(line) && !/^[A-Za-z]+[ \t]+#[ \t]*PoE2 Nexus Tier\b/.test(line)) ||
        /^# (?:VERSION|TYPE|---|\[\[)/.test(line);
      if (isBoundary) {
        inLegacy = false;
        kept.push(line);
      }
      i += 1;
      continue;
    }
    kept.push(line);
    i += 1;
  }
  cleaned = kept.join('\n').replace(/\n{3,}/g, '\n\n');

  const snippet = overrideSnippet.trim();
  const rest = cleaned.trimStart();
  if (!snippet) return rest;
  return rest ? `${snippet}\n\n${rest}` : snippet;
}

// ============================================================
// Closed Loop: Active PoB2 Build Weak Slots -> Loot Filter Bases
// ============================================================

export const POB2_BUILD_OVERRIDE_BEGIN_MARKER = '# BEGIN PoE2 Nexus — Active PoB2 Build Bases';
export const POB2_BUILD_OVERRIDE_END_MARKER = '# END PoE2 Nexus — Active PoB2 Build Bases';

export interface BuildFilterBaseRecommendation {
  slot: string;
  baseType: string;
  currentScorePct: number;
  minItemLevel: number;
}

/**
 * Generates a PoE2 `.filter` highlight block targeting high-iLvl crafting bases
 * matching the weakest non-unique slots of the player's active PoB2 build.
 */
export function generateBuildGearFilterSnippet(
  buildName: string,
  characterLevel: number,
  weakSlots: readonly { slot: string; baseType: string; scorePct: number; rarity?: string; skipReason?: string }[]
): { snippet: string; recommendations: BuildFilterBaseRecommendation[] } {
  const safeName =
    buildName.replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 64) || 'Active PoB2 Build';
  const safeLvl = Number.isFinite(characterLevel)
    ? Math.max(1, Math.min(100, Math.round(characterLevel)))
    : 80;
  const minIlvl =
    safeLvl >= 65 ? Math.max(60, Math.min(82, safeLvl - 2)) : Math.max(1, safeLvl - 4);

  const sortedSlots = [...weakSlots].sort((a, b) => a.scorePct - b.scorePct);
  const seenBases = new Set<string>();
  const recommendations: BuildFilterBaseRecommendation[] = [];

  for (const s of sortedSlots) {
    if (s.skipReason) continue;
    if ((s.rarity || '').toLowerCase() === 'unique') continue;
    if (s.scorePct >= 80) continue;
    const cleanBase = s.baseType
      .replace(/["\r\n\u0000-\u001f\u007f]+/g, '')
      .replace(/^Superior\s+/i, '')
      .replace(/\s+de qualit[ée] sup[ée]rieure$/i, '')
      .replace(/^Hochwertige[rs]?\s+/i, '')
      .trim();
    if (!cleanBase || cleanBase.length < 3) continue;
    const key = cleanBase.toLowerCase();
    if (seenBases.has(key)) continue;
    seenBases.add(key);
    recommendations.push({
      slot: s.slot,
      baseType: cleanBase,
      currentScorePct: s.scorePct,
      minItemLevel: minIlvl,
    });
    if (recommendations.length >= 8) break;
  }

  if (recommendations.length === 0) {
    return { snippet: '', recommendations: [] };
  }

  const quotedBases = recommendations.map((r) => `"${r.baseType}"`).join(' ');
  const lines = [
    POB2_BUILD_OVERRIDE_BEGIN_MARKER,
    `# =====================================================================`,
    `# PoE2 Nexus — PoB2 Build Upgrade Bases (${safeName} · Lv ${safeLvl})`,
    `# Slots: ${recommendations.map((r) => `${r.slot} (${r.currentScorePct}%)`).join(', ')}`,
    `# Generated: ${new Date().toISOString()}`,
    `# =====================================================================`,
    ``,
    `Show # PoE2 Nexus PoB2 Upgrade Bases (Rare iLvl ${minIlvl}+)`,
    `\tRarity Rare`,
    `\tItemLevel >= ${minIlvl}`,
    `\tBaseType == ${quotedBases}`,
    `\tSetFontSize 40`,
    `\tSetTextColor 155 215 245 255`,
    `\tSetBorderColor 201 156 94 255`,
    `\tSetBackgroundColor 20 26 32 245`,
    `\tPlayAlertSound 2 220`,
    `\tPlayEffect Cyan`,
    `\tMinimapIcon 1 Cyan Pentagon`,
    ``,
    `Show # PoE2 Nexus PoB2 Craft Bases (Normal/Magic iLvl ${Math.min(82, minIlvl + 2)}+)`,
    `\tRarity <= Magic`,
    `\tItemLevel >= ${Math.min(82, minIlvl + 2)}`,
    `\tBaseType == ${quotedBases}`,
    `\tSetFontSize 36`,
    `\tSetTextColor 238 212 159 255`,
    `\tSetBorderColor 107 155 195 235`,
    `\tSetBackgroundColor 22 22 20 235`,
    `\tMinimapIcon 2 Cyan Circle`,
    ``,
    POB2_BUILD_OVERRIDE_END_MARKER,
  ];

  return { snippet: lines.join('\n'), recommendations };
}

/**
 * Linearly replaces any previously injected PoE2 Nexus PoB2 Build Bases block (O(n), zero catastrophic regex).
 */
export function replaceBuildGearOverrideBlock(rawText: string, buildSnippet: string): string {
  let cleaned = rawText;
  let safety = 0;
  while (safety < 16) {
    safety += 1;
    const bIdx = cleaned.indexOf(POB2_BUILD_OVERRIDE_BEGIN_MARKER);
    if (bIdx === -1) break;
    const eIdx = cleaned.indexOf(POB2_BUILD_OVERRIDE_END_MARKER, bIdx);
    if (eIdx === -1) break;
    const lineEnd = cleaned.indexOf('\n', eIdx);
    const cutEnd = lineEnd === -1 ? cleaned.length : lineEnd + 1;
    cleaned = cleaned.slice(0, bIdx) + cleaned.slice(cutEnd);
  }
  const snippet = buildSnippet.trim();
  const rest = cleaned.replace(/\n{3,}/g, '\n\n').trimStart();
  if (!snippet) return rest;
  return rest ? `${snippet}\n\n${rest}` : snippet;
}

// ============================================================
// Live Loot Filter Drop Rule Simulator (Clipboard Item -> Rule)
// ============================================================

/**
 * Simulates a parsed PoE2 `.filter` against any copied clipboard item (`ParsedClipboardItem`),
 * returning the matching rule, inherited Continue styles (colors, font size, beam, icon, sound),
 * matched conditions, unmodeled predicates (if any), and tier hint.
 */
export function simulateFilterForItem(
  filter: ParsedLootFilter,
  item: ParsedClipboardItem
): FilterSimulationResult {
  const itemClasses = new Set<string>();
  if (item.itemClass) itemClasses.add(item.itemClass.toLowerCase());
  const mappedEnClass = trade2CategoryToEnItemClass(item.tradeCategory, 'filter');
  if (mappedEnClass) {
    itemClasses.add(mappedEnClass.toLowerCase());
    if (item.tradeCategory?.includes('shield')) itemClasses.add('shields');
    if (
      item.tradeCategory === 'currency.rune' ||
      item.tradeCategory === 'currency.soulcore' ||
      item.tradeCategory === 'currency.idol'
    ) {
      itemClasses.add('socketable');
    }
  }
  const baseLower = (item.baseType || item.name || '')
    .replace(/^Superior\s+/i, '')
    .replace(/\s*\(Level\s+\d+\)$/i, '')
    .trim()
    .toLowerCase();
  const stackCurrent = item.stackSize?.current ?? 1;
  const effectiveIlvl = item.itemLevel ?? item.gemLevel;

  let matchedBlock: FilterRuleBlock | null = null;
  const matchedConditions: string[] = [];
  const unmodeledPredicates: string[] = [];
  const style: FilterSimulationStyle = {};

  for (const b of filter.blocks) {
    const conds: string[] = [];

    if (b.classes.length > 0) {
      const hitClass = b.classes.some((cl) => {
        const clLow = cl.toLowerCase();
        for (const ic of itemClasses) {
          if (b.exactClass ? ic === clLow : ic.includes(clLow)) return true;
        }
        return false;
      });
      const classOk = b.negatedClass ? !hitClass : hitClass;
      if (!classOk) continue;
      conds.push(`Class ${b.negatedClass ? '!=' : b.exactClass ? '==' : '='} ${b.classes.slice(0, 3).map((c) => `"${c}"`).join(' ')}`);
    }

    if (b.baseTypes.length > 0) {
      const hitBase = b.baseTypes.some((bt) => {
        const btLow = bt.toLowerCase();
        return b.exactBaseType ? baseLower === btLow : baseLower.includes(btLow);
      });
      const baseOk = b.negatedBaseType ? !hitBase : hitBase;
      if (!baseOk) continue;
      conds.push(`BaseType ${b.negatedBaseType ? '!=' : b.exactBaseType ? '==' : '='} ${b.baseTypes.slice(0, 3).map((t) => `"${t}"`).join(' ')}`);
    }

    const rarityExprs = getPredicateExprs(b.rarities, b.rarity);
    if (rarityExprs.length > 0) {
      if (!rarityExprs.every((e) => evaluateRarityExpr(e, item.rarity))) continue;
      for (const e of rarityExprs) conds.push(`Rarity ${e}`);
    }

    const ilvlExprs = getPredicateExprs(b.itemLevels, b.itemLevel);
    if (ilvlExprs.length > 0) {
      if (!ilvlExprs.every((e) => evaluateNumericExpr(e, effectiveIlvl))) continue;
      for (const e of ilvlExprs) conds.push(`ItemLevel ${e}`);
    }

    const gemExprs = getPredicateExprs(b.gemLevels, b.gemLevel);
    if (gemExprs.length > 0) {
      if (!gemExprs.every((e) => evaluateNumericExpr(e, item.gemLevel))) continue;
      for (const e of gemExprs) conds.push(`GemLevel ${e}`);
    }

    const wsExprs = getPredicateExprs(b.waystoneTiers, b.waystoneTier);
    if (wsExprs.length > 0) {
      if (!wsExprs.every((e) => evaluateNumericExpr(e, item.waystoneTier))) continue;
      for (const e of wsExprs) conds.push(`WaystoneTier ${e}`);
    }

    const areaExprs = getPredicateExprs(b.areaLevels, b.areaLevel);
    if (areaExprs.length > 0) {
      if (!areaExprs.every((e) => evaluateNumericExpr(e, item.areaLevel ?? effectiveIlvl))) continue;
      for (const e of areaExprs) conds.push(`AreaLevel ${e}`);
    }

    const stackExprs = getPredicateExprs(b.stackSizes, b.stackSize);
    if (stackExprs.length > 0) {
      if (!stackExprs.every((e) => evaluateNumericExpr(e, stackCurrent))) continue;
      for (const e of stackExprs) conds.push(`StackSize ${e}`);
    }

    if (b.corrupted !== undefined) {
      if (b.corrupted !== item.corrupted) continue;
      conds.push(`Corrupted ${b.corrupted ? 'True' : 'False'}`);
    }

    if (b.identified !== undefined) {
      if (b.identified !== !item.unidentified) continue;
      conds.push(`Identified ${b.identified ? 'True' : 'False'}`);
    }

    if (b.mirrored !== undefined) {
      if (b.mirrored !== item.mirrored) continue;
      conds.push(`Mirrored ${b.mirrored ? 'True' : 'False'}`);
    }

    // Ignore blocks with unknown/unmodeled filter predicates (e.g. HasExplicitMod) unless they had explicit conditions matched above
    if (conds.length === 0 && !isCatchAllBlock(b)) continue;

    matchedBlock = b;
    matchedConditions.length = 0;
    matchedConditions.push(...(conds.length > 0 ? conds : ['Catch-all rule']));
    if (b.unmodeledConditions && b.unmodeledConditions.length > 0) {
      for (const u of b.unmodeledConditions) {
        if (!unmodeledPredicates.includes(u)) unmodeledPredicates.push(u);
      }
    }

    if (b.textColor) style.textColor = b.textColor;
    if (b.borderColor) style.borderColor = b.borderColor;
    if (b.backgroundColor) style.backgroundColor = b.backgroundColor;
    if (b.fontSize !== undefined) style.fontSize = b.fontSize;
    if (b.playEffect !== undefined) {
      style.beam = isActiveFilterEffect(b.playEffect, 'beam') ? b.playEffect : undefined;
    }
    if (b.minimapIcon !== undefined) {
      style.minimapIcon = isActiveFilterEffect(b.minimapIcon, 'icon') ? b.minimapIcon : undefined;
    }
    if (b.alertSound !== undefined) {
      style.alertSound = isActiveFilterEffect(b.alertSound, 'sound') ? b.alertSound : undefined;
    }
    if (b.customSound !== undefined) {
      style.customSound = isActiveFilterEffect(b.customSound, 'sound') ? b.customSound : undefined;
    }

    if (!b.continueProcessing) break;
  }

  if (!matchedBlock) {
    return {
      matched: false,
      action: 'Default',
      ruleIndex: null,
      matchedConditions: [],
      style: {},
    };
  }

  const tierHint =
    matchedBlock.comment ||
    matchedBlock.section ||
    (matchedBlock.action === 'Hide'
      ? 'Hidden'
      : (style.fontSize ?? 32) >= 44
        ? 'Tier S / Chase'
        : style.beam || style.alertSound || style.customSound
          ? 'Highlighted'
          : 'Shown');

  return {
    matched: true,
    action: matchedBlock.action,
    ruleIndex: matchedBlock.index,
    lineStart: matchedBlock.lineStart,
    lineEnd: matchedBlock.lineEnd,
    section: matchedBlock.section,
    comment: matchedBlock.comment,
    tierHint,
    matchedConditions,
    ...(unmodeledPredicates.length > 0 ? { unmodeledPredicates } : {}),
    style,
  };
}
