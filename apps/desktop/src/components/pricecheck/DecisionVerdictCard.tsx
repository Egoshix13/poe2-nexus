import React from 'react';
import type {
  ItemCraftPlan,
  ItemDecisionVerdict,
  WeightedSlotUpgradeQueryResult,
} from '@poe2-nexus/shared';
import { ArrowUpRight, Hammer } from 'lucide-react';
import { openPoeUrl } from '../../lib/bridge';
import { CraftAdvisorDrawer } from './CraftAdvisorDrawer';
import { verdictStyle } from './priceCheckUtils';

interface DecisionVerdictCardProps {
  decisionVerdict: ItemDecisionVerdict | null;
  craftPlan: ItemCraftPlan | null;
  slotWeightedUpgrade: WeightedSlotUpgradeQueryResult | null;
  craftDrawerOpen: boolean;
  onToggleCraftDrawer: () => void;
  isFr: boolean;
}

export const DecisionVerdictCard: React.FC<DecisionVerdictCardProps> = React.memo(
  ({
    decisionVerdict,
    craftPlan,
    slotWeightedUpgrade,
    craftDrawerOpen,
    onToggleCraftDrawer,
    isFr,
  }) => {
    const cheapestLabel =
      craftPlan && craftPlan.cheapestRecommendedExalted !== null
        ? ` · ${
            craftPlan.cheapestRecommendedDivine !== null &&
            craftPlan.cheapestRecommendedDivine >= 0.85
              ? `${craftPlan.cheapestRecommendedDivine.toFixed(1)}D`
              : `${Math.round(craftPlan.cheapestRecommendedExalted)}E`
          }`
        : '';

    const topWeightHint = slotWeightedUpgrade
      ? slotWeightedUpgrade.topWeights
          .slice(0, 3)
          .map((w) => (isFr ? w.labelFr : w.labelEn))
          .join(', ')
      : '';

    if (decisionVerdict) {
      const vs = verdictStyle(decisionVerdict.action);
      const craftHint = isFr ? decisionVerdict.craftHintFr : decisionVerdict.craftHintEn;
      return (
        <div className={`mt-2 rounded-md border px-2.5 py-1.5 ${vs.box}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className={`shrink-0 rounded border px-1.5 py-0.5 font-mono-num text-micro font-bold tracking-[0.04em] ${vs.badge}`}
              >
                {isFr ? decisionVerdict.badgeFr : decisionVerdict.badgeEn}
              </span>
              <span className={`truncate text-small font-medium ${vs.headline}`}>
                {isFr ? decisionVerdict.headlineFr : decisionVerdict.headlineEn}
              </span>
            </div>
            {slotWeightedUpgrade && (
              <button
                type="button"
                onClick={() => void openPoeUrl(slotWeightedUpgrade.tradeSearchUrl).catch(() => {})}
                title={
                  isFr
                    ? `Trade2 Weighted Sum (${slotWeightedUpgrade.usedLiveWeights ? 'Live PoB2' : 'Est.'}) · Top : ${topWeightHint} · ≤ ${slotWeightedUpgrade.budgetDivine} Div`
                    : `Trade2 Weighted Sum (${slotWeightedUpgrade.usedLiveWeights ? 'Live PoB2' : 'Est.'}) · Top: ${topWeightHint} · ≤ ${slotWeightedUpgrade.budgetDivine} Div`
                }
                className="flex shrink-0 items-center gap-0.5 rounded border border-accent/45 bg-ground/70 px-1.5 py-0.5 font-mono-num text-micro font-medium text-accent-hi transition-colors hover:border-accent/75 hover:bg-accent/16"
              >
                <span>Weighted ≤{slotWeightedUpgrade.budgetDivine}D</span>
                <ArrowUpRight className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
          {(craftHint || craftPlan) && (
            <div className="mt-1 flex items-center justify-between gap-2 font-mono-num text-micro text-info-hi">
              <div className="flex min-w-0 items-center gap-1">
                <Hammer className="h-2.5 w-2.5 shrink-0 text-info" />
                <span className="truncate">
                  {craftHint || (isFr ? craftPlan?.headlineFr : craftPlan?.headlineEn)}
                </span>
              </div>
              {craftPlan && craftPlan.steps.length > 0 && (
                <button
                  type="button"
                  onClick={onToggleCraftDrawer}
                  className={`shrink-0 rounded border px-1.5 py-0.5 text-micro font-medium transition-colors ${
                    craftDrawerOpen
                      ? 'border-info/60 bg-info/20 text-info-hi'
                      : 'border-info/35 bg-ground/70 text-info-hi hover:border-info/60'
                  }`}
                >
                  {isFr ? 'Coûts Alva' : 'Craft Alva'}
                  {cheapestLabel}
                </button>
              )}
            </div>
          )}
          {craftDrawerOpen && craftPlan && (
            <CraftAdvisorDrawer craftPlan={craftPlan} isFr={isFr} />
          )}
        </div>
      );
    }

    if (!craftPlan && !slotWeightedUpgrade) return null;

    return (
      <div className="mt-2 rounded-md border border-line bg-ground/75 px-2.5 py-1.5">
        <div className="flex items-center justify-between gap-2 font-mono-num text-micro text-info-hi">
          <div className="flex min-w-0 items-center gap-1">
            {craftPlan && <Hammer className="h-2.5 w-2.5 shrink-0 text-info" />}
            <span className="truncate">
              {craftPlan
                ? isFr
                  ? craftPlan.headlineFr
                  : craftPlan.headlineEn
                : isFr
                  ? 'Recherche Trade2 pondérée PoB2'
                  : 'PoB2 Weighted Trade2 Upgrade'}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {craftPlan && craftPlan.steps.length > 0 && (
              <button
                type="button"
                onClick={onToggleCraftDrawer}
                className={`rounded border px-1.5 py-0.5 text-micro font-medium transition-colors ${
                  craftDrawerOpen
                    ? 'border-info/60 bg-info/20 text-info-hi'
                    : 'border-info/35 bg-ground/70 text-info-hi hover:border-info/60'
                }`}
              >
                {isFr ? 'Coûts Alva' : 'Craft Alva'}
                {cheapestLabel}
              </button>
            )}
            {slotWeightedUpgrade && (
              <button
                type="button"
                onClick={() => void openPoeUrl(slotWeightedUpgrade.tradeSearchUrl).catch(() => {})}
                className="flex items-center gap-0.5 rounded border border-accent/45 bg-ground/70 px-1.5 py-0.5 text-micro font-medium text-accent-hi hover:border-accent/75"
              >
                <span>Weighted ≤{slotWeightedUpgrade.budgetDivine}D</span>
                <ArrowUpRight className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        </div>
        {craftDrawerOpen && craftPlan && (
          <CraftAdvisorDrawer craftPlan={craftPlan} isFr={isFr} rowBgClass="bg-inset" />
        )}
      </div>
    );
  }
);
