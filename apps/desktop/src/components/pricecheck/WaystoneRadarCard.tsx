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
            ? 'border-loss/35 bg-loss/10'
            : waystoneEval.verdict === 'caution'
              ? 'border-warn/35 bg-warn/10'
              : 'border-gain/30 bg-gain/10'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`flex items-center gap-1.5 text-body font-semibold ${
              waystoneEval.verdict === 'rippy'
                ? 'text-loss-hi'
                : waystoneEval.verdict === 'caution'
                  ? 'text-warn-hi'
                  : 'text-gain-hi'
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

          <div className="flex items-center gap-1 font-mono-num text-micro">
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
                    ? 'border-accent/55 bg-accent/18 text-accent-hi'
                    : 'border-line text-ink-3 hover:text-ink'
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
          <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono-num text-small">
            {waystoneEval.juice.tier !== undefined && (
              <span className="rounded border border-accent/35 bg-ground/70 px-1.5 py-0.5 text-accent-hi">
                T{waystoneEval.juice.tier}
              </span>
            )}
            {waystoneEval.juice.waystoneDropPct !== undefined && (
              <span className="rounded border border-gain/35 bg-ground/70 px-1.5 py-0.5 text-gain-hi">
                WS +{waystoneEval.juice.waystoneDropPct}%
              </span>
            )}
            {waystoneEval.juice.itemRarityPct !== undefined && (
              <span className="rounded border border-warn/35 bg-ground/70 px-1.5 py-0.5 text-warn-hi">
                Rarity +{waystoneEval.juice.itemRarityPct}%
              </span>
            )}
            {waystoneEval.juice.packSizePct !== undefined && (
              <span className="rounded border border-info/35 bg-ground/70 px-1.5 py-0.5 text-info-hi">
                Pack +{waystoneEval.juice.packSizePct}%
              </span>
            )}
          </div>
        )}

        {(waystoneEval.fatalHits.length > 0 || waystoneEval.warnHits.length > 0) && (
          <div className="mt-1.5 flex flex-wrap gap-1 text-small">
            {waystoneEval.fatalHits.map((h) => (
              <span
                key={h.modId}
                className="rounded border border-loss/50 bg-loss/18 px-1.5 py-0.5 font-medium text-loss-hi"
              >
                {isFr ? h.labelFr : h.labelEn}
              </span>
            ))}
            {waystoneEval.warnHits.map((h) => (
              <span
                key={h.modId}
                className="rounded border border-warn/45 bg-warn/15 px-1.5 py-0.5 text-warn-hi"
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
