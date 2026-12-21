/**
 * Official PoE2 News & Patch Notes Engine
 * Parses official Grinding Gear Games announcements (Steam Community Announcements BBCode)
 * into safe, structured React-renderable blocks — ZERO raw HTML / dangerouslySetInnerHTML.
 */

export type Poe2NewsCategory = 'patch' | 'dev' | 'league' | 'event' | 'news';

export interface Poe2NewsItem {
  gid: string;
  title: string;
  author: string;
  url: string;
  dateTs: number; // Unix seconds
  contents: string; // Raw BBCode or plain text
  feedLabel: string;
  category: Poe2NewsCategory;
}

export interface Poe2NewsPayload {
  items: Poe2NewsItem[];
  fetchedAtTs: number;
  source: 'steam' | 'cache' | 'preview';
  stale?: boolean;
}

export type NewsInlineSpan =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'italic'; text: string }
  | { kind: 'link'; text: string; url: string };

export type NewsBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph'; spans: NewsInlineSpan[] }
  | { kind: 'list'; items: NewsInlineSpan[][] }
  | { kind: 'quote'; spans: NewsInlineSpan[] };

export function classifyPoe2News(title: string, contents = ''): Poe2NewsCategory {
  const t = title.toLowerCase();
  if (/patch\s*notes?|hotfix|restart|maintenance|\b\d+\.\d+\.\d+[a-z]?\b/.test(t)) {
    return 'patch';
  }
  if (/what we are working on|dev(?:eloper)?\s*(?:post|update|q&a|interview)|balance|changes coming|upcoming/.test(t)) {
    return 'dev';
  }
  if (/conquerors|challenge rewards|full release is here|fully releases|expansion|league|cinematic|new .* uniques|ascendancy/.test(t)) {
    return 'league';
  }
  if (/twitch drops|mystery box|discord quest|refer a friend|giveaway|race|event|supporter/.test(t)) {
    return 'event';
  }
  if (/halved the gold|patch notes|bug fix/i.test(contents)) {
    return 'dev';
  }
  return 'news';
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, hex: string) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp >= 0x20 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    })
    .replace(/&#(\d{1,7});/g, (m, dec: string) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp >= 0x20 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&rsquo;/g, '’')
    .replace(/&lsquo;/g, '‘')
    .replace(/&rdquo;/g, '”')
    .replace(/&ldquo;/g, '“')
    .replace(/&hellip;/g, '…')
    .replace(/&bull;/g, '•')
    .replace(/&trade;/g, '™')
    .replace(/&copy;/g, '©')
    .replace(/&amp;/g, '&');
}

function sanitizeSafeHttpsUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  if (!trimmed.startsWith('https://')) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function stripPairedTagLinear(input: string, openPrefix: string, closeTag: string): string {
  const low = input.toLowerCase();
  const openLow = openPrefix.toLowerCase();
  const closeLow = closeTag.toLowerCase();
  let out = '';
  let pos = 0;
  while (pos < input.length) {
    const start = low.indexOf(openLow, pos);
    if (start === -1) {
      out += input.slice(pos);
      break;
    }
    const openEnd = input.indexOf(']', start);
    if (openEnd === -1) {
      out += input.slice(pos);
      break;
    }
    const closeIdx = low.indexOf(closeLow, openEnd + 1);
    if (closeIdx === -1) {
      out += input.slice(pos);
      break;
    }
    out += input.slice(pos, start);
    pos = closeIdx + closeTag.length;
  }
  return out;
}

