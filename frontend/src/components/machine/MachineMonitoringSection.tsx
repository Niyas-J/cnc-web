import React, { useState } from 'react';
import { Activity, Send, Terminal } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { sharedSerialClient } from '../../hardware/hal';
import { sharedBridgeClient } from '../../hardware/bridgeClient';
import { sendFirebaseCommand } from '../../services/firebaseSync';

export const MachineMonitoringSection: React.FC = () => {
  const { telemetry, serialLogs, addSerialLog, clearSerialLogs, notify } = useStudioStore();
  const [cmdInput, setCmdInput] = useState('');

  const handleSendManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmdInput.trim()) return;
    const cmd = cmdInput.trim();
    setCmdInput('');
    addSerialLog('tx', cmd);
    if (telemetry.connectionMode === 'web_serial') {
      try {
        const resp = await sharedSerialClient.sendCommand(cmd, true, 5000);
        addSerialLog('rx', resp);
      } catch (err: any) {
        addSerialLog('sys', err.message);
        notify('error', 'Serial send failed', err.message);
      }
    } else if (telemetry.connectionMode === 'local_bridge') {
      try {
        const resp = await sharedBridgeClient.sendCommand(cmd, 8000);
        addSerialLog('rx', resp);
      } catch (err: any) {
        addSerialLog('sys', err.message);
        notify('error', 'Bridge send failed', err.message);
      }
    } else if (telemetry.connectionMode === 'firebase_remote') {
      const fbUrl = localStorage.getItem('cnc_fb_url') || '';
      const fbDev = localStorage.getItem('cnc_fb_dev') || 'nano-cnc-1';
      const fbTok = localStorage.getItem('cnc_fb_tok') || '';
      if (!fbUrl) {
        addSerialLog('sys', 'Firebase URL missing.');
        return;
      }
      try {
        await sendFirebaseCommand({ databaseUrl: fbUrl, deviceId: fbDev, authToken: fbTok }, cmd);
        addSerialLog('rx', 'QUEUED -> Firebase RTDB');
      } catch (err: any) {
        addSerialLog('sys', err.message);
        notify('error', 'Firebase send failed', err.message);
      }
    } else if (telemetry.connectionMode === 'virtual_sim') {
      addSerialLog('rx', `OK (${cmd})`);
    } else {
      addSerialLog('sys', 'Not connected to any controller.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Real-Time Machine Monitoring</h1>
            <p className="text-xs text-slate-500">Live position telemetry, job progress, and serial protocol console.</p>
          </div>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-xs font-bold ${
            telemetry.status === 'RUNNING'
              ? 'bg-emerald-100 text-emerald-800'
              : telemetry.status === 'ESTOP' || telemetry.status === 'ALARM'
              ? 'bg-red-100 text-red-800'
              : 'bg-slate-100 text-slate-700'
          }`}
        >
          {telemetry.status}
        </span>
      </div>

      {/* Telemetry Readouts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        {[
          { label: 'X Position', val: `${telemetry.x.toFixed(2)} mm` },
          { label: 'Y Position', val: `${telemetry.y.toFixed(2)} mm` },
          { label: 'Z / Servo', val: `${telemetry.z.toFixed(1)} mm (${telemetry.servoAngle}°)` },
          { label: 'Connection', val: telemetry.connectionMode.replace('_', ' ').toUpperCase() },
          { label: 'Elapsed Time', val: `${telemetry.elapsedSec} s` },
          { label: 'Est. Remaining', val: `${telemetry.estimatedRemainingSec} s` },
        ].map((item) => (
          <div key={item.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-[10px] font-semibold uppercase text-slate-400">{item.label}</div>
            <div className="mt-1 font-mono text-sm font-bold text-slate-900 truncate">{item.val}</div>
          </div>
        ))}
      </div>

      {/* Job Progress Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between text-xs">
          <div>
            <span className="font-semibold text-slate-500">Current Operation: </span>
            <span className="font-bold text-slate-900">{telemetry.currentOperation}</span>
          </div>
          <span className="font-mono font-bold text-emerald-700">
            {telemetry.progressPercent}% ({telemetry.currentLine} / {telemetry.totalLines} lines)
          </span>
        </div>
        <div className="h-3 w-full rounded-full bg-slate-100 overflow-hidden">
          <div
            className="h-full bg-emerald-600 transition-all duration-200"
            style={{ width: `${telemetry.progressPercent}%` }}
          />
        </div>
      </div>

      {/* Serial Console */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Terminal className="h-4 w-4 text-emerald-600" />
            <span>Controller Serial Console</span>
          </div>
          <button
            onClick={clearSerialLogs}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            Clear Log
          </button>
        </div>

        <div className="h-64 overflow-y-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] space-y-1">
          {serialLogs.length === 0 ? (
            <div className="text-slate-500">No serial traffic yet. Connect a controller or run a simulation.</div>
          ) : (
            serialLogs.map((log) => (
              <div key={log.id} className="flex gap-2">
                <span className="text-slate-500 shrink-0">[{log.ts}]</span>
                <span
                  className={`font-bold shrink-0 ${
                    log.dir === 'tx' ? 'text-sky-400' : log.dir === 'rx' ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {log.dir.toUpperCase()}
                </span>
                <span className="text-slate-200 break-all">{log.text}</span>
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleSendManual} className="flex gap-2">
          <input
            type="text"
            value={cmdInput}
            onChange={(e) => setCmdInput(e.target.value)}
            placeholder="Send manual command (e.g., STATUS, PEN UP, HOME, ? or G0 X10 Y10)..."
            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-xs focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Send className="h-3.5 w-3.5" />
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
};
