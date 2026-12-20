#!/usr/bin/env node
/**
 * Synchronizes PoE2 1.0 item metadata (Metadata/Items/... -> official names EN/FR,
 * category, Trade2 static id, and official web.poecdn.com icon URL).
 *
 * Sources:
 *  - RePoE PoE2 base_items.min.json (EN + optional FR)
 *  - GGG official Trade2 static data (/api/trade2/data/static)
 *  - Live sample of Currency Exchange (to verify 100% coverage of active CX items)
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, '../packages/shared/src/data/items-catalog.json');
const USER_AGENT =
  'poe2-nexus/1.5.0 (contact: egoshix30@gmail.com; https://github.com/Egoshix13/poe2-nexus; catalog-sync)';

async function fetchJson(url, optional = false) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      void res.body?.cancel();
      if (optional) return null;
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return await res.json();
  } catch (err) {
    if (optional) return null;
    throw err;
  }
}

function normalizeKey(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function inferCategory(metadataId, itemClass) {
  if (metadataId.startsWith('Metadata/Items/SoulCores/')) {
    return metadataId.includes('Rune') ? 'Runes' : 'SoulCores';
  }
  if (metadataId.startsWith('Metadata/Items/Gems/') || metadataId.startsWith('Metadata/Items/Gem/')) {
    return 'UncutGems';
  }
  if (metadataId.startsWith('Metadata/Items/MapFragments/') || metadataId.startsWith('Metadata/Items/Pinnacle/')) {
    return 'Fragments';
  }
  if (metadataId.startsWith('Metadata/Items/Expedition/')) return 'Expedition';
  if (metadataId.startsWith('Metadata/Items/Ultimatum/')) return 'Ultimatum';
  if (metadataId.includes('/Conquerors') || metadataId.includes('ConquerorsReforge') || metadataId.includes('ConquerorsBloodmoon')) {
    return 'Forgemarks';
  }
  if (metadataId.includes('Abyss') || metadataId.includes('Abyssal')) return 'Abyss';
  if (metadataId.includes('Essence')) return 'Essences';
  if (metadataId.includes('Omen') || metadataId.includes('Ritual')) return 'Ritual';
  if (metadataId.includes('Delirium') || metadataId.includes('Distilled')) return 'Delirium';
  if (metadataId.includes('Breach') || metadataId.includes('Catalyst')) return 'Breach';
  if (metadataId.includes('Vaal')) return 'Vaal';
  if (metadataId.includes('Verisium')) return 'Verisium';
  if (itemClass === 'StackableCurrency') return 'Currency';
  return 'Other';
}

function humanizeFallback(metadataId) {
  const tail = metadataId.split('/').pop() || metadataId;
  return tail
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d+)/g, '$1 $2')
    .replace(/_/g, ' ')
    .trim();
}

async function main() {
  console.log('Fetching RePoE PoE2 base_items (EN) + GGG Trade2 static (EN & FR)...');
  const [baseItemsEn, tradeStaticEn, tradeStaticFr] = await Promise.all([
    fetchJson('https://repoe-fork.github.io/poe2/base_items.min.json'),
    fetchJson('https://www.pathofexile.com/api/trade2/data/static'),
    fetchJson('https://fr.pathofexile.com/api/trade2/data/static', true),
  ]);

  // Build FR tradeId -> French official GGG name
  const frByTradeId = new Map();
  for (const group of tradeStaticFr?.result || []) {
    for (const entry of group.entries || []) {
      if (entry.id && entry.text && entry.id !== 'sep') {
        frByTradeId.set(entry.id, entry.text);
      }
    }
  }

  // Also grab latest completed hour of PoE2 currency exchange so we guarantee every active CX item is cataloged
  const nowSec = Math.floor(Date.now() / 1000) - 7200;
  const hourTs = nowSec - (nowSec % 3600);
  const cxSample = await fetchJson(`https://web.poecdn.com/api/currency-exchange/poe2/${hourTs}`, true);

  // Build Trade2 static lookup by normalized English display name
  const tradeByName = new Map();
  const tradeByArt = new Map();
  for (const group of tradeStaticEn?.result || []) {
    for (const entry of group.entries || []) {
      if (!entry.text || entry.id === 'sep') continue;
      const itemInfo = {
        tradeId: entry.id,
        category: group.id,
        nameFr: frByTradeId.get(entry.id) || undefined,
        icon:
          typeof entry.image === 'string' && /^\/(?!\/)/.test(entry.image) && !entry.image.includes('\\')
            ? `https://web.poecdn.com${entry.image}`
            : null,
      };
      tradeByName.set(normalizeKey(entry.text), itemInfo);
      if (entry.image) {
        const png = entry.image.split('/').pop()?.replace(/\.png$/i, '').toLowerCase();
        if (png && !tradeByArt.has(png)) {
          tradeByArt.set(png, itemInfo);
        }
      }
    }
  }

  // Fallback icons for Uncut Gems (levels 1..20 share visual identity per gem type)
  const uncutIcons = {
    skill: tradeByName.get('uncut skill gem')?.icon || tradeByName.get('uncut skill gem level 1')?.icon,
    support: tradeByName.get('uncut support gem')?.icon || tradeByName.get('uncut support gem level 1')?.icon,
    spirit: tradeByName.get('uncut spirit gem')?.icon || tradeByName.get('uncut spirit gem level 1')?.icon,
  };

  // Collect all exchange-relevant Metadata IDs:
  // 1) Everything seen in live Currency Exchange
  // 2) Stackable currencies, runes, soul cores, fragments, omens, essences, uncut gems in RePoE
  const targetIds = new Set();
  for (const m of cxSample?.markets || []) {
    for (const id of m.market_pair || []) targetIds.add(id);
  }

  const exchangePrefixes = [
    'Metadata/Items/Currency/',
    'Metadata/Items/SoulCores/',
    'Metadata/Items/MapFragments/',
    'Metadata/Items/Pinnacle/',
    'Metadata/Items/Expedition/',
    'Metadata/Items/Ultimatum/',
    'Metadata/Items/Gems/SkillGemUncut',
    'Metadata/Items/Gems/SupportGemUncut',
    'Metadata/Items/Gems/SpiritGemUncut',
  ];

  for (const [id, data] of Object.entries(baseItemsEn || {})) {
    if (
      exchangePrefixes.some((p) => id.startsWith(p)) ||
      data?.item_class === 'StackableCurrency' ||
      data?.item_class === 'Omen' ||
      data?.item_class === 'SoulCore' ||
      data?.item_class === 'Rune'
    ) {
      targetIds.add(id);
    }
  }

  const catalog = Object.create(null);
  let withExactName = 0;
  let withIcon = 0;
  let withFr = 0;

  for (const id of [...targetIds].sort()) {
    if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
    const en =
      baseItemsEn && Object.prototype.hasOwnProperty.call(baseItemsEn, id)
        ? baseItemsEn[id]
        : undefined;
    let nameEn = en?.name || humanizeFallback(id);

    // Enrich Uncut Gem names with their level number when RePoE only gives base name
    const uncutMatch = id.match(/Metadata\/Items\/Gems\/(Skill|Support|Spirit)GemUncut(\d+)$/);
    if (uncutMatch && !/\(Level \d+\)/i.test(nameEn)) {
      nameEn = `${nameEn} (Level ${uncutMatch[2]})`;
    }

    if (en?.name) withExactName++;

    let tradeHit = tradeByName.get(normalizeKey(nameEn));
    if (!tradeHit && uncutMatch) {
      tradeHit = tradeByName.get(normalizeKey(`Uncut ${uncutMatch[1]} Gem (Level ${uncutMatch[2]})`));
    }
    if (!tradeHit && en?.visual_identity?.dds_file) {
      const artBase = en.visual_identity.dds_file
        .split('/')
        .pop()
        ?.replace(/\.dds$/i, '')
        .toLowerCase();
      if (artBase) tradeHit = tradeByArt.get(artBase);
    }

    let icon = tradeHit?.icon || undefined;
    if (!icon && uncutMatch) {
      icon = uncutIcons[uncutMatch[1].toLowerCase()];
    }
    if (icon) withIcon++;

    const nameFr = tradeHit?.nameFr && tradeHit.nameFr !== nameEn ? tradeHit.nameFr : undefined;
    if (nameFr) withFr++;

    const category = tradeHit?.category || inferCategory(id, en?.item_class);

    catalog[id] = {
      name: nameEn,
      ...(nameFr ? { nameFr } : {}),
      category,
      ...(tradeHit?.tradeId ? { tradeId: tradeHit.tradeId } : {}),
      ...(icon ? { icon } : {}),
    };
  }

  await fs.mkdir(path.dirname(OUT_PATH), { recursive: true });
  const tmpPath = `${OUT_PATH}.${process.pid}.tmp`;
  await fs.writeFile(
    tmpPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        count: Object.keys(catalog).length,
        items: catalog,
      },
      null,
      2
    ),
    'utf8'
  );
  await fs.rename(tmpPath, OUT_PATH);

  const cxIds = new Set();
  for (const m of cxSample?.markets || []) {
    for (const id of m.market_pair || []) cxIds.add(id);
  }
  let cxNamed = 0;
  let cxIcon = 0;
  let cxFr = 0;
  for (const id of cxIds) {
    if (baseItemsEn?.[id]?.name) cxNamed++;
    if (catalog[id]?.icon) cxIcon++;
    if (catalog[id]?.nameFr) cxFr++;
  }

  console.log(`Catalog written to ${OUT_PATH}`);
  console.log(`Total catalog entries: ${Object.keys(catalog).length}`);
  console.log(`Exact names: ${withExactName}, Icons: ${withIcon}, FR names: ${withFr}`);
  console.log(`Live CX coverage (${cxIds.size} active items): names=${cxNamed}/${cxIds.size}, icons=${cxIcon}/${cxIds.size}, FR=${cxFr}/${cxIds.size}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
