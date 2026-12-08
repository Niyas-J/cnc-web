import React, { useState } from 'react';
import { Cpu, Download, Save, Settings } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { api } from '../../services/api';
import type { MachineProfile } from '../../types/pcb';

export const SettingsSection: React.FC = () => {
  const { machineProfiles, settings, notify } = useStudioStore();
  const [editingProfile, setEditingProfile] = useState<MachineProfile | null>(
    machineProfiles[0] || null
  );
  const [localSettings, setLocalSettings] = useState(settings);

  const handleSaveProfile = async () => {
    if (!editingProfile) return;
    try {
      await api.saveMachineProfile(editingProfile);
      const updated = await api.listMachineProfiles();
      useStudioStore.setState({ machineProfiles: updated });
      notify('success', 'Machine Profile Saved', editingProfile.name);
    } catch (err: any) {
      notify('error', 'Failed to save profile', err.message);
    }
  };

  const handleSaveSettings = async () => {
    try {
      const updated = await api.updateSettings(localSettings);
      useStudioStore.setState({ settings: updated });
      notify('success', 'Studio Settings Updated');
    } catch (err: any) {
      notify('error', 'Failed to update settings', err.message);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
            <Settings className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Machine Profiles & Studio Settings</h1>
            <p className="text-xs text-slate-500">
              Configure CNC working areas, stepper/driver definitions, servo angles, and download Nano firmware.
            </p>
          </div>
        </div>
        <a
          href="/api/firmware/nano"
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          <Download className="h-4 w-4" />
          <span>Download Arduino Nano Firmware (.ino)</span>
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Profile Selector & Editor */}
        <div className="lg:col-span-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Cpu className="h-4 w-4 text-emerald-600" />
              <span>CNC Controller Profiles</span>
            </h2>
            <select
              value={editingProfile?.id || ''}
              onChange={(e) =>
                setEditingProfile(machineProfiles.find((p) => p.id === e.target.value) || null)
              }
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
            >
              {machineProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {editingProfile && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Profile Name</label>
                <input
                  value={editingProfile.name}
                  onChange={(e) => setEditingProfile({ ...editingProfile, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Work Area X (mm)</label>
                <input
                  type="number"
                  value={editingProfile.work_area_x}
                  onChange={(e) =>
                    setEditingProfile({ ...editingProfile, work_area_x: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Work Area Y (mm)</label>
                <input
                  type="number"
                  value={editingProfile.work_area_y}
                  onChange={(e) =>
                    setEditingProfile({ ...editingProfile, work_area_y: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Stepper Motor Type</label>
                <input
                  value={editingProfile.motor_type}
                  onChange={(e) =>
                    setEditingProfile({ ...editingProfile, motor_type: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Driver Board</label>
                <input
                  value={editingProfile.driver_type}
                  onChange={(e) =>
                    setEditingProfile({ ...editingProfile, driver_type: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Servo Pen UP Angle (°)</label>
                <input
                  type="number"
                  value={editingProfile.servo_pen_up_angle}
                  onChange={(e) =>
                    setEditingProfile({ ...editingProfile, servo_pen_up_angle: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Servo Pen DOWN Angle (°)</label>
                <input
                  type="number"
                  value={editingProfile.servo_pen_down_angle}
                  onChange={(e) =>
                    setEditingProfile({ ...editingProfile, servo_pen_down_angle: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div className="sm:col-span-2 flex justify-end pt-2">
                <button
                  onClick={handleSaveProfile}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Save Machine Profile</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Global Studio Preferences */}
        <div className="lg:col-span-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-900">Studio Preferences</h2>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Default Units</label>
              <select
                value={localSettings.default_units || 'mm'}
                onChange={(e) => setLocalSettings({ ...localSettings, default_units: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              >
                <option value="mm">Millimeters (mm)</option>
                <option value="inch">Inches (in)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Editor Grid Spacing (mm)</label>
              <input
                type="number"
                value={localSettings.grid_spacing_mm || 5}
                onChange={(e) =>
                  setLocalSettings({ ...localSettings, grid_spacing_mm: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <label className="flex items-center gap-2 font-medium text-slate-700 pt-1">
              <input
                type="checkbox"
                checked={Boolean(localSettings.safety_confirm_required)}
                onChange={(e) =>
                  setLocalSettings({ ...localSettings, safety_confirm_required: e.target.checked })
                }
                className="accent-emerald-600"
              />
              <span>Require pre-job safety checklist</span>
            </label>
            <button
              onClick={handleSaveSettings}
              className="w-full rounded-xl border border-slate-300 bg-slate-900 py-2 font-semibold text-white hover:bg-slate-800"
            >
              Save Preferences
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
