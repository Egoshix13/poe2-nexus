import React, { useState } from 'react';
import type { AlvaItemHistoryPoint, CurrencyRef, Locale } from '@poe2-nexus/shared';
import { currencyLabel, formatHourTs, formatNumber, formatPrice } from '../../lib/format';

export const Sparkline: React.FC<{ values: number[]; positive?: boolean | null }> = ({
  values,
  positive,
}) => {
  if (!values || values.length < 2) {
    return <span className="font-mono-num text-[10px] text-stone-600">—</span>;
  }
  const w = 72;
  const h = 18;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const d = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - 2 - ((v - min) / span) * (h - 4);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const stroke = positive === true ? '#3db885' : positive === false ? '#d94848' : '#c8a258';

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-[18px] w-[72px] overflow-visible">
      <path d={d} fill="none" stroke={stroke} strokeWidth={1.35} />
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
    const getPrice = (p: AlvaItemHistoryPoint) =>
      refCurrency === 'divine'
        ? p.priceInDivine ?? 0
        : refCurrency === 'exalted'
          ? p.priceInExalted ?? 0
          : p.priceInChaos ?? 0;

    let minP = Infinity;
    let maxP = -Infinity;
    let maxV = 1;
    const prices = new Array<number>(points.length);
    for (let i = 0; i < points.length; i++) {
      const pr = getPrice(points[i]);
      prices[i] = pr;
      if (pr < minP) minP = pr;
      if (pr > maxP) maxP = pr;
      if (points[i].volumeDivine > maxV) maxV = points[i].volumeDivine;
    }
    const spanP = maxP - minP || Math.max(minP * 0.1, 0.0001);

    const w = 340;
    const h = 145;
    const padL = 4;
    const padR = 4;
    const padT = 10;
    const padB = 12;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const coords = points.map((p, i) => {
      const x =
        points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
      const price = prices[i];
      const y = padT + plotH - ((price - minP) / spanP) * plotH;
      const volH = (p.volumeDivine / maxV) * (plotH * 0.34);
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
      <div className="flex h-36 items-center justify-center rounded-xl border border-white/[0.06] bg-[#0b0d13] font-mono-num text-[11px] text-stone-500">
        {locale === 'fr' ? 'AUCUNE DONNÉE HORAIRE' : 'NO HOURLY DATA'}
      </div>
    );
  }

  const { w, h, padL, padR, padT, plotW, plotH, coords, linePath, areaPath, barW } = chart;
  const active =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < coords.length
      ? coords[hoverIdx]
      : coords[coords.length - 1];

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between font-mono-num text-[11px]">
        <div className="flex items-center gap-2.5">
          <span className="font-semibold text-[#e4c580]">
            {formatPrice(active.price)} {currencyLabel(refCurrency)}
          </span>
          <span className="text-[10px] text-stone-400">
            VOL <strong className="text-stone-200">{formatNumber(active.point.volumeDivine, 1)}D</strong>
          </span>
        </div>
        <span className="text-[10px] text-stone-500">
          {formatHourTs(active.point.hourTs, locale)}
        </span>
      </div>

      <div className="border border-white/[0.08] bg-[#070708] p-1.5">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="h-36 w-full"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#c8a258" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#c8a258" stopOpacity="0" />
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
                stroke="rgba(255,255,255,0.05)"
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
              fill="rgba(91, 184, 232, 0.2)"
            />
          ))}

          {coords.length >= 2 && (
            <>
              <path d={areaPath} fill={`url(#${gradId})`} />
              <path d={linePath} fill="none" stroke="#c8a258" strokeWidth={1.6} />
            </>
          )}

          <line
            x1={active.x}
            x2={active.x}
            y1={padT}
            y2={padT + plotH}
            stroke="rgba(228, 197, 128, 0.35)"
            strokeDasharray="2 2"
          />
          <rect
            x={active.x - 3}
            y={active.y - 3}
            width={6}
            height={6}
            transform={`rotate(45 ${active.x} ${active.y})`}
            fill="#e4c580"
            stroke="#070708"
            strokeWidth={1}
          />

          {coords.map((c, i) => (
            <rect
              key={`hit-${i}`}
              x={c.x - Math.max(5, plotW / Math.max(1, coords.length) / 2)}
              y={padT}
              width={Math.max(10, plotW / Math.max(1, coords.length))}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(i)}
            />
          ))}
        </svg>
      </div>
    </div>
  );
};
