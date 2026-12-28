import React, { useState } from 'react';
import { Camera, ChevronDown, ChevronRight, Trash2, TrendingUp, X } from 'lucide-react';
import type { Pob2ProgressSnapshot } from '../../lib/pob2ProgressStore';

interface BuildProgressCardProps {
  snapshots: Pob2ProgressSnapshot[];
  numLocale: string;
  isFr: boolean;
  onCaptureManual: () => void;
  onRemoveSnapshot: (id: string) => void;
  onClearSnapshots: () => void;
}

function fmtCompact(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  return Math.round(n).toLocaleString('en-US');
}

function pctDelta(first: number, latest: number): number | null {
  if (first <= 0 || latest <= 0) return null;
  return ((latest - first) / first) * 100;
}

function buildPolyline(values: number[], width: number, height: number, pad: number): string {
  if (values.length === 0) return '';
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const usableW = width - pad * 2;
  const usableH = height - pad * 2;
  return values
    .map((v, i) => {
      const x = values.length === 1 ? width / 2 : pad + (i / (values.length - 1)) * usableW;
      const norm = span > 0 ? (v - min) / span : 0.5;
      const y = height - pad - norm * usableH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export const BuildProgressCard: React.FC<BuildProgressCardProps> = React.memo(
  ({
    snapshots,
    numLocale,
    isFr,
    onCaptureManual,
    onRemoveSnapshot,
    onClearSnapshots,
  }) => {
    const [expanded, setExpanded] = useState(false);
    const [confirmClear, setConfirmClear] = useState(false);

    const first = snapshots[0];
    const latest = snapshots[snapshots.length - 1];
    const dpsDelta = first && latest && snapshots.length >= 2 ? pctDelta(first.dps, latest.dps) : null;
    const ehpDelta = first && latest && snapshots.length >= 2 ? pctDelta(first.ehp, latest.ehp) : null;
    const lifeDiff = first && latest && snapshots.length >= 2 ? latest.life - first.life : 0;
    const esDiff = first && latest && snapshots.length >= 2 ? latest.es - first.es : 0;

    const hasDpsSeries = snapshots.some((s) => s.dps > 0);
    const hasEhpSeries = snapshots.some((s) => s.ehp > 0);
    const dpsLine = hasDpsSeries
      ? buildPolyline(
          snapshots.map((s) => s.dps),
          320,
          64,
          6
        )
      : '';
    const ehpLine = hasEhpSeries
      ? buildPolyline(
          snapshots.map((s) => s.ehp),
          320,
          64,
          6
        )
      : '';

    return (
      <section className="rounded-lg border border-line bg-surface p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <TrendingUp className="h-4 w-4 text-accent" />
            <h3 className="font-display text-lead font-semibold text-ink">
              {isFr ? 'Progression du build (Snapshots PoB2)' : 'Build Progression (PoB2 Snapshots)'}
            </h3>
            <span className="rounded border border-line bg-inset px-1.5 py-0.5 font-mono-num text-micro text-ink-3">
              {snapshots.length}
            </span>
            {dpsDelta !== null && (
              <span
                className={`rounded border px-1.5 py-0.5 font-mono-num text-micro font-semibold ${
                  dpsDelta >= 0
                    ? 'border-gain/35 bg-gain/12 text-gain-hi'
                    : 'border-loss/35 bg-loss/12 text-loss-hi'
                }`}
              >
                DPS {dpsDelta >= 0 ? '+' : ''}
                {dpsDelta.toFixed(1)}%
              </span>
            )}
            {ehpDelta !== null && (
              <span
                className={`rounded border px-1.5 py-0.5 font-mono-num text-micro font-semibold ${
                  ehpDelta >= 0
                    ? 'border-info/35 bg-info/12 text-info-hi'
                    : 'border-loss/35 bg-loss/12 text-loss-hi'
                }`}
              >
                EHP {ehpDelta >= 0 ? '+' : ''}
                {ehpDelta.toFixed(1)}%
              </span>
            )}
            {snapshots.length >= 2 && (lifeDiff !== 0 || esDiff !== 0) && (
              <span className="font-mono-num text-micro text-ink-3">
                {lifeDiff !== 0 ? `${lifeDiff > 0 ? '+' : ''}${lifeDiff} ${isFr ? 'Vie' : 'Life'}` : ''}
                {lifeDiff !== 0 && esDiff !== 0 ? ' · ' : ''}
                {esDiff !== 0 ? `${esDiff > 0 ? '+' : ''}${esDiff} ES` : ''}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCaptureManual}
              className="nx-btn flex h-6.5 items-center gap-1 px-2 text-small"
            >
              <Camera className="h-3 w-3 text-accent" />
              + Snapshot
            </button>
            {snapshots.length > 0 && (
              <>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setExpanded((v) => !v)}
                  className="nx-btn flex h-6.5 items-center gap-1 px-2 text-small"
                >
                  {expanded ? (
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronRight className="h-3 w-3" />
                  )}
                  {isFr ? 'Historique' : 'History'}
                </button>
                {confirmClear ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClearSnapshots();
                      setConfirmClear(false);
                    }}
                    onBlur={() => setConfirmClear(false)}
                    className="rounded border border-loss/55 bg-loss/18 px-2 py-0.5 text-small font-semibold text-loss-hi"
                  >
                    {isFr ? 'Confirmer ?' : 'Confirm?'}
                  </button>
                ) : (
                  <button
                    type="button"
                    title={isFr ? 'Effacer la progression de ce build' : 'Clear progression for this build'}
                    aria-label={isFr ? 'Effacer la progression' : 'Clear progression'}
                    onClick={() => setConfirmClear(true)}
                    className="rounded border border-line p-1 text-ink-3 hover:border-loss/50 hover:text-loss-hi"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {snapshots.length >= 2 && (hasDpsSeries || hasEhpSeries) && (
          <div className="mt-2.5 flex flex-col gap-1.5 rounded-md border border-line bg-inset px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
            <svg
              viewBox="0 0 320 64"
              className="h-14 w-full max-w-[420px]"
              role="img"
              aria-label={isFr ? 'Graphique évolution DPS et EHP' : 'DPS and EHP progression chart'}
            >
              <line
                x1="6"
                y1="58"
                x2="314"
                y2="58"
                stroke="var(--color-line)"
                strokeWidth="1"
              />
              {ehpLine && (
                <polyline
                  fill="none"
                  stroke="var(--color-info)"
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={ehpLine}
                />
              )}
              {dpsLine && (
                <polyline
                  fill="none"
                  stroke="var(--color-gain)"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={dpsLine}
                />
              )}
            </svg>
            <div className="flex shrink-0 flex-wrap items-center gap-3 font-mono-num text-small">
              {hasDpsSeries && latest && (
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-gain" />
                  <span className="text-ink-3">DPS:</span>
                  <span className="font-semibold text-gain-hi">{fmtCompact(latest.dps)}</span>
                </div>
              )}
              {hasEhpSeries && latest && (
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-info" />
                  <span className="text-ink-3">EHP:</span>
                  <span className="font-semibold text-info-hi">{fmtCompact(latest.ehp)}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {expanded && snapshots.length > 0 && (
          <div className="mt-2.5 max-h-[180px] overflow-y-auto rounded-md border border-line bg-inset">
            <table className="w-full text-left font-mono-num text-small">
              <thead className="sticky top-0 border-b border-line bg-bar text-micro text-ink-3">
                <tr>
                  <th className="px-2.5 py-1.5 font-sans font-medium">{isFr ? 'Date' : 'Date'}</th>
                  <th className="px-2 py-1.5 text-right font-medium">Lv</th>
                  <th className="px-2 py-1.5 text-right font-medium">DPS</th>
                  <th className="px-2 py-1.5 text-right font-medium">EHP</th>
                  <th className="px-2 py-1.5 text-right font-medium">{isFr ? 'Vie / ES' : 'Life / ES'}</th>
                  <th className="px-2 py-1.5 text-right font-medium">Res</th>
                  <th className="w-7 px-1.5 py-1.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {[...snapshots].reverse().map((s) => (
                  <tr key={s.id} className="hover:bg-veil">
                    <td className="px-2.5 py-1 text-ink-2">
                      {new Date(s.timestamp).toLocaleString(numLocale, {
                        month: '2-digit',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {s.source === 'manual' && (
                        <span className="ml-1 rounded border border-accent/35 bg-accent/12 px-1 text-micro text-accent-hi">
                          pin
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1 text-right text-ink-3">{s.level}</td>
                    <td className="px-2 py-1 text-right font-semibold text-gain-hi">
                      {s.dps > 0 ? fmtCompact(s.dps) : '—'}
                    </td>
                    <td className="px-2 py-1 text-right font-semibold text-info-hi">
                      {s.ehp > 0 ? fmtCompact(s.ehp) : '—'}
                    </td>
                    <td className="px-2 py-1 text-right text-ink-2">
                      {s.life.toLocaleString(numLocale)} / {s.es.toLocaleString(numLocale)}
                    </td>
                    <td className="px-2 py-1 text-right text-ink-3">
                      {s.fireRes}/{s.coldRes}/{s.lightRes}/{s.chaosRes}
                    </td>
                    <td className="px-1.5 py-1 text-right">
                      <button
                        type="button"
                        onClick={() => onRemoveSnapshot(s.id)}
                        aria-label={isFr ? 'Supprimer ce snapshot' : 'Delete snapshot'}
                        className="rounded p-0.5 text-ink-3 hover:text-loss-hi"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    );
  }
);
