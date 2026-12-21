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

  // 1) Matte dark obsidian base fill so overlapping peaks mask the ones behind cleanly
  ctx.fillStyle = '#141412';
  ctx.beginPath();
  ctx.moveTo(lx, baseY);
  ctx.lineTo(lMidX, lMidY);
  ctx.lineTo(tipX, tipY);
  ctx.lineTo(rMidX, rMidY);
  ctx.lineTo(rx, baseY);
  ctx.closePath();
  ctx.fill();

  // 2) Subtle flat matte fill on the lit left slope (flat 2-tone ink, NO 3D gradient!)
  ctx.fillStyle = tall ? 'rgba(176, 168, 152, 0.095)' : 'rgba(164, 156, 142, 0.07)';
  ctx.beginPath();
  ctx.moveTo(lx, baseY);
  ctx.lineTo(lMidX, lMidY);
  ctx.lineTo(tipX, tipY);
  ctx.lineTo(sp1X, sp1Y);
  ctx.lineTo(sp2X, baseY);
  ctx.closePath();
  ctx.fill();

  // 3) Flat inked shadow fill on the right slope
  ctx.fillStyle = 'rgba(8, 8, 7, 0.54)';
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(rMidX, rMidY);
  ctx.lineTo(rx, baseY);
  ctx.lineTo(sp2X, baseY);
  ctx.lineTo(sp1X, sp1Y);
  ctx.closePath();
  ctx.fill();

  // 4) Flat cartographic pen-hatch strokes on the shaded flank
  ctx.strokeStyle = 'rgba(168, 160, 146, 0.16)';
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
    ctx.fillStyle = 'rgba(226, 220, 208, 0.12)';
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - halfW * 0.28, tipY + hPx * 0.30);
    ctx.lineTo(tipX - halfW * 0.06, tipY + hPx * 0.23);
    ctx.lineTo(tipX + (sp1X - tipX) * 0.62, tipY + hPx * 0.31);
    ctx.closePath();
    ctx.fill();
  }

  // 6) Clean hand-drawn ink outer ridge outline & central spine
  ctx.strokeStyle = tall ? 'rgba(186, 178, 164, 0.34)' : 'rgba(166, 158, 144, 0.25)';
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

  ctx.strokeStyle = 'rgba(166, 158, 144, 0.20)';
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
  ctx.strokeStyle = 'rgba(152, 148, 136, 0.22)';
  ctx.fillStyle = 'rgba(22, 22, 19, 0.65)';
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