export function parseNewsInlineSpans(raw: string): NewsInlineSpan[] {
  const bounded = raw.length > 64 * 1024 ? raw.slice(0, 64 * 1024) : raw;
  const noMedia = stripPairedTagLinear(
    stripPairedTagLinear(bounded, '[img', '[/img]'),
    '[previewyoutube=',
    '[/previewyoutube]'
  );
  const cleaned = decodeHtmlEntities(
    noMedia
      .replace(/\[(?:carousel|img|video|dynamiclink|expand)[^\]]{0,200}\]/gi, '')
      .replace(/\[\/(?:carousel|img|video|dynamiclink|expand|u|strike|spoiler|noparse|color|size)\]/gi, '')
      .replace(/\[(?:u|strike|spoiler|noparse|color|size)(?:=[^\]]{0,80})?\]/gi, '')
      // Unwrap formatting wrappers around links — including `[b]prefix [url=...]Text[/url] suffix[/b]` —
      // without ever crossing closing `[/b]`/`[/i]` boundaries into neighboring bold/italic spans.
      .replace(
        /\[([bi])\]((?:(?!\[\/?\1\])[\s\S]){0,600}?\[url=[^\]]{1,500}\](?:(?!\[\/url\])[\s\S]){0,600}?\[\/url\](?:(?!\[\/?\1\])[\s\S]){0,600}?)\[\/\1\]/gi,
        (_full, tag: string, inner: string) => {
          const urlPartRe = /(\[url=[^\]]{1,500}\](?:(?!\[\/url\])[\s\S]){0,600}?\[\/url\])/gi;
          return inner
            .split(urlPartRe)
            .map((part) => {
              if (!part) return '';
              if (/^\[url=/i.test(part)) return part;
              return part.trim() ? `[${tag}]${part}[/${tag}]` : part;
            })
            .join('');
        }
      )
  );

  const tokenRe =
    /\[url=(?:"([^"\r\n]{1,500})"|'([^'\r\n]{1,500})'|([^\]]{1,500}))\]([\s\S]{0,600}?)\[\/url\]|\[b\]([\s\S]{0,600}?)\[\/b\]|\[i\]([\s\S]{0,600}?)\[\/i\]/gi;

  const spans: NewsInlineSpan[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(cleaned)) !== null) {
    if (match.index > cursor) {
      const text = stripResidualTags(cleaned.slice(cursor, match.index));
      if (text) spans.push({ kind: 'text', text });
    }
    if (match[4] !== undefined) {
      const href = sanitizeSafeHttpsUrl(match[1] || match[2] || match[3] || '');
      const label = stripResidualTags(match[4]).trim() || href || '';
      if (href && label) {
        spans.push({ kind: 'link', text: label, url: href });
      } else if (label) {
        spans.push({ kind: 'text', text: label });
      }
    } else if (match[5] !== undefined) {
      const label = stripResidualTags(match[5]);
      if (label) spans.push({ kind: 'bold', text: label });
    } else if (match[6] !== undefined) {
      const label = stripResidualTags(match[6]);
      if (label) spans.push({ kind: 'italic', text: label });
    }
    cursor = match.index + match[0].length;
  }

  if (cursor < cleaned.length) {
    const tail = stripResidualTags(cleaned.slice(cursor));
    if (tail) spans.push({ kind: 'text', text: tail });
  }

  // Trim only outer whitespace on the first and last span, keeping spaces between inline bold/link tokens!
  if (spans.length > 0 && spans[0].kind === 'text') {
    spans[0] = { ...spans[0], text: spans[0].text.replace(/^\s+/, '') };
  }
  const lastIdx = spans.length - 1;
  if (lastIdx >= 0 && spans[lastIdx].kind === 'text') {
    spans[lastIdx] = { ...spans[lastIdx], text: spans[lastIdx].text.replace(/\s+$/, '') };
  }

  return spans.filter((sp) => sp.text.length > 0);
}

function stripResidualTags(s: string): string {
  return s
    .replace(/\[\/?(?:p|h[1-6]|list|olist|quote|\*|b|i|code|table|tr|th|td|hr|url)(?:[\s=][^\]]*)?\]/gi, '')
    .replace(/\{STEAM_CLAN_IMAGE\}[^\s\[]*/gi, '')
    .replace(/\s+/g, ' ');
}

function findMatchingCloseTag(lowerSrc: string, tagName: string, innerStart: number): number {
  const openPrefix = `[${tagName}`;
  const closeToken = `[/${tagName}]`;
  let depth = 1;
  let pos = innerStart;
  while (pos < lowerSrc.length) {
    const nextClose = lowerSrc.indexOf(closeToken, pos);
    if (nextClose === -1) return -1;
    let nextOpen = lowerSrc.indexOf(openPrefix, pos);
    while (nextOpen !== -1 && nextOpen < nextClose) {
      const after = lowerSrc[nextOpen + openPrefix.length];
      if (after === ']' || after === ' ' || after === '=' || after === '\t') {
        depth += 1;
      }
      nextOpen = lowerSrc.indexOf(openPrefix, nextOpen + openPrefix.length);
    }
    depth -= 1;
    if (depth === 0) return nextClose;
    pos = nextClose + closeToken.length;
  }
  return -1;
}

function flattenListItems(inner: string): NewsInlineSpan[][] {
  // Replace nested [list]/[olist] wrappers cleanly so sub-bullets render as separate items instead of colliding
  const flattened = inner.replace(/\[\/?(?:list|olist)(?:[\s=][^\]]{0,60})?\]/gi, '');
  return flattened
    .split(/\[\*\]/i)
    .map((it) => it.trim())
    .filter((it) => stripResidualTags(it).trim().length > 0)
    .map((it) => parseNewsInlineSpans(it))
    .filter((sp) => sp.length > 0);
}

/**
 * Converts official Steam BBCode (e.g. `[h1]`, `[p]`, `[list][*]...[/list]`, `[quote]`)
 * into clean structured blocks with zero HTML injection risk.
 */
