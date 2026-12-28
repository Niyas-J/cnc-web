import React from 'react';
import { CheckCircle2, Cpu, FlaskConical, Usb } from 'lucide-react';
import { useCncStore } from '../../store/useCncStore';
import { WebSerialClient } from '../../hardware/webSerial';

export const ModeBanner: React.FC = () => {
  const { mode, setMode, telemetry, settings, connectHardware } = useCncStore();
  const serialSupported = WebSerialClient.isSupported();

  if (mode === 'demo') {
    return (
      <div className="rounded-2xl border border-amber-200/80 bg-amber-50/75 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2.5 text-amber-950">
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 font-semibold text-amber-800">
            <FlaskConical className="h-3.5 w-3.5" />
            DEMO MODE · SIMULATED
          </span>
          <span className="text-amber-900/85">
            Movements, D9 Servo ({settings.penUpAngle}° UP / {settings.penDownAngle}° DOWN), and Serial Monitor logs are simulated in software. No physical motors move.
          </span>
        </div>
        <button
          type="button"
          onClick={() => void setMode('hardware')}
          className="rounded-full bg-white border border-amber-300/80 px-3 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100/70 transition-colors"
        >
          Switch to Real Hardware →
        </button>
      </div>
    );
  }

  if (telemetry.portConnected) {
    return (
      <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/75 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2.5 text-emerald-950">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5" />
            REAL HARDWARE · LIVE USB ({settings.baudRate} BAUD)
          </span>
          <span className="text-emerald-900/85">
            {telemetry.portLabel} · Firmware {telemetry.firmwareVersion} · Servo D9 (UP {settings.penUpAngle}° / DOWN {settings.penDownAngle}°)
          </span>
        </div>
        <span className="font-mono text-[11px] text-emerald-700 font-medium">
          Direct Web Serial Active
        </span>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[#0071E3]/25 bg-[#0071E3]/[0.05] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-2.5 text-[#1D1D1F]">
        <span className="inline-flex items-center gap-1 rounded-full bg-[#0071E3]/15 px-2.5 py-0.5 font-semibold text-[#0071E3]">
          <Cpu className="h-3.5 w-3.5" />
          REAL HARDWARE MODE · DISCONNECTED
        </span>
        <span className="text-[#424245]">
          {serialSupported
            ? `Plug in your Arduino Nano via USB and click Connect (${settings.baudRate} baud).`
            : 'Web Serial API is unavailable in this browser. Use Chrome or Edge, or switch to Demo Mode.'}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void setMode('demo')}
          className="rounded-full bg-white border border-black/10 px-3 py-1 text-[11px] font-medium text-[#1D1D1F] hover:bg-black/[0.03] transition-colors"
        >
          Try Demo Mode
        </button>
        <button
          type="button"
          onClick={() => void connectHardware()}
          className="inline-flex items-center gap-1 rounded-full bg-[#0071E3] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#0077ED] transition-colors"
        >
          <Usb className="h-3 w-3" />
          Connect Arduino Nano
        </button>
      </div>
    </div>
  );
};
