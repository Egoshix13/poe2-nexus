#!/usr/bin/env node
/**
 * Zero-dependency static verifier for apps/web/:
 *  - JS syntax check (node --check)
 *  - Zero inline style="..." attributes in index.html or app.js
 *  - Zero external Google Fonts CDN references (true zero-telemetry)
 *  - 100% EN/FR data-i18n key parity between index.html and app.js
 *  - Strict CSP directives in _headers (no 'unsafe-inline' in style-src)
 *  - HD <video> demo.mp4 usage (no eager demo.gif regression)
 *  - Valid JSON-LD SoftwareApplication matching root package.json version
 *  - Required static assets present (robots.txt, sitemap.xml, demo.mp4, logo.png, favicon.png)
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
for (const rel of ['index.html', 'app.js', 'styles.css', '_headers', 'robots.txt', 'sitemap.xml', 'demo.mp4', 'logo.png', 'favicon.png']) {
  const full = path.join(WEB_DIR, rel);
  if (!fs.existsSync(full)) {
    fail(`Missing required web asset: apps/web/${rel}`);
  }
}

const indexPath = path.join(WEB_DIR, 'index.html');
const appJsPath = path.join(WEB_DIR, 'app.js');
const cssPath = path.join(WEB_DIR, 'styles.css');
const headersPath = path.join(WEB_DIR, '_headers');

const html = fs.readFileSync(indexPath, 'utf8');
const appJs = fs.readFileSync(appJsPath, 'utf8');
const css = fs.readFileSync(cssPath, 'utf8');
const headers = fs.readFileSync(headersPath, 'utf8');

// 2. JS syntax check via node --check
try {
  execFileSync(process.execPath, ['--check', appJsPath], { stdio: 'pipe' });
} catch (err) {
  fail(`Syntax error in apps/web/app.js: ${err.stderr?.toString() || err.message}`);
}

// 3. Zero inline style="..." attributes (required for strict style-src 'self')
if (/\sstyle\s*=/i.test(html)) {
  fail('Found inline style="..." attribute in apps/web/index.html (violates strict CSP style-src \'self\')');
}
if (/\bstyle\s*=\s*["'`]/i.test(appJs)) {
  fail('Found inline style="..." attribute in apps/web/app.js (violates strict CSP style-src \'self\')');
}

// 4. Zero Google Fonts external CDN pings
for (const [label, text] of [['index.html', html], ['styles.css', css], ['_headers', headers]]) {
  if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(text)) {
    fail(`Found external Google Fonts reference in apps/web/${label}`);
  }
}

// 5. Strict CSP checks in _headers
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
];
for (const re of requiredHeaderPatterns) {
  if (!re.test(headers)) {
    fail(`apps/web/_headers missing required security header/CSP directive matching ${re}`);
  }
}
if (/unsafe-inline|unsafe-eval/i.test(headers)) {
  fail("apps/web/_headers must not contain 'unsafe-inline' or 'unsafe-eval'");
}

// 6. Demo reel uses HD <video> demo.mp4, not eager 2.5MB demo.gif
if (!/<video\b[^>]*>[\s\S]*demo\.mp4[\s\S]*<\/video>/i.test(html)) {
  fail('apps/web/index.html must embed demo.mp4 inside a <video> element');
}
if (/src=["']\.\/demo\.gif["']/i.test(html)) {
  fail('apps/web/index.html still references eager 2.5 MB demo.gif');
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

// 9. Version alignment across HTML & app.js
const verTag = `v${expectedVersion}`;
if (!html.includes(`id="nav-version">${verTag}<`)) fail(`nav-version mismatch vs ${verTag}`);
if (!html.includes(`id="footer-version">${verTag}<`)) fail(`footer-version mismatch vs ${verTag}`);
if (!html.includes(`id="cmp-version">${verTag}<`)) fail(`cmp-version mismatch vs ${verTag}`);
if (!appJs.includes(`hydratedVersion = '${expectedVersion}'`)) {
  fail(`app.js hydratedVersion default does not match ${expectedVersion}`);
}
if (!appJs.includes(`rm1Badge: 'LIVE · ${verTag}'`) || !appJs.includes(`rm1Badge: 'DISPO · ${verTag}'`)) {
  fail(`app.js rm1Badge EN/FR does not match ${verTag}`);
}

// 10. Accessibility baseline checks
if (!css.includes(':focus-visible')) {
  fail('apps/web/styles.css missing :focus-visible rules');
}
if (!css.includes('prefers-reduced-motion')) {
  fail('apps/web/styles.css missing @media (prefers-reduced-motion: reduce)');
}

if (errors.length > 0) {
  console.error('Web verification FAILED:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log(
  `Web verification PASSED (version=${verTag}, i18nKeys=${htmlKeys.length}, strict CSP=OK, zero inline styles, JSON-LD=OK).`
);
