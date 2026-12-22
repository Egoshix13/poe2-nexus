import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  enrichPob2Comparison,
  matchItemModsToTrade2Stats,
  parsePoe2ClipboardItem,
  translateClipboardItemToEnglishForPob2,
  type MatchedModFilter,
  type ParsedClipboardItem,
  type Pob2BuildDetail,
  type Pob2BuildStatWeights,
  type Pob2ComparisonResult,
  type Trade2StatIndex,
} from '@poe2-nexus/shared';
import { ArrowLeftRight, Clipboard, Cpu, RefreshCw, Scale, Trophy, X } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { compareItemWithPob2, readClipboardText } from '../../lib/bridge';
import type { PriceCheckHistoryEntry } from '../../lib/priceCheckHistory';
import { modBadgeStyle, rarityAccent } from './priceCheckUtils';

interface ItemCompareModalProps {
  open: boolean;
  onClose: () => void;
  initialItemA: string;
  initialItemB: string;
  history: PriceCheckHistoryEntry[];
  statIndex: Trade2StatIndex | null;
  pob2ActiveBuild: Pob2BuildDetail | null;
  pob2Weights: Pob2BuildStatWeights | null;
  isFr: boolean;
  onLoadIntoPriceCheck: (rawText: string) => void;
}

interface StatDiffRow {
  label: string;
  valA: number | undefined;
  valB: number | undefined;
  suffix?: string;
}

function buildStatRows(a: ParsedClipboardItem | null, b: ParsedClipboardItem | null): StatDiffRow[] {
  const candidates: StatDiffRow[] = [
    {
      label: 'Total DPS',
      valA: a?.offense.q20TotalDps ?? a?.offense.totalDps,
      valB: b?.offense.q20TotalDps ?? b?.offense.totalDps,
    },
    {
      label: 'pDPS',
      valA: a?.offense.q20PhysicalDps ?? a?.offense.physicalDps,
      valB: b?.offense.q20PhysicalDps ?? b?.offense.physicalDps,
    },
    {
      label: 'eDPS',
      valA: a?.offense.elementalDps,
      valB: b?.offense.elementalDps,
    },
    {
      label: 'Armour',
      valA: a?.defenses.q20Armour ?? a?.defenses.armour,
      valB: b?.defenses.q20Armour ?? b?.defenses.armour,
    },
    {
      label: 'Evasion',
      valA: a?.defenses.q20Evasion ?? a?.defenses.evasion,
      valB: b?.defenses.q20Evasion ?? b?.defenses.evasion,
    },
    {
      label: 'Energy Shield',
      valA: a?.defenses.q20EnergyShield ?? a?.defenses.energyShield,
      valB: b?.defenses.q20EnergyShield ?? b?.defenses.energyShield,
    },
    {
      label: 'Spirit',
      valA: a?.spirit,
      valB: b?.spirit,
    },
    {
      label: 'iLvl',
      valA: a?.itemLevel,
      valB: b?.itemLevel,
    },
  ];
  return candidates.filter((r) => r.valA !== undefined || r.valB !== undefined);
}

