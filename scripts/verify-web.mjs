#!/usr/bin/env node
/**
 * Zero-dependency static verifier & design-token/asset/SVG integrity gate for apps/web/:
 *  1. Required static files, fonts, and EN/FR screenshots present on disk
 *  2. JS syntax check (node --check)
 *  3. Zero inline style="..." attributes and zero innerHTML sinks in app.js
 *  4. Zero external Google Fonts CDN references (true zero-telemetry)
 *  5. Strict CSP directives and static asset Cache-Control rules in _headers
 *  6. HD <video> demo.mp4 usage (no eager demo.gif regression)
 *  7. 100% EN/FR data-i18n key parity between index.html and app.js
 *  8. Valid JSON-LD SoftwareApplication matching root package.json version
 *  9. Complete version alignment across all 8 HTML sites & all runtime app.js sites
 * 10. Accessibility baseline (:focus-visible, prefers-reduced-motion)
 * 11. Byte-for-byte design-token parity with apps/desktop/src/styles.css (@theme) & FACTION_COLORS
 * 12. Zero unused SVG <symbol> definitions and zero unused CSS custom properties
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(ROOT, 'apps', 'web');

const errors = [];
function fail(msg) {
  errors.push(msg);
}

const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const expectedVersion = rootPkg.version;

// 1. Required files
for (const rel of [
  'index.html',
  'app.js',
  'styles.css',
  '_headers',
  'robots.txt',
  'sitemap.xml',
  'demo.mp4',
  'demo-fr.mp4',
  'logo.png',
  'favicon.png',
  'shots/demo-poster-en.webp',
  'shots/demo-poster-fr.webp',
  'shots/war-map-canvas.webp',
]) {
  const full = path.join(WEB_DIR, rel);
  if (!fs.existsSync(full)) {
    fail(`Missing required web asset: apps/web/${rel}`);
  }
}

const indexPath = path.join(WEB_DIR, 'index.html');
const appJsPath = path.join(WEB_DIR, 'app.js');
const cssPath = path.join(WEB_DIR, 'styles.css');
const headersPath = path.join(WEB_DIR, '_headers');
const desktopCssPath = path.join(ROOT, 'apps', 'desktop', 'src', 'styles.css');
const sharedTypesPath = path.join(ROOT, 'packages', 'shared', 'src', 'types.ts');

const html = fs.readFileSync(indexPath, 'utf8');
const appJs = fs.readFileSync(appJsPath, 'utf8');
const css = fs.readFileSync(cssPath, 'utf8');
const headers = fs.readFileSync(headersPath, 'utf8');

// 1b. Verify all referenced fonts, shots, and screen captures exist on disk
const screenKeys = [...new Set([...html.matchAll(/data-screen="([^"]+)"/g)].map((m) => m[1]))];
for (const screen of screenKeys) {
  for (const lang of ['en', 'fr']) {
    const rel = `shots/${screen}-${lang}.webp`;
    if (!fs.existsSync(path.join(WEB_DIR, rel))) {
      fail(`Missing screen capture referenced by rail tab "${screen}": apps/web/${rel}`);
    }
  }
}
for (const match of css.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)) {
  const rel = match[1];
  if (/^(?:data:|https?:)/i.test(rel)) continue;
  if (!fs.existsSync(path.join(WEB_DIR, rel))) {
    fail(`Missing asset referenced in apps/web/styles.css: apps/web/${rel}`);
  }
}
for (const match of html.matchAll(/\b(?:src|href|poster)="(?:\.\/)?((?:fonts|shots)\/[^"]+|demo(?:-fr)?\.mp4|logo\.png|favicon\.png)"/g)) {
  const rel = match[1];
  if (!fs.existsSync(path.join(WEB_DIR, rel))) {
    fail(`Missing asset referenced in apps/web/index.html: apps/web/${rel}`);
  }
}

// 2. JS syntax check via node --check
try {
  execFileSync(process.execPath, ['--check', appJsPath], { stdio: 'pipe' });
} catch (err) {
  fail(`Syntax error in apps/web/app.js: ${err.stderr?.toString() || err.message}`);
}

// 3. Zero inline style="..." attributes & zero innerHTML sinks
if (/\sstyle\s*=/i.test(html)) {
  fail('Found inline style="..." attribute in apps/web/index.html (violates strict CSP style-src \'self\')');
}
if (/\bstyle\s*=\s*["'`]/i.test(appJs)) {
  fail('Found inline style="..." attribute in apps/web/app.js (violates strict CSP style-src \'self\')');
}
if (/\binnerHTML\b/.test(appJs)) {
  fail('Found innerHTML sink in apps/web/app.js (use DOM node creation instead)');
}

// 4. Zero Google Fonts external CDN pings
for (const [label, text] of [['index.html', html], ['styles.css', css], ['_headers', headers]]) {
  if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(text)) {
    fail(`Found external Google Fonts reference in apps/web/${label}`);
  }
}

// 5. Strict CSP & asset Cache-Control checks in _headers
const requiredHeaderPatterns = [
  /X-Content-Type-Options:\s*nosniff/i,
  /X-Frame-Options:\s*DENY/i,
  /Strict-Transport-Security:\s*max-age=31536000/i,
  /default-src\s+'self'/,
  /script-src\s+'self'/,
  /style-src\s+'self';/,
  /media-src\s+'self'/,
  /object-src\s+'none'/,
  /base-uri\s+'none'/,
  /frame-ancestors\s+'none'/,
  /form-action\s+'none'/,
  /upgrade-insecure-requests/,
  /^\/fonts\/\*\r?\n\s+Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/m,
];
for (const re of requiredHeaderPatterns) {
  if (!re.test(headers)) {
    fail(`apps/web/_headers missing required security/cache header matching ${re}`);
  }
}
if (/unsafe-inline|unsafe-eval/i.test(headers)) {
  fail("apps/web/_headers must not contain 'unsafe-inline' or 'unsafe-eval'");
}

// 6. Demo reel uses HD <video> demo.mp4, not eager demo.gif
if (!/<video\b[^>]*>[\s\S]*demo\.mp4[\s\S]*<\/video>/i.test(html)) {
  fail('apps/web/index.html must embed demo.mp4 inside a <video> element');
}
if (/src=["']\.\/demo\.gif["']/i.test(html)) {
  fail('apps/web/index.html still references eager demo.gif');
}

// 7. i18n key parity between index.html and app.js COPY.{en,fr}
const htmlKeys = [...new Set([...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]))];
const enMatch = appJs.match(/\ben:\s*\{([\s\S]*?)\n    \},\r?\n    fr:\s*\{/);
const frMatch = appJs.match(/\bfr:\s*\{([\s\S]*?)\n    \},\r?\n  \};/);
if (!enMatch || !frMatch) {
  fail('Could not parse COPY.en / COPY.fr blocks in apps/web/app.js');
} else {
  const enKeys = new Set([...enMatch[1].matchAll(/^\s+([a-zA-Z0-9_]+):/gm)].map((m) => m[1]));
  const frKeys = new Set([...frMatch[1].matchAll(/^\s+([a-zA-Z0-9_]+):/gm)].map((m) => m[1]));
  const missingEn = htmlKeys.filter((k) => !enKeys.has(k));
  const missingFr = htmlKeys.filter((k) => !frKeys.has(k));
  const unusedEn = [...enKeys].filter((k) => !htmlKeys.includes(k));
  const unusedFr = [...frKeys].filter((k) => !htmlKeys.includes(k));
  if (missingEn.length) fail(`Missing EN i18n keys in app.js: ${missingEn.join(', ')}`);
  if (missingFr.length) fail(`Missing FR i18n keys in app.js: ${missingFr.join(', ')}`);
  if (unusedEn.length) fail(`Unused EN i18n keys in app.js: ${unusedEn.join(', ')}`);
  if (unusedFr.length) fail(`Unused FR i18n keys in app.js: ${unusedFr.join(', ')}`);
}

// 8. JSON-LD SoftwareApplication validation + version alignment
const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
if (!ldMatch) {
  fail('Missing <script type="application/ld+json"> structured data in apps/web/index.html');
} else {
  try {
    const ld = JSON.parse(ldMatch[1]);
    if (ld['@type'] !== 'SoftwareApplication') {
      fail(`JSON-LD @type expected SoftwareApplication, got ${ld['@type']}`);
    }
    if (ld.softwareVersion !== expectedVersion) {
      fail(`JSON-LD softwareVersion (${ld.softwareVersion}) !== package.json (${expectedVersion})`);
    }
  } catch (err) {
    fail(`Invalid JSON-LD in apps/web/index.html: ${err.message}`);
  }
}

// 9. Complete version alignment across all 8 HTML sites & all runtime app.js sites
const verTag = `v${expectedVersion}`;
const htmlVersionChecks = [
  ['nav-version', `id="nav-version">${verTag}<`],
  ['hero-download-meta', `id="hero-download-meta">${verTag} ·`],
  ['shotsNote', `Captured in version ${expectedVersion}.`],
  ['reelSub', `Recorded in the ${expectedVersion} desktop app`],
  ['cmp-version', `id="cmp-version">${verTag}<`],
  ['rm1-badge', `id="rm1-badge" data-i18n="rm1Badge">LIVE · ${verTag}<`],
  ['footer-version', `id="footer-version">${verTag}<`],
];
for (const [label, needle] of htmlVersionChecks) {
  if (!html.includes(needle)) {
    fail(`apps/web/index.html ${label} version mismatch (expected ${needle})`);
  }
}
const jsVersionChecks = [
  ['hydratedVersion', `hydratedVersion = '${expectedVersion}'`],
  ['COPY.en.rm1Badge', `rm1Badge: 'LIVE · ${verTag}'`],
  ['COPY.fr.rm1Badge', `rm1Badge: 'DISPO · ${verTag}'`],
  ['COPY.en.shotsNote', `Captured in version ${expectedVersion}.`],
  ['COPY.fr.shotsNote', `Captures de la version ${expectedVersion}.`],
  ['COPY.en.reelSub', `Recorded in the ${expectedVersion} desktop app`],
  ['COPY.fr.reelSub', `Enregistré dans l’app ${expectedVersion}`],
];
for (const [label, needle] of jsVersionChecks) {
  if (!appJs.includes(needle)) {
    fail(`apps/web/app.js ${label} version mismatch (expected ${needle})`);
  }
}

// 10. Accessibility baseline checks
if (!css.includes(':focus-visible')) {
  fail('apps/web/styles.css missing :focus-visible rules');
}
if (!css.includes('prefers-reduced-motion')) {
  fail('apps/web/styles.css missing @media (prefers-reduced-motion: reduce)');
}

// 11. Design-token parity: apps/desktop/src/styles.css (@theme) & FACTION_COLORS vs apps/web/styles.css (:root)
const extractColorTokens = (src) => {
  const out = new Map();
  for (const hit of src.matchAll(/(--color-[a-z0-9-]+):\s*([^;]+);/g)) {
    out.set(hit[1], hit[2].trim().toLowerCase());
  }
  return out;
};
let checkedSharedTokens = 0;
if (fs.existsSync(desktopCssPath)) {
  const desktopCss = fs.readFileSync(desktopCssPath, 'utf8');
  const desktopTokens = extractColorTokens(desktopCss);
  const webTokens = extractColorTokens(css);
  for (const [name, webVal] of webTokens.entries()) {
    if (desktopTokens.has(name)) {
      checkedSharedTokens++;
      const desktopVal = desktopTokens.get(name);
      if (desktopVal !== webVal) {
        fail(`Color token drift on ${name}: desktop=${desktopVal} vs web=${webVal}`);
      }
    }
  }
  if (checkedSharedTokens < 10) {
    fail(`Expected >=10 shared @theme/:root color tokens, found ${checkedSharedTokens}`);
  }
} else {
  fail('Missing apps/desktop/src/styles.css for design-token parity check');
}
if (fs.existsSync(sharedTypesPath)) {
  const sharedTypes = fs.readFileSync(sharedTypesPath, 'utf8');
  const webTokens = extractColorTokens(css);
  for (const [faction, token] of [
    ['Ezomyte', '--color-ezomyte'],
    ['Maraketh', '--color-maraketh'],
    ['Karui', '--color-karui'],
  ]) {
    const m = sharedTypes.match(new RegExp(`${faction}:\\s*\\{[\\s\\S]*?primary:\\s*'([^']+)'`));
    const expected = m?.[1]?.toLowerCase();
    const actual = webTokens.get(token);
    if (!expected || actual !== expected) {
      fail(`Faction color drift on ${token}: shared=${expected ?? 'missing'} vs web=${actual ?? 'missing'}`);
    }
  }
}

// 12. Zero unused SVG <symbol> definitions & zero unused CSS custom properties
const svgSymbols = [...html.matchAll(/<symbol\s+id="([^"]+)"/g)].map((m) => m[1]);
const unusedSymbols = svgSymbols.filter((id) => {
  const short = id.replace(/^i-/, '');
  return (
    !html.includes(`#${id}`) &&
    !appJs.includes(`icon('${short}')`) &&
    !appJs.includes(`icon("${short}")`) &&
    !appJs.includes(`#${id}`)
  );
});
if (unusedSymbols.length > 0) {
  fail(`Unused SVG <symbol> definitions in apps/web/index.html: ${unusedSymbols.join(', ')}`);
}

const webCssVars = [...css.matchAll(/(--[a-z0-9-]+):\s*[^;]+;/g)].map((m) => m[1]);
const unusedCssVars = [...new Set(webCssVars)].filter((v) => !css.includes(`var(${v})`));
if (unusedCssVars.length > 0) {
  fail(`Unused CSS custom properties in apps/web/styles.css: ${unusedCssVars.join(', ')}`);
}

if (errors.length > 0) {
  console.error('Web verification FAILED:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log(
  `Web verification PASSED (version=${verTag}, i18nKeys=${htmlKeys.length}, tokens=${checkedSharedTokens}+3 factions, symbols=${svgSymbols.length}, strict CSP+cache=OK, zero inline styles/innerHTML, JSON-LD=OK).`
);
