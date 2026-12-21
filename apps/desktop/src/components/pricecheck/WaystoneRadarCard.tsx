import React from 'react';
import {
  BUILD_ARCHETYPES,
  getDefaultFatalIdsForArchetype,
  type BuildArchetypeId,
  type WaystoneEvaluation,
} from '@poe2-nexus/shared';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { saveWaystoneProfile, type SavedWaystoneProfile } from '../../lib/waystoneProfile';

interface WaystoneRadarCardProps {
  waystoneEval: WaystoneEvaluation;
  waystoneProfile: SavedWaystoneProfile;
  onChangeProfile: (next: SavedWaystoneProfile) => void;
  sourceTag: 'popup' | 'main';
  isFr: boolean;
  rounded?: boolean;
}

export const WaystoneRadarCard: React.FC<WaystoneRadarCardProps> = React.memo(
  ({ waystoneEval, waystoneProfile, onChangeProfile, sourceTag, isFr, rounded = false }) => {
    if (!waystoneEval.isWaystone) return null;

    return (
      <div
        className={`shrink-0 ${rounded ? 'rounded-lg border' : 'border-b'} px-3 py-2 ${
          waystoneEval.verdict === 'rippy'
            ? 'border-[#d85c5c]/35 bg-[#d85c5c]/10'
            : waystoneEval.verdict === 'caution'
              ? 'border-[#d69a47]/35 bg-[#d69a47]/10'
              : 'border-[#4eae80]/30 bg-[#4eae80]/10'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`flex items-center gap-1.5 text-[11px] font-semibold ${
              waystoneEval.verdict === 'rippy'
                ? 'text-[#f0a5a5]'
                : waystoneEval.verdict === 'caution'
                  ? 'text-[#ecc280]'
                  : 'text-[#7fd1a8]'
            }`}
          >
            {waystoneEval.verdict === 'safe' ? (
              <ShieldCheck className="h-3.5 w-3.5" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5" />
            )}
            {waystoneEval.verdict === 'rippy'
              ? isFr
                ? `Dangereux — ${waystoneEval.fatalHits.length} mod(s) mortel(s)`
                : `Rippy — ${waystoneEval.fatalHits.length} fatal mod(s)`
              : waystoneEval.verdict === 'caution'
                ? isFr
                  ? `Prudence (${waystoneEval.safetyScore}/100)`
                  : `Caution (${waystoneEval.safetyScore}/100)`
                : isFr
                  ? `Safe à run (${waystoneEval.safetyScore}/100)`
                  : `Safe to run (${waystoneEval.safetyScore}/100)`}
          </span>

          <div className="flex items-center gap-1 font-mono-num text-[9.5px]">
            {BUILD_ARCHETYPES.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  const next: SavedWaystoneProfile = {
                    archetype: a.id as BuildArchetypeId,
                    fatalModIds: getDefaultFatalIdsForArchetype(a.id),
                  };
                  onChangeProfile(next);
                  saveWaystoneProfile(next, sourceTag);
                }}
                className={`rounded border px-1.5 py-0.5 transition-colors ${
                  waystoneProfile.archetype === a.id
                    ? 'border-[#c99c5e]/55 bg-[#c99c5e]/18 text-[#eed49f]'
                    : 'border-[rgba(245,240,230,0.09)] text-[#938e85] hover:text-[#ece9e2]'
                }`}
              >
                {a.short}
              </button>
            ))}
          </div>
        </div>

        {(waystoneEval.juice.waystoneDropPct ||
          waystoneEval.juice.itemRarityPct ||
          waystoneEval.juice.packSizePct ||
          waystoneEval.juice.tier) && (
          <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono-num text-[10px]">
            {waystoneEval.juice.tier !== undefined && (
              <span className="rounded border border-[#c99c5e]/35 bg-[#111110]/70 px-1.5 py-0.5 text-[#eed49f]">
                T{waystoneEval.juice.tier}
              </span>
            )}
            {waystoneEval.juice.waystoneDropPct !== undefined && (
              <span className="rounded border border-[#4eae80]/35 bg-[#111110]/70 px-1.5 py-0.5 text-[#7fd1a8]">
                WS +{waystoneEval.juice.waystoneDropPct}%
              </span>
            )}
            {waystoneEval.juice.itemRarityPct !== undefined && (
              <span className="rounded border border-[#d69a47]/35 bg-[#111110]/70 px-1.5 py-0.5 text-[#ecc280]">
                Rarity +{waystoneEval.juice.itemRarityPct}%
              </span>
            )}
            {waystoneEval.juice.packSizePct !== undefined && (
              <span className="rounded border border-[#6b9bc3]/35 bg-[#111110]/70 px-1.5 py-0.5 text-[#9bc4e6]">
                Pack +{waystoneEval.juice.packSizePct}%
              </span>
            )}
          </div>
        )}

        {(waystoneEval.fatalHits.length > 0 || waystoneEval.warnHits.length > 0) && (
          <div className="mt-1.5 flex flex-wrap gap-1 text-[10px]">
            {waystoneEval.fatalHits.map((h) => (
              <span
                key={h.modId}
                className="rounded border border-[#d85c5c]/50 bg-[#d85c5c]/18 px-1.5 py-0.5 font-medium text-[#f2b3b3]"
              >
                {isFr ? h.labelFr : h.labelEn}
              </span>
            ))}
            {waystoneEval.warnHits.map((h) => (
              <span
                key={h.modId}
                className="rounded border border-[#d69a47]/45 bg-[#d69a47]/15 px-1.5 py-0.5 text-[#ecc280]"
              >
                {isFr ? h.labelFr : h.labelEn}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }
);
