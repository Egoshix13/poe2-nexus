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

// Flat 2D Cartographic Viking War-Table Map symbols & deterministic layout (100% flat top-down, zero 3D!)
interface FlatMountainPeak {
  wx: number;
  wy: number;
  wUnits: number; // width in world units
  hUnits: number; // height in world units
  skew: number;
  tall: boolean;
  seed: number;
}

interface FlatPineTuft {
  wx: number;
  wy: number;
  sizeUnits: number;
  seed: number;
}

function drawFlatCartoMountain(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  wPx: number,
  hPx: number,
  skew: number,
  tall: boolean,
  seed: number
) {
  const halfW = wPx * 0.5;
  const tipX = cx + skew * halfW * 0.28;
  const tipY = baseY - hPx;
  const lx = cx - halfW;
  const rx = cx + halfW;

  // Slightly broken organic left/right shoulders (hand-inked flat map silhouette)
  const lMidX = lx + (tipX - lx) * 0.48;
  const lMidY = baseY - hPx * (0.44 + (seed % 0.12));
  const rMidX = tipX + (rx - tipX) * 0.52;
  const rMidY = baseY - hPx * (0.42 + ((seed * 3.7) % 0.14));

  // Spine descending from summit to base (splits flat inked face & flat shaded hatch side)
  const sp1X = tipX + (0.04 + skew * 0.18) * halfW;
  const sp1Y = tipY + hPx * 0.48;
  const sp2X = cx + skew * halfW * 0.12;

  // 1) Matte dark parchment base fill so overlapping peaks mask the ones behind cleanly
  ctx.fillStyle = '#10131b';
  ctx.beginPath();
  ctx.moveTo(lx, baseY);
  ctx.lineTo(lMidX, lMidY);
  ctx.lineTo(tipX, tipY);
  ctx.lineTo(rMidX, rMidY);
  ctx.lineTo(rx, baseY);
  ctx.closePath();
  ctx.fill();

  // 2) Subtle flat matte fill on the lit left slope (flat 2-tone ink, NO 3D gradient!)
  ctx.fillStyle = tall ? 'rgba(148, 162, 184, 0.10)' : 'rgba(138, 152, 174, 0.075)';
  ctx.beginPath();
  ctx.moveTo(lx, baseY);
  ctx.lineTo(lMidX, lMidY);
  ctx.lineTo(tipX, tipY);
  ctx.lineTo(sp1X, sp1Y);
  ctx.lineTo(sp2X, baseY);
  ctx.closePath();
  ctx.fill();

  // 3) Flat inked shadow fill on the right slope
  ctx.fillStyle = 'rgba(6, 8, 12, 0.52)';
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(rMidX, rMidY);
  ctx.lineTo(rx, baseY);
  ctx.lineTo(sp2X, baseY);
  ctx.lineTo(sp1X, sp1Y);
  ctx.closePath();
  ctx.fill();

  // 4) Flat Viking / Tolkien ink pen-hatch strokes on the shaded flank
  ctx.strokeStyle = 'rgba(146, 158, 178, 0.18)';
  ctx.lineWidth = Math.max(0.7, Math.min(1.15, wPx * 0.022));
  ctx.beginPath();
  const hatches = tall ? 3 : 2;
  for (let i = 1; i <= hatches; i++) {
    const f = i / (hatches + 0.85);
    const hx1 = tipX + (sp1X - tipX) * f + (i === hatches ? (sp2X - sp1X) * 0.45 : 0);
    const hy1 = tipY + hPx * (f * 0.72);
    const hx2 = hx1 + halfW * (0.28 + f * 0.28);
    const hy2 = Math.min(baseY - 1, hy1 + hPx * 0.24);
    ctx.moveTo(hx1, hy1);
    ctx.lineTo(hx2, hy2);
  }
  ctx.stroke();

  // 5) Crisp flat snow-crest ink cap on tall peaks (minimal flat 2D wedge)
  if (tall && hPx >= 11) {
    ctx.fillStyle = 'rgba(208, 220, 236, 0.14)';
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - halfW * 0.28, tipY + hPx * 0.30);
    ctx.lineTo(tipX - halfW * 0.06, tipY + hPx * 0.23);
    ctx.lineTo(tipX + (sp1X - tipX) * 0.62, tipY + hPx * 0.31);
    ctx.closePath();
    ctx.fill();
  }

  // 6) Clean hand-drawn ink outer ridge outline & central spine
  ctx.strokeStyle = tall ? 'rgba(176, 188, 206, 0.36)' : 'rgba(154, 168, 188, 0.27)';
  ctx.lineWidth = Math.max(0.85, Math.min(1.45, wPx * 0.026));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(lx, baseY);
  ctx.lineTo(lMidX, lMidY);
  ctx.lineTo(tipX, tipY);
  ctx.lineTo(rMidX, rMidY);
  ctx.lineTo(rx, baseY);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(154, 168, 188, 0.22)';
  ctx.lineWidth = Math.max(0.75, Math.min(1.15, wPx * 0.02));
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(sp1X, sp1Y);
  ctx.lineTo(sp2X, baseY - hPx * 0.08);
  ctx.stroke();
}

