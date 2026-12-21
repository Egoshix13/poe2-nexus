import React from 'react';
import type { ItemCraftPlan } from '@poe2-nexus/shared';

interface CraftAdvisorDrawerProps {
  craftPlan: ItemCraftPlan;
  isFr: boolean;
  rowBgClass?: string;
}

export const CraftAdvisorDrawer: React.FC<CraftAdvisorDrawerProps> = React.memo(
  ({ craftPlan, isFr, rowBgClass = 'bg-[#111110]/70' }) => {
    if (craftPlan.steps.length === 0) return null;
    return (
      <div className="mt-1.5 max-h-[124px] space-y-1 overflow-y-auto border-t border-[rgba(245,240,230,0.08)] pt-1.5 pr-0.5 font-mono-num text-[9.5px]">
        {(craftPlan.marketCompareEn || craftPlan.marketCompareFr) && (
          <div className="text-[9.5px] font-medium text-[#eed49f]">
            {isFr ? craftPlan.marketCompareFr : craftPlan.marketCompareEn}
          </div>
        )}
        {craftPlan.steps.map((st) => (
          <div
            key={st.id}
            className={`flex items-start justify-between gap-2 rounded border border-[rgba(245,240,230,0.06)] px-2 py-1 ${rowBgClass}`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-sans text-[10px] font-medium text-[#ece9e2]">
                <span className="truncate">{isFr ? st.titleFr : st.titleEn}</span>
                {st.recommended && (
                  <span className="shrink-0 rounded bg-[#4eae80]/16 px-1 py-0.2 font-mono-num text-[8.5px] text-[#7fd1a8]">
                    {isFr ? 'OK' : 'BEST'}
                  </span>
                )}
              </div>
              <div className="truncate font-sans text-[9.5px] text-[#938e85]">
                {isFr ? st.detailFr : st.detailEn}
              </div>
            </div>
            <span className="shrink-0 font-semibold text-[#eed49f]">{st.currencySummary}</span>
          </div>
        ))}
      </div>
    );
  }
);
