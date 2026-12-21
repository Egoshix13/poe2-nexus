import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  cleanPassiveStatText,
  type CompactSkillTree,
  type CompactTreeNode,
  type Locale,
  type NormalizedBuildPassive,
} from '@poe2-nexus/shared';
import { Crosshair, Minus, Plus } from 'lucide-react';

interface PassiveTreeCanvasProps {
  tree: CompactSkillTree;
  allocatedMap: ReadonlyMap<string, NormalizedBuildPassive>;
  searchQuery: string;
  selectedAscendancyId?: string;
  focusClassIndex?: number;
  locale?: Locale;
  onClickNode: (node: CompactTreeNode) => void;
}

export const PassiveTreeCanvas: React.FC<PassiveTreeCanvasProps> = React.memo(
  ({
    tree,
    allocatedMap,
    searchQuery,
    selectedAscendancyId,
    focusClassIndex,
    locale = 'en',
    onClickNode,
  }) => {
    const isFr = locale === 'fr';
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const tooltipRef = useRef<HTMLDivElement>(null);

    const [size, setSize] = useState({ width: 960, height: 640 });
    const [hovered, setHovered] = useState<{
      node: CompactTreeNode;
      screenX: number;
      screenY: number;
    } | null>(null);

    const camRef = useRef({ x: 0, y: 0, zoom: 0.032 });
    const dragRef = useRef({ active: false, moved: false, startX: 0, startY: 0, camX: 0, camY: 0 });
    const hoveredSkillRef = useRef<string | null>(null);
    const bgGradRef = useRef<{ w: number; h: number; grad: CanvasGradient } | null>(null);
    const drawRafRef = useRef<number | null>(null);

    const { visibleNodes, edges, searchIndex, spatialGrid } = useMemo(() => {
      const bySkill = new Map<string, CompactTreeNode>();
      const visible: CompactTreeNode[] = [];
      for (const n of tree.nodes) {
        bySkill.set(n.skill, n);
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
          haystack:
            `${a.name}\n${a.id}\n${a.stats.map(cleanPassiveStatText).join('\n')}`.toLowerCase(),
        });

        for (const toSkill of a.out) {
          if (!visSet.has(toSkill)) continue;
          const b = bySkill.get(toSkill);
          if (!b) continue;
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

    // Keep container dimensions synced without resizing canvas outside rAF (prevents 1-frame black flash)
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

    const drawStateRef = useRef({ visibleNodes, edges, allocatedMap, searchMatches, size });
    drawStateRef.current = { visibleNodes, edges, allocatedMap, searchMatches, size };

    const drawNow = () => {
      drawRafRef.current = null;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const {
        visibleNodes: nodes,
        edges: edgeList,
        allocatedMap: allocMap,
        searchMatches: matches,
        size: s,
      } = drawStateRef.current;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.floor(s.width * dpr);
      const targetH = Math.floor(s.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        bgGradRef.current = null;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Warm Obsidian radial backdrop
      if (!bgGradRef.current || bgGradRef.current.w !== s.width || bgGradRef.current.h !== s.height) {
        const grad = ctx.createRadialGradient(
          s.width * 0.5,
          s.height * 0.5,
          40,
          s.width * 0.5,
          s.height * 0.5,
          Math.max(s.width, s.height) * 0.72
        );
        grad.addColorStop(0, '#161614');
        grad.addColorStop(1, '#0d0d0c');
        bgGradRef.current = { w: s.width, h: s.height, grad };
      }
      ctx.fillStyle = bgGradRef.current.grad;
      ctx.fillRect(0, 0, s.width, s.height);

      const { x: camX, y: camY, zoom } = camRef.current;
      const halfW = s.width * 0.5;
      const halfH = s.height * 0.5;
      const pad = 80;

      // 1) Base edges + color-batched active edges
      ctx.lineWidth = Math.max(0.85, Math.min(2.2, zoom * 24));
      ctx.strokeStyle = 'rgba(176, 168, 154, 0.28)';
      ctx.beginPath();
      const brassEdges: number[] = [];
      const set1Edges: number[] = [];
      const set2Edges: number[] = [];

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
          const arr = ws === 1 ? set1Edges : ws === 2 ? set2Edges : brassEdges;
          arr.push(ax, ay, bx, by);
        } else {
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
        }
      }
      ctx.stroke();

      ctx.lineWidth = Math.max(1.8, Math.min(4, zoom * 42));
      for (const [col, arr] of [
        ['#c99c5e', brassEdges],
        ['#d85c5c', set1Edges],
        ['#6b9bc3', set2Edges],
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
          n.kind === 'normal' ? 2.1 : n.kind === 'keystone' ? 5.8 : 3.6,
          Math.min(20, baseRadius * zoom)
        );

        if (isMatch) {
          ctx.beginPath();
          ctx.arc(sx, sy, r + 5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(78, 174, 128, 0.24)';
          ctx.fill();
          ctx.strokeStyle = '#4eae80';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        let fill = '#1d1d1a';
        let stroke = 'rgba(181, 176, 166, 0.38)';
        if (n.kind === 'keystone') {
          fill = '#251e14';
          stroke = '#c99c5e';
        } else if (n.kind === 'notable') {
          fill = '#201c16';
          stroke = '#9f7f4f';
        } else if (n.kind === 'jewel') {
          fill = '#151d24';
          stroke = '#6b9bc3';
        } else if (n.kind === 'classStart' || n.kind === 'ascStart') {
          fill = '#282115';
          stroke = '#e5c799';
        }

        if (alloc) {
          if (alloc.weaponSet === 1) {
            fill = '#d85c5c';
            stroke = '#f5b8b8';
          } else if (alloc.weaponSet === 2) {
            fill = '#5a8cb8';
            stroke = '#b6d5f0';
          } else {
            fill = '#c99c5e';
            stroke = '#f3e1bf';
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
            n.kind === 'keystone' ? '600 10px Inter, sans-serif' : '500 9px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = alloc
            ? '#eed49f'
            : isMatch
              ? '#7fd1a8'
              : 'rgba(236, 233, 226, 0.82)';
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
      const onWindowMouseMove = (e: MouseEvent) => {
        if (!dragRef.current.active) return;
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragRef.current.moved = true;
        camRef.current.x = dragRef.current.camX - dx / camRef.current.zoom;
        camRef.current.y = dragRef.current.camY - dy / camRef.current.zoom;
        if (hoveredSkillRef.current !== null) {
          hoveredSkillRef.current = null;
          setHovered(null);
        }
        scheduleDraw();
      };
      const onWindowMouseUp = () => {
        if (dragRef.current.active) {
          dragRef.current.active = false;
        }
      };
      window.addEventListener('mousemove', onWindowMouseMove);
      window.addEventListener('mouseup', onWindowMouseUp);
      return () => {
        window.removeEventListener('mousemove', onWindowMouseMove);
        window.removeEventListener('mouseup', onWindowMouseUp);
        if (drawRafRef.current !== null) {
          cancelAnimationFrame(drawRafRef.current);
          drawRafRef.current = null;
        }
      };
    }, []);

    useEffect(() => {
      if (focusClassIndex === undefined) return;
      const startNode = tree.nodes.find((n) => n.classStartIndices?.includes(focusClassIndex));
      if (startNode) {
        camRef.current = { x: startNode.x, y: startNode.y, zoom: 0.065 };
        scheduleDraw();
      }
    }, [focusClassIndex, tree]);

    useEffect(() => {
      scheduleDraw();
    }, [visibleNodes, edges, allocatedMap, searchMatches, size]);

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

    const clearHover = () => {
      if (hoveredSkillRef.current !== null) {
        hoveredSkillRef.current = null;
        setHovered(null);
      }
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
        clearHover();
        scheduleDraw();
        return;
      }

      const hit = findNearestNode(sx, sy);
      if (hit) {
        const pos = worldToScreen(hit.x, hit.y);
        const maxTx = Math.max(12, size.width - 310);
        const maxTy = Math.max(12, size.height - 160);
        const tx = Math.min(maxTx, Math.max(12, pos.sx + 16));
        const ty = Math.min(maxTy, Math.max(12, pos.sy - 12));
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
      if (!dragRef.current.active) return;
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
        if (hoveredSkillRef.current !== null) {
          hoveredSkillRef.current = null;
          setHovered(null);
        }
        scheduleDraw();
      };
      el.addEventListener('wheel', onWheel, { passive: false });
      return () => el.removeEventListener('wheel', onWheel);
    }, []);

    const adjustZoom = (mult: number) => {
      camRef.current.zoom = Math.max(0.016, Math.min(0.32, camRef.current.zoom * mult));
      clearHover();
      scheduleDraw();
    };

    const resetCamera = () => {
      const spanX = Math.max(1000, tree.bounds.maxX - tree.bounds.minX);
      const spanY = Math.max(1000, tree.bounds.maxY - tree.bounds.minY);
      const cx = (tree.bounds.minX + tree.bounds.maxX) * 0.5;
      const cy = (tree.bounds.minY + tree.bounds.maxY) * 0.5;
      const fitZoom = Math.max(
        0.016,
        Math.min(0.08, Math.min((size.width - 80) / spanX, (size.height - 80) / spanY))
      );
      camRef.current = { x: cx, y: cy, zoom: fitZoom };
      clearHover();
      scheduleDraw();
    };

    return (
      <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#111110]">
        <canvas
          ref={canvasRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            if (hoveredSkillRef.current !== null) {
              hoveredSkillRef.current = null;
              setHovered(null);
              scheduleDraw();
            }
          }}
          className="block h-full w-full cursor-grab active:cursor-grabbing"
        />

        {/* Compact Zoom Controls */}
        <div className="nx-glass absolute right-3 bottom-3 flex flex-col overflow-hidden p-1">
          <button
            type="button"
            onClick={() => adjustZoom(1.25)}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#b5b0a6] hover:bg-[rgba(245,240,230,0.07)] hover:text-[#ece9e2]"
            title={isFr ? 'Zoom avant' : 'Zoom In'}
            aria-label={isFr ? 'Zoom avant' : 'Zoom In'}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => adjustZoom(0.8)}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#b5b0a6] hover:bg-[rgba(245,240,230,0.07)] hover:text-[#ece9e2]"
            title={isFr ? 'Zoom arrière' : 'Zoom Out'}
            aria-label={isFr ? 'Zoom arrière' : 'Zoom Out'}
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={resetCamera}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#b5b0a6] hover:bg-[rgba(245,240,230,0.07)] hover:text-[#ece9e2]"
            title={isFr ? 'Réinitialiser la vue' : 'Reset View'}
            aria-label={isFr ? 'Réinitialiser la vue' : 'Reset View'}
          >
            <Crosshair className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Passive Node Tooltip */}
        {hovered && (
          <div
            ref={tooltipRef}
            style={{
              transform: `translate3d(${hovered.screenX}px, ${hovered.screenY}px, 0)`,
            }}
            className="pointer-events-none absolute top-0 left-0 z-20 w-[296px] rounded-lg border border-[#c99c5e]/45 bg-[#181816]/96 px-3.5 py-2.5 text-[11.5px] shadow-[0_16px_40px_rgba(0,0,0,0.65)] will-change-transform"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[rgba(245,240,230,0.08)] pb-1.5">
              <span className="font-display text-[12.5px] font-semibold text-[#eed49f]">
                {hovered.node.name}
              </span>
              <span className="rounded bg-[#c99c5e]/15 px-1.5 py-0.5 font-mono-num text-[9.5px] text-[#e5c799] capitalize">
                {hovered.node.kind}
              </span>
            </div>
            {hovered.node.stats.length > 0 ? (
              <ul className="mt-1.5 space-y-0.5 text-[#9bc4e6]">
                {hovered.node.stats.map((s, idx) => (
                  <li key={idx}>{cleanPassiveStatText(s)}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[#747068]">
                {isFr ? 'ID nœud' : 'Node ID'}: {hovered.node.id}
              </p>
            )}
            <div className="mt-2 flex items-center justify-between border-t border-[rgba(245,240,230,0.08)] pt-1.5 font-mono-num text-[9.5px] text-[#747068]">
              <span>ID: {hovered.node.id}</span>
              {allocatedMap.has(hovered.node.id) && (
                <span className="font-medium text-[#eed49f]">
                  {isFr ? 'Alloué' : 'Allocated'}
                  {allocatedMap.get(hovered.node.id)?.weaponSet
                    ? ` · Set ${allocatedMap.get(hovered.node.id)?.weaponSet}`
                    : ''}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }
);
