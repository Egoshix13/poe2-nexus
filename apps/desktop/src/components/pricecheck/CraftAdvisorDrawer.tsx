import React from 'react';
import type { ItemCraftPlan } from '@poe2-nexus/shared';

interface CraftAdvisorDrawerProps {
  craftPlan: ItemCraftPlan;
  isFr: boolean;
  rowBgClass?: string;
}

export const CraftAdvisorDrawer: React.FC<CraftAdvisorDrawerProps> = React.memo(
  ({ craftPlan, isFr, rowBgClass = 'bg-ground/70' }) => {
    if (craftPlan.steps.length === 0) return null;
    return (
      <div className="mt-1.5 max-h-[124px] space-y-1 overflow-y-auto border-t border-line pt-1.5 pr-0.5 font-mono-num text-micro">
        {(craftPlan.marketCompareEn || craftPlan.marketCompareFr) && (
          <div className="text-micro font-medium text-accent-hi">
            {isFr ? craftPlan.marketCompareFr : craftPlan.marketCompareEn}
          </div>
        )}
        {craftPlan.steps.map((st) => (
          <div
            key={st.id}
            className={`flex items-start justify-between gap-2 rounded border border-line px-2 py-1 ${rowBgClass}`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-sans text-small font-medium text-ink">
                <span className="truncate">{isFr ? st.titleFr : st.titleEn}</span>
                {st.recommended && (
                  <span className="shrink-0 rounded bg-gain/16 px-1 py-0.5 font-mono-num text-micro text-gain-hi">
                    {isFr ? 'OK' : 'BEST'}
                  </span>
                )}
              </div>
              <div className="truncate font-sans text-micro text-ink-3">
                {isFr ? st.detailFr : st.detailEn}
              </div>
            </div>
            <span className="shrink-0 font-semibold text-accent-hi">{st.currencySummary}</span>
          </div>
        ))}
      </div>
    );
  }
);
