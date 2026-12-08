import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck2,
  Maximize2,
  PenTool,
  Route,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { api } from '../../services/api';

export const PcbAnalysisSection: React.FC = () => {
  const { currentProject, machineProfiles, setCurrentProjectData, setActiveSection, notify } = useStudioStore();

  if (!currentProject || !currentProject.analysis || !currentProject.analysis.source_formats) {
    return (
      <div className="max-w-3xl mx-auto rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <FileCheck2 className="mx-auto h-10 w-10 text-slate-300" />
        <h2 className="mt-3 text-base font-bold text-slate-900">No PCB Analysis Available</h2>
        <p className="mt-1 text-xs text-slate-500">Upload PCB design files first to run geometry analysis.</p>
        <button
          onClick={() => setActiveSection('upload')}
          className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          Go to File Upload
        </button>
      </div>
    );
  }

  const report = currentProject.analysis;
  const profile =
    machineProfiles.find((p) => p.id === currentProject.machine_profile_id) || machineProfiles[0];
  const fitsWorkspace =
    profile &&
    report.pcb_width <= profile.work_area_x &&
    report.pcb_height <= profile.work_area_y;

  const handleNormalize = async () => {
    try {
      const updated = await api.normalizeOrigin(currentProject.id, 0, 0);
      setCurrentProjectData(updated);
      notify('success', 'Origin Normalized', 'PCB shifted so bottom-left starts at (0, 0) mm.');
    } catch (err: any) {
      notify('error', 'Failed to normalize', err.message);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h1 className="text-lg font-bold text-slate-900">PCB Intelligence & Analysis Report</h1>
          <p className="text-xs text-slate-500">
            Source Formats: {report.source_formats.map((s) => s.toUpperCase()).join(', ') || 'None'} · Deterministic
            extraction without fabricated geometry
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={`/api/projects/${currentProject.id}/export/report`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Report (.md)</span>
          </a>
          <button
            onClick={() => setActiveSection('editor')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <PenTool className="h-3.5 w-3.5" />
            <span>Inspect in Editor</span>
          </button>
          <button
            onClick={() => setActiveSection('toolpath')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Route className="h-3.5 w-3.5" />
            <span>Generate Toolpaths</span>
          </button>
        </div>
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'PCB Width', val: `${report.pcb_width.toFixed(2)} mm` },
          { label: 'PCB Height', val: `${report.pcb_height.toFixed(2)} mm` },
          { label: 'Board Area', val: `${report.pcb_area.toFixed(1)} mm²` },
          { label: 'Traces', val: String(report.trace_count) },
          { label: 'Pads', val: String(report.pad_count) },
          { label: 'Drill Holes', val: String(report.hole_count) },
        ].map((m) => (
          <div key={m.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{m.label}</div>
            <div className="mt-1.5 font-mono text-lg font-bold text-slate-900">{m.val}</div>
          </div>
        ))}
      </div>

      {/* Confidence & Workspace Fit */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Analysis Confidence & Complexity</h2>
            <span
              className={`rounded-full px-3 py-0.5 text-xs font-semibold ${
                report.confidence_level >= 0.85
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : report.confidence_level >= 0.65
                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                  : 'bg-red-50 text-red-700 border border-red-200'
              }`}
            >
              {Math.round(report.confidence_level * 100)}% · {report.confidence_label}
            </span>
          </div>

          <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full transition-all ${
                report.confidence_level >= 0.85
                  ? 'bg-emerald-500'
                  : report.confidence_level >= 0.65
                  ? 'bg-amber-500'
                  : 'bg-red-500'
              }`}
              style={{ width: `${Math.round(report.confidence_level * 100)}%` }}
            />
          </div>

          <div className="grid grid-cols-3 gap-3 text-xs pt-1">
            <div className="rounded-xl bg-slate-50 p-3 border border-slate-100">
              <div className="text-slate-400 text-[10px] uppercase">Layers</div>
              <div className="font-bold text-slate-800 mt-0.5">{report.layer_count}</div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 border border-slate-100">
              <div className="text-slate-400 text-[10px] uppercase">Board Outline</div>
              <div className={`font-bold mt-0.5 ${report.has_board_outline ? 'text-emerald-700' : 'text-amber-700'}`}>
                {report.has_board_outline ? 'Detected' : 'Missing'}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 border border-slate-100">
              <div className="text-slate-400 text-[10px] uppercase">Complexity</div>
              <div className="font-bold text-slate-800 mt-0.5">{report.estimated_complexity}</div>
            </div>
          </div>
        </div>

        {/* Machine Working Area Fit Check */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">CNC Machine Workspace Check</h2>
            {fitsWorkspace ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5" /> Fits Working Area
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700 border border-red-200">
                <AlertCircle className="h-3.5 w-3.5" /> Exceeds Working Area
              </span>
            )}
          </div>
          {profile && (
            <div className="text-xs text-slate-600 space-y-2">
              <p>
                Target Machine: <strong>{profile.name}</strong> ({profile.work_area_x} × {profile.work_area_y} mm)
              </p>
              <p>
                Detected PCB Size: <strong className="font-mono">{report.pcb_width.toFixed(2)} × {report.pcb_height.toFixed(2)} mm</strong>{' '}
                (Origin offset: {currentProject.geometry.min_x.toFixed(2)}, {currentProject.geometry.min_y.toFixed(2)} mm)
              </p>
              {!fitsWorkspace && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">
                  PCB dimensions exceed the selected machine working area. Use the PCB Editor to verify units/scale or
                  configure explicit scaling in the Toolpath Generator.
                </div>
              )}
              <div className="pt-1 flex gap-2">
                <button
                  onClick={handleNormalize}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span>Move PCB Origin to (0, 0)</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Errors, Missing Info, Recommendations */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-red-700 mb-3">
            <AlertCircle className="h-4 w-4" />
            <span>Detected Errors</span>
          </h3>
          {report.detected_errors.length === 0 ? (
            <p className="text-xs text-slate-500">No geometry errors detected.</p>
          ) : (
            <ul className="space-y-2 text-xs text-red-700 list-disc pl-4">
              {report.detected_errors.map((e, idx) => (
                <li key={idx}>{e}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-700 mb-3">
            <AlertTriangle className="h-4 w-4" />
            <span>Missing Information</span>
          </h3>
          {report.missing_information.length === 0 ? (
            <p className="text-xs text-slate-500">All essential manufacturing layers present.</p>
          ) : (
            <ul className="space-y-2 text-xs text-amber-800 list-disc pl-4">
              {report.missing_information.map((m, idx) => (
                <li key={idx}>{m}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-700 mb-3">
            <CheckCircle2 className="h-4 w-4" />
            <span>Engineering Recommendations</span>
          </h3>
          {report.recommendations.length === 0 ? (
            <p className="text-xs text-slate-500">Ready for toolpath generation.</p>
          ) : (
            <ul className="space-y-2 text-xs text-slate-700 list-disc pl-4">
              {report.recommendations.map((r, idx) => (
                <li key={idx}>{r}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