function formatNum(v: number | undefined): string {
  if (v === undefined || !Number.isFinite(v)) return '—';
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export const ItemCompareModal: React.FC<ItemCompareModalProps> = ({
  open,
  onClose,
  initialItemA,
  initialItemB,
  history,
  statIndex,
  pob2ActiveBuild,
  pob2Weights,
  isFr,
  onLoadIntoPriceCheck,
}) => {
  const [textA, setTextA] = useState(initialItemA);
  const [textB, setTextB] = useState(initialItemB);
  const [pob2A, setPob2A] = useState<Pob2ComparisonResult | null>(null);
  const [pob2B, setPob2B] = useState<Pob2ComparisonResult | null>(null);
  const [pob2Busy, setPob2Busy] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const pob2SeqRef = useRef(0);
  useDialogFocus(open, dialogRef);

  useEffect(() => {
    if (!open) return;
    setTextA(initialItemA);
    setTextB(initialItemB);
  }, [open, initialItemA, initialItemB]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const parsedA = useMemo(() => parsePoe2ClipboardItem(textA), [textA]);
  const parsedB = useMemo(() => parsePoe2ClipboardItem(textB), [textB]);

  const modsA = useMemo<MatchedModFilter[]>(
    () =>
      parsedA
        ? matchItemModsToTrade2Stats(parsedA, statIndex, { pob2StatWeights: pob2Weights })
        : [],
    [parsedA, statIndex, pob2Weights]
  );
  const modsB = useMemo<MatchedModFilter[]>(
    () =>
      parsedB
        ? matchItemModsToTrade2Stats(parsedB, statIndex, { pob2StatWeights: pob2Weights })
        : [],
    [parsedB, statIndex, pob2Weights]
  );

  const statRows = useMemo(() => buildStatRows(parsedA, parsedB), [parsedA, parsedB]);

  const estimateA = useMemo(
    () => history.find((h) => h.rawText.trim() === textA.trim())?.estimateLabel,
    [history, textA]
  );
  const estimateB = useMemo(
    () => history.find((h) => h.rawText.trim() === textB.trim())?.estimateLabel,
    [history, textB]
  );

  // Run live PoB2 comparison for both items when an active PoB2 build is available
  useEffect(() => {
    if (!open || !pob2ActiveBuild) {
      setPob2A(null);
      setPob2B(null);
      setPob2Busy(false);
      return;
    }
    const seq = ++pob2SeqRef.current;
    const runOne = async (
      raw: string,
      item: ParsedClipboardItem | null
    ): Promise<Pob2ComparisonResult | null> => {
      if (!item || item.rarity === 'Currency' || item.rarity === 'Gem') return null;
      let translated: string | undefined;
      if (item.clientLocale !== 'en') {
        const tr = translateClipboardItemToEnglishForPob2(item, statIndex);
        if (!tr.verified) return null;
        translated = tr.translatedText;
      }
      try {
        const res = await compareItemWithPob2(raw, translated);
        return enrichPob2Comparison(res);
      } catch {
        return null;
      }
    };

    if (!parsedA && !parsedB) {
      setPob2A(null);
      setPob2B(null);
      setPob2Busy(false);
      return;
    }

    setPob2Busy(true);
    void Promise.all([runOne(textA, parsedA), runOne(textB, parsedB)])
      .then(([resA, resB]) => {
        if (seq !== pob2SeqRef.current) return;
        setPob2A(resA);
        setPob2B(resB);
      })
      .finally(() => {
        if (seq === pob2SeqRef.current) setPob2Busy(false);
      });
  }, [open, pob2ActiveBuild, textA, textB, parsedA, parsedB, statIndex]);

  if (!open) return null;

  const slotA = pob2A?.ok ? pob2A.slots[0] ?? null : null;
  const slotB = pob2B?.ok ? pob2B.slots[0] ?? null : null;
  const pob2Winner: 'A' | 'B' | 'tie' | null = (() => {
    if (!slotA || !slotB) return null;
    const scoreA = slotA.dpsDeltaPct + slotA.ehpDeltaPct * 0.5;
    const scoreB = slotB.dpsDeltaPct + slotB.ehpDeltaPct * 0.5;
    if (Math.abs(scoreA - scoreB) < 0.25) return 'tie';
    return scoreA > scoreB ? 'A' : 'B';
  })();

  const handlePasteSide = async (side: 'A' | 'B') => {
    try {
      const txt = await readClipboardText();
      if (!txt.trim()) return;
      if (side === 'A') setTextA(txt);
      else setTextB(txt);
    } catch {
      // ignore clipboard read errors
    }
  };

  const renderSideHeader = (
    side: 'A' | 'B',
    raw: string,
    setRaw: (v: string) => void,
    item: ParsedClipboardItem | null,
    estimate: string | undefined,
    isWinner: boolean
  ) => {
    const accent = rarityAccent(item?.rarity || 'Unknown');
    return (
      <div className={`rounded-lg border bg-inset p-3 ${isWinner ? 'border-gain/55' : accent.border}`}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <span className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono-num text-micro font-semibold text-ink">
              {isFr ? `Objet ${side}` : `Item ${side}`}
            </span>
            {isWinner && (
              <span className="flex items-center gap-1 rounded border border-gain/45 bg-gain/14 px-1.5 py-0.5 font-mono-num text-micro font-semibold text-gain-hi">
                <Trophy className="h-2.5 w-2.5" />
                {isFr ? 'Gagnant PoB2' : 'PoB2 Winner'}
              </span>
            )}
            {estimate && (
              <span className="rounded border border-accent/40 bg-accent/12 px-1.5 py-0.5 font-mono-num text-micro text-accent-hi">
                {estimate}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {history.length > 0 && (
              <select
                aria-label={isFr ? `Choisir dans l'historique (${side})` : `Pick from history (${side})`}
                value={history.find((h) => h.rawText.trim() === raw.trim())?.id ?? ''}
                onChange={(e) => {
                  const found = history.find((h) => h.id === e.target.value);
                  if (found) setRaw(found.rawText);
                }}
                className="nx-select h-6 max-w-[165px] px-1.5 text-small"
              >
                <option value="">{isFr ? 'Historique…' : 'History…'}</option>
                {history.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                    {h.estimateLabel ? ` (${h.estimateLabel})` : ''}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => void handlePasteSide(side)}
              title={isFr ? 'Coller depuis le presse-papiers' : 'Read from clipboard'}
              className="nx-btn flex h-6 items-center gap-1 px-2 text-small"
            >
              <Clipboard className="h-3 w-3" />
              {isFr ? 'Coller' : 'Paste'}
            </button>
          </div>
        </div>

        {item ? (
          <div className="space-y-1">
            <div className={`truncate font-display text-heading font-semibold ${accent.text}`}>
              {item.name}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-small text-ink-3">
              {item.baseType && item.baseType !== item.name && (
                <span className="text-ink-2">{item.baseType}</span>
              )}
              <span>· {item.rarity}</span>
              {item.itemLevel !== undefined && (
                <span className="font-mono-num">· iLvl {item.itemLevel}</span>
              )}
              {item.sockets !== undefined && item.sockets > 0 && (
                <span className="font-mono-num">· {item.sockets}S</span>
              )}
              {item.corrupted && <span className="text-loss-hi">· Corrupted</span>}
            </div>
            {item.affixSummary?.hasAdvancedData && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5 font-mono-num text-micro">
                <span className="rounded border border-line bg-surface px-1.5 py-0.5 text-ink-2">
                  {item.affixSummary.prefixes}/{item.affixSummary.maxPrefixes}P ·{' '}
                  {item.affixSummary.suffixes}/{item.affixSummary.maxSuffixes}S
                </span>
                {item.affixSummary.t1Count > 0 && (
                  <span className="rounded border border-accent/45 bg-accent/14 px-1.5 py-0.5 text-accent-hi">
                    {item.affixSummary.t1Count}× T1
                  </span>
                )}
                {item.affixSummary.t2Count > 0 && (
                  <span className="rounded border border-info/35 bg-info/12 px-1.5 py-0.5 text-info-hi">
                    {item.affixSummary.t2Count}× T2
                  </span>
                )}
                {item.affixSummary.openPrefixes > 0 && (
                  <span className="rounded border border-gain/35 bg-gain/12 px-1.5 py-0.5 text-gain-hi">
                    +{item.affixSummary.openPrefixes}P
                  </span>
                )}
                {item.affixSummary.openSuffixes > 0 && (
                  <span className="rounded border border-info/35 bg-info/12 px-1.5 py-0.5 text-info-hi">
                    +{item.affixSummary.openSuffixes}S
                  </span>
                )}
              </div>
            )}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  onLoadIntoPriceCheck(raw);
                  onClose();
                }}
                className="text-small text-accent hover:text-accent-hi hover:underline"
              >
                {isFr ? 'Charger dans Price Check →' : 'Load into Price Check →'}
              </button>
            </div>
          </div>
        ) : (
          <textarea
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            rows={3}
            placeholder={
              isFr
                ? 'Colle un objet PoE2 (Ctrl+C / Ctrl+Alt+C) ou choisis dans l’historique…'
                : 'Paste a PoE2 item (Ctrl+C / Ctrl+Alt+C) or pick from history…'
            }
            className="nx-input w-full p-2 font-mono-num text-small text-ink placeholder:text-ink-3"
          />
        )}
      </div>
    );
  };

  const renderModColumn = (mods: MatchedModFilter[]) => (
    <div className="space-y-1">
      {mods.length === 0 ? (
        <div className="rounded border border-line bg-inset p-3 text-center text-small text-ink-3">
          {isFr ? 'Aucun mod à afficher' : 'No mods to display'}
        </div>
      ) : (
        mods
          .filter((m) => !m.isPseudo)
          .map((m) => (
            <div
              key={m.key}
              className="flex items-center gap-1.5 rounded border border-line bg-inset px-2 py-1 text-small"
            >
              <span
                className={`shrink-0 rounded border px-1 font-mono-num text-micro ${
                  m.tier === 1
                    ? 'border-accent/55 bg-accent/18 font-semibold text-accent-hi'
                    : m.tier === 2
                      ? 'border-info/40 bg-info/14 text-info-hi'
                      : modBadgeStyle(m.kind)
                }`}
              >
                {m.generation === 'prefix' || m.generation === 'suffix'
                  ? `${m.generation === 'prefix' ? 'P' : 'S'}${m.tier ? `·T${m.tier}` : ''}`
                  : m.tier
                    ? `T${m.tier}`
                    : m.kind.slice(0, 4)}
              </span>
              <span className="min-w-0 flex-1 truncate text-ink" title={m.text}>
                {m.text}
              </span>
              {m.pob2WeightPct !== undefined && m.pob2WeightPct >= 0.3 && (
                <span className="shrink-0 rounded border border-gain/35 bg-gain/12 px-1 py-0.5 font-mono-num text-micro text-gain-hi">
                  +{m.pob2WeightPct}%
                </span>
              )}
              {m.rollPerfectionPct !== undefined && (
                <span
                  className={`shrink-0 font-mono-num text-micro ${
                    m.rollPerfectionPct >= 80
                      ? 'text-gain-hi'
                      : m.rollPerfectionPct >= 45
                        ? 'text-ink-3'
                        : 'text-loss-hi'
                  }`}
                >
                  {m.rollPerfectionPct}%
                </span>
              )}
            </div>
          ))
      )}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ground/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={isFr ? 'Comparer 2 objets' : 'Compare 2 items'}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-line-strong bg-surface text-body text-ink shadow-2xl"
      >
        {/* Modal Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-bar px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-accent" />
            <h2 className="font-display text-heading font-semibold text-ink">
              {isFr ? 'Comparer 2 objets côte à côte' : 'Compare 2 items side by side'}
            </h2>
            {pob2ActiveBuild && (
              <span className="hidden items-center gap-1 rounded border border-gain/35 bg-gain/12 px-2 py-0.5 font-mono-num text-micro text-gain-hi sm:inline-flex">
                <Cpu className="h-3 w-3" />
                PoB2 · {pob2ActiveBuild.name}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const prevA = textA;
                setTextA(textB);
                setTextB(prevA);
              }}
              className="nx-btn flex h-7 items-center gap-1 px-2.5 text-small"
            >
              <ArrowLeftRight className="h-3 w-3" />
              {isFr ? 'Inverser A ↔ B' : 'Swap A ↔ B'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="nx-btn flex h-7 w-7 items-center justify-center p-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Scrollable Comparison Body */}
        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-4">
          {/* Side-by-side Item Headers */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {renderSideHeader('A', textA, setTextA, parsedA, estimateA, pob2Winner === 'A')}
            {renderSideHeader('B', textB, setTextB, parsedB, estimateB, pob2Winner === 'B')}
          </div>

          {/* Live PoB2 Headless Delta Comparison */}
          {pob2ActiveBuild && (pob2Busy || slotA || slotB) && (
            <div className="rounded-lg border border-line bg-inset p-3">
              <div className="mb-2 flex items-center justify-between text-small text-ink-3">
                <span className="flex items-center gap-1.5 font-medium text-ink-2">
                  <Cpu className="h-3.5 w-3.5 text-accent" />
                  {isFr ? 'Impact PoB2 headless (vs équipement actuel)' : 'Live PoB2 delta (vs equipped)'}
                </span>
                {pob2Busy && (
                  <span className="flex items-center gap-1 text-accent">
                    <RefreshCw className="h-3 w-3 animate-spin" />
                    {isFr ? 'Calcul PoB2…' : 'Calculating PoB2…'}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3 font-mono-num text-body">
                {[
                  { label: 'A', slot: slotA, winner: pob2Winner === 'A' },
                  { label: 'B', slot: slotB, winner: pob2Winner === 'B' },
                ].map(({ label, slot, winner }) => (
                  <div
                    key={label}
                    className={`rounded-md border px-3 py-2 ${
                      winner ? 'border-gain/45 bg-gain/[0.08]' : 'border-line bg-surface'
                    }`}
                  >
                    {slot ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-small text-ink-3">{slot.slot}</span>
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-semibold ${
                              slot.dpsDeltaPct >= 0.5
                                ? 'text-gain-hi'
                                : slot.dpsDeltaPct <= -0.5
                                  ? 'text-loss-hi'
                                  : 'text-ink-2'
                            }`}
                          >
                            DPS {slot.dpsDeltaPct >= 0 ? '+' : ''}
                            {slot.dpsDeltaPct.toFixed(1)}%
                          </span>
                          <span
                            className={`font-semibold ${
                              slot.ehpDeltaPct >= 0.5
                                ? 'text-info-hi'
                                : slot.ehpDeltaPct <= -0.5
                                  ? 'text-loss-hi'
                                  : 'text-ink-2'
                            }`}
                          >
                            eHP {slot.ehpDeltaPct >= 0 ? '+' : ''}
                            {slot.ehpDeltaPct.toFixed(1)}%
                          </span>
                        </div>
                      </div>
                    ) : (
                      <span className="text-small text-ink-3">
                        {pob2Busy ? '…' : isFr ? 'Non comparable PoB2' : 'Not PoB2 comparable'}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Numeric Stats Diff Table */}
          {statRows.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-line bg-inset">
              <div className="grid grid-cols-4 border-b border-line bg-bar px-3 py-1.5 text-small font-medium text-ink-3">
                <span>Stat</span>
                <span className="text-right">{isFr ? 'Objet A' : 'Item A'}</span>
                <span className="text-right">{isFr ? 'Objet B' : 'Item B'}</span>
                <span className="text-right">Delta (A − B)</span>
              </div>
              <div className="divide-y divide-line font-mono-num text-body">
                {statRows.map((row) => {
                  const diff =
                    row.valA !== undefined && row.valB !== undefined
                      ? row.valA - row.valB
                      : undefined;
                  return (
                    <div key={row.label} className="grid grid-cols-4 items-center px-3 py-1.5">
                      <span className="font-sans text-ink-2">{row.label}</span>
                      <span className="text-right text-ink">{formatNum(row.valA)}</span>
                      <span className="text-right text-ink">{formatNum(row.valB)}</span>
                      <span
                        className={`text-right font-semibold ${
                          diff === undefined || Math.abs(diff) < 0.05
                            ? 'text-ink-3'
                            : diff > 0
                              ? 'text-gain-hi'
                              : 'text-loss-hi'
                        }`}
                      >
                        {diff === undefined
                          ? '—'
                          : `${diff > 0 ? '+' : ''}${Number.isInteger(diff) ? diff : diff.toFixed(1)}`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Side-by-side Affixes */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <div className="mb-1.5 text-small font-medium text-ink-3">
                {isFr ? 'Affixes Objet A' : 'Item A Affixes'} ({modsA.filter((m) => !m.isPseudo).length})
              </div>
              {renderModColumn(modsA)}
            </div>
            <div>
              <div className="mb-1.5 text-small font-medium text-ink-3">
                {isFr ? 'Affixes Objet B' : 'Item B Affixes'} ({modsB.filter((m) => !m.isPseudo).length})
              </div>
              {renderModColumn(modsB)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
