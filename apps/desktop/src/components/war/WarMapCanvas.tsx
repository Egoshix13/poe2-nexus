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

  // Smooth high-res offscreen Voronoi territory layer (soft feathered territories, zero blocky borders)
  const voronoiCanvas = useMemo(() => {
    if (typeof document === 'undefined' || castles.length === 0) return null;
    const pad = 5;
    const minX = bounds.minX - pad;
    const maxX = bounds.maxX + pad;
    const minY = bounds.minY - pad;
    const maxY = bounds.maxY + pad;
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);

    const vw = 440;
    const vh = Math.max(200, Math.round(vw * (spanY / spanX)));
    const off = document.createElement('canvas');
    off.width = vw;
    off.height = vh;
    const octx = off.getContext('2d');
    if (!octx) return null;

    const img = octx.createImageData(vw, vh);
    const maxR = 4.9;
    const maxRSq = maxR * maxR;

    for (let py = 0; py < vh; py++) {
      const wy = maxY - (py / (vh - 1)) * spanY;
      for (let px = 0; px < vw; px++) {
        const wx = minX + (px / (vw - 1)) * spanX;
        let best1Sq = maxRSq;
        let best2Sq = maxRSq;
        let f1: FactionName | null = null;
        let f2: FactionName | null = null;

        for (let i = 0; i < castles.length; i++) {
          const c = castles[i];
          const dx = wx - c.block_x;
          const dy = wy - c.block_y;
          const d2 = dx * dx + dy * dy;
          if (d2 < best1Sq) {
            best2Sq = best1Sq;
            f2 = f1;
            best1Sq = d2;
            f1 = c.faction;
          } else if (d2 < best2Sq) {
            best2Sq = d2;
            f2 = c.faction;
          }
        }

        if (!f1) continue;
        const d1 = Math.sqrt(best1Sq);
        const d2 = Math.sqrt(best2Sq);
        const [r, g, b] = FACTION_RGB[f1];

        // Smooth radial falloff toward void
        const edgeFade = Math.max(0, 1 - d1 / maxR);
        let alpha = 0.04 + edgeFade * edgeFade * 0.16;

        // Subtle anti-aliased crease where two opposing factions meet (never harsh jagged blocks)
        if (f2 && f2 !== f1) {
          const margin = d2 - d1;
          if (margin < 0.22) {
            const crease = 1 - margin / 0.22;
            alpha = Math.min(0.32, alpha + crease * 0.12);
          }
        }

        const pIdx = (py * vw + px) * 4;
        img.data[pIdx] = r;
        img.data[pIdx + 1] = g;
        img.data[pIdx + 2] = b;
        img.data[pIdx + 3] = Math.round(alpha * 255);
      }
    }

    octx.putImageData(img, 0, 0);
    return { canvas: off, minX, maxX, minY, maxY };
  }, [castles, bounds]);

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

      // 1) Pure carbon obsidian backdrop
      ctx.fillStyle = '#070708';
      ctx.fillRect(0, 0, size.width, size.height);

      // 2) Smooth Voronoi Geopolitical Territories
      if (showTerritories && voronoiCanvas && !frontlinesOnly) {
        const tl = project(voronoiCanvas.minX, voronoiCanvas.maxY);
        const br = project(voronoiCanvas.maxX, voronoiCanvas.minY);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(voronoiCanvas.canvas, tl.x, tl.y, br.x - tl.x, br.y - tl.y);
        ctx.restore();
      }

      // 3) Engraved Tactical Coordinate Grid
      ctx.save();
      ctx.font = '10px "JetBrains Mono", monospace';
      const gridStep = viewport.scale >= 2.2 ? 2 : 5;
      const visTopLeft = unproject(0, 0);
      const visBotRight = unproject(size.width, size.height);
      const xStart = Math.floor(visTopLeft.x / gridStep) * gridStep;
      const xEnd = Math.ceil(visBotRight.x / gridStep) * gridStep;
      const yStart = Math.floor(visBotRight.y / gridStep) * gridStep;
      const yEnd = Math.ceil(visTopLeft.y / gridStep) * gridStep;

      for (let gx = xStart; gx <= xEnd; gx += gridStep) {
        const p = project(gx, 0);
        if (p.x < 34 || p.x > size.width - (drawerOpen ? 350 : 14)) continue;
        ctx.strokeStyle = gx === 0 ? 'rgba(200, 162, 88, 0.16)' : 'rgba(255, 255, 255, 0.035)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(p.x) + 0.5, 0);
        ctx.lineTo(Math.round(p.x) + 0.5, size.height);
        ctx.stroke();

        ctx.fillStyle = gx === 0 ? 'rgba(228, 197, 128, 0.55)' : 'rgba(168, 162, 158, 0.32)';
        ctx.textAlign = 'center';
        ctx.fillText(`X:${gx}`, p.x, size.height - 8);
      }

      for (let gy = yStart; gy <= yEnd; gy += gridStep) {
        const p = project(0, gy);
        if (p.y < 14 || p.y > size.height - 24) continue;
        ctx.strokeStyle = gy === 0 ? 'rgba(200, 162, 88, 0.16)' : 'rgba(255, 255, 255, 0.035)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, Math.round(p.y) + 0.5);
        ctx.lineTo(size.width, Math.round(p.y) + 0.5);
        ctx.stroke();

        ctx.fillStyle = gy === 0 ? 'rgba(228, 197, 128, 0.55)' : 'rgba(168, 162, 158, 0.32)';
        ctx.textAlign = 'left';
        ctx.fillText(`Y:${gy}`, 8, p.y - 3);
      }
      ctx.restore();

      // 4) Edges — Supply Routes & Animated Frontline Vectors
      const dashFlow = -(timeMs * 0.018) % 10;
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

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);

        if (isSelEdge) {
          ctx.strokeStyle = '#e4c580';
          ctx.lineWidth = 1.9;
        } else if (edge.isFrontline) {
          ctx.strokeStyle = 'rgba(217, 72, 72, 0.72)';
          ctx.lineWidth = 1.35;
          ctx.setLineDash([6, 4]);
          ctx.lineDashOffset = dashFlow;
        } else {
          ctx.strokeStyle = FACTION_COLORS[edge.fromFaction].border.replace('0.5', '0.18');
          ctx.lineWidth = 0.9;
        }
        ctx.stroke();

        if (edge.isFrontline && !isSelEdge) {
          const mx = (pa.x + pb.x) / 2;
          const my = (pa.y + pb.y) / 2;
          ctx.setLineDash([]);
          drawDiamond(ctx, mx, my, 2.2);
          ctx.fillStyle = '#e4c580';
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
    voronoiCanvas,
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

      {/* Dynamic Bottom-Left Tactical Legend */}
      <div className="pointer-events-none absolute bottom-6 left-3 z-10 flex flex-wrap items-center gap-3 border border-white/[0.08] bg-[#08080a]/88 px-2.5 py-1.5 font-mono-num text-[9px] tracking-wider text-stone-400 uppercase backdrop-blur-sm">
        {heatmap === 'factions' ? (
          <>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-1.5 w-1.5 rotate-45 bg-stone-300" />
              {t.war.legendOutpost}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rotate-45 border border-stone-200 bg-transparent" />
              {t.war.legendFortress}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 border border-[#c8a258]" />
              {t.war.legendCitadel}
            </span>
            <span className="border-l border-white/15 pl-2.5 text-[#d94848]">
              --- {t.war.legendFrontline}
            </span>
          </>
        ) : heatmap === 'commanders' ? (
          <div className="flex items-center gap-2">
            <span>{t.war.legendLow}</span>
            <span className="h-1.5 w-24 bg-gradient-to-r from-[#303038] via-[#b8863a] to-[#fffae8]" />
            <span>{t.war.legendHigh}</span>
          </div>
        ) : heatmap === 'strength' ? (
          <div className="flex items-center gap-2">
            <span>{t.war.legendWeak}</span>
            <span className="h-1.5 w-24 bg-gradient-to-r from-[#d94848] via-[#d99b38] to-[#3db885]" />
            <span>{t.war.legendStrong}</span>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <span>{t.war.legendSafe}</span>
            <span className="h-1.5 w-24 bg-gradient-to-r from-[#52525b] via-[#d99b38] to-[#d94848]" />
            <span>{t.war.legendExposed}</span>
          </div>
        )}
      </div>

      {hovered && (
        <div
          className="pointer-events-none absolute z-30 w-52 border border-[#c8a258]/55 bg-[#09090b]/95 px-3 py-2 text-[11px] shadow-2xl"
          style={{
            left: Math.min(maxTooltipX, Math.max(12, hovered.x + 16)),
            top: Math.min(size.height - 110, Math.max(12, hovered.y - 12)),
          }}
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-1">
            <span className="font-display text-xs font-bold text-[#e4c580] uppercase">
              {t.war.citadel} #{hovered.castle.index}
            </span>
            <span
              className="font-mono-num px-1.5 py-0.5 text-[10px] font-semibold uppercase"
              style={{
                backgroundColor: FACTION_COLORS[hovered.castle.faction].bg,
                color: FACTION_COLORS[hovered.castle.faction].primary,
              }}
            >
              {hovered.castle.faction}
            </span>
          </div>
          <div className="mt-1.5 truncate font-medium text-stone-100">{hovered.castle.account}</div>
          <div className="mt-1.5 grid grid-cols-3 gap-2 font-mono-num text-[10px] text-stone-400">
            <span>
              CMD <strong className="text-stone-100">{formatNumber(hovered.castle.commanders)}</strong>
            </span>
            <span>
              STR{' '}
              <strong className="text-[#3db885]">
                {Math.round(hovered.castle.relative_strength * 100)}%
              </strong>
            </span>
            <span className="text-right">
              [{hovered.castle.block_x},{hovered.castle.block_y}]
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
