import { create } from 'zustand';
import type {
  DashboardSection,
  GCodeResult,
  HistoryItem,
  MachineProfile,
  MachineTelemetry,
  PCBGeometry,
  PCBProject,
  ToolpathConfig,
  ToolpathResult,
} from '../types/pcb';
import { api } from '../services/api';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  description?: string;
}

export interface SerialLogLine {
  id: string;
  ts: string;
  dir: 'tx' | 'rx' | 'sys';
  text: string;
}

const DEFAULT_TOOLPATH_CONFIG: ToolpathConfig = {
  mode: 'pcb_drawing',
  machine_profile_id: 'arduino-nano-teaching',
  included_layers: [],
  tool_diameter: 0.4,
  tool_type: 'pen_marker',
  draw_speed: 600,
  travel_speed: 1200,
  safe_z: 5.0,
  working_z: 0.0,
  step_over: 0.2,
  cutting_depth: 0.1,
  passes: 1,
  origin_x: 5.0,
  origin_y: 5.0,
  target_width: null,
  target_height: null,
  fill_pads: true,
  outline_tabs: false,
  z_control_mode: 'servo',
  servo_up_angle: 90,
  servo_down_angle: 30,
};

interface StudioState {
  activeSection: DashboardSection;
  setActiveSection: (s: DashboardSection) => void;

  projects: PCBProject[];
  currentProject: PCBProject | null;
  machineProfiles: MachineProfile[];
  history: HistoryItem[];
  settings: Record<string, any>;

  // Geometry Undo / Redo stack
  undoStack: PCBGeometry[];
  redoStack: PCBGeometry[];
  pushGeometryEdit: (nextGeom: PCBGeometry, persist?: boolean) => Promise<void>;
  undoGeometry: () => Promise<void>;
  redoGeometry: () => Promise<void>;

  // Toolpath & G-code
  toolpathConfig: ToolpathConfig;
  setToolpathConfig: (patch: Partial<ToolpathConfig>) => void;
  toolpathResult: ToolpathResult | null;
  setToolpathResult: (res: ToolpathResult | null) => void;
  gcodeResult: GCodeResult | null;
  gcodeText: string;
  setGcodeText: (txt: string) => void;
  setGcodeResult: (res: GCodeResult | null) => void;
  gcodeValidation: {
    valid: boolean;
    move_count: number;
    errors: Array<{ line: number; message: string }>;
    warnings: Array<{ line: number; message: string }>;
  } | null;
  setGcodeValidation: (v: StudioState['gcodeValidation']) => void;

  // Machine & Monitoring
  telemetry: MachineTelemetry;
  updateTelemetry: (patch: Partial<MachineTelemetry>) => void;
  serialLogs: SerialLogLine[];
  addSerialLog: (dir: 'tx' | 'rx' | 'sys', text: string) => void;
  clearSerialLogs: () => void;

  // UI & Modals
  loading: boolean;
  setLoading: (b: boolean) => void;
  showOnboarding: boolean;
  setShowOnboarding: (b: boolean) => void;
  showShortcuts: boolean;
  setShowShortcuts: (b: boolean) => void;
  toasts: ToastMessage[];
  notify: (type: ToastMessage['type'], title: string, description?: string) => void;
  dismissToast: (id: string) => void;

  // Async Actions
  bootstrap: () => Promise<void>;
  refreshProjects: () => Promise<void>;
  selectProject: (id: string) => Promise<void>;
  createNewProject: (name: string, description: string, machineProfileId: string) => Promise<PCBProject>;
  setCurrentProjectData: (proj: PCBProject) => void;
}

