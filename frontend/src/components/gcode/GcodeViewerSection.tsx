import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  AlertCircle,
  AlertTriangle,
  Box,
  CheckCircle2,
  Copy,
  Download,
  Pause,
  Play,
  RotateCcw,
  Search,
  Square,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { api } from '../../services/api';

interface SimSegment {
  line: number;
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  isCut: boolean;
  feed: number;
}

function parseGcodeForSimulation(
  gcode: string,
  servoDownAngle: number
): { segments: SimSegment[]; estSeconds: number } {
  const segments: SimSegment[] = [];
  let cx = 0;
  let cy = 0;
  let cz = 5;
  let penDown = false;
  let abs = true;
  let unitScale = 1.0;
  let curFeed = 600;
  let estSeconds = 0;

  const lines = gcode.split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const clean = raw.split(';')[0].trim().toUpperCase();
    if (!clean) return;

    if (clean.includes('G20')) unitScale = 25.4;
    if (clean.includes('G21')) unitScale = 1.0;
    if (clean.includes('G90')) abs = true;
    if (clean.includes('G91')) abs = false;

    if (clean.startsWith('M5')) {
      penDown = false;
    } else if (clean.startsWith('M3')) {
      const sm = clean.match(/S(\d+)/);
      if (sm) {
        const s = parseInt(sm[1], 10);
        penDown = Math.abs(s - servoDownAngle) <= 15 || s >= 200;
      } else {
        penDown = true;
      }
    }

    const xm = clean.match(/X([+-]?[\d.]+)/);
    const ym = clean.match(/Y([+-]?[\d.]+)/);
    const zm = clean.match(/Z([+-]?[\d.]+)/);
    const fm = clean.match(/F([+-]?[\d.]+)/);
    if (fm) curFeed = Math.max(10, parseFloat(fm[1]) * unitScale);

    if (xm || ym || zm) {
      const nx = xm ? (abs ? parseFloat(xm[1]) * unitScale : cx + parseFloat(xm[1]) * unitScale) : cx;
      const ny = ym ? (abs ? parseFloat(ym[1]) * unitScale : cy + parseFloat(ym[1]) * unitScale) : cy;
      const nz = zm ? (abs ? parseFloat(zm[1]) * unitScale : cz + parseFloat(zm[1]) * unitScale) : cz;
      const isG1 = clean.startsWith('G1') || clean.startsWith('G01');
      const isCut = isG1 && (penDown || nz <= 0.05);
      const dist = Math.hypot(nx - cx, ny - cy, nz - cz);
      const spd = isCut ? curFeed : 1800;
      estSeconds += dist / Math.max(1, spd / 60);

      segments.push({
        line: idx + 1,
        x1: cx,
        y1: cy,
        z1: cz,
        x2: nx,
        y2: ny,
        z2: nz,
        isCut,
        feed: spd,
      });

      cx = nx;
      cy = ny;
      cz = nz;
    }
  });

  return { segments, estSeconds };
}