export const WarMapCanvas: React.FC<WarMapCanvasProps> = React.memo(({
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
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 1200, height: 740 });
  const [sizeMeasured, setSizeMeasured] = useState(false);
  const [hoveredCastle, setHoveredCastle] = useState<{
    castle: CastleRecord;
    x: number;
    y: number;
  } | null>(null);
  const viewportRef = useRef<Viewport>({ offsetX: 0, offsetY: 0, scale: 1 });
  const hoveredCastleRef = useRef<number | null>(null);
  const lastCoordsRef = useRef<string>('');
  const vigCacheRef = useRef<{ w: number; h: number; grad: CanvasGradient } | null>(null);
  const initializedRef = useRef(false);
  const animTargetRef = useRef<Viewport | null>(null);
  const scheduleDrawRef = useRef<() => void>(() => {});
  const draggingRef = useRef({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
  });

  // Pre-render offscreen brazier glow sprites ONCE (eliminates hundreds of per-frame createRadialGradient allocations!)
  const glowSprites = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const makeGlow = (r: number, g: number, b: number, innerAlpha: number) => {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const gctx = c.getContext('2d');
      if (!gctx) return c;
      const grad = gctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${innerAlpha})`);
      grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, ${(innerAlpha * 0.35).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      gctx.fillStyle = grad;
      gctx.fillRect(0, 0, 64, 64);
      return c;
    };
    return {
      Ezomyte: makeGlow(91, 184, 232, 0.9),
      Maraketh: makeGlow(217, 155, 56, 0.9),
      Karui: makeGlow(217, 72, 72, 0.9),
      clash: makeGlow(255, 168, 76, 0.85),
    };
  }, []);

  // Pre-sort castles once per snapshot/selection change instead of sorting every frame!
  const orderedCastles = useMemo(() => {
    return [...castles].sort((a, b) => {
      const sa = a.index === selectedCastleIndex ? 1e9 : a.commanders;
      const sb = b.index === selectedCastleIndex ? 1e9 : b.commanders;
      return sa - sb;
    });
  }, [castles, selectedCastleIndex]);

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

  // 1) World-space Static Flat 2D Topographic Contour Base + precomputed domain-warp lookup (depends ONLY on bounds!)
  // Recomputed 0 times during timelapse playback, territory toggles, or faction updates.
  const terrainBase = useMemo(() => {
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

    for (let py = 0; py < vh; py++) {
      const wy = maxY - (py / (vh - 1)) * spanY;
      for (let px = 0; px < vw; px++) {
        const wx = minX + (px / (vw - 1)) * spanX;
        topoField[py * vw + px] = fbm2D(wx * 0.085 + 2.4, wy * 0.085 - 1.7);
      }
    }

    for (let py = 0; py < vh; py++) {
      for (let px = 0; px < vw; px++) {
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

        const grain = (hash2i(px * 3 + 5, py * 3 + 11) - 0.5) * 2.8;
        let r = 18 + grain;
        let g = 18 + grain;
        let b = 17 + grain;

        if (h > 0.62) {
          r += 4.5;
          g += 4.2;
          b += 3.5;
        } else if (h < 0.36) {
          r -= 2.5;
          g -= 2.5;
          b -= 2.2;
        }

        for (const lvl of [0.34, 0.46, 0.58, 0.70]) {
          const pxDist = Math.abs(h - lvl) / grad;
          if (pxDist < 0.85) {
            const ink = (1 - pxDist / 0.85) * (lvl === 0.58 ? 0.13 : 0.08);
            r = r * (1 - ink) + 176 * ink;
            g = g * (1 - ink) + 168 * ink;
            b = b * (1 - ink) + 152 * ink;
          }
        }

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

    // Precompute half-resolution warped coordinates for ultra-fast territory tinting during timelapse playback
    const tw = Math.round(vw / 2);
    const th = Math.round(vh / 2);
    const warpX = new Float32Array(tw * th);
    const warpY = new Float32Array(tw * th);
    const edgeMask = new Float32Array(tw * th);
    for (let py = 0; py < th; py++) {
      const wy = maxY - (py / (th - 1)) * spanY;
      const edgeY = Math.min(py, th - 1 - py) / (th * 0.14);
      for (let px = 0; px < tw; px++) {
        const wx = minX + (px / (tw - 1)) * spanX;
        const idx = py * tw + px;
        warpX[idx] = wx + (fbm2D(wx * 0.14 + 3.1, wy * 0.14 - 2.4) - 0.5) * 1.15;
        warpY[idx] = wy + (fbm2D(wx * 0.14 - 2.9, wy * 0.14 + 4.7) - 0.5) * 1.15;
        const edgeX = Math.min(px, tw - 1 - px) / (tw * 0.14);
        edgeMask[idx] = Math.max(0, Math.min(1, Math.min(edgeX, edgeY)));
      }
    }

    return { canvas: off, minX, maxX, minY, maxY, tw, th, warpX, warpY, edgeMask };
  }, [bounds]);

  const territoryOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const territoryCacheRef = useRef<Map<string, ImageData>>(new Map());

  const territoryKey = useMemo(
    () => castles.map((c) => `${c.index}:${c.block_x},${c.block_y}:${c.faction[0]}`).join('|'),
    [castles]
  );

  // 2) Lightweight Dynamic Territory Wash Layer (reuses ONE offscreen canvas + LRU ImageData cache for 0-alloc timelapse!)
  const territoryCanvas = useMemo(() => {
    if (
      typeof document === 'undefined' ||
      !terrainBase ||
      !showTerritories ||
      frontlinesOnly ||
      castles.length === 0
    ) {
      return null;
    }
    const { tw, th, warpX, warpY, edgeMask, minX, maxX, minY, maxY } = terrainBase;
    let off = territoryOffscreenRef.current;
    if (!off) {
      off = document.createElement('canvas');
      territoryOffscreenRef.current = off;
    }
    if (off.width !== tw || off.height !== th) {
      off.width = tw;
      off.height = th;
      territoryCacheRef.current.clear();
    }
    const octx = off.getContext('2d');
    if (!octx) return null;

    const cacheKey = `${tw}x${th}:${territoryKey}`;
    const cachedImg = territoryCacheRef.current.get(cacheKey);
    if (cachedImg) {
      octx.putImageData(cachedImg, 0, 0);
      return { canvas: off, minX, maxX, minY, maxY };
    }

    const img = octx.createImageData(tw, th);
    const factionCode: Record<FactionName, number> = { Ezomyte: 1, Maraketh: 2, Karui: 3 };
    const codeToRgb: Record<number, [number, number, number]> = {
      1: FACTION_RGB.Ezomyte,
      2: FACTION_RGB.Maraketh,
      3: FACTION_RGB.Karui,
    };
    const castleX = new Float32Array(castles.length);
    const castleY = new Float32Array(castles.length);
    const castleF = new Uint8Array(castles.length);
    for (let i = 0; i < castles.length; i++) {
      castleX[i] = castles[i].block_x;
      castleY[i] = castles[i].block_y;
      castleF[i] = factionCode[castles[i].faction];
    }

    const maxR = 4.9;
    const maxRSq = maxR * maxR;
    const total = tw * th;
    for (let idx = 0; idx < total; idx++) {
      const vwx = warpX[idx];
      const vwy = warpY[idx];
      let best1Sq = maxRSq;
      let best2Sq = maxRSq;
      let f1 = 0;
      let f2 = 0;
      for (let i = 0; i < castleX.length; i++) {
        const dxv = vwx - castleX[i];
        const dyv = vwy - castleY[i];
        const d2v = dxv * dxv + dyv * dyv;
        if (d2v < best1Sq) {
          best2Sq = best1Sq;
          f2 = f1;
          best1Sq = d2v;
          f1 = castleF[i];
        } else if (d2v < best2Sq) {
          best2Sq = d2v;
          f2 = castleF[i];
        }
      }
      if (!f1) continue;
      const d1 = Math.sqrt(best1Sq);
      const fade = Math.max(0, 1 - d1 / maxR);
      const [fr, fg, fb] = codeToRgb[f1];
      let r = fr;
      let g = fg;
      let b = fb;
      let alpha = Math.min(0.18, 0.025 + fade * fade * 0.145);

      if (f2 && f2 !== f1 && d1 < 3.6) {
        const margin = Math.sqrt(best2Sq) - d1;
        if (margin < 0.22) {
          const near = Math.max(0, 1 - d1 / 3.6);
          const border = (1 - margin / 0.22) * near * 0.42;
          const outA = alpha + border * (1 - alpha);
          if (outA > 0) {
            r = (r * alpha * (1 - border) + 216 * border) / outA;
            g = (g * alpha * (1 - border) + 178 * border) / outA;
            b = (b * alpha * (1 - border) + 112 * border) / outA;
            alpha = outA;
          }
        }
      }

      const pIdx = idx * 4;
      img.data[pIdx] = Math.max(0, Math.min(255, Math.round(r)));
      img.data[pIdx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      img.data[pIdx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      img.data[pIdx + 3] = Math.round(alpha * edgeMask[idx] * 255);
    }

    if (territoryCacheRef.current.size >= 48) {
      const oldestKey = territoryCacheRef.current.keys().next().value;
      if (oldestKey) territoryCacheRef.current.delete(oldestKey);
    }
    territoryCacheRef.current.set(cacheKey, img);
    octx.putImageData(img, 0, 0);
    return { canvas: off, minX, maxX, minY, maxY };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [territoryKey, terrainBase, showTerritories, frontlinesOnly]);

  // Key castle geometry only so flatMapDecor never recomputes on faction/commander timelapse updates
  const castleCoordsKey = useMemo(
    () => castles.map((c) => `${c.index}:${c.block_x},${c.block_y}`).join('|'),
    [castles]
  );
  const castleCoords = useMemo(
    () => castles.map((c) => ({ x: c.block_x, y: c.block_y })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [castleCoordsKey]
  );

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
      for (let i = 0; i < castleCoords.length; i++) {
        const dx = wx - castleCoords[i].x;
        const dy = wy - castleCoords[i].y;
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
  }, [castleCoords, bounds, cxWorld, cyWorld]);

  const hasAnimatedCastle = useMemo(
    () => castles.some((c) => isBloodMoonActive(c) || isUnderAttack(c)),
    [castles]
  );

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

  // Measure container cleanly (waits for real dimensions before locking initial auto-fit)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setSize({ width: Math.floor(width), height: Math.floor(height) });
          setSizeMeasured(true);
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Auto-fit once when BOTH initial castles AND real measured container size are ready
  useEffect(() => {
    if (castles.length > 0 && sizeMeasured && !initializedRef.current) {
      initializedRef.current = true;
      viewportRef.current = computeFitViewport(drawerOpen);
      scheduleDrawRef.current();
    }
  }, [castles.length, sizeMeasured, computeFitViewport, drawerOpen]);

  // Explicit reset (league switch or Reset View button) — smooth lerp transition
  useEffect(() => {
    if (resetSignal > 0) {
      animTargetRef.current = computeFitViewport(drawerOpen);
      scheduleDrawRef.current();
    }
  }, [resetSignal]);

  // Explicit +/- zoom buttons centered on safe viewport center
  useEffect(() => {
    if (!zoomSignal) return;
    const padRight = drawerOpen ? 340 : 0;
    const safeCx = (size.width - padRight) / 2 - size.width / 2;
    const safeCy = 40;
    const factor = zoomSignal.delta > 0 ? 1.28 : 1 / 1.28;
    const base = animTargetRef.current ?? viewportRef.current;
    const nextScale = Math.max(0.45, Math.min(6, base.scale * factor));
    const ratio = nextScale / base.scale;
    animTargetRef.current = {
      scale: nextScale,
      offsetX: safeCx - (safeCx - base.offsetX) * ratio,
      offsetY: safeCy - (safeCy - base.offsetY) * ratio,
    };
    if (hoveredCastleRef.current !== null) {
      hoveredCastleRef.current = null;
      setHoveredCastle(null);
    }
    scheduleDrawRef.current();
  }, [zoomSignal]);

  // Smooth repeatable camera glide to a specific castle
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
    const base = animTargetRef.current ?? viewportRef.current;
    const targetScale = Math.max(base.scale, 1.6);
    animTargetRef.current = {
      scale: targetScale,
      offsetX:
        safeCenterX - size.width / 2 - (target.block_x - cxWorld) * baseUnitPx * targetScale,
      offsetY:
        safeCenterY - size.height / 2 + (target.block_y - cyWorld) * baseUnitPx * targetScale,
    };
    scheduleDrawRef.current();
  }, [focusRequest, castleMap, size.width, size.height, drawerOpen, cxWorld, cyWorld, baseUnitPx]);

  // Keep live render inputs in a ref so the unified rAF loop never tears down/restarts on pan/zoom/hover!
  const drawStateRef = useRef({
    castles,
    orderedCastles,
    castleMap,
    edges,
    frontlineSet,
    size,
    baseUnitPx,
    cxWorld,
    cyWorld,
    heatmap,
    showTerritories,
    frontlinesOnly,
    selectedCastleIndex,
    matchingSet,
    watchedSets,
    maxCommanders,
    terrainBase,
    territoryCanvas,
    flatMapDecor,
    glowSprites,
    hasAnimatedCastle,
  });
  drawStateRef.current = {
    castles,
    orderedCastles,
    castleMap,
    edges,
    frontlineSet,
    size,
    baseUnitPx,
    cxWorld,
    cyWorld,
    heatmap,
    showTerritories,
    frontlinesOnly,
    selectedCastleIndex,
    matchingSet,
    watchedSets,
    maxCommanders,
    terrainBase,
    territoryCanvas,
    flatMapDecor,
    glowSprites,
    hasAnimatedCastle,
  };

  // Demand-driven renderer (0 CPU/GPU idle wakeups when stationary; 60fps during pan/zoom/camera glides;
  // calm 4Hz pulse only while Blood Moon / Under Attack castles exist and tab is visible)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let disposed = false;
    let lastDpr = 0;
    let lastW = 0;
    let lastH = 0;

    const draw = (timeMs: number) => {
      rafId = 0;
      if (disposed || document.hidden) return;

      const s = drawStateRef.current;
      const goal = animTargetRef.current;
      let isMoving = draggingRef.current.active;
      if (goal) {
        isMoving = true;
        const vp = viewportRef.current;
        const dx = goal.offsetX - vp.offsetX;
        const dy = goal.offsetY - vp.offsetY;
        const ds = goal.scale - vp.scale;
        if (Math.abs(dx) < 0.4 && Math.abs(dy) < 0.4 && Math.abs(ds) < 0.003) {
          viewportRef.current = goal;
          animTargetRef.current = null;
        } else {
          const k = 0.22;
          viewportRef.current = {
            offsetX: vp.offsetX + dx * k,
            offsetY: vp.offsetY + dy * k,
            scale: vp.scale + ds * k,
          };
        }
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = viewportRef.current;
      const targetW = Math.floor(s.size.width * dpr);
      const targetH = Math.floor(s.size.height * dpr);
      if (targetW !== lastW || targetH !== lastH || dpr !== lastDpr) {
        canvas.width = targetW;
        canvas.height = targetH;
        lastW = targetW;
        lastH = targetH;
        lastDpr = dpr;
        vigCacheRef.current = null;
      }

      const halfW = s.size.width * 0.5;
      const halfH = s.size.height * 0.5;
      const pxPerUnit = s.baseUnitPx * vp.scale;
      const projX = (bx: number) => halfW + (bx - s.cxWorld) * pxPerUnit + vp.offsetX;
      const projY = (by: number) => halfH - (by - s.cyWorld) * pxPerUnit + vp.offsetY;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1) Matte Warm Obsidian War-Table Surface
      ctx.fillStyle = '#111110';
      ctx.fillRect(0, 0, s.size.width, s.size.height);

      // 2) World-Space Static Flat 2D Topographic Contour Ink + Dynamic Matte Faction Territory Wash
      if (s.terrainBase) {
        const x1 = projX(s.terrainBase.minX);
        const y1 = projY(s.terrainBase.maxY);
        const x2 = projX(s.terrainBase.maxX);
        const y2 = projY(s.terrainBase.minY);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = isMoving ? 'low' : 'high';
        ctx.drawImage(s.terrainBase.canvas, x1, y1, x2 - x1, y2 - y1);
        if (s.territoryCanvas) {
          ctx.drawImage(s.territoryCanvas.canvas, x1, y1, x2 - x1, y2 - y1);
        }
      }

      // 3) World-Space Flat 2D Illustrated Viking Cartography (Pine Tufts & Flat Inked Mountain Ranges)
      const pines = s.flatMapDecor.pines;
      for (let i = 0; i < pines.length; i++) {
        const pine = pines[i];
        const px = projX(pine.wx);
        const py = projY(pine.wy);
        if (px < -20 || px > s.size.width + 20 || py < -20 || py > s.size.height + 20) continue;
        const hPx = pine.sizeUnits * pxPerUnit;
        if (hPx < 4) continue;
        drawFlatCartoPine(ctx, px, py, hPx);
      }

      const mountains = s.flatMapDecor.mountains;
      for (let i = 0; i < mountains.length; i++) {
        const m = mountains[i];
        const mx = projX(m.wx);
        const my = projY(m.wy);
        const wPx = m.wUnits * pxPerUnit;
        const hPx = m.hUnits * pxPerUnit;
        if (mx + wPx < -20 || mx - wPx > s.size.width + 20 || my < -20 || my - hPx > s.size.height + 20) {
          continue;
        }
        if (wPx < 8) continue;
        drawFlatCartoMountain(ctx, mx, my, wPx, hPx, m.skew, m.tall, m.seed);
      }

      // 4) Edges — Battle-Scarred Troop Supply Roads & Fiery Contested Siege Vectors
      const dashFlow = -(timeMs * 0.024) % 10;
      const clashSprite = s.glowSprites?.clash;
      for (let i = 0; i < s.edges.length; i++) {
        const edge = s.edges[i];
        if (s.frontlinesOnly && !edge.isFrontline) continue;
        const a = s.castleMap.get(edge.from);
        const b = s.castleMap.get(edge.to);
        if (!a || !b) continue;
        const pax = projX(a.block_x);
        const pay = projY(a.block_y);
        const pbx = projX(b.block_x);
        const pby = projY(b.block_y);

        const isSelEdge =
          s.selectedCastleIndex !== null &&
          (edge.from === s.selectedCastleIndex || edge.to === s.selectedCastleIndex);

        const dx = pbx - pax;
        const dy = pby - pay;
        const dist = Math.hypot(dx, dy) || 1;
        const bendSign = (edge.from * 31 + edge.to * 17) % 2 === 0 ? 1 : -1;
        const bend = Math.min(12, dist * 0.08) * bendSign;
        const cpx = (pax + pbx) * 0.5 - (dy / dist) * bend;
        const cpy = (pay + pby) * 0.5 + (dx / dist) * bend;

        // Shadow casing under every route
        ctx.beginPath();
        ctx.moveTo(pax, pay);
        ctx.quadraticCurveTo(cpx, cpy, pbx, pby);
        ctx.strokeStyle = isSelEdge
          ? 'rgba(240, 196, 110, 0.24)'
          : edge.isFrontline
            ? 'rgba(220, 62, 26, 0.22)'
            : 'rgba(6, 5, 6, 0.6)';
        ctx.lineWidth = isSelEdge ? 6.5 : edge.isFrontline ? 6 : 2.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pax, pay);
        ctx.quadraticCurveTo(cpx, cpy, pbx, pby);
        if (isSelEdge) {
          ctx.strokeStyle = '#f5d78e';
          ctx.lineWidth = 2.2;
          ctx.stroke();
        } else if (edge.isFrontline) {
          ctx.strokeStyle = 'rgba(246, 94, 58, 0.88)';
          ctx.lineWidth = 1.55;
          ctx.setLineDash([6, 4]);
          ctx.lineDashOffset = dashFlow;
          ctx.stroke();
          ctx.setLineDash([]);

          const midX = 0.25 * pax + 0.5 * cpx + 0.25 * pbx;
          const midY = 0.25 * pay + 0.5 * cpy + 0.25 * pby;
          if (clashSprite) {
            const clashPulse = 0.78 + 0.22 * Math.sin(timeMs * 0.006 + edge.from + edge.to);
            const gSize = 18 * clashPulse;
            ctx.globalAlpha = 0.75 * clashPulse;
            ctx.drawImage(clashSprite, midX - gSize * 0.5, midY - gSize * 0.5, gSize, gSize);
            ctx.globalAlpha = 1;
          }
          drawDiamond(ctx, midX, midY, 2.4);
          ctx.fillStyle = '#ffe2a6';
          ctx.fill();
        } else {
          const [fr, fg, fb] = FACTION_RGB[edge.fromFaction];
          ctx.strokeStyle = `rgba(${fr}, ${fg}, ${fb}, 0.28)`;
          ctx.lineWidth = 1.05;
          ctx.stroke();
        }
      }

      const markerBoxes: { index: number; x1: number; y1: number; x2: number; y2: number }[] = [];
      const labelCandidates: {
        index: number;
        px: number;
        py: number;
        r: number;
        tier: 1 | 2 | 3;
        commanders: number;
        isSelected: boolean;
        isSearchDimmed: boolean;
        priority: number;
      }[] = [];
      const hoveredIdx = hoveredCastleRef.current;
      const scaleClamp = Math.min(1.45, Math.max(0.75, Math.sqrt(vp.scale)));

      // 5a) Stronghold Citadels (pre-sorted, pre-rendered glow sprites!)
      for (let i = 0; i < s.orderedCastles.length; i++) {
        const c = s.orderedCastles[i];
        const isFront = s.frontlineSet.has(c.index);
        if (s.frontlinesOnly && !isFront) continue;

        const px = projX(c.block_x);
        const py = projY(c.block_y);
        if (px < -40 || px > s.size.width + 40 || py < -40 || py > s.size.height + 40) continue;

        const isSelected = c.index === s.selectedCastleIndex;
        const isHovered = hoveredIdx === c.index;
        const isWatched =
          s.watchedSets.ids.has(c.index) || s.watchedSets.accounts.has(c.account.toLowerCase());
        const isSearchDimmed = s.matchingSet !== null && !s.matchingSet.has(c.index);
        const isSearchMatch = s.matchingSet !== null && s.matchingSet.has(c.index);
        const bloodMoon = isBloodMoonActive(c);
        const underAttack = isUnderAttack(c);

        const tier: 1 | 2 | 3 = c.commanders >= 200 ? 3 : c.commanders >= 25 ? 2 : 1;
        const r = (tier === 3 ? 11 : tier === 2 ? 7.4 : 5.2) * scaleClamp;

        markerBoxes.push({
          index: c.index,
          x1: px - r - 3,
          y1: py - r - 3,
          x2: px + r + 3,
          y2: py + r + 3,
        });

        let fillColor = FACTION_COLORS[c.faction].primary;
        if (s.heatmap === 'commanders') {
          const logCmd = Math.log10(1 + Math.max(0, c.commanders)) / Math.log10(1 + s.maxCommanders);
          fillColor = interpolateColor(logCmd, [
            [48, 48, 56],
            [184, 134, 58],
            [228, 197, 128],
            [255, 250, 232],
          ]);
        } else if (s.heatmap === 'strength') {
          fillColor = interpolateColor(c.relative_strength, [
            [217, 72, 72],
            [217, 155, 56],
            [61, 184, 133],
          ]);
        } else if (s.heatmap === 'vulnerability') {
          const vuln = computeVulnerabilityScore(c, s.castleMap);
          fillColor =
            vuln === 0
              ? 'rgba(82, 82, 91, 0.45)'
              : interpolateColor(vuln, [
                  [217, 155, 56],
                  [235, 110, 52],
                  [217, 72, 72],
                ]);
        }

        ctx.globalAlpha = isSearchDimmed ? 0.16 : 1;

        // Cached offscreen glow sprite instead of per-castle createRadialGradient()!
        const sprite = s.glowSprites?.[c.faction];
        if (sprite) {
          const flicker = 0.92 + 0.08 * Math.sin(timeMs * 0.0055 + c.index * 1.9);
          const haloR = r * (tier === 3 ? 3.8 : tier === 2 ? 2.8 : 2.1) * flicker;
          const haloAlpha =
            (isSelected ? 0.55 : tier === 3 ? 0.44 : tier === 2 ? 0.31 : 0.22) * flicker;
          ctx.globalAlpha = (isSearchDimmed ? 0.16 : 1) * haloAlpha;
          ctx.drawImage(sprite, px - haloR, py - haloR, haloR * 2, haloR * 2);
          ctx.globalAlpha = isSearchDimmed ? 0.16 : 1;
        }

        if (bloodMoon || underAttack) {
          const wave1 = (timeMs * 0.0009 + c.index * 0.13) % 1;
          const wave2 = (wave1 + 0.5) % 1;
          for (const w of [wave1, wave2]) {
            drawDiamond(ctx, px, py, r + 3 + w * 18);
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
            px,
            py,
            r + 4.5,
            -Math.PI / 2,
            -Math.PI / 2 + Math.PI * 2 * Math.max(0.05, c.relative_strength)
          );
          ctx.strokeStyle = isSelected ? '#e4c580' : 'rgba(228, 197, 128, 0.5)';
          ctx.lineWidth = 1.35;
          ctx.stroke();
        }

        if (tier === 3) {
          drawOctagon(ctx, px, py, r);
          ctx.fillStyle = '#09090b';
          ctx.fill();
          ctx.strokeStyle = isHovered ? '#ffffff' : fillColor;
          ctx.lineWidth = 2;
          ctx.stroke();
          drawDiamond(ctx, px, py, r * 0.54);
          ctx.fillStyle = fillColor;
          ctx.fill();
        } else if (tier === 2) {
          drawDiamond(ctx, px, py, r);
          ctx.fillStyle = '#09090b';
          ctx.fill();
          ctx.strokeStyle = isHovered ? '#ffffff' : fillColor;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          drawDiamond(ctx, px, py, r * 0.46);
          ctx.fillStyle = fillColor;
          ctx.fill();
        } else {
          drawDiamond(ctx, px, py, r);
          ctx.fillStyle = fillColor;
          ctx.fill();
          ctx.strokeStyle = isHovered ? '#ffffff' : '#070708';
          ctx.lineWidth = isHovered ? 1.4 : 1;
          ctx.stroke();
        }

        if (isSelected) {
          drawReticle(ctx, px, py, r + 8.5, '#c99c5e');
        } else if (isSearchMatch) {
          drawReticle(ctx, px, py, r + 6.5, '#ece9e2');
        }

        if (isWatched) {
          ctx.fillStyle = '#c99c5e';
          ctx.beginPath();
          ctx.moveTo(px, py - r - 9);
          ctx.lineTo(px + 3.5, py - r - 4);
          ctx.lineTo(px - 3.5, py - r - 4);
          ctx.closePath();
          ctx.fill();
        }

        const wantsLabel = tier === 3 || vp.scale >= 1.55 || isSelected || isSearchMatch;
        if (wantsLabel) {
          labelCandidates.push({
            index: c.index,
            px,
            py,
            r,
            tier,
            commanders: c.commanders,
            isSelected,
            isSearchDimmed,
            priority:
              (isSelected ? 1_000_000_000 : 0) +
              (isSearchMatch ? 10_000_000 : 0) +
              tier * 1_000_000 +
              c.commanders,
          });
        }
      }

      // 5b) Collision-free Citadel Labels (drawn above markers; checks both label & neighboring castle marker boxes, trying below then above)
      if (labelCandidates.length > 0) {
        labelCandidates.sort((a, b) => b.priority - a.priority);
        const placedLabels: { x1: number; y1: number; x2: number; y2: number }[] = [];
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';

        const boxCollides = (
          ownerIdx: number,
          x1: number,
          y1: number,
          x2: number,
          y2: number
        ) => {
          for (let j = 0; j < placedLabels.length; j++) {
            const b = placedLabels[j];
            if (!(x2 < b.x1 || x1 > b.x2 || y2 < b.y1 || y1 > b.y2)) return true;
          }
          for (let j = 0; j < markerBoxes.length; j++) {
            const m = markerBoxes[j];
            if (m.index === ownerIdx) continue;
            if (!(x2 < m.x1 || x1 > m.x2 || y2 < m.y1 || y1 > m.y2)) return true;
          }
          return false;
        };

        for (let i = 0; i < labelCandidates.length; i++) {
          const item = labelCandidates[i];
          const tag =
            item.tier === 3 && vp.scale < 1.35
              ? `#${item.index} · ${formatNumber(item.commanders)}`
              : `#${item.index}`;
          ctx.font = `${item.isSelected || item.tier === 3 ? '600 ' : ''}10px "JetBrains Mono", monospace`;
          const tw = ctx.measureText(tag).width + 8;
          const bx1 = item.px - tw * 0.5;
          const bx2 = item.px + tw * 0.5;
          const belowY1 = item.py + item.r + 5;
          const aboveY1 = item.py - item.r - 17;

          let chosenY1: number | null = null;
          if (item.isSelected) {
            chosenY1 = !boxCollides(item.index, bx1, belowY1, bx2, belowY1 + 12)
              ? belowY1
              : !boxCollides(item.index, bx1, aboveY1, bx2, aboveY1 + 12)
                ? aboveY1
                : belowY1;
          } else if (!boxCollides(item.index, bx1, belowY1, bx2, belowY1 + 12)) {
            chosenY1 = belowY1;
          } else if (!boxCollides(item.index, bx1, aboveY1, bx2, aboveY1 + 12)) {
            chosenY1 = aboveY1;
          }

          if (chosenY1 !== null) {
            placedLabels.push({ x1: bx1, y1: chosenY1, x2: bx2, y2: chosenY1 + 12 });
            ctx.globalAlpha = item.isSearchDimmed ? 0.25 : 1;
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(13, 13, 12, 0.88)';
            ctx.strokeText(tag, item.px, chosenY1 + 9);
            ctx.fillStyle = item.isSelected ? '#fff4d6' : 'rgba(236, 233, 226, 0.92)';
            ctx.fillText(tag, item.px, chosenY1 + 9);
          }
        }
      }

      ctx.globalAlpha = 1;

      // 6) Cached Flat War-Table Edge Vignette (never re-allocated per frame!)
      if (!vigCacheRef.current || vigCacheRef.current.w !== s.size.width || vigCacheRef.current.h !== s.size.height) {
        const vig = ctx.createRadialGradient(
          halfW,
          halfH,
          Math.min(s.size.width, s.size.height) * 0.38,
          halfW,
          halfH,
          Math.max(s.size.width, s.size.height) * 0.78
        );
        vig.addColorStop(0, 'rgba(14, 14, 13, 0)');
        vig.addColorStop(1, 'rgba(8, 8, 7, 0.56)');
        vigCacheRef.current = { w: s.size.width, h: s.size.height, grad: vig };
      }
      ctx.fillStyle = vigCacheRef.current.grad;
      ctx.fillRect(0, 0, s.size.width, s.size.height);

      // Keep 60fps ONLY while animating a camera glide or active drag
      if (animTargetRef.current !== null || draggingRef.current.active) {
        rafId = requestAnimationFrame(draw);
      }
    };

    const scheduleDraw = () => {
      if (disposed || rafId !== 0) return;
      rafId = requestAnimationFrame(draw);
    };
    scheduleDrawRef.current = scheduleDraw;

    const onVisibility = () => {
      if (!document.hidden) scheduleDraw();
    };
    document.addEventListener('visibilitychange', onVisibility);

    scheduleDraw();
    return () => {
      disposed = true;
      scheduleDrawRef.current = () => {};
      document.removeEventListener('visibilitychange', onVisibility);
      if (rafId !== 0) cancelAnimationFrame(rafId);
    };
  }, []);

  // Re-render on demand whenever map inputs change
  useEffect(() => {
    scheduleDrawRef.current();
  }, [
    orderedCastles,
    edges,
    size,
    heatmap,
    showTerritories,
    frontlinesOnly,
    selectedCastleIndex,
    matchingSet,
    watchedSets,
    terrainBase,
    territoryCanvas,
    flatMapDecor,
  ]);

  // Calm 4Hz ambient pulse ONLY when a stronghold is under Blood Moon or Under Attack
  useEffect(() => {
    if (!hasAnimatedCastle) return;
    const id = window.setInterval(() => {
      if (!document.hidden) scheduleDrawRef.current();
    }, 250);
    return () => window.clearInterval(id);
  }, [hasAnimatedCastle]);

  const unproject = (sx: number, sy: number) => {
    const vp = viewportRef.current;
    return {
      x: Math.round(cxWorld + (sx - size.width * 0.5 - vp.offsetX) / (baseUnitPx * vp.scale)),
      y: Math.round(cyWorld - (sy - size.height * 0.5 - vp.offsetY) / (baseUnitPx * vp.scale)),
    };
  };

  const findCastleAt = (clientX: number, clientY: number): CastleRecord | null => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const vp = viewportRef.current;
    const pxPerUnit = baseUnitPx * vp.scale;
    const halfW = size.width * 0.5;
    const halfH = size.height * 0.5;

    let closest: CastleRecord | null = null;
    let minDist = Math.max(16, 14 * Math.sqrt(vp.scale));
    for (let i = 0; i < castles.length; i++) {
      const c = castles[i];
      if (frontlinesOnly && !frontlineSet.has(c.index)) continue;
      const px = halfW + (c.block_x - cxWorld) * pxPerUnit + vp.offsetX;
      const py = halfH - (c.block_y - cyWorld) * pxPerUnit + vp.offsetY;
      const d = Math.hypot(px - mx, py - my);
      if (d < minDist) {
        minDist = d;
        closest = c;
      }
    }
    return closest;
  };

  // Non-passive native wheel listener mutating viewportRef directly (zero React re-renders per wheel notch!)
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
      const mx = e.clientX - rect.left - s.width * 0.5;
      const my = e.clientY - rect.top - s.height * 0.5;
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      const prev = viewportRef.current;
      const nextScale = Math.max(0.45, Math.min(6, prev.scale * factor));
      const ratio = nextScale / prev.scale;
      viewportRef.current = {
        scale: nextScale,
        offsetX: mx - (mx - prev.offsetX) * ratio,
        offsetY: my - (my - prev.offsetY) * ratio,
      };
      if (hoveredCastleRef.current !== null) {
        hoveredCastleRef.current = null;
        setHoveredCastle(null);
      }
      scheduleDrawRef.current();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Keep map drag fluid even when the pointer glides over floating HUD cards or outside the canvas
  useEffect(() => {
    const onWindowMove = (e: MouseEvent) => {
      if (!draggingRef.current.active) return;
      const dx = e.clientX - draggingRef.current.startX;
      const dy = e.clientY - draggingRef.current.startY;
      if (Math.hypot(dx, dy) > 4) draggingRef.current.moved = true;
      viewportRef.current = {
        ...viewportRef.current,
        offsetX: draggingRef.current.origOffsetX + dx,
        offsetY: draggingRef.current.origOffsetY + dy,
      };
      if (hoveredCastleRef.current !== null) {
        hoveredCastleRef.current = null;
        setHoveredCastle(null);
      }
      scheduleDrawRef.current();
    };
    const onWindowUp = () => {
      if (!draggingRef.current.active) return;
      draggingRef.current.active = false;
      scheduleDrawRef.current();
    };
    window.addEventListener('mousemove', onWindowMove);
    window.addEventListener('mouseup', onWindowUp);
    return () => {
      window.removeEventListener('mousemove', onWindowMove);
      window.removeEventListener('mouseup', onWindowUp);
    };
  }, []);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    animTargetRef.current = null;
    draggingRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origOffsetX: viewportRef.current.offsetX,
      origOffsetY: viewportRef.current.offsetY,
    };
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    const hit = findCastleAt(e.clientX, e.clientY);
    if (!hit) return;
    onSelectCastle(hit.index);
    const safeCenterX = (size.width - (drawerOpen ? 340 : 0)) / 2;
    const safeCenterY = (size.height + 84) / 2;
    const targetScale = Math.min(5.5, Math.max(viewportRef.current.scale * 1.45, 2.0));
    animTargetRef.current = {
      scale: targetScale,
      offsetX:
        safeCenterX - size.width / 2 - (hit.block_x - cxWorld) * baseUnitPx * targetScale,
      offsetY:
        safeCenterY - size.height / 2 + (hit.block_y - cyWorld) * baseUnitPx * targetScale,
    };
    scheduleDrawRef.current();
  };

  const maxTooltipX = Math.max(12, size.width - (drawerOpen ? 565 : 225));
  const maxTooltipY = Math.max(12, size.height - 116);

  const handleMouseMove = (e: React.MouseEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (rect && onCursorCoordsChange) {
      const coords = unproject(e.clientX - rect.left, e.clientY - rect.top);
      const key = `${coords.x},${coords.y}`;
      if (key !== lastCoordsRef.current) {
        lastCoordsRef.current = key;
        onCursorCoordsChange(coords);
      }
    }

    if (draggingRef.current.active) {
      const dx = e.clientX - draggingRef.current.startX;
      const dy = e.clientY - draggingRef.current.startY;
      if (Math.hypot(dx, dy) > 4) draggingRef.current.moved = true;
      viewportRef.current = {
        ...viewportRef.current,
        offsetX: draggingRef.current.origOffsetX + dx,
        offsetY: draggingRef.current.origOffsetY + dy,
      };
      if (hoveredCastleRef.current !== null) {
        hoveredCastleRef.current = null;
        setHoveredCastle(null);
      }
      scheduleDrawRef.current();
      return;
    }

    const hit = findCastleAt(e.clientX, e.clientY);
    if (hit && rect) {
      const tx = Math.min(maxTooltipX, Math.max(12, e.clientX - rect.left + 16));
      const ty = Math.min(maxTooltipY, Math.max(12, e.clientY - rect.top - 12));
      if (hoveredCastleRef.current === hit.index && tooltipRef.current) {
        tooltipRef.current.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
      } else {
        hoveredCastleRef.current = hit.index;
        setHoveredCastle({ castle: hit, x: tx, y: ty });
        scheduleDrawRef.current();
      }
    } else if (hoveredCastleRef.current !== null) {
      hoveredCastleRef.current = null;
      setHoveredCastle(null);
      scheduleDrawRef.current();
    }
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if (!draggingRef.current.active) return;
    const wasMoved = draggingRef.current.moved;
    draggingRef.current.active = false;
    if (!wasMoved) {
      const hit = findCastleAt(e.clientX, e.clientY);
      onSelectCastle(hit ? hit.index : null);
    }
    scheduleDrawRef.current();
  };

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#111110] select-none">
      <canvas
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onMouseLeave={() => {
          hoveredCastleRef.current = null;
          lastCoordsRef.current = '';
          setHoveredCastle(null);
          onCursorCoordsChange?.(null);
          scheduleDrawRef.current();
        }}
        className={`h-full w-full ${hoveredCastle ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}`}
      />

      {/* Heatmap Gradient Pill (only displayed when a gradient heatmap is active) */}
      {heatmap !== 'factions' && (
        <div className="pointer-events-none absolute top-16 left-3.5 z-10 flex items-center gap-2 rounded-lg border border-[rgba(245,240,230,0.1)] bg-[#181816]/95 px-3 py-1.5 font-mono-num text-[10px] text-[#b5b0a6] shadow-lg">
          {heatmap === 'commanders' ? (
            <>
              <span>{t.war.legendLow}</span>
              <span className="h-1.5 w-24 rounded-full bg-gradient-to-r from-[#3a3936] via-[#c99c5e] to-[#f4e9d3]" />
              <span>{t.war.legendHigh}</span>
            </>
          ) : heatmap === 'strength' ? (
            <>
              <span>{t.war.legendWeak}</span>
              <span className="h-1.5 w-24 rounded-full bg-gradient-to-r from-[#d85c5c] via-[#d69a47] to-[#4eae80]" />
              <span>{t.war.legendStrong}</span>
            </>
          ) : (
            <>
              <span>{t.war.legendSafe}</span>
              <span className="h-1.5 w-24 rounded-full bg-gradient-to-r from-[#57544e] via-[#d69a47] to-[#d85c5c]" />
              <span>{t.war.legendExposed}</span>
            </>
          )}
        </div>
      )}

      {hoveredCastle && (
        <div
          ref={tooltipRef}
          className="pointer-events-none absolute top-0 left-0 z-30 w-56 rounded-lg border border-[rgba(245,240,230,0.14)] bg-[#181816]/96 px-3.5 py-2.5 text-[11.5px] shadow-[0_14px_34px_rgba(0,0,0,0.6)] will-change-transform"
          style={{
            transform: `translate3d(${hoveredCastle.x}px, ${hoveredCastle.y}px, 0)`,
          }}
        >
          <div className="flex items-center justify-between gap-2 pb-1">
            <span className="font-display text-[12px] font-semibold text-[#ece9e2]">
              {t.war.citadel} #{hoveredCastle.castle.index}
            </span>
            <span
              className="rounded-md px-1.5 py-0.5 font-mono-num text-[10px] font-medium"
              style={{
                backgroundColor: FACTION_COLORS[hoveredCastle.castle.faction].bg,
                color: FACTION_COLORS[hoveredCastle.castle.faction].primary,
              }}
            >
              {hoveredCastle.castle.faction}
            </span>
          </div>
          <div className="truncate font-medium text-[#ece9e2]">{hoveredCastle.castle.account}</div>
          <div className="mt-2 grid grid-cols-3 gap-2 border-t border-[rgba(245,240,230,0.08)] pt-1.5 font-mono-num text-[10px] text-[#938e85]">
            <span>
              CMD <strong className="text-[#ece9e2]">{formatNumber(hoveredCastle.castle.commanders)}</strong>
            </span>
            <span>
              STR{' '}
              <strong className="text-[#4eae80]">
                {Math.round(hoveredCastle.castle.relative_strength * 100)}%
              </strong>
            </span>
            <span className="text-right text-[#747068]">
              [{hoveredCastle.castle.block_x},{hoveredCastle.castle.block_y}]
            </span>
          </div>
        </div>
      )}
    </div>
  );
});
