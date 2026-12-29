import {
  CORE_CURRENCY_IDS,
  type AlvaItemPrice,
  type AlvaOverviewPayload,
} from '@poe2-nexus/shared';

const LS_CRAFT_LAB = 'poe2nexus:craft_lab_v1';
const CRAFT_LAB_EVENT = 'nexus:craft-lab-changed';

export const MAX_SAVED_CRAFT_RECIPES = 20;
export const MAX_CRAFT_STEPS = 24;
const MIN_QTY = 0.01;
const MAX_QTY = 9999;
const MIN_TRIES = 0.1;
const MAX_TRIES = 1000;
const MAX_MARKET_PRICE_DIVINE = 1_000_000;
const EVEN_VERDICT_THRESHOLD_PCT = 3;

export interface CraftStep {
  itemId: string;
  quantity: number;
}

export interface CraftPreset {
  id: string;
  nameEn: string;
  nameFr: string;
  descriptionEn: string;
  descriptionFr: string;
  avgTries: number;
  steps: readonly CraftStep[];
}

export interface SavedCraftRecipe {
  id: string;
  name: string;
  avgTries: number;
  buyMarketDivine?: number;
  steps: CraftStep[];
  updatedAt: string;
}

export interface CraftCurrencyTotals {
  divine: number;
  exalted: number;
  chaos: number;
}

export interface CraftStepCostBreakdown {
  itemId: string;
  quantity: number;
  unitDivine: number | null;
  unitExalted: number | null;
  unitChaos: number | null;
  perTryDivine: number | null;
  perTryExalted: number | null;
  perTryChaos: number | null;
  expectedDivine: number | null;
  expectedExalted: number | null;
  expectedChaos: number | null;
  sharePct: number;
  hasRate: boolean;
  isListedInMarket: boolean;
  change24hPct: number | null;
  volume24hDivine: number | null;
}

export interface CraftVsBuyVerdict {
  recommendation: 'craft' | 'buy' | 'even';
  buyMarketDivine: number;
  buyMarketExalted: number | null;
  buyMarketChaos: number | null;
  /** Positive means crafting is cheaper than buying; negative means buying is cheaper. */
  savingsDivine: number;
  /** Percentage of market buy price saved (positive) or overspent (negative). */
  savingsPct: number;
  /** Maximum attempts where crafting stays cheaper than or equal to market buy price. */
  breakEvenTries: number | null;
}

export interface CraftCostSummary {
  avgTries: number;
  steps: CraftStepCostBreakdown[];
  perTry: CraftCurrencyTotals;
  expectedTotal: CraftCurrencyTotals;
  missingRateCount: number;
  pricedStepCount: number;
  hasCompleteRates: boolean;
  verdict: CraftVsBuyVerdict | null;
}

/**
 * Curated PoE2 1.0.1 endgame crafting presets.
 * Every metadata ID is verified against packages/shared/src/data/items-catalog.json.
 */
