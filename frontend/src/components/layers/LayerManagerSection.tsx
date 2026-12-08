import React from 'react';
import { Eye, EyeOff, Layers } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { api } from '../../services/api';
import type { LayerRole } from '../../types/pcb';

const ROLES: LayerRole[] = [
  'top_copper',
  'bottom_copper',
  'top_soldermask',
  'bottom_soldermask',
  'top_silkscreen',
  'bottom_silkscreen',
  'board_outline',
  'drill',
  'vector_art',
  'image_trace',
  'stl_projection',
  'unknown',
];

export const LayerManagerSection: React.FC = () => {
  const { currentProject, setCurrentProjectData, setActiveSection, notify } = useStudioStore();

  if (!currentProject || !currentProject.geometry?.layers?.length) {
    return (
      <div className="max-w-3xl mx-auto rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <Layers className="mx-auto h-10 w-10 text-slate-300" />
        <h2 className="mt-3 text-base font-bold text-slate-900">No PCB Layers Loaded</h2>
        <p className="mt-1 text-xs text-slate-500">Upload Gerber, Drill, SVG, DXF, PDF, or Image files to manage layers.</p>
        <button
          onClick={() => setActiveSection('upload')}
          className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          Upload PCB Files
        </button>
      </div>
    );
  }

  const layers = currentProject.geometry.layers;

  const patchLayer = async (layerId: string, patch: { visible?: boolean; color?: string; role?: string }) => {
    try {
      const updated = await api.updateLayer(currentProject.id, layerId, patch);
      setCurrentProjectData(updated);
    } catch (err: any) {
      notify('error', 'Layer update failed', err.message);
    }
  };

  const quickToggle = async (mode: 'all' | 'copper' | 'outline') => {
    try {
      const nextGeom = {
        ...currentProject.geometry,
        layers: layers.map((l) => ({
          ...l,
          visible:
            mode === 'all'
              ? true
              : mode === 'copper'
              ? l.role.includes('copper') || l.role === 'image_trace' || l.role === 'vector_art'
              : l.role === 'board_outline',
        })),
      };
      const updated = await api.updateProject(currentProject.id, { geometry: nextGeom });
      setCurrentProjectData(updated);
    } catch (err: any) {
      notify('error', 'Failed to toggle layers', err.message);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h1 className="text-lg font-bold text-slate-900">PCB Layer Stack Manager</h1>
          <p className="text-xs text-slate-500">
            Control layer visibility, colors, and manufacturing role assignments.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => quickToggle('all')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Show All
          </button>
          <button
            onClick={() => quickToggle('copper')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Copper Only
          </button>
          <button
            onClick={() => quickToggle('outline')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Outline Only
          </button>
          <button
            onClick={() => setActiveSection('editor')}
            className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Open in PCB Editor
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3">
        {layers.map((layer) => (
          <div
            key={layer.id}
            className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="flex items-center gap-3 min-w-[220px]">
              <button
                onClick={() => patchLayer(layer.id, { visible: !layer.visible })}
                className={`rounded-lg border p-2 transition-colors ${
                  layer.visible
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-slate-100 text-slate-400'
                }`}
                title={layer.visible ? 'Hide Layer' : 'Show Layer'}
              >
                {layer.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              </button>

              <input
                type="color"
                value={layer.color}
                onChange={(e) => patchLayer(layer.id, { color: e.target.value })}
                className="h-8 w-8 cursor-pointer rounded border border-slate-300 bg-transparent p-0.5"
                title="Change layer color"
              />

              <div>
                <div className="text-sm font-bold text-slate-900">{layer.name}</div>
                <div className="text-[11px] text-slate-500">
                  Format: <span className="font-mono uppercase">{layer.source_format}</span> · Confidence:{' '}
                  {Math.round(layer.confidence * 100)}%
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div className="flex gap-2 font-mono text-[11px] text-slate-600">
                <span className="rounded bg-slate-100 px-2 py-1">{layer.trace_count} traces</span>
                <span className="rounded bg-slate-100 px-2 py-1">{layer.pad_count} pads</span>
                <span className="rounded bg-slate-100 px-2 py-1">{layer.hole_count} holes</span>
                <span className="rounded bg-slate-100 px-2 py-1">{layer.outline_count} outlines</span>
              </div>

              <select
                value={layer.role}
                onChange={(e) => patchLayer(layer.id, { role: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
