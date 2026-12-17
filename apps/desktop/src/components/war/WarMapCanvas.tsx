import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FACTION_COLORS,
  buildCastleMap,
  computeVulnerabilityScore,
  extractEdges,
  getDictionary,
  getFrontlineCastleIndices,
  isBloodMoonActive,
  isUnderAttack,
  type CastleRecord,
  type FactionName,
  type Locale,
  type WatchedCastle,
} from '@poe2-nexus/shared';
import { formatNumber } from '../../lib/format';

export type WarHeatmapMode = 'factions' | 'commanders' | 'strength' | 'vulnerability';

export interface FocusRequest {
  index: number;
  nonce: number;
}

interface WarMapCanvasProps {
  castles: CastleRecord[];
  selectedCastleIndex: number | null;
  onSelectCastle: (index: number | null) => void;
  heatmap: WarHeatmapMode;
  showTerritories: boolean;
  frontlinesOnly: boolean;
  searchQuery: string;
  watches: WatchedCastle[];
  locale: Locale;
  resetSignal: number;
  zoomSignal?: { delta: number; nonce: number } | null;
  focusRequest?: FocusRequest | null;
  drawerOpen: boolean;
  onCursorCoordsChange?: (coords: { x: number; y: number } | null) => void;
}

interface Viewport {
  offsetX: number;
  offsetY: number;
  scale: number;
}

const FACTION_RGB: Record<FactionName, [number, number, number]> = {
  Ezomyte: [91, 184, 232],
  Maraketh: [217, 155, 56],
  Karui: [217, 72, 72],
};

// Fast deterministic 2D value noise + FBM + ridged rock noise for scorched battlefield terrain
function hash2i(ix: number, iy: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);

  const a = hash2i(ix, iy);
  const b = hash2i(ix + 1, iy);
  const c = hash2i(ix, iy + 1);
  const d = hash2i(ix + 1, iy + 1);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2D(x: number, y: number): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 1;
  for (let o = 0; o < 4; o++) {
    sum += valueNoise2D(x * freq + o * 17.3, y * freq - o * 11.7) * amp;
    freq *= 2.04;
    amp *= 0.48;
  }
  return sum;
}

