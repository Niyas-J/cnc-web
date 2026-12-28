import React, { useEffect, useRef, useState } from 'react';
import { Download, Send, Terminal, Trash2 } from 'lucide-react';
import { useCncStore } from '../../store/useCncStore';

const QUICK_COMMANDS = ['PING', 'STATUS', 'PENUP', 'PENDOWN', 'HOME', 'ORIGIN', 'RESET'];

export const SerialMonitorPanel: React.FC = () => {
  const {
    mode,
    telemetry,
    settings,
    serialLogs,
    sendManualSerial,
    clearSerialLogs,
  } = useCncStore();

  const [cmd, setCmd] = useState('');
  const [filter, setFilter] = useState<'all' | 'tx' | 'rx' | 'sys'>('all');
  const [autoScroll, setAutoScroll] = useState(true);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const visibleLogs =
    filter === 'all' ? serialLogs : serialLogs.filter((l) => l.dir === filter);

  useEffect(() => {
    if (!autoScroll || !scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [visibleLogs.length, autoScroll]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmd.trim()) return;
    void sendManualSerial(cmd);
    setCmd('');
  };

  const handleExportLog = () => {
    const text = serialLogs
      .map(
        (l) =>
          `[${l.ts}] [${l.mode === 'demo' ? 'SIM' : 'USB'}] ${l.dir.toUpperCase()}: ${l.text}`
      )
      .join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cnc-serial-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="apple-card rounded-3xl p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#1D1D1F] text-white">
            <Terminal className="h-3.5 w-3.5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#1D1D1F]">
                Live Serial Monitor
              </h2>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  mode === 'demo'
                    ? 'bg-amber-100 text-amber-800'
                    : telemetry.portConnected
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-zinc-100 text-zinc-600'
                }`}
              >
                {mode === 'demo'
                  ? 'SIMULATED STREAM'
                  : telemetry.portConnected
                  ? `USB ${settings.baudRate} BAUD`
                  : 'DISCONNECTED'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex rounded-full bg-[#F5F5F7] p-0.5 border border-black/[0.04] text-[10px] font-semibold">
            {(['all', 'tx', 'rx', 'sys'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded-full px-2.5 py-1 uppercase transition-colors ${
                  filter === f
                    ? 'bg-white text-[#1D1D1F] shadow-sm'
                    : 'text-[#86868B] hover:text-[#1D1D1F]'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setAutoScroll((v) => !v)}
            className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${
              autoScroll
                ? 'border-[#0071E3]/30 bg-[#0071E3]/10 text-[#0071E3]'
                : 'border-black/10 bg-white text-[#6E6E73]'
            }`}
          >
            Auto-Scroll
          </button>

          <button
            type="button"
            onClick={handleExportLog}
            title="Download Serial Log"
            className="rounded-full border border-black/10 bg-white p-1.5 text-[#6E6E73] hover:text-[#1D1D1F]"
          >
            <Download className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={clearSerialLogs}
            title="Clear Serial Monitor"
            className="rounded-full border border-black/10 bg-white p-1.5 text-[#6E6E73] hover:text-rose-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Quick Protocol Commands */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-medium text-[#86868B] mr-1">Quick Send:</span>
        {QUICK_COMMANDS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => void sendManualSerial(q)}
            className="rounded-full bg-[#F5F5F7] border border-black/[0.05] px-2.5 py-1 font-mono text-[10px] font-semibold text-[#1D1D1F] hover:bg-[#0071E3]/10 hover:text-[#0071E3] transition-colors"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Log Viewport */}
      <div
        ref={scrollRef}
        className="h-56 overflow-y-auto rounded-2xl bg-[#161618] p-3.5 font-mono text-[11px] space-y-1.5"
      >
        {visibleLogs.length === 0 ? (
          <div className="text-zinc-500">No matching serial log entries.</div>
        ) : (
          visibleLogs.map((log) => (
            <div key={log.id} className="flex items-start gap-2 leading-relaxed">
              <span className="text-zinc-500 shrink-0 tabular-nums">{log.ts}</span>
              <span
                className={`shrink-0 rounded px-1.5 py-0.2 text-[9px] font-semibold ${
                  log.mode === 'demo'
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {log.mode === 'demo' ? 'SIM' : 'USB'}
              </span>
              <span
                className={`shrink-0 font-bold uppercase w-7 ${
                  log.dir === 'tx'
                    ? 'text-sky-400'
                    : log.dir === 'rx'
                    ? 'text-emerald-400'
                    : 'text-zinc-400'
                }`}
              >
                {log.dir}
              </span>
              <span className="text-zinc-200 break-all">{log.text}</span>
            </div>
          ))
        )}
      </div>

      {/* Command Input */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          type="text"
          value={cmd}
          onChange={(e) => setCmd(e.target.value)}
          placeholder={
            mode === 'demo'
              ? 'Send simulated command (e.g., MOVE X25 Y25 F400, PENUP, PENDOWN, STATUS)...'
              : 'Send command to Arduino Nano at 115200 baud (e.g., STATUS, PENUP, MOVE X10 Y10)...'
          }
          className="flex-1 rounded-full bg-[#F5F5F7] border border-black/[0.08] px-4 py-2 font-mono text-xs text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-full bg-[#1D1D1F] px-4 py-2 text-xs font-semibold text-white hover:bg-black/80 active:scale-[0.98] transition-all"
        >
          <Send className="h-3.5 w-3.5" />
          <span>Send</span>
        </button>
      </form>
    </div>
  );
};
