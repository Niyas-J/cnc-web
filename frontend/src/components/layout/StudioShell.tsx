import React, { useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Check,
  ChevronRight,
  Cpu,
  FileCheck2,
  FolderPlus,
  HelpCircle,
  History,
  Keyboard,
  Layers,
  LayoutDashboard,
  Menu,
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

const NAV_ITEMS: Array<{ id: DashboardSection; label: string; hint?: string; icon: React.ComponentType<any>; group: string }> = [
  { id: 'overview', label: 'Start / Overview', icon: LayoutDashboard, group: 'Start' },
  { id: 'new_project', label: 'New PCB Project', icon: FolderPlus, group: 'Start' },
  { id: 'upload', label: '1. Upload PCB Files', icon: UploadCloud, group: 'Guided Workflow' },
  { id: 'analysis', label: '2. Inspect & Verify', icon: FileCheck2, group: 'Guided Workflow' },
  { id: 'layers', label: 'Layers', icon: Layers, group: 'Design Tools' },
  { id: 'editor', label: 'PCB Visual Editor', icon: PenTool, group: 'Design Tools' },
  { id: 'toolpath', label: '3. Create CNC Paths', icon: Route, group: 'Guided Workflow' },
  { id: 'gcode', label: '4. Simulate & G-Code', icon: TerminalSquare, group: 'Guided Workflow' },
  { id: 'machine_control', label: '5. Run CNC Machine', icon: Cpu, group: 'Guided Workflow' },
  { id: 'monitoring', label: 'Live Monitor', icon: Activity, group: 'Hardware & History' },
  { id: 'history', label: 'Saved Projects', icon: History, group: 'Hardware & History' },
  { id: 'settings', label: 'Machine Settings', icon: Settings, group: 'Hardware & History' },
];

export const StudioShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activeSection,
    setActiveSection,
    currentProject,
    toolpathResult,
    gcodeText,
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

  const [mobileNavOpen, setMobileNavOpen] = useState(false);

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

  const hasFiles = Boolean(currentProject && currentProject.files && currentProject.files.length > 0);
  const hasAnalysis = Boolean(currentProject && currentProject.pcb_width > 0);
  const hasToolpath = Boolean(toolpathResult && toolpathResult.valid);
  const hasGcode = Boolean(gcodeText && gcodeText.trim().length > 0);

  const workflowSteps: Array<{
    id: DashboardSection;
    step: number;
    label: string;
    done: boolean;
  }> = [
    { id: 'upload', step: 1, label: 'Upload File', done: hasFiles },
    { id: 'analysis', step: 2, label: 'Verify PCB', done: hasAnalysis },
    { id: 'toolpath', step: 3, label: 'Create Paths', done: hasToolpath },
    { id: 'gcode', step: 4, label: 'Simulate', done: hasGcode },
    { id: 'machine_control', step: 5, label: 'Run CNC', done: telemetry.progressPercent === 100 },
  ];

  const groups = ['Start', 'Guided Workflow', 'Design Tools', 'Hardware & History'];

  const SidebarContent = () => (
    <>
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-slate-900">CNC PCB STUDIO</div>
            <div className="text-[11px] font-medium text-emerald-700">Easy PCB-to-CNC</div>
          </div>
        </div>
        <button
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden rounded-lg p-1 text-slate-400 hover:bg-slate-100"
        >
          <X className="h-5 w-5" />
        </button>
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
                    onClick={() => {
                      setActiveSection(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors ${
                      active
                        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 font-semibold'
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
        <button
          onClick={() => setShowOnboarding(true)}
          className="w-full rounded-xl bg-emerald-50 hover:bg-emerald-100 p-2.5 border border-emerald-200 text-left transition-colors"
        >
          <div className="flex items-center justify-between font-semibold text-emerald-800">
            <span>Need a Quick Guide?</span>
            <HelpCircle className="h-3.5 w-3.5 text-emerald-600" />
          </div>
          <div className="mt-0.5 text-[11px] text-emerald-700">
            Open interactive tutorial or load demo
          </div>
        </button>
      </div>
    </>
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-200 bg-white">
        <SidebarContent />
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative z-10 flex w-68 max-w-[80vw] flex-col bg-white border-r border-slate-200 shadow-xl">
            <SidebarContent />
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 lg:px-6 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            {currentProject ? (
              <>
                <span className="hidden sm:inline text-xs font-medium uppercase tracking-wider text-slate-400">Project:</span>
                <span className="truncate text-sm font-semibold text-slate-900 max-w-[160px] sm:max-w-xs">
                  {currentProject.name}
                </span>
                {currentProject.pcb_width > 0 && (
                  <span className="hidden md:inline rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                    {currentProject.pcb_width.toFixed(1)} × {currentProject.pcb_height.toFixed(1)} mm
                  </span>
                )}
              </>
            ) : (
              <span className="text-xs sm:text-sm text-slate-500 truncate">Ready — upload a PCB or try a demo</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveSection('machine_control')}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                telemetry.connected
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {telemetry.connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">
                {telemetry.connectionMode === 'web_serial'
                  ? `USB: ${telemetry.status}`
                  : telemetry.connectionMode === 'virtual_sim'
                  ? `Sim: ${telemetry.status}`
                  : 'Connect CNC'}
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
              className="hidden sm:inline-flex rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              <Keyboard className="h-4 w-4" />
            </button>
            <button
              onClick={() => setShowOnboarding(true)}
              title="Tutorial & Help"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Guided 5-Step Progress Bar */}
        <div className="shrink-0 border-b border-slate-200 bg-slate-50/90 px-4 lg:px-6 py-2 overflow-x-auto">
          <div className="flex items-center gap-1.5 min-w-max max-w-5xl mx-auto">
            {workflowSteps.map((ws, idx) => {
              const isCurrent = activeSection === ws.id;
              return (
                <React.Fragment key={ws.id}>
                  <button
                    onClick={() => setActiveSection(ws.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-all ${
                      isCurrent
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : ws.done
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold ${
                        isCurrent
                          ? 'bg-white/20 text-white'
                          : ws.done
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {ws.done && !isCurrent ? <Check className="h-2.5 w-2.5" /> : ws.step}
                    </span>
                    <span>{ws.label}</span>
                  </button>
                  {idx < workflowSteps.length - 1 && (
                    <ChevronRight className="h-3.5 w-3.5 text-slate-300 shrink-0" />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* Scrollable Section Body */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-6">{children}</main>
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
