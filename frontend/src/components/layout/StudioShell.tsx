import React from 'react';
import {
  Activity,
  AlertOctagon,
  Cpu,
  FileCheck2,
  FolderPlus,
  HelpCircle,
  History,
  Keyboard,
  Layers,
  LayoutDashboard,
  PenTool,
  Route,
  Settings,
  TerminalSquare,
  UploadCloud,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import type { DashboardSection } from '../../types/pcb';
import { buildEstopCommand, sharedSerialClient } from '../../hardware/hal';

const NAV_ITEMS: Array<{ id: DashboardSection; label: string; icon: React.ComponentType<any>; group: string }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'Workspace' },
  { id: 'new_project', label: 'New PCB Project', icon: FolderPlus, group: 'Workspace' },
  { id: 'upload', label: 'File Upload', icon: UploadCloud, group: 'Design & Analysis' },
  { id: 'analysis', label: 'PCB Analysis', icon: FileCheck2, group: 'Design & Analysis' },
  { id: 'layers', label: 'Layer Manager', icon: Layers, group: 'Design & Analysis' },
  { id: 'editor', label: 'PCB Editor', icon: PenTool, group: 'Design & Analysis' },
  { id: 'toolpath', label: 'Toolpath Generator', icon: Route, group: 'CAM & Simulation' },
  { id: 'gcode', label: 'G-code Viewer', icon: TerminalSquare, group: 'CAM & Simulation' },
  { id: 'machine_control', label: 'CNC Machine Control', icon: Cpu, group: 'Hardware & Ops' },
  { id: 'monitoring', label: 'Machine Monitoring', icon: Activity, group: 'Hardware & Ops' },
  { id: 'history', label: 'Project History', icon: History, group: 'System' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'System' },
];

export const StudioShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activeSection,
    setActiveSection,
    currentProject,
    telemetry,
    updateTelemetry,
    machineProfiles,
    addSerialLog,
    setShowOnboarding,
    setShowShortcuts,
    toasts,
    dismissToast,
    notify,
  } = useStudioStore();

  const activeProfile =
    machineProfiles.find((p) => p.id === (currentProject?.machine_profile_id || 'arduino-nano-pen')) ||
    machineProfiles[0];

  const handleGlobalEstop = async () => {
    updateTelemetry({ status: 'ESTOP', currentOperation: 'EMERGENCY STOP TRIGGERED', penDown: false });
    if (telemetry.connectionMode === 'web_serial' && activeProfile) {
      try {
        const cmd = buildEstopCommand(activeProfile);
        await sharedSerialClient.sendCommand(cmd, false);
        addSerialLog('tx', cmd);
      } catch {
        // ignore
      }
    }
    addSerialLog('sys', 'EMERGENCY STOP triggered from header!');
    notify('error', 'Emergency Stop Activated', 'All motion halted and tool raised to safe state.');
  };

  const groups = ['Workspace', 'Design & Analysis', 'CAM & Simulation', 'Hardware & Ops', 'System'];

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900">
      {/* Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-slate-900">CNC PCB STUDIO</div>
            <div className="text-[11px] font-medium text-emerald-700">Design · Analyse · Manufacture</div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
          {groups.map((grp) => (
            <div key={grp}>
              <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {grp}
              </div>
              <div className="space-y-0.5">
                {NAV_ITEMS.filter((i) => i.group === grp).map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setActiveSection(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors ${
                        active
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-200 p-3 text-xs text-slate-500">
          <div className="rounded-lg bg-slate-50 p-2.5 border border-slate-200">
            <div className="flex items-center justify-between font-medium text-slate-700">
              <span>Local Open Engine</span>
              <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              Zero paid APIs · Deterministic CAM
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-6">
          <div className="flex items-center gap-3 min-w-0">
            {currentProject ? (
              <>
                <span className="text-xs font-medium uppercase tracking-wider text-slate-400">Active Project</span>
                <span className="truncate text-sm font-semibold text-slate-900">{currentProject.name}</span>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                  {currentProject.pcb_width.toFixed(1)} × {currentProject.pcb_height.toFixed(1)} mm
                </span>
                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 border border-emerald-200">
                  {currentProject.layer_count} {currentProject.layer_count === 1 ? 'Layer' : 'Layers'}
                </span>
              </>
            ) : (
              <span className="text-sm text-slate-500">No project selected — create or open a PCB project</span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {/* Connection Badge */}
            <button
              onClick={() => setActiveSection('machine_control')}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                telemetry.connected
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {telemetry.connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span>
                {telemetry.connectionMode === 'web_serial'
                  ? `Serial: ${telemetry.status}`
                  : telemetry.connectionMode === 'virtual_sim'
                  ? `Virtual CNC: ${telemetry.status}`
                  : 'Machine Disconnected'}
              </span>
            </button>

            <button
              onClick={handleGlobalEstop}
              title="Emergency Stop (Esc)"
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-red-700 transition-colors"
            >
              <AlertOctagon className="h-3.5 w-3.5" />
              <span>E-STOP</span>
            </button>

            <button
              onClick={() => setShowShortcuts(true)}
              title="Keyboard Shortcuts"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              <Keyboard className="h-4 w-4" />
            </button>
            <button
              onClick={() => setShowOnboarding(true)}
              title="First-Project Tutorial"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Section Body */}
        <main className="flex-1 overflow-y-auto p-6">{children}</main>
      </div>

      {/* Toast Notifications */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`flex items-start gap-2.5 rounded-xl border p-3.5 shadow-lg bg-white ${
              t.type === 'error'
                ? 'border-red-200'
                : t.type === 'warning'
                ? 'border-amber-200'
                : t.type === 'success'
                ? 'border-emerald-200'
                : 'border-slate-200'
            }`}
          >
            <div
              className={`mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                t.type === 'error'
                  ? 'bg-red-500'
                  : t.type === 'warning'
                  ? 'bg-amber-500'
                  : t.type === 'success'
                  ? 'bg-emerald-500'
                  : 'bg-blue-500'
              }`}
            />
            <div className="flex-1 text-xs">
              <div className="font-semibold text-slate-900">{t.title}</div>
              {t.description && <div className="mt-0.5 text-slate-600">{t.description}</div>}
            </div>
            <button onClick={() => dismissToast(t.id)} className="text-slate-400 hover:text-slate-600">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
