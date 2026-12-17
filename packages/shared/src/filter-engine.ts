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
    let codePart = '';
    let inlineComment = '';
    let inQuotes = false;
    for (let c = 0; c < rawLine.length; c++) {
      const ch = rawLine[c];
      if (ch === '"') inQuotes = !inQuotes;
      if (ch === '#' && !inQuotes) {
        inlineComment = rawLine.slice(c + 1).trim();
        break;
      }
      codePart += ch;
    }
    if (inQuotes) {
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
    const al = /^(<=|<)\s*(\d+)/.exec(b.areaLevel.trim());
    if (al) {
      const n = Number(al[2]);
      if (n < 65) return false;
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

  return candidates.map((item) => {
    const nameLower = item.name.toLowerCase();
    let matched: FilterRuleBlock | undefined;
    let effectiveSound = false;
    let effectiveCustomSound = false;
    let effectiveBeam = false;
    let effectiveIcon = false;

    for (const b of parsed.blocks) {
      if (!blockAllowsSingleEndgameDrop(b)) continue;
      let hit = false;
      if (b.baseTypes.length > 0) {
        hit = b.baseTypes.some((bt) => {
          const btLower = bt.toLowerCase();
          return b.exactBaseType ? btLower === nameLower : nameLower.includes(btLower);
        });
      } else if (b.classes.length > 0) {
        // Fallback match for broad Class-only currency/rune/omen rules
        const catLow = item.category.toLowerCase();
        hit = b.classes.some((cl) => {
          const clLow = cl.toLowerCase();
          return (
            (clLow.includes('currency') && catLow === 'currency') ||
            (clLow.includes('omen') && catLow === 'omens') ||
            (clLow.includes('rune') && catLow === 'runes') ||
            (clLow.includes('soul core') && catLow === 'soul cores')
          );
        });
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
  const tierS = items.filter((i) => i.priceInDivine >= 1);
  const tierA = items.filter((i) => i.priceInDivine >= 0.1 && i.priceInDivine < 1);

  const lines: string[] = [
    `# =====================================================================`,
    `# PoE2 Nexus — Live Alva Economy Override (${league})`,
    `# Generated: ${new Date().toISOString()}`,
    `# =====================================================================`,
    ``,
  ];

  if (tierS.length > 0) {
    const quoted = tierS.map((i) => `"${i.name.replace(/"/g, '')}"`).join(' ');
    lines.push(
      `Show # PoE2 Nexus Tier S (>= 1 Div)`,
      `\tBaseType == ${quoted}`,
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

  if (tierA.length > 0) {
    const quoted = tierA.map((i) => `"${i.name.replace(/"/g, '')}"`).join(' ');
    lines.push(
      `Show # PoE2 Nexus Tier A (0.1 - 1 Div)`,
      `\tBaseType == ${quoted}`,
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

  return lines.join('\n');
}
