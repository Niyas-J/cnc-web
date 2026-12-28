import React, { useState } from 'react';
import { X } from 'lucide-react';
import { TopBar } from './components/cnc/TopBar';
import { ModeBanner } from './components/cnc/ModeBanner';
import { StatusTelemetryBar } from './components/cnc/StatusTelemetryBar';
import { AxisControlPanel } from './components/cnc/AxisControlPanel';
import { PreviewCanvas } from './components/cnc/PreviewCanvas';
import { GcodePanel } from './components/cnc/GcodePanel';
import { SerialMonitorPanel } from './components/cnc/SerialMonitorPanel';
import { SettingsPanel } from './components/cnc/SettingsPanel';
import { FirmwareModal } from './components/cnc/FirmwareModal';
import { useCncStore } from './store/useCncStore';

export function App() {
  const { toasts, dismissToast } = useCncStore();
  const [firmwareOpen, setFirmwareOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] flex flex-col">
      <TopBar onOpenFirmware={() => setFirmwareOpen(true)} />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 sm:px-6 py-5 space-y-5">
        <ModeBanner />
        <StatusTelemetryBar />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Directional Controls + Settings */}
          <div className="lg:col-span-4 space-y-5">
            <AxisControlPanel />
            <SettingsPanel />
          </div>

          {/* Right Column: Real-Time 2D Drawing Preview + G-Code Upload + Live Serial Monitor */}
          <div className="lg:col-span-8 space-y-5">
            <PreviewCanvas />
            <GcodePanel />
            <SerialMonitorPanel />
          </div>
        </div>
      </main>

      <FirmwareModal open={firmwareOpen} onClose={() => setFirmwareOpen(false)} />

      {/* Apple-style Floating Toasts */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="apple-glass rounded-2xl border border-black/[0.08] shadow-lg px-4 py-3 flex items-start gap-3"
          >
            <span
              className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
                t.type === 'error'
                  ? 'bg-[#FF3B30]'
                  : t.type === 'warning'
                  ? 'bg-amber-500'
                  : t.type === 'success'
                  ? 'bg-[#34C759]'
                  : 'bg-[#0071E3]'
              }`}
            />
            <div className="flex-1 text-xs">
              <div className="font-semibold text-[#1D1D1F]">{t.title}</div>
              {t.detail && <div className="mt-0.5 text-[#6E6E73]">{t.detail}</div>}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="text-[#86868B] hover:text-[#1D1D1F]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
