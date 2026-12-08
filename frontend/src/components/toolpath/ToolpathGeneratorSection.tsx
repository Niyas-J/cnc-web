import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Play, Route } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { api } from '../../services/api';
import type { ToolpathMode, ToolType } from '../../types/pcb';

const MODES: Array<{ id: ToolpathMode; title: string; subtitle: string }> = [
  { id: 'pcb_drawing', title: 'Mode A: PCB Drawing', subtitle: 'Pen / Etch Marker Plotting' },
  { id: 'isolation_routing', title: 'Mode B: Isolation Routing', subtitle: 'V-bit / Endmill Copper Clearance' },
  { id: 'pcb_drilling', title: 'Mode C: PCB Drilling', subtitle: 'Excellon / Hole Plunge Cycles' },
  { id: 'board_outline', title: 'Mode D: Board Outline', subtitle: 'Perimeter Cut / Border Draw' },
];

export const ToolpathGeneratorSection: React.FC = () => {
  const {
    currentProject,
    machineProfiles,
    toolpathConfig,
    setToolpathConfig,
    toolpathResult,
    setToolpathResult,
    setGcodeResult,
    setCurrentProjectData,
    setActiveSection,
    notify,
  } = useStudioStore();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [generating, setGenerating] = useState(false);

  const profile =
    machineProfiles.find((p) => p.id === toolpathConfig.machine_profile_id) || machineProfiles[0];

  // Sync mode defaults sensibly when user switches mode
  const switchMode = (mode: ToolpathMode) => {
    if (mode === 'pcb_drawing') {
      setToolpathConfig({ mode, tool_type: 'pen_marker', tool_diameter: 0.4, working_z: 0 });
    } else if (mode === 'isolation_routing') {
      setToolpathConfig({ mode, tool_type: 'v_bit_30', tool_diameter: 0.2, cutting_depth: 0.08, passes: 2 });
    } else if (mode === 'pcb_drilling') {
      setToolpathConfig({ mode, tool_type: 'drill_bit', tool_diameter: 0.8, cutting_depth: 1.8 });
    } else {
      setToolpathConfig({ mode, passes: 1 });
    }
  };

  // Draw Toolpath Preview
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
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
    const pad = 28;
    const scale = Math.min((w - pad * 2) / workX, (h - pad * 2) / workY);
    const ox = (w - workX * scale) / 2;
    const oy = h - (h - workY * scale) / 2;

    const toX = (mx: number) => ox + mx * scale;
    const toY = (my: number) => oy - my * scale;

    // Machine working area bed
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.fillRect(toX(0), toY(workY), workX * scale, workY * scale);
    ctx.strokeRect(toX(0), toY(workY), workX * scale, workY * scale);

    if (!toolpathResult || toolpathResult.moves.length === 0) {
      ctx.fillStyle = '#94A3B8';
      ctx.font = '12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Click "Generate Toolpath" to preview CNC movements inside machine bed', w / 2, h / 2);
      return;
    }

    let px = 0;
    let py = 0;
    for (const mv of toolpathResult.moves) {
      if (mv.tool_down) {
        ctx.strokeStyle = mv.move_type === 'outline' ? '#D97706' : '#059669';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([]);
      } else {
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 1.0;
        ctx.setLineDash([4, 4]);
      }
      ctx.beginPath();
      ctx.moveTo(toX(px), toY(py));
      ctx.lineTo(toX(mv.x), toY(mv.y));
      ctx.stroke();

      if (mv.move_type === 'drill' && mv.tool_down) {
        ctx.fillStyle = '#DC2626';
        ctx.beginPath();
        ctx.arc(toX(mv.x), toY(mv.y), 3, 0, Math.PI * 2);
        ctx.fill();
      }
      px = mv.x;
      py = mv.y;
    }
    ctx.setLineDash([]);
  }, [toolpathResult, profile]);

  if (!currentProject) {
    return (
      <div className="max-w-3xl mx-auto rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <Route className="mx-auto h-10 w-10 text-slate-300" />
        <h2 className="mt-3 text-base font-bold text-slate-900">No Active Project</h2>
        <p className="mt-1 text-xs text-slate-500">Select or upload a PCB project before generating toolpaths.</p>
      </div>
    );
  }

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await api.generateToolpath(currentProject.id, toolpathConfig);
      setToolpathResult(res);
      if (res.valid) {
        notify('success', 'Toolpath Generated', `${res.moves.length} moves (${res.cutting_distance_mm} mm cutting).`);
      } else {
        notify('warning', 'Toolpath Validation Warning', res.errors[0] || 'Check configuration warnings.');
      }
    } catch (err: any) {
      notify('error', 'Toolpath Generation Failed', err.message);
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateGcode = async () => {
    if (!toolpathResult) return;
    try {
      const gc = await api.generateGcode(toolpathResult, toolpathConfig, 'mm', 'absolute');
      setGcodeResult(gc);
      const updated = await api.updateProject(currentProject.id, { last_gcode: gc.gcode });
      setCurrentProjectData(updated);
      setActiveSection('gcode');
      notify('success', 'G-Code Generated', `${gc.line_count} lines ready for simulation.`);
    } catch (err: any) {
      notify('error', 'G-Code Generation Error', err.message);
    }
  };

  const layers = currentProject.geometry?.layers || [];

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Mode Selector Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {MODES.map((m) => {
          const active = toolpathConfig.mode === m.id;
          return (
            <button
              key={m.id}
              onClick={() => switchMode(m.id)}
              className={`rounded-2xl border p-4 text-left transition-all ${
                active
                  ? 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-100'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className={`text-xs font-bold ${active ? 'text-emerald-800' : 'text-slate-900'}`}>{m.title}</div>
              <div className="mt-0.5 text-[11px] text-slate-500">{m.subtitle}</div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Configuration Panel */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-900">Manufacturing Parameters</h2>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Machine Profile</label>
              <select
                value={toolpathConfig.machine_profile_id}
                onChange={(e) => setToolpathConfig({ machine_profile_id: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
              >
                {machineProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.work_area_x}×{p.work_area_y} mm)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tool Type</label>
              <select
                value={toolpathConfig.tool_type}
                onChange={(e) => setToolpathConfig({ tool_type: e.target.value as ToolType })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              >
                <option value="pen_marker">Etching Pen / Marker</option>
                <option value="v_bit_30">V-Bit 30°</option>
                <option value="v_bit_60">V-Bit 60°</option>
                <option value="endmill_flat">Flat Endmill</option>
                <option value="drill_bit">Carbide Drill Bit</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tool Diameter (mm)</label>
              <input
                type="number"
                step="0.05"
                value={toolpathConfig.tool_diameter}
                onChange={(e) => setToolpathConfig({ tool_diameter: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Draw / Feed Speed (mm/min)</label>
              <input
                type="number"
                value={toolpathConfig.draw_speed}
                onChange={(e) => setToolpathConfig({ draw_speed: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Travel Speed (mm/min)</label>
              <input
                type="number"
                value={toolpathConfig.travel_speed}
                onChange={(e) => setToolpathConfig({ travel_speed: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Safe Z Height (mm)</label>
              <input
                type="number"
                step="0.5"
                value={toolpathConfig.safe_z}
                onChange={(e) => setToolpathConfig({ safe_z: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {toolpathConfig.mode === 'pcb_drawing' ? 'Working Z (mm)' : 'Cutting Depth (mm)'}
              </label>
              <input
                type="number"
                step="0.05"
                value={toolpathConfig.mode === 'pcb_drawing' ? toolpathConfig.working_z : toolpathConfig.cutting_depth}
                onChange={(e) =>
                  toolpathConfig.mode === 'pcb_drawing'
                    ? setToolpathConfig({ working_z: Number(e.target.value) })
                    : setToolpathConfig({ cutting_depth: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>

            {toolpathConfig.mode !== 'pcb_drawing' && (
              <>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Step-over (mm)</label>
                  <input
                    type="number"
                    step="0.05"
                    value={toolpathConfig.step_over}
                    onChange={(e) => setToolpathConfig({ step_over: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Number of Passes</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={toolpathConfig.passes}
                    onChange={(e) => setToolpathConfig({ passes: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block font-semibold text-slate-700 mb-1">PCB Origin X (mm)</label>
              <input
                type="number"
                step="1"
                value={toolpathConfig.origin_x}
                onChange={(e) => setToolpathConfig({ origin_x: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">PCB Origin Y (mm)</label>
              <input
                type="number"
                step="1"
                value={toolpathConfig.origin_y}
                onChange={(e) => setToolpathConfig({ origin_y: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
          </div>

          {/* Layer selection */}
          {layers.length > 0 && (
            <div className="text-xs">
              <div className="font-semibold text-slate-700 mb-1.5">Included Layers (empty = all visible)</div>
              <div className="flex flex-wrap gap-1.5">
                {layers.map((l) => {
                  const checked = toolpathConfig.included_layers.includes(l.id);
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        const next = checked
                          ? toolpathConfig.included_layers.filter((x) => x !== l.id)
                          : [...toolpathConfig.included_layers, l.id];
                        setToolpathConfig({ included_layers: next });
                      }}
                      className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                        checked
                          ? 'border-emerald-400 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}
                    >
                      {l.role.replace(/_/g, ' ')}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <button
              onClick={handleGenerate}
              disabled={generating}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              <span>{generating ? 'Computing Paths...' : 'Generate Toolpath'}</span>
            </button>
            {toolpathResult && toolpathResult.valid && (
              <button
                onClick={handleGenerateGcode}
                className="rounded-xl border border-emerald-600 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
              >
                Convert to G-Code →
              </button>
            )}
          </div>
        </div>

        {/* Preview + Diagnostics */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs font-bold text-slate-800">
                Machine Bed & Toolpath Preview ({profile?.work_area_x || 150} × {profile?.work_area_y || 150} mm)
              </div>
              <div className="flex items-center gap-3 text-[11px]">
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <span className="h-2 w-3 bg-emerald-600 inline-block rounded-sm" /> Draw/Mill
                </span>
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <span className="h-0.5 w-3 border-t-2 border-dashed border-slate-400 inline-block" /> Travel
                </span>
              </div>
            </div>
            <canvas ref={canvasRef} className="w-full h-80 rounded-xl border border-slate-200" />
          </div>

          {toolpathResult && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-xl bg-slate-50 p-3 border border-slate-100">
                  <div className="text-[10px] text-slate-400 uppercase">Total Moves</div>
                  <div className="font-mono font-bold text-slate-900">{toolpathResult.moves.length}</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 border border-slate-100">
                  <div className="text-[10px] text-slate-400 uppercase">Cut/Draw Dist</div>
                  <div className="font-mono font-bold text-emerald-700">{toolpathResult.cutting_distance_mm} mm</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 border border-slate-100">
                  <div className="text-[10px] text-slate-400 uppercase">Travel Dist</div>
                  <div className="font-mono font-bold text-slate-700">{toolpathResult.travel_distance_mm} mm</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 border border-slate-100">
                  <div className="text-[10px] text-slate-400 uppercase">Est. Duration</div>
                  <div className="font-mono font-bold text-slate-900">{toolpathResult.estimated_duration_sec} s</div>
                </div>
              </div>

              {toolpathResult.errors.map((e, i) => (
                <div key={i} className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                  <span>{e}</span>
                </div>
              ))}
              {toolpathResult.warnings.map((w, i) => (
                <div key={i} className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
              {toolpathResult.valid && toolpathResult.errors.length === 0 && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>Toolpath validated against machine profile and working area limits.</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
