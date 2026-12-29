import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getLocalizedItemName,
  resolveCatalogItem,
  type AlvaItemPrice,
  type AlvaLeague,
  type AlvaOverviewPayload,
  type CurrencyRef,
  type Locale,
} from '@poe2-nexus/shared';
import {
  AlertTriangle,
  ArrowUpRight,
  Bookmark,
  Check,
  Hammer,
  Minus,
  Plus,
  RotateCcw,
  Save,
  Scale,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  CRAFT_LAB_PRESETS,
  MAX_CRAFT_STEPS,
  MAX_SAVED_CRAFT_RECIPES,
  computeCraftCost,
  deleteSavedCraftRecipe,
  loadSavedCraftRecipes,
  subscribeSavedCraftRecipes,
  upsertSavedCraftRecipe,
  type CraftPreset,
  type CraftStep,
  type SavedCraftRecipe,
} from '../../lib/craftLabStore';
import { currencyLabel, formatNumber, formatPrice } from '../../lib/format';

export interface CraftLabPanelProps {
  overview: AlvaOverviewPayload | null;
  refCurrency: CurrencyRef;
  league: AlvaLeague;
  locale: Locale;
  onInspectItem: (itemId: string) => void;
}

const QUICK_TRY_MULTIPLIERS = [1, 2, 4, 8, 12] as const;

function pickCurrencyValue(
  ref: CurrencyRef,
  divine: number | null,
  exalted: number | null,
  chaos: number | null
): number | null {
  if (ref === 'divine') return divine;
  if (ref === 'exalted') return exalted;
  return chaos;
}

function currencyAccentClass(ref: CurrencyRef): string {
  if (ref === 'divine') return 'text-accent-hi';
  if (ref === 'chaos') return 'text-info-hi';
  return 'text-ink';
}

function stepsMatchPreset(steps: readonly CraftStep[], preset: CraftPreset, avgTries: number): boolean {
  if (steps.length !== preset.steps.length) return false;
  if (Math.abs(avgTries - preset.avgTries) > 0.001) return false;
  return steps.every(
    (s, idx) =>
      s.itemId === preset.steps[idx].itemId &&
      Math.abs(s.quantity - preset.steps[idx].quantity) < 0.001
  );
}

