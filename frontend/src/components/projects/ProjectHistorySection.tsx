import React, { useState } from 'react';
import { Copy, Download, Edit3, FolderOpen, History, Search, Trash2 } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { api } from '../../services/api';

export const ProjectHistorySection: React.FC = () => {
  const { projects, currentProject, selectProject, refreshProjects, setActiveSection, notify } = useStudioStore();
  const [query, setQuery] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const filtered = projects.filter(
    (p) =>
      p.name.toLowerCase().includes(query.toLowerCase()) ||
      (p.description || '').toLowerCase().includes(query.toLowerCase())
  );

  const handleRename = async (id: string) => {
    if (!renameText.trim()) return;
    try {
      await api.updateProject(id, { name: renameText.trim() });
      await refreshProjects();
      setRenamingId(null);
      notify('success', 'Project Renamed');
    } catch (err: any) {
      notify('error', 'Rename failed', err.message);
    }
  };

  const handleDuplicate = async (id: string) => {
    try {
      await api.duplicateProject(id);
      await refreshProjects();
      notify('success', 'Project Duplicated');
    } catch (err: any) {
      notify('error', 'Duplicate failed', err.message);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!window.confirm(`Delete project "${name}" and all its uploaded files?`)) return;
    try {
      await api.deleteProject(id);
      await refreshProjects();
      notify('info', 'Project Deleted', name);
    } catch (err: any) {
      notify('error', 'Delete failed', err.message);
    }
  };

  const downloadGcode = (gcode: string, name: string) => {
    const blob = new Blob([gcode], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name.replace(/\s+/g, '_')}.gcode`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
            <History className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Project History & Exports</h1>
            <p className="text-xs text-slate-500">Manage saved PCB projects, source files, geometry JSON, and reports.</p>
          </div>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter projects..."
            className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((p) => (
          <div
            key={p.id}
            className={`rounded-2xl border bg-white p-5 shadow-sm transition-all ${
              currentProject?.id === p.id ? 'border-emerald-400 ring-1 ring-emerald-200' : 'border-slate-200'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                {renamingId === p.id ? (
                  <div className="flex gap-2">
                    <input
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1 text-sm"
                    />
                    <button
                      onClick={() => handleRename(p.id)}
                      className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <h3 className="text-sm font-bold text-slate-900 truncate">{p.name}</h3>
                )}
                <p className="mt-0.5 text-xs text-slate-500 line-clamp-1">{p.description || 'No description'}</p>
              </div>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 capitalize">
                {p.status}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-xs border border-slate-100">
              <div>
                <div className="text-[10px] text-slate-400 uppercase">Size</div>
                <div className="font-mono font-semibold text-slate-800">
                  {p.pcb_width.toFixed(1)}×{p.pcb_height.toFixed(1)} mm
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400 uppercase">Layers</div>
                <div className="font-semibold text-slate-800">{p.layer_count}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400 uppercase">Confidence</div>
                <div className="font-semibold text-emerald-700">{Math.round((p.confidence || 0) * 100)}%</div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                onClick={async () => {
                  await selectProject(p.id);
                  setActiveSection('editor');
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Reopen</span>
              </button>
              <button
                onClick={() => {
                  setRenamingId(p.id);
                  setRenameText(p.name);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>Rename</span>
              </button>
              <button
                onClick={() => handleDuplicate(p.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Duplicate</span>
              </button>
              <a
                href={`/api/projects/${p.id}/export/report`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Report</span>
              </a>
              <a
                href={`/api/projects/${p.id}/export/geometry`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>JSON</span>
              </a>
              {p.last_gcode && (
                <button
                  onClick={() => downloadGcode(p.last_gcode, p.name)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>G-code</span>
                </button>
              )}
              <button
                onClick={() => handleDelete(p.id, p.name)}
                className="ml-auto inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