export function parseSteamNewsBlocks(rawContents: string): NewsBlock[] {
  if (!rawContents || !rawContents.trim()) return [];

  const bounded = rawContents.length > 256 * 1024 ? rawContents.slice(0, 256 * 1024) : rawContents;
  const noMedia = stripPairedTagLinear(
    stripPairedTagLinear(bounded.replace(/\r\n/g, '\n'), '[previewyoutube=', '[/previewyoutube]'),
    '[img',
    '[/img]'
  );
  // Normalize closing tags & extract top-level structured tokens
  const src = noMedia
    .replace(/\[hr\]\[\/hr\]|\[hr\]/gi, '\n')
    .replace(/\[\/\*\]/gi, '')
    .replace(/\{STEAM_CLAN_IMAGE\}[^\s\[]*/gi, '');

  const blocks: NewsBlock[] = [];
  const lowerSrc = src.toLowerCase();
  const openTagRe = /\[(h[1-6]|list|olist|quote|p)(?:[\s=][^\]]{0,60})?\]/gi;

  let cursor = 0;
  let matchedAny = false;

  const pushPlainChunk = (chunk: string) => {
    for (const part of chunk.split(/\n{2,}/)) {
      if (blocks.length >= 120) return;
      const trimmed = stripResidualTags(part).trim();
      if (trimmed.length >= 2) {
        blocks.push({ kind: 'paragraph', spans: parseNewsInlineSpans(part.trim()) });
      }
    }
  };

  while (blocks.length < 120) {
    openTagRe.lastIndex = cursor;
    const m = openTagRe.exec(src);
    if (!m) break;

    const tagName = m[1].toLowerCase();
    const closeToken = `[/${tagName}]`;
    const innerStart = m.index + m[0].length;
    const closeIdx =
      tagName === 'list' || tagName === 'olist' || tagName === 'quote'
        ? findMatchingCloseTag(lowerSrc, tagName, innerStart)
        : lowerSrc.indexOf(closeToken, innerStart);
    if (closeIdx === -1) {
      if (m.index > cursor) {
        pushPlainChunk(src.slice(cursor, m.index));
      }
      cursor = innerStart;
      continue;
    }

    matchedAny = true;
    if (m.index > cursor) {
      pushPlainChunk(src.slice(cursor, m.index));
    }

    const inner = src.slice(innerStart, closeIdx);
    if (tagName.startsWith('h')) {
      const heading = stripResidualTags(decodeHtmlEntities(inner)).trim();
      if (heading) blocks.push({ kind: 'heading', text: heading });
    } else if (tagName === 'list' || tagName === 'olist') {
      const items = flattenListItems(inner);
      if (items.length > 0) blocks.push({ kind: 'list', items });
    } else if (tagName === 'quote') {
      if (/\[(?:list|olist)(?:[\s=][^\]]{0,60})?\]/i.test(inner)) {
        // Render quoted lists cleanly with bullet separators instead of merging into a run-on line
        const normalizedQuote = inner
          .replace(/\[\/?(?:list|olist)(?:[\s=][^\]]{0,60})?\]/gi, '')
          .split(/\[\*\]/i)
          .map((s) => s.trim())
          .filter((s) => stripResidualTags(s).trim().length > 0)
          .join(' • ');
        const spans = parseNewsInlineSpans(normalizedQuote);
        if (spans.length > 0) blocks.push({ kind: 'quote', spans });
      } else {
        const spans = parseNewsInlineSpans(inner.trim());
        if (spans.length > 0) blocks.push({ kind: 'quote', spans });
      }
    } else if (tagName === 'p') {
      const trimmedInner = inner.trim();
      if (stripResidualTags(trimmedInner).trim().length > 0) {
        blocks.push({ kind: 'paragraph', spans: parseNewsInlineSpans(trimmedInner) });
      }
    }
    cursor = closeIdx + closeToken.length;
  }

  if (!matchedAny) {
    pushPlainChunk(src);
  } else if (cursor < src.length) {
    pushPlainChunk(src.slice(cursor));
  }

  return blocks.slice(0, 120);
}

export function buildNewsPlainExcerpt(rawContents: string, maxChars = 190): string {
  const blocks = parseSteamNewsBlocks(rawContents);
  const parts: string[] = [];
  for (const b of blocks) {
    if (b.kind === 'paragraph') {
      parts.push(b.spans.map((s) => s.text).join(''));
    } else if (b.kind === 'list' && b.items[0]) {
      parts.push(b.items[0].map((s) => s.text).join(''));
    }
    if (parts.join(' ').length >= maxChars) break;
  }
  const joined = parts.join(' ').replace(/\s+/g, ' ').trim();
  if (joined.length <= maxChars) return joined;
  return `${joined.slice(0, maxChars).trimEnd()}…`;
}
