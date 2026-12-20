import type { AlvaItemPrice } from './types.js';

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
  baseTypes: string[];
  exactBaseType: boolean;
  rarity?: string;
  areaLevel?: string;
  itemLevel?: string;
  stackSize?: string;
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

function extractQuotedTokens(rest: string): { exact: boolean; tokens: string[] } {
  let s = rest.trim();
  let exact = false;
  if (s.startsWith('==')) {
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
  return { exact, tokens };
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
        currentBlock.classes.push(...parsed.tokens);
        break;
      }
      case 'BaseType': {
        const parsed = extractQuotedTokens(rest);
        currentBlock.exactBaseType = parsed.exact;
        currentBlock.baseTypes.push(...parsed.tokens);
        break;
      }
      case 'Rarity':
        currentBlock.rarity = rest;
        break;
      case 'AreaLevel':
        currentBlock.areaLevel = rest;
        break;
      case 'ItemLevel':
        currentBlock.itemLevel = rest;
        break;
      case 'StackSize':
        currentBlock.stackSize = rest;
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
        const color = rest.split(/\s+/)[0];
        if (color && !VALID_EFFECT_COLORS.has(color)) {
          diagnostics.push({
            line: lineNum,
            severity: 'error',
            message: `Invalid PlayEffect beam color "${color}".`,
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

function blockAllowsSingleEndgameDrop(b: FilterRuleBlock): boolean {
  // Skip rules restricted to large stacks (e.g. StackSize >= 10) or low campaign zones (AreaLevel < 65)
  if (b.stackSize) {
    const ss = /^(>=|>|=|==)?\s*(\d+)/.exec(b.stackSize.trim());
    if (ss) {
      const op = ss[1] || '==';
      const n = Number(ss[2]);
      if ((op === '>' && n >= 1) || ((op === '>=' || op === '=' || op === '==') && n > 1)) {
        return false;
      }
    }
  }
  if (b.areaLevel) {
    const al = /^(<=|<|==|=)?\s*(\d+)/.exec(b.areaLevel.trim());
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

function blockAllowsAlvaRarity(rarity?: string): boolean {
  if (!rarity) return true;
  const m = /^(==|=|!=|>=|<=|>|<)?\s*(normal|magic|rare|unique)\b/i.exec(rarity.trim());
  if (!m) return true;
  const op = m[1] || '==';
  const r = m[2].toLowerCase();
  // Currency Exchange items drop as Normal/Currency rarity (never Magic/Rare/Unique)
  if (op === '==' || op === '=' || op === '>=') return r === 'normal';
  if (op === '!=') return r !== 'normal';
  if (op === '>') return false;
  if (op === '<') return r !== 'normal';
  if (op === '<=') return true;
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

function classMatchesAlvaCategory(clLow: string, catLow: string): boolean {
  if (clLow.includes('currency') && STACKABLE_CURRENCY_ALVA_CATEGORIES.has(catLow)) return true;
  if (
    (clLow.includes('socketable') || clLow.includes('augment')) &&
    (catLow === 'runes' || catLow === 'soulcores' || catLow === 'soul cores')
  ) {
    return true;
  }
  if (clLow.includes('omen') && (catLow === 'ritual' || catLow === 'omens')) return true;
  if (clLow.includes('rune') && catLow === 'runes') return true;
  if (clLow.includes('soul core') && (catLow === 'soulcores' || catLow === 'soul cores')) {
    return true;
  }
  if (clLow.includes('essence') && catLow === 'essences') return true;
  if (clLow.includes('delirium') || clLow.includes('emotion') || clLow.includes('distilled')) {
    if (catLow === 'delirium') return true;
  }
  if (clLow.includes('breach') || clLow.includes('catalyst')) {
    if (catLow === 'breach') return true;
  }
  if (clLow.includes('expedition') || clLow.includes('artifact')) {
    if (catLow === 'expedition') return true;
  }
  if (clLow.includes('ultimatum') || clLow.includes('inscribed')) {
    if (catLow === 'ultimatum') return true;
  }
  if (clLow.includes('fragment') || clLow.includes('splinter') || clLow.includes('tablet')) {
    if (catLow === 'fragments') return true;
  }
  if (clLow.includes('gem') && catLow === 'uncutgems') return true;
  if (clLow.includes('abyss') && catLow === 'abyss') return true;
  if (clLow.includes('forgemark') && catLow === 'forgemarks') return true;
  if (clLow.includes('vaal') && catLow === 'vaal') return true;
  if (clLow.includes('verisium') && catLow === 'verisium') return true;
  return false;
}

function isCatchAllBlock(b: FilterRuleBlock): boolean {
  if (
    b.baseTypes.length > 0 ||
    b.classes.length > 0 ||
    b.rarity ||
    b.itemLevel ||
    b.areaLevel ||
    b.stackSize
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
 * Evaluates Continue style inheritance, ignores None/-1 resets, and filters single endgame drops cleanly.
 */
export function analyzeFilterAgainstAlva(
  parsed: ParsedLootFilter,
  items: readonly AlvaItemPrice[],
  minPriceDivine = 0.05,
  limit = 45
): AlvaFilterAuditRow[] {
  const candidates = items
    .filter((i) => (i.priceInDivine ?? 0) >= minPriceDivine && i.volume24hDivine >= 5)
    .sort((a, b) => (b.priceInDivine ?? 0) - (a.priceInDivine ?? 0))
    .slice(0, limit);

  // Pre-filter and pre-lowercase eligible blocks ONCE instead of repeating inside the items × blocks loop
  const preparedBlocks = parsed.blocks
    .filter((b) => blockAllowsSingleEndgameDrop(b) && blockAllowsAlvaRarity(b.rarity))
    .map((b) => ({
      block: b,
      isCatchAll: b.baseTypes.length === 0 && b.classes.length === 0 ? isCatchAllBlock(b) : false,
      baseTypesLower: b.baseTypes.map((bt) => bt.toLowerCase()),
      classesLower: b.classes.map((cl) => cl.toLowerCase()),
    }));

  return candidates.map((item) => {
    const nameLower = item.name.toLowerCase();
    const catLow = item.category.toLowerCase();
    let matched: FilterRuleBlock | undefined;
    let effectiveSound = false;
    let effectiveCustomSound = false;
    let effectiveBeam = false;
    let effectiveIcon = false;

    for (const pb of preparedBlocks) {
      const b = pb.block;
      let hit = false;
      if (pb.baseTypesLower.length === 0 && pb.classesLower.length === 0) {
        hit = pb.isCatchAll;
      } else {
        const baseTypeOk =
          pb.baseTypesLower.length === 0 ||
          pb.baseTypesLower.some((btLower) =>
            b.exactBaseType ? btLower === nameLower : nameLower.includes(btLower)
          );
        const classOk =
          pb.classesLower.length === 0 ||
          pb.classesLower.some((clLow) => classMatchesAlvaCategory(clLow, catLow));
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

/** Generate a clean, ready-to-prepend PoE2 `.filter` override block for high-value Alva items */
export function generateAlvaOverrideSnippet(
  items: readonly AlvaFilterAuditRow[],
  league: string
): string {
  const safeLeague =
    league.replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').trim() || 'Standard';

  const sanitizeName = (name: string): string =>
    name.replace(/["\r\n\u0000-\u001f\u007f]+/g, '').trim();

  const dedupeQuoted = (rows: readonly AlvaFilterAuditRow[]): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const row of rows) {
      const clean = sanitizeName(row.name);
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) continue;
      seen.add(key);
      out.push(`"${clean}"`);
    }
    return out;
  };

  const tierSQuoted = dedupeQuoted(items.filter((i) => i.priceInDivine >= 1));
  const tierAQuoted = dedupeQuoted(
    items.filter((i) => i.priceInDivine >= 0.1 && i.priceInDivine < 1)
  );

  if (tierSQuoted.length === 0 && tierAQuoted.length === 0) {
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

  if (tierSQuoted.length > 0) {
    lines.push(
      `Show # PoE2 Nexus Tier S (>= 1 Div)`,
      `\tBaseType == ${tierSQuoted.join(' ')}`,
      `\tSetFontSize 45`,
      `\tSetTextColor 255 0 0 255`,
      `\tSetBorderColor 255 0 0 255`,
      `\tSetBackgroundColor 255 255 255 255`,
      `\tPlayAlertSound 6 300`,
      `\tPlayEffect Red`,
      `\tMinimapIcon 0 Red Star`,
      ``
    );
  }

  if (tierAQuoted.length > 0) {
    lines.push(
      `Show # PoE2 Nexus Tier A (0.1 - 1 Div)`,
      `\tBaseType == ${tierAQuoted.join(' ')}`,
      `\tSetFontSize 42`,
      `\tSetTextColor 240 200 100 255`,
      `\tSetBorderColor 240 200 100 255`,
      `\tSetBackgroundColor 28 20 12 245`,
      `\tPlayAlertSound 1 280`,
      `\tPlayEffect Yellow`,
      `\tMinimapIcon 1 Yellow Diamond`,
      ``
    );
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
    const cleanBase = s.baseType.replace(/["\r\n\u0000-\u001f\u007f]+/g, '').trim();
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
