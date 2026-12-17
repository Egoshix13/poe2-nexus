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

// Fast deterministic 2D value noise + FBM for procedural Wraeclast coastlines & topographic relief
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

function drawCompassRose(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.save();
  ctx.translate(cx, cy);

  // Outer brass ring & ticks
  ctx.strokeStyle = 'rgba(200, 162, 88, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(200, 162, 88, 0.12)';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  // Minor diagonal needles (NE, SE, SW, NW)
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.62);
    ctx.lineTo(r * 0.1, 0);
    ctx.lineTo(0, r * 0.62);
    ctx.lineTo(-r * 0.1, 0);
    ctx.closePath();
    ctx.fillStyle = 'rgba(200, 162, 88, 0.16)';
    ctx.fill();
    ctx.restore();
  }

  // Major cardinal needles (N, E, S, W) — half-shaded cartographic bevel
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.save();
    ctx.rotate(a);
    const len = i === 0 ? r * 0.96 : r * 0.82;
    const w = r * 0.16;

    ctx.beginPath();
    ctx.moveTo(0, -len);
    ctx.lineTo(w, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = i === 0 ? 'rgba(228, 197, 128, 0.55)' : 'rgba(200, 162, 88, 0.34)';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, -len);
    ctx.lineTo(-w, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = 'rgba(120, 96, 52, 0.28)';
    ctx.fill();
    ctx.restore();
  }

  // Center pin
  ctx.beginPath();
  ctx.arc(0, 0, 2.4, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(228, 197, 128, 0.65)';
  ctx.fill();

  // Cardinal glyphs
  ctx.font = '600 8.5px "Cinzel", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(228, 197, 128, 0.52)';
  ctx.fillText('N', 0, -r - 8);
  ctx.fillStyle = 'rgba(200, 162, 88, 0.28)';
  ctx.fillText('S', 0, r + 8);
  ctx.fillText('E', r + 8, 0);
  ctx.fillText('W', -r - 8, 0);

  ctx.restore();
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

  // Pre-baked procedural Wraeclast Atlas terrain + gradient-normalized iso-contours + organic faction territories
  // Computed once per league/castle update (0ms per-frame overhead during smooth pan & zoom!)
  const atlasTerrainCanvas = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const pad = 18;
    const minX = bounds.minX - pad;
    const maxX = bounds.maxX + pad;
    const minY = bounds.minY - pad;
    const maxY = bounds.maxY + pad;
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);

    const vw = 800;
    const vh = Math.max(380, Math.min(640, Math.round(vw * (spanY / spanX))));
    const off = document.createElement('canvas');
    off.width = vw;
    off.height = vh;
    const octx = off.getContext('2d');
    if (!octx) return null;

    const img = octx.createImageData(vw, vh);
    const heightMap = new Float32Array(vw * vh);
    const nearestFaction = new Int8Array(vw * vh);
    const borderCrease = new Float32Array(vw * vh);
    const dist1Arr = new Float32Array(vw * vh);

    const factionCode: Record<FactionName, number> = { Ezomyte: 1, Maraketh: 2, Karui: 3 };
    const codeToRgb: Record<number, [number, number, number]> = {
      1: FACTION_RGB.Ezomyte,
      2: FACTION_RGB.Maraketh,
      3: FACTION_RGB.Karui,
    };

    const maxR = 6.2;
    const maxRSq = maxR * maxR;
    const showFacWash = showTerritories && !frontlinesOnly && castles.length > 0;

    // Pass 1: Continuous smooth-sum metaball + domain-warped FBM continents (zero bullseyes, zero blocky jumps!)
    for (let py = 0; py < vh; py++) {
      const wy = maxY - (py / (vh - 1)) * spanY;
      for (let px = 0; px < vw; px++) {
        const wx = minX + (px / (vw - 1)) * spanX;
        const idx = py * vw + px;

        // Domain warp coordinates gently so coastlines & faction borders curve like real geography
        const warpX = (fbm2D(wx * 0.16 + 7.4, wy * 0.16 - 3.2) - 0.5) * 2.1;
        const warpY = (fbm2D(wx * 0.16 - 5.1, wy * 0.16 + 8.6) - 0.5) * 2.1;
        const wwx = wx + warpX * 0.55;
        const wwy = wy + warpY * 0.55;

        let best1Sq = maxRSq;
        let best2Sq = maxRSq;
        let f1 = 0;
        let f2 = 0;
        let landSum = 0;

        for (let i = 0; i < castles.length; i++) {
          const c = castles[i];
          // Smooth broad metaball landmass lift (order-independent!)
          const dxl = wwx - c.block_x;
          const dyl = wwy - c.block_y;
          const d2l = dxl * dxl + dyl * dyl;
          if (d2l < 42) {
            landSum += Math.exp(-d2l * 0.11);
          }

          // Slightly warped Voronoi distance for organic faction frontiers (never ruler-straight polygons!)
          const dxv = wx + warpX * 0.35 - c.block_x;
          const dyv = wy + warpY * 0.35 - c.block_y;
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

        // Smooth saturating continental shelf: blends overlapping strongholds into unified landmasses
        const landLift = 1 - Math.exp(-landSum * 0.65);

        // Rich multi-scale Wraeclast relief (macro continents + coastal fjords + peripheral outer islands)
        const macro = fbm2D((wx + warpX * 0.8) * 0.085 + 3.1, (wy + warpY * 0.8) * 0.085 - 1.7);
        const ridge = 1 - Math.abs(fbm2D(wx * 0.19 - 4.4, wy * 0.19 + 2.9) * 2 - 1);
        const h = macro * 0.46 + ridge * 0.18 + landLift * 0.46;

        heightMap[idx] = h;
        nearestFaction[idx] = f1;
        dist1Arr[idx] = Math.sqrt(best1Sq);

        if (f1 && f2 && f2 !== f1) {
          const margin = Math.sqrt(best2Sq) - dist1Arr[idx];
          if (margin < 0.24) {
            borderCrease[idx] = 1 - margin / 0.24;
          }
        }
      }
    }

    // Pass 2: Shaded obsidian-parchment cartography with gradient-normalized anti-aliased iso-contours
    const seaLevel = 0.505;
    for (let py = 0; py < vh; py++) {
      for (let px = 0; px < vw; px++) {
        const idx = py * vw + px;
        const h = heightMap[idx];

        // Per-pixel central difference gradient (gives BOTH 3D hillshade AND uniform-width crisp ink contours!)
        const dhx =
          (heightMap[py * vw + Math.min(vw - 1, px + 1)] -
            heightMap[py * vw + Math.max(0, px - 1)]) *
          0.5;
        const dhy =
          (heightMap[Math.min(vh - 1, py + 1) * vw + px] -
            heightMap[Math.max(0, py - 1) * vw + px]) *
          0.5;
        const grad = Math.max(0.0022, Math.hypot(dhx, dhy));
        const shade = Math.max(-0.22, Math.min(0.24, (-dhx - dhy) * 10.5));

        let r: number;
        let g: number;
        let b: number;

        if (h < seaLevel) {
          // Charted Wraeclast obsidian-indigo sea -> coastal teal-slate shallows
          const tSea = Math.max(0, Math.min(1, h / seaLevel));
          const shelf = tSea * tSea * tSea;
          r = 9 + shelf * 15;
          g = 13 + shelf * 21;
          b = 22 + shelf * 29;

          // Razor-sharp anti-aliased bathymetric ocean contours (uniform ~1.1px ink width!)
          for (const lvl of [0.33, 0.42]) {
            const pxDist = Math.abs(h - lvl) / grad;
            if (pxDist < 1.15) {
              const ink = (1 - pxDist / 1.15) * 0.22;
              r = r * (1 - ink) + 92 * ink;
              g = g * (1 - ink) + 128 * ink;
              b = b * (1 - ink) + 168 * ink;
            }
          }
        } else {
          // Carved obsidian-slate Wraeclast landmass with subtle NW hillshading
          const tLand = Math.max(0, Math.min(1, (h - seaLevel) / 0.48));
          r = 24 + tLand * 24 + shade * 42;
          g = 26 + tLand * 22 + shade * 38;
          b = 35 + tLand * 21 + shade * 44;

          // Continuous razor-sharp antique-gold topographic elevation contours
          for (const lvl of [0.62, 0.74, 0.86]) {
            const pxDist = Math.abs(h - lvl) / grad;
            if (pxDist < 1.05) {
              const ink = (1 - pxDist / 1.05) * 0.22;
              r = r * (1 - ink) + 206 * ink;
              g = g * (1 - ink) + 172 * ink;
              b = b * (1 - ink) + 108 * ink;
            }
          }
        }

        // Crisp continuous golden-brass shoreline ink (~1.4px anti-aliased!)
        const coastPx = Math.abs(h - seaLevel) / grad;
        if (coastPx < 1.55) {
          const coastK = (1 - coastPx / 1.55) * 0.48;
          r = r * (1 - coastK) + 216 * coastK;
          g = g * (1 - coastK) + 182 * coastK;
          b = b * (1 - coastK) + 116 * coastK;
        }

        // Organic faction territory wash (rich over landmasses, gently fading over open sea!)
        if (showFacWash) {
          const fc = nearestFaction[idx];
          if (fc > 0) {
            const [fr, fg, fb] = codeToRgb[fc];
            const edgeFade = Math.max(0, 1 - dist1Arr[idx] / maxR);
            const landMask = h >= seaLevel ? 1.0 : Math.max(0.14, (h / seaLevel) * 0.34);
            const wash = Math.min(0.38, (0.06 + edgeFade * edgeFade * 0.26) * landMask);
            r = r * (1 - wash) + fr * wash;
            g = g * (1 - wash) + fg * wash;
            b = b * (1 - wash) + fb * wash;

            // Luminous contested border vein along land & coastal frontiers
            const crease = borderCrease[idx];
            if (crease > 0 && h >= seaLevel - 0.06) {
              const ck = crease * (h >= seaLevel ? 0.36 : 0.14);
              r = r * (1 - ck) + 244 * ck;
              g = g * (1 - ck) + 190 * ck;
              b = b * (1 - ck) + 110 * ck;
            }
          }
        }

        // Ultra-fine parchment/stone micro-grain
        const grain = (hash2i(px * 3 + 7, py * 3 + 13) - 0.5) * 4;
        const pIdx = idx * 4;
        img.data[pIdx] = Math.max(0, Math.min(255, Math.round(r + grain)));
        img.data[pIdx + 1] = Math.max(0, Math.min(255, Math.round(g + grain)));
        img.data[pIdx + 2] = Math.max(0, Math.min(255, Math.round(b + grain)));
        img.data[pIdx + 3] = 255;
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

  // Smooth repeatable camera glide to a specific castle
  useEffect(() => {
    if (!focusRequest) return;
    const target = castleMap.get(focusRequest.index);
    if (!target) return;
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
  }, [focusRequest]);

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
      if (canvas.width !== size.width * dpr || canvas.height !== size.height * dpr) {
        canvas.width = size.width * dpr;
        canvas.height = size.height * dpr;
      }
      ctx.save();
      ctx.scale(dpr, dpr);

      // 1) Deep Abyssal Ocean fallback outside the pre-baked Atlas canvas
      ctx.fillStyle = '#090d16';
      ctx.fillRect(0, 0, size.width, size.height);

      // 2) Pre-baked Procedural Wraeclast Atlas Terrain, Topographic Contours & Faction Territories
      if (atlasTerrainCanvas) {
        const tl = project(atlasTerrainCanvas.minX, atlasTerrainCanvas.maxY);
        const br = project(atlasTerrainCanvas.maxX, atlasTerrainCanvas.minY);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(atlasTerrainCanvas.canvas, tl.x, tl.y, br.x - tl.x, br.y - tl.y);
        ctx.restore();
      }

      // 3) World-Anchored Map Device Astrolabe Rings, Rhumb Bearings & Drifting Atlas Mist
      const originPt = project(cxWorld, cyWorld);
      const atlasSpanPx =
        Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * baseUnitPx * viewport.scale;

      ctx.save();
      // Soft atmospheric drifting fog wisps in the outer charted sea (PoE2 Atlas fog-of-war ambience)
      const drift = timeMs * 0.000045;
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + drift * (i % 2 === 0 ? 1 : -0.7);
        const dist = atlasSpanPx * (0.48 + (i % 3) * 0.14);
        const fx = originPt.x + Math.cos(ang) * dist;
        const fy = originPt.y + Math.sin(ang) * dist * 0.72;
        const fr = Math.max(150, atlasSpanPx * (0.28 + (i % 2) * 0.1));
        const fog = ctx.createRadialGradient(fx, fy, 10, fx, fy, fr);
        const isWarm = i % 3 === 0;
        fog.addColorStop(0, isWarm ? 'rgba(200, 152, 78, 0.045)' : 'rgba(72, 118, 178, 0.055)');
        fog.addColorStop(1, 'rgba(9, 13, 22, 0)');
        ctx.fillStyle = fog;
        ctx.beginPath();
        ctx.arc(fx, fy, fr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Delicate antique-brass Astrolabe rings & radial rhumb bearings (no square grid!)
      const rInner = Math.max(80, atlasSpanPx * 0.34);
      const rMid = Math.max(140, atlasSpanPx * 0.56);
      const rOuter = Math.max(210, atlasSpanPx * 0.78);

      // 12 radial rhumb navigation lines radiating gently from inner ring outward
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        const x1 = originPt.x + Math.cos(a) * (rInner * 0.45);
        const y1 = originPt.y + Math.sin(a) * (rInner * 0.45);
        const x2 = originPt.x + Math.cos(a) * (rOuter * 1.35);
        const y2 = originPt.y + Math.sin(a) * (rOuter * 1.35);
        const grad = ctx.createLinearGradient(x1, y1, x2, y2);
        grad.addColorStop(0, 'rgba(200, 162, 88, 0.015)');
        grad.addColorStop(0.55, i % 3 === 0 ? 'rgba(200, 162, 88, 0.085)' : 'rgba(200, 162, 88, 0.045)');
        grad.addColorStop(1, 'rgba(200, 162, 88, 0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = i % 3 === 0 ? 1 : 0.7;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      // Concentric engraved brass rings (clearly legible antique Map Device astrolabe)
      ctx.strokeStyle = 'rgba(200, 162, 88, 0.11)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(originPt.x, originPt.y, rInner, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(200, 162, 88, 0.16)';
      ctx.setLineDash([5, 7]);
      ctx.beginPath();
      ctx.arc(originPt.x, originPt.y, rMid, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = 'rgba(200, 162, 88, 0.2)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(originPt.x, originPt.y, rOuter, 0, Math.PI * 2);
      ctx.stroke();

      // Engraved degree tick marks around outer Astrolabe ring
      ctx.strokeStyle = 'rgba(228, 197, 128, 0.25)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let deg = 0; deg < 360; deg += 5) {
        const rad = (deg * Math.PI) / 180;
        const tickLen = deg % 30 === 0 ? 9 : deg % 15 === 0 ? 5.5 : 2.5;
        ctx.moveTo(originPt.x + Math.cos(rad) * (rOuter - tickLen), originPt.y + Math.sin(rad) * (rOuter - tickLen));
        ctx.lineTo(originPt.x + Math.cos(rad) * rOuter, originPt.y + Math.sin(rad) * rOuter);
      }
      ctx.stroke();

      // Subtle golden Atlas starlight dust motes
      for (let i = 0; i < 48; i++) {
        const sx = ((i * 197 + 41) % 997) / 997;
        const sy = ((i * 313 + 73) % 991) / 991;
        const twinkle = 0.55 + 0.45 * Math.sin(timeMs * 0.0014 + i * 1.7);
        const r = i % 6 === 0 ? 1.4 : 0.85;
        ctx.fillStyle =
          i % 5 === 0
            ? `rgba(228, 197, 128, ${(0.22 * twinkle).toFixed(3)})`
            : `rgba(186, 212, 245, ${(0.1 * twinkle).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx * size.width, sy * size.height, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 4) Edges — Curved Cartographic Supply Roads & Animated Frontline Vectors
      const dashFlow = -(timeMs * 0.02) % 10;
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

        // Subtle organic road curvature deterministic per edge
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const dist = Math.hypot(dx, dy) || 1;
        const bendSign = (edge.from * 31 + edge.to * 17) % 2 === 0 ? 1 : -1;
        const bend = Math.min(12, dist * 0.08) * bendSign;
        const cpx = (pa.x + pb.x) / 2 - (dy / dist) * bend;
        const cpy = (pa.y + pb.y) / 2 + (dx / dist) * bend;
        // Exact quadratic curve midpoint at t=0.5
        const midX = 0.25 * pa.x + 0.5 * cpx + 0.25 * pb.x;
        const midY = 0.25 * pa.y + 0.5 * cpy + 0.25 * pb.y;

        ctx.save();
        // Dark casing underneath for crisp contrast against colored territories
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.quadraticCurveTo(cpx, cpy, pb.x, pb.y);
        ctx.strokeStyle = 'rgba(6, 8, 14, 0.55)';
        ctx.lineWidth = isSelEdge ? 4.2 : edge.isFrontline ? 3.2 : 2.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.quadraticCurveTo(cpx, cpy, pb.x, pb.y);

        if (isSelEdge) {
          ctx.strokeStyle = '#f2d590';
          ctx.lineWidth = 2.1;
          ctx.shadowColor = 'rgba(228, 197, 128, 0.65)';
          ctx.shadowBlur = 8;
        } else if (edge.isFrontline) {
          ctx.strokeStyle = 'rgba(232, 82, 82, 0.82)';
          ctx.lineWidth = 1.45;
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
          const clashGlow = ctx.createRadialGradient(midX, midY, 0, midX, midY, 6.5);
          clashGlow.addColorStop(0, 'rgba(242, 198, 112, 0.55)');
          clashGlow.addColorStop(1, 'rgba(217, 72, 72, 0)');
          ctx.fillStyle = clashGlow;
          ctx.beginPath();
          ctx.arc(midX, midY, 6.5, 0, Math.PI * 2);
          ctx.fill();

          drawDiamond(ctx, midX, midY, 2.3);
          ctx.fillStyle = '#f3d999';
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

        // Ambient brazier light pool cast by every citadel onto the dark topographic terrain
        const [fr, fg, fb] = FACTION_RGB[c.faction];
        const haloR = r * (tier === 3 ? 3.5 : tier === 2 ? 2.6 : 1.9);
        const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, haloR);
        const haloAlpha = isSelected ? 0.42 : tier === 3 ? 0.34 : tier === 2 ? 0.24 : 0.17;
        halo.addColorStop(0, `rgba(${fr}, ${fg}, ${fb}, ${haloAlpha})`);
        halo.addColorStop(1, `rgba(${fr}, ${fg}, ${fb}, 0)`);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
        ctx.fill();

        if (bloodMoon || underAttack) {
          drawDiamond(ctx, p.x, p.y, r + 5 + pulse * 6);
          ctx.strokeStyle = bloodMoon
            ? `rgba(217, 72, 72, ${0.45 + pulse * 0.5})`
            : `rgba(217, 155, 56, ${0.45 + pulse * 0.5})`;
          ctx.lineWidth = 1.8;
          ctx.stroke();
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

      // 6) Atmospheric Edge Vignette & Engraved Cartographer's Compass Rose
      const vig = ctx.createRadialGradient(
        size.width * 0.5,
        size.height * 0.5,
        Math.min(size.width, size.height) * 0.34,
        size.width * 0.5,
        size.height * 0.5,
        Math.max(size.width, size.height) * 0.72
      );
      vig.addColorStop(0, 'rgba(6, 8, 13, 0)');
      vig.addColorStop(1, 'rgba(5, 7, 12, 0.58)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, size.width, size.height);

      // Subtle antique-brass Compass Rose tucked cleanly in bottom-right above zoom pill
      const compassX = drawerOpen ? size.width - 392 : size.width - 54;
      const compassY = size.height - 96;
      if (compassX > 320 && compassY > 140) {
        drawCompassRose(ctx, compassX, compassY, 26);
      }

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
    atlasTerrainCanvas,
    bounds,
    cxWorld,
    cyWorld,
    baseUnitPx,
    drawerOpen,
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

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    animTargetRef.current = null;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    // Exact center-relative coordinates matching project() -> cursor stays pixel-locked!
    const mx = e.clientX - rect.left - size.width / 2;
    const my = e.clientY - rect.top - size.height / 2;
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
        onWheel={handleWheel}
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