function drawFlatCartoPine(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  hPx: number
) {
  const halfW = hPx * 0.42;
  ctx.strokeStyle = 'rgba(126, 146, 160, 0.24)';
  ctx.fillStyle = 'rgba(18, 24, 32, 0.65)';
  ctx.lineWidth = Math.max(0.7, Math.min(1.1, hPx * 0.09));
  ctx.beginPath();
  ctx.moveTo(cx, baseY - hPx);
  ctx.lineTo(cx - halfW, baseY - hPx * 0.22);
  ctx.lineTo(cx + halfW, baseY - hPx * 0.22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx, baseY - hPx * 0.22);
  ctx.lineTo(cx, baseY);
  ctx.stroke();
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

  // World-space Flat 2D Cartographic Base: clean flat topographic contour lines + matte faction territory washes
  // (100% flat top-down Viking war-table aesthetic — zero 3D heightmap shading, zero sky, zero globe!)
  const flatMapCanvas = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const pad = 26;
    const minX = bounds.minX - pad;
    const maxX = bounds.maxX + pad;
    const minY = bounds.minY - pad;
    const maxY = bounds.maxY + pad;
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);

    const vw = 820;
    const vh = Math.max(420, Math.min(640, Math.round(vw * (spanY / spanX))));
    const off = document.createElement('canvas');
    off.width = vw;
    off.height = vh;
    const octx = off.getContext('2d');
    if (!octx) return null;

    const img = octx.createImageData(vw, vh);
    const topoField = new Float32Array(vw * vh);
    const factionCode: Record<FactionName, number> = { Ezomyte: 1, Maraketh: 2, Karui: 3 };
    const codeToRgb: Record<number, [number, number, number]> = {
      1: FACTION_RGB.Ezomyte,
      2: FACTION_RGB.Maraketh,
      3: FACTION_RGB.Karui,
    };
    const showFacWash = showTerritories && !frontlinesOnly && castles.length > 0;
    const maxR = 4.9;
    const maxRSq = maxR * maxR;

    // Pass 1: Smooth flat topographic elevation field for crisp 2D map contour lines
    for (let py = 0; py < vh; py++) {
      const wy = maxY - (py / (vh - 1)) * spanY;
      for (let px = 0; px < vw; px++) {
        const wx = minX + (px / (vw - 1)) * spanX;
        topoField[py * vw + px] = fbm2D(wx * 0.085 + 2.4, wy * 0.085 - 1.7);
      }
    }

    // Pass 2: Render crisp flat hairline contour lines + flat matte faction territories & contested ink borders
    for (let py = 0; py < vh; py++) {
      const wy = maxY - (py / (vh - 1)) * spanY;
      for (let px = 0; px < vw; px++) {
        const wx = minX + (px / (vw - 1)) * spanX;
        const idx = py * vw + px;
        const h = topoField[idx];

        const dhx =
          (topoField[py * vw + Math.min(vw - 1, px + 1)] -
            topoField[py * vw + Math.max(0, px - 1)]) *
          0.5;
        const dhy =
          (topoField[Math.min(vh - 1, py + 1) * vw + px] -
            topoField[Math.max(0, py - 1) * vw + px]) *
          0.5;
        const grad = Math.max(0.0022, Math.hypot(dhx, dhy));

        // Flat matte parchment-slate base (subtle grain only, zero 3D lighting!)
        const grain = (hash2i(px * 3 + 5, py * 3 + 11) - 0.5) * 3.0;
        let r = 14 + grain;
        let g = 16 + grain;
        let b = 22 + grain;

        // Subtle flat elevation step tint (very subtle 2D atlas zones)
        if (h > 0.62) {
          r += 4;
          g += 4.5;
          b += 5.5;
        } else if (h < 0.36) {
          r -= 2.5;
          g -= 2.5;
          b -= 2.5;
        }

        // Crisp flat 2D cartographic contour lines (Nordic stone-parchment ink)
        for (const lvl of [0.34, 0.46, 0.58, 0.70]) {
          const pxDist = Math.abs(h - lvl) / grad;
          if (pxDist < 0.85) {
            const ink = (1 - pxDist / 0.85) * (lvl === 0.58 ? 0.14 : 0.085);
            r = r * (1 - ink) + 158 * ink;
            g = g * (1 - ink) + 168 * ink;
            b = b * (1 - ink) + 186 * ink;
          }
        }

        // Flat matte faction territory watercolor wash & clean contested border ink
        if (showFacWash) {
          const warpX = (fbm2D(wx * 0.14 + 3.1, wy * 0.14 - 2.4) - 0.5) * 1.15;
          const warpY = (fbm2D(wx * 0.14 - 2.9, wy * 0.14 + 4.7) - 0.5) * 1.15;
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

          if (f1 > 0) {
            const d1 = Math.sqrt(best1Sq);
            const fade = Math.max(0, 1 - d1 / maxR);
            const [fr, fg, fb] = codeToRgb[f1];
            // Soft flat territorial ink wash
            const wash = Math.min(0.18, 0.025 + fade * fade * 0.145);
            r = r * (1 - wash) + fr * wash;
            g = g * (1 - wash) + fg * wash;
            b = b * (1 - wash) + fb * wash;

            // Crisp flat inked border line between rival factions
            if (f2 && f2 !== f1 && d1 < 3.6) {
              const margin = Math.sqrt(best2Sq) - d1;
              if (margin < 0.22) {
                const near = Math.max(0, 1 - d1 / 3.6);
                const border = (1 - margin / 0.22) * near * 0.42;
                r = r * (1 - border) + 216 * border;
                g = g * (1 - border) + 178 * border;
                b = b * (1 - border) + 112 * border;
              }
            }
          }
        }

        // Seamless edge feathering so the flat topographic map melts invisibly into #0e1016 at any zoom level
        const edgeX = Math.min(px, vw - 1 - px) / (vw * 0.14);
        const edgeY = Math.min(py, vh - 1 - py) / (vh * 0.14);
        const edgeAlpha = Math.max(0, Math.min(1, Math.min(edgeX, edgeY)));
        const pIdx = idx * 4;
        img.data[pIdx] = Math.max(0, Math.min(255, Math.round(r)));
        img.data[pIdx + 1] = Math.max(0, Math.min(255, Math.round(g)));
        img.data[pIdx + 2] = Math.max(0, Math.min(255, Math.round(b)));
        img.data[pIdx + 3] = Math.round(edgeAlpha * 255);
      }
    }

    octx.putImageData(img, 0, 0);
    return { canvas: off, minX, maxX, minY, maxY };
  }, [castles, bounds, showTerritories, frontlinesOnly]);

  // Deterministic Flat 2D Illustrated Viking Mountains & Valley Pine Clusters in world space
  // (moves 1:1 with pan/zoom and stays strictly clear of castle icons for clean tactical readability!)
  const flatMapDecor = useMemo(() => {
    const pad = 19;
    const minX = bounds.minX - pad;
    const maxX = bounds.maxX + pad;
    const minY = bounds.minY - pad;
    const maxY = bounds.maxY + pad;
    const spanX = Math.max(8, maxX - minX);
    const spanY = Math.max(8, maxY - minY);

    const minDistToCastle = (wx: number, wy: number) => {
      let bestSq = Infinity;
      for (let i = 0; i < castles.length; i++) {
        const dx = wx - castles[i].block_x;
        const dy = wy - castles[i].block_y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestSq) bestSq = d2;
      }
      return Math.sqrt(bestSq);
    };

    const mountains: FlatMountainPeak[] = [];
    const pines: FlatPineTuft[] = [];

    // 1) Natural flat cartographic mountain ranges placed along highland bands & framing the war theater
    const rangeCount = 16;
    for (let ri = 0; ri < rangeCount; ri++) {
      const rx = minX + 2 + hash2i(ri * 23 + 7, 41) * Math.max(1, spanX - 4);
      const ry = minY + 2 + hash2i(ri * 37 + 13, 83) * Math.max(1, spanY - 4);
      const angle = (hash2i(ri * 19, 131) - 0.5) * 1.1; // sweeping east-west / diagonal ranges
      const peaksInRange = 4 + Math.floor(hash2i(ri * 11, 173) * 5);

      for (let pi = 0; pi < peaksInRange; pi++) {
        const t = pi - (peaksInRange - 1) / 2;
        const step = 1.15 + hash2i(ri * 41 + pi * 7, 211) * 0.45;
        const wx = rx + Math.cos(angle) * t * step + (hash2i(ri * 13 + pi, 251) - 0.5) * 0.7;
        const wy = ry + Math.sin(angle) * t * step + (hash2i(ri * 29 + pi, 281) - 0.5) * 0.65;

        // Only place where clear of castles so strongholds always remain crisp and readable
        const distCastle = minDistToCastle(wx, wy);
        if (distCastle < 1.65) continue;
        // Favor outer highland rings and natural topographic high ground inside the map
        const elev = fbm2D(wx * 0.085 + 2.4, wy * 0.085 - 1.7);
        if (distCastle < 4.5 && elev < 0.46) continue;

        const isCenterPeak = Math.abs(t) < 1.1;
        const scale = (isCenterPeak ? 1.05 : 0.72) + hash2i(ri * 53 + pi * 17, 307) * 0.55;
        mountains.push({
          wx,
          wy,
          wUnits: 1.65 * scale,
          hUnits: 1.02 * scale,
          skew: (hash2i(ri * 61 + pi * 19, 349) - 0.5) * 0.9,
          tall: isCenterPeak && scale > 1.15,
          seed: hash2i(ri * 73 + pi * 31, 401),
        });
      }
    }

    // Add gentle outer flanking mountain chains framing north, west, east, south edges of the War Map
    const rimBands = 18;
    for (let i = 0; i < rimBands; i++) {
      const theta = (i / rimBands) * Math.PI * 2 + hash2i(i * 17, 509) * 0.25;
      const radX = (bounds.maxX - bounds.minX) * 0.56 + 2.5 + hash2i(i * 31, 541) * 4.5;
      const radY = (bounds.maxY - bounds.minY) * 0.56 + 2.0 + hash2i(i * 43, 577) * 3.8;
      const baseWx = cxWorld + Math.cos(theta) * radX;
      const baseWy = cyWorld + Math.sin(theta) * radY;

      for (let k = -1; k <= 1; k++) {
        const wx = baseWx + k * 1.45 + (hash2i(i * 19 + k, 613) - 0.5) * 0.6;
        const wy = baseWy + (hash2i(i * 29 + k, 641) - 0.5) * 1.0;
        if (minDistToCastle(wx, wy) < 1.75) continue;
        const sc = (k === 0 ? 1.25 : 0.85) + hash2i(i * 37 + k, 673) * 0.45;
        mountains.push({
          wx,
          wy,
          wUnits: 1.8 * sc,
          hUnits: 1.1 * sc,
          skew: (hash2i(i * 47 + k, 701) - 0.5) * 0.8,
          tall: k === 0,
          seed: hash2i(i * 59 + k, 733),
        });
      }
    }

    // Sort north-to-south (high wy -> low wy) so southern peaks naturally overlap northern bases in 2D map order
    mountains.sort((a, b) => b.wy - a.wy);

    // 2) Subtle flat Viking pine clusters tucked into lowlands & foothill clearings
    for (let ci = 0; ci < 22; ci++) {
      const px = minX + 3 + hash2i(ci * 29 + 3, 811) * Math.max(1, spanX - 6);
      const py = minY + 3 + hash2i(ci * 41 + 9, 853) * Math.max(1, spanY - 6);
      const elev = fbm2D(px * 0.085 + 2.4, py * 0.085 - 1.7);
      if (elev > 0.58 || elev < 0.34) continue;
      for (let t = 0; t < 4; t++) {
        const wx = px + (hash2i(ci * 13 + t, 881) - 0.5) * 1.8;
        const wy = py + (hash2i(ci * 17 + t, 911) - 0.5) * 1.4;
        if (minDistToCastle(wx, wy) < 1.55) continue;
        pines.push({
          wx,
          wy,
          sizeUnits: 0.36 + hash2i(ci * 23 + t, 947) * 0.22,
          seed: hash2i(ci * 31 + t, 977),
        });
      }
    }
    pines.sort((a, b) => b.wy - a.wy);

    return { mountains, pines };
  }, [castles, bounds, cxWorld, cyWorld]);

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

      // 1) Flat Matte Dark Obsidian-Slate War-Table Surface (100% flat 2D, zero sky/horizon/3D!)
      ctx.fillStyle = '#0e1016';
      ctx.fillRect(0, 0, size.width, size.height);

      // 2) World-Space Flat 2D Topographic Contour Ink + Matte Faction Territory Wash
      if (flatMapCanvas) {
        const tl = project(flatMapCanvas.minX, flatMapCanvas.maxY);
        const br = project(flatMapCanvas.maxX, flatMapCanvas.minY);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(flatMapCanvas.canvas, tl.x, tl.y, br.x - tl.x, br.y - tl.y);
        ctx.restore();
      }

      // 3) World-Space Flat 2D Illustrated Viking Cartography (Pine Tufts & Flat Inked Mountain Ranges)
      const pxPerUnit = baseUnitPx * viewport.scale;
      ctx.save();
      // Flat Nordic pine tufts in low valleys
      for (const pine of flatMapDecor.pines) {
        const p = project(pine.wx, pine.wy);
        if (p.x < -20 || p.x > size.width + 20 || p.y < -20 || p.y > size.height + 20) continue;
        const hPx = pine.sizeUnits * pxPerUnit;
        if (hPx < 4) continue;
        drawFlatCartoPine(ctx, p.x, p.y, hPx);
      }

      // Flat hand-inked Viking / Tolkien cartographic mountain ranges (moving 1:1 with the War Map!)
      for (const m of flatMapDecor.mountains) {
        const p = project(m.wx, m.wy);
        const wPx = m.wUnits * pxPerUnit;
        const hPx = m.hUnits * pxPerUnit;
        if (p.x + wPx < -20 || p.x - wPx > size.width + 20 || p.y < -20 || p.y - hPx > size.height + 20) {
          continue;
        }
        if (wPx < 8) continue;
        drawFlatCartoMountain(ctx, p.x, p.y, wPx, hPx, m.skew, m.tall, m.seed);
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

      // 6) Clean Flat War-Table Edge Vignette (calm & crisp, zero distracting snow/ember particles)
      const vig = ctx.createRadialGradient(
        size.width * 0.5,
        size.height * 0.5,
        Math.min(size.width, size.height) * 0.38,
        size.width * 0.5,
        size.height * 0.5,
        Math.max(size.width, size.height) * 0.78
      );
      vig.addColorStop(0, 'rgba(10, 12, 18, 0)');
      vig.addColorStop(1, 'rgba(5, 6, 10, 0.58)');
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
    baseUnitPx,
    heatmap,
    showTerritories,
    frontlinesOnly,
    selectedCastleIndex,
    hovered,
    matchingSet,
    watchedSets,
    maxCommanders,
    flatMapCanvas,
    flatMapDecor,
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
