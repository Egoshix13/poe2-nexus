#!/usr/bin/env node
/**
 * Atomic version bump helper for PoE2 Nexus releases.
 *
 * Updates all 8 CI-enforced version manifests plus apps/web, README*, bug_report.yml,
 * and docs/LAUNCH_PLAYBOOK.md without touching CHANGELOG.md, packaging/winget/, or lockfiles.
 *
 * Usage:
 *   node scripts/bump-version.mjs --dry-run 1.8.0
 *   node scripts/bump-version.mjs 1.8.0
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function usage() {
  console.error('Usage: node scripts/bump-version.mjs [--dry-run] <X.Y.Z>');
  process.exit(1);
}

const args = process.argv.slice(2);
let dryRun = false;
let nextVer = '';
for (const a of args) {
  if (a === '--dry-run' || a === '-n') dryRun = true;
  else if (a === '--help' || a === '-h') usage();
  else if (!nextVer) nextVer = a.replace(/^v/i, '').trim();
  else usage();
}

if (!/^\d+\.\d+\.\d+$/.test(nextVer)) {
  console.error(`Invalid semver "${nextVer}". Expected X.Y.Z (e.g. 1.8.0).`);
  process.exit(1);
}

const rootPkgPath = path.join(ROOT, 'package.json');
const currentVer = JSON.parse(fs.readFileSync(rootPkgPath, 'utf8')).version;
if (!/^\d+\.\d+\.\d+$/.test(currentVer)) {
  console.error(`Unexpected current version in package.json: ${currentVer}`);
  process.exit(1);
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const curRe = escRe(currentVer);

function replaceAllChecked(text, pattern, replacement, expectedMin, label) {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  const matches = [...text.matchAll(new RegExp(pattern.source, flags))];
  if (matches.length < expectedMin) {
    throw new Error(`${label}: expected >=${expectedMin} match(es) for ${pattern}, found ${matches.length}`);
  }
  const out = text.replace(pattern, replacement);
  const count = pattern.flags.includes('g') ? matches.length : 1;
  return { out, count };
}

/** @type {Array<{ rel: string; update: (src: string) => { out: string; count: number } }>} */
const targets = [
  // 8 CI-enforced manifests (.github/workflows/release.yml)
  ...[
    'package.json',
    'apps/desktop/package.json',
    'apps/worker/package.json',
    'packages/shared/package.json',
    'packages/mcp/package.json',
    'apps/desktop/src-tauri/tauri.conf.json',
  ].map((rel) => ({
    rel,
    update: (src) =>
      replaceAllChecked(
        src,
        new RegExp(`("version"\\s*:\\s*")${curRe}(")`),
        `$1${nextVer}$2`,
        1,
        rel
      ),
  })),
  {
    rel: 'apps/desktop/src-tauri/Cargo.toml',
    update: (src) =>
      replaceAllChecked(
        src,
        new RegExp(`(^version\\s*=\\s*")${curRe}(")`, 'm'),
        `$1${nextVer}$2`,
        1,
        'apps/desktop/src-tauri/Cargo.toml'
      ),
  },
  {
    rel: 'packages/shared/src/brand.ts',
    update: (src) => {
      const a = replaceAllChecked(
        src,
        new RegExp(`(version:\\s*['"])${curRe}(['"])`),
        `$1${nextVer}$2`,
        1,
        'brand.ts (version)'
      );
      const b = replaceAllChecked(
        a.out,
        new RegExp(`(userAgent:\\s*['"]poe2-nexus\\/)${curRe}`),
        `$1${nextVer}`,
        1,
        'brand.ts (userAgent)'
      );
      return { out: b.out, count: a.count + b.count };
    },
  },
  // Web landing page
  {
    rel: 'apps/web/index.html',
    update: (src) =>
      replaceAllChecked(src, new RegExp(curRe, 'g'), nextVer, 8, 'apps/web/index.html'),
  },
  {
    rel: 'apps/web/app.js',
    update: (src) =>
      replaceAllChecked(src, new RegExp(curRe, 'g'), nextVer, 7, 'apps/web/app.js'),
  },
  // Docs & issue template
  {
    rel: 'README.md',
    update: (src) =>
      replaceAllChecked(src, new RegExp(curRe, 'g'), nextVer, 3, 'README.md'),
  },
  {
    rel: 'README.fr.md',
    update: (src) =>
      replaceAllChecked(src, new RegExp(curRe, 'g'), nextVer, 2, 'README.fr.md'),
  },
  {
    rel: '.github/ISSUE_TEMPLATE/bug_report.yml',
    update: (src) =>
      replaceAllChecked(
        src,
        new RegExp(`(App: PoE2 Nexus v)${curRe}`),
        `$1${nextVer}`,
        1,
        '.github/ISSUE_TEMPLATE/bug_report.yml'
      ),
  },
  {
    rel: 'docs/LAUNCH_PLAYBOOK.md',
    update: (src) =>
      replaceAllChecked(src, new RegExp(curRe, 'g'), nextVer, 1, 'docs/LAUNCH_PLAYBOOK.md'),
  },
];

const planned = [];
for (const t of targets) {
  const full = path.join(ROOT, t.rel);
  const before = fs.readFileSync(full, 'utf8');
  const { out, count } = t.update(before);
  planned.push({ rel: t.rel, full, before, after: out, count });
}

const modeLabel = dryRun ? '[DRY-RUN]' : '[WRITE]';
console.log(`${modeLabel} PoE2 Nexus version bump: ${currentVer} -> ${nextVer}`);
for (const p of planned) {
  const changed = p.before !== p.after;
  if (!dryRun && changed) {
    fs.writeFileSync(p.full, p.after, 'utf8');
  }
  console.log(`  ${changed ? 'UPDATE' : 'SAME  '} ${p.rel} (${p.count} site${p.count === 1 ? '' : 's'})`);
}

console.log('\nNext manual steps after a real bump:');
console.log('  1. Add release notes to CHANGELOG.md');
console.log('  2. Sync lockfiles:');
console.log('       npm install --package-lock-only');
console.log('       cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml');
console.log('  3. Run full local verification: npm run check; cargo clippy --locked --all-targets --manifest-path apps/desktop/src-tauri/Cargo.toml -- -D warnings');
console.log(`  4. Check leftovers: git grep -n "${currentVer}" -- ':!CHANGELOG.md' ':!package-lock.json' ':!apps/desktop/src-tauri/Cargo.lock'`);
console.log('  5. Keep packaging/winget/ unchanged while an existing WinGet PR is open.');
