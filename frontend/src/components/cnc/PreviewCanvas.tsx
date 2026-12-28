import React, { useEffect, useRef, useState } from 'react';
import {
  Eraser,
  Eye,
  EyeOff,
  Maximize2,
  MousePointerClick,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCncStore } from '../../store/useCncStore';

export const PreviewCanvas: React.FC = () => {
  const {
    mode,
    settings,
    telemetry,
    program,
    trailPoints,
    clearTrail,
    moveTo,
  } = useCncStore();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const [showRapids, setShowRapids] = useState(true);
  const [showTrail, setShowTrail] = useState(true);
  const [clickToMove, setClickToMove] = useState(false);
  const [hoverCoord, setHoverCoord] = useState<{ x: number; y: number } | null>(null);

  const getTransform = (w: number, h: number) => {
    const pad = 34;
    const baseScale = Math.min(
      (w - pad * 2) / Math.max(10, settings.workAreaX),
      (h - pad * 2) / Math.max(10, settings.workAreaY)
    );
    const scale = baseScale * zoom;
    const ox = (w - settings.workAreaX * scale) / 2 + pan.x;
    const oy = h - (h - settings.workAreaY * scale) / 2 + pan.y;
    return {
      scale,
      toPxX: (mmX: number) => ox + mmX * scale,
      toPxY: (mmY: number) => oy - mmY * scale,
      toMmX: (pxX: number) => (pxX - ox) / scale,
      toMmY: (pxY: number) => (oy - pxY) / scale,
    };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;
    canvas.width = w * dpr;
    canvas.height = h * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Subtle Apple drafting surface background
    ctx.fillStyle = '#F9F9FB';
    ctx.fillRect(0, 0, w, h);

    const { scale, toPxX, toPxY } = getTransform(w, h);
    const bedX = toPxX(0);
    const bedY = toPxY(settings.workAreaY);
    const bedW = settings.workAreaX * scale;
    const bedH = settings.workAreaY * scale;

    // White elevated machine bed sheet
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.06)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(bedX, bedY, bedW, bedH);
    ctx.restore();

    // Millimeter grid
    const minorStep = 10;
    ctx.lineWidth = 1;
    for (let x = 0; x <= settings.workAreaX; x += minorStep) {
      const px = toPxX(x);
      ctx.strokeStyle = x % 50 === 0 ? 'rgba(0,0,0,0.09)' : 'rgba(0,0,0,0.035)';
      ctx.beginPath();
      ctx.moveTo(px, toPxY(0));
      ctx.lineTo(px, toPxY(settings.workAreaY));
      ctx.stroke();

      if (x % 50 === 0 && x > 0 && x < settings.workAreaX) {
        ctx.fillStyle = '#86868B';
        ctx.font = '10px -apple-system, BlinkMacSystemFont, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${x}`, px, toPxY(0) + 14);
      }
    }
    for (let y = 0; y <= settings.workAreaY; y += minorStep) {
      const py = toPxY(y);
      ctx.strokeStyle = y % 50 === 0 ? 'rgba(0,0,0,0.09)' : 'rgba(0,0,0,0.035)';
      ctx.beginPath();
      ctx.moveTo(toPxX(0), py);
      ctx.lineTo(toPxX(settings.workAreaX), py);
      ctx.stroke();

      if (y % 50 === 0 && y > 0 && y < settings.workAreaY) {
        ctx.fillStyle = '#86868B';
        ctx.font = '10px -apple-system, BlinkMacSystemFont, monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`${y}`, toPxX(0) - 6, py + 3);
      }
    }

    // Bed border
    ctx.strokeStyle = 'rgba(0,0,0,0.16)';
    ctx.lineWidth = 1.25;
    ctx.strokeRect(bedX, bedY, bedW, bedH);

    // G-code preview segments
    const completedLineThreshold = telemetry.activeLineNumber;
    const isActiveRun =
      telemetry.status === 'RUNNING' ||
      telemetry.status === 'PAUSED' ||
      telemetry.progressPercent === 100;

    for (const seg of program.segments) {
      if (seg.kind === 'rapid') {
        if (!showRapids) continue;
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(142, 142, 147, 0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(toPxX(seg.from.x), toPxY(seg.from.y));
        ctx.lineTo(toPxX(seg.to.x), toPxY(seg.to.y));
        ctx.stroke();
        ctx.restore();
      } else {
        const done =
          isActiveRun &&
          (telemetry.progressPercent === 100 || seg.lineNumber <= completedLineThreshold);
        ctx.strokeStyle = done
          ? mode === 'demo'
            ? '#6366F1'
            : '#0071E3'
          : 'rgba(29, 29, 31, 0.25)';
        ctx.lineWidth = done ? 2.2 : 1.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(toPxX(seg.from.x), toPxY(seg.from.y));
        ctx.lineTo(toPxX(seg.to.x), toPxY(seg.to.y));
        ctx.stroke();
      }
    }

    // Live executed pen trail (actual jogs + real-time drawing strokes)
    if (showTrail && trailPoints.length > 1) {
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      for (let i = 1; i < trailPoints.length; i++) {
        const a = trailPoints[i - 1];
        const b = trailPoints[i];
        if (!b.penDown) continue;
        ctx.strokeStyle = b.isSimulated ? '#5856D6' : '#34C759';
        ctx.beginPath();
        ctx.moveTo(toPxX(a.x), toPxY(a.y));
        ctx.lineTo(toPxX(b.x), toPxY(b.y));
        ctx.stroke();
      }
    }

    // Origin (0,0) marker
    const oxPx = toPxX(0);
    const oyPx = toPxY(0);
    ctx.fillStyle = '#1D1D1F';
    ctx.beginPath();
    ctx.arc(oxPx, oyPx, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '600 10px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('0,0', oxPx + 6, oyPx + 12);

    // Live Gantry Crosshair & Toolhead
    const hx = toPxX(telemetry.x);
    const hy = toPxY(telemetry.y);

    ctx.strokeStyle = telemetry.penDown
      ? 'rgba(52, 199, 89, 0.35)'
      : 'rgba(0, 113, 227, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bedX, hy);
    ctx.lineTo(bedX + bedW, hy);
    ctx.moveTo(hx, bedY);
    ctx.lineTo(hx, bedY + bedH);
    ctx.stroke();

    // Outer halo when Pen DOWN
    if (telemetry.penDown) {
      ctx.fillStyle = mode === 'demo' ? 'rgba(99, 102, 241, 0.2)' : 'rgba(52, 199, 89, 0.22)';
      ctx.beginPath();
      ctx.arc(hx, hy, 12, 0, Math.PI * 2);
      ctx.fill();
    }

    // Toolhead dot
    ctx.fillStyle = telemetry.penDown
      ? mode === 'demo'
        ? '#5856D6'
        : '#34C759'
      : '#0071E3';
    ctx.beginPath();
    ctx.arc(hx, hy, telemetry.penDown ? 6.5 : 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Floating coordinate tag near toolhead
    const tag = `(${telemetry.x.toFixed(1)}, ${telemetry.y.toFixed(1)}) · ${
      telemetry.penDown ? `DOWN ${telemetry.servoAngle}°` : `UP ${telemetry.servoAngle}°`
    }`;
    ctx.font = '600 10px -apple-system, BlinkMacSystemFont, monospace';
    const textW = ctx.measureText(tag).width;
    const tagX = Math.min(w - textW - 18, Math.max(8, hx + 10));
    const tagY = Math.max(24, hy - 12);
    ctx.fillStyle = 'rgba(29, 29, 31, 0.86)';
    ctx.beginPath();
    ctx.roundRect(tagX, tagY - 14, textW + 12, 19, 6);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.fillText(tag, tagX + 6, tagY - 1);
  }, [
    mode,
    settings.workAreaX,
    settings.workAreaY,
    telemetry.x,
    telemetry.y,
    telemetry.penDown,
    telemetry.servoAngle,
    telemetry.status,
    telemetry.activeLineNumber,
    telemetry.progressPercent,
    program,
    trailPoints,
    zoom,
    pan,
    showRapids,
    showTrail,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (clickToMove) {
      const rect = canvas.getBoundingClientRect();
      const { toMmX, toMmY } = getTransform(canvas.clientWidth, canvas.clientHeight);
      const mx = toMmX(e.clientX - rect.left);
      const my = toMmY(e.clientY - rect.top);
      if (mx >= 0 && my >= 0 && mx <= settings.workAreaX && my <= settings.workAreaY) {
        void moveTo(Number(mx.toFixed(2)), Number(my.toFixed(2)));
      }
      return;
    }
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const { toMmX, toMmY } = getTransform(canvas.clientWidth, canvas.clientHeight);
      const mx = toMmX(e.clientX - rect.left);
      const my = toMmY(e.clientY - rect.top);
      if (mx >= 0 && my >= 0 && mx <= settings.workAreaX && my <= settings.workAreaY) {
        setHoverCoord({ x: mx, y: my });
      } else {
        setHoverCoord(null);
      }
    }
    if (!dragging) return;
    setPan({
      x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
    });
  };

  return (
    <div className="apple-card rounded-3xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-[#1D1D1F]">
              Real-Time 2D CNC Drawing Preview
            </h2>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                mode === 'demo'
                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              }`}
            >
              {mode === 'demo' ? 'Simulated Path' : 'Live Hardware Path'}
            </span>
          </div>
          <p className="text-[11px] text-[#86868B]">
            Bed: {settings.workAreaX} × {settings.workAreaY} mm ·{' '}
            {hoverCoord
              ? `Cursor: X ${hoverCoord.x.toFixed(1)} · Y ${hoverCoord.y.toFixed(1)} mm`
              : clickToMove
              ? 'Click inside bed to move toolhead'
              : 'Drag to pan · Scroll or use zoom buttons'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setClickToMove((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
              clickToMove
                ? 'bg-[#0071E3] text-white border-[#0071E3]'
                : 'bg-white border-black/10 text-[#6E6E73] hover:text-[#1D1D1F]'
            }`}
            title="Click anywhere on bed to move CNC head"
          >
            <MousePointerClick className="h-3 w-3" />
            <span>Click-to-Move</span>
          </button>

          <button
            type="button"
            onClick={() => setShowRapids((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full border border-black/10 bg-white px-2.5 py-1 text-[11px] font-medium text-[#6E6E73] hover:text-[#1D1D1F]"
          >
            {showRapids ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
            <span>Rapids</span>
          </button>

          <button
            type="button"
            onClick={() => setShowTrail((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
              showTrail
                ? 'border-black/15 bg-[#F5F5F7] text-[#1D1D1F]'
                : 'border-black/10 bg-white text-[#6E6E73]'
            }`}
          >
            <span>Trail</span>
          </button>

          <button
            type="button"
            onClick={clearTrail}
            title="Clear drawn trail"
            className="rounded-full border border-black/10 bg-white p-1.5 text-[#6E6E73] hover:text-[#1D1D1F]"
          >
            <Eraser className="h-3.5 w-3.5" />
          </button>

          <div className="flex items-center rounded-full border border-black/10 bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              className="p-1.5 text-[#6E6E73] hover:bg-black/[0.04]"
              title="Zoom Out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="px-1.5 font-mono text-[10px] text-[#1D1D1F]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
              className="p-1.5 text-[#6E6E73] hover:bg-black/[0.04]"
              title="Zoom In"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="p-1.5 text-[#6E6E73] hover:bg-black/[0.04] border-l border-black/[0.06]"
              title="Reset View"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Canvas */}
      <div className="relative rounded-2xl overflow-hidden border border-black/[0.06]">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={() => setDragging(false)}
          onPointerLeave={() => {
            setDragging(false);
            setHoverCoord(null);
          }}
          onWheel={(e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.15 : -0.15;
            setZoom((z) => Math.max(0.5, Math.min(4, Number((z + delta).toFixed(2)))));
          }}
          className={`w-full h-[360px] sm:h-[420px] block touch-none ${
            clickToMove ? 'cursor-crosshair' : dragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        />

        {/* Legend Overlay */}
        <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-3 rounded-full bg-white/90 backdrop-blur-md px-3 py-1.5 border border-black/[0.06] text-[10px] font-medium text-[#424245] shadow-sm">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-sm bg-black/25" />
            Pending Draw
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className={`h-2 w-3 rounded-sm ${
                mode === 'demo' ? 'bg-indigo-500' : 'bg-[#0071E3]'
              }`}
            />
            {mode === 'demo' ? 'Simulated Stroke' : 'Executed Stroke'}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-3 border-t border-dashed border-zinc-400" />
            Rapid (Pen UP {settings.penUpAngle}°)
          </span>
        </div>
      </div>
    </div>
  );
};
