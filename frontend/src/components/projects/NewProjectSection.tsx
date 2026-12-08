import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Cpu, FolderPlus } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { validateHardwareCombination } from '../../hardware/hal';

export const NewProjectSection: React.FC = () => {
  const { machineProfiles, createNewProject, setActiveSection, notify } = useStudioStore();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [profileId, setProfileId] = useState('arduino-nano-pen');
  const [submitting, setSubmitting] = useState(false);

  const selectedProfile = machineProfiles.find((p) => p.id === profileId) || machineProfiles[0];
  const hwCheck = selectedProfile ? validateHardwareCombination(selectedProfile) : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      notify('warning', 'Project name required', 'Enter a descriptive PCB project name.');
      return;
    }
    setSubmitting(true);
    try {
      await createNewProject(name.trim(), description.trim(), profileId);
      notify('success', 'Project Created', `"${name.trim()}" is ready for file upload.`);
      setActiveSection('upload');
    } catch (err: any) {
      notify('error', 'Failed to create project', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3 border-b border-slate-200 pb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
            <FolderPlus className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Create New PCB Project</h1>
            <p className="text-xs text-slate-500">
              Configure target CNC controller profile and project metadata before uploading PCB files.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Project Name *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Arduino Nano Motor Shield v1.2"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Description / Notes</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Copper weight, pen tip size, or target board notes..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">Target CNC Machine Profile</label>
            <div className="grid grid-cols-1 gap-3">
              {machineProfiles.map((prof) => {
                const active = prof.id === profileId;
                return (
                  <button
                    type="button"
                    key={prof.id}
                    onClick={() => setProfileId(prof.id)}
                    className={`rounded-xl border p-4 text-left transition-all ${
                      active
                        ? 'border-emerald-500 bg-emerald-50/50 ring-2 ring-emerald-100'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
                        <Cpu className={`h-4 w-4 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
                        <span>{prof.name}</span>
                      </div>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                        {prof.work_area_x} × {prof.work_area_y} mm
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-600">{prof.description}</p>
                    <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-500">
                      <span className="rounded bg-slate-100 px-2 py-0.5">Motors: {prof.motor_type}</span>
                      <span className="rounded bg-slate-100 px-2 py-0.5">Drivers: {prof.driver_type}</span>
                      <span className="rounded bg-slate-100 px-2 py-0.5">
                        Z-Control: {prof.z_control_mode === 'servo' ? 'Servo Pen UP/DOWN' : 'Linear Z Stepper'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {hwCheck && (hwCheck.errors.length > 0 || hwCheck.warnings.length > 0) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <span>Controller Protocol & Hardware Check</span>
              </div>
              {hwCheck.errors.map((err, i) => (
                <p key={i} className="text-red-700 font-semibold">{err}</p>
              ))}
              {hwCheck.warnings.map((w, i) => (
                <p key={i}>{w}</p>
              ))}
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{submitting ? 'Creating...' : 'Create Project & Upload PCB'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