export const GcodeViewerSection: React.FC = () => {
  const {
    currentProject,
    machineProfiles,
    toolpathConfig,
    gcodeText,
    setGcodeText,
    gcodeValidation,
    setGcodeValidation,
    setActiveSection,
    notify,
  } = useStudioStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [playing, setPlaying] = useState(false);
  const [simIndex, setSimIndex] = useState(0);
  const [simSpeed, setSimSpeed] = useState(5);

  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const container3dRef = useRef<HTMLDivElement | null>(null);

  const profile =
    machineProfiles.find((p) => p.id === toolpathConfig.machine_profile_id) || machineProfiles[0];

  const { segments, estSeconds } = useMemo(
    () => parseGcodeForSimulation(gcodeText, profile?.servo_pen_down_angle ?? 30),
    [gcodeText, profile?.servo_pen_down_angle]
  );

  useEffect(() => {
    setSimIndex(segments.length);
    setPlaying(false);
  }, [gcodeText]);

  // Simulation playback timer
  useEffect(() => {
    if (!playing || segments.length === 0) return;
    const id = window.setInterval(() => {
      setSimIndex((prev) => {
        if (prev >= segments.length) {
          setPlaying(false);
          return segments.length;
        }
        return Math.min(segments.length, prev + simSpeed);
      });
    }, 30);
    return () => clearInterval(id);
  }, [playing, segments.length, simSpeed]);

  // 2D Simulator Renderer
  useEffect(() => {
    if (viewMode !== '2d' || !canvas2dRef.current) return;
    const canvas = canvas2dRef.current;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, w, h);

    const workX = profile?.work_area_x || 150;
    const workY = profile?.work_area_y || 150;
    const pad = 26;
    const scale = Math.min((w - pad * 2) / workX, (h - pad * 2) / workY);
    const ox = (w - workX * scale) / 2;
    const oy = h - (h - workY * scale) / 2;
    const toX = (mx: number) => ox + mx * scale;
    const toY = (my: number) => oy - my * scale;

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.fillRect(toX(0), toY(workY), workX * scale, workY * scale);
    ctx.strokeRect(toX(0), toY(workY), workX * scale, workY * scale);

    // Draw all segments faintly as background ghost, then executed up to simIndex brightly
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i];
      const executed = i < simIndex;
      const isCurrent = i === simIndex - 1;
      if (!executed) {
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 1;
        ctx.setLineDash([]);
      } else if (isCurrent) {
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([]);
      } else if (s.isCut) {
        ctx.strokeStyle = '#059669';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([]);
      } else {
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
      }
      ctx.beginPath();
      ctx.moveTo(toX(s.x1), toY(s.y1));
      ctx.lineTo(toX(s.x2), toY(s.y2));
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Draw simulated toolhead
    const activeSeg = segments[Math.max(0, Math.min(simIndex - 1, segments.length - 1))];
    if (activeSeg) {
      const tx = toX(activeSeg.x2);
      const ty = toY(activeSeg.y2);
      ctx.fillStyle = activeSeg.isCut ? '#059669' : '#2563EB';
      ctx.beginPath();
      ctx.arc(tx, ty, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }, [viewMode, segments, simIndex, profile]);

  // 3D Three.js Simulator Renderer
  useEffect(() => {
    if (viewMode !== '3d' || !container3dRef.current) return;
    const container = container3dRef.current;
    const w = container.clientWidth || 500;
    const h = container.clientHeight || 360;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf8fafc);

    const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 1000);
    const workX = profile?.work_area_x || 150;
    const workY = profile?.work_area_y || 150;
    camera.position.set(workX * 0.5, -workY * 0.85, Math.max(workX, workY) * 0.85);
    camera.lookAt(workX * 0.4, workY * 0.4, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(w, h);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Bed Grid
    const grid = new THREE.GridHelper(Math.max(workX, workY), 15, 0x94a3b8, 0xe2e8f0);
    grid.rotation.x = Math.PI / 2;
    grid.position.set(workX / 2, workY / 2, 0);
    scene.add(grid);

    // Cut & Travel lines
    const cutPoints: THREE.Vector3[] = [];
    const travelPoints: THREE.Vector3[] = [];
    const limit = Math.min(simIndex, segments.length);
    for (let i = 0; i < limit; i++) {
      const s = segments[i];
      const p1 = new THREE.Vector3(s.x1, s.y1, s.isCut ? 0.2 : Math.max(1, s.z1));
      const p2 = new THREE.Vector3(s.x2, s.y2, s.isCut ? 0.2 : Math.max(1, s.z2));
      if (s.isCut) {
        cutPoints.push(p1, p2);
      } else {
        travelPoints.push(p1, p2);
      }
    }

    if (cutPoints.length >= 2) {
      const cutGeo = new THREE.BufferGeometry().setFromPoints(cutPoints);
      const cutMat = new THREE.LineBasicMaterial({ color: 0x059669 });
      scene.add(new THREE.LineSegments(cutGeo, cutMat));
    }
    if (travelPoints.length >= 2) {
      const trGeo = new THREE.BufferGeometry().setFromPoints(travelPoints);
      const trMat = new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.55 });
      scene.add(new THREE.LineSegments(trGeo, trMat));
    }

    // Toolhead Cone
    const activeSeg = segments[Math.max(0, limit - 1)];
    if (activeSeg) {
      const coneGeo = new THREE.ConeGeometry(2.2, 8, 12);
      const coneMat = new THREE.MeshBasicMaterial({ color: activeSeg.isCut ? 0x059669 : 0x2563eb });
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(activeSeg.x2, activeSeg.y2, (activeSeg.isCut ? 0 : 4) + 4);
      scene.add(cone);
    }

    renderer.render(scene, camera);
    return () => {
      renderer.dispose();
    };
  }, [viewMode, segments, simIndex, profile]);

  const handleValidate = async () => {
    try {
      const res = await api.validateGcode(gcodeText, toolpathConfig.machine_profile_id);
      setGcodeValidation(res);
      if (res.valid) {
        notify('success', 'G-Code Validated', `${res.move_count} motion blocks verified within machine bounds.`);
      } else {
        notify('error', 'G-Code Validation Failed', `${res.errors.length} error(s) detected.`);
      }
    } catch (err: any) {
      notify('error', 'Validation error', err.message);
    }
  };

  const handleDownload = (ext: 'gcode' | 'nc') => {
    const name = (currentProject?.name || 'pcb_job').replace(/\s+/g, '_');
    const blob = new Blob([gcodeText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(gcodeText);
    notify('success', 'Copied to Clipboard');
  };

  const lines = gcodeText ? gcodeText.split(/\r?\n/) : [];
  const activeSeg = segments[Math.max(0, Math.min(simIndex - 1, segments.length - 1))];
  const errorLineSet = new Set((gcodeValidation?.errors || []).map((e) => e.line));

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h1 className="text-lg font-bold text-slate-900">G-Code Editor & 2D/3D Simulator</h1>
          <p className="text-xs text-slate-500">
            Verify G-code syntax, bounds, and simulated motion before sending to CNC hardware.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleValidate}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-600 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Validate G-Code</span>
          </button>
          <button
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Copy</span>
          </button>
          <button
            onClick={() => handleDownload('gcode')}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>.gcode</span>
          </button>
          <button
            onClick={() => handleDownload('nc')}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>.nc</span>
          </button>
          <button
            onClick={() => setActiveSection('machine_control')}
            className="rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Draw on CNC Machine →
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left (Primary): 2D & 3D Simulator */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setViewMode('2d')}
                className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                  viewMode === '2d' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                2D Simulator
              </button>
              <button
                onClick={() => setViewMode('3d')}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold ${
                  viewMode === '3d' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                <Box className="h-3.5 w-3.5" />
                <span>3D Toolpath</span>
              </button>
            </div>

            <div className="flex items-center gap-2 font-mono text-[11px] text-slate-700">
              <span>X: {activeSeg ? activeSeg.x2.toFixed(2) : '0.00'}</span>
              <span>Y: {activeSeg ? activeSeg.y2.toFixed(2) : '0.00'}</span>
              <span
                className={`rounded px-1.5 py-0.5 font-semibold ${
                  activeSeg?.isCut ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-800'
                }`}
              >
                {activeSeg?.isCut ? 'TOOL DOWN' : 'TOOL UP'}
              </span>
              <span className="text-slate-500">Est: {estSeconds.toFixed(1)}s</span>
            </div>
          </div>

          {viewMode === '2d' ? (
            <canvas ref={canvas2dRef} className="w-full h-80 rounded-xl border border-slate-200" />
          ) : (
            <div ref={container3dRef} className="w-full h-80 rounded-xl border border-slate-200 overflow-hidden" />
          )}

          {/* Playback Controls */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-2.5 border border-slate-200">
            <button
              onClick={() => {
                if (simIndex >= segments.length) setSimIndex(0);
                setPlaying((p) => !p);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{playing ? 'Pause' : 'Play'}</span>
            </button>
            <button
              onClick={() => {
                setPlaying(false);
                setSimIndex(0);
              }}
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
              title="Stop & Reset"
            >
              <Square className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => {
                setSimIndex(0);
                setPlaying(true);
              }}
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
              title="Restart"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

            <input
              type="range"
              min={0}
              max={Math.max(1, segments.length)}
              value={simIndex}
              onChange={(e) => {
                setPlaying(false);
                setSimIndex(Number(e.target.value));
              }}
              className="flex-1 accent-emerald-600"
            />

            <select
              value={simSpeed}
              onChange={(e) => setSimSpeed(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold"
            >
              <option value={1}>1× Speed</option>
              <option value={5}>5× Speed</option>
              <option value={15}>15× Speed</option>
            </select>
          </div>

          {/* Validation Results */}
          {gcodeValidation && (
            <div className="space-y-1.5 max-h-28 overflow-y-auto text-xs">
              {gcodeValidation.errors.map((e, i) => (
                <div key={i} className="flex items-center gap-1.5 rounded-lg bg-red-50 border border-red-200 px-3 py-1.5 text-red-800">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-600" />
                  <span>Line {e.line}: {e.message}</span>
                </div>
              ))}
              {gcodeValidation.warnings.map((w, i) => (
                <div key={i} className="flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span>Line {w.line}: {w.message}</span>
                </div>
              ))}
              {gcodeValidation.valid && gcodeValidation.errors.length === 0 && (
                <div className="flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-emerald-800 font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span>G-code passed all workspace and syntax safety checks ({gcodeValidation.move_count} moves).</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right (Secondary): G-Code Editor */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col h-[520px]">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <span className="text-xs font-bold text-slate-800">G-Code Output ({lines.length} Lines)</span>
            <div className="relative flex-1 max-w-[200px]">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search lines..."
                className="w-full rounded-lg border border-slate-300 pl-7 pr-2 py-1 text-xs"
              />
            </div>
          </div>

          <div className="flex-1 overflow-auto mt-2 font-mono text-[11px] leading-5 border border-slate-200 rounded-xl bg-slate-950 text-slate-100 p-2">
            {lines.length === 0 ? (
              <div className="text-slate-400 p-4 text-center">
                No G-code loaded yet. Click "Generate &amp; Simulate" in Step 3 to create G-code automatically.
              </div>
            ) : (
              lines.map((ln, idx) => {
                const lnum = idx + 1;
                const match = searchQuery && ln.toLowerCase().includes(searchQuery.toLowerCase());
                const hasErr = errorLineSet.has(lnum);
                const isActive = activeSeg?.line === lnum;
                const isComment = ln.trim().startsWith(';');
                const isG0 = ln.trim().startsWith('G0');
                const isG1 = ln.trim().startsWith('G1');
                return (
                  <div
                    key={lnum}
                    className={`flex gap-2 px-1.5 rounded ${
                      hasErr
                        ? 'bg-red-950 text-red-300'
                        : isActive
                        ? 'bg-amber-900/60 text-amber-200'
                        : match
                        ? 'bg-emerald-900/50'
                        : ''
                    }`}
                  >
                    <span className="w-8 shrink-0 text-right text-slate-500 select-none">{lnum}</span>
                    <span
                      className={
                        isComment
                          ? 'text-slate-400'
                          : isG1
                          ? 'text-emerald-400'
                          : isG0
                          ? 'text-sky-400'
                          : 'text-amber-300'
                      }
                    >
                      {ln}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          <textarea
            value={gcodeText}
            onChange={(e) => setGcodeText(e.target.value)}
            placeholder="Optional: edit or paste G-code here..."
            rows={3}
            className="mt-2 w-full rounded-xl border border-slate-300 p-2 font-mono text-[11px] focus:border-emerald-500 focus:outline-none"
          />
        </div>
      </div>
    </div>
  );
};
