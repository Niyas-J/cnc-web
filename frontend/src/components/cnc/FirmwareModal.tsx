import React, { useEffect, useState } from 'react';
import { Check, Copy, Cpu, Download, X } from 'lucide-react';

interface FirmwareModalProps {
  open: boolean;
  onClose: () => void;
}

export const FirmwareModal: React.FC<FirmwareModalProps> = ({ open, onClose }) => {
  const [source, setSource] = useState<string>('Loading Arduino Nano firmware...');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    fetch('/firmware/cnc_pcb_nano.ino')
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error('Failed to load sketch'))))
      .then((txt) => setSource(txt))
      .catch(() => setSource('// Firmware available at firmware/cnc_pcb_nano/cnc_pcb_nano.ino'));
  }, [open]);

  if (!open) return null;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(source);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30 backdrop-blur-sm">
      <div className="apple-card w-full max-w-3xl rounded-3xl overflow-hidden flex flex-col max-h-[88vh] bg-white">
        <div className="flex items-center justify-between px-6 py-4 border-b border-black/[0.06]">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0071E3]/10 text-[#0071E3]">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#1D1D1F]">
                Arduino Nano Firmware (115200 baud · Servo Pin D9)
              </h3>
              <p className="text-[11px] text-[#86868B]">
                Configured for PEN UP: 50° and PEN DOWN: 30°
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[#86868B] hover:bg-black/[0.05] hover:text-[#1D1D1F]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4 text-xs">
          {/* Wiring & Servo Reference */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="rounded-2xl bg-[#F5F5F7] p-3">
              <div className="text-[10px] font-semibold uppercase text-[#86868B]">
                X / Y Steppers
              </div>
              <div className="mt-1 font-mono text-[11px] text-[#1D1D1F]">
                X: D2, D3, D4, D5
                <br />
                Y: D6, D7, D8, D10
              </div>
            </div>
            <div className="rounded-2xl bg-[#0071E3]/[0.06] border border-[#0071E3]/20 p-3">
              <div className="text-[10px] font-semibold uppercase text-[#0071E3]">
                Servo Pin D9
              </div>
              <div className="mt-1 font-mono text-[11px] font-semibold text-[#1D1D1F]">
                PEN UP: 50°
                <br />
                PEN DOWN: 30°
              </div>
            </div>
            <div className="rounded-2xl bg-[#F5F5F7] p-3">
              <div className="text-[10px] font-semibold uppercase text-[#86868B]">
                Serial Port
              </div>
              <div className="mt-1 font-mono text-[11px] text-[#1D1D1F]">
                Baud: 115200
                <br />
                Protocol: CNC_NANO_V2
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[#6E6E73]">
              Upload via Arduino IDE (ATmega328P / Old Bootloader), close IDE Serial Monitor, then click Connect Nano.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.03]"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy Code'}</span>
              </button>
              <a
                href="/firmware/cnc_pcb_nano.ino"
                download="cnc_pcb_nano.ino"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0077ED]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download .ino</span>
              </a>
            </div>
          </div>

          <pre className="rounded-2xl bg-[#161618] text-zinc-200 p-4 font-mono text-[11px] overflow-x-auto max-h-80 leading-relaxed">
            {source}
          </pre>
        </div>
      </div>
    </div>
  );
};
