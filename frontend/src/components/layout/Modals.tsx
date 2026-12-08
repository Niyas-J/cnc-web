import React from 'react';
import { CheckCircle2, Cpu, FileCode2, Layers, UploadCloud, X } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';

export const OnboardingModal: React.FC = () => {
  const { showOnboarding, setShowOnboarding, createNewProject, setActiveSection, notify } = useStudioStore();
  if (!showOnboarding) return null;

  const close = () => {
    localStorage.setItem('cnc_pcb_studio_onboarded', '1');
    setShowOnboarding(false);
  };

  const startWithSample = async () => {
    try {
      const proj = await createNewProject(
        '555 Timer Blinker (Sample)',
        'Built-in 50x36mm Gerber + Excellon sample project',
        'arduino-nano-pen'
      );
      const { api } = await import('../../services/api');
      const loaded = await api.loadSample(proj.id, '555_blinker_gerber');
      useStudioStore.getState().setCurrentProjectData(loaded);
      close();
      setActiveSection('analysis');
      notify('success', 'Sample PCB Loaded', '555 Timer Blinker Gerber & Excellon files parsed.');
    } catch (err: any) {
      notify('error', 'Failed to load sample', err.message);
    }
  };

  const steps = [
    { icon: UploadCloud, title: '1. Upload PCB Files', desc: 'Gerber ZIP, Excellon drills, SVG, DXF, PDF, PNG/JPG, or STL 3D projections.' },
    { icon: Layers, title: '2. Analyse & Inspect', desc: 'Verify dimensions, layer assignments, confidence level, and edit geometry on the 2D canvas.' },
    { icon: FileCode2, title: '3. Generate & Simulate', desc: 'Choose Pen Drawing, Isolation Milling, Drilling, or Outline and simulate in 2D/3D.' },
    { icon: Cpu, title: '4. Manufacture Safely', desc: 'Connect Arduino Nano / GRBL / ESP32 via Web Serial, confirm safety checks, and run.' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Welcome to CNC PCB Studio</h2>
            <p className="text-xs text-slate-500">Design. Analyse. Convert. Manufacture. — Open-Source Local CNC CAM</p>
          </div>
          <button onClick={close} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {steps.map((s) => {
              const Icon = s.icon;
              return (
                <div key={s.title} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-center gap-2 text-emerald-700 font-semibold text-sm">
                    <Icon className="h-4 w-4" />
                    <span>{s.title}</span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{s.desc}</p>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <strong>Hardware Safety Reminder:</strong> Our default Arduino Nano Pen Plotter profile uses a custom
            serial protocol (not GRBL) and ULN2003 driver boards. Never connect NEMA 17 bipolar motors to ULN2003 drivers.
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <button
            onClick={close}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Explore Dashboard
          </button>
          <button
            onClick={startWithSample}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>Load 555 Timer Sample PCB</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export const ShortcutsModal: React.FC = () => {
  const { showShortcuts, setShowShortcuts } = useStudioStore();
  if (!showShortcuts) return null;

  const items = [
    ['Ctrl + Z', 'Undo PCB geometry edit'],
    ['Ctrl + Y / Ctrl + Shift + Z', 'Redo PCB geometry edit'],
    ['F', 'Fit PCB to screen in Editor'],
    ['G', 'Toggle grid in PCB Editor'],
    ['Delete / Backspace', 'Delete selected trace/pad/hole in Editor'],
    ['Esc', 'Trigger Emergency Stop / Cancel active tool'],
    ['1 .. 9', 'Quick switch workspace sections'],
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">Keyboard Shortcuts</h3>
          <button onClick={() => setShowShortcuts(false)} className="text-slate-400 hover:text-slate-600">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 space-y-2.5">
          {items.map(([key, desc]) => (
            <div key={key} className="flex items-center justify-between text-xs">
              <span className="text-slate-600">{desc}</span>
              <kbd className="rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
                {key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