export const CraftLabPanel: React.FC<CraftLabPanelProps> = ({
  overview,
  refCurrency,
  league,
  locale,
  onInspectItem,
}) => {
  const isFr = locale === 'fr';
  const defaultPreset = CRAFT_LAB_PRESETS[0];

  const [steps, setSteps] = useState<CraftStep[]>(() =>
    defaultPreset.steps.map((s) => ({ ...s }))
  );
  const [avgTriesStr, setAvgTriesStr] = useState<string>(String(defaultPreset.avgTries));
  const [buyMarketStr, setBuyMarketStr] = useState<string>('');
  const [recipeName, setRecipeName] = useState<string>(
    isFr ? defaultPreset.nameFr : defaultPreset.nameEn
  );
  const [activePresetId, setActivePresetId] = useState<string | null>(defaultPreset.id);
  const [activeSavedId, setActiveSavedId] = useState<string | null>(null);
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});

  const [savedRecipes, setSavedRecipes] = useState<SavedCraftRecipe[]>(() =>
    loadSavedCraftRecipes()
  );
  const [saveFlash, setSaveFlash] = useState(false);
  const saveFlashTimerRef = useRef<number | null>(null);

  const [materialSearch, setMaterialSearch] = useState('');
  const [materialCategory, setMaterialCategory] = useState<string>('ALL');

  useEffect(() => {
    return subscribeSavedCraftRecipes(setSavedRecipes);
  }, []);

  useEffect(() => {
    return () => {
      if (saveFlashTimerRef.current !== null) {
        window.clearTimeout(saveFlashTimerRef.current);
      }
    };
  }, []);

  // Keep preset title synced if user toggles EN/FR while unmodified on a built-in preset
  useEffect(() => {
    if (!activePresetId || activeSavedId) return;
    const preset = CRAFT_LAB_PRESETS.find((p) => p.id === activePresetId);
    if (!preset) return;
    if (recipeName === preset.nameEn || recipeName === preset.nameFr) {
      setRecipeName(isFr ? preset.nameFr : preset.nameEn);
    }
  }, [isFr, activePresetId, activeSavedId, recipeName]);

  const parsedAvgTries = useMemo(() => {
    const n = Number(avgTriesStr);
    return Number.isFinite(n) && n > 0 ? Math.min(1000, n) : 1;
  }, [avgTriesStr]);

  const parsedBuyMarketDivine = useMemo(() => {
    const trimmed = buyMarketStr.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [buyMarketStr]);

  const summary = useMemo(
    () => computeCraftCost(steps, parsedAvgTries, overview, parsedBuyMarketDivine),
    [steps, parsedAvgTries, overview, parsedBuyMarketDivine]
  );

  const activePreset = useMemo(
    () => (activePresetId ? CRAFT_LAB_PRESETS.find((p) => p.id === activePresetId) ?? null : null),
    [activePresetId]
  );

  const stepQtyById = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of steps) map.set(s.itemId, s.quantity);
    return map;
  }, [steps]);

  const liveItemById = useMemo(() => {
    const map = new Map<string, AlvaItemPrice>();
    for (const item of overview?.items ?? []) map.set(item.itemId, item);
    return map;
  }, [overview]);

  const catalogCache = useMemo(() => {
    const cache = new Map<string, ReturnType<typeof resolveCatalogItem>>();
    return (id: string) => {
      let hit = cache.get(id);
      if (!hit) {
        hit = resolveCatalogItem(id);
        cache.set(id, hit);
      }
      return hit;
    };
  }, [overview]);

  const materialCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of overview?.items ?? []) {
      counts.set(item.category, (counts.get(item.category) || 0) + 1);
    }
    const preferredOrder = ['Currency', 'Ritual', 'Essences', 'Abyss', 'Forgemarks', 'Vaal'];
    return [...counts.entries()].sort((a, b) => {
      const idxA = preferredOrder.indexOf(a[0]);
      const idxB = preferredOrder.indexOf(b[0]);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return b[1] - a[1];
    });
  }, [overview]);

  useEffect(() => {
    if (
      materialCategory !== 'ALL' &&
      !materialCategories.some(([cat]) => cat === materialCategory)
    ) {
      setMaterialCategory('ALL');
    }
  }, [materialCategory, materialCategories]);

  const filteredMaterials = useMemo(() => {
    const q = materialSearch.trim().toLowerCase();
    const items = (overview?.items ?? []).filter((item) => {
      if (materialCategory !== 'ALL' && item.category !== materialCategory) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.nameFr?.toLowerCase().includes(q) ?? false) ||
        item.category.toLowerCase().includes(q) ||
        item.itemId.toLowerCase().includes(q)
      );
    });
    return [...items]
      .sort((a, b) => b.volume24hDivine - a.volume24hDivine)
      .slice(0, 90);
  }, [overview, materialSearch, materialCategory]);

  const loadPreset = (preset: CraftPreset) => {
    setSteps(preset.steps.map((s) => ({ ...s })));
    setQtyDrafts({});
    setAvgTriesStr(String(preset.avgTries));
    setRecipeName(isFr ? preset.nameFr : preset.nameEn);
    setActivePresetId(preset.id);
    setActiveSavedId(null);
  };

  const loadSavedRecipe = (recipe: SavedCraftRecipe) => {
    setSteps(recipe.steps.map((s) => ({ ...s })));
    setQtyDrafts({});
    setAvgTriesStr(String(recipe.avgTries));
    setBuyMarketStr(recipe.buyMarketDivine !== undefined ? String(recipe.buyMarketDivine) : '');
    setRecipeName(recipe.name);
    setActiveSavedId(recipe.id);
    setActivePresetId(null);
  };

  const addMaterial = (itemId: string, delta = 1) => {
    setSteps((prev) => {
      const idx = prev.findIndex((s) => s.itemId === itemId);
      if (idx !== -1) {
        const next = [...prev];
        const nextQty = Math.min(9999, Math.round((next[idx].quantity + delta) * 100) / 100);
        next[idx] = { ...next[idx], quantity: nextQty };
        return next;
      }
      if (prev.length >= MAX_CRAFT_STEPS) return prev;
      return [...prev, { itemId, quantity: Math.max(0.01, delta) }];
    });
    setQtyDrafts((prev) => {
      if (!(itemId in prev)) return prev;
      const copy = { ...prev };
      delete copy[itemId];
      return copy;
    });
  };

  const updateStepQty = (itemId: string, nextQty: number) => {
    const safe = Math.max(0.01, Math.min(9999, Math.round(nextQty * 100) / 100));
    setSteps((prev) => prev.map((s) => (s.itemId === itemId ? { ...s, quantity: safe } : s)));
  };

  const removeStep = (itemId: string) => {
    setSteps((prev) => prev.filter((s) => s.itemId !== itemId));
    setQtyDrafts((prev) => {
      if (!(itemId in prev)) return prev;
      const copy = { ...prev };
      delete copy[itemId];
      return copy;
    });
  };

  const clearRecipe = () => {
    setSteps([]);
    setQtyDrafts({});
    setAvgTriesStr('1');
    setBuyMarketStr('');
    setRecipeName('');
    setActivePresetId(null);
    setActiveSavedId(null);
  };

  const handleSaveRecipe = (saveAsNew = false) => {
    const trimmedName = recipeName.trim();
    if (!trimmedName || steps.length === 0) return;
    const { recipes, saved } = upsertSavedCraftRecipe({
      id: saveAsNew ? undefined : (activeSavedId ?? undefined),
      name: trimmedName,
      avgTries: parsedAvgTries,
      buyMarketDivine: parsedBuyMarketDivine ?? undefined,
      steps,
    });
    setSavedRecipes(recipes);
    if (saved) {
      setActiveSavedId(saved.id);
      setActivePresetId(null);
      setSaveFlash(true);
      if (saveFlashTimerRef.current !== null) {
        window.clearTimeout(saveFlashTimerRef.current);
      }
      saveFlashTimerRef.current = window.setTimeout(() => {
        setSaveFlash(false);
        saveFlashTimerRef.current = null;
      }, 1800);
    }
  };

  const handleDeleteSaved = (id: string) => {
    const next = deleteSavedCraftRecipe(id);
    setSavedRecipes(next);
    if (activeSavedId === id) {
      setActiveSavedId(null);
    }
  };

  const stepAvgTries = (delta: number) => {
    const next = Math.max(1, Math.min(1000, Math.round((parsedAvgTries + delta) * 100) / 100));
    setAvgTriesStr(String(next));
  };

  const totalUnitsPerTry = useMemo(
    () => steps.reduce((acc, s) => acc + s.quantity, 0),
    [steps]
  );

  const primaryPerTry = pickCurrencyValue(
    refCurrency,
    summary.perTry.divine,
    summary.perTry.exalted,
    summary.perTry.chaos
  );
  const primaryExpected = pickCurrencyValue(
    refCurrency,
    summary.expectedTotal.divine,
    summary.expectedTotal.exalted,
    summary.expectedTotal.chaos
  );

  const canSave = recipeName.trim().length > 0 && steps.length > 0;
  const isAtRecipeCap = !activeSavedId && savedRecipes.length >= MAX_SAVED_CRAFT_RECIPES;
  const presetModified =
    activePreset !== null && !stepsMatchPreset(steps, activePreset, parsedAvgTries);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-hidden">
      {/* Presets & Saved Recipes Header */}
      <div className="flex shrink-0 flex-col gap-2.5 rounded-lg border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1.5 text-small font-medium text-ink-3">
              <Hammer className="h-3.5 w-3.5 text-accent" />
              <span>{isFr ? 'Recettes PoE2 :' : 'PoE2 Presets:'}</span>
            </span>
            {CRAFT_LAB_PRESETS.map((preset) => {
              const isSelected = activePresetId === preset.id && activeSavedId === null;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => loadPreset(preset)}
                  title={isFr ? preset.descriptionFr : preset.descriptionEn}
                  className={`rounded-md border px-2.5 py-1 text-small font-medium transition-colors ${
                    isSelected
                      ? 'border-accent/60 bg-accent/14 text-accent-hi'
                      : 'border-line bg-inset text-ink-2 hover:border-line-strong hover:text-ink'
                  }`}
                >
                  {isFr ? preset.nameFr : preset.nameEn}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            {presetModified && activePreset && (
              <button
                type="button"
                onClick={() => loadPreset(activePreset)}
                className="nx-btn flex h-7 items-center gap-1 px-2 text-small text-ink-2"
                title={isFr ? 'Réinitialiser ce preset' : 'Reset preset defaults'}
              >
                <RotateCcw className="h-3 w-3" />
                <span>{isFr ? 'Réinit.' : 'Reset'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={clearRecipe}
              disabled={steps.length === 0 && !recipeName && !buyMarketStr}
              className="nx-btn flex h-7 items-center gap-1 px-2 text-small text-ink-2"
              title={isFr ? 'Nouvelle recette vierge' : 'Start blank recipe'}
            >
              <X className="h-3 w-3" />
              <span>{isFr ? 'Vider' : 'Clear'}</span>
            </button>
          </div>
        </div>

        {/* Active Recipe Name + Save Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <input
              type="text"
              value={recipeName}
              maxLength={80}
              onChange={(e) => setRecipeName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && canSave && !isAtRecipeCap) {
                  e.preventDefault();
                  handleSaveRecipe(false);
                }
              }}
              placeholder={
                isFr ? 'Nom de la recette personnalisée…' : 'Custom recipe name…'
              }
              className="nx-input h-8 w-64 px-2.5 text-body font-medium placeholder:text-ink-3"
            />
            <button
              type="button"
              disabled={!canSave || isAtRecipeCap}
              onClick={() => handleSaveRecipe(false)}
              title={
                isAtRecipeCap
                  ? isFr
                    ? `Limite de ${MAX_SAVED_CRAFT_RECIPES} recettes atteinte`
                    : `Max ${MAX_SAVED_CRAFT_RECIPES} saved recipes reached`
                  : undefined
              }
              className="nx-btn-primary flex h-8 items-center gap-1.5 px-2.5 text-body"
            >
              {saveFlash ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
              <span>
                {saveFlash
                  ? isFr
                    ? 'Enregistré'
                    : 'Saved'
                  : activeSavedId
                    ? isFr
                      ? 'Mettre à jour'
                      : 'Update'
                    : isFr
                      ? 'Sauvegarder'
                      : 'Save'}
              </span>
            </button>
            {activeSavedId && savedRecipes.length < MAX_SAVED_CRAFT_RECIPES && (
              <button
                type="button"
                disabled={!canSave}
                onClick={() => handleSaveRecipe(true)}
                className="nx-btn flex h-8 items-center gap-1 px-2.5 text-small text-ink-2"
              >
                <Plus className="h-3 w-3" />
                <span>{isFr ? 'Copie' : 'Save New'}</span>
              </button>
            )}
            {activePreset && (
              <span className="hidden truncate text-small text-ink-3 xl:inline">
                {isFr ? activePreset.descriptionFr : activePreset.descriptionEn}
              </span>
            )}
          </div>

          <span className="shrink-0 font-mono-num text-small text-ink-3">
            {isFr ? 'Sauvegardées' : 'Saved'} {savedRecipes.length}/{MAX_SAVED_CRAFT_RECIPES}
          </span>
        </div>

        {/* Saved Custom Recipes Strip */}
        {savedRecipes.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
            <span className="mr-1 inline-flex items-center gap-1 text-small font-medium text-ink-3">
              <Bookmark className="h-3 w-3 text-accent" />
              <span>{isFr ? 'Mes recettes :' : 'My Recipes:'}</span>
            </span>
            {savedRecipes.map((rec) => {
              const isSel = activeSavedId === rec.id;
              return (
                <div
                  key={rec.id}
                  className={`inline-flex items-center rounded-md border text-small transition-colors ${
                    isSel
                      ? 'border-accent/60 bg-accent/14 text-accent-hi'
                      : 'border-line bg-inset text-ink-2 hover:border-line-strong hover:text-ink'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => loadSavedRecipe(rec)}
                    className="flex items-center gap-1.5 px-2.5 py-1 text-left"
                  >
                    <span className="max-w-[160px] truncate font-medium">{rec.name}</span>
                    <span className="font-mono-num text-micro opacity-75">×{rec.avgTries}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSaved(rec.id)}
                    aria-label={isFr ? `Supprimer ${rec.name}` : `Delete ${rec.name}`}
                    title={isFr ? 'Supprimer cette recette' : 'Delete saved recipe'}
                    className="border-l border-line px-1.5 py-1 text-ink-3 transition-colors hover:text-loss-hi"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Warning when no live Alva prices are loaded */}
      {!overview && (
        <div className="flex shrink-0 items-center gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3.5 py-2 text-body text-warn-hi">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            {isFr
              ? 'Aucun cours Alva chargé pour cette ligue — clique sur Actualiser en haut à droite pour valoriser la recette.'
              : 'No live Alva prices loaded for this league — click Refresh in the toolbar to price this craft.'}
          </span>
        </div>
      )}

      {/* Live KPI Cards */}
      <div className="grid shrink-0 grid-cols-1 gap-3 lg:grid-cols-3">
        {/* KPI 1: Cost per Attempt */}
        <div className="flex flex-col justify-between gap-2 rounded-lg border border-line bg-surface p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-small font-medium text-ink-3">
              {isFr ? 'Coût / essai' : 'Cost / Try'}
            </span>
            <span className="font-mono-num text-micro text-ink-3">
              {steps.length} {isFr ? 'mat.' : 'mats'} ·{' '}
              {Number.isInteger(totalUnitsPerTry)
                ? formatNumber(totalUnitsPerTry, 0, locale)
                : formatPrice(totalUnitsPerTry)}{' '}
              {isFr ? 'unités' : 'units'}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span
              className={`font-mono-num text-heading font-semibold ${currencyAccentClass(refCurrency)}`}
            >
              {summary.pricedStepCount > 0 ? formatPrice(primaryPerTry) : '—'}
            </span>
            <span className="font-mono-num text-body font-medium text-ink-3">
              {currencyLabel(refCurrency)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-small">
            <span className="rounded bg-inset px-2 py-0.5 text-accent-hi">
              {summary.pricedStepCount > 0 ? formatPrice(summary.perTry.divine) : '—'} Div
            </span>
            <span className="rounded bg-inset px-2 py-0.5 text-ink-2">
              {summary.pricedStepCount > 0 ? formatPrice(summary.perTry.exalted) : '—'} Ex
            </span>
            <span className="rounded bg-inset px-2 py-0.5 text-info-hi">
              {summary.pricedStepCount > 0 ? formatPrice(summary.perTry.chaos) : '—'} Chaos
            </span>
          </div>
          {summary.missingRateCount > 0 && (
            <div className="flex items-center gap-1.5 text-micro text-warn-hi">
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span>
                {isFr
                  ? `${summary.missingRateCount} matériau(x) sans cours live exclu(s)`
                  : `${summary.missingRateCount} material(s) missing live rate`}
              </span>
            </div>
          )}
        </div>

        {/* KPI 2: Expected Total Cost (× avgTries) */}
        <div className="flex flex-col justify-between gap-2 rounded-lg border border-line bg-surface p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-small font-medium text-ink-3">
              {isFr ? 'Coût total attendu' : 'Expected Total Cost'}
            </span>
            <div className="flex items-center gap-1">
              <span className="text-micro text-ink-3">{isFr ? 'Essais' : 'Tries'}</span>
              <button
                type="button"
                disabled={parsedAvgTries <= 1}
                aria-label={isFr ? 'Diminuer les essais' : 'Decrease tries'}
                onClick={() => stepAvgTries(-1)}
                className="nx-btn flex h-6 w-6 items-center justify-center"
              >
                <Minus className="h-3 w-3" />
              </button>
              <input
                type="number"
                min={0.1}
                max={1000}
                step="any"
                value={avgTriesStr}
                onChange={(e) => setAvgTriesStr(e.target.value)}
                onBlur={() => setAvgTriesStr(String(parsedAvgTries))}
                aria-label={isFr ? 'Nombre moyen d’essais' : 'Expected average attempts'}
                className="nx-input nx-no-spin h-6 w-14 px-1.5 text-center font-mono-num text-small font-semibold"
              />
              <button
                type="button"
                aria-label={isFr ? 'Augmenter les essais' : 'Increase tries'}
                onClick={() => stepAvgTries(1)}
                className="nx-btn flex h-6 w-6 items-center justify-center"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          </div>

          <div className="flex items-baseline gap-2">
            <span
              className={`font-mono-num text-heading font-semibold ${currencyAccentClass(refCurrency)}`}
            >
              {summary.pricedStepCount > 0 ? formatPrice(primaryExpected) : '—'}
            </span>
            <span className="font-mono-num text-body font-medium text-ink-3">
              {currencyLabel(refCurrency)}
            </span>
            <span className="font-mono-num text-small text-ink-3">
              (×{formatPrice(summary.avgTries)})
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-small">
              <span className="rounded bg-inset px-2 py-0.5 text-accent-hi">
                {summary.pricedStepCount > 0 ? formatPrice(summary.expectedTotal.divine) : '—'} Div
              </span>
              <span className="rounded bg-inset px-2 py-0.5 text-ink-2">
                {summary.pricedStepCount > 0 ? formatPrice(summary.expectedTotal.exalted) : '—'} Ex
              </span>
              <span className="rounded bg-inset px-2 py-0.5 text-info-hi">
                {summary.pricedStepCount > 0 ? formatPrice(summary.expectedTotal.chaos) : '—'} Chaos
              </span>
            </div>
            <div className="flex items-center gap-1">
              {QUICK_TRY_MULTIPLIERS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setAvgTriesStr(String(n))}
                  className={`rounded px-1.5 py-0.5 font-mono-num text-micro font-medium transition-colors ${
                    Math.abs(parsedAvgTries - n) < 0.001
                      ? 'bg-raised text-accent-hi'
                      : 'bg-inset text-ink-3 hover:text-ink'
                  }`}
                >
                  ×{n}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* KPI 3: Craft vs Buy on Trade2 */}
        <div className="flex flex-col justify-between gap-2 rounded-lg border border-line bg-surface p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-small font-medium text-ink-3">
              {isFr ? 'Craft vs Achat Trade2' : 'Craft vs Buy on Trade2'}
            </span>
            <div className="relative flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                step="any"
                value={buyMarketStr}
                onChange={(e) => setBuyMarketStr(e.target.value)}
                placeholder={isFr ? 'Prix Trade2…' : 'Market price…'}
                aria-label={isFr ? 'Prix d’achat Trade2 en Divine' : 'Trade2 buy price in Divine'}
                className="nx-input nx-no-spin h-7 w-28 pr-6 pl-2 font-mono-num text-small font-semibold placeholder:font-sans placeholder:font-normal placeholder:text-ink-3"
              />
              {buyMarketStr && (
                <button
                  type="button"
                  aria-label={isFr ? 'Effacer le prix marché' : 'Clear market buy price'}
                  onClick={() => setBuyMarketStr('')}
                  className="absolute right-8 text-ink-3 hover:text-ink"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
              <span className="font-mono-num text-small font-semibold text-accent-hi">Div</span>
            </div>
          </div>

          {summary.verdict ? (
            <div
              className={`flex flex-col gap-1 rounded-md border px-3 py-2 ${
                summary.verdict.recommendation === 'craft'
                  ? 'border-gain/40 bg-gain/12 text-gain-hi'
                  : summary.verdict.recommendation === 'buy'
                    ? 'border-loss/40 bg-loss/12 text-loss-hi'
                    : 'border-warn/40 bg-warn/12 text-warn-hi'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-body font-semibold">
                  {summary.verdict.recommendation === 'craft' ? (
                    <TrendingDown className="h-4 w-4 shrink-0" />
                  ) : summary.verdict.recommendation === 'buy' ? (
                    <TrendingUp className="h-4 w-4 shrink-0" />
                  ) : (
                    <Scale className="h-4 w-4 shrink-0" />
                  )}
                  <span>
                    {summary.verdict.recommendation === 'craft'
                      ? isFr
                        ? 'CRAFTER'
                        : 'CRAFT IT'
                      : summary.verdict.recommendation === 'buy'
                        ? isFr
                          ? 'ACHETER SUR TRADE2'
                          : 'BUY ON TRADE2'
                        : isFr
                          ? 'ÉQUIVALENT (±3%)'
                          : 'BREAK-EVEN (±3%)'}
                  </span>
                </span>
                <span className="font-mono-num text-body font-semibold">
                  {summary.verdict.savingsDivine >= 0 ? '+' : ''}
                  {formatPrice(summary.verdict.savingsDivine)} Div (
                  {summary.verdict.savingsPct >= 0 ? '+' : ''}
                  {summary.verdict.savingsPct.toFixed(1)}%)
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-micro text-ink-2">
                <span>
                  {summary.verdict.breakEvenTries !== null
                    ? isFr
                      ? `Rentable jusqu’à ≤ ${formatPrice(summary.verdict.breakEvenTries)} essais`
                      : `Profitable up to ≤ ${formatPrice(summary.verdict.breakEvenTries)} tries`
                    : '—'}
                </span>
                {summary.verdict.buyMarketExalted !== null && (
                  <span className="font-mono-num text-ink-3">
                    {formatPrice(summary.verdict.buyMarketExalted)} Ex
                  </span>
                )}
              </div>
              {summary.missingRateCount > 0 && (
                <div className="text-micro text-warn-hi">
                  {isFr
                    ? 'Comparaison partielle : certains matériaux n’ont pas de cours live.'
                    : 'Partial comparison: unpriced materials are excluded.'}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-1 items-center rounded-md border border-line bg-inset px-3 py-2 text-small text-ink-3">
              {isFr
                ? 'Entre le prix de l’objet fini sur Trade2 (en Div) pour obtenir le verdict instantané Craft vs Achat et le seuil d’essais.'
                : 'Enter the finished item price on Trade2 (in Div) for an instant Craft vs Buy verdict and break-even tries.'}
            </div>
          )}
        </div>
      </div>

      {/* Main Split: Recipe Table + Searchable Material Adder */}
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-hidden lg:flex-row">
        {/* Per-Step Live Price Breakdown Table */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-surface">
          <div className="min-h-0 flex-1 overflow-y-auto">
            {summary.steps.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
                <Hammer className="h-7 w-7 text-ink-3 opacity-60" />
                <div className="text-lead font-medium text-ink-2">
                  {isFr ? 'Aucun matériau dans cette recette' : 'No materials in this recipe'}
                </div>
                <p className="max-w-sm text-body text-ink-3">
                  {isFr
                    ? 'Choisis un preset PoE2 ci-dessus ou ajoute des devises, présages et essences depuis le panneau de droite.'
                    : 'Pick a PoE2 preset above or add live currencies, omens, and essences from the material picker on the right.'}
                </p>
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-body">
                <thead className="sticky top-0 z-10 border-b border-line bg-raised text-small text-ink-3">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">
                      {isFr ? 'Matériau' : 'Material'}
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-center font-medium">
                      {isFr ? 'Qté / essai' : 'Qty / Try'}
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium">
                      {isFr ? 'Unité' : 'Unit'} ({currencyLabel(refCurrency)})
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium">
                      {isFr ? 'Coût / essai' : 'Cost / Try'}
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium">
                      {isFr ? 'Attendu' : 'Expected'} (×{formatPrice(summary.avgTries)})
                    </th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">
                      {isFr ? 'Part' : 'Share'}
                    </th>
                    <th className="px-3 py-2.5 text-right font-medium">
                      {isFr ? 'Actions' : 'Actions'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {summary.steps.map((row) => {
                    const liveItem = liveItemById.get(row.itemId);
                    const catalog = catalogCache(row.itemId);
                    const icon = liveItem?.icon ?? catalog.icon;
                    const label = getLocalizedItemName(liveItem ?? catalog, locale);
                    const category = liveItem?.category ?? catalog.category;
                    const unitInRef = pickCurrencyValue(
                      refCurrency,
                      row.unitDivine,
                      row.unitExalted,
                      row.unitChaos
                    );
                    const perTryInRef = pickCurrencyValue(
                      refCurrency,
                      row.perTryDivine,
                      row.perTryExalted,
                      row.perTryChaos
                    );
                    const expectedInRef = pickCurrencyValue(
                      refCurrency,
                      row.expectedDivine,
                      row.expectedExalted,
                      row.expectedChaos
                    );
                    const draftVal =
                      row.itemId in qtyDrafts ? qtyDrafts[row.itemId] : String(row.quantity);

                    return (
                      <tr key={row.itemId} className="hover:bg-veil">
                        <td className="px-3.5 py-2">
                          <div className="flex min-w-0 items-center gap-2">
                            {icon ? (
                              <img
                                src={icon}
                                alt=""
                                className="h-5 w-5 shrink-0 object-contain"
                                loading="lazy"
                              />
                            ) : (
                              <span className="inline-block h-2 w-2 shrink-0 rotate-45 bg-ink-3" />
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-medium text-ink">{label}</span>
                                {!row.hasRate && (
                                  <span className="shrink-0 rounded border border-warn/40 bg-warn/12 px-1.5 py-0.5 text-micro text-warn-hi">
                                    {isFr ? 'Sans cours' : 'No rate'}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 text-micro text-ink-3">
                                <span>{category}</span>
                                {row.change24hPct !== null && Number.isFinite(row.change24hPct) && (
                                  <span
                                    className={`font-mono-num ${
                                      row.change24hPct >= 0 ? 'text-gain-hi' : 'text-loss-hi'
                                    }`}
                                  >
                                    {row.change24hPct >= 0 ? '+' : ''}
                                    {row.change24hPct.toFixed(1)}%
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-2.5 py-2">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              aria-label={isFr ? 'Réduire quantité' : 'Decrease quantity'}
                              onClick={() => {
                                setQtyDrafts((prev) => {
                                  if (!(row.itemId in prev)) return prev;
                                  const copy = { ...prev };
                                  delete copy[row.itemId];
                                  return copy;
                                });
                                if (row.quantity <= 1) removeStep(row.itemId);
                                else updateStepQty(row.itemId, row.quantity - 1);
                              }}
                              className="nx-btn flex h-6 w-6 items-center justify-center"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <input
                              type="number"
                              min={0.01}
                              max={9999}
                              step="any"
                              value={draftVal}
                              aria-label={
                                isFr ? `Quantité pour ${label}` : `Quantity for ${label}`
                              }
                              onChange={(e) => {
                                const raw = e.target.value;
                                setQtyDrafts((prev) => ({ ...prev, [row.itemId]: raw }));
                                const parsed = Number(raw);
                                if (Number.isFinite(parsed) && parsed > 0) {
                                  updateStepQty(row.itemId, parsed);
                                }
                              }}
                              onBlur={() => {
                                setQtyDrafts((prev) => {
                                  if (!(row.itemId in prev)) return prev;
                                  const copy = { ...prev };
                                  delete copy[row.itemId];
                                  return copy;
                                });
                              }}
                              className="nx-input nx-no-spin h-6 w-14 px-1.5 text-center font-mono-num text-small font-semibold"
                            />
                            <button
                              type="button"
                              aria-label={isFr ? 'Augmenter quantité' : 'Increase quantity'}
                              onClick={() => {
                                setQtyDrafts((prev) => {
                                  if (!(row.itemId in prev)) return prev;
                                  const copy = { ...prev };
                                  delete copy[row.itemId];
                                  return copy;
                                });
                                updateStepQty(row.itemId, row.quantity + 1);
                              }}
                              className="nx-btn flex h-6 w-6 items-center justify-center"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono-num text-ink-2">
                          {formatPrice(unitInRef)}
                        </td>

                        <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono-num font-semibold text-ink">
                          <div>{formatPrice(perTryInRef)}</div>
                          {refCurrency !== 'divine' && row.perTryDivine !== null && (
                            <div className="text-micro font-normal text-ink-3">
                              {formatPrice(row.perTryDivine)} Div
                            </div>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono-num font-semibold text-accent-hi">
                          <div>{formatPrice(expectedInRef)}</div>
                          {refCurrency !== 'divine' && row.expectedDivine !== null && (
                            <div className="text-micro font-normal text-ink-3">
                              {formatPrice(row.expectedDivine)} Div
                            </div>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-3 py-2 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-inset">
                              <div
                                className="h-full rounded-full bg-accent transition-all"
                                style={{ width: `${Math.min(100, Math.max(0, row.sharePct))}%` }}
                              />
                            </div>
                            <span className="w-11 text-right font-mono-num text-small text-ink-2">
                              {row.hasRate ? `${row.sharePct.toFixed(1)}%` : '—'}
                            </span>
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-3 py-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={!row.isListedInMarket}
                              onClick={() => onInspectItem(row.itemId)}
                              title={
                                row.isListedInMarket
                                  ? isFr
                                    ? 'Inspecter ce matériau dans le Marché Alva'
                                    : 'Inspect in Alva Market'
                                  : isFr
                                    ? 'Non coté dans la fenêtre Alva actuelle'
                                    : 'Not listed in current Alva window'
                              }
                              className="nx-btn inline-flex h-7 items-center gap-1 px-2 text-micro text-ink-2 hover:text-accent-hi"
                            >
                              <ArrowUpRight className="h-3.5 w-3.5" />
                              <span className="hidden xl:inline">
                                {isFr ? 'Marché' : 'Market'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => removeStep(row.itemId)}
                              aria-label={isFr ? `Retirer ${label}` : `Remove ${label}`}
                              title={isFr ? 'Retirer de la recette' : 'Remove from recipe'}
                              className="nx-btn flex h-7 w-7 items-center justify-center text-ink-3 hover:text-loss-hi"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Live League & Core Rates Footer */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-bar px-3.5 py-2 text-small text-ink-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-ink-2">{league}</span>
              {overview?.coreRates && (
                <span className="font-mono-num">
                  · 1 Div = {formatPrice(overview.coreRates.exaltedPerDivine)} Ex ·{' '}
                  {formatPrice(overview.coreRates.chaosPerDivine)} Chaos
                </span>
              )}
            </div>
            <div className="font-mono-num text-ink-2">
              {isFr ? 'Total attendu :' : 'Expected:'}{' '}
              <strong className="text-accent-hi">
                {summary.pricedStepCount > 0 ? formatPrice(summary.expectedTotal.divine) : '—'} Div
              </strong>{' '}
              ({summary.pricedStepCount > 0 ? formatPrice(summary.expectedTotal.exalted) : '—'} Ex)
            </div>
          </div>
        </div>

        {/* Searchable Material Adder */}
        <aside className="flex h-72 shrink-0 flex-col overflow-hidden rounded-lg border border-line bg-surface lg:h-auto lg:w-[304px] xl:w-[356px]">
          <div className="flex shrink-0 flex-col gap-2 border-b border-line bg-bar p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-body font-semibold text-ink">
                {isFr ? 'Ajouter un matériau' : 'Add Material'}
              </span>
              <span className="font-mono-num text-micro text-ink-3">
                {steps.length}/{MAX_CRAFT_STEPS} · {overview?.items.length ?? 0}{' '}
                {isFr ? 'cotés' : 'live'}
              </span>
            </div>

            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-ink-3" />
              <input
                type="text"
                value={materialSearch}
                onChange={(e) => setMaterialSearch(e.target.value)}
                placeholder={
                  isFr ? 'Orbe, Présage, Essence…' : 'Orb, Omen, Essence…'
                }
                className="nx-input h-8 w-full pr-7 pl-8 text-body placeholder:text-ink-3"
              />
              {materialSearch && (
                <button
                  type="button"
                  aria-label={isFr ? 'Effacer recherche' : 'Clear search'}
                  onClick={() => setMaterialSearch('')}
                  className="absolute right-2 text-ink-3 hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              value={materialCategory}
              onChange={(e) => setMaterialCategory(e.target.value)}
              aria-label={isFr ? 'Filtrer par catégorie' : 'Filter by category'}
              className="nx-select h-7 w-full px-2 text-small"
            >
              <option value="ALL">
                {isFr ? 'Toutes catégories' : 'All Categories'} ({overview?.items.length ?? 0})
              </option>
              {materialCategories.map(([cat, count]) => (
                <option key={cat} value={cat}>
                  {cat} ({count})
                </option>
              ))}
            </select>
          </div>

          <div className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
            {!overview || overview.items.length === 0 ? (
              <div className="p-6 text-center text-small text-ink-3">
                {isFr
                  ? 'En attente des cours Alva en direct…'
                  : 'Waiting for live Alva market feed…'}
              </div>
            ) : filteredMaterials.length === 0 ? (
              <div className="p-6 text-center text-small text-ink-3">
                {isFr ? 'Aucun matériau trouvé.' : 'No matching materials.'}
              </div>
            ) : (
              filteredMaterials.map((item) => {
                const label = getLocalizedItemName(item, locale);
                const existingQty = stepQtyById.get(item.itemId) ?? 0;
                const priceInRef = pickCurrencyValue(
                  refCurrency,
                  item.priceInDivine,
                  item.priceInExalted,
                  item.priceInChaos
                );
                const disabledAdd = existingQty === 0 && steps.length >= MAX_CRAFT_STEPS;

                return (
                  <div
                    key={item.itemId}
                    className="flex items-center justify-between gap-2 px-3 py-2 transition-colors hover:bg-veil"
                  >
                    <button
                      type="button"
                      disabled={disabledAdd}
                      onClick={() => addMaterial(item.itemId, 1)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:opacity-45"
                    >
                      {item.icon ? (
                        <img
                          src={item.icon}
                          alt=""
                          className="h-5 w-5 shrink-0 object-contain"
                          loading="lazy"
                        />
                      ) : (
                        <span className="inline-block h-2 w-2 shrink-0 rotate-45 bg-ink-3" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-body font-medium text-ink">{label}</span>
                          {existingQty > 0 && (
                            <span className="shrink-0 rounded bg-accent/14 px-1.5 py-0.5 font-mono-num text-micro font-semibold text-accent-hi">
                              ×{existingQty}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 font-mono-num text-micro text-ink-3">
                          <span className={currencyAccentClass(refCurrency)}>
                            {formatPrice(priceInRef)} {currencyLabel(refCurrency)}
                          </span>
                          <span>· {item.category}</span>
                        </div>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={disabledAdd}
                        onClick={() => addMaterial(item.itemId, 1)}
                        title={isFr ? 'Ajouter +1' : 'Add +1'}
                        className="nx-btn flex h-6 items-center px-1.5 font-mono-num text-micro text-ink"
                      >
                        +1
                      </button>
                      <button
                        type="button"
                        disabled={disabledAdd}
                        onClick={() => addMaterial(item.itemId, 5)}
                        title={isFr ? 'Ajouter +5' : 'Add +5'}
                        className="nx-btn flex h-6 items-center px-1.5 font-mono-num text-micro text-ink-2"
                      >
                        +5
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
