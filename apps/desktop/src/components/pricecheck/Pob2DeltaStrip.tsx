import React from 'react';
import type {
  ParsedClipboardItem,
  Pob2BuildDetail,
  Pob2ComparisonResult,
  Pob2SlotComparison,
  TranslatedPob2ItemResult,
} from '@poe2-nexus/shared';
import { Check, RefreshCw } from 'lucide-react';

interface Pob2DeltaStripProps {
  parsed: ParsedClipboardItem;
  pob2Loading: boolean;
  pob2Result: Pob2ComparisonResult | null;
  activePob2Slot: Pob2SlotComparison | null;
  pob2ActiveBuild: Pob2BuildDetail | null;
  pob2Translation: TranslatedPob2ItemResult | null;
  statIndexLoaded: boolean;
  pob2Equipping: boolean;
  pob2EquippedFlash: string | null;
  pob2EquipError: string | null;
  isFr: boolean;
  onSelectSlot: (slot: string) => void;
  onEquipSlot: (slot: string) => void;
}

export const Pob2DeltaStrip: React.FC<Pob2DeltaStripProps> = React.memo(
  ({
    parsed,
    pob2Loading,
    pob2Result,
    activePob2Slot,
    pob2ActiveBuild,
    pob2Translation,
    statIndexLoaded,
    pob2Equipping,
    pob2EquippedFlash,
    pob2EquipError,
    isFr,
    onSelectSlot,
    onEquipSlot,
  }) => {
    if (!pob2Loading && !pob2Result) return null;

    if (pob2Loading) {
      return (
        <div className="mt-2 rounded-md border border-[rgba(245,240,230,0.09)] bg-[#111110]/75 px-2.5 py-1.5 font-mono-num text-[10px]">
          <div className="flex items-center gap-1.5 text-[#938e85]">
            <RefreshCw className="h-3 w-3 animate-spin text-[#c99c5e]" />
            <span>{isFr ? 'Calcul PoB2 headless…' : 'Calculating PoB2 delta…'}</span>
          </div>
        </div>
      );
    }

    if (pob2Result && pob2Result.ok && activePob2Slot) {
      const deltaParts: Array<{ label: string; val: number; fmt: string }> = [];
      if (Math.abs(activePob2Slot.dpsDeltaPct) >= 0.1) {
        deltaParts.push({
          label: 'DPS',
          val: activePob2Slot.dpsDeltaPct,
          fmt: `${activePob2Slot.dpsDeltaPct > 0 ? '+' : ''}${activePob2Slot.dpsDeltaPct}%`,
        });
      }
      if (Math.abs(activePob2Slot.ehpDelta) >= 1) {
        deltaParts.push({
          label: 'EHP',
          val: activePob2Slot.ehpDelta,
          fmt: `${activePob2Slot.ehpDelta > 0 ? '+' : ''}${Math.round(activePob2Slot.ehpDelta)}${
            activePob2Slot.ehpDeltaPct !== 0
              ? ` (${activePob2Slot.ehpDeltaPct > 0 ? '+' : ''}${activePob2Slot.ehpDeltaPct}%)`
              : ''
          }`,
        });
      }
      if (activePob2Slot.lifeDelta !== 0) {
        deltaParts.push({
          label: 'HP',
          val: activePob2Slot.lifeDelta,
          fmt: `${activePob2Slot.lifeDelta > 0 ? '+' : ''}${activePob2Slot.lifeDelta}`,
        });
      }
      if (activePob2Slot.esDelta !== 0) {
        deltaParts.push({
          label: 'ES',
          val: activePob2Slot.esDelta,
          fmt: `${activePob2Slot.esDelta > 0 ? '+' : ''}${activePob2Slot.esDelta}`,
        });
      }
      if (activePob2Slot.fireResDelta !== 0) {
        deltaParts.push({
          label: 'F',
          val: activePob2Slot.fireResDelta,
          fmt: `${activePob2Slot.fireResDelta > 0 ? '+' : ''}${activePob2Slot.fireResDelta}%`,
        });
      }
      if (activePob2Slot.coldResDelta !== 0) {
        deltaParts.push({
          label: 'C',
          val: activePob2Slot.coldResDelta,
          fmt: `${activePob2Slot.coldResDelta > 0 ? '+' : ''}${activePob2Slot.coldResDelta}%`,
        });
      }
      if (activePob2Slot.lightningResDelta !== 0) {
        deltaParts.push({
          label: 'L',
          val: activePob2Slot.lightningResDelta,
          fmt: `${activePob2Slot.lightningResDelta > 0 ? '+' : ''}${activePob2Slot.lightningResDelta}%`,
        });
      }
      if (activePob2Slot.chaosResDelta !== 0) {
        deltaParts.push({
          label: 'Ch',
          val: activePob2Slot.chaosResDelta,
          fmt: `${activePob2Slot.chaosResDelta > 0 ? '+' : ''}${activePob2Slot.chaosResDelta}%`,
        });
      }
      const wsTag =
        pob2Result.weaponSet === 3
          ? 'WS III'
          : pob2Result.weaponSet === 2
            ? 'WS II'
            : pob2Result.weaponSet === 1
              ? 'WS I'
              : '';

      return (
        <div className="mt-2 rounded-md border border-[rgba(245,240,230,0.09)] bg-[#111110]/75 px-2.5 py-1.5 font-mono-num text-[10px]">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1">
                <span
                  title={
                    pob2ActiveBuild
                      ? isFr
                        ? `Build actif : ${pob2ActiveBuild.name} (Lv ${pob2ActiveBuild.level}) — modifiable dans Build Planner → PoB2 Audit`
                        : `Active build: ${pob2ActiveBuild.name} (Lv ${pob2ActiveBuild.level}) — switch in Build Planner → PoB2 Audit`
                      : undefined
                  }
                  className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                    activePob2Slot.verdict === 'upgrade'
                      ? 'border-[#4eae80]/40 bg-[#4eae80]/15 text-[#7fd1a8]'
                      : activePob2Slot.verdict === 'downgrade'
                        ? 'border-[#d85c5c]/40 bg-[#d85c5c]/15 text-[#f0a5a5]'
                        : 'border-[rgba(245,240,230,0.12)] bg-[rgba(245,240,230,0.04)] text-[#b5b0a6]'
                  }`}
                >
                  {pob2Result.source === 'pob2_headless' ? 'PoB2' : 'Est.'}
                  {wsTag ? ` · ${wsTag}` : ''}
                </span>
                {pob2Result.source === 'pob2_headless' &&
                  parsed.clientLocale !== 'en' &&
                  pob2Translation?.verified && (
                    <span
                      title={
                        isFr
                          ? `Traduction déterministe ${parsed.clientLocale.toUpperCase()}→EN vérifiée (${pob2Translation.matchedMods}/${pob2Translation.totalMods} mods, 0 LLM)`
                          : `Verified deterministic ${parsed.clientLocale.toUpperCase()}→EN translation (${pob2Translation.matchedMods}/${pob2Translation.totalMods} mods, 0 LLM)`
                      }
                      className="rounded border border-[#6b9bc3]/35 bg-[#6b9bc3]/12 px-1 py-0.5 font-mono-num text-[9px] font-medium text-[#9bc4e6]"
                    >
                      {parsed.clientLocale.toUpperCase()}→EN
                    </span>
                  )}
                {(pob2Result.buildName || pob2ActiveBuild?.name) && (
                  <span
                    title={pob2Result.buildName || pob2ActiveBuild?.name}
                    className="max-w-[120px] truncate rounded border border-[rgba(245,240,230,0.08)] bg-[#1a1a18] px-1.5 py-0.5 font-sans text-[9.5px] text-[#938e85]"
                  >
                    {pob2Result.buildName || pob2ActiveBuild?.name}
                  </span>
                )}
                {pob2Result.slots.length > 1 ? (
                  pob2Result.slots.map((sl) => (
                    <button
                      key={sl.slot}
                      type="button"
                      onClick={() => onSelectSlot(sl.slot)}
                      className={`rounded border px-1.5 py-0.5 text-[9.5px] transition-colors ${
                        sl.slot === activePob2Slot.slot
                          ? 'border-[#c99c5e]/55 bg-[#c99c5e]/16 text-[#eed49f]'
                          : 'border-[rgba(245,240,230,0.08)] text-[#938e85] hover:text-[#ece9e2]'
                      }`}
                    >
                      {sl.slot}
                    </button>
                  ))
                ) : (
                  <span className="text-[#b5b0a6]">{activePob2Slot.slot}</span>
                )}
              </div>

              <button
                type="button"
                disabled={
                  pob2Equipping || (parsed.clientLocale !== 'en' && !pob2Translation?.verified)
                }
                title={
                  parsed.clientLocale !== 'en' && !pob2Translation?.verified
                    ? statIndexLoaded && pob2Translation?.reason
                      ? pob2Translation.reason
                      : isFr
                        ? 'Traduction déterministe EN en attente du dictionnaire GGG Trade2'
                        : 'Waiting for GGG Trade2 stat dictionary to translate item to EN'
                    : parsed.clientLocale !== 'en'
                      ? isFr
                        ? `Équiper localement via traduction vérifiée ${parsed.clientLocale.toUpperCase()}→EN`
                        : `Equip locally using verified ${parsed.clientLocale.toUpperCase()}→EN translation`
                      : undefined
                }
                onClick={() => onEquipSlot(activePob2Slot.slot)}
                className="flex shrink-0 items-center gap-1 rounded border border-[#c99c5e]/45 bg-[#c99c5e]/14 px-1.5 py-0.5 text-[9.5px] font-medium text-[#e5c799] transition-colors hover:bg-[#c99c5e]/22 disabled:opacity-45"
              >
                {pob2EquippedFlash === activePob2Slot.slot ? (
                  <>
                    <Check className="h-2.5 w-2.5 text-[#7fd1a8]" />
                    {isFr ? 'Équipé' : 'Saved'}
                  </>
                ) : isFr ? (
                  `Équiper (${activePob2Slot.slot})`
                ) : (
                  `Equip (${activePob2Slot.slot})`
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              {deltaParts.length === 0 ? (
                <span className="text-[#938e85]">
                  {isFr ? 'Équivalent au slot équipé' : 'No delta vs equipped slot'}
                </span>
              ) : (
                deltaParts.map((dp) => (
                  <span
                    key={dp.label}
                    className={
                      dp.val > 0 ? 'font-semibold text-[#7fd1a8]' : 'font-semibold text-[#f0a5a5]'
                    }
                  >
                    {dp.fmt} {dp.label}
                  </span>
                ))
              )}
              {pob2Result.unsupportedMods.length > 0 && (
                <span
                  title={pob2Result.unsupportedMods.join('\n')}
                  className="text-[#ecc280]/85"
                >
                  ({pob2Result.unsupportedMods.length} uncalc)
                </span>
              )}
            </div>
            {pob2EquipError && (
              <div className="text-[9.5px] text-[#f0a5a5]">{pob2EquipError}</div>
            )}
          </div>
        </div>
      );
    }

    if (pob2Result?.reason) {
      return (
        <div className="mt-2 rounded-md border border-[rgba(245,240,230,0.09)] bg-[#111110]/75 px-2.5 py-1.5 font-mono-num text-[10px]">
          <div className="truncate text-[10px] text-[#938e85]" title={pob2Result.reason}>
            PoB2: {pob2Result.reason}
          </div>
        </div>
      );
    }

    return null;
  }
);
