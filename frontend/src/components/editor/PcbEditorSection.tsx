import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Circle,
  FlipHorizontal,
  FlipVertical,
  Grid,
  Hand,
  Maximize,
  Minus,
  MousePointer,
  PenTool,
  Plus,
  Redo2,
  RotateCw,
  Ruler,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import type { PCBGeometry, Point2D } from '../../types/pcb';

type EditorTool = 'select' | 'pan' | 'measure' | 'add_trace' | 'add_pad' | 'add_hole' | 'add_outline';
type SelectedFeature =
  | { kind: 'trace'; id: string }
  | { kind: 'pad'; id: string }
  | { kind: 'hole'; id: string }
  | { kind: 'outline'; id: string }
  | null;

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export const PcbEditorSection: React.FC = () => {
  const {
    currentProject,
    pushGeometryEdit,
    undoGeometry,
    redoGeometry,
    undoStack,
    redoStack,
    setActiveSection,
    notify,
  } = useStudioStore();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [tool, setTool] = useState<EditorTool>('select');
  const [zoom, setZoom] = useState(8); // pixels per mm
  const [pan, setPan] = useState({ x: 80, y: 80 }); // screen offset of (0,0) mm from bottom-left
  const [viewRotationDeg, setViewRotationDeg] = useState(0);
  const [showGrid, setShowGrid] = useState(true);
  const [showCopper, setShowCopper] = useState(true);
  const [showOutline, setShowOutline] = useState(true);
  const [cursorMm, setCursorMm] = useState<Point2D>({ x: 0, y: 0 });
  const [selected, setSelected] = useState<SelectedFeature>(null);

  // Interactive drawing / measuring state
  const [isDraggingPan, setIsDraggingPan] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const [measurePts, setMeasurePts] = useState<Point2D[]>([]);
  const [draftTracePts, setDraftTracePts] = useState<Point2D[]>([]);
  const [outlineDraftStart, setOutlineDraftStart] = useState<Point2D | null>(null);

  // Resize modal state
  const [resizeOpen, setResizeOpen] = useState(false);
  const [resizeW, setResizeW] = useState('');
  const [resizeH, setResizeH] = useState('');
  const [lockAspect, setLockAspect] = useState(true);

  const geom = currentProject?.geometry;

  const fitToScreen = useCallback(() => {
    if (!geom || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const w = Math.max(geom.width, 20);
    const h = Math.max(geom.height, 20);
    const padPx = 64;
    const scale = Math.min((rect.width - padPx * 2) / w, (rect.height - padPx * 2) / h);
    const clampedZoom = Math.max(1.5, Math.min(40, scale));
    const centerX = (geom.min_x + geom.max_x) / 2;
    const centerY = (geom.min_y + geom.max_y) / 2;
    setZoom(clampedZoom);
    setPan({
      x: rect.width / 2 - centerX * clampedZoom,
      y: rect.height / 2 + centerY * clampedZoom,
    });
  }, [geom]);

  useEffect(() => {
    fitToScreen();
  }, [currentProject?.id]);

  // Coordinate conversions between Screen px and PCB mm (Y up)
  const mmToScreen = useCallback(
    (mx: number, my: number): Point2D => {
      if (!canvasRef.current) return { x: 0, y: 0 };
      const cx = canvasRef.current.clientWidth / 2;
      const cy = canvasRef.current.clientHeight / 2;
      let sx = pan.x + mx * zoom;
      let sy = pan.y - my * zoom;
      if (viewRotationDeg !== 0) {
        const rad = (viewRotationDeg * Math.PI) / 180;
        const dx = sx - cx;
        const dy = sy - cy;
        sx = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
        sy = cy + dx * Math.sin(rad) + dy * Math.cos(rad);
      }
      return { x: sx, y: sy };
    },
    [pan, zoom, viewRotationDeg]
  );

  const screenToMm = useCallback(
    (sx: number, sy: number): Point2D => {
      if (!canvasRef.current) return { x: 0, y: 0 };
      const cx = canvasRef.current.clientWidth / 2;
      const cy = canvasRef.current.clientHeight / 2;
      let rx = sx;
      let ry = sy;
      if (viewRotationDeg !== 0) {
        const rad = (-viewRotationDeg * Math.PI) / 180;
        const dx = sx - cx;
        const dy = sy - cy;
        rx = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
        ry = cy + dx * Math.sin(rad) + dy * Math.cos(rad);
      }
      return {
        x: Number(((rx - pan.x) / zoom).toFixed(3)),
        y: Number(((pan.y - ry) / zoom).toFixed(3)),
      };
    },
    [pan, zoom, viewRotationDeg]
  );

  // Keyboard shortcuts for editor
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redoGeometry();
        else undoGeometry();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redoGeometry();
      } else if (e.key === 'f' && document.activeElement?.tagName !== 'INPUT') {
        fitToScreen();
      } else if (e.key === 'g' && document.activeElement?.tagName !== 'INPUT') {
        setShowGrid((s) => !s);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected && document.activeElement?.tagName !== 'INPUT') {
        handleDeleteSelected();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Render 2D Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || !geom) return;

    const dpr = window.devicePixelRatio || 1;
    const w = container.clientWidth;
    const h = container.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, w, h);

    // Apply view rotation around canvas center
    ctx.save();
    if (viewRotationDeg !== 0) {
      ctx.translate(w / 2, h / 2);
      ctx.rotate((viewRotationDeg * Math.PI) / 180);
      ctx.translate(-w / 2, -h / 2);
    }

    const toX = (mx: number) => pan.x + mx * zoom;
    const toY = (my: number) => pan.y - my * zoom;

    // Grid (5 mm minor, 25 mm major)
    if (showGrid) {
      const stepMm = zoom < 3 ? 20 : zoom < 7 ? 10 : 5;
      const startX = Math.floor(-pan.x / (zoom * stepMm)) * stepMm - stepMm * 5;
      const endX = Math.ceil((w - pan.x) / (zoom * stepMm)) * stepMm + stepMm * 5;
      const startY = Math.floor((pan.y - h) / (zoom * stepMm)) * stepMm - stepMm * 5;
      const endY = Math.ceil(pan.y / (zoom * stepMm)) * stepMm + stepMm * 5;

      ctx.lineWidth = 1;
      for (let gx = startX; gx <= endX; gx += stepMm) {
        ctx.strokeStyle = gx % 25 === 0 ? '#CBD5E1' : '#E2E8F0';
        ctx.beginPath();
        ctx.moveTo(toX(gx), 0);
        ctx.lineTo(toX(gx), h);
        ctx.stroke();
      }
      for (let gy = startY; gy <= endY; gy += stepMm) {
        ctx.strokeStyle = gy % 25 === 0 ? '#CBD5E1' : '#E2E8F0';
        ctx.beginPath();
        ctx.moveTo(0, toY(gy));
        ctx.lineTo(w, toY(gy));
        ctx.stroke();
      }
    }

    // Origin Crosshair (0, 0)
    const ox = toX(0);
    const oy = toY(0);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(ox - 12, oy);
    ctx.lineTo(ox + 12, oy);
    ctx.moveTo(ox, oy - 12);
    ctx.lineTo(ox, oy + 12);
    ctx.stroke();

    const layerMap = new Map(geom.layers.map((l) => [l.id, l]));

    // Draw Copper Regions
    if (showCopper) {
      for (const reg of geom.regions) {
        const layer = layerMap.get(reg.layer_id);
        if (layer && !layer.visible) continue;
        if (reg.points.length < 3) continue;
        ctx.fillStyle = `${layer?.color || '#059669'}55`;
        ctx.strokeStyle = layer?.color || '#059669';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(toX(reg.points[0].x), toY(reg.points[0].y));
        for (let i = 1; i < reg.points.length; i++) {
          ctx.lineTo(toX(reg.points[i].x), toY(reg.points[i].y));
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Draw Traces
      for (const tr of geom.traces) {
        const layer = layerMap.get(tr.layer_id);
        if (layer && !layer.visible) continue;
        if (tr.points.length < 2) continue;
        const isSel = selected?.kind === 'trace' && selected.id === tr.id;
        ctx.strokeStyle = isSel ? '#F59E0B' : layer?.color || '#059669';
        ctx.lineWidth = Math.max(1.5, tr.width * zoom);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(toX(tr.points[0].x), toY(tr.points[0].y));
        for (let i = 1; i < tr.points.length; i++) {
          ctx.lineTo(toX(tr.points[i].x), toY(tr.points[i].y));
        }
        ctx.stroke();
      }

      // Draw Pads
      for (const pad of geom.pads) {
        const layer = layerMap.get(pad.layer_id);
        if (layer && !layer.visible) continue;
        const isSel = selected?.kind === 'pad' && selected.id === pad.id;
        ctx.fillStyle = isSel ? '#F59E0B' : layer?.color || '#059669';
        const px = toX(pad.x);
        const py = toY(pad.y);
        const pw = Math.max(3, pad.width * zoom);
        const ph = Math.max(3, pad.height * zoom);
        if (pad.shape === 'rect') {
          ctx.fillRect(px - pw / 2, py - ph / 2, pw, ph);
        } else {
          ctx.beginPath();
          ctx.ellipse(px, py, pw / 2, ph / 2, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Draw Board Outlines
    if (showOutline) {
      for (const out of geom.outlines) {
        const layer = layerMap.get(out.layer_id);
        if (layer && !layer.visible) continue;
        if (out.points.length < 2) continue;
        const isSel = selected?.kind === 'outline' && selected.id === out.id;
        ctx.strokeStyle = isSel ? '#F59E0B' : layer?.color || '#D97706';
        ctx.lineWidth = isSel ? 3 : 2;
        ctx.beginPath();
        ctx.moveTo(toX(out.points[0].x), toY(out.points[0].y));
        for (let i = 1; i < out.points.length; i++) {
          ctx.lineTo(toX(out.points[i].x), toY(out.points[i].y));
        }
        if (out.closed) ctx.closePath();
        ctx.stroke();
      }
    }

    // Draw Drill Holes
    for (const hole of geom.holes) {
      const layer = layerMap.get(hole.layer_id);
      if (layer && !layer.visible) continue;
      const isSel = selected?.kind === 'hole' && selected.id === hole.id;
      const hx = toX(hole.x);
      const hy = toY(hole.y);
      const r = Math.max(2, (hole.diameter / 2) * zoom);
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = isSel ? '#F59E0B' : layer?.color || '#DC2626';
      ctx.lineWidth = isSel ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(hx, hy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Draft trace preview
    if (draftTracePts.length > 0) {
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(toX(draftTracePts[0].x), toY(draftTracePts[0].y));
      for (let i = 1; i < draftTracePts.length; i++) {
        ctx.lineTo(toX(draftTracePts[i].x), toY(draftTracePts[i].y));
      }
      ctx.lineTo(toX(cursorMm.x), toY(cursorMm.y));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Draft outline rect preview
    if (outlineDraftStart) {
      const x1 = toX(outlineDraftStart.x);
      const y1 = toY(outlineDraftStart.y);
      const x2 = toX(cursorMm.x);
      const y2 = toY(cursorMm.y);
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      ctx.setLineDash([]);
    }

    // Measurement line
    if (measurePts.length >= 1) {
      const p1 = measurePts[0];
      const p2 = measurePts[1] || cursorMm;
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(toX(p1.x), toY(p1.y));
      ctx.lineTo(toX(p2.x), toY(p2.y));
      ctx.stroke();
      ctx.setLineDash([]);
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const midX = (toX(p1.x) + toX(p2.x)) / 2;
      const midY = (toY(p1.y) + toY(p2.y)) / 2;
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(midX - 38, midY - 22, 76, 18);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${dist.toFixed(2)} mm`, midX, midY - 9);
    }

    ctx.restore();
  }, [geom, zoom, pan, viewRotationDeg, showGrid, showCopper, showOutline, selected, draftTracePts, outlineDraftStart, measurePts, cursorMm]);

  if (!currentProject || !geom) {
    return (
      <div className="max-w-3xl mx-auto rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <PenTool className="mx-auto h-10 w-10 text-slate-300" />
        <h2 className="mt-3 text-base font-bold text-slate-900">PCB Editor Workspace Empty</h2>
        <p className="mt-1 text-xs text-slate-500">Upload or load a sample PCB to inspect and edit geometry.</p>
        <button
          onClick={() => setActiveSection('upload')}
          className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          Upload PCB Files
        </button>
      </div>
    );
  }

  const getDefaultLayerId = (preferRole: string) => {
    const found = geom.layers.find((l) => l.role === preferRole) || geom.layers[0];
    if (found) return found.id;
    return 'manual-layer';
  };

  const ensureManualLayer = (g: PCBGeometry, id: string, role: any, name: string, color: string): PCBGeometry => {
    if (g.layers.some((l) => l.id === id)) return g;
    return {
      ...g,
      layers: [
        ...g.layers,
        {
          id,
          name,
          file_name: name,
          role,
          source_format: 'unknown',
          visible: true,
          color,
          confidence: 1,
          trace_count: 0,
          pad_count: 0,
          hole_count: 0,
          region_count: 0,
          outline_count: 0,
        },
      ],
    };
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const mm = screenToMm(sx, sy);

    if (tool === 'pan' || e.button === 1 || e.altKey) {
      setIsDraggingPan(true);
      dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
      return;
    }

    if (tool === 'measure') {
      if (measurePts.length === 0 || measurePts.length === 2) {
        setMeasurePts([mm]);
      } else {
        setMeasurePts([measurePts[0], mm]);
      }
      return;
    }

    if (tool === 'add_pad') {
      const lid = getDefaultLayerId('top_copper');
      let next = ensureManualLayer(geom, lid, 'top_copper', 'Manual Copper', '#059669');
      next = {
        ...next,
        pads: [
          ...next.pads,
          { id: crypto.randomUUID(), layer_id: lid, x: mm.x, y: mm.y, shape: 'circle', width: 1.8, height: 1.8 },
        ],
      };
      pushGeometryEdit(next);
      return;
    }

    if (tool === 'add_hole') {
      const lid = getDefaultLayerId('drill');
      let next = ensureManualLayer(geom, lid, 'drill', 'Manual Drill', '#DC2626');
      next = {
        ...next,
        holes: [
          ...next.holes,
          { id: crypto.randomUUID(), layer_id: lid, x: mm.x, y: mm.y, diameter: 0.9, plated: true },
        ],
      };
      pushGeometryEdit(next);
      return;
    }

    if (tool === 'add_trace') {
      setDraftTracePts((prev) => [...prev, mm]);
      return;
    }

    if (tool === 'add_outline') {
      if (!outlineDraftStart) {
        setOutlineDraftStart(mm);
      } else {
        const lid = getDefaultLayerId('board_outline');
        let next = ensureManualLayer(geom, lid, 'board_outline', 'Manual Board Outline', '#D97706');
        const pts: Point2D[] = [
          { x: outlineDraftStart.x, y: outlineDraftStart.y },
          { x: mm.x, y: outlineDraftStart.y },
          { x: mm.x, y: mm.y },
          { x: outlineDraftStart.x, y: mm.y },
          { x: outlineDraftStart.x, y: outlineDraftStart.y },
        ];
        next = {
          ...next,
          outlines: [...next.outlines, { id: crypto.randomUUID(), layer_id: lid, points: pts, closed: true }],
        };
        setOutlineDraftStart(null);
        pushGeometryEdit(next);
      }
      return;
    }

    // Select hit-testing (holes -> pads -> traces -> outlines)
    const tolMm = Math.max(0.6, 8 / zoom);
    for (const h of geom.holes) {
      if (Math.hypot(h.x - mm.x, h.y - mm.y) <= Math.max(h.diameter / 2, tolMm)) {
        setSelected({ kind: 'hole', id: h.id });
        return;
      }
    }
    for (const p of geom.pads) {
      if (Math.hypot(p.x - mm.x, p.y - mm.y) <= Math.max(p.width / 2, tolMm)) {
        setSelected({ kind: 'pad', id: p.id });
        return;
      }
    }
    for (const tr of geom.traces) {
      for (let i = 0; i < tr.points.length - 1; i++) {
        const d = distToSegment(mm.x, mm.y, tr.points[i].x, tr.points[i].y, tr.points[i + 1].x, tr.points[i + 1].y);
        if (d <= Math.max(tr.width / 2, tolMm)) {
          setSelected({ kind: 'trace', id: tr.id });
          return;
        }
      }
    }
    for (const o of geom.outlines) {
      for (let i = 0; i < o.points.length - 1; i++) {
        const d = distToSegment(mm.x, mm.y, o.points[i].x, o.points[i].y, o.points[i + 1].x, o.points[i + 1].y);
        if (d <= tolMm) {
          setSelected({ kind: 'outline', id: o.id });
          return;
        }
      }
    }
    setSelected(null);
  };

  const handleCanvasDoubleClick = () => {
    if (tool === 'add_trace' && draftTracePts.length >= 2) {
      const lid = getDefaultLayerId('top_copper');
      let next = ensureManualLayer(geom, lid, 'top_copper', 'Manual Copper', '#059669');
      next = {
        ...next,
        traces: [
          ...next.traces,
          { id: crypto.randomUUID(), layer_id: lid, points: draftTracePts, width: 0.4 },
        ],
      };
      setDraftTracePts([]);
      pushGeometryEdit(next);
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isDraggingPan) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      setPan({ x: dragStartRef.current.panX + dx, y: dragStartRef.current.panY + dy });
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    setCursorMm(screenToMm(e.clientX - rect.left, e.clientY - rect.top));
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const before = screenToMm(sx, sy);
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    const nextZoom = Math.max(1.2, Math.min(60, zoom * factor));
    setZoom(nextZoom);
    setPan({
      x: sx - before.x * nextZoom,
      y: sy + before.y * nextZoom,
    });
  };

  const handleDeleteSelected = () => {
    if (!selected) return;
    const next: PCBGeometry = {
      ...geom,
      traces: selected.kind === 'trace' ? geom.traces.filter((t) => t.id !== selected.id) : geom.traces,
      pads: selected.kind === 'pad' ? geom.pads.filter((p) => p.id !== selected.id) : geom.pads,
      holes: selected.kind === 'hole' ? geom.holes.filter((h) => h.id !== selected.id) : geom.holes,
      outlines: selected.kind === 'outline' ? geom.outlines.filter((o) => o.id !== selected.id) : geom.outlines,
    };
    setSelected(null);
    pushGeometryEdit(next);
  };

  // Geometry transforms (Mirror, Rotate 90, Move Origin, Resize)
  const transformGeometry = (fn: (x: number, y: number) => Point2D) => {
    const next: PCBGeometry = {
      ...geom,
      traces: geom.traces.map((t) => ({ ...t, points: t.points.map((p) => fn(p.x, p.y)) })),
      pads: geom.pads.map((p) => {
        const np = fn(p.x, p.y);
        return { ...p, x: np.x, y: np.y };
      }),
      holes: geom.holes.map((h) => {
        const nh = fn(h.x, h.y);
        return { ...h, x: nh.x, y: nh.y };
      }),
      regions: geom.regions.map((r) => ({ ...r, points: r.points.map((p) => fn(p.x, p.y)) })),
      outlines: geom.outlines.map((o) => ({ ...o, points: o.points.map((p) => fn(p.x, p.y)) })),
    };
    pushGeometryEdit(next);
  };

  const mirrorX = () => {
    const cx = geom.min_x + geom.max_x;
    transformGeometry((x, y) => ({ x: Number((cx - x).toFixed(4)), y }));
    notify('info', 'Mirrored PCB Horizontally');
  };

  const mirrorY = () => {
    const cy = geom.min_y + geom.max_y;
    transformGeometry((x, y) => ({ x, y: Number((cy - y).toFixed(4)) }));
    notify('info', 'Mirrored PCB Vertically');
  };

  const rotate90 = () => {
    const cx = (geom.min_x + geom.max_x) / 2;
    const cy = (geom.min_y + geom.max_y) / 2;
    transformGeometry((x, y) => ({
      x: Number((cx + (y - cy)).toFixed(4)),
      y: Number((cy - (x - cx)).toFixed(4)),
    }));
    notify('info', 'Rotated PCB Geometry 90° CW');
  };

  const moveOriginZero = () => {
    const dx = -geom.min_x;
    const dy = -geom.min_y;
    transformGeometry((x, y) => ({
      x: Number((x + dx).toFixed(4)),
      y: Number((y + dy).toFixed(4)),
    }));
    notify('success', 'Origin Reset', 'Bottom-left PCB corner moved to (0, 0) mm.');
  };

  const applyResize = () => {
    const tw = parseFloat(resizeW);
    const th = parseFloat(resizeH);
    if (!tw || !th || tw <= 0 || th <= 0 || geom.width <= 0 || geom.height <= 0) return;
    const sx = tw / geom.width;
    const sy = th / geom.height;
    const next: PCBGeometry = {
      ...geom,
      traces: geom.traces.map((t) => ({
        ...t,
        width: Number((t.width * ((sx + sy) / 2)).toFixed(3)),
        points: t.points.map((p) => ({
          x: Number(((p.x - geom.min_x) * sx + geom.min_x).toFixed(4)),
          y: Number(((p.y - geom.min_y) * sy + geom.min_y).toFixed(4)),
        })),
      })),
      pads: geom.pads.map((p) => ({
        ...p,
        x: Number(((p.x - geom.min_x) * sx + geom.min_x).toFixed(4)),
        y: Number(((p.y - geom.min_y) * sy + geom.min_y).toFixed(4)),
        width: Number((p.width * sx).toFixed(3)),
        height: Number((p.height * sy).toFixed(3)),
      })),
      holes: geom.holes.map((h) => ({
        ...h,
        x: Number(((h.x - geom.min_x) * sx + geom.min_x).toFixed(4)),
        y: Number(((h.y - geom.min_y) * sy + geom.min_y).toFixed(4)),
      })),
      regions: geom.regions.map((r) => ({
        ...r,
        points: r.points.map((p) => ({
          x: Number(((p.x - geom.min_x) * sx + geom.min_x).toFixed(4)),
          y: Number(((p.y - geom.min_y) * sy + geom.min_y).toFixed(4)),
        })),
      })),
      outlines: geom.outlines.map((o) => ({
        ...o,
        points: o.points.map((p) => ({
          x: Number(((p.x - geom.min_x) * sx + geom.min_x).toFixed(4)),
          y: Number(((p.y - geom.min_y) * sy + geom.min_y).toFixed(4)),
        })),
      })),
    };
    setResizeOpen(false);
    pushGeometryEdit(next);
    notify('success', 'PCB Resized', `New dimensions: ${tw.toFixed(1)} × ${th.toFixed(1)} mm`);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-7.5rem)] gap-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1">
          {[
            { id: 'select', label: 'Select', icon: MousePointer },
            { id: 'pan', label: 'Pan', icon: Hand },
            { id: 'measure', label: 'Measure', icon: Ruler },
            { id: 'add_trace', label: '+Trace', icon: PenTool },
            { id: 'add_pad', label: '+Pad', icon: Circle },
            { id: 'add_hole', label: '+Hole', icon: Circle },
            { id: 'add_outline', label: '+Outline', icon: Square },
          ].map((btn) => {
            const Icon = btn.icon;
            const active = tool === btn.id;
            return (
              <button
                key={btn.id}
                onClick={() => {
                  setTool(btn.id as EditorTool);
                  setDraftTracePts([]);
                  setOutlineDraftStart(null);
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  active ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{btn.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => undoGeometry()}
            disabled={undoStack.length === 0}
            title="Undo (Ctrl+Z)"
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => redoGeometry()}
            disabled={redoStack.length === 0}
            title="Redo (Ctrl+Y)"
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <div className="h-4 w-px bg-slate-200 mx-0.5" />
          <button onClick={mirrorX} title="Mirror X" className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100">
            <FlipHorizontal className="h-3.5 w-3.5" />
          </button>
          <button onClick={mirrorY} title="Mirror Y" className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100">
            <FlipVertical className="h-3.5 w-3.5" />
          </button>
          <button onClick={rotate90} title="Rotate PCB 90°" className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100">
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={moveOriginZero}
            className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            Origin (0,0)
          </button>
          <button
            onClick={() => {
              setResizeW(geom.width.toFixed(2));
              setResizeH(geom.height.toFixed(2));
              setResizeOpen(true);
            }}
            className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            Resize
          </button>
          <div className="h-4 w-px bg-slate-200 mx-0.5" />
          <button onClick={() => setZoom((z) => Math.min(60, z * 1.2))} className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100">
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button onClick={() => setZoom((z) => Math.max(1.2, z * 0.8))} className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100">
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button onClick={fitToScreen} title="Fit to screen (F)" className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100">
            <Maximize className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setShowGrid((g) => !g)}
            title="Toggle Grid (G)"
            className={`rounded-lg border p-1.5 ${showGrid ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-slate-200 text-slate-600'}`}
          >
            <Grid className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main Split: Canvas + Side Inspector */}
      <div className="flex flex-1 gap-3 min-h-0">
        <div ref={containerRef} className="relative flex-1 rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <canvas
            ref={canvasRef}
            onMouseDown={handleCanvasMouseDown}
            onDoubleClick={handleCanvasDoubleClick}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={() => setIsDraggingPan(false)}
            onMouseLeave={() => setIsDraggingPan(false)}
            onWheel={handleWheel}
            className={`h-full w-full block ${tool === 'pan' || isDraggingPan ? 'cursor-grab' : 'cursor-crosshair'}`}
          />

          {/* Bottom-left Live Coordinate & Dimension HUD */}
          <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-2">
            <div className="rounded-lg bg-white/95 border border-slate-200 px-2.5 py-1 font-mono text-[11px] text-slate-800 shadow-sm">
              X: {cursorMm.x.toFixed(2)} mm · Y: {cursorMm.y.toFixed(2)} mm
            </div>
            <div className="rounded-lg bg-white/95 border border-slate-200 px-2.5 py-1 font-mono text-[11px] text-emerald-700 font-semibold shadow-sm">
              PCB: {geom.width.toFixed(2)} × {geom.height.toFixed(2)} mm
            </div>
            {tool === 'add_trace' && (
              <div className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm">
                Click points to draw trace · Double-click to finish
              </div>
            )}
          </div>
        </div>

        {/* Right Inspector & Quick Visibility */}
        <div className="w-64 shrink-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col gap-4 overflow-y-auto">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Quick Visibility</h3>
            <div className="space-y-1.5 text-xs">
              <label className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 border border-slate-100">
                <span className="font-medium text-slate-700">Copper Traces & Pads</span>
                <input type="checkbox" checked={showCopper} onChange={(e) => setShowCopper(e.target.checked)} className="accent-emerald-600" />
              </label>
              <label className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 border border-slate-100">
                <span className="font-medium text-slate-700">Board Outline</span>
                <input type="checkbox" checked={showOutline} onChange={(e) => setShowOutline(e.target.checked)} className="accent-emerald-600" />
              </label>
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 border border-slate-100">
                <span className="font-medium text-slate-700">View Rotation</span>
                <button
                  onClick={() => setViewRotationDeg((r) => (r + 90) % 360)}
                  className="font-mono text-[11px] font-semibold text-emerald-700"
                >
                  {viewRotationDeg}° ↻
                </button>
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Selected Feature</h3>
            {!selected ? (
              <p className="text-xs text-slate-500">Click any trace, pad, hole, or outline to inspect or delete it.</p>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-2">
                <div className="font-bold text-slate-900 capitalize">{selected.kind}</div>
                <div className="font-mono text-[10px] text-slate-500 truncate">{selected.id}</div>
                <button
                  onClick={handleDeleteSelected}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Element</span>
                </button>
              </div>
            )}
          </div>

          <div className="mt-auto">
            <button
              onClick={() => setActiveSection('toolpath')}
              className="w-full rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Proceed to Toolpath Generator →
            </button>
          </div>
        </div>
      </div>

      {/* Explicit Resize Modal */}
      {resizeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-5 shadow-xl space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Resize PCB Dimensions</h3>
            <p className="text-xs text-slate-500">
              Current dimensions: {geom.width.toFixed(2)} × {geom.height.toFixed(2)} mm. Aspect ratio lock is enabled by default.
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700">Width (mm)</label>
                <input
                  type="number"
                  step="0.1"
                  value={resizeW}
                  onChange={(e) => {
                    const nw = e.target.value;
                    setResizeW(nw);
                    if (lockAspect && geom.width > 0 && parseFloat(nw) > 0) {
                      setResizeH(((parseFloat(nw) / geom.width) * geom.height).toFixed(2));
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Height (mm)</label>
                <input
                  type="number"
                  step="0.1"
                  value={resizeH}
                  onChange={(e) => {
                    const nh = e.target.value;
                    setResizeH(nh);
                    if (lockAspect && geom.height > 0 && parseFloat(nh) > 0) {
                      setResizeW(((parseFloat(nh) / geom.height) * geom.width).toFixed(2));
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={lockAspect}
                onChange={(e) => setLockAspect(e.target.checked)}
                className="accent-emerald-600"
              />
              <span>Preserve original aspect ratio</span>
            </label>
            {!lockAspect && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-[11px] text-amber-800">
                Warning: Unlocking aspect ratio will stretch pads and component footprints!
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setResizeOpen(false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                onClick={applyResize}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Apply Resize
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