export const CRAFT_LAB_PRESETS: readonly CraftPreset[] = [
  {
    id: 'fracture-whittle-exalt',
    nameEn: 'Fracture + Whittle + Exalt',
    nameFr: 'Fissure + Amenuisement + Exalt',
    descriptionEn:
      'Lock 1 key affix with a Fracturing Orb (1/4 avg), whittle the lowest-tier mod with Chaos, then finish with Exalted slams.',
    descriptionFr:
      'Verrouille 1 mod clé avec un Orbe fissurant (1/4 en moy.), nettoie le plus bas tier au Chaos, puis termine aux Exalt.',
    avgTries: 4,
    steps: [
      { itemId: 'Metadata/Items/Currency/CurrencyFractureRare', quantity: 1 },
      { itemId: 'Metadata/Items/Currency/OmenOnChaosLowestLevelMod', quantity: 1 },
      { itemId: 'Metadata/Items/Currency/CurrencyRerollRare', quantity: 1 },
      { itemId: 'Metadata/Items/Currency/CurrencyAddModToRare', quantity: 2 },
    ],
  },
  {
    id: 'greater-exalt-double-slam',
    nameEn: 'Greater Exalt Double Slam',
    nameFr: 'Double Slam Exaltation Majeure',
    descriptionEn:
      'Double-slam two affixes on a 4-mod rare with Omen of Greater Exaltation + Exalted Orb, plus a Chaos reroll buffer.',
    descriptionFr:
      'Ajoute deux affixes d’un coup sur un rare 4-mods via Présage d’Exaltation majeure + Orbe exalté, avec un Chaos de relance.',
    avgTries: 3,
    steps: [
      { itemId: 'Metadata/Items/Currency/OmenOnExaltAddTwoMods', quantity: 1 },
      { itemId: 'Metadata/Items/Currency/CurrencyAddModToRare', quantity: 1 },
      { itemId: 'Metadata/Items/Currency/CurrencyRerollRare', quantity: 1 },
    ],
  },
  {
    id: 'target-prefix-sinistral',
    nameEn: 'Target Prefix (Sinistral + Annul)',
    nameFr: 'Cible Préfixe (Sénestre + Annul)',
    descriptionEn:
      'Force prefix slams using Omen of Sinistral Exaltation and safely strip unwanted prefixes with Omen of Sinistral Annulment.',
    descriptionFr:
      'Force les préfixes avec Exaltation sénestre et retire les mauvais préfixes sans risque via Annulation sénestre.',
    avgTries: 3,
    steps: [
      { itemId: 'Metadata/Items/Currency/OmenOnExaltAddPrefixes', quantity: 1 },
      { itemId: 'Metadata/Items/Currency/CurrencyAddModToRare', quantity: 1 },
      { itemId: 'Metadata/Items/Currency/OmenOnAnnulRemovePrefixes', quantity: 1 },
      { itemId: 'Metadata/Items/Currency/CurrencyRemoveMod', quantity: 1 },
    ],
  },
  {
    id: 'target-suffix-dextral',
    nameEn: 'Target Suffix (Dextral + Annul)',
    nameFr: 'Cible Suffixe (Dextre + Annul)',
    descriptionEn:
      'Force suffix slams using Omen of Dextral Exaltation and peel bad suffixes safely with Omen of Dextral Annulment.',
    descriptionFr:
      'Force les suffixes avec Exaltation dextre et retire les mauvais suffixes en sécurité via Annulation dextre.',
    avgTries: 3,
    steps: [
      { itemId: 'Metadata/Items/Currency/OmenOnExaltAddSuffixes', quantity: 1 },
      { itemId: 'Metadata/Items/Currency/CurrencyAddModToRare', quantity: 1 },
      { itemId: 'Metadata/Items/Currency/OmenOnAnnulRemoveSuffixes', quantity: 1 },
      { itemId: 'Metadata/Items/Currency/CurrencyRemoveMod', quantity: 1 },
    ],
  },
  {
    id: 'perfect-5link-vaal',
    nameEn: '5-Link Gem + Omen Vaal',
    nameFr: 'Gemme 5-Link + Présage Vaal',
    descriptionEn:
      'Open 5 support sockets with Perfect Jeweller’s Orb, then remove the do-nothing Vaal outcome using Omen of Corruption + Vaal Orb.',
    descriptionFr:
      'Ouvre 5 châsses de soutien au Joaillier parfait, puis élimine le résultat Vaal neutre avec Présage de Corruption + Orbe vaal.',
    avgTries: 2,
    steps: [
      { itemId: 'Metadata/Items/Currency/CurrencyAddSkillGemSocket5', quantity: 1 },
      { itemId: 'Metadata/Items/Currency/OmenOnVaalRemoveDoNothingOutcome', quantity: 1 },
      { itemId: 'Metadata/Items/Currency/CurrencyCorrupt', quantity: 1 },
    ],
  },
  {
    id: 'sockets-divine-finish',
    nameEn: 'Sockets + Divine Finish',
    nameFr: 'Châsses + Finition Divine',
    descriptionEn:
      'Punch equipment sockets with Artificer’s Orbs and tune final roll tiers with Divine Orbs.',
    descriptionFr:
      'Ajoute les châsses d’équipement aux Orbes d’artificier et ajuste les jets finaux aux Orbes divins.',
    avgTries: 1,
    steps: [
      { itemId: 'Metadata/Items/Currency/CurrencyAddEquipmentSocket', quantity: 2 },
      { itemId: 'Metadata/Items/Currency/CurrencyModValues', quantity: 3 },
    ],
  },
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clampQty(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 1;
  return round2(Math.max(MIN_QTY, Math.min(MAX_QTY, n)));
}

function clampAvgTries(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 1;
  return round2(Math.max(MIN_TRIES, Math.min(MAX_TRIES, n)));
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeSteps(raw: unknown): CraftStep[] {
  if (!Array.isArray(raw)) return [];
  const merged = new Map<string, number>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Partial<CraftStep>;
    if (typeof item.itemId !== 'string') continue;
    const itemId = item.itemId.trim();
    if (!itemId || itemId.length > 160) continue;
    if (typeof item.quantity !== 'number' || !Number.isFinite(item.quantity) || item.quantity <= 0) {
      continue;
    }
    const prev = merged.get(itemId) ?? 0;
    if (!merged.has(itemId) && merged.size >= MAX_CRAFT_STEPS) continue;
    merged.set(itemId, clampQty(prev + item.quantity));
  }
  const out: CraftStep[] = [];
  for (const [itemId, quantity] of merged.entries()) {
    out.push({ itemId, quantity });
  }
  return out;
}

function sanitizeRecipes(raw: unknown): SavedCraftRecipe[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SavedCraftRecipe[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const r = entry as Partial<SavedCraftRecipe>;
    const id = sanitizeText(r.id, 80);
    const name = sanitizeText(r.name, 80);
    if (!id || !name || seen.has(id)) continue;
    const steps = sanitizeSteps(r.steps);
    if (steps.length === 0) continue;
    seen.add(id);

    const avgTries =
      typeof r.avgTries === 'number' && Number.isFinite(r.avgTries) && r.avgTries > 0
        ? clampAvgTries(r.avgTries)
        : 1;
    const buyMarketDivine =
      typeof r.buyMarketDivine === 'number' &&
      Number.isFinite(r.buyMarketDivine) &&
      r.buyMarketDivine > 0
        ? Math.min(MAX_MARKET_PRICE_DIVINE, r.buyMarketDivine)
        : undefined;
    const updatedAt =
      typeof r.updatedAt === 'string' && !Number.isNaN(Date.parse(r.updatedAt))
        ? r.updatedAt
        : new Date().toISOString();

    out.push({
      id,
      name,
      avgTries,
      ...(buyMarketDivine !== undefined ? { buyMarketDivine } : {}),
      steps,
      updatedAt,
    });
    if (out.length >= MAX_SAVED_CRAFT_RECIPES) break;
  }
  return out;
}

export function loadSavedCraftRecipes(): SavedCraftRecipe[] {
  try {
    const raw = localStorage.getItem(LS_CRAFT_LAB);
    if (!raw) return [];
    return sanitizeRecipes(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveCraftRecipes(recipes: readonly SavedCraftRecipe[]): SavedCraftRecipe[] {
  const clean = sanitizeRecipes([...recipes]);
  try {
    localStorage.setItem(LS_CRAFT_LAB, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
  try {
    window.dispatchEvent(new CustomEvent(CRAFT_LAB_EVENT, { detail: clean }));
  } catch {
    // ignore
  }
  return clean;
}

export function upsertSavedCraftRecipe(input: {
  id?: string;
  name: string;
  avgTries: number;
  buyMarketDivine?: number;
  steps: readonly CraftStep[];
}): { recipes: SavedCraftRecipe[]; saved: SavedCraftRecipe | null } {
  const name = sanitizeText(input.name, 80);
  const steps = sanitizeSteps(input.steps);
  if (!name || steps.length === 0) {
    return { recipes: loadSavedCraftRecipes(), saved: null };
  }

  const current = loadSavedCraftRecipes();
  const now = new Date().toISOString();
  const id =
    input.id && sanitizeText(input.id, 80)
      ? sanitizeText(input.id, 80)
      : `craft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const nextRecipe: SavedCraftRecipe = {
    id,
    name,
    avgTries: clampAvgTries(input.avgTries),
    ...(typeof input.buyMarketDivine === 'number' &&
    Number.isFinite(input.buyMarketDivine) &&
    input.buyMarketDivine > 0
      ? { buyMarketDivine: Math.min(MAX_MARKET_PRICE_DIVINE, input.buyMarketDivine) }
      : {}),
    steps,
    updatedAt: now,
  };

  const withoutDup = current.filter((r) => r.id !== id);
  const savedList = saveCraftRecipes([nextRecipe, ...withoutDup]);
  const persisted = savedList.find((r) => r.id === id) ?? null;
  return { recipes: savedList, saved: persisted };
}

export function deleteSavedCraftRecipe(id: string): SavedCraftRecipe[] {
  const current = loadSavedCraftRecipes();
  return saveCraftRecipes(current.filter((r) => r.id !== id));
}

export function subscribeSavedCraftRecipes(
  handler: (recipes: SavedCraftRecipe[]) => void
): () => void {
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<SavedCraftRecipe[]>).detail;
    handler(Array.isArray(detail) ? sanitizeRecipes(detail) : loadSavedCraftRecipes());
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === LS_CRAFT_LAB) {
      handler(loadSavedCraftRecipes());
    }
  };
  window.addEventListener(CRAFT_LAB_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CRAFT_LAB_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

function positiveFinite(val: number | null | undefined): number | null {
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : null;
}

function resolveUnitRates(
  itemId: string,
  liveItem: AlvaItemPrice | undefined,
  overview: AlvaOverviewPayload | null
): { divine: number | null; exalted: number | null; chaos: number | null } {
  const core = overview?.coreRates;
  const exPerDiv = positiveFinite(core?.exaltedPerDivine);
  const chaosPerDiv = positiveFinite(core?.chaosPerDivine);
  const exPerChaos = positiveFinite(core?.exaltedPerChaos);

  let divine = positiveFinite(liveItem?.priceInDivine);
  let exalted = positiveFinite(liveItem?.priceInExalted);
  let chaos = positiveFinite(liveItem?.priceInChaos);

  // Fallback for core anchor currencies if absent from overview.items
  if (overview && divine === null && exalted === null && chaos === null) {
    if (itemId === CORE_CURRENCY_IDS.divine) {
      divine = 1;
      exalted = exPerDiv;
      chaos = chaosPerDiv;
    } else if (itemId === CORE_CURRENCY_IDS.exalted) {
      exalted = 1;
      divine = exPerDiv ? 1 / exPerDiv : null;
      chaos = exPerChaos ? 1 / exPerChaos : exPerDiv && chaosPerDiv ? chaosPerDiv / exPerDiv : null;
    } else if (itemId === CORE_CURRENCY_IDS.chaos) {
      chaos = 1;
      divine = chaosPerDiv ? 1 / chaosPerDiv : null;
      exalted = exPerChaos ?? (exPerDiv && chaosPerDiv ? exPerDiv / chaosPerDiv : null);
    }
  }

  // Derive any missing currency leg from core FX rates
  if (divine === null) {
    if (exalted !== null && exPerDiv) divine = exalted / exPerDiv;
    else if (chaos !== null && chaosPerDiv) divine = chaos / chaosPerDiv;
  }
  if (exalted === null) {
    if (divine !== null && exPerDiv) exalted = divine * exPerDiv;
    else if (chaos !== null && exPerChaos) exalted = chaos * exPerChaos;
  }
  if (chaos === null) {
    if (divine !== null && chaosPerDiv) chaos = divine * chaosPerDiv;
    else if (exalted !== null && exPerChaos) chaos = exalted / exPerChaos;
  }

  return { divine, exalted, chaos };
}

/**
 * Pure deterministic Craft Cost & "Craft vs Buy on Trade2" calculator.
 * Computes live per-attempt and expected total costs across Divine / Exalted / Chaos
 * using live Alva overview prices, per-step cost shares, missing-rate counts,
 * and a Craft-vs-Buy recommendation with Divine / % savings and break-even tries.
 */
export function computeCraftCost(
  steps: readonly CraftStep[],
  avgTries: number,
  overview: AlvaOverviewPayload | null,
  buyMarketDivine?: number | null
): CraftCostSummary {
  const safeAvgTries = Number.isFinite(avgTries) && avgTries > 0 ? avgTries : 1;

  const itemMap = new Map<string, AlvaItemPrice>();
  for (const item of overview?.items ?? []) {
    itemMap.set(item.itemId, item);
  }

  let perTryDivine = 0;
  let perTryExalted = 0;
  let perTryChaos = 0;
  let missingRateCount = 0;
  let pricedStepCount = 0;

  const rawRows: Omit<CraftStepCostBreakdown, 'sharePct'>[] = steps.map((step) => {
    const quantity =
      typeof step.quantity === 'number' && Number.isFinite(step.quantity) && step.quantity > 0
        ? step.quantity
        : 0;
    const liveItem = itemMap.get(step.itemId);
    const rates = resolveUnitRates(step.itemId, liveItem, overview);
    const hasRate = rates.divine !== null || rates.exalted !== null || rates.chaos !== null;

    const rowPerTryDiv = rates.divine !== null ? rates.divine * quantity : null;
    const rowPerTryEx = rates.exalted !== null ? rates.exalted * quantity : null;
    const rowPerTryChaos = rates.chaos !== null ? rates.chaos * quantity : null;

    if (quantity > 0) {
      if (hasRate) {
        pricedStepCount += 1;
        if (rowPerTryDiv !== null) perTryDivine += rowPerTryDiv;
        if (rowPerTryEx !== null) perTryExalted += rowPerTryEx;
        if (rowPerTryChaos !== null) perTryChaos += rowPerTryChaos;
      } else {
        missingRateCount += 1;
      }
    }

    return {
      itemId: step.itemId,
      quantity,
      unitDivine: rates.divine,
      unitExalted: rates.exalted,
      unitChaos: rates.chaos,
      perTryDivine: rowPerTryDiv,
      perTryExalted: rowPerTryEx,
      perTryChaos: rowPerTryChaos,
      expectedDivine: rowPerTryDiv !== null ? rowPerTryDiv * safeAvgTries : null,
      expectedExalted: rowPerTryEx !== null ? rowPerTryEx * safeAvgTries : null,
      expectedChaos: rowPerTryChaos !== null ? rowPerTryChaos * safeAvgTries : null,
      hasRate,
      isListedInMarket: liveItem !== undefined,
      change24hPct: liveItem?.change24hPct ?? null,
      volume24hDivine: liveItem?.volume24hDivine ?? null,
    };
  });

  const breakdown: CraftStepCostBreakdown[] = rawRows.map((row) => {
    let sharePct = 0;
    if (perTryDivine > 0 && row.perTryDivine !== null) {
      sharePct = (row.perTryDivine / perTryDivine) * 100;
    } else if (perTryExalted > 0 && row.perTryExalted !== null) {
      sharePct = (row.perTryExalted / perTryExalted) * 100;
    } else if (perTryChaos > 0 && row.perTryChaos !== null) {
      sharePct = (row.perTryChaos / perTryChaos) * 100;
    }
    return {
      ...row,
      sharePct: Math.max(0, Math.min(100, sharePct)),
    };
  });

  const expectedDivine = perTryDivine * safeAvgTries;
  const expectedExalted = perTryExalted * safeAvgTries;
  const expectedChaos = perTryChaos * safeAvgTries;

  let verdict: CraftVsBuyVerdict | null = null;
  const validMarketBuy =
    typeof buyMarketDivine === 'number' && Number.isFinite(buyMarketDivine) && buyMarketDivine > 0
      ? buyMarketDivine
      : null;

  if (validMarketBuy !== null && expectedDivine > 0) {
    const savingsDivine = validMarketBuy - expectedDivine;
    const savingsPct = (savingsDivine / validMarketBuy) * 100;
    const recommendation: CraftVsBuyVerdict['recommendation'] =
      savingsPct >= EVEN_VERDICT_THRESHOLD_PCT
        ? 'craft'
        : savingsPct <= -EVEN_VERDICT_THRESHOLD_PCT
          ? 'buy'
          : 'even';

    const exPerDiv = positiveFinite(overview?.coreRates?.exaltedPerDivine);
    const chaosPerDiv = positiveFinite(overview?.coreRates?.chaosPerDivine);

    verdict = {
      recommendation,
      buyMarketDivine: validMarketBuy,
      buyMarketExalted: exPerDiv ? validMarketBuy * exPerDiv : null,
      buyMarketChaos: chaosPerDiv ? validMarketBuy * chaosPerDiv : null,
      savingsDivine,
      savingsPct,
      breakEvenTries: perTryDivine > 0 ? validMarketBuy / perTryDivine : null,
    };
  }

  return {
    avgTries: safeAvgTries,
    steps: breakdown,
    perTry: {
      divine: perTryDivine,
      exalted: perTryExalted,
      chaos: perTryChaos,
    },
    expectedTotal: {
      divine: expectedDivine,
      exalted: expectedExalted,
      chaos: expectedChaos,
    },
    missingRateCount,
    pricedStepCount,
    hasCompleteRates: steps.length > 0 && missingRateCount === 0,
    verdict,
  };
}
