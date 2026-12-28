import React, { useEffect, useState } from 'react';
import { Check, RotateCcw, Sliders } from 'lucide-react';
import { useCncStore } from '../../store/useCncStore';
import type { MachineSettings } from '../../types/cnc';

export const SettingsPanel: React.FC = () => {
  const {
    mode,
    settings,
    telemetry,
    updateSettings,
    resetSettingsToDefault,
    setPenDown,
  } = useCncStore();

  const [draft, setDraft] = useState<MachineSettings>(settings);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const handleSave = (syncHardware: boolean) => {
    void updateSettings(draft, syncHardware);
  };

  return (
    <div className="apple-card rounded-3xl p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#F5F5F7] border border-black/[0.06] text-[#1D1D1F]">
            <Sliders className="h-3.5 w-3.5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[#1D1D1F]">
              Machine Movement &amp; Servo Settings
            </h2>
            <p className="text-[11px] text-[#86868B]">
              Calibrate kinematics, bed bounds, baud rate, and Servo Pin D9 angles
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void resetSettingsToDefault()}
          className="inline-flex items-center gap-1 rounded-full border border-black/10 bg-white px-3 py-1 text-[11px] font-medium text-[#6E6E73] hover:text-[#1D1D1F]"
        >
          <RotateCcw className="h-3 w-3" />
          <span>Defaults</span>
        </button>
      </div>

      {/* Servo Configuration Highlight Box (D9, PEN UP 50°, PEN DOWN 30°) */}
      <div className="rounded-2xl bg-[#F5F5F7] border border-black/[0.06] p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#1D1D1F]">
            Servo Configuration (Pin D9)
          </span>
          <span className="rounded-full bg-[#0071E3]/10 text-[#0071E3] px-2.5 py-0.5 font-mono text-[10px] font-semibold">
            Pin: {draft.servoPin}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[10px] font-medium text-[#6E6E73] mb-1">
              PEN UP Angle (°)
            </label>
            <div className="flex gap-1.5">
              <input
                type="number"
                min={0}
                max={180}
                value={draft.penUpAngle}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, penUpAngle: Number(e.target.value) }))
                }
                className="w-full rounded-xl bg-white border border-black/10 px-2.5 py-1.5 font-mono text-xs text-[#1D1D1F]"
              />
              <button
                type="button"
                onClick={() => {
                  void updateSettings({ penUpAngle: draft.penUpAngle }, true).then(() =>
                    setPenDown(false)
                  );
                }}
                className="rounded-xl bg-white border border-black/10 px-2.5 text-[11px] font-semibold text-[#1D1D1F] hover:bg-black/[0.04]"
              >
                Test
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-medium text-[#6E6E73] mb-1">
              PEN DOWN Angle (°)
            </label>
            <div className="flex gap-1.5">
              <input
                type="number"
                min={0}
                max={180}
                value={draft.penDownAngle}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, penDownAngle: Number(e.target.value) }))
                }
                className="w-full rounded-xl bg-white border border-black/10 px-2.5 py-1.5 font-mono text-xs text-[#1D1D1F]"
              />
              <button
                type="button"
                onClick={() => {
                  void updateSettings({ penDownAngle: draft.penDownAngle }, true).then(() =>
                    setPenDown(true)
                  );
                }}
                className="rounded-xl bg-white border border-black/10 px-2.5 text-[11px] font-semibold text-[#1D1D1F] hover:bg-black/[0.04]"
              >
                Test
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Kinematics & Movement Parameters */}
      <div className="grid grid-cols-2 gap-3 text-xs">
        <div>
          <label className="block text-[10px] font-medium text-[#86868B] mb-1">
            Work Area X (mm)
          </label>
          <input
            type="number"
            min={20}
            max={1000}
            value={draft.workAreaX}
            onChange={(e) => setDraft((d) => ({ ...d, workAreaX: Number(e.target.value) }))}
            className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.06] px-3 py-1.5 font-mono text-xs"
          />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-[#86868B] mb-1">
            Work Area Y (mm)
          </label>
          <input
            type="number"
            min={20}
            max={1000}
            value={draft.workAreaY}
            onChange={(e) => setDraft((d) => ({ ...d, workAreaY: Number(e.target.value) }))}
            className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.06] px-3 py-1.5 font-mono text-xs"
          />
        </div>

        <div>
          <label className="block text-[10px] font-medium text-[#86868B] mb-1">
            Draw Feed Rate (mm/min)
          </label>
          <input
            type="number"
            min={20}
            max={5000}
            step={20}
            value={draft.drawFeedRate}
            onChange={(e) => setDraft((d) => ({ ...d, drawFeedRate: Number(e.target.value) }))}
            className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.06] px-3 py-1.5 font-mono text-xs"
          />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-[#86868B] mb-1">
            Travel Speed (mm/min)
          </label>
          <input
            type="number"
            min={50}
            max={5000}
            step={50}
            value={draft.travelFeedRate}
            onChange={(e) => setDraft((d) => ({ ...d, travelFeedRate: Number(e.target.value) }))}
            className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.06] px-3 py-1.5 font-mono text-xs"
          />
        </div>

        <div>
          <label className="block text-[10px] font-medium text-[#86868B] mb-1">
            X Steps / mm
          </label>
          <input
            type="number"
            min={5}
            max={4000}
            value={draft.stepsPerMmX}
            onChange={(e) => setDraft((d) => ({ ...d, stepsPerMmX: Number(e.target.value) }))}
            className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.06] px-3 py-1.5 font-mono text-xs"
          />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-[#86868B] mb-1">
            Y Steps / mm
          </label>
          <input
            type="number"
            min={5}
            max={4000}
            value={draft.stepsPerMmY}
            onChange={(e) => setDraft((d) => ({ ...d, stepsPerMmY: Number(e.target.value) }))}
            className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.06] px-3 py-1.5 font-mono text-xs"
          />
        </div>

        <div>
          <label className="block text-[10px] font-medium text-[#86868B] mb-1">
            Acceleration (mm/s²)
          </label>
          <input
            type="number"
            min={2}
            max={500}
            value={draft.acceleration}
            onChange={(e) => setDraft((d) => ({ ...d, acceleration: Number(e.target.value) }))}
            className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.06] px-3 py-1.5 font-mono text-xs"
          />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-[#86868B] mb-1">
            Step Delay Floor (µs)
          </label>
          <input
            type="number"
            min={400}
            max={6000}
            step={100}
            value={draft.minStepDelayUs}
            onChange={(e) => setDraft((d) => ({ ...d, minStepDelayUs: Number(e.target.value) }))}
            className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.06] px-3 py-1.5 font-mono text-xs"
          />
        </div>

        <div>
          <label className="block text-[10px] font-medium text-[#86868B] mb-1">
            USB Serial Baud Rate
          </label>
          <select
            value={draft.baudRate}
            onChange={(e) => setDraft((d) => ({ ...d, baudRate: Number(e.target.value) }))}
            className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.06] px-3 py-1.5 font-mono text-xs"
          >
            <option value={115200}>115200 (Arduino Nano)</option>
            <option value={57600}>57600</option>
            <option value={9600}>9600</option>
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-medium text-[#86868B] mb-1">
            Demo Speed Multiplier
          </label>
          <select
            value={draft.demoSpeedMultiplier}
            onChange={(e) =>
              setDraft((d) => ({ ...d, demoSpeedMultiplier: Number(e.target.value) }))
            }
            className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.06] px-3 py-1.5 font-mono text-xs"
          >
            <option value={1}>1× Real-Time</option>
            <option value={2}>2× Fast</option>
            <option value={5}>5× Quick Preview</option>
            <option value={10}>10× Ultra Fast</option>
          </select>
        </div>
      </div>

      {/* Toggles */}
      <div className="space-y-2 text-xs">
        <label className="flex items-center justify-between rounded-2xl bg-[#F5F5F7] px-3.5 py-2.5 cursor-pointer">
          <span className="font-medium text-[#1D1D1F]">Enforce Work Area Bounds</span>
          <input
            type="checkbox"
            checked={draft.enforceBounds}
            onChange={(e) => setDraft((d) => ({ ...d, enforceBounds: e.target.checked }))}
            className="h-4 w-4 accent-[#0071E3]"
          />
        </label>
        <label className="flex items-center justify-between rounded-2xl bg-[#F5F5F7] px-3.5 py-2.5 cursor-pointer">
          <span className="font-medium text-[#1D1D1F]">Release Motor Coils When Idle</span>
          <input
            type="checkbox"
            checked={draft.autoReleaseIdle}
            onChange={(e) => setDraft((d) => ({ ...d, autoReleaseIdle: e.target.checked }))}
            className="h-4 w-4 accent-[#0071E3]"
          />
        </label>
      </div>

      {/* Apply / Sync Button */}
      <button
        type="button"
        onClick={() => handleSave(true)}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-[#1D1D1F] py-2.5 text-xs font-semibold text-white hover:bg-black/85 active:scale-[0.99] transition-all"
      >
        <Check className="h-3.5 w-3.5" />
        <span>
          {mode === 'hardware' && telemetry.portConnected
            ? 'Save & Sync Settings to Arduino Nano'
            : 'Apply Movement Settings'}
        </span>
      </button>
    </div>
  );
};
