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

export const PassiveTreeCanvas: React.FC<PassiveTreeCanvasProps> = ({
  tree,
  allocatedMap,
  searchQuery,
  selectedAscendancyId,
  focusClassIndex,
  onClickNode,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [size, setSize] = useState({ width: 960, height: 640 });
  const [hovered, setHovered] = useState<{
    node: CompactTreeNode;
    screenX: number;
    screenY: number;
  } | null>(null);

  // Camera in tree world space (center = 0,0)
  const camRef = useRef({ x: 0, y: 0, zoom: 0.032 });
  const dragRef = useRef({ active: false, moved: false, startX: 0, startY: 0, camX: 0, camY: 0 });
  const [renderTick, setRenderTick] = useState(0);

  // Index nodes by skill for O(1) edge lookup
  const { nodeBySkill, visibleNodes, edges, searchMatches } = useMemo(() => {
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
    for (const a of visible) {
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

    const q = searchQuery.trim().toLowerCase();
    const matches = new Set<string>();
    if (q.length >= 2) {
      for (const n of visible) {
        if (
          n.name.toLowerCase().includes(q) ||
          n.id.toLowerCase().includes(q) ||
          n.stats.some((s) => cleanPassiveStatText(s).toLowerCase().includes(q))
        ) {
          matches.add(n.skill);
        }
      }
    }

    return { nodeBySkill: bySkill, visibleNodes: visible, edges: edgeList, searchMatches: matches };
  }, [tree, selectedAscendancyId, searchQuery]);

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

  // Center on class start node when class changes
  useEffect(() => {
    if (focusClassIndex === undefined) return;
    const startNode = tree.nodes.find((n) => n.classStartIndices?.includes(focusClassIndex));
    if (startNode) {
      camRef.current = { x: startNode.x, y: startNode.y, zoom: 0.065 };
      setRenderTick((t) => t + 1);
    }
  }, [focusClassIndex, tree]);

  // World <-> Screen projection
  const worldToScreen = (wx: number, wy: number) => {
    const { x, y, zoom } = camRef.current;
    return {
      sx: (wx - x) * zoom + size.width / 2,
      sy: (wy - y) * zoom + size.height / 2,
    };
  };

  const screenToWorld = (sx: number, sy: number) => {
    const { x, y, zoom } = camRef.current;
    return {
      wx: (sx - size.width / 2) / zoom + x,
      wy: (sy - size.height / 2) / zoom + y,
    };
  };

  // Draw 60 fps canvas frame
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Obsidian radial backdrop
    const bgGrad = ctx.createRadialGradient(
      size.width / 2,
      size.height / 2,
      40,
      size.width / 2,
      size.height / 2,
      Math.max(size.width, size.height) * 0.72
    );
    bgGrad.addColorStop(0, '#100f0d');
    bgGrad.addColorStop(1, '#050507');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size.width, size.height);

    const { x: camX, y: camY, zoom } = camRef.current;
    const halfW = size.width / 2;
    const halfH = size.height / 2;
    const pad = 80;

    // 1) Base edges
    ctx.lineWidth = Math.max(0.75, Math.min(2.2, zoom * 24));
    ctx.strokeStyle = 'rgba(130, 122, 108, 0.22)';
    ctx.beginPath();
    const activeEdges: Array<[number, number, number, number, string]> = [];

    for (const [a, b] of edges) {
      const ax = (a.x - camX) * zoom + halfW;
      const ay = (a.y - camY) * zoom + halfH;
      const bx = (b.x - camX) * zoom + halfW;
      const by = (b.y - camY) * zoom + halfH;
      if (
        (ax < -pad && bx < -pad) ||
        (ax > size.width + pad && bx > size.width + pad) ||
        (ay < -pad && by < -pad) ||
        (ay > size.height + pad && by > size.height + pad)
      ) {
        continue;
      }

      const allocA = allocatedMap.get(a.id);
      const allocB = allocatedMap.get(b.id);
      if (allocA && allocB) {
        const ws = allocA.weaponSet || allocB.weaponSet;
        const col =
          ws === 1 ? '#e05858' : ws === 2 ? '#5aa8e8' : '#e4c580';
        activeEdges.push([ax, ay, bx, by, col]);
      } else {
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
      }
    }
    ctx.stroke();

    // 2) Active allocated golden / weapon-set edges
    if (activeEdges.length > 0) {
      ctx.lineWidth = Math.max(1.8, Math.min(4, zoom * 42));
      for (const [ax, ay, bx, by, col] of activeEdges) {
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
    }

    // 3) Passive nodes
    const hoveredSkill = hovered?.node.skill;
    for (const n of visibleNodes) {
      const sx = (n.x - camX) * zoom + halfW;
      const sy = (n.y - camY) * zoom + halfH;
      if (sx < -pad || sx > size.width + pad || sy < -pad || sy > size.height + pad) continue;

      const alloc = allocatedMap.get(n.id);
      const isMatch = searchMatches.has(n.skill);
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

      // Search pulse ring
      if (isMatch) {
        ctx.beginPath();
        ctx.arc(sx, sy, r + 5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(61, 184, 133, 0.25)';
        ctx.fill();
        ctx.strokeStyle = '#3db885';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Node fill & border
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
        // Diamond seal for Keystones & Jewel Sockets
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

      // Label keystones & hovered/zoomed notables
      if (
        (n.kind === 'keystone' && zoom >= 0.032) ||
        (n.kind === 'notable' && zoom >= 0.085) ||
        (n.kind === 'ascStart' && zoom >= 0.035) ||
        isMatch
      ) {
        ctx.font =
          n.kind === 'keystone'
            ? '600 10px Cinzel, serif'
            : '500 9px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = alloc ? '#f7e5b7' : isMatch ? '#6ee7b7' : 'rgba(214, 211, 209, 0.85)';
        ctx.fillText(n.name, sx, sy + r + 11);
      }
    }
  }, [visibleNodes, edges, allocatedMap, searchMatches, hovered, size, renderTick, nodeBySkill]);

  const findNearestNode = (sx: number, sy: number): CompactTreeNode | null => {
    const { wx, wy } = screenToWorld(sx, sy);
    const hitWorldRadius = 18 / camRef.current.zoom;
    const hitSq = hitWorldRadius * hitWorldRadius;
    let best: CompactTreeNode | null = null;
    let bestDist = hitSq;
    for (const n of visibleNodes) {
      const dx = n.x - wx;
      const dy = n.y - wy;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDist) {
        bestDist = d2;
        best = n;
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
      setRenderTick((t) => t + 1);
      return;
    }

    const hit = findNearestNode(sx, sy);
    if (hit) {
      const pos = worldToScreen(hit.x, hit.y);
      setHovered({ node: hit, screenX: pos.sx, screenY: pos.sy });
    } else if (hovered) {
      setHovered(null);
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
      setRenderTick((t) => t + 1);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const adjustZoom = (mult: number) => {
    camRef.current.zoom = Math.max(0.016, Math.min(0.32, camRef.current.zoom * mult));
    setRenderTick((t) => t + 1);
  };

  const resetCamera = () => {
    camRef.current = { x: 0, y: 0, zoom: 0.032 };
    setRenderTick((t) => t + 1);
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
          setHovered(null);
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
          style={{
            left: Math.min(size.width - 310, Math.max(12, hovered.screenX + 16)),
            top: Math.min(size.height - 160, Math.max(12, hovered.screenY - 12)),
          }}
          className="pointer-events-none absolute z-20 w-[296px] border border-[#c8a258]/50 bg-[#09090b]/96 px-3 py-2 text-[11px] shadow-2xl"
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
};
