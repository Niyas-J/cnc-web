import React, { useState } from 'react';
import {
  ArrowRight,
  Cpu,
  FileArchive,
  FileCode,
  FileImage,
  FolderPlus,
  PenTool,
  PlayCircle,
  ShieldAlert,
  Sparkles,
  UploadCloud,
  Zap,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { api } from '../../services/api';

export const OverviewSection: React.FC = () => {
  const {
    projects,
    currentProject,
    telemetry,
    setActiveSection,
    selectProject,
    createNewProject,
    setCurrentProjectData,
    setToolpathConfig,
    setToolpathResult,
    setGcodeResult,
    notify,
  } = useStudioStore();

  const [expressBusy, setExpressBusy] = useState(false);

  const handleLoadQuickSample = async (
    sampleId: '555_blinker_gerber' | 'breakout_svg' | 'etch_test_png',
    expressPenPlot = false
  ) => {
    setExpressBusy(true);
    try {
      const names = {
        '555_blinker_gerber': '555 Timer Blinker PCB',
        breakout_svg: 'Motor Breakout SVG',
        etch_test_png: 'Etch Test Raster PCB',
      };
      const proj = await createNewProject(names[sampleId], 'Quick-start sample design', 'arduino-nano-pen');
      const updated = await api.loadSample(proj.id, sampleId);
      setCurrentProjectData(updated);

      if (expressPenPlot) {
        const cfg = {
          mode: 'pcb_drawing' as const,
          machine_profile_id: 'arduino-nano-pen',
          included_layers: [],
          tool_diameter: 0.4,
          tool_type: 'pen_marker' as const,
          draw_speed: 600,
          travel_speed: 1200,
          safe_z: 5.0,
          working_z: 0.0,
          step_over: 0.2,
          cutting_depth: 0.1,
          passes: 1,
          origin_x: 5.0,
          origin_y: 5.0,
          target_width: null,
          target_height: null,
          fill_pads: true,
          outline_tabs: false,
          z_control_mode: 'servo' as const,
          servo_up_angle: 90,
          servo_down_angle: 30,
        };
        setToolpathConfig(cfg);
        const tp = await api.generateToolpath(updated.id, cfg);
        setToolpathResult(tp);
        const gc = await api.generateGcode(tp, cfg, 'mm', 'absolute');
        setGcodeResult(gc);
        const saved = await api.updateProject(updated.id, { last_gcode: gc.gcode });
        setCurrentProjectData(saved);
        setActiveSection('gcode');
        notify('success', 'Express Setup Complete!', 'Sample PCB parsed, pen paths generated, and ready to simulate.');
      } else {
        setActiveSection('analysis');
        notify('success', 'Sample Loaded & Analysed', `${names[sampleId]} is ready to inspect.`);
      }
    } catch (err: any) {
      notify('error', 'Quick-start failed', err.message);
    } finally {
      setExpressBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Friendly Launchpad Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-700">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Beginner-Friendly PCB to CNC Workflow</span>
        </div>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
          Turn any PCB layout into CNC paths in 3 easy steps
        </h1>
        <p className="mt-1 text-sm text-slate-600 max-w-2xl">
          Upload your Gerber ZIP, image, SVG, DXF, PDF, or STL — we inspect it automatically, generate pen or milling paths, and let you simulate before moving your CNC machine.
        </p>

        {/* 3 Big Action Cards */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4">
          <button
            onClick={() => setActiveSection('upload')}
            className="group rounded-2xl border-2 border-emerald-500 bg-emerald-50/50 p-5 text-left transition-all hover:bg-emerald-50 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white">
                <UploadCloud className="h-5 w-5" />
              </div>
              <ArrowRight className="h-4 w-4 text-emerald-600 group-hover:translate-x-0.5 transition-transform" />
            </div>
            <div className="mt-3 text-sm font-bold text-slate-900">Upload Your Own PCB</div>
            <p className="mt-1 text-xs text-slate-600">
              Drag & drop Gerber ZIP, PNG/JPG photo, SVG, DXF, PDF, or STL. No setup needed.
            </p>
          </button>

          <button
            disabled={expressBusy}
            onClick={() => handleLoadQuickSample('555_blinker_gerber', true)}
            className="group rounded-2xl border border-slate-200 bg-white p-5 text-left transition-all hover:border-emerald-400 hover:shadow-md disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600 border border-amber-200">
                <Zap className="h-5 w-5" />
              </div>
              <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-transform" />
            </div>
            <div className="mt-3 text-sm font-bold text-slate-900">
              {expressBusy ? 'Preparing Demo...' : '1-Click Express Demo'}
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Loads a 555 Timer PCB, creates Pen Plot paths, and opens the 2D/3D simulator right away.
            </p>
          </button>

          <button
            onClick={() => setActiveSection('machine_control')}
            className="group rounded-2xl border border-slate-200 bg-white p-5 text-left transition-all hover:border-emerald-400 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                <Cpu className="h-5 w-5" />
              </div>
              <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-transform" />
            </div>
            <div className="mt-3 text-sm font-bold text-slate-900">Test & Jog CNC Machine</div>
            <p className="mt-1 text-xs text-slate-600">
              Connect Arduino Nano / GRBL via USB, or practice using the built-in Virtual CNC Simulator.
            </p>
          </button>
        </div>
      </div>

      {/* Try Sample Files Row + Active Project Quick Resume */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Your Recent PCB Projects</h2>
            <button
              onClick={() => setActiveSection('new_project')}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>New Blank Project</span>
            </button>
          </div>

          {projects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center space-y-3">
              <p className="text-xs text-slate-600">
                No saved projects yet. Try one of these sample boards to explore how each format works:
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  disabled={expressBusy}
                  onClick={() => handleLoadQuickSample('555_blinker_gerber')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <FileArchive className="h-3.5 w-3.5" />
                  <span>Gerber + Drill ZIP</span>
                </button>
                <button
                  disabled={expressBusy}
                  onClick={() => handleLoadQuickSample('breakout_svg')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <FileCode className="h-3.5 w-3.5 text-teal-600" />
                  <span>SVG Layout</span>
                </button>
                <button
                  disabled={expressBusy}
                  onClick={() => handleLoadQuickSample('etch_test_png')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <FileImage className="h-3.5 w-3.5 text-blue-600" />
                  <span>PNG Photo Test</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {projects.slice(0, 5).map((p) => (
                <div
                  key={p.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 transition-colors ${
                    currentProject?.id === p.id ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-2">
                      <span className="truncate">{p.name}</span>
                      {currentProject?.id === p.id && (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                          Open
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {p.pcb_width > 0 ? `${p.pcb_width.toFixed(1)} × ${p.pcb_height.toFixed(1)} mm` : 'Empty'} ·{' '}
                      {p.layer_count} layer(s)
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      onClick={async () => {
                        await selectProject(p.id);
                        setActiveSection('editor');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <PenTool className="h-3 w-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      onClick={async () => {
                        await selectProject(p.id);
                        setActiveSection('toolpath');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <PlayCircle className="h-3 w-3" />
                      <span>Make CNC Paths</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Friendly Hardware & Status Sidebar */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">CNC Connection</div>
            <div className="mt-2 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">{telemetry.status}</span>
              <button
                onClick={() => setActiveSection('machine_control')}
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Open Controls →
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {telemetry.connected
                ? `Position: X ${telemetry.x.toFixed(1)}, Y ${telemetry.y.toFixed(1)} mm`
                : 'No physical CNC attached yet. You can still design, generate G-code, and simulate!'}
            </p>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <div className="flex items-center gap-2 text-amber-900 font-bold text-xs">
              <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
              <span>Hardware Reminder (Arduino Nano)</span>
            </div>
            <p className="mt-1.5 text-xs text-amber-900 leading-relaxed">
              Default plotter mode uses a <strong>custom Nano serial protocol</strong> (not GRBL) with a servo pen lifter and ULN2003 drivers. Use 28BYJ-48 motors with ULN2003—never NEMA 17.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
