import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  cleanPassiveStatText,
  type CompactSkillTree,
  type CompactTreeNode,
  type NormalizedBuildPassive,
} from '@poe2-nexus/shared';
import { Crosshair, Minus, Plus } from 'lucide-react';

interface PassiveTreeCanvasProps {
  tree: CompactSkillTree;
  allocatedMap: ReadonlyMap<string, NormalizedBuildPassive>;
  searchQuery: string;
  selectedAscendancyId?: string;
  focusClassIndex?: number;
  onClickNode: (node: CompactTreeNode) => void;
}

export const PassiveTreeCanvas: React.FC<PassiveTreeCanvasProps> = React.memo(({
  tree,
  allocatedMap,
  searchQuery,
  selectedAscendancyId,
  focusClassIndex,
  onClickNode,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  const [size, setSize] = useState({ width: 960, height: 640 });
  const [hovered, setHovered] = useState<{
    node: CompactTreeNode;
    screenX: number;
    screenY: number;
  } | null>(null);

  // Camera & hover refs so panning/zooming/hovering runs directly on canvas at 60fps with ZERO React churn!
  const camRef = useRef({ x: 0, y: 0, zoom: 0.032 });
  const dragRef = useRef({ active: false, moved: false, startX: 0, startY: 0, camX: 0, camY: 0 });
  const hoveredSkillRef = useRef<string | null>(null);
  const bgGradRef = useRef<{ w: number; h: number; grad: CanvasGradient } | null>(null);
  const drawRafRef = useRef<number | null>(null);

  // Index nodes by skill, pre-normalize search text, and build O(1) spatial grid ONLY when tree/ascendancy changes
  const { nodeBySkill, visibleNodes, edges, searchIndex, spatialGrid } = useMemo(() => {
    const bySkill = new Map<string, CompactTreeNode>();
    const visible: CompactTreeNode[] = [];
    for (const n of tree.nodes) {
      bySkill.set(n.skill, n);
      // Show all main tree nodes + selected ascendancy nodes (or all ascendancies if none chosen)
      if (!n.ascendancyId || !selectedAscendancyId || n.ascendancyId === selectedAscendancyId) {
        visible.push(n);
      }
    }
    const visSet = new Set(visible.map((n) => n.skill));
    const edgeList: Array<[CompactTreeNode, CompactTreeNode]> = [];
    const seenEdge = new Set<string>();
    const GRID_CELL = 240;
    const grid = new Map<string, CompactTreeNode[]>();
    const sIdx: Array<{ skill: string; haystack: string }> = [];

    for (const a of visible) {
      const gx = Math.floor(a.x / GRID_CELL);
      const gy = Math.floor(a.y / GRID_CELL);
      const cellKey = `${gx},${gy}`;
      let bucket = grid.get(cellKey);
      if (!bucket) {
        bucket = [];
        grid.set(cellKey, bucket);
      }
      bucket.push(a);

      sIdx.push({
        skill: a.skill,
        haystack: `${a.name}\n${a.id}\n${a.stats.map(cleanPassiveStatText).join('\n')}`.toLowerCase(),
      });

      for (const toSkill of a.out) {
        if (!visSet.has(toSkill)) continue;
        const b = bySkill.get(toSkill);
        if (!b) continue;
        // Skip very long teleport jump lines between unrelated islands
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        if (dx * dx + dy * dy > 3200 * 3200) continue;
        const k = a.skill < b.skill ? `${a.skill}:${b.skill}` : `${b.skill}:${a.skill}`;
        if (!seenEdge.has(k)) {
          seenEdge.add(k);
          edgeList.push([a, b]);
        }
      }
    }

    return {
      nodeBySkill: bySkill,
      visibleNodes: visible,
      edges: edgeList,
      searchIndex: sIdx,
      spatialGrid: grid,
    };
  }, [tree, selectedAscendancyId]);

  const deferredSearchQuery = React.useDeferredValue(searchQuery);
  const searchMatches = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    const matches = new Set<string>();
    if (q.length >= 2) {
      for (let i = 0; i < searchIndex.length; i++) {
        if (searchIndex[i].haystack.includes(q)) {
          matches.add(searchIndex[i].skill);
        }
      }
    }
    return matches;
  }, [searchIndex, deferredSearchQuery]);

  // Keep container dimensions synced
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) {
        setSize({ width: Math.floor(r.width), height: Math.floor(r.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Size GPU backing buffer ONLY when container dimensions change (never on drag/hover!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    bgGradRef.current = null;
  }, [size.width, size.height]);

  const drawStateRef = useRef({ visibleNodes, edges, allocatedMap, searchMatches, size });
  drawStateRef.current = { visibleNodes, edges, allocatedMap, searchMatches, size };

  const drawNow = () => {
    drawRafRef.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { visibleNodes: nodes, edges: edgeList, allocatedMap: allocMap, searchMatches: matches, size: s } =
      drawStateRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.floor(s.width * dpr);
    const targetH = Math.floor(s.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      bgGradRef.current = null;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Cached obsidian radial backdrop
    if (!bgGradRef.current || bgGradRef.current.w !== s.width || bgGradRef.current.h !== s.height) {
      const grad = ctx.createRadialGradient(
        s.width * 0.5,
        s.height * 0.5,
        40,
        s.width * 0.5,
        s.height * 0.5,
        Math.max(s.width, s.height) * 0.72
      );
      grad.addColorStop(0, '#100f0d');
      grad.addColorStop(1, '#050507');
      bgGradRef.current = { w: s.width, h: s.height, grad };
    }
    ctx.fillStyle = bgGradRef.current.grad;
    ctx.fillRect(0, 0, s.width, s.height);

    const { x: camX, y: camY, zoom } = camRef.current;
    const halfW = s.width * 0.5;
    const halfH = s.height * 0.5;
    const pad = 80;

    // 1) Base edges + color-batched active edges (max 4 stroke() calls total!)
    ctx.lineWidth = Math.max(0.75, Math.min(2.2, zoom * 24));
    ctx.strokeStyle = 'rgba(130, 122, 108, 0.22)';
    ctx.beginPath();
    const goldEdges: number[] = [];
    const redEdges: number[] = [];
    const blueEdges: number[] = [];

    for (let i = 0; i < edgeList.length; i++) {
      const [a, b] = edgeList[i];
      const ax = (a.x - camX) * zoom + halfW;
      const ay = (a.y - camY) * zoom + halfH;
      const bx = (b.x - camX) * zoom + halfW;
      const by = (b.y - camY) * zoom + halfH;
      if (
        (ax < -pad && bx < -pad) ||
        (ax > s.width + pad && bx > s.width + pad) ||
        (ay < -pad && by < -pad) ||
        (ay > s.height + pad && by > s.height + pad)
      ) {
        continue;
      }

      const allocA = allocMap.get(a.id);
      const allocB = allocMap.get(b.id);
      if (allocA && allocB) {
        const ws = allocA.weaponSet || allocB.weaponSet;
        const arr = ws === 1 ? redEdges : ws === 2 ? blueEdges : goldEdges;
        arr.push(ax, ay, bx, by);
      } else {
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
      }
    }
    ctx.stroke();

    ctx.lineWidth = Math.max(1.8, Math.min(4, zoom * 42));
    for (const [col, arr] of [
      ['#e4c580', goldEdges],
      ['#e05858', redEdges],
      ['#5aa8e8', blueEdges],
    ] as const) {
      if (arr.length === 0) continue;
      ctx.strokeStyle = col;
      ctx.beginPath();
      for (let i = 0; i < arr.length; i += 4) {
        ctx.moveTo(arr[i], arr[i + 1]);
        ctx.lineTo(arr[i + 2], arr[i + 3]);
      }
      ctx.stroke();
    }

    // 2) Passive nodes
    const hoveredSkill = hoveredSkillRef.current;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const sx = (n.x - camX) * zoom + halfW;
      const sy = (n.y - camY) * zoom + halfH;
      if (sx < -pad || sx > s.width + pad || sy < -pad || sy > s.height + pad) continue;

      const alloc = allocMap.get(n.id);
      const isMatch = matches.has(n.skill);
      const isHover = hoveredSkill === n.skill;

      let baseRadius = 38;
      if (n.kind === 'keystone') baseRadius = 115;
      else if (n.kind === 'classStart' || n.kind === 'ascStart') baseRadius = 125;
      else if (n.kind === 'notable') baseRadius = 72;
      else if (n.kind === 'jewel') baseRadius = 68;

      const r = Math.max(
        n.kind === 'normal' ? 1.8 : n.kind === 'keystone' ? 5.5 : 3.4,
        Math.min(20, baseRadius * zoom)
      );

      if (isMatch) {
        ctx.beginPath();
        ctx.arc(sx, sy, r + 5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(61, 184, 133, 0.25)';
        ctx.fill();
        ctx.strokeStyle = '#3db885';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      let fill = '#18181b';
      let stroke = 'rgba(168, 162, 158, 0.42)';
      if (n.kind === 'keystone') {
        fill = '#231b10';
        stroke = '#c8a258';
      } else if (n.kind === 'notable') {
        fill = '#1b1814';
        stroke = '#9f8249';
      } else if (n.kind === 'jewel') {
        fill = '#0f1c24';
        stroke = '#4f9dc8';
      } else if (n.kind === 'classStart' || n.kind === 'ascStart') {
        fill = '#261f12';
        stroke = '#e4c580';
      }

      if (alloc) {
        if (alloc.weaponSet === 1) {
          fill = '#c94343';
          stroke = '#fca5a5';
        } else if (alloc.weaponSet === 2) {
          fill = '#3b82c4';
          stroke = '#93c5fd';
        } else {
          fill = '#d9b15f';
          stroke = '#fff3cf';
        }
      }

      ctx.beginPath();
      if (n.kind === 'keystone' || n.kind === 'jewel') {
        ctx.moveTo(sx, sy - r * 1.2);
        ctx.lineTo(sx + r * 1.2, sy);
        ctx.lineTo(sx, sy + r * 1.2);
        ctx.lineTo(sx - r * 1.2, sy);
        ctx.closePath();
      } else {
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
      }
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = isHover ? 2.4 : alloc ? 1.8 : 1;
      ctx.strokeStyle = isHover ? '#ffffff' : stroke;
      ctx.stroke();

      if (
        (n.kind === 'keystone' && zoom >= 0.032) ||
        (n.kind === 'notable' && zoom >= 0.085) ||
        (n.kind === 'ascStart' && zoom >= 0.035) ||
        isMatch
      ) {
        ctx.font =
          n.kind === 'keystone'
            ? '600 10px Inter, sans-serif'
            : '500 9px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = alloc ? '#f7e5b7' : isMatch ? '#6ee7b7' : 'rgba(214, 211, 209, 0.85)';
        ctx.fillText(n.name, sx, sy + r + 11);
      }
    }
  };

  const drawNowRef = useRef(drawNow);
  drawNowRef.current = drawNow;

  const scheduleDraw = () => {
    if (drawRafRef.current !== null) return;
    drawRafRef.current = requestAnimationFrame(() => drawNowRef.current());
  };

  useEffect(() => {
    return () => {
      if (drawRafRef.current !== null) cancelAnimationFrame(drawRafRef.current);
    };
  }, []);

  // Center on class start node when class changes
  useEffect(() => {
    if (focusClassIndex === undefined) return;
    const startNode = tree.nodes.find((n) => n.classStartIndices?.includes(focusClassIndex));
    if (startNode) {
      camRef.current = { x: startNode.x, y: startNode.y, zoom: 0.065 };
      scheduleDraw();
    }
  }, [focusClassIndex, tree]);

  // Redraw when tree data, selection, search, or size changes
  useEffect(() => {
    scheduleDraw();
  }, [visibleNodes, edges, allocatedMap, searchMatches, size, nodeBySkill]);

  const worldToScreen = (wx: number, wy: number) => {
    const { x, y, zoom } = camRef.current;
    return {
      sx: (wx - x) * zoom + size.width * 0.5,
      sy: (wy - y) * zoom + size.height * 0.5,
    };
  };

  const screenToWorld = (sx: number, sy: number) => {
    const { x, y, zoom } = camRef.current;
    return {
      wx: (sx - size.width * 0.5) / zoom + x,
      wy: (sy - size.height * 0.5) / zoom + y,
    };
  };

  const findNearestNode = (sx: number, sy: number): CompactTreeNode | null => {
    const { wx, wy } = screenToWorld(sx, sy);
    const hitWorldRadius = 18 / camRef.current.zoom;
    const hitSq = hitWorldRadius * hitWorldRadius;
    const GRID_CELL = 240;
    const gx0 = Math.floor((wx - hitWorldRadius) / GRID_CELL);
    const gx1 = Math.floor((wx + hitWorldRadius) / GRID_CELL);
    const gy0 = Math.floor((wy - hitWorldRadius) / GRID_CELL);
    const gy1 = Math.floor((wy + hitWorldRadius) / GRID_CELL);

    let best: CompactTreeNode | null = null;
    let bestDist = hitSq;
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const bucket = spatialGrid.get(`${gx},${gy}`);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const n = bucket[i];
          const dx = n.x - wx;
          const dy = n.y - wy;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestDist) {
            bestDist = d2;
            best = n;
          }
        }
      }
    }
    return best;
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      camX: camRef.current.x,
      camY: camRef.current.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragRef.current.moved = true;
      camRef.current.x = dragRef.current.camX - dx / camRef.current.zoom;
      camRef.current.y = dragRef.current.camY - dy / camRef.current.zoom;
      scheduleDraw();
      return;
    }

    const hit = findNearestNode(sx, sy);
    if (hit) {
      const pos = worldToScreen(hit.x, hit.y);
      const tx = Math.min(size.width - 310, Math.max(12, pos.sx + 16));
      const ty = Math.min(size.height - 160, Math.max(12, pos.sy - 12));
      if (hoveredSkillRef.current === hit.skill && tooltipRef.current) {
        tooltipRef.current.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
      } else {
        hoveredSkillRef.current = hit.skill;
        setHovered({ node: hit, screenX: tx, screenY: ty });
        scheduleDraw();
      }
    } else if (hoveredSkillRef.current !== null) {
      hoveredSkillRef.current = null;
      setHovered(null);
      scheduleDraw();
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (!wasMoved && e.button === 0) {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const hit = findNearestNode(e.clientX - rect.left, e.clientY - rect.top);
      if (hit) onClickNode(hit);
    }
  };

  const sizeRef = useRef(size);
  sizeRef.current = size;
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const s = sizeRef.current;
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const cam = camRef.current;
      const beforeWx = cam.x + (sx - s.width / 2) / cam.zoom;
      const beforeWy = cam.y + (sy - s.height / 2) / cam.zoom;
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      const nextZoom = Math.max(0.016, Math.min(0.32, cam.zoom * factor));
      camRef.current.zoom = nextZoom;
      camRef.current.x = beforeWx - (sx - s.width / 2) / nextZoom;
      camRef.current.y = beforeWy - (sy - s.height / 2) / nextZoom;
      scheduleDraw();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const adjustZoom = (mult: number) => {
    camRef.current.zoom = Math.max(0.016, Math.min(0.32, camRef.current.zoom * mult));
    scheduleDraw();
  };

  const resetCamera = () => {
    camRef.current = { x: 0, y: 0, zoom: 0.032 };
    scheduleDraw();
  };

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#050507]">
      <canvas
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          dragRef.current.active = false;
          if (hoveredSkillRef.current !== null) {
            hoveredSkillRef.current = null;
            setHovered(null);
            scheduleDraw();
          }
        }}
        className="block h-full w-full cursor-grab active:cursor-grabbing"
      />

      {/* Compact Zoom Controls */}
      <div className="absolute right-3 bottom-3 flex flex-col border border-white/12 bg-[#0a0a0c]/95">
        <button
          type="button"
          onClick={() => adjustZoom(1.25)}
          className="flex h-7 w-7 items-center justify-center border-b border-white/10 text-stone-300 hover:bg-white/10 hover:text-[#e4c580]"
          title="Zoom In"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => adjustZoom(0.8)}
          className="flex h-7 w-7 items-center justify-center border-b border-white/10 text-stone-300 hover:bg-white/10 hover:text-[#e4c580]"
          title="Zoom Out"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={resetCamera}
          className="flex h-7 w-7 items-center justify-center text-stone-300 hover:bg-white/10 hover:text-[#e4c580]"
          title="Reset View"
        >
          <Crosshair className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Crisp PoE2 Passive Node Tooltip */}
      {hovered && (
        <div
          ref={tooltipRef}
          style={{
            transform: `translate3d(${hovered.screenX}px, ${hovered.screenY}px, 0)`,
          }}
          className="pointer-events-none absolute top-0 left-0 z-20 w-[296px] border border-[#c8a258]/50 bg-[#09090b]/96 px-3 py-2 text-[11px] shadow-2xl will-change-transform"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-1">
            <span className="font-display text-xs font-bold text-[#f2dfb3]">
              {hovered.node.name}
            </span>
            <span className="font-mono-num bg-white/5 px-1.5 py-0.5 text-[9px] text-[#c8a258] uppercase">
              {hovered.node.kind}
            </span>
          </div>
          {hovered.node.stats.length > 0 ? (
            <ul className="mt-1.5 space-y-0.5 text-[#93c5fd]">
              {hovered.node.stats.map((s, idx) => (
                <li key={idx}>{cleanPassiveStatText(s)}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-stone-500">Node ID: {hovered.node.id}</p>
          )}
          <div className="mt-1.5 flex items-center justify-between border-t border-white/10 pt-1 font-mono-num text-[9px] text-stone-500">
            <span>ID: {hovered.node.id}</span>
            {allocatedMap.has(hovered.node.id) && (
              <span className="text-[#e4c580]">
                ALLOCATED
                {allocatedMap.get(hovered.node.id)?.weaponSet
                  ? ` · SET ${allocatedMap.get(hovered.node.id)?.weaponSet}`
                  : ''}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