export const useStudioStore = create<StudioState>((set, get) => ({
  activeSection: 'overview',
  setActiveSection: (s) => set({ activeSection: s }),

  projects: [],
  currentProject: null,
  machineProfiles: [],
  history: [],
  settings: {
    default_units: 'mm',
    default_machine_profile: 'arduino-nano-pen',
    auto_fit_canvas: true,
    safety_confirm_required: true,
    grid_spacing_mm: 5,
  },

  undoStack: [],
  redoStack: [],

  pushGeometryEdit: async (nextGeom, persist = true) => {
    const cur = get().currentProject;
    if (!cur) return;
    const prevGeom = cur.geometry;
    set((st) => ({
      undoStack: [...st.undoStack.slice(-24), prevGeom],
      redoStack: [],
      currentProject: { ...cur, geometry: nextGeom },
    }));
    if (persist) {
      try {
        const updated = await api.updateProject(cur.id, { geometry: nextGeom });
        set((st) => ({
          currentProject: updated,
          projects: st.projects.map((p) => (p.id === updated.id ? updated : p)),
        }));
      } catch (err: any) {
        get().notify('error', 'Failed to save geometry edit', err.message);
      }
    }
  },

  undoGeometry: async () => {
    const { undoStack, currentProject } = get();
    if (!currentProject || undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    set((st) => ({
      undoStack: st.undoStack.slice(0, -1),
      redoStack: [...st.redoStack, currentProject.geometry],
      currentProject: { ...currentProject, geometry: prev },
    }));
    try {
      const updated = await api.updateProject(currentProject.id, { geometry: prev });
      set({ currentProject: updated });
    } catch {
      // ignore
    }
  },

  redoGeometry: async () => {
    const { redoStack, currentProject } = get();
    if (!currentProject || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    set((st) => ({
      redoStack: st.redoStack.slice(0, -1),
      undoStack: [...st.undoStack, currentProject.geometry],
      currentProject: { ...currentProject, geometry: next },
    }));
    try {
      const updated = await api.updateProject(currentProject.id, { geometry: next });
      set({ currentProject: updated });
    } catch {
      // ignore
    }
  },

  toolpathConfig: DEFAULT_TOOLPATH_CONFIG,
  setToolpathConfig: (patch) =>
    set((st) => ({ toolpathConfig: { ...st.toolpathConfig, ...patch } })),
  toolpathResult: null,
  setToolpathResult: (res) => set({ toolpathResult: res }),
  gcodeResult: null,
  gcodeText: '',
  setGcodeText: (txt) => set({ gcodeText: txt }),
  setGcodeResult: (res) => set({ gcodeResult: res, gcodeText: res ? res.gcode : get().gcodeText }),
  gcodeValidation: null,
  setGcodeValidation: (v) => set({ gcodeValidation: v }),

  telemetry: {
    connected: false,
    connectionMode: 'disconnected',
    status: 'DISCONNECTED',
    x: 0,
    y: 0,
    z: 5,
    penDown: false,
    servoAngle: 90,
    currentOperation: 'Standby',
    progressPercent: 0,
    currentLine: 0,
    totalLines: 0,
    elapsedSec: 0,
    estimatedRemainingSec: 0,
    calibrated: false,
    hardwareValidated: false,
  },
  updateTelemetry: (patch) =>
    set((st) => ({ telemetry: { ...st.telemetry, ...patch } })),

  serialLogs: [],
  addSerialLog: (dir, text) =>
    set((st) => ({
      serialLogs: [
        ...st.serialLogs.slice(-199),
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          ts: new Date().toLocaleTimeString(),
          dir,
          text,
        },
      ],
    })),
  clearSerialLogs: () => set({ serialLogs: [] }),

  loading: false,
  setLoading: (b) => set({ loading: b }),
  showOnboarding: false,
  setShowOnboarding: (b) => set({ showOnboarding: b }),
  showShortcuts: false,
  setShowShortcuts: (b) => set({ showShortcuts: b }),
  toasts: [],
  notify: (type, title, description) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((st) => ({ toasts: [...st.toasts, { id, type, title, description }] }));
    setTimeout(() => {
      set((st) => ({ toasts: st.toasts.filter((t) => t.id !== id) }));
    }, 5200);
  },
  dismissToast: (id) => set((st) => ({ toasts: st.toasts.filter((t) => t.id !== id) })),

  bootstrap: async () => {
    set({ loading: true });
    try {
      const [projects, machineProfiles, history, settings] = await Promise.all([
        api.listProjects(),
        api.listMachineProfiles(),
        api.getHistory(),
        api.getSettings(),
      ]);
      const seenTutorial = localStorage.getItem('cnc_pcb_studio_onboarded');
      set({
        projects,
        machineProfiles,
        history,
        settings,
        currentProject: projects[0] || null,
        showOnboarding: !seenTutorial && projects.length === 0,
      });
      if (projects[0]) {
        get().setCurrentProjectData(projects[0]);
      }
    } catch (err: any) {
      get().notify('error', 'Backend connection failed', err.message);
    } finally {
      set({ loading: false });
    }
  },

  refreshProjects: async () => {
    const [projects, history] = await Promise.all([api.listProjects(), api.getHistory()]);
    set({ projects, history });
  },

  selectProject: async (id) => {
    set({ loading: true });
    try {
      const proj = await api.getProject(id);
      get().setCurrentProjectData(proj);
    } catch (err: any) {
      get().notify('error', 'Failed to open project', err.message);
    } finally {
      set({ loading: false });
    }
  },

  createNewProject: async (name, description, machineProfileId) => {
    const proj = await api.createProject(name, description, machineProfileId);
    set((st) => ({
      projects: [proj, ...st.projects],
      currentProject: proj,
      undoStack: [],
      redoStack: [],
      toolpathResult: null,
      gcodeResult: null,
      gcodeText: '',
      toolpathConfig: {
        ...DEFAULT_TOOLPATH_CONFIG,
        machine_profile_id: machineProfileId,
      },
    }));
    const history = await api.getHistory();
    set({ history });
    return proj;
  },

  setCurrentProjectData: (proj) => {
    set((st) => ({
      currentProject: proj,
      projects: st.projects.some((p) => p.id === proj.id)
        ? st.projects.map((p) => (p.id === proj.id ? proj : p))
        : [proj, ...st.projects],
      gcodeText: proj.last_gcode || '',
      toolpathConfig: {
        ...DEFAULT_TOOLPATH_CONFIG,
        ...(proj.toolpath_config || {}),
        machine_profile_id: proj.machine_profile_id || DEFAULT_TOOLPATH_CONFIG.machine_profile_id,
      },
    }));
  },
}));