// Continuous multi-octave 1D ridged alpine profile for majestic, wide-angled Viking / Nordic mountains
function hash1i(ix: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(seed, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise1D(x: number, seed: number): number {
  const ix = Math.floor(x);
  const fx = x - ix;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const a = hash1i(ix, seed);
  const b = hash1i(ix + 1, seed);
  return a + (b - a) * u;
}

function alpineRidge1D(x: number, seed: number): number {
  let sum = 0;
  let amp = 0.56;
  let freq = 1;
  let weight = 1;
  for (let o = 0; o < 5; o++) {
    const raw = valueNoise1D(x * freq + o * 19.7, seed + o * 31);
    let r = 1 - Math.abs(raw * 2 - 1);
    r = r * r * weight;
    weight = Math.max(0.22, Math.min(1, r * 1.45));
    sum += r * amp;
    freq *= 2.08;
    amp *= 0.47;
  }
  return Math.max(0, Math.min(1.15, sum));
}

interface NordicRangeSpec {
  seed: number;
  baseYFrac: number; // valley baseline Y fraction
  ampScale: number; // peak height scaled by min(h, w*0.65) so mountains stay wide & majestic!
  freq: number; // horizontal mountain wave frequency (lower = wider sweeping massifs)
  parallax: number;
  rockTop: string;
  rockMid: string;
  rockBot: string;
  shadowSlopeColor: string;
  litSlopeColor: string;
  snowThreshold: number; // height normalized (0..1) above which snowfields cling
  snowAlpha: number;
  crestGlow: string;
  mistColor: string;
  mistHeightFrac: number;
  hasPines?: boolean;
}

const NORDIC_RANGES: readonly NordicRangeSpec[] = [
  // Layer 1: Towering distant icy Jotunheim / fjord peaks fading into storm mist
  {
    seed: 17,
    baseYFrac: 0.44,
    ampScale: 0.36,
    freq: 2.9,
    parallax: 0.035,
    rockTop: '#2e3e54',
    rockMid: '#1d293a',
    rockBot: '#131c29',
    shadowSlopeColor: 'rgba(9, 14, 22, 0.38)',
    litSlopeColor: 'rgba(182, 210, 238, 0.12)',
    snowThreshold: 0.44,
    snowAlpha: 0.34,
    crestGlow: 'rgba(212, 230, 248, 0.28)',
    mistColor: 'rgba(26, 38, 56, 0.68)',
    mistHeightFrac: 0.22,
  },
  // Layer 2: Majestic rugged mid-distance Viking highland chain with wide glacial shoulders
  {
    seed: 43,
    baseYFrac: 0.58,
    ampScale: 0.33,
    freq: 3.4,
    parallax: 0.07,
    rockTop: '#222f41',
    rockMid: '#141d2a',
    rockBot: '#0d131c',
    shadowSlopeColor: 'rgba(7, 10, 17, 0.46)',
    litSlopeColor: 'rgba(162, 190, 220, 0.10)',
    snowThreshold: 0.50,
    snowAlpha: 0.26,
    crestGlow: 'rgba(190, 212, 236, 0.22)',
    mistColor: 'rgba(20, 30, 45, 0.66)',
    mistHeightFrac: 0.20,
  },
  // Layer 3: Sweeping dark iron-granite battlefield ridge right behind the citadels
  {
    seed: 79,
    baseYFrac: 0.73,
    ampScale: 0.28,
    freq: 3.9,
    parallax: 0.115,
    rockTop: '#1b2432',
    rockMid: '#101621',
    rockBot: '#090d14',
    shadowSlopeColor: 'rgba(5, 8, 13, 0.54)',
    litSlopeColor: 'rgba(142, 168, 198, 0.08)',
    snowThreshold: 0.58,
    snowAlpha: 0.18,
    crestGlow: 'rgba(168, 192, 218, 0.16)',
    mistColor: 'rgba(14, 21, 32, 0.64)',
    mistHeightFrac: 0.18,
  },
  // Layer 4: Foreground shadowed Viking foothills & jagged Nordic pine-forest treeline
  {
    seed: 131,
    baseYFrac: 0.89,
    ampScale: 0.19,
    freq: 4.6,
    parallax: 0.165,
    rockTop: '#121822',
    rockMid: '#0b0f16',
    rockBot: '#06080d',
    shadowSlopeColor: 'rgba(4, 6, 10, 0.62)',
    litSlopeColor: 'rgba(110, 134, 162, 0.05)',
    snowThreshold: 0.76,
    snowAlpha: 0.07,
    crestGlow: 'rgba(130, 154, 180, 0.10)',
    mistColor: 'rgba(8, 12, 19, 0.70)',
    mistHeightFrac: 0.16,
    hasPines: true,
  },
];

function drawVikingMountainPanorama(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  panX: number,
  panY: number
) {
  // 1) Moody Nordic Storm-Night Sky & Pale Glacial Horizon Behind the Peaks
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#070a10');
  sky.addColorStop(0.20, '#0d1522');
  sky.addColorStop(0.46, '#1a273a');
  sky.addColorStop(0.72, '#101723');
  sky.addColorStop(1, '#06080d');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Cold northern moon glow diffusing behind the left-center alpine summits
  const moonX = w * 0.30 + panX * 0.018;
  const moonY = h * 0.17 + panY * 0.012;
  const moonR = Math.max(w, h) * 0.38;
  const moonGlow = ctx.createRadialGradient(moonX, moonY, 6, moonX, moonY, moonR);
  moonGlow.addColorStop(0, 'rgba(196, 222, 248, 0.15)');
  moonGlow.addColorStop(0.30, 'rgba(126, 164, 204, 0.075)');
  moonGlow.addColorStop(1, 'rgba(12, 18, 28, 0)');
  ctx.fillStyle = moonGlow;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal cold Nordic storm-cloud bands in the upper sky
  const cloudGlow = ctx.createRadialGradient(w * 0.72, h * 0.28, 12, w * 0.72, h * 0.28, Math.max(w, h) * 0.44);
  cloudGlow.addColorStop(0, 'rgba(124, 158, 194, 0.085)');
  cloudGlow.addColorStop(1, 'rgba(10, 15, 24, 0)');
  ctx.fillStyle = cloudGlow;
  ctx.fillRect(0, 0, w, h);

  // Aspect-balanced reference height so mountain slopes stay naturally broad (never skinny spikes!)
  const refH = Math.min(h, Math.max(360, w * 0.68));
  const samples = Math.min(260, Math.max(120, Math.round(w / 6)));

  // 2) Draw 4 Continuous Fractal-Ridged Viking Mountain Ranges
  for (const spec of NORDIC_RANGES) {
    const pxShift = Math.max(-w * 0.18, Math.min(w * 0.18, panX * spec.parallax));
    const pyShift = Math.max(-h * 0.07, Math.min(h * 0.07, panY * spec.parallax * 0.55));
    const baseY = h * spec.baseYFrac + pyShift;
    const ampPx = refH * spec.ampScale;

    const xs = new Float32Array(samples + 1);
    const ys = new Float32Array(samples + 1);
    const hs = new Float32Array(samples + 1);

    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      const sx = u * w;
      // Macro valley carving + multi-octave ridged alpine peaks
      const sampleCoord = (u - pxShift / Math.max(1, w)) * spec.freq;
      const macro =
        0.58 +
        0.42 *
          Math.pow(
            0.5 + 0.5 * Math.sin(sampleCoord * 1.45 + spec.seed * 0.55) * Math.cos(sampleCoord * 0.62 - 0.8),
            1.15
          );
      const ridge = alpineRidge1D(sampleCoord, spec.seed);
      const normH = Math.min(1.08, ridge * (0.48 + 0.52 * macro));
      xs[i] = sx;
      hs[i] = normH;
      ys[i] = baseY - normH * ampPx;
    }

    // A) Main Mountain Massif Silhouette
    const massifGrad = ctx.createLinearGradient(0, baseY - ampPx, 0, baseY + h * 0.18);
    massifGrad.addColorStop(0, spec.rockTop);
    massifGrad.addColorStop(0.55, spec.rockMid);
    massifGrad.addColorStop(1, spec.rockBot);
    ctx.fillStyle = massifGrad;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i <= samples; i++) {
      ctx.lineTo(xs[i], ys[i]);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // B) Directional Moonlit vs Shadowed Alpine Cliff Faces (carved along every natural summit & saddle!)
    // Clip to the mountain body so sculpted cliff shadows & snowfields stay strictly inside the massif
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i <= samples; i++) {
      ctx.lineTo(xs[i], ys[i]);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.clip();

    // Carve clean, non-overlapping directional shadow gullies strictly on east-facing (falling) slopes
    let segStart = 0;
    let inFalling = false;
    for (let i = 1; i <= samples; i++) {
      const falling = i < samples && ys[i] > ys[i - 1] + 0.15;
      if (falling && !inFalling) {
        inFalling = true;
        segStart = i - 1;
      } else if ((!falling || i === samples) && inFalling) {
        inFalling = false;
        const segEnd = i;
        if (segEnd - segStart >= 2) {
          const dropY = baseY + h * 0.06;
          const peakX = xs[segStart];
          const peakY = ys[segStart];
          const valX = xs[segEnd];
          const spineX = peakX + (valX - peakX) * 0.22;
          const spineMidY = peakY + (dropY - peakY) * 0.52;

          const shGrad = ctx.createLinearGradient(peakX, peakY, valX, dropY);
          shGrad.addColorStop(0, spec.shadowSlopeColor);
          shGrad.addColorStop(1, 'rgba(6, 9, 15, 0.08)');
          ctx.fillStyle = shGrad;
          ctx.beginPath();
          ctx.moveTo(peakX, peakY);
          for (let k = segStart + 1; k <= segEnd; k++) {
            ctx.lineTo(xs[k], ys[k]);
          }
          ctx.lineTo(valX, dropY);
          ctx.lineTo(spineX, dropY);
          ctx.lineTo(peakX + (valX - peakX) * 0.08, spineMidY);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // C) Crisp Alpine Snowfields & Glacial Frost Ridges clinging to the highest windward crests
    if (spec.snowAlpha > 0.05) {
      let inSnow = false;
      let s0 = 0;
      for (let i = 0; i <= samples; i++) {
        const snowy = i < samples && hs[i] >= spec.snowThreshold;
        if (snowy && !inSnow) {
          inSnow = true;
          s0 = i;
        } else if ((!snowy || i === samples) && inSnow) {
          inSnow = false;
          const s1 = i;
          if (s1 - s0 >= 2) {
            // Find summit inside this snowy crest
            let topY = h;
            let topX = xs[s0];
            for (let k = s0; k <= s1; k++) {
              if (ys[k] < topY) {
                topY = ys[k];
                topX = xs[k];
              }
            }
            const snowDepth = Math.max(14, (baseY - topY) * 0.42);
            const snowGrad = ctx.createLinearGradient(topX, topY, topX + 18, topY + snowDepth);
            snowGrad.addColorStop(0, `rgba(222, 236, 250, ${spec.snowAlpha.toFixed(3)})`);
            snowGrad.addColorStop(0.6, `rgba(182, 206, 232, ${(spec.snowAlpha * 0.42).toFixed(3)})`);
            snowGrad.addColorStop(1, 'rgba(150, 180, 212, 0)');
            ctx.fillStyle = snowGrad;
            ctx.beginPath();
            ctx.moveTo(xs[s0], ys[s0]);
            for (let k = s0 + 1; k <= s1; k++) {
              ctx.lineTo(xs[k], ys[k]);
            }
            // Jagged irregular lower snowline following alpine gullies
            for (let k = s1; k >= s0; k--) {
              const excess = Math.max(0, hs[k] - spec.snowThreshold);
              const gully = 0.55 + 0.9 * valueNoise1D(k * 0.42, spec.seed + 701);
              const drop = Math.min(snowDepth, excess * ampPx * 0.78 * gully);
              ctx.lineTo(xs[k] - drop * 0.14, ys[k] + drop);
            }
            ctx.closePath();
            ctx.fill();
          }
        }
      }
    }
    ctx.restore();

    // D) Fine Moonlit Rim Highlight tracing only sunlit (rising left-to-right) mountain ridges
    ctx.strokeStyle = spec.crestGlow;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    let drawingRim = false;
    for (let i = 1; i <= samples; i++) {
      const litSlope = ys[i] <= ys[i - 1];
      if (litSlope) {
        if (!drawingRim) {
          ctx.moveTo(xs[i - 1], ys[i - 1]);
          drawingRim = true;
        }
        ctx.lineTo(xs[i], ys[i]);
      } else {
        drawingRim = false;
      }
    }
    ctx.stroke();

    // E) Subtle Jagged Nordic Conifer / Pine Forest Silhouette hugging the lowest foothill slopes
    if (spec.hasPines) {
      ctx.fillStyle = '#06080d';
      const treeStep = 10;
      const count = Math.ceil(w / treeStep);
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let ti = 0; ti <= count; ti++) {
        const tx = ti * treeStep;
        const idx = Math.min(samples, Math.max(0, Math.round((tx / Math.max(1, w)) * samples)));
        const groundY = Math.min(h - 4, ys[idx] + 8);
        const treeH = (4 + hash1i(ti * 17, 991) * 11) * Math.min(1.15, refH / 640);
        ctx.lineTo(tx - 3.5, groundY);
        ctx.lineTo(tx, groundY - treeH);
        ctx.lineTo(tx + 3.5, groundY);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    }

    // F) Cold Fjord / Alpine Valley Mist separating each receding mountain chain
    const mistTop = baseY - refH * spec.mistHeightFrac;
    const mistBot = baseY + refH * 0.14;
    const mist = ctx.createLinearGradient(0, mistTop, 0, mistBot);
    mist.addColorStop(0, 'rgba(18, 28, 42, 0)');
    mist.addColorStop(0.62, spec.mistColor);
    mist.addColorStop(1, 'rgba(7, 10, 16, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, mistTop, w, mistBot - mistTop);
  }

  // Ground shadowed dark Nordic valley basin along the bottom edge
  const floor = ctx.createLinearGradient(0, h * 0.80, 0, h);
  floor.addColorStop(0, 'rgba(6, 8, 13, 0)');
  floor.addColorStop(1, 'rgba(4, 6, 10, 0.90)');
  ctx.fillStyle = floor;
  ctx.fillRect(0, h * 0.80, w, h * 0.20);
}

function interpolateColor(t: number, stops: [number, number, number][]): string {
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = stops[idx];
  const b = stops[idx + 1];
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * frac)}, ${Math.round(
    a[1] + (b[1] - a[1]) * frac
  )}, ${Math.round(a[2] + (b[2] - a[2]) * frac)})`;
}

function drawDiamond(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
}

function drawOctagon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  const k = r * 0.42;
  ctx.beginPath();
  ctx.moveTo(cx - k, cy - r);
  ctx.lineTo(cx + k, cy - r);
  ctx.lineTo(cx + r, cy - k);
  ctx.lineTo(cx + r, cy + k);
  ctx.lineTo(cx + k, cy + r);
  ctx.lineTo(cx - k, cy + r);
  ctx.lineTo(cx - r, cy + k);
  ctx.lineTo(cx - r, cy - k);
  ctx.closePath();
}

function drawReticle(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  const arm = Math.max(4, r * 0.42);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - r, cy - r + arm);
  ctx.lineTo(cx - r, cy - r);
  ctx.lineTo(cx - r + arm, cy - r);

  ctx.moveTo(cx + r - arm, cy - r);
  ctx.lineTo(cx + r, cy - r);
  ctx.lineTo(cx + r, cy - r + arm);

  ctx.moveTo(cx + r, cy + r - arm);
  ctx.lineTo(cx + r, cy + r);
  ctx.lineTo(cx + r - arm, cy + r);

  ctx.moveTo(cx - r + arm, cy + r);
  ctx.lineTo(cx - r, cy + r);
  ctx.lineTo(cx - r, cy + r - arm);
  ctx.stroke();
  ctx.restore();
}

export const WarMapCanvas: React.FC<WarMapCanvasProps> = ({
  castles,
  selectedCastleIndex,
  onSelectCastle,
  heatmap,
  showTerritories,
  frontlinesOnly,
  searchQuery,
  watches,
  locale,
  resetSignal,
  zoomSignal,
  focusRequest,
  drawerOpen,
  onCursorCoordsChange,
}) => {
  const t = getDictionary(locale);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 1200, height: 740 });
  const [viewport, setViewport] = useState<Viewport>({ offsetX: 0, offsetY: 0, scale: 1 });
  const [hovered, setHovered] = useState<{ castle: CastleRecord; x: number; y: number } | null>(
    null
  );
  const initializedRef = useRef(false);
  const animTargetRef = useRef<Viewport | null>(null);
  const draggingRef = useRef({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
  });

  const castleMap = useMemo(() => buildCastleMap(castles), [castles]);
  const edges = useMemo(() => extractEdges(castles), [castles]);
  const frontlineSet = useMemo(() => getFrontlineCastleIndices(castles), [castles]);

  const maxCommanders = useMemo(
    () => Math.max(1, ...castles.map((c) => c.commanders || 0)),
    [castles]
  );

  // Tight bounding box around live castles
  const bounds = useMemo(() => {
    if (castles.length === 0) return { minX: -22, maxX: 22, minY: 0, maxY: 22 };
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of castles) {
      if (c.block_x < minX) minX = c.block_x;
      if (c.block_x > maxX) maxX = c.block_x;
      if (c.block_y < minY) minY = c.block_y;
      if (c.block_y > maxY) maxY = c.block_y;
    }
    return { minX: minX - 2, maxX: maxX + 2, minY: minY - 2, maxY: maxY + 2 };
  }, [castles]);

  // Stable world unit scale (px per Atlas block at scale = 1), independent of drawerOpen
  const baseUnitPx = useMemo(() => {
    const spanX = Math.max(8, bounds.maxX - bounds.minX);
    const spanY = Math.max(8, bounds.maxY - bounds.minY);
    return Math.min(size.width / (spanX + 8), size.height / (spanY + 6));
  }, [bounds, size.width, size.height]);

  const cxWorld = (bounds.minX + bounds.maxX) / 2;
  const cyWorld = (bounds.minY + bounds.maxY) / 2;

  // Compute exact clean fit inside the unobstructed viewport (respecting top-left HUD & right drawer)
  const computeFitViewport = useCallback(
    (includeDrawer: boolean): Viewport => {
      const padLeft = 48;
      const padRight = includeDrawer ? 376 : 48;
      const padTop = 128;
      const padBottom = 42;

      const availW = Math.max(240, size.width - padLeft - padRight);
      const availH = Math.max(220, size.height - padTop - padBottom);
      const spanX = Math.max(6, bounds.maxX - bounds.minX);
      const spanY = Math.max(6, bounds.maxY - bounds.minY);

      const targetPxPerUnit = Math.min(availW / spanX, availH / spanY);
      const scale = Math.max(0.45, Math.min(2.2, targetPxPerUnit / Math.max(1, baseUnitPx)));

      const safeCenterX = padLeft + availW / 2;
      const safeCenterY = padTop + availH / 2;

      return {
        scale,
        offsetX: safeCenterX - size.width / 2,
        offsetY: safeCenterY - size.height / 2,
      };
    },
    [bounds, baseUnitPx, size.width, size.height]
  );

  // Transparent world-space Faction Territory Banner Wash (lightweight & airy so the Viking mountains
  // stay clearly visible right behind the strongholds!). Computed once per league/castle update.
  const territoryCanvas = useMemo(() => {
    if (typeof document === 'undefined' || !showTerritories || frontlinesOnly || castles.length === 0) {
      return null;
    }
    const pad = 10;
    const minX = bounds.minX - pad;
    const maxX = bounds.maxX + pad;
    const minY = bounds.minY - pad;
    const maxY = bounds.maxY + pad;
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);

    const vw = 520;
    const vh = Math.max(260, Math.min(420, Math.round(vw * (spanY / spanX))));
    const off = document.createElement('canvas');
    off.width = vw;
    off.height = vh;
    const octx = off.getContext('2d');
    if (!octx) return null;

    const img = octx.createImageData(vw, vh);
    const factionCode: Record<FactionName, number> = { Ezomyte: 1, Maraketh: 2, Karui: 3 };
    const codeToRgb: Record<number, [number, number, number]> = {
      1: FACTION_RGB.Ezomyte,
      2: FACTION_RGB.Maraketh,
      3: FACTION_RGB.Karui,
    };
    const maxR = 4.6;
    const maxRSq = maxR * maxR;

    for (let py = 0; py < vh; py++) {
      const wy = maxY - (py / (vh - 1)) * spanY;
      for (let px = 0; px < vw; px++) {
        const wx = minX + (px / (vw - 1)) * spanX;
        const warpX = (fbm2D(wx * 0.16 + 3.1, wy * 0.16 - 2.4) - 0.5) * 1.1;
        const warpY = (fbm2D(wx * 0.16 - 2.9, wy * 0.16 + 4.7) - 0.5) * 1.1;
        const vwx = wx + warpX;
        const vwy = wy + warpY;

        let best1Sq = maxRSq;
        let best2Sq = maxRSq;
        let f1 = 0;
        let f2 = 0;
        for (let i = 0; i < castles.length; i++) {
          const c = castles[i];
          const dxv = vwx - c.block_x;
          const dyv = vwy - c.block_y;
          const d2v = dxv * dxv + dyv * dyv;
          if (d2v < best1Sq) {
            best2Sq = best1Sq;
            f2 = f1;
            best1Sq = d2v;
            f1 = factionCode[c.faction];
          } else if (d2v < best2Sq) {
            best2Sq = d2v;
            f2 = factionCode[c.faction];
          }
        }

        if (f1 === 0) continue;
        const d1 = Math.sqrt(best1Sq);
        const fade = Math.max(0, 1 - d1 / maxR);
        const [fr, fg, fb] = codeToRgb[f1];

        let r = fr;
        let g = fg;
        let b = fb;
        let alpha = fade * fade * 0.15;

        // Crisp subtle contested frontline border between rival faction territories
        if (f2 && f2 !== f1 && d1 < 3.4) {
          const margin = Math.sqrt(best2Sq) - d1;
          if (margin < 0.22) {
            const near = Math.max(0, 1 - d1 / 3.4);
            const border = (1 - margin / 0.22) * near;
            r = 228;
            g = 186;
            b = 112;
            alpha = Math.max(alpha, border * 0.34);
          }
        }

        const pIdx = (py * vw + px) * 4;
        img.data[pIdx] = r;
        img.data[pIdx + 1] = g;
        img.data[pIdx + 2] = b;
        img.data[pIdx + 3] = Math.min(255, Math.round(alpha * 255));
      }
    }

    octx.putImageData(img, 0, 0);
    return { canvas: off, minX, maxX, minY, maxY };
  }, [castles, bounds, showTerritories, frontlinesOnly]);

  const watchedSets = useMemo(() => {
    const ids = new Set<number>();
    const accounts = new Set<string>();
    for (const w of watches) {
      if (w.targetType === 'castle' && w.castleIndex !== undefined) ids.add(w.castleIndex);
      if (w.targetType === 'account' && w.account) accounts.add(w.account.toLowerCase());
    }
    return { ids, accounts };
  }, [watches]);

  const matchingSet = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    const set = new Set<number>();
    const numeric = q.startsWith('#') ? q.slice(1) : q;
    for (const c of castles) {
      if (
        c.account.toLowerCase().includes(q) ||
        c.faction.toLowerCase().includes(q) ||
        String(c.index) === numeric
      ) {
        set.add(c.index);
      }
    }
    return set;
  }, [castles, searchQuery]);

  // Measure container cleanly
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setSize({ width: Math.floor(width), height: Math.floor(height) });
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Auto-fit once when initial castles arrive
  useEffect(() => {
    if (castles.length > 0 && !initializedRef.current) {
      initializedRef.current = true;
      setViewport(computeFitViewport(drawerOpen));
    }
  }, [castles.length, computeFitViewport, drawerOpen]);

  // Explicit reset (league switch or Reset View button) — smooth lerp transition
  useEffect(() => {
    if (resetSignal > 0) {
      animTargetRef.current = computeFitViewport(drawerOpen);
    }
  }, [resetSignal]);

  // Explicit +/- zoom buttons centered on safe viewport center
  useEffect(() => {
    if (!zoomSignal) return;
    const padRight = drawerOpen ? 340 : 0;
    const safeCx = (size.width - padRight) / 2 - size.width / 2;
    const safeCy = 40;
    const factor = zoomSignal.delta > 0 ? 1.28 : 1 / 1.28;
    const base = animTargetRef.current ?? viewport;
    const nextScale = Math.max(0.45, Math.min(6, base.scale * factor));
    const ratio = nextScale / base.scale;
    animTargetRef.current = {
      scale: nextScale,
      offsetX: safeCx - (safeCx - base.offsetX) * ratio,
      offsetY: safeCy - (safeCy - base.offsetY) * ratio,
    };
  }, [zoomSignal]);

  // Smooth repeatable camera glide to a specific castle (waits cleanly if target league snapshot is still loading!)
  const pendingFocusRef = useRef<FocusRequest | null>(null);
  useEffect(() => {
    if (!focusRequest) {
      pendingFocusRef.current = null;
      return;
    }
    pendingFocusRef.current = focusRequest;
  }, [focusRequest]);

  useEffect(() => {
    const req = pendingFocusRef.current;
    if (!req) return;
    const target = castleMap.get(req.index);
    if (!target) return;
    pendingFocusRef.current = null;
    const safeCenterX = (size.width - (drawerOpen ? 340 : 0)) / 2;
    const safeCenterY = (size.height + 84) / 2;
    const base = animTargetRef.current ?? viewport;
    const targetScale = Math.max(base.scale, 1.6);
    animTargetRef.current = {
      scale: targetScale,
      offsetX:
        safeCenterX - size.width / 2 - (target.block_x - cxWorld) * baseUnitPx * targetScale,
      offsetY:
        safeCenterY - size.height / 2 + (target.block_y - cyWorld) * baseUnitPx * targetScale,
    };
  }, [focusRequest, castleMap, size.width, size.height, drawerOpen, cxWorld, cyWorld, baseUnitPx]);

  // Smooth camera glide tick
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const goal = animTargetRef.current;
      if (!goal) return;
      setViewport((prev) => {
        const dx = goal.offsetX - prev.offsetX;
        const dy = goal.offsetY - prev.offsetY;
        const ds = goal.scale - prev.scale;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(ds) < 0.004) {
          animTargetRef.current = null;
          return goal;
        }
        const k = 0.22;
        return {
          offsetX: prev.offsetX + dx * k,
          offsetY: prev.offsetY + dy * k,
          scale: prev.scale + ds * k,
        };
      });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Exact invariant projection: centerX/Y are always size/2 -> zero drift on zoom or drawer toggle!
  const project = useCallback(
    (bx: number, by: number, vp = viewport) => ({
      x: size.width / 2 + (bx - cxWorld) * baseUnitPx * vp.scale + vp.offsetX,
      y: size.height / 2 - (by - cyWorld) * baseUnitPx * vp.scale + vp.offsetY,
    }),
    [size.width, size.height, cxWorld, cyWorld, baseUnitPx, viewport]
  );

  const unproject = useCallback(
    (sx: number, sy: number) => ({
      x: Math.round(cxWorld + (sx - size.width / 2 - viewport.offsetX) / (baseUnitPx * viewport.scale)),
      y: Math.round(cyWorld - (sy - size.height / 2 - viewport.offsetY) / (baseUnitPx * viewport.scale)),
    }),
    [size.width, size.height, cxWorld, cyWorld, baseUnitPx, viewport]
  );

  // Throttled 30fps crisp Canvas renderer (low GPU overhead alongside PoE2)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastRender = 0;

    const draw = (timeMs: number) => {
      rafId = requestAnimationFrame(draw);
      if (timeMs - lastRender < 32) return; // ~30fps cap for crisp animation without wasting GPU
      lastRender = timeMs;

      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.floor(size.width * dpr);
      const targetH = Math.floor(size.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.save();
      ctx.scale(dpr, dpr);

      // 1) Viking / Nordic Jagged Mountain Panorama with subtle pan parallax
      drawVikingMountainPanorama(ctx, size.width, size.height, viewport.offsetX, viewport.offsetY);

      // 2) Airy Translucent Faction Territory Banners & Contested Frontier Borders (keeps mountains crisp!)
      if (territoryCanvas) {
        const tl = project(territoryCanvas.minX, territoryCanvas.maxY);
        const br = project(territoryCanvas.maxX, territoryCanvas.minY);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(territoryCanvas.canvas, tl.x, tl.y, br.x - tl.x, br.y - tl.y);
        ctx.restore();
      }

      // 3) Drifting Cold Nordic Highland Mist Clouds across the mountain valleys
      ctx.save();
      const mistT = timeMs * 0.000045;
      for (let i = 0; i < 6; i++) {
        const baseX = ((i * 239 + 61) % 997) / 997;
        const baseY = 0.28 + ((i * 193 + 47) % 503) / 900;
        const sx = (((baseX + mistT * (0.45 + (i % 3) * 0.22)) % 1.35) - 0.175) * size.width;
        const sy = (baseY + Math.sin(mistT * 2.5 + i) * 0.025) * size.height;
        const sr = Math.max(170, Math.min(size.width, size.height) * (0.24 + (i % 3) * 0.08));
        const mistCloud = ctx.createRadialGradient(sx, sy, 8, sx, sy, sr);
        mistCloud.addColorStop(0, 'rgba(136, 168, 202, 0.055)');
        mistCloud.addColorStop(0.55, 'rgba(26, 38, 56, 0.035)');
        mistCloud.addColorStop(1, 'rgba(10, 14, 22, 0)');
        ctx.fillStyle = mistCloud;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 4) Edges — Battle-Scarred Troop Supply Roads & Fiery Contested Siege Vectors
      const dashFlow = -(timeMs * 0.024) % 10;
      for (const edge of edges) {
        if (frontlinesOnly && !edge.isFrontline) continue;
        const a = castleMap.get(edge.from);
        const b = castleMap.get(edge.to);
        if (!a || !b) continue;
        const pa = project(a.block_x, a.block_y);
        const pb = project(b.block_x, b.block_y);

        const isSelEdge =
          selectedCastleIndex !== null &&
          (edge.from === selectedCastleIndex || edge.to === selectedCastleIndex);

        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const dist = Math.hypot(dx, dy) || 1;
        const bendSign = (edge.from * 31 + edge.to * 17) % 2 === 0 ? 1 : -1;
        const bend = Math.min(12, dist * 0.08) * bendSign;
        const cpx = (pa.x + pb.x) / 2 - (dy / dist) * bend;
        const cpy = (pa.y + pb.y) / 2 + (dx / dist) * bend;
        const midX = 0.25 * pa.x + 0.5 * cpx + 0.25 * pb.x;
        const midY = 0.25 * pa.y + 0.5 * cpy + 0.25 * pb.y;

        ctx.save();
        // Scorched shadow casing under every route for crisp readability over textured earth
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.quadraticCurveTo(cpx, cpy, pb.x, pb.y);
        ctx.strokeStyle = edge.isFrontline ? 'rgba(220, 62, 26, 0.22)' : 'rgba(6, 5, 6, 0.62)';
        ctx.lineWidth = isSelEdge ? 5 : edge.isFrontline ? 6 : 2.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.quadraticCurveTo(cpx, cpy, pb.x, pb.y);

        if (isSelEdge) {
          ctx.strokeStyle = '#f5d78e';
          ctx.lineWidth = 2.2;
          ctx.shadowColor = 'rgba(240, 196, 110, 0.72)';
          ctx.shadowBlur = 9;
        } else if (edge.isFrontline) {
          ctx.strokeStyle = 'rgba(246, 94, 58, 0.88)';
          ctx.lineWidth = 1.55;
          ctx.setLineDash([6, 4]);
          ctx.lineDashOffset = dashFlow;
        } else {
          const [fr, fg, fb] = FACTION_RGB[edge.fromFaction];
          ctx.strokeStyle = `rgba(${fr}, ${fg}, ${fb}, 0.28)`;
          ctx.lineWidth = 1.05;
        }
        ctx.stroke();

        if (edge.isFrontline && !isSelEdge) {
          ctx.setLineDash([]);
          const clashPulse = 0.75 + 0.25 * Math.sin(timeMs * 0.006 + edge.from + edge.to);
          const clashGlow = ctx.createRadialGradient(midX, midY, 0, midX, midY, 9 * clashPulse);
          clashGlow.addColorStop(0, 'rgba(255, 196, 108, 0.75)');
          clashGlow.addColorStop(0.5, 'rgba(232, 74, 34, 0.35)');
          clashGlow.addColorStop(1, 'rgba(217, 72, 72, 0)');
          ctx.fillStyle = clashGlow;
          ctx.beginPath();
          ctx.arc(midX, midY, 9 * clashPulse, 0, Math.PI * 2);
          ctx.fill();

          drawDiamond(ctx, midX, midY, 2.4);
          ctx.fillStyle = '#ffe2a6';
          ctx.fill();
        }
        ctx.restore();
      }

      const pulse = (Math.sin(timeMs / 360) + 1) / 2;
      const placedLabels: { x1: number; y1: number; x2: number; y2: number }[] = [];

      // Draw Tier 1 -> Tier 2 -> Tier 3 -> Selected so big/selected citadels always stay on top
      const ordered = [...castles].sort((a, b) => {
        const sa = a.index === selectedCastleIndex ? 1e9 : a.commanders;
        const sb = b.index === selectedCastleIndex ? 1e9 : b.commanders;
        return sa - sb;
      });

      // 5) Stronghold Citadels
      for (const c of ordered) {
        const isFront = frontlineSet.has(c.index);
        if (frontlinesOnly && !isFront) continue;

        const p = project(c.block_x, c.block_y);
        if (p.x < -40 || p.x > size.width + 40 || p.y < -40 || p.y > size.height + 40) continue;

        const isSelected = c.index === selectedCastleIndex;
        const isHovered = hovered?.castle.index === c.index;
        const isWatched =
          watchedSets.ids.has(c.index) || watchedSets.accounts.has(c.account.toLowerCase());
        const isSearchDimmed = matchingSet !== null && !matchingSet.has(c.index);
        const isSearchMatch = matchingSet !== null && matchingSet.has(c.index);
        const bloodMoon = isBloodMoonActive(c);
        const underAttack = isUnderAttack(c);

        const tier: 1 | 2 | 3 = c.commanders >= 200 ? 3 : c.commanders >= 25 ? 2 : 1;
        const scaleClamp = Math.min(1.45, Math.max(0.75, Math.sqrt(viewport.scale)));
        const r = (tier === 3 ? 11 : tier === 2 ? 7.4 : 5.2) * scaleClamp;

        let fillColor = FACTION_COLORS[c.faction].primary;
        if (heatmap === 'commanders') {
          const logCmd = Math.log10(1 + Math.max(0, c.commanders)) / Math.log10(1 + maxCommanders);
          fillColor = interpolateColor(logCmd, [
            [48, 48, 56],
            [184, 134, 58],
            [228, 197, 128],
            [255, 250, 232],
          ]);
        } else if (heatmap === 'strength') {
          fillColor = interpolateColor(c.relative_strength, [
            [217, 72, 72],
            [217, 155, 56],
            [61, 184, 133],
          ]);
        } else if (heatmap === 'vulnerability') {
          const vuln = computeVulnerabilityScore(c, castleMap);
          fillColor =
            vuln === 0
              ? 'rgba(82, 82, 91, 0.45)'
              : interpolateColor(vuln, [
                  [217, 155, 56],
                  [235, 110, 52],
                  [217, 72, 72],
                ]);
        }

        ctx.save();
        if (isSearchDimmed) ctx.globalAlpha = 0.16;

        // Flickering war-brazier light pool cast by every citadel onto the scorched battlefield
        const [fr, fg, fb] = FACTION_RGB[c.faction];
        const flicker = 0.92 + 0.08 * Math.sin(timeMs * 0.0055 + c.index * 1.9);
        const haloR = r * (tier === 3 ? 3.8 : tier === 2 ? 2.8 : 2.1) * flicker;
        const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, haloR);
        const haloAlpha = (isSelected ? 0.48 : tier === 3 ? 0.38 : tier === 2 ? 0.27 : 0.19) * flicker;
        halo.addColorStop(0, `rgba(${fr}, ${fg}, ${fb}, ${haloAlpha.toFixed(3)})`);
        halo.addColorStop(1, `rgba(${fr}, ${fg}, ${fb}, 0)`);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
        ctx.fill();

        if (bloodMoon || underAttack) {
          // Expanding dual siege shockwave diamond rings on active sieges / Blood Moons
          const wave1 = (timeMs * 0.0009 + c.index * 0.13) % 1;
          const wave2 = (wave1 + 0.5) % 1;
          for (const w of [wave1, wave2]) {
            drawDiamond(ctx, p.x, p.y, r + 3 + w * 18);
            ctx.strokeStyle = bloodMoon
              ? `rgba(235, 68, 52, ${((1 - w) * 0.72).toFixed(3)})`
              : `rgba(242, 158, 56, ${((1 - w) * 0.65).toFixed(3)})`;
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }
        }

        if (tier === 3 || isSelected) {
          ctx.beginPath();
          ctx.arc(
            p.x,
            p.y,
            r + 4.5,
            -Math.PI / 2,
            -Math.PI / 2 + Math.PI * 2 * Math.max(0.05, c.relative_strength)
          );
          ctx.strokeStyle = isSelected ? '#e4c580' : 'rgba(228, 197, 128, 0.5)';
          ctx.lineWidth = 1.35;
          ctx.stroke();
        }

        if (tier === 3) {
          drawOctagon(ctx, p.x, p.y, r);
          ctx.fillStyle = '#09090b';
          ctx.fill();
          ctx.strokeStyle = isHovered ? '#ffffff' : fillColor;
          ctx.lineWidth = 2;
          ctx.stroke();
          drawDiamond(ctx, p.x, p.y, r * 0.54);
          ctx.fillStyle = fillColor;
          ctx.fill();
        } else if (tier === 2) {
          drawDiamond(ctx, p.x, p.y, r);
          ctx.fillStyle = '#09090b';
          ctx.fill();
          ctx.strokeStyle = isHovered ? '#ffffff' : fillColor;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          drawDiamond(ctx, p.x, p.y, r * 0.46);
          ctx.fillStyle = fillColor;
          ctx.fill();
        } else {
          drawDiamond(ctx, p.x, p.y, r);
          ctx.fillStyle = fillColor;
          ctx.fill();
          ctx.strokeStyle = isHovered ? '#ffffff' : '#070708';
          ctx.lineWidth = isHovered ? 1.4 : 1;
          ctx.stroke();
        }

        if (isSelected) {
          drawReticle(ctx, p.x, p.y, r + 8.5, '#e4c580');
        } else if (isSearchMatch) {
          drawReticle(ctx, p.x, p.y, r + 6.5, '#ffffff');
        }

        if (isWatched) {
          ctx.fillStyle = '#e4c580';
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - r - 9);
          ctx.lineTo(p.x + 3.5, p.y - r - 4);
          ctx.lineTo(p.x - 3.5, p.y - r - 4);
          ctx.closePath();
          ctx.fill();
        }

        // Collision-culled mono labels so dense strongholds never overlap into text soup
        const wantsLabel = tier === 3 || viewport.scale >= 1.55 || isSelected || isSearchMatch;
        if (wantsLabel) {
          const tag =
            tier === 3 && viewport.scale < 1.35
              ? `#${c.index} · ${formatNumber(c.commanders)}`
              : `#${c.index}`;
          ctx.font = `${isSelected || tier === 3 ? '600 ' : ''}10px "JetBrains Mono", monospace`;
          const tw = ctx.measureText(tag).width + 6;
          const bx1 = p.x - tw / 2;
          const by1 = p.y + r + 4;
          const bx2 = p.x + tw / 2;
          const by2 = by1 + 12;

          const collides =
            !isSelected &&
            placedLabels.some((b) => !(bx2 < b.x1 || bx1 > b.x2 || by2 < b.y1 || by1 > b.y2));

          if (!collides) {
            placedLabels.push({ x1: bx1, y1: by1, x2: bx2, y2: by2 });
            ctx.textAlign = 'center';
            ctx.fillStyle = isSelected ? '#fff4d6' : 'rgba(230, 228, 222, 0.88)';
            ctx.fillText(tag, p.x, by1 + 9);
          }
        }

        ctx.restore();
      }

      // 6) Wind-Swept Nordic Snow & Highland Ash Flurries + Deep Iron Vignette
      ctx.save();
      const windSpeed = timeMs * 0.000038;
      for (let i = 0; i < 56; i++) {
        const seedX = hash2i(i * 13 + 7, 31);
        const seedY = hash2i(i * 23 + 5, 97);
        const spd = 0.55 + (i % 5) * 0.24;
        const progY = (seedY + windSpeed * spd * 0.82) % 1;
        const driftX = (seedX + windSpeed * spd * 1.15) % 1;
        const sway = Math.sin(timeMs * 0.0014 + i * 2.3) * 14;
        const sx = driftX * size.width + sway;
        const sy = progY * size.height;
        const lifeAlpha = Math.sin(progY * Math.PI);
        const alpha = lifeAlpha * (i % 4 === 0 ? 0.42 : 0.22);
        const sr = i % 6 === 0 ? 1.65 : 1.05;

        ctx.fillStyle = `rgba(208, 224, 242, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      const vig = ctx.createRadialGradient(
        size.width * 0.5,
        size.height * 0.48,
        Math.min(size.width, size.height) * 0.36,
        size.width * 0.5,
        size.height * 0.48,
        Math.max(size.width, size.height) * 0.76
      );
      vig.addColorStop(0, 'rgba(7, 10, 16, 0)');
      vig.addColorStop(1, 'rgba(4, 6, 10, 0.62)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, size.width, size.height);

      ctx.restore();
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [
    castles,
    castleMap,
    edges,
    frontlineSet,
    size,
    viewport,
    heatmap,
    showTerritories,
    frontlinesOnly,
    selectedCastleIndex,
    hovered,
    matchingSet,
    watchedSets,
    maxCommanders,
    territoryCanvas,
    project,
    unproject,
  ]);

  const findCastleAt = (clientX: number, clientY: number): CastleRecord | null => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const mx = clientX - rect.left;
    const my = clientY - rect.top;

    let closest: CastleRecord | null = null;
    let minDist = Math.max(16, 14 * Math.sqrt(viewport.scale));
    for (const c of castles) {
      if (frontlinesOnly && !frontlineSet.has(c.index)) continue;
      const p = project(c.block_x, c.block_y);
      const d = Math.hypot(p.x - mx, p.y - my);
      if (d < minDist) {
        minDist = d;
        closest = c;
      }
    }
    return closest;
  };

  // Non-passive native wheel listener so Chromium/WebView2 never logs passive preventDefault errors
  const sizeRef = useRef(size);
  sizeRef.current = size;
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      animTargetRef.current = null;
      const rect = el.getBoundingClientRect();
      const s = sizeRef.current;
      const mx = e.clientX - rect.left - s.width / 2;
      const my = e.clientY - rect.top - s.height / 2;
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      setViewport((prev) => {
        const nextScale = Math.max(0.45, Math.min(6, prev.scale * factor));
        const ratio = nextScale / prev.scale;
        return {
          scale: nextScale,
          offsetX: mx - (mx - prev.offsetX) * ratio,
          offsetY: my - (my - prev.offsetY) * ratio,
        };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    animTargetRef.current = null;
    draggingRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origOffsetX: viewport.offsetX,
      origOffsetY: viewport.offsetY,
    };
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    const hit = findCastleAt(e.clientX, e.clientY);
    if (!hit) return;
    onSelectCastle(hit.index);
    const safeCenterX = (size.width - (drawerOpen ? 340 : 0)) / 2;
    const safeCenterY = (size.height + 84) / 2;
    const targetScale = Math.max(viewport.scale * 1.45, 2.0);
    animTargetRef.current = {
      scale: Math.min(5.5, targetScale),
      offsetX:
        safeCenterX - size.width / 2 - (hit.block_x - cxWorld) * baseUnitPx * Math.min(5.5, targetScale),
      offsetY:
        safeCenterY - size.height / 2 + (hit.block_y - cyWorld) * baseUnitPx * Math.min(5.5, targetScale),
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (rect && onCursorCoordsChange) {
      onCursorCoordsChange(unproject(e.clientX - rect.left, e.clientY - rect.top));
    }

    if (draggingRef.current.active) {
      const dx = e.clientX - draggingRef.current.startX;
      const dy = e.clientY - draggingRef.current.startY;
      if (Math.hypot(dx, dy) > 4) draggingRef.current.moved = true;
      setViewport((prev) => ({
        ...prev,
        offsetX: draggingRef.current.origOffsetX + dx,
        offsetY: draggingRef.current.origOffsetY + dy,
      }));
      setHovered(null);
      return;
    }

    const hit = findCastleAt(e.clientX, e.clientY);
    if (hit && rect) {
      setHovered({
        castle: hit,
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      });
    } else {
      setHovered(null);
    }
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const wasMoved = draggingRef.current.moved;
    draggingRef.current.active = false;
    if (!wasMoved) {
      const hit = findCastleAt(e.clientX, e.clientY);
      onSelectCastle(hit ? hit.index : null);
    }
  };

  const maxTooltipX = Math.max(12, size.width - (drawerOpen ? 565 : 225));

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#070708] select-none">
      <canvas
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onMouseLeave={() => {
          draggingRef.current.active = false;
          setHovered(null);
          onCursorCoordsChange?.(null);
        }}
        className={`h-full w-full ${hovered ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}`}
      />

      {/* Heatmap Gradient Pill (only displayed when a gradient heatmap is active) */}
      {heatmap !== 'factions' && (
        <div className="pointer-events-none absolute top-16 left-3.5 z-10 flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#101219]/88 px-3 py-1 font-mono-num text-[9.5px] tracking-wider text-stone-300 uppercase backdrop-blur-md">
          {heatmap === 'commanders' ? (
            <>
              <span>{t.war.legendLow}</span>
              <span className="h-1.5 w-24 rounded-full bg-gradient-to-r from-[#303038] via-[#b8863a] to-[#fffae8]" />
              <span>{t.war.legendHigh}</span>
            </>
          ) : heatmap === 'strength' ? (
            <>
              <span>{t.war.legendWeak}</span>
              <span className="h-1.5 w-24 rounded-full bg-gradient-to-r from-[#d94848] via-[#d99b38] to-[#3db885]" />
              <span>{t.war.legendStrong}</span>
            </>
          ) : (
            <>
              <span>{t.war.legendSafe}</span>
              <span className="h-1.5 w-24 rounded-full bg-gradient-to-r from-[#52525b] via-[#d99b38] to-[#d94848]" />
              <span>{t.war.legendExposed}</span>
            </>
          )}
        </div>
      )}

      {hovered && (
        <div
          className="pointer-events-none absolute z-30 w-54 rounded-xl border border-[#c8a258]/40 bg-[#11131b]/95 px-3.5 py-2.5 text-[11px] shadow-2xl backdrop-blur-md"
          style={{
            left: Math.min(maxTooltipX, Math.max(12, hovered.x + 16)),
            top: Math.min(size.height - 110, Math.max(12, hovered.y - 12)),
          }}
        >
          <div className="flex items-center justify-between gap-2 pb-1.5">
            <span className="font-display text-xs font-bold text-[#e4c580] uppercase">
              {t.war.citadel} #{hovered.castle.index}
            </span>
            <span
              className="rounded-full px-2 py-0.5 font-mono-num text-[9.5px] font-semibold uppercase"
              style={{
                backgroundColor: FACTION_COLORS[hovered.castle.faction].bg,
                color: FACTION_COLORS[hovered.castle.faction].primary,
              }}
            >
              {hovered.castle.faction}
            </span>
          </div>
          <div className="truncate font-medium text-stone-100">{hovered.castle.account}</div>
          <div className="mt-2 grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-1.5 font-mono-num text-[10px] text-stone-400">
            <span>
              CMD <strong className="text-stone-100">{formatNumber(hovered.castle.commanders)}</strong>
            </span>
            <span>
              STR{' '}
              <strong className="text-[#3db885]">
                {Math.round(hovered.castle.relative_strength * 100)}%
              </strong>
            </span>
            <span className="text-right text-stone-500">
              [{hovered.castle.block_x},{hovered.castle.block_y}]
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
