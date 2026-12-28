import React from 'react';
import { Code2, Cpu, PlugZap, Radio, Unplug, Usb } from 'lucide-react';
import { useCncStore } from '../../store/useCncStore';
import { WebSerialClient } from '../../hardware/webSerial';

interface TopBarProps {
  onOpenFirmware: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onOpenFirmware }) => {
  const {
    mode,
    setMode,
    telemetry,
    settings,
    connectHardware,
    disconnectHardware,
  } = useCncStore();

  const statusConfig: Record<
    string,
    { bg: string; text: string; dot: string; label: string }
  > = {
    DISCONNECTED: {
      bg: 'bg-zinc-100 border-zinc-200',
      text: 'text-zinc-600',
      dot: 'bg-zinc-400',
      label: 'Disconnected',
    },
    CONNECTING: {
      bg: 'bg-sky-50 border-sky-200',
      text: 'text-sky-700',
      dot: 'bg-sky-500 animate-pulse',
      label: 'Connecting...',
    },
    IDLE: {
      bg: 'bg-emerald-50 border-emerald-200',
      text: 'text-emerald-700',
      dot: 'bg-emerald-500',
      label: mode === 'demo' ? 'Sim Ready' : 'Ready',
    },
    RUNNING: {
      bg: 'bg-[#0071E3]/10 border-[#0071E3]/25',
      text: 'text-[#0071E3]',
      dot: 'bg-[#0071E3] animate-pulse',
      label: mode === 'demo' ? 'Simulating' : 'Running',
    },
    PAUSED: {
      bg: 'bg-amber-50 border-amber-200',
      text: 'text-amber-700',
      dot: 'bg-amber-500',
      label: 'Paused',
    },
    HOMING: {
      bg: 'bg-indigo-50 border-indigo-200',
      text: 'text-indigo-700',
      dot: 'bg-indigo-500 animate-pulse',
      label: 'Homing',
    },
    STOPPED: {
      bg: 'bg-rose-50 border-rose-200',
      text: 'text-rose-700',
      dot: 'bg-rose-500',
      label: 'Stopped',
    },
    ERROR: {
      bg: 'bg-rose-50 border-rose-200',
      text: 'text-rose-700',
      dot: 'bg-rose-500',
      label: 'Error',
    },
  };

  const st = statusConfig[telemetry.status] ?? statusConfig.IDLE;
  const serialSupported = WebSerialClient.isSupported();

  return (
    <header className="sticky top-0 z-40 apple-glass border-b border-black/[0.06]">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        {/* Brand */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1D1D1F] text-white shadow-sm">
            <Cpu className="h-[18px] w-[18px]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-[15px] font-semibold tracking-tight text-[#1D1D1F] truncate">
                CNC Studio
              </h1>
              <span className="hidden md:inline-flex items-center rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] font-medium text-[#6E6E73]">
                Nano · {settings.baudRate} baud · D9 ({settings.penUpAngle}°/{settings.penDownAngle}°)
              </span>
            </div>
            <p className="text-[11px] text-[#86868B] truncate hidden sm:block">
              Precision 2-Axis Plotter &amp; Web Serial Controller
            </p>
          </div>
        </div>

        {/* Mode Switcher: DEMO MODE vs REAL HARDWARE MODE */}
        <div
          role="tablist"
          aria-label="Operating Mode"
          className="flex items-center rounded-full bg-black/[0.06] p-1 border border-black/[0.04]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'demo'}
            onClick={() => void setMode('demo')}
            className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
              mode === 'demo'
                ? 'bg-white text-[#1D1D1F] shadow-sm'
                : 'text-[#6E6E73] hover:text-[#1D1D1F]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                mode === 'demo' ? 'bg-amber-500' : 'bg-zinc-400'
              }`}
            />
            <span>Demo Mode</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'hardware'}
            onClick={() => void setMode('hardware')}
            className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
              mode === 'hardware'
                ? 'bg-white text-[#1D1D1F] shadow-sm'
                : 'text-[#6E6E73] hover:text-[#1D1D1F]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                telemetry.portConnected
                  ? 'bg-emerald-500'
                  : mode === 'hardware'
                  ? 'bg-[#0071E3]'
                  : 'bg-zinc-400'
              }`}
            />
            <span>Real Hardware</span>
          </button>
        </div>

        {/* Right Actions: USB Serial Connect + Live Status + Firmware */}
        <div className="flex items-center gap-2">
          {/* Status Pill */}
          <div
            className={`hidden sm:inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${st.bg} ${st.text}`}
          >
            <span className={`h-2 w-2 rounded-full ${st.dot}`} />
            <span>{st.label}</span>
          </div>

          {/* USB Serial Connection */}
          {!telemetry.portConnected ? (
            <button
              type="button"
              onClick={() => void connectHardware()}
              disabled={telemetry.status === 'CONNECTING'}
              title={
                serialSupported
                  ? `Connect Arduino Nano via USB Serial (${settings.baudRate} baud)`
                  : 'Web Serial API requires Chrome or Edge'
              }
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#0077ED] active:scale-[0.98] transition-all disabled:opacity-50"
            >
              <Usb className="h-3.5 w-3.5" />
              <span className="hidden md:inline">
                {telemetry.status === 'CONNECTING'
                  ? 'Connecting...'
                  : `Connect Nano (${settings.baudRate})`}
              </span>
              <span className="md:hidden">Connect</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <div className="hidden lg:inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-medium text-emerald-800">
                <Radio className="h-3.5 w-3.5 text-emerald-600" />
                <span className="max-w-[170px] truncate">{telemetry.portLabel}</span>
              </div>
              <button
                type="button"
                onClick={() => void disconnectHardware()}
                title="Disconnect USB Serial"
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors"
              >
                <Unplug className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Disconnect</span>
              </button>
            </div>
          )}

          {/* Firmware Modal Trigger */}
          <button
            type="button"
            onClick={onOpenFirmware}
            title="View & Download Arduino Nano Firmware (.ino)"
            className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-xs font-medium text-[#1D1D1F] hover:bg-black/[0.03] transition-colors"
          >
            <Code2 className="h-3.5 w-3.5 text-[#6E6E73]" />
            <span className="hidden lg:inline">Nano Sketch</span>
          </button>
        </div>
      </div>
    </header>
  );
};

// Re-export PlugZap check if needed elsewhere
export { PlugZap };
