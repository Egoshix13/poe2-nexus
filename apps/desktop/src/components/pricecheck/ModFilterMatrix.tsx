import React from 'react';
import { computeSmartMinRoll, type MatchedModFilter } from '@poe2-nexus/shared';
import { modBadgeStyle } from './priceCheckUtils';

interface ModFilterMatrixProps {
  modFilters: MatchedModFilter[];
  exactRollMode: boolean;
  statsCount?: number;
  isFr: boolean;
  maxHeightClass?: string;
  compact?: boolean;
  onUpdateMods: (next: MatchedModFilter[], triggerDelayMs?: number) => void;
  onAutoSelect: () => void;
  onToggleExactMode: (nextExact: boolean, nextMods: MatchedModFilter[]) => void;
}

export const ModFilterMatrix: React.FC<ModFilterMatrixProps> = React.memo(
  ({
    modFilters,
    exactRollMode,
    statsCount,
    isFr,
    maxHeightClass = 'max-h-[172px]',
    compact = true,
    onUpdateMods,
    onAutoSelect,
    onToggleExactMode,
  }) => {
    if (modFilters.length === 0) return null;

    return (
      <div
        className={
          compact
            ? 'border-b border-[rgba(245,240,230,0.08)] bg-[#141412] p-2.5'
            : 'mt-3 space-y-1.5 border-t border-[rgba(245,240,230,0.08)] pt-2.5 text-[11.5px]'
        }
      >
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-[#938e85]">
          <span>
            {isFr ? 'Mods comparés' : 'Active filters'} (
            <b className="font-mono-num text-[#ece9e2]">
              {modFilters.filter((m) => m.enabled && m.statId).length}
            </b>
            <span className="font-mono-num">
              /{modFilters.filter((m) => m.statId).length}
              {statsCount !== undefined ? ` · ${statsCount || '…'} stats` : ''}
            </span>
            )
          </span>
          <div className="flex items-center gap-1 text-[10px]">
            <button
              type="button"
              title={
                isFr
                  ? 'Sélection auto intelligente (profil arme, T1/T2, perfection du roll, fracturé)'
                  : 'Smart auto-select (weapon profile, T1/T2, roll perfection, fractured)'
              }
              onClick={onAutoSelect}
              className="rounded border border-[rgba(245,240,230,0.1)] px-1.5 py-0.5 text-[#b5b0a6] hover:border-[#c99c5e]/50 hover:text-[#ece9e2]"
            >
              Auto
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateMods(modFilters.map((m) => (m.statId ? { ...m, enabled: true } : m)))
              }
              className="rounded border border-[rgba(245,240,230,0.1)] px-1.5 py-0.5 text-[#b5b0a6] hover:border-[#c99c5e]/50 hover:text-[#ece9e2]"
            >
              {isFr ? 'Tout' : 'All'}
            </button>
            <button
              type="button"
              onClick={() => onUpdateMods(modFilters.map((m) => ({ ...m, enabled: false })))}
              className="rounded border border-[rgba(245,240,230,0.1)] px-1.5 py-0.5 text-[#b5b0a6] hover:border-[#d85c5c]/50 hover:text-[#f0a5a5]"
            >
              {isFr ? 'Aucun' : 'None'}
            </button>
            <button
              type="button"
              title={
                isFr
                  ? 'Basculer entre tolérance -15 % (large) et valeur exacte du roll'
                  : 'Toggle between -15% broad min roll and exact item roll'
              }
              onClick={() => {
                const nextExact = !exactRollMode;
                const next = modFilters.map((m) => {
                  if (!m.statId || m.rollValue === null || m.rollValue <= 0) return m;
                  const minVal = nextExact
                    ? m.rollValue
                    : computeSmartMinRoll(m.rollValue, 0.85);
                  return { ...m, min: minVal };
                });
                onToggleExactMode(nextExact, next);
              }}
              className={`rounded border px-1.5 py-0.5 font-mono-num ${
                exactRollMode
                  ? 'border-[#c99c5e]/55 bg-[#c99c5e]/16 text-[#eed49f]'
                  : 'border-[rgba(245,240,230,0.1)] text-[#938e85] hover:text-[#ece9e2]'
              }`}
            >
              {exactRollMode ? 'Exact' : '-15%'}
            </button>
          </div>
        </div>

        <div className={`${maxHeightClass} space-y-1 overflow-y-auto pr-0.5`}>
          {modFilters.map((m, idx) => (
            <div
              key={m.key}
              onClick={() => {
                if (!m.statId) return;
                const next = [...modFilters];
                next[idx] = { ...m, enabled: !m.enabled };
                onUpdateMods(next);
              }}
              className={`flex items-center gap-1.5 rounded-md border px-2 py-1 transition-colors ${
                m.statId ? 'cursor-pointer' : 'cursor-default opacity-70'
              } ${
                m.enabled
                  ? 'border-[#c99c5e]/45 bg-[#c99c5e]/[0.10]'
                  : 'border-[rgba(245,240,230,0.06)] bg-[rgba(245,240,230,0.015)] hover:border-[rgba(245,240,230,0.14)]'
              }`}
            >
              <input
                type="checkbox"
                disabled={!m.statId}
                checked={m.enabled}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => {
                  const next = [...modFilters];
                  next[idx] = { ...m, enabled: e.target.checked };
                  onUpdateMods(next);
                }}
                className="h-3.5 w-3.5 shrink-0 accent-[#c99c5e] disabled:opacity-30"
              />
              <span
                className={`shrink-0 rounded border px-1 font-mono-num text-[9px] uppercase ${
                  m.tier === 1
                    ? 'border-[#c99c5e]/55 bg-[#c99c5e]/18 font-semibold text-[#eed49f]'
                    : m.tier === 2
                      ? 'border-[#6b9bc3]/40 bg-[#6b9bc3]/14 text-[#9bc4e6]'
                      : modBadgeStyle(m.kind)
                }`}
                title={[
                  m.modName ? `${m.modName} (${m.tags?.join(', ') || m.kind})` : m.kind,
                  m.enabled && m.autoReason ? `Auto: ${m.autoReason}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              >
                {m.generation === 'prefix' || m.generation === 'suffix'
                  ? `${m.generation === 'prefix' ? 'P' : 'S'}${m.tier ? `·T${m.tier}` : ''}`
                  : m.tier
                    ? `T${m.tier}`
                    : m.kind.slice(0, 4)}
              </span>
              <span
                title={
                  m.statId
                    ? `${m.text} (${m.statId})`
                    : isFr
                      ? 'Stat affichée (filtre Trade2 indisponible pour cette ligne)'
                      : 'Displayed mod (Trade2 filter unavailable for this line)'
                }
                className={`min-w-0 flex-1 truncate text-[11px] ${
                  m.statId ? 'text-[#ece9e2]' : 'text-[#938e85]'
                }`}
              >
                {m.text}
              </span>
              {m.rollPerfectionPct !== undefined && (
                <div
                  title={`Roll perfection within tier: ${m.rollPerfectionPct}%`}
                  className="flex shrink-0 items-center gap-1"
                >
                  <div className="h-1.5 w-6 overflow-hidden rounded-full bg-[rgba(245,240,230,0.08)]">
                    <div
                      style={{ width: `${m.rollPerfectionPct}%` }}
                      className={`h-full rounded-full ${
                        m.rollPerfectionPct >= 80
                          ? 'bg-[#4eae80]'
                          : m.rollPerfectionPct >= 45
                            ? 'bg-[#d69a47]'
                            : 'bg-[#d85c5c]'
                      }`}
                    />
                  </div>
                  <span
                    className={`w-6 text-right font-mono-num text-[9px] ${
                      m.rollPerfectionPct >= 80
                        ? 'text-[#7fd1a8]'
                        : m.rollPerfectionPct >= 45
                          ? 'text-[#938e85]'
                          : 'text-[#f0a5a5]'
                    }`}
                  >
                    {m.rollPerfectionPct}%
                  </span>
                </div>
              )}
              {m.statId && m.rollValue !== null && (
                <div
                  className="flex shrink-0 items-center gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="number"
                    step="any"
                    value={m.min ?? ''}
                    placeholder="min"
                    title={
                      m.negated
                        ? isFr
                          ? 'Réduction minimale (inversée automatiquement · clic droit pour vider)'
                          : 'Minimum reduction (auto-inverted · right-click to clear)'
                        : isFr
                          ? 'Valeur min (clic droit pour vider)'
                          : 'Min roll (right-click to clear)'
                    }
                    onContextMenu={(e) => {
                      e.preventDefault();
                      const next = [...modFilters];
                      next[idx] = { ...m, min: undefined, enabled: true };
                      onUpdateMods(next);
                    }}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const parsedVal = raw === '' ? undefined : Number(raw);
                      const val =
                        parsedVal !== undefined && Number.isFinite(parsedVal)
                          ? parsedVal
                          : undefined;
                      const next = [...modFilters];
                      next[idx] = { ...m, min: val, enabled: true };
                      onUpdateMods(next, 550);
                    }}
                    className="nx-input h-5.5 w-11 px-1 text-right font-mono-num text-[10px] text-[#ece9e2]"
                  />
                  <input
                    type="number"
                    step="any"
                    value={m.max ?? ''}
                    placeholder="max"
                    title={
                      m.negated
                        ? isFr
                          ? 'Réduction maximale (inversée automatiquement · clic droit pour vider)'
                          : 'Maximum reduction (auto-inverted · right-click to clear)'
                        : isFr
                          ? 'Valeur max (clic droit pour vider)'
                          : 'Max roll (right-click to clear)'
                    }
                    onContextMenu={(e) => {
                      e.preventDefault();
                      const next = [...modFilters];
                      next[idx] = { ...m, max: undefined, enabled: true };
                      onUpdateMods(next);
                    }}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const parsedVal = raw === '' ? undefined : Number(raw);
                      const val =
                        parsedVal !== undefined && Number.isFinite(parsedVal)
                          ? parsedVal
                          : undefined;
                      const next = [...modFilters];
                      next[idx] = { ...m, max: val, enabled: true };
                      onUpdateMods(next, 550);
                    }}
                    className="nx-input h-5.5 w-10 px-1 text-right font-mono-num text-[10px] text-[#b5b0a6] placeholder:text-[#747068]"
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }
);
