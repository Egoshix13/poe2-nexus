import React, { useState } from 'react';
import { computeSmartMinRoll, type MatchedModFilter } from '@poe2-nexus/shared';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { modBadgeStyle } from './priceCheckUtils';

interface ModFilterMatrixProps {
  modFilters: MatchedModFilter[];
  exactRollMode: boolean;
  statsCount?: number;
  hasPob2Weights?: boolean;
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
    hasPob2Weights = false,
    isFr,
    maxHeightClass = 'max-h-[172px]',
    compact = true,
    onUpdateMods,
    onAutoSelect,
    onToggleExactMode,
  }) => {
    const [showUnmapped, setShowUnmapped] = useState(false);

    if (modFilters.length === 0) return null;

    const filterableEntries: Array<{ mod: MatchedModFilter; idx: number }> = [];
    const unmappedEntries: Array<{ mod: MatchedModFilter; idx: number }> = [];
    for (let i = 0; i < modFilters.length; i++) {
      const m = modFilters[i];
      if (m.statId) filterableEntries.push({ mod: m, idx: i });
      else unmappedEntries.push({ mod: m, idx: i });
    }

    const renderModRow = (m: MatchedModFilter, idx: number) => (
      <div
        key={m.key}
        onClick={() => {
          if (!m.statId) return;
          const next = [...modFilters];
          next[idx] = { ...m, enabled: !m.enabled };
          onUpdateMods(next);
        }}
        className={`flex items-center gap-1.5 rounded-md border px-2 py-1 transition-colors ${
          m.statId ? 'cursor-pointer' : 'cursor-default opacity-65'
        } ${
          m.enabled
            ? 'border-accent/45 bg-accent/[0.10]'
            : 'border-line bg-veil hover:border-line-strong'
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
          className="shrink-0 disabled:opacity-30"
        />
        <span
          className={`shrink-0 rounded border px-1 font-mono-num text-micro ${
            m.tier === 1
              ? 'border-accent/55 bg-accent/18 font-semibold text-accent-hi'
              : m.tier === 2
                ? 'border-info/40 bg-info/14 text-info-hi'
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
          className={`min-w-0 flex-1 truncate text-body ${
            m.statId ? 'text-ink' : 'text-ink-3'
          }`}
        >
          {m.text}
        </span>
        {m.pob2WeightPct !== undefined && m.pob2WeightPct >= 0.3 && (
          <span
            title={
              isFr
                ? `Poids PoB2 estimé pour le build actif : +${m.pob2WeightPct}%`
                : `Estimated PoB2 impact for active build: +${m.pob2WeightPct}%`
            }
            className="shrink-0 rounded border border-gain/35 bg-gain/12 px-1 py-0.5 font-mono-num text-micro text-gain-hi"
          >
            PoB2 +{m.pob2WeightPct}%
          </span>
        )}
        {m.rollPerfectionPct !== undefined && (
          <div
            title={`Roll perfection within tier: ${m.rollPerfectionPct}%`}
            className="flex shrink-0 items-center gap-1"
          >
            <div className="h-1.5 w-6 overflow-hidden rounded-full bg-veil-strong">
              <div
                style={{ width: `${m.rollPerfectionPct}%` }}
                className={`h-full rounded-full ${
                  m.rollPerfectionPct >= 80
                    ? 'bg-gain'
                    : m.rollPerfectionPct >= 45
                      ? 'bg-warn'
                      : 'bg-loss'
                }`}
              />
            </div>
            <span
              className={`w-6 text-right font-mono-num text-micro ${
                m.rollPerfectionPct >= 80
                  ? 'text-gain-hi'
                  : m.rollPerfectionPct >= 45
                    ? 'text-ink-3'
                    : 'text-loss-hi'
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
              className="nx-input nx-no-spin h-5.5 w-11 px-1 text-right font-mono-num text-small text-ink"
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
              className="nx-input nx-no-spin h-5.5 w-11 px-1 text-right font-mono-num text-small text-ink-2 placeholder:text-ink-3"
            />
          </div>
        )}
      </div>
    );

    return (
      <div
        className={
          compact
            ? 'border-b border-line bg-inset p-2.5'
            : 'mt-3 space-y-1.5 border-t border-line pt-2.5 text-body'
        }
      >
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-small text-ink-3">
          <span>
            {isFr ? 'Mods comparés' : 'Active filters'} (
            <b className="font-mono-num text-ink">
              {modFilters.filter((m) => m.enabled && m.statId).length}
            </b>
            <span className="font-mono-num">
              /{modFilters.filter((m) => m.statId).length}
              {statsCount !== undefined ? ` · ${statsCount || '…'} stats` : ''}
            </span>
            )
          </span>
          <div className="flex items-center gap-1 text-small">
            <button
              type="button"
              title={
                hasPob2Weights
                  ? isFr
                    ? 'Sélection auto pilotée par les poids PoB2 du build actif (top 3–4 affixes, T1/T2, perfection, fracturé)'
                    : 'PoB2-weighted smart auto-select for active build (top 3–4 affixes, T1/T2, roll perfection, fractured)'
                  : isFr
                    ? 'Sélection auto intelligente (profil arme, T1/T2, perfection du roll, fracturé)'
                    : 'Smart auto-select (weapon profile, T1/T2, roll perfection, fractured)'
              }
              onClick={onAutoSelect}
              className={`rounded border px-1.5 py-0.5 transition-colors ${
                hasPob2Weights
                  ? 'border-gain/40 bg-gain/12 text-gain-hi hover:border-gain/65'
                  : 'border-line text-ink-2 hover:border-accent/50 hover:text-ink'
              }`}
            >
              {hasPob2Weights ? 'Auto · PoB2' : 'Auto'}
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateMods(modFilters.map((m) => (m.statId ? { ...m, enabled: true } : m)))
              }
              className="rounded border border-line px-1.5 py-0.5 text-ink-2 hover:border-accent/50 hover:text-ink"
            >
              {isFr ? 'Tout' : 'All'}
            </button>
            <button
              type="button"
              onClick={() => onUpdateMods(modFilters.map((m) => ({ ...m, enabled: false })))}
              className="rounded border border-line px-1.5 py-0.5 text-ink-2 hover:border-loss/50 hover:text-loss-hi"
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
                  ? 'border-accent/55 bg-accent/16 text-accent-hi'
                  : 'border-line text-ink-3 hover:text-ink'
              }`}
            >
              {exactRollMode ? 'Exact' : '-15%'}
            </button>
          </div>
        </div>

        <div className={`${maxHeightClass} space-y-1 overflow-y-auto pr-0.5`}>
          {filterableEntries.map(({ mod, idx }) => renderModRow(mod, idx))}
          {unmappedEntries.length > 0 && (
            <div className="pt-0.5">
              <button
                type="button"
                aria-expanded={showUnmapped}
                onClick={() => setShowUnmapped((v) => !v)}
                className="flex w-full items-center gap-1 rounded px-1.5 py-0.5 text-left text-micro text-ink-3 transition-colors hover:bg-veil hover:text-ink-2"
              >
                {showUnmapped ? (
                  <ChevronDown className="h-3 w-3 shrink-0" />
                ) : (
                  <ChevronRight className="h-3 w-3 shrink-0" />
                )}
                <span>
                  {isFr
                    ? `${unmappedEntries.length} ligne(s) non filtrable(s) sur Trade2`
                    : `${unmappedEntries.length} non-filterable line(s) on Trade2`}
                </span>
              </button>
              {showUnmapped && (
                <div className="mt-1 space-y-1">
                  {unmappedEntries.map(({ mod, idx }) => renderModRow(mod, idx))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
);
