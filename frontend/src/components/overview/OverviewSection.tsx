import React from 'react';
import {
  Activity,
  ArrowRight,
  Cpu,
  FileCode2,
  FolderPlus,
  Layers,
  ShieldAlert,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { api } from '../../services/api';

export const OverviewSection: React.FC = () => {
  const {
    projects,
    currentProject,
    history,
    telemetry,
    setActiveSection,
    selectProject,
    createNewProject,
    setCurrentProjectData,
    notify,
  } = useStudioStore();

  const totalLayers = projects.reduce((acc, p) => acc + (p.layer_count || 0), 0);
  const avgConfidence =
    projects.length > 0
      ? Math.round((projects.reduce((acc, p) => acc + (p.confidence || 0), 0) / projects.length) * 100)
      : 0;

  const handleLoadQuickSample = async (sampleId: '555_blinker_gerber' | 'breakout_svg' | 'etch_test_png') => {
    try {
      const names = {
        '555_blinker_gerber': '555 Timer Blinker PCB',
        breakout_svg: 'Motor Breakout SVG',
        etch_test_png: 'Etch Test Raster PCB',
      };
      const proj = await createNewProject(names[sampleId], 'Quick-start sample design', 'arduino-nano-pen');
      const updated = await api.loadSample(proj.id, sampleId);
      setCurrentProjectData(updated);
      setActiveSection('analysis');
      notify('success', 'Sample Loaded & Analysed', `${names[sampleId]} is ready for inspection.`);
    } catch (err: any) {
      notify('error', 'Sample failed', err.message);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Hero Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-700">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Open-Source Local CAM & Machine Control</span>
          </div>
          <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900">CNC PCB Studio</h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Upload Gerber archives, Excellon drill files, SVG, DXF, PDF, PNG/JPG, or STL projections. Analyse
            dimensions deterministically, generate mode-specific CNC toolpaths, simulate, and drive your hardware.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            onClick={() => setActiveSection('new_project')}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 transition-colors"
          >
            <FolderPlus className="h-4 w-4" />
            <span>New PCB Project</span>
          </button>
          <button
            onClick={() => setActiveSection('upload')}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <UploadCloud className="h-4 w-4" />
            <span>Upload Files</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>TOTAL PROJECTS</span>
            <FileCode2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{projects.length}</div>
          <div className="mt-1 text-xs text-slate-500">Stored locally in SQLite</div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>PARSED PCB LAYERS</span>
            <Layers className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{totalLayers}</div>
          <div className="mt-1 text-xs text-slate-500">Copper, Outline, Drill, Vector</div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>AVG ANALYSIS CONFIDENCE</span>
            <Activity className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{avgConfidence}%</div>
          <div className="mt-1 text-xs text-slate-500">Format-weighted accuracy</div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>CNC MACHINE STATUS</span>
            <Cpu className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-lg font-bold text-slate-900">{telemetry.status}</div>
          <div className="mt-1 text-xs text-slate-500">
            {telemetry.connectionMode === 'disconnected' ? 'Web Serial / Virtual Sim ready' : telemetry.connectionMode}
          </div>
        </div>
      </div>

      {/* Quick Start Samples + Hardware Safety */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-slate-900">Recent PCB Projects</h2>
            <button
              onClick={() => setActiveSection('history')}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1"
            >
              <span>View all</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {projects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
              <p className="text-sm font-medium text-slate-700">No projects yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Load one of the built-in sample designs below or create a new project to upload your own PCB files.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button
                  onClick={() => handleLoadQuickSample('555_blinker_gerber')}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Load 555 Gerber+Drill Sample
                </button>
                <button
                  onClick={() => handleLoadQuickSample('breakout_svg')}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Load SVG Breakout
                </button>
                <button
                  onClick={() => handleLoadQuickSample('etch_test_png')}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Load PNG Etch Test
                </button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-400 uppercase text-[10px]">
                    <th className="pb-2 font-semibold">Project</th>
                    <th className="pb-2 font-semibold">Dimensions</th>
                    <th className="pb-2 font-semibold">Layers</th>
                    <th className="pb-2 font-semibold">Confidence</th>
                    <th className="pb-2 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {projects.slice(0, 6).map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-2.5 font-medium text-slate-900">
                        {p.name}
                        {currentProject?.id === p.id && (
                          <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            Active
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 font-mono text-slate-600">
                        {p.pcb_width.toFixed(1)} × {p.pcb_height.toFixed(1)} mm
                      </td>
                      <td className="py-2.5 text-slate-600">{p.layer_count}</td>
                      <td className="py-2.5">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                          {Math.round((p.confidence || 0) * 100)}%
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          onClick={async () => {
                            await selectProject(p.id);
                            setActiveSection('analysis');
                          }}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Processing History & Hardware Notice */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <div className="flex items-center gap-2 text-amber-900 font-bold text-xs uppercase tracking-wide">
              <ShieldAlert className="h-4 w-4 text-amber-600" />
              <span>Hardware Compatibility Rule</span>
            </div>
            <p className="mt-2 text-xs text-amber-900 leading-relaxed">
              The Arduino Nano PCB Plotter profile uses a <strong>custom serial protocol</strong> (not GRBL) with a
              servo pen lifter and ULN2003 driver boards. ULN2003 is for <strong>unipolar 28BYJ-48</strong> motors
              only—never drive NEMA 17 bipolar motors with ULN2003.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900 mb-3">Processing History</h2>
            <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
              {history.length === 0 ? (
                <p className="text-xs text-slate-500">No processing events recorded yet.</p>
              ) : (
                history.slice(0, 8).map((h) => (
                  <div key={h.id} className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-xs">
                    <div className="flex items-center justify-between font-semibold text-slate-800">
                      <span>{h.action}</span>
                      <span className="text-[10px] font-normal text-slate-400">
                        {new Date(h.created_at).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-600">{h.details}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
