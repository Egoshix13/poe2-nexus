import React, { useState } from 'react';
import type { AlvaItemHistoryPoint, CurrencyRef, Locale } from '@poe2-nexus/shared';
import { currencyLabel, formatHourTs, formatNumber, formatPrice } from '../../lib/format';

export const Sparkline: React.FC<{ values: number[]; positive?: boolean | null }> = ({
  values,
  positive,
}) => {
  const finite = (values || []).filter((v) => Number.isFinite(v));
  if (finite.length < 2) {
    return <span className="font-mono-num text-body text-ink-3">—</span>;
  }
  const w = 72;
  const h = 18;
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = max - min || 1;
  const d = finite
    .map((v, i) => {
      const x = (i / (finite.length - 1)) * w;
      const y = h - 2 - ((v - min) / span) * (h - 4);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const stroke =
    positive === true
      ? 'var(--color-gain)'
      : positive === false
        ? 'var(--color-loss)'
        : 'var(--color-accent)';

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-[18px] w-[72px] overflow-visible">
      <path d={d} fill="none" stroke={stroke} strokeWidth={1.45} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

interface AlvaHistoryChartProps {
  points: AlvaItemHistoryPoint[];
  refCurrency: CurrencyRef;
  locale: Locale;
}

export const AlvaHistoryChart: React.FC<AlvaHistoryChartProps> = ({
  points,
  refCurrency,
  locale,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const gradId = React.useId();

  React.useEffect(() => {
    setHoverIdx(null);
  }, [points]);

  const chart = React.useMemo(() => {
    if (points.length === 0) return null;
    const getPrice = (p: AlvaItemHistoryPoint) => {
      const raw =
        refCurrency === 'divine'
          ? p.priceInDivine
          : refCurrency === 'exalted'
            ? p.priceInExalted
            : p.priceInChaos;
      return typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
    };

    let minP = Infinity;
    let maxP = -Infinity;
    let maxV = 1;
    const prices = new Array<number>(points.length);
    for (let i = 0; i < points.length; i++) {
      const pr = getPrice(points[i]);
      prices[i] = pr;
      if (pr < minP) minP = pr;
      if (pr > maxP) maxP = pr;
      const vol = Number.isFinite(points[i].volumeDivine) ? Math.max(0, points[i].volumeDivine) : 0;
      if (vol > maxV) maxV = vol;
    }
    const spanP = maxP - minP || Math.max(Math.abs(minP) * 0.1, 0.0001);

    const w = 340;
    const h = 148;
    const padL = 6;
    const padR = 6;
    const padT = 12;
    const padB = 12;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const coords = points.map((p, i) => {
      const x =
        points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
      const price = prices[i];
      const y = padT + plotH - ((price - minP) / spanP) * plotH;
      const safeVol = Number.isFinite(p.volumeDivine) ? Math.max(0, p.volumeDivine) : 0;
      const volH = Math.max(0, (safeVol / maxV) * (plotH * 0.34));
      return { x, y, volH, price, point: p };
    });

    const linePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${padT + plotH} L${coords[0].x.toFixed(1)},${padT + plotH} Z`;
    const barW = Math.max(2, Math.min(10, plotW / Math.max(1, points.length) - 2));
    return { w, h, padL, padR, padT, padB, plotW, plotH, coords, linePath, areaPath, barW };
  }, [points, refCurrency]);

  if (!chart) {
    return (
      <div className="flex h-36 items-center justify-center rounded-lg border border-line bg-inset text-body text-ink-3">
        {locale === 'fr' ? 'Aucune donnée horaire disponible' : 'No hourly data available'}
      </div>
    );
  }

  const { w, h, padL, padR, padT, plotW, plotH, coords, linePath, areaPath, barW } = chart;
  const active =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < coords.length
      ? coords[hoverIdx]
      : coords[coords.length - 1];

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-body">
        <div className="flex items-center gap-2.5 font-mono-num">
          <span className="font-semibold text-ink">
            {formatPrice(active.price)} {currencyLabel(refCurrency)}
          </span>
          <span className="text-body text-ink-3">
            Vol <strong className="text-ink">{formatNumber(active.point.volumeDivine, 1)}D</strong>
          </span>
        </div>
        <span className="font-mono-num text-small text-ink-3">
          {formatHourTs(active.point.hourTs, locale)}
        </span>
      </div>

      <div className="rounded-lg border border-line bg-inset p-2">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="h-36 w-full"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
            </linearGradient>
          </defs>

          {[0, 0.5, 1].map((t) => {
            const gy = padT + t * plotH;
            return (
              <line
                key={t}
                x1={padL}
                x2={w - padR}
                y1={gy}
                y2={gy}
                stroke="var(--color-line)"
                strokeOpacity={0.6}
              />
            );
          })}

          {coords.map((c, i) => (
            <rect
              key={`v-${i}`}
              x={c.x - barW / 2}
              y={padT + plotH - c.volH}
              width={barW}
              height={c.volH}
              rx={1.5}
              fill="var(--color-info)"
              fillOpacity={0.22}
            />
          ))}

          {coords.length >= 2 && (
            <>
              <path d={areaPath} fill={`url(#${gradId})`} />
              <path
                d={linePath}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth={1.7}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          )}

          <line
            x1={active.x}
            x2={active.x}
            y1={padT}
            y2={padT + plotH}
            stroke="var(--color-accent)"
            strokeOpacity={0.36}
            strokeDasharray="2 2"
          />
          <circle
            cx={active.x}
            cy={active.y}
            r={3.5}
            fill="var(--color-accent-hi)"
            stroke="var(--color-inset)"
            strokeWidth={1.5}
          />

          {coords.map((c, i) => {
            const halfStep = Math.max(5, plotW / Math.max(1, coords.length) / 2);
            const left = Math.max(padL, c.x - halfStep);
            const right = Math.min(w - padR, c.x + halfStep);
            return (
              <rect
                key={`hit-${i}`}
                x={left}
                y={padT}
                width={Math.max(1, right - left)}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
};
